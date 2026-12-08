import test from "node:test";
import assert from "node:assert/strict";
import { volumeGlFastMesh, volumeGlFastLightShader } from "../src/volumeGlFastLight.js";
const fixture = () => ({ pos: new Float32Array([0, 0, 0, 4, 0, 0, 0, 0, 4]), nor: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), col: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), tag: new Float32Array([1, 1, 1]), tagOther: new Float32Array([-1, -1, -1]), outside: new Float32Array(3), finish: new Float32Array(3) });
test("сетка света сохраняет площадь, нормали, помещения и исходные буферы", () => {
  const input = fixture(), before = structuredClone(input);
  const out = volumeGlFastMesh(input);
  assert.deepEqual(input, before);
  assert.ok(out.pos.length > input.pos.length);
  let area = 0;
  for (let i = 0; i < out.pos.length; i += 9) {
    const a = Array.from(out.pos.slice(i, i + 3)), b = Array.from(out.pos.slice(i + 3, i + 6)), c = Array.from(out.pos.slice(i + 6, i + 9));
    area += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) assert.ok(Math.hypot(...p.map((v, j) => v - q[j])) <= 0.500001);
  }
  assert.equal(area, 8);
  assert.ok(out.fast.every(v => v === 1)); assert.ok(out.tag.every(v => v === 1)); assert.ok(out.tagOther.every(v => v === -1));
  for (let i = 0; i < out.nor.length; i += 3) assert.deepEqual(Array.from(out.nor.slice(i, i + 3)), [0, 1, 0]);
  for (let i = 0; i < out.col.length; i += 3) assert.ok(Math.abs(out.col[i] + out.col[i + 1] + out.col[i + 2] - 1) < 1e-6);
});
test("металл, глянец и сглаженные нормали остаются попиксельными", () => {
  for (const finish of [1, 2, 3]) {
    const input = fixture(); input.finish.fill(finish);
    const out = volumeGlFastMesh(input);
    assert.deepEqual(out.pos, input.pos); assert.ok(out.fast.every(v => v === 0));
  }
  const input = fixture(); input.nor[0] = 0.1;
  const out = volumeGlFastMesh(input);
  assert.deepEqual(out.pos, input.pos); assert.ok(out.fast.every(v => v === 0));
});
test("бюджет добавочных вершин ограничен, большие треугольники возвращаются к точному пути", () => {
  const input = fixture();
  for (const budget of [0, 3, 30]) {
    const out = volumeGlFastMesh(input, { extraVertices: budget });
    assert.ok(out.pos.length / 3 <= 3 + budget);
    assert.ok(out.fast.some(v => v === 0));
  }
});
test("GLSL использует штатные GGX, обе стороны и актуальную камеру, без новых sampler", async () => {
  const THREE = await import("../web/vendor/three/three.module.min.js");
  const shader = volumeGlFastLightShader(THREE);
  assert.match(shader, /cameraPosition - point/);
  assert.match(shader, /float D_GGX/); assert.match(shader, /float V_GGX_SmithCorrelated/);
  assert.match(shader, /vFastSpecBack/); assert.match(shader, /vFastDiffuseBack/);
  assert.equal((shader.match(/uniform sampler2D/g) || []).length, 1);
});
test("быстрый свет выключен по умолчанию, выбор переживает перезагрузку только в настройках браузера", async () => {
  const { getSetting } = await import("../src/store.js");
  const params = await import("../src/panels/volumeParams.js?fast-default");
  assert.equal(params.VOLUME_FAST_LIGHT_SETTING, "volumeFastLight");
  await params.volumeParamsReady();
  assert.equal(params.volumeParamsRead().fastLight, false);
  params.volumeParamsFlag("fastLight", true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(await getSetting("volumeFastLight"), true);
  const fresh = await import("../src/panels/volumeParams.js?fast-reload");
  fresh.volumeParamsLoad(); await fresh.volumeParamsReady();
  assert.equal(fresh.volumeParamsRead().fastLight, true);
  fresh.volumeParamsFlag("fastLight", false);
  await new Promise(resolve => setTimeout(resolve, 0));
  const exact = await import("../src/panels/volumeParams.js?fast-off-reload");
  exact.volumeParamsLoad(); await exact.volumeParamsReady();
  assert.equal(exact.volumeParamsRead().fastLight, false);
});
