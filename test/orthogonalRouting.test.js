import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingInput, planRouting } from '../src/routing/planner.js';
import { buildRoutingGeometry } from '../src/routing/geometry.js';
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
  const { project: base, schemeId } = fixture();
  let project = model.createRoutingLine(base, { label: 'Силовая', system: 'power', source: end(schemeId, 1000, 1000), recipients: [end(schemeId, 4000, 5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  const proposal = await planRouting(buildRoutingInput(project, { cableIds: ['1'] }).input, {});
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
  const { project: base, schemeId } = fixture();
  let project = model.createRoutingLine(base, { label: 'Линия', system: 'power', source: end(schemeId, 1000, 1000), recipients: [end(schemeId, 4000, 5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }] } }).project;
  const proposal = await planRouting(buildRoutingInput(project, { cableIds: ['1'] }).input, {});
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
  const segments = points => points.slice(1).map((point, index) => [points[index], point]);
  const segmentDistance = ([a, b], [c, d]) => {
    const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
    const dot = (p, q) => p.x * q.x + p.y * q.y;
    const u = sub(b, a), v = sub(d, c), w = sub(a, c);
    const aa = dot(u, u), cc = dot(v, v), bb = dot(u, v), dd = dot(u, w), ee = dot(v, w);
    const den = aa * cc - bb * bb;
    if (den > 1e-9) {
      const s = (bb * ee - cc * dd) / den, t = (aa * ee - bb * dd) / den;
      if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return Math.hypot(w.x + s * u.x - t * v.x, w.y + s * u.y - t * v.y);
    }
    let best = Infinity;
    for (const p of [a, b]) for (const q of [c, d]) best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
    return best;
  };
  let minimum = Infinity;
  for (const left of segments(first.points)) for (const right of segments(second.points)) minimum = Math.min(minimum, segmentDistance(left, right));
  assert.ok(minimum >= 100 - 1e-3, `линии разных систем не накладываются (минимальное расстояние ${minimum.toFixed(3)} мм при требуемых 100 мм)`);
});

test('повороты скругляются дугой паспортного радиуса кабеля', async () => {
  const { project: base, schemeId } = fixture();
  let project = model.createRoutingLine(base, { label: 'Линия', system: 'power', source: end(schemeId, 1000, 1000), recipients: [end(schemeId, 4000, 5000)] }).project;
  project = model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines[0], settings: { mount: { zRef: 'floor', offsetMm: 0 } } }], routingCables: [{ ...project.routingCables[0], layout: { ...project.routingCables[0].layout, bendRadiusMm: 120, bendBasis: 'axis' } }] } }).project;
  const proposal = await planRouting(buildRoutingInput(project, { cableIds: ['1'] }).input, {});
  assert.equal(proposal.status, 'ready');
  const accepted = model.applyRoutingProposal(project, proposal);
  assert.deepEqual(accepted.problems, []);
  const geometry = buildRoutingGeometry(accepted.project);
  const laid = routingLaidCablePath(accepted.project, '1', geometry, { auto: true });
  assert.ok(laid && laid.points.length > proposal.preview.routes[0].points.length,
    `дуги скругления добавляют точки (осевых вершин ${proposal.preview.routes[0].points.length}, точек пути ${laid.points.length})`);
  assert.ok(laid.axisLengthMm - laid.lengthMm > 30,
    `скругление по радиусу 120 мм укорачивает ось на ${(laid.axisLengthMm - laid.lengthMm).toFixed(1)} мм (ожидалось ≈ 2R−πR/2 ≈ 52 мм)`);
});
