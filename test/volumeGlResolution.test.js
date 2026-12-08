import test from "node:test";
import assert from "node:assert/strict";
import { volumeGlResolutionMake } from "../src/volumeGlResolution.js";

test("автоплотность реагирует на интервал кадров GPU, а не на короткое время JS", () => {
  const meter = volumeGlResolutionMake();
  let ratio;
  for (let i = 0; i < 4; i++) ratio = meter.read({ full: 2, automatic: true, moving: true, time: i * 100 });
  assert.equal(ratio, 1);
  assert.equal(meter.read({ full: 2, automatic: true, moving: false, time: 500 }), 2, "остановка сразу возвращает полную чёткость");
  assert.equal(meter.read({ full: 2, automatic: true, moving: true, time: 5000 }), 1, "простой не входит в замер нового движения");
});

test("ручная плотность никогда не понижается, прежний замер сбрасывается", () => {
  const meter = volumeGlResolutionMake();
  for (let i = 0; i < 20; i++) assert.equal(meter.read({ full: 2, automatic: false, moving: true, time: i * 100 }), 2);
  assert.equal(meter.read({ full: 2, automatic: true, moving: true, time: 5000 }), 2);
});

test("неподвижный свет не включает понижение, пауза вкладки не считается нагрузкой", () => {
  const meter = volumeGlResolutionMake();
  for (let i = 0; i < 10; i++) assert.equal(meter.read({ full: 2, automatic: true, moving: false, time: i * 100 }), 2);
  assert.equal(meter.read({ full: 2, automatic: true, moving: true, time: 2000 }), 2);
  assert.equal(meter.read({ full: 2, automatic: true, moving: true, time: 5000 }), 2);
});

test("стабильный быстрый кадр не теряет плотность, нагрузка ограничена снизу", () => {
  const fast = volumeGlResolutionMake();
  for (let i = 0; i < 100; i++) assert.equal(fast.read({ full: 2, automatic: true, moving: true, time: i * 16 }), 2);
  const slow = volumeGlResolutionMake();
  let ratio;
  for (let i = 0; i < 100; i++) ratio = slow.read({ full: 1, automatic: true, moving: true, time: i * 200 });
  assert.equal(ratio, 0.5);
  assert.equal(slow.read({ full: 1, automatic: true, moving: false, time: 21000 }), 1);
});

test("после облегчения сцены плотность постепенно восстанавливается", () => {
  const meter = volumeGlResolutionMake();
  for (let i = 0; i < 4; i++) meter.read({ full: 2, automatic: true, moving: true, time: i * 100 });
  let ratio;
  for (let i = 1; i < 150; i++) ratio = meter.read({ full: 2, automatic: true, moving: true, time: 300 + i * 16 });
  assert.equal(ratio, 2);
});
