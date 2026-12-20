import { volumeNavigationLook, volumeNavigationZoom, volumeNavigationFly, volumeNavigationInput, volumeNavigationTouches, volumeNavigationDirection } from "../volume/navigation.js";
// Окно объёмного режима: комната, по которой ходят.
//
// Требование G205, шаг первый (таск 146). Слова заказчика: «просто открывается
// окно, где можно перемещаться по комнатам… суть как в игре».
//
// Счёт — в `src/volume.js` (сцена, камера, затенение, порядок граней,
// столкновения). Здесь окно, клавиши, мышь и кадр: окно ничего не считает
// само, иначе арифметика разошлась бы с той, что проверена тестами.
//
// ——— что это окно не делает ————————————————————————————————————————————
//
// Прогулка по объёму **в объект ничего не пишет** (G68): открыть и закрыть
// режим — ноль изменений. Явные команды сохранённых видов записывают только
// ракурс и отображение через модель и canvasCommit; чертёж и устройства не
// изменяют.
//
// Единственное, что окно меняет наружу, — **выделение** (таск 148), и это не
// оговорка к правилу, а другое место: выделенные метки живут в состоянии
// сеанса рядом с масштабом и фильтром, в объект и в файл проекта они не
// попадают никогда. Заказчик попросил прямо: «выделил в объёме — выделено и в
// списке, и наоборот», — а два выделения, живущие врозь, и есть та потеря, от
// которой он предостерегал.
//
// Этажи, лестница, сенсорное управление и снимок вида — таск 149, и к правилу
// выше они ничего не добавляют: этаж схемы правится **не здесь** (поле стоит в
// мастерской чертежа, где у схемы правят её величины), переход по лестнице
// меняет показываемую схему, а не объект, а снимок — картинку в папке загрузок.
//
// ——— окно открывается обзором ———————————————————————————————————————————
//
// Не от первого лица, хотя первое лицо — главный вид. Заказчик: обзор нужен
// потому, что «без него не понять, где стоишь», а «показать заказчику»
// начинается с общего вида. Поэтому первый кадр — вся схема сверху, а человек
// переходит к первому лицу, уже зная, куда попал.
import { PANEL_IDS, appAllows, appKind, cancelFrame, panelHidden, registerPanel, scheduleFrame, screenMode } from "../app.js";
import { FULLSCREEN_EVENTS, canvasCommit, canvasFrameLinks, canvasFullscreenBare, canvasFullscreenOn } from "../canvas.js";
import { createFieldPlate, plateUnseen } from "./plate.js";
import {
  createVolumeParams,
  createVolumeParamsFields,
  volumeParamsArrive,
  volumeParamsClock,
  volumeParamsDay,
  volumeParamsFix,
  volumeParamsHome,
  volumeParamsFlag,
  volumeParamsKind,
  volumeParamsMinimap,
  volumeParamsLine,
  volumeParamsNow,
  volumeParamsRead,
  volumeParamsReady,
  volumeParamsWatch,
} from "./volumeParams.js";
import { exportDownload, exportFileName, viewPng } from "../exporter.js";
import { MARK_LIST_SHOWN, markNamedList, markSpareLine, markSpareTitle } from "../markSpare.js";
import { gestureWheel } from "../gestures.js";
import {
  SCHEME_LIFT_KEY,
  WALL_HEIGHT_FALLBACK_MM,
  addSavedView,
  updateSavedView,
  deleteSavedView,
  findSavedView,
  findRoom,
  findScheme,
  outlinesInOrder,
  schemeFloorOf,
  roomsInOrder,
  schemeObjectsOnScheme,
} from "../model.js";
// `GUIDE_CROSS_PX` и `drawSnapCorner` — магнит угла (таск 283): и порог в
// точках экрана, и кольцо у «Объёма» те же, что у плана и чертежа (таск 266).
// Своего числа и своего знака здесь не заводится — хозяин у обоих один.
import { GUIDE_CROSS_PX, drawDrawing, drawMeasure, drawSnapCorner, drawingUnitBridge, visibleMarks } from "../render.js";
import {
  MEASURE_COLOR,
  measureAdd,
  measureAim,
  measureDropAll,
  measureEnds,
  measureKeyOf,
  measureVolumeLines,
} from "../measure.js";
import { lightFadeLive, lightFadeMemo } from "../lightFade.js";
import { screenPlaceOf, screenPlacePlanRead, screenPlaceRestore, screenPlaceSet } from "../screenPlace.js";
import { captureSavedView, nextSavedView, savedViewApplyPlan, savedViewCameraMoved, savedViewsInOrder } from "../savedViews.js";
import { clockStampMs, volumeClockStamp, volumeClockText, volumeDateShort, volumeDayDateOf, volumeDayTimes } from "../clockMath.js";
import { weatherAt } from "../weather.js";
import { appWeatherRead, appWeatherSet, appWeatherWatch } from "../appWeather.js";
import { createVolumeAir, volumeAirPlacement } from "./volumeAir.js";
import { volumeRainCreate } from "./volumeRain.js";
import { strings, text } from "../strings.js";
import { roomsByFloor, roomsFloorLabel } from "../roomsByFloor.js";
import {
  VOLUME_NIGHT_SHARE,
  VOLUME_AROUND_NEAR_MM,
  VOLUME_AROUND_PITCH_DEG,
  VOLUME_MARK_NO_PLACE,
  VOLUME_MARK_NO_POINT,
  VOLUME_MARK_NO_SIZE,
  VOLUME_MARKER_RGB,
  VOLUME_PITCH_MAX_DEG,
  VOLUME_SHEER_SHARE,
  VOLUME_START_PITCH_DEG,
  VOLUME_TIGHT_MM,
  volumeAroundEye,
  volumeAroundFit,
  volumeAroundPan,
  volumeAroundReach,
  volumeAroundTarget,
  volumeFreeMm,
  volumeBasis,
  volumeCanStand,
  volumeChannelAt,
  volumeChannelNear,
  volumeCupboardMarks,
  volumeCupboardObjectId,
  volumeChannelLines,
  volumeChannelLinks,
  volumeDoorAt,
  volumeDoorwayAt,
  volumeDraw,
  volumeDrawBackdrop,
  volumeDrawBackdropNear,
  volumeDrawHouse,
  volumeMood,
  volumeFloorAt,
  volumeFloorPlan,
  volumeFloors,
  VOLUME_ROUND_SIDES,
  volumeFrame,
  volumeMeshLamps,
  volumeIsCeiling,
  volumeLinkLines,
  volumeLiveLight,
  volumeLiveSigns,
  volumeMarkAnchor,
  volumeMarkPlace,
  volumeMarkerFaces,
  volumeModelKeys,
  volumeMoodMs,
  volumeMoveTo,
  volumePickAt,
  volumeSightAt,
  volumeRoomAt,
  volumeScene,
  volumeSchemeOriginMm,
  volumeScreenAt,
  volumeSurfaceAt,
  volumeSurfaceHolds,
  volumeStackScene,
  volumeShadowFaces,
  volumeSunSpotFaces,
  volumeMoonSpotFaces,
  volumeSiteOf,
  volumeDrawn,
  volumeFallTo,
  volumeSelectLines,
  volumeSetpointMemo,
  volumeSetpointShow,
  volumeStairLanding,
  volumeStairNear,
  volumeStanceBusy,
  volumeStanceEye,
  volumeStanceFalling,
  volumeStanceHead,
  volumeStanceJump,
  volumeStanceLanded,
  volumeStanceOnFloor,
  volumeStanceStart,
  volumeStanceStep,
  volumeStart,
  volumeStep,
} from "../volume.js";
import { createFpsMeter } from "../fpsMeter.js";
import { volumeGlResolutionMake } from "../volumeGlResolution.js";
import { volumeGlLoad, volumeGlMake } from "../volumeGl.js";
import { markCardModel, markCardParts } from "./markCard.js";
import { deviceCardView, deviceClickPlan, deviceLiveKinds, devicePresserOf } from "./deviceCard.js";
import { openSimCommands, simBarControls } from "./simBar.js";
import { markAccessory } from "../sim/home.js";
import {
  SIM_STATE_SETTING,
  simAct,
  simDoor,
  simLive,
  simPress,
  simPresence,
  simProjectKey,
  simRunning,
  simStart,
  simStartedBy,
  simStop,
  simClimate,
  simClimateSet,
  simWatch,
} from "../simulation.js";
import { getSetting, setSetting } from "../store.js";
import { uiButton, uiConfirm, uiDialogDepth, uiEl, uiFieldTarget, uiIcon, uiIconButton, uiModal, uiPrompt, uiSpaceTarget } from "./ui.js";

// ——— подсказка плашкой (G218) ————————————————————————————————————————————
//
// Слова заказчика: «подсказку по управлению сделай в виде как на схеме —
// кнопочка справа сверху, которую закрывать можно».
//
// Механизм общий на все три режима (G228) и живёт в `panels/plate.js`: те же
// классы, та же точка на кнопке при сменившемся тексте, те же подписи. Второго
// поведения не заводится — у человека одна рука на все поверхности.
//
// **Настройки свои**, отдельные от холста и друг от друга: подсказка и сводка
// разные, и свернув одну, он не просил сворачивать другую. Живут они в
// настройках браузера, то есть переживают перезагрузку.
const VOLUME_HINT_SETTING = "volumeHintCollapsed";
const VOLUME_SUMMARY_SETTING = "volumeSummaryCollapsed";
const VOLUME_SAVED_SETTING = "volumeSavedViewsCollapsed";
// Как у общих плашек, память переживает пересборку поверхности. Это настройка
// браузера, не часть проекта; позднее чтение не отменяет уже сделанный выбор.
const volumeSavedPlateState = { collapsed: false, touched: false, ready: null };

/** Нижняя кромка элементов над FPS, в той же системе координат. */
export function volumeFpsClearance(plate, controls) {
  let bottom = 0;
  for (const rect of controls) {
    if (rect.left < plate.right && rect.right > plate.left) bottom = Math.max(bottom, rect.bottom);
  }
  return bottom;
}

/** У счётчика и галочки «Показывать FPS» одна настройка. Замер и таймер
 * живут только на экране объёма с раскрытой плашкой и не заказывают кадры. */
export function createVolumeFpsPlate(canvasSize) {
  const button = uiButton(strings.volume.fpsButton, {
    class: "canvas-corner volume__fpsBtn",
    attrs: { "aria-controls": "volume-fps" },
    on: { click: () => volumeParamsFlag("fps", !volumeParamsRead().fps) },
  });
  const details = uiEl("div", { class: "volume__fps", attrs: { id: "volume-fps", hidden: "hidden" } });
  const node = uiEl("div", { class: "volume__fpsPlate" }, [button, details]);
  let meter = null;
  let timer = null;

  function update() {
    const read = meter.read(performance.now());
    const { width, height, ratio } = canvasSize();
    const num = (value, digits) => value.toFixed(digits).replace(".", ",");
    const size = { w: width, h: height, ratio: num(ratio, 2) };
    const said = read.fps === null
      ? text("volume.fpsIdle", size)
      : text("volume.fps", {
          ...size,
          fps: Math.round(read.fps),
          interval: num(1000 / read.fps, 1),
          ms: num(read.ms, 1),
          max: num(read.maxMs, 1),
          polygons: read.polygons,
        });
    if (details.textContent !== said) details.textContent = said;
  }

  function sync(onScreen) {
    const open = onScreen && volumeParamsRead().fps;
    const label = open ? strings.volume.fpsCollapse : strings.volume.fpsExpand;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-expanded", String(open));
    details.hidden = !open;
    if (open && !meter) {
      meter = createFpsMeter();
      update();
      timer = setInterval(update, 250);
    } else if (!open && meter) {
      clearInterval(timer);
      timer = null;
      meter = null;
    }
  }

  return { node, button, sync, get meter() { return meter; } };
}

/** Публичный разбор клавиш поля. */
export function volumeKeyMove(code) {
  return volumeNavigationDirection(code);
}

/**
 * Клавиши дверей (G207, G210). Вынесены сюда, чтобы о них можно было спросить
 * тестом, а не читать обработчик.
 *
 * **E — дверь под рукой**, прямое слово заказчика. **R — все двери разом**, и
 * выбор объясним: R не занят ничем, лежит на той же строке клавиатуры, под тем
 * же пальцем, что E, а спутать их не страшно — обе правки живут в сеансе, обе
 * обратимы тем же нажатием, и ни одна не касается объекта (G68). Соседние
 * буквы, которые пришлось отвергнуть: W A S D и Shift ходят, V меняет вид, F
 * вписывает схему, Q отдан вместе с E (см. `volumeKeyMove`).
 */
export const VOLUME_DOOR_KEY = "KeyE";
export const VOLUME_DOORS_KEY = "KeyR";
/**
 * Окно метки под прицелом (правка после сборки сценариев): «по нажатию Q или
 * на сенсоре по дополнительной кнопочке открывать окно метки, иногда оно
 * нужно». Q освободилась ещё с G207 — поворот ушёл стрелкам.
 */
export const VOLUME_CARD_KEY = "KeyQ";

// ——— клавиши стойки (G234) ——————————————————————————————————————————————
//
// **Control приседает, пробел прыгает** — прямые слова заказчика. Обе клавиши
// лежат под большими пальцами, и обе на главном экране живут среди панелей,
// кнопок и привычных сочетаний. Развести их пришлось нарочно.
//
// **Control против Ctrl+Z, Ctrl+C, Ctrl+V.** Отличить «присесть» от
// «модификатора» в миг нажатия невозможно: первым приходит сам Control, а буква
// — через десятую долю секунды. Поэтому присед начинается сразу, а приход буквы
// с зажатым Control его **отменяет** (`"combo"`) и больше не начинает до
// отпускания. Платой был бы дёрнутый кадр на каждой отмене — её снимает
// плавность приседа (`VOLUME_CROUCH_MM_S`): за сотню миллисекунд он уходит на
// 300 мм из 550 и возвращается сам. Сочетание при этом доходит до отмены и до
// буфера нетронутым: `"combo"` не зовёт `preventDefault` и событие не
// останавливает.
//
// **Пробел против прокрутки страницы и кнопки под фокусом.** Прокрутку снимает
// `preventDefault` на нажатии; кнопку — он же вместе с `preventDefault` на
// **отпускании**: нажатие кнопки пробелом браузер делает именно по `keyup`, и
// одного нажатия тут не хватает. Сочетания с пробелом остаются системе:
// Ctrl+Space (смена раскладки), Cmd+Space (поиск), Alt+Space (меню окна) —
// стойке они не принадлежат.

/** Пробел — прыжок. */
export const VOLUME_JUMP_KEY = "Space";

/** Control он же Ctrl: приседает любой из двух. */
export function volumeCrouchKey(code) {
  return code === "ControlLeft" || code === "ControlRight";
}

/**
 * Что делает клавиша со стойкой: `"crouch"`, `"combo"`, `"jump"` или `null`.
 *
 * Чистая и вынесена наружу: правило, записанное внутри обработчика клавиши, не
 * проверяется ничем. Разбор — в разделе выше.
 */
export function volumeStanceKey(event) {
  if (volumeCrouchKey(event.code)) return "crouch";
  if (event.ctrlKey || event.metaKey) return "combo";
  if (event.code === VOLUME_JUMP_KEY && !event.altKey) return "jump";
  return null;
}

/**
 * Нужен ли таймер часа — и с какой частотой (таск 181, G282; таск 192, G292).
 *
 * `null` значит «таймера нет вовсе», и это не мелочь, а прямое требование:
 * **при остановленном времени фон не пересчитывается**, и отметка «Плавные
 * светила» этого не отменяет — она меняет период идущего таймера и только.
 * Гаснет режим — таймер тоже снимается: фон за погашенным полем считать
 * незачем, а идущее время остаётся формулой и догоняет себя само.
 *
 * Чистая и вынесена наружу: правило, записанное внутри `syncClock`, не
 * проверяется ничем — а проверять тут нужно как раз ноль пересчётов.
 */
export function volumeClockEvery(state) {
  if (!state.on) return null;
  if (state.clock && state.clock.fixed) return null;
  return volumeMoodMs(state.smooth);
}

/**
 * Куда целятся — и, с таска 159, **где нарисован прицел** (G235).
 *
 * Слова заказчика: «Когда курсор не перехвачен — тоже прицел надо отображать, а
 * клик на дверь должен тоже её открывать. Клик равноценен нажатию E на объект
 * под курсором».
 *
 * **Решение таска 151 отменено его словом.** Там прицел гас, пока курсор над
 * полем, с доводом «второй крест посреди поля обещал бы то, чего не делает».
 * Довод остался верным — и именно поэтому прицел теперь не второй крест, а
 * тот же самый: он **идёт за курсором**, пока тот над полем, и возвращается
 * посреди поля, когда мышь отдана виду. Двух прицелов не бывает ни на миг, и
 * обещает он ровно то, что делает: «клик равноценен нажатию E на объект **под
 * курсором**» — значит E и клик обязаны смотреть в одну точку, а точка эта
 * одна на оба способа и живёт здесь.
 *
 * Разбор:
 *
 *   - **мышь у вида** (захват) — курсора нет вовсе, целятся серединой поля;
 *   - **курсор над полем** — целится он;
 *   - **курсор увели** на панель или за окно — от первого лица снова середина:
 *     клавиша, переставшая работать от того, что мышь лежит на кнопке, была бы
 *     загадкой;
 *   - **в обзоре** середина поля не значит ничего (это и есть та часть решения
 *     таска 151, которую заказчик не отменял), и без курсора ответа нет.
 */
export function volumeAimAt(box, state) {
  const middle = { x: box.width / 2, y: box.height / 2 };
  if (state.locked) return middle;
  if (state.pointer) return state.pointer;
  return state.view === "person" ? middle : null;
}

/**
 * На что подействует **E** (G214): «нажатием на E на выключатель он должен
 * выделяться».
 *
 * Одна клавиша — одно правило: **E действует на то, на что смотришь**. Дверь
 * открывает или закрывает, вещь — выделяет. Спор, если под прицелом и то и
 * другое, решает **точность попадания**, а не вид:
 *
 *   1. вещь, в которую попали **точно**, старше двери. Вещь мелкая, и попасть
 *      в неё можно только нарочно; дверное полотно занимает полкадра, и под
 *      прицелом оно оказывается заодно, а не по желанию;
 *   2. дверь старше вещи, в которую попали **с запасом** (`VOLUME_PICK_SLACK_PX`,
 *      розетка в трёх метрах — десяток точек экрана): целились в дверь, а
 *      розетка рядом просто попала в запас;
 *   3. и только если двери нет вовсе — вещь с запасом.
 *
 * Дверь приходит уже выбранной (`door`): это дверь под прицелом или та, по
 * которой щёлкнули раньше (G207) — у неё своё правило запаса, и второго здесь
 * не заводится.
 *
 * Чистая и вынесена наружу: правило, записанное внутри обработчика клавиши, не
 * проверяется ничем.
 */
export function volumeAimChoice({ markExact, door, markNear }) {
  if (markExact) return { kind: "mark", id: markExact };
  if (door) return { kind: "door", id: door };
  if (markNear) return { kind: "mark", id: markNear };
  return { kind: "none", id: null };
}

/**
 * Alt он же Option (G211). Проверяется и по `key`, и по `code`: на Mac Option —
 * модификатор ввода, и браузер, отдающий `key` вида «Dead» для следующей
 * клавиши, сам Alt всё равно называет Alt'ом.
 */
export function volumeAltKey(event) {
  return event.key === "Alt" || event.code === "AltLeft" || event.code === "AltRight";
}

/**
 * Принадлежит ли нажатие **самому полю** (таск 249, G376).
 *
 * Кнопки и вопрос лежат в поле своими узлами поверх холста (карточка метки,
 * площадка ходьбы, «Этаж», вопрос про этаж), и нажатие на них полем не
 * считается: иначе щелчок по кнопке начинал бы поворот головы, а отпускание
 * снимало бы выделение. Поэтому полем считается попадание **в холст**.
 *
 * **Под захваченной мышью холст событий не получает вовсе** — и на этом
 * ломался щелчок, равноценный `E` (G235). Пока указатель захвачен, браузер
 * адресует события мыши захваченному узлу, а захват просит стойка
 * (`volume__stage`), не холст: страж отвергал каждое нажатие, поворот головы
 * не начинался, и до разбора щелчка (`fieldTap`) дело не доходило. Спора о
 * кнопках под захватом нет — курсора не видно, попасть по кнопке нечем, а
 * целится середина поля, то есть сам прицел.
 *
 * Палец под это послабление не идёт: захвата он не просит вовсе, узел под
 * касанием у него настоящий, и кнопку пальцем жмут именно по кнопке.
 */
export function volumeFieldDown({ onCanvas, locked, touch }) {
  if (onCanvas) return true;
  return Boolean(locked) && !touch;
}

/**
 * Какие двери открыты после нажатия «все двери».
 *
 * Правило: **есть хоть одна закрытая — открываются все, иначе закрываются
 * все.** В тикете сказано «открывает все закрытые и закрывает все открытые», и
 * буквальное прочтение (вывернуть каждую наизнанку) здесь неверно: из
 * вперемешку открытых дверей оно даёт другую смесь и никогда — «все закрыты»,
 * то есть одной клавишей нельзя вернуться ни к одному из двух состояний,
 * которые заказчик называл словами «открыть и закрыть все двери».
 */
export function volumeDoorsAfterAll(doors, open) {
  const list = doors || [];
  const closed = list.filter((id) => !open.has(id));
  return closed.length > 0 ? list : [];
}

/**
 * Живые ключи из памяти показа (таск 234, G352): что из раскрытого ещё
 * существует в этой сцене.
 *
 * Проём могли стереть между сеансами, и ключ остался бы висеть в настройке. Сам
 * по себе он безвреден — сцена спрашивает «открыта ли **эта** дверь», а не
 * «какие ключи записаны», — но копиться ему незачем: просеянное первый же кадр
 * пишет обратно, и мёртвый ключ не доживает до второго возвращения.
 *
 * Смотрим и на этажи стопки: в ней человек видит соседние этажи, и дверь,
 * открытую там, тоже надо узнать своей. Чистая и вынесена наружу ради теста —
 * ошибиться здесь значит молча закрыть дверь, которую человек оставил открытой.
 */
export function volumeOpenAlive(scene, saved) {
  const open = saved || {};
  const doors = new Set();
  const sheers = new Set();
  const add = (sub) => {
    // Окно со створкой открывают тем же множеством, что двери.
    // Шкаф со створками (правка 2026-11-20) — там же, под именем с приставкой.
    for (const id of [...((sub && sub.doors) || []), ...((sub && sub.windows) || []), ...((sub && sub.cupboards) || [])]) doors.add(id);
    for (const id of (sub && sub.sheers) || []) sheers.add(id);
  };
  add(scene);
  for (const part of (scene && scene.stackParts) || []) add(part && part.sub);
  const kept = (list, alive) => (Array.isArray(list) ? list.filter((id) => alive.has(id)) : []);
  return { doors: kept(open.doors, doors), sheers: kept(open.sheers, sheers) };
}

/** Наклон взгляда не заводится за отвес: вверх ногами смотреть незачем. */
export function volumeClampPitch(radians) {
  const limit = (VOLUME_PITCH_MAX_DEG * Math.PI) / 180;
  return Math.max(-limit, Math.min(limit, radians));
}

/**
 * Подпись места: имя помещения, в котором стоит человек, или честное «вне
 * помещений». Отдельной функцией — её проверяет тест: строка, собранная в
 * обработчике кадра, не проверяется ничем.
 */
export function volumeWhere(project, scene, at) {
  const room = volumeRoomAt(scene, at);
  const found = room && room.roomId ? findRoom(project, room.roomId) : null;
  const place = found ? text("volume.inRoom", { name: found.name }) : strings.volume.outside;
  // **Над дырой — словом** (таск 209, G317). Пол у помещения сняли, человек
  // стоит над двусветным пространством, а падения в сборке нет вовсе: он
  // остаётся на своём этаже и идёт дальше. Молча это выглядело бы хождением по
  // воздуху, поэтому полоса «где я» говорит прямо. Сделать из этого падение —
  // отдельная работа: падать нужно **на нижний этаж**, то есть менять этаж под
  // ногами посреди шага.
  const hole = room && room.hasFloor === false ? " · " + strings.volume.noFloor : "";
  // Упёрлись носом в стену — об этом говорится словом, а не исправляется за
  // человека: в санузле 1,4 × 1,6 м кадр честно показывает сорок сантиметров
  // стены, и подсказать тут можно только выход — обзор.
  if (volumeFreeMm(scene.solids, at.x, at.y) < VOLUME_TIGHT_MM) {
    return place + hole + " · " + strings.volume.tight;
  }
  return place + hole;
}

/**
 * Место миникарты в поле (G212) или `null`, если показывать её негде.
 *
 * Левый нижний угол — слово заказчика. Пятая часть ширины поля, но не меньше
 * 110 и не больше 220 точек: мельче плана не разобрать, крупнее — накладка
 * начинает спорить с кадром. Высота идёт по пропорции чертежа и зажата третью
 * высоты поля — вытянутая вверх квартира иначе дала бы полосу во весь бок.
 *
 * **На узком или низком поле миникарты нет вовсе.** Это и есть ответ на «проверь,
 * что не загораживает вид»: накладка в треть кадра загораживает его по
 * определению, и честнее не показывать её, чем показывать поверх комнаты.
 *
 * `shown` — отметка «Показывать миникарту» из окна параметров (таск 181,
 * G273). Правило про размер поля она **не отменяет и не повторяет**: это
 * второй повод не показывать карту, а не второе правило о том, где она
 * помещается. Поэтому отметка стоит здесь, в единственном месте, которое
 * отвечает «есть ли карта» — её же спрашивают и рисование, и щелчок по карте, и
 * отступ столбика стойки. Заведи её в поле отдельно — и столбик встал бы над
 * картой, которой нет.
 *
 * `room` — **место под карту при сенсорной оснастке** (правка после сборки
 * сценариев): `{top, bottom}` в точках поля. Слова заказчика: «слева снизу
 * добавить джойстик поворота камеры». Левый нижний угол с этой правки отдан
 * джойстику взгляда, и карта поднимается в левый верхний — под угловые кнопки
 * (`top`) и не ниже кнопок стойки над джойстиком (`bottom`). Не влезает в
 * зазор — её нет: лёжа на телефоне поле низкое, и карта легла бы на кнопки.
 * `null` — мышь, и карта стоит, где стояла.
 */
export function volumeMinimapBox(box, bounds, shown = true, room = null) {
  if (shown === false) return null;
  if (!bounds || !(bounds.widthMm > 0) || !(bounds.heightMm > 0)) return null;
  if (box.width < 520 || box.height < 320) return null;
  const width = Math.max(110, Math.min(220, box.width * 0.2));
  const height = Math.max(70, Math.min(box.height * 0.3, (width * bounds.heightMm) / bounds.widthMm));
  if (!room) return { x: 14, y: box.height - height - 14, width, height };
  const top = Math.max(14, Number(room.top) || 0);
  const free = (Number.isFinite(room.bottom) ? room.bottom : box.height - 14) - top;
  if (free < 70) return null;
  return { x: 14, y: top, width, height: Math.min(height, free) };
}

/** Поля внутри миникарты: чертёж не прижимается к её кромке. */
const VOLUME_MINIMAP_PAD = 8;

/**
 * Мост между миникартой и чертежом: прямоугольник накладки и перевод
 * «миллиметр → точка поля».
 *
 * Одна мерка на двоих — на рисование карты и на попадание по ней (G270).
 * Считай их врозь, и щелчок однажды поедет мимо того места, которое человек
 * видел под курсором.
 */
export function volumeMinimapView(box, bounds, shown = true, room = null) {
  const place = volumeMinimapBox(box, bounds, shown, room);
  if (!place) return null;
  const zoom = Math.min(
    (place.width - VOLUME_MINIMAP_PAD * 2) / bounds.widthMm,
    (place.height - VOLUME_MINIMAP_PAD * 2) / bounds.heightMm,
  );
  return {
    place,
    zoom,
    offsetX: place.x + (place.width - bounds.widthMm * zoom) / 2 - bounds.minX * zoom,
    offsetY: place.y + (place.height - bounds.heightMm * zoom) / 2 - bounds.minY * zoom,
  };
}

// ——— общее место трёх режимов (G276, таск 178) ———————————————————————————
//
// «При переключении Схема - Чертёж - объём мы должны находиться в одном
// месте… центр схемы\чертежа это расположение камеры в объёме. Ну и учитывай
// что может попасть на стены и т.д. тогда сдвигай».
//
// Объём здесь — **ось переноса**, и это не вольность, а прямое чтение слов: в
// них место названо расположением камеры, а схема с чертежом — тем, что этому
// месту следует. Поэтому правил ровно два:
//
//   1. входим в объём — камера встаёт туда, где была середина того поля, с
//      которого пришли (схема или чертёж);
//   2. выходим из объёма — и схема, и чертёж встают серединой на человека.
//
// Схему объём правит сам: её вид лежит в состоянии приложения (`view`). Место
// при этом **одно на три режима** и лежит в `screenPlace.js` (таск 193, D59):
// объём его читает на входе и пишет на выходе, а переводом «середина поля ↔
// миллиметры чертежа» владеет тот же модуль — своего счёта здесь больше нет.
// Масштабом объём не владеет вовсе: камера приближения не знает, и у плана с
// чертежом оно остаётся тем, которое человек выбрал до ухода.
//
// **Где это неприменимо:** у схемы без калибровки (план не привязан к
// миллиметрам) моста между долями и миллиметрами нет вовсе — обе функции
// отвечают `null`, и перенос молча не делается. Так же молчит он и у схемы без
// подложки, где вид плана не значит ничего.

/**
 * Середина поля плана в миллиметрах чертежа. `null` — моста нет.
 *
 * Счёт один на всю сборку и лежит он в `screenPlace.js` (таск 193, D59): туда
 * же смотрят холст и память вида, и разойдись эти переводы — «пиксель в
 * пиксель» разъехался бы ровно на разницу между ними.
 */
export function volumePlanCentre(project, schemeId, box, view) {
  return screenPlacePlanRead(project, schemeId, box, view);
}

// Вид плана по месту считает `screenPlace.screenPlacePlanView` — и зовёт его
// сам план, когда читает чужую запись (D61). Своей руки, которая правила бы
// плану вид из объёма, больше нет: объём говорит только «вот где человек».

/**
 * Куда на чертеже показали щелчком по миникарте (G270). `null` — мимо карты.
 *
 * Слова заказчика: «В режиме от первого лица при клике курсором на миникарте
 * телепортируй туда». Карта показывает план сверху — значит и щелчок по ней
 * значит место на плане, а не направление взгляда: за дверь, в дальнюю
 * комнату, на другой конец коридора.
 *
 * Чистая и вынесена наружу ради теста: промах здесь — это «ткнул в кухню, а
 * оказался в ванной», и ловить его глазами дорого.
 */
export function volumeMinimapAt(box, bounds, at, shown = true, room = null) {
  const view = volumeMinimapView(box, bounds, shown, room);
  if (!view || !at) return null;
  const { place, zoom } = view;
  if (!(zoom > 0)) return null;
  if (at.x < place.x || at.x > place.x + place.width) return null;
  if (at.y < place.y || at.y > place.y + place.height) return null;
  return { x: (at.x - view.offsetX) / zoom, y: (at.y - view.offsetY) / zoom };
}

// ——— сенсорная оснастка: два джойстика и кнопки над ними ——————————————————
//
// Таск 163 (G242): «на интерфейсе для планшетов и смартфонов добавь кнопки
// прыжкак и присяда» — столбик стоял слева внизу, над миникартой.
//
// Правка после сборки сценариев переставила угол целиком. Слова заказчика:
// «слева снизу добавить джойстик поворота камеры что ты можно было
// одновременно двумя управлять для движения, а кнопку действия сделай не
// буквой Е, а иконкой и расположи справа сверху над джойстиком движения, и
// прыжок и присяд в таком порядке в строку над джойстиком поворота взгляда».
//
//   слева внизу  — джойстик взгляда, над ним строкой «Прыжок» и «Присесть»;
//   справа внизу — джойстик хода, над ним «Действие».
//
// Два джойстика — две руки: правый ведёт ноги (вперёд, назад, вбок), левый —
// голову. Поворачивал с таска 149 и правый (вбок значило «повернуться»), но с
// головой на левом это стало бы вторым рулём того же поворота, и правый
// отдал вбок шагу — как в играх на два стика.
//
// Места кнопок считает `volume.css` от мер площадки, а не этот файл: прежде
// столбик поднимался над миникартой (`volumeFieldBottom`), теперь карта
// уходит из угла сама (`volumeMinimapBox`, довод `room`), и считать на поле
// остаётся только её зазор.

// ——— смена вида кнопкой на поле (таски 165 и 166, G244 и G245) ——————————
//
// «а как перейти в режим от 1 лица на мобильном интерфейсе? сделай кнопку».
//
// Переключатель вида стоял только в колонке, а колонка на телефоне и планшете
// уезжает листом снизу: чтобы сменить вид, надо было открыть лист, найти блок
// «Объём», нажать и закрыть лист. Клавиши V на телефоне нет вовсе — с поля до
// вида не дотянуться.
//
// **Кнопка одна, а не две.** Два вида — это не два состояния, которые надо
// подсвечивать: от первого лица человек стоит в комнате, в обзоре смотрит на
// неё со стороны, и в каком он виде, видно по самому кадру вернее любой
// подсветки (миникарта и та появляется только в первом лице). Значит, кнопке
// остаётся сказать не «где ты», а **куда она ведёт** — и она называет тот вид,
// в который переведёт, тем же словом, каким вид назван в колонке. Правило не
// новое: так же устроена кнопка полного экрана — подпись говорит, что
// случится по нажатию, а не то, что есть сейчас.
//
// С таска 166 слово ушло в подсказку, а на кнопке стоит значок того же вида
// (G245: «сделай её небольшой и под кнопкой полноэкранного режима»). Сказанное
// выше от этого не изменилось: значок тоже говорит, куда кнопка ведёт, — и
// именно поэтому в первом лице на ней нарисована коробка, а не человек.
//
// Своего правила «какой вид следующий» у кнопки нет: `volumeViewSwitch` — одно
// место и для неё, и для клавиши V.

/** Куда ведёт кнопка смены вида: следующий вид, его имя и подсказка. */
export function volumeViewSwitch(view) {
  const next = view === "person" ? "around" : "person";
  const label = next === "person" ? strings.volume.viewPerson : strings.volume.viewAround;
  return { next, label, title: text("volume.viewSwitch", { name: label }) };
}

/**
 * С какого вида открывается «Объём» на этой странице (G29, таск 07 просмотра).
 *
 * Слова заказчика: «так же делай вид от 1 лица по умолчанию» — о просмотре. У
 * «Разметки» умолчание прежнее, обзором (таск 146: «показать заказчику»
 * начинается с общего вида, и инженер по общему виду сверяет разметку целиком).
 * У заказчика сверять нечего: он пришёл посмотреть свою квартиру изнутри, а
 * «где я» объясняет не рамка сверху, а то, что он стоит в комнате.
 *
 * Чужое слово — «Разметка»: род страницы читается из разметки, и опечатка в
 * ней не меняет того, с чего открывается режим у инженера.
 */
export function volumeViewStart(kind) {
  return kind === "view" ? "person" : "around";
}

/**
 * Открывать ли первый кадр всей схемой (`fit`).
 *
 * Правило таска 146 — «вход открывает объём всей схемой» — обязано молчать в
 * двух случаях. Первый прежний: взгляд помнят (таск 227), и показывать вместо
 * него общий вид — значит забыть то, что человек просил запомнить. Второй — от
 * этого таска: вид открылся первым лицом, и `fit` вернул бы обзор силой, то
 * есть отнял бы умолчание просмотра у первого же кадра.
 */
export function volumeFitsOnArrive({ empty, looked, view }) {
  return !empty && !looked && view === "around";
}

// ——— сенсорное управление (таск 149) ——————————————————————————————————
//
// «Нужно планшетное управление, если зашли с планшета или смартфона».
// Заказчик смотрит с восьмидюймового.
//
// Разложено так: **палец по полю вертит головой** (это уже умеет перетаскивание
// мыши — события указателя одни и те же, и трогать его не пришлось), а ходит
// **площадка в углу поля**: вверх-вниз — шаг вперёд и назад, влево-вправо —
// шаг вбок. Поворотом влево-вправо было до правки после сборки сценариев, а
// поворачивает теперь вторая площадка — джойстик взгляда в левом углу.
//
// Почему было «поворот», а не шаг боком, как у A и D: одного пальца должно было
// хватать на всё — ходьба без поворота это ходьба в стену. С джойстиком
// взгляда пальцев стало два, и довод кончился: поворот («ходьба и поворот
// пальцем» в критериях приёмки) остался — левой площадкой и пальцем по полю, —
// а правая получила шаг вбок, как A и D.
//
// Площадка стоит **справа внизу**, хотя в играх ход обычно под левым большим
// пальцем. Причина простая: левый нижний угол отдан миникарте прямым словом
// заказчика (G212), и двигать её ради привычки нельзя. Поворот при этом
// остаётся у любого пальца на любом месте поля, так что левая рука без дела не
// остаётся.
//
// **С жестами холста не дерётся** нигде: окно — своя точка монтирования со
// своим `touch-action: none`, панорама и щипок плана живут на `#canvas-host`
// под затемнением диалога и событий не видят вовсе. А внутри окна два жеста
// разведены по месту: начавшееся на площадке касание поворотом не становится
// никогда — площадка забирает указатель себе.

/** Мёртвая зона площадки: доля радиуса, в которой палец ещё стоит на месте. */
export const VOLUME_PAD_DEAD = 0.18;

/**
 * Куда ведёт палец на площадке ходьбы: `{forward, side}` от −1 до 1 — вперёд
 * и вбок. Вбок значит шаг, а не поворот: поворачивает свайп правой половиной
 * поля (`volumeTouchLook`).
 *
 * Величина растёт от края мёртвой зоны к краю площадки: тронул слегка — идёшь
 * шагом, увёл до края — бежишь. Дальше края не считается — палец, уехавший за
 * площадку, значит то же, что палец на её краю.
 */
export function volumePadVector(dx, dy, radius) {
  const reach = radius > 0 ? radius : 1;
  const dead = reach * VOLUME_PAD_DEAD;
  const length = Math.hypot(dx, dy);
  if (!(length > dead)) return { forward: 0, side: 0 };
  const power = Math.min(1, (length - dead) / (reach - dead)) / length;
  return { forward: -dy * power, side: dx * power };
}

// ——— пальцем, как в мобильных шутерах (правка после сборки сценариев) ————————
//
// Слова заказчика: «изучи информацию как управление делают в играх от первого
// лица на сенсорных экранах, в шутерах и т.д. и давай сделаем такое… сделай
// хорошо и удобно, как стандарт в отрасли», и следом: «Да, Джойстики можно
// плавающие, это норм».
//
// Стандарт отрасли (Modern Combat, PUBG Mobile, Call of Duty: Mobile,
// Fortnite) — и ровно так устроено поле:
//
//   — **левая половина — ход**: джойстик **плавающий**, он появляется там, где
//     лёг палец, а не ждёт в углу; увёл палец за край круга — круг едет следом.
//     Увёл до края — бег, бег отдельной кнопкой не нужен;
//   — **правая половина — взгляд свайпом**: голова поворачивается ровно на
//     столько, на сколько сдвинулся палец (`VOLUME_TOUCH_LOOK_DEG_PX` на
//     точку, чувствительность — в опциях). Джойстика взгляда нет: держать палец
//     на месте и ждать, пока голова довернётся, — это и было неудобно;
//   — **кнопки — под правым пальцем**, дугой: «Действие» крупно в углу, над
//     ним «Прыжок», слева «Присесть»;
//   — **касание без сдвига** — нажатие: дверь, устройство, перенос по
//     миникарте, как щелчок мышью.

/** Радиус плавающего джойстика хода, точек: от середины круга до края. */
export const VOLUME_STICK_RADIUS = 56;
/** С какой доли хода начинается бег: увёл до края — бежишь. */
export const VOLUME_STICK_RUN = 0.9;
/** Отступ следа джойстика хода от левого и нижнего края поля — та же мера в `volume.css`. */
export const VOLUME_STICK_EDGE_PX = 24;
/** Сколько точек пальцу можно уехать, чтобы касание осталось нажатием. */
export const VOLUME_TAP_SLOP_PX = 10;

/**
 * **Плотность холста «Объёма» — не больше двух точек на точку стиля**
 * (правка после сборки сценариев: «мобильные девайсы слабее заметно и уже
 * начинают подлагивать»).
 *
 * У телефона плотность экрана — три, и холст во весь экран — девять точек на
 * каждую: почти три миллиона, и каждую кадр красит по нескольку раз (пол,
 * пятна ламп поверх него, вещь поверх пятна). Замер стенда «Объёма» на
 * телефонном поле 844 × 390 с мебелью и лампами: заливка кадра при плотности
 * три — 13 мс, при двух — 7,7. Кадр «Объёма» — ровные многоугольники без
 * мелкого рисунка и текста: разницы между двумя и тремя на нём не видно, а
 * цену видно.
 */
export const VOLUME_RATIO_MAX = 2;

/** Плотность холста по плотности экрана: `VOLUME_RATIO_MAX` сверху, единица без ответа. */
export function volumeRatio(devicePixelRatio, cap = VOLUME_RATIO_MAX) {
  const ratio = Number(devicePixelRatio);
  const limit = Number(cap);
  return ratio > 0 ? Math.min(limit > 0 ? limit : VOLUME_RATIO_MAX, ratio) : 1;
}

// ——— плотность на ходу (правка без автопилота, 2026-10-25) ———
//
// Узкое место кадра — заливка, и она растёт с площадью холста: при плотности
// два точек вчетверо больше, чем при единице (стенд: 4,8 мс против 1,9 на
// квартире с мебелью, `npm run bench:browser`). Пока камера движется, глаз
// мелочи не видит, а рывки — видит. Поэтому **пальцем на ходу** холст рисуется
// плотностью `VOLUME_MOTION_RATIO`, а встал — через `VOLUME_MOTION_SETTLE_MS`
// кадр перерисовывается во всю плотность. «На ходу» — камера сдвинулась с
// прошлого кадра, и тот был не раньше `VOLUME_MOTION_GAP_MS`: разгорающаяся
// лампа и бегущие часы кадры заказывают, но камера стоит — они идут чётко.
// Мышью и клавишами плотность не трогается: на компьютере запас есть.

/** Плотность холста на ходу пальцем. */
export const VOLUME_MOTION_RATIO = 1;
/** Кадр позже прошлого на столько — уже не ход, а новое движение с места, мс. */
export const VOLUME_MOTION_GAP_MS = 150;
/**
 * Сколько стоять, чтобы поле считалось вставшим, мс.
 *
 * Спрашивают её двое, и это одна мерка нарочно: по ней кадр перерисовывается
 * чётким и по ней же поле считается простаивающим, когда готовит память пачки
 * этажей (таск 285, `fallWarmTick`). Второго числа «сколько стоять» у поля быть
 * не должно — разойдись они, у вопроса «поле стоит?» стало бы два ответа.
 */
export const VOLUME_MOTION_SETTLE_MS = 160;

/** Плотность кадра: `full` — по экрану (`volumeRatio`), на ходу пальцем — не больше `VOLUME_MOTION_RATIO`. */
export function volumeMotionRatio(full, { moving = false, touch = false } = {}) {
  const ratio = Number(full) > 0 ? Number(full) : 1;
  return moving && touch ? Math.min(ratio, Math.max(VOLUME_MOTION_RATIO, 1)) : ratio;
}
/** Взгляд свайпом: градусов на точку при средней чувствительности. */
export const VOLUME_TOUCH_LOOK_DEG_PX = 0.22;

/** Какой половине поля принадлежит касание: левая — ход, правая — взгляд. */
export function volumeTouchZone(x, width) {
  return Number(x) < (Number(width) || 0) / 2 ? "move" : "look";
}

/**
 * Плавающий джойстик: `{base, dx, dy}` — середина круга и сдвиг пальца от неё.
 * Палец ушёл дальше круга — середина едет за ним, и палец остаётся на краю:
 * так джойстик не «теряет» руку, ушедшую в сторону.
 */
export function volumeStickFollow(base, finger, radius) {
  const reach = radius > 0 ? radius : 1;
  let bx = base.x;
  let by = base.y;
  let dx = finger.x - bx;
  let dy = finger.y - by;
  const length = Math.hypot(dx, dy);
  if (length > reach) {
    const over = (length - reach) / length;
    bx += dx * over;
    by += dy * over;
    dx = finger.x - bx;
    dy = finger.y - by;
  }
  return { base: { x: bx, y: by }, dx, dy };
}

/**
 * Поворот взгляда свайпом: `{yaw, pitch}` в радианах — сдвиг пальца на
 * градусы на точку и чувствительность. Палец вверх — взгляд вверх;
 * `invert` — наоборот, как у самолётных настроек.
 */
export function volumeTouchLook(dx, dy, sensitivity = 1, invert = false) {
  const perPixel = (VOLUME_TOUCH_LOOK_DEG_PX * (Number(sensitivity) || 1) * Math.PI) / 180;
  return { yaw: (Number(dx) || 0) * perPixel, pitch: (Number(dy) || 0) * perPixel * (invert ? 1 : -1) };
}

/**
 * Похоже ли, что сюда зашли пальцем. Это только **первая** догадка, по которой
 * площадка видна сразу: настоящий ответ даёт первое касание (`pointerType`), и
 * мышь площадки не увидит никогда.
 */
export function volumeTouchLikely() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(pointer: coarse)").matches;
  } catch (error) {
    return false;
  }
}

/**
 * Мыши у устройства нет вовсе: грубое указание и наведения не бывает
 * (`hover: none`) — телефон и планшет. В отличие от `volumeTouchLikely` это не
 * догадка о том, чем **сейчас** трогают поле, а мерка самого устройства, и
 * первое касание её не отменяет.
 *
 * Нужна подсказке (ревью ветки, F1): обещать на телефоне захват курсора и
 * клавиши нельзя ни до первого касания, ни после случайного события мыши —
 * воспользоваться этим там нечем.
 */
export function volumeTouchOnly() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  } catch (error) {
    return false;
  }
}

/**
 * Сколько неразмещённых меток окно называет по имени, прежде чем сказать «и
 * ещё». Мера не своя: это та же строка под тем же полем, что и перечень
 * нарисованных запасным габаритом, и живёт она в одном месте
 * (`markSpare.MARK_LIST_SHOWN`) — иначе два списка под одним полем однажды
 * оборвались бы по-разному.
 */
export const VOLUME_UNPLACED_SHOWN = MARK_LIST_SHOWN;

/** Почему вещь не встала в объём — словом. */
export function volumeUnplacedReason(reason) {
  if (reason === VOLUME_MARK_NO_SIZE) return strings.volume.unplacedNoSize;
  if (reason === VOLUME_MARK_NO_POINT) return strings.volume.unplacedNoPoint;
  return strings.volume.unplacedNoPlace;
}

/**
 * Строка «не размещены» (таск 148).
 *
 * Заказчик решил прямо: метке, у которой нет ни привязки, ни высоты, места не
 * выдумывать — но и терять её молча нельзя. Поэтому список стоит под полем,
 * зовёт метки по обозначению и у каждой называет причину: по ней видно, чего
 * не хватает объекту, а не сборке. Длинный список обрывается — все обозначения
 * остаются в подсказке строки, а не выталкивают поле за край окна.
 *
 * Чистая и вынесена наружу: строку, собранную в обработчике кадра, не проверяет
 * ничто.
 */
export function volumeUnplacedLine(unplaced) {
  const list = unplaced || [];
  if (list.length === 0) return "";
  return text("volume.unplaced", { count: list.length, list: volumeNamedList(list, unplacedName, "volume.unplacedMore") });
}

/** Все неразмещённые по обозначениям — в подсказку строки, когда их много. */
export function volumeUnplacedTitle(unplaced) {
  const list = unplaced || [];
  if (list.length <= VOLUME_UNPLACED_SHOWN) return "";
  return list.map(unplacedName).join(", ");
}

/** Одна неразмещённая вещь: обозначение и причина. */
function unplacedName(item) {
  return text("volume.unplacedItem", { label: item.label, reason: volumeUnplacedReason(item.reason) });
}

/**
 * Перечень, который не выталкивает поле за край окна. Правило и мера — общие
 * (`markSpare.markNamedList`): под полем объёма стоят два списка — неразмещённые
 * и нарисованные запасным габаритом, — и обрываться они обязаны одинаково.
 */
function volumeNamedList(list, name, moreKey) {
  return markNamedList(list, name, moreKey);
}

/**
 * Строка про двери (G207, G210): сколько открыто и что с ними делают клавиши.
 *
 * Чистая и вынесена наружу по той же причине, что `volumeUnplacedLine`: строку,
 * собранную в обработчике кадра, не проверяет ничто. Дверей в схеме нет вовсе —
 * и строки нет: клавиша, которой нечего открывать, в подсказке лишняя.
 */
/**
 * Строка про шторы (G332) — рядом с дверной и по её образцу.
 *
 * **Шторы нет в `R`, и это решение.** `R` названа требованием G210 словами «все
 * двери», у неё свой счётчик в плашке и своя кнопка «Все двери»; сложи в неё
 * шторы — и число в плашке начнёт говорить о двух разных вещах. Штора при этом
 * не проём чертежа, а **метка** с тюлевым телом, и открывается она там же, где
 * выделяется: клик или `E` по тому, на что смотришь (G214). Захочет заказчик
 * один взмах на всё — это вторая кнопка и второй счётчик, а не смешение этих.
 *
 * Пустой список — строки нет вовсе: на схеме без штор обещать нечего, и
 * картинка у того, у кого их нет, не меняется ни словом.
 */
export function volumeSheerLine(sheers, open, aimed, touching) {
  const list = sheers || [];
  if (list.length === 0) return "";
  const count = list.filter((id) => open.has(id)).length;
  const state = text("volume.sheers", { open: count, count: list.length });
  // Пальцем клавиши E нет вовсе (таск 149): штора открывается касанием по ней,
  // ровно как дверь.
  if (touching) return state + " " + strings.volume.sheerTouch;
  return aimed ? state + " " + strings.volume.sheerAimed : state + " " + strings.volume.sheerKeys;
}

export function volumeDoorLine(doors, open, aimed, touching) {
  const list = doors || [];
  if (list.length === 0) return "";
  // Под прицелом окно, а не дверь: о дверях — счётом, без «этой двери».
  if (aimed && !list.includes(aimed)) aimed = null;
  const count = list.filter((id) => open.has(id)).length;
  const state = text("volume.doors", { open: count, count: list.length });
  // Пальцем клавиши E нет вовсе (таск 149), и обещать её значило бы оставить
  // планшет с закрытыми дверями: там дверь открывается касанием по ней.
  if (touching) return state + " " + strings.volume.doorTouch;
  return aimed ? state + " " + strings.volume.doorAimed : state + " " + strings.volume.doorKeys;
}

/**
 * Строка про окна со створкой (правка без автопилота, 2026-10-25): сколько
 * распахнуто и чем их открывают — как у дверей, только без «все разом».
 */
export function volumeWindowLine(windows, open, aimed, touching) {
  const list = windows || [];
  if (list.length === 0) return "";
  const count = list.filter((id) => open.has(id)).length;
  const state = text("volume.windows", { open: count, count: list.length });
  if (touching) return state + " " + strings.volume.windowTouch;
  return aimed && list.includes(aimed) ? state + " " + strings.volume.windowAimed : state + " " + strings.volume.windowKeys;
}

/**
 * Строка про шкафы со створками (правка без автопилота, 2026-11-20): сколько
 * открыто и чем их открывают — как у окон.
 */
export function volumeCupboardLine(cupboards, open, aimed, touching) {
  const list = cupboards || [];
  if (list.length === 0) return "";
  const count = list.filter((id) => open.has(id)).length;
  const state = text("volume.cupboards", { open: count, count: list.length });
  if (touching) return state + " " + strings.volume.cupboardTouch;
  return aimed && list.includes(aimed) ? state + " " + strings.volume.cupboardAimed : state + " " + strings.volume.cupboardKeys;
}

/**
 * Какие лампы зажигает открытый шкаф (правка 2026-11-20, «подсветку в них
 * реализуй»): метки внутри его габарита (`volumeCupboardMarks`), у которых
 * есть лампа. Ответ — `[{markId, service}]` по **ведущим** меткам: четыре
 * точки одного обозначения — один аксессуар. Чистая: окно только шлёт дому
 * «включи» и «выключи» по этому списку.
 */
export function volumeCupboardLamps(project, schemeId, objectId, fallbackHeightMm) {
  const object = schemeObjectsOnScheme(project, schemeId).find((item) => item.id === objectId);
  if (!object) return [];
  const seen = new Set();
  const out = [];
  for (const markId of volumeCupboardMarks(project, schemeId, object, fallbackHeightMm)) {
    const accessory = markAccessory(project, markId);
    if (!accessory || seen.has(accessory.markId)) continue;
    const service = accessory.services.findIndex((item) => item.type === "Lightbulb");
    if (service < 0) continue;
    seen.add(accessory.markId);
    out.push({ markId: accessory.markId, service });
  }
  return out;
}

/**
 * Текст подсказки окна (G218) — весь, одной строкой.
 *
 * Собирается из того же, из чего собирался в строке под полем: вид говорит про
 * свои клавиши, мышь — про захват, палец — про площадку и щипок, дальше про
 * выделение, прицел, двери и лестницу под рукой. Переезд в плашку ничего из
 * этого не отменил.
 *
 * Чистая и вынесена наружу: текст, собранный внутри обработчика, не проверяет
 * ничто, а подсказка — единственное место, где в окне написано, что делают
 * клавиши.
 */
export function volumeHintText(state) {
  if (state.empty) return strings.volume.emptyHint;
  // Линейка (таск 237) — первой строкой, перед рассказом про ходьбу и двери:
  // пока она включена, щелчок ставит концы отрезка, а не открывает дверь и не
  // выделяет вещь. Остальное остаётся: ходить, смотреть и летать линейка не
  // мешает, и строки про это по-прежнему нужны.
  const parts = [];
  if (state.measuring) parts.push(strings.measure.hintVolume);
  // Клавиши и мышь — только там, где они есть (ревью ветки, F1). Пальцем про
  // них рассказывать нечем: ни W A S D, ни колеса, ни «клик по полу» на
  // телефоне нет, а всё, что делает палец, говорит одна строка `hintTouch` —
  // ход джойстиком, взгляд свайпом, кнопки, щипок в обзоре, смена вида. До
  // ремонта ветки подсказка начиналась с мыши и клавиш и на телефоне:
  // 1 200 знаков, из которых больше половины не про его руки.
  if (!state.touching) parts.push(state.view === "person" ? strings.volume.hintPerson : strings.volume.hintAround);
  // Подсказка **меняется по виду**, а не дописывается (правило таска 192,
  // G292): человеку в первом лице не пишут про полёт, летящему в обзоре — про
  // прыжок, а снявший столкновения не должен читать «сквозь стены нельзя».
  if (state.view === "person") {
    if (!state.touching) parts.push(strings.volume.hintStance);
    parts.push(state.ghost ? strings.volume.hintGhost : strings.volume.hintWalls);
    // Пальцем миникарта уходит из левого нижнего угла наверх — угол занял
    // джойстик взгляда (правка после сборки сценариев).
    parts.push(state.touching ? strings.volume.hintMinimapTouch : strings.volume.hintMinimap);
  } else if (!state.touching) {
    // Про отметку «Проходить сквозь стены» в обзоре не говорится вовсе: там
    // сквозь стены летают всегда, и галка ничего не меняет (таск 200, G304).
    parts.push(strings.volume.hintAroundFly);
  }
  // Пальцем про захват мыши говорить нечего: мыши нет (таск 149).
  if (state.touching) parts.push(strings.volume.hintTouch);
  else parts.push(state.locked ? strings.volume.hintLocked : strings.volume.hintGrab);
  parts.push(strings.volume.pickHint);
  // Про клавиши каналов — только когда они под рукой: у одноклавишного
  // выключателя и у розетки эта строка была бы шумом (таск 177, G274).
  if (state.keys) parts.push(strings.volume.channelHint);
  // Про прицел — там же, где он показан: пальцем его нет, в обзоре нет.
  if (state.aim) parts.push(strings.volume.aimHint);
  // Дом идёт (таск 09 сценариев): то, что делают E, щелчок и «Действие» с
  // устройствами. Пальцем — про кнопку «Действие», мышью — про E и щелчок.
  if (state.home) parts.push(state.touching ? strings.volume.homeTouchHint : strings.volume.homeHint);
  parts.push(volumeDoorLine(state.doors, state.open, state.aimedDoor, state.touching));
  parts.push(volumeWindowLine(state.windows, state.open, state.aimedDoor, state.touching));
  parts.push(volumeCupboardLine(state.cupboards, state.open, state.aimedDoor, state.touching));
  parts.push(volumeSheerLine(state.sheers, state.openSheers || new Set(), state.aimedSheer, state.touching));
  // Про этажи — последней: лестница под рукой есть далеко не всегда, а когда
  // есть, это самое новое в строке. Там же и возврат (G216).
  // `hints` — говорить ли слова, обращённые к тому, кто объект правит (умение
  // `editHints`): «этаж задаётся карандашом в строке списка схем» — не к
  // заказчику.
  parts.push(volumeFloorAction(state.stair, state.floors, state.back, { hints: state.hints }).hint);
  return parts.filter((part) => part !== "").join(" ");
}

/**
 * Как назвать схему, на которую зовёт возврат: этажом, если он задан, иначе
 * именем. Винительный падеж один на кнопку и на уведомление — «вернуться на
 * этаж 1», «вернуться на схему „План“».
 */
export function volumeFloorName(where) {
  if (!where) return "";
  return where.floor === null || where.floor === undefined
    ? text("volume.floorNamed", { name: where.name })
    : text("volume.floorNumber", { floor: where.floor });
}

/**
 * **Каким словом назвать то, у чего стоят** — лестницей или лифтом (таск 224).
 *
 * Окно перехода и его механика **одни на обоих** (G316, слова заказчика:
 * «сделай что бы она одна была»), и второго пути здесь нет: меняется
 * существительное, а не правило. Падеж берётся по месту подстановки — «рядом
 * лестница», но «вышли у лестницы».
 *
 * Все четыре марша и выход с лестницы — «лестница»: для того, кто идёт, они
 * одно и то же, а вид марша виден глазами.
 */
export function volumeFloorWord(key, at = false) {
  const lift = key === SCHEME_LIFT_KEY;
  if (at) return lift ? strings.volume.liftWordAt : strings.volume.stairWordAt;
  return lift ? strings.volume.liftWord : strings.volume.stairWord;
}

/**
 * Что окно предлагает сделать с этажами: подняться по лестнице под рукой или
 * вернуться туда, откуда пришёл (G216).
 *
 * **Один ответ на кнопку и на подсказку.** Раньше кнопка и строка считались
 * врозь, и разойтись они могли молча; теперь это одно правило, и проверяется
 * оно тестом.
 *
 * Разбор:
 *
 *   - **лестница под рукой** — её вопрос, как в таске 149; этажей не задано ни
 *     у одной схемы — кнопки нет, но строка об этом говорит прямо: человек
 *     видит нарисованную лестницу, и молчание он прочтёт как поломку;
 *   - **лестницы нет, а пришли мы сюда переходом** — возврат. Это и есть
 *     тупик, который назвал исполнитель таска 149: подняться на этаж, где
 *     лестница не нарисована, можно, а вернуться было нечем — кнопка живёт
 *     рядом с лестницей, а её там нет. Лестницы ему не выдумывают: возврат идёт
 *     по той же, по которой поднялись;
 *   - **ни того, ни другого** — молчание: предлагать нечего.
 *
 * Возврат не привязан ни к месту, ни к виду, и это нарочно. Кнопка «Этаж»
 * живёт рядом с лестницей, потому что лестница — вещь на чертеже, к ней
 * подходят. У возврата вещи нет: он про дорогу, по которой пришли. Привяжи его
 * к точке прихода — и человек, отошедший на три шага, снова в тупике, ровно в
 * том, который чинят.
 */
export function volumeFloorAction(stair, options, back, opts = {}) {
  if (stair) {
    const what = volumeFloorWord(stair.key);
    if (!options || options.length === 0) {
      // «Этаж задаётся в свойствах схемы — карандаш в строке списка схем» —
      // ответ тому, кто объект чертит. Карандаша у заказчика нет, и звать его
      // к нему нельзя (ревью ветки, F1): строки просто нет.
      const hint = opts.hints === false ? "" : text("volume.stairNoFloors", { what });
      return { kind: "none", label: "", title: "", hint };
    }
    return {
      kind: "stair",
      label: strings.volume.stairButton,
      title: strings.volume.stairButtonHint,
      hint: text("volume.stairNear", { what }),
    };
  }
  if (back) {
    return {
      kind: "back",
      label: text("volume.backButton", { where: volumeFloorName(back) }),
      title: strings.volume.backButtonHint,
      hint: strings.volume.backLine,
    };
  }
  return { kind: "none", label: "", title: "", hint: "" };
}

/**
 * Клавиатура принадлежит полю ввода, а не окну.
 *
 * Правило то же, что у диалогов (`uiDialogDepth`): у кого фокус, того и
 * клавиши. Своих полей у окна сейчас нет — его клавиши ловятся на `document` и
 * держатся глубиной диалога. Но объём переезжает на главный экран рядом с
 * панелями, где полей вдоволь: без этой проверки «W» в имени помещения увёл бы
 * человека на шаг вперёд.
 *
 * **Сам предикат — общий на три поверхности** (`uiFieldTarget`, находка 10
 * разбора механик): своих было три, и расходились они на галочке. Здесь
 * остаётся имя — его зовут клавиши окна и его проверяет тест, — а правило
 * одно. Галочка полем не считается: «W» при фокусе на ней ходит, а пробел
 * у неё отбирается отдельно и нарочно (`preventDefault` на нажатии **и** на
 * отпускании).
 */
export function volumeTypingTarget(node) {
  return uiFieldTarget(node);
}

/** Заголовок окна: с номером этажа, если он у схемы задан. */
export function volumeTitle(name, floor) {
  if (floor === null || floor === undefined) return text("volume.title", { name });
  return text("volume.titleFloor", { name, floor });
}

/**
 * Строка сводки про стопку этажей (таск 202): сколько их в кадре и который
 * ваш. Пусто — в кадре один этаж, и говорить нечего.
 *
 * Числа стен, проёмов, помещений и меток в сводке — **про свой этаж**: сцена
 * стопки остаётся сценой открытой схемы, и складывать их по этажам значило бы
 * соврать про то, что человек видит в списке меток справа.
 */
export function volumeStackLine(scene, plan) {
  if (!scene || !scene.stackMm || !plan) return "";
  return text("volume.countsFloors", {
    count: scene.stackMm.count,
    numbers: plan.floors.map((item) => item.floor).join(", "),
    floor: plan.floor,
  });
}

/**
 * Строки про то, чего в сцене не хватает. Порядок — порядок важности.
 *
 * `opts.hints === false` — страница, где объект не правят (умение `editHints`):
 * строк нет вовсе. Все три отвечают тому, кто чертит: «обведите комнаты»,
 * «задайте высоту в мастерской чертежа», «нужны масштаб плана и привязка
 * начала координат». У заказчика ни мастерской, ни калибровки нет, а объект он
 * видит таким, каким его отдали (ревью ветки, F1).
 */
export function volumeNotes(scene, opts = {}) {
  if (opts.hints === false) return [];
  const lines = [];
  for (const note of scene.notes || []) {
    if (note === "noRooms") lines.push(strings.volume.noRooms);
    if (note === "noBridge") lines.push(strings.volume.noBridge);
    // Число берётся у сцены, а не у константы (таск 228): высота, которую не
    // задали, выводится из того, что стоит на схеме, и бывает выше умолчания.
    // Константа в строке соврала бы ровно там, где объём и так рисует выше, —
    // и снова разошлась бы с полосой развёртки, которая выводит то же число.
    if (note === "noHeight") {
      lines.push(text("volume.noHeight", { height: scene.heightMm || WALL_HEIGHT_FALLBACK_MM }));
    }
  }
  return lines;
}

/**
 * Собрать объём на основном экране (таск 153).
 *
 * Окна у объёма больше нет: поле занимает основной экран, вид, этаж, «Вся
 * схема», снимок и двери стоят в верхнем блоке левой колонки, а правая колонка
 * показывает **тот же список меток, что и схема** — выделение у них общее и
 * всегда было общим. Полноэкранный показ даёт кнопка «Во весь экран» над полем,
 * общая на все три режима.
 *
 * Поверхность **живёт дальше, когда режим сменили**: она только гаснет
 * (`visibility` в стилях). Поэтому человек, вернувшийся в «Объём», стоит там,
 * где стоял, с теми же открытыми дверями и на том же этаже — в объект при этом
 * по-прежнему не попадает ничего (G68).
 */
// ——— имитация умного дома (таск 09 сценариев) ————————————————————————————
//
// Слова заказчика: «А так же есть 3д визуализация (Объем), где есть наглядное
// представление этих объектов» и «в Объёме по умолчанию включён, но в
// параметрах Объёма можно отключить. Да, давай пока не физический свет».
//
// Дом в «Объёме» — **тот же дом**, что в «Схеме»: одна имитация на сеанс
// (`simulation.js`), одно правило «что рисовать» (`simLiveOf`), один щелчок и
// одна карточка (`panels/deviceCard.js`). Своего здесь — только то, что есть у
// «Объёма» и нет у плана: свечение тел и свет комнаты (`volumeLiveLight`),
// шторы по позиции, ходьба, которая будит датчики, и двери, которые двигают
// датчик открытия. В объект не пишется ничего (G68): живое состояние —
// зеркало имитации и память браузера.
//
// Ниже — чистые правила; провода — внутри `createVolume`.

/**
 * Состояние дома для кадра: `Map<markId, {on, level, alert, open, pressedAt,
 * kind, roomId}>` — `simLive` объекта, к которому приписан вид знака и
 * помещение метки (`deviceLiveKinds` — один на «Схему», мини-план и «Объём»).
 */
export function volumeSimLive(project, live) {
  const out = new Map();
  if (!project || !live) return out;
  const meta = deviceLiveKinds(project);
  for (const [markId, item] of live) {
    const own = meta.get(markId);
    if (own) out.set(markId, { ...item, kind: own.kind, roomId: own.roomId });
  }
  return out;
}

/**
 * Позиции штор сцены по состоянию дома: `Map<markId, 0…1>` — только у штор,
 * которые в доме и есть шторы (`WindowCovering`). Штора без аксессуара позиции
 * не получает и открывается своей памятью, как до имитации.
 */
export function volumeSimCurtains(scene, live) {
  const out = new Map();
  if (!scene || !live) return out;
  for (const id of scene.sheers || []) {
    const item = live.get(id);
    if (item && item.kind === "curtain") out.set(id, Math.max(0, Math.min(1, Number(item.open) || 0)));
  }
  return out;
}

/**
 * Где человек — для датчиков движения и присутствия (история 2.8): помещение
 * объекта, в чьём контуре он стоит, списком; на улице и в контуре без
 * помещения — пустой список.
 */
export function volumeSimRooms(scene, at) {
  if (!scene || !at) return [];
  const room = volumeRoomAt(scene, at);
  return room && room.roomId ? [room.roomId] : [];
}

/**
 * Что делают `E` и щелчок по метке при запущенном доме (истории 2.5–2.7):
 *   `{kind: "press", index}` — привязанная клавиша: одиночное сразу;
 *   `{kind: "hold", index}` — отвязанная клавиша или отдельная кнопка: нажатие
 *     распознаётся (`devicePresserOf`) — одиночное, двойное, долгое;
 *   `{kind: "toggle"}` — свет, штора, телевизор, розетка;
 *   `{kind: "sensor", service}` — датчик срабатывает;
 *   `{kind: "none"}` — щёлкать нечем (или мимо клавиши многоклавишного).
 * `channel` — клавиша под рукой (`volumeChannelAt`), `null` — мимо клавиш.
 */
export function volumeSimAction(accessory, channel) {
  const plan = deviceClickPlan(accessory);
  let key = null;
  if (plan.kind === "key") key = plan.key;
  else if (plan.kind === "keys") key = plan.keys.find((item) => item.channel === channel) || null;
  if (key) return { kind: key.detect ? "hold" : "press", index: key.index };
  if (plan.kind === "sensor") return { kind: "sensor", service: plan.service };
  if (plan.kind === "toggle") return { kind: "toggle" };
  return { kind: "none" };
}

/** Зазор между карточкой метки и кнопками поля, и меньшие её мерки (G21). */
export const VOLUME_CARD_GAP = 10;
export const VOLUME_CARD_MIN_WIDTH = 240;
export const VOLUME_CARD_MIN_HEIGHT = 96;

/**
 * **Где встать карточке метки, когда на поле сенсорная оснастка** (таск 09
 * сценариев, G21, история 8.6). Слова заказчика: «при выделении метки её
 * плашка заползает под кнопки управления, как-то не хорошо».
 *
 * `box` — поле, `controls` — прямоугольники кнопок в точках поля (столбик
 * стойки с «Действием», площадка ходьбы), `top` — где кончается верхний ряд
 * угловых кнопок. Ответ — отступы карточки от краёв поля `{left, right,
 * bottom, maxHeight}`, или `null`, если оснастки нет и карточка стоит, как
 * стояла.
 *
 * Правило одно на обе ориентации: карточка встаёт **между** столбиками внизу,
 * если там хватает ширины (лёжа), а иначе — **над** ними во всю ширину
 * (стоя). Высота — что осталось до верхнего ряда; длинная карточка листается
 * своим телом.
 */
export function volumeCardPlace(box, controls, top = 0) {
  const list = (controls || []).filter((rect) => rect && rect.right > rect.left && rect.bottom > rect.top);
  if (!box || list.length === 0) return null;
  const gap = VOLUME_CARD_GAP;
  const middle = box.width / 2;
  let leftEdge = gap;
  let rightEdge = gap;
  for (const rect of list) {
    if ((rect.left + rect.right) / 2 < middle) leftEdge = Math.max(leftEdge, rect.right + gap);
    else rightEdge = Math.max(rightEdge, box.width - rect.left + gap);
  }
  const between = box.width - leftEdge - rightEdge;
  const roof = Math.max(0, Number(top) || 0) + gap;
  if (between >= VOLUME_CARD_MIN_WIDTH) {
    const maxHeight = Math.max(VOLUME_CARD_MIN_HEIGHT, box.height - gap - roof);
    return { left: leftEdge, right: rightEdge, bottom: gap, maxHeight };
  }
  const highest = Math.min(...list.map((rect) => rect.top));
  const bottom = box.height - highest + gap;
  const maxHeight = Math.max(VOLUME_CARD_MIN_HEIGHT, box.height - bottom - roof);
  return { left: gap, right: gap, bottom, maxHeight };
}

/**
 * Какие шторы открыть в доме по прежней памяти показа (история 2.14: «прежняя
 * память открытых дверей и штор читается»): дом здесь ещё не запускали
 * (`known` — в памяти браузера нет его записи), а штора в памяти открыта и в
 * доме она штора. Дом, который себя помнит, старше памяти показа.
 */
export function volumeSimSeed(sheers, memory, curtains, known) {
  if (known || !memory) return [];
  return (sheers || []).filter((id) => memory.has(id) && curtains.has(id));
}

// Вкладки колонки «Объёма». Слова заказчика: «Вид / Сцена / Показ / Дом»;
// группы параметров разложены по ним, чтобы не листать одну свалку. Вкладок
// нет в окне параметров и на узкой раскладке — там окно одно и те же группы.
const VOLUME_TABS = Object.freeze(["view", "scene", "show", "home"]);
const VOLUME_TAB_GROUPS = Object.freeze({
  view: [],
  scene: ["time", "scene"],
  show: ["floors", "frame", "walking"],
  home: ["home", "climate"],
});

function createVolume({ api, hosts }) {
  const { getState, setState, notify, subscribe } = api;
  const project = getState().project;
  if (!findScheme(project, getState().schemeId)) return null;

  // Какую схему показываем. **Переменная, а не аргумент**: лестница меняет этаж,
  // то есть меняет схему под той же камерой (таск 149), и схему же меняют в
  // списке схем — объём идёт за выбором человека, не выходя из режима.
  //
  // Этаж, на который человек поднялся, становится текущей схемой всего
  // приложения (таск 153): иначе список меток справа показывал бы метки того
  // этажа, с которого человек уже ушёл, а шапка — его имя.
  let schemeId = getState().schemeId;
  // Открытая вкладка колонки и комната, к которой надо перейти после смены
  // этажа: схема ставится в состояние, сцена пересобирается подпиской, и
  // только потом можно встать. Обе — сеанс поверхности, в объект не пишутся.
  let activeVolumeTab = "view";
  let pendingRoom = null;
  let roomJumpSignature = "";

  // Метки берутся **видимые на плане**: фильтр спрятал метку на плане — её нет
  // и в объёме. Иначе у одного объекта было бы два ответа на вопрос «что
  // сейчас показано».
  const sceneMarks = (state, id = schemeId) => {
    const scheme = findScheme(state.project, id);
    return scheme ? visibleMarks(state.project, scheme, state.filter) : [];
  };
  /**
   * Говорить ли слова, обращённые к тому, кто объект **правит** (умение
   * `editHints`, ревью ветки F1): «обведите комнаты», «задайте высоту в
   * мастерской чертежа», «этаж задаётся карандашом в строке списка схем»,
   * перечень неразмещённых меток и нарисованных запасным габаритом.
   *
   * У заказчика их нет: чинить ему нечем, а объект он видит таким, каким его
   * отдали. Вопрос один на всё поле — второго правила здесь не заводится.
   */
  const hintsOn = () => appAllows("editHints", getState());
  /**
   * Показывать ли «Выполнить команду» над полем. Правило одно с полосой дома
   * (`simBarControls`): это пульт инженера — набор условия «Команда» руками, —
   * и у заказчика его нет ни там, ни здесь (R06.2, ревью ветки F1).
   */
  const commandShown = (on) => simBarControls({ kind: appKind(), running: on }).command;
  // Раскрытые двери (G207). Живут **в сеансе окна**: закрыл дверь в объёме — в
  // файл не попадает ничего (G68), и объект после прогулки байт в байт тот же.
  // Поэтому это и не поле проёма, а аргумент сборки сцены.
  const openDoors = new Set();
  // Раскрытые шторы (G332) — то же множество и то же место, что у дверей: сеанс
  // окна, а не поле метки. Открыл штору в объёме — в файл не попало ничего
  // (G68), и объект после прогулки байт в байт тот же.
  const openCurtains = new Set();
  // Сколько раз трогали открытое и когда об этом сказали общей записи: кадру
  // незачем перебирать множества, пока в них ничего не менялось. Начальные
  // значения разные нарочно — первый кадр обязан сказать, что поднялось из
  // памяти (просеянное) или что открытого нет вовсе.
  let openRev = 1;
  let openSaid = 0;
  // ——— имитация умного дома (таск 09 сценариев) ———
  //
  // Всё здесь — сеанс поверхности: в объект не пишется ничего (G68). Дом один
  // на страницу (`simulation.js`), «Объём» поднимает его по отметке (на странице
  // просмотра — с открытия объекта), гасит свой же при уходе из режима (таск
  // 288), показывает и трогает руками.
  //
  // Окно параметров ответило из хранилища, и известно, помнит ли себя дом:
  // снятая отметка не запускает дом даже на миг.
  let homeReady = false;
  let homeKnown = true;
  let homeSeeded = false;
  // Был ли дом включён для поля при прошлой сверке: по переходу поле встаёт
  // в дом (двери, датчики, человек) или выходит из него.
  let homeWas = false;
  // Состояние дома для света кадра (`volumeSimLive`) и позиции штор, по которым
  // собрана сцена. Позиции меняются шагами по 10 % хода — сцена пересобирается
  // только на сдвиг шторы, свет идёт в кадр без пересборки. Свет кадр берёт
  // плавным (`lightFadeLive`, правка после сборки сценариев: «для всего света
  // сделаем плавное включение и отключение») — память плавности у поля своя.
  let homeTarget = null;
  const homeFade = lightFadeMemo();
  let homeShares = new Map();
  // Поле погасло, а дом жил: свет и шторы сверяются на возвращении.
  let homeStale = false;
  // Что сказано дому о человеке: строка помещений или `null` — не говорили.
  let homePlace = null;
  // Именованный ракурс — показ, а не шаг человека по дому. Датчики молчат
  // до первого настоящего движения; смена света/сцены этого не отменяет.
  let savedViewApplying = false;
  let savedViewHold = null;
  let savedEyeHeight = null;
  let currentSavedId = null;
  let savedProjectId = getState().project && getState().project.id;
  let savedApplyToken = 0;
  let savedManager = null;
  const savedControls = new Set();
  // Нажатие клавиши, начатое E или кнопкой «Действие» (отпускание — там же),
  // и начатое мышью или пальцем на поле (отпускание — щелчком).
  let homeHeld = null;
  let homeGesture = null;
  // Карточка устройства в карточке метки — та же, что в «Схеме».
  let homeCard = null;
  // Окно метки, открытое по Q или «i»: показывается и тогда, когда карточку
  // сняли отметкой. Держится, пока выделена та же метка.
  let cardForced = null;
  // Что было в окне параметров: отметки дома и карточки сверяются по переходу,
  // а не на каждый перевод часов.
  let homeParams = { simulation: null, hideCard: null };
  // Последнее, что кадр знал о «Стрелках связей»: правка окна параметров
  // пересобирает накладку, только когда отметка сменилась.
  let linkArrowsShown = null;
  let dprShown = null;
  // Открытые шторы, поднятые из памяти показа, — до того как дом их тронул.
  const homeMemory = new Set();
  // Подписка на зеркало дома; снимается вместе с поверхностью.
  let stopHome = null;
  /** Дом идёт и «Объём» его показывает: отметка стоит, дом запущен. */
  // `closed` здесь не спрашивается: он объявлен ниже, а первая сборка сцены
  // зовёт это правило раньше; разобранная поверхность не спрашивает его вовсе.
  const homeOn = () => volumeParamsRead().simulation === true && simRunning();
  // «Скрыть все объекты» — та же отметка, только разом: сцена собирается без
  // единой вещи чертежа. Отдельного выключателя у сцены нет нарочно — иначе
  // ответов на «что показано» стало бы два.
  const sceneObjectIds = (state, id) =>
    schemeObjectsOnScheme(state.project, id).map((object) => object.id);
  // Доводы сборки — **одни на все этажи стопки** (таск 202): фильтр меток,
  // открытые двери и спрятанные вещи обязаны значить на чужом этаже то же, что
  // на своём, иначе у вопроса «что сейчас показано» стало бы два ответа.
  // ——— отрисовка видеокартой (правка 2026-11-20, ADR 042) ———
  //
  // `gl` — рисовальщик (`volumeGlMake`) или `null`: библиотека ещё грузится,
  // не загрузилась, у браузера нет WebGL или контекст потерян. Тогда кадр
  // рисует прежний рисовальщик — он запасной путь и он же выбор человека
  // (отметка «Свет и тени» снята). Сцена у видеокарты своя сборка: круглые
  // тела и непрозрачные вещи (`sceneOptions`), поэтому смена отрисовки — это
  // пересборка сцены; для какой отрисовки собрана показанная, помнит `glScene`.
  //
  // Объявлено **здесь**, до первой сборки сцены: её доводы спрашивают `glOn`.
  let gl = null;
  let glScene = false;
  let glAsked = false;
  const glOn = () => Boolean(gl) && !gl.lost() && volumeParamsRead().gl !== false;
  // Кадр для щелчка и прицела: видеокарта многоугольников не отдаёт, и они
  // считаются по требованию — тем же `volumeFrame`, без света (`frameShown`).
  let shownStale = false;
  let shownExtra = [];
  const sceneOptions = (state, id) => ({
    marks: sceneMarks(state, id),
    openDoorIds: openDoors,
    openCurtainIds: openCurtains,
    // Шторы по позиции дома (таск 09 сценариев) — только при запущенной
    // имитации: без неё доводов позиции нет, и штора та же, что до таска.
    ...(homeOn() ? { curtainShares: homeShares } : {}),
    // «Снять крышу» (таск 212, G319): отметка окна параметров. Доезжает до
    // **каждого** этажа стопки — крыша снимается у всех, а не только у
    // верхнего; разбор у самой грани в `volumeScene`.
    roofOff: volumeParamsRead().roofOff === true,
    // Спрятанные вещи чертежа (таск 154, G223): «Скрытое не видно на чертеже
    // и в объёме». Отметка приходит из сеанса, в объект не пишется.
    hiddenObjectIds: state.objectsShown === false ? sceneObjectIds(state, id) : state.hiddenObjectIds,
    // «Подсвечивать метки» (таск 14 сценариев, G15): контур изображения поверх
    // модели метки. Отметка раздела «Интерфейс», умолчание — снята.
    markImages: state.marksHighlight === true,
    // «Прозрачные объекты» (правка после сборки сценариев): умолчание — да.
    // **У видеокарты тоже** (правка 2026-12-04): до неё отметка действовала
    // только на запасной отрисовщик — сцена для видеокарты собиралась с
    // непрозрачными вещами, и галочка в «Свете и тенях» ничего не меняла.
    // Полупрозрачные грани и так живут в своей сетке (`mesh.clear`), ею же
    // рисуются тюль и стекло, — вещам оставалось доехать до неё тем же путём.
    objectsClear: volumeParamsRead().objectsClear !== false,
    ...(glOn() ? { roundSides: VOLUME_ROUND_SIDES } : {}),
  });
  /**
   * Какие этажи показывает окно (таск 202): стопка или одна открытая схема.
   *
   * Отметка «все этажи» живёт в настройках браузера, а список этажей — в
   * объекте (номера схем). Поэтому ответ считается каждый раз заново: схему
   * могли переименовать, этаж — задать или снять, а отметку — переставить в
   * окне параметров.
   */
  const floorPlan = (state) => volumeFloorPlan(state.project, schemeId);
  // ——— стопка на время полёта (таск 265, требование G384) ———
  //
  // Слово заказчика: «поправить, тут как и двусвет». До таска падали **только
  // в стопке**: показан один этаж — и человек шёл над снятым полом по воздуху,
  // а окно говорило об этом словом. Довод был «падать можно только туда, что
  // нарисовано»: у сцены одной схемы под дырой лежит земля, и провалившийся
  // увидел бы зелёное поле вместо нижней комнаты.
  //
  // Довод остался, а ответ переменился: **на время полёта поднимается стопка**.
  // Шагнувший в дыру видит ровно то, что видел бы при включённых «Всех
  // этажах» — комнату под собой, — а встав на её пол, снова видит один этаж,
  // уже нижний. Второго способа менять этаж при этом не завелось: переезд
  // делает тот же `fallTo`, которым он работает с таска 229.
  //
  // Отметка «Все этажи» не трогается ничем: это выбор человека, он живёт в
  // настройках браузера и после приземления остаётся снятой. Стопку поднимает
  // **этот** признак, и держится он ровно от кромки до пола. Поднимает и
  // снимает его одна дверь — `fallShow`, рядом с остальными руками падения.
  //
  // Признак не выведен из сцены (`scene.stackMm`) нарочно: откажись стопка
  // собраться — и вывод просил бы пересборку на каждом тике полёта.
  //
  // Объявлен он **здесь**, а не в разделе падения: `stacking` зовётся из первой
  // же сборки сцены ниже, и признак, объявленный после неё, уронил бы её
  // обращением до инициализации (живой прогон таска 265; DOM тестами не
  // проверяется, и ловится такое только глазами).
  let fallShown = false;
  const stacking = (state, plan) =>
    (volumeParamsRead().floorsAll === true || fallShown) && (plan || floorPlan(state)).can;
  // ——— память пачки живёт в запасе, пока стопки не видно (таск 285, G417) ———
  //
  // Цена таска 265 была названа честно: стопка поднимается в тот самый тик,
  // которым человек уходит с кромки, и собирается она **холодной** — 108 мс на
  // объекте заказчика, то есть заминка в начале полёта. Из них 85 — дерево
  // порядка по 17 041 грани; сцены самих этажей стоят 15, остальное — накрытие,
  // связь двусвета и сборка списков. Пересборка той же стопки с готовой памятью
  // стоит 8 мс (замер таска 265 воспроизведён). Значит вопрос не «держать ли
  // стопку», а **когда у пачки появляется память**.
  //
  // Поэтому память пачки лежит **в одном месте из двух**: показана стопка — в
  // самой сцене (`scene.stackParts`, таск 232), показан один этаж — в этом
  // запасе. Никогда в обоих разом: на одни и те же этажи, переезжающие с базы
  // на базу, двух хозяев быть не может — второй переставил бы грани второй раз.
  // Спрашивают её все трое (сборка сцены, подготовка, сама стопка) одной дверью
  // `stackMemory`.
  //
  // Второго ответа на «что показано» от этого не заводится: `fallShown` остаётся
  // признаком руки, а запас — памятью, а не сценой. Его не рисуют, по нему не
  // ходят и не падают, у него не спрашивают ни помещения, ни дверей; `sceneOf`
  // отдаёт его `volumeStackScene` ровно тем же доводом `was`, которым отдавала
  // прошлую сцену.
  let fallWarm = null;
  // Заказанная подготовка: `null` — не заказана. Таймер один, и переспрашивает
  // он сам себя, пока поле не встанет (`fallWarmTick`).
  let fallWarmTimer = null;
  const stackMemory = () => (scene && scene.stackParts ? scene : fallWarm);
  // Сцена объёма — одна на поверхность, и её же прошлое состояние идёт доводом
  // сборки (таск 232): стопка разобрана в ней на этажи, и каждый берётся
  // готовым, если собран из того же. Открытая дверь чужих этажей не касается, а
  // смена этажа прибытия — переставляет их, а не пересобирает. Второго ответа о
  // сцене это не заводит: доводом идёт она сама.
  let scene = null;
  // **Стопку в поле собирает одна дверь**, и спрашивают её двое: сборка
  // показанной сцены и подготовка памяти в простое (таск 285). Доводы у них
  // одни и те же вплоть до памяти — разойдись они, подготовленная память не
  // подошла бы той стопке, ради которой готовилась.
  const stackSceneOf = (state, plan) =>
    volumeStackScene(state.project, plan, (id) => sceneOptions(state, id), stackMemory());
  const sceneOf = (state) => {
    const plan = floorPlan(state);
    if (stacking(state, plan)) {
      const stack = stackSceneOf(state, plan);
      if (stack) return stack;
    }
    return volumeScene(state.project, schemeId, sceneOptions(state, schemeId));
  };

  // ——— что было открыто (таск 234, G352) ————————————————————————————————
  //
  // Двери и шторы поднимаются из памяти показа **до** первой сборки сцены: она
  // спрашивает оба множества доводом, и подними их позже — дом собрался бы
  // закрытым, а потом пересобрался открытым, то есть вдвое (кэш этажей таска
  // 232 ровно на такие пересборки и заведён).
  //
  // Мёртвые ключи при этом не страшны: сцена спрашивает «открыта ли **эта**
  // дверь», а не «какие ключи записаны». Просеиваются они сразу после сборки —
  // по живой сцене, — и первый же кадр записывает просеянное обратно.
  const savedOpen = screenPlaceOf(schemeId);
  if (savedOpen && savedOpen.open) {
    for (const id of savedOpen.open.doors) openDoors.add(id);
    for (const id of savedOpen.open.sheers) openCurtains.add(id);
    for (const id of savedOpen.open.sheers) homeMemory.add(id);
  }

  scene = sceneOf(getState());

  if (savedOpen && savedOpen.open) {
    const alive = volumeOpenAlive(scene, { doors: [...openDoors], sheers: [...openCurtains] });
    openDoors.clear();
    for (const id of alive.doors) openDoors.add(id);
    openCurtains.clear();
    for (const id of alive.sheers) openCurtains.add(id);
  }
  // ——— час суток (таск 181, G282) ———
  //
  // Снимок часа (`volumeMood`) держится здесь и пересчитывается **не чаще раза
  // в секунду** — прямое требование заказчика («не каждый кадр, а, хотя бы раз
  // в секунду»). Кадр о времени не знает ничего: он берёт готовые цвета, тон
  // комнаты и готовые грани тени.
  //
  // **Стоячее время не считается вовсе:** таймера нет, снимок посчитан один раз
  // и живёт, пока человек не тронет часы. Погас режим — таймер тоже снимается:
  // поверхность жива, но фон за погашенным полем пересчитывать незачем, а
  // идущее время — формула, и вернувшийся человек получает свой час одним
  // умножением (`volumeClockMinutes`).
  let hour = null;
  let hourTick = 0;
  // С какой частотой таймер поставлен; `null` — таймера нет. Нужна затем, что
  // отметка «Плавные светила» (таск 192) меняет **период** живого таймера: без
  // этого числа `syncClock` увидел бы «таймер уже идёт» и оставил бы прежнюю
  // секунду.
  let hourEvery = null;
  // Грани тени дома в этот час: собираются вместе со снимком, а не в кадре.
  let shadow = [];
  // Солнечные пятна от проёмов в этот час (таск 196) — там же, где тень, и по
  // той же причине: час меняется раз в секунду, а кадров в секунде шестьдесят.
  let spots = [];
  // Пятна луны (правка после сборки сценариев) — тем же путём; только при
  // физическом свете.
  let moonSpots = [];
  // Вид, с которого открывается режим, — у рода страницы (G29): «Разметка»
  // обзором, просмотр от первого лица. Спрашивается один раз, при сборке
  // поверхности: дальше вид меняют руки (кнопка, клавиша V, память взгляда).
  let view = volumeViewStart(appKind());
  let closed = false;
  let frame = 0;
  let walking = 0;
  let clock = 0;
  const keys = new Map();
  let look = null; // перетаскивание мышью: {x, y}
  let locked = false;
  // Где рука: точка поля под курсором (без захвата) — ею целятся в дверь.
  let pointer = null;
  // Дверь под рукой: полотно или её проём (`volumeDoorwayAt`). Заказчик назвал
  // оба способа: «по клику на них или когда наведён курсор». «Последней двери»
  // больше нет (правка после сборки сценариев): «Не важно куда курсор —
  // открывает и закрывает последнюю дверь, с которой взаимодействовали». Её
  // держали, потому что полотно открытой двери уезжает из-под прицела; теперь
  // дверь узнаётся и по проёму, и E действует только на то, куда смотришь.
  let aimedDoor = null;
  // Метка под прицелом — только ради строки про штору (G332), и считается она
  // лишь на схемах со шторами.
  let aimedMark = null;
  const aimedSheer = () => Boolean(aimedMark && (scene.sheers || []).includes(aimedMark));
  // Зашли пальцем (таск 149). Догадка по виду указателя — сразу, точный ответ —
  // по первому касанию: мышь площадку ходьбы не увидит никогда.
  let touching = volumeTouchLikely();
  // Плотность холста сейчас и память хода для неё (`paintRatio`).
  let backingRatio = null;
  let lastCameraKey = null;
  let lastPaintAt = -Infinity;
  // Когда камера **сдвинулась** в последний раз. Отдельно от `lastPaintAt`
  // потому, что кадры заказывает не только рука: разгорающаяся лампа и бегущие
  // часы рисуют поле тридцать раз в секунду при стоящей камере (разбор — у
  // `VOLUME_MOTION_GAP_MS`). По кадрам такое поле «никогда не стоит», а по
  // камере стоит — и ровно это нужно подготовке пачки (таск 285).
  let lastCameraMoveAt = -Infinity;
  let settleTimer = null;
  // Табло термостата (таск 257): чью уставку меняли и когда (`volumeSetpointShow`),
  // и один таймер на поверхность, которым показ гасится.
  const setpoints = volumeSetpointMemo();
  let setpointTimer = null;
  let setpointAt = null;
  // Палец на поле (правка после сборки сценариев, «как стандарт в отрасли»):
  // `stick` — палец хода в левой половине, `{id, bx, by, sx, sy, moved}` —
  // середина плавающего джойстика и где палец лёг; `pad` — куда он ведёт,
  // `{forward, side, run}`. Правой половиной управляет общий контроллер.
  let stick = null;
  let pad = null;
  const lookTouches = volumeNavigationTouches(VOLUME_TAP_SLOP_PX);
  // Где на поле есть место миникарте при сенсорной оснастке — `{top, bottom}`
  // или `null` (`volumeMinimapBox`). Меряется вместе с местом кнопок.
  let minimapRoom = null;
  // Серия колеса: `{kind, time}` от общего `gestureWheel` (таск 195). Нужна
  // затем же, зачем плану и чертежу: внутри одного маха трекпада решение
  // «листать или приближать» не меняется, иначе разогнавшийся мах переключался
  // бы на зум на полпути.
  let wheelStreak = null;
  // Открытый вопрос про этаж и лестница, про которую уже спросили. Вторая нужна
  // затем, чтобы вопрос не задавался заново на каждом шаге у той же лестницы:
  // отошёл и подошёл снова — спросится опять.
  let ask = null;
  let stairAsked = null;
  // Откуда пришли на нынешнюю схему (G216). Живёт в сеансе окна, в объект не
  // пишется ничего (G68); закрыли окно — дорога забыта, и это честно.
  let cameFrom = null;
  // Вопрос отпускает мышь: по курсору в нём и щёлкают. Был захват — вернём.
  let askWasLocked = false;
  // Последний кадр — он же ответ на «во что ткнули»: клик ищет метку в том, что
  // человек видит, а не в сцене. Второго способа считать попадание не заводим.
  let shown = [];
  // Рамка выделения и стрелки связей. Пересобираются на правку объекта и на
  // смену выделения, а не на кадр: на бегу их считать незачем, они не двигаются.
  let overlay = [];

  const start = scene.empty ? { x: 0, y: 0, yaw: 0 } : volumeStart(scene);
  // Человек: место на плане, рысканье и наклон. Высоту глаз он больше не носит
  // с собой — её даёт стойка (G234), и постоянной она быть перестала по слову
  // заказчика: «на клавишу Control функцию Присесть, а на пробел - прыжок».
  const person = { x: start.x, y: start.y, yaw: start.yaw, pitch: (VOLUME_START_PITCH_DEG * Math.PI) / 180 };
  // ——— стойка (G234) ———
  //
  // Присед и прыжок живут **в сеансе поверхности**, как открытые двери: в
  // объект не пишется ничего (G68). Счёт весь в `volume.js` — здесь только
  // руки: кто держит Control, кому не дали встать и о чём сказать вслух.
  let stance = volumeStanceStart();
  // Держат ли Control. Отдельно от `crouchStuck`: отпустивший Control под
  // низким потолком человек остаётся присевшим, но **хотеть** приседа он
  // перестал, и встанет он сам, как только выйдет.
  let crouchHeld = false;
  let crouchStuck = false;
  // Палец на кнопке «Ниже» в обзоре (таск 163, G242): `null` — кнопку не
  // держат. Отпускание ищут по нему, иначе спуск, начатый кнопкой, снимался бы
  // любым касанием поля.
  let crouchFinger = null;
  // Присед, включённый кнопкой (правка после сборки сценариев: «присед сделай
  // не удержанием, а переключением»). Отдельно от Control: клавишу держат,
  // кнопку нажимают раз, и отпущенный Control не поднимает того, кто присел
  // кнопкой.
  let crouchLatched = false;
  // Держат ли пробел — и палец на той же кнопке (таск 192, G292; таск 200,
  // G304). **В обзоре** пробел не прыгает, а поднимает камеру, пока его
  // держат, и у этого «держат» своя пара переменных: прыжок разовый, и ему
  // держать было нечего.
  let riseHeld = false;
  let riseFinger = null;
  // Про «встать негде» говорится один раз на попытку, а не каждый кадр.
  let stuckSaid = false;
  // ——— падение в дыру (таск 229, G342) ———
  //
  // Счёт весь в `volume.js` (`volumeFallTo` и стойка) — здесь три руки: на
  // какой этаж падаем, снимок этого ответа и «сказали, что падать некуда».
  //
  // `fallAt` — выбранный этаж. Он же **зарок**: начав падать, не всплывают.
  // Пол под ногами может вернуться посреди полёта (человек рулит в воздухе и
  // уходит за кромку дыры), и спроси мы заново — его вытолкнуло бы наверх, на
  // тот этаж, который он уже покинул глазами.
  let fallAt = null;
  // Снимок ответа: пока сцена и место те же, второй раз этажи не опрашиваются.
  // Спрашивается это из `moving()`, то есть несколько раз за тик.
  let fallSnap = null;
  let fallSaid = false;
  // Стопка, поднятая на время полёта, — признак `fallShown`; объявлен он выше,
  // рядом с `stacking`, и это не прихоть: первая сборка сцены зовёт `stacking`
  // ещё до этого места, и объявленный здесь признак уронил бы её (живой прогон
  // таска 265 — тестами DOM не проверяется, и ловится это только глазами).
  /**
   * Где человек стоял на схемах, которые уже покидал (G216, G217).
   *
   * Дыра, названная исполнителем таска 149: поднялся на этаж, где лестница не
   * нарисована, — и вернуться нечем, кнопка «Этаж» живёт только рядом с
   * лестницей. Выбор схемы в шапке (G217) этот тупик закрывает сам, а память
   * делает выбор **возвратом**, а не переброской: человек встаёт там, откуда
   * ушёл, то есть у той же лестницы, по которой поднялся. Без неё выбор ставил
   * бы его в самое просторное место схемы — то есть в другом конце квартиры от
   * двери, из которой он вышел.
   *
   * Живёт **в сеансе окна**: в объект не пишется ничего (G68). Закрыли окно —
   * память ушла, и это честно: заново открытый объём не помнит дороги.
   */
  const visited = new Map();
  // ——— обзор: свободная камера (таск 200 G304, таск 207 G312) ———
  //
  // Хранятся **место камеры и её взгляд**, и больше ничего. Орбиты нет: мышь
  // вертит обзор на месте, как в первом лице, — прямое слово заказчика
  // («почему движение мыши… перемещает камеру вокруг какой-то цели, а не
  // просто поворачивает камеру как при виде от 1 лица? должно быть так же»).
  //
  // `distance` в состоянии **не выбор, а счёт**: мера обзора
  // (`volumeAroundReach`) — докуда он достаёт до пола по взгляду. Её пишет
  // один `aroundSet`, и живого выбора «расстояние до цели» в сборке больше нет
  // — второго смысла у числа взяться неоткуда.
  let around = null;
  aroundSet(
    volumeAroundEye(
      { x: start.x, y: start.y, z: 1200 },
      start.yaw,
      (VOLUME_AROUND_PITCH_DEG * Math.PI) / 180,
      VOLUME_AROUND_NEAR_MM,
    ),
    start.yaw,
    (VOLUME_AROUND_PITCH_DEG * Math.PI) / 180,
  );

  const node = uiEl("canvas", { class: "volume__canvas" });
  // Дождь и снег — своим полем поверх кадра (правка «погода», `volumeRain.js`).
  const rain = volumeRainCreate();
  // Карточка выделенной метки — внизу поверх поля, ровно так же, как она стоит
  // внизу поверх плана (заказчик: «Да, и карточку»). Собирается тем же
  // `markCardParts` и из той же `markCardModel`: второй правды о метке в сборке
  // быть не должно.
  const cardClose = uiIconButton("close", {
    class: "ui-btn mark-card__close",
    label: strings.volume.cardClose,
    on: { click: () => select(null) },
  });
  const card = uiEl("div", { class: "mark-card mark-card--volume", attrs: { hidden: "hidden" } });
  // Плавающий джойстик хода (правка после сборки сценариев): круг появляется
  // там, где лёг палец в левой половине поля, и уходит вместе с пальцем.
  // Пока пальца нет, в углу виден его бледный след (`stickGhost`) — подсказка,
  // где ходят. Касаний ни тот, ни другой не берут: их ловит само поле.
  const stickKnob = uiEl("span", { class: "volume__stickKnob" });
  const stickNode = uiEl("div", { class: "volume__stick", attrs: { hidden: "hidden", "aria-hidden": "true" } }, [stickKnob]);
  const stickGhost = uiEl("div", {
    class: "volume__stick volume__stick--ghost",
    attrs: { hidden: "hidden", "aria-hidden": "true", title: strings.volume.stickHint },
  });
  // Присед и прыжок пальцем (таск 163, G242). Своих правил у кнопок нет: они
  // зовут ровно то, что зовут Control и пробел, — `crouchStart`/`crouchStop` и
  // `jump`. Числа стойки (550 мм приседа, 300 мм прыжка, полсекунды дуги)
  // живут в `volume.js` и про то, какой рукой их позвали, не знают. Присед
  // пальцем с правки после сборки сценариев не держат, а переключают
  // (`crouchLatch`): «присед сделай не удержанием, а переключением».
  const jumpButton = uiIconButton("jump", {
    class: "ui-btn volume__stanceBtn volume__jumpBtn",
    label: strings.volume.jump,
    title: strings.volume.jumpHint,
    on: { click: () => jump() },
  });
  const crouchButton = uiIconButton("crouch", {
    class: "ui-btn volume__stanceBtn volume__crouchBtn",
    label: strings.volume.crouch,
    title: strings.volume.crouchHint,
  });
  // «Действие» пальцем (таск 09 сценариев, G20): «добавь кнопку действия
  // (которая аналогично E на клавиатуре)». Своего правила у неё нет — она зовёт
  // ровно то, что E: дверь и штора под прицелом, при запущенном доме —
  // устройство и клавиша, и у отвязанной клавиши удержание кнопки — то же
  // удержание E (одиночное, двойное, долгое по одному распознавателю).
  // Значок — рука с касанием (`tap`), не буква: «кнопку действия сделай не
  // буквой Е, а иконкой». Стоит она отдельно от стойки — над джойстиком хода,
  // под правым пальцем: целятся головой, жмут ногами.
  const actionButton = uiIconButton("tap", {
    class: "ui-btn volume__stanceBtn volume__actionBtn",
    label: strings.volume.action,
    title: strings.volume.actionHint,
  });
  // Кнопки под правым пальцем (правка после сборки сценариев, «как стандарт в
  // отрасли»): «Действие» крупно в углу, над ним «Прыжок», слева «Присесть» —
  // дугой, до каждой большой палец дотягивается, не отрываясь от взгляда.
  // «i» — окно метки под прицелом (правка после сборки сценариев): пальцем
  // вещь, которой есть что делать, только работает и не выделяется, а окно
  // иногда нужно. Маленькая кнопка в свободной ячейке дуги — над «Присесть».
  const cardButton = uiIconButton("info", {
    class: "ui-btn volume__stanceBtn volume__cardBtn",
    label: strings.volume.cardOpen,
    title: strings.volume.cardOpenHint,
    on: {
      click: (event) => {
        event.preventDefault();
        openCardAt(fieldMiddle());
      },
    },
  });
  const stanceBox = uiEl("div", { class: "volume__stance", attrs: { hidden: "hidden" } }, [
    actionButton,
    jumpButton,
    crouchButton,
    cardButton,
  ]);
  // Смена вида кнопкой прямо на поле (таск 165, G244), значком под кнопкой
  // полного экрана (таск 166, G245).
  //
  // Слова заказчика: «кнопка От первого лица слишком большая, сделай её
  // небольшой и под кнопкой полноэкранного режима». Таск 165 ставил её плашкой
  // со словом в 132 точки нижней ячейкой левого столбика — столбик вернулся
  // стойке, а кнопка уехала во **вторую ячейку правого верхнего угла**.
  //
  // *Почему значок, а не слово.* В углу стоят кнопки размером в полтора
  // сантиметра, и слово «От первого лица» туда не влезает ни в какой вид.
  // Значок говорит то же самое: человек — «встань в комнате», коробка с дугой
  // — «отойди и обойди». Слово при этом не потеряно — оно в подсказке и в
  // `aria-label`, как у всех кнопок-значков сборки.
  //
  // *Почему под полным экраном, а не рядом.* Это одна оснастка поля: смотреть
  // во весь экран и смотреть откуда — соседние решения, и рука находит их в
  // одном углу. Мера у ячеек общая (`--canvas-corner-*` в `canvas.css`): своё
  // число здесь значило бы, что поправь кнопку полного экрана — и столбик
  // разъедется.
  //
  // *Место не уезжает из-под пальца* (довод таска 165): в правом верхнем углу
  // ничего не схлопывается — кнопка полного экрана стоит в обоих видах, и
  // вторая ячейка остаётся второй. Браузер полного экрана не даёт вовсе (G208:
  // установленное приложение) — первая ячейка пустует, а кнопка вида остаётся
  // на своём месте: считать чужое отсутствие она не умеет, и прыгающее место
  // было бы хуже пустого угла.
  //
  // *Кнопка видна и мышью.* Таск 165 показывал её только пальцем — у мыши есть
  // колонка и клавиша V. С таска 166 этого мало: в полном экране «Объёма»
  // колонок нет вовсе (G246), и без кнопки мышиный вид менялся бы только
  // клавишей — то есть никак для того, кто про неё не знает.
  const viewButton = uiButton("", {
    class: "canvas-corner volume__viewBtn",
    attrs: { hidden: "hidden" },
    on: { click: () => setView(volumeViewSwitch(view).next) },
  });
  // Вопрос про этаж живёт **в самом окне**, а не диалогом поверх страницы, и это
  // не вкусовщина: стопка диалогов прячет карточки под верхней (`uiRefreshDialogs`),
  // а в полном экране развёрнута карточка окна — всё, что лежит в
  // `#dialog-host`, в этот момент не видно вовсе. Окно в полном экране — главный
  // способ смотреть объём, и вопрос, которого там нет, был бы вопросом в пустоту.
  const askText = uiEl("p", { class: "volume__askText" });
  const askRow = uiEl("div", { class: "volume__askRow" });
  const askBox = uiEl("div", { class: "volume__ask", attrs: { hidden: "hidden" } }, [askText, askRow]);
  // Кнопка этажей на поле. У лестницы — тот же вопрос, заданный по своей воле:
  // нужен и пальцем (клавиш там нет), и мышью (отказался один раз — спроси
  // снова, не отходя от лестницы). На этаже, где лестницы нет, та же кнопка
  // зовёт обратно (G216) — одна кнопка и одна клавиша на оба перехода между
  // этажами, второго места для них не заводится. Подпись ставит `syncStair`:
  // она у кнопки меняется вместе со смыслом.
  const stairButton = uiButton(strings.volume.stairButton, {
    class: "ui-btn ui-btn--accent volume__stair",
    title: strings.volume.stairButtonHint,
    attrs: { hidden: "hidden" },
    on: { click: () => floorByHand() },
  });
  // Прицел (G213): «при виде от 1 лица поставь миниатюрный прицел по центру
  // экрана». Он **узел над холстом, а не рисунок по холсту** — иначе уехал бы
  // в снимок вида (таск 149), где указателю не место. Пустой: весь он в стилях
  // (`volume.css`), и читать его нечем — `aria-hidden`.
  const aimNode = uiEl("div", { class: "volume__aim", attrs: { hidden: "hidden", "aria-hidden": "true" } });
  // Дата и час симуляции — полосой в правом нижнем углу поля (таск 191, G300).
  //
  // Слова заказчика: «Справа снизу в Объёме пиши текущие дату и время
  // симуляции». До этого они жили только в окне параметров: закрыл окно — и при
  // ускорении в 480 раз непонятно, какой час на объекте, а по кадру час
  // угадывается разве что до «день или ночь».
  //
  // Правый угол, а не левый: слева внизу стоят миникарта (G212) и столбик
  // стойки (таск 163), и они там по прямому слову заказчика.
  //
  // Строку пишет **тот же снимок часа**, который красит небо (`refreshHour`), и
  // другого времени у поля нет: заведи полоса свои часы — они разошлись бы с
  // небом на первой же правке ускорения. Отсюда и частота: раз в секунду, а при
  // остановленном времени таймера нет вовсе (G282) — полоса стоит и не мигает.
  // Полоса часов — две строки (правка после сборки сценариев): час и климат
  // того места, где стоит человек, — «выводи эти 3 параметра возле часов на
  // экране по тому месту, где камера 1 лица».
  //
  // Строка климата — кнопка (правка после сборки сценариев): «при тапе на
  // плашке с текущей температурой, влажностью и co2 открывай небольшое окошко
  // с ползунками этих 3 характеристик». Окошко лежит в той же полосе, над ней
  // (`volumeAir.js`), и пишет туда же, куда «Климат помещений» в параметрах.
  //
  // Строка часов — тоже кнопка того же окошка (правка 2026-10-27): в нём
  // сверху ряд часов, «так же там сделай изменение времени, но компактно».
  const air = createVolumeAir({
    setRoom: (roomId, patch) => simClimateSet(roomId, patch),
    setStreet: (patch) => appWeatherSet(patch),
    clock: {
      minutes: () => {
        const at = Date.now();
        return volumeClockStamp(volumeParamsClock(at), at).minutes;
      },
      set: (minutes) => volumeParamsFix(minutes, Date.now()),
      now: () => volumeParamsNow(Date.now()),
      day: () => {
        const at = Date.now();
        return volumeClockStamp(volumeParamsClock(at), at).day;
      },
      setDay: (day) => volumeParamsDay(day, Date.now()),
    },
    // Окошко — над полосой, а где над ней тесно — слева от неё
    // (`volumeAirPlacement`): пальцем полоса поднята над кнопками, и в
    // лежачем телефоне места над ней на одну строку.
    placed: (box) => {
      if (!stage || typeof stage.getBoundingClientRect !== "function") return;
      const at = volumeAirPlacement(stage.getBoundingClientRect(), clockNode.getBoundingClientRect(), box.scrollHeight + 2);
      box.classList.toggle("volume__airBox--side", at.side);
      const top = at.top === null ? "" : at.top + "px";
      const most = at.maxHeight === null ? "" : at.maxHeight + "px";
      if (box.style.top !== top) box.style.top = top;
      if (box.style.maxHeight !== most) box.style.maxHeight = most;
    },
  });
  const clockTime = air.timeLine;
  const clockNode = uiEl("div", { class: "volume__clock", attrs: { hidden: "hidden" } }, [clockTime, air.line, air.box]);
  // Что на полосе уже написано: с плавными светилами снимок часа считается
  // тридцать раз в секунду, а минута на полосе столько раз не меняется.
  let clockSaid = { value: null, line: null };
  // Подсказка по управлению — плашка **слева** со знаком «?» (G228): правило
  // одно на все три режима, и кирпич у них общий (`panels/plate.js`). Справа
  // стоит сводка, а ещё правее — кнопка полноэкранного показа.
  // Подсказка поля: на странице просмотра заведена **сложенной** (ревью ветки,
  // F1). Она про руки — клавиши, захват мыши, двери, — и инженеру нужна с
  // первого кадра, а заказчику сперва нужен его дом: развёрнутой она занимала
  // на телефоне две трети экрана и накрывала строки просмотра. Знак «?» на
  // месте, одно нажатие — и она его, как у всех.
  const hintPlate = createFieldPlate({
    side: "left",
    setting: VOLUME_HINT_SETTING,
    collapsed: true,
  });
  // ——— параметры объёма: ряды в колонке, окно там, где колонки нет ————————
  //
  // Доводы у поля одни на оба места, поэтому и собираются они здесь, рядом:
  // час, рассвет и список этажей параметры спрашивают **у поля**, а не считают
  // сами — иначе в сборке стало бы два ответа на вопрос «который час в объёме»,
  // и расходились бы они ровно в ту секунду, на которую поле снимок
  // придерживает.
  const paramsDoors = {
    now: () => Date.now(),
    hour: () => hourNow(),
    times: () => dayTimes().times,
    // Этажи параметры спрашивают у объекта через поле: номера живут в схемах, и
    // пересчитывать их надо на каждую пересборку — схему могли переименовать
    // или задать ей этаж, не выходя из режима.
    floors: () => floorPlan(getState()),
    // «Показывать этаж 2» и значит «открыть второй этаж»: схема ставится в
    // состояние приложения, а дальше работает та же дверь, которой идёт выбор
    // схемы в шапке (G217) и переход по лестнице. Второго способа сменить
    // схему здесь не заводится.
    goFloor: (option) => setState({ schemeId: option.schemeId }),
    // Помещения объекта для раздела «Климат помещений» (правка после сборки
    // сценариев): имя и ключ, по порядку списка помещений.
    rooms: () => roomsInOrder(getState().project).map((room) => ({ id: room.id, name: String(room.name || "") })),
    // Слова о правке (умение `editHints`): почему «все этажи» недоступны,
    // объясняется ссылкой на карандаш в строке списка схем — у заказчика его
    // нет, и строки у него нет тоже (ревью ветки, F1).
    hints: () => appAllows("editHints", getState()),
    // Вкладки колонки: группа живёт на одной из них. Окно параметров эту дверь
    // не получает и показывает все группы — на телефоне и в полном экране
    // вкладок нет.
    groupShown: (id) => VOLUME_TAB_GROUPS[activeVolumeTab].includes(id),
  };
  // Ряды в левой колонке (таск 231, G349) — главное место: обычная раскладка
  // показывает их, и кнопки в углу поля при ней нет вовсе.
  const paramsFields = createVolumeParamsFields(paramsDoors);
  // Кнопка параметров — **левый** верхний угол поля (таск 191, G291): «кнопку
  // настроек отображения в 3д режиме перенеси налево». Левый угол устроен тем
  // же столбиком ячеек, что правый, кнопка в нём первая, а подсказка со знаком
  // «?» уступает ей угол и встаёт второй (`volume.css`).
  //
  // С таска 231 кнопка живёт не всегда, а там, где колонки нет (G351): в узкой
  // раскладке и в полном экране. Решает это одно место — `volumeParamsHome`, и
  // спрашивает его поле (`syncParamsHome`): про полный экран и про раскладку
  // знает оно, и второго ответа на «где сейчас параметры» в сборке нет.
  const paramsButton = createVolumeParams(paramsDoors);
  // Выбор человека поле слушает **всю свою жизнь**, а не пока открыто окно:
  // этой же подпиской приезжают настройки из хранилища (читаются они
  // асинхронно, как у плашек и слоёв, и первый кадр рисуется умолчаниями).
  const stopParams = volumeParamsWatch(() => paramsChanged());
  if (volumeParamsRead().gl !== false) glStart();
  // Погода (правка после сборки сценариев): выбрали в опциях — снимок часа
  // пересчитывается сразу, а не через секунду.
  const stopWeather = appWeatherWatch(() => {
    if (closed) return;
    refreshHour();
    redraw();
  });
  const glResolution = volumeGlResolutionMake();
  const fpsPlate = createVolumeFpsPlate(() => {
    const target = glOn() && gl ? gl.canvas : node;
    return { width: target.width, height: target.height, ratio: target.width / viewport().width };
  });

  const savedField = createSavedViewControls("field");
  const savedColumn = createSavedViewControls("column");
  if (!volumeSavedPlateState.ready) {
    volumeSavedPlateState.ready = Promise.resolve()
      .then(() => getSetting(VOLUME_SAVED_SETTING))
      .then((saved) => {
        if (!volumeSavedPlateState.touched && typeof saved === "boolean") volumeSavedPlateState.collapsed = saved;
      })
      .catch(() => {});
  }
  volumeSavedPlateState.ready.then(() => {
    if (!closed) syncSavedViews();
  });
  const stage = uiEl("div", { class: "volume__stage", attrs: { tabindex: "-1" } }, [
    node,
    rain.node,
    card,
    stairButton,
    stickGhost,
    stickNode,
    stanceBox,
    viewButton,
    paramsButton.node,
    savedField.node,
    aimNode,
    clockNode,
    hintPlate.node,
    fpsPlate.node,
    askBox,
  ]);
  const ctx = node.getContext ? node.getContext("2d") : null;

  // ——— поле меряется по своему прямоугольнику (таск 231, дефект D79) ————
  //
  // `resize()` звали события, которые **могли** изменить ширину поля: окно
  // потянули, вошли в режим, вышли из полного экрана. Ширину при этом меняет и
  // то, о чём событий нет: ручка колонки (`is-left-hidden`) и уход правой
  // колонки вместе с режимом (G348). Найдено живым прогоном: свернёшь ручкой
  // левую колонку в объёме — стойка 1582 точки, холст остаётся 1072, и справа
  // зияет чёрная полоса в четверть кадра. Дефект старше таска: на `main` он
  // воспроизводится ручкой, а с уходом правой колонки стал виден при каждом
  // входе в режим.
  //
  // Правильного события тут нет и быть не может: `data-screen` страница ставит
  // **после** оповещения подписчиков (`app.setState`), то есть в миг
  // переключения поле мерило бы прежнюю ширину, сколько ни зови. Поэтому
  // ширину сторожит сам прямоугольник.
  //
  // Холостых перерисовок это не добавляет: наблюдатель сверяет меру с той, по
  // которой холст уже нарезан, и равную пропускает.
  let stageSize = { width: 0, height: 0 };
  const stageWatch =
    typeof ResizeObserver === "function"
      ? new ResizeObserver((entries) => {
          if (closed) return;
          const box = viewport();
          if (entries.some((entry) => entry.target !== stage)) {
            placeFps();
            placeStance();
          }
          if (box.width === stageSize.width && box.height === stageSize.height) return;
          stageSize = box;
          resize();
        })
      : null;
  if (stageWatch) stageWatch.observe(stage);


  const personButton = uiButton(strings.volume.viewPerson, {
    title: strings.volume.viewPersonHint,
    on: { click: () => setView("person") },
  });
  const aroundButton = uiButton(strings.volume.viewAround, {
    title: strings.volume.viewAroundHint,
    on: { click: () => setView("around") },
  });
  const fitButton = uiButton(strings.volume.fit, { title: strings.volume.fitHint, on: { click: () => fit() } });
  // Снимок вида (таск 149): «просто возможность сделать „скрин“». Одна кнопка,
  // и она же единственный способ — клавиши у неё нет нарочно: занятых в окне
  // букв хватает, а снимок делают не на бегу.
  const shotButton = uiButton(strings.volume.shot, {
    title: strings.volume.shotHint,
    on: { click: () => shot() },
  });
  // Все двери разом — пальцем (таск 149): клавиши R на планшете нет. Мышью её
  // не показываем, чтобы не заводить второй способ там, где клавиша уже есть.
  const doorsButton = uiButton(strings.volume.doorsAll, {
    title: strings.volume.doorsAllHint,
    attrs: { hidden: "hidden" },
    on: { click: () => toggleAllDoors() },
  });
  const commandButton = uiButton(strings.sim.bar.command, {
    class: "ui-btn",
    title: strings.sim.bar.commandHint,
    on: { click: () => openSimCommands(api) },
  });
  const commandRow = uiEl("div", { class: "volume__tools", attrs: { hidden: "hidden" } }, [commandButton]);
  const where = uiEl("p", { class: "volume__where" });
  const meta = uiEl("p", { class: "volume__meta" });
  const missing = uiEl("p", { class: "volume__missing" });
  // Нарисованные запасным габаритом (G215) — своей строкой рядом с
  // неразмещёнными: новость другая («вещь есть, но размер выдуман»), а место и
  // цвет те же — в объекте не хватает числа, и сказать об этом надо там, где
  // человек уже читает про недостающее.
  const spareLine = uiEl("p", { class: "volume__missing" });

  // ——— где что стоит на основном экране (таск 153) ———
  //
  // Подсказка про управление — плашка в поле (G218, таск 152), она переехала
  // вместе с полем и не переделывалась. Строки про объект (где стоит человек,
  // счёт чертежа, недостающее, запасные габариты) собраны во вторую плашку —
  // под полем места больше нет, поле занимает экран целиком.
  //
  // Заголовок с этажом тоже уехал в эту плашку: прежде он стоял в шапке окна и
  // был единственным местом, где написано, где человек оказался после
  // лестницы. Окна нет — осталась первая строка плашки.
  const titleNode = uiEl("p", { class: "volume__title" });
  // Сводка на странице просмотра тоже заведена **сложенной** (ревью ветки, F1):
  // «Стен 4 · проёмов 5 · помещений 0 · меток 2» — перепись чертежа, её читает
  // тот, кто объект собирает. Знак «i» на месте, и заказчик, которому
  // интересно, разворачивает её одним нажатием.
  const summaryPlate = createFieldPlate({
    side: "right",
    setting: VOLUME_SUMMARY_SETTING,
    collapsed: true,
  });
  // Нечего показывать — плашка посреди поля, а не строчка в углу: это главное,
  // что человек должен прочесть, войдя в режим без чертежа.
  const emptyNote = uiEl("p", { class: "screen-empty", attrs: { hidden: "hidden" } });
  stage.append(summaryPlate.node, emptyNote);
  hosts.stage.replaceChildren(stage);
  // Высота раскрытых плашек и ряда видов меняется и без изменения ширины поля.
  const fpsAbove = [hintPlate.node, summaryPlate.node, paramsButton.node, savedField.node];
  if (stageWatch) {
    for (const element of [fpsPlate.node, clockNode, ...fpsAbove]) stageWatch.observe(element);
  }

  function placeFps() {
    const field = stage.getBoundingClientRect();
    if (stanceBox.hidden) stage.style.removeProperty("--volume-fps-bottom");
    else stage.style.setProperty("--volume-fps-bottom", field.bottom - clockNode.getBoundingClientRect().top + "px");
    const controls = fpsAbove.filter((element) => !element.hidden).map((element) => element.getBoundingClientRect());
    const bottom = volumeFpsClearance(fpsPlate.node.getBoundingClientRect(), controls);
    fpsPlate.node.style.setProperty("--volume-fps-above", Math.max(0, bottom - field.top) + "px");
    for (const plate of [hintPlate, summaryPlate]) {
      const body = plate.node.querySelector(".canvas-hint__text");
      body.classList.toggle("is-scrollable", body.scrollHeight > body.clientHeight);
    }
  }

  // Этаж — в колонке, рядом с видом (таск 153): на каком этаже человек стоит,
  // видно и не подходя к лестнице, а переход остаётся **один на обе кнопки** —
  // то же правило `volumeFloorAction`, что у кнопки в поле. Второго способа
  // менять этаж не заводится.
  const floorLine = uiEl("span", { class: "volume__floorLine" });
  const floorButton = uiButton("", {
    class: "ui-btn ui-btn--wide",
    on: { click: () => floorByHand() },
  });
  // ——— вкладки колонки ———
  //
  // «Вид / Сцена / Показ / Дом»: группы параметров разложены по смыслу, а не
  // свалены в один список. Вкладки — только у колонки; окно параметров на
  // телефоне и в полном экране остаётся прежним, со всеми группами.
  const tabButtons = new Map();
  const tabBar = uiEl("div", { class: "volume__tabs", attrs: { role: "tablist" } });
  for (const id of VOLUME_TABS) {
    const button = uiButton(strings.volume.tabs[id], {
      class: "ui-btn volume__tab",
      attrs: { "data-tab": id, role: "tab", "aria-selected": "false" },
      on: { click: () => setVolumeTab(id) },
    });
    tabButtons.set(id, button);
    tabBar.append(button);
  }
  // Переход в комнату. Список группируется по этажам тем же `roomsByFloor`,
  // что и список «Помещения»: второго правила «к какому этажу относится
  // комната» в сборке нет.
  const roomSelect = uiEl("select", {
    class: "ui-input volume__roomSelect",
    attrs: { "aria-label": strings.volume.goRoom },
    on: {
      change: () => {
        const roomId = roomSelect.value;
        roomSelect.value = "";
        if (roomId) goToRoom(roomId);
      },
    },
  });
  const roomJumpRow = uiEl("label", { class: "volume__roomJump" }, [
    uiEl("span", { class: "volume__jumpLabel", text: strings.volume.goRoom }),
    roomSelect,
  ]);
  // «Вид»: как смотрим и куда идём. Сохранённые виды стоят здесь же — их
  // прежняя плашка над полем осталась только в полном экране, где колонки нет.
  const viewExtra = uiEl("div", { class: "volume__tabBody volume__tabBody--view" }, [
    // Вкладка уже названа «Вид» — второй подписи «ВИД» в строке не нужно:
    // без неё две кнопки вида встают в одну строку.
    uiEl("div", { class: "volume__tools" }, [personButton, aroundButton]),
    uiEl("div", { class: "volume__tools" }, [fitButton, shotButton, doorsButton]),
    roomJumpRow,
    savedColumn.node,
  ]);
  // «Показ»: этаж, на котором стоим, и что показывать. Кнопка перехода — та же
  // `floorByHand`, что у кнопки в поле: второго способа менять этаж нет.
  const showExtra = uiEl("div", { class: "volume__tabBody volume__tabBody--show" }, [
    uiEl("div", { class: "volume__tools" }, [
      uiEl("span", { class: "volume__toolsLabel", text: strings.volume.floorLabel }),
      floorLine,
    ]),
    floorButton,
  ]);
  // «Дом»: команда сценария — рядом с имитацией и климатом, которым она и
  // принадлежит.
  const homeExtra = uiEl("div", { class: "volume__tabBody volume__tabBody--home" }, [commandRow]);
  hosts.side.replaceChildren(
    uiEl("div", { class: "volume__panel" }, [
      tabBar,
      viewExtra,
      showExtra,
      homeExtra,
      paramsFields.node,
    ]),
  );

  // ——— вкладки и переход в комнату ———

  function setVolumeTab(id) {
    if (!VOLUME_TABS.includes(id) || id === activeVolumeTab) return;
    activeVolumeTab = id;
    syncTabs();
  }

  function syncTabs() {
    for (const [id, button] of tabButtons) {
      const on = id === activeVolumeTab;
      button.className = "ui-btn volume__tab" + (on ? " is-on" : "");
      button.setAttribute("aria-selected", String(on));
    }
    paramsFields.syncGroups();
    syncParamsHome();
  }

  /**
   * Список перехода в комнату: только помещения с контуром на этаже. Группы —
   * по схемам, подписи — теми же словами, что у списка «Помещения»; открытая
   * схема стоит первой.
   */
  function syncRoomJump() {
    const project = getState().project;
    const layout = project ? roomsByFloor(project, schemeId) : { groups: [], loose: [] };
    // Перейти можно только туда, где есть контур: комната, известная лишь
    // меткой, в списке «Помещения» стоит на своём этаже, но встать в неё
    // некуда. Группы без контуров в переход не попадают.
    const groups = layout.groups
      .map((group) => ({
        ...group,
        rooms: group.rooms.filter((room) => outlinesInOrder(project, group.schemeId).some((outline) => outline.roomId === room.id)),
      }))
      .filter((group) => group.rooms.length > 0);
    const signature = JSON.stringify([
      project ? project.id : null,
      schemeId,
      groups.map((group) => [group.schemeId, group.name, group.floor, group.rooms.map((room) => [room.id, room.name])]),
    ]);
    if (signature !== roomJumpSignature) {
      roomJumpSignature = signature;
      const options = [uiEl("option", { text: groups.length ? strings.volume.goRoomChoose : strings.volume.goRoomEmpty, attrs: { value: "" } })];
      for (const group of groups) {
        options.push(uiEl("optgroup", {
          attrs: { label: roomsFloorLabel(group) },
        }, group.rooms.map((room) => uiEl("option", { text: room.name, attrs: { value: room.id } }))));
      }
      roomSelect.replaceChildren(...options);
      roomSelect.disabled = groups.length === 0;
      roomSelect.value = "";
    }
  }

  /** Перейти в комнату: сменить этаж, если она на другом, и встать в неё. */
  function goToRoom(roomId) {
    const state = getState();
    if (!state.project) return;
    const layout = roomsByFloor(state.project, schemeId);
    const group = layout.groups.find((item) => item.rooms.some((room) => room.id === roomId));
    if (!group) {
      const room = findRoom(state.project, roomId);
      notify(text("volume.goRoomMissing", { name: room ? room.name : "" }), "error");
      return;
    }
    if (group.schemeId !== getState().schemeId) {
      // Схема ставится в состояние, сцена пересобирается подпиской. Встать
      // можно только после этого — `followScheme` и позовёт `jumpToRoomNow`.
      pendingRoom = roomId;
      setState({ schemeId: group.schemeId, selectedMarkIds: [] });
      return;
    }
    jumpToRoomNow(roomId);
  }

  /** Встать в помещении на открытой схеме. */
  function jumpToRoomNow(roomId) {
    const projectNow = getState().project;
    const room = findRoom(projectNow, roomId);
    if (!room) return;
    if (scene.empty) {
      notify(text("volume.goRoomMissing", { name: room.name }), "error");
      return;
    }
    const own = (scene.rooms || []).filter((item) => item.roomId === roomId);
    if (own.length === 0) {
      notify(text("volume.goRoomMissing", { name: room.name }), "error");
      return;
    }
    const walkable = own.filter((item) => item.hasFloor !== false);
    if (walkable.length === 0) {
      notify(text("volume.goRoomNoFloor", { name: room.name }), "error");
      return;
    }
    // Стартовое место ищется тем же правилом, что при входе в объём: сетка
    // проб внутри контура и самое просторное место. Второго расчёта «где
    // встать» в сборке нет.
    const spot = volumeStart({ ...scene, rooms: walkable });
    savedViewResume();
    view = "person";
    person.x = spot.x;
    person.y = spot.y;
    person.yaw = spot.yaw;
    aroundLookAt(spot.x, spot.y);
    stanceRecheck();
    sync();
    placeHere();
    redraw();
    if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
  }

  syncTabs();
  syncRoomJump();

  // ——— сохранённые виды ———

  function savedCameraNow() {
    return { x: person.x, y: person.y, heightMm: camera().at.z, look: lookNow() };
  }

  function savedViewResume() {
    savedViewHold = null;
    savedEyeHeight = null;
  }

  function savedViewResumeIfMoved() {
    if (!savedViewApplying && savedViewHold && savedViewCameraMoved(savedViewHold, savedCameraNow())) savedViewResume();
  }

  function savedSnapshot() {
    return captureSavedView(getState(), savedCameraNow(), volumeParamsRead());
  }

  function savedFailure(error) {
    notify(error && error.message || strings.savedViews.invalid, "error");
  }

  function savedEditable() {
    return appAllows("editSavedViews", getState());
  }

  function savedContextStill(projectId, entry) {
    const project = getState().project;
    if (!project || project.id !== projectId || (entry && findSavedView(project, entry.id) !== entry)) {
      notify(strings.savedViews.changedProject, "info");
      return false;
    }
    return savedEditable();
  }

  function savedCommit(before, result, label) {
    if (!savedEditable() || before !== getState().project) return false;
    if (result.project === before) return true;
    canvasCommit(before, result.project, label);
    return getState().project !== before;
  }

  async function saveCurrentView() {
    if (!savedEditable() || scene.empty) return;
    const projectId = getState().project.id;
    await volumeParamsReady();
    if (closed || !savedContextStill(projectId)) return;
    const snapshot = savedSnapshot();
    const scheme = findScheme(getState().project, schemeId);
    const name = await uiPrompt({ title: strings.savedViews.save, value: scheme ? scheme.name : "", placeholder: strings.savedViews.name });
    if (name === null || closed || !savedContextStill(projectId)) return;
    try {
      const before = getState().project;
      const result = addSavedView(before, { ...snapshot, name });
      if (savedCommit(before, result, strings.savedViews.historyAdd)) {
        currentSavedId = result.savedView.id;
        syncSavedViews();
        notify(strings.savedViews.saved, "success");
      }
    } catch (error) { savedFailure(error); }
  }

  async function renameSavedView() {
    const before = getState().project;
    const entry = findSavedView(before, currentSavedId);
    if (!entry || !savedEditable()) return;
    const name = await uiPrompt({ title: strings.savedViews.rename, value: entry.name, placeholder: strings.savedViews.name });
    if (name === null || closed || !savedContextStill(before.id, entry)) return;
    try {
      const fresh = getState().project;
      if (savedCommit(fresh, updateSavedView(fresh, entry.id, { name }), strings.savedViews.historyUpdate)) {
        syncSavedViews();
        notify(strings.savedViews.renamed, "success");
      }
    } catch (error) { savedFailure(error); }
  }

  async function updateCurrentView() {
    const before = getState().project;
    const entry = findSavedView(before, currentSavedId);
    if (!entry || !savedEditable() || scene.empty) return;
    await volumeParamsReady();
    if (closed || !savedContextStill(before.id, entry)) return;
    const snapshot = savedSnapshot();
    const confirmed = await uiConfirm({ title: strings.savedViews.updateTitle, message: text("savedViews.updateMessage", entry), confirmLabel: strings.savedViews.update });
    if (!confirmed || closed || !savedContextStill(before.id, entry)) return;
    try {
      const fresh = getState().project;
      if (savedCommit(fresh, updateSavedView(fresh, entry.id, snapshot), strings.savedViews.historyUpdate)) {
        syncSavedViews();
        notify(strings.savedViews.updated, "success");
      }
    } catch (error) { savedFailure(error); }
  }

  async function removeSavedView() {
    const before = getState().project;
    const entry = findSavedView(before, currentSavedId);
    if (!entry || !savedEditable()) return;
    const confirmed = await uiConfirm({ title: strings.savedViews.removeTitle, message: text("savedViews.removeMessage", entry), confirmLabel: strings.savedViews.remove, confirmClass: "ui-btn ui-btn--danger" });
    if (!confirmed || closed || !savedContextStill(before.id, entry)) return;
    try {
      const fresh = getState().project;
      if (savedCommit(fresh, deleteSavedView(fresh, entry.id), strings.savedViews.historyDelete)) {
        currentSavedId = null;
        syncSavedViews();
        notify(strings.savedViews.removed, "success");
      }
    } catch (error) { savedFailure(error); }
  }

  async function applySavedView(viewId) {
    const projectId = getState().project && getState().project.id;
    const token = ++savedApplyToken;
    await volumeParamsReady();
    if (closed || token !== savedApplyToken || !getState().project || getState().project.id !== projectId) return;
    const entry = findSavedView(getState().project, viewId);
    const plan = savedViewApplyPlan(getState().project, entry);
    currentSavedId = entry ? entry.id : null;
    if (!plan.ok) {
      notify(strings.savedViews[plan.code] || strings.savedViews.invalid, "info");
      syncSavedViews();
      return;
    }
    savedViewApplying = true;
    try {
      // Настройки меняют сцену существующими дверями, затем новая камера
      // ставится последней: followScheme переносит прежнего человека сам.
      keyStop(null);
      riseStop();
      crouchStop();
      crouchLatch(false);
      touchCancel();
      stance = volumeStanceStart();
      setState(plan.patch);
      for (const [key, value] of Object.entries(plan.settings)) {
        if (key === "kind") volumeParamsKind(value);
        else if (key === "minimap") volumeParamsMinimap(value);
        else volumeParamsFlag(key, value);
      }
      screenPlaceRestore(schemeId, plan.camera);
      placeArrive(getState());
      savedEyeHeight = plan.camera.look.view === "person" && Number.isFinite(plan.camera.heightMm) ? plan.camera.heightMm : null;
      savedViewHold = savedCameraNow();
      sync();
      placeHere();
      redraw();
    } catch (error) {
      savedFailure(error);
    } finally {
      savedViewApplying = false;
      syncSavedViews();
    }
  }

  function stepSavedView(direction) {
    const next = nextSavedView(getState().project, currentSavedId, direction);
    if (next) void applySavedView(next.id);
  }

  function openSavedManager() {
    if (savedManager) return;
    const controls = createSavedViewControls("dialog");
    const dispose = () => { savedControls.delete(controls); savedManager = null; };
    savedManager = uiModal({
      title: strings.savedViews.title,
      body: controls.node,
      actions: [uiButton(strings.dialog.close, { on: { click: () => { const modal = savedManager; dispose(); if (modal) modal.close(); } } })],
      onCancel: dispose,
    });
    syncSavedViews();
  }

  function setSavedViewsCollapsed(collapsed) {
    volumeSavedPlateState.touched = true;
    volumeSavedPlateState.collapsed = collapsed;
    setSetting(VOLUME_SAVED_SETTING, collapsed);
    syncSavedViews();
  }

  function createSavedViewControls(kind) {
    const previous = uiIconButton("chevron", { class: "ui-btn volume__savedPrevious", label: strings.savedViews.previous, on: { click: () => stepSavedView(-1) } });
    const next = uiIconButton("chevron", { class: "ui-btn volume__savedNext", label: strings.savedViews.next, on: { click: () => stepSavedView(1) } });
    const select = uiEl("select", { class: "ui-input volume__savedSelect", attrs: { "aria-label": strings.savedViews.title }, on: { change: () => { if (select.value) void applySavedView(select.value); } } });
    const row = uiEl("div", { class: "volume__savedRow" }, [previous, select, next]);
    const editButtons = [];
    let save = null;
    let expand = null;
    if (kind === "field") {
      expand = uiIconButton("view", {
        class: "ui-btn volume__savedExpand",
        label: strings.savedViews.expand,
        attrs: { "aria-expanded": "false" },
        on: { click: () => { setSavedViewsCollapsed(false); select.focus({ preventScroll: true }); } },
      });
      row.append(
        uiIconButton("view", { label: strings.savedViews.manage, on: { click: openSavedManager } }),
        uiIconButton("chevron", {
          class: "ui-btn volume__savedCollapse",
          label: strings.savedViews.collapse,
          attrs: { "aria-expanded": "true" },
          on: { click: () => { setSavedViewsCollapsed(true); expand.focus({ preventScroll: true }); } },
        }),
      );
    } else {
      save = uiButton(strings.savedViews.save, { on: { click: () => void saveCurrentView() } });
      editButtons.push(
        uiButton(strings.savedViews.rename, { on: { click: () => void renameSavedView() } }),
        uiButton(strings.savedViews.update, { on: { click: () => void updateCurrentView() } }),
        uiButton(strings.savedViews.remove, { on: { click: () => void removeSavedView() } }),
      );
    }
    const actions = save ? uiEl("div", { class: "volume__savedActions" }, [save, ...editButtons]) : null;
    const node = uiEl("div", { class: "volume__saved" + (kind === "field" ? " volume__saved--field" : "") }, [
      kind === "column" ? uiEl("span", { class: "volume__toolsLabel", text: strings.savedViews.title }) : null,
      expand,
      row,
      actions,
    ]);
    const controls = { node, row, select, previous, next, save, editButtons, actions, expand, field: kind === "field", signature: "" };
    savedControls.add(controls);
    return controls;
  }

  function syncSavedViews() {
    const project = getState().project;
    const projectId = project && project.id;
    if (projectId !== savedProjectId) {
      savedProjectId = projectId;
      currentSavedId = null;
      savedApplyToken += 1;
      savedViewResume();
    }
    const entries = savedViewsInOrder(project);
    if (currentSavedId && !entries.some((entry) => entry.id === currentSavedId)) currentSavedId = null;
    const editable = savedEditable();
    const available = entries.filter((entry) => savedViewApplyPlan(project, entry).ok);
    const signature = JSON.stringify(entries.map((entry) => [entry.id, entry.name, entry.schemeId, Boolean(findScheme(project, entry.schemeId))]));
    // Плашка на поле остаётся там, где колонки нет или она приходит листом:
    // в полном экране и на узкой раскладке. В обычной раскладке сохранённые
    // виды живут во вкладке «Вид», и второй такой же строки над полем нет.
    const layout = getState().layout;
    const leftHidden = panelHidden("left");
    const fieldShown = bare() || layout === "mobile" || leftHidden;
    const columnShown = layout !== "mobile" && !leftHidden;
    for (const controls of savedControls) {
      const ownShown = controls.field ? fieldShown : columnShown;
      controls.node.hidden = !ownShown || (!editable && entries.length === 0);
      if (controls.expand) {
        const collapsed = volumeSavedPlateState.collapsed;
        controls.node.classList.toggle("is-collapsed", collapsed);
        controls.row.hidden = collapsed;
        controls.expand.hidden = !collapsed;
      }
      if (controls.signature !== signature) {
        const options = [uiEl("option", { text: entries.length ? strings.savedViews.choose : strings.savedViews.empty, attrs: { value: "" } })];
        for (const entry of entries) {
          const missing = !findScheme(project, entry.schemeId);
          options.push(uiEl("option", { text: String(entry.name || "") + (missing ? " — " + strings.savedViews.missingScheme : ""), attrs: { value: entry.id } }));
        }
        controls.select.replaceChildren(...options);
        controls.signature = signature;
      }
      controls.select.value = currentSavedId || "";
      controls.select.title = currentSavedId ? String((findSavedView(project, currentSavedId) || {}).name || "") : strings.savedViews.title;
      controls.previous.disabled = available.length === 0;
      controls.next.disabled = available.length === 0;
      if (controls.actions) controls.actions.hidden = !editable;
      if (controls.save) controls.save.disabled = scene.empty;
      for (const button of controls.editButtons) button.disabled = !currentSavedId;
      if (controls.editButtons[1]) controls.editButtons[1].disabled = !currentSavedId || scene.empty;
    }
  }

  // ——— вид ———

  // Поверхность жива и в чужом режиме — она только погасла, — поэтому клавиши
  // обязаны спрашивать, её ли сейчас экран. Правило то же, что у холста
  // (`canvasOnScreen`) и у чертежа: кто показан, того и клавиатура. Диалог
  // забирает её у всех троих: пока стопка не пуста, клавиши принадлежат ему.
  function ours() {
    return !closed && screenMode() === "volume" && uiDialogDepth() === 0;
  }

  function setView(next) {
    if (view === next) return;
    savedViewResume();
    // Переход к обзору ставит цель туда, где стоит человек: обзор нужен, чтобы
    // понять, где стоишь, а не чтобы потерять себя из виду.
    if (next === "around") {
      aroundFrame({ x: person.x, y: person.y, z: 1200 }, person.yaw, aroundAim(), VOLUME_AROUND_NEAR_MM);
    }
    // Клавиши высоты держат **руки**, а значат они в двух видах разное: в
    // обзоре пробел поднимает камеру, от первого лица он прыгает. Сменили вид
    // — отпустили: иначе вернувшийся в обзор поднимался бы без нажатия.
    riseStop();
    // Присед кнопкой — тоже: в обзоре та же кнопка значит «ниже», и
    // включённый присед повёз бы камеру к земле сам.
    crouchLatch(false);
    view = next;
    sync();
  }

  function fit() {
    if (scene.empty) return;
    savedViewResume();
    const fitted = volumeAroundFit(scene, viewport());
    aroundFrame(fitted.target, around.yaw, aroundAim(), fitted.distance);
    if (view !== "around") {
      view = "around";
      sync();
      return;
    }
    redraw();
  }

  /**
   * Взгляд обзора, возвращённый на чертёж (таск 195).
   *
   * Руками взгляд задирается к небу свободно — но «Обзор» и «Вся схема» это
   * **возврат**: они и так ставят цель и расстояние заново, и нажавший их ждёт
   * увидеть схему, а не небо, в котором остался взгляд. Поэтому взгляд тут не
   * положе умолчания обзора.
   *
   * Круче умолчания — не трогаем: смотреть на схему почти отвесно человек мог
   * выбрать сам, и возврат такой выбор не отнимает.
   */
  function aroundAim() {
    const home = (VOLUME_AROUND_PITCH_DEG * Math.PI) / 180;
    return Math.min(around.pitch, home);
  }

  // ——— обзор: одна дверь к состоянию и одна мера (таск 207, G311 и G312) ———
  //
  // Место и взгляд пишет **только** `aroundSet`, и он же считает меру
  // (`volumeAroundReach`). Поэтому мера не может протухнуть: нет пути, которым
  // камера сдвинулась бы, а число осталось прежним. Таким путём был полёт
  // таска 200 — слетев с тридцати метров в комнату, человек возил карту
  // двумя пальцами мерой тридцати метров.

  /** Единственная дверь к обзору: место и взгляд — руками, мера — счётом. */
  function aroundSet(eye, yaw, pitch) {
    around = { eye, yaw, pitch, distance: volumeAroundReach(eye, pitch) };
  }

  /** Куда смотрит обзор: точка пола под взглядом (мера её и задаёт). */
  function aroundTarget() {
    return volumeAroundTarget(around.eye, around.yaw, around.pitch, around.distance);
  }

  /** Кадрировать: встать так, чтобы смотреть на `target` с `distance`. */
  function aroundFrame(target, yaw, pitch, distance) {
    aroundSet(volumeAroundEye(target, yaw, pitch, distance), yaw, pitch);
  }

  /** Повернуть обзор на месте: то же правило, что у человека (`lookBy`). */
  function aroundTurn(yaw, pitch) {
    aroundSet(around.eye, yaw, pitch);
  }

  /**
   * Приблизиться или отойти (таск 207): камера **едет по взгляду** на долю
   * меры, а не подходит к цели на расстояние.
   *
   * Так колесо не умирает. До таска 207 оно уменьшало хранимое расстояние, и
   * у предела (`VOLUME_AROUND_MIN_MM`) приближаться становилось нечем: в
   * комнате колесо переставало делать что-либо вовсе. Шаг долей меры
   * приближает **всегда**: он сам мельчает вместе с нею и в ноль не упирается.
   *
   * `factor` приходит от общей двери жестов (`gestureWheel`,
   * `gesturePinchStep`): больше единицы — приблизились.
   */
  function aroundZoom(factor) {
    const next = volumeNavigationZoom(around, factor, scene);
    aroundSet(next.eye, next.yaw, next.pitch);
  }

  /** Сдвинуть обзор по полу: и камера, и точка под взглядом уезжают на столько же. */
  function aroundSlide(dx, dy) {
    aroundSet({ ...around.eye, x: around.eye.x + dx, y: around.eye.y + dy }, around.yaw, around.pitch);
  }

  /** Навести обзор на это место плана, не меняя ни взгляда, ни высоты. */
  function aroundLookAt(x, y) {
    const target = aroundTarget();
    aroundSlide(x - target.x, y - target.y);
  }

  function camera() {
    if (view === "person") {
      // Высота глаз — у стойки (G234): присел — ниже, прыгнул — выше.
      return { at: { x: person.x, y: person.y, z: savedEyeHeight === null ? volumeStanceEye(stance) : savedEyeHeight }, yaw: person.yaw, pitch: person.pitch };
    }
    // Камера обзора стоит сама: её место и есть состояние вида.
    return { at: { ...around.eye }, yaw: around.yaw, pitch: around.pitch };
  }

  // ——— общее место трёх режимов (G276) ———
  //
  // Разбор правила — у `volumePlanCentre` выше. Здесь две руки: встать туда,
  // откуда пришли, и оставить своё место тем, к кому уходим.

  /**
   * Пришли в объём: камера встаёт на середину того поля, с которого пришли.
   *
   * **Попали в стену — сдвигаем** (слова заказчика). Сдвигает то же правило,
   * что у переноса кликом по полу и по миникарте: `volumeMoveTo` выталкивает
   * тело из стены и ставит вплотную к её грани, а место теснее тела меняет на
   * ближайшее свободное (D39). Второго правила «куда можно встать» в сборке
   * нет, и заводить его здесь было бы третьим ответом на тот же вопрос.
   */
  function placeArrive(state) {
    if (scene.empty) return false;
    // Место общее на три режима и лежит в одном месте (таск 193, D59): его и
    // спрашиваем, кто бы его ни поставил — план, чертёж или память вида.
    // Прежде здесь спрашивали **мастерскую**, и только когда пришли из неё, —
    // отсюда и «не всегда работает»: прямой переход «Схема → Чертёж» не
    // переносил ничего. Молчит общее место только там, где моста нет вовсе
    // (схема без калибровки): тогда считается середина плана.
    const place = screenPlaceOf(schemeId);
    const want = place || volumePlanCentre(state.project, schemeId, viewport(), state.view);
    if (!want) return false;
    const moved = volumeMoveTo(scene, want, volumeStanceHead(stance));
    person.x = moved.x;
    person.y = moved.y;
    // Обзор смотрит на то же место: вид переключают, не выходя из режима, и
    // разойдись они — человек увидел бы со стороны не ту комнату, в которой
    // только что стоял.
    aroundLookAt(moved.x, moved.y);
    // ...а если в записи есть взгляд — встаём и смотрим туда же (таск 227).
    const looked = lookArrive(place && place.look, moved);
    // Встал присевший под низкое или вышел из-под него — решает новое место.
    stanceRecheck();
    syncWhere();
    return looked;
  }

  /**
   * Поставить взгляд из общей записи. `false` — взгляда в ней нет, и кадр
   * решает тот, кто звал (первый вход открывает объём всей схемой, таск 146).
   *
   * Обзор ставится **целиком**: глаз — туда же относительно человека, где он
   * и стоял, углы — сохранённые. Той же дверью (`aroundSet`), которой живёт
   * весь обзор, — второго способа посадить камеру в сборке нет, и заводить его
   * ради памяти нельзя. Глаза в записи нет (запись старая или от первого лица)
   * — берутся одни углы, камера остаётся там, где её поставил кадр.
   */
  function lookArrive(look, at) {
    if (!look) return false;
    const pitch = volumeClampPitch(look.pitch);
    if (look.view === "person") {
      person.yaw = look.yaw;
      person.pitch = pitch;
      if (view !== "person") {
        view = "person";
        riseStop();
      }
      return true;
    }
    if (look.eye) aroundSet({ x: at.x + look.eye.dx, y: at.y + look.eye.dy, z: look.eye.z }, look.yaw, pitch);
    else aroundTurn(look.yaw, pitch);
    if (view !== "around") {
      view = "around";
      riseStop();
    }
    return true;
  }

  /**
   * Где стоит человек — общему месту трёх видов, **и только пока объём на
   * экране** (дефект D61, таск 210).
   *
   * Говорится это кадром, как у плана и у мастерской: у трёх полей одно
   * правило — пишет тот, на кого смотрят. Прежде объём писал место на уходе из
   * режима, а уходом считал всякую смену экрана: поверхность живёт дальше за
   * кадром, и «Схема → Чертёж» тоже будила эту подписку. Чертёж после такого
   * вставал по камере, а не по схеме, которую человек только что двигал.
   *
   * Масштаба объём не касается — камера им не владеет, и у плана с чертежом он
   * остаётся тем, который человек выбрал сам (`screenPlaceSet` без `pxPerMm`).
   * Назад схема и чертёж встают сами, читая чужую запись: второй руки, которая
   * правила бы им вид, больше нет.
   */
  function placeHere() {
    if (scene.empty || screenMode() !== "volume") return;
    savedViewResumeIfMoved();
    screenPlaceSet("volume", schemeId, { x: person.x, y: person.y }, { look: lookNow(), open: openNow() });
  }

  /**
   * Что в доме открыто — в общую запись (таск 234, G352): двери и шторы.
   *
   * Списки собираются **только когда их меняли**: кадров в секунде шестьдесят,
   * а дверь открывают раз в минуту, и перебирать два множества на каждый кадр
   * незачем. В остальные кадры поле молчит, а запись бережёт прежнее — то же
   * правило, по которому объём бережёт чужой масштаб (T227).
   */
  function openNow() {
    if (openRev === openSaid) return undefined;
    openSaid = openRev;
    return { doors: [...openDoors], sheers: [...openCurtains] };
  }

  /**
   * Куда смотрит камера — **та, которой смотрят** (таск 227, G339). Слово
   * заказчика: «направление камеры сохраняй».
   *
   * Углы берутся у вида, который на экране, и вид назван в самой записи: у
   * первого лица и у обзора своя пара углов, и наклон обзора (−42° в пол) в
   * первом лице значил бы «уткнуться под ноги». Взгляда погасшего вида в
   * записи нет нарочно: человек его не видел и вернётся не к нему — вернётся он
   * к тому, которым уходил. Переключит вид руками — получит умолчание этого
   * вида, как и сегодня.
   *
   * У обзора записан ещё и сам глаз — **смещением от человека** и своей
   * высотой. Одних углов там мало: обзор вертится и летает на месте, его
   * камера живёт отдельно от тела, и повернувшийся да отошедший смотрит на дом
   * со стороны, а не на себя. Разбор, почему смещением, — в `screenPlace.js`.
   */
  function lookNow() {
    if (view === "person") return { view: "person", yaw: person.yaw, pitch: person.pitch };
    return {
      view: "around",
      yaw: around.yaw,
      pitch: around.pitch,
      eye: { dx: around.eye.x - person.x, dy: around.eye.y - person.y, z: around.eye.z },
    };
  }

  function viewport() {
    return { width: Math.max(1, stage.clientWidth), height: Math.max(1, stage.clientHeight) };
  }

  // ——— кадр ———

  /** Плотность кадра с учётом настройки «Плотность холста» (правка 2026-12-05). */
  function screenRatio() {
    const chosen = volumeParamsRead().dpr;
    const cap = chosen === "auto" || chosen === undefined ? VOLUME_RATIO_MAX : Number(chosen);
    return volumeRatio(typeof window !== "undefined" ? window.devicePixelRatio : 1, cap > 0 ? cap : VOLUME_RATIO_MAX);
  }

  function resize() {
    if (!(stage.clientWidth > 0) || !(stage.clientHeight > 0)) return;
    const ratio = screenRatio();
    const box = viewport();
    node.style.width = box.width + "px";
    node.style.height = box.height + "px";
    node.width = Math.round(box.width * ratio);
    node.height = Math.round(box.height * ratio);
    backingRatio = ratio;
    rain.resize(box.width, box.height, ratio);
    placeFps();
    placeStance();
    // Спрятали левую колонку ручкой — поле стало шире, и сохранённые виды
    // должны переехать из колонки в плашку. Своего события у ручки нет;
    // ширину поля сторожит этот же `resize` (`stageWatch`).
    syncSavedViews();
    redraw();
  }

  /**
   * Сенсорная оснастка встала или сдвинулась — считается здесь, а не однажды
   * при показе: планшет повернули, страницу развернули во весь экран, окно
   * потянули. Поэтому место пересчитывается там же, где меряется поле, — в
   * `resize()`, и ещё раз в `sync()`, когда оснастку только показывают.
   *
   * Сами кнопки стоят по мерам `volume.css`; здесь меряется **зазор миникарты**
   * (`volumeMinimapBox`, довод `room`): от низа угловых кнопок слева сверху до
   * строки стойки над джойстиком взгляда.
   */
  function placeStance() {
    minimapRoom = stanceBox.hidden ? null : touchMinimapRoom();
    // Карточка метки уступает кнопкам и площадкам (G21): их место только что
    // сменилось — сменилось и её.
    placeCard();
  }

  /** Зазор под миникарту в левой части поля при сенсорной оснастке. */
  function touchMinimapRoom() {
    const box = viewport();
    const origin = stage.getBoundingClientRect ? stage.getBoundingClientRect() : { left: 0, top: 0 };
    const rectOf = (element) => {
      if (!element || element.hidden || !element.getBoundingClientRect) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
    };
    const gap = 10;
    let top = 0;
    for (const rect of [rectOf(paramsButton.node), rectOf(hintPlate.node), rectOf(fpsPlate.node)]) {
      if (rect && rect.left < box.width / 2) top = Math.max(top, rect.bottom + gap);
    }
    // Снизу — след джойстика хода в левом углу (правка после сборки
    // сценариев): его место — мерой круга, а не прямоугольником: след прячется,
    // пока палец ведёт, и карта под рукой прыгать не должна.
    return { top, bottom: box.height - VOLUME_STICK_EDGE_PX - VOLUME_STICK_RADIUS * 2 - gap };
  }

  // ——— час суток: один снимок на секунду ———

  /** Сцена, тень и свет меняются вместе: все трое держатся за геометрию. */
  function setScene(state) {
    const was = scene;
    glScene = glOn();
    scene = sceneOf(state) || scene;
    // Память пачки переезжает из сцены в запас и обратно **здесь** — там, где
    // сцена меняется (таск 285): это единственное место, которое знает и
    // прежнюю сцену, и новую.
    if (scene !== was) fallWarmKeep(was);
    // Пол под ногами считается по сцене: пересобрали — прежний ответ и зарок
    // падения устарели (таск 229, G342).
    fallSnap = null;
    fallAt = null;
    // Линейка целится в грани (таск 237, 283): грани сменились — прежний ответ
    // луча и пойманный угол к этой сцене не относятся.
    measureSeenDrop();
    refreshShadow();
  }

  function refreshShadow() {
    const at = hour ? hour.shadow : null;
    shadow = volumeShadowFaces(scene.shadowBoxes, at, [], (hour && hour.tint.land) || undefined);
    spots = volumeSunSpotFaces(scene.sunSpots, at);
    moonSpots =
      hour && volumeParamsRead().physical !== false ? volumeMoonSpotFaces(scene.sunSpots, hour.moonLight, scene.rooms) : [];
  }

  /**
   * Рассвет и закат этого объекта: по координатам (таск 188) или умолчанием —
   * и **на ту дату, которая стоит на часах объёма** (G289), а не на сегодня.
   * Сегодня бралось до таска 190, и тогда поле даты не двигало бы ничего:
   * зимний рассвет считался бы по летнему дню.
   */
  function dayTimes(nowMs) {
    const at = nowMs === undefined ? Date.now() : nowMs;
    const stamp = volumeClockStamp(volumeParamsClock(at), at);
    const site = volumeSiteOf(getState().project);
    return { site, stamp, times: volumeDayTimes(site, volumeDayDateOf(stamp.day)) };
  }

  /** Снимок часа. Нет его — считается; есть — берётся готовым. */
  function hourNow() {
    return hour || refreshHour();
  }

  function refreshHour() {
    const at = Date.now();
    const { site, stamp, times } = dayTimes(at);
    // Погода на этот миг часов (правка после сборки сценариев): сезон, небо,
    // туман и осадки — по выбору в опциях или сами, по дате и часу.
    const weather = weatherAt(appWeatherRead(), clockStampMs(stamp), site.latDeg);
    hour = volumeMood({
      minutes: stamp.minutes,
      times,
      topDeg: site.topDeg,
      kind: volumeParamsRead().kind,
      weather,
    });
    refreshShadow();
    syncClockLine(stamp, at);
    return hour;
  }

  /**
   * Что написано в полосе часов (таск 191, G300).
   *
   * Снимок приходит готовым — тот самый, которым покрашено небо: второго счёта
   * времени у поля нет. Подсказка на полосе — та же строка, что в окне
   * параметров (`volumeParamsLine`): она отвечает на вопрос «почему не идёт»,
   * когда время остановлено, и на «как быстро идёт» при ускорении.
   */
  function syncClockLine(stamp, nowMs) {
    clockNode.hidden = scene.empty;
    if (scene.empty) return;
    const value = text("volume.clockCorner", {
      date: volumeDateShort(stamp.day),
      time: volumeClockText(stamp.minutes),
    });
    const line = volumeParamsLine(volumeParamsClock(nowMs), stamp.minutes, hour ? hour.phase : null);
    // **Пишем, только когда написанное изменилось** (таск 192). Полоса живёт в
    // снимке часа, а снимок с отметкой «Плавные светила» считается тридцать раз
    // в секунду — без этой проверки узел переписывался бы тридцать раз в
    // секунду ради той же минуты: лишние перерисовки строки и повторное
    // объявление `aria-label` читалкой. Минута на полосе меняется ровно так
    // часто, как идёт время: раз в секунду при ×60 и шестнадцать раз при ×960.
    if (clockSaid.value === value && clockSaid.line === line) return;
    clockSaid = { value, line };
    clockTime.textContent = value;
    // Строка часов — кнопка со своей подсказкой, и без этого она закрыла бы
    // подсказку полосы: почему время стоит и как быстро идёт.
    clockTime.title = line;
    clockNode.title = line;
    clockNode.setAttribute("aria-label", line);
  }

  /**
   * Климат у часов: от первого лица — температура, влажность и CO₂ того
   * помещения, где стоит человек (`simClimate`), на улице — улица. Дом не
   * идёт и климата нет — строки нет.
   */
  function syncAir() {
    const climate = view === "person" && homeOn() ? simClimate() : null;
    // Помещение без потолка (балкон) — улица и для воздуха.
    const found = climate ? volumeRoomAt(scene, person) : null;
    const room = found && found.hasCeiling !== false ? found : null;
    const own = room && room.roomId && climate.rooms ? climate.rooms[room.roomId] : null;
    // Место для строки и окошка за ней: помещение — со своим именем, улица —
    // с тем, задана ли её погода руками (окошку нужна дорога назад, к погоде).
    let place = null;
    if (own) {
      const named = findRoom(getState().project, room.roomId);
      place = { kind: "room", roomId: room.roomId, name: named ? String(named.name || "") : "", t: own.t, rh: own.rh, co2: own.co2 };
    } else if (climate && climate.outdoor && !room) {
      const chosen = appWeatherRead();
      place = {
        kind: "street",
        tempC: climate.outdoor.tempC,
        humidity: climate.outdoor.humidity,
        manualTemp: chosen.tempC !== null && chosen.tempC !== undefined,
        manualHumidity: chosen.humidity !== null && chosen.humidity !== undefined,
      };
    }
    air.sync(place);
  }

  /**
   * Таймер часа. Стоит он ровно тогда, когда времени есть куда идти: поле на
   * экране и время не остановлено. Во всех остальных случаях таймера нет
   * вовсе — это и есть «при фиксированном времени фон не пересчитывается».
   */
  function syncClock() {
    const chosen = volumeParamsRead();
    // Нужен ли таймер и как часто — одно правило (`volumeClockEvery`), и оно
    // проверяется тестом: «при стоячем времени ноль пересчётов» — требование, а
    // не следствие.
    const every = volumeClockEvery({
      on: !closed && screenMode() === "volume",
      clock: chosen.clock,
      smooth: chosen.smooth,
    });
    if (every === hourEvery) return;
    if (hourTick && typeof clearInterval === "function") clearInterval(hourTick);
    hourTick = 0;
    hourEvery = null;
    if (every === null) return;
    if (typeof setInterval !== "function") return;
    hourEvery = every;
    hourTick = setInterval(() => {
      if (closed) return;
      refreshHour();
      redraw();
    }, every);
  }

  /** Правку в окне параметров поле принимает одним путём: час заново и кадр. */
  function paramsChanged() {
    // Отметки дома и карточки (таск 09 сценариев) сверяются по переходу: часы
    // переводят часто, а пересобирать карточку-пульт на каждый перевод нельзя
    // — под пальцем ползунок.
    const chosen = volumeParamsRead();
    fpsPlate.sync(screenMode() === "volume");
    if (chosen.linkArrows !== linkArrowsShown) {
      linkArrowsShown = chosen.linkArrows;
      rebuildOverlay();
      redraw();
    }
    // «Плотность холста» меняет размер холста: без `resize` новая настройка
    // ждала бы следующей смены поля.
    if (chosen.dpr !== dprShown) {
      dprShown = chosen.dpr;
      resize();
      redraw();
    }
    if (chosen.simulation !== homeParams.simulation || chosen.hideCard !== homeParams.hideCard) {
      const home = chosen.simulation !== homeParams.simulation;
      homeParams = { simulation: chosen.simulation, hideCard: chosen.hideCard };
      if (home) homeEnsure();
      syncCard();
      syncHint();
    }
    // «Все этажи» (таск 202) — единственная отметка окна, которая меняет саму
    // **сцену**, а не её показ: этажи приходят гранями, деревом порядка, тенью
    // и пятнами, и собрать их можно только заново. Сверяется это с тем, что в
    // сцене уже лежит, а не с отметкой: отметка бывает взведена и там, где
    // стопки нет (у открытой схемы не задан этаж), и тогда пересобирать нечего.
    //
    // **«Снять крышу»** (таск 212) — вторая такая отметка: она меняет грань
    // потолка, то есть саму сцену. Сверяется она так же — с тем, что в сцене
    // уже лежит: двусторонний потолок значит, что крыша на месте.
    const state = getState();
    const roofOff = volumeParamsRead().roofOff === true;
    // Крыша в сцене есть, если **хоть один** потолок двусторонний. Искать
    // «первую грань потолочного цвета» нельзя: тем же цветом крашен низ плиты,
    // и он односторонний всегда — на нём сверка и застревала, а отметка не
    // доезжала до кадра.
    // Крашеный потолок (покраска) — тоже потолок: спрашивать цвет нельзя,
    // иначе крашеный дом пересобирался бы на каждой сверке.
    const roofed = (scene.faces || []).some((face) => volumeIsCeiling(face) && face.both === true);
    const ceilings = (scene.faces || []).some((face) => volumeIsCeiling(face) && face.n.z < 0);
    // «Прозрачные объекты» (правка после сборки сценариев) — тоже сама сцена:
    // прозрачность у граней, и пересобрать их можно только заново. С правки
    // 2026-12-04 отметка одинаково значит для обеих отрисовок, поэтому сверка
    // больше не спрашивает, какая из них работает.
    const clearChanged = !scene.empty && scene.objectsClear !== undefined && scene.objectsClear !== (volumeParamsRead().objectsClear !== false);
    // Отметку «Свет и тени» взвели, а библиотеки ещё нет — грузим (`glStart`).
    if (chosen.gl !== false && !gl) glStart();
    if (stacking(state) !== Boolean(scene.stackMm) || (ceilings && roofOff === roofed) || clearChanged || glOn() !== glScene) {
      setScene(state);
      rebuildOverlay();
      stanceRecheck();
      sync();
    }
    refreshHour();
    syncClock();
    placeStance();
    // Отметка «Проходить сквозь стены» меняет не только картинку: подсказка
    // говорит про другое, а снятые стены поднимают того, кому не давали встать.
    syncHint();
    stanceRecheck();
    walkSchedule();
    redraw();
  }

  /**
   * Слова на кнопках стойки. **В обзоре те же две кнопки значат «выше» и
   * «ниже»** (таск 192, таск 200) — это одна оснастка в двух руках, и вторых
   * кнопок для полёта камеры не заводится.
   *
   * Это и есть ответ на «куда переезжают кнопки стойки на планшете»: никуда.
   * Они стоят в том же углу поля, в обоих видах, и меняют только подписи —
   * клавиш у планшета нет вовсе, а пробел с Control нажать там нечем.
   */
  function syncStanceWords() {
    const fly = view === "around";
    const up = fly ? strings.volume.flyUp : strings.volume.jump;
    const down = fly ? strings.volume.flyDown : strings.volume.crouch;
    jumpButton.title = fly ? strings.volume.flyUpHint : strings.volume.jumpHint;
    jumpButton.setAttribute("aria-label", up);
    crouchButton.title = fly ? strings.volume.flyDownHint : strings.volume.crouchHint;
    crouchButton.setAttribute("aria-label", down);
    // Нажата ли — вопрос только приседа: «Ниже» в обзоре держат, а не
    // переключают, и сказать «нажата» про неё нечего.
    if (fly) crouchButton.removeAttribute("aria-pressed");
    else crouchButton.setAttribute("aria-pressed", crouchLatched ? "true" : "false");
  }

  function paint() {
    if (!ctx || closed) return;
    const fpsMeter = fpsPlate.meter;
    const paintFrom = fpsMeter ? performance.now() : 0;
    paintScene();
    if (fpsMeter) fpsMeter.frame(paintFrom, performance.now(), shownStale && gl ? gl.triangles() : shown.length, moving());
  }

  // Плотность этого кадра (`volumeMotionRatio`): на ходу пальцем — пониже, и
  // холст под неё переразмечается; встали — чёткий кадр по таймеру. Память
  // плотности — у `touching` выше: её читает и `resize()`.
  function paintRatio() {
    const full = screenRatio();
    const spot = camera();
    const key = [spot.at.x, spot.at.y, spot.at.z, spot.yaw, spot.pitch].map((value) => Math.round(value * 1000)).join(",");
    const time = now();
    const stirred = lastCameraKey !== null && key !== lastCameraKey;
    const moving = stirred && time - lastPaintAt < VOLUME_MOTION_GAP_MS;
    if (stirred) lastCameraMoveAt = time;
    lastCameraKey = key;
    lastPaintAt = time;
    const ratio = volumeMotionRatio(full, { moving, touch: touching });
    if (ratio !== backingRatio) {
      const box = viewport();
      node.width = Math.round(box.width * ratio);
      node.height = Math.round(box.height * ratio);
      backingRatio = ratio;
    }
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer =
      ratio < full && typeof setTimeout === "function"
        ? setTimeout(() => {
            settleTimer = null;
            if (!closed) redraw();
          }, VOLUME_MOTION_SETTLE_MS)
        : null;
    return ratio;
  }

  function paintScene() {
    // Где стоит человек — общему месту трёх видов (G276, D61). На кадр это одно
    // присваивание, и только на своём режиме: запись из погасшего поля отняла
    // бы место у того, на которое смотрят.
    placeHere();
    const ratio = paintRatio();
    const box = viewport();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, node.width, node.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const spot = camera();
    const at = hourNow();
    // Фон — настоящая панорама вокруг дома (G208): он знает о камере её
    // направление и больше ничего, и поворачивается вслед за головой. Про время
    // он не считает ничего — час приходит готовым снимком.
    // Земля сцены приходит фону одним прямоугольником (D52): по ней он знает,
    // где кончается плита, и не рисует на земле ничего ближе её кромки.
    volumeDrawBackdrop(ctx, box, spot, at, scene.landMm, scene.groundMm || 0);
    if (scene.empty) {
      shown = [];
      shownStale = false;
      return;
    }
    // Кружок «вы здесь» рисуется только в обзоре: от первого лица человек и
    // так знает, где стоит, а под ногами кружок закрыл бы пол.
    const marker = view === "around" ? volumeMarkerFaces({ x: person.x, y: person.y }, person.yaw) : [];
    // Тень дома идёт в кадр `extra`, а не гранью сцены: её кладёт час (таск
    // 181). Ярус у неё свой (`VOLUME_LAYER_SHADOW`), и пол помещения ложится
    // поверх неё правилом яруса, а не дальностью середин — дефект D49. Тем же
    // путём и теми же `extra` идут солнечные пятна от проёмов (таск 196), ярус
    // у них `VOLUME_LAYER_SUN` — выше полов, ниже тел.
    // Свет дома (таск 09 сценариев): свечение тел и свет комнаты — доводом
    // кадра, без пересборки сцены. Дом не идёт — довода нет, и кадр тот же.
    // Контекст видеокарты потерян — рисовальщик снимается, сцена пересобирается
    // под прежнюю отрисовку следующим кадром, а этот рисуется ею же.
    if (gl && gl.lost()) glStop();
    const byGl = glOn() && glScene;
    const lights = homeLights(at, byGl);
    const roofGone = volumeParamsRead().roofOff === true;
    let picture = null;
    if (byGl) {
      shownExtra = [...overlay, ...marker, ...lights.signs];
      const chosenDpr = volumeParamsRead().dpr;
      const glRatio = glResolution.read({
        full: ratio,
        automatic: chosenDpr === "auto" || chosenDpr === undefined,
        moving: moving() || Boolean(look) || now() - lastCameraMoveAt < VOLUME_MOTION_SETTLE_MS,
        time: now(),
      });
      // Накладки рисуются в полной плотности. Уменьшается только тяжёлая
      // 3D-сцена; после прекращения движения нужен один чёткий кадр.
      if (glRatio < ratio && typeof setTimeout === "function") {
        if (settleTimer !== null) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          settleTimer = null;
          if (!closed) redraw();
        }, VOLUME_MOTION_SETTLE_MS);
      }
      picture = gl.draw({
        scene,
        eye: spot,
        box,
        ratio: glRatio,
        mood: at,
        // Без «Физического света» подробные источники молчат: помещение
        // светлеет ровной заливкой (roomLight), как в запасном рисовальщике.
        lamps: lights.setting && lights.light ? volumeMeshLamps(scene, lights.light, lights.live) : [],
        glow: lights.light ? lights.light.glow : null,
        roomLight: lights.roomLight,
        physical: lights.setting,
        fastLight: volumeParamsRead().fastLight === true,
        // Ступень теней («Тени» в параметрах): оснастка видеокарты собирается
        // под неё, поэтому смена ступени — довод кадра, а не пересборка сцены.
        shadows: volumeParamsRead().shadows,
        skyDecals: lights.skyDecals || null,
        skyWindows: lights.skyWindows || null,
        extra: shownExtra,
      });
    }
    if (picture) {
      // Сцена видеокарты ложится в тот же кадр между фоном и накладками:
      // порядок слоёв и снимок вида остаются одним холстом.
      shownStale = true;
      volumeDrawHouse(ctx, box, spot, at, scene, "before", roofGone);
      ctx.drawImage(picture, 0, 0, box.width, box.height);
    } else {
      shownStale = false;
      shown = volumeFrame(scene, spot, box, [...shadow, ...spots, ...moonSpots, ...overlay, ...marker, ...lights.signs], at.tint, lights.light);
      // Дом вокруг квартиры (правка 2026-11-20): часть до сцены и часть после —
      // правило порядка у `volumeHouseParts`. «Снять крышу» снимает и его верх.
      volumeDrawHouse(ctx, box, spot, at, scene, "before", roofGone);
      volumeDraw(ctx, shown);
    }
    volumeDrawHouse(ctx, box, spot, at, scene, "after", roofGone);
    syncRain(at);
    syncAir();
    // Второй проход фона: вещи, которые ближе кромки плиты, дом закрыть не
    // может — они перед ним (таск 199, разбор у `volumeDrawBackdrop`). Внутри
    // плиты проход пуст, то есть у ходящего по дому его нет вовсе.
    volumeDrawBackdropNear(ctx, box, spot, at, scene.landMm, scene.groundMm || 0);
    // Миникарта — поверх кадра и после него: это накладка, а не часть сцены.
    if (view === "person") paintMinimap(box);
    // Отрезок линейки — тоже накладка, и поверх миникарты: мерку читают
    // числом, и прятать её под картой нельзя (таск 237).
    if (measuring()) paintMeasure(box);
    syncAim();
    // Лампа ещё разгорается или гаснет — нужен следующий кадр. Улеглось —
    // кадров больше не заказывается, и поле снова молчит до события.
    if (lights.busy) redraw();
    // Показ уставки гаснет сам — одним кадром по времени (`syncSetpoint`).
    syncSetpoint(lights.until === undefined ? null : lights.until);
  }

  /**
   * Свет дома на этот кадр: плавный (`lightFadeLive`) и — по отметке
   * «Физический свет» — пятнами (`volumeLiveLight`). `busy` — свет ещё в пути.
   * `signs` — признаки работы остальных вещей: диоды и потоки
   * (`volumeLiveSigns`, правка после сборки сценариев).
   *
   * При физическом свете в нём и **небо** — тон часа `at.tint` (правка «Для
   * солнца и Луны тоже примени физический свет»): комнату светят её окна, и
   * это есть и без запущенного дома.
   */
  /**
   * Осадки поверх кадра: снаружи — по всему полю (обзор, улица от первого
   * лица); в доме — только там, где в кадре улица: за окном, в открытой двери
   * («Снег и дождь не видно в окно, если ты дома, надо поправить»). Комнату
   * закрывает маска (`volumeRainMask`), собранная по тому же кадру.
   */
  function syncRain(at) {
    const weather = at && at.weather;
    const kind = weather && weather.snow > 0 ? "snow" : weather && weather.rain > 0 ? "rain" : null;
    const strength = kind === "snow" ? weather.snow : kind === "rain" ? weather.rain : 0;
    rain.set(kind, strength, Math.min(1, (Number(at && at.tint && at.tint.share) || 0) / VOLUME_NIGHT_SHARE));
    const on = Boolean(kind) && !scene.empty;
    // На балконе без потолка — под небом: снег идёт по всему полю.
    const here = on && view === "person" ? volumeRoomAt(scene, person) : null;
    const indoors = Boolean(here) && here.hasCeiling !== false;
    rain.mask(indoors ? frameShown() : null);
    rain.show(on);
  }

  /**
   * Многоугольники кадра для щелчка, прицела и маски дождя. У прежней
   * отрисовки это сам кадр; у видеокарты их нет, и они считаются здесь — по
   * требованию и раз на кадр, без света (свет на попадание не влияет).
   */
  function frameShown() {
    if (!shownStale) return shown;
    shownStale = false;
    shown = scene && !scene.empty ? volumeFrame(scene, camera(), viewport(), shownExtra, hourNow().tint, null) : [];
    return shown;
  }

  /** Поднять рисовальщик видеокарты: раз на поверхность, не вышло — молча прежняя отрисовка. */
  function glStart() {
    if (glAsked || gl || closed) return;
    glAsked = true;
    volumeGlLoad().then((library) => {
      if (!library || closed || gl) return;
      try {
        gl = volumeGlMake(library);
      } catch (error) {
        gl = null;
        return;
      }
      if (glOn()) rebuildScene();
    });
  }

  function glStop() {
    if (!gl) return;
    try {
      gl.drop();
    } catch (error) {
      // Потерянный контекст освобождать нечем.
    }
    gl = null;
    if (glScene && !closed) setTimeout(() => !closed && rebuildScene(), 0);
  }

  function homeLights(at, byGl = false) {
    // Видеокарта светит сама: пятна и тени многоугольниками ей не нужны, а
    // «что горит и с какой силой» она берёт из того же ответа (`lamps`, `glow`).
    //
    // **Отметка «Физический свет» действует и здесь** (правка 2026-12-05): до
    // неё для видеокарты она всегда значила «выключена», и галочка молчала.
    // Включена — подробные источники и их тени; выключена — ровная заливка
    // помещения (`roomLight`), как заливка старого рисовальщика без пятен.
    const setting = volumeParamsRead().physical !== false;
    const physical = !byGl && setting;
    const sky = physical ? { tint: at.tint } : {};
    // Небо светит окна и при выключенном доме: сетка оконных пятен берётся у
    // того же `volumeLiveLight` без ламп (он помнит декали сцены).
    const skyLight = byGl && setting ? volumeLiveLight(scene, null, { physical: true, tint: at.tint }) : null;
    const windows = skyLight ? { skyDecals: skyLight.skyDecals, skyWindows: skyLight.windows } : null;
    if (!homeTarget) {
      setpoints.clear();
      return {
        light: physical ? volumeLiveLight(scene, null, { physical, ...sky }) : null,
        busy: false,
        signs: [],
        until: null,
        setting,
        roomLight: null,
        ...windows,
      };
    }
    const faded = lightFadeLive(homeTarget, homeFade, now());
    // Табло термостата (таск 257): три секунды после смены уставки на нём
    // показана заданная температура. Память «меняли только что» — здесь, у
    // поверхности, и больше нигде: в объект не идёт ничего (ADR 015).
    const shown = volumeSetpointShow(homeTarget, setpoints, now());
    const light = volumeLiveLight(scene, faded.live, { physical, ...sky });
    return {
      light,
      live: faded.live,
      busy: faded.busy,
      signs: volumeLiveSigns(scene, homeTarget, [], shown.marks),
      until: shown.until,
      setting,
      // Светлоту помещений считает `volumeLiveLight` и без физического света —
      // её же берёт ровная заливка видеокарты.
      roomLight: byGl && !setting && light ? { shares: light.rooms, rgb: light.roomRgb || null } : null,
      ...(windows || {}),
    };
  }

  /**
   * **Кадр по времени — один и короткий** (таск 257). Показ уставки обязан сам
   * погаснуть, а стоячее поле кадров не просит: вечного таймера под это не
   * заводится, и таймера на метку — тоже. Таймер один на поверхность и стоит
   * до **ближайшего** погасания: проснувшись, кадр пересчитает остальные сам.
   */
  function syncSetpoint(until) {
    if (until === setpointAt) return;
    if (setpointTimer !== null) clearTimeout(setpointTimer);
    setpointTimer = null;
    setpointAt = until;
    if (until === null || typeof setTimeout !== "function") return;
    setpointTimer = setTimeout(() => {
      setpointTimer = null;
      setpointAt = null;
      if (!closed) redraw();
    }, Math.max(1, until - now()));
  }

  // ——— миникарта (G212) ———
  //
  // «а на виде от 1 лица сделай в левом нижнем углу миникарту — вид сверху».
  // На ней **только план и местоположение** (прямой ответ заказчика: «Только
  // схема и местоположение») — ни меток, ни подписей помещений: миникарта
  // отвечает на «где я и куда смотрю», а что где висит, видно в самом кадре.
  //
  // Рисует её **тот же `drawDrawing`, что и план** (стены с толщиной, проёмы,
  // объекты пола), через мост «пиксель равен миллиметру» — второй отрисовки
  // чертежа в сборке нет. Буквы углов и подписи объектов отпадают сами: у них
  // свои пороги в экранных точках, и на миникарте стена короче порога.

  function paintMinimap(box) {
    const bounds = scene.boundsMm;
    const spot = volumeMinimapView(box, bounds, volumeParamsRead().minimap, minimapRoom);
    if (!spot) return;
    const place = spot.place;
    const state = getState();
    ctx.save();
    ctx.beginPath();
    ctx.rect(place.x, place.y, place.width, place.height);
    ctx.fillStyle = "rgba(255, 255, 255, 0.86)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(31, 35, 40, 0.35)";
    ctx.stroke();
    ctx.clip();
    const zoom = spot.zoom;
    const view = { zoom, offsetX: spot.offsetX, offsetY: spot.offsetY };
    // Без букв углов: на накладке в двести точек они слипаются в кашу, а
    // заказчик просил «только схема и местоположение». Имён вещей здесь нет не
    // по этому доводу — их нет на чертеже вовсе (таск 258, G399).
    drawDrawing(ctx, {
      project: state.project,
      schemeId,
      bridge: drawingUnitBridge(view),
      letters: false,
      // Спрятанное не всплывает и на миникарте: она показывает то же поле,
      // только сверху (таск 154, G223).
      objects: state.objectsShown !== false,
      hiddenObjectIds: state.hiddenObjectIds,
    });
    // Местоположение и направление взгляда. Направление показать надо: без него
    // точка отвечает на половину вопроса, и миникарта становится бесполезной.
    const at = { x: view.offsetX + person.x * zoom, y: view.offsetY + person.y * zoom };
    const colour = "rgb(" + VOLUME_MARKER_RGB.join(",") + ")";
    const reach = 13;
    ctx.beginPath();
    ctx.moveTo(at.x + Math.cos(person.yaw) * reach, at.y + Math.sin(person.yaw) * reach);
    ctx.lineTo(
      at.x + Math.cos(person.yaw + 2.5) * reach * 0.8,
      at.y + Math.sin(person.yaw + 2.5) * reach * 0.8,
    );
    ctx.lineTo(
      at.x + Math.cos(person.yaw - 2.5) * reach * 0.8,
      at.y + Math.sin(person.yaw - 2.5) * reach * 0.8,
    );
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(at.x, at.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = colour;
    ctx.stroke();
    ctx.restore();
  }

  // ——— выделение ———
  //
  // Выделение **общее с планом**, и живёт оно там же, где жило, — в состоянии
  // сеанса. Окно его только читает и ставит; ни объект, ни история от этого не
  // меняются (G68).

  function selectedIds() {
    return getState().selectedMarkIds || [];
  }

  function select(markId) {
    const current = selectedIds();
    const next = markId ? [markId] : [];
    if (current.length === next.length && current.every((id, index) => id === next[index])) return;
    setState({ selectedMarkIds: next });
  }

  // ——— выбранный канал (таск 177, G274) ———
  //
  // Слова заказчика: «обрабатывай клик на каждый канал отдельно рисуя стрелки
  // только на соответствующий канал».
  //
  // **Что значит «канал выделен».** Это не второе выделение рядом с первым:
  // выделена по-прежнему метка — та же, что в списке меток и на плане, — а
  // канал говорит, **какой клавишей** на неё смотрят. Поэтому он и живёт
  // здесь, в переменной окна, рядом с раскрытыми дверями и стойкой: в объект не
  // попадает ничего (G68), в состояние сеанса — тоже ничего, потому что список
  // меток и план про клавиши не знают и знать им незачем.
  //
  // Держится он за свою метку: выделили другую вещь (хоть здесь, хоть на плане,
  // хоть в списке) — канал снимается сам, и картина связей возвращается целиком.
  let channelPick = null;

  /** Канал под точкой кадра — или `null`: клавиша должна быть видна. */
  function channelAt(at) {
    if (!at || scene.empty) return null;
    return volumeChannelAt(frameShown(), at.x, at.y);
  }

  /**
   * Сколько клавиш нарисовано у метки: спрашивается у её же тела
   * (`volumeModelKeys`), второго счёта клавиш в сборке нет. Одна клавиша —
   * особый случай отбора связей (таск 191, D50).
   */
  function keysOf(markId) {
    const place = markId ? volumeMarkPlace(scene, markId) : null;
    return volumeModelKeys(place && place.model);
  }

  function pickChannel(found, quiet = false) {
    const was = channelPick;
    const same = was && found && was.markId === found.markId && was.channel === found.channel;
    channelPick = found || null;
    // Кадр пересобирается здесь, а не состоянием: щелчок по второй клавише той
    // же метки выделения не меняет, и подписка молчала бы.
    if (!same) syncSelection();
    // При запущенном доме щелчок по клавише — нажатие (таск 09 сценариев), и
    // слово про связи канала на каждое нажатие было бы шумом: клавиша выбрана
    // рамкой, а что она сделала, видно в доме и в журнале.
    if (!found || same || quiet) return;
    // Сказать словом один раз: стрелок на кадре стало меньше, и без слова это
    // читается как пропавшие связи. Пустой канал — тоже новость: клавиша есть,
    // а нагрузки на ней нет.
    const state = getState();
    const scheme = state.schemeId ? findScheme(state.project, state.schemeId) : null;
    const all = scheme ? canvasFrameLinks(state, null, scheme) : null;
    const links = all ? volumeChannelLinks(all, channelPick, keysOf(found.markId)) : null;
    const empty = !links || links.lines.length === 0;
    if (!empty) {
      // Слово про стрелки канала — только когда стрелки на кадре есть.
      if (volumeParamsRead().linkArrows !== false) notify(text("volume.channelPicked", { channel: found.channel }), "info");
      return;
    }
    // Клавиша пуста — но пуста ли она **по данным**? У многоклавишной метки
    // связь без номера канала не принадлежит ни одной клавише (правило таска
    // 177: какая из четырёх — в данных не записано), и молчать об этом нельзя:
    // человек видит в «Чем управляет» нагрузки, а на кадре — пустую клавишу, и
    // читает это как поломку. Поэтому такой случай говорит о себе и зовёт туда,
    // где это чинится — проставить канал у связи.
    const mute = ((all && all.lines) || []).filter(
      (line) => line.fromId === found.markId && (line.channel === null || line.channel === undefined),
    ).length;
    const where = { channel: found.channel, count: mute };
    notify(text(mute > 0 ? "volume.channelUnnumbered" : "volume.channelEmpty", where), "info");
  }

  // Рамка выделенного и стрелки связей. Правила, какие связи показывать, —
  // плановые целиком (`canvasFrameLinks`): переключатель в шапке включён —
  // видны все связи схемы, выключен — связная группа выделенной метки.
  function rebuildOverlay() {
    overlay = [];
    if (scene.empty) return;
    const state = getState();
    // Канал держится за свою метку: выделили другую — он снялся сам.
    if (channelPick && !selectedIds().includes(channelPick.markId)) channelPick = null;
    for (const id of selectedIds()) {
      const place = volumeMarkPlace(scene, id);
      if (!place) continue;
      volumeSelectLines(place, overlay);
      // Рамка по самой клавише: выбранный канал обязан быть виден глазами.
      if (channelPick && channelPick.markId === id) volumeChannelLines(place, channelPick.channel, overlay);
    }
    const scheme = findScheme(state.project, schemeId);
    if (!scheme) return;
    // «Стрелки связей» сняты (правка после сборки сценариев) — кадр без дуг,
    // рамка выделения остаётся.
    if (volumeParamsRead().linkArrows === false) return;
    // Правила, какие связи бывают, — плановые целиком; канал только сужает их
    // до одной клавиши (таск 177, G274), а у одноклавишной метки берёт себе и
    // связи без номера (таск 191, D50).
    const links = volumeChannelLinks(
      canvasFrameLinks(state, null, scheme),
      channelPick,
      channelPick ? keysOf(channelPick.markId) : 0,
    );
    volumeLinkLines(links, (id) => volumeMarkAnchor(scene, id), overlay);
  }

  function syncCard() {
    const state = getState();
    const selected = selectedIds();
    // Карточка про одну метку — то же правило, что у карточки на плане:
    // у выделенных пачкой общих полей нет.
    //
    // «Не показывать карточку метки» (таск 09 сценариев, G22) убирает её из
    // поля: выделение остаётся — рамкой на самой вещи и строкой в списке.
    if (cardForced && !(selected.length === 1 && selected[0] === cardForced)) cardForced = null;
    const shown = selected.length === 1 && (volumeParamsRead().hideCard !== true || cardForced === selected[0]);
    const model = shown ? markCardModel(state.project, selected[0], { viewer: !appAllows("integratorComment", state) }) : null;
    if (homeCard) homeCard.dispose();
    homeCard = null;
    card.hidden = !model;
    if (!model) return;
    // Запущенный дом: под полями метки — пульт её устройства, тот же, что в
    // «Схеме» (`deviceCardView`, таск 08): клавиши с тремя нажатиями, ползунки,
    // значения.
    if (homeOn() && !model.comment) homeCard = deviceCardView(state.project, model.id);
    card.classList.toggle("mark-card--sim", Boolean(homeCard));
    card.replaceChildren(...markCardParts(model, { headButton: cardClose, ...(homeCard ? { extra: homeCard.node } : {}) }));
    placeCard();
  }

  /**
   * Клавиши каналов под рукой: у выделенной вещи их больше одной или канал уже
   * выбран. Только тогда про них и говорит подсказка.
   */
  function channelKeys() {
    if (channelPick) return true;
    if (scene.empty) return false;
    for (const id of selectedIds()) if (keysOf(id) > 1) return true;
    return false;
  }

  function syncSelection() {
    rebuildOverlay();
    syncCard();
    syncHint();
    redraw();
  }

  // Во что ткнули. Под захватом мыши курсора нет вовсе, и целятся серединой
  // поля — тем самым прицелом, которым в играх и целятся.
  function atEvent(event) {
    const box = viewport();
    if (locked) return { x: box.width / 2, y: box.height / 2 };
    const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function pickAt(event) {
    const at = atEvent(event);
    return volumePickAt(frameShown(), at.x, at.y);
  }

  // ——— двери (G207, G210) ———
  //
  // «По умолчанию пусть все двери будут закрыты, по клику на них или когда
  // наведён курсор, то по нажатию клавиши E надо открывать и закрывать дверь».
  //
  // Прицел у двери тот же, что у вещи: под захватом мыши — середина поля, без
  // захвата — точка под курсором. Щелчок по двери её запоминает, и E работает,
  // даже если рука уже съехала с полотна.
  //
  // С таска 159 щелчок по двери её **открывает** (G235, слова заказчика «клик
  // на дверь должен тоже её открывать»), а не только показывает, о какой двери
  // речь. Разбор — в `onPointerUp`.

  /** Середина поля — туда целится кнопка «Действие». */
  function fieldMiddle() {
    const box = viewport();
    return { x: box.width / 2, y: box.height / 2 };
  }

  /** Куда смотрит рука — одно правило на E, на клик и на сам прицел (`volumeAimAt`). */
  function aimPoint() {
    return volumeAimAt(viewport(), { locked, pointer, view });
  }

  /**
   * Прицел виден ровно там, где он **и есть рука** (G213, G235).
   *
   * Заказчик: «Когда курсор не перехвачен — тоже прицел надо отображать». Было
   * иначе — прицел гас, пока курсор над полем (таск 151), — и правило сменилось
   * по его слову. Прицел не стал вторым крестом: он идёт за курсором
   * (`volumeAimAt`), и вместо курсора — у холста в этом виде своего указателя
   * нет вовсе (`volume__stage--aim` в `volume.css`). Один крест, одна точка
   * попадания, и обещает он ровно то, что делают E и клик.
   *
   * Чего нет по-прежнему: прицела в обзоре (центр поля там ничего не значит) и
   * прицела под пальцем — там целятся касанием, и клавиши E нет вовсе (таск 149).
   */
  function syncAimNode() {
    // Пальцем прицел стоит посреди поля (таск 09 сценариев, G20): туда целится
    // кнопка «Действие», и человек должен видеть, на что она подействует.
    const at = scene.empty || view !== "person" ? null : touching ? fieldMiddle() : aimPoint();
    aimNode.hidden = at === null;
    stage.classList.toggle("volume__stage--aim", at !== null);
    if (!at) return;
    aimNode.style.left = at.x + "px";
    aimNode.style.top = at.y + "px";
  }

  // ——— линейка (таск 237, G356, G358) ———
  //
  // Отметка общая на три поля (`state.measuring`); здесь она решает, что делает
  // щелчок и касание: ставят концы отрезка, а не открывают дверь и не выделяют
  // вещь.
  //
  // **Концы ложатся только на поверхность** — слова заказчика. Что ею считается,
  // решает `volumeSurfaceAt` (стена, пол, потолок, полотно, створка, рама,
  // откос, стекло); промах молчать не имеет права, и у него свои слова.
  //
  // **Отрезок рисуется поверх кадра, а не гранями сцены.** Так его видно и
  // сквозь стену — мерят как раз то, что по разные стороны, — и кадр не платит
  // ни одной новой заливки: сцена, порядок и свет остаются как были, а рисунок
  // мерки тот же, что на плане и в чертеже (`render.drawMeasure`).
  //
  // **Магнит угла** (таск 283, G417) — то же, что на плане: угол старше всего,
  // порог `GUIDE_CROSS_PX` в точках экрана, Alt снимает, пойманное показано
  // кольцом `render.drawSnapCorner`. Своего числа и своего знака у «Объёма» нет
  // ни одного — число приходит из `render.js`, где его хозяин (таск 266), а что
  // считается углом в трёх измерениях, решает `volumeSurfaceCorner`: вершина той
  // грани, на которую садится конец. Поле делает две вещи — зовёт магнит одним
  // зовом вместе с поверхностью (`measureSpotAt`) и помнит пойманный угол для
  // кольца.

  // Отметка держится **своим полем**, а не спросом у состояния: `measuring()`
  // зовут и кадр, и каждый ход взгляда, а `getState()` на каждый зов копирует
  // списки выделения и фильтры. Кадру это лишние пять выделений памяти в
  // секунду шестьдесят раз — ровно та мелочь, из которой набирается бюджет
  // кадра (§6.4 карты). Обновляется поле там же, где о смене узнают панели, —
  // в подписке на состояние.
  let measureWanted = getState().measuring === true;

  function measuring() {
    return measureWanted;
  }

  function measureKey() {
    return measureKeyOf(getState());
  }

  // **Alt живёт при руке, а не при клавиатуре** (таск 283): состояние приходит
  // с событием мыши (`event.altKey`) — тем же путём, которым его читает план
  // (`canvasMeasureHover`), — и помнится до следующего события, потому что
  // магнит спрашивают и кадр, и прицел, у которых события нет вовсе (та же
  // причина, по которой своим полем держится `measureWanted`). Клавиша Alt
  // поле тоже правит: в «Объёме» она **уже занята** — отпускает захват мыши
  // (G211), — и это правило старше, оно словами заказчика. Поэтому под
  // захватом Alt сперва отдаёт курсор, а магнит снимает тем же нажатием; без
  // захвата, то есть ровно там, где углом и целятся, он только снимает магнит.
  let measureFree = false;

  /**
   * Держат ли Alt. Отпечаток `measureStamp` его помнит, поэтому смену магнита
   * видит тот же зов, что и ход руки, — второго пути к кадру здесь нет.
   */
  function measureAlt(on) {
    measureFree = on === true;
  }

  /** Пойманный угол: по нему кадр рисует кольцо. `true` — угол сменился. */
  let measureCorner = null;

  function measureCornerSet(corner) {
    const was = measureCorner;
    measureCorner = corner || null;
    if (!was && !measureCorner) return false;
    if (!was || !measureCorner) return true;
    return was.x !== measureCorner.x || was.y !== measureCorner.y || was.z !== measureCorner.z;
  }

  /**
   * Куда сядет конец мерки: `{point, kind, corner}` или `null`. Одна дверь на
   * щелчок и на живой конец — разойдись они, кольцо обещало бы одно, а клик
   * ставил другое.
   */
  function measureSpotAt(at) {
    if (!at || scene.empty) return null;
    return volumeSurfaceAt(scene, camera(), viewport(), at.x, at.y, {
      corner: GUIDE_CROSS_PX,
      free: measureFree,
    });
  }

  // **Луч идёт на движение мерки, а не на кадр** (§6.4 карты). `syncAim` зовут
  // двое — ход руки и каждый нарисованный кадр, — а ответ зависит ровно от
  // трёх вещей: куда целятся, откуда смотрят и из чего собрана сцена. Поэтому
  // здесь лежит отпечаток этих трёх: совпал — луч не идёт вовсе. Стоячее поле
  // кадров не заказывает (кадр рисуется по событию), а разгорающаяся лампа
  // заказывает их десятками — и за линейку они не платят ничего.
  //
  // Отпечаток сбрасывают те, от кого ответ зависит мимо него: сборка сцены
  // (открыли дверь — грани другие) и первый щелчок (мерка стала живой, и
  // второй конец обязан пойти за прицелом, не дожидаясь хода руки).
  let measureSeen = null;

  function measureSeenDrop() {
    measureSeen = null;
  }

  function measureStamp(at) {
    const spot = camera();
    const box = viewport();
    return [
      at ? at.x : "-",
      at ? at.y : "-",
      spot.at.x,
      spot.at.y,
      spot.at.z,
      spot.yaw,
      spot.pitch,
      box.width,
      box.height,
      measureFree ? 1 : 0,
    ].join("|");
  }

  /** Поставить конец отрезка туда, куда показали. Промах говорит, почему. */
  function measurePut(at) {
    const key = measureKey();
    if (!key || !at || scene.empty) return;
    const found = measureSpotAt(at);
    if (!found) {
      notify(strings.measure.volumeMissNone, "info");
      return;
    }
    if (!volumeSurfaceHolds(found.kind)) {
      notify(strings.measure.volumeMissOther, "info");
      return;
    }
    // Под пальцем кольца нет вовсе — ровно потому, почему там нет и живого
    // предпросмотра отрезка (таск 237): хода руки пальцем не бывает, кольцо
    // некому гасить, и оставленное оно обещало бы притяжку в точке, из которой
    // взгляд уже увели свайпом. Сам тап в угол садится.
    measureCornerSet(touching ? null : found.corner);
    measureAdd("volume", key, found.point);
    // Мерка стала живой: второй конец пойдёт за прицелом с этого кадра, а не со
    // следующего хода руки.
    measureSeenDrop();
    redraw();
  }

  /**
   * Прицел повело: второй конец идёт за ним, и кольцо магнита — тоже. Пальцем
   * живого конца нет — там взгляд водят свайпом, а конец ставят касанием.
   *
   * **Кольцо живёт у прицела, а не у мерки** (правило таска 266): видно его ещё
   * до первого клика, когда предпросмотра отрезка нет вовсе, и гаснет оно вместе
   * с прицелом. Поэтому зов один на то и другое, и кадр он просит сам: угол
   * сменился — кольцо надо перерисовать, даже если мерка ещё не начата.
   */
  function measureFollow() {
    const at = aimPoint();
    const stamp = measureStamp(at);
    if (stamp === measureSeen) return;
    measureSeen = stamp;
    const found = measureSpotAt(at);
    const holds = Boolean(found && volumeSurfaceHolds(found.kind));
    // Угол негодной поверхности не помечается: конец туда не сядет, и кольцо
    // обещало бы то, чего клик не сделает.
    let want = measureCornerSet(holds ? found.corner : null);
    const key = measureKey();
    const ends = key ? measureEnds("volume", key) : null;
    if (ends && ends.live && measureAim("volume", key, holds ? found.point : null)) want = true;
    if (want) redraw();
  }

  /** Отрезок мерки поверх кадра: прямое расстояние и разложение под ним. */
  function paintMeasure(box) {
    const spot = camera();
    // Кольцо пойманного угла — **до** отрезка и независимо от него: мерки может
    // не быть вовсе (первый клик ещё не сделан), а показать, куда сядет конец,
    // надо как раз в эту минуту. Знак тот же, что на плане и в чертеже: белая
    // подложка под цветным кольцом читается и на белой стене, и на ночном небе —
    // тем же приёмом, которым сделаны сам прицел и отрезок мерки.
    if (measureCorner) {
      const ring = volumeScreenAt(measureCorner, spot, box);
      if (ring) drawSnapCorner(ctx, ring, MEASURE_COLOR);
    }
    const ends = measureEnds("volume", measureKey());
    if (!ends) return;
    const from = volumeScreenAt(ends.from, spot, box);
    const to = ends.to ? volumeScreenAt(ends.to, spot, box) : null;
    // Конец за спиной экранной точки не имеет — отрезок в этот кадр не идёт.
    if (!from) return;
    drawMeasure(ctx, from, to, measureVolumeLines(ends.from, ends.to), { color: MEASURE_COLOR, live: ends.live });
  }

  /** Дверь в точке кадра: её полотно, а мимо полотна — её проём. */
  function doorUnder(at) {
    if (!at || scene.empty) return null;
    return volumeDoorAt(frameShown(), at.x, at.y) || volumeDoorwayAt(frameShown(), at.x, at.y);
  }

  /** Дверь под рукой — по последнему нарисованному кадру. */
  function syncAim() {
    syncAimNode();
    // Мерят — второй конец идёт за прицелом. Луч считается здесь, по событию, а
    // не в кадре: кадр за линейку не платит ничего (разбор — у `measurePut`).
    if (measuring() && !touching) measureFollow();
    const at = aimPoint();
    const found = doorUnder(at);
    // Штора под прицелом (G332) спрашивается **только там, где шторы есть**: на
    // схеме без них это был бы лишний проход по кадру на каждое движение
    // взгляда, а сказать о ней всё равно нечего.
    const sheer =
      at && !scene.empty && (scene.sheers || []).length > 0 ? volumeSightAt(frameShown(), at.x, at.y) : null;
    if (found === aimedDoor && sheer === aimedMark) return;
    aimedDoor = found;
    aimedMark = sheer;
    syncHint();
  }

  // Сцена пересобирается целиком: дверь меняет грани стены, в которой стоит, и
  // считать её заново дешевле, чем держать второй путь «подмени одно полотно».
  // На объекте заказчика это 8 мс и происходит по нажатию клавиши, а не в кадре.
  function rebuildScene() {
    setScene(getState());
    rebuildOverlay();
    // Низкое место могли убрать с чертежа, пока человек сидел под ним (G234).
    stanceRecheck();
    syncHint();
    redraw();
  }

  /**
   * На что подействуют E и клик в этой точке поля.
   *
   * `door` приходит снаружи, потому что у E и у клика он берётся по-разному:
   * E слушается двери **под прицелом или запомненной щелчком** (G207), клик —
   * той, по которой щёлкнули. Остальное одно на оба: вещь, которую **видно**
   * (`volumeSightAt`) — точное попадание, вещь в запасе промаха
   * (`volumePickAt`) — нет, а разбор между ними и дверью делает
   * `volumeAimChoice`.
   */
  function aimChoiceAt(at, door) {
    if (!at || scene.empty) return { kind: "none", id: null };
    return volumeAimChoice({
      markExact: volumeSightAt(frameShown(), at.x, at.y),
      door,
      markNear: volumePickAt(frameShown(), at.x, at.y),
    });
  }

  /**
   * Что делает нажатие E и **что делает щелчок** (G214, G235): одно правило,
   * два повода. Слова заказчика: «Клик равноценен нажатию E на объект под
   * курсором».
   *
   * Вещь — выделить **тем же выделением**, что список меток и план (таск 148);
   * дверь — открыть или закрыть (G207). `false` — под прицелом нет ни того, ни
   * другого, и дальше решает тот, кто спрашивал: E говорит об этом словом, а
   * щелчок по полю значит своё (см. `onPointerUp`).
   */
  function actOnChoice(choice, at, how = "click") {
    if (choice.kind === "mark") {
      // Пальцем при запущенном доме вещь, которой есть что делать, **только
      // работает** и не выделяется (правка после сборки сценариев). Слова
      // заказчика: «взаимодействие с выключателем открывает его окно, хотя
      // перед этим нажатие проходит и состояние меняется». Окно — карточка
      // метки: на телефоне она встаёт поверх поля, и каждое касание клавиши
      // закрывало бы комнату пультом. Мышью карточка остаётся — она прижата
      // к краю и кадра не закрывает. Вещь без дела (`none`) выделяется, как
      // прежде: карточка — единственное, что касание по ней может показать.
      if (homeOn() && touching && homeActs(choice.id, at)) return homeAct(choice.id, at, how);
      select(choice.id);
      // Запущенный дом (таск 09 сценариев): вещь не только выделяется, а
      // работает — как щелчок по метке в «Схеме».
      if (homeOn()) return homeAct(choice.id, at, how);
      // **Штора открывается там же, где выделяется** (G332): у метки с тюлевым
      // телом есть своё дело, и `E` делает его — тем же правилом, которым
      // щелчок по клавише выключателя выбирает канал. Выделение при этом
      // остаётся: по шторе смотрят её размеры и привязку, как по любой вещи.
      if (toggleCurtain(choice.id)) return true;
      // Щелчок по клавише многоклавишного выключателя выбирает **её канал**
      // (таск 177, G274), мимо клавиши — снимает выбор и возвращает все связи
      // метки. Выделение при этом одно и то же: канал не выделяет вместо вещи,
      // он говорит, какой клавишей на неё смотрят.
      const found = channelAt(at);
      pickChannel(found && found.markId === choice.id ? found : null);
      return true;
    }
    if (choice.kind === "door") {
      toggleDoor(choice.id);
      return true;
    }
    return false;
  }

  /**
   * E действует на то, на что смотришь (G207, G214). `how` — `"key"` у E и
   * кнопки «Действие» (нажатие клавиши выключателя держится до отпускания),
   * `at` — куда целится рука: кнопка «Действие» целится серединой поля.
   */
  function actOnAim(how = "click", given = null) {
    const at = given || aimPoint();
    const door = given ? (scene.empty ? null : doorUnder(given)) : aimedDoor;
    const choice = aimChoiceAt(at, door);
    if (!actOnChoice(choice, at, how)) notify(strings.volume.aimless, "info");
  }

  /**
   * Окно метки под прицелом (Q и «i»): выделить её и показать карточку, даже
   * снятую отметкой. Под прицелом пусто — окно выделенной метки; нет и её —
   * словом.
   */
  function openCardAt(at) {
    const choice =
      at && !scene.empty
        ? volumeAimChoice({ markExact: volumeSightAt(frameShown(), at.x, at.y), door: null, markNear: volumePickAt(frameShown(), at.x, at.y) })
        : { kind: "none", id: null };
    const selected = selectedIds();
    const markId = choice.kind === "mark" ? choice.id : selected.length === 1 ? selected[0] : null;
    if (!markId) {
      notify(strings.volume.cardNone, "info");
      return;
    }
    cardForced = markId;
    if (!(selected.length === 1 && selected[0] === markId)) select(markId);
    syncCard();
  }

  /** Открыть или задвинуть штору. `false` — эта метка не штора. */
  function toggleCurtain(markId) {
    if (!markId || !(scene.sheers || []).includes(markId)) return false;
    if (openCurtains.has(markId)) openCurtains.delete(markId);
    else openCurtains.add(markId);
    openRev += 1;
    rebuildScene();
    notify(openCurtains.has(markId) ? strings.volume.sheerOpened : strings.volume.sheerClosed, "info");
    return true;
  }

  function toggleDoor(doorId) {
    if (!doorId) return false;
    const sectionParts=doorId.split("#");
    const openingId=sectionParts[0],sectionId=sectionParts.length===2?sectionParts[1]:null;
    if(sectionId){
      const rows=getState().project.openingSections?.filter(s=>s.openingId===openingId)||[];
      if(!rows.some(s=>s.id===sectionId&&s.operation!=="fixed"))return false;
      if(!openDoors.has(openingId+"#sections")&&openDoors.has(openingId))for(const row of rows.filter(s=>s.operation!=="fixed"))openDoors.add(openingId+"#"+row.id);
      openDoors.delete(openingId);openDoors.add(openingId+"#sections");
    }else{
      const partial=[...openDoors].some(id=>id.startsWith(openingId+"#")&&!id.endsWith("#sections"));
      if(partial)openDoors.add(openingId);
      for(const id of [...openDoors])if(id.startsWith(openingId+"#"))openDoors.delete(id);
    }
    if (openDoors.has(doorId)) openDoors.delete(doorId);
    else openDoors.add(doorId);
    openRev += 1;
    rebuildScene();
    // Датчик открытия ходит вместе с дверью (история 2.9): связь дверь — датчик
    // считает дом (`markDoorOf`), «Объём» только говорит, что дверь сделала.
    if (homeOn()) {
      if (volumeCupboardObjectId(doorId)) cupboardLight(doorId);
      else simDoor(openingId, openDoors.has(doorId),sectionId);
    }
    return true;
  }

  /**
   * Подсветка шкафа идёт за его дверцами (правка 2026-11-20): открыли —
   * лампы внутри включились, закрыли — погасли. Это «подсветка на сенсоре
   * (вкл. при открывании)» с чертежей: сенсор стоит в самом шкафу, и в доме
   * его играет рука, открывшая дверцу. Без запущенного дома ламп нет вовсе.
   */
  function cupboardLight(id) {
    const state = getState();
    const on = openDoors.has(id);
    for (const lamp of volumeCupboardLamps(state.project, schemeId, volumeCupboardObjectId(id), scene.heightMm)) {
      simAct({ kind: "set", markId: lamp.markId, service: lamp.service, char: "On", value: on });
    }
  }

  function toggleAllDoors() {
    const doors = scene.doors || [];
    if (doors.length === 0) {
      notify(strings.volume.doorsNone, "info");
      return;
    }
    const next = volumeDoorsAfterAll(doors, openDoors);
    const was = new Set(openDoors);
    // «Все двери» окон не трогает: распахнутая створка остаётся как была.
    const windows = [...openDoors].filter((id) => !doors.includes(id));
    openDoors.clear();
    for (const id of next) openDoors.add(id);
    for (const id of windows) openDoors.add(id);
    openRev += 1;
    rebuildScene();
    if (homeOn()) for (const id of doors) if (was.has(id) !== openDoors.has(id)) simDoor(id, openDoors.has(id));
    notify(next.length > 0 ? strings.volume.doorsOpened : strings.volume.doorsClosed, "info");
  }

  // ——— имитация умного дома: руки и провода (таск 09 сценариев) ———————————

  /**
   * Что делает рука с меткой при запущенном доме (истории 2.5–2.7, 2.10):
   * правило — `volumeSimAction`, одно со «Схемой». `how`: `"key"` — E или
   * «Действие» (у отвязанной клавиши нажатие держится до отпускания),
   * `"click"` — щелчок мышью или касание (нажатие уже начато на `pointerdown`).
   */
  function homeAct(markId, at, how) {
    const mine = homeKeyAt(markId, at);
    pickChannel(mine, true);
    const action = volumeSimAction(markAccessory(getState().project, markId), mine ? mine.channel : null);
    if (action.kind === "hold") {
      const presser = devicePresserOf(markId, action.index);
      if (how === "key") {
        homeRelease(true);
        homeHeld = presser;
        presser.down();
      } else if (!homeGesture || homeGesture.presser !== presser) {
        // Щелчок без начатого нажатия (захват мыши, касание мимо) — одиночное.
        presser.down();
        presser.up();
      }
      return true;
    }
    if (action.kind === "press") simPress(markId, action.index, "single");
    else if (action.kind === "sensor") simAct({ kind: "sensor", markId, service: action.service });
    else if (action.kind === "toggle") simAct({ kind: "toggle", markId });
    // Штора без аксессуара открывается, как до имитации, — своей памятью.
    else toggleCurtain(markId);
    return true;
  }

  /**
   * Клавиша этой метки под рукой. Рука мимо клавиш многоклавишного
   * выключателя — ближайшая его клавиша (`volumeChannelNear`): нажатие при
   * запущенном доме прощает промах, выбор канала — нет. `null` — у метки
   * клавиш не нарисовано.
   */
  function homeKeyAt(markId, at) {
    const found = channelAt(at);
    if (found && found.markId === markId) return found;
    if (!at || scene.empty) return null;
    if (deviceClickPlan(markAccessory(getState().project, markId)).kind !== "keys") return null;
    return volumeChannelNear(frameShown(), markId, at.x, at.y);
  }

  /** Есть ли у метки дело для руки в этой точке — то же правило, что у `homeAct`. */
  function homeActs(markId, at) {
    const mine = homeKeyAt(markId, at);
    return volumeSimAction(markAccessory(getState().project, markId), mine ? mine.channel : null).kind !== "none";
  }

  /** Отпустили E или «Действие»: нажатие клавиши кончилось (или брошено). */
  function homeRelease(abort = false) {
    if (!homeHeld) return;
    const held = homeHeld;
    homeHeld = null;
    if (abort) held.abort();
    else held.up();
  }

  /**
   * Нажатие начинается **на опускании** мыши или пальца (история 2.6): долгое
   * приходит, пока держат, двойное — по второму щелчку. Начинает его только
   * отвязанная клавиша; остальное делает щелчок на отпускании.
   */
  function homeGestureStart(event) {
    homeGesture = null;
    if (!homeOn() || scene.empty) return;
    const at = atEvent(event);
    const choice = aimChoiceAt(at, volumeDoorAt(frameShown(), at.x, at.y));
    if (choice.kind !== "mark") return;
    const mine = homeKeyAt(choice.id, at);
    const action = volumeSimAction(markAccessory(getState().project, choice.id), mine ? mine.channel : null);
    if (action.kind !== "hold") return;
    const presser = devicePresserOf(choice.id, action.index);
    presser.down();
    homeGesture = { presser };
  }

  function homeGestureEnd(moved) {
    if (!homeGesture) return;
    if (moved) homeGesture.presser.abort();
    else homeGesture.presser.up();
  }

  /** Где человек — датчикам движения и присутствия (история 2.8). */
  function homePresence() {
    savedViewResumeIfMoved();
    if (savedViewApplying || savedViewHold) return;
    if (!homeOn() || closed || scene.empty || screenMode() !== "volume") return;
    const rooms = volumeSimRooms(scene, person);
    const said = rooms.join(" ");
    if (said === homePlace) return;
    homePlace = said;
    simPresence(rooms);
  }

  /** Человек ушёл из дома — с поля или из имитации: датчикам его больше не видно. */
  function homePresenceGone() {
    if (homePlace && simRunning()) simPresence([]);
    homePlace = null;
  }

  /**
   * Свет и шторы по зеркалу дома. Свет идёт в кадр, шторы — в сцену, и
   * пересобирается она только на сдвиг шторы. Память открытых штор идёт за
   * домом: выключили имитацию — шторы там, где их оставил дом.
   */
  function homeRefresh() {
    if (closed || !homeOn()) return;
    if (screenMode() !== "volume") {
      homeStale = true;
      return;
    }
    homeStale = false;
    const state = getState();
    const live = volumeSimLive(state.project, simLive(state.project));
    homeTarget = live;
    const shares = volumeSimCurtains(scene, live);
    for (const [id, share] of shares) {
      const open = share >= VOLUME_SHEER_SHARE;
      if (open === openCurtains.has(id)) continue;
      if (open) openCurtains.add(id);
      else openCurtains.delete(id);
      openRev += 1;
    }
    // Штора без аксессуара — по своей памяти: открыта — значит собрана.
    for (const id of scene.sheers || []) if (!shares.has(id) && openCurtains.has(id)) shares.set(id, 1);
    const same = shares.size === homeShares.size && [...shares].every(([id, share]) => homeShares.get(id) === share);
    if (same) {
      redraw();
      return;
    }
    homeShares = shares;
    rebuildScene();
  }

  /** Поле встало в дом: двери говорят датчикам, человек — помещению. */
  function homeArrive() {
    homePlace = null;
    if (!scene.empty) for (const id of [...(scene.doors || []), ...(scene.windows || [])]) {
      const sections=(getState().project.openingSections||[]).filter(s=>s.openingId===id&&s.operation!=="fixed");
      if(openDoors.has(id+"#sections")&&sections.length)for(const section of sections)simDoor(id,openDoors.has(id+"#"+section.id),section.id);
      else simDoor(id,openDoors.has(id));
    }
    // Открытый до запуска шкаф светит сразу; закрытые дом не трогает — их
    // лампы могли включить сценарием.
    if (!scene.empty) for (const id of scene.cupboards || []) if (openDoors.has(id)) cupboardLight(id);
    // Прежняя память открытых штор (история 2.14) — один раз и только дому,
    // который здесь ещё не запускали: его собственная память старше.
    if (!homeSeeded && !homeKnown) {
      homeSeeded = true;
      const state = getState();
      const curtains = new Set();
      for (const id of scene.sheers || []) {
        const accessory = markAccessory(state.project, id);
        if (accessory && accessory.services.some((service) => service.type === "WindowCovering")) curtains.add(id);
      }
      for (const id of volumeSimSeed(scene.sheers, homeMemory, curtains, homeKnown)) {
        const service = markAccessory(state.project, id).services.find((item) => item.type === "WindowCovering");
        simAct({ kind: "set", markId: id, service: service.index, char: "CurrentPosition", value: 100 });
        simAct({ kind: "set", markId: id, service: service.index, char: "TargetPosition", value: 100 });
      }
    }
    homeSeeded = true;
    homePresence();
  }

  /** Поле вышло из дома: свечения нет, шторы — своей памятью, как до имитации. */
  function homeLeave() {
    homeRelease(true);
    if (homeGesture) homeGesture.presser.abort();
    homeGesture = null;
    homePresenceGone();
    homeTarget = null;
    if (homeShares.size > 0) {
      homeShares = new Map();
      rebuildScene();
    } else redraw();
  }

  /** Сверка поля с домом: переход «вошли / вышли» и свет со шторами. */
  function homeSync() {
    if (closed) return;
    const on = homeOn();
    if (on !== homeWas) {
      homeWas = on;
      if (on) homeArrive();
      else homeLeave();
      commandRow.hidden = !commandShown(on);
      syncCard();
      syncHint();
    }
    homeRefresh();
  }

  /**
   * Свести дом с отметкой и режимом (история 2.2, долг G01, таск 288): войти в
   * «Объём» с отметкой «Умный дом» — поднять, уйти из него или снять отметку —
   * погасить. Оба решения — чистые правила `volumeHomeStarts` и
   * `volumeHomeStops`, своих условий здесь нет ни одного.
   *
   * Гаснет **только то, что завёл режим** (`simStartedBy`): дом, запущенный
   * рукой с полосы, и дом страницы просмотра идут дальше — часы, сценарии и
   * свет им никто не сбрасывает.
   */
  function homeEnsure() {
    if (closed || !homeReady || savedViewApplying) return;
    const at = {
      simulation: volumeParamsRead().simulation === true,
      screen: screenMode(),
      kind: appKind(),
      running: simRunning(),
      raisedBy: simStartedBy(),
    };
    if (volumeHomeStarts(at)) simStart("mode");
    else if (volumeHomeStops(at)) simStop();
    homeSync();
  }

  /**
   * **Карточка метки не заползает под кнопки поля** (G21, история 8.6): при
   * сенсорной оснастке ей отводит место `volumeCardPlace` по живым
   * прямоугольникам кнопок; без оснастки — стоит, как стояла.
   */
  function placeCard() {
    if (card.hidden) return;
    const box = viewport();
    const origin = stage.getBoundingClientRect ? stage.getBoundingClientRect() : { left: 0, top: 0 };
    const rectOf = (element) => {
      if (!element || element.hidden || !element.getBoundingClientRect) return null;
      const rect = element.getBoundingClientRect();
      return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
    };
    // Без сенсорной оснастки карточка стоит, как стояла, — и у лестницы тоже:
    // «Этаж» посреди низа ей не мешал никогда (она прижата влево).
    const touch = [rectOf(stanceBox), rectOf(stickGhost)].filter(Boolean);
    const controls = touch.length > 0 ? [...touch, rectOf(stairButton)].filter(Boolean) : [];
    // Сверху — угловые кнопки и развёрнутые плашки подсказки и сводки: плашка
    // лежит слоем выше карточки и закрыла бы её голову с кнопкой «закрыть».
    const corners = [viewButton, paramsButton.node, savedField.node, hintPlate.node, summaryPlate.node, fpsPlate.node].map(rectOf).filter(Boolean);
    const top = corners.reduce((most, rect) => Math.max(most, rect.bottom), 0);
    const place = volumeCardPlace(box, controls, top);
    card.style.left = place ? place.left + "px" : "";
    card.style.right = place ? place.right + "px" : "";
    card.style.bottom = place ? place.bottom + "px" : "";
    card.style.width = place ? "auto" : "";
    card.style.maxHeight = place ? place.maxHeight + "px" : "";
    card.style.margin = place ? "0" : "";
  }

  /**
   * **Кадр по событию заказывается, а не рисуется** (дефект D80, таск 233).
   *
   * Правило одно на всю поверхность: внутри кадра — `paint()`, из события —
   * `redraw()`. Событие трогает поверхность не один раз (смена этажа мерит
   * поле, ставит подписи и сбрасывает выделение — и каждая рука рисовала поле
   * сама), а кадр у него должен быть один: лишние перерисовки человек не
   * видит, а время у них настоящее. Заказ сливается сам — пока кадр заказан,
   * второй заказ ничего не делает.
   *
   * Проверять «а не тот же ли это кадр» нигде больше не нужно: заказ **и есть**
   * проверка, и другого места для неё нет. Единственный, кто рисует напрямую, —
   * `walkTick`: он сам уже кадр, и заказ из него уехал бы на кадр позже.
   */
  function redraw() {
    if (frame || closed) return;
    frame = scheduleFrame(() => {
      frame = 0;
      paint();
    });
  }

  // ——— ход ———
  //
  // Часы идут, только пока держат клавишу: окно, которое молотит кадры на
  // пустом месте, греет машину и съедает заряд планшета. Отпустили — последний
  // кадр нарисован, и до следующего события ничего не считается.

  function now() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  // Кто-то держит ход: клавиша, палец на площадке — или стойка, которой ещё
  // есть куда ехать (G234). Прыжок без ходьбы иначе замер бы в воздухе: часы в
  // объёме идут только пока их держат, и присед с прыжком — третий повод.
  function moving() {
    if (keys.size > 0 || Boolean(pad)) return true;
    // Обзор летит, пока держат клавишу высоты: висящая камера никуда не едет,
    // и крутить ей кадры незачем (таск 200, G304).
    if (view === "around" && (riseHeld || crouchHeld)) return true;
    // Падение — четвёртый повод (таск 229, G342): пол под человеком лежит
    // ниже нуля, и часы идут, пока он не долетит до нижнего этажа.
    return volumeStanceBusy(stance, crouching() || crouchStuck, fallFloorMm());
  }

  // ——— отметка окна параметров (таск 192, G292) ———
  //
  // Спрашивается **у окна параметров** и нигде не запоминается: своя копия
  // ответа разошлась бы с галкой в тот же миг, когда её снимут. В объект не
  // пишется ничего (G68) — отметка живёт в настройках браузера рядом с фоном и
  // миникартой.

  /**
   * Сняты ли столкновения со стенами — вопрос **первого лица**.
   *
   * В обзоре его не задают вовсе: камера проходит сквозь стены всегда, без
   * отметки (таск 200, G304). Камера — не человек, и запрет, который человеку
   * снимают галкой, ей не ставили никогда.
   */
  function ghosting() {
    return volumeParamsRead().ghost === true;
  }

  /**
   * Приседает ли человек. Control держат руки, а значит он в двух видах разное:
   * от первого лица — присед, в обзоре — спуск камеры (таск 200, G304).
   */
  function crouching() {
    return (crouchHeld || crouchLatched) && view === "person";
  }

  /**
   * Полёт камеры обзора (таск 200, G304).
   *
   * Слова заказчика: «механику полёта (кнопки прыжка и присяда и т.д.)
   * перенесём в обзор и позволим в обзоре спускаться до земли и летаться сквозь
   * стены». Поэтому:
   *
   *   - **ход идёт по взгляду целиком**, включая наклон: смотришь вверх —
   *     поднимаешься. Деления на плоскую часть здесь нет — это то же правило,
   *     по которому летал человек в таске 192;
   *   - **пробел и Control** добавляют к этому отвесную составляющую, пока их
   *     держат;
   *   - **скорость своя не заводится** (слово заказчика: «скорость для камеры
   *     как и сейчас для полёта») — `VOLUME_WALK_MM_S`, с Shift
   *     `VOLUME_RUN_MM_S`, те же, которыми ходит человек;
   *   - **стены не спрашиваются**: ни `volumeStep`, ни выталкивания. Камера
   *     летит ровно туда, куда просили, и **может оказаться внутри стены —
   *     это ожидаемо по слову заказчика** («по камере — ок, пусть в стенах
   *     оказываемся, это ожидаемо»). Предел стояния таска 195 заводили ровно
   *     против этого серого кадра; заказчик его снял сам, и замены ему нет;
   *   - **пол держит** — `volumeGroundMm`, то же правило, которым приземляется
   *     прыжок: ниже нуля не уходит ни человек, ни камера.
   */
  function aroundFly(forward, side, scale, speed) {
    const next = volumeNavigationFly(around, { forward, side, scale, speed,
      lift: (riseHeld ? 1 : 0) - (crouchHeld ? 1 : 0) },
      scene);
    aroundSet(next.eye, next.yaw, next.pitch);
  }

  // ——— присед и прыжок (G234) ———
  //
  // Счёт — в `volume.js`, здесь три руки: шаг стойки на каждом тике, разовый
  // прыжок и слово про «встать негде».

  // ——— падение в дыру (таск 229, требование G342) ———
  //
  // Слово заказчика: «Пусть падаем». Счёт — в `volume.js`: куда падать, знает
  // `volumeFallTo` (ближайший этаж снизу, у которого под этой точкой есть
  // пол), а роняет человека та же стойка той же дугой, которой приземляется
  // прыжок. Здесь — руки: спросить про пол под ногами, сказать, когда падать
  // некуда, и поменять этаж в миг приземления.

  /**
   * На какой этаж человек падает — или `null`, если не падает.
   *
   * **Падать можно только туда, что нарисовано**, и с таска 265 этого хватает:
   * при одном показанном этаже на время полёта поднимается стопка (разбор — у
   * объявления `fallShown`), поэтому вопрос задаётся всегда, а не одной
   * стопке. Отвечает он по **плану этажей**, а не по сцене: план знает все
   * начерченные этажи независимо от того, какие из них показаны.
   *
   * Падать правда некуда — об этом говорится вслух, один раз на дыру, как и
   * «встать негде»: ниже нижнего этажа лежит земля, и двусвет на нём остаётся
   * дырой, над которой идут по воздуху.
   */
  function fallFloor() {
    if (savedViewApplying || savedViewHold) return null;
    // **Падают только в «Объёме»** (правка 2026-10-27). Слова заказчика:
    // «периодически при переключении между схемами на вкладке чертёж он
    // возвращается на первый с сообщением что упал в дыру двусветного
    // пространства. Но это могу сделать только на Объёме, на других видах
    // никаких падений не должно быть». Поле живёт и за кадром: на смене схемы
    // оно переносит человека (`followScheme`), и место на втором этаже могло
    // прийтись на дыру двусвета — падение меняло схему всего приложения.
    // Ответ за кадром не запоминается: вернувшись в «Объём» над дырой, человек
    // падает, как и должен.
    if (screenMode() !== "volume") return null;
    // Зарок: начав падать, не всплывают. Разбор — у объявления `fallAt`.
    if (fallAt && volumeStanceFalling(stance)) return fallAt;
    if (fallSnap && fallSnap.scene === scene && fallSnap.x === person.x && fallSnap.y === person.y) {
      fallAt = fallSnap.floor;
      return fallAt;
    }
    fallAt = fallFloorNow();
    fallSnap = { scene, x: person.x, y: person.y, floor: fallAt };
    return fallAt;
  }

  /** Тот же вопрос без снимка: место под ногами и, если это дыра, этажи ниже. */
  function fallFloorNow() {
    const room = volumeRoomAt(scene, person);
    if (!room || room.hasFloor !== false) {
      fallSaid = false;
      return null;
    }
    const state = getState();
    const floor = volumeFallTo(state.project, floorPlan(state), person);
    if (!floor) {
      if (!fallSaid) {
        notify(strings.volume.fallNoBelow, "info");
        fallSaid = true;
      }
      return null;
    }
    return floor;
  }

  /** Где для человека пол: ноль своего этажа или пол того, на который падает. */
  function fallFloorMm() {
    const floor = fallFloor();
    return floor ? floor.baseMm : 0;
  }

  /**
   * Показать стопку на время полёта — или убрать её после (таск 265, G384).
   *
   * Отметка «Все этажи» уже показывает стопку — поднимать нечего, и трогать
   * признак нельзя: пересборка сцены на каждом шаге в дыру стоила бы
   * десятков миллисекунд ни за что.
   *
   * Сцену пересобирает одна дверь `rebuildScene`, та же, которой отвечают
   * дверь, шторы и отметки окна параметров: второй сборки у поля нет.
   */
  function fallShow(show) {
    const want = show && volumeParamsRead().floorsAll !== true;
    if (fallShown === want) return;
    fallShown = want;
    rebuildScene();
  }

  // ——— подготовка пачки в простое (таск 285, G417) —————————————————————————
  //
  // Из чего складывается заминка и где лежит память — у объявления `fallWarm`.
  // Здесь — три руки: переложить память при смене сцены, заказать подготовку и
  // сделать её, когда поле простаивает.

  /**
   * Память пачки после смены сцены: показана стопка — она в сцене, и запас
   * **снимается**; стопку сменил один этаж — ушедшая с экрана стопка сама
   * становится запасом.
   *
   * Второе и есть ответ на «откуда память после приземления»: собранная на
   * полёт стопка никуда не делась, её просто перестали рисовать. Тем же путём
   * дешевеет снятая и снова взведённая отметка «Все этажи».
   */
  function fallWarmKeep(was) {
    if (scene && scene.stackParts) fallWarm = null;
    else if (was && was.stackParts) fallWarm = was;
    fallWarmWant();
  }

  /**
   * Заказать подготовку памяти пачки.
   *
   * Зовётся из `setScene` — то есть на каждую смену сцены: сборка поверхности,
   * дверь, штора, отметка окна, правка объекта, смена этажа, приземление. Сама
   * подготовка после этого **сверяет, а не пересобирает** (`volumeFloorKey` и
   * сверка граней поле в поле), поэтому заказ можно отдавать щедро: при
   * непорченой памяти он стоит 8 мс, а после двери — пересборки одного этажа.
   *
   * **Где у поверхности простой.** Кадры поле рисует по событию, и стоячее поле
   * не заказывает ни одного (§6.4 карты): простой — это стоящий человек, и
   * другого простоя у поля нет. Поэтому подготовка ждёт тишины (`fallWarmTick`)
   * и **в кадре не делает ничего**: отнятые у ходьбы кадры хуже заминки при
   * падении.
   *
   * Чем простой ограничен честно: человек, который идёт в дыру не
   * останавливаясь с самого входа в режим, подготовки не дождётся и получит
   * прежнюю холодную сборку.
   */
  function fallWarmWant() {
    if (fallWarmTimer !== null || closed) return;
    if (typeof setTimeout !== "function") return;
    if (!fallWarmNeeded()) return;
    fallWarmTimer = setTimeout(fallWarmTick, VOLUME_MOTION_SETTLE_MS);
  }

  /**
   * Нужна ли подготовка вообще. Три условия, и все три — про показанное, а не
   * про память: этажей больше одного (`plan.can`), стопки на экране нет (иначе
   * память уже в сцене), и на этом этаже есть дыра — то есть падать откуда-то
   * есть. Места человека здесь нет нарочно: подход не мерится, потому что
   * простой бывает у стоящего, а не у подходящего.
   */
  function fallWarmNeeded() {
    if (screenMode() !== "volume") return false;
    const state = getState();
    const plan = floorPlan(state);
    if (!plan.can || stacking(state, plan)) return false;
    return (scene.rooms || []).some((room) => room.hasFloor === false);
  }

  /**
   * Поле стоит — готовим; что-то движется — переспрашиваем позже, тем же
   * таймером. Переспрос стоит трёх сверок, кадра не заказывает и в кадр не
   * попадает.
   *
   * «Стоит» — это три условия, и каждое про своего движителя:
   *
   *   `walking`                  — ход или полёт держат клавишей, пальцем, стойкой;
   *   `frame`                    — кадр уже заказан: свет в пути, часы идут;
   *   камера сдвинулась только что — взгляд водят мышью или свайпом.
   *
   * Мерка «встал» у поля одна (`VOLUME_MOTION_SETTLE_MS`): по ней же кадр
   * становится чётким. Второго числа здесь не заводится.
   */
  function fallWarmTick() {
    fallWarmTimer = null;
    if (closed || !fallWarmNeeded()) return;
    if (walking || frame || now() - lastCameraMoveAt < VOLUME_MOTION_SETTLE_MS) {
      fallWarmTimer = setTimeout(fallWarmTick, VOLUME_MOTION_SETTLE_MS);
      return;
    }
    fallWarmBuild();
  }

  /**
   * Собрать память пачки, не показывая её. Собирается она тем же
   * `volumeStackScene` и с тем же доводом памяти (`stackMemory`), которым
   * собирается показанная стопка: второй сборки стопки в поле нет.
   *
   * Вышла не стопка (у открытой схемы пустой чертёж) — запас не трогаем:
   * память, которая была, лучше той, которой нет.
   */
  function fallWarmBuild() {
    const state = getState();
    const stack = stackSceneOf(state, floorPlan(state));
    if (stack && stack.stackParts) fallWarm = stack;
  }

  /**
   * **Упасть на этаж ниже** (таск 229, G342) — смена этажа посреди шага.
   *
   * Зовётся в миг приземления, из шага стойки: пока человек летел, он
   * считался по миллиметрам прежнего этажа (сцена стопки рисует все этажи
   * разом, и нижнюю комнату он видел ещё в полёте), а коснувшись её пола —
   * переезжает в неё целиком. Переезд — тот же, которым работает лестница
   * (таск 149, таск 202), и ровно поэтому он не свой: открытая схема
   * становится схемой всего приложения, место переводится привязкой
   * (`sameSpotOn`, шов таска 205), из стен нового этажа человека выталкивает
   * `volumeMoveTo`, выделение сбрасывается — оно осталось этажом выше.
   *
   * Чего здесь нет нарочно: **площадки**. С лестницы сходят у марша
   * (`volumeStairLanding`, дефект D58), а в дыру падают отвесно — человек
   * встаёт ровно под тем местом, с которого шагнул, и смотрит туда же, куда
   * смотрел. Выдумывать падающему другое место значило бы отменить дыру.
   */
  function fallTo(floor) {
    const state = getState();
    const was = { x: person.x, y: person.y };
    const from = schemeId;
    closeAsk();
    leaveScheme();
    // Долетел — стопку, поднятую на время полёта, снимаем **до** сборки сцены
    // нового этажа (таск 265): иначе она собралась бы стопкой и тут же
    // пересобралась одним этажом. Отметка «Все этажи» этим не трогается — при
    // ней признак и не поднимался.
    fallShown = false;
    schemeId = floor.schemeId;
    setState({ schemeId });
    setScene(state);
    const want = sameSpotOn(state.project, from, schemeId, was);
    const moved = volumeMoveTo(scene, want, volumeStanceHead(stance));
    person.x = moved.x;
    person.y = moved.y;
    // Ноль переехал вместе с человеком: падал он в миллиметрах прежнего этажа,
    // встал — на полу нового. Глаза при этом не дёргаются ни на миллиметр,
    // потому что разница баз и есть та высота, которую он пролетел.
    stance = volumeStanceOnFloor(stance);
    fallAt = null;
    fallSnap = null;
    fallSaid = false;
    aroundLookAt(person.x, person.y);
    select(null);
    // У лестницы, рядом с которой упал, вопрос сам не всплывает: он выскочил
    // бы в тот же миг, в который человек приземлился.
    stairAsked = (stairHere() || {}).objectId || null;
    sync();
    notify(text("volume.fellTo", { floor: floor.floor }), "info");
  }

  /**
   * Шаг стойки. Он же — то место, где человек **встаёт сам**, выйдя из-под
   * низкого: вставать можно или нет, спрашивается каждый тик по тому месту, где
   * он стоит сейчас.
   *
   * «Застрял» бывает только у того, кто уже присел: стоящего в низкое место не
   * пускает сама ходьба, и подниматься ему незачем.
   */
  function stanceTick(step) {
    const room = volumeCanStand(scene, person, volumeStanceHead(stance), { ghost: ghosting() });
    const want = crouching();
    if (!want) {
      crouchStuck = stance.crouchMm > 0 && !room;
      // Отпустил Control под низким потолком — об этом говорится словом, один
      // раз на попытку: протолкнуть макушку сквозь вещь нельзя, переставить
      // человека в сторону — тоже, а молчание он прочтёт как залипшую клавишу.
      //
      // В обзоре молчим: человек смотрит со стороны, Control у него под
      // «ниже», и строка про его макушку была бы шумом не по делу.
      if (crouchStuck && !stuckSaid && view === "person") {
        notify(strings.volume.standBlocked, "info");
        stuckSaid = true;
      }
      if (!crouchStuck) stuckSaid = false;
    }
    // Пол под ногами спрашивается каждый тик: шагнул в дыру — он ушёл на этаж
    // ниже, и стойка роняет человека сама (таск 229, G342).
    const floor = fallFloor();
    // Падать можно только туда, что нарисовано (таск 265): при одном показанном
    // этаже стопка поднимается на время полёта — здесь, в том же тике, которым
    // человек уходит с кромки, чтобы первого кадра над зелёной землёй не было
    // вовсе. Пересобранная сцена место и стойку не трогает, а снимок ответа
    // (`fallSnap`) обновится следующим тиком.
    fallShow(floor !== null);
    const floorMm = floor ? floor.baseMm : 0;
    stance = volumeStanceStep(stance, step, { crouch: want || crouchStuck, canStand: room, floorMm });
    // Долетел — этаж под ним меняется **здесь**, посреди шага.
    if (floor && volumeStanceLanded(stance, floorMm)) fallTo(floor);
  }

  /** Control нажали: приседаем, пока держат. */
  function crouchStart() {
    if (!savedViewApplying) savedViewResume();
    if (crouchHeld) return;
    crouchHeld = true;
    walkSchedule();
  }

  /**
   * Control отпустили — или его нажали как модификатор (Ctrl+Z, Ctrl+C,
   * Ctrl+V): встаём. Встать негде — `stanceTick` оставит присед и скажет об
   * этом.
   */
  function crouchStop() {
    // Кнопку больше не держат — чем бы присед ни был начат: вставать всегда
    // значит «палец с кнопки снят» (таск 163, G242).
    crouchFinger = null;
    if (!crouchHeld) return;
    crouchHeld = false;
    walkSchedule();
  }

  /** Пробел: разовый прыжок. Присев и в воздухе не прыгают (`volumeStanceJump`). */
  function jump() {
    savedViewResume();
    // В обзоре пробел не прыгает, а поднимает камеру, пока его держат (таск
    // 200): разовый прыжок там не значил бы ничего.
    if (view !== "person") return;
    // В падении не прыгают: пол, который считает стойка, лежит ниже нуля, и
    // человек над дырой в воздухе с первого тика (таск 229, G342).
    stance = volumeStanceJump(stance, fallFloorMm());
    walkSchedule();
  }

  /**
   * Пробел в обзоре держат (таск 192, G292; таск 200, G304). Отдельная пара
   * рук, а не повтор приседа: прыжок разовый, и держать ему нечего.
   */
  function riseStart() {
    if (riseHeld) return;
    riseHeld = true;
    walkSchedule();
  }

  function riseStop() {
    riseFinger = null;
    if (!riseHeld) return;
    riseHeld = false;
    walkStop();
  }

  // ——— та же стойка пальцем (таск 163, G242) ———
  //
  // Кнопка приседа держится, как клавиша: нажали — присели, отпустили —
  // встали, встать негде — остались внизу и услышали ту же строку. Своих чисел
  // у кнопок нет вовсе — они зовут то же, что Control и пробел.

  /**
   * Кнопка прыжка в обзоре становится кнопкой «Выше» и работает как присед —
   * пока держат (таск 192, таск 200). От первого лица та же кнопка остаётся
   * разовым прыжком по щелчку, и второго способа прыгнуть не завелось.
   */
  function risePress(event) {
    if (riseFinger !== null || view !== "around") return;
    event.preventDefault();
    riseFinger = event.pointerId;
    if (jumpButton.setPointerCapture) {
      try {
        jumpButton.setPointerCapture(event.pointerId);
      } catch (error) {
        // захват указателя кнопке не дали — отпускание поймаем окном
      }
    }
    riseStart();
  }

  function riseRelease(event) {
    if (riseFinger === null) return;
    if (event && event.pointerId !== undefined && event.pointerId !== riseFinger) return;
    riseStop();
  }

  // ——— «Действие» пальцем (таск 09 сценариев, G20) ———
  //
  // Нажали — то же, что нажатие E, отпустили — то же, что его отпускание:
  // у отвязанной клавиши между ними и решается одиночное, двойное или долгое.
  // Целится кнопка серединой поля — там стоит прицел.
  let actionFinger = null;

  function actionPress(event) {
    if (actionFinger !== null) return;
    event.preventDefault();
    actionFinger = event.pointerId;
    if (actionButton.setPointerCapture) {
      try {
        actionButton.setPointerCapture(event.pointerId);
      } catch (error) {
        // захват указателя кнопке не дали — отпускание поймаем окном
      }
    }
    actOnAim(homeOn() ? "key" : "click", fieldMiddle());
  }

  function actionRelease(event) {
    if (actionFinger === null) return;
    if (event && event.pointerId !== undefined && event.pointerId !== actionFinger) return;
    actionFinger = null;
    homeRelease(Boolean(event && event.type === "pointercancel"));
  }

  /**
   * Кнопка приседа. От первого лица она **переключает** (правка после сборки
   * сценариев: «присед сделай не удержанием, а переключением»): нажал —
   * присел, нажал ещё раз — встал, и идти пригнувшись можно, не держа её. В
   * обзоре та же кнопка — «Ниже», и её держат, как Control (таск 200).
   */
  function crouchPress(event) {
    if (view === "person") {
      event.preventDefault();
      crouchLatch(!crouchLatched);
      return;
    }
    if (crouchFinger !== null) return;
    event.preventDefault();
    crouchFinger = event.pointerId;
    if (crouchButton.setPointerCapture) {
      try {
        crouchButton.setPointerCapture(event.pointerId);
      } catch (error) {
        // захват указателя кнопке не дали — отпускание поймаем окном
      }
    }
    crouchStart();
  }

  /**
   * Включить или снять присед кнопкой. Встать негде — `stanceTick` оставит
   * присед и скажет об этом той же строкой, что отпущенному Control.
   */
  function crouchLatch(value) {
    if (!savedViewApplying && Boolean(value) !== crouchLatched) savedViewResume();
    if (crouchLatched === value) return;
    crouchLatched = value;
    crouchButton.classList.toggle("is-on", value);
    syncStanceWords();
    walkSchedule();
  }

  // Отпустили палец, увели его за край, потеряли захват, ушли из вида от
  // первого лица — всё это одно и то же: кнопку больше не держат.
  function crouchRelease(event) {
    if (crouchFinger === null) return;
    if (event && event.pointerId !== undefined && event.pointerId !== crouchFinger) return;
    crouchStop();
  }

  /**
   * Место под человеком изменилось не шагом (перенос кликом, переход по
   * лестнице, правка чертежа) — присевший, которому не давали встать, мог
   * оказаться там, где можно. Часы в этот миг стоят, и спросить об этом надо
   * руками.
   */
  function stanceRecheck() {
    // Пол под ногами мог уйти тем же переносом (кликнули в дыру, переставили
    // чертёж, включили «Все этажи»): часы в этот миг стоят, и падение начать
    // некому. Будить их безопасно — `walkSchedule` сам спросит, держит ли ход
    // хоть кто-нибудь (таск 229, G342).
    fallSnap = null;
    walkSchedule();
    if (crouching() || !crouchStuck) return;
    if (!volumeCanStand(scene, person, volumeStanceHead(stance), { ghost: ghosting() })) return;
    crouchStuck = false;
    stuckSaid = false;
    walkSchedule();
  }

  /**
   * Пустить ход. Часы ставятся **здесь**, на пуске: отсюда ход начинают
   * события — нажатая клавиша, палец на площадке, пропавший пол под ногами.
   */
  function walkSchedule() {
    if (walking || !moving() || closed) return;
    clock = now();
    walking = scheduleFrame(walkTick);
  }

  /**
   * Заказать следующий тик **изнутри кадра** — и часов не трогать (дефект
   * D81, таск 233).
   *
   * Прежде продолжение шло той же `walkSchedule`, и она переставляла `clock`
   * на «сейчас» — то есть **после** шага и кадра. Время, ушедшее на сам кадр,
   * из счёта выпадало, и чем дороже кадр, тем медленнее шли ходьба и падение:
   * на объекте заказчика полёт с трёх метров вместо 0,81 с (√(2h/g), таск 229)
   * занимал секунды, и всё это время поле перерисовывалось. Правило простое:
   * часы ставит пуск, а продолжение их только читает.
   */
  function walkAgain() {
    if (walking || !moving() || closed) return;
    walking = scheduleFrame(walkTick);
  }

  function walkTick() {
    walking = 0;
    if (!moving() || closed) return;
    const time = now();
    const step = Math.min(0.1, Math.max(0, (time - clock) / 1000));
    clock = time;
    const { forward, side, spin, scale, speed } = volumeNavigationInput(keys, pad, step, view === "person" ? null : around);
    if (forward || side || spin || riseHeld || crouchHeld) savedViewResume();
    if (spin) {
      if (view === "person") person.yaw += spin;
      else aroundTurn(around.yaw + spin, around.pitch);
    }
    // Стойка — только у человека: в обзоре Control значит «ниже», а не
    // «присесть», и приседать там некому (таск 200, G304).
    stanceTick(step);
    if (view === "person") {
      if (forward !== 0 || side !== 0) {
        // Пешком ход идёт **по плану**, а не по направлению взгляда: с
        // опущенным взглядом иначе уходишь в пол, и это чувствуется как
        // провал, а не как шаг.
        const basis = volumeBasis(person);
        const flat = Math.hypot(basis.fwd.x, basis.fwd.y) || 1;
        const dx = ((basis.fwd.x / flat) * forward + basis.right.x * side) * scale;
        const dy = ((basis.fwd.y / flat) * forward + basis.right.y * side) * scale;
        // Макушку даёт стойка (G234): присевший проходит там, где низко, — и
        // ровно там, где это правда проходимо. Отметка «сквозь стены» снимает
        // этот счёт целиком, и снимает его одно место — `volumeStep`.
        const moved = volumeStep(scene, person, dx, dy, volumeStanceHead(stance), { ghost: ghosting() });
        person.x = moved.x;
        person.y = moved.y;
        syncWhere();
        stairCheck();
      }
    } else {
      aroundFly(forward, side, scale, speed);
    }
    paint();
    walkAgain();
  }

  function keyStop(code) {
    if (code) keys.delete(code);
    else keys.clear();
    walkStop();
  }

  // Ход держать больше некому — часы останавливаются. Отдельно от `keyStop`:
  // палец с площадки сняли, а зажатую клавишу при этом отпускать нельзя.
  function walkStop() {
    if (moving() || !walking) return;
    cancelFrame(walking);
    walking = 0;
  }

  // ——— мышь ———
  //
  // Голову вертят двумя способами, и оба нужны. Захват указателя — то самое
  // «как в игре»: мышь водит взглядом без нажатой кнопки. Но захват даёт не
  // каждый браузер и не во всякой вкладке, поэтому перетаскивание работает
  // всегда и само по себе.

  /**
   * Повернуть взгляд — **одно правило на оба вида** (таск 207, G312).
   *
   * Слова заказчика: «почему движение мыши с зажатой клавишей перемещает
   * камеру вокруг какой-то цели, а не просто поворачивает камеру как при виде
   * от 1 лица? должно быть так же». Орбита, которую таск 200 оставил
   * рысканью, отменена: камера вертится **на месте** — и считается это здесь,
   * одним счётом. Разница между видами осталась одна: чья это голова.
   */
  function lookBy(dx, dy) {
    const aim = view === "person" ? person : around;
    const next = volumeNavigationLook(aim, dx, dy);
    lookTurn(next.yaw - aim.yaw, next.pitch - aim.pitch);
    redraw();
  }

  /** Повернуть взгляд на угол — в радианах, вверх положительно. Кадр заказывает зовущий. */
  function lookTurn(yawBy, pitchBy) {
    const aim = view === "person" ? person : around;
    const yaw = aim.yaw + yawBy;
    const pitch = volumeClampPitch(aim.pitch + pitchBy);
    if (view === "person") {
      person.yaw = yaw;
      person.pitch = pitch;
    } else {
      aroundTurn(yaw, pitch);
    }
  }

  function onPointerDown(event) {
    // Ctrl+щелчок на Mac — вызов контекстного меню, а не присед (G234): правило
    // то же, что у Ctrl с буквой, только модификатором тут работает мышь.
    if (event.ctrlKey) crouchStop();
    if (event.button !== 0) return;
    // Чьё это нажатие — холста или кнопки поверх него — решает `volumeFieldDown`
    // (там же разобрано, почему под захватом мыши холст событий не получает).
    const touch = event.pointerType === "touch";
    if (!volumeFieldDown({ onCanvas: event.target === node, locked, touch })) return;
    stage.focus({ preventScroll: true });
    // Пальцем — своё управление: ход слева, взгляд справа (`touchDown`).
    if (touch) {
      setTouch(true);
      touchDown(event);
      return;
    }
    // Сдвиг считается от точки нажатия — так поворот головы отличается от
    // щелчка (`onPointerUp`). **Под захватом этой мерки нет нарочно**: курсор
    // стоит, двигается взгляд, и `moved` остаётся ложью — щёлкнул значит
    // щёлкнул, как в играх (разбор — у `onPointerUp`).
    look = { x: event.clientX, y: event.clientY, moved: false };
    // Отвязанная клавиша под рукой — нажатие начинается сейчас (таск 09).
    homeGestureStart(event);
  }

  function onPointerMove(event) {
    // Палец на поле — ход или взгляд (`touchMove`): мышиному повороту его
    // движения не достаются.
    if (event.pointerType === "touch" && touchMove(event)) return;
    // Alt у магнита линейки — тот же, что на плане, и читается он у руки (таск
    // 283). Отметка ставится **до** всех веток: под захватом мыши ход уходит в
    // поворот взгляда, а магнит и там обязан знать, держат ли Alt.
    measureAlt(event.altKey === true);
    if (locked) {
      lookBy(event.movementX || 0, event.movementY || 0);
      return;
    }
    const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : { left: 0, top: 0 };
    const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    // Рука — только над полем. Увели курсор на панель или за окно — руки нет, и
    // целится прицел (G213): клавиша, переставшая работать от того, что мышь
    // лежит на кнопке, была бы загадкой.
    const box = viewport();
    pointer = at.x >= 0 && at.y >= 0 && at.x <= box.width && at.y <= box.height ? at : null;
    if (!look) {
      // Курсор просто ведут по полю — смотрим, не навели ли на дверь (G207).
      syncAim();
      return;
    }
    const dx = event.clientX - look.x;
    const dy = event.clientY - look.y;
    look = { x: event.clientX, y: event.clientY, moved: look.moved || Math.hypot(dx, dy) > 2 };
    lookBy(dx, dy);
  }

  function onPointerUp(event) {
    if (event.pointerType === "touch" && touchUp(event)) return;
    const started = look;
    look = null;
    // Захвата указателя кнопка могла и не получить — тогда отпускание придёт
    // сюда, и присед обязан сняться здесь же: палец свой она узнает сама.
    crouchRelease(event);
    riseRelease(event);
    actionRelease(event);
    // Нажатие клавиши, начатое на опускании, кончается здесь; повёл взглядом —
    // это был поворот головы, а не нажатие (таск 09 сценариев).
    if (started) homeGestureEnd(started.moved);
    // Щелчком считается нажатие **без сдвига**: иначе поворот головы
    // перетаскиванием кончался бы открытой дверью.
    //
    // **Под захватом мыши порога нет, и это нарочно** (таск 249): курсор стоит
    // на месте, двигается взгляд, и `moved` не обновляется вовсе
    // (`onPointerMove` уходит в поворот раньше). Мерить сдвиг там незачем — под
    // захватом мышь двигают всегда, и «повёл и щёлкнул» значит именно щелчок,
    // как в любой игре от первого лица. Целится он в середину поля, то есть в
    // то, что в этот миг под прицелом.
    if (closed || !started || started.moved) {
      homeGesture = null;
      return;
    }
    fieldTap(event);
  }

  /**
   * Нажатие по полю — щелчок мышью или касание пальцем без сдвига: перенос по
   * миникарте, дверь, устройство, выделение, перенос кликом по полу в обзоре.
   */
  function fieldTap(event) {
    // ——— щелчок равноценен E (G235) ———
    //
    // Слова заказчика: «клик на дверь должен тоже её открывать. Клик
    // равноценен нажатию E на объект под курсором». **Это меняет решение таска
    // 150**, где щелчок по двери только запоминал, о какой двери речь, а
    // открывала её клавиша. Мышь при этом догнала палец: касанием дверь
    // открывалась уже в таске 149 — теперь у пальца и у мыши одно правило, а не
    // два.
    //
    // Разводится всё **по тому, на что показали**, а не по виду и не по
    // устройству: дверь — открыть, вещь — выделить, а щелчок **мимо того и
    // другого** значит своё, потому что у E там нет дела вовсе. Отсюда и
    // перенос кликом по полу в обзоре (G212) никуда не девается: он живёт
    // ровно в ветке «ни двери, ни вещи», то есть там же, где жил, — и ни одной
    // точки поля у него новое правило не отняло. Дверь и до таска 159
    // забирала щелчок себе (запоминала его), только проку от этого мышью не
    // было никакого.
    if (!scene.empty) {
      const at = atEvent(event);
      // ——— щелчок по миникарте переносит (G270) ———
      //
      // «В режиме от первого лица при клике курсором на миникарте телепортируй
      // туда». Карта — накладка поверх кадра, и щелчок по ней принадлежит ей,
      // а не тому, что за ней: иначе человек, ткнувший в дальнюю комнату,
      // открывал бы дверь, случайно оказавшуюся под картой.
      //
      // Под захваченной мышью карта щелчка не берёт: курсора там нет вовсе, и
      // прицел стоит посреди поля (таск 159) — щёлкать по углу экрана нечем.
      //
      // Куда человек встанет, решает **то же правило, что у переноса кликом по
      // полу** (G212): `volumeMoveTo` выталкивает тело из стены и ставит
      // вплотную к ней, а место теснее тела меняет на ближайшее свободное
      // (D39). Второго правила «куда можно встать» в сборке нет.
      if (view === "person" && !locked) {
        const spot = volumeMinimapAt(viewport(), scene.boundsMm, at, volumeParamsRead().minimap, minimapRoom);
        if (spot) {
          const moved = volumeMoveTo(scene, spot, volumeStanceHead(stance));
          person.x = moved.x;
          person.y = moved.y;
          // Перенесли присевшего — под низким он остался или вышел, решает
          // новое место (G234); у лестницы спросит про этаж, как при ходьбе.
          stanceRecheck();
          syncWhere();
          stairCheck();
          redraw();
          return;
        }
      }
      // Линейка забирает щелчок себе — раньше двери, вещи и переноса по полу,
      // но **после миникарты** (таск 237). Карта — накладка в углу, щелчок по
      // ней принадлежит ей: по ней переносятся, а не целятся в поверхность, и
      // отнимать у человека единственный способ дойти до дальней комнаты,
      // пока включена линейка, было бы не к делу. То же правило, что у шкалы
      // на плане: полоса заведена, чтобы с неё тянули, и клик по ней линейке
      // не достаётся.
      //
      // Под захватом мыши конец ложится туда, куда смотрит прицел, — в ту же
      // точку, за которой он и так шёл живым концом (`measureFollow`). До
      // таска 249 щелчок под захватом не доходил сюда вовсе, и мерить, не
      // отпуская мышь, было нельзя.
      if (measuring()) {
        measurePut(at);
        return;
      }
      const door = doorUnder(at);
      const choice = aimChoiceAt(at, door);
      if (choice.kind === "door") aimedDoor = choice.id;
      // Захват мыши после попадания не просится: человек целился в розетку или
      // в дверь, а не в поле.
      const acted = actOnChoice(choice, at, "click");
      homeGesture = null;
      if (acted) return;
      // Мимо — снимает выделение, как тап по пустому месту плана.
      select(null);
      pickChannel(null);
      // Клик по обзору переносит туда, куда показали (G212). Захват мыши в
      // обзоре при этом не просится: у клика здесь свой смысл, а голову в
      // обзоре водят перетаскиванием, как и раньше.
      if (view === "around") {
        const place = volumeFloorAt(camera(), viewport(), at.x, at.y);
        if (place) {
          // Перенос — та же ходьба, только сразу: куда присевший пройдёт, туда
          // он и переносится (G234). Стоя под низкое его не поставит ничто.
          const moved = volumeMoveTo(scene, place, volumeStanceHead(stance));
          person.x = moved.x;
          person.y = moved.y;
          // Перенесли присевшего — под низким он остался или вышел, решает
          // новое место (G234).
          stanceRecheck();
          syncWhere();
          redraw();
        }
        return;
      }
    }
    if (locked) return;
    // Пальцем захват указателя не просится: курсора нет, захватывать нечего, а
    // отказ браузера на каждое касание — лишняя работа и мигание.
    if (!touching) grabPointer();
  }

  // Захват мыши. Браузер вправе отказать — и это не беда: перетаскивание
  // никуда не делось, и вторым способом водить взглядом остаётся оно.
  function grabPointer() {
    if (typeof stage.requestPointerLock !== "function") return;
    try {
      const got = stage.requestPointerLock();
      if (got && typeof got.catch === "function") got.catch(() => {});
    } catch (error) {
      // захват не дали — молчим
    }
  }

  function onLockChange() {
    locked = document.pointerLockElement === stage;
    // Где лежал курсор до захвата — забывается: вернув его, браузер ставит
    // указатель сам, и прицел, оставшийся на старом месте, показывал бы на
    // то, во что человек уже не целится. До первого движения мыши он стоит
    // посреди поля — то есть там, где целился миг назад (G235).
    pointer = null;
    // Мышь отдали виду — курсора нет, и целится середина поля; вернули — рука.
    syncAimNode();
    syncHint();
  }

  /**
   * Колесо и трекпад в обзоре (таск 195, требование G299).
   *
   * Слова заказчика: «я же просил в обзоре скролл 2 пальцами… сейчас 2
   * пальцами всегда зум». Браузер шлёт двухпальцевый свайп трекпада тем же
   * `wheel`, что и колесо мыши, и своего разбора у объёма нет: что пришло,
   * решает общий `gestureWheel` — та же дверь, что у плана и чертежа (G241).
   *
   * Что из ответа получается:
   *
   *   `pan`  — свайп двумя пальцами **возит обзор по полу**, тем же переводом
   *            `volumeAroundPan`, которым его возят два пальца на стекле.
   *            Слово заказчика — «скролл», то есть сдвиг: вращение вокруг цели
   *            осталось за перетаскиванием, и отнимать у свайпа сдвиг в пользу
   *            второго способа вертеть головой было бы подменой просьбы.
   *   `zoom` — щипок трекпада (он приходит с `ctrlKey`) и колесо мыши
   *            **отодвигают камеру**: мышь двумя пальцами не водят, а щипок и
   *            на плане приближение. Расстояние делится на множитель — развели
   *            пальцы, значит камера подошла.
   *
   * Взгляд колесо не трогает вовсе. До таска 195 оно само делало вид круче,
   * чтобы камера не нырнула под крышу; с таска 200 камера стоит сама, и
   * приближение значит ровно «камера подошла к тому, на что смотрит», а не
   * «взгляд опустился». Пол и здесь держит (`volumeAroundEye`): подойти к цели
   * сквозь плиту нельзя.
   */
  function onWheel(event) {
    // Карточка метки лежит поверх поля и сама прокручивается (`overflow: auto`).
    // Курсор над ней — колесо и два пальца тачпада листают карточку, а не
    // двигают сцену: иначе длинный комментарий не дочитать. Щипок (он приходит
    // с `ctrlKey`) остаётся приближением сцены, как и над остальным полем.
    if (!event.ctrlKey && event.target && card.contains(event.target)) return;
    if (!event.ctrlKey && event.target?.closest?.(".canvas-hint__text.is-scrollable")) return;
    if (view !== "around") return;
    event.preventDefault();
    const step = gestureWheel(event, wheelStreak);
    wheelStreak = step.streak;
    if (step.kind === "pan") {
      const moved = volumeAroundPan(around, viewport(), step.panX, step.panY);
      aroundSlide(moved.dx, moved.dy);
    } else {
      aroundZoom(step.factor);
    }
    redraw();
  }

  // ——— палец: площадка ходьбы, щипок, кнопки на поле (таск 149) ———
  //
  // Площадка показывается по первому касанию и больше не прячется: один раз
  // зашли пальцем — дальше им и ходят. Обратно к мыши окно не переключается
  // само, и это нарочно — кнопка, исчезающая под рукой, хуже лишней.

  function setTouch(value) {
    if (touching === value) return;
    touching = value;
    sync();
  }

  // ——— палец на поле: ход слева, взгляд справа (правка после сборки сценариев) ———
  //
  // Разбор — у `VOLUME_STICK_RADIUS`. Каждый палец узнаётся по `pointerId`:
  // левый ходит, правый смотрит, оба вместе — как в любом мобильном шутере.

  function fieldRect() {
    return node.getBoundingClientRect ? node.getBoundingClientRect() : { left: 0, top: 0, width: viewport().width, height: viewport().height };
  }

  /** Круг джойстика под пальцем: середина — где лёг палец, кружок — куда увёл. */
  function drawStick(dx, dy) {
    if (!stick) return;
    const rect = fieldRect();
    stickNode.hidden = false;
    stickNode.style.left = stick.bx - rect.left - VOLUME_STICK_RADIUS + "px";
    stickNode.style.top = stick.by - rect.top - VOLUME_STICK_RADIUS + "px";
    stickKnob.style.transform = "translate(" + dx + "px, " + dy + "px)";
    stickGhost.hidden = true;
  }

  function hideStick() {
    stickNode.hidden = true;
    stickKnob.style.transform = "";
    stickGhost.hidden = !touching || scene.empty;
  }

  /** Пальцы сняты все: поле перестало быть сенсорным, поле пустое, окно ушло. */
  function touchCancel() {
    stick = null;
    pad = null;
    lookTouches.clear();
    hideStick();
    walkStop();
  }

  function touchDown(event) {
    event.preventDefault();
    const rect = fieldRect();
    const zone = volumeTouchZone(event.clientX - rect.left, rect.width || viewport().width);
    const at = { id: event.pointerId, sx: event.clientX, sy: event.clientY, moved: false };
    if (zone === "move" && !stick) {
      stick = { ...at, bx: event.clientX, by: event.clientY };
      homeGestureStart(event);
      return;
    }
    const kind = lookTouches.down(event.pointerId, { x: event.clientX, y: event.clientY }, view === "around");
    if (kind === "start") homeGestureStart(event);
    if (kind === "pinch") homeGesture = null;
  }

  /** Сдвиг пальца на поле. `true` — палец поля, событие разобрано. */
  function touchMove(event) {
    if (stick && event.pointerId === stick.id) {
      event.preventDefault();
      const next = volumeStickFollow({ x: stick.bx, y: stick.by }, { x: event.clientX, y: event.clientY }, VOLUME_STICK_RADIUS);
      stick.bx = next.base.x;
      stick.by = next.base.y;
      if (!stick.moved && Math.hypot(event.clientX - stick.sx, event.clientY - stick.sy) > VOLUME_TAP_SLOP_PX) stick.moved = true;
      if (!stick.moved) return true;
      const move = volumePadVector(next.dx, next.dy, VOLUME_STICK_RADIUS);
      pad = { ...move, run: Math.hypot(move.forward, move.side) >= VOLUME_STICK_RUN };
      drawStick(next.dx, next.dy);
      walkSchedule();
      return true;
    }
    const step = lookTouches.move(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!step) return false;
    event.preventDefault();
    if (step.kind === "pinch") {
      aroundZoom(step.factor);
      const moved = volumeAroundPan(around, viewport(), step.panX, step.panY);
      aroundSlide(moved.dx, moved.dy);
      redraw();
    } else if (step.kind === "look") {
      const chosen = volumeParamsRead();
      const turn = volumeTouchLook(step.dx, step.dy, chosen.lookSpeed, chosen.lookInvert === true);
      lookTurn(turn.yaw, turn.pitch);
      redraw();
    }
    return true;
  }

  /** Палец сняли. `true` — палец поля, событие разобрано. */
  function touchUp(event) {
    if (stick && event.pointerId === stick.id) {
      const moved = stick.moved;
      stick = null;
      pad = null;
      hideStick();
      walkStop();
      homeGestureEnd(moved);
      if (moved) homeGesture = null;
      else fieldTap(event);
      return true;
    }
    const finger = lookTouches.up(event.pointerId);
    if (!finger) return false;
    homeGestureEnd(!finger.tap);
    if (finger.tap) fieldTap(event);
    else homeGesture = null;
    return true;
  }

  // ——— лестница и этажи (таск 149) ———
  //
  // «У схем можно задавать этаж, а при подходе к любой лестнице спрашивать
  // нужный этаж. Если 2 этажа, то просто с подтверждением переходить».
  //
  // Спрашивается **на подходе**: вопрос всплывает сам, когда человек подошёл к
  // лестнице (`VOLUME_STAIR_REACH_MM`), и не всплывает второй раз у той же
  // лестницы, пока от неё не отойдут. Один этаж на выбор — подтверждение одной
  // кнопкой, как и просил заказчик; больше — список этажей.

  /** Лестница, у которой стоит человек, или `null`. */
  function stairHere() {
    if (scene.empty || view !== "person") return null;
    const near = volumeStairNear(scene.stairs, person, undefined, scene);
    return near ? near.stair : null;
  }

  /** Куда ведёт лестница: этажи других схем, годные для перехода. */
  function floorOptions() {
    return volumeFloors(getState().project, schemeId).options;
  }

  // Шаг сделан — не подошли ли к лестнице. Вопрос задаётся один раз на подход:
  // `stairAsked` помнит ту лестницу, про которую уже спросили, а выход из её
  // окрестности снова разрешает вопрос.
  function stairCheck() {
    const stair = stairHere();
    const id = stair ? stair.objectId : null;
    if (id === stairAsked) return;
    stairAsked = id;
    syncStair();
    if (!stair || ask) return;
    askStairs(false);
  }

  /** Кнопка «Этаж» и строка подсказки — по тому, стоим ли мы у лестницы. */
  function syncStair() {
    const action = floorAction();
    stairButton.hidden = action.kind === "none" || Boolean(ask);
    if (!stairButton.hidden) {
      stairButton.textContent = action.label;
      stairButton.title = action.title;
    }
    // Та же кнопка в колонке: один ответ `volumeFloorAction` на оба места,
    // разойтись им нечем. В поле кнопка нужна тому, кто идёт пальцем и смотрит
    // в комнату; в колонке — тому, кто смотрит на панель.
    floorButton.hidden = stairButton.hidden;
    if (!floorButton.hidden) {
      floorButton.textContent = action.label;
      floorButton.title = action.title;
    }
    const floor = schemeFloorOf(getState().project, schemeId);
    floorLine.textContent =
      floor === null || floor === undefined ? strings.volume.floorNone : String(floor);
    syncHint();
  }

  /** Что сейчас делает кнопка этажей и о чём говорит подсказка. */
  function floorAction() {
    return volumeFloorAction(stairHere(), floorOptions(), backFloor(), { hints: hintsOn() });
  }

  /**
   * Куда зовёт возврат (G216) — или `null`, если звать некуда.
   *
   * Условий два, и оба обязательны: мы **пришли сюда переходом** (окно помнит
   * дорогу, пока открыто) и **лестницы на этой схеме нет ни одной**. Есть
   * лестница — ею и пользуются, правило таска 149 не трогается вовсе.
   *
   * Схему, с которой пришли, могли удалить под окном — тогда возврата нет: имя
   * и этаж спрашиваются у объекта каждый раз, а не запоминаются вместе с
   * дорогой.
   */
  function backFloor() {
    if (!cameFrom) return null;
    if ((scene.stairs || []).length > 0) return null;
    const project = getState().project;
    const found = findScheme(project, cameFrom.schemeId);
    if (!found) return null;
    return { schemeId: found.id, name: found.name, floor: schemeFloorOf(project, found.id) };
  }

  /** Кнопка этажей и Enter: у лестницы — вопрос, без неё — возврат. */
  function floorByHand() {
    if (stairHere()) {
      askStairs(true);
      return;
    }
    goBackFloor();
  }

  /**
   * Спросить про этаж. `byHand` — спросили кнопкой или Enter: тогда молчать
   * нельзя даже там, где переходить некуда, иначе кнопка выглядит сломанной.
   */
  function askStairs(byHand) {
    const stair = stairHere();
    if (!stair) {
      if (byHand) notify(strings.volume.stairNoFloors, "info");
      return;
    }
    const options = floorOptions();
    if (options.length === 0) {
      // Подсказка про это уже говорит (`volumeFloorAction`) — вопроса без
      // ответов не задаём.
      if (byHand) notify(strings.volume.stairNoFloors, "info");
      return;
    }
    // Вопрос забирает клавиатуру и отпускает мышь: по курсору в нём и щёлкают.
    keyStop(null);
    touchCancel();
    askWasLocked = locked;
    if (locked && typeof document.exitPointerLock === "function") document.exitPointerLock();
    ask = { stair, options };
    askText.textContent =
      options.length === 1
        ? text("volume.stairOne", { floor: options[0].floor })
        : strings.volume.stairPick;
    const buttons = options.map((option, index) =>
      uiButton(
        options.length === 1 ? strings.volume.stairGo : text("volume.stairOption", option),
        {
          class: "ui-btn" + (index === 0 ? " ui-btn--accent" : ""),
          on: { click: () => goToFloor(option) },
        },
      ),
    );
    buttons.push(uiButton(strings.volume.stairStay, { on: { click: () => closeAsk() } }));
    askRow.replaceChildren(...buttons);
    askBox.hidden = false;
    syncStair();
  }

  function closeAsk() {
    if (!ask) return;
    ask = null;
    askBox.hidden = true;
    askRow.replaceChildren();
    if (askWasLocked && !touching) grabPointer();
    askWasLocked = false;
    syncStair();
  }

  /**
   * Перейти на другой этаж.
   *
   * **Человек выходит у лестницы** (дефект D58, слова заказчика: «почему при
   * переходе между схемами по лестнице я оказываюсь в середине объекта, а не
   * возле лестницы?»). Считает это `volumeStairLanding` — одно место на всю
   * сборку, разбор у него же: выход с лестницы, если он нарисован, иначе
   * площадка рядом с самим маршем, и взгляд прочь от неё, в комнату.
   *
   * **Прежнее правило «то же место плана»** (таск 149) осталось ровно на тот
   * случай, ради которого и годилось: лестничной клетки на новом этаже не
   * нарисовано вовсе. И оно стало честнее — место пересчитано через привязку
   * схем (таск 205), то есть это та же точка **дома**, а не та же точка чужого
   * чертежа. Разошлись эти два правила именно из-за нулей: у каждой схемы свой,
   * и «те же координаты» выносили человека на середину квартиры.
   *
   * Что остаётся при человеке: открытые двери (у этажей свои проёмы, и
   * вернувшись назад он найдёт свои двери как оставил) и вид. Что сбрасывается:
   * выделение — выделенная метка осталась на прежнем этаже, и карточка про неё
   * говорила бы о том, чего в кадре нет.
   */
  function goToFloor(option) {
    closeAsk();
    const state = getState();
    if (!findScheme(state.project, option.schemeId)) return;
    // Где мы стояли на покидаемой схеме и откуда пришли — в память окна
    // (G216): с этажа, где лестницы не нарисовано, человек вернётся сюда
    // кнопкой и встанет у той же лестницы.
    const was = { x: person.x, y: person.y };
    const from = schemeId;
    // Чем воспользовались — маршем или выходом: прибытие ищет **парную** вещь
    // (таск 204). Спрашивается это до смены схемы: после неё под ногами уже
    // другой этаж.
    const used = stairHere();
    leaveScheme();
    schemeId = option.schemeId;
    // Этаж, на который поднялись, становится текущей схемой всего приложения
    // (таск 153): список меток справа, имя в шапке и подсветка в списке схем
    // обязаны говорить про тот этаж, на котором человек стоит. Своя подписка
    // этого изменения не увидит как смены схемы — `schemeId` уже равен ему.
    setState({ schemeId });
    setScene(state);
    // Место ухода в координатах нового этажа: им выбирается лестница, когда
    // их несколько, и оно же работает запасным местом.
    const want = sameSpotOn(state.project, from, schemeId, was);
    const landing = volumeStairLanding(
      scene,
      want,
      volumeStanceHead(stance),
      used && used.stair ? used.stair.key : null,
    );
    const moved = volumeMoveTo(scene, landing || want, volumeStanceHead(stance));
    person.x = moved.x;
    person.y = moved.y;
    // Лицом в комнату: с лестницы сходят в ту сторону, где есть место. Без
    // лестницы взгляд не трогается — человек идёт дальше, куда смотрел.
    if (landing) person.yaw = landing.yaw;
    aroundLookAt(person.x, person.y);
    select(null);
    // У лестницы, с которой сошли, вопрос второй раз не задаётся: иначе он
    // всплыл бы сразу же и предложил вернуться обратно.
    stairAsked = (stairHere() || {}).objectId || null;
    sync();
    notify(
      landing
        ? text("volume.stairArrived", { floor: option.floor, what: volumeFloorWord(landing.key, true) })
        : text("volume.stairArrivedPlain", { floor: option.floor }),
      "info",
    );
  }

  // ——— выбор схемы (G217) и возврат (G216) ————————————————————————————————
  //
  // «В окне добавь выбор схемы ещё».
  //
  // Это и есть выход из тупика, который назвал исполнитель таска 149: на этаж
  // без нарисованной лестницы попасть было можно, а вернуться нечем. Выдумывать
  // там лестницу нельзя (её нет на чертеже), заводить вторую кнопку «обратно» —
  // значит заводить второй способ сменить схему. Выбор в шапке закрывает и то и
  // другое: он доступен всегда и на любой схеме.

  /**
   * То же место **дома**, пересчитанное из координат одной схемы в координаты
   * другой (таск 205, G309).
   *
   * У каждой схемы свой ноль — он приходит с подложки, — и «те же координаты»
   * на соседнем этаже означают другое место дома. Разницу знает привязка, и
   * спрашивается она одной дверью (`volumeSchemeOriginMm`); без привязки
   * разница нулевая, и всё остаётся как было (G68).
   */
  function sameSpotOn(project, fromId, toId, at) {
    if (!at || fromId === toId) return at;
    const from = volumeSchemeOriginMm(project, fromId);
    const to = volumeSchemeOriginMm(project, toId);
    return { ...at, x: at.x + from.x - to.x, y: at.y + from.y - to.y };
  }

  /** Запомнить, где человек стоит на нынешней схеме. */
  function rememberPlace() {
    visited.set(schemeId, { x: person.x, y: person.y, yaw: person.yaw, pitch: person.pitch });
  }

  /** Уходим со схемы: где стояли — в память, а сама схема — «откуда пришли». */
  function leaveScheme() {
    rememberPlace();
    cameFrom = { schemeId };
  }

  /**
   * Вернуться туда, откуда пришли (G216).
   *
   * **Куда встаёт человек** — туда, где стоял, когда уходил, и глядя в ту же
   * сторону. Это и есть «возврат в точке прихода»: уходил он от лестницы, по
   * ней и возвращается. Место проходит через `volumeMoveTo` — чертёж могли
   * поправить, пока окно открыто, и память не должна поставить человека в новую
   * стену.
   *
   * Что остаётся при человеке: открытые двери и вид. Что сбрасывается:
   * выделение — выделенная метка осталась на прежней схеме.
   */
  function goBackFloor() {
    const back = backFloor();
    if (!back) return;
    closeAsk();
    const state = getState();
    leaveScheme();
    const place = visited.get(back.schemeId) || null;
    const from = schemeId;
    schemeId = back.schemeId;
    setState({ schemeId });
    setScene(state);
    if (!scene.empty) {
      // Помним мы место **той** схемы, и пересчитывать его не надо. А вот
      // запасное (на ней ещё не стояли) приходит из координат покидаемой
      // схемы, и его переводит привязка (таск 205).
      const at = place || sameSpotOn(state.project, from, schemeId, { x: person.x, y: person.y, yaw: person.yaw });
      const moved = volumeMoveTo(scene, at, volumeStanceHead(stance));
      person.x = moved.x;
      person.y = moved.y;
      person.yaw = at.yaw;
      if (place) person.pitch = volumeClampPitch(place.pitch);
      aroundTurn(person.yaw, around.pitch);
      aroundLookAt(person.x, person.y);
    }
    select(null);
    // Вернулись мы к самой лестнице — и вопрос про этаж сам не всплывает:
    // иначе он предложил бы тут же подняться обратно.
    stairAsked = (stairHere() || {}).objectId || null;
    sync();
    notify(text("volume.backArrived", { where: volumeFloorName(back) }), "info");
  }

  // ——— снимок вида (таск 149) ———
  //
  // «Да, но просто возможность сделать „скрин“». Снимок — **ровно тот кадр,
  // который на поле**: тем же холстом, той же величины, без рамки, подписи и
  // полей. Имя собирает `exportFileName`, то есть то же правило, по которому
  // названы все выгрузки объекта, — снимок ложится в папку загрузок рядом с
  // ними, а не под случайным именем от браузера.

  async function shot() {
    const name = exportFileName(getState().project, text("volume.shotPart", { name: schemeName() }), "png");
    try {
      exportDownload(await viewPng(node), name);
      notify(text("volume.shotDone", { name }), "success");
    } catch (error) {
      notify(error && error.message ? error.message : strings.exportPanel.failed, "error");
    }
  }

  function schemeName() {
    const found = findScheme(getState().project, schemeId);
    return found ? found.name : "";
  }

  // ——— клавиатура ———

  function onKeyDown(event) {
    if (!ours()) return;
    // Окошко климата у часов закрывается Esc и с ползунка под фокусом: окна
    // объёма Esc при открытом окошке не закрывает.
    if (event.key === "Escape" && air.isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      air.close(true);
      return;
    }
    // Клавиши принадлежат полю ввода, пока в нём фокус: «W» в имени помещения
    // не должно уводить человека на шаг вперёд.
    if (volumeTypingTarget(event.target)) return;
    // Пробел у галочки и переключателя — их единственная клавиша: прыжок её не
    // отбирает (`uiSpaceTarget`, находка 10 разбора механик). У кнопки остаётся
    // Enter, у галочки не осталось бы ничего.
    if (event.code === VOLUME_JUMP_KEY && uiSpaceTarget(event.target)) return;
    // Вопрос про этаж (таск 149) забирает клавиатуру себе: Enter переходит на
    // первый этаж из списка, Esc отказывается — и ни то, ни другое не доходит
    // до окна и до стопки диалогов. Иначе Esc закрыл бы весь объём, а Enter
    // нажал бы «Закрыть объём»: в стопке диалогов главное действие окна — она.
    if (ask) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeAsk();
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        goToFloor(ask.options[0]);
        return;
      }
      // Остальные клавиши при открытом вопросе не ходят и не вертят: человек
      // отвечает на вопрос, а не идёт.
      return;
    }
    // Enter — переход между этажами (таск 149, G216): у лестницы спрашивает про
    // этаж, на этаже без лестницы возвращает туда, откуда пришли. Это та же
    // клавиша «согласиться», которой отвечают на сам вопрос, и единственная
    // новая в окне: E, R, V, F, W A S D, стрелки, Shift и Alt заняты. Делает
    // она ровно то же, что кнопка на поле, — и решает это одно правило.
    if (event.key === "Enter" && event.target !== fpsPlate.button && floorAction().kind !== "none") {
      event.preventDefault();
      event.stopPropagation();
      floorByHand();
      return;
    }
    // Esc снимает линейку (таск 237) — раньше окна метки и раньше захвата
    // мыши: инструмент включён поверх всего, и первое, чего от Esc ждут, — это
    // убрать его. Захват при этом браузер отпускает сам, у него Esc не отнять.
    if (event.key === "Escape" && measuring()) {
      event.preventDefault();
      event.stopPropagation();
      measureDropAll();
      setState({ measuring: false });
      return;
    }
    // Esc закрывает окно метки (правка 2026-10-27): «Сделай что бы по Esc
    // закрывалось окно о метке, которое открывается по нажатию Q». Делает то
    // же, что крестик окна, — снимает выделение. Под захватом мышь браузер
    // отпускает сам: Esc у захвата отнять нельзя.
    if (event.key === "Escape" && !card.hidden) {
      event.preventDefault();
      event.stopPropagation();
      select(null);
      if (locked && typeof document.exitPointerLock === "function") document.exitPointerLock();
      return;
    }
    // Esc при захвате отпускает мышь и окна не закрывает: человек жмёт его,
    // чтобы вернуть курсор, а не чтобы уйти. Перехват в фазе погружения —
    // слушатель диалогов стоит на всплытии.
    if (event.key === "Escape" && locked) {
      event.stopPropagation();
      if (typeof document.exitPointerLock === "function") document.exitPointerLock();
      return;
    }
    // У панели последняя очередь после инструментов, карточки и захвата мыши.
    if (event.key === "Escape" && fpsPlate.meter) {
      event.preventDefault();
      event.stopPropagation();
      volumeParamsFlag("fps", false);
      return;
    }
    // Alt (на Mac — Option) отпускает мышь, как Esc (G211): «Показывай
    // курсор не только по Esc но и по Alt\Option кнопкам». С правки
    // 2026-10-27 — насовсем, а не пока держат: «сейчас курсор есть только пока
    // держишь, переделай просто что бы отпускалась привязка курсора». Вернуть
    // захват — щелчком по полю, как после Esc.
    //
    // `preventDefault` здесь не ставится нарочно: Alt — системный модификатор
    // ввода, и перехватывать его целиком значило бы ломать набор в других
    // полях страницы. Нам нужно его нажатие, а не его смысл.
    //
    // **Тот же Alt снимает магнит линейки** (таск 283): второй клавиши «без
    // магнита» в сборке нет ни в одном поле, а эта здесь была занята раньше —
    // и правило захвата старше, оно словами заказчика. Поэтому под захватом
    // Alt сперва отдаёт курсор, а магнит снимает тем же нажатием; без захвата
    // — то есть ровно там, где углом и целятся рукой — он только снимает
    // магнит. Кольцо гаснет сразу, не дожидаясь хода руки: `syncAim` зовётся
    // здесь же.
    if (volumeAltKey(event)) {
      measureAlt(true);
      if (measuring()) syncAim();
      if (locked && typeof document.exitPointerLock === "function") document.exitPointerLock();
      return;
    }
    // Присед и прыжок (G234). Разбор — `volumeStanceKey`: Control приседает сам
    // по себе и отменяет присед в сочетании, пробел прыгает и не прокручивает
    // страницу, системные сочетания с пробелом остаются системе.
    const stanceKey = volumeStanceKey(event);
    if (stanceKey === "crouch") {
      // `preventDefault` здесь не ставится по той же причине, что у Alt: Control
      // — модификатор ввода, и перехватывать его целиком значило бы ломать
      // сочетания на всей странице. Нам нужно его нажатие, а не его смысл.
      if (!event.repeat) crouchStart();
      return;
    }
    if (stanceKey === "combo") {
      crouchStop();
      return;
    }
    if (stanceKey === "jump") {
      // Прокрутка страницы и кнопка под фокусом снимаются здесь и в `onKeyUp`.
      event.preventDefault();
      // В обзоре пробел держат (таск 200): «пробел (прыжок) - выше». Автоповтор
      // клавиши к этому ничего не добавляет — поднимаемся, пока не отпустили.
      if (!event.repeat) {
        if (view === "around") riseStart();
        else jump();
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === "KeyV") {
      event.preventDefault();
      // Тот же ответ, что у кнопки на поле (таск 165): какой вид следующий,
      // считается в одном месте.
      setView(volumeViewSwitch(view).next);
      return;
    }
    if (event.code === "KeyF") {
      event.preventDefault();
      fit();
      return;
    }
    // E действует на то, на что смотришь (G207, G214).
    if (event.code === VOLUME_DOOR_KEY) {
      event.preventDefault();
      // При запущенном доме E — клавиша, которую держат (таск 09 сценариев):
      // автоповтор ничего не нажимает, отпускание — в `onKeyUp`.
      if (homeOn()) {
        if (!event.repeat) actOnAim("key");
        return;
      }
      actOnAim();
      return;
    }
    if (event.code === VOLUME_DOORS_KEY) {
      event.preventDefault();
      toggleAllDoors();
      return;
    }
    if (event.code === VOLUME_CARD_KEY) {
      event.preventDefault();
      openCardAt(aimPoint());
      return;
    }
    const known = volumeKeyMove(event.code) || event.code === "ShiftLeft" || event.code === "ShiftRight";
    if (!known) return;
    event.preventDefault();
    if (!keys.has(event.code)) keys.set(event.code, now());
    walkSchedule();
  }

  function onKeyUp(event) {
    // Отпустили Alt — магнит линейки вернулся (таск 283). `ours()` здесь не
    // спрашивается по той же причине, что у Control: отпустить клавишу могли и
    // в другом режиме, а снятый магнит остался бы висеть до следующего Alt.
    if (volumeAltKey(event)) {
      measureAlt(false);
      if (measuring()) syncAim();
      return;
    }
    // Отпустили E — нажатие клавиши выключателя кончилось (таск 09 сценариев).
    // `ours()` не спрашивается: отпустить можно и в другом режиме.
    if (event.code === VOLUME_DOOR_KEY) {
      homeRelease();
      return;
    }
    // Отпустили Control — встаём (G234). Спрашивать `ours()` здесь не нужно и
    // нельзя: человек мог уйти в другой режим, не отпустив клавишу, и присед
    // остался бы висеть.
    if (volumeCrouchKey(event.code)) {
      crouchStop();
      return;
    }
    // Нажатие кнопки пробелом браузер делает по **отпусканию**, и снять его
    // можно только здесь: пробел в объёме прыгает, а не нажимает кнопку, на
    // которой остался фокус после щелчка по панели.
    if (event.code === VOLUME_JUMP_KEY) {
      // Отпустили пробел — в обзоре перестаём подниматься (таск 200).
      // Спрашивать `ours()` для этого нельзя по той же причине, что у Control:
      // человек мог уйти в другой режим, не отпустив клавишу, и подъём остался
      // бы висеть.
      riseStop();
      if (ours() && !uiSpaceTarget(event.target)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    keyStop(event.code);
  }

  function onBlur() {
    keyStop(null);
    // Ушли с окна, держа E или «Действие», — нажатие брошено: отпускания не будет.
    homeRelease(true);
    // Ушли с окна с зажатым Control — его отпускание до нас не дойдёт, и
    // стоять в приседе до следующего нажатия человек не просил.
    crouchStop();
    // То же с пробелом в обзоре: подниматься до следующего нажатия он не просил.
    riseStop();
    // И то же с Alt (таск 283): его отпускание до нас не дойдёт, а магнит,
    // снятый до следующего нажатия Alt, человек не просил.
    measureAlt(false);
  }

  function onResize() {
    if (closed) return;
    resize();
  }

  // ——— полный экран ———
  //
  // Своей кнопки у режима больше нет (таск 153): во весь экран разворачивает та
  // же кнопка над полем, что и в двух других режимах, и разворачивает она
  // страницу целиком.
  //
  // С таска 166 страница в полном экране «Объёма» убирает с себя всё, кроме
  // поля (G246): шапку, обе колонки, нижний ряд и переключатель режимов. Что
  // именно уходит — в `styles.css`, отметку ставит `canvas.js`, а полю
  // остаётся своё: перемериться под новый размер и убрать с поля то, что лишнее
  // уже на нём — сводку и развёрнутую подсказку.
  //
  // Ответ «мы в голом поле?» не хранится флагом, а спрашивается: выйти можно
  // мимо кнопки — Esc, жест, переключение вкладки, — и запомненное разошлось бы
  // с настоящим молча. Правило при этом общее с страницей (`canvasFullscreenBare`),
  // своего второго у поля нет.

  function bare() {
    return canvasFullscreenBare(canvasFullscreenOn(document), screenMode());
  }

  /**
   * Где сейчас параметры: ряды в колонке или окно за кнопкой (таск 231, G351).
   *
   * Ответ один и считает его `volumeParamsHome`; поле только отдаёт ему два
   * довода, которые знает само, — раскладку и полный экран. Место закрылось —
   * кнопка прячется, а открытое окно закрывается вместе с ней: окно, повисшее
   * над полем, у которого параметры уже в колонке, и было бы тем вторым путём,
   * которого заказчик не хочет.
   */
  function syncParamsHome() {
    const home = volumeParamsHome(getState().layout, bare());
    const tabbed = home === "column";
    tabBar.hidden = !tabbed;
    // На узкой раскладке и в полном экране вкладок нет: там один и тот же
    // блок «Вид» в листе, а параметры — окном за кнопкой.
    viewExtra.hidden = tabbed && activeVolumeTab !== "view";
    showExtra.hidden = !tabbed || activeVolumeTab !== "show";
    homeExtra.hidden = !tabbed || activeVolumeTab !== "home";
    paramsFields.node.hidden = home !== "column" || activeVolumeTab === "view";
    paramsFields.syncGroups();
    paramsButton.shown(home === "window");
  }

  function onFullscreenChange() {
    if (closed) return;
    resize();
    // Сводка и подсказка узнают о полном экране только отсюда: состояние
    // сеанса не менялось, и подписка их не позовёт. Параметры — тоже: в полном
    // экране колонок нет, и ряды уступают место окну.
    sync();
  }

  // ——— подписи ———

  function syncWhere() {
    where.textContent = scene.empty || view !== "person" ? "" : volumeWhere(getState().project, scene, person);
    // Человек ходит — датчики его помещения видят его (история 2.8).
    homePresence();
  }

  /**
   * Сводка — правая плашка со знаком «i» (G228): где человек стоит, сколько в
   * сцене чего и чего в ней **не** видно.
   *
   * Предупреждения (неразмещённые метки, запасной габарит) — её часть, и
   * пропасть вместе со свёрнутой плашкой они не должны: кнопка получает точку
   * (`alert`), ту же самую, которой подсказка говорит «текст сменился».
   *
   * В пустом поле плашка молчит: всё, что она сказала бы, уже написано
   * посреди экрана, а второй раз то же самое — шум.
   */
  function syncSummary() {
    titleNode.textContent = volumeTitle(schemeName(), schemeFloorOf(getState().project, schemeId));
    // Поле во весь экран (таск 166, G246): сводка уходит целиком — вместе со
    // своим знаком. Она про объект, а не про руки: сколько стен и проёмов, чего
    // не хватает, где человек стоит. Это читают, стоя у стола, и ради этого из
    // полного экрана выходят — а выйдя, находят её на прежнем месте, с той же
    // точкой предупреждения.
    if (scene.empty || bare()) {
      summaryPlate.update([], { hidden: true });
      return;
    }
    meta.textContent = [
      text("volume.counts", {
        walls: scene.wallCount,
        openings: scene.openingCount,
        rooms: scene.rooms.length,
        marks: scene.marks.length,
      }),
      // Стопка этажей (таск 202): числа выше — про тот этаж, на котором
      // человек стоит, и промолчать о том, что в кадре их несколько, нельзя.
      volumeStackLine(scene, floorPlan(getState())),
      ...volumeNotes(scene, { hints: hintsOn() }),
    ]
      .filter((part) => part !== "")
      .join(" ");
    // «Не размещены: …» и строка про запасной габарит — это «в объекте не
    // хватает числа, допиши его». У заказчика они молчат (умение `editHints`,
    // ревью ветки F1): дописывать ему нечем, а сводка про объект, не про руки.
    const notes = hintsOn();
    missing.textContent = notes ? volumeUnplacedLine(scene.unplaced) : "";
    missing.title = notes ? volumeUnplacedTitle(scene.unplaced) : "";
    missing.hidden = !notes || scene.unplaced.length === 0;
    const spare = notes ? scene.spare || [] : [];
    // Та же строка, что под развёрткой (`markSpare.js`, G230): в сводке место
    // под абзац есть, поэтому с хвостом — откуда числа и что сделать.
    spareLine.textContent = markSpareLine(spare, { why: true });
    spareLine.title = markSpareTitle(spare);
    spareLine.hidden = spare.length === 0;
    summaryPlate.update([titleNode, where, meta, missing, spareLine], {
      alert: notes && (scene.unplaced.length > 0 || spare.length > 0),
    });
  }

  /**
   * Подсказка плашкой (G218, G228): текст у неё свой, а свёрнутость, точка на
   * кнопке и память — общие с остальными плашками (`panels/plate.js`).
   */
  function syncHint() {
    const value = volumeHintText({
      empty: scene.empty,
      view,
      // Пальцем — если им трогают поле **или** у устройства мыши нет вовсе:
      // на телефоне рассказывать про захват курсора и клавиши нечем, и
      // случайное событие мыши этого не меняет (ревью ветки, F1).
      touching: touching || volumeTouchOnly(),
      locked,
      // Пальцем прицел стоит ради «Действия», а не идёт за курсором: строка
      // про курсор ему ни к чему (таск 09 сценариев).
      aim: !aimNode.hidden && !touching && !volumeTouchOnly(),
      doors: scene.doors,
      windows: scene.windows,
      cupboards: scene.cupboards,
      open: openDoors,
      aimedDoor,
      sheers: scene.sheers,
      openSheers: openCurtains,
      aimedSheer: aimedSheer(),
      stair: stairHere(),
      floors: floorOptions(),
      back: backFloor(),
      keys: channelKeys(),
      // Отметка таска 192: подсказка обязана говорить то, что делают руки
      // сейчас, а не то, что они делали до галки.
      ghost: ghosting(),
      // Дом идёт (таск 09 сценариев): E и щелчок управляют устройствами.
      home: homeOn(),
      // Линейка включена (таск 237): щелчок ставит концы отрезка.
      measuring: measuring(),
      // Слова о правке (умение `editHints`): «этаж задаётся карандашом в
      // строке списка схем» — не к заказчику (ревью ветки, F1).
      hints: hintsOn(),
    });
    // Подсказка в полном экране не уходит, а **складывается в свой знак**
    // (таск 166, G246). Она единственная из спрятанного говорит про руки:
    // какие клавиши, что делает палец, открыта ли дверь, — и как раз в полном
    // экране ей учатся. Текстом она заняла бы верхнюю треть сцены, знаком — те
    // же 26 точек, что соседние кнопки, и разворачивается одним нажатием.
    // Памяти человека это не трогает: вышли — плашка такая, какой была.
    hintPlate.fold(bare());
    hintPlate.update(value);
  }

  function sync() {
    syncSavedViews();
    syncRoomJump();
    personButton.className = "ui-btn" + (view === "person" ? " is-on" : "");
    aroundButton.className = "ui-btn" + (view === "around" ? " is-on" : "");
    stage.classList.toggle("volume__stage--person", view === "person");
    syncAimNode();
    // ——— площадка и стойка пальцем в обоих видах (таск 200, G304) ———
    //
    // До таска 200 и площадка ходьбы, и кнопки стойки жили **только от первого
    // лица**, и довод был честный: в обзоре площадка возила бы цель камеры, а
    // не человека. Теперь в обзоре летают — тем же ходом по взгляду, пробелом и
    // Control, — и площадка с кнопками значат там ровно то же, что клавиши:
    // вперёд по взгляду, поворот, выше, ниже.
    //
    // Это и есть ответ на вопрос тикета про планшет: кнопки никуда не
    // переезжают, они просто перестали исчезать в обзоре и меняют подписи
    // (`syncStanceWords`). Второй оснастки для полёта камеры не заведено.
    const noWalk = !touching || scene.empty;
    // Пальцем (правка после сборки сценариев): след джойстика хода слева и
    // кнопки под правым пальцем. Полоса часов уступает кнопкам и встаёт над
    // ними — их же мерой (`volume.css`).
    if (noWalk) touchCancel();
    else if (!stick || !stick.moved) stickGhost.hidden = false;
    clockNode.classList.toggle("volume__clock--touch", !noWalk);
    clockNode.hidden = scene.empty;
    stanceBox.hidden = noWalk;
    if (stanceBox.hidden) {
      crouchRelease(null);
      crouchLatch(false);
      riseRelease(null);
      actionRelease(null);
    }
    // Ушла оснастка — ушёл и зазор миникарты: карта возвращается в свой угол.
    placeStance();
    // Кнопка вида — не сенсорная оснастка, а вторая ячейка угла поля (таск 166,
    // G245): она есть и пальцем, и мышью, и в обоих видах. Уходит она только
    // там, где смотреть не на что: в пустом поле смена вида ничего не меняет,
    // а кнопка полного экрана без схемы уходит по той же причине.
    viewButton.hidden = scene.empty;
    const switcher = volumeViewSwitch(view);
    // Подпись у значка одна — действие: «Обзор» само по себе прочиталось бы как
    // «вы в обзоре», а кнопка в него ведёт. Слово ставится в подсказку и в
    // `aria-label`, а `uiButtonLabel` тут не годится: он пишет текст в кнопку и
    // стёр бы собой значок.
    viewButton.replaceChildren(switcher.next === "person" ? uiIcon("viewPerson") : uiIcon("viewAround"));
    viewButton.title = switcher.title;
    viewButton.setAttribute("aria-label", switcher.title);
    doorsButton.hidden = !touching || scene.empty || (scene.doors || []).length === 0;
    // «Снимок» — выгрузка, а выгрузок на странице просмотра нет вовсе («Вне
    // рамок» спецификации): умение `exportFiles` в белый список просмотра не
    // входит, и кнопка гаснет им, а не вторым условием (ревью ветки, F1).
    shotButton.hidden = scene.empty || !appAllows("exportFiles", getState());
    // Режим без своего содержимого (таск 153): чертежа нет — поле показывает
    // задник и плашку посреди экрана. Кнопка режима при этом не гаснет: режим
    // доступен всегда, и сказать, чего не хватает, обязано само поле.
    emptyNote.hidden = !scene.empty;
    emptyNote.textContent = scene.empty ? strings.volume.empty : "";
    // Слова на кнопках стойки зависят от вида (таск 200): в обзоре те же две
    // кнопки значат «выше» и «ниже».
    syncStanceWords();
    // Человека могли перенести на другой этаж или на другую схему, пока он
    // сидел под низким: встать ему, может быть, уже есть где (G234).
    stanceRecheck();
    syncSummary();
    syncWhere();
    syncStair();
    syncSelection();
    syncParamsHome();
    // «Выполнить команду» — пока дом идёт; карточка — по оснастке поля, которая
    // только что могла появиться или уйти (таск 09 сценариев, G21).
    commandRow.hidden = !commandShown(homeOn());
    placeCard();
  }

  // ——— жизнь поверхности ———

  function destroy() {
    if (closed) return;
    savedApplyToken += 1;
    if (savedManager) { savedManager.close(); savedManager = null; }
    savedControls.clear();
    // Поле уходит, дом нет (G01): разбор поверхности дом не гасит — гашение
    // решает сверка (`homeEnsure`, правило `volumeHomeStops`), и разбор бывает
    // там, где дому гаснуть нечего (объект закрыли — он уже остановлен).
    homeRelease(true);
    if (homeCard) homeCard.dispose();
    homeCard = null;
    if (stopHome) stopHome();
    stopHome = null;
    closed = true;
    if (gl) {
      gl.drop();
      gl = null;
    }
    fpsPlate.sync(false);
    if (settleTimer !== null) clearTimeout(settleTimer);
    // Подготовка пачки (таск 285) живёт ровно столько, сколько поверхность:
    // разобранной готовить нечего, и память уходит вместе со сценой.
    if (fallWarmTimer !== null) clearTimeout(fallWarmTimer);
    fallWarmTimer = null;
    fallWarm = null;
    if (setpointTimer !== null) clearTimeout(setpointTimer);
    setpointTimer = null;
    volumeSurface = null;
    hosts.stage.replaceChildren();
    hosts.side.replaceChildren();
    keyStop(null);
    if (frame) {
      cancelFrame(frame);
      frame = 0;
    }
    if (hourTick && typeof clearInterval === "function") clearInterval(hourTick);
    hourTick = 0;
    if (stageWatch) stageWatch.disconnect();
    stopParams();
    stopWeather();
    rain.dispose();
    paramsFields.dispose();
    paramsButton.dispose();
    if (locked && typeof document.exitPointerLock === "function") document.exitPointerLock();
    if (unsubscribe) unsubscribe();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, true);
    document.removeEventListener("pointerlockchange", onLockChange);
    for (const name of FULLSCREEN_EVENTS) document.removeEventListener(name, onFullscreenChange);
  }

  /**
   * Схему сменили **не лестницей**, а в списке схем (таск 153).
   *
   * Правило то же, что у перехода по лестнице: человек встаёт в том же месте
   * плана, а `volumeMoveTo` выталкивает его из стен. Память дороги при этом
   * ведётся так же, как при лестнице, — иначе возврат (G216) потерял бы этаж,
   * с которого ушли, и человек снова оказался бы в тупике, который этим
   * возвратом и чинят.
   */
  function followScheme(state) {
    const from = schemeId;
    leaveScheme();
    schemeId = state.schemeId;
    setScene(state);
    if (!scene.empty) {
      // Место дома, а не координаты чужого чертежа (таск 205): у схем свои нули.
      const want = sameSpotOn(state.project, from, schemeId, { x: person.x, y: person.y });
      const moved = volumeMoveTo(scene, want, volumeStanceHead(stance));
      person.x = moved.x;
      person.y = moved.y;
      aroundLookAt(person.x, person.y);
    }
    // Выделение осталось на прежней схеме, и карточка про него говорила бы о
    // том, чего в кадре нет.
    select(null);
    stairAsked = (stairHere() || {}).objectId || null;
    resize();
    sync();
    // Переход в комнату на другом этаже: схема уже открыта и сцена собрана —
    // только теперь есть куда встать.
    if (pendingRoom) {
      const roomId = pendingRoom;
      pendingRoom = null;
      jumpToRoomNow(roomId);
    }
  }

  // Чертёж могли поправить в другой вкладке того же объекта или отменой на
  // холсте — сцена пересобирается на каждое изменение объекта. Считать её
  // заново дешевле, чем следить за тем, что именно изменилось.
  const unsubscribe = subscribe
    ? subscribe((state, changed) => {
        if (closed) return;
        // Схему удалили под поверхностью или закрыли объект — поверхность
        // разбирается: следующий вход в режим соберёт её на той схеме, которая
        // открыта.
        if (!findScheme(state.project, state.schemeId)) {
          destroy();
          return;
        }
        // Схему сменили в списке схем — идём туда же. Переход по лестнице
        // досюда не доходит: он меняет `schemeId` сам и ставит его в состояние
        // заодно, так что к этому мигу обе схемы уже совпадают.
        // Список этажей в параметрах считается по объекту: по схемам и по той
        // из них, что открыта (таск 202). Сменились — ряды обязаны пересобраться,
        // иначе выбранным останется прежний этаж. Стоит это **до** перехода на
        // другую схему: тот возвращается сразу, а список устарел уже сейчас.
        if ("project" in changed || "schemeId" in changed) {
          paramsFields.refresh();
          paramsButton.refresh();
          syncSavedViews();
        }
        if ("screen" in changed) fpsPlate.sync(state.screen === "volume");
        if (state.schemeId !== schemeId) {
          followScheme(state);
          return;
        }
        // Режим включили — поле снова на экране: перемерить его, встать туда,
        // где человек был на прежнем поле (G276), и забрать клавиатуру себе.
        if ("screen" in changed && state.screen === "volume") {
          resize();
          placeArrive(state);
          // Часы одни на всё приложение (таск 02 сценариев): вход в режим их
          // не перецепляет — переведённые в «Схеме», они и здесь те же.
          volumeParamsArrive(Date.now());
          refreshHour();
          syncClock();
          sync();
          // Вернулись в режим — поле снова рисует кадры, и его простой снова
          // наш: память пачки готовится здесь (таск 285). За кадром её не
          // готовят — кадры в это время рисует чужое поле.
          fallWarmWant();
          // Вошли — дом запускается по отметке (история 2.2), свет и шторы,
          // которые жили без поля, сверяются.
          homeStale = true;
          homeEnsure();
          if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
        }
        // Режим сменили на другой. Место схеме и чертежу объём здесь больше не
        // правит (D61): последний его кадр уже сказал, где стоит человек, а
        // встают по этому месту они сами — читая чужую запись. Прежняя правка
        // отсюда срабатывала и на чужих переключениях («Схема → Чертёж»), где
        // объёма не было ни до, ни после.
        if ("screen" in changed && state.screen !== "volume") {
          // Поле погасло — таймеру часа идти незачем.
          syncClock();
          // Человек ушёл из «Объёма» — датчики его больше не видят, а дом,
          // который завёл режим, гаснет здесь же сверкой (таск 288): на «Схеме»
          // ему идти не для чего. Поднятый рукой и дом просмотра идут дальше.
          homeRelease(true);
          homePresenceGone();
          homeEnsure();
        }
        // Выделили метку в списке или на плане — рамка и карточка поднимаются
        // здесь: выделение одно на оба вида. То же и с показом связей.
        if ("selectedMarkIds" in changed || "linksShown" in changed) syncSelection();
        // Линейку включили или убрали (таск 237): меняются подсказка и кадр.
        if ("measuring" in changed) {
          measureWanted = state.measuring === true;
          // Инструмент убрали — кольцо магнита уходит вместе с ним: оставленное,
          // оно обещало бы притяжку там, где её уже нет (правило таска 271).
          if (!measureWanted) measureCornerSet(null);
          measureSeenDrop();
          syncHint();
          redraw();
        }
        // Окно браузера сузили или развернули — колонка пришла листом или
        // вернулась на место, и параметрам надо переехать (таск 231, G351).
        // Сцена от этого не меняется, поэтому отбор ниже нас не позовёт.
        if ("layout" in changed) syncParamsHome();
        // Раскладка решает, где живут сохранённые виды: в колонке или
        // плашкой над полем. Переезд обязан переставить и их.
        if ("layout" in changed) syncSavedViews();
        // Вещи погасили или вернули (таск 154, G223) — сцену надо собрать
        // заново: спрятанной вещи в ней нет ни гранью, ни препятствием.
        const objectsChanged = "objectsShown" in changed || "hiddenObjectIds" in changed;
        // «Подсвечивать метки» переключили (G15) — контур изображения живёт в
        // гранях сцены, и без пересборки он остался бы как был.
        const imagesChanged = "marksHighlight" in changed;
        if (!("project" in changed) && !("filter" in changed) && !objectsChanged && !imagesChanged) return;
        setScene(state);
        // Координаты объекта и направление верха чертежа — свойства объекта
        // (таск 188), и правят их, не выходя из режима. Час пересчитывается
        // здесь же: при остановленном времени таймера нет вовсе, и без этого
        // новые координаты доехали бы до неба только со следующим ходом часов.
        refreshHour();
        sync();
        // Объект сменили или поправили: дом перестроен (`simSync`), а другой
        // объект останавливает прежний — «Объём» запускает свой по отметке.
        if ("project" in changed) homeEnsure();
      })
    : null;

  stage.addEventListener("pointerdown", onPointerDown);
  stage.addEventListener("wheel", onWheel, { passive: false });
  jumpButton.addEventListener("pointerdown", risePress);
  jumpButton.addEventListener("pointerup", riseRelease);
  jumpButton.addEventListener("pointercancel", riseRelease);
  jumpButton.addEventListener("lostpointercapture", riseRelease);
  crouchButton.addEventListener("pointerdown", crouchPress);
  crouchButton.addEventListener("pointerup", crouchRelease);
  crouchButton.addEventListener("pointercancel", crouchRelease);
  // Захват потеряли (палец уехал за край, браузер отдал указатель другому) —
  // это то же отпускание: иначе человек остался бы сидеть без кнопки.
  crouchButton.addEventListener("lostpointercapture", crouchRelease);
  actionButton.addEventListener("pointerdown", actionPress);
  actionButton.addEventListener("pointerup", actionRelease);
  actionButton.addEventListener("pointercancel", actionRelease);
  actionButton.addEventListener("lostpointercapture", actionRelease);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);
  window.addEventListener("resize", onResize);
  window.addEventListener("blur", onBlur);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, true);
  document.addEventListener("pointerlockchange", onLockChange);
  for (const name of FULLSCREEN_EVENTS) document.addEventListener(name, onFullscreenChange);

  // Первый вход в режим: человек встаёт туда, где была середина поля, с
  // которого пришли (G276). Обзор при этом по-прежнему открывается **всей
  // схемой** — это решение таска 146 («показать заказчику» начинается с общего
  // вида), и оно с переносом не спорит: место достаётся человеку, а не рамке
  // первого кадра. Переключил вид на первое лицо — стоит там, где показывал.
  //
  // **Кроме случая, когда взгляд помнят** (таск 227): человек вернулся туда,
  // откуда ушёл, и показывать ему вместо этого общий вид — значит забыть то,
  // что он просил запомнить. Кнопки «Обзор» и «Вся схема» при этом как были:
  // они возвращают взгляд к умолчанию по нажатию, и память им не перечит.
  //
  // **И кроме страницы просмотра** (G29): там режим открывается первым лицом,
  // и общий вид первым кадром отнял бы это умолчание. Решает один
  // `volumeFitsOnArrive`.
  //
  // **Встать надо до первого кадра.** Кадр говорит общей записи, где камера
  // (`placeHere`), и, нарисованный раньше, он успевал перебить поднятый из
  // памяти взгляд своим — тем, с которого поверхность начинается. Живой прогон
  // таска 227 поймал это на первом лице: вид возвращался обзором, потому что
  // читалась уже затёртая запись.
  const looked = placeArrive(getState());
  volumeParamsArrive(Date.now());
  refreshHour();
  syncClock();
  syncStanceWords();
  sync();
  resize();
  fpsPlate.sync(screenMode() === "volume");
  if (volumeFitsOnArrive({ empty: scene.empty, looked, view })) fit();
  if (typeof stage.focus === "function") stage.focus({ preventScroll: true });
  // Первая сборка сцены идёт не через `setScene`, поэтому заказ подготовки
  // стоит здесь (таск 285): вошедший в режим стоит, и это первый — а на объекте
  // без правок и единственный — простой, в который память пачки успевает
  // собраться до того, как человек дойдёт до кромки дыры.
  fallWarmWant();

  // ——— дом (таск 09 сценариев) ———
  //
  // Зеркало дома слушается всю жизнь поверхности: запуск и остановка — сверка
  // «вошли / вышли», изменения — свет и шторы. Запускается дом, когда окно
  // параметров ответило (снятая отметка не запускает его даже на миг) и стало
  // известно, помнит ли себя этот дом: прежняя память открытых штор нужна
  // только дому, которого здесь ещё не было. Спрашивается это **до** запуска —
  // запущенный дом сам запишет себя в память.
  let homeRunning = simRunning();
  stopHome = simWatch((payload) => {
    if (closed) return;
    if (payload.running !== homeRunning) {
      homeRunning = payload.running;
      homeSync();
      return;
    }
    if (payload.changes.length > 0 || homeStale) homeRefresh();
    // Климат дома пришёл новым шагом — строка у часов (правка после сборки
    // сценариев). Кадр для этого не нужен: строка — не часть сцены.
    if (payload.climate) syncAir();
  });
  const projectKey = simProjectKey(getState().project);
  Promise.all([
    volumeParamsReady(),
    Promise.resolve()
      .then(() => getSetting(SIM_STATE_SETTING))
      .then((all) => {
        homeKnown = Boolean(all && typeof all === "object" && projectKey && all[projectKey]);
      })
      .catch(() => {}),
  ]).then(() => {
    if (closed) return;
    homeReady = true;
    homeParams = { simulation: volumeParamsRead().simulation, hideCard: volumeParamsRead().hideCard };
    homeEnsure();
    syncCard();
  });
  return { destroy };
}

/**
 * Нужно ли запускать дом (долг G01): отметка «Умный дом» стоит, дом ещё не
 * идёт, и либо на экране «Объём» («Разметка»), либо это страница просмотра, где
 * дом идёт с открытия объекта в любом режиме. Гашение — своё правило, зеркало
 * этого: `volumeHomeStops`.
 */
export function volumeHomeStarts({ simulation, screen, kind, running }) {
  if (simulation !== true || running === true) return false;
  return kind === "view" || screen === "volume";
}

/**
 * Нужно ли гасить дом (таск 288, G421) — зеркало `volumeHomeStarts`, и
 * спрашивают его те же двое: поверхность «Объёма» и панель режима. Правило
 * одно: **что завёл режим, то режим и гасит**.
 *
 * Дом, поднятый режимом, идёт ради «Объёма»: вышли на «Схему» или сняли отметку
 * «Умный дом» — довода идти у него больше нет, и он гаснет. Это ровно та же
 * мерка, по которой он поднимался (`volumeHomeStarts` без `running`), поэтому
 * оба правила не бывают верны разом и не спорят.
 *
 * Два случая, где не гасим, и оба названы здесь, а не ветками у спрашивающих:
 *
 *   * `raisedBy !== "mode"` — дом подняла **рука** (кнопка полосы) или подняли
 *     неизвестно когда: человек запускал его не для режима, и гасить за него
 *     нельзя. Молчание (`null`) — тоже не повод гасить;
 *   * `kind === "view"` — страница просмотра, где дом идёт в любом режиме
 *     нарочно (§13 карты) и кнопки гашения нет вовсе. Там это правило всегда
 *     отвечает «нет»: заказчику гасить дом нечем и незачем.
 */
export function volumeHomeStops({ simulation, screen, kind, running, raisedBy }) {
  if (running !== true || raisedBy !== "mode") return false;
  if (kind === "view") return false;
  return !(simulation === true && screen === "volume");
}

/** Доступен ли объёмный режим в этой раскладке. */
export function volumeAllowed(state) {
  return appAllows("viewVolume", state);
}

/**
 * Есть ли в схеме чертёж: без стен и объектов объёму показывать нечего.
 *
 * Ответ один на всю сборку и живёт в сцене (`volumeDrawn`): кнопка над планом,
 * список этажей лестницы и выбор схемы в окне обязаны считать «чертёж есть»
 * одинаково, иначе кнопка гаснет там, где список предлагает перейти.
 */
export function volumeHasDrawing(project, schemeId) {
  return volumeDrawn(project, schemeId);
}

// ——— режим «Объём» основного экрана (таск 153) ————————————————————————
//
// Кнопки «3D» над планом больше нет: её дело делает переключатель режимов, и
// второго пути к объёму в сборке не осталось. Исчезло с ней и гашение «без
// чертежа»: режим доступен всегда — он показывает задник и плашку с причиной, —
// а гасла кнопка потому, что открывала окно.
//
// Поверхность одна на страницу и собирается **по первому входу в режим**: сцена
// на объекте заказчика считается восемь миллисекунд, и платить их тем, кто в
// объём не заходил, незачем. Собранная, она живёт дальше и в чужих режимах —
// гаснет, но помнит, где стоит человек, какие двери открыты и какой этаж.
let volumeSurface = null;
// Какой режим показан сейчас и какой был до него (G276): по второму объём
// решает, у кого спросить место — у схемы или у чертежа.
let volumeScreenNow = null;
let volumeScreenBefore = null;

/** Режим, из которого пришли в объём. `null` — страницу открыли в нём. */
export function volumeCameFrom() {
  return volumeScreenBefore;
}

function mountVolumeScreen(host, api) {
  const { getState, subscribe } = api;
  // Две точки монтирования на одну поверхность: поле в основном экране и
  // верхний блок левой колонки. Правой колонке режим ничего не даёт — там стоит
  // **тот же список меток, что и на схеме**, и выделение у них общее.
  const hosts = { stage: host, side: document.getElementById(PANEL_IDS.volumeTools) };

  const placeholder = () => {
    if (volumeSurface || !hosts.side) return;
    hosts.side.replaceChildren(uiEl("p", { class: "panel__empty", text: strings.screens.needScheme }));
  };

  const build = () => {
    const state = getState();
    if (!volumeSurface && state.screen === "volume" && state.schemeId && hosts.side) {
      volumeSurface = createVolume({ api, hosts });
    }
    placeholder();
  };

  /**
   * Свести дом с режимом, пока поверхности ещё нет (R06, R14i; ревью ветки F1,
   * таск 288).
   *
   * Правил два на сборку — `volumeHomeStarts` и `volumeHomeStops`, — и зовёт их
   * сама поверхность, а собирается она **по первому входу в «Объём»**. На
   * странице просмотра этого мало: режим помнится в браузере (G07), и человек,
   * закрывший страницу на «Схеме», возвращался в неё с остановленным домом и
   * кнопкой «Запустить дом» — которую заказчик нажимать не должен вовсе.
   *
   * Поэтому сверка живёт и здесь: панель смонтирована всегда. Поверхность есть
   * — молчим: она спросит те же правила сама, и «Разметка» ничего не замечает
   * (там дом идёт только в «Объёме», а входя в него, она как раз и собирает
   * поверхность). Гашение этой двери достаётся случаю, когда поверхности нет, а
   * дом режим поднял, — «Объём» у схемы без чертежа: вышли на «Схему» — гаснет.
   */
  const homeEnsure = () => {
    if (volumeSurface || !getState().project) return;
    Promise.resolve(volumeParamsReady())
      .then(() => {
        if (volumeSurface || !getState().project) return;
        const at = {
          simulation: volumeParamsRead().simulation === true,
          screen: screenMode(),
          kind: appKind(),
          running: simRunning(),
          raisedBy: simStartedBy(),
        };
        if (volumeHomeStarts(at)) simStart("mode");
        else if (volumeHomeStops(at)) simStop();
      })
      .catch(() => {});
  };

  subscribe((state, changed) => {
    // Откуда пришли (G276). Считается **здесь**, а не в самой поверхности:
    // поверхности может ещё не быть вовсе — в первый раз её собирает этот же
    // обработчик, и первый вход в объём обязан знать прежний режим так же
    // точно, как все следующие.
    if ("screen" in changed && state.screen !== volumeScreenNow) {
      volumeScreenBefore = volumeScreenNow;
      volumeScreenNow = state.screen;
    }
    if ("screen" in changed || "schemeId" in changed || "project" in changed) {
      build();
      homeEnsure();
    }
  });
  volumeScreenNow = getState().screen;
  build();
  homeEnsure();
}

registerPanel(PANEL_IDS.screenVolume, mountVolumeScreen);
