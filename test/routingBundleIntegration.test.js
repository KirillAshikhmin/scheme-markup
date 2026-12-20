import test from 'node:test';
import assert from 'node:assert/strict';
import { routingSharedBendGroups } from '../src/routing/bundleBendGroups.js';
import { routingOffsetBendGeometry } from '../src/routing/offsetGeometry.js';
import { assessRoutingCorridors } from './helpers/corridorAssessment.js';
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


test('весь путь получает дуги одинакового радиуса после склейки и при обратном обходе', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const segment = { id: 's', schemeId: '1', toSchemeId: '1',
    points: [p(0, 0), p(990, 0), p(1000, 0), p(1000, 1000)] };
  const project = { routingNodes: [], routingLines: [], routingSegments: [{ ...segment, layout: { rows: [['A', 'B', 'C']] } }],
    routingCables: [46, 80, 95].map((radius, i) => ({ id: ['A', 'B', 'C'][i],
      walk: [{ segmentId: 's', reverse: i === 2 }], layout: { diameterMm: 10, bendRadiusMm: radius } })) };
  const before = structuredClone(project), geometry = { segments: [segment] };
  const paths = routingLaidCablePaths(project, geometry);
  const expected = [95, 95, 95];
  for (const [i, [id, path]] of [...paths].entries()) {
    const wanted = routingOffsetPolyline(path.pieces[0].edges, { desiredRadiusAt: () => expected[i] });
    assert.deepEqual(path.points, wanted, 'применено общее решение, не собственный радиус ' + id);
    assert.equal(routingLaidCablePaths(project, geometry).get(id), path, 'кэш отдаёт тот же результат');
    const length = path.points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - path.points[index].x,
      point.y - path.points[index].y, point.z - path.points[index].z), 0);
    assert.ok(Math.abs(path.lengthMm - length) < 1e-6);
  }
  const assessed = assessRoutingCorridors([...paths].map(([id, path]) => ({ id, diameterMm: 7, pieces: path.pieces })),
    { separation: () => ({ distanceMm: 0 }) });
  assert.equal(assessed.complete, true);
  assert.deepEqual(assessed.problems, [], 'дуги параллельных кабелей не перекрещиваются');
  assert.deepEqual(project, before);
});

test('невозможная группа оставляет сервисную диагностику, не меняя минимумы объекта', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const segment = { id: 's', schemeId: '1', toSchemeId: '1', points: [p(0, 0), p(1000, 0), p(1000, -150), p(1500, -150)] };
  const project = { routingNodes: [], routingLines: [], routingSegments: [{ ...segment,
    layout: { rows: [['A', 'B']], extraBeforeMm: { B: 50.85 } } }],
    routingCables: ['A', 'B'].map(id => ({ id, walk: [{ segmentId: 's' }], layout: { diameterMm: 10, bendRadiusMm: 81 } })) };
  const before = structuredClone(project);
  const paths = routingLaidCablePaths(project, { segments: [segment] });
  assert.ok([...paths.values()].every(path => path.bundleBendProblems?.some(problem => problem.reason === 'insufficientSpace')));
  assert.ok([...paths.values()].some(path => path.bundleBendProblems.some(problem => Math.abs(problem.deficitMm - 12) < 1e-6)));
  const issues = routingPreviewBendProblems(project, { segments: [segment] }).filter(issue => issue.code === 'previewBundleBend');
  assert.equal(issues.length, 4, 'оба кабеля и оба невозможных угла видны в списке проблем');
  assert.ok(issues.every(issue => issue.messageKey === 'routing.problems.previewBundleBend' &&
    issue.target.schemeId === '1' && issue.evidence.requiredMm === 81 &&
    issue.evidence.reason === 'insufficientSpace'));
  assert.ok(issues.some(issue => Math.abs(issue.evidence.deficitMm - 12) < 1e-6));
  assert.deepEqual(project, before);
});

// Частный объект не попадает в git. Явный путь включает тот же воспроизводимый
// прогон на итоговом ZIP, который использовался при исправлении 8 декабря.
test('итоговый ZIP: все допустимые группы действительно применены в конечных точках',
  { skip: !process.env.ROUTING_BUNDLE_REGRESSION_ZIP }, async () => {
    const { openObject } = await import('../tools/schemeData.mjs');
    const { buildRoutingGeometry } = await import('../src/routing/geometry.js');
    const { project } = await openObject(process.env.ROUTING_BUNDLE_REGRESSION_ZIP);
    const before = JSON.stringify(project);
    const geometry = buildRoutingGeometry(project, { constraints: false });
    const paths = routingLaidCablePaths(project, geometry, { auto: true });
    const input = [...paths].flatMap(([cableId, path]) => path.laid ? path.pieces.map(piece => ({ cableId,
      schemeId: piece.schemeId, toSchemeId: piece.toSchemeId, pieces: [piece] })) : []);
    const plan = routingSharedBendGroups(input, {
      segmentsById: new Map(geometry.segments.map(segment => [segment.id, segment])) });
    assert.equal(plan.complete, true);
    assert.ok(plan.groups.length >= 30, 'не потеряны группы, ранее отвергнутые по длине сырого ребра');
    for (const group of plan.groups) {
      const expectedRadius = Math.max(...group.members.map(m => routingOffsetBendGeometry(m.piece.edges, { alignRisers: m.piece.alignRisers }).turns[m.bendIndex].minimumMm));
      for (const member of group.members) {
        const bend = routingOffsetBendGeometry(member.piece.edges, { alignRisers: member.piece.alignRisers }).turns[member.bendIndex];
        const { point, inDir, outDir } = bend, radius = member.radiusMm;
        const from = { x: point.x - inDir.x * radius, y: point.y - inDir.y * radius };
        const to = { x: point.x + outDir.x * radius, y: point.y + outDir.y * radius };
        const actualCenter = { x: from.x + outDir.x * radius, y: from.y + outDir.y * radius };
        assert.equal(radius, expectedRadius, 'один минимально допустимый радиус в группе');
        const points = member.piece.points;
        const near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? point.z) - (b.z ?? point.z)) < 1e-4;
        const first = points.findIndex(p => near(p, from));
        const last = points.findIndex((p, index) => index > first && near(p, to));
        assert.ok(first >= 0 && last > first, 'дуга реально применена для ' + member.cableId);
        for (const p of points.slice(first, last + 1))
          assert.ok(Math.abs(Math.hypot(p.x - actualCenter.x, p.y - actualCenter.y) - radius) < 1e-4, 'нет молчаливой обрезки радиуса');
      }
    }
    assert.equal(JSON.stringify(project), before);
  });


test('малый поперечный dogleg перед параллельной полосой заменяется S-подводом без игл', () => {
  const p = (x, y) => ({ x, y, z: 2050 });
  const output = [];
  for (const [middleOffset, outgoingOffset] of [[48.25, 19.25], [33.75, 4.75], [19.25, 48.25], [4.75, 33.75]]) {
    const edges = [[p(0, 0), p(0, -410), 0, 76], [p(0, -410), p(-3.4, -410), middleOffset, 76],
      [p(-3.4, -410), p(-3.4, -780), outgoingOffset, 76]];
    const before = structuredClone(edges), problems = [];
    const points = routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem) });
    assert.deepEqual(problems, []);
    assert.deepEqual(edges, before);
    assert.deepEqual(points[0], p(0, 0));
    assert.deepEqual(points.at(-1), p(outgoingOffset - 3.4, -780));
    assert.ok(points.length >= 7, 'вместо двух 90° построены две касательные дуги с промежуточными точками');
    for (let i = 1; i < points.length; i++) {
      assert.ok(points[i].y <= points[i - 1].y + 1e-6, 'подвод не разворачивается назад');
      assert.ok(points[i].x >= points[i - 1].x - 1e-6, 'нет встречной смены полосы');
    }
    for (let i = 1; i + 1 < points.length; i++) {
      const [a, b, c] = points.slice(i - 1, i + 2);
      const cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      if (cross < 1e-6) continue;
      const radius = Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(b.x - c.x, b.y - c.y) * Math.hypot(c.x - a.x, c.y - a.y) / (2 * cross);
      assert.ok(radius >= 76 - 1e-5, 'подвод не срезает минимальный радиус');
    }
    output.push({ offset: outgoingOffset, points });
  }
  output.sort((a, b) => a.offset - b.offset);
  // Общий терминал не раздвигаем. После расхождения сохраняется порядок
  // полос: у соседних S-подводов нет скрытого взаимного пересечения.
  for (let y = -1; y > -780; y -= 2) {
    const positions = output.map(({ points }) => {
      const i = points.findIndex((point, index) => index && point.y <= y && points[index - 1].y >= y);
      const a = points[i - 1], b = points[i], t = (y - a.y) / (b.y - a.y);
      return a.x + (b.x - a.x) * t;
    });
    assert.ok(positions.every((x, i) => !i || x >= positions[i - 1] - 1e-6));
  }
});

test('смена полосы до и после спуска не создаёт миллиметровые плоские повороты', () => {
  const p = (x, y, z) => ({ x, y, z });
  for (const offset of [2.65, 12.95]) for (const direction of [-1, 1]) {
    const edges = [[p(0, 0, 2770), p(0, -65, 2770), 0, 46],
      [p(0, -65, 2770), p(0, -65, 2120), offset, 46],
      [p(0, -65, 2120), p(direction * 450, -65, 2120), 2.65, 46]];
    const before = structuredClone(edges), problems = [];
    const points = routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem) });
    assert.deepEqual(edges, before);
    assert.deepEqual(points[0], p(0, 0, 2770));
    assert.deepEqual(points.at(-1), p(direction * 450, -65 + direction * 2.65, 2120));
    assert.ok(points.some(point => Math.hypot(point.x - offset, point.y + 65, point.z - 2770) < 1e-6));
    assert.ok(points.some(point => Math.hypot(point.x - offset, point.y + 65, point.z - 2120) < 1e-6));
    assert.ok(problems.some(problem => problem.reason === 'spatialBend' && problem.requiredMm === 46 && problem.drawnMm === 0),
      'нескруглённый пространственный угол не объявляется соблюдённым');
    assert.ok(problems.every(problem => problem.reason === 'spatialBend'), 'плоская offset-ступень устранена');
    for (let i = 1; i + 1 < points.length; i++) {
      const [a, b, c] = points.slice(i - 1, i + 2);
      if (Math.abs(a.z - b.z) > 1e-6 || Math.abs(c.z - b.z) > 1e-6) continue;
      const u = [b.x - a.x, b.y - a.y], v = [c.x - b.x, c.y - b.y];
      if (Math.hypot(...u) < 1e-6 || Math.hypot(...v) < 1e-6) continue;
      const dot = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v));
      assert.ok(dot > .9, 'нет короткого 90° или разворота перед спуском');
    }
  }
});

test('S-подвод резервирует паспортный соседний угол и его будущий митер в обоих направлениях', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  for (const [offset, minimum] of [[20.95, 81], [5.45, 88]]) for (const reverse of [false, true]) {
    const direct = [[p(0, 0), p(0, -35), 0, minimum], [p(0, -35), p(0, -75), offset, minimum],
      [p(0, -75), p(990, -75), offset, minimum]];
    const edges = reverse ? direct.toReversed().map(([a, b, offset, radius]) => [b, a, -offset, radius]) : direct;
    const before = structuredClone(edges), problems = [];
    const points = routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem) });
    const problem = problems.find(problem => problem.reason === 'offsetTransition');
    assert.ok(problem, 'нельзя выдать S-подвод за успешный, отняв место у следующего угла');
    assert.ok(problem.requiredLengthMm > problem.availableLengthMm);
    assert.ok(Math.abs(problem.availableLengthMm - 35) < 1e-6);
    assert.equal(problem.requiredMm, minimum);
    assert.deepEqual(edges, before);
    assert.deepEqual(points[reverse ? points.length - 1 : 0], p(0, 0));
    assert.deepEqual(points[reverse ? 0 : points.length - 1], p(990, -75 + offset));
  }
});

test('при достаточной длине S-подвод не уменьшает соседний паспортный радиус', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const direct = [[p(0, 0), p(0, -200), 0, 81], [p(0, -200), p(0, -400), 20.95, 81],
    [p(0, -400), p(990, -400), 20.95, 81]];
  for (const reverse of [false, true]) {
    const edges = reverse ? direct.toReversed().map(([a, b, offset, radius]) => [b, a, -offset, radius]) : direct;
    const problems = [], bends = [];
    routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem), onBend: bend => bends.push(bend) });
    assert.deepEqual(problems, []);
    assert.equal(bends.length, 1);
    assert.ok(Math.abs(bends[0].radiusMm - 81) < 1e-6);
  }
});

test('обратная параллельная нога после митера не разрешает S за счёт длины второй ноги', () => {
  const p = (x, y) => ({ x, y, z: 2770 });
  const edges = [[p(0, 0), p(1000, 0), -20, 46], [p(1000, 0), p(1000, -10), 0, 46],
    [p(1000, -10), p(1000, -1000), 20, 46]];
  const before = structuredClone(edges);
  const prepared = routingOffsetBendGeometry(edges);
  const problem = prepared.problems.find(problem => problem.reason === 'offsetTransition');
  assert.ok(problem, 'митер на y=-20 разворачивает ногу к y=-10, это не допустимый подвод');
  assert.ok(problem.availableLengthMm > problem.requiredLengthMm, 'суммарной длины достаточно, но первая нога обратная');
  assert.ok(prepared.straight.every(point => !point.noRound), 'нельзя молча построить S при обратной ноге');
  const problems = [];
  const points = routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem) });
  assert.ok(problems.some(problem => problem.reason === 'offsetTransition'));
  assert.deepEqual(points[0], p(0, -20));
  assert.deepEqual(points.at(-1), p(1020, -1000));
  assert.deepEqual(edges, before);
});

test('невозможный подвод к спуску честно сообщает длину и не переносит концы', () => {
  const p = (x, y, z) => ({ x, y, z });
  const edges = [[p(0, 0, 2770), p(0, -2, 2770), 0, 46],
    [p(0, -2, 2770), p(0, -2, 2120), 12.95, 46]];
  const problems = [];
  const points = routingOffsetPolyline(edges, { onBendProblem: problem => problems.push(problem) });
  const problem = problems.find(problem => problem.reason === 'offsetTransition');
  assert.ok(problem);
  assert.ok(problem.requiredLengthMm > problem.availableLengthMm);
  assert.equal(problem.availableLengthMm, 2);
  assert.deepEqual(points[0], p(0, 0, 2770));
  assert.deepEqual(points.at(-1), p(12.95, -2, 2120));
});
