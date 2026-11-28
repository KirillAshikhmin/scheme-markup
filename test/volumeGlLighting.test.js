import test from "node:test";
import assert from "node:assert/strict";
import { volumeGlLightTable } from "../src/volumeGlLighting.js";

test("в таблице света остаются все ленты, диапазон комнаты не включает соседей", () => {
  const ribbons = Array.from({ length: 24 }, (_, at) => ({ a: { x: at * 2000, y: 0, z: 3000 }, b: { x: at * 2000 + 1000, y: 0, z: 3000 }, rgb: [255, 0, 0], power: 1, room: at < 20 ? "a" : "b" }));
  const table = volumeGlLightTable({ rest: [], fills: [] }, ribbons, new Map([["a", 1], ["b", 2]]));
  assert.equal(table.data[1], 24, "общий диапазон потерял ленты сверх старого лимита");
  assert.equal(table.data[17], 20, "комната a должна сохранить все свои отрезки");
  assert.equal(table.data[33], 4);
  const aEnd = table.data[16] + table.data[17];
  assert.equal(aEnd, table.data[32], "диапазоны соседних помещений не пересекаются");
  for (let row = table.data[16]; row < aEnd; row += 1) assert.ok(Math.abs(table.data[row * 16 + 8] - 2.2) < 0.00001);
});

test("цвет и выключение ленты обновляют свет, отражение остаётся на высоте своего этажа", () => {
  const rooms = new Map([["a", 1]]);
  const fills = [{ room: "a", x: 0, y: 0, z: 1100, power: 1, rgb: [255, 255, 255] }];
  const ribbon = { room: "a", a: { x: 0, y: 0, z: 6000 }, b: { x: 1000, y: 0, z: 6000 }, power: 1, rgb: [255, 0, 0] };
  const red = volumeGlLightTable({ rest: [], fills }, [ribbon], rooms, new Map([["a", 3000]]));
  const blue = volumeGlLightTable({ rest: [], fills }, [{ ...ribbon, rgb: [0, 0, 255] }], rooms, new Map([["a", 3000]]));
  assert.notDeepEqual(red.data, blue.data);
  const first = red.data[16];
  assert.ok(Math.abs(red.data[first * 16 + 1] - 5.92) < 0.00001);
  assert.ok(Math.abs(red.data[(first + 1) * 16 + 1] - 4.1) < 0.00001, "отражённый свет второго этажа не должен оказаться на первом");
  const off = volumeGlLightTable({ rest: [], fills: [] }, [], rooms);
  assert.equal(off.data[1], 0);
  assert.equal(off.data[17], 0);
});
