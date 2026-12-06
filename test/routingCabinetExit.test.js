import test from 'node:test';
import assert from 'node:assert/strict';
import { routingAutoLayout } from '../src/routing/layout.js';

test('коридор: участки без раскладки продолжают порядок соседнего сохранённого', () => {
  const project = {
    routingSegments: [
      { id: '1', fromNodeId: 'a', toNodeId: 'b', layout: { rows: [['1', '2']], gapMm: 5, side: 'left' } },
      { id: '2', fromNodeId: 'b', toNodeId: 'c' },
      { id: '3', fromNodeId: 'b', toNodeId: 'd' },
    ],
    routingCables: [
      { id: '1', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
      { id: '2', walk: [{ segmentId: '1' }, { segmentId: '3' }], profileSnapshot: { data: { diameterMm: 6 } } },
    ],
  };
  const geometry = { segments: [
    { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }] },
    { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 100, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }] },
    { id: '3', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'd', points: [{ x: 100, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }] },
  ] };
  const saved = routingAutoLayout(project, '1', geometry);
  const second = routingAutoLayout(project, '2', geometry);
  assert.equal(second.offsets.get('1').offsetMm, saved.offsets.get('1').offsetMm, 'место кабеля 1 продолжается за стыком');
  assert.equal(second.side, 'left');
  const third = routingAutoLayout(project, '3', geometry);
  assert.equal(third.offsets.get('2').offsetMm, saved.offsets.get('2').offsetMm, 'место кабеля 2 продолжается на нахлёстном участке');
  assert.notEqual(third.offsets.get('2').offsetMm, third.offsets.get('2').diameterMm / 2, 'кабель не начинает счёт заново с оси');
});
