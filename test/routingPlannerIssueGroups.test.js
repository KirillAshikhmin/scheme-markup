import test from 'node:test';
import assert from 'node:assert/strict';
import { routingPlannerIssueGroups } from '../src/routing/presentation.js';

const issue = (code, id) => ({ code, key: `routing:${code}:routingSegments:${id}:`, refs: [{ collection: 'routingSegments', id }] });
const project = { routingCables: [
  { id: '1', walk: [{ segmentId: '4' }] },
  { id: '2', walk: [{ segmentId: '4' }, { segmentId: '5' }] },
  { id: '3', walk: [{ segmentId: '4' }] },
] };

test('повторяющиеся предупреждения одного участка объединяются, выбранные кабели остаются доступны', () => {
  const issues = [issue('plannerLocked', '4'), issue('plannerLocked', '4'), issue('plannerLocked', '5')];
  const groups = routingPlannerIssueGroups(project, issues, ['1', '2']);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].issues, issues.slice(0, 2));
  assert.deepEqual(groups[0].cableIds, ['1', '2', '3']);
  assert.deepEqual(groups[0].selectedCableIds, ['1', '2']);
  assert.deepEqual(groups[1].cableIds, ['2']);
});

test('отсутствующее положение показывает и невыбранные кабели; разные причины не объединяются', () => {
  const issues = [issue('plannerObstacleUnknown', '4'), issue('plannerObstacleUnknown', '4'), issue('plannerLocked', '4'),
    { code: 'plannerProfile', key: 'other', refs: [{ collection: 'routingCables', id: '1' }] }];
  const groups = routingPlannerIssueGroups(project, issues, ['1', '2']);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups[0].cableIds, ['1', '2', '3']);
  assert.deepEqual(groups[1].cableIds, ['1', '2', '3']);
  assert.deepEqual(groups[1].selectedCableIds, ['1', '2']);
  assert.deepEqual(groups[2].issues, [issues[3]]);
});

test('разные контексты одного участка не сливаются; явные ссылки на кабели не теряются', () => {
  const first = { ...issue('plannerLocked', '4'), field: 'height', refs: [{ collection: 'routingSegments', id: '4' }, { collection: 'routingCables', id: '9' }] };
  const second = { ...issue('plannerLocked', '4'), field: 'passage' };
  const groups = routingPlannerIssueGroups(project, [first, second], ['1', '9']);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].cableIds, ['1', '2', '3', '9']);
  assert.deepEqual(groups[0].selectedCableIds, ['1', '9']);
  assert.deepEqual(groups[0].issues, [first]);
});
