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


function routingEndpointFixture() {
  const { project, schemeId } = routingFixture();
  const routed = model.createRoutingLine(project, routingLineInput(schemeId)).project;
  const cable = routed.routingCables[0];
  const prepared = model.applyRoutingPatch(routed, { put: {
    routingCables: [{ ...cable, roles: [{ lineId: "1", coreMap: [{ role: "L", from: cable.from, to: cable.to }] }] }],
    routingLedSections: [{ markId: "0", start: { alongMm: 0, hostGeometryStamp: "led" }, end: { alongMm: 1000, hostGeometryStamp: "led" }, feedNodeIds: ["1"], profileSnapshot: {}, channelMap: [{ nodeId: "1", portId: "1" }] }],
  } });
  assert.deepEqual(prepared.problems, []);
  return prepared.project;
}

function routingEndpointCases() {
  return [
    ["routingLines", ["source"]],
    ["routingLines", ["members", 0]],
    ["routingCables", ["from"]],
    ["routingCables", ["to"]],
    ["routingCables", ["roles", 0, "coreMap", 0, "from"]],
    ["routingCables", ["roles", 0, "coreMap", 0, "to"]],
    ["routingLedSections", ["channelMap", 0]],
  ];
}

function routingEndpointRecord(project, kind, path, value) {
  const record = structuredClone(project[kind][0]);
  const parent = path.slice(0, -1).reduce((current, key) => current[key], record);
  parent[path.at(-1)] = value;
  return record;
}

test("Трассы: неверная форма каждого зарегистрированного оконцевания отвергается атомарно", () => {
  const project = routingEndpointFixture();
  const before = structuredClone(project);
  const malformed = ["invalid", true, 7, null, [], {}, { portId: "1" }, { nodeId: null }, { nodeId: 1 }, { nodeId: "1", portId: null }, { nodeId: "1", portId: 1 }, { nodeId: "1", portId: [] }];
  const violations = [];
  for (const [kind, path] of routingEndpointCases()) {
    for (const value of [...malformed, ...(kind === "routingLines" ? [{ nodeId: "1" }] : [])]) {
      const record = routingEndpointRecord(project, kind, path, value);
      const result = model.applyRoutingPatch(project, { put: { [kind]: [record] }, settings: { purchasePercent: 12 } });
      if (result.changed || result.project !== project || result.problems[0]?.code !== "input") violations.push(kind + "." + path.join(".") + " = " + JSON.stringify(value));
    }
  }
  assert.deepEqual(violations, [], "все формы отклонены без частичного сохранения настроек или счётчиков");
  assert.deepEqual(project, before);
});


test("Трассы: порт чужого узла запрещён во всех оконцеваниях, свои порты и надгробия сохраняются", () => {
  const project = routingEndpointFixture();
  const before = structuredClone(project);
  const accepted = [];
  for (const [kind, path] of routingEndpointCases()) {
    const record = routingEndpointRecord(project, kind, path, { nodeId: "1", portId: "2" });
    const rejected = model.applyRoutingPatch(project, { put: { [kind]: [record] }, settings: { purchasePercent: 17 } });
    if (rejected.changed || rejected.project !== project || rejected.problems[0]?.code !== "reference") accepted.push(kind + "." + path.join("."));
    for (const endpoint of [{ nodeId: "2", portId: "2" }, { nodeId: "0", portId: "0" }, { nodeId: "1", portId: "0" }]) {
      const correct = routingEndpointRecord(project, kind, path, endpoint);
      const stored = model.applyRoutingPatch(project, { put: { [kind]: [correct] }, settings: { purchasePercent: 17 } });
      assert.equal(stored.changed, true, kind + "." + path.join("."));
      assert.deepEqual(stored.problems, []);
      assert.deepEqual(path.reduce((value, key) => value[key], stored.project[kind][0]), endpoint);
    }
  }
  assert.deepEqual(accepted, [], "ни одна зарегистрированная пара не принимает чужой порт");
  const removed = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[0], ports: [] }] } });
  assert.equal(removed.changed, true);
  assert.deepEqual(removed.problems, []);
  assert.equal(removed.project.routingLines[0].source.portId, "0");
  assert.equal(removed.project.routingCables[0].from.portId, "0");
  assert.equal(removed.project.routingCables[0].roles[0].coreMap[0].from.portId, "0");
  assert.equal(removed.project.routingLedSections[0].channelMap[0].portId, "0");
  assert.deepEqual(project, before);
});
