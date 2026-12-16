import test from 'node:test';
import assert from 'node:assert/strict';
import { routingSharedBendRadii } from '../src/routing/bundleBends.js';
import { routingOffsetPolyline } from '../src/routing/layout.js';

const rows = [46, 80, 46, 95].map((minimumMm, i) => ({
  cableId: String(i), minimumMm, beforeMm: 1000, afterMm: 1000,
}));

test('общий радиус равен наибольшему минимуму без запаса на внешних полосах', () => {
  const before = structuredClone(rows);
  const result = routingSharedBendRadii(rows);
  assert.equal(result.complete, true);
  assert.deepEqual(result.radii.map(r => r.radiusMm), [95, 95, 95, 95]);
  assert.deepEqual(rows, before);
  assert.equal(routingSharedBendRadii([rows[0]]).radii[0].radiusMm, 46, 'без декоративного порога 60 мм');
});

test('короткий участок не выдаёт неодинаковые радиусы за согласованные', () => {
  const result = routingSharedBendRadii(rows.map((r, i) => i === 0 ? { ...r, beforeMm: 94 } : r));
  assert.equal(result.complete, false);
  assert.equal(result.reason, 'insufficientSpace');
  assert.ok(result.radii.every(r => r.radiusMm === 95));
});

test('неизвестные габариты и повтор идентификатора не подменяются догадкой', () => {
  assert.equal(routingSharedBendRadii(null).complete, false);
  assert.equal(routingSharedBendRadii([{ ...rows[0], afterMm: null }]).complete, false);
  assert.equal(routingSharedBendRadii([rows[0], rows[0]]).complete, false);
  assert.equal(routingSharedBendRadii([{ ...rows[0], minimumMm: Infinity }]).complete, false);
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
  const radius = routingSharedBendRadii(rows).radii[1].radiusMm;
  const forward = routingOffsetPolyline([[a, b, 15.2, 80], [b, c, 15.2, 80]], { desiredRadiusAt: () => radius });
  const reverse = routingOffsetPolyline([[c, b, -15.2, 80], [b, a, -15.2, 80]], { desiredRadiusAt: () => radius }).reverse();
  assert.equal(reverse.length, forward.length);
  for (let i = 0; i < forward.length; i++) assert.ok(Math.hypot(forward[i].x - reverse[i].x, forward[i].y - reverse[i].y) < 1e-6);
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
