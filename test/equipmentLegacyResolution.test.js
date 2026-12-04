import {equipmentSchedule} from "../src/equipmentRead.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import {equipmentProjectFixture} from "./fixtures/equipmentProject.js";
function legacy() {
  const p=equipmentProjectFixture();
  for (const kind of ["equipmentUnits","equipmentFunctions","equipmentKits","equipmentSelections"]) delete p[kind];
  p.placements=[{id:"1",equipmentId:"1",markId:"1",links:["2"],note:"keep"},{id:"2",equipmentId:"1",markId:"2",links:[]}];
  return p;
}
const unit = location => ({label:"Driver",kind:"device",equipmentId:"1",location:{markId:location},measurement:{kind:"piece"},procurement:{mode:"separate",reserve:{kind:"pieces",value:0}},evidence:{status:"owner",source:"QA"}});
const prepare=(p,input)=>{assert.equal(typeof model.prepareEquipmentResolution,"function");return model.prepareEquipmentResolution(p,input);};
test("legacy resolution: reads and previews never assign physical quantity or consume IDs",()=>{
  const p=legacy(),before=JSON.stringify(p),schedule=equipmentSchedule(p);
  assert.equal(schedule.units.length,0);assert.equal(schedule.legacyPlacements.length,2);
  const proposal=prepare(p,{groups:[{placementIds:["1","2"],unit:unit("1")}]});
  assert.deepEqual(proposal.problems,[]);assert.ok(proposal.patch);
  assert.equal(proposal.preview.createdUnits,1);assert.equal(proposal.preview.placements.length,2);
  assert.equal(JSON.stringify(p),before);assert.equal(proposal.patch.groups[0].unit.id,undefined);
});
test("legacy resolution: one shared unit retains both placements and all old links",()=>{
  const p=legacy(),proposal=prepare(p,{groups:[{placementIds:["1","2"],unit:unit("1")}]});
  const result=model.applyEquipmentResolution(p,proposal);
  assert.equal(result.changed,true);assert.deepEqual(result.problems,[]);
  assert.equal(result.project.equipmentUnits.length,1);
  assert.equal(result.project.placements[0].unitId,result.project.placements[1].unitId);
  assert.deepEqual(result.project.placements[0].links,["2"]);assert.equal(result.project.placements[0].note,"keep");
  assert.equal(result.project.placements[0].bindingRole,"location");assert.equal(result.project.placements[1].bindingRole,"reference");
  assert.equal(equipmentSchedule(result.project).units[0].quantity.installed,1);
});
test("legacy resolution: explicit separate groups create separate physical identities",()=>{
  const p=legacy(),proposal=prepare(p,{groups:[{placementIds:["1"],unit:unit("1")},{placementIds:["2"],unit:unit("2")}]});
  const result=model.applyEquipmentResolution(p,proposal);
  assert.equal(result.changed,true);assert.equal(result.project.equipmentUnits.length,2);
  assert.notEqual(result.project.equipmentUnits[0].key,result.project.equipmentUnits[1].key);
  assert.equal(equipmentSchedule(result.project).quantities[0].installed.known,2);
});
test("legacy resolution: changed project, repeated placement, or invalid sibling cannot partially apply",()=>{
  const p=legacy(),before=JSON.stringify(p);
  for (const groups of [[{placementIds:["1","2"],unit:unit("1")},{placementIds:["2"],unit:unit("2")}],[{placementIds:["1"],unit:unit("1")},{placementIds:["999"],unit:unit("2")}]]) {
    const bad=prepare(p,{groups});assert.equal(bad.patch,null);assert.ok(bad.problems.length);
    assert.equal(model.applyEquipmentResolution(p,bad).changed,false);
  }
  const proposal=prepare(p,{groups:[{placementIds:["1"],unit:unit("1")}]});
  const changed={...p,name:"New name"};
  const stale=model.applyEquipmentResolution(changed,proposal);
  assert.equal(stale.changed,false);assert.equal(stale.project,changed);assert.ok(stale.problems.some(x=>x.code==="stale"));
  assert.equal(JSON.stringify(p),before);assert.equal(model.addEquipmentUnit(p,unit("1")).unit.id,"1");
});
test("legacy resolution: linking an existing unit creates no purchase and function role is explicit",()=>{
  const p=model.addEquipmentUnit(legacy(),unit("1")).project;
  const output=model.addEquipmentFunction(p,{label:"Output",kind:"output",unitId:p.equipmentUnits[0].id,endpoints:[],markIds:["2"]});
  const proposal=prepare(output.project,{groups:[{placementIds:["2"],unitId:p.equipmentUnits[0].id,functionId:output.function.id,bindingRole:"function"}]});
  assert.equal(proposal.preview.createdUnits,0);
  const result=model.applyEquipmentResolution(output.project,proposal);
  assert.equal(result.changed,true);assert.equal(result.project.equipmentUnits.length,1);
  assert.equal(result.project.placements[1].functionId,output.function.id);
});
test("legacy resolution: contradictory models and virtual physical locations are never guessed",()=>{
  const p=legacy();p.placements[1].equipmentId="2";
  const mixed=prepare(p,{groups:[{placementIds:["1","2"],unit:unit("1")}]});
  assert.equal(mixed.patch,null);assert.ok(mixed.problems.some(x=>x.code==="placementModelConflict"));
  const v=legacy();v.marks[0].electrical={nature:"virtual"};
  const virtual=prepare(v,{groups:[{placementIds:["1"],unit:unit("1")}]});
  assert.equal(virtual.patch,null);assert.ok(virtual.problems.some(x=>x.code==="virtualLocation"));
});

test("legacy resolution: unresolved function remains a function and never becomes a purchased device",()=>{
 const p=legacy(),proposal=prepare(p,{groups:[{placementIds:["1","2"],function:{label:"Control function",kind:"control",endpoints:[],markIds:["1","2"]}}]});
 assert.deepEqual(proposal.problems,[]);assert.equal(proposal.preview.createdUnits,0);assert.equal(proposal.preview.createdFunctions,1);
 const result=model.applyEquipmentResolution(p,proposal);
 assert.equal(result.changed,true);assert.equal(result.project.equipmentUnits?.length||0,0);
 assert.deepEqual(result.project.equipmentFunctions[0].sourcePlacementIds,["1","2"]);
 assert.equal(equipmentSchedule(result.project).legacyPlacements.length,0);
 assert.equal(equipmentSchedule(result.project).quantities.length,0);
 assert.deepEqual(result.project.placements,p.placements);
});
test("legacy resolution: selection need links to old records without selecting or buying the model",()=>{
 const p=legacy(),proposal=prepare(p,{groups:[{placementIds:["1"],selection:{label:"Choose controller",requiredKind:"device",requiredQuantity:{unit:"piece",value:1},candidateEquipmentIds:["1"],fulfilledUnitIds:[],modelStatus:"draft"}}]});
 assert.deepEqual(proposal.problems,[]);assert.equal(proposal.preview.createdSelections,1);
 const result=model.applyEquipmentResolution(p,proposal),schedule=equipmentSchedule(result.project);
 assert.equal(result.changed,true);assert.equal(schedule.units.length,0);assert.equal(schedule.quantities.length,0);
 assert.equal(schedule.selections[0].remainingQuantity,1);assert.equal(schedule.selections[0].selectedEquipmentId,undefined);
 assert.deepEqual(result.project.equipmentSelections[0].sourcePlacementIds,["1"]);
 assert.equal(schedule.legacyPlacements.length,1);
});
