import { routingContactSnapshot, routingContactMode, routingLineContacts, routingContactPortBridges, routingBusConductorPaths } from "./contactPaths.js";
import { routingTerminalProblems, routingContactGraphWithin } from "./terminals.js";
import { routingNetworkProblems } from "./network.js";
import { electricalProjectIssues, electricalMarkIsPhysical } from "./electricalProject.js";
import { routingRouteContextStamp, routingRouteStamp, routingIssue, routingInputStamp, routingStampDigest, routingInputStampScope } from "./model.js";
// Геометрические и протокольные проверки маршрутов.
import { buildRoutingGeometry, routingCablePath, routingLedGeometry } from "./geometry.js";
import { classicCircuitProblems } from "./connections.js";
import { routingLayoutProblems } from "./layout.js";

const routingDaliGuide = "https://www.dali-alliance.org/data/downloadables/3/4/8/dali-quick-start-guide_public-v1_1_april-2023.pdf";
const routingDaliLength = "https://www.dali-alliance.org/tech-notes/cable-length.html";
const routingModbusGuide = "https://www.modbus.org/file/secure/modbusoverserial.pdf";
const routingPortKey = end => end && end.nodeId !== "0" && end.portId !== "0" && end.portId ? end.nodeId + "/" + end.portId : null;
const routingBusRefs = end => routingPortKey(end) ? [{ collection: "routingNodes", id: end.nodeId }, { collection: "routingPorts", id: end.portId }] : [];
const routingBusKnown = value => Number.isFinite(value) && value >= 0;
const routingBusInteger = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const routingBusList = value => Array.isArray(value) ? value : [];
const routingBusSource = value => typeof value === "string" && value.trim();
const routingBusPort = (nodes, end) => routingPortKey(end) && nodes.get(end.nodeId)?.ports?.find(port => port.id === end.portId);

function routingLineIssue(line, out) {
  return (key, severity, field, refs = [], evidence = {}, ruleId = key, source = line.system === "dali" ? routingDaliGuide : routingModbusGuide) => {
    const code = (line.system === "dali" ? "dali" : "modbus") + "." + key;
    out.push({ key: "routingLines:" + line.id + ":" + code + ":" + field, code, severity, scope: "routing",
      field, refs: [{ collection: "routingLines", id: line.id }, ...refs],
      messageKey: "routingBus.problems." + key, args: { line: line.label, ...evidence }, ruleId,
      evidence: { ...evidence, source } });
  };
}

function routingBusEdges(project, line, cables, nodes, lengthOf, issue) {
  const graph = new Map();
  const links = [];
  const add = (from, to, edge) => {
    if (!graph.has(from)) graph.set(from, []);
    graph.get(from).push({ to, ...edge });
  };
  for (const cable of cables) {
    if (cable.status !== "connected") continue;
    const role = cable.roles.find(item => item.lineId === line.id);
    const mapped = role.coreMap.filter(core => core.from?.portId && core.to?.portId);
    const from = mapped[0]?.from || cable.from;
    const to = mapped[0]?.to || cable.to;
    const a = routingPortKey(from), b = routingPortKey(to);
    const refs = [{ collection: "routingCables", id: cable.id }];
    if (!routingBusPort(nodes, from) || !routingBusPort(nodes, to) || mapped.some(core => routingPortKey(core.from) !== a || routingPortKey(core.to) !== b)) {
      issue("cablePort", "error", "routingCables." + cable.id, refs);
      continue;
    }
    const edge = { cable, lengthMm: lengthOf(cable) };
    links.push({ a, b, ...edge });
    add(a, b, edge);
    add(b, a, edge);
  }
  const contacts=routingContactMode(project,line)?routingLineContacts(project,line):null;
  if(contacts){
    const checked=routingBusConductorPaths(contacts);
    for(const problem of checked.problems)if(problem.code.startsWith("contact"))issue(problem.code,problem.severity,problem.field||"contacts",problem.refs);
    // Перемычки клемм — только коробки, входящие в эту шину. Иначе чужие
    // силовые коробки проекта попадают в проверяемый граф и рвут его.
    const busNodes=new Set();
    for(const end of [line.source,...(line.members||[]),...(line.settings?.modbus?.segments||[]).flatMap(segment=>segment.points||[])])if(end?.nodeId)busNodes.add(end.nodeId);
    for(const wire of contacts.wires){busNodes.add(wire.from.nodeId);busNodes.add(wire.to.nodeId);}
    const busJunctions=new Set([...busNodes].filter(id=>nodes.get(id)?.kind==="junction"));
    for(const [index,bridge] of routingContactPortBridges(contacts,{nodeIds:busJunctions}).entries()){
      const edge={cable:{id:"terminal:"+line.id+":"+index},lengthMm:0,terminal:true};
      const a=routingPortKey(bridge.from),b=routingPortKey(bridge.to);add(a,b,edge);add(b,a,edge);
    }
  }
  return { graph, links, contacts };
}

function routingBusProfile(project, line, system) {
  const profile = system.profileSnapshot || project.routingProfiles?.find(item => item.id === line.profileId && item.family === "busInterface");
  const data = profile?.data || system.limits || {};
  return { ...data, passport: profile?.source || data.passport };
}

function routingBusAddresses(members, issue, low, high, unitsOf) {
  const addresses = new Map(), counts = new Map();
  for (const member of members) {
    for (const [index, unit] of unitsOf(member).entries()) {
      const field = "members." + member.portId + "." + index;
      const refs = routingBusRefs(member);
      if (!unit.kind) { issue("unitKind", "incomplete", field, refs); continue; }
      counts.set(unit.kind, (counts.get(unit.kind) || 0) + 1);
      const { address } = unit;
      if (address == null) issue("addressMissing", "incomplete", field, refs);
      else if (!routingBusInteger(address, low, high)) issue("invalidAddress", "error", field, refs, { address, low, high });
      else {
        const key = unit.kind + ":" + address;
        const duplicates = addresses.get(key) || [];
        duplicates.push(member);
        addresses.set(key, duplicates);
      }
    }
  }
  for (const [key, owners] of addresses) {
    if (owners.length > 1) issue("duplicateAddress", "error", key, owners.flatMap(routingBusRefs), { address: key.split(":")[1] });
  }
  return counts;
}

function routingDaliPaths(graph, issue, terminals, links, profile) {
  const root = terminals[0];
  const walked = new Set();
  let loop = false;
  // Физическая трасса может иметь сколько угодно общих участков. Здесь идут
  // только электрические переходы кабеля между назначенными портами.
  const walk = (start, used, collect) => {
    const todo = [[start, null, 0]];
    let far = [start, 0];
    while (todo.length) {
      const [at, previous, distance] = todo.pop();
      if (used.has(at)) { if (collect) loop = true; continue; }
      used.add(at);
      if (distance > far[1]) far = [at, distance];
      for (const edge of graph.get(at) || []) if (edge.cable.id !== previous) todo.push([edge.to, edge.cable.id, distance + (edge.lengthMm || 0)]);
    }
    return far;
  };
  const [far] = walk(root, walked, true);
  if (loop) issue("topology", "error", "topology");
  if (terminals.some(port => !walked.has(port)) || [...graph.keys()].some(port => !walked.has(port))) issue("disconnected", "error", "topology");
  const knownLength = links.length && links.every(edge => routingBusKnown(edge.lengthMm));
  const knownCable = links.every(edge => {
    const cable = edge.cable.busCable || edge.cable.profileSnapshot?.data;
    return routingBusSource(cable?.passport) && cable.adjacentPair === true && routingBusKnown(cable.crossSectionMm2) && cable.crossSectionMm2 > 0;
  });
  // Предел между крайними приборами — паспортный параметр WB-DALI3.
  // Сумма ветвей проверяется только там, где паспорт называет её отдельным
  // пределом; её отсутствие не делает расчёт неполным.
  if (!knownLength || !knownCable || !routingBusKnown(profile.maxPathMm) || !routingBusSource(profile.passport)) {
    issue("length", "incomplete", "settings.dali.limits", [], {}, "dali.product.cableLength", profile.passport || routingDaliLength);
  }
  if (!knownLength || loop) return;
  const [, distanceMm] = walk(far, new Set(), false);
  const totalMm = links.reduce((sum, edge) => sum + edge.lengthMm, 0);
  if (knownCable && routingBusKnown(profile.maxPathMm) && distanceMm > profile.maxPathMm || knownCable && routingBusKnown(profile.maxTotalMm) && totalMm > profile.maxTotalMm) {
    issue("lengthLimit", "error", "settings.dali.limits", [], { distanceMm, totalMm }, "dali.product.cableLength", profile.passport);
  }
  if (knownCable && links.every(edge => (edge.cable.busCable || edge.cable.profileSnapshot?.data).crossSectionMm2 === 1.5) && profile.maximumMa === 250 && distanceMm > 300000) {
    issue("lengthGuide", "warning", "settings.dali.limits", [], { distanceMm }, "dali.alliance.cableLength", routingDaliLength);
  }
}

function routingDaliChecks(project, line, members, wired, issue) {
  const settings = line.settings?.dali || {};
  const profile = routingBusProfile(project, line, settings);
  const units = routingBusAddresses(members.filter(member => member.dali?.role !== "supply"), issue, 0, 63, member => {
    const details = routingBusList(member.dali?.units);
    const refs = routingBusRefs(member);
    if (!details.length) issue("unitMissing", "incomplete", "members." + member.portId, refs);
    return details.map((unit, index) => {
      const field = "members." + member.portId + ".units." + index;
      const seen = new Set();
      for (const instance of routingBusList(unit.instances)) {
        if (unit.kind !== "device" || !routingBusInteger(instance.number, 0, 31) || seen.has(instance.number)) {
          issue("instance", "error", field + "." + instance.number, refs);
        }
        seen.add(instance.number);
      }
      return { ...unit, kind: ["gear", "device"].includes(unit.kind) ? unit.kind : null };
    });
  });
  for (const kind of ["gear", "device"]) {
    const count = units.get(kind) || 0;
    const limit = profile[kind === "gear" ? "maxGear" : "maxDevices"];
    if (count > 64) issue("capacity", "error", kind, [], { count, limit: 64 }, "dali.alliance.addressCapacity");
    if (!routingBusKnown(limit) || !routingBusSource(profile.passport)) issue("productCapacity", "incomplete", kind);
    else if (count > limit) issue("capacity", "error", kind + ".product", [], { count, limit }, "dali.product.addressCapacity", profile.passport);
  }

  const supply = settings.supply;
  const supplyPort = supply?.kind === "external" ? supply.endpoint : line.source;
  const validSupply = ["integrated", "external"].includes(supply?.kind) && routingPortKey(supplyPort) &&
    (supply.kind === "integrated" || wired.graph.has(routingPortKey(supplyPort))) && routingBusSource(supply.source) &&
    routingBusKnown(supply.guaranteedMa) && routingBusKnown(supply.maximumMa);
  if (!validSupply || !members.filter(member => member.dali?.role !== "supply").every(member => routingBusKnown(member.dali?.currentMa) && routingBusSource(member.dali?.passport))) {
    issue("current", "incomplete", "settings.dali.supply", routingBusRefs(supplyPort), {}, "dali.product.current", supply?.source);
  } else {
    const currentMa = members.reduce((sum, member) => sum + (member.dali?.role === "supply" ? 0 : member.dali.currentMa), 0);
    if (currentMa > supply.guaranteedMa || supply.guaranteedMa > supply.maximumMa) issue("current", "error", "settings.dali.supply", routingBusRefs(supplyPort), { currentMa, limitMa: supply.guaranteedMa }, "dali.product.current", supply.source);
  }
  const additionalSupplies = members.filter(member => member.dali?.role === "supply" && wired.graph.has(routingPortKey(member)) && routingPortKey(member) !== routingPortKey(supplyPort));
  for (const member of additionalSupplies) issue("current", "incomplete", "members." + member.portId + ".dali.supply", routingBusRefs(member), {}, "dali.product.current");
  // Additional-source coordination is unsupported. Even documented ratings do
  // not grant complete, but a known maximum subtotal already exceeding 250 mA fails.
  const maximumMa = [supply, ...additionalSupplies.map(member=>member.dali.supply)].reduce((sum, item)=>sum+(routingBusKnown(item?.maximumMa)?item.maximumMa:0),0);
  if (maximumMa > 250) issue("supplyLimit", "error", "settings.dali.supply.maximumMa", additionalSupplies.flatMap(routingBusRefs), { maximumMa, limitMa: 250 }, "dali.alliance.supplyMaximum");
  if (!routingBusList(profile.topologies).length || !routingBusSource(profile.passport)) issue("productTopology", "incomplete", "topology");
  else if (!profile.topologies.includes(line.topology)) issue("topology", "error", "topology.product", [], {}, "dali.product.topology", profile.passport);
  routingDaliPaths(wired.graph, issue, [line.source, ...members, ...(supply?.kind === "external" && supplyPort ? [supplyPort] : [])].map(routingPortKey), wired.links, { ...profile, maximumMa: supply?.maximumMa });
}

// Объект неизменяем: любая правка приходит новым `project`. Повторный
// полный расчёт того же объекта — чистая трата времени (панель предупреждений
// спрашивает его на каждую перерисовку). Внешние входы (готовая геометрия,
// готовые issues, длина кабеля) кэш не используют.
let routingValidateCache = null;
export function validateRouting(project, context = {}) {
  // Готовая геометрия того же объекта — не повод считать заново: кэш хранит
  // результат, собранный на кэшированной геометрии проекта. Внешними остаются
  // только готовые issues и длина кабеля (их источник — вызывающий).
  const external = Boolean(context.issues || context.cableLength);
  if (!external && routingValidateCache?.project === project) return routingValidateCache.issues;
  // Область живёт только до возврата из проверки. Её разделяют рабочий
  // поток, резервный синхронный путь и выпуск ведомостей.
  return routingContactGraphWithin(project, () => routingInputStampScope(project,
    () => validateRoutingSnapshot(project, context, external)));
}

function validateRoutingSnapshot(project, context, external) {
  const geometry = context.geometry || buildRoutingGeometry(project);
  const issues = [...(geometry.problems || []), ...routingLedChecks(project, geometry), ...routingNetworkProblems(project)];
  // Физическая раскладка: только настроенные участки. Старый объект без неё
  // не получает сотни «не задано» — состояние показывается отдельно.
  issues.push(...routingLayoutProblems(project).map(problem => ({
    ...routingIssue(problem.code, "layout", problem.refs),
    severity: problem.code === "layoutWidthExceeded" || problem.code === "fasteningWidthExceeded" ? "error" : "incomplete",
    args: { used: Math.round(problem.usedMm || 0), available: Math.round(problem.availableMm || 0), deficit: Math.round(problem.deficitMm || 0) },
  })));
  if(routingContactMode(project))issues.push(...routingTerminalProblems(project));
  const hasElectricalProject=project.marks?.some(mark=>mark.electrical)||(project.routingLines||[]).some(line=>line.settings?.powerGroup)||(project.routingNodes||[]).some(node=>node.data?.serviceAccess||node.ports?.some(port=>port.ioBinding));
  if(hasElectricalProject)issues.push(...electricalProjectIssues(project).map(issue=>({...issue,scope:"topology"})));
  if (Array.isArray(geometry.segments)) for (const cable of project.routingCables || []) issues.push(...routingCablePath(project, cable.id, geometry).problems);
  const routeContext = routingRouteContextStamp(project);
  for (const cable of project.routingCables || []) if (cable.review?.routeStamp && cable.review.routeStamp !== routingRouteStamp(project, cable, routeContext)) issues.push({ ...routingIssue("routeStale", "review.routeStamp", [{ collection: "routingCables", id: cable.id }]), key: "routing:routeStale:routingCables:" + cable.id, severity: "incomplete" });
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const lines = project.routingLines || [];
  // Lost references stay on their physical owner and remain addressable for repair.
  const endpointCheck = (end, owner, field, requirePort) => {
    const node = nodes.get(end?.nodeId);
    const missing = !node ? "nodeId" : requirePort || end?.portId != null ? !routingBusPort(nodes, end) ? "portId" : null : null;
    if (missing) issues.push({...routingIssue("reference", field + "." + missing, [owner]),
      key: owner.collection + ":" + owner.id + ":reference:" + field + "." + missing, scope:"topology"});
  };
  for (const line of lines) {
    if(!(line.settings?.powerGroup && line.source.nodeId==="0" && !(project.routingCables||[]).some(c=>c.roles.some(r=>r.lineId===line.id))))endpointCheck(line.source, {collection:"routingLines",id:line.id}, "source", true);
    for (const [index, member] of (line.members || []).entries()) endpointCheck(member, {collection:"routingLines",id:line.id}, "members." + index, true);
  }
  for (const cable of project.routingCables || []) {
    const owner = {collection:"routingCables",id:cable.id};
    endpointCheck(cable.from, owner, "from", cable.status === "connected");
    endpointCheck(cable.to, owner, "to", cable.status === "connected");
    for (const [roleIndex, role] of (cable.roles || []).entries()) {
      const field = "roles." + roleIndex;
      if (!lines.some(line => line.id === role.lineId)) issues.push({...routingIssue("reference", field + ".lineId", [owner]),key:"routingCables:" + cable.id + ":reference:" + field,scope:"topology"});
      for (const [coreIndex, core] of (role.coreMap || []).entries()) for (const side of ["from","to"]) {
        if (core[side]) endpointCheck(core[side], owner, field + ".coreMap." + coreIndex + "." + side, true);
      }
    }
  }
  const owners = new Map();
  const busLines = lines.filter(line => ["dali", "modbusRtu"].includes(line.system));
  for (const line of busLines) {
    const ports = new Set([line.source, ...line.members, ...(line.settings?.modbus?.segments || []).flatMap(segment => segment.points || [])].map(routingPortKey).filter(Boolean));
    for (const port of ports) {
      const used = owners.get(port) || [];
      used.push(line.id);
      owners.set(port, used);
    }
  }
  const cablesByLine = new Map();
  for (const cable of project.routingCables || []) {
    for (const role of cable.roles) {
      if (!cablesByLine.has(role.lineId)) cablesByLine.set(role.lineId, []);
      cablesByLine.get(role.lineId).push(cable);
    }
  }
  for (const line of lines) {
    issues.push(...classicCircuitProblems(project, line.id));
    if (!["dali", "modbusRtu"].includes(line.system)) continue;
    const issue = routingLineIssue(line, issues);
    const port = routingBusPort(nodes, line.source);
    const key = routingPortKey(line.source);
    if (!port || port.kind !== line.system && port.protocol !== line.system) issue("port", "error", "source", routingBusRefs(line.source));
    if (owners.get(key)?.length > 1) issue("duplicatePort", "error", "source", routingBusRefs(line.source));
    if (!port || port.kind !== line.system && port.protocol !== line.system) issue("sourcePort", "error", "source", routingBusRefs(line.source));
    else if (owners.get(key)?.some(id => id !== line.id)) issue("sourceConflict", "error", "source", [...routingBusRefs(line.source), ...owners.get(key).filter(id=>id!==line.id).map(id=>({collection:"routingLines",id}))]);
    const cables = cablesByLine.get(line.id) || [];
    const lengthOf = cable => {
      const routeMm = context.cableLength ? context.cableLength(cable) : routingCablePath(project, cable.id, geometry).lengthMm;
      const values = ["startAllowanceMm","endAllowanceMm","otherInstalledAllowanceMm"].map(field=>{
        const value = Object.hasOwn(cable.allowance || {},field) ? cable.allowance[field] : project.routingSettings?.[field];
        if (!routingBusKnown(value)) issue("length", "incomplete", "allowance." + field, [{collection:"routingCables",id:cable.id}]);
        return value;
      });
      return routingBusKnown(routeMm) && values.every(routingBusKnown) ? routeMm + values.reduce((sum,value)=>sum+value,0) : null;
    };
    const wired = routingBusEdges(project, line, cables, nodes, lengthOf, issue);
    if (line.system === "dali") {
      for (const cable of cables) {
        const other = cable.roles.filter(role => role.lineId !== line.id);
        if (!other.length && !cable.daliSharing) continue;
        const data = cable.daliSharing;
        const assigned = cable.roles.flatMap(role => role.coreMap.map(core => core.core?.trim().toLowerCase()));
        const functions = role => new Set(role?.coreMap.map(core => core.function));
        const dali = functions(cable.roles.find(role => role.lineId === line.id));
        const power = functions(other[0]);
        const complete = data?.insulation === true && data.construction === true && data.equipment === true && routingBusSource(data.passport) &&
          other.length === 1 && lines.some(item => item.id === other[0].lineId && item.system === "power") &&
          dali.has("da1") && dali.has("da2") && power.has("phase") && power.has("neutral") &&
          assigned.every(Boolean) && new Set(assigned).size === assigned.length;
        if (!complete) issue("sharedCable", "error", "cable." + cable.id, [{ collection: "routingCables", id: cable.id }], {}, "dali.project.sharedCable", data?.passport);
      }
    }
    const reserved = new Set(cables.filter(cable => cable.status === "reserve").map(cable => routingPortKey(cable.to)));
    const members = line.members.filter(member => !reserved.has(routingPortKey(member)) || wired.graph.has(routingPortKey(member)));
    for (const member of members) {
      const memberPort = routingBusPort(nodes, member);
      if (owners.get(routingPortKey(member))?.length > 1) issue("duplicatePort", "error", "members." + member.portId, routingBusRefs(member));
      if (!memberPort || memberPort.kind !== line.system && memberPort.protocol !== line.system) issue("memberPort", "error", "members." + member.portId, routingBusRefs(member));
    }
    if (line.system === "dali") routingDaliChecks(project, line, members, wired, issue);
    else routingModbusChecks(project, line, members, wired, nodes, issue);
  }
  if (!external) routingValidateCache = { project, issues };
  return issues;
}

const routingModbusFormat = ["baud", "parity", "dataBits", "stopBits"];
function routingModbusSerial(serial, issue, field, refs, expected) {
  if (!routingModbusFormat.every(key => serial?.[key] != null)) issue("serialMissing", "incomplete", field, refs);
  else if (!routingBusInteger(serial.baud, 1, Number.MAX_SAFE_INTEGER) || !["even", "odd", "none"].includes(serial.parity) ||
    serial.dataBits !== 8 || serial.stopBits !== (serial.parity === "none" ? 2 : 1)) issue("serialFormat", "error", field, refs, {}, "modbus.serial.2.5.1");
  else if (expected && routingModbusFormat.some(key => expected[key] != null && serial[key] !== expected[key])) issue("serialMismatch", "error", field, refs, {}, "modbus.serial.2.5");
}

function routingModbusChecks(project, line, members, wired, nodes, issue) {
  const settings = line.settings?.modbus || {};
  const defaultProfile = routingBusProfile(project, line, settings);
  routingBusAddresses(members.filter(member => member.modbus?.role !== "repeater"), issue, 1, 247, member => [{ kind: "device", address: member.modbus?.address }]);
  routingModbusSerial(settings.serial, issue, "settings.modbus.serial", routingBusRefs(line.source));
  const terminalCheck = (terminal, field, end) => {
    const values = ["d0", "d1", "common"].map(key => terminal?.[key]);
    if (!values.every(routingBusSource)) issue("terminals", "incomplete", field, routingBusRefs(end));
    else if (new Set(values).size !== values.length) issue("terminals", "error", field, routingBusRefs(end));
  };
  terminalCheck(settings.terminals, "settings.modbus.terminals", line.source);
  for (const member of members) {
    if (member.modbus?.role !== "repeater") routingModbusSerial(member.modbus?.serial, issue, "members." + member.portId, routingBusRefs(member), settings.serial);
    terminalCheck(member.modbus?.terminals, "members." + member.portId + ".terminals", member);
  }
  const assigned = new Map();
  const reachedCables = new Set();
  const segments = routingBusList(settings.segments);
  const reserved = new Set((project.routingCables || []).filter(cable => cable.status === "reserve" && cable.roles.some(role => role.lineId === line.id)).map(cable => routingPortKey(cable.to)));
  if (!segments.length) issue("segments", "incomplete", "settings.modbus.segments");

  function edgeBetween(from, to, field) {
    let matches=(wired.graph.get(from)||[]).filter(edge=>edge.to===to);
    let path=matches.length===1?[matches[0]]:null;
    if(wired.contacts){
      const paths=new Map([[from,[]]]),queue=[from];let ambiguous=false;
      for(const at of queue)for(const edge of wired.graph.get(at)||[]){
        if(paths.get(at).at(-1)?.cable.id===edge.cable.id)continue;
        if(edge.to!==to&&nodes.get(edge.to.split("/")[0])?.kind!=="junction")continue;
        if(paths.has(edge.to)){ambiguous=true;continue;}
        paths.set(edge.to,[...paths.get(at),edge]);queue.push(edge.to);
      }
      path=ambiguous?null:paths.get(to)||null;
    }
    if(!path){issue("segmentOrder","error",field);return null;}
    let length=0;
    for(const edge of path){
      if(edge.terminal)continue;
      if(reachedCables.has(edge.cable.id))issue("segmentOrder","error",field);
      reachedCables.add(edge.cable.id);
      const cable=edge.cable,passport=cable.busCable||cable.profileSnapshot?.data;
      if(!routingBusSource(passport?.passport)||passport.rs485Compatible!==true)issue("cablePassport",passport?.rs485Compatible===false?"error":"incomplete",field+"."+cable.id,[{collection:"routingCables",id:cable.id}]);
      length=length===null||!routingBusKnown(edge.lengthMm)?null:length+edge.lengthMm;
    }
    return length;
  }

  for (const [index, segment] of segments.entries()) {
    const field = "settings.modbus.segments." + index;
    const points = routingBusList(segment.points).filter(point => {
      const port = routingPortKey(point);
      return !reserved.has(port) || wired.graph.has(port);
    });
    const trunk = points.filter(point => !point.tap);
    const trunkKeys = new Set(trunk.map(routingPortKey));
    const profile = segment.limits || defaultProfile;
    if (trunk.length < 2) issue("segments", "incomplete", field);
    let trunkLengthMm = 0;
    const stubLengths = [];
    for (const [order, point] of points.entries()) {
      const pointField = field + ".points." + order;
      const refs = routingBusRefs(point);
      const key = routingPortKey(point);
      const port = routingBusPort(nodes, point);
      if (!port || !["modbusRtu", "busJunction"].includes(port.kind) && port.protocol !== "modbusRtu") issue("memberPort", "error", pointField, refs);
      if (assigned.has(key)) issue("segmentOrder", "error", pointField, refs);
      assigned.set(key, index);
      const end = trunk.length > 1 && (point === trunk[0] || point === trunk.at(-1));
      if (point.terminated == null) issue("termination", "incomplete", pointField, refs, {}, "modbus.serial.3.4.5");
      else if (point.terminated === true && !end || point.terminated === false && end) issue("termination", "error", pointField, refs, {}, "modbus.serial.3.4.5");
      if (point.terminated === true) {
        const valid = routingBusKnown(point.terminationOhm) && routingBusKnown(profile.minTerminationOhm) && routingBusKnown(profile.maxTerminationOhm) && routingBusSource(profile.passport);
        if (!valid || point.terminationOhm < profile.minTerminationOhm || point.terminationOhm > profile.maxTerminationOhm) issue("terminationOhm", valid ? "error" : "incomplete", pointField, refs, {}, "modbus.product.termination", profile.passport);
      }
      if (point.tap) {
        const tap = routingPortKey(point.tap);
        if (!trunkKeys.has(tap)) issue("segmentOrder", "error", pointField, refs);
        else stubLengths.push(edgeBetween(tap, key, pointField));
      }
    }
    for (let i = 1; i < trunk.length; i++) {
      const length = edgeBetween(routingPortKey(trunk[i - 1]), routingPortKey(trunk[i]), field + ".trunk." + i);
      trunkLengthMm = routingBusKnown(length) ? trunkLengthMm + length : NaN;
    }
    const electrical = points.filter(point => routingBusPort(nodes, point)?.kind !== "busJunction");
    const unitLoad = electrical.reduce((sum, point) => sum + (routingBusSource(point.passport) && routingBusKnown(point.unitLoad) ? point.unitLoad : NaN), 0);
    const budget = profile.maxUnitLoad;
    if (!routingBusKnown(unitLoad) || !routingBusKnown(budget) || !routingBusKnown(profile.maxDevices) || !routingBusSource(profile.passport)) issue("unitLoad", "incomplete", field, [], {}, "modbus.product.segmentLoad", profile.passport);
    else if (unitLoad > budget || electrical.length > profile.maxDevices) issue("unitLoad", "error", field, [], { unitLoad, budget, count: electrical.length, limit: profile.maxDevices }, "modbus.product.segmentLoad", profile.passport);
    for (const [kind, measured, limit] of [["trunk", [trunkLengthMm], profile.maxTrunkMm], ["stub", stubLengths, profile.maxStubMm]]) {
      if (!measured.length) continue;
      if (!measured.every(routingBusKnown) || !routingBusKnown(limit) || !routingBusSource(profile.passport)) issue("segmentLength", "incomplete", field + "." + kind, [], {}, "modbus.product.segmentLength", profile.passport);
      else if (measured.some(length => length > limit)) issue("segmentLength", "error", field + "." + kind, [], { lengthMm: Math.max(...measured), limit }, "modbus.product.segmentLength", profile.passport);
    }
  }

  const root = assigned.get(routingPortKey(line.source));
  const connected = new Set(root == null ? [] : [root]);
  const bridges = routingBusList(settings.repeaters).map((repeater, i) => {
    const a = assigned.get(routingPortKey(repeater.from)), b = assigned.get(routingPortKey(repeater.to));
    const na = nodes.get(repeater.from?.nodeId);
    const nb = nodes.get(repeater.to?.nodeId);
    const sameEquipment = na && nb && (na === nb || na.host?.markId && na.host.markId !== "0" && na.host.markId === nb.host?.markId);
    const refs = [...routingBusRefs(repeater.from), ...routingBusRefs(repeater.to)];
    const field = "settings.modbus.repeaters." + i;
    if (a == null || b == null || a === b || !sameEquipment) { issue("repeater", "error", field, refs); return null; }
    if (!routingBusSource(repeater.passport)) issue("repeater", "incomplete", field, refs);
    return [a, b];
  }).filter(Boolean);
  let changed;
  do {
    changed = false;
    for (const [a, b] of bridges) {
      if (connected.has(a) === connected.has(b)) continue;
      connected.add(a); connected.add(b); changed = true;
    }
  } while (changed);
  if (segments.length && (connected.size !== segments.length || bridges.length !== segments.length - 1)) issue("repeaterTopology", "error", "settings.modbus.repeaters");
  for (const member of members) {
    if (!connected.has(assigned.get(routingPortKey(member)))) issue("segmentAssignment", segments.length ? "error" : "incomplete", "members." + member.portId, routingBusRefs(member));
  }
  if (segments.length && wired.links.some(edge => !reachedCables.has(edge.cable.id))) issue("segmentOrder", "error", "settings.modbus.segments.cables");
}


function routingLedChecks(project, geometry) {
  const issues = [];
  for (const section of project.routingLedSections || []) {
    const add = (code, severity, field, refs = []) => issues.push({ ...routingIssue("led." + code, field, [{ collection: "routingLedSections", id: section.id }, ...refs]), key: "routingLedSections:" + section.id + ":" + code + ":" + field, severity, scope: "geometry" });
    const path = routingLedGeometry(project, section.id, geometry);
    for (const problem of path.problems) issues.push(problem.code === "hostStale" ? { ...problem, code: "led.geometryChanged", messageKey: "routing.problems.led.geometryChanged" } : problem);
    const profile = section.profileSnapshot?.data || {};
    if (!["mono", "cct", "rgb", "rgbw", "rgbcct"].includes(profile.mode)) add("mode", "incomplete", "profileSnapshot.data.mode");
    const supply = project.routingNodes?.find(n => n.id === section.powerSupplyNodeId && n.kind === "powerSupply");
    const controller = project.routingNodes?.find(n => n.id === section.controllerNodeId && n.kind === "controller");
    if (!supply) add("supplyMissing", "incomplete", "powerSupplyNodeId");
    if (section.controllerNodeId && !controller) add("controllerMissing", "incomplete", "controllerNodeId");
    if (!section.feedNodeIds.length) add("feedMissing", "incomplete", "feedNodeIds");
    if (Number.isFinite(profile.cutStepMm) && profile.cutStepMm > 0) for (const field of ["start", "end"]) {
      const value = section[field].alongMm / profile.cutStepMm;
      if (Math.abs(value - Math.round(value)) > 1e-8) add("cutStep", "error", field + ".alongMm");
    }
    if (Number.isFinite(profile.maxLengthMm) && path.lengthMm > profile.maxLengthMm) add("maxLength", "error", "end.alongMm");
    if (Number.isFinite(profile.voltageV) && Number.isFinite(supply?.data?.outputVoltageV) && profile.voltageV !== supply.data.outputVoltageV) add("voltage", "error", "powerSupplyNodeId", [{ collection: "routingNodes", id: supply.id }]);
    if (Number.isFinite(profile.voltageV) && Number.isFinite(controller?.data?.voltageV) && profile.voltageV !== controller.data.voltageV) add("voltage", "error", "controllerNodeId", [{ collection: "routingNodes", id: controller.id }]);
  }
  return issues;
}


export const ROUTING_CHECK_METHOD = "routing-checks:2";

// Один набор зависимостей на проход. Отчёты хранят упорядоченные ссылки
// на строки, в том числе общих соседей. structuredClone и Worker сохраняют
// эти ссылки. Между проходами кэш не живёт, в том числе при правке на месте.
function routingCheckDependencies(project) {
  const segments = new Map((project.routingSegments || []).map(s => [s.id, s]));
  const nodes = new Map((project.routingNodes || []).map(n => [n.id, n]));
  const cables = new Map();
  const floors = new Map();
  for (const cable of project.routingCables || []) {
    const { review, ...data } = cable;
    cables.set(cable, data);
    const ids = new Set();
    for (const step of cable.walk) {
      const segment = segments.get(step.segmentId);
      if (!segment) continue;
      for (const id of [segment.fromNodeId, segment.toNodeId]) {
        if (nodes.has(id)) ids.add(nodes.get(id).schemeId);
      }
    }
    floors.set(cable, [...ids]);
  }
  return { project, cables, floors, digests: new WeakMap() };
}

// Раньше каждый inputStamp содержал ещё одну копию нескольких мегабайт
// соседних трасс. Сохраняем состав, порядок и значения всех входов. Отпечаток
// каждой общей строки считается один раз, отдельно от состава конкретной зоны.
function routingCheckStamp(input, dependencies) {
  const digest = row => {
    if (!row || typeof row !== "object") return routingStampDigest(row);
    if (!dependencies.digests.has(row)) dependencies.digests.set(row, routingStampDigest(row));
    return dependencies.digests.get(row);
  };
  const compact = group => Object.fromEntries(Object.entries(group).map(([key, value]) =>
    [key, Array.isArray(value) ? value.map(digest) : value]));
  const scoped = compact(input);
  for (const key of ["physical", "separation"]) if (input[key]) scoped[key] = compact(input[key]);
  return "routing-check:1:" + routingStampDigest(scoped);
}

/** Exact inputs for the chosen area. House state, UI, names of other floors,
 * timestamps and unrelated devices cannot invalidate this report. */
export function routingCheckInput(project, kind, selection = {}, dependencies = routingCheckDependencies(project), compact = false) {
  const all = !Object.keys(selection).length;
  const explicitLines = new Set(selection.lineIds || []);
  const cables = (project.routingCables || []).filter(c => all || (selection.cableIds || []).includes(c.id) || c.roles.some(r => explicitLines.has(r.lineId)));
  const lineIds = new Set([...explicitLines, ...cables.flatMap(c => c.roles.map(r => r.lineId))]);
  const lines = (project.routingLines || []).filter(l => all || lineIds.has(l.id));
  const sections = (project.routingLedSections || []).filter(s => all || (selection.sectionIds || []).includes(s.id) || s.feedNodeIds.some(id => cables.some(c => c.from.nodeId === id || c.to.nodeId === id)));
  const segmentIds = new Set(cables.flatMap(c => c.walk.map(step => step.segmentId)));
  const segments = (project.routingSegments || []).filter(s => segmentIds.has(s.id));
  const nodeIds = new Set([...cables.flatMap(c => [c.from.nodeId, c.to.nodeId]), ...segments.flatMap(s => [s.fromNodeId,s.toNodeId]), ...lines.flatMap(l => [l.source.nodeId,...l.members.map(m => m.nodeId)]), ...sections.flatMap(s => [...s.feedNodeIds,s.powerSupplyNodeId,s.controllerNodeId])]);
  const nodes = (project.routingNodes || []).filter(n => all || nodeIds.has(n.id));
  const markIds = new Set([...nodes.map(n => n.host?.markId), ...sections.map(s => s.markId)]);
  const marks = (project.marks || []).filter(m => markIds.has(m.id));
  const schemeIds = new Set([...nodes.map(n => n.schemeId), ...marks.map(m => m.schemeId)]);
  const outlines = (project.outlines || []).filter(o => schemeIds.has(o.schemeId));
  const physical = {
    singleFloor:project.schemes?.length===1, nodes, segments, marks,
    schemes: (project.schemes || []).filter(s => schemeIds.has(s.id)),
    rooms: (project.rooms || []).filter(r => outlines.some(o => o.roomId === r.id)), outlines,
    walls: (project.walls || []).filter(w => schemeIds.has(w.schemeId)),
    objects: (project.schemeObjects || []).filter(o => nodes.some(n => n.host?.objectId === o.id) || marks.some(m => m.objectId === o.id)),
    datums: (project.routingSettings?.floorDatums || []).filter(d => schemeIds.has(d.schemeId)),
    constraints: (project.routingConstraints || []).filter(c => schemeIds.has(c.schemeId) || schemeIds.has(c.geometry?.toSchemeId)),
  };
  const busLineIds = new Set(lines.filter(line => ["dali","modbusRtu"].includes(line.system)).map(line => line.id));
  const busGeometry = kind === "topology" && busLineIds.size ? buildRoutingGeometry(project) : null;
  const cableData = cables.map(cable => dependencies.cables.get(cable));
  const lineData = lines.map(({ review, ...line }) => ({...line,
    ...(busGeometry && busLineIds.has(line.id) ? {
      // A scoped cable report checks its whole bus. Capture every used length
      // without changing report coverage or introducing additional ID references.
      protocolLengths:(project.routingCables || []).filter(cable => cable.status === "connected" && cable.roles.some(role => role.lineId === line.id)).map(cable => ({
        routeMm:routingCablePath(project,cable.id,busGeometry).lengthMm,
        installedAllowanceResolved:Object.fromEntries(["startAllowanceMm","endAllowanceMm","otherInstalledAllowanceMm"].map(field => {
          const own = Object.hasOwn(cable.allowance || {},field);
          const value = own ? cable.allowance[field] : project.routingSettings?.[field];
          return [field,{value:value ?? null,source:own ? "cable" : "project"}];
        })),
      })),
    } : {}),
  }));
  const profileIds = new Set([...cables.map(c => c.profileId), ...lines.map(l => l.profileId), ...segments.map(s => s.installationProfileId)]);
  const common = { projectId: project.id, selection, kind, cables: cableData, lines: lineData, ...(project.routingTerminals?.length?{terminals:project.routingTerminals}:{}), ...(project.routingSettings?.separationRules?.length?{separationRules:project.routingSettings.separationRules}:{}),
    profiles: (project.routingProfiles || []).filter(p => profileIds.has(p.id)) };
  if (kind === "topology") {
    const bus = lines.some(l => ["dali","modbusRtu"].includes(l.system));
    // Старые отчёты содержат полную строку designStamp.
    const stamp = compact ? routingStampDigest : routingInputStamp;
    const designStamp = dependencies[compact ? "design" : "legacyDesign"] ??= stamp({
      marks: (project.marks || []).filter(m => m.electrical || !electricalMarkIsPhysical(project, m))
        .map(m => ({ id:m.id, electrical:m.electrical, physical:electricalMarkIsPhysical(project,m) })),
      nodes: (project.routingNodes || []).filter(n => n.data?.serviceAccess || n.data?.loadSnapshot || n.data?.loadQuantity != null || n.ports?.some(p => p.ioBinding))
        .map(n => ({ id:n.id, loadSnapshot:n.data?.loadSnapshot, loadQuantity:n.data?.loadQuantity,
          serviceAccess:n.data?.serviceAccess, ledAccess:n.data?.ledConditions?.accessible, ports:n.ports })),
      groups: (project.routingLines || []).filter(l => l.settings?.powerGroup).map(l => ({ id:l.id, group:l.settings.powerGroup })),
    });
    const contacts = dependencies.contacts ??= routingContactMode(project)
      ? { contactStamp:routingStampDigest(routingContactSnapshot(project)) } : {};
    return { ...common, designStamp, ...contacts,
      nodes: nodes.map(n => ({ id:n.id, ports:n.ports || [], kind:n.kind, ...(n.host ? {host:n.host} : {}) })),
      ...(bus ? { physical } : {}) };
  }
  // Separation checks also depend on other systems in the same physical floor.
  const selected = new Set(cables);
  const neighbouring = (project.routingCables || []).filter(c =>
    !selected.has(c) && dependencies.floors.get(c).some(id => schemeIds.has(id)));
  const neighbourIds = new Set(neighbouring.flatMap(c => c.walk.map(step => step.segmentId)));
  const neighbourSegments = (project.routingSegments || []).filter(s => neighbourIds.has(s.id));
  const neighbourNodes = new Set(neighbourSegments.flatMap(s => [s.fromNodeId, s.toNodeId]));
  return { ...common, physical, sections, separation: { distanceMm: project.routingSettings?.systemDistanceMm ?? null, ...(project.routingSettings?.separationRules?.length?{rules:project.routingSettings.separationRules}:{}),
    cables: neighbouring.map(c => dependencies.cables.get(c)), segments: neighbourSegments,
    nodes: (project.routingNodes || []).filter(n => neighbourNodes.has(n.id)) } };
}

export function routingIssueState(project, report, context = {}) {
  if (!report) return "idle";
  if (!project || !["geometry","topology"].includes(report.kind) || report.methodVersion !== ROUTING_CHECK_METHOD || !report.inputSnapshot || !report.results || !Array.isArray(report.results.issues)) return "stale";
  if (context.dependencies?.project !== project) context.dependencies = routingCheckDependencies(project);
  const dependencies = context.dependencies;
  const compact = report.inputStamp?.startsWith?.("routing-check:1:");
  const stamp = compact ? input => routingCheckStamp(input, dependencies) : routingInputStamp;
  const current = routingCheckInput(project, report.kind, report.inputSnapshot.selection || {}, dependencies, compact);
  return report.inputStamp === stamp(current) && report.inputStamp === stamp(report.inputSnapshot) ? "current" : "stale";
}

export function buildRoutingReport(project, kind = "geometry", selection = {}, context = {}) {
  if (!["geometry", "topology"].includes(kind)) throw new Error("routing check kind");
  if (context.dependencies?.project !== project) context.dependencies = routingCheckDependencies(project);
  const dependencies = context.dependencies;
  const inputSnapshot = routingCheckInput(project, kind, selection, dependencies, true);
  const inputStamp = routingCheckStamp(inputSnapshot, dependencies);
  const chosen = new Set([...(inputSnapshot.cables || []).map(c => "routingCables:" + c.id), ...(inputSnapshot.lines || []).map(l => "routingLines:" + l.id),
    ...(inputSnapshot.physical?.nodes || inputSnapshot.nodes || []).map(n => "routingNodes:" + n.id), ...(inputSnapshot.physical?.segments || []).map(s => "routingSegments:" + s.id),
    ...(inputSnapshot.sections || []).map(s => "routingLedSections:" + s.id), ...(inputSnapshot.physical?.constraints || []).map(s => "routingConstraints:" + s.id), ...(inputSnapshot.physical?.marks || []).map(s => "marks:" + s.id)]);
  const issues = (context.issues || validateRouting(project)).filter(issue => {
    const topology = issue.scope === "topology" || issue.messageKey.startsWith("routingBus.") || issue.messageKey.startsWith("routingConnections.");
    return (kind === "topology" ? topology : !topology) && (!Object.keys(selection).length || issue.refs.some(r => chosen.has(r.collection + ":" + r.id)));
  });
  const unique = [...new Map(issues.map(issue => [issue.key, issue])).values()];
  const applicable = inputSnapshot.cables.length > 0 || (kind === "geometry" && inputSnapshot.sections?.length > 0);
  return { createdAt: new Date().toISOString(), kind, inputStamp, methodVersion: ROUTING_CHECK_METHOD, sourceVersions: {}, inputSnapshot,
    results: { issues: unique, applicable, electrical: "notRun" }, issuedState: applicable && !unique.some(i => ["error","incomplete"].includes(i.severity)) ? "checked" : "draft" };
}
