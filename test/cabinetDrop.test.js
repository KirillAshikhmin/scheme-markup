import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetDrop,cabinetRead,cabinetMove,cabinetArrange} from "../src/cabinet.js";
import {createProject,applyCabinetDesign} from "../src/model.js";
import {cabinetGenerate} from "../src/cabinetWires.js";

function fixture(widths,slots=12){
  const d=cabinetNew("power","Test",2,slots);
  for(const width of widths)cabinetAdd(d,"breaker",{width});
  return d;
}
const coords=d=>d.items.map(i=>[i.railId,i.startModule]);
test("Выбор с промежутком переносится за любой аппарат, не захватывая соседей",()=>{
  const d=fixture([1,1,2]),[a,b,c]=d.items;
  const before=structuredClone(d);
  const ids=[c.unitId,a.unitId];
  const r=cabinetDrop(d,c,d.rails[1],5,ids);
  assert.deepEqual(coords(r.next),[["~2",3],["~1",1],["~2",5]]);
  assert.equal(r.moves.length,2);
  assert.equal(r.swap,false);
  assert.equal(cabinetDrop(d,c,d.rails[1],1,ids).next,null);
  assert.equal(cabinetDrop(d,c,d.rails[1],11,ids).next,null);
  assert.deepEqual(d,before);
  assert.equal(cabinetMove(d,b,d.rails[1],4),true);
  assert.deepEqual(coords(cabinetDrop(d,a,d.rails[1],3,ids).next),[["~2",3],["~2",4],["~2",5]]);
  assert.equal(cabinetDrop(d,a,d.rails[1],3,[a.unitId,b.unitId]).next,null);
});
test("Обмен разной ширины использует свободные модули слева и справа, включая край рейки",()=>{
  const d=fixture([1,1,3],6),[a,b,c]=d.items;
  cabinetMove(d,c,d.rails[1],3);
  cabinetMove(d,b,d.rails[0],4);
  cabinetMove(d,a,d.rails[0],2);
  const r=cabinetDrop(d,a,d.rails[1],4);
  assert.equal(r.swap,true);
  assert.deepEqual(coords(r.next),[["~2",4],["~1",4],["~1",1]]);
  assert.deepEqual(coords(cabinetDrop(d,c,d.rails[0],2,[],false,2).next),[["~2",4],["~1",4],["~1",1]]);
  d.rails[0].keepouts=[{unit:"mm",start:0,end:36}];
  const before=structuredClone(d);
  assert.equal(cabinetDrop(d,a,d.rails[1],4).next,null);
  assert.deepEqual(d,before);
});
test("Соседние аппараты разной ширины меняются на заполненной рейке",()=>{
  const d=fixture([1,2,1],4),[a,b,c]=d.items;
  assert.deepEqual(coords(cabinetDrop(d,a,d.rails[0],1).next),[["~1",2],["~1",0],["~1",3]]);
  assert.deepEqual(coords(cabinetDrop(d,b,d.rails[0],2,[],false,3).next),[["~1",0],["~1",2],["~1",1]]);
  assert.deepEqual(coords(cabinetDrop(d,c,d.rails[0],0).next),[["~1",3],["~1",1],["~1",0]]);
});
test("Обмен не двигает третьи аппараты и не отправляет вытесненный на дальнее пустое место",()=>{
  const d=fixture([1,1,1,2]),[a,b,c,t]=d.items;
  cabinetMove(d,t,d.rails[1],1);
  assert.equal(cabinetDrop(d,b,d.rails[1],1).next,null);
  assert.equal(cabinetDrop(d,t,d.rails[0],1).next,null);
  assert.equal(cabinetDrop(d,b,d.rails[1],-1).next,null);
  assert.equal(cabinetDrop(d,c,undefined,0).next,null);
  assert.equal(cabinetMove(d,b,d.rails[0],0),false);
  assert.equal(a.startModule,0);
});
test("Обмен блоков, сдвиг с частичным наложением, запреты и атомарная отмена",()=>{
  const d=fixture([2,2,2,2],8),[a,b,c,e]=d.items,ids=[a.unitId,b.unitId];
  const r=cabinetDrop(d,b,d.rails[0],6,ids);
  assert.equal(r.swap,true);
  assert.deepEqual(coords(r.next).map(p=>p[1]),[4,6,0,2]);
  assert.deepEqual(coords(cabinetDrop(d,b,d.rails[0],4,ids).next).map(p=>p[1]),[2,4,0,6]);
  cabinetMove(d,e,d.rails[1],3);
  d.rails[1].keepouts=[{unit:"modules",start:2,end:3}];
  assert.equal(cabinetDrop(d,a,d.rails[1],1,ids).next,null);
  assert.deepEqual(coords(d),[["~1",0],["~1",2],["~1",4],["~2",3]]);
  assert.equal(c.startModule,4);
});
test("Shift сохраняет прежний перенос именованной группы, автосборка не меняет чужие места",()=>{
  const d=fixture([1,2,1]),[a,b,c]=d.items;
  a.device.group=c.device.group="G";
  b.device.pin=true;
  const r=cabinetDrop(d,c,d.rails[1],1,[],true);
  assert.deepEqual(coords(r.next),[["~2",2],["~1",1],["~2",1]]);
  assert.ok(cabinetArrange(d));
  assert.equal(b.startModule,1);
});
test("После обмена модель сохраняет аппараты, их клеммы и провода без изменения идентификаторов",()=>{
  const p=createProject("Test"),d=fixture([1,1,1],4);
  cabinetGenerate(p,d);
  const initial=applyCabinetDesign(p,d);
  const source=cabinetRead(initial.project,initial.boardId);
  const result=cabinetDrop(source,source.items[0],source.rails[0],1);
  const saved=applyCabinetDesign(initial.project,result.next);
  assert.ok(saved.changed);
  const next=cabinetRead(saved.project,saved.boardId);
  assert.deepEqual(next.board.design.wires,source.board.design.wires);
  assert.deepEqual(next.items.map(i=>i.unitId),source.items.map(i=>i.unitId));
  assert.deepEqual(next.items.map(i=>i.startModule),[1,0,2]);
  assert.deepEqual(source.items.map(i=>i.startModule),[0,1,2]);
});

test("Обмен на монтажной панели сохраняет миллиметры и не смешивает её с DIN",()=>{
  const d=fixture([],12);
  const panel={id:"~rack",modulePitchMm:18,usableLengthMm:216,externalRack:true};
  d.rails.push(panel);
  const [a,b]=[0,90].map((positionMm,i)=>({unitId:String(i),device:{code:"router"},railId:panel.id,positionMm,spanMm:i?72:54}));
  d.items.push(a,b);
  assert.equal(cabinetDrop(d,a,d.rails[0],0).next,null);
  const result=cabinetDrop(d,a,panel,5);
  assert.ok(result.swap);
  assert.deepEqual(result.next.items.map(i=>i.positionMm),[90,0]);
  assert.ok(result.next.items.every(i=>i.startModule==null));
});

import {cabinetCombDrop} from "../src/cabinet.js";
import {cabinetCombs,cabinetSetComb} from "../src/cabinetCombs.js";

test("Перенос за гребёнку сохраняет порядок, не захватывает соседей и не ломает другую шину",()=>{
 const d=cabinetNew("power","Test",3,18);
 const feed=cabinetAdd(d,"busbar");
 const devices=Array.from({length:6},()=>cabinetAdd(d,"rcbo",{group:"A"}));
 for(const [i,item] of devices.entries()){
  assert.ok(cabinetMove(d,item,d.rails[i<2?1:2],2*(i<2?i:i-2)));
  for(const signal of ["L1","N"])d.board.design.wires.push({from:feed.unitId,to:item.unitId,signal,start:signal,end:signal});
 }
 for(const r of cabinetCombs(d).runs)cabinetSetComb(d,r,"PIN");
 const [first]=cabinetCombs(d).runs;
 const before=structuredClone(d);
 const blocked=cabinetCombDrop(d,first,d.rails[2],0,1);
 assert.equal(blocked.next,null);
 assert.equal(blocked.swap,false);
 assert.equal(cabinetCombDrop(d,first,d.rails[2],15,17).next,null);
 d.items.reverse();
 const plan=cabinetCombDrop(d,first,d.rails[2],10,13);
 assert.deepEqual(plan.units,devices.slice(0,2).map(i=>i.unitId));
 const c=cabinetCombs(plan.next);
 assert.equal(c.invalid.length,0);
 assert.equal(c.runs.length,2);
 assert.deepEqual(c.runs[1].items.map(i=>i.startModule),[10,12]);
 assert.deepEqual(c.runs[1].items.map(i=>i.unitId),plan.units);
 assert.deepEqual(plan.next.board.design.wires,before.board.design.wires);
 d.items.reverse();
 assert.deepEqual(d,before);
});
test("Разноширинные аппараты на фазной FORK переезжают за одну гребёнку",()=>{
 const d=cabinetNew("power","Test",2,12);
 const feed=cabinetAdd(d,"main");
 for(const code of ["breaker","rcbo","breaker"]){
  const item=cabinetAdd(d,code);
  d.board.design.wires.push({from:feed.unitId,to:item.unitId,signal:"L1"});
  if(code==="rcbo")d.board.design.wires.push({from:feed.unitId,to:item.unitId,signal:"N"});
 }
 cabinetSetComb(d,cabinetCombs(d).extensions[0],"FORK");
 const comb=cabinetCombs(d).runs.find(r=>r.kind);
 const plan=cabinetCombDrop(d,comb,d.rails[1],3,6);
 assert.deepEqual(plan.next.items.slice(1).map(i=>i.startModule),[3,4,6]);
 assert.deepEqual(cabinetCombs(plan.next).runs.find(r=>r.kind).teeth,[0,1,3]);
});
