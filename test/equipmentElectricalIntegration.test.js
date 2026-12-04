import {createProject} from "../src/model.js";
import test from "node:test";
import assert from "node:assert/strict";
import * as loadValues from "../src/routing/loadValues.js";
test("one physical driver uses input power, not its downstream rating",()=>{
 assert.equal(typeof loadValues.electricalInputPower,"function");
 assert.equal(loadValues.electricalInputPower({data:{inputKind:"activeOutput",powerW:80,efficiency:.8}}),100);
 assert.equal(loadValues.electricalInputPower({data:{inputKind:"activeInput",powerW:100}}),100);
 assert.equal(loadValues.electricalInputPower({data:{inputKind:"current",currentA:1,powerW:80}}),null);
 assert.equal(loadValues.electricalInputPower({data:{inputKind:"activeOutput",powerW:80}}),null);
});

import {equipmentDriverFixture} from "./fixtures/equipmentDriver.js";
import {electricalGroupRows,electricalNodeLoad} from "../src/routing/electricalProject.js";
import {buildCalculationInput} from "../src/routing/calculations.js";
const loadsApi=await import("../src/equipmentLoads.js").catch(error=>{if(error.code==="ERR_MODULE_NOT_FOUND"&&error.url.endsWith("/equipmentLoads.js"))return {};throw error;});
function supplyFixture(){
 const p={...createProject(),...equipmentDriverFixture()};
 p.marks.push({id:"9"},{id:"4"});
 p.placements.push({id:"1",markId:"4",equipmentId:"1",unitId:"1",bindingRole:"reference"});
 const members=["1","2","3"].map(id=>({nodeId:id,portId:id}));
 p.routingLines.push({id:"9",system:"power",topology:"star",source:{nodeId:"9",portId:"9"},members,settings:{powerGroup:{designation:"QF1",sourceMarkId:"9",consumerMarkIds:["1","2","3","4"]}}});
 p.routingNodes.push({id:"9",kind:"panel",host:{markId:"9"},ports:[{id:"9"}]});
 p.routingCables.push({id:"9",status:"connected",from:{nodeId:"9",portId:"9"},to:{nodeId:"1",portId:"1"},walk:[],roles:[{lineId:"9",coreMap:[]}]});
 return p;
}
test("QF uses the one 150W driver input across three consumers and its repeated symbol",()=>{
 const p=supplyFixture(),before=JSON.stringify(p),q=electricalGroupRows(p)[0];
 assert.equal(q.knownPowerW,150);assert.equal(q.unknownCount,0);assert.equal(q.loadRows.length,1);
 assert.equal(q.loadRows[0].unitId,"1");assert.equal(q.consumers.length,4);assert.equal(JSON.stringify(p),before);
});
test("cable calculation shares the physical load reader and never adds driver output twice",()=>{
 const p=supplyFixture();
 p.routingCables.push({...structuredClone(p.routingCables.at(-1)),id:"10",to:{nodeId:"2",portId:"2"}}, {...structuredClone(p.routingCables.at(-1)),id:"11",to:{nodeId:"3",portId:"3"}});
 const row=buildCalculationInput(p).input.lines.find(line=>line.id==="9").load;
 assert.equal(row.entries.length,1);assert.equal(row.entries[0].snapshot.data.powerW,150);assert.equal(row.entries[0].quantity,1);
});
test("two distinct physical units of the same model remain two loads",()=>{
 const p=supplyFixture();p.driverBindings=[];p.equipmentUnits=p.equipmentUnits.slice(1);p.equipmentFunctions=p.equipmentFunctions.slice(1);
 p.routingLines.at(-1).settings.powerGroup.consumerMarkIds=["2","3"];
 assert.equal(electricalGroupRows(p)[0].knownPowerW,120);
});
test("an explicitly lost unit never falls back to the old mark passport",()=>{
 const p=supplyFixture();p.routingNodes[1].data.equipmentUnitId="999";
 p.routingNodes[1].data.loadSnapshot={family:"load",data:{inputKind:"activeInput",powerW:77}};
 const row=electricalNodeLoad(p,p.routingNodes[1]);
 assert.equal(row.snapshot,null);assert.ok(row.missing.length);assert.equal(row.ambiguous,true);
});
test("unit owner conflict is incomplete instead of counting or choosing a first owner",()=>{
 const p=supplyFixture();p.equipmentUnits[0].location={routingNodeId:"2"};
 const row=electricalNodeLoad(p,p.routingNodes[1]);
 assert.equal(row.snapshot,null);assert.equal(row.ambiguous,true);
});
test("mark-port unit cycles are bounded and reported as unknown",()=>{
 assert.equal(typeof loadsApi.equipmentLoadContext,"function");
 const p=supplyFixture();p.driverBindings[0].target={kind:"markPort",markId:"1",nodeId:"1",portId:"1"};
 const row=electricalNodeLoad(p,p.routingNodes[0]);assert.equal(row.powerW,null);assert.equal(row.ambiguous,true);
});
import {electricalPointRow} from '../src/routing/electricalProject.js';
test('QF and point use the actual unit host regardless of a preceding bus node; unrelated member units are not inferred',()=>{
 const p=supplyFixture();p.routingNodes.unshift({id:'10',kind:'port',host:{markId:'1'},ports:[{id:'10',kind:'bus',signals:[]}],data:{}});
 assert.equal(electricalGroupRows(p)[0].knownPowerW,150);assert.equal(electricalGroupRows(p)[0].unknownCount,0);assert.equal(electricalPointRow(p,'1').inputPowerW,150);
 p.equipmentUnits.push({...structuredClone(p.equipmentUnits[1]),id:'5',key:'u5',location:{routingNodeId:'11'}});p.routingNodes.push({id:'11',host:{markId:'1'},data:{equipmentUnitId:'5'},ports:[{id:'11',kind:'dcInput'}]});
 assert.equal(electricalGroupRows(p)[0].knownPowerW,150);
 p.routingNodes.reverse();assert.equal(electricalGroupRows(p)[0].knownPowerW,150);
});
test('equipment passport provenance stays distinct from verified data in the point and QF',()=>{
 for(const status of ['owner','proposed','selected','draft','verified']){
  const p=supplyFixture();p.driverBindings=[];p.routingLines.at(-1).settings.powerGroup.consumerMarkIds=['2'];p.equipmentUnits[1].electrical.inputSnapshot.source.status=status;p.equipmentFunctions[1].electrical.snapshot.source.status=status;
  const point=electricalPointRow(p,'2'),group=electricalGroupRows(p)[0];assert.equal(point.inputPowerW,80);assert.equal(point.loadStatus,status);assert.equal(!!point.dataVerified,status==='verified');assert.equal(group.unverifiedCount,status==='verified'?0:1);
 }
});
