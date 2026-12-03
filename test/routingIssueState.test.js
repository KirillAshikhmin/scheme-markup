import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as checks from '../src/routing/checks.js';
import { mergeProjects } from '../src/merge.js';

function issueFixture() {
  let project = model.addScheme(model.createProject(), { name: 'Низ', width: 1000, height: 1000 }).project;
  project = model.addScheme(project, { name: 'Верх', width: 1000, height: 1000 }).project;
  for (const schemeId of ['1','2']) project = model.createRoutingLine(project, { label: 'Линия ' + schemeId, system: 'power', source: { label: 'Щит', schemeId, position: { xMm: 0, yMm: 0, zRef: 'absolute', offsetMm: 1000 } }, recipients: [{ label: 'Нагрузка', schemeId, position: { xMm: 3000, yMm: 4000, zRef: 'absolute', offsetMm: 1000 } }] }).project;
  return project;
}

test('отпечатки отдельных проверок: перенос, JSON, Undo, слияние и другой проект; старому слову не доверяем', () => {
  assert.equal(typeof checks.buildRoutingReport, 'function', 'нужен выполняемый публичный шов проверки');
  assert.equal(typeof checks.routingIssueState, 'function');
  assert.equal(typeof model.routingDependencies, 'function');
  const project = issueFixture();
  const first = checks.buildRoutingReport(project, 'geometry', { cableIds: ['1'] });
  const second = checks.buildRoutingReport(project, 'geometry', { cableIds: ['2'] });
  const topology = checks.buildRoutingReport(project, 'topology', { lineIds: ['1'] });
  const changed = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[1], position: { ...project.routingNodes[1].position, xMm: 6000 } }] } }).project;
  assert.equal(checks.routingIssueState(changed, first), 'stale');
  assert.equal(checks.routingIssueState(changed, second), 'current');
  assert.equal(checks.routingIssueState(changed, topology), 'current', 'перенос силового узла не меняет проверку соединений');
  assert.equal(checks.routingIssueState(JSON.parse(JSON.stringify(project)), first), 'current');
  assert.equal(checks.routingIssueState(project, first), 'current', 'Undo восстановил те же входы');
  const merged = mergeProjects(changed, project, project).project;
  assert.equal(checks.routingIssueState(merged, first), 'stale');
  assert.equal(checks.routingIssueState({ ...project, id: 'another-project' }, first), 'stale');
  assert.equal(checks.routingIssueState(project, { issuedState: 'checked' }), 'stale');
  assert.equal(checks.routingIssueState(project, null), 'idle');
  assert.deepEqual(model.routingDependencies(project, { nodeIds: [project.routingNodes[1].id] }).cableIds, ['1']);
  assert.deepEqual(model.routingDependencies(project, { nodeIds: [project.routingNodes[1].id] }).lineIds, ['1']);
  assert.equal(first.results.electrical, 'notRun');
});

test('новый кабель не наследует проверку старых; отдельная сессия проверок не записывает статусы в проект', async () => {
  const {createRoutingCheckSession}=await import('../src/projectChecks.js');
  const {buildRoutingView}=await import('../src/routing/presentation.js');
  const project=issueFixture(),session=createRoutingCheckSession();
  session.run(project);
  const p={xMm:8000,yMm:1000,zRef:'absolute',offsetMm:1000};
  const added=model.createRoutingLine(project,{label:'Новая',system:'power',source:{label:'С',schemeId:'1',position:p},recipients:[{label:'Д',schemeId:'1',position:{...p,yMm:4000}}]}).project;
  const view=buildRoutingView(added,null,{reports:session.reports(added)});
  assert.equal(view.status,'draft');
  assert.equal(view.checks.topology.ready,false,'непроверенная новая линия не наследует общий успех');
  assert.equal(project.routingReports,undefined);
});

test('подтверждённый маршрут другого этажа не устаревает после правки высоты первого', async () => {
  const {routingRouteStamp}=await import('../src/routing/model.js');
  let project=issueFixture();
  project=model.applyRoutingPatch(project,{put:{routingCables:project.routingCables.map(c=>({...c,review:{routeStamp:routingRouteStamp(project,c)}}))}}).project;
  const changed=model.setSchemeWallHeight(project,'1',3500).project;
  const stale=checks.validateRouting(changed).filter(i=>i.code==='routeStale').flatMap(i=>i.refs.filter(r=>r.collection==='routingCables').map(r=>r.id));
  assert.deepEqual(stale,['1'],'физические зависимости чужого этажа не входят в отпечаток кабеля');
});
