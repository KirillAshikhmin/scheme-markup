import test from 'node:test';
import assert from 'node:assert/strict';
import { routingIssueGroups } from '../src/routing/presentation.js';

const distance = (id, point, code = 'distanceCrossing', severity = 'incomplete') => ({
  key: 'routing:' + code + ':' + id, code, severity,
  refs: [{ collection: 'routingCables', id: '1' }, { collection: 'routingCables', id: id }],
  messageKey: 'routing.problems.' + code, args: {},
  evidence: { distanceMm: 50, limitMm: 300, angleDeg: 90, kind: 'crossing', segments: ['10', id], pointMm: point },
});

test('замечания группируются по физическому месту, пары остаются доступными', () => {
  const issues = [distance('2', { x: 1000, y: 1000, z: 2700 }), distance('3', { x: 1100, y: 1050, z: 2700 })];
  const groups = routingIssueGroups(issues);
  assert.equal(groups.length, 1, 'две пары в одном месте — одна группа');
  assert.equal(groups[0].issues.length, 2);
  assert.equal(groups[0].kind, 'place');
  assert.deepEqual(groups[0].issues.map(issue => issue.refs[1].id), ['2', '3']);
});

test('разные места не сливаются, а ошибка стоит выше незавершённости', () => {
  const groups = routingIssueGroups([
    distance('2', { x: 0, y: 0, z: 0 }),
    distance('3', { x: 5000, y: 5000, z: 0 }),
    distance('4', { x: 10000, y: 10000, z: 0 }, 'systemDistance', 'error'),
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups[0].severity, 'error', 'ошибка выше по списку');
  assert.equal(groups[1].issues.length, 1);
  assert.equal(groups[2].issues.length, 1);
});

test('негеометрическое замечание остаётся отдельной строкой и не теряется', () => {
  const groups = routingIssueGroups([{ key: 'row:1', code: 'consumerLoadMissing', severity: 'incomplete', refs: [{ collection: 'marks', id: '2' }] }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].kind, 'row');
  assert.equal(groups[0].issues.length, 1);
});
