import test from "node:test";
import assert from "node:assert/strict";
import { buildElectricalReport } from "../src/routing/calculations.js";
import { buildRoutingOutputSnapshot } from "../src/routing/presentation.js";
import { routingOutputCsv } from "../src/routing/outputCsv.js";
import { quantityFixture } from "./routingSchedule.test.js";

test("changing installed allowance stales a saved report without altering a selected export", () => {
  const p=quantityFixture();
  const original=buildElectricalReport(p,{lineIds:[p.routingLines[0].id]},undefined,{createdAt:"2026-12-03T01:00:00Z"});
  p.routingReports=[{id:"1",...original}];
  const snapshot=buildRoutingOutputSnapshot(p);
  const csv=snapshot.tables.map(routingOutputCsv);
  assert.ok(snapshot.tables.find(table=>table.kind==="calculation").rows.length>0);
  const changed=structuredClone(p);
  changed.routingCables[0].allowance.startAllowanceMm=400;
  const newer=buildRoutingOutputSnapshot(changed);
  assert.equal(newer.view.checks.electrical.outputState,"stale");
  assert.deepEqual(newer.tables.find(table=>table.kind==="calculation").rows,[]);
  assert.deepEqual(snapshot.tables.map(routingOutputCsv),csv);
  assert.equal(newer.schedule.cables[0].installedM,1.784);
  assert.equal(snapshot.schedule.cables[0].installedM,1.484);
  assert.equal(buildRoutingOutputSnapshot(p).view.checks.electrical.outputState,snapshot.view.checks.electrical.outputState);
});
