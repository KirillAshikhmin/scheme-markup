import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Настоящий painter с контекстом canvas без браузера. rAF может передать
// timestamp начала кадра, который чуть раньше performance.now() в busyShow.
const source = readFileSync(new URL('../src/panels/busy.js', import.meta.url), 'utf8');
import {loadingModels} from '../src/loadingModels.js';
const create = new Function('loadingModels', source.slice(source.indexOf('const BUSY_TURN_SECONDS'),
  source.indexOf('function busyCalm()')) + '\n' + source.slice(source.indexOf('function busyPaintModel('),
  source.indexOf('function busyTick(')) + '\nreturn busyPaintModel;');

for (const calm of [false, true]) test(`окно ожидания выдерживает timestamp до запуска (calm=${calm})`, () => {
  let faces = 0;
  const ctx = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() { faces++; }, stroke() {} };
  const state = { started: 100.5, calm, canvas: { width: 260, getContext: () => ctx } };
  const paint = create(loadingModels);
  for (const now of [100, 100.5, 101, 5000, 10000, 25000, 60000]) {
    assert.doesNotThrow(() => paint(state, now));
    assert.ok(Number.isFinite(ctx.globalAlpha));
  }
  assert.ok(faces > 0, 'модели действительно отрисованы');
});
