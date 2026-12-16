import test from "node:test";
import assert from "node:assert/strict";
import { drawDraftAngle } from "../src/render.js";

test("общая подпись угла черчения и редактирования — десятые градуса", () => {
  for (const snapped of [false, true]) {
    for (const [angle, expected] of [[26.565, "26,6°"], [90, "90,0°"], [359.96, "0,0°"], [-0.01, "0,0°"], [-26.565, "333,4°"]]) {
      const texts = [];
      const ctx = new Proxy({
        measureText: value => ({ width: value.length * 7 }),
        fillText: value => texts.push(value),
      }, { get: (target, key) => key in target ? target[key] : () => {} });
      drawDraftAngle(ctx, { x: 100, y: 100 }, angle, snapped, "#000");
      assert.equal(texts.length, 1);
      assert.ok(texts[0].includes(expected), texts[0]);
    }
  }
});
