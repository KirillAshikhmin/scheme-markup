import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, createProject, createRoutingLine, applyRoutingPatch } from "../src/model.js";
import * as presentation from "../src/routing/presentation.js";

export function quantityFixture(labels = ["Рабочий", "Резервный"]) {
  const made = addScheme(createProject({name:"Синтетический объект"}), {name:"Первый этаж",width:1000,height:500});
  const endpoint = (xMm,label) => ({schemeId:made.scheme.id,label,position:{xMm,yMm:0,zRef:"floor",offsetMm:0}});
  let p = createRoutingLine(made.project,{label:"Линия",system:"power",source:endpoint(0,"Щит"),recipients:[endpoint(1234,"Нагрузка")]}).project;
  const base = p.routingCables[0];
  const profileSnapshot={id:"0",label:"Паспорт",family:"cable",revision:1,source:{document:"Синтетический"},data:{execution:"ВВГ",material:"Cu",cores:[{label:"1",sectionMm2:2.5},{label:"2",sectionMm2:2.5}]}};
  p = applyRoutingPatch(p,{settings:{startAllowanceMm:100,endAllowanceMm:100,otherInstalledAllowanceMm:50,purchasePercent:10},put:{routingCables:labels.map((label,i)=>({...base,label,id:i?undefined:base.id,status:i===1?"reserve":"connected",profileSnapshot}))}}).project;
  return p;
}

test("one selected output uses full precision for grouped procurement and the same tables for print", () => {
  assert.equal(typeof presentation.buildRoutingOutputSnapshot,"function","нужен единый снимок выдачи");
  const project=quantityFixture(), snapshot=presentation.buildRoutingOutputSnapshot(project);
  assert.equal(snapshot.schedule.cables[0].routeM,1.234);
  assert.equal(snapshot.schedule.cables[0].installedM,1.484);
  assert.ok(Math.abs(snapshot.schedule.cables[0].purchaseExtraM-.1484)<1e-12);
  assert.ok(Math.abs(snapshot.schedule.procurement[0].purchaseM-3.2648)<1e-12);
  assert.equal(snapshot.schedule.procurement[0].purchaseRoundedM,3.3);
  assert.ok(Math.abs(snapshot.schedule.procurement[0].roundingM-.0352)<1e-12);
  assert.equal(snapshot.schedule.procurement[0].reserveCableIds.length,1);
  const journal=snapshot.tables.find(t=>t.kind==="journal"), printed=snapshot.sheets.find(s=>s.kind==="journal");
  assert.deepEqual(printed.headers,journal.headers);
  assert.deepEqual(printed.rows,journal.rows);
  assert.ok(Object.isFrozen(journal.rows[0]));
  project.routingCables[0].label="Новое название";
  assert.equal(journal.rows[0][0],"Рабочий");
});
