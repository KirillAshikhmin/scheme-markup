import test from "node:test";
import assert from "node:assert/strict";
import { objectCatalogEntry, objectCatalogKeyByName } from "../src/objectCatalog.js";
import { objectModelByKey } from "../src/objectModels/registry.js";
import { objectViewByName } from "../src/objectViews/registry.js";
import { volumeCupboardModel } from "../src/volume/floors.js";
import { createProject, addScheme, addSchemeObject } from "../src/model.js";
import { packProject, unpackProject } from "../src/projectFile.js";

test("двухстворчатый шкаф — отдельный предмет; обычный шкаф не переименован", () => {
  assert.equal(objectCatalogEntry("cabinetDouble").name, "Двухстворчатый шкаф");
  assert.ok(objectViewByName("cabinetDouble"));
  assert.equal(objectCatalogKeyByName("Двухстворчатый шкаф"), "cabinetDouble");
  assert.equal(objectCatalogKeyByName("Шкаф двухстворчатый"), "cabinetDouble");
  assert.equal(objectCatalogKeyByName("Шкаф"), "cabinet");
  assert.equal(objectCatalogKeyByName("Шкаф в прихожей"), "cabinet");
  assert.equal(objectModelByKey("cabinet").parts.filter(p => p.leaf).length, 1);
});

test("две створки распахиваются наружу на противоположных петлях при разных габаритах", () => {
  const model = objectModelByKey("cabinetDouble");
  assert.equal(model.parts.filter(p => p.leaf).length, 2);
  for (const widthMm of [400, 1000, 2400, 4000]) {
    const parts = volumeCupboardModel(model, { widthMm, depthMm: 600, heightMm: 2200 });
    const [left, right, ...extra] = parts.filter(p => p.leaf);
    assert.equal(extra.length, 0);
    assert.equal(left.x, -0.46);
    assert.ok(Math.abs(right.x + right.width - 0.46) < 1e-9);
    assert.ok(left.y < -0.5 && right.y < -0.5);
    assert.deepEqual(parts.find(p => p.name === "case"), model.parts.find(p => p.name === "case"));
  }
});

test("ZIP сохраняет новый шкаф и обычный шкаф без изменения геометрии", async () => {
  const s = addScheme(createProject(), { name: "План" });
  let project = s.project;
  for (const catalogKey of ["cabinet", "cabinetDouble"]) {
    project = addSchemeObject(project, { schemeId: s.scheme.id, catalogKey, atMm: { x: 1000, y: 1000 }, widthMm: 1000, depthMm: 600, heightMm: 2200, turnDeg: 0 }).project;
  }
  const before = JSON.stringify(project);
  const loaded = await unpackProject(await packProject(project, new Map()));
  assert.deepEqual(loaded.project.schemeObjects, project.schemeObjects);
  assert.equal(JSON.stringify(project), before);
});
