import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingInput, planRouting } from '../src/routing/planner.js';
import { buildRoutingGeometry, routingCablePath } from '../src/routing/geometry.js';
import { routingLaidCablePath } from '../src/routing/layout.js';

function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const room = model.addRoom(project, { name: 'Помещение' });
  project = model.addOutline(room.project, { schemeId: made.scheme.id, roomId: room.room.id, points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }).project;
  return { project, schemeId: made.scheme.id };
}

const end = (schemeId, xMm, yMm) => ({ schemeId, label: 'Точка', position: { xMm, yMm, zRef: 'floor', offsetMm: 0 } });

const segmentDeltas = points => points.slice(1).map((point, index) => {
  const a = points[index];
  return { dx: point.x - a.x, dy: point.y - a.y, dz: (point.z ?? 0) - (a.z ?? 0) };
});

test('ортогональная прокладка: все участки строго горизонтальны или вертикальны, без возвратов', async () => {
  const proposal = await route(diagonal());
  assert.equal(proposal.status, 'ready');
  const points = proposal.preview.routes[0].points;
  assert.ok(points.length >= 2, 'путь состоит хотя бы из двух точек');
  for (const delta of segmentDeltas(points)) {
    const planar = Math.hypot(delta.dx, delta.dy);
    if (planar < 1e-6) continue; // вертикальный подъём — в плане точка
    assert.ok(Math.abs(delta.dx) < 1e-6 || Math.abs(delta.dy) < 1e-6, `участок ${JSON.stringify(delta)} должен идти строго по оси X или Y`);
  }
  // Без разворотов назад и микро-зигзагов (S-сдвиг начинается с возврата).
  for (let i = 2; i < points.length; i++) {
    const a = points[i - 2], b = points[i - 1], c = points[i];
    const inLen = Math.hypot(b.x - a.x, b.y - a.y), outLen = Math.hypot(c.x - b.x, c.y - b.y);
    if (inLen < 1e-6 || outLen < 1e-6) continue;
    const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (inLen * outLen);
    assert.ok(dot > -0.5, `кабель не возвращается к старой точке (dot=${dot.toFixed(3)})`);
    if (Math.abs(dot) < 0.5) assert.ok(Math.min(inLen, outLen) >= 1, 'ноги поворота не сжимаются в иглу');
  }
});

test('длина маршрута равна манхэттенской — кабеля минимально возможное количество', async () => {
  const proposal = await route(diagonal());
  assert.equal(proposal.status, 'ready');
  const manhattan = Math.abs(4000 - 1000) + Math.abs(5000 - 1000);
  assert.ok(Math.abs(proposal.preview.routes[0].lengthMm - manhattan) < 1e-3,
    `длина ${proposal.preview.routes[0].lengthMm} равна манхэттенской ${manhattan}`);
});

test('силовая и слаботочная линии не накладываются друг на друга', async () => {
  const { project: base, schemeId } = fixture();
  let project = model.createRoutingLine(base, { label: 'Силовая', system: 'power', source: end(schemeId, 1000, 1000), recipients: [end(schemeId, 4000, 4000)] }).project;
  project = model.createRoutingLine(project, { label: 'Слаботочная', system: 'signal', source: end(schemeId, 1000, 5000), recipients: [end(schemeId, 4000, 9000)] }).project;
  for (const id of ['1', '2']) project = model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines.find(l => l.id === id), settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  project = model.applyRoutingPatch(project, { settings: { ...project.routingSettings, systemDistanceMm: 100 } }).project;
  const proposal = await planRouting(buildRoutingInput(project, { cableIds: ['1', '2'] }).input, {});
  assert.equal(proposal.status, 'ready');
  const [first, second] = proposal.preview.routes;
  assert.ok(Math.min(...second.points.map(p => p.y)) - Math.max(...first.points.map(p => p.y)) >= 100);
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(buildRoutingGeometry(accepted.project).problems, []);
});

test('повороты скругляются дугой паспортного радиуса кабеля', async () => {
  const base = diagonal();
  const project = model.applyRoutingPatch(base, { put: { routingCables: [{ ...base.routingCables[0], layout: { bendRadiusMm: 120, bendBasis: 'axis' } }] } }).project;
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  const geometry = buildRoutingGeometry(accepted.project);
  const laid = routingLaidCablePath(accepted.project, '1', geometry, { auto: true });
  assert.ok(laid && laid.points.length > proposal.preview.routes[0].points.length,
    `дуги скругления добавляют точки (осевых вершин ${proposal.preview.routes[0].points.length}, точек пути ${laid.points.length})`);
  // Конец в полосе смещён от общей оси на полдиаметра, поэтому измеряем
  // скругление между фактическими концами кабеля. Допуск на хорды дуги.
  const first = laid.points[0], last = laid.points.at(-1);
  const sharp = Math.abs(last.x - first.x) + Math.abs(last.y - first.y);
  assert.equal(laid.axisLengthMm, 7000);
  assert.deepEqual(laid.bendProblems, []);
  assert.ok(Math.abs((sharp - laid.lengthMm) - (240 - 60 * Math.PI)) < 1);
});

function diagonal() {
  const { project: base, schemeId } = fixture();
  const project = model.createRoutingLine(base, { label: 'Линия', system: 'power', source: end(schemeId, 1000, 1000), recipients: [end(schemeId, 4000, 5000)] }).project;
  return model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
}

const route = (project, options) => planRouting(buildRoutingInput(project, { cableIds: ['1'] }).input, options);

test('поворот занимает два настоящих участка с тем же профилем, повторная прокладка их использует', async () => {
  const project = diagonal();
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  const preview = proposal.preview.routes[0];
  assert.deepEqual(preview.cost.slice(0, 4), [7000, 0, 1, 7000]);
  assert.equal(preview.spans.length, 2);
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  const path = routingCablePath(accepted.project, '1');
  assert.deepEqual(path.points, preview.points);
  assert.equal(path.lengthMm, preview.lengthMm);
  assert.equal(accepted.project.routingNodes.find(n => n.kind === 'waypoint').position.zRef, 'floor');
  const again = await route(accepted.project);
  assert.deepEqual(again.preview.routes[0].points, path.points);
  assert.equal(again.preview.routes[0].cost[0], 0);
  assert.deepEqual(again.patch.put.routingNodes, []);
  assert.deepEqual(again.patch.put.routingSegments, []);
});

test('первая форма пробивает лишнюю стену, вторая проходит без подтверждений', async () => {
  const project = model.addWall(diagonal(), { schemeId: '1', aMm: { x: 2500, y: 0 }, bMm: { x: 2500, y: 1700 }, thicknessMm: 180 }).project;
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  assert.deepEqual(proposal.requiredConfirmations, []);
  assert.deepEqual(proposal.preview.routes[0].points[1], { x: 1000, y: 5000, z: 0 });
});

test('неизбежный проход соответствует выбранному колену и требует подтверждения', async () => {
  const project = model.addWall(diagonal(), { schemeId: '1', aMm: { x: 2500, y: 0 }, bMm: { x: 2500, y: 10000 }, thicknessMm: 180 }).project;
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  assert.equal(proposal.requiredConfirmations.length, 1);
  const [hole] = proposal.requiredConfirmations;
  assert.equal(hole.geometry.entry.yMm, proposal.preview.routes[0].points[1].y);
  assert.equal(proposal.preview.routes[0].cost[1], 1);
  assert.equal(model.applyRoutingProposal(project, proposal).changed, false);
  proposal.confirmations = [{ constraintId: hole.constraintId, confirmed: true, widthMm: 100, heightMm: 100 }];
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.equal(routingCablePath(accepted.project, '1').lengthMm, 7000);
});

test('если оба колена выходят за разрешённый пол, сохраняется допустимая прямая', async () => {
  const project = diagonal();
  project.outlines[0].points = [{ x: 0, y: 0 }, { x: .15, y: 0 }, { x: .6, y: .6 }, { x: .3, y: .6 }, { x: 0, y: .2 }];
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  assert.equal(proposal.preview.routes[0].lengthMm, 5000);
});

test('поворот не заменяет закреплённый путь и ручную полосу', async () => {
  for (const change of [{ locked: true }, { layout: { rows: [['1']], gapMm: 5 } }]) {
    const project = diagonal();
    Object.assign(project.routingSegments[0], change);
    const proposal = await route(project);
    assert.equal(proposal.status, 'ready');
    assert.equal(proposal.preview.routes[0].lengthMm, 5000);
    assert.deepEqual(proposal.patch.put.routingCables[0].walk, project.routingCables[0].walk);
  }
});

test('первое колено слишком близко к соседней системе, выбирается второе', async () => {
  const base = model.createRoutingLine(diagonal(), { label: 'Сигнал', system: 'signal', source: end('1', 2000, 1080), recipients: [end('1', 3500, 1080)] }).project;
  const project = model.applyRoutingPatch(base, { settings: { ...base.routingSettings, systemDistanceMm: 100 } }).project;
  const proposal = await route(project);
  assert.equal(proposal.status, 'ready');
  assert.deepEqual(proposal.preview.routes[0].points[1], { x: 1000, y: 5000, z: 0 });
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  assert.deepEqual(buildRoutingGeometry(accepted.project).problems, []);
});

test('второй кабель использует готовый поворот в обратном направлении', async () => {
  const project = diagonal();
  const original = project.routingCables[0];
  const duplicate = { ...original, id: '2', label: 'Обратный', from: original.to, to: original.from, walk: [] };
  const updated = model.applyRoutingPatch(project, { put: { routingCables: [duplicate] } });
  assert.deepEqual(updated.problems, []);
  const proposal = await planRouting(buildRoutingInput(updated.project, {}).input);
  assert.equal(proposal.status, 'ready');
  const [first, second] = proposal.preview.routes;
  assert.deepEqual(second.points, [...first.points].reverse());
  assert.equal(second.cost[0], 0);
  assert.equal(proposal.patch.put.routingNodes.length, 1);
  assert.equal(proposal.patch.put.routingSegments.length, 2);
});

test('проверка колен учитывает лимит рёбер графа и не возвращает частичный результат', async () => {
  const project = diagonal(), before = structuredClone(project);
  const proposal = await route(project, { maxEdges: 1 });
  assert.equal(proposal.status, 'resourceLimit');
  assert.equal(proposal.patch, null);
  assert.deepEqual(project, before);
});
