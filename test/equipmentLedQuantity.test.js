import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import {routingLedHostStamp} from "../src/routing/geometry.js";
const api=await import("../src/equipmentRead.js").catch(error=>{if(error.code==="ERR_MODULE_NOT_FOUND"&&error.url.endsWith("/equipmentRead.js"))return {};throw error;});
function fixture() {
 const scheme=model.addScheme(model.createProject({name:"LED quantity QA"}),{name:"Floor",width:1000,height:1000});
 let p=model.setPlanScale(scheme.project,scheme.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=model.setPlanOrigin(p,scheme.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const m=model.addMark(p,{schemeId:scheme.scheme.id,typeId:p.markTypes.find(t=>t.code==="Л").id,kind:"line",points:[{x:0,y:0},{x:.235,y:0}]});
 p=model.updateMark(m.project,m.mark.id,{heightAboveFloor:1000}).project;
 const stamp=routingLedHostStamp(p,m.mark.id);
 p=model.setRoutingLedFeeds(p,{markId:m.mark.id,start:{alongMm:0,hostGeometryStamp:stamp},end:{alongMm:2350,hostGeometryStamp:stamp},feeds:[0,2350].map(alongMm=>({alongMm,hostGeometryStamp:stamp,position:{xMm:alongMm,yMm:0,zRef:"floor",offsetMm:1000}})),powerSupply:null,controller:null,
 profileSnapshot:{family:"led",source:{document:"Synthetic passport"},data:{mode:"mono",voltageV:24,powerBasis:"perChannelPower",channels:[{label:"mono",powerPerMeterW:9.6}],simultaneityMode:"allChannels",cutStepMm:50}},channelMap:[]}).project;
 p=model.addEquipment(p,{name:"Strip"}).project;
 const result=model.addEquipmentUnit(p,{label:"Strip 1",kind:"linearMaterial",equipmentId:p.equipment[0].id,location:{markId:m.mark.id},measurement:{kind:"length",lengthSource:{kind:"ledSections",sectionIds:[p.routingLedSections[0].id]}},procurement:{mode:"separate",reserve:{kind:"lengthMm",value:150},packaging:{unit:"lengthMm",size:5000}}});
 assert.equal(result.changed,true);
 return result.project;
}
function schedule(p){assert.equal(typeof api.equipmentSchedule,"function");return api.equipmentSchedule(p);}
test("LED quantity: actual 2350 mm and 22.56 W remain distinct from 2500 mm need and 5000 mm supply",()=>{
 const p=fixture(),before=JSON.stringify(p),s=schedule(p),unit=s.units[0];
 assert.equal(unit.quantity.installed,2350);assert.equal(unit.quantity.required,2500);
 assert.equal(s.quantities[0].delivery.known,5000);
 assert.ok(Math.abs(unit.measurementResult.powerW-22.56)<1e-9);
 assert.equal(unit.measurementResult.lengthMm,2350);assert.equal(JSON.stringify(p),before);
});
test("LED quantity: feeds and repeated display placements do not duplicate material",()=>{
 const p=fixture();p.placements=[{id:"1",equipmentId:"1",markId:"1",links:[],unitId:"1",bindingRole:"location"},{id:"2",equipmentId:"1",markId:"1",links:[],unitId:"1",bindingRole:"reference"}];
 assert.equal(p.routingLedSections[0].feedNodeIds.length,2);
 assert.equal(schedule(p).units[0].quantity.installed,2350);
});
test("LED quantity: two distinct strips along the same geometry retain separate identity",()=>{
 const p=fixture();const first=p.equipmentUnits[0],section=p.routingLedSections[0];
 p.routingLedSections.push({...structuredClone(section),id:"2"});
 p.equipmentUnits.push({...structuredClone(first),id:"2",key:"independent",measurement:{kind:"length",lengthSource:{kind:"ledSections",sectionIds:["2"]}}});
 assert.equal(schedule(p).quantities[0].installed.known,4700);
 assert.equal(schedule(p).quantities[0].delivery.known,5000);
});
test("LED quantity: stale host, missing scale and overlapping intervals are unknown",()=>{
 const p=fixture(),cases=[];
 const stale=structuredClone(p);stale.marks[0].points[1].x=.3;cases.push(stale);
 const unscaled=structuredClone(p);delete unscaled.schemes[0].scale;cases.push(unscaled);
 const overlap=structuredClone(p);overlap.routingLedSections.push({...structuredClone(overlap.routingLedSections[0]),id:"2",start:{...overlap.routingLedSections[0].start,alongMm:1000}});
 overlap.equipmentUnits[0].measurement.lengthSource.sectionIds.push("2");cases.push(overlap);
 for(const q of cases){const s=schedule(q);assert.equal(s.units[0].quantity.installed,null);assert.ok(s.problems.length);}
});
test("LED quantity: a section cannot silently belong to two units",()=>{
 const p=fixture();p.equipmentUnits.push({...structuredClone(p.equipmentUnits[0]),id:"2",key:"second"});
 const s=schedule(p);assert.ok(s.units.every(row=>row.quantity.installed===null));
 assert.ok(s.problems.some(row=>row.code==="sectionOwnershipConflict"));
});
test("LED quantity: missing passport does not invent rated power",()=>{
 const p=fixture();delete p.routingLedSections[0].profileSnapshot.source;
 const s=schedule(p);assert.equal(s.units[0].quantity.installed,2350);assert.equal(s.units[0].measurementResult.powerW,null);
 assert.ok(s.problems.some(row=>row.code==="ledRatingMissing"));
});
test("rail material uses the same effective calibrated host path",()=>{
 const p=fixture();p.equipmentUnits[0].measurement={kind:"length",lengthSource:{kind:"railPath",markId:p.marks[0].id}};
 assert.equal(schedule(p).units[0].quantity.installed,2350);
});

import {equipmentProjectChecks} from '../src/equipmentChecks.js';
test("common equipment checks do not add pure-reader unknowns when measured LED geometry is available",()=>{
 const p=fixture();
 for(const current of [p,{...p,schemes:p.schemes.map(({scale,...row})=>row)}]){
  const expected=schedule(current).problems.filter(issue=>issue.messageKey.startsWith("equipmentProject."));
  const actual=equipmentProjectChecks(current).filter(issue=>issue.messageKey.startsWith("equipmentProject."));
  assert.deepEqual(actual,expected);
 }
});
