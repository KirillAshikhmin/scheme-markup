import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
import {viewLinkStrip} from '../src/viewLink.js';
import {packProject,unpackProject} from '../src/projectFile.js';
import {mergeProjects} from '../src/merge.js';
const fixture=()=>({...model.createProject(),...equipmentDriverFixture()});
test('driver commands mint stable identity only on a successful explicit assignment',()=>{
 assert.equal(typeof model.setEquipmentDriverBinding,'function');
 const p=fixture();p.driverBindings=[];const before=JSON.stringify(p);
 const input={outputFunctionId:'1',lineId:'1',target:{kind:'inputFunction',functionId:'2'},evidence:{status:'owner',source:'F'}};
 const made=model.setEquipmentDriverBinding(p,input);assert.equal(made.changed,true);assert.equal(made.binding.id,'1');assert.ok(made.binding.key);assert.equal(JSON.stringify(p),before);
 const same=model.setEquipmentDriverBinding(made.project,{...input,id:'1'});assert.equal(same.project,made.project);assert.equal(same.changed,false);
 const stale=model.setEquipmentDriverBinding(p,input,{expectedStamp:'old'});assert.equal(stale.project,p);assert.equal(stale.changed,false);
 const bad=model.setEquipmentDriverBinding(p,{...input,target:{kind:'inputFunction',functionId:'999'}});assert.equal(bad.project,p);assert.equal(bad.changed,false);
});
test('driver dependencies and invalid electrical passport block destructive or malformed unit/function edits',()=>{
 const p=fixture();
 assert.equal(model.deleteEquipmentFunction(p,'1').changed,false);
 assert.equal(model.updateEquipmentUnit(p,'1',{electrical:{inputSnapshot:{family:'load',data:{powerW:-5}}}}).changed,false);
 assert.equal(model.updateEquipmentFunction(p,'1',{electrical:{snapshot:{family:'driverChannel',data:{outputKind:'CV',voltageV:-24}}}}).changed,false);
});
test('unresolved selection functions remain explicitly editable without inventing a physical unit',()=>{
 const p=fixture();const r=model.addEquipmentFunction(p,{label:'Pending function',kind:'output',endpoints:[],markIds:[]});
 assert.equal(r.changed,true);assert.equal(r.function.unitId,undefined);
});
test('driver identities and optional node, section, channel and I/O refs use the common ID registry',()=>{
 const p=fixture();p.routingNodes[0].ports[0].ioBinding={moduleMarkId:'1',direction:'output',channel:'A',equipmentFunctionId:'1',status:'draft'};
 p.routingLedSections=[{id:'1',equipmentUnitId:'3',channelMap:[{channel:'mono',functionId:'1'}]}];
 p.equipmentUnits[0].electrical.inputSnapshot.id='1';p.equipmentUnits[0].electrical.inputSnapshot.equipmentId='1';
 p.driverBindings.push({id:'3',outputFunctionId:'1',target:{kind:'ledChannel',ledSectionId:'1',channel:'mono'}});
 const q=model.idsReplace(p,{equipmentUnits:{'1':'21','3':'23'},equipmentFunctions:{'1':'31','2':'32'},driverBindings:{'1':'41'},routingLines:{'1':'51'},routingLedSections:{'1':'61'},routingProfiles:{'1':'71'},equipment:{'1':'81'}}).project;
 assert.equal(q.driverBindings[0].id,'41');assert.equal(q.driverBindings[0].outputFunctionId,'31');assert.equal(q.driverBindings[0].target.functionId,'32');assert.equal(q.driverBindings[0].lineId,'51');
 assert.equal(q.routingNodes[0].data.equipmentUnitId,'21');assert.equal(q.routingNodes[0].ports[0].ioBinding.equipmentFunctionId,'31');
 assert.equal(q.routingLedSections[0].equipmentUnitId,'23');assert.equal(q.routingLedSections[0].channelMap[0].functionId,'31');assert.equal(q.driverBindings[2].target.ledSectionId,'61');
 assert.equal(q.equipmentUnits[0].electrical.inputSnapshot.id,'71');assert.equal(q.equipmentUnits[0].electrical.inputSnapshot.equipmentId,'81');
});
test('driver assignments survive ZIP and independent merge without leaking through a shared viewer',async()=>{
 const p=fixture();p.driverBindings=p.driverBindings.map(row=>({...row,key:'base'+row.id,evidence:{status:'owner',source:'PRIVATE DRIVER'}}));p.counters['#driverBindings']=2;
 const packed=(await unpackProject(await packProject(p,new Map()))).project;assert.deepEqual(packed.driverBindings,p.driverBindings);
 const base=structuredClone(p);base.driverBindings=[];
 const ours={...base,driverBindings:[{...p.driverBindings[0],id:'1',key:'own'}]},theirs={...base,driverBindings:[{...p.driverBindings[1],id:'1',key:'their'}]};
 const merged=mergeProjects(ours,theirs,base).project;assert.equal(merged.driverBindings.length,2);assert.equal(new Set(merged.driverBindings.map(row=>row.id)).size,2);
 for(const options of [{},{includeRouting:true}]){const pub=viewLinkStrip(p,options);assert.equal(Object.hasOwn(pub,'driverBindings'),false);assert.equal(Object.hasOwn(pub.counters,'#driverBindings'),false);assert.equal(JSON.stringify(pub).includes('PRIVATE DRIVER'),false);}
});
import {buildCalculationInput} from '../src/routing/calculations.js';
test('saved electrical input and result references follow equipment identities, including deletion',()=>{
 const p=fixture(),built=buildCalculationInput(p);
 p.routingReports=[{id:'1',kind:'electrical',inputStamp:built.stamp,inputSnapshot:built.input,results:{refs:[{collection:'equipmentUnits',id:'2'},{collection:'equipmentFunctions',id:'2'}]}}];
 const q=model.idsReplace(p,{equipmentUnits:{'2':'82'},equipmentFunctions:{'2':'92'}}).project;
 assert.equal(q.routingReports[0].inputSnapshot.lines.flatMap(line=>line.load.entries).find(row=>row.nodeId==='2').unitId,'82');
 assert.deepEqual(q.routingReports[0].results.refs,[{collection:'equipmentUnits',id:'82'},{collection:'equipmentFunctions',id:'92'}]);
 const lost=model.idsReplace(p,{equipmentUnits:{'2':'0'}}).project;assert.equal(lost.routingReports[0].inputSnapshot.lines.flatMap(line=>line.load.entries).find(row=>row.nodeId==='2').unitId,'0');
 assert.equal(lost.routingReports[0].results.refs[0].id,'0');
});
