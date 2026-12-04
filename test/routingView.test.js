import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingView } from '../src/routing/presentation.js';
import { buildRoutingReport } from '../src/routing/checks.js';

function viewFixture() {
  let project = model.addScheme(model.createProject(), { name: 'Первый', width: 1000, height: 1000 }).project;
  project = model.addScheme(project, { name: 'Второй', width: 1000, height: 1000 }).project;
  for (const [schemeId,system,status,label,group] of [['1','power','connected','Кухня','Освещение'],['2','signal','reserve','Датчик','Датчики']]) {
    const position = { xMm: 0, yMm: 0, zRef: 'absolute', offsetMm: schemeId === '1' ? 1000 : 5000 };
    project = model.createRoutingLine(project, { label, system, status, source: { label: 'Щит',schemeId,position }, recipients: [{ label:'Получатель',schemeId,position:{...position,xMm:3000,yMm:4000} }] }).project;
    project = model.applyRoutingPatch(project, { put: { routingLines: [{ ...project.routingLines.at(-1), settings:{group} }] } }).project;
  }
  return model.applyRoutingPatch(project,{settings:{systemDistanceMm:100}}).project;
}

test('рабочая модель фильтрует поиск, этаж, систему, группу, резерв и актуальный статус; неизвестная электрика не зелёная', () => {
  const project = viewFixture();
  const list = filters => buildRoutingView(project, {kind:'cable',id:'1'}, {filters}).visibleCables?.map(c=>c.id);
  assert.deepEqual(list({query:'кух'}), ['1']);
  assert.deepEqual(list({schemeId:'2'}), ['2']);
  assert.deepEqual(list({system:'signal'}), ['2']);
  assert.deepEqual(list({group:'Датчики'}), ['2']);
  assert.deepEqual(list({reserve:'reserve'}), ['2']);
  assert.deepEqual(list({query:'нет'}), []);
  const idle = buildRoutingView(project, {kind:'cable',id:'1'});
  assert.equal(idle.checks.geometry.state, 'idle');
  assert.equal(idle.checks.electrical.state, 'idle');
  assert.equal(idle.status, 'draft');
  const reports = [buildRoutingReport(project, 'geometry'),buildRoutingReport(project, 'topology')];
  const checked = buildRoutingView(project,{kind:'cable',id:'1'},{reports,filters:{status:'checked'}});
  assert.equal(checked.status,'checked');
  assert.equal(checked.checks.electrical.state,'idle');
  assert.deepEqual(checked.visibleCables.map(c=>c.id),['1','2']);
  assert.deepEqual(checked.segmentPointsWorld[0].points,[{x:0,y:0,z:1000},{x:3000,y:4000,z:1000}]);
  const moved = model.applyRoutingPatch(project,{put:{routingNodes:[{...project.routingNodes[0],position:{...project.routingNodes[0].position,xMm:50}}]}}).project;
  assert.equal(buildRoutingView(moved,null,{reports}).status,'draft');
});
