import { routingPresetDialog } from "./routingConnections.js";
// Справочник объекта: типы меток, категории, помещения и шаблон для новых
// объектов.
//
// Справочник у каждого объекта свой — правка типов здесь не трогает соседние
// объекты. Общим остаётся только шаблон: снимок справочника в настройках
// браузера, с которого панель объектов создаёт следующий объект; уже
// созданные остаются как были.
import { PANEL_IDS, appAllows, registerPanel, reportAppError } from "../app.js";
import { strings, text } from "../strings.js";
import { migrateDevices } from "../deviceMigrate.js";
import { markSizesSummary, openTypeSizesPicker } from "./markSizes.js";
import {
  commitDeviceServiceChange,
  deviceTypeField,
  deviceTypeRecord,
  deviceWindowTitle,
  openDeviceWindow,
} from "./deviceSettings.js";
import {
  CODE_MAX_LENGTH,
  BLOCK_MODES,
  LINE_STYLES,
  MARK_AXIS_FLAT,
  MARK_KINDS,
  MARK_KIND_COMMENT,
  SHAPE_NAMES,
  SHAPE_PALETTE,
  TYPE_CHANNELS_DEFAULT,
  TYPE_CHANNELS_MAX,
  addCategory,
  addType,
  addTypesFromCatalog,
  catalogOffer,
  categoryNameKey,
  compactNumbers,
  deleteCategory,
  deleteType,
  findCategory,
  findMark,
  colorsInUse,
  findType,
  freeColor,
  typeAxisSeat,
  typeChannels,
  typeDeviceOf,
  typeDeviceRecord,
  typeKindOf,
  typesInOrder,
  updateCategory,
  updateType,
  setTypeDevice,
  setTypeSizes,
  setTypeView,
  typeObjectView,
  typeSizes,
  typeViewName,
  typeViewOffer,
  typeViewOwn,
} from "../model.js";
import { lineStyleIcon, shapeIcon, typeIcon, typeSignIcon, typeSignPlan } from "../render.js";
import { canvasCommit } from "../canvas.js";
import { colorPickerButton } from "./colorPicker.js";
import { getSetting, setSetting } from "../store.js";
import { uiButton, uiConfirm, uiEl, uiIconButton, uiModal, uiPickCard, uiPickKeys, uiSignCell } from "./ui.js";
import { openEquipmentWindow } from "./equipment.js";
// Сетка плиток с картинками — готовый кирпич окна выбора вещи (таск 187), и
// второй её сборки в справочнике быть не должно: разойдись они, человек видел
// бы в двух окнах два разных каталога.
import { createObjectTiles, objectPickerAllGroups, objectTileIcon, objectTilesForQuery } from "./objectPicker.js";
import { objectCatalogName } from "../objectCatalog.js";
import {
  objectViewByName,
  objectViewFamily,
  OBJECT_VIEW_FAMILIES,
  OBJECT_VIEW_FAMILY_OBJECTS,
} from "../objectViews/registry.js";

export const TYPE_TEMPLATE_KEY = "typeTemplate";
const TYPES_SWATCH_SIZE = 34;
// Цвет строки, у которой категории нет: справочник без категорий — это пустой
// справочник, но рисовать знак ему всё равно чем-то нужно.
const TYPES_NO_COLOR = "#57606A";

export function typesSnapshot(project) {
  return {
    categories: project.categories.map((category) => ({
      id: category.id,
      name: category.name,
      color: category.color,
      shape: category.shape,
      lineStyle: category.lineStyle,
    })),
    markTypes: project.markTypes.map((type) => ({
      categoryId: type.categoryId,
      code: type.code,
      name: type.name,
      // Вид едет в шаблон вместе с типом: линейный тип, заведённый руками,
      // должен приезжать в новый объект линейным. Отметка `kindGuessed` —
      // нет: она про один объект и один список на правку.
      kind: typeKindOf(project, type.id),
      shape: type.shape,
      lineStyle: type.lineStyle,
      blockMode: type.blockMode,
      // Каналы едут в шаблон вместе с типом: заведя у себя «ВВ — 2 канала»,
      // пользователь ждёт их и в следующем объекте.
      channels: typeChannels(project, type.id),
      // Имя изображения — тоже (таск 218). Без него сохранённый шаблон **уносил
      // бы** картинку: новый объект создаётся из шаблона, а не из встроенного
      // справочника, и люстра в нём снова становилась бы шайбой. Выводить имя
      // по знаку здесь нельзя — у типа его тогда не было, и этим он и
      // отличается от типа, которому имя задали руками.
      view: typeObjectView(type),
      // Профиль устройства (таск 01 сценариев) — только свой, заданный руками:
      // выведенный по коду профиль выведется и в новом объекте, а поле в
      // шаблоне без нужды значило бы поле в каждом объекте из него.
      ...(typeDeviceRecord(type) ? { device: typeDeviceRecord(type) } : {}),
    })),
  };
}

// Шаблон для `createProject`: те же категории и типы, но с новыми
// идентификаторами — два объекта не должны делить ни одну запись справочника.
// Форма и режим блока сверяются со списками модели: шаблон мог быть сохранён
// давно, а неизвестное значение объект бы уже не принял.
export function typesTemplateFrom(template) {
  if (!template || !Array.isArray(template.categories) || !Array.isArray(template.markTypes)) return null;
  // Снимок, сохранённый в сборке таска 116, мог унести с собой строку
  // комментария: теперь он встроенный (G173), и второй такой же тип в новом
  // объекте поделил бы с плашками нумерацию. Категория уходит вместе с
  // последним своим типом.
  if (template.markTypes.some((type) => type.kind === MARK_KIND_COMMENT)) {
    const markTypes = template.markTypes.filter((type) => type.kind !== MARK_KIND_COMMENT);
    const used = new Set(markTypes.map((type) => type.categoryId));
    template = {
      ...template,
      markTypes,
      categories: template.categories.filter((category) => used.has(category.id)),
    };
  }
  const ids = new Map();
  // «Та же категория» — правило модели (`categoryNameKey`), одно на всю сборку.
  // Снимок мог принести и «Датчики», и «датчики»: заведи их по отдельности —
  // и объект получил бы двойника той категории, в которую общая база кладёт
  // типы, а метки двух одноимённых категорий красились бы в разные цвета.
  const byName = new Map();
  const categories = [];
  for (const category of template.categories) {
    const twin = byName.get(categoryNameKey(category.name));
    if (twin) {
      ids.set(category.id, twin);
      continue;
    }
    const id = globalThis.crypto.randomUUID();
    ids.set(category.id, id);
    byName.set(categoryNameKey(category.name), id);
    categories.push({
      id,
      name: category.name,
      color: category.color,
      shape: SHAPE_NAMES.includes(category.shape) ? category.shape : SHAPE_NAMES[0],
      lineStyle: LINE_STYLES.includes(category.lineStyle) ? category.lineStyle : LINE_STYLES[0],
      order: categories.length,
    });
  }
  const markTypes = template.markTypes
    .filter((type) => ids.has(type.categoryId))
    .map((type, index) => ({
      id: globalThis.crypto.randomUUID(),
      categoryId: ids.get(type.categoryId),
      code: type.code,
      name: type.name,
      // Шаблон мог быть сохранён до того, как у типа появился вид: неизвестное
      // значение объект бы не принял, а пустое уехало бы в него как есть.
      kind: MARK_KINDS.includes(type.kind) ? type.kind : "point",
      shape: SHAPE_NAMES.includes(type.shape) ? type.shape : null,
      lineStyle: LINE_STYLES.includes(type.lineStyle) ? type.lineStyle : null,
      blockMode: BLOCK_MODES.includes(type.blockMode) ? type.blockMode : BLOCK_MODES[0],
      // Шаблон мог быть сохранён до появления каналов — тогда их один.
      channels:
        Number.isInteger(type.channels) && type.channels >= 1 && type.channels <= TYPE_CHANNELS_MAX
          ? type.channels
          : TYPE_CHANNELS_DEFAULT,
      // Имя изображения: шаблон мог быть сохранён и до таска 218, и с именем,
      // которого в реестре больше нет. Неизвестное имя не едет — ключ, не
      // рисующий ничего, хуже отсутствия ключа.
      ...(objectViewByName(typeObjectView(type)) ? { view: typeObjectView(type) } : {}),
      // Свой профиль устройства, приведённый к словарю: шаблон мог быть
      // сохранён давно, а вид или сервис — переименован. Мусор не едет.
      ...(typeDeviceRecord(type) ? { device: typeDeviceRecord(type) } : {}),
      order: index,
    }));
  if (categories.length === 0 || markTypes.length === 0) return null;
  return { categories, markTypes };
}

// Название фигуры в строке наследования — со строчной буквы: оно продолжает
// фразу «как у категории», а не начинает свою.
function typesLowerName(name) {
  const value = String(name || "");
  return value ? value[0].toLowerCase() + value.slice(1) : value;
}

function typesShapeCell({ shape, color, active, inherit, onPick }) {
  // Клетка «как у категории» подписана прямо в сетке и занимает всю строку.
  // Пользователь: «И чем отличаются 2 первых линии?» — у категории со сплошной
  // линией и круглым знаком первые две клетки рисуют одно и то же, и одного
  // пунктирного контура вокруг мало: подсказка при наведении на этот вопрос не
  // ответила. Подпись называет и наследование, и то, что оно сейчас означает.
  const label = inherit ? text("dictionary.inheritShape", { name: typesLowerName(strings.shapes[shape] || shape) }) : null;
  return uiEl(
    "button",
    {
      class: "shapes__cell" + (active ? " is-active" : "") + (inherit ? " shapes__cell--inherit" : ""),
      type: "button",
      title: label || strings.shapes[shape] || shape,
      on: { click: onPick },
    },
    label
      ? [shapeIcon(shape, color, TYPES_SWATCH_SIZE), uiEl("span", { class: "shapes__caption", text: label })]
      : [shapeIcon(shape, color, TYPES_SWATCH_SIZE)],
  );
}

// Разделы палитры. Семьи силуэтов уже сложены в самой палитре (`SHAPE_PALETTE`),
// здесь только границы — последняя фигура каждого раздела — и ключ названия.
// Граница задана последней, а не первой фигурой: новую фигуру в середину семьи
// добавляют чаще, чем в конец, и тогда правка палитры не требует правки границ.
//
// Разделы названы по силуэту, а не по применению («Свет», «Датчики»), и это
// осознанно. Применение в названии фигуры запрещено отдельным правилом (G71):
// один и тот же знак в шаблоне стоит и на датчике, и на светильнике, а меняют
// их местами между категориями по мере надобности. Заголовок «Датчики» обещал
// бы раздел, которого нет, и через полгода врал бы. Выбирают знак не «под
// смысл», а чтобы он не повторял соседние по категории, — и тогда помогает
// ровно то, что видно глазом: круг это или квадрат.
export const SHAPE_GROUPS = [
  { key: "circles", last: "circle-cut" },
  { key: "squares", last: "square-grid" },
  { key: "angles", last: "plus" },
  { key: "rects", last: "trapezoid-bar" },
  { key: "drops", last: "dome-dot" },
];

// Палитра, разложенная по разделам, порядок — палитры. Фигура, не попавшая ни
// в один раздел (добавили в палитру, а границы поправить забыли), не теряется:
// она встаёт последней группой без заголовка — в сетке она есть, а тест на это
// краснеет.
export function shapeGroups(names = SHAPE_PALETTE) {
  const groups = [];
  let rest = [...names];
  for (const group of SHAPE_GROUPS) {
    const edge = rest.indexOf(group.last);
    if (edge < 0) continue;
    groups.push({ key: group.key, shapes: rest.slice(0, edge + 1) });
    rest = rest.slice(edge + 1);
  }
  if (rest.length > 0) groups.push({ key: null, shapes: rest });
  return groups;
}

// Выбор формы — сетка нарисованных фигур, а не список названий: обозначение
// узнают в лицо, а не по слову. Вариант «как у категории» стоит первой ячейкой
// и показывает фигуру категории с пометкой.
export function openTypesShapePicker({ shape, color, allowInherit, inheritShape }) {
  return new Promise((resolve) => {
    let modal;
    const done = (result) => {
      modal.close();
      resolve(result);
    };
    const cells = [];
    if (allowInherit) {
      cells.push(
        typesShapeCell({
          shape: inheritShape || SHAPE_PALETTE[0],
          color,
          active: !shape,
          inherit: true,
          onPick: () => done({ shape: null }),
        }),
      );
    }
    // Заголовок — обычный абзац во всю строку сетки: клавиатура его не видит,
    // и обход кнопок Tab'ом остаётся прежним.
    for (const group of shapeGroups()) {
      if (group.key) {
        cells.push(uiEl("p", { class: "shapes__head", text: strings.shapeGroups[group.key] }));
      }
      for (const name of group.shapes) {
        cells.push(
          typesShapeCell({ shape: name, color, active: shape === name, onPick: () => done({ shape: name }) }),
        );
      }
    }
    modal = uiModal({
      title: strings.dictionary.shape,
      body: uiEl("div", { class: "shapes" }, cells),
      actions: [uiButton(strings.dialog.cancel, { on: { click: () => done(null) } })],
      onCancel: () => resolve(null),
    });
    // Ширину карточки задаёт сетка: общая мера диалогов рассчитана под окна с
    // текстом, и рядом с пятью колонками фигур оставалась пустой на треть.
    if (modal.card) modal.card.classList.add("modal--fit");
  });
}

// Размеры образца начертания: в сетке выбора и в строке справочника.
// Отрезок должен быть длиннее периода самой редкой волны, иначе в клетке
// видно полгорба и выбирать не из чего.
const TYPES_LINE_CELL = { size: 30, length: 140 };
const TYPES_LINE_BUTTON = { size: 26, length: 56 };
// Значок в начале строки справочника: у точечного типа фигура, у линейного —
// образец линии. Клетка общая (`uiSignCell`, таск 233), а холсту
// нужны свои числа: сплющить отрезок до ширины фигуры нельзя — точечную линию
// от штрихпунктирной в 26px не отличить. Поэтому образец рисуется во всю
// клетку, а фигура садится в клетку той же ширины по центру.
const TYPES_BADGE = { size: 20, length: 48 };
// Значок строки окна «Добавить из общей базы»: та же пара мер и та же клетка
// постоянной ширины (`uiSignCell`), что в справочнике, — линейный тип базы
// рисуется линией, а не точкой (D31).
const TYPES_CATALOG_ICON = { size: 20, length: 44 };

function typesLineCell({ lineStyle, color, active, inherit, onPick }) {
  // Та же подпись, что у сетки фигур: у категории со сплошной линией первая и
  // вторая клетки рисуют один и тот же отрезок, и пунктирной рамки мало.
  const label = inherit
    ? text("dictionary.inheritLine", { name: typesLowerName(strings.lineStyles[lineStyle] || lineStyle) })
    : null;
  return uiEl(
    "button",
    {
      class: "lines__cell" + (active ? " is-active" : "") + (inherit ? " lines__cell--inherit" : ""),
      type: "button",
      // Название — в подсказке, а не в клетке: выбирают по изображению.
      title: label || strings.lineStyles[lineStyle] || lineStyle,
      on: { click: onPick },
    },
    label
      ? [
          lineStyleIcon(lineStyle, color, TYPES_LINE_CELL.size, TYPES_LINE_CELL.length),
          uiEl("span", { class: "lines__caption", text: label }),
        ]
      : [lineStyleIcon(lineStyle, color, TYPES_LINE_CELL.size, TYPES_LINE_CELL.length)],
  );
}

// Выбор начертания — сетка нарисованных отрезков, ровно как сетка фигур:
// пользователь просил «в таком же окне как выбор иконки… а выбираем по их
// изображению». Слово «волнистая» в клетке ничего не добавляет к волне,
// которую видно.
export function openTypesLinePicker({ lineStyle, color, allowInherit, inheritLineStyle }) {
  return new Promise((resolve) => {
    let modal;
    const done = (result) => {
      modal.close();
      resolve(result);
    };
    const cells = [];
    if (allowInherit) {
      cells.push(
        typesLineCell({
          lineStyle: inheritLineStyle || LINE_STYLES[0],
          color,
          active: !lineStyle,
          inherit: true,
          onPick: () => done({ lineStyle: null }),
        }),
      );
    }
    for (const style of LINE_STYLES) {
      cells.push(
        typesLineCell({
          lineStyle: style,
          color,
          active: lineStyle === style,
          onPick: () => done({ lineStyle: style }),
        }),
      );
    }
    modal = uiModal({
      title: strings.lineStyles.title,
      body: uiEl("div", { class: "lines" }, cells),
      actions: [uiButton(strings.dialog.cancel, { on: { click: () => done(null) } })],
      onCancel: () => resolve(null),
    });
    // Та же мера, что у сетки фигур: ширину задаёт сетка, а не общая карточка.
    if (modal.card) modal.card.classList.add("modal--fit");
  });
}

// Начертание в строке справочника: кнопка с образцом, открывающая сетку.
// Раньше здесь стоял список названий — с волной и штрихпунктиром он врал бы
// сильнее, чем помогал: словом их не отличить, а рисунком отличают сразу.
function typesLineButton({ lineStyle, color, allowInherit, inheritLineStyle, onPick }) {
  const button = uiEl(
    "button",
    {
      class: "dict__line" + (allowInherit && !lineStyle ? " dict__line--inherit" : ""),
      type: "button",
      title: lineStyle
        ? strings.lineStyles[lineStyle] || lineStyle
        : allowInherit
          ? strings.lineStyles.inherit
          : strings.lineStyles.hint,
      on: {
        click: async () => {
          const picked = await openTypesLinePicker({ lineStyle, color, allowInherit, inheritLineStyle });
          if (picked) onPick(picked.lineStyle);
        },
      },
    },
    [
      lineStyleIcon(
        lineStyle || inheritLineStyle || LINE_STYLES[0],
        color,
        TYPES_LINE_BUTTON.size,
        TYPES_LINE_BUTTON.length,
      ),
    ],
  );
  return button;
}

// ——— изображение типа (таск 218, требование G327) ——————————————————————
//
// Четвёртая сетка справочника — после формы, цвета и начертания, и устроена она
// так же: выбирают **по картинке**, а не по слову. Пятого окна выбора при этом
// не заводится: скелет берётся кирпичами `ui.js` (таск 183), а сетка плиток —
// готовым `createObjectTiles` (таск 187). Своего у этой сетки ровно одно:
// разделы.
//
// **Разделов четырнадцать, плиток восемьдесят девять**, и делятся они надвое.
// Шесть семей реестра — изображения меток (37 штук): им нужны человеческие
// имена, и они дописаны в словарь (`strings.markViews`). Восемь разделов
// каталога — вещи чертежа (52 штуки): имена и порядок у них уже есть, и берутся
// они **тем же** каталогом (`objectPickerAllGroups`), которым стоит шаг
// «Объекты» окна «Что добавить»; сужает выдачу общий `objectTilesForQuery`. Выглядит эта половина в точности как там, и это нарочно: человек
// уже знает, где у него лежит кровать.
//
// Почему вещи чертежа не спрятаны от метки: реестр один, и ключ изображения —
// он же ключ тела в объёме. Радиатор, бойлер, коллектор, вентустановка и
// полотенцесушитель — это ровно то, чем бывает метка инженерии, и спрятать их
// значило бы решить за человека, что меткой это быть не может. Цена честная:
// автомобиль и бассейн в сетке тоже стоят, но поиск сужает до раздела одним
// словом.
const TYPES_VIEW_BUTTON = 26;

// Запись плитки: ключ, имя и две пометки. Подсказка собирается здесь, чтобы
// обе половины сетки говорили о плитке одно и то же.
function typesViewEntry(key, name, { offer, used } = {}) {
  const parts = [name];
  if (key === offer) parts.push(strings.dictionary.viewOfferBadge);
  const codes = used && used.get ? used.get(key) : null;
  if (codes && codes.length > 0) parts.push(text("dictionary.viewUsedBy", { codes: codes.join(", ") }));
  return { key, name, title: parts.join(" · "), offer: key === offer };
}

/**
 * Карта «имя изображения → коды типов объекта, которые к нему приходят».
 *
 * Нужна ровно для одного: показать, что изображение **общее**. Двенадцать типов
 * света справочника делят один светильник сознательно, и выбор занятого
 * изображения ни у кого ничего не отнимает — имя живёт у типа, а не у знака.
 * Карта об этом и говорит: «сейчас у типов: Т, С, ПК…».
 */
export function typesViewsInUse(project) {
  const used = new Map();
  if (!project || !Array.isArray(project.markTypes)) return used;
  for (const type of project.markTypes) {
    const name = typeViewName(project, type.id);
    if (!name) continue;
    if (!used.has(name)) used.set(name, []);
    used.get(name).push(type.code);
  }
  return used;
}

/**
 * Разделы сетки изображений: семьи реестра, затем каталог вещей чертежа.
 *
 * `offer` — имя, которое предлагает общая база (плитка помечается пунктиром),
 * `used` — карта «имя изображения → коды типов объекта, которые к нему
 * приходят»: по ней видно, что изображение общее, и выбор его ни у кого не
 * отнимает. `key` — нынешнее изображение типа: по нему плитка горит, и по нему
 * в сетке остаётся спрятанная вещь прежней разметки.
 */
export function typeViewGroups(query, { key, offer, used } = {}) {
  const groups = [];
  const seen = new Set();
  for (const family of OBJECT_VIEW_FAMILIES) {
    if (family === OBJECT_VIEW_FAMILY_OBJECTS) continue;
    const name = strings.dictionary.viewFamilies[family] || family;
    const entries = objectViewFamily(family).map((item) =>
      typesViewEntry(item, strings.markViews[item] || item, { offer, used }),
    );
    for (const entry of entries) seen.add(entry.key);
    if (entries.length > 0) groups.push({ category: family, name, entries });
  }
  // Телевизор, полотенцесушитель и вытяжка стоят и в семье меток, и в каталоге
  // вещей (после возврата в каталог): плитка по одному ключу — одна, в семье,
  // которая идёт первой.
  for (const group of objectPickerAllGroups({ key })) {
    const entries = group.entries
      .filter((entry) => !seen.has(entry.key))
      .map((entry) => typesViewEntry(entry.key, entry.name, { offer, used }));
    if (entries.length > 0) groups.push({ ...group, entries });
  }
  // Запрос сужает **всё окно разом** (таск 230): семьи реестра и разделы
  // каталога стоят в одной сетке, и решать «нашлись имена или отвечает
  // раздел» по половинам нельзя — вышло бы два разных ответа в одном окне.
  return objectTilesForQuery(query, groups);
}

/**
 * Окно выбора изображения. Отдаёт `{view}` — имя или `null` («по знаку»); сам
 * `null` в ответе значит «закрыли, ничего не меняем».
 *
 * «По знаку» стоит кнопкой под сеткой, а не плиткой в ней: это не изображение,
 * а снятие своего имени — у знака изображения может не быть вовсе, и пустая
 * клетка в сетке обещала бы картинку, которой нет.
 */
export function openTypesViewPicker({ code, view, offer, color, used } = {}) {
  return new Promise((resolve) => {
    let modal;
    const tiles = createObjectTiles({
      key: view || null,
      color,
      strings: {
        search: strings.dictionary.viewSearch,
        searchHint: strings.dictionary.viewSearchHint,
        empty: strings.dictionary.viewEmpty,
      },
      groups: (query, options) => typeViewGroups(query, { ...options, offer, used }),
      onPick: (picked) => {
        modal.close();
        resolve({ view: picked });
      },
    });
    const body = uiEl("div", { class: "dict__viewPick" }, [
      tiles.node,
      uiEl("div", { class: "dict__viewFoot" }, [
        uiButton(strings.dictionary.viewPickShape, {
          title: strings.dictionary.viewPickShapeHint,
          on: {
            click: () => {
              modal.close();
              resolve({ view: null });
            },
          },
        }),
        uiEl("span", { class: "dict__viewHint", text: strings.dictionary.viewHint }),
      ]),
    ]);
    modal = uiPickCard({
      title: text("dictionary.viewTitle", { code }),
      body,
      // Широкая карточка — как у окна вещей: ширину внутри задаёт сетка колонок.
      wide: true,
      cancel: () => {
        modal.close();
        resolve(null);
      },
    });
    tiles.focus();
  });
}

/**
 * Кнопка изображения в строке типа: на ней нарисовано то, чем тип встанет на
 * развёртку, цветом его категории. Своего имени у типа нет — на кнопке стоит
 * выведенное по знаку и подпись «по знаку»; нет и знака с изображением — стоит
 * прочерк.
 *
 * Пунктирная пометка `is-offer` говорит, что общая база предлагает другое:
 * строка справочника — второе место, где расхождение видно (первое — панель
 * предупреждений), и пока оно не нажато, ничего не применено.
 */
function typesViewButton({ code, view, own, offer, color, used, onPick }) {
  const name = view ? strings.markViews[view] || objectCatalogName(view) || view : null;
  const hint = !view
    ? strings.dictionary.viewNoneHint
    : own
      ? text("dictionary.viewOwnHint", { name })
      : text("dictionary.viewShapeHint", { name });
  const offerName = offer ? strings.markViews[offer] || objectCatalogName(offer) || offer : null;
  return uiEl(
    "button",
    {
      class: "dict__view" + (own ? " is-own" : "") + (offer ? " is-offer" : ""),
      type: "button",
      title: offer ? hint + " · " + text("dictionary.viewOfferHint", { name: offerName }) : hint,
      on: {
        click: async () => {
          const picked = await openTypesViewPicker({ code, view, offer, color, used });
          if (picked) onPick(picked.view);
        },
      },
    },
    view
      ? [objectTileIcon(view, TYPES_VIEW_BUTTON, color)]
      : [uiEl("span", { class: "dict__viewNone", text: strings.dictionary.viewButton })],
  );
}

// Вид типа — переключатель в строке: точка или линия. Две кнопки, а не список:
// значений всего два, и от выбранного зависит, что стоит рядом, — такое
// переключают одним кликом, а не раскрытием списка.
//
// `allowSame` нужен панели предупреждений: там переключателем отвечают на
// вопрос «вид выведен, так ли он?», и подтверждение того же вида — такой же
// ответ, как смена. В справочнике нажатие на уже выбранное по-прежнему
// ничего не делает: правки без изменения там не заводят шаг отмены.
export function typesKindSwitch({ kind, onPick, allowSame = false, sameTitle = "" }) {
  const cell = (value, label, hint) => {
    const same = kind === value;
    const button = uiButton(label, {
      class: "ui-btn dict__kindItem" + (same ? " is-active" : ""),
      title: same && allowSame && sameTitle ? sameTitle : hint,
      on: { click: () => (same && !allowSame ? null : onPick(value)) },
    });
    button.setAttribute("aria-pressed", kind === value ? "true" : "false");
    return button;
  };
  return uiEl("div", { class: "dict__kind", title: strings.dictionary.kind }, [
    cell("point", strings.dictionary.kindPoint, strings.dictionary.kindPointHint),
    cell("line", strings.dictionary.kindLine, strings.dictionary.kindLineHint),
    // Клеток две, и третьей не будет. В таске 116 здесь стоял «Коммент», но
    // заказчик решил иначе (G173): «так же у других меток оставь только Точка
    // и линия». Комментарий теперь встроенный — выбирать его в справочнике
    // негде и незачем, он живёт отдельной плашкой в окне выбора типа.
  ]);
}

// Черновик строки добавления: вид и знак, выбранные до нажатия «Добавить тип».
// Поля названы как у `addType` — строка отдаёт их модели как есть, своего
// перевода между ними нет. Умолчание — точка со знаком категории: точечных
// типов в разы больше, а наследование знака и было прежним поведением нового
// типа, которому ничего не выбрали.
export function typesAddDraft(categoryId = "") {
  // Каналов у нового типа один: сколько клавиш у выключателя, знает только
  // пользователь, а умолчание гадать не должно.
  return { categoryId, kind: MARK_KINDS[0], shape: null, lineStyle: null, channels: TYPE_CHANNELS_DEFAULT };
}

// Какое поле строки добавления модель не приняла. Отказ строку больше не
// перерисовывает — набранное остаётся, — и вместо пустой строки пользователю
// нужно показать место правки: коды ловит `normalizeCode`, пустое название —
// `normalizeName`, и `error.code` разводит их. Незнакомый код — ничей: строка
// всё равно цела, а ошибка названа уведомлением.
const TYPES_ADD_ERROR_FIELDS = {
  codeRequired: "code",
  codeTooLong: "code",
  codeLetters: "code",
  codeTaken: "code",
  nameRequired: "name",
};

export function typesAddErrorField(code) {
  return TYPES_ADD_ERROR_FIELDS[code] || null;
}

// Смена вида ничего не стирает: знаки двух видов лежат в черновике порознь,
// и вернувшийся к «Точке» получает обратно свою фигуру. Так же устроен и
// заведённый тип — `updateType({kind})` не трогает ни `shape`, ни `lineStyle`;
// строка добавления не должна вести себя иначе, чем строка того же типа
// минутой позже.
export function typesDraftKind(draft, kind) {
  return MARK_KINDS.includes(kind) ? { ...draft, kind } : draft;
}

// Выбранный знак ложится в ячейку текущего вида: фигура у точечного,
// начертание у линейного. `null` — «как у категории».
export function typesDraftSign(draft, sign) {
  return draft.kind === "line" ? { ...draft, lineStyle: sign } : { ...draft, shape: sign };
}

// Чем новый тип встанет на план, пока его ещё нет. `styleOf` здесь не спросить:
// он отвечает по типу объекта, а тип появится только после «Добавить» — поэтому
// наследование разворачивается здесь, по той же цепочке «своё, иначе
// категорийное, иначе первое в палитре».
export function typesDraftStyle(draft, category) {
  return {
    kind: draft.kind,
    color: category ? category.color : TYPES_NO_COLOR,
    shape: draft.shape || (category && category.shape) || SHAPE_PALETTE[0],
    lineStyle: draft.lineStyle || (category && category.lineStyle) || LINE_STYLES[0],
  };
}

// Замена узла на месте: строка добавления перерисовывает только то, что
// зависит от выбора, — поля кода и названия остаются теми же узлами, иначе
// набранное пропадало бы вместе с фокусом при каждом переключении вида.
function typesSwap(current, next) {
  current.replaceWith(next);
  return next;
}

/**
 * Число каналов у типа — узкое числовое поле строки справочника.
 *
 * Стоит и в строке заведённого типа, и в строке добавления: колонки строк
 * заданы мерами, и поле, появившееся в одной строке из двух, развалило бы
 * выравнивание всего справочника.
 *
 * Поле видно у любого типа, а не только у выключателей: что считать
 * многоканальным, решает пользователь. У светильника оно так и останется
 * единицей, и никакого выбора канала это не включает.
 */
function typesChannelsInput({ value, onChange }) {
  return uiEl("input", {
    class: "ui-input dict__channels",
    type: "number",
    value: String(value),
    title: strings.dictionary.channelsHint,
    // Подписи у поля нет — в строке справочника её нет ни у кого, — но
    // соседняя колонка тоже число (меток этого типа), поэтому имя поля
    // объявлено хотя бы разметкой.
    attrs: { min: "1", max: String(TYPE_CHANNELS_MAX), step: "1", "aria-label": strings.dictionary.channels },
    on: { change: (event) => onChange(event.target.value) },
  });
}

function typesShapeButton({ shape, color, allowInherit, inheritShape, onPick }) {
  const button = uiEl(
    "button",
    {
      class: "dict__shape" + (allowInherit && !shape ? " dict__shape--inherit" : ""),
      type: "button",
      // В подсказке — имя того, что выбрано сейчас: у снятых с палитры фигур
      // это единственное место, где видно, как называется старое значение.
      title: shape ? strings.shapes[shape] || shape : allowInherit ? strings.shapes.inherit : strings.dictionary.shape,
      on: {
        click: async () => {
          const picked = await openTypesShapePicker({ shape, color, allowInherit, inheritShape });
          if (picked) onPick(picked.shape);
        },
      },
    },
    [shapeIcon(shape || inheritShape || SHAPE_PALETTE[0], color, 26)],
  );
  return button;
}

// Предпросмотр уплотнения: строка на обозначение, а не на метку. И старый
// номер, и новый берутся из ответа `compactNumbers` — своей нумерации у панели
// нет, иначе окно обещало бы одно, а команда делала другое. `count` показывает
// намеренный повтор: две метки Т1 останутся двумя Т1, и это видно до нажатия.
// Строки идут по новому номеру: так виден будущий ряд, а не прошлый.
export function typesCompactPreview(project, typeId) {
  const type = findType(project, typeId);
  if (!type) return { code: "", rows: [], changes: [] };
  const result = compactNumbers(project, typeId);
  const rows = new Map();
  for (const mark of project.marks) {
    if (mark.typeId !== typeId) continue;
    const after = findMark(result.project, mark.id);
    const to = after ? after.number : mark.number;
    let row = rows.get(mark.number);
    if (!row) {
      row = { from: mark.number, to, fromLabel: type.code + mark.number, toLabel: type.code + to, count: 0 };
      rows.set(mark.number, row);
    }
    row.count += 1;
  }
  return {
    code: type.code,
    rows: [...rows.values()].sort((a, b) => (a.to === b.to ? a.from - b.from : a.to - b.to)),
    changes: result.changes,
  };
}

// Подпись списка замен: по ней окно и применение договариваются, что речь об
// одном и том же. Сравниваются обозначения и число меток за каждым — ровно то,
// что пользователь видел и одобрил; правка, не трогающая номера, подпись не
// меняет и переспрашивать не заставляет.
export function typesCompactSignature(preview) {
  return [preview.code, ...preview.rows.map((row) => row.from + ">" + row.to + "*" + row.count)].join("|");
}

// Уплотнение разрушающее (ADR 003): после него распечатка на руках у монтажника
// начинает врать. Поэтому окно показывает замены целиком и говорит о цене —
// подтверждение здесь не украшение, а часть команды.
function openTypesCompactPreview(preview, { stale } = {}) {
  return new Promise((resolve) => {
    let modal;
    const done = (value) => {
      modal.close();
      resolve(value);
    };
    const rows = preview.rows.map((row) =>
      uiEl("div", { class: "compact__row" + (row.from === row.to ? " is-same" : "") }, [
        uiEl("span", { class: "compact__label", text: row.fromLabel }),
        uiEl("span", { class: "compact__arrow", text: "→" }),
        uiEl("span", { class: "compact__label", text: row.toLabel }),
        row.count > 1
          ? uiEl("span", { class: "compact__repeat", text: text("dictionary.compactRepeat", { count: row.count }) })
          : null,
      ]),
    );
    modal = uiModal({
      title: text("dictionary.compactTitle", { code: preview.code }),
      body: uiEl("div", { class: "compact" }, [
        stale ? uiEl("p", { class: "compact__warning", text: strings.dictionary.compactStale }) : null,
        uiEl("p", { class: "modal__text", text: text("dictionary.compactSummary", { count: preview.changes.length }) }),
        uiEl("div", { class: "compact__rows" }, rows),
        uiEl("p", { class: "compact__warning", text: strings.dictionary.compactWarning }),
      ]),
      actions: [
        uiButton(strings.dialog.cancel, { on: { click: () => done(false) } }),
        uiButton(strings.dictionary.compactApply, {
          class: "ui-btn ui-btn--danger",
          on: { click: () => done(true) },
        }),
      ],
      onCancel: () => resolve(false),
    });
  });
}

// Окно «Добавить из общей базы». Общая база — стандартный справочник плюс
// сохранённый шаблон: то, чего в справочнике объекта нет, но что уже описано.
// Появилось оттого, что новые типы стартового справочника (проходной
// переключатель, витая пара, датчики) не доезжали до размеченных объектов:
// единственным путём был возврат к шаблону, а он стирает правки пользователя.
//
// Что предлагать и что из этого выйдет, решает модель (`catalogOffer`): здесь
// только отметки. Значок и цвет строки — те же, что окажутся на плане, поэтому
// цвет берётся у категории объекта, когда она в нём уже есть.
export function openTypesCatalog(project, template) {
  return new Promise((resolve) => {
    const groups = catalogOffer(project, template);
    const chosen = new Set();
    const items = [];
    const heads = [];
    let modal;
    const done = (value) => {
      modal.close();
      resolve(value);
    };

    const counter = uiEl("p", { class: "modal__text" });
    const addButton = uiButton(strings.dictionary.catalogAdd, {
      class: "ui-btn ui-btn--accent",
      on: { click: () => done([...chosen]) },
    });

    // Состояние всех флажков — от одного набора отметок: галочка категории
    // ставится и снимается вместе со своими строками, а наполовину отмеченная
    // категория показывается серым квадратом, а не пустой галочкой.
    function sync() {
      for (const item of items) item.node.checked = chosen.has(item.key);
      for (const head of heads) {
        const marked = head.keys.filter((key) => chosen.has(key)).length;
        head.node.checked = marked === head.keys.length;
        head.node.indeterminate = marked > 0 && marked < head.keys.length;
      }
      counter.textContent = text("dictionary.catalogChosen", { count: chosen.size });
      addButton.disabled = chosen.size === 0;
    }

    const list = uiEl("div", { class: "catalog__rows" });
    for (const group of groups) {
      const keys = group.types.map((type) => type.key);
      const head = uiEl("input", {
        type: "checkbox",
        title: strings.dictionary.catalogAll,
        on: {
          change: () => {
            for (const key of keys) {
              if (head.checked) chosen.add(key);
              else chosen.delete(key);
            }
            sync();
          },
        },
      });
      heads.push({ node: head, keys });
      const name = uiEl("span", { text: group.category.name });
      name.style.color = group.category.color;
      list.append(
        uiEl("label", { class: "catalog__row catalog__row--group" }, [
          head,
          // Знак категории — фигура: вида у категории нет, она задаёт
          // умолчание и точечным типам, и линейным. Клетка та же, что у строк
          // типов, — иначе названия категорий и кодов стоят не в колонку.
          uiSignCell(shapeIcon(group.category.shape, group.category.color, TYPES_CATALOG_ICON.size - 2), {
            length: TYPES_CATALOG_ICON.length,
          }),
          name,
        ]),
      );
      for (const type of group.types) {
        const box = uiEl("input", {
          type: "checkbox",
          on: {
            change: () => {
              if (box.checked) chosen.add(type.key);
              else chosen.delete(type.key);
              sync();
            },
          },
        });
        items.push({ node: box, key: type.key });
        list.append(
          uiEl("label", { class: "catalog__row catalog__row--type", title: type.code + " — " + type.name }, [
            box,
            // Обозначение типа, а если своего нет — категорийное: ровно то, что
            // нарисует план. Цвет всегда категорийный, цвета у типа нет.
            //
            // Вид здесь спрашивается у самой записи, а не у `typeKindOf`: типа
            // этой строки в объекте ещё нет — её и предлагают добавить. То же
            // расхождение, что и в окне выбора (D31): линейные типы базы
            // рисовались точками, хотя их вид в записи указан.
            uiSignCell(
              typeSignIcon(
                typeSignPlan({
                  kind: type.kind,
                  shape: type.shape || group.category.shape,
                  lineStyle: type.lineStyle || group.category.lineStyle,
                  color: group.category.color,
                }),
                TYPES_CATALOG_ICON.size,
                TYPES_CATALOG_ICON.length,
              ),
              { length: TYPES_CATALOG_ICON.length },
            ),
            uiEl("span", { class: "catalog__code", text: type.code }),
            uiEl("span", { class: "catalog__name", text: type.name }),
          ]),
        );
      }
    }

    // Добавлять нечего — это ответ, а не пустое окно: кнопка на месте, и
    // строка объясняет, почему список пуст.
    const body = uiEl(
      "div",
      { class: "catalog" },
      groups.length === 0
        ? [uiEl("p", { class: "panel__empty", text: strings.dictionary.catalogEmpty })]
        : [uiEl("p", { class: "modal__text", text: strings.dictionary.catalogHint }), list, counter],
    );
    sync();
    modal = uiModal({
      title: strings.dictionary.catalogTitle,
      body,
      actions: [uiButton(strings.dialog.cancel, { on: { click: () => done(null) } }), addButton],
      onCancel: () => resolve(null),
    });
  });
}

// Список выведенных видов уехал в панель предупреждений (`panels/warnings.js`):
// модальным окном при открытии объекта он перекрывал план простынёй на
// полтора десятка строк. Отметка «разобрано» осталась там же, где была, — в
// самом объекте (`type.kindGuessed`), и уезжает вместе с файлом.

export function openTypesDictionary(api) {
  const body = uiEl("div", { class: "dict" });
  uiPickKeys(body, { cell: "catalogBrowser__editAction" });
  const editingTypes = new Set();
  const editingCategories = new Set();
  let editingProject = null;

  function project() {
    return api.getState().project;
  }

  function fail(error) {
    reportAppError(error);
    render();
  }

  // Своей перерисовки после команды не нужно: правка объекта приходит подпиской,
  // и тем же путём приходит чужая — Ctrl+Z при открытом окне.
  function commit(build, label) {
    try {
      canvasCommit(project(), build(project()), label);
    } catch (error) {
      fail(error);
    }
  }

  // Команда строки добавления. От `commit` отличается одним: неудача не зовёт
  // `render()`. Пользователь набрал код, название, выбрал вид и знак, нажал
  // «Добавить», получил «Код В уже занят» — и вся строка перерисовывалась
  // пустой. Править нужно один код, а набирать приходилось всё заново.
  //
  // Перерисовывать после отказа и нечего: объект не менялся, а строка держит
  // только черновик. Взамен ошибка называется вслух и курсор встаёт в то поле,
  // которое модель не приняла (`typesAddErrorField`).
  function commitDraft(build, label, fields = {}) {
    for (const input of Object.values(fields)) input.classList.remove("is-wrong");
    try {
      canvasCommit(project(), build(project()), label);
    } catch (error) {
      reportAppError(error);
      const input = fields[typesAddErrorField(error && error.code)];
      if (input) {
        input.classList.add("is-wrong");
        input.focus();
        input.select();
      }
    }
  }

  function categorySelect(value, onPick) {
    const select = uiEl("select", {
      class: "ui-select",
      title: strings.dictionary.category,
      on: { change: (event) => onPick(event.target.value) },
    });
    for (const category of project().categories) {
      select.append(uiEl("option", { value: category.id, text: category.name }));
    }
    select.value = value || "";
    return select;
  }

  // Уплотнение — по одному типу, как просил заказчик: тип назван явно, строкой
  // справочника, а не «весь объект разом».
  async function compactType(type) {
    let preview = typesCompactPreview(project(), type.id);
    let stale = false;
    // Пока окно висит открытым, объект могли поменять — поставить метку, вернуть
    // номера чужим Ctrl+Z. Применяем по свежему объекту (иначе уплотняли бы
    // вчерашнее состояние), но молча подменить одобренный список нельзя: если
    // замены разошлись, показываем новые и спрашиваем заново.
    for (;;) {
      if (preview.changes.length === 0) {
        api.notify(text("dictionary.compactNothing", { code: type.code }), "info");
        return;
      }
      const agreed = await openTypesCompactPreview(preview, { stale });
      if (!agreed) return;
      const fresh = typesCompactPreview(project(), type.id);
      if (typesCompactSignature(fresh) === typesCompactSignature(preview)) {
        commit((current) => compactNumbers(current, type.id).project, strings.history.compact);
        return;
      }
      preview = fresh;
      stale = true;
    }
  }

  async function removeType(type) {
    const agreed = await uiConfirm({
      title: strings.dictionary.removeTypeTitle,
      message: text("dictionary.removeTypeMessage", { code: type.code, name: type.name }),
      confirmLabel: strings.dialog.confirm,
    });
    if (!agreed) return;
    commit((current) => deleteType(current, type.id).project, strings.history.removeType);
  }

  async function removeCategory(category) {
    const agreed = await uiConfirm({
      title: strings.dictionary.removeCategoryTitle,
      message: text("dictionary.removeCategoryMessage", { name: category.name }),
      confirmLabel: strings.dialog.confirm,
    });
    if (!agreed) return;
    commit((current) => deleteCategory(current, category.id).project, strings.history.removeCategory);
  }

  /**
   * Кнопка умолчаний размеров у типа. Подпись показывает заданное — так видно
   * без открытия окна, у каких типов умолчания есть, а у каких нет.
   */
  function sizesButton(type) {
    const sizes = typeSizes(type);
    // Посадка типа — по его же умолчанию высоты над полом (таск 161,
    // `typeAxisSeat`): тип без неё даёт метки под потолком, и подписывать его
    // размеры стенными именами значило бы соврать в справочнике ровно так,
    // как врала карточка люстры. Подсказка берётся оттуда же: в ней написано,
    // чем посадка решается.
    const seat = typeAxisSeat(type);
    const summary = markSizesSummary(sizes, seat);
    const hint = seat === MARK_AXIS_FLAT ? strings.markSizes.flat.typeHint : strings.markSizes.typeHint;
    const button = uiButton(summary || strings.markSizes.typeButton, {
      class: "ui-btn dict__sizes" + (summary ? " is-set" : ""),
      // Колонка у кнопки постоянной ширины (D30), и длинная подпись в ней
      // ужимается многоточием — поэтому она же стоит в подсказке целиком:
      // числа размеров не должны пропадать из-за меры колонки.
      title: summary ? summary + " · " + hint : hint,
      on: {
        click: async () => {
          const picked = await openTypeSizesPicker(project(), type.id);
          if (!picked) return;
          commit((current) => setTypeSizes(current, type.id, picked).project, strings.history.typeSizes);
        },
      },
    });
    return button;
  }

  /**
   * Кнопка «Аксессуар» (таск 03 сценариев; слово — G13): сводка профиля типа,
   * окно правки. На телефоне окно открывается только на просмотр.
   */
  function deviceButton(type) {
    const summary = deviceTypeField(project(), type.id);
    const none = summary === strings.deviceWindow.none;
    // Подпись — сама сводка, без слова «Аксессуар»: колонка узкая, а что это
    // за колонка, говорит подсказка; сводка целиком — в ней же.
    return uiButton(summary, {
      class: "ui-btn dict__device" + (none ? "" : " is-set"),
      title: strings.deviceWindow.open + ": " + summary + " · " + strings.deviceWindow.typeHint,
      on: {
        click: async () => {
          const before = project();
          if (!before || !findType(before, type.id)) return;
          const editable = appAllows("editMarks", api.getState());
          const answer = await openDeviceWindow({
            title: deviceWindowTitle(before, { typeId: type.id }),
            hint: strings.deviceWindow.typeHint,
            profile: typeDeviceOf(before, type.id),
            channels: typeChannels(before, type.id),
            readOnly: !editable,
          });
          if (!answer || !answer.draft || !editable) return;
          try {
            if (project() !== before) throw new Error(strings.deviceServiceMapping.stale);
            if (!findType(before, type.id)) return;
            const after = setTypeDevice(before, type.id, deviceTypeRecord(answer.draft)).project;
            await commitDeviceServiceChange({ before, after, getProject: project,
              canEdit: () => appAllows("editMarks", api.getState()) && Boolean(project() && findType(project(), type.id)),
              commit: next => commit(() => next, strings.history.typeDevice),
            });
          } catch (error) {
            fail(error);
          }
        },
      },
    });
  }

  function typeRow(type, count, used) {
    if (!editingTypes.has(type.id)) {
      return uiEl("div", { class: "dict__browse" }, [
        uiSignCell(typeIcon(project(), type.id, TYPES_BADGE.size, TYPES_BADGE.length), { length: TYPES_BADGE.length }),
        uiEl("div", { class: "dict__browseInfo" }, [
          uiEl("strong", { text: type.code + " — " + type.name }),
          uiEl("span", { class: "catalogBrowser__detail", text: [
            markSizesSummary(typeSizes(type), typeAxisSeat(type)),
            text("catalogBrowser.marks", { count }),
          ].filter(Boolean).join(" · ") }),
        ]),
        uiButton(strings.catalogBrowser.edit, { class: "ui-btn catalogBrowser__editAction", on: { click: () => { editingTypes.add(type.id); render(); } } }),
      ]);
    }
    const category = findCategory(project(), type.categoryId);
    // Вид у объекта прежнего формата выведен по меткам, а не записан: читается
    // он одной функцией модели, чтобы справочник и холст не разошлись.
    const kind = typeKindOf(project(), type.id);
    // Кнопки конца строки идут своей мерой (`dict__act`), а не по ширине глифа:
    // из них складывается хвост, с которым равняется строка добавления.
    //
    // Невозможное действие видно невозможным: тип с метками не удаляется,
    // и кнопка об этом говорит до нажатия, а не после.
    const removeButton = uiIconButton("trash", {
      class: "ui-btn ui-btn--danger dict__act",
      title: count > 0 ? text("errors.typeHasMarks", { code: type.code, count }) : strings.dictionary.removeType,
      on: { click: () => removeType(type) },
    });
    removeButton.disabled = count > 0;
    // Уплотнение живёт в строке типа: тип назван, и рядом видно, скольких меток
    // команда коснётся.
    const compactButton = uiIconButton("compact", {
      class: "ui-btn dict__act",
      title:
        count > 0
          ? text("dictionary.compactHint", { code: type.code })
          : text("dictionary.compactEmpty", { code: type.code }),
      on: { click: () => compactType(type) },
    });
    compactButton.disabled = count === 0;
    // Значок строки — то, чем тип рисуется на плане: у точечного фигура,
    // у линейного отрезок его начертанием. Рисует его общий `render.typeIcon`,
    // тот же, что в окне выбора типа и на плашке выбранного (D31): здесь было
    // верно, а там нет, и расхождение жило ровно потому, что рисовальщиков
    // было три.
    const badge = uiSignCell(typeIcon(project(), type.id, TYPES_BADGE.size, TYPES_BADGE.length), {
      length: TYPES_BADGE.length,
      cell: "dict__badge",
    });
    return uiEl("div", { class: "dict__row" }, [
      badge,
      uiEl("input", {
        class: "ui-input dict__code",
        type: "text",
        value: type.code,
        title: strings.dictionary.code,
        attrs: { maxlength: String(CODE_MAX_LENGTH) },
        on: {
          change: (event) =>
            commit((current) => updateType(current, type.id, { code: event.target.value }).project, strings.history.editType),
        },
      }),
      uiEl("input", {
        class: "ui-input",
        type: "text",
        value: type.name,
        title: strings.dictionary.name,
        on: {
          change: (event) =>
            commit((current) => updateType(current, type.id, { name: event.target.value }).project, strings.history.editType),
        },
      }),
      categorySelect(type.categoryId, (categoryId) =>
        commit((current) => updateType(current, type.id, { categoryId }).project, strings.history.editType),
      ),
      typesKindSwitch({
        kind,
        onPick: (value) =>
          commit((current) => updateType(current, type.id, { kind: value }).project, strings.history.typeKind),
      }),
      // Лишнее не показывается: у точечного типа выбирается фигура, у
      // линейного — начертание. Показать оба значило бы предложить выбрать то,
      // чего на плане не будет.
      kind === "line"
        ? typesLineButton({
            lineStyle: type.lineStyle,
            color: category ? category.color : TYPES_NO_COLOR,
            allowInherit: true,
            inheritLineStyle: category ? category.lineStyle : LINE_STYLES[0],
            onPick: (lineStyle) =>
              commit((current) => updateType(current, type.id, { lineStyle }).project, strings.history.editType),
          })
        : typesShapeButton({
            shape: type.shape,
            color: category ? category.color : TYPES_NO_COLOR,
            allowInherit: true,
            inheritShape: category ? category.shape : SHAPE_PALETTE[0],
            onPick: (shape) =>
              commit((current) => updateType(current, type.id, { shape }).project, strings.history.editType),
          }),
      typesChannelsInput({
        value: typeChannels(project(), type.id),
        onChange: (value) =>
          commit((current) => updateType(current, type.id, { channels: value }).project, strings.history.editType),
      }),
      // Изображение (таск 218) — колонкой перед размерами, а не рядом со
      // знаком: знак в начале строки про план, а изображение и размеры — про
      // развёртку и объём, и читаются они вместе.
      typesViewButton({
        code: type.code,
        view: typeViewName(project(), type.id),
        own: Boolean(typeViewOwn(type)),
        offer: (typeViewOffer(project(), type.id) || {}).view || null,
        color: category ? category.color : TYPES_NO_COLOR,
        used,
        onPick: (view) =>
          commit((current) => setTypeView(current, type.id, view).project, strings.history.typeView),
      }),
      // Умолчания размеров (таск 135, G192) — кнопкой, а не тремя полями в
      // строке: строка типа и так собирает восемь полей, а числа заполняют
      // один раз на тип и потом не трогают. Окно то же, что у размеров метки.
      sizesButton(type),
      uiEl("div", { class: "selection-actions" }, [
        deviceButton(type),
        appAllows("editRouting", api.getState()) && uiButton(strings.routingConnections.preset, { on: { click: () => routingPresetDialog(api, type.id) } }),
      ]),
      uiEl("span", { class: "dict__count", text: String(count), title: strings.dictionary.marks }),
      compactButton,
      removeButton,
      uiButton(strings.catalogBrowser.finishEditing, { class: "ui-btn catalogBrowser__editAction", on: { click: () => { editingTypes.delete(type.id); render(); } } }),
    ]);
  }

  function categoryRow(category) {
    if (!editingCategories.has(category.id)) {
      return uiEl("div", { class: "dict__browse" }, [
        shapeIcon(category.shape || SHAPE_NAMES[0], category.color, TYPES_SWATCH_SIZE),
        uiEl("div", { class: "dict__browseInfo" }, [uiEl("strong", { text: category.name })]),
        uiButton(strings.catalogBrowser.edit, { class: "ui-btn catalogBrowser__editAction", on: { click: () => { editingCategories.add(category.id); render(); } } }),
      ]);
    }
    const types = project().markTypes.filter((type) => type.categoryId === category.id).length;
    // Корзина идёт общей мерой конца строки (`dict__act`), как у строки типа:
    // по ширине глифа хвост строки был несчитаемым, и строке добавления не с
    // чем было равняться.
    const removeButton = uiIconButton("trash", {
      class: "ui-btn ui-btn--danger dict__act",
      title: types > 0 ? strings.errors.categoryHasTypes : strings.dictionary.removeCategory,
      on: { click: () => removeCategory(category) },
    });
    removeButton.disabled = types > 0;
    return uiEl("div", { class: "dict__row" }, [
      colorPickerButton({
        value: category.color,
        used: colorsInUse(project(), { exceptCategoryId: category.id }),
        title: strings.dictionary.color,
        onPick: (color) =>
          commit(
            (current) => updateCategory(current, category.id, { color }).project,
            strings.history.editCategory,
          ),
      }),
      uiEl("input", {
        class: "ui-input",
        type: "text",
        value: category.name,
        title: strings.dictionary.name,
        on: {
          change: (event) =>
            commit(
              (current) => updateCategory(current, category.id, { name: event.target.value }).project,
              strings.history.editCategory,
            ),
        },
      }),
      typesShapeButton({
        shape: category.shape,
        color: category.color,
        allowInherit: false,
        onPick: (shape) =>
          commit((current) => updateCategory(current, category.id, { shape }).project, strings.history.editCategory),
      }),
      // У категории остаются оба: она задаёт умолчание и точечным своим типам,
      // и линейным, а вида у самой категории нет.
      typesLineButton({
        lineStyle: category.lineStyle || LINE_STYLES[0],
        color: category.color,
        allowInherit: false,
        onPick: (lineStyle) =>
          commit(
            (current) => updateCategory(current, category.id, { lineStyle }).project,
            strings.history.editCategory,
          ),
      }),
      removeButton,
      uiButton(strings.catalogBrowser.finishEditing, { class: "ui-btn catalogBrowser__editAction", on: { click: () => { editingCategories.delete(category.id); render(); } } }),
    ]);
  }

  // Общая база: стандартный справочник и сохранённый шаблон. Шаблон достаёт
  // панель — модель хранилища не знает. Добавление идёт одним шагом истории:
  // одна отмена возвращает весь набор. Через общий `commit` не идёт нарочно —
  // нужно знать, сколько типов добавилось на самом деле, и не ставить пустой
  // шаг истории, когда не добавилось ничего.
  async function addFromCatalog() {
    const template = await getSetting(TYPE_TEMPLATE_KEY);
    const keys = await openTypesCatalog(project(), template);
    if (!keys || keys.length === 0) return;
    try {
      const result = addTypesFromCatalog(project(), template, keys);
      if (result.types.length > 0) {
        // Общая база могла быть сохранена до перевода аксессуаров.
        canvasCommit(project(), migrateDevices(result.project).project, strings.history.addFromCatalog);
        api.notify(text("dictionary.catalogAdded", { count: result.types.length }), "success");
      }
      // Пропущенное называется вслух: строка, которую справочник не принял,
      // молча исчезнувшая из пакета, — это «добавил, а его нет».
      if (result.skipped.length > 0) {
        api.notify(
          text("dictionary.catalogSkipped", { codes: result.skipped.map((row) => row.code).join(", ") }),
          "error",
        );
      }
    } catch (error) {
      fail(error);
    }
  }

  // Строка добавления держит вид и знак сама, теми же элементами, что строка
  // заведённого типа: пользователь просил «при добавлении нового типа сразу
  // добавь переключатель точка/линия и выбор иконки или типа линии». Прежде
  // линейный тип заводился в два захода — создал строкой добавления, потом
  // переключил вид в строке созданного.
  function addTypeRow() {
    const code = uiEl("input", {
      class: "ui-input dict__code",
      type: "text",
      placeholder: strings.dictionary.codePlaceholder,
      attrs: { maxlength: String(CODE_MAX_LENGTH) },
      // Пометка «это поле не приняли» снимается с первой буквой правки:
      // красная рамка над полем, которое уже исправляют, врёт.
      on: { input: () => code.classList.remove("is-wrong") },
    });
    const name = uiEl("input", {
      class: "ui-input",
      type: "text",
      placeholder: strings.dictionary.typeNamePlaceholder,
      on: { input: () => name.classList.remove("is-wrong") },
    });
    let draft = typesAddDraft(project().categories.length > 0 ? project().categories[0].id : "");
    const category = () => findCategory(project(), draft.categoryId);

    // Значок строки — предпросмотр: то, чем новый тип встанет на план. Он же
    // показывает, во что обернулось умолчание «как у категории», до того как
    // пользователь откроет сетку знаков.
    function badgeNode() {
      // Типа в объекте ещё нет — спрашивать `typeKindOf` не о чем, вид берётся
      // у черновика. Рисует знак тот же общий проход, что и строки заведённых
      // типов.
      return uiSignCell(
        typeSignIcon(typeSignPlan(typesDraftStyle(draft, category())), TYPES_BADGE.size, TYPES_BADGE.length),
        { length: TYPES_BADGE.length, cell: "dict__badge" },
      );
    }

    function kindNode() {
      return typesKindSwitch({
        kind: draft.kind,
        onPick: (value) => {
          draft = typesDraftKind(draft, value);
          refresh();
        },
      });
    }

    // Рядом с переключателем — только нужное, как и в строке типа: фигура у
    // точечного, начертание у линейного. Вторых элементов выбора у строки
    // добавления нет — это те же `typesShapeButton` и `typesLineButton`.
    function signNode() {
      const own = category();
      const pick = (value) => {
        draft = typesDraftSign(draft, value);
        refresh();
      };
      const color = own ? own.color : TYPES_NO_COLOR;
      return draft.kind === "line"
        ? typesLineButton({
            lineStyle: draft.lineStyle,
            color,
            allowInherit: true,
            inheritLineStyle: (own && own.lineStyle) || LINE_STYLES[0],
            onPick: pick,
          })
        : typesShapeButton({
            shape: draft.shape,
            color,
            allowInherit: true,
            inheritShape: (own && own.shape) || SHAPE_PALETTE[0],
            onPick: pick,
          });
    }

    // Число каналов у новой строки: узел постоянный, `refresh` его не
    // подменяет — набранное не должно пропадать при переключении вида.
    const channels = typesChannelsInput({
      value: draft.channels,
      onChange: (value) => {
        const number = Number(String(value).trim());
        draft = { ...draft, channels: Number.isInteger(number) && number >= 1 ? number : TYPE_CHANNELS_DEFAULT };
      },
    });
    let badge = badgeNode();
    let kind = kindNode();
    let sign = signNode();
    function refresh() {
      badge = typesSwap(badge, badgeNode());
      kind = typesSwap(kind, kindNode());
      sign = typesSwap(sign, signNode());
    }

    // Черновик отдаётся модели как есть: вид и знак приезжают с типом сразу,
    // без второго захода. Сбрасывать строку руками не нужно — после команды
    // справочник перерисовывается подпиской и строит её заново; после отказа
    // (`commitDraft`) строка остаётся с набранным.
    const add = () =>
      commitDraft(
        (current) => addType(current, { ...draft, code: code.value, name: name.value }).project,
        strings.history.addType,
        { code, name },
      );
    return uiEl("div", { class: "dict__row dict__row--add" }, [
      badge,
      code,
      name,
      categorySelect(draft.categoryId, (value) => {
        draft = { ...draft, categoryId: value };
        // Знак наследуется у категории — значит смена категории меняет и то,
        // что нарисовано в строке: и предпросмотр, и цвет кнопки знака.
        refresh();
      }),
      kind,
      sign,
      channels,
      uiButton(strings.dictionary.addType, {
        class: "ui-btn ui-btn--accent dict__add",
        on: { click: add },
      }),
    ]);
  }

  // Кнопка общей базы стоит под строками добавления, как просил пользователь:
  // «а ниже кнопка добавления из общей базы». Не прячется, даже когда общая
  // база объекту уже нечего дать: исчезнувшая кнопка — это вопрос «куда она
  // делась», а не ответ.
  function catalogRow() {
    return uiEl("div", { class: "dict__row dict__row--catalog" }, [
      uiButton(strings.dictionary.addFromCatalog, {
        class: "ui-btn ui-btn--wide",
        title: strings.dictionary.addFromCatalogHint,
        on: { click: () => addFromCatalog() },
      }),
    ]);
  }

  function addCategoryRow() {
    const name = uiEl("input", {
      class: "ui-input",
      type: "text",
      placeholder: strings.dictionary.categoryNamePlaceholder,
      on: { input: () => name.classList.remove("is-wrong") },
    });
    // Цвет новой категории — незанятый цвет палитры: метки новой категории
    // должны быть видны отдельно и от соседних меток, и от заливки помещений.
    const busy = colorsInUse(project());
    let color = freeColor(busy);
    let shape = SHAPE_PALETTE[0];
    const colorButton = colorPickerButton({
      value: color,
      used: busy,
      title: strings.dictionary.color,
      onPick: (picked) => {
        color = picked;
        shapeButton.replaceChildren(shapeIcon(shape, color, 26));
      },
    });
    const shapeButton = typesShapeButton({
      shape,
      color,
      allowInherit: false,
      onPick: (picked) => {
        shape = picked || SHAPE_PALETTE[0];
        shapeButton.replaceChildren(shapeIcon(shape, color, 26));
      },
    });
    // Пустое название теряться тоже не должно — правило то же, что у строки
    // добавления типа.
    const add = () =>
      commitDraft(
        (current) => addCategory(current, { name: name.value, color, shape }).project,
        strings.history.addCategory,
        { name },
      );
    return uiEl("div", { class: "dict__row dict__row--add" }, [
      colorButton,
      name,
      shapeButton,
      // Подпись кнопки короткая, и это не экономия слов. Кнопка занимает
      // хвост строки категории — начертание и корзину, — а он считается в
      // 106 px; «Добавить категорию» набирается 158, и на этой разнице строка
      // добавления разъезжалась со строками категорий: цвет, название и знак
      // стояли не под теми же колонками. Полное «Добавить категорию» осталось
      // подсказкой и именем для экранного диктора: заголовок раздела над
      // строкой и так говорит «Добавить», а что именно — видно по самой
      // строке, где стоят цвет, название категории и её знак.
      uiButton(strings.dictionary.add, {
        class: "ui-btn ui-btn--accent dict__addCategory",
        title: strings.dictionary.addCategory,
        attrs: { "aria-label": strings.dictionary.addCategory },
        on: { click: add },
      }),
    ]);
  }

  function render() {
    const current = project();
    if (!current) {
      body.replaceChildren();
      return;
    }
    if (editingProject !== current.id) {
      editingProject = current.id;
      editingTypes.clear();
      editingCategories.clear();
    }
    const counts = new Map();
    for (const mark of current.marks) counts.set(mark.typeId, (counts.get(mark.typeId) || 0) + 1);
    // Кто к какому изображению приходит — одной картой на весь список: по ней
    // в сетке выбора видно, что изображение общее. Считается здесь, а не в
    // строке, чтобы на пятидесяти типах не считаться пятьдесят раз.
    const used = typesViewsInUse(current);
    // Заголовок колонки «Аксессуар»: в строке на кнопке стоит сводка, а слово
    // раньше жило только в подсказке. Остальные колонки опознаются по виду
    // (знак, код, название), а эта — нет. Мера — те же переменные, что у
    // кнопки и хвоста строки, поэтому заголовок стоит над своей колонкой.
    const typeRows = editingTypes.size ? [
      uiEl("div", { class: "dict__row dict__row--head", attrs: { style: "justify-content:flex-end" } }, [
        uiEl("span", {
          class: "dict__device dict__deviceHead",
          text: strings.dictionary.deviceHead,
          attrs: { style: "color:var(--panel-muted);font-size:12px" },
        }),
        uiEl("span", {
          attrs: { style: "flex:none;width:calc(var(--dict-count) + var(--dict-act) * 2 + var(--dict-gap) * 2)" },
        }),
      ]),
    ] : [];
    const shown = new Set();
    for (const { category, types } of typesInOrder(current)) {
      typeRows.push(uiEl("p", { class: "dict__group", text: category.name }));
      for (const type of types) {
        shown.add(type.id);
        typeRows.push(typeRow(type, counts.get(type.id) || 0, used));
      }
    }
    for (const type of current.markTypes) {
      if (!shown.has(type.id)) typeRows.push(typeRow(type, counts.get(type.id) || 0, used));
    }
    if (current.markTypes.length === 0) typeRows.push(uiEl("p", { class: "panel__empty", text: strings.dictionary.noTypes }));

    // Сперва весь перечень — категории, потом типы, — и только после него
    // раздел «Добавить»: пользователь просил «в справочнике после перечня
    // добавь новый заголовок — добавить». Строки добавления, стоявшие внутри
    // своих перечней, обрывали чтение списка на полпути.
    body.replaceChildren(
      uiEl("p", { class: "catalogBrowser__detail", text: strings.catalogBrowser.browseHint }),
      uiEl("h4", { class: "dict__title", text: strings.dictionary.categories }),
      ...current.categories.map((category) => categoryRow(category)),
      uiEl("h4", { class: "dict__title", text: strings.dictionary.types }),
      ...typeRows,
      uiEl("h4", { class: "dict__title", text: strings.dictionary.add }),
      addCategoryRow(),
      addTypeRow(),
      catalogRow(),
    );
  }

  render();
  // Окно живёт, пока его не закрыли, и показывает объект таким, какой он сейчас:
  // отмена чужого действия обновляет список, а не оставляет вчерашний.
  const unsubscribe = api.subscribe((state, changed) => {
    if ("project" in changed) render();
  });
  const modal = uiModal({
    title: strings.dictionary.title,
    body,
    actions: [uiButton(strings.dialog.close, { on: { click: () => close() } })],
    onCancel: () => unsubscribe(),
  });
  // Ширину карточки задаёт справочник: колонок в строке столько, что на общей
  // мере диалогов название типа ужималось до трёх букв.
  if (modal.card) modal.card.classList.add("modal--wide");
  function close() {
    unsubscribe();
    modal.close();
  }
  return { close };
}

function mountTypesPanel(host, api) {
  const { getState, notify, subscribe } = api;

  const dictionaryButton = uiButton(strings.dictionary.open, {
    class: "ui-btn ui-btn--wide",
    on: { click: () => openTypesDictionary(api) },
  });
  const equipmentButton = uiButton(strings.equipment.open, {
    class: "ui-btn ui-btn--wide",
    title: strings.equipment.title,
    on: { click: () => openEquipmentWindow(api) },
  });
  const saveButton = uiButton(strings.dictionary.saveTemplate, {
    class: "ui-btn ui-btn--wide",
    title: strings.dictionary.saveTemplateHint,
    on: { click: () => saveTemplate() },
  });
  const resetButton = uiButton(strings.dictionary.resetTemplate, {
    class: "ui-btn ui-btn--wide",
    on: { click: () => resetTemplate() },
  });
  // Кнопка возврата показывается, только когда шаблон и правда сохранён.
  resetButton.hidden = true;
  const box = uiEl("div", { class: "dict-panel" }, [dictionaryButton, equipmentButton, saveButton, resetButton]);
  host.replaceChildren(box);

  async function saveTemplate() {
    const state = getState();
    if (!state.project) return;
    await setSetting(TYPE_TEMPLATE_KEY, typesSnapshot(state.project));
    notify(strings.dictionary.templateSaved, "success");
    syncButtons();
  }

  async function resetTemplate() {
    await setSetting(TYPE_TEMPLATE_KEY, null);
    notify(strings.dictionary.templateReset, "success");
    syncButtons();
  }

  async function syncButtons() {
    const template = await getSetting(TYPE_TEMPLATE_KEY);
    resetButton.hidden = !template;
    const state = getState();
    // Справочник типов — своё умение (`dictionary`): на странице просмотра его
    // нет вовсе, коды типов заказчику читать незачем.
    box.hidden = !appAllows("dictionary", state);
    dictionaryButton.disabled = !state.project;
    equipmentButton.disabled = !state.project;
    saveButton.disabled = !state.project;
  }

  subscribe((state, changed) => {
    if ("project" in changed) syncButtons();
  });
  syncButtons();
}

registerPanel(PANEL_IDS.properties, mountTypesPanel);
