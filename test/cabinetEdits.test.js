import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetDrop,cabinetRead,cabinetArrange} from "../src/cabinet.js";
import {cabinetPorts,cabinetPairs} from "../src/cabinetPorts.js";
import {cabinetLink} from "../src/cabinetLink.js";
import {cabinetBend,cabinetPathPoints} from "../src/cabinetLayout.js";
import {cabinetEstimate,cabinetOptimize} from "../src/cabinetOptimize.js";
import {cabinetPurchase} from "../src/cabinetPurchase.js";
import {applyCabinetDesign,createProject} from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";
import {cabinetSearch,cabinetRenumber,cabinetDuplicate,cabinetTranslate,cabinetReplacement,cabinetReconnect,cabinetInsertBus,cabinetBuses,cabinetTrace,cabinetReview} from "../src/cabinetEdits.js";

function pin(item,name,side=1,ordinal=0){
  const found=cabinetPorts(item).filter(p=>p.name===name&&p.side===side)[ordinal];
  assert.ok(found,name);
  return {unitId:item.unitId,pin:found};
}
function link(d,a,b){
  const {extra}=cabinetLink(d,a,b);
  assert.ok(extra);
  d.board.design.wires.push(...extra);
  return extra;
}
function power(){
  const d=cabinetNew("power","Test",2,12);
  const a=cabinetAdd(d,"main"),b=cabinetAdd(d,"breaker"),c=cabinetAdd(d,"breaker");
  const [w]=link(d,pin(a,"L"),pin(b,"L",0));
  return {d,a,b,c,w};
}
function low(){
  const d=cabinetNew("low","Test",2,20);
  const [a,b,c]=Array.from({length:3},()=>cabinetAdd(d,"WB-MCM8"));
  link(d,pin(a,"A"),pin(b,"A"));
  link(d,pin(a,"V+"),pin(b,"V+"));
  return {d,a,b,c};
}

test("Равнозначный поиск по обозначениям, номиналам, моделям и сечениям",()=>{
  for(const [a,b] of [["С16","c16"],["QF02","qf-02"],["wb mcm8","WB-MCM8"],["2.5","2,5"],["Велрок","Welrok"]])
    assert.equal(cabinetSearch(a),cabinetSearch(b));
});
test("Дубликат сохраняет геометрию, пропускает занятые позиции и не наследует провода или адреса",()=>{
  const {d,a,b,c}=power();
  Object.assign(a.device,{group:"group",locked:true,lineId:"14",address:"22"});
  const ids=[a.unitId,c.unitId];
  const copy=cabinetDuplicate(d,ids,c.unitId,d.rails[1],5);
  assert.deepEqual(copy.next.items.slice(-2).map(i=>i.startModule),[5-c.startModule,5]);
  assert.equal(new Set(copy.next.items.map(i=>i.device.tag)).size,5);
  assert.deepEqual(copy.next.board.design.wires,d.board.design.wires);
  assert.equal(copy.next.items.at(-2).device.lineId,undefined);
  assert.equal(copy.next.items.at(-2).device.address,undefined);
  assert.equal(cabinetDuplicate(d,ids,c.unitId,d.rails[0],b.startModule).next,null);
  assert.equal(d.items.length,3);
  assert.equal(cabinetDrop(d,a,d.rails[1],2).next,null);
  assert.equal(cabinetDrop(d,b,d.rails[0],0).next,null);
  const start=a.startModule;
  assert.ok(cabinetArrange(d));
  assert.equal(a.startModule,start);
  const auto=cabinetOptimize(d);
  if(auto.next)assert.equal(auto.next.items[0].startModule,start);
});
test("Рамка на нескольких рейках переносится атомарно и сохраняет зазоры",()=>{
  const {d,b,c}=power();
  c.railId=d.rails[1].id;
  const ids=[b.unitId,c.unitId];
  assert.equal(cabinetTranslate(d,ids,b,d.rails[1],4).next,null);
  const {next}=cabinetTranslate(d,ids,b,d.rails[0],5);
  assert.equal(next.items[2].startModule-c.startModule,5-b.startModule);
  assert.equal(next.items[2].railId,c.railId);
  const copied=cabinetTranslate(d,ids,b,d.rails[0],6,true);
  assert.equal(new Set(copied.next.items.map(i=>i.device.tag)).size,5);
  assert.ok(applyCabinetDesign(createProject(),copied.next).changed);
});
test("Перенумерация не затрагивает посторонние аппараты, ключи и связи",()=>{
  const {d,a,b,c}=power();
  a.device.tag="QF-01"; b.device.tag="QF-09"; c.device.tag="QF-07";
  const {moves,next}=cabinetRenumber(d,[c.unitId,b.unitId]);
  assert.deepEqual(moves.map(m=>m.to),["QF-02","QF-03"]);
  assert.equal(d.items[1].device.tag,"QF-09");
  assert.deepEqual(next.board.design.wires,d.board.design.wires);
});
test("Замена показывает несовместимые выводы, не меняет исходный щит и проверяет место",()=>{
  const {d,a,b,c}=power();
  assert.equal(cabinetReplacement(d,b.unitId,"rcbo").error,"conflict");
  assert.equal(cabinetReplacement(d,c.unitId,"rcbo").span,2);
  const ok=cabinetReplacement(d,b.unitId,"IEK ВА47-29");
  assert.equal(ok.error,null);
  assert.equal(ok.target.unitId,b.unitId);
  assert.equal(ok.mappings.length,1);
  assert.equal(cabinetReplacement(d,b.unitId,"WB-MCM8").error,"conflict");
  link(d,pin(a,"N"),pin(cabinetAdd(d,"rcbo"),"N",0));
  const result=cabinetReplacement(d,d.items.at(-1).unitId,"breaker");
  assert.ok(result.lost.length);
  assert.ok(result.error);
  assert.equal(d.items.at(-1).device.code,"rcbo");
});
test("Перенос конца сохраняет реквизиты, отклоняет несовместимые и дублирующие соединения",()=>{
  const {d,a,b,c,w}=power();
  Object.assign(w,{section:"2.5",label:"test",cableId:"8",lineId:"5",core:"3"});
  const {next}=cabinetReconnect(d,0,"to",pin(c,"L",0));
  assert.deepEqual(next.board.design.wires[0],{...w,to:c.unitId});
  assert.equal(w.to,b.unitId);
  assert.ok(cabinetReconnect(d,0,"from",pin(a,"N")).error);
  link(d,pin(a,"L"),pin(c,"L",0));
  assert.equal(cabinetReconnect(d,0,"to",pin(c,"L",0)).error,"duplicated");
});
test("Переподключение жилы, пары и оболочки. Предупреждение о неполной паре",()=>{
  const {d,c}=low();
  for(const [one,whole,n] of [[true,false,1],[false,false,2],[false,true,4]]){
    const plan=cabinetReconnect(d,0,"to",pin(c,"A"),one,whole);
    assert.equal(plan.moved.length,n);
    assert.equal(plan.next.board.design.wires.filter(w=>w.to===c.unitId).length,n);
    if(one)assert.ok(cabinetReview(plan.next).some(r=>r.issue==="missingPair"));
  }
  assert.equal(cabinetReconnect(d,0,"to",pin(c,"B")).error,"incompatible");
});
test("Вставка WB создаёт два участка общей оболочки, внешние кабели не разрезаются",()=>{
  const {d,b,c}=low();
  const {next}=cabinetInsertBus(d,0,c.unitId);
  assert.equal(next.board.design.wires.length,8);
  assert.equal(new Set(cabinetPairs(next).values()).size,2);
  assert.equal(cabinetTrace(next,0).size,8);
  assert.equal(d.board.design.wires.length,4);
  assert.ok(cabinetInsertBus(next,0,b.unitId).error);
  for(const w of d.board.design.wires)w.cableId="1";
  assert.ok(cabinetInsertBus(d,0,c.unitId).error);
});
test("Две шины одного контроллера подсвечиваются независимо",()=>{
  const {d,a,c}=low(),hub=cabinetAdd(d,"sprut");
  c.device.bus="2";
  link(d,pin(hub,"A1"),pin(a,"A"));
  link(d,pin(hub,"A2"),pin(c,"A"));
  const buses=cabinetBuses(d);
  assert.equal(buses.size,2);
  assert.deepEqual([...buses.get("2")],[6,7]);
  assert.equal(cabinetTrace(d,0).size,6);
});
test("Ручной маршрут и блокировка проходят через ZIP, меняют закупку и не затрагивают старые трассы",async()=>{
  const {d,w,b}=power();
  const old=cabinetEstimate(d);
  const points=[[120,286],[120,315],[207,315],[207,102]];
  const bends=cabinetBend(points,1,[150,410]);
  assert.deepEqual(bends,[[120,410],[207,410]]);
  const more=cabinetBend(points,1,[165,315],true);
  assert.equal(more.length,4);
  const def={a:{x:120,w:44,y:104,h:184,row:0},b:{x:240,w:44,y:106,h:184,row:0},w,route:"duct",index:0,width:650,height:600,rows:2};
  const normal=cabinetPathPoints(def).pts;
  assert.equal(normal.length,6);
  w.bends=bends;b.device.locked=true;
  const manual=cabinetPathPoints(def).pts;
  assert.equal(manual[1][0],manual[0][0]);
  assert.equal(manual.at(-2)[0],manual.at(-1)[0]);
  assert.notEqual(cabinetEstimate(d).length,old.length);
  const saved=applyCabinetDesign(createProject(),d);
  const {project}=await unpackProject(await packProject(saved.project,new Map()));
  const opened=cabinetRead(project,saved.boardId);
  assert.deepEqual(opened.board.design.wires[0].bends,bends);
  assert.equal(opened.items[1].device.locked,true);
  const report=cabinetPurchase(project,[saved.boardId]);
  const row=report.rows.find(r=>r.kind==="wire");
  assert.equal(row.base,cabinetEstimate(opened).length/1000);
  assert.deepEqual(row.targets,[{board:saved.boardId,wires:[0]}]);
  assert.ok(report.rows.every(r=>r.targets.length));
});

test("Оболочка целиком переезжает на вторую группу винтов. Разные каналы контроллера не становятся шлейфом",()=>{
  const {d}=low();
  const relay=cabinetAdd(d,"WB-MR6LV/S");
  const plan=cabinetReconnect(d,0,"to",pin(relay,"A",1,1),false,true);
  assert.deepEqual(plan.next.board.design.wires.map(w=>w.toPin),["↓9 A","↓10 B","↓7 V+","↓8 GND"]);
  const controller=cabinetAdd(d,"sprut");
  assert.ok(cabinetInsertBus(d,0,controller.unitId).error);
});
test("При замене обновляется ширина нового аппарата в монтажных данных черновика",()=>{
  const d=cabinetNew("power","Test");
  cabinetAdd(d,"rcbo");
  const {project,boardId}=applyCabinetDesign(createProject(),d);
  const old=cabinetRead(project,boardId),id=old.items[0].unitId;
  const plan=cabinetReplacement(old,id,"breaker");
  const result=applyCabinetDesign(project,plan.next);
  assert.equal(result.project.equipmentUnits.find(u=>u.id===id).mounting.widthModules,1);
  assert.equal(project.equipmentUnits.find(u=>u.id===id).mounting.widthModules,2);
});
