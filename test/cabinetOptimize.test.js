import test from "node:test";
import assert from "node:assert/strict";
import {cabinetNew,cabinetAdd,cabinetMove,cabinetRead,cabinetFits} from "../src/cabinet.js";
import {cabinetGenerate} from "../src/cabinetWires.js";
import {cabinetOptimize,cabinetEstimate} from "../src/cabinetOptimize.js";
import {cabinetCombs,cabinetSetComb} from "../src/cabinetCombs.js";
import {createProject,applyCabinetDesign} from "../src/model.js";

const nets=d=>d.board.design.wires.map(({comb,combSet,...rest})=>rest);
function build(){
  const d=cabinetNew("power","Test",2,12);
  const bus=cabinetAdd(d,"busbar",{width:6});
  bus.device.pin=true;
  const a=cabinetAdd(d,"rcbo"),b=cabinetAdd(d,"rcbo");
  cabinetMove(d,a,d.rails[1],1);
  cabinetMove(d,b,d.rails[1],9);
  cabinetGenerate({},d);
  return d;
}
test("Оптимизация объединяет разнесённые АВДТ и сокращает длину без изменения цепей и исходного объекта",()=>{
  const d=build();
  d.rails[1].keepouts=[{unit:"mm",start:72,end:108}];
  const before=structuredClone(d);
  const {next,after}=cabinetOptimize(d);
  assert.deepEqual(before,d);
  assert.ok(next);
  assert.deepEqual(next.items[0],d.items[0]);
  assert.deepEqual(next.rails,d.rails);
  assert.deepEqual(nets(next),nets(d));
  assert.deepEqual(after,cabinetEstimate(next));
  assert.ok(after.length<cabinetEstimate(d).length);
  assert.equal(after.combs,1);
  assert.equal(after.covered,2);
  assert.equal(after.saved,2);
  assert.deepEqual(cabinetCombs(next).invalid,[]);
  for(const i of next.items)assert.ok(cabinetFits(next,i,next.rails.find(r=>r.id===i.railId),i.startModule));
});
test("При тепловом резерве сохраняются занятые позиции. Более плотный вариант выбирают отдельно",()=>{
  const d=build();
  d.board.design.cooling=2;
  const r=cabinetOptimize(d);
  assert.equal(r.after.combs,0);
  assert.deepEqual((r.next||d).items.map(i=>i.startModule).sort(),[0,1,9]);
  assert.equal(cabinetOptimize(d,false).after.combs,1);
  d.items.forEach(i=>i.device.pin=true);
  assert.equal(cabinetOptimize(d,false).next,null);
});
test("Оптимизация не объединяет разные источники, явные клеммы и разные нули",()=>{
  for(const field of ["L1","N","toPin","route"]){
    const d=build();
    const [bus,a,b]=d.items;
    const w=d.board.design.wires.find(w=>w.to===b.unitId&&w.signal===(field==="N"?"N":"L1"));
    if(field==="toPin")w.toPin="↑1 L";
    else if(field==="route")w.route="left";
    else w.from=cabinetAdd(d,"busbar",{width:2}).unitId;
    assert.equal(cabinetOptimize(d).after.combs,0);
    assert.equal(bus.startModule,0);
    assert.ok(a.railId);
  }
});
test("Поставленная вручную FORK сохраняет тип, выводы и места. Предложение записывается одной командой",()=>{
  const d=build();
  const [,a,b]=d.items;
  cabinetMove(d,b,d.rails[1],a.startModule+a.spanModules);
  cabinetAdd(d,"breaker");
  cabinetAdd(d,"breaker");
  cabinetGenerate({},d);
  cabinetSetComb(d,cabinetCombs(d).runs.find(r=>r.items.includes(a)),"FORK");
  const original=applyCabinetDesign(createProject("Test"),d);
  const draft=cabinetRead(original.project,original.boardId);
  const r=cabinetOptimize(draft);
  assert.ok(r.next);
  assert.equal(r.after.combs,2);
  const result=applyCabinetDesign(original.project,r.next);
  assert.ok(result.changed);
  const after=cabinetRead(result.project,original.boardId);
  assert.deepEqual(nets(after),nets(draft));
  assert.deepEqual(after.items.slice(1,3),draft.items.slice(1,3));
  assert.deepEqual(cabinetCombs(after).runs.map(r=>r.kind).sort(),["FORK","PIN"]);
  assert.deepEqual(cabinetEstimate(after),r.after);
});
test("Слаботочный шкаф сокращает магистраль без переназначения RS-485 и перемещения закреплённого контроллера",()=>{
  const d=cabinetNew("low","X",2,24);
  const hub=cabinetAdd(d,"sprut");
  hub.device.pin=true;
  const remote=cabinetAdd(d,"WB-MCM8");
  cabinetMove(d,remote,d.rails[1],21);
  cabinetGenerate({},d);
  const r=cabinetOptimize(d);
  assert.ok(r.after.length<r.before.length);
  assert.equal(r.after.combs,0);
  assert.deepEqual(nets(r.next),nets(d));
  assert.deepEqual(r.next.items[0],hub);
  d.board.design.wires=[];
  assert.equal(cabinetOptimize(d).next,null);
});

test("Оптимизация оставляет резерв конкретной рейки свободным",()=>{
  const d=build();
  d.board.reserve=[{scope:"rail",railId:d.rails[0].id,kind:"modules",value:6,rounding:"ceil"}];
  const r=cabinetOptimize(d);
  assert.ok(r.next);
  assert.equal(r.after.combs,1);
  assert.deepEqual(r.next.items.filter(i=>i.railId===d.rails[0].id),[d.items[0]]);
  assert.deepEqual(r.next.board.reserve,d.board.reserve);
});
