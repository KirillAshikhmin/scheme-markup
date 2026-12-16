import test from "node:test";
import assert from "node:assert/strict";
import { createProject, addScheme, addWall, addOpening, setWallThickness, migrateWallThicknessOffsets, updateWall, wallNames } from "../src/model.js";
import { wallBodyGeometry } from "../src/wallBodyGeometry.js";
import { packProject, unpackProject } from "../src/projectFile.js";
import { projectsMigrateStored } from "../src/panels/projects.js";
import { viewLinkStrip } from "../src/viewLink.js";
import { volumeScene } from "../src/volume/scene.js";
import { volumeWallFaces, volumeWallMiters } from "../src/volume/walls.js";
import { drawingOpeningSpan } from "../src/render.js";
import { roomTraceLines, roomTraceRegion } from "../src/roomTrace.js";
import { buildRoutingGeometry, routingPassageStamp } from "../src/routing/geometry.js";

function fixture() {
  const s = addScheme(createProject({ name: "Тест" }), { name: "Схема" });
  return addWall(s.project, { schemeId: s.scheme.id, aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 });
}
test("старый объект: обе миграции и ZIP не дописывают смещение", async () => {
  const f = fixture(), original = JSON.stringify(f.project);
  assert.equal(migrateWallThicknessOffsets(f.project), f.project);
  assert.equal(Object.hasOwn(projectsMigrateStored(f.project).walls[0], "thicknessOffsetMm"), false);
  const file = await packProject(f.project, new Map());
  const loaded = await unpackProject(file);
  assert.deepEqual(loaded.project.walls, f.project.walls);
  assert.equal(JSON.stringify(f.project), original);
});
test("новый объект: смещение сохраняется через ZIP, базу и публичный просмотр", async () => {
  const f = fixture(), p = setWallThickness(f.project, f.wall.id, 301, "left").project;
  const file = await packProject(p, new Map());
  const loaded = await unpackProject(file);
  assert.deepEqual(loaded.project.walls, p.walls);
  assert.equal(projectsMigrateStored(p).walls[0].thicknessOffsetMm, 100.5);
  assert.equal(viewLinkStrip(p).walls[0].thicknessOffsetMm, 100.5);
});
test("модель и миграция не принимают мусор вместо смещения", () => {
  const f = fixture();
  for (const offset of [NaN, Infinity, "100", null, 0.1, 1000001]) {
    assert.throws(() => updateWall(f.project, f.wall.id, { thicknessOffsetMm: offset }));
    assert.throws(() => migrateWallThicknessOffsets({ ...f.project, walls: [{ ...f.wall, thicknessOffsetMm: offset }] }));
  }
});
test("2D-проём, 3D-стена и препятствие используют один физический центр", () => {
  const f = fixture(), a = addOpening(f.project, { wallId: f.wall.id, kind: "door", atMm: 1000, widthMm: 900, heightMm: 2000, bottomMm: 0 });
  const p = setWallThickness(a.project, f.wall.id, 300, "left").project;
  assert.equal(drawingOpeningSpan(p.walls[0], a.opening).from.y, -100);
  const faces = volumeWallFaces(p.walls[0], [], 2700);
  const ys = faces.flatMap(face => face.p.map(pt => pt.y));
  assert.equal(Math.min(...ys), -250);
  assert.equal(Math.max(...ys), 50);
  const built = volumeScene(p, f.wall.schemeId);
  assert.ok(built.solids.length > 0);
  assert.ok(built.solids.every(s => s.cy === -100 && s.halfT === 150));
  const obstacle = buildRoutingGeometry(p).obstacles.find(o => o.kind === "wall");
  const y = obstacle.geometry.pointsMm.map(pt => pt.y);
  assert.equal(Math.min(...y), -250);
  assert.equal(Math.max(...y), 50);
});
test("усы сохраняют общую вершину осей при разных смещениях тела", () => {
  const f = fixture();
  const other = addWall(f.project, { schemeId: f.wall.schemeId, aMm: f.wall.bMm, bMm: { x: 4000, y: 3000 }, thicknessMm: 100 });
  const p = setWallThickness(other.project, f.wall.id, 300, "left").project;
  const names = wallNames(p, f.wall.schemeId);
  assert.deepEqual(names, wallNames(other.project, f.wall.schemeId));
  const miters = volumeWallMiters(p.walls, () => 2700);
  const first = miters.get(f.wall.id).end, second = miters.get(other.wall.id).start;
  const corner = (wall, along, sign) => {
    const body = wallBodyGeometry(wall), dx = body.bMm.x-body.aMm.x, dy = body.bMm.y-body.aMm.y, l = Math.hypot(dx,dy);
    return { x: body.aMm.x + dx/l*along + dy/l*sign*wall.thicknessMm/2, y: body.aMm.y + dy/l*along - dx/l*sign*wall.thicknessMm/2 };
  };
  assert.deepEqual(corner(p.walls[0], first.left, 1), corner(p.walls[1], second.left, 1));
  assert.deepEqual(corner(p.walls[0], first.right, -1), corner(p.walls[1], second.right, -1));
});
test("контур комнаты и линии граней учитывают только подвижную сторону", () => {
  const f = fixture(), p = setWallThickness(f.project, f.wall.id, 300, "left").project;
  const lines = roomTraceLines(p.walls, []);
  assert.deepEqual(lines.filter(l => Math.abs(l.dx) > .9).map(l => l.y).sort((a,b) => a-b), [-250,50]);
  const points = [{x:0,y:0},{x:4000,y:0},{x:4000,y:3000},{x:0,y:3000}];
  const walls = points.map((a,i) => ({ id:String(i), aMm:a, bMm:points[(i+1)%4], thicknessMm:100 }));
  const old = roomTraceRegion({ seedMm:{x:2000,y:1500}, walls, rings:[] });
  walls[0] = {...walls[0],thicknessMm:300,thicknessOffsetMm:100};
  const same = roomTraceRegion({ seedMm:{x:2000,y:1500}, walls, rings:[] });
  assert.equal(old.ok,true);assert.equal(same.ok,true);
  assert.deepEqual(same.pointsMm,old.pointsMm);
});
test("подтверждение прохода становится устаревшим после односторонней правки", () => {
  const f = fixture(), c = { schemeId:f.wall.schemeId, geometry:{wallId:f.wall.id} };
  const old = routingPassageStamp(f.project,c);
  const p = setWallThickness(f.project,f.wall.id,300,"left").project;
  assert.notEqual(routingPassageStamp(p,c),old);
  const symmetric = {...p,walls:[{...p.walls[0],thicknessOffsetMm:0}]};
  assert.notEqual(routingPassageStamp(p,c),routingPassageStamp(symmetric,c));
});
