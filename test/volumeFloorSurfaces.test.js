import test from "node:test";
import assert from "node:assert/strict";
import { createProject, addScheme, setPlanScale, setPlanOrigin, addRoom, addOutline, addWall, addOpening, planMmToFraction, setRoomFloor, setRoomPaint } from "../src/model.js";
import { volumeScene } from "../src/volume/scene.js";
import { volumePointInside, volumeRoomKeyAt } from "../src/volume/shapes.js";
import { volumeFace, volumeIsFloor } from "../src/volume/faces.js";
import { volumeFloorFaces } from "../src/volume/floors.js";
import { volumeFloorSurfaceFaces } from "../src/volume/floorSurfaces.js";
import { VOLUME_FLOOR_RGB } from "../src/volume/measures.js";

function thresholdFixture(overlap = false, concave = false) {
  const added = addScheme(createProject(), { name: "Этаж", width: 1000, height: 1000, imageId: "plan" });
  const schemeId = added.scheme.id;
  let project = setPlanScale(added.project, schemeId, { a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 }, meters: 10 }).project;
  project = setPlanOrigin(project, schemeId, { at: { x: 0.5, y: 0.5 }, turn: 0 }).project;
  const roomIds = [];
  const outlines = [
    [[-3900, -1900], [overlap ? 20 : -100, -1900], [overlap ? 20 : -100, 1900], ...(concave ? [[-1600, 1900], [-1600, 800], [-3900, 800]] : [[-3900, 1900]])],
    [[overlap ? -30 : 100, -1900], [3900, -1900], [3900, 1900], [overlap ? -30 : 100, 1900]],
  ];
  for (const [index, points] of outlines.entries()) {
    const addedRoom = addRoom(project, "Помещение " + (index + 1)); project = addedRoom.project; roomIds.push(addedRoom.room.id);
    project = setRoomPaint(project, addedRoom.room.id, "floor", index === 0 ? "#c04020" : "#2040c0").project;
    project = addOutline(project, { schemeId, roomId: addedRoom.room.id, points: points.map(([x, y]) => planMmToFraction(project, schemeId, { x, y })) }).project;
  }
  const walls = [ [[-4000,-2000],[4000,-2000]], [[4000,-2000],[4000,2000]], [[4000,2000],[-4000,2000]], [[-4000,2000],[-4000,-2000]], [[0,-2000],[0,2000]] ];
  let divider;
  for (const [a,b] of walls) { const result = addWall(project, { schemeId, aMm: { x:a[0], y:a[1] }, bMm: { x:b[0], y:b[1] }, thicknessMm:200 }); project=result.project; divider=result.wall; }
  project = addOpening(project, { wallId: divider.id, kind: "door", atMm: 1600, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 }).project;
  return { project, schemeId, roomIds };
}
function thresholdFloorFaces(scene) { return scene.faces.filter(face => !face.line && !face.thing && !face.markId && volumeIsFloor(face) && face.n.z > 0.99); }
function thresholdHits(faces, x, y) { return faces.filter(face => volumePointInside({ x, y }, face.p)); }

test("пол двери и напуск на комнату покрыты ровно одной видимой поверхностью", () => {
  for (const overlap of [false, true]) {
    const { project, schemeId } = thresholdFixture(overlap);
    const before = structuredClone(project);
    const floors = thresholdFloorFaces(volumeScene(project, schemeId, { order: false }));
    for (const x of [-190.3, -130.3, -90.3, -20.3, 0.3, 19.3, 60.3, 130.3, 190.3]) {
      assert.equal(thresholdHits(floors, x, 37.7).length, 1, `совпавший пол или щель: x=${x}, overlap=${overlap}`);
    }
    assert.deepEqual(project, before, "исправление отрисовки не меняет чертёж");
  }
});

test("пересекающиеся контуры сохраняют цвет и помещение первого пола", () => {
  const { project, schemeId, roomIds } = thresholdFixture(true);
  const scene = volumeScene(project, schemeId, { order: false });
  const hit = thresholdHits(thresholdFloorFaces(scene), -10.3, 37.7);
  assert.equal(hit.length, 1);
  const owner = volumeRoomKeyAt(scene.rooms, { x: -10.3, y: 37.7 });
  assert.equal(hit[0].room, owner);
  assert.deepEqual(hit[0].rgb, scene.rooms.find(room => room.roomId === owner).floorRgb);
  assert.equal(thresholdHits(thresholdFloorFaces(scene), 500.3, 37.7)[0].room, roomIds[1]);
});

test("невыпуклый пол не затягивает пустую часть комнаты после устранения наложений", () => {
  const { project, schemeId } = thresholdFixture(true, true);
  const floors = thresholdFloorFaces(volumeScene(project, schemeId, { order: false }));
  assert.equal(thresholdHits(floors, -2400.3, 1200.7).length, 0);
  assert.equal(thresholdHits(floors, -1000.3, 1200.7).length, 1);
  assert.equal(thresholdHits(floors, -30.3, 37.7).length, 1);
});

test("снятый пол остаётся отверстием, порог соседней комнаты сохраняется", () => {
  const fixture = thresholdFixture();
  const project = setRoomFloor(fixture.project, fixture.roomIds[1], false).project;
  const floors = thresholdFloorFaces(volumeScene(project, fixture.schemeId, { order: false, upper: true }));
  assert.equal(thresholdHits(floors, 500.3, 37.7).length, 0);
  assert.equal(thresholdHits(floors, -130.3, 37.7).length, 1);
});

test("куски пола поднимаются на этаж один раз и сохраняют ровную отметку", () => {
  const { project, schemeId } = thresholdFixture(true, true);
  const scene = volumeScene(project, schemeId, { order: false });
  const before = scene.faces.map(face => face.p.map(point => ({ ...point })));
  volumeFloorFaces(scene.faces, { baseMm: 3000, shiftMm: { x: 1200, y: -700 }, floor: schemeId });
  scene.faces.forEach((face, index) => face.p.forEach((point, at) => {
    assert.equal(point.z, before[index][at].z + 3000);
    assert.equal(point.x, before[index][at].x + 1200);
    assert.equal(point.y, before[index][at].y - 700);
  }));
  assert.equal(thresholdHits(thresholdFloorFaces(scene), 1169.7, -662.3).length, 1);
});

// Геометрия пола не использует отсев мелких кусков, допустимый для скатов.
test("узкие перекрытия и остатки пола не пропадают при вычитании", () => {
  const floor = (left, right, z = 0) => volumeFace([{x:left,y:0,z},{x:right,y:0,z},{x:right,y:10,z},{x:left,y:10,z}], VOLUME_FLOOR_RGB, {normal:{x:0,y:0,z:1}});
  const original = [floor(0,10), floor(9.5,12), floor(0,10,3000)];
  const before = structuredClone(original);
  const surfaces = volumeFloorSurfaceFaces(original);
  const low = surfaces.filter(face => face.p[0].z === 0);
  assert.equal(thresholdHits(low,9.75,3.7).length,1);
  assert.equal(thresholdHits(low,11.5,3.7).length,1);
  assert.equal(surfaces.filter(face => face.p[0].z === 3000).length,1);
  assert.deepEqual(original,before);
});

test("повторённые вершины контура не сохраняют наложение и не меняют объект", () => {
  const floor = (points) => volumeFace(points.map(([x,y]) => ({x,y,z:0})), VOLUME_FLOOR_RGB, {normal:{x:0,y:0,z:1}});
  const rectangle = [[0,0],[1000,0],[1000,1000],[0,1000]];
  const other = [[500,0],[1500,0],[1500,1000],[500,1000]];
  const repeated = (points) => [points[0], points[0], ...points.slice(1), points[0]];
  for (const original of [
    [floor(repeated(rectangle)), floor(other)],
    [floor(rectangle), floor(repeated(other))],
    [floor(repeated(rectangle)), floor(repeated(other))],
  ]) {
    const before = structuredClone(original);
    const surfaces = volumeFloorSurfaceFaces(original);
    assert.equal(thresholdHits(surfaces,750,500).length,1);
    assert.equal(thresholdHits(surfaces,1250,500).length,1);
    const area = surfaces.reduce((sum,face) => sum + Math.abs(face.p.reduce((a,p,index) => {
      const q = face.p[(index + 1) % face.p.length]; return a + p.x*q.y - q.x*p.y;
    },0))/2,0);
    assert.equal(area,1500000);
    assert.deepEqual(original,before);
  }
});
