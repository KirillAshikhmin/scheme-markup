import test from "node:test";
import assert from "node:assert/strict";
import {viewLinkStrip} from "../src/viewLink.js";
import {equipmentProjectFixture} from "./fixtures/equipmentProject.js";
test("equipment public: private unit/function/kit/selection data never leak by default or with routing",()=>{
 const p=equipmentProjectFixture();
 p.counters={...p.counters,"#equipmentUnits":2,"#equipmentFunctions":1,"#equipmentKits":1,"#equipmentSelections":1};
 for(const options of [{},{includeRouting:true}]) {
  const q=viewLinkStrip(p,options),json=JSON.stringify(q);
  for(const name of ["equipmentUnits","equipmentFunctions","equipmentKits","equipmentSelections"]) {
   assert.equal(Object.hasOwn(q,name),false,name);
   assert.equal(Object.hasOwn(q.counters,"#"+name),false,name+" counter");
  }
  assert.equal(json.includes("PRIVATE SOURCE"),false);
  assert.equal(json.includes("PRIVATE REQUIREMENTS"),false);
  assert.ok(q.formatVersion<14);
 }
});

test("equipment public: stripped equipment-only project uses its remaining format",()=>{
 const p=equipmentProjectFixture();p.formatVersion=14;
 for(const key of Object.keys(p))if(key.startsWith("routing"))delete p[key];
 const q=viewLinkStrip(p);
 assert.ok(q.formatVersion<14);
});

test('equipment public: explicit opt-in shares only a rendered schedule, without raw entities, evidence, keys or stamp',()=>{
 const p=equipmentProjectFixture();p.equipmentUnits[0].privatePrice=48291;p.equipmentUnits[0].electrical={inputSnapshot:{family:'load',data:{powerW:17},source:{document:'PRIVATE PASSPORT'}}};
 const q=viewLinkStrip(p,{includeEquipment:true}),summary=q.publicEquipment;
 assert.ok(summary);assert.equal(summary.version,1);assert.ok(summary.columns.length);assert.ok(summary.groups.some(group=>group.rows.length));
 const json=JSON.stringify(q);for(const token of ['PRIVATE SOURCE','PRIVATE REQUIREMENTS','PRIVATE PASSPORT','privatePrice','unit-a','routing:1:'])assert.equal(json.includes(token),false,token);
 assert.equal(Object.hasOwn(q,'equipmentUnits'),false);assert.equal(Object.hasOwn(q,'equipmentFunctions'),false);
 assert.equal(Object.hasOwn(viewLinkStrip(p),'publicEquipment'),false);
});
