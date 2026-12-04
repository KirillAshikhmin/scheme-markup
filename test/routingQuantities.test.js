import test from "node:test";
import assert from "node:assert/strict";
import { createProject, addScheme, createRoutingLine, applyRoutingPatch } from "../src/model.js";
const calc = await import("../src/routing/calculations.js").catch(error => { if(error.code === "ERR_MODULE_NOT_FOUND") return {}; throw error; });
const presentation = await import("../src/routing/presentation.js");
function fixture() {
  const made=addScheme(createProject({name:"Количество"}),{name:"Этаж",width:1000,height:500});
  const endpoint=(x,z)=>({schemeId:made.scheme.id,label:"Точка",position:{xMm:x,yMm:0,zRef:"floor",offsetMm:z}});
  let project=createRoutingLine(made.project,{label:"К1",system:"power",source:endpoint(0,0),recipients:[endpoint(6000,8000)]}).project;
  project=applyRoutingPatch(project,{settings:{startAllowanceMm:500,endAllowanceMm:500,otherInstalledAllowanceMm:0,purchasePercent:10}}).project;
  project.routingCables[0].profileSnapshot={id:"0",label:"Синтетический",family:"cable",revision:1,source:{document:"Тест"},data:{execution:"X",material:"Cu",insulation:"PVC",cores:[{label:"1",sectionMm2:2.5},{label:"2",sectionMm2:2.5}]}};
  return project;
}
test("T08: количества используют XYZ, запасы и каждый проход walk, один кабель не множится ролями",()=>{
  assert.equal(typeof calc.buildCalculationInput,"function","нужен расчётный снимок");
  const p=fixture(),before=structuredClone(p);
  let built=calc.buildCalculationInput(p), result=calc.calculateCableQuantities(built.input),row=result.cables[0];
  assert.equal(row.routeM,10);assert.equal(row.installedM,11);assert.equal(row.electricalM,11);assert.equal(row.purchaseExtraM,1.1);assert.equal(row.purchaseM,12.1);
  assert.deepEqual(p,before);assert.equal(result.status,"complete");
  const c={...p.routingCables[0],walk:[{segmentId:"1",reverse:false},{segmentId:"1",reverse:true},{segmentId:"1",reverse:false}],roles:[{lineId:"1",coreMap:[]},{lineId:"1",coreMap:[{role:"DA"}]}]};
  const repeated=applyRoutingPatch(p,{put:{routingCables:[c]}}).project;
  result=calc.calculateCableQuantities(calc.buildCalculationInput(repeated).input);assert.equal(result.cables.length,1);assert.equal(result.cables[0].routeM,30);assert.equal(result.cables[0].purchaseM,34.1);
  const reserve={...p.routingCables[0],id:undefined,status:"reserve",to:{nodeId:"2"}};
  const two=applyRoutingPatch(p,{put:{routingCables:[reserve]}}).project;
  result=calc.calculateCableQuantities(calc.buildCalculationInput(two).input);assert.equal(result.cables.length,2);assert.equal(result.procurement[0].purchaseM,24.2);assert.equal(result.cables[1].status,"reserve");
});

test("T08: журнал различает наследование/null/0 и точное исполнение, округляет только представление",()=>{
  assert.equal(typeof presentation.buildCableSchedule,"function","нужен журнал с отдельным округлением закупки");
  let p=fixture();
  const base=p.routingCables[0];
  p=applyRoutingPatch(p,{put:{routingCables:[{...base,allowance:{purchasePercent:0}},{...base,id:undefined,allowance:{startAllowanceMm:0}},{...base,id:undefined,allowance:{purchasePercent:null}}]}}).project;
  let input=calc.buildCalculationInput(p).input,r=calc.calculateCableQuantities(input);
  assert.equal(r.cables[0].purchaseM,11);assert.equal(r.cables[1].installedM,10.5);assert.equal(r.cables[2].purchaseM,null);assert.equal(r.cables[2].electricalM,11);assert.equal(r.status,"partial");
  assert.equal(r.cables[0].allowanceSources.endAllowanceMm.source,"project");assert.equal(r.cables[1].allowanceSources.startAllowanceMm.source,"cable");
  p=fixture();p.routingCables[0].allowance={otherInstalledAllowanceMm:.123};
  const original=calc.calculateCableQuantities(calc.buildCalculationInput(p).input);const schedule=presentation.buildCableSchedule(p,original);
  assert.equal(original.cables[0].installedM,11.000123);assert.equal(schedule.procurement[0].purchaseRoundedM,12.2);assert.ok(Math.abs(schedule.procurement[0].roundingM-.0998647)<1e-10);
  assert.equal(schedule.cables[0].display.installedM,"11");assert.equal(schedule.report.electricalChecked,false);assert.equal(original.procurement[0].purchaseRoundedM,undefined);
  for(const change of [{execution:"X-fr"},{material:"Al"},{cores:[{label:"1",sectionMm2:4},{label:"2",sectionMm2:2.5}]}]){
    const cable=structuredClone(base);delete cable.id;cable.profileSnapshot.data={...cable.profileSnapshot.data,...change};
    p=applyRoutingPatch(p,{put:{routingCables:[cable]}}).project;
  }
  r=calc.calculateCableQuantities(calc.buildCalculationInput(p).input);assert.equal(r.procurement.length,4);
  p.routingCables[0].allowance.startAllowanceMm=null;r=calc.calculateCableQuantities(calc.buildCalculationInput(p).input);assert.equal(r.cables[0].installedM,null);
});
