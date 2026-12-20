import test from 'node:test';
import assert from 'node:assert/strict';
import { routingOffsetBendGeometry } from '../src/routing/offsetGeometry.js';
import { routingOffsetPolyline } from '../src/routing/layout.js';

const point = (x, y, z) => ({ x, y, z });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('оба конца просторного подъёма скругляются в 3D с паспортным радиусом', () => {
  for (const end of [point(1000, 0, 1000), point(0, 1000, 1000), point(0, -1000, 1000)]) {
    for (const reverse of [false, true]) {
      const a = point(-1000, 0, 0), b = point(0, 0, 0), c = point(0, 0, 1000);
      const direct = [[a, b, 0, 80], [b, c, 0, 80], [c, end, 0, 80]];
      const edges = reverse ? direct.toReversed().map(([a, b, offset, minimum]) => [b, a, -offset, minimum]) : direct;
      const before = structuredClone(edges), problems = [], bends = [];
      const points = routingOffsetPolyline(edges, {
        onBendProblem: problem => problems.push(problem), onBend: bend => bends.push(bend),
      });
      assert.deepEqual(problems, []);
      assert.deepEqual(edges, before);
      assert.equal(bends.length, 2);
      assert.ok(bends.every(b => b.spatial && b.radiusMm === 80));
      assert.ok(points.some(p => p.z > 0 && p.z < 80), 'настоящая нижняя дуга по высоте');
      assert.ok(points.some(p => p.z > 920 && p.z < 1000), 'настоящая верхняя дуга по высоте');
      assert.deepEqual(points[0], reverse ? end : a);
      assert.deepEqual(points.at(-1), reverse ? a : end);
      assert.ok(points.every(p => [p.x, p.y, p.z].every(Number.isFinite)));
      for (const bend of bends) {
        const from = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, bend.point[axis] - bend.inDir[axis] * 80]));
        const center = Object.fromEntries(['x', 'y', 'z'].map(axis => [axis, from[axis] + bend.outDir[axis] * 80]));
        const arc = points.filter(p => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z) < 80.000001);
        assert.ok(arc.length >= 10);
        for (const p of arc) close(Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z), 80);
      }
    }
  }
});

test('короткая вертикаль не скругляется ценой уменьшения паспортного радиуса', () => {
  const edges = [[point(-1000, 0, 0), point(0, 0, 0), 0, 80],
    [point(0, 0, 0), point(0, 0, 100), 0, 80],
    [point(0, 0, 100), point(1000, 0, 100), 0, 80]];
  const problems = [], bends = [];
  routingOffsetPolyline(edges, { onBendProblem: p => problems.push(p), onBend: b => bends.push(b) });
  assert.equal(problems.length, 2);
  assert.ok(problems.every(p => p.reason === 'spatialBend' && p.requiredMm === 80 && p.drawnMm === 0));
  assert.deepEqual(bends, []);
});

test('пространственный и плоский изгиб не расходуют одну прямую дважды', () => {
  const edges = [[point(0, 0, 0), point(0, 0, 1000), 0, 80],
    [point(0, 0, 1000), point(100, 0, 1000), 0, 80],
    [point(100, 0, 1000), point(100, 1000, 1000), 0, 80]];
  const problems = [], bends = [];
  routingOffsetPolyline(edges, { onBendProblem: p => problems.push(p), onBend: b => bends.push(b) });
  assert.equal(bends.length, 1);
  assert.ok(bends.every(b => !b.spatial && b.radiusMm === 80));
  assert.equal(problems.length, 1);
  assert.equal(problems.filter(p => p.reason === 'spatialBend' && p.drawnMm === 0).length, 1);
});

test('неподдержанный наклонный пространственный стык не выдаётся за соблюдённый радиус', () => {
  const edges = [[point(-1000, 0, 0), point(0, 0, 0), 0, 80],
    [point(0, 0, 0), point(1000, 500, 1000), 0, 80]];
  const problems = [];
  routingOffsetPolyline(edges, { onBendProblem: p => problems.push(p) });
  assert.ok(problems.some(p => p.reason === 'spatialBend' && p.drawnMm === 0));
});

test('прямая составная вертикаль и прямая наклонная линия не являются изгибами', () => {
  for (const points of [
    [point(0, 0, 0), point(0, 0, 500), point(0, 0, 1000)],
    [point(0, 0, 0), point(500, 0, 500), point(1000, 0, 1000)],
  ]) {
    const edges = points.slice(1).map((p, i) => [points[i], p, 0, 80]);
    assert.deepEqual(routingOffsetBendGeometry(edges).problems, []);
  }
});

test('неуказанный минимальный радиус не порождает требование пространственного изгиба', () => {
  const edges = [[point(-1000, 0, 0), point(0, 0, 0), 0, 0],
    [point(0, 0, 0), point(0, 0, 1000), 0, 0]];
  const problems = [];
  routingOffsetPolyline(edges, { onBendProblem: p => problems.push(p) });
  assert.deepEqual(problems, []);
});

test('обход по высоте скругляется в продольной плоскости с расчётной касательной', () => {
  for (const sign of [-1,1]) {
    const pts=[point(-300,0,0),point(0,0,0),point(120,0,sign*40),point(400,0,sign*40)];
    const edges=pts.slice(1).map((b,i)=>[pts[i],b,0,80]);
    const issues=[];
    const curve=routingOffsetPolyline(edges,{onBendProblem:p=>issues.push(p)});
    assert.deepEqual(issues,[]);
    const tangent=80*Math.tan(Math.atan2(40,120)/2);
    close(curve[1].x,-tangent);
    assert.ok(curve.length>=8);
    for(const p of curve.slice(1,4)) close(Math.hypot(p.x+tangent,p.z-sign*80),80);
    close(curve.at(-2).x,120+tangent);
    assert.ok(curve.every((p,i)=>!i||p.x>curve[i-1].x));
    const short=edges.map(([a,b])=>[a,b,0,600]);
    assert.equal(routingOffsetBendGeometry(short).problems.length,2);
  }
});
