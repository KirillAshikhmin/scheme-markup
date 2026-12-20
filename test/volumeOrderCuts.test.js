import test from "node:test";
import assert from "node:assert/strict";
import { volumeFace } from "../src/volume/faces.js";
import { volumeFrame, volumeOrderTree, volumeOrderWalk } from "../src/volume.js";

function areaMm2(points) {
  return Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p.x * q.y - q.x * p.y;
  }, 0)) / 2;
}

// Плоскость удалённой стены делит П-образную поверхность поперёк выреза.
function cutScene(moving) {
  const wall = volumeFace([[5, 0], [6, 0], [6, 2], [5, 2]].map(([x, z]) => ({ x: x * 1000, y: 2000, z: z * 1000 })), [30, 50, 70]);
  const outline = [[0, 0], [4, 0], [4, 4], [3, 4], [3, 1], [1, 1], [1, 4], [0, 4]];
  const face = volumeFace(outline.map(([x, y]) => ({ x: x * 1000, y: y * 1000, z: 1000 })), [40, 60, 80]);
  if (moving) face.doorId = "d";
  const cuts = [];
  const faces = [wall, face];
  return { wall, face, faces, cuts, order: volumeOrderTree(faces, cuts) };
}

for (const moving of [false, true]) {
  test("BSP сохраняет разрыв между частями одной грани " + (moving ? "при вставке полотна" : "в неподвижном дереве"), () => {
    const scene = cutScene(moving);
    const eye = { at: { x: 2000, y: 2000, z: 5000 }, yaw: 0, pitch: -Math.PI / 2 };
    const polygons = volumeFrame(scene, eye, { width: 800, height: 800 });
    for (const { xy } of polygons) {
      for (let i = 0; i < xy.length; i += 2) {
        const ax = xy[i] - 400, ay = xy[i + 1] - 400;
        const bx = xy[(i + 2) % xy.length] - 400, by = xy[(i + 3) % xy.length] - 400;
        assert.ok(Math.abs(ax * by - ay * bx) > 1e-8 || ax * bx + ay * by >= 0, "обводка пересекает середину выреза");
      }
    }
    for (const y of [0, 4000]) {
      const sorted = volumeOrderWalk(scene.order, { ...eye.at, y });
      const divider = sorted.indexOf(scene.wall);
      assert.ok(divider > 0 && divider < sorted.length - 1);
      let area = 0;
      sorted.forEach((face, index) => {
        if (face === scene.wall) return;
        assert.equal(face.doorId, scene.face.doorId);
        assert.ok(face.p.every(p => (p.y - 2000) * (y - 2000) * (index - divider) >= 0));
        area += areaMm2(face.p);
      });
      assert.equal(area, 10000000);
    }
    // При переносе этажа движутся только исходные точки и зарегистрированные резы.
    for (const p of [...scene.face.p, ...scene.cuts]) p.z += 3000;
    for (const face of volumeOrderWalk(scene.order, eye.at)) {
      if (face !== scene.wall) assert.ok(face.p.every(p => p.z === 4000));
    }
  });
}

test("касание в пределах допуска BSP не затягивает противоположную часть заливки", () => {
  const { wall } = cutScene(false);
  const outline = [[0, 0], [2000, 1999.97], [4000, 0], [4000, 4000], [0, 4000]];
  const shade = volumeFace(outline.map(([x, y]) => ({ x, y, z: 1000 })), [40, 60, 80]);
  shade.shadow = 0.4;
  const faces = [wall, shade];
  const order = volumeOrderTree(faces, []);
  const eye = { at: { x: 2000, y: 2000, z: 5000 }, yaw: 0, pitch: -Math.PI / 2 };
  const polygons = volumeFrame({ faces, order }, eye, { width: 800, height: 800 });
  assert.ok(polygons.length >= 2 && polygons.every(p => p.soft));
  const pieces = volumeOrderWalk(order, eye.at).filter(face => face !== wall);
  assert.equal(pieces.reduce((sum, piece) => sum + areaMm2(piece.p), 0), 12000060);
});
