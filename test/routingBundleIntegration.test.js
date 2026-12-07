import test from 'node:test';
import assert from 'node:assert/strict';
import { routingLaidCablePaths, routingOffsetPolyline, routingPreviewBendProblems } from '../src/routing/layout.js';

test('общий поворот второго этажа сохраняет предупреждения неизменённой части первого', () => {
  const point = (x, y, z) => ({ x, y, z });
  const lower = { id: '1', schemeId: '1', toSchemeId: '1',
    points: [point(0, 0, 0), point(100, 0, 0), point(100, 100, 0)] };
  const stairs = { id: '2', schemeId: '1', toSchemeId: '2',
    points: [point(100, 100, 0), point(100, 100, 3000)] };
  const upper = { id: '3', schemeId: '2', toSchemeId: '2',
    points: [point(100, 100, 3000), point(1100, 100, 3000), point(1100, 1100, 3000)] };
  const project = {
    routingNodes: [], routingLines: [],
    routingSegments: [
      { ...lower, layout: { rows: [['1']] } },
      { ...stairs },
      { ...upper, layout: { rows: [['1', '2']] } },
    ],
    routingCables: [
      { id: '1', walk: [{ segmentId: '1' }, { segmentId: '2' }, { segmentId: '3' }],
        layout: { diameterMm: 10, bendRadiusMm: 200 } },
      { id: '2', walk: [{ segmentId: '3' }], layout: { diameterMm: 10, bendRadiusMm: 60 } },
    ],
  };
  const before = structuredClone(project);
  const geometry = { segments: [lower, stairs, upper] };
  const paths = routingLaidCablePaths(project, geometry, { auto: true });
  const path = paths.get('1');
  assert.deepEqual(path.pieces.map(piece => piece.schemeId), ['1', '2']);
  const b = paths.get('2');
  assert.notDeepEqual(b.pieces[0].points, routingOffsetPolyline(b.pieces[0].edges), 'группа действительно применена');
  const expected = [];
  const lowerPiece = path.pieces[0];
  const points = routingOffsetPolyline(lowerPiece.edges, {
    onBendProblem: problem => expected.push({ ...problem, schemeId: '1' }),
  });
  assert.deepEqual(lowerPiece.points, points);
  assert.ok(expected.some(problem => problem.point.x === 100 && problem.point.y === 0 &&
    problem.requiredMm === 200 && problem.drawnMm < 200));
  assert.deepEqual(path.bendProblems.filter(problem => problem.schemeId === '1'), expected);
  const issues = routingPreviewBendProblems(project, geometry).filter(issue =>
    issue.code === 'previewBend' && issue.target.cableId === '1' && issue.evidence.schemeId === '1');
  assert.equal(issues.length, expected.length);
  for (const problem of expected) assert.ok(issues.some(issue =>
    issue.evidence.pointMm.x === problem.point.x && issue.evidence.pointMm.y === problem.point.y &&
    issue.evidence.requiredMm === problem.requiredMm && Math.abs(issue.evidence.drawnMm - problem.drawnMm) < 1e-6));
  assert.deepEqual(project, before);
});
