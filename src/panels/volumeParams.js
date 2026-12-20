// Окно параметров объёма: фон, время суток и миникарта (таск 181, G273, G282).
//
// Слова заказчика: «Аналогично 20, но в режиме Объём — там должны быть
// параметры: Показывать миникарту, Тип фона — Простой…, Природа…, Город…». И
// следом про время: «сразу заложи по фону что бы можно было указывать время
// суток… можно указать своё или вернуть текущее».
//
// ——— где живёт выбор ———————————————————————————————————————————————————
//
// **В настройках браузера, а не в объекте.** Фон, время и ускорение — это вид,
// а не свойство квартиры: уехав в `project.json`, они пришли бы к напарнику
// вместе с проектом и переставили бы ему картинку за окном и час на небе, а
// правило G68 потребовало бы миграции ради того, что человек меняет кнопкой.
// Той же природы и отметка миникарты, и соседи её по складу — «скрыть вещи»,
// шрифт схемы, свёрнутость плашек.
//
// Координаты объекта (таск 188) — наоборот, **свойство объекта**: место дома не
// меняется от того, кто на него смотрит. Их объём читает у объекта
// (`volumeSiteOf`) и сам не пишет ничего.
//
// Время при этом в настройки **не** ложится: заказчик сказал «при открытии
// стоит реальное время», и запомненный час спорил бы с этим прямо. Ложится
// только ускорение — им человек выбирает, как быстро смотреть сутки, а не
// который час.
//
// ——— колонка там, где она есть; окно там, где её нет ————————————————————
//
// Таск 181 ставил кнопку на поле **во всех раскладках**: «Интерфейс проекта»
// (таск 175) живёт разделом левой колонки, а у объёма колонок нет вовсе в
// полном экране (G246) — и дверь, которая работает там, может быть только на
// поле. Заказчик переставил это дважды: параметры живут в левой колонке (G349),
// а окно остаётся «в мобильном интерфейсе и в полноэкранном» (G351).
//
// Правило вышло то же, что у «Интерфейса проекта», и теперь оно общее на оба
// раздела: **ряды в колонке, а где колонки нет — то же окно**. Двух путей к
// одному значению на одной раскладке не бывает, а ряды собираются один раз
// (`createVolumeParamsFields`) — разбор у `volumeParamsHome` ниже.
import { strings, text } from "../strings.js";
import { getSetting, setSetting } from "../store.js";
import { fpsMeterShown } from "../fpsMeter.js";
import { VOLUME_BACKDROP_DEFAULT, VOLUME_BACKDROP_KINDS, VOLUME_SLAB_MM, volumeBackdropKindOf } from "../volume.js";
import { VOLUME_GL_SHADOW_DEFAULT, VOLUME_GL_SHADOW_LEVELS } from "../volumeGl.js";

/** Чувствительность взгляда пальцем — множители свайпа (`panels/volume.js`, `volumeTouchLook`). */
export const VOLUME_LOOK_SENSITIVITIES = Object.freeze([0.5, 0.75, 1, 1.5, 2]);
import {
  VOLUME_CLOCK_SPEEDS,
  VOLUME_CLOCK_SPEED_REAL,
  volumeClockDayMinutes,
  volumeClockParse,
  volumeClockSpeedOf,
  volumeClockText,
  volumeDateParse,
  volumeDateText,
  volumeDayNumberOf,
} from "../clockMath.js";
import {
  APP_CLOCK_SPEED_SETTING,
  appClockDay,
  appClockFix,
  appClockNow,
  appClockRead,
  appClockRealNow,
  appClockSpeed,
  appClockWatch,
} from "../appClock.js";
import { uiButton, uiCheckRow, uiEl, uiIconButton, uiModal, uiTimeApply } from "./ui.js";
import { WEATHER_AUTO, WEATHER_SEASONS, WEATHER_SKIES } from "../weather.js";
import { appWeatherRead, appWeatherSet, appWeatherWatch } from "../appWeather.js";
import { simClimate, simClimateSet, simWatch } from "../simulation.js";

export const VOLUME_BACKDROP_SETTING = "volumeBackdrop";
export const VOLUME_MINIMAP_SETTING = "volumeMinimap";
// Ускорение помнится прежним ключом, но хозяин у него теперь — часы приложения
// (`appClock.js`, таск 02 сценариев): «Объём» только показывает их и правит.
export const VOLUME_SPEED_SETTING = APP_CLOCK_SPEED_SETTING;
// ——— две отметки таска 192 (G292) ———————————————————————————————————————
//
// Слова заказчика: «Сделай в параметрах отображения для Объёма опции:
// 1. Плавные светила… 2. Проходить сквозь стены 3. Летать».
//
// Обе — **вид и поведение рук**, то есть той же природы, что фон и миникарта:
// в `project.json` им нельзя (G68), и живут они в настройках браузера рядом с
// соседями. Умолчание у каждой — **снято**: сегодняшнее поведение не меняется
// ни на миллиметр у того, кто галок не ставил.
//
// Третьей была «Летать», и убрал её **заказчик** (таск 200, G304): «уберём
// опцию Летать, но механику полёта перенесём в обзор». Отметки нет ни в окне,
// ни в этом списке. Записанное когда-то `volumeFly: true` осталось лежать в
// хранилище и не значит ничего: настройки читаются по именам, которые окно
// спрашивает, и незнакомое имя никого не ждёт. Чистить его нечем и незачем —
// в объект оно не попадало никогда (G68), миграции тут браться не от чего.
// ——— что показывать: все этажи или один (таск 202, G307) ————————————————
//
// Слова заказчика: «в опциях просмотра пусть будет пункт что показывать. Все
// этажи (если указаны этажи у схем) или какой-то именно этаж».
//
// В настройках браузера живёт **только отметка «все этажи»**, и это не
// небрежность: «какой-то именно этаж» — это открытая схема, а она и так своя у
// объекта и у приложения. Запиши сюда ещё и номер — и у вопроса «какая схема
// открыта» стало бы два ответа, спорящих при открытии объекта. В `project.json`
// не попадает ни то, ни другое (G68).
//
// Умолчание — **снято**: у того, кто галку не ставил, объём показывает ровно
// то, что показывал, — открытую схему.
export const VOLUME_FLOORS_SETTING = "volumeFloorsAll";
// ——— «Снять крышу» (таск 212, требование G319) ——————————————————————————
//
// С таска 211 дом сверху глухой: потолок стал двусторонним, и это то, что
// просил заказчик («перекрытия не должны быть прозрачными»). Вместе с
// просвечивающей крышей исчез **кукольный дом** — способ посмотреть планировку
// сверху, не выходя из объёма. Отметка возвращает его по требованию.
//
// **Умолчание — взведённое** (таск 231, G350): «по умолчанию отключи показ
// потолка» — открыл объём, видишь планировку сверху. Таск 212 ставил обратное
// («крыша на месте, и у того, кто галок не ставил, ничего не меняется»), и
// отменил это заказчик своим словом.
//
// Отметка этим переходит из **отрицательных** в **положительные**: читается она
// теперь правилом миникарты (`saved !== false` — умолчание в силе), а не
// правилом трёх отметок таска 192 (`saved !== true` — умолчание снято). Так и
// отличается «не трогал» от «вернул крышу на место»: в хранилище лежит либо
// ничего (ключа нет вовсе — умолчание, крыша снята), либо `false` — человек
// снял галку руками, и его выбор старше нового умолчания.
//
// Живёт она в настройках браузера рядом с миникартой и фоном: это вид, а не
// свойство дома (G68), и миграции тут браться не от чего.
export const VOLUME_ROOF_SETTING = "volumeRoofOff";
export const VOLUME_SMOOTH_SETTING = "volumeSmoothSky";
export const VOLUME_GHOST_SETTING = "volumeThroughWalls";
// ——— «Имитация умного дома» (таск 09 сценариев, G04, история 2.2) ————————————
//
// Слова заказчика: «в Объёме по умолчанию включён, но в параметрах Объёма можно
// отключить». Отметка **положительная**, умолчание взведённое — читается тем же
// правилом, что миникарта и крыша: `saved !== false` значит «не трогали». С ней
// вход в «Объём» запускает дом; без неё «Объём» ведёт себя как до имитации.
// Живёт в настройках браузера: это выбор показа, а не свойство дома (G68).
export const VOLUME_SIMULATION_SETTING = "volumeSimulation";
// ——— карточка метки (таск 09 сценариев, G22, история 8.7) ————————————————
//
// В интерфейсе — «Показывать карточку метки», checked означает «показывать».
// Внутренний hideCard и ключ volumeHideCard сохраняют прежний отрицательный
// смысл: true скрывает карточку, false или отсутствие настройки показывает.
// Инверсия только у строки интерфейса — прежний выбор браузера не меняется.
// Действует только в «Объёме»: у «Схемы» и «Чертежа» карточка своя.
export const VOLUME_HIDE_CARD_SETTING = "volumeHideCard";
// Счётчик кадра — диагностическая накладка, по умолчанию выключена. Это вид
// «Объёма», поэтому выбор живёт в браузере и не попадает в объект (G68).
export const VOLUME_FPS_SETTING = "volumeFps";
// Экспериментальная интерполяция света матовых граней, только в браузере.
export const VOLUME_FAST_LIGHT_SETTING = "volumeFastLight";
// ——— «Физический свет» (правка после сборки сценариев) ——————————————————————
//
// Слова заказчика: «опциональный, включенный по умолчанию физический свет, что
// бы светил и в проёмах и чуть передавал в соседнюю комнату», и следом: «что бы
// не заполнял всю комнату сразу, а светил в своей области». Отметка
// **положительная**, умолчание взведённое — то же правило, что у имитации:
// `saved !== false` значит «не трогали». Снята — свет комнатой, как до правки.
export const VOLUME_PHYSICAL_SETTING = "volumePhysicalLight";
// Отрисовка видеокартой (правка 2026-11-20, ADR 042). Слова заказчика:
// «включаемым и включённым по умолчанию… ну и с возможностью откатиться на
// старую отрисовку». Отметка положительная, умолчание взведённое: снята —
// кадр рисует прежний рисовальщик по Canvas 2D.
export const VOLUME_GL_SETTING = "volumeGl";
// ——— «Тени» (правка 2026-12-05) ————————————————————————————————————————————
//
// Слова заказчика: «Давай сделаем что осталось разницей» — тени у всех ламп,
// как в запасном рисовальщике, и выбор «подробнее/дешевле» для слабого
// железа. Ступень выбирает, сколько источников получает собственную карту
// теней (`VOLUME_GL_SHADOW_LEVELS`), и живёт в настройках браузера: это цена
// кадра, а не свойство дома (G68).
export const VOLUME_SHADOWS_SETTING = "volumeShadows";
// ——— «Плотность холста» (правка 2026-12-05) ————————————————————————————————
//
// Слова заказчика из разбора: на слабом экране плотность не настроить. Это
// вид, а не свойство дома (G68), поэтому живёт в настройках браузера. «Авто» —
// прежнее правило `volumeRatio`: до двух точек экрана на точку кадра; числа —
// потолок плотности, чтобы на слабой машине кадр оставался дешёвым.
export const VOLUME_DPR_SETTING = "volumeDpr";
export const VOLUME_DPR_VALUES = Object.freeze(["auto", "1", "1.5", "2"]);

// Взгляд пальцем (правка после сборки сценариев, «как стандарт в отрасли»):
// чувствительность свайпа и «Инвертировать вертикаль». Прежняя отметка
// «Вертикали джойстиков наоборот» ушла вместе с джойстиком взгляда: ось взгляда
// теперь одна — свайп, — и переставлять нечего. Её запись в настройках браузера
// остаётся и ни на что не влияет.
export const VOLUME_LOOK_SPEED_SETTING = "volumeTouchLookSpeed";
export const VOLUME_LOOK_INVERT_SETTING = "volumeTouchLookInvert";

// «Прозрачные объекты» (правка после сборки сценариев): «это как сейчас, если
// выключить, то становятся не прозрачными. По умолчанию вкл.» Отметка
// **положительная**: снятой её делает только записанное `false`.
export const VOLUME_OBJECTS_CLEAR_SETTING = "volumeObjectsClear";

// «Стрелки связей» (правка после сборки сценариев): «Сделай опцией показ
// стрелок связей в объёме». Отметка **положительная** и взведённая — стрелки
// видны, как были; снятой её делает только записанное `false`. Действует только
// в «Объёме»: на плане связи ведёт переключатель в шапке.
export const VOLUME_LINK_ARROWS_SETTING = "volumeLinkArrows";

// ——— группы параметров (правка после сборки сценариев) ——————————————————
//
// Слова заказчика: «в левом столбце Объём, да и аналогичное окно в мобильном
// интерфейсе надо как-то сгруппировать, плюс разворачивать отдельно их и т.д.
// организуй, а то свалка уже». Ряды разложены по группам, у каждой заголовок
// сворачивает её отдельно, а свёрнутая говорит в заголовке главное о себе
// («21:34 · ×60», «Природа · пасмурно, +6 °C») — чтобы не разворачивать ради
// того, чтобы узнать.
//
// Что раскрыто — вид, а не объект (G68): настройка браузера, одна на колонку и
// на окно. В ней лежат только группы, которые человек трогал; остальные берут
// умолчание — раскрыты этажи и время, их трогают на каждом показе.
export const VOLUME_GROUPS_SETTING = "volumeParamsGroups";
/** Группы параметров по порядку — сверху то, что трогают чаще. */
export const VOLUME_PARAM_GROUPS = Object.freeze(["floors", "time", "scene", "frame", "home", "climate", "walking"]);
const VOLUME_GROUPS_OPEN = Object.freeze({ floors: true, time: true });
const groupsChosen = {};
const groupWatchers = new Set();

/** Раскрыта ли группа: выбор человека, а без него — умолчание. */
export function volumeParamsGroupOpen(id) {
  return Object.prototype.hasOwnProperty.call(groupsChosen, id) ? groupsChosen[id] : VOLUME_GROUPS_OPEN[id] === true;
}

/** Раскрыть или свернуть группу: запоминается и доходит до всех рядов разом. */
export function volumeParamsGroupSet(id, open) {
  if (!VOLUME_PARAM_GROUPS.includes(id)) return;
  const next = Boolean(open);
  if (volumeParamsGroupOpen(id) === next) return;
  groupsChosen[id] = next;
  setSetting(VOLUME_GROUPS_SETTING, { ...groupsChosen });
  for (const watcher of groupWatchers) watcher();
}

/** Записанное в хранилище — только знакомые группы и только «да/нет». */
export function volumeParamsGroupsOf(saved) {
  const own = {};
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return own;
  for (const id of VOLUME_PARAM_GROUPS) if (typeof saved[id] === "boolean") own[id] = saved[id];
  return own;
}

/**
 * Выбор человека. Живёт в области модуля, а не в поверхности объёма: поверхность
 * пересобирается (сменили схему, закрыли объект), а выбор — нет.
 *
 * **Часов и ускорения здесь больше нет** (таск 02 сценариев): они одни на всё
 * приложение и живут в `appClock.js`. Снимок `volumeParamsRead` берёт их
 * оттуда, а двери ниже (`volumeParamsSpeed`, `…Fix`, `…Day`, `…Now`) — тонкие
 * переходы к дверям часов: второй правды о том, который час, у «Объёма» нет.
 */
const params = {
  kind: VOLUME_BACKDROP_DEFAULT,
  minimap: true,
  floorsAll: false,
  // Крыша снята (G350): объём открывается видом на планировку сверху.
  roofOff: true,
  smooth: false,
  ghost: false,
  // Имитация умного дома (G04): умолчание — включена.
  simulation: true,
  // Карточка выделенной метки в «Объёме» (G22): умолчание — видна.
  hideCard: false,
  // Адрес раскрывает счётчик только при открытии страницы. Дальше кнопка и
  // галочка меняют один выбор, даже когда в адресе по-прежнему есть ?fps.
  fps: fpsMeterShown(false, globalThis.location?.search, globalThis.location?.hash),
  fastLight: false,
  // Физический свет ламп (правка после сборки сценариев): умолчание — включён.
  physical: true,
  // Отрисовка видеокартой (ADR 042): умолчание — включена.
  gl: true,
  // Подробность теней видеокарты: ступень по умолчанию — «подробно».
  shadows: VOLUME_GL_SHADOW_DEFAULT,
  // Плотность холста: «авто» — по экрану, но не выше двух.
  dpr: "auto",
  // Взгляд пальцем: множитель чувствительности (`VOLUME_LOOK_SENSITIVITIES`)
  // и инверсия вертикали — умолчания «средняя» и «нет».
  lookSpeed: 1,
  lookInvert: false,
  // Вещи чертежа просвечивают (правка после сборки сценариев): умолчание — да.
  objectsClear: true,
  // Стрелки связей на кадре (правка после сборки сценариев): умолчание — да.
  linkArrows: true,
};

// Настройки читаются асинхронно, как у плашек и слоёв: поле стартует с
// умолчаний и перерисовывается, когда хранилище ответит. Кто ждёт ответа —
// говорит об этом через `volumeParamsWatch`.
const watchers = new Set();
let loaded = false;
let fpsTouched = false;
// Ответ хранилища на все отметки разом (`volumeParamsReady`): «Объём» ждёт его,
// прежде чем запускать дом, — иначе снятая отметка запускала бы дом на миг до
// того, как хранилище ответит.
let ready = null;

function tell() {
  for (const watcher of watchers) watcher();
}

export function volumeParamsWatch(watcher) {
  watchers.add(watcher);
  volumeParamsLoad();
  return () => watchers.delete(watcher);
}

export function volumeParamsLoad() {
  if (loaded) return;
  loaded = true;
  const waits = [];
  const backdrop = Promise.resolve(getSetting(VOLUME_BACKDROP_SETTING))
    .then((saved) => {
      if (!VOLUME_BACKDROP_KINDS.includes(saved) || saved === params.kind) return;
      params.kind = saved;
      tell();
    })
    .catch(() => {});
  waits.push(backdrop);
  // Отметки **положительные** и умолчание у них взведённое: карта и снятая
  // крыша появляются сами, а снятая галка — это просьба их убрать. Правило одно
  // на обе: `saved !== false` значит «не трогали, умолчание в силе».
  for (const [key, name] of [
    [VOLUME_MINIMAP_SETTING, "minimap"],
    [VOLUME_ROOF_SETTING, "roofOff"],
    [VOLUME_SIMULATION_SETTING, "simulation"],
    [VOLUME_PHYSICAL_SETTING, "physical"],
    [VOLUME_GL_SETTING, "gl"],
    [VOLUME_OBJECTS_CLEAR_SETTING, "objectsClear"],
    [VOLUME_LINK_ARROWS_SETTING, "linkArrows"],
  ]) {
    waits.push(
      Promise.resolve(getSetting(key))
        .then((saved) => {
          if (saved !== false) return;
          params[name] = false;
          tell();
        })
        .catch(() => {}),
    );
  }
  // Раскрытые группы: тронутое до ответа хранилища старше записанного.
  waits.push(
    Promise.resolve(getSetting(VOLUME_GROUPS_SETTING))
      .then((saved) => {
        const own = volumeParamsGroupsOf(saved);
        let changed = false;
        for (const [id, open] of Object.entries(own)) {
          if (Object.prototype.hasOwnProperty.call(groupsChosen, id)) continue;
          groupsChosen[id] = open;
          changed = true;
        }
        if (changed) for (const watcher of groupWatchers) watcher();
      })
      .catch(() => {}),
  );
  waits.push(
    Promise.resolve(getSetting(VOLUME_LOOK_SPEED_SETTING))
      .then((saved) => {
        const value = Number(saved);
        if (!VOLUME_LOOK_SENSITIVITIES.includes(value) || value === params.lookSpeed) return;
        params.lookSpeed = value;
        tell();
      })
      .catch(() => {}),
  );
  // Ступень теней: незнакомое имя — умолчание, как у фона.
  waits.push(
    Promise.resolve(getSetting(VOLUME_SHADOWS_SETTING))
      .then((saved) => {
        if (!saved || !VOLUME_GL_SHADOW_LEVELS[saved] || saved === params.shadows) return;
        params.shadows = saved;
        tell();
      })
      .catch(() => {}),
  );
  // Плотность холста: незнакомое значение — «авто».
  waits.push(
    Promise.resolve(getSetting(VOLUME_DPR_SETTING))
      .then((saved) => {
        if (!VOLUME_DPR_VALUES.includes(saved) || saved === params.dpr) return;
        params.dpr = saved;
        tell();
      })
      .catch(() => {}),
  );
  // Ускорение поднимают часы приложения, а «Объём» слышит каждый их перевод —
  // и свой, и сделанный шагом в «Схеме»: поле перерисовывает час тем же путём,
  // каким принимает правку в окне параметров.
  appClockWatch(() => tell());
  // Отметки таска 192 — **отрицательные**: умолчание снято, и только
  // записанное `true` их включает. Поэтому читаются они одним правилом, а не
  // двумя: `saved !== true` — это «галки не ставили».
  for (const [key, name] of [
    [VOLUME_FLOORS_SETTING, "floorsAll"],
    [VOLUME_SMOOTH_SETTING, "smooth"],
    [VOLUME_GHOST_SETTING, "ghost"],
    [VOLUME_HIDE_CARD_SETTING, "hideCard"],
    [VOLUME_FPS_SETTING, "fps"],
    [VOLUME_FAST_LIGHT_SETTING, "fastLight"],
    [VOLUME_LOOK_INVERT_SETTING, "lookInvert"],
  ]) {
    waits.push(
      Promise.resolve(getSetting(key))
        .then((saved) => {
          if (saved !== true || (name === "fps" && fpsTouched)) return;
          params[name] = true;
          tell();
        })
        .catch(() => {}),
    );
  }
  ready = Promise.all(waits).then(() => undefined);
}

/**
 * Хранилище ответило на все отметки (таск 09 сценариев). Обещание не падает:
 * недоступное хранилище — это умолчания, а не ошибка.
 */
export function volumeParamsReady() {
  volumeParamsLoad();
  return ready || Promise.resolve();
}

/** Что выбрано сейчас. Снимок: менять только через двери ниже. */
export function volumeParamsRead() {
  return {
    kind: params.kind,
    minimap: params.minimap,
    floorsAll: params.floorsAll,
    roofOff: params.roofOff,
    speed: appClockRead().speed,
    clock: appClockRead().clock,
    smooth: params.smooth,
    ghost: params.ghost,
    simulation: params.simulation,
    hideCard: params.hideCard,
    fps: params.fps,
    fastLight: params.fastLight,
    physical: params.physical,
    gl: params.gl,
    shadows: params.shadows,
    dpr: params.dpr,
    lookSpeed: params.lookSpeed,
    lookInvert: params.lookInvert,
    objectsClear: params.objectsClear,
    linkArrows: params.linkArrows,
  };
}

/** Часы объёма — часы приложения; при первом спросе заводятся на настоящем времени. */
export function volumeParamsClock(nowMs) {
  return appClockNow(nowMs);
}

/**
 * Вошли в режим: часы **не перецепляются** (таск 02 сценариев, история 3.1).
 *
 * До этого таска вход в «Объём» ставил идущие часы на настоящее время — по
 * слову заказчика «при открытии стоит реальное время» (G282). Часы стали одни на
 * всё приложение, и тот же перецеп съедал бы шаги и перемотку имитации: перевёл
 * часы на вечер в «Схеме», вошёл в «Объём» — а там снова день. «Реальное время
 * при открытии» осталось правдой само: часы заводятся на настоящем времени при
 * первом спросе за сеанс, а «Сейчас» — по кнопке.
 *
 * Дверь остаётся одним делом: часы есть — до первого кадра поля.
 */
export function volumeParamsArrive(nowMs) {
  appClockNow(nowMs);
}

export function volumeParamsKind(kind) {
  const next = volumeBackdropKindOf(kind);
  if (next === params.kind) return;
  params.kind = next;
  setSetting(VOLUME_BACKDROP_SETTING, next);
  tell();
}

/** Ступень подробности теней: «подробно», «обычно» или «быстро». */
export function volumeParamsShadows(name) {
  if (!VOLUME_GL_SHADOW_LEVELS[name] || name === params.shadows) return;
  params.shadows = name;
  setSetting(VOLUME_SHADOWS_SETTING, name);
  tell();
}

/** Плотность холста: «авто», «1», «1.5» или «2». */
export function volumeParamsDpr(value) {
  const next = String(value);
  if (!VOLUME_DPR_VALUES.includes(next) || next === params.dpr) return;
  params.dpr = next;
  setSetting(VOLUME_DPR_SETTING, next);
  tell();
}

export function volumeParamsMinimap(shown) {
  const next = Boolean(shown);
  if (next === params.minimap) return;
  params.minimap = next;
  setSetting(VOLUME_MINIMAP_SETTING, next);
  tell();
}

/**
 * Отметки таска 192 — одной дверью (G292).
 *
 * `smooth` — «Плавные светила» (фон в 30 кадров в секунду вместо раза в
 * секунду), `ghost` — «Проходить сквозь стены», `floorsAll` — «Все этажи»
 * (таск 202), `simulation` — «Имитация умного дома», `hideCard` — «Не
 * показывать карточку метки», `fps` — счётчик кадров (таск 09 сценариев),
 * `physical` — «Физический свет» (правка после сборки сценариев). Дверь одна
 * на все, потому что устроены они одинаково до буквы: прочесть, записать,
 * сказать полю. Три близнеца-функции разошлись бы на первой же правке.
 */
export function volumeParamsFlag(name, on) {
  const keys = {
    floorsAll: VOLUME_FLOORS_SETTING,
    roofOff: VOLUME_ROOF_SETTING,
    smooth: VOLUME_SMOOTH_SETTING,
    ghost: VOLUME_GHOST_SETTING,
    simulation: VOLUME_SIMULATION_SETTING,
    hideCard: VOLUME_HIDE_CARD_SETTING,
    fps: VOLUME_FPS_SETTING,
    fastLight: VOLUME_FAST_LIGHT_SETTING,
    physical: VOLUME_PHYSICAL_SETTING,
    gl: VOLUME_GL_SETTING,
    lookInvert: VOLUME_LOOK_INVERT_SETTING,
    objectsClear: VOLUME_OBJECTS_CLEAR_SETTING,
    linkArrows: VOLUME_LINK_ARROWS_SETTING,
  };
  const key = keys[name];
  if (!key) return;
  const next = Boolean(on);
  if (next === params[name]) return;
  if (name === "fps") fpsTouched = true;
  params[name] = next;
  setSetting(key, next);
  tell();
}

/** Чувствительность взгляда пальцем: один из `VOLUME_LOOK_SENSITIVITIES`. */
export function volumeParamsLookSpeed(value) {
  const next = VOLUME_LOOK_SENSITIVITIES.includes(Number(value)) ? Number(value) : 1;
  if (next === params.lookSpeed) return;
  params.lookSpeed = next;
  setSetting(VOLUME_LOOK_SPEED_SETTING, next);
  tell();
}

/**
 * Ускорение. Выбрал — время **идёт**: ускорение без хода ничего не значит, и
 * мёртвого пункта в окне быть не должно.
 */
export function volumeParamsSpeed(speed, nowMs) {
  appClockSpeed(speed, nowMs);
}

/** Своё время: поставили час — он стоит (и фон не пересчитывается вовсе). */
export function volumeParamsFix(minutes, nowMs) {
  appClockFix(minutes, nowMs);
}

/**
 * Своя дата (G289): число меняется, час и ход часов — нет.
 *
 * Дата не останавливает время нарочно: человек выбирает **день года**, на
 * который смотрит небо, а не замирает в нём. Остановка — отдельная кнопка, и
 * двух смыслов у одного поля быть не должно.
 */
export function volumeParamsDay(day, nowMs) {
  appClockDay(day, nowMs);
}

/**
 * «Сейчас»: сегодняшняя дата, настоящее время — и они идут **без ускорения**.
 *
 * Слова заказчика (G287): «При нажатии Сейчас он и должен выбираться и время
 * идти в реальном времени». Поэтому кнопка трогает и ускорение: вернуть
 * настоящее время, оставив его бежать по шестьдесят минут в минуту, значило бы
 * вернуть настоящим только первый миг.
 */
export function volumeParamsNow(nowMs) {
  appClockRealNow(nowMs);
}

/** Час словом: им подписаны и окно, и отрезки суток. */
export function volumePhaseWord(phase) {
  if (phase === "morning") return strings.volume.phaseMorning;
  if (phase === "day") return strings.volume.phaseDay;
  if (phase === "evening") return strings.volume.phaseEvening;
  return strings.volume.phaseNight;
}

/**
 * Подпись ускорения: «×60 — сутки за 24 мин». Число — не в словаре, оно счёт.
 *
 * У единицы подпись своя (G287): «×1 — сутки за 1440 мин» — это та же правда,
 * сказанная так, что её надо считать в голове.
 */
export function volumeSpeedLabel(speed) {
  const value = volumeClockSpeedOf(speed);
  if (value === VOLUME_CLOCK_SPEED_REAL) return strings.volume.speedNone;
  return text("volume.speedOption", { speed: value, day: volumeDayText(speed) });
}

/** 1,5 — с запятой: это число для человека, а не для кода. */
function volumeDayText(speed) {
  return String(volumeClockDayMinutes(speed)).replace(".", ",");
}

/** Дата человеку: «20.10.2026». Поле даты говорит на ISO, строка — на нашем. */
export function volumeDayLabel(day) {
  const iso = volumeDateText(day);
  return iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4);
}

/** Строка состояния часов: какое число, который час и идёт ли он. */
export function volumeParamsLine(clock, minutes, phase, day) {
  const where = {
    date: volumeDayLabel(day === undefined || day === null ? volumeDayNumberOf(new Date()) : day),
    time: volumeClockText(minutes),
    phase: volumePhaseWord(phase),
  };
  if (clock && clock.fixed) return text("volume.clockFixedLine", where);
  if (volumeClockSpeedOf(clock ? clock.speed : null) === VOLUME_CLOCK_SPEED_REAL) {
    return text("volume.clockRealLine", where);
  }
  return text("volume.clockRunning", { ...where, day: volumeDayText(clock ? clock.speed : null) });
}

/**
 * Строка про рассвет и закат: по координатам объекта или по умолчанию.
 *
 * `opts.hints === false` — страница, где объект не правят (умение `editHints`):
 * умолчание названо, а зова нет. Координаты задают в свойствах объекта
 * (`editProject`), которых в просмотре не бывает, и звать туда заказчика
 * значило бы обещать дверь, которой у него нет (ревью ветки, F1). Сами часы
 * рассвета и заката остаются: по ним в поле ходит солнце.
 */
export function volumeParamsSunLine(times, opts = {}) {
  const where = { rise: volumeClockText(times.riseMin), set: volumeClockText(times.setMin) };
  if (times.bySite) return text("volume.sunriseSite", where);
  return text(opts.hints === false ? "volume.sunriseBare" : "volume.sunrise", where);
}

/**
 * Подпись этажа в списке «что показывать»: номер и имя схемы, как у лестницы.
 *
 * Номер первым — по нему этажи и ищут («этаж 2 · Второй свет»), и ровно так же
 * подписан список перехода по лестнице (таск 149). Второго порядка слов у
 * этажей в сборке нет.
 */
export function volumeFloorOptionLabel(option) {
  return text("volume.stairOption", { floor: option.floor, name: option.name });
}

/**
 * Что сказано под списком этажей (таск 202).
 *
 * Молчания здесь быть не может ни в одном случае — это прямое требование
 * тикета: «пункт недоступен, и скажи почему словом, а не молчанием». Поэтому
 * строка есть всегда: почему «все этажи» недоступны, что встало в стопку,
 * какой план на номер не попал.
 */
export function volumeFloorsNote(plan, all, opts = {}) {
  if (!plan) return "";
  if (!plan.can) {
    // Все три причины зовут к карандашу в строке списка схем и к свойствам
    // схемы — туда, куда заказчику ходить нечем (умение `editHints`, ревью
    // ветки F1). Пункт у него и так недоступен, а объяснение адресовано не
    // ему: оно про объект, который ещё чертят.
    if (opts.hints === false) return "";
    if (plan.why === "noFloor") return strings.volume.floorsNoOwn;
    if (plan.why === "one") return strings.volume.floorsOne;
    return strings.volume.floorsNone;
  }
  const doubles = (plan.doubles || [])
    .map((item) => text("volume.floorsDouble", { floor: item.floor, name: item.name }))
    .join(" ");
  if (!all) return [strings.volume.floorsOneShown, doubles].filter((part) => part !== "").join(" ");
  const numbers = plan.floors.map((item) => item.floor).join(", ");
  return [text("volume.floorsAllShown", { numbers, slab: VOLUME_SLAB_MM }), doubles]
    .filter((part) => part !== "")
    .join(" ");
}


// ——— где живут параметры: колонка или окно (таск 231, G349, G351) —————————
//
// Таск 181 ставил кнопку на поле **во всех раскладках** и доводом брал полный
// экран: «дверь, которая работает в полном экране, может быть только на поле».
// Довод остался верным, а вывод заказчик поправил (G349): «в режиме Объём как
// будто справа панель убрать надо, а слева оставить блок Объём и добавить туда
// Параметры объёма, что сейчас в окне», и следом (G351) — «окно должно быть в
// мобильном интерфейсе и в полноэкранном».
//
// Отсюда правило: **двух путей к одному значению на одной раскладке нет**.
// Параметры стоят там, где на этой раскладке вообще есть место:
//
//   обычная раскладка — ряды в левой колонке, кнопки в углу поля нет вовсе;
//   узкая (`is-mobile`) — колонок нет, колонка приходит листом снизу: окно;
//   полный экран «Объёма» (таск 166, G246) — колонок нет: окно.
//
// Считается ответ **одним** местом и чистой функцией: две колонки правды
// («кнопка решает сама» и «колонка решает сама») разошлись бы в переходе —
// развернул окно браузера, и параметры оказались бы и там, и там, или нигде.
/**
 * Где стоят параметры на этой раскладке: `"column"` или `"window"`.
 *
 * `layout` — раскладка страницы (`app.getState().layout`), `bare` — поле во
 * весь экран без колонок (`canvasFullscreenBare`).
 */
export function volumeParamsHome(layout, bare) {
  return bare === true || layout === "mobile" ? "window" : "column";
}

/**
 * Ряды параметров — **одна сборка на колонку и на окно** (таск 231, G351).
 *
 * Две сборки разошлись бы на первой же правке: это тот самый урок таска 183,
 * где общий скелет окна вынесли, а окон осталось четыре. Поэтому ряды собирает
 * эта функция, а колонка и окно только дают ей место.
 *
 * `now` — часы страницы (аргументом, а не `Date.now()` внутри: ряды обязаны
 * жить в тех же часах, в которых идёт поле), `hour` — снимок часа от поля, из
 * него берутся слово и минута, `times` — рассвет с закатом этого объекта,
 * `window` — ряды стоят в окне (у него своя мера ширины, см. `volume.css`).
 *
 * О правках ряды рассказывают **только себе**: поле слушает выбор своей
 * подпиской (`volumeParamsWatch`) и той же подпиской принимает настройки,
 * приехавшие из хранилища. Два пути к одному кадру были бы двойной
 * перерисовкой на каждое нажатие.
 */
export function createVolumeParamsFields(options) {
  const { now, hour, times } = options;
  // Этажи и переход к одному из них (таск 202) — руки поля: ряды спрашивают
  // список и просят открыть выбранный этаж, а делает это поле. Умолчания стоят
  // затем, что стенд и тесты зовут ряды без этажей вовсе.
  const floors = options.floors || (() => null);
  const goFloor = options.goFloor || (() => {});
  // Говорить ли слова, обращённые к тому, кто объект правит (умение
  // `editHints`). Двери нет — говорим: ряды зовут и стенд, и тесты, и они про
  // «Разметку» (ревью ветки, F1).
  const hints = () => (options.hints ? options.hints() !== false : true);
  // Какие группы видны на открытой вкладке «Объёма» (вид, сцена, показ, дом).
  // Нет двери — видны все: так окно на телефоне и в полном экране остаётся
  // прежним, без вкладок. Окно не спрашивает вкладку даже тогда, когда дверь
  // ему передали вместе с прочими доводами поля: вкладок у него нет.
  const groupShown = (id) => (options.window !== true && options.groupShown ? options.groupShown(id) !== false : true);
  const box = uiEl("div", {
    class: "tools volume__params" + (options.window === true ? " volume__params--window" : ""),
  });
  const state = uiEl("p", { class: "tools__note volume__paramsState" });
  // Погода сейчас (правка после сборки сценариев) — строкой, как час.
  const weatherState = uiEl("p", { class: "tools__note volume__paramsState" });
  let tick = 0;

  const render = () => {
    const chosen = volumeParamsRead();
    const at = hour();
    const plan = floors();
    const stacked = chosen.floorsAll === true && plan !== null && plan.can;
    const stopped = Boolean(chosen.clock && chosen.clock.fixed);
    groupNodes.clear();
    const rooms = (options.rooms ? options.rooms() : []) || [];
    box.replaceChildren(
      // «Что показывать» — **первой группой**: это выбор о самой сцене, а
      // фон, час и миникарта — о том, как её показать. Человек, пришедший за
      // этажами, не должен искать их под ускорением времени.
      group("floors", volumeParamsFloorsShort(stacked, chosen.roofOff), [
        uiEl(
          "div",
          { class: "volume__paramsRow" },
          [
            uiButton(strings.volume.floorsAll, {
              class: "ui-btn" + (stacked ? " is-on" : ""),
              title: plan && plan.can ? strings.volume.floorsAllHint : volumeFloorsNote(plan, false, { hints: hints() }),
              attrs: {
                "aria-pressed": stacked ? "true" : "false",
                ...(plan && plan.can ? {} : { disabled: "" }),
              },
              on: { click: () => volumeParamsFlag("floorsAll", true) },
            }),
            ...((plan && plan.floors) || []).map((option) =>
              uiButton(volumeFloorOptionLabel(option), {
                class: "ui-btn" + (!stacked && option.current ? " is-on" : ""),
                title: strings.volume.floorsOneHint,
                attrs: { "aria-pressed": !stacked && option.current ? "true" : "false" },
                on: {
                  click: () => {
                    // Выбрали один этаж — отметка «все этажи» снимается, а
                    // схема становится открытой: «показывать этаж 2» и значит
                    // «открыть второй этаж». Второго способа сменить схему тут
                    // не заводится — зовётся та же дверь, которой переводит
                    // лестница.
                    volumeParamsFlag("floorsAll", false);
                    if (!option.current) goFloor(option);
                  },
                },
              }),
            ),
          ],
        ),
        // Строка под списком этажей — **состояние, а не описание**: что встало в
        // стопку и почему «все этажи» недоступны. Молчания здесь быть не может
        // ни в одном случае (таск 202), поэтому в подсказку она не уходит.
        uiEl("p", { class: "tools__note", text: volumeFloorsNote(plan, stacked, { hints: hints() }) }),
        // «Снять крышу» стоит здесь, а не рядом с фоном: это про **дом**, а не
        // про картинку за окном, и спрашивают её там же, где выбирают, какой
        // этаж показывать.
        checkRow(strings.volume.roofOff, chosen.roofOff, strings.volume.roofOffHint, (on) =>
          volumeParamsFlag("roofOff", on),
        ),
      ]),
      // Время суток — второй: час на небе меняют на каждом показе.
      group("time", "", [
        // Дата стоит **над** часами (G289): от неё зависит место солнца, то
        // есть и рассвет с закатом, и фаза луны. Час без даты — полдела.
        uiEl("div", { class: "volume__paramsRow" }, [
          uiEl("span", { class: "volume__paramsName", text: strings.volume.clockDate }),
          dateField(dayOf(at)),
        ]),
        uiEl("div", { class: "volume__paramsRow" }, [
          clockField(at.minutes),
          uiButton(strings.volume.clockNow, {
            class: "ui-btn",
            title: strings.volume.clockNowHint,
            on: { click: () => volumeParamsNow(now()) },
          }),
          uiButton(strings.volume.clockStop, {
            class: "ui-btn" + (stopped ? " is-on" : ""),
            title: strings.volume.clockStopHint,
            attrs: { "aria-pressed": stopped ? "true" : "false" },
            on: { click: () => volumeParamsFix(null, now()) },
          }),
        ]),
        state,
        // ——— ускорение списком, а не рядом кнопок (таск 231, G349) ————————
        //
        // Шесть подписей вида «Без ускорения — сутки идут сутки» кнопками — это
        // шесть строк в колонку шириной 264 точки. Список — тот же выбор в одну
        // строку, как шаг сетки в «Интерфейсе» (таск 193, G293). Список один и в
        // колонке, и в окне (G351).
        uiEl("p", { class: "volume__paramsSub", text: strings.volume.speed }),
        uiEl("div", { class: "volume__paramsRow" }, [speedSelect(chosen)]),
        // Рассвет и закат — тоже состояние, а не описание: они считаны по дате,
        // часам и координатам объекта и меняются от них.
        uiEl("p", { class: "tools__note", text: volumeParamsSunLine(times(), { hints: hints() }) }),
        // «Плавные светила» стоят в группе времени: отметка меняет не картинку,
        // а то, как часто время доходит до неба.
        checkRow(strings.volume.smooth, chosen.smooth, strings.volume.smoothHint, (on) =>
          volumeParamsFlag("smooth", on),
        ),
      ]),
      // Фон и погода — то, что за окном: тип фона и небо над ним.
      group("scene", "", [
        uiEl("p", { class: "volume__paramsSub", text: strings.volume.backdrop }),
        uiEl(
          "div",
          { class: "volume__paramsRow" },
          VOLUME_BACKDROP_KINDS.map((kind) =>
            uiButton(backdropLabel(kind), {
              class: "ui-btn" + (chosen.kind === kind ? " is-on" : ""),
              title: backdropHint(kind),
              attrs: { "aria-pressed": chosen.kind === kind ? "true" : "false" },
              on: { click: () => volumeParamsKind(kind) },
            }),
          ),
        ),
        // Погода (правка после сборки сценариев): «В опциях должна быть
        // возможность выбрать погоду, температуры и влажность». Всё «Авто» —
        // сезон по дате, небо, градусник и влажность сами по дате и часу.
        ...weatherRows(),
      ]),
      // Что ещё на кадре, кроме дома: вещи, стрелки, карточка, миникарта.
      group("frame", "", [
        // Прозрачные объекты (правка после сборки сценариев): вещи чертежа
        // сквозные или плотные.
        // Отрисовка видеокартой (ADR 042): свет, тени и круглые тела. Снята —
        // прежняя отрисовка, она же запасной путь.
        checkRow(strings.volume.glRender, chosen.gl, strings.volume.glRenderHint, (on) => volumeParamsFlag("gl", on)),
        checkRow(strings.volume.fastLight, chosen.fastLight, strings.volume.fastLightHint, (on) => volumeParamsFlag("fastLight", on)),
        // Подробность теней (правка 2026-12-05): «Подробно» даёт собственную
        // карту каждой лампе квартиры, «Быстро» — только ближайшим, для
        // слабого железа. Ряд стоит у самой отметки отрисовки: он про неё.
        uiEl("div", { class: "volume__paramsRow" }, [
          uiEl("span", { class: "volume__paramsName", text: strings.volume.shadows }),
          ...Object.keys(VOLUME_GL_SHADOW_LEVELS).map((level) =>
            uiButton(shadowLabel(level), {
              class: "ui-btn" + (chosen.shadows === level ? " is-on" : ""),
              title: strings.volume.shadowsHint,
              attrs: { "aria-pressed": chosen.shadows === level ? "true" : "false" },
              on: { click: () => volumeParamsShadows(level) },
            }),
          ),
        ]),
        // Плотность холста (правка 2026-12-05): на слабом экране кадр дешевле
        // считается в одной точке на точку экрана, а не в двух.
        uiEl("div", { class: "volume__paramsRow" }, [
          uiEl("span", { class: "volume__paramsName", text: strings.volume.dpr }),
          dprSelect(chosen),
        ]),
        checkRow(strings.volume.objectsClear, chosen.objectsClear, strings.volume.objectsClearHint, (on) =>
          volumeParamsFlag("objectsClear", on),
        ),
        // Стрелки связей (правка после сборки сценариев): дуги «чем управляет»
        // у выделенной метки на кадре или чистый кадр.
        checkRow(strings.volume.linkArrows, chosen.linkArrows, strings.volume.linkArrowsHint, (on) =>
          volumeParamsFlag("linkArrows", on),
        ),
        // Положительная отметка; сохранённый hideCard остаётся отрицательным.
        checkRow(strings.volume.showCard, !chosen.hideCard, strings.volume.showCardHint, (on) =>
          volumeParamsFlag("hideCard", !on),
        ),
        checkRow(strings.volume.showFps, chosen.fps, strings.volume.showFpsHint, (on) => volumeParamsFlag("fps", on)),
        checkRow(strings.volume.minimap, chosen.minimap, strings.volume.minimapHint, (on) =>
          volumeParamsMinimap(on),
        ),
      ]),
      // Умный дом (таск 09 сценариев, G04): живой дом или тот, что был до
      // имитации, и как светят его лампы.
      group("home", chosen.simulation ? strings.volume.groupSumHomeOn : strings.volume.groupSumHomeOff, [
        checkRow(strings.volume.simulation, chosen.simulation, strings.volume.simulationHint, (on) =>
          volumeParamsFlag("simulation", on),
        ),
        // Физический свет (правка после сборки сценариев) — рядом с имитацией:
        // отметка про то, как светит дом, — лампы и, с правки «солнце и луна»,
        // окна.
        checkRow(strings.volume.physicalLight, chosen.physical, strings.volume.physicalLightHint, (on) =>
          volumeParamsFlag("physical", on),
        ),
      ]),
      // Климат помещений: «эти параметры у каждого помещения должны быть, как
      // и уровень углекислого газа. Их тоже можно задавать» и число людей —
      // от них растёт CO₂. Помещений нет — нет и группы.
      ...(rooms.length > 0 ? [group("climate", text("volume.groupSumRooms", { count: rooms.length }), climateRows(rooms))] : []),
      // Ходьба — своя группа: это не вид за окном, а то, что делают руки.
      // Вторая отметка была «Летать» — её убрал заказчик (таск 200): полёт
      // уехал в обзор, где он всегда.
      group("walking", chosen.ghost ? strings.volume.ghost : "", [
        checkRow(strings.volume.ghost, chosen.ghost, strings.volume.ghostHint, (on) =>
          volumeParamsFlag("ghost", on),
        ),
        // Взгляд пальцем: чувствительность свайпа и инверсия вертикали — то, что
        // есть в настройках любого мобильного шутера.
        uiEl("div", { class: "volume__paramsRow" }, [
          uiEl("span", { class: "volume__paramsName", text: strings.volume.lookSpeed }),
          lookSpeedSelect(chosen),
        ]),
        checkRow(strings.volume.lookInvert, chosen.lookInvert, strings.volume.lookInvertHint, (on) =>
          volumeParamsFlag("lookInvert", on),
        ),
      ]),
    );
    line();
  };

  // Строка состояния обновляется сама, пока ряды на экране: время идёт, и
  // человек должен видеть, который час в объёме. Поле при этом **не**
  // перерисовывается этим таймером — у него свой, и он один.
  const line = () => {
    const at = hour();
    state.textContent = volumeParamsLine(volumeParamsRead().clock, at.minutes, at.phase, dayOf(at));
    // Пока время идёт, часы в поле идут вместе с ним: поле, застывшее на
    // минуте открытия, читалось бы как «вот сейчас столько». Набирающую руку
    // это не трогает — под курсором поле не переписывается.
    const field = box.querySelector(".tools__time");
    if (field && document.activeElement !== field) field.value = volumeClockText(at.minutes);
    // И дата вместе с ними: полночь переводит число сама (G289), при
    // ускорении 960 — каждые полторы минуты.
    const date = box.querySelector(".tools__date");
    if (date && document.activeElement !== date) date.value = volumeDateText(dayOf(at));
    weatherState.textContent = volumeWeatherLine(at && at.weather);
    // Свёрнутые группы говорят о себе в заголовке: час идёт, погода меняется
    // сама — сводка идёт вместе с ними.
    groupSummary("time", volumeParamsClockShort(volumeParamsRead().clock, at.minutes));
    groupSummary("scene", volumeParamsSceneShort(volumeParamsRead().kind, at && at.weather));
    syncClimateRows();
  };

  // ——— группы ———
  //
  // Заголовок — кнопка: сворачивает и разворачивает свою группу, не трогая
  // соседей. Состояние держит модуль (`volumeParamsGroupOpen`), поэтому
  // пересборка рядов его не теряет, а колонка и окно видят одно и то же.
  const groupNodes = new Map();

  function group(id, summary, children) {
    const sum = uiEl("span", { class: "volume__groupSum", text: summary || "" });
    const head = uiEl(
      "button",
      {
        class: "volume__groupHead",
        type: "button",
        on: { click: () => volumeParamsGroupSet(id, !volumeParamsGroupOpen(id)) },
      },
      [
        uiEl("span", { class: "volume__groupChevron", attrs: { "aria-hidden": "true" } }),
        uiEl("span", { class: "volume__groupTitle", text: strings.volume.groups[id] }),
        sum,
      ],
    );
    const body = uiEl("div", { class: "volume__groupBody" }, children);
    const node = uiEl("section", { class: "volume__group", attrs: { "data-group": id } }, [head, body]);
    node.hidden = !groupShown(id);
    groupNodes.set(id, { node, head, body, sum });
    applyGroup(id);
    return node;
  }

  function applyGroup(id) {
    const parts = groupNodes.get(id);
    if (!parts) return;
    const open = volumeParamsGroupOpen(id);
    parts.node.classList.toggle("is-collapsed", !open);
    parts.body.hidden = !open;
    parts.head.setAttribute("aria-expanded", open ? "true" : "false");
    parts.head.title = open ? strings.volume.groupFold : strings.volume.groupUnfold;
  }

  function applyGroups() {
    for (const id of groupNodes.keys()) applyGroup(id);
  }

  function groupSummary(id, value) {
    const parts = groupNodes.get(id);
    if (parts && parts.sum.textContent !== value) parts.sum.textContent = value;
  }

  // ——— климат помещений ———
  //
  // Поля показывают то, что сейчас в помещении, и идут вместе с ним, пока
  // курсора в них нет (то же правило, что у поля часа): набранное не
  // переписывается под рукой. Набрали и ушли из поля — значение уходит дому.
  const climateFields = new Map();

  function climateRows(rooms) {
    climateFields.clear();
    if (rooms.length === 0) return [];
    const rows = [uiEl("p", { class: "tools__note", text: strings.volume.climateRoomsNote })];
    for (const room of rooms) {
      const field = (key, label, unit, min, max, step) => {
        const input = uiEl("input", {
          class: "ui-input volume__paramsNumber",
          type: "number",
          title: label,
          attrs: { "aria-label": room.name + ": " + label, min: String(min), max: String(max), step: String(step) },
          on: {
            change: () => {
              if (input.value === "") return;
              simClimateSet(room.id, { [key]: Number(input.value) });
            },
          },
        });
        climateFields.set(room.id + "|" + key, input);
        return [input, uiEl("span", { class: "volume__paramsName volume__paramsUnit", text: unit })];
      };
      rows.push(
        uiEl("p", { class: "volume__climateName", text: room.name || strings.volume.climateRoomUnnamed }),
        uiEl("div", { class: "volume__paramsRow volume__climateRow" }, [
          ...field("t", strings.volume.climateTemp, "°C", -40, 60, 0.5),
          ...field("rh", strings.volume.climateHumidity, "%", 0, 100, 1),
          ...field("co2", strings.volume.climateCo2, "ppm", 400, 5000, 10),
          ...field("people", strings.volume.climatePeople, strings.volume.climatePeopleUnit, 0, 50, 1),
        ]),
      );
    }
    syncClimateRows();
    return rows;
  }

  function syncClimateRows() {
    if (climateFields.size === 0) return;
    const climate = simClimate();
    const rooms = (climate && climate.rooms) || {};
    for (const [key, input] of climateFields) {
      if (typeof document !== "undefined" && document.activeElement === input) continue;
      const [id, name] = key.split("|");
      const own = rooms[id];
      const value = own ? own[name] : undefined;
      input.value = value === undefined || value === null ? "" : String(value);
      input.placeholder = climate ? "" : "—";
    }
  }

  /** Ряды погоды: время года и небо списками, градусник и влажность полями. */
  function weatherRows() {
    const chosen = appWeatherRead();
    const choose = (key, values, label, hint) => {
      const select = uiEl(
        "select",
        {
          class: "ui-input tools__select",
          title: hint,
          attrs: { "aria-label": label },
          on: { change: () => appWeatherSet({ [key]: select.value }) },
        },
        [WEATHER_AUTO, ...values].map((value) =>
          uiEl("option", { value, text: value === WEATHER_AUTO ? strings.volume.weatherAuto : strings.volume.weatherNames[value] }),
        ),
      );
      select.value = chosen[key];
      return uiEl("div", { class: "volume__paramsRow" }, [uiEl("span", { class: "volume__paramsName", text: label }), select]);
    };
    const number = (key, label, unit, min, max, step) => {
      const field = uiEl("input", {
        class: "ui-input volume__paramsNumber",
        type: "number",
        value: chosen[key] === null ? "" : String(chosen[key]),
        title: strings.volume.weatherOwnHint,
        attrs: { "aria-label": label, min: String(min), max: String(max), step: String(step), placeholder: strings.volume.weatherAutoShort },
        on: { change: () => appWeatherSet({ [key]: field.value === "" ? null : Number(field.value) }) },
      });
      // Подпись, поле и единица переносятся вместе: «%» отдельной строкой под
      // полем читался бы как подпись следующего ряда.
      return uiEl("span", { class: "volume__paramsPair" }, [
        uiEl("span", { class: "volume__paramsName", text: label }),
        field,
        uiEl("span", { class: "volume__paramsName volume__paramsUnit", text: unit }),
      ]);
    };
    return [
      choose("season", WEATHER_SEASONS, strings.volume.weatherSeason, strings.volume.weatherSeasonHint),
      choose("sky", WEATHER_SKIES, strings.volume.weatherSky, strings.volume.weatherSkyHint),
      uiEl("div", { class: "volume__paramsRow" }, [
        number("tempC", strings.volume.weatherTemp, "°C", -50, 50, 0.5),
        number("humidity", strings.volume.weatherHumidity, "%", 0, 100, 1),
      ]),
      weatherState,
    ];
  }

  /**
   * Строка с галкой — **готовый кирпич** `uiCheckRow`: подпись и квадратик
   * обязаны оставаться одной мишенью для пальца, и эта строка одна на все
   * четыре отметки (крыша, миникарта, плавные светила, сквозь стены).
   *
   * Пояснение уходит в **подсказку строки**, а не абзацем под ней: это правило
   * «Интерфейса» (таск 187, G281 — «в интерфейсе убери описания у пунктов»), и
   * в колонке на 264 точки четыре абзаца по три строки занимали бы больше, чем
   * все параметры. Состояние — другое дело: строки про этажи, рассвет и час
   * остались на виду.
   */
  function checkRow(label, on, title, set) {
    const input = uiEl("input", {
      class: "tools__check",
      type: "checkbox",
      on: { change: () => set(input.checked) },
    });
    input.checked = on === true;
    return uiCheckRow(input, label, title);
  }

  /** Чувствительность взгляда пальцем — списком множителей. */
  function lookSpeedSelect(chosen) {
    const select = uiEl(
      "select",
      {
        class: "ui-input tools__select",
        title: strings.volume.lookSpeedHint,
        attrs: { "aria-label": strings.volume.lookSpeed },
        on: { change: () => volumeParamsLookSpeed(Number(select.value)) },
      },
      VOLUME_LOOK_SENSITIVITIES.map((value) => uiEl("option", { value: String(value), text: strings.volume.lookSpeeds[String(value)] || String(value) })),
    );
    select.value = String(chosen.lookSpeed);
    return select;
  }

  /** Плотность холста: «Авто», «1×», «1,5×», «2×». */
  function dprSelect(chosen) {
    const select = uiEl(
      "select",
      {
        class: "ui-input tools__select",
        title: strings.volume.dprHint,
        attrs: { "aria-label": strings.volume.dpr },
        on: { change: () => volumeParamsDpr(select.value) },
      },
      [
        uiEl("option", { value: "auto", text: strings.volume.dprAuto }),
        uiEl("option", { value: "1", text: strings.volume.dprOne }),
        uiEl("option", { value: "1.5", text: strings.volume.dprOneHalf }),
        uiEl("option", { value: "2", text: strings.volume.dprTwo }),
      ],
    );
    select.value = chosen.dpr;
    return select;
  }

  /** Ускорение списком. Подписи — те же `volumeSpeedLabel`, что были у кнопок. */
  function speedSelect(chosen) {
    const select = uiEl(
      "select",
      {
        class: "ui-input tools__select",
        title: strings.volume.speedHint,
        attrs: { "aria-label": strings.volume.speed },
        on: { change: () => volumeParamsSpeed(Number(select.value), now()) },
      },
      VOLUME_CLOCK_SPEEDS.map((speed) =>
        uiEl("option", { value: String(speed), text: volumeSpeedLabel(speed) }),
      ),
    );
    // Время остановлено — список показывает то ускорение, с которым оно
    // **пойдёт**: выбор в нём и есть «идти». Что оно сейчас стоит, сказано
    // строкой состояния и нажатой кнопкой «Остановить», и второго языка для
    // этого не заводится.
    select.value = String(chosen.speed);
    return select;
  }

  function dateField(day) {
    const field = uiEl("input", {
      class: "tools__date",
      type: "date",
      value: volumeDateText(day),
      title: strings.volume.clockDateHint,
      attrs: { "aria-label": strings.volume.clockDate },
    });
    uiTimeApply(field, () => {
      const own = volumeDateParse(field.value);
      if (own === null) {
        field.value = volumeDateText(dayOf(hour()));
        return;
      }
      volumeParamsDay(own, now());
    });
    return field;
  }

  function clockField(minutes) {
    const field = uiEl("input", {
      class: "tools__time",
      type: "time",
      value: volumeClockText(minutes),
      title: strings.volume.clockOwnHint,
      attrs: { "aria-label": strings.volume.clockOwn },
    });
    uiTimeApply(field, () => {
      const own = volumeClockParse(field.value);
      if (own === null) return;
      volumeParamsFix(own, now());
    });
    return field;
  }

  const stopWatch = volumeParamsWatch(() => render());
  groupWatchers.add(applyGroups);
  const stopWeather = appWeatherWatch(() => render());
  // Климат дома приходит шагами — поля помещений идут вместе с ним.
  const stopClimate = simWatch((payload) => {
    if (payload && payload.climate) syncClimateRows();
  });
  render();
  if (typeof setInterval === "function") tick = setInterval(line, 1000);

  return {
    node: box,
    /**
     * Пересобрать ряды: **список этажей считается не по настройкам, а по
     * объекту** (таск 202) — по схемам и по той из них, что открыта.
     *
     * Своей подписки на объект у рядов нет и быть не должно: доводы им даёт
     * поле (`floors`), оно же знает, когда они устарели. Без этого ряды,
     * живущие в колонке всю жизнь режима, показывали бы выбранным прежний
     * этаж: живой прогон поймал ровно это — перешли на второй, а подсвечен
     * остался первый. В окне это пряталось за тем, что его открывают заново.
     */
    refresh() {
      render();
    },
    /** Показать группы открытой вкладки, не пересобирая поля. */
    syncGroups() {
      for (const [id, parts] of groupNodes) parts.node.hidden = !groupShown(id);
    },
    dispose() {
      if (tick && typeof clearInterval === "function") clearInterval(tick);
      tick = 0;
      stopWatch();
      groupWatchers.delete(applyGroups);
      stopWeather();
      stopClimate();
    },
  };
}

/**
 * Строка погоды: «Сейчас: осень, пасмурно, +6,2 °C, влажность 84 %». Чисел
 * без погоды нет — пустая строка.
 */
export function volumeWeatherLine(weather) {
  if (!weather) return "";
  return text("volume.weatherNow", {
    season: strings.volume.weatherNames[weather.season],
    sky: strings.volume.weatherNames[weather.sky],
    temp: volumeTempText(weather.tempC),
    humidity: String(Math.round(weather.humidity)),
  });
}

/** Сводка группы этажей: «одна схема · без крыши». */
export function volumeParamsFloorsShort(stacked, roofOff) {
  const floors = stacked ? strings.volume.groupSumFloorsAll : strings.volume.groupSumFloorsOne;
  return roofOff ? floors + " · " + strings.volume.groupSumRoofOff : floors;
}

/** Сводка группы времени: «21:34 · ×60», «21:34 · идёт», «21:34 · стоит». */
export function volumeParamsClockShort(clock, minutes) {
  const time = volumeClockText(minutes);
  if (clock && clock.fixed) return text("volume.groupSumClockFixed", { time });
  const speed = volumeClockSpeedOf(clock ? clock.speed : null);
  if (speed === VOLUME_CLOCK_SPEED_REAL) return text("volume.groupSumClockReal", { time });
  return text("volume.groupSumClockFast", { time, speed });
}

/** Сводка группы фона и погоды: «Природа · пасмурно, +6,2 °C». */
export function volumeParamsSceneShort(kind, weather) {
  const backdrop = backdropLabel(volumeBackdropKindOf(kind));
  if (!weather) return backdrop;
  return text("volume.groupSumScene", {
    backdrop,
    sky: strings.volume.weatherNames[weather.sky],
    temp: volumeTempText(weather.tempC),
  });
}

/**
 * Климат у часов: «+22,4 °C · 45 % · CO₂ 650». CO₂ нет (улица) — без него.
 */
export function volumeAirLine(tempC, humidity, co2) {
  const parts = [volumeTempText(tempC) + " °C", Math.round(Number(humidity) || 0) + " %"];
  if (co2 !== null && co2 !== undefined && Number.isFinite(Number(co2))) parts.push("CO₂ " + Math.round(Number(co2)));
  return parts.join(" · ");
}

/** Градусы со знаком и запятой: «+6,2», «−3», «0». */
export function volumeTempText(value) {
  const number = Math.round((Number(value) || 0) * 10) / 10;
  const body = String(Math.abs(number)).replace(".", ",");
  return number > 0 ? "+" + body : number < 0 ? "−" + body : "0";
}

/**
 * Какое число показывает снимок часа. Своего счёта у рядов нет: дату, как и
 * час, они спрашивают у поля — иначе в сборке стало бы два ответа на вопрос
 * «какое сегодня число в объёме».
 */
function dayOf(at) {
  const day = at && at.times ? Number(at.times.dayNumber) : NaN;
  return Number.isFinite(day) ? day : volumeDayNumberOf(new Date());
}

function backdropLabel(kind) {
  if (kind === "plain") return strings.volume.backdropPlain;
  if (kind === "megapolis") return strings.volume.backdropCity;
  return strings.volume.backdropNature;
}

/** Подпись ступени теней — порядок в `VOLUME_GL_SHADOW_LEVELS`. */
function shadowLabel(level) {
  if (level === "auto") return strings.volume.shadowsAuto;
  if (level === "fast") return strings.volume.shadowsFast;
  if (level === "normal") return strings.volume.shadowsNormal;
  return strings.volume.shadowsFull;
}

function backdropHint(kind) {
  if (kind === "plain") return strings.volume.backdropPlainHint;
  if (kind === "megapolis") return strings.volume.backdropCityHint;
  return strings.volume.backdropNatureHint;
}

/**
 * Кнопка параметров на поле и окно за ней — **там, где колонки нет** (G351).
 *
 * Кнопку показывает и прячет поле (`volumeParamsHome`), а не она сама: про
 * полный экран и про раскладку знает поле, и спрашивать об этом из окна
 * значило бы завести второй ответ. Ряды окно берёт у общей сборки
 * (`createVolumeParamsFields`) — своей у него нет ни одной строки.
 */
export function createVolumeParams(options) {
  const button = uiIconButton("sliders", {
    class: "canvas-corner volume__paramsBtn",
    label: strings.volume.params,
    title: strings.volume.paramsHint,
    attrs: { hidden: "hidden" },
    on: { click: () => open() },
  });
  let modal = null;
  let fields = null;

  function open() {
    if (modal) return;
    fields = createVolumeParamsFields({ ...options, window: true });
    const close = () => {
      if (fields) fields.dispose();
      fields = null;
      modal = null;
    };
    modal = uiModal({
      title: strings.volume.paramsTitle,
      body: fields.node,
      actions: [
        uiButton(strings.dialog.close, {
          class: "ui-btn ui-btn--accent",
          on: {
            click: () => {
              const open = modal;
              close();
              if (open) open.close();
            },
          },
        }),
      ],
      onCancel: () => close(),
    });
    // Ширину задаёт содержимое, а не общая мера диалогов (таск 175, дефект
    // D41): в окне ряды кнопок и галки, и общие 720 точек оставили бы
    // половину карточки пустым полем.
    if (modal.card) modal.card.classList.add("modal--fit");
  }

  return {
    node: button,
    /**
     * Есть ли кнопка на поле. Зовёт её поле на каждой пересборке и на смене
     * раскладки; закрывшееся место закрывает и открытое окно — окно без своей
     * двери осталось бы висеть над полем, у которого параметры уже в колонке.
     */
    /** Объект или открытая схема сменились — открытое окно пересобирает ряды. */
    refresh() {
      if (fields) fields.refresh();
    },
    shown(on) {
      button.hidden = on !== true;
      if (on === true || !modal) return;
      const open = modal;
      if (fields) fields.dispose();
      fields = null;
      modal = null;
      open.close();
    },
    dispose() {
      if (fields) fields.dispose();
      fields = null;
      if (modal) modal.close();
      modal = null;
    },
  };
}
