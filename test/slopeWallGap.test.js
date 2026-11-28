// Общая стена под скатами: плоский потолок помещения держит стену даже
// тогда, когда скат этого помещения находится на другом участке (ADR 043).
import test from "node:test";
import assert from "node:assert/strict";
import {
  addOutline,
  addOutlineSlope,
  addRoom,
  addScheme,
  addWall,
  createProject,
  setPlanOrigin,
  setPlanScale,
  setRoomWallHeight,
  setWallHeight,
  wallSideProfile,
  wallTopProfile,
} from "../src/model.js";
import { slopeProfileAt } from "../src/slopes.js";
import { volumeScene } from "../src/volume.js";

const rectangle = (left, top, right, bottom) => [
  { x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom },
];

// Стена x=5000, y=1000…7000 толщиной 200. Скат целого помещения даёт
// у стены 1000 мм; сосед без своей высоты имеет плоский потолок 2800 мм.
function wallFixture({ slopedSide = "west", neighbour = "flat", flatHeight = null, sloped = true } = {}) {
  let project = createProject();
  const made = addScheme(project, { name: "Общая стена", imageId: "i", width: 1000, height: 1000 });
  project = made.project;
  const schemeId = made.scheme.id;
  project = setPlanScale(project, schemeId, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = setPlanOrigin(project, schemeId, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const wall = addWall(project, { schemeId, aMm: { x: 5000, y: 1000 }, bMm: { x: 5000, y: 7000 }, thicknessMm: 200 });
  project = wall.project;
  for (const side of ["west", "east"]) {
    const own = side === slopedSide;
    if (!own && neighbour === "street") continue;
    const bounds = side === "west" ? [1000, 4900] : [5100, 9000];
    const room = addRoom(project, { name: side === "west" ? "Западная" : "Восточная" });
    project = room.project;
    if (!own && flatHeight !== null) project = setRoomWallHeight(project, room.room.id, flatHeight).project;
    const outline = addOutline(project, {
      schemeId,
      roomId: room.room.id,
      points: rectangle(bounds[0], 1000, bounds[1], 7000).map(({ x, y }) => ({ x: x / 10000, y: y / 10000 })),
    });
    project = outline.project;
    if (own && sloped) {
      project = addOutlineSlope(project, outline.outline.id, {
        pointsMm: rectangle(bounds[0], 1000, bounds[1], 7000),
        edge: side === "west" ? 1 : 3,
        lowMm: 1000,
        highMm: 2000,
      }).project;
    } else if (!own && neighbour === "partial") {
      project = addOutlineSlope(project, outline.outline.id, {
        pointsMm: rectangle(bounds[0], 4500, bounds[1], 7000),
        edge: 0,
        lowMm: 1400,
        highMm: 2000,
      }).project;
    } else if (!own && neighbour === "remote") {
      project = addOutlineSlope(project, outline.outline.id, {
        pointsMm: rectangle(side === "west" ? 1000 : 7500, 1000, side === "west" ? 2500 : 9000, 7000),
        edge: 0,
        lowMm: 1400,
        highMm: 2000,
      }).project;
    }
  }
  return { project, schemeId, wallId: wall.wall.id };
}

// Проверяем именно сплошность грани, а не самую высокую из её вершин:
// наклонный треугольник с высоким дальним концом тоже может оставить дыру.
function wallCovers(scene, x, y, z) {
  return scene.faces.some((face) => {
    if (face.line || !face.n || Math.abs(face.n.x) < 0.9 || !face.p.every((point) => Math.abs(point.x - x) < 0.01)) return false;
    let positive = false;
    let negative = false;
    for (let index = 0; index < face.p.length; index += 1) {
      const from = face.p[index];
      const to = face.p[(index + 1) % face.p.length];
      const cross = (to.y - from.y) * (z - from.z) - (to.z - from.z) * (y - from.y);
      if (cross > 0.01) positive = true;
      if (cross < -0.01) negative = true;
    }
    return !(positive && negative);
  });
}

function assertWallAt(scene, y, z, covered, message) {
  for (const x of [4900, 5100]) {
    assert.equal(wallCovers(scene, x, y, z), covered, `${message}: x=${x}, y=${y}, z=${z}`);
  }
}

for (const slopedSide of ["west", "east"]) {
  const flatSide = slopedSide === "west" ? "востока" : "запада";
  test(`плоский сосед с ${flatSide} удерживает общую стену на 2800 мм`, () => {
    const base = wallFixture({ slopedSide });
    const profile = wallTopProfile(base.project, base.wallId);
    assert.equal(slopeProfileAt(profile, 1000), 2800);
    assert.equal(slopeProfileAt(profile, 5500), 2800);
    const scene = volumeScene(base.project, base.schemeId, {});
    assertWallAt(scene, 2000, 2700, true, "до плоского потолка должна быть стена");
    assertWallAt(scene, 6500, 2900, false, "выше потолка стены нет");
  });

  test(`скат вдалеке от общей стены не гасит плоский потолок соседа с ${flatSide}`, () => {
    const base = wallFixture({ slopedSide, neighbour: "remote" });
    const profile = wallTopProfile(base.project, base.wallId);
    assert.equal(slopeProfileAt(profile, 1000), 2800, "плоский участок соседа потерян из максимума высот");
    assert.equal(slopeProfileAt(profile, 5500), 2800);
    assertWallAt(volumeScene(base.project, base.schemeId, {}), 2000, 2000, true, "под плоским потолком осталась дыра");
  });

  test(`частичный скат соседа с ${flatSide} оставляет стену под его плоским участком`, () => {
    const base = wallFixture({ slopedSide, neighbour: "partial" });
    const profile = wallTopProfile(base.project, base.wallId);
    assert.equal(slopeProfileAt(profile, 1000), 2800, "вне скатов потолок соседа плоский");
    assert.equal(slopeProfileAt(profile, 4500), 1640, "под скатами выше потолок соседа");
    assert.equal(slopeProfileAt(profile, 5500), 1880);
    const scene = volumeScene(base.project, base.schemeId, {});
    assertWallAt(scene, 2000, 2700, true, "плоская часть должна быть закрыта стеной");
    assertWallAt(scene, 5500, 1500, true, "стена под скатом сохранилась");
    assertWallAt(scene, 5500, 2200, false, "плоская часть не продлевается над скатом");
  });
}

test("плоский участок соседа берёт высоту своего помещения, а не умолчание", () => {
  const base = wallFixture({ neighbour: "partial", flatHeight: 3300 });
  assert.equal(slopeProfileAt(wallTopProfile(base.project, base.wallId), 1000), 3300);
  assertWallAt(volumeScene(base.project, base.schemeId, {}), 2000, 3200, true, "собственная высота помещения потеряна");
});

test("улица не удерживает наружную стену под скатом на 2800 мм", () => {
  const base = wallFixture({ neighbour: "street" });
  assert.equal(slopeProfileAt(wallTopProfile(base.project, base.wallId), 3000), 1000);
  assert.equal(wallSideProfile(base.project, base.wallId, "left"), null, "у улицы нет профиля потолка");
  const scene = volumeScene(base.project, base.schemeId, {});
  assertWallAt(scene, 4000, 900, true, "стена ниже ската должна остаться");
  assertWallAt(scene, 4000, 1500, false, "улица подняла стену выше ската");
});

for (const ownHeight of [1700, 0]) {
  test(`собственная высота стены ${ownHeight} главнее потолков двух сторон`, () => {
    const base = wallFixture({ neighbour: "partial" });
    const project = setWallHeight(base.project, base.wallId, ownHeight).project;
    assert.equal(wallTopProfile(project, base.wallId), null, "собственная высота оставляет стену ровной");
    const scene = volumeScene(project, base.schemeId, {});
    assertWallAt(scene, 2000, 1600, ownHeight > 0, "неверная высота ровной стены");
    assertWallAt(scene, 2000, 2000, false, "потолок перебил собственную высоту стены");
  });
}

test("стена без скатов сохраняет прежнюю высоту и не получает профиль", () => {
  const base = wallFixture({ sloped: false });
  assert.equal(wallTopProfile(base.project, base.wallId), null);
  assert.equal(wallSideProfile(base.project, base.wallId, "left"), null);
  assert.equal(wallSideProfile(base.project, base.wallId, "right"), null);
  assertWallAt(volumeScene(base.project, base.schemeId, {}), 2000, 2700, true, "плоская стена изменилась");
});
