import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";

import * as editing from "../src/slopeEditing.js";
const rectangle = () => ({
  pointsMm: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }],
  edge: 2, lowMm: 1000, highMm: 3000,
});
function fixture() {
  const scheme = model.addScheme(model.createProject(), { name: "Этаж", imageId: "i", width: 1000, height: 1000 });
  const room = model.addRoom(scheme.project, { name: "Комната" });
  const outline = model.addOutline(room.project, { schemeId: scheme.scheme.id, roomId: room.room.id,
    points: [{ x: 0, y: 0 }, { x: 0.4, y: 0 }, { x: 0.4, y: 0.3 }, { x: 0, y: 0.3 }] });
  const added = model.addOutlineSlope(outline.project, outline.outline.id, rectangle());
  return { project: added.project, outlineId: outline.outline.id };
}
function patch(slope, handle, point) {
  assert.equal(typeof editing.slopeContourPatch, "function", "операция правки контура отсутствует");
  return editing.slopeContourPatch(slope, handle, point);
}

test("вершина ската меняет границу, сохраняя высоты и кромку; исходник неизменен", () => {
  const original = rectangle();
  const changed = patch(original, { kind: "vertex", index: 1 }, { x: 4500, y: 100 });
  const f = fixture();
  const result = model.updateOutlineSlope(f.project, f.outlineId, 0, changed);
  assert.deepEqual(result.slope.pointsMm, [{ x: 0, y: 0 }, { x: 4500, y: 100 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }]);
  assert.equal(result.slope.edge, 2);
  assert.equal(result.slope.lowMm, 1000);
  assert.equal(result.slope.highMm, 3000);
  assert.deepEqual(original, rectangle());
  assert.deepEqual(model.findOutline(f.project, f.outlineId).slopes[0], rectangle());
});

test("разбивка ребра переносит номер кромки, включая замыкающее ребро", () => {
  for (const [at, edge, want] of [[0, 2, 3], [2, 2, 2], [3, 2, 2], [1, 3, 4], [3, 3, 3]]) {
    const next = patch({ ...rectangle(), edge }, { kind: "insert", index: at }, { x: 2000, y: 0 });
    assert.equal(next.pointsMm.length, 5);
    assert.equal(next.edge, want, `вставка после ${at}, кромка ${edge}`);
    assert.deepEqual(next.pointsMm[at + 1], { x: 2000, y: 0 });
  }
});

test("удаление точки сохраняет прежнюю кромку или выбирает объединённое ребро", () => {
  for (const [at, edge, want] of [[0, 2, 1], [1, 2, 1], [3, 2, 2], [2, 2, 1], [0, 0, 2], [0, 3, 2], [3, 3, 2]]) {
    const next = patch({ ...rectangle(), edge }, { kind: "remove", index: at });
    assert.equal(next.pointsMm.length, 3);
    assert.equal(next.edge, want, `удаление ${at}, кромка ${edge}`);
  }
});

test("вставку и удаление на замыкающем ребре можно выполнить без изменения плоскости", () => {
  const f = fixture();
  const initial = { ...rectangle(), edge: 3 };
  let result = model.updateOutlineSlope(f.project, f.outlineId, 0, initial);
  result = model.updateOutlineSlope(result.project, f.outlineId, 0, patch(initial, { kind: "insert", index: 3 }, { x: 0, y: 1500 }));
  result = model.updateOutlineSlope(result.project, f.outlineId, 0, patch(result.slope, { kind: "remove", index: 4 }));
  assert.deepEqual(result.slope, initial);
});

test("двойной щелчок не может оставить скату две вершины", () => {
  const f = fixture();
  const triangle = { ...rectangle(), pointsMm: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 0, y: 3000 }], edge: 0 };
  const result = model.updateOutlineSlope(f.project, f.outlineId, 0, triangle);
  assert.throws(() => model.updateOutlineSlope(result.project, f.outlineId, 0, patch(triangle, { kind: "remove", index: 1 })), /трёх точек/);
  assert.deepEqual(model.findOutline(result.project, f.outlineId).slopes[0], triangle);
});

test("модель отклоняет самопересечение даже при ненулевой площади", () => {
  const f = fixture();
  const pointsMm = [{ x: 0, y: 0 }, { x: 4000, y: 3000 }, { x: 4000, y: 0 }, { x: 0, y: 2000 }];
  assert.throws(() => model.updateOutlineSlope(f.project, f.outlineId, 0, { pointsMm }), /пересек|контур/i);
  assert.deepEqual(model.findOutline(f.project, f.outlineId).slopes[0], rectangle());
});

test("модель отклоняет повторную соседнюю вершину и возвращающееся по себе ребро", () => {
  const f = fixture();
  const duplicate = { pointsMm: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], edge: 3 };
  assert.throws(() => model.updateOutlineSlope(f.project, f.outlineId, 0, duplicate), /контур|вершин/i);
  const backtrack = { pointsMm: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 2000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], edge: 3 };
  assert.throws(() => model.updateOutlineSlope(f.project, f.outlineId, 0, backtrack), /контур|пересек/i);
});

test("вогнутый простой контур допустим, повторная запись не создаёт изменения", () => {
  const f = fixture();
  const pointsMm = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 2000, y: 1500 }, { x: 0, y: 3000 }];
  const result = model.updateOutlineSlope(f.project, f.outlineId, 0, { pointsMm, edge: 0 });
  assert.equal(result.changed, true);
  const again = model.updateOutlineSlope(result.project, f.outlineId, 0, { pointsMm });
  assert.equal(again.changed, false);
  assert.equal(again.project, result.project);
});

test("устаревшая ручка не правит чужую вершину", () => {
  for (const handle of [{ kind: "vertex", index: -1 }, { kind: "insert", index: 4 }, { kind: "remove", index: 1.5 }, { kind: "extend", index: 1 }]) {
    assert.equal(patch(rectangle(), handle, { x: 2, y: 3 }), null);
  }
});
