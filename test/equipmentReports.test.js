import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
import {electricalProjectTables} from '../src/routing/presentation.js';
import {equipmentSchedule} from '../src/equipmentRead.js';
import {equipmentProjectFixture} from './fixtures/equipmentProject.js';
const api=await import('../src/equipmentReports.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&e.url.endsWith('/equipmentReports.js'))return {};throw e;});
test('driver and board output tables use the same demand and loss, including unknown geometry access',()=>{
 assert.equal(typeof api.equipmentEngineeringTables,'function');
 const p={...model.createProject(),...equipmentDriverFixture()},conditions={ambientC:25,ventilation:'natural',loadCase:'design'},evidence={status:'verified',source:'F'};
 p.equipmentUnits[0].thermal={method:'driverLoss',conditions,evidence};p.equipmentUnits.push({id:'4',label:'Enclosure',kind:'enclosure'});
 p.equipmentBoards=[{id:'1',label:'Board',enclosureUnitId:'4',thermal:{method:'declaredBudget',limitW:40,conditions,evidence},serviceAccess:{status:'accessible'},evidence}];p.equipmentBoardAllocations=[{id:'1',boardId:'1',unitId:'1'}];
 const tables=api.equipmentEngineeringTables(p),driver=tables.find(row=>row.kind==='equipmentDrivers'),board=tables.find(row=>row.kind==='equipmentBoardHeat');
 assert.equal(driver.rows[0][1],150);assert.equal(driver.rows[0][2],120);assert.equal(board.rows[0][1],30);assert.equal(board.rows[0][3],40);
 assert.ok(electricalProjectTables(p).some(row=>row.kind==='equipmentDrivers'));
 assert.ok(tables.find(row=>row.kind==='equipmentBoards').rows[0].some(cell=>String(cell).includes('не проверена')));
});
test('equipment floor/mark filtering includes actual units placed inside the selected enclosure',()=>{
 const p=equipmentProjectFixture();p.equipmentUnits[0].kind='enclosure';p.equipmentUnits[1].location=null;p.equipmentUnits[1].kind='device';p.equipmentUnits[1].measurement={kind:'piece'};p.equipmentUnits[1].procurement={mode:'separate',reserve:{kind:'pieces',value:0}};p.equipmentBoards=[{id:'1',label:'B',enclosureUnitId:'1'}];p.equipmentBoardAllocations=[{id:'1',boardId:'1',unitId:'2'}];
 assert.deepEqual(equipmentSchedule(p,{markIds:['1']}).units.map(row=>row.id),['1','2']);
});
test('whole-project output includes unplaced equipment; a narrower floor scope includes only assigned units',()=>{
 const p={...model.createProject(),...equipmentDriverFixture()};p.schemes=[{id:'1'},{id:'2'}];p.marks.forEach(mark=>mark.schemeId='1');p.equipmentUnits.push({id:'4',label:'Unplaced enclosure',kind:'enclosure'});p.equipmentBoards=[{id:'1',label:'Unplaced DB',enclosureUnitId:'4'}];
 const full=api.equipmentEngineeringTables(p,{schemeIds:['1','2']});assert.ok(full.some(table=>table.kind==='equipmentBoards'));
 assert.equal(api.equipmentEngineeringTables(p,{schemeIds:['1']}).some(table=>table.kind==='equipmentBoards'),false);
});

import {equipmentScheduleTable,toCsv} from '../src/tables.js';
test('typed floor scope keeps object and independent-node locations, with enclosure and track children',()=>{
 const p={...model.createProject(),...equipmentDriverFixture()};p.schemes=[{id:'1'},{id:'2'}];p.marks.forEach(mark=>mark.schemeId='2');
 p.schemeObjects=[{id:'1',schemeId:'1'},{id:'2',schemeId:'2'}];
 p.equipmentUnits.forEach(unit=>{unit.location=null;});
 p.routingNodes.forEach(node=>{node.schemeId='2';});
 p.equipmentUnits[0].location={routingNodeId:'10'};
 p.routingNodes.push({id:'10',kind:'powerSupply',label:'Independent driver',schemeId:'1',ports:[]});
 p.equipmentUnits.push({id:'4',label:'Object enclosure first',kind:'enclosure',location:{objectId:'1'}},{id:'5',label:'Second floor',kind:'enclosure',location:{objectId:'2'}},{id:'6',label:'Unplaced',kind:'enclosure'},{id:'7',label:'Track child',kind:'device',trackMount:{railUnitId:'4',alongMm:0}});
 p.equipmentBoards=[{id:'1',label:'DB first',enclosureUnitId:'4'},{id:'2',label:'DB second',enclosureUnitId:'5'}];
 p.equipmentBoardAllocations=[{id:'1',boardId:'1',unitId:'2'}];
 const before=JSON.stringify(p);
 const scoped=equipmentSchedule(p,{schemeIds:['1']});
 assert.deepEqual(scoped.units.map(row=>row.id),['1','2','4','7']);
 const tables=api.equipmentEngineeringTables(p,{schemeIds:['1']});
 assert.equal(tables.find(row=>row.kind==='equipmentDrivers')?.rows.length,1);
 assert.deepEqual(tables.find(row=>row.kind==='equipmentBoards')?.rows.map(row=>row[0]),['DB first']);
 assert.deepEqual(api.equipmentEngineeringTables(p,{schemeIds:['2']}).find(row=>row.kind==='equipmentBoards').rows.map(row=>row[0]),['DB second']);
 const csv=toCsv(equipmentScheduleTable(p,{schemeId:'1'}));assert.ok(csv.includes('Object enclosure first'));assert.equal(csv.includes('Second floor'),false);assert.equal(csv.includes('Unplaced'),false);
 const issues=electricalProjectTables(p,{schemeIds:['1']}).find(row=>row.kind==='electricalChecks')?.rows||[];
 assert.ok(issues.some(row=>row[0].includes('DB first')));assert.equal(issues.some(row=>row[0].includes('DB second')),false);
 assert.equal(JSON.stringify(p),before);
});
test('unassigned functions and legacy selection provenance filter by their actual floor marks',()=>{
 const p=equipmentProjectFixture(),first=p.schemes[0].id;p.schemes.push({id:'2'});p.marks[1].schemeId='2';
 p.equipmentFunctions.push({id:'2',label:'Unresolved floor 1',kind:'control',markIds:['1'],endpoints:[]},{id:'3',label:'Unresolved floor 2',kind:'control',markIds:['2'],endpoints:[]});
 p.equipmentSelections.push({id:'2',label:'Legacy need floor 1',requiredKind:'device',requiredQuantity:{unit:'piece',value:1},sourcePlacementIds:['1'],fulfilledUnitIds:[]});
 const floor=equipmentSchedule(p,{schemeIds:[first]});
 assert.ok(floor.functions.some(row=>row.id==='2'));assert.equal(floor.functions.some(row=>row.id==='3'),false);assert.ok(floor.selections.some(row=>row.id==='2'));
 assert.deepEqual(equipmentSchedule(p,{schemeIds:[]}).units,[]);
});
