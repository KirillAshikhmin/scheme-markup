import { routingPathSource } from "./layout.js";
import { strings, text } from "../strings.js";
import { drawFont } from "../render.js";
import { blockLabelOf, labelOf, effectiveMarkPlace, segmentDistance2D } from "../model.js";
import { routingSystemList, routingSystemPaint } from "./systemStyle.js";

const ROUTING_PASSAGE_KINDS = new Set(["passage"]);

function routingSegmentSystems(cables) {
  return routingSystemList(cables.flatMap(cable => cable?.systems?.length ? cable.systems : cable?.system ? [cable.system] : []));
}

// Конец разложенного ряда может отстоять от условного знака на всю ширину
// пучка. Привязка живёт только на плане, отдельно от точек и длины трассы.
function routingEndGuide(cable, path, last, terminals, spans, local) {
  const end = last ? cable.to : cable.from;
  const node = terminals.get(end?.nodeId);
  if (!node || !end.portId || !node.ports?.some(port => port.id === end.portId)) return null;
  const index = last ? -1 : 0;
  const step = cable.walk?.at(index);
  const span = spans.get(step?.segmentId);
  const piece = path.pieces.at(index);
  if (!span || piece?.segmentIds?.at(index) !== span.id || piece.points.length < 2) return null;
  const id = last !== Boolean(step.reverse) ? span.toNodeId : span.fromNodeId;
  if (node.id !== id) return null;
  const center = { x: node.position.xMm, y: node.position.yMm };
  const point = local(piece.points.at(index));
  const dx = point.x - center.x, dy = point.y - center.y;
  const distance = Math.hypot(dx, dy);
  if (!(distance > .01)) return null;
  // Веер со стороны, противоположной уходящему кабелю. Прямые выноски
  // от всех концов одного ряда слились бы в общую линию.
  const next = local(piece.points.at(last ? -2 : 1));
  const side = Math.sign(dx * (next.y - point.y) - dy * (next.x - point.x));
  const points = [point];
  for (let i = 1; i < 8; i++) {
    const t = i / 8;
    const bend = side * t * (1 - t);
    points.push({ x: point.x - dx * t + dy * bend, y: point.y - dy * t - dx * bend });
  }
  points.push(center);
  return { nodeId: id, segmentId: span.id, points, distance, kind: node.kind };
}

export function routingPlanItems(geometry, cables, schemeId, selectedCableId = null, issues = null, layoutBySegment = null, cablePaths = null, { nodes: planNodes = [] } = {}) {
  const floor = geometry.floors.find(item => item.schemeId === schemeId);
  const origin = floor?.originMm || { x: 0, y: 0 };
  const nodes = new Map(geometry.nodes.map(node => [node.id, node]));
  const onFloor = node => node?.schemeId === schemeId;
  const local = point => ({ x: point.x - origin.x, y: point.y - origin.y, z: point.z });
  // Выделение — кабель, метка или целая линия: на входе набор кабелей.
  const selectedIds = selectedCableId == null ? new Set()
    : selectedCableId instanceof Set ? selectedCableId
    : Array.isArray(selectedCableId) ? new Set(selectedCableId)
    : new Set([selectedCableId]);
  const activeIds = new Set(cables.filter(cable => selectedIds.has(cable.id)).flatMap(cable => cable.walk.map(step => step.segmentId)));
  // Один проход по кабелям и замечаниям вместо перебора всех пар на каждый
  // участок: на контрольном объекте это 762 участка и тысячи замечаний.
  const ownersBySegment = new Map();
  for (const cable of cables) for (const step of cable.walk || []) {
    if (!ownersBySegment.has(step.segmentId)) ownersBySegment.set(step.segmentId, []);
    ownersBySegment.get(step.segmentId).push(cable);
  }
  const issuesBySegment = new Map();
  for (const issue of issues || geometry.problems || []) for (const ref of issue.refs || []) if (ref.collection === "routingSegments") {
    if (!issuesBySegment.has(ref.id)) issuesBySegment.set(ref.id, []);
    issuesBySegment.get(ref.id).push(issue);
  }
  const segments = geometry.segments.flatMap(segment => {
    const owners = ownersBySegment.get(segment.id) || [];
    const a = nodes.get(segment.fromNodeId); const b = nodes.get(segment.toNodeId);
    if (!owners.length || !onFloor(a) && !onFloor(b)) return [];
    const worldPoints = segment.points.length ? segment.points : [a, b].filter(Boolean).map(node => ({ x: node.position.xMm, y: node.position.yMm, z: node.xyzMm?.z ?? null }));
    const points = worldPoints.map(local);
    const issues = issuesBySegment.get(segment.id) || [];
    return [{ ...segment, points, systems: routingSegmentSystems(owners), cableIds: owners.map(c => c.id), cableLabels: owners.map(c => c.label), selected: activeIds.has(segment.id), selectedCableIds: [...selectedIds], reserve: owners.every(c => c.status === "reserve"), issues, layout: layoutBySegment?.get(segment.id) || null }];
  });
  const activeNodes = new Set(segments.filter(s => s.selected).flatMap(s => [s.fromNodeId, s.toNodeId]));
  const handles = geometry.nodes.filter(node => activeNodes.has(node.id) && onFloor(node)).map(node => ({ kind: "node", id: node.id, point: { x: node.position.xMm, y: node.position.yMm }, xyzMm: node.xyzMm }));
  for (const segment of segments.filter(s => s.selected && s.points.length > 1 && !s.locked)) {
    const a = nodes.get(segment.fromNodeId); const b = nodes.get(segment.toNodeId);
    if (Math.hypot(b.position.xMm - a.position.xMm, b.position.yMm - a.position.yMm) < 1) continue;
    handles.push({ kind: "insert", id: segment.id, point: { x: (segment.points[0].x + segment.points.at(-1).x) / 2, y: (segment.points[0].y + segment.points.at(-1).y) / 2 } });
  }
  // Участок трассы больше не носит экранного обозначения «У…»: номер
  // остаётся в диагностической ведомости, но не становится условным
  // обозначением монтажного чертежа.
  // Монтажная раскладка: каждый кабель — своя непрерывная ось с дугами на
  // углах. Куски привязаны к этажам, как у участков.
  const laid = [];
  const boxes = [];
  if (cablePaths?.size) {
    const spans = new Map(segments.map(segment => [segment.id, segment]));
    const terminals = new Map();
    for (const node of planNodes) {
      if (!onFloor(node) || !node.position || node.data?.connectionDraft) continue;
      if (node.kind === "junction") {
        const size = node.data?.terminalAssembly?.ceilingMount?.boxOuterMm;
        if (Array.isArray(size) && Number.isFinite(size[0]) && Number.isFinite(size[1]) && size[0] > 0 && size[1] > 0) {
          boxes.push({ id: node.id, x: node.position.xMm, y: node.position.yMm, width: size[0], height: size[1] });
        }
      } else if (!["powerSupply", "controller", "ledFeed"].includes(node.kind) && !(node.kind === "port" && node.host?.markId)) continue;
      terminals.set(node.id, node);
    }
    for (const cable of cables) {
      const path = cablePaths.get(cable.id);
      if (!path?.laid && !path?.axis) continue;
      const pieces = path.pieces.filter(piece => piece.schemeId === schemeId || piece.toSchemeId === schemeId)
        .map(piece => ({ ...piece, origin, points: piece.points.map(local) }));
      if (!pieces.length) continue;
      const guides = [false, true].map(last => routingEndGuide(cable, path, last, terminals, spans, local)).filter(Boolean);
      laid.push({ cableId: cable.id, systems: cable.systems || [], reserve: cable.status === "reserve", pieces, guides });
    }
  }
  return { segments, handles, boxes, cablePaths: laid, selectedCableIds: [...selectedIds], obstacles: geometry.obstacles.filter(item => item.schemeId === schemeId && item.kind !== "wall") };
}

// Дальние привязки отдельных выводов щита показываем при выборе кабеля,
// иначе они перекроют весь пучок. В общем виде хватает значка узла.
function routingGuideVisible(guide, zoom, selected) {
  return guide.distance * zoom > 9 && (guide.kind === "junction" || selected || guide.distance <= 120);
}

export function hitRoutingPlan(items, point, view, { handles = true } = {}) {
  const screen = p => ({ x: view.offsetX + p.x * view.zoom, y: view.offsetY + p.y * view.zoom });
  if (handles) for (const handle of items.handles) {
    const at = screen(handle.point);
    if (Math.hypot(point.x - at.x, point.y - at.y) <= 11) return { ...handle };
  }
  for (const obstacle of items.obstacles || []) {
    const at = obstacle.geometry?.position || obstacle.geometry?.entry;
    if (!at) continue;
    const p = screen({ x: at.xMm, y: at.yMm });
    if (Math.hypot(point.x - p.x, point.y - p.y) <= 12) return { kind: "constraint", id: obstacle.id, obstacleKind: obstacle.kind };
  }
  let best = null;
  // В режиме раскладки линии кабелей разведены: клик достаётся ближайшей
  // линии, а не первому кабелю общего осевого сегмента — иначе на общей
  // магистрали выбирается не та система и направление.
  for (const cable of items.cablePaths || []) {
    for (const piece of cable.pieces) {
      for (let i = 1; i < piece.points.length; i++) {
        const a = screen(piece.points[i - 1]); const b = screen(piece.points[i]);
        const distance = segmentDistance2D(point, a, b);
        if (distance <= 9 && (!best || distance < best.distance)) {
          const dx = b.x - a.x, dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          const from = piece.points[i - 1], to = piece.points[i];
          const id = routingPathSource(piece, {
            x: from.x + t * (to.x - from.x) + piece.origin.x,
            y: from.y + t * (to.y - from.y) + piece.origin.y,
            z: from.z + t * (to.z - from.z),
          });
          best = { kind: "segment", id, cableIds: [cable.cableId], selected: items.selectedCableIds.includes(cable.cableId), systems: cable.systems || [], distance, laid: true };
        }
      }
    }
  }
  if (best && best.distance <= 3) return best;
  for (const cable of items.cablePaths || []) for (const guide of cable.guides || []) {
    const selected = items.selectedCableIds.includes(cable.cableId);
    if (!routingGuideVisible(guide, view.zoom, selected)) continue;
    for (let i = 1; i < guide.points.length; i++) {
      const distance = segmentDistance2D(point, screen(guide.points[i - 1]), screen(guide.points[i]));
      if (distance <= 4 && (!best || distance < best.distance)) best = { kind: "segment", id: guide.segmentId, cableIds: [cable.cableId], selected, systems: cable.systems, distance, laid: true, guide: true };
    }
  }
  if (best) return best;
  for (const segment of items.segments) for (let i = 1; i < segment.points.length; i++) {
    const a = screen(segment.points[i - 1]); const b = screen(segment.points[i]);
    const distance = segmentDistance2D(point, a, b);
    if (distance <= 9 && (!best || distance < best.distance)) best = { kind: "segment", id: segment.id, cableIds: segment.cableIds, selected: segment.selected, systems: segment.systems || [], distance };
  }
  return best;
}

/** Компактная легенда: системы, встреченные на плане, и знаки ограничений. */
export function routingPlanLegend(items) {
  const systems = routingSystemList(items.segments.flatMap(segment => segment.systems || []));
  const rows = systems.map(system => ({ key: "system:" + system, kind: "system", system,
    mark: strings.routing.systems[system] || system, description: text("routing.legendSystem", { system: strings.routing.systems[system] || system }) }));
  const kinds = new Set(items.obstacles.map(item => item.kind));
  if (items.cablePaths?.some(cable => cable.guides?.length)) rows.push({ key: "sign:guide", kind: "guide", mark: strings.routing.guideMark, description: strings.routing.legendGuide });
  if (kinds.has("passage")) rows.push({ key: "sign:passage", kind: "passage", mark: strings.routing.constraintKinds.passage, description: text("routing.legendPassage", {}) });
  if (kinds.has("forbiddenZone")) rows.push({ key: "sign:forbiddenZone", kind: "forbiddenZone", mark: strings.routing.constraintKinds.forbiddenZone, description: text("routing.legendForbidden", {}) });
  if (kinds.has("equipmentZone")) rows.push({ key: "sign:equipmentZone", kind: "equipmentZone", mark: strings.routing.constraintKinds.equipmentZone, description: text("routing.legendEquipment", {}) });
  if (kinds.has("requiredPoint")) rows.push({ key: "sign:requiredPoint", kind: "requiredPoint", mark: strings.routing.constraintKinds.requiredPoint, description: text("routing.legendRequired", {}) });
  return rows;
}

/** Осмысленные подписи плана: обозначения электроточек (блок — одной подписью)
 * и узлы трасс. Участки сюда не попадают: их место — в ведомости.
 * Мировые координаты локальные для схемы (от начала чертежа). */
export function routingPlanLabels(project, schemeId, nodes = []) {
  const entries = [];
  const blocks = new Map();
  for (const mark of project.marks || []) {
    if (mark.schemeId !== schemeId) continue;
    const mm = effectiveMarkPlace(project, mark).atMm;
    if (!mm) continue;
    if (mark.groupId && project.groups?.some(group => group.id === mark.groupId)) {
      let entry = blocks.get(mark.groupId);
      if (!entry) { entry = { key: "block:" + mark.groupId, kind: "block", point: { x: 0, y: 0 }, points: [], markIds: [], count: 0 }; blocks.set(mark.groupId, entry); }
      entry.point.x += mm.x; entry.point.y += mm.y; entry.count += 1; entry.points.push(mm); entry.markIds.push(mark.id);
      continue;
    }
    entries.push({ key: "mark:" + mark.id, kind: "mark", text: labelOf(project, mark.id), point: { x: mm.x, y: mm.y }, points: [mm], markIds: [mark.id] });
  }
  for (const [groupId, entry] of blocks) entries.push({ key: entry.key, kind: "block", text: blockLabelOf(project, groupId), point: { x: entry.point.x / entry.count, y: entry.point.y / entry.count }, points: entry.points, markIds: entry.markIds });
  for (const node of nodes) {
    if (node.schemeId !== schemeId || !node.position) continue;
    if (!["junction", "powerSupply", "controller", "ledFeed"].includes(node.kind)) continue;
    entries.push({ key: "node:" + node.id, kind: "node", nodeKind: node.kind, text: node.label || strings.routing.nodeKinds[node.kind] || strings.routing.node, point: { x: node.position.xMm, y: node.position.yMm }, points: [{ x: node.position.xMm, y: node.position.yMm }] });
  }
  return entries;
}

/** Collision-free labels in screen/page coordinates. Crowded entries stay in
 * the legend (box=null). Выноска не тянется через весь лист: не нашлось
 * места ближе `reach` — подпись остаётся в перечне, а не в паутине. */
export function layoutRoutingLabels(entries, { bounds, occupied = [], measure, lineHeight = 20, reach = 90 }) {
  const boxes = occupied.slice(), result = [];
  const overlaps = (a, b) => a.x < b.x + b.width + 3 && b.x < a.x + a.width + 3 && a.y < b.y + b.height + 3 && b.y < a.y + a.height + 3;
  const inside = b => b.x >= bounds.x && b.y >= bounds.y && b.x + b.width <= bounds.x + bounds.width && b.y + b.height <= bounds.y + bounds.height;
  for (const entry of entries) {
    // Точка за рамкой плана — подписи нет: тянуть её к краю и складывать
    // там столбик нельзя, край перестаёт быть краем.
    const outside = entry.point.x < bounds.x || entry.point.x > bounds.x + bounds.width
      || entry.point.y < bounds.y || entry.point.y > bounds.y + bounds.height;
    if (outside) { result.push({ ...entry, box: null }); continue; }
    const width = Math.ceil(measure(entry.text ?? entry.mark) * 1.12) + 14, height = lineHeight;
    let box = null;
    const offsets = [[1, -1], [1, 1], [-1, -1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]];
    const limit = Math.min(reach, Math.max(bounds.width, bounds.height));
    for (let radius = 14; radius <= limit && !box; radius += lineHeight + 4) {
      for (const [dx, dy] of offsets) {
        const candidate = { x: Math.max(bounds.x, Math.min(bounds.x + bounds.width - width, entry.point.x + dx * radius - (dx < 0 ? width : dx === 0 ? width / 2 : 0))),
          y: Math.max(bounds.y, Math.min(bounds.y + bounds.height - height, entry.point.y + dy * radius - (dy <= 0 ? height : 0))), width, height };
        if (inside(candidate) && !boxes.some(other => overlaps(candidate, other))) { box = candidate; break; }
      }
    }
    if (box) boxes.push(box);
    result.push({ ...entry, box });
  }
  return result;
}

export function drawRoutingLabels(ctx, labels, { color = "#173952", border = "#64748b" } = {}) {
  ctx.save(); ctx.setLineDash([]); ctx.lineWidth = 1;
  for (const entry of labels) {
    if (!entry.box) continue;
    const text = entry.text ?? entry.mark;
    // Ширина пересчитывается тем же шрифтом, которым рисуем: раскладка могла
    // померить до прихода файла шрифта, и плашка не имеет права резать текст.
    const width = Math.max(entry.box.width, Math.ceil(ctx.measureText(text).width) + 12);
    const canvasWidth = ctx.canvas?.clientWidth || ctx.canvas?.width || Infinity;
    const x = Math.min(entry.box.x, Math.max(0, canvasWidth - width - 2));
    const b = { ...entry.box, x, width };
    entry.drawnBox = b;
    ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(entry.point.x, entry.point.y);
    ctx.lineTo(Math.max(b.x, Math.min(b.x + b.width, entry.point.x)), Math.max(b.y, Math.min(b.y + b.height, entry.point.y))); ctx.stroke();
    ctx.fillStyle = "#ffffffef"; ctx.fillRect(b.x, b.y, b.width, b.height); ctx.strokeRect(b.x, b.y, b.width, b.height);
    ctx.fillStyle = color; ctx.fillText(text, b.x + 5, b.y + b.height - 5);
  }
  ctx.restore();
}

/** Знак прохода в месте пересечения: ромб с крестом. Подпись — по выбору и в
 * ведомости, а не выноской через весь план. */
export function drawRoutingPassageSign(ctx, point, { confirmed = false, selected = false, scale = 1 } = {}) {
  const radius = 7 * scale;
  ctx.save();
  ctx.lineWidth = selected ? 2.5 : 1.6;
  ctx.strokeStyle = selected ? "#0f172a" : confirmed ? "#0f766e" : "#b45309";
  ctx.fillStyle = selected ? "#fde68a" : "#ffffff";
  ctx.beginPath();
  ctx.moveTo(point.x, point.y - radius); ctx.lineTo(point.x + radius, point.y);
  ctx.lineTo(point.x, point.y + radius); ctx.lineTo(point.x - radius, point.y);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(point.x - radius * .45, point.y); ctx.lineTo(point.x + radius * .45, point.y);
  ctx.moveTo(point.x, point.y - radius * .45); ctx.lineTo(point.x, point.y + radius * .45);
  ctx.stroke();
  ctx.restore();
}

function routingStrokePath(ctx, points, { color, width, dash = [], alpha = 1 }) {
  if (!points || points.length < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
  ctx.restore();
}

/** Параллельные полосы по нормали отрезка: общий путь разных систем читается
 * как пучок, не превращаясь в две физические трассы. */
function routingStrokeRuns(ctx, points, color, width, { dash = [], alpha = 1, offset = 0 } = {}) {
  if (!points || points.length < 2) return;
  ctx.save();
  ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
  ctx.beginPath();
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const nx = -(b.y - a.y) / length * offset, ny = (b.x - a.x) / length * offset;
    ctx.moveTo(a.x + nx, a.y + ny); ctx.lineTo(b.x + nx, b.y + ny);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawRoutingPlan(ctx, items, view, { editSelection = null, editing = true, bounds = null, occupied = [] } = {}) {
  const screen = p => ({ x: view.offsetX + p.x * view.zoom, y: view.offsetY + p.y * view.zoom });
  let selectedPassage = null;
  ctx.save(); ctx.font = drawFont(12);
  for (const box of items.boxes || []) {
    const width = box.width * view.zoom, height = box.height * view.zoom;
    if (Math.min(width, height) < 20) continue;
    const center = screen(box);
    const x = center.x - width / 2, y = center.y - height / 2;
    ctx.fillStyle = "#9d247a0d"; ctx.strokeStyle = "#9d247a99"; ctx.lineWidth = 1.2;
    ctx.fillRect(x, y, width, height); ctx.strokeRect(x, y, width, height);
  }
  for (const obstacle of items.obstacles) {
    const g = obstacle.geometry;
    const p = g.position || g.entry;
    if (ROUTING_PASSAGE_KINDS.has(obstacle.kind)) {
      if (!p) continue;
      const at = screen({ x: p.xMm, y: p.yMm });
      const confirmed = obstacle.passageConfirmed ?? obstacle.confirmation?.confirmed === true;
      const selected = editSelection?.kind === "constraint" && editSelection.id === obstacle.id;
      drawRoutingPassageSign(ctx, at, { confirmed, selected });
      if (selected) selectedPassage = { at, text: obstacle.label || strings.routing.constraintKinds.passage };
      if (g.exit) {
        ctx.save(); ctx.strokeStyle = confirmed ? "#0f766e" : "#b45309"; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
        const exit = screen({ x: g.exit.xMm, y: g.exit.yMm });
        ctx.beginPath(); ctx.moveTo(at.x, at.y); ctx.lineTo(exit.x, exit.y); ctx.stroke(); ctx.restore();
      }
      continue;
    }
    ctx.strokeStyle = obstacle.kind === "forbiddenZone" ? "#b42330" : "#0e7490"; ctx.fillStyle = obstacle.kind === "forbiddenZone" ? "#dc262620" : "#0e749020"; ctx.lineWidth = 2;
    if (g.pointsMm?.length) {
      ctx.beginPath(); g.pointsMm.forEach((point, i) => { const at = screen(point); if (i) ctx.lineTo(at.x, at.y); else ctx.moveTo(at.x, at.y); }); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (p) {
      const at = screen({ x: p.xMm, y: p.yMm });
      ctx.beginPath(); ctx.arc(at.x, at.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      if (g.exit) { ctx.beginPath(); ctx.moveTo(at.x, at.y); const exit = screen({ x: g.exit.xMm, y: g.exit.yMm }); ctx.lineTo(exit.x, exit.y); ctx.stroke(); }
    }
  }
  // Готовые линии заменяют общую ось. При неполном покрытии, выборе или
  // превышении ширины оставляем пунктир как ориентир для правки.
  if (items.cablePaths?.length) {
    const laid = new Map();
    for (const cable of items.cablePaths) for (const piece of cable.pieces) {
      if (piece.points.length < 2) continue;
      for (const id of piece.segmentIds || []) {
        if (!laid.has(id)) laid.set(id, new Set());
        laid.get(id).add(cable.cableId);
      }
    }
    for (const segment of items.segments) {
      if (segment.points.length < 2) continue;
      const covered = laid.get(segment.id);
      const focused = editSelection?.kind === "segment" && editSelection.id === segment.id;
      const exceeded = segment.layout?.problems?.some(problem => problem.code === "layoutWidthExceeded" || problem.code === "fasteningWidthExceeded");
      if (!segment.selected && !focused && !exceeded && covered && segment.cableIds.every(id => covered.has(id))) continue;
      routingStrokePath(ctx, segment.points.map(screen), { color: exceeded ? "#b42330" : "#94a3b8", width: 1, dash: [3, 3], alpha: .45 });
    }
    const pickedIds = new Set(items.selectedCableIds || []);
    const ordered = [...items.cablePaths].sort((a,b) => Number(pickedIds.has(a.cableId)) - Number(pickedIds.has(b.cableId)));
    for (const cable of ordered) {
      const picked = pickedIds.has(cable.cableId);
      const color = routingSystemPaint(cable.systems?.[0] || "power").ink;
      const alpha = !picked && pickedIds.size ? .5 : .95;
      for (const piece of cable.pieces) {
        const points = piece.points.map(screen);
        if (picked) routingStrokePath(ctx, points, { color: "#f59e0b", width: 9, alpha: .4 });
        routingStrokePath(ctx, points, { color, width: picked ? 3.4 : 1.8, alpha });
      }
      for (const guide of cable.guides || []) {
        if (!routingGuideVisible(guide, view.zoom, picked)) continue;
        const points = guide.points.map(screen);
        routingStrokePath(ctx, points, { color, width: picked ? 2.4 : 1.5, dash: [3, 2.5], alpha });
        ctx.save(); ctx.globalAlpha = alpha;
        ctx.fillStyle = color; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(points[0].x, points[0].y, picked ? 4 : 2.8, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
        if (guide.kind === "port") {
          ctx.fillStyle = "#fff"; ctx.strokeStyle = color; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.arc(points.at(-1).x, points.at(-1).y, 2.5, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
    }
  }
  for (const segment of items.segments) {
    if (items.cablePaths?.length) continue;
    const focused = editSelection?.kind === "segment" && editSelection.id === segment.id;
    if (segment.points.length < 2) continue;
    const points = segment.points.map(screen);
    // Монтажная раскладка: каждый физический кабель — своей линией на своём
    // месте. Базовая ось остаётся тонким пунктиром для привязки.
    if ((segment.layout?.configured || segment.layout?.auto) && segment.layout.offsets?.size) {
      const layout = segment.layout;
      const exceeded = layout.problems?.some(problem => problem.code === "layoutWidthExceeded");
      routingStrokePath(ctx, points, { color: exceeded ? "#b42330" : "#94a3b8", width: 1, dash: [3, 3], alpha: .55 });
      const side = layout.side === "right" ? -1 : 1;
      const color = routingSystemPaint(segment.systems?.[0] || "power").ink;
      for (const cableId of segment.cableIds) {
        const place = layout.offsets.get(cableId);
        if (!place) continue;
        const shifted = points.map((point, index) => {
          const before = points[Math.max(0, index - 1)], after = points[Math.min(points.length - 1, index + 1)];
          const dx = after.x - before.x, dy = after.y - before.y, length = Math.hypot(dx, dy) || 1;
          const shift = side * place.offsetMm * view.zoom;
          return { x: point.x - dy / length * shift, y: point.y + dx / length * shift };
        });
        const picked = segment.selectedCableIds?.includes(cableId);
        if (picked) routingStrokePath(ctx, shifted, { color: "#f59e0b", width: 9, alpha: .4 });
        routingStrokePath(ctx, shifted, { color, width: picked ? 3.4 : 1.8, alpha: !picked && segment.selectedCableIds?.length ? .5 : .95 });
      }
      continue;
    }
    const systems = segment.systems || [];
    const reserve = segment.reserve === true;
    const failed = segment.issues.some(issue => issue.severity === "error");
    const width = focused ? 5 : segment.selected ? 4 : 2.4;
    if (failed) routingStrokePath(ctx, points, { color: "#b42330", width: width + 6, alpha: .38 });
    if (focused || segment.selected) routingStrokePath(ctx, points, { color: "#f59e0b", width: width + 7, alpha: .35 });
    const dash = reserve ? [7, 5] : [];
    const alpha = reserve ? .55 : 1;
    if (systems.length <= 1) {
      routingStrokePath(ctx, points, { color: routingSystemPaint(systems[0]).ink, width, dash, alpha });
    } else {
      const spread = Math.min(2.2, 1.1 * (systems.length - 1));
      systems.forEach((system, index) => {
        const offset = systems.length === 1 ? 0 : -spread + (2 * spread) * (index / (systems.length - 1));
        routingStrokeRuns(ctx, points, routingSystemPaint(system).ink, Math.max(2, width * .8), { dash, alpha, offset });
      });
    }
    if (segment.selected) for (const point of points.slice(1, -1)) { ctx.fillStyle = "#b66b00"; ctx.fillRect(point.x - 3, point.y - 3, 6, 6); }
  }
  for (const handle of items.handles) {
    if (handle.kind === "insert" && !editing) continue;
    const p = screen(handle.point); const active = editSelection?.kind === handle.kind && editSelection.id === handle.id;
    ctx.fillStyle = active ? "#ea580c" : "#fff"; ctx.strokeStyle = "#b66b00"; ctx.lineWidth = 2;
    if (handle.kind === "node") { ctx.fillRect(p.x - 6, p.y - 6, 12, 12); ctx.strokeRect(p.x - 6, p.y - 6, 12, 12); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(p.x - 4, p.y); ctx.lineTo(p.x + 4, p.y); ctx.moveTo(p.x, p.y - 4); ctx.lineTo(p.x, p.y + 4); ctx.stroke(); }
  }
  // Имя выбранного прохода — короткая подпись у знака, а не выноска через план.
  if (selectedPassage) {
    const width = ctx.measureText(selectedPassage.text).width + 10;
    const box = { x: selectedPassage.at.x + 11, y: selectedPassage.at.y - 22, width, height: 17 };
    ctx.fillStyle = "#ffffffef"; ctx.fillRect(box.x, box.y, box.width, box.height);
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 1; ctx.strokeRect(box.x, box.y, box.width, box.height);
    ctx.fillStyle = "#173952"; ctx.fillText(selectedPassage.text, box.x + 5, box.y + box.height - 4);
  }
  ctx.restore();
}
