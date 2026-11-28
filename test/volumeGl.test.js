import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../web/vendor/three/three.module.min.js";
import { volumeGlMake } from "../src/volumeGl.js";
import { VOLUME_CEILING_RGB } from "../src/volume.js";

function volumeGlTestRenderer() {
  let world;
  class Renderer {
    constructor() {
      this.domElement = { addEventListener() {} };
      this.shadowMap = {};
    }
    setClearColor() {}
    setPixelRatio() {}
    setSize() {}
    render(scene) { world = scene; scene.updateMatrixWorld(true); }
    dispose() {}
  }
  return { painter: volumeGlMake({ ...THREE, WebGLRenderer: Renderer }), world: () => world };
}

test("включение ленты освещает потолок без дополнительных поверхностей перед ним", () => {
  const harness = volumeGlTestRenderer();
  const { painter } = harness;
  const scene = {
    faces: [{ p: [{ x: 0, y: 0, z: 3000 }, { x: 4000, y: 0, z: 3000 }, { x: 4000, y: 4000, z: 3000 }, { x: 0, y: 4000, z: 3000 }], n: { x: 0, y: 0, z: -1 }, rgb: [238, 238, 236], both: true, room: "a" }],
    boundsMm: { minX: 0, maxX: 4000, minY: 0, maxY: 4000 },
  };
  const frame = { scene, eye: { at: { x: 2000, y: 2000, z: 1600 }, yaw: 0, pitch: 0.6 }, box: { width: 800, height: 600 }, ratio: 1, inside: true };
  const surfaces = () => {
    const ray = new THREE.Raycaster(new THREE.Vector3(2, 1.6, 2), new THREE.Vector3(0, 1, 0));
    return ray.intersectObjects(harness.world().children.filter((node) => node.isMesh && node.visible), false).map((hit) => hit.point.y);
  };
  try {
    painter.draw({ ...frame, lamps: [] });
    const unlit = surfaces();
    assert.ok(unlit.length > 0);
    assert.ok(unlit.every((height) => height === 3));
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    harness.world().children.find((node) => node.isMesh && node.castShadow).material.onBeforeCompile(shader);
    painter.draw({ ...frame, lamps: [1000, 2000, 3000].map((x) => ({ x, y: 2000, z: 2950, power: 0.4, rgb: [255, 224, 176], room: "a", line: "ribbon" })) });
    assert.deepEqual(surfaces(), unlit, "включение ленты добавило плоскость между глазом и потолком");
    assert.ok(shader.uniforms.ribN.value > 0, "линейный источник передан шейдеру поверхностей");
    assert.ok(shader.uniforms.ribC.value[0].length() > 0, "линейный источник освещает поверхности");
  } finally {
    painter.drop();
  }
});

test("свой потолок в стопке этажей виден перед совпавшим низом чужой плиты", () => {
  for (const painted of [false, true]) for (const roofOff of [false, true]) {
    const harness = volumeGlTestRenderer();
    const p = [{ x: 0, y: 0, z: 3000 }, { x: 4000, y: 0, z: 3000 }, { x: 4000, y: 4000, z: 3000 }, { x: 0, y: 4000, z: 3000 }];
    const ceiling = { p, n: { x: 0, y: 0, z: -1 }, rgb: painted ? [30, 30, 35] : VOLUME_CEILING_RGB, paint: painted ? "ceiling" : null, room: "a", roomOwn: "a", floor: "1", both: !roofOff };
    const slab = { p: p.map((point) => ({ ...point })), n: { x: 0, y: 0, z: -1 }, rgb: VOLUME_CEILING_RGB, room: "b", roomOwn: null, floor: "2" };
    const scene = { faces: [slab, ceiling], boundsMm: { minX: 0, maxX: 4000, minY: 0, maxY: 4000 } };
    const original = structuredClone(scene);
    try {
      harness.painter.draw({ scene, eye: { at: { x: 2000, y: 2000, z: 1600 }, yaw: 0, pitch: 0.6 }, box: { width: 800, height: 600 }, ratio: 1, inside: true, lamps: [] });
      const ray = new THREE.Raycaster(new THREE.Vector3(2, 1.6, 2), new THREE.Vector3(0, 1, 0));
      const hits = ray.intersectObjects(harness.world().children.filter((node) => node.isMesh && node.visible), false);
      assert.ok(hits[0].point.y < 3 - 0.0005, `потолок совпал с плитой: paint=${painted}, roofOff=${roofOff}`);
      assert.ok(hits[0].point.y > 2.998, "вынос только визуальный, в пределах миллиметра");
      assert.ok(hits.some((hit) => hit.point.y === 3), "геометрия плиты не сдвинута");
      assert.deepEqual(scene, original, "исходная сцена не меняется при построении сетки");
    } finally {
      harness.painter.drop();
    }
  }
});
