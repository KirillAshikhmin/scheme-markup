import test from "node:test";
import assert from "node:assert/strict";
import { validateRouting } from "../src/routing/checks.js";

test("Modbus rejects broadcast and out-of-range device addresses and checks electrical loading separately", () => {
  const serial = { baud: 19200, parity: "none", dataBits: 8, stopBits: 1 };
  const source = { nodeId: "1", portId: "1" };
  const members = [0, 247, 247, 248].map((address, index) => ({
    nodeId: String(index + 2), portId: String(index + 2), modbus: { address, serial },
  }));
  const points = [source, ...members];
  const project = {
    routingNodes: points.map(point => ({ id: point.nodeId, ports: [{ id: point.portId, kind: "modbusRtu" }] })),
    routingLines: [{ id: "1", system: "modbusRtu", source, members, settings: { modbus: {
      serial, segments: [{ points: points.map(({ nodeId, portId }) => ({ nodeId, portId, terminated: false })) }],
    } } }],
    routingCables: points.slice(1).map((to, index) => ({ id: String(index + 1), from: points[index], to, status: "connected", roles: [{ lineId: "1", coreMap: [] }] })),
  };
  const issues = validateRouting(project, { geometry: { problems: [] }, cableLength: () => 500 });
  assert.deepEqual(issues.filter(issue => issue.code === "modbus.invalidAddress").map(issue => issue.evidence.address), [0, 248]);
  assert.equal(issues.find(issue => issue.code === "modbus.duplicateAddress")?.evidence.address, "247");
  assert.equal(issues.find(issue => issue.code === "modbus.serialFormat")?.severity, "error");
  assert.equal(issues.find(issue => issue.code === "modbus.termination")?.severity, "error");
  assert.equal(issues.find(issue => issue.code === "modbus.unitLoad")?.severity, "incomplete");
});

test("nested bus assignments move through remap, independent merge and both open paths", async () => {
  const model = await import("../src/model.js");
  const { packProject, unpackProject } = await import("../src/projectFile.js");
  const { projectsMigrateStored } = await import("../src/panels/projects.js");
  const { mergeProjects } = await import("../src/merge.js");
  const floor = model.addScheme(model.createProject(), { name: "Floor", width: 100, height: 100 }).project;
  const base = model.addEquipment(floor, { name: "Interface" }).project;
  function fixture(label) {
    const endpoint = (label, xMm) => ({ label, schemeId: base.schemes[0].id, position: { xMm, yMm: 0, zRef: "absolute", offsetMm: 0 } });
    const made = model.createRoutingLine(base, { label, system: "dali", source: endpoint("Controller", 0), recipients: [endpoint("Driver", 1000)] }).project;
    const [line] = made.routingLines;
    const [end] = line.members;
    const member = { ...end, dali: { units: [{ kind: "gear", address: 0 }] } };
    const result = model.applyRoutingPatch(made, {
      put: {
        routingProfiles: [{ id: "1", label: "Bus", family: "busInterface", revision: 1, data: {} }],
        routingLines: [
          { ...line, members: [member], settings: { dali: { supply: { kind: "external", endpoint: end }, profileSnapshot: { id: "1", equipmentId: "1" } } } },
          { ...line, id: "2", label: label + " RTU", system: "modbusRtu", settings: { modbus: {
            profileSnapshot: { id: "1", equipmentId: "1" },
            segments: [{ points: [{ ...line.source, tap: end }, end] }],
            repeaters: [{ from: line.source, to: end }],
          } } },
        ],
      },
    });
    assert.deepEqual(result.problems, []);
    return result.project;
  }
  function assertRefs(project, prefix, source, end, profile, equipmentId) {
    const dali = project.routingLines.find(line => line.label === prefix);
    const modbus = project.routingLines.find(line => line.label === prefix + " RTU").settings.modbus;
    assert.deepEqual(dali.settings.dali.supply.endpoint, end);
    assert.equal(dali.settings.dali.profileSnapshot.id, profile);
    assert.equal(dali.members[0].dali.units[0].address, 0);
    assert.equal(modbus.profileSnapshot.id, profile);
    assert.equal(dali.settings.dali.profileSnapshot.equipmentId, equipmentId);
    assert.equal(modbus.profileSnapshot.equipmentId, equipmentId);
    assert.deepEqual(modbus.segments[0].points, [{ ...source, tap: end }, end]);
    assert.deepEqual(modbus.repeaters, [{ from: source, to: end }]);
  }
  const right = fixture("Right");
  const moved = model.idsReplace(right, { routingNodes: { "1": "21", "2": "22" }, routingPorts: { "1": "31", "2": "32" }, routingProfiles: { "1": "41" }, equipment: { "1": "51" } }).project;
  for (const project of [moved, projectsMigrateStored(moved), (await unpackProject(await packProject(moved, new Map()))).project]) {
    assertRefs(project, "Right", { nodeId: "21", portId: "31" }, { nodeId: "22", portId: "32" }, "41", "51");
  }
  const merged = mergeProjects(fixture("Left"), right, null, { winner: "ours" }).project;
  const line = merged.routingLines.find(line => line.label === "Right");
  assert.notEqual(line.source.portId, "1");
  assertRefs(merged, "Right", line.source, { nodeId: line.members[0].nodeId, portId: line.members[0].portId }, line.settings.dali.profileSnapshot.id, "1");
  const lost = { ...moved, routingNodes: moved.routingNodes.slice(0, 1) };
  for (const project of [projectsMigrateStored(lost), (await unpackProject(await packProject(lost, new Map()))).project]) {
    assertRefs(project, "Right", { nodeId: "21", portId: "31" }, { nodeId: "0", portId: "0" }, "41", "51");
  }
});
