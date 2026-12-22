import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetRead,cabinetCombDrop,cabinetRemoveWire} from "../src/cabinet.js";
import {cabinetCombs,cabinetCombPlan,cabinetCombTap,cabinetSetComb} from "../src/cabinetCombs.js";
import {cabinetEdges} from "../src/cabinetLayout.js";
import {cabinetEstimate} from "../src/cabinetOptimize.js";
import {cabinetPurchase} from "../src/cabinetPurchase.js";
import {cabinetLink} from "../src/cabinetLink.js";
import {cabinetPorts,cabinetConnections} from "../src/cabinetPorts.js";
import {cabinetGenerate} from "../src/cabinetWires.js";
import {applyCabinetDesign,createProject} from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";

function row(codes=Array(5).fill("breaker")){
  const d=cabinetNew("power","Test",2,18);
  cabinetAdd(d,"main");
  for(const code of codes)cabinetAdd(d,code);
  return d;
}
function draw(d,a,b,run,kind){
  return cabinetCombPlan(d,d.items[a],d.items[b],run,kind);
}
function wire(d,source,target,signal="L1"){
  const w={from:d.items[source].unitId,to:d.items[target].unitId,start:signal,end:signal,signal};
  d.board.design.wires.push(w);
  return w;
}
function contact(item,side,name="L"){
  return {unitId:item.unitId,pin:cabinetPorts(item).find(p=>p.name===name&&p.side===side)};
}
const installed=d=>cabinetCombs(d).runs.filter(r=>r.kind);

test("Гребёнка мышью без питания, изменение длины за оба края, перенос и снятие",()=>{
  const d=row();
  const copy=structuredClone(d);
  const a=draw(d,3,2);
  assert.deepEqual(d,copy);
  assert.equal(a.run.kind,"PIN");
  assert.deepEqual(a.run.open,["L1"]);
  assert.deepEqual(a.run.items.map(i=>i.device.tag),d.items.slice(2,4).map(i=>i.device.tag));
  const b=draw(a.next,3,1,a.run);
  const c=draw(b.next,1,5,b.run);
  assert.equal(c.run.items.length,5);
  assert.ok(draw(c.next,1,5,c.run).unchanged);
  const move=cabinetCombDrop(c.next,c.run,c.next.rails[1],3,6);
  assert.equal(installed(move.next)[0].rail.id,c.next.rails[1].id);
  const e=draw(c.next,5,4,c.run);
  assert.equal(e.run.items.length,2);
  assert.equal(e.next.board.design.wires.length,2);
  const removed=draw(e.next,4,4,e.run);
  assert.deepEqual(removed.next.board.design.wires,[]);
  assert.equal(draw(d,1,1).error,"combRow");
});

test("Зубья не создают вводов или метража. Один подвод за винт питает группу и сохраняется в ZIP",async()=>{
  const d=draw(row(),1,4).next;
  assert.equal(cabinetEdges(d.board.design,800).size,0);
  assert.equal(cabinetEstimate(d).length,0);
  const open=applyCabinetDesign(createProject(),d);
  const purchase=cabinetPurchase(open.project,[open.boardId]);
  assert.equal(purchase.cuts.length,0);
  assert.ok(purchase.warnings.some(w=>JSON.stringify(w).includes("Без питания")));
  const from=contact(d.items[0],1),to=contact(d.items[3],0);
  const plan=cabinetLink(d,from,to);
  assert.equal(plan.extra?.length,1,plan.error);
  const [lead]=plan.extra;
  assert.deepEqual(cabinetLink(d,to,from).extra,[lead]);
  const list=d.board.design.wires;
  list[list.findIndex(w=>w.to===lead.to)]=lead;
  assert.deepEqual(installed(d)[0].open,[]);
  assert.equal(cabinetLink(d,from,contact(d.items[2],0)).error,"combConflict");
  const saved=applyCabinetDesign(createProject(),d);
  const {project}=await unpackProject(await packProject(saved.project,new Map()));
  const opened=cabinetRead(project,saved.boardId);
  const run=installed(opened)[0];
  assert.deepEqual(run.open,[]);
  assert.equal(run.wires.filter(w=>w.combTap).length,3);
  assert.equal(cabinetPurchase(project,[saved.boardId]).cuts.length,1);
  const copy=structuredClone(opened);
  cabinetGenerate(project,copy);
  assert.equal(cabinetCombs(copy).invalid.length,0);
  assert.equal(installed(copy).length,1);
  cabinetSetComb(opened,run,"");
  assert.equal(opened.board.design.wires.length,1);
  assert.equal(opened.board.design.wires[0].toPin,to.pin.key);
  list[list.indexOf(lead)]=cabinetCombTap(lead);
  assert.deepEqual(installed(d)[0].open,["L1"]);
});

test("От EKF к IEK через АВДТ. Отдельная нейтраль и существующий подвод остаются на своих местах",()=>{
  const d=row(["EKF ВА47-63N","EKF ВА47-63N","EKF ВА47-63N","EKF АВДТ-63N","IEK ВА47-29"]);
  const feed=wire(d,0,4);
  const n=wire(d,0,4,"N");
  const a=draw(d,1,3);
  const b=draw(a.next,1,5,a.run);
  assert.deepEqual(b.run.teeth,[0,1,2,3,5]);
  assert.deepEqual(b.run.open,[]);
  assert.deepEqual(b.next.board.design.wires.find(w=>w.signal==="N"),n);
  const c=draw(b.next,1,2,b.run);
  assert.deepEqual(c.run.open,["L1"]);
  assert.deepEqual(c.next.board.design.wires.filter(w=>!w.combTap),[{...feed,auto:false},n]);
});

test("Расширение PIN с QF5 до L на QD4 распознаёт один выход KV при явном и автоматическом адресе",async()=>{
  const d=cabinetNew("power","Test",1,12);
  const kv=cabinetAdd(d,"Welrok D2W-63"),xn=cabinetAdd(d,"neutral");
  for(const tag of ["QF1","QF2","QF3","QF5"])cabinetAdd(d,tag==="QF5"?"IEK ВА47-29":"EKF ВА47-63N",{tag});
  const qd=cabinetAdd(d,"EKF АВДТ-63N",{tag:"QD4"});
  const phase=wire(d,0,6),n=wire(d,1,6,"N");
  for(const item of d.items.slice(2,6)){
    const plan=cabinetLink(d,contact(kv,1,"2:L"),contact(item,0));
    d.board.design.wires.push(...plan.extra);
  }
  const a=draw(d,2,5);
  assert.equal(a.run.wires.length,4);
  const b=draw(a.next,2,6,a.run);
  assert.ok(b.run,b.error);
  assert.deepEqual(b.run.teeth,[0,1,2,3,4]);
  assert.equal(b.run.wires.at(-1).to,qd.unitId);
  assert.equal(b.run.wires.at(-1).signal,"L1");
  assert.deepEqual(b.next.board.design.wires[1],n);
  const {assignments,uses}=cabinetConnections(b.next);
  const output=assignments.get(b.run.wires[0]).from;
  assert.equal(output.key,"↓1 2:L");
  assert.equal(uses.get(output),1);
  assert.equal(assignments.get(b.run.wires.at(-1)).to.key,"↑1 L");
  assert.equal(assignments.get(b.next.board.design.wires[1]).to.key,"↑2 N");
  const saved=applyCabinetDesign(createProject(),b.next);
  const {project}=await unpackProject(await packProject(saved.project,new Map()));
  const after=cabinetRead(project,saved.boardId);
  assert.deepEqual(installed(after)[0].teeth,b.run.teeth);
  const order=cabinetPurchase(project,[saved.boardId]);
  assert.equal(order.cuts.length,2);
  assert.match(order.rows.find(r=>r.kind==="comb").spec,/90 мм/);
  const c=draw(b.next,2,5,b.run);
  assert.deepEqual(c.next.board.design.wires[0],{...phase,auto:false});
  assert.equal(c.next.board.design.wires[1].from,xn.unitId);
  for(const change of [{fromPin:"↑1 1:L"},{from:xn.unitId},{start:"1:L"}]){
    const bad=structuredClone(a.next);
    Object.assign(bad.board.design.wires[0],change);
    assert.equal(draw(bad,2,6,installed(bad)[0]).error,"combConflict");
  }
});

test("Неоднозначный выход распределителя нельзя автоматически приравнять к выбранному винту",()=>{
  const d=cabinetNew("power","Test",1,18);
  cabinetAdd(d,"busbar");
  cabinetAdd(d,"breaker");
  cabinetAdd(d,"rcbo");
  wire(d,0,1).fromPin="↓1 L";
  wire(d,0,2);
  assert.equal(draw(d,1,2).error,"combConflict");
});

test("Две совместимые гребёнки объединяются целиком. FORK и PIN вместе запрещены",()=>{
  const a=draw(row(),1,2,null,"FORK");
  const b=draw(a.next,4,5,null,"FORK");
  const first=installed(b.next)[0];
  const c=draw(b.next,1,4,first);
  assert.equal(c.run.kind,"FORK");
  assert.equal(c.run.items.length,5);
  assert.equal(installed(c.next).length,1);
  cabinetSetComb(b.next,b.run,"PIN");
  assert.equal(draw(b.next,1,4,first).error,"combConflict");
});

test("Пропуск, другая рейка, неподходящие контакты, разные источники и фазы блокируют жест",()=>{
  for(const mutate of [
    d=>d.items[2].startModule+=6,
    d=>d.items[2].railId=d.rails[1].id,
    d=>d.items[2].device.pins="custom",
    d=>d.items[2].device.phase="L2",
    d=>d.items[2].spanModules=2,
    d=>wire(d,0,2).from=null,
    d=>wire(d,0,2).toPin="↓1 L",
    d=>wire(d,0,2).clampId="x",
    d=>wire(d,1,2),
    d=>{cabinetAdd(d,"main");wire(d,0,1);wire(d,6,2);}
  ]){
    const d=row();
    mutate(d);
    const copy=structuredClone(d);
    assert.ok(draw(d,1,3).error,String(mutate));
    assert.deepEqual(d,copy);
  }
  const d=row();
  d.board.design.phases=3;
  d.items[2].device.phase="L2";
  d.items[3].device.phase="L3";
  const a=draw(d,1,3);
  assert.equal(a.run.pattern,"L1·L2·L3");
  assert.deepEqual(a.run.open,["L1","L2","L3"]);
});

test("На трёхфазной гребёнке можно последовательно завести три фазы с разных клемм одного ввода",()=>{
  const base=cabinetNew("power","Test",2,18,3);
  cabinetAdd(base,"main3");
  for(const phase of ["L1","L2","L3","L1","L2","L3"])cabinetAdd(base,"breaker").device.phase=phase;
  cabinetAdd(base,"main3");
  const d=draw(base,1,6).next;
  for(const i of [1,2,3]){
    const target=contact(d.items[i],0),signal="L"+i;
    if(i>1)assert.equal(cabinetLink(d,contact(d.items[7],1,signal),target).error,"combConflict");
    const plan=cabinetLink(d,contact(d.items[0],1,signal),target);
    assert.ok(plan.extra,plan.error);
    const wires=d.board.design.wires;
    wires[wires.findIndex(w=>w.to===target.unitId)]=plan.extra[0];
    assert.deepEqual(installed(d)[0].open,["L1","L2","L3"].slice(i));
  }
  assert.equal(draw(d,1,4,installed(d)[0]).run.pattern,"L1·L2·L3");
});

test("На одном индексе можно удалить подвод или снять гребёнку, не затрагивая аппараты",()=>{
  const base=row();
  wire(base,0,1);
  const {next:d,index}=draw(base,1,3);
  assert.equal(index,0);
  const before=structuredClone(d);
  const cut=cabinetRemoveWire(d,index);
  assert.equal(installed(cut)[0].wires.length,3);
  assert.deepEqual(installed(cut)[0].open,["L1"]);
  assert.equal(cabinetEstimate(cut).length,0);
  const detached=cabinetRemoveWire(d,index,true);
  assert.deepEqual(installed(detached),[]);
  assert.deepEqual(detached.board.design.wires,[{...base.board.design.wires[0],auto:false}]);
  assert.deepEqual(detached.items,base.items);
  assert.deepEqual(cabinetRemoveWire(cut,1,true).board.design.wires,[]);
  assert.equal(cabinetRemoveWire(detached,0,true),null);
  assert.equal(cabinetRemoveWire(d,-1),null);
  assert.equal(cabinetRemoveWire(d,d.board.design.wires.length),null);
  assert.deepEqual(d,before);
});

test("У АВДТ два полюса. Удлинение гребёнки L и N сохраняет оба, переход на одну фазную шину запрещён",()=>{
  const d=row(["rcbo","rcbo","rcbo","breaker"]);
  wire(d,0,1);
  wire(d,0,1,"N");
  const a=draw(d,1,2);
  const b=draw(a.next,1,3,a.run);
  assert.equal(b.run.pattern,"L1·N");
  assert.equal(b.run.wires.length,6);
  assert.deepEqual(b.run.open,[]);
  assert.equal(draw(b.next,1,4,b.run).error,"combConflict");
});
