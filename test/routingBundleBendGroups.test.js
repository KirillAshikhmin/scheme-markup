import test from 'node:test';
import assert from 'node:assert/strict';
import { routingConcentricBendGroups } from '../src/routing/bundleBendGroups.js';

const a = { x: 0, y: 0, z: 2770 }, b = { x: 1000, y: 0, z: 2770 }, c = { x: 1000, y: 1000, z: 2770 };
const path = (cableId, incoming, outgoing, radius = 60) => ({ cableId, schemeId: '1', toSchemeId: '1',
  edges: [[a, b, incoming, radius], [b, c, outgoing, radius]] });

test('физически общий поворот объединяет разные смещения и обратный обход', () => {
  const first = path('A', 64.3, 5, 46);
  const second = path('B', 74.5, 15.2, 80);
  const reversed = { cableId: 'C', schemeId: '1', toSchemeId: '1', edges: [[c, b, -25.4, 95], [b, a, -84.7, 95]] };
  const input = [first, second, reversed], before = structuredClone(input);
  const result = routingConcentricBendGroups(input, { visualMinimumMm: 60 });
  assert.equal(result.complete, true);
  assert.deepEqual(input, before);
  assert.equal(result.groups.length, 1);
  assert.deepEqual(result.groups[0].members.map(m => m.cableId).sort(), ['A', 'B', 'C']);
  assert.equal(result.groups[0].members.find(m => m.cableId === 'A').turn, 'left');
  assert.equal(result.groups[0].members.find(m => m.cableId === 'C').turn, 'right');
  const centers = result.groups[0].members.map(m => ({ x: m.pointMm.x - m.radiusMm, y: m.pointMm.y + m.radiusMm }));
  assert.ok(centers.every(v => Math.hypot(v.x - centers[0].x, v.y - centers[0].y) < 1e-6));
  assert.ok(result.groups[0].members.find(m => m.cableId === 'C').radiusMm >= 95);
});

test('разные оси, высоты и несогласованная смена мест не считаются общим поворотом', () => {
  const otherFloor = { ...path('B', 15, 15), schemeId: '2', toSchemeId: '2' };
  const shifted = { ...path('C', 25, 25), edges: [[a, { ...b, x: 1001 }, 25, 60], [{ ...b, x: 1001 }, { ...c, x: 1001 }, 25, 60]] };
  const laneChange = path('D', 35, 40);
  const result = routingConcentricBendGroups([path('A', 5, 5), otherFloor, shifted, laneChange]);
  assert.equal(result.complete, true);
  assert.deepEqual(result.groups, []);
});

test('если соседние прямые коротки, группа не выдаётся как рассчитанная', () => {
  const start = { x: 900, y: 0, z: 2770 }, end = { x: 1000, y: 100, z: 2770 };
  const rows = ['A', 'B'].map((id, i) => ({ cableId: id, schemeId: '1', toSchemeId: '1', edges: [[start, b, i * 10, 95], [b, end, i * 10, 95]] }));
  const result = routingConcentricBendGroups(rows);
  assert.equal(result.complete, true);
  assert.deepEqual(result.groups, []);
  assert.ok(result.skipped.some(x => x.reason === 'insufficientSpace'));
});

test('участок между этажами и отсутствующий конечный этаж не принимаются за плоский коридор', () => {
  const transition = { ...path('B', 15, 15), toSchemeId: '2' };
  const result = routingConcentricBendGroups([path('A', 5, 5), transition]);
  assert.equal(result.complete, true);
  assert.deepEqual(result.groups, []);
  assert.ok(result.skipped.some(x => x.reason === 'floorTransition'));
  const unknown = path('C', 25, 25);
  delete unknown.toSchemeId;
  assert.equal(routingConcentricBendGroups([unknown]).complete, false);
  assert.equal(routingConcentricBendGroups([{ ...path('D', 25, 25), edges: [] }]).complete, false);
});

test('переполнение координат и повтор одной трассы не дают ложный готовый план', () => {
  const extreme = path('A', 5, 5);
  extreme.edges[0] = [{ ...a, x: 1e308 }, b, 5, 60];
  assert.equal(routingConcentricBendGroups([extreme]).complete, false);
  const duplicate = routingConcentricBendGroups([path('A', 5, 5), path('A', 15, 15)]);
  assert.equal(duplicate.complete, true);
  assert.deepEqual(duplicate.groups, []);
  assert.ok(duplicate.skipped.some(x => x.reason === 'ambiguous'));
});

test('путь с межэтажной частью внутри piece не группируется в плоский поворот, плоские части группируются', () => {
  const a2 = { x: 0, y: 0, z: 1000 }, b2 = { x: 1000, y: 0, z: 1000 }, c2 = { x: 1000, y: 1000, z: 1000 };
  const planar = { schemeId: '1', toSchemeId: '1', segmentIds: ['p'], edges: [[a2, b2, 64.3, 46], [b2, c2, 5, 46]] };
  const riser = { schemeId: '1', toSchemeId: '1', segmentIds: ['r'], edges: [[{ x: 200, y: 0, z: 1000 }, { x: 200, y: 0, z: 2770 }]] };
  const pathWithRiser = { cableId: 'R', schemeId: '1', toSchemeId: '1', pieces: [planar, riser], edges: [] };
  const segmentsById = new Map([
    ['p', { id: 'p', schemeId: '1', toSchemeId: '1', points: [a2, b2, c2].map(p => ({ ...p })) }],
    ['r', { id: 'r', schemeId: '1', toSchemeId: '1', points: [{ x: 200, y: 0, z: 1000 }, { x: 200, y: 0, z: 2770 }] }]
  ]);
  const result = routingConcentricBendGroups([pathWithRiser], { visualMinimumMm: 60, segmentsById });
  assert.equal(result.complete, true);
  assert.ok(result.skipped.some(x => x.reason === 'riserPiece' && x.cableId === 'R'), 'межэтажная часть исключена, а не молча сгруппирована');
  assert.deepEqual(result.groups, [], 'часть с вертикальным переходом не даёт ложного плоского поворота');
  const onlyPlanar = { cableId: 'A', schemeId: '1', toSchemeId: '1', pieces: [planar], edges: [] };
  const grouped = routingConcentricBendGroups([onlyPlanar], { visualMinimumMm: 60, segmentsById });
  assert.equal(grouped.complete, true);
});
