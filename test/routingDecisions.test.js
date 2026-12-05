import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';
import * as presentation from '../src/routing/presentation.js';
import { routingDecisionStamp } from '../src/routing/model.js';
import { routingEditPatch } from '../src/routing/editing.js';

const pos = (xMm, yMm, offsetMm = 1000) => ({ xMm, yMm, zRef: 'floor', offsetMm });

// Пара кабелей, идущих по одной оси: силовой и слаботочный. Правило пары
// систем запрещает общий путь — ровно случай общей штробы.
function sharedFixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const schemeId = made.scheme.id;
  let project = model.createRoutingLine(made.project, { label: 'Нагреватель', system: 'power',
    source: { label: 'Щит', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Тёплый пол', schemeId, position: pos(3000, 0) }] }).project;
  const bent = routingEditPatch(project, { kind: 'insertBend', segmentId: project.routingSegments.at(-1).id, position: pos(1500, 0) });
  project = model.applyRoutingPatch(project, bent.patch).project;
  project = model.createRoutingLine(project, { label: 'NTC', system: 'signal',
    source: { label: 'Датчик', schemeId, position: pos(0, 0) },
    recipients: [{ label: 'Регулятор', schemeId, position: pos(3000, 0) }] }).project;
  project = model.applyRoutingPatch(project, { settings: { separationRules: [{ systems: ['power', 'signal'], distanceMm: 300, sharedPath: 'forbidden', sharedCable: 'unknown', source: 'СП 256', status: 'verified' }] } }).project;
  const [first, second] = project.routingCables.slice(-2);
  return { project, schemeId, first, second };
}

function decisionFor(project, firstId, secondId, extra = {}) {
  const runs = geometry.routingSharedDecisionRuns(project, firstId, secondId);
  const record = { kind: 'sharedRoute', cableIds: [firstId, secondId],
    segmentIds: [...new Set(runs.flatMap(run => [run.first, run.second]))],
    method: 'separateConduit', separationMm: 20, author: 'Инженер', createdAt: '2026-12-05T00:00:00Z',
    project: { status: 'accepted', at: '2026-12-05T00:00:00Z' },
    installation: { status: 'unknown' }, equipment: { status: 'unknown' }, runs, geometryStamp: '', ...extra };
  record.geometryStamp = routingDecisionStamp(project, record);
  return record;
}

const codes = (project, code) => geometry.buildRoutingGeometry(project).problems.filter(issue => issue.code === code);

test('решение по общему пути закрывает ровно свою пару участков; остальная проверка действует', () => {
  let { project, first, second } = sharedFixture();
  assert.equal(codes(project, 'sharedPathForbidden').length, 1, 'без решения общий путь запрещён');
  const runs = geometry.routingSharedDecisionRuns(project, first.id, second.id);
  assert.equal(runs.length, 2, 'совпадают два участка силового кабеля с одним слаботочным');
  // Решение только на первую пару участков — второй совпадающий участок
  // остаётся конфликтом: решение локально и за свои границы не отвечает.
  const partial = model.applyRoutingPatch(project, { put: { routingDecisions: [decisionFor(project, first.id, second.id, { segmentIds: [runs[0].first, runs[0].second] })] } });
  assert.deepEqual(partial.problems, []);
  assert.equal(codes(partial.project, 'sharedPathForbidden').length, 1, 'участок вне решения по-прежнему запрещён');
  // Полное решение закрывает общий путь обоих участков.
  const accepted = model.applyRoutingPatch(project, { put: { routingDecisions: [decisionFor(project, first.id, second.id)] } }).project;
  assert.equal(codes(accepted, 'sharedPathForbidden').length, 0);
  assert.equal(codes(accepted, 'decisionStale').length, 0);
  // Третий кабель рядом с силовым — не участник решения и проверяется как прежде.
  const near = model.createRoutingLine(accepted, { label: 'Сигнал 2', system: 'signal',
    source: { label: 'Модуль', schemeId: accepted.schemes[0].id, position: pos(0, 200) },
    recipients: [{ label: 'Вход', schemeId: accepted.schemes[0].id, position: pos(3000, 200) }] }).project;
  assert.equal(codes(near, 'systemDistance').length > 0, true, 'вне решения правила разделения действуют полностью');
});

test('изменение маршрута требует повторной проверки решения, а конфликт возвращается', () => {
  const { project, first, second } = sharedFixture();
  const accepted = model.applyRoutingPatch(project, { put: { routingDecisions: [decisionFor(project, first.id, second.id)] } }).project;
  assert.equal(codes(accepted, 'sharedPathForbidden').length, 0);
  const moved = model.applyRoutingPatch(accepted, routingEditPatch(accepted, { kind: 'movePoint', nodeId: second.to.nodeId, xMm: 2500, yMm: 0 }).patch).project;
  const stale = codes(moved, 'decisionStale');
  assert.equal(stale.length, 1, 'правка маршрута делает решение устаревшим');
  assert.ok(stale[0].refs.some(ref => ref.collection === 'routingDecisions'));
  assert.equal(codes(moved, 'sharedPathForbidden').length, 1, 'устаревшее решение ничего не закрывает');
  const again = model.applyRoutingPatch(moved, { put: { routingDecisions: [decisionFor(moved, first.id, second.id, { id: accepted.routingDecisions[0].id })] } }).project;
  assert.equal(codes(again, 'decisionStale').length, 0);
  assert.equal(codes(again, 'sharedPathForbidden').length, 0);
});

test('удалённый кабель делает решение недействительным, а не молча закрывает путь', () => {
  const { project, first, second } = sharedFixture();
  const accepted = model.applyRoutingPatch(project, { put: { routingDecisions: [decisionFor(project, first.id, second.id)] } }).project;
  const without = model.applyRoutingPatch(accepted, { remove: { routingCables: [second.id] } }).project;
  assert.equal(codes(without, 'decisionInvalid').length, 1);
  assert.equal(codes(without, 'sharedPathForbidden').length, 0, 'второго кабеля нет — и общего пути нет');
});

test('запись решения проверяется: пара кабелей, участки, способ, автор и границы обязательны', () => {
  const { project, first, second } = sharedFixture();
  const good = decisionFor(project, first.id, second.id);
  const bad = [
    { ...good, cableIds: [first.id] },
    { ...good, cableIds: [first.id, first.id] },
    { ...good, method: 'unknown' },
    { ...good, author: '  ' },
    { ...good, runs: [] },
    { ...good, geometryStamp: '' },
  ];
  for (const record of bad) {
    const result = model.applyRoutingPatch(project, { put: { routingDecisions: [record] } });
    assert.equal(result.changed, false, 'негодная запись не принимается: ' + JSON.stringify(record).slice(0, 120));
  }
  const accepted = model.applyRoutingPatch(project, { put: { routingDecisions: [good] } });
  assert.deepEqual(accepted.problems, []);
  assert.equal(accepted.project.routingDecisions.length, 1);
});

test('решение видно в карточке и на монтажном листе', () => {
  const { project, schemeId, first, second } = sharedFixture();
  const accepted = model.applyRoutingPatch(project, { put: { routingDecisions: [decisionFor(project, first.id, second.id)] } }).project;
  const view = presentation.buildRoutingView(accepted);
  assert.equal(view.decisions.length, 1);
  assert.equal(view.decisions[0].state, 'current');
  assert.equal(view.decisions[0].cableRows.length, 2);
  const pages = presentation.buildRoutingSheets(view, null, { schemes: accepted.schemes, schemeIds: [schemeId] });
  const table = pages.find(page => page.kind === 'routeDecisions');
  assert.ok(table, 'ведомость решений есть в комплекте');
  assert.equal(table.rows.length, 1);
  assert.ok(table.rows[0].some(cell => String(cell).includes('Нагреватель')));
  assert.ok(table.rows[0].some(cell => String(cell).includes('Инженер')));
  assert.equal(table.rows[0].some(cell => String(cell).includes('{')), false, 'подстановка в границах решения не оставляет шаблон');
});
