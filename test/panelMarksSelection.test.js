import test from "node:test";
import assert from "node:assert/strict";
import { marksSelectionChanges } from "../src/panels/marks.js";
import { projectElectricalMark } from "../src/panels/electricalProject.js";

const changes = (before, after, docked = false) => marksSelectionChanges(new Set(before), new Set(after), docked);

test("смена выделения в списке с отдельными свойствами меняет только подсветку", () => {
  assert.deepEqual(changes(["a"], ["b"], true), [
    { id: "a", current: false, open: false, rebuild: false },
    { id: "b", current: true, open: false, rebuild: false },
  ]);
  assert.deepEqual(changes(["a", "b"], ["b", "c"], true).map((change) => change.id), ["a", "c"]);
  assert.deepEqual(changes(["a"], ["a"]), []);
});

test("встроенные свойства открываются только у единственной выбранной метки", () => {
  assert.deepEqual(changes(["a"], ["a", "b"]), [
    { id: "a", current: true, open: false, rebuild: true },
    { id: "b", current: true, open: false, rebuild: false },
  ]);
  assert.deepEqual(changes(["a", "b"], ["a"]), [
    { id: "a", current: true, open: true, rebuild: true },
    { id: "b", current: false, open: false, rebuild: false },
  ]);
  assert.deepEqual(changes(["a"], ["b"]), [
    { id: "a", current: false, open: false, rebuild: true },
    { id: "b", current: true, open: true, rebuild: true },
  ]);
});

test("поиск электрических параметров индексирует метки один раз на редакцию", () => {
  let reads = 0;
  const first = { id: "__proto__", number: 1 };
  const last = { id: "b", number: 2 };
  const project = { get marks() { reads++; return [first, last]; } };
  assert.equal(projectElectricalMark(project, first.id), first);
  assert.equal(projectElectricalMark(project, last.id), last);
  assert.equal(projectElectricalMark(project, "missing"), null);
  assert.equal(reads, 1);
  const updated = { ...first, number: 3 };
  const revision = { marks: [updated] };
  assert.equal(projectElectricalMark(revision, first.id), updated);
  assert.equal(projectElectricalMark(revision, last.id), null);
  assert.equal(projectElectricalMark(project, first.id), first);
  assert.equal(projectElectricalMark(null, first.id), null);
});
