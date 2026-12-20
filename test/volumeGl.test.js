import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../web/vendor/three/three.module.min.js";
import { volumeGlMake, volumeGlShadowPlan, VOLUME_GL_NEAR, VOLUME_GL_SHADOW_LEVELS } from "../src/volumeGl.js";
import { volumeGlLightTable } from "../src/volumeGlLighting.js";
import { VOLUME_CEILING_RGB } from "../src/volume.js";
import { VOLUME_FLOOR_RGB, VOLUME_MESH_SCALE, VOLUME_NEAR_MM } from "../src/volume.js";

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
    harness.world().children.find((node) => node.isMesh && node.visible && node.castShadow).material.onBeforeCompile(shader);
    painter.draw({ ...frame, lamps: [1000, 2000, 3000].map((x) => ({ x, y: 2000, z: 2950, power: 0.4, rgb: [255, 224, 176], room: "a", line: "ribbon" })) });
    assert.deepEqual(surfaces(), unlit, "включение ленты добавило плоскость между глазом и потолком");
    const table = shader.uniforms.roomLights.value.image.data;
    assert.ok(table[1] > 0, "линейный источник передан шейдеру поверхностей");
    assert.ok(table[table[0] * 16 + 8] > 0, "линейный источник освещает поверхности");
  } finally {
    painter.drop();
  }
});

test("ближняя плоскость та же, что у запасного рисовальщика: вплотную не режет", () => {
  assert.equal(VOLUME_GL_NEAR, VOLUME_NEAR_MM * VOLUME_MESH_SCALE);
  assert.equal(VOLUME_GL_NEAR, 0.08, "снаружи снова ближняя 500 мм");
});

test("сплошные грани двусторонние, как в запасном рисовальщике", () => {
  const harness = volumeGlTestRenderer();
  const scene = { faces: [{ p: [{ x: 0, y: 0, z: 0 }, { x: 4000, y: 0, z: 0 }, { x: 4000, y: 4000, z: 0 }, { x: 0, y: 4000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: VOLUME_FLOOR_RGB }], boundsMm: { minX: 0, maxX: 4000, minY: 0, maxY: 4000 } };
  try {
    harness.painter.draw({ scene, eye: { at: { x: 2000, y: 2000, z: 1600 }, yaw: 0, pitch: 0.6 }, box: { width: 800, height: 600 }, ratio: 1, lamps: [] });
    const solids = harness.world().children.filter((node) => node.isMesh && node.visible && node.material && node.material.isMeshStandardMaterial);
    assert.ok(solids.length > 0, "сплошных граней нет");
    assert.ok(solids.every((node) => node.material.side === THREE.DoubleSide), "грань пропадёт из-под камеры");
  } finally {
    harness.painter.drop();
  }
});

test("со снятой крышей сверху виден пол, потолок остаётся виден снизу", () => {
  const harness = volumeGlTestRenderer();
  const floor = glQuad({ rgb: VOLUME_FLOOR_RGB, room: "a" });
  const ceiling = glQuad({ p: floor.p.map(p => ({ ...p, z: 3000 })), n: { x: 0, y: 0, z: -1 }, rgb: VOLUME_CEILING_RGB, room: "a" });
  try {
    for (const fastLight of [false, true]) {
      harness.painter.draw({ scene: { faces: [floor, ceiling] }, eye: { at: { x: 200, y: 600, z: 4000 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [], fastLight });
      const meshes = harness.world().children.filter(node => node.isMesh && node.visible);
      const heights = (from, dy) => new THREE.Raycaster(new THREE.Vector3(0.23, from, 0.61), new THREE.Vector3(0, dy, 0))
        .intersectObjects(meshes, false).map(hit => hit.point.y);
      assert.deepEqual(heights(4, -1), [0]);
      assert.deepEqual(heights(1.6, 1), [3]);
      assert.deepEqual(heights(-1, 1), [0, 3], "обычная грань пола должна остаться двусторонней");
    }
  } finally { harness.painter.drop(); }
});

test("крашеный потолок и изнанка крыши видны каждый только со своей стороны", () => {
  const harness = volumeGlTestRenderer();
  const ceiling = glQuad({ n: { x: 0, y: 0, z: -1 }, both: true, paint: "ceiling", rgb: [255, 0, 0], backRgb: [0, 0, 255], room: "a" });
  try {
    harness.painter.draw({ scene: { faces: [ceiling] }, eye: { at: { x: 200, y: 600, z: 1000 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const colors = from => {
      const ray = new THREE.Raycaster(new THREE.Vector3(0.23, from, 0.61), new THREE.Vector3(0, -from, 0));
      const hits = ray.intersectObjects(harness.world().children.filter(node => node.isMesh && node.visible), false);
      return hits.map(hit => [...hit.object.geometry.getAttribute("color").array.slice(hit.face.a * 3, hit.face.a * 3 + 3)]);
    };
    assert.deepEqual(colors(-1), [[1, 0, 0]]);
    assert.deepEqual(colors(1), [[0, 0, 1]]);
  } finally { harness.painter.drop(); }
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
    // Ступень «быстро»: пять точек на шесть настенных — шестая уходит в
    // дополняющий свет, ради чего тест и написан.
    harness.painter.draw({ scene: { faces: [door] }, eye: { at: { x: 0, y: 4000, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, shadows: "fast", lamps: Array.from({ length: 6 }, () => ({ x: 0, y: 2000, z: 1500, down: false, wall: true, room: "b", power: 1, rgb: [255, 255, 255] })) });
    const mesh = harness.world().children.find((node) => node.isMesh && node.visible && node.castShadow);
    const tags = mesh.geometry.getAttribute("aRoom");
    const normals = mesh.geometry.getAttribute("normal");
    const front = new Set(), back = new Set();
    for (let at = 0; at < tags.count; at += 1) (normals.getZ(at) < 0 ? front : back).add(tags.getX(at));
    assert.equal(front.size, 1);
    assert.equal(back.size, 1);
    assert.notEqual([...front][0], [...back][0], "два лица двери ошибочно освещает одна комната");
    for (const side of [-1, 1]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(0.2, 1, side), new THREE.Vector3(0, 0, -side));
      const hits = ray.intersectObjects(harness.world().children.filter(node => node.isMesh && node.visible), false);
      assert.deepEqual(hits.map(hit => tags.getX(hit.face.a)), [...(side < 0 ? front : back)]);
    }
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} }; mesh.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.roomLights.value.image.data[[...back][0] * 16 + 1], 6);
  } finally { harness.painter.drop(); }
});

test("уличные поверхности сохраняют свет ламп, целиком ушедших из бюджета теней", () => {
  const harness = volumeGlTestRenderer();
  const face = { p: [{ x: -1000, y: -1000, z: 0 }, { x: 1000, y: -1000, z: 0 }, { x: 1000, y: 1000, z: 0 }], n: { x: 0, y: 0, z: 1 }, rgb: [180, 180, 180] };
  try {
    harness.painter.draw({ scene: { faces: [face] }, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, shadows: "fast", lamps: Array.from({ length: 6 }, () => ({ x: 0, y: 0, z: 2000, down: false, wall: true, room: null, power: 1, rgb: [255, 255, 255] })) });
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

// ——— тени прозрачных вещей, туман, луна и клин через проём (правка 2026-12-05) ———

const glQuad = (patch = {}) => ({
  p: [
    { x: 0, y: 0, z: 0 },
    { x: 1000, y: 0, z: 0 },
    { x: 1000, y: 1000, z: 0 },
    { x: 0, y: 1000, z: 0 },
  ],
  n: { x: 0, y: 0, z: 1 },
  rgb: [180, 180, 180],
  ...patch,
});

test("непрозрачная рама не отъезжает от стекла при сдвиге вещей", () => {
  const harness = volumeGlTestRenderer();
  const panel = x => glQuad({
    p: [[x, 500], [x + 1000, 500], [x + 1000, 1500], [x, 1500]].map(([x, z]) => ({ x, y: 0, z })),
    n: { x: 0, y: -1, z: 0 },
    thing: false,
    both: true,
  });
  const faces = [panel(0), { ...panel(1000), clear: true, alpha: 0.25 }];
  try {
    harness.painter.draw({ scene: { faces }, eye: { at: { x: 1000, y: -500, z: 1000 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const meshes = harness.world().children.filter(node => node.visible && (node.isMesh || node.name === "glass"));
    // По обе стороны стыка на расстоянии 0,05 мм луч попадает ровно в одну поверхность.
    for (const x of [0.99995, 1.00005]) {
      const ray = new THREE.Raycaster(new THREE.Vector3(x, 1, -0.5), new THREE.Vector3(0, 0, 1));
      assert.deepEqual(ray.intersectObjects(meshes, true).map(hit => hit.point.z), [0]);
    }
  } finally { harness.painter.drop(); }
});

test("прозрачная вещь и штора бросают тень, а стекло — нет", () => {
  const harness = volumeGlTestRenderer();
  const thing = glQuad({ thing: "t1", clear: true, alpha: 0.4 });
  const sheer = glQuad({ clear: "sheer", alpha: 0.4 });
  const glass = glQuad({ clear: "glass", alpha: 0.25 });
  try {
    harness.painter.draw({ scene: { faces: [thing, sheer, glass], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } }, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const shadow = harness.world().children.filter((node) => node.isMesh && node.castShadow && node.material.colorWrite === false);
    assert.equal(shadow.length, 1, "нет отдельной сетки тени прозрачных вещей и штор");
    // Две грани — вещь и штора — по два треугольника, двенадцать вершин.
    // Стекло в неё не попало: окно тени не бросает.
    assert.equal(shadow[0].geometry.getAttribute("position").count, 12);
    assert.equal(shadow[0].material.depthWrite, false);
    assert.equal(shadow[0].visible, true);
  } finally {
    harness.painter.drop();
  }
});

test("прозрачные вещи — по сетке на предмет: порядок не зависит от записи", () => {
  const harness = volumeGlTestRenderer();
  const first = glQuad({ thing: "t1", clear: true, alpha: 0.4 });
  const second = glQuad({ thing: "t2", clear: true, alpha: 0.4 });
  const sheer = glQuad({ clear: "sheer", alpha: 0.4, markId: "m7" });
  const glass = glQuad({ clear: "glass", alpha: 0.25 });
  try {
    harness.painter.draw({ scene: { faces: [first, second, sheer, glass], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } }, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [] });
    const group = harness.world().children.find((node) => node.isGroup && node.name === "glass");
    assert.ok(group, "нет группы прозрачных сеток");
    const meshes = group.children.filter((node) => node.isMesh && node.visible);
    // Две вещи, штора и стекло — четыре самостоятельные сетки: три.js
    // отсортирует их по дальности, а не по порядку записи граней.
    assert.equal(meshes.length, 4);
    assert.ok(meshes.every((node) => node.renderOrder === 2 && node.material.transparent === true));
  } finally {
    harness.painter.drop();
  }
});

test("свет неба из окон: кольца декалей и доля окна дают аддитивные грани", () => {
  const harness = volumeGlTestRenderer();
  const host = glQuad({ room: "a" });
  const decals = new Map([[host, [{ p: host.p, n: host.n, markId: "w1", alpha: 0.5 }]]]);
  const frame = (skyWindows) => ({
    scene: { faces: [host], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } },
    eye: { at: { x: 500, y: 500, z: 1600 } },
    box: { width: 400, height: 400 },
    ratio: 1,
    lamps: [],
    skyDecals: decals,
    skyWindows,
  });
  try {
    harness.painter.draw(frame(new Map([["w1", 0.4]])));
    const mesh = harness.world().children.find((node) => node.isMesh && node.material.blending === THREE.AdditiveBlending);
    assert.ok(mesh, "нет сетки света неба из окон");
    assert.equal(mesh.visible, true);
    assert.ok(mesh.geometry.getAttribute("position").count >= 6);
    assert.equal(mesh.material.depthWrite, false);
    // Окно закрыто — доля нулевая, граней нет.
    harness.painter.draw(frame(new Map([["w1", 0]])));
    assert.equal(mesh.visible, false, "закрытое окно всё ещё светит");
  } finally {
    harness.painter.drop();
  }
});

test("туман погоды: улица получает признак и долю, дом — нет", () => {
  const harness = volumeGlTestRenderer();
  const outside = glQuad();
  const inside = glQuad({ room: "a" });
  const mood = { tint: { share: 0.8, rgb: [20, 20, 30], fog: { rgb: [220, 226, 236], share: 0.7, mm: 9000 } } };
  try {
    harness.painter.draw({ scene: { faces: [outside, inside], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } }, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [], mood });
    const solid = harness.world().children.find((node) => node.isMesh && node.material.type === "MeshStandardMaterial" && node.castShadow);
    assert.deepEqual([...solid.geometry.getAttribute("aOutside").array], [1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    solid.material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.fogShare.value, 0.7);
    assert.equal(shader.uniforms.fogMm.value, 9000);
    assert.ok(shader.uniforms.fogColor.value.b > shader.uniforms.fogColor.value.r, "цвет тумана не переведён в линейный");
    assert.match(shader.fragmentShader, /fogAmount/);
    assert.match(shader.vertexShader, /aOutside/);
    // Без тумана шейдер молчит, даже если признак улицы есть.
    harness.painter.draw({ scene: { faces: [outside], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } }, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [], mood: { tint: { share: 0.8, rgb: [20, 20, 30] } } });
    assert.equal(shader.uniforms.fogShare.value, 0);
  } finally {
    harness.painter.drop();
  }
});

test("ночью направленный свет — луна, днём — солнце", () => {
  const harness = volumeGlTestRenderer();
  const scene = { faces: [glQuad({ room: "a" })], boundsMm: { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 } };
  const frame = (mood) => ({ scene, eye: { at: { x: 0, y: 0, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [], mood });
  try {
    harness.painter.draw(frame({ shadow: { fade: 0, rise: 0 }, moonLight: { fade: 1, az: 0, rise: 40 }, tint: { share: 0.85, rgb: [20, 22, 30] } }));
    const light = harness.world().children.find((node) => node.isDirectionalLight);
    assert.ok(light.intensity > 0, "луна не зажгла направленный свет");
    assert.ok(light.color.b > light.color.r, "лунный свет не холодный");
    assert.ok(light.position.x > 0, "луна не встала на свой азимут");
    const moon = { intensity: light.intensity, color: light.color.getHexString(), x: light.position.x };
    harness.painter.draw(frame({ shadow: { fade: 1, rise: 30, az: 0 }, moonLight: { fade: 0, az: 0, rise: 0 }, tint: { share: 0.2, rgb: [120, 130, 150] } }));
    assert.ok(light.intensity > 0, "солнце не зажгло направленный свет");
    assert.ok(light.color.r > light.color.b, "солнечный свет не тёплый");
    assert.notEqual(light.intensity, moon.intensity);
    assert.notEqual(light.color.getHexString(), moon.color);
    // Оба светила погашены — источник молчит.
    harness.painter.draw(frame({ shadow: { fade: 0, rise: 0 }, moonLight: { fade: 0, az: 0, rise: 0 }, tint: { share: 0.9, rgb: [20, 22, 30] } }));
    assert.equal(light.intensity, 0);
    // Сумерки: солнце ещё не село, но луна ярче. Источник теперь **один на
    // оба** — сила складывается, цвет и направление смешиваются по вкладу.
    // Сравниваем с тем же закатом без луны: свет обязан стать холоднее.
    harness.painter.draw(frame({ shadow: { fade: 0.1, rise: 8, az: 180 }, moonLight: { fade: 0, az: 0, rise: 0 }, tint: { share: 0.6, rgb: [40, 46, 70] } }));
    const warm = { r: light.color.r, b: light.color.b };
    harness.painter.draw(frame({ shadow: { fade: 0.1, rise: 8, az: 180 }, moonLight: { fade: 1, az: 0, rise: 40 }, tint: { share: 0.6, rgb: [40, 46, 70] } }));
    assert.ok(light.intensity > 0.8, "в сумерки не зажглась луна");
    assert.ok(light.color.b > warm.b && light.color.r < warm.r, "в сумерки свет должен быть холоднее солнечного");
    // А ярким днём луна направленному свету не соперник.
    harness.painter.draw(frame({ shadow: { fade: 1, rise: 30, az: 180 }, moonLight: { fade: 0.5, az: 0, rise: 20 }, tint: { share: 0.2, rgb: [120, 130, 150] } }));
    assert.ok(light.color.r > light.color.b, "днём солнце должно остаться главным");
  } finally {
    harness.painter.drop();
  }
});

test("ступень «Тени» пересобирает оснастку: подробно — больше карт, быстро — меньше", () => {
  const harness = volumeGlTestRenderer();
  const scene = { faces: [glQuad({ room: "a" })], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } };
  // Потолочных много, точечных шесть: раскладка отдаёт свободные карты конусам.
  const lamps = [
    ...Array.from({ length: 20 }, (_, at) => ({ x: at * 2000, y: 0, z: 2600, down: true, power: 1, rgb: [255, 224, 176], room: "a" })),
    ...Array.from({ length: 6 }, (_, at) => ({ x: at * 2000, y: 3000, z: 2400, down: false, power: 1, rgb: [255, 224, 176], room: "b" })),
  ];
  const frame = (shadows) => ({ scene, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps, shadows });
  const count = (flag) => harness.world().children.filter((node) => node[flag]).length;
  try {
    harness.painter.draw(frame("fast"));
    const fast = volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.fast, lamps);
    assert.equal(count("isSpotLight"), fast.spots);
    assert.equal(count("isPointLight"), fast.points);
    harness.painter.draw(frame("full"));
    const full = volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.full, lamps);
    assert.equal(count("isSpotLight"), full.spots, "ступень «подробно» не собрала свои источники");
    assert.equal(count("isPointLight"), full.points);
    assert.ok(full.spots + full.points > fast.spots + fast.points);
  } finally {
    harness.painter.drop();
  }
});

test("раскладка карт теней: свободные карты точек достаются конусам", () => {
  const down = (count) => Array.from({ length: count }, () => ({ down: true }));
  const up = (count) => Array.from({ length: count }, () => ({ down: false }));
  // Потолочных много, точек нет: все карты — конусам, вплоть до общего предела.
  assert.deepEqual(volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.full, down(30)), { spots: 14, points: 0 });
  // Обеих хватает: запас точек не отнимает у конусов лишнего.
  assert.deepEqual(volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.full, [...down(30), ...up(10)]), { spots: 8, points: 6 });
  // Точек мало — остаток их карт уходит конусам.
  assert.deepEqual(volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.full, [...down(30), ...up(2)]), { spots: 12, points: 2 });
  assert.deepEqual(volumeGlShadowPlan(VOLUME_GL_SHADOW_LEVELS.full, []), { spots: 0, points: 0 });
});

test("погода серит полусферный свет днём, а ночной тон не трогает", () => {
  const harness = volumeGlTestRenderer();
  const scene = { faces: [glQuad({ room: "a" })], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } };
  const frame = (tint) => ({ scene, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps: [], mood: { tint, shadow: { fade: 1, rise: 30 } } });
  const hemi = () => harness.world().children.find((node) => node.isHemisphereLight);
  try {
    harness.painter.draw(frame({ share: 0, rgb: [18, 26, 54] }));
    const clear = hemi().color.r;
    harness.painter.draw(frame({ share: 0.16, rgb: [92, 98, 108] }));
    assert.ok(hemi().color.r < clear, "пасмурное небо не потемнело: погода не доехала до полусферы");
    const overcast = hemi().color.r;
    // Ночью доля тона — про ночь; небо красит тот же ночной цвет, а не погода.
    harness.painter.draw(frame({ share: 0.85, rgb: [18, 26, 54] }));
    const night = hemi().color.r;
    harness.painter.draw(frame({ share: 0.85, rgb: [200, 200, 200] }));
    assert.equal(hemi().color.r, night, "ночной тон принял дневную погоду за свет неба");
    assert.ok(night < overcast);
  } finally {
    harness.painter.drop();
  }
});

test("свет без подробной тени кладёт клин в соседнюю комнату через открытый проём", () => {
  const ways = [{
    left: "a",
    right: "b",
    shut: false,
    plus: [{ x: 1000, y: 0, z: 0 }, { x: 1000, y: 0, z: 2100 }],
    minus: [{ x: 1100, y: 0, z: 0 }, { x: 1100, y: 0, z: 2100 }],
  }];
  const roomIndex = new Map([["a", 1], ["b", 2], ["c", 3]]);
  const pick = { rest: [{ room: "a", x: 0, y: 0, z: 2400, power: 1, rgb: [255, 255, 255], down: false }], fills: [] };
  const table = volumeGlLightTable(pick, [], roomIndex, new Map(), ways);
  assert.equal(table.data[16 + 1], 1, "своё помещение потеряло источник");
  const intoStart = table.data[32];
  assert.equal(table.data[33], 1, "соседняя комната не получила клин");
  assert.equal(table.data[intoStart * 16 + 3], 2, "клин передан не конусом");
  // Клин кладётся только в помещение за проёмом: третья комната его не видит,
  // хотя конус геометрически мог бы её задеть. Так «свет за стеной» и не
  // появляется — запись света привязана к помещению грани, а не к конусу.
  assert.equal(table.data[48 + 1], 0, "клин достал до комнаты, которой не касается");
  // Закрытый проём клина не даёт.
  const shut = volumeGlLightTable(pick, [], roomIndex, new Map(), [{ ...ways[0], shut: true }]);
  assert.equal(shut.data[33], 0, "закрытая граница пропустила клин");
});

test("под вещами на полу — мягкая тень, под висящими и без вещей её нет", () => {
  const harness = volumeGlTestRenderer();
  const floor = glQuad({ room: "a" });
  const frame = (occluders) => ({
    scene: { faces: [floor], occluders, boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } },
    eye: { at: { x: 500, y: 500, z: 1600 } },
    box: { width: 400, height: 400 },
    ratio: 1,
    lamps: [],
  });
  const contact = () => harness.world().children.find((node) => node.name === "contact");
  try {
    harness.painter.draw(frame([{ bottomMm: 0, box: { minX: 100, maxX: 900, minY: 100, maxY: 700 } }]));
    assert.ok(contact(), "нет сетки контактных теней");
    assert.equal(contact().visible, true);
    // Четыре вершины на вещь: тень лежит на полу, глубину не пишет.
    assert.equal(contact().geometry.getAttribute("position").count, 4);
    assert.equal(contact().material.transparent, true);
    assert.equal(contact().material.depthWrite, false);
    assert.ok(contact().material.map, "у тени нет мягкой текстуры");
    // Вещь на стене (низ выше пола) тени на полу не даёт.
    harness.painter.draw(frame([{ bottomMm: 900, box: { minX: 100, maxX: 900, minY: 100, maxY: 700 } }]));
    assert.equal(contact().visible, false, "висящая вещь отбросила тень на пол");
  } finally {
    harness.painter.drop();
  }
});

test("горящая лампа получает тёплый ореол, погашенная — нет", () => {
  const harness = volumeGlTestRenderer();
  const scene = { faces: [glQuad({ room: "a" })], boundsMm: { minX: 0, maxX: 1000, minY: 0, maxY: 1000 } };
  const frame = (lamps) => ({ scene, eye: { at: { x: 500, y: 500, z: 1600 } }, box: { width: 400, height: 400 }, ratio: 1, lamps });
  const halo = () => harness.world().children.find((node) => node.isGroup && node.name === "halo");
  try {
    const lamp = { x: 500, y: 500, z: 2500, power: 1, down: true, room: "a", rgb: [255, 224, 176] };
    harness.painter.draw(frame([lamp]));
    assert.ok(halo().children.some((sprite) => sprite.visible), "у горящей лампы нет ореола");
    harness.painter.draw(frame([]));
    assert.ok(halo().children.every((sprite) => !sprite.visible), "ореол остался без лампы");
  } finally {
    harness.painter.drop();
  }
});
