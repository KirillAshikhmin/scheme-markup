import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';

const pos = (xMm, yMm, offsetMm = 1000) => ({ xMm, yMm, zRef: 'floor', offsetMm });

function lines(second) {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 1000) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(6000, 1000) }] }).project;
  project = model.createRoutingLine(project, { label: 'Сигнал', system: 'signal',
    source: { label: 'Модуль', schemeId, position: pos(second.source.x, second.source.y) },
    recipients: [{ label: 'Датчик', schemeId, position: pos(second.to.x, second.to.y) }] }).project;
  const [powerCable, signalCable] = project.routingCables;
  const powerSegment = project.routingSegments.find(segment => segment.id === powerCable.walk[0].segmentId);
  const signalSegment = project.routingSegments.find(segment => segment.id === signalCable.walk[0].segmentId);
  // Диаметр силового — проектное значение, сигнального — паспорт. Оба кабеля
  // стоят в своих пучках: 5 мм и 3 мм от оси.
  project = model.applyRoutingPatch(project, {
    settings: { systemDistanceMm: 300 },
    put: {
      routingCables: [
        { ...powerCable, layout: { diameterMm: 10, source: 'Замер' } },
        { ...signalCable, profileSnapshot: { data: { diameterMm: 6 } } },
      ],
      routingSegments: [
        { ...powerSegment, layout: { widthMm: 40, gapMm: 0, side: 'left', rows: [[powerCable.id]] } },
        { ...signalSegment, layout: { widthMm: 40, gapMm: 0, side: 'left', rows: [[signalCable.id]] } },
      ],
    },
  }).project;
  return project;
}

test('пересечение: физический зазор считается по диаметрам и месту в пучке', () => {
  const project = lines({ source: { x: 3000, y: -2000 }, to: { x: 3000, y: 4000 } });
  const issue = geometry.buildRoutingGeometry(project).problems.find(problem => problem.code === 'distanceCrossing');
  assert.ok(issue);
  assert.equal(issue.evidence.kind, 'crossing');
  assert.deepEqual(issue.evidence.cableDiametersMm, [10, 6]);
  assert.deepEqual(issue.evidence.bundleOffsetMm, [5, 3]);
  assert.equal(issue.evidence.clearanceMm, -8, 'оси пересекаются, зазор отрицателен на два радиуса');
});

test('параллельно: место в пучке меняет фактическое расстояние и зазор', () => {
  const project = lines({ source: { x: 0, y: 1200 }, to: { x: 6000, y: 1200 } });
  const issue = geometry.buildRoutingGeometry(project).problems.find(problem => problem.code === 'systemDistance');
  assert.ok(issue);
  assert.equal(issue.evidence.kind, 'parallel');
  assert.equal(issue.evidence.distanceMm, 200, 'по осям — 200 мм');
  assert.equal(issue.evidence.laidDistanceMm, 198, 'оба кабеля сдвинуты в свою сторону пучка');
  assert.equal(issue.evidence.clearanceMm, 190, '198 минус радиусы 5 и 3');
});

test('пересечение: без диаметров зазор не выдумывается', () => {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 1000) },
    recipients: [{ label: 'Нагрузка', schemeId, position: pos(6000, 1000) }] }).project;
  project = model.createRoutingLine(project, { label: 'Сигнал', system: 'signal',
    source: { label: 'Модуль', schemeId, position: pos(3000, -2000) },
    recipients: [{ label: 'Датчик', schemeId, position: pos(3000, 4000) }] }).project;
  project = model.applyRoutingPatch(project, { settings: { systemDistanceMm: 300 } }).project;
  const issue = geometry.buildRoutingGeometry(project).problems.find(problem => problem.code === 'distanceCrossing');
  assert.ok(issue);
  assert.equal(issue.evidence.clearanceMm, undefined, 'неизвестный диаметр не заменяется нулём');
  assert.deepEqual(issue.evidence.cableDiametersMm, [null, null], 'место для диаметров названо, но не заполнено догадкой');
});

test('зазор учитывает фактический старт и переход к полосе на всей сохранённой трассе',async()=>{
  const { routingEditPatch } = await import('../src/routing/editing.js');
  const p = lines({source:{x:0,y:800},to:{x:6000,y:800}});
  const edit = routingEditPatch(p,{kind:'insertBend',segmentId:p.routingCables[0].walk[0].segmentId,position:pos(3000,1000)});
  const q = model.applyRoutingPatch(p,edit.patch).project;
  const item = geometry.buildRoutingGeometry(q).problems.find(issue=>issue.code==='systemDistance');
  assert.equal(item.evidence.distanceMm,200);
  assert.equal(item.evidence.clearanceMm,189,'начало силовой трассы на оси, у сигнальной +3 мм, радиусы 5 и 3 мм');
});
