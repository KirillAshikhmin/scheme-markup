import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetRead,cabinetCombDrop} from "../src/cabinet.js";
import {cabinetCombs,cabinetCombPlan,cabinetCombTap,cabinetSetComb} from "../src/cabinetCombs.js";
import {cabinetEdges} from "../src/cabinetLayout.js";
import {cabinetEstimate} from "../src/cabinetOptimize.js";
import {cabinetPurchase} from "../src/cabinetPurchase.js";
import {cabinetLink} from "../src/cabinetLink.js";
import {cabinetPorts} from "../src/cabinetPorts.js";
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
