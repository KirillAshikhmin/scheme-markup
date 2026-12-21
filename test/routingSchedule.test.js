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

test("путь без закупки и штатный провод видны в журнале, обычный резерв входит в заказ",()=>{
  const project=quantityFixture(["Провод","Путь","Комплект","Запас"]);
  const [,path,lead,stock]=project.routingCables;
  path.routingReservation={kind:"routeReservation",procurement:"none"};
  path.profileSnapshot=null;
  lead.profileSnapshot={...lead.profileSnapshot,data:{execution:"NTC",factoryLead:{suppliedWithSensor:true,minimumLengthMm:3500}}};
  stock.status="reserve";
  const {schedule,tables}=presentation.buildRoutingOutputSnapshot(project);
  assert.deepEqual(schedule.cables.map(c=>c.purchaseM),[1.6324,0,0,1.6324]);
  assert.equal(schedule.cables[2].electricalM,1.484);
  assert.equal(schedule.procurement.length,1);
  assert.deepEqual(schedule.procurement[0].reserveCableIds,[stock.id]);
  assert.deepEqual(presentation.routingCableTypeSummary(schedule.cables)[0].cableIds,[project.routingCables[0].id,stock.id]);
  assert.equal(tables.find(x=>x.kind==="journal").rows.length,4);
  assert.equal(tables.find(x=>x.kind==="procurement").rows.length,1);
  path.status="connected";
  assert.ok(presentation.buildCableSchedule(project).cables[1].purchaseM>0);
});
test("надбавка только на удлинитель со стороны датчика, полная электрическая длина сохраняется",()=>{
  const p=quantityFixture(["Сигнал"]);
  const line=p.routingLines[0], cable=p.routingCables[0];
  line.settings.leakDetection={planSupply:"extended",factoryPlanningM:1};
  const get=()=>presentation.buildCableSchedule(p).cables[0];
  const row=get();
  assert.equal(row.electricalM,1.484);
  assert.ok(Math.abs(row.purchaseM-0.5324)<1e-10);
  assert.equal(presentation.routingCableTypeSummary([row])[0].installedM,0.484);
  line.members=[];
  assert.ok(get().purchaseM>1.6);
  cable.profileSnapshot.data.factoryLead={suppliedWithSensor:true,nominalLengthMm:1000,requiresExtension:true};
  assert.equal(get().purchaseM,null);
});

test("выдача и сводка не дробят одинаковую марку по назначению жил и расчёту КЗ",()=>{
  const p=quantityFixture(["Питание","После реле"]);
  const profile=structuredClone(p.routingCables[1].profileSnapshot);
  profile.data.cores[0].function="switchedPhase";
  profile.data.shortCircuitDesign={status:"proposed"};
  p.routingCables[1].profileSnapshot=profile;
  const snapshot=presentation.buildCableSchedule(p);
  assert.equal(snapshot.procurement.length,1);
  assert.equal(snapshot.cables[1].profileSnapshot.data.cores[0].function,"switchedPhase");
  profile.data.ratedVoltageV=660;
  const other=presentation.buildCableSchedule(p);
  assert.equal(other.procurement.length,2);
  assert.equal(presentation.routingCableTypeSummary(other.cables).length,2);
});
