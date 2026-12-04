import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';
import * as presentation from '../src/routing/presentation.js';

const pos = (xMm, yMm, offsetMm = 1000) => ({ xMm, yMm, zRef: 'floor', offsetMm });
function fixture(confirmation) {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const endpoint = { label: 'Порт', schemeId: made.scheme.id, position: pos(0, 1000) };
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power', source: endpoint, recipients: [{ ...endpoint, position: pos(6000, 1000) }] }).project;
  project = model.addWall(project, { schemeId: made.scheme.id, aMm: { x: 3000, y: 0 }, bMm: { x: 3000, y: 3000 }, thicknessMm: 200 }).project;
  project = model.setSchemeWallHeight(project, made.scheme.id, 3000).project;
  const passage = { id: '1', kind: 'passage', schemeId: made.scheme.id,
    geometry: { wallId: '1', entry: pos(2890, 1000), exit: pos(3110, 1000), widthMm: 100, heightMm: 100 }, settings: {}, confirmation };
  if (confirmation.confirmed) passage.confirmation = { ...confirmation, geometryStamp: geometry.routingPassageStamp(project, passage) };
  project = model.applyRoutingPatch(project, { put: { routingConstraints: [passage], routingSegments: [{ ...project.routingSegments[0], passageId: '1' }] } }).project;
  return project;
}

test('проход: проектный, обследованный и разрешение на отверстие различаются', () => {
  for (const status of ['projected', 'surveyed', 'permit']) {
    const view = presentation.buildRoutingView(fixture({ confirmed: true, status, source: 'Акт обследования' }));
    assert.equal(view.passages[0].state, status);
    assert.equal(view.passages[0].confirmed, true, status + ': подтверждение действует на этой редакции');
  }
});

test('проход: старый подтверждённый проход без статуса читается как проектный', () => {
  const view = presentation.buildRoutingView(fixture({ confirmed: true }));
  assert.equal(view.passages[0].state, 'projected');
  assert.equal(view.passages[0].confirmed, true);
});

test('проход: изменение стены делает подтверждение устаревшим, но состояние остаётся', () => {
  const project = fixture({ confirmed: true, status: 'surveyed', source: 'Акт' });
  const changed = model.setSchemeWallHeight(project, project.schemes[0].id, 2500).project;
  const passage = changed.routingConstraints.find(row => row.kind === 'passage');
  const view = presentation.buildRoutingView(changed);
  assert.equal(view.passages[0].state, 'surveyed', 'состояние — сведения о проходе, а не отметка актуальности');
  assert.equal(view.passages[0].confirmed, false, 'подтверждение относится к прежней геометрии');
  assert.ok(geometry.buildRoutingGeometry(changed).problems.some(problem => problem.code === 'passageStale'));
  assert.equal(passage.confirmation.status, 'surveyed');
});

test('проход: неизвестное состояние не проходит валидацию', () => {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 500 });
  const endpoint = { label: 'Порт', schemeId: made.scheme.id, position: pos(0, 1000) };
  let project = model.createRoutingLine(made.project, { label: 'Сила', system: 'power', source: endpoint, recipients: [{ ...endpoint, position: pos(6000, 1000) }] }).project;
  project = model.addWall(project, { schemeId: made.scheme.id, aMm: { x: 3000, y: 0 }, bMm: { x: 3000, y: 3000 }, thicknessMm: 200 }).project;
  const passage = { id: '1', kind: 'passage', schemeId: made.scheme.id,
    geometry: { wallId: '1', entry: pos(2890, 1000), exit: pos(3110, 1000), widthMm: 100, heightMm: 100 }, settings: {}, confirmation: { confirmed: false, status: 'unknown' } };
  const result = model.applyRoutingPatch(project, { put: { routingConstraints: [passage] } });
  assert.equal(result.changed, false, 'неизвестное состояние не сохраняется');
  assert.ok(result.problems.length > 0);
});
