import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import { viewLinkStrip } from "../src/viewLink.js";
import { packProject, unpackProject } from "../src/projectFile.js";
import * as connections from "../src/routing/connections.js";

test("Образец копируется при добавлении даже без масштаба, обновление типа сохраняет старые экземпляры", async () => {
  assert.equal(typeof connections.setRoutingPreset, "function", "нужна настройка образца для будущих меток");
  const { project, scheme } = model.addScheme(model.createProject({ name: "Монтаж" }), { name: "Этаж", width: 1000, height: 500 });
  const type = project.markTypes.find(type => type.code === "ВВ");
  const add = (current, x) => model.addMark(current, { schemeId: scheme.id, typeId: type.id, points: [{ x, y: 0.5 }] });
  const before = add(project, 0.1);
  const initial = [{ label: "DALI", system: "dali", channel: 2, status: "reserve" }, { label: "Свет", system: "power", channel: 1, status: "connected" }];
  const configured = connections.setRoutingPreset(before.project, type.id, { connections: initial });
  assert.deepEqual(configured.problems, []);
  const first = add(configured.project, 0.2);
  assert.deepEqual(connections.routingMarkConnections(first.project, before.mark.id), []);
  const existing = connections.routingMarkConnections(first.project, first.mark.id);
  assert.deepEqual(existing.map(({ draftId, ...fields }) => fields), initial);
  const edited = connections.setRoutingPreset(first.project, type.id, { connections: [{ ...initial[0], label: "Обновлено" }] });
  const second = add(edited.project, 0.3);
  assert.deepEqual(connections.routingMarkConnections(second.project, first.mark.id), existing);
  const latest = connections.routingMarkConnections(second.project, second.mark.id);
  assert.equal(latest[0].label, "Обновлено");
  assert.notEqual(existing[0].draftId, latest[0].draftId);
  assert.equal(Object.hasOwn(second.project, "routingCables"), false);
  const packed = await packProject(second.project, new Map());
  const opened = await unpackProject(packed);
  assert.deepEqual(connections.routingMarkConnections(opened.project, first.mark.id), existing);
  const shared = viewLinkStrip(second.project);
  assert.equal(Object.hasOwn(shared, "routingNodes"), false);
  assert.equal(shared.markTypes.some(type => type.routingPreset), false);
});

test("Черновой порт не создаёт геометрию, а физический участок с таким концом остаётся неполным", async () => {
  const { buildRoutingGeometry, routingCablePath } = await import("../src/routing/geometry.js");
  const { project, scheme } = model.addScheme(model.createProject({ name: "Монтаж" }), { name: "Этаж", width: 1000, height: 500 });
  const type = project.markTypes.find(type => type.code === "ВВ");
  const preset = connections.setRoutingPreset(project, type.id, { connections: [{ label: "DALI", system: "dali", channel: 2, status: "reserve" }] });
  const created = model.addMark(preset.project, { schemeId: scheme.id, typeId: type.id, points: [{ x: 0.5, y: 0.5 }] });
  const draft = created.project.routingNodes[0];
  assert.deepEqual(buildRoutingGeometry(created.project).nodes, []);
  assert.deepEqual(buildRoutingGeometry(created.project).problems, []);
  const physical = model.applyRoutingPatch(created.project, { put: {
    routingNodes: [{ id: "2", label: "Щит", kind: "port", schemeId: scheme.id, position: { xMm: 0, yMm: 0, zRef: "floor", offsetMm: 0 } }],
    routingSegments: [{ id: "1", fromNodeId: "2", toNodeId: draft.id, locked: false }],
    routingCables: [{ id: "1", label: "Резерв", from: { nodeId: "2" }, to: { nodeId: draft.id }, walk: [{ segmentId: "1", reverse: false }], roles: [], status: "reserve", allowance: {}, review: {} }],
  } });
  assert.deepEqual(physical.problems, []);
  const geometry = buildRoutingGeometry(physical.project);
  assert.equal(geometry.problems.some(issue => issue.code === "connectionPosition" && issue.severity === "incomplete" && issue.refs[0].id === draft.id), true);
  assert.equal(routingCablePath(physical.project, "1", geometry).lengthMm, null);
  const { routingEditPatch } = await import("../src/routing/editing.js");
  const edit = routingEditPatch(physical.project, { kind: "moveSegment", segmentId: "1", dxMm: 100, dyMm: 0 });
  assert.equal(edit.patch, null);
  assert.equal(edit.problems[0].code, "connectionPosition");
  assert.deepEqual(edit.problems[0].refs, [{ collection: "routingNodes", id: draft.id }]);
});
