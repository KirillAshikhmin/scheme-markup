import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {equipmentProjectFixture} from './fixtures/equipmentProject.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
import {electricalGroupPatch} from '../src/routing/electricalProject.js';
const api=await import('../src/equipmentBoardRead.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentBoardRead.js'))return {};throw e;});
function fixture(){const p=equipmentProjectFixture();p.equipmentUnits[0].kind='enclosure';return p;}
test('board commands assign ids and stable keys atomically; rejected sibling and stale consume nothing',()=>{
 assert.equal(typeof model.applyEquipmentBoardPatch,'function');const p=fixture(),before=JSON.stringify(p);
 const made=model.applyEquipmentBoardPatch(p,{put:{equipmentBoards:[{label:'Board',enclosureUnitId:'1'}]}});assert.equal(made.changed,true);assert.equal(made.project.equipmentBoards[0].id,'1');assert.ok(made.project.equipmentBoards[0].key);
 const invalid=model.applyEquipmentBoardPatch(p,{put:{equipmentBoards:[{label:'Board',enclosureUnitId:'1'},{label:'Missing',enclosureUnitId:'999'}]}});assert.equal(invalid.project,p);assert.equal(invalid.changed,false);
 const stale=model.applyEquipmentBoardPatch(p,{put:{equipmentBoards:[{label:'Board',enclosureUnitId:'1'}]}},{expectedStamp:'stale'});assert.equal(stale.project,p);assert.equal(JSON.stringify(p),before);
 const noop=model.applyEquipmentBoardPatch(made.project,{put:{equipmentBoards:[made.project.equipmentBoards[0]]}});assert.equal(noop.project,made.project);
});
test('rail deletion explicitly retains allocations, reserve rules and metadata without repositioning',()=>{
 assert.equal(typeof model.applyEquipmentBoardPatch,'function');let p=fixture();
 p=model.applyEquipmentBoardPatch(p,{put:{equipmentBoards:[{id:'1',label:'B',enclosureUnitId:'1'}],equipmentBoardRails:[{id:'1',boardId:'1',label:'R'}],equipmentBoardAllocations:[{id:'1',boardId:'1',unitId:'2',railId:'1',positionMm:12,spanMm:20,meta:'keep'}]}}).project;
 assert.equal(model.applyEquipmentBoardPatch(p,{remove:{equipmentBoardRails:['1']}}).changed,false);
 const q=model.applyEquipmentBoardPatch(p,{remove:{equipmentBoardRails:['1']},put:{equipmentBoardAllocations:[{id:'1',railId:null}]}});assert.equal(q.changed,true);assert.equal(q.project.equipmentBoardAllocations[0].positionMm,12);assert.equal(q.project.equipmentBoardAllocations[0].meta,'keep');assert.equal(q.project.equipmentBoardAllocations[0].unitId,'2');
 assert.equal(model.deleteEquipmentUnit(p,'2').changed,false);
});
test('QF protection refers to an actual apparatus and remaps without changing line or consumer identity',()=>{
 const p=equipmentProjectFixture();const r=electricalGroupPatch(p,{lineId:'1',designation:'QF1',sourceMarkId:'1',consumerMarkIds:['2'],protectionUnitId:'1'});
 assert.equal(r.patch.put.routingLines[0].settings.protectionUnitId,'1');
 const q=model.applyRoutingPatch(p,r.patch).project,m=model.idsReplace(q,{equipmentUnits:{'1':'81'}}).project;
 assert.equal(m.routingLines[0].settings.protectionUnitId,'81');assert.equal(m.routingLines[0].id,'1');
 assert.equal(electricalGroupPatch(p,{lineId:'1',designation:'QF1',sourceMarkId:'1',consumerMarkIds:['2'],protectionUnitId:'999'}).patch,null);
});
test('heat adapter derives 30 W from verified 150 W input and 120 W external outputs, not rated capacity',()=>{
 assert.equal(typeof api.equipmentBoardReadContext,'function');const p={...model.createProject(),...equipmentDriverFixture()},unit=p.equipmentUnits[0];unit.thermal={method:'driverLoss',conditions:{ambientC:25,ventilation:'natural',loadCase:'design'},evidence:{status:'verified',source:'F'}};
 const result=api.equipmentBoardReadContext(p).readUnitLoss(p,unit);assert.equal(result.lossW,30);assert.deepEqual(result.missing,[]);
 unit.electrical.driverSnapshot.source.status='draft';assert.ok(api.equipmentBoardReadContext(p).readUnitLoss(p,unit).missing.length);
});
