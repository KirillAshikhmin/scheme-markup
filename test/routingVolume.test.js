import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingView } from '../src/routing/presentation.js';
import { volumeScene } from '../src/volume/scene.js';
import { volumeRoutingOverlay } from '../src/volume/routing.js';

test('3D не добавляет изгиб к записанному первому участку от щита', () => {
  let project = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 }).project;
  project = model.setSchemeAnchor(project, '1', { x: 0, y: 0 }).project;
  project = model.applyRoutingPatch(project, { settings: { floorDatums: [{ schemeId: '1', baseMm: 0, slabMm: 0 }] } }).project;
  project = model.createRoutingLine(project, { label: 'Кабель', system: 'power',
    source: { label: 'Щит', schemeId: '1', position: { xMm: 0, yMm: 0, zRef: 'floor', offsetMm: 1000 } },
    recipients: [{ label: 'Точка', schemeId: '1', position: { xMm: 200, yMm: 100, zRef: 'floor', offsetMm: 1000 } }] }).project;
  project = { ...project, equipmentUnits: [{ id: 'cabinet', kind: 'enclosure', location: { markId: 'm' } }],
    routingNodes: project.routingNodes.map((node, index) => index ? node : { ...node, data: { ...node.data, equipmentUnitId: 'cabinet' } }) };
  const overlay = volumeRoutingOverlay(project, '1', { view: buildRoutingView(project) });
  assert.deepEqual(overlay.segments[0].points, [{ x: 0, y: 0, z: 1000 }, { x: 200, y: 100, z: 1000 }]);
});

test('3D overlay читает те же XYZ, возвращает локальные координаты сцены и не меняет стены/свет/проект', () => {
  let project = model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000}).project;
  project = model.addWall(project,{schemeId:'1',aMm:{x:0,y:0},bMm:{x:6000,y:0},thicknessMm:100}).project;
  project = model.setSchemeAnchor(project,'1',{x:100,y:200}).project;
  project = model.applyRoutingPatch(project,{settings:{floorDatums:[{schemeId:'1',baseMm:4000,slabMm:200}]}}).project;
  project = model.createRoutingLine(project,{label:'Кабель',system:'power',source:{label:'А',schemeId:'1',position:{xMm:1000,yMm:1000,zRef:'floor',offsetMm:500}},recipients:[{label:'Б',schemeId:'1',position:{xMm:4000,yMm:5000,zRef:'floor',offsetMm:500}}]}).project;
  const saved = structuredClone(project), plan = buildRoutingView(project,{kind:'cable',id:'1'});
  const plain = volumeScene(project,'1'), scene = volumeScene(project,'1',{routing:{view:plan}});
  assert.ok(scene.routing,'существующая сцена предоставляет монтажный overlay');
  assert.deepEqual(scene.routing.segmentPoints,plan.segmentPointsWorld);
  assert.deepEqual(scene.routing.segments[0].points,[{x:1000,y:1000,z:500},{x:4000,y:5000,z:500}]);
  assert.deepEqual(scene.routing.segments[0].systems,['power'],'тип системы приходит из роли линии, а не из имени');
  assert.deepEqual(scene.faces,plain.faces);
  assert.deepEqual(scene.marks,plain.marks);
  assert.equal(scene.routing.readonly,true);
  assert.equal(plan.cables[0].path.lengthMm,5000);
  assert.deepEqual(project,saved);
  const missing = model.applyRoutingPatch(project,{settings:{floorDatums:[{schemeId:'1',baseMm:null,slabMm:null}]}}).project;
  const unknown = volumeScene(missing,'1',{routing:{view:buildRoutingView(missing)}});
  assert.deepEqual(unknown.routing.segments,[],'визуальная высота дома не заменяет неизвестный datum');
});

test('3D помечает чужие помещения: кабели соседних комнат не сливаются с текущей', () => {
  let project = model.addScheme(model.createProject(),{name:'Этаж',width:1000,height:1000}).project;
  project = model.setSchemeAnchor(project,'1',{x:100,y:200}).project;
  project = model.applyRoutingPatch(project,{settings:{floorDatums:[{schemeId:'1',baseMm:0,slabMm:200}]}}).project;
  project = model.createRoutingLine(project,{label:'Кабель',system:'power',source:{label:'А',schemeId:'1',position:{xMm:1000,yMm:1000,zRef:'floor',offsetMm:500}},recipients:[{label:'Б',schemeId:'1',position:{xMm:4000,yMm:5000,zRef:'floor',offsetMm:500}}]}).project;
  const rooms = [
    { roomId: 'A', pointsMm: [{x:0,y:0},{x:6000,y:0},{x:6000,y:6000},{x:0,y:6000}] },
    { roomId: 'B', pointsMm: [{x:7000,y:0},{x:12000,y:0},{x:12000,y:6000},{x:7000,y:6000}] },
  ];
  const view = buildRoutingView(project);
  const foreign = volumeRoutingOverlay(project,'1',{view,rooms,focusRoom:'B'});
  assert.equal(foreign.segments[0].foreign,true,'кабель в комнате A приглушается, когда камера в B');
  assert.equal(foreign.segments[0].room,'A');
  const own = volumeRoutingOverlay(project,'1',{view,rooms,focusRoom:'A'});
  assert.equal(own.segments[0].foreign,false,'кабель своей комнаты остаётся ярким');
  const outside = volumeRoutingOverlay(project,'1',{view,rooms,focusRoom:null});
  assert.equal(outside.segments[0].foreign,false,'вне помещений приглушать нечего');
});
