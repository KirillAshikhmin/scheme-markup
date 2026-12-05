import { routingIssue } from "./model.js";
import { routingTerminalRecordValid } from "./terminalData.js";

const terminalNonblank = value => typeof value === "string" && !!value.trim();
const terminalRef = (collection, id) => ({ collection, id });
const terminalUniqueRefs = refs => [...new Map(refs.map(ref => [ref.collection + ":" + ref.id, ref])).values()];
const terminalCoreName = value => terminalNonblank(value) ? value.trim().toLowerCase() : null;

export function routingContactKey(end) {
  return JSON.stringify([end?.nodeId ?? null, end?.portId ?? null, end?.signal ?? null]);
}
function terminalProblem(code, field, refs = [], severity = "error", contactKeys = []) {
  const unique = terminalUniqueRefs(refs);
  const ordered = [...unique].sort((a, b) => a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id));
  const owner = ordered.find(ref => ref.collection === "routingTerminals") || ordered.find(ref => ref.collection === "routingCables") || ordered[0];
  return { ...routingIssue(code, field, unique), ...(owner ? { key: owner.collection + ":" + owner.id + ":" + code } : {}), severity, scope: "topology", contactKeys: [...new Set(contactKeys)] };
}
function terminalFunctionClass(value, classic = false) {
  if (!terminalNonblank(value)) return null;
  if (value === "common") return classic ? "phase" : "common";
  return ({ L: "phase", phase: "phase", switchedPhase: "phase", switched: "phase", N: "neutral", PE: "earth", "+": "positive", "-": "negative", L1: "phase1", L2: "phase2", L3: "phase3" })[value] || value;
}
function terminalPort(project, end) {
  const nodes = (project.routingNodes || []).filter(node => node.id === end?.nodeId);
  const ports = nodes.length === 1 ? (nodes[0].ports || []).filter(port => port.id === end?.portId) : [];
  return ports.length === 1 ? { node: nodes[0], port: ports[0] } : null;
}
function terminalRecordProblems(project, record) {
  const ref = terminalRef("routingTerminals", record?.id || "0");
  if (!routingTerminalRecordValid(record)) return [terminalProblem("terminalInput", "routingTerminals." + (record?.id || "0"), [ref])];
  const nodes = (project.routingNodes || []).filter(node => node.id === record.nodeId);
  if (nodes.length !== 1 || nodes[0].kind !== "junction") return [terminalProblem("terminalReference", "routingTerminals." + record.id + ".nodeId", [ref, terminalRef("routingNodes", record.nodeId)])];
  const issues = [];
  for (const contact of record.contacts) {
    const end = { nodeId: record.nodeId, ...contact }, target = terminalPort(project, end), key = routingContactKey(end);
    if (!target) issues.push(terminalProblem("terminalReference", "routingTerminals." + record.id + ".contacts", [ref, terminalRef("routingPorts", contact.portId)], "error", [key]));
    else if ((target.port.signals || []).filter(row => row.signal === contact.signal).length !== 1) issues.push(terminalProblem("terminalSignalMissing", "routingTerminals." + record.id + ".contacts", [ref, terminalRef("routingPorts", contact.portId)], "incomplete", [key]));
  }
  return issues;
}

// Terminal contacts are equivalent vertices. Wires remain physical edges, so a
// three-contact terminal cannot invent a triangle or an extra cable length.
// Граф на время одной длинной работы: объект в этой области не меняется, а
// спрашивают его десятки раз (отчёты по каждому кабелю). Вне области граф
// строится заново — тесты и правки меняют объект на месте.
let routingContactGraphScope = null;
export function routingContactGraphWithin(project, run) {
  const previous = routingContactGraphScope;
  routingContactGraphScope = { project, graph: routingContactGraph(project) };
  try {
    return run();
  } finally {
    routingContactGraphScope = previous;
  }
}

export function routingContactGraph(project) {
  if (routingContactGraphScope && project === routingContactGraphScope.project) return routingContactGraphScope.graph;
  const contacts = new Map(); const parents = new Map(); const terminalLinks = new Map(); const problems = []; const wires = []; const adjacency = new Map();
  const lines = new Map((project.routingLines || []).map(line => [line.id, line]));
  const find = key => { let root = key; while (parents.get(root) !== root) root = parents.get(root); let current = key; while (current !== root) { const next = parents.get(current); parents.set(current, root); current = next; } return root; };
  const unite = (a, b) => { a = find(a); b = find(b); if (a !== b) parents.set(a < b ? b : a, a < b ? a : b); };
  for (const node of project.routingNodes || []) for (const port of node.ports || []) for (const row of port.signals || []) {
    if (!terminalNonblank(row?.signal)) { problems.push(terminalProblem("terminalInput", "routingPorts." + port.id + ".signals", [terminalRef("routingPorts", port.id)])); continue; }
    const contact = { nodeId: node.id, portId: port.id, signal: row.signal, ...(row.purpose != null ? { purpose: row.purpose } : {}) }, key = routingContactKey(contact);
    if (contacts.has(key)) problems.push(terminalProblem("terminalContactConflict", "routingPorts." + port.id, [terminalRef("routingNodes", node.id), terminalRef("routingPorts", port.id)], "error", [key]));
    else { contacts.set(key, contact); parents.set(key, key); }
  }
  for(const node of project.routingNodes||[])for(const port of node.ports||[]){
    if(port.requiredSignals==null)continue;
    if(!Array.isArray(port.requiredSignals)){problems.push(terminalProblem("terminalInput","routingPorts."+port.id+".requiredSignals",[terminalRef("routingPorts",port.id)]));continue;}
    for(const signal of port.requiredSignals)if((port.signals||[]).filter(row=>row.signal===signal).length!==1){
      problems.push(terminalProblem("terminalSignalMissing","routingPorts."+port.id+".requiredSignals",[terminalRef("routingNodes",node.id),terminalRef("routingPorts",port.id)],"incomplete",[routingContactKey({nodeId:node.id,portId:port.id,signal})]));
    }
  }
  const records = []; const uses = new Map(); const terminalIds = new Set();
  for (const record of project.routingTerminals || []) {
    const issues = terminalRecordProblems(project, record); problems.push(...issues);
    if (issues.length) continue;
    if (terminalIds.has(record.id)) problems.push(terminalProblem("terminalInput", "routingTerminals." + record.id, [terminalRef("routingTerminals", record.id)]));
    terminalIds.add(record.id);
    const keys = record.contacts.map(contact => routingContactKey({ nodeId: record.nodeId, ...contact })); records.push({ record, keys });
    for (const key of keys) { if (!uses.has(key)) uses.set(key, []); uses.get(key).push(record); }
  }
  for (const { record, keys } of records) {
    const overlapping = keys.filter(key => uses.get(key).length > 1);
    if (overlapping.length) { problems.push(terminalProblem("terminalOverlap", "routingTerminals." + record.id, overlapping.flatMap(key => uses.get(key).map(t => terminalRef("routingTerminals", t.id))), "error", keys)); continue; }
    for (const key of keys.slice(1)) {
      unite(keys[0], key);
      for (const [a, b] of [[keys[0], key], [key, keys[0]]]) { if (!terminalLinks.has(a)) terminalLinks.set(a, []); terminalLinks.get(a).push({ to: b, terminalId: record.id }); }
    }
  }
  for (const cable of project.routingCables || []) {
    if (cable.status !== "connected") continue;
    const entries = (cable.roles || []).flatMap(role => (role.coreMap || []).map((mapping, coreIndex) => ({ role, mapping, coreIndex }))).filter(entry => {
      if (entry.mapping && typeof entry.mapping === "object" && !Array.isArray(entry.mapping)) return true;
      problems.push(terminalProblem("terminalInput", "routingCables." + cable.id + ".coreMap." + entry.coreIndex, [terminalRef("routingCables", cable.id), terminalRef("routingLines", entry.role.lineId)])); return false;
    });
    const names = new Map();
    for (const entry of entries) { const key = terminalCoreName(entry.mapping.core); if (key) { if (!names.has(key)) names.set(key, []); names.get(key).push(entry); } }
    for (const role of cable.roles || []) {
      const refs = [terminalRef("routingCables", cable.id), terminalRef("routingLines", role.lineId)];
      if (!lines.has(role.lineId) || cable.roles.filter(row => row.lineId === role.lineId).length !== 1) { problems.push(terminalProblem("terminalRole", "routingCables." + cable.id + ".roles", refs)); continue; }
      if (cable.status === "connected" && !role.coreMap?.length) problems.push(terminalProblem("terminalCoreMapMissing", "routingCables." + cable.id + ".coreMap", refs, "incomplete"));
    }
    for (const { role, mapping, coreIndex } of entries) {
      const keys = [routingContactKey(mapping.from), routingContactKey(mapping.to)], refs = [terminalRef("routingCables", cable.id), terminalRef("routingLines", role.lineId)];
      const field = "routingCables." + cable.id + ".roles." + role.lineId + ".coreMap." + coreIndex;
      if (!lines.has(role.lineId) || cable.roles.filter(row => row.lineId === role.lineId).length !== 1) continue;
      const name = terminalCoreName(mapping.core), passport = cable.profileSnapshot?.data?.cores;
      if (name && (names.get(name).length !== 1 || Array.isArray(passport) && passport.filter(core => core.label === mapping.core).length !== 1)) { problems.push(terminalProblem("terminalCoreConflict", field, refs, "error", keys)); continue; }
      if (["from", "to"].some(side => mapping[side]?.nodeId !== cable[side]?.nodeId || !terminalPort(project, mapping[side]))) { problems.push(terminalProblem("terminalReference", field, refs, "error", keys)); continue; }
      if (keys.some(key => !contacts.has(key))) { if (cable.status === "connected") problems.push(terminalProblem("terminalSignalMissing", field, refs, "incomplete", keys)); continue; }
      if (cable.status !== "connected") continue;
      if (!name) problems.push(terminalProblem("terminalCoreMissing", field, refs, "incomplete", keys));
      if (!terminalNonblank(mapping.function)) problems.push(terminalProblem("terminalFunctionMissing", field, refs, "incomplete", keys));
      wires.push({ id: JSON.stringify([cable.id, role.lineId, coreIndex]), cableId: cable.id, lineId: role.lineId, core: mapping.core ?? null, coreIndex, function: mapping.function ?? null,
        from: { nodeId: mapping.from.nodeId, portId: mapping.from.portId, signal: mapping.from.signal }, to: { nodeId: mapping.to.nodeId, portId: mapping.to.portId, signal: mapping.to.signal }, fromKey: keys[0], toKey: keys[1] });
    }
  }
  const representatives = new Map([...contacts.keys()].map(key => [key, find(key)]));
  for (const root of new Set(representatives.values())) adjacency.set(root, []);
  for (const wire of wires) {
    wire.fromRoot = representatives.get(wire.fromKey); wire.toRoot = representatives.get(wire.toKey);
    adjacency.get(wire.fromRoot).push({ to: wire.toRoot, wire }); adjacency.get(wire.toRoot).push({ to: wire.fromRoot, wire });
  }
  const componentByContact = new Map(), components = [];
  for (const root of adjacency.keys()) {
    if (componentByContact.has(root)) continue;
    const roots = new Set(), queue = [root];
    for (const next of queue) { if (roots.has(next)) continue; roots.add(next); componentByContact.set(next, root); for (const edge of adjacency.get(next) || []) if (!roots.has(edge.to)) queue.push(edge.to); }
    const keys = [...contacts.keys()].filter(key => roots.has(representatives.get(key)));
    for (const key of keys) componentByContact.set(key, root);
    const componentWires = wires.filter(wire => roots.has(wire.fromRoot));
    const refs = terminalUniqueRefs([...componentWires.flatMap(wire => [terminalRef("routingCables", wire.cableId), terminalRef("routingLines", wire.lineId)]), ...keys.map(key => terminalRef("routingPorts", contacts.get(key).portId)), ...records.filter(t => t.keys.some(key => keys.includes(key))).map(t => terminalRef("routingTerminals", t.record.id))]);
    const classicWire = wire => lines.get(wire.lineId)?.system === "power" && lines.get(wire.lineId)?.topology === "classic";
    const purposes = new Set([...keys.map(key => terminalFunctionClass(contacts.get(key).purpose, componentWires.some(wire => classicWire(wire) && [wire.fromKey, wire.toKey].includes(key)))), ...componentWires.map(wire => terminalFunctionClass(wire.function, classicWire(wire)))].filter(Boolean));
    if (purposes.size > 1) problems.push(terminalProblem("terminalFunctionConflict", "contacts." + root, refs, "error", keys));
    const sources = [];
    for (const line of lines.values()) for (const key of keys) { const contact = contacts.get(key); if (line.source?.nodeId === contact.nodeId && line.source?.portId === contact.portId) sources.push({ lineId: line.id, contact }); }
    if (![...purposes].some(purpose => ["neutral", "earth"].includes(purpose)) && new Set(sources.map(source => routingContactKey(source.contact))).size > 1 && new Set(sources.map(source => source.lineId)).size > 1) problems.push(terminalProblem("terminalSourceConflict", "contacts." + root, [...refs, ...sources.map(source => terminalRef("routingLines", source.lineId))], "error", keys));
    components.push({ root, keys, wires: componentWires, sources });
  }
  return { contacts, representatives, adjacency, wires, terminalLinks, componentByContact, components, problems };
}
export function routingTerminalProblems(project) { return routingContactGraph(project).problems; }

function terminalContactLine(project,lineId){
  const line=(project.routingLines||[]).find(row=>row.id===lineId);
  return {...structuredClone(line),settings:{...structuredClone(line.settings||{}),contactModelVersion:1}};
}
function terminalFailed(code, field, refs = []) { return { patch: null, problems: [terminalProblem(code, field, refs)] }; }
function terminalPatched(project, patch) {
  const result = { ...project };
  for (const [collection, rows] of Object.entries(patch.put || {})) result[collection] = [...(project[collection] || []).filter(old => !rows.some(row => row.id === old.id)), ...rows];
  return result;
}
function terminalPreflight(project, patch) {
  const stamp = issue => JSON.stringify([issue.key, [...issue.refs].map(ref => ref.collection + ":" + ref.id).sort(), [...(issue.contactKeys || [])].sort()]);
  const old = new Set(routingTerminalProblems(project).filter(issue => issue.severity === "error").map(stamp));
  const problems = routingTerminalProblems(terminalPatched(project, patch)).filter(issue => issue.severity === "error" && !old.has(stamp(issue)));
  return problems.length ? { patch: null, problems } : { patch, problems: [] };
}
export function routingTerminalPatch(project, input) {
  const problems = terminalRecordProblems(project, input);
  if (problems.length) return { patch: null, problems };
  return terminalPreflight(project, { put: { routingTerminals: [structuredClone(input)] } });
}
function terminalCableSelection(project, input) {
  const cable = (project.routingCables || []).find(c => c.id === input?.cableId), roles = (cable?.roles || []).filter(role => role.lineId === input?.lineId);
  return cable && roles.length === 1 && (project.routingLines || []).some(line => line.id === input.lineId) ? { cable, role: roles[0] } : null;
}
export function routingCableCorePatch(project, input) {
  const selected = terminalCableSelection(project, input);
  const fail = code => terminalFailed(code, "routingCables." + (input?.cableId || "0") + ".coreMap", [terminalRef("routingCables", input?.cableId || "0")]);
  if (!selected) return fail("terminalRole");
  if (!terminalNonblank(input.core) || !terminalNonblank(input.function)) return fail("terminalInput");
  const { cable, role } = selected, name = terminalCoreName(input.core), matches = role.coreMap.filter(core => terminalCoreName(core.core) === name), passport = cable.profileSnapshot?.data?.cores;
  if (matches.length > 1 || cable.roles.some(other => other !== role && other.coreMap.some(core => terminalCoreName(core.core) === name)) || Array.isArray(passport) && passport.filter(core => core.label === input.core).length !== 1) return fail("terminalCoreConflict");
  const updates = new Map(), ends = {};
  for (const side of ["from", "to"]) {
    const end = input[side], target = terminalPort(project, end);
    if (!target || end.nodeId !== cable[side].nodeId) return fail("terminalReference");
    if (!terminalNonblank(end.signal) || end.purpose != null && !terminalNonblank(end.purpose)) return fail("terminalInput");
    const node = updates.get(target.node.id) || structuredClone(target.node), port = node.ports.find(row => row.id === end.portId), declared = port.signals.filter(row => row.signal === end.signal);
    if (declared.length > 1 || declared.length && end.purpose != null && declared[0].purpose != null && declared[0].purpose !== end.purpose) return fail("terminalContactConflict");
    if (!declared.length) { port.signals.push({ signal: end.signal, ...(end.purpose != null ? { purpose: end.purpose } : {}) }); updates.set(node.id, node); }
    else if (end.purpose != null && declared[0].purpose == null) { declared[0].purpose = end.purpose; updates.set(node.id, node); }
    ends[side] = { nodeId: end.nodeId, portId: end.portId, signal: end.signal };
  }
  const mapping = { ...(matches[0] || {}), core: input.core, function: input.function, ...ends }, coreMap = matches.length ? role.coreMap.map(row => row === matches[0] ? mapping : structuredClone(row)) : [...structuredClone(role.coreMap), mapping];
  return terminalPreflight(project, { put: { ...(JSON.stringify(role.coreMap)!==JSON.stringify(coreMap)||updates.size?{routingLines:[terminalContactLine(project,role.lineId)]}:{}), routingCables: [{ ...structuredClone(cable), roles: cable.roles.map(row => row === role ? { ...structuredClone(row), coreMap } : structuredClone(row)) }], ...(updates.size ? { routingNodes: [...updates.values()] } : {}) } });
}
export function routingDisconnectContactPatch(project, input) {
  const selected = terminalCableSelection(project, input), fail = () => terminalFailed("terminalInput", "routingCables." + (input?.cableId || "0") + ".coreMap", [terminalRef("routingCables", input?.cableId || "0")]);
  if (!selected || !["from", "to"].includes(input.side)) return fail();
  const { cable, role } = selected;
  const matches = terminalNonblank(input.core) ? role.coreMap.map((core, index) => ({ core, index })).filter(row => terminalCoreName(row.core.core) === terminalCoreName(input.core)) : Number.isInteger(input.coreIndex) && input.coreIndex >= 0 && input.coreIndex < role.coreMap.length ? [{ core: role.coreMap[input.coreIndex], index: input.coreIndex }] : [];
  if (matches.length !== 1) return fail();
  const { core, index } = matches[0], end = core[input.side], target = terminalPort(project, end), declared = target?.port.signals.filter(row => row.signal === end?.signal) || [];
  if (!target || end.nodeId !== cable[input.side].nodeId || declared.length !== 1) return fail();
  const used = new Set(target.port.signals.map(row => row.signal));
  for (const other of project.routingCables || []) for (const otherRole of other.roles || []) for (const mapping of otherRole.coreMap || []) for (const side of ["from", "to"]) if (mapping[side]?.nodeId === end.nodeId && mapping[side]?.portId === end.portId) used.add(mapping[side].signal);
  for (const terminal of project.routingTerminals || []) if (terminal.nodeId === end.nodeId) for (const contact of terminal.contacts || []) if (contact.portId === end.portId) used.add(contact.signal);
  let ordinal = 1, signal; do { signal = end.signal + "_isolated_" + ordinal++; } while (used.has(signal));
  const node = structuredClone(target.node); node.ports.find(row => row.id === end.portId).signals.push({ ...structuredClone(declared[0]), signal });
  const changed = structuredClone(cable); const changedRole = changed.roles.find(row => row.lineId === role.lineId); changedRole.coreMap[index][input.side].signal = signal;
  return terminalPreflight(project, { put: { routingNodes: [node], routingCables: [changed], routingLines:[terminalContactLine(project,role.lineId)] } });
}
