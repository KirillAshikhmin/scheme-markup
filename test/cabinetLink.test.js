import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetRead,cabinetBuiltInBars,cabinetRemoveWire} from "../src/cabinet.js";
import {cabinetConnections,cabinetPairs,cabinetPorts} from "../src/cabinetPorts.js";
import {cabinetLink} from "../src/cabinetLink.js";
import {cabinetGenerate} from "../src/cabinetWires.js";
import {cabinetPurchase} from "../src/cabinetPurchase.js";
import {applyCabinetDesign,createProject} from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";

function screw(item,name,side=1,n=0){
  const pin=cabinetPorts(item,item.spanMm!=null).filter(p=>p.name===name&&p.side===side)[n];
  assert.ok(pin,name);
  return {unitId:item.unitId,pin};
}
function pair(draft,start,end,single=false){
  const plan=cabinetLink(draft,start,end,single);
  assert.ok(plan.extra,JSON.stringify(plan));
  draft.board.design.wires.push(...plan.extra);
  return plan.extra;
}
test("Винты L и N дают по одной жиле. Точные адреса остаются после сохранения и повторного открытия",async()=>{
  const d=cabinetNew("power","Test",2,18);
  const a=cabinetAdd(d,"main"),b=cabinetAdd(d,"rcbo");
  for(const name of ["L","N"]){
    const from=screw(a,name),to=screw(b,name,0);
    const added=pair(d,from,to);
    assert.equal(added.length,1);
    const [w]=added;
    assert.equal(w.type,"ПуГВ");
    assert.equal(w.signal,name==="L"?"L1":name);
    assert.equal(w.fromPin,from.pin.key);
    assert.equal(w.toPin,to.pin.key);
    assert.equal(w.auto,false);
    assert.ok(!w.section);
    assert.equal(cabinetLink(d,to,from).error,"duplicated");
  }
  assert.equal(cabinetLink(d,screw(a,"N"),screw(b,"L",0)).error,"incompatible");
  const saved=applyCabinetDesign(createProject(),d);
  const {project}=await unpackProject(await packProject(saved.project,new Map()));
  const opened=cabinetRead(project,saved.boardId);
  const ends=cabinetConnections(opened).assignments;
  for(const w of opened.board.design.wires){
    assert.equal(ends.get(w).from.key,w.fromPin);
    assert.equal(ends.get(w).to.key,w.toPin);
  }
});
test("Вторая колодка WB, нумерованная шина и обратный порядок. Сначала B, затем минус",()=>{
  const d=cabinetNew("low","Test");
  const a=cabinetAdd(d,"distributor"),b=cabinetAdd(d,"WB-MR6LV/S");
  a.device.pins=["","A1 B1 GND1 V+1 A2 B2 GND2 V+2"];
  const data=pair(d,screw(a,"B2"),screw(b,"B",1,1));
  assert.deepEqual(data.map(w=>[w.signal,w.fromPin,w.toPin]),[["B","↓6 B2","↓10 B"],["A","↓5 A2","↓9 A"]]);
  const supply=pair(d,screw(a,"GND2"),screw(b,"GND",1,1));
  assert.deepEqual(supply.map(w=>[w.signal,w.fromPin,w.toPin]),[["GND","↓7 GND2","↓8 GND"],["DC","↓8 V+2","↓7 V+"]]);
  assert.equal(cabinetPairs(d).get(data[0]).length,4);
  assert.equal(cabinetLink(d,screw(b,"A",1,1),screw(a,"A2")).error,"duplicated");
  assert.equal(cabinetLink(d,screw(a,"A1"),screw(b,"B")).error,"incompatible");
  assert.equal(cabinetLink(d,screw(a,"V+1"),screw(b,"GND")).error,"incompatible");
});
test("Одиночная жила, дополнение пары и повторная автосборка без дублей",()=>{
  const d=cabinetNew("low","Test");
  const hub=cabinetAdd(d,"sprut"),b=cabinetAdd(d,"WB-MCM8");
  const a=screw(hub,"A1"),first=screw(b,"A");
  const [one]=pair(d,a,first,true);
  assert.equal(d.board.design.wires.length,1);
  assert.deepEqual(pair(d,first,a).map(w=>w.signal),["B"]);
  const before=structuredClone(d.board.design.wires);
  assert.equal(cabinetLink(d,a,first).error,"duplicated");
  assert.deepEqual(before,d.board.design.wires);
  cabinetGenerate({},d);
  assert.deepEqual(d.board.design.wires,before);
  assert.equal(cabinetPairs(d).get(one).length,2);
});
test("Питание модулей идёт парой. Земля входов iGND, трансформаторы и катушка контактора не образуют RS-485",()=>{
  const d=cabinetNew("low","Test");
  const a=cabinetAdd(d,"WB-MCM8"),b=cabinetAdd(d,"WB-MCM8");
  const supply=pair(d,screw(a,"V+"),screw(b,"V+"));
  assert.deepEqual(supply.map(w=>w.signal),["DC","GND"]);
  assert.ok(supply.every(w=>w.type.includes("КДВЭВГ")));
  assert.equal(cabinetPairs(d).get(supply[0])?.length,2);
  assert.equal(pair(d,screw(a,"iGND"),screw(b,"iGND")).length,1);
  const k=cabinetAdd(d,"contactor");
  assert.ok(cabinetLink(d,screw(k,"A1",0),screw(a,"A")).manual);
  const m=cabinetAdd(d,"WB-MAP6S");
  assert.ok(cabinetLink(d,screw(m,"1+",0),screw(b,"V+")).manual);
  const saved=applyCabinetDesign(createProject(),d);
  const order=cabinetPurchase(saved.project,[saved.boardId]);
  assert.equal(order.cuts.length,2);
});
test("Распределение фаз, несовместимые выводы, ручной выбор и занятые места на шине",()=>{
  const d=cabinetNew("power","Test",3,24,3);
  const src=cabinetAdd(d,"main3"),load=cabinetAdd(d,"breaker");
  load.device.phase="L3";
  assert.equal(pair(d,screw(src,"L3"),screw(load,"L",0))[0].signal,"L3");
  assert.equal(cabinetLink(d,screw(src,"L2"),screw(load,"L",0)).error,"incompatible");
  assert.ok(cabinetBuiltInBars(d));
  const n=screw(d.items.find(i=>i.device.code==="neutral"),"N");
  const pe=screw(d.items.find(i=>i.device.code==="earth"),"PE");
  assert.equal(cabinetLink(d,n,pe).error,"incompatible");
  pair(d,n,screw(src,"N"));
  assert.equal(cabinetLink(d,n,screw(src,"N",0)).error,"incompatible");
  const xt=cabinetAdd(d,"terminal");
  xt.device.pins=["10 11",""];
  assert.equal(cabinetLink(d,screw(src,"N"),screw(xt,"11",0)).manual.toPin,"↑2 11");
});
test("Порты A1/B1 и A2/B2 между одними устройствами не смешиваются. Разнесённые Vout и GND тоже образуют пару",()=>{
  const d=cabinetNew("low","Test");
  const hub=cabinetAdd(d,"sprut"),x=cabinetAdd(d,"distributor");
  const first=pair(d,screw(hub,"B1"),screw(x,"B1"));
  const second=pair(d,screw(hub,"A2"),screw(x,"A2"));
  const bundles=cabinetPairs(d);
  assert.deepEqual(bundles.get(first[0]),[first[1],first[0]]);
  assert.deepEqual(bundles.get(second[0]),second);
  const c=cabinetAdd(d,"WB-MCM8");
  const power=pair(d,screw(hub,"Vout"),screw(c,"V+"));
  assert.deepEqual(power.map(w=>w.start),["Vout","GND"]);
  const u=cabinetAdd(d,"WB-MCM8");
  u.device.pins=["+ −",""];
  assert.deepEqual(pair(d,screw(u,"−",0),screw(c,"GND")).map(w=>w.signal),["GND","DC"]);
});
test("Удаление связи RS-485 не удаляет соседнюю жилу, после повторного открытия она остаётся на своих винтах",async()=>{
  const d=cabinetNew("low","Test");
  const a=cabinetAdd(d,"WB-MCM8"),b=cabinetAdd(d,"WB-MCM8");
  const [first,second]=pair(d,screw(a,"A"),screw(b,"A"));
  const next=cabinetRemoveWire(d,0);
  assert.deepEqual(d.board.design.wires,[first,second]);
  assert.deepEqual(next.board.design.wires,[second]);
  assert.equal(cabinetPairs(next).size,0);
  const saved=applyCabinetDesign(createProject(),next);
  const {project}=await unpackProject(await packProject(saved.project,new Map()));
  const opened=cabinetRead(project,saved.boardId);
  assert.equal(opened.items.length,2);
  assert.deepEqual(opened.board.design.wires.map(w=>[w.signal,w.fromPin,w.toPin]),[["B",second.fromPin,second.toPin]]);
});

test("При разном напряжении второй жилы даже совпавшая GND не добавляется",()=>{
  const d=cabinetNew("low","Test");
  const a=cabinetAdd(d,"psu"),b=cabinetAdd(d,"WB-MCM8");
  a.device.pins=["+12V GND","L N"];
  b.device.pins=["","+24V GND A B"];
  assert.equal(cabinetLink(d,screw(a,"GND",0),screw(b,"GND")).error,"incompatible");
  assert.equal(d.board.design.wires.length,0);
});
