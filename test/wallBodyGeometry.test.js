import test from "node:test";
import assert from "node:assert/strict";
import { wallBodyGeometry } from "../src/wallBodyGeometry.js";

const axis = { aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 };

test("тело старой симметричной стены возвращается без изменения", () => {
  assert.equal(wallBodyGeometry(axis), axis);
  assert.equal(wallBodyGeometry(null), null);
});

test("смещение тела не меняет ось и не применяется повторно", () => {
  const wall = { ...axis, thicknessMm: 300, thicknessOffsetMm: 100 };
  const before = JSON.stringify(wall);
  const body = wallBodyGeometry(wall);
  assert.deepEqual(body.aMm, { x: 0, y: -100 });
  assert.deepEqual(body.bMm, { x: 4000, y: -100 });
  assert.equal(body.aMm.y + body.thicknessMm / 2, 50);
  assert.equal(wallBodyGeometry(body), body);
  assert.equal(JSON.stringify(wall), before);
});

test("физическое смещение наклонной стены идёт по нормали", () => {
  const body = wallBodyGeometry({ ...axis, bMm: { x: 3000, y: 4000 }, thicknessOffsetMm: -100 });
  assert.deepEqual(body.aMm, { x: -80, y: 60 });
  assert.deepEqual(body.bMm, { x: 2920, y: 4060 });
});
