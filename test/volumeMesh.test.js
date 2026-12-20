// Сетка для отрисовки видеокартой (правка 2026-11-20, ADR 042): чистый счёт
// `volume/mesh.js` и довод сборки «круглые тела».
import test from "node:test";
import assert from "node:assert/strict";
import {
  VOLUME_ROUND_SIDES,
  volumeMeshBuild,
  volumeMeshColor,
  volumeMeshEarcut,
  volumeMeshLampJoin,
  volumeMeshLampPick,
  volumeModelFaces,
  volumeRoundWith,
} from "../src/volume.js";
import { modelCyl } from "../src/objectModels/kit.js";

const frame = { at: { x: 0, y: 0 }, u: { x: 1, y: 0 }, f: { x: 0, y: 1 }, widthMm: 400, depthMm: 400, heightMm: 500, bottomMm: 0 };
const stool = { key: "t", parts: [modelCyl("seat", { x: -0.5, y: -0.5, z: 0, width: 1, depth: 1, height: 1 })] };

test("отрезка ушей режет невыпуклый контур на n − 2 треугольника", () => {
  // Буква «Г»: шесть точек, четыре треугольника, площадь сохраняется.
  const xy = [0, 0, 4, 0, 4, 1, 1, 1, 1, 3, 0, 3];
  const tri = volumeMeshEarcut(xy);
  assert.equal(tri.length, 12);
  let area = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i], tri[i + 1], tri[i + 2]].map((at) => [xy[2 * at], xy[2 * at + 1]]);
    area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  assert.equal(area, 6);
});

for (const [name, outline, area] of [
  ["Г-образной грани с вершиной на диагонали", [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]], 12],
  ["вогнутого четырёхугольника", [[0, 0], [4, 0], [4, 4], [2, 1]], 6],
]) {
  test("сетка сохраняет вырез " + name + " при любом начале и направлении обхода", () => {
    for (const points of [outline, [...outline].reverse()]) {
      for (let start = 0; start < points.length; start += 1) {
        const p = points.slice(start).concat(points.slice(0, start)).map(([x, y]) => ({ x: x * 1000, y: y * 1000, z: 3000 }));
        const { solid } = volumeMeshBuild([{ p, n: { x: 0, y: 0, z: -1 } }]);
        // Суммируем площади без знака в плоскости XZ, чтобы наложения не сократились.
        let total = 0;
        for (let i = 0; i < solid.pos.length; i += 9) {
          const [ax, , az, bx, , bz, cx, , cz] = solid.pos.slice(i, i + 9);
          total += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
        }
        assert.equal(total, area);
      }
    }
  });
}

test("цвет линии читается из трёх записей", () => {
  assert.deepEqual(volumeMeshColor("#ff8000"), [255, 128, 0]);
  assert.deepEqual(volumeMeshColor("rgba(1, 2, 3, 0.5)"), [1, 2, 3]);
  assert.deepEqual(volumeMeshColor([9, 8, 7]), [9, 8, 7]);
  assert.deepEqual(volumeMeshColor(undefined, [5, 5, 5]), [5, 5, 5]);
});

test("грань становится треугольниками лицом к своей нормали, в метрах и осях сетки", () => {
  // Пол: нормаль вверх (z чертежа) — в сетке это ось Y.
  const floor = { p: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1000, y: 2000, z: 0 }, { x: 0, y: 2000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: [255, 255, 255] };
  const mesh = volumeMeshBuild([floor]);
  assert.equal(mesh.triangles, 2);
  assert.deepEqual([...mesh.solid.nor.slice(0, 3)], [0, 1, 0]);
  // Обход каждого треугольника — против часовой, если смотреть с нормали.
  const p = mesh.solid.pos;
  for (let i = 0; i < p.length; i += 9) {
    const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]];
    const w = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    assert.ok(u[2] * w[0] - u[0] * w[2] > 0, "треугольник смотрит не туда");
  }
  assert.ok(Math.abs(Math.max(...p) - 2) < 1e-6);
  // Прозрачная грань уходит в своё тело и несёт альфу; двусторонняя — два лица.
  const glass = volumeMeshBuild([{ ...floor, clear: true, alpha: 0.25 }]);
  assert.equal(glass.solid.pos.length, 0);
  assert.equal(glass.clear.col[3], 0.25);
  assert.equal(volumeMeshBuild([{ ...floor, both: true }]).solid.pos.length, 36);
  // Линия — отрезками; замкнутая возвращается в начало.
  const line = { line: true, closed: true, color: "#000000", p: floor.p };
  assert.equal(volumeMeshBuild([line]).lines.pos.length, 4 * 6);
});

test("признак «снаружи дома» доезжает до вершин сплошной сетки для тумана погоды", () => {
  // Правило то же, что у запасного рисовальщика (`volume/frame.js`): грань без
  // комнаты и без второй стороны — улица. Признак стоит на каждой вершине
  // сплошной сетки, иначе шейдер не знает, какую грань топить.
  const face = (room) => ({
    p: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1000, y: 2000, z: 0 }, { x: 0, y: 2000, z: 0 }],
    n: { x: 0, y: 0, z: 1 },
    rgb: [200, 200, 200],
    ...(room ? { room } : {}),
  });
  const mesh = volumeMeshBuild([face(), face("a")], { outside: (item) => !item.room });
  assert.equal(mesh.solid.outside.length, mesh.solid.pos.length / 3);
  assert.deepEqual([...mesh.solid.outside], [1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
  // Прозрачная грань уходит в `clear` и **свой признак тоже несёт** (правка
  // 2026-12-05): стекло на улице тонет в тумане тем же правилом, что стены.
  const clear = volumeMeshBuild([{ ...face(), clear: true }], { outside: () => true });
  assert.equal(clear.solid.outside.length, 0);
  assert.equal(clear.clear.outside.length, clear.clear.pos.length / 3);
  assert.ok([...clear.clear.outside].every((value) => value === 1));
});

test("круглые тела — довод сборки: по умолчанию всё прежнее, с ним — 24 грани и пометка для сглаживания", () => {
  const plain = volumeModelFaces(frame, stool, [200, 200, 200]);
  // Восемь боков и крышки (днище на полу призма не рисует).
  assert.ok(plain.length >= 9 && plain.length <= 10);
  assert.ok(plain.every((face) => face.smooth === undefined));
  const round = volumeRoundWith(VOLUME_ROUND_SIDES, () => volumeModelFaces(frame, stool, [200, 200, 200]));
  assert.equal(round.length, plain.length + VOLUME_ROUND_SIDES - 8);
  assert.ok(round.every((face) => face.smooth === 1));
  // За собой довод снимается, и номера начинаются заново: две сборки одинаковы.
  assert.equal(volumeModelFaces(frame, stool, [200, 200, 200]).length, plain.length);
  const again = volumeRoundWith(VOLUME_ROUND_SIDES, () => volumeModelFaces(frame, stool, [200, 200, 200]));
  assert.deepEqual(again.map((face) => face.smooth), round.map((face) => face.smooth));
  // У сглаженного бока нормали вершин разные, у днища — одна.
  const mesh = volumeMeshBuild(round);
  const side = round.findIndex((face) => face.p.length === 4);
  const flat = volumeMeshBuild([round[side]]);
  const smooth = volumeMeshBuild(round, { keep: (face) => face.p.length === 4 });
  assert.equal(new Set([0, 3, 6].map((at) => [...flat.solid.nor.slice(at, at + 3)].join())).size, 1);
  assert.ok(new Set([0, 3, 6].map((at) => [...smooth.solid.nor.slice(at, at + 3)].map((v) => v.toFixed(3)).join())).size > 1);
  assert.ok(mesh.triangles > 24 * 2);
});

test("подробная тень достаётся по одному источнику на помещение, остаток — по кругу", () => {
  // Слова заказчика не про это, но без правила дальняя комната оставалась без
  // теней мебели: бюджет брал только ближайшие к глазу источники.
  const lamp = (x, room) => ({ x, y: 0, z: 2600, power: 1, down: true, room, rgb: [255, 224, 176] });
  const lamps = [lamp(0, "a"), lamp(2000, "a"), lamp(4000, "a"), lamp(10000, "b"), lamp(12000, "b")];
  const pick = volumeMeshLampPick(lamps, { x: 0, y: 0, z: 1600 }, { spots: 3, points: 0 });
  // Раньше остаток добирался по дальности и третьим шёл третий источник
  // комнаты «a»; теперь раунды: первый каждой комнате, второй — следующей.
  assert.deepEqual(pick.spots.map((item) => item.room).sort(), ["a", "a", "b"]);
  const wide = volumeMeshLampPick(lamps, { x: 0, y: 0, z: 1600 }, { spots: 24, points: 0 });
  assert.equal(wide.spots.length, 5, "широкий бюджет обязан взять все источники");
  assert.deepEqual(wide.rest, [], "ни один источник не остался без подробной тени");
});

test("каждое помещение получает свой подробный источник, даже дальнее", () => {
  // Слова заказчика не про это, но без правила дальняя комната оставалась без
  // теней мебели: бюджет брал только ближайшие к глазу источники.
  const lamp = (x, room) => ({ x, y: 0, z: 2600, power: 1, down: true, room, rgb: [255, 224, 176] });
  const lamps = [lamp(0, "a"), lamp(100, "a"), lamp(5000, "b"), lamp(6000, "c")];
  const pick = volumeMeshLampPick(lamps, { x: 0, y: 0, z: 1600 }, { spots: 2, points: 0 });
  assert.deepEqual(pick.spots.map((item) => item.room), ["a", "b"]);
  assert.ok(pick.rest.some((item) => item.room === "c"), "дальняя комната пропала из света");
  // Один источник на комнату: вторая лампа «a» ушла в дополняющий свет.
  assert.equal(pick.spots.filter((item) => item.room === "a").length, 1);
});

test("источники света: соседние сливаются, видеокарте достаются ближайшие", () => {
  const lamp = (x, y, power, down = true, room = "a") => ({ x, y, z: 2600, power, down, room, rgb: [255, 224, 176] });
  const joined = volumeMeshLampJoin([lamp(0, 0, 1), lamp(1000, 0, 1), lamp(5000, 0, 1), lamp(500, 0, 1, true, "b")]);
  assert.equal(joined.length, 3);
  assert.equal(joined[0].power, 2);
  assert.equal(joined[0].x, 500);
  const many = [];
  for (let at = 0; at < 12; at += 1) many.push(lamp(at * 3000, 0, 1));
  many.push(lamp(100, 100, 2, false));
  const pick = volumeMeshLampPick(many, { x: 0, y: 0 }, { spots: 8, points: 3 });
  assert.equal(pick.spots.length, 8);
  assert.equal(pick.spots[0].x, 0);
  assert.equal(pick.points.length, 1);
  assert.equal(pick.total, 13);
  assert.ok(pick.fills[0].power > 0);
  assert.deepEqual(volumeMeshLampPick([], { x: 0, y: 0 }).fills, []);
});

test("лимит подробных теней не гасит свет, а граница бюджета не даёт скачка", () => {
  const lamps = [-6000, 6000].map((x, at) => ({ x, y: 0, z: 3000, power: at + 1, down: true, wall: true, room: String(at), rgb: [255, 224, 176] }));
  const original = structuredClone(lamps);
  for (const x of [-6000, -0.01, 0, 0.01, 6000]) {
    const pick = volumeMeshLampPick(lamps, { x, y: 0, z: 1600 }, { spots: 1, points: 0 });
    assert.ok(Array.isArray(pick.rest), "лампы вне бюджета должны оставаться в дополняющем свете");
    for (const lamp of lamps) {
      const power = [...pick.spots, ...pick.rest].filter((item) => item.room === lamp.room).reduce((sum, item) => sum + item.power, 0);
      assert.ok(Math.abs(power - lamp.power) < 1e-10, "мощность источника потерялась либо удвоилась");
    }
    if (Math.abs(x) < 1) assert.ok(pick.spots.every((item) => item.power < 0.0001), "перед сменой источника подробные тени должны плавно ослабнуть");
  }
  assert.deepEqual(lamps, original);
});

test("отражённый свет остаётся в каждом помещении и на своём этаже при ходьбе", () => {
  const lamps = [{ x: 0, y: 0, z: 3000, power: 2, down: true, room: "a", rgb: [255, 224, 176] }, { x: 6000, y: 0, z: 6000, power: 3, down: false, room: "b", rgb: [255, 224, 176] }];
  const a = volumeMeshLampPick(lamps, { x: 0, y: 0, z: 1600 }, { spots: 1, points: 1 });
  const b = volumeMeshLampPick(lamps, { x: 6000, y: 0, z: 4600 }, { spots: 1, points: 1 });
  assert.ok(Array.isArray(a.fills), "отражение требуется всем освещённым помещениям");
  assert.deepEqual(a.fills, b.fills);
  assert.deepEqual(a.fills.map((fill) => [fill.room, fill.power]), [["a", 2], ["b", 3]]);
  assert.equal(a.fills[1].z - a.fills[0].z, 3000);
});

test("грани в одной плоскости разводятся выносом: вещи — по номеру, фигуры картинки — по порядку", async () => {
  const { volumeMeshArtLift, volumeMeshThingLift } = await import("../src/volume.js");
  assert.equal(volumeMeshThingLift({}), 0);
  assert.equal(volumeMeshThingLift({ thing: false }), 0);
  assert.ok(volumeMeshThingLift({ thing: "12" }) > 0);
  assert.notEqual(volumeMeshThingLift({ thing: "12" }), volumeMeshThingLift({ thing: "13" }));
  assert.equal(volumeMeshThingLift({ thing: "12" }), volumeMeshThingLift({ thing: "12" }));
  const art = volumeMeshArtLift();
  assert.equal(art({}), 0);
  const first = art({ art: "screen" });
  assert.ok(art({ art: "screen" }) > first);
  // Вынос идёт по нормали грани.
  const top = { p: [{ x: 0, y: 0, z: 900 }, { x: 600, y: 0, z: 900 }, { x: 600, y: 600, z: 900 }, { x: 0, y: 600, z: 900 }], n: { x: 0, y: 0, z: 1 }, rgb: [1, 1, 1] };
  const mesh = volumeMeshBuild([top], { lift: () => 2 });
  assert.ok(Math.abs(mesh.solid.pos[1] - 0.902) < 1e-6);
});

test("материал тела доезжает до сетки: металл, светлое и стекло не одним мелом", () => {
  const floor = { p: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1000, y: 2000, z: 0 }, { x: 0, y: 2000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: [255, 255, 255] };
  const code = (finish) => volumeMeshBuild([{ ...floor, finish }]).solid.finish[0];
  assert.equal(code(undefined), 0);
  assert.equal(code("body"), 0);
  assert.equal(code("metal"), 1);
  assert.equal(code("light"), 2);
  assert.equal(code("glass"), 3);
  const mesh = volumeMeshBuild([{ ...floor, finish: "metal" }]);
  assert.equal(mesh.solid.finish.length, mesh.solid.pos.length / 3, "признак стоит на каждой вершине");
});
