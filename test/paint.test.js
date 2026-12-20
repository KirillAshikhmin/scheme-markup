// Покраска стен, пола и потолка (правка без автопилота, 2026-10-25). Слова
// заказчика: «Сделай функцию покраски пола стен, и потолка, при чем каждый
// отрезок стены отдельно. Пол и потолок один цвет на помещение, включая их
// проёмы». Красят полями в «Чертеже» и «Помещениях», у стены каждая сторона —
// своим цветом. Рисует краску только «Объём»; некрашеный объект собирается
// грань в грань прежним (G68).
import test from "node:test";
import assert from "node:assert/strict";

import {
  PAINT_PALETTE,
  findRoom,
  findWall,
  paintColorValue,
  roomPaintOf,
  roomPaintSides,
  roomWallsPaint,
  setRoomPaint,
  setRoomWallsPaint,
  setWallGlass,
  setWallPaint,
  splitWall,
  wallGlassOf,
  wallPaintOf,
} from "../src/model.js";
import {
  VOLUME_CEILING_RGB,
  VOLUME_FLOOR_RGB,
  VOLUME_CLEAR_ALPHAS,
  VOLUME_GLASS_RGB,
  VOLUME_WALL_RGB,
  volumeFrame,
  volumeIsCeiling,
  volumeIsFloor,
  volumeIsWall,
  volumeLightOpenings,
  volumeLiveLight,
  volumeMood,
  volumePaintRgb,
  volumeScene,
  volumeSunSpotFaces,
} from "../src/volume.js";
import { benchFlat, benchLive } from "../tools/bench/scenes.mjs";
import { DRAWING_GLASS, drawDrawing, drawingUnitBridge } from "../src/render.js";

// Квартира стенда: гостиная (x < −1000), коридор, спальня (x > 1000);
// перегородки по x = ±1000 начерчены снизу вверх, их левая сторона смотрит
// в +x. В левой перегородке дверь, в нижней наружной стене — окно гостиной.
function flat() {
  const box = benchFlat();
  const { project } = box;
  const roomId = (name) => project.rooms.find((room) => room.name === name).id;
  const wallId = (test) => project.walls.find(test).id;
  return {
    ...box,
    living: roomId("Гостиная"),
    hall: roomId("Коридор"),
    bedroom: roomId("Спальня"),
    left: wallId((wall) => wall.aMm.x === -1000 && wall.bMm.x === -1000),
    right: wallId((wall) => wall.aMm.x === 1000 && wall.bMm.x === 1000),
    top: wallId((wall) => wall.aMm.y === -1800 && wall.bMm.y === -1800),
  };
}

const BLUE = "#336699";
const SAND = "#CFC1A8";
const GREEN = "#8A9268";

test("краска стороны стены: верхний регистр, повтор без шага, сброс снимает ключ и опустевший paint", () => {
  const box = flat();
  const one = setWallPaint(box.project, box.left, "left", "#aabbcc");
  assert.equal(one.changed, true);
  assert.deepEqual(findWall(one.project, box.left).paint, { left: "#AABBCC" });
  assert.equal(wallPaintOf(findWall(one.project, box.left), "left"), "#AABBCC");
  assert.equal(wallPaintOf(findWall(one.project, box.left), "right"), null);
  assert.equal(setWallPaint(one.project, box.left, "left", "#AABBCC").changed, false, "тот же цвет — пустой шаг истории");
  const two = setWallPaint(one.project, box.left, "right", BLUE).project;
  assert.deepEqual(findWall(two, box.left).paint, { left: "#AABBCC", right: BLUE });
  const back = setWallPaint(setWallPaint(two, box.left, "left", null).project, box.left, "right", "").project;
  assert.equal("paint" in findWall(back, box.left), false, "опустевшая краска осталась ключом");
  assert.deepEqual(findWall(back, box.left), findWall(box.project, box.left));
  assert.throws(() => setWallPaint(box.project, box.left, "left", "красный"), { code: "paintColorInvalid" });
  assert.throws(() => setWallPaint(box.project, box.left, "top", "#FFFFFF"), { code: "paintPartInvalid" });
  assert.equal(paintColorValue("  "), null);
  // Объект, который не красили, ключа не получает ни у одной стены и комнаты.
  assert.equal(JSON.stringify(box.project).includes('"paint"'), false);
});

test("пол и потолок — один цвет на помещение; сброс возвращает помещение байт в байт", () => {
  const box = flat();
  const floor = setRoomPaint(box.project, box.hall, "floor", SAND);
  assert.equal(floor.changed, true);
  const both = setRoomPaint(floor.project, box.hall, "ceiling", "#ffffff").project;
  assert.deepEqual(findRoom(both, box.hall).paint, { floor: SAND, ceiling: "#FFFFFF" });
  assert.equal(roomPaintOf(findRoom(both, box.hall), "ceiling"), "#FFFFFF");
  assert.equal(roomPaintOf(findRoom(both, box.living), "floor"), null);
  // Имя, цвет контура и прочее у помещения не тронуты.
  const { paint, ...rest } = findRoom(both, box.hall);
  assert.deepEqual(rest, findRoom(box.project, box.hall));
  const back = setRoomPaint(setRoomPaint(both, box.hall, "floor", null).project, box.hall, "ceiling", null).project;
  assert.deepEqual(findRoom(back, box.hall), findRoom(box.project, box.hall));
  assert.throws(() => setRoomPaint(box.project, box.hall, "wall", SAND), { code: "paintPartInvalid" });
  assert.throws(() => setRoomPaint(box.project, "нет", "floor", SAND), { code: "roomNotFound" });
});

test("деление стены отдаёт краску обоим кускам", () => {
  const box = flat();
  const painted = setWallPaint(box.project, box.top, "right", GREEN).project;
  const split = splitWall(painted, box.top, 3000);
  assert.equal(wallPaintOf(split.first, "right"), GREEN);
  assert.equal(wallPaintOf(split.second, "right"), GREEN);
  assert.equal(wallPaintOf(split.second, "left"), null);
});

test("все стены помещения разом: стороны те же, что у развёртки помещения", () => {
  const box = flat();
  const sides = roomPaintSides(box.project, box.hall);
  // Перегородки смотрят в коридор: левая — левой стороной, правая — правой.
  assert.ok(sides.some((item) => item.wallId === box.left && item.side === "left"));
  assert.ok(sides.some((item) => item.wallId === box.right && item.side === "right"));
  assert.ok(!sides.some((item) => item.wallId === box.left && item.side === "right"), "сторона гостиной досталась коридору");
  assert.deepEqual(roomWallsPaint(box.project, box.hall), { color: null, mixed: false, count: sides.length });
  const all = setRoomWallsPaint(box.project, box.hall, SAND);
  assert.equal(all.changed, true);
  assert.equal(all.count, sides.length);
  for (const { wallId, side } of sides) assert.equal(wallPaintOf(findWall(all.project, wallId), side), SAND);
  // Сторона гостиной у той же перегородки не тронута.
  assert.equal(wallPaintOf(findWall(all.project, box.left), "right"), null);
  assert.deepEqual(roomWallsPaint(all.project, box.hall), { color: SAND, mixed: false, count: sides.length });
  const mixed = setWallPaint(all.project, box.left, "left", BLUE).project;
  assert.equal(roomWallsPaint(mixed, box.hall).mixed, true);
  const cleared = setRoomWallsPaint(mixed, box.hall, null).project;
  assert.equal(JSON.stringify(cleared.walls).includes('"paint"'), false);
});

test("палитра краски — двадцать четыре кода, как сетка окна цвета", () => {
  assert.equal(PAINT_PALETTE.length, 24);
  for (const color of PAINT_PALETTE) assert.match(color, /^#[0-9A-F]{6}$/);
  assert.equal(new Set(PAINT_PALETTE).size, 24);
});

function paintedFlat() {
  const box = flat();
  let project = setRoomPaint(box.project, box.hall, "floor", SAND).project;
  project = setRoomPaint(project, box.hall, "ceiling", BLUE).project;
  project = setWallPaint(project, box.left, "left", GREEN).project;
  return { ...box, plain: box.project, project };
}

test("«Объём»: краска ложится на свою комнату и свою сторону, геометрия та же грань в грань", () => {
  const box = paintedFlat();
  const plain = volumeScene(box.plain, box.schemeId);
  const scene = volumeScene(box.project, box.schemeId);
  assert.ok(plain.faces.every((face) => !face.paint), "некрашеный объект получил краску");
  assert.equal(scene.faces.length, plain.faces.length);
  assert.deepEqual(
    scene.faces.map((face) => face.p),
    plain.faces.map((face) => face.p),
  );
  const sand = volumePaintRgb(SAND);
  const blue = volumePaintRgb(BLUE);
  const green = volumePaintRgb(GREEN);
  // Пол коридора и его половины полос под стенами — пол в проёмах.
  const floors = scene.faces.filter((face) => face.paint === "floor");
  assert.ok(floors.length >= 3, "крашены только пол и меньше двух полос под стенами: " + floors.length);
  for (const face of floors) {
    assert.equal(face.rgb, sand);
    assert.equal(face.room, box.hall, "крашеный пол не коридора");
    assert.ok(volumeIsFloor(face));
  }
  // Пол гостиной — краской сборки.
  assert.ok(scene.faces.some((face) => face.room === box.living && face.rgb === VOLUME_FLOOR_RGB && face.n.z > 0.9));
  // Потолок: снизу краска, изнанка — крыша прежнего цвета.
  const ceiling = scene.faces.find((face) => face.paint === "ceiling");
  assert.ok(ceiling, "потолок не крашен");
  assert.equal(ceiling.rgb, blue);
  assert.equal(ceiling.backRgb, VOLUME_CEILING_RGB);
  assert.ok(volumeIsCeiling(ceiling));
  // Стена: только сторона коридора левой перегородки, вместе с половинами
  // откосов двери и торцов, — и ни миллиметра со стороны гостиной.
  const walls = scene.faces.filter((face) => face.paint === "wall");
  assert.ok(walls.length > 4, "у стороны с дверью кусков мало: " + walls.length);
  for (const face of walls) {
    assert.equal(face.rgb, green);
    assert.ok(volumeIsWall(face));
    for (const point of face.p) assert.ok(point.x >= -1000 - 0.5, "краска ушла на сторону гостиной: x = " + point.x);
  }
  assert.ok(walls.some((face) => face.doorway), "откосы двери не крашены");
  assert.ok(
    scene.faces.some((face) => face.rgb === VOLUME_WALL_RGB && face.n.x < -0.9 && face.p.every((point) => Math.abs(point.x + 1100) < 1)),
    "сторона гостиной перекрашена",
  );
});

test("«Объём»: пятна ламп ложатся на крашеное, как на некрашеное", () => {
  const box = paintedFlat();
  const live = benchLive(box);
  const count = (project) => {
    const light = volumeLiveLight(volumeScene(project, box.schemeId), live, { physical: true });
    // Пятна лежат картой «грань-хозяин → кольца»: хозяев столько же.
    return light && light.decals ? light.decals.size : 0;
  };
  assert.ok(count(box.plain) > 0);
  assert.equal(count(box.project), count(box.plain), "крашеные пол, потолок и стена потеряли пятна ламп");
});

test("«Объём»: солнечное пятно светлеет из краски пола и стены, а не из бежевого сборки", () => {
  const box = flat();
  let project = setRoomPaint(box.project, box.living, "floor", BLUE).project;
  project = setWallPaint(project, box.top, "right", GREEN).project;
  // Солнце с юга чертежа (+y) светит в окно гостиной на север, к верхней
  // стене: `fade` 1 поднимает пятно ровно до цвета поверхности.
  const sun = { az: 90, rise: 30, fade: 1 };
  const plainSpots = volumeSunSpotFaces(volumeScene(box.project, box.schemeId).sunSpots, sun);
  const spots = volumeSunSpotFaces(volumeScene(project, box.schemeId).sunSpots, sun);
  assert.equal(spots.length, plainSpots.length);
  const same = (rgb, hex) => rgb.join() === volumePaintRgb(hex).join();
  assert.ok(plainSpots.some((face) => face.n.z > 0.9 && face.rgb.join() === VOLUME_FLOOR_RGB.join()), "у некрашеного пятна не цвет пола");
  assert.ok(spots.some((face) => face.n.z > 0.9 && same(face.rgb, BLUE)), "пятно на полу не из его краски");
  assert.ok(spots.some((face) => Math.abs(face.n.z) < 0.1 && same(face.rgb, GREEN)), "пятно на стене не из её краски");
});

test("«Объём»: сверху крашеный потолок не перекрашивает крышу", () => {
  const box = flat();
  const project = setRoomPaint(box.project, box.hall, "ceiling", BLUE).project;
  const box2 = { width: 640, height: 400 };
  const camera = { at: { x: 0, y: 6000, z: 9000 }, yaw: -Math.PI / 2, pitch: -0.9 };
  const fills = (item) => volumeFrame(volumeScene(item, box.schemeId), camera, box2).map((polygon) => polygon.fill);
  assert.deepEqual(fills(project), fills(box.project));
});

// ——— стеклянная стена (правка 2026-10-27) —————————————————————————————————
//
// «Стены тоже добавь возможность сделать стеклянными, например в меню цвета».

test("стеклянная стена: ключ только у стеклянной, краска сторон переживает стекло (G68)", () => {
  const box = flat();
  assert.equal(wallGlassOf(findWall(box.project, box.right)), false);
  const painted = setWallPaint(box.project, box.right, "left", BLUE).project;
  const glass = setWallGlass(painted, box.right, true);
  assert.equal(glass.changed, true);
  assert.equal(glass.wall.glass, true);
  assert.equal(wallPaintOf(glass.wall, "left"), BLUE, "стекло сняло краску");
  assert.equal(setWallGlass(glass.project, box.right, true).changed, false);
  // Деление стены: оба куска стеклянные.
  const pieces = splitWall(glass.project, box.right, 1000);
  assert.ok(pieces.project.walls.filter((wall) => wall.aMm.x === 1000 && wall.bMm.x === 1000).every((wall) => wall.glass === true));
  const back = setWallGlass(glass.project, box.right, false);
  assert.ok(!Object.prototype.hasOwnProperty.call(back.wall, "glass"), "снятое стекло осталось ключом");
  assert.equal(wallPaintOf(back.wall, "left"), BLUE);
});

test("в «Объёме» стеклянная стена — стекло: прозрачна, не стена для пятен ламп и без тени дома", () => {
  const box = flat();
  const before = volumeScene(box.project, box.schemeId);
  const project = setWallGlass(setWallPaint(box.project, box.right, "left", BLUE).project, box.right, true).project;
  const scene = volumeScene(project, box.schemeId);
  // Стороны, торцы, верх стены x = 1000 и откосы её двери — стекло, ни одной
  // стены. Толщина стены 200 мм.
  const onWall = (face) => face.p.every((point) => Math.abs(point.x - 1000) <= 100.01) && !face.doorId;
  const own = scene.faces.filter((face) => face.glass);
  assert.ok(own.length >= 4, "у стены нет стеклянных граней");
  for (const face of own) {
    assert.deepEqual(face.rgb, VOLUME_GLASS_RGB);
    assert.equal(face.clear, true);
    assert.equal(face.alpha, VOLUME_CLEAR_ALPHAS.glass, "стекло стены плотнее стекла двери");
    assert.equal(volumeIsWall(face), false, "стекло осталось стеной для пятен ламп");
  }
  assert.ok(own.every(onWall), "стеклом стало что-то кроме этой стены");
  // У стекла нет непрозрачного верха, вычитаемого из крыши. Саму стену
  // по-прежнему составляют те же боковые грани с теми же проёмами.
  const sides = faces => faces.filter(f => onWall(f) && !f.thing && !f.markId && Math.abs(f.n.z) < 0.001).map(f => f.p);
  assert.deepEqual(sides(scene.faces), sides(before.faces));
  assert.equal(scene.shadowBoxes.length, before.shadowBoxes.length - 1, "стеклянная стена бросает тень дома");
  // Остальные стены — прежние.
  assert.equal(scene.faces.filter((face) => face.glass).length, own.length);
});

test("на плане стеклянная стена — голубой полосой с кромками", () => {
  const box = flat();
  const project = setWallGlass(box.project, box.right, true).project;
  const colours = (source) => {
    const log = [];
    const ctx = new Proxy(
      {},
      {
        get: (target, key) => (key in target ? target[key] : typeof key === "string" && /^(save|restore|beginPath|moveTo|lineTo|stroke|fill|closePath|arc|setLineDash|fillText|strokeText|rect|clip|translate|rotate|scale|setTransform|drawImage|fillRect|strokeRect|measureText|createLinearGradient|quadraticCurveTo|bezierCurveTo|ellipse)$/.test(key) ? (...args) => (key === "measureText" ? { width: 10 } : undefined) : undefined),
        set: (target, key, value) => {
          if (key === "strokeStyle") log.push(value);
          target[key] = value;
          return true;
        },
      },
    );
    drawDrawing(ctx, { project: source, schemeId: box.schemeId, bridge: drawingUnitBridge({ zoom: 0.1, offsetX: 400, offsetY: 300 }) });
    return log;
  };
  assert.ok(!colours(box.project).includes(DRAWING_GLASS));
  assert.ok(colours(project).includes(DRAWING_GLASS), "стеклянная стена нарисована стеной");
});

test("сквозь стеклянную стену идёт свет: солнце и небо в каждую комнату фасада, лампа — в соседку", () => {
  // «Стеклянные стены поправь что бы проходил свет и от светил и от ламп».
  const box = flat();
  const top = findWall(box.project, box.top);
  // Глухая стена свету — её проёмы, стеклянная — проём во всю стену, разрезанный
  // по помещениям, чтобы фасад вдоль трёх комнат светил в каждую.
  assert.deepEqual(volumeLightOpenings(box.project, top), []);
  const glassTop = setWallGlass(box.project, box.top, true).project;
  const scene = volumeScene(glassTop, box.schemeId);
  const pieces = scene.sunSpots.filter((spot) => spot.wallId === box.top && Boolean(spot.left) !== Boolean(spot.right));
  assert.equal(pieces.length, 3, "фасад вдоль трёх комнат светит не в три");
  assert.ok(pieces.every((spot) => !spot.shut), "стекло закрыто, как глухая дверь");
  const covered = pieces.reduce((sum, spot) => sum + spot.toMm - spot.fromMm, 0);
  assert.ok(covered > 8000, "свет проходит не по всей стене: " + covered);
  // Небо светит комнаты сквозь фасад: колец окон стало больше.
  const day = volumeMood({ minutes: 12 * 60 }).tint;
  const windows = (project) => volumeLiveLight(volumeScene(project, box.schemeId), new Map(), { physical: true, tint: day }).skyDecals.size;
  assert.ok(windows(glassTop) > windows(box.project), "небо сквозь стекло не светит");
  // Лампы: стеклянная перегородка пропускает их свет к соседке и при закрытой
  // двери — колец в спальне становится больше.
  const live = benchLive(box);
  const night = volumeMood({ minutes: 22 * 60 }).tint;
  const ringsIn = (project, roomId) => {
    let count = 0;
    for (const [face, list] of volumeLiveLight(volumeScene(project, box.schemeId), live, { physical: true, tint: night }).decals) {
      if (face.room === roomId) count += list.length;
    }
    return count;
  };
  const glassRight = setWallGlass(box.project, box.right, true).project;
  assert.ok(ringsIn(glassRight, box.bedroom) > ringsIn(box.project, box.bedroom), "свет ламп сквозь стекло не прошёл");
});
