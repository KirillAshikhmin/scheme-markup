import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingGeometry } from '../src/routing/geometry.js';
import { buildRoutingInput, planRouting } from '../src/routing/planner.js';
import { routingDecisionStamp } from '../src/routing/model.js';
import { routingSharedDecisionRuns } from '../src/routing/geometry.js';

function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const room = model.addRoom(project, { name: 'Помещение' });
  project = model.addOutline(room.project, { schemeId: made.scheme.id, roomId: room.room.id, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }).project;
  const point = (xMm, yMm) => ({ schemeId: made.scheme.id, label: 'Точка', position: { xMm, yMm, zRef: 'floor', offsetMm: 0 } });
  project = model.createRoutingLine(project, { label: 'Сила', system: 'power', source: point(1000, 1000), recipients: [point(9000, 1000)] }).project;
  project = model.createRoutingLine(project, { label: 'Сигнал', system: 'signal', source: point(1000, 9000), recipients: [point(9000, 9000)] }).project;
  const signal = project.routingCables[1];
  const updated = model.applyRoutingPatch(project, { put: {
    routingNodes: [{ id: '5', label: 'А', kind: 'waypoint', ...point(1000, 1000) }, { id: '6', label: 'Б', kind: 'waypoint', ...point(9000, 1000) }],
    routingSegments: [{ id: '3', fromNodeId: '3', toNodeId: '5', locked: false }, { id: '4', fromNodeId: '5', toNodeId: '6', locked: false }, { id: '5', fromNodeId: '6', toNodeId: '4', locked: false }],
    routingCables: [{ ...signal, walk: [{ segmentId: '3', reverse: false }, { segmentId: '4', reverse: false }, { segmentId: '5', reverse: false }] }],
  }, remove: { routingSegments: ['2'] }, settings: { systemDistanceMm: 300 } });
  assert.deepEqual(updated.problems, []);
  return updated.project;
}
const search = (project, cableIds) => planRouting(buildRoutingInput(project, { cableIds, mount: { zRef: 'floor', offsetMm: 0 }, connections: 'keep' }).input, {});

test('выбранные конфликтующие пути можно заменить вместе, сохранив кабели и проектные расстояния', async () => {
  const project = fixture(), before = structuredClone(project), proposal = await search(project, ['1', '2']);
  assert.equal(proposal.status, 'ready');
  assert.equal(proposal.unrouted.length, 0);
  assert.equal(proposal.preview.routes.length, 2);
  assert.deepEqual(project, before);
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(accepted.project.routingCables.map(cable => [cable.id, cable.from, cable.to, cable.roles]), before.routingCables.map(cable => [cable.id, cable.from, cable.to, cable.roles]));
  assert.ok(!buildRoutingGeometry(accepted.project).problems.some(issue => ['systemDistance', 'distanceCrossing', 'sharedPathForbidden'].includes(issue.code)));
});

test('невыбранный путь остаётся препятствием при перепрокладке', async () => {
  const project = fixture(), before = structuredClone(project), proposal = await search(project, ['1']);
  assert.equal(proposal.status, 'blocked');
  assert.equal(proposal.patch, null);
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
  assert.deepEqual(project, before);
});

test('общий участок невыбранного кабеля остаётся препятствием даже при выборе другого кабеля', async () => {
  let project = fixture();
  project = model.applyRoutingPatch(project, { put: { routingCables: [{ ...project.routingCables[1], id: '3', label: 'Не выбран' }] } }).project;
  const proposal = await search(project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.equal(proposal.patch, null);
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
});

test('закреплённый путь выбранного кабеля остаётся препятствием для других выбранных линий', async () => {
  let project = fixture();
  project = model.applyRoutingPatch(project, { put: { routingSegments: [{ ...project.routingSegments.find(row => row.id === '4'), locked: true }] } }).project;
  const proposal = await search(project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.equal(proposal.patch, null);
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
});

test('участок с ручной высотой выбранного кабеля остаётся препятствием', async () => {
  let project = fixture();
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes.find(row => row.id === '5'), data: { heightOverride: true } }] } }).project;
  const proposal = await search(project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.equal(proposal.patch, null);
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
});

test('сохранённая раскладка выбранного участка остаётся препятствием', async () => {
  let project = fixture();
  const changed = model.applyRoutingPatch(project, { put: { routingSegments: [{ ...project.routingSegments.find(row => row.id === '4'), layout: { rows: [['2']], gapMm: 5 } }] } });
  assert.deepEqual(changed.problems, []);
  const proposal = await search(changed.project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
});

test('перепрокладка выбранного кабеля сохраняет его участок с ручной раскладкой', async () => {
  let project = fixture();
  const updated = model.applyRoutingPatch(project, { put: {
    routingNodes: ['1', '2', '5', '6'].map(id => ({ ...project.routingNodes.find(node => node.id === id),
      position: { ...project.routingNodes.find(node => node.id === id).position, yMm: ['1', '2'].includes(id) ? 9000 : 5000 } })),
    routingSegments: [{ ...project.routingSegments.find(row => row.id === '4'), layout: { rows: [['2']], gapMm: 5 } }],
  }, settings: { systemDistanceMm: 0 } });
  assert.deepEqual(updated.problems, []);
  const proposal = await search(updated.project, ['2']);
  assert.equal(proposal.status, 'ready');
  assert.ok(proposal.patch.put.routingCables[0].walk.some(step => step.segmentId === '4'));
  const accepted = model.applyRoutingProposal(updated.project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(accepted.project.routingSegments.find(row => row.id === '4').layout, { rows: [['2']], gapMm: 5 });
});

test('перепрокладка сохраняет участок и геометрию принятого решения', async () => {
  let project = fixture();
  project = model.applyRoutingPatch(project, { settings: { systemDistanceMm: 0 } }).project;
  const runs = routingSharedDecisionRuns(project, '1', '2');
  const decision = { kind: 'sharedRoute', cableIds: ['1', '2'], segmentIds: [...new Set(runs.flatMap(run => [run.first, run.second]))],
    method: 'separateConduit', separationMm: 20, author: 'Инженер', createdAt: '2026-12-05T00:00:00Z',
    project: { status: 'accepted', at: '2026-12-05T00:00:00Z' }, installation: { status: 'unknown' }, equipment: { status: 'unknown' }, runs, geometryStamp: '' };
  decision.geometryStamp = routingDecisionStamp(project, decision);
  const added = model.applyRoutingPatch(project, { put: { routingDecisions: [decision] } });
  assert.deepEqual(added.problems, []);
  const proposal = await search(added.project, ['2']);
  assert.equal(proposal.status, 'ready');
  assert.ok(proposal.patch.put.routingCables[0].walk.some(step => step.segmentId === '4'));
  const accepted = model.applyRoutingProposal(added.project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.equal(routingDecisionStamp(accepted.project, accepted.project.routingDecisions[0]), decision.geometryStamp);
});

test('участки принятого решения сохраняются среди препятствий', async () => {
  let project = fixture();
  const runs = routingSharedDecisionRuns(project, '1', '2');
  assert.ok(runs.length);
  const decision = { kind: 'sharedRoute', cableIds: ['1', '2'], segmentIds: [...new Set(runs.flatMap(run => [run.first, run.second]))],
    method: 'separateConduit', separationMm: 20, author: 'Инженер', createdAt: '2026-12-05T00:00:00Z',
    project: { status: 'accepted', at: '2026-12-05T00:00:00Z' }, installation: { status: 'unknown' }, equipment: { status: 'unknown' }, runs, geometryStamp: '' };
  decision.geometryStamp = routingDecisionStamp(project, decision);
  const added = model.applyRoutingPatch(project, { put: { routingDecisions: [decision] } });
  assert.deepEqual(added.problems, []);
  const proposal = await search(added.project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
  assert.deepEqual(added.project.routingDecisions[0].geometryStamp, decision.geometryStamp);
});

test('непроверенный самопересекающийся маршрут не препятствует проверке следующего кабеля', async () => {
  let project = fixture();
  const point = (xMm, yMm) => ({ xMm, yMm, zRef: 'floor', offsetMm: 0 });
  const updated = model.applyRoutingPatch(project, { put: {
    routingNodes: [
      { ...project.routingNodes.find(node => node.id === '3'), position: point(5000, 2000) },
      { ...project.routingNodes.find(node => node.id === '4'), position: point(5000, 8000) },
      { ...project.routingNodes.find(node => node.id === '5'), position: point(9000, 9000) },
      { ...project.routingNodes.find(node => node.id === '6'), position: point(1000, 9000) },
    ],
    routingSegments: [{ id: '3', fromNodeId: '1', toNodeId: '5', locked: false }, { id: '4', fromNodeId: '5', toNodeId: '6', locked: false },
      { id: '5', fromNodeId: '6', toNodeId: '2', locked: false }, { id: '6', fromNodeId: '3', toNodeId: '4', locked: false }],
    routingCables: [{ ...project.routingCables[0], walk: ['3', '4', '5'].map(segmentId => ({ segmentId, reverse: false })) },
      { ...project.routingCables[1], walk: [{ segmentId: '6', reverse: false }] }],
  }, remove: { routingSegments: ['1'] } });
  assert.deepEqual(updated.problems, []);
  project = updated.project;
  const before = structuredClone(project), proposal = await search(project, ['1', '2']);
  assert.equal(proposal.status, 'blocked');
  assert.equal(proposal.patch, null, 'частичное предложение не применяется');
  assert.ok(proposal.unrouted.some(row => row.cableId === '1'));
  assert.ok(proposal.diagnostics.some(issue => issue.code === 'selfIntersection'));
  assert.ok(proposal.preview.routes.some(route => route.cableId === '2'), 'следующий кабель проверен без несостоявшегося маршрута');
  assert.deepEqual(project, before);
});
