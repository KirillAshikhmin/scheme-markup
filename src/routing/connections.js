import { routingContactMode, routingLineContacts } from "./contactPaths.js";
import { routingContactKey } from "./terminals.js";
import { electricalMarkIsPhysical } from "./electricalProject.js";
import { applyRoutingPatch, labelOf, markSizes, effectiveMarkPlace, nextIds, typeChannels } from "../model.js";
import { routingEndpointFromMark } from "./geometry.js";
import { ROUTING_SYSTEMS, routingInputStamp, routingIssue, routingPresetRowValid } from "./model.js";

export const CLASSIC_TEMPLATES = ["ordinary", "twoWay", "cross"];
export const CLASSIC_JUNCTIONS = ["boxes", "box", "panel"];
const CONNECTION_STATUSES = ["connected", "reserve"];
const BUS_SYSTEMS = ["dali", "modbusRtu"];

function connectionFailure(project, code = "input", field = "") {
  return { project, changed: false, problems: [routingIssue(code, field)] };
}

export function routingDeviceEndpoint(project, markId, heightMm, options={}) {
  const mark = project.marks.find(item => item.id === markId && item.kind !== "comment");
  if (!mark || !electricalMarkIsPhysical(project,mark)) return null;
  const height = heightMm ?? effectiveMarkPlace(project, mark).heightAboveFloor;
  const endpoint = routingEndpointFromMark(project, mark.id, height,options);
  return endpoint ? { ...endpoint, markId, label: labelOf(project, mark.id) } : null;
}

const classicFunctions = {
  source: ["phase", "neutral", "earth"],
  load: ["switchedPhase", "neutral", "earth"],
  ordinary: ["common", "switched"],
  twoWay: ["common", "traveller1", "traveller2"],
  crossover: ["in1", "in2", "out1", "out2"],
  junction: [],
};

function classicContact(port, signal) {
  return { port, signal };
}

// Индексы контактов — только функции схемы. Терминал появляется лишь
// при наличии введённого обозначения в паспорте конкретного механизма.
export function buildClassicCircuit(input, profile) {
  const { template, junction, source, load, switches, junctionPoint } = input || {};
  const empty = code => ({ ports: [], connections: [], cables: [], problems: [routingIssue(code)] });
  if (!CLASSIC_TEMPLATES.includes(template) || !CLASSIC_JUNCTIONS.includes(junction) || !source || !load || !Array.isArray(switches) || (junction === "box" && !junctionPoint)) return empty("classicAssignment");
  const count = switches.length;
  if (template === "ordinary" && count !== 1 || template === "twoWay" && count !== 2 || template === "cross" && count < 3) return empty("classicAssignment");
  if (source.markId === load.markId || switches.some(item => !item || !Number.isInteger(item.channel) || item.channel < 1 || item.markId === source.markId || item.markId === load.markId) || new Set(switches.map(item => item.markId)).size !== count) return empty("classicAssignment");

  const ports = [];
  const mechanisms = [];
  const addPort = (key, role, endpoint, channel, terminals) => {
    const signals = classicFunctions[role].map(signal => {
      const terminal = terminals?.[signal];
      return { signal, ...(typeof terminal === "string" && terminal.trim() ? { terminal } : {}) };
    });
    ports.push({ key, role, endpoint, ...(channel ? { channel } : {}), signals });
    return key;
  };
  const supply = addPort("source", "source", source);
  const receiver = addPort("load", "load", load);
  for (const [index, endpoint] of switches.entries()) {
    const role = template === "ordinary" ? "ordinary" : index === 0 || index === count - 1 ? "twoWay" : "crossover";
    mechanisms.push(addPort("switch" + index, role, endpoint, endpoint.channel, profile?.switches?.[index]?.terminals));
  }
  const hub = junction === "box" ? addPort("junction", "junction", junctionPoint) : junction === "panel" ? supply : null;
  const connections = [];
  const cables = [];
  function join(from, to, purpose) {
    const addCore = (a, b) => {
      let cable = cables.find(item => item.from === a.port && item.to === b.port || item.from === b.port && item.to === a.port);
      if (!cable) {
        cable = { from: a.port, to: b.port, coreMap: [] };
        cables.push(cable);
      }
      cable.coreMap.push({ function: purpose, from: cable.from === a.port ? a : b, to: cable.from === a.port ? b : a });
      connections.push({ from: a, to: b });
    };
    if (!hub || from.port === hub || to.port === hub) {
      addCore(from, to);
      return;
    }
    const signal = "splice" + (ports.find(port => port.key === hub).signals.length + 1);
    ports.find(port => port.key === hub).signals.push({ signal, purpose });
    const splice = classicContact(hub, signal);
    addCore(from, splice);
    addCore(splice, to);
  }
  join(classicContact(supply, "phase"), classicContact(mechanisms[0], "common"), "phase");
  for (let index = 0; index < count - 1; index++) {
    const from = mechanisms[index];
    const to = mechanisms[index + 1];
    for (const pair of [1, 2]) join(
      classicContact(from, (index === 0 ? "traveller" : "out") + pair),
      classicContact(to, (index === count - 2 ? "traveller" : "in") + pair),
      "traveller" + pair,
    );
  }
  join(classicContact(mechanisms.at(-1), template === "ordinary" ? "switched" : "common"), classicContact(receiver, "switchedPhase"), "switchedPhase");
  for (const signal of ["neutral", "earth"]) join(classicContact(supply, signal), classicContact(receiver, signal), signal);
  return { ports, connections, cables, problems: [] };
}

export function classicCircuitEnergized(circuit, states) {
  const mechanisms = circuit.ports.filter(port => ["ordinary", "twoWay", "crossover"].includes(port.role));
  if (circuit.problems.length || states.length !== mechanisms.length || states.some(state => typeof state !== "boolean")) return null;
  const graph = new Map();
  const key = end => end.port + ":" + end.signal;
  const connect = (from, to) => {
    const a = key(from);
    const b = key(to);
    if (!graph.has(a)) graph.set(a, []);
    if (!graph.has(b)) graph.set(b, []);
    graph.get(a).push(b);
    graph.get(b).push(a);
  };
  for (const { from, to } of circuit.connections) connect(from, to);
  for (const [index, { key: port, role }] of mechanisms.entries()) {
    const link = (from, to) => connect(classicContact(port, from), classicContact(port, to));
    if (role === "ordinary" && states[index]) link("common", "switched");
    if (role === "twoWay") link("common", states[index] ? "traveller2" : "traveller1");
    if (role === "crossover") {
      link("in1", states[index] ? "out2" : "out1");
      link("in2", states[index] ? "out1" : "out2");
    }
  }
  const phase = classicReachable(graph, "source:phase");
  const neutral = classicReachable(graph, "source:neutral");
  const earth = classicReachable(graph, "source:earth");
  if (phase.has("source:neutral") || phase.has("source:earth") || neutral.has("source:earth")) return null;
  return phase.has("load:switchedPhase") && neutral.has("load:neutral") && earth.has("load:earth");
}

function classicReachable(graph, start) {
  const queue = [start];
  const seen = new Set(queue);
  for (const current of queue) {
    for (const next of graph.get(current) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export function classicCircuitProblems(project, lineId) {
  const line = (project.routingLines || []).find(item => item.id === lineId);
  if (line?.topology !== "classic") return [];
  const problem = () => [routingIssue("classicContacts", "", [{ collection: "routingLines", id: lineId }])];
  const ports = new Map((project.routingNodes || []).flatMap(node => (node.ports || []).map(port => [port.id, { node, port }])));
  const ends = [line.source, ...line.members];
  const byId = new Map(ends.map(end => [end.portId, ports.get(end.portId)]));
  if (byId.size !== ends.length || ends.some(end => byId.get(end.portId)?.node.id !== end.nodeId)) return problem();
  const source = byId.get(line.source.portId).port;
  const members = line.members.map(end => byId.get(end.portId).port);
  const loads = members.filter(port => port.kind === "load");
  const mechanisms = members.filter(port => ["ordinary", "twoWay", "crossover"].includes(port.kind));
  const template = line.settings.classic?.template;
  const count = mechanisms.length;
  if (source.kind !== "source" || loads.length !== 1 ||
    (template === "ordinary" ? count !== 1 || mechanisms[0].kind !== "ordinary" :
      (template === "twoWay" ? count !== 2 : template === "cross" ? count < 3 : true) ||
        mechanisms.some((port, index) => port.kind !== (index === 0 || index === count - 1 ? "twoWay" : "crossover")))) return problem();

  const contactContext=routingContactMode(project,line)?routingLineContacts(project,line):null;
  if(contactContext?.problems.some(issue=>issue.severity==="error"))return problem();
  const unknown=contactContext?.problems.filter(issue=>issue.code!=="terminalCoreMissing")||[];if(unknown.length)return unknown;
  const contactKey=(port,signal)=>{
    if(!contactContext)return port.id+":"+signal;
    const node=ports.get(port.id)?.node;
    const key=routingContactKey({nodeId:node?.id,portId:port.id,signal});
    return contactContext.graph.representatives.get(key)||key;
  };
  const contacts=new Map();
  if(contactContext){
    for(const {port,node} of byId.values())if(node.kind!=="junction")for(const {signal} of port.signals||[])contacts.set(contactKey(port,signal),1);
    for(const wire of contactContext.wires)for(const end of [wire.from,wire.to]){
      const target=ports.get(end.portId);
      if(!target||target.node.id!==end.nodeId)return problem();
      const key=contactKey(target.port,end.signal);
      if(!contacts.has(key))contacts.set(key,target.node.kind==="junction"?2:1);
    }
  }else for(const {port,node} of byId.values())for(const {signal,purpose} of port.signals)contacts.set(contactKey(port,signal),purpose&&node.kind==="junction"?2:1);
  const graph=new Map([...contacts.keys()].map(key=>[key,[]]));
  if(contactContext){
    for(const wire of contactContext.wires){
      const from=wire.fromRoot,to=wire.toRoot;
      if(from===to||!graph.has(from)||!graph.has(to))return problem();
      graph.get(from).push(to);graph.get(to).push(from);
    }
  }else {
  for (const cable of project.routingCables || []) {
    for (const role of cable.roles.filter(role => role.lineId === lineId)) {
      if (cable.status !== "connected" || !role.coreMap.length) return problem();
      for (const core of role.coreMap) {
        if (!core.from || !core.to || core.from.nodeId !== cable.from.nodeId || core.from.portId !== cable.from.portId || core.to.nodeId !== cable.to.nodeId || core.to.portId !== cable.to.portId) return problem();
        const from = core.from.portId + ":" + core.from.signal;
        const to = core.to.portId + ":" + core.to.signal;
        if (from === to || !graph.has(from) || !graph.has(to)) return problem();
        graph.get(from).push(to);
        graph.get(to).push(from);
      }
    }
  }
  }
  if ([...graph].some(([key, neighbours]) => neighbours.length !== contacts.get(key))) return problem();
  function peer(port, signal) {
    return [...classicReachable(graph, contactKey(port, signal))].find(key => key !== contactKey(port, signal) && contacts.get(key) === 1);
  }
  const load = loads[0];
  if (peer(source, "phase") !== contactKey(mechanisms[0], "common") ||
      peer(source, "neutral") !== contactKey(load, "neutral") ||
      peer(source, "earth") !== contactKey(load, "earth") ||
      peer(mechanisms.at(-1), template === "ordinary" ? "switched" : "common") !== contactKey(load, "switchedPhase")) return problem();
  for (let index = 0; index < count - 1; index++) {
    const prefix = index === 0 ? "traveller" : "out";
    const nextPrefix = index === count - 2 ? "traveller" : "in";
    const actual = new Set([peer(mechanisms[index], prefix + "1"), peer(mechanisms[index], prefix + "2")]);
    if (![1, 2].every(pair => actual.has(contactKey(mechanisms[index + 1], nextPrefix + pair)))) return problem();
  }
  return [];
}

function validRoutingDevice(project, endpoint, needsChannel = false) {
  const mark = endpoint && project.marks.find(item => item.id === endpoint.markId);
  if (!mark || !electricalMarkIsPhysical(project,mark) || endpoint.schemeId !== mark.schemeId || !endpoint.position) return false;
  return !needsChannel || Number.isInteger(endpoint.channel) && endpoint.channel >= 1 && endpoint.channel <= typeChannels(project, mark.typeId);
}

function connectionWriter(project) {
  let identified = project;
  const put = {};
  function insert(collection, item) {
    const { ids, project: counted } = nextIds(identified, collection, 1);
    identified = counted;
    const record = { ...item, id: ids[0] };
    (put[collection] ||= []).push(record);
    return record;
  }
  function addPort(input, { portKind, signals = [], label, channel, classicOrder }) {
    const { ids, project: counted } = nextIds(identified, "routingPorts", 1);
    identified = counted;
    return { id: ids[0], kind: portKind, signals, label: label || input.label || labelOf(project, input.markId), ...(channel ? { channel } : {}), ...(classicOrder == null ? {} : { classicOrder }) };
  }
  function endpoint(input, { kind = "port", bare = false, ...portOptions } = {}) {
    const port = bare ? null : addPort(input, portOptions);
    const node = insert("routingNodes", {
      schemeId: input.schemeId, position: input.position, kind,
      label: input.label || labelOf(project, input.markId),
      host: { ...input.host, markId: input.markId, binding: input.host?.binding || "point" },
      ports: port ? [port] : [],
      ...(bare && portOptions.channel ? { data: { reservedChannel: portOptions.channel } } : {}),
    });
    return { nodeId: node.id, ...(port ? { portId: port.id } : {}) };
  }
  function extraPort(nodeId, input, options) {
    let node = (put.routingNodes || []).find(item => item.id === nodeId);
    if (!node) {
      const existing = project.routingNodes.find(item => item.id === nodeId);
      node = { ...existing, ports: [...existing.ports || []] };
      (put.routingNodes ||= []).push(node);
    }
    const port = addPort(input, options);
    node.ports.push(port);
    return { nodeId, portId: port.id };
  }
  function line(label, system, topology, source, members, settings = {}) {
    return insert("routingLines", { label, system, topology, source, members, settings, review: {} });
  }
  function cable(label, from, to, lineId, status, coreMap = []) {
    const segment = insert("routingSegments", { fromNodeId: from.nodeId, toNodeId: to.nodeId, locked: false });
    return insert("routingCables", { label, from, to, walk: [{ segmentId: segment.id, reverse: false }], roles: [{ lineId, coreMap }], status, allowance: {}, review: {} });
  }
  const finish = (options, draft) => applyRoutingPatch(project, { put, ...(draft ? { remove: { routingNodes: [draft.id] } } : {}) }, options);
  return { endpoint, addPort, extraPort, line, cable, finish, put };
}

export function createClassicCircuit(project, input, profile, options = {}) {
  if (!input || typeof input.label !== "string" || !input.label.trim()) return connectionFailure(project);
  const circuit = buildClassicCircuit(input, profile);
  if (circuit.problems.length) return { ...connectionFailure(project), problems: circuit.problems };
  if (!circuit.ports.every(port => validRoutingDevice(project, port.endpoint, !!port.channel))) return connectionFailure(project, "classicAssignment");
  const writer = connectionWriter(project);
  const ends = new Map();
  for (const [classicOrder, port] of circuit.ports.entries()) {
    const kind = port.role === "junction" || port.role === "source" && input.junction === "panel" ? "junction" : "port";
    ends.set(port.key, writer.endpoint(port.endpoint, { portKind: port.role, channel: port.channel, signals: port.signals, kind, classicOrder }));
  }
  const line = writer.line(input.label.trim(), "power", "classic", ends.get("source"), circuit.ports.filter(port => port.key !== "source").map(port => ends.get(port.key)), { classic: { template: input.template, junction: input.junction } });
  const cables = circuit.cables.map((cable, index) => writer.cable(input.label.trim() + " · " + (index + 1), ends.get(cable.from), ends.get(cable.to), line.id, "connected", cable.coreMap.map(core => ({
    function: core.function,
    from: { ...ends.get(core.from.port), signal: core.from.signal },
    to: { ...ends.get(core.to.port), signal: core.to.signal },
  }))));
  const result = writer.finish(options);
  return result.changed ? { ...result, line, cables } : result;
}

export function createDeviceConnection(project, input, options = {}) {
  const { label, system, source, device, inputModule, draftId, lineId, branch, sourcePortLabel, status = "connected" } = input || {};
  const existing = lineId && project.routingLines?.find(line => line.id === lineId && line.system === system && BUS_SYSTEMS.includes(system));
  const fromExisting = existing && (branch || existing.source);
  const fromNode = fromExisting && project.routingNodes.find(node => node.id === fromExisting.nodeId && node.ports?.some(port => port.id === fromExisting.portId && port.kind === system));
  if (lineId && (!existing || !fromNode?.position || ![existing.source, ...existing.members, ...(existing.settings.modbus?.segments || []).flatMap(segment => segment.points || [])].some(end => routingSameBusEndpoint(end, fromExisting)))) return connectionFailure(project, "connectionSelection");
  if (typeof label !== "string" || !label.trim() || !ROUTING_SYSTEMS.includes(system) || !CONNECTION_STATUSES.includes(status) || source?.markId === device?.markId || !existing && !validRoutingDevice(project, source) || !validRoutingDevice(project, device, device?.channel != null)) return connectionFailure(project);
  const mechanical = BUS_SYSTEMS.includes(system) && device.channel != null && status === "connected";
  if (mechanical && (!validRoutingDevice(project, inputModule) || [fromNode?.host?.markId || source?.markId, device.markId].includes(inputModule.markId) || typeof inputModule.portLabel !== "string" || !inputModule.portLabel.trim())) return connectionFailure(project, "inputModule");
  const draft = draftId ? (project.routingNodes || []).find(node => node.id === draftId && node.data?.connectionDraft === true && node.host?.markId === device.markId) : null;
  if (draftId && !draft) return connectionFailure(project, "stale");

  const writer = connectionWriter(project);
  const from = existing ? { nodeId: fromExisting.nodeId, portId: fromExisting.portId } : writer.endpoint(source, { portKind: system, label: sourcePortLabel });
  const destination = writer.endpoint(mechanical ? inputModule : device, { kind: mechanical ? "controller" : "port", portKind: system, bare: status === "reserve", channel: mechanical ? null : device.channel });
  const line = existing ? { ...existing, members: status === "reserve" ? existing.members : [...existing.members, destination] } : writer.line(label.trim(), system, "star", from, status === "reserve" ? [] : [destination]);
  if (existing && status !== "reserve") writer.put.routingLines = [line];
  const cables = [writer.cable(label.trim(), from, destination, line.id, status)];
  if (mechanical) {
    const moduleInput = writer.extraPort(destination.nodeId, inputModule, { portKind: "switchInput", label: inputModule.portLabel.trim() });
    const key = writer.endpoint(device, { portKind: "dryContact", channel: device.channel });
    const signal = writer.line(label.trim(), "signal", "pointToPoint", moduleInput, [key], { mechanicalProtocol: system });
    cables.push(writer.cable(label.trim(), moduleInput, key, signal.id, "connected"));
  }
  const result = writer.finish(options, draft);
  return result.changed ? { ...result, line, cables } : result;
}

export function routingMarkConnections(project, markId) {
  const nodes = (project.routingNodes || []).filter(node => node.host?.markId === markId);
  const byNode = new Map(nodes.map(node => [node.id, node]));
  const lines = new Map((project.routingLines || []).map(line => [line.id, line]));
  const rows = [];
  for (const node of nodes) {
    if (node.data?.connectionDraft === true) rows.push({ ...node.data.connection, draftId: node.id });
  }
  for (const cable of project.routingCables || []) {
    for (const end of [cable.from, cable.to]) {
      const node = byNode.get(end.nodeId);
      if (!node) continue;
      const endPort = node.ports?.find(item => item.id === end.portId);
      for (const role of cable.roles) {
        const line = lines.get(role.lineId);
        const groundedReserve = node.ports?.find(port => port.kind === "busJunction");
        if (groundedReserve && (line?.settings?.mechanicalProtocol && end === cable.to || endPort === groundedReserve && end === cable.from)) continue;
        const port = groundedReserve && endPort === groundedReserve ? node.ports?.find(port => port.kind === "dryContact") : endPort;
        rows.push({ cableId: cable.id, lineId: line?.id, label: cable.label, system: line?.settings?.mechanicalProtocol || line?.system, status: cable.status, statusEditable: !!line && (cable.roles.length === 1 || !!cable.daliSharing), channel: port?.channel ?? node.data?.reservedChannel ?? null, node, port, line });
      }
    }
  }
  return rows;
}

export function setRoutingPreset(project, typeId, preset, options = {}) {
  const type = project.markTypes.find(item => item.id === typeId);
  if (!type || !Array.isArray(preset?.connections) || Object.keys(preset).some(key => key !== "connections") || preset.connections.some(row => !routingPresetRowValid(row, typeChannels(project, typeId)))) return connectionFailure(project, "input", "presets");
  return applyRoutingPatch(project, { presets: [{ typeId, preset: preset.connections.length ? preset : null }] }, options);
}

function connectionTargetMatches(row, target) {
  if (!target) return false;
  if (target.draftId) return row.draftId === target.draftId;
  return row.cableId === target.cableId && row.node?.id === target.nodeId && row.lineId === target.lineId;
}

export function routingConnectionTarget(row) {
  return row.draftId ? { draftId: row.draftId } : { cableId: row.cableId, nodeId: row.node.id, lineId: row.lineId };
}

function mechanicalConnectionGroup(project, selectedCable, selectedLine) {
  const nodes = project.routingNodes || [];
  const lines = project.routingLines || [];
  const cables = project.routingCables || [];
  const carries = (cable, line) => cable.roles.some(role => role.lineId === line.id);
  let moduleNodeId;
  let busLine;
  let signalLine;
  let moduleCable;
  if (selectedLine.settings.mechanicalProtocol) {
    signalLine = selectedLine;
    moduleNodeId = signalLine.source.nodeId;
    const incoming = cables.filter(cable => cable.to.nodeId === moduleNodeId && cable.roles.some(role => lines.some(line => line.id === role.lineId && line.system === signalLine.settings.mechanicalProtocol)));
    if (incoming.length !== 1) return null;
    moduleCable = incoming[0];
    busLine = lines.find(line => line.system === signalLine.settings.mechanicalProtocol && carries(moduleCable, line));
  } else if (BUS_SYSTEMS.includes(selectedLine.system)) {
    busLine = selectedLine;
    moduleCable = nodes.find(node => node.id === selectedCable.to.nodeId)?.kind === "controller" ? selectedCable :
      cables.find(cable => cable.from.nodeId === selectedCable.to.nodeId && carries(cable, busLine) && nodes.find(node => node.id === cable.to.nodeId)?.kind === "controller");
    if (!moduleCable) return null;
    moduleNodeId = moduleCable.to.nodeId;
    signalLine = lines.find(line => line.settings.mechanicalProtocol === busLine.system && line.source.nodeId === moduleNodeId);
  }
  if (!busLine || !signalLine) return null;
  const signalCable = cables.find(cable => carries(cable, signalLine));
  const anchor = moduleCable.from.nodeId === busLine.source.nodeId ? moduleCable :
    cables.find(cable => cable.to.nodeId === moduleCable.from.nodeId && cable.from.nodeId === busLine.source.nodeId && carries(cable, busLine));
  return anchor && signalCable ? { anchor, moduleCable, busLine, signalCable, signalLine } : null;
}

function routingReserveStatus(cable, status, lines) {
  const byLine = new Map(lines.map(line => [line.id, line]));
  return { ...cable, status, roles: cable.roles.map(role => {
    const line = byLine.get(role.lineId);
    if (status !== "reserve" || !BUS_SYSTEMS.includes(line?.system)) return role;
    const end = role.coreMap[0]?.to || cable.to;
    const member = line.members.find(item => routingSameBusEndpoint(item, end));
    if (!member) return role;
    const key = line.system === "dali" ? "dali" : "modbus";
    return member[key] ? { ...role, memberDraft: member[key] } : role;
  }) };
}

function routingConnectionMembership(project, line, changes, nodes = []) {
  const nodeById = new Map([...(project.routingNodes || []), ...nodes].map(node => [node.id, node]));
  const portFor = end => nodeById.get(end.nodeId)?.ports?.find(port => port.id === end.portId);
  const updates = new Map(changes.map(cable => [cable.id, cable]));
  const connected = (project.routingCables || []).map(cable => updates.get(cable.id) || cable)
    .filter(cable => cable.status === "connected" && cable.roles.some(role => role.lineId === line.id));
  const active = new Map();
  const samePort = (first, second) => first.nodeId === second.nodeId && first.portId === second.portId;
  for (const cable of connected) {
    const role = cable.roles.find(role => role.lineId === line.id);
    const mappedTo = role?.coreMap[0]?.to;
    const endRef = mappedTo?.portId ? { nodeId: mappedTo.nodeId, portId: mappedTo.portId } : cable.to;
    for (const end of line.topology === "classic" ? [cable.from, cable.to] : [endRef]) {
      const port = portFor(end);
      if (port && port.kind !== "busJunction" && !samePort(end, line.source)) {
        const key = line.system === "dali" ? "dali" : "modbus";
        active.set(port.id, role.memberDraft && BUS_SYSTEMS.includes(line.system) ? { ...end, [key]: role.memberDraft } : end);
      }
    }
  }
  const current = line.members.filter(end => active.has(end.portId));
  const added = [...active.values()].filter(end => !current.some(member => samePort(member, end)));
  const members = [...current, ...added];
  if (line.topology === "classic") members.sort((a, b) => (portFor(a).classicOrder ?? Number(a.portId)) - (portFor(b).classicOrder ?? Number(b.portId)));
  return { ...line, members };
}

function activateMechanicalReserve(project, cable, line, node, fields, inputModule) {
  const sourceNode = project.routingNodes.find(item => item.id === cable.from.nodeId);
  if (!validRoutingDevice(project, inputModule) || [sourceNode?.host?.markId, node.host?.markId].includes(inputModule.markId) ||
      typeof inputModule.portLabel !== "string" || !inputModule.portLabel.trim()) return connectionFailure(project, "inputModule");
  if (inputModule.acceptExtension !== true) return connectionFailure(project, "connectionExtension");
  const writer = connectionWriter(project);
  const interfaceEnd = writer.endpoint(inputModule, { kind: "controller", portKind: line.system });
  const modulePort = writer.extraPort(interfaceEnd.nodeId, inputModule, { portKind: "switchInput", label: inputModule.portLabel.trim() });
  const device = { markId: node.host.markId, label: node.label };
  const throughPort = writer.addPort(device, { portKind: "busJunction" });
  const keyPort = writer.addPort(device, { portKind: "dryContact", channel: fields.channel ?? node.data?.reservedChannel });
  const junction = { nodeId: node.id, portId: throughPort.id };
  const key = { nodeId: node.id, portId: keyPort.id };
  const signal = writer.line(line.label, "signal", "pointToPoint", modulePort, [key], { mechanicalProtocol: line.system });
  writer.cable(line.label, junction, interfaceEnd, line.id, "connected");
  writer.cable(line.label, modulePort, key, signal.id, "connected");
  writer.put.routingNodes.push({ ...node, ports: [...node.ports || [], throughPort, keyPort] });
  writer.put.routingLines.push({ ...line, members: [...line.members, interfaceEnd] });
  writer.put.routingCables.push({ ...cable, to: junction, status: "connected" });
  return writer.finish();
}

function routingConnectionStatusChange(project, row, fields, inputModule) {
  if (row.status === fields.status) return { project, changed: false, problems: [] };
  const cable = project.routingCables.find(item => item.id === row.cableId);
  const line = project.routingLines.find(item => item.id === row.lineId);
  if (!cable || !line) return connectionFailure(project, "connectionSelection");
  if (cable.daliSharing) {
    const next = routingReserveStatus(cable, fields.status, project.routingLines);
    const lines = project.routingLines.filter(item => cable.roles.some(role => role.lineId === item.id)).map(item => routingConnectionMembership(project, item, [next]));
    return applyRoutingPatch(project, { put: { routingCables: [next], routingLines: lines } });
  }
  if (cable.roles.length !== 1) return connectionFailure(project, "connectionSelection");
  const target = project.routingNodes.find(node => node.id === cable.to.nodeId);
  if (!target?.position) return connectionFailure(project, "connectionPosition");
  const group = mechanicalConnectionGroup(project, cable, line);
  if (group) {
    const cables = [...new Map([group.anchor, group.moduleCable, group.signalCable].map(item => [item.id, routingReserveStatus(item, fields.status, [group.busLine, group.signalLine])])).values()];
    return applyRoutingPatch(project, { put: { routingCables: cables, routingLines: [group.busLine, group.signalLine].map(item => routingConnectionMembership(project, item, cables)) } });
  }
  const activating = fields.status === "connected";
  const alreadyTerminated = target.ports?.some(port => port.id === cable.to.portId);
  if (activating && !alreadyTerminated && BUS_SYSTEMS.includes(line.system) && (fields.channel ?? target.data?.reservedChannel) != null) {
    return activateMechanicalReserve(project, cable, line, target, fields, inputModule);
  }
  let nodes = [];
  let to = cable.to;
  if (activating && !alreadyTerminated) {
    const writer = connectionWriter(project);
    const port = writer.addPort({ label: target.label, markId: target.host?.markId }, { portKind: line.system, channel: fields.channel ?? target.data?.reservedChannel });
    nodes = [{ ...target, ports: [...target.ports || [], port] }];
    to = { nodeId: target.id, portId: port.id };
  }
  const next = { ...routingReserveStatus(cable, fields.status, [line]), to };
  return applyRoutingPatch(project, { put: { routingNodes: nodes, routingCables: [next], routingLines: [routingConnectionMembership(project, line, [next], nodes)] } });
}

export function routingConnectionNeedsInput(project, row) {
  if (!row || row.draftId || row.status !== "reserve" || !BUS_SYSTEMS.includes(row.system)) return false;
  const cable = project.routingCables.find(item => item.id === row.cableId);
  const node = project.routingNodes.find(item => item.id === cable?.to.nodeId);
  return node?.data?.reservedChannel != null && !node.ports?.some(port => port.id === cable.to.portId);
}

function selectionConnectionRows(project, ids, system, targets) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || !ROUTING_SYSTEMS.includes(system)) return null;
  if (targets !== undefined && (!Array.isArray(targets) || targets.length !== ids.length || new Set(targets.map(target => target?.markId)).size !== ids.length)) return null;
  const rows = [];
  for (const markId of ids) {
    const target = targets?.find(item => item?.markId === markId);
    if (targets && !target) return null;
    const found = routingMarkConnections(project, markId).filter(row => row.system === system && (!target || connectionTargetMatches(row, target)));
    if (found.length !== 1) return null;
    rows.push({ markId, row: found[0], inputModule: target?.inputModule });
  }
  return rows;
}

function editableConnectionFields(rows) {
  const fields = ["label"];
  if (rows.every(({ row }) => row.draftId || row.channel != null)) fields.push("channel");
  if (rows.every(({ row }) => row.draftId || row.line && row.statusEditable)) fields.push("status");
  return fields;
}

export function routingSelectionProperties(project, ids, system, targets) {
  const rows = selectionConnectionRows(project, ids, system, targets);
  if (!rows) return { fields: {}, editable: [] };
  return {
    editable: editableConnectionFields(rows),
    fields: Object.fromEntries(["label", "channel", "status"].map(key => {
      const value = rows[0].row[key];
      const mixed = rows.some(({ row }) => row[key] !== value);
      return [key, { mixed, value: mixed ? null : value }];
    })),
  };
}

function updateRoutingConnectionRows(project, rows, fields, expectedStamp) {
  if (expectedStamp !== undefined && expectedStamp !== routingInputStamp(project)) return connectionFailure(project, "stale");
  if (!rows || !fields || typeof fields !== "object" || Array.isArray(fields)) return connectionFailure(project, "connectionSelection");
  const editable = editableConnectionFields(rows);
  const keys = Object.keys(fields);
  if (keys.some(key => !editable.includes(key))) return connectionFailure(project, "connectionSelection");
  if (keys.includes("label") && (typeof fields.label !== "string" || !fields.label.trim()) || keys.includes("status") && !CONNECTION_STATUSES.includes(fields.status)) return connectionFailure(project);
  if (rows.some(({ markId }) => {
    const mark = project.marks.find(item => item.id === markId);
    return !mark || keys.includes("channel") && (!Number.isInteger(fields.channel) || fields.channel < 1 || fields.channel > typeChannels(project, mark.typeId));
  })) return connectionFailure(project, "classicAssignment");
  let current = project;
  if (keys.includes("status")) {
    for (const { row, inputModule } of rows) {
      if (row.draftId) continue;
      const cable = current.routingCables.find(item => item.id === row.cableId);
      const applied = routingConnectionStatusChange(current, { ...row, status: cable.status }, fields, inputModule);
      if (applied.problems.length) return { ...applied, project, changed: false };
      current = applied.project;
    }
  }
  const nodes = new Map();
  const cables = new Map();
  for (const { markId, row: original } of rows) {
    const row = routingMarkConnections(current, markId).find(item => connectionTargetMatches(item, routingConnectionTarget(original))) || original;
    if (row.draftId) {
      const node = current.routingNodes.find(item => item.id === row.draftId);
      const connection = { ...node.data.connection, ...fields };
      nodes.set(node.id, { ...node, label: connection.label, data: { ...node.data, connection } });
      continue;
    }
    if (keys.includes("label")) {
      const cable = current.routingCables.find(item => item.id === row.cableId);
      cables.set(cable.id, { ...cable, label: fields.label });
    }
    if (keys.includes("channel")) {
      const node = nodes.get(row.node.id) || row.node;
      if (row.port) nodes.set(node.id, { ...node, ports: node.ports.map(port => port.id === row.port.id ? { ...port, channel: fields.channel } : port) });
      else nodes.set(node.id, { ...node, data: { ...node.data, reservedChannel: fields.channel } });
    }
  }
  const result = applyRoutingPatch(current, { put: { routingNodes: [...nodes.values()], routingCables: [...cables.values()] } });
  return result.problems.length ? { ...result, project, changed: false } : { ...result, changed: result.project !== project };
}

export function updateRoutingSelection(project, ids, changes) {
  const rows = selectionConnectionRows(project, ids, changes?.system, changes?.targets);
  return updateRoutingConnectionRows(project, rows, changes?.fields, changes?.expectedStamp);
}

export function updateRoutingConnection(project, markId, target, fields, options = {}) {
  const row = routingMarkConnections(project, markId).find(row => connectionTargetMatches(row, target));
  return updateRoutingConnectionRows(project, row ? [{ markId, row, inputModule: options.inputModule }] : null, fields, options.expectedStamp);
}

const routingSameBusEndpoint = (a, b) => a?.nodeId === b?.nodeId && a?.portId === b?.portId;

export function updateRoutingBus(project, lineId, input, options = {}) {
  const line = project.routingLines?.find(item => item.id === lineId && BUS_SYSTEMS.includes(item.system));
  if (!line || !input?.settings || !Array.isArray(input.members) ||
    input.members.length !== line.members.length || input.members.some((member, index) => !routingSameBusEndpoint(member, line.members[index]))) return connectionFailure(project);
  const node = project.routingNodes.find(item => item.id === line.source.nodeId);
  const source = input.source || line.source;
  const port = node?.ports?.find(item => item.id === source.portId && item.kind === line.system);
  if (input.source && (!port || node.id !== source.nodeId || input.members.some(member => routingSameBusEndpoint(member, source)))) return connectionFailure(project, "connectionSelection");
  const redirect = end => routingSameBusEndpoint(end, line.source) ? { ...end, ...source } : end;
  const cables = routingSameBusEndpoint(line.source, source) ? [] : (project.routingCables || [])
    .filter(cable => cable.roles.some(role => role.lineId === lineId))
    .map(cable => ({
      ...cable, from: redirect(cable.from), to: redirect(cable.to),
      roles: cable.roles.map(role => role.lineId === lineId ? { ...role, coreMap: role.coreMap.map(core => ({ ...core, from: redirect(core.from), to: redirect(core.to) })) } : role),
    }));
  const key = line.system === "dali" ? "dali" : "modbus";
  const settings = { ...input.settings };
  if (key === "modbus") settings.segments = (settings.segments || []).map(segment => ({
    ...segment, points: segment.points.map(point => ({ ...redirect(point), ...(point.tap ? { tap: redirect(point.tap) } : {}) })),
  }));
  const next = { ...line, label: input.label?.trim() || line.label, topology: input.topology || line.topology,
    source, members: input.members, settings: { ...line.settings, [key]: settings } };
  let ports = input.portLabel?.trim() && port && input.portLabel.trim() !== port.label
    ? [{ ...node, ports: node.ports.map(item => item.id === port.id ? { ...item, label: input.portLabel.trim() } : item) }] : [];
  if (input.extraPort?.label?.trim()) {
    const member = line.members.find(end => end.nodeId === input.extraPort.nodeId);
    const owner = member && project.routingNodes.find(item => item.id === member.nodeId && item.position);
    if (line.system !== "modbusRtu" || !owner) return connectionFailure(project, "connectionSelection");
    const writer = connectionWriter(project);
    writer.extraPort(owner.id, { label: input.extraPort.label.trim() }, { portKind: line.system });
    ports = [...ports, ...writer.put.routingNodes];
  }
  return applyRoutingPatch(project, { put: { routingLines: [next], routingCables: cables, routingNodes: ports } }, options);
}

export function updateDaliCableMode(project, cableId, input, options = {}) {
  const cable = project.routingCables?.find(item => item.id === cableId);
  const line = cable && project.routingLines.find(item => item.system === "dali" && cable.roles.some(role => role.lineId === item.id));
  if (!line || !["shared", "separate"].includes(input?.mode)) return connectionFailure(project);
  const powerRole = cable.roles.find(role => project.routingLines.some(item => item.id === role.lineId && item.system === "power" && item.settings.daliShared === true));
  const oldPower = project.routingLines.find(item => item.id === powerRole?.lineId);
  if (input.mode === "separate") {
    if (!oldPower) return { project, changed: false, problems: [] };
    const updated = { ...cable, roles: cable.roles.filter(role => role !== powerRole), daliSharing: null };
    const usedElsewhere = project.routingCables.some(other => other.id !== cable.id && other.roles.some(role => role.lineId === oldPower.id));
    return applyRoutingPatch(project, { put: { routingCables: [updated] }, ...(!usedElsewhere ? { remove: { routingLines: [oldPower.id] } } : {}) }, options);
  }

  const { insulation, construction, equipment, passport, powerLabel, daliCores, powerCores } = input;
  const functions = ["phase", "neutral", ...(powerCores?.earth?.trim() ? ["earth"] : [])];
  const cores = [...daliCores || [], ...functions.map(name => powerCores?.[name])].map(value => typeof value === "string" ? value.trim() : "");
  if (insulation !== true || construction !== true || equipment !== true || typeof passport !== "string" || !passport.trim() ||
      typeof powerLabel !== "string" || !powerLabel.trim() || !Array.isArray(daliCores) || daliCores.length !== 2 ||
      cores.some(value => !value) || new Set(cores.map(value => value.toLowerCase())).size !== cores.length ||
      cable.roles.some(role => role.lineId !== line.id && role !== powerRole) || cable.from.nodeId === cable.to.nodeId ||
      (oldPower && project.routingCables.some(item => item.id !== cable.id && item.roles.some(role => role.lineId === oldPower.id)))) {
    return connectionFailure(project, "daliSharing");
  }
  const nodes = [cable.from, cable.to].map(end => project.routingNodes.find(item => item.id === end.nodeId && item.ports?.some(port => port.id === end.portId && port.kind === "dali")));
  if (nodes.some(node => !node?.position)) return connectionFailure(project, "connectionPosition");
  const writer = connectionWriter(project);
  const signal = functionName => ({ signal: functionName, purpose: functionName });
  const powerEnds = oldPower ? [oldPower.source, powerRole.coreMap[0].to].map(end => ({ nodeId: end.nodeId, portId: end.portId })) :
    nodes.map(node => writer.extraPort(node.id, { label: powerLabel }, { portKind: "power", signals: functions.map(signal) }));
  for (const [i, end] of [cable.from, cable.to].entries()) {
    const node = (writer.put.routingNodes || []).find(item => item.id === end.nodeId) || { ...nodes[i] };
    node.ports = node.ports.map(port => port.id === end.portId ? { ...port, signals: [...port.signals.filter(contact => !["da1", "da2"].includes(contact.signal)), ...["da1", "da2"].map(signal)] } :
      port.id === powerEnds[i].portId ? { ...port, signals: functions.map(signal) } : port);
    if (!(writer.put.routingNodes || []).some(item => item.id === node.id)) (writer.put.routingNodes ||= []).push(node);
  }
  const coreMap = (ends, signals, first) => signals.map((name, i) => ({
    core: cores[first + i], function: name, from: { ...ends[0], signal: name }, to: { ...ends[1], signal: name },
  }));
  const active = cable.status === "connected";
  const power = oldPower ? { ...oldPower, label: powerLabel.trim(), members: active ? [powerEnds[1]] : [] } :
    writer.line(powerLabel.trim(), "power", "pointToPoint", powerEnds[0], active ? [powerEnds[1]] : [], { daliShared: true });
  if (oldPower) writer.put.routingLines = [power];
  writer.put.routingCables = [{
    ...cable, daliSharing: { insulation, construction, equipment, passport: passport.trim() }, roles: [
      { lineId: line.id, coreMap: coreMap([cable.from, cable.to], ["da1", "da2"], 0) },
      { lineId: power.id, coreMap: coreMap(powerEnds, functions, 2) },
    ],
  }];
  return writer.finish(options);
}
