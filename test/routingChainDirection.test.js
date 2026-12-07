import test from 'node:test';
import assert from 'node:assert/strict';
import { routingChainPlacements, routingAutoLayout } from '../src/routing/layout.js';

function fixture({ side = 'left', seedReverse = false, saved = true, own = false } = {}) {
  const point = y => ({ x: 4250, y, z: 2770 });
  const forward = { id: 'a', schemeId: '1', toSchemeId: '1', fromNodeId: '1', toNodeId: '2', points: [point(264), point(-320)] };
  const backward = { id: 'b', schemeId: '1', toSchemeId: '1', fromNodeId: '3', toNodeId: '2', points: [point(-600), point(-320)] };
  const bridge = { id: 'c', schemeId: '1', toSchemeId: '1', fromNodeId: '2', toNodeId: '4', points: [point(-320), point(-640)] };
  const segments = seedReverse ? [backward, forward, bridge] : [forward, backward, bridge];
  const layout = { side, rows: [['1', '2']], gapMm: 5 };
  const project = {
    routingSegments: segments.map(({ points, ...s }) => ({ ...s, ...(s.id === 'a' && saved || s.id === 'b' && own ? { layout: structuredClone(layout) } : {}) })),
    routingCables: ['1', '2'].map(id => ({ id, layout: { diameterMm: 10 }, walk: [{ segmentId: 'a' }, { segmentId: 'c' }, { segmentId: 'b', reverse: true }] })),
  };
  return { project, geometry: { segments } };
}

for (const side of ['left', 'right']) for (const seedReverse of [false, true]) test(`антипараллельная ось: ${side}, обратный seed ${seedReverse}`, () => {
  const { project, geometry } = fixture({ side, seedReverse });
  const before = structuredClone(project);
  const placements = routingChainPlacements(project, geometry);
  const a = placements.get('a'), b = placements.get('b');
  assert.notEqual(a.side, b.side);
  assert.deepEqual(a.offsets, b.offsets);
  // x = axis.x - dir.y * signedOffset: физическое место одно и то же.
  const offsetA = a.offsets.get('1').offsetMm * (a.side === 'left' ? 1 : -1);
  const offsetB = b.offsets.get('1').offsetMm * (b.side === 'left' ? 1 : -1);
  assert.equal(4250 + offsetA, 4250 - offsetB);
  assert.deepEqual(project, before, 'сохранённые данные не переписываются');
});

test('без сохранённой раскладки нормаль определяется представителем, не seed', () => {
  const { project, geometry } = fixture({ saved: false, seedReverse: true });
  // Больший пучок на прямой оси делает её представителем.
  project.routingCables.push({ id: '3', layout: { diameterMm: 10 }, walk: [{ segmentId: 'a' }] });
  const p = routingChainPlacements(project, geometry);
  assert.equal(p.get('a').side, 'left');
  assert.equal(p.get('b').side, 'right');
});

test('собственная явная раскладка обратного участка остаётся главнее цепочки', () => {
  const { project, geometry } = fixture({ own: true });
  const result = routingAutoLayout(project, 'b', geometry);
  assert.equal(result.side, 'left');
  assert.equal(result.configured, true);
  assert.deepEqual(result.rows, [['1', '2']]);
});
