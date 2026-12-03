import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as model from "../src/model.js";
import { packProject, unpackProject } from "../src/projectFile.js";
import { projectsMigrateStored } from "../src/panels/projects.js";
import { mergeProjects } from "../src/merge.js";

function cableProject(label = "Линия") {
  const made = model.addScheme(model.createProject({ name: "Трассы" }), { name: "Этаж", width: 1000, height: 500 });
  const point = (xMm, yMm) => ({ label, schemeId: made.scheme.id, position: { xMm, yMm, zRef: "floor", offsetMm: 0 } });
  return model.createRoutingLine(made.project, { label, system: "dali", source: point(0, 0), recipients: [point(3000, 4000)] }).project;
}

test("Трассы: переселение вложенных портов и всех концов/ролей не меняет адрес DALI 0", async () => {
  const before = cableProject();
  before.routingLines[0].settings = { address: 0, busOrder: ["2"] };
  before.routingCables[0].roles[0].coreMap = [{ role: "DA", from: { nodeId: "1", portId: "1" }, to: { nodeId: "2", portId: "2" } }];
  const moved = model.idsReplace(before, { routingNodes: { "1": "21", "2": "22" }, routingPorts: { "1": "31", "2": "32" }, routingSegments: { "1": "41" }, routingLines: { "1": "51" } }).project;
  assert.equal(moved.routingNodes[1].ports[0].id, "32");
  assert.equal(moved.routingCables[0].to.nodeId, "22");
  assert.equal(moved.routingCables[0].to.portId, "32");
  assert.equal(moved.routingCables[0].walk[0].segmentId, "41");
  assert.equal(moved.routingCables[0].roles[0].lineId, "51");
  assert.equal(moved.routingCables[0].roles[0].coreMap[0].from.portId, "31");
  assert.equal(moved.routingLines[0].source.portId, "31");
  assert.deepEqual(moved.routingLines[0].settings.busOrder, ["22"]);
  assert.equal(moved.routingLines[0].settings.address, 0);
  const packed = await packProject(moved, new Map());
  const opened = await unpackProject(packed);
  assert.deepEqual(opened.project.routingCables, moved.routingCables);
  assert.deepEqual(opened.project.routingNodes, moved.routingNodes);
  assert.equal(opened.project.formatVersion, 11);
  assert.deepEqual(projectsMigrateStored(moved).routingCables, moved.routingCables);
});

test("Трассы: слияние сохраняет два независимых графа вместе с портами, настройками и резервом", () => {
  const ours = cableProject("Наш кабель");
  const theirs = cableProject("Другой кабель");
  theirs.id = ours.id;
  theirs.key = ours.key;
  theirs.schemes = structuredClone(ours.schemes);
  theirs.routingCables[0].status = "reserve";
  delete theirs.routingCables[0].to.portId;
  theirs.routingLines[0].members = [];
  theirs.routingSettings = { floorDatums: [{ schemeId: "1", baseMm: 0, alignmentConfirmed: false, geometryStamp: "floor" }], allowancePercent: 0 };
  const merged = mergeProjects(ours, theirs, null, { winner: "ours" }).project;
  assert.equal(merged.routingCables.length, 2);
  assert.equal(merged.routingNodes.length, 4, "геометрическое совпадение не склеивает физические узлы");
  assert.equal(new Set(merged.routingNodes.flatMap(node => node.ports.map(port => port.id))).size, 4);
  for (const cable of merged.routingCables) {
    const to = merged.routingNodes.find(node => node.id === cable.to.nodeId);
    const from = merged.routingNodes.find(node => node.id === cable.from.nodeId);
    assert.ok(from.ports.some(port => port.id === cable.from.portId));
    if (cable.to.portId) assert.ok(to.ports.some(port => port.id === cable.to.portId));
    assert.equal(merged.routingLines.find(line => line.id === cable.roles[0].lineId).label, cable.label);
  }
  assert.equal(merged.routingCables.find(cable => cable.label === "Другой кабель").status, "reserve");
  assert.deepEqual(merged.routingSettings, theirs.routingSettings);
  assert.equal(merged.routingVersion, 1);
});

test("Трассы: обе трубы гасят отсутствующие цели, отчёт переписывает типизированные refs и снимок", async () => {
  const source = cableProject();
  source.routingReports = [{ id: "1", createdAt: "2026-12-03T00:00:00Z", kind: "geometry", inputStamp: "old", issuedState: "draft", inputSnapshot: { routingNodes: source.routingNodes, routingCables: source.routingCables }, results: { issues: [{ refs: [{ collection: "routingNodes", id: "2" }, { collection: "routingPorts", id: "2" }] }] } }];
  source.counters["#routingReports"] = 1;
  const moved = model.idsReplace(source, { routingNodes: { "2": "22" }, routingPorts: { "2": "32" } }).project;
  assert.equal(moved.routingReports[0].results.issues[0].refs[0].id, "22");
  assert.equal(moved.routingReports[0].results.issues[0].refs[1].id, "32");
  assert.equal(moved.routingReports[0].inputSnapshot.routingCables[0].to.portId, "32");
  const damaged = structuredClone(source);
  damaged.routingNodes.pop();
  for (const opened of [projectsMigrateStored(damaged), (await unpackProject(await packProject(damaged, new Map()))).project]) {
    assert.equal(opened.routingCables[0].to.nodeId, "0");
    assert.equal(opened.routingCables[0].to.portId, "0");
    assert.equal(opened.routingCables.length, 1);
    assert.equal(opened.routingVersion, 1);
  }
});


test("Трассы: одинаковые новые порты разных прежних узлов разводятся вместе со ссылками обеих копий", () => {
  const first = cableProject();
  const secondLine = { ...first.routingLines[0], label: "Вторая линия" };
  const secondCable = { ...first.routingCables[0], label: "Второй кабель", roles: [{ lineId: "2", coreMap: [] }] };
  delete secondLine.id;
  delete secondCable.id;
  const prepared = model.applyRoutingPatch(first, { put: { routingLines: [secondLine], routingCables: [secondCable] } });
  assert.deepEqual(prepared.problems, []);
  const base = prepared.project;
  const before = structuredClone(base);
  const branch = (nodeIndex, cableIndex, end) => {
    const node = base.routingNodes[nodeIndex];
    const endpoint = { nodeId: node.id, portId: "3" };
    const line = base.routingLines[cableIndex];
    const cable = { ...base.routingCables[cableIndex], [end]: endpoint };
    cable.roles = [{ lineId: line.id, coreMap: [{ role: "DA", from: cable.from, to: cable.to }] }];
    const result = model.applyRoutingPatch(base, { put: {
      routingNodes: [{ ...node, ports: [...node.ports, { id: "3", label: "Клемма", kind: "dali", signals: [] }] }],
      routingLines: [{ ...line, ...(end === "from" ? { source: endpoint } : { members: [endpoint] }) }],
      routingCables: [cable],
    } });
    assert.deepEqual(result.problems, []);
    return result.project;
  };
  const ours = branch(0, 0, "from");
  const theirs = branch(1, 1, "to");
  for (const winner of ["ours", "theirs"]) {
    const merged = mergeProjects(ours, theirs, base, { winner }).project;
    const portIds = merged.routingNodes.flatMap(node => node.ports.map(port => port.id));
    assert.equal(new Set(portIds).size, 4, winner + ": все четыре порта имеют свои номера");
    assert.equal(merged.counters["#routingPorts"], 4);
    const expected = winner === "ours" ? ["3", "4"] : ["4", "3"];
    for (const [index, end] of ["from", "to"].entries()) {
      const cable = merged.routingCables[index];
      const node = merged.routingNodes.find(item => item.id === cable[end].nodeId);
      assert.equal(cable[end].portId, expected[index]);
      assert.ok(node.ports.some(port => port.id === expected[index]));
      assert.equal(cable.roles[0].coreMap[0][end].portId, expected[index]);
      const lineEnd = index === 0 ? merged.routingLines[index].source : merged.routingLines[index].members[0];
      assert.equal(lineEnd.portId, expected[index]);
    }
    const next = model.applyRoutingPatch(merged, { put: { routingNodes: [{ ...merged.routingNodes[0], ports: [...merged.routingNodes[0].ports, { label: "Следующий", kind: "dali", signals: [] }] }] } });
    assert.equal(next.changed, true, winner + ": последующая команда работает");
    assert.deepEqual(next.problems, []);
    assert.equal(next.project.routingNodes[0].ports.at(-1).id, "5");
  }
  assert.deepEqual(base, before, "слияние и команды не меняют общего предка");
});
