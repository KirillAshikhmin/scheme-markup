import test from "node:test";
import assert from "node:assert/strict";
import { addOutline, addRoom, addScheme, createProject, planFractionToMm, setPlanOrigin, setPlanScale } from "../src/model.js";
import { drawOutlines, outlineLabelBox } from "../src/render.js";
import { workshopEnsureSheet } from "../src/panels/workshop.js";
import { packProject, unpackProject } from "../src/projectFile.js";

function drawingRoomsFixture(image = false) {
  const added = addScheme(createProject({ name: "Проверка" }), { name: "Этаж", ...(image ? { imageId: "image", width: 1200, height: 800 } : {}) });
  let project = added.project;
  if (image) {
    project = setPlanScale(project, added.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 12 }).project;
    project = setPlanOrigin(project, added.scheme.id, { at: { x: 0.3, y: 0.4 }, turn: 90 }).project;
  } else project = workshopEnsureSheet(project, added.scheme.id).project;
  const room = addRoom(project, "Комната");
  project = addOutline(room.project, { schemeId: added.scheme.id, roomId: room.room.id, points: [
    { x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.6 },
  ] }).project;
  return { project, scheme: project.schemes[0] };
}

for (const image of [false, true]) test(`помещения чертежа: ${image ? "повёрнутая подложка" : "пустой лист"}`, () => {
  const { project, scheme } = drawingRoomsFixture(image);
  const before = JSON.stringify(project);
  const calls = [];
  const ctx = new Proxy({}, { get: (_, key) => (...args) => calls.push([key, ...args]), set: () => true });
  const pointToScreen = (point) => {
    const mm = planFractionToMm(project, scheme.id, point);
    return { x: 500 + mm.x * 0.1, y: 350 + mm.y * 0.1 };
  };
  drawOutlines(ctx, { project, scheme, view: { zoom: 1 }, pointToScreen });
  const first = pointToScreen({ x: 0.4, y: 0.4 });
  assert.deepEqual(calls.find(([key]) => key === "moveTo"), ["moveTo", first.x, first.y]);
  assert.ok(calls.some(([key, value]) => key === "fillText" && value === "Комната"));
  const label = outlineLabelBox(project, scheme, project.outlines[0], { zoom: 1 }, pointToScreen);
  const center = pointToScreen({ x: 0.5, y: 0.5 });
  assert.ok(Math.abs(label.x + label.width / 2 - center.x) < 1e-8);
  assert.ok(Math.abs(label.y - center.y) < 1e-8);
  assert.equal(JSON.stringify(project), before);
});

test("схема без подложки сохраняется и открывается вместе с помещением", async () => {
  const { project, scheme } = drawingRoomsFixture();
  const restored = await unpackProject(await packProject(project, new Map()));
  assert.deepEqual(restored.project.schemes, project.schemes);
  assert.deepEqual(restored.project.outlines, project.outlines);
  assert.deepEqual(restored.project.rooms, project.rooms);
  assert.equal(restored.images.size, 0);
  assert.equal(restored.project.schemes[0].imageId, scheme.imageId);
});
