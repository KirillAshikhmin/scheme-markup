// Мастерская чертежа: чистая половина окна, в котором рисуют стены (таск 125,
// требование G174, третий этап).
//
// DOM, холст и мышь тестами не покрываются намеренно — их проверяет живой
// прогон. Проверяется здесь то, что в окне **не видно глазом** и чего живой
// прогон не поймает:
//
//   1. **Концы соседних стен совпадают точно.** Один росчерк — цепочка
//      отрезков (G177), и соседство выражено равенством целых миллиметров, без
//      допуска. На этом держится будущая развёртка: «почти сходится» в данных
//      превратилось бы в щель в стене, которую никто не заметил бы сегодня.
//   2. **Подложка ложится под чертёж тем же мостом, что у модели.** Окно
//      рисует картинку одним преобразованием холста, а не вызовом
//      `planMmToFraction` на каждый пиксель. Разойдись эти две арифметики —
//      чертёж лёг бы поперёк плана, и увидеть это можно было бы только глазами.
//      Поэтому преобразование сверяется с мостом модели на всех четырёх
//      поворотах подложки.
//   3. **Три случая с началом координат не молчат.** Подложка с калибровкой,
//      подложка без калибровки и схема без подложки — у каждого свой ответ, и
//      строка состояния обязана его назвать.
//   4. **Магниты — прежние, холстовые.** Притяжка считается `render.draftSnap`
//      по «схеме», у которой пиксель плана равен миллиметру; проверяется, что
//      угол кратно 15° и сетка не спорят друг с другом, а сменяются.
//   5. **G68.** Пустой росчерк и нулевой сдвиг не трогают объект — тот же
//      объект по ссылке, ни одного шага истории на пустом месте.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  OPENING_KINDS,
  SCHEME_OBJECT_SHAPES,
  addMark,
  addOpening,
  addRoom,
  addScheme,
  addSchemeObject,
  createProject,
  drawingBoundsMm,
  ensureSchemeObjectKinds,
  findMark,
  findSchemeObject,
  findScheme,
  openingsInWall,
  planFractionToMm,
  planMmToFraction,
  planOriginOf,
  planPixelsPerMeter,
  planSizeMeters,
  schemeObjectKindsInOrder,
  setPlanOrigin,
  setPlanScale,
  setSchemeWallHeight,
  schemeObjectCorners,
  segmentDistanceMm,
  updateSchemeObject,
  wallVectors,
  wallsOnScheme,
} from "../src/model.js";
import {
  LABEL_TURN_RADIUS,
  drawingDoorLeaf,
  drawingHitObject,
  gridDrawStepMm,
  planToScreen,
} from "../src/render.js";
import { identityTransform, rotateTransform } from "../src/imagePrep.js";
import { volumeObjectFrame } from "../src/volume.js";
import { applyPlanEdit } from "../src/panels/schemes.js";
import {
  WORKSHOP_CONTOUR_MIN,
  WORKSHOP_EMPTY_MM,
  WORKSHOP_GRID_STEPS_MM,
  WORKSHOP_OBJECT_FALLBACK,
  WORKSHOP_OBJECT_WAYS,
  WORKSHOP_OPENING_DEFAULTS,
  WORKSHOP_ADDING,
  WORKSHOP_MODES,
  WORKSHOP_ORIGIN_AT,
  WORKSHOP_SHEET,
  WORKSHOP_SUBJECTS,
  WORKSHOP_UNIT,
  WORKSHOP_ZOOM_MAX,
  WORKSHOP_ZOOM_MIN,
  workshopAddChain,
  workshopAlongWall,
  workshopAttachOrigin,
  workshopChain,
  workshopClampZoom,
  workshopEnsureSheet,
  workshopExtentMm,
  workshopFitView,
  workshopHint,
  workshopInitialTool,
  workshopLengthAt,
  workshopEscStep,
  workshopModeOf,
  workshopMoveAnchorMm,
  workshopMoveDeltaMm,
  workshopMoveVertex,
  workshopMoveWall,
  workshopObjectDefaultsByName,
  workshopObjectHandles,
  workshopObjectPatch,
  workshopObjectRectAt,
  workshopOpeningAt,
  workshopPlacePointMm,
  workshopPathAnchor,
  workshopPathSources,
  workshopPick,
  workshopRoomManual,
  workshopRoomTrace,
  workshopPointsExtend,
  workshopPointsInsert,
  workshopPointsMove,
  workshopPointsRemove,
  workshopRectCornerPatch,
  workshopRectFromContour,
  workshopSelectionOf,
  workshopShapeOfWay,
  workshopTryOpening,
  workshopPlacement,
  workshopPlanPointScreen,
  workshopRoundMm,
  workshopSnapMm,
  workshopStatus,
  workshopToolOf,
  workshopTurnBy,
  workshopTurnDeg,
  workshopTurnHandle,
  workshopTurnToward,
  workshopFrontAxis,
  workshopWallTurnDeg,
  WORKSHOP_TURN_HALF_DEG,
  WORKSHOP_TURN_SNAP_DEG,
  WORKSHOP_TURN_STEP_DEG,
  WORKSHOP_TURN_WALL_MM,
  workshopVertexEnds,
  workshopWayOfShape,
} from "../src/panels/workshop.js";
import { strings } from "../src/strings.js";

// План 1200 × 800 точек, в метре ровно 100 точек — как в тестах модели
// чертежа: миллиметр равен десятой доле точки, и доли считаются в уме.
function planProject() {
  const added = addScheme(createProject(), { name: "1 этаж", imageId: "plan-1", width: 1200, height: 800 });
  const project = setPlanScale(added.project, added.scheme.id, {
    a: { x: 0.1, y: 0.5 },
    b: { x: 0.6, y: 0.5 },
    meters: 6,
  }).project;
  return { project, schemeId: added.scheme.id };
}

function blankProject() {
  const added = addScheme(createProject(), { name: "от руки" });
  return { project: added.project, schemeId: added.scheme.id };
}

test("ручная обводка чертежа переводит миллиметры в доли и не меняет исходный объект", () => {
  const base = blankProject();
  const room = addRoom(base.project, "Комната");
  const before = JSON.stringify(room.project);
  const points = [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 2000 }, { x: 0, y: 2000 }];
  const made = workshopRoomManual(room.project, base.schemeId, room.room.id, points);
  assert.equal(made.ok, true);
  assert.equal(JSON.stringify(room.project), before);
  assert.equal(made.outline.roomId, room.room.id);
  assert.deepEqual(made.outline.points.map((point) => planFractionToMm(made.project, base.schemeId, point)), points);
});

test("автообводка чертежа использует стены и отказывает на занятой области", () => {
  const base = blankProject();
  const room = addRoom(base.project, "Комната");
  const walls = workshopAddChain(room.project, base.schemeId, ROOM, 100).project;
  const made = workshopRoomTrace(walls, base.schemeId, room.room.id, { x: 2000, y: 1500 });
  assert.equal(made.ok, true);
  assert.equal(made.outline.schemeId, base.schemeId);
  assert.ok(made.areaMm2 > 0);
  assert.equal(workshopRoomTrace(made.project, base.schemeId, room.room.id, { x: 2000, y: 1500 }).reason, "taken");
});

const viewOf = (patch) => ({ zoom: 0.1, offsetX: 400, offsetY: 300, ...patch });

// Чертёж прежней сборки: по нему держится G68 — чужой объект не меняется ни от
// одной новой строки окна.
const LEGACY_DRAWING_TEXT = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "legacy-drawing-project.json"),
  "utf8",
);

// Цепочка «как рисуют комнату»: четыре клика по углам и пятый в первый угол.
const ROOM = [
  { x: 0, y: 0 },
  { x: 4000, y: 0 },
  { x: 4000, y: 3000 },
  { x: 0, y: 3000 },
  { x: 0, y: 0 },
];

// ——— росчерк в цепочку стен ————————————————————————————————————————————

test("один росчерк — цепочка отрезков с общими концами", () => {
  const walls = workshopChain(ROOM);
  assert.equal(walls.length, 4, "пять вершин дают четыре стены");
  for (let index = 1; index < walls.length; index += 1) {
    assert.deepEqual(
      walls[index].aMm,
      walls[index - 1].bMm,
      "конец стены и начало следующей — одна и та же точка, без допуска",
    );
  }
  assert.deepEqual(walls[3].bMm, walls[0].aMm, "замкнутая цепочка сходится в первую вершину");
});

test("два клика в одну точку — один клик, а не стена нулевой длины", () => {
  const walls = workshopChain([
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
  ]);
  assert.equal(walls.length, 1);
  assert.deepEqual(walls[0], { aMm: { x: 0, y: 0 }, bMm: { x: 1000, y: 0 } });
});

test("одной вершины на стену не хватает", () => {
  assert.deepEqual(workshopChain([{ x: 10, y: 10 }]), []);
  assert.deepEqual(workshopChain([]), []);
  assert.deepEqual(workshopChain(null), []);
});

test("записанная цепочка сходится концами и в самом объекте", () => {
  const base = planProject();
  const result = workshopAddChain(base.project, base.schemeId, ROOM, 100);
  assert.equal(result.added, 4);
  const walls = wallsOnScheme(result.project, base.schemeId);
  assert.equal(walls.length, 4);
  for (let index = 1; index < walls.length; index += 1) {
    assert.deepEqual(walls[index].aMm, walls[index - 1].bMm, "модель переписала обе копии точки одинаково");
  }
  for (const wall of walls) {
    assert.equal(wall.thicknessMm, 100);
    assert.ok(Number.isInteger(wall.aMm.x) && Number.isInteger(wall.aMm.y), "координаты — целые миллиметры");
  }
});

test("привязка ставится тем же шагом, что первая стена, — в середину подложки", () => {
  const base = planProject();
  assert.equal(planOriginOf(base.project, base.schemeId), null, "до росчерка привязки нет");
  const result = workshopAddChain(base.project, base.schemeId, ROOM, 100);
  assert.equal(result.origin, true, "про привязку сказано вслух — окно показывает это известием");
  assert.deepEqual(planOriginOf(result.project, base.schemeId), { at: WORKSHOP_ORIGIN_AT, turn: 0 });
});

test("вторая цепочка привязку не переставляет — чертёж уехал бы целиком", () => {
  const base = planProject();
  const first = workshopAddChain(base.project, base.schemeId, ROOM, 100);
  const moved = setPlanOrigin(first.project, base.schemeId, { at: { x: 0.2, y: 0.3 }, turn: 90 }).project;
  const second = workshopAddChain(moved, base.schemeId, [{ x: 0, y: 0 }, { x: 500, y: 0 }], 80);
  assert.equal(second.origin, false);
  assert.deepEqual(planOriginOf(second.project, base.schemeId), { at: { x: 0.2, y: 0.3 }, turn: 90 });
});

test("схема без подложки получает лист — тем же шагом, что первая стена", () => {
  // Привязывать не к чему, и «начало координат на подложке» здесь не
  // ставится: ставится **лист** — система координат, без которой доля метки
  // не от чего считаться (таск 127). Про подложку известие молчит.
  const base = blankProject();
  const result = workshopAddChain(base.project, base.schemeId, ROOM, 100);
  assert.equal(result.origin, false, "про привязку к подложке не говорится — подложки нет");
  const scheme = findScheme(result.project, base.schemeId);
  assert.equal(scheme.width, WORKSHOP_SHEET.width);
  assert.equal(scheme.height, WORKSHOP_SHEET.height);
  assert.deepEqual(planOriginOf(result.project, base.schemeId), { at: WORKSHOP_ORIGIN_AT, turn: 0 });
  assert.equal(
    planPixelsPerMeter(result.project, base.schemeId),
    1000 / WORKSHOP_SHEET.mmPerPx,
    "сантиметр на пиксель плана",
  );
  assert.deepEqual(drawingBoundsMm(result.project, base.schemeId), {
    minX: 0,
    minY: 0,
    maxX: 4000,
    maxY: 3000,
    widthMm: 4000,
    heightMm: 3000,
  });
});

test("лист заводится один раз и не переставляется второй цепочкой", () => {
  const base = blankProject();
  const first = workshopAddChain(base.project, base.schemeId, ROOM, 100).project;
  const moved = setPlanOrigin(first, base.schemeId, { at: { x: 0.2, y: 0.3 }, turn: 90 }).project;
  const again = workshopEnsureSheet(moved, base.schemeId);
  assert.equal(again.added, false);
  assert.equal(again.project, moved, "тот же объект по ссылке — ни шага истории, ни updatedAt");
});

test("лист не трогает схему с подложкой", () => {
  const base = planProject();
  assert.equal(workshopEnsureSheet(base.project, base.schemeId).project, base.project);
});

// ——— свой размер схемы старше листа (таск 222, G333) ————————————————————
//
// Схема без подложки, у которой размер и калибровка уже есть, — так приходят
// старые файлы. До таска 222 лист перетирал и то и другое: размер становился
// 4000 × 3000, а метры менялись молча, и длины, по которым заказывают ленту,
// после первой же стены значили другое. Лист добавляет только недостающее.

// Схема без подложки, но со своим размером: ни калибровки, ни привязки.
function sizedBlank(width = 1200, height = 900) {
  const added = addScheme(createProject(), { name: "из старого файла", width, height });
  return { project: added.project, schemeId: added.scheme.id };
}

test("свой размер схема оставляет себе — лист добавляет только недостающее", () => {
  const base = sizedBlank();
  // Метка на такой схеме уже стоит в долях **своего** размера: её не двигают.
  const placed = addMark(base.project, {
    schemeId: base.schemeId,
    typeId: base.project.markTypes[0].id,
    points: [{ x: 0.25, y: 0.75 }],
  });
  const ready = workshopEnsureSheet(placed.project, base.schemeId);
  assert.equal(ready.added, true);
  assert.equal(ready.marks, 0, "пересчитывать нечего: доли и так считались от своего размера");
  assert.deepEqual(
    findMark(ready.project, placed.mark.id).points[0],
    { x: 0.25, y: 0.75 },
    "метку сдвинули вместе с размером",
  );
  const scheme = findScheme(ready.project, base.schemeId);
  assert.equal(scheme.width, 1200, "свой размер перетёрли листом");
  assert.equal(scheme.height, 900);
  // Пиксель остаётся сантиметром, какого бы размера ни был план: 1200 точек —
  // двенадцать метров, ровно `WORKSHOP_EMPTY_MM` по широкой стороне.
  assert.equal(planPixelsPerMeter(ready.project, base.schemeId), 1000 / WORKSHOP_SHEET.mmPerPx);
  assert.deepEqual(planSizeMeters(ready.project, base.schemeId), { width: 12, height: 9 });
  assert.deepEqual(planOriginOf(ready.project, base.schemeId), { at: WORKSHOP_ORIGIN_AT, turn: 0 });
});

test("своя калибровка переживает первую стену — метры молча не меняются", () => {
  // Это и есть цена вопроса: по этим метрам заказывают ленту.
  const base = sizedBlank();
  const own = setPlanScale(base.project, base.schemeId, {
    a: { x: 0.1, y: 0.5 },
    b: { x: 0.6, y: 0.5 },
    meters: 3,
  }).project;
  const perMeter = planPixelsPerMeter(own, base.schemeId);
  const drawn = workshopAddChain(own, base.schemeId, ROOM, 100);
  assert.equal(planPixelsPerMeter(drawn.project, base.schemeId), perMeter, "метры схемы переписал лист");
  assert.equal(findScheme(drawn.project, base.schemeId).width, 1200);
  // Привязки у неё не было — её и добавили, одну.
  assert.deepEqual(planOriginOf(drawn.project, base.schemeId), { at: WORKSHOP_ORIGIN_AT, turn: 0 });
  assert.equal(drawn.added, 4);
});

test("пустая схема получает лист ровно как прежде", () => {
  // G333 не трогает главный случай: у схемы без своего размера всё по-старому.
  const base = blankProject();
  const ready = workshopEnsureSheet(base.project, base.schemeId);
  const scheme = findScheme(ready.project, base.schemeId);
  assert.equal(scheme.width, WORKSHOP_SHEET.width);
  assert.equal(scheme.height, WORKSHOP_SHEET.height);
  assert.equal(planPixelsPerMeter(ready.project, base.schemeId), 1000 / WORKSHOP_SHEET.mmPerPx);
  assert.deepEqual(planSizeMeters(ready.project, base.schemeId), { width: 40, height: 30 });
});

test("G68: объект прежней сборки со своим размером не меняет ни размера, ни меток", () => {
  const project = JSON.parse(LEGACY_DRAWING_TEXT);
  const schemeId = project.schemes[0].id;
  assert.ok(!project.schemes[0].imageId, "фикстура обязана быть без подложки");
  assert.equal(project.schemes[0].width, 1200);
  const marksBefore = JSON.stringify(project.marks);
  const drawn = workshopAddChain(project, schemeId, [{ x: 0, y: 0 }, { x: 1000, y: 0 }], 100);
  const scheme = findScheme(drawn.project, schemeId);
  assert.equal(scheme.width, 1200, "размер чужой схемы перетёрли листом");
  assert.equal(scheme.height, 900);
  assert.equal(JSON.stringify(drawn.project.marks), marksBefore, "метки чужого объекта сдвинулись");
  assert.equal(drawn.marks, 0);
});

test("метка на листе доезжает до тех же миллиметров, что стена", () => {
  // Это и есть смысл листа: доля метки и миллиметр стены меряются одним
  // планом. Промах здесь значил бы, что метка стоит не на той стене.
  const base = blankProject();
  const sheet = workshopEnsureSheet(base.project, base.schemeId).project;
  for (const mm of [{ x: 0, y: 0 }, { x: 3500, y: -2000 }, { x: -12000, y: 9000 }]) {
    const fraction = planMmToFraction(sheet, base.schemeId, mm);
    assert.ok(fraction, "мост листа обязан работать");
    assert.deepEqual(planFractionToMm(sheet, base.schemeId, fraction), mm);
  }
  // Сорок на тридцать метров вокруг нуля — граница листа названа числом.
  assert.deepEqual(planMmToFraction(sheet, base.schemeId, { x: -20000, y: -15000 }), { x: 0, y: 0 });
  assert.deepEqual(planMmToFraction(sheet, base.schemeId, { x: 20000, y: 15000 }), { x: 1, y: 1 });
});

test("G68: пустой росчерк не трогает объект — тот же объект по ссылке", () => {
  const base = planProject();
  const result = workshopAddChain(base.project, base.schemeId, [{ x: 5, y: 5 }], 100);
  assert.equal(result.project, base.project, "ни нового объекта, ни привязки на пустом месте");
  assert.equal(result.added, 0);
});

// ——— правка нарисованного ——————————————————————————————————————————————

function drawnRoom() {
  const base = planProject();
  const result = workshopAddChain(base.project, base.schemeId, ROOM, 100);
  return { project: result.project, schemeId: base.schemeId };
}

test("вершину держат все стены, что в ней сошлись, — и едут вместе", () => {
  const base = drawnRoom();
  const corner = { x: 4000, y: 0 };
  assert.equal(workshopVertexEnds(wallsOnScheme(base.project, base.schemeId), corner).length, 2);
  const result = workshopMoveVertex(base.project, base.schemeId, corner, { x: 4500, y: -200 });
  assert.equal(result.moved, 2, "угол держат два конца — переехать обязаны оба");
  const walls = wallsOnScheme(result.project, base.schemeId);
  assert.deepEqual(walls[0].bMm, { x: 4500, y: -200 });
  assert.deepEqual(walls[1].aMm, { x: 4500, y: -200 });
  assert.deepEqual(walls[1].aMm, walls[0].bMm, "цепочка осталась цепочкой");
  assert.deepEqual(walls[2].aMm, { x: 4000, y: 3000 }, "чужие углы не тронуты");
});

test("в точке, где нет ни одного конца, двигать нечего", () => {
  const base = drawnRoom();
  const result = workshopMoveVertex(base.project, base.schemeId, { x: 123, y: 456 }, { x: 0, y: 0 });
  assert.equal(result.moved, 0);
  assert.equal(result.project, base.project);
});

test("стена едет целиком — оба конца на один целый сдвиг", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const result = workshopMoveWall(base.project, wall.id, { x: 250, y: -40 });
  assert.equal(result.moved, true);
  const moved = wallsOnScheme(result.project, base.schemeId)[0];
  assert.deepEqual(moved.aMm, { x: 250, y: -40 });
  assert.deepEqual(moved.bMm, { x: 4250, y: -40 });
});

test("нулевой сдвиг объект не трогает — шага истории на дрожание руки не бывает", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const result = workshopMoveWall(base.project, wall.id, { x: 0.4, y: -0.4 });
  assert.equal(result.moved, false);
  assert.equal(result.project, base.project);
});

test("минус нуля в сдвиге приводится к нулю — иначе равенство концов разошлось бы", () => {
  assert.deepEqual(workshopRoundMm({ x: -0.4, y: -0.2 }), { x: 0, y: 0 });
  assert.ok(Object.is(workshopRoundMm({ x: -0.4, y: 0 }).x, 0), "именно 0, а не -0");
});

test("координату за потолком модели прижимаем, а не роняем ошибкой", () => {
  const far = workshopRoundMm({ x: 5e9, y: -5e9 });
  assert.equal(far.x, 1000000);
  assert.equal(far.y, -1000000);
});

// ——— что под курсором ——————————————————————————————————————————————————

test("вершина старше тела стены: ею правят угол", () => {
  const base = drawnRoom();
  const view = viewOf({ zoom: 0.05 });
  const pick = workshopPick(base.project, base.schemeId, { x: 10, y: 10 }, view);
  assert.equal(pick.kind, "vertex");
  assert.deepEqual(pick.atMm, { x: 0, y: 0 });
});

test("толстую стену ловят по её ширине, а не по осевой линии", () => {
  const base = planProject();
  const thick = workshopAddChain(base.project, base.schemeId, [{ x: 0, y: 0 }, { x: 4000, y: 0 }], 400);
  const view = viewOf({ zoom: 0.02 });
  // 150 мм от оси — внутри стены толщиной 400, но дальше порога в 6 экранных
  // пикселей (на этом масштабе это 300 мм)… проверяем именно толщину: берём
  // точку, которая ближе половины толщины и дальше середины.
  const inside = workshopPick(thick.project, base.schemeId, { x: 2000, y: 190 }, viewOf({ zoom: 1 }));
  assert.equal(inside && inside.kind, "wall");
  const outside = workshopPick(thick.project, base.schemeId, { x: 2000, y: 260 }, viewOf({ zoom: 1 }));
  assert.equal(outside, null, "за краем стены брать нечего");
  assert.ok(view.zoom > 0);
});

test("мимо всего — ничего: клик по пустому месту снимает выделение", () => {
  const base = drawnRoom();
  assert.equal(workshopPick(base.project, base.schemeId, { x: 2000, y: 1500 }, viewOf({ zoom: 1 })), null);
});

// ——— подложка под чертежом —————————————————————————————————————————————

test("три случая подложки, и ни один не «просто не рисуем»", () => {
  assert.equal(workshopPlacement(createProject(), "нет такой").kind, "noScheme");
  const blank = blankProject();
  assert.equal(workshopPlacement(blank.project, blank.schemeId).kind, "noImage");
  const noScale = addScheme(createProject(), { name: "без масштаба", imageId: "p", width: 1000, height: 1000 });
  assert.equal(workshopPlacement(noScale.project, noScale.scheme.id).kind, "noScale");
});

// Режим экрана помнится браузером, а ряд кнопок режимов спрятан, пока не
// открыта схема, — значит «в чертёж без объекта не попасть» держалось на
// спрятанной кнопке. `setScreen("drawing")` из скрипта живого прогона (таск
// 267) ронял дверь `TypeError`, а с ней левую панель: она спрашивает место на
// каждой перерисовке.
test("двери места объекта может не быть вовсе — она отвечает, а не падает", () => {
  for (const project of [null, undefined]) {
    assert.equal(workshopPlacement(project, null).kind, "noScheme", "дверь упала без объекта");
    assert.equal(workshopPlacement(project, "любая").kind, "noScheme");
  }
  // Объект есть, схема не открыта — тот же ответ, и это он был и раньше.
  assert.equal(workshopPlacement(createProject(), null).kind, "noScheme");
});

// Заказчик открыл чертёж на своём доме и не увидел загруженной картинки:
// слой «Подложка» стоял погашенным. Причина была в замкнутом круге — привязка
// записывается первой стеной, а подложка показывалась только при записанной
// привязке. То есть картинку не показывали, пока по ней не обведут стену.
test("подложка видна до первой стены — место известно заранее", () => {
  const base = planProject();
  const pending = workshopPlacement(base.project, base.schemeId);
  assert.equal(pending.kind, "ready", "картинку показываем сразу, иначе обводить нечего");
  assert.equal(pending.pending, true, "но в объекте привязки ещё нет");
  assert.deepEqual(pending.at, WORKSHOP_ORIGIN_AT);
  assert.equal(pending.turn, 0);
  // Записанная привязка ставит картинку ровно туда же — обводка не прыгнет
  // в тот миг, когда первая стена запишет привязку в объект.
  const attached = workshopAttachOrigin(base.project, base.schemeId).project;
  const ready = workshopPlacement(attached, base.schemeId);
  assert.equal(ready.kind, "ready");
  assert.equal(ready.pending, false);
  assert.equal(ready.mmPerPx, 10, "в точке плана десять миллиметров — сто точек на метр");
  assert.deepEqual(ready.at, pending.at);
  assert.equal(ready.turn, pending.turn);
});

test("преобразование подложки совпадает с мостом модели — на всех четырёх поворотах", () => {
  const base = planProject();
  const view = viewOf({});
  for (const turn of [0, 90, 180, 270]) {
    const project = setPlanOrigin(base.project, base.schemeId, { at: { x: 0.3, y: 0.6 }, turn }).project;
    const placement = workshopPlacement(project, base.schemeId);
    assert.equal(placement.kind, "ready");
    for (const point of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.3, y: 0.6 }, { x: 0.75, y: 0.2 }]) {
      const mine = workshopPlanPointScreen(point, placement, view);
      const mm = planFractionToMm(project, base.schemeId, point);
      const theirs = planToScreen(mm, WORKSHOP_UNIT, view);
      // Миллиметры модель округляет, экранный пиксель этого округления стоит
      // десятой доли точки на этом масштабе — поэтому сверка с допуском.
      assert.ok(
        Math.hypot(mine.x - theirs.x, mine.y - theirs.y) < 0.2,
        "поворот " + turn + ": окно рисует подложку не там, где её видит модель",
      );
    }
  }
});

test("поворот подложки довозит чертёж: та же точка плана — те же миллиметры", () => {
  // Это свойство модели (таск 123), но увидеть его можно впервые здесь: до
  // мастерской чертёж не показывался нигде. Если бы привязка не получала
  // прибавку поворота, нарисованная стена легла бы поперёк той, по которой её
  // обводили, — и прогон про это молчал бы.
  const base = planProject();
  const project = workshopAttachOrigin(base.project, base.schemeId).project;
  const spot = { x: 0.72, y: 0.25 };
  const before = planFractionToMm(project, base.schemeId, spot);
  const transform = rotateTransform(identityTransform(), 90);
  const turned = applyPlanEdit(project, base.schemeId, {
    imageId: "plan-2",
    width: 800,
    height: 1200,
    transform,
  }).project;
  // Доля той же точки плана после поворота — та же арифметика, что у меток.
  const moved = { x: 1 - spot.y, y: spot.x };
  const after = planFractionToMm(turned, base.schemeId, moved);
  assert.ok(
    Math.hypot(after.x - before.x, after.y - before.y) <= 2,
    "миллиметры той же точки плана разошлись: " + JSON.stringify({ before, after }),
  );
  assert.equal(planOriginOf(turned, base.schemeId).turn, 90, "привязка получила прибавку поворота");
});

// ——— притяжка: прежние магниты холста ——————————————————————————————————

test("сетка включена — узел сетки, и угол её не сдвигает", () => {
  const snap = workshopSnapMm([{ x: 0, y: 0 }], { x: 1240, y: 87 }, viewOf({ zoom: 1 }), {
    gridMm: 500,
    gridSnap: true,
  });
  assert.deepEqual(snap.point, { x: 1000, y: 0 });
  assert.equal(snap.grid, true);
});

test("сетка выключена — работает прежний магнит угла кратно 15°", () => {
  // Второй конец почти горизонтален: промах на пару миллиметров забирает тот
  // же `render.draftSnap`, которым рисуют ломаную на холсте.
  const snap = workshopSnapMm([{ x: 0, y: 0 }], { x: 3000, y: 40 }, viewOf({ zoom: 1 }), {
    gridMm: 500,
    gridSnap: false,
  });
  assert.equal(snap.point.y, 0, "почти горизонталь дотянута до горизонтали");
  assert.equal(snap.point.x, 3000, "продольная координата осталась под курсором");
  assert.equal(snap.snapped, true);
});

test("Alt снимает всё разом — косую стену по чужому плану рисуют свободной рукой", () => {
  const snap = workshopSnapMm([{ x: 0, y: 0 }], { x: 3000, y: 40 }, viewOf({ zoom: 1 }), {
    gridMm: 500,
    gridSnap: true,
    free: true,
  });
  assert.deepEqual(snap.point, { x: 3000, y: 40 });
  assert.equal(snap.grid, false);
  assert.equal(snap.snapped, false);
});

test("первая вершина садится той же дверью — без предыдущей точки угла нет", () => {
  const free = workshopSnapMm([], { x: 1234.6, y: -87.4 }, viewOf({ zoom: 1 }), { gridMm: 500, gridSnap: false });
  assert.deepEqual(free.point, { x: 1235, y: -87 }, "дробные миллиметры округляются на границе модели");
  const node = workshopSnapMm([], { x: 1234.6, y: -87.4 }, viewOf({ zoom: 1 }), { gridMm: 500, gridSnap: true });
  assert.deepEqual(node.point, { x: 1000, y: 0 });
});

// ——— перенос садится на сетку, а не ходит шагом мимо неё (таск 176, D40) ——
//
// Снимок заказчика: «при изменении размера объекта он съезжает с сетки.
// двигается нужным шагом, но вот к сетке не притягивается». Шаг считался от
// точки нажатия — `узел(курсор) − точка нажатия`, — и к нему навсегда
// прибавлялось расстояние от места, за которое вещь взяли, до ближайшего узла.

test("вещь садится серединой на узел, за какой край её ни возьми", () => {
  const view = viewOf({ zoom: 0.1 });
  const grid = { gridMm: 500, gridSnap: true };
  const object = { shape: "rect", atMm: { x: 2000, y: 1500 }, widthMm: 1200, depthMm: 100, turnDeg: 0 };
  const anchor = workshopMoveAnchorMm(object);
  assert.deepEqual(anchor, { x: 2000, y: 1500 }, "опора прямоугольника — его середина");
  // Взялись за правый край, в 20 мм от узла: прежде вещь так и ездила в 20 мм
  // от сетки — шагом 20, 520, 1020. Теперь на узел садится середина, а рука
  // решает, на какой именно: ход руки прибавляется к опоре, и узел берётся
  // ближайший к ней.
  const press = { x: 2480, y: 1530 };
  for (const [cursor, middle] of [
    [{ x: 2600, y: 1530 }, { x: 2000, y: 1500 }],
    [{ x: 2900, y: 1530 }, { x: 2500, y: 1500 }],
    [{ x: 3400, y: 1530 }, { x: 3000, y: 1500 }],
  ]) {
    const delta = workshopMoveDeltaMm(anchor, press, cursor, view, grid).deltaMm;
    const now = { x: object.atMm.x + delta.x, y: object.atMm.y + delta.y };
    assert.deepEqual(now, middle, "курсор " + cursor.x + ": середина уехала мимо узла в " + JSON.stringify(now));
  }
});

test("Alt снимает притяжку переноса — остаётся чистый ход руки", () => {
  const view = viewOf({ zoom: 0.1 });
  const anchor = { x: 2000, y: 1500 };
  const delta = workshopMoveDeltaMm(anchor, { x: 2480, y: 1530 }, { x: 2600, y: 1570 }, view, {
    gridMm: 500,
    gridSnap: true,
    free: true,
  });
  assert.deepEqual(delta.deltaMm, { x: 120, y: 40 });
});

test("сетка выключена — перенос идёт за рукой, как и ходил", () => {
  const view = viewOf({ zoom: 0.1 });
  const delta = workshopMoveDeltaMm({ x: 2000, y: 1500 }, { x: 2480, y: 1530 }, { x: 2600, y: 1570 }, view, {
    gridMm: 500,
    gridSnap: false,
  });
  assert.deepEqual(delta.deltaMm, { x: 120, y: 40 });
});

test("у полосы и у стены опора — первая вершина: на узлы садятся вершины", () => {
  const band = { shape: "polyline", pointsMm: [{ x: 1230, y: 870 }, { x: 3230, y: 870 }], depthMm: 600 };
  assert.deepEqual(workshopMoveAnchorMm(band), { x: 1230, y: 870 });
  const wall = { id: "стена", aMm: { x: 1230, y: 870 }, bMm: { x: 3230, y: 870 }, thicknessMm: 100 };
  assert.deepEqual(workshopMoveAnchorMm(wall), { x: 1230, y: 870 });
  // И садится она ровно на узел, а не рядом с ним.
  const delta = workshopMoveDeltaMm(workshopMoveAnchorMm(wall), { x: 2000, y: 900 }, { x: 2600, y: 1400 }, viewOf({ zoom: 0.1 }), {
    gridMm: 500,
    gridSnap: true,
  }).deltaMm;
  assert.deepEqual({ x: wall.aMm.x + delta.x, y: wall.aMm.y + delta.y }, { x: 2000, y: 1500 });
});

test("опоры нет — остаётся сырой ход руки, и ничего не падает", () => {
  const delta = workshopMoveDeltaMm(null, { x: 10, y: 20 }, { x: 40, y: 60 }, viewOf({ zoom: 0.1 }), {
    gridMm: 500,
    gridSnap: true,
  });
  assert.deepEqual(delta.deltaMm, { x: 30, y: 40 });
  assert.equal(delta.corner, null, "целей магнита не было — и угла нет");
  assert.equal(workshopMoveAnchorMm(null), null);
  assert.equal(workshopMoveAnchorMm({ shape: "polyline", pointsMm: [] }), null);
});

test("шаги сетки идут по возрастанию и включают точный шаг 10 мм", () => {
  assert.deepEqual([...WORKSHOP_GRID_STEPS_MM].sort((a, b) => a - b), WORKSHOP_GRID_STEPS_MM);
  assert.equal(WORKSHOP_GRID_STEPS_MM[0], 10);
  assert.ok(WORKSHOP_GRID_STEPS_MM.includes(50));
  const snapped = workshopSnapMm([], { x: 1234, y: 567 }, viewOf({ zoom: 1 }), { gridMm: 10, gridSnap: true });
  assert.deepEqual(snapped.point, { x: 1230, y: 570 });
});

test("мелкую сетку рисуем кратным шагом, а притягиваем выбранным", () => {
  // Мера переехала в общий слой (`render.gridDrawStepMm`, таск 193): сетку
  // рисуют оба поля, и своей меры у мастерской больше нет.
  // Сто миллиметров при 0,01 пикселя на миллиметр — это один пиксель на линию:
  // такая гребёнка читается заливкой.
  assert.equal(gridDrawStepMm(100, 1), 100, "на крупном масштабе шаг свой");
  const drawn = gridDrawStepMm(100, 0.01);
  assert.ok(drawn > 100 && drawn % 100 === 0, "шаг отрисовки кратен выбранному: " + drawn);
  assert.ok(drawn * 0.01 >= 5, "и даёт разборчивый просвет");
  assert.equal(gridDrawStepMm(0, 1), 0, "шага нет — сетки нет");
});

// ——— вид окна ——————————————————————————————————————————————————————————

test("пустая схема без подложки получает лист вокруг нуля, а не бесконечность", () => {
  const base = blankProject();
  const extent = workshopExtentMm(base.project, base.schemeId, workshopPlacement(base.project, base.schemeId));
  assert.equal(extent.maxX - extent.minX, WORKSHOP_EMPTY_MM.widthMm);
  assert.equal(extent.maxY - extent.minY, WORKSHOP_EMPTY_MM.heightMm);
  assert.equal(extent.minX + extent.maxX, 0, "лист стоит вокруг нуля — первая вершина попадёт на него");
});

test("нарисованное и подложка влезают в окно вместе", () => {
  const base = drawnRoom();
  const placement = workshopPlacement(base.project, base.schemeId);
  const extent = workshopExtentMm(base.project, base.schemeId, placement);
  // План 1200 × 800 точек по 10 мм — 12 × 8 метров вокруг середины; комната
  // 4 × 3 метра от нуля целиком внутри него.
  assert.ok(extent.minX <= -6000 && extent.maxX >= 6000, "ширина плана попала в габарит");
  assert.ok(extent.maxY >= 4000);
  const view = workshopFitView(extent, { width: 800, height: 600 });
  const middle = planToScreen(
    { x: (extent.minX + extent.maxX) / 2, y: (extent.minY + extent.maxY) / 2 },
    WORKSHOP_UNIT,
    view,
  );
  assert.ok(Math.abs(middle.x - 400) < 0.001 && Math.abs(middle.y - 300) < 0.001, "середина габарита — середина окна");
});

test("масштаб окна зажат с двух сторон", () => {
  assert.equal(workshopClampZoom(0), WORKSHOP_ZOOM_MIN);
  assert.equal(workshopClampZoom(-5), WORKSHOP_ZOOM_MIN);
  assert.equal(workshopClampZoom(1e6), WORKSHOP_ZOOM_MAX);
  assert.equal(workshopClampZoom(0.5), 0.5);
  const tiny = workshopFitView({ minX: 0, minY: 0, maxX: 1e6, maxY: 1e6 }, { width: 10, height: 10 });
  assert.equal(tiny.zoom, WORKSHOP_ZOOM_MIN, "километровый чертёж в окошко не вписывается глубже предела");
});

// ——— строка состояния: три случая, и ни один не молчит ————————————————

test("подложка с калибровкой: сказан размер плана в метрах", () => {
  const base = drawnRoom();
  const line = workshopStatus(base.project, base.schemeId, workshopPlacement(base.project, base.schemeId));
  assert.match(line, /12/, "размер плана в метрах назван");
  assert.match(line, /4000 × 3000/, "и размер самого чертежа");
  assert.ok(line.includes("4"), "и число стен");
  assert.ok(!line.includes(strings.workshop.caseNoScale));
});

test("подложка без калибровки: сказано, что масштаба нет", () => {
  const noScale = addScheme(createProject(), { name: "без масштаба", imageId: "p", width: 1000, height: 1000 });
  const line = workshopStatus(noScale.project, noScale.scheme.id, workshopPlacement(noScale.project, noScale.scheme.id));
  assert.ok(line.includes(strings.workshop.caseNoScale), "молча рисовать в никуда нельзя: " + line);
  assert.ok(line.includes(strings.workshop.sizeEmpty));
});

test("подложки нет вовсе: сказано, что размер берётся из чертежа", () => {
  const base = blankProject();
  const line = workshopStatus(base.project, base.schemeId, workshopPlacement(base.project, base.schemeId));
  assert.ok(line.includes(strings.workshop.caseNoImage));
});

test("повёрнутую подложку состояние называет вслух — иначе это читается как поломка", () => {
  const base = planProject();
  const straight = workshopAttachOrigin(base.project, base.schemeId).project;
  assert.ok(!workshopStatus(straight, base.schemeId, workshopPlacement(straight, base.schemeId)).includes("90°"));
  const turned = setPlanOrigin(base.project, base.schemeId, { at: WORKSHOP_ORIGIN_AT, turn: 90 }).project;
  const line = workshopStatus(turned, base.schemeId, workshopPlacement(turned, base.schemeId));
  assert.match(line, /90°/, line);
});

test("подложка есть, калибровка есть, привязки нет — состояние названо своим словом", () => {
  const base = planProject();
  const line = workshopStatus(base.project, base.schemeId, workshopPlacement(base.project, base.schemeId));
  assert.ok(line.includes(strings.workshop.caseNoOrigin), line);
});

// ——— высоты ————————————————————————————————————————————————————————————

test("высота помещения перебивает общую, пустая — не перебивает", () => {
  const base = drawnRoom();
  let project = setSchemeWallHeight(base.project, base.schemeId, 2700).project;
  const room = addRoom(project, "Кухня");
  project = room.project;
  assert.equal(findScheme(project, base.schemeId).wallHeightMm, 2700);
  assert.ok(!Object.prototype.hasOwnProperty.call(room.room, "wallHeightMm"), "своей высоты у комнаты нет");
});

// ——— ничего лишнего в объекте ——————————————————————————————————————————

test("окно не заводит справочника видов объектов — объектов в этом таске нет", () => {
  const base = drawnRoom();
  assert.ok(
    !Object.prototype.hasOwnProperty.call(base.project, "schemeObjectKinds"),
    "справочник видов заводится по первой надобности, а не рисованием стен",
  );
  assert.ok(!Object.prototype.hasOwnProperty.call(base.project, "openings"));
  assert.ok(!Object.prototype.hasOwnProperty.call(base.project, "schemeObjects"));
});

// ——— таск 126: проёмы в стенах ————————————————————————————————————————
//
// Проверяется то, чего не видно глазом на снимке: что окно **не переписывает
// проверки модели** (призрак и клик считаются одной попыткой записи), что
// створка двери различает все четыре сочетания, и что умолчания по виду
// существуют и не врут.

test("проём садится серединой под курсор и прижимается к концу стены", () => {
  const wall = { aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 };
  assert.equal(workshopOpeningAt(wall, { x: 2000, y: 0 }, 1500), 1250, "середина проёма под курсором");
  assert.equal(workshopOpeningAt(wall, { x: 100, y: 0 }, 1500), 0, "у начала прижат к началу, а не отказ");
  assert.equal(workshopOpeningAt(wall, { x: 3900, y: 0 }, 1500), 2500, "у конца прижат к концу");
  assert.equal(workshopOpeningAt(wall, { x: 2000, y: 0 }, 9000), 0, "шире стены — прижат к началу, откажет модель");
});

test("отступ вдоль стены считается по проекции и не выходит за её концы", () => {
  const wall = { aMm: { x: 0, y: 0 }, bMm: { x: 0, y: 3000 }, thicknessMm: 100 };
  assert.equal(workshopAlongWall(wall, { x: 500, y: 1200 }), 1200, "поперечный промах не считается");
  assert.equal(workshopAlongWall(wall, { x: 0, y: -500 }), 0);
  assert.equal(workshopAlongWall(wall, { x: 0, y: 9000 }), 3000);
});

test("левая нормаль стены — та, что слева, если идти от начала к концу", () => {
  // Экранный `y` растёт вниз: идём вправо — слева оказывается верх.
  const right = wallVectors({ aMm: { x: 0, y: 0 }, bMm: { x: 1000, y: 0 } });
  assert.deepEqual(right.u, { x: 1, y: 0 });
  assert.deepEqual(right.n, { x: 0, y: -1 });
  const down = wallVectors({ aMm: { x: 0, y: 0 }, bMm: { x: 0, y: 1000 } });
  assert.deepEqual(down.n, { x: 1, y: 0 }, "идём вниз — слева восток");
  assert.equal(wallVectors({ aMm: { x: 5, y: 5 }, bMm: { x: 5, y: 5 } }), null);
});

test("четыре сочетания петель и стороны — четыре разные створки", () => {
  const wall = { aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 };
  const base = { kind: "door", atMm: 1000, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 };
  const tips = new Set();
  const hinges = new Set();
  for (const hinge of ["start", "end"]) {
    for (const swing of ["left", "right"]) {
      const leaf = drawingDoorLeaf(wall, { ...base, hinge, swing });
      tips.add(leaf.tip.x + "/" + leaf.tip.y);
      hinges.add(leaf.hinge.x + "/" + leaf.hinge.y);
      assert.equal(
        Math.round(Math.hypot(leaf.tip.x - leaf.hinge.x, leaf.tip.y - leaf.hinge.y)),
        900,
        "полотно длиной в проём",
      );
      assert.equal(
        Math.round(Math.hypot(leaf.closed.x - leaf.hinge.x, leaf.closed.y - leaf.hinge.y)),
        900,
        "закрытое положение — второй косяк",
      );
    }
  }
  assert.equal(tips.size, 4, "четыре разных кончика полотна — четыре разные двери");
  assert.equal(hinges.size, 2, "петли бывают у двух косяков");
});

test("петли у начала — у ближнего к началу стены косяка, сторона — левая нормаль", () => {
  const wall = { aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 };
  const leaf = drawingDoorLeaf(wall, {
    kind: "door",
    atMm: 1000,
    widthMm: 900,
    hinge: "start",
    swing: "left",
  });
  assert.deepEqual(leaf.hinge, { x: 1000, y: 0 });
  assert.deepEqual(leaf.closed, { x: 1900, y: 0 });
  assert.deepEqual(leaf.tip, { x: 1000, y: -900 }, "налево от направления стены — вверх по экрану");
});

test("призрак и клик считаются одной попыткой: проверки модели не переписаны", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const good = workshopTryOpening(
    base.project,
    { wallId: wall.id, kind: "window", atMm: 1000, widthMm: 1500, heightMm: 1400, heightAboveFloorMm: 800 },
    null,
  );
  assert.equal(good.ok, true);
  assert.equal(openingsInWall(good.project, wall.id).length, 1);

  const wide = workshopTryOpening(
    base.project,
    { wallId: wall.id, kind: "window", atMm: 0, widthMm: 99000, heightMm: 1400, heightAboveFloorMm: 800 },
    null,
  );
  assert.equal(wide.ok, false);
  assert.match(wide.message, /шире стены/, "слова берутся у модели, а не придумываются заново: " + wide.message);

  const overlap = workshopTryOpening(
    good.project,
    { wallId: wall.id, kind: "door", atMm: 1200, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 },
    null,
  );
  assert.equal(overlap.ok, false);
  assert.match(overlap.message, /налезают/, overlap.message);

  // Встык — законно, и окно обязано это пропустить.
  const touching = workshopTryOpening(
    good.project,
    { wallId: wall.id, kind: "door", atMm: 2500, widthMm: 900, heightMm: 2100, heightAboveFloorMm: 0 },
    null,
  );
  assert.equal(touching.ok, true, touching.message);
});

test("проём выше потолка не проходит, и сказано это высотой схемы", () => {
  const base = drawnRoom();
  const low = setSchemeWallHeight(base.project, base.schemeId, 2000).project;
  const wall = wallsOnScheme(low, base.schemeId)[0];
  const attempt = workshopTryOpening(
    low,
    { wallId: wall.id, kind: "window", atMm: 500, widthMm: 1500, heightMm: 1400, heightAboveFloorMm: 800 },
    null,
  );
  assert.equal(attempt.ok, false);
  assert.match(attempt.message, /2200/, attempt.message);
});

test("умолчания по виду заведены на все пять и похожи на то, что ставят", () => {
  for (const kind of OPENING_KINDS) {
    const sizes = WORKSHOP_OPENING_DEFAULTS[kind];
    assert.ok(sizes, "у вида «" + kind + "» нет умолчаний");
    assert.ok(sizes.widthMm > 0 && sizes.heightMm > 0 && sizes.heightAboveFloorMm >= 0);
    // Под потолок 2700 должно влезать всё: иначе первое же умолчание упрётся в
    // отказ модели «проём выше помещения».
    assert.ok(sizes.heightAboveFloorMm + sizes.heightMm <= 2700, kind + " не влезает под потолок 2700");
  }
  assert.equal(WORKSHOP_OPENING_DEFAULTS.door.heightAboveFloorMm, 0, "дверь стоит на полу");
  assert.ok(WORKSHOP_OPENING_DEFAULTS.window.heightAboveFloorMm > 0, "у окна есть подоконник");
  // Стеклянная дверь (таск 180) стоит на полу, как всякая дверь, и свои
  // размеры у неё балконные: уже межкомнатной и выше её.
  assert.equal(WORKSHOP_OPENING_DEFAULTS.glassDoor.heightAboveFloorMm, 0, "стеклянная дверь стоит на полу");
  assert.ok(
    WORKSHOP_OPENING_DEFAULTS.glassDoor.widthMm < WORKSHOP_OPENING_DEFAULTS.door.widthMm,
    "балконная дверь уже межкомнатной",
  );
  assert.ok(
    WORKSHOP_OPENING_DEFAULTS.glassDoor.heightMm > WORKSHOP_OPENING_DEFAULTS.door.heightMm,
    "балконная дверь выше межкомнатной",
  );
});

// ——— таск 126: объекты на полу ————————————————————————————————————————

test("умолчания объектов заведены на все девять стартовых видов", () => {
  for (const [key, name] of Object.entries(strings.schemeObjectKinds)) {
    const defaults = workshopObjectDefaultsByName(name);
    assert.ok(defaults, "у вида «" + name + "» нет умолчаний");
    assert.ok(SCHEME_OBJECT_SHAPES.includes(defaults.shape), key + ": форма неизвестна");
    assert.ok(defaults.depthMm > 0, key + ": глубина должна быть положительной");
    if (defaults.shape === "rect") assert.ok(defaults.widthMm > 0, key + ": ширина должна быть положительной");
  }
});

test("радиатор и столешница выражают то, ради чего объекты заведены", () => {
  const radiator = workshopObjectDefaultsByName(strings.schemeObjectKinds.radiator);
  assert.ok(radiator.heightMm > 0 && radiator.heightAboveFloorMm > 0, "радиатор висит, а не лежит");
  const counter = workshopObjectDefaultsByName(strings.schemeObjectKinds.counter);
  assert.equal(counter.shape, "polyline", "кухонный фронт идёт полосой по стене");
  assert.equal(
    counter.heightAboveFloorMm + counter.heightMm,
    900,
    "верх столешницы на 900 — от этого числа отмеряют розетки над ней",
  );
});

test("незнакомому виду достаётся квадрат, а не пустота", () => {
  const own = workshopObjectDefaultsByName("Аквариум");
  assert.deepEqual(own, { ...WORKSHOP_OBJECT_FALLBACK });
  assert.equal(workshopObjectDefaultsByName(null).shape, "rect");
});

test("углы прямоугольного объекта поворачиваются вокруг середины", () => {
  const object = { shape: "rect", atMm: { x: 1000, y: 500 }, widthMm: 1200, depthMm: 100, turnDeg: 0 };
  const corners = schemeObjectCorners(object);
  assert.equal(corners.length, 4);
  assert.deepEqual(corners[0], { x: 400, y: 450 });
  assert.deepEqual(corners[2], { x: 1600, y: 550 });
  const turned = schemeObjectCorners({ ...object, turnDeg: 90 });
  // Поворот вокруг середины оставляет вещь там, где её поставили.
  const middle = turned.reduce((sum, point) => ({ x: sum.x + point.x / 4, y: sum.y + point.y / 4 }), { x: 0, y: 0 });
  assert.ok(Math.abs(middle.x - 1000) < 0.001 && Math.abs(middle.y - 500) < 0.001);
  assert.ok(Math.abs(turned[0].x - 1050) < 0.001 && Math.abs(turned[0].y + 100) < 0.001);
});

test("попадание в объект: внутрь прямоугольника и в полосу ломаной", () => {
  const rect = { shape: "rect", atMm: { x: 0, y: 0 }, widthMm: 1000, depthMm: 400, turnDeg: 0 };
  assert.equal(drawingHitObject(rect, { x: 100, y: 100 }, 0), true);
  assert.equal(drawingHitObject(rect, { x: 100, y: 400 }, 0), false);
  assert.equal(drawingHitObject(rect, { x: 100, y: 240 }, 50), true, "край ловится с припуском");
  const band = { shape: "polyline", pointsMm: [{ x: 0, y: 0 }, { x: 2000, y: 0 }], depthMm: 600 };
  assert.equal(drawingHitObject(band, { x: 1000, y: 250 }, 0), true);
  assert.equal(drawingHitObject(band, { x: 1000, y: 400 }, 0), false);
});

test("под курсором выигрывает проём, а не стена, в которой он стоит", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const added = addOpening(base.project, {
    wallId: wall.id,
    kind: "window",
    atMm: 1000,
    widthMm: 1500,
    heightMm: 1400,
    heightAboveFloorMm: 800,
  });
  const view = viewOf({ zoom: 1 });
  const onOpening = workshopPick(added.project, base.schemeId, { x: wall.aMm.x + 1700, y: wall.aMm.y }, view, null);
  assert.equal(onOpening.kind, "opening");
  assert.equal(onOpening.id, added.opening.id);
  const onWall = workshopPick(added.project, base.schemeId, { x: wall.aMm.x + 3000, y: wall.aMm.y }, view, null);
  assert.equal(onWall.kind, "wall");
});

test("у выделенной двери ручки створки старше всего остального", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const added = addOpening(base.project, {
    wallId: wall.id,
    kind: "door",
    atMm: 1000,
    widthMm: 900,
    heightMm: 2100,
    heightAboveFloorMm: 0,
    hinge: "start",
    swing: "left",
  });
  const leaf = drawingDoorLeaf(wall, added.opening);
  const view = viewOf({ zoom: 1 });
  const chosen = { kind: "opening", id: added.opening.id };
  assert.equal(workshopPick(added.project, base.schemeId, leaf.hinge, view, chosen).kind, "hinge");
  assert.equal(workshopPick(added.project, base.schemeId, leaf.tip, view, chosen).kind, "swing");
  // Без выделения ручек нет вовсе — кончик полотна висит в воздухе посреди
  // комнаты, и ловить там нечего.
  assert.equal(workshopPick(added.project, base.schemeId, leaf.tip, view, null), null);
});

test("состояние называет проёмы и объекты, когда они есть", () => {
  const base = drawnRoom();
  const wall = wallsOnScheme(base.project, base.schemeId)[0];
  const quiet = workshopStatus(base.project, base.schemeId, workshopPlacement(base.project, base.schemeId));
  assert.ok(!quiet.includes("проёмов"), "пустого счёта в строке нет: " + quiet);
  const added = addOpening(base.project, {
    wallId: wall.id,
    kind: "window",
    atMm: 1000,
    widthMm: 1500,
    heightMm: 1400,
    heightAboveFloorMm: 800,
  });
  const line = workshopStatus(added.project, base.schemeId, workshopPlacement(added.project, base.schemeId));
  assert.match(line, /проёмов 1/, line);
});

test("G68: объект с чертежом, но без проёмов, пустого списка не заводит", () => {
  const base = drawnRoom();
  assert.ok(!Object.prototype.hasOwnProperty.call(base.project, "openings"));
  assert.ok(!Object.prototype.hasOwnProperty.call(base.project, "schemeObjects"));
  assert.ok(!Object.prototype.hasOwnProperty.call(base.project, "schemeObjectKinds"));
});

test("подсказка под полем своя у каждого занятия — чужих слов не показывает", () => {
  const seen = new Set();
  for (const tool of ["walls", "openings", "objects", "edit"]) {
    const line = workshopHint(tool);
    assert.ok(line && line.length > 20, tool + ": подсказки нет");
    seen.add(line);
  }
  assert.equal(seen.size, 4, "у каждого занятия своя подсказка");
  assert.match(workshopHint("openings"), /стену/, "проёмы говорят про стену, а не про вершину цепочки");
  assert.match(workshopHint("walls"), /вершина стены/);
  // Незнакомое занятие не оставляет человека без слов.
  assert.equal(workshopHint("какое-то"), workshopHint("walls"));
});

// ——— чертёж открывается тем, что в нём есть что делать ————————————————
//
// Занятия «Масштаб» в чертеже больше нет (G227): калибровка живёт в «Схемах».
// Поэтому и подложка без масштаба открывается обычным занятием — рисовать по
// сетке можно и без неё.

test("чертёж открывается тем, что в нём есть что делать", () => {
  const noScale = addScheme(createProject(), { name: "без масштаба", imageId: "p", width: 1200, height: 800 });
  assert.equal(
    workshopModeOf(workshopInitialTool(noScale.project, noScale.scheme.id)),
    "add",
    "чертежа нет — добавление, а не исчезнувший «Масштаб»",
  );
  // Чертёж уже есть — **выделением** (таск 133): холст открывается в нём по
  // той же причине. Прежде окно открывалось прямо в рисовании стен, и ровно на
  // это заказчик и пожаловался: «рисую стены, а как мне выбрать текущую».
  const drawn = drawnRoom();
  assert.equal(workshopInitialTool(drawn.project, drawn.schemeId), "edit");
  assert.equal(workshopModeOf(workshopInitialTool(drawn.project, drawn.schemeId)), "select");
  // Чертежа ещё нет — добавлением: выделять нечего, и окно со словами «клик
  // выделяет» над пустым полем читалось бы сломанным.
  const ready = planProject();
  assert.equal(workshopModeOf(workshopInitialTool(ready.project, ready.schemeId)), "add");
  const blank = blankProject();
  assert.equal(workshopModeOf(workshopInitialTool(blank.project, blank.schemeId)), "add");
});

test("масштаб поля зажат с обеих сторон, и чужая мера зажимается тоже", () => {
  assert.equal(workshopClampZoom(1e6), WORKSHOP_ZOOM_MAX);
  // Потолок остаётся доводом: «Вписать» зовут и с чужой мерой.
  assert.equal(workshopClampZoom(1e6, 4), 4);
  // Снизу предел общий: километровый план в поле глубже не вписывается.
  assert.equal(workshopClampZoom(0, 4), WORKSHOP_ZOOM_MIN);
});

// ——— два уровня: режим и что добавляем (таск 133, G184 и G185) —————————
//
// Проверяется сам шов: снаружи окна уровня два, внутри поле одно, и перевод
// между ними обязан сходиться в обе стороны. Разойдись он — нашлась бы пара
// «режим добавления, а добавлять нечего», и кнопка горела бы не та.

test("режим и занятие — два взгляда на одно поле, и перевод сходится в обе стороны", () => {
  for (const adding of WORKSHOP_ADDING) {
    assert.equal(workshopModeOf(adding), "add", adding + " читается добавлением");
    assert.equal(workshopToolOf("add", adding), adding);
  }
  assert.equal(workshopModeOf("edit"), "select");
  assert.equal(workshopToolOf("select", "walls"), "edit");
  // Режимов осталось два (G227): «Масштаб» и «Развёртка» ушли как дубли того,
  // что уже есть в «Схемах» и в «Интерфейсе проекта».
  assert.deepEqual(WORKSHOP_MODES, ["select", "add"]);
  // Каждый режим из списка отзывается занятием, и занятие читается тем же
  // режимом: пустых клеток в этой таблице нет.
  for (const mode of WORKSHOP_MODES) {
    assert.equal(workshopModeOf(workshopToolOf(mode, "walls")), mode, mode + " не вернулся собой");
  }
  // Мусор вместо «что добавляем» не оставляет окно без занятия.
  assert.equal(workshopToolOf("add", "чепуха"), "walls");
  assert.equal(workshopToolOf("add", undefined), "walls");
});

// ——— Esc: лесенка отмены, та же, что на плане (таск 176, G260) ————————
//
// Слова заказчика: «По Esc должно отменяться добавление объекта, как и метки».
// Ступеней три, и важен их порядок: черновик старше выделения, выделение
// старше режима. Проверяется он здесь потому, что живой прогон показывает
// только верхнюю ступень — ту, которая сработала.

test("Esc снимает по одной ступени: сперва черновик, потом выделение, потом добавление", () => {
  const selected = { kind: "object", id: "вещь" };
  const draft = { points: [{ x: 0, y: 0 }] };
  assert.equal(workshopEscStep({ draft, selected, mode: "add" }), "draft");
  assert.equal(workshopEscStep({ draft, selected: null, mode: "select" }), "draft");
  assert.equal(workshopEscStep({ draft: null, selected, mode: "add" }), "selection");
  // Ради этой строки таск и заведён: добавление кончается по Esc, как на плане.
  assert.equal(workshopEscStep({ draft: null, selected: null, mode: "add" }), "mode");
  // В правке без выделения Esc не значит ничего — и событие остаётся чужим.
  assert.equal(workshopEscStep({ draft: null, selected: null, mode: "select" }), null);
  assert.equal(workshopEscStep(), null);
});

test("лесенка Esc в чертеже кончается тем же, чем на плане, — режимом", () => {
  // Холст: `canvasKeyDown` последним шагом возвращает режим в «select».
  // Чертёж обязан кончаться тем же, иначе одна клавиша на двух поверхностях
  // делала бы разное.
  for (const adding of WORKSHOP_ADDING) {
    assert.equal(workshopEscStep({ mode: workshopModeOf(adding) }), "mode", adding + ": добавление не кончается");
  }
  assert.equal(workshopEscStep({ mode: workshopModeOf("edit") }), null);
});

test("у каждого занятия своя подсказка, и чужих слов в ней нет", () => {
  const seen = new Set();
  for (const tool of ["edit", "walls", "openings", "objects"]) {
    const line = workshopHint(tool);
    assert.ok(line && line.length > 20, tool + ": подсказки нет");
    seen.add(line);
  }
  assert.equal(seen.size, 4, "подсказки занятий не повторяются");
});

// ——— объекты рисуются контуром и правятся вершинами (таск 137) ——————————
//
// Требования G193–G195. Слова заказчика: «при добавлении объектов типа
// „Прямоугольник“ позволь не просто выставлять размеры, а просто рисовать его,
// как сейчас метки — линии, только что бы обязательно надо было завершить
// контур. А так же позволь редактировать их таская за края… в процессе
// рисования над текущей линией указывай ей длину».
//
// Проверяется здесь то, чего живой прогон не поймает:
//
//   1. **Приведение контура к прямоугольнику.** Контур даёт многоугольник, а
//      форма модели — `rect` (середина, ширина, глубина, поворот). Правило
//      одно и названо: габарит в осях **первой нарисованной стороны**. Для
//      настоящего прямоугольника оно точное — туда и обратно без потерь.
//   2. **Правка за угол держит противоположный угол на месте.** Иначе вещь
//      уезжала бы из-под руки, и заметить это можно было бы только глазами.
//   3. **Одна дверь для предпросмотра и для записи** (`workshopObjectPatch`):
//      разойдись они — призрак обещал бы одно, а в объект уходило бы другое.
//   4. **G68:** объект, поставленный кликом, остаётся прежним — правка угла не
//      трогает ни вид, ни высоты, ни форму.

function withObject(base, fields) {
  const ready = ensureSchemeObjectKinds(base.project);
  const kindId = schemeObjectKindsInOrder(ready.project)[0].id;
  const added = addSchemeObject(ready.project, {
    schemeId: base.schemeId,
    kindId,
    heightMm: 500,
    heightAboveFloorMm: 150,
    ...fields,
  });
  return { project: added.project, schemeId: base.schemeId, object: added.schemeObject, kindId };
}

const boxOf = (points) => ({
  minX: Math.min(...points.map((point) => point.x)),
  minY: Math.min(...points.map((point) => point.y)),
  maxX: Math.max(...points.map((point) => point.x)),
  maxY: Math.max(...points.map((point) => point.y)),
});

test("замкнутый контур становится прямоугольником: габарит в осях первой стороны", () => {
  const rect = workshopRectFromContour([
    { x: 1000, y: 1000 },
    { x: 3400, y: 1000 },
    { x: 3400, y: 1600 },
    { x: 1000, y: 1600 },
  ]);
  assert.deepEqual(rect, { atMm: { x: 2200, y: 1300 }, widthMm: 2400, depthMm: 600, turnDeg: 0 });
});

test("контур прямоугольника возвращает тот же прямоугольник — и под углом тоже", () => {
  const source = { shape: "rect", atMm: { x: 5000, y: 4000 }, widthMm: 2400, depthMm: 600, turnDeg: 15 };
  const rect = workshopRectFromContour(schemeObjectCorners(source));
  assert.equal(rect.turnDeg, 15, "поворот взят у первой нарисованной стороны");
  // Углы модель округляет до целых миллиметров, поэтому обратный ход сходится
  // с точностью до миллиметра, а не до нуля.
  assert.ok(Math.abs(rect.widthMm - 2400) <= 1, "ширина: " + rect.widthMm);
  assert.ok(Math.abs(rect.depthMm - 600) <= 1, "глубина: " + rect.depthMm);
  assert.ok(Math.abs(rect.atMm.x - 5000) <= 1 && Math.abs(rect.atMm.y - 4000) <= 1);
});

test("первая сторона решает, что ширина: обвёл с короткой — она и ширина", () => {
  const along = workshopRectFromContour([
    { x: 1000, y: 1000 },
    { x: 1000, y: 1600 },
    { x: 3400, y: 1600 },
    { x: 3400, y: 1000 },
  ]);
  assert.equal(along.turnDeg, 90);
  assert.equal(along.widthMm, 600, "первой нарисована короткая сторона");
  assert.equal(along.depthMm, 2400);
  // На плане это тот же прямоугольник: середина и габарит совпадают с тем,
  // что вышло из обхода с длинной стороны.
  assert.deepEqual(along.atMm, { x: 2200, y: 1300 });
  assert.deepEqual(boxOf(schemeObjectCorners({ shape: "rect", ...along })), {
    minX: 1000,
    minY: 1000,
    maxX: 3400,
    maxY: 1600,
  });
});

test("замыкающая вершина ничего не меняет: контур замкнут и так", () => {
  const points = [
    { x: 0, y: 0 },
    { x: 2000, y: 0 },
    { x: 2000, y: 1000 },
    { x: 0, y: 1000 },
  ];
  assert.deepEqual(workshopRectFromContour([...points, { x: 0, y: 0 }]), workshopRectFromContour(points));
});

test("незамкнутым контуром объект не становится: двух вершин и прямой линии мало", () => {
  assert.equal(WORKSHOP_CONTOUR_MIN, 3);
  assert.equal(workshopRectFromContour([{ x: 0, y: 0 }, { x: 1000, y: 0 }]), null);
  assert.equal(workshopRectFromContour([]), null);
  // Три вершины на одной линии площади не дают — и прямоугольника тоже.
  assert.equal(
    workshopRectFromContour([{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 2000, y: 0 }]),
    null,
    "контур без площади",
  );
  // Два клика в одну точку — один клик, как у цепочки стен.
  assert.equal(
    workshopRectFromContour([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 0 }]),
    null,
  );
});

test("кривой контур приводится габаритом — и накрывает всё, что обвели", () => {
  // Буква «Г»: человек обвёл кухонный фронт с заворотом. Прямоугольником это
  // не является, и приведение названо вслух — габарит в осях первой стороны.
  const points = [
    { x: 0, y: 0 },
    { x: 3000, y: 0 },
    { x: 3000, y: 600 },
    { x: 600, y: 600 },
    { x: 600, y: 2000 },
    { x: 0, y: 2000 },
  ];
  const rect = workshopRectFromContour(points);
  assert.equal(rect.turnDeg, 0);
  assert.equal(rect.widthMm, 3000);
  assert.equal(rect.depthMm, 2000);
  const box = boxOf(schemeObjectCorners({ shape: "rect", ...rect }));
  for (const point of points) {
    assert.ok(
      point.x >= box.minX && point.x <= box.maxX && point.y >= box.minY && point.y <= box.maxY,
      "вершина контура осталась снаружи габарита",
    );
  }
});

test("правка за угол держит противоположный угол на месте", () => {
  const object = { shape: "rect", atMm: { x: 2000, y: 1000 }, widthMm: 1000, depthMm: 400, turnDeg: 0 };
  const corners = schemeObjectCorners(object);
  assert.deepEqual(corners[0], { x: 1500, y: 800 });
  const patch = workshopRectCornerPatch(object, 0, { x: 1000, y: 500 });
  assert.deepEqual(patch, { atMm: { x: 1750, y: 850 }, widthMm: 1500, depthMm: 700 });
  const after = schemeObjectCorners({ ...object, ...patch });
  assert.deepEqual(after[2], corners[2], "угол напротив не сдвинулся ни на миллиметр");
  assert.deepEqual(after[0], { x: 1000, y: 500 }, "взятый угол встал под руку");
});

test("повёрнутый прямоугольник правится за угол по своим осям", () => {
  const object = { shape: "rect", atMm: { x: 4000, y: 3000 }, widthMm: 2000, depthMm: 800, turnDeg: 90 };
  const corners = schemeObjectCorners(object);
  const patch = workshopRectCornerPatch(object, 1, { x: corners[1].x + 300, y: corners[1].y + 500 });
  const after = schemeObjectCorners({ ...object, ...patch });
  assert.deepEqual(after[3], corners[3], "угол напротив держится");
  // Поворот правка угла не трогает: вещь растянули, а не повернули.
  assert.equal(patch.turnDeg, undefined);
});

test("угол, сведённый в точку, оставляет миллиметр, а не нуль", () => {
  const object = { shape: "rect", atMm: { x: 1000, y: 1000 }, widthMm: 600, depthMm: 600, turnDeg: 0 };
  const corners = schemeObjectCorners(object);
  const patch = workshopRectCornerPatch(object, 0, corners[2]);
  assert.equal(patch.widthMm, 1);
  assert.equal(patch.depthMm, 1);
  // Модель прямоугольник нулевого размера не принимает — значит и окно не
  // должно его предлагать.
  assert.doesNotThrow(() => schemeObjectCorners({ ...object, ...patch }));
});

test("ломаная объекта правится теми же четырьмя движениями, что ломаная метки", () => {
  const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }];
  assert.deepEqual(workshopPointsMove(points, 1, { x: 1200, y: 100 }), [
    { x: 0, y: 0 },
    { x: 1200, y: 100 },
    { x: 1000, y: 800 },
  ]);
  // Вершина от ручки на середине встаёт **за** своим отрезком, как на холсте.
  assert.deepEqual(workshopPointsInsert(points, 0, { x: 500, y: -200 }), [
    { x: 0, y: 0 },
    { x: 500, y: -200 },
    { x: 1000, y: 0 },
    { x: 1000, y: 800 },
  ]);
  assert.deepEqual(workshopPointsExtend(points, "start", { x: -500, y: 0 })[0], { x: -500, y: 0 });
  assert.deepEqual(workshopPointsExtend(points, "end", { x: 1000, y: 1500 })[3], { x: 1000, y: 1500 });
  assert.deepEqual(workshopPointsRemove(points, 1), [{ x: 0, y: 0 }, { x: 1000, y: 800 }]);
  // Исходный список не меняется ни одним из движений: правит объект только
  // модель, а здесь считают новый список.
  assert.deepEqual(points, [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }]);
  // Мимо списка — ничего: промах по индексу не роняет и не выдумывает вершину.
  assert.equal(workshopPointsMove(points, 7, { x: 0, y: 0 }), null);
  assert.equal(workshopPointsInsert(points, -1, { x: 0, y: 0 }), null);
  assert.equal(workshopPointsExtend(points, "середина", { x: 0, y: 0 }), null);
});

test("из полосы в две вершины вершину не убрать — и отказывает это модель", () => {
  const base = planProject();
  const made = withObject(base, {
    shape: "polyline",
    pointsMm: [{ x: 0, y: 0 }, { x: 2000, y: 0 }],
    depthMm: 600,
  });
  const short = workshopPointsRemove(made.object.pointsMm, 0);
  assert.deepEqual(short, [{ x: 2000, y: 0 }], "список считается, а запрет живёт в модели");
  assert.throws(
    () => updateSchemeObject(made.project, made.object.id, { pointsMm: short }),
    (error) => error.message === strings.errors.schemeObjectShortLine,
  );
});

test("ручки объекта взяты у холста: вершины, середины отрезков и концы полосы", () => {
  const view = viewOf({ zoom: 1 });
  const band = {
    shape: "polyline",
    pointsMm: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }],
    depthMm: 600,
  };
  const handles = workshopObjectHandles(band, view);
  const kinds = handles.map((handle) => handle.kind);
  assert.equal(kinds.filter((kind) => kind === "vertex").length, 3);
  assert.equal(kinds.filter((kind) => kind === "insert").length, 2, "по ручке на каждый отрезок");
  assert.equal(kinds.filter((kind) => kind === "extend").length, 2, "полоса не замкнута — у неё два конца");
  // Вершина в списке раньше середины и конца: спор за клик решается порядком,
  // ровно как у холста (`render.pathEditHandles`).
  assert.equal(handles[0].kind, "vertex");
  // У прямоугольника ручек пять: четыре угла и поворот (таск 164). Середин и
  // концов ему не полагается — он не путь: вставлять в прямоугольник пятый
  // угол и продолжать его некуда.
  const rect = workshopObjectHandles(
    { shape: "rect", atMm: { x: 2000, y: 1000 }, widthMm: 1000, depthMm: 400, turnDeg: 0 },
    view,
  );
  assert.equal(rect.length, 5);
  assert.deepEqual([...new Set(rect.map((handle) => handle.kind))], ["vertex", "turn"]);
  // Ручка поворота идёт последней: спор за клик решается порядком, и угол
  // габарита старше поворота — он стоит на самой вещи.
  assert.equal(rect[4].kind, "turn");
});

test("ручка выделенного объекта старше его тела — ею и правят", () => {
  const base = drawnRoom();
  const made = withObject(
    { project: base.project, schemeId: base.schemeId },
    { shape: "rect", atMm: { x: 2000, y: 1500 }, widthMm: 1000, depthMm: 600, turnDeg: 0 },
  );
  const view = viewOf({ zoom: 1 });
  const chosen = { kind: "object", id: made.object.id };
  const corner = schemeObjectCorners(made.object)[0];
  const onHandle = workshopPick(made.project, made.schemeId, corner, view, chosen);
  assert.equal(onHandle.kind, "objectHandle");
  assert.equal(onHandle.id, made.object.id);
  assert.equal(onHandle.handle.kind, "vertex");
  assert.equal(onHandle.handle.index, 0);
  // Тело объекта берётся как прежде — целиком (G68: прежняя рука цела).
  const onBody = workshopPick(made.project, made.schemeId, { x: 2000, y: 1500 }, view, chosen);
  assert.equal(onBody.kind, "object");
  // Без выделения ручек нет: угол объекта — такое же пустое место, как и был.
  assert.equal(workshopPick(made.project, made.schemeId, corner, view, null).kind, "object");
});

test("предпросмотр и запись — одна дверь: патч считается один раз", () => {
  const base = planProject();
  const made = withObject(base, {
    shape: "polyline",
    pointsMm: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }],
    depthMm: 600,
  });
  const view = viewOf({ zoom: 1 });
  const handles = workshopObjectHandles(made.object, view);
  const vertex = handles.find((handle) => handle.kind === "vertex" && handle.index === 1);
  const insert = handles.find((handle) => handle.kind === "insert" && handle.index === 0);
  const extend = handles.find((handle) => handle.kind === "extend" && handle.end === "start");
  const moved = workshopObjectPatch(made.object, vertex, { x: 1200, y: 100 });
  assert.deepEqual(moved.pointsMm[1], { x: 1200, y: 100 });
  assert.equal(workshopObjectPatch(made.object, insert, { x: 500, y: -300 }).pointsMm.length, 4);
  assert.deepEqual(workshopObjectPatch(made.object, extend, { x: -400, y: 0 }).pointsMm[0], { x: -400, y: 0 });
  // Патч ложится в модель как есть — иначе предпросмотр обещал бы одно, а в
  // объект уходило бы другое.
  const after = updateSchemeObject(made.project, made.object.id, moved).schemeObject;
  assert.deepEqual(after.pointsMm, moved.pointsMm);
  assert.equal(after.shape, "polyline");
  // Прямоугольник той же дверью правится за угол, а середины и концы ему не
  // полагаются — у него их нет.
  const rect = { shape: "rect", atMm: { x: 0, y: 0 }, widthMm: 1000, depthMm: 400, turnDeg: 0 };
  assert.deepEqual(
    workshopObjectPatch(rect, { kind: "vertex", index: 2 }, { x: 800, y: 300 }),
    workshopRectCornerPatch(rect, 2, { x: 800, y: 300 }),
  );
  assert.equal(workshopObjectPatch(rect, { kind: "insert", index: 0 }, { x: 0, y: 0 }), null);
});

test("опора магнита у правимой вершины — соседняя, и сама с собой она не равняется", () => {
  const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }];
  // Правило взято у холста (`canvasPathSnap`): опора идёт последней, правимая
  // вершина в источники не попадает.
  assert.deepEqual(workshopPathSources(points, 0, 1), [{ x: 1000, y: 800 }, { x: 0, y: 0 }]);
  assert.deepEqual(workshopPathSources(points, 1, 2), [{ x: 0, y: 0 }, { x: 1000, y: 0 }]);
  // У новой вершины опора — та, от которой она растёт, и пропускать нечего.
  assert.deepEqual(workshopPathSources(points, 2, -1), [
    { x: 0, y: 0 },
    { x: 1000, y: 0 },
    { x: 1000, y: 800 },
  ]);
});

test("длина стоит над отрезком, а не под ним и не в стороне", () => {
  const gap = 12;
  const flat = workshopLengthAt({ x: 100, y: 200 }, { x: 300, y: 200 }, gap);
  assert.equal(flat.x, 200, "середина отрезка");
  assert.equal(flat.y, 200 - gap, "над отрезком");
  // Отрезок, нарисованный в обратную сторону, подпись не переворачивает.
  assert.deepEqual(workshopLengthAt({ x: 300, y: 200 }, { x: 100, y: 200 }, gap), flat);
  const steep = workshopLengthAt({ x: 100, y: 100 }, { x: 100, y: 500 }, gap);
  assert.equal(steep.y, 300);
  assert.equal(Math.abs(steep.x - 100), gap, "у вертикали подпись уходит в сторону");
  // Нулевой отрезок подписи не получает — её некуда повернуть.
  assert.equal(workshopLengthAt({ x: 10, y: 10 }, { x: 10, y: 10 }, gap), null);
});

test("три способа поставить объект, и у каждого своя форма в модели", () => {
  assert.deepEqual(WORKSHOP_OBJECT_WAYS, ["rect", "contour", "polyline"]);
  assert.equal(workshopShapeOfWay("rect"), "rect");
  assert.equal(workshopShapeOfWay("contour"), "rect", "контур даёт прямоугольник");
  assert.equal(workshopShapeOfWay("polyline"), "polyline");
  // Форм в модели по-прежнему две, и каждая достижима.
  for (const shape of SCHEME_OBJECT_SHAPES) {
    assert.ok(
      WORKSHOP_OBJECT_WAYS.some((way) => workshopShapeOfWay(way) === shape),
      shape + ": формы не поставить ни одним способом",
    );
    assert.equal(workshopShapeOfWay(workshopWayOfShape(shape)), shape);
  }
  // Поставленный объект не помнит, каким способом его нарисовали, — и врать об
  // этом нельзя: у прямоугольника способ читается прямоугольником.
  assert.equal(workshopWayOfShape("rect"), "rect");
  assert.equal(workshopWayOfShape("polyline"), "polyline");
});

test("G68: объект, поставленный кликом, правка угла не меняет ни в чём остальном", () => {
  const base = planProject();
  const made = withObject(base, {
    shape: "rect",
    atMm: { x: 1000, y: 500 },
    widthMm: 1200,
    depthMm: 100,
    turnDeg: 30,
  });
  const patch = workshopRectCornerPatch(made.object, 0, { x: 300, y: 300 });
  const after = updateSchemeObject(made.project, made.object.id, patch).schemeObject;
  assert.equal(after.shape, "rect");
  assert.equal(after.kindId, made.kindId);
  assert.equal(after.turnDeg, 30, "поворот прежний");
  assert.equal(after.heightMm, 500);
  assert.equal(after.heightAboveFloorMm, 150);
  // И числами он правится как прежде: правка угла прежней правки не отменяет.
  const typed = updateSchemeObject(made.project, made.object.id, {
    widthMm: 1300,
    depthMm: 120,
    turnDeg: 45,
  }).schemeObject;
  assert.equal(typed.widthMm, 1300);
  assert.equal(typed.depthMm, 120);
  assert.equal(typed.turnDeg, 45);
  assert.deepEqual(findSchemeObject(made.project, made.object.id).atMm, { x: 1000, y: 500 });
});

test("у каждого способа своя подсказка: про замыкание контура читает тот, кто его обводит", () => {
  const click = workshopHint("objects", "rect");
  const contour = workshopHint("objects", "contour");
  const band = workshopHint("objects", "polyline");
  assert.equal(new Set([click, contour, band]).size, 3, "подсказки способов повторяются");
  assert.match(contour, /амкн/, "про обязательное замыкание не сказано");
  assert.ok(!/амкн/.test(click), "клик зовёт замыкать контур: " + click);
  // Длина при рисовании названа там, где рисуют (G195).
  assert.match(contour, /[Дд]лина/);
  assert.match(band, /[Дд]лина/);
  // Способ не назван — подсказка та же, что у клика: умолчание способа — он.
  assert.equal(workshopHint("objects"), click);
  // Правка называет и ручки полосы, и углы объекта (G194).
  const edit = workshopHint("edit");
  assert.match(edit, /угл/);
  assert.match(edit, /середине отрезка/);
});

test("контур замыкают тем же двойным кликом, что ломаную метки, и сказано об этом так же", () => {
  // Таск 167, G247: жест один на две поверхности, и слова о нём обязаны идти за
  // жестом. Прежде чертёж звал замыкать **одиночным** кликом — и это было
  // единственное место сборки, где одиночный клик по вершине что-то заканчивал.
  const contour = workshopHint("objects", "contour");
  assert.match(contour, /[Дд]войной клик по первой вершине/, "подсказка не зовёт замыкать двойным кликом");
  assert.ok(
    !/(^|[^й] )кликом по первой вершине/.test(contour),
    "подсказка снова зовёт замыкать одиночным кликом: " + contour,
  );
  // Отказ по двойному клику в последнюю вершину говорит, что делать, — и теми
  // же словами, что подсказка: других дверей к замыканию нет.
  assert.match(strings.workshop.contourOpen, /[Дд]войным кликом по первой вершине/);
  assert.match(strings.workshop.contourOpen, /Enter/);
  // И то же в заметке способа, которую читают в колонке до первого клика.
  assert.match(strings.workshop.wayNote_contour, /[Дд]войной клик по первой вершине/);
  // На плане про тот же жест сказано теми же словами — сверка держит их вместе.
  assert.match(strings.canvas.hintLine, /по первой — замыкает/);
});

test("опора угла у прямоугольника — соседний угол по кольцу, а у полосы — предыдущая вершина", () => {
  const corners = schemeObjectCorners({
    shape: "rect",
    atMm: { x: 0, y: 0 },
    widthMm: 1000,
    depthMm: 400,
    turnDeg: 0,
  });
  // У прямоугольника углы — кольцо: у первого опора последний, а не второй.
  assert.deepEqual(workshopPathAnchor(corners, { kind: "vertex", index: 0, ring: true }), {
    anchorIndex: 3,
    skipIndex: 0,
  });
  assert.deepEqual(workshopPathAnchor(corners, { kind: "vertex", index: 2, ring: true }), {
    anchorIndex: 1,
    skipIndex: 2,
  });
  // У полосы концов два, и у первой вершины опорой служит вторая.
  const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }];
  assert.deepEqual(workshopPathAnchor(points, { kind: "vertex", index: 0 }), { anchorIndex: 1, skipIndex: 0 });
  // Новая вершина растёт от своей ручки, и пропускать нечего.
  assert.deepEqual(workshopPathAnchor(points, { kind: "insert", index: 1 }), { anchorIndex: 1, skipIndex: -1 });
  assert.deepEqual(workshopPathAnchor(points, { kind: "extend", index: 2, end: "end" }), {
    anchorIndex: 2,
    skipIndex: -1,
  });
});

test("жест выделяет вещь, а не ручку: иначе колонка свойств остаётся без предмета", () => {
  // Найдено живым прогоном: первая же правка угла выделяла «ручку», и в
  // колонке пропадали и вид, и размеры — править стало нечем.
  assert.deepEqual(workshopSelectionOf({ kind: "objectHandle", id: "o1", handle: { kind: "vertex", index: 0 } }), {
    kind: "object",
    id: "o1",
  });
  assert.deepEqual(workshopSelectionOf({ kind: "vertex", id: "w1", wallId: "w1" }), { kind: "wall", id: "w1" });
  assert.deepEqual(workshopSelectionOf({ kind: "object", id: "o2" }), { kind: "object", id: "o2" });
  assert.deepEqual(workshopSelectionOf({ kind: "opening", id: "p1" }), { kind: "opening", id: "p1" });
  assert.equal(workshopSelectionOf(null), null);
  // Чем выделение бывает — список один на всех, и всё, что из жеста выходит,
  // в нём есть: колонка свойств и проверка «живо ли выделенное» смотрят туда же.
  for (const pick of [
    { kind: "objectHandle", id: "o1" },
    { kind: "vertex", id: "w1", wallId: "w1" },
    { kind: "wall", id: "w1" },
    { kind: "opening", id: "p1" },
    { kind: "object", id: "o2" },
  ]) {
    const selection = workshopSelectionOf(pick);
    assert.ok(WORKSHOP_SUBJECTS.includes(selection.kind), pick.kind + " выделяет не предмет: " + selection.kind);
  }
});

// ——— вещь поворачивается (таск 164, G243) ————————————————————————————————
//
// Слова заказчика: «унитаз и другие объекты надо вращать и сразу задавать им их
// размеры при выборе». Поворот в модели был с таска 126, а в окне к нему вели
// только цифры в поле. Проверяется здесь то, чего живой прогон не поймает:
//
//   1. **Перёд на чертеже и фасад в объёме — одна ось.** Объём берёт перёд из
//      `turnDeg` (таск 155), ручка поворота стоит перед вещью, и клюв призрака
//      смотрит туда же. Разойдись эти описания — ручка показывала бы одну
//      сторону, а фасад шкафа в объёме смотрел бы в другую, и увидеть это
//      можно было бы только глазами, да и то не сразу.
//   2. **Шаг и свободный ввод не спорят.** Рука притягивает кратно 15° — тем
//      же шагом, которым магнит держит углы стен, — Alt оставляет градус, а
//      поле и кнопки считают один оборот без накопления («350 + 90 = 80»).
//   3. **Призрак и постановка — одна дверь** (`workshopObjectRectAt`): что
//      показано под рукой, то и записано в объект, вместе с углом.
//   4. **Размеры не путаются местами.** Ширина остаётся шириной самой вещи, а
//      не её тенью на плане: у повёрнутой на 90° вещи габарит в данных тот же,
//      а на листе он транспонирован.
//   5. **G68.** Новый код ничего не трогает в чужом чертеже: ручки, доворот и
//      призрак — чистые вычисления, объект после них байт в байт тот же.

const turned = (patch) => ({
  shape: "rect",
  atMm: { x: 2000, y: 1500 },
  widthMm: 1200,
  depthMm: 400,
  turnDeg: 0,
  ...patch,
});

// Середина переда вещи: там начинается поводок ручки поворота.
function frontMidMm(object) {
  const corners = schemeObjectCorners(object);
  return { x: (corners[2].x + corners[3].x) / 2, y: (corners[2].y + corners[3].y) / 2 };
}

test("перёд вещи на чертеже — та же ось, которой объём разворачивает фасад", () => {
  // Нулевой поворот: перёд вниз по листу — туда, куда смотрит вещь, стоящая у
  // верхней стены комнаты.
  const zero = workshopFrontAxis(0);
  assert.ok(Math.abs(zero.x) < 1e-9 && Math.abs(zero.y - 1) < 1e-9, "перёд при нуле не вниз по листу");
  for (const turnDeg of [0, 15, 90, 180, 270, 345]) {
    const front = workshopFrontAxis(turnDeg);
    const frame = volumeObjectFrame(createProject(), null, turned({ turnDeg, heightMm: 500 }), 2700);
    // `frame.f` — ось глубины модели, и перёд лежит на доле −0,5: он равен
    // минус `f`. Это и есть шов между окном и объёмом.
    assert.ok(Math.abs(front.x + frame.f.x) < 1e-9, "перёд по x разошёлся на " + turnDeg + "°");
    assert.ok(Math.abs(front.y + frame.f.y) < 1e-9, "перёд по y разошёлся на " + turnDeg + "°");
  }
});

test("ручка поворота стоит перед вещью и едет за ней", () => {
  const view = viewOf({ zoom: 1 });
  const handle = workshopTurnHandle(turned({}), view);
  assert.equal(handle.kind, "turn");
  // Поводок начинается на середине переда: у вещи 1200 × 400 с нулевым
  // поворотом это точка (2000, 1700).
  assert.equal(Math.round(handle.from.x), 400 + 2000);
  assert.equal(Math.round(handle.from.y), 300 + 1700);
  // Сама ручка — дальше по переду, то есть ниже по листу.
  assert.ok(handle.y > handle.from.y, "ручка не перед вещью");
  assert.equal(Math.round(handle.x), Math.round(handle.from.x), "ручка ушла в сторону");
  // Повернули на 90° — ручка ушла влево: перёд при 90° смотрит в минус x.
  const left = workshopTurnHandle(turned({ turnDeg: 90 }), view);
  assert.ok(left.x < left.from.x, "ручка не поехала за поворотом");
  // У полосы поворота нет — и ручки нет.
  const band = { shape: "polyline", pointsMm: [{ x: 0, y: 0 }, { x: 1000, y: 0 }], depthMm: 600 };
  assert.equal(workshopTurnHandle(band, view), null);
});

test("рука поворачивает кратно 15°, Alt — на градус", () => {
  const object = turned({});
  // Рука ровно под вещью: перёд вниз, угол нулевой.
  assert.equal(workshopTurnToward(object, { x: 2000, y: 4000 }), 0);
  // Рука слева — перёд влево, это 90°.
  assert.equal(workshopTurnToward(object, { x: -1000, y: 1500 }), 90);
  assert.equal(workshopTurnToward(object, { x: 2000, y: -1000 }), 180);
  assert.equal(workshopTurnToward(object, { x: 5000, y: 1500 }), 270);
  // Между шагами угол сворачивается к ближайшим 15° — тем же шагом, которым
  // магнит холста держит углы стен.
  const near = workshopTurnToward(object, { x: 1900, y: 2500 });
  assert.equal(near % WORKSHOP_TURN_SNAP_DEG, 0, "шаг руки не кратен 15°: " + near);
  // Alt снимает шаг: остаётся целый градус.
  const free = workshopTurnToward(object, { x: 1900, y: 2500 }, { free: true });
  assert.equal(free, 6, "свободный угол посчитан не по направлению: " + free);
  // Рука в самой середине направления не задаёт — и выдумывать его нельзя.
  assert.equal(workshopTurnToward(object, { x: 2000, y: 1500 }), null);
  // Полоса не поворачивается вовсе.
  assert.equal(workshopTurnToward({ shape: "polyline", pointsMm: [] }, { x: 0, y: 0 }), null);
});

test("ручка поворота — та же дверь, что запись: патч один и в объект ложится как есть", () => {
  const base = drawnRoom();
  const made = withObject(base, turned({}));
  const view = viewOf({ zoom: 1 });
  const handle = workshopObjectHandles(made.object, view).find((item) => item.kind === "turn");
  // Сам габарит ручкой не становится: середина переда — это тело вещи.
  const picked = workshopPick(made.project, made.schemeId, frontMidMm(made.object), view, {
    kind: "object",
    id: made.object.id,
  });
  assert.equal(picked.kind, "object");
  const patch = workshopObjectPatch(made.object, handle, { x: -1000, y: 1500 });
  assert.deepEqual(patch, { turnDeg: 90 });
  const after = updateSchemeObject(made.project, made.object.id, patch).schemeObject;
  assert.equal(after.turnDeg, 90);
  // Габарит правкой угла не тронут: повернули, а не растянули.
  assert.equal(after.widthMm, made.object.widthMm);
  assert.equal(after.depthMm, made.object.depthMm);
  assert.equal(after.heightMm, made.object.heightMm, "высота не тронута");
  // Alt доходит до патча тем же доводом, которым рисуется призрак.
  assert.deepEqual(workshopObjectPatch(made.object, handle, { x: 1900, y: 2500 }, { free: true }), { turnDeg: 6 });
  // Ручки разбивки у прямоугольника нет, и поворот её не подменяет.
  assert.equal(workshopObjectPatch(made.object, { kind: "insert", index: 0 }, { x: 0, y: 0 }), null);
});

test("кнопка и клавиша считают один оборот, а не накапливают витки", () => {
  assert.equal(WORKSHOP_TURN_STEP_DEG, 90);
  assert.equal(workshopTurnBy(350, WORKSHOP_TURN_STEP_DEG), 80);
  assert.equal(workshopTurnBy(0, -WORKSHOP_TURN_STEP_DEG), 270);
  assert.equal(workshopTurnBy(270, WORKSHOP_TURN_STEP_DEG), 0);
  // Правило приведения — модельное: целый градус одного оборота.
  assert.equal(workshopTurnDeg(-10), 350);
  assert.equal(workshopTurnDeg(390), 30);
  assert.equal(workshopTurnDeg("42"), 42);
  assert.equal(workshopTurnDeg(""), 0);
  assert.equal(workshopTurnDeg(undefined), 0);
  assert.equal(workshopTurnDeg(44.6), 45);
});

test("призрак под рукой и поставленная вещь — один и тот же прямоугольник", () => {
  const sizes = { shape: "rect", widthMm: 650, depthMm: 400, turnDeg: 90, heightMm: 800 };
  const ghost = workshopObjectRectAt(sizes, { x: 1200, y: 800 });
  assert.deepEqual(ghost, { shape: "rect", atMm: { x: 1200, y: 800 }, widthMm: 650, depthMm: 400, turnDeg: 90 });
  // В объект уходит он же — модель ничего не переписывает по дороге.
  const base = drawnRoom();
  const ready = ensureSchemeObjectKinds(base.project);
  const kindId = schemeObjectKindsInOrder(ready.project)[0].id;
  const added = addSchemeObject(ready.project, { schemeId: base.schemeId, kindId, ...ghost, heightMm: 800 });
  for (const key of ["widthMm", "depthMm", "turnDeg"]) {
    assert.equal(added.schemeObject[key], ghost[key], "призрак обещал одно, а встало другое: " + key);
  }
  assert.deepEqual(added.schemeObject.atMm, ghost.atMm);
  // Угол без числа — ноль, а не `undefined`: поле пустым не бывает.
  assert.equal(workshopObjectRectAt({ widthMm: 100, depthMm: 100 }, { x: 0, y: 0 }).turnDeg, 0);
  assert.equal(workshopObjectRectAt(null, { x: 0, y: 0 }), null);
});

test("поворот не путает размеры местами: ширина остаётся шириной вещи", () => {
  const base = drawnRoom();
  const made = withObject(base, turned({}));
  const flat = boxOf(schemeObjectCorners(made.object));
  const after = updateSchemeObject(made.project, made.object.id, { turnDeg: 90 }).schemeObject;
  // В данных габарит тот же — вещь повернули, а не переобмерили.
  assert.equal(after.widthMm, 1200);
  assert.equal(after.depthMm, 400);
  // На листе он транспонирован: ширина легла по `y`, глубина по `x`.
  const box = boxOf(schemeObjectCorners(after));
  assert.equal(box.maxX - box.minX, flat.maxY - flat.minY);
  assert.equal(box.maxY - box.minY, flat.maxX - flat.minX);
  // Правка за угол повёрнутой вещи по-прежнему считается в её собственных осях
  // (таск 137): поворот этого не изменил.
  const patch = workshopRectCornerPatch(after, 0, schemeObjectCorners(after)[0]);
  assert.equal(patch.widthMm, 1200);
  assert.equal(patch.depthMm, 400);
});

test("спинкой к стене: ширина вдоль стены, перёд в комнату", () => {
  const base = drawnRoom();
  const walls = wallsOnScheme(base.project, base.schemeId);
  // Комната ROOM: верхняя стена по `y = 0`, левая по `x = 0`.
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 2000, y: 300 } })), 0, "у верхней стены перёд вниз");
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 2000, y: 2700 } })), 180, "у нижней стены перёд вверх");
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 300, y: 1500 } })), 270, "у левой стены перёд вправо");
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 3700, y: 1500 } })), 90, "у правой стены перёд влево");
  // Наклонная стена даёт свой угол, а не ближайшие 90°.
  const slanted = workshopAddChain(base.project, base.schemeId, [{ x: 0, y: 6000 }, { x: 4000, y: 7000 }], 100).project;
  const turnDeg = workshopWallTurnDeg(
    wallsOnScheme(slanted, base.schemeId).filter((wall) => wall.aMm.y >= 6000),
    turned({ atMm: { x: 2000, y: 6200 } }),
  );
  // Стена идёт под 14° к горизонту, вещь стоит над ней — значит перёд уходит
  // вверх по листу, но не ровно вверх (180°), а повёрнутым на те же 14°.
  assert.equal(turnDeg, 194, "перёд не перпендикулярен наклонной стене: " + turnDeg);
  // Стены рядом нет — доворачивать не к чему, и выдумывать нельзя.
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 2000, y: 20000 } })), null);
  assert.equal(workshopWallTurnDeg([], turned({})), null);
  assert.equal(workshopWallTurnDeg(walls, { shape: "polyline", pointsMm: [] }), null);
  assert.ok(WORKSHOP_TURN_WALL_MM >= 1000, "порог меньше метра оставил бы кнопку без работы");
  // Вещь ровно на линии стены (колонна в стене) стороны не называет: из двух
  // перпендикуляров берётся тот, что ближе к нынешнему углу, — доворот не
  // разворачивает вещь на пол-оборота без повода.
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 2000, y: 0 }, turnDeg: 170 })), 180);
  assert.equal(workshopWallTurnDeg(walls, turned({ atMm: { x: 2000, y: 0 }, turnDeg: 10 })), 0);
});

test("G68: поворот ничего не трогает в чужом чертеже", () => {
  const source = JSON.parse(LEGACY_DRAWING_TEXT);
  const project = JSON.parse(LEGACY_DRAWING_TEXT);
  const view = viewOf({ zoom: 1 });
  const walls = project.walls || [];
  assert.ok((project.schemeObjects || []).length > 0, "в объекте прежней сборки нет вещей — проверять нечего");
  for (const object of project.schemeObjects) {
    workshopObjectHandles(object, view);
    workshopTurnHandle(object, view);
    workshopTurnToward(object, { x: 0, y: 0 });
    workshopWallTurnDeg(walls, object);
    workshopObjectRectAt(object, object.atMm || { x: 0, y: 0 });
  }
  assert.deepEqual(project, source, "чистые вычисления правят объект");
  // Поворота у прежней вещи не прибавилось и не убавилось: у кого он есть —
  // тот же, у кого нет — его и нет.
  for (let index = 0; index < project.schemeObjects.length; index += 1) {
    assert.deepEqual(
      Object.keys(project.schemeObjects[index]).sort(),
      Object.keys(source.schemeObjects[index]).sort(),
    );
  }
});

// ——— призрак, Q/E и ручка поворота (таск 168, G248–G250) ——————————————————
//
// Жалоба заказчика: «просто тыкаешь и куда-то рядом встало». Она оказалась
// буквальной, и вот её число: призрак считался из движения руки, клик — из
// события отпускания кнопки, а между ними разрешена вся мерка «рука поехала»
// (`workshopHandMoved`). При притяжке к сетке в 500 мм граница клетки проходит
// через каждые
// полметра, и две точки дрожи поперёк неё уносили вещь на полклетки от
// обещанного. Живой прогон на объекте заказчика: рука на `y = 384` — призрак
// на узле −500 мм, кнопка отпущена на `y = 382` — вещь встала на −1000 мм.
//
// Тестом держится правило, а не пиксели: точка постановки берётся у призрака.

test("вещь встаёт туда, где стоял призрак, а не туда, где дрогнула рука", () => {
  const shown = { pointMm: { x: 0, y: -500 }, free: false };
  // Сырой курсор на отпускании ушёл за границу клетки — и притянулся к другому
  // узлу. Берётся всё равно показанный.
  assert.deepEqual(workshopPlacePointMm(shown, false, { x: 0, y: -1000 }), { x: 0, y: -500 });
  // Призрака нет вовсе (палец коснулся, не наведя) — остаётся курсор.
  assert.deepEqual(workshopPlacePointMm(null, false, { x: 120, y: 340 }), { x: 120, y: 340 });
  // Alt нажали, не двинув рукой: призрак посчитан с притяжкой, а клик просят
  // без неё — показанное больше не годится, точка считается заново.
  assert.deepEqual(workshopPlacePointMm(shown, true, { x: 0, y: -524 }), { x: 0, y: -524 });
  // И наоборот: призрак без притяжки, клик с ней.
  const free = { pointMm: { x: 0, y: -524 }, free: true };
  assert.deepEqual(workshopPlacePointMm(free, false, { x: 0, y: -500 }), { x: 0, y: -500 });
  assert.deepEqual(workshopPlacePointMm(free, true, { x: 0, y: -500 }), { x: 0, y: -524 });
});

test("Q и E поворачивают на 45° тем же счётом, что R на 90°", () => {
  assert.equal(WORKSHOP_TURN_HALF_DEG, 45);
  // Шаги вкладываются друг в друга: две половины четверти — четверть.
  assert.equal(WORKSHOP_TURN_STEP_DEG, WORKSHOP_TURN_HALF_DEG * 2);
  assert.equal(WORKSHOP_TURN_HALF_DEG, WORKSHOP_TURN_SNAP_DEG * 3);
  // Счёт — тот же, один оборот без накопления витков.
  assert.equal(workshopTurnBy(0, WORKSHOP_TURN_HALF_DEG), 45);
  assert.equal(workshopTurnBy(0, -WORKSHOP_TURN_HALF_DEG), 315);
  assert.equal(workshopTurnBy(330, WORKSHOP_TURN_HALF_DEG), 15);
  // Восемь нажатий `E` — полный оборот и ровно тот же угол, что был.
  let turnDeg = 17;
  for (let step = 0; step < 8; step += 1) turnDeg = workshopTurnBy(turnDeg, WORKSHOP_TURN_HALF_DEG);
  assert.equal(turnDeg, 17);
  // Угол, который четвертью оборота не набирается вовсе, — косая стена.
  assert.equal(workshopTurnBy(0, WORKSHOP_TURN_HALF_DEG) % WORKSHOP_TURN_STEP_DEG, 45);
});

test("ручка поворота вещи меряется ручкой поворота подписи", () => {
  const view = viewOf({ zoom: 1 });
  const handle = workshopTurnHandle(turned({}), view);
  // Одна мера на обе ручки: заказчик просил «как у подписи метки».
  assert.equal(handle.r, LABEL_TURN_RADIUS);
});
