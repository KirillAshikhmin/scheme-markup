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
import { routingLaidCablePath, routingLayoutOrderProposal, routingAutoLayout, routingAutoLayoutMap, routingLaidCablePaths, routingOffsetPolyline } from '../src/routing/layout.js';
import { routingEditPatch } from '../src/routing/editing.js';
import { buildCalculationInput } from '../src/routing/calculations.js';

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

test('индивидуальная ось: на повороте кабель в пучке идёт длиннее общей оси', () => {
  const project = bentCable();
  const laid = routingLaidCablePath(project, project.routingCables[0].id, geometry.buildRoutingGeometry(project));
  assert.equal(laid.laid, true);
  assert.ok(Math.abs(laid.axisLengthMm - 6000) < 1e-6, 'ось — два катета по 3000');
  assert.ok(laid.lengthMm > laid.axisLengthMm, 'переход на повороте длиннее вершины');
  assert.ok(Math.abs(laid.lengthMm - (6000 + Math.PI * 5 / 2)) < 0.05, 'угол скруглён дугой радиуса смещения: π·5/2 (хорды 10° дают доли миллиметра)');
  assert.equal(Math.round(laid.points[0].y), 5, 'первый участок сдвинут в сторону пучка');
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
