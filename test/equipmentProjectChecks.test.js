import test from 'node:test';
import assert from 'node:assert/strict';
import {createProject} from '../src/model.js';
import {equipmentDriverFixture} from './fixtures/equipmentDriver.js';
import {electricalProjectIssues} from '../src/routing/electricalProject.js';
import {equipmentDriverReport} from '../src/equipmentConnections.js';
import {equipmentLoadContext} from '../src/equipmentLoads.js';
import {equipmentBoardReports} from '../src/equipmentBoardRead.js';
import {electricalProjectTables} from '../src/routing/presentation.js';
import {objectSummary} from '../tools/schemeData.mjs';
import {equipmentEngineeringTables} from '../src/equipmentReports.js';
import {viewLinkStrip} from '../src/viewLink.js';
const fixture=()=>({...createProject(),...equipmentDriverFixture()});
test('common electrical checks expose the same overload and board capacity issues, with stable target refs',()=>{
 const p=fixture();p.equipmentUnits[0].electrical.driverSnapshot.data.ratedPowerW=10;
 p.equipmentUnits.push({id:'4',label:'Board',kind:'enclosure'});
 p.equipmentBoards=[{id:'1',label:'DB1',enclosureUnitId:'4'}];p.equipmentBoardRails=[{id:'1',boardId:'1',label:'R1',capacityModules:2,keepouts:[]}];
 p.equipmentBoardAllocations=[{id:'1',boardId:'1',unitId:'1',railId:'1',startModule:0,spanModules:4}];
 const before=JSON.stringify(p),issues=electricalProjectIssues(p);
 const overloaded=equipmentDriverReport(p,'1',equipmentLoadContext(p)).problems.find(row=>row.code==='driverOverload');
 assert.ok(overloaded);assert.deepEqual(issues.find(row=>row.key===overloaded.key),overloaded);
 const capacity=equipmentBoardReports(p)[0].problems.filter(row=>row.severity==='error');assert.ok(capacity.length);
 for(const row of capacity)assert.deepEqual(issues.find(issue=>issue.key===row.key)?.refs,row.refs);
 assert.equal(new Set(issues.map(row=>row.key)).size,issues.length);
 assert.ok(electricalProjectTables(p).find(row=>row.kind==='electricalChecks').rows.some(row=>row[0].includes('DB1')));
 assert.equal(JSON.stringify(p),before);
});
test('CLI summary reuses equipment reports and handles a shared read-only summary without raw private quantities',()=>{
 const p=fixture(),summary=objectSummary(p);
 assert.deepEqual(summary.equipmentEngineering,equipmentEngineeringTables(p));
 const shared=viewLinkStrip(p,{includeEquipment:true});
 const output=objectSummary(shared);assert.deepEqual(output.equipmentQuantities,[]);assert.deepEqual(output.equipmentEngineering,[]);
 assert.deepEqual(output.equipmentSummary,shared.publicEquipment);
});
import {addEquipmentUnit,deleteEquipmentUnit,equipmentProblems} from '../src/model.js';
test('lost node and LED ownership remains addressable after the last unit is absent',()=>{
 const p=createProject();p.routingNodes=[{id:'1',kind:'powerSupply',data:{equipmentUnitId:'0'},ports:[]}];p.routingLedSections=[{id:'1',equipmentUnitId:'0'}];
 const before=JSON.stringify(p);
 for(const read of [equipmentProblems,electricalProjectIssues])for(const kind of ['routingNodes','routingLedSections'])assert.ok(read(p).some(issue=>issue.code==='bindingReferenceMissing'&&issue.refs.some(ref=>ref.collection===kind&&ref.id==='1')));
 assert.equal(JSON.stringify(p),before);
});
test('a node-bound physical unit cannot be silently removed; contradictory owners are diagnosed',()=>{
 const made=addEquipmentUnit(createProject(),{label:'Input',kind:'device'}),p=made.project;
 p.routingNodes=[{id:'1',kind:'powerSupply',data:{equipmentUnitId:made.unit.id},ports:[]}];
 assert.equal(deleteEquipmentUnit(p,made.unit.id).changed,false);
 p.equipmentUnits.push({id:'2',kind:'device',label:'Other',location:{routingNodeId:'1'}});
 assert.ok(equipmentProblems(p).some(issue=>issue.code==='bindingOwnerMismatch'&&issue.refs.some(ref=>ref.collection==='routingNodes'&&ref.id==='1')));
});

import {equipmentProjectChecks} from '../src/equipmentChecks.js';
test('common checks use the same driver loss adapter as the detailed board report',()=>{
 const p=fixture(),conditions={ambientC:25,ventilation:'natural',loadCase:'design'},evidence={status:'verified',source:'F'};
 p.equipmentUnits[0].thermal={method:'driverLoss',conditions,evidence};p.equipmentUnits.push({id:'4',label:'Enclosure',kind:'enclosure'});
 p.equipmentBoards=[{id:'1',label:'DB first',enclosureUnitId:'4',thermal:{method:'declaredBudget',limitW:40,conditions,evidence},serviceAccess:{status:'accessible'},evidence}];p.equipmentBoardAllocations=[{id:'1',boardId:'1',unitId:'1'}];
 assert.equal(equipmentBoardReports(p)[0].heat.knownLossW,30);
 assert.equal(equipmentProjectChecks(p).some(issue=>issue.code==='heatLossUnknown'),false);
 p.equipmentUnits[0].electrical.inputSnapshot.source.status='proposed';
 assert.equal(equipmentProjectChecks(p).some(issue=>issue.code==='heatLossUnknown'),true);
});

test('подбор без модели — один открытый пункт на требование, а не «нет модели» на каждую единицу', () => {
  const p = fixture();
  p.equipmentUnits.find(unit => unit.id === '2').equipmentId = null;
  p.equipmentSelections = [{ id: '1', requiredKind: 'device', requiredQuantity: { unit: 'piece', value: 1 },
    candidateEquipmentIds: [], fulfilledUnitIds: ['2'], requirements: { designStage: 'Номинал по расчёту' } }];
  const issues = equipmentProblems(p);
  const open = issues.filter(issue => issue.code === 'selectionOpen');
  assert.equal(open.length, 1, 'требование согласовано — оно и есть открытый пункт');
  assert.deepEqual(open[0].refs.map(ref => ref.collection + ':' + ref.id), ['equipmentSelections:1', 'equipmentUnits:2']);
  assert.deepEqual(open[0].args.requirements, { designStage: 'Номинал по расчёту' });
  assert.equal(issues.some(issue => issue.code === 'unitModelMissing' && issue.refs.some(ref => ref.collection === 'equipmentUnits' && ref.id === '2')), false,
    'позиция подбора не дублируется замечанием единицы');
  p.equipmentUnits.find(unit => unit.id === '3').equipmentId = null;
  const again = equipmentProblems(p);
  assert.ok(again.some(issue => issue.code === 'unitModelMissing' && issue.refs.some(ref => ref.collection === 'equipmentUnits' && ref.id === '3')),
    'единица без подбора остаётся на стадии выбора сама');
});
