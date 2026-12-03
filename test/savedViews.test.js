import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";

const helpers = await import("../src/savedViews.js");
function feature(name) {
  assert.equal(typeof helpers[name], "function", `${name}: сохранённые виды ещё не реализованы`);
  return helpers[name];
}
function mutation(name) {
  assert.equal(typeof model[name], "function", `${name}: модель сохранённых видов ещё не реализована`);
  return model[name];
}
function fixture() {
  const first = model.addScheme(model.createProject({ name: "Виды" }), { name: "Первый этаж", width: 1000, height: 700 });
  const second = model.addScheme(first.project, { name: "Второй этаж", width: 600, height: 900 });
  return { project: second.project, first: first.scheme.id, second: second.scheme.id };
}
const camera = () => ({ x: 2100, y: 3200, heightMm: 1700, look: { view: "around", yaw: 0.4, pitch: -0.6, eye: { dx: -1200, dy: 2300, z: 5400 } } });
function content(schemeId) {
  return { name: "Гостиная", schemeId, camera: camera(), hiddenObjectIds: ["4"], categoryIds: ["2"], typeIds: null, roomId: null, visibility: { objectsShown: false, marksHighlight: true, linksShown: true, query: "свет", comments: false }, settings: { kind: "nature", minimap: false, roofOff: false, floorsAll: true, engineering: true } };
}

test("снимок вида хранит точную камеру и видимость без состояния дома, часов и открытых устройств", () => {
  const capture = feature("captureSavedView");
  const state = { schemeId: "3", objectsShown: false, hiddenObjectIds: ["4"], marksHighlight: true, linksShown: true, filter: { categoryIds: ["2"], typeIds: null, roomId: null, query: "свет", comments: false } };
  const place = { ...camera(), open: { doors: ["9"], sheers: ["8"] } };
  const settings = { kind: "nature", minimap: false, engineering: true, simulation: true, clock: { mode: "fixed" }, speed: 100, ghost: true, lookSpeed: 2 };
  const snapshot = capture(state, place, settings);
  assert.deepEqual(snapshot.camera, camera());
  assert.deepEqual(snapshot.settings, { kind: "nature", minimap: false });
  assert.deepEqual(snapshot.visibility, { objectsShown: false, marksHighlight: true, linksShown: true, query: "свет", comments: false });
  assert.deepEqual(snapshot.hiddenObjectIds, ["4"]);
  state.filter.categoryIds.push("7"); place.look.eye.dx = 999;
  assert.deepEqual(snapshot.categoryIds, ["2"]);
  assert.equal(snapshot.camera.look.eye.dx, -1200);
  assert.equal(snapshot.camera.open, undefined);
});

test("применение вида планирует только экранные поля и отбрасывает вредные поля импортированного снимка", () => {
  const plan = feature("savedViewApplyPlan");
  const { project, first } = fixture();
  const entry = { ...content(first), id: "1", settings: { simulation: true, speed: 100, roofOff: false, engineering: true }, visibility: { ...content(first).visibility, project: { name: "Подмена" }, selectedMarkIds: ["1"] } };
  const before = JSON.stringify(project);
  const entryBefore = JSON.stringify(entry);
  const result = plan(project, entry);
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(entry), entryBefore);
  assert.deepEqual(result.settings, { roofOff: false });
  assert.equal(result.patch.schemeId, first);
  assert.equal(result.patch.project, undefined);
  assert.equal(result.patch.simRunning, undefined);
  assert.equal(result.patch.selectedMarkIds, undefined);
  assert.equal(result.camera.look.eye.z, 5400);
  assert.equal(JSON.stringify(project), before);
});

test("удалённая схема и некорректная камера дают отказ без изменения текущей схемы", () => {
  const plan = feature("savedViewApplyPlan");
  const { project, first } = fixture();
  assert.deepEqual(plan(project, content("нет-схемы")), { ok: false, code: "missingScheme" });
  assert.deepEqual(plan(project, { ...content(first), camera: { x: NaN, y: 0 } }), { ok: false, code: "invalid" });
});

test("предыдущий и следующий идут по сохранённому порядку с обходом удалённых схем", () => {
  const next = feature("nextSavedView");
  const { project, first, second } = fixture();
  project.savedViews = [{ ...content(first), id: "1" }, { ...content("gone"), id: "2" }, { ...content(second), id: "3" }];
  assert.equal(next(project, "1", 1).id, "3");
  assert.equal(next(project, "3", 1).id, "1");
  assert.equal(next(project, "1", -1).id, "3");
  assert.equal(next(project, null, 1).id, "1");
  assert.equal(next({ ...project, savedViews: [] }, null, 1), null);
});

test("сохранённый вид не будит датчики, пока человек не сдвинет камеру сам", () => {
  const mayResume = feature("savedViewCameraMoved");
  const original = camera();
  assert.equal(mayResume(original, structuredClone(original)), false);
  assert.equal(mayResume(original, { ...camera(), x: 2101 }), true);
  const turned = camera(); turned.look.yaw = 0.5;
  assert.equal(mayResume(original, turned), true);
  assert.equal(mayResume(original, { ...camera(), heightMm: 1200 }), true);
});

test("модель добавляет вид, сохраняя исходный проект и не изменяя устройства или сценарии", () => {
  const add = mutation("addSavedView");
  const { project, first } = fixture();
  const before = JSON.stringify(project);
  const input = content(first);
  const result = add(project, input);
  assert.equal(JSON.stringify(project), before);
  assert.equal(project.savedViews, undefined);
  assert.equal(result.savedView.id, "1");
  assert.equal(result.project.savedViews.length, 1);
  assert.equal(result.project.marks, project.marks);
  assert.equal(result.project.scenarios, project.scenarios);
  input.camera.look.eye.z = 1;
  assert.equal(result.savedView.camera.look.eye.z, 5400);
});

test("переименование сохраняет камеру и id, повторная правка не создаёт историю", () => {
  const add = mutation("addSavedView"), update = mutation("updateSavedView");
  const { project, first } = fixture();
  const created = add(project, content(first));
  const renamed = update(created.project, created.savedView.id, { name: "Кухня" });
  assert.equal(renamed.savedView.id, created.savedView.id);
  assert.equal(renamed.savedView.name, "Кухня");
  assert.deepEqual(renamed.savedView.camera, camera());
  assert.equal(update(renamed.project, renamed.savedView.id, { name: "Кухня" }).project, renamed.project);
  assert.throws(() => update(renamed.project, renamed.savedView.id, { name: "   " }));
});

test("обновление текущим видом заменяет снимок и схему, удаление не возвращает выданный номер", () => {
  const add = mutation("addSavedView"), update = mutation("updateSavedView"), remove = mutation("deleteSavedView");
  const { project, first, second } = fixture();
  const created = add(project, content(first));
  const changed = update(created.project, created.savedView.id, { ...content(second), camera: { x: 1, y: 2, heightMm: 1700, look: { view: "person", yaw: 1, pitch: 0 } } });
  assert.equal(changed.savedView.schemeId, second);
  assert.equal(changed.savedView.camera.look.view, "person");
  const gone = remove(changed.project, changed.savedView.id);
  assert.equal(gone.project.savedViews, undefined);
  const again = add(gone.project, content(first));
  assert.equal(again.savedView.id, "2");
  assert.deepEqual(JSON.parse(JSON.stringify(again.savedView)).camera, camera());
});

test("модель отказывает пустому имени, неизвестной схеме и неполной камере атомарно", () => {
  const add = mutation("addSavedView");
  const { project, first } = fixture();
  const before = JSON.stringify(project);
  for (const data of [{ ...content(first), name: " " }, content("gone"), { ...content(first), camera: { x: 1, y: 2, look: { view: "around", yaw: 0, pitch: 0 } } }]) assert.throws(() => add(project, data));
  assert.equal(JSON.stringify(project), before);
});


test("удаление схемы оставляет ракурс читаемым: его можно переименовать, заменить и удалить", () => {
  const { project, first, second } = fixture();
  const created = model.addSavedView(project, content(first));
  const removed = model.deleteScheme(created.project, first).project;
  assert.equal(helpers.savedViewApplyPlan(removed, model.findSavedView(removed, created.savedView.id)).code, "missingScheme");
  const renamed = model.updateSavedView(removed, created.savedView.id, { name: "Старый этаж" });
  assert.equal(renamed.savedView.schemeId, first);
  assert.equal(renamed.savedView.name, "Старый этаж");
  const replaced = model.updateSavedView(renamed.project, created.savedView.id, content(second));
  assert.equal(helpers.savedViewApplyPlan(replaced.project, replaced.savedView).ok, true);
  assert.equal(model.deleteSavedView(replaced.project, created.savedView.id).project.savedViews, undefined);
});
