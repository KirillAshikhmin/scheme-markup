import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import {equipmentProjectFixture} from "./fixtures/equipmentProject.js";
const editable = () => {
  const p=equipmentProjectFixture();
  for(const key of ["equipmentUnits","equipmentFunctions","equipmentKits","equipmentSelections"])delete p[key];
  p.placements=p.placements.map(({unitId,functionId,bindingRole,...row})=>row);
  return p;
};
const input={label:"Driver",kind:"device",equipmentId:"1",location:{markId:"1"},measurement:{kind:"piece"},procurement:{mode:"separate",reserve:{kind:"pieces",value:0}},evidence:{status:"owner",source:"QA"}};
test("equipment commands: create assigns a local ID and independent identity without changing source",()=>{
 assert.equal(typeof model.addEquipmentUnit,"function","model creation door is present");
 const p=editable(),before=JSON.stringify(p),one=model.addEquipmentUnit(p,input);
 assert.equal(one.changed,true);assert.deepEqual(one.problems,[]);
 assert.equal(one.unit.id,"1");assert.ok(one.unit.key);
 assert.equal(one.project.formatVersion,14);assert.equal(JSON.stringify(p),before);
 const two=model.addEquipmentUnit(one.project,input);
 assert.equal(two.unit.id,"2");assert.notEqual(two.unit.key,one.unit.key);
 assert.equal(two.project.equipmentUnits.length,2);
});
test("equipment commands: no-op and stale input preserve object identity and counters",()=>{
 assert.equal(typeof model.addEquipmentUnit,"function");
 const p=model.addEquipmentUnit(editable(),input).project,before=JSON.stringify(p);
 const noop=model.updateEquipmentUnit(p,"1",{label:"Driver"});
 assert.equal(noop.changed,false);assert.equal(noop.project,p);
 const changed=model.updateEquipmentUnit(p,"1",{label:"New label"},{expectedStamp:"outdated"});
 assert.equal(changed.changed,false);assert.equal(changed.project,p);assert.ok(changed.problems.length);
 assert.equal(JSON.stringify(p),before);
});
test("equipment commands: a bad sibling in a batch consumes no IDs and applies no placements",()=>{
 assert.equal(typeof model.applyEquipmentPatch,"function");
 const p=editable(),before=JSON.stringify(p);
 const result=model.applyEquipmentPatch(p,{put:{equipmentUnits:[input,{...input,location:{markId:"999"}}]}});
 assert.equal(result.changed,false);assert.equal(result.project,p);assert.ok(result.problems.length);
 assert.equal(JSON.stringify(p),before);
 assert.equal(model.addEquipmentUnit(p,input).unit.id,"1");
});
test("equipment commands: linking a placement and changing its unit model is atomic",()=>{
 assert.equal(typeof model.addEquipmentUnit,"function");
 const p=model.addEquipmentUnit(editable(),input).project;
 const linked=model.linkPlacementToUnit(p,"1",{unitId:"1",bindingRole:"location"});
 assert.equal(linked.changed,true);assert.deepEqual(linked.problems,[]);
 const changed=model.updateEquipmentUnit(linked.project,"1",{equipmentId:"2"});
 assert.equal(changed.changed,true);assert.deepEqual(changed.problems,[]);
 assert.equal(changed.project.equipmentUnits[0].equipmentId,"2");
 assert.equal(changed.project.placements[0].equipmentId,"2");
 assert.deepEqual(changed.project.placements[0].links,["2"]);
 assert.equal(changed.project.equipmentUnits[0].key,p.equipmentUnits[0].key);
 const removeDisplay=model.deletePlacement(changed.project,"1").project;
 assert.equal(removeDisplay.equipmentUnits.length,1);
});
test("equipment commands: update of a bound legacy placement cannot silently contradict its unit",()=>{
 assert.equal(typeof model.addEquipmentUnit,"function");
 const p=model.linkPlacementToUnit(model.addEquipmentUnit(editable(),input).project,"1",{unitId:"1",bindingRole:"location"}).project;
 assert.throws(()=>model.updatePlacement(p,"1",{equipmentId:"2"}),error=>error.code==="equipmentPlacementConflict");
});
test("equipment commands: physical placement refuses a virtual mark while logical function is allowed",()=>{
 assert.equal(typeof model.addEquipmentUnit,"function");
 const p=editable();p.marks=p.marks.map(mark=>mark.id==="1"?{...mark,electrical:{nature:"virtual"}}:mark);
 const rejected=model.addEquipmentUnit(p,input);assert.equal(rejected.changed,false);assert.ok(rejected.problems.length);
 const real=model.addEquipmentUnit(p,{...input,location:{markId:"2"}});
 assert.equal(real.changed,true);
 const logical=model.addEquipmentFunction(real.project,{label:"Virtual control",kind:"control",unitId:real.unit.id,markIds:["1"],endpoints:[]});
 assert.equal(logical.changed,true);assert.deepEqual(logical.problems,[]);
});
test("equipment commands: dependent units are not deleted while functions still reference them",()=>{
 assert.equal(typeof model.deleteEquipmentUnit,"function");
 const p=equipmentProjectFixture(),before=JSON.stringify(p);
 const result=model.deleteEquipmentUnit(p,"1");
 assert.equal(result.changed,false);assert.equal(result.project,p);assert.ok(result.problems.length);
 assert.equal(JSON.stringify(p),before);
});
