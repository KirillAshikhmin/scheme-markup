// Счётчик кадров «Объёма» по адресу `?fps` (`src/fpsMeter.js`): включение
// адресом и счёт темпа и времени кадра за окно.
import test from "node:test";
import assert from "node:assert/strict";

import { FPS_GAP_MS, FPS_WINDOW_MS, createFpsMeter, fpsMeterOn, fpsMeterShown } from "../src/fpsMeter.js";

test("счётчик включается только адресом: ?fps, ?fps=1, &fps, #fps", () => {
  for (const search of ["?fps", "?fps=1", "?a=1&fps", "?fps&b=2"]) assert.equal(fpsMeterOn(search, ""), true, search);
  assert.equal(fpsMeterOn("", "#fps"), true);
  for (const search of ["", "?fpsx", "?myfps", "?a=fps"]) assert.equal(fpsMeterOn(search, ""), false, search);
});

test("счётчик включается настройкой браузера или прежним адресом", () => {
  assert.equal(fpsMeterShown(false), false);
  assert.equal(fpsMeterShown(true), true);
  assert.equal(fpsMeterShown(false, "?fps"), true, "адрес остаётся быстрой дверью");
});

test("темп — по интервалам между кадрами подряд, простой в счёт не идёт; время кадра — среднее и наибольшее", () => {
  const meter = createFpsMeter();
  assert.equal(meter.read(0).fps, null, "без кадров темпа нет");
  // 30 кадров по 20 мс, каждый считается 4 мс, последний — 10 мс.
  for (let i = 0; i < 30; i += 1) meter.frame(i * 20, i * 20 + (i === 29 ? 10 : 4), 600);
  const read = meter.read(29 * 20 + 10);
  assert.equal(Math.round(read.fps), 50);
  assert.equal(read.maxMs, 10);
  assert.ok(Math.abs(read.ms - (29 * 4 + 10) / 30) < 1e-9);
  assert.equal(read.polygons, 600);
  // Пауза дольше FPS_GAP_MS — простой, а не медленный кадр.
  meter.frame(29 * 20 + FPS_GAP_MS + 100, 29 * 20 + FPS_GAP_MS + 104, 610);
  assert.equal(Math.round(meter.read(29 * 20 + FPS_GAP_MS + 104).fps), 50);
  // Окно ушло вперёд — старые кадры забыты.
  assert.equal(meter.read(29 * 20 + FPS_GAP_MS + 104 + FPS_WINDOW_MS + 1).frames, 0);
});

 test("медленная непрерывная ходьба показывает 1–4 FPS, а не простой", () => {
  for (const gap of [300, 500, 1000, 1500]) {
    const meter = createFpsMeter();
    for (let i = 0; i < 4; i++) meter.frame(i * gap, i * gap + 10, 600, true);
    assert.ok(Math.abs(meter.read(3 * gap + 10).fps - 1000 / gap) < 1e-9);
    assert.equal(meter.read(3 * gap + 10 + FPS_WINDOW_MS + 1).fps, null);
  }
});

test("начало ходьбы после простоя не считает паузу медленным кадром", () => {
  const meter = createFpsMeter();
  meter.frame(0, 4, 600, false);
  meter.frame(5000, 5004, 600, true);
  assert.equal(meter.read(5004).fps, null);
  meter.frame(5500, 5504, 600, true);
  assert.equal(meter.read(5504).fps, 2);
});

test("10 FPS и 16 мс JS подписаны отдельно от интервала 100 мс", async () => {
  const { text } = await import("../src/strings.js");
  const meter = createFpsMeter();
  for (let i = 0; i < 5; i++) meter.frame(i * 100, i * 100 + 16, 100, true);
  const read = meter.read(416);
  assert.equal(read.fps, 10);
  assert.equal(read.ms, 16);
  const label = text("volume.fps", { fps: read.fps, interval: 1000 / read.fps, ms: read.ms, max: read.maxMs, polygons: 100, w: 1600, h: 1000, ratio: 1 });
  assert.match(label, /интервал 100 мс/);
  assert.match(label, /JS 16 мс/);
});
