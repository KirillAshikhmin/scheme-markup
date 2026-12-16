import test from "node:test";
import assert from "node:assert/strict";
import { createProject, addScheme, addWall, setWallThickness, setWallThicknessAnchor, updateWall, splitWall, migrateWallThicknessOffsets } from "../src/model.js";
import { workshopAddChain } from "../src/panels/workshop.js";
import { drawPickerNote } from "../src/panels/drawPicker.js";
import { wallBodyGeometry } from "../src/wallBodyGeometry.js";
import { packProject, unpackProject } from "../src/projectFile.js";
import { projectsMigrateStored } from "../src/panels/projects.js";
import { viewLinkStrip } from "../src/viewLink.js";

function fixture(thicknessMm = 0, thicknessAnchor) {
  const s = addScheme(createProject(), { name: "План" });
  return addWall(s.project, { schemeId: s.scheme.id, aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm, ...(thicknessAnchor ? { thicknessAnchor } : {}) });
}

test("нулевая стена — допустимая линия, отрицательная толщина по-прежнему запрещена", () => {
  const f = fixture();
  assert.equal(f.wall.thicknessMm, 0);
  assert.equal(setWallThickness(f.project, f.wall.id, 100).project.walls[0].thicknessMm, 100);
  assert.throws(() => setWallThickness(f.project, f.wall.id, -1));
  assert.match(drawPickerNote("walls", { walls: { thicknessMm: 0 } }), /0/);
});

test("сторона запоминается при нуле; толщина меняется от неизменной направляющей", () => {
  for (const side of ["center", "left", "right"]) {
    const f = fixture(0, side);
    let p = f.project;
    for (const mm of [100, 301, 0, 500]) {
      p = setWallThickness(p, f.wall.id, mm).project;
      const wall = p.walls[0], body = wallBodyGeometry(wall);
      assert.equal(wall.thicknessAnchor, side);
      assert.deepEqual(wall.aMm, f.wall.aMm);
      assert.deepEqual(wall.bMm, f.wall.bMm);
      const offset = side === "left" ? mm / 2 : side === "right" ? -mm / 2 : 0;
      assert.equal(wall.thicknessOffsetMm || 0, offset || 0);
      assert.equal(body.aMm.y || 0, -offset || 0);
      assert.equal(migrateWallThicknessOffsets(p), p);
    }
  }
});

test("готовая стена меняет сторону без сдвига оси; split сохраняет выбор", () => {
  const f = fixture(200);
  const before = JSON.stringify(f.project);
  let p = setWallThicknessAnchor(f.project, f.wall.id, "right").project;
  assert.equal(p.walls[0].thicknessOffsetMm, -100);
  p = setWallThicknessAnchor(p, f.wall.id, "left").project;
  assert.equal(p.walls[0].thicknessOffsetMm, 100);
  p = updateWall(p, f.wall.id, { thicknessMm: 400 }).project;
  assert.equal(p.walls[0].thicknessOffsetMm, 200);
  const divided = splitWall(p, f.wall.id, 2000);
  assert.ok(divided.project.walls.every(w => w.thicknessAnchor === "left" && w.thicknessOffsetMm === 200));
  assert.equal(JSON.stringify(f.project), before);
});

test("явная правка одной грани снимает закрепление, прежние стены не получают новых полей", () => {
  const f = fixture(100, "left");
  const p = setWallThickness(f.project, f.wall.id, 200, "right").project;
  assert.equal(Object.hasOwn(p.walls[0], "thicknessAnchor"), false);
  const old = fixture(100), before = JSON.stringify(old.project);
  assert.equal(migrateWallThicknessOffsets(old.project), old.project);
  projectsMigrateStored(old.project);
  assert.equal(JSON.stringify(old.project), before);
  assert.equal(Object.hasOwn(old.wall, "thicknessAnchor"), false);
});

test("новые сегменты цепочки лежат выбранной стороной от своих направляющих", () => {
  const s = addScheme(createProject(), { name: "План" });
  const points = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }];
  const made = workshopAddChain(s.project, s.scheme.id, points, 200, "left");
  assert.equal(made.added, 2);
  for (let i = 0; i < 2; i++) {
    assert.equal(made.project.walls[i].thicknessAnchor, "left");
    assert.equal(made.project.walls[i].thicknessOffsetMm, 100);
    assert.deepEqual(made.project.walls[i].aMm, points[i]);
    assert.deepEqual(made.project.walls[i].bMm, points[i + 1]);
  }
});

test("ZIP, база и публичный просмотр сохраняют сторону, в том числе при 0 мм", async () => {
  for (const mm of [0, 301]) {
    const f = fixture(mm, "right");
    const loaded = await unpackProject(await packProject(f.project, new Map()));
    assert.deepEqual(loaded.project.walls, f.project.walls);
    assert.deepEqual(projectsMigrateStored(f.project).walls, f.project.walls);
    assert.deepEqual(viewLinkStrip(f.project).walls, f.project.walls);
  }
});

test("неизвестная сторона и несогласованное смещение отвергаются без догадок", () => {
  const f = fixture(200, "left");
  assert.throws(() => setWallThicknessAnchor(f.project, f.wall.id, "bad"));
  for (const patch of [{ thicknessAnchor: null }, { thicknessAnchor: "bad" }, { thicknessOffsetMm: 0 }, { thicknessOffsetMm: NaN }]) {
    assert.throws(() => migrateWallThicknessOffsets({ ...f.project, walls: [{ ...f.wall, ...patch }] }));
  }
});

test("нулевой контур сохраняет внутренние размеры комнаты и не создаёт физической стены", async () => {
  const { roomTraceRegion } = await import("../src/roomTrace.js");
  const { volumeScene } = await import("../src/volume/scene.js");
  const { buildRoutingGeometry } = await import("../src/routing/geometry.js");
  const s = addScheme(createProject(), { name: "План" });
  const points = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }, { x: 0, y: 0 }];
  let p = workshopAddChain(s.project, s.scheme.id, points, 0, "left").project;
  const traced = roomTraceRegion({ seedMm: { x: 2000, y: 1500 }, walls: p.walls, rings: [] });
  assert.equal(traced.ok, true);
  assert.equal(Math.min(...traced.pointsMm.map(p => p.x)), 0);
  assert.equal(Math.max(...traced.pointsMm.map(p => p.x)), 4000);
  assert.equal(Math.min(...traced.pointsMm.map(p => p.y)), 0);
  assert.equal(Math.max(...traced.pointsMm.map(p => p.y)), 3000);
  assert.equal(volumeScene(p, s.scheme.id).faces.length, 0);
  assert.equal(buildRoutingGeometry(p).obstacles.filter(o => o.kind === "wall").length, 0);
  for (const w of p.walls) p = setWallThickness(p, w.id, 200).project;
  assert.ok(volumeScene(p, s.scheme.id).faces.length > 0);
  assert.equal(buildRoutingGeometry(p).obstacles.filter(o => o.kind === "wall").length, 4);
});

test("проём с секциями сохраняется на направляющей и получает тело после утолщения", async () => {
  const { addOpening, setOpeningSections } = await import("../src/model.js");
  const { volumeScene } = await import("../src/volume/scene.js");
  const f = fixture(0, "right");
  const o = addOpening(f.project, { wallId: f.wall.id, kind: "window", atMm: 500, widthMm: 1000, heightMm: 1500, heightAboveFloorMm: 800 });
  const p = setOpeningSections(o.project, o.opening.id, [{ bounds: { u0: 0, u1: 1, v0: 0, v1: 1 }, operation: "turn", hinge: "start", swing: "left", source: "manual" }]).project;
  const sectionId = p.openingSections[0].id;
  assert.equal(volumeScene(p, f.wall.schemeId).faces.length, 0);
  const thickened = setWallThickness(p, f.wall.id, 200).project;
  assert.deepEqual(thickened.openings, p.openings);
  assert.deepEqual(thickened.openingSections, p.openingSections);
  for (const openDoorIds of [new Set(), new Set([o.opening.id])]) {
    const faces = volumeScene(thickened, f.wall.schemeId, { openDoorIds }).faces.filter(face => face.sectionId === sectionId);
    assert.ok(faces.length > 0);
    assert.ok(faces.every(face => face.p.every(point => Object.values(point).every(Number.isFinite))));
  }
});

test("старые осевые стены читаются по центру; известная грань узнаётся без изменения объекта", async () => {
  const { wallThicknessAnchorOf } = await import("../src/model.js");
  const f = fixture(200), before = JSON.stringify(f.project);
  assert.equal(wallThicknessAnchorOf(f.wall), "center");
  assert.equal(wallThicknessAnchorOf({ ...f.wall, thicknessOffsetMm: 100 }), "left");
  assert.equal(wallThicknessAnchorOf({ ...f.wall, thicknessOffsetMm: -100 }), "right");
  assert.equal(wallThicknessAnchorOf({ ...f.wall, thicknessOffsetMm: 30 }), "");
  assert.equal(JSON.stringify(f.project), before);
});

test("произвольное старое смещение сохраняется при смене толщины", () => {
  const f = fixture(200);
  const p = { ...f.project, walls: [{ ...f.wall, thicknessOffsetMm: 30 }] };
  const changed = setWallThickness(p, f.wall.id, 400).project.walls[0];
  assert.equal(changed.thicknessOffsetMm, 30);
  assert.deepEqual(changed.aMm, f.wall.aMm);
  assert.deepEqual(changed.bMm, f.wall.bMm);
  assert.equal(Object.hasOwn(changed, "thicknessAnchor"), false);
});
