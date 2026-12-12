import test from 'node:test';
import assert from 'node:assert/strict';
import { routingOffsetPolyline } from '../src/routing/layout.js';

test('расширенный смещениями поперечный участок не стирается как короткий dogleg оси', () => {
  for (let turn = 0; turn < 4; turn++) {
    const rotate = ({ x, y, z }) => {
      for (let i = 0; i < turn; i++) [x, y] = [-y, x];
      return { x, y, z };
    };
    const unrotate = ({ x, y, z }) => {
      for (let i = 0; i < turn; i++) [x, y] = [y, -x];
      return { x: x + 0, y: y + 0, z };
    };
    const vertices = [
      { x: 0, y: 0, z: 2700 },
      { x: 0, y: -210, z: 2700 },
      { x: -240, y: -210, z: 2700 },
      { x: -240, y: -1300, z: 2700 },
    ].map(rotate);
    const issues = [];
    const points = routingOffsetPolyline([
      [vertices[0], vertices[1], 300, 80],
      [vertices[1], vertices[2], 100, 80],
      [vertices[2], vertices[3], 100, 80],
    ], { onBendProblem: problem => issues.push(problem) }).map(unrotate);
    assert.deepEqual(issues, []);
    assert.deepEqual(points[0], { x: 300, y: 0, z: 2700 });
    assert.deepEqual(points.at(-1), { x: -140, y: -1300, z: 2700 });
    assert.ok(points.some((point, i) => i &&
      Math.abs(point.y + 310) < 1e-6 && Math.abs(points[i - 1].y + 310) < 1e-6 &&
      Math.abs(point.x - points[i - 1].x) > 200),
    'реальный поперечный участок остаётся в полосе y=-310, а не на оси y=-210');
  }
});
