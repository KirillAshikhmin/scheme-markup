import {equipmentSchedule} from "../src/equipmentRead.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as tables from "../src/tables.js";
import {equipmentProjectFixture} from "./fixtures/equipmentProject.js";
test("equipment schedule export uses the shared quantity reader, including material and kits",()=>{
 assert.equal(typeof tables.equipmentScheduleTable,"function");
 const p=equipmentProjectFixture(),schedule=equipmentSchedule(p),table=tables.equipmentScheduleTable(p,null);
 const rows=table.groups.find(group=>group.id==="quantities").rows;
 assert.equal(rows.length,schedule.quantities.length);
 for(const [index,quantity]of schedule.quantities.entries()){
   assert.deepEqual(rows[index].quantity,quantity);
   assert.ok(rows[index].cells.some(cell=>typeof cell==="string"&&cell.includes(quantity.unit==="lengthMm"?"м":quantity.unit==="kit"?"компл.":"шт.")));
 }
 assert.ok(tables.toCsv(table).includes("5"));
 assert.equal(table.totalCount,undefined,"metres and pieces have no mixed grand total");
});
test("equipment schedule export keeps unconfirmed placements separate from real quantities",()=>{
 assert.equal(typeof tables.equipmentScheduleTable,"function");
 const p=equipmentProjectFixture();delete p.equipmentUnits;delete p.equipmentFunctions;delete p.equipmentKits;delete p.equipmentSelections;
 p.placements=p.placements.map(({unitId,functionId,bindingRole,...row})=>row);
 const table=tables.equipmentScheduleTable(p,null);
 assert.equal(table.groups.find(group=>group.id==="quantities").rows.length,0);
 const old=table.groups.find(group=>group.id==="legacy").rows;
 assert.equal(old.length,1);assert.equal(old[0].placementCount,1);
 assert.ok(old[0].cells.includes("Не задано"));
 assert.match(tables.toMarkdown(table),/физическое количество не подтверждено/i);
});
test("legacy display references do not multiply physical supply in the export",()=>{
 assert.equal(typeof tables.equipmentScheduleTable,"function");
 const p=equipmentProjectFixture();
 p.placements.push({...p.placements[0],id:"2",markId:"2",bindingRole:"reference"});
 const table=tables.equipmentScheduleTable(p,null);
 const quantities=table.groups.find(group=>group.id==="quantities").rows.map(row=>row.quantity);
 assert.deepEqual(quantities,equipmentSchedule(equipmentProjectFixture()).quantities);
});

test("CLI summary reads the same physical supply and keeps old placements as a separate reference",async()=>{
 const {objectSummary,commandTables}=await import("../tools/schemeData.mjs");
 const p=equipmentProjectFixture(),schedule=equipmentSchedule(p),summary=objectSummary(p);
 assert.deepEqual(summary.equipmentQuantities,schedule.quantities);
 assert.equal(summary.equipmentPlacements[0].placements,1);
 const rendered=commandTables("summary",summary,p).find(table=>table.kind==="equipmentSchedule");
 assert.ok(rendered);assert.deepEqual(rendered.schedule.quantities,schedule.quantities);
});

import {createProject,addEquipmentFunction,addEquipmentSelection} from "../src/model.js";
import {equipmentPublicSummary} from "../src/equipmentReports.js";
import {viewLinkStrip} from "../src/viewLink.js";
test("unassigned functions and selection needs survive CSV, CLI and opted-in public output without purchasing fictitious units",async()=>{
 let p=addEquipmentFunction(createProject(),{label:"Unresolved control function",kind:"control",endpoints:[],markIds:[]}).project;
 p=addEquipmentSelection(p,{label:"Select one controller",requiredKind:"device",requiredQuantity:{unit:"piece",value:1},candidateEquipmentIds:[],fulfilledUnitIds:[],modelStatus:"proposed",requirements:{description:"PRIVATE REQUIREMENTS"},evidence:{status:"owner",source:"PRIVATE SOURCE"}}).project;
 const before=JSON.stringify(p),table=tables.equipmentScheduleTable(p),schedule=equipmentSchedule(p);
 assert.equal(table.groups.find(group=>group.id==="functions")?.rows.length,1);
 assert.equal(table.groups.find(group=>group.id==="selections")?.rows.length,1);
 assert.deepEqual(table.groups.find(group=>group.id==="quantities").rows,[]);
 for(const group of table.groups.filter(group=>["functions","selections"].includes(group.id)))for(const row of group.rows)assert.deepEqual(row.cells.slice(3,6),[null,null,null],"functional needs never become physical supply counts");
 assert.deepEqual(table.schedule.selections,schedule.selections);
 const csv=tables.toCsv(table);for(const label of ["Unresolved control function","Select one controller","Осталось: 1 шт.","Предложено"])assert.ok(csv.includes(label),label);
 const {objectSummary,commandTables}=await import("../tools/schemeData.mjs");
 assert.ok(tables.toCsv(commandTables("equipment",null,p)[0]).includes("Select one controller"));
 const shared=equipmentPublicSummary(p),publicProject=viewLinkStrip(p,{includeEquipment:true});
 assert.deepEqual(publicProject.publicEquipment,shared);
 const rendered=tables.toCsv(tables.equipmentScheduleTable(publicProject));
 for(const label of ["Unresolved control function","Select one controller","Осталось: 1 шт."])assert.ok(rendered.includes(label),label);
 for(const token of ["PRIVATE REQUIREMENTS","PRIVATE SOURCE","candidateEquipmentIds","fulfilledUnitIds"])assert.equal(JSON.stringify(shared).includes(token),false,token);
 assert.deepEqual(objectSummary(publicProject).equipmentSummary,shared);
 assert.equal(JSON.stringify(p),before);
});
