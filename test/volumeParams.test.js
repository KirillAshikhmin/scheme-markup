// Часы «Объёма» — это часы приложения (таск 02 сценариев, R09, R30i, история 3.1).
//
// Слова спецификации: «вход в «Объём» больше не перецепляет идущие часы к
// реальному времени (часы одни и идут непрерывно; «Сейчас» — по кнопке)».
// Здесь проверяется дверь «Объёма» к часам: `volumeParams*` читает и пишет
// через `appClock*`, и вход в режим часов не трогает.
import test from "node:test";
import assert from "node:assert/strict";

import { getSetting, setSetting } from "../src/store.js";
import { volumeClockStamp, volumeDayNumberOf } from "../src/clockMath.js";
import { appClockNow, appClockPause, appClockSimMs, appClockSpeed, appClockStep } from "../src/appClock.js";
import {
  VOLUME_FPS_SETTING,
  VOLUME_HIDE_CARD_SETTING,
  VOLUME_SIMULATION_SETTING,
  VOLUME_SPEED_SETTING,
  volumeParamsArrive,
  volumeParamsClock,
  volumeParamsDay,
  volumeParamsFix,
  volumeParamsFlag,
  volumeParamsRead,
  volumeParamsShadows,
  volumeParamsDpr,
  volumeParamsSpeed,
  volumeParamsWatch,
} from "../src/panels/volumeParams.js";

/** Доехали все микрозадания: настройки пишутся обещаниями. */
function settled() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test("вход в «Объём» не перецепляет идущие часы: переведённая дата остаётся", () => {
  const nowMs = Date.now();
  volumeParamsSpeed(60, nowMs);
  const today = volumeDayNumberOf(new Date());
  volumeParamsDay(today - 100, nowMs);
  const before = volumeClockStamp(volumeParamsClock(nowMs), nowMs);
  assert.equal(before.day, today - 100);
  volumeParamsArrive(nowMs);
  assert.deepEqual(volumeClockStamp(volumeParamsClock(nowMs), nowMs), before, "вход вернул часы к настоящему дню");
  assert.equal(volumeParamsRead().clock.fixed, false, "часы по-прежнему идут");
});

test("часы, переведённые шагом на +1 ч, после входа в «Объём» показывают то же время", () => {
  const nowMs = Date.now();
  volumeParamsSpeed(60, nowMs);
  const real = volumeClockStamp(volumeParamsClock(nowMs), nowMs);
  appClockStep(3_600_000, nowMs);
  const stepped = volumeClockStamp(volumeParamsClock(nowMs), nowMs);
  const gone = (stepped.day - real.day) * 1440 + stepped.minutes - real.minutes;
  assert.ok(Math.abs(gone - 60) < 1e-6, "шаг: " + gone);
  volumeParamsArrive(nowMs);
  assert.deepEqual(volumeClockStamp(volumeParamsClock(nowMs), nowMs), stepped, "вход съел шаг");
  // Пауза тоже переживает вход: её человек поставил нарочно.
  appClockPause(true, nowMs);
  volumeParamsArrive(nowMs + 60_000);
  assert.equal(volumeParamsRead().clock.fixed, true);
  appClockPause(false, nowMs);
});

test("«Объём» читает и пишет одни часы приложения", async () => {
  const nowMs = Date.now();
  appClockSpeed(120, nowMs);
  assert.equal(volumeParamsRead().speed, 120, "ускорение — то, что у часов приложения");
  assert.equal(volumeParamsRead().clock, appClockNow(nowMs), "часы — те самые, а не копия");
  assert.equal(volumeParamsClock(nowMs), appClockNow(nowMs));
  volumeParamsFix(6 * 60, nowMs);
  assert.equal(appClockNow(nowMs).fixed, true, "«Остановить» в «Объёме» останавливает часы приложения");
  assert.equal(volumeClockStamp(appClockNow(nowMs), nowMs).minutes, 6 * 60);
  // Ускорение по-прежнему помнится в настройках браузера — тем же ключом.
  volumeParamsSpeed(480, nowMs);
  assert.equal(VOLUME_SPEED_SETTING, "volumeClockSpeed");
  await settled();
  assert.equal(await getSetting("volumeClockSpeed"), 480);
});

test("перевод часов снаружи «Объёма» слышен его подписчикам — один раз", () => {
  let heard = 0;
  const stop = volumeParamsWatch(() => {
    heard += 1;
  });
  const nowMs = Date.now();
  const before = appClockSimMs(nowMs);
  appClockStep(600_000, nowMs);
  assert.equal(heard, 1, "шаг из «Схемы» не дошёл до «Объёма» или дошёл дважды");
  volumeParamsSpeed(240, nowMs);
  assert.equal(heard, 2, "своя правка «Объёма» тоже слышна один раз");
  assert.ok(Math.abs(appClockSimMs(nowMs) - before - 600_000) < 1e-3);
  stop();
  appClockStep(60_000, nowMs);
  assert.equal(heard, 2);
});

// ——— «Имитация умного дома» (таск 09 сценариев, G04, история 2.2) ————————————
//
// Слова заказчика: «в Объёме по умолчанию включён, но в параметрах Объёма можно
// отключить». Отметка живёт в настройках браузера рядом с остальными
// отметками окна параметров, в объект не пишется ничего.

test("2.2: отметка «Имитация умного дома» по умолчанию стоит и помнится в браузере", async () => {
  assert.equal(VOLUME_SIMULATION_SETTING, "volumeSimulation");
  assert.equal(volumeParamsRead().simulation, true, "умолчание — имитация включена");
  let heard = 0;
  const stop = volumeParamsWatch(() => {
    heard += 1;
  });
  volumeParamsFlag("simulation", false);
  assert.equal(volumeParamsRead().simulation, false);
  assert.equal(heard, 1, "снятую отметку не услышал «Объём»");
  await settled();
  assert.equal(await getSetting("volumeSimulation"), false, "снятая отметка не записана в настройки браузера");
  volumeParamsFlag("simulation", true);
  assert.equal(volumeParamsRead().simulation, true);
  await settled();
  assert.equal(await getSetting("volumeSimulation"), true);
  stop();
});

test("2.2: снятая отметка поднимается из настроек при открытии страницы, а «готово» ждёт её", async () => {
  await setSetting("volumeSimulation", false);
  // Свой экземпляр модуля — та же страница, открытая заново: настройки те же.
  const fresh = await import("../src/panels/volumeParams.js?t09-fresh");
  assert.equal(fresh.volumeParamsRead().simulation, true, "до ответа хранилища — умолчание");
  fresh.volumeParamsLoad();
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().simulation, false, "снятая отметка забыта после перезагрузки");
  await setSetting("volumeSimulation", true);
});

test("FPS выключен по умолчанию и запоминается в браузере", async () => {
  assert.equal(VOLUME_FPS_SETTING, "volumeFps");
  assert.equal(volumeParamsRead().fps, false, "умолчание — FPS скрыт");
  volumeParamsFlag("fps", true);
  assert.equal(volumeParamsRead().fps, true);
  await settled();
  assert.equal(await getSetting("volumeFps"), true, "включённый FPS не записан в настройки браузера");
  const fresh = await import("../src/panels/volumeParams.js?fps-setting");
  fresh.volumeParamsLoad();
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().fps, true, "включённый FPS забывается после перезагрузки");
  volumeParamsFlag("fps", false);
  await settled();
  assert.equal(await getSetting("volumeFps"), false);
});

test("?fps раскрывает панель без записи в настройки, а после сворачивания не открывает её снова", async () => {
  await setSetting("volumeFps", false);
  const previous = globalThis.location;
  try {
    globalThis.location = { search: "?fps", hash: "" };
    const fresh = await import("../src/panels/volumeParams.js?fps-address");
    await fresh.volumeParamsReady();
    assert.equal(fresh.volumeParamsRead().fps, true, "галочка и кнопка должны показывать один выбор");
    assert.equal(await getSetting("volumeFps"), false);
    fresh.volumeParamsFlag("fps", false);
    fresh.volumeParamsArrive(Date.now());
    assert.equal(fresh.volumeParamsRead().fps, false, "адрес отменил явное сворачивание");
  } finally {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  }
});

test("поздний ответ настроек не раскрывает уже свёрнутый FPS", async () => {
  await setSetting("volumeFps", true);
  const fresh = await import("../src/panels/volumeParams.js?fps-late");
  fresh.volumeParamsLoad();
  fresh.volumeParamsFlag("fps", true);
  fresh.volumeParamsFlag("fps", false);
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().fps, false);
});

// ——— «Не показывать карточку метки» (таск 09 сценариев, G22, история 8.7) ————

test("8.7: отметка «Не показывать карточку метки» по умолчанию снята и помнится в браузере", async () => {
  assert.equal(VOLUME_HIDE_CARD_SETTING, "volumeHideCard");
  assert.equal(volumeParamsRead().hideCard, false, "умолчание — карточка видна");
  volumeParamsFlag("hideCard", true);
  assert.equal(volumeParamsRead().hideCard, true);
  await settled();
  assert.equal(await getSetting("volumeHideCard"), true, "отметка не записана в настройки браузера");
  // Поставленная отметка поднимается при открытии страницы заново.
  const fresh = await import("../src/panels/volumeParams.js?t09-card");
  fresh.volumeParamsLoad();
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().hideCard, true, "поставленная отметка забыта после перезагрузки");
  volumeParamsFlag("hideCard", false);
  await settled();
  assert.equal(await getSetting("volumeHideCard"), false);
});

// ——— «Тени» (правка 2026-12-05) ————————————————————————————————————————————

test("ступень «Тени» по умолчанию «подробно», помнится и не принимает чужое имя", async () => {
  assert.equal(volumeParamsRead().shadows, "full", "умолчание — подробные тени у каждой лампы");
  volumeParamsShadows("fast");
  assert.equal(volumeParamsRead().shadows, "fast");
  await settled();
  assert.equal(await getSetting("volumeShadows"), "fast", "ступень не записана в настройки браузера");
  // Незнакомое имя — не повод менять выбранное.
  volumeParamsShadows("giant");
  assert.equal(volumeParamsRead().shadows, "fast");
  // Выбранная ступень поднимается при открытии страницы заново.
  const fresh = await import("../src/panels/volumeParams.js?tshadows");
  fresh.volumeParamsLoad();
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().shadows, "fast", "ступень забыта после перезагрузки");
  volumeParamsShadows("full");
  await settled();
});

// ——— «Плотность холста» (правка 2026-12-05) ————————————————————————————————

test("плотность холста по умолчанию «авто», помнится и не принимает чужое", async () => {
  assert.equal(volumeParamsRead().dpr, "auto", "умолчание — по экрану, но не выше двух");
  volumeParamsDpr("1");
  assert.equal(volumeParamsRead().dpr, "1");
  await settled();
  assert.equal(await getSetting("volumeDpr"), "1", "плотность не записана в настройки браузера");
  volumeParamsDpr("3");
  assert.equal(volumeParamsRead().dpr, "1");
  const fresh = await import("../src/panels/volumeParams.js?tdpr");
  fresh.volumeParamsLoad();
  await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().dpr, "1", "плотность забыта после перезагрузки");
  volumeParamsDpr("auto");
  await settled();
});
