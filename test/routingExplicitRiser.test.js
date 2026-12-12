import test from 'node:test';
import assert from 'node:assert/strict';
import { routingLaidCablePath } from '../src/routing/layout.js';

function fixture(reverseRise = false, reverseCeiling = false, descending = false) {
  const row = { rows: [['a', 'b']], gapMm: 5, side: 'left' };
  const project = {
    marks: [{ id: 'mark', objectId: 'box', schemeId: 's' }],
    schemeObjects: [{ id: 'box', schemeId: 's', atMm: { x: 0, y: 0 }, widthMm: 600, depthMm: 150, heightMm: 2000, heightAboveFloorMm: 0, turnDeg: 0 }],
    equipmentUnits: [{ id: 'unit', kind: 'enclosure', location: { markId: 'mark' } }],
    routingNodes: [{ id: 'start', host: { markId: 'mark' } }, { id: 'top' }, { id: 'end' }],
    routingSegments: [{ id: 'rise', fromNodeId: 'start', toNodeId: 'top', layout: structuredClone(row) },
      { id: 'ceiling', fromNodeId: 'top', toNodeId: 'end', layout: structuredClone(row) }],
    routingCables: ['a', 'b'].map(id => ({ id, layout: { diameterMm: 10, bendRadiusMm: 80, bendBasis: 'axis' },
      walk: [{ segmentId: 'rise' }, { segmentId: 'ceiling' }] })),
  };
  const geometry = { floors: [{ schemeId: 's', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }], segments: [
    { id: 'rise', schemeId: 's', toSchemeId: 's', points: [{ x: 0, y: 0, z: descending ? 2700 : 1000 }, { x: 0, y: 0, z: descending ? 1000 : 2700 }] },
    { id: 'ceiling', schemeId: 's', toSchemeId: 's', points: [{ x: 0, y: 0, z: descending ? 1000 : 2700 }, { x: 0, y: -1000, z: descending ? 1000 : 2700 }] },
  ] };
  for (const [index, reverse] of [reverseRise, reverseCeiling].entries()) if (reverse) {
    geometry.segments[index].points.reverse();
    const segment = project.routingSegments[index];
    [segment.fromNodeId, segment.toNodeId] = [segment.toNodeId, segment.fromNodeId];
    segment.layout.side = 'right';
    for (const cable of project.routingCables) cable.walk[index].reverse = true;
  }
  for (let index = 0; index < geometry.segments.length; index++) {
    geometry.segments[index].fromNodeId = project.routingSegments[index].fromNodeId;
    geometry.segments[index].toNodeId = project.routingSegments[index].toNodeId;
  }
  return { project, geometry };
}

test('явные согласованные полосы подъёма не схлопываются в auto-показе; старый расчёт сохранён', () => {
  for (const riseReverse of [false, true]) for (const ceilingReverse of [false, true]) {
    const { project, geometry } = fixture(riseReverse, ceilingReverse);
    const before = structuredClone({ project, geometry });
    for (const [id, x] of [['a', 5], ['b', 20]]) {
      const shown = routingLaidCablePath(project, id, geometry, { auto: true });
      const saved = routingLaidCablePath(project, id, geometry);
      assert.equal(shown.points[0].x, x);
      assert.ok(shown.points.every(point => point.x === x));
      assert.deepEqual(shown.bendProblems, []);
      assert.ok(shown.points.some(point => point.z > 2620 && point.z < 2700));
      assert.equal(saved.points[0].x, 0, 'расчёт по старому сохранённому узлу не переносится');
      assert.equal(shown.axisLengthMm, saved.axisLengthMm);
    }
    assert.deepEqual({ project, geometry }, before);
  }
});

test('первый спуск не получает новую трактовку места подъёма', () => {
  const { project, geometry } = fixture(false, false, true);
  const shown = routingLaidCablePath(project, 'a', geometry, { auto: true });
  const saved = routingLaidCablePath(project, 'a', geometry);
  assert.deepEqual(shown.points, saved.points);
  assert.equal(shown.points[0].x, 0);
});

for (const [name, change] of [
  ['подъём вне подтверждённого корпуса', ({ project }) => { project.equipmentUnits = []; }],
  ['переход между этажами', ({ geometry }) => { geometry.segments[0].toSchemeId = 'other'; }],
  ['подъём с обратным ходом по высоте', ({ geometry }) => {
    geometry.segments[0].points.splice(1, 0, { x: 0, y: 0, z: 1800 }, { x: 0, y: 0, z: 1600 });
  }],
]) test(name + ' не переносится по правилам выхода из щита', () => {
  const value = fixture();
  change(value);
  const shown = routingLaidCablePath(value.project, 'a', value.geometry, { auto: true });
  const saved = routingLaidCablePath(value.project, 'a', value.geometry);
  assert.equal(shown.points[0].x, 0);
  assert.deepEqual(shown.points, saved.points);
});

test('несовпадающие явно заданные полосы не выравниваются скрытно', () => {
  const { project, geometry } = fixture();
  project.routingSegments[1].layout.rows[0].reverse();
  const before = structuredClone({ project, geometry });
  const shown = routingLaidCablePath(project, 'a', geometry, { auto: true });
  assert.equal(shown.points[0].x, 5);
  assert.equal(shown.points.at(-1).x, 20);
  assert.ok(shown.bendProblems.some(problem => problem.reason === 'spatialBend'));
  assert.deepEqual({ project, geometry }, before);
});
