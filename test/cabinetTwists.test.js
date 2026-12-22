import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetRead,cabinetWireIssue} from "../src/cabinet.js";
import {cabinetConnections,cabinetPairs,cabinetPorts} from "../src/cabinetPorts.js";
import {cabinetOutlet,cabinetAvailableCores} from "../src/cabinetLink.js";
import {cabinetGenerate} from "../src/cabinetWires.js";
import {cabinetPurchase} from "../src/cabinetPurchase.js";
import {cabinetLayout,cabinetEdges,cabBusPath,cabBusExits} from "../src/cabinetLayout.js";
import {cableTwists} from "../src/twistedPairs.js";

function scheme(){
  const d=cabinetNew("low","A",2,18);
  cabinetAdd(d,"WB-MCM8",{unitId:"10"});
  cabinetAdd(d,"WB-MCM8",{unitId:"11"});
  const source=portId=>({nodeId:"5",portId});
  const cable={id:"15",from:source("1"),to:{nodeId:"6"},status:"connected",roles:[],
    profileSnapshot:{label:"Cat.5e",data:{pairs:4,cores:["бело-синий","синий","бело-оранжевый","оранжевый","бело-зелёный","зелёный","бело-коричневый","коричневый"].map((color,i)=>({label:String(i+1),color,sectionMm2:.205}))}}};
  const p={routingNodes:[{id:"5"},{id:"6",label:"Box"}],routingCables:[cable],routingLines:[],equipmentFunctions:[]};
  for(const portId of ["1","2"]){
    const from=source(portId),id=portId;
    p.routingLines.push({id,source:from,label:"DI-"+id,system:"signal",settings:{contact:{type:"dry"}}});
    p.equipmentFunctions.push({unitId:portId==="1"?"10":"11",kind:"input",channelKey:"IN"+portId,
      endpoints:[{...from,signal:"IN"},{...from,signal:"COM"}]});
    cable.roles.push({lineId:id,coreMap:["COM","IN"].map((signal,j)=>({
      core:String(2*Number(id)+j-1),function:signal,from:{...from,signal},to:{nodeId:"6",signal}}))});
  }
  return {d,p,cable};
}
test("Общая витая пара сохраняет порт и модуль каждой линии, подключает жилы на обеих сторонах",()=>{
  const {p,d,cable}=scheme();
  cable.roles.reverse();
  cabinetGenerate(p,d);
  const c=cabinetConnections(d),pairs=cabinetPairs(d,c);
  const wires=d.board.design.wires.filter(w=>w.cableId==="15");
  const ctx=cabinetLayout(d),edges=cabinetEdges(d.board.design,ctx.width);
  assert.equal(new Set(wires.map(w=>edges.get(w))).size,1);
  const group=pairs.get(wires[0]);
  assert.deepEqual(group.map(w=>[w.core,w.from,c.assignments.get(w).from.name]),[
    ["1","10","iGND"],["2","10","IN1"],["3","11","iGND"],["4","11","IN2"]]);
  const exits=cabBusExits(pairs,c.assignments,ctx.slots);
  const path=cabBusPath(group,{...ctx,assignments:c.assignments,exits,...edges.get(group[0]),route:"duct",index:0});
  assert.ok(path.pts.flat().every(Number.isFinite));
  assert.ok(path.a.pins[1][0]<path.a.pins[3][0]);
  assert.notEqual(path.a.pins[0][1],path.a.pins[1][1]);
  assert.ok(path.b.joint[1]===path.b.y);
  group[0].bends=[[10,20],[30,40]];
  assert.ok(!cabinetPairs(d).has(group[0]));
  assert.equal(cabinetPairs(d).get(group[1]).length,3);
});
test("Цвета определяют пары, одинаковые цвета и неполные паспорта не порождают выдуманных жил",()=>{
  const {cable}=scheme(),data=cable.profileSnapshot.data;
  data.cores.push(data.cores.shift());
  assert.deepEqual(cableTwists(cable)[0].map(p=>p.core),["2","1"]);
  data.cores[0].color="бело-синий";
  assert.deepEqual(cableTwists(cable),[]);
  data.cores.pop();
  assert.deepEqual(cableTwists(cable),[]);
  assert.deepEqual(cableTwists({}),[]);
});
test("Участки в щите считаются по оболочкам, независимые клеммы и монтажные провода не сливаются",()=>{
  const d=cabinetNew("low","A",2,18);
  d.board.id="1";
  const a=cabinetAdd(d,"WB-MCM8",{unitId:"10"}),b=cabinetAdd(d,"terminal",{unitId:"11"});
  b.device.pins=["COM IN1 IN2 IN3 IN4 IN5",""];
  for(const [i,signal] of ["COM","IN1","IN2","IN3","IN4","IN5"].entries()){
    d.board.design.wires.push({from:a.unitId,to:b.unitId,start:signal,end:signal,signal,section:"0.5",
      type:"Витая пара 3×2",core:String(i+1),lineId:"27"});
  }
  const p={equipmentBoards:[d.board],equipmentBoardAllocations:d.items.map(i=>({...i,boardId:"1"})),equipmentBoardRails:d.rails.map(r=>({...r,boardId:"1"}))};
  const cuts=()=>cabinetPurchase(p,["1"]).cuts;
  assert.equal(cuts().length,1);
  assert.ok(cuts()[0][6]>0);
  assert.doesNotMatch(cuts()[0][1],/GND|RS-485/);
  d.board.design.wires[0].lineId="28";
  assert.equal(cuts().length,2);
  for(const w of d.board.design.wires)w.type="ПуГВ";
  assert.equal(cuts().length,6);
  assert.equal(cabinetPairs(cabinetRead(p,"1")).size,0);
});
test("Выход за край от винта сохраняет точную клемму, сторону и сигнал, для бирки доступны только свободные жилы",()=>{
  const {p,d,cable}=scheme();
  cabinetGenerate(p,d);
  const pin=cabinetPorts(d.items[0]).find(p=>p.name==="IN1");
  const start={unitId:"10",pin};
  const ws=d.board.design.wires;
  const before=structuredClone(ws);
  const fresh=cabinetOutlet(d,start,"bottom").manual;
  assert.equal(fresh.fromPin,pin.key);
  assert.equal(fresh.signal,"IN");
  assert.equal(fresh.to,null);
  assert.equal(fresh.edge,"bottom");
  assert.equal(cabinetWireIssue(d,{...fresh,end:"X"}),"");
  assert.deepEqual(ws,before);
  assert.equal(cabinetOutlet(d,start,"left").error,"invalid");
  const peer=ws.find(w=>w.cableId&&w.core==="1");
  assert.equal(cabinetOutlet(d,start,"top",peer).manual.cableId,cable.id);
  const removed=ws.findIndex(w=>w.cableId&&w.core==="2");
  assert.deepEqual(cabinetAvailableCores(cable,ws).map(c=>c.core),["5","6","7","8"]);
  ws.splice(removed,1);
  const free=cabinetAvailableCores(cable,ws);
  assert.deepEqual([free[0].core,free[0].lineId,free[0].signal],["2","1","IN"]);
  const manual={...fresh,cableId:cable.id,core:"2",lineId:"1",end:"X"};
  ws.push(manual);
  cabinetGenerate(p,d);
  assert.deepEqual(d.board.design.wires.filter(w=>w.cableId===cable.id&&w.core==="2"),[manual]);
});
