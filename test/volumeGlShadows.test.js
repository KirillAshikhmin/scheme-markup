import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../web/vendor/three/three.module.min.js";
import { volumeGlMake } from "../src/volumeGl.js";

// Исполняет тот же протокол autoUpdate/needsUpdate, что WebGLShadowMap.
// Настоящие GPU-проходы дополнительно меряет tools/bench/gl.mjs.
function shadowHarness() {
  let world;
  let updated = [];
  class Renderer {
    constructor() { this.domElement = { addEventListener() {} }; this.shadowMap = {}; }
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    dispose() {}
    render(scene) {
      world = scene;
      updated = [];
      if (this.shadowMap.autoUpdate || this.shadowMap.needsUpdate) {
        for (const node of scene.children) {
          if (!node.isLight || !node.castShadow) continue;
          if (!node.shadow.autoUpdate && !node.shadow.needsUpdate) continue;
          updated.push(node);
          node.shadow.needsUpdate = false;
        }
        this.shadowMap.needsUpdate = false;
      }
    }
  }
  const painter = volumeGlMake({ ...THREE, WebGLRenderer: Renderer });
  const scene = { faces: [{ p: [{ x: 0, y: 0, z: 0 }, { x: 5000, y: 0, z: 0 }, { x: 5000, y: 5000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: [180, 180, 180], room: "a" }] };
  const frame = { scene, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, inside: true, lamps: [] };
  return { painter, frame, draw: (patch = {}) => { painter.draw({ ...frame, ...patch }); return updated; }, lights: () => world.children.filter(n => n.isLight && n.castShadow) };
}
const shadowLamp = (patch = {}) => ({ x: 1000, y: 1000, z: 2500, down: true, power: 1, rgb: [255, 224, 176], room: "a", ...patch });

test("первая лампа строит только свою карту, погашенные не рисуют тени", () => {
  const h = shadowHarness();
  try {
    assert.equal(h.draw().length, 0);
    const changed = h.draw({ lamps: [shadowLamp()] });
    assert.equal(changed.length, 1);
    assert.ok(changed[0].isSpotLight);
    assert.ok(h.lights().every(n => n.castShadow && n.shadow.autoUpdate === false));
  } finally { h.painter.drop(); }
});

test("яркость, цвет, поворот головы и повторное включение карту не меняют", () => {
  const h = shadowHarness();
  try {
    const lamp = shadowLamp();
    h.draw({ lamps: [lamp] });
    assert.equal(h.draw({ lamps: [{ ...lamp, power: 0.3, rgb: [12, 30, 255] }] }).length, 0);
    assert.equal(h.draw({ lamps: [lamp], eye: { ...h.frame.eye, yaw: 1, pitch: 0.2 } }).length, 0);
    assert.equal(h.draw({ lamps: [] }).length, 0);
    assert.equal(h.draw({ lamps: [lamp] }).length, 0);
  } finally { h.painter.drop(); }
});

test("добавление лампы обновляет только новую карту, в том числе точечную", () => {
  const h = shadowHarness();
  try {
    const lamp = shadowLamp();
    h.draw({ lamps: [lamp] });
    const changed = h.draw({ lamps: [lamp, shadowLamp({ x: 4000, down: false })] });
    assert.equal(changed.length, 1);
    assert.ok(changed[0].isPointLight);
  } finally { h.painter.drop(); }
});

test("дверь или штора инвалидирует все горящие карты и не рисует погашенные", () => {
  const h = shadowHarness();
  try {
    const lamps = [shadowLamp(), shadowLamp({ x: 4000, down: false })];
    h.draw({ lamps });
    const next = { ...h.frame.scene, faces: [...h.frame.scene.faces] };
    assert.equal(h.draw({ scene: next, lamps }).length, 2);
    h.draw({ scene: next, lamps: [] });
    const newer = { ...next, faces: [...next.faces] };
    assert.equal(h.draw({ scene: newer, lamps: [] }).length, 0);
    assert.equal(h.draw({ scene: newer, lamps }).length, 2);
  } finally { h.painter.drop(); }
});

test("направление, ширина конуса и миллиметровое движение источника меняют карту", () => {
  const h = shadowHarness();
  try {
    const lamp = shadowLamp({ wall: true, aim: { x: 1000, y: 1100, z: 0 } });
    h.draw({ lamps: [lamp] });
    const turned = { ...lamp, aim: { x: 1200, y: 1100, z: 0 } };
    assert.equal(h.draw({ lamps: [turned] }).length, 1);
    assert.equal(h.draw({ lamps: [{ ...turned, narrow: true }] }).length, 1);
    assert.equal(h.draw({ lamps: [{ ...turned, narrow: true, x: 1001 }] }).length, 1);
  } finally { h.painter.drop(); }
});

test("перестановка двух ближайших ламп при ходьбе сохраняет обе карты и их качество", () => {
  const h = shadowHarness();
  try {
    const lamps = [shadowLamp({ x: 0, wall: true }), shadowLamp({ x: 2000, wall: true })];
    h.draw({ lamps, eye: { at: { x: 0, y: 1000, z: 1600 } } });
    const slots = h.lights().filter(n => n.intensity > 0).map(n => ({ node: n, x: n.position.x, size: n.shadow.mapSize.x }));
    assert.equal(h.draw({ lamps, eye: { at: { x: 2000, y: 1000, z: 1600 } } }).length, 0);
    for (const slot of slots) {
      assert.equal(slot.node.position.x, slot.x);
      assert.equal(slot.node.shadow.mapSize.x, slot.size);
    }
  } finally { h.painter.drop(); }
});

test("движение солнца обновляет только солнце, а не карты ламп", () => {
  const h = shadowHarness();
  try {
    const lamps = [shadowLamp()];
    const mood = { shadow: { fade: 1, rise: 30, az: 0 } };
    h.draw({ lamps, mood });
    const changed = h.draw({ lamps, mood: { shadow: { ...mood.shadow, az: 10 } } });
    assert.equal(changed.length, 1);
    assert.ok(changed[0].isDirectionalLight);
    assert.equal(h.draw({ lamps, mood: { shadow: { ...mood.shadow, az: 10, fade: 0.8 } } }).length, 0);
  } finally { h.painter.drop(); }
});

test("числовой шум при диммировании объединённых ламп не пересчитывает тени", () => {
  const h = shadowHarness();
  try {
    const lamps = [shadowLamp({ x: 1000.1, power: 0.7 }), shadowLamp({ x: 1200.2, power: 0.9 })];
    h.draw({ lamps });
    for (const share of [0.3, 0.35, 0.4, 0.45, 0.5, 0.55]) {
      assert.equal(h.draw({ lamps: lamps.map(lamp => ({ ...lamp, power: lamp.power * share })) }).length, 0);
    }
  } finally { h.painter.drop(); }
});
