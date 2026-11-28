import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../web/vendor/three/three.module.min.js";
import { volumeGlMake } from "../src/volumeGl.js";
import { VOLUME_CEILING_RGB } from "../src/volume.js";
import { VOLUME_FLOOR_RGB } from "../src/volume.js";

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
    const table = shader.uniforms.roomLights.value.image.data;
    assert.ok(table[1] > 0, "линейный источник передан шейдеру поверхностей");
    assert.ok(table[table[0] * 16 + 8] > 0, "линейный источник освещает поверхности");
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

test("отражение комнаты этажа выше привязано к её полу, а не к своему этажу камеры", () => {
  const harness = volumeGlTestRenderer();
  const floor = (room, z) => ({ room, p: [{ x: 0, y: 0, z }, { x: 4000, y: 0, z }, { x: 4000, y: 4000, z }, { x: 0, y: 4000, z }], n: { x: 0, y: 0, z: 1 }, rgb: VOLUME_FLOOR_RGB });
  const scene = { faces: [floor("a", 0), floor("b", 3000)], rooms: [{ roomId: "a" }] };
  try {
    harness.painter.draw({ scene, eye: { at: { x: 2000, y: 2000, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [{ x: 2000, y: 2000, z: 3900, power: 1, room: "b", rgb: [255, 255, 255], down: false }] });
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    harness.world().children.find((node) => node.isMesh && node.castShadow).material.onBeforeCompile(shader);
    const table = shader.uniforms.roomLights.value.image.data;
    const b = table[32];
    assert.equal(table[33], 1);
    assert.ok(Math.abs(table[b * 16 + 1] - 4.1) < 0.00001, "отражение торшера оказалось под полом второго этажа");
  } finally { harness.painter.drop(); }
});

test("изнанка двери получает свет своего backRoom", () => {
  const harness = volumeGlTestRenderer();
  const door = { p: [{ x: -1000, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1000, y: 0, z: 3000 }, { x: -1000, y: 0, z: 3000 }], n: { x: 0, y: -1, z: 0 }, both: true, rgb: [180, 180, 180], room: "a", backRoom: "b" };
  try {
    harness.painter.draw({ scene: { faces: [door] }, eye: { at: { x: 0, y: 4000, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: Array.from({ length: 6 }, () => ({ x: 0, y: 2000, z: 1500, down: false, wall: true, room: "b", power: 1, rgb: [255, 255, 255] })) });
    const mesh = harness.world().children.find((node) => node.isMesh && node.castShadow);
    const tags = mesh.geometry.getAttribute("aRoom");
    const normals = mesh.geometry.getAttribute("normal");
    const front = new Set(), back = new Set();
    for (let at = 0; at < tags.count; at += 1) (normals.getZ(at) < 0 ? front : back).add(tags.getX(at));
    assert.equal(front.size, 1);
    assert.equal(back.size, 1);
    assert.notEqual([...front][0], [...back][0], "два лица двери ошибочно освещает одна комната");
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} }; mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.roomLights.value.image.data[[...back][0] * 16 + 1], 6);
  } finally { harness.painter.drop(); }
});

test("уличные поверхности сохраняют свет ламп, целиком ушедших из бюджета теней", () => {
  const harness = volumeGlTestRenderer();
  const face = { p: [{ x: -1000, y: -1000, z: 0 }, { x: 1000, y: -1000, z: 0 }, { x: 1000, y: 1000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: [180, 180, 180] };
  try {
    harness.painter.draw({ scene: { faces: [face] }, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 2000, down: false, wall: true, room: null, power: 1, rgb: [255, 255, 255] })) });
    const mesh = harness.world().children.find((node) => node.isMesh && node.castShadow);
    const tag = mesh.geometry.getAttribute("aRoom").getX(0);
    assert.ok(tag > 0, "уличная поверхность исключена из дополняющего света");
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} }; mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.roomLights.value.image.data[tag * 16 + 1], 6);
  } finally { harness.painter.drop(); }
});

test("откос получает два помещения проёма, а не свет всех комнат дома", () => {
  const harness = volumeGlTestRenderer();
  const face = { p: [{ x: -1000, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1000, y: 0, z: 3000 }], n: { x: 0, y: -1, z: 0 }, rgb: [180, 180, 180], sides: { a: "a", b: "b" } };
  try {
    harness.painter.draw({ scene: { faces: [face] }, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const geometry = harness.world().children.find((node) => node.isMesh && node.castShadow).geometry;
    const a = geometry.getAttribute("aRoom").getX(0);
    const b = geometry.getAttribute("aRoomOther");
    assert.ok(a > 0, "откосу ошибочно разрешён свет всех помещений");
    assert.ok(b && b.getX(0) > 0);
    assert.notEqual(a, b.getX(0));
    harness.painter.draw({ scene: { faces: [{ ...face, sides: { a: "a", b: "a", out: true } }] }, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const outside = harness.world().children.find((node) => node.isMesh && node.castShadow).geometry;
    assert.ok(outside.getAttribute("aRoomOther").getX(0) > 0, "наружная рама не получила диапазон уличного света");
    assert.notEqual(outside.getAttribute("aRoom").getX(0), outside.getAttribute("aRoomOther").getX(0));
  } finally { harness.painter.drop(); }
});
