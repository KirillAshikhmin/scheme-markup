import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import { packProject, unpackProject } from "../src/projectFile.js";

function serviceHouse(active = false) {
  const added = model.addScheme(model.createProject(), { name: "Тест", width: 1000, height: 800 });
  const typeId = added.project.markTypes.find(type => type.code === "В").id;
  const mark = model.addMark(added.project, { schemeId: added.scheme.id, typeId, points: [{ x: 0.2, y: 0.2 }] });
  let project = model.setMarkDevice(mark.project, mark.mark.id, { kind: "switchRelay" }).project;
  const logic = model.addScenario(project, { kind: "logic", name: "Логика", source: "info = {}", active: false });
  const binding = model.addLogicBinding(logic.project, { scenarioId: logic.scenario.id, markId: mark.mark.id, service: 0, active, options: { chosen: "keep", nested: { value: 7 } } });
  const block = model.addScenario(binding.project, { kind: "block", name: "Блок", active: false, targets: [
    { type: "device", id: "first", ref: { markId: mark.mark.id, service: 0 }, items: [{ char: "On", verb: "set", value: true }] },
  ] });
  return { project: block.project, markId: mark.mark.id, typeId, bindingId: binding.binding.id, logicId: logic.scenario.id, blockId: block.scenario.id };
}
const virtual = box => model.setMarkDevice(box.project, box.markId, { kind: "virtualSwitch" }).project;
const missing = project => model.validate(project).filter(issue => issue.code === "bindingServiceMissing");
const mapping = box => [{ markId: box.markId, from: 0, to: 0 }];

for (const active of [false, true]) test("потерянный сервис диагностируется при active=" + active, () => {
  const box = serviceHouse(active);
  const project = virtual(box);
  const before = structuredClone(project);
  assert.equal(model.markDeviceOf(box.project, box.markId).services[0].channel, 1);
  assert.equal(model.markDeviceOf(project, box.markId).services[0].channel, null);
  assert.deepEqual(missing(project).map(({ code, key, ref }) => ({ code, key, ref })), [
    { code: "bindingServiceMissing", key: "bindingServiceMissing:" + box.bindingId, ref: box.bindingId },
  ]);
  assert.equal(model.findLogicBinding(project, box.bindingId).active, active);
  assert.deepEqual(project, before);
});

test("исчезнувший профиль диагностируется и возвращение профиля не оживляет индекс", () => {
  const box = serviceHouse();
  const gone = model.setMarkDevice(box.project, box.markId, { kind: "none" }).project;
  assert.equal(missing(gone).length, 1);
  assert.ok(model.validate(gone).some(issue => issue.code === "scenarioServiceMissing" && issue.ref === box.blockId));
  const restored = model.setMarkDevice(gone, box.markId, { kind: "virtualSwitch" }).project;
  assert.ok(model.findLogicBinding(restored, box.bindingId).service >= model.markDeviceOf(restored, box.markId).services.length);
  assert.equal(missing(restored).length, 1);
});

test("список потерь включает выключенную привязку и блок, но не придумывает соответствие каналу", () => {
  const box = serviceHouse();
  const after = virtual(box);
  const changes = model.serviceRefChanges(box.project, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].markId, box.markId);
  assert.equal(changes[0].from, 0);
  assert.equal(changes[0].service.type, "Switch");
  assert.equal(changes[0].service.channel, 1);
  assert.deepEqual(changes[0].bindingIds, [box.bindingId]);
  assert.deepEqual(changes[0].scenarioIds, [box.blockId]);
  assert.deepEqual(changes[0].choices.map(item => item.index), [0]);
});

test("явная карта 0→0 сохраняет active/options/ID/сценарии и меняет только ссылки", () => {
  const box = serviceHouse();
  const after = virtual(box);
  const beforeSnapshot = structuredClone(box.project), afterSnapshot = structuredClone(after);
  const result = model.applyServiceRefMapping(box.project, after, mapping(box));
  assert.equal(result.changed, true);
  assert.deepEqual(model.findLogicBinding(result.project, box.bindingId), model.findLogicBinding(box.project, box.bindingId));
  assert.deepEqual(model.findScenario(result.project, box.blockId), model.findScenario(box.project, box.blockId));
  assert.equal(model.findScenario(result.project, box.logicId), model.findScenario(after, box.logicId));
  assert.equal(model.markDeviceOf(result.project, box.markId).kind, "virtualSwitch");
  assert.equal(missing(result.project).length, 0);
  assert.deepEqual(box.project, beforeSnapshot);
  assert.deepEqual(after, afterSnapshot);
});

test("отмена возвращает before; пустое решение не выбирает первый сервис", () => {
  const box = serviceHouse(), after = virtual(box);
  assert.deepEqual(model.applyServiceRefMapping(box.project, after, null), { project: box.project, changed: false });
  assert.throws(() => model.applyServiceRefMapping(box.project, after, []), /сопостав/i);
  for (const to of ["0", -1, 1, undefined]) assert.throws(() => model.applyServiceRefMapping(box.project, after, [{ markId: box.markId, from: 0, to }]), /сопостав/i);
  assert.throws(() => model.applyServiceRefMapping(box.project, after, [...mapping(box), ...mapping(box)]), /сопостав/i);
  assert.throws(() => model.applyServiceRefMapping(box.project, after, [{ markId: Number(box.markId), from: 0, to: 0 }]), /сопостав/i);
  assert.throws(() => model.applyServiceRefMapping(box.project, { ...after, id: "other" }, mapping(box)), /сопостав/i);
});

test("явное null оставляет непривязанным и не оживает при последующем добавлении сервиса", () => {
  const box = serviceHouse(), after = virtual(box);
  const result = model.applyServiceRefMapping(box.project, after, [{ markId: box.markId, from: 0, to: null }]).project;
  assert.ok(model.findLogicBinding(result, box.bindingId).service >= 1);
  const wider = model.setMarkDevice(result, box.markId, { services: [{ type: "Switch", chars: ["On"] }, { type: "TemperatureSensor", chars: ["CurrentTemperature"] }] }).project;
  assert.ok(model.findLogicBinding(wider, box.bindingId).service >= 2);
  assert.equal(missing(wider).length, 1);
});

test("точный существующий сервис не требует карты и остаётся на своей функции", () => {
  const box = serviceHouse();
  const after = model.setMarkDevice(box.project, box.markId, { services: [{ type: "Switch", chars: ["On"], perChannel: true }, { type: "TemperatureSensor", chars: ["CurrentTemperature"] }] }).project;
  assert.deepEqual(model.serviceRefChanges(box.project, after), []);
  assert.equal(model.applyServiceRefMapping(box.project, after, []).project, after);
  assert.equal(model.findLogicBinding(after, box.bindingId).service, 0);
  assert.equal(missing(after).length, 0);
});

test("две исчезнувшие функции, совпавшие после follow, сопоставляются по исходным ID и дереву", () => {
  const box = serviceHouse();
  const second = model.addLogicBinding(box.project, { scenarioId: box.logicId, markId: box.markId, service: 1, active: true, options: { keep: "second" } });
  let before = model.updateScenario(second.project, box.blockId, { targets: [
    ...model.findScenario(second.project, box.blockId).targets,
    { type: "device", id: "second", ref: { markId: box.markId, service: 1 }, items: [{ char: "ProgrammableSwitchEvent", verb: "set", value: 0 }] },
  ] }).project;
  let after = model.setMarkDevice(before, box.markId, { kind: "virtualSwitch" }).project;
  after = { ...after, scenarios: after.scenarios.map(scenario => scenario.id === box.blockId ? { ...scenario, targets: [...scenario.targets].reverse(), note: "keep after" } : scenario) };
  const result = model.applyServiceRefMapping(before, after, [{ markId: box.markId, from: 0, to: 0 }, { markId: box.markId, from: 1, to: null }]).project;
  assert.equal(model.findLogicBinding(result, box.bindingId).service, 0);
  assert.equal(model.findLogicBinding(result, second.binding.id).service, 1);
  const scenario = model.findScenario(result, box.blockId);
  assert.deepEqual(scenario.targets.map(item => [item.id, item.ref.service]), [["second", 1], ["first", 0]]);
  assert.equal(scenario.note, "keep after");
  assert.equal(model.findLogicBinding(result, second.binding.id).active, true);
  assert.deepEqual(model.findLogicBinding(result, second.binding.id).options, { keep: "second" });
});

test("типовой профиль предлагает отдельную карту каждой использованной метке", () => {
  const box = serviceHouse();
  let before = model.setMarkDevice(box.project, box.markId, undefined).project;
  const second = model.addMark(before, { schemeId: before.schemes[0].id, typeId: box.typeId, points: [{ x: 0.5, y: 0.5 }] });
  const bound = model.addLogicBinding(second.project, { scenarioId: box.logicId, markId: second.mark.id, service: 0, active: false });
  before = bound.project;
  const after = model.setTypeDevice(before, box.typeId, { kind: "virtualSwitch" }).project;
  const changes = model.serviceRefChanges(before, after);
  assert.deepEqual(changes.map(change => change.markId).sort(), [box.markId, second.mark.id].sort());
  const mapped = model.applyServiceRefMapping(before, after, changes.map(change => ({ markId: change.markId, from: change.from, to: 0 }))).project;
  assert.equal(model.findLogicBinding(mapped, bound.binding.id).service, 0);
  assert.equal(model.findLogicBinding(mapped, bound.binding.id).active, false);
});

test("потерянная привязка и принятие сохраняются в ZIP и при переносе ID", async () => {
  const box = serviceHouse();
  let project = virtual(box);
  const issue = missing(project)[0];
  assert.ok(issue);
  project = model.acceptProblem(project, issue).project;
  const restored = (await unpackProject(await packProject(project, new Map()))).project;
  assert.deepEqual(restored.logicBindings, project.logicBindings);
  assert.deepEqual(restored.scenarios, project.scenarios);
  assert.deepEqual(restored.accepted, project.accepted);
  const moved = model.idsReplace(restored, { logicBindings: { [box.bindingId]: "9001" } }).project;
  assert.equal(missing(moved)[0].key, "bindingServiceMissing:9001");
  assert.ok(moved.accepted.some(item => item.key === "bindingServiceMissing:9001"));
});


test("явная карта не трогает ссылку другой метки с тем же числовым индексом", () => {
  const box = serviceHouse();
  const extra = model.addMark(box.project, { schemeId: box.project.schemes[0].id, typeId: box.typeId, points: [{ x: 0.5, y: 0.5 }] });
  const bound = model.addLogicBinding(extra.project, { scenarioId: box.logicId, markId: extra.mark.id, service: 0, active: false });
  const before = model.updateScenario(bound.project, box.blockId, { targets: [
    ...model.findScenario(bound.project, box.blockId).targets,
    { type: "device", id: "unrelated", ref: { markId: extra.mark.id, service: 0 }, items: [{ char: "On", verb: "set", value: false }] },
  ] }).project;
  const after = model.setMarkDevice(before, box.markId, { kind: "virtualSwitch" }).project;
  const result = model.applyServiceRefMapping(before, after, [{ markId: box.markId, from: 0, to: null }]).project;
  assert.equal(model.findLogicBinding(result, bound.binding.id), model.findLogicBinding(after, bound.binding.id));
  assert.equal(model.findScenario(result, box.blockId).targets[1], model.findScenario(after, box.blockId).targets[1]);
  assert.equal(model.findLogicBinding(result, bound.binding.id).service, 0);
});
