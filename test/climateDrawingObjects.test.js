import { planFiles } from "./fixtures/planFiles.js";
import test from "node:test";
import assert from "node:assert/strict";
import { objectCatalogEntry, objectCatalogKeyByName, objectCatalogDefaults } from "../src/objectCatalog.js";
import { objectModelByKey, objectModelFaceCount, objectModelLimits } from "../src/objectModels/registry.js";
import { objectViewByName } from "../src/objectViews/registry.js";
import { createProject, addScheme, addWall, addSchemeObject, effectiveObjectGeometry, objectDeviceMake, setPlanScale, setPlanOrigin, markPlace } from "../src/model.js";
import { volumeScene } from "../src/volume/scene.js";
import { packProject, unpackProject } from "../src/projectFile.js";

const climate = [["conditioner", "К"], ["breezer", "Б"], ["vent", "ВЕНТ"], ["dehumidifier", "ОВ"], ["thermostat", "ТМ"]];
const added = [...climate.map(([key]) => key), "dehumidifierWall", "ceilingFan", "radiatorThermostaticHead", "manifoldActuator", "kitchenSinkDouble"];
function fixture() {
  const s = addScheme(createProject(), { name: "План", width: 1200, height: 800, imageId: "plan" });
  let p = setPlanScale(s.project, s.scheme.id, { a: { x: .1, y: .5 }, b: { x: .6, y: .5 }, meters: 6 }).project;
  p = setPlanOrigin(p, s.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  p = addWall(p, { schemeId: s.scheme.id, aMm: { x: 0, y: 0 }, bMm: { x: 8000, y: 0 }, thicknessMm: 100 }).project;
  return { project: p, schemeId: s.scheme.id };
}

test("климат и сантехника доступны в трёх реестрах и узнаются по своему имени", () => {
  for (const key of added) {
    const entry = objectCatalogEntry(key), model = objectModelByKey(key);
    assert.ok(entry, key); assert.ok(model, key); assert.ok(objectViewByName(key), key);
    assert.equal(objectCatalogKeyByName(entry.name), key);
    assert.ok(model.parts.length <= objectModelLimits(key).bodies, key);
    assert.ok(objectModelFaceCount(model) <= objectModelLimits(key).faces, key);
  }
  for (const [name, key] of [["Раковина", "sink"], ["Радиатор", "radiator"], ["Шкаф", "cabinet"], ["Двойная кухонная мойка со смесителем", "kitchenSinkDouble"]]) assert.equal(objectCatalogKeyByName(name), key);
});

test("мойка и привод коллектора стоят на заданной отметке относительно пола", () => {
  const { project, schemeId } = fixture();
  for (const [key, bottom, top] of [["kitchenSinkDouble", 650, 1050], ["manifoldActuator", 500, 570]]) {
    const placed = addSchemeObject(project, { schemeId, catalogKey: key, atMm: { x: 2000, y: 2000 }, ...objectCatalogDefaults(key) });
    const body = effectiveObjectGeometry(placed.project, placed.schemeObject);
    assert.equal(body.bottomMm, bottom, key);
    assert.equal(body.topMm, top, key);
  }
});

test("климатическая вещь становится устройством: габарит от вещи и одно тело вместо двух", () => {
  for (const [key, code] of climate) {
    const f = fixture();
    const o = addSchemeObject(f.project, { schemeId: f.schemeId, catalogKey: key, atMm: { x: 2000, y: 200 }, turnDeg: 0, ...objectCatalogDefaults(key) });
    const before = JSON.stringify(o.project);
    const linked = objectDeviceMake(o.project, o.schemeObject.id, o.project.markTypes.find(t => t.code === code).id);
    assert.equal(linked.mark.objectId, o.schemeObject.id);
    assert.equal(markPlace(linked.project, linked.mark).from, "object");
    const scene = volumeScene(linked.project, f.schemeId, { markImages: false });
    const body = scene.faces.filter(face => face.markId === linked.mark.id && !face.line && !face.art);
    const expected = objectModelFaceCount(objectModelByKey(key));
    assert.equal(body.length, expected, key + ": устройство нарисовано дважды");
    assert.ok(body.every(face => face.thing === o.schemeObject.id), key);
    assert.ok(scene.faces.some(face => face.markId === linked.mark.id), key);
    assert.equal(JSON.stringify(o.project), before);
  }
});

test("ZIP сохраняет новые вещи и не меняет уже существующие метки", async () => {
  const f = fixture(), original = JSON.stringify(f.project.marks);
  let p = f.project;
  for (const [i, key] of added.entries()) p = addSchemeObject(p, { schemeId: f.schemeId, catalogKey: key, atMm: { x: 500 + i * 600, y: 1000 }, turnDeg: 0, ...objectCatalogDefaults(key) }).project;
  const before = JSON.stringify(p);
  const loaded = await unpackProject(await packProject(p, planFiles(p)));
  assert.deepEqual(loaded.project.schemeObjects, p.schemeObjects);
  assert.equal(JSON.stringify(p), before);
  assert.equal(JSON.stringify(p.marks), original);
});
