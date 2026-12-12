import test from 'node:test';
import assert from 'node:assert/strict';
import { routingConcentricBendRadii } from '../src/routing/bundleBends.js';
import { routingOffsetPolyline } from '../src/routing/layout.js';
import { assessRoutingCorridors } from './helpers/corridorAssessment.js';

const rows = [
  { cableId: 'A', offsetMm: 5, minimumMm: 46, beforeMm: 1000, afterMm: 1000 },
  { cableId: 'B', offsetMm: 15.2, minimumMm: 80, beforeMm: 1000, afterMm: 1000 },
  { cableId: 'C', offsetMm: 25.4, minimumMm: 46, beforeMm: 1000, afterMm: 1000 },
  { cableId: 'D', offsetMm: 35.6, minimumMm: 95, beforeMm: 1000, afterMm: 1000 },
];

for (const turn of ['left', 'right']) test('общий центр поворота: ' + turn, () => {
  const before = structuredClone(rows);
  const result = routingConcentricBendRadii(rows, { turn, visualMinimumMm: 60 });
  assert.equal(result.complete, true);
  assert.deepEqual(rows, before, 'проектные минимальные радиусы не переписываются');
  const sign = turn === 'left' ? 1 : -1;
  const common = result.radii.map((r, i) => r.radiusMm + sign * rows[i].offsetMm);
  assert.ok(common.every(x => Math.abs(x - common[0]) < 1e-8));
  assert.ok(result.radii.every((r, i) => r.radiusMm >= Math.max(60, rows[i].minimumMm)));
  const a = { x: 0, y: 0, z: 1000 }, b = { x: 1000, y: 0, z: 1000 }, c = { x: 1000, y: sign * 1000, z: 1000 };
  const paths = rows.map((row, i) => ({ id: row.cableId, diameterMm: 10, pieces: [{ schemeId: '1', toSchemeId: '1',
    points: routingOffsetPolyline([[a, b, row.offsetMm, result.radii[i].radiusMm], [b, c, row.offsetMm, result.radii[i].radiusMm]]) }] }));
  const physical = assessRoutingCorridors(paths, { separation: () => ({ distanceMm: 0 }) });
  assert.equal(physical.complete, true);
  assert.deepEqual(physical.problems, [], '0,2 мм в фикстуре только компенсируют аппроксимацию дуг');
});

test('короткий прямой участок не позволяет выдать уменьшенный радиус за согласованный', () => {
  const short = rows.map((r, i) => i === 0 ? { ...r, beforeMm: 20 } : r);
  const result = routingConcentricBendRadii(short, { turn: 'left', visualMinimumMm: 60 });
  assert.equal(result.complete, false);
  assert.equal(result.reason, 'insufficientSpace');
});

test('неизвестные габариты, поворот и повтор идентификатора не подменяются догадкой', () => {
  assert.equal(routingConcentricBendRadii(rows, null).complete, false);
  assert.equal(routingConcentricBendRadii(rows, { turn: 'unknown' }).complete, false);
  assert.equal(routingConcentricBendRadii([{ ...rows[0], afterMm: null }], { turn: 'left' }).complete, false);
  assert.equal(routingConcentricBendRadii([rows[0], rows[0]], { turn: 'left' }).complete, false);
  assert.equal(routingConcentricBendRadii([{ ...rows[0], offsetMm: 1e308, minimumMm: 1e308 }], { turn: 'left' }).complete, false);
});

test('касание совместимых кабелей не превращается в обязательный зазор', () => {
  const touching = [rows[0], { ...rows[1], offsetMm: rows[0].offsetMm + 10 }];
  const result = routingConcentricBendRadii(touching, { turn: 'left' });
  assert.equal(result.complete, true);
  assert.equal(result.radii[0].radiusMm - result.radii[1].radiusMm, 10);
});

test('согласованный желаемый радиус применяется без изменения паспортного минимума', () => {
  const a = { x: 0, y: 0, z: 1000 }, b = { x: 1000, y: 0, z: 1000 }, c = { x: 1000, y: 1000, z: 1000 };
  const radii = routingConcentricBendRadii(rows, { turn: 'left', visualMinimumMm: 60 }).radii;
  const paths = rows.map((row, i) => ({ id: row.cableId, diameterMm: 10, pieces: [{ schemeId: '1', toSchemeId: '1',
    points: routingOffsetPolyline([[a, b, row.offsetMm, row.minimumMm], [b, c, row.offsetMm, row.minimumMm]],
      { desiredRadiusAt: () => radii[i].radiusMm }) }] }));
  const physical = assessRoutingCorridors(paths, { separation: () => ({ distanceMm: 0 }) });
  assert.equal(physical.complete, true);
  assert.deepEqual(physical.problems, []);
});

test('уменьшение желаемого радиуса до доступной длины не создаёт ложное паспортное предупреждение', () => {
  const a = { x: 0, y: 0, z: 1000 }, b = { x: 100, y: 0, z: 1000 }, c = { x: 100, y: 100, z: 1000 };
  const problems = [];
  routingOffsetPolyline([[a, b, 0, 40], [b, c, 0, 40]], { desiredRadiusAt: () => 200, onBendProblem: problem => problems.push(problem) });
  assert.deepEqual(problems, []);
});

test('предложение не может уменьшить минимальный радиус, а некорректное игнорируется', () => {
  const a = { x: 0, y: 0, z: 1000 }, b = { x: 1000, y: 0, z: 1000 }, c = { x: 1000, y: 1000, z: 1000 };
  const edges = [[a, b, 0, 80], [b, c, 0, 80]];
  const expected = routingOffsetPolyline(edges);
  assert.deepEqual(routingOffsetPolyline(edges, { desiredRadiusAt: () => 20 }), expected);
  assert.deepEqual(routingOffsetPolyline(edges, { desiredRadiusAt: () => NaN }), expected);
  assert.deepEqual(routingOffsetPolyline(edges, { desiredRadiusAt: () => -100 }), expected);
  assert.ok(expected.some(p => Math.abs(p.x - 920) < 1e-6 && Math.abs(p.y) < 1e-6));
});

test('согласованная дуга совпадает при обратном обходе правого поворота', () => {
  const a = { x: 0, y: 0, z: 1000 }, b = { x: 1000, y: 0, z: 1000 }, c = { x: 1000, y: -1000, z: 1000 };
  const radius = routingConcentricBendRadii(rows, { turn: 'right', visualMinimumMm: 60 }).radii[1].radiusMm;
  const forward = routingOffsetPolyline([[a, b, 15.2, 80], [b, c, 15.2, 80]], { desiredRadiusAt: () => radius });
  const reverse = routingOffsetPolyline([[c, b, -15.2, 80], [b, a, -15.2, 80]], { desiredRadiusAt: () => radius }).reverse();
  assert.equal(reverse.length, forward.length);
  for (let i = 0; i < forward.length; i++) assert.ok(Math.hypot(forward[i].x - reverse[i].x, forward[i].y - reverse[i].y) < 1e-6);
});


test('общий перенос координаты отсчёта не меняет минимальные концентрические радиусы', () => {
  const original = routingConcentricBendRadii(rows, { turn: 'left', visualMinimumMm: 60 });
  const shifted = routingConcentricBendRadii(rows.map(row => ({ ...row, offsetMm: row.offsetMm + 1e9 })),
    { turn: 'left', visualMinimumMm: 60 });
  assert.equal(shifted.complete, true);
  for (const [i, radius] of shifted.radii.entries()) assert.ok(Math.abs(radius.radiusMm - original.radii[i].radiusMm) < 1e-6);
});

test('согласованный радиус приоритетнее декоративной дуги соседнего угла', () => {
  const p = (x, y) => ({ x, y, z: 1000 });
  const bends = [];
  routingOffsetPolyline([[p(0, 0), p(1000, 0), 0, 10], [p(1000, 0), p(1000, 150), 0, 10],
    [p(1000, 150), p(2000, 150), 0, 10]], {
    desiredRadiusAt: bend => bend.index === 1 ? 100 : undefined,
    onBend: bend => bends.push(bend),
  });
  assert.equal(bends.length, 2);
  assert.ok(Math.abs(bends[0].radiusMm - 100) < 1e-6);
  assert.ok(Math.abs(bends[1].radiusMm - 50) < 1e-6);
});
