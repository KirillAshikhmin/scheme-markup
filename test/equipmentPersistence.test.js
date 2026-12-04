import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";
import {mergeProjects} from "../src/merge.js";
import {equipmentProjectFixture} from "./fixtures/equipmentProject.js";
const collections=["equipmentUnits","equipmentFunctions","equipmentKits","equipmentSelections"];

test("equipment identity: remapping preserves unit, function, kit, selection and typed location ownership",()=>{
  const p=equipmentProjectFixture(),before=JSON.stringify(p);
  const q=model.idsReplace(p,{equipmentUnits:{"1":"21","2":"22"},equipmentFunctions:{"1":"31"},equipmentKits:{"1":"41"},equipmentSelections:{"1":"51"},equipment:{"1":"61","2":"62"},marks:{"1":"71","2":"72"},routingNodes:{"1":"81","2":"82"},routingPorts:{"1":"91","2":"92"}}).project;
  assert.equal(q.equipmentUnits[0].id,"21");
  assert.equal(q.equipmentUnits[0].key,"unit-a");
  assert.equal(q.equipmentUnits[0].equipmentId,"61");
  assert.equal(q.equipmentUnits[0].location.markId,"71");
  assert.equal(q.equipmentUnits[1].location.routingNodeId,"82");
  assert.equal(q.equipmentFunctions[0].id,"31");
  assert.equal(q.equipmentFunctions[0].unitId,"21");
  assert.deepEqual(q.equipmentFunctions[0].markIds,["72"]);
  assert.deepEqual(q.equipmentFunctions[0].endpoints,[{nodeId:"81",portId:"91"}]);
  assert.equal(q.equipmentKits[0].id,"41");
  assert.equal(q.equipmentKits[0].members[0].unitId,"21");
  assert.equal(q.equipmentSelections[0].id,"51");
  assert.deepEqual(q.equipmentSelections[0].fulfilledUnitIds,["22"]);
  assert.deepEqual(q.equipmentSelections[0].candidateEquipmentIds,["62"]);
  assert.equal(q.equipmentSelections[0].selectedEquipmentId,"62");
  assert.equal(q.placements[0].unitId,"21");
  assert.equal(q.placements[0].functionId,"31");
  assert.equal(JSON.stringify(p),before);
});

test("equipment identity: length sources remap mark and LED section independently",()=>{
 const p=equipmentProjectFixture();
 p.equipmentUnits[0].measurement={kind:"length",lengthSource:{kind:"railPath",markId:"2"}};
 p.equipmentUnits[1].measurement={kind:"length",lengthSource:{kind:"ledSections",sectionIds:["8","9"]}};
 const q=model.idsReplace(p,{marks:{"2":"62"},routingLedSections:{"8":"81","9":"91"}}).project;
 assert.equal(q.equipmentUnits[0].measurement.lengthSource.markId,"62");
 assert.deepEqual(q.equipmentUnits[1].measurement.lengthSource.sectionIds,["81","91"]);
});

test("equipment ZIP: new identities use a newer format and survive reopening without inference",async()=>{
 const p=equipmentProjectFixture();
 assert.equal(model.projectFormatVersion(p),14);
 const q=(await unpackProject(await packProject(p,new Map()))).project;
 assert.equal(q.formatVersion,14);
 for(const collection of collections)assert.deepEqual(q[collection],p[collection]);
 assert.deepEqual(q.placements,p.placements);
 assert.deepEqual(q.scenarios,p.scenarios);
 assert.deepEqual(q.accepted,p.accepted);
});
test("equipment ZIP: legacy project never acquires new units or confirmed quantities",async()=>{
 const p=equipmentProjectFixture();
 for(const collection of collections)delete p[collection];
 p.placements=p.placements.map(({unitId,functionId,bindingRole,...row})=>row);
 const q=(await unpackProject(await packProject(p,new Map()))).project;
 for(const collection of collections)assert.equal(Object.hasOwn(q,collection),false);
 assert.deepEqual(q.placements,p.placements);
 assert.equal(model.projectFormatVersion(q),11);
});

test("equipment merge: independent identical physical units remain separate with their own functions",()=>{
 const base=equipmentProjectFixture();
 for(const collection of collections)delete base[collection];
 base.placements=[];
 const side=key=>({...base,equipmentUnits:[{id:"1",key,label:"Same model",kind:"device",equipmentId:"1",location:{markId:"1"}}],
   equipmentFunctions:[{id:"1",key:"f-"+key,label:"Output",kind:"output",unitId:"1",endpoints:[],markIds:["2"]}],
   placements:[{id:"1",equipmentId:"1",markId:"1",links:[],unitId:"1",functionId:"1",bindingRole:"function"}]});
 const result=mergeProjects(side("independent-a"),side("independent-b"),base).project;
 assert.equal(result.equipmentUnits.length,2);
 assert.equal(result.equipmentFunctions.length,2);
 assert.equal(result.placements.length,2);
 assert.equal(new Set(result.equipmentUnits.map(unit=>unit.id)).size,2);
 for(const fn of result.equipmentFunctions) {
  const owner=result.equipmentUnits.find(unit=>unit.id===fn.unitId);
  assert.equal(fn.key,"f-"+owner.key);
  assert.equal(result.placements.find(row=>row.functionId===fn.id)?.unitId,owner.id);
 }
});
test("equipment merge: a model referenced by a physical unit survives competing deletion",()=>{
 const base=equipmentProjectFixture();base.placements=[];
 const ours={...base,equipment:base.equipment.filter(item=>item.id!=="2")};
 const theirs=structuredClone(base);theirs.equipmentUnits[1].label="Edited material";
 const q=mergeProjects(ours,theirs,base).project;
 const edited=q.equipmentUnits.find(unit=>unit.label==="Edited material");
 assert.ok(edited,"concurrent unit edit is preserved");
 assert.ok(q.equipment.find(item=>item.id===edited.equipmentId));
});
test("equipment lifetime: deleting a mark removes its drawing placement but retains physical identity",()=>{
 const p=equipmentProjectFixture(),q=model.deleteMark(p,"1").project;
 assert.equal(q.placements.length,0);
 assert.equal(q.equipmentUnits[0].id,"1");
 assert.equal(q.equipmentFunctions[0].unitId,"1");
 assert.equal(q.equipmentKits[0].members[0].unitId,"1");
});
test("equipment models: models referenced without a placement cannot be deleted",()=>{
 const p=equipmentProjectFixture();p.placements=[];
 assert.throws(()=>model.deleteEquipment(p,"1"),error=>error.code==="equipmentInUse");
 assert.throws(()=>model.deleteEquipment(p,"2"),error=>error.code==="equipmentInUse");
});
