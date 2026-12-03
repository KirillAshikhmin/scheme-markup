import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, createProject, createRoutingLine } from "../src/model.js";
import * as connections from "../src/routing/connections.js";
import { buildRoutingGeometry, routingCablePath } from "../src/routing/geometry.js";

test("shared DALI and supply keeps one physical cable and its length", () => {
  const project = addScheme(createProject(), { name: "Floor", width: 100, height: 100 }).project;
  const endpoint = (label, xMm) => ({ label, schemeId: project.schemes[0].id, position: { xMm, yMm: 0, zRef: "absolute", offsetMm: 0 } });
  const made = createRoutingLine(project, { label: "DALI", system: "dali", source: endpoint("Controller", 0), recipients: [endpoint("Driver", 12000)] }).project;
  const cable = made.routingCables[0];
  const beforeLength = routingCablePath(made, cable.id, buildRoutingGeometry(made)).lengthMm;
  const options = { mode: "shared", powerLabel: "Driver supply", insulation: true, construction: true, equipment: true, passport: "Fixture cable and device documentation", daliCores: ["1", "2"], powerCores: { phase: "3", neutral: "4", earth: "5" } };
  const invalid = connections.updateDaliCableMode?.(made, cable.id, { ...options, equipment: false });
  assert.equal(invalid?.changed, false);
  const shared = connections.updateDaliCableMode?.(made, cable.id, options);
  assert.equal(shared?.changed, true);
  const after = shared.project;
  assert.equal(after.routingCables.length, 1);
  assert.equal(after.routingCables[0].roles.length, 2);
  assert.equal(beforeLength, 12000);
  assert.equal(routingCablePath(after, cable.id).lengthMm, beforeLength);
  assert.deepEqual(after.routingCables[0].walk, cable.walk);
  assert.deepEqual(after.routingCables[0].roles.map(role => role.coreMap.map(core => core.core)), [["1", "2"], ["3", "4", "5"]]);
  const separate = connections.updateDaliCableMode(after, cable.id, { mode: "separate" });
  assert.equal(separate.project.routingCables[0].roles.length, 1);
  assert.equal(separate.project.routingLines.length, 1);
});
