import {EQUIPMENT_PERSISTED_COLLECTIONS} from "../equipmentStorage.js";
import { routingTerminalRecordValid } from "./terminalData.js";
import { ROUTING_NETWORK_SYSTEMS, routingNetworkSettingsValid, routingSeparationRulesValid } from "./networkData.js";
import { routingSegmentLayoutValid } from "./layout.js";
import { slopeContourSimple } from "../slopeEditing.js";
// Монтажный граф не зависит от имитации дома, DOM и файлов. Касса ID и
// запись снимка остаются в model.js; этот модуль готовит и проверяет данные.
// Резерв длины кабеля и пустой путь для будущей прокладки различаются.
export function routingPathOnly(cable) {
  const reservation=cable.routingReservation;
  return cable.status==="reserve" && reservation?.kind==="routeReservation" && reservation.procurement==="none";
}
export const ROUTING_COLLECTIONS = Object.freeze(["routingNodes", "routingSegments", "routingLines", "routingCables", "routingConstraints", "routingProfiles", "routingLedSections", "routingReports", "routingTerminals", "routingDecisions"]);
export const ROUTING_FIELDS = Object.freeze([...ROUTING_COLLECTIONS, "routingSettings", "routingVersion"]);
export const ROUTING_SYSTEMS = ROUTING_NETWORK_SYSTEMS;
// Локальное решение по паре кабелей: общая штроба или общий ввод, который
// проектировщик разделил своим способом. Решение привязано к двум кабелям и
// их участкам, живёт по геометрическому отпечатку и не подменяет ни монтаж,
// ни совместимость оборудования.
export const ROUTING_DECISION_KINDS = Object.freeze(["sharedRoute"]);
export const ROUTING_DECISION_METHODS = Object.freeze(["separateConduit", "separateSleeve", "grooveDivider", "staggered", "other"]);
export const ROUTING_ID_OWNERS = [
  { key: "routingTerminals", refs: { nodeId: "routingNodes" }, paths: { "contacts.*.portId": "routingPorts" } },
  { key: "routingNodes", refs: { schemeId: "schemes" }, nested: "ports", nestedKey: "routingPorts", paths: { "host.markId": "marks", "host.objectId": "schemeObjects", "host.wallId": "walls", "data.equipmentId": "equipment", "data.equipmentUnitId":"equipmentUnits", "ports.*.ioBinding.equipmentFunctionId":"equipmentFunctions", "ports.*.ioBinding.moduleMarkId": "marks" } },
  { key: "routingSegments", refs: { fromNodeId: "routingNodes", toNodeId: "routingNodes", installationProfileId: "routingProfiles", passageId: "routingConstraints" } },
  { key: "routingLines", refs: { profileId: "routingProfiles" }, paths: { "source.nodeId": "routingNodes", "source.portId": "routingPorts", "members.*.nodeId": "routingNodes", "members.*.portId": "routingPorts", "settings.busOrder.*": "routingNodes", "settings.protectionUnitId":"equipmentUnits", "settings.zone.boardUnitId":"equipmentUnits", "settings.powerGroup.sourceMarkId": "marks", "settings.powerGroup.consumerMarkIds.*": "marks",
    "settings.dali.supply.endpoint.nodeId": "routingNodes", "settings.dali.supply.endpoint.portId": "routingPorts",
    "settings.dali.profileSnapshot.id": "routingProfiles", "settings.dali.profileSnapshot.equipmentId": "equipment",
    "settings.modbus.profileSnapshot.id": "routingProfiles", "settings.modbus.profileSnapshot.equipmentId": "equipment",
    "settings.modbus.segments.*.points.*.nodeId": "routingNodes", "settings.modbus.segments.*.points.*.portId": "routingPorts",
    "settings.modbus.segments.*.points.*.tap.nodeId": "routingNodes", "settings.modbus.segments.*.points.*.tap.portId": "routingPorts",
    "settings.modbus.repeaters.*.from.nodeId": "routingNodes", "settings.modbus.repeaters.*.from.portId": "routingPorts",
    "settings.modbus.repeaters.*.to.nodeId": "routingNodes", "settings.modbus.repeaters.*.to.portId": "routingPorts" } },
  { key: "routingCables", refs: { profileId: "routingProfiles" }, paths: { "from.nodeId": "routingNodes", "from.portId": "routingPorts", "to.nodeId": "routingNodes", "to.portId": "routingPorts", "walk.*.segmentId": "routingSegments", "roles.*.lineId": "routingLines", "roles.*.coreMap.*.from.nodeId": "routingNodes", "roles.*.coreMap.*.from.portId": "routingPorts", "roles.*.coreMap.*.to.nodeId": "routingNodes", "roles.*.coreMap.*.to.portId": "routingPorts", "profileSnapshot.id": "routingProfiles", "profileSnapshot.equipmentId": "equipment" } },
  // Решение ссылается на свои кабели и участки: перенумерация и удаление
  // ходят по этим двум спискам, а не по тексту ключа.
  { key: "routingDecisions", lists: { cableIds: "routingCables", segmentIds: "routingSegments" }, paths: { "runs.*.first": "routingSegments", "runs.*.second": "routingSegments" } },
  { key: "routingConstraints", refs: { schemeId: "schemes" }, paths: { "geometry.wallId": "walls", "geometry.schemeId": "schemes", "geometry.toSchemeId": "schemes", "geometry.nodeId": "routingNodes" } },
  { key: "routingProfiles", refs: { equipmentId: "equipment" }, paths: { "data.equipmentId": "equipment" } },
  { key: "routingLedSections", refs: { equipmentUnitId:"equipmentUnits", markId: "marks", powerSupplyNodeId: "routingNodes", controllerNodeId: "routingNodes" }, lists: { feedNodeIds: "routingNodes" }, paths: { "profileSnapshot.id": "routingProfiles", "profileSnapshot.equipmentId": "equipment", "calculation.feedShares.*.nodeId": "routingNodes", "channelMap.*.functionId":"equipmentFunctions", "channelMap.*.nodeId": "routingNodes", "channelMap.*.portId": "routingPorts" } },
  { key: "routingReports", paths: { "results.lineStates.*.lineId": "routingLines", "results.cableStates.*.cableId": "routingCables", "results.tables.*.cableId": "routingCables", "results.tables.*.lineId": "routingLines" } },
];

// Явно зарегистрированные назначения стандартной формы RoutingProfile.
const ROUTING_PASSPORT_SNAPSHOTS = [
  ["routingNodes", "data.loadSnapshot"],
  ["routingNodes", "data.powerSupplySnapshot"],
  ["routingCables", "dcProtectionSnapshot"],
  ["routingSegments", "installationProfileSnapshot"],
  ["routingLines", "settings.loadOverrideSnapshot"],
  ["routingLines", "settings.protectionSnapshot"],
];
for (const [collection, path] of ROUTING_PASSPORT_SNAPSHOTS) {
  const owner=ROUTING_ID_OWNERS.find(row=>row.key===collection);
  owner.paths={...owner.paths,[path+".id"]:"routingProfiles",[path+".equipmentId"]:"equipment",[path+".data.equipmentId"]:"equipment"};
}
for (const [collection,path] of [
  ["routingCables", "profileSnapshot.data.equipmentId"],
  ["routingLedSections", "profileSnapshot.data.equipmentId"],
  ["routingLines", "settings.dali.profileSnapshot.data.equipmentId"],
  ["routingLines", "settings.modbus.profileSnapshot.data.equipmentId"],
]) ROUTING_ID_OWNERS.find(row=>row.key===collection).paths[path]="equipment";

export function routingState(project) {
  const out = {};
  for (const key of ROUTING_COLLECTIONS) out[key] = Array.isArray(project?.[key]) ? project[key] : [];
  out.routingSettings = project?.routingSettings || {};
  out.routingVersion = project?.routingVersion || null;
  return out;
}

// Печать одного объекта на время одной длинной работы. Снимок выдачи
// спрашивает печать проекта десятки раз, и каждый разбор четырёх мегабайт
// стоил секунды; запомнить её навсегда нельзя — объект может быть изменён
// на месте. Область действия называет вызывающий и сама снимает.
let routingStampScope = null;
export function routingInputStampScope(input, run) {
  const previous = routingStampScope;
  routingStampScope = input && typeof input === "object" ? { input, stamp: routingInputStamp(input) } : null;
  try {
    return run();
  } finally {
    routingStampScope = previous;
  }
}
export function routingInputStamp(input) {
  if (routingStampScope && input === routingStampScope.input) return routingStampScope.stamp;
  const stable = value => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, stable(value[key])]));
    return value;
  };
  return "routing:1:" + JSON.stringify(stable(input));
}

// Декларативный путь: * — элементы списка, никаких догадок по имени или
// значению ID. protocol address=0 и channel остаются обычными числами.
export function routingMovePath(value, path, collection, move) {
  if (value == null) return value;
  if (!path.length) return move(collection, value);
  const [key, ...rest] = path;
  if (key === "*") return Array.isArray(value) ? value.map(item => routingMovePath(item, rest, collection, move)) : value;
  if (typeof value !== "object" || !Object.hasOwn(value, key)) return value;
  return { ...value, [key]: routingMovePath(value[key], rest, collection, move) };
}

export function routingMapReferences(project, move) {
  const patch = {};
  for (const owner of ROUTING_ID_OWNERS) {
    if (!Array.isArray(project[owner.key])) continue;
    patch[owner.key] = project[owner.key].map(item => {
      let next = item;
      for (const [field, kind] of Object.entries(owner.refs || {})) next = routingMovePath(next, [field], kind, move);
      for (const [field, kind] of Object.entries(owner.lists || {})) next = routingMovePath(next, [field, "*"], kind, move);
      for (const [path, kind] of Object.entries(owner.paths || {})) next = routingMovePath(next, path.split("."), kind, move);
      return owner.key === "routingReports" ? routingReportReferences(next, move) : next;
    });
  }
  if (project.routingSettings) patch.routingSettings = routingMovePath(project.routingSettings, ["floorDatums", "*", "schemeId"], "schemes", move);
  if ((project.markTypes || []).some(type => type.routingPreset)) patch.markTypes = project.markTypes.map(type => routingMovePath(type, ["routingPreset", "profileId"], "routingProfiles", move));
  return patch;
}

export function routingReconcile(project) {
  if (!project || !ROUTING_FIELDS.some(key => Object.hasOwn(project, key))) return project;
  const known = new Map();
  const has = (kind, id) => {
    if (!known.has(kind)) known.set(kind, new Set(kind === "routingPorts" ? (project.routingNodes || []).flatMap(node => (node.ports || []).map(port => port.id)) : (project[kind] || []).map(item => item.id)));
    return known.get(kind).has(id);
  };
  let changed = false;
  const patch = routingMapReferences(project, (kind, id) => {
    if (id == null || id === "0" || has(kind, id)) return id;
    changed = true;
    return "0";
  });
  return changed ? { ...project, ...patch } : project;
}

export function routingIssue(code, field = "", refs = []) {
  return { key: "routing:" + code + ":" + field, code, severity: "error", scope: "routing", refs, field, messageKey: "routing.problems." + code, args: {} };
}

export function routingPrepareLine(project, input, mint) {
  const problems = [];
  if (!input || (input.status !== undefined && !["connected", "reserve"].includes(input.status)) || !ROUTING_SYSTEMS.includes(input.system) || !Array.isArray(input.recipients) || !input.recipients.length || !input.source) return { problems: [routingIssue("input")] };
  const topology=input.topology || "star";
  if(!["star","chain","tree"].includes(topology) || topology==="tree"&&!input.junction) return {problems:[routingIssue("plannerConnections")]};
  const existingLine=input.existingLineId?(project.routingLines||[]).find(line=>line.id===input.existingLineId):null;
  if(input.existingLineId && (!existingLine || existingLine.system!==input.system || existingLine.topology==="classic")) return {problems:[routingIssue("plannerConnections")]};
  if(existingLine && existingLine.source.nodeId!=="0") {
    const ends=[existingLine.source,...existingLine.members,...(project.routingCables||[]).flatMap(c=>c.roles.filter(r=>r.lineId===existingLine.id).flatMap(r=>r.coreMap?.length?r.coreMap.flatMap(core=>[core.from,core.to]):[c.from,c.to]))];
    if(!ends.some(end=>end.nodeId===input.source.nodeId && end.portId===input.source.portId)) return {problems:[routingIssue("plannerConnections")]};
  } else if(existingLine?.settings.powerGroup) {
    const markId=input.source.host?.markId || project.routingNodes?.find(n=>n.id===input.source.nodeId)?.host?.markId;
    if(markId!==existingLine.settings.powerGroup.sourceMarkId) return {problems:[routingIssue("plannerConnections")]};
  }
  const endpoints=[input.source,...(topology==="tree"?[input.junction]:[]),...input.recipients];
  const nodes = endpoints.map((endpoint, index) => {
    if (endpoint?.nodeId) {
      const existing = project.routingNodes?.find(node => node.id === endpoint.nodeId);
      if (!existing?.position || !existing.ports?.some(port => port.id === endpoint.portId)) problems.push(routingIssue("reference", "endpoints." + index));
      return existing || {id:"0",ports:[]};
    }
    const position = endpoint?.position;
    endpoint = endpoint || {};
    if (!project.schemes?.some(scheme => scheme.id === endpoint.schemeId) || !position || ![position.xMm, position.yMm, position.offsetMm].every(Number.isFinite) || !["floor", "ceiling", "absolute"].includes(position.zRef) || (position.zRef !== "absolute" && position.offsetMm < 0)) problems.push(routingIssue("position", index === 0 ? "source" : "recipients." + (index - 1)));
    return { id: mint.next("routingNodes"), label: String(endpoint.label || ""), kind: topology==="tree"&&index===1?"junction":"port", schemeId: endpoint.schemeId, position: structuredClone(position), ...(endpoint.host ? { host: structuredClone(endpoint.host) } : {}), ports: [{ id: mint.next("routingPorts"), label: String(endpoint.label || ""), kind: input.system, signals: [] }] };
  });
  if (problems.length) return { problems };
  const endpointPorts = nodes.map((node,index) => endpoints[index].portId || node.ports[0]?.id);
  const line = { id: existingLine?.id || mint.next("routingLines"), label: String(input.label || ""), system: input.system, topology, source: { nodeId: nodes[0].id, portId: endpointPorts[0] }, members: [], settings: {}, review: {} };
  const segments = [];
  const cables = [];
  const usedLabels=new Set((project.routingCables||[]).map(c=>c.label));let cableNumber=1;
  const cableName=()=>{const base=String(input.cableLabel||input.label||"");if(!existingLine)return base;let label;do{label=base+"."+cableNumber++;}while(usedLabels.has(label));usedLabels.add(label);return label;};
  for (const [index,node] of nodes.slice(1).entries()) {
    const member = { nodeId: node.id, portId: endpointPorts[index + 1] };
    if (input.status !== "reserve") line.members.push(member);
    const previous=topology==="chain"?nodes[index]:topology==="tree"&&index>0?nodes[1]:nodes[0];
    const from={nodeId:previous.id,portId:endpointPorts[nodes.indexOf(previous)]};
    const segment = { id: mint.next("routingSegments"), fromNodeId: from.nodeId, toNodeId: node.id, locked: false };
    segments.push(segment);
    cables.push({ id: mint.next("routingCables"), label: cableName(), from, to: input.status === "reserve" ? { nodeId: node.id } : member, walk: [{ segmentId: segment.id, reverse: false }], roles: [{ lineId: line.id, coreMap: [] }], status: input.status === "reserve" ? "reserve" : "connected", allowance: {}, review: {} });
  }
  let outputLine=line;
  if(existingLine) {
    const members=[...existingLine.members];
    for(const member of line.members)if(!members.some(m=>m.nodeId===member.nodeId&&m.portId===member.portId))members.push(member);
    const settings={...existingLine.settings};
    if(settings.powerGroup && input.status!=="reserve")settings.powerGroup={...settings.powerGroup,consumerMarkIds:[...new Set([...settings.powerGroup.consumerMarkIds,...nodes.slice(topology==="tree"?2:1).filter(n=>n.kind!=="junction").map(n=>n.host?.markId).filter(Boolean)])]};
    outputLine={...existingLine,source:existingLine.source.nodeId==="0"?line.source:existingLine.source,members,settings,topology:existingLine.source.nodeId==="0"?topology:existingLine.topology};
  }
  const lines=existingLine?(project.routingLines||[]).map(l=>l.id===existingLine.id?outputLine:l):[...(project.routingLines||[]),outputLine];
  return { problems, patch: { routingNodes: [...(project.routingNodes || []), ...nodes.filter(node => !(project.routingNodes || []).some(old => old.id === node.id))], routingSegments: [...(project.routingSegments || []), ...segments], routingLines: lines, routingCables: [...(project.routingCables || []), ...cables] }, line:outputLine };
}

function routingJsonValid(value) {
  if (typeof value === "number") return Number.isFinite(value);
  if (value === null || ["string", "boolean"].includes(typeof value)) return true;
  if (Array.isArray(value)) return value.every(routingJsonValid);
  return value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(routingJsonValid);
}

function routingPositionValid(position) {
  return position && [position.xMm, position.yMm, position.offsetMm].every(Number.isFinite) && ["floor", "ceiling", "absolute"].includes(position.zRef) && (position.zRef === "absolute" || position.offsetMm >= 0);
}

export function routingConstraintValid(item) {
  if (!item || !["forbiddenZone", "passage", "equipmentZone", "requiredPoint"].includes(item.kind) || !item.geometry || !item.settings || !item.confirmation) return false;
  if (item.settings.system && !ROUTING_SYSTEMS.includes(item.settings.system)) return false;
  const g = item.geometry;
  if (item.kind === "forbiddenZone" || item.kind === "equipmentZone") return slopeContourSimple(g.pointsMm) && (item.settings.fullHeight === true || [g.minZMm, g.maxZMm].every(Number.isFinite) && g.minZMm <= g.maxZMm);
  if (item.kind === "requiredPoint") return (typeof g.nodeId === "string" || routingPositionValid(g.position)) && Number.isFinite(item.settings.toleranceMm) && item.settings.toleranceMm >= 0;
  const complete = item.confirmation.confirmed === true;
  if (item.kind === "passage") {
    // Старые подтверждённые проходы без статуса читаются как проектные:
    // готовый объект не ломается. Новый статус проверяется по списку.
    if (item.confirmation.status != null && !["projected", "surveyed", "permit"].includes(item.confirmation.status)) return false;
    if (item.confirmation.source != null && typeof item.confirmation.source !== "string") return false;
  }
  const position = value => value == null ? !complete : routingPositionValid(value);
  const dimension = value => value == null ? !complete : Number.isFinite(value) && value > 0;
  return (typeof g.wallId === "string" || typeof g.toSchemeId === "string") && position(g.entry) && position(g.exit) && dimension(g.widthMm) && dimension(g.heightMm);
}

// Пары nodeId/portId берём из той же регистрации, что и перенос ссылок:
// source, members, концы кабеля/жил и назначения каналов LED обходятся вместе.
function routingEveryEndpoint(kind, item, check) {
  const paths = ROUTING_ID_OWNERS.find(owner => owner.key === kind)?.paths || {};
  const visit = (value, path) => {
    if (!path.length) return check(value);
    const [key, ...rest] = path;
    if (key === "*") return Array.isArray(value) && value.every(child => visit(child, rest));
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    return !Object.hasOwn(value, key) || visit(value[key], rest);
  };
  return Object.entries(paths).filter(([path, target]) => target === "routingNodes" && path.endsWith(".nodeId") && paths[path.slice(0, -7) + ".portId"] === "routingPorts").every(([path]) => visit(item, path.slice(0, -7).split(".")));
}

function routingEndpointValid(endpoint) {
  const reference = id => typeof id === "string" && /^(0|[1-9][0-9]*)$/.test(id) && Number.isSafeInteger(Number(id));
  return endpoint && typeof endpoint === "object" && !Array.isArray(endpoint) && reference(endpoint.nodeId) && (!Object.hasOwn(endpoint, "portId") || reference(endpoint.portId));
}

export function routingPresetRowValid(row, channels = Infinity) {
  return row && typeof row.label === "string" && !!row.label.trim() && ROUTING_SYSTEMS.includes(row.system)
    && ["connected", "reserve"].includes(row.status)
    && (row.channel === null || Number.isInteger(row.channel) && row.channel >= 1 && row.channel <= channels)
    && Object.keys(row).every(key => ["label", "system", "status", "channel"].includes(key));
}


export function routingPowerGroupValid(group) {
  const id=value=>typeof value==="string"&&/^(0|[1-9][0-9]*)$/.test(value);
  return group&&typeof group==="object"&&!Array.isArray(group)&&typeof group.designation==="string"&&!!group.designation.trim()&&id(group.sourceMarkId)&&Array.isArray(group.consumerMarkIds)&&group.consumerMarkIds.length>0&&group.consumerMarkIds.every(id);
}
export function routingServiceAccessValid(access) {
  return access&&typeof access==="object"&&!Array.isArray(access)&&["unknown","accessible","restricted","inaccessible"].includes(access.status)&&["location","note"].every(key=>access[key]==null||typeof access[key]==="string");
}
export function routingIoBindingValid(binding) {
  return binding&&typeof binding==="object"&&!Array.isArray(binding)&&typeof binding.moduleMarkId==="string"&&/^(0|[1-9][0-9]*)$/.test(binding.moduleMarkId)&&["input","output","bus"].includes(binding.direction)&&typeof binding.channel==="string"&&!!binding.channel.trim()&&["draft","verified"].includes(binding.status)&&["terminal","source"].every(key=>binding[key]==null||typeof binding[key]==="string")&&(binding.status!=="verified"||typeof binding.source==="string"&&!!binding.source.trim());
}
// «Принято проектом» — это одна ступень решения. Фактический монтаж и
// совместимость выбранного оборудования живут своими полями и по решению
// проекта не подтверждаются: три ответа на три разных вопроса.
export function routingDecisionValid(item) {
  const ref = id => typeof id === "string" && /^[1-9][0-9]*$/.test(id);
  return item && typeof item === "object" && !Array.isArray(item) && routingJsonValid(item)
    && ROUTING_DECISION_KINDS.includes(item.kind)
    && Array.isArray(item.cableIds) && item.cableIds.length === 2 && item.cableIds.every(ref) && item.cableIds[0] !== item.cableIds[1]
    && Array.isArray(item.segmentIds) && item.segmentIds.length >= 2 && item.segmentIds.every(ref) && new Set(item.segmentIds).size === item.segmentIds.length
    && ROUTING_DECISION_METHODS.includes(item.method)
    && (item.separationMm == null || Number.isFinite(item.separationMm) && item.separationMm >= 0)
    && (item.note == null || typeof item.note === "string")
    && typeof item.author === "string" && !!item.author.trim()
    && typeof item.createdAt === "string" && !!item.createdAt.trim()
    && item.project && item.project.status === "accepted" && typeof item.project.at === "string"
    && item.installation && ["unknown", "confirmed"].includes(item.installation.status)
    && item.equipment && ["unknown", "compatible", "incompatible"].includes(item.equipment.status)
    && Array.isArray(item.runs) && item.runs.length > 0 && item.runs.every(run => run && typeof run.first === "string" && typeof run.second === "string" && Number.isFinite(run.lengthMm)
      && [run.fromMm, run.toMm].every(point => point && [point.x, point.y, point.z].every(Number.isFinite)))
    && typeof item.geometryStamp === "string" && !!item.geometryStamp;
}

function routingRecordValid(kind, item) {
  if(kind==="routingTerminals")return routingTerminalRecordValid(item);
  if(kind==="routingNodes"&&Array.isArray(item.ports)&&item.ports.some(port=>port.requiredSignals!=null&&(!Array.isArray(port.requiredSignals)||new Set(port.requiredSignals).size!==port.requiredSignals.length||port.requiredSignals.some(signal=>typeof signal!=="string"||!signal.trim()))))return false;
  if(kind==="routingLines"&&!routingNetworkSettingsValid(item.settings))return false;
  if(kind==="routingLines"&&item.settings?.powerGroup!=null&&!routingPowerGroupValid(item.settings.powerGroup))return false;
  if(kind==="routingDecisions")return routingDecisionValid(item);
  if(kind==="routingNodes"&&(item.data?.serviceAccess!=null&&!routingServiceAccessValid(item.data.serviceAccess)||Array.isArray(item.ports)&&item.ports.some(port=>port.ioBinding!=null&&!routingIoBindingValid(port.ioBinding))))return false;
  if (!routingJsonValid(item) || !/^[1-9][0-9]*$/.test(item.id) || !Number.isSafeInteger(Number(item.id)) || !routingEveryEndpoint(kind, item, routingEndpointValid)) return false;
  if (kind === "routingNodes" && item.data?.connectionDraft === true) {
    return item.kind === "port" && typeof item.schemeId === "string" && typeof item.host?.markId === "string"
      && item.position === null && typeof item.label === "string" && Array.isArray(item.ports) && !item.ports.length
      && routingPresetRowValid(item.data.connection);
  }
  if (kind === "routingNodes") return typeof item.schemeId === "string" && ["waypoint", "port", "junction", "ledFeed", "powerSupply", "controller"].includes(item.kind) && typeof item.label === "string" && item.position && [item.position.xMm, item.position.yMm, item.position.offsetMm].every(Number.isFinite) && ["floor", "ceiling", "absolute"].includes(item.position.zRef) && (item.position.zRef === "absolute" || item.position.offsetMm >= 0) && (!item.ports || Array.isArray(item.ports) && item.ports.every(port => typeof port.label === "string" && typeof port.kind === "string" && Array.isArray(port.signals) && (!Object.hasOwn(port, "channel") || Number.isInteger(port.channel) && port.channel >= 1)));
  if (kind === "routingSegments") return typeof item.fromNodeId === "string" && typeof item.toNodeId === "string" && typeof item.locked === "boolean" && routingSegmentLayoutValid(item.layout);
  if (kind === "routingLines") return ROUTING_SYSTEMS.includes(item.system) && typeof item.label === "string" && typeof item.topology === "string" && item.source && typeof item.source.portId === "string" && Array.isArray(item.members) && item.members.every(member => typeof member.portId === "string") && item.settings && item.review;
  if (kind === "routingCables") return ["startOnRow","alignRisers"].every(key => item.layout?.[key] == null || typeof item.layout[key] === "boolean") && typeof item.label === "string" && item.from && item.to && ["connected", "reserve"].includes(item.status) && Array.isArray(item.walk) && item.walk.every(step => typeof step.segmentId === "string" && typeof step.reverse === "boolean") && Array.isArray(item.roles) && item.roles.every(role => typeof role.lineId === "string" && Array.isArray(role.coreMap)) && item.allowance && item.review && Object.values(item.allowance).every(value => value === null || typeof value === "number" && value >= 0);
  if (kind === "routingConstraints") return routingConstraintValid(item);
  if (kind === "routingProfiles") return typeof item.label === "string" && ["installation", "cable", "load", "led", "powerSupply", "busInterface", "protection"].includes(item.family) && Number.isInteger(item.revision) && item.revision >= 1 && item.data;
  if (kind === "routingLedSections") return typeof item.markId === "string" && item.start && item.end && Array.isArray(item.feedNodeIds) && item.profileSnapshot && item.channelMap;
  if (kind === "routingReports") return typeof item.createdAt === "string" && typeof item.kind === "string" && typeof item.inputStamp === "string" && item.results && item.issuedState;
  return false;
}

export function routingPreparePatch(project, input, options, mint) {
  const fail = (code, field) => ({ problems: [routingIssue(code, field)] });
  if (options?.expectedStamp !== undefined && options.expectedStamp !== routingInputStamp(project)) return fail("stale");
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !["put", "remove", "settings", "presets"].includes(key))) return fail("input");
  const patch = {};
  // Два неизменяемых снимка в пределах одной команды. Раньше каждый
  // конец каждого участка заново перечислял все ID проекта.
  const indexes = new Map();
  function findIds(kind, source) {
    if (!indexes.has(source)) indexes.set(source, new Map());
    const index = indexes.get(source);
    if (!index.has(kind)) index.set(kind, new Set(kind === "routingPorts"
      ? (source.routingNodes || []).flatMap(node => (node.ports || []).map(port => port.id))
      : (source[kind] || []).map(item => item.id)));
    return index.get(kind);
  }
  const allocate = (kind, value) => {
    if (value == null) return mint.next(kind);
    if (findIds(kind, project).has(value)) return value;
    const used = Number(project.counters?.["#" + kind]) || 0;
    return Number(value) > used ? mint.claim(kind, value) : null;
  };
  for (const command of ["put", "remove"]) {
    if (input[command] === undefined) continue;
    if (!input[command] || typeof input[command] !== "object" || Array.isArray(input[command])) return fail("input", command);
    for (const [kind, entries] of Object.entries(input[command])) {
      if (!ROUTING_COLLECTIONS.includes(kind) || !Array.isArray(entries)) return fail("input", kind);
      let list = patch[kind] || project[kind] || [];
      if (command === "remove") {
        if (entries.some(id => typeof id !== "string")) return fail("input", kind);
        list = list.filter(item => !entries.includes(item.id));
      } else {
        const seen = new Set();
        for (const entry of entries) {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) return fail("input", kind);
          const item = structuredClone(entry);
          item.id = allocate(kind, item.id);
          if (seen.has(item.id)) return fail("input", kind);
          seen.add(item.id);
          if (kind === "routingNodes" && Array.isArray(item.ports)) item.ports = item.ports.map(port => ({ ...port, id: allocate("routingPorts", port.id) }));
          if (!routingRecordValid(kind, item)) return fail("input", kind);
          const previous = list.find(existing => existing.id === item.id);
          list = previous ? list.map(existing => existing.id === item.id ? item : existing) : [...list, item];
        }
      }
      if (routingInputStamp(list) !== routingInputStamp(project[kind] || [])) patch[kind] = list;
    }
  }
  if (Object.hasOwn(input, "settings")) {
    if (!input.settings || !routingJsonValid(input.settings) || Array.isArray(input.settings)) return fail("input", "settings");
    if (input.settings.floorDatums !== undefined && (!Array.isArray(input.settings.floorDatums) || input.settings.floorDatums.some(datum => typeof datum.schemeId !== "string" || datum.baseMm !== null && !Number.isFinite(datum.baseMm) || datum.slabMm != null && (!Number.isFinite(datum.slabMm) || datum.slabMm < 0)))) return fail("input", "settings.floorDatums");
    for (const key of ["startAllowanceMm", "endAllowanceMm", "otherInstalledAllowanceMm", "purchasePercent", "systemDistanceMm"]) if (input.settings[key] != null && (!Number.isFinite(input.settings[key]) || input.settings[key] < 0)) return fail("input", "settings." + key);
    if (!routingSeparationRulesValid(input.settings.separationRules)) return fail("input", "settings.separationRules");
    if (routingInputStamp(input.settings) !== routingInputStamp(project.routingSettings || {})) patch.routingSettings = structuredClone(input.settings);
  }
  if (Object.hasOwn(input, "presets")) {
    if (!Array.isArray(input.presets)) return fail("input", "presets");
    const types = [...project.markTypes];
    for (const entry of input.presets) {
      const index = types.findIndex(type => type.id === entry.typeId);
      if (index < 0 || !routingJsonValid(entry.preset)) return fail("input", "presets");
      types[index] = { ...types[index], routingPreset: structuredClone(entry.preset) };
    }
    if (routingInputStamp(types) !== routingInputStamp(project.markTypes)) patch.markTypes = types;
  }
  if (!Object.keys(patch).length) return { problems: [], patch: null };
  const candidate = { ...project, ...patch };
  const ports = (candidate.routingNodes || []).flatMap(node => node.ports || []);
  if (new Set(ports.map(port => port.id)).size !== ports.length || ports.some(port => !/^[1-9][0-9]*$/.test(port.id || ""))) return fail("input", "ports");
  let broken = false;
  routingMapReferences(candidate, (kind, id) => {
    if (id == null || id === "0" || findIds(kind, candidate).has(id) || findIds(kind, project).has(id)) return id;
    broken = true;
    return id;
  });
  if (broken) return fail("reference");
  // Порт относится ровно к своему узлу во всех зарегистрированных парах.
  // Удалённые этим patch цели дальше гасятся в "0" общим согласованием.
  const liveNodes = findIds("routingNodes", candidate);
  const portNodes = new Map((candidate.routingNodes || []).flatMap(node => (node.ports || []).map(port => [port.id, node.id])));
  for(const terminal of candidate.routingTerminals||[]) {
    const node=(candidate.routingNodes||[]).find(n=>n.id===terminal.nodeId);
    if(node&&node.kind!=="junction")return fail("reference","routingTerminals");
    if(terminal.contacts.some(contact=>node&&contact.portId!=="0"&&portNodes.has(contact.portId)&&portNodes.get(contact.portId)!==node.id))return fail("reference","routingTerminals");
  }
  for (const owner of ROUTING_ID_OWNERS) {
    for (const item of candidate[owner.key] || []) {
      const valid = routingEveryEndpoint(owner.key, item, end => {
        if (!end?.portId || end.nodeId === "0" || end.portId === "0" || !liveNodes.has(end.nodeId) || !portNodes.has(end.portId)) return true;
        return portNodes.get(end.portId) === end.nodeId;
      });
      if (!valid) return fail("reference");
    }
  }
  return { problems: [], patch };
}

// В публичном отчёте ссылки названы парой {collection,id}; номера протокола
// не проходят через эту дверь. Снимок входов использует те же имена коллекций.
export function routingReportForScope(project, kind, selection = {}) {
  const key = chosen => {
    const scope=chosen.placement ? {placement:true,sectionIds:chosen.sectionIds || []} : chosen;
    return routingInputStamp(Object.fromEntries(Object.entries(scope).map(([field,value])=>[field,Array.isArray(value)?[...value].sort():value])));
  };
  const wanted = key(selection);
  return (project.routingReports || []).find(report=>report.kind===kind && key(report.inputSnapshot?.selection || {})===wanted);
}

export function routingReportReferences(report, move) {
  const known = new Set([...ROUTING_COLLECTIONS,...EQUIPMENT_PERSISTED_COLLECTIONS, "routingPorts", "marks", "schemes", "walls", "schemeObjects", "equipment", "markTypes", "rooms"]);
  const mapRef = ref => ref && known.has(ref.collection) ? { ...ref, id: move(ref.collection, ref.id) } : ref;
  if (report.kind === 'electrical' || report.kind === 'ledSupply') return { ...report, inputSnapshot: routingCalculationSnapshotReferences(report.inputSnapshot, move), results: routingCalculationResultReferences(report.results, move, known) };
  if(report.inputSnapshot?.terminals)report={...report,inputSnapshot:{...report.inputSnapshot,terminals:routingCalculationSnapshotReferences({terminals:report.inputSnapshot.terminals},move).terminals}};
  if (!report.results || !Array.isArray(report.results.issues)) return report;
  return { ...report, results: { ...report.results, issues: report.results.issues.map(issue => ({ ...issue, ...(Array.isArray(issue.refs) ? { refs: issue.refs.map(mapRef) } : {}) })) } };
}

// Compact, content-based route stamp; proposal acceptance still compares the exact
// canonical source snapshot. Four independent 32-bit accumulators avoid retaining
// a full copy of every floor and wall in every cable record.
export function routingStampDigest(value) {
  const source=routingInputStamp(value), state=[2166136261,2246822519,3266489917,668265263];
  for(let i=0;i<source.length;i++) for(let j=0;j<4;j++) state[j]=Math.imul(state[j]^source.charCodeAt(i),[16777619,1597334677,3812015801,958282687][j])>>>0;
  return state.map(n=>n.toString(16).padStart(8,'0')).join('');
}
export function routingRouteContextStamp(project) {
  return routingStampDigest({schemes:project.schemes,rooms:project.rooms,outlines:project.outlines,walls:project.walls,marks:project.marks,types:project.markTypes,objects:project.schemeObjects,settings:project.routingSettings,profiles:project.routingProfiles});
}
let routingRouteScopeCache = {contextStamp:null,values:new Map()};
export function routingRouteStamp(project,cable,contextStamp=routingRouteContextStamp(project)) {
  const segmentIds=new Set(cable.walk.map(step=>step.segmentId));
  const segments=(project.routingSegments||[]).filter(s=>segmentIds.has(s.id));
  const nodeIds=new Set([cable.from.nodeId,cable.to.nodeId,...segments.flatMap(s=>[s.fromNodeId,s.toNodeId])]);
  const lines=(project.routingLines||[]).filter(l=>cable.roles.some(r=>r.lineId===l.id));
  const systems=new Set(lines.map(l=>l.system));
  const pathNodes=(project.routingNodes||[]).filter(n=>nodeIds.has(n.id));
  const schemeIds=new Set(pathNodes.map(n=>n.schemeId));
  const passageIds=new Set(segments.map(s=>s.passageId).filter(Boolean));
  const constraints=(project.routingConstraints||[]).filter(c=>c.kind==="passage" ? passageIds.has(c.id) : (!c.schemeId||schemeIds.has(c.schemeId)) && (!c.settings?.system||systems.has(c.settings.system)));
  for(const c of constraints){if(c.geometry?.toSchemeId)schemeIds.add(c.geometry.toSchemeId);if(c.geometry?.nodeId)nodeIds.add(c.geometry.nodeId);}
  const nodes=(project.routingNodes||[]).filter(n=>nodeIds.has(n.id));
  for(const node of nodes)schemeIds.add(node.schemeId);
  const markIds=new Set(nodes.map(n=>n.host?.markId).filter(Boolean));
  const profileIds=new Set([cable.profileId,...lines.map(l=>l.profileId),...segments.map(s=>s.installationProfileId)].filter(Boolean));
  const key=routingInputStamp({schemes:[...schemeIds].sort(),marks:[...markIds].sort(),profiles:[...profileIds].sort()});
  // Cache key is a content stamp of the complete physical input, never object
  // identity. Editing a neighbouring floor rebuilds this cache but gives the
  // unaffected scope the same stamp. Proposal acceptance retains its exact seal.
  if(routingRouteScopeCache.contextStamp!==contextStamp)routingRouteScopeCache={contextStamp,values:new Map()};
  let scopeStamp=routingRouteScopeCache.values.get(key);
  if(!scopeStamp){
    const outlines=(project.outlines||[]).filter(o=>schemeIds.has(o.schemeId));
    const marks=(project.marks||[]).filter(m=>markIds.has(m.id));
    scopeStamp=routingStampDigest({singleFloor:project.schemes?.length===1,schemes:(project.schemes||[]).filter(s=>schemeIds.has(s.id)),outlines,
      rooms:(project.rooms||[]).filter(r=>outlines.some(o=>o.roomId===r.id)),walls:(project.walls||[]).filter(w=>schemeIds.has(w.schemeId)),marks,
      types:(project.markTypes||[]).filter(t=>marks.some(m=>m.typeId===t.id)),objects:(project.schemeObjects||[]).filter(o=>schemeIds.has(o.schemeId)),
      settings:{...project.routingSettings,floorDatums:(project.routingSettings?.floorDatums||[]).filter(d=>schemeIds.has(d.schemeId))},
      profiles:(project.routingProfiles||[]).filter(p=>profileIds.has(p.id))});
    routingRouteScopeCache.values.set(key,scopeStamp);
  }
  return "route:2:"+scopeStamp+":"+routingStampDigest({nodes,segments:segments.map(({locked,...s})=>s),walk:cable.walk,from:cable.from,to:cable.to,roles:cable.roles,mounts:lines.map(l=>l.settings.mount||null),constraints});
}

// Отпечаток решения: маршрут обоих кабелей, указанные участки и их узлы.
// Изменился маршрут или сам участок — решение требует повторной проверки.
// Правки настроек объекта и правил разделения его не трогают: они оцениваются
// заново той же проверкой, которой решение и не мешает.
export function routingDecisionStamp(project, decision) {
  const cableById = new Map((project.routingCables || []).map(cable => [cable.id, cable]));
  const segmentById = new Map((project.routingSegments || []).map(segment => [segment.id, segment]));
  const cables = (decision.cableIds || []).map(id => cableById.get(id) || null);
  const segments = (decision.segmentIds || []).map(id => segmentById.get(id) || null);
  const nodeIds = new Set(segments.flatMap(segment => segment ? [segment.fromNodeId, segment.toNodeId] : []));
  const nodes = (project.routingNodes || []).filter(node => nodeIds.has(node.id));
  const lines = (project.routingLines || []).filter(line => cables.some(cable => cable?.roles?.some(role => role.lineId === line.id)));
  return routingInputStamp({
    cables: cables.map(cable => cable && { id: cable.id, status: cable.status, from: cable.from, to: cable.to, walk: cable.walk, roles: cable.roles }),
    segments: segments.map(segment => segment && { id: segment.id, fromNodeId: segment.fromNodeId, toNodeId: segment.toNodeId, locked: segment.locked }),
    nodes: nodes.map(node => ({ id: node.id, schemeId: node.schemeId, position: node.position })),
    lines: lines.map(line => ({ id: line.id, system: line.system })),
    runs: decision.runs || [],
  });
}

// Calculations registers its pure validator after loading. This keeps the model
// below geometry/calculations in the import graph and fails closed in model-only use.
let routingPlacementValidator=null;
export function registerRoutingPlacementValidator(validator) {
  if(typeof validator!=='function'||routingPlacementValidator)throw new Error('routingPlacementValidator');
  routingPlacementValidator=validator;
}

/** One model command: exact snapshot, sealed patch, explicit passage dimensions. */
export function routingApplyProposal(project,proposal,applyPatch) {
  const fail=code=>({project,changed:false,problems:[routingIssue(code)]});
  if(!proposal || proposal.status!=='ready' || !proposal.patch || proposal.unrouted?.length || proposal.diagnostics?.length) return fail('plannerBlocked');
  if(proposal.sourceStamp!==routingInputStamp(project)) return fail('stale');
  const sealed=routingInputStamp({sourceStamp:proposal.sourceStamp,patch:proposal.patch,requiredConfirmations:proposal.requiredConfirmations,preview:proposal.preview});
  if(proposal.proposalStamp!==sealed) return fail('plannerChanged');
  const patch=structuredClone(proposal.patch);
  for(const required of proposal.requiredConfirmations||[]) {
    const confirmation=proposal.confirmations?.find(c=>c.constraintId===required.constraintId);
    if(!confirmation?.confirmed || ![confirmation.widthMm,confirmation.heightMm].every(n=>Number.isFinite(n)&&n>0)) return fail('plannerConfirmation');
    if(required.existing && (confirmation.widthMm!==required.geometry.widthMm || confirmation.heightMm!==required.geometry.heightMm)) return fail('plannerConfirmation');
    const passage=patch.put?.routingConstraints?.find(c=>c.id===required.constraintId);
    if(!passage) return fail('plannerChanged');
    passage.geometry={...passage.geometry,widthMm:confirmation.widthMm,heightMm:confirmation.heightMm};
    const context=JSON.parse(required.geometryStamp.slice("routing:1:".length));
    context.geometry=passage.geometry;
    passage.confirmation={...passage.confirmation,confirmed:true,geometryStamp:routingInputStamp(context)};
  }
  const result=applyPatch(project,patch,{expectedStamp:proposal.sourceStamp});
  if(result.problems.length) return result;
  if(proposal.preview?.kind==='powerSupplyPlacement') {
    const preview=proposal.preview,next=result.project,same=(a,b)=>routingInputStamp(a)===routingInputStamp(b);
    if(!routingPlacementValidator)return fail('placementCalculation');
    const validation=routingPlacementValidator(next,preview);const assessment=validation.assessment;
    if(assessment.status==='blocked'||assessment.status!==(preview.placementStatus==='pendingConfirmations'?preview.afterConfirmationsStatus:preview.placementStatus)||!same(assessment.calculation,preview.calculation)||!same(assessment.preliminaryChecks,preview.preliminaryChecks))return fail('placementCalculation');
    const siteProblems=validation.siteProblems;if(siteProblems.length)return {project,changed:false,problems:siteProblems};
    const beforeSections=project.routingLedSections||[];const afterSections=next.routingLedSections||[];
    if(beforeSections.length!==afterSections.length)return fail('placementInvariant');
    for(const section of beforeSections){
      const updated=afterSections.find(s=>s.id===section.id);const assignment=preview.assignments?.find(a=>a.sectionId===section.id);
      if(!assignment&&same(updated,section))continue;
      if(!same(updated,section)&&!assessment.sectionIds.includes(section.id))return fail('placementInvariant');
      if(!updated||!same({...updated,powerSupplyNodeId:section.powerSupplyNodeId},section)||!assignment||assignment.beforeNodeId!==(section.powerSupplyNodeId||null)||assignment.powerSupplyNodeId!==updated.powerSupplyNodeId||section.powerSupplyLocked===true&&updated.powerSupplyNodeId!==section.powerSupplyNodeId)return fail('placementInvariant');
    }
    for(const node of project.routingNodes||[]){
      const updated=next.routingNodes?.find(n=>n.id===node.id);if(same(node,updated))continue;
      if(node.kind!=='powerSupply'||!preview.powerSupplies?.some(s=>s.nodeId===node.id)||node.data?.placementLocked===true||!same(node.position,updated?.position)&&!preview.movableNodeIds?.includes(node.id))return fail('placementInvariant');
      if(!same({...updated,position:node.position,data:node.data},node))return fail('placementInvariant');
    }
    if((next.routingNodes||[]).some(n=>n.kind==='ledFeed'&&!project.routingNodes?.some(old=>old.id===n.id)))return fail('placementInvariant');
    for(const segment of project.routingSegments||[])if(segment.locked){
      if(!same(segment,next.routingSegments?.find(s=>s.id===segment.id)))return fail('plannerLocked');
      for(const id of [segment.fromNodeId,segment.toNodeId])if(!same(project.routingNodes.find(n=>n.id===id)?.position,next.routingNodes.find(n=>n.id===id)?.position))return fail('plannerLocked');
    }
  }
  const contextStamp=routingRouteContextStamp(result.project);
  patch.put.routingCables=patch.put.routingCables.map(c=>({...c,review:{...c.review,routeStamp:routingRouteStamp(result.project,c,contextStamp)}}));
  return applyPatch(project,patch,{expectedStamp:proposal.sourceStamp});
}


/** Manual assignments only. Coordinates are supplied by the shared geometry seam;
 * invalid physical assignments stay visible as a draft, never repaired here. */
export function routingSetLedFeeds(project, input, applyPatch) {
  const fail = field => ({ project, changed: false, problems: [routingIssue("input", field)] });
  if (!input || !project.marks?.some(mark => mark.id === input.markId && mark.kind === "line") || !Array.isArray(input.feeds)) return fail("markId");
  const boundary = value => value && Number.isFinite(value.alongMm) && value.alongMm >= 0 && typeof value.hostGeometryStamp === "string";
  if (!boundary(input.start) || !boundary(input.end) || !input.profileSnapshot || !Array.isArray(input.channelMap || [])) return fail("start");
  const previous = input.sectionId ? project.routingLedSections?.find(section => section.id === input.sectionId) : null;
  if (input.sectionId && !previous) return fail("sectionId");
  const counters = { ...project.counters };
  const mint = kind => {
    const all = kind === "routingPorts" ? (project.routingNodes || []).flatMap(n => n.ports || []) : project[kind] || [];
    const key = "#" + kind;
    counters[key] = Math.max(Number(counters[key]) || 0, ...all.map(item => Number(item.id))) + 1;
    return String(counters[key]);
  };
  const nodes = [];
  function equipment(value, kind, portKinds) {
    if (value == null) return null;
    if (typeof value === "string") return project.routingNodes?.find(node => node.id === value && node.kind === kind)?.id || false;
    const old = value.id && project.routingNodes?.find(node => node.id === value.id && node.kind === kind);
    if (value.id && !old || !routingPositionValid(value.position)) return false;
    const ports = old?.ports || portKinds.map(portKind => ({ id: mint("routingPorts"), label: portKind.startsWith("ac") ? "AC" : "DC", kind: portKind, signals: [] }));
    const node = { ...old, id: old?.id || mint("routingNodes"), label: String(value.label || ""), kind, schemeId: value.schemeId, position: value.position, ports, data: { ...old?.data, ...value.data } };
    nodes.push(node); return node.id;
  }
  const supplyId = equipment(input.powerSupply, "powerSupply", ["acInput", "dcOutput"]);
  const controllerId = equipment(input.controller, "controller", ["dcInput", "dcOutput"]);
  if (supplyId === false || controllerId === false) return fail("powerSupply");
  const mark = project.marks.find(item => item.id === input.markId);
  const feedNodeIds = [];
  for (const feed of input.feeds) {
    if (!boundary(feed) || !routingPositionValid(feed.position)) return fail("feeds");
    const old = feed.id && project.routingNodes?.find(node => node.id === feed.id && node.kind === "ledFeed");
    if (feed.id && !old) return fail("feeds");
    const node = { ...old, id: old?.id || mint("routingNodes"), label: String(feed.label || old?.label || ""), kind: "ledFeed", schemeId: mark.schemeId,
      position: feed.position, host: { markId: mark.id, binding: "ledAlong" },
      ports: old?.ports || [{ id: mint("routingPorts"), label: "DC", kind: "dcInput", signals: [] }],
      data: { ...old?.data, alongMm: feed.alongMm, hostGeometryStamp: feed.hostGeometryStamp } };
    nodes.push(node); feedNodeIds.push(node.id);
  }
  if (new Set(feedNodeIds).size !== feedNodeIds.length) return fail("feeds");
  const section = { ...previous, id: previous?.id || mint("routingLedSections"), markId: mark.id, start: input.start, end: input.end,
    feedNodeIds, profileSnapshot: input.profileSnapshot, channelMap: input.channelMap || [] };
  delete section.powerSupplyNodeId; delete section.controllerNodeId;
  if (supplyId) section.powerSupplyNodeId = supplyId;
  if (controllerId) section.controllerNodeId = controllerId;
  return applyPatch(project, { put: { routingNodes: nodes, routingLedSections: [section] } }, input.expectedStamp ? { expectedStamp: input.expectedStamp } : {});
}

/** Typed impact set; no project writes and no implicit route rebuild. */
export function routingDependencies(project, changes = {}) {
  const state = routingState(project);
  const nodes = new Set(changes.nodeIds || []), segments = new Set(changes.segmentIds || []);
  const cables = new Set(changes.cableIds || []), lines = new Set(changes.lineIds || []), sections = new Set(changes.sectionIds || []);
  const schemes = new Set(changes.schemeIds || []), marks = new Set(changes.markIds || []), objects = new Set(changes.objectIds || []), profiles = new Set(changes.profileIds || []);
  for (const node of state.routingNodes) if (schemes.has(node.schemeId) || marks.has(node.host?.markId) || objects.has(node.host?.objectId)) nodes.add(node.id);
  for (const line of state.routingLines) if (profiles.has(line.profileId)) lines.add(line.id);
  for (const section of state.routingLedSections) if (marks.has(section.markId) || profiles.has(section.profileSnapshot?.id) || section.feedNodeIds.some(id => nodes.has(id)) || nodes.has(section.powerSupplyNodeId) || nodes.has(section.controllerNodeId)) sections.add(section.id);
  for (const segment of state.routingSegments) if (nodes.has(segment.fromNodeId) || nodes.has(segment.toNodeId) || profiles.has(segment.installationProfileId) || (changes.constraintIds || []).includes(segment.passageId)) segments.add(segment.id);
  for (const cable of state.routingCables) if (changes.settings || nodes.has(cable.from.nodeId) || nodes.has(cable.to.nodeId) || cable.walk.some(step => segments.has(step.segmentId)) || cable.roles.some(role => lines.has(role.lineId)) || profiles.has(cable.profileId)) cables.add(cable.id);
  for (const cable of state.routingCables) if (cables.has(cable.id)) for (const role of cable.roles) lines.add(role.lineId);
  if (changes.settings) for (const section of state.routingLedSections) sections.add(section.id);
  const reportIds = state.routingReports.filter(report => {
    const selection = report.inputSnapshot?.selection;
    return !selection || !Object.keys(selection).length || (selection.cableIds || []).some(id => cables.has(id)) || (selection.lineIds || []).some(id => lines.has(id)) || (selection.sectionIds || []).some(id => sections.has(id));
  }).map(report => report.id);
  return { nodeIds: [...nodes], segmentIds: [...segments], cableIds: [...cables], lineIds: [...lines], sectionIds: [...sections], reportIds };
}

// Поля паспортов общие для проверки ввода и именованных форм. Не типовые
// значения: незаполненное число остаётся null, источник сохраняется со снимком.
export const ROUTING_PROFILE_FIELDS = Object.freeze({
  cable: {dcConditionsConfirmed:"boolean",dcMethod:"text",dcAmbientMaxC:"number",dcCircuitsMax:"positive",dcLoadedConductors:"positive",execution:"text",material:"text",insulation:"text",ratedVoltageV:"number",maximumTemperatureC:"number",conductorShapeConfirmed:"boolean",resistanceModelConfirmed:"boolean",resistanceMinC:"number",resistanceMaxC:"number",soldered:"boolean",conductorConditionsConfirmed:"boolean",loadedConductors:"positive",diameterMm:"number",firePerformance:"text",shield:"text",pairs:"number",cores:{dcAmpacityA:"positive",shortCircuitWithstandA2s:"number",label:"text",function:"text",material:"text",sectionMm2:"positive",r20OhmKm:"number",alphaPerC:"number",xOhmKm:"number",temperatureC:"number",faultTemperatureC:"number"}},
  installation: {method:"text",medium:"text",ambientC:"number",arrangement:"text",circuits:"positive",spacingMm:"number",spacingConditionConfirmed:"boolean",soilThermalKmW:"positive",depthMm:"number",soilDrying:"boolean",thermalInsulation:"text",sameType:"boolean",equallyLoaded:"boolean",confirmed:"boolean",groupingFactor:"positive",temperatureFactor:"positive",notes:"text"},
  load: {inputKind:"text",network:"text",powerW:"number",currentA:"number",voltageV:"positive",cosPhi:"fraction",efficiency:"fraction",simultaneity:"fractionZero",phase:"text",balanced:"boolean",thirdHarmonicPercent:"percent",inrushA:"number",inrushMs:"number",leakageMa:"number",requiredRcdType:"text",voltageDropPercent:"percent",notes:"text"},
  protection: {currentKind:"text",kind:"text",standard:"text",curve:"text",ratedVoltageV:"positive",ratedA:"positive",settingA:"positive",I2A:"positive",breakingCapacityA:"positive",poles:"positive",deltaMa:"positive",rcdType:"text",delay:"text",calibrationC:"number",I2tA2s:"number",energyDurationS:"positive",energyMaxFaultA:"positive",energyConditionsConfirmed:"boolean",inrushWithstandA:"number",inrushWithstandMs:"number",permittedLeakageMa:"number",conditionalShortCircuitA:"positive",scpdStandard:"text",scpdCurve:"text",scpdRatedA:"positive",scpdI2A:"positive",scpdBreakingCapacityA:"positive",scpdCoordinationConfirmed:"boolean",pairedScpd:"text",conditionsConfirmed:"boolean",timeCurve:{currentA:"positive",maximumTimeS:"positive",waveform:"text",source:"text",upperEnvelopeConfirmed:"boolean"},notes:"text"},
  led: {powerBasis:"text",simultaneityMode:"text",operatingModes:{label:"text",channels:"text"},control:"text",internalModel:"text",internalModelConfirmed:"boolean",internalDropV:"number",internalMaximumLengthM:"positive",internalMaximumCurrentA:"positive",internalFeedScheme:"text",mode:"text",voltageV:"positive",powerPerMeterW:"number",cutStepMm:"positive",maximumLengthM:"positive",simultaneity:"fractionZero",commonCurrentPerMeterA:"number",minimumVoltageV:"positive",voltageDropPercent:"percent",allowedFeeds:"text",ribbonResistanceOhmM:"number",channels:{label:"text",powerShare:"fractionZero",powerPerMeterW:"number",currentPerMeterA:"number"},notes:"text"},
  powerSupply: {widthMm:"positive",depthMm:"positive",heightMm:"positive",componentKind:"text",inputKind:"text",inputPowerW:"number",availableCurrentA:"number",minimumAmbientC:"number",maximumAmbientC:"number",dcProtectionConfirmed:"boolean",outputFaultEnergyA2s:"number",idlePowerW:"number",controllerVoltageDropV:"number",channels:{label:"text",ratedCurrentA:"positive"},thirdHarmonicPercent:"percent",leakageMa:"number",requiredRcdType:"text",outputKind:"text",outputVoltageV:"positive",ratedPowerW:"positive",ratedCurrentA:"positive",availablePowerW:"number",inputVoltageV:"positive",inputCurrentA:"number",efficiency:"fraction",powerFactor:"fraction",inrushA:"number",inrushMs:"number",powerReservePercent:"percent",ambientC:"number",cooling:"text",control:"text",outputProtection:"text",currentLimitA:"number",accessible:"boolean",derating:{ambientC:"number",availablePowerW:"number"},notes:"text"},
});
function routingPassportDataValid(data,schema) {
  if(!data||!routingJsonValid(data)||Array.isArray(data))return false;
  return Object.entries(schema).every(([field,type])=>{
    const value=data[field];if(value==null)return true;
    if(typeof type==="object")return Array.isArray(value)&&value.every(row=>routingPassportDataValid(row,type));
    if(type==="text")return typeof value==="string";
    if(type==="boolean")return typeof value==="boolean";
    if(!Number.isFinite(value))return false;
    if(type==="fraction"||type==="fractionZero")return value>=(type==="fractionZero"?0:Number.MIN_VALUE)&&value<=1;
    if(type==="percent")return value>=0&&value<=100;
    if(type==="positive")return value>0;
    return /C$/.test(field)?true:value>=0;
  });
}
export function routingProfilePatch(project,input) {
  const fail=field=>({problems:[routingIssue("passportInput",field)]});
  if(!input||!ROUTING_PROFILE_FIELDS[input.family]||typeof input.label!=="string"||!input.label.trim()||!routingPassportDataValid(input.data,ROUTING_PROFILE_FIELDS[input.family]))return fail("profile");
  if(input.source!=null&&(!routingJsonValid(input.source)||Array.isArray(input.source)))return fail("source");
  const previous=input.id?(project.routingProfiles||[]).find(p=>p.id===input.id):null;
  if(input.id&&!previous||previous&&previous.family!==input.family)return fail("profileId");
  const profile={...(previous?{id:previous.id}:{}),label:input.label.trim(),family:input.family,revision:(previous?.revision||0)+1,data:structuredClone(input.data),source:structuredClone(input.source||{})};
  if(input.equipmentId)profile.equipmentId=input.equipmentId;
  return {patch:{put:{routingProfiles:[profile]}},problems:[]};
}
export function routingProfileAssignmentPatch(project,{profileId,target}={}) {
  const fail=()=>({problems:[routingIssue("passportAssignment","profileId")]});
  const profile=(project.routingProfiles||[]).find(p=>p.id===profileId),item=project[target?.collection]?.find(row=>row.id===target.id);
  if(!profile||!item)return fail();
  const snapshot=structuredClone(profile),next=structuredClone(item);
  if(profile.family==="cable"&&target.collection==="routingCables"){next.profileId=profile.id;next.profileSnapshot=snapshot;}
  else if(profile.family==="installation"&&target.collection==="routingSegments"){next.installationProfileId=profile.id;next.installationProfileSnapshot=snapshot;}
  else if(profile.family==="load"&&target.collection==="routingNodes")next.data={...next.data,loadSnapshot:snapshot};
  else if(profile.family==="load"&&target.collection==="routingLines")next.settings={...next.settings,loadSource:"circuitOverride",loadOverrideSnapshot:snapshot};
  else if(profile.family==="protection"&&target.collection==="routingCables")next.dcProtectionSnapshot=snapshot;
  else if(profile.family==="protection"&&target.collection==="routingLines")next.settings={...next.settings,protectionSnapshot:snapshot};
  else if(profile.family==="powerSupply"&&target.collection==="routingNodes")next.data={...next.data,powerSupplySnapshot:snapshot};
  else if(profile.family==="led"&&target.collection==="routingLedSections")next.profileSnapshot=snapshot;
  else return fail();
  return {patch:{put:{[target.collection]:[next]}},problems:[]};
}


function routingCalculationResultReferences(value,move,known){
  if(Array.isArray(value))return value.map(item=>routingCalculationResultReferences(item,move,known));
  if(!value||typeof value!=='object')return value;
  if(known.has(value.collection)&&typeof value.id==='string')return {...value,id:move(value.collection,value.id)};
  return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,routingCalculationResultReferences(item,move,known)]));
}
function routingCalculationSnapshotReferences(input,move){
  if(!input||typeof input!=='object')return input;
  const out={...input};
  if(input.contactNetwork)out.contactNetwork=routingCalculationSnapshotReferences(input.contactNetwork,move);
  const aliases={cables:'routingCables',lines:'routingLines',nodes:'routingNodes',segments:'routingSegments',sections:'routingLedSections',terminals:'routingTerminals'};
  for(const [field,kind] of Object.entries(aliases)){
    const owner=ROUTING_ID_OWNERS.find(row=>row.key===kind);
    if(!Array.isArray(input[field]))continue;
    out[field]=input[field].map(item=>{
      let next={...item,id:move(kind,item.id)};
      for(const [key,collection] of Object.entries(owner.refs||{}))next=routingMovePath(next,[key],collection,move);
      for(const [key,collection] of Object.entries(owner.lists||{}))next=routingMovePath(next,[key,'*'],collection,move);
      for(const [path,collection] of Object.entries(owner.paths||{}))next=routingMovePath(next,path.split('.'),collection,move);
      if(owner.nested&&Array.isArray(next[owner.nested]))next[owner.nested]=next[owner.nested].map(child=>({...child,id:move(owner.nestedKey,child.id)}));
      return next;
    });
  }
  const extras=[
    ['selection.cableIds.*','routingCables'],['selection.lineIds.*','routingLines'],['selection.sectionIds.*','routingLedSections'],
    ['cables.*.path.spans.*.segmentId','routingSegments'],['cables.*.path.spans.*.schemeId','schemes'],['cables.*.path.spans.*.toSchemeId','schemes'],
    ['lines.*.load.entries.*.nodeId','routingNodes'],['lines.*.load.entries.*.unitId','equipmentUnits'],['lines.*.load.entries.*.equipmentId','equipment'],
    ['lines.*.load.entries.*.snapshot.id','routingProfiles'],['lines.*.load.entries.*.snapshot.equipmentId','equipment'],['lines.*.load.entries.*.snapshot.data.equipmentId','equipment'],
    ['sections.*.geometry.feedPoints.*.nodeId','routingNodes'],['settings.floorDatums.*.schemeId','schemes'],
  ];
  let result=out;
  for(const [path,collection] of extras)result=routingMovePath(result,path.split('.'),collection,(kind,id)=>id==null?id:move(kind,id));
  return routingCalculationResultReferences(result,move,new Set([...ROUTING_COLLECTIONS,...EQUIPMENT_PERSISTED_COLLECTIONS,'routingPorts','marks','schemes','walls','schemeObjects','equipment','rooms','markTypes']));
}


export const ROUTING_ELECTRICAL_FIELDS=Object.freeze({
  earthing:'text',u0V:'positive',frequencyHz:'positive',continuousDuty:'boolean',sinusoidal:'boolean',significantHigherHarmonics:'boolean',
  purpose:'text',building:'text',dwellingHouse:'boolean',bathroom:'boolean',specialBath:'text',includesSockets:'boolean',
  voltageOrigin:'text',supplyLengthM:'number',upstreamDropV:'number',cmin:'fraction',zSourceROhm:'number',zSourceXOhm:'number',
  faultCurrentMaxA:'positive',residualFaultCurrentA:'positive',earthResistanceOhm:'number',leakageWaveform:'text',source:'text',
});
export function routingElectricalSettingsPatch(project,{lineId,data}={}){
  const line=project.routingLines?.find(row=>row.id===lineId&&row.system==='power');
  if(!line||!routingPassportDataValid(data,ROUTING_ELECTRICAL_FIELDS))return {problems:[routingIssue('passportInput','electrical')]};
  return {patch:{put:{routingLines:[{...line,settings:{...line.settings,electrical:structuredClone(data)}}]}},problems:[]};
}


export const ROUTING_LED_SECTION_FIELDS=Object.freeze({feedScheme:'text',distributionMode:'text',feedShares:{nodeId:'text',fraction:'fractionZero'},source:'text'});
export const ROUTING_LED_CONDITIONS_FIELDS=Object.freeze({ambientC:'number',cooling:'text',accessible:'boolean'});
export function routingLedCalculationPatch(project,{sectionId,data,nodeConditions=[]}={}){
  const section=project.routingLedSections?.find(row=>row.id===sectionId);
  const fail=()=>({problems:[routingIssue('passportInput','ledCalculation')]});
  if(!section||!routingPassportDataValid(data,ROUTING_LED_SECTION_FIELDS)||!Array.isArray(nodeConditions))return fail();
  if(data.feedShares?.some(row=>!section.feedNodeIds.includes(row.nodeId))||new Set((data.feedShares||[]).map(row=>row.nodeId)).size!==(data.feedShares||[]).length)return fail();
  const nodes=[];
  for(const condition of nodeConditions){const node=project.routingNodes?.find(n=>n.id===condition.nodeId&&['powerSupply','controller'].includes(n.kind));if(!node||!routingPassportDataValid(condition.data,ROUTING_LED_CONDITIONS_FIELDS))return fail();const data={...node.data,ledConditions:structuredClone(condition.data)};
    if(node.data?.serviceAccess && condition.data.accessible!==node.data?.ledConditions?.accessible)data.serviceAccess={...node.data.serviceAccess,status:condition.data.accessible===true?"accessible":condition.data.accessible===false?"inaccessible":"unknown"};
    nodes.push({...node,data});}
  return {patch:{put:{routingLedSections:[{...section,calculation:structuredClone(data)}],...(nodes.length?{routingNodes:nodes}:{})}},problems:[]};
}
export function routingLedWiringPatch(project,{cableId,lineId,cores,dcProtectionEnd,dcFaultCurrentA}={}){
  const cable=project.routingCables?.find(c=>c.id===cableId),line=project.routingLines?.find(l=>l.id===lineId&&l.system==='ledDc');
  const fail=()=>({problems:[routingIssue('passportInput','coreMap')]});
  if(!cable||!line||!cable.roles.some(r=>r.lineId===lineId)||!Array.isArray(cores)||cores.some(c=>!c.core||!c.fromSignal||!c.toSignal||!cable.profileSnapshot?.data?.cores?.some(row=>row.label===c.core))||new Set(cores.map(c=>c.core)).size!==cores.length)return fail();
  if(dcProtectionEnd!=null&&!['from','to'].includes(dcProtectionEnd)||dcFaultCurrentA!=null&&(!Number.isFinite(dcFaultCurrentA)||dcFaultCurrentA<=0))return fail();
  const coreMap=cores.map(c=>({core:c.core,function:c.function||c.fromSignal,from:{...cable.from,signal:c.fromSignal},to:{...cable.to,signal:c.toSignal}}));
  return {patch:{put:{routingCables:[{...cable,roles:cable.roles.map(r=>r.lineId===lineId?{...r,coreMap}:r),dcProtectionEnd:dcProtectionEnd??null,dcFaultCurrentA:dcFaultCurrentA??null}]}},problems:[]};
}
