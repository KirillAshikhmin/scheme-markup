import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoutingView } from '../src/routing/presentation.js';
import { validateRouting } from '../src/routing/checks.js';

const project = () => ({
  id: 'p', schemes: [{ id: '1', name: 'Этаж', width: 1000, height: 1000 }], marks: [], markTypes: [],
  routingNodes: [], routingSegments: [], routingLines: [], routingConstraints: [], routingProfiles: [], routingSettings: {},
  routingCables: [{ id: '1', status: 'connected', from: { nodeId: '9', portId: '9' }, to: { nodeId: '8', portId: '8' }, walk: [], roles: [] }],
});

test('отложенная проверка: план строится сразу, замечаний ещё нет', () => {
  const view = buildRoutingView(project(), null, { deferChecks: true });
  assert.equal(view.checks.geometry.state, 'pending');
  assert.equal(view.problems.length, 0);
  assert.ok(view.cables.length, 'кабели доступны до расчёта');
});

test('отложенная проверка: готовый результат подставляется без повторного расчёта', () => {
  const p = project();
  const issues = validateRouting(p);
  const view = buildRoutingView(p, null, { validateResults: issues });
  assert.ok(view.problems.some(problem => problem.code === 'reference'));
  assert.notEqual(view.checks.geometry.state, 'pending');
});

test('синхронный путь экспорта по-прежнему возвращает замечания', () => {
  const view = buildRoutingView(project());
  assert.ok(view.problems.some(problem => problem.code === 'reference'));
});
