import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import {buildRoutingInput,planRouting} from '../src/routing/planner.js';
import {buildRoutingGeometry,routingPassageStamp} from '../src/routing/geometry.js';
function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const room = model.addRoom(project, { name: 'Помещение' });
  project = model.addOutline(room.project, { schemeId: made.scheme.id, roomId: room.room.id, points: [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}] }).project;
  const end = (xMm, yMm) => ({ schemeId: made.scheme.id, label: 'Точка', position: { xMm, yMm, zRef: 'floor', offsetMm: 0 } });
  project = model.createRoutingLine(project, { label: 'Линия', system: 'power', source: end(1000,1000), recipients: [end(4000,5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  return project;
}


test('новый проход показан до записи, требует размеров и подтверждения; apply атомарен и не повторяется', async()=>{
  let project=fixture();
  project=model.addWall(project,{schemeId:'1',aMm:{x:2500,y:0},bMm:{x:2500,y:10000},thicknessMm:200}).project;
  const proposal=await planRouting(buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(proposal.status,'ready');
  assert.equal(proposal.requiredConfirmations.length,1,'проход в стене должен быть виден');
  assert.equal(typeof model.applyRoutingProposal,'function');
  assert.equal(model.applyRoutingProposal(project,proposal).changed,false);
  const confirmation={constraintId:proposal.requiredConfirmations[0].constraintId,confirmed:true,widthMm:80,heightMm:80};
  const accepted=model.applyRoutingProposal(project,{...proposal,confirmations:[confirmation]});
  assert.deepEqual(accepted.problems,[]);assert.equal(accepted.changed,true);
  assert.deepEqual(buildRoutingGeometry(accepted.project).problems,[]);
  const passage=accepted.project.routingConstraints.find(c=>c.kind==='passage');
  assert.equal(passage.confirmation.geometryStamp,routingPassageStamp(accepted.project,passage));
  assert.equal(passage.geometry.widthMm,80);
  assert.equal(model.applyRoutingProposal(accepted.project,{...proposal,confirmations:[confirmation]}).changed,false);
  assert.equal(project.routingConstraints?.length??0,0);
});

test('устаревшее, отменённое и изменённое предложение не записывает ни часть данных', async()=>{
  const project=fixture();
  const proposal=await planRouting(buildRoutingInput(project,{cableIds:['1'],mount:{zRef:'ceiling',offsetMm:100}}).input,{});
  assert.equal(typeof model.applyRoutingProposal,'function');
  const moved=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[1],position:{...project.routingNodes[1].position,xMm:4500}}]}}).project;
  assert.equal(model.applyRoutingProposal(moved,proposal).changed,false);
  assert.deepEqual(model.applyRoutingProposal(moved,proposal).project,moved);
  assert.equal(model.applyRoutingProposal(project,{...proposal,status:'cancelled'}).changed,false);
  const tampered=structuredClone(proposal);tampered.patch.put.routingCables[0].label='Незаявленная правка';
  assert.equal(model.applyRoutingProposal(project,tampered).changed,false);
  const accepted=model.applyRoutingProposal(project,proposal);
  assert.equal(accepted.changed,true);assert.equal(accepted.project.routingCables[0].label,project.routingCables[0].label);
  assert.deepEqual(model.applyRoutingProposal(accepted.project,proposal).project,accepted.project);
});

test('межэтажный путь использует подтверждённые отметки и вертикальный проход; неизвестная толщина явно блокирует',async()=>{
  let project=fixture();
  const created=model.addScheme(project,{name:'Верх',width:1000,height:1000});project=created.project;
  project=model.setPlanScale(project,'2',{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  project=model.setPlanOrigin(project,'2',{at:{x:0,y:0},turn:0}).project;
  const room=model.addRoom(project,{name:'Верхняя комната'});project=model.addOutline(room.project,{schemeId:'2',roomId:room.room.id,points:[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]}).project;
  for(const id of ['1','2'])project=model.setSchemeAnchor(project,id,{x:0,y:0}).project;
  const geo=await import('../src/routing/geometry.js');
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[1],schemeId:'2',position:{xMm:4000,yMm:1000,zRef:'floor',offsetMm:0}}]},settings:{floorDatums:[{schemeId:'1',baseMm:0,slabMm:200,alignmentConfirmed:true,geometryStamp:geo.routingFloorStamp(project,'1')},{schemeId:'2',baseMm:4000,slabMm:null,alignmentConfirmed:true,geometryStamp:geo.routingFloorStamp(project,'2')}]}}).project;
  const proposal=await planRouting(buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(proposal.status,'ready');assert.equal(proposal.preview.routes[0].lengthMm,7000);
  assert.equal(proposal.requiredConfirmations.length,1);assert.equal(proposal.requiredConfirmations[0].geometry.toSchemeId,'2');
  const accepted=model.applyRoutingProposal(project,{...proposal,confirmations:[{constraintId:proposal.requiredConfirmations[0].constraintId,confirmed:true,widthMm:100,heightMm:100}]});
  assert.deepEqual(accepted.problems,[]);assert.deepEqual(buildRoutingGeometry(accepted.project).problems,[]);
  const missing=model.applyRoutingPatch(project,{settings:{floorDatums:project.routingSettings.floorDatums.map(d=>({...d,slabMm:null}))}}).project;
  const blocked=await planRouting(buildRoutingInput(missing,{cableIds:['1']}).input,{});
  assert.equal(blocked.status,'blocked');assert.ok(blocked.diagnostics.some(p=>p.code==='slab'));
});

test('перенос общего конца не изменяет кабели вне явно выбранного набора',async()=>{
  let project=fixture();const made=model.addMark(project,{schemeId:'1',typeId:project.markTypes[0].id,points:[{x:.1,y:.1}]});project=made.project;
  const geo=await import('../src/routing/geometry.js');const bound=geo.routingEndpointFromMark(project,made.mark.id,0);
  project=model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],...bound}],routingCables:[{...project.routingCables[0],id:'2',label:'Вне выбора'}]}}).project;
  project=model.updateMark(project,made.mark.id,{points:[{x:.15,y:.1}]}).project;
  const before=structuredClone(project),proposal=await planRouting(buildRoutingInput(project,{cableIds:['1']}).input,{});
  assert.equal(proposal.status,'blocked');assert.equal(proposal.patch,null);assert.ok(proposal.diagnostics.some(p=>p.code==='plannerSharedEndpoint'));
  assert.deepEqual(project,before);
});
