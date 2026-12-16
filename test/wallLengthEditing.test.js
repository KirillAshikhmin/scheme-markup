import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, addWall, addOpening, createProject, setWallLength, wallLengthMm } from "../src/model.js";

function fixture(bMm = { x: 4000, y: 0 }) {
  const s = addScheme(createProject({ name: "Тест" }), { name: "Схема" });
  const a = addWall(s.project, { schemeId: s.scheme.id, aMm: { x: 0, y: 0 }, bMm, thicknessMm: 100 });
  const b = addWall(a.project, { schemeId: s.scheme.id, aMm: bMm, bMm: { x: bMm.x, y: bMm.y + 3000 }, thicknessMm: 100 });
  return { project: b.project, schemeId: s.scheme.id, wall: a.wall, neighbor: b.wall };
}

test("длина стены: начало неподвижно, общий узел соседней стены перемещается", () => {
  const f = fixture();
  const before = JSON.stringify(f.project);
  const result = setWallLength(f.project, f.wall.id, 6000);
  assert.equal(result.changed, true);
  assert.deepEqual(result.project.walls[0].aMm, { x: 0, y: 0 });
  assert.deepEqual(result.project.walls[0].bMm, { x: 6000, y: 0 });
  assert.deepEqual(result.project.walls[1].aMm, { x: 6000, y: 0 });
  assert.deepEqual(result.project.walls[1].bMm, f.neighbor.bMm);
  assert.equal(JSON.stringify(f.project), before);
  assert.equal(setWallLength(result.project, f.wall.id, 6000).project, result.project);
});

test("длина наклонной стены меняется вдоль её направления", () => {
  const f = fixture({ x: 3000, y: 4000 });
  const result = setWallLength(f.project, f.wall.id, 2500);
  assert.deepEqual(result.project.walls[0].bMm, { x: 1500, y: 2000 });
  assert.equal(wallLengthMm(result.project.walls[0]), 2500);
});

test("длина стены не меняет совпадающий узел другой схемы", () => {
  const f = fixture();
  const other = addScheme(f.project, { name: "Другая" });
  const a = addWall(other.project, { schemeId: other.scheme.id, aMm: f.wall.bMm, bMm: { x: 5000, y: 0 }, thicknessMm: 100 });
  const result = setWallLength(a.project, f.wall.id, 6000);
  assert.deepEqual(result.project.walls.at(-1), a.wall);
});

for (const value of [0, -10, "мусор", Infinity, 1e20]) test(`длина стены: отказ для ${value}`, () => {
  const f = fixture();
  assert.throws(() => setWallLength(f.project, f.wall.id, value));
});

test("укорочение под проёмом отклоняется без изменения исходного объекта", () => {
  const f = fixture();
  const a = addOpening(f.project, { wallId: f.wall.id, kind: "door", atMm: 3000, widthMm: 900, heightMm: 2000, bottomMm: 0 });
  const before = JSON.stringify(a.project);
  assert.throws(() => setWallLength(a.project, f.wall.id, 2000));
  assert.equal(JSON.stringify(a.project), before);
});

test("отказ соседней стены не оставляет частичной правки", () => {
  const f = fixture();
  // Новый конец первой стены совпал бы с дальним концом соседней.
  const a = addWall(f.project, { schemeId: f.schemeId, aMm: f.wall.bMm, bMm: { x: 6000, y: 0 }, thicknessMm: 100 });
  const before = JSON.stringify(a.project);
  assert.throws(() => setWallLength(a.project, f.wall.id, 6000));
  assert.equal(JSON.stringify(a.project), before);
});
