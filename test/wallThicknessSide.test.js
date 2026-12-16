import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, addWall, createProject, setWallThickness, splitWall } from "../src/model.js";
import { wallBodyGeometry } from "../src/wallBodyGeometry.js";

function fixture(bMm = { x: 4000, y: 0 }) {
  const s = addScheme(createProject({ name: "Тест" }), { name: "Схема" });
  return addWall(s.project, { schemeId: s.scheme.id, aMm: { x: 0, y: 0 }, bMm, thicknessMm: 100 });
}
function edge(wall, sign) {
  const body = wallBodyGeometry(wall);
  const dx = body.bMm.x - body.aMm.x, dy = body.bMm.y - body.aMm.y;
  const length = Math.hypot(dx, dy);
  return { x: body.aMm.x + dy / length * sign * wall.thicknessMm / 2, y: body.aMm.y - dx / length * sign * wall.thicknessMm / 2 };
}
for (const side of ["left", "right"]) for (const b of [{ x: 4000, y: 0 }, { x: 0, y: 4000 }, { x: 3000, y: 4000 }]) {
  test(`толщина ${side}, ${b.x}/${b.y}: противоположная грань и ось неподвижны`, () => {
    const f = fixture(b), before = JSON.stringify(f.project), fixed = side === "left" ? -1 : 1;
    let p = f.project;
    for (const thickness of [300, 500, 201, 100]) {
      p = setWallThickness(p, f.wall.id, thickness, side).project;
      const wall = p.walls[0];
      assert.deepEqual(wall.aMm, f.wall.aMm);
      assert.deepEqual(wall.bMm, f.wall.bMm);
      const a = edge(wall, fixed), z = edge(f.wall, fixed);
      assert.ok(Math.abs(a.x - z.x) < 1e-8 && Math.abs(a.y - z.y) < 1e-8);
    }
    assert.equal(Object.hasOwn(p.walls[0], "thicknessOffsetMm"), false);
    assert.equal(JSON.stringify(f.project), before);
  });
}
test("симметричная правка не меняет текущий центр тела", () => {
  const f = fixture();
  const p = setWallThickness(f.project, f.wall.id, 300, "left").project;
  const q = setWallThickness(p, f.wall.id, 500).project;
  assert.equal(q.walls[0].thicknessOffsetMm, 100);
  assert.equal(setWallThickness(q, f.wall.id, 500).project, q);
});
test("разделение сохраняет смещение у обоих участков", () => {
  const f = fixture();
  const p = setWallThickness(f.project, f.wall.id, 300, "right").project;
  const split = splitWall(p, f.wall.id, 2000);
  assert.equal(split.first.thicknessOffsetMm, -100);
  assert.equal(split.second.thicknessOffsetMm, -100);
  const q = setWallThickness(split.project, split.second.id, 500, "right").project;
  assert.equal(edge(q.walls[0], 1).y, edge(q.walls[1], 1).y);
});
test("некорректная толщина и сторона отклоняются без частичных изменений", () => {
  const f = fixture(), before = JSON.stringify(f.project);
  for (const value of [0, -1, Infinity, "мусор", 100000]) assert.throws(() => setWallThickness(f.project, f.wall.id, value, "left"));
  assert.throws(() => setWallThickness(f.project, f.wall.id, 300, "bad"));
  assert.equal(JSON.stringify(f.project), before);
});
