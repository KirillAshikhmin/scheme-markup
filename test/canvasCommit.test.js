// Опции команды отмены. Это единственная дверь, через которую идут все правки
// объекта, и один раз она уже пропустила ошибку молча: четвёртым аргументом
// передавали список выделения, а ждала она объект — выделение подменялось
// прежним, ручки «+» у поставленной метки не появлялись, и так четыре таска.
// Опечатка в ключе (`selecton`) даст ровно то же молчание, поэтому разбор
// опций придирчив: неизвестный ключ — отказ, а не подстановка по умолчанию.
import test from "node:test";
import assert from "node:assert/strict";
import { canvasCommitOptions } from "../src/canvas.js";

test("известные ключи проходят как есть", () => {
  const options = { selection: ["a"], schemeId: "s1", patch: { mode: "select" } };
  assert.deepEqual(canvasCommitOptions(options), options);
  assert.deepEqual(canvasCommitOptions(), {});
  assert.deepEqual(canvasCommitOptions(null), {});
});

test("опечатка в ключе — отказ, а не тихая подстановка", () => {
  // В тексте назван ключ, из-за которого отказ: иначе искать его в вызове долго.
  assert.throws(() => canvasCommitOptions({ selecton: ["a"] }), {
    code: "unknownCommitOption",
    message: /selecton/,
  });
});

test("список выделения вместо объекта опций — тоже отказ", () => {
  // Старая форма вызова: `canvasCommit(before, after, label, [markId])`.
  assert.throws(() => canvasCommitOptions(["mark-1"]), { code: "commitOptionsNotObject" });
});

import { canvasCommitKind, canvasCommitAllowed } from "../src/canvas.js";
import { createProject, addScheme, createRoutingLine } from "../src/model.js";
test("монтажная команда имеет собственную capability и неизвестные routing-поля не уходят в marks", () => {
  const made = addScheme(createProject(), { name: "Этаж", width: 1000, height: 500 });
  const endpoint = { label: "Порт", schemeId: made.scheme.id, position: { xMm: 0, yMm: 0, zRef: "floor", offsetMm: 0 } };
  const after = createRoutingLine(made.project, { label: "Линия", system: "signal", source: endpoint, recipients: [{ ...endpoint, position: { ...endpoint.position, xMm: 1000 } }] }).project;
  assert.equal(canvasCommitKind(made.project, after), "routing");
  assert.equal(canvasCommitAllowed({ app: "editor", layout: "desktop", screen: "scheme", simRunning: true }, made.project, after), true);
  assert.equal(canvasCommitAllowed({ app: "view", layout: "desktop", screen: "routing" }, made.project, after), false);
  assert.equal(canvasCommitAllowed({ app: "editor", layout: "mobile", tablet: true }, made.project, after), false);
  const unknown = { ...made.project, routingMystery: [] };
  assert.equal(canvasCommitKind(made.project, unknown), "invalid");
  assert.equal(canvasCommitAllowed({ app: "editor", layout: "desktop" }, made.project, unknown), false);
});

test("удаление обычной метки с монтажным портом остаётся разрешённой правкой меток", async () => {
  const { addMark, deleteMark } = await import("../src/model.js");
  const made = addScheme(createProject(), { name: "Этаж", width: 1000, height: 500 });
  const mark = addMark(made.project, { schemeId: made.scheme.id, typeId: made.project.markTypes[0].id, kind: "point", points: [{ x: .2, y: .2 }] });
  const endpoint = { label: "Источник", schemeId: made.scheme.id, position: { xMm: 0, yMm: 0, zRef: "floor", offsetMm: 0 }, host: { markId: mark.mark.id } };
  const before = createRoutingLine(mark.project, { label: "Кабель", system: "power", source: endpoint, recipients: [{ ...endpoint, position: { ...endpoint.position, xMm: 1000 } }] }).project;
  const after = deleteMark(before, mark.mark.id).project;
  assert.equal(after.routingNodes[0].host.markId, "0");
  assert.equal(after.routingCables.length, 1);
  assert.equal(canvasCommitKind(before, after), "marks");
  assert.equal(canvasCommitAllowed({ app: "editor", layout: "desktop", screen: "scheme" }, before, after), true);
});
