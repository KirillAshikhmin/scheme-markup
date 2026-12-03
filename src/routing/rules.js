import { RU_RESIDENTIAL_RULE_SET } from "./ruleSets/ruResidential.js";

// Никаких сетевых обновлений при расчёте. Возвращаем копию: паспорт/потребитель
// не может изменить встроенный пакет для следующего вызова.
export function routingRuleSet(id = "ru-residential") {
  return id === RU_RESIDENTIAL_RULE_SET.id ? structuredClone(RU_RESIDENTIAL_RULE_SET) : null;
}

function matches(value, condition) {
  if (value == null || typeof value === "number" && !Number.isFinite(value)) return false;
  if (Array.isArray(condition)) return condition.includes(value);
  if (condition && typeof condition === "object") {
    if (typeof value !== "number") return false;
    return (condition.min == null || (condition.minExclusive ? value > condition.min : value >= condition.min))
      && (condition.max == null || (condition.maxExclusive ? value < condition.max : value <= condition.max));
  }
  return value === condition;
}

// status=value означает только найденную клетку при заявленных условиях.
// Это не статус электрической проверки цепи. null и прочерк не становятся 0.
export function lookupRoutingTable(tableId, query, ruleSet = RU_RESIDENTIAL_RULE_SET) {
  const table = ruleSet?.tables?.find(row => row.id === tableId);
  const source = ruleSet?.sources?.find(row => row.id === table?.sourceId) || null;
  const base = { tableId, ruleSetId: ruleSet?.id, ruleSetVersion: ruleSet?.version, source, clause: table?.clause || null, unit: table?.unit || null, value: null, missing: [], reason: null };
  const result = (status, changes = {}) => ({ ...base, status, ...changes });
  if (!table) return result("unsupported", { reason: "tableNotBundled" });
  const q = query && typeof query === "object" ? query : {};
  const missing = [...new Set([...table.keys, ...Object.keys(table.scope)])].filter(key => q[key] == null || typeof q[key] === "number" && !Number.isFinite(q[key]));
  if (missing.length) return result("incomplete", { missing, reason: "missingInput" });
  if (!Object.entries(table.scope).every(([key, condition]) => matches(q[key], condition))) return result("unsupported", { reason: "outsideScope" });
  const excluded = table.unsupported?.find(row => Object.entries(row.when).every(([key, condition]) => matches(q[key], condition)));
  if (excluded) return result("incomplete", { reason: excluded.reason, missing: [excluded.requiredInput], clause: excluded.clause });
  const rows = table.rows.filter(row => table.keys.every(key => matches(q[key], row[key])));
  if (rows.length !== 1) return result("unsupported", { reason: rows.length ? "ambiguousRow" : "rowNotBundled" });
  const row = rows[0];
  const needed = Object.keys(row.requires || {}).filter(key => q[key] == null);
  if (needed.length) return result("incomplete", { reason: "missingInput", missing: needed });
  if (!Object.entries(row.requires || {}).every(([key, condition]) => matches(q[key], condition))) return result("unsupported", { reason: "outsideRowScope" });
  if (row.value == null) return result("unsupported", { reason: "sourceDash" });
  return result("value", { value: structuredClone(row.value), row: Object.fromEntries(table.keys.map(key => [key, q[key]])), assumptions: structuredClone(table.scope) });
}

// Один формат доказательства для AC и следующих расчётных модулей.
// Число из lookup не превращается в успех: caller задаёт применимость и сравнение.
export function routingCalculationCheck(ruleSet, ruleId, detail = {}) {
  const rule=ruleSet?.rules?.find(row=>row.id===ruleId);
  const sources=(rule?.sourceIds||[]).map(id=>ruleSet.sources.find(row=>row.id===id)).filter(Boolean);
  const check={ruleId,source:sources[0]||null,sources,version:ruleSet?.version||null,clauses:rule?.clauses||[],formula:rule?.formula||null,
    inputs:[],refs:[],applicability:'applicable',limit:null,value:null,unit:null,status:'incomplete',reason:'missingInput',missing:[],...detail};
  if(!rule){check.status='incomplete';check.reason='ruleNotBundled';check.missing=[...check.missing,'ruleSet.'+ruleId];}
  const json=value=>value===undefined||typeof value==='number'&&!Number.isFinite(value)?null:Array.isArray(value)?value.map(json):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key,json(item)])):value;
  return json(check);
}
