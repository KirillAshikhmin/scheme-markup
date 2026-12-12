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

test('удалённый независимый угол с тем же диагональным ключом не раздувает радиусы пучка', () => {
  const remote = path('remote', 5, 5);
  remote.edges = remote.edges.map(edge => [
    ...edge.slice(0, 2).map(p => ({ ...p, x: p.x + 4000, y: p.y - 4000 })), ...edge.slice(2),
  ]);
  for (const input of [[path('A', 5, 5), path('B', 15, 15), remote],
    [remote, path('B', 15, 15), path('A', 5, 5)]]) {
    const result = routingConcentricBendGroups(input);
    assert.equal(result.groups.length, 1);
    assert.deepEqual(result.groups[0].members.map(m => m.cableId).sort(), ['A', 'B']);
    assert.equal(result.skipped.length, 0);
    assert.ok(result.groups[0].members.every(m => m.radiusMm <= 70));
  }
});

test('разновысотные плоские полосы одного коридора сохраняют высоты и общий центр в плане', () => {
  const low = path('low', 5, 5, 80), high = path('high', 15, 15, 95);
  high.edges = high.edges.map(edge => [...edge.slice(0, 2).map(p => ({ ...p, z: 2520 })), ...edge.slice(2)]);
  const input = [low, high], before = structuredClone(input);
  const result = routingConcentricBendGroups(input, { visualMinimumMm: 60 });
  assert.equal(result.complete, true);
  assert.deepEqual(input, before);
  assert.equal(result.groups.length, 1);
  const members = result.groups[0].members;
  assert.deepEqual(members.map(m => m.pointMm.z), [2770, 2520]);
  const centers = members.map(m => ({ x: m.pointMm.x - m.radiusMm, y: m.pointMm.y + m.radiusMm }));
  assert.ok(Math.hypot(centers[0].x - centers[1].x, centers[0].y - centers[1].y) < 1e-6);
  assert.ok(members[0].radiusMm >= 80 && members[1].radiusMm >= 95);
});

test('разные оси, этажи и несогласованная смена мест не считаются общим поворотом', () => {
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


test('группировка использует склеенную прямую, а не последние 10 мм сырого ребра', () => {
  const split = { x: 990, y: 0, z: 2770 };
  const rows = [path('A', 5, 5, 80), path('B', 15, 15, 95)].map(row => ({ ...row,
    edges: [[a, split, row.edges[0][2], row.edges[0][3]], [split, b, row.edges[0][2], row.edges[0][3]], row.edges[1]] }));
  const plan = routingConcentricBendGroups(rows, { visualMinimumMm: 60 });
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.skipped.length, 0);
  const members = plan.groups[0].members;
  assert.deepEqual(members.map(m => m.radiusMm), [105, 95]);
  assert.ok(members.every(m => m.bendIndex === 1));
});

test('после удаления короткой промежуточной полосы группируется фактический угол', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const rows = [5.45, 15.65].map((offset, i) => ({ cableId: String(i), schemeId: '1', toSchemeId: '1',
    edges: [[p(0, 0), p(100, 0), offset, 20], [p(100, 0), p(102, 0), 0, 20],
      [p(102, 0), p(102, 300), offset, 20]] }));
  const plan = routingConcentricBendGroups(rows, { visualMinimumMm: 60 });
  assert.equal(plan.groups.length, 1);
  const members = plan.groups[0].members;
  for (const [i, member] of members.entries()) {
    assert.ok(Math.abs(member.pointMm.x - (102 - rows[i].edges[0][2])) < 1e-6);
    assert.ok(Math.abs(member.pointMm.y - rows[i].edges[0][2]) < 1e-6);
  }
});

test('одиночная дуга не резервирует половину прямой для несуществующего соседа', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const rows = [5, 15].map((offset, i) => ({ cableId: String(i), schemeId: '1', toSchemeId: '1',
    edges: [[p(0, 0), p(150, 0), offset, 80], [p(150, 0), p(150, 150), offset, 80]] }));
  const plan = routingConcentricBendGroups(rows, { visualMinimumMm: 60 });
  assert.equal(plan.groups.length, 1);
  assert.deepEqual(plan.groups[0].members.map(m => m.radiusMm), [90, 80]);
});

test('минимальный радиус соседнего угла учитывается до применения группы', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const rows = [0, 60.85].map((offset, i) => ({ cableId: String(i), schemeId: '1', toSchemeId: '1',
    edges: [[p(0, 0), p(1000, 0), offset, 81], [p(1000, 0), p(1000, -220), offset, 81],
      [p(1000, -220), p(1500, -220), offset, 81]] }));
  const plan = routingConcentricBendGroups(rows, { visualMinimumMm: 60 });
  assert.equal(plan.groups.length, 0);
  const failed = plan.skipped.find(item => item.reason === 'insufficientSpace' && item.members.some(m => m.deficitMm > 0));
  assert.ok(failed);
  assert.ok(failed.members.some(m => Math.abs(m.deficitMm - 2.85) < 1e-6));
});
