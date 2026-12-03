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
    if(c.expectedMissing) assert.deepEqual(actual.missing,c.expectedMissing,c.id+" missing");
    assert.ok(actual.source && actual.clause,c.id);
  }
});

// Эталон из ГОСТ Р 50571.5.52-2011, B.52.5, PDF38/стр.33: Al240, графа3/A2.
test("T08 F1: B.52.5 Al 240 мм² A2 даёт 273 А", () => {
  const actual=rules.lookupRoutingTable("ampacityXlpe3",{material:"Al",sectionMm2:240,method:"A2",continuousDuty:true,frequencyHz:50,installationConfirmed:true,conductorShapeConfirmed:true});
  assert.equal(actual.status,"value");
  assert.equal(actual.unit,"A");
  assert.equal(actual.value,273);
});

// Таблица54.2, PDF13/стр.9: заголовки обоих сечений указывают Cu.
test("T08 F2: ступени PE требуют подтверждённые Cu/Cu, Cu25 даёт PE16", () => {
  const query={phaseSectionMm2:25,sameMaterial:true,role:"PE",inCableOrCommonEnclosure:true};
  const materials=[{}, {material:null,peMaterial:"Cu"}, {material:"Cu",peMaterial:null}, {material:"Al",peMaterial:"Al"}, {material:"Steel",peMaterial:"Steel"}, {material:"Cu",peMaterial:"Al"}, {material:"Cu",peMaterial:"Cu"}];
  const results=materials.map(item=>rules.lookupRoutingTable("protectiveSection",{...query,...item}));
  assert.deepEqual(results.map(item=>item.status),["incomplete","incomplete","incomplete","unsupported","unsupported","unsupported","value"]);
  assert.deepEqual(results.slice(0,3).map(item=>item.missing),[["material","peMaterial"],["material"],["peMaterial"]]);
  assert.ok(results.slice(0,6).every(item=>item.value===null));
  assert.deepEqual(results[6].value,{factor:0,minimumMm2:16});
  assert.equal(Math.max(results[6].value.factor*25,results[6].value.minimumMm2),16);
});
