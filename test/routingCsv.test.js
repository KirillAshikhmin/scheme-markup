import test from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "../src/tables.js";

test("routing CSV escapes dangerous text while preserving numeric cells and multiline Russian labels", () => {
  const names = ["=1+1", "+1+1", "-1+1", "@SUM(A1)", 'Линия "А"; щит\nэтаж'];
  const rows = names.map((name, i) => ({cells:[name, i === 0 ? -1.484 : 1.484]}));
  const csv = toCsv({columns:["Кабель","Длина, м"], rows}, {safeText:true});
  assert.equal(csv, '\uFEFFКабель;Длина, м\r\n\'=1+1;-1,484\r\n\'+1+1;1,484\r\n\'-1+1;1,484\r\n\'@SUM(A1);1,484\r\n"Линия ""А""; щит\nэтаж";1,484\r\n');
});
