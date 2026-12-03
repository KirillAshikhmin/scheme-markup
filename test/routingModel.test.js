import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";

export function routingFixture() {
  const made = model.addScheme(model.createProject({ name: "Тест трасс" }), { name: "Этаж", width: 1000, height: 500 });
  return { project: made.project, schemeId: made.scheme.id };
}

export function routingLineInput(schemeId, changes = {}) {
  return { label: "Свет", system: "power", status: "connected", source: { label: "Щит", schemeId, position: { xMm: 0, yMm: 0, zRef: "floor", offsetMm: 1000 } }, recipients: [{ label: "Светильник", schemeId, position: { xMm: 3000, yMm: 4000, zRef: "floor", offsetMm: 1000 } }], ...changes };
}

test("Трассы: первый явный кабель получает собственные виды ID, старый объект не меняется", () => {
  const { project, schemeId } = routingFixture();
  const before = structuredClone(project);
  assert.equal(typeof model.createRoutingLine, "function", "нужна модельная команда создания физической линии");
  assert.deepEqual(model.routingState(project).routingCables, []);
  assert.deepEqual(project, before);
  const made = model.createRoutingLine(project, routingLineInput(schemeId));
  assert.deepEqual(made.problems, []);
  assert.equal(made.changed, true);
  assert.equal(made.project.routingVersion, 1);
  assert.equal(model.projectFormatVersion(made.project), 11);
  assert.equal(made.project.routingNodes.length, 2);
  assert.deepEqual(made.project.routingNodes.map(node => node.id), ["1", "2"]);
  assert.deepEqual(made.project.routingNodes.flatMap(node => node.ports.map(port => port.id)), ["1", "2"]);
  assert.equal(made.project.routingSegments[0].id, "1");
  assert.equal(made.project.routingLines[0].id, "1");
  assert.equal(made.project.routingCables[0].id, "1");
  assert.deepEqual(made.project.routingCables[0].walk, [{ segmentId: "1", reverse: false }]);
  assert.deepEqual(made.project.marks, project.marks);
  assert.deepEqual(made.project.markTypes, project.markTypes);
  assert.deepEqual(project, before);
});

test("Трассы: атомарная правка отклоняет неверные ссылки/числа/stale, удалённая цель не оживает", () => {
  const { project, schemeId } = routingFixture();
  const routed = model.createRoutingLine(project, routingLineInput(schemeId)).project;
  assert.equal(typeof model.applyRoutingPatch, "function", "нужна атомарная дверь монтажной правки");
  const stamp = model.routingInputStamp(routed);
  const bad = model.applyRoutingPatch(routed, { put: { routingSegments: [{ ...routed.routingSegments[0], toNodeId: "99" }] } }, { expectedStamp: stamp });
  assert.equal(bad.changed, false);
  assert.equal(bad.project, routed);
  assert.equal(bad.problems[0].code, "reference");
  const invalid = model.applyRoutingPatch(routed, { put: { routingNodes: [{ ...routed.routingNodes[0], position: { ...routed.routingNodes[0].position, xMm: NaN } }] } });
  assert.equal(invalid.changed, false);
  assert.equal(invalid.project, routed);
  const deleted = model.applyRoutingPatch(routed, { remove: { routingNodes: ["2"] } }, { expectedStamp: stamp });
  assert.equal(deleted.changed, true);
  assert.equal(deleted.project.routingCables[0].to.nodeId, "0");
  assert.equal(deleted.project.routingCables[0].to.portId, "0");
  assert.equal(deleted.project.routingCables.length, 1);
  const stale = model.applyRoutingPatch(deleted.project, { remove: { routingCables: ["1"] } }, { expectedStamp: stamp });
  assert.equal(stale.problems[0].code, "stale");
  assert.equal(stale.project, deleted.project);
  const again = model.createRoutingLine(deleted.project, routingLineInput(schemeId)).project;
  assert.equal(again.routingNodes.some(node => node.id === "2"), false);
  assert.equal(again.routingCables[0].to.nodeId, "0");
  const empty = model.applyRoutingPatch(again, { remove: Object.fromEntries(["routingNodes", "routingSegments", "routingLines", "routingCables"].map(key => [key, again[key].map(item => item.id)])) }).project;
  assert.equal(empty.routingVersion, 1);
  assert.equal(model.projectFormatVersion(empty), 11);
  assert.equal(empty.counters["#routingNodes"], 4);
  assert.equal(model.applyRoutingPatch(project, {}).project, project);
  assert.equal(Object.hasOwn(project, "routingVersion"), false);
});

test("Трассы: пространственная длина считает каждое вхождение кабеля, а общая роль не множит его", async () => {
  const geometry = await import("../src/routing/geometry.js").catch(() => ({}));
  assert.equal(typeof geometry.routingCablePath, "function", "нужен единый геометрический шов кабеля");
  const { project, schemeId } = routingFixture();
  const routed = model.createRoutingLine(project, routingLineInput(schemeId)).project;
  const graph = geometry.buildRoutingGeometry(routed);
  assert.equal(geometry.routingCablePath(routed, "1", graph).lengthMm, 5000);
  const repeat = model.applyRoutingPatch(routed, { put: { routingCables: [{ ...routed.routingCables[0], walk: [{ segmentId: "1", reverse: false }, { segmentId: "1", reverse: true }, { segmentId: "1", reverse: false }], roles: [{ lineId: "1", coreMap: [] }, { lineId: "1", coreMap: [{ role: "DA" }] }] }] } }).project;
  assert.equal(geometry.routingCablePath(repeat, "1", geometry.buildRoutingGeometry(repeat)).lengthMm, 15000);
  assert.equal(repeat.routingCables.length, 1);
  const reserve = model.createRoutingLine(routed, routingLineInput(schemeId, { status: "reserve" })).project;
  assert.equal(reserve.routingCables[1].status, "reserve");
  assert.deepEqual(reserve.routingLines[1].members, []);
  assert.equal(geometry.routingCablePath(reserve, "2", geometry.buildRoutingGeometry(reserve)).lengthMm, 5000);
});

test("Трассы: чужой порт и неизвестный хозяин не принимаются, настройка null не превращается в ноль", () => {
  const { project, schemeId } = routingFixture();
  const input = routingLineInput(schemeId);
  input.source.host = { markId: "9999" };
  const invalid = model.createRoutingLine(project, input);
  assert.equal(invalid.changed, false);
  assert.equal(invalid.project, project);
  const routed = model.createRoutingLine(project, routingLineInput(schemeId)).project;
  const wrong = model.applyRoutingPatch(routed, { put: { routingCables: [{ ...routed.routingCables[0], to: { nodeId: "2", portId: "1" } }] } });
  assert.equal(wrong.changed, false);
  assert.equal(wrong.problems[0].code, "reference");
  const settings = { floorDatums: [{ schemeId, baseMm: 0, slabMm: null, alignmentConfirmed: false, geometryStamp: "floor" }], endAllowanceMm: null, purchasePercent: 0 };
  const stored = model.applyRoutingPatch(routed, { settings }).project;
  assert.deepEqual(stored.routingSettings, settings);
  const bad = model.applyRoutingPatch(stored, { settings: { floorDatums: [{ schemeId, baseMm: 0, slabMm: -1 }] } });
  assert.equal(bad.changed, false);
});
