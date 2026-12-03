import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const rules = await import("../src/routing/rules.js").catch(error => { if (error.code === "ERR_MODULE_NOT_FOUND") return {}; throw error; });
test("T08: полный локальный пакет содержит проверенные категории методики, источники и независимые эталоны", async () => {
  assert.equal(typeof rules.routingRuleSet, "function", "отсутствует дверь проверенного пакета правил");
  const set = rules.routingRuleSet();
  for (const id of ["ampacity","installation","grouping","temperature","neutral","PE","overload","shortCircuit","breakingCapacity","faultProtection","rcdApplicability","disconnection","voltageDrop","dali","rs485","led","supply","load","resistance","minimumSection"]) {
    const row=set.rules.find(item=>item.id===id);
    assert.ok(row, id); assert.equal(row.verifiedOn,"2026-12-03");
    assert.ok(row.clauses.length && row.inputs.length && row.scope && row.unknown && row.example && row.units);
    for (const sourceId of row.sourceIds) assert.ok(set.sources.some(source=>source.id===sourceId && source.url && source.version),sourceId);
  }
  const fixtures=JSON.parse(await readFile(new URL("fixtures/routing/ruleCases.json",import.meta.url),"utf8"));
  assert.ok(set.tables.length>=12);
  for(const table of set.tables) {
    assert.equal(table.verifiedOn,"2026-12-03",table.id);
    assert.ok(table.rows.length && table.clause && table.keys.length && table.unit && table.scope,table.id);
    assert.ok(fixtures.some(c=>c.tableId===table.id && c.expectedStatus==="value"),table.id);
    assert.ok(fixtures.some(c=>c.tableId===table.id && c.expectedStatus!=="value"),table.id+" boundary");
  }
  for(const c of fixtures) {
    const actual=rules.lookupRoutingTable(c.tableId,c.query,set);
    assert.equal(actual.status,c.expectedStatus,c.id);
    if(c.expectedStatus==="value") assert.deepEqual(actual.value,c.expected,c.id);
    else assert.equal(actual.value,null,c.id);
    assert.ok(actual.source && actual.clause,c.id);
  }
});
