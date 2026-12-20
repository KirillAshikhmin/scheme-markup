import { drawingSelectionInRect, drawingSelectionSubjects, drawingSelectionToggle, drawingSelectionKey, drawingSelectionPolygons, drawingSelectionProperties } from "../drawingSelection.js";
import { markSelectionBox } from "../markSelection.js";
import { wallBodyGeometry } from "../wallBodyGeometry.js";
import {mountingDetachMessage} from "../mountingPresentation.js";
import {effectiveSchemeObject} from "../model.js";
import {openMountingEditor} from "./mounting.js";
// Мастерская чертежа: окно, в котором у схемы появляются **стены**.
//
// Третий этап требования G174 (разбор — таск 122, модель — таск 123, ADR 008).
// Слова заказчика: «В окне со схемой дома (где обрезка) её реализуем. Само окно
// делаем побольше, что бы удобнее было, реализуем слои, подложка — картинка,
// которую загрузили (но можно создавать схему без подложки), сетка сверху для
// помощи отрисовки и, текущими уже имеющимися инструментами сверху по слоям
// рисуем все стены с указанием толщины и общая высота помещения задаётся».
//
// **Это не то окно, где правится подложка.** Прежнее окно (`openPlanEditor`)
// после G175 живёт только там, где картинка **приходит**: оно работает с
// `blob`, которого в объекте ещё нет, и закрывается «Готово», отдавая файл
// вызывающему. Мастерская, наоборот, правит уже сохранённую схему и пишет в
// объект через `canvasCommit` на каждом действии — кнопки «Готово» у неё нет и
// быть не может. Поэтому это отдельное окно, а не то же самое, увеличенное.
//
// ——— две системы координат ———
//
// Чертёж живёт в **целых миллиметрах** (ADR 008), разметка — в долях плана
// (ADR 002). В этом окне всё, что видно, пересчитывается из миллиметров, и
// переход между системами устроен так, что второй геометрии не заводится:
//
//   `WORKSHOP_UNIT` — «схема», у которой пиксель плана равен миллиметру. С ней
//   `render.planToScreen`, `render.screenToPlan` и — главное — `render.draftSnap`
//   работают по миллиметрам без единой своей строки арифметики. Магнит углов
//   кратно 15° и направляющие по вершинам цепочки у мастерской поэтому **те
//   самые**, что на холсте, а не вторые такие же.
//
// Подложка же рисуется одним преобразованием холста (`workshopPlanPointScreen`
// — его чистая половина), и согласие этого преобразования с моделью проверяется
// тестом против `planFractionToMm`: угадывать мост между системами нельзя.
//
// ——— начало координат: три случая, и ни один не молчит ———
//
//   1. **Подложка есть и откалибрована.** Привязка (`scheme.origin`) ставится в
//      **середину подложки** и едет тем же шагом истории, что первая стена.
//      Почему середина: это единственная точка, которая существует **до** того,
//      как человек куда-то показал, — значит ни одна координата не зависит от
//      того, с какого угла он начал обводить. Заодно числа остаются малыми в обе
//      стороны (±6 м у плана на 12 м, а не 0…12000), а модель отрицательные
//      координаты допускает нарочно.
//   2. **Подложка есть, калибровки нет.** Подложку под **чертёж** не положить —
//      и это не решение, а арифметика: без пикселей на метр `planMmToFraction`
//      отвечает `null`, миллиметру не от чего считаться. Обводить картинку, под
//      которой нет метров, поэтому нечем: не на что опереть ни одну стену.
//      Рисовать по сетке, от размеров, при этом никто не мешает.
//
//      Раньше здесь стояло и второе, более сильное: «на глаз нарисовать и
//      потом откалибровать нельзя, потому что миллиметры нарисованных стен за
//      калибровкой не идут». **С таска 134 идут** — по выбору человека
//      (`canvasCommitScale` спрашивает, `model.scaleDrawing` пересчитывает).
//      Ошибся с масштабом — откалибровал заново, ответил «пересчитать», и
//      чертёж снова лёг на план. Отказ от пересчёта оставляет чертёж как был:
//      нарисованный по сетке от размеров верен сам по себе.
//
//      **Задать масштаб — дело плана, а не чертежа** (G227, таск 153). Своего
//      занятия «Масштаб» у чертежа больше нет: заказчик убрал его как дубль —
//      «Масштаб убери, он в Схемах есть». Слой подложки в чертеже при этом
//      по-прежнему гаснет, но рядом с ним стоит кнопка, которая показывает
//      план и начинает на нём калибровку (`canvasStartScale`) — ту же самую,
//      что и строка схемы. Задали масштаб — вернулись в чертёж, и подложка в
//      поле зажглась.
//   3. **Подложки нет вовсе.** Привязки не бывает — привязывать не к чему, поле
//      не появляется. Чертёж сам себе план: размер берётся из `drawingBoundsMm`,
//      а у пустой схемы окно показывает лист `WORKSHOP_EMPTY_MM` вокруг нуля —
//      иначе первую вершину пришлось бы ставить в бесконечность.
//
// ——— G68 ———
//
// Окно ничего не пишет, пока человек не нарисовал: открыть и закрыть мастерскую
// у объекта без чертежа — ноль правок, ноль шагов истории, ноль новых полей в
// `project.json`. Пустые списки в объект не попадают: их не кладёт ни одна
// функция модели чертежа.
import {
  cancelFrame,
  ELEVATION_GROW_SETTING,
  ELEVATION_VIEWS_SETTING,
  PANEL_IDS,
  registerPanel,
  reportAppError,
  scheduleFrame,
  SCREEN_DEFAULT,
  SECTION_IDS,
  screenMode,
  setObjectHidden,
  setScreen,
  setSectionBadge,
} from "../app.js";
import { setSetting } from "../store.js";
import { strings, text } from "../strings.js";
import {
  DRAWING_MM_MAX,
  GRID_STEP_DEFAULT_MM,
  OPENING_HINGES,
  OPENING_KINDS,
  OPENING_KIND_DEFAULT,
  OPENING_SWINGS,
  PLAN_SCALE_SHORT_SHARE,
  WALL_THICKNESS_MM_MAX,
  MARK_DIMENSION_MAX,
  addOutline,
  addOutlineSlope,
  deleteOutlineSlope,
  outlineAtPoint,
  outlineSlopes,
  outlinesInOrder,
  planMmToFraction,
  updateOutlineSlope,
  wallHeightShownMm,
  addOpening,
  addSchemeObject,
  addWall,
  deleteOpening,
  deleteSchemeObject,
  deleteWall,
  drawingBoundsMm,
  drawingHeightMm,
  drawingMmValue,
  drawingOffsetMm,
  drawingPositiveMm,
  findOpening,
  findOutline,
  findRoom,
  findScheme,
  findSchemeObject,
  findWall,
  formatMeters,
  gridStepOf,
  openingCanGlaze,
  openingDoorStates,
  openingDoorStep,
  openingGlazed,
  openingHasLeaf,
  openingKindBase,
  openingTitle,
  openingsInWall,
  planFractionToMm,
  planHasScale,
  planOriginOf,
  planPixelsPerMeter,
  planSizeMeters,
  resizeSchemePlan,
  roomsInOrder,
  schemeAnchorOf,
  schemeAnchorOriginMm,
  schemeGuides,
  schemeObjectCorners,
  schemeObjectKeyOf,
  schemeObjectMountOf,
  schemeObjectNameOf,
  schemeObjectTopMm,
  schemeObjectTurnDeg,
  schemeObjectsOnScheme,
  segmentDistanceMm,
  setPlanOrigin,
  setPlanScale,
  setRoomWallHeight,
  setSchemeAnchor,
  setSchemeWallHeight,
  moveDrawingSelection,
  updateDrawingSelection,
  deleteDrawingSelection,
  setWallHeight,
  setWallLength,
  setWallThickness,
  setWallThicknessAnchor,
  wallThicknessAnchorOf,
  setWallGlass,
  setWallPaint,
  moveSchemeObject,
  moveOutlinePoint,
  insertOutlinePoint,
  removeOutlinePoint,
  splitWall,
  updateOpening,
  updateSchemeObject,
  updateWall,
  WALL_PAINT_SIDES,
  WALL_SPLIT_MIN_MM,
  rgbToHex,
  wallHeightInheritedMm,
  wallHeightValueMm,
  wallCornerTargets,
  wallLengthMm,
  wallName,
  wallOwnHeightMm,
  wallGlassOf,
  wallPaintOf,
  SCHEME_OBJECT_COLOR_PARTS,
  schemeObjectColors,
  setSchemeObjectColor,
  wallRoomId,
  wallSplitStops,
  wallVectors,
  wallsOnScheme,
  COMMENT_TYPE_ID,
  labelOf,
  markOfObject,
} from "../model.js";
import { slopeArea, slopeCovers } from "../slopes.js";
import { roomTraceAt } from "../roomTrace.js";
import { slopeContourPatch, slopeContourSimple } from "../slopeEditing.js";
import {
  CANVAS_FRESH_VERTEX_MS,
  CANVAS_WALL_PICK_PX,
  canvasDragSlop,
  canvasRedoStep,
  canvasStartScale,
  canvasUndoStep,
  canvasCommit,
  canvasRoomTraceSaid,
  CANVAS_MODE_ROOM_TRACE,
  canvasObjectDeviceDrop,
  canvasObjectDeviceMake,
} from "../canvas.js";
import {
  MEASURE_COLOR,
  measureAdd,
  measureAim,
  measureDrawingLines,
  measureDropAll,
  measureEnds,
  measureKeyOf,
} from "../measure.js";
import { GESTURE_CLOSE_MIN, gestureDraftClick, gestureDraftEnd, gestureDraftStep, gestureMeasureFree } from "../gestures.js";
import { createPlanNav } from "../planNav.js";
import {
  DRAWING_ACTIVE,
  DRAWING_EDGE,
  DRAWING_BAD,
  DRAWING_GHOST_ALPHA,
  DRAWING_GHOST_DASH,
  SNAP_STEP_DEG,
  DRAWING_OBJECT,
  DRAWING_PAPER,
  LABEL_TURN_RADIUS,
  GUIDE_STRIP_PX,
  cursorFor,
  drawDrawing,
  drawOutlines,
  drawDrawingGrid,
  drawDrawingGuides,
  drawDrawingObject,
  drawDrawingOpening,
  drawGuideStrip,
  drawLabelTurn,
  drawingDoorLeaf,
  drawingHitObject,
  drawingOpeningSpan,
  drawingUnitBridge,
  DRAFT_ANGLE_MIN_PX,
  draftSnap,
  drawDraftAngle,
  drawDraftGuides,
  drawFont,
  drawMeasure,
  drawPathHandles,
  drawSnapCorner,
  hitPathHandle,
  pathEditHandles,
  pathVertexHandles,
  samePathHandle,
  planToScreen,
  screenToPlan,
  snapSegment,
} from "../render.js";
import {
  uiApply,
  uiButton,
  uiConfirm,
  uiDialogDepth,
  uiEl,
  uiBadLine,
  uiField,
  uiFieldTarget,
  uiIcon,
  uiMarkBad,
  uiModal,
  uiNumber,
  uiTypingTarget,
} from "./ui.js";
// Прокрутка колонки одна на всю колонку (таск 194): кто прокручивается,
// сколько кадра закрыто накладкой и какова рейка заголовков — общий счёт.
import { panelCover, panelRailInset, panelScrollBox } from "./rail.js";
import {
  objectCatalogDefaults,
  objectCatalogEntry,
  objectCatalogKeyByName,
} from "../objectCatalog.js";
import { OBJECT_STAIR_MIRRORED } from "../objectModels/stairs.js";
import { openingCatalogDefaults } from "../openingCatalog.js";
import { objectTileIcon, openObjectPicker } from "./objectPicker.js";
import { openTypePicker } from "./typePicker.js";
import { openOpeningPicker, openingTileIcon } from "./openingPicker.js";
import { drawPickerHint, drawPickerName, drawPickerNote, openDrawPicker } from "./drawPicker.js";
import { createElevationStrip, elevationPlace } from "./elevation.js";
import { screenPlaceOf, screenPlaceSet } from "../screenPlace.js";
import { createFieldPlate } from "./plate.js";
import { colorPaintField } from "./colorPicker.js";
import { VOLUME_OBJECT_RGB, VOLUME_WALL_RGB } from "../volume.js";

// «Схема», у которой один пиксель плана — один миллиметр чертежа. Через неё
// мастерская зовёт готовую геометрию `render.js`: `zoom` становится «пикселей
// экрана на миллиметр», и пороги притяжки, заданные в пикселях экрана, остаются
// теми же, что на холсте.
export const WORKSHOP_UNIT = { width: 1, height: 1 };

// Привязка чертежа к подложке ставится в середину плана — см. случай 1 выше.
export const WORKSHOP_ORIGIN_AT = { x: 0.5, y: 0.5 };

// Шаги сетки: от десяти миллиметров для точной правки до двух метров.
//
// Выбранный шаг **лежит в объекте** (таск 175, G258) — его хозяин
// `model.gridStepOf`/`setGridStep`, а умолчание `model.GRID_STEP_DEFAULT_MM`
// (сто миллиметров, слово заказчика). Своего числа у окна нет: разойдись они —
// список предлагал бы один шаг, а сетка рисовалась бы другим.
export const WORKSHOP_GRID_STEPS_MM = [10, 50, 100, 200, 250, 500, 1000, 2000];

/**
 * Что стоит в списке шагов при этом значении: обычные шаги, а чужое число —
 * ещё и само (G68). Объект, которому шаг правили руками в файле, не должен
 * молча получить соседний: список показывает его своим пунктом, и сетка
 * остаётся той, в которой чертили.
 */
export function workshopGridOptions(stepMm) {
  const step = Number(stepMm) || 0;
  if (!(step > 0) || WORKSHOP_GRID_STEPS_MM.includes(step)) return [...WORKSHOP_GRID_STEPS_MM];
  return [...WORKSHOP_GRID_STEPS_MM, step].sort((first, second) => first - second);
}

// ——— «Без сетки» — пункт в списке шагов (таск 193, G293) ——————————————————
//
// Слова заказчика: «вместо галки сделай просто пункт в Шаге - Без сетки».
// Отдельной отметки показа сетки не осталось.
//
// **Где это живёт.** Шаг — в объекте (G258), а «Без сетки» — в настройках
// браузера, там же, где подложка и чертёж (`app.GRID_SETTING`). Нулём в объекте
// это выразить было нельзя: вид — не свойство квартиры, и, уехав в файл, он
// пришёл бы к напарнику вместе с проектом (G68). Поэтому и значение пункта не
// число: ноль в списке читался бы шагом, которого не бывает, а в объект от
// выбора «Без сетки» не пишется ничего — старый файл со своим шагом
// открывается и упаковывается как прежде.
export const WORKSHOP_GRID_OFF = "off";

/** Что стоит в списке шагов при этих настройках: «Без сетки» или шаг числом. */
export function workshopGridValue(shown, stepMm) {
  if (shown === false) return WORKSHOP_GRID_OFF;
  const step = Number(stepMm) || 0;
  return step > 0 ? String(step) : WORKSHOP_GRID_OFF;
}

/**
 * Что выбрали в списке: `{shown: false}` — «Без сетки», `{shown: true, stepMm}`
 * — шаг. `null` — негодное значение: список своего шага не придумывает, иначе
 * опечатка в разметке молча сменила бы сетку в объекте.
 */
export function workshopGridChoice(value) {
  if (value === WORKSHOP_GRID_OFF) return { shown: false };
  const step = Number(value);
  return step > 0 ? { shown: true, stepMm: step } : null;
}

// Как часто рисуются линии сетки и каким кратным шагом — у общего слоя
// (`render.gridDrawStepMm`): с таска 193 сетку рисуют оба поля, и своей меры у
// мастерской больше нет.

// Толщина новых стен. Сто миллиметров — перегородка, самая частая стена в
// квартире; несущую человек задаёт сам.
export const WORKSHOP_THICKNESS_DEFAULT_MM = 100;

// Лист пустой схемы: двенадцать метров по широкой стороне. Столько у квартиры
// по фасаду, и первая вершина попадает на лист, а не в бесконечность.
export const WORKSHOP_EMPTY_MM = { widthMm: 12000, heightMm: 9000 };

// Масштаб окна — пиксели экрана на миллиметр. Снизу: километровый план в окне
// на 700 точек. Сверху: миллиметр в полтора сантиметра экрана — дальше
// увеличивать нечего, координаты и так целые.
export const WORKSHOP_ZOOM_MIN = 0.0007;
export const WORKSHOP_ZOOM_MAX = 1.5;

// ——— чего в чертеже больше нет (G227, таск 153) ————————————————————————
//
// Заказчик, посмотрев режим живьём: «Кнопки + − и вписать дублируются, есть в
// нижнем блоке с интерфейсом… Так же кнопка Развёртка… дублируется в блоке
// интерфейса. И Масштаб убери, он в Схемах есть».
//
// Поэтому из чертежа ушли три вещи, и ни одна из них не пропала:
//
//   **масштаб окна** («−», «+», «Вписать») — он в «Интерфейсе проекта», в той
//     же левой колонке ниже, и теперь работает на то поле, которое на экране;
//   **развёртка** — полоса выезжает по выделенной стене, как на плане, а
//     показывать её или нет, решает галка «Развёртка выделенной стены» там же,
//     в «Интерфейсе проекта»;
//   **калибровка масштаба плана** — она в строке схемы, в разделе «Схемы»
//     («Масштаб: план …»), и кнопка в слоях чертежа ведёт ровно туда же.
//
// Занятия внутри остались два: выделение и добавление.

/**
 * **Два уровня вместо ряда занятий** (таск 133, G184). Слова заказчика:
 * «рисую стены, а как мне выбрать текущую, поправить её или удалить. Нужен
 * выбор режима — выбор или добавление как для меток».
 *
 * Ряд из пяти кнопок отвечал сразу на два вопроса — «чем я занят» и «что
 * рисую», — и первый в нём терялся: «Правку» заказчик просто не нашёл среди
 * «Стен», «Проёмов» и «Объектов». Теперь вопроса два и уровня два:
 *
 *   режим — выделение, добавление, масштаб, развёртка;
 *   что добавляем — стены, проёмы, объекты (только в добавлении).
 *
 * Внутри окна всё по-прежнему решает **одно** поле `tool`: мода и «что
 * добавляем» — это его два взгляда, а не второе состояние рядом. Заведи их
 * врозь — и нашлась бы пара «режим добавления, а добавляем ничего».
 */
export const WORKSHOP_MODES = ["select", "add"];
export const WORKSHOP_ADDING = ["walls", "openings", "objects"];

/** Каким режимом читается занятие. Обратное — `workshopToolOf`. */
export function workshopModeOf(tool) {
  if (tool === "edit") return "select";
  return "add";
}

/**
 * Каким занятием оборачивается выбор режима. `adding` — что добавляли в
 * прошлый раз: вернулись в добавление — вернулись к тому же, чем рисовали,
 * а не к стенам через раз.
 */
export function workshopToolOf(mode, adding) {
  if (mode === "add") return WORKSHOP_ADDING.includes(adding) ? adding : "walls";
  return "edit";
}

/**
 * **Один ответ на негодное число** (находка 9 разбора механик): разобрать
 * набранное **полем за полем** правилами модели и сказать, какое из полей не
 * понравилось.
 *
 * Своего разбора здесь быть не должно, и в этом вся находка: колонка писала
 * `Number(objectWidth.value)` и `Number(objectTurn.value) || 0`, и «абв»
 * превращалось в ноль **молча**. Отказ модели, если он всё же случался,
 * показывался плашкой в углу экрана, а поле тихо откатывалось на прежнее
 * число — человек смотрел на поле, а ответ ему давали в другом месте, и
 * набранное пропадало.
 *
 * `fields` — `[{input, parse}]`, где `parse` — модельная дверь
 * (`drawingPositiveMm`, `drawingOffsetMm`, `drawingHeightMm`,
 * `schemeObjectTurnDeg`). Отвечает `{values, bad}`: `values` — разобранное по
 * ключам, `bad` — `[{input, message}]` в порядке полей.
 *
 * Чистая и вынесена наружу: правило, записанное внутри обработчика, не
 * проверяется ничем — а проверять тут надо как раз «ноль из «абв» больше не
 * выходит».
 */
export function workshopParseFields(fields) {
  const values = {};
  const bad = [];
  for (const field of fields || []) {
    if (!field) continue;
    try {
      values[field.key] = field.parse(field.value);
    } catch (error) {
      values[field.key] = null;
      bad.push({ input: field.input, message: error && error.message ? error.message : String(error) });
    }
  }
  return { values, bad };
}

/**
 * **Выделенная стена — одна на план и на чертёж** (находка 13 разбора
 * механик). Связь была односторонней: чертёж писал `selectedWallId` в состояние
 * сеанса, а обратно не читал. Выделил стену на плане, перешёл в «Чертёж» —
 * колонка говорила «Стена не выделена», полосы развёртки не было, и стену
 * приходилось искать мышью заново. Снял полосу крестиком, не выходя из
 * чертежа, — колонка по-прежнему считала стену выделенной.
 *
 * Отвечает, что делать поверхности:
 *
 *   `null` — ничего: выделенное и так совпадает с общим;
 *   `"clear"` — снять выделение (общее опустело);
 *   `"select"` — выделить `wantId`, и если занятие не «Выделение», сперва
 *     перевести туда (`mode: true`). Выделенное живёт только в «Выделении»:
 *     `setTool` снимает его нарочно — иначе поля стены перебивали бы
 *     умолчания проёма, за которым человек и переключился.
 *
 * Чужой схемы стена не подхватывается: `selectedWallId` сеансовый, а выделять
 * здесь можно только то, что лежит на этом листе.
 *
 * Чистая и вынесена наружу по той же причине, что лесенка Esc: правило,
 * записанное внутри подписки, не проверяется ничем.
 */
export function workshopWallAdopt({ wantId, haveId, onScheme, tool } = {}) {
  const want = wantId || null;
  const have = haveId || null;
  if (want === have) return null;
  if (!want) return have ? { kind: "clear" } : null;
  if (!onScheme) return null;
  return { kind: "select", id: want, mode: tool !== "edit" };
}

/**
 * Что снимет `Esc` — **лесенка чертежа**, и она же лесенка плана (таск 176,
 * G260). Слова заказчика: «По Esc должно отменяться добавление объекта, как и
 * метки».
 *
 * На холсте Esc идёт сверху вниз по тому, что человек успел набрать: начатая
 * ломаная, потом правка пути, потом выделение, и только последним — сам режим
 * добавления (`canvasKeyDown`). В чертеже этой лесенки не хватало одной, самой
 * нижней ступени: черновик снимался, выделение снималось, а занятие оставалось
 * добавлением — и следующий клик по полю ставил ещё одну вещь, хотя человек
 * уже дважды сказал «нет».
 *
 *   `draft` — начатая цепочка, полоса или контур: снимается **без записи**.
 *     Esc это отказ, а не «дочерти» (тем занята смена занятия, `settleDraft`);
 *   `selection` — выделенное: пока вещь выделена, вокруг неё ручки, и они
 *     отбирают клик у соседней;
 *   `mode` — само добавление: занятие возвращается к правке.
 *
 * Чистая и вынесена наружу затем, что порядок ступеней — это всё правило
 * целиком: разойдись он с холстом, одна и та же клавиша делала бы на двух
 * поверхностях разное.
 */
export function workshopEscStep({ anchorPick, splitPick, draft, selected, mode } = {}) {
  // Ожидание места деления стены — та же верхняя ступень, что точка привязки:
  // пришло последним, снимается первым, а выделение стены остаётся.
  if (splitPick) return "split";
  // Ожидание щелчка по точке привязки — верхняя ступень (таск 208): оно
  // пришло последним и снимается первым, как черновик снимается раньше
  // выделения. Черновика при этом под ним не бывает — `startAnchorPick`
  // решает его судьбу словами (`workshopDraftFate`) до того, как начать ждать.
  if (anchorPick) return "anchor";
  if (draft) return "draft";
  if (selected) return "selection";
  // Режимов у окна ровно два (`WORKSHOP_MODES`), и спрашивается именно
  // добавление, а не «всё, что не правка»: на незнакомом слове Esc обязан
  // промолчать, а не переключать занятие наугад.
  return mode === "add" ? "mode" : null;
}

// Пороги попадания в пикселях экрана, как у холста: иначе на разном масштабе
// всё ведёт себя по-разному. Вершина ловится шире тела стены — ею правят, и
// это своя мерка чертежа. А промах по стене прощается тот же, что на плане:
// число берётся у холста, а не повторяется здесь (таск 173).
export const WORKSHOP_VERTEX_PX = 9;
export const WORKSHOP_WALL_PX = CANVAS_WALL_PICK_PX;

/**
 * Поехала ли рука: мерка **холстовая**, и у пальца она своя (`canvasDragSlop`).
 *
 * Своего числа у чертежа больше нет. Стояло одно на мышь и палец разом — три
 * точки, — а комментарий над ним говорил именно про палец. На планшете,
 * рабочем месте заказчика, тап по стене уезжает на четыре точки: по мышиной
 * мерке он оказывался перетаскиванием, стена ехала, и в историю падал шаг
 * «перенос стены». При масштабе 0,1 пикселя на миллиметр это сорок
 * миллиметров. У холста мерки разведены давно, и причина там названа: «тап по
 * метке на планшете уезжает на несколько точек, и по мышиной мерке в три
 * точки он почти всегда оказывался бы панорамой».
 *
 * `gesture` — начало жеста: `{x, y}` и `touch` у пальца; `at` — где рука
 * сейчас. Сравнение то же, что на холсте: сдвиг **больше** мерки — поехал.
 */
export function workshopHandMoved(gesture, at) {
  if (!gesture || !at) return false;
  const shift = Math.hypot(Number(at.x) - Number(gesture.x), Number(at.y) - Number(gesture.y));
  return shift > canvasDragSlop(gesture);
}

// Насколько подпись длины отступает от линии: ближе — садится на саму линию,
// дальше — отрывается от неё и читается как чужая.
const WORKSHOP_LENGTH_GAP_PX = 13;

// Ход по чертежу (дефект D23, «навигация должна быть как и у схемы») — тот же
// механизм, что у холста: `planNav.js` (правка после сборки сценариев:
// «Переиспользуй везде один механизм»). Своего у чертежа только вид — в
// миллиметрах, а не в точках плана, — и потолок масштаба.

// ——— чистая половина: что показать и что записать ——————————————————————

function workshopClampMm(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(DRAWING_MM_MAX, Math.max(-DRAWING_MM_MAX, number));
}

/**
 * Точка чертежа в целых миллиметрах. Зажимается до потолка модели **перед**
 * округлением: клик далеко за краем листа иначе отказывал бы ошибкой модели
 * вместо того, чтобы встать на край.
 */
export function workshopRoundMm(point) {
  return { x: drawingMmValue(workshopClampMm(point && point.x)), y: drawingMmValue(workshopClampMm(point && point.y)) };
}

/**
 * Можно ли положить подложку под чертёж — и чем именно.
 *
 * Четыре ответа, и все четыре надо сказать вслух (см. голову файла):
 * Четыре ответа: `noScheme`, `noImage`, `noScale`, `ready`. У `ready` поле
 * `pending` означает «место известно, но в объекте ещё не записано».
 * У `ready` в ответе лежит всё, что нужно одному преобразованию холста:
 * `mmPerPx` — миллиметров чертежа в пикселе плана, `at` — доля плана, в которую
 * попадает нуль чертежа, `turn` — поворот осей чертежа относительно осей плана.
 */
export function workshopPlacement(project, schemeId) {
  // **Объекта может не быть вовсе** (таск 273). Режим экрана живёт в сеансе и
  // помнится браузером, а ряд кнопок режимов спрятан, пока не открыта схема
  // (`panels/screens.js`), — то есть «в чертёж не попасть» держалось на
  // спрятанной кнопке, а не на этой двери: `setScreen("drawing")` без объекта
  // ронял здесь `TypeError` (`findScheme(null)` читает `project.schemes`), и
  // вместе с дверью падала левая панель, которая спрашивает место на каждой
  // перерисовке (`panels/tools.js`). Нашлось нажатием из скрипта живого
  // прогона (таск 267). Ответ на «объекта нет» тот же, что на чужой
  // `schemeId`: `noScheme` — показывать нечего, и сказано это словом.
  const scheme = project ? findScheme(project, schemeId) : null;
  if (!scheme) return { kind: "noScheme" };
  if (!scheme.imageId) return { kind: "noImage" };
  const perMeter = planPixelsPerMeter(project, schemeId);
  if (!(perMeter > 0) || !(Number(scheme.width) > 0) || !(Number(scheme.height) > 0)) return { kind: "noScale" };
  // Привязки может ещё не быть: она записывается первой стеной, чтобы объект
  // не менялся от одного открытия окна. Но **показать** подложку это не мешает:
  // место известно заранее — та же середина плана, которую запишет первая
  // стена, с теми же осями. Раньше здесь был отказ `noOrigin`, и выходил
  // замкнутый круг: картинку не покажем, пока не обведёшь стену по картинке.
  // Поэтому отказа нет, а `pending` говорит вызывающему, что в объекте
  // привязки пока не записано.
  const origin = planOriginOf(project, schemeId);
  return {
    kind: "ready",
    pending: !origin,
    at: origin ? origin.at : WORKSHOP_ORIGIN_AT,
    turn: origin ? origin.turn : 0,
    mmPerPx: 1000 / perMeter,
    width: Number(scheme.width),
    height: Number(scheme.height),
  };
}

// Поворот вектора на четверть оборота по часовой в экранных осях — тот же, что
// `turnVector` модели и что `ctx.rotate` при положительном угле. Повторён здесь
// потому, что модель его наружу не отдаёт; согласие с моделью не объявляется, а
// проверяется тестом (`workshopPlanPointScreen` против `planFractionToMm`).
function workshopTurn(point, turn) {
  if (turn === 90) return { x: -point.y, y: point.x };
  if (turn === 180) return { x: -point.x, y: -point.y };
  if (turn === 270) return { x: point.y, y: -point.x };
  return { x: point.x, y: point.y };
}

/**
 * Где на экране окажется точка подложки, заданная **долей** плана.
 *
 * Это чистая половина того преобразования, которым окно рисует картинку:
 * `translate` в нуль чертежа, `rotate(-turn)`, `scale(zoom · mmPerPx)`. Вынесена
 * наружу ради теста — он сверяет её с мостом модели (`planFractionToMm` плюс
 * `planToScreen`) на всех четырёх поворотах. Разойдись они — чертёж лёг бы
 * поперёк плана, и увидеть это можно было бы только глазами.
 */
export function workshopPlanPointScreen(point, placement, view) {
  const zero = planToScreen({ x: 0, y: 0 }, WORKSHOP_UNIT, view);
  const local = {
    x: (Number(point.x) - placement.at.x) * placement.width,
    y: (Number(point.y) - placement.at.y) * placement.height,
  };
  const turned = workshopTurn(local, (360 - placement.turn) % 360);
  const k = Number(view.zoom) * placement.mmPerPx;
  return { x: zero.x + turned.x * k, y: zero.y + turned.y * k };
}

/**
 * Куда сядет следующая вершина — **одна дверь** для предпросмотра и для клика,
 * как `canvasDraftPoint` на холсте.
 *
 * Порядок разрешения споров назван здесь целиком:
 *
 *   `free` (зажатый Alt) — никакой притяжки, миллиметр под курсором;
 *   угол чертежа рядом (таск 266, G386) — **он старше узла сетки**: это
 *     готовая точка, нарисованная кружком с буквой, и целились именно в неё.
 *     Узел сетки, перебей он угол, уводил бы вершину от соседней стены как раз
 *     там, где стены и сходятся — на чертеже, обведённом по чужому плану, узлы
 *     с углами не совпадают;
 *   `lineSnap` — та же логика линии «Схемы», без перебивания узлом сетки;
 *   для остальных занятий сетка включена — узел сетки и больше ничего: точка на узле уже точная, и
 *     двигать её магнитом угла значило бы снять её с узла, который человек
 *     перед собой видит;
 *   сетка выключена — прежние магниты холста целиком (`render.draftSnap`):
 *     направляющие по вершинам этой же цепочки и направление кратно 15°.
 *
 * Выключатель сетки нужен ровно за тем, за чем просил заказчик рисовать по
 * чужому плану: там стены стоят не по круглым числам, и узел увёл бы вершину
 * с линии, которую обводят.
 *
 * Магнит угла живёт в одной мере на оба поля (`render.snapToCorners`, порог в
 * точках экрана), а цели ему приходит доводом `options.corners` — своего
 * списка углов у чертежа нет.
 */
export function workshopSnapMm(pointsMm, cursorMm, view, options = {}) {
  const points = Array.isArray(pointsMm) ? pointsMm : [];
  // Стены идут той же дверью, что линии «Схемы»: угол, направляющие,
  // направление; Option/Alt снимает всё. Здесь только перевод в целые мм.
  // Для остальных занятий сохранён узел сетки, но углы чертежа и свободный
  // ход тоже считает общий draftSnap — второго расчёта этих магнитов нет.
  const snap = draftSnap(points, cursorMm, WORKSHOP_UNIT, view, options);
  const gridMm = Number(options.gridMm) || 0;
  if (options.free || snap.corner || options.lineSnap || !options.gridSnap || !(gridMm > 0)) {
    return { ...snap, point: workshopRoundMm(snap.point), grid: false };
  }
  const node = { x: Math.round(cursorMm.x / gridMm) * gridMm, y: Math.round(cursorMm.y / gridMm) * gridMm };
  const shown = draftSnap(points, node, WORKSHOP_UNIT, view, { free: true });
  return { ...shown, point: workshopRoundMm(node), grid: true };
}

/**
 * Опорная точка переноса — та, которой взятое под руку садится на узел сетки.
 *
 * У прямоугольника это **середина**: ею он и встаёт по клику
 * (`workshopObjectRectAt`), и правило постановки здесь повторяется буква в
 * букву. У полосы и у стены — **первая вершина**: на узлы в чертеже садятся
 * вершины, и вершину же тащат за ручку.
 */
export function workshopMoveAnchorMm(subject) {
  if (!subject) return null;
  if (subject.aMm) return { x: Number(subject.aMm.x), y: Number(subject.aMm.y) };
  if (subject.shape === "polyline") {
    const first = (subject.pointsMm || [])[0];
    return first ? { x: Number(first.x), y: Number(first.y) } : null;
  }
  return subject.atMm ? { x: Number(subject.atMm.x), y: Number(subject.atMm.y) } : null;
}

/**
 * На сколько уедет взятое под руку — **с притяжкой опорной точки к узлу**
 * (дефект D40, снимок заказчика: «при изменении размера объекта он съезжает с
 * сетки. двигается нужным шагом, но вот к сетке не притягивается»).
 *
 * Шаг считался от **точки нажатия**: `узел(курсор) − точка нажатия`. Узел
 * ходит клетками по 500 мм, поэтому и шаг выходил кратным 500 — «двигается
 * нужным шагом», — но к нему навсегда прибавлялось расстояние от места, за
 * которое вещь взяли, до ближайшего узла. Взялись в 20 мм от узла — вещь так и
 * ездит в 20 мм от сетки, сколько её ни таскай; взялись в 240 — в 240.
 *
 * Снято числами на сетке 500 мм: вещь серединой в узле (2000, 1500), взяли за
 * край в 2480. Курсор 2600 → узел 2500 → шаг 20 → середина 2020; курсор 2900 →
 * узел 3000 → шаг 520 → середина 2520; курсор 3400 → шаг 1020 → середина 3020.
 * Шаг ровно 500, а середина мимо узла на 20 мм — всегда.
 *
 * Теперь притягивается **опорная точка самой вещи**, а не точка под рукой: к
 * сырому ходу руки прибавляется опора, и уже она садится на узел — тем же
 * `workshopSnapMm`, которым садится вершина и которым встаёт вещь по клику.
 * Alt (`free`) снимает притяжку, как и везде: остаётся чистый ход руки.
 *
 * **Угол ловится той же опорой** (таск 271): своей точки у магнита в этом жесте
 * нет, и правило поэтому одно на все притяжки переноса — липнет то, что
 * садится на узел сетки, то есть у стены и у полосы первая вершина, у вещи её
 * середина. У вещи это ровно то место, куда её кладёт клик
 * (`workshopPlacePointMm`): перенесённая вещь встаёт там же, где встала бы
 * поставленная, и двух ответов на «куда сядет вещь в углу» в сборке нет.
 *
 * Возвращает `{deltaMm, corner}` — сдвиг и пойманный угол. Угол нужен кадру
 * (кольцо `drawSnapCorner`), и считается он здесь, одним зовом притяжки:
 * спросить его вторым зовом значило бы завести второй ответ на тот же вопрос.
 */
export function workshopMoveDeltaMm(anchorMm, startMm, cursorMm, view, options = {}) {
  const raw = { x: Number(cursorMm.x) - Number(startMm.x), y: Number(cursorMm.y) - Number(startMm.y) };
  if (!anchorMm) return { deltaMm: workshopRoundMm(raw), corner: null };
  const snap = workshopSnapMm([], { x: anchorMm.x + raw.x, y: anchorMm.y + raw.y }, view, options);
  return {
    deltaMm: workshopRoundMm({ x: snap.point.x - anchorMm.x, y: snap.point.y - anchorMm.y }),
    corner: snap.corner,
  };
}

/**
 * Росчерк без холостых кликов: подряд идущие совпадающие вершины выбрасываются
 * — два клика в одну точку это один клик, а не стена нулевой длины. Одна дверь
 * у цепочки стен, полосы объекта и контура: примета у них общая.
 */
function workshopDistinct(pointsMm) {
  const points = [];
  for (const point of Array.isArray(pointsMm) ? pointsMm : []) {
    const last = points[points.length - 1];
    if (last && last.x === point.x && last.y === point.y) continue;
    points.push({ x: point.x, y: point.y });
  }
  return points;
}

/**
 * Росчерк — в отрезки. **Концы соседних стен — один и тот же объект точки**, и
 * равенство в данных поэтому не «почти», а буква в букву: модель переписывает
 * обе копии одним `drawingPointMm`, целые миллиметры совпадают равенством, и
 * цепочка стен становится графом, из которого вырастет развёртка (G177).
 *
 * Подряд идущие совпадающие вершины выбрасываются: два клика в одну точку —
 * это один клик, а не стена нулевой длины.
 */
export function workshopChain(pointsMm) {
  const points = workshopDistinct(pointsMm);
  const walls = [];
  for (let index = 1; index < points.length; index += 1) {
    walls.push({ aMm: points[index - 1], bMm: points[index] });
  }
  return walls;
}

/** Привязка чертежа к подложке: середина плана, оси по осям плана. */
export function workshopAttachOrigin(project, schemeId) {
  return setPlanOrigin(project, schemeId, { at: WORKSHOP_ORIGIN_AT, turn: 0 });
}

/**
 * Чем чертёж занят при открытии.
 *
 * Правило одно: **режим открывается тем, что в нём есть что делать.** Про
 * масштаб плана он больше не думает — тот задаётся в «Схемах» (G227), а
 * чертить по сетке можно и без подложки.
 *
 * Чертёж уже есть — **выделением**, а не стенами. Прежде окно открывалось
 * прямо в рисовании, и ровно на это заказчик и пожаловался: «рисую стены, а
 * как мне выбрать текущую» — обратной дороги он не видел среди четырёх
 * одинаковых кнопок. Холст открывается в выделении по той же причине: сперва
 * смотрят, потом правят, и первый клик по ошибке ничего не создаёт.
 *
 * Чертежа ещё нет — **добавлением**: выделять нечего, и окно, встречающее
 * пустое поле словами «клик выделяет», читалось бы сломанным. Это не
 * исключение из правила, а оно само: нет чертежа — нет и выделения.
 *
 * Дорога в обе стороны при этом не спрятана: оба режима стоят соседними
 * кнопками одного ряда, и в добавлении помнится, чем рисовали в прошлый раз.
 */
export function workshopInitialTool(project, schemeId) {
  return drawingBoundsMm(project, schemeId) ? "edit" : "walls";
}

// ——— лист схемы без подложки ——————————————————————————————————————————
//
// **Схема без картинки всё равно нуждается в плане** — не в картинке, а в
// системе координат. Метки живут долями плана (ADR 002), и доля отсчитывается
// от `scheme.width`/`height`; у схемы без подложки они нули, и доле не от чего
// считаться. Пока чертёж не выходил из мастерской, это никому не мешало; на
// холсте (таск 127) без этого не работает ничего — ни метки, ни шкала, ни
// выгрузка.
//
// Поэтому у такой схемы заводится **лист**: размер в «пикселях плана»,
// калибровка и привязка, выданные самой сборкой. Картинки за ними нет, но вся
// прежняя арифметика — `planMmToFraction`, `fitView`, шкала, выгрузка —
// работает с ним как с обычным откалиброванным планом, и ни одной развилки
// «а если подложки нет» заводить не приходится.
//
// **Лист фиксированный, а не по размеру чертежа** — и это главное в решении.
// Считай его от `drawingBoundsMm`, и каждая новая стена меняла бы смысл доли:
// все уже поставленные метки поехали бы относительно стен. Поэтому лист
// постоянный: сорок на тридцать метров, по сантиметру на пиксель плана, нуль
// чертежа в середине. Сорок метров кроет любую квартиру и почти любой дом;
// что не влезло — видно, но метку туда не поставить (доля зажимается в 0…1), и
// это честная граница, а не молчание.
//
// Пиксель в сантиметр выбран не случайно: размер метки и смещение подписи
// заданы в пикселях плана, и у фотографии плана квартиры их примерно тысяча на
// десять метров. Возьми пиксель в миллиметр — метки стали бы в десять раз
// мельче подписей, и раскладка подписей поехала бы на всех схемах разом.
//
// **Свой размер схемы старше листа** (таск 222, G333; слова заказчика: «сейчас
// нет схем без подложки у меня в работе, так что сделай как должно быть»).
// Бывает схема без подложки, у которой размер и калибровка уже есть — пришла
// из старого файла или из прежней разметки. До таска 222 лист перетирал и то и
// другое: размер становился 4000 × 3000, а **метры менялись молча** — длины,
// по которым заказывают ленту, после первой же стены начинали значить другое.
// Теперь лист добавляет только недостающее: нет размера — даёт свой, нет
// калибровки — объявляет пиксель сантиметром (`mmPerPx`) **от того размера,
// который у схемы есть**, нет привязки — ставит нуль в середину. У листа
// 4000 × 3000 это те же сорок метров, что и были; у плана на 1200 точек —
// двенадцать метров, то есть ровно `WORKSHOP_EMPTY_MM`, квартира по фасаду.
// Постоянная здесь не «сорок метров», а сантиметр в пикселе.
export const WORKSHOP_SHEET = { width: 4000, height: 3000, mmPerPx: 10 };

/**
 * Дать схеме без подложки систему координат, если её ещё нет. Возвращает тот
 * же объект по ссылке, когда давать нечего: ни лишнего шага истории, ни
 * `updatedAt` на пустом месте (G68).
 *
 * **Добавляется только недостающее, по частям** (таск 222, G333). Части три —
 * размер, калибровка, привязка, — и у каждой свой вопрос «а есть ли она уже».
 * Прежняя проверка была одна на все три и всё-или-ничего: не хватало привязки
 * — перезаписывались и размер, и калибровка. Своё старше выданного: размер и
 * метры задал человек или прежняя разметка, а лист — умолчание для пустой
 * схемы.
 *
 * `marks` — сколько меток лист забрал себе из запасного квадрата (дефект
 * D67). Доли до листа считались от `SCHEME_FALLBACK_PX`, а с листом значили бы
 * другое место, поэтому размер схема получает **не** `updateScheme`, а
 * `model.resizeSchemePlan`: он один знает правило «пиксель плана остаётся тем
 * же пикселем». Число идёт наружу, чтобы о пересчёте сказать словом: лист
 * заводится молча, а молчать о переехавших метках нельзя. Схеме со своим
 * размером пересчитывать нечего — её доли и так считались от него, и `marks`
 * у неё ноль.
 */
export function workshopEnsureSheet(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  if (!scheme || scheme.imageId) return { project, added: false, marks: 0 };
  const hasSize = Number(scheme.width) > 0 && Number(scheme.height) > 0;
  const hasScale = planHasScale(project, schemeId);
  const hasOrigin = Boolean(planOriginOf(project, schemeId));
  if (hasSize && hasScale && hasOrigin) return { project, added: false, marks: 0 };
  let next = project;
  let marks = 0;
  if (!hasSize) {
    const resized = resizeSchemePlan(project, schemeId, {
      width: WORKSHOP_SHEET.width,
      height: WORKSHOP_SHEET.height,
    });
    next = resized.project;
    marks = resized.marks;
  }
  if (!hasScale) {
    // Калибровка: четверть ширины плана объявлена её же сантиметрами. При
    // ширине 4000 это 1000 пикселей на 10 м, то есть сто пикселей на метр и
    // сантиметр на пиксель — ровно то, что обещано выше; при ширине 1200 это
    // 300 пикселей на 3 м, и пиксель снова сантиметр.
    const width = Number(findScheme(next, schemeId).width);
    next = setPlanScale(next, schemeId, {
      a: { x: 0.25, y: 0.5 },
      b: { x: 0.5, y: 0.5 },
      meters: (width / 4) * (WORKSHOP_SHEET.mmPerPx / 1000),
    }).project;
  }
  // Нуль чертежа — середина плана, какого бы размера он ни был: это
  // единственная точка, которая существует до того, как человек куда-то
  // показал.
  if (!hasOrigin) next = setPlanOrigin(next, schemeId, { at: WORKSHOP_ORIGIN_AT, turn: 0 }).project;
  return { project: next, added: true, marks };
}

/**
 * Записать росчерк: цепочка стен одним шагом истории.
 *
 * Привязка ставится **тем же шагом** и ровно в одном случае — когда привязывать
 * есть к чему (подложка с калибровкой) и ещё не привязано. Решает это сама
 * функция, а не вызывающий: отдельного действия «появилось начало координат»
 * человек не делал, отменять его отдельно ему незачем, а флаг снаружи — это
 * второе место, где правило можно было бы нарушить.
 *
 * У схемы **без** подложки привязки не появляется вовсе: поля `origin` у неё
 * быть не должно — привязывать не к чему (ADR 008).
 */
export function workshopAddChain(project, schemeId, pointsMm, thicknessMm, anchor) {
  const segments = workshopChain(pointsMm);
  if (segments.length === 0) return { project, added: 0, origin: false, marks: 0 };
  // Лист схемы без подложки заводится тем же шагом, что первая стена: без него
  // чертёж не выйдет на холст, а заводить его отдельной кнопкой человеку
  // незачем — он про него не думает. Тем же шагом переносятся и метки,
  // поставленные до листа (дефект D67): `marks` — сколько их было.
  const sheet = workshopEnsureSheet(project, schemeId);
  let next = sheet.project;
  let origin = false;
  if (workshopPlacement(next, schemeId).pending) {
    next = workshopAttachOrigin(next, schemeId).project;
    origin = true;
  }
  for (const segment of segments) {
    next = addWall(next, { schemeId, aMm: segment.aMm, bMm: segment.bMm, thicknessMm, ...(anchor ? { thicknessAnchor: anchor } : {}) }).project;
  }
  return { project: next, added: segments.length, origin, marks: sheet.marks };
}

/**
 * Какие концы стен стоят **ровно** в этой точке. Сравнение равенством, без
 * допуска: в целых миллиметрах оно точное, и ровно на нём держится соседство
 * стен (ADR 008).
 */
export function workshopVertexEnds(walls, pointMm) {
  const ends = [];
  for (const wall of Array.isArray(walls) ? walls : []) {
    if (wall.aMm.x === pointMm.x && wall.aMm.y === pointMm.y) ends.push({ wallId: wall.id, end: "a" });
    if (wall.bMm.x === pointMm.x && wall.bMm.y === pointMm.y) ends.push({ wallId: wall.id, end: "b" });
  }
  return ends;
}

/**
 * Что из взятого под руку ловит угол чертежа (таск 271, долг таска 266).
 *
 * Перечень назван списком, а не ветками по месту: магнит у взятого под руку
 * один, и спрашивают его двое — `dragTo` (куда едет) и кадр (рисовать ли
 * кольцо). Кого в списке нет:
 *
 * - **проём** — он ездит вдоль своей стены и поперёк её свободы не имеет
 *   (правило таска 266: садится серединой под курсор, угла ему не надо);
 * - **ручка вещи** (`objectHandle`) — это правка размера и поворота, а не
 *   постановка точки; заказчик про неё не говорил, и приклеивать угол к
 *   растягиванию габарита без его слова нельзя (открытый вопрос таска 271).
 */
export const WORKSHOP_CORNER_DRAGS = ["vertex", "wall", "object", "slopeHandle"];

/**
 * Чьи углы магнит **не** предлагает тому, что ведут рукой: углы стен, которые
 * едут вместе с ней (таск 271).
 *
 * Правило одно на три случая и читается одной строкой — **едущая стена своего
 * угла не ловит**:
 *
 * - **вершина** — едут все стены, чей конец стоит в этом узле: ровно те, что
 *   переставит `workshopMoveVertex`. Свой угол ушёл бы в цели первым, и
 *   вершина стояла бы приклеенной к месту, с которого её повели; угол на другом
 *   конце едущей стены схлопнул бы её в точку, а в цепочке то же сделал бы
 *   дальний конец соседки, которая едет этим же узлом. Поэтому исключается
 *   каждая едущая стена целиком, а не «свой угол»;
 * - **стена** — она сама: оба её конца стоят там, откуда она уезжает, и
 *   предлагать их значило бы держать стену на месте;
 * - **вещь и вершина ската** — никто: они не меняют стены, поэтому могут
 *   притягиваться ко всем углам чертежа.
 *
 * Стены, которые остались на месте, из целей не убираются никогда — ради них
 * магнит и заведён («подтяни конец стены к углу соседней»).
 */
export function workshopDragSkipWallIds(walls, drag) {
  if (!drag || !WORKSHOP_CORNER_DRAGS.includes(drag.kind)) return [];
  if (drag.kind === "vertex") {
    if (!drag.fromMm) return [];
    return workshopVertexEnds(walls, drag.fromMm).map((end) => end.wallId);
  }
  if (drag.kind === "wall") return drag.wallId ? [drag.wallId] : [];
  return [];
}

/**
 * Перенос вершины цепочки: **все** концы, стоявшие в этой точке, встают в
 * новую. Иначе перетаскивание угла рвало бы цепочку молча — а на её целости
 * держится будущая развёртка.
 */
export function workshopMoveVertex(project, schemeId, fromMm, toMm) {
  const ends = workshopVertexEnds(wallsOnScheme(project, schemeId), fromMm);
  if (ends.length === 0) return { project, moved: 0 };
  let next = project;
  for (const end of ends) {
    next = updateWall(next, end.wallId, end.end === "a" ? { aMm: toMm } : { bMm: toMm }).project;
  }
  return { project: next, moved: ends.length };
}

/**
 * Перенос стены целиком: оба конца на один и тот же целый сдвиг.
 *
 * Соседей он за собой **не тянет** — и это не недогляд. Стену в чертеже
 * переставляют именно затем, чтобы она ушла от прежнего места; тащить за ней
 * половину квартиры было бы догадкой. Цепочку при этом разорвать можно, и
 * никакая проверка об этом не скажет (ADR 008, раздел «Последствия») — поэтому
 * угол правят вершиной, а не телом стены.
 */
export function workshopMoveWall(project, wallId, deltaMm) {
  const wall = (project.walls || []).find((item) => item.id === wallId);
  if (!wall) return { project, moved: false };
  const shift = workshopRoundMm(deltaMm);
  if (shift.x === 0 && shift.y === 0) return { project, moved: false };
  const patch = {
    aMm: { x: wall.aMm.x + shift.x, y: wall.aMm.y + shift.y },
    bMm: { x: wall.bMm.x + shift.x, y: wall.bMm.y + shift.y },
  };
  return { project: updateWall(project, wallId, patch).project, moved: true };
}


// ——— проёмы: умолчания и геометрия ————————————————————————————————————
//
// **Умолчания обязательны, а не удобны.** Человек ставит десять окон подряд, и
// вводить по четыре числа на каждое он не станет — он поставит их «как
// обычно» и поправит те два, которые отличаются.
//
// С таска 215 числа живут **в каталоге видов** (`openingCatalog.js`), рядом с
// породой, движением полотна и сеткой секций: там же, где у вещи чертежа лежат
// её габариты. Здесь осталась одна дверь к ним — таблица по виду, которую
// панель кладёт себе в память сеанса. Второго места с числами проёма нет:
// разойдись они — призрак под рукой обещал бы один размер, а окно «Что
// добавить» показывало бы другой.
//
// Запоминаются они **на сеанс и по виду**: поправил окно на 1300 — следующее
// окно встанет 1300, а дверь останется дверью.
export const WORKSHOP_OPENING_DEFAULTS = Object.fromEntries(
  OPENING_KINDS.map((kind) => [kind, openingCatalogDefaults(kind)]),
);


/** Сколько миллиметров от конца `a` до проекции точки на стену, зажато в стену. */
export function workshopAlongWall(wall, pointMm) {
  const vectors = wallVectors(wall);
  if (!vectors) return 0;
  const along = (pointMm.x - wall.aMm.x) * vectors.u.x + (pointMm.y - wall.aMm.y) * vectors.u.y;
  return Math.max(0, Math.min(vectors.len, Math.round(along)));
}

/**
 * Куда сядет проём, когда показали на стену: **серединой под курсор**, и
 * прижатый к стене, если у конца не хватает места.
 *
 * Прижатие — не догадка: человек видит призрак проёма до клика и видит, что он
 * упёрся в конец. Без прижатия каждый клик у угла отвечал бы отказом
 * «не помещается», а поставить окно вплотную к углу — обычное дело.
 */
export function workshopOpeningAt(wall, pointMm, widthMm) {
  const vectors = wallVectors(wall);
  if (!vectors) return 0;
  const width = Number(widthMm) || 0;
  const middle = workshopAlongWall(wall, pointMm);
  return Math.max(0, Math.min(Math.round(vectors.len - width), Math.round(middle - width / 2)));
}



/**
 * Попробовать записать проём и честно сказать, что не так.
 *
 * Модель отказывает на проём шире стены, за её концом, внахлёст с соседним и
 * выше потолка — и её собственные сообщения уже называют числа («Проём шире
 * стены: проём 1500 мм, стена 1200 мм»). Поэтому проверка здесь не
 * переписывается: окно **пробует настоящую правку** и берёт у модели её же
 * слова. Призрак под курсором считается этой же функцией, поэтому красным он
 * становится ровно тогда, когда клик не прошёл бы.
 */
export function workshopTryOpening(project, draft, openingId) {
  try {
    const result = openingId ? updateOpening(project, openingId, draft) : addOpening(project, draft);
    return { ok: true, project: result.project, opening: result.opening };
  } catch (error) {
    return { ok: false, message: error && error.message ? error.message : String(error) };
  }
}

// ——— объекты на полу: умолчания из каталога ———————————————————————————
//
// С таска 154 габариты вещи живут во **встроенном каталоге**
// (`objectCatalog.js`), а не списком здесь: там же её имя, категория, место
// установки, изображение и ключ модели, и второго места, куда надо вписать
// новую вещь, нет. Здесь остались две двери к этим числам — по ключу и по
// имени прежнего вида — и запасной квадрат для вещи, которой в каталоге нет.

export const WORKSHOP_OBJECT_FALLBACK = {
  shape: "rect",
  widthMm: 600,
  depthMm: 600,
  heightMm: null,
  heightAboveFloorMm: 0,
};

/** Умолчания вещи каталога. Чужой ключ — запасной квадрат, а не пустота. */
export function workshopObjectDefaultsByKey(key) {
  return objectCatalogDefaults(key) || { ...WORKSHOP_OBJECT_FALLBACK };
}

/**
 * Умолчания по **имени** вида — для вещей прежней разметки (G68): ключа у них
 * нет, а имя есть, и каталог переводит одно в другое терпимым сравнением.
 * Вид, которого в каталоге нет («Аквариум»), получает запасной квадрат — ровно
 * как получал до каталога.
 */
export function workshopObjectDefaultsByName(name) {
  return workshopObjectDefaultsByKey(objectCatalogKeyByName(name));
}


// ——— объект рисуется, а не набирается числами (таск 137, G193) ————————————
//
// Слова заказчика: «при добавлении объектов типа „Прямоугольник“ позволь не
// просто выставлять размеры, а просто рисовать его, как сейчас метки — линии,
// только что бы обязательно надо было завершить контур».
//
// **Способов поставить объект три, а форм в модели по-прежнему две.** Это и
// есть ответ на развилку тикета: прямоугольник остаётся прямоугольником
// (`shape: "rect"` — середина, ширина, глубина, поворот), а контур — это
// **способ его задать**, а не третья форма.
//
// Почему не полилиния: форма хранения — это то, что увидит развёртка и 3D.
// Полоса (`polyline`) выражает вещь, которая идёт **по стене** и у которой одна
// глубина: кухонный фронт, короб, марш. Обведённый контур кухонного фронта —
// это не полоса: у неё нет направления, вдоль которого отмеряют. Положи его
// полилинией — и в развёртке он встал бы лентой по своему же периметру, то есть
// дважды. А главное, у заказчика на руках объекты, набранные числами
// (умолчания каталога), и форма у них `rect`: заведи контуру свою форму
// — и два прямоугольника на одном чертеже стали бы разными вещами, которые
// по-разному рисуются, по-разному проецируются на стену и по-разному правятся.
//
// **Приведение названо вслух: габарит в осях первой нарисованной стороны.** Не
// «по двум первым сторонам» (вторая сторона может быть нарисована под любым
// углом — тогда правило спорило бы с собой) и не по осям чертежа (повёрнутый
// кухонный фронт лёг бы прямо). Для настоящего прямоугольника это точно: контур
// прямоугольника возвращает тот же прямоугольник, до миллиметра (тест). Для
// кривого контура это **габарит**, и человек видит его призраком **до** того,
// как замкнёт: контур обводят на глазах, и обещать нечего — показано.
export const WORKSHOP_OBJECT_WAYS = ["rect", "contour", "polyline"];

// Картинка вещи на плашке колонки (таск 170): мельче, чем плитка в окне, —
// здесь она отвечает на «та ли вещь выбрана», а не на «какую выбрать», и
// рядом с ней стоит имя словами.
const WORKSHOP_THING_ICON = 26;

// Меньше трёх вершин — не контур: двумя точками площадь не огородить. Счёт
// общий с планом (`GESTURE_CLOSE_MIN`, таск 167) — ровно столько же требует и
// холст, чтобы замкнуть ломаную метки, и двух разных троек здесь не бывает.
export const WORKSHOP_CONTOUR_MIN = GESTURE_CLOSE_MIN;

/** Какой формой модели оборачивается выбранный способ. */
export function workshopShapeOfWay(way) {
  return way === "polyline" ? "polyline" : "rect";
}

/**
 * Каким способом читается форма поставленного объекта. Объект **не помнит**,
 * нарисовали его контуром или набрали числами, — и помнить не должен: в
 * чертеже это одна и та же вещь. Поэтому прямоугольник читается
 * прямоугольником, а не контуром.
 */
export function workshopWayOfShape(shape) {
  return shape === "polyline" ? "polyline" : "rect";
}

// Контур замкнут самим жестом: вершину, которой его закончили, в список не
// дописывают. Но прийти она может — от клика ровно в первую вершину, — и тогда
// это по-прежнему тот же контур.
function workshopContourPoints(pointsMm) {
  const points = workshopDistinct(pointsMm);
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 1 && first.x === last.x && first.y === last.y) points.pop();
  return points;
}

function workshopAxes(turnDeg) {
  const angle = ((Number(turnDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { u: { x: cos, y: sin }, n: { x: -sin, y: cos } };
}

const workshopDot = (point, axis) => point.x * axis.x + point.y * axis.y;

/**
 * Замкнутый контур — в прямоугольник: габарит в осях **первой нарисованной
 * стороны**. `null` — прямоугольника из этого не выйдет: вершин меньше трёх
 * или контур без площади (все вершины на одной линии).
 *
 * Поворот приводится к полуобороту: прямоугольник, повёрнутый на 180°, — тот
 * же прямоугольник, и показывать в колонке «Поворот 183°» вместо «3°» значило
 * бы пугать числом на пустом месте.
 */
export function workshopRectFromContour(pointsMm) {
  const points = workshopContourPoints(pointsMm);
  if (points.length < WORKSHOP_CONTOUR_MIN) return null;
  const degrees = (Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x) * 180) / Math.PI;
  const turnDeg = ((Math.round(degrees) % 180) + 180) % 180;
  const { u, n } = workshopAxes(turnDeg);
  const along = points.map((point) => workshopDot(point, u));
  const across = points.map((point) => workshopDot(point, n));
  const minA = Math.min(...along);
  const maxA = Math.max(...along);
  const minB = Math.min(...across);
  const maxB = Math.max(...across);
  const widthMm = Math.round(maxA - minA);
  const depthMm = Math.round(maxB - minB);
  if (!(widthMm > 0) || !(depthMm > 0)) return null;
  const centerA = (minA + maxA) / 2;
  const centerB = (minB + maxB) / 2;
  return {
    atMm: workshopRoundMm({
      x: centerA * u.x + centerB * n.x,
      y: centerA * u.y + centerB * n.y,
    }),
    widthMm,
    depthMm,
    turnDeg,
  };
}

/**
 * Что станет с начатым, когда занятие сменилось (таск 172, находка 1 разбора).
 *
 * Чистая половина решения: по занятию, способу и набранным вершинам сказать,
 * чем кончится черновик, — `{finish: "chain"|"band"|"contour"}` или
 * `{drop: "short"|"flat"|"none"}`. Говорить словами и писать в объект —
 * половина окна, и она зовёт эту.
 *
 * Что значит «дочертить» — по черновику:
 *
 *   **цепочка стен** — записать стены по набранным вершинам, как двойной клик;
 *     из одной вершины стены не выйдет, и она снимается со словами;
 *   **полоса объекта** — то же: вещь встаёт по набранным вершинам;
 *   **контур** — отдать габарит, который уже нарисован призраком под рукой
 *     (`workshopRectFromContour` — та же дверь): что показано, то и записано.
 *     Контур без площади прямоугольником не станет — снимается со словами;
 *   **проём и вещь по умолчаниям** — черновика не ведут вовсе, и дочерчивать у
 *     них нечего: призрак под рукой это не работа, он идёт за рукой и ничего не
 *     набрал. Поэтому `none` — без слов: сказать было бы не о чем.
 *
 * Повторные клики в одну точку в счёт не идут (`workshopDistinct`): два клика
 * в одно место — это один клик, а не стена нулевой длины.
 */
export function workshopDraftFate(tool, way, pointsMm) {
  const points = workshopDistinct(pointsMm);
  if (tool === "walls" || (tool === "objects" && way === "polyline")) {
    return gestureDraftStep({ points }, "settle").draft
      ? { finish: tool === "walls" ? "chain" : "band" } : { drop: "short" };
  }
  if (tool === "objects" && way === "contour") {
    return workshopRectFromContour(points) ? { finish: "contour" } : { drop: "flat" };
  }
  return { drop: "none" };
}

/**
 * Правка прямоугольника **за угол** (G194): угол напротив стоит на месте,
 * поворот не трогается — вещь растянули, а не повернули.
 *
 * Считается в осях самого объекта, а не экрана: у повёрнутой столешницы «шире»
 * значит шире вдоль неё самой. Размер меньше миллиметра не бывает — модель
 * нулевой прямоугольник не примет, и предлагать его окно не должно; угол,
 * сведённый в точку, оставляет миллиметр, а отказ не показывается вовсе.
 */
export function workshopRectCornerPatch(object, index, pointMm) {
  if (!object || object.shape === "polyline" || !pointMm) return null;
  const corners = schemeObjectCorners(object);
  const fixed = corners[(Number(index) + 2) % 4];
  if (!fixed || !corners[Number(index)]) return null;
  const { u, n } = workshopAxes(object.turnDeg);
  const span = (axis) => {
    const from = workshopDot(fixed, axis);
    const to = workshopDot(pointMm, axis);
    const size = Math.max(1, Math.round(Math.abs(to - from)));
    return { size, center: from + (to < from ? -size : size) / 2 };
  };
  const a = span(u);
  const b = span(n);
  return {
    atMm: workshopRoundMm({
      x: a.center * u.x + b.center * n.x,
      y: a.center * u.y + b.center * n.y,
    }),
    widthMm: a.size,
    depthMm: b.size,
  };
}

// ——— вещь поворачивается (таск 164, G243) —————————————————————————————————
//
// Слова заказчика: «унитаз и другие объекты надо вращать и сразу задавать им их
// размеры при выборе». Поворот в модели был с таска 126 (`turnDeg`), и поле
// «Поворот, °» в колонке стояло там же — но набрать в нём 90 и попасть
// унитазом к стене значило посчитать угол в голове. Здесь добавлены три
// двери к одному и тому же числу, и все три сводятся к `turnDeg`:
//
//   **шаг в четверть оборота** (`WORKSHOP_TURN_STEP_DEG`) — кнопки «−90°» и
//     «+90°» и клавиша `R`. Это главный случай: вещь ставят к одной из четырёх
//     стен, и трёх нажатий на весь чертёж хватает;
//   **рука за ручку** — ручка перед вещью, и угол притягивается кратно 15°
//     (`WORKSHOP_TURN_SNAP_DEG`) — **тем же шагом**, которым магнит холста
//     держит углы стен (`render.draftSnap`). Стены квартиры стоят под этими
//     углами, и вещь у стены — под ними же. Alt снимает притяжку, как и на
//     вершине: остаётся целый градус;
//   **поле числа** — любой целый градус без всяких шагов. Свободный ввод
//     остаётся старшим: шаг — это удобство, а не правило, и у наклонной стены
//     мансарды он не должен мешать.
//
// Полоса (`shape: "polyline"`) поворота не имеет вовсе: её форма задана
// точками, и «угол» у неё был бы третьим мнением рядом с ними. Поэтому ни
// поля, ни ручки, ни прочерка — строки просто нет (см. `syncObject`).

/** Шаг кнопки и клавиши: четверть оборота. */
export const WORKSHOP_TURN_STEP_DEG = 90;

/**
 * Шаг клавиш `Q` и `E` — половина четверти (таск 168, G249). Слова заказчика:
 * «плюс поворот на 45 градусов сделай и при размещении объекта по Q/E».
 *
 * Четыре двери к одному числу остаются каждая при своём шаге, и шаги не
 * спорят, а вкладываются друг в друга: `R` — 90°, `Q`/`E` — 45°, ручка — 15°,
 * поле — любой целый градус. Косой угол 45° нужен ровно там, где его просят, —
 * срезанный угол кухни, диван к углу комнаты, — и четвертью оборота он не
 * набирается вовсе, а ручкой набирается тремя шагами по 15°.
 */
export const WORKSHOP_TURN_HALF_DEG = 45;

/** Шаг руки — тот же, которым магнит холста держит углы стен (`SNAP_STEP_DEG`). */
export const WORKSHOP_TURN_SNAP_DEG = SNAP_STEP_DEG;

/** Дальше этого «спинкой к стене» стену не ищет: рядом её нет. */
export const WORKSHOP_TURN_WALL_MM = 3000;

// Ручка поворота стоит **перед вещью**, в точках экрана от середины её переда:
// ближе — садится на сам габарит, дальше — отрывается от вещи и читается как
// чужая.
//
// Радиус — радиус ручки поворота подписи (`render.LABEL_TURN_RADIUS`), и
// рисуется она тем же `drawLabelTurn` (таск 168, G250). Слова заказчика: «а
// так же у объекта при выделении кнопка поворота, **как и у подписи метки**».
// До этого таска ручек поворота в сборке было две, и разного в них было три
// вещи: мера (7 точек против 9), рисунок (своё кольцо с дугой против белого
// кружка со стрелкой на дуге) и ответ на клик без движения (вещь молчала,
// подпись поворачивалась). Осталось одно отличие, и оно от места: ручка
// подписи сидит на самой подписи, а ручке вещи до вещи 26 точек — поэтому у
// неё есть поводок, иначе кружок в стороне читался бы ничьим.
const WORKSHOP_TURN_GAP_PX = 26;
const WORKSHOP_TURN_HANDLE_PX = LABEL_TURN_RADIUS;

// Отступ строки размеров под габаритом призрака. Восемь точек — та же мера, на
// которой над габаритом стояло имя вещи, пока подписи вещей на чертеже были
// (таск 258, G399): строка снаружи, впритык к габариту, а не поперёк него.
const WORKSHOP_GHOST_LINE_GAP_PX = 8;

/** Угол в целых градусах одного оборота — правило модели (`schemeObjectTurnDeg`). */
export function workshopTurnDeg(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return ((Math.round(number) % 360) + 360) % 360;
}

/** Повернуть на столько-то: кнопка, клавиша и «к стене» считают одним местом. */
export function workshopTurnBy(turnDeg, deltaDeg) {
  return workshopTurnDeg((Number(turnDeg) || 0) + (Number(deltaDeg) || 0));
}

/**
 * Куда вещь **смотрит** на чертеже.
 *
 * При нулевом повороте перёд уходит вниз по листу — туда, куда смотрит вещь,
 * приставленная к верхней стене комнаты. Это не выбор окна: ровно так читает
 * поворот модель в объёме (`volume.volumeObjectFrame`, таск 155), где доля
 * −0,5 по глубине лежит на той стороне, где `y` больше. Ось здесь одна и та
 * же — поперечная ось вещи, `workshopAxes(turnDeg).n`, — и второго описания
 * переда в сборке быть не должно: разойдись они, ручка поворота смотрела бы в
 * одну сторону, а фасад шкафа в объёме — в другую.
 */
export function workshopFrontAxis(turnDeg) {
  return workshopAxes(turnDeg).n;
}

/** Середина переда вещи в миллиметрах — там, где стоит ручка поворота. */
export function workshopFrontMidMm(object) {
  if (!object || object.shape === "polyline") return null;
  const corners = schemeObjectCorners(object);
  if (corners.length < 4) return null;
  return { x: (corners[2].x + corners[3].x) / 2, y: (corners[2].y + corners[3].y) / 2 };
}

/**
 * Ручка поворота выделенного прямоугольника: перед вещью, на поводке от
 * середины её переда. Ею она и показывает, куда вещь смотрит, — поэтому
 * отдельной приметы переда у выделенного нет, их было бы две.
 *
 * `null` — у полосы и у вещи без габарита: поворачивать нечего.
 */
export function workshopTurnHandle(object, view) {
  const frontMm = workshopFrontMidMm(object);
  if (!frontMm) return null;
  const from = planToScreen(frontMm, WORKSHOP_UNIT, view);
  const axis = workshopFrontAxis(object.turnDeg);
  return {
    kind: "turn",
    index: 0,
    x: from.x + axis.x * WORKSHOP_TURN_GAP_PX,
    y: from.y + axis.y * WORKSHOP_TURN_GAP_PX,
    r: WORKSHOP_TURN_HANDLE_PX,
    from,
  };
}

/**
 * Угол, при котором вещь смотрит **в точку под рукой**. Считается от середины
 * вещи: ручка ходит по кругу, и радиус в ответ не входит — важно только
 * направление.
 *
 * `free` (зажатый Alt) — целый градус, как и на вершине; без него угол
 * притягивается кратно 15°. `null` — рука ровно в середине вещи, направления
 * нет, и выдумывать его нельзя.
 */
export function workshopTurnToward(object, pointMm, options = {}) {
  if (!object || object.shape === "polyline" || !object.atMm || !pointMm) return null;
  const dx = Number(pointMm.x) - Number(object.atMm.x);
  const dy = Number(pointMm.y) - Number(object.atMm.y);
  if (!(Math.hypot(dx, dy) > 0)) return null;
  // Обратный ход к `workshopFrontAxis`: перёд равен {−sin, cos}, значит угол
  // читается из направления как `atan2(−x, y)`.
  const degrees = (Math.atan2(-dx, dy) * 180) / Math.PI;
  const step = options.free ? 1 : WORKSHOP_TURN_SNAP_DEG;
  return workshopTurnDeg(Math.round(degrees / step) * step);
}

/**
 * Угол, при котором вещь стоит **спинкой к ближайшей стене**.
 *
 * Притяжка названа вслух и остаётся **ручной** (таск 164): при постановке вещь
 * сама не доворачивается. Унитаз у стены действительно всегда к ней спиной, но
 * человек ставит и нарочно — косой умывальник в углу, диван посреди комнаты, —
 * и правило «рядом стена, значит повернуть» спорило бы с набранным им числом.
 * Поэтому это кнопка: нажал — довернулось, не нажал — стоит как поставил.
 *
 * Стена даёт **ось**, а не направление: ширина вещи ложится вдоль стены, а
 * перёд уходит на ту сторону, где вещь стоит. Вещь ровно на линии стены
 * (колонна в стене) стороны не называет — тогда из двух перпендикуляров
 * берётся тот, что ближе к нынешнему углу: доворот не должен разворачивать
 * вещь на пол-оборота без повода.
 *
 * `null` — поворачивать нечего (полоса) или стены ближе `limitMm` нет.
 */
export function workshopWallTurnDeg(walls, object, limitMm = WORKSHOP_TURN_WALL_MM) {
  if (!object || object.shape === "polyline" || !object.atMm) return null;
  const at = { x: Number(object.atMm.x), y: Number(object.atMm.y) };
  let best = null;
  for (const wall of walls || []) {
    if (!wall || !wall.aMm || !wall.bMm) continue;
    const axis = wallVectors(wall);
    if (!axis) continue;
    const gap = segmentDistanceMm(at, wall.aMm, wall.bMm);
    if (gap > limitMm) continue;
    if (!best || gap < best.gap) best = { gap, axis, wall };
  }
  if (!best) return null;
  // Сторона, на которой стоит вещь: от ближней точки стены к её середине.
  const span = { x: Number(best.wall.bMm.x) - Number(best.wall.aMm.x), y: Number(best.wall.bMm.y) - Number(best.wall.aMm.y) };
  const length = Math.hypot(span.x, span.y);
  const along = Math.max(
    0,
    Math.min(1, ((at.x - Number(best.wall.aMm.x)) * span.x + (at.y - Number(best.wall.aMm.y)) * span.y) / (length * length)),
  );
  const near = { x: Number(best.wall.aMm.x) + span.x * along, y: Number(best.wall.aMm.y) + span.y * along };
  const side = { x: at.x - near.x, y: at.y - near.y };
  const sides = [best.axis.n, { x: -best.axis.n.x, y: -best.axis.n.y }];
  const turns = sides.map((axis) => workshopTurnDeg((Math.atan2(-axis.x, axis.y) * 180) / Math.PI));
  if (Math.hypot(side.x, side.y) >= 1) {
    const pick = sides[0].x * side.x + sides[0].y * side.y >= 0 ? 0 : 1;
    return turns[pick];
  }
  const now = workshopTurnDeg(object.turnDeg);
  const away = (turn) => Math.min(((turn - now) % 360 + 360) % 360, ((now - turn) % 360 + 360) % 360);
  return away(turns[0]) <= away(turns[1]) ? turns[0] : turns[1];
}

/**
 * Что встанет по клику: прямоугольник серединой под курсор, с теми размерами и
 * тем углом, которые стоят в колонке.
 *
 * **Одна дверь для призрака и для постановки** (таск 164): призрак под рукой
 * рисуется из этого же ответа, которым `placeObject` зовёт модель. Разойдись
 * они — человек видел бы один угол, а ставил другой, и это была бы та самая
 * ложь, которой окно не должно говорить.
 */
export function workshopObjectRectAt(sizes, pointMm) {
  if (!sizes || !pointMm) return null;
  return {
    shape: "rect",
    atMm: { x: Number(pointMm.x), y: Number(pointMm.y) },
    widthMm: Number(sizes.widthMm),
    depthMm: Number(sizes.depthMm),
    turnDeg: workshopTurnDeg(sizes.turnDeg),
  };
}

/**
 * Куда встанет вещь по клику: **в ту самую точку, из которой нарисован
 * призрак** (таск 168, G248).
 *
 * Жалоба заказчика «просто тыкаешь и куда-то рядом встало» оказалась буквальной
 * и считается числами. Призрак считался из события движения руки, а клик — из
 * события **отпускания** кнопки, и между ними разрешена вся мерка «рука
 * поехала» (`workshopHandMoved`: три точки у мыши, десять у пальца): меньший
 * сдвиг кликом и остаётся, иначе жест стал бы панорамой. Сами по себе эти
 * точки ничего не стоят — но притяжка
 * к узлам сетки делит лист на клетки по 500 мм, и граница клетки шириной в
 * одну точку проходит через каждую. Дрогнула рука на две точки поперёк такой
 * границы — и вещь уехала на **полметра** от обещанного.
 *
 * Снято живьём на объекте заказчика (сетка 500 мм, 13,5 мм в точке экрана):
 * рука стоит на `y = 384`, призрак показывает узел −500 мм; кнопка отпущена на
 * `y = 382` — вещь встала на −1000 мм. Тот же клик без дрожи даёт −500 мм.
 *
 * Поэтому точка берётся у призрака, а не у события. Сырой курсор остаётся
 * запасным путём для случая, когда призрака нет вовсе: палец на сенсорном
 * экране касается, не наведя, и показать ему было нечего.
 *
 * `free` (зажатый Alt) снимает притяжку, и это признак самой точки, а не
 * события: нажали Alt, не двинув рукой, — призрак про это не знает, и точка
 * считается заново, по курсору.
 */
export function workshopPlacePointMm(ghost, free, cursorMm) {
  if (!ghost || !ghost.pointMm || Boolean(ghost.free) !== Boolean(free)) return cursorMm;
  return ghost.pointMm;
}

// ——— полоса правится как ломаная метки (таск 137, G194) ———————————————————
//
// Четыре движения, и все четыре взяты у холста: вершину двигают, ручка на
// середине отрезка разбивает его, ручка за концом продолжает полосу, двойной
// клик по вершине её убирает. Геометрия ручек, порядок спора за клик и их
// рисунок — те самые, что у ломаной метки и контура помещения
// (`render.pathEditHandles`, `hitPathHandle`, `drawPathHandles`): второй руки у
// человека нет, и второго правила здесь не заводится.
//
// Повторён только **список точек**: у метки его правит `model.moveMarkPoint` и
// соседи, а у объекта схемы точки лежат в `pointsMm`, и своего мутатора окно не
// пишет — считает новый список и отдаёт его `updateSchemeObject`. Ровно так же
// устроен перенос вершины цепочки стен (`workshopMoveVertex`, таск 125).

function workshopPointsOf(pointsMm) {
  return (Array.isArray(pointsMm) ? pointsMm : []).map((point) => ({ x: point.x, y: point.y }));
}

function workshopInside(points, index) {
  return Number.isInteger(index) && index >= 0 && index < points.length;
}

export function workshopPointsMove(pointsMm, index, pointMm) {
  const points = workshopPointsOf(pointsMm);
  if (!workshopInside(points, index) || !pointMm) return null;
  points[index] = { x: pointMm.x, y: pointMm.y };
  return points;
}

/** Новая вершина встаёт **за** `index` — на отрезке от неё к следующей. */
export function workshopPointsInsert(pointsMm, index, pointMm) {
  const points = workshopPointsOf(pointsMm);
  if (!workshopInside(points, index) || !pointMm) return null;
  points.splice(index + 1, 0, { x: pointMm.x, y: pointMm.y });
  return points;
}

/**
 * Продолжение полосы — за любой её конец. Отдельно от вставки по той же
 * причине, по которой у метки отдельная `extendMarkLine`: продолжить с головы
 * вставкой «после индекса» можно было бы только перевернув список, а порядок
 * вершин значащий — по нему идёт подпись и считается развёртка.
 */
export function workshopPointsExtend(pointsMm, end, pointMm) {
  const points = workshopPointsOf(pointsMm);
  if (points.length === 0 || !pointMm) return null;
  const added = { x: pointMm.x, y: pointMm.y };
  if (end === "start") return [added, ...points];
  if (end === "end") return [...points, added];
  return null;
}

/**
 * Убрать вершину. Список считается даже тогда, когда он станет короче двух
 * вершин: **отказывает модель** (`schemeObjectShortLine`) и её же словами —
 * второго свода правил в окне нет, как и у проёмов (таск 126).
 */
export function workshopPointsRemove(pointsMm, index) {
  const points = workshopPointsOf(pointsMm);
  if (!workshopInside(points, index)) return null;
  points.splice(index, 1);
  return points;
}

/**
 * Источники притяжки при правке вершины — правило холста (`canvasPathSnap`)
 * буква в букву: опора идёт **последней** (от неё `draftSnap` отмеряет угол
 * кратно 15°), правимая вершина в источники не попадает — сама с собой она не
 * выравнивается.
 *
 * Сам холст этого не отдаёт: его `canvasPathSnap` прибит к синглтон-состоянию
 * и к его схеме. Повторено поэтому не поведение, а три строки выборки.
 */
export function workshopPathSources(pointsMm, anchorIndex, skipIndex) {
  const points = workshopPointsOf(pointsMm);
  const anchor = points[anchorIndex] || points[0];
  if (!anchor) return [];
  const sources = points.filter((point, at) => at !== skipIndex && at !== anchorIndex);
  return [...sources, anchor];
}

/** Какая вершина служит опорой угла, когда двигают ручку `handle`. */
export function workshopPathAnchor(points, handle) {
  if (!handle) return { anchorIndex: 0, skipIndex: -1 };
  if (handle.kind !== "vertex") return { anchorIndex: handle.index, skipIndex: -1 };
  const last = points.length - 1;
  // У прямоугольника углы — кольцо: опора первого угла последний, а не второй.
  const ring = points.length === 4 && handle.ring;
  const index = Number(handle.index);
  if (index > 0) return { anchorIndex: index - 1, skipIndex: index };
  return { anchorIndex: ring ? last : Math.min(1, last), skipIndex: index };
}

/**
 * Ручки выделенного объекта. Прямоугольнику полагаются **углы и поворот**:
 * вставить в него пятый угол и продолжить его некуда — он не путь. Полосе
 * достаётся весь набор пути, какой правит ломаную метки, а поворота у неё нет
 * вовсе (таск 164).
 *
 * Ручка поворота идёт **последней**: спор за клик решается порядком, и угол
 * вещи старше её поворота — он стоит на самом габарите, а поворот снаружи.
 */
export function workshopObjectHandles(object, view) {
  if (!object) return [];
  if (object.shape === "polyline") {
    return pathEditHandles(WORKSHOP_UNIT, { points: object.pointsMm || [], closed: false }, view);
  }
  const corners = pathVertexHandles(WORKSHOP_UNIT, schemeObjectCorners(object), view).map((handle) => ({
    ...handle,
    ring: true,
  }));
  const turn = workshopTurnHandle(object, view);
  return turn ? [...corners, turn] : corners;
}

/**
 * **Одна дверь для предпросмотра и для записи.** Пока тащат — кадр рисуется из
 * этого патча, по отпусканию он же уходит в `updateSchemeObject`. Разойдись эти
 * два пути — призрак обещал бы одно, а в объект уходило бы другое.
 *
 * `options.free` — зажатый Alt: он нужен ручке поворота (целый градус вместо
 * шага 15°) и приходит обоими путями из одного места, `drag.free`.
 */
export function workshopObjectPatch(object, handle, toMm, options = {}) {
  if (!object || !handle || !toMm) return null;
  if (object.shape !== "polyline") {
    if (handle.kind === "turn") {
      const turnDeg = workshopTurnToward(object, toMm, options);
      return turnDeg === null ? null : { turnDeg };
    }
    return handle.kind === "vertex" ? workshopRectCornerPatch(object, handle.index, toMm) : null;
  }
  const points = object.pointsMm || [];
  const next =
    handle.kind === "vertex"
      ? workshopPointsMove(points, handle.index, toMm)
      : handle.kind === "insert"
        ? workshopPointsInsert(points, handle.index, toMm)
        : handle.kind === "extend"
          ? workshopPointsExtend(points, handle.end, toMm)
          : null;
  return next ? { pointsMm: next } : null;
}

/**
 * Где стоит длина набираемого отрезка (G195). Слова заказчика: «в процессе
 * рисования **над текущей линией** указывай ей длину при рисовании».
 *
 * Середина отрезка, сдвиг по нормали — и всегда в сторону меньшего `y`, то
 * есть вверх по экрану: подпись над линией, а не под ней, с какого конца её ни
 * рисуй. `null` — отрезка ещё нет, и мерить нечего.
 */
export function workshopLengthAt(a, b, gap) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return null;
  const normal = { x: -dy / length, y: dx / length };
  const side = normal.y <= 0 ? 1 : -1;
  return {
    x: (a.x + b.x) / 2 + normal.x * side * gap,
    y: (a.y + b.y) / 2 + normal.y * side * gap,
  };
}

/**
 * Что под курсором на чертеже. Старшинство названо здесь целиком, потому что
 * спорят теперь пятеро:
 *
 *   1. **ручки выделенного** — створки у двери, углы и вершины у объекта. Ими
 *      его и правят, и стоят они поверх самой вещи;
 *   2. **вершина стены** — ею правят угол, промах по ней обиднее всего;
 *   3. **проём** — он лежит в стене, и клик по нему должен брать его, а не
 *      стену под ним;
 *   4. **объект на полу** — он внутри комнаты, стен там обычно нет;
 *   5. **тело стены** — последнее, и порог растёт с толщиной.
 *
 * `hiddenObjectIds` — вещи, спрятанные с экрана (таск 154, G223): их не видно,
 * значит и взять их нельзя. Иначе человек тащил бы за угол то, чего на поле
 * нет, и объяснить это было бы нечем.
 */
export function workshopRoomManual(project, schemeId, roomId, pointsMm) {
  const sheet = workshopEnsureSheet(project, schemeId).project;
  const points = pointsMm.map((point) => planMmToFraction(sheet, schemeId, point));
  if (points.some((point) => !point)) return { ok: false, reason: "noBridge" };
  return { ok: true, ...addOutline(sheet, { schemeId, roomId, points }) };
}

export function workshopRoomTrace(project, schemeId, roomId, pointMm) {
  const point = planMmToFraction(project, schemeId, pointMm);
  const found = point ? roomTraceAt(project, schemeId, point) : { ok: false, reason: "noBridge" };
  if (!found.ok) return found;
  return { ...found, ...addOutline(project, { schemeId, roomId, points: found.points }) };
}

export function workshopPick(project, schemeId, pointMm, view, selected, hiddenObjectIds) {
  const walls = wallsOnScheme(project, schemeId);
  const zoom = Number(view && view.zoom) > 0 ? Number(view.zoom) : 1;
  const vertexMm = WORKSHOP_VERTEX_PX / zoom;
  const slackMm = WORKSHOP_WALL_PX / zoom;
  // Ручки правки живут **в экранных пикселях** — порог у них свой и тот же, что
  // на холсте: `hitPathHandle` считает по радиусу самой ручки.
  if (selected && selected.kind === "object") {
    const object = findSchemeObject(project, selected.id);
    const handle = object
      ? hitPathHandle(workshopObjectHandles(object, view), planToScreen(pointMm, WORKSHOP_UNIT, view))
      : null;
    if (handle) return { kind: "objectHandle", id: object.id, handle };
  }
  if (selected && selected.kind === "opening") {
    const opening = findOpening(project, selected.id);
    const wall = opening ? findWall(project, opening.wallId) : null;
    const leaf = wall && openingHasLeaf(opening.kind) ? drawingDoorLeaf(wall, opening) : null;
    if (leaf) {
      if (Math.hypot(pointMm.x - leaf.hinge.x, pointMm.y - leaf.hinge.y) <= vertexMm) {
        return { kind: "hinge", id: opening.id };
      }
      if (Math.hypot(pointMm.x - leaf.tip.x, pointMm.y - leaf.tip.y) <= vertexMm) {
        return { kind: "swing", id: opening.id };
      }
    }
  }
  let vertex = null;
  for (const wall of walls) {
    for (const end of ["aMm", "bMm"]) {
      const gap = Math.hypot(pointMm.x - wall[end].x, pointMm.y - wall[end].y);
      if (gap <= vertexMm && (!vertex || gap < vertex.gap)) {
        vertex = { gap, wallId: wall.id, atMm: { x: wall[end].x, y: wall[end].y } };
      }
    }
  }
  if (vertex) return { kind: "vertex", id: vertex.wallId, wallId: vertex.wallId, atMm: vertex.atMm };
  for (let index = walls.length - 1; index >= 0; index -= 1) {
    const wall = wallBodyGeometry(walls[index]);
    const limit = Math.max(slackMm, Number(wall.thicknessMm) / 2);
    for (const opening of openingsInWall(project, wall.id)) {
      const span = drawingOpeningSpan(wall, opening);
      if (!span) continue;
      const along = (pointMm.x - wall.aMm.x) * span.u.x + (pointMm.y - wall.aMm.y) * span.u.y;
      const across = Math.abs((pointMm.x - wall.aMm.x) * span.n.x + (pointMm.y - wall.aMm.y) * span.n.y);
      if (along >= opening.atMm && along <= opening.atMm + opening.widthMm && across <= limit) {
        return { kind: "opening", id: opening.id, wallId: wall.id };
      }
    }
  }
  const hiddenObjects =
    hiddenObjectIds instanceof Set ? hiddenObjectIds : new Set(hiddenObjectIds || []);
  const objects = schemeObjectsOnScheme(project, schemeId).filter((object) => !hiddenObjects.has(object.id));
  for (let index = objects.length - 1; index >= 0; index -= 1) {
    if (drawingHitObject(effectiveSchemeObject(project,objects[index]), pointMm, slackMm)) {
      return { kind: "object", id: objects[index].id };
    }
  }
  for (let index = walls.length - 1; index >= 0; index -= 1) {
    const wall = wallBodyGeometry(walls[index]);
    const limit = Math.max(slackMm, Number(wall.thicknessMm) / 2);
    if (segmentDistanceMm(pointMm, wall.aMm, wall.bMm) <= limit) {
      return { kind: "wall", id: wall.id, wallId: wall.id, atMm: null };
    }
  }
  return null;
}

/**
 * Что выделяет жест: **вещь, а не ручку**. Взялись за вершину стены — выделена
 * стена, за угол объекта — объект. Ручка это жест, а не то, что правят, и
 * выделенная «ручка» оставила бы колонку свойств без предмета: ни полей, ни
 * вида, ни размеров (найдено живым прогоном таска 137 — первая же правка угла
 * опустошила колонку).
 *
 * `WORKSHOP_SUBJECTS` — всё, чем выделение бывает: на этот список смотрят и
 * три списка правой колонки, и `aliveSelection()`.
 */
export const WORKSHOP_SUBJECTS = ["wall", "opening", "object", "outline"];

export function workshopSelectionOf(pick) {
  if (!pick) return null;
  if (pick.kind === "vertex") return { kind: "wall", id: pick.wallId };
  if (pick.kind === "objectHandle") return { kind: "object", id: pick.id };
  return WORKSHOP_SUBJECTS.includes(pick.kind) ? { kind: pick.kind, id: pick.id } : null;
}

/**
 * Что должно влезть в окно: нарисованное и — когда она ложится — подложка.
 * Ни того, ни другой нет — лист `WORKSHOP_EMPTY_MM` вокруг нуля.
 */
export function workshopExtentMm(project, schemeId, placement) {
  const points = [];
  const bounds = drawingBoundsMm(project, schemeId);
  if (bounds) points.push({ x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.maxY });
  if (placement && placement.kind === "ready") {
    for (const corner of [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }]) {
      const mm = planFractionToMm(project, schemeId, corner);
      if (mm) points.push(mm);
    }
  }
  if (points.length === 0) {
    return {
      minX: -WORKSHOP_EMPTY_MM.widthMm / 2,
      minY: -WORKSHOP_EMPTY_MM.heightMm / 2,
      maxX: WORKSHOP_EMPTY_MM.widthMm / 2,
      maxY: WORKSHOP_EMPTY_MM.heightMm / 2,
    };
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/**
 * Зажать масштаб окна. Потолок остался доводом, хотя кадр теперь один:
 * `workshopFitView` зовут и с чужой мерой — из теста и из «Интерфейса
 * проекта», — и прибивать предел внутри значило бы прятать его от вызывающего.
 */
export function workshopClampZoom(zoom, max = WORKSHOP_ZOOM_MAX) {
  const value = Number(zoom);
  const ceiling = Number(max) > 0 ? Number(max) : WORKSHOP_ZOOM_MAX;
  if (!(value > 0)) return WORKSHOP_ZOOM_MIN;
  return Math.min(ceiling, Math.max(WORKSHOP_ZOOM_MIN, value));
}

/** Вписать габарит в окно — с запасом по краю, как `render.fitView` у холста. */
export function workshopFitView(extent, viewport, max = WORKSHOP_ZOOM_MAX) {
  const width = Math.max(1, extent.maxX - extent.minX);
  const height = Math.max(1, extent.maxY - extent.minY);
  const boxWidth = Math.max(1, Number(viewport && viewport.width) || 0);
  const boxHeight = Math.max(1, Number(viewport && viewport.height) || 0);
  const zoom = workshopClampZoom(Math.min(boxWidth / width, boxHeight / height) * 0.94, max);
  return {
    zoom,
    offsetX: boxWidth / 2 - ((extent.minX + extent.maxX) / 2) * zoom,
    offsetY: boxHeight / 2 - ((extent.minY + extent.maxY) / 2) * zoom,
  };
}

/**
 * Подсказка под полем — своя у каждого занятия. Одна на всех врала с той
 * минуты, как занятий стало три: про «вершину цепочки» читал человек, который
 * в это время ставил окно в стену. Чистая и вынесена наружу ради теста:
 * пропущенное занятие молча показало бы чужие слова.
 *
 * **Про стрелки и «+»/«−» дописано одной строкой на все занятия** (дефект D68,
 * таск 220, правило таска 213 «горячий ключ, о котором негде прочитать, всё
 * равно что его нет»). Клавиши эти от занятия не зависят вовсе — они про вид
 * поля, — и шесть копий в шести подсказках разошлись бы на первой же правке.
 * Привычные слова занятий при этом не переписаны ни в одном: про колесо и
 * Shift там сказано своим языком с самого начала (правило таска 182).
 *
 * **Про магнит угла — тем же приёмом** (таск 266, G386, `hintCorner`), но не ко
 * всем: он дописывается занятиям, где точку **кладут рукой**. У проёма ловить
 * угол нечего — он садится серединой в стену под курсором. «Выделение» строку
 * получило с таска 271: вершину, стену и вещь под рукой магнит ловит, и
 * умолчать об этом было бы тем же, чем умолчать о клавише (правило таска 213).
 * У линейки про магнит сказано своими словами (`measure.hintDrawing`), и второй
 * раз повторять его не надо.
 */
export function workshopHint(tool, way, measuring = false) {
  // Линейка (таск 237) — поверх занятий: рука занята отрезком, и про стены с
  // проёмами рассказывать нечего. Ход по полю при этом тот же, и строка о нём
  // остаётся: вид возят из любого занятия.
  if (measuring) return strings.measure.hintDrawing + " " + strings.workshop.hintView;
  // Кому не дописывается: одному проёму — он садится серединой в стену под
  // курсором, и угла ему не надо. Занятию, которого не узнали, достаются слова
  // стен — и магнит вместе с ними: строка у них одна целиком.
  const corner = tool === "openings" ? "" : " " + strings.workshop.hintCorner;
  return workshopHintSubject(tool, way) + corner + " " + strings.workshop.hintView;
}

function workshopHintSubject(tool, way) {
  if (tool === "openings") return strings.workshop.hintOpenings;
  if (tool === "objects") {
    // Способов поставить объект три, и жесты у них разные (таск 137): про
    // «замкните контур» читал бы человек, который в эту минуту ставит радиатор
    // кликом.
    if (way === "contour") return strings.workshop.hintContour;
    if (way === "polyline") return strings.workshop.hintBand;
    return strings.workshop.hintObjects;
  }
  if (tool === "edit") return strings.workshop.hintEdit;
  return strings.workshop.hint;
}

/**
 * Строка под кнопками «Выделение · Добавление» — **одна на два зова**: кадр
 * колонки (`sync`) и шаг призрака проёма (таск 203, дефект D55).
 *
 * `refusal` — причина, по которой показанный призрак не сядет. Её место именно
 * здесь, строкой, а не плашкой: курсор идёт по стене десятками шагов в
 * секунду, и плашка на каждый шаг была бы не предупреждением, а помехой
 * (правило таска 180). Пока эту строку писали в двух местах врозь, одно из них
 * пережило переезд колонки, а другое — нет: таск 187 унёс `subjectNote` из
 * разметки, а две записи в него остались в разборе движения мыши, и
 * `ReferenceError` рвал кадр ровно там, где призрак обязан был появиться.
 *
 * Чистая и вынесена наружу ради теста: про что говорит строка, видно без
 * браузера.
 */
export function workshopModeNote({ anchorPick, splitPick, mode, tool, wallCount, refusal } = {}) {
  if (splitPick) return { text: strings.workshop.splitPickHint, bad: false };
  // Ждут щелчка по точке привязки (таск 208) — об этом строка и говорит, что
  // бы ни стояло в занятии: ожидание старше его, и щелчок уйдёт ему, а не
  // стене. Второй строки для этого не заводится — дверь к словам под кнопками
  // одна (таск 203).
  if (anchorPick) return { text: strings.workshop.anchorPickHint, bad: false };
  if (mode === "select") return { text: strings.workshop.modeSelectHint, bad: false };
  // Проём без стен поставить некуда, и сказать об этом надо здесь: в окне
  // «Что добавить» этого не видно — оно про вид и размеры, а не про то, что
  // на схеме.
  if (tool === "openings" && !(Number(wallCount) > 0)) {
    return { text: strings.workshop.openingNeedWall, bad: false };
  }
  // Красным — потому что то же самое в эту минуту краснеет под курсором:
  // строка объясняет призрак, а не заменяет его.
  if (refusal) return { text: String(refusal), bad: true };
  return { text: drawPickerHint(tool), bad: false };
}

/**
 * Подпись стены в списке: длина и толщина, а со своей высотой — и она
 * (правка после сборки сценариев). Стену высотой ноль иначе не отличить от
 * обычной, не выделив её.
 */
export function workshopWallNote(wall) {
  const own = wallOwnHeightMm(wall);
  if (own === 0) return text("workshop.listWallNoteNone", { length: wallLengthMm(wall) });
  if (own !== null) {
    return text("workshop.listWallNoteHeight", { length: wallLengthMm(wall), thickness: wall.thicknessMm, height: own });
  }
  return text("workshop.listWallNote", { length: wallLengthMm(wall), thickness: wall.thicknessMm });
}

/** Шаг, на который садится точка деления стены вне притяжки, мм. */
export const WORKSHOP_SPLIT_ROUND_MM = 10;
/** Насколько близко к примыканию точка деления к нему притягивается, точек экрана. */
export const WORKSHOP_SPLIT_SNAP_PX = 14;

/**
 * Где делить стену по месту руки (правка после сборки сценариев): отступ от
 * конца `a` — проекция руки на ось, притянутая к ближайшему примыканию другой
 * стены (`stops`, не дальше `snapMm`) или округлённая до
 * `WORKSHOP_SPLIT_ROUND_MM`. `free` (Alt) — миллиметр под рукой.
 *
 * `{atMm, snapped, ok, code}`: `code` — почему здесь делить нельзя (у конца,
 * по проёму); слово то же, каким откажет модель (`splitWall`).
 */
export function workshopSplitAt(wall, pointMm, { stops = [], snapMm = 0, free = false, openings = [] } = {}) {
  const vectors = wallVectors(wall);
  if (!vectors || !pointMm) return null;
  const raw = Math.max(
    0,
    Math.min(
      vectors.len,
      (Number(pointMm.x) - Number(wall.aMm.x)) * vectors.u.x + (Number(pointMm.y) - Number(wall.aMm.y)) * vectors.u.y,
    ),
  );
  let at = Math.round(raw);
  let snapped = false;
  if (!free) {
    let best = null;
    for (const stop of stops) {
      if (Math.abs(stop - raw) > snapMm) continue;
      if (best === null || Math.abs(stop - raw) < Math.abs(best - raw)) best = stop;
    }
    if (best !== null) {
      at = best;
      snapped = true;
    } else {
      at = Math.round(raw / WORKSHOP_SPLIT_ROUND_MM) * WORKSHOP_SPLIT_ROUND_MM;
    }
  }
  const length = wallLengthMm(wall);
  let code = null;
  if (at < WALL_SPLIT_MIN_MM || at > length - WALL_SPLIT_MIN_MM) code = "wallSplitEnd";
  else if (openings.some((item) => at > Number(item.atMm) && at < Number(item.atMm) + Number(item.widthMm))) {
    code = "wallSplitOpening";
  }
  return { atMm: at, snapped, ok: code === null, code };
}

/**
 * Строка состояния схемы: какой это из трёх случаев, что в чертеже и сколько
 * стен. Чистая — слова про случай «молча рисовать в никуда нельзя» решаются
 * здесь и проверяются без браузера.
 */
/**
 * Строки трёх списков правой колонки режима «Чертёж» (таск 153, разделены в
 * таске 187).
 *
 * Заказчик: правая панель своя в каждом режиме, и в чертеже это «список
 * элементов чертежа с глазками видимости» (таск 153), а потом — «справа раздели
 * в 3 отдельных списка раскрывающихся и не объединяй в группу Элементы
 * чертежа» (таск 187, G280). Поэтому порода у группы осталась, а **заголовка у
 * неё больше нет**: имена разделов стоят в разметке (`panels.drawWalls` и
 * соседи), и второго имени у списка быть не должно.
 *
 * Порядок — **модельный** (`wallsOnScheme`, `openingsInWall`,
 * `schemeObjectsOnScheme`), своей сортировки не заводится: разойдись она с
 * чертежом — список перестал бы отвечать на «что я выделил». Стены названы так
 * же, как на чертеже и в развёртке (`wallName`), проёмы стоят под своей стеной
 * (их место на чертеже — в ней), объекты зовутся по виду.
 *
 * Чистая: панель из неё только рисует строки, и проверяется она тестом — иначе
 * расхождение имён со чертежом заметил бы только глаз.
 */
export function workshopListGroups(project, schemeId) {
  if (!project || !schemeId) return [];
  const walls = wallsOnScheme(project, schemeId);
  const wallRows = [];
  const openingRows = [];
  for (const wall of walls) {
    wallRows.push({
      kind: "wall",
      id: wall.id,
      label: text("workshop.listWall", { name: wallName(project, wall.id) }),
      note: workshopWallNote(wall),
    });
    for (const opening of openingsInWall(project, wall.id)) {
      openingRows.push({
        kind: "opening",
        id: opening.id,
        label: openingTitle(opening) || strings.workshop.opening,
        note: text("workshop.listOpeningNote", {
          wall: wallName(project, wall.id),
          width: opening.widthMm,
          height: opening.heightMm,
        }),
      });
    }
  }
  const objectRows = schemeObjectsOnScheme(project, schemeId).map((object) => {
    const name = schemeObjectNameOf(project, object);
    return {
      kind: "object",
      id: object.id,
      label: name || strings.workshop.object,
      note:
        object.shape === "polyline"
          ? text("workshop.listBandNote", { depth: object.depthMm })
          : text("workshop.listRectNote", { width: object.widthMm, depth: object.depthMm }),
    };
  });
  return [
    { kind: "wall", rows: wallRows },
    { kind: "opening", rows: openingRows },
    { kind: "object", rows: objectRows },
  ];
}

export function workshopStatus(project, schemeId, placement) {
  return workshopSummaryLines(project, schemeId, placement).join(" · ");
}

/**
 * То же самое строками — для сводки над полем (G228).
 *
 * Одна строка — один ответ: чем меряется план, сколько в чертеже стен, проёмов
 * и объектов. Разбирать обратно строку со всеми ними («сплитом по точке»)
 * нельзя: внутри частей точка тоже встречается.
 */
export function workshopSummaryLines(project, schemeId, placement) {
  const parts = [];
  if (placement.kind === "ready") {
    const size = planSizeMeters(project, schemeId);
    parts.push(
      size
        ? text("workshop.caseReady", { width: formatMeters(size.width), height: formatMeters(size.height) })
        : strings.workshop.caseReady,
    );
    if (placement.pending) parts.push(strings.workshop.caseNoOrigin);
    if (placement.turn) {
      parts.push(text("workshop.caseTurn", { turn: placement.turn }));
    }
  } else if (placement.kind === "noScale") {
    parts.push(strings.workshop.caseNoScale);
  } else {
    parts.push(strings.workshop.caseNoImage);
  }
  const bounds = drawingBoundsMm(project, schemeId);
  parts.push(
    bounds
      ? text("workshop.size", { width: bounds.widthMm, height: bounds.heightMm })
      : strings.workshop.sizeEmpty,
  );
  parts.push(text("workshop.wallCount", { count: wallsOnScheme(project, schemeId).length }));
  const openings = wallsOnScheme(project, schemeId).reduce(
    (total, wall) => total + openingsInWall(project, wall.id).length,
    0,
  );
  if (openings > 0) parts.push(text("workshop.openingCount", { count: openings }));
  const objects = schemeObjectsOnScheme(project, schemeId).length;
  if (objects > 0) parts.push(text("workshop.objectCount", { count: objects }));
  return parts;
}

// ——— окно ——————————————————————————————————————————————————————————————

// Что человек выбрал в окне — его рабочее место, а не свойство объекта: слои,
// притяжка и толщина новых стен живут в памяти страницы и переживают закрытие
// окна, но в `project.json` не попадают.
//
// **Шаг сетки из этого ряда ушёл** (таск 175, G258): заказчик попросил
// «сохраняй выбранное значение в проекте», и теперь он лежит в объекте
// (`model.gridStepOf`), а не здесь. Своей копии окно не держит — иначе два
// числа разошлись бы на первой же смене объекта.
// **Отметок слоёв здесь больше нет совсем** (таск 187, G281). Слова заказчика:
// «в левой колонке пункт „Слои“ убери, это же дубль вкладки Интерфейс проекта,
// просто почини то бы там работало и добавь недостающие пункты».
//
// И это была не просто пара лишних галок: подложка с чертежом стояли в двух
// местах порознь — здесь своей памятью страницы, а в «Интерфейсе» своей
// настройкой браузера, — и в режиме «Чертёж» работала эта пара, а та молчала.
// Теперь все четыре слоя чертежа (подложка, сетка, чертёж, объекты) и притяжка
// к узлам живут **в состоянии сеанса** (`app.js`) и в настройках браузера, а
// поле их только читает: одна отметка — один ответ на оба поля.
let workshopThicknessMm = WORKSHOP_THICKNESS_DEFAULT_MM;
let workshopWallAnchor = "center";
// Умолчания проёмов — по виду и на сеанс: поправил окно на 1300, и следующее
// окно встанет 1300, а дверь останется дверью.
let workshopOpeningKind = OPENING_KIND_DEFAULT;
let workshopOpeningSizes = JSON.parse(JSON.stringify(WORKSHOP_OPENING_DEFAULTS));
let workshopDoorHinge = OPENING_HINGES[0];
let workshopDoorSwing = OPENING_SWINGS[0];
// Отметка «стеклянная» у **нового** проёма (таск 215): та же природа, что у
// створки и размеров, — рабочее место, а не объект.
let workshopOpeningGlazed = false;
// Объекты: вид выбирается в колонке, размеры подставляются по виду, способ —
// от вида же (столешницу тянут полосой, остальное ставят прямоугольником).
// Что добавляли в прошлый раз (таск 133): вернулись в «Добавление» — вернулись
// к тому же, чем рисовали. Та же природа, что у толщины стен и шага сетки —
// рабочее место, а не объект.
let workshopAdding = "walls";
// Что поставит следующий клик — **ключ встроенного каталога** (таск 154).
// Прежде здесь стояло имя вида из справочника объекта, и у двух объектов с
// по-разному названными видами это имя значило разное. Радиатор остаётся
// умолчанием: ради него и столешницы объекты на чертеже и заведены.
let workshopObjectKey = "radiator";
// Способ, а не форма (таск 137): прямоугольник ставится кликом по умолчаниям
// **или** обводится контуром, и это один и тот же `shape: "rect"`.
let workshopObjectWay = WORKSHOP_OBJECT_WAYS[0];
let workshopObjectSizes = {};

// Краска самого окна. Цвета чертежа сюда не входят: их держит общий слой
// (`render.DRAWING_*`), и повтори их здесь — стена в окне и стена на холсте
// разошлись бы оттенком в первую же правку.
const WORKSHOP_PAPER = DRAWING_PAPER;
const WORKSHOP_ACCENT = DRAWING_ACTIVE;
const WORKSHOP_HANDLE = "#ffffff";
const WORKSHOP_ORIGIN = "#d1242f";
// Точка привязки (таск 205) — свой цвет, не красный нуля: два служебных знака
// одной краской человек принял бы за один и тот же, а стоят они в разных
// местах и значат разное.
const WORKSHOP_ANCHOR = "#8250df";
// Наложенный чужой чертёж (таск 208, G315) — «другим цветом» словами
// заказчика. Охра, и это единственный свободный угол палитры чертежа: своя
// стена почти чёрная (`DRAWING_WALL`), выделенная синяя (`DRAWING_ACTIVE`),
// вещь и знак привязки фиолетовые, нуль чертежа — чистый красный, сетка —
// холодный серый. Охра здесь одна тёплая и тусклая разом: с красным нулём её
// не спутать (тот яркий, тонкий и всегда один), с чёрной своей стеной — тем
// более, а на холодной сетке она не теряется. Вполсилы — потому что это
// калька **под** чертежом, а не второй чертёж: своё обязано остаться главным.
const WORKSHOP_OVERLAY = "#a8762f";
const WORKSHOP_OVERLAY_ALPHA = 0.45;

/**
 * Собрать мастерскую чертежа на основном экране (таск 153).
 *
 * Окна у мастерской больше нет: поле занимает основной экран, инструменты и
 * свойства стоят в верхнем блоке левой колонки, список элементов — в правой.
 * Полноэкранный показ даёт кнопка «Во весь экран» над полем, общая на все три
 * режима, — своей кнопки «Закрыть» у режима нет и быть не может.
 *
 * Масштаб плана задаётся в «Схемах» (G227): кнопка рядом с погашенной
 * отметкой подложки показывает план и начинает калибровку там.
 *
 * Поверхность **живёт дальше, когда режим сменили**: она только гаснет
 * (`visibility` в стилях). Поэтому человек, вернувшийся в «Чертёж», находит
 * тот же масштаб, тот же инструмент и тот же черновик — в объект при этом не
 * попадает ничего (G68).
 */
function createWorkshop({ api, hosts }) {
  const { getState, setState, notify, subscribe } = api;
  // Схема — та, что открыта в приложении, и она **меняется под поверхностью**:
  // выбрали другую в списке схем — чертят её же, не выходя из режима. Прежде
  // окно открывалось на одну схему и закрывалось, чтобы сменить её.
  let schemeId = getState().schemeId;
  let workshopProjectId = getState().project.id;
  if (!findScheme(getState().project, schemeId)) return null;

  // Чем мастерская занята при открытии: подложка без калибровки — масштабом,
  // иначе стенами. Пришёл обводить план — первым делом видит план.
  let tool = workshopInitialTool(getState().project, schemeId);
  let view = { zoom: 1, offsetX: 0, offsetY: 0 };
  let fitted = false;
  // Отметка последней записи общего места (G276, D59): по ней видно, своё оно
  // или поставил кто-то другой — план, объём или память вида.
  let placeStamp = 0;
  let draft = null; // {points: [мм], cursor: мм, snap: результат притяжки}
  // Единственный предмет получает прежние карточку и ручки. Группа — нет.
  let selected = null; // одиночный элемент сохраняет существующие ручки и карточку
  let selectedItems = []; // смешанный выбор стен, проёмов и вещей
  let boxMode = false;
  let selectionSync = false;
  let spacePan = false;
  let selectionBox = null;
  // Призрак проёма под курсором и причина, по которой он не сядет: считается
  // той же попыткой записи, что и сам клик, поэтому красным он становится
  // ровно тогда, когда клик не прошёл бы.
  let ghost = null;
  // Где стоит призрак вещи (таск 164) — **точка, а не вещь**: сама вещь
  // считается на кадре, `workshopObjectRectAt` по полям колонки. Храни тут
  // готовый прямоугольник — и он остался бы со старым углом, когда угол
  // поправили, не двигая руки: поле уже 90°, а под рукой по-прежнему 0°.
  // Найдено живым прогоном таска 164.
  //
  // `{pointMm, free}` (таск 168): рядом с точкой лежит примета Alt, которой
  // она посчитана, — по ней `workshopPlacePointMm` решает, годится ли показанная
  // точка для клика. Из этой же точки вещь и встаёт: что показано, то и встало.
  let objectGhost = null;
  // Ждут ли щелчка по точке привязки (таск 208, G314) — `{pointMm}` или `null`.
  //
  // Устроено призраком вещи, а не третьим режимом: `tool` не трогается вовсе,
  // и поставленная точка возвращает человека ровно туда, где он был, — в своё
  // занятие и со своим выделением. Режим пришлось бы вписывать в
  // `WORKSHOP_MODES`, в ряд кнопок и в лесенку Esc, и он **залипал бы**:
  // поставил точку — а ты всё ещё «в привязке».
  //
  // Точка в поле та же, что у призрака: где показано — там и встанет (правило
  // чертежа, T164 и T168). Рука ушла с поля — `pointMm` пуст и призрака нет:
  // обещать постановку там, куда клик не дойдёт, нельзя.
  let anchorPick = null;
  // Ожидание щелчка по месту деления стены (правка после сборки сценариев):
  // `{wallId, at}` — какую стену и где сейчас черта под рукой.
  let splitPick = null;
  // Скаты потолка (ADR 043): `null` — инструмент закрыт; иначе `{draft, chosen}`,
  // где `draft` — участок, который обводят (`{points, cursor}`), а `chosen` —
  // выбранный скат (`{outlineId, index}`). Устроено ожиданием поверх занятия,
  // как деление стены: `tool` не трогается, и «Готово» возвращает человека туда,
  // где он был.
  let slopeMode = null;
  let slopeHover = null;
  let freshSlopeVertex = null;
  let drag = null;
  let pan = null;
  // Нажатие, которое ещё не решило, чем станет: клик занятия или панорама.
  // Решает это сдвиг руки, а решение принимается по отпусканию — ровно как на
  // холсте (дефект D23, «навигация должна быть как и у схемы»).
  let press = null;
  let hover = null;
  // Ручка правки под курсором: бледная ручка разбивки становится под рукой тем
  // самым квадратом, который встанет на её место (`render.drawPathHandles`).
  let hoverHandle = null;
  // Вершина, которую ручка поставила сию минуту: `{id, index, at}`. Нужна ровно
  // для того же, для чего холсту (`canvasFreshVertex`) — чтобы двойной клик по
  // ручке разбивки не убирал ту вершину, которую сам только что и поставил.
  let freshVertex = null;
  let frame = 0;
  let closed = false;
  const fingers = new Map();
  // Ход по полю — общий механизм (`planNav.js`): стрелки с разгоном, колесо и
  // трекпад, щипок, «+» и «−». После сдвига кадр только перерисовывается,
  // после масштаба — ещё и пересобирается колонка (`sync`).
  const nav = createPlanNav({
    getView: () => view,
    setView: (next, how) => {
      view = { zoom: next.zoom, offsetX: next.offsetX, offsetY: next.offsetY };
      if (how === "zoom") sync();
      else paint();
    },
    clampZoom: (zoom) => workshopClampZoom(zoom, zoomCeiling()),
    box: () => viewport(),
    frames: { schedule: (fn) => (closed ? 0 : scheduleFrame(fn)), cancel: (id) => cancelFrame(id) },
  });

  // Полоса развёртки — тот же кирпич, что над основным холстом: сторона у них
  // общая (живёт в состоянии сеанса), и переключение в окне помнится, когда
  // окно закроют.
  const strip = createElevationStrip({
    onSide: (side) => setState({ wallSide: side }),
    // Переход на другую стену парой углов (таск 197, G302). Сторона встаёт
    // первой, стена второй: выделение у чертежа своё (`select` ведёт и его), и
    // кадра между двумя правками на экране не бывает — обе идут одной задачей.
    onWall: ({ wallId, side }) => {
      setState({ wallSide: side });
      select({ kind: "wall", id: wallId });
    },
    onClose: () => select(null),
    onViews: (value) => {
      setState({ elevationViews: value });
      setSetting(ELEVATION_VIEWS_SETTING, value);
    },
    views: getState().elevationViews !== false,
    // Нижняя граница масштаба мелких вещей (таск 179, D42): та же отметка, что
    // над холстом, и состояние у них общее.
    onGrow: (value) => {
      setState({ elevationGrow: value });
      setSetting(ELEVATION_GROW_SETTING, value);
    },
    grow: getState().elevationGrow === true,
  });
  const node = uiEl("canvas", { class: "workshop__canvas" });
  // Поле забирает фокус по нажатию: иначе после правки толщины фокус остаётся
  // в поле ввода, а Ctrl+Z там принадлежит браузеру — человек жмёт отмену над
  // чертежом и не получает ничего. То же правило, что у холста
  // (`canvasKeyboardOwner`): работают с чертежом — клавиатура его.
  const stage = uiEl("div", { class: "workshop__stage", attrs: { tabindex: "-1" } }, [node, strip.node]);
  const ctx = node.getContext ? node.getContext("2d") : null;

  // ——— левая часть: два уровня над полем ———
  //
  // Первый ряд отвечает на «чем я занят», второй — на «что добавляю», и второй
  // виден только в добавлении (таск 133, G184). Прежде оба вопроса отвечались
  // одним рядом кнопок, и первый в нём терялся: «Правку» заказчик не нашёл.
  const selectButton = uiButton(strings.workshop.modeSelect, {
    title: strings.workshop.modeSelectHint,
    on: { click: () => { boxMode = false; setMode("select"); sync(); } },
  });
  const addButton = uiButton(strings.workshop.modeAdd, {
    title: strings.workshop.modeAddHint,
    on: { click: () => setMode("add") },
  });
  const boxButton = uiButton(strings.workshop.selectBox, {
    title: strings.workshop.selectBoxHint,
    on: { click: () => { const next = !boxMode; setMode("select"); boxMode = next; sync(); } },
  });
  const groupStatus = uiEl("p", { class: "workshop__note" });
  const groupProperties = uiButton(strings.selectionEdit.open, { on: { click: () => openDrawingGroupProperties() } });
  const groupRemove = uiButton(strings.workshop.remove, {
    class: "ui-btn ui-btn--danger ui-btn--wide",
    on: { click: () => removeGroup() },
  });
  const groupPanel = uiEl("div", { class: "workshop__group ui-fields" }, [groupStatus, groupRemove]);
  groupPanel.hidden = true;
  // Две плашки поверх поля, по общему правилу всех трёх режимов (G228):
  // **подсказка слева** со знаком «?» — про руки, **сводка справа** со знаком
  // «i» — про чертёж (размеры плана, счёт стен, проёмов и объектов). Обе
  // сворачиваются и помнят себя порознь; кирпич один на сборку
  // (`panels/plate.js`).
  const hintPlate = createFieldPlate({ side: "left", setting: WORKSHOP_HINT_SETTING, collapsed: true });
  const summaryPlate = createFieldPlate({ side: "right", setting: WORKSHOP_SUMMARY_SETTING, collapsed: true });

  // ——— левая колонка: плашка «Что добавить» и ряд режимов ————————————————
  //
  // Всё остальное из колонки ушло (таск 187, G280, G281): ряд «Стены · Проёмы ·
  // Объекты» и настройки нового — в окно «Что добавить», параметры выделенного
  // — в его строку в правой колонке, слои и сетка — в «Интерфейс», высота стен
  // — под список стен. Осталось ровно то, что просил заказчик: «слева будет
  // выделение и добавление ровно как и для меток».
  //
  // Плашка устроена как плашка типа метки (`tools__type`): картинка, имя, то,
  // что поставит следующий клик, и слово «Выбрать». Она же дверь в окно.
  const addIcon = uiEl("span", { class: "workshop__thingIcon" });
  const addName = uiEl("span", { class: "workshop__thingName" });
  const addNote = uiEl("span", { class: "workshop__thingNote" });
  const addPlate = uiEl(
    "button",
    {
      class: "workshop__thing workshop__thing--add is-set",
      type: "button",
      title: strings.workshop.addPickHint,
      on: { click: () => chooseAdding() },
    },
    [
      addIcon,
      uiEl("span", { class: "workshop__thingText" }, [addName, addNote]),
      uiEl("span", { class: "workshop__thingPick", text: strings.workshop.addPick }),
    ],
  );
  // Что нарисовано на плашке: картинку зря не перерисовываем — `sync` зовут на
  // каждое движение мыши по полю.
  let addShown = null;
  const modeNote = uiEl("p", { class: "workshop__note" });

  // ——— правая колонка: три списка и параметры выделенного ————————————————
  //
  // Списки — три раздела разметки (`panels.drawWalls` и соседи), и каждый
  // листается вместе с колонкой. Параметры выделенного стоят **в его строке**,
  // как у метки в списке меток: пачка полей одна на породу и переезжает в ту
  // строку, которая выделена. Поэтому поля заводятся здесь по одному разу —
  // перерисовка списка их переставляет, а не пересоздаёт, и набранное число не
  // теряется от того, что соседняя стена сменила длину.
  const wallsList = uiEl("div", { class: "workshop__list" });
  const openingsList = uiEl("div", { class: "workshop__list" });
  const objectsList = uiEl("div", { class: "workshop__list" });

  const removeButton = () =>
    uiButton(strings.workshop.remove, {
      class: "ui-btn ui-btn--danger ui-btn--wide",
      on: { click: () => removeSelected() },
    });

  // ——— стена: толщина ———
  const wallLengthInput = uiNumber(1, DRAWING_MM_MAX);
  uiApply(wallLengthInput, () => applyWallLength());
  const wallAnchorInput = uiEl("select", { class: "ui-select" }, [
    uiEl("option", { value: "", text: "", disabled: true }),
    uiEl("option", { value: "center", text: strings.workshop.wallAnchorCenter }),
    uiEl("option", { value: "left", text: strings.workshop.wallAnchorLeft }),
    uiEl("option", { value: "right", text: strings.workshop.wallAnchorRight }),
  ]);
  wallAnchorInput.addEventListener("change", () => {
    const wall = selectedWall();
    if (!wall) return;
    try { commit(setWallThicknessAnchor(project(), wall.id, wallAnchorInput.value).project, strings.history.wallAnchor); }
    catch (error) { fail(error); sync(); }
  });
  const thicknessInput = uiNumber(0, WALL_THICKNESS_MM_MAX);
  uiApply(thicknessInput, () => applyThickness());
  const wallNote = uiEl("p", { class: "workshop__note" });
  // Причина, по которой число не взяли, — строкой под пачкой, у самого поля
  // (находка 9 разбора механик). Своя у каждой породы: пачка полей одна на
  // породу и переезжает в выделенную строку, значит и строка причины с ней.
  const wallBad = uiBadLine();
  // Своя высота стены (правка после сборки сценариев): пусто — как у
  // помещения, ноль — стены нет. Подсказкой стоит та высота, что будет без
  // своей: так видно, что именно перебивает число.
  const wallHeightInput = uiNumber(0, DRAWING_MM_MAX);
  uiApply(wallHeightInput, () => applyWallHeight());
  const wallHeightNote = uiEl("p", { class: "workshop__note" });
  const splitButton = uiButton(strings.workshop.wallSplit, {
    class: "ui-btn ui-btn--wide",
    title: strings.workshop.wallSplitHint,
    on: { click: () => startSplitPick() },
  });
  // Покраска сторон (правка без автопилота, 2026-10-25): «каждый отрезок
  // стены отдельно», а у отрезка между двумя помещениями — каждая сторона
  // своим цветом. Сторона названа, как у развёртки, — слева или справа по ходу
  // стены — и помещением за ней: по нему её и узнают.
  const wallPaintFallback = rgbToHex({ r: VOLUME_WALL_RGB[0], g: VOLUME_WALL_RGB[1], b: VOLUME_WALL_RGB[2] });
  const wallPaint = WALL_PAINT_SIDES.map((side) => {
    const label = uiEl("span", { class: "workshop__paintLabel" });
    const field = colorPaintField({
      label: strings.workshop.paint,
      fallback: wallPaintFallback,
      onPick: (color) => applyWallPaint(side, color),
    });
    return { side, label, field, row: uiEl("div", { class: "workshop__paintRow" }, [label, field.node]) };
  });
  // Помещения за сторонами спрашиваются щупом по контурам — не на каждое
  // движение мыши, а когда сменились объект или стена.
  let wallPaintShown = { project: null, wallId: null, labels: [] };
  // Стеклянная стена (правка 2026-10-27): «Стены тоже добавь возможность сделать
  // стеклянными, например в меню цвета». Отметка — в том же блоке краски: стекло
  // — тоже «чем стена выглядит». Пока она стоит, краска сторон не видна, и поля
  // краски гаснут, но краска в объекте остаётся.
  const glassWallBox = uiEl("input", { type: "checkbox" });
  glassWallBox.addEventListener("change", () => applyWallGlass(glassWallBox.checked));
  const glassWallRow = uiCheckRow(glassWallBox, strings.workshop.wallGlass, strings.workshop.wallGlassHint);
  const wallDetail = uiEl("div", { class: "workshop__detail ui-fields" }, [
    uiField(strings.workshop.wallLength, wallLengthInput),
    uiEl("p", { class: "workshop__note", text: strings.workshop.wallLengthHint }),
    uiField(strings.workshop.wallAnchor, wallAnchorInput),
    uiEl("p", { class: "workshop__note", text: strings.workshop.wallAnchorHint }),
    uiField(strings.workshop.thickness, thicknessInput),
    uiField(strings.workshop.wallHeight, wallHeightInput),
    wallHeightNote,
    wallBad,
    wallNote,
    uiEl("div", { class: "workshop__paint", title: strings.workshop.paintHint }, [
      uiEl("span", { class: "ui-field__label", text: strings.workshop.paint }),
      ...wallPaint.map((item) => item.row),
      glassWallRow,
    ]),
    splitButton,
    removeButton(),
  ]);

  // ——— проём: вид, отметка «стеклянная», размеры, место в стене, створка ———
  //
  // Вид выделенного проёма — **плашка с картинкой и именем**, а не ряд плиток
  // (таск 215). Плиток в каталоге шестнадцать, и рядом чипов они не влезли бы в
  // колонку 264 точки ни одной строкой; плашка — та же дверь в окно выбора, что
  // у вещи чертежа (`workshop__thing`), и ведёт она в ту же сетку плиток.
  const openingIcon = uiEl("span", { class: "workshop__thingIcon" });
  const openingName = uiEl("span", { class: "workshop__thingName" });
  const openingKindButton = uiEl(
    "button",
    { class: "workshop__thing", type: "button", on: { click: () => chooseOpeningKind() } },
    [openingIcon, openingName, uiEl("span", { class: "workshop__thingPick", text: strings.workshop.openingPick })],
  );
  let openingShown = null;
  // Отметка «стеклянная» (G321): одна на все виды дверей, и видна только у них.
  const glazeBox = uiEl("input", { type: "checkbox" });
  glazeBox.addEventListener("change", () => applyGlazed(glazeBox.checked));
  const glazeRow = uiCheckRow(glazeBox, strings.workshop.openingGlazed, strings.workshop.openingGlazedHint);
  const openingWidth = uiNumber(1, DRAWING_MM_MAX);
  const openingHeight = uiNumber(1, DRAWING_MM_MAX);
  const openingFloor = uiNumber(0, DRAWING_MM_MAX);
  const openingAt = uiNumber(0, DRAWING_MM_MAX);
  for (const input of [openingWidth, openingHeight, openingFloor, openingAt]) {
    uiApply(input, () => applyOpeningFields());
  }
  const hingeButton = uiButton("", {
    class: "ui-btn ui-btn--wide",
    on: { click: () => flipDoor("hinge") },
  });
  const swingButton = uiButton("", {
    class: "ui-btn ui-btn--wide",
    on: { click: () => flipDoor("swing") },
  });
  const doorFields = uiEl("div", { class: "ui-fields" }, [hingeButton, swingButton]);
  const openingNote = uiEl("p", { class: "workshop__note" });
  const openingBad = uiBadLine();
  const openingDetail = uiEl("div", { class: "workshop__detail ui-fields" }, [
    openingKindButton,
    glazeRow,
    uiField(strings.workshop.openingWidth, openingWidth),
    uiField(strings.workshop.openingHeight, openingHeight),
    uiField(strings.workshop.openingFloor, openingFloor),
    uiField(strings.workshop.openingAt, openingAt),
    doorFields,
    uiButton(strings.mounting.sections,{on:{click:()=>{const opening=selectedOpening();if(opening)openMountingEditor(api,{kind:"opening",id:opening.id});}}}),
    openingBad,
    openingNote,
    removeButton(),
  ]);

  // ——— вещь: сама вещь, габарит, поворот, высоты ———
  //
  // Плашка вещи осталась той же, что в таске 170, и ведёт в то же окно выбора
  // (`objectPicker.js`): здесь она меняет вещь у **выделенной**. Вещь, которой
  // поставят следующую, выбирают в окне «Что добавить» — плашкой в левой
  // колонке.
  const thingIcon = uiEl("span", { class: "workshop__thingIcon" });
  const thingName = uiEl("span", { class: "workshop__thingName" });
  const thingButton = uiEl(
    "button",
    { class: "workshop__thing", type: "button", on: { click: () => chooseThing() } },
    [thingIcon, thingName, uiEl("span", { class: "workshop__thingPick", text: strings.workshop.objectPick })],
  );
  let thingShown = null;
  const objectWidth = uiNumber(1, DRAWING_MM_MAX);
  const objectDepth = uiNumber(1, DRAWING_MM_MAX);
  const objectTurn = uiNumber(0, 359);
  const objectHeight = uiNumber(1, DRAWING_MM_MAX);
  const objectFloor = uiNumber(0, DRAWING_MM_MAX);
  for (const input of [objectWidth, objectDepth, objectTurn, objectHeight, objectFloor]) {
    uiApply(input, () => applyObjectFields());
  }
  const widthField = uiField(strings.workshop.objectWidth, objectWidth);
  const depthField = uiField(strings.workshop.objectDepth, objectDepth);
  const turnField = uiField(strings.workshop.objectTurn, objectTurn);
  // Четверть оборота кнопкой — главный случай: вещь ставят к одной из четырёх
  // стен. Клавиша `R` названа в подсказке, а не отдельной строкой: горячий
  // ключ, о котором негде прочитать, всё равно что его нет.
  const turnLeftButton = uiButton(strings.workshop.objectTurnLeft, {
    class: "ui-btn ui-chip",
    title: strings.workshop.objectTurnLeftHint,
    on: { click: () => turnBy(-WORKSHOP_TURN_STEP_DEG) },
  });
  const turnRightButton = uiButton(strings.workshop.objectTurnRight, {
    class: "ui-btn ui-chip",
    title: strings.workshop.objectTurnRightHint,
    on: { click: () => turnBy(WORKSHOP_TURN_STEP_DEG) },
  });
  // Доворот к стене остался **кнопкой, а не притяжкой** (таск 164): при
  // постановке вещь сама не поворачивается, см. `workshopWallTurnDeg`.
  const turnWallButton = uiButton(strings.workshop.objectToWall, {
    class: "ui-btn ui-chip",
    title: strings.workshop.objectToWallHint,
    on: { click: () => turnToWall() },
  });
  const turnChips = uiEl("div", { class: "ui-chips", title: strings.workshop.objectTurnHint }, [
    turnLeftButton,
    turnRightButton,
    turnWallButton,
  ]);
  // Отражение лестницы (правка 2026-10-27): «у G-образной если смотреть на неё
  // спереди нижняя ступень слева, а надо что бы справа». Видна отметка только у
  // маршей, у которых есть лево и право (`OBJECT_STAIR_MIRRORED`).
  const mirrorBox = uiEl("input", { type: "checkbox" });
  mirrorBox.addEventListener("change", () => applyMirror(mirrorBox.checked));
  const mirrorRow = uiCheckRow(mirrorBox, strings.workshop.objectMirror, strings.workshop.objectMirrorHint);
  // Где вещь стоит и где её верх — одной строкой: «На полу · верх 650 мм».
  // Двумя строками это занимало в колонке вдвое больше, отвечая на один вопрос.
  const objectNote = uiEl("p", { class: "workshop__note" });
  // «Сделать устройством» / «Убрать устройство» (R02.3): у любой вещи каталога
  // электрика заводится меткой выбранного типа на её месте. Подпись зависит от
  // того, есть ли уже связанная метка, — `syncObject` её ставит.
  const deviceButton = uiButton("", {
    class: "ui-btn ui-btn--wide",
    on: { click: () => toggleDevice() },
  });
  // Цвета вещи (правка 2026-11-20): «цвет 1 и цвет 2» — основной красит
  // корпус, второй — светлые тела модели (фасад, столешницу, подушки). Поле то
  // же, что у краски стены: квадратик и «Снять».
  const objectColorFallback = rgbToHex({ r: VOLUME_OBJECT_RGB[0], g: VOLUME_OBJECT_RGB[1], b: VOLUME_OBJECT_RGB[2] });
  const objectColors = SCHEME_OBJECT_COLOR_PARTS.map((part) => {
    const label = uiEl("span", { class: "workshop__paintLabel" });
    label.textContent = strings.workshop["objectColor_" + part];
    label.title = strings.workshop["objectColorHint_" + part];
    const field = colorPaintField({
      label: strings.workshop["objectColor_" + part],
      fallback: objectColorFallback,
      onPick: (color) => applyObjectColor(part, color),
    });
    return { part, field, row: uiEl("div", { class: "workshop__paintRow" }, [label, field.node]) };
  });
  const objectBad = uiBadLine();
  // Поле «От пола»: у вещи под потолком (балка, короб, воздуховод) то же число
  // читается как опуск от потолка, и подпись меняется вместе с вещью.
  const floorField = uiField(strings.workshop.objectFloor, objectFloor);
  const objectDetail = uiEl("div", { class: "workshop__detail ui-fields" }, [
    thingButton,
    widthField,
    depthField,
    turnField,
    turnChips,
    mirrorRow,
    uiField(strings.workshop.objectHeight, objectHeight, { title: strings.workshop.objectHeightHint }),
    floorField,
    ...objectColors.map((item) => item.row),
    deviceButton,
    uiButton(strings.mounting.title,{on:{click:()=>{const object=selectedObject();if(object)openMountingEditor(api,{kind:"object",id:object.id});}}}),
    objectBad,
    objectNote,
    removeButton(),
  ]);

  // ——— подвал списка стен: высота ———
  //
  // Высота — величина стен, и стоит она там же, где они. В строку элемента её
  // не положить: это высота всех стен схемы, а не выделенной, — поэтому подвал
  // списка, ровно как кнопка уплотнения номеров в подвале списка меток.
  //
  // Кнопка, а не поля: подвал липнет к низу раздела, и двумя полями он съедал
  // у списка треть его высоты — на объекте заказчика из двадцати пяти стен в
  // разделе оставалось три строки (поймано живым прогоном). Число стоит на
  // самой кнопке, а окно за ней — и общая высота, и своя у помещений.
  const heightButton = uiButton("", {
    class: "ui-btn ui-btn--wide",
    title: strings.workshop.heightHint,
    on: { click: () => openHeights() },
  });
  const slopeButton = uiButton(strings.workshop.slopeOpenNone, {
    class: "ui-btn ui-btn--wide",
    title: strings.workshop.slopeOpenHint,
    on: { click: () => toggleSlopes() },
  });
  // Плашка скатов — в подвале списка стен, под своей кнопкой, а не поверх поля:
  // поверх поля она закрывала ровно ту комнату, в которой чертят (живой прогон).
  const slopeHint = uiEl("p", { class: "workshop__note" });
  const slopeEdgeInput = uiNumber(0, MARK_DIMENSION_MAX);
  const slopeFarInput = uiNumber(0, MARK_DIMENSION_MAX);
  uiApply(slopeEdgeInput, () => applySlopeHeights());
  uiApply(slopeFarInput, () => applySlopeHeights());
  const slopeFields = uiEl("div", { class: "workshop__slopesRow ui-fields" }, [
    uiField(strings.workshop.slopeEdgeHeight, slopeEdgeInput),
    uiField(strings.workshop.slopeFarHeight, slopeFarInput),
  ]);
  const slopeRemoveButton = uiButton(strings.workshop.slopeRemove, {
    class: "ui-btn ui-btn--danger ui-btn--wide",
    on: { click: () => removeSlope() },
  });
  const slopeList = uiEl("div", { class: "workshop__slopesList" });
  const slopeDrawButton = uiButton(strings.workshop.slopeDraw, { on: { click: () => startSlopeDraft() } });
  const slopeDoneButton = uiButton(strings.workshop.slopeDone, { on: { click: () => toggleSlopes(false) } });
  const slopeBox = uiEl("div", { class: "workshop__slopes", hidden: true }, [
    uiEl("p", { class: "workshop__slopesTitle", text: strings.workshop.slopeTitle }),
    slopeHint,
    slopeFields,
    slopeRemoveButton,
    slopeList,
    uiEl("div", { class: "workshop__slopesRow" }, [slopeDrawButton, slopeDoneButton]),
  ]);
  const wallsFoot = uiEl("div", { class: "workshop__foot" }, [heightButton, uiButton(strings.mounting.ceiling,{class:"ui-btn ui-btn--wide",on:{click:()=>openMountingEditor(api,{kind:"scheme",id:schemeId})}}), slopeButton, slopeBox]);

  // ——— где что стоит (таск 153, переложено в таске 187) ———
  //
  // Над полем остаётся только то, что над полем и было: подсказка слева,
  // полный экран справа, а между ними переключатель режимов.
  stage.append(hintPlate.node, summaryPlate.node);
  hosts.stage.replaceChildren(stage);
  hosts.side.replaceChildren(
    uiEl("div", { class: "workshop__panel" }, [
      uiEl("p", { class: "workshop__toolsLabel", text: strings.workshop.adding }),
      addPlate,
      uiEl("p", { class: "workshop__toolsLabel", text: strings.workshop.mode }),
      uiEl("div", { class: "workshop__tools" }, [selectButton, boxButton, addButton, groupProperties]),
      modeNote,
    ]),
  );
  hosts.walls.replaceChildren(groupPanel, wallsList, wallsFoot);
  hosts.openings.replaceChildren(openingsList);
  hosts.objects.replaceChildren(objectsList);
  // Три списка: раздел разметки (счётчик в его заголовке), ящик строк, слово на
  // пустом месте и пачка полей, которая переезжает в выделенную строку.
  const listSpecs = {
    wall: {
      section: SECTION_IDS.drawWalls,
      list: wallsList,
      empty: strings.workshop.listEmptyWalls,
      detail: wallDetail,
    },
    opening: {
      section: SECTION_IDS.drawOpenings,
      list: openingsList,
      empty: strings.workshop.listEmptyOpenings,
      detail: openingDetail,
    },
    object: {
      section: SECTION_IDS.drawObjects,
      list: objectsList,
      empty: strings.workshop.listEmptyObjects,
      detail: objectDetail,
    },
  };
  const listKeys = { wall: null, opening: null, object: null };
  // Что в списке было выделено в прошлый раз: по смене этого, а не по всякой
  // перерисовке, строку подводят к глазам.
  const listChosen = { wall: null, opening: null, object: null };

  // ——— режим на экране ———
  //
  // Поверхность жива и в чужом режиме — она только погасла, — поэтому клавиши
  // и часы обязаны спрашивать, её ли сейчас экран. Правило то же, что у холста
  // (`canvasOnScreen`) и у объёма: кто показан, того и клавиатура. Диалог
  // забирает её у всех троих: пока стопка не пуста, клавиши принадлежат ему.
  function active() {
    return !closed && screenMode() === "drawing" && uiDialogDepth() === 0;
  }

  // ——— состояние объекта ———

  function project() {
    return getState().project;
  }

  // Вещи, спрятанные с экрана (таск 154, G223): их не рисуют, их нельзя взять
  // в поле и их не видно в объёме. Отметка живёт в сеансе и в настройках
  // браузера, а не в объекте.
  function hiddenObjects() {
    return new Set(getState().hiddenObjectIds);
  }

  function placement() {
    // Поворот подложки прибавляет к `turn` в любой момент (G178) — привязка
    // читается на каждом кадре и нигде не запоминается.
    return workshopPlacement(project(), schemeId);
  }

  function walls() {
    return wallsOnScheme(project(), schemeId);
  }

  function image() {
    const current = getState().schemeImage;
    const target = findScheme(project(), schemeId);
    if (!current || !target || current.schemeId !== schemeId || current.imageId !== target.imageId) return null;
    return current.image;
  }

  function fail(error) {
    reportAppError(error);
  }

  function commit(after, label) {
    canvasCommit(project(), after, label, { schemeId });
  }

  // Шаг сетки принадлежит объекту (таск 175, G258), и спрашивается он у
  // модели на каждом кадре: своей копии у поверхности нет — объект меняется
  // под ней, и копия разошлась бы с ним при первой же смене.
  function gridMm() {
    // «Без сетки» — пункт в списке шагов (таск 193, G293), а не отдельная
    // галка: шаг у объекта остаётся прежним (G258, G68), а сетки нет. Ноль
    // здесь гасит **и рисунок, и притяжку** одним ответом — узлов нет, и
    // магниту держаться не за что.
    return layerOn("gridShown") ? gridStepOf(project()) : 0;
  }

  // Шаг сетки правят в «Интерфейсе» (таск 187): поле спрашивает его у модели
  // на каждом кадре, а список шагов и запись в объект живут там же, где
  // остальные переключатели показа.

  /**
   * Слой показан? Отметки живут в состоянии сеанса и в настройках браузера, а
   * ставит их «Интерфейс» — один выключатель на план и на чертёж (таск 187).
   * Умолчание — показано: у человека без чертежа не должно меняться ничего.
   */
  function layerOn(key) {
    return getState()[key] !== false;
  }

  /** Притягивать ли к узлам сетки — та же отметка из «Интерфейса». */
  function gridSnap() {
    return getState().gridSnap !== false;
  }

  // ——— магнит «от угла до угла» (таск 266, G386; ведение — таск 271) ———
  //
  // Что считается углом, решает модель (`wallCornerTargets` — те же узлы, что
  // носят буквы), порог в точках экрана — одна мера на два поля
  // (`render.snapToCorners`), а здесь только две вещи: кому их отдавать и что
  // человек увидит.
  //
  // **Выключенный слой стен углов не даёт** — тем же правилом, которым он не
  // даёт выделить стену: ловить то, чего на поле не видно, нельзя.

  function cornersMm(skipWallIds) {
    return layerOn("drawingShown") ? wallCornerTargets(project(), schemeId, { skipWallIds }) : [];
  }

  /**
   * Цели для того, что ведут рукой (таск 271): те же углы, но без углов стен,
   * которые едут вместе с ней. Кто едет — одна дверь
   * `workshopDragSkipWallIds`, и своего разбора у поля нет.
   */
  function dragCornersMm() {
    return cornersMm(workshopDragSkipWallIds(walls(), drag));
  }

  // Угол **под рукой**, а не часть черновика: кольцо появляется до первого
  // клика (предпросмотра линии в эту минуту ещё нет) и уходит с рукой. В объект
  // не идёт ничем (G68) — это ответ на «куда сядет клик».
  let cornerUnder = null;

  // Жив ли магнит в этом занятии. У проёма угол ловить нечего — он садится
  // серединой в стену под курсором, — а в «Выделении» рукой ничего не ставят,
  // **пока ничего не ведут**: вершину, стену и вещь под рукой магнит получил
  // (таск 271), и перечень того, что его ловит, назван списком
  // `WORKSHOP_CORNER_DRAGS`, а не веткой по месту.
  function cornerMagnetOn() {
    return measuring() || Boolean(anchorPick) || tool === "walls" || tool === "objects" || dragCatchesCorner();
  }

  /** Ведут ли сейчас то, что ловит угол: вершину, стену или вещь (таск 271). */
  function dragCatchesCorner() {
    return Boolean(drag) && WORKSHOP_CORNER_DRAGS.includes(drag.kind);
  }

  /** Запомнить пойманный угол; `true` — кольцо сменило место и нужен кадр. */
  function markCorner(corner) {
    const was = cornerUnder;
    cornerUnder = corner || null;
    if (!was && !cornerUnder) return false;
    if (!was || !cornerUnder) return true;
    return was.x !== cornerUnder.x || was.y !== cornerUnder.y;
  }

  /** Кольцо пойманного угла поверх кадра: цвет — у того, кто целится. */
  function paintCorner() {
    if (!cornerUnder || !cornerMagnetOn()) return;
    drawSnapCorner(ctx, screenOf(cornerUnder), measuring() ? MEASURE_COLOR : WORKSHOP_ACCENT);
  }

  // ——— масштаб и вид ———

  function viewport() {
    return { width: Math.max(1, stage.clientWidth), height: Math.max(1, stage.clientHeight) };
  }

  function zoomCeiling() {
    return WORKSHOP_ZOOM_MAX;
  }

  function fit() {
    view = workshopFitView(workshopExtentMm(project(), schemeId, placement()), viewport());
    sync();
  }

  /**
   * «100 %» для чертежа (G227): миллиметр чертежа — точка экрана.
   *
   * Тот же смысл, что у «100 %» на плане, где точка картинки равна точке
   * экрана: натуральная величина, видно не всё. Кадр при этом остаётся на
   * месте — середина поля показывает то же место чертежа, что и до нажатия.
   */
  function zoomReset() {
    const box = viewport();
    const middle = screenToPlan({ x: box.width / 2, y: box.height / 2 }, WORKSHOP_UNIT, view);
    view = { zoom: 1, offsetX: box.width / 2 - middle.x, offsetY: box.height / 2 - middle.y };
    sync();
  }

  /**
   * Уйти на план задавать масштаб (G227).
   *
   * Калибровка живёт в «Схемах» и делается по плану — значит, и показать надо
   * план: иначе человек жал бы кнопку, а отрезок меряли бы на поле, которого
   * в этот миг не видно.
   */
  function calibrateOnPlan() {
    setScreen(SCREEN_DEFAULT);
    canvasStartScale(schemeId);
  }

  function zoomAt(point, factor) {
    nav.zoomAt(point, factor);
  }

  function zoomBy(factor) {
    nav.zoomBy(factor);
  }

  function panBy(dx, dy) {
    nav.panBy(dx, dy);
  }

  // Пальцы помнятся в точках окна, а ход считает в точках поля.
  function fingersOnField() {
    const rect = node.getBoundingClientRect();
    return [...fingers.values()].map((point) => ({ x: point.x - rect.left, y: point.y - rect.top }));
  }

  function pointOf(event) {
    const rect = node.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function mmOf(event) {
    return screenToPlan(pointOf(event), WORKSHOP_UNIT, view);
  }

  // Рука над полем, а не над колонкой: слушатель висит на окне, и события
  // приходят из любого его угла.
  function onField(event) {
    const at = pointOf(event);
    const box = viewport();
    return at.x >= 0 && at.y >= 0 && at.x <= box.width && at.y <= box.height;
  }

  function screenOf(pointMm) {
    return planToScreen(pointMm, WORKSHOP_UNIT, view);
  }

  function snapOf(pointMm, free, points = draft?.points || []) {
    return workshopSnapMm(points, pointMm, view, {
      free,
      lineSnap: (tool === "walls" || getState().mode === "room") && !anchorPick,
      gridMm: gridMm(),
      gridSnap: gridSnap(),
      corners: cornersMm(),
    });
  }

  // ——— линейка измерения (таск 237, G356) ———
  //
  // Не путать со шкалой по краям поля (`paintGuides` ниже): слово «Линейка» с
  // таска 237 значит инструмент измерения, шкала названа «Шкала и
  // направляющие» (G357), а с таска 267 имена в коде у неё свои —
  // `guideStrip*`.
  //
  // Отметка общая на три поля (`state.measuring`), и спрашивается она здесь, в
  // одном месте: клик, ход руки, Esc и кадр читают один ответ.
  //
  // **Притяжка та же, что при рисовании** — `snapOf` без единой своей мерки:
  // узел сетки, когда сетка включена, иначе направляющие и ровный угол, Alt
  // снимает. Заказчик просил инструмент, а не второй способ целиться.

  // Отметка держится своим полем, а не спросом у состояния: `measuring()` зовут
  // и кадр, и каждый ход руки, а `getState()` на каждый зов копирует списки
  // выделения и фильтры. Обновляется поле в подписке, там же, где о смене
  // узнают колонки.
  let measureWanted = getState().measuring === true;

  function measuring() {
    return measureWanted;
  }

  function measureKey() {
    return measureKeyOf(getState());
  }

  /** Куда сядет конец отрезка: цепочка магнита — уже поставленный конец. */
  function measureSnapMm(pointMm, free) {
    const ends = measureEnds("drawing", measureKey());
    const points = ends && ends.live && ends.from ? [ends.from] : [];
    return workshopSnapMm(points, pointMm, view, {
      free,
      gridMm: gridMm(),
      gridSnap: gridSnap(),
      corners: cornersMm(),
    });
  }

  /** Клик линейкой: первый конец, второй конец, третий — новый отрезок. */
  function measureClick(event) {
    const key = measureKey();
    if (!key) return;
    const snap = measureSnapMm(mmOf(event), gestureMeasureFree(event));
    markCorner(snap.corner);
    measureAdd("drawing", key, snap.point);
    redraw();
  }

  /** Второй конец идёт за рукой: число живое, пока тянут. */
  function measureHover(event) {
    const key = measureKey();
    if (!key) return;
    const snap = onField(event) ? measureSnapMm(mmOf(event), gestureMeasureFree(event)) : null;
    // Кольцо магнита просит кадр само: угол под рукой меняется и до первого
    // клика, когда у мерки второго конца ещё нет и кадра она не просит.
    const moved = markCorner(snap ? snap.corner : null);
    if (measureAim("drawing", key, snap ? snap.point : null) || moved) redraw();
  }

  /** Отрезок мерки поверх кадра: целые миллиметры чертежа. */
  function paintMeasure() {
    const ends = measureEnds("drawing", measureKey());
    if (!ends) return;
    drawMeasure(
      ctx,
      screenOf(ends.from),
      ends.to ? screenOf(ends.to) : null,
      measureDrawingLines(ends.from, ends.to),
      { color: MEASURE_COLOR, live: ends.live },
    );
  }

  // ——— режимы и занятия ———
  //
  // Снаружи окна их два уровня, внутри — одно поле `tool`: `setMode` и
  // `setAdding` переводят выбор человека в него, `workshopModeOf` читает
  // обратно. Второго состояния рядом нет нарочно — иначе нашлась бы пара
  // «режим добавления, а добавлять нечего».

  function mode() {
    return workshopModeOf(tool);
  }

  function setMode(next) {
    if (["room", CANVAS_MODE_ROOM_TRACE].includes(getState().mode)) setState({ mode: "select" });
    setTool(workshopToolOf(next, workshopAdding));
  }

  // Что добавляем — помнится на сеанс, как толщина стен и шаг сетки: вернулся
  // в добавление — вернулся к тому же, чем рисовал, а не к стенам через раз.
  function setAdding(kind) {
    if (!WORKSHOP_ADDING.includes(kind)) return;
    if (["room", CANVAS_MODE_ROOM_TRACE].includes(getState().mode)) setState({ mode: "select" });
    workshopAdding = kind;
    setTool(kind);
  }

  /**
   * Начатое при смене занятия: дочертить или снять **со словами** (таск 172).
   *
   * Это было единственное место сборки, где терялась уже сделанная работа:
   * начал цепочку стен из пяти вершин, нажал «Проёмы» — исчезло молча. На плане
   * тот же жест линию дочерчивает и говорит об этом (`canvasSettleDraft`), а
   * одинокую точку снимает со словами. Сведено к плану: решение — чистая
   * `workshopDraftFate`, здесь только слова и запись.
   *
   * Дочерченное идёт в историю одним шагом и отменяется тем же Ctrl+Z — об этом
   * и сказано в плашке: человек просил не стену, а другое занятие, и лишнее
   * убирается одной клавишей. Черновик же вне истории, и вернуть его нечем.
   */
  function settleDraft() {
    if (!draft) return false;
    const fate = workshopDraftFate(tool, workshopObjectWay, draft.points);
    if (fate.finish === "chain") finishChain({ settled: true });
    else if (fate.finish === "band") finishBand({ settled: true });
    else if (fate.finish === "contour") finishContour({ settled: true });
    else {
      draft = null;
      if (fate.drop === "short") notify(strings.workshop.draftShort);
      else if (fate.drop === "flat") notify(strings.workshop.draftFlat);
      sync();
    }
    return true;
  }

  function setTool(next) {
    if (tool === next) return;
    settleDraft();
    draft = null;
    ghost = null;
    objectGhost = null;
    press = null;
    // Выделение снимается вместе со сменой занятия: иначе поля выделенной
    // стены перебивали бы умолчания проёма, за которым человек и переключился.
    clearBad();
    selected = null;
    selectedItems = [];
    boxMode = false;
    drag = null;
    selectionBox = null;
    splitPick = null;
    tool = next;
    // Выделенная стена живёт и в состоянии сеанса: сняли выделение — полоса
    // развёртки над планом закрывается вместе с ним.
    if (getState().selectedWallId) setState({ selectedWallId: null });
    sync();
  }

  function select(next) {
    selectMany(next ? [next] : []);
  }

  function pickForSelection(pointMm, handles = true) {
    const source = layerOn("drawingShown") ? project() : {...project(),walls:[]};
    const hidden = getState().objectsShown === false ? schemeObjectsOnScheme(project(),schemeId).map((object)=>object.id) : hiddenObjects();
    return workshopPick(source,schemeId,pointMm,view,handles?selected:null,hidden);
  }

  function selectionOptions() {
    return { walls: layerOn("drawingShown"), objects: getState().objectsShown !== false, hiddenObjectIds: getState().hiddenObjectIds };
  }

  function selectMany(items) {
    const onlyOutline = items.length === 1 && items[0].kind === "outline";
    const visible = new Set(drawingSelectionSubjects(project(), schemeId, selectionOptions()).map(drawingSelectionKey));
    selectedItems = [...new Map((items || []).filter((item) => onlyOutline || visible.has(drawingSelectionKey(item))).map((item) => [drawingSelectionKey(item), {kind:item.kind,id:item.id}])).values()];
    selected = selectedItems.length === 1 ? selectedItems[0] : null;
    clearBad();
    if (!onlyOutline && selectedItems.length) {
      if (getState().selectedOutlineId || getState().inspectorRoomId) setState({ selectedOutlineId: null, inspectorRoomId: null, editPathId: null });
    }
    if (splitPick && !(selected && selected.kind === "wall" && selected.id === splitPick.wallId)) splitPick = null;
    const wallId = selected && selected.kind === "wall" ? selected.id : null;
    selectionSync = true;
    try { if (getState().selectedWallId !== wallId) setState({ selectedWallId: wallId }); }
    finally { selectionSync = false; }
    sync();
  }

  function toggleSelection(item) {
    if (item) selectMany(drawingSelectionToggle(selectedItems, [item]));
  }

  function openDrawingGroupProperties() {
    if (selectedItems.length < 2) return;
    const before = project(), targets = selectedItems.map((item) => ({...item}));
    const fields = drawingSelectionProperties(before, targets);
    const bad = uiBadLine();
    const controls = [];
    const sections = ["wall", "opening", "object"].map((kind) => {
      const rows = fields.filter((field) => field.kind === kind).map((field) => {
        const checked = uiEl("input", {type:"checkbox",attrs:{"aria-label":strings.selectionEdit.changed+" · "+field.label}});
        let input;
        if (field.choices || field.boolean) {
          const choices = field.boolean ? [["true",strings.workshop.groupYes],["false",strings.workshop.groupNo]] : field.choices;
          input = uiEl("select", {class:"ui-select"}, [uiEl("option", {value:"",text:field.mixed?strings.selectionEdit.mixed:strings.workshop.groupNotSet,disabled:true}), ...choices.map(([value,label])=>uiEl("option",{value:String(value),text:label}))]);
          input.value = field.mixed || field.value == null ? "" : String(field.value);
        } else {
          input = field.color ? uiEl("input", {class:"ui-input",type:"text"}) : uiNumber(0,DRAWING_MM_MAX);
          input.value = field.mixed || field.value == null ? "" : String(field.value);
          input.placeholder = field.mixed ? strings.selectionEdit.mixed : field.color ? strings.workshop.groupColorHint : field.nullable ? strings.workshop.groupInherited : "";
        }
        input.setAttribute("data-drawing-property",kind+"."+field.key);
        input.addEventListener("input",()=>{checked.checked=true;});
        input.addEventListener("change",()=>{checked.checked=true;});
        const title = text("workshop.groupField",{label:field.label,count:field.count});
        controls.push({field,input,checked});
        return uiEl("div", {class:"ui-fields"}, [uiEl("label",{class:"ui-check"},[checked,uiEl("span",{text:title})]),input,
          ...(field.mixed ? [uiEl("p",{class:"workshop__note",text:strings.selectionEdit.mixed})] : []),
          ...(field.nullable ? [uiEl("p",{class:"workshop__note",text:field.color?strings.workshop.groupColorHint:strings.workshop.groupInherited})] : [])]);
      });
      return rows.length ? uiEl("section", {class:"ui-fields"}, [uiEl("h3",{text:strings.workshop["groupKind_"+kind]}), ...rows]) : null;
    }).filter(Boolean);
    let modal;
    modal = uiModal({
      title: strings.workshop.groupPropertiesTitle,
      body: uiEl("div",{class:"ui-fields"},[uiEl("p",{text:strings.workshop.groupPropertiesHint}),...sections,bad]),
      actions: [uiButton(strings.dialog.cancel,{on:{click:()=>modal.close()}}),uiButton(strings.selectionEdit.apply,{class:"ui-btn ui-btn--accent",on:{click:()=>{
        if (project() !== before || JSON.stringify(targets) !== JSON.stringify(selectedItems)) { bad.textContent=strings.selectionEdit.stale; return; }
        const patches = {};
        for (const {field,input,checked} of controls) if (checked.checked) {
          let value=input.value;
          if (field.boolean) { if (!value) { bad.textContent=strings.selectionEdit.mixed; return; } value=value==="true"; }
          if (field.choices && !value) { bad.textContent=strings.selectionEdit.mixed; return; }
          (patches[field.kind] ||= {})[field.key]=value;
        }
        try { const result=updateDrawingSelection(before,targets,patches); if(result.changed)commit(result.project,strings.workshop.groupEditHistory); modal.close(); }
        catch(error){bad.textContent=error.message||String(error);}
      }}})],
    });
  }

  async function removeGroup() {
    if (selectedItems.length < 2) return;
    const before=project(),targets=selectedItems.map((item)=>({...item}));
    try {
      const offer=deleteDrawingSelection(before,targets);
      const implicit=(before.openings||[]).filter((opening)=>targets.some((item)=>item.kind==="wall"&&item.id===opening.wallId)&&!targets.some((item)=>item.kind==="opening"&&item.id===opening.id)).length;
      const agreed=await uiConfirm({title:strings.workshop.groupRemoveTitle,message:text("workshop.groupRemoveAsk",{count:targets.length,openings:implicit})+(offer.needsPlacementConfirmation?"\n"+offer.confirmations.map((item)=>schemeObjectNameOf(before,findSchemeObject(before,item.objectId))+": "+mountingDetachMessage(item.placementBefore,item.placementAfter)).join("\n"):""),confirmLabel:strings.workshop.remove});
      if(!agreed)return;
      if(project()!==before||JSON.stringify(targets)!==JSON.stringify(selectedItems)){fail(new Error(strings.selectionEdit.stale));return;}
      const result=offer.needsPlacementConfirmation?deleteDrawingSelection(before,targets,{confirmPlacement:true}):offer;
      if(result.removed){selectMany([]);commit(result.project,strings.workshop.groupRemoveHistory);}
    } catch(error){fail(error);}
    sync();
  }

  function clearBad() {
    uiMarkBad(wallBad, [thicknessInput, wallHeightInput, wallLengthInput]);
    uiMarkBad(openingBad, [openingWidth, openingHeight, openingFloor, openingAt]);
    uiMarkBad(objectBad, [objectWidth, objectDepth, objectTurn, objectHeight, objectFloor]);
  }

  // Подхват общего выделения стены: правило — чистая `workshopWallAdopt`,
  // здесь только исполнение. Порядок важен: `setMode` зовёт `setTool`, а тот
  // обнуляет `selectedWallId`, — поэтому занятие меняется **до** выбора.
  function adoptWall(state) {
    const wantId = state.selectedWallId || null;
    const wall = wantId ? findWall(state.project, wantId) : null;
    const step = workshopWallAdopt({
      wantId,
      haveId: selected && selected.kind === "wall" ? selected.id : null,
      onScheme: Boolean(wall) && wall.schemeId === schemeId,
      tool,
    });
    if (!step) return;
    if (step.kind === "clear") {
      select(null);
      return;
    }
    if (step.mode) setMode("select");
    select({ kind: "wall", id: step.id });
  }

  function selectedWall() {
    return selected && selected.kind === "wall" ? findWall(project(), selected.id) : null;
  }

  function selectedOpening() {
    return selected && selected.kind === "opening" ? findOpening(project(), selected.id) : null;
  }

  function selectedObject() {
    return selected && selected.kind === "object" ? findSchemeObject(project(), selected.id) : null;
  }

  function finishChain(options = {}) {
    if (!draft) return;
    const points = draft.points;
    draft = null;
    if (points.length < 2) {
      sync();
      return;
    }
    try {
      const result = workshopAddChain(project(), schemeId, points, workshopThicknessMm, workshopWallAnchor);
      if (result.added === 0) {
        sync();
        return;
      }
      commit(result.project, strings.history.wallChain);
      const said =
        (result.origin ? " " + strings.workshop.originSet : "") +
        // Лист заведён тем же шагом, и метки, стоявшие до него, пересчитаны
        // (дефект D67). Молчать об этом нельзя: человек в эту минуту смотрит
        // в чертёж, меток на нём нет, и узнать о правке ему больше негде.
        (result.marks > 0 ? " " + text("workshop.sheetMarks", { count: result.marks }) : "") +
        (options.settled ? " " + strings.workshop.draftSettled : "");
      notify(text("workshop.chainAdded", { count: result.added }) + said, "success");
    } catch (error) {
      fail(error);
    }
    sync();
  }

  // Толщина **выделенной** стены: поле стоит в её строке списка. Толщину новых
  // стен задают в окне «Что добавить» — одно поле на два случая развелось на
  // два (таск 187), и каждое говорит, о чьей толщине речь.
  function applyWallLength() {
    const wall = selectedWall();
    if (!wall) return;
    const parsed = workshopParseFields([
      { key: "length", input: wallLengthInput, value: wallLengthInput.value, parse: drawingPositiveMm },
    ]);
    if (uiMarkBad(wallBad, [wallLengthInput], parsed.bad)) return;
    try {
      const result = setWallLength(project(), wall.id, parsed.values.length);
      if (result.changed) commit(result.project, strings.history.wallLength);
    } catch (error) {
      uiMarkBad(wallBad, [wallLengthInput], [{ input: wallLengthInput, message: error.message || String(error) }]);
    }
  }

  function applyThickness() {
    const wall = selectedWall();
    if (!wall) {
      sync();
      return;
    }
    // Разбор — модельный и поле за полем (находка 9 разбора механик): здесь
    // стояло `Number(...)` и молчаливый `sync()` на негодное, то есть «абв»
    // возвращало прежнюю толщину без единого слова.
    const parsed = workshopParseFields([
      { key: "thicknessMm", input: thicknessInput, value: thicknessInput.value, parse: drawingOffsetMm },
    ]);
    if (uiMarkBad(wallBad, [thicknessInput], parsed.bad)) return;
    if (parsed.values.thicknessMm === wall.thicknessMm) return;
    try {
      const anchor = wallThicknessAnchorOf(wall);
      const base = anchor ? setWallThicknessAnchor(project(), wall.id, anchor).project : project();
      commit(setWallThickness(base, wall.id, parsed.values.thicknessMm).project, strings.history.wallThickness);
    } catch (error) {
      // Отказ, который к одному полю не привязан («стена толще двух метров —
      // это уже объект»), остаётся плашкой: повесить его на поле нельзя.
      fail(error);
      sync();
    }
  }

  /**
   * Своя высота выделенной стены (правка после сборки сценариев). Отказ модели
   * («проём выше стены») — у самого поля: число не понравилось именно в нём.
   */
  function applyWallHeight() {
    const wall = selectedWall();
    if (!wall) {
      sync();
      return;
    }
    const parsed = workshopParseFields([
      { key: "heightMm", input: wallHeightInput, value: wallHeightInput.value, parse: wallHeightValueMm },
    ]);
    if (uiMarkBad(wallBad, [wallHeightInput], parsed.bad)) return;
    let result;
    try {
      result = setWallHeight(project(), wall.id, parsed.values.heightMm);
    } catch (error) {
      uiMarkBad(wallBad, [wallHeightInput], [{ input: wallHeightInput, message: error && error.message ? error.message : String(error) }]);
      return;
    }
    if (result.changed) commit(result.project, strings.history.wallOwnHeight);
  }

  /**
   * Покрасить сторону выделенной стены или снять краску (`null`). Это свойство
   * объекта — идёт через историю, как высота стены.
   */
  function applyWallPaint(side, color) {
    const wall = selectedWall();
    if (!wall) return;
    let result;
    try {
      result = setWallPaint(project(), wall.id, side, color);
    } catch (error) {
      fail(error);
      return;
    }
    if (result.changed) commit(result.project, strings.history.wallPaint);
  }

  /** Сделать выделенную стену стеклянной или вернуть ей стену. */
  function applyWallGlass(on) {
    const wall = selectedWall();
    if (!wall) return;
    let result;
    try {
      result = setWallGlass(project(), wall.id, on);
    } catch (error) {
      fail(error);
      return;
    }
    if (result.changed) commit(result.project, strings.history.wallGlass);
  }

  // ——— деление стены (правка после сборки сценариев) ———
  //
  // «Править для каждого отрезка стены»: фасад, начерченный одним росчерком,
  // делят там, где к нему примыкает перегородка, — и у каждого куска своя
  // высота. Ожидание щелчка устроено как у точки привязки (таск 208): оно
  // старше занятия, Esc снимает его первым, и под руку ничего не берётся.

  function startSplitPick() {
    const wall = selectedWall();
    if (!wall) return;
    settleDraft();
    // Места притяжки считаются раз на ожидание: щуп сторон идёт вдоль всей
    // стены, и гнать его на каждое движение руки незачем — стена под ним та же.
    splitPick = { wallId: wall.id, at: null, stops: wallSplitStops(project(), wall.id) };
    sync();
  }

  /** Где делить по месту руки: правило — чистая `workshopSplitAt`. */
  function splitAtOf(event) {
    const wall = splitPick ? findWall(project(), splitPick.wallId) : null;
    if (!wall) return null;
    return workshopSplitAt(wall, mmOf(event), {
      stops: splitPick.stops,
      snapMm: WORKSHOP_SPLIT_SNAP_PX / Math.max(1e-6, view.zoom),
      free: Boolean(event.altKey),
      openings: openingsInWall(project(), wall.id),
    });
  }

  function placeSplit(event) {
    const wallId = splitPick.wallId;
    const at = splitAtOf(event);
    splitPick = null;
    if (!at) {
      sync();
      return;
    }
    let result;
    try {
      result = splitWall(project(), wallId, at.atMm);
    } catch (error) {
      fail(error);
      sync();
      return;
    }
    commit(result.project, strings.history.wallSplit);
    notify(
      text("workshop.splitDone", { first: wallLengthMm(result.first), second: wallLengthMm(result.second) }),
      "success",
    );
    sync();
  }

  /** Метка деления на выделенной стене: поперечная черта и точки примыканий. */
  function paintSplit() {
    const wall = splitPick ? findWall(project(), splitPick.wallId) : null;
    const vectors = wall ? wallVectors(wall) : null;
    if (!vectors) return;
    const along = (mm) => screenOf({ x: Number(wall.aMm.x) + vectors.u.x * mm, y: Number(wall.aMm.y) + vectors.u.y * mm });
    const half = Math.max(8, (Number(wall.thicknessMm) * view.zoom) / 2 + 8);
    const a = screenOf(wall.aMm);
    const b = screenOf(wall.bMm);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / length;
    const ny = -(b.x - a.x) / length;
    ctx.save();
    ctx.fillStyle = WORKSHOP_ANCHOR;
    for (const stop of splitPick.stops) {
      const at = along(stop);
      ctx.beginPath();
      ctx.arc(at.x, at.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const pick = splitPick.at;
    if (pick) {
      const at = along(pick.atMm);
      ctx.strokeStyle = pick.ok ? WORKSHOP_ANCHOR : DRAWING_BAD;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(at.x + nx * half, at.y + ny * half);
      ctx.lineTo(at.x - nx * half, at.y - ny * half);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ——— скаты потолка (ADR 043, правка 2026-11-21) ———
  //
  // Слова заказчика о вводе: «участок и две высоты» — обвести участок потолка
  // по точкам, отметить нижнюю кромку, ввести высоту у неё и у верхней. Скат
  // лежит у контура помещения (`outline.slopes`), правит его только модель, в
  // историю идёт через `canvasCommit` своей строкой.

  /** Скаты схемы списком: `[{outline, index, slope}]`. */
  function slopesHere() {
    const found = [];
    for (const outline of outlinesInOrder(project(), schemeId)) {
      outlineSlopes(outline).forEach((slope) => {
        found.push({ outline, index: (outline.slopes || []).indexOf(slope), slope });
      });
    }
    return found;
  }

  function slopeChosen() {
    if (!slopeMode || !slopeMode.chosen) return null;
    const { outlineId, index } = slopeMode.chosen;
    return slopesHere().find((item) => item.outline.id === outlineId && item.index === index) || null;
  }

  function toggleSlopes(on) {
    const want = on === undefined ? !slopeMode : on;
    if (want === Boolean(slopeMode)) return;
    cancelSlopeDrag();
    slopeHover = null;
    if (want) {
      settleDraft();
      splitPick = null;
      anchorPick = null;
      selected = null;
      selectedItems=[];boxMode=false;drag=null;selectionBox=null;
      hover = null;
      hoverHandle = null;
      slopeMode = { draft: null, chosen: null };
    } else slopeMode = null;
    sync();
  }

  function startSlopeDraft() {
    if (!slopeMode) return;
    cancelSlopeDrag();
    slopeHover = null;
    slopeMode = { draft: { points: [], cursor: null }, chosen: null };
    sync();
  }

  function slopeHandles(slope) {
    return pathEditHandles(WORKSHOP_UNIT, { points: slope.pointsMm, closed: true }, view);
  }

  function slopeShown(item) {
    if (!drag || drag.kind !== "slopeHandle" || drag.outlineId !== item.outline.id || drag.index !== item.index) return item.slope;
    const patch = slopeContourPatch(drag.slope, drag.handle, drag.toMm);
    return patch ? { ...item.slope, ...patch } : item.slope;
  }

  function cancelSlopeDrag() {
    if (!drag || drag.kind !== "slopeHandle") return false;
    drag = null;
    press = null;
    slopeHover = null;
    markCorner(null);
    syncCursor();
    redraw();
    return true;
  }

  function grabSlopeHandle(event) {
    const chosen = slopeChosen();
    if (!chosen || !layerOn("drawingShown")) return false;
    const handle = hitPathHandle(slopeHandles(chosen.slope), pointOf(event));
    if (!handle) return false;
    press = null;
    drag = {
      kind: "slopeHandle", outlineId: chosen.outline.id, index: chosen.index,
      slope: chosen.slope, baseProject: project(), handle,
      toMm: workshopRoundMm(screenToPlan(handle, WORKSHOP_UNIT, view)),
      start: { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" },
      moved: false,
    };
    slopeHover = handle;
    syncCursor();
    return true;
  }

  function applySlopeHandle(current) {
    // Отмена, другая схема или обновление объекта во время жеста не должны
    // записать устаревший контур поверх новых данных.
    const chosen = slopeChosen();
    if (!active() || project() !== current.baseProject || !chosen ||
        chosen.outline.id !== current.outlineId || chosen.index !== current.index) return;
    const patch = slopeContourPatch(current.slope, current.handle, current.toMm);
    if (!patch) return;
    patchSlope(patch);
    if (current.handle.kind === "insert" && project() !== current.baseProject) {
      freshSlopeVertex = { outlineId: current.outlineId, slopeIndex: current.index, index: current.handle.index + 1, at: panNow() };
    }
  }

  function dropSlopeVertex(event) {
    const chosen = slopeChosen();
    if (!active() || measuring() || !chosen || !layerOn("drawingShown")) return;
    const handle = hitPathHandle(slopeHandles(chosen.slope), pointOf(event));
    if (!handle || handle.kind !== "vertex") return;
    if (freshSlopeVertex && freshSlopeVertex.outlineId === chosen.outline.id &&
        freshSlopeVertex.slopeIndex === chosen.index && freshSlopeVertex.index === handle.index &&
        panNow() - freshSlopeVertex.at < CANVAS_FRESH_VERTEX_MS) return;
    const patch = slopeContourPatch(chosen.slope, { kind: "remove", index: handle.index });
    if (patch) patchSlope(patch);
  }

  /** Куда сядет точка участка: углы стен, сетка и ровный угол — как у стены. */
  function slopeSnap(event) {
    const points = slopeMode && slopeMode.draft ? slopeMode.draft.points : [];
    return workshopSnapMm(points, mmOf(event), view, {
      free: Boolean(event.altKey),
      gridMm: gridMm(),
      gridSnap: gridSnap(),
      corners: cornersMm(),
    });
  }

  function finishSlopeDraft() {
    const points = slopeMode && slopeMode.draft ? slopeMode.draft.points : [];
    if (points.length < 3) return;
    const centre = {
      x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
      y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
    };
    const fraction = planMmToFraction(project(), schemeId, centre);
    const outline = fraction ? outlineAtPoint(project(), schemeId, fraction) : null;
    if (!outline) {
      notify(strings.workshop.slopeNoRoom, "error");
      return;
    }
    // Высоты для начала: верх — высота помещения, низ — метр (ниже — уже не
    // потолок, а ниша); человек тут же правит оба числа в плашке.
    const high = wallHeightShownMm(project(), { schemeId, roomId: outline.roomId }).mm;
    let result;
    try {
      result = addOutlineSlope(project(), outline.id, { pointsMm: points, edge: 0, lowMm: Math.min(1000, high), highMm: high });
    } catch (error) {
      fail(error);
      return;
    }
    slopeMode = { draft: null, chosen: { outlineId: outline.id, index: result.index } };
    commit(result.project, strings.history.slopeAdd);
    notify(strings.workshop.slopeAdded, "success");
    sync();
  }

  function slopeTap(event) {
    if (slopeMode.draft) {
      const draftNow = slopeMode.draft;
      const snap = slopeSnap(event);
      const first = draftNow.points[0];
      if (draftNow.points.length >= 3 && first) {
        // Замыкает и рука у первой точки, и притяжка, севшая ровно в неё.
        const a = screenOf(first);
        const b = pointOf(event);
        const caught = snap.point.x === first.x && snap.point.y === first.y;
        if (caught || Math.hypot(a.x - b.x, a.y - b.y) <= 12) {
          finishSlopeDraft();
          return;
        }
      }
      const last = draftNow.points[draftNow.points.length - 1];
      if (!last || last.x !== snap.point.x || last.y !== snap.point.y) {
        slopeMode = { ...slopeMode, draft: gestureDraftStep(draftNow, "add", { snap }).draft };
      }
      redraw();
      return;
    }
    const at = mmOf(event);
    const chosen = slopeChosen();
    if (chosen) {
      // Щелчок по кромке выбранного — она становится кромкой отсчёта.
      const points = chosen.slope.pointsMm;
      const reach = 8 / Math.max(1e-6, view.zoom);
      let best = -1;
      let bestGap = reach;
      for (let index = 0; index < points.length; index += 1) {
        const gap = segmentDistanceMm(at, points[index], points[(index + 1) % points.length]);
        if (gap <= bestGap) {
          bestGap = gap;
          best = index;
        }
      }
      if (best >= 0) {
        if (best !== chosen.slope.edge) patchSlope({ edge: best });
        return;
      }
    }
    // Иначе — выбор ската под рукой: самый маленький из накрывших точку.
    let found = null;
    let foundArea = Infinity;
    for (const item of slopesHere()) {
      if (!slopeCovers(item.slope, at)) continue;
      const area = slopeArea(item.slope.pointsMm);
      if (area < foundArea) {
        found = item;
        foundArea = area;
      }
    }
    slopeMode = { draft: null, chosen: found ? { outlineId: found.outline.id, index: found.index } : null };
    sync();
  }

  function patchSlope(patch) {
    const chosen = slopeChosen();
    if (!chosen) return;
    let result;
    try {
      result = updateOutlineSlope(project(), chosen.outline.id, chosen.index, patch);
    } catch (error) {
      fail(error);
      sync();
      return;
    }
    if (result.changed) commit(result.project, strings.history.slopeEdit);
    sync();
  }

  function applySlopeHeights() {
    patchSlope({ lowMm: slopeEdgeInput.value, highMm: slopeFarInput.value });
  }

  function removeSlope() {
    const chosen = slopeChosen();
    if (!chosen) return;
    let result;
    try {
      result = deleteOutlineSlope(project(), chosen.outline.id, chosen.index);
    } catch (error) {
      fail(error);
      return;
    }
    slopeMode = { draft: null, chosen: null };
    commit(result.project, strings.history.slopeDelete);
    sync();
  }

  function syncSlopes() {
    const list = slopesHere();
    slopeButton.textContent = list.length > 0 ? text("workshop.slopeOpen", { count: list.length }) : strings.workshop.slopeOpenNone;
    slopeButton.classList.toggle("is-set", Boolean(slopeMode));
    slopeBox.hidden = !slopeMode;
    if (!slopeMode) return;
    // Выбранный скат сняли отменой — выбор гаснет.
    if (slopeMode.chosen && !slopeChosen()) slopeMode = { ...slopeMode, chosen: null };
    const chosen = slopeChosen();
    const drafting = Boolean(slopeMode.draft);
    slopeHint.textContent = drafting ? strings.workshop.slopeDrafting : chosen ? strings.workshop.slopeChosen : strings.workshop.slopeIdle;
    slopeFields.hidden = !chosen;
    slopeRemoveButton.hidden = !chosen;
    slopeDrawButton.className = "ui-btn" + (drafting ? " ui-btn--accent" : "");
    if (chosen) {
      if (document.activeElement !== slopeEdgeInput) slopeEdgeInput.value = String(chosen.slope.lowMm);
      if (document.activeElement !== slopeFarInput) slopeFarInput.value = String(chosen.slope.highMm);
    }
    slopeList.replaceChildren(
      ...list.map((item) => {
        const room = findRoom(project(), item.outline.roomId);
        const row = uiButton(text("workshop.slopeRow", { room: room ? room.name : "", low: item.slope.lowMm, high: item.slope.highMm }), {
          class: "ui-btn workshop__slopesItem" + (chosen && chosen.outline.id === item.outline.id && chosen.index === item.index ? " is-set" : ""),
          on: {
            click: () => {
              slopeMode = { draft: null, chosen: { outlineId: item.outline.id, index: item.index } };
              sync();
            },
          },
        });
        return row;
      }),
    );
  }

  /** Скаты на чертеже: контур участка, стрелка уклона и две высоты. */
  function paintSlopes() {
    if (!layerOn("drawingShown")) return;
    const list = slopesHere();
    const chosen = slopeChosen();
    if (list.length === 0 && !(slopeMode && slopeMode.draft)) return;
    ctx.save();
    ctx.font = drawFont(11, 600);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const saved of list) {
      const item = { ...saved, slope: slopeShown(saved) };
      const mine = Boolean(chosen && chosen.outline.id === item.outline.id && chosen.index === item.index);
      const points = item.slope.pointsMm.map(screenOf);
      ctx.beginPath();
      points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      ctx.closePath();
      ctx.globalAlpha = mine ? 0.16 : 0.07;
      ctx.fillStyle = WORKSHOP_ANCHOR;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = mine && !slopeContourSimple(item.slope.pointsMm) ? DRAWING_BAD : WORKSHOP_ANCHOR;
      ctx.lineWidth = mine ? 1.5 : 1;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Кромка отсчёта — жирной чертой; стрелка — от неё к самой дальней вершине.
      const count = item.slope.pointsMm.length;
      const from = item.slope.pointsMm[item.slope.edge];
      const to = item.slope.pointsMm[(item.slope.edge + 1) % count];
      const a = screenOf(from);
      const b = screenOf(to);
      ctx.lineWidth = mine ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
      const normal = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
      let far = 0;
      for (const point of item.slope.pointsMm) {
        const reach = (point.x - from.x) * normal.x + (point.y - from.y) * normal.y;
        if (Math.abs(reach) > Math.abs(far)) far = reach;
      }
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const tail = screenOf(middle);
      const head = screenOf({ x: middle.x + normal.x * far, y: middle.y + normal.y * far });
      const run = Math.hypot(head.x - tail.x, head.y - tail.y);
      if (run > 24) {
        const ux = (head.x - tail.x) / run;
        const uy = (head.y - tail.y) / run;
        // Стрелка смотрит вверх по скату: от меньшей высоты к большей.
        const up = item.slope.highMm >= item.slope.lowMm;
        const start = up ? { x: tail.x + ux * 14, y: tail.y + uy * 14 } : { x: head.x - ux * 14, y: head.y - uy * 14 };
        const end = up ? { x: head.x - ux * 14, y: head.y - uy * 14 } : { x: tail.x + ux * 14, y: tail.y + uy * 14 };
        const dx = (end.x - start.x) / (Math.hypot(end.x - start.x, end.y - start.y) || 1);
        const dy = (end.y - start.y) / (Math.hypot(end.x - start.x, end.y - start.y) || 1);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
        ctx.moveTo(end.x, end.y);
        ctx.lineTo(end.x - dx * 9 - dy * 4, end.y - dy * 9 + dx * 4);
        ctx.moveTo(end.x, end.y);
        ctx.lineTo(end.x - dx * 9 + dy * 4, end.y - dy * 9 - dx * 4);
        ctx.stroke();
        ctx.fillStyle = WORKSHOP_ANCHOR;
        const label = (value, at) => {
          const word = String(value);
          const wide = ctx.measureText(word).width + 6;
          ctx.fillStyle = WORKSHOP_PAPER;
          ctx.fillRect(at.x - wide / 2, at.y - 7, wide, 14);
          ctx.fillStyle = WORKSHOP_ANCHOR;
          ctx.fillText(word, at.x, at.y);
        };
        label(item.slope.lowMm, { x: tail.x + ux * 14, y: tail.y + uy * 14 });
        label(item.slope.highMm, { x: head.x - ux * 14, y: head.y - uy * 14 });
      }
    }
    const draftNow = slopeMode ? slopeMode.draft : null;
    if (draftNow && draftNow.points.length > 0) {
      const points = draftNow.points.map(screenOf);
      ctx.strokeStyle = WORKSHOP_ACCENT;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      points.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      if (draftNow.cursor) {
        const cursor = screenOf(draftNow.cursor);
        ctx.lineTo(cursor.x, cursor.y);
      }
      ctx.stroke();
      ctx.fillStyle = WORKSHOP_HANDLE;
      points.forEach((point, index) => {
        ctx.beginPath();
        ctx.arc(point.x, point.y, index === 0 ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  /**
   * Удаление выделенного — одной кнопкой на троих.
   *
   * **Стена уносит свои проёмы** (решение модели, таск 123: стену переставляют
   * десять раз за вечер, и возвращённое окно соврало бы в развёртке). Молча
   * этого делать нельзя: человек метит в стену, а теряет ещё и дверь. Поэтому
   * вопрос — и только когда проёмы в ней есть: пустая стена сносится сразу,
   * лишний вопрос на каждую стену раздражал бы.
   */
  async function removeSelected() {
    const wall = selectedWall();
    if (wall) {
      const inside = openingsInWall(project(), wall.id).length;
      if (inside > 0) {
        const agreed = await uiConfirm({
          title: strings.workshop.removeWallTitle,
          message: text("workshop.removeWallAsk", { count: inside }),
          confirmLabel: strings.workshop.remove,
        });
        if (!agreed) return;
        if (!findWall(project(), wall.id)) return;
      }
      runRemove(() => deleteWall(project(), wall.id).project, strings.history.wallRemove);
      return;
    }
    const opening = selectedOpening();
    if (opening) {
      runRemove(() => deleteOpening(project(), opening.id).project, strings.history.openingRemove);
      return;
    }
    const object = selectedObject();
    if (object) {
      const before=project(),result=deleteSchemeObject(before,object.id);
      if(result.needsPlacementConfirmation){uiConfirm({title:strings.mounting.unlinkTitle,message:mountingDetachMessage(result.placementBefore,result.placementAfter),confirmLabel:strings.mounting.deleteAction}).then(agreed=>{if(!agreed)return;if(project()!==before){fail(new Error(strings.mounting.stale));return;}runRemove(()=>deleteSchemeObject(before,object.id,{confirmPlacement:true}).project,strings.history.objectRemove);});return;}
      runRemove(()=>result.project,strings.history.objectRemove);
    }
  }

  /**
   * «Сделать устройством» / «Убрать устройство» у выделенной вещи. Тип берётся
   * из справочника (окно выбора типа, там же можно завести новый); всё остальное
   * — шаг истории `canvasObjectDeviceMake` / `canvasObjectDeviceDrop`.
   */
  async function toggleDevice() {
    const object = selectedObject();
    if (!object) return;
    if (markOfObject(project(), object.id)) {
      canvasObjectDeviceDrop(object.id);
      return;
    }
    const picked = await openTypePicker(project(), { title: strings.workshop.deviceMakeTitle });
    if (!picked || picked.typeId === COMMENT_TYPE_ID) return;
    // Вещь могли убрать, пока окно было открыто.
    if (!findSchemeObject(project(), object.id)) return;
    canvasObjectDeviceMake(object.id, picked.typeId, picked.created ? picked.project : undefined);
  }

  function runRemove(make, label) {
    try {
      const next = make();
      selected = null;
      commit(next, label);
    } catch (error) {
      fail(error);
    }
  }

  // ——— проёмы ———————————————————————————————————————————————————————————

  function openingDraft(kind) {
    const sizes = workshopOpeningSizes[kind] || WORKSHOP_OPENING_DEFAULTS[kind];
    const draftOpening = { kind, ...sizes };
    // Петли и сторона открывания — у всякого вида с полотном, не только у
    // глухой двери (таск 180): у стеклянной они те же и те же четыре. У
    // сдвижной и гармошки (таск 215) та же пара значит другое — сторону стены и
    // сторону отъезда, — но поля и кольцо у них те же.
    if (openingHasLeaf(kind)) {
      draftOpening.hinge = workshopDoorHinge;
      draftOpening.swing = workshopDoorSwing;
    }
    // Отметка «стеклянная» живёт в сеансе рядом с размерами и створкой: поставил
    // её один раз — и следующая дверь встанет стеклянной.
    if (workshopOpeningGlazed && openingCanGlaze(kind)) draftOpening.glazed = true;
    return draftOpening;
  }

  /**
   * Вид **выделенного** проёма: плашка в его строке открывает окно выбора — то
   * же, в котором выбирают вещь чертежа (таск 215). Вид нового проёма выбирают
   * шагом «Проёмы» окна «Что добавить» (таск 187).
   */
  async function chooseOpeningKind() {
    const opening = selectedOpening();
    if (!opening) return;
    const kind = await openOpeningPicker({
      kind: opening.kind,
      title: strings.workshop.openingChangeTitle,
    });
    if (!kind) return;
    // Проём могли удалить, пока окно было открыто.
    if (!findOpening(project(), opening.id)) return;
    setOpeningKind(kind);
  }

  function setOpeningKind(kind) {
    const opening = selectedOpening();
    if (!opening || opening.kind === kind) return;
    try {
      const patch = {
        kind,
        ...(openingHasLeaf(kind) ? { hinge: workshopDoorHinge, swing: workshopDoorSwing } : {}),
        // Стекло переживает смену вида: «у всех этих вариантов ещё и опция —
        // стеклянные», и человек, сменивший распашную на сдвижную, не должен
        // ставить отметку заново. У вида, который стеклянным не бывает, она
        // снимается сама (модель её туда и не пустит).
        glazed: openingCanGlaze(kind) && openingGlazed(opening),
      };
      commit(updateOpening(project(), opening.id, patch).project, strings.history.openingKind);
    } catch (error) {
      fail(error);
      sync();
    }
  }

  /**
   * Отметка «стеклянная» (таск 215, G321). У выделенного проёма — правкой через
   * историю, без выделения — у того, который встанет следующим.
   *
   * **Снятая отметка у двери прежней разметки меняет вид**: `glassDoor` — это
   * порода «дверь» со стеклом, и чтобы стекло ушло, проём обязан стать
   * распашной дверью. Обратно он уже не вернётся, и это нарочно: новая разметка
   * пишет породу плюс отметку, а два написания одного и того же разошлись бы на
   * первой же правке (G68 — читать оба, писать одно).
   */
  function applyGlazed(on) {
    const opening = selectedOpening();
    if (!opening) {
      workshopOpeningGlazed = Boolean(on);
      if (ghost && openingCanGlaze(ghost.opening.kind)) {
        ghost = { ...ghost, opening: { ...ghost.opening, glazed: Boolean(on) } };
      }
      sync();
      redraw();
      return;
    }
    try {
      const kind = on ? opening.kind : openingKindBase(opening.kind) || opening.kind;
      commit(
        updateOpening(project(), opening.id, { kind, glazed: Boolean(on) }).project,
        strings.history.openingGlazed,
      );
      workshopOpeningGlazed = Boolean(on);
    } catch (error) {
      fail(error);
      sync();
    }
  }

  // Призрак под курсором: что встанет и встанет ли. Считается той же попыткой
  // записи, которой пойдёт клик, — значит красный призрак и отказ клика не
  // могут разойтись.
  function updateGhost(pointMm) {
    const pick = wallUnder(pointMm);
    if (!pick) {
      ghost = null;
      return;
    }
    const base = openingDraft(workshopOpeningKind);
    const atMm = workshopOpeningAt(pick.wall, pointMm, base.widthMm);
    const candidate = { wallId: pick.wall.id, atMm, ...base };
    const attempt = workshopTryOpening(project(), candidate, null);
    ghost = { wall: pick.wall, opening: candidate, ok: attempt.ok, message: attempt.ok ? "" : attempt.message };
  }

  /**
   * Чем этот призрак отличается от прежнего: стена, место на ней и ответ
   * модели. Кадр перерисовывается только на смену отпечатка — движение мыши
   * вдоль стены на доли миллиметра кадра не стоит.
   */
  function ghostStamp() {
    return ghost ? ghost.opening.wallId + ":" + ghost.opening.atMm + ":" + ghost.ok : "";
  }

  function wallUnder(pointMm) {
    const list = walls();
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const wall = wallBodyGeometry(list[index]);
      const limit = Math.max(WORKSHOP_WALL_PX / view.zoom, Number(wall.thicknessMm) / 2);
      if (segmentDistanceMm(pointMm, wall.aMm, wall.bMm) <= limit) return { wall };
    }
    return null;
  }

  function placeOpening() {
    if (!ghost) return;
    if (!ghost.ok) {
      // Отказ уже назван строкой под полем и красным призраком — повторять его
      // плашкой на каждый промах мыши значит замучить человека.
      return;
    }
    const attempt = workshopTryOpening(project(), ghost.opening, null);
    if (!attempt.ok) {
      ghost.ok = false;
      ghost.message = attempt.message;
      sync();
      return;
    }
    // Поставленный проём **не выделяется**, и это поймано живым прогоном:
    // выделенный проём перехватывает кнопки видов — следующее нажатие «Дверь»
    // превращало в дверь только что поставленное окно вместо того, чтобы
    // выбрать, чем будет следующий клик. Человек ставит десять окон подряд, а
    // правит их потом и отдельным занятием — как и цепочку стен, которая себя
    // тоже не выделяет.
    commit(attempt.project, strings.history.openingAdd);
  }

  function applyOpeningFields() {
    const opening = selectedOpening();
    if (!opening) {
      sync();
      return;
    }
    // Разбор — модельный и поле за полем (находка 9 разбора механик): четыре
    // числа разбирались `Number()`, и негодное любое из них давало молчаливый
    // `sync()` — прежние числа возвращались, не сказав, какое не понравилось.
    const parsed = workshopParseFields([
      { key: "widthMm", input: openingWidth, value: openingWidth.value, parse: drawingPositiveMm },
      { key: "heightMm", input: openingHeight, value: openingHeight.value, parse: drawingPositiveMm },
      { key: "heightAboveFloorMm", input: openingFloor, value: openingFloor.value, parse: drawingOffsetMm },
      { key: "atMm", input: openingAt, value: openingAt.value, parse: drawingOffsetMm },
    ]);
    const openingInputs = [openingWidth, openingHeight, openingFloor, openingAt];
    if (uiMarkBad(openingBad, openingInputs, parsed.bad)) return;
    const sizes = {
      widthMm: parsed.values.widthMm,
      heightMm: parsed.values.heightMm,
      heightAboveFloorMm: parsed.values.heightAboveFloorMm,
    };
    const patch = { ...sizes, atMm: parsed.values.atMm };
    const attempt = workshopTryOpening(project(), patch, opening.id);
    if (!attempt.ok) {
      // Отказ, который к одному полю не привязан («окно не садится в эту
      // стену»), остаётся плашкой: показать его у одного из четырёх полей
      // значило бы указать не на то. Числа при этом не откатываются — набранное
      // остаётся на правку.
      notify(attempt.message, "error");
      return;
    }
    // Поправленный размер **выделенного** проёма становится и умолчанием для
    // следующего такого же: то же правило, что было у полей в колонке (поправил
    // окно на 1300 — следующее окно встанет 1300).
    workshopOpeningSizes[opening.kind] = sizes;
    commit(attempt.project, strings.history.openingEdit);
  }

  /**
   * О какой двери сейчас речь: о выделенной, а без выделения — о той, которую
   * поставит следующий клик. Правило то же, по которому колонка показывает
   * толщину стены и габариты вещи, и второго его описания здесь нет.
   */
  function doorState(opening) {
    return opening && openingHasLeaf(opening.kind)
      ? { hinge: opening.hinge, swing: opening.swing }
      : { hinge: workshopDoorHinge, swing: workshopDoorSwing };
  }

  /**
   * Поставить двери состояние — одна дверь на все три двери к нему: кнопки
   * «Петли» и «Открывание» в колонке, ручки у петли и на кончике полотна,
   * клавиши `Q` и `E` (таск 180). Выделенной — правкой через историю, без
   * выделения — той, которая встанет следующей.
   *
   * **Призрак под рукой переставляется здесь же.** До таска 180 кнопка в
   * колонке меняла слова, а призрак оставался прежним до следующего движения
   * мыши — то есть обещал дверь, которой уже не выберут. Пересчитывать его
   * целиком незачем: створка не меняет ни места проёма, ни ответа модели
   * «влезает ли он», — поэтому у него переставляются два поля, а `ok` и
   * причина отказа остаются теми же.
   */
  function applyDoorState(state) {
    const opening = selectedOpening();
    // Выделенной двери нет — значит речь о той, которая встанет по клику: её
    // состояние живёт в сеансе, как толщина новых стен и габариты новой вещи.
    // Кнопки в строке сюда не попадают (они видны только у выделенной), а
    // `Q` и `E` — попадают, и в этом вся суть требования G268.
    if (!opening || !openingHasLeaf(opening.kind)) {
      workshopDoorHinge = state.hinge;
      workshopDoorSwing = state.swing;
      if (ghost && openingHasLeaf(ghost.opening.kind)) {
        ghost = { ...ghost, opening: { ...ghost.opening, hinge: state.hinge, swing: state.swing } };
      }
      sync();
      redraw();
      return;
    }
    try {
      commit(updateOpening(project(), opening.id, state).project, strings.history.openingSwing);
      workshopDoorHinge = state.hinge;
      workshopDoorSwing = state.swing;
    } catch (error) {
      fail(error);
      sync();
    }
  }

  /**
   * Переключить створку двери. Четыре сочетания — четыре разные двери, и
   * различают их на плане по рисунку, а не по двум полям. Поэтому у выделенной
   * двери на чертеже стоят две ручки: у петли и на кончике полотна. Кнопки в
   * колонке делают то же самое словами — для тех, кто ищет глазами подпись.
   *
   * Кнопка переставляет **один** признак — тот, который на ней написан; по
   * кольцу всех четырёх ведут `Q` и `E` (`stepDoor`).
   */
  function flipDoor(what) {
    const now = doorState(selectedOpening());
    const other = (list, value) => (value === list[0] ? list[1] : list[0]);
    applyDoorState(
      what === "hinge"
        ? { hinge: other(OPENING_HINGES, now.hinge), swing: now.swing }
        : { hinge: now.hinge, swing: other(OPENING_SWINGS, now.swing) },
    );
  }

  /** О каком виде сейчас речь: о выделенном, а без выделения — о том, что встанет. */
  function doorKind() {
    const opening = selectedOpening();
    return opening && openingHasLeaf(opening.kind) ? opening.kind : workshopOpeningKind;
  }

  /**
   * `Q` и `E` — четыре двери по кругу (таск 180, G268). Слова заказчика: «при
   * установке дверей так же вращай их по Q/E причём сразу по 4 значениям —
   * сперва сторона петель, потом сторона открытия».
   *
   * Кольцо живёт в модели (`OPENING_DOOR_STATES`), здесь только шаг по нему:
   * `E` вперёд, `Q` назад. Третьего механизма у проёма не заводится — это те
   * же клавиши и то же условие «выделенное, а без выделения то, что встанет»,
   * которыми таск 168 поворачивает вещь чертежа. Набор состояний другой: у
   * вещи угол, у двери четыре сочетания петель и стороны.
   */
  function stepDoor(delta) {
    // Кольцо — по виду (таск 215): у одностворчатой распашной оно из четырёх
    // положений, у двустворчатой из двух. Считает его модель, здесь только шаг.
    applyDoorState(openingDoorStep(doorState(selectedOpening()), delta, doorKind()));
  }

  /** Есть ли сейчас дверь, которую листать: выделенная или та, что встанет. */
  function doorTurnable() {
    if (selected) return Boolean(selectedOpening()) && openingHasLeaf(selectedOpening().kind);
    return tool === "openings" && openingHasLeaf(workshopOpeningKind);
  }

  // ——— объекты на полу ——————————————————————————————————————————————————

  // Справочника видов вещь каталога больше не заводит (таск 154): её имя и
  // габариты лежат в сборке, а в объект пишется один ключ. Прежние виды в
  // чужом объекте при этом остаются на месте — ни одной записи их справочника
  // сборка не трогает (G68).
  //
  // Лист у схемы без подложки заводит **вещь тоже**, а не только первая стена,
  // и вместе с листом переносятся метки (дефект D67). Поэтому отдаётся весь
  // ответ: о пересчёте надо сказать словом, а не выбросить его число.
  function withSheet() {
    return workshopEnsureSheet(project(), schemeId);
  }

  /**
   * Открыть окно выбора вещи (таск 170, G252).
   *
   * Окно одно на оба случая — поставить новую и сменить у выделенной, — и
   * горит в нём та вещь, о которой сейчас речь. Заголовок разный нарочно: при
   * выделенной вещи человек правит стоящее на чертеже, и окно обязано сказать
   * это словом, а не промолчать.
   *
   * Серия из шести вещей подряд (кухня) переезда в окно боялась не зря, и
   * отвечено на это тремя вещами: в окне нет шага категории — все вещи стоят
   * сразу; выбранная залипает в плашке, и шесть одинаковых ставятся кликами
   * без диалога; поиск с Enter даёт путь без мыши (`objectPicker.js`).
   */
  async function chooseThing() {
    const object = selectedObject();
    if (!object) return;
    const picked = await openObjectPicker({
      key: objectKey(object),
      title: strings.workshop.objectChange,
    });
    if (!picked) return;
    setObjectKey(picked);
  }

  /**
   * Сменить вещь у **выделенной**: прежний вид из справочника уходит вместе со
   * своим полем, а имя на чертеже становится каталожным.
   *
   * Выбрали ту же самую — шага истории не будет: пустая правка в стеке отмены
   * стоила бы человеку одного Ctrl+Z впустую (то же правило, что у «К стене»).
   * У вещи прежней разметки `catalogKey` нет вовсе, и выбор её же ключа —
   * настоящая правка: вид справочника уступает место каталогу.
   */
  function setObjectKey(key) {
    const object = selectedObject();
    if (!object || object.catalogKey === key) return;
    try {
      commit(updateSchemeObject(project(), object.id, { catalogKey: key }).project, strings.history.objectEdit);
    } catch (error) {
      fail(error);
      sync();
    }
  }

  /**
   * Способ ставить новую вещь приходит из окна «Что добавить» (таск 187).
   *
   * Размеры при смене способа больше не сбрасываются: окно их уже показало и
   * отдало вместе со способом — сбрось их здесь, и набранная в окне ширина
   * полосы пропала бы по дороге.
   */
  function setObjectWay(way) {
    if (!WORKSHOP_OBJECT_WAYS.includes(way) || way === workshopObjectWay) return;
    // Способ — это «что рисуем», как тип на плане: начатое прежним способом
    // дочерчивается прежним способом (`settleDraft` спрашивает ещё не
    // сменившийся `workshopObjectWay`), а не пропадает от выбора в окне.
    settleDraft();
    workshopObjectWay = way;
    draft = null;
    // Призрак принадлежит клику, а не росчерку: сменили способ — он уходит.
    // Иначе он остался бы под рукой с прежним габаритом и обещал бы клик там,
    // где теперь обводят контур.
    objectGhost = null;
    sync();
  }

  /**
   * Настройки нового элемента: одна сборка на окно «Что добавить» и на плашку
   * колонки. Разойдись они — человек читал бы в колонке одно, а в окне другое.
   */
  function pickerSettings() {
    const sizes = objectSizes(null);
    return {
      adding: workshopAdding,
      walls: { thicknessMm: workshopThicknessMm, anchor: workshopWallAnchor },
      openings: {
        kind: workshopOpeningKind,
        sizes: workshopOpeningSizes,
        hinge: workshopDoorHinge,
        swing: workshopDoorSwing,
        glazed: workshopOpeningGlazed,
      },
      objects: {
        key: workshopObjectKey,
        way: workshopObjectWay,
        sizes: {
          widthMm: sizes.widthMm,
          depthMm: sizes.depthMm,
          turnDeg: workshopTurnDeg(sizes.turnDeg),
          heightMm: sizes.heightMm === undefined ? null : sizes.heightMm,
          heightAboveFloorMm: sizes.heightAboveFloorMm || 0,
        },
      },
    };
  }

  /**
   * Окно «Что добавить» (таск 187, G280) — та же дверь, что плашка типа у
   * меток: и «чем ставлю», и «с какими настройками».
   *
   * Записывает ответ **целиком**: всё в окне — это умолчания нового элемента, и
   * терять поправленный размер окна из-за того, что человек в последнюю минуту
   * взялся за стену, нельзя. Отказ («Отмена») не записывает ничего.
   */
  async function chooseAdding() {
    const picked = await openDrawPicker({
      ...pickerSettings(),
      ways: WORKSHOP_OBJECT_WAYS,
      defaultsOf: workshopObjectDefaultsByKey,
    });
    if (!picked) return;
    const thickness = Math.round(Number(picked.walls.thicknessMm));
    if (Number.isFinite(thickness) && thickness >= 0) workshopThicknessMm = Math.min(WALL_THICKNESS_MM_MAX, thickness);
    if (["center", "left", "right"].includes(picked.walls.anchor)) workshopWallAnchor = picked.walls.anchor;
    workshopOpeningKind = picked.openings.kind;
    workshopOpeningSizes = picked.openings.sizes;
    workshopDoorHinge = picked.openings.hinge;
    workshopDoorSwing = picked.openings.swing;
    workshopOpeningGlazed = picked.openings.glazed === true;
    if (picked.objects.key) workshopObjectKey = picked.objects.key;
    // Размеры новой вещи — те, что показаны в окне: второго счёта здесь нет,
    // иначе окно обещало бы одно, а под рукой встало бы другое.
    workshopObjectSizes = { ...picked.objects.sizes };
    setObjectWay(picked.objects.way);
    // Выбрали, что добавлять, — значит собрались добавлять: занятие и режим
    // встают вместе, ровно как у меток (выбор типа включает «Добавление»).
    setAdding(picked.adding);
    sync();
  }

  // Рисуется ли объект росчерком — полосой или контуром. Клик по умолчаниям
  // росчерка не ведёт: он ставит вещь целиком с первого нажатия.
  function objectDrawn() {
    return tool === "objects" && workshopObjectWay !== "rect";
  }

  // Ключ той вещи, о которой сейчас речь: у выделенной — её собственный (у
  // прежней выведенный из имени), без выделения — выбранный плиткой.
  function objectKey(object) {
    return object ? schemeObjectKeyOf(project(), object) : workshopObjectKey;
  }

  // Умолчания берутся у каталога по ключу. Поправленное руками старше
  // умолчаний — `workshopObjectSizes` ложится сверху и живёт до смены вещи.
  function objectSizes(object) {
    const defaults = workshopObjectDefaultsByKey(objectKey(object));
    return { ...defaults, ...workshopObjectSizes, shape: workshopShapeOfWay(workshopObjectWay) };
  }

  /**
   * Призрак вещи под рукой: что встанет по клику. `null` — ставят росчерком
   * (полоса, контур), и призрак там свой — сама линия под рукой.
   */
  function objectGhostAt(pointMm) {
    const sizes = objectSizes(null);
    if (sizes.shape !== "rect") return null;
    const rect = workshopObjectRectAt(sizes, pointMm);
    // Высоты — ради подписи (таск 168): имя вещи на чертеже идёт с её верхом
    // над полом («Радиатор · верх 650 мм»), и верх считается из высоты и
    // посадки. Без них призрак подписался бы короче, чем подпишется вещь, —
    // то есть снова обещал бы не то. В саму постановку они идут своим путём,
    // `placeObject`: `workshopObjectRectAt` остаётся дверью для габарита.
    return rect && { ...rect, heightMm: sizes.heightMm, heightAboveFloorMm: sizes.heightAboveFloorMm };
  }

  /**
   * Поставить объект. `rect` — габарит, посчитанный контуром; без него
   * прямоугольник берёт размеры у вида (умолчания G192 остаются: контур — это
   * второй способ, а не замена первому).
   */
  function placeObject(pointMm, pointsMm, rect) {
    const sheet = withSheet();
    const ready = sheet.project;
    const sizes = objectSizes(null);
    const fields = rect
      ? { shape: "rect", ...rect }
      : sizes.shape === "polyline"
        ? { shape: "polyline", pointsMm, depthMm: sizes.depthMm }
        : // Та же дверь, из которой нарисован призрак под рукой: что показано,
          // то и встало — вместе с углом (таск 164).
          workshopObjectRectAt(sizes, pointMm);
    try {
      const added = addSchemeObject(ready, {
        schemeId,
        catalogKey: workshopObjectKey,
        heightMm: sizes.heightMm,
        heightAboveFloorMm: sizes.heightAboveFloorMm,
        ...fields,
      });
      // Как и проём, поставленный объект себя не выделяет: иначе выбор вещи в
      // колонке стал бы правкой только что поставленной.
      commit(added.project, strings.history.objectAdd);
      // О самой вещи плашки нет нарочно — она видна на чертеже. А вот
      // пересчёт меток под лист не виден ничем (дефект D67), и он говорит.
      if (sheet.marks > 0) notify(text("workshop.sheetMarks", { count: sheet.marks }), "success");
      return added.schemeObject;
    } catch (error) {
      fail(error);
      return null;
    }
  }

  /**
   * Повернуть на четверть оборота (таск 164): выделенную вещь — правкой через
   * историю, а без выделения — ту, которая встанет следующей. Одна дверь на
   * кнопки и на клавишу `R`.
   *
   * Полоса поворота не имеет — у неё форма задана точками, и кнопки ей
   * недоступны (`syncObject` их гасит).
   */
  function turnBy(deltaDeg) {
    const object = selectedObject();
    if (object) {
      if (object.shape === "polyline") return;
      try {
        commit(
          updateSchemeObject(project(), object.id, { turnDeg: workshopTurnBy(object.turnDeg, deltaDeg) }).project,
          strings.history.objectTurn,
        );
      } catch (error) {
        fail(error);
        sync();
      }
      return;
    }
    if (objectSizes(null).shape === "polyline") return;
    workshopObjectSizes = {
      ...workshopObjectSizes,
      turnDeg: workshopTurnBy(objectSizes(null).turnDeg, deltaDeg),
    };
    sync();
  }

  /**
   * Довернуть выделенную вещь спинкой к ближайшей стене. Притяжки при
   * постановке нет нарочно (`workshopWallTurnDeg`): человек ставит и под углом,
   * и правило «рядом стена — значит повернуть» спорило бы с его числом.
   *
   * Стены рядом нет — сказано словами: молчащая кнопка выглядит сломанной.
   */
  function turnToWall() {
    const object = selectedObject();
    if (!object || object.shape === "polyline") return;
    const turnDeg = workshopWallTurnDeg(walls(), object);
    if (turnDeg === null) {
      notify(strings.workshop.objectNoWall, "error");
      return;
    }
    // Уже стоит спинкой — шага истории не будет: пустая правка в стеке отмены
    // стоила бы человеку одного Ctrl+Z впустую.
    if (turnDeg === workshopTurnDeg(object.turnDeg)) return;
    try {
      commit(updateSchemeObject(project(), object.id, { turnDeg }).project, strings.history.objectTurn);
    } catch (error) {
      fail(error);
      sync();
    }
  }

  /** Покрасить выделенную вещь или снять цвет (`null`) — правкой через историю. */
  function applyObjectColor(part, color) {
    const object = selectedObject();
    if (!object) return;
    let result;
    try {
      result = setSchemeObjectColor(project(), object.id, part, color);
    } catch (error) {
      fail(error);
      return;
    }
    if (result.changed) commit(result.project, strings.history.objectColor);
  }

  /** Отразить выделенную лестницу — правкой через историю. */
  function applyMirror(on) {
    const object = selectedObject();
    if (!object || object.shape === "polyline") return;
    if ((object.mirror === true) === Boolean(on)) return;
    try {
      commit(updateSchemeObject(project(), object.id, { mirror: Boolean(on) }).project, strings.history.objectMirror);
    } catch (error) {
      fail(error);
      sync();
    }
  }

  function applyObjectFields() {
    const object = selectedObject();
    if (!object) {
      sync();
      return;
    }
    // Разбор — модельный и поле за полем (находка 9 разбора механик). Здесь
    // было хуже всего: `Number(objectTurn.value) || 0` превращало «абв» в ноль
    // **молча** и разворачивало вещь, а высота от пола так же уезжала в ноль.
    const rect = object.shape === "rect";
    const fields = [
      rect ? { key: "widthMm", input: objectWidth, value: objectWidth.value, parse: drawingPositiveMm } : null,
      { key: "depthMm", input: objectDepth, value: objectDepth.value, parse: drawingPositiveMm },
      rect ? { key: "turnDeg", input: objectTurn, value: objectTurn.value, parse: schemeObjectTurnDeg } : null,
      { key: "heightMm", input: objectHeight, value: objectHeight.value, parse: drawingHeightMm },
      { key: "heightAboveFloorMm", input: objectFloor, value: objectFloor.value, parse: drawingOffsetMm },
    ].filter(Boolean);
    const parsed = workshopParseFields(fields);
    const objectInputs = [objectWidth, objectDepth, objectTurn, objectHeight, objectFloor];
    if (uiMarkBad(objectBad, objectInputs, parsed.bad)) return;
    const patch = {
      depthMm: parsed.values.depthMm,
      heightMm: parsed.values.heightMm,
      heightAboveFloorMm: parsed.values.heightAboveFloorMm,
    };
    if (rect) {
      patch.widthMm = parsed.values.widthMm;
      patch.turnDeg = parsed.values.turnDeg;
    }
    try {
      commit(updateSchemeObject(project(), object.id, patch).project, strings.history.objectEdit);
    } catch (error) {
      // Отказ, не привязанный к полю, остаётся плашкой.
      fail(error);
      sync();
    }
  }

  /**
   * Высота схемы и высота помещения: тот же ответ на негодное число, что в
   * колонке (находка 9 разбора механик) — красное поле и причина строкой в
   * окне. Плашку в углу тут показывать нельзя особенно: окно стоит поверх
   * поля и само закрывает тот угол.
   *
   * `line` и `input` — строка причины окна и поле, в котором набрали;
   * отвечает, записалось ли.
   */
  function applyHeight(run, label, input, line) {
    try {
      const result = run();
      uiMarkBad(line, [input]);
      if (!result.changed) return true;
      commit(result.project, label);
      return true;
    } catch (error) {
      const message = error && error.message ? error.message : String(error);
      uiMarkBad(line, [input], [{ input, message }]);
      return false;
    }
  }

  function attach() {
    try {
      commit(workshopAttachOrigin(project(), schemeId).project, strings.history.planOrigin);
      notify(strings.workshop.originSet, "success");
      // Подложка только что появилась в кадре — вписываем заново, иначе чертёж
      // остался бы в прежнем масштабе, а план ушёл за край поля.
      fit();
    } catch (error) {
      fail(error);
    }
  }

  // ——— указатель ———
  //
  // **Рука — холстовая** (дефект D23, слова заказчика: «навигация должна быть
  // как и у схемы»). Главное в ней не набор кнопок, а правило: любой жест,
  // который поехал, — это панорама, а действие занятия случается по
  // **отпусканию** и только если рука не поехала. На холсте так ведут себя и
  // рисование ломаной, и обводка помещения, и калибровка (`canvasDrag.kind`
  // попадает в список панорамы), и поэтому план там возится из любого режима
  // одной левой кнопкой.
  //
  // Прежде окно ставило вершину на **нажатии**, и подвинуть вид было нечем:
  // перетаскивание левой рисовало, а первое касание пальцем сажало вершину
  // раньше, чем второй палец успевал начать щипок. Отсюда и дефект.

  stage.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") {
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (fingers.size === 2) {
        drag = null;
        pan = null;
        // Нажатие первого пальца ещё не стало действием — и не станет: два
        // пальца пришли возить и приближать. Без этого щипок оставлял за
        // собой вершину, поставленную первым касанием.
        press = null;
        nav.pinchStart(fingersOnField());
        event.preventDefault();
        return;
      }
      if (fingers.size > 2) return;
    }
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
    // Средняя кнопка и Shift просят панораму прямо, без разбора: ими её и
    // просят. Остаются ради привычки — на холсте так же (там ещё и пробел).
    if (event.button === 1 || event.shiftKey || spacePan) {
      pan = { x: event.clientX, y: event.clientY };
      syncCursor();
      return;
    }
    if (slopeMode && !slopeMode.draft && !measuring() && grabSlopeHandle(event)) return;
    // Правка: если под рукой что-то есть — берём его, и дальше это
    // перетаскивание, а не панорама. Пусто — жест решится по отпусканию.
    //
    // Пока ждут точку привязки, под руку не берётся **ничего** (таск 208):
    // ожидание старше занятия, и нажатие обязано дойти до клика, а не увести
    // стену. Найдено живым прогоном: точку ставили по лестнице, а лестница
    // выделялась и ехала за рукой — щелчок до `tap` не доходил вовсе.
    // Пока мерят, под руку не берётся ничего — по той же причине, по которой
    // ничего не берётся в ожидании точки привязки: нажатие обязано дойти до
    // клика, а не увести стену из-под линейки (таск 237).
    if (tool === "edit" && !["room", CANVAS_MODE_ROOM_TRACE].includes(getState().mode) && !anchorPick && !splitPick && !slopeMode && !measuring()) {
      const boxPick = event.pointerType !== "touch" && boxMode ? pickForSelection(mmOf(event),false) : null;
      const boxSubject = workshopSelectionOf(boxPick);
      const selectedHit = boxSubject && selectedItems.some((item)=>drawingSelectionKey(item)===drawingSelectionKey(boxSubject));
      if (event.pointerType !== "touch" && boxMode && !selectedHit && onField(event)) {
        const at=pointOf(event);
        drag={kind:"selectionBox",start:at,end:at,toggle:event.ctrlKey||event.metaKey,moved:false,event,before:project(),selected:[...selectedItems]};
        selectionBox=drag;redraw();return;
      }
      const state = getState();
      const outline = state.drawingRoomsShown !== false && state.selectedOutlineId && state.editPathId === state.selectedOutlineId
        ? findOutline(project(), state.selectedOutlineId) : null;
      if (outline && outline.schemeId === schemeId) {
        const pointsMm = outline.points.map((point) => planFractionToMm(project(), schemeId, point)).filter(Boolean);
        const handles = pathVertexHandles(WORKSHOP_UNIT, pointsMm, view);
        const handle = hitPathHandle(handles, pointOf(event));
        if (handle) {
          select({ kind: "outline", id: outline.id });
          drag = {
            kind: "outlineVertex", id: outline.id, index: handle.index,
            startMm: mmOf(event), start: { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" },
            moved: false, toMm: pointsMm[handle.index], before: project(),
          };
          return;
        }
        const point = mmOf(event);
        const edge = pointsMm.some((a, index) => segmentDistanceMm(point, a, pointsMm[(index + 1) % pointsMm.length]) <= WORKSHOP_WALL_PX / view.zoom);
        if (edge) {
          select({ kind: "outline", id: outline.id });
          drag = { kind: "outlineEdge", start: { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" }, moved: false };
          return;
        }
      }
      const pick = pickForSelection(mmOf(event));
      if (pick) {
        grab(pick, event);
        return;
      }
    }
    // Всё остальное — нажатие без решения: поехала рука — панорама, не поехала
    // — клик занятия.
    // Палец помечается здесь: мерка «поехал» у него своя, а спросить
    // `pointerType` потом будет негде — движение приходит с окна.
    press = { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" };
  });

  // Что берёт «Правка» под руку. Ручки створки ничего не таскают — они
  // переключают дверь по нажатию: перетаскиванием дверь не «приоткроешь», у
  // неё четыре положения, а не непрерывный угол.
  function grab(pick, event) {
    const subject = pick.kind === "hinge" || pick.kind === "swing" ? {kind:"opening",id:pick.id} : workshopSelectionOf(pick);
    if (event.ctrlKey || event.metaKey) {
      toggleSelection(subject);
      return;
    }
    if (pick.kind === "hinge" || pick.kind === "swing") { flipDoor(pick.kind); return; }
    const inGroup = selectedItems.length > 1 && selectedItems.some((item) => item.kind === subject.kind && item.id === subject.id);
    if (!inGroup) select(subject);
    drag = {
      kind: inGroup ? "group" : pick.kind,
      id: pick.id,
      wallId: pick.wallId,
      atMm: pick.atMm,
      fromMm: pick.atMm,
      startMm: mmOf(event),
      start: { x: event.clientX, y: event.clientY, touch: event.pointerType === "touch" },
      moved: false,
    };
    drag.before = project();
    if (inGroup) drag.selection = [...selectedItems];
    // Опора переноса: ею взятое садится на узел сетки (дефект D40). Берётся на
    // нажатии — пока вещь ещё та, за которую взялись.
    if (pick.kind === "object") drag.anchorMm = workshopMoveAnchorMm(findSchemeObject(project(), pick.id));
    if (pick.kind === "wall") drag.anchorMm = workshopMoveAnchorMm(findWall(project(), pick.id));
    if (pick.kind === "objectHandle") {
      drag.handle = pick.handle;
      drag.toMm = workshopRoundMm(screenToPlan({ x: pick.handle.x, y: pick.handle.y }, WORKSHOP_UNIT, view));
    }
  }

  /**
   * Клик занятия: рука не поехала, и жест оказался не панорамой.
   *
   * Точка берётся из события отпускания, а не нажатия: разошлись они не больше
   * чем на мерку «рука поехала» (`workshopHandMoved`) — иначе этот путь бы и не
   * вызвался, —
   * и притяжка всё равно ставит вершину в узел или на ровный угол.
   */
  function tap(event) {
    // Линейка забирает щелчок себе раньше всех ожиданий и занятий (таск 237):
    // пока она включена, рука показывает концы отрезка и ничего не чертит.
    if (measuring()) {
      measureClick(event);
      return;
    }
    // Ждут точку привязки — щелчок принадлежит ей, а не занятию (таск 208).
    // Проверка стоит первой нарочно: иначе клик успел бы поставить вершину.
    if (anchorPick) {
      placeAnchor(event);
      return;
    }
    if (splitPick) {
      placeSplit(event);
      return;
    }
    // Скаты (ADR 043): пока плашка открыта, щелчок в поле — её.
    if (slopeMode) {
      slopeTap(event);
      return;
    }
    const roomMode = getState().mode;
    if (roomMode === "room") {
      addVertex(event);
      return;
    }
    if (roomMode === CANVAS_MODE_ROOM_TRACE) {
      roomTraceClick(event);
      return;
    }
    if (tool === "walls") {
      addVertex(event);
      return;
    }
    // Проём ставится **в готовую стену** (G176): человек показывает на стену,
    // проём садится серединой под курсор. Отдельной фигуры рядом со стеной не
    // бывает — проём живёт в стене и нигде больше (ADR 008).
    if (tool === "openings") {
      updateGhost(mmOf(event));
      placeOpening();
      return;
    }
    if (tool === "objects") {
      // Три способа, и первый клик у каждого свой: полоса и контур начинают
      // росчерк, прямоугольник ставится целиком по умолчаниям вида (G192).
      if (objectDrawn()) addVertex(event);
      // Точка — у призрака (таск 168): он её показал, и до полуметра расхождения
      // между показанным и вставшим набиралось на одной дрогнувшей руке
      // (`workshopPlacePointMm`).
      else {
        const snap = snapOf(mmOf(event), event.altKey);
        markCorner(snap.corner);
        placeObject(workshopPlacePointMm(objectGhost, event.altKey, snap.point), null);
      }
      return;
    }
    if (tool === "edit" && getState().drawingRoomsShown !== false) {
      const point = planMmToFraction(project(), schemeId, mmOf(event));
      const outline = point && outlineAtPoint(project(), schemeId, point);
      if (outline) {
        select({ kind: "outline", id: outline.id });
        setState({ selectedOutlineId: outline.id, selectedMarkIds: [], activeRoomId: outline.roomId, inspectorRoomId: outline.roomId, editPathId: outline.id });
        return;
      }
    }
    // «Правка» по пустому месту снимает выделение — как клик по пустому месту
    // на холсте. Взятое под руку сюда не доходит: оно ушло в `drag`.
    select(null);
    if (getState().selectedOutlineId || getState().inspectorRoomId) {
      setState({ selectedOutlineId: null, inspectorRoomId: null, editPathId: null });
    }
  }

  function finishRoomDraft() {
    if (!draft || draft.points.length < 3) {
      notify(strings.canvas.outlineTooShort);
      return;
    }
    const before = project();
    try {
      const made = workshopRoomManual(before, schemeId, getState().activeRoomId, draft.points);
      if (!made.ok) {
        notify(canvasRoomTraceSaid(before, made), "error");
        return;
      }
      draft = null;
      canvasCommit(before, made.project, strings.history.addOutline, {
        schemeId, selection: [], patch: { mode: "select", selectedOutlineId: made.outline.id, editPathId: made.outline.id, inspectorRoomId: made.outline.roomId },
      });
      sync();
    } catch (error) { fail(error); }
  }

  function roomTraceClick(event) {
    const before = project();
    try {
      const found = workshopRoomTrace(before, schemeId, getState().activeRoomId, mmOf(event));
      if (!found.ok) {
        notify(canvasRoomTraceSaid(before, found), "error");
        return;
      }
      const made = found;
      canvasCommit(before, made.project, strings.history.addOutlineTraced, {
        schemeId, selection: [], patch: { mode: "select", selectedOutlineId: made.outline.id, editPathId: made.outline.id, inspectorRoomId: made.outline.roomId },
      });
      notify(text("roomTrace.found", { area: formatMeters(found.areaMm2 / 1e6), count: found.points.length }));
    } catch (error) { fail(error); }
  }

  function addVertex(event) {
    const snap = snapOf(mmOf(event), event.altKey);
    markCorner(snap.corner);
    if (!draft) {
      draft = { points: [snap.point], cursor: snap.point, snap };
      paint();
      return;
    }
    // Клик по концевой вершине ничего не добавляет: это первая половина двойного
    // клика, которым росчерк заканчивают. Разбор общий с планом
    // (`gestureDraftClick`, таск 167) — и порог тот же, в экранных пикселях:
    // попасть в вершину миллиметр в миллиметр нельзя.
    const kind = gestureDraftClick(draft.points.map(screenOf), pointOf(event), WORKSHOP_VERTEX_PX);
    if (kind === "last") return;
    // Контуру отказывается и по первой вершине: замыкают его двойным кликом, как
    // ломаную метки. Открытому росчерку — цепочке стен, полосе — клик в первую
    // вершину, наоборот, нужен: кольцо он замыкает повтором точки, отметки
    // «замкнуто» у него нет.
    if (kind === "first" && (getState().mode === "room" || (workshopObjectWay === "contour" && tool === "objects"))) return;
    draft = gestureDraftStep(draft, "add", { snap }).draft;
    paint();
  }

  stage.addEventListener("dblclick", (event) => {
    event.preventDefault();
    if (measuring()) return;
    if (getState().mode === "room") {
      if (draft && gestureDraftEnd(draft.points.map(screenOf), pointOf(event), WORKSHOP_VERTEX_PX) === "close") finishRoomDraft();
      return;
    }
    if (getState().mode === CANVAS_MODE_ROOM_TRACE) return;
    if (slopeMode) {
      if (!active() || measuring()) return;
      if (slopeMode.draft) finishSlopeDraft();
      else dropSlopeVertex(event);
      return;
    }
    if (tool === "walls") {
      finishChain();
      return;
    }
    // Правка: двойной клик по вершине полосы её убирает — как двойной клик по
    // вершине ломаной метки на холсте.
    if (tool === "edit" && getState().drawingRoomsShown !== false && selected && selected.kind === "outline" && getState().editPathId === selected.id && !measuring() && !anchorPick && !splitPick) {
      const outline = findOutline(project(), getState().selectedOutlineId);
      if (outline && outline.schemeId === schemeId) {
        const pointsMm = outline.points.map((point) => planFractionToMm(project(), schemeId, point)).filter(Boolean);
        const target = mmOf(event);
        let vertex = null;
        pointsMm.forEach((point, index) => {
          const gap = Math.hypot(point.x - target.x, point.y - target.y);
          if (gap <= WORKSHOP_VERTEX_PX / view.zoom && (!vertex || gap < vertex.gap)) vertex = { index, gap };
        });
        try {
          if (vertex) {
            const after = removeOutlinePoint(project(), outline.id, vertex.index).project;
            canvasCommit(project(), after, strings.history.outlineVertexRemove, { patch: { selectedOutlineId: outline.id } });
            return;
          }
          let best = null;
          for (let index = 0; index < pointsMm.length; index += 1) {
            const a = pointsMm[index];
            const b = pointsMm[(index + 1) % pointsMm.length];
            const distance = segmentDistanceMm(target, a, b);
            if (distance <= WORKSHOP_WALL_PX / view.zoom && (!best || distance < best.distance)) best = { index, distance };
          }
          if (best) {
            const fraction = planMmToFraction(project(), schemeId, target);
            const after = insertOutlinePoint(project(), outline.id, best.index, fraction).project;
            canvasCommit(project(), after, strings.history.outlineVertexAdd, { patch: { selectedOutlineId: outline.id } });
          }
        } catch (error) { fail(error); }
      }
      return;
    }
    if (tool === "edit") {
      if (selectedItems.length>1 || boxMode) return;
      dropObjectVertex(event);
      return;
    }
    if (tool !== "objects" || !draft) return;
    if (workshopObjectWay === "polyline") {
      finishBand();
      return;
    }
    // Контур заканчивается тем же двойным кликом, что ломаная метки на плане
    // (таск 167): по первой вершине — замкнут, и вещь встаёт; в стороне от
    // концов — просто две вершины, рисование продолжается.
    const end = gestureDraftEnd(draft.points.map(screenOf), pointOf(event), WORKSHOP_VERTEX_PX);
    if (end === "none") return;
    if (end === "close") {
      finishContour();
      return;
    }
    // Остаётся «закончить незамкнутым» — двойной клик по последней вершине. У
    // контура такого ответа нет: незамкнутый контур вещью не становится (G193).
    // Терять за это четыре клика человеку незачем — черновик остаётся на поле,
    // сказано только, чего не хватает.
    notify(strings.workshop.contourOpen, "error");
  });

  // Полоса объекта — тот же росчерк, что цепочка стен, только кончается одним
  // объектом с шириной полосы, а не чередой отрезков: кухонный фронт идёт по
  // стене с поворотом, а глубина у него одна.
  function finishBand(options = {}) {
    if (!draft) return;
    const points = draft.points;
    draft = null;
    if (points.length < 2) {
      sync();
      return;
    }
    const added = placeObject(null, points);
    // Двойным кликом полоса встаёт молча — она видна на поле, и плашка тут не
    // нужна. Дочерченная словами — наоборот: человек в этот миг смотрит не на
    // поле, а на кнопку занятия, которую нажал.
    if (added && options.settled) {
      notify(text("workshop.bandAdded", { count: points.length }) + " " + strings.workshop.draftSettled, "success");
    }
    sync();
  }

  /**
   * Замкнуть контур — и получить прямоугольник (G193).
   *
   * Габарит считает `workshopRectFromContour` — **та же функция**, что рисует
   * призрак под рукой: что показано, то и записано. Контур, из которого
   * прямоугольника не выходит (меньше трёх вершин, все вершины на одной линии),
   * черновик не теряет: сказано, чего не хватает.
   *
   * Посчитанные размеры уходят в умолчания сеанса — тогда они **видны в
   * колонке** сразу, тем же порядком, каким в окне помнится толщина стен и
   * размер окна: поправил окно на 1300 — следующее окно встанет 1300.
   */
  function finishContour(options = {}) {
    if (!draft) return;
    const rect = workshopRectFromContour(draft.points);
    if (!rect) {
      notify(strings.workshop.contourFlat, "error");
      return;
    }
    draft = null;
    const added = placeObject(null, null, rect);
    if (added) {
      workshopObjectSizes = {
        ...workshopObjectSizes,
        widthMm: rect.widthMm,
        depthMm: rect.depthMm,
        turnDeg: rect.turnDeg,
      };
      notify(
        text("workshop.contourAdded", { width: rect.widthMm, depth: rect.depthMm }) +
          (options.settled ? " " + strings.workshop.draftSettled : ""),
        "success",
      );
    }
    sync();
  }

  function onPointerMove(event) {
    if (closed) return;
    if (fingers.has(event.pointerId)) {
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (nav.pinching() && fingers.size >= 2) {
        // Щипок — общий ход полей (`planNav.js`), тот же, что на плане.
        nav.pinchMove(fingersOnField());
        return;
      }
    }
    // Нажатие, которое поехало, становится панорамой — и дальше ведёт её
    // обычная ветка. Отсчёт идёт от точки нажатия, а не от этого события:
    // иначе первые три пикселя терялись бы и план отставал от руки.
    if (press) {
      if (!workshopHandMoved(press, { x: event.clientX, y: event.clientY })) return;
      pan = { x: press.x, y: press.y };
      press = null;
    }
    if (pan) {
      panBy(event.clientX - pan.x, event.clientY - pan.y);
      pan = { x: event.clientX, y: event.clientY };
      return;
    }
    if (drag) {
      // Тап пальцем по стене её не двигает: мерка пальцевая, и четыре точки
      // дрожи остаются тапом, а не шагом «перенос стены» в истории.
      const start=drag.kind==="selectionBox"?{x:drag.event.clientX,y:drag.event.clientY}:drag.start;
      if (!drag.moved && !workshopHandMoved(start, { x: event.clientX, y: event.clientY })) return;
      drag.moved = true;
      dragTo(event);
      return;
    }
    // Второй конец мерки идёт за рукой (таск 237): число живое, пока тянут.
    // Пальцем этого хода нет — палец на поле означает панораму, а мерку он
    // ставит тапом.
    if (measuring()) {
      if (event.pointerType !== "touch") measureHover(event);
      return;
    }
    // Призрак точки привязки идёт за рукой — как призрак вещи (таск 208).
    // Стоит выше занятий по той же причине, что и клик: ожидание их старше.
    if (slopeMode) {
      if (slopeMode.draft) {
        const snap = onField(event) ? slopeSnap(event) : null;
        slopeMode = { ...slopeMode, draft: { ...slopeMode.draft, cursor: snap ? snap.point : null } };
        markCorner(snap ? snap.corner : null);
        redraw();
      } else {
        const chosen = slopeChosen();
        const next = chosen && onField(event) && layerOn("drawingShown") ? hitPathHandle(slopeHandles(chosen.slope), pointOf(event)) : null;
        if (!samePathHandle(next, slopeHover) && (next || slopeHover)) {
          slopeHover = next;
          syncCursor();
          redraw();
        }
      }
      return;
    }
    if (splitPick) {
      const next = onField(event) ? splitAtOf(event) : null;
      const was = splitPick.at;
      splitPick = { ...splitPick, at: next };
      if (!was !== !next || (next && was && (next.atMm !== was.atMm || next.ok !== was.ok))) redraw();
      return;
    }
    if (anchorPick) {
      const snap = onField(event) ? snapOf(mmOf(event), event.altKey) : null;
      const next = snap ? snap.point : null;
      const was = anchorPick.pointMm;
      const moved = Boolean(next) !== Boolean(was) || (next && was && (next.x !== was.x || next.y !== was.y));
      anchorPick = { pointMm: next };
      if (markCorner(snap ? snap.corner : null) || moved) redraw();
      return;
    }
    if (tool === "walls" || objectDrawn() || getState().mode === "room") {
      // Предпросмотра до первого клика нет — как и на холсте: тянуть резинку
      // не от чего. **Кольцо магнита при этом показывается** (таск 266): первая
      // вершина садится в угол ровно так же, как все следующие, и прыгать молча
      // она не должна — кадр заказывается только на смену угла под рукой.
      // Рука ушла в колонку — кольца быть не должно: магнит отвечает на «куда
      // сядет клик», а клика там не будет.
      if (!draft) {
        const caught = onField(event) ? snapOf(mmOf(event), event.altKey).corner : null;
        if (markCorner(caught)) redraw();
        return;
      }
      const snap = snapOf(mmOf(event), event.altKey);
      draft.cursor = snap.point;
      draft.snap = snap;
      markCorner(onField(event) ? snap.corner : null);
      redraw();
      return;
    }
    if (tool === "openings") {
      const before = ghostStamp();
      updateGhost(mmOf(event));
      if (ghostStamp() !== before) {
        // Причина отказа живёт строкой под кнопками, а не плашкой: курсор ходит
        // по стене десятками шагов в секунду, и плашка на каждый шаг была бы
        // не предупреждением, а помехой. Слова считает `workshopModeNote` — та
        // же, которой их пишет кадр колонки.
        syncModeNote();
        redraw();
      }
      return;
    }
    // Что встанет по клику — видно до клика (таск 164): призрак идёт за рукой с
    // теми размерами и тем углом, которые стоят в колонке. Росчерк сюда не
    // доходит — полосу и контур рисуют на глазах, и обещать там нечего.
    if (tool === "objects") {
      // Рука ушла с поля (курсор в колонке) — призрака нет: рисовать вещь там,
      // куда клик её не поставит, значило бы обещать невозможное.
      const snap = onField(event) ? snapOf(mmOf(event), event.altKey) : null;
      const next = snap ? snap.point : null;
      const was = objectGhost && objectGhost.pointMm;
      const moved = Boolean(next) !== Boolean(was) || (next && was && (next.x !== was.x || next.y !== was.y));
      objectGhost = next ? { pointMm: next, free: Boolean(event.altKey) } : null;
      if (markCorner(snap ? snap.corner : null) || moved) redraw();
      return;
    }
    const pick = pickForSelection(mmOf(event));
    const handle = pick && pick.kind === "objectHandle" ? pick.handle : null;
    const next = pick ? pick.kind + ":" + pick.id + ":" + (handle ? handle.kind + handle.index : "") : null;
    if (next !== hover) {
      hover = next;
      hoverHandle = handle;
      // Слова курсора — общие с планом (`render.cursorFor`, находка 6 разбора
      // механик): вершина и ручка-кольцо тянутся, створка и ручка нажимаются,
      // тело едет. Панорама и ожидание точки отвечают раньше — в `sync()`.
      node.style.cursor = cursorFor({
        pull: Boolean(pick && (pick.kind === "vertex" || (handle && (handle.kind === "vertex" || handle.kind === "turn")))),
        press: Boolean(pick && (pick.kind === "hinge" || pick.kind === "swing" || handle)),
        move: Boolean(pick),
      });
      // Ручка под рукой меняет рисунок — бледный «плюс» становится квадратом
      // будущей вершины. Кадр поэтому перерисовывается, а не только курсор.
      redraw();
    }
  }

  // Правка идёт одним шагом на всё перетаскивание: промежуточные кадры рисуются
  // из предпросмотра, а в объект уходит только то место, где руку отпустили.
  // Иначе стек отмены набивался бы сотней шагов за одно движение мыши.
  function dragTo(event) {
    if (drag.kind === "selectionBox") {
      drag.end = pointOf(event);
      drag.moved = true;
      selectionBox = drag;
      redraw();
      return;
    }
    if (drag.kind === "outlineEdge") return;
    if (drag.kind === "outlineVertex") {
      drag.toMm = mmOf(event);
      redraw();
      return;
    }
    if (drag.kind === "slopeHandle") {
      const points = drag.slope.pointsMm;
      const index = drag.handle.index;
      const vertex = drag.handle.kind === "vertex";
      const anchor = vertex ? (index + points.length - 1) % points.length : index;
      const snap = workshopSnapMm(workshopPathSources(points, anchor, vertex ? index : -1), mmOf(event), view, {
        free: event.altKey, gridMm: gridMm(), gridSnap: gridSnap(), corners: cornersMm(),
      });
      drag.toMm = snap.point;
      markCorner(snap.corner);
      redraw();
      return;
    }
    // Проём ездит **вдоль своей стены** и никуда больше: из стены он не
    // выходит, а поперёк её у него нет свободы — он в ней и живёт.
    if (drag.kind === "opening") {
      const opening = findOpening(project(), drag.id);
      const wall = opening ? findWall(project(), opening.wallId) : null;
      if (wall) drag.atMm = workshopOpeningAt(wall, mmOf(event), opening.widthMm);
      redraw();
      return;
    }
    // Ручка объекта: притяжка та же, что у правки ломаной на холсте — опора
    // соседняя вершина, сама с собой правимая не выравнивается
    // (`workshopPathSources`).
    if (drag.kind === "objectHandle") {
      const object = findSchemeObject(project(), drag.id);
      // Ручка поворота ходит по кругу, и притягивать её к узлам сетки не к
      // чему: у поворота свой шаг — 15°, и считает его `workshopTurnToward`
      // по той же примете `free`, что и вершина (зажатый Alt).
      if (object && drag.handle.kind === "turn") {
        drag.toMm = mmOf(event);
        drag.free = event.altKey;
        redraw();
        return;
      }
      if (object) {
        const points =
          object.shape === "polyline" ? object.pointsMm || [] : schemeObjectCorners(object);
        const anchor = workshopPathAnchor(points, drag.handle);
        drag.toMm = workshopSnapMm(
          workshopPathSources(points, anchor.anchorIndex, anchor.skipIndex),
          mmOf(event),
          view,
          { free: event.altKey, gridMm: gridMm(), gridSnap: gridSnap() },
        ).point;
      }
      redraw();
      return;
    }
    if (drag.kind === "group") {
      const snap = workshopMoveDeltaMm(drag.anchorMm || drag.startMm,drag.startMm,mmOf(event),view,{free:event.altKey,gridMm:gridMm(),gridSnap:gridSnap(),corners:[]});
      drag.deltaMm = snap.deltaMm;
      markCorner(snap.corner);
      try { drag.preview=moveDrawingSelection(drag.before,drag.selection,drag.deltaMm).project;drag.error=null; }
      catch(error){drag.preview=null;drag.error=error;}
      redraw();
      return;
    }
    // Магнит угла и у ведомой вершины, и у переноса (таск 271, долг таска 266):
    // цели те же, что у рисования, минус углы стен, которые едут с рукой.
    // Кольцо помечается **здесь**, у того, кто решает, нужен ли кадр, а не
    // внутри притяжки (ловушка таска 266): `dragTo` перерисовывает поле на
    // каждый ход руки, и ответа `markCorner` ему не надо.
    const options = {
      free: event.altKey,
      gridMm: gridMm(),
      gridSnap: gridSnap(),
      corners: dragCatchesCorner() ? dragCornersMm() : [],
    };
    if (drag.kind === "vertex") {
      const snap = workshopSnapMm(vertexAnchor(drag), mmOf(event), view, { ...options, lineSnap: true });
      drag.toMm = snap.point;
      drag.snap = snap;
      markCorner(snap.corner);
    } else {
      // Переносят вещь или стену: к узлу — и к углу — притягивается **их**
      // опорная точка, а не место, за которое взяли (дефект D40, таск 271) —
      // `workshopMoveDeltaMm`.
      const snap = workshopMoveDeltaMm(drag.anchorMm, drag.startMm, mmOf(event), view, options);
      drag.deltaMm = snap.deltaMm;
      markCorner(snap.corner);
    }
    redraw();
  }

  // Объект едет целиком: у прямоугольника двигается середина, у полосы — все
  // её вершины. Поворот при этом не трогается — вещь переставили, а не
  // повернули. Арифметика живёт в модели (`moveSchemeObject`): тем же сдвигом
  // и тем же правилом вещь возит знак связанного прибора на плане (таск 252),
  // и двух ответов на «как переставить вещь» в сборке быть не должно.
  function movedObject(object, deltaMm) {
    return moveSchemeObject(project(), object.id, deltaMm).project;
  }

  /**
   * Записать правку объекта за ручку — **тем же патчем**, которым рисовался
   * предпросмотр (`workshopObjectPatch`). Одной правкой на весь жест: стек
   * отмены не набивается кадрами, и Ctrl+Z возвращает место, где была вещь до
   * того, как за неё взялись.
   */
  function applyObjectHandle(current) {
    const object = findSchemeObject(project(), current.id);
    const patch = object ? workshopObjectPatch(object, current.handle, current.toMm, { free: current.free }) : null;
    if (!patch) {
      sync();
      return;
    }
    const label =
      current.handle.kind === "turn"
        ? strings.history.objectTurn
        : object.shape === "polyline"
          ? strings.history.objectPoint
          : strings.history.objectResize;
    try {
      commit(updateSchemeObject(project(), object.id, patch).project, label);
      // Вершина, поставленная только что этой же рукой: двойной клик по ней
      // ничего не убирает (та же оговорка, что у холста). Ручка поворота
      // вершин не ставит — ей здесь нечего помнить.
      if (current.handle.kind === "insert" || current.handle.kind === "extend") {
        freshVertex = { id: object.id, index: addedIndex(object, current.handle), at: panNow() };
      }
    } catch (error) {
      fail(error);
      sync();
    }
  }

  // Куда встала новая вершина: разбивка садится сразу за своим отрезком,
  // продолжение — в голову или в хвост списка (`canvasAddedIndex` у холста).
  function addedIndex(object, handle) {
    if (handle.kind === "extend") return handle.end === "start" ? 0 : (object.pointsMm || []).length;
    return handle.index + 1;
  }

  /**
   * Двойной клик по вершине полосы её убирает — тот же жест, что у ломаной
   * метки на холсте. Полосу короче двух вершин не оставляем не потому, что
   * здесь проверка, а потому что её не примет модель: слова отказа её же.
   */
  function dropObjectVertex(event) {
    const object = selectedObject();
    if (!object || object.shape !== "polyline") return;
    const handle = hitPathHandle(workshopObjectHandles(object, view), pointOf(event));
    if (!handle || handle.kind !== "vertex") return;
    if (
      freshVertex &&
      freshVertex.id === object.id &&
      freshVertex.index === handle.index &&
      panNow() - freshVertex.at < CANVAS_FRESH_VERTEX_MS
    ) {
      return;
    }
    const pointsMm = workshopPointsRemove(object.pointsMm, handle.index);
    if (!pointsMm) return;
    try {
      commit(
        updateSchemeObject(project(), object.id, { pointsMm }).project,
        strings.history.objectPoint,
      );
    } catch (error) {
      fail(error);
    }
  }

  // Якорь для магнита **направления** (кратно 15°) при переносе вершины —
  // противоположный конец той стены, за которую взялись: ровную стену тянут за
  // угол, и 15° отмеряются от её же второго конца. Магнит угла чертежа (таск
  // 266) к этому списку отношения не имеет — цели ему приходят отдельно
  // (`dragCornersMm`), и спорить им негде: угол решается раньше направления.
  function vertexAnchor(current) {
    const wall = walls().find((item) => item.id === current.wallId);
    if (!wall) return [];
    const same = wall.aMm.x === current.fromMm.x && wall.aMm.y === current.fromMm.y;
    return [same ? wall.bMm : wall.aMm];
  }

  function finishSelectionBox(box) {
    selectionBox = null;
    if (!box.moved) {
      const pick=pickForSelection(mmOf(box.event),false);
      const subject=workshopSelectionOf(pick);
      if(subject){if(box.toggle)toggleSelection(subject);else select(subject);}
      else if(!box.toggle)tap(box.event);
      redraw();return;
    }
    const hits = drawingSelectionInRect(project(),schemeId,view,box,selectionOptions());
    selectMany(box.toggle ? drawingSelectionToggle(selectedItems,hits) : hits);
  }

  function onPointerEnd(event) {
    if (fingers.has(event.pointerId)) {
      fingers.delete(event.pointerId);
      if (fingers.size < 2) nav.pinchEnd();
    }
    pan = null;
    syncCursor();
    // Нажатие, которое так и не поехало, — клик занятия. Отмена жеста
    // (`pointercancel`: палец увели за край, система забрала указатель)
    // действием не считается: холст решает так же.
    const pressed = press;
    press = null;
    if (pressed && !drag) {
      if (event.type !== "pointercancel") tap(event);
      return;
    }
    if (!drag) return;
    const current = drag;
    drag = null;
    if (event.type === "pointercancel") { selectionBox = null; markCorner(null); redraw(); return; }
    if (current.before && project() !== current.before) { selectionBox=null;sync();return; }
    // Руку отпустили — кольцо к ней больше не относится (таск 271): в
    // «Выделении» магнит живёт только в ведении, и оставленное кольцо обещало
    // бы притяжку там, где её уже нет. Кадр закажут ветки ниже — `paint` или
    // `sync` зовётся на каждом пути.
    markCorner(null);
    if (current.kind === "selectionBox") { finishSelectionBox(current); return; }
    if (current.kind === "slopeHandle") {
      slopeHover = null;
      if (event.type !== "pointercancel" && (current.moved || current.handle.kind === "insert")) applySlopeHandle(current);
      sync();
      return;
    }
    if (!current.moved) {
      // Ручка разбивки и ручка продолжения срабатывают и без движения: клик по
      // ним ставит вершину туда, где они нарисованы. Вершину, наоборот,
      // нажатием на месте не правят — её тащат.
      //
      // Ручка поворота отвечает на клик четвертью оборота — тем же, чем на него
      // отвечает ручка подписи метки (`canvasRotateLabel`), и тем же, что
      // кнопка «+90°» и клавиша `R` (таск 168, G250). Прежде она молчала,
      // потому что «клик свернул бы угол к ближайшим 15°», — но сворачивать
      // ничего и не надо: четверть оборота это названный шаг от нынешнего
      // угла, а не притяжка. Shift — против часовой, как у `R`.
      const adds = current.kind === "objectHandle" && (current.handle.kind === "insert" || current.handle.kind === "extend");
      if (adds) applyObjectHandle(current);
      else if (current.kind === "objectHandle" && current.handle.kind === "turn") {
        turnBy(event.shiftKey ? -WORKSHOP_TURN_STEP_DEG : WORKSHOP_TURN_STEP_DEG);
      } else paint();
      return;
    }
    try {
      if (current.kind === "objectHandle") {
        applyObjectHandle(current);
      } else if (current.kind === "outlineVertex" && current.toMm && project() === current.before) {
        const target = planMmToFraction(project(), schemeId, current.toMm);
        if (!target) { sync(); return; }
        const after = moveOutlinePoint(current.before, current.id, current.index, target).project;
        canvasCommit(current.before, after, strings.history.outlineVertexMove, { patch: { selectedOutlineId: current.id } });
      } else if (current.kind === "vertex" && current.toMm) {
        const result = workshopMoveVertex(project(), schemeId, current.fromMm, current.toMm);
        if (result.moved > 0) commit(result.project, strings.history.wallVertex);
      } else if (current.kind === "wall" && current.deltaMm) {
        const result = workshopMoveWall(project(), current.wallId, current.deltaMm);
        if (result.moved) commit(result.project, strings.history.wallMove);
      } else if (current.kind === "opening" && current.atMm !== null && current.atMm !== undefined) {
        const attempt = workshopTryOpening(project(), { atMm: current.atMm }, current.id);
        if (attempt.ok) commit(attempt.project, strings.history.openingMove);
        else notify(attempt.message, "error");
      } else if (current.kind === "group" && current.deltaMm) {
        if (current.error) throw current.error;
        if (current.preview && current.preview !== current.before) commit(current.preview, strings.workshop.groupMoveHistory);
      } else if (current.kind === "object" && current.deltaMm) {
        const object = findSchemeObject(project(), current.id);
        if (object) commit(movedObject(object, current.deltaMm), strings.history.objectMove);
      }
    } catch (error) {
      fail(error);
    }
    sync();
  }

  stage.addEventListener(
    "wheel",
    (event) => {
      // Колесо, трекпад и щипок разбирает `gestures.js` — то же правило, что на
      // плане и в окне загрузки плана: одно и то же колесо в трёх местах
      // приложения не должно делать разного.
      //
      // Прежде здесь `pan` молча отбрасывался, и двухпальцевый скролл трекпада
      // чертёж не листал: «На виде Схема можно двигать полоно 2 пальцами, а на
      // Чертеже нет» (G241). Теперь листает — тем же ходом и в ту же сторону.
      const rect = node.getBoundingClientRect();
      nav.wheel(event, { x: event.clientX - rect.left, y: event.clientY - rect.top });
    },
    { passive: false },
  );

  // ——— клавиатура ———
  //
  // Клавиши мастерской работают, пока на экране она (`active`): стрелки в
  // объёме ходят, на плане листают план, и один и тот же код не должен
  // доставаться трём поверхностям сразу. Ctrl+Z она ведёт сама — слушатель
  // стоит в фазе перехвата и до холста событие не доходит.
  function onKeyDown(event) {
    if (!active()) return;
    // Предикаты — общие на три поверхности (`uiTypingTarget`/`uiFieldTarget`,
    // находка 10 разбора механик): своих было три, и правило чертежа взято за
    // общее. Отметку слоя отмена не касается: в ней нечего отменять, а стоять
    // фокус в ней может с самого открытия окна — диалог отдаёт фокус первому
    // полю.
    const typing = uiTypingTarget(event.target);
    const inField = uiFieldTarget(event.target);
    const control = event.ctrlKey || event.metaKey;
    if (control && event.code === "KeyZ" && !typing) {
      if(drag?.kind!=="slopeHandle"){drag=null;selectionBox=null;press=null;markCorner(null);}
      event.preventDefault();
      event.stopPropagation();
      cancelSlopeDrag();
      if (event.shiftKey) canvasRedoStep();
      else canvasUndoStep();
      return;
    }
    if (control && event.code === "KeyY" && !typing) {
      if(drag?.kind!=="slopeHandle"){drag=null;selectionBox=null;press=null;markCorner(null);}
      event.preventDefault();
      event.stopPropagation();
      cancelSlopeDrag();
      canvasRedoStep();
      return;
    }
    if (control || inField) return;
    if(event.code==="Space"){event.preventDefault();event.stopPropagation();spacePan=true;syncCursor();return;}
    // Стрелки возят вид — как на холсте, той же кривой разгона (дефект D23).
    if (panKeyDown(event.code)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // «+» и «−» — масштаб, как на плане (дефект D68, таск 220). До этого
    // клавиатурного масштаба у чертежа не было вовсе: кнопки «−»/«+» в
    // «Интерфейсе» работали, а те же клавиши не делали ничего — при том что на
    // плане они работают и обещаны подсказкой. Набор клавиш и шаг взяты у
    // хода полей (`planNav.js`), своих здесь нет; приближается середина поля —
    // та же `zoomBy`, которую зовут кнопки, и тот же потолок `WORKSHOP_ZOOM_MAX`.
    if (nav.zoomKey(event)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key === "Escape") {
      if (drag) { event.preventDefault(); event.stopPropagation(); selectionBox=null; drag=null;press=null;markCorner(null);redraw(); return; }
      if (selectedItems.length > 1) { event.preventDefault(); event.stopPropagation(); select(null); return; }
      if (boxMode) { event.preventDefault(); event.stopPropagation(); boxMode=false; sync(); return; }
    }
    if (event.key === "Escape") {
      if (["room", CANVAS_MODE_ROOM_TRACE].includes(getState().mode) && !measuring()) {
        event.preventDefault();
        event.stopPropagation();
        if (draft && draft.points.length) { draft = gestureDraftStep(draft, "Escape").draft; markCorner(null); redraw(); }
        else setState({ mode: "select" });
        return;
      }
      // Линейка снимается первой (таск 237): она включена поверх занятий, и
      // своего черновика под ней не бывает — её клик до цепочки не доходит.
      if (measuring()) {
        event.preventDefault();
        event.stopPropagation();
        measureDropAll();
        setState({ measuring: false });
        return;
      }
      // Скаты (ADR 043): Esc снимает сперва участок, потом выбор, потом плашку.
      if (slopeMode) {
        event.preventDefault();
        event.stopPropagation();
        if (cancelSlopeDrag()) { sync(); return; }
        if (slopeMode.draft) slopeMode = { draft: null, chosen: null };
        else if (slopeMode.chosen) slopeMode = { draft: null, chosen: null };
        else slopeMode = null;
        sync();
        return;
      }
      // Лесенка целиком — в `workshopEscStep`, здесь только исполнение.
      // Слушатель висит в фазе перехвата: иначе окно закрылось бы раньше, чем
      // черновик успел отмениться.
      const step = workshopEscStep({
        anchorPick: Boolean(anchorPick),
        splitPick: Boolean(splitPick),
        draft,
        selected,
        mode: mode(),
      });
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      if (step === "split") {
        // Передумали делить: стена как была, выделение на ней.
        splitPick = null;
        sync();
      } else if (step === "anchor") {
        // Передумали ставить точку: прежняя остаётся как стояла, в историю не
        // идёт ничего. Занятие и выделение не трогались вовсе — возвращаться
        // некуда (таск 208).
        anchorPick = null;
        sync();
      } else if (step === "draft") {
        draft = gestureDraftStep(draft, "Escape").draft;
        markCorner(null);
        sync();
      } else if (step === "selection") {
        select(null);
      } else {
        // Добавление кончилось — занятие возвращается к правке (G260).
        setMode("select");
      }
      return;
    }
    const current = slopeMode?.draft || draft;
    if (current && !measuring() && (event.key === "Enter" || event.key === "Backspace")) {
      if (event.key === "Enter" && event.target?.closest?.("button, a, summary, [role=button]")) return;
      event.preventDefault();
      event.stopPropagation();
      const closed = Boolean(slopeMode?.draft) || getState().mode === "room" || (workshopObjectWay === "contour" && tool === "objects");
      const step = gestureDraftStep(current, event.key, {
        closed,
        resnap: (points, cursor) => slopeMode?.draft
          ? { point: cursor } : snapOf(cursor, event.altKey, points),
      });
      if (event.key === "Backspace") {
        if (slopeMode?.draft) slopeMode = { ...slopeMode, draft: step.draft };
        else draft = step.draft;
        markCorner(step.draft?.snap?.corner || null);
        sync();
      } else if (step.result === "short") {
        notify(closed ? strings.workshop.draftMoreClosed : strings.workshop.draftMore);
      } else if (slopeMode?.draft) finishSlopeDraft();
      else if (getState().mode === "room") finishRoomDraft();
      else if (workshopObjectWay === "contour" && tool === "objects") finishContour();
      else if (tool === "objects") finishBand();
      else finishChain();
      return;
    }
    // Четверть оборота с клавиатуры (таск 164): рука остаётся на мыши, а вещь
    // поворачивается — тем же шагом и той же дверью, что кнопки в колонке.
    const turnable = tool === "objects" || (selected && selected.kind === "object");
    // **Автоповтор системы здесь не шаг** (`event.repeat`, находка 10 разбора
    // механик): придержал клавишу — вещь крутилась вслепую, и в историю падал
    // десяток шагов «поворот вещи», сквозь которые человек шёл Ctrl+Z по
    // одному. То же у `Q` и `E` ниже: механизм один, и условие у него одно.
    if (event.repeat && (event.code === "KeyR" || event.code === "KeyQ" || event.code === "KeyE")) return;
    if (event.code === "KeyR" && !event.altKey && turnable) {
      event.preventDefault();
      event.stopPropagation();
      turnBy(event.shiftKey ? -WORKSHOP_TURN_STEP_DEG : WORKSHOP_TURN_STEP_DEG);
      return;
    }
    // `Q` и `E` — половина четверти (таск 168, G249). Заказчик просил их «при
    // размещении», но условие здесь то же, что у `R`: и при размещении, и у
    // выделенной вещи. Рука у человека одна — она на мыши, — и правило
    // «до клика поворачивает клавиша, после клика только колонка» пришлось бы
    // держать в голове, а держать его незачем: угол один и тот же, дверей к
    // нему четыре, и ни одна не знает, поставлена вещь или нет.
    if ((event.code === "KeyQ" || event.code === "KeyE") && !event.altKey && !event.shiftKey && turnable) {
      event.preventDefault();
      event.stopPropagation();
      turnBy(event.code === "KeyQ" ? -WORKSHOP_TURN_HALF_DEG : WORKSHOP_TURN_HALF_DEG);
      return;
    }
    // Те же `Q` и `E` у двери (таск 180, G268) — и это **не третий механизм**:
    // клавиши те же, условие то же («выделенное, а без выделения то, что
    // встанет»), дверь к состоянию одна. Другой только набор: у вещи угол с
    // шагом 45°, у двери четыре сочетания петель и стороны открывания.
    //
    // Спорить им не о чем: вещь поворачивают в занятии «объекты», дверь
    // листают в «проёмах», и выделено в один миг что-то одно. У окна, проёма и
    // арки полотна нет — там `Q` и `E` не перехватываются вовсе.
    if ((event.code === "KeyQ" || event.code === "KeyE") && !event.altKey && !event.shiftKey && doorTurnable()) {
      event.preventDefault();
      event.stopPropagation();
      stepDoor(event.code === "KeyQ" ? -1 : 1);
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selectedItems.length > 1) {
      event.preventDefault(); event.stopPropagation(); removeGroup(); return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selected) {
      event.preventDefault();
      event.stopPropagation();
      removeSelected();
    }
  }

  // ——— стрелки: сдвиг вида с разгоном ————————————————————————————————
  //
  // Шаг, задержка и разгон — общий ход полей (`planNav.js`).

  function panKeyDown(code) {
    return nav.panKeyDown(code);
  }

  // Клавишу отпустили — или её отпустили за нас: окно увели, открылся диалог.
  function panKeyUp(code) {
    nav.panKeyUp(code || null);
  }

  function panNow() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function onKeyUp(event) {
    if(event.code==="Space"){spacePan=false;syncCursor();}
    panKeyUp(event.code);
  }

  function onBlur() {
    spacePan=false;pan=null;press=null;drag=null;selectionBox=null;markCorner(null);redraw();
    panKeyUp(null);
  }

  function onResize() {
    if (closed) return;
    resize();
  }

  // ——— кадр ———

  function redraw() {
    if (frame || closed) return;
    frame = scheduleFrame(() => {
      frame = 0;
      paint();
    });
  }

  function resize() {
    // Окно спрятано (поверх лежит подтверждение) — измерять нечего, и мерить
    // нельзя: нулевая ширина увела бы масштаб в сторону. Та же оговорка, что в
    // `layout()` окна загрузки плана.
    if (!(stage.clientWidth > 0) || !(stage.clientHeight > 0)) return;
    const ratio = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const box = viewport();
    node.style.width = box.width + "px";
    node.style.height = box.height + "px";
    node.width = Math.round(box.width * ratio);
    node.height = Math.round(box.height * ratio);
    if (!fitted) {
      fitted = true;
      // Первый вход в чертёж собирает поверхность **здесь**, уже после смены
      // режима, — значит общее место (G276, D59) надо забрать и на этом пути:
      // в подписке его забирать некому, поверхности в тот миг ещё не было.
      // Место старше вписывания: вписать лист после перехода значило бы сменить
      // масштаб, за который заказчик и держится («пиксель в пиксель»).
      //
      // Нет места — через ту же дверь, что кнопка «Вписать»: у занятия
      // «Масштаб» габарит свой, и первый кадр обязан вписать картинку, а не
      // миллиметры.
      if (pullPlace()) sync();
      else fit();
      return;
    }
    sync();
  }

  /**
   * Встать туда, где стояло поле, с которого пришли, и **тем же масштабом**
   * (G276, таск 178; дефект D59, таск 193).
   *
   * Масштаб переносится с таска 193: заказчик сказал «должно совпадать пиксель
   * в пиксель», а у плана и у чертежа мера одна — экранных точек на миллиметр.
   * Выше потолка мастерской (`WORKSHOP_ZOOM_MAX`) приближение не идёт: там
   * миллиметр и так в полтора сантиметра экрана, и это единственный случай,
   * когда «пиксель в пиксель» не держится — зато поле не уезжает в ничто.
   *
   * Читается место только когда оно **чужое**: отметка записи растёт на каждую
   * правку, и своя собственная значит «я здесь и стою». Применённое тут же
   * объявляется своим — объём и память вида спросят его раньше, чем
   * мастерская нарисует первый кадр.
   *
   * `false` — места нет (не было ни одного перехода на этой схеме) или оно уже
   * наше: вписывать кадр в таком случае решает зовущий.
   */
  function pullPlace() {
    const place = screenPlaceOf(schemeId);
    if (!place || place.stamp === placeStamp) return false;
    const box = viewport();
    const zoom = place.pxPerMm > 0 ? workshopClampZoom(place.pxPerMm, zoomCeiling()) : view.zoom;
    view = { zoom, offsetX: box.width / 2 - place.x * zoom, offsetY: box.height / 2 - place.y * zoom };
    placeStamp = screenPlaceSet("drawing", schemeId, { x: place.x, y: place.y }, { pxPerMm: zoom });
    return true;
  }

  function paint() {
    if (!ctx) return;
    const ratio = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const box = viewport();
    // Где стоит середина поля — в миллиметрах чертежа — и сколько в ней
    // экранных точек на миллиметр (G276, таск 178; D59, таск 193). Это
    // говорится на каждый кадр, а не при уходе из режима: вид мастерской
    // никуда наружу не отдаётся, и спросить её потом будет некому.
    //
    // **И только на своём режиме.** Кадр рисуется и в чужом (поверхность
    // гаснет `visibility`, а подписка зовёт `sync` на всякую правку объекта), и
    // запись из спрятанного поля перебила бы место того, кто на виду.
    if (screenMode() === "drawing") {
      placeStamp = screenPlaceSet(
        "drawing",
        schemeId,
        screenToPlan({ x: box.width / 2, y: box.height / 2 }, WORKSHOP_UNIT, view),
        { pxPerMm: view.zoom },
      );
    }
    // Бумага заливается по настоящим точкам холста, а не по его размеру в
    // стилевых пикселях: при дробном `devicePixelRatio` округление оставляло
    // по краю незакрашенную полосу в один пиксель — прозрачную, а не белую.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = WORKSHOP_PAPER;
    ctx.fillRect(0, 0, node.width, node.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const spot = placement();
    if (layerOn("planShown") && spot.kind === "ready") paintPlan(spot, box);
    // Сетку рисует общий слой (`render.drawDrawingGrid`): тем же рисунком и
    // тем же шагом она ложится на план (таск 193, G293). Шаг ноль — «Без
    // сетки», и слой молчит. На экране оставляем между линиями хотя бы 16 px,
    // как на «Схеме»; шаг привязки и сетка в выгрузке остаются прежними.
    drawDrawingGrid(ctx, drawingUnitBridge(view), box, gridMm(), 16);
    // Калька — **под** своим чертежом и над подложкой: её кладут, чтобы по ней
    // подогнать своё, и спорить со своим она не должна.
    paintOverlay();
    if (spot.kind === "ready") paintOrigin();
    // Объекты под стенами: колонна в стене и короб у стены принадлежат полу, а
    // стена — главное на чертеже, и прятать её под габаритом нельзя.
    paintDrawing();
    paintSelectionOverlay();
    paintRooms();
    paintSlopes();
    paintAnchor();
    paintSplit();
    paintObjectHandles();
    paintSlopeHandles();
    paintDraft();
    paintWallEditDimensions();
    paintGuides(box);
    // Кольцо пойманного угла — поверх чертежа и шкалы, как и мерка: это ответ
    // руке, а не часть чертежа (таск 266).
    paintCorner();
    // Отрезок линейки — поверх и шкалы: это мерка, а не часть чертежа, и в
    // лист ГОСТ с выгрузками она не уходит (их рисует `drawDrawing`).
    if (measuring()) paintMeasure();
  }

  /**
   * Шкала и направляющие — **и в чертеже** (таск 193, G293). Слова
   * заказчика: «И линейку в чертеже и т.д. Короче меню Интерфейс не должно
   * отличаться от режима чертеж\схема».
   *
   * Отметка одна на оба поля, та же, что у плана. Шкала в чертеже мерит
   * миллиметры, и лист у неё без краёв: деления идут и в минус — у чертежа нет
   * «начала картинки», от которого их считать.
   *
   * Направляющие ставят **на плане**: их место задано долей подложки (ADR 002),
   * и в чертеже они видны ровно там, где есть мост в миллиметры. Тянуть новую с
   * шкалы чертежа нельзя — доле там взяться не от чего, если плана под
   * чертежом нет вовсе.
   */
  function paintGuides(box) {
    if (!layerOn("guidesShown")) return;
    const bridge = drawingUnitBridge(view);
    drawDrawingGuides(ctx, bridge, project(), schemeId, schemeGuides(project(), schemeId), box);
    // Шкала последней: она поверх всего, как на плане.
    drawGuideStrip(ctx, WORKSHOP_UNIT, view, box, { bounded: false });
  }

  function paintPlan(spot, box) {
    const bitmap = image();
    if (!bitmap) return;
    const zero = screenOf({ x: 0, y: 0 });
    const k = view.zoom * spot.mmPerPx;
    ctx.save();
    // Окно обрезает картинку само: при сильном увеличении она в сотни раз
    // больше поля, и `drawImage` без границ отъедал бы кадр целиком.
    ctx.beginPath();
    ctx.rect(0, 0, box.width, box.height);
    ctx.clip();
    ctx.translate(zero.x, zero.y);
    ctx.rotate((-spot.turn * Math.PI) / 180);
    ctx.scale(k, k);
    try {
      ctx.drawImage(bitmap, -spot.at.x * spot.width, -spot.at.y * spot.height, spot.width, spot.height);
    } catch (error) {
      // Картинку могли закрыть (схему переключили) — кадр не повод падать.
    }
    ctx.restore();
  }

  function paintSelectionOverlay() {
    ctx.save();ctx.strokeStyle=WORKSHOP_ACCENT;ctx.lineWidth=2;
    if(selectedItems.length>1)for(const item of selectedItems)for(const polygon of drawingSelectionPolygons(drag?.preview||project(),item)){
      const points=polygon.map(screenOf);if(!points.length)continue;
      ctx.beginPath();points.forEach((point,index)=>index?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));ctx.closePath();ctx.stroke();
    }
    if(selectionBox){const rect=markSelectionBox(selectionBox);if(rect){ctx.globalAlpha=.12;ctx.fillStyle=WORKSHOP_ACCENT;ctx.fillRect(rect.x,rect.y,rect.width,rect.height);ctx.globalAlpha=1;ctx.setLineDash([5,4]);ctx.strokeRect(rect.x,rect.y,rect.width,rect.height);}}
    ctx.restore();
  }

  // Нуль чертежа виден всегда, когда он существует: после замены подложки
  // привязку ставят заново, и показать, куда именно она встала, — половина
  // ответа на вопрос «почему чертёж не там».
  function paintOrigin() {
    const at = screenOf({ x: 0, y: 0 });
    ctx.strokeStyle = WORKSHOP_ORIGIN;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(at.x - 9, at.y);
    ctx.lineTo(at.x + 9, at.y);
    ctx.moveTo(at.x, at.y - 9);
    ctx.lineTo(at.x, at.y + 9);
    ctx.stroke();
  }

  /**
   * Точка привязки схемы (таск 205, G309) — знак геодезиста: кольцо с крестом
   * через него.
   *
   * **Зачем знак вообще.** Привязка двигает в объёме целый этаж, и задаётся она
   * двумя числами в окне свойств схемы. Числа не показывают, куда точка встала,
   * — а встала она, например, не в ту лестницу из двух. Поэтому её видно там,
   * где живут миллиметры: на чертеже, поверх начерченного.
   *
   * Поверх, а не под, в отличие от нуля: нуль прячется под стеной нарочно (он
   * часть системы координат), а привязку ищут глазами — и ищут обычно как раз
   * под лестницей, то есть поверх вещи.
   *
   * На бумагу знак не уходит: он рисуется здесь, а не в `render.drawDrawing`, —
   * выгрузки, лист ГОСТ и миникарта зовут общий слой и о привязке не знают.
   * Отметки показа ему не нужны: он есть ровно тогда, когда есть сама точка.
   */
  function paintAnchor() {
    const anchor = schemeAnchorOf(project(), schemeId);
    if (anchor) anchorMark(screenOf(anchor), false);
    // Призрак ставящейся точки (таск 208): где он — там она и встанет. Рисуется
    // **после** стоящей, чтобы при переносе было видно обе — откуда и куда.
    if (anchorPick && anchorPick.pointMm) anchorMark(screenOf(anchorPick.pointMm), true);
  }

  // Сам знак: кольцо с крестом. Один рисовальщик на стоящую точку и на призрак
  // — отличается призрак ровно тем же, чем все призраки чертежа (T168):
  // пунктиром и полусилой цвета, а не своей фигурой. Увидев другой знак,
  // человек не узнал бы в нём ту же точку.
  function anchorMark(at, ghostly) {
    ctx.save();
    ctx.strokeStyle = WORKSHOP_ANCHOR;
    ctx.lineWidth = 1.5;
    if (ghostly) {
      ctx.globalAlpha = DRAWING_GHOST_ALPHA;
      ctx.setLineDash(DRAWING_GHOST_DASH);
    }
    ctx.beginPath();
    ctx.arc(at.x, at.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(at.x - 12, at.y);
    ctx.lineTo(at.x + 12, at.y);
    ctx.moveTo(at.x, at.y - 12);
    ctx.lineTo(at.x, at.y + 12);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Ждать щелчка по точке привязки (таск 208, G314). Слова заказчика: «надо
   * указать точку на чертеже, а не только числами».
   *
   * Зовётся снаружи — из окна свойств схемы, где стоят две другие двери к тому
   * же значению («По лестнице» и два поля миллиметров). Двери нарочно собраны
   * в одном месте: узнать про третью, стоя в чужом углу интерфейса, человек бы
   * не смог, а окно свойств он и так открывает, когда думает о привязке.
   *
   * Начатый черновик при этом не теряется молча — его судьбу решает та же
   * `workshopDraftFate`, что при смене занятия (таск 172).
   */
  function startAnchorPick() {
    settleDraft();
    anchorPick = { pointMm: null };
    sync();
  }

  /**
   * Щелчок поставил точку. Шаг истории **один** и назван привязкой — тот же
   * ярлык, которым её пишет окно свойств: человек читает его в подсказке
   * отмены, и две двери к одному значению обязаны говорить одно слово.
   *
   * Ожидание снимается до записи: второй щелчок по той же точке не ставит её
   * дважды, а `changed: false` модели не кладёт в историю пустого шага.
   */
  function placeAnchor(event) {
    const at = anchorPick.pointMm || snapOf(mmOf(event), event.altKey).point;
    anchorPick = null;
    let result;
    try {
      result = setSchemeAnchor(project(), schemeId, at);
    } catch (error) {
      fail(error);
      sync();
      return;
    }
    if (result.changed) commit(result.project, strings.history.schemeAnchor);
    notify(text("workshop.anchorSet", { x: at.x, y: at.y }), "success");
    sync();
  }

  /**
   * Наложенный чужой чертёж (таск 208, G315). Слова заказчика: «нужно
   * наложение чертежей, что бы подогнать один к другому. Также через меню
   * интерфейса и только стены и другим цветом».
   *
   * **Только стены** — без проёмов, вещей, букв углов и длин: это калька для
   * подгонки, а не второй чертёж. Поэтому рисуется здесь своей короткой
   * петлёй, а не через `render.drawDrawing`: тому пришлось бы объяснять, чего
   * не рисовать, и список этот расходился бы с каждым новым слоем.
   *
   * **Где стоит.** Привязка есть у **обеих** схем — чужой чертёж встаёт по
   * ней, и сошлось или нет видно глазом; считает это та же
   * `schemeAnchorOriginMm`, которой стопка этажей складывает этажи (таск 205,
   * G309), второго счёта совмещения в сборке нет. Нет хотя бы у одной — обе
   * стоят началом координат, и это ровно тот случай, ради которого подгонку и
   * затевают.
   *
   * **«Обеих», а не «каждой по себе», — и это правка живого прогона.** Сперва
   * здесь стояло то же правило, что у стопки этажей: у кого привязка есть, тот
   * встаёт по ней, у кого нет — по своему нулю. У стопки оно верное (дом
   * показывают как есть, а про недоделанную привязку говорит `validate`), а
   * здесь — вредное: привязал первый этаж, открыл второй ставить его точку, а
   * калька уехала с экрана на разницу привязки. Инструмент подгонки обязан
   * дождаться, пока подгонка кончится.
   *
   * **Мышью не трогается.** Под рукой чертёж ищет только `workshopPick`, а он
   * спрашивает `wallsOnScheme(project, schemeId)` — свою схему и ничью больше.
   * Наложенное сюда не попадает ни стеной, ни вершиной, ни местом для проёма:
   * оно под рукой, а не в руках.
   *
   * **В выгрузки не уходит** — по той же причине, что знак привязки: рисуется
   * в мастерской, а PNG, лист ГОСТ, развёртка и объём зовут общий слой.
   */
  function paintOverlay() {
    const otherId = getState().overlaySchemeId;
    if (!otherId || otherId === schemeId) return;
    const base = project();
    if (!findScheme(base, otherId)) return;
    const walls = wallsOnScheme(base, otherId);
    if (walls.length === 0) return;
    const paired = Boolean(schemeAnchorOf(base, schemeId)) && Boolean(schemeAnchorOf(base, otherId));
    const here = schemeAnchorOriginMm(base, schemeId);
    const there = schemeAnchorOriginMm(base, otherId);
    const shift = paired ? { x: there.x - here.x, y: there.y - here.y } : { x: 0, y: 0 };
    ctx.save();
    ctx.globalAlpha = WORKSHOP_OVERLAY_ALPHA;
    ctx.strokeStyle = WORKSHOP_OVERLAY;
    ctx.lineCap = "butt";
    for (const sourceWall of walls) {
      const wall = wallBodyGeometry(sourceWall);
      const from = screenOf({ x: wall.aMm.x + shift.x, y: wall.aMm.y + shift.y });
      const to = screenOf({ x: wall.bMm.x + shift.x, y: wall.bMm.y + shift.y });
      ctx.lineWidth = Math.max(1, Number(wall.thicknessMm) * view.zoom);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ——— чертёж рисует общий слой ———
  //
  // Стены, проёмы и объекты рисует `render.drawDrawing` — **тот же код**, что
  // на основном холсте (таск 127). Окно отдаёт ему свой мост (у мастерской
  // пиксель равен миллиметру), то, что сейчас под рукой, и рисовальщик ручек;
  // всё остальное общее. Второй отрисовки быть не должно: разойдись они, дверь
  // в окне открывалась бы не в ту сторону, что на холсте, и увидели бы это на
  // бумаге.
  function bridge() {
    return drawingUnitBridge(view);
  }

  // Что под рукой прямо сейчас: пока тащат, кадр рисуется из предпросмотра, а
  // в объект уходит только то место, где руку отпустили.
  function wallEnds(wall) {
    if (drag && drag.kind === "group" && drag.preview) return findWall(drag.preview,wall.id) || wall;
    if (drag && drag.moved && drag.kind === "vertex" && drag.toMm) {
      const a = wall.aMm.x === drag.fromMm.x && wall.aMm.y === drag.fromMm.y ? drag.toMm : wall.aMm;
      const b = wall.bMm.x === drag.fromMm.x && wall.bMm.y === drag.fromMm.y ? drag.toMm : wall.bMm;
      return { ...wall, aMm: a, bMm: b };
    }
    if (drag && drag.moved && drag.kind === "wall" && drag.deltaMm && drag.wallId === wall.id) {
      return {
        ...wall,
        aMm: { x: wall.aMm.x + drag.deltaMm.x, y: wall.aMm.y + drag.deltaMm.y },
        bMm: { x: wall.bMm.x + drag.deltaMm.x, y: wall.bMm.y + drag.deltaMm.y },
      };
    }
    return wall;
  }

  function movedOpening(opening) {
    if (drag && drag.kind === "group" && drag.preview) return findOpening(drag.preview,opening.id) || opening;
    if (drag && drag.moved && drag.kind === "opening" && drag.id === opening.id && drag.atMm !== null) return { ...opening, atMm: drag.atMm };
    return opening;
  }

  function shiftObject(object) {
    // Правка за ручку: кадр рисуется тем самым патчем, который уйдёт в объект
    // по отпусканию — одна дверь на предпросмотр и на запись.
    if (drag && drag.moved && drag.kind === "objectHandle" && drag.id === object.id) {
      const patch = workshopObjectPatch(object, drag.handle, drag.toMm, { free: drag.free });
      return patch ? { ...object, ...patch } : object;
    }
    if (drag && drag.kind === "group" && drag.preview) {
      const preview=findSchemeObject(drag.preview,object.id);
      return preview?effectiveSchemeObject(drag.preview,preview):object;
    }
    if (!(drag && drag.moved && drag.kind === "object" && drag.id === object.id && drag.deltaMm)) return object;
    const deltaMm = drag.deltaMm;
    if (object.shape === "polyline") return { ...object, pointsMm: (object.pointsMm || []).map((point) => ({ x: point.x + deltaMm.x, y: point.y + deltaMm.y })) };
    return { ...object, atMm: { x: object.atMm.x + deltaMm.x, y: object.atMm.y + deltaMm.y } };
  }

  function paintRooms() {
    if (getState().drawingRoomsShown === false) return;
    const scheme = findScheme(project(), schemeId);
    if (!scheme || !planFractionToMm(project(), schemeId, { x: 0, y: 0 })) return;
    drawOutlines(ctx, {
      project: project(), scheme,
      view: { zoom: view.zoom * (1000 / planPixelsPerMeter(project(), schemeId)) },
      selectedOutlineId: getState().selectedOutlineId,
      pointToScreen: (point) => screenOf(planFractionToMm(project(), schemeId, point)),
    });
    const state = getState();
    const outline = state.selectedOutlineId && state.editPathId === state.selectedOutlineId
      ? findOutline(project(), state.selectedOutlineId) : null;
    if (!outline || outline.schemeId !== schemeId || tool !== "edit") return;
    const points = outline.points.map((point) => planFractionToMm(project(), schemeId, point));
    if (points.some((point) => !point)) return;
    if (drag && drag.kind === "outlineVertex" && drag.id === outline.id && drag.moved) {
      points[drag.index] = drag.toMm;
      ctx.save();
      ctx.strokeStyle = WORKSHOP_ACCENT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      points.forEach((point, index) => {
        const at = screenOf(point);
        if (index === 0) ctx.moveTo(at.x, at.y); else ctx.lineTo(at.x, at.y);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    drawPathHandles(ctx, pathVertexHandles(WORKSHOP_UNIT, points, view), WORKSHOP_ACCENT, null);
  }

  function paintDrawing() {
    drawDrawing(ctx, {
      project: project(),
      schemeId,
      bridge: bridge(),
      active: selected,
      walls: layerOn("drawingShown"),
      objects: getState().objectsShown !== false,
      hiddenObjectIds: getState().hiddenObjectIds,
      wallAt: wallEnds,
      openingAt: movedOpening,
      objectAt: shiftObject,
      handle,
    });
  }

  // Ручка правки. Принимает холст первым доводом, потому что её зовёт и общий
  // слой чертежа: у него своего рисовальщика ручек нет и быть не должно —
  // ручки есть только там, где правят.
  function handle(target, at) {
    target.beginPath();
    target.arc(at.x, at.y, 4.5, 0, Math.PI * 2);
    target.fillStyle = WORKSHOP_HANDLE;
    target.fill();
    target.lineWidth = 1.5;
    target.strokeStyle = WORKSHOP_ACCENT;
    target.stroke();
  }

  function paintWallEditDimensions() {
    if (!drag || !drag.moved || !layerOn("drawingShown")) return;
    for (const wall of walls()) {
      const preview = wallEnds(wall);
      if (preview === wall || (preview.aMm === wall.aMm && preview.bMm === wall.bMm)) continue;
      const movingA = drag.kind === "vertex" && wall.aMm.x === drag.fromMm.x && wall.aMm.y === drag.fromMm.y;
      drawWorkshopDimension(ctx, screenOf, movingA ? preview.bMm : preview.aMm, movingA ? preview.aMm : preview.bMm,
        Boolean(drag.snap && drag.wallId === wall.id && drag.snap.snapped));
    }
  }

  function paintDraft() {
    // Призрак проёма: что сядет по клику. Красный — не сядет, и причина уже
    // стоит строкой под полем.
    if (tool === "openings" && ghost) {
      drawDrawingOpening(ctx, bridge(), ghost.wall, ghost.opening, { ghost: true, bad: !ghost.ok });
      return;
    }
    // Призрак вещи: габарит, перёд и числа — до клика (таск 164). Считается на
    // кадре из полей колонки: поправили угол, не двигая руки, — призрак
    // повернулся вместе с полем.
    //
    // `objectDrawn()` спрашивается здесь, а не только при смене способа: у
    // росчерка свой призрак — сама линия под рукой (таск 167), и эта ветка
    // обрывает кадр возвратом. Одного условия в `setObjectWay` мало — порядок
    // веток важнее порядка вызовов.
    if (tool === "objects" && !objectDrawn() && objectGhost) {
      const ghostObject = objectGhostAt(objectGhost.pointMm);
      if (ghostObject) paintObjectGhost(ghostObject);
      return;
    }
    const room = getState().mode === "room";
    const band = !room && objectDrawn() && workshopObjectWay === "polyline";
    const contour = !room && objectDrawn() && workshopObjectWay === "contour";
    if ((tool !== "walls" && !band && !contour && !room) || !draft) return;
    const points = [...draft.points, draft.cursor];
    const accent = band || contour ? DRAWING_OBJECT : WORKSHOP_ACCENT;
    // Направляющие по прежним вершинам — **под** черновиком, как на плане:
    // подсказка не должна перечёркивать линию. Считает их та же притяжка, что
    // сажает вершину (`workshopSnapMm` → `render.draftSnap`), и до таска 172
    // она считала их впустую: `draft.snap` не читал никто.
    if (draft.snap) drawDraftGuides(ctx, WORKSHOP_UNIT, draft.snap.guides, view, accent);
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    // Контур обводят по месту, и толщины у него нет: он не стена и не полоса, а
    // габарит, который из него выйдет. Поэтому линия тонкая, а габарит показан
    // призраком — см. ниже.
    ctx.lineWidth = contour || room ? 1.5 : Math.max(1, (band ? bandWidthMm() : workshopThicknessMm) * view.zoom);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = contour || room ? 1 : 0.5;
    ctx.beginPath();
    if (tool === "walls") {
      for (let index = 1; index < points.length; index += 1) {
        const offset = workshopWallAnchor === "left" ? workshopThicknessMm / 2 : workshopWallAnchor === "right" ? -workshopThicknessMm / 2 : 0;
        const body = wallBodyGeometry({ aMm: points[index - 1], bMm: points[index], thicknessOffsetMm: offset });
        const from = screenOf(body.aMm), to = screenOf(body.bMm);
        ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y);
      }
    } else points.forEach((point, index) => {
      const at = screenOf(point);
      if (index === 0) ctx.moveTo(at.x, at.y);
      else ctx.lineTo(at.x, at.y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (!contour && !room) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = DRAWING_EDGE;
      ctx.beginPath();
      points.forEach((point, index) => {
        const at = screenOf(point);
        if (index === 0) ctx.moveTo(at.x, at.y);
        else ctx.lineTo(at.x, at.y);
      });
      ctx.stroke();
    }
    if (contour) paintContourGhost();
    for (const point of draft.points) handle(ctx, screenOf(point));
    // Длина набираемого отрезка — **над ним самим** (G195). Слова заказчика: «в
    // процессе рисования над текущей линией указывай ей длину при рисовании».
    // Одна подпись на все три росчерка: стену, полосу и контур рисуют одной
    // рукой, и мерить её надо одинаково.
    const last = draft.points[draft.points.length - 1];
    paintLength(last, draft.cursor);
    // Градус тянущегося отрезка — у курсора и тем же знаком, что на плане:
    // «ровно 90°» и цвет, когда сработал магнит, серое число, когда нет. Порог
    // «отрезок ещё не направление» холстовый (`DRAFT_ANGLE_MIN_PX`): у короткой
    // резинки градус случайный и прыгал бы под рукой.
    const from = screenOf(last);
    const at = screenOf(draft.cursor);
    if (draft.snap && Math.hypot(at.x - from.x, at.y - from.y) >= DRAFT_ANGLE_MIN_PX) {
      drawDraftAngle(ctx, at, draft.snap.angle, Boolean(draft.snap.snapped), accent);
    }
  }

  /**
   * Что выйдет из контура, пока его обводят: габарит прямоугольника и его
   * размеры. Считает его **та же** `workshopRectFromContour`, которая запишет
   * объект по замыканию, — приведение контура к прямоугольнику поэтому не
   * обещание, а показанное.
   *
   * Замыкающая сторона нарисована пунктиром от курсора к первой вершине: по
   * ней видно, что контур **надо** замкнуть и где это сделать.
   */
  function paintContourGhost() {
    const first = screenOf(draft.points[0]);
    const cursor = screenOf(draft.cursor);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = DRAWING_OBJECT;
    ctx.beginPath();
    ctx.moveTo(cursor.x, cursor.y);
    ctx.lineTo(first.x, first.y);
    ctx.stroke();
    const rect = workshopRectFromContour([...draft.points, draft.cursor]);
    if (rect) {
      const corners = schemeObjectCorners({ shape: "rect", ...rect }).map(screenOf);
      ctx.strokeStyle = WORKSHOP_ACCENT;
      ctx.beginPath();
      corners.forEach((point, index) => (index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
      const middle = screenOf(rect.atMm);
      ctx.font = drawFont(12, 600);
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      const line = text("workshop.contourSize", { width: rect.widthMm, depth: rect.depthMm });
      ctx.lineWidth = 3;
      ctx.strokeStyle = WORKSHOP_PAPER;
      ctx.strokeText(line, middle.x, middle.y);
      ctx.fillStyle = DRAWING_EDGE;
      ctx.fillText(line, middle.x, middle.y);
      ctx.textAlign = "start";
    }
    ctx.restore();
  }

  // Длина отрезка над ним самим: место считает `workshopLengthAt`, здесь только
  // рисуется. Нулевой отрезок подписи не получает — её некуда повернуть.
  function paintLength(fromMm, toMm) {
    drawWorkshopLength(ctx, screenOf, fromMm, toMm);
  }

  /**
   * Призрак вещи под рукой (таск 164, переписан в таске 168): **та самая
   * вещь**, которая встанет по клику, нарисованная тем же кодом
   * (`render.drawDrawingObject` с приметой `ghost`) — заливка и контур. Своё у
   * призрака только три вещи: пунктир, полсилы цвета и строка «ширина ×
   * глубина · угол» **под** габаритом.
   *
   * Почему переписан. Заказчик призрака не видел: «просто тыкаешь и куда-то
   * рядом встало». Прежний рисовал голый пунктирный прямоугольник без заливки,
   * а числа клал поперёк его середины — у радиатора 1200 × 100 это коробка
   * 90 × 7 точек под строкой 75 × 12. Строка закрывала собой вещь, которую
   * описывала, а вставшая по клику вещь выглядела иначе: лиловая заливка и
   * сплошной контур. Показанное и полученное не совпадали ни местом строки,
   * ни видом.
   *
   * **Имени у призрака нет** (таск 258, G399): подписи вещей убраны с чертежа
   * совсем, и назови призрак себя — он снова обещал бы не то, что встанет. Что
   * именно ставится, видно в колонке: плашка «Что добавить» держит картинку
   * вещи, её имя и размеры.
   *
   * Числа стоят **под** габаритом по той же причине, по которой строка вообще
   * вынесена наружу: у тонкой вещи на габарите нет места ни для одной строки.
   *
   * Зачем клюв: на плане повёрнутый на 180° унитаз выглядит точно так же, как
   * неповёрнутый, — четыре угла те же. Число угла об этом говорит, а клюв
   * показывает, и смотреть на него не надо: он там же, где рука.
   */
  function paintObjectGhost(object) {
    const corners = schemeObjectCorners(object).map(screenOf);
    if (corners.length < 4) return;
    drawDrawingObject(ctx, bridge(), object, { ghost: true });
    ctx.save();
    paintObjectFront(object, corners);
    const line = text("workshop.ghostSize", {
      width: object.widthMm,
      depth: object.depthMm,
      turn: object.turnDeg,
    });
    const middle = corners.reduce((sum, point) => sum + point.x, 0) / corners.length;
    const bottom = Math.max(...corners.map((point) => point.y)) + WORKSHOP_GHOST_LINE_GAP_PX;
    ctx.font = drawFont(12, 600);
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    ctx.lineWidth = 3;
    ctx.strokeStyle = WORKSHOP_PAPER;
    ctx.strokeText(line, middle, bottom);
    ctx.fillStyle = DRAWING_EDGE;
    ctx.fillText(line, middle, bottom);
    ctx.textAlign = "start";
    ctx.restore();
  }

  // Клюв переда: уголок на середине той стороны, которой вещь смотрит.
  // Направление — `workshopFrontAxis`, то же самое, из которого объём берёт
  // фасад: второго описания переда в сборке нет.
  function paintObjectFront(object, corners) {
    const front = { x: (corners[2].x + corners[3].x) / 2, y: (corners[2].y + corners[3].y) / 2 };
    const axis = workshopFrontAxis(object.turnDeg);
    const side = { x: -axis.y, y: axis.x };
    const tip = { x: front.x + axis.x * 9, y: front.y + axis.y * 9 };
    ctx.beginPath();
    ctx.moveTo(front.x + side.x * 7, front.y + side.y * 7);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(front.x - side.x * 7, front.y - side.y * 7);
    ctx.closePath();
    ctx.fillStyle = DRAWING_OBJECT;
    ctx.fill();
  }

  // Ручки пути выделенной полосы: середины отрезков и концы. Вершины рисует
  // общий слой чертежа своим кружком — тем же, каким в этом окне показаны
  // вершины стен и ручки двери. У прямоугольника ручка одна — поворот
  // (таск 164): углы его габарита рисует тот же общий слой.
  function paintSlopeHandles() {
    const chosen = slopeChosen();
    if (!chosen || !layerOn("drawingShown")) return;
    drawPathHandles(ctx, slopeHandles(slopeShown(chosen)), WORKSHOP_ANCHOR, slopeHover);
  }

  function paintObjectHandles() {
    if (tool !== "edit" || slopeMode) return;
    const object = selectedObject();
    if (!object) return;
    const shown = shiftObject(object);
    if (object.shape !== "polyline") {
      paintTurnHandle(workshopTurnHandle(shown, view));
      return;
    }
    const extra = workshopObjectHandles(shown, view).filter((item) => item.kind !== "vertex");
    drawPathHandles(ctx, extra, WORKSHOP_ACCENT, hoverHandle);
  }

  /**
   * Ручка поворота: поводок от переда вещи и **ручка поворота подписи** на его
   * конце — `render.drawLabelTurn`, та самая и тем же кодом (таск 168, G250).
   *
   * Своего рисунка здесь больше нет. Он был — кольцо с дугой внутри, — и от
   * ручки подписи отличался и мерой, и видом; заказчик попросил «как у подписи
   * метки», и двух кнопок одного смысла в сборке не осталось. Под рукой ручка
   * перестаёт быть полупрозрачной — это всё, что к общему рисунку добавлено.
   *
   * Поводок остаётся: ручка подписи сидит на подписи и в хозяине не
   * сомневается, а эта стоит в 26 точках перед вещью, и без поводка кружок в
   * стороне читался бы ничьим. Заодно он показывает, куда вещь смотрит.
   */
  function paintTurnHandle(turn) {
    if (!turn) return;
    const under = hoverHandle && hoverHandle.kind === "turn";
    ctx.save();
    ctx.globalAlpha = under ? 1 : 0.75;
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = WORKSHOP_ACCENT;
    ctx.moveTo(turn.from.x, turn.from.y);
    ctx.lineTo(turn.x, turn.y);
    ctx.stroke();
    ctx.setLineDash([]);
    drawLabelTurn(ctx, turn, WORKSHOP_ACCENT);
    ctx.restore();
  }

  // Ширина полосы нового объекта: из умолчаний вида, пока его не поправили.
  function bandWidthMm() {
    return Number(objectSizes(null).depthMm) || 600;
  }

  // ——— панель: значения и доступность ———

  function sync() {
    const current = project();
    if(selectedItems.length && !(selectedItems.length===1&&selectedItems[0].kind==="outline")){
      const visible=new Set(drawingSelectionSubjects(current,schemeId,selectionOptions()).map(drawingSelectionKey));
      selectedItems=selectedItems.filter((item)=>visible.has(drawingSelectionKey(item)));
      selected=selectedItems.length===1?selectedItems[0]:null;
    }
    if(drag?.before&&drag.before!==current){drag=null;selectionBox=null;}
    if (drag && drag.kind === "slopeHandle" && (!active() || current !== drag.baseProject || !slopeMode)) cancelSlopeDrag();
    // Стену, которую ждали разделить, убрали отменой или удалением.
    if (splitPick && !findWall(current, splitPick.wallId)) splitPick = null;
    const spot = placement();
    const wall = selectedWall();
    const now = mode();
    // Левая колонка: чем занят и что поставит следующий клик.
    selectButton.className = "ui-btn" + (now === "select" ? " ui-btn--accent" : "");
    addButton.className = "ui-btn" + (now === "add" ? " ui-btn--accent" : "");
    boxButton.className="ui-btn"+(boxMode?" ui-btn--accent":"");
    boxButton.setAttribute("aria-pressed",String(boxMode));
    groupPanel.hidden = selectedItems.length < 2;
    groupProperties.hidden = selectedItems.length < 2;
    if (selectedItems.length >= 2) {
      const counts = { wall: 0, opening: 0, object: 0 };
      for (const item of selectedItems) if (counts[item.kind] !== undefined) counts[item.kind] += 1;
      groupStatus.textContent = text("workshop.groupCount", { walls: counts.wall, openings: counts.opening, objects: counts.object });
    }
    syncAddPlate();
    // Строка под кнопками — словами: по плашке не видно, ставится вещь кликом
    // или тянется цепочкой. То же правило, что у меток (`tools.kindPointHint`).
    syncModeNote();
    syncDetails(current, wall);
    syncHeightButton(current);
    syncSlopes();
    syncElevation(current, wall);
    syncList(current);
    hintPlate.update(workshopHint(tool, workshopObjectWay, measuring()));
    // Сводка — строками, как в объёме: каждая отвечает на свой вопрос, и
    // читать её сверху вниз легче, чем одну длинную строку.
    summaryPlate.update(workshopSummaryLines(current, schemeId, spot), {
      // Масштаба у плана нет — это и есть то, о чём сводка обязана сказать, даже
      // будучи свёрнутой: без него подложку под чертёж не положить.
      alert: spot.kind === "noScale",
    });
    syncCursor();
    // Сводка «Сейчас» в левой колонке — тот же ответ, что у плашки внизу
    // поля: режим и занятие. Публикуется здесь, потому что `sync` — общая
    // дверь всех смен инструмента, а своей подписки у сводки нет.
    publishWorkshopNow({
      mode: boxMode && now === "select" ? "marquee" : now,
      tool,
      adding: workshopAdding,
      thicknessMm: workshopThicknessMm,
      openingKind: workshopOpeningKind,
      openingGlazed: workshopOpeningGlazed,
      objectKey: workshopObjectKey,
      objectWay: workshopObjectWay,
      boxMode, selectedItems: selectedItems.map((item)=>({...item})),
    });
    redraw();
  }

  /**
   * Строка под кнопками — **одна дверь к ней**: кадр колонки и шаг призрака
   * проёма пишут её этой функцией, а слова считает чистая `workshopModeNote`.
   * Второй записи у строки быть не должно: ровно на ней и погорел таск 187 —
   * призрак писал в узел, которого колонка уже не держала.
   */
  /**
   * Курсор поля без наведения: панорама, потом ожидание точки, потом занятие.
   *
   * Правило — одно на план и чертёж (`render.cursorFor`, находка 6 разбора
   * механик). Стрелка там, где выбирают, крестик там, где ставят: развёртка
   * выбирает. Ожидание точки привязки старше занятия — крестик и в «Правке»
   * (таск 208). Что под рукой, отвечает поверх этого — в наведении
   * (`hoverAt`), и только в «Правке»: в постановке попадание ответа не меняет.
   */
  function syncCursor() {
    node.style.cursor = cursorFor({
      pan: Boolean(pan) || spacePan,
      pull: Boolean(slopeHover && slopeHover.kind === "vertex"),
      press: Boolean(slopeHover && slopeHover.kind === "insert"),
      place: Boolean(anchorPick) || Boolean(splitPick) || Boolean(slopeMode && slopeMode.draft) || tool !== "edit",
    });
  }

  function syncModeNote() {
    const line = workshopModeNote({
      anchorPick: Boolean(anchorPick),
      splitPick: Boolean(splitPick),
      mode: mode(),
      tool,
      wallCount: walls().length,
      refusal: ghost && !ghost.ok ? ghost.message : "",
    });
    modeNote.textContent = line.text;
    modeNote.classList.toggle("is-bad", line.bad);
  }

  /**
   * Плашка «Что добавить» (таск 187): картинка, порода, настройки и «Выбрать».
   *
   * Устроена как плашка типа метки: по ней видно, что поставит следующий клик,
   * и она же — дверь в окно. Строку настроек считает `drawPickerNote` — та
   * самая, что стоит под заголовком шага в окне: разойдись они, человек читал
   * бы в колонке одно, а в окне другое.
   */
  function syncAddPlate() {
    // Картинка на плашке — та же, что в плитке выбора: у вещи её рисует реестр
    // изображений, у проёма — его лицо (таск 215). У стен картинки нет и быть
    // не может: стена не вещь из каталога.
    const key = tool === "objects" ? workshopObjectKey : tool === "openings" ? workshopOpeningKind : null;
    const note = drawPickerNote(tool, pickerSettings());
    const mark = tool + "\n" + (key || "") + "\n" + note;
    if (addShown === mark) return;
    addShown = mark;
    const icon =
      tool === "objects" && key
        ? [objectTileIcon(key, WORKSHOP_THING_ICON)]
        : tool === "openings" && key
          ? [openingTileIcon(key, WORKSHOP_THING_ICON)]
          : [];
    addIcon.replaceChildren(...icon);
    addIcon.hidden = icon.length === 0;
    addName.textContent = drawPickerName(tool);
    addNote.textContent = note;
  }

  /**
   * Строка списка: имя с размером — кнопка выделения, а у вещи рядом с ней
   * глазок (таск 154, G223). У выделенной строки под ней раскрыта пачка её
   * параметров (таск 187) — ровно как у метки в списке меток.
   *
   * Кнопка и глазок — две кнопки, а не одна с двумя действиями: кнопка внутри
   * кнопки — не разметка, а по строке кликают, чтобы выделить, и промах по
   * глазку не должен прятать вещь.
   */
  function listRow(row, hidden, open, detail) {
    const pick = uiEl(
      "button",
      {
        class: "workshop__listPick" + (open ? " is-on" : ""),
        type: "button",
        title: row.note + " — " + strings.workshop.listPickHint,
        attrs: {
          "data-kind": row.kind,
          "data-id": row.id,
          "aria-pressed": open ? "true" : "false",
          "aria-expanded": open ? "true" : "false",
        },
        // Клик по строке — то же выделение, что клик по вещи в поле: второй
        // правды о выделенном в режиме нет. Повторный клик снимает выделение,
        // и пачка параметров сворачивается.
        on: { click: (event) => { const item={kind:row.kind,id:row.id}; if(event.ctrlKey||event.metaKey)toggleSelection(item);else select(open&&selectedItems.length===1?null:item); } },
      },
      [
        uiEl("span", { class: "workshop__listName", text: row.label }),
        uiEl("span", { class: "workshop__listNote", text: row.note }),
      ],
    );
    const head = [pick];
    if (row.kind === "object") {
      const off = hidden.has(row.id);
      const eye = uiEl("button", {
        class: "ui-btn ui-btn--icon workshop__eye" + (off ? " is-off" : ""),
        type: "button",
        title: off ? strings.workshop.objectShow : strings.workshop.objectHide,
        attrs: {
          "aria-label": off ? strings.workshop.objectShow : strings.workshop.objectHide,
          "aria-pressed": off ? "true" : "false",
        },
        on: { click: () => setObjectHidden(row.id, !off) },
      });
      eye.append(off ? uiIcon("viewOff") : uiIcon("view"));
      head.push(eye);
    }
    const parts = [uiEl("div", { class: "workshop__listRow" }, head)];
    // Пачка полей **переезжает** в выделенную строку, а не создаётся заново:
    // поля заведены один раз на породу, и набранное в них число не теряется от
    // перерисовки соседей.
    if (open && detail && selectedItems.length===1) parts.push(detail);
    return uiEl("div", { class: "workshop__listItem" + (open ? " is-open" : "") }, parts);
  }

  /**
   * Три списка правой колонки (таск 187, G280): стены, проёмы, объекты.
   *
   * Каждый пересобирается, только когда он действительно изменился: ключ —
   * перечисление того, что в списке стоит, плюс выделенное и спрятанное. На
   * объекте заказчика это сотня строк, а `sync()` зовётся на каждое движение
   * мышью в поле — без ключа колонка пересобиралась бы кадрами.
   */
  function syncList(current) {
    const groups = workshopListGroups(current, schemeId);
    const hidden = hiddenObjects();
    for (const group of groups) {
      const spec = listSpecs[group.kind];
      if (!spec) continue;
      const chosen = selected && selected.kind === group.kind ? selected.id : null;
      const key =
        JSON.stringify(group.rows) +
        "|" +
        chosen + "|" + selectedItems.map(drawingSelectionKey).join(",") +
        (group.kind === "object" ? "|" + [...hidden].sort().join(",") : "");
      setSectionBadge(spec.section, group.rows.length || "");
      if (key === listKeys[group.kind]) continue;
      listKeys[group.kind] = key;
      const parts = group.rows.map((row) => listRow(row, hidden, selectedItems.some((item)=>item.kind===row.kind&&item.id===row.id), spec.detail));
      // Список пуст — колонка говорит об этом словом, а не пустотой, и словом
      // своим у каждого списка: «стен пока нет» и «вещей пока нет» — разные
      // ответы, и общий на три врал бы двум.
      if (parts.length === 0) parts.push(uiEl("p", { class: "panel__empty", text: spec.empty }));
      spec.list.replaceChildren(...parts);
      // Выделили из поля, а не из списка — строка может стоять за кадром:
      // подводим её к глазам, как список меток подводит свою.
      if (chosen && chosen !== listChosen[group.kind]) revealRow(spec.list.querySelector(".workshop__listItem.is-open"));
      listChosen[group.kind] = chosen;
    }
  }

  /**
   * Подвести выделенную строку к глазам.
   *
   * `scrollIntoView` сюда не годится, и с таска 194 — тем более: он считает
   * «видимым» всё, что попало в кадр, а кадр закрыт с двух сторон
   * непрозрачными накладками. Сверху — заголовок раздела (прокручивается вся
   * колонка, и заголовок липнет к её верхней кромке), снизу — подвал списка и
   * рейка заголовков тех разделов, что ещё ниже. Раньше это правилось вручную
   * одним подвалом и прокруткой тела раздела — тела больше не прокручиваются,
   * и край считается по тем же накладкам, что в списке меток.
   */
  function revealRow(item) {
    if (!item) return;
    const box = panelScrollBox(item);
    if (!box) return;
    const section = item.closest(".panel__section");
    const frame = box.getBoundingClientRect();
    const head = section ? section.querySelector(".panel__head") : null;
    const foot = section ? section.querySelector(".workshop__foot") : null;
    // Сверху кадр закрыт лестницей заголовков (таск 201), и своего заголовка
    // в ней уже мало: над ним стоят все уехавшие разделы. Высоту лестницы
    // считает рейка; пока раздел её не пересёк, его заголовок в лестницу не
    // входит — тогда берём его высоту, ведь подвести строку мы собираемся
    // именно под него.
    const stair = panelRailInset(box, "top");
    const own = head ? head.offsetHeight : 0;
    const top = frame.top + Math.max(stair, own);
    const low = frame.bottom - Math.max(panelCover(frame, foot, "foot"), panelRailInset(box, "bottom"));
    const rect = item.getBoundingClientRect();
    // Высокая строка (раскрытые параметры) целиком не влезает: тогда читаем
    // сверху вниз — верх под заголовок, а не хвост к подвалу.
    if (rect.top < top || rect.height > low - top) box.scrollTop += rect.top - top;
    else if (rect.bottom > low) box.scrollTop += rect.bottom - low;
  }

  function fieldValue(input, value) {
    if (document.activeElement === input) return;
    input.value = value === null || value === undefined ? "" : String(value);
  }

  /**
   * Параметры выделенного — в его строке (таск 187, G280). Слова заказчика:
   * «параметры объекта — так же как у меток — в колонке справа».
   *
   * Заполняется ровно одна пачка — та, что сейчас раскрыта; без выделения не
   * заполняется ни одна, и колонка остаётся списком, а не анкетой.
   */
  function syncDetails(current, wall) {
    if (wall) {
      const named = wallNames(current, wall.schemeId).find(item => item.wallId === wall.id);
      if (named) {
        const direction = { from: named.aLetter, to: named.bLetter };
        wallAnchorInput.options[2].textContent = text("workshop.wallAnchorLeft", direction);
        wallAnchorInput.options[3].textContent = text("workshop.wallAnchorRight", direction);
      }
      const anchor = wallThicknessAnchorOf(wall);
      wallAnchorInput.options[0].hidden = Boolean(anchor);
      wallAnchorInput.options[0].textContent = anchor ? "" : text("workshop.wallAnchorOffset", { mm: wall.thicknessOffsetMm });
      wallAnchorInput.value = anchor;
      fieldValue(wallLengthInput, wallLengthMm(wall));
      fieldValue(thicknessInput, wall.thicknessMm);
      const own = wallOwnHeightMm(wall);
      const inherited = wallHeightInheritedMm(current, wall.id);
      fieldValue(wallHeightInput, own);
      wallHeightInput.placeholder = String(inherited);
      wallHeightNote.textContent = text("workshop.wallHeightHint", { height: inherited });
      wallNote.textContent = text("workshop.wallInfo", { length: wallLengthMm(wall) });
      syncWallPaint(current, wall);
      return;
    }
    const opening = selectedOpening();
    if (opening) {
      syncOpening(opening);
      return;
    }
    const object = selectedObject();
    if (object) syncObject(current, object);
  }

  /** Краска сторон выделенной стены и помещения за ними. */
  function syncWallPaint(current, wall) {
    if (wallPaintShown.project !== current || wallPaintShown.wallId !== wall.id) {
      wallPaintShown = {
        project: current,
        wallId: wall.id,
        labels: wallPaint.map(({ side }) => {
          const room = findRoom(current, wallRoomId(current, wall.id, side));
          return text("workshop.paintSide", {
            side: side === "left" ? strings.elevation.side_left : strings.elevation.side_right,
            room: room ? room.name : strings.workshop.paintStreet,
          });
        }),
      };
    }
    wallPaint.forEach((item, index) => {
      const label = wallPaintShown.labels[index];
      item.label.textContent = label;
      item.label.title = label;
      item.field.set(wallPaintOf(wall, item.side), { label, disabled: wallGlassOf(wall) });
    });
    glassWallBox.checked = wallGlassOf(wall);
  }

  function syncOpening(opening) {
    const kind = opening.kind;
    // Плашка перерисовывается только когда поменялось нарисованное: `sync`
    // зовут на каждое движение мыши по полю, а картинка вида — холст в точках
    // устройства. То же правило, что у плашки вещи (`syncThing`).
    const mark = kind + "\n" + (openingGlazed(opening) ? "1" : "0");
    if (openingShown !== mark) {
      openingShown = mark;
      openingIcon.replaceChildren(openingTileIcon(kind, WORKSHOP_THING_ICON));
      openingName.textContent = openingTitle(opening);
    }
    openingKindButton.title = strings.workshop.openingChangeHint;
    // Отметка «стеклянная» — только у видов, которые ею бывают: у окна и арки
    // стеклить нечего, и пустая галочка обещала бы выбор, которого нет.
    //
    // **Поставленная отметка показывается и там, где её больше не предлагают**
    // (таск 230, G347): у гармошки, размеченной стеклянной прежней сборкой,
    // галочка стоит и её видно — иначе стекло осталось бы в чертеже молча, без
    // способа его снять. Снять человек может, вернуть — нет: та же
    // односторонняя дорога, что у стеклянной двери прежней разметки.
    const glazed = openingGlazed(opening);
    const showGlaze = openingCanGlaze(kind) || glazed;
    glazeRow.hidden = !showGlaze;
    if (showGlaze) glazeBox.checked = glazed;
    fieldValue(openingWidth, opening.widthMm);
    fieldValue(openingHeight, opening.heightMm);
    fieldValue(openingFloor, opening.heightAboveFloorMm);
    fieldValue(openingAt, opening.atMm);
    // Поля полотна — у всякого вида с полотном (таск 180): у стеклянной двери
    // те же петли, та же сторона и те же четыре состояния. Кнопка «Петли» уходит
    // у видов, у которых петлям нечего переставлять (двустворчатая дверь,
    // распашные ворота): кольцо у них из двух состояний (таск 215).
    const leaf = openingHasLeaf(kind);
    doorFields.hidden = !leaf;
    hingeButton.hidden = !leaf || openingDoorStates(kind).length < 3;
    if (leaf) {
      hingeButton.textContent = text("workshop.doorHinge", { value: strings.openingHinges[opening.hinge] });
      swingButton.textContent = text("workshop.doorSwing", { value: strings.openingSwings[opening.swing] });
    }
    openingNote.textContent = leaf ? strings.workshop.doorHint : "";
    openingNote.hidden = openingNote.textContent === "";
  }

  /**
   * Плашка вещи в строке: картинка, имя и подсказка про дверь.
   *
   * Перерисовывается только когда поменялось нарисованное: `sync` зовут на
   * каждое движение мыши по полю, а картинка вещи — холст в точках устройства.
   */
  function syncThing(key, name) {
    const mark = (key || "") + "\n" + (name || "");
    if (thingShown !== mark) {
      thingShown = mark;
      thingIcon.replaceChildren(...(key ? [objectTileIcon(key, WORKSHOP_THING_ICON)] : []));
      thingIcon.hidden = !key;
      thingName.textContent = name || strings.workshop.objectUnknown;
    }
    thingButton.classList.toggle("is-set", Boolean(key));
    thingButton.title = strings.workshop.objectChangeHint;
  }

  function syncObject(current, object) {
    // Имя у выделенной вещи своё: у вещи прежней разметки — переименованное
    // человеком, из справочника вида. Картинку рисует ключ; у вещи вне каталога
    // его нет вовсе, и плашка остаётся с одним именем, а не выдумывает чужую
    // картинку.
    const key = objectKey(object);
    syncThing(key, schemeObjectNameOf(current, object));
    const device = markOfObject(current, object.id);
    deviceButton.textContent = device
      ? text("workshop.deviceDrop", { label: labelOf(current, device.id) })
      : strings.workshop.deviceMake;
    deviceButton.title = device ? strings.workshop.deviceDropHint : strings.workshop.deviceMakeHint;
    const band = object.shape === "polyline";
    // У полосы нет ни ширины, ни угла — её форма задана точками, — и строка не
    // показывает ни пустого поля, ни прочерка: прочерк обещал бы, что угол
    // есть, просто неизвестен (таск 164).
    widthField.hidden = band;
    turnField.hidden = band;
    turnChips.hidden = band;
    mirrorRow.hidden = band || !OBJECT_STAIR_MIRRORED.includes(key);
    mirrorBox.checked = object.mirror === true;
    const colors = schemeObjectColors(object);
    for (const item of objectColors) item.field.set(colors[item.part], { label: strings.workshop["objectColor_" + item.part] });
    const depthLabel = depthField.querySelector(".ui-field__label");
    if (depthLabel) depthLabel.textContent = band ? strings.workshop.objectBand : strings.workshop.objectDepth;
    fieldValue(objectWidth, object.widthMm);
    fieldValue(objectDepth, object.depthMm);
    fieldValue(objectTurn, object.turnDeg || 0);
    fieldValue(objectHeight, object.heightMm === null || object.heightMm === undefined ? "" : object.heightMm);
    fieldValue(objectFloor, object.heightAboveFloorMm || 0);
    // Одна строка на два ответа: где вещь стоит и где её верх. Вещь прежней
    // разметки, которой в каталоге нет вовсе («Аквариум»), — отдельный случай:
    // ни одна плитка по ней не горит, и молчать об этом нельзя, иначе человек
    // решит, что каталог сломался.
    const mount = schemeObjectMountOf(current, object);
    const top = schemeObjectTopMm(object);
    const where = mount ? strings.schemeObjectMounts[mount] || "" : "";
    const hung = mount === "ceiling";
    const floorLabel = floorField.querySelector(".ui-field__label");
    if (floorLabel) floorLabel.textContent = hung ? strings.workshop.objectDrop : strings.workshop.objectFloor;
    // У вещи под потолком верх даёт потолок — числа «верх на …» у неё нет.
    const high = hung ? "" : top === null ? strings.workshop.objectFullHeight : text("workshop.objectTop", { top });
    objectNote.textContent = key
      ? [where, high].filter(Boolean).join(" · ")
      : text("workshop.objectLegacy", { name: schemeObjectNameOf(current, object) });
  }

  /**
   * Полоса развёртки в окне: у той же стены, что выделена, и у того края поля,
   * который дальше от неё.
   *
   * **Правило одно с планом** (G227). Своего режима у развёртки больше нет —
   * заказчик убрал его как дубль: «кнопка Развёртка… дублируется в блоке
   * интерфейса». Полоса выезжает там же, где над планом: выделили стену, и
   * галка «Развёртка выделенной стены» в «Интерфейсе» включена. Мешает — её
   * снимают той же галкой, одной на оба поля.
   */
  function syncElevation(current, wall) {
    if (!wall || getState().elevationShown === false) {
      strip.update({ project: current, wallId: null });
      return;
    }
    const box = viewport();
    const a = screenOf(wall.aMm);
    const b = screenOf(wall.bMm);
    strip.update({
      project: current,
      wallId: wall.id,
      side: getState().wallSide,
      place: elevationPlace((a.y + b.y) / 2, box.height),
      fieldHeight: box.height,
      views: getState().elevationViews !== false,
      grow: getState().elevationGrow === true,
    });
  }

  /**
   * Кнопка высоты под списком стен: по ней видно число, не открывая окна, —
   * тот же приём, что у кнопки размеров в строке метки.
   */
  function syncHeightButton(current) {
    const scheme = findScheme(current, schemeId);
    const own = typeof scheme?.wallHeightMm === "number" ? scheme.wallHeightMm : null;
    heightButton.textContent = own === null ? strings.workshop.heightUnset : text("workshop.heightOpen", { height: own });
    heightButton.classList.toggle("is-set", own !== null);
  }

  /**
   * Окно «Высота стен» (таск 187): общая высота схемы и своя у помещений.
   *
   * Окном, а не строками в колонке: комнат бывает десяток, а свою высоту им
   * задают редко — то же правило, по которому размеры метки открываются окном
   * из её строки. Пустое поле комнаты показывает общую высоту заглушкой: так
   * видно, что́ именно перебивает своё число.
   */
  function openHeights() {
    const scheme = findScheme(project(), schemeId);
    const common = scheme && typeof scheme.wallHeightMm === "number" ? String(scheme.wallHeightMm) : "";
    // Причина, по которой число не взяли, — строкой в окне, у полей (находка 9
    // разбора механик): плашка в углу здесь особенно не годится — окно стоит
    // поверх поля и само закрывает тот угол.
    const heightBad = uiBadLine();
    const schemeInput = uiNumber(0, DRAWING_MM_MAX);
    schemeInput.value = common;
    uiApply(schemeInput, () => {
      // Негодное число остаётся в поле на правку: обратно оно переписывается
      // только тогда, когда правка дошла до объекта.
      if (!applyHeight(() => setSchemeWallHeight(project(), schemeId, schemeInput.value), strings.history.wallHeight, schemeInput, heightBad)) {
        return;
      }
      const fresh = findScheme(project(), schemeId);
      const value = fresh && typeof fresh.wallHeightMm === "number" ? String(fresh.wallHeightMm) : "";
      schemeInput.value = value;
      for (const input of rows) input.placeholder = value;
    });
    const rooms = roomsInOrder(project());
    const rows = [];
    const roomFields = rooms.map((room) => {
      const input = uiNumber(0, DRAWING_MM_MAX);
      input.value = typeof room.wallHeightMm === "number" ? String(room.wallHeightMm) : "";
      input.placeholder = common;
      rows.push(input);
      uiApply(input, () => {
        if (!applyHeight(() => setRoomWallHeight(project(), room.id, input.value), strings.history.roomWallHeight, input, heightBad)) {
          return;
        }
        const fresh = findRoom(project(), room.id);
        input.value = fresh && typeof fresh.wallHeightMm === "number" ? String(fresh.wallHeightMm) : "";
      });
      return uiField(room.name, input, { class: "ui-field--row", labelTitle: room.name });
    });
    let modal;
    modal = uiModal({
      title: strings.workshop.height,
      body: uiEl("div", { class: "ui-fields" }, [
        uiField(strings.workshop.heightScheme, schemeInput),
        uiEl("p", { class: "workshop__note", text: strings.workshop.heightHint }),
        uiEl("p", { class: "ui-field__label", text: strings.workshop.heightRooms }),
        uiEl("p", { class: "workshop__note", text: strings.workshop.heightRoomsHint }),
        ...(roomFields.length > 0
          ? roomFields
          : [uiEl("p", { class: "panel__empty", text: strings.workshop.heightRoomsEmpty })]),
        heightBad,
      ]),
      actions: [uiButton(strings.dialog.close, { class: "ui-btn ui-btn--accent", on: { click: () => modal.close() } })],
    });
  }

  // ——— жизнь окна ———

  const unsubscribe = subscribe((state, changed) => {
    if (closed) return;
    // Схему удалили под поверхностью или закрыли объект — поверхность
    // разбирается. Собрать её заново дешевле, чем держать мастерскую, у
    // которой нет схемы: следующий вход в режим соберёт её на той схеме,
    // которая открыта.
    if (!findScheme(state.project, state.schemeId)) {
      destroy();
      return;
    }
    // Схему сменили в списке — чертят её же, не выходя из режима (таск 153).
    // Всё, что относилось к прежней схеме, снимается: черновик, выделение и
    // вписанный кадр — у новой схемы свой масштаб и свой габарит.
    if (state.schemeId !== schemeId || state.project.id !== workshopProjectId || "documentEpoch" in changed) {
      // Дочертить начатое здесь некуда: оно принадлежит покинутой схеме, а шаг
      // истории вернул бы её в кадр (`commit` зовёт `canvasCommit` с её
      // `schemeId`) и спорил бы с кликом человека по списку. Поэтому слово, а
      // не молчание: работа была, и человек должен знать, что её не стало.
      if (draft || (slopeMode && slopeMode.draft)) notify(strings.workshop.draftScheme);
      cancelSlopeDrag();
      slopeMode = null;
      slopeHover = null;
      freshSlopeVertex = null;
      schemeId = state.schemeId;
      workshopProjectId = state.project.id;
      selectedItems=[];boxMode=false;drag=null;selectionBox=null;spacePan=false;
      draft = null;
      ghost = null;
      objectGhost = null;
      press = null;
      selected = null;
      hover = null;
      hoverHandle = null;
      for (const kind of Object.keys(listKeys)) listKeys[kind] = null;
      tool = workshopInitialTool(state.project, schemeId);
      fitted = false;
      resize();
      sync();
      return;
    }
    // Режим включили — поле снова на экране: его надо перемерить (пока
    // поверхность гасла, колонки могли спрятать или вернуть) и забрать
    // клавиатуру себе.
    if ("screen" in changed && state.screen === "drawing") {
      // Стена, выделенная на плане, — та же стена и здесь: подхват нужен и на
      // возвращении, потому что `selectedWallId` при смене экрана не менялся
      // и своей ветки не поднял бы (находка 13 разбора механик).
      adoptWall(state);
      resize();
      // Место общее на три режима (G276, таск 178; D59, таск 193):
      // переключение переносит и середину, и масштаб, а не бросает человека
      // там, где он стоял в прошлый раз.
      pullPlace();
      sync();
      if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
    }
    // Ушли из чертежа — занятие сбрасывается на «Выделение» (G296, таск 193).
    // Слова заказчика: «при переключении между схема\чертёж\объем у первых
    // двух сбрасывай режим на Выделение с Добавления».
    //
    // Сбрасывается **занятие**, а не выбор: чем чертить (стены, проёмы,
    // объекты) и какая вещь выбрана — помнится, и вернувшийся человек готов
    // ставить ту же вещь. Порядок внутри `setTool`: сперва дочертить начатое
    // со словами (`settleDraft`), потом сменить занятие, — и он же держит
    // правило «работа не теряется молча» (таск 172).
    //
    // Сбрасывается на **уходе**, а не на возвращении: уходя, человек ещё здесь,
    // и слово о дочерченном он прочтёт на том поле, где эту работу начал.
    if ("screen" in changed && state.screen !== "drawing") {
      cancelSlopeDrag();
      setMode("select");
    }
    // **Выделенная стена — одна на план и на чертёж** (находка 13 разбора
    // механик). Связь была односторонней: чертёж писал `selectedWallId`
    // наружу, а обратно не читал. Выделил стену на плане, перешёл в «Чертёж» —
    // колонка говорила «Стена не выделена», полосы развёртки не было, и стену
    // приходилось искать мышью заново. Снял полосу крестиком, не выходя из
    // чертежа, — колонка по-прежнему считала стену выделенной.
    //
    // Занятие при этом переводится в «Выделение», если человек был в
    // «Добавлении»: выделенное живёт только там (`setTool` снимает его
    // нарочно — иначе поля стены перебивали бы умолчания проёма), и показать
    // стену, не включив «Выделение», значило бы тут же её потерять.
    //
    // Порядок внутри важен: `setMode` зовёт `setTool`, а тот обнуляет
    // `selectedWallId` в состоянии — поэтому занятие меняется **до** выбора.
    if ("selectedWallId" in changed && !selectionSync) adoptWall(state);
    // Галка «Развёртка выделенной стены» — одна на план и на чертёж (G227):
    // сняли её в «Интерфейсе» — полоса уходит и отсюда. Без этой строки
    // поверхность о ней не узнавала: проверено живым прогоном.
    if ("wallSide" in changed || "elevationViews" in changed || "elevationGrow" in changed || "elevationShown" in changed)
      sync();
    // Линейку включили или убрали (таск 237): меняются и подсказка, и кадр.
    if ("measuring" in changed) {
      measureWanted = state.measuring === true;
      // Кольцо магнита к прежней руке больше не относится: занятие сменилось
      // целиком (таск 266).
      markCorner(null);
      sync();
    }
    // Слои и притяжка живут в «Интерфейсе» (таск 187, G281), а рисует их поле:
    // без этой строки галка меняла бы только себя — ровно та поломка, которую
    // заказчик и просил починить.
    if ("mode" in changed && ["room", CANVAS_MODE_ROOM_TRACE].includes(state.mode) && active()) {
      selected=null;selectedItems=[];boxMode=false;drag=null;selectionBox=null;
      if (tool !== "edit") setTool("edit");
      slopeMode = null;
      anchorPick = null;
      splitPick = null;
      sync();
    } else if ("mode" in changed && state.mode !== "room" && tool === "edit" && draft) {
      draft = null;
      redraw();
    }
    if (("selectedOutlineId" in changed || "editPathId" in changed) && state.selectedOutlineId && state.editPathId === state.selectedOutlineId && active()) {
      if (tool !== "edit") setTool("edit");
      select({ kind: "outline", id: state.selectedOutlineId });
      sync();
    } else if ("selectedOutlineId" in changed) {
      redraw();
    }
    if (
      "planShown" in changed ||
      "drawingShown" in changed ||
      "drawingRoomsShown" in changed ||
      "gridShown" in changed ||
      "gridSnap" in changed ||
      // Шкала и направляющие — тоже из «Интерфейса» и тоже про это поле
      // (таск 193): без этой строки отметка меняла бы только себя.
      "guidesShown" in changed ||
      // Шаг сетки принадлежит объекту, но правят его там же, и перерисовать
      // поле на его смену обязан тот же обработчик.
      "project" in changed
    ) {
      sync();
    }
    // Вещи погасили или вернули — хоть глазком в списке, хоть галкой в
    // «Интерфейсе»: поле и список обязаны это увидеть (таск 154).
    // Калька выбрана или снята в «Интерфейсе» — перерисовать поле (таск 208).
    if ("overlaySchemeId" in changed) redraw();
    if ("objectsShown" in changed || "hiddenObjectIds" in changed) {
      for (const kind of Object.keys(listKeys)) listKeys[kind] = null;
      sync();
    }
    if ("project" in changed || "schemeImage" in changed) {
      // Отмена могла унести то, что было выделено, — и проём вместе со стеной.
      if (selected && !aliveSelection()) selected = null;
      sync();
    }
  });

  function aliveSelection() {
    if (!selected) return false;
    if (selected.kind === "wall") return Boolean(findWall(project(), selected.id));
    if (selected.kind === "opening") return Boolean(findOpening(project(), selected.id));
    if (selected.kind === "outline") return Boolean(findOutline(project(), selected.id));
    return Boolean(findSchemeObject(project(), selected.id));
  }

  function destroy() {
    if (closed) return;
    strip.destroy();
    closed = true;
    workshopSurface = null;
    publishWorkshopNow(null);
    hosts.stage.replaceChildren();
    hosts.side.replaceChildren();
    hosts.walls.replaceChildren();
    hosts.openings.replaceChildren();
    hosts.objects.replaceChildren();
    panKeyUp(null);
    if (unsubscribe) unsubscribe();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerEnd);
    window.removeEventListener("pointercancel", onPointerEnd);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
  }

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerEnd);
  window.addEventListener("pointercancel", onPointerEnd);
  window.addEventListener("resize", onResize);
  window.addEventListener("blur", onBlur);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);

  resize();
  // Режим включился — клавиатура у поля чертежа, а не у первой отметки слоя в
  // колонке: работают с чертежом — клавиши его.
  if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
  // Масштаб поля наружу: им правит раздел «Интерфейс проекта» (G227) — тот
  // самый, который заказчик назвал единственным местом кнопок «−», «+» и
  // «Вписать». Второго ряда этих кнопок в чертеже больше нет.
  return {
    destroy,
    zoomBy: (factor) => zoomBy(factor),
    fit: () => fit(),
    reset: () => zoomReset(),
    // Две двери, которые стояли рядом с отметкой подложки и уехали вместе с
    // ней в «Интерфейс» (таск 187): уйти на план за масштабом и привязать
    // чертёж к подложке. Переписывать их там заново нельзя — привязка идёт
    // одним шагом истории и вписывает кадр заново.
    calibrate: () => calibrateOnPlan(),
    attach: () => attach(),
    // Третья дверь к точке привязки (таск 208): её открывает окно свойств
    // схемы, где стоят две первые — «По лестнице» и поля миллиметров.
    pickAnchor: () => startAnchorPick(),
  };
}

// ——— режим «Чертёж» основного экрана (таск 153) ———————————————————————
//
// Поверхность одна на страницу и собирается **по первому входу в режим**: до
// него чертёж никому не нужен, а сцена и холст не бесплатны. Собранная, она
// живёт дальше и в чужих режимах — гаснет, но помнит масштаб, инструмент и
// черновик. Разбирается она только тогда, когда чертить стало нечего: схему
// удалили или объект закрыли.
// Свёрнутость плашек — у каждой своя (G228) и переживает перезагрузку.
const WORKSHOP_HINT_SETTING = "workshopHintCollapsed";
const WORKSHOP_SUMMARY_SETTING = "workshopSummaryCollapsed";

let workshopSurface = null;

// ——— «что сейчас рисуется» ——————————————————————————————————————————————
//
// Сводка в левой колонке знает ровно то же, что мастерская: режим и выбранный
// инструмент. Своего состояния у неё нет — иначе плашка внизу поля и строка в
// колонке разошлись бы на первой же смене.
let workshopNow = null;
let workshopNowKey = "";
const workshopNowWatchers = new Set();

export function workshopNowRead() {
  return workshopNow;
}

export function workshopNowWatch(watcher) {
  workshopNowWatchers.add(watcher);
  return () => workshopNowWatchers.delete(watcher);
}

function publishWorkshopNow(next) {
  const key = next ? JSON.stringify(next) : "";
  if (key === workshopNowKey) return;
  workshopNowKey = key;
  workshopNow = next;
  for (const watcher of workshopNowWatchers) watcher();
}

function mountDrawNow(host, api) {
  const main = uiEl("p", { class: "draw-now__main" });
  const hint = uiEl("p", { class: "draw-now__hint" });
  host.replaceChildren(main, hint);
  const render = () => {
    const state = api.getState();
    const now = workshopNowRead();
    if (!state.project || state.screen !== "drawing" || !now) {
      main.textContent = state.project ? strings.drawNow.waiting : strings.projects.none;
      hint.textContent = "";
      return;
    }
    if (now.mode !== "add") {
      main.textContent = strings.drawNow.select;
      hint.textContent = strings.drawNow.selectHint;
      return;
    }
    if (now.tool === "walls") {
      main.textContent = text("drawNow.walls", { thickness: now.thicknessMm });
      hint.textContent = strings.drawNow.wallsHint;
      return;
    }
    if (now.tool === "openings") {
      main.textContent = text("drawNow.openings", {
        name: openingTitle({ kind: now.openingKind, glazed: now.openingGlazed }),
      });
      hint.textContent = strings.drawNow.openingsHint;
      return;
    }
    const entry = objectCatalogEntry(now.objectKey);
    main.textContent = text("drawNow.objects", { name: entry ? entry.name : strings.workshop.toolObjects });
    hint.textContent = strings.drawNow.objectsHint;
  };
  api.subscribe((state, changed) => {
    if ("screen" in changed || "project" in changed || "schemeId" in changed) render();
  });
  workshopNowWatch(render);
  render();
}

function mountWorkshopScreen(host, api) {
  const { getState, subscribe } = api;
  // Пять точек монтирования на одну поверхность: поле в основном экране,
  // плашка с режимами в левой колонке и три списка в правой (таск 187).
  // Берутся по идентификатору из разметки, а не пятью регистрациями: у пяти
  // регистраций пять закрытий, а выделение, инструмент и черновик у них общие.
  const hosts = {
    stage: host,
    side: document.getElementById(PANEL_IDS.drawTools),
    walls: document.getElementById(PANEL_IDS.drawWalls),
    openings: document.getElementById(PANEL_IDS.drawOpenings),
    objects: document.getElementById(PANEL_IDS.drawObjects),
  };
  const columns = () => [hosts.side, hosts.walls, hosts.openings, hosts.objects];

  const placeholder = () => {
    if (workshopSurface) return;
    for (const node of columns()) {
      if (!node) continue;
      node.replaceChildren(uiEl("p", { class: "panel__empty", text: strings.screens.needScheme }));
    }
  };

  const build = () => {
    const state = getState();
    if (!workshopSurface && state.screen === "drawing" && state.schemeId && columns().every(Boolean)) {
      workshopSurface = createWorkshop({ api, hosts });
      // Просьба, пришедшая до того, как поверхность собралась: исполняется
      // ровно один раз (таск 208).
      if (workshopAnchorWanted) {
        workshopAnchorWanted = false;
        workshopSurface.pickAnchor();
      }
    }
    placeholder();
  };

  subscribe((state, changed) => {
    if ("screen" in changed || "schemeId" in changed || "project" in changed) build();
  });
  build();
}

registerPanel(PANEL_IDS.screenDrawing, mountWorkshopScreen);
registerPanel(PANEL_IDS.drawNow, mountDrawNow);

// ——— масштаб чертежа снаружи (G227) ——————————————————————————————————
//
// «Кнопки + − и вписать дублируются, есть в нижнем блоке с интерфейсом, но в
// режиме чертёж они не работают сейчас. Убери сверху, а снизу почини для
// чертежа».
//
// Раздел «Интерфейс проекта» зовёт эти три двери, не зная о мастерской ничего
// другого. Поверхности может не быть вовсе (в чертеж ещё не заходили) — тогда
// звать нечего, и кнопки в разделе погашены (`workshopViewReady`).

export function workshopViewReady() {
  return Boolean(workshopSurface);
}

export function workshopViewZoomBy(factor) {
  if (workshopSurface) workshopSurface.zoomBy(factor);
}

export function workshopViewFit() {
  if (workshopSurface) workshopSurface.fit();
}

export function workshopViewReset() {
  if (workshopSurface) workshopSurface.reset();
}

/**
 * Уйти на план задавать масштаб и привязать чертёж к подложке — две двери,
 * которые стоят рядом с отметкой «Подложка» в «Интерфейсе» (таск 187).
 *
 * Обе ведут в поверхность по той же причине, что и масштаб (G227): привязка —
 * шаг истории с перевписанным кадром, а калибровка показывает план и начинает
 * на нём отрезок. Поверхности может не быть вовсе (в чертёж ещё не заходили) —
 * тогда звать нечего, и кнопки в разделе не показываются.
 */
export function workshopCalibratePlan() {
  if (workshopSurface) workshopSurface.calibrate();
}

export function workshopAttachPlan() {
  if (workshopSurface) workshopSurface.attach();
}

/**
 * Поставить точку привязки щелчком по чертежу (таск 208, G314) — дверь для
 * окна свойств схемы.
 *
 * Поверхности может не быть вовсе: окно свойств открывают и с плана, и из
 * списка схем, а мастерская собирается по первому входу в режим. Поэтому
 * просьба **запоминается** и исполняется, как только поверхность встанет, —
 * иначе человек, нажавший кнопку из «Схемы», попадал бы в чертёж, где никто
 * ничего не ждёт.
 */
let workshopAnchorWanted = false;

export function workshopPickAnchor() {
  if (workshopSurface) {
    workshopSurface.pickAnchor();
    return;
  }
  workshopAnchorWanted = true;
}

// Кирпичи полей (`uiField`, `uiNumber`, `uiApply`) уехали в `panels/ui.js`
// (таск 187): теми же полями стоят строка элемента в колонке, окно «Что
// добавить» и окно высот, и выглядеть они обязаны одинаково.

function drawWorkshopLength(ctx, screenOf, fromMm, toMm) {
  const length = Math.round(Math.hypot(toMm.x - fromMm.x, toMm.y - fromMm.y));
  const at = length > 0 ? workshopLengthAt(screenOf(fromMm), screenOf(toMm), WORKSHOP_LENGTH_GAP_PX) : null;
  if (!at) return;
  ctx.save();
  ctx.font = drawFont(13, 600);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.strokeStyle = WORKSHOP_PAPER;
  ctx.strokeText(String(length), at.x, at.y);
  ctx.fillStyle = DRAWING_EDGE;
  ctx.fillText(String(length), at.x, at.y);
  ctx.restore();
}

// У общей вершины подписи разносим по серединам соседних отрезков.
export function drawWorkshopDimension(ctx, screenOf, a, b, snapped) {
  drawWorkshopLength(ctx, screenOf, a, b);
  const from = screenOf(a), to = screenOf(b);
  if (Math.hypot(to.x-from.x, to.y-from.y) < DRAFT_ANGLE_MIN_PX) return;
  const angle = snapSegment(a, b, WORKSHOP_UNIT, {free:true}).angle;
  const at = { x: (from.x+to.x)/2, y: (from.y+to.y)/2+30 };
  drawDraftAngle(ctx, at, angle, snapped, WORKSHOP_ACCENT);
}
