import { routingIssue } from "./model.js";
import { routingContactGraph, routingContactKey } from "./terminals.js";

function traceIssue(code, lineId, severity = "incomplete", refs = []) {
  return { ...routingIssue(code, "routingLines." + (lineId || "0"), [{ collection: "routingLines", id: lineId || "0" }, ...refs]), severity, scope: "topology" };
}
function traceDistinctProblems(problems) { return [...new Map(problems.map(problem => [problem.key + JSON.stringify(problem.contactKeys || []), problem])).values()]; }
function traceReach(graph, start, lineId) {
  const parents = new Map([[start, null]]), edges = new Set(), queue = [start];
  for (const root of queue) for (const edge of graph.adjacency.get(root) || []) {
    if (edge.wire.lineId !== lineId) continue;
    edges.add(edge.wire.id);
    if (!parents.has(edge.to)) { parents.set(edge.to, { root, wire: edge.wire }); queue.push(edge.to); }
  }
  return { parents, cycle: edges.size >= parents.size };
}
function traceTerminalSteps(graph, from, to) {
  if (from === to) return [];
  const parents = new Map([[from, null]]), queue = [from];
  for (const key of queue) {
    if (parents.has(to)) break;
    for (const edge of graph.terminalLinks.get(key) || []) if (!parents.has(edge.to)) { parents.set(edge.to, { from: key, terminalId: edge.terminalId }); queue.push(edge.to); }
  }
  if (!parents.has(to)) return null;
  const reversed = []; let key = to;
  while (key !== from) { const edge = parents.get(key); reversed.push({ kind: "terminal", terminalId: edge.terminalId, nodeId: graph.contacts.get(key).nodeId, from: graph.contacts.get(edge.from), to: graph.contacts.get(key) }); key = edge.from; }
  const result = [];
  for (const step of reversed.reverse()) {
    if (result.at(-1)?.terminalId === step.terminalId) result[result.length - 1] = { ...result.at(-1), to: step.to };
    else result.push(step);
  }
  return result;
}
function traceOrderedSteps(graph, startKey, targetKey, parents) {
  const start = graph.representatives.get(startKey); const target = graph.representatives.get(targetKey); const reversePath = [];
  let root = target;
  while (root !== start) { const edge = parents.get(root); if (!edge) return []; reversePath.push({ ...edge, to: root }); root = edge.root; }
  const steps = [{ kind: "contact", contact: graph.contacts.get(startKey) }]; let current = startKey;
  for (const edge of reversePath.reverse()) {
    const wire = edge.wire, forward = wire.fromRoot === edge.root, fromKey = forward ? wire.fromKey : wire.toKey, toKey = forward ? wire.toKey : wire.fromKey;
    const terminals = traceTerminalSteps(graph, current, fromKey); if (terminals === null) return [];
    steps.push(...terminals, { kind: "cable", cableId: wire.cableId, lineId: wire.lineId, core: wire.core, coreIndex: wire.coreIndex, from: graph.contacts.get(fromKey), to: graph.contacts.get(toKey), reverse: !forward }, { kind: "contact", contact: graph.contacts.get(toKey) }); current = toKey;
  }
  const terminals = traceTerminalSteps(graph, current, targetKey);
  return terminals === null ? [] : [...steps, ...terminals];
}
function tracePhysicalSteps(project, line, selected) {
  const cables = (project.routingCables || []).filter(cable => cable.status === "connected" && cable.roles?.some(role => role.lineId === line.id));
  if (!cables.some(cable => !cable.roles.find(role => role.lineId === line.id).coreMap?.length)) return [];
  const key = end => JSON.stringify([end?.nodeId, end?.portId]), graph = new Map(), add = (a, b, step) => { if (!graph.has(a)) graph.set(a, []); graph.get(a).push({ to: b, step }); };
  for (const cable of cables) {
    const role = cable.roles.find(role => role.lineId === line.id), from = role.coreMap?.[0]?.from || cable.from, to = role.coreMap?.[0]?.to || cable.to;
    if (!from?.portId || !to?.portId) continue;
    add(key(from), key(to), { kind: "cable", cableId: cable.id, lineId: line.id, from, to, reverse: false });
    add(key(to), key(from), { kind: "cable", cableId: cable.id, lineId: line.id, from: to, to: from, reverse: true });
  }
  const start = key(selected), target = key(line.source), parents = new Map([[start, null]]), edges = new Set(), queue = [start];
  for (const current of queue) for (const edge of graph.get(current) || []) { edges.add(edge.step.cableId); if (!parents.has(edge.to)) { parents.set(edge.to, { from: current, step: edge.step }); queue.push(edge.to); } }
  if (!parents.has(target) || edges.size >= parents.size) return [];
  const steps = []; let current = target;
  while (current !== start) { const edge = parents.get(current); steps.push(edge.step); current = edge.from; }
  return steps.reverse();
}

// Read-only trace. Physical route visibility is separate from electrical proof;
// no internal switch/driver connection or required conductor is inferred.
export function routingTraceToSource(project, input = {}) {
  const line = (project.routingLines || []).find(row => row.id === input.lineId);
  const result = { status: "partial", source: line?.source ? structuredClone(line.source) : null, selectedPort: null, portChoices: [], requiredSignals: [], conductors: [], steps: [], physicalSteps: [], cableIds: [], contacts: [], breaks: [], ambiguities: [], problems: [], conditional: line?.topology === "classic" };
  const invalid = code => ({ ...result, status: "invalid", problems: [traceIssue(code, input.lineId, "error", input.markId ? [{ collection: "marks", id: input.markId }] : [])] });
  if (!line || !(project.marks || []).some(mark => mark.id === input.markId)) return invalid("traceInput");
  // Build and validate the global network before filtering wire edges by line.
  const graph = routingContactGraph(project);
  result.globalProblems = graph.problems;
  const lineCables = (project.routingCables || []).filter(cable => cable.roles?.some(role => role.lineId === line.id));
  const associated = [line.source, ...(line.members || []), ...lineCables.flatMap(cable => cable.roles.filter(role => role.lineId === line.id).flatMap(role => role.coreMap?.length ? role.coreMap.flatMap(core => [core.from, core.to]) : [cable.from, cable.to]))];
  for (const node of project.routingNodes || []) if (node.host?.markId === input.markId) for (const port of node.ports || []) if (associated.some(end => end?.nodeId === node.id && end?.portId === port.id)) result.portChoices.push({ nodeId: node.id, portId: port.id, label: port.label || node.label || "" });
  if (!result.portChoices.length) return invalid("tracePortMissing");
  const choices = input.portId == null ? result.portChoices : result.portChoices.filter(port => port.portId === input.portId);
  if (!choices.length) return invalid("tracePortMissing");
  if (choices.length !== 1) return { ...result, status: "ambiguous", ambiguities: [{ code: "tracePortChoice", ports: result.portChoices }], problems: [traceIssue("tracePortChoice", line.id)] };
  result.selectedPort = { nodeId: choices[0].nodeId, portId: choices[0].portId };
  const node = project.routingNodes.find(node => node.id === result.selectedPort.nodeId), port = node.ports.find(port => port.id === result.selectedPort.portId);
  const declared = (port.signals || []).map(row => row.signal).filter(signal => typeof signal === "string" && !!signal.trim());
  const requiredValid = Array.isArray(port.requiredSignals) && port.requiredSignals.length > 0 && port.requiredSignals.every(signal => typeof signal === "string" && !!signal.trim()) && new Set(port.requiredSignals).size === port.requiredSignals.length;
  result.requiredSignals = requiredValid ? [...port.requiredSignals] : [];
  const explicit = input.signal != null;
  const signals = explicit ? [input.signal] : requiredValid ? result.requiredSignals : [...new Set(declared)];
  if (!explicit && !requiredValid) result.problems.push(traceIssue("traceRequiredSignals", line.id, "incomplete", [{ collection: "routingPorts", id: port.id }]));
  if (result.conditional) result.problems.push(traceIssue("traceConditional", line.id));
  for (const signal of signals) {
    const contact = { ...result.selectedPort, signal }, key = routingContactKey(contact), conductor = { signal, status: "partial", source: null, contacts: [contact], steps: [], problems: [] };
    result.conductors.push(conductor);
    if (!graph.contacts.has(key)) {
      conductor.problems.push(traceIssue("traceSignalMissing", line.id, "incomplete", [{ collection: "routingPorts", id: port.id }])); result.breaks.push({ signal, contact, code: "traceSignalMissing" }); continue;
    }
    const walk = traceReach(graph, graph.representatives.get(key), line.id);
    const globalComponent = graph.componentByContact.get(key);
    const relevant = graph.problems.filter(problem => problem.contactKeys?.length ? problem.contactKeys.some(contactKey => contactKey === key || graph.componentByContact.has(contactKey) && graph.componentByContact.get(contactKey) === globalComponent) : problem.refs.some(ref => ref.collection === "routingLines" && ref.id === line.id || ref.collection === "routingCables" && lineCables.some(cable => cable.id === ref.id)));
    conductor.problems.push(...relevant);
    const sources = [...graph.contacts].filter(([sourceKey, source]) => source.nodeId === line.source?.nodeId && source.portId === line.source?.portId && walk.parents.has(graph.representatives.get(sourceKey)));
    const errors = relevant.filter(problem => problem.severity === "error");
    if (errors.some(problem => problem.code !== "terminalSourceConflict")) { conductor.status = "invalid"; continue; }
    if (walk.cycle || sources.length > 1 || errors.some(problem => problem.code === "terminalSourceConflict")) {
      conductor.status = "ambiguous"; const ambiguity = { signal, code: errors.some(problem => problem.code === "terminalSourceConflict") ? "terminalSourceConflict" : "traceAmbiguous", sources: sources.map(([,source]) => source), cycle: walk.cycle };
      result.ambiguities.push(ambiguity); conductor.problems.push(traceIssue("traceAmbiguous", line.id)); continue;
    }
    if (sources.length !== 1) { result.breaks.push({ signal, contact, code: "traceBreak" }); conductor.problems.push(traceIssue("traceBreak", line.id)); continue; }
    conductor.source = structuredClone(sources[0][1]);
    conductor.steps = traceOrderedSteps(graph, key, sources[0][0], walk.parents);
    conductor.contacts = conductor.steps.flatMap(step => step.kind === "contact" ? [step.contact] : step.kind === "terminal" ? [step.from, step.to] : []);
    conductor.status = result.conditional || relevant.some(problem => problem.severity === "incomplete") ? "partial" : "complete";
  }
  result.problems = traceDistinctProblems([...result.problems, ...result.conductors.flatMap(conductor => conductor.problems)]);
  result.status = result.conductors.some(conductor => conductor.status === "invalid") ? "invalid" : result.conductors.some(conductor => conductor.status === "ambiguous") ? "ambiguous" : result.conductors.length && result.conductors.every(conductor => conductor.status === "complete") && !result.problems.length ? "complete" : "partial";
  if (result.status !== "ambiguous" && result.status !== "invalid") result.steps = result.conductors.flatMap(conductor => conductor.steps.map(step => ({ ...step, signal: conductor.signal })));
  result.contacts = result.conductors.flatMap(conductor => conductor.contacts);
  result.cableIds = [...new Set(result.steps.filter(step => step.kind === "cable").map(step => step.cableId))];
  result.physicalSteps = tracePhysicalSteps(project, line, result.selectedPort);
  return result;
}
