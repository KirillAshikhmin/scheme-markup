import test from 'node:test';
import assert from 'node:assert/strict';
import { routingSegmentLayout, routingCableLayoutInfo, routingBendArcLength, routingSegmentLayoutValid } from '../src/routing/layout.js';

const cable = (id, diameter = 10, extra = {}) => ({
  id, walk: [{ segmentId: '1' }],
  ...(diameter == null ? {} : { profileSnapshot: { data: { diameterMm: diameter }, source: { document: 'Паспорт кабеля', status: 'verified' } } }),
  ...extra,
});
const project = (layout, cables) => ({ routingSegments: [{ id: '1', layout }], routingCables: cables });

test('раскладка: три кабеля Ø10 и два просвета по 5 дают 40 мм; при 35 мм нехватка 5', () => {
  const layout = routingSegmentLayout(project({ widthMm: 35, gapMm: 5, rows: [['1', '2', '3']] }, [cable('1'), cable('2'), cable('3')]), '1');
  assert.equal(layout.usedWidth, 40);
  assert.equal(layout.availableWidth, 35);
  assert.equal(layout.deficitMm, 5);
  assert.ok(layout.problems.some(problem => problem.code === 'layoutWidthExceeded' && problem.deficitMm === 5));
  assert.deepEqual([...layout.offsets.values()].map(row => row.offsetMm), [5, 20, 35]);
});

test('раскладка: без паспортного диаметра кабель не выдумывается', () => {
  const layout = routingSegmentLayout(project({ widthMm: 100, gapMm: 5 }, [cable('1'), cable('2', null)]), '1');
  assert.equal(layout.usedWidth, 10, 'известен только один диаметр');
  assert.deepEqual(layout.unknown, ['2']);
  assert.ok(layout.problems.some(problem => problem.code === 'layoutDiameterMissing'));
});

test('раскладка: кабель вне рядов явно неразмещён, а не потерян', () => {
  const layout = routingSegmentLayout(project({ widthMm: 100, gapMm: 5, rows: [['1']] }, [cable('1'), cable('2')]), '1');
  assert.deepEqual(layout.rows, [['1']]);
  assert.deepEqual(layout.unplaced.map(row => row.cableId), ['2']);
  assert.ok(layout.problems.some(problem => problem.code === 'layoutCablesUnplaced'));
});

test('раскладка: проектный диаметр называется проектным, паспорт — паспортным', () => {
  const passport = routingCableLayoutInfo(cable('1', 12));
  assert.deepEqual([passport.diameterMm, passport.diameterSource], [12, 'passport']);
  const own = routingCableLayoutInfo(cable('1', 12, { layout: { diameterMm: 14, source: 'Замер' } }));
  assert.deepEqual([own.diameterMm, own.diameterSource, own.diameterDocument], [14, 'project', 'Замер']);
});

test('поворот: длина дуги по оси равна πR/2 для четверти окружности', () => {
  assert.ok(Math.abs(routingBendArcLength(50, 90) - Math.PI * 50 / 2) < 1e-9);
  assert.equal(routingBendArcLength(null, 90), null);
});

test('раскладка: форма проверяет ширину, зазор, сторону и ряды', () => {
  assert.equal(routingSegmentLayoutValid({ widthMm: 100, gapMm: 5, side: 'left', rows: [['1']] }), true);
  assert.equal(routingSegmentLayoutValid({ widthMm: -1 }), false);
  assert.equal(routingSegmentLayoutValid({ side: 'up' }), false);
  assert.equal(routingSegmentLayoutValid({ rows: [['1'], '2'] }), false);
});
