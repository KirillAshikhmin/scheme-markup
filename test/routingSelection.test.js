import test from "node:test";
import assert from "node:assert/strict";
import { routingSelectionCableIds } from "../src/routing/presentation.js";

const project = () => ({
  marks: [
    { id: "10", electrical: { controlledMarkIds: [] } },
    { id: "20", electrical: { controlledMarkIds: ["10"] } },
  ],
  routingNodes: [
    { id: "panel", kind: "powerSupply" },
    { id: "box", kind: "junction" },
    { id: "lamp", kind: "port", host: { markId: "10" } },
    { id: "switch", kind: "port", host: { markId: "20" } },
  ],
  routingLines: [
    { id: "light", label: "QF-04 · Свет", system: "power", source: { nodeId: "panel" }, members: [{ nodeId: "lamp" }] },
    { id: "control", label: "Управление светом", system: "signal", source: { nodeId: "panel" }, members: [{ nodeId: "switch" }] },
  ],
  routingCables: [
    { id: "trunk", label: "К-1", from: { nodeId: "panel" }, to: { nodeId: "box" }, walk: [{ segmentId: "1" }], roles: [{ lineId: "light" }] },
    { id: "branch", label: "К-2", from: { nodeId: "box" }, to: { nodeId: "lamp" }, walk: [{ segmentId: "2" }], roles: [{ lineId: "light" }] },
    { id: "switchCable", label: "К-3", from: { nodeId: "panel" }, to: { nodeId: "switch" }, walk: [{ segmentId: "3" }], roles: [{ lineId: "control" }] },
    { id: "other", label: "К-4", from: { nodeId: "panel" }, to: { nodeId: "lamp" }, walk: [{ segmentId: "4" }], roles: [{ lineId: "other" }] },
  ],
});

test("выделение кабеля: вся линия через коробку до щита", () => {
  const ids = routingSelectionCableIds(project(), { kind: "cable", id: "branch" });
  assert.deepEqual([...ids].sort(), ["branch", "switchCable", "trunk"], "ветка, её магистраль от щита и выключатель; лишняя линия не затронута");
});

test("выделение кабеля: выключатель, управляющий светом, тоже в цепочке", () => {
  const ids = routingSelectionCableIds(project(), { kind: "cable", id: "branch" });
  assert.ok(ids.includes("switchCable"), "кабель выключателя подсвечен вместе со светом");
});
