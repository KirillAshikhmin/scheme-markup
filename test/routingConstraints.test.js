import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';
import { routingEditPatch } from '../src/routing/editing.js';

function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const endpoint = { label: 'Порт', schemeId: made.scheme.id, position: { xMm: 0, yMm: 1000, zRef: 'floor', offsetMm: 1000 } };
  const project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power', source: endpoint, recipients: [{ ...endpoint, position: { ...endpoint.position, xMm: 6000 } }] }).project;
  return { project, schemeId: made.scheme.id };
}
const pos = (xMm, yMm, offsetMm = 1000) => ({ xMm, yMm, zRef: 'floor', offsetMm });

test('ограничения: запрет, обязательная точка, реальные проходы и введённое расстояние дают адресные ошибки', () => {
  let { project, schemeId } = fixture();
  const zone = { id: '1', kind: 'forbiddenZone', schemeId, geometry: { pointsMm: [{ x: 2000, y: 500 }, { x: 4000, y: 500 }, { x: 4000, y: 1500 }, { x: 2000, y: 1500 }] }, settings: { fullHeight: true }, confirmation: {} };
  project = model.applyRoutingPatch(project, { put: { routingConstraints: [zone] } }).project;
  const forbidden = geometry.buildRoutingGeometry(project).problems.find(p => p.code === 'forbidden');
  assert.ok(forbidden, 'пересечение запрещённой зоны должно быть найдено');
  assert.ok(forbidden.refs.some(ref => ref.collection === 'routingConstraints' && ref.id === '1'));
  assert.ok(forbidden.refs.some(ref => ref.collection === 'routingSegments' && ref.id === '1'));
  const outside = model.applyRoutingPatch(project, routingEditPatch(project, { kind: 'moveSegment', segmentId: '1', dxMm: 0, dyMm: 1500 }).patch).project;
  assert.equal(geometry.buildRoutingGeometry(outside).problems.some(p => p.code === 'forbidden'), false);
  assert.equal(routingEditPatch(outside, { kind: 'moveSegment', segmentId: '1', dxMm: 0, dyMm: -1500 }).patch, null);
  const crossed = { ...zone, geometry: { pointsMm: [{ x: 0, y: 0 }, { x: 1000, y: 1000 }, { x: 0, y: 1000 }, { x: 1000, y: 0 }] } };
  assert.equal(model.applyRoutingPatch(project, { put: { routingConstraints: [crossed] } }).changed, false);
  const required = { id: '2', kind: 'requiredPoint', schemeId, geometry: { position: pos(3000, 1500) }, settings: { system: 'power', toleranceMm: 10 }, confirmation: {} };
  const requiredProject = model.applyRoutingPatch(fixture().project, { put: { routingConstraints: [required] } }).project;
  assert.ok(geometry.buildRoutingGeometry(requiredProject).problems.some(p => p.code === 'requiredPoint'));
  const via = model.applyRoutingPatch(requiredProject, routingEditPatch(requiredProject, { kind: 'insertBend', segmentId: '1', position: pos(3000, 1500) }).patch).project;
  assert.equal(geometry.buildRoutingGeometry(via).problems.some(p => p.code === 'requiredPoint'), false);
  let walled = model.addWall(fixture().project, { schemeId, aMm: { x: 3000, y: 0 }, bMm: { x: 3000, y: 3000 }, thicknessMm: 200 }).project;
  walled = model.setSchemeWallHeight(walled, schemeId, 3000).project;
  // Даже нарисованный дверной проём не разрешает монтажный проход.
  walled = { ...walled, openings: [{ id: '1', wallId: '1', kind: 'door', atMm: 1000, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 }] };
  assert.ok(geometry.buildRoutingGeometry(walled).problems.some(p => p.code === 'passage'));
  const passage = { id: '1', kind: 'passage', schemeId, geometry: { wallId: '1', entry: pos(2890, 1000), exit: pos(3110, 1000), widthMm: 100, heightMm: 100 }, settings: {}, confirmation: { confirmed: true } };
  passage.confirmation.geometryStamp = geometry.routingPassageStamp(walled, passage);
  const confirmed = model.applyRoutingPatch(walled, { put: { routingConstraints: [passage], routingSegments: [{ ...walled.routingSegments[0], passageId: '1' }] } }).project;
  assert.equal(geometry.buildRoutingGeometry(confirmed).problems.some(p => ['passage', 'passageStale', 'passageHost'].includes(p.code)), false);
  const changed = model.updateWall(confirmed, '1', { thicknessMm: 240 }).project;
  assert.ok(geometry.buildRoutingGeometry(changed).problems.some(p => p.code === 'passageStale'));
  const misplaced = { ...passage, geometry: { ...passage.geometry, entry: pos(2890, 2500), exit: pos(3110, 2500) } };
  misplaced.confirmation = { confirmed: true, geometryStamp: geometry.routingPassageStamp(walled, misplaced) };
  const missed = model.applyRoutingPatch(confirmed, { put: { routingConstraints: [misplaced] } }).project;
  assert.ok(geometry.buildRoutingGeometry(missed).problems.some(p => p.code === 'passage'));
  const base = fixture(); const endpoint = { label: 'Связь', schemeId, position: pos(0, 1200) };
  let mixed = model.createRoutingLine(base.project, { label: 'Сигнал', system: 'signal', source: endpoint, recipients: [{ ...endpoint, position: pos(6000, 1200) }] }).project;
  assert.ok(geometry.buildRoutingGeometry(mixed).problems.some(p => p.code === 'distanceMissing'));
  mixed = model.applyRoutingPatch(mixed, { settings: { systemDistanceMm: 300 } }).project;
  const distance = geometry.buildRoutingGeometry(mixed).problems.find(p => p.code === 'systemDistance');
  assert.equal(distance.evidence.distanceMm, 200);
  assert.equal(distance.evidence.limitMm, 300);
  const enough = model.applyRoutingPatch(mixed, { settings: { systemDistanceMm: 200 } }).project;
  assert.equal(geometry.buildRoutingGeometry(enough).problems.some(p => p.code === 'systemDistance'), false);
  assert.equal(model.applyRoutingPatch(mixed, { settings: { systemDistanceMm: -1 } }).changed, false);
});

test('касание на вводе: подходы к одному прибору с противоположных сторон не дают параллельного соседства', () => {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  let project = model.createRoutingLine(made.project, { label: 'Питание', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 1000) },
    recipients: [{ label: 'Термостат', schemeId, position: pos(3000, 1000) }] }).project;
  const thermostat = project.routingNodes.find(node => node.label === 'Термостат');
  project = model.createRoutingLine(project, { label: 'NTC', system: 'signal',
    source: { label: 'Модуль', schemeId, position: pos(6000, 1000) },
    recipients: [{ nodeId: thermostat.id, portId: thermostat.ports[0].id }] }).project;
  project = model.applyRoutingPatch(project, { settings: { systemDistanceMm: 300 } }).project;
  const touching = geometry.buildRoutingGeometry(project).problems;
  assert.equal(touching.some(issue => ['systemDistance', 'distanceCrossing'].includes(issue.code)), false,
    'касание в общем приборе — не параллельный ход и не пересечение');
  // Без общего прибора то же касание — локальное сближение, а не молчание.
  const apart = model.createRoutingLine(made.project, { label: 'Питание', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 1000) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(3000, 1000) }] }).project;
  const loose = model.createRoutingLine(apart, { label: 'NTC', system: 'signal',
    source: { label: 'Модуль', schemeId, position: pos(6000, 1000) },
    recipients: [{ label: 'Датчик', schemeId, position: pos(3000, 1000) }] }).project;
  const crossed = geometry.buildRoutingGeometry(model.applyRoutingPatch(loose, { settings: { systemDistanceMm: 300 } }).project).problems
    .filter(issue => issue.code === 'distanceCrossing');
  assert.equal(crossed.some(issue => issue.evidence.parallelLengthMm === 0), true,
    'локальное касание без общего прибора остаётся предметом проверки');
});

test('межэтажный сегмент не скрывает пересечение стены до перекрытия', () => {
  let { project, schemeId } = fixture();
  project = model.addWall(project, { schemeId, aMm: { x: 1500, y: 0 }, bMm: { x: 1500, y: 3000 }, thicknessMm: 200 }).project;
  project = model.setSchemeWallHeight(project, schemeId, 3000).project;
  project = model.addScheme(project, { name: 'Верх', width: 1000, height: 500 }).project;
  for (const id of ['1', '2']) project = model.setSchemeAnchor(project, id, { x: 0, y: 0 }).project;
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[1], schemeId: '2' }] }, settings: { floorDatums: ['1', '2'].map((id, i) => ({ schemeId: id, baseMm: i * 4000, slabMm: 200, alignmentConfirmed: true, geometryStamp: geometry.routingFloorStamp(project, id) })) } }).project;
  const issues = geometry.buildRoutingGeometry(project).problems;
  assert.ok(issues.some(p => p.code === 'passage' && p.refs.some(r => r.collection === 'walls' && r.id === '1')));
  assert.ok(issues.some(p => p.code === 'passage' && p.field === 'passageId'));
});

test('проём снимает пересечение только в своих пределах: низ двери свободен, над проёмом нужен собственный проход', () => {
  let { project, schemeId } = fixture();
  project = model.addWall(project, { schemeId, aMm: { x: 3000, y: 0 }, bMm: { x: 3000, y: 3000 }, thicknessMm: 200 }).project;
  project = model.setSchemeWallHeight(project, schemeId, 3000).project;
  project = { ...project, openings: [{ id: '1', wallId: '1', kind: 'door', atMm: 1000, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 }] };
  const line = (label, offsetMm) => {
    const made = model.createRoutingLine(project, { label, system: 'power',
      source: { label: label + ' A', schemeId, position: pos(1000, 1400, offsetMm) },
      recipients: [{ label: label + ' Б', schemeId, position: pos(5000, 1400, offsetMm) }] });
    project = made.project;
    return made.project.routingLines.at(-1).id;
  };
  const low = line('Низ', 20), high = line('Верх', 2770);
  const segmentOf = lineId => {
    const lineRow = project.routingLines.find(row => row.id === lineId);
    return project.routingSegments.find(segment => segment.fromNodeId === lineRow.source.nodeId && segment.toNodeId === lineRow.members[0].nodeId);
  };
  const problems = geometry.buildRoutingGeometry(project).problems.filter(issue => issue.code === 'passage');
  assert.equal(problems.some(issue => issue.refs.some(ref => ref.collection === 'routingSegments' && ref.id === segmentOf(low).id)), false, 'кабель в пределах дверного проёма не получает ложное пересечение');
  assert.ok(problems.some(issue => issue.refs.some(ref => ref.collection === 'routingSegments' && ref.id === segmentOf(high).id)), 'кабель над проёмом требует собственного прохода');
});

test('запретная зона учитывает смещение и толщину кабеля даже при свободной оси', () => {
  const { project, schemeId } = fixture();
  const zone = { id: '1', kind: 'forbiddenZone', schemeId, geometry: {pointsMm: [
    {x: 1500,y: 1108}, {x: 3500,y: 1108}, {x: 3500,y: 1300}, {x: 1500,y: 1300}
  ]}, settings: {fullHeight:true}, confirmation:{} };
  const draft = { ...project, routingConstraints:[zone],
    routingCables: project.routingCables.map(c=>({...c,layout:{diameterMm:10,bendRadiusMm:60}})),
    routingSegments: project.routingSegments.map(s=>({...s,layout:{rows:[['1']],side:'left',gapMm:0,extraBeforeMm:{1:100}}})) };
  const issues=p=>geometry.buildRoutingGeometry(p).problems.filter(v=>v.code==='forbidden');
  assert.equal(issues(draft).length,1);
  assert.ok(issues(draft)[0].refs.some(ref=>ref.collection==='routingCables'&&ref.id==='1'));
  const aside=routingEditPatch(draft,{kind:'moveSegment',segmentId:'1',dxMm:0,dyMm:-50}).candidate.project;
  assert.equal(issues(aside).length,0);
  assert.equal(routingEditPatch(aside,{kind:'moveSegment',segmentId:'1',dxMm:0,dyMm:50}).patch,null);
  assert.equal(issues({...draft,routingConstraints:[{...zone,settings:{fullHeight:true,system:'signal'}}]}).length,0);
  assert.equal(issues({...draft,routingConstraints:[{...zone,settings:{fullHeight:false},geometry:{...zone.geometry,minZMm:1100,maxZMm:1500}}]}).length,0);
});

test('удаление излома сохраняет проход с любой стороны, два разных объединять нельзя', () => {
  const { project, schemeId } = fixture();
  const split = routingEditPatch(project,{kind:'insertBend',segmentId:'1',position:pos(1500,1000)}).candidate.project;
  const passages = ['1','2'].map(id=>({id,kind:'passage',schemeId,geometry:{
    wallId:'1',entry:pos(2900,1000),exit:pos(3100,1000),widthMm:80,heightMm:80
  },settings:{},confirmation:{confirmed:false}}));
  const walled=model.addWall(split,{schemeId,aMm:{x:3000,y:0},bMm:{x:3000,y:3000},thicknessMm:100}).project;
  const merge = (a,b) => routingEditPatch({...walled,routingConstraints:passages,
    routingSegments:walled.routingSegments.map((s,i)=>(i?b:a)?{...s,passageId:i?b:a}:s)},{kind:'removeBend',nodeId:'3'});
  assert.equal(merge(undefined,'1').patch.put.routingSegments[0].passageId,'1');
  assert.equal(merge('1',undefined).patch.put.routingSegments[0].passageId,'1');
  assert.equal(merge('1','2').patch,null);
});

test('запрет на нижнем этаже не блокирует горизонтальную ветку наверху', () => {
  let {project}=fixture();
  project=model.addScheme(project,{name:'Верх',width:1000,height:500}).project;
  for (const id of ['1','2']) project=model.setSchemeAnchor(project,id,{x:0,y:0}).project;
  project=routingEditPatch(project,{kind:'insertBend',segmentId:'1',position:pos(800,1000)}).candidate.project;
  project=model.applyRoutingPatch(project,{put:{
    routingNodes:project.routingNodes.filter(n=>n.id!=='1').map(n=>({...n,schemeId:'2'})),
    routingConstraints:[{id:'1',kind:'forbiddenZone',schemeId:'1',geometry:{pointsMm:[
      {x:4000,y:500},{x:5000,y:500},{x:5000,y:1500},{x:4000,y:1500}
    ]},settings:{fullHeight:true},confirmation:{}}]
  },settings:{floorDatums:['1','2'].map((id,i)=>({schemeId:id,baseMm:i*4000,slabMm:200,alignmentConfirmed:true,geometryStamp:geometry.routingFloorStamp(project,id)}))}}).project;
  assert.equal(geometry.buildRoutingGeometry(project).problems.some(t=>t.code==='forbidden'),false);
});
