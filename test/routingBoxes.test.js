import test from "node:test";
import assert from "node:assert/strict";
import { routingCeilingBoxes } from "../src/routing/boxes.js";

test("потолочные коробки: габарит и подпись из оборудования узла", () => {
  const project = {
    routingNodes: [
      { id: "1", label: "РК-1 · Потолок спальни", kind: "junction" },
      { id: "2", label: "РК-7 · Потолок коридора", kind: "junction" },
      { id: "3", label: "Коробка без оборудования", kind: "junction" },
    ],
    equipmentUnits: [
      { kind: "enclosure", label: "РК-1 · Потолок спальни · корпус", location: { routingNodeId: "1" }, equipmentId: "71" },
      { kind: "enclosure", label: "РК-7 · Потолок коридора · корпус", location: { routingNodeId: "2" }, equipmentId: "70" },
      { kind: "enclosure", label: "Не у узла", location: { markId: "5" }, equipmentId: "71" },
      { kind: "device", label: "Не корпус", location: { routingNodeId: "3" } },
    ],
    equipment: [
      { id: "71", name: "Распределительная коробка 200×150×80 мм · подбор" },
      { id: "70", name: "Распределительная коробка 150×110×65 мм · подбор" },
    ],
  };
  assert.deepEqual(routingCeilingBoxes(project), [
    { nodeId: "1", label: "РК-1", widthMm: 200, depthMm: 150, heightMm: 80 },
    { nodeId: "2", label: "РК-7", widthMm: 150, depthMm: 110, heightMm: 65 },
  ]);
});

test("потолочные коробки: без габарита в изделии остаётся проектный по умолчанию", () => {
  const project = {
    routingNodes: [{ id: "1", label: "РК-1", kind: "junction" }],
    equipmentUnits: [{ kind: "enclosure", label: "РК-1 · корпус", location: { routingNodeId: "1" }, equipmentId: "70" }],
    equipment: [{ id: "70", name: "Коробка на подбор" }],
  };
  assert.deepEqual(routingCeilingBoxes(project), [{ nodeId: "1", label: "РК-1", widthMm: 200, depthMm: 150, heightMm: 80 }]);
});
