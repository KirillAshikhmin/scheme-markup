import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { routingCablePath } from '../src/routing/geometry.js';

function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const endpoint = { label: 'Порт', schemeId: made.scheme.id, position: { xMm: 0, yMm: 0, zRef: 'floor', offsetMm: 0 } };
  const project = model.createRoutingLine(made.project, { label: 'Линия', system: 'power', source: endpoint, recipients: [{ ...endpoint, position: { ...endpoint.position, xMm: 6000 } }] }).project;
  return model.applyRoutingPatch(project, { put: { routingCables: [{ ...project.routingCables[0], id: '2', label: 'Вторая' }] } }).project;
}

test('удаление излома не теряет разные сохранённые раскладки участков', async () => {
  const { routingEditPatch } = await import('../src/routing/editing.js');
  let project = fixture();
  const insert = routingEditPatch(project, { kind: 'insertBend', segmentId: '1', position: { xMm: 3000, yMm: 0, zRef: 'floor', offsetMm: 0 } });
  project = model.applyRoutingPatch(project, insert.patch).project;
  const [first, last] = project.routingSegments;
  const layout = { rows: [['1', '2']], gapMm: 10, extraBeforeMm: { '1': 40 } };
  project = model.applyRoutingPatch(project, { put: { routingSegments: [{ ...first, layout }, { ...last, layout: { ...layout, extraBeforeMm: { '1': 80 } } }] } }).project;
  const saved = structuredClone(project), result = routingEditPatch(project, { kind: 'removeBend', nodeId: '3' });
  assert.equal(result.patch, null);
  assert.equal(result.problems[0].code, 'bendLayout');
  assert.deepEqual(project, saved);
  project = model.applyRoutingPatch(project, { put: { routingSegments: [{ ...last, layout }] } }).project;
  const allowed = routingEditPatch(project, { kind: 'removeBend', nodeId: '3' });
  assert.deepEqual(allowed.problems, []);
  assert.deepEqual(allowed.patch.put.routingSegments[0].layout, layout);
});

test('правка: общий участок, излом, высота, фиксация и отделение ветви дают атомарные patches без мутации', async () => {
  const editing = await import('../src/routing/editing.js').catch(() => ({}));
  assert.equal(typeof editing.routingEditPatch, 'function', 'нужен публичный шов ручной правки');
  const before = fixture(); const saved = structuredClone(before);
  const apply = (project, command) => {
    const result = editing.routingEditPatch(project, command);
    assert.deepEqual(result.problems, []);
    const written = model.applyRoutingPatch(project, result.patch, { expectedStamp: model.routingInputStamp(project) });
    assert.deepEqual(written.problems, []);
    return written.project;
  };
  const move = editing.routingEditPatch(before, { kind: 'moveSegment', segmentId: '1', dxMm: 200, dyMm: 300 });
  assert.deepEqual(move.affectedCableIds, ['1', '2']);
  assert.deepEqual(move.patch.put.routingNodes.map(n => [n.position.xMm, n.position.yMm]), [[200, 300], [6200, 300]]);
  assert.deepEqual(before, saved);
  let project = apply(before, { kind: 'insertBend', segmentId: '1', position: { xMm: 3000, yMm: 0, zRef: 'floor', offsetMm: 0 } });
  assert.equal(project.routingNodes.length, 3);
  assert.equal(project.routingCables[0].walk.length, 2);
  assert.deepEqual(project.routingCables[0].walk, project.routingCables[1].walk);
  project = apply(project, { kind: 'height', nodeIds: ['3'], zRef: 'absolute', offsetMm: 4000 });
  assert.equal(project.routingNodes[0].position.offsetMm, 0);
  assert.equal(routingCablePath(project, '1').lengthMm, 10000);
  project = apply(project, { kind: 'height', lineId: '1', zRef: 'floor', offsetMm: 100 });
  assert.equal(project.routingNodes.find(n => n.id === '3').position.offsetMm, 4000, 'группа не стирает локальное переопределение');
  project = apply(project, { kind: 'lock', segmentIds: ['1'], locked: true });
  const locked = editing.routingEditPatch(project, { kind: 'movePoint', nodeId: '3', xMm: 3500, yMm: 0 });
  assert.equal(locked.patch, null);
  assert.equal(locked.problems[0].code, 'locked');
  project = apply(project, { kind: 'lock', segmentIds: ['1'], locked: false });
  const removed = apply(project, { kind: 'removeBend', nodeId: '3' });
  assert.equal(removed.routingNodes.length, 2);
  assert.equal(removed.routingCables[0].walk.length, 1);
  assert.equal(routingCablePath(removed, '1').lengthMm, 6000);
  const branch = apply(before, { kind: 'detach', cableId: '1' });
  assert.deepEqual(branch.routingCables[1], before.routingCables[1]);
  assert.deepEqual(branch.routingNodes.slice(0, 2), before.routingNodes);
  assert.deepEqual(branch.routingCables[0].from, before.routingCables[0].from, 'электрический порт не клонируется');
  const privateStep = branch.routingCables[0].walk[1];
  const moved = apply(branch, { kind: 'moveSegment', segmentId: privateStep.segmentId, dxMm: 0, dyMm: 1000 });
  assert.equal(routingCablePath(moved, '2').lengthMm, 6000);
  assert.equal(routingCablePath(moved, '1').lengthMm, 8000);
  assert.equal(editing.routingEditPatch(before, { kind: 'height', nodeIds: ['1'], zRef: 'floor', offsetMm: -1 }).patch, null);
  const reversed = model.applyRoutingPatch(before, { put: { routingCables: [{ ...before.routingCables[1], from: before.routingCables[1].to, to: before.routingCables[1].from, walk: [{ segmentId: '1', reverse: true }] }] } }).project;
  const splitReverse = apply(reversed, { kind: 'insertBend', segmentId: '1', position: { xMm: 3000, yMm: 0, zRef: 'floor', offsetMm: 0 } });
  assert.equal(routingCablePath(splitReverse, '2').lengthMm, 6000);
  const unbent = apply(splitReverse, { kind: 'removeBend', nodeId: '3' });
  assert.equal(routingCablePath(unbent, '2').lengthMm, 6000);
  assert.deepEqual(before, saved);
});

test('межэтажный участок допускает явный излом с абсолютной высотой; существующий запрет не ослабляется движением', () => {
  let project = model.addScheme(fixture(), { name: 'Верх', width: 1000, height: 500 }).project;
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[1], schemeId: '2', position: { xMm: 6000, yMm: 0, zRef: 'absolute', offsetMm: 4000 } }] } }).project;
  return import('../src/routing/editing.js').then(({ routingEditPatch }) => {
    const split = routingEditPatch(project, { kind: 'insertBend', segmentId: '1', schemeId: '1', position: { xMm: 3000, yMm: 0, zRef: 'absolute', offsetMm: 2000 } });
    assert.ok(split.patch, 'межэтажный излом вводится явно на плане');
    const changed = model.applyRoutingPatch(project, split.patch);
    assert.deepEqual(changed.problems, []);
    assert.equal(changed.project.routingNodes.at(-1).position.offsetMm, 2000);
    const zone = { id: '1', kind: 'forbiddenZone', schemeId: '1', geometry: { pointsMm: [{ x: 1000, y: -1000 }, { x: 5000, y: -1000 }, { x: 5000, y: 1000 }, { x: 1000, y: 1000 }] }, settings: { fullHeight: true }, confirmation: {} };
    const invalid = model.applyRoutingPatch(fixture(), { put: { routingConstraints: [zone] } }).project;
    assert.equal(routingEditPatch(invalid, { kind: 'moveSegment', segmentId: '1', dxMm: 0, dyMm: 100 }).patch, null, 'уже существующий конфликт не разрешает новый неверный маршрут');
  });
});
