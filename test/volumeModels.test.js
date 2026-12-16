// Низкополигональные модели вещей и меток (таск 155, требование G221).
//
// Что проверяется здесь, а не глазами:
//
//   1. **Охват.** У каждого точечного типа стартового справочника модель есть,
//      у каждой вещи каталога — тоже. Промах в лестнице ключей оставил бы
//      кубик вместо вещи там, где её мало кто поставит, и заметить это можно
//      было бы только на том объекте, где такой тип стоит.
//   2. **Предел тел и граней.** «Низкополигонально» — это число, а не
//      настроение: пять тел и тридцать граней на вещь. Без теста предел
//      продержался бы до первой модели, которую захотелось «чуть подробнее».
//   3. **Различимость силуэтов.** Две разные вещи не должны давать один
//      силуэт — то же обещание, что у плоских изображений (таск 139), только
//      отпечаток снимается с трёх сторон. Где модель общая — она общая **одним
//      описанием**, а не двумя похожими.
//   4. **Задел под интерактив.** У каждого тела есть имя, и свечение
//      выключено у всех до единого (слова заказчика: заложить, но не делать).
//   5. **Нет модели — прежняя коробка.** Пока модели писались, объём не был
//      сломан ни минуты, и тип, заведённый человеком руками, остаётся с
//      коробкой навсегда.
import test from "node:test";
import assert from "node:assert/strict";

import {
  addMark,
  addOutline,
  addRoom,
  addScheme,
  addSchemeObject,
  addSchemeObjectKind,
  addType,
  addWall,
  createProject,
  defaultTemplate,
  ensureSchemeObjectKinds,
  planMmToFraction,
  schemeObjectKindsInOrder,
  setMarkWall,
  setPlanOrigin,
  setPlanScale,
  setSchemeWallHeight,
  setTypeSizes,
  typeObjectView,
  updateSchemeObjectKind,
  styleOf,
} from "../src/model.js";
import { markBoxMm } from "../src/markBox.js";
import { objectViewByName, objectViewForShape } from "../src/objectViews/registry.js";
import { MODEL_CLEARS, MODEL_CYL_SIDES, MODEL_MATERIALS, modelBox } from "../src/objectModels/kit.js";
import {
  objectCatalogDefaults,
  objectCatalogEntry,
  objectCatalogKeys,
  objectCatalogRetiredKeys,
} from "../src/objectCatalog.js";
import { LINE_SPOT_MAX } from "../src/objectModels/lines.js";
import {
  OBJECT_STAIR_KEYS,
  STAIR_RISE_MM,
  STAIR_TREAD_SHARE,
  objectStairModel,
  objectStairSteps,
} from "../src/objectModels/stairs.js";
import {
  OBJECT_MODEL_BODY_MAX,
  OBJECT_MODEL_FACE_MAX,
  OBJECT_MODEL_THING_BODY_MAX,
  OBJECT_MODEL_THING_FACE_MAX,
  objectModelByKey,
  objectModelLimits,
  objectModelClashes,
  objectModelFaceCount,
  objectLineModel,
  objectLineModelCodes,
  objectModelChannels,
  objectModelForName,
  objectModelKeys,
} from "../src/objectModels/registry.js";
import {
  VOLUME_MARK_LIFT_MM,
  VOLUME_CLEAR_ALPHAS,
  VOLUME_EYE_MM,
  VOLUME_OBJECT_RGB,
  VOLUME_SHEER_ALPHA,
  volumeClearAlpha,
  volumeMarkFaces,
  volumeMarkPlacement,
  volumeModelPrisms,
  volumeModelRgb,
  volumeObjectFaces,
  volumeObjectFrame,
  volumeObjectModel,
  volumeObjectPrisms,
  volumeLineSpots,
  volumeScene,
  volumeTubeFaces,
} from "../src/volume.js";
import { strings } from "../src/strings.js";

// ——— стенд ———————————————————————————————————————————————————————————————

function planProject() {
  const added = addScheme(createProject(), { name: "1 этаж", imageId: "plan-1", width: 1200, height: 800 });
  let project = setPlanScale(added.project, added.scheme.id, {
    a: { x: 0.1, y: 0.5 },
    b: { x: 0.6, y: 0.5 },
    meters: 6,
  }).project;
  project = setPlanOrigin(project, added.scheme.id, { at: { x: 0.5, y: 0.5 }, turn: 0 }).project;
  project = setSchemeWallHeight(project, added.scheme.id, 2700).project;
  return { project, schemeId: added.scheme.id };
}

// Комната 4 × 3 м: четыре стены кольцом и контур по внутренним граням.
function roomScene() {
  const base = planProject();
  let project = base.project;
  const half = { x: 2000, y: 1500 };
  const corners = [
    { x: -half.x, y: -half.y },
    { x: half.x, y: -half.y },
    { x: half.x, y: half.y },
    { x: -half.x, y: half.y },
  ];
  const walls = [];
  for (let index = 0; index < corners.length; index += 1) {
    const added = addWall(project, {
      schemeId: base.schemeId,
      aMm: corners[index],
      bMm: corners[(index + 1) % corners.length],
      thicknessMm: 200,
    });
    project = added.project;
    walls.push(added.wall.id);
  }
  const room = addRoom(project, "Кухня");
  project = room.project;
  const inner = [
    { x: -half.x + 100, y: -half.y + 100 },
    { x: half.x - 100, y: -half.y + 100 },
    { x: half.x - 100, y: half.y - 100 },
    { x: -half.x + 100, y: half.y - 100 },
  ];
  project = addOutline(project, {
    schemeId: base.schemeId,
    roomId: room.room.id,
    points: inner.map((point) => planMmToFraction(project, base.schemeId, point)),
  }).project;
  return { project, schemeId: base.schemeId, walls, roomId: room.room.id };
}

// Метка типа `code` на северной стене, в середине её длины.
//
// Точка берётся **внутри комнаты**, а не на осевой линии стены: по ней
// решается, с какой стороны стены вещь стоит (`markWallSideOn`), и точка ровно
// на оси стороны не называет — метка уезжает в воздух, а стенд начинает
// проверять не то, что собирался.
function wallMark(code) {
  const scene = roomScene();
  let project = scene.project;
  const type = project.markTypes.find((item) => item.code === code);
  const at = { x: 0, y: -1300 };
  const added = addMark(project, {
    schemeId: scene.schemeId,
    typeId: type.id,
    kind: "point",
    points: [planMmToFraction(project, scene.schemeId, at)],
  });
  project = setMarkWall(added.project, added.mark.id, { wallId: scene.walls[0], atMm: 2000 }).project;
  const mark = project.marks.find((item) => item.id === added.mark.id);
  return { project, schemeId: scene.schemeId, mark, type };
}

/**
 * Вещь чертежа вида `name` в середине комнаты. Вида, которого в нынешнем
 * справочнике нет (кровать, холодильник — они приедут каталогом таска 154),
 * человек сегодня завёл бы руками: ровно это здесь и делается.
 */
function objectScene(name, patch = {}) {
  const scene = roomScene();
  let project = ensureSchemeObjectKinds(scene.project).project;
  let kind = schemeObjectKindsInOrder(project).find((item) => item.name === name);
  if (!kind) {
    const own = addSchemeObjectKind(project, { name });
    project = own.project;
    kind = own.schemeObjectKind;
  }
  const added = addSchemeObject(project, {
    schemeId: scene.schemeId,
    kindId: kind.id,
    shape: "rect",
    atMm: { x: 0, y: 0 },
    widthMm: 1200,
    depthMm: 600,
    heightMm: 800,
    heightAboveFloorMm: 0,
    ...patch,
  });
  return { project: added.project, schemeId: scene.schemeId, object: added.schemeObject, kind };
}

/** Линейная метка типа `code` по точкам в миллиметрах, под потолком комнаты. */
function linePlace(code, pointsMm) {
  const scene = roomScene();
  const type = scene.project.markTypes.find((item) => item.code === code);
  const added = addMark(scene.project, {
    schemeId: scene.schemeId,
    typeId: type.id,
    kind: "line",
    points: pointsMm.map((point) => planMmToFraction(scene.project, scene.schemeId, point)),
  });
  return volumeMarkPlacement(added.project, added.mark, roomList(scene));
}

const modelOf = (key) => objectModelByKey(key);
const bodies = (key) => modelOf(key).parts;

// ——— охват ———————————————————————————————————————————————————————————————

test("у каждого точечного типа стартового справочника есть модель", () => {
  const template = defaultTemplate();
  const categories = new Map(template.categories.map((item) => [item.id, item]));
  const missing = [];
  let covered = 0;
  for (const type of template.markTypes) {
    const category = categories.get(type.categoryId);
    const shape = type.shape || (category ? category.shape : null);
    const view = objectViewByName(typeObjectView(type)) || objectViewForShape(shape);
    const model = view ? objectModelByKey(view.name) : null;
    // Лента модели не получает и получить не может: это не вещь, а цепочка
    // звеньев по пути, и у звена нет ни лица, ни верха.
    if (type.kind === "line") {
      assert.equal(model && model.key, "lamp", type.code + ": у линейного типа изображение светильника");
      continue;
    }
    if (!model) missing.push(type.code + " " + type.name);
    else covered += 1;
  }
  assert.deepEqual(missing, [], "тип без модели");
  // Сорок шесть точечных из пятидесяти одного: пять линейных моделей не
  // получают. Сорок пятый и сорок шестой — телевизор с полотенцесушителем
  // (таск 186): модели у них те же, что были у вещей каталога, и находятся по
  // имени изображения — «закрашенный квадрат» и «вертикальный прямоугольник с
  // засечками» ведут каждый к своему.
  // С сорок седьмого по пятьдесят первый — датчик климата, термостат, тёплый
  // пол, новогодняя ель и датчик освещённости (правки после сборки сценариев):
  // модели по имени изображения.
  assert.equal(covered, 51, "пятьдесят один точечный тип из пятидесяти шести");
});

// Мастер-выключатель (таск 160, G239). Слова заказчика: «Мастер выключатель -
// это тоже выключатель, а изображён как светильник, надо поменять». Светильник
// он получал по лестнице: знак «Круг с подвесом» разбирает изображение `lamp`,
// а на имя изображения садится модель — отсюда плафон в объёме.
//
// Лечится это знаком, и только им: поля `view` в интерфейсе нет, справочник
// правят обозначением. Поэтому «Круг с клавишей» обязан приводить за собой
// выключателя — и типу из стартового справочника, и типу, заведённому руками,
// одинаково.
test("мастер-выключатель — выключатель и на развёртке, и в объёме", () => {
  const view = objectViewForShape("circle-slash");
  assert.ok(view, "у круга с клавишей нет изображения — развёртка нарисует знак");
  assert.equal(view.name, "switch1", "круг с клавишей разобран не выключателем: " + view.name);
  const model = objectModelByKey(view.name);
  assert.ok(model, "у изображения выключателя нет модели");
  assert.equal(model.key, "switch1");
  // Клавиша в модели есть, плафона нет: имена тел говорят, что собрано.
  const bodies = model.parts.map((part) => part.name);
  assert.ok(bodies.includes("frame"), "у выключателя нет рамки: " + bodies.join(", "));
  assert.deepEqual(bodies, objectModelByKey("switch1").parts.map((part) => part.name));
  assert.notEqual(model, objectModelByKey("lamp"), "модель мастер-выключателя — светильник");

  // Тип стартового справочника проходит ту же лестницу целиком: имени
  // изображения у него нет, и ответ даёт форма знака.
  const template = defaultTemplate();
  const categories = new Map(template.categories.map((item) => [item.id, item]));
  const master = template.markTypes.find((type) => type.code === "МВ");
  assert.equal(typeObjectView(master), null, "у МВ появилось имя изображения — лестница короче, чем у его типа");
  const shape = master.shape || categories.get(master.categoryId).shape;
  assert.equal(objectViewForShape(shape).name, "switch1");

  // А круг с подвесом остался светильником: знак заказчика никуда не поехал,
  // и его объект до смены знака выглядит ровно как выглядел (G68).
  assert.equal(objectViewForShape("circle-rays").name, "lamp");
});

// Телевизор и полотенцесушитель (таск 186, G279) переехали из каталога вещей в
// метки, и переехали **с рисунком и телом**: заказчик просил сделать их
// метками, а не нарисовать заново. Поэтому здесь сверяется не «есть модель», а
// что это те же самые описания, и что знак каждого ведёт к своему — тип из
// общей базы приезжает со знаком, но без имени изображения.
test("телевизор и полотенцесушитель — метки с прежним изображением и прежним телом", () => {
  const template = defaultTemplate();
  const tv = template.markTypes.find((type) => type.code === "ТВ");
  const dryer = template.markTypes.find((type) => type.code === "ПОС");

  // Лестница целиком: имя изображения у типа, и тот же ответ по знаку.
  for (const [type, name] of [[tv, "tv"], [dryer, "towelDryer"]]) {
    assert.equal(typeObjectView(type), name, type.code + ": имя изображения у типа другое");
    assert.equal(objectViewByName(name).name, name);
    assert.equal(objectViewForShape(type.shape).name, name, type.code + ": знак ведёт к чужому изображению");
  }
  // Габарит изображения и умолчание типа — одно и то же число: разойдись они,
  // на развёртке вещь рисовалась бы одним размером, а мерилась другим.
  assert.deepEqual(objectViewByName("tv").mm, { width: tv.sizes.length, height: tv.sizes.width });
  assert.deepEqual(objectViewByName("towelDryer").mm, { width: dryer.sizes.length, height: dryer.sizes.width });
  // Вертикальная лента осталась при своём знаке: у неё забрали только засечки.
  assert.equal(objectViewForShape("rect-vertical").name, "stripVertical");

  // Тела — те же, что были у вещей каталога: тёмный экран с корпусом и
  // кронштейном, две стойки с перекладинами.
  assert.deepEqual(
    objectModelByKey("tv").parts.map((part) => [part.name, part.material]),
    [["screen", "dark"], ["case", "body"], ["bracket", "metal"]],
  );
  assert.deepEqual(
    objectModelByKey("towelDryer").parts.map((part) => [part.name, part.material]),
    [["postLeft", "body"], ["postRight", "body"], ["rungLow", "metal"], ["rungHigh", "metal"]],
  );
});

test("у каждой вещи каталога есть модель, и девять прежних видов узнаются по имени", () => {
  for (const key of objectCatalogKeys()) {
    assert.ok(objectModelByKey(key), key + ": вещь каталога без модели");
  }
  // Тридцать два ключа: тринадцать вещей из брифа, девять нынешних видов
  // (шкаф у них общий), унитаз с ванной (таск 162) и шесть вещей таска 177,
  // плюс четыре вещи таска 204 (дорожка, экран проектора, выход с лестницы,
  // автомобиль). Гардеробная, обувница и вешалка — правка 2026-10-27;
  // телевизор, полотенцесушитель и вытяжка вернулись в каталог сборкой «связь
  // метки и вещи» (таск 186 уводил первых двух в метки); кухонный шкаф — таск
  // 254 (G395); робот-пылесос — таск 261 (G403), и тело у него общее с меткой
  // «РП».
  // Три вещи правки 2026-11-20: кухонный шкаф с мойкой, тумба с раковиной,
  // подвесной унитаз.
  // Рукомойник — правка 2026-11-20.
  // Стул и бильярдный стол — правка 2026-11-21 (дизайн-проект заказчика).
  // Скамья и велотренажёр — правка 2026-11-21.
  assert.equal(objectCatalogKeys().length, 106);
  // Мост до каталога: имена нынешних видов из словаря ведут к своим ключам. И
  // имена **ушедших** вещей — тоже: вид прежней разметки, названный
  // «Телевизор» или «Полотенцесушитель», обязан узнаваться как узнавался, иначе
  // у него пропало бы тело в объёме (G68).
  for (const [key, name] of Object.entries(strings.schemeObjectKinds)) {
    const found = objectModelForName(name);
    assert.ok(found, name + ": вид не узнан по имени");
    assert.equal(found.key, key, name + ": узнан как " + found.key);
  }
  // Ушедших в метки вещей больше нет ни одной, и строка остаётся дверью для
  // следующей: тело у такой вещи обязано уцелеть, иначе прежний чертёж
  // нарисовал бы пустой габарит (G68).
  for (const key of objectCatalogRetiredKeys()) {
    assert.ok(objectModelByKey(key), key + ": у ушедшей в метки вещи пропало тело");
  }
  // Терпимость та же, что у лестницы: регистр, «ё» и пробелы не считаются, а
  // корень ищется внутри строки.
  assert.equal(objectModelForName("  ШКАФ в прихожей ").key, "cabinet");
  assert.equal(objectModelForName("Лестница на 2 этаж").key, "stairs");
  assert.equal(objectModelForName("Полотенцесушитель").key, "towelDryer");
  // «Столешница» содержит «стол» — и всё же это не стол: слова ищутся от
  // самого длинного корня.
  assert.equal(objectModelForName("Столешница (кухонный фронт)").key, "counter");
  assert.equal(objectModelForName("Стол").key, "table");
  // Переименовал человек вид в то, чего в каталоге нет, — модели не будет, и
  // вещь нарисуется габаритом, как рисовалась до моделей.
  assert.equal(objectModelForName("Пенал"), null);
  assert.equal(objectModelForName(""), null);
  assert.equal(objectModelForName(null), null);
});

test("ни один ключ не занят двумя семьями", () => {
  assert.deepEqual(objectModelClashes(), []);
  assert.ok(objectModelKeys().length >= 55, "ключей за полсотни: " + objectModelKeys().length);
});

test("у четырёх вещей таска 204 своё тело, и экран проектора — полотно, а не стекло", () => {
  for (const key of ["treadmill", "projectorScreen", "stairsExit", "car"]) {
    const model = objectModelByKey(key);
    assert.ok(model, key + ": вещь таска 204 без модели");
    // Кубики и цилиндры в долях габарита — как у всех (таск 155). Доли обязаны
    // лежать внутри вещи: тело, вылезшее из габарита, рисовалось бы не там, где
    // вещь выделена и измерена (G68).
    for (const part of model.parts) {
      assert.ok(part.x >= -0.5 && part.x + part.width <= 0.5, key + "/" + part.name + ": тело шире габарита");
      assert.ok(part.y >= -0.5 && part.y + part.depth <= 0.5, key + "/" + part.name + ": тело глубже габарита");
      assert.ok(part.z >= 0 && part.z + part.height <= 1, key + "/" + part.name + ": тело выше габарита");
      // Вещи таска 204 не светятся никогда: «может светиться» — только у
      // светильников и экрана телевизора (таск 09 сценариев).
      assert.equal(part.lit, false, key + "/" + part.name + ": свечение включено");
    }
  }
  // **Экран — полотно.** Ни прозрачности (таск 169), ни стеклянного материала:
  // просвети его — и на стене оказалось бы второе окно. Белизна полотна — тот
  // же `light`, что у фасада шкафа.
  for (const part of objectModelByKey("projectorScreen").parts) {
    assert.equal(part.clear, null, "экран просвечивает: " + part.name);
    assert.notEqual(part.material, "glass", "у экрана стеклянное тело: " + part.name);
  }
  assert.deepEqual(
    objectModelByKey("projectorScreen").parts.map((part) => [part.name, part.material]),
    [["case", "body"], ["canvas", "light"], ["bar", "dark"]],
  );
  // Выход с лестницы: последняя ступень стоит **у задника**, потому что
  // лестница поднимается от лица вещи к заднику (её верхняя ступень — `y` 0.3).
  // Разойдись эти две стороны — сойти с лестницы пришлось бы в стену.
  const exitStep = objectModelByKey("stairsExit").parts.find((part) => part.name === "step");
  const stairsTop = objectModelByKey("stairs").parts[objectModelByKey("stairs").parts.length - 1];
  assert.ok(exitStep.y > 0, "ступень выхода ушла к лицу");
  assert.ok(stairsTop.y > 0, "верхняя ступень лестницы ушла к лицу — выход считался не с той стороны");
});

// ——— лестницы — сборкой по габариту (правка 2026-10-27) ————————————————————
//
// «Лестницу сделай минималистичней, только ступени плоские, а не блоки от пола
// и количество ступеней увеличь, особенно в п-образной, а сами ступени поменьше
// в ширину процентов на 20». И: «сделай у ней опцию поворота вокруг оси,
// например сейчас у G-образной если смотреть на неё спереди нижняя ступень
// слева, а надо что бы справа».

test("ступени лестниц — плоские плиты на своей высоте, по подъёму в 175 мм", () => {
  const sizes = { stairs: [1100, 2700], stairsL: [2700, 2700], stairsU: [2300, 2700], stairsSpiral: [1600, 1600] };
  for (const key of OBJECT_STAIR_KEYS) {
    const [widthMm, depthMm] = sizes[key];
    const parts = objectStairModel(key, { widthMm, depthMm, heightMm: 2800 });
    const steps = parts.filter((part) => /^step\d+$/.test(part.name));
    assert.equal(steps.length, objectStairSteps(2800), key + ": ступеней не по подъёму");
    assert.equal(objectStairSteps(2800), 2800 / STAIR_RISE_MM - 1);
    // Плоские, а не от пола: плита в 40 мм, и каждая выше предыдущей.
    let last = -1;
    for (const step of steps) {
      assert.ok(step.z > 0.01, key + "." + step.name + ": ступень стоит на полу");
      assert.ok(Math.abs(step.height * 2800 - 40) < 0.5, key + "." + step.name + ": не плита в 40 мм");
      assert.ok(step.z > last, key + "." + step.name + ": ниже предыдущей");
      last = step.z;
    }
  }
  // П-образная — уже не две ступени, площадка и ещё одна, а полный марш.
  assert.ok(objectStairModel("stairsU", { widthMm: 2300, depthMm: 2700, heightMm: 2800 }).length >= 15);
  // Прямой марш: ступень на пятую часть уже марша и стоит посередине.
  const [first] = objectStairModel("stairs", { widthMm: 1100, depthMm: 2700, heightMm: 2800 });
  assert.ok(Math.abs(first.width - STAIR_TREAD_SHARE) < 1e-9 && Math.abs(first.x + first.width / 2) < 1e-9, "ступень не по середине марша");
  // Ступеней больше на высоком этаже.
  assert.ok(objectStairSteps(3500) > objectStairSteps(2800));
  assert.equal(objectStairModel("stairs", { widthMm: 0, depthMm: 2700, heightMm: 2800 }), null);
  assert.equal(objectStairModel("cabinet", { widthMm: 900, depthMm: 600, heightMm: 2000 }), null);
});

test("отражение лестницы: нижняя ступень Г-образной — справа, прямой отражать нечего", () => {
  const sizes = { widthMm: 2700, depthMm: 2700, heightMm: 2800 };
  const plain = objectStairModel("stairsL", sizes);
  const mirrored = objectStairModel("stairsL", { ...sizes, mirror: true });
  const middleX = (part) => part.x + part.width / 2;
  assert.ok(middleX(plain[0]) < 0, "без отражения нижняя ступень не слева");
  assert.ok(middleX(mirrored[0]) > 0, "с отражением нижняя ступень не справа");
  for (let index = 0; index < plain.length; index += 1) {
    assert.ok(Math.abs(middleX(plain[index]) + middleX(mirrored[index])) < 1e-9, "отражение не зеркальное");
    assert.equal(plain[index].z, mirrored[index].z);
  }
  const straight = { widthMm: 1100, depthMm: 2700, heightMm: 2800 };
  assert.deepEqual(objectStairModel("stairs", { ...straight, mirror: true }), objectStairModel("stairs", straight));
  // Спиральная закручивается в другую сторону.
  const spiral = { widthMm: 1600, depthMm: 1600, heightMm: 2800 };
  const second = (parts) => parts.find((part) => part.name === "step2");
  assert.ok(middleX(second(objectStairModel("stairsSpiral", spiral))) < 0);
  assert.ok(middleX(second(objectStairModel("stairsSpiral", { ...spiral, mirror: true }))) > 0);
});

// ——— предел тел и граней ——————————————————————————————————————————————————

test("предел модели разделён: метке сто граней, вещи каталога девяносто", () => {
  const worst = [];
  const marksWorst = [];
  // Лестницы — исключение по слову заказчика (правка 2026-10-27): ступени по
  // подъёму не влезают в пять тел. Их на объекте одна-две, и предел у них свой
  // — тест ниже.
  //
  // **Пределов два** (G06, «подними лимит до 15»; таск 260, G402, «у меток
  // тоже увеличь ограничение»). Тел у метки и вещи поровну — пятнадцать, — а
  // разводят их **грани**: у вещи каталога девяносто, то есть пятнадцать
  // коробок (вещи каталога и есть коробки), у метки сто, то есть десять
  // круглых тел (рожковая люстра — пять шариков и колонна). Предел читается
  // **по ключу** одной дверью `objectModelLimits`, и своего сравнения «вещь это
  // или метка» здесь не заводится: ключ у них общий (телевизор, вытяжка и
  // полотенцесушитель — и вещь, и изображение метки сразу).
  for (const key of objectModelKeys().filter((one) => !OBJECT_STAIR_KEYS.includes(one))) {
    const model = objectModelByKey(key);
    const faces = objectModelFaceCount(model);
    const limits = objectModelLimits(key);
    assert.ok(
      model.parts.length <= limits.bodies,
      key + ": тел " + model.parts.length + " — больше предела " + limits.bodies,
    );
    assert.ok(faces <= limits.faces, key + ": граней " + faces + " — больше предела " + limits.faces);
    worst.push(faces);
    if (!objectCatalogEntry(key)) marksWorst.push(faces);
  }
  // Числа пределов названы здесь, а не только в реестре: поднять предел метке
  // «заодно» нельзя — именно от этого он и разделён.
  assert.equal(OBJECT_MODEL_BODY_MAX, 15);
  assert.equal(OBJECT_MODEL_FACE_MAX, 100);
  assert.equal(OBJECT_MODEL_THING_BODY_MAX, 15);
  assert.equal(OBJECT_MODEL_THING_FACE_MAX, 90);
  assert.deepEqual(objectModelLimits("switch1"), { bodies: 15, faces: 100 });
  assert.deepEqual(objectModelLimits("wardrobeOpen"), { bodies: 15, faces: 90 });
  // **Предел это потолок, а не задание** (таск 260): его подняли под одну
  // модель, и ровно одна его и взяла. Остальные метки стоят, как стояли, —
  // иначе подъём предела означал бы подорожание кадра у всех разом.
  //
  // Правка 2026-12-05 («давай всё добавим») добавила две тяжёлые метки по
  // слову владельца: вызывную панель (32) и потолочный вентилятор (48). Они
  // включаются только у того, кто их поставил, как и рожковая люстра, поэтому
  // С 2026-12-16 потолочный вентилятор входит и в каталог вещей, поэтому
  // проверяется его пределом; здесь остаются две модели только меток.
  const rich = marksWorst.filter((faces) => faces > 30);
  assert.equal(rich.length, 2, "дороже прежних тридцати граней стала не одна модель метки, а " + rich.length);
  assert.equal(objectModelFaceCount(objectModelByKey("chandelierHanging")), 97, "цена рожковой люстры в гранях поехала");
  // И у метки средняя цена не поехала дальше, чем на одну рожковую люстру.
  //
  // **Потолок поднят с двадцати до двадцати одной** (таск 260). Моделей метки
  // сорок, и одна подробная двигает среднюю на полторы грани — то есть этот
  // потолок меряет не цену кадра, а то, насколько каталог моделей однороден.
  // Цену кадра меряет `npm run bench` и число граней в сцене живого объекта, и
  // оба названы в тикете таска 260: висячая люстра добавляет сцене 67 граней
  // на штуку, а на самом большом объекте заказчика (592 метки, 19 329 граней)
  // люстр нет ни одной.
  // **Правка 2026-12-05**: сюда пришли пять новых меток по слову владельца
  // («давай всё добавим»): датчик дыма, умный замок, вызывная панель,
  // потолочный вентилятор и настенный осушитель. Две из них тяжёлые (панель —
  // 32, вентилятор — 48), и средняя поднялась с 20,7 до 22,1. Потолок поднят
  // до 23 тем же порядком, что и общий: новые модели просил человек, и цена
  // названа числом.
  const marksAverage = marksWorst.reduce((sum, value) => sum + value, 0) / marksWorst.length;
  assert.ok(marksAverage < 23, "средняя цена модели метки в гранях: " + marksAverage.toFixed(1));
  // Гардеробная — та вещь, ради которой предел и разделён: полок в ней пять, а
  // не одна (G06).
  const wardrobe = objectModelByKey("wardrobeOpen");
  assert.deepEqual(
    wardrobe.parts.filter((part) => /^shelf[0-9]$/.test(part.name)).map((part) => part.name),
    ["shelf1", "shelf2", "shelf3", "shelf4", "shelf5"],
    "полок в секции гардеробной не стало",
  );
  assert.equal(wardrobe.parts.length, 10, "тел у гардеробной стало другое число");
  // Средняя цена вещи — то число, которым считается кадр. Прежняя коробка
  // стоила шесть граней, и потолок средней держался на восемнадцати —
  // «втрое дороже коробки».
  //
  // **Таск 216 поднял его до двадцати, и вот чем это оплачено.** Каталог вещей
  // вырос вдвое (с 32 до 52), и теперь больше половины моделей сборки — не
  // значки меток по шесть граней, а предметы из трёх-четырёх тел: лестничный
  // марш, забор, дерево в кадке. Считать их по мерке розетки нечестно —
  // четыре коробки это и есть двадцать четыре грани.
  //
  // Что при этом **не** сдвинулось: предел на одну модель (пять тел, тридцать
  // граней, проверяется выше) и цена кадра. Кадр платит не за каталог, а за
  // поставленное: в объекте заказчика шесть вещей и 86 меток, и метки как
  // стоили 6–18 граней, так и стоят.
  //
  // **Таск 254 потратил часть этого запаса и не поднял потолок**: ванна с чашей
  // стоит семь тел вместо трёх, подробный унитаз — шесть вместо двух, и средняя
  // ушла с 19,2 на 19,8. Запаса осталось мало нарочно: следующему, кто захочет
  // «чуть подробнее», придётся или уложиться, или идти к заказчику за новым
  // числом — потолок стоит здесь ровно для этого разговора.
  //
  // **Таск 260 за ним и пришёл** (G402): рожковая люстра стоит 97 граней
  // вместо тридцати, и этого хватает, чтобы сдвинуть среднюю по всем ста двум
  // моделям на две трети грани. Потолок поднят с двадцати до двадцати одной —
  // решением заказчика, а не «заодно»: он просил и предел тел, и люстру
  // побольше, и оплачивается это одной моделью, которую к тому же включает
  // отметка человека.
  //
  // **Трубчатый радиатор — третий такой приход** (правка без автопилота,
  // 2026-11-20). Слова заказчика: «радиаторы должны быть не просто
  // прямоугольником, а горизонтальные в виде труб» — и фото трубчатого
  // радиатора. Двенадцать труб с двумя коллекторами стоят 84 грани вместо
  // двенадцати, и средняя ушла с 20,7 на 21,4. Потолок поднят с двадцати одной
  // до двадцати двух тем же порядком, что у люстры: модель просил заказчик, и
  // оплачивается это одной вещью. Запас снова оставлен малым нарочно.
  //
  // **Четвёртый приход — перерисовка рабочих мест и техники** (правка
  // 2026-12-04). Слова заказчика: «Сделай компьютерный стол с креслом понятнее
  // и деталихированнее. Кресло должно быть компьютерное полноценное, на столе
  // системный блок и монитор побольше и не такой толстый и на ножке… У
  // стиральной и сушильной машины сделай верхние панели… Вытяжной вентилятор
  // сделай именно вентилятором». Компьютерный стол вырос с 24 граней до 76,
  // машины — с 26 до 48 (и считаются дважды: ключи `washer` и `dryerMachine`
  // делят одно тело), вентилятор — с 16 до 22. Каждое тело названо в шапке
  // своей модели и просило заказчик — но средняя всё же ушла с 24,3 на 25,1,
  // поэтому потолок поднят с 25 до 26 тем же порядком, что предыдущие три:
  // модель просил человек, и цена названа числом, а не спрятана.
  // **Потолок поднят до 32** (правка 2026-12-05). Слова заказчика: «Потолок
  // давай до 32 поднимем». За ним — перерисовка душа, автомобиля, плиты,
  // холодильника, посудомойки, вытяжки, шкафов, бойлера и камина, а также
  // одиннадцать новых вещей каталога и пять новых меток. Это тот самый приход
  // «за новым числом», о котором написано выше: число названо владельцем, а не
  // выведено тихой правкой.
  const average = worst.reduce((sum, value) => sum + value, 0) / worst.length;
  // 32 — после перерисовки техники и новых вещей (правка 2026-12-05).
  assert.ok(average < 32, "средняя цена модели в гранях: " + average.toFixed(1));
});

// ——— ванна, унитаз и кухонный шкаф (таск 254, G393, G395, G396) ——————————

test("у ванны внутри пусто: чаша сложена бортами, а не выгрызена из бруска", () => {
  // Слова заказчика: «у ванны сделай углубление? а то сейчас будто там бетонный
  // блок внутри лежит, убери его». Блоком был корпус во весь габарит, и
  // проверяется здесь ровно это: **ни одного тела в середине чаши выше воды**.
  // Глазами такое не держится — тело, добавленное «для веса», пропадёт из
  // кадра не сразу.
  const parts = bodies("bathtub");
  const inside = (x, y, z) =>
    parts.filter(
      (part) =>
        x > part.x &&
        x < part.x + part.width &&
        y > part.y &&
        y < part.y + part.depth &&
        z > part.z &&
        z < part.z + part.height,
    );
  for (const z of [0.4, 0.6, 0.8, 0.98]) {
    assert.deepEqual(
      inside(0, 0, z).map((part) => part.name),
      [],
      "на высоте " + z + " середина ванны занята телом — это и есть брусок внутри",
    );
  }
  // А борта, дно и вода на своих местах: чаша должна быть чашей, а не рамкой в
  // воздухе. Борт стоит по всем четырём сторонам — иначе сверху это корыто.
  const named = new Map(parts.map((part) => [part.name, part]));
  assert.deepEqual(
    [...named.keys()],
    ["sideLeft", "sideRight", "apron", "back", "bottom", "water", "tap"],
    "состав ванны изменился",
  );
  for (const name of ["sideLeft", "sideRight", "apron", "back"]) {
    const side = named.get(name);
    assert.equal(side.z, 0, name + ": борт не от пола");
    assert.equal(side.z + side.height, 1, name + ": борт не до кромки");
  }
  assert.ok(named.get("water").z >= named.get("bottom").z + named.get("bottom").height - 1e-9, "вода не на дне");
  assert.ok(
    named.get("water").z + named.get("water").height < 0.75,
    "вода налита под кромку — углубления в такой ванне не видно",
  );
  assert.equal(named.get("tap").material, "metal", "смеситель перестал быть смесителем");
  // Доли внутри габарита, как у всех: тело, вылезшее за габарит, рисовалось бы
  // не там, где вещь выделена и измерена (G68).
  for (const part of parts) {
    assert.ok(part.x >= -0.5 && part.x + part.width <= 0.5, part.name + ": тело шире габарита");
    assert.ok(part.y >= -0.5 && part.y + part.depth <= 0.5, part.name + ": тело глубже габарита");
    assert.ok(part.z >= 0 && part.z + part.height <= 1, part.name + ": тело выше габарита");
  }
});

test("унитаз узнаётся: ножка, чаша, сиденье с крышкой, бачок и кнопка смыва", () => {
  // Слова заказчика: «Унитаз сделай более детализированным, а то не совсем
  // понятно что это». Тел названо шесть и названы они поимённо: пропади
  // сиденье или кнопка — вещь снова станет тумбой с ящиком, а число тел об этом
  // не скажет ничего.
  const parts = bodies("toilet");
  const named = new Map(parts.map((part) => [part.name, part]));
  assert.deepEqual([...named.keys()], ["foot", "bowl", "seat", "lid", "cistern", "flush"], "состав унитаза изменился");
  assert.ok(parts.length <= objectModelLimits("toilet").bodies, "тел больше предела вещи каталога");
  // Ножка **уже** чаши: этот перехват у пола и отличает унитаз от тумбы.
  assert.ok(named.get("foot").width < named.get("bowl").width, "ножка не уже чаши");
  assert.equal(named.get("foot").z, 0, "ножка не от пола");
  // Снизу вверх: ножка, чаша, сиденье, крышка — и ни одной дырки между ними.
  for (const [lower, upper] of [["foot", "bowl"], ["bowl", "seat"], ["seat", "lid"]]) {
    const below = named.get(lower);
    assert.ok(
      Math.abs(below.z + below.height - named.get(upper).z) < 1e-9,
      upper + " не лежит на " + lower,
    );
  }
  // Сиденье и крышка — овалы шире чаши и той же формы, что она: круглая
  // накладка на круглой чаше.
  for (const name of ["bowl", "seat", "lid"]) assert.equal(named.get(name).kind, "cyl", name + ": не овал");
  assert.ok(named.get("seat").width > named.get("bowl").width, "сиденье не шире чаши");
  assert.equal(named.get("seat").width, named.get("lid").width, "крышка и сиденье разной ширины");
  // Тёмное сиденье между светлой чашей и светлой крышкой — то, по чему сиденье
  // и видно сбоку.
  assert.equal(named.get("seat").material, "dark");
  assert.equal(named.get("lid").material, "light");
  assert.equal(named.get("bowl").material, "light");
  // Бачок сзади и до верха габарита, кнопка смыва — на нём и металлом.
  assert.ok(named.get("cistern").y > named.get("bowl").y, "бачок не сзади");
  const flush = named.get("flush");
  assert.equal(named.get("cistern").z + named.get("cistern").height, flush.z, "кнопка не на бачке");
  assert.equal(flush.z + flush.height, 1, "кнопка не на верху габарита");
  assert.equal(flush.material, "metal");
  for (const part of parts) {
    assert.ok(part.x >= -0.5 && part.x + part.width <= 0.5, part.name + ": тело шире габарита");
    assert.ok(part.y >= -0.5 && part.y + part.depth <= 0.5, part.name + ": тело глубже габарита");
    assert.ok(part.z >= 0 && part.z + part.height <= 1, part.name + ": тело выше габарита");
  }
});

test("кухонный шкаф — комод с вертикальными дверцами, и всеми тремя реестрами", () => {
  // Слова заказчика: «Добавь кухонные шкафы (как комод, но не с горизонтальными
  // дверцами, а вертикальными)». Вещь заводится одним ключом в три реестра, и
  // промах в любом из них оставил бы пустую плитку, габарит без тела или
  // ключ по-английски в колонке.
  const entry = objectCatalogEntry("kitchenCabinet");
  assert.ok(entry, "кухонного шкафа нет в каталоге");
  assert.equal(entry.name, strings.schemeObjectKinds.kitchenCabinet);
  assert.equal(entry.category, "furniture");
  assert.ok(objectViewByName("kitchenCabinet"), "у кухонного шкафа нет изображения");
  assert.deepEqual(objectCatalogDefaults("kitchenCabinet"), {
    shape: "rect",
    widthMm: 800,
    depthMm: 600,
    heightMm: 860,
    heightAboveFloorMm: 0,
  });
  // Высота — **ровно низ столешницы**: верх у неё 900 при толщине 40, и шкаф
  // обязан встать под неё без щели. Разойдись числа — кухонный фронт, собранный
  // из шкафов и полосы, перестал бы сходиться.
  const counter = objectCatalogDefaults("counter");
  assert.equal(entry.heightMm, counter.heightAboveFloorMm, "шкаф не встаёт под столешницу");
  assert.equal(entry.depthMm, counter.depthMm, "глубина разошлась со столешницей");
  // Две створки в высоту — против трёх ящиков комода. Шов между ними шире
  // клетки отпечатка, иначе две створки снялись бы одной.
  const parts = bodies("kitchenCabinet");
  assert.deepEqual(parts.map((part) => part.name), ["case", "doorLeft", "doorRight", "handleLeft", "handleRight"]);
  const [left, right] = [parts[1], parts[2]];
  for (const door of [left, right]) {
    assert.ok(door.height > 0.8, "створка не во всю высоту");
    assert.equal(door.material, "light");
    // Створка на 0.02 глубже лица (правка 2026-12-05): на лице теперь ручки,
    // и передняя плоскость створки с ними больше не совпадает.
    assert.equal(door.y, -0.48, "створка не на лице");
  }
  assert.equal(left.width, right.width, "створки разной ширины");
  assert.ok(right.x > left.x + left.width, "створки налезают друг на друга");
  assert.ok(right.x - (left.x + left.width) >= 1 / PRINT_GRID, "шов между створками тоньше клетки отпечатка");
  // И силуэт у него свой: ни комод, ни шкаф, ни посудомойка.
  for (const other of ["chest", "cabinet", "dishwasher", "dresser"]) {
    assert.notEqual(
      printOf(objectModelByKey("kitchenCabinet")),
      printOf(objectModelByKey(other)),
      "кухонный шкаф выглядит как " + other,
    );
  }
});

// ——— робот-пылесос вещью каталога (таск 261, G403) ———————————————————————

test("робот-пылесос: два ключа, одно тело, три реестра — и габарит метки цел", () => {
  // Слова заказчика: «А заодно поправь робот пылесос и так же что бы был и
  // объектом». Вещь заводится ключом в три реестра, а **тело** у неё то же, что
  // у метки «РП»: предмет один, двух форм у него не бывает.
  const entry = objectCatalogEntry("robotVacuum");
  assert.ok(entry, "робота-пылесоса нет в каталоге");
  assert.equal(entry.name, strings.schemeObjectKinds.robotVacuum);
  assert.equal(entry.category, "appliances");
  assert.equal(entry.mount, "floor");
  assert.deepEqual(objectCatalogDefaults("robotVacuum"), {
    shape: "rect",
    widthMm: 350,
    depthMm: 350,
    heightMm: 95,
    heightAboveFloorMm: 0,
  });
  // **Габарит метки — тот же круглый робот** (правка таска 261 по слову
  // заказчика «поправь габарит РП»). Было 350 × 100 при выступе 100 — размер
  // шайбы сбоку, из-за которого тело метки выходило овальным; стало 350 × 350
  // при высоте 95, число в число как у вещи. Сверяется с каталогом, а не
  // переписано рядом: разойдись они — метка и вещь снова стали бы разными
  // предметами.
  //
  // Чужих объектов это не касается (G68): справочник копируется при создании,
  // и у размеченного «РП» остаются его числа — миграции нет нарочно.
  const vacuumType = defaultTemplate().markTypes.find((type) => type.code === "РП");
  assert.deepEqual(vacuumType.sizes, { length: 350, width: 350, depth: 95, heightAboveFloor: 0 });
  assert.equal(vacuumType.sizes.length, entry.widthMm, "длина метки разошлась с шириной вещи");
  assert.equal(vacuumType.sizes.width, entry.depthMm, "ширина метки разошлась с глубиной вещи");
  assert.equal(vacuumType.sizes.depth, entry.heightMm, "высота метки разошлась с высотой вещи");

  // **Тело — одно описание на два ключа**, ссылкой, как у щита чертежа и щита
  // метки. Два похожих списка долей разошлись бы первой же правкой.
  assert.equal(bodies("robotVacuum"), bodies("vacuum"), "у вещи и метки развелись тела");

  // **Изображения — по записи на ключ, и записи разные.** С таска 264 (G406)
  // оба смотрят сверху: знак метки перерисован круглым роботом по слову
  // заказчика. Разница осталась в подробности — у вещи щётка у кромки, потому
  // что вещь ставят с углом и по ней видно, куда робот смотрит, а знаку метки
  // угол не положен вовсе (R05.1). Реестр плоский, поэтому и два вида одного
  // предмета, и два оттенка одного вида — это два ключа.
  const thingView = objectViewByName("robotVacuum");
  const markView = objectViewByName("vacuum");
  assert.ok(thingView && markView, "у робота пропало изображение");
  assert.equal(thingView.family, "objects");
  assert.equal(markView.family, "things");
  assert.notDeepEqual(thingView.parts, markView.parts, "у двух записей реестра один рисунок — одна из них лишняя");
  // Габарит знака метки сведён с телом (таск 264): круглый робот 350 × 350, а
  // не шайба сбоку 350 × 100. По нему развёртка достраивает сторону, о которой
  // у типа не сказано (`markBoxMm`).
  assert.deepEqual(markView.mm, { width: entry.widthMm, height: entry.depthMm });

  // Три круглых тела — тридцать граней, то есть **прежний предел метки**.
  // Поднятый в таске 260 потолок здесь не берётся нарочно: дороже тридцати
  // граней стоит одна модель метки на сборку (проверяется выше), и робот в это
  // правило уложен, а не вынесен из него.
  const parts = bodies("robotVacuum");
  assert.deepEqual(parts.map((part) => part.name), ["case", "lid", "turret"]);
  assert.deepEqual(parts.map((part) => part.kind), ["cyl", "cyl", "cyl"]);
  assert.equal(objectModelFaceCount(objectModelByKey("robotVacuum")), 30);
  for (const key of ["robotVacuum", "vacuum"]) {
    const limits = objectModelLimits(key);
    assert.ok(parts.length <= limits.bodies && 30 <= limits.faces, key + ": робот не влез в предел");
  }
  const [shell, lid, turret] = parts;
  assert.equal(shell.material, "dark");
  assert.equal(lid.material, "light");
  assert.equal(turret.material, "dark");
  // **Бампер — это край шайбы, вышедший из-под крышки спереди.** Крышка сдвинута
  // назад, поэтому спереди тёмного видно больше, чем по бокам, и у робота
  // читается перёд. Своего тела у бампера нет: внутри сплошной шайбы его не
  // было бы видно.
  const front = lid.y - shell.y;
  const side = lid.x - shell.x;
  assert.ok(front > side + 0.05, "крышка не сдвинута назад — перёд у робота не читается");
  assert.ok(front >= 0.2, "полоса бампера спереди уже пятой доли поперечника");
  // Башенка стоит на крышке, а не висит над ней и не тонет в ней.
  assert.equal(turret.z, lid.z + lid.height);
  assert.equal(turret.z + turret.height, 1);
  assert.ok(turret.width <= 0.34 && turret.depth <= 0.34, "башенка размером с полшайбы");
  assert.ok(turret.y >= 0, "башенка дальномера вышла вперёд середины — у робота она сзади");
  // И силуэт у него свой: ни табуретка, ни торшер, ни цветок — круглых вещей в
  // каталоге хватает.
  for (const other of ["stool", "floorLamp", "plant", "treePot"]) {
    assert.notEqual(
      printOf(objectModelByKey("robotVacuum")),
      printOf(objectModelByKey(other)),
      "робот-пылесос выглядит как " + other,
    );
  }
});

test("лестница держит свой предел: не больше тридцати ступеней и двухсот граней", () => {
  for (const key of OBJECT_STAIR_KEYS) {
    const parts = objectStairModel(key, { widthMm: 2700, depthMm: 2700, heightMm: 20000 });
    assert.ok(parts.filter((part) => part.name.startsWith("step")).length <= 30, key + ": ступеней больше предела");
    assert.ok(objectModelFaceCount({ parts }) <= 30 * 7 + 10, key + ": граней больше предела");
  }
});

test("клавишная модель держится предела на любом числе каналов", () => {
  // Клавиши собираются функцией (таск 177), и реестр хранит лишь три её
  // ответа. Предел пяти тел и тридцати граней обязан держаться на **всех**
  // ответах, а не только на записанных: иначе четырёхканальный выключатель
  // вышел бы за него молча.
  for (const key of ["switch1", "switch2", "switch3", "switchToggle"]) {
    const base = objectModelByKey(key);
    assert.ok(base, key + ": клавишной модели нет в реестре");
    // То же число каналов — та же ссылка: общее описание остаётся общим.
    const keys = base.parts.filter((part) => part.channel).length;
    assert.equal(objectModelChannels(base, keys), base, key + ": описание пересобралось на своём числе");
    let last = null;
    for (let channels = 1; channels <= 24; channels += 1) {
      const model = objectModelChannels(base, channels);
      assert.ok(model.parts.length <= OBJECT_MODEL_BODY_MAX, key + " на " + channels + ": тел больше предела");
      assert.ok(
        objectModelFaceCount(model) <= OBJECT_MODEL_FACE_MAX,
        key + " на " + channels + ": граней больше предела",
      );
      const made = model.parts.filter((part) => part.channel);
      assert.deepEqual(
        made.map((part) => part.channel),
        made.map((part, index) => index + 1),
        key + " на " + channels + ": номера клавиш не по порядку",
      );
      // Клавиши стоят в ряд и не налезают друг на друга.
      for (let index = 1; index < made.length; index += 1) {
        assert.ok(
          made[index].x >= made[index - 1].x + made[index - 1].width,
          key + " на " + channels + ": клавиши налезли друг на друга",
        );
      }
      // Выше потолка число клавиш не растёт: двадцать выходов реле клавишами
      // не бывают, и рисовать их полосками было бы враньём.
      if (last !== null) assert.ok(made.length >= last, key + ": клавиш стало меньше при большем числе каналов");
      last = made.length;
    }
    assert.ok(last <= 4, key + ": клавиш больше четырёх");
  }
  // Неклавишная модель проходит насквозь: каналы бывают и у реле, и у панели.
  const socket = objectModelByKey("socket");
  assert.equal(objectModelChannels(socket, 3), socket);
  assert.equal(objectModelChannels(null, 3), null);
});

// ——— «может светиться» (таск 09 сценариев, G06, история 2.12) ———————————————
//
// До таска 09 `lit` был выключен у всех тел — «задел под интерактив», и этот
// тест держал замок. Таск 09 его снимает **осознанно**: смысл признака теперь
// «может светиться», а горит тело или нет — решает состояние дома в кадре
// (`volumeFrame(…, live)`), не модель. Светиться могут абажур и ярус лампы,
// подвесы люстры, свечение ночника и зеркала, рассеиватель вертикальной ленты и
// экран телевизора; у трека — его светильники. Больше ни одно тело: розетка,
// выключатель и шкаф не светятся, сколько их ни включай.
const LIT_PARTS = [
  "lamp.shade",
  "lamp.tier",
  "chandelier.dropLong",
  "chandelier.dropMid",
  "chandelier.dropShort",
  "chandelier.dropTop",
  // Висячая люстра (таск 256 — G397, таск 260 — G402): светятся её шарики, а
  // чашка, цепь, колонна и рожки — нет. Правило то же, что у обычной: светится
  // то, откуда идёт свет, и у рожковой люстры это лампы, а не хрусталь с
  // латунью.
  "chandelierHanging.ball1",
  "chandelierHanging.ball2",
  "chandelierHanging.ball3",
  "chandelierHanging.ball4",
  "chandelierHanging.ball5",
  "nightLight.glow",
  "mirror.glow",
  // Квадратное зеркало (правка 2026-11-21): светится тот же контур.
  "mirrorSquare.glow",
  // Бра «вверх и вниз» (правка 2026-11-21): светятся две пластины кубика.
  "lampUpdown.glowUp",
  "lampUpdown.glowDown",
  "stripVertical.diffuser",
  "tv.screen",
  // Монитор компьютерного стола (таск 255, G394). Слова заказчика: «В Объекте
  // Компьютерный стол с креслом тоже есть монитор на столе, вот он не
  // включается». Признака у него не было вовсе — но одного признака и не
  // хватало: живое состояние ищется по хозяину грани, а у вещи чертежа хозяина
  // не было (`volumeObjectFaces`).
  "deskSet.screen",
  // Правки после сборки сценариев: греющий слой тёплого пола рдеет, пока
  // греет; звезда ели горит от своей лампы. **Экрана термостата здесь больше
  // нет** (таск 257, G398): он стал цифровым табло, на котором нагрев —
  // отдельный знак, а не заливка всего поля, и светиться телу нечем — светятся
  // цифры и штрихи, которые кладёт кадр (`volume/signs.js`).
  "warmFloor.coil",
  "xmasTree.star",
  // Правка 2026-12-05 («давай всё добавим» и «улучшим все модели»): абажур
  // настольной лампы, пламя камина и светильник потолочного вентилятора горят,
  // когда включено их устройство.
  "tableLamp.shade",
  "fireplace.flame",
  "ceilingFan.lamp",
];
const LIT_LINE_PARTS = ["ТР.spot"];

test("светиться может ровно то, что светится в доме: абажур, свечение, экран ТВ", () => {
  const lit = [];
  for (const key of objectModelKeys()) {
    for (const part of bodies(key)) {
      assert.equal(typeof part.lit, "boolean", key + "." + part.name + ": признак свечения не да/нет");
      if (part.lit) lit.push(key + "." + part.name);
    }
  }
  assert.deepEqual(lit.sort(), [...LIT_PARTS].sort());
  // Подставка лампы, чашка люстры, корпус ночника, стекло зеркала, корпус и
  // кронштейн телевизора — не светятся: светится только то, откуда идёт свет.
  for (const [key, name] of [["lamp", "rod"], ["chandelier", "canopy"], ["chandelierHanging", "canopy"], ["chandelierHanging", "chain"], ["chandelierHanging", "column"], ["chandelierHanging", "horn1"], ["nightLight", "case"], ["mirror", "glass"], ["tv", "case"], ["tv", "bracket"]]) {
    assert.equal(bodies(key).find((part) => part.name === name).lit, false, key + "." + name);
  }
  const linesLit = [];
  for (const code of objectLineModelCodes()) {
    for (const part of objectLineModel(code).parts) if (part.lit) linesLit.push(code + "." + part.name);
  }
  assert.deepEqual(linesLit, LIT_LINE_PARTS, "у штор полотнища не светятся, у трека светятся светильники");
});

test("у каждого тела есть имя и материал из набора", () => {
  for (const key of objectModelKeys()) {
    const names = new Set();
    for (const part of bodies(key)) {
      assert.ok(part.name && /^[a-zA-Z][a-zA-Z0-9]*$/.test(part.name), key + ": имя тела «" + part.name + "»");
      assert.ok(!names.has(part.name), key + ": два тела с именем " + part.name);
      names.add(part.name);
      assert.ok(MODEL_MATERIALS.includes(part.material), key + "." + part.name + ": материал " + part.material);
      // Видов тела четыре: коробка, стоячий цилиндр, лежачий (таск 177) и
      // конус (хвоя ели, правка после сборки сценариев). У лежачего
      // обязательна ось — без неё непонятно, где у него круг.
      // Плита по контуру — ступень винтовой лестницы (правка 2026-10-27).
      assert.ok(["box", "cyl", "tube", "cone", "plate"].includes(part.kind), key + "." + part.name + ": вид тела " + part.kind);
      if (part.kind === "tube") {
        assert.ok(["x", "y"].includes(part.axis), key + "." + part.name + ": ось лежачего цилиндра " + part.axis);
      }
    }
  }
});

test("тела не вылезают за свой габарит", () => {
  // **Единственное исключение — висячая люстра** (таск 260, G402). Слова
  // заказчика на первые её снимки: «сделай её побольше, раза в 2». Габарит
  // «ЛЮ» в стартовом справочнике 500 × 400 × 300 — это размер плафона, а не
  // люстры с подвесом и рожками, и правили его ноль человек из четырёх живых
  // объектов. Поэтому наружу выходит **рисунок**, а число человека остаётся
  // целым (G68): по габариту метка по-прежнему выделяется, меряется и ложится
  // знаком на план. Тот же приём, что у полотна шторы (`toFloor`) и круга
  // зеркала (`round`), только сказан он самими долями, а не признаком.
  //
  // Исключение **именное**, а не правило: следующая модель, вылезшая из
  // габарита, упрётся в эту строку и потребует такого же разговора.
  const GROWN = { chandelierHanging: 2 };
  for (const key of objectModelKeys()) {
    const grow = GROWN[key] || 1;
    for (const part of bodies(key)) {
      const label = key + "." + part.name;
      assert.ok(part.width > 0 && part.depth > 0 && part.height > 0, label + ": вырожденное тело");
      assert.ok(part.x >= -0.5 * grow && part.x + part.width <= 0.5 * grow, label + ": вылезло по ширине");
      assert.ok(part.y >= -0.5 * grow && part.y + part.depth <= 0.5 * grow, label + ": вылезло по глубине");
      // Растёт люстра **вниз от потолка**: верх габарита остаётся на месте, и
      // выше него не уходит ни одно тело ни у кого.
      assert.ok(part.z >= 1 - grow && part.z + part.height <= 1, label + ": вылезло по высоте");
    }
  }
  // И выходит из габарита ровно одна модель: доли остальных целы.
  const outside = objectModelKeys().filter((key) =>
    bodies(key).some((part) => part.x < -0.5 || part.x + part.width > 0.5 || part.y < -0.5 || part.y + part.depth > 0.5 || part.z < 0),
  );
  assert.deepEqual(outside, Object.keys(GROWN), "из габарита вышла не только висячая люстра");
});

// ——— правка моделей таска 177 (G262) —————————————————————————————————————

test("барабан стиральной машины лежачий и внутри корпуса", () => {
  // Слова заказчика: «Почему у стиральной машины перед ней цилиндр
  // вертикальный, хотя логичнее его сделать как барабан — горизонтальный и
  // внутри». Проверяется ровно это, числами: ось горизонтальна, тело глубже
  // лица корпуса, стоячего цилиндра не осталось ни одного.
  const parts = bodies("washer");
  const drum = parts.find((part) => part.name === "drum");
  const box = parts.find((part) => part.name === "case");
  assert.ok(drum && box, "у машины нет барабана или корпуса");
  assert.equal(drum.kind, "tube", "барабан не лежачий цилиндр");
  assert.equal(drum.axis, "y", "ось барабана смотрит не из лица в глубину");
  assert.ok(drum.y > box.y, "барабан вылез перед корпусом");
  assert.ok(drum.y + drum.depth < box.y + box.depth, "барабан вылез за корпус");
  assert.ok(
    !parts.some((part) => part.kind === "cyl"),
    "у машины остался стоячий цилиндр — это и была жалоба",
  );
  // Круг барабана круглый не на словах: в габарите 600 × 850 доли 0.8 и 0.56
  // дают 480 и 476 мм. Расхождение больше сантиметра — уже овал.
  const defaults = objectCatalogDefaults("washer");
  const across = drum.width * defaults.widthMm;
  const tall = drum.height * defaults.heightMm;
  assert.ok(Math.abs(across - tall) <= 10, "барабан вышел овальным: " + across + " × " + tall);
  // Люк — круг в лице, и он плоский: это окно, а не второй выступающий цилиндр.
  const hatch = parts.find((part) => part.name === "hatch");
  assert.equal(hatch.kind, "tube");
  assert.ok(hatch.depth <= 0.1, "люк выпирает из лица машины: " + hatch.depth);
  assert.equal(bodies("washer"), bodies("dryerMachine"), "машины разошлись телами");
});

// ——— рабочие места и техника (правка 2026-12-04) ——————————————————————————

test("компьютерный стол: монитор на ножке, системный блок и полноценное кресло", () => {
  // Слова заказчика: «Сделай компьютерный стол с креслом понятнее и
  // деталихированнее. Кресло должно быть компьютерное полноценное, на столе
  // системный блок и монитор побольше и не такой толстый и на ножке».
  const parts = bodies("deskSet");
  const named = new Map(parts.map((part) => [part.name, part]));
  assert.deepEqual(
    [...named.keys()],
    ["top", "legLeft", "legRight", "tower", "screen", "stand", "chairSeat", "chairBack", "armLeft", "armRight", "lift", "base"],
    "состав компьютерного стола изменился",
  );
  const screen = named.get("screen");
  // **Больше и тоньше прежнего**: было 0.48 × 0.33 при глубине 0.08, стало
  // 0.52 × 0.32 при 0.025 — то есть 728 × 384 мм при толщине 35 мм.
  assert.ok(screen.width > 0.48, "монитор не стал больше");
  assert.ok(screen.depth <= 0.03, "монитор остался толстым: " + screen.depth);
  assert.equal(screen.lit, true, "монитор перестал включаться");
  assert.equal(screen.art, "desktop", "у монитора пропала картинка");
  // **На ножке**: подставка от столешницы до низа экрана, без щели.
  const stand = named.get("stand");
  const top = named.get("top");
  const near = (one, other) => Math.abs(one - other) < 1e-9;
  assert.ok(near(stand.z, top.z + top.height), "ножка не стоит на столешнице");
  assert.ok(near(stand.z + stand.height, screen.z), "между ножкой и монитором щель");
  // Системный блок стоит на столешнице, а не висит над ней.
  const tower = named.get("tower");
  assert.ok(near(tower.z, top.z + top.height), "системный блок не на столе");
  assert.ok(tower.z + tower.height < screen.z + screen.height, "системный блок выше монитора");
  // **Кресло**: высокая спинка до верха габарита, подлокотники, стойка на
  // круглой опоре — по ним оно и читается офисным, а не табуреткой со спинкой.
  assert.ok(near(named.get("chairBack").z + named.get("chairBack").height, 1), "спинка кресла не до верха");
  assert.ok(near(named.get("lift").z, named.get("base").z + named.get("base").height), "стойка не стоит на опоре");
  assert.ok(near(named.get("lift").z + named.get("lift").height, named.get("chairSeat").z), "стойка не держит сиденье");
  assert.equal(named.get("base").kind, "cyl", "опора кресла не круглая");
  for (const name of ["armLeft", "armRight"]) assert.ok(named.get(name), "нет подлокотника " + name);
  // И в пределы вещи: пятнадцать тел и девяносто граней.
  const limits = objectModelLimits("deskSet");
  assert.ok(parts.length <= limits.bodies, "тел у стола больше предела");
  assert.ok(objectModelFaceCount(objectModelByKey("deskSet")) <= limits.faces, "граней у стола больше предела");
});

test("у стиральной и сушильной машин верхняя панель с ручкой режимов и отсеком", () => {
  // Слова заказчика: «У стиральной и сушильной машины сделай верхние панели с
  // выбором режимов и отсеком для моющего\ёмкости для воды».
  const parts = bodies("washer");
  const named = new Map(parts.map((part) => [part.name, part]));
  for (const name of ["panel", "drawer", "knob"]) assert.ok(named.get(name), "у машины нет " + name);
  const panel = named.get("panel");
  const drawer = named.get("drawer");
  const knob = named.get("knob");
  const hatch = named.get("hatch");
  // Панель — над люком, тёмная, и **почти плоская**: впереди корпуса на
  // двенадцать миллиметров и заходит в него, а не висит перед ним — иначе диод
  // на лице снова оказался бы в воздухе.
  assert.ok(panel.z >= hatch.z + hatch.height, "панель налезла на люк");
  assert.equal(panel.material, "dark");
  assert.ok(panel.y < named.get("case").y, "панель не выступает из корпуса");
  assert.ok(panel.y + panel.depth > named.get("case").y, "панель висит перед корпусом");
  // Отсек — светлый и впереди панели; ручка — круглая (лежачий цилиндр в лицо).
  assert.equal(drawer.material, "light");
  assert.ok(drawer.y < panel.y, "отсек не выступает из панели");
  assert.equal(knob.kind, "tube");
  assert.equal(knob.axis, "y", "ручка смотрит не из лица");
  assert.ok(knob.y < panel.y, "ручка не выступает из панели");
  const defaults = objectCatalogDefaults("washer");
  const knobWidth = knob.width * defaults.widthMm;
  const knobHeight = knob.height * defaults.heightMm;
  assert.ok(Math.abs(knobWidth - knobHeight) <= 1, "ручка вышла овальной: " + knobWidth + " × " + knobHeight);
  assert.equal(bodies("washer"), bodies("dryerMachine"), "машины разошлись телами");
});

test("вентиляция — круглый вентилятор с лопастями, а не квадратный блок", () => {
  // Слова заказчика: «Вытяжной вентилятор сделай именно вентилятором, а не
  // квадратным блоком». Тело круглое, прямоугольника во весь габарит нет.
  const parts = bodies("vent");
  const named = new Map(parts.map((part) => [part.name, part]));
  assert.deepEqual([...named.keys()], ["housing", "bladeVertical", "bladeHorizontal"], "состав вентилятора изменился");
  const housing = named.get("housing");
  assert.equal(housing.kind, "tube", "корпус вентилятора не круглый");
  assert.equal(housing.axis, "y", "круг корпуса смотрит не из лица");
  assert.equal(housing.width, 1);
  assert.equal(housing.height, 1);
  // Лопасти — крест на лице корпуса, а не спрятанный внутри кружок.
  for (const name of ["bladeVertical", "bladeHorizontal"]) {
    const blade = named.get(name);
    assert.equal(blade.kind, "box");
    assert.ok(blade.y + blade.depth > housing.y, name + " не заходит в корпус");
  }
  assert.ok(
    !parts.some((part) => part.kind === "box" && part.width === 1 && part.height === 1),
    "у вентилятора остался квадратный блок во всё лицо",
  );
  // Цена — под тридцатью гранями: дороже стала одна модель метки, и это не она.
  assert.ok(objectModelFaceCount(objectModelByKey("vent")) <= 30, "вентилятор перешёл порог дорогой модели метки");
});

test("корпус бризера и осушителя доходит до лица: диод на нём, а не в воздухе", () => {
  // Жалоба заказчика: «У бризера точка индикатор вообще где-то вне модели
  // летает». Диод кадра ложится на **лицо метки**, а корпус стоял в 60 мм за
  // ним; теперь передняя грань корпуса — в четырёх миллиметрах от лица.
  for (const key of ["breezer", "dehumidifier"]) {
    const parts = bodies(key);
    const shell = parts.find((part) => part.name === "case");
    assert.ok(shell, key + ": у корпуса нет имени case");
    assert.ok(shell.y <= -0.45, key + ": корпус отодвинут от лица, диод повиснет в воздухе");
    // Самое переднее тело — на лице (или решётка впереди корпуса).
    const front = Math.min(...parts.map((part) => part.y));
    assert.ok(front <= -0.5 + 1e-9, key + ": ни одно тело не доходит до лица");
  }
});

test("у душа нет поддона, и он по-прежнему стоит на полу", () => {
  // «У Душа убери поддон» (G262). Решение таска 154 «душ стоит на полу»
  // остаётся: стойка начинается от нуля.
  const parts = bodies("shower");
  assert.ok(!parts.some((part) => part.name === "tray"), "поддон вернулся");
  assert.ok(
    parts.some((part) => part.z === 0),
    "душ повис: ни одно тело не стоит на полу",
  );
});

test("люстра заняла свой габарит и обрела ярус", () => {
  // «а люстру сделай побольше и посимпатичнее» (G262). Модель у точечных типов
  // света одна, и разводит их габарит, — поэтому «побольше» здесь значит
  // «выше и шире в своих долях», а не второй ключ.
  const parts = bodies("lamp");
  const shade = parts.find((part) => part.name === "shade");
  const tier = parts.find((part) => part.name === "tier");
  const rod = parts.find((part) => part.name === "rod");
  assert.ok(shade && tier && rod, "у светильника нет яруса или подвеса");
  assert.equal(shade.width, 1, "плафон уже габарита");
  assert.ok(shade.height + tier.height >= 0.7, "плафон занял меньше трёх четвертей высоты");
  assert.ok(rod.width <= 0.12, "подвес остался толстым: " + rod.width);
  assert.ok(
    objectModelFaceCount(objectModelByKey("lamp")) <= OBJECT_MODEL_FACE_MAX,
    "люстра вышла за предел граней",
  );
});

test("подсветка зеркала — круглое зеркало, и знак ведёт на него", () => {
  // «Метку Подсветка зеркала отрисовывай как зеркало, круглое» (G262). Знак
  // «кольцо» обязан приводить зеркало сам: имён изображений у заказчика в
  // объекте нет ни одного, а формы проставлены, — иначе правка не доехала бы
  // до уже размеченного чертежа (G68).
  const view = objectViewForShape("circle-ring");
  assert.ok(view, "у кольца нет изображения");
  assert.equal(view.name, "mirror", "кольцо разобрано не зеркалом: " + view.name);
  const model = objectModelByKey(view.name);
  assert.ok(model, "у зеркала нет модели");
  // Оба тела — лежачие цилиндры осью в стену: ею круг и ложится на лицо.
  for (const part of model.parts) {
    assert.equal(part.kind, "tube", part.name + ": зеркало собрано не лежачим цилиндром");
    assert.equal(part.axis, "y", part.name + ": ось зеркала смотрит не в стену");
  }
  // И круглым оно выходит на умолчаниях справочника: 600 × 600 габарита дают
  // круг, а не овал.
  const type = defaultTemplate().markTypes.find((item) => item.code === "ПЗ");
  assert.equal(typeObjectView(type), "mirror", "имя изображения у ПЗ не стоит");
  assert.equal(type.sizes.length, 600, "габарит зеркала не квадратный");
  assert.equal(type.sizes.width, 600, "габарит зеркала не квадратный");
  const glass = model.parts.find((part) => part.name === "glass");
  assert.equal(glass.width * type.sizes.length, glass.height * type.sizes.width, "стекло вышло овальным");
  // А светильник кольца лишился, но своих четырёх знаков не потерял.
  assert.equal(objectViewForShape("circle-cross").name, "lamp");
  assert.equal(objectViewForShape("circle-rays").name, "lamp");
});

test("карниз штор висит шторами до пола", () => {
  // «Карниз штор, метку — отрисовывай как шторы на объеме» (G261). Полотно
  // выходит из габарита вниз — это единственное такое тело в сборке, и
  // проверяется оно числами: низ полотна на нуле, верх — под трубой карниза.
  const scene = wallMark("КШ");
  const place = volumeMarkPlacement(scene.project, scene.mark, []);
  assert.ok(place && place.model, "у карниза нет модели");
  const prisms = volumeModelPrisms(place.frame, place.model.parts);
  const folds = prisms.filter((prism) => prism.name.startsWith("fold"));
  const rod = prisms.find((prism) => prism.name === "rod");
  assert.equal(folds.length, 3, "складок не три");
  assert.ok(rod, "трубы карниза нет");
  for (const fold of folds) {
    assert.equal(fold.bottomMm, 0, "полотно не доходит до пола");
    assert.ok(fold.topMm > 2300, "полотно начинается не у карниза: " + fold.topMm);
    assert.ok(fold.topMm <= rod.bottomMm + 1, "полотно залезло на трубу");
  }
  // Сам карниз из габарита не вышел: выделение, рамка и размеры в колонке
  // по-прежнему считаются по нему.
  assert.ok(rod.bottomMm > 2300, "труба карниза уехала из габарита");
  // Складки разведены по глубине — тем и читается ткань.
  const depths = new Set(folds.map((fold) => Math.round(fold.corners[0].y)));
  assert.ok(depths.size > 1, "складки встали в одну плоскость");
});

test("круглое зеркало остаётся круглым и в габарите полосы", () => {
  // У заказчика в объекте «ПЗ» размечена полосой 300 × 60 — это габарит самой
  // подсветки. Зеркало при ней круглое, и вписать круг в полосу значило бы
  // нарисовать не то, о чём он просил. Поэтому `round`: диаметр по большей
  // стороне, в миллиметрах.
  const frame = {
    at: { x: 0, y: 0 },
    bottomMm: 1570,
    u: { x: 1, y: 0 },
    f: { x: 0, y: 1 },
    widthMm: 300,
    depthMm: 25,
    heightMm: 60,
  };
  const glass = objectModelByKey("mirror").parts.find((part) => part.name === "glass");
  assert.equal(glass.round, true, "зеркало перестало быть круглым по большей стороне");
  const faces = volumeTubeFaces(frame, glass, [120, 120, 120]);
  const xs = faces.flatMap((face) => face.p.map((point) => point.x));
  const zs = faces.flatMap((face) => face.p.map((point) => point.z));
  const across = Math.max(...xs) - Math.min(...xs);
  const tall = Math.max(...zs) - Math.min(...zs);
  assert.ok(Math.abs(across - tall) < 1, "зеркало вышло овальным: " + across.toFixed(0) + " × " + tall.toFixed(0));
  // И выходит оно из габарита вверх и вниз — как полотно шторы: габарит
  // остаётся габаритом подсветки, из него уходит только рисунок.
  assert.ok(Math.min(...zs) < frame.bottomMm, "зеркало уместилось в толщину подсветки");
  // В квадратном габарите круг совпадает с габаритом сам, и ничего не выходит.
  const square = { ...frame, widthMm: 600, depthMm: 30, heightMm: 600, bottomMm: 1300 };
  const inside = volumeTubeFaces(square, glass, [120, 120, 120]);
  const zsInside = inside.flatMap((face) => face.p.map((point) => point.z));
  assert.ok(Math.min(...zsInside) >= square.bottomMm - 1, "в своём габарите зеркало полезло наружу");
});

test("линейный карниз штор одевается полотнищами до пола", () => {
  // В объекте заказчика «Карниз штор» — **линейный** тип: карниз он провёл по
  // окну линией, и вид типа выведен по меткам. Модели у линейной метки нет, и
  // шторы ей даёт повтор вдоль пути — иначе правка не доехала бы до его
  // чертежа вовсе.
  const place = linePlace("КШ", [{ x: -1200, y: -1300 }, { x: 1200, y: -1300 }]);
  assert.equal(place.kind, "line");
  assert.equal(place.model, null, "у линейной метки завелась модель");
  assert.ok(place.repeat, "у линейного карниза нет штор");
  // Карниз в 2,4 м при шаге 300 — восемь полотнищ; потолок десяти тут не при
  // чём, он для карниза во всю стену.
  assert.equal(place.repeat.frames.length, 8, "полотнищ не восемь");
  const band = place.prisms[0];
  for (const frame of place.repeat.frames) {
    assert.equal(frame.bottomMm, 0, "полотнище не доходит до пола");
    assert.ok(frame.heightMm > 2000, "полотнище вышло коротким: " + frame.heightMm);
    assert.ok(frame.bottomMm + frame.heightMm > band.bottomMm, "полотнище не заходит в карниз");
    assert.ok(frame.bottomMm + frame.heightMm < band.topMm, "полотнище пробило карниз насквозь");
    // Вдоль пути полотнище мерится шагом и встаёт почти вплотную к соседнему.
    assert.ok(frame.widthMm > 260 && frame.widthMm < 300, "ширина полотнища: " + frame.widthMm);
  }
  // Складка видна тем, что соседние полотнища разведены по глубине.
  const depths = place.repeat.frames.map((frame) => Math.round(frame.at.y));
  assert.notEqual(depths[0], depths[1], "полотнища встали в одну плоскость");
  assert.equal(depths[0], depths[2], "волна идёт не через одно полотнище");
  // А подсветка карниза (ПКШ) рядом остаётся полосой: шторы у неё были бы
  // второй шторой на том же окне.
  assert.equal(linePlace("ПКШ", [{ x: -1200, y: -1300 }, { x: 1200, y: -1300 }]).repeat, null);
});

test("прозрачность живёт у тела модели, и просвечивает ею ровно ткань шторы (G286)", () => {
  // Таск 189: «модель штор сделай полупрозрачной, по сути как тюль пусть
  // будет». Признак стоит у **тела**, не у типа метки, и этот тест держит оба
  // следствия: труба карниза внутри той же модели остаётся плотной, а ни одна
  // другая модель сборки прозрачной не стала.
  const sheer = [];
  for (const key of objectModelKeys()) {
    for (const part of objectModelByKey(key).parts) {
      if (part.clear) sheer.push(key + "." + part.name + ":" + part.clear);
    }
  }
  for (const code of objectLineModelCodes()) {
    for (const part of objectLineModel(code).parts) {
      if (part.clear) sheer.push(code + "." + part.name + ":" + part.clear);
    }
  }
  // Ровно десять тел на всю сборку: три складки точечной шторы, полотнище
  // линейной, стекло перил, три стекла витрины и два стекла душа (правка
  // 2026-12-05). Остальные метки и все вещи каталога — плотные.
  assert.deepEqual(
    sheer.sort(),
    [
      "curtainRail.foldLeft:sheer",
      "curtainRail.foldMiddle:sheer",
      "curtainRail.foldRight:sheer",
      // Стёкла дверец шкафа-витрины (правка 2026-11-21): та же названная
      // плотность, что у перил; корпус и полки плотные.
      "glassCabinet.glassLeft:glass",
      "glassCabinet.glassMiddle:glass",
      "glassCabinet.glassRight:glass",
      // Стекло перил (таск 216): плотность **названа** и взята готовая — та же
      // четверть, которой просвечивает полотно стеклянной двери. Стойки и
      // поручень в той же модели плотные, как труба карниза у штор.
      "railing.glass:glass",
      // Душевая кабина (правка 2026-12-05): две стеклянные стенки без поддона.
      "showerCabin.glassFront:glass",
      "showerCabin.glassLeft:glass",
      "КШ.fold:sheer",
    ],
    "прозрачных тел в сборке не те",
  );
  // Труба карниза — в той же модели и плотная: признак у тела, а не у метки.
  assert.equal(
    objectModelByKey("curtainRail").parts.find((part) => part.name === "rod").clear,
    null,
    "труба карниза просвечивает — значит признак уехал на всю метку",
  );
  // Имя плотности проверяется по списку: опечатка не должна молча дать щит на
  // окне вместо тюля.
  assert.equal(modelBox("x", { clear: "мутное" }).clear, null, "незнакомая плотность принята как есть");
  assert.equal(modelBox("x").clear, null, "тело без признака оказалось прозрачным");
  assert.equal(modelBox("x", { clear: "sheer" }).clear, "sheer");
  // И у каждого имени из списка есть число — одно, в `volume.js`. Разойдись
  // это, точечная штора и линейная просвечивали бы по-разному.
  for (const name of MODEL_CLEARS) {
    assert.equal(typeof VOLUME_CLEAR_ALPHAS[name], "number", name + ": у плотности нет числа");
    assert.ok(volumeClearAlpha(name) < 1, name + ": плотность не просвечивает");
  }
});

test("шторы точечной метки просвечивают так же, как линейной", () => {
  // Шторы описаны дважды — моделью (стартовый справочник) и повтором вдоль
  // пути (объект заказчика). Плотность у них обязана быть одна: число живёт в
  // одном месте, и этот тест — тот самый шов, где два описания встречаются.
  const scene = wallMark("КШ");
  const place = volumeMarkPlacement(scene.project, scene.mark, []);
  const faces = volumeMarkFaces(place);
  const clear = faces.filter((face) => face.clear);
  const solid = faces.filter((face) => !face.clear);
  assert.equal(clear.length, 18, "три складки по шесть граней: " + clear.length);
  assert.equal(solid.length, 6, "труба карниза — шесть плотных граней: " + solid.length);
  for (const face of clear) assert.equal(face.alpha, VOLUME_SHEER_ALPHA, "складка просвечивает не плотностью ткани");
  for (const face of solid) assert.equal(face.alpha, 1, "труба карниза перестала быть плотной");
  for (const face of faces) assert.equal(face.markId, scene.mark.id, "хозяин у всех граней шторы — она сама");
  // Линейная — то же число у того же шва.
  const line = linePlace("КШ", [{ x: -1200, y: -1300 }, { x: 1200, y: -1300 }]);
  const lineFaces = volumeMarkFaces(line).filter((face) => face.clear);
  assert.ok(lineFaces.length > 0, "у линейной шторы нет прозрачных граней");
  for (const face of lineFaces) assert.equal(face.alpha, VOLUME_SHEER_ALPHA, "линейная штора просвечивает иначе");
  // А соседние типы по-прежнему плотны: подсветка карниза (ПКШ) — полоса.
  const strip = volumeMarkFaces(linePlace("ПКШ", [{ x: -1200, y: -1300 }, { x: 1200, y: -1300 }]));
  assert.ok(strip.length > 0 && strip.every((face) => !face.clear), "подсветка карниза стала прозрачной");
});

test("лежачий цилиндр — замкнутое тело, и все его грани смотрят наружу", () => {
  // Новый вид тела строит грани сам, минуя призмы, и ошибка в обходе дала бы
  // вещь, половина которой не видна с одной стороны и не видна насквозь с
  // другой. Поймать это глазами можно, но только зная, куда смотреть.
  const frame = {
    at: { x: 1000, y: 2000 },
    bottomMm: 0,
    u: { x: 1, y: 0 },
    f: { x: 0, y: -1 },
    widthMm: 600,
    depthMm: 600,
    heightMm: 850,
  };
  for (const axis of ["x", "y"]) {
    const part = { kind: "tube", axis, name: "drum", material: "body", lit: false, x: -0.4, width: 0.8, y: -0.4, depth: 0.74, z: 0.2, height: 0.56 };
    const faces = volumeTubeFaces(frame, part, [120, 120, 120]);
    assert.equal(faces.length, MODEL_CYL_SIDES + 2, "ось " + axis + ": граней не восемь с днищами");
    const middle = { x: 0, y: 0, z: 0 };
    let count = 0;
    for (const face of faces) {
      for (const point of face.p) {
        middle.x += point.x;
        middle.y += point.y;
        middle.z += point.z;
        count += 1;
      }
    }
    middle.x /= count;
    middle.y /= count;
    middle.z /= count;
    for (const face of faces) {
      const mid = { x: 0, y: 0, z: 0 };
      for (const point of face.p) {
        mid.x += point.x / face.p.length;
        mid.y += point.y / face.p.length;
        mid.z += point.z / face.p.length;
      }
      const away =
        face.n.x * (mid.x - middle.x) + face.n.y * (mid.y - middle.y) + face.n.z * (mid.z - middle.z);
      assert.ok(away > 0, "ось " + axis + ": грань смотрит внутрь тела");
    }
  }
});

// ——— различимость силуэтов ———————————————————————————————————————————————

// Отпечаток — тот же приём, что у знаков плана и плоских изображений, только
// снимается с трёх сторон: модель раскладывается на сетку 64 × 64 спереди
// (ширина и высота), с боку (глубина и высота) и сверху (ширина и глубина). В
// клетке — буква материала того тела, которое в этой проекции ближе к глазу:
// две вещи, собранные из одинаковых кусков, но разными материалами, — тоже
// разные вещи.
//
// **Клетка уже самой узкой детали** (таск 14 сценариев, G14). Сетка была
// 16 × 16, и клетка в шестнадцатую долю габарита — пять миллиметров на
// выключателе — проглатывала щель между клавишами, когда рамку сузили до двух
// миллиметров по слову заказчика: «ВВ» снимался тем же отпечатком, что «В».
// Щель в 2 мм — это и есть то, чем двухклавишный отличается от одноклавишного
// на стене, поэтому мельче стала сетка, а не шире щель.
const PRINT_GRID = 64;

function printOf(model) {
  const rows = [];
  for (const axes of ["front", "side", "top"]) {
    for (let row = 0; row < PRINT_GRID; row += 1) {
      let line = "";
      for (let col = 0; col < PRINT_GRID; col += 1) {
        const a = (col + 0.5) / PRINT_GRID - 0.5;
        const b = (row + 0.5) / PRINT_GRID;
        let best = null;
        for (const part of model.parts) {
          const inX = a >= part.x && a <= part.x + part.width;
          const inY = a >= part.y && a <= part.y + part.depth;
          const inZ = 1 - b >= part.z && 1 - b <= part.z + part.height;
          const spanX = Math.abs(a - (part.x + part.width / 2)) <= part.width / 2;
          const spanY = Math.abs(a - (part.y + part.depth / 2)) <= part.depth / 2;
          // Лежачий цилиндр (таск 177) в проекции **поперёк своей оси** —
          // круг, и ровно этим круглое зеркало отличается от плиты на стене.
          // Вдоль оси он прямоугольник, как и всё остальное.
          // Квадратное тело (`sides: 4`, правка 2026-11-21) в той же проекции
          // — квадрат, описанный вокруг этого круга: углы у него заняты.
          const round = (ca, ra, cb, rb, pa, pb) => {
            const da = ra > 0 ? (pa - ca) / ra : 0;
            const db = rb > 0 ? (pb - cb) / rb : 0;
            if (part.sides === 4) return Math.abs(da) <= 1 && Math.abs(db) <= 1;
            return da * da + db * db <= 1;
          };
          const tubeFace = (acrossIn) =>
            round(
              part.x + part.width / 2,
              part.width / 2,
              part.z + part.height / 2,
              part.height / 2,
              acrossIn ? a : 0,
              1 - b,
            );
          // Цилиндр в проекции на свою ось шире прямоугольника не бывает,
          // поэтому для двух боковых видов хватает той же полосы.
          let hit = false;
          let depth = 0;
          if (axes === "front") {
            if (part.kind === "tube") {
              hit =
                part.axis === "y"
                  ? tubeFace(true)
                  : inX && round(part.y + part.depth / 2, part.depth / 2, part.z + part.height / 2, part.height / 2, 0, 1 - b);
            } else {
              hit = (part.kind === "cyl" ? spanX : inX) && inZ;
            }
            depth = part.y;
          } else if (axes === "side") {
            if (part.kind === "tube") {
              hit =
                part.axis === "x"
                  ? round(part.y + part.depth / 2, part.depth / 2, part.z + part.height / 2, part.height / 2, a, 1 - b)
                  : inY && round(part.x + part.width / 2, part.width / 2, part.z + part.height / 2, part.height / 2, 0, 1 - b);
            } else {
              hit = (part.kind === "cyl" ? spanY : inY) && inZ;
            }
            depth = part.x;
          } else {
            const fx = a;
            const fy = (row + 0.5) / PRINT_GRID - 0.5;
            if (part.kind === "cyl") {
              const dx = (fx - (part.x + part.width / 2)) / (part.width / 2);
              const dy = (fy - (part.y + part.depth / 2)) / (part.depth / 2);
              hit = dx * dx + dy * dy <= 1;
            } else {
              hit = fx >= part.x && fx <= part.x + part.width && fy >= part.y && fy <= part.y + part.depth;
            }
            depth = -(part.z + part.height);
          }
          if (hit && (best === null || depth < best.depth)) best = { depth, material: part.material };
        }
        line += best ? best.material[0] : ".";
      }
      rows.push(line);
    }
  }
  return rows.join("/");
}

test("две разные модели не дают один силуэт", () => {
  const prints = new Map();
  const shared = new Map();
  for (const key of objectModelKeys()) {
    const model = objectModelByKey(key);
    // Общая модель — это **одно описание под двумя ключами**, и тогда
    // одинаковый отпечаток не совпадение, а правда: стиральная и сушильная
    // машины телом не отличаются ничем, щит метки и щит чертежа — одна вещь.
    const sameAs = shared.get(model.parts);
    if (sameAs) continue;
    shared.set(model.parts, key);
    const print = printOf(model);
    assert.ok(!prints.has(print), key + " выглядит так же, как " + prints.get(print));
    prints.set(print, key);
  }
  assert.ok(prints.size >= 50, "разных моделей должно быть за полсотни: " + prints.size);
});

test("общая модель заведена одним описанием, а не двумя похожими", () => {
  // Где модель общая — там она общая по ссылке, и правка одной правит обе.
  assert.equal(bodies("washer"), bodies("dryerMachine"), "стиральная и сушильная машины");
  assert.equal(bodies("panel"), bodies("panelBox"), "щит на чертеже и щит меткой");
  // **Унитаз и общий вид «Сантехника» разведены по слову заказчика** (таск
  // 254, G396): «Унитаз сделай более детализированным, а то не совсем понятно
  // что это». С таска 162 и до таска 254 описание у них было одно, и это было
  // условием G68; теперь подробное тело досталось только унитазу, а общий вид
  // остался прежним — он `legacy` (новым им не размечают), им в чужих чертежах
  // заведены биде и прочая сантехника, и в его умолчании 700 × 400 × 400
  // сиденье с бачком не помещаются по долям.
  //
  // Чтобы «остался прежним» значило прежним, а не «похожим», тела общего вида
  // названы здесь числами: это снимок описания **до** таска 254.
  assert.notEqual(bodies("plumbing"), bodies("toilet"), "унитаз и общий вид сантехники снова одно описание");
  assert.deepEqual(
    bodies("plumbing").map((part) => [part.name, part.kind, part.x, part.y, part.z, part.width, part.depth, part.height, part.material]),
    [
      ["bowl", "cyl", -0.3, -0.5, 0, 0.6, 0.75, 0.62, "light"],
      ["cistern", "box", -0.32, 0.2, 0.3, 0.64, 0.3, 0.7, "body"],
    ],
    "тело общего вида «Сантехника» поехало — а у прежних чертежей оно обязано остаться прежним (G68)",
  );
  // А восемь точечных типов света делят модель потому, что делят изображение:
  // ключ у них один, и разводит их габарит.
  assert.equal(objectModelByKey("lamp").key, "lamp");
});

// ——— цвет ————————————————————————————————————————————————————————————————

test("материалы считаются от цвета вещи и не приносят своей краски", () => {
  const red = [209, 36, 47];
  const blue = [31, 111, 235];
  // `body` — ровно то, чем вещь рисовалась до моделей: ни одного нового цвета.
  assert.deepEqual(volumeModelRgb("body", red), red);
  const light = volumeModelRgb("light", red);
  const dark = volumeModelRgb("dark", red);
  assert.ok(light[0] + light[1] + light[2] > red[0] + red[1] + red[2], "light светлее тела");
  assert.ok(dark[0] + dark[1] + dark[2] < red[0] + red[1] + red[2], "dark темнее тела");
  // Металл и стекло почти нейтральны, но оттенок вещи в них остаётся: иначе
  // перекрашенная категория оставила бы в кадре чужие серые пятна.
  for (const material of ["metal", "glass"]) {
    const onRed = volumeModelRgb(material, red);
    const onBlue = volumeModelRgb(material, blue);
    assert.notDeepEqual(onRed, onBlue, material + " не заметил цвета вещи");
    const spread = Math.max(...onRed) - Math.min(...onRed);
    assert.ok(spread < 60, material + " слишком цветной: разброс каналов " + spread);
  }
  // Перекрасил человек категорию — поехали все пять материалов.
  for (const material of MODEL_MATERIALS) {
    assert.notDeepEqual(volumeModelRgb(material, red), volumeModelRgb(material, blue), material);
  }
});

// ——— интерпретатор: метки —————————————————————————————————————————————————

test("модель метки стоит лицом в комнату, на том же месте, где была коробка", () => {
  const stand = wallMark("Р");
  const place = volumeMarkPlacement(stand.project, stand.mark, []);
  assert.equal(place.mode, "wall", "стенд обязан поставить метку на стену, иначе он проверяет другое");
  assert.equal(place.model.key, "socket", "розетка нашла свою модель по форме знака");
  // Призмы — коробки модели: у евро-розетки (таск 15 сценариев, G18) это
  // два гнезда и рамка (контактов земли нет, G19). Круг углубления — лежачий цилиндр,
  // призмой он не бывает, и его грани сверяются ниже отдельно.
  const prisms = volumeModelPrisms(place.frame, place.model.parts);
  assert.equal(prisms.length, 3);
  // Стена северная, её наружная сторона смотрит в комнату (к большим `y`).
  // Лицо габарита — доля −0.5 по глубине; переднее тело розетки лежит на нём,
  // и ни одно тело не выходит за коробку, которая была до модели.
  const box = place.prisms[0];
  // Мерим по направлению лица: `f` габарита смотрит от лица назад, значит
  // перёд — это −`f`, и в какую сторону стены повернулась метка, тесту знать
  // незачем.
  const along = (point) => -(point.x * place.frame.f.x + point.y * place.frame.f.y);
  const ahead = (points) => Math.max(...points.map(along));
  const behind = (points) => Math.min(...points.map(along));
  const boxAhead = ahead(box.corners);
  for (const prism of prisms) {
    assert.ok(ahead(prism.corners) <= boxAhead + 0.01, "тело вышло вперёд за габарит");
    assert.ok(behind(prism.corners) >= behind(box.corners) - 0.01, "тело вышло назад за габарит");
    assert.ok(prism.bottomMm >= box.bottomMm - 0.01 && prism.topMm <= box.topMm + 0.01, "тело вышло по высоте");
  }
  // Грани лежачего цилиндра тоже внутри коробки — и по глубине, и по высоте.
  for (const face of volumeMarkFaces(place)) {
    assert.ok(ahead(face.p) <= boxAhead + 0.01 && behind(face.p) >= behind(box.corners) - 0.01, "грань вышла за габарит");
    for (const point of face.p) {
      assert.ok(point.z >= box.bottomMm - 0.01 && point.z <= box.topMm + 0.01, "грань вышла по высоте");
    }
  }
  // Перемычка — переднее тело: она ближе к комнате, чем рамка за ней, и
  // стоит ровно на лице габарита — у коробки недотяга нет.
  const earth = prisms.find((prism) => prism.name === "pinLeft");
  assert.ok(!prisms.some((prism) => prism.name === "earth"), "контактов земли в модели нет");
  const frame = prisms.find((prism) => prism.name === "frame");
  assert.ok(ahead(earth.corners) > ahead(frame.corners), "гнездо впереди рамки");
  assert.ok(boxAhead - ahead(earth.corners) < 0.01, "переднее тело стоит на лице габарита");
  const back = Math.min(...box.corners.map(along));
  assert.equal(Math.round(behind(frame.corners)), Math.round(back), "рамка коробкой упирается в задник ровно");
  // Лицо габарита — то же, на котором рисуется контур изображения: модель и
  // рисунок стоят на одной плоскости, а не спорят за неё.
  const faceAhead = -(place.face.origin.x * place.frame.f.x + place.face.origin.y * place.frame.f.y);
  assert.equal(Math.round(faceAhead), Math.round(boxAhead));
});

test("у всех граней модели хозяин — сама метка: выделяется вещь, а не одно тело", () => {
  const stand = wallMark("Р");
  const place = volumeMarkPlacement(stand.project, stand.mark, []);
  const faces = volumeMarkFaces(place);
  assert.ok(faces.length >= 10, "граней у розетки: " + faces.length);
  for (const face of faces) assert.equal(face.markId, place.markId);
  // Выделение и прицел смотрят на лицо, а лицо модель не трогает.
  assert.ok(place.face, "лицо осталось на месте");
});

// Комната как список для размещения меток в воздухе.
const roomList = (scene) => [
  {
    roomId: scene.roomId,
    pointsMm: [
      { x: -1900, y: -1400 },
      { x: 1900, y: -1400 },
      { x: 1900, y: 1400 },
      { x: -1900, y: 1400 },
    ],
    heightMm: 2700,
  },
];

test("нет модели — прежняя коробка по габариту", () => {
  const scene = roomScene();
  // Тип, заведённый человеком руками: ни имени изображения, ни формы, которой
  // изображение завели, — и это обычная жизнь, а не исключение.
  const added = addType(scene.project, {
    categoryId: scene.project.categories[0].id,
    code: "ЩЩ",
    name: "Своя вещь",
    shape: "square-grid",
  });
  // Размеры у своего типа человек задаёт сам (G192): без них вещи в объёме нет
  // вовсе — ни коробки, ни модели, — и окно честно говорит об этом строкой.
  const sizes = { length: 300, width: 400, depth: 90, heightAboveFloor: 1400 };
  let project = setTypeSizes(added.project, added.type.id, sizes).project;
  const mark = addMark(project, {
    schemeId: scene.schemeId,
    typeId: added.type.id,
    kind: "point",
    points: [planMmToFraction(project, scene.schemeId, { x: 0, y: -1000 })],
  });
  project = mark.project;
  const place = volumeMarkPlacement(project, project.marks[0], roomList(scene));
  // У формы `square-grid` изображение есть (щит), значит и модель есть —
  // лестница работает и для типа, заведённого руками, и это ровно то, чего
  // хотелось: человек получает модель, ничего про модели не зная.
  assert.equal(place.model.key, "panelBox", "своя вещь нашла модель по форме знака");
  // А вот тип, у которого формы нет вовсе: он берёт треугольник у «Климата»,
  // изображения такой формы не завели, — и вещь остаётся коробкой.
  const bare = addType(project, { categoryId: project.categories[3].id, code: "ЮЮ", name: "Без знака" });
  const bareSized = setTypeSizes(bare.project, bare.type.id, sizes).project;
  const noView = addMark(bareSized, {
    schemeId: scene.schemeId,
    typeId: bare.type.id,
    kind: "point",
    points: [planMmToFraction(bareSized, scene.schemeId, { x: 500, y: -1000 })],
  });
  const plain = volumeMarkPlacement(noView.project, noView.mark, roomList(scene));
  assert.equal(plain.view, null, "у категории «Климат» форма треугольная, изображения у неё нет");
  assert.equal(plain.model, null);
  const faces = volumeMarkFaces(plain);
  assert.equal(faces.length, 6, "прежняя коробка: четыре боковины, верх и низ");
  for (const face of faces) {
    assert.deepEqual(face.rgb, plain.bodyRgb, "коробка рисуется прежним цветом");
  }
});

test("запасной габарит и модель берутся у одного изображения", () => {
  // Стык с таском 152 (G215): у вещи без размеров габарит берётся у её
  // плоского изображения. Модель приходит оттуда же, и поэтому они сходятся —
  // в запасном габарите кондиционера не оказывается чужого кубика.
  const scene = roomScene();
  const added = addType(scene.project, {
    categoryId: scene.project.categories[3].id,
    code: "КК",
    name: "Свой кондиционер",
    shape: "circle-thermo",
  });
  const mark = addMark(added.project, {
    schemeId: scene.schemeId,
    typeId: added.type.id,
    kind: "point",
    points: [planMmToFraction(added.project, scene.schemeId, { x: 0, y: -1000 })],
  });
  const place = volumeMarkPlacement(mark.project, mark.mark, roomList(scene));
  assert.equal(place.spare, true, "размеров нет — габарит запасной");
  assert.equal(place.model.key, "conditioner", "и модель та же, что у изображения");
  // Габарит спрашивают у общего правила (G226, `markBox.js`): у этой вещи не
  // названо ни одной стороны, значит обе пришли от изображения.
  const spare = markBoxMm({ lengthMm: null, widthMm: null }, place.view);
  assert.equal(spare.from, "conditioner");
  assert.equal(spare.lengthFrom, "view");
  const prisms = volumeModelPrisms(place.frame, place.model.parts);
  assert.equal(prisms.length, 3, "корпус, панель и жалюзи");
  const xs = prisms.flatMap((prism) => prism.corners.map((point) => point.x));
  assert.equal(Math.round(Math.max(...xs) - Math.min(...xs)), spare.lengthMm, "модель заняла весь запасной габарит");
});

test("у ленты модели нет: это цепочка звеньев, а не вещь", () => {
  const place = linePlace("Л", [{ x: -1000, y: 0 }, { x: 1000, y: 0 }]);
  assert.equal(place.model, null);
  assert.equal(place.frame, null);
  assert.equal(place.kind, "line");
  assert.equal(place.repeat, null, "у ленты завёлся повтор — она перестала быть полосой");
  assert.ok(volumeMarkFaces(place).length > 0, "звенья нарисованы по-прежнему");
});

// ——— трек: повтор вдоль пути (таск 177, G275) ————————————————————————————

test("из трека торчат светильники, а лента остаётся полосой", () => {
  // Слова заказчика: «Трек изобрази не просто как полосу, а как полосу из
  // которой торчат цилиндры — отдельные точечные светильники. Иначе это
  // путается просто с лентой». Проверяется ровно эта разница: у одного и того
  // же пути у трека светильники есть, у ленты нет.
  const track = linePlace("ТР", [{ x: -900, y: 0 }, { x: 900, y: 0 }]);
  const strip = linePlace("Л", [{ x: -900, y: 0 }, { x: 900, y: 0 }]);
  assert.ok(track.repeat, "у трека нет повтора");
  assert.equal(strip.repeat, null, "у ленты появился повтор");
  // Шаг 600 на 1800 мм — три светильника, и стоят они через 600 с отступом
  // полушага от концов: −600, 0, 600.
  assert.equal(track.repeat.frames.length, 3);
  assert.deepEqual(
    track.repeat.frames.map((frame) => Math.round(frame.at.x)),
    [-600, 0, 600],
  );
  // Светильник **торчит из полосы вниз**: его низ ниже низа полосы, а верх
  // заходит внутрь — иначе донце легло бы в плоскость низа полосы.
  const prism = track.prisms[0];
  for (const frame of track.repeat.frames) {
    assert.ok(frame.bottomMm < prism.bottomMm, "светильник не свисает из полосы");
    assert.ok(frame.bottomMm + frame.heightMm > prism.bottomMm, "светильник не входит в полосу");
    assert.ok(frame.bottomMm + frame.heightMm < prism.topMm, "светильник пробил полосу насквозь");
  }
  // И грани у светильников есть, и хозяин у них — сам трек: щелчок по
  // светильнику выделяет метку.
  const faces = volumeMarkFaces(track);
  const strips = volumeMarkFaces(strip);
  assert.ok(faces.length > strips.length, "трек нарисован тем же числом граней, что лента");
  assert.ok(
    faces.every((face) => face.markId === track.markId),
    "у грани светильника чужой хозяин",
  );
});

test("на коротком отрезке остаётся один светильник, на длинном шаг растягивается", () => {
  // Короткий трек — не полоса без ничего: один светильник посередине и есть
  // ответ «чем он не лента».
  const short = linePlace("ТР", [{ x: -200, y: 0 }, { x: 200, y: 0 }]);
  assert.equal(short.repeat.frames.length, 1);
  assert.equal(Math.round(short.repeat.frames[0].at.x), 0);
  // Длинный не топит кадр: потолок — десять светильников, и шаг растягивается.
  const long = linePlace("ТР", [{ x: -1900, y: -1300 }, { x: 1900, y: -1300 }, { x: 1900, y: 1300 }]);
  assert.equal(long.repeat.frames.length, LINE_SPOT_MAX);
  // Излом пути светильники переживают: направление берётся у своей ноги, и
  // хотя бы один стоит на второй.
  assert.ok(
    long.repeat.frames.some((frame) => Math.abs(frame.u.x) < 0.001),
    "ни один светильник не встал на второй ноге пути",
  );
});

test("повтор вдоль пути считается по длине, а не по числу звеньев", () => {
  // Чистая проверка самого правила: `round(длина / шаг)`, не меньше одного и не
  // больше потолка, с отступом полушага от концов.
  const path = [{ x: 0, y: 0 }, { x: 1000, y: 0 }];
  assert.equal(volumeLineSpots(path, 600, 10).length, 2);
  assert.equal(volumeLineSpots(path, 300, 10).length, 3);
  assert.equal(volumeLineSpots(path, 5000, 10).length, 1);
  assert.equal(volumeLineSpots(path, 10, 10).length, 10);
  assert.deepEqual(
    volumeLineSpots(path, 500, 10).map((spot) => Math.round(spot.at.x)),
    [250, 750],
  );
  // Вырожденный путь светильников не даёт вовсе: ставить их некуда.
  assert.deepEqual(volumeLineSpots([{ x: 0, y: 0 }], 600, 10), []);
  assert.deepEqual(volumeLineSpots([{ x: 5, y: 5 }, { x: 5, y: 5 }], 600, 10), []);
});

test("элемент повтора держится того же предела, что модели", () => {
  for (const code of objectLineModelCodes()) {
    const repeat = objectLineModel(code);
    assert.ok(repeat.stepMm > 0, code + ": шаг не положительный");
    assert.ok(repeat.max >= 1 && repeat.max <= 16, code + ": потолок элементов " + repeat.max);
    assert.ok(repeat.parts.length <= OBJECT_MODEL_BODY_MAX, code + ": тел больше предела");
    assert.ok(
      objectModelFaceCount(repeat) * repeat.max <= OBJECT_MODEL_FACE_MAX * 4,
      code + ": повтор на метку стоит дороже четырёх вещей",
    );
    for (const part of repeat.parts) {
      assert.ok(part.name && /^[a-zA-Z][a-zA-Z0-9]*$/.test(part.name), code + ": имя тела «" + part.name + "»");
      assert.equal(part.lit, LIT_LINE_PARTS.includes(code + "." + part.name), code + "." + part.name + ": свечение");
      assert.ok(MODEL_MATERIALS.includes(part.material), code + ": материал " + part.material);
    }
  }
});

// ——— интерпретатор: вещи чертежа ——————————————————————————————————————————

test("вещь чертежа находит модель по ключу каталога, а имя — запасной путь", () => {
  const stand = objectScene("Шкаф");
  assert.equal(volumeObjectModel(stand.project, stand.object).key, "cabinet", "по имени вида");
  // Переименованный вид модели не находит: имя — единственное, что у прежней
  // вещи есть, и выдумывать за человека нечего.
  const renamed = updateSchemeObjectKind(stand.project, stand.kind.id, { name: "Пенал" }).project;
  assert.equal(volumeObjectModel(renamed, stand.object), null, "без ключа и без знакомого имени — габарит");
  // Ключ каталога живёт **у самой вещи** (таск 154) и старше любого имени:
  // переименованный вид ему не указ.
  assert.equal(volumeObjectModel(renamed, { ...stand.object, catalogKey: "fridge" }).key, "fridge");
  // А у вещи, поставленной каталогом, справочника видов нет вовсе — и модель
  // всё равно находится: она пришла из сборки, а не из объекта.
  assert.equal(
    volumeObjectModel({ ...renamed, schemeObjectKinds: [] }, { id: "x", shape: "rect", catalogKey: "bed" }).key,
    "bed",
  );
});

test("перёд вещи берётся из поворота на чертеже", () => {
  const stand = objectScene("Шкаф");
  const frame = volumeObjectFrame(stand.project, stand.schemeId, stand.object, 2700);
  // При нулевом повороте вещь смотрит вниз по листу: доля −0.5 по глубине
  // лежит на той стороне, где `y` больше.
  const front = volumeModelPrisms(frame, [{ ...bodies("cabinet")[0] }]).shift();
  const maxY = Math.max(...front.corners.map((point) => point.y));
  assert.ok(maxY > 0, "фасад смотрит вниз по листу: " + maxY);
  // Повернули на 180° — смотрит вверх, и ничего больше в описании не менялось.
  const turned = volumeObjectFrame(
    stand.project,
    stand.schemeId,
    { ...stand.object, turnDeg: 180 },
    2700,
  );
  const back = volumeModelPrisms(turned, [{ ...bodies("cabinet")[0] }]).shift();
  assert.ok(Math.min(...back.corners.map((point) => point.y)) < 0, "фасад развернулся вместе с вещью");
  // Поворот на 90° ставит ширину вдоль `y`: габарит едет за вещью целиком.
  const side = volumeObjectFrame(stand.project, stand.schemeId, { ...stand.object, turnDeg: 90 }, 2700);
  assert.equal(Math.round(side.u.x), 0);
  assert.equal(Math.round(side.u.y), 1);
});

test("колонна: модель в одно тело во весь габарит ничего в кадре не меняет", () => {
  const stand = objectScene("Колонна", { widthMm: 400, depthMm: 400, heightMm: null });
  const model = volumeObjectFaces(stand.project, stand.schemeId, stand.object, 2700);
  assert.equal(model.length, 5, "четыре боковины и верх, низ лежит на полу");
  for (const face of model) assert.deepEqual(face.rgb, VOLUME_OBJECT_RGB, "цвет вещи не изменился");
  // Грани — те же, что давала призма по габариту: сверяем по вершинам.
  const prism = volumeObjectPrisms(stand.project, stand.schemeId, stand.object, 2700);
  assert.equal(prism.length, 1);
  const corners = prism[0].corners.map((point) => Math.round(point.x) + ":" + Math.round(point.y)).sort();
  const topFace = model.find((face) => face.n.z === 1);
  assert.deepEqual(
    topFace.p.map((point) => Math.round(point.x) + ":" + Math.round(point.y)).sort(),
    corners,
    "модель стоит ровно там, где стоял габарит",
  );
  assert.equal(Math.max(...topFace.p.map((point) => point.z)), 2700, "во всю высоту помещения");
});

test("у ломаной модели нет: по ней задают полосу, а не вещь", () => {
  const scene = roomScene();
  let project = ensureSchemeObjectKinds(scene.project).project;
  const kind = schemeObjectKindsInOrder(project).find((item) => item.name === "Шкаф");
  const added = addSchemeObject(project, {
    schemeId: scene.schemeId,
    kindId: kind.id,
    shape: "polyline",
    pointsMm: [
      { x: -1500, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 1000 },
    ],
    depthMm: 600,
    heightMm: 800,
  });
  assert.equal(volumeObjectModel(added.project, added.schemeObject), null);
  assert.equal(volumeObjectFrame(added.project, added.schemeObject.schemeId, added.schemeObject, 2700), null);
  // Рисуется она по-прежнему цепочкой призм: по пять граней на звено.
  const faces = volumeObjectFaces(added.project, scene.schemeId, added.schemeObject, 2700);
  assert.equal(faces.length, 10);
});

test("модель не трогает ни занятое место, ни объект", () => {
  const stand = objectScene("Кровать", { widthMm: 1600, depthMm: 2000, heightMm: 500 });
  const before = JSON.stringify(stand.project);
  const built = volumeScene(stand.project, stand.schemeId);
  assert.equal(JSON.stringify(stand.project), before, "объект изменился — это запрещено прямо (G68)");
  // Занятое место считает габарит, а не модель: место кровати — прямоугольник
  // 1600 × 2000, а не её ножки. Препятствием оно не стало (G264): сквозь вещи
  // проходят, и в `solids` кровати нет вовсе.
  assert.equal(built.objectBoxes.filter((box) => Math.round(box.half * 2) === 1600).length, 1);
  assert.equal(built.solids.filter((solid) => Math.round(solid.half * 2) === 1600).length, 0);
  const bed = built.faces.filter((face) => face.rgb[0] !== 216 && face.rgb[0] !== 170 && face.rgb[0] !== 238);
  assert.ok(bed.length >= 15, "кровать нарисована тремя телами: " + bed.length);
});

test("цилиндр стоит к стене стороной, а не ребром", () => {
  // Восемь сторон со сдвигом на полшага: грани смотрят вперёд, назад и по
  // бокам. Без сдвига к стене было бы обращено ребро, и колонка у стены
  // казалась бы повёрнутой.
  const stand = objectScene("Сантехника", { widthMm: 400, depthMm: 600, heightMm: 800 });
  const frame = volumeObjectFrame(stand.project, stand.schemeId, stand.object, 2700);
  const bowl = volumeModelPrisms(frame, bodies("plumbing")).find((prism) => prism.name === "bowl");
  assert.equal(bowl.corners.length, MODEL_CYL_SIDES);
  const xs = bowl.corners.map((point) => Math.round(point.x));
  const pairs = xs.filter((value) => value === Math.min(...xs)).length;
  assert.equal(pairs, 2, "по бокам у цилиндра плоская грань, а не вершина");
});

test("метка в воздухе: модель висит под потолком, как висела коробка", () => {
  const scene = roomScene();
  const lamp = scene.project.markTypes.find((type) => type.code === "ЛЮ");
  const added = addMark(scene.project, {
    schemeId: scene.schemeId,
    typeId: lamp.id,
    kind: "point",
    points: [planMmToFraction(scene.project, scene.schemeId, { x: 0, y: 0 })],
  });
  const place = volumeMarkPlacement(added.project, added.mark, [
    { roomId: scene.roomId, pointsMm: [{ x: -1900, y: -1400 }, { x: 1900, y: -1400 }, { x: 1900, y: 1400 }, { x: -1900, y: 1400 }], heightMm: 2700 },
  ]);
  assert.equal(place.mode, "ceiling");
  // С таска 216 у люстры своё тело, а не общий плафон (G323).
  assert.equal(place.model.key, "chandelier");
  const prisms = volumeModelPrisms(place.frame, place.model.parts);
  const tops = prisms.map((prism) => prism.topMm);
  // Потолок 2700, и вещь висит на зазор ниже (`VOLUME_MARK_LIFT_MM`, таск
  // 211): совпавшие плоскости в кадре порядок решать не умеют.
  assert.equal(Math.max(...tops), 2700 - VOLUME_MARK_LIFT_MM, "чашка под самым потолком");
  const drop = prisms.find((prism) => prism.name === "dropLong");
  assert.equal(drop.bottomMm, 2400 - VOLUME_MARK_LIFT_MM, "длинный подвес свисает на весь выступ люстры");
  // Подвесы **разной длины** — в этом и была просьба заказчика: четыре низа,
  // и все разные.
  const bottoms = prisms.filter((prism) => prism.name.startsWith("drop")).map((prism) => prism.bottomMm);
  assert.equal(bottoms.length, 4, "подвесов не четыре");
  assert.equal(new Set(bottoms).size, 4, "подвесы одной длины — это снова шайба");
  // Плафон точечного светильника остался цилиндром: его модель люстра не
  // тронула.
  const spot = volumeModelPrisms(place.frame, objectModelByKey("lamp").parts).find((prism) => prism.name === "shade");
  assert.ok(spot.corners.length === MODEL_CYL_SIDES);
});

test("точечный светильник и люстра: разные описания и разные вещи в кадре (G323)", () => {
  // До таска 216 описание у них было **одно**, и это была объявленная вслух
  // цена общей формы знака: разводил их только габарит. Заказчик на неё и
  // указал — «люстру сделай более красивой всё-таки, а то просто шайба», — и
  // теперь у люстры своё тело. Габарит при этом разводит их по-прежнему, и
  // проверяется здесь и то и другое.
  const scene = roomScene();
  const rooms = [
    {
      roomId: scene.roomId,
      pointsMm: [{ x: -1900, y: -1400 }, { x: 1900, y: -1400 }, { x: 1900, y: 1400 }, { x: -1900, y: 1400 }],
      heightMm: 2700,
    },
  ];
  const sizeOf = (code) => {
    const type = scene.project.markTypes.find((item) => item.code === code);
    const added = addMark(scene.project, {
      schemeId: scene.schemeId,
      typeId: type.id,
      kind: "point",
      points: [planMmToFraction(scene.project, scene.schemeId, { x: 0, y: 0 })],
    });
    const place = volumeMarkPlacement(added.project, added.mark, rooms);
    const prisms = volumeModelPrisms(place.frame, place.model.parts);
    const xs = prisms.flatMap((prism) => prism.corners.map((point) => point.x));
    return {
      width: Math.round(Math.max(...xs) - Math.min(...xs)),
      drop: Math.round(2700 - Math.min(...prisms.map((prism) => prism.bottomMm))),
    };
  };
  const spot = sizeOf("Т");
  const chandelier = sizeOf("ЛЮ");
  // Свес считается от потолка, а вещь висит на зазор ниже него (таск 211) —
  // отсюда лишние два миллиметра у обоих.
  assert.equal(spot.drop, 2 + VOLUME_MARK_LIFT_MM, "точечный сидит в потолке: выступ у него нулевой");
  assert.equal(chandelier.drop, 300 + VOLUME_MARK_LIFT_MM, "люстра свисает на свой выступ");
  assert.ok(chandelier.width > spot.width * 4, "и шире впятеро: " + chandelier.width + " против " + spot.width);
  // И описания у них теперь разные: у точечного плафон, у люстры подвесы.
  assert.equal(objectModelByKey("lamp").parts[0].name, "shade");
  assert.deepEqual(
    objectModelByKey("chandelier").parts.map((part) => part.name),
    ["canopy", "dropLong", "dropMid", "dropShort", "dropTop"],
  );
  assert.deepEqual(styleOf(scene.project, scene.project.markTypes.find((item) => item.code === "Т").id).shape, "circle-cross");
});
