import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/model.js";
import { markDoorOf } from "../src/sim/home.js";
import { packProject, unpackProject } from "../src/projectFile.js";

function openingContactFixture(kind = "door", code = "ДО") {
  const made = M.addScheme(M.createProject(), { name: "План", width: 1000, height: 1000 });
  const schemeId = made.scheme.id;
  let project = M.setPlanScale(made.project, schemeId, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = M.setPlanOrigin(project, schemeId, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const wall = M.addWall(project, { schemeId, aMm: { x: 1000, y: 1000 }, bMm: { x: 7000, y: 1000 }, thicknessMm: 200 });
  const opening = M.addOpening(wall.project, { wallId: wall.wall.id, kind, atMm: 1000, widthMm: 1500, heightMm: 2100, heightAboveFloorMm: kind.startsWith("window") ? 900 : 0 });
  const other = M.addOpening(opening.project, { wallId: wall.wall.id, kind: "door", atMm: 4000, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 });
  const marked = M.addMark(other.project, { schemeId, typeId: project.markTypes.find(type => type.code === code).id, points: [{ x: 0.25, y: 0.115 }] });
  project = M.updateMark(marked.project, marked.mark.id, { heightAboveFloor: 2000 }).project;
  project = M.applyMarkWalls(project, schemeId).project;
  assert.equal(M.markOpeningHit(project, M.findMark(project, marked.mark.id))?.id, opening.opening.id);
  return { project, markId: marked.mark.id, openingId: opening.opening.id, otherId: other.opening.id, schemeId };
}
const openingContactWarnings = project => M.validate(project).filter(issue => issue.code === "markInOpening");

for (const kind of ["door", "doorDouble", "window", "windowDouble", "windowBalcony", "windowTriple"]) test("явный ContactSensor в своём проёме не является случайной коллизией: " + kind, () => {
  const box = openingContactFixture(kind);
  const project = M.setMarkDevice(box.project, box.markId, { doorId: box.openingId }).project;
  const before = JSON.stringify(project), mark = M.findMark(project, box.markId);
  assert.ok(M.markDeviceOf(project, box.markId).services.some(service => service.type === "ContactSensor"));
  assert.equal(M.markOpeningHit(project, mark).id, box.openingId, "геометрический hit сохраняется для других потребителей");
  assert.deepEqual(openingContactWarnings(project), []);
  assert.equal(JSON.stringify(project), before);
  assert.equal(mark.heightAboveFloor, 2000);
  assert.equal(Object.hasOwn(mark, "mounting"), false);
  assert.notEqual(mark.reveal, true);
});

test("наследуемая высота датчика не записывается собственной и не меняет ориентацию", () => {
  const box = openingContactFixture();
  let project = M.updateMark(box.project, box.markId, { heightAboveFloor: null }).project;
  project = M.setMarkDevice(project, box.markId, { doorId: box.openingId }).project;
  const mark = M.findMark(project, box.markId), before = JSON.stringify(project), seat = M.markAxisSeat(project, mark);
  assert.equal(M.markSizes(project, mark).heightAboveFloor, 2000);
  assert.deepEqual(openingContactWarnings(project), []);
  assert.equal(JSON.stringify(project), before);
  assert.deepEqual(M.markAxisSeat(project, mark), seat);
});

for (const binding of ["missing", "null", "other", "stale"]) test("неявное или несовпадающее место не снимает предупреждение: " + binding, () => {
  const box = openingContactFixture();
  let project = box.project;
  if (binding !== "missing") project = M.setMarkDevice(project, box.markId, { doorId: binding === "null" ? null : box.otherId }).project;
  if (binding === "stale") project = { ...project, marks: project.marks.map(mark => mark.id === box.markId ? { ...mark, device: { ...mark.device, doorId: "999999" } } : mark) };
  if (binding === "missing") {
    assert.equal(Object.hasOwn(M.findMark(project, box.markId).device || {}, "doorId"), false);
    assert.equal(markDoorOf(project, box.markId), box.openingId, "fallback действительно находит проём, но не доказывает посадку");
  }
  const before = JSON.stringify(project), warnings = openingContactWarnings(project);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].ref, box.markId);
  assert.equal(warnings[0].key, "markInOpening:" + box.markId);
  assert.equal(JSON.stringify(project), before);
});

test("doorId у устройства без ContactSensor не отключает проверку проёма", () => {
  const box = openingContactFixture("door", "Р");
  const project = M.setMarkDevice(box.project, box.markId, { doorId: box.openingId }).project;
  assert.equal(M.markDeviceOf(project, box.markId).services.some(service => service.type === "ContactSensor"), false);
  assert.equal(openingContactWarnings(project).length, 1);
});

test("основание исключения — функция ContactSensor, а не имя или вид типа метки", () => {
  const box = openingContactFixture("window", "Р");
  const project = M.setMarkDevice(box.project, box.markId, { services: [{ type: "ContactSensor", chars: ["ContactSensorState"] }], doorId: box.openingId }).project;
  assert.notEqual(M.markDeviceOf(project, box.markId).kind, "contact");
  assert.deepEqual(openingContactWarnings(project), []);
});

test("принятие, сценарии, привязки и остальные предупреждения сохраняются", async () => {
  const box = openingContactFixture();
  const originalIssue = openingContactWarnings(box.project)[0];
  let project = M.acceptProblem(box.project, originalIssue).project;
  const logic = M.addScenario(project, { kind: "logic", name: "Проверка", source: "info = {}" });
  const bound = M.addLogicBinding(logic.project, { scenarioId: logic.scenario.id, markId: box.markId, service: 0, active: false, options: { keep: 7 } });
  project = bound.project;
  const otherIssues = M.validate(project).filter(issue => issue.code !== "markInOpening");
  const accepted = structuredClone(project.accepted), scenarios = structuredClone(project.scenarios), bindings = structuredClone(project.logicBindings);
  project = M.setMarkDevice(project, box.markId, { doorId: box.openingId }).project;
  const before = JSON.stringify(project);
  assert.deepEqual(openingContactWarnings(project), []);
  assert.deepEqual(M.validate(project), otherIssues);
  assert.equal(JSON.stringify(project), before);
  assert.deepEqual(project.accepted, accepted);
  assert.deepEqual(project.scenarios, scenarios);
  assert.deepEqual(project.logicBindings, bindings);
  const opened = (await unpackProject(await packProject(project, new Map()))).project;
  assert.deepEqual(opened.accepted, accepted);
  assert.deepEqual(opened.scenarios, scenarios);
  assert.deepEqual(opened.logicBindings, bindings);
  assert.deepEqual(opened.marks.map(mark => mark.id), project.marks.map(mark => mark.id));
  assert.deepEqual(opened.openings.map(opening => opening.id), project.openings.map(opening => opening.id));
  assert.deepEqual(openingContactWarnings(opened), []);
  assert.equal(M.findMark(opened, box.markId).device.doorId, box.openingId);
  assert.equal(Object.hasOwn(M.findMark(opened, box.markId), "mounting"), false);
});
