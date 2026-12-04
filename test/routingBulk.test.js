import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as connections from "../src/routing/connections.js";

test("Массовая правка показывает смешанный статус, пишет только отмеченное и отклоняет всю ошибочную выборку", () => {
  assert.equal(typeof connections.updateRoutingSelection, "function", "нужна атомарная массовая правка подключений");
  const made = model.addScheme(model.createProject({ name: "Монтаж" }), { name: "Этаж", width: 1000, height: 500 });
  const type = made.project.markTypes.find(type => type.code === "ВВ");
  const reserve = { label: "A", system: "dali", channel: 2, status: "reserve" };
  const preset = connections.setRoutingPreset(made.project, type.id, { connections: [reserve] }).project;
  const a = model.addMark(preset, { schemeId: made.scheme.id, typeId: type.id, points: [{ x: 0.1, y: 0.5 }] });
  const updated = connections.setRoutingPreset(a.project, type.id, { connections: [{ ...reserve, label: "B", channel: 1, status: "connected" }] }).project;
  const b = model.addMark(updated, { schemeId: made.scheme.id, typeId: type.id, points: [{ x: 0.2, y: 0.5 }] });
  const ids = [a.mark.id, b.mark.id];
  const project = b.project;
  const system = "dali";
  const expectedStamp = model.routingInputStamp(project);
  const selection = connections.routingSelectionProperties(project, ids, system);
  assert.deepEqual(selection.fields.channel, { mixed: true, value: null });
  assert.deepEqual(selection.fields.status, { mixed: true, value: null });
  const edited = connections.updateRoutingSelection(project, ids, { system, expectedStamp, fields: { label: "Общее" } });
  assert.deepEqual(edited.problems, []);
  assert.equal(edited.changed, true);
  assert.deepEqual(ids.map(id => connections.routingMarkConnections(edited.project, id).map(({label, channel, status}) => [label, channel, status])), [[["Общее",2,"reserve"]],[["Общее",1,"connected"]]]);
  assert.equal(connections.updateRoutingSelection(edited.project, ids, { system, expectedStamp, fields: { channel: 1 } }).problems[0].code, "stale");
  for (const [target, fields] of [[ids, { label: "", channel: 2 }], [[ids[0], "99999"], { channel: 1 }], [ids, { channel: 3 }]]) {
    const refused = connections.updateRoutingSelection(project, target, { system, fields });
    assert.equal(refused.project, project);
    assert.equal(refused.changed, false);
    assert.equal(refused.problems.length, 1);
  }
});

test("При двух физических подключениях одной системы на метке статус меняется только у явно выбранных кабелей", () => {
  const { project: empty, scheme } = model.addScheme(model.createProject({ name: "Монтаж" }), { name: "Этаж", width: 1000, height: 500 });
  const type = empty.markTypes.find(type => type.code === "ВВ");
  let project = empty;
  const endpoints = [100, 200, 300].map(x => {
    const added = model.addMark(project, { schemeId: scheme.id, typeId: type.id, points: [{x:x/1000,y:0.4}] });
    project = added.project;
    return { markId: added.mark.id, schemeId: scheme.id, position: { xMm: x, yMm: 400, zRef: "floor", offsetMm: 900 } };
  });
  const [source, first, second] = endpoints;
  for (const [label, device, status] of [["A", first, "connected"], ["B", first, "reserve"], ["C", second, "connected"]]) {
    project = connections.createDeviceConnection(project, { label, source, device, status, system: "power" }).project;
  }
  const ids = [first.markId, second.markId];
  const targets = ids.map((markId, i) => {
    const row = connections.routingMarkConnections(project, markId).find(row => row.label === (i ? "C" : "B"));
    return { markId, cableId: row.cableId, nodeId: row.node.id, lineId: row.lineId };
  });
  const selection = connections.routingSelectionProperties(project, ids, "power", targets);
  assert.deepEqual(selection.fields.status, { mixed: true, value: null });
  assert.ok(selection.editable.includes("status"));
  const changed = connections.updateRoutingSelection(project, ids, { targets, system: "power", fields: { status: "reserve" }, expectedStamp: model.routingInputStamp(project) });
  assert.deepEqual(changed.problems, []);
  assert.deepEqual(changed.project.routingCables.map(cable => [cable.label,cable.status]), [["A","connected"],["B","reserve"],["C","reserve"]]);
  assert.deepEqual(changed.project.routingCables[0], project.routingCables[0]);
  assert.deepEqual(changed.project.routingSegments, project.routingSegments);
  const invalid = connections.updateRoutingSelection(project, ids, { targets: [targets[0], { ...targets[1], cableId: targets[0].cableId }], system: "power", fields: { status: "reserve" } });
  assert.equal(invalid.project, project);
});
