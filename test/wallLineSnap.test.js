import test from "node:test";
import assert from "node:assert/strict";
import { workshopSnapMm, WORKSHOP_UNIT } from "../src/panels/workshop.js";
import { canvasDraftPoint } from "../src/canvas.js";

const points = [{ x: 100, y: 100 }, { x: 3100, y: 100 }];
const cursors = [{ x: 6103, y: 143 }, { x: 6000, y: -710 }, { x: 108, y: 2010 }, { x: 3105, y: 2100 }];

test("стены используют результат линий Схемы даже при включённой сетке", () => {
  for (const zoom of [.1, 1, 3]) for (const cursor of cursors) for (const free of [false, true]) {
    const view = { zoom, offsetX: 20, offsetY: -10 };
    const options = { free, gridMm: 500, gridSnap: true, lineSnap: true };
    const line = canvasDraftPoint({ points }, cursor, WORKSHOP_UNIT, view, options);
    const wall = workshopSnapMm(points, cursor, view, options);
    assert.deepEqual(wall.point, { x: Math.round(line.point.x), y: Math.round(line.point.y) });
    assert.equal(wall.angle, line.angle);
    assert.equal(wall.snapped, line.snapped);
    assert.deepEqual(wall.guides, line.guides);
    assert.equal(wall.grid, false);
  }
});

test("почти горизонтальная стена ловит направление, Option/Alt отпускает его", () => {
  const options = { lineSnap: true, gridSnap: true, gridMm: 500 };
  const view = { zoom: 1 };
  assert.deepEqual(workshopSnapMm([{ x: 0, y: 0 }], { x: 3123, y: 43 }, view, options).point, { x: 3123, y: 0 });
  assert.deepEqual(workshopSnapMm([{ x: 0, y: 0 }], { x: 3123, y: 43 }, view, { ...options, free: true }).point, { x: 3123, y: 43 });
});

test("первая вершина, замыкание и углы чертежа идут общим магнитом", () => {
  const view = { zoom: 1 };
  const corner = { x: 1234, y: 567 };
  const options = { lineSnap: true, gridSnap: true, gridMm: 500, corners: [corner] };
  assert.deepEqual(workshopSnapMm([], { x: 1238, y: 570 }, view, options).point, corner);
  assert.deepEqual(workshopSnapMm([], { x: 1238, y: 570 }, view, { ...options, free: true }).point, { x: 1238, y: 570 });
  const chain = [{ x: 100, y: 100 }, { x: 3100, y: 100 }, { x: 3100, y: 2100 }];
  const snap = workshopSnapMm(chain, { x: 106, y: 2103 }, view, options);
  assert.equal(snap.point.x, 100);
  assert.equal(snap.point.y, 2100);
  assert.ok(snap.guides.length);
});
