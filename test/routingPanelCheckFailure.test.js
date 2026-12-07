import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Исполняем именно замыкание панели, включая повторный render из callback.
// DOM и тяжёлая геометрия для проверки жизненного цикла запроса не нужны.
const source = readFileSync(new URL('../src/panels/routing.js', import.meta.url), 'utf8');
const start = source.indexOf('  let checksProject = null;');
const end = source.indexOf('  function cancelChecks()', start);
const create = new Function('routingCheckRequest', 'routingCheckCached', 'getState', 'render',
  source.slice(start, end) + '\nreturn ensureChecks;');

for (const sync of [true, false]) test(`отказ worker (${sync ? 'сразу' : 'позже'}) не перезапускает проверку из render`, () => {
  let current = {}, calls = 0, renders = 0, pending;
  const request = (_project, _geometry, callback) => {
    calls++;
    assert.ok(calls < 5, 'запросы не должны рекурсивно повторяться');
    if (sync) callback({ error: 'worker' }); else pending = callback;
  };
  const ensure = create(request, () => null, () => ({ project: current }), () => { renders++; ensure(current); });
  ensure(current);
  if (!sync) pending({ error: 'worker' });
  for (let i = 0; i < 10; i++) ensure(current);
  assert.equal(calls, 1);
  assert.equal(renders, 1);
  current = {};
  ensure(current);
  assert.equal(calls, 2, 'новая редакция может получить свой результат');
});

test('успешный ответ сохраняется при повторном render', () => {
  const project = {}, issues = [{ code: 'reference' }];
  let calls = 0, pending;
  const ensure = create((_p, _g, callback) => { calls++; pending = callback; }, () => null,
    () => ({ project }), () => ensure(project));
  ensure(project);
  pending({ issues });
  assert.equal(ensure(project), issues);
  assert.equal(calls, 1);
});
