import test from 'node:test';
import assert from 'node:assert/strict';
import { routingSegmentLayout, routingCableLayoutInfo, routingBendArcLength, routingSegmentLayoutValid, routingLayoutProblems } from '../src/routing/layout.js';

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

test('заданные свободные места сохраняют положение кабелей и входят в габарит полосы', () => {
  const saved = { widthMm: 55, gapMm: 5, rows: [['1', '2', '3']], extraBeforeMm: { '1': 10, '3': 15 },
    fastening: { widthMm: 60 } };
  const input = project(saved, [cable('1'), cable('2'), cable('3')]);
  const before = structuredClone(input);
  const result = routingSegmentLayout(input, '1');
  assert.deepEqual([...result.offsets.values()].map(place => place.offsetMm), [15, 30, 60]);
  assert.equal(result.usedWidth, 65);
  assert.equal(result.deficitMm, 10);
  assert.equal(result.fasteningDeficitMm, 5);
  assert.deepEqual(input, before, 'чтение раскладки не переписывает данные');
});

test('дополнительные промежутки допускают только неотрицательные конечные значения', () => {
  assert.ok(routingSegmentLayoutValid({ extraBeforeMm: { '1': 0, '2': 4.5 } }));
  assert.ok(!routingSegmentLayoutValid({ extraBeforeMm: { '1': -1 } }));
  assert.ok(!routingSegmentLayoutValid({ extraBeforeMm: { '1': '4' } }));
  assert.ok(!routingSegmentLayoutValid({ extraBeforeMm: [] }));
});

test('оставшееся место неизвестного кабеля не теряется и требует проверки', () => {
  const saved = { rows: [['1']], extraBeforeMm: { '1': 10, 'orphan:901': 30 } };
  const input = project(saved, [cable('1')]);
  const layout = routingSegmentLayout(input, '1');
  assert.equal(layout.usedWidth, 20);
  assert.ok(layout.problems.some(problem => problem.code === 'layoutExtraUnresolved'));
  assert.equal(input.routingSegments[0].layout.extraBeforeMm['orphan:901'], 30);
});

test('раскладка: без паспортного диаметра кабель занимает место по догадке, но замечание остаётся', () => {
  const layout = routingSegmentLayout(project({ widthMm: 100, gapMm: 5 }, [cable('1'), cable('2', null)]), '1');
  assert.equal(layout.usedWidth, 23, 'кабель без диаметра не схлопывается на ось: 10 + 5 + 8');
  assert.deepEqual(layout.unknown, ['2']);
  assert.equal(layout.offsets.get('2').guessed, true, 'догадка названа, а не выдана за паспорт');
  assert.ok(layout.problems.some(problem => problem.code === 'layoutDiameterMissing'));
});

test('раскладка: кабель вне рядов явно неразмещён, а не потерян', () => {
  const layout = routingSegmentLayout(project({ widthMm: 100, gapMm: 5, rows: [['1']] }, [cable('1'), cable('2')]), '1');
  assert.deepEqual(layout.rows, [['1']]);
  assert.deepEqual(layout.unplaced.map(row => row.cableId), ['2']);
  assert.ok(layout.problems.some(problem => problem.code === 'layoutCablesUnplaced'));
});

test('крепёж: полоса шире монтажного габарита изделия — нехватка по изделию', () => {
  const layout = routingSegmentLayout(project({ widthMm: 100, gapMm: 5, fastening: { label: 'Скоба 30', widthMm: 30 } }, [cable('1'), cable('2'), cable('3')]), '1');
  assert.equal(layout.usedWidth, 40);
  assert.equal(layout.fasteningWidth, 30);
  assert.equal(layout.fasteningDeficitMm, 10);
  assert.ok(layout.problems.some(problem => problem.code === 'fasteningWidthExceeded' && problem.deficitMm === 10));
  assert.ok(!layout.problems.some(problem => problem.code === 'layoutWidthExceeded'), 'ширина участка 100 мм достаточна');
});

test('крепёж: полоса в габарите изделия и без габарита не даёт замечания', () => {
  const fits = routingSegmentLayout(project({ widthMm: 100, gapMm: 5, fastening: { label: 'Скоба 50', widthMm: 50, loadKg: 5, spacingMm: 600 } }, [cable('1'), cable('2'), cable('3')]), '1');
  assert.equal(fits.fasteningDeficitMm, 0);
  assert.ok(!fits.problems.some(problem => problem.code === 'fasteningWidthExceeded'));
  assert.equal(fits.fastening.loadKg, 5, 'нагрузка и шаг сохраняются для ведомости');
  const noGauge = routingSegmentLayout(project({ widthMm: 100, gapMm: 5, fastening: { label: 'Лента' } }, [cable('1'), cable('2')]), '1');
  assert.equal(noGauge.fasteningWidth, null);
  assert.ok(!noGauge.problems.some(problem => problem.code === 'fasteningWidthExceeded'));
});

test('крепёж: валидатор получает замечание с участком и без кабелей', () => {
  const problems = routingLayoutProblems(project({ widthMm: 100, gapMm: 5, fastening: { label: 'Скоба 30', widthMm: 30 } }, [cable('1'), cable('2'), cable('3')]));
  const fastening = problems.find(problem => problem.code === 'fasteningWidthExceeded');
  assert.ok(fastening);
  assert.deepEqual(fastening.refs, [{ collection: 'routingSegments', id: '1' }]);
  assert.equal(fastening.deficitMm, 10);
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

import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';
import * as presentation from '../src/routing/presentation.js';
import { routingLaidCablePath, routingLayoutOrderProposal, routingAutoLayout, routingAutoLayoutMap, routingLaidCablePaths, routingOffsetPolyline, routingPreviewCabinetExits, routingPreviewRiserProblems } from '../src/routing/layout.js';
import * as layoutPreview from '../src/routing/layout.js';
import { routingEditPatch } from '../src/routing/editing.js';
import { buildCalculationInput } from '../src/routing/calculations.js';

test('раскладка сохраняет плавный переход высоты на прямом участке', () => {
  const points = [
    { x: 0, y: 0, z: 1000 }, { x: 20, y: 0, z: 1001 },
    { x: 40, y: 0, z: 1004 }, { x: 60, y: 0, z: 1010 },
    { x: 80, y: 0, z: 1016 }, { x: 100, y: 0, z: 1019 },
    { x: 120, y: 0, z: 1020 },
  ];
  const edges = points.slice(1).map((point, index) => [points[index], point, 0, 0]);
  const result = routingOffsetPolyline(edges);
  for (const point of points) {
    const covers = result.slice(1).some((end, index) => {
      const start = result[index];
      if (point.x < start.x || point.x > end.x || end.x === start.x) return false;
      const height = start.z + (end.z - start.z) * (point.x - start.x) / (end.x - start.x);
      return Math.abs(point.z - height) < 1e-8;
    });
    assert.ok(covers, 'раскладка не должна выпрямлять переход высоты: ' + JSON.stringify(point));
  }
});

test('поворот после плавного подъёма не выпрямляет его и не теряет высоты', () => {
  const ramp = [0, 1, 4, 9, 16, 25].map((z, i) => ({ x: i * 20, y: 0, z }));
  const end = { x: 100, y: 300, z: 25 };
  const edges = [...ramp.slice(1).map((point, index) => [ramp[index], point, 120]), [ramp.at(-1), end, 120]];
  const result = routingOffsetPolyline(edges);
  for (const point of ramp) assert.ok(result.some(output => Math.abs(output.z - point.z) < 1e-6),
    'высота ' + point.z + ' мм должна остаться в плавном переходе');
  assert.ok(result.every((point, index) => !index || Math.abs(point.z - result[index - 1].z) <= 9 + 1e-6),
    'поворот не заменяет пологий подъём резким скачком');
});

test('короткий разворот, заданный в исходном маршруте, не стирается как артефакт стыка', () => {
  const points = routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 100, y: 0, z: 1000 }, 0],
    [{ x: 100, y: 0, z: 1000 }, { x: 60, y: 0, z: 1000 }, 0],
    [{ x: 60, y: 0, z: 1000 }, { x: 60, y: 100, z: 1000 }, 0],
  ]);
  assert.ok(points.some(point => point.x === 100 && point.y === 0), 'исходная вершина разворота сохранена');
});

test('расчёт не переносит существующий выход из щита и не пропускает участки', () => {
  const project = {
    marks: [{ id: 'm', objectId: 'box', schemeId: 's' }],
    schemeObjects: [{ id: 'box', schemeId: 's', atMm: { x: 0, y: 0 }, widthMm: 600, depthMm: 150 }],
    equipmentUnits: [{ id: 'unit', kind: 'enclosure', location: { markId: 'm' } }],
    routingNodes: [{ id: 'a', host: { markId: 'm' } }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
    routingSegments: [{ id: '1', fromNodeId: 'a', toNodeId: 'b' }, { id: '2', fromNodeId: 'b', toNodeId: 'c' }, { id: '3', fromNodeId: 'c', toNodeId: 'd' }],
    routingCables: [{ id: 'wire', walk: [{ segmentId: '1' }, { segmentId: '2' }, { segmentId: '3' }] }],
  };
  const geometry = { floors: [{ schemeId: 's', originMm: { x: 0, y: 0 } }], segments: [
    { id: '1', schemeId: 's', toSchemeId: 's', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1000 }, { x: 200, y: 0, z: 1000 }] },
    { id: '2', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 200, y: 0, z: 1000 }, { x: 200, y: 0, z: 2770 }] },
    { id: '3', schemeId: 's', toSchemeId: 's', fromNodeId: 'c', toNodeId: 'd', points: [{ x: 200, y: 0, z: 2770 }, { x: 200, y: -500, z: 2770 }] },
  ] };
  const laid = routingLaidCablePath(project, 'wire', geometry);
  assert.deepEqual(laid.points.slice(0, 3), [
    { x: 0, y: 0, z: 1000 }, { x: 200, y: 0, z: 1000 }, { x: 200, y: 0, z: 2770 },
  ]);
  assert.equal(laid.lengthMm, 2470, 'длина учитывает фактически сохранённый маршрут');
  const preview = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  assert.ok(preview.points.some(point => Math.abs(point.x - 200) < 1e-6 && point.z === 1000),
    'автоматический показ не переносит существующий подъём к началу');
});

function verticalExitFixture({ firstLayout = null, width = 600 } = {}) {
  const project = {
    marks: [{ id: 'm', objectId: 'box', schemeId: 's' }],
    schemeObjects: [{ id: 'box', schemeId: 's', atMm: { x: 0, y: 0 }, widthMm: width, depthMm: 150, heightMm: 2000, heightAboveFloorMm: 0, turnDeg: 0 }],
    equipmentUnits: [{ id: 'unit', kind: 'enclosure', location: { markId: 'm' } }],
    routingNodes: [{ id: 'a', host: { markId: 'm' } }, { id: 'b' }, { id: 'c' }],
    routingSegments: [{ id: '1', fromNodeId: 'a', toNodeId: 'b', ...(firstLayout ? { layout: firstLayout } : {}) },
      { id: '2', fromNodeId: 'b', toNodeId: 'c', layout: { rows: [['other', 'wire']], gapMm: 5, side: 'left' } }],
    routingCables: ['wire', 'other'].map(id => ({ id, layout: { diameterMm: 10 }, walk: [{ segmentId: '1' }, { segmentId: '2' }] })),
  };
  const geometry = { floors: [{ schemeId: 's', originMm: { x: 0, y: 0 }, datum: { baseMm: 0 } }], segments: [
    { id: '1', schemeId: 's', toSchemeId: 's', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1000 }, { x: 0, y: 0, z: 2700 }] },
    { id: '2', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 0, y: 0, z: 2700 }, { x: 0, y: -1000, z: 2700 }] },
  ] };
  return { project, geometry };
}

test('автоматический выход разводит кабели внутри щита в порядке продолжения', () => {
  const { project, geometry } = verticalExitFixture();
  const preview = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const other = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.equal(preview.points[0].x, 20);
  assert.equal(other.points[0].x, 5);
  assert.equal(preview.points[1].x, preview.points[0].x, 'подъём вертикальный');
  assert.equal(preview.points[1].z, 2700);
  assert.equal(preview.points.at(-1).x, 20, 'сохранённое место в следующем участке не меняется');
  assert.ok(preview.points.every(point => point.x === 20), 'при наличии места переход на другую полосу не нужен');
  const saved = routingLaidCablePath(project, 'wire', geometry);
  assert.equal(saved.points[0].x, 0, 'автоматический показ не меняет расчёт от заданного ввода');
});

test('автоматический выход соблюдает сохранённый зазор без лишней смены полосы', () => {
  for (const gapMm of [0, 2, 5, 8]) {
    const { project, geometry } = verticalExitFixture({ width: 100 });
    project.routingSegments[1].layout.gapMm = gapMm;
    const before = structuredClone(project);
    const exits = routingPreviewCabinetExits(project, geometry);
    assert.deepEqual(exits.problems, []);
    const other = routingLaidCablePath(project, 'other', geometry, { auto: true });
    const wire = routingLaidCablePath(project, 'wire', geometry, { auto: true });
    assert.ok(other.points.every(point => Math.abs(point.x - 5) < 1e-6),
      'первый кабель сразу продолжает сохранённую полосу, gap=' + gapMm);
    assert.ok(wire.points.every(point => Math.abs(point.x - (15 + gapMm)) < 1e-6),
      'второй кабель не получает придуманный переход, gap=' + gapMm);
    assert.deepEqual(project, before, 'предпросмотр не переписывает объект');
  }
});

test('выход вдоль ширины щита сохраняет плотность ряда без лишнего перестроения', () => {
  for (const gapMm of [0, 2, 5, 8]) for (const turnDeg of [0, 90, 180, 270]) for (const reverse of [false, true]) {
    const { project, geometry } = verticalExitFixture();
    project.routingSegments[1].layout.gapMm = gapMm;
    geometry.segments[1].points = [{ x: 0, y: 0, z: 2700 }, { x: 1000, y: 0, z: 2700 }];
    project.schemeObjects[0].turnDeg = turnDeg;
    const angle = turnDeg * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    for (const segment of geometry.segments) {
      segment.points = segment.points.map(p => ({ ...p, x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }));
      if (reverse) {
        segment.points.reverse();
        [segment.fromNodeId, segment.toNodeId] = [segment.toNodeId, segment.fromNodeId];
      }
    }
    if (reverse) {
      for (const segment of project.routingSegments)
        [segment.fromNodeId, segment.toNodeId] = [segment.toNodeId, segment.fromNodeId];
      for (const cable of project.routingCables) for (const step of cable.walk) step.reverse = true;
      project.routingSegments[1].layout.side = 'right';
    }
    const before = structuredClone(project);
    const preview = routingPreviewCabinetExits(project, geometry);
    assert.deepEqual(preview.problems, []);
    for (const [id, expectedY] of [['other', 5], ['wire', 15 + gapMm]]) {
      const path = routingLaidCablePath(project, id, geometry, { auto: true });
      assert.ok(path.points.every(point => Math.abs(-point.x * sin + point.y * cos - expectedY) < 1e-6),
        `${id}: подъём сразу продолжает полосу без S-перехода, gap=${gapMm}, turn=${turnDeg}, reverse=${reverse}`);
    }
    assert.deepEqual(project, before);
  }
});

test('нулевой просвет ряда не убирает разделение силы и DALI на выходе', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingSegments[1].layout.gapMm = 0;
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'dali', system: 'dali' }];
  project.routingCables[0].roles = [{ lineId: 'power' }];
  project.routingCables[1].roles = [{ lineId: 'dali' }];
  geometry.segments[1].points = [{ x: 0, y: 0, z: 2700 }, { x: 1000, y: 0, z: 2700 }];
  const before = structuredClone(project);
  const starts = project.routingCables.map(c => routingLaidCablePath(project, c.id, geometry, { auto: true }).points[0]);
  assert.ok(Math.hypot(starts[0].x - starts[1].x, starts[0].y - starts[1].y) >= 15 - 1e-6,
    'разные системы сохраняют минимум 5 мм между оболочками');
  assert.deepEqual(project, before);
});

test('плотный выход в тесном щите не получает фиктивный дефицит 5 мм', () => {
  const { project, geometry } = verticalExitFixture({ width: 20 });
  project.routingSegments[1].layout.gapMm = 0;
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.deepEqual(preview.problems, []);
  assert.equal(preview.exits.size, 2);
  const starts = project.routingCables.map(cable =>
    routingLaidCablePath(project, cable.id, geometry, { auto: true }).points[0].x).sort((a, b) => a - b);
  assert.deepEqual(starts, [-5, 5], 'оболочки соприкасаются и помещаются внутри 20 мм');
});

test('сохранённый порядок выхода важнее автоматического; тесный щит не выдумывает место', () => {
  const savedFixture = verticalExitFixture({ firstLayout: { rows: [['wire', 'other']], gapMm: 5, side: 'left' } });
  const saved = routingLaidCablePath(savedFixture.project, 'wire', savedFixture.geometry, { auto: true });
  const savedForCalculation = routingLaidCablePath(savedFixture.project, 'wire', savedFixture.geometry);
  assert.equal(savedForCalculation.points[0].x, 0, 'старый расчёт по записанному узлу не меняется');
  assert.equal(saved.points[0].x, 5, 'физический auto-показ сохраняет явно заданную первую полосу');
  const tightFixture = verticalExitFixture({ width: 20 });
  const tight = routingLaidCablePath(tightFixture.project, 'wire', tightFixture.geometry, { auto: true });
  assert.equal(tight.points[0].x, 0, 'предварительное смещение не может выйти за ширину корпуса');
  assert.deepEqual(routingPreviewCabinetExits(tightFixture.project, tightFixture.geometry).problems.map(issue => [issue.requiredMm, issue.availableMm]), [[25, 20]],
    'нехватка ширины видна, а не исправляется сжатием кабелей');
  const outsideFixture = verticalExitFixture();
  for (const segment of outsideFixture.geometry.segments) segment.points = segment.points.map(point => ({ ...point, y: point.y + 1000 }));
  const outside = routingLaidCablePath(outsideFixture.project, 'wire', outsideFixture.geometry, { auto: true });
  assert.equal(outside.points[0].x, 0, 'ввод вне корпуса нельзя автоматически считать выходом внутри него');
  const beyondWidth = verticalExitFixture();
  for (const segment of beyondWidth.geometry.segments) segment.points = segment.points.map(point => ({ ...point, x: point.x + 400 }));
  assert.equal(routingPreviewCabinetExits(beyondWidth.project, beyondWidth.geometry).exits.size, 0,
    'ввод за боковым краем корпуса нельзя считать находящимся в щите');
  const highFixture = verticalExitFixture();
  highFixture.project.schemeObjects[0].heightMm = 500;
  const high = routingLaidCablePath(highFixture.project, 'wire', highFixture.geometry, { auto: true });
  assert.equal(high.points[0].x, 0, 'узел выше корпуса не получает придуманный выход из шкафа');
});

test('короткий выход перед поворотом не делает петлю назад', () => {
  const { project, geometry } = verticalExitFixture();
  project.schemeObjects[0].atMm.x = 400;
  geometry.segments[0].points = [{ x: 650, y: 0, z: 1000 }, { x: 650, y: 0, z: 2700 }];
  geometry.segments[1].points = [{ x: 650, y: 0, z: 2700 }, { x: 650, y: 64, z: 2700 }];
  project.routingSegments.push({ id: '3', fromNodeId: 'c', toNodeId: 'd' });
  project.routingCables.forEach(cable => cable.walk.push({ segmentId: '3' }));
  geometry.segments.push({ id: '3', schemeId: 's', toSchemeId: 's', fromNodeId: 'c', toNodeId: 'd',
    points: [{ x: 650, y: 64, z: 2700 }, { x: 200, y: 64, z: 2700 }] });
  const preview = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  assert.equal(preview.points[0].x, 630, 'выход сразу в продолжении короткого участка');
  assert.ok(preview.points.every(point => point.x <= 630 + 1e-6), 'кабель не уходит вперёд и обратно');
});

test('короткий промежуточный участок при смене полосы не создаёт самопересечение', () => {
  const points = routingOffsetPolyline([
    [{ x: 0, y: 0, z: 2770 }, { x: 100, y: 0, z: 2770 }, 5.45],
    [{ x: 100, y: 0, z: 2770 }, { x: 102, y: 0, z: 2770 }, 0],
    [{ x: 102, y: 0, z: 2770 }, { x: 102, y: 300, z: 2770 }, 5.45],
  ]);
  const hit = (a, b, c, d) => {
    const x = b.x - a.x, y = b.y - a.y, u = d.x - c.x, v = d.y - c.y, det = x * v - y * u;
    if (Math.abs(det) < 1e-8) return false;
    const s = ((c.x - a.x) * v - (c.y - a.y) * u) / det;
    const t = ((c.x - a.x) * y - (c.y - a.y) * x) / det;
    return s > 1e-6 && s < 1 - 1e-6 && t > 1e-6 && t < 1 - 1e-6;
  };
  for (let i = 1; i < points.length; i++) for (let j = i + 2; j < points.length; j++) {
    assert.ok(!hit(points[i - 1], points[i], points[j - 1], points[j]), 'самопересечение у короткого стыка');
  }
});

test('порядок выхода учитывает поворот корпуса', () => {
  const { project, geometry } = verticalExitFixture();
  project.schemeObjects[0].turnDeg = 90;
  for (const segment of geometry.segments) segment.points = segment.points.map(point => ({ ...point, x: -point.y, y: point.x }));
  const preview = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const other = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.abs(preview.points[0].y - 20) < 1e-6);
  assert.ok(Math.abs(other.points[0].y - 5) < 1e-6);
  assert.ok(Math.abs(preview.points[0].x) < 1e-6);
});

test('противоположные направления из одного щита делят одну ширину выхода', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingSegments[1].layout = { rows: [['wire']], side: 'left', gapMm: 5 };
  project.routingSegments.push({ id: '3', fromNodeId: 'b', toNodeId: 'd', layout: { rows: [['other']], side: 'left', gapMm: 5 } });
  project.routingCables.find(cable => cable.id === 'other').walk[1] = { segmentId: '3' };
  geometry.segments.push({ id: '3', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'd',
    points: [{ x: 0, y: 0, z: 2700 }, { x: 0, y: 1000, z: 2700 }] });
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.abs(first.points[0].x - second.points[0].x) >= 15, 'отдельные места с просветом');
  assert.ok(first.points[0].x > second.points[0].x, 'расположение учитывает обе стороны');
});

test('выходы из разных точек одного щита не занимают одно место подъёма', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingNodes.push({ id: 'source2', host: { markId: 'm' } }, { id: 'top2' }, { id: 'end2' });
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'top2' },
    { id: 'plan2', fromNodeId: 'top2', toNodeId: 'end2', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk = ['rise2', 'plan2'].map(segmentId => ({ segmentId }));
  geometry.segments.push(
    { id: 'rise2', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'top2', points: [{ x: 10, y: 0, z: 1000 }, { x: 10, y: 0, z: 2700 }] },
    { id: 'plan2', schemeId: 's', toSchemeId: 's', fromNodeId: 'top2', toNodeId: 'end2', points: [{ x: 10, y: 0, z: 2700 }, { x: 10, y: 1000, z: 2700 }] });
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.hypot(first.points[0].x - second.points[0].x, first.points[0].y - second.points[0].y) >= 15 - 1e-6,
    'подъёмы диаметром 10 мм разделены с просветом 5 мм');
});

test('близкие по глубине источники внутри щита проверяются вместе', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingNodes.push({ id: 'source2', host: { markId: 'm' } }, { id: 'top2' }, { id: 'end2' });
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'top2' },
    { id: 'plan2', fromNodeId: 'top2', toNodeId: 'end2', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk = ['rise2', 'plan2'].map(segmentId => ({ segmentId }));
  geometry.segments.push(
    { id: 'rise2', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'top2', points: [{ x: 10, y: 10, z: 1000 }, { x: 10, y: 10, z: 2700 }] },
    { id: 'plan2', schemeId: 's', toSchemeId: 's', fromNodeId: 'top2', toNodeId: 'end2', points: [{ x: 10, y: 10, z: 2700 }, { x: 10, y: 1010, z: 2700 }] });
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.hypot(first.points[0].x - second.points[0].x, first.points[0].y - second.points[0].y) >= 15 - 1e-6,
    'расстояние между подъёмами учитывает размеры кабелей и просвет');
});

test('пересекающиеся корпуса не получают независимые совпадающие выводы', () => {
  const { project, geometry } = verticalExitFixture({ width: 200 });
  project.marks.push({ id: 'm2', objectId: 'box2', schemeId: 's' });
  project.schemeObjects.push({ ...project.schemeObjects[0], id: 'box2', atMm: { x: 50, y: 0 } });
  project.equipmentUnits.push({ id: 'unit2', kind: 'enclosure', location: { markId: 'm2' } });
  project.routingNodes.push({ id: 'source2', host: { markId: 'm2' } }, { id: 'top2' }, { id: 'end2' });
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'top2' },
    { id: 'plan2', fromNodeId: 'top2', toNodeId: 'end2', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk = ['rise2', 'plan2'].map(segmentId => ({ segmentId }));
  geometry.segments.push(
    { id: 'rise2', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'top2', points: [{ x: 0, y: 0, z: 1000 }, { x: 0, y: 0, z: 2700 }] },
    { id: 'plan2', schemeId: 's', toSchemeId: 's', fromNodeId: 'top2', toNodeId: 'end2', points: [{ x: 0, y: 0, z: 2700 }, { x: 0, y: -1000, z: 2700 }] });
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.equal(preview.exits.size, 0, 'конфликтующее предложение не показывается как раскладка');
  assert.ok(preview.problems.some(issue => issue.code === 'transition'));
});

test('выходы из разных модулей одного щита занимают общую полосу', () => {
  const { project, geometry } = verticalExitFixture();
  project.equipmentUnits.push({ id: 'dev1', kind: 'device' }, { id: 'dev2', kind: 'device' });
  project.equipmentBoards = [{ id: 'board', enclosureUnitId: 'unit' }];
  project.equipmentBoardAllocations = [{ boardId: 'board', unitId: 'dev1' }, { boardId: 'board', unitId: 'dev2' }];
  project.routingNodes = [{ id: 'source1', data: { equipmentUnitId: 'dev1' } }, { id: 'source2', data: { equipmentUnitId: 'dev2' } },
    { id: 'mid' }, { id: 'b' }, { id: 'c' }];
  project.routingSegments = [
    { id: '1a', fromNodeId: 'source1', toNodeId: 'mid' }, { id: '1b', fromNodeId: 'mid', toNodeId: 'b' },
    { id: '1c', fromNodeId: 'source2', toNodeId: 'b' }, project.routingSegments[1],
  ];
  project.routingCables.find(cable => cable.id === 'wire').walk = ['1a', '1b', '2'].map(segmentId => ({ segmentId }));
  project.routingCables.find(cable => cable.id === 'other').walk = ['1c', '2'].map(segmentId => ({ segmentId }));
  geometry.segments = [
    { id: '1a', schemeId: 's', toSchemeId: 's', fromNodeId: 'source1', toNodeId: 'mid', points: [{ x: 0, y: 0, z: 1000 }, { x: 0, y: 0, z: 1500 }] },
    { id: '1b', schemeId: 's', toSchemeId: 's', fromNodeId: 'mid', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1500 }, { x: 0, y: 0, z: 2700 }] },
    { id: '1c', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1000 }, { x: 0, y: 0, z: 2700 }] },
    geometry.segments[1],
  ];
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.equal(first.points[0].x, 20);
  assert.equal(second.points[0].x, 5);
  assert.ok(first.points.slice(0, 3).every(point => point.x === 20), 'составной вертикальный подъём идёт одним рядом');
});

test('частично сохранённые выводы не выглядят как полностью проверенная раскладка', () => {
  const { project, geometry } = verticalExitFixture({ firstLayout: { rows: [['wire']], gapMm: 5, side: 'left' } });
  project.routingNodes.push({ id: 'source2', host: { markId: 'm' } });
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'b' });
  project.routingCables.find(cable => cable.id === 'other').walk[0] = { segmentId: 'rise2' };
  geometry.segments.push({ ...geometry.segments[0], id: 'rise2', fromNodeId: 'source2' });
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.ok(preview.problems.some(issue => issue.code === 'partialSaved'), 'смешанный сохранённый и автоматический порядок требует решения');
  assert.equal(preview.exits.size, 0, 'чужие сохранённые позиции нельзя менять без решения пользователя');
  assert.equal(routingLaidCablePath(project, 'wire', geometry, { auto: true }).points[0].x, 5, 'явное место показано, но соседний банк не объявлен проверенным');
  assert.equal(routingLaidCablePath(project, 'wire', geometry).points[0].x, 0, 'старый расчёт не меняется');
});

test('закреплённый подъём нельзя переносить предварительной раскладкой', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingSegments[0].locked = true;
  const result = routingPreviewCabinetExits(project, geometry);
  assert.equal(result.exits.size, 0);
  for (const id of ['wire', 'other']) {
    const points = routingLaidCablePath(project, id, geometry, { auto: true }).points;
    assert.equal(points[0].x, 0);
    assert.equal(points[0].y, 0);
  }
});

test('закреплённый выход к потолочному коридору не переставляется автоматически', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingSegments[1].locked = true;
  assert.equal(routingPreviewCabinetExits(project, geometry).exits.size, 0);
});

test('раскладка или фиксация любого звена составного подъёма защищает весь вывод', () => {
  for (const saved of [{ locked: true }, { layout: { rows: [['other', 'wire']], gapMm: 5 } }, { layout: { gapMm: 5, side: 'left' } }]) {
    const { project, geometry } = verticalExitFixture();
    project.routingSegments[0].toNodeId = 'mid';
    project.routingSegments.push({ id: 'upper', fromNodeId: 'mid', toNodeId: 'b', ...saved });
    project.routingCables.forEach(cable => cable.walk.splice(1, 0, { segmentId: 'upper' }));
    geometry.segments[0].toNodeId = 'mid';
    geometry.segments[0].points[1] = { x: 0, y: 0, z: 1800 };
    geometry.segments.push({ id: 'upper', schemeId: 's', toSchemeId: 's', fromNodeId: 'mid', toNodeId: 'b',
      points: [{ x: 0, y: 0, z: 1800 }, { x: 0, y: 0, z: 2700 }] });
    assert.equal(routingPreviewCabinetExits(project, geometry).exits.size, 0, 'составной подъём не переносится');
  }
});

test('выходы на разные уровни, имеющие общий участок подъёма, не накладываются', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingNodes.push({ id: 'source2', host: { markId: 'm' } }, { id: 'top2' }, { id: 'end2' });
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'top2' },
    { id: 'plan2', fromNodeId: 'top2', toNodeId: 'end2', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk = ['rise2', 'plan2'].map(segmentId => ({ segmentId }));
  geometry.segments.push(
    { id: 'rise2', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'top2', points: [{ x: 0, y: 0, z: 1500 }, { x: 0, y: 0, z: 2750 }] },
    { id: 'plan2', schemeId: 's', toSchemeId: 's', fromNodeId: 'top2', toNodeId: 'end2', points: [{ x: 0, y: 0, z: 2750 }, { x: 0, y: -1000, z: 2750 }] });
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.abs(first.points[0].x - second.points[0].x) >= 15, 'перекрывающиеся по высоте подъёмы разведены');
});

test('если один ряд не помещается, предварительный показ разделяет системы по рядам', () => {
  const { project, geometry } = verticalExitFixture({ width: 20 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'dali', system: 'dali' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'dali' }];
  const first = routingLaidCablePath(project, 'wire', geometry, { auto: true });
  const second = routingLaidCablePath(project, 'other', geometry, { auto: true });
  assert.ok(Math.hypot(first.points[0].x - second.points[0].x, first.points[0].y - second.points[0].y) >= 15,
    'ряды не накладываются друг на друга');
  assert.equal(first.points[0].x, first.points[1].x);
  assert.equal(first.points[0].y, first.points[1].y);
  assert.ok(routingPreviewCabinetExits(project, geometry).problems.some(issue => issue.code === 'rowsProposed'),
    'пользователь видит, что многорядный вывод требует проверки');
});

test('разные системы могут выйти разными рядами в противоположные стороны', () => {
  const { project, geometry } = verticalExitFixture({ width: 20 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'dali', system: 'dali' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'dali' }];
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'other-plan', fromNodeId: 'b', toNodeId: 'd', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk[1] = { segmentId: 'other-plan' };
  geometry.segments.push({ id: 'other-plan', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'd',
    points: [{ x: 0, y: 0, z: 2700 }, { x: 0, y: 1000, z: 2700 }] });
  const result = routingPreviewCabinetExits(project, geometry);
  assert.equal(result.exits.size, 2);
  assert.ok(result.problems.some(issue => issue.code === 'rowsProposed'));
  const a = routingLaidCablePath(project, 'wire', geometry, { auto: true }).points[0];
  const b = routingLaidCablePath(project, 'other', geometry, { auto: true }).points[0];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 15 - 1e-6, 'ряды разделены по глубине и не пересекаются');
});

test('выход вдоль ширины щита делит место с выходом поперёк щита', () => {
  const { project, geometry } = verticalExitFixture({ width: 20 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'signal' }];
  project.routingSegments[1].layout = { rows: [['wire']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'other-plan', fromNodeId: 'b', toNodeId: 'd', layout: { rows: [['other']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk[1] = { segmentId: 'other-plan' };
  geometry.segments.push({ id: 'other-plan', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'd',
    points: [{ x: 0, y: 0, z: 2700 }, { x: 1000, y: 0, z: 2700 }] });
  const result = routingPreviewCabinetExits(project, geometry);
  assert.equal(result.exits.size, 2, 'оба кабеля учитываются в общем габарите');
  const a = routingLaidCablePath(project, 'wire', geometry, { auto: true }).points[0];
  const b = routingLaidCablePath(project, 'other', geometry, { auto: true }).points[0];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 15 - 1e-6, 'подъёмы разделены с просветом');
  assert.ok(Math.abs(a.x) <= 5 && Math.abs(b.x) <= 5, 'подъёмы не выведены за границы щита');
});

test('выход вдоль щита не переносится за конец короткого участка', () => {
  const { project, geometry } = verticalExitFixture({ width: 40 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingSegments[1].layout = { rows: [['wire', 'power2']], gapMm: 5, side: 'left' };
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.push({ id: 'power2', roles: [{ lineId: 'power' }], layout: { diameterMm: 10 }, walk: [{ segmentId: '1' }, { segmentId: '2' }] });
  project.routingNodes.push({ id: 'source2', host: { markId: 'm' } }, { id: 'top2' }, { id: 'end2' });
  project.routingSegments.push({ id: 'rise2', fromNodeId: 'source2', toNodeId: 'top2' },
    { id: 'plan2', fromNodeId: 'top2', toNodeId: 'end2', layout: { rows: [['other', 'signal2']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'signal' }];
  project.routingCables.find(cable => cable.id === 'other').walk = ['rise2', 'plan2'].map(segmentId => ({ segmentId }));
  project.routingCables.push({ id: 'signal2', roles: [{ lineId: 'signal' }], layout: { diameterMm: 10 }, walk: ['rise2', 'plan2'].map(segmentId => ({ segmentId })) });
  geometry.segments.push(
    { id: 'rise2', schemeId: 's', toSchemeId: 's', fromNodeId: 'source2', toNodeId: 'top2', points: [{ x: -10, y: 0, z: 1000 }, { x: -10, y: 0, z: 2700 }] },
    { id: 'plan2', schemeId: 's', toSchemeId: 's', fromNodeId: 'top2', toNodeId: 'end2', points: [{ x: -10, y: 0, z: 2700 }, { x: 0, y: 0, z: 2700 }] });
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.equal(preview.exits.size, 0, 'нельзя показать только часть общего вывода');
  assert.ok(preview.problems.some(issue => issue.code === 'transition'));
  assert.ok(!preview.problems.some(issue => issue.code === 'rowsProposed'));
});

for (const sign of [-1, 1]) test(`после подъёма вдоль щита кабель не возвращается к старой точке, направление ${sign}`, () => {
  const { project, geometry } = verticalExitFixture({ width: 40 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'signal' }];
  project.routingCables.push({ id: 'power2', roles: [{ lineId: 'power' }], layout: { diameterMm: 10 }, walk: [{ segmentId: '1' }, { segmentId: '2' }] });
  project.routingSegments[1].layout = { rows: [['wire', 'power2']], gapMm: 5, side: 'left' };
  project.routingSegments.push({ id: 'parallel', fromNodeId: 'b', toNodeId: 'd', layout: { rows: [['other', 'signal2']], gapMm: 5, side: 'left' } });
  project.routingCables.find(cable => cable.id === 'other').walk[1] = { segmentId: 'parallel' };
  project.routingCables.push({ id: 'signal2', roles: [{ lineId: 'signal' }], layout: { diameterMm: 10 }, walk: [{ segmentId: '1' }, { segmentId: 'parallel' }] });
  for (const cable of project.routingCables) cable.layout = { ...cable.layout, bendRadiusMm: 30, bendBasis: 'axis' };
  geometry.segments.push({ id: 'parallel', schemeId: 's', toSchemeId: 's', fromNodeId: 'b', toNodeId: 'd', points: [{ x: 0, y: 0, z: 2700 }, { x: 1000 * sign, y: 0, z: 2700 }] });
  assert.equal(routingPreviewCabinetExits(project, geometry).exits.size, 4);
  const paths = [];
  for (const id of ['other', 'signal2']) {
    const path = routingLaidCablePath(project, id, geometry, { auto: true }), points = path.points;
    paths.push(points);
    assert.ok(points.slice(1).every((point, index) => (point.x - points[index].x) * sign >= -1e-6), `кабель ${id} не разворачивается назад`);
    assert.ok(Math.abs(points.at(-1).x - 1000 * sign) < 1e-6, 'сохранённый конец остаётся на месте');
    if (sign === -1 && id === 'signal2') {
      assert.deepEqual(path.bendProblems, [], 'осевой выход скругляется полным паспортным радиусом');
      const arc = points.filter(point => point.z > 2670 && point.z < 2700);
      assert.ok(arc.length >= 8);
      for (const point of arc) {
        assert.ok(Math.abs(Math.hypot(point.x + 22.5, point.z - 2670) - 30) < 1e-6);
        assert.equal(point.y, -20, 'дуга остаётся в собственной полосе');
      }
    } else {
      assert.equal(path.bendProblems.length, 1, 'наклонный пространственный стык остаётся диагностикой');
      assert.equal(path.bendProblems[0].reason, 'spatialBend');
      assert.equal(path.bendProblems[0].point.z, 2700);
      assert.equal(path.bendProblems[0].requiredMm, 30);
      assert.equal(path.bendProblems[0].drawnMm, 0);
    }
  }
  for (let distance = 20; distance < 800; distance += 10) {
    const heightAt = points => {
      const x = distance * sign;
      for (let i = 2; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if ((x - a.x) * (x - b.x) > 0 || Math.abs(b.x - a.x) < 1e-8) continue;
        return a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x);
      }
      return null;
    };
    const [a, b] = paths.map(heightAt);
    if (a !== null && b !== null) assert.ok(Math.abs(a - b) >= 10 - 1e-5, `на расстоянии ${distance} мм кабели не наложены`);
  }
});

test('выходы вдоль щита занимают свои продолжения, если глубина позволяет', () => {
  const { project, geometry } = verticalExitFixture({ width: 40 });
  geometry.segments[1].points[1] = { x: 1000, y: 0, z: 2700 };
  for (const id of ['other', 'wire']) {
    const path = routingLaidCablePath(project, id, geometry, { auto: true });
    assert.ok(Math.abs(path.points[0].y - path.points.at(-1).y) < 1e-6,
      'при свободном месте подъём сразу начинается на своей потолочной полосе');
  }
  const a = routingLaidCablePath(project, 'other', geometry, { auto: true }).points[0];
  const b = routingLaidCablePath(project, 'wire', geometry, { auto: true }).points[0];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 15 - 1e-6, 'подъёмы не накладываются');
});

test('выходы вдоль повёрнутого щита сохраняют направление и расстояние', () => {
  const { project, geometry } = verticalExitFixture({ width: 40 });
  project.schemeObjects[0].turnDeg = 90;
  geometry.segments[1].points[1] = { x: 0, y: 1000, z: 2700 };
  const paths = ['other', 'wire'].map(id => routingLaidCablePath(project, id, geometry, { auto: true }));
  for (const { points } of paths) {
    assert.ok(Math.abs(points[0].x - points.at(-1).x) < 1e-6);
    assert.ok(points.slice(1).every((point, index) => point.y >= points[index].y - 1e-6));
  }
  assert.ok(Math.hypot(paths[0].points[0].x - paths[1].points[0].x, paths[0].points[0].y - paths[1].points[0].y) >= 15 - 1e-6);
});

test('предварительный показ отмечает пересечение чужого кабеля с подъёмом', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingSegments.push({ id: 'block', fromNodeId: 'd', toNodeId: 'e', layout: { rows: [['blocker']], side: 'right' } });
  project.routingCables.push({ id: 'blocker', layout: { diameterMm: 10 }, walk: [{ segmentId: 'block' }] });
  geometry.segments.push({ id: 'block', schemeId: 's', toSchemeId: 's', fromNodeId: 'd', toNodeId: 'e',
    points: [{ x: 5, y: -100, z: 2000 }, { x: 5, y: 100, z: 2000 }] });
  const issues = routingPreviewRiserProblems(project, geometry);
  const hit = issues.find(issue => issue.refs.some(ref => ref.id === 'other') && issue.refs.some(ref => ref.id === 'blocker'));
  assert.ok(hit, 'чужая линия проходит через подъём');
  assert.equal(hit.evidence.pointMm.z, 2000);
  assert.equal(hit.target.schemeId, 's');
  assert.ok(hit.evidence.axisDistanceMm < hit.evidence.touchingDistanceMm);
  assert.equal(hit.evidence.limitMm, undefined, 'сумма радиусов не выдаётся за заданный пользователем норматив');
  assert.ok(presentation.routingIssuePlanMarkers(issues, geometry, 's').length, 'место можно показать на плане');
  assert.equal(presentation.routingIssueGroups(issues)[0].kind, 'place', 'пары группируются в месте пересечения');
  assert.ok(!issues.some(issue => issue.refs.some(ref => ref.id === 'wire') && issue.refs.some(ref => ref.id === 'blocker')), 'касание при известных диаметрах не объявляется наложением');
  const shifted = structuredClone(geometry);
  shifted.segments.at(-1).points.forEach(point => { point.z = 2800; });
  assert.deepEqual(routingPreviewRiserProblems(project, shifted), [], 'линия выше подъёма не попадает в его объём');
  const nearEnd = structuredClone(geometry);
  nearEnd.segments.at(-1).points.forEach(point => { point.z = 2705; });
  assert.ok(routingPreviewRiserProblems(project, nearEnd).length, 'учитывается диаметр над верхним концом подъёма');
});

test('предварительные подъёмы требуют проверки проектного расстояния между системами', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'signal' }];
  project.routingSettings = { systemDistanceMm: 300 };
  const issues = routingPreviewRiserProblems(project, geometry);
  const separation = issues.find(issue => issue.code === 'previewSeparation');
  assert.ok(separation, 'на показанной раскладке 15 мм между осями, хотя в проекте 300 мм');
  assert.equal(separation.severity, 'incomplete');
  assert.equal(separation.evidence.distanceMm, 15);
  assert.equal(separation.evidence.limitMm, 300);
  assert.equal(presentation.routingIssueGroups(issues)[0].kind, 'place');
  assert.ok(presentation.routingIssuePlanMarkers(issues, geometry, 's').length);
  const permitted = structuredClone(project);
  permitted.routingSettings.separationRules = [{ systems: ['power', 'signal'], distanceMm: 0, sharedPath: 'allowed', sharedCable: 'unknown', status: 'verified', source: 'Проектное решение' }];
  assert.ok(!routingPreviewRiserProblems(permitted, structuredClone(geometry)).some(issue => issue.code === 'previewSeparation'), 'подтверждённое правило пары важнее общего');
});

test('неизвестный диаметр не скрывает проектное расстояние; пары остаются внутри места', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingCables[0].roles = [{ lineId: 'power' }];
  project.routingCables[0].layout = {};
  project.routingCables[1].roles = [{ lineId: 'signal' }];
  project.routingCables.push({ id: 'third', layout: { diameterMm: 10 }, roles: [{ lineId: 'signal' }], walk: [{ segmentId: '1' }, { segmentId: '2' }] });
  project.routingSegments[1].layout.rows[0].push('third');
  project.routingSettings = { systemDistanceMm: 300 };
  const before = JSON.stringify(project), issues = routingPreviewRiserProblems(project, geometry).filter(issue => issue.code === 'previewSeparation');
  assert.equal(issues.length, 2);
  assert.ok(issues.every(issue => issue.evidence.cableDiametersMm.includes(null)), 'неизвестный диаметр не подменяется типовым');
  assert.equal(presentation.routingIssueGroups(issues).length, 1);
  assert.equal(presentation.routingIssueGroups(issues)[0].issues.length, 2);
  assert.equal(JSON.stringify(project), before, 'предварительная проверка не редактирует проект');
});

test('правило с неизвестным способом монтажа не показывается как определённое расстояние', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'signal', system: 'signal' }];
  project.routingCables[0].roles = [{ lineId: 'power' }];
  project.routingCables[1].roles = [{ lineId: 'signal' }];
  project.routingSettings = { systemDistanceMm: 300, separationRules: [{ systems: ['power', 'signal'], distanceMm: 100,
    sharedPath: 'forbidden', sharedCable: 'unknown', method: 'conduit', status: 'verified', source: 'Проектное правило' }] };
  const issues = routingPreviewRiserProblems(project, geometry);
  assert.ok(!issues.some(issue => issue.code === 'previewSeparation'), 'неизвестное условие не выдаётся за применённый предел');
  assert.ok(issues.some(issue => issue.code === 'previewSeparationContext'), 'нехватка способа монтажа явно видна');
  const confirmed = structuredClone(project);
  confirmed.routingSegments[0].installationProfileSnapshot = { data: { method: 'conduit' } };
  const checked = routingPreviewRiserProblems(confirmed, structuredClone(geometry));
  assert.ok(checked.some(issue => issue.code === 'previewSeparation' && issue.evidence.limitMm === 100));
  assert.ok(!checked.some(issue => issue.code === 'previewSeparationContext'));
});

test('сложный первый участок не исключается молча из общего вывода щита', () => {
  const { project, geometry } = verticalExitFixture();
  geometry.segments[1].points.splice(1, 0, { x: 0, y: -300, z: 2700 });
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.equal(preview.exits.size, 0);
  assert.ok(preview.problems.some(issue => issue.code === 'transition'));
});

test('короткий выход не обещает многорядную раскладку, которую нельзя показать целиком', () => {
  const { project, geometry } = verticalExitFixture({ width: 20 });
  project.routingLines = [{ id: 'power', system: 'power' }, { id: 'dali', system: 'dali' }];
  project.routingCables.find(cable => cable.id === 'wire').roles = [{ lineId: 'power' }];
  project.routingCables.find(cable => cable.id === 'other').roles = [{ lineId: 'dali' }];
  geometry.segments[1].points[1].y = -100;
  const preview = routingPreviewCabinetExits(project, geometry);
  assert.equal(preview.exits.size, 0, 'часть кабелей нельзя показать как размещённые отдельно от остальных');
  assert.ok(preview.problems.some(issue => issue.code === 'transition'));
  assert.ok(!preview.problems.some(issue => issue.code === 'rowsProposed'));
});

test('короткий прямой участок сохраняет заданное место даже при большом боковом смещении', () => {
  const { project, geometry } = verticalExitFixture();
  project.routingCables.forEach(cable => { cable.layout.diameterMm = 300; });
  project.routingSegments[1].layout.gapMm = 0;
  geometry.segments[1].points[1].y = -400;
  const saved = routingLaidCablePath(project, 'wire', geometry);
  assert.equal(saved.points.at(-1).x, 450, 'длина прямого участка не ограничивает боковое положение');
});

test('короткие рёбра плавного перехода не возвращают кабель на ось трассы', () => {
  const project = { routingSegments: [
    { id: 'rise', fromNodeId: 'a', toNodeId: 'b' },
    ...['1', '2', '3'].map((id, index) => ({ id, fromNodeId: 'n' + index, toNodeId: 'n' + (index + 1),
      layout: { rows: [['other', 'wire']], gapMm: 10, side: 'left' } })),
  ], routingCables: ['wire', 'other'].map(id => ({ id, layout: { diameterMm: 10 },
    walk: ['rise', '1', '2', '3'].map(segmentId => ({ segmentId })) })) };
  const geometry = { segments: [
    { id: 'rise', schemeId: 's', toSchemeId: 's', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1000 }, { x: 0, y: 0, z: 2700 }] },
    ...[0, 1, 2].map(index => ({ id: String(index + 1), schemeId: 's', toSchemeId: 's', fromNodeId: 'n' + index, toNodeId: 'n' + (index + 1),
      points: [{ x: index * 10, y: 0, z: 2700 + index }, { x: (index + 1) * 10, y: 0, z: 2701 + index }] })),
  ] };
  const saved = routingLaidCablePath(project, 'wire', geometry);
  assert.ok(saved.points.filter(point => point.x >= 10).every(point => Math.abs(point.y - 25) < 1e-6),
    'все рёбра перехода занимают одну полосу');
});

function bentCable(layout) {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  const pos = (x, y) => ({ xMm: x, yMm: y, zRef: 'floor', offsetMm: 1000 });
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(3000, 3000) }] }).project;
  const bend = routingEditPatch(project, { kind: 'insertBend', segmentId: project.routingSegments[0].id, position: pos(3000, 0) });
  project = model.applyRoutingPatch(project, bend.patch).project;
  const cable = project.routingCables[0];
  return model.applyRoutingPatch(project, { put: {
    routingCables: [{ ...cable, layout: { diameterMm: 10 } }],
    routingSegments: project.routingSegments.map(segment => ({ ...segment, layout: { widthMm: 40, side: 'left' } })),
  } }).project;
}

test('заданный отступ сохраняется в объекте и согласован с маршрутом и ведомостью', () => {
  const original = bentCable();
  const id = original.routingCables[0].id;
  const segment = original.routingSegments[1];
  const change = model.applyRoutingPatch(original, { put: { routingSegments: [{ ...segment,
    layout: { ...segment.layout, rows: [[id]], extraBeforeMm: { [id]: 25 } } }] } });
  assert.ok(change.changed);
  assert.deepEqual(change.project.routingSegments[1].layout.extraBeforeMm, { [id]: 25 });
  const geom = geometry.buildRoutingGeometry(change.project);
  const path = routingLaidCablePath(change.project, id, geom);
  assert.equal(path.points.at(-1).x, 2970, 'место по сохранённой раскладке попадает в линию кабеля');
  const calculation = buildCalculationInput(change.project);
  assert.equal(calculation.input.cables[0].routeMm, path.lengthMm);
  const view = presentation.buildRoutingView(change.project);
  const sheets = presentation.buildRoutingSheets(view, null, { schemes: change.project.schemes, schemeIds: [change.project.schemes[0].id] });
  const table = sheets.find(sheet => sheet.kind === 'segmentLayouts');
  assert.ok(table.rows.some(row => String(row[1]).includes('30')), 'ведомость показывает положение с учётом отступа');
});

test('перенумерация кабеля переносит порядок и дополнительные места вместе с ним', () => {
  const original = bentCable();
  const oldId = original.routingCables[0].id;
  const segment = original.routingSegments[1];
  const changed = model.applyRoutingPatch(original, { put: { routingSegments: [{ ...segment,
    layout: { ...segment.layout, rows: [[oldId]], extraBeforeMm: { [oldId]: 25 } } }] } }).project;
  const renamed = model.idsReplace(changed, { routingCables: { [oldId]: '901' } }).project;
  const updated = renamed.routingSegments.find(row => row.id === segment.id);
  assert.deepEqual(updated.layout.rows, [['901']]);
  assert.deepEqual(updated.layout.extraBeforeMm, { '901': 25 });
  assert.equal(renamed.routingCables[0].id, '901');
});

test('перенумерация сохраняет отдельное неразрешённое место при совпадении номеров', () => {
  const original = bentCable();
  const oldId = original.routingCables[0].id;
  const segment = original.routingSegments[1];
  const changed = model.applyRoutingPatch(original, { put: { routingSegments: [{ ...segment,
    layout: { ...segment.layout, rows: [[oldId]], extraBeforeMm: { [oldId]: 25, '901': 30 } } }] } }).project;
  const renamed = model.idsReplace(changed, { routingCables: { [oldId]: '901' } }).project;
  const extras = renamed.routingSegments.find(row => row.id === segment.id).layout.extraBeforeMm;
  assert.equal(extras['901'], 25);
  assert.equal(extras['orphan:901'], 30, 'значение не переходит другому кабелю и не теряется');
});

test('миграция старого объекта не привязывает потерянное место к новому кабелю', () => {
  const project = bentCable(), old = project.routingCables[0].id, segment = project.routingSegments[1];
  const withLayout = model.applyRoutingPatch(project, { put: { routingSegments: [{ ...segment,
    layout: { ...segment.layout, rows: [[old]], extraBeforeMm: { [old]: 25, '901': 30 } } }] } }).project;
  const legacy = model.idsReplace(withLayout, { routingCables: { [old]: 'legacy-cable' } }).project;
  const migrated = model.idsMigrate(legacy).project, id = migrated.routingCables[0].id;
  const layout = migrated.routingSegments.find(row => row.layout?.extraBeforeMm)?.layout;
  assert.deepEqual(layout.rows, [[id]]);
  assert.equal(layout.extraBeforeMm[id], 25);
  assert.equal(layout.extraBeforeMm['orphan:901'], 30);
  assert.deepEqual(model.idsMigrate(migrated).project.routingSegments, migrated.routingSegments, 'повторная миграция не меняет сохранённые места');
});

test('индивидуальная ось: кабель режет угол по своей линии, а не обходит вершину', () => {
  const project = bentCable();
  const laid = routingLaidCablePath(project, project.routingCables[0].id, geometry.buildRoutingGeometry(project));
  assert.equal(laid.laid, true);
  assert.ok(Math.abs(laid.axisLengthMm - 6000) < 1e-6, 'ось — два катета по 3000');
  assert.ok(laid.lengthMm < laid.axisLengthMm, 'линия внутри пучка короче оси: кабель не огибает осевую вершину');
  assert.ok(Math.abs(laid.lengthMm - (2995 - 60 + Math.PI * 60 / 2 + (3000 - 60))) < 0.2, 'угол срезан по своей линии и скруглён дугой 60 мм (хорды 10° дают доли миллиметра)');
  assert.equal(Math.round(laid.points[0].x), 0, 'маршрут начинается в узле шкафа');
  assert.equal(Math.round(laid.points[0].y), 0, 'первый участок идёт по оси: выход из шкафа, место в пучке — после поворота');
  assert.ok(laid.points.length > 5, 'дуга на повороте разбита на отрезки');
  const input = buildCalculationInput(project);
  assert.ok(Math.abs(input.input.cables[0].routeMm - laid.lengthMm) < 1e-6, 'расчёт длины берёт индивидуальную ось');
  assert.equal(input.input.cables[0].laidPath.laid, true);
});

test('без раскладки остаётся общая ось, состояние названо', () => {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  const pos = (x, y) => ({ xMm: x, yMm: y, zRef: 'floor', offsetMm: 1000 });
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(3000, 0) }] }).project;
  const laid = routingLaidCablePath(project, project.routingCables[0].id, geometry.buildRoutingGeometry(project));
  assert.equal(laid.laid, false);
  assert.equal(laid.lengthMm, laid.axisLengthMm);
  const view = presentation.buildRoutingView(project);
  const pages = presentation.buildRoutingSheets(view, null, { schemes: project.schemes, schemeIds: [schemeId] });
  const table = pages.find(page => page.kind === 'segmentLayouts');
  assert.ok(table);
  assert.ok(table.rows[0].some(cell => String(cell).includes('Раскладка не задана')));
});

test('монтажная ведомость раскладки: кабели в физическом порядке и ширина полосы', () => {
  const project = bentCable();
  const view = presentation.buildRoutingView(project);
  const pages = presentation.buildRoutingSheets(view, null, { schemes: project.schemes, schemeIds: [project.schemes[0].id] });
  const table = pages.find(page => page.kind === 'segmentLayouts');
  assert.ok(table, 'ведомость раскладки есть в комплекте');
  const row = table.rows[0];
  assert.ok(String(row[1]).includes('Сила'), 'кабель назван в порядке укладки');
  assert.ok(String(row[1]).includes('Ø10'));
  assert.ok(String(row[2]).includes('10'), 'занятая ширина из диаметра');
});

test('порядок от щита: по стороне ухода — направо справа, прямо по центру, налево слева', () => {
  const project = {
    routingSegments: [
      { id: '1', fromNodeId: 'n1', toNodeId: 'n2' },
      { id: '2', fromNodeId: 'n2', toNodeId: 'n3' },
      { id: '3', fromNodeId: 'n2', toNodeId: 'n4' },
    ],
    routingCables: [
      { id: 'a', label: 'Направо', walk: [{ segmentId: '1' }, { segmentId: '3' }] },
      { id: 'b', label: 'Налево', walk: [{ segmentId: '1' }, { segmentId: '2' }] },
      { id: 'c', label: 'Прямо', walk: [{ segmentId: '1' }] },
    ],
    routingNodes: [],
  };
  const geometry = { segments: [
    { id: '1', lengthMm: 100, points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }] },
    { id: '2', lengthMm: 50, points: [{ x: 100, y: 0, z: 0 }, { x: 100, y: 50, z: 0 }] },
    { id: '3', lengthMm: 200, points: [{ x: 100, y: 0, z: 0 }, { x: 100, y: -200, z: 0 }] },
  ] };
  const proposal = routingLayoutOrderProposal(project, '1', geometry);
  assert.deepEqual(proposal.order, ['a', 'c', 'b'], 'направо — справа, прямо — центр, налево — слева');
  assert.deepEqual(proposal.rows, [['a', 'c', 'b']]);
  assert.deepEqual(proposal.exits.map(row => row.turn), ['right', 'straight', 'left']);
  assert.deepEqual(proposal.neighbors.sort(), ['2', '3']);
});

test('типовой диаметр по типу кабеля: называется типовым, проектный и паспорт главнее', () => {
  const typ = routingCableLayoutInfo(cable('1', null, { profileSnapshot: { data: { execution: 'ВВГнг(А)-LS', cores: [{ sectionMm2: 1.5 }, { sectionMm2: 1.5 }] } } }));
  assert.deepEqual([typ.diameterMm, typ.diameterSource], [9, 'typical']);
  const own = routingCableLayoutInfo(cable('1', null, { layout: { diameterMm: 11 }, profileSnapshot: { data: { execution: 'ВВГнг(А)-LS', cores: [{ sectionMm2: 1.5 }, { sectionMm2: 1.5 }] } } }));
  assert.deepEqual([own.diameterMm, own.diameterSource], [11, 'project']);
  const signal = routingCableLayoutInfo(cable('1', null, { profileSnapshot: { data: { execution: 'UTP cat5e', cores: [{ sectionMm2: 0.5 }] } } }));
  assert.deepEqual([signal.diameterMm, signal.diameterSource], [6, 'typical']);
  const unknown = routingCableLayoutInfo(cable('1', null, { profileSnapshot: { data: { execution: 'Неизвестный', cores: [{ sectionMm2: 1.5 }] } } }));
  assert.equal(unknown.diameterMm, null, 'незнакомый тип не получает догадку');
});

test('автоматическая раскладка: участок без сохранённой раскладки раскладывается сам', () => {
  const project = {
    routingSegments: [{ id: '1', fromNodeId: 'n1', toNodeId: 'n2' }],
    routingCables: [
      { id: 'a', label: 'A', walk: [{ segmentId: '1' }], profileSnapshot: { data: { diameterMm: 10, cores: [{ sectionMm2: 1.5 }] } } },
      { id: 'b', label: 'B', walk: [{ segmentId: '1' }], profileSnapshot: { data: { diameterMm: 6, cores: [{ sectionMm2: 1.5 }] } } },
    ],
  };
  const auto = routingAutoLayout(project, '1');
  assert.equal(auto.auto, true);
  assert.equal(auto.configured, false);
  assert.equal(auto.offsets.size, 2);
  assert.equal(auto.usedWidth, 21, '10 + просвет 5 + 6');
  assert.deepEqual([...auto.offsets.values()].map(row => row.offsetMm), [5, 18]);
  const map = routingAutoLayoutMap(project);
  assert.equal(map.get('1').auto, true, 'карта показа знает и участки без сохранённой раскладки');
  const stored = { ...project, routingSegments: [{ ...project.routingSegments[0], layout: { widthMm: 40, gapMm: 2, rows: [['b', 'a']] } }] };
  const saved = routingAutoLayout(stored, '1');
  assert.equal(saved.auto, undefined, 'сохранённая раскладка главнее');
  assert.equal(saved.configured, true);
  assert.deepEqual([...saved.offsets.values()].map(row => row.offsetMm), [3, 13]);
});

import { routingPlanItems } from '../src/routing/render.js';

test('план не добавляет несуществующий изгиб к диагональному участку у шкафа', () => {
  const points = [{ x: 0, y: 0, z: 1000 }, { x: 200, y: 100, z: 1000 }];
  const built = {
    floors: [{ schemeId: 's', originMm: { x: 0, y: 0 } }],
    nodes: [{ id: 'a', schemeId: 's', position: { xMm: 0, yMm: 0 } }, { id: 'b', schemeId: 's', position: { xMm: 200, yMm: 100 } }],
    segments: [{ id: '1', schemeId: 's', toSchemeId: 's', fromNodeId: 'a', toNodeId: 'b', points }], obstacles: [], problems: [],
  };
  const cables = [{ id: 'wire', systems: ['power'], walk: [{ segmentId: '1' }] }];
  const items = routingPlanItems(built, cables, 's', null, [], null, null, { firstLegNodeIds: new Set(['a']) });
  assert.deepEqual(items.segments[0].points, points, 'ось совпадает с сохранённой геометрией');
});

test('план в режиме раскладки получает линии кабелей с дугами, а не поучастковые сдвиги', () => {
  const project = bentCable();
  const built = geometry.buildRoutingGeometry(project);
  const laid = routingLaidCablePaths(project, built, { auto: true });
  const items = routingPlanItems(built, [{ ...project.routingCables[0], systems: ['power'], status: 'connected', walk: project.routingCables[0].walk }], project.schemes[0].id, null, null, routingAutoLayoutMap(project, built), laid);
  assert.equal(items.cablePaths.length, 1, 'кабель рисуется своей линией');
  assert.ok(items.cablePaths[0].pieces.every(piece => piece.points.length >= 2));
  assert.ok(items.cablePaths[0].pieces.flatMap(piece => piece.points).length > 5, 'дуга на повороте присутствует');
  assert.ok(items.cablePaths[0].pieces.some(piece => piece.schemeId === project.schemes[0].id));
});

import { hitRoutingPlan } from '../src/routing/render.js';

test('клик по разведённой линии выбирает ближайший кабель, а не первого по списку', () => {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  const pos = (x, y) => ({ xMm: x, yMm: y, zRef: 'floor', offsetMm: 1000 });
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(3000, 0) }] }).project;
  project = model.createRoutingLine(project, { label: 'Сигнал', system: 'signal',
    source: { label: 'Модуль', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Датчик', schemeId, position: pos(3000, 0) }] }).project;
  const [first, second] = project.routingCables;
  const shared = project.routingSegments.find(segment => first.walk[0].segmentId === segment.id);
  // Оба кабеля идут по одному физическому участку — как общая магистраль.
  project = model.applyRoutingPatch(project, { put: {
    routingCables: [
      { ...first, layout: { diameterMm: 10 } },
      { ...second, layout: { diameterMm: 6 }, from: { ...first.from }, to: { ...first.to }, walk: [{ segmentId: shared.id, reverse: false }] },
    ],
    routingSegments: [{ ...shared, layout: { widthMm: 40, side: 'left', rows: [[first.id, second.id]] } }],
  } }).project;
  const built = geometry.buildRoutingGeometry(project);
  const laid = routingLaidCablePaths(project, built, { auto: true });
  const cables = project.routingCables.map(cable => ({ ...cable, systems: [cable.roles[0] ? (project.routingLines.find(line => line.id === cable.roles[0].lineId)?.system || 'power') : 'power'], status: cable.status, walk: cable.walk }));
  const items = routingPlanItems(built, cables, schemeId, null, null, routingAutoLayoutMap(project, built), laid);
  const view = { offsetX: 0, offsetY: 0, zoom: 1 };
  const hitSecond = hitRoutingPlan(items, { x: 1500, y: 13 }, view);
  assert.equal(hitSecond.cableIds[0], second.id, 'клик по линии второго кабеля (смещение 13 мм) выбирает его');
  const hitFirst = hitRoutingPlan(items, { x: 1500, y: 4 }, view);
  assert.equal(hitFirst.cableIds[0], first.id, 'клик по линии первого кабеля выбирает его');
});

test('спуск по стене не собирает пучок в точку: смещение продолжается с потолка', () => {
  // Спуск от щита вниз по стене, затем горизонталь по потолку.
  const edges = [
    [{ x: 100, y: 100, z: 1600 }, { x: 100, y: 100, z: 1000 }, 13],
    [{ x: 100, y: 100, z: 1000 }, { x: 400, y: 100, z: 1000 }, 13],
  ];
  const points = routingOffsetPolyline(edges);
  assert.equal(points.length, 3, 'вертикаль и горизонталь одной полилинией');
  assert.ok(Math.abs(points[0].y - 113) < 1e-6, 'смещение 13 мм и на стене: ' + JSON.stringify(points[0]));
  assert.ok(Math.abs(points[1].y - 113) < 1e-6 && Math.abs(points[2].y - 113) < 1e-6, 'горизонталь продолжает ту же линию пучка');
  assert.equal(points[0].z, 1600);
  assert.equal(points[2].z, 1000);
  assert.ok(Math.abs(points[2].x - 400) < 1e-6);
});

test('после спуска смена места в пучке не строит дугу без направления', () => {
  // Первое ребро — спуск по стене (в плане нулевой длины), у следующего
  // ребра другое место в пучке: дугу вокруг вершины строить не из чего.
  const edges = [
    [{ x: 100, y: 100, z: 1600 }, { x: 100, y: 100, z: 1000 }, 13],
    [{ x: 100, y: 100, z: 1000 }, { x: 400, y: 100, z: 1000 }, 26],
  ];
  const points = routingOffsetPolyline(edges);
  assert.ok(points.length >= 3);
  for (const point of points) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), 'координата без NaN: ' + JSON.stringify(point));
  assert.ok(Math.abs(points.at(-1).y - 126) < 1e-6);
});

test('разворот участка сохраняет физическую сторону полосы', () => {
  const geometry = { segments: [{ id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'a', toNodeId: 'b',
    points: [{ x: 0, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }], lengthMm: 1000 }] };
  const project = reverse => ({ routingSegments: [{ id: '1', fromNodeId: 'a', toNodeId: 'b', layout: { rows: [['1']], gapMm: 0, side: 'left' } }],
    routingCables: [{ id: '1', walk: [{ segmentId: '1', ...(reverse ? { reverse: true } : {}) }], profileSnapshot: { data: { diameterMm: 10 } } }] });
  const forward = routingLaidCablePath(project(false), '1', geometry);
  const backward = routingLaidCablePath(project(true), '1', geometry);
  assert.equal(Math.round(forward.points[0].y), 5, 'прямой ход — слева от оси');
  assert.equal(Math.round(backward.points.at(-1).y), 5, 'обратный ход по тому же участку — та же физическая сторона, а не зеркальная');
});

test('первый спуск у щита начинается в узле: выход из шкафа, а не сбоку', () => {
  const geometry = { segments: [
    { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 1000, y: 1000, z: 1600 }, { x: 1000, y: 1000, z: 1000 }], lengthMm: 600 },
    { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 1000, y: 1000, z: 1000 }, { x: 2000, y: 1000, z: 1000 }], lengthMm: 1000 },
  ] };
  const layout = { rows: [['1', '2']], gapMm: 0, side: 'left' };
  const project = { routingSegments: [
      { id: '1', fromNodeId: 'a', toNodeId: 'b', layout },
      { id: '2', fromNodeId: 'b', toNodeId: 'c', layout: { ...layout, widthMm: 30 } },
    ], routingCables: [
      { id: '1', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
      { id: '2', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
    ] };
  const first = routingLaidCablePath(project, '1', geometry);
  const second = routingLaidCablePath(project, '2', geometry);
  assert.ok(Math.abs(first.points[0].y - 1000) < 1e-6 && Math.abs(first.points[0].x - 1000) < 1e-6, 'первый кабель начинается в узле: ' + JSON.stringify(first.points[0]));
  assert.ok(Math.abs(second.points[0].y - 1000) < 1e-6, 'второй кабель тоже начинается в узле, а не сбоку от шкафа');
  assert.ok(first.points.some(point => Math.abs(point.y - 1005) < 1e-6) && second.points.some(point => Math.abs(point.y - 1015) < 1e-6), 'веер начинается после выхода, на потолке');
});

test('прямой коридор держит место кабеля на всех участках', () => {
  const geometry = { segments: [
    { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }], lengthMm: 1000 },
    { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 1000, y: 0, z: 1000 }, { x: 2000, y: 0, z: 1000 }], lengthMm: 1000 },
  ] };
  const project = { routingSegments: [
      { id: '1', fromNodeId: 'a', toNodeId: 'b' },
      { id: '2', fromNodeId: 'b', toNodeId: 'c' },
    ], routingCables: [
      { id: '1', label: 'К-1', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
      { id: '2', label: 'К-2', walk: [{ segmentId: '1' }], profileSnapshot: { data: { diameterMm: 10 } } },
    ] };
  const first = routingAutoLayout(project, '1', geometry);
  const second = routingAutoLayout(project, '2', geometry);
  assert.equal(first.offsets.get('1').offsetMm, second.offsets.get('1').offsetMm, 'на прямом продолжении кабель не меняет место в пучке');
  assert.equal(second.offsets.size, 1, 'второй участок раскладывает только свой кабель');
});

test('автоматический общий коридор сохраняет кабели одного источника вместе', () => {
  const project = { routingSegments: [
    { id: 'a', fromNodeId: 'sourceA', toNodeId: 'join' },
    { id: 'b', fromNodeId: 'sourceB', toNodeId: 'join' },
    { id: 'common', fromNodeId: 'join', toNodeId: 'end' },
  ], routingCables: [
    ['1', 'sourceB', 'b'], ['2', 'sourceA', 'a'], ['3', 'sourceB', 'b'], ['4', 'sourceA', 'a'], ['6', 'sourceA', 'a'],
  ].map(([id, source, first]) => ({ id, label: id, from: { nodeId: source }, layout: { diameterMm: 10 },
    walk: [{ segmentId: first }, { segmentId: 'common' }] })) };
  const geometry = { segments: [
    { id: 'a', schemeId: 's', toSchemeId: 's', fromNodeId: 'sourceA', toNodeId: 'join', points: [{ x: 0, y: -100, z: 0 }, { x: 0, y: 0, z: 0 }] },
    { id: 'b', schemeId: 's', toSchemeId: 's', fromNodeId: 'sourceB', toNodeId: 'join', points: [{ x: 0, y: 100, z: 0 }, { x: 0, y: 0, z: 0 }] },
    { id: 'common', schemeId: 's', toSchemeId: 's', fromNodeId: 'join', toNodeId: 'end', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] },
  ] };
  const rows = routingAutoLayout(project, 'common', geometry).rows[0];
  const sources = rows.map(id => project.routingCables.find(cable => cable.id === id).from.nodeId);
  assert.equal(sources.filter((source, index) => index && source !== sources[index - 1]).length, 1, 'пучки источников не перемешаны');
});

test('общий коридор не перемешивает системы разных модулей одного щита', () => {
  const project = { routingLines: [{ id: 'power', system: 'power' }, { id: 'dali', system: 'dali' }], routingSegments: [
    { id: 'a', fromNodeId: 'moduleA', toNodeId: 'join' },
    { id: 'b', fromNodeId: 'moduleB', toNodeId: 'join' },
    { id: 'common', fromNodeId: 'join', toNodeId: 'end' },
  ], routingCables: [
    ['1', 'moduleA', 'a', 'dali'], ['2', 'moduleA', 'a', 'power'], ['3', 'moduleA', 'a', 'dali'],
    ['4', 'moduleB', 'b', 'power'], ['6', 'moduleB', 'b', 'power'],
  ].map(([id, source, first, system]) => ({ id, label: id, from: { nodeId: source }, roles: [{ lineId: system }], layout: { diameterMm: 10 },
    walk: [{ segmentId: first }, { segmentId: 'common' }] })) };
  const geometry = { segments: [
    { id: 'a', schemeId: 's', toSchemeId: 's', fromNodeId: 'moduleA', toNodeId: 'join', points: [{ x: 0, y: -100, z: 0 }, { x: 0, y: 0, z: 0 }] },
    { id: 'b', schemeId: 's', toSchemeId: 's', fromNodeId: 'moduleB', toNodeId: 'join', points: [{ x: 0, y: 100, z: 0 }, { x: 0, y: 0, z: 0 }] },
    { id: 'common', schemeId: 's', toSchemeId: 's', fromNodeId: 'join', toNodeId: 'end', points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] },
  ] };
  const row = routingAutoLayout(project, 'common', geometry).rows[0];
  const kinds = row.map(id => project.routingCables.find(cable => cable.id === id).roles[0].lineId);
  assert.equal(kinds.filter((kind, index) => index && kind !== kinds[index - 1]).length, 1, 'одинаковые системы идут соседними полосами');
});

test('совпадающие в плане коридоры на разных высотах раскладываются независимо', () => {
  const project = { routingSegments: [
    { id: 'low', fromNodeId: 'a', toNodeId: 'b' }, { id: 'high', fromNodeId: 'c', toNodeId: 'd' },
  ], routingCables: [
    { id: '1', layout: { diameterMm: 10 }, walk: [{ segmentId: 'low' }] },
    { id: '2', layout: { diameterMm: 10 }, walk: [{ segmentId: 'high' }] },
  ] };
  const geometry = { segments: [
    { id: 'low', schemeId: 's', toSchemeId: 's', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 2740 }, { x: 1000, y: 0, z: 2740 }] },
    { id: 'high', schemeId: 's', toSchemeId: 's', fromNodeId: 'c', toNodeId: 'd', points: [{ x: 0, y: 0, z: 2770 }, { x: 1000, y: 0, z: 2770 }] },
  ] };
  assert.equal(routingAutoLayout(project, 'low', geometry).offsets.get('1').offsetMm, 5);
  assert.equal(routingAutoLayout(project, 'high', geometry).offsets.get('2').offsetMm, 5, 'верхняя полоса не занимает ширину нижней');
});

test('поворот по своей линии не заворачивает кабель назад на коротком участке', () => {
  const edges = [
    [{ x: 4650, y: 200, z: 2770 }, { x: 4650, y: -1200, z: 2770 }, 471],
    [{ x: 4650, y: -1200, z: 2770 }, { x: 4750, y: -1200, z: 2770 }, -99],
    [{ x: 4750, y: -1200, z: 2770 }, { x: 5150, y: -1200, z: 2770 }, -99],
    [{ x: 5150, y: -1200, z: 2770 }, { x: 5150, y: -2020, z: 2770 }, -99],
  ];
  const points = routingOffsetPolyline(edges);
  for (let i = 2; i < points.length; i += 1) {
    const a = points[i - 2], b = points[i - 1], c = points[i];
    const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - b.x, y: c.y - b.y };
    const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y);
    if (lu < 1e-6 || lv < 1e-6) continue;
    const dot = (u.x * v.x + u.y * v.y) / (lu * lv);
    assert.ok(dot > -0.5, 'путь не разворачивается назад: ' + i + ' ' + JSON.stringify([a, b, c]));
  }
  const end = points.at(-1);
  assert.ok(Math.abs(end.x - 5051) < 1 && Math.abs(end.y - (-2020)) < 1, 'кабель выходит на свою линию и идёт вниз');
});

test('радиус изгиба кабеля не даёт дуге быть круче паспорта', () => {
  // Отвод из пучка: смещение 13 мм, паспортный радиус изгиба 60 мм.
  const edges = [
    [{ x: 100, y: 100, z: 1000 }, { x: 300, y: 100, z: 1000 }, 13, 60],
    [{ x: 300, y: 100, z: 1000 }, { x: 300, y: 300, z: 1000 }, 0, 60],
  ];
  const points = routingOffsetPolyline(edges);
  const vertex = { x: 300, y:100 };
  const maxR = Math.max(...points.map(p => Math.hypot(p.x - vertex.x, p.y - vertex.y)));
  assert.ok(maxR >= 59, 'дуга отвода держит радиус изгиба 60 мм, а не сходится к оси: ' + maxR);
  const last = points.at(-1);
  assert.ok(Math.abs(last.x - 300) < 60.1 && Math.abs(last.y - 300) < 1e-6, 'отвод выходит на ось повернувшего участка');
});

test('когда короткие стороны не позволяют показать паспортный радиус, это не скрывается', () => {
  const problems = [];
  routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 20, y: 0, z: 1000 }, 0, 60],
    [{ x: 20, y: 0, z: 1000 }, { x: 20, y: 20, z: 1000 }, 0, 60],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].requiredMm, 60);
  assert.ok(problems[0].drawnMm < 60);
  assert.deepEqual(problems[0].point, { x: 20, y: 0, z: 1000 });
});

test('одиночный поворот использует всю доступную длину, а не половину', () => {
  const problems = [];
  routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 20, y: 0, z: 1000 }, 0, 10],
    [{ x: 20, y: 0, z: 1000 }, { x: 20, y: 20, z: 1000 }, 0, 10],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.equal(problems.length, 0, 'радиус 10 мм помещается на двух сторонах по 20 мм');
});

test('на соседних поворотах заданные радиусы важнее декоративного скругления', () => {
  const problems = [];
  routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 200, y: 0, z: 1000 }, 0, 80],
    [{ x: 200, y: 0, z: 1000 }, { x: 200, y: 90, z: 1000 }, 0, 10],
    [{ x: 200, y: 90, z: 1000 }, { x: 400, y: 90, z: 1000 }, 0, 10],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.equal(problems.length, 0, 'два радиуса 80 и 10 мм помещаются на участке 90 мм');
});

test('смена полосы на прямом участке выполняется плавным S-изгибом заданного радиуса', () => {
  const problems = [];
  const points = routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 500, y: 0, z: 1000 }, 0, 60],
    [{ x: 500, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }, 40, 60],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.equal(problems.length, 0, 'места на прямой достаточно для радиуса 60 мм');
  assert.ok(points.length > 10, 'переход состоит из плавных дуг');
  for (let i = 1; i < points.length; i++) {
    assert.ok(points[i].x >= points[i - 1].x - 1e-6, 'нет возврата назад по трассе');
    assert.ok(points[i].y >= points[i - 1].y - 1e-6, 'нет обратной смены полосы');
  }
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b, c] = points.slice(i - 1, i + 2);
    const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (cross < 1e-6) continue;
    const radius = Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(b.x - c.x, b.y - c.y) * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
    assert.ok(radius >= 59.9, 'показанный радиус не меньше 60 мм');
  }
});

test('широкий переход в обратную сторону сохраняет радиус и не разворачивается', () => {
  const problems = [];
  const points = routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 500, y: 0, z: 1000 }, 100, 60],
    [{ x: 500, y: 0, z: 1000 }, { x: 1000, y: 0, z: 1000 }, -80, 60],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.equal(problems.length, 0);
  for (let i = 1; i < points.length; i++) {
    assert.ok(points[i].x >= points[i - 1].x - 1e-6);
    assert.ok(points[i].y <= points[i - 1].y + 1e-6);
  }
  assert.equal(points.at(-1).y, -80);
  for (let i = 1; i + 1 < points.length; i++) {
    const [a, b, c] = points.slice(i - 1, i + 2);
    const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
    if (cross < 1e-6) continue;
    const radius = Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(b.x - c.x, b.y - c.y) * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
    assert.ok(radius >= 59.9, 'радиус не уменьшается на прямом участке между дугами');
  }
});

test('для короткого участка не придумывается S-переход за его концами', () => {
  const problems = [];
  const points = routingOffsetPolyline([
    [{ x: 0, y: 0, z: 1000 }, { x: 20, y: 0, z: 1000 }, 0, 60],
    [{ x: 20, y: 0, z: 1000 }, { x: 40, y: 0, z: 1000 }, 40, 60],
  ], { onBendProblem: problem => problems.push(problem) });
  assert.ok(problems.length, 'недостаточный радиус отмечен');
  assert.ok(points.every(point => point.x >= -1e-6 && point.x <= 40 + 1e-6));
});

test('диагностика кабеля учитывает радиус по внутренней кромке и его диаметр', () => {
  const project = { routingSegments: [{ id: '1' }, { id: '2' }], routingCables: [{ id: 'wire',
    layout: { diameterMm: 20, bendRadiusMm: 60, bendBasis: 'inner' }, walk: [{ segmentId: '1' }, { segmentId: '2' }] }] };
  const geometry = { segments: [
    { id: '1', schemeId: 's', toSchemeId: 's', points: [{ x: 0, y: 0, z: 1000 }, { x: 20, y: 0, z: 1000 }] },
    { id: '2', schemeId: 's', toSchemeId: 's', points: [{ x: 20, y: 0, z: 1000 }, { x: 20, y: 20, z: 1000 }] },
  ] };
  const path = routingLaidCablePath(project, 'wire', geometry);
  assert.ok(Array.isArray(path.bendProblems), 'путь должен сообщать проблемы изгиба');
  assert.ok(path.bendProblems.some(problem => problem.requiredMm === 70 && problem.drawnMm < 70));
  assert.ok(path.bendProblems.every(problem => problem.schemeId === 's'));
});

test('предварительный изгиб с недостаточным радиусом адресуется кабелю и месту на плане', () => {
  const project = { routingSegments: [{ id: '1' }, { id: '2' }], routingCables: [{ id: 'wire',
    layout: { diameterMm: 20, bendRadiusMm: 60, bendBasis: 'axis' }, walk: [{ segmentId: '1' }, { segmentId: '2' }] }] };
  const geometry = { floors: [{ schemeId: 's', originMm: { x: 100, y: 200 } }], segments: [
    { id: '1', schemeId: 's', toSchemeId: 's', points: [{ x: 100, y: 200, z: 1000 }, { x: 120, y: 200, z: 1000 }] },
    { id: '2', schemeId: 's', toSchemeId: 's', points: [{ x: 120, y: 200, z: 1000 }, { x: 120, y: 220, z: 1000 }] },
  ] };
  assert.equal(typeof layoutPreview.routingPreviewBendProblems, 'function');
  const issues = layoutPreview.routingPreviewBendProblems(project, geometry);
  assert.ok(issues.length);
  assert.equal(issues[0].severity, 'incomplete');
  assert.deepEqual(issues[0].refs, [{ collection: 'routingCables', id: 'wire' }]);
  assert.equal(issues[0].target.schemeId, 's');
  assert.ok(issues[0].evidence.drawnMm < issues[0].evidence.requiredMm);
  assert.ok(presentation.routingIssuePlanMarkers(issues, geometry, 's').length, 'предварительное место доступно на плане');
});
