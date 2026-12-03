import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { routingLedGeometry, routingLedHostStamp } from '../src/routing/geometry.js';
import { validateRouting } from '../src/routing/checks.js';

function ledFixture() {
  const made = model.addScheme(model.createProject(), { name: 'Тест', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const marked = model.addMark(project, { schemeId: made.scheme.id, typeId: project.markTypes.find(t => t.code === 'Л').id, kind: 'line', points: [{ x: 0, y: 0 }, { x: .3, y: 0 }, { x: .3, y: .4 }] });
  project = model.updateMark(marked.project, marked.mark.id, { heightAboveFloor: 1000 }).project;
  return { project, schemeId: made.scheme.id, markId: marked.mark.id };
}
const ledPosition = (xMm, yMm, offsetMm = 1000) => ({ xMm, yMm, zRef: 'floor', offsetMm });
function ledInput(f) {
  const stamp = routingLedHostStamp(f.project, f.markId);
  return { markId: f.markId, start: { alongMm: 1000, hostGeometryStamp: stamp }, end: { alongMm: 6000, hostGeometryStamp: stamp },
    feeds: [{ alongMm: 1000, hostGeometryStamp: stamp, position: ledPosition(1000, 0) }, { alongMm: 6000, hostGeometryStamp: stamp, position: ledPosition(3000, 3000) }],
    powerSupply: { label: 'БП', schemeId: f.schemeId, position: ledPosition(0, 1000) },
    controller: { label: 'Контроллер', schemeId: f.schemeId, position: ledPosition(500, 1000) },
    profileSnapshot: { data: { mode: 'rgbw', voltageV: 24, cutStepMm: 100 } }, channelMap: [] };
}

test('ручной CV-участок: БП, контроллер, две точки и независимые AC/DC порты; чтение не создаёт подключения', () => {
  assert.equal(typeof model.setRoutingLedFeeds, 'function', 'публичная команда ручных LED назначений');
  const f = ledFixture(), input = ledInput(f), before = structuredClone(f.project);
  const result = model.setRoutingLedFeeds(f.project, input);
  assert.equal(result.changed, true);
  assert.deepEqual(result.problems, []);
  assert.deepEqual(f.project, before);
  const project = result.project, section = project.routingLedSections[0];
  const supply = project.routingNodes.find(n => n.id === section.powerSupplyNodeId);
  const controller = project.routingNodes.find(n => n.id === section.controllerNodeId);
  assert.deepEqual(supply.ports.map(p => p.kind), ['acInput', 'dcOutput']);
  assert.deepEqual(controller.ports.map(p => p.kind), ['dcInput', 'dcOutput']);
  assert.equal(new Set([...supply.ports, ...controller.ports].map(p => p.id)).size, 4);
  assert.equal(project.routingCables?.length || 0, 0, 'геометрическое назначение не выдумывает кабели');
  assert.equal(section.feedNodeIds.length, 2);
  const geometry = routingLedGeometry(project, section.id);
  assert.equal(geometry.lengthMm, 5000);
  assert.deepEqual(geometry.feedPoints.map(p => p.xyzMm), [{ x: 1000, y: 0, z: 1000 }, { x: 3000, y: 3000, z: 1000 }]);
  const saved = structuredClone(project);
  validateRouting(project); routingLedGeometry(project, section.id); validateRouting(structuredClone(project));
  assert.deepEqual(project, saved, 'проверка и открытие не режут ленту и не добавляют feeds');
});

test('границы и feeds: паспортный рез и alongMm проверяются адресно; изменённая лента остаётся черновиком', () => {
  const f = ledFixture(), input = ledInput(f);
  input.start.alongMm = 1050;
  input.feeds[0].alongMm = 1050;
  input.feeds[0].position.xMm = 1050;
  let project = model.setRoutingLedFeeds(f.project, input).project;
  const section = project.routingLedSections[0];
  let issues = validateRouting(project);
  assert.ok(issues.some(p => p.code === 'led.cutStep' && p.field === 'start.alongMm' && p.refs.some(r => r.collection === 'routingLedSections' && r.id === section.id)));
  const feed = project.routingNodes.find(n => n.id === section.feedNodeIds[0]);
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...feed, data: { ...feed.data, alongMm: 3000 } }] } }).project;
  assert.ok(validateRouting(project).some(p => p.code === 'led.feedPosition' && p.refs.some(r => r.id === feed.id && r.collection === 'routingNodes')));
  const saved = structuredClone(project.routingLedSections);
  project = model.updateMark(project, f.markId, { points: [{ x: 0, y: 0 }, { x: .4, y: 0 }, { x: .4, y: .4 }] }).project;
  issues = validateRouting(project);
  assert.ok(issues.some(p => p.code === 'led.geometryChanged'));
  assert.deepEqual(project.routingLedSections, saved);
  const noSupply = model.setRoutingLedFeeds(f.project, { ...ledInput(f), powerSupply: null, controller: null, feeds: [] }).project;
  assert.ok(validateRouting(noSupply).some(p => p.code === 'led.feedMissing' && p.severity === 'incomplete'));
  assert.ok(validateRouting(noSupply).some(p => p.code === 'led.supplyMissing' && p.severity === 'incomplete'));
  for (const mode of ['mono', 'cct', 'rgb', 'rgbw', 'rgbcct']) {
    const request = ledInput(f); request.profileSnapshot.data.mode = mode;
    assert.equal(model.setRoutingLedFeeds(f.project, request).changed, true);
  }
});

test('явный кабель использует выбранные существующие AC/DC порты, не копирует БП и не соединяет вход с выходом', () => {
  const f=ledFixture();
  let project=model.setRoutingLedFeeds(f.project,ledInput(f)).project;
  const supply=project.routingNodes.find(n=>n.kind==='powerSupply'), feed=project.routingNodes.find(n=>n.kind==='ledFeed');
  const connected=model.createRoutingLine(project,{label:'DC',system:'ledDc',source:{nodeId:supply.id,portId:supply.ports[1].id},recipients:[{nodeId:feed.id,portId:feed.ports[0].id}]});
  assert.equal(connected.changed,true,'кабель должен подключаться к существующему выбранному DC порту');
  assert.equal(connected.project.routingNodes.length,project.routingNodes.length);
  assert.deepEqual(connected.project.routingCables[0].from,{nodeId:supply.id,portId:supply.ports[1].id});
  assert.ok(!connected.project.routingCables.some(c=>c.from.portId===supply.ports[0].id || c.to.portId===supply.ports[0].id));
});
