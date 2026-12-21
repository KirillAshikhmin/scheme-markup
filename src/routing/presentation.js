import {equipmentRefLabel,equipmentRefUnitIds} from "../equipmentChecks.js";
import {equipmentSchedule} from "../equipmentRead.js";
import {equipmentEngineeringTables} from "../equipmentReports.js";
import { electricalPointRow, electricalMarkIsPhysical, electricalGroupRows, electricalAccessOf, electricalProjectIssues } from "./electricalProject.js";
import { buildCalculationInput, calculateCableQuantities, routingElectricalReportState, routingLedReportState } from "./calculations.js";
import { buildRoutingGeometry, routingCablePath, routingLedGeometry, routingPassageStamp, routingPointWorld } from "./geometry.js";
import { routingLaidCablePath, routingSegmentLayout } from "./layout.js";
import { routingState, routingDecisionValid, routingDecisionStamp, routingInputStampScope } from "./model.js";
import { routingContactGraphWithin } from "./terminals.js";
import { validateRouting, routingIssueState } from "./checks.js";

import { labelOf, planMmToFraction } from "../model.js";
import { strings, text } from "../strings.js";

/** Один проблемный участок показывается один раз, с доступом ко всем
 * связанным кабелям. Полные исходные замечания остаются в группе. */
export function routingPlannerIssueGroups(project, issues, selectedIds) {
  const selected = new Set(selectedIds), groups = [], byKey = new Map(), bySegment = new Map();
  for (const cable of project.routingCables || []) for (const step of cable.walk || []) {
    if (!bySegment.has(step.segmentId)) bySegment.set(step.segmentId, []);
    const list = bySegment.get(step.segmentId);
    if (!list.includes(cable.id)) list.push(cable.id);
  }
  for (const issue of issues) {
    const segment = issue.refs?.find(ref => ref.collection === 'routingSegments');
    const grouped = segment && ['plannerLocked', 'plannerObstacleUnknown'].includes(issue.code);
    const { refs = [], ...context } = issue;
    const key = grouped ? JSON.stringify([context, refs.filter(ref => ref.collection !== 'routingCables')]) : null;
    let group = key && byKey.get(key);
    if (!group) {
      const cables = grouped ? bySegment.get(segment.id) || [] : [];
      group = { issues: [], segmentId: grouped ? segment.id : null, cableIds: [...cables], selectedCableIds: [] };
      groups.push(group);
      if (key) byKey.set(key, group);
    }
    group.issues.push(issue);
    for (const ref of refs) if (ref.collection === 'routingCables' && !group.cableIds.includes(ref.id)) group.cableIds.push(ref.id);
    group.selectedCableIds = group.cableIds.filter(id => selected.has(id));
  }
  return groups;
}

/** Display-only fallback: an unnamed physical node is not a missing reference. */
export function routingNodeLabel(project, node) {
  if (!node) return null;
  if (node.label?.trim()) return node.label;
  const host = project.marks?.some(mark => mark.id === node.host?.markId) ? labelOf(project,node.host.markId) : null;
  if (node.kind === "ledFeed") return [host,strings.routing.nodeKinds.ledFeed,
    Number.isFinite(node.data?.alongMm) ? routingSheetNumber(node.data.alongMm)+" "+strings.routing.mm : null].filter(Boolean).join(" · ");
  return host || strings.routing.nodeKinds[node.kind] || strings.routing.node;
}

/** Индексы адресов замечаний: на контрольном объекте их тысячи, и поиск
 * линейным перебором на каждое занимает секунды. */
export function routingIssueIndex(project) {
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const portNode = new Map();
  for (const node of project.routingNodes || []) for (const port of node.ports || []) portNode.set(port.id, node);
  const cables = project.routingCables || [];
  const cablesById = new Map(cables.map(cable => [cable.id, cable]));
  const cableBySegment = new Map();
  const cablesByNode = new Map();
  const cablesByLine = new Map();
  for (const cable of cables) {
    for (const step of cable.walk || []) if (step.segmentId != null && !cableBySegment.has(step.segmentId)) cableBySegment.set(step.segmentId, cable);
    for (const id of [cable.from?.nodeId, cable.to?.nodeId]) if (id != null && !cablesByNode.has(id)) cablesByNode.set(id, cable);
    for (const role of cable.roles || []) if (role.lineId != null && !cablesByLine.has(role.lineId)) cablesByLine.set(role.lineId, cable);
  }
  return {
    sections: new Map((project.routingLedSections || []).map(row => [row.id, row])),
    terminals: new Map((project.routingTerminals || []).map(row => [row.id, row])),
    nodes, portNode,
    cables, cablesById, cableBySegment, cablesByNode, cablesByLine,
    segments: new Map((project.routingSegments || []).map(row => [row.id, row])),
    marks: new Map((project.marks || []).map(row => [row.id, row])),
  };
}

/** Адрес замечания: кабель, линия, узел, участок или метка. */
export function routingIssueTarget(project, issue, index = null) {
  const refs = issue.refs || [], ref = kind => refs.find(r => r.collection === kind)?.id;
  const lookup = index || routingIssueIndex(project);
  const section = lookup.sections.get(ref("routingLedSections"));
  const terminal = lookup.terminals.get(ref("routingTerminals"));
  const node = lookup.nodes.get(terminal?.nodeId || ref("routingNodes")) || lookup.portNode.get(ref("routingPorts"));
  const segment = lookup.segments.get(ref("routingSegments"));
  const cableId = ref("routingCables"), lineId = ref("routingLines");
  const cable = cableId ? lookup.cablesById.get(cableId)
    : lineId ? lookup.cablesByLine.get(lineId)
    : segment ? lookup.cableBySegment.get(segment.id)
    : node ? lookup.cablesByNode.get(node.id) : null;
  const firstNode = node || lookup.nodes.get(segment?.fromNodeId || cable?.from?.nodeId);
  const mark = lookup.marks.get(section?.markId || ref("marks"));
  return { selection: section ? {kind:"ledSection",id:section.id} : node && ["junction","powerSupply","controller","ledFeed"].includes(node.kind) ? {kind:"node",id:node.id} : cable ? {kind:"cable",id:cable.id} : node ? {kind:"node",id:node.id} : null,
    cableId:cable?.id, lineId:ref("routingLines"), segmentId:segment?.id, nodeId:node?.id,
    schemeId:firstNode?.schemeId || mark?.schemeId || ref("schemes"), field:issue.field || "", terminalId:terminal?.id, issueKey:issue.key };
}

/** Комнаты замечания. Для фильтра по помещению: прямая ссылка, точка
 * конфликта, концы кабеля или узел. Кабель может проходить через несколько
 * комнат — тогда он виден в каждой из них. */
export function routingRoomIndex(project) {
  const marks = new Map((project.marks || []).map(mark => [mark.id, mark]));
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const segments = new Map((project.routingSegments || []).map(segment => [segment.id, segment]));
  const outlines = new Map();
  for (const outline of project.outlines || []) {
    if (!outline?.roomId || !outline.schemeId) continue;
    if (!outlines.has(outline.schemeId)) outlines.set(outline.schemeId, []);
    outlines.get(outline.schemeId).push(outline);
  }
  const roomCache = new Map();
  const roomAtFraction = (schemeId, fraction) => {
    if (!fraction) return null;
    const found = (outlines.get(schemeId) || []).find(outline => routingFractionInOutline(fraction, outline));
    return found ? found.roomId : null;
  };
  // Комната узла: метка-хозяин, а если её нет (коробка, точка поворота) — место
  // на плане. Коробки комнат не носят, но стоят в помещении, и кабели,
  // которые через них идут, должны находиться фильтром этого помещения.
  const nodeRoom = nodeId => {
    if (roomCache.has(nodeId)) return roomCache.get(nodeId);
    const node = nodes.get(nodeId);
    const mark = node?.host?.markId != null ? marks.get(node.host.markId) : null;
    let room = mark?.roomId ?? null;
    if (!room && node?.position && Number.isFinite(node.position.xMm) && Number.isFinite(node.position.yMm)) {
      room = roomAtFraction(node.schemeId, planMmToFraction(project, node.schemeId, { x: node.position.xMm, y: node.position.yMm }));
    }
    roomCache.set(nodeId, room);
    return room;
  };
  const cableRooms = new Map();
  for (const cable of project.routingCables || []) {
    const rooms = new Set();
    const add = nodeId => { const room = nodeId != null ? nodeRoom(nodeId) : null; if (room) rooms.add(room); };
    add(cable.from?.nodeId); add(cable.to?.nodeId);
    for (const step of cable.walk || []) { const segment = segments.get(step.segmentId); if (segment) { add(segment.fromNodeId); add(segment.toNodeId); } }
    cableRooms.set(cable.id, rooms);
  }
  return { project, marks, nodes, outlines, cableRooms, nodeRoom };
}

/** Узлы шкафов: порты, за которыми стоит корпус (единица оборудования
 * `enclosure` с меткой). Нужны показу: первый вывод из шкафа рисуется
 * вертикально по стене шкафа, а не наискось в стороне от него. */
export function routingCabinetNodeIds(project) {
  const cabinetUnits = new Map((project.equipmentUnits || [])
    .filter(unit => unit.kind === "enclosure" && unit.location?.markId != null)
    .map(unit => [unit.id, unit.location.markId]));
  if (!cabinetUnits.size) return new Set();
  const cabinetMarks = new Set(cabinetUnits.values());
  const ids = new Set();
  for (const node of project.routingNodes || []) {
    if (node.host?.markId != null && cabinetMarks.has(node.host.markId)) ids.add(node.id);
    else if (node.data?.equipmentUnitId != null && cabinetUnits.has(node.data.equipmentUnitId)) ids.add(node.id);
  }
  return ids;
}

// Кабель принадлежит помещению, если в нём стоит любой его узел: конец-
// потребитель, распределительная коробка или проходная точка трассы. Пустое
// помещение — фильтр снят. Одна дверь и для списка «Кабели», и для «Объёма».
export function routingCableInRoom(index, cableId, roomId) {
  if (!roomId) return true;
  return index?.cableRooms?.get(cableId)?.has(roomId) === true;
}

// Точка в контуре помещения. Мост «миллиметры трассы → доли плана» — только
// `planMmToFraction`: он один знает калибровку, начало и поворот плана.
function routingFractionInOutline(fraction, outline) {
  if (!fraction || !Array.isArray(outline.points) || outline.points.length < 3) return false;
  let inside = false;
  for (let i = 0, j = outline.points.length - 1; i < outline.points.length; j = i, i += 1) {
    const a = outline.points[i], b = outline.points[j];
    if (a.y > fraction.y !== b.y > fraction.y && fraction.x < ((b.x - a.x) * (fraction.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function routingPointInOutline(project, schemeId, pointMm, outline) {
  return routingFractionInOutline(planMmToFraction(project, schemeId, pointMm), outline);
}

export function routingIssueRooms(index, issue, target = null) {
  const direct = (issue.refs || []).find(ref => ref.collection === "rooms")?.id ?? issue.evidence?.roomId;
  if (direct) return new Set([direct]);
  const found = target || routingIssueTarget(index.project, issue);
  if (!found) {
    // Прямая ссылка на метку или узел без адреса плана.
    for (const ref of issue.refs || []) {
      if (ref.collection === "marks") { const room = index.marks.get(ref.id)?.roomId; if (room) return new Set([room]); }
      if (ref.collection === "routingNodes") { const room = index.nodeRoom(ref.id); if (room) return new Set([room]); }
    }
    return new Set();
  }
  const point = issue.evidence?.pointMm;
  if (point && Number.isFinite(point.x) && found.schemeId) {
    const room = (index.outlines.get(found.schemeId) || []).find(outline => routingPointInOutline(index.project, found.schemeId, point, outline));
    if (room) return new Set([room.roomId]);
  }
  if (found.cableId && index.cableRooms.has(found.cableId)) return new Set(index.cableRooms.get(found.cableId));
  if (found.nodeId) { const room = index.nodeRoom(found.nodeId); if (room) return new Set([room]); }
  return new Set();
}

/** Метки, относящиеся к линии: потребители QF, концы кабелей и члены. */
export function routingLineMarks(project, line) {
  const ends = [...(line.members || []), ...(project.routingCables || []).flatMap(cable => (cable.roles || []).filter(role => role.lineId === line.id).flatMap(role => role.coreMap?.length ? role.coreMap.flatMap(core => [core.from, core.to]) : [cable.from, cable.to]))];
  const assigned = line.settings?.powerGroup?.consumerMarkIds;
  const sourceMarkId = project.routingNodes?.find(node => node.id === line.source?.nodeId)?.host?.markId;
  const memberMarks = new Set((line.members || []).map(end => project.routingNodes?.find(node => node.id === end.nodeId)?.host?.markId));
  return [...new Set((assigned?.length ? assigned : ends.map(end => project.routingNodes?.find(node => node.id === end?.nodeId)?.host?.markId)).filter(id => id && (id !== sourceMarkId || memberMarks.has(id)) && project.marks?.some(mark => mark.id === id)))];
}

/** Кабели, которые нужно подсветить для выбранной метки, узла или линии.
 * Светильник тянет за собой выключатели: их маршруты тоже часть цепи. */
// Цепочка кабеля: вся логическая линия (щит → коробки → потребители) и
// выключатели, которые управляют её концами. Иначе выделение обрывается на
// распределительной коробке, хотя провод идёт дальше.
function routingCircuitCableIds(project, seedId) {
  const cables = project.routingCables || [];
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const ids = new Set([seedId]);
  const lineIds = new Set((cables.find(cable => cable.id === seedId)?.roles || []).map(role => role.lineId));
  for (const cable of cables) if ((cable.roles || []).some(role => lineIds.has(role.lineId))) ids.add(cable.id);
  // Выключатель может быть на другой линии: ищем метки, которые управляют
  // концами выбранной цепи, и добавляем их кабели.
  const controlledBy = new Map();
  for (const mark of project.marks || []) for (const target of mark.electrical?.controlledMarkIds || []) {
    if (!controlledBy.has(target)) controlledBy.set(target, new Set());
    controlledBy.get(target).add(mark.id);
  }
  const switchMarks = new Set();
  for (const cable of cables) {
    if (!ids.has(cable.id)) continue;
    for (const end of [cable.from, cable.to]) {
      const markId = nodes.get(end?.nodeId)?.host?.markId;
      for (const controlling of controlledBy.get(markId) || []) switchMarks.add(controlling);
    }
  }
  const switchLines = new Set();
  for (const cable of cables) for (const end of [cable.from, cable.to]) {
    if (!switchMarks.has(nodes.get(end?.nodeId)?.host?.markId)) continue;
    ids.add(cable.id);
    for (const role of cable.roles || []) switchLines.add(role.lineId);
  }
  for (const cable of cables) if ((cable.roles || []).some(role => switchLines.has(role.lineId))) ids.add(cable.id);
  return [...ids];
}

export function routingSelectionCableIds(project, selection) {
  if (!selection) return [];
  if (selection.kind === "cable") return routingCircuitCableIds(project, selection.id);
  const cableIds = new Set();
  const lineIds = new Set();
  if (selection.kind === "line") lineIds.add(selection.id);
  const markIds = new Set();
  if (selection.kind === "mark") markIds.add(selection.id);
  if (selection.kind === "marks") for (const id of selection.ids || []) markIds.add(id);
  let nodes = [];
  if (selection.kind === "node") {
    const node = (project.routingNodes || []).find(row => row.id === selection.id);
    if (node) { nodes.push(node); if (node.host?.markId) markIds.add(node.host.markId); }
  }
  const queue = [...markIds];
  while (queue.length) {
    const markId = queue.pop();
    for (const node of project.routingNodes || []) if (node.host?.markId === markId) nodes.push(node);
    for (const mark of project.marks || []) if ((mark.electrical?.controlledMarkIds || []).includes(markId) && !markIds.has(mark.id)) { markIds.add(mark.id); queue.push(mark.id); }
  }
  for (const line of project.routingLines || []) {
    const marks = routingLineMarks(project, line);
    if (marks.some(id => markIds.has(id))) lineIds.add(line.id);
  }
  for (const lineId of lineIds) for (const cable of project.routingCables || []) if ((cable.roles || []).some(role => role.lineId === lineId)) cableIds.add(cable.id);
  const nodeIds = new Set(nodes.map(node => node.id));
  for (const cable of project.routingCables || []) if (nodeIds.has(cable.from?.nodeId) || nodeIds.has(cable.to?.nodeId)) cableIds.add(cable.id);
  return [...cableIds];
}

const ROUTING_ISSUE_RANK = Object.freeze({ error: 0, incomplete: 1, warning: 2 });const ROUTING_PLACE_CODES = new Set(["systemDistance", "distanceCrossing", "sharedPathForbidden", "sharedPathUnknown", "passage", "passageStale", "forbidden", "selfIntersection", "layoutCrossing", "previewBend", "previewBundleBend", "previewRiser", "previewSeparation", "previewSeparationContext"]);

/** Группировка повторяющихся геометрических замечаний по физическому месту:
 * считаются места и пары, каждая исходная пара остаётся доступной. */
export function routingIssueGroups(issues) {
  const groups = new Map();
  const spatial = new Map();
  // Стабильный порядок и расстояние до опорной точки дают одну группу по
  // обе стороны границы сетки, не сливая отдалённые места цепочкой соседей.
  const sorted = [...(issues || [])].sort((a, b) => {
    const pa = a.evidence?.pointMm || {}, pb = b.evidence?.pointMm || {};
    return String(a.code || "").localeCompare(String(b.code || ""))
      || (Number.isFinite(pa.x) ? pa.x : Infinity) - (Number.isFinite(pb.x) ? pb.x : Infinity)
      || (Number.isFinite(pa.y) ? pa.y : Infinity) - (Number.isFinite(pb.y) ? pb.y : Infinity)
      || (Number.isFinite(pa.z) ? pa.z : Infinity) - (Number.isFinite(pb.z) ? pb.z : Infinity)
      || String(a.key || "").localeCompare(String(b.key || ""));
  });
  for (const issue of sorted) {
    const evidence = issue.evidence || {};
    const segments = Array.isArray(evidence.segments) ? evidence.segments.filter(Boolean) : [];
    const point = evidence.pointMm && Number.isFinite(evidence.pointMm.x) ? evidence.pointMm : null;
    let key = issue.key || issue.code || "issue";
    let kind = "row";
    if (issue.code === "passportMissing") {
      // Паспортные проверки прибора — один открытый пункт: недостающие поля
      // перечисляются парами внутри, а не отдельным пунктом на каждое поле.
      const unit = (issue.refs || []).find(ref => ref.collection === "equipmentUnits")?.id;
      if (unit) key = "passport|unit:" + unit;
    } else if (issue.code === "passage" && evidence.wallId) {
      // Проход — один открытый пункт на стену: состояние прохода и все
      // участки, которые на него опираются.
      key = "passage|wall:" + evidence.wallId;
      kind = "place";
    } else if (ROUTING_PLACE_CODES.has(issue.code) && (segments.length || point)) {
      if (point && Number.isFinite(point.y)) {
        const cellSize = 150;
        const scope = issue.placeScope || issue.target?.schemeId || issue.evidence?.schemeId || "unknown:" + (segments.length ? segments.slice().sort().join(":") : issue.key || "");
        const cx = Math.floor(point.x / cellSize), cy = Math.floor(point.y / cellSize);
        const knownZ = Number.isFinite(point.z), cz = knownZ ? Math.floor(point.z / cellSize) : 0;
        const cellKey = (x, y, z) => [issue.code, scope, x, y, knownZ ? z : "unknown"].join("|");
        let match = null;
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
          for (let dz = knownZ ? -1 : 0; dz <= (knownZ ? 1 : 0); dz++) {
            for (const row of spatial.get(cellKey(cx + dx, cy + dy, cz + dz)) || []) {
              if (Math.hypot(row.point.x - point.x, row.point.y - point.y, knownZ ? row.point.z - point.z : 0) <= cellSize
                && (!match || row.order < match.order)) match = row;
            }
          }
        }
        if (match) key = match.key;
        else {
          key = issue.code + "|" + scope + "|place:" + [point.x, point.y, knownZ ? point.z : "unknown"].join(",");
          const bucketKey = cellKey(cx, cy, cz), candidates = spatial.get(bucketKey) || [];
          candidates.push({ key, point, order: groups.size }); spatial.set(bucketKey, candidates);
        }
      } else key = issue.code + "|segments:" + segments.slice().sort().join(":");
      kind = "place";
    }
    let group = groups.get(key);
    if (!group) {
      group = { key, code: issue.code, severity: issue.severity || "incomplete", kind, pointMm: point, issues: [], segments: new Set() };
      groups.set(key, group);
    }
    group.issues.push(issue);
    if (segments.length) for (const id of segments) group.segments.add(id);
    if ((ROUTING_ISSUE_RANK[issue.severity] ?? 3) < (ROUTING_ISSUE_RANK[group.severity] ?? 3)) group.severity = issue.severity;
    if (!group.pointMm && point) group.pointMm = point;
  }
  return [...groups.values()].sort((left, right) =>
    (ROUTING_ISSUE_RANK[left.severity] ?? 3) - (ROUTING_ISSUE_RANK[right.severity] ?? 3) || right.issues.length - left.issues.length);
}

/** Число пунктов по высшей серьёзности и число исходных замечаний. */
export function routingIssueSummary(issues) {
  const groups = routingIssueGroups(issues);
  return { error: groups.filter(group => group.severity === "error").length,
    incomplete: groups.filter(group => group.severity === "incomplete").length,
    warning: groups.filter(group => group.severity === "warning").length,
    total: groups.length, pairs: (issues || []).length };
}

/** Краткое обозначение пары в раскрытом месте. */
export function routingIssuePairLabel(issue, cables) {
  const ids = [...new Set((issue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id))];
  if (ids.length !== 2) return "";
  const label = id => (cables || []).find(cable => cable.id === id)?.label || text("routing.issueCableFallback", { id });
  const pair = text("routing.issuePairLabel", { first: label(ids[0]), second: label(ids[1]) });
  return Number.isFinite(issue.evidence?.distanceMm)
    ? text("routing.issuePairDistance", { pair, value: Math.round(issue.evidence.distanceMm) }) : pair;
}

/** Общий фильтр списка и плана; пара видна по любому из её кабелей. */
export function routingFilterIssues(project, issues, { severity = "", kind = "", cableIds = null, roomId = "", roomIndex = null } = {}) {
  const index = routingIssueIndex(project);
  const rooms = roomId ? roomIndex || routingRoomIndex(project) : null;
  return (issues || []).filter(issue => {
    if (severity && issue.severity !== severity) return false;
    if (kind && issue.evidence?.kind !== kind) return false;
    const target = issue.target || routingIssueTarget(project, issue, index);
    const refs = (issue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id);
    if (cableIds && (refs.length ? !refs.some(id => cableIds.has(id)) : target?.cableId && !cableIds.has(target.cableId))) return false;
    if (roomId) {
      const found = routingIssueRooms(rooms, issue, target);
      if (roomId === "__none" ? found.size > 0 : !found.has(roomId)) return false;
    }
    return true;
  });
}

/** Этаж точки известен только если все затронутые участки лежат на нём. */
export function routingIssueEvidenceScheme(issue, geometry, index = null) {
  const ids = issue.evidence?.segments || [];
  if (!ids.length) return null;
  const segments = index || new Map((geometry?.segments || []).map(row => [row.id, row]));
  let schemeId = null;
  for (const id of ids) {
    const segment = segments.get(id);
    if (!segment?.schemeId || segment.schemeId !== segment.toSchemeId || schemeId && schemeId !== segment.schemeId) return null;
    schemeId = segment.schemeId;
  }
  return schemeId;
}

/** Точки замечаний, относящиеся к одному этажу; без угадывания этажа. */
export function routingIssuePlanMarkers(issues, geometry, schemeId) {
  const floor = geometry?.floors?.find(row => row.schemeId === schemeId);
  if (!floor?.originMm) return [];
  const segments = new Map((geometry.segments || []).map(row => [row.id, row]));
  const localIssues = (issues || []).filter(issue => {
    const point = issue.evidence?.pointMm;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const ids = issue.evidence?.segments || [];
    if (!ids.length) {
      const explicit = issue.evidence?.schemeId || (issue.refs || []).find(ref => ref.collection === "schemes")?.id;
      return explicit === schemeId;
    }
    return routingIssueEvidenceScheme(issue, geometry, segments) === schemeId;
  });
  return routingIssueGroups(localIssues).filter(group => group.pointMm).map(group => ({
    key: group.key, severity: group.severity, count: group.issues.length,
    point: { x: group.pointMm.x - floor.originMm.x, y: group.pointMm.y - floor.originMm.y },
    issues: group.issues,
  }));
}

/** Только экранная группировка: сами места и исходные записи не меняются. */
export function routingClusterIssueMarkers(markers, toScreen, cellPx = 24) {
  const clusters = new Map();
  for (const marker of markers || []) {
    const point = toScreen(marker.point);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const key = Math.floor(point.x / cellPx) + ":" + Math.floor(point.y / cellPx);
    let cluster = clusters.get(key);
    if (!cluster) {
      cluster = { point, severity: marker.severity, places: 0, records: 0, sample: null };
      clusters.set(key, cluster);
    }
    if (cluster.places === 0 || (ROUTING_ISSUE_RANK[marker.severity] ?? 3) < (ROUTING_ISSUE_RANK[cluster.severity] ?? 3)) {
      cluster.severity = marker.severity;
      cluster.sample = marker.issues?.find(issue => issue.severity === marker.severity) || marker.issues?.[0] || null;
    }
    cluster.places += 1; cluster.records += marker.count || 0;
  }
  return [...clusters.values()];
}

function routingViewCheck(project, reports, kind, cable, stateOf) {
  const matching = reports.filter(r => r.kind === kind && (!cable || !Object.keys(r.inputSnapshot?.selection || {}).length || r.inputSnapshot?.selection?.cableIds?.includes(cable.id) || r.inputSnapshot?.selection?.lineIds?.some(id => cable.roles.some(role => role.lineId === id))));
  const states = matching.map(stateOf);
  const covered = (collection,id) => matching.some(r => !Object.keys(r.inputSnapshot?.selection || {}).length || r.inputSnapshot?.[collection]?.some(item=>item.id===id));
  const complete = cable || (project.routingCables || []).every(c=>covered("cables",c.id)) && (kind!=="geometry" || (project.routingLedSections || []).every(s=>covered("sections",s.id)));
  const state = !states.length || !complete ? "idle" : states.every(s => s === "current") ? "current" : "stale";
  const issues = matching.flatMap(r => r.results?.issues || []);
  const applicable = matching.some(r => r.results?.applicable);
  return {state,issues,applicable,ready:state === "current" && applicable && !issues.some(i => i.severity === "error" || i.severity === "incomplete")};
}

// The session owns the geometry checks, the project owns committed calculations.
export function routingOutputReports(project, sessionReports) {
  return [...new Set([...(sessionReports || []), ...(project.routingReports || [])])];
}

export function routingReportOutputState(project, report, context = {}) {
  if (!report) return "notRun";
  if (report.kind === "publicSummary") return report.results?.outputState || (report.issuedState === "checked" ? "actual" : "draft");
  const current = report.kind === "electrical" ? routingElectricalReportState(project, report)
    : report.kind === "ledSupply" ? routingLedReportState(project, report) : routingIssueState(project, report, context);
  if (current !== "current") return "stale";
  const calculation = report.results?.calculation;
  if (calculation?.status === "partial") return calculation.checks?.some(check => check.reason === "ledInternalModel" && check.status === "incomplete") ? "draft" : "partial";
  return report.issuedState === "checked" && (!calculation || calculation.status === "complete") ? "actual" : "draft";
}

export function routingElectricalOverview(project, reports, cable, reportState = report=>routingReportOutputState(project,report)) {
  const released = reports.filter(r => r.kind === "publicSummary" && r.results?.electricalState);
  if (released.length && reports.every(r=>r.kind==="publicSummary")) {
    const captured = cable ? released.flatMap(report=>report.results.cableStates || []).find(row=>row.cableId===cable.id)?.checks.electrical : released.find(report=>report.results.checks)?.results.checks.electrical;
    if (captured) return {...captured};
    const outputState=released[0].results.electricalState;
    return {state:outputState==="stale"?"stale":outputState==="notRun"?"idle":"current",outputState,ready:outputState==="actual"||outputState==="notApplicable"};
  }
  const ordered=(left,right)=>String(left.createdAt).localeCompare(String(right.createdAt));
  const cables = (cable ? [cable] : project.routingCables || []).filter(item => item.status !== "reserve");
  const lines = (project.routingLines || []).filter(line => line.system === "power" && cables.some(item=>item.roles.some(role=>role.lineId===line.id)));
  const calculations = reports.filter(r=>["electrical","ledSupply"].includes(r.kind));
  const isDc = cable && cable.status!=="reserve" && cable.roles.some(role=>(project.routingLines||[]).some(line=>line.id===role.lineId&&line.system==="ledDc"));
  const scopedLed = isDc ? calculations.filter(report=>report.kind==="ledSupply"&&report.inputSnapshot?.cables?.some(item=>item.id===cable.id)) : [];
  const sections = cable ? (project.routingLedSections || []).filter(section=>scopedLed.some(report=>report.inputSnapshot?.sections?.some(item=>item.id===section.id))) : project.routingLedSections || [];
  const states = [...lines.map(line=>{
    const matching = calculations.filter(report=>report.kind==="electrical"
      ? report.inputSnapshot?.lines?.some(item=>item.id===line.id)
      : report.results?.calculation?.values?.acCircuits?.some(item=>item.ref?.id===line.id));
    return matching.length ? reportState(matching.sort(ordered).at(-1)) : "notRun";
  }),...sections.map(section=>{
    const matching = calculations.filter(report=>report.kind==="ledSupply" && report.inputSnapshot?.sections?.some(item=>item.id===section.id));
    return matching.length ? reportState(matching.sort(ordered).at(-1)) : "notRun";
  })];
  const outputState = states.includes("draft") ? "draft" : states.includes("stale") ? "stale"
    : states.includes("partial") || states.includes("actual") && states.includes("notRun") ? "partial"
    : states.includes("notRun") || isDc && !scopedLed.length ? "notRun" : states.length ? "actual" : "notApplicable";
  return {state:outputState==="stale"?"stale":outputState==="notRun"?"idle":"current",outputState,ready:outputState==="actual"||outputState==="notApplicable"};
}

export function buildRoutingView(project, selection = null, context = {}) {
  const state = routingState(project);
  const reports = context.exactReports ? context.reports : routingOutputReports(project,context.reports);
  const issued = reports.every(report=>report.kind==="publicSummary") ? reports : [];
  // Отложенная проверка: панель сначала рисует план и состояние «выполняется»,
  // затем считает замечания и перерисовывает. Экспорт и отчёты по-прежнему
  // получают полный синхронный результат.
  const deferred = context.deferChecks === true && !issued.length && !context.readonly;
  const geometry = context.geometry || buildRoutingGeometry(project, { constraints: !deferred });
  const checkContext = {}, checkStates = new Map();
  function stateOf(report) {
    if (!checkStates.has(report)) checkStates.set(report, context.validity?.get(report) || routingIssueState(project, report, checkContext));
    return checkStates.get(report);
  }
  function check(kind, cable) {
    if (!issued.length) return routingViewCheck(project, reports, kind, cable, stateOf);
    const precise = cable ? issued.flatMap(report=>report.results?.cableStates || []).find(row=>row.cableId===cable.id)?.checks[kind]
      : issued.find(report=>report.results?.checks)?.results.checks[kind];
    if (precise) return {...precise,issues:[]};
    if (cable && issued.some(report=>Array.isArray(report.results?.cableStates))) return {state:"idle",issues:[],applicable:false,ready:false};
    const captured = !cable && issued.find(report=>report.results?.checkStates)?.results.checkStates[kind];
    if (captured) return {state:captured==="notRun"?"idle":captured==="stale"?"stale":"current",outputState:captured,issues:[],applicable:captured!=="notRun",ready:captured==="actual"};
    const summaries = issued.filter(report=>report.results?.checkKind===kind);
    return {state:summaries.length ? "current" : "idle",issues:[],applicable:summaries.length>0,
      ready:summaries.length>0 && summaries.every(report=>report.issuedState==="checked")};
  }
  const states=new Map();
  function reportState(report) {
    if (!states.has(report)) states.set(report,routingReportOutputState(project,report));
    return states.get(report);
  }
  // Отложенная проверка уже решена выше: и геометрия, и проверки совпадают.
  const pendingCheck = {state:context.stopped ? "idle" : "pending",outputState:context.stopped ? "notRun" : "pending",ready:false,issues:[],applicable:true};
  const checks = deferred ? {geometry:pendingCheck,topology:pendingCheck,electrical:pendingCheck}
    : {geometry:check("geometry"),topology:check("topology"),electrical:routingElectricalOverview(project,reports,null,reportState)};
  const findings = issued.length ? issued.flatMap(report=>report.results?.issues || []) : context.readonly ? reports.flatMap(report=>report.results?.issues || []) : deferred ? [] : [...(context.validateResults || validateRouting(project,{geometry})),...reports.filter(report=>["electrical","ledSupply"].includes(report.kind)&&reportState(report)!=="stale").flatMap(report=>report.results?.issues || [])];
  const issueIndex = routingIssueIndex(project);
  const geometrySegmentIndex = new Map((geometry.segments || []).map(row => [row.id, row]));
  const problems = [...new Map(findings.map(issue => [JSON.stringify([issue.code || issue.messageKey,issue.ruleId,issue.scope,issue.field,(issue.refs || []).map(ref=>[ref.collection,ref.id]).sort()]),issue])).values()].map(issue => {
    const knownReason = Object.hasOwn(strings.routingCalculation.electricalReasons,issue.code);
    const messageKey = issue.messageKey || (knownReason?"routingCalculation.electricalReasons."+issue.code:"routingOutput.publicIssue");
    const target = routingIssueTarget(project,issue,issueIndex);
    const evidenceScheme = routingIssueEvidenceScheme(issue, geometry, geometrySegmentIndex);
    const segmentIds = issue.evidence?.segments || [];
    const placeScope = evidenceScheme || (segmentIds.length ? "segments:" + segmentIds.slice().sort().join(":") : target.schemeId || "");
    return {...issue,messageKey,placeScope,target:evidenceScheme ? {...target, schemeId:evidenceScheme} : target};
  });
  const cables = state.routingCables.map(cable => {
    const lines = state.routingLines.filter(item => cable.roles.some(role => role.lineId === item.id));
    const from = state.routingNodes.find(item => item.id === cable.from.nodeId), to = state.routingNodes.find(item => item.id === cable.to.nodeId);
    const routingEndpointLabel = (end,node) => !node || end.portId && !node.ports?.some(port=>port.id===end.portId)
      || cable.status!=="reserve" && !end.portId ? null : routingNodeLabel(project,node);
    const path = routingCablePath(project,cable.id,geometry);
    // Заданная раскладка — своя ось кабеля; на поворотах её длина отличается
    // от общей осевой. Показывается и считается та, которую прокладывают.
    const laid = cable.walk.some(step => (project.routingSegments || []).some(segment => segment.id === step.segmentId && segment.layout))
      ? routingLaidCablePath(project, cable.id, geometry) : null;
    const cableChecks = deferred ? {geometry:pendingCheck,topology:pendingCheck,electrical:pendingCheck} : {geometry:check("geometry",cable),topology:check("topology",cable),electrical:routingElectricalOverview(project,reports,cable,reportState)};
    return {...cable,system:lines[0]?.system || null,systems:lines.map(l=>l.system),groups:lines.map(l=>l.settings.group).filter(Boolean),
      fromLabel:routingEndpointLabel(cable.from,from),toLabel:routingEndpointLabel(cable.to,to),fromMarkId:from?.host?.markId,toMarkId:to?.host?.markId,schemeId:from?.schemeId,
      schemeIds:[...new Set([from?.schemeId,to?.schemeId,...path.spans.flatMap(s=>[s.schemeId,s.toSchemeId])].filter(Boolean))],
      path, laidLengthMm: laid?.laid ? laid.lengthMm : null,
      checks:cableChecks,checkStatus:cableChecks.geometry.ready && cableChecks.topology.ready && (cableChecks.electrical.ready || cableChecks.electrical.outputState==="notRun") ? "checked" : cableChecks.geometry.state === "stale" || cableChecks.topology.state === "stale" || cableChecks.electrical.state === "stale" ? "stale" : "draft",
      selected:selection?.kind === "cable" && selection.id === cable.id};
  });
  // Локальные решения по общему пути: показываются в карточке и на
  // монтажном листе. Устаревшее решение видно, но ничего не закрывает.
  const decisions = state.routingDecisions.map(decision => ({
    ...decision,
    state: !routingDecisionValid(decision) ? "invalid" : routingDecisionStamp(project, decision) === decision.geometryStamp ? "current" : "stale",
    cableRows: decision.cableIds.map(id => cables.find(cable => cable.id === id) || null),
  }));
  const filters = context.filters || {}, query = (filters.query || "").trim().toLocaleLowerCase();  const visibleCables = cables.filter(c => (!filters.schemeId || c.schemeIds.includes(filters.schemeId)) && (!filters.system || c.systems.includes(filters.system))
    && (!filters.group || c.groups.includes(filters.group)) && (!filters.reserve || c.status === filters.reserve) && (!filters.status || c.checkStatus === filters.status)
    && [c.label,c.fromLabel,c.toLabel,...c.groups,...state.routingLines.filter(l=>c.roles.some(r=>r.lineId===l.id)).map(l=>l.label)].join(" ").toLocaleLowerCase().includes(query));
  const segmentIds = new Set(visibleCables.flatMap(c=>c.walk.map(s=>s.segmentId)));
  const segmentPointsWorld = geometry.segments.filter(s=>segmentIds.has(s.id)).map(s=>({segmentId:s.id,points:s.points}));
  const ledSections = state.routingLedSections.map(s=>({...s,schemeId:project.marks?.find(mark=>mark.id===s.markId)?.schemeId,label:labelOf(project,s.markId),geometry:routingLedGeometry(project,s.id,geometry)})), nodes = state.routingNodes.filter(node=>!node.data?.connectionDraft);
  const selected = selection?.kind === "node" ? nodes.find(n=>n.id===selection.id) : selection?.kind === "mark" ? project.marks?.find(m=>m.id===selection.id) : selection?.kind === "ledSection" ? ledSections.find(s=>s.id===selection.id) : selection?.kind === "line" ? state.routingLines.find(l=>l.id===selection.id) : cables.find(c=>c.selected);
  const passages = state.routingConstraints.filter(c=>c.kind==="passage").map((c,index)=>{
    const g = c.geometry;
    const point = (schemeId,position)=>position && routingPointWorld(project,{id:c.id,schemeId,position},{surfaces:geometry.surfaces}).xyzMm;
    return {id:c.id,label:c.label || text("routingOutput.passageMark",{number:index+1}),schemeId:c.schemeId,toSchemeId:g.toSchemeId || c.schemeId,
      entry:point(c.schemeId,g.entry),exit:point(g.toSchemeId || c.schemeId,g.exit),wallId:g.wallId,
      widthMm:g.widthMm,heightMm:g.heightMm,confirmed:c.confirmation?.confirmed===true && c.confirmation.geometryStamp===routingPassageStamp(project,c),
      state:c.confirmation?.status || "projected", source:c.confirmation?.source || null};
  });
  const endpoints = nodes.map(node=>({...node,label:routingNodeLabel(project,node),hostLabel:node.host?.markId ? labelOf(project,node.host.markId) : null}));
  return {geometry,cables,visibleCables,lines:state.routingLines,nodes:endpoints,ledSections,passages,decisions,segmentPointsWorld,groups:[...new Set(cables.flatMap(c=>c.groups))],
    empty:cables.length===0 && !ledSections.length,selected:selected || null,selection,problems,checks,status:checks.geometry.ready && checks.topology.ready && (checks.electrical.ready || checks.electrical.outputState==="notRun") ? "checked":"draft"};
}

function routingSheetNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits:2 }).format(value) : "—";
}

function routingSheetXYZ(point) {
  return point ? [point.x,point.y,point.z].map(routingSheetNumber).join(" / ") : "—";
}

function routingDiagram(line, cables, nodes, cableLabel) {
  const words = strings.routingOutput;
  const endpoint = (end,index,side) => {
    const node = nodes.get(end?.nodeId);
    return node ? {id:node.id,label:node.label || node.hostLabel || words.unnamed,kind:node.kind}
      : {id:index+"/"+side,label:words.unassigned,kind:"missing"};
  };
  const edges = cables.map((cable,index)=>({from:endpoint(cable.from,index,"from"),to:endpoint(cable.to,index,"to"),
    label:cableLabel(cable),status:cable.status}));
  const pages=[];
  const perPage=9;
  for(let begin=0;begin<Math.max(1,edges.length);begin+=perPage) {
    const part=edges.slice(begin,begin+perPage);
    const contacts=part.length ? part.flatMap(edge=>[edge.from,edge.to]) : [endpoint(line.source,0,"from"),...line.members.slice(0,9).map((member,index)=>endpoint(member,index,"to"))];
    const unique=new Map(contacts.map(node=>[node.id,node]));
    const neighbours=new Map([...unique.keys()].map(id=>[id,[]]));
    for (const edge of part) {
      neighbours.get(edge.from.id).push(edge.to.id);
      neighbours.get(edge.to.id).push(edge.from.id);
    }
    const depths=new Map();
    const start=line.source?.nodeId;
    for (const root of [start,...unique.keys()]) {
      if (!unique.has(root) || depths.has(root)) continue;
      const queue=[root];
      depths.set(root,0);
      for (let i=0;i<queue.length;i++) {
        const id=queue[i];
        for (const next of neighbours.get(id)) {
          if (depths.has(next)) continue;
          depths.set(next,depths.get(id)+1);
          queue.push(next);
        }
      }
    }
    const resultNodes=[...unique.values()].map(node=>({...node,depth:depths.get(node.id),source:node.id===start}));
    const resultEdges=part.map(edge=>({...edge,from:edge.from.id,to:edge.to.id}));
    pages.push({nodes:resultNodes,edges:resultEdges,continued:begin>0 || begin+perPage<edges.length});
  }
  return pages;
}

function routingPrintContact(nodes, end) {
  if (!end?.signal) return "";
  const words=strings.routingConnections;
  const port=nodes.get(end.nodeId)?.ports?.find(p=>p.id===end.portId);
  const contact=port?.signals?.find(item=>item.signal===end.signal);
  const splice=/^splice([1-9][0-9]*)$/.exec(end.signal);
  const purpose=words.contacts[contact?.purpose];
  const name=splice ? text("routingConnections.splice",{number:splice[1],purpose:purpose || strings.routingOutput.contact})
    : words.contacts[end.signal] || strings.routingOutput.contacts[end.signal] || strings.routingOutput.contact;
  return [name,contact?.terminal].filter(Boolean).join(" · ");
}

export function buildRoutingSheets(view, schedule = null, options = {}) {
  const words = strings.routingOutput;
  const schemes = options.schemes || [];
  const schemeTitle = id => {
    const scheme = schemes.find(item=>item.id===id);
    return scheme?.title || scheme?.name || "—";
  };
  const nodes = new Map(view.nodes.map(node=>[node.id,node]));
  const physical = new Map(view.geometry.nodes.map(node=>[node.id,node]));
  const lines = new Map(view.lines.map(line=>[line.id,line]));
  const state = view.status==="checked" && (!view.checks?.electrical || view.checks.electrical.ready) ? "checked" : "draft";
  const metadata = {state,electricalState:view.checks?.electrical?.outputState,madeAt:options.madeAt || "",revision:options.revision || ""};
  const pages = [];
  const rowsPerPage = 19;
  function tabulate(kind,title,headers,rows,subtitle = "") {
    for (let offset=0; offset<rows.length; offset+=rowsPerPage) {
      pages.push({...metadata,kind,title,subtitle,headers,rows:rows.slice(offset,offset+rowsPerPage)});
    }
  }
  function endpointLabel(endpoint) {
    const node=nodes.get(endpoint?.nodeId);
    const port=node?.ports?.find(port=>port.id===endpoint?.portId);
    return [...new Set([node?.label || node?.hostLabel,port?.label].filter(Boolean))].join(" · ") || words.unassigned;
  }
  const describe = cable => cable.roles.map(role=>lines.get(role.lineId)?.label).filter(Boolean).join(", ");
  const systems = cable => [...new Set(cable.roles.map(role=>lines.get(role.lineId)?.system).filter(Boolean))]
    .map(system=>strings.routing.systems[system] || system).join(", ");
  const status = cable => strings.routing[cable.status] || "—";
  const cableLabel = cable => cable.label || describe(cable) || words.unnamed;
  const selected = options.schemeIds ? new Set(options.schemeIds) : null;
  for (const geometryFloor of view.geometry.floors) {
    const {schemeId,datum,originMm}=geometryFloor;
    if (selected && !selected.has(schemeId)) continue;
    const floor = {schemeId,originMm,baseMm:datum ? datum.baseMm : view.geometry.floors.length===1 ? 0 : null};
    const subtitle = schemeTitle(schemeId);
    // План выбранных систем: тот же состав кабелей, что виден на экране при
    // фильтре. Журнал и ведомости остаются по всем кабелям.
    const chosenSystems = new Set(options.systems || []);
    const routeCables = chosenSystems.size ? view.cables.filter(cable => (cable.systems || []).some(system => chosenSystems.has(system))) : view.cables;
    const routes = routeCables.flatMap(cable=>cable.path.spans.filter(span=>span.schemeId===schemeId || span.toSchemeId===schemeId)
      .map(span=>({...span,locked:view.geometry.segments?.find(item=>item.id===span.segmentId)?.locked,label:cableLabel(cable),status:cable.status,
        systems:[...new Set(cable.roles.map(role=>lines.get(role.lineId)?.system).filter(Boolean))],
        system:lines.get(cable.roles[0]?.lineId)?.system})));
    for (const section of view.ledSections || []) {
      if (section.schemeId !== schemeId || !section.geometry.points.length) continue;
      if (chosenSystems.size && !chosenSystems.has("ledDc")) continue;
      routes.push({schemeId,toSchemeId:schemeId,points:section.geometry.points,label:section.label,system:"ledDc",systems:["ledDc"],status:"connected"});
    }
    const routePoints = routes.map(route=>route.points);
    const routeRows=[], shared=new Map();
    for(const route of routes) {
      if(!route.points.length)continue;
      const key=route.segmentId || JSON.stringify(route.points);
      let entry=shared.get(key);
      if(!entry) {
        const number=route.segmentId && view.geometry.segments?.findIndex(segment=>segment.id===route.segmentId);
        entry={kind:"segment",mark:text("routingOutput.routeMark",{number:Number.isInteger(number)&&number>=0?number+1:(view.geometry.segments?.length||0)+shared.size+1}),
          labels:[],points:route.points,locked:route.locked};
        shared.set(key,entry);
      }
      if(!entry.labels.includes(route.label))entry.labels.push(route.label);
    }
    // Подпись участка «У…» остаётся только в диагностической ведомости; на
    // плане её нет, и выносок она не строит.
    for(const entry of shared.values()) routeRows.push([entry.labels.join("\n"),entry.points.map(routingSheetXYZ).join(" → "),entry.locked?strings.routing.locked:"—"]);
    const passages = (view.passages || []).filter(p=>p.schemeId===schemeId || p.toSchemeId===schemeId)
      .map(p=>({...p,mark:text("routingOutput.passageCode",{number:(view.passages||[]).indexOf(p)+1}),point:p.schemeId===schemeId ? p.entry : p.exit}));
    const floorNodes=view.nodes.filter(node=>node.schemeId===schemeId && node.position);
    const markIds=[...new Set([...floorNodes.map(node=>node.host?.markId),...(view.ledSections || []).filter(section=>section.schemeId===schemeId).map(section=>section.markId)].filter(Boolean))];
    const heightRows = floorNodes.map(node=>[
      node.label || strings.routing.nodeKinds?.[node.kind] || words.unnamed,
      node.hostLabel || "—",
      routingSheetXYZ(physical.get(node.id)?.xyzMm),
      strings.routing.zRefs[node.position.zRef] || "—",
      routingSheetNumber(node.position.offsetMm),
    ]);
    // Технические ссылки участков — отдельная диагностическая ведомость:
    // на плане номера «У…» больше не печатаются.
    const segmentRows = (view.geometry.segments || []).filter(segment=>segment.schemeId===schemeId || segment.toSchemeId===schemeId).map((segment,index)=>{
      const owners=view.cables.filter(cable=>cable.walk.some(step=>step.segmentId===segment.id)).map(cable=>cableLabel(cable));
      return [text("routingOutput.routeMark",{number:index+1}),
        [...new Set(owners)].join(", ") || "—",
        segment.points.map(routingSheetXYZ).join(" → "),
        Number.isFinite(segment.lengthMm) ? routingSheetNumber(segment.lengthMm/1000) : "—",
        segment.locked ? strings.routing.locked : "—"];
    });
    pages.push({...metadata,kind:"plan",title:words.plan,subtitle,floor,routes,routePoints,passages,markIds});
    tabulate("routeLegend",words.routeLegend,words.routeHeaders,routeRows,subtitle);
    tabulate("routeSegments",words.routeSegments,words.routeSegmentHeaders,segmentRows,subtitle);
    tabulate("heights",words.heights,words.heightHeaders,heightRows,subtitle);
    const passageRows = passages.map(p=>[[p.mark+" · "+p.label,schemeTitle(p.schemeId)].filter(Boolean).join("\n"),schemeTitle(p.toSchemeId),routingSheetXYZ(p.entry),
      routingSheetXYZ(p.exit),[p.widthMm,p.heightMm].map(routingSheetNumber).join(" × "),
      (strings.routing.passageStates[p.state] || strings.routing.passageStates.projected)+(p.confirmed ? "" : " · "+words.unconfirmed)]);
    tabulate("passages",words.passages,words.passageHeaders,passageRows,subtitle);
    // Укрупнённые листы выхода из щитов и коробок: окно вокруг узла-источника,
    // чтобы пучок кабелей читался по отдельности на своём масштабе.
    const sourceCables = new Map();
    for (const cable of view.cables) {
      const end = cable.from?.nodeId !== cable.to?.nodeId ? cable.from?.nodeId : null;
      if (end) sourceCables.set(end, (sourceCables.get(end) || 0) + 1);
    }
    const detailRects = [];
    const detailRoom = box => {
      const area = rect => Math.max(0, rect.maxX - rect.minX) * Math.max(0, rect.maxY - rect.minY);
      const shared = detailRects.some(rect => {
        const width = Math.max(0, Math.min(box.maxX, rect.maxX) - Math.max(box.minX, rect.minX));
        const height = Math.max(0, Math.min(box.maxY, rect.maxY) - Math.max(box.minY, rect.minY));
        return width * height > 0.5 * Math.min(area(box), area(rect));
      });
      if (shared) return false;
      detailRects.push(box);
      return true;
    };
    const detailSheet = (title, line, center, half) => {
      const pad = 250;
      const box = { minX: center.x - half - pad, minY: center.y - half - pad, maxX: center.x + half + pad, maxY: center.y + half + pad };
      if (!detailRoom(box)) return false;
      pages.push({ ...metadata, kind: "plan", title, subtitle: line + " · " + subtitle,
        floor, routes, routePoints, passages, markIds, viewBox: box });
      return true;
    };
    const sourceDetailIds = new Set();
    for (const node of floorNodes.filter(node => ["junction","powerSupply","controller"].includes(node.kind) && (sourceCables.get(node.id) || 0) >= 6)) {
      const atLocal = { x: node.position.xMm, y: node.position.yMm };
      const near = [];
      for (const segment of view.geometry.segments || []) {
        if (segment.schemeId !== schemeId || !segment.points.length || !(segment.fromNodeId === node.id || segment.toNodeId === node.id)) continue;
        for (const point of segment.points) {
          const at = { x: point.x - originMm.x, y: point.y - originMm.y };
          if (Math.hypot(at.x - atLocal.x, at.y - atLocal.y) <= 1800) near.push(at);
        }
      }
      if (near.length < 4) continue;
      const pad = 250;
      const box = { minX: Math.min(...near.map(p => p.x)) - pad, minY: Math.min(...near.map(p => p.y)) - pad,
        maxX: Math.max(...near.map(p => p.x)) + pad, maxY: Math.max(...near.map(p => p.y)) + pad };
      if (!detailRoom(box)) continue;
      sourceDetailIds.add(node.id);
      pages.push({ ...metadata, kind: "plan", title: words.panelDetail,
        subtitle: (node.label || node.hostLabel || words.unnamed) + " · " + subtitle,
        floor, routes, routePoints, passages, markIds, viewBox: box });
    }
    // Укрупнённые листы плотных поворотов, отводов и проходов: пучок в шесть
    // и больше кабелей на повороте или в отводе, четыре и больше — в проходе.
    // Окно ставится вокруг места, а не на весь лист: монтажник видит, какой
    // кабель куда уходит, на своём масштабе. Окна не повторяются: новый лист
    // отвергается, только если половину его площади уже показывает прежний.
    const segmentById = new Map((view.geometry.segments || []).map(segment => [segment.id, segment]));
    const nodeCables = new Map();
    const passageCables = new Map();
    for (const cable of view.cables) for (const step of cable.walk || []) {
      const segment = segmentById.get(step.segmentId);
      if (!segment) continue;
      for (const nodeId of [segment.fromNodeId, segment.toNodeId]) {
        if (!nodeCables.has(nodeId)) nodeCables.set(nodeId, new Set());
        nodeCables.get(nodeId).add(cable.id);
      }
      if (segment.passageId) {
        if (!passageCables.has(segment.passageId)) passageCables.set(segment.passageId, new Set());
        passageCables.get(segment.passageId).add(cable.id);
      }
    }
    const turnCandidates = [];
    for (const node of floorNodes) {
      if (sourceDetailIds.has(node.id)) continue;
      const adjacent = (view.geometry.segments || []).filter(segment => segment.schemeId === schemeId && segment.points?.length
        && (segment.fromNodeId === node.id || segment.toNodeId === node.id));
      if (adjacent.length < 2) continue;
      const count = nodeCables.get(node.id)?.size || 0;
      if (count < 6) continue;
      if (adjacent.length >= 3) { turnCandidates.push({ node, kind: "branch", count }); continue; }
      const farEndOf = segment => segment.fromNodeId === node.id ? segment.points[segment.points.length - 1] : segment.points[0];
      const nodeEndOf = segment => segment.fromNodeId === node.id ? segment.points[0] : segment.points[segment.points.length - 1];
      const at = nodeEndOf(adjacent[0]);
      const ends = adjacent.map(farEndOf);
      const a = { x: at.x - ends[0].x, y: at.y - ends[0].y, z: (at.z || 0) - (ends[0].z || 0) };
      const b = { x: ends[1].x - at.x, y: ends[1].y - at.y, z: (ends[1].z || 0) - (at.z || 0) };
      const lenA = Math.hypot(a.x, a.y, a.z);
      const lenB = Math.hypot(b.x, b.y, b.z);
      if (lenA < 1 || lenB < 1) continue;
      const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (lenA * lenB)))) * 180 / Math.PI;
      if (angle >= 30) turnCandidates.push({ node, kind: "turn", count });
    }
    // Проходы плотнее поворотов по смыслу: сначала лист прохода, затем
    // поворот или отвод. Окно прохода, занявшее место, отменяет соседний
    // поворот только если половина его площади уже на листе.
    const passageDetail = passages.filter(p => p.schemeId === schemeId && p.entry && (passageCables.get(p.id)?.size || 0) >= 4)
      .map(p => ({ p, count: passageCables.get(p.id).size }));
    passageDetail.sort((a, b) => b.count - a.count);
    let passageSheets = 0;
    for (const { p, count } of passageDetail) {
      if (passageSheets >= 6) break;
      const entry = { x: p.entry.x - originMm.x, y: p.entry.y - originMm.y };
      const exit = p.toSchemeId === schemeId && p.exit ? { x: p.exit.x - originMm.x, y: p.exit.y - originMm.y } : null;
      const center = exit ? { x: (entry.x + exit.x) / 2, y: (entry.y + exit.y) / 2 } : entry;
      const half = exit ? Math.max(900, Math.hypot(exit.x - entry.x, exit.y - entry.y) / 2 + 400) : 1100;
      if (!detailSheet(words.passageDetail, text("routingOutput.passageDetailLine", { mark: p.mark, count }), center, half)) continue;
      passageSheets += 1;
    }
    turnCandidates.sort((a, b) => b.count - a.count);
    let turnSheets = 0;
    for (const candidate of turnCandidates) {
      if (turnSheets >= 8) break;
      const center = { x: candidate.node.position.xMm, y: candidate.node.position.yMm };
      if (!detailSheet(candidate.kind === "branch" ? words.branchDetail : words.turnDetail,
        (candidate.node.label || candidate.node.hostLabel || words.unnamed) + " · " + text("routingOutput.detailCables", { count: candidate.count }),
        center, candidate.kind === "branch" ? 1300 : 1100)) continue;
      turnSheets += 1;
    }
  }
  // Локальные решения по общему пути — рядом с участками: монтажник видит,
  // что два физических подвода разделены проектным решением, кем и когда оно
  // принято, и что монтаж с оборудованием этим не подтверждены.
  const decisionWords = strings.routing.decisions;
  const decisionRows = (view.decisions || []).filter(decision => !selected || decision.cableRows.some(cable => cable?.schemeIds?.some(id => selected.has(id)))).map(decision => [
    decision.cableRows.map(cable => cable ? cableLabel(cable) : words.unnamed).join("\n"),
    decision.segmentIds.map(id => text("routingOutput.routeMark", { number: view.geometry.segments.findIndex(segment => segment.id === id) + 1 })).join(", "),
    decision.runs.map(run => text("routingOutput.decisionRuns", { value: text("routing.decisions.run", { length: routingSheetNumber(run.lengthMm / 1000), from: routingSheetXYZ(run.fromMm), to: routingSheetXYZ(run.toMm) }) })).join("\n"),
    decisionWords.methods[decision.method] || decision.method,
    decision.separationMm == null ? "—" : routingSheetNumber(decision.separationMm),
    decision.author,
    routingOutputDateTime(decision.project?.at),
    text("routingOutput.decisionInstallation", { installation: decisionWords.installationStates[decision.installation?.status] || "—", equipment: decisionWords.equipmentStates[decision.equipment?.status] || "—" }),
    decisionWords.states[decision.state] || decision.state,
  ]);
  if (decisionRows.length) tabulate("routeDecisions", words.routeDecisions, words.routeDecisionHeaders, decisionRows);
  // Монтажная ведомость раскладки: кабели в физическом порядке укладки,
  // ширина полосы, просвет, высота, сторона и крепёж. Старый проект без
  // раскладки не получает сотню пустых строк — одна строка состояния.
  const layoutSegments = view.geometry?.segments || [];
  const layoutProject = { routingSegments: layoutSegments, routingCables: view.cables || [] };
  const layoutRows = [];
  for (const segment of layoutSegments) {
    if (!segment.layout) continue;
    if (selected && ![segment.schemeId, segment.toSchemeId].some(id => selected.has(id))) continue;
    const layout = routingSegmentLayout(layoutProject, segment.id);
    if (!layout) continue;
    const order = layout.rows.flat().map(id => {
      const cable = (view.cables || []).find(row => row.id === id);
      const place = layout.offsets.get(id);
      return (cable ? cableLabel(cable) : id) + (place ? " · Ø" + routingSheetNumber(place.diameterMm) + " · " + routingSheetNumber(place.offsetMm) : "");
    });
    const problems = layout.problems.filter(problem => problem.code !== "layoutMissing");
    // Крепёж в ведомости: изделие, монтажный габарит, допустимая нагрузка и
    // шаг. Нагрузку сверяет инженер по массе кабеля — в объекте её нет.
    const fastening = layout.fastening;
    const fasteningCell = fastening ? [
      fastening.label || strings.routing.unknown,
      layout.fasteningWidth != null ? text("routingOutput.sectionFasteningWidth", { value: routingSheetNumber(layout.fasteningWidth) }) : null,
      fastening.loadKg != null ? text("routingOutput.sectionFasteningLoad", { value: routingSheetNumber(fastening.loadKg) }) : null,
      fastening.spacingMm != null ? text("routingOutput.sectionFasteningSpacing", { value: routingSheetNumber(fastening.spacingMm) }) : null,
      fastening.source ? "(" + fastening.source + ")" : null,
    ].filter(Boolean).join(" · ") : "—";
    const stateParts = [];
    if (layout.deficitMm > 0) stateParts.push(text("routing.layoutUsed", { used: Math.round(layout.usedWidth), available: Math.round(layout.availableWidth), deficit: Math.round(layout.deficitMm) }));
    if (layout.fasteningDeficitMm > 0) stateParts.push(text("routing.problems.fasteningWidthExceeded", { used: Math.round(layout.usedWidth), available: Math.round(layout.fasteningWidth), deficit: Math.round(layout.fasteningDeficitMm) }));
    if (!stateParts.length && problems.length) stateParts.push(problems.map(problem => strings.routing.problems[problem.code] || problem.code).join(", "));
    layoutRows.push([
      text("routingOutput.routeMark", { number: layoutSegments.indexOf(segment) + 1 }),
      order.join("\n") || "—",
      routingSheetNumber(layout.usedWidth) + " / " + (layout.availableWidth != null ? routingSheetNumber(layout.availableWidth) : "—"),
      [routingSheetNumber(layout.gapMm), layout.heightMm != null ? routingSheetNumber(layout.heightMm) : "—", strings.routing.layoutSides[layout.side] || layout.side].join(" · "),
      fasteningCell,
      stateParts.length ? stateParts.join("; ") : "—",
    ]);
  }
  if (layoutRows.length) tabulate("segmentLayouts", words.segmentLayouts, words.segmentLayoutHeaders, layoutRows);
  else if ((view.cables || []).length) tabulate("segmentLayouts", words.segmentLayouts, words.segmentLayoutHeaders, [["—", strings.routing.layoutNotSet, "—", "—", "—", strings.routing.layoutNotSet]]);
  // Поперечные разрезы полос: кабели в рядах с марками, ширина и просвет.
  // Разрез нужен там, где полоса реально задана и в ней больше одного кабеля.
  const cableById = new Map((view.cables || []).map(cable => [cable.id, cable]));
  for (const segment of layoutSegments) {
    if (!segment.layout) continue;
    if (selected && ![segment.schemeId, segment.toSchemeId].some(id => selected.has(id))) continue;
    const layout = routingSegmentLayout(layoutProject, segment.id);
    if (!layout || layout.offsets.size < 2) continue;
    const number = layoutSegments.indexOf(segment) + 1;
    const floorRow = view.geometry.floors?.find(f => f.schemeId === segment.schemeId);
    const rows = layout.rows.map(row => row.map(id => {
      const place = layout.offsets.get(id);
      const cable = cableById.get(id);
      return { id, label: cable ? cableLabel(cable) : id, system: cable?.systems?.[0] || cable?.system || null,
        diameterMm: place?.diameterMm ?? null, offsetMm: place?.offsetMm ?? null };
    }));
    pages.push({ ...metadata, kind: "layoutSection", title: words.layoutSectionTitle,
      subtitle: text("routingOutput.routeMark", { number }) + " · " + schemeTitle(segment.schemeId),
      floor: floorRow ? { schemeId: floorRow.schemeId, originMm: floorRow.originMm, baseMm: floorRow.datum?.baseMm ?? 0 } : null,
      section: { number, rows, gapMm: layout.gapMm, side: layout.side,
        availableWidth: layout.availableWidth, usedWidth: layout.usedWidth, deficitMm: layout.deficitMm, heightMm: layout.heightMm,
        fastening: layout.fastening ? { label: layout.fastening.label || null, widthMm: layout.fasteningWidth,
          loadKg: Number.isFinite(layout.fastening.loadKg) ? layout.fastening.loadKg : null,
          spacingMm: Number.isFinite(layout.fastening.spacingMm) ? layout.fastening.spacingMm : null } : null,
        fasteningDeficitMm: layout.fasteningDeficitMm } });
  }
  const outputCables = view.cables.filter(cable=>!selected || cable.schemeIds.some(id=>selected.has(id)));
  const lineIds = new Set(outputCables.flatMap(cable=>cable.roles.map(role=>role.lineId)));
  const connectionRows = [];
  for (const line of view.lines) {
    if (selected && !lineIds.has(line.id) && ![line.source,...line.members].some(end=>selected.has(nodes.get(end?.nodeId)?.schemeId))) continue;
    const name = [line.label || words.unnamed,[strings.routing.systems[line.system],strings.routing.topologies?.[line.topology]].filter(Boolean).join(" · ")].filter(Boolean).join("\n");
    const related = outputCables.filter(cable=>cable.roles.some(role=>role.lineId===line.id));
    for (const diagram of routingDiagram(line,related,nodes,cableLabel)) {
      pages.push({...metadata,kind:"diagram",title:words.connections,subtitle:name.replace("\n"," · "),system:line.system,...diagram});
    }
    const rows = related.flatMap(cable=>cable.roles.filter(role=>role.lineId===line.id).map(role=>[
      name,endpointLabel(cable.from),cableLabel(cable),endpointLabel(cable.to),
      [status(cable),...(role.coreMap || []).map(core=>{
        const contacts=[routingPrintContact(nodes,core.from),routingPrintContact(nodes,core.to)].filter(Boolean).join(" → ");
        const purpose=strings.routingConnections.contacts[core.function] || words.contacts[core.function];
        return [core.core,contacts || purpose || words.contact].filter(Boolean).join(" · ");
      })].join("\n"),
    ]));
    if (!rows.length) rows.push([name,endpointLabel(line.source),"—",line.members.map(endpointLabel).join("\n") || words.unassigned,"—"]);
    connectionRows.push(...rows);
  }
  tabulate("connections",words.terminations,words.connectionHeaders,connectionRows);
  const supplied = schedule || outputCables.map(cable=>({label:cableLabel(cable),system:systems(cable),from:cable.fromLabel || endpointLabel(cable.from),
    to:cable.toLabel || endpointLabel(cable.to),status:status(cable),length:routingOutputCell((cable.laidLengthMm ?? cable.path.lengthMm)==null ? null : (cable.laidLengthMm ?? cable.path.lengthMm)/1000)}));
  tabulate("schedule",words.schedule,words.scheduleHeaders,supplied.map(row=>[row.label,row.system,row.from,row.to,row.status,row.length]));
  for (const table of options.outputTables || []) tabulate(table.kind,table.title,table.headers,table.rows,table.note);
  const bad = (view.problems || []).filter(issue=>["error","incomplete","warning"].includes(issue.severity));
  const problemRows = bad.map(issue=>[
    words.severity[issue.severity],
    view.cables.find(cable=>cable.id===issue.target?.cableId)?.label || nodes.get(issue.target?.nodeId)?.label || lines.get(issue.target?.lineId)?.label || schemeTitle(issue.target?.schemeId),
    issue.message || (issue.messageKey && text(issue.messageKey)!==issue.messageKey ? text(issue.messageKey,issue.args) : words.publicIssue),
  ]);
  if (state==="draft") {
    for (const kind of ["geometry","topology"]) {
      if (view.checks[kind]?.ready) continue;
      const label=strings.routing.checkKinds[kind];
      const status=strings.routing.checkStates[view.checks[kind]?.state || "idle"];
      problemRows.unshift([words.severity.incomplete,label,status]);
    }
  }
  // Замечания — отдельная ведомость в конце комплекта. Плановые листы идут
  // первыми: при 4000 замечаний список не должен отодвигать чертёж.
  tabulate("problems",words.problems,words.problemHeaders,problemRows);
  return pages;
}


// Количества сохраняют исходную точность. Округление принадлежит ведомости.
export function buildCableSchedule(project, results, options = {}) {
  const result=results || calculateCableQuantities(buildCalculationInput(project,options.selection).input);
  const format=value=>Number.isFinite(value)?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:3}).format(value):"—";
  const fields=["routeM","startAllowanceM","endAllowanceM","otherInstalledAllowanceM","installedM","electricalM","purchasePercent","purchaseExtraM","purchaseM"];
  const cables=result.cables.map(row=>({...row,purposes:routingCablePurposes(project,row.cableId),display:Object.fromEntries(fields.map(field=>[field,format(row[field])]))}));
  const procurement=result.procurement.map(row=>{
    // Убираем только машинный шум у точного десятичного шага (12.1*10).
    const scaled=row.purchaseM*10,nearest=Math.round(scaled);
    const purchaseRoundedM=row.purchaseM==null?null:Math.ceil(Math.abs(scaled-nearest)<=Number.EPSILON*Math.max(1,Math.abs(scaled))*4?nearest:scaled)/10;
    const roundingM=purchaseRoundedM==null?null:purchaseRoundedM-row.purchaseM;
    return {...row,purchaseRoundedM,roundingM,display:{installedM:format(row.installedM),purchaseM:format(row.purchaseM),purchaseRoundedM:format(purchaseRoundedM),roundingM:format(roundingM)}};
  });
  return {cables,procurement,report:{status:result.status,methodVersion:result.methodVersion,inputStamp:result.inputStamp,electricalChecked:false},issues:result.issues};
}

// Тип кабеля для сводки закупки: исполнение и состав жил из паспорта.
// Сечение жилы — не диаметр: в подпись типа идёт число жил и сечение.
const routingCableSectionText = value => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(value);
function routingCableTypeOf(profile) {
  const data = profile?.data;
  if (!data?.execution) return { key: "none", label: strings.routingOutput.withoutPassport };
  const counts = new Map();
  for (const core of data.cores || []) {
    if (!Number.isFinite(core.sectionMm2) || core.sectionMm2 <= 0) continue;
    counts.set(core.sectionMm2, (counts.get(core.sectionMm2) || 0) + 1);
  }
  const composition = [...counts.entries()].map(([section, count]) => count + "×" + routingCableSectionText(section)).join("+");
  const category = data.category && !data.execution.includes(data.category) ? data.category : "";
  return { key: [category, data.execution, composition, data.material, data.shield, data.ratedVoltageV].join("|"),
    label: [category, data.execution, data.execution.endsWith(composition) ? "" : composition,
      data.material && !["Cu","copper"].includes(data.material) ? data.material : "",
      data.shield, data.ratedVoltageV ? routingCableSectionText(data.ratedVoltageV)+" В" : ""].filter(Boolean).join(" ") };
}

/** Назначение линии для сводки: короткий ключ, слова — в словаре. */
function routingPurposeKey(line, extra = "") {
  const text = [line.label, line.settings?.group, line.settings?.powerGroup?.designation, extra].filter(Boolean).join(" ").toLocaleLowerCase();
  if (line.system === "dali") return "dali";
  if (line.system === "ledDc") return "led";
  if (line.system === "modbusRtu") return "modbus";
  if (line.system === "ethernet") return "ethernet";
  if (line.system === "signal") {
    if (line.settings?.contact?.type==="dry" || line.settings?.twistedPairPlan) return "dryContacts";
    if (line.settings?.leakDetection) return "sensors";
    if (/lan|провайдер|интернет|витая|ethernet/.test(text)) return "ethernet";
    if (/ntc|датчик|геркон|протеч|движ|дым|темп|влаж|di-/.test(text)) return "sensors";
    return "signals";
  }
  if (line.system === "power") {
    if (/свет|освещ|люстр|подсвет/.test(text)) return "lighting";
    if (/розет/.test(text)) return "sockets";
    if (/тёпл|тепл/.test(text) && /пол/.test(text)) return "floors";
    if (/вытяж|вароч|духов|пмм|посудом|холодиль|стирал|сушил|сплит|кондиц|свч|измельчит|осмос|техник/.test(text)) return "appliances";
    return "power";
  }
  return "other";
}

/** Назначения кабеля: все линии, в ролях которых он участвует. Порядок —
 * порядок ролей; повтор не дублируется. */
export function routingCablePurposes(project, cableId) {
  const cable = (project.routingCables || []).find(row => row.id === cableId);
  if (!cable) return [];
  const lines = new Map((project.routingLines || []).map(line => [line.id, line]));
  const execution = String(cable.profileSnapshot?.data?.execution || "").toLocaleLowerCase();
  const extra = [cable.label, execution].filter(Boolean).join(" ");
  const found = new Set();
  for (const role of cable.roles || []) {
    const line = lines.get(role.lineId);
    if (!line) continue;
    found.add(routingPurposeKey(line, extra));
  }
  if (!found.size) found.add("other");
  return [...found];
}

/** Сводка «сколько кабеля нужно»: монтажная длина, запас и закупка по типу
 * кабеля, а не по линиям. Тип — исполнение и состав жил паспорта; кабели без
 * паспорта сводятся отдельной строкой. Сумма не выдумывается: если хотя бы
 * у одного кабеля длины нет, итог типа остаётся неизвестным. */
export function routingCableTypeSummary(cables = []) {
  const groups = new Map();
  for (const cable of cables) {
    if (cable.excluded) continue;
    const type = routingCableTypeOf(cable.profileSnapshot);
    let group = groups.get(type.key);
    if (!group) {
      group = { key: type.key, label: type.label, cableIds: [], reserveCableIds: [], installedM: 0, purchaseExtraM: 0, purchaseM: 0, missing: [] };
      groups.set(type.key, group);
    }
    group.cableIds.push(cable.cableId);
    if (!group.purposeCounts) group.purposeCounts = new Map();
    for (const purpose of cable.purposes || []) group.purposeCounts.set(purpose, (group.purposeCounts.get(purpose) || 0) + 1);
    if (cable.status === "reserve") group.reserveCableIds.push(cable.cableId);
    for (const field of ["installedM", "purchaseExtraM", "purchaseM"]) {
      const meters = field === "installedM" && "orderBaseM" in cable ? cable.orderBaseM : cable[field];
      group[field] = group[field] === null || meters == null ? null : group[field] + meters;
    }
    group.missing.push(...(cable.missing || []).map(field => ({ cableId: cable.cableId, field })));
  }
  return [...groups.values()].map(group => {
    let purchaseRoundedM = null;
    if (group.purchaseM != null) {
      // Машинный шум точного десятичного шага убирается так же, как в ведомости.
      const scaled = group.purchaseM * 10, nearest = Math.round(scaled);
      purchaseRoundedM = Math.ceil(Math.abs(scaled - nearest) <= Number.EPSILON * Math.max(1, Math.abs(scaled)) * 4 ? nearest : scaled) / 10;
    }
    const purposeOrder = ["sockets", "lighting", "dali", "sensors", "modbus", "led", "ethernet", "floors", "appliances", "power", "signals", "other"];
    const purposes = [...(group.purposeCounts || new Map()).entries()]
      .sort((a, b) => b[1] - a[1] || purposeOrder.indexOf(a[0]) - purposeOrder.indexOf(b[0]))
      .map(([purpose]) => purpose);
    delete group.purposeCounts;
    return { ...group, purposes, purchaseRoundedM, roundingM: purchaseRoundedM == null ? null : purchaseRoundedM - group.purchaseM };
  }).sort((a, b) => (a.key === "none" ? 1 : 0) - (b.key === "none" ? 1 : 0) || (b.purchaseM ?? -1) - (a.purchaseM ?? -1) || a.label.localeCompare(b.label, "ru"));
}

function routingOutputValue(value, digits = 3) {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value !== 0 && Math.abs(value) < 10 ** -digits) return new Intl.NumberFormat("ru-RU",{maximumSignificantDigits:3,notation:Math.abs(value)<1e-6?"scientific":"standard",useGrouping:false}).format(value);
    return new Intl.NumberFormat("ru-RU",{maximumFractionDigits:digits,useGrouping:false}).format(value);
  }
  if (typeof value === "boolean") return value ? strings.routingCalculation.yes : strings.routingCalculation.no;
  if (Array.isArray(value)) return value.map(item=>routingOutputValue(item,digits)).join(" · ");
  if (value && typeof value === "object") return Object.values(value).map(item=>routingOutputValue(item,digits)).join(" · ");
  return value ?? "—";
}

export function routingOutputCell(value) {
  return routingOutputValue(value);
}

export function routingOutputDateTime(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return "—";
  return new Intl.DateTimeFormat("ru-RU",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Europe/Moscow"}).format(time)+" "+strings.routingOutput.moscowTime;
}

function routingOutputLookup(dictionary,key) {
  return dictionary && Object.hasOwn(dictionary,key) ? dictionary[key] : undefined;
}

function routingConductorLabel(value) {
  return routingOutputLookup(strings.routingOutput.contacts,value) || routingOutputLookup(strings.routingCalculation.ledChannelNames,value) || value;
}

function routingInputDisplay(input) {
  const w=strings.routingCalculation;
  const choice={waveform:"leakageWaveform",allowedFeeds:"feedScheme",dcMethod:"method"}[input.name] || input.name;
  const format = value => {
    if (Array.isArray(value)) return value.map(format).join(" · ");
    if (typeof value === "string") {
      if (["channel","core"].includes(input.name)) return routingConductorLabel(value);
      if (input.name==="check") return w.fields[value] || w.ruleNames[value] || w.electricalReasons[value] || value;
      return routingOutputLookup(w.choices[choice],value) || value;
    }
    return routingOutputValue(value,5);
  };
  const unit=["category","label","boolean","document","clause","input","1"].includes(input.unit)?"":input.unit;
  return [routingOutputField(input.name),format(input.value),unit,input.source&&routingOutputValue(input.source)].filter(Boolean).join(" · ");
}

function routingOutputTable(kind, title, headers, rows, note = "") {
  return {kind,title,headers,rows,note};
}

function routingOutputField(field) {
  const w=strings.routingCalculation, key=field.split(".").at(-1);
  return w.fields[key] || w.electricalInputs[key] || field;
}

export function routingOutputCheckState(check) {
  return check.outputState || (check.state==="stale"?"stale":check.state==="idle"?"notRun":check.ready?"actual":"draft");
}

function routingCalculationTables(project, reports, view, scope) {
  const w=strings.routingCalculation, words=strings.routingOutput;
  const statuses=Object.entries(view.checks).map(([kind,check])=>[strings.routing.checkKinds[kind],scope,words.states[routingOutputCheckState(check)],null,null,null]);
  const checks=[],values=[],sources=new Map();
  for (const report of reports) {
    if (!["electrical","ledSupply"].includes(report.kind)) continue;
    const outputState=routingReportOutputState(project,report), result=report.results?.calculation;
    const input=report.inputSnapshot || {};
    const label=ref=>{
      const rows={routingLines:input.lines,routingCables:input.cables,routingNodes:input.nodes};
      return rows[ref.collection]?.find(item=>item.id===ref.id)?.label
        || (ref.collection==="routingLedSections" && labelOf(project,input.sections?.find(item=>item.id===ref.id)?.markId))
        || null;
    };
    const areas=report.kind==="ledSupply" ? (input.sections||[]).map(row=>labelOf(project,row.markId)) : (input.lines||[]).map(row=>row.label);
    const area=areas.filter(Boolean).join(", ") || (report.kind==="ledSupply"?w.ledSupply:w.electrical);
    const method=[report.methodVersion,report.sourceVersions?.ruleSetId,report.sourceVersions?.ruleSetVersion].filter(Boolean).join(" · ");
    statuses.push([report.kind==="ledSupply"?w.ledSupply:w.electrical,area,words.states[outputState],routingOutputDateTime(report.createdAt),method,
      outputState==="stale"?words.staleExcluded:(result?.missing||[]).map(routingOutputField).join(", ")]);
    // A current journal never presents a stale electrical value against a new walk.
    if (!result || outputState==="stale") continue;
    const measure=(name,row,fields)=>fields.forEach(([key,unit])=>values.push([name,w.ledSummary[key]||w.electricalInputs[key]||w.fields[key]||key,row[key]??null,unit,words.states[outputState],method]));
    const circuitFields=[["loadA","A"],["ampacityA","A"],["voltageDropV","V"],["upstreamDropV","V"],["totalVoltageDropV","V"],["voltageDropPercent","%"],["faultMinA","A"],["disconnectionTimeS","s"]];
    for (const line of [...(result.values.lines||[]),...(result.values.acCircuits||[])]) measure(line.label||area,line,circuitFields);
    for (const section of result.values.sections||[]) {
      const name=label(section.ref)||area;
      measure(name,{...section,stripLengthM:section.lengthM},[["stripLengthM","m"],["powerW","W"],["commonCurrentA","A"]]);
      for (const channel of section.channels) {
        measure(name+" · "+routingConductorLabel(channel.label),channel,[["currentA","A"],["dropV","V"],["dropPercent","%"]]);
      }
    }
    for (const controller of result.values.controllers||[]) {
      const name=label(controller.ref)||w.ledControllerValues;
      measure(name,controller,[["outputW","W"],["inputPowerW","W"],["inputCurrentA","A"],["supplyCableDropV","V"],["controllerDropV","V"]]);
    }
    for (const cable of result.values.cables||[]) for (const core of cable.cores) {
      measure((label(cable.ref)||w.cable)+" · "+routingConductorLabel(core.core),core,[["currentA","A"],["resistanceOhm","Ω"],["ampacityA","A"]]);
    }
    for (const assumption of result.assumptions||[]) {
      values.push([[...new Set(assumption.refs.map(label).filter(Boolean))].join(", ") || area,w.assumptions||w.electricalStatuses.incomplete,w.electricalReasons[assumption.reason]||assumption.reason,null,words.states[outputState],method]);
    }
    for (const supply of result.values.supplies||[]) measure(label(supply.ref)||w.ledSupply,supply,[["loadW","W"],["requiredPowerW","W"],["availablePowerW","W"],["requiredCurrentA","A"],["availableCurrentA","A"]]);
    for (const check of result.checks) {
      const where=[...new Set(check.refs.map(label).filter(Boolean))].join(", ") || area;
      const title=[w.ruleNames[check.ruleId]||check.ruleId,w.electricalStatuses[check.status],w.electricalReasons[check.reason]].filter(Boolean).join("\n");
      const bound=(name,value)=>value==null?"":name+" · "+routingOutputValue(value,5)+" "+(check.unit||"");
      const parameters=check.inputs.map(routingInputDisplay);
      const source=[...check.clauses,...(check.sources||[]).map(s=>s.version)].filter(Boolean).join(" · ");
      for (const citation of check.sources||[]) {
        const key=JSON.stringify([citation.version,citation.url]);
        if (!sources.has(key)) sources.set(key,[citation.version,citation.url]);
      }
      checks.push([where,title,[check.formula,bound(w.resultValue,check.value),bound(w.limit,check.limit)].filter(Boolean).join("\n"),[...parameters,source].filter(Boolean).join("\n"),check.missing.map(routingOutputField).join("\n"),words.states[outputState],method]);
    }
  }
  return [
    routingOutputTable("results",words.summary,words.statusHeaders,statuses),
    routingOutputTable("values",words.values,words.valueHeaders,values),
    routingOutputTable("calculation",words.calculations,words.calculationHeaders,checks),
    routingOutputTable("sources",words.sources,words.sourceHeaders,[...sources.values()]),
  ];
}

function routingQuantityTables(schedule, electricalState) {
  const w=strings.routingCalculation, words=strings.routingOutput;
  const fmtFields=["routeM","startAllowanceM","endAllowanceM","otherInstalledAllowanceM","installedM","purchasePercent","purchaseExtraM","purchaseM"];
  const exact = value=>Number.isFinite(value)?Number(value.toFixed(3)):null;
  const journal=schedule.cables.map(row=>{
    const source=row.profileSnapshot?.source;
    const allowanceFields=Object.entries(row.allowanceSources || {});
    const allowanceOrigins=new Set(allowanceFields.map(([,value])=>value.source));
    const origins=allowanceOrigins.size===1?[w.allowances+" · "+words.allowanceSource[[...allowanceOrigins][0]]]
      : allowanceFields.map(([key,value])=>routingOutputField(key)+" · "+words.allowanceSource[value.source]);
    const metadata = [row.profileSnapshot?.label,[source?.document,source?.revision || source?.version,source?.page || source?.clause].filter(Boolean).join(" · "),
      ...origins,
      words.supply[row.supply], row.supply==="extension" ? routingOutputCell(row.includedM)+" м" : "",
      row.missing.length ? w.missing+" · "+row.missing.map(routingOutputField).join(", ") : ""];
    return [row.label||words.unnamed,w[row.status]||row.status,...fmtFields.map(field=>exact(row[field])),metadata.filter(Boolean).join("\n"),words.states[electricalState]];
  });
  const cableLabels=new Map(schedule.cables.map(row=>[row.cableId,row.label]));
  const procurement=schedule.procurement.map(row=>{
    const data=row.profileSnapshot?.data;
    const name=data?[data.category,data.execution,w.choices.material[data.material]||data.material,data.insulation,data.shield,data.firePerformance,Number.isFinite(data.ratedVoltageV)?routingOutputCell(data.ratedVoltageV)+" В":null,(data.cores||[]).map(core=>[routingConductorLabel(core.label),routingOutputCell(core.sectionMm2)+" мм²",core.material&&core.material!==data.material?w.choices.material[core.material]||core.material:null].filter(Boolean).join(" · ")).join("; ")].filter(Boolean).join(" · "):[w.none,...row.cableIds.map(id=>cableLabels.get(id))].filter(Boolean).join(" · ");
    return [name,row.cableIds.length,row.reserveCableIds.length,...["installedM","purchaseExtraM","purchaseM","roundingM","purchaseRoundedM"].map(field=>exact(row[field])),words.states[electricalState]];
  });
  return [
    routingOutputTable("journal",w.journal,words.journalHeaders,journal,words.reservesIncluded),
    routingOutputTable("procurement",w.procurement,words.procurementHeaders,procurement,words.quantityMethod+" · "+schedule.report.methodVersion),
  ];
}

export function routingPublicOutputTables(tables) {
  if (!Array.isArray(tables)) return [];
  const words=strings.routingOutput;
  const permitted={
    journal:{title:strings.routingCalculation.journal,headers:words.journalHeaders.slice(0,10),note:words.reservesIncluded},
    values:{title:words.values,headers:words.valueHeaders.slice(0,5),note:""},
    powerGroups:{title:strings.electricalProject.groups,headers:strings.electricalProject.groupsHeaders,note:strings.electricalProject.groupHint},
    consumers:{title:strings.electricalProject.consumers,headers:strings.electricalProject.consumerHeaders,note:""},
    junctions:{title:strings.electricalProject.nodes,headers:strings.electricalProject.nodeHeaders,note:""},
    ioBindings:{title:strings.electricalProject.io,headers:strings.electricalProject.ioHeaders,note:""},
  };
  return tables.filter(table=>table && Object.hasOwn(permitted,table.kind) && Array.isArray(table.rows)).map(table=>{
    const {title,headers,note}=permitted[table.kind];
    const rows=table.rows.filter(Array.isArray).map(row=>headers.map((_,i)=>
      typeof row[i]==="string" || Number.isFinite(row[i]) ? row[i] : null));
    return routingOutputTable(table.kind,title,headers,rows,note);
  });
}

export function routingFreezeOutput(item) {
  if (item && typeof item==="object" && !Object.isFrozen(item)) {
    Object.values(item).forEach(routingFreezeOutput);
    Object.freeze(item);
  }
  return item;
}

/** Create once when a set of floors is selected. File retries retain this object. */
export function buildRoutingOutputSnapshot(source, options = {}) {
  // Один граф ссылок для проекта и отчётов. Повторно копировать общие
  // строки и сохранённые в проекте расчёты при этом не приходится.
  const { project, reports } = structuredClone({ project: source, reports: routingOutputReports(source, options.reports) });
  // Объект ниже не меняется до конца снимка: печать проекта считается один
  // раз, а не в каждой ведомости.
  return routingContactGraphWithin(project, () => routingInputStampScope(project, () => buildRoutingOutputSnapshotOf(project, reports, options)));
}
function buildRoutingOutputSnapshotOf(project, reports, options) {
  const view=buildRoutingView(project,null,{reports,exactReports:true,readonly:options.readonly});
  const schemes=options.schemes || project.schemes;
  const schemeIds=options.schemeIds;
  const selected=new Set(schemeIds || []);
  const cableIds=view.cables.filter(cable=>!schemeIds||cable.schemeIds.some(id=>selected.has(id))).map(cable=>cable.id);
  const relevant=reports.filter(report=>!schemeIds || report.inputSnapshot?.cables?.some(cable=>cableIds.includes(cable.id))
    || report.kind==="ledSupply" && report.inputSnapshot?.sections?.some(section=>selected.has(project.marks.find(mark=>mark.id===section.markId)?.schemeId)));
  const tableView=schemeIds && !reports.some(report=>report.kind==="publicSummary")?{...view,checks:{...view.checks,electrical:routingElectricalOverview({...project,routingCables:(project.routingCables||[]).filter(cable=>cableIds.includes(cable.id)),routingLedSections:(project.routingLedSections||[]).filter(section=>selected.has(project.marks.find(mark=>mark.id===section.markId)?.schemeId))},reports)}}:view;
  const issued=reports.find(report=>report.kind==="publicSummary" && report.results?.outputTables);
  // No local recalculation from the intentionally incomplete public projection.
  const isPublic=reports.some(report=>report.kind==="publicSummary") && !reports.some(report=>report.inputSnapshot);
  const input=isPublic?null:buildCalculationInput(project,{cableIds}).input;
  const quantities=input?calculateCableQuantities(cableIds.length?input:{...input,cables:[],geometryProblems:[]}):null;
  const schedule=quantities?buildCableSchedule(project,quantities):null;
  const tables=isPublic?routingPublicOutputTables(issued?.results.outputTables):[
    ...routingQuantityTables(schedule,tableView.checks.electrical.outputState),...electricalProjectTables(project,{schemeIds}),...routingCalculationTables(project,relevant,tableView,schemeIds&&schemeIds.length<schemes.length?schemes.filter(scheme=>selected.has(scheme.id)).map(scheme=>scheme.name).join(", "):strings.routing.allFloors),
  ];
  const createdAt=issued?.results.outputCreatedAt || options.createdAt || new Date().toISOString();
  const revision=project.updatedAt || project.createdAt;
  const madeAt=new Date(createdAt).toLocaleDateString("ru-RU");
  const sheets=options.print===false?[]:buildRoutingSheets(tableView,null,{schemes,schemeIds,madeAt,revision,outputTables:tables,...(options.systems?.length?{systems:options.systems}:{})});
  return routingFreezeOutput({project,createdAt,revision,reports,view:tableView,schedule,tables,sheets});
}



// Все новые ведомости строятся из тех же назначений, что редактор.
export function electricalProjectTables(project,options={}) {
  const w=strings.electricalProject,selected=options.schemeIds?new Set(options.schemeIds):null;
  const marks=new Map((project.marks||[]).map(m=>[m.id,m]));
  const label=id=>marks.has(id)?labelOf(project,id):w.unknown;
  const nodeLabel=node=>node?.label||strings.routing.nodeKinds[node?.kind]||w.unknown;
  const groups=electricalGroupRows(project).filter(row=>!selected||selected.has(marks.get(row.sourceMarkId)?.schemeId)||row.consumerMarkIds.some(id=>selected.has(marks.get(id)?.schemeId)));
  const consumers=new Set(groups.flatMap(row=>row.consumerMarkIds));
  for(const mark of marks.values())if(mark.electrical&&(!selected||selected.has(mark.schemeId)))consumers.add(mark.id);
  const consumerRows=[...consumers].filter(id=>electricalMarkIsPhysical(project,id)&&(!selected||selected.has(marks.get(id).schemeId))).map(id=>{
    const mark=marks.get(id),data=electricalPointRow(project,id);
    return [label(id),project.rooms?.find(r=>r.id===mark.roomId)?.name||null,data.loadVoltageV??null,data.inputPowerW??null,data.connection||w.networks[data.loadNetwork]||null,data.ip||null,(Array.isArray(data.protocols)?data.protocols:[]).map(key=>w.protocolNames[key]||key).join(", "),w.statuses[data.loadStatus]||w.unknown];
  });
  const nodes=(project.routingNodes||[]).filter(node=>["junction","powerSupply","controller"].includes(node.kind)&&(!selected||selected.has(node.schemeId)));
  const nodeRows=nodes.map(node=>{
    const access=electricalAccessOf(node),cables=project.routingCables||[];
    return [nodeLabel(node),project.schemes?.find(s=>s.id===node.schemeId)?.name||null,node.position?strings.routing.zRefs[node.position.zRef]+" · "+routingOutputValue(node.position.offsetMm):null,w.accessStates[access.status]||w.unknown,access.location||null,cables.filter(c=>c.to.nodeId===node.id).map(c=>c.label).join(", "),cables.filter(c=>c.from.nodeId===node.id).map(c=>c.label).join(", ")];
  });
  const ioRows=(project.routingNodes||[]).filter(n=>!selected||selected.has(n.schemeId)).flatMap(node=>(node.ports||[]).filter(port=>port.ioBinding&&electricalMarkIsPhysical(project,port.ioBinding.moduleMarkId)&&(!node.host?.markId||electricalMarkIsPhysical(project,node.host.markId))).map(port=>{
    const binding=port.ioBinding;return [nodeLabel(node)+" / "+port.label,label(binding.moduleMarkId),w.directions[binding.direction],binding.channel,binding.terminal||null,w.statuses[binding.status]||w.unknown];
  }));
  const equipmentVisible=selected&&!(project.schemes||[]).every(scheme=>selected.has(scheme.id))?new Set(equipmentSchedule(project,{schemeIds:[...selected]}).units.map(unit=>unit.id)):null;
  const issueRows=electricalProjectIssues(project).filter(issue=>!selected||issue.refs.some(ref=>ref.collection==="marks"?selected.has(marks.get(ref.id)?.schemeId):ref.collection==="routingNodes"?selected.has(project.routingNodes?.find(n=>n.id===ref.id)?.schemeId):ref.collection==="routingLines"?groups.some(g=>g.lineId===ref.id):!equipmentVisible||equipmentRefUnitIds(project,ref).some(id=>equipmentVisible.has(id)))).map(issue=>{
    const objects=issue.refs.filter(ref=>ref.collection!=="routingPorts").map(ref=>ref.collection==="marks"?label(ref.id):ref.collection==="routingNodes"?nodeLabel(project.routingNodes?.find(n=>n.id===ref.id)):ref.collection!=="routingLines"?equipmentRefLabel(project,ref):project.routingLines?.find(l=>l.id===ref.id)?.settings?.powerGroup?.designation||project.routingLines?.find(l=>l.id===ref.id)?.label||w.unknown);
    return [[...new Set(objects)].join(" · "),w.severity[issue.severity]||issue.severity,text(issue.messageKey,issue.args)];
  });
  const rows=[
    routingOutputTable("powerGroups",w.groups,w.groupsHeaders,groups.map(row=>[row.designation,label(row.sourceMarkId),row.consumers.map(consumer=>label(consumer.markId)+(consumer.supply?" "+text("electricalProject.through",{label:label(consumer.supply.fromMarkId)}):"")).join(", "),row.knownPowerW,row.unknownCount,row.protection?.label||null,row.complete?w.statuses.verified:w.statuses.draft]),w.groupHint),
    routingOutputTable("consumers",w.consumers,w.consumerHeaders,consumerRows),
    routingOutputTable("junctions",w.nodes,w.nodeHeaders,nodeRows),
    routingOutputTable("ioBindings",w.io,w.ioHeaders,ioRows),
    routingOutputTable("electricalChecks",w.checks,w.checkHeaders,issueRows,w.checkHint),
  ];
  return [...rows,...equipmentEngineeringTables(project,options)].filter(table=>table.rows.length);
}
