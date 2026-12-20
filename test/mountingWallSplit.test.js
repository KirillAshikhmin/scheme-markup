import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import { hitTest, labelBox, visibleMark } from "../src/render.js";
import { routingPlanLabels } from "../src/routing/render.js";
import { routingEndpointFromMark } from "../src/routing/geometry.js";
import { packProject, unpackProject } from "../src/projectFile.js";
import { clearHistory, pushCommand, undo, redo } from "../src/history.js";

function scene() {
  const scheme = m.addScheme(m.createProject(), { name: "План", width: 1000, height: 1000 });
  const schemeId = scheme.scheme.id;
  let p = m.setPlanScale(scheme.project, schemeId, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  p = m.setPlanOrigin(p, schemeId, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const wall = m.addWall(p, { schemeId, aMm: { x: 0, y: 2000 }, bMm: { x: 5000, y: 2000 }, thicknessMm: 200 });
  const mark = m.addMark(wall.project, { schemeId, typeId: p.markTypes.find(t => t.code === "Р").id, points: [{ x: .2, y: .3 }] });
  return { project: mark.project, wallId: wall.wall.id, schemeId, id: mark.mark.id };
}

function mounted(project, target, wallId, alongMm, face = "right", connectionPoints) {
  const result = m.setEntityMounting(project, target, { mounting: {
    host: { kind: "wall", id: wallId, face }, position: { alongMm, normalMm: 20 },
    orientation: "upright", elevation: { reference: "floor", anchor: "center", offsetMm: 1000 }, source: "manual",
  }, connectionPoints });
  assert.deepEqual(result.problems, []);
  return result.project;
}

function checkPlacement(project, id, x, y) {
  const mark = m.findMark(project, id);
  const scheme = m.findScheme(project, mark.schemeId);
  const [{ point, points }] = routingPlanLabels(project, scheme.id);
  assert.deepEqual(point, { x, y });
  assert.deepEqual(points, [point]);
  const endpoint = routingEndpointFromMark(project, id, 1000);
  assert.deepEqual(endpoint.position, { xMm: x, yMm: y, zRef: "floor", offsetMm: 1000 });
  assert.deepEqual(visibleMark(project, mark).points, [{ x: x / 10000, y: y / 10000 }]);
  const view = { zoom: 1, offsetX: 0, offsetY: 0, markSize: 10, labelSize: 12 };
  assert.equal(hitTest(project, scheme, { x: x / 10, y: y / 10 }, view, null)?.markId, id);
  const box = labelBox(project, scheme, mark, view);
  assert.ok(Math.hypot(box.x - box.dx - x / 10, box.y - box.dy - y / 10) < 1e-6);
  assert.deepEqual(mark.points, [{ x: .2, y: .3 }]);
}

test("знак, клик, подпись и конец кабеля совпадают на плане и следуют за обеими гранями стены", () => {
  const { project, id, wallId } = scene();
  checkPlacement(project, id, 2000, 3000);
  for (const [face, y] of [["left", 1880], ["right", 2120]]) {
    const placed = mounted(project, { kind: "mark", id }, wallId, 3500, face);
    checkPlacement(placed, id, 3500, y);
    const moved = m.updateWall(placed, wallId, { aMm: { x: 0, y: 2500 }, bMm: { x: 5000, y: 2500 } });
    checkPlacement(moved.project, id, 3500, y + 500);
  }
});

test("подпись блока стоит между установленными метками, включая метку с монтажом на вещи", () => {
  const { project, id, wallId, schemeId } = scene();
  const other = m.addMark(project, { schemeId, typeId: project.marks[0].typeId, points: [{ x: .7, y: .6 }] });
  const tv = m.addSchemeObject(other.project, { schemeId, catalogKey: "tv", atMm: { x: 300, y: 400 }, widthMm: 400, depthMm: 40, heightMm: 200 });
  const linked = m.setMarkObject(tv.project, other.mark.id, tv.schemeObject.id).project;
  const block = m.joinToBlock(linked, id, other.mark.id).project;
  const first = mounted(block, { kind: "mark", id }, wallId, 1500);
  const placed = mounted(first, { kind: "object", id: tv.schemeObject.id }, wallId, 3500);
  const labels = routingPlanLabels(placed, schemeId);
  assert.equal(labels.length, 1);
  assert.deepEqual(labels[0].points, [{ x: 1500, y: 2120 }, { x: 3500, y: 2120 }]);
  assert.deepEqual(labels[0].point, { x: 2500, y: 2120 });
  const view = { zoom: 1, offsetX: 0, offsetY: 0, markSize: 10, labelSize: 12 };
  const scheme = m.findScheme(placed, schemeId);
  const box = labelBox(placed, scheme, placed.groups[0], view);
  assert.ok(Math.hypot(box.x - box.dx - 250, box.y - box.dy - 212) < 1e-6);
  assert.equal(hitTest(placed, scheme, { x: box.x + 1, y: box.y }, view, null)?.groupId, placed.groups[0].id);
});

test("метки и вещи до разреза остаются на первой стене, на шве и после него едут со второй", async () => {
  const { project, id, wallId, schemeId } = scene();
  const tv = m.addSchemeObject(project, { schemeId, catalogKey: "tv", atMm: { x: 300, y: 400 }, widthMm: 400, depthMm: 40, heightMm: 200 });
  for (const along of [1500, 2000, 3500]) {
    const manual = m.setMarkWall(tv.project, id, { wallId, atMm: along }, { manual: true }).project;
    const mark = mounted(manual, { kind: "mark", id }, wallId, along);
    const before = mounted(mark, { kind: "object", id: tv.schemeObject.id }, wallId, along, "left");
    const snapshot = structuredClone(before);
    const { project: split, second } = m.splitWall(before, wallId, 2000);
    const expectedId = along < 2000 ? wallId : second.id;
    const expectedAlong = along < 2000 ? along : along - 2000;
    for (const entity of [split.marks[0], split.schemeObjects[0]]) {
      assert.equal(entity.mounting.host.id, expectedId);
      assert.deepEqual(entity.mounting.position, { alongMm: expectedAlong, normalMm: 20 });
    }
    assert.equal(split.marks[0].wallId, expectedId);
    assert.equal(split.marks[0].wallAtMm, expectedAlong);
    assert.equal(split.marks[0].wallManual, true);
    assert.deepEqual(before, snapshot);
    checkPlacement(split, id, along, 2120);
    const opened = (await unpackProject(await packProject(split, new Map()))).project;
    const moved = m.updateWall(opened, second.id, { aMm: { x: 2000, y: 2500 }, bMm: { x: 5000, y: 2500 } }).project;
    const dy = along < 2000 ? 0 : 500;
    checkPlacement(moved, id, along, 2120 + dy);
    assert.deepEqual(m.effectiveObjectGeometry(moved, moved.schemeObjects[0]).pointMm, { x: along, y: 1880 + dy });
  }
});

test("разрез переносит начало отсчёта вводов стены вместе с вещью и связанной меткой за один шаг истории", () => {
  const { project, id, wallId, schemeId } = scene();
  const tv = m.addSchemeObject(project, { schemeId, catalogKey: "tv", atMm: { x: 300, y: 400 }, widthMm: 400, depthMm: 40, heightMm: 200 });
  const entry = (reference, xMm) => ({ reference, source: "manual", position: { xMm, yMm: 10, zMm: 100 } });
  const object = mounted(tv.project, { kind: "object", id: tv.schemeObject.id }, wallId, 3500, "right",
    [entry("host", 3510), entry("body", 50), entry("floor", 3500)]);
  const linked = m.setMarkObject(object, id, tv.schemeObject.id).project;
  const before = m.setEntityMounting(linked, { kind: "mark", id }, { connectionPoints: [entry("host", 3550)] }).project;
  const { project: after, second } = m.splitWall(before, wallId, 2000);
  let current = after;
  clearHistory();
  pushCommand({ undo: () => { current = before; }, redo: () => { current = after; } });
  undo();
  assert.equal(current.schemeObjects[0].mounting.host.id, wallId);
  assert.deepEqual(current.mountingConnections.map(c => c.position.xMm), [3510, 50, 3500, 3550]);
  redo();
  assert.equal(current.schemeObjects[0].mounting.host.id, second.id);
  assert.deepEqual(current.mountingConnections.map(c => c.position.xMm), [1510, 50, 3500, 1550]);
  const connectionPointId = current.mountingConnections.at(-1).id;
  assert.deepEqual(routingEndpointFromMark(current, id, null, { connectionPointId }).position,
    { xMm: 3550, yMm: 2110, zRef: "floor", offsetMm: 100 });
  clearHistory();
});

test("проверка замечает монтаж за концом укороченной стены, не меняя заданную координату", () => {
  const { project, id, wallId, schemeId } = scene();
  const tv = m.addSchemeObject(project, { schemeId, catalogKey: "tv", atMm: { x: 300, y: 400 }, widthMm: 400, depthMm: 40, heightMm: 200 });
  const mark = mounted(tv.project, { kind: "mark", id }, wallId, 3500);
  const placed = mounted(mark, { kind: "object", id: tv.schemeObject.id }, wallId, 3500);
  const shortened = m.updateWall(placed, wallId, { bMm: { x: 2000, y: 2000 } }).project;
  const issues = m.validate(shortened).map(p => p.code);
  assert.ok(issues.includes("mountingMarkInvalid"));
  assert.ok(issues.includes("mountingObjectInvalid"));
  assert.equal(shortened.marks[0].mounting.position.alongMm, 3500);
});
