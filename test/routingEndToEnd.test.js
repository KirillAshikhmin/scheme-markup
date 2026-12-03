import test from "node:test";
import assert from "node:assert/strict";
import { routingShareProjection } from "../src/viewLink.js";
import { buildRoutingOutputSnapshot } from "../src/routing/presentation.js";
import { quantityFixture } from "./routingSchedule.test.js";

test("issued projection contains the frozen public journal and omits the private passport fields", () => {
  const project=quantityFixture();
  project.routingCables[0].profileSnapshot.source.document="private passport 3324";
  const projection=routingShareProjection(project,{includeRouting:true});
  assert.doesNotMatch(JSON.stringify(projection),/private passport 3324|inputSnapshot|sourceVersions/);
  const issued=projection.routingReports[0];
  const journal=issued.results.outputTables?.find(table=>table.kind==="journal");
  assert.ok(journal,"публичный журнал использует числа выбранного снимка");
  assert.deepEqual(journal.rows[1].slice(0,3),["Резервный","Резерв",1.234]);
  const readonly=buildRoutingOutputSnapshot({...project,...projection},{readonly:true});
  assert.equal(readonly.schedule,null);
  assert.deepEqual(readonly.tables.find(table=>table.kind==="journal"),journal);
  assert.equal(readonly.view.checks.electrical.outputState,"notRun");
});
