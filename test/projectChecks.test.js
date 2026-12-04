import test from "node:test";
import assert from "node:assert/strict";
import * as checks from "../src/projectChecks.js";
import {
  COMMENT_TYPE_ID, acceptProblem, addEquipment, addMark, addPlacement,
  addScheme, addSchemeObject, createProject, findMark, idsReplace, markAxisSeat, markPlace,
  setMarkControls, setMarkDevice, setMarkDimensions, setMarkObject, setMarkNumber,
  setPlanOrigin, setPlanScale, setTypeSizes,
} from "../src/model.js";

function checkScene({ bridge = true } = {}) {
  const added = addScheme(createProject(), { name: "Этаж", width: 1000, height: 1000 });
  let project = added.project;
  const schemeId = added.scheme.id;
  if (bridge) {
    project = setPlanScale(project, schemeId, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
    project = setPlanOrigin(project, schemeId, { at: { x: 0, y: 0 }, turn: 0 }).project;
  }
  const typeId = project.markTypes.find((type) => type.code === "Т").id;
  project = setTypeSizes(project, typeId, { heightAboveFloor: null }).project;
  const lamp = addMark(project, { schemeId, typeId, points: [{ x: 0.5, y: 0.5 }] });
  return { project: lamp.project, schemeId, typeId, markId: lamp.mark.id };
}
const issuesOf = (scene, code) => checks.projectChecks(scene.project).filter((issue) => issue.code === code);

// Замена проверки null на falsy должна сломать тест нулевой высоты.
test("пропущенная высота отличается от нулевой и наследует умолчание типа", () => {
  let scene = checkScene();
  scene.project = setTypeSizes(scene.project, scene.typeId, { length: null, width: null, depth: null, heightAboveFloor: null }).project;
  assert.equal(issuesOf(scene, "checkMissingHeight").length, 1);
  scene.project = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: 0 }).project;
  assert.equal(issuesOf(scene, "checkMissingHeight").length, 0);
  scene = checkScene();
  scene.project = setTypeSizes(scene.project, scene.typeId, { heightAboveFloor: 2400 }).project;
  assert.equal(issuesOf(scene, "checkMissingHeight").length, 0);
});

test("legacy-потолочная посадка с размерами не требует числовой высоты и не меняет проект", () => {
  for (const own of [false, true]) {
    const scene = checkScene();
    if (own) scene.project = setMarkDimensions(scene.project, scene.markId, { length: 120, width: 90, depth: 60, heightAboveFloor: null }).project;
    scene.project = acceptProblem(scene.project, { key: "checkMissingHeight:" + scene.markId, code: "checkMissingHeight", kind: "warning", message: "Прежнее принятое решение" }).project;
    const before = structuredClone(scene.project);
    const mark = findMark(scene.project, scene.markId);
    assert.equal(markAxisSeat(scene.project, mark), "flat");
    assert.equal(markPlace(scene.project, mark).heightAboveFloor, null);
    assert.equal(issuesOf(scene, "checkMissingHeight").length, 0, own ? "свои размеры" : "размеры типа");
    assert.deepEqual(scene.project, before);
  }
});

test("у связанной вещи без высоты корпуса посадка остаётся неизвестной", () => {
  const scene = checkScene();
  const item = addSchemeObject(scene.project, { schemeId: scene.schemeId, catalogKey: "column", atMm: { x: 1000, y: 1000 }, widthMm: 450, depthMm: 450, heightMm: null, heightAboveFloorMm: 0 });
  scene.project = setMarkObject(item.project, scene.markId, item.schemeObject.id).project;
  const before = structuredClone(scene.project);
  const place = markPlace(scene.project, findMark(scene.project, scene.markId));
  assert.equal(place.from, "object");
  assert.equal(place.heightAboveFloor, null);
  assert.equal(issuesOf(scene, "checkMissingHeight").length, 1);
  assert.deepEqual(scene.project, before);
});

test("комментарии и метки без технического устройства не получают рекомендации", () => {
  const scene = checkScene();
  scene.project = setMarkDevice(scene.project, scene.markId, { kind: "none" }).project;
  scene.project = addMark(scene.project, { schemeId: scene.schemeId, typeId: COMMENT_TYPE_ID, kind: "comment", points: [{ x: 0.2, y: 0.2 }] }).project;
  assert.deepEqual(checks.projectChecks(scene.project), []);
});

test("связанная вещь даёт эффективную высоту и не конфликтует сама с собой", () => {
  const scene = checkScene();
  const item = addSchemeObject(scene.project, { schemeId: scene.schemeId, catalogKey: "table", atMm: { x: 1000, y: 1000 }, widthMm: 1000, depthMm: 1000, heightMm: 800, heightAboveFloorMm: 0 });
  scene.project = setMarkObject(item.project, scene.markId, item.schemeObject.id).project;
  assert.equal(issuesOf(scene, "checkMissingHeight").length, 0);
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 0);
});

test("оборудование и управляющие метки учитываются через существующие назначения", () => {
  const scene = checkScene();
  assert.equal(issuesOf(scene, "checkMissingEquipment").length, 1);
  assert.equal(issuesOf(scene, "checkMissingLightControl").length, 1);
  const model = addEquipment(scene.project, { name: "Светильник" });
  scene.project = addPlacement(model.project, { equipmentId: model.equipment.id, markId: scene.markId }).project;
  const switchType = scene.project.markTypes.find((type) => type.code === "В").id;
  const added = addMark(scene.project, { schemeId: scene.schemeId, typeId: switchType, points: [{ x: 0.1, y: 0.1 }] });
  scene.project = setMarkControls(added.project, added.mark.id, [scene.markId]).project;
  assert.equal(issuesOf(scene, "checkMissingEquipment").length, 1, "без оборудования остался только выключатель");
  assert.ok(!issuesOf(scene, "checkMissingEquipment").some((issue) => issue.markId === scene.markId));
  assert.equal(issuesOf(scene, "checkMissingLightControl").length, 0);
});

test("связанное с точкой оборудование тоже назначено; удалённая модель не считается", () => {
  const scene = checkScene();
  const other = addMark(scene.project, { schemeId: scene.schemeId, typeId: scene.typeId, points: [{ x: 0.1, y: 0.1 }] });
  const equipment = addEquipment(other.project, { name: "Драйвер" });
  scene.project = addPlacement(equipment.project, { equipmentId: equipment.equipment.id, markId: other.mark.id, links: [scene.markId] }).project;
  assert.ok(!issuesOf(scene, "checkMissingEquipment").some((issue) => issue.markId === scene.markId));
  scene.project = { ...scene.project, equipment: [] };
  assert.ok(issuesOf(scene, "checkMissingEquipment").some((issue) => issue.markId === scene.markId));
});

function furnitureScene(options) {
  const scene = checkScene(options);
  scene.project = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: 500 }).project;
  const object = addSchemeObject(scene.project, { schemeId: scene.schemeId, catalogKey: "table", atMm: { x: 5000, y: 5000 }, widthMm: 1000, depthMm: 1000, heightMm: 800, heightAboveFloorMm: 0, turnDeg: 35 });
  return { ...scene, project: object.project, objectId: object.schemeObject.id };
}

test("возможный конфликт мебели требует известного места и пересечения по высоте", () => {
  const scene = furnitureScene();
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 1);
  scene.project = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: 900 }).project;
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 0);
  assert.equal(issuesOf(furnitureScene({ bridge: false }), "checkFurnitureOverlap").length, 0);
  const unknown = furnitureScene();
  unknown.project = { ...unknown.project, schemeObjects: unknown.project.schemeObjects.map((object) => ({ ...object, heightMm: null })) };
  assert.equal(issuesOf(unknown, "checkFurnitureOverlap").length, 0);
});

test("неизвестная высота метки не превращается в конфликт; анализ не меняет объект", () => {
  const scene = furnitureScene();
  scene.project = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: null }).project;
  const before = structuredClone(scene.project);
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 0);
  checks.projectChecks(scene.project);
  assert.deepEqual(scene.project, before);
});

test("ключи рекомендаций стабильны и переезжают вместе с нужными сущностями", () => {
  const scene = furnitureScene();
  const issues = checks.projectChecks(scene.project);
  assert.deepEqual(checks.projectChecks(structuredClone(scene.project)), issues);
  let project = scene.project;
  for (const issue of issues) project = acceptProblem(project, issue).project;
  const moved = idsReplace(project, { marks: { [scene.markId]: "9001" }, schemeObjects: { [scene.objectId]: "9002" } }).project;
  assert.ok(findMark(moved, "9001"));
  assert.ok(moved.accepted.some((record) => record.key === "checkMissingEquipment:9001"));
  assert.ok(moved.accepted.some((record) => record.key === "checkFurnitureOverlap:9001#9002"));
});

test("результат запуска хранится только для того же снимка объекта", () => {
  const scene = checkScene();
  const session = checks.createProjectCheckSession();
  assert.equal(session.status(scene.project), "idle");
  assert.deepEqual(session.issues(scene.project), []);
  const results = session.run(scene.project);
  assert.equal(session.status(scene.project), "ready");
  assert.deepEqual(session.issues(scene.project), results);
  const changed = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: 900 }).project;
  assert.equal(session.status(changed), "stale");
  assert.deepEqual(session.issues(changed), []);
  assert.equal(session.status({ ...changed, id: "other" }), "idle");
});

test("виртуальный выключатель не требует физической установки и оборудования", () => {
  const scene = checkScene();
  scene.project = setMarkDevice(scene.project, scene.markId, { kind: "virtualSwitch" }).project;
  assert.deepEqual(checks.projectChecks(scene.project), []);
});

test("геометрия не расширяет мебель до осевого bbox и пропускает другие категории", () => {
  const scene = checkScene();
  scene.project = setMarkDimensions(scene.project, scene.markId, { heightAboveFloor: 500 }).project;
  // Точка (5000,5000) внутри осевого bbox, но вне узкого повёрнутого стола.
  const table = addSchemeObject(scene.project, { schemeId: scene.schemeId, catalogKey: "table", atMm: { x: 5400, y: 5400 }, widthMm: 2000, depthMm: 100, heightMm: 800, heightAboveFloorMm: 0, turnDeg: -45 });
  scene.project = table.project;
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 0);
  const appliance = addSchemeObject(scene.project, { schemeId: scene.schemeId, catalogKey: "fridge", atMm: { x: 5000, y: 5000 }, widthMm: 1000, depthMm: 1000, heightMm: 1800, heightAboveFloorMm: 0 });
  scene.project = appliance.project;
  assert.equal(issuesOf(scene, "checkFurnitureOverlap").length, 0);
});


test("управление любым участником общего аксессуара распространяется на всё обозначение", () => {
  const scene = checkScene();
  const second = addMark(scene.project, { schemeId: scene.schemeId, typeId: scene.typeId, points: [{ x: 0.7, y: 0.5 }] });
  const firstMark = findMark(second.project, scene.markId);
  let project = setMarkNumber(second.project, second.mark.id, firstMark.number).project;
  const switchType = project.markTypes.find((type) => type.code === "В").id;
  const controller = addMark(project, { schemeId: scene.schemeId, typeId: switchType, points: [{ x: 0.1, y: 0.1 }] });
  project = controller.project;
  assert.equal(checks.projectChecks(project).filter((issue) => issue.code === "checkMissingLightControl").length, 2);
  for (const target of [scene.markId, second.mark.id]) {
    const linked = setMarkControls(project, controller.mark.id, [target]).project;
    assert.equal(checks.projectChecks(linked).filter((issue) => issue.code === "checkMissingLightControl").length, 0, "неучтён участник " + target);
  }
  // Совпадение только номера у другого типа — отдельный аксессуар.
  const otherType = project.markTypes.find((type) => type.code === "С").id;
  const third = addMark(project, { schemeId: scene.schemeId, typeId: otherType, points: [{ x: 0.8, y: 0.5 }] });
  const linked = setMarkControls(third.project, controller.mark.id, [scene.markId]).project;
  assert.ok(checks.projectChecks(linked).some((issue) => issue.code === "checkMissingLightControl" && issue.markId === third.mark.id));
});
