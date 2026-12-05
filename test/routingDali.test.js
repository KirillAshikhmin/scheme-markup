import test from "node:test";
import assert from "node:assert/strict";
import * as checks from "../src/routing/checks.js";

test("DALI uses independent address spaces, including address 0, and counts only active current", () => {
  const source = { nodeId: "1", portId: "1" };
  const members = [
    { nodeId: "2", portId: "2", dali: { currentMa: 6, passport: "Fixture", units: [{ kind: "gear", address: 0 }] } },
    { nodeId: "3", portId: "3", dali: { currentMa: 6, passport: "Fixture", units: [{ kind: "device", address: 0, instances: [{ number: 0 }, { number: 1 }] }] } },
  ];
  const project = {
    routingNodes: [source, ...members].map(point => ({ id: point.nodeId, ports: [{ id: point.portId, kind: "dali" }] })),
    routingLines: [{ id: "1", label: "DALI", system: "dali", source, members, settings: { dali: { supply: { kind: "integrated", guaranteedMa: 10, maximumMa: 10, source: "Fixture" } } } }],
    routingCables: members.map((to, i) => ({ id: String(i + 1), from: source, to, status: "connected", roles: [{ lineId: "1", coreMap: [] }] })),
  };
  const issues = () => checks.validateRouting?.(project, { geometry: { problems: [] }, cableLength: () => 100 }) || [];
  assert.equal(issues().some(issue => issue.code === "dali.duplicateAddress"), false);
  assert.equal(issues().find(issue => issue.code === "dali.current")?.evidence.currentMa, 12);
  members[1].dali.units[0] = { kind: "gear", address: 0 };
  assert.equal(issues().find(issue => issue.code === "dali.duplicateAddress")?.refs.filter(ref => ref.collection === "routingPorts").length, 2);
  project.routingCables[1].status = "reserve";
  assert.equal(issues().some(issue => ["dali.current", "dali.duplicateAddress"].includes(issue.code)), false);
  delete members[0].dali.currentMa;
  assert.equal(issues().find(issue => issue.code === "dali.current")?.severity, "incomplete");
});

test("coincident gateway ports and equal addresses stay separate, only identical port references conflict", () => {
  const endpoints = [{ nodeId: "1", portId: "1" }, { nodeId: "1", portId: "2" }, { nodeId: "2", portId: "3" }, { nodeId: "3", portId: "4" }];
  const member = endpoint => ({ ...endpoint, dali: { units: [{ kind: "gear", address: 0 }], currentMa: 0, passport: "Fixture" } });
  const node = (id, ports) => ({ id, position: { xMm: 0, yMm: 0 }, ports: ports.map(id => ({ id, kind: "dali" })) });
  const line = (id, source, to) => ({ id, label: id, system: "dali", source, members: [member(to)], settings: {} });
  const routingLines = [line("1", endpoints[0], endpoints[2]), line("2", endpoints[1], endpoints[3])];
  const project = {
    routingLines, routingNodes: [node("1", ["1", "2"]), node("2", ["3"]), node("3", ["4"])],
    routingCables: routingLines.map(({ id, source, members }) => ({ id, from: source, to: members[0], status: "connected", roles: [{ lineId: id, coreMap: [] }] })),
  };
  const issues = () => checks.validateRouting(project, { geometry: { problems: [] }, cableLength: () => 100 });
  assert.equal(issues().filter(issue => ["dali.duplicateAddress", "dali.duplicatePort", "dali.disconnected"].includes(issue.code)).length, 0);
  routingLines[1].source = endpoints[0];
  assert.equal(issues().filter(issue => issue.code === "dali.duplicatePort").length, 2);
  assert.equal(issues().filter(issue => issue.code === "dali.disconnected").length, 1);
});

test("DALI: паспортная дистанция между крайними приборами проверяется отдельно, сумма ветвей — только по паспорту", () => {
  const source = { nodeId: "1", portId: "1" }, mid = { nodeId: "2", portId: "2" }, end = { nodeId: "3", portId: "3" };
  const node = (id, port) => ({ id, ports: [{ id: port, kind: "dali" }] });
  const cable = (id, from, to) => ({ id, from, to, status: "connected", roles: [{ lineId: "1", coreMap: [] }],
    allowance: { startAllowanceMm: 0, endAllowanceMm: 0, otherInstalledAllowanceMm: 0 },
    profileSnapshot: { data: { passport: "WB-DALI3", adjacentPair: true, crossSectionMm2: 1.5 }, source: { document: "WB-DALI3", status: "verified" } } });
  const line = { id: "1", label: "DALI", system: "dali", topology: "chain", source,
    members: [{ ...mid, dali: { currentMa: 1, passport: "P", units: [{ kind: "gear", address: 0 }] } }, { ...end, dali: { currentMa: 1, passport: "P", units: [{ kind: "gear", address: 1 }] } }],
    settings: { dali: { limits: { passport: "WB-DALI3", maxPathMm: 300000, maxGear: 64, maxDevices: 64, topologies: ["chain"] },
      supply: { kind: "integrated", source: "WB-DALI3", guaranteedMa: 200, maximumMa: 200 } } } };
  const project = { routingNodes: [node("1", "1"), node("2", "2"), node("3", "3")], routingLines: [line],
    routingCables: [cable("1", source, mid), cable("2", mid, end)] };
  let cableLength = () => 150000;
  const issues = () => checks.validateRouting(project, { geometry: { problems: [] }, cableLength });
  assert.equal(issues().some(issue => issue.code === "dali.length"), false, "300 м между крайними приборами при паспортном пределе 300 м — не incomplete");
  assert.equal(issues().some(issue => issue.code === "dali.lengthLimit"), false);
  line.settings.dali.limits.maxTotalMm = 200000;
  assert.ok(issues().some(issue => issue.code === "dali.lengthLimit"), "сумма ветвей проверяется, когда паспорт называет её пределом");
  delete line.settings.dali.limits.maxTotalMm;
  cableLength = () => 200000;
  assert.ok(issues().some(issue => issue.code === "dali.lengthLimit"), "расстояние между крайними точками превышено");
  delete line.settings.dali.limits.maxPathMm;
  assert.ok(issues().some(issue => issue.code === "dali.length"), "без паспортного предела расстояния проверка неполна");
});
