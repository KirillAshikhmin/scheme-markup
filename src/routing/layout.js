import { routingSeparationBetween } from './networkData.js';
import { routingSharedBendGroups } from './bundleBendGroups.js';
import { routingOffsetBendGeometry } from './offsetGeometry.js';

// Физическая раскладка кабелей на участке: каждый кабель получает своё место
// в полосе, а не одну общую линию на всех. Наружный диаметр берётся из
// паспорта кабеля; проектное значение хранится отдельно и не выдаётся за
// паспорт. Сечение жилы диаметром не считается.
export const ROUTING_LAYOUT_SIDES = Object.freeze(["left", "right"]);
export const ROUTING_BEND_BASES = Object.freeze(["axis", "inner", "outer"]);

const layoutNumber = value => Number.isFinite(value) && value >= 0;
const layoutText = value => typeof value === "string" && !!value.trim();
const layoutIds = value => Array.isArray(value) && value.every(id => typeof id === "string" && id);

export function routingSegmentLayoutValid(layout) {
  if (layout == null) return true;
  if (typeof layout !== "object" || Array.isArray(layout)) return false;
  if (layout.widthMm != null && !layoutNumber(layout.widthMm)) return false;
  if (layout.gapMm != null && !layoutNumber(layout.gapMm)) return false;
  if (layout.heightMm != null && !layoutNumber(layout.heightMm)) return false;
  if (layout.side != null && !ROUTING_LAYOUT_SIDES.includes(layout.side)) return false;
  if (layout.rows != null && (!Array.isArray(layout.rows) || !layout.rows.every(layoutIds))) return false;
  if (layout.extraBeforeMm != null && (typeof layout.extraBeforeMm !== "object" || Array.isArray(layout.extraBeforeMm) ||
      !Object.entries(layout.extraBeforeMm).every(([id, value]) => layoutText(id) && layoutNumber(value)))) return false;
  if (layout.fastening != null) {
    const fastening = layout.fastening;
    if (typeof fastening !== "object" || Array.isArray(fastening)) return false;
    for (const key of ["label", "source"]) if (fastening[key] != null && typeof fastening[key] !== "string") return false;
    for (const key of ["widthMm", "loadKg", "spacingMm"]) if (fastening[key] != null && !layoutNumber(fastening[key])) return false;
  }
  return true;
}

// Типовые наружные диаметры по типу кабеля и составу жил. Это стартовое
// проектное значение, а не паспорт: источник называется «типовой», и его
// можно заменить паспортом или своим замером. Сечение одной жилы диаметром
// по-прежнему не считается — таблица знает тип и число жил.
const ROUTING_TYPICAL_DIAMETERS = Object.freeze({
  vvg: { "2x0.5": 6, "3x0.5": 7, "4x0.5": 8, "8x0.2": 9, "2x1.5": 9, "3x1.5": 10.5, "3x2.5": 12, "4x1.5": 11.5, "4x2.5": 13, "5x1.5": 13, "5x2.5": 15, "3x4": 14, "5x4": 17, "3x6": 16, "5x6": 19, "3x10": 20 },
  nym: { "3x1.5": 11, "3x2.5": 12.5, "5x1.5": 13.5, "5x2.5": 16 },
  kspv: { default: 5, "2x0.5": 4.5, "4x0.5": 5.5, "8x0.5": 7, "10x0.5": 8 },
  utp: { default: 6 },
  coax: { default: 7 },
  shvvp: { default: 6.5, "2x0.75": 6.5, "2x1.5": 8 },
});
export function routingTypicalDiameter(cable) {
  const data = cable?.profileSnapshot?.data || {};
  const execution = String(data.execution || "").toUpperCase();
  const cores = Array.isArray(data.cores) ? data.cores : [];
  if (!cores.length) return null;
  const section = Math.max(...cores.map(core => Number(core.sectionMm2) || 0), 0);
  const family = /NETLAN|UTP|FTP|ВИТАЯ\s*ПАРА/.test(execution) ? "utp"
    : /КВК|COAX|RG-?6|RG-?11/.test(execution) ? "coax"
    : /КСПВ|KSPV|КСВ|KSV|ГЕРКОН|ОТВОД/.test(execution) ? "kspv"
    : /ШВВП|SHVVP/.test(execution) ? "shvvp"
    : /NYM/.test(execution) ? "nym"
    : /ВВГ|VVG|НГ\(А\)-LS/.test(execution) ? "vvg" : null;
  if (!family) return null;
  const table = ROUTING_TYPICAL_DIAMETERS[family];
  let key = null;
  if (section > 0) {
    const parts = String(section).replace(",", ".").replace(/\.0+$/, "").split(".");
    key = cores.length + "x" + (parts[1] ? parts[0] + "." + parts[1] : parts[0]);
  }
  const value = key != null && table[key] != null ? table[key] : table.default;
  return Number.isFinite(value) ? { value, family, key, document: "Типовая таблица наружных диаметров; уточните по паспорту" } : null;
}

/** Наружный диаметр: проектное значение важнее паспортного, паспорт —
 * типового. Типовой называется своим статусом и не выдаётся за паспорт.
 * Ответ запоминается на объект кабеля: он неизменяем, а спрашивают его на
 * каждое выделение и перерисовку десятки раз. */
const routingCableInfoCache = new WeakMap();
export function routingCableLayoutInfo(cable) {
  if (cable && typeof cable === "object" && routingCableInfoCache.has(cable)) return routingCableInfoCache.get(cable);
  const project = Number.isFinite(cable?.layout?.diameterMm) ? { value: cable.layout.diameterMm, source: "project", document: cable.layout.source || null } : null;
  const passport = Number.isFinite(cable?.profileSnapshot?.data?.diameterMm) ? { value: cable.profileSnapshot.data.diameterMm, source: "passport", document: cable.profileSnapshot?.source?.document || null } : null;
  const typical = routingTypicalDiameter(cable);
  const diameter = project || passport || (typical ? { value: typical.value, source: "typical", document: typical.document } : null);
  const bend = Number.isFinite(cable?.layout?.bendRadiusMm)
    ? { value: cable.layout.bendRadiusMm, basis: ROUTING_BEND_BASES.includes(cable.layout.bendBasis) ? cable.layout.bendBasis : "axis", source: "project", document: cable.layout.bendSource || null }
    : null;
  const info = {
    diameterMm: diameter ? diameter.value : null,
    diameterSource: diameter ? diameter.source : null,
    diameterDocument: diameter ? diameter.document : null,
    bendRadiusMm: bend ? bend.value : null,
    bendBasis: bend ? bend.basis : null,
    bendSource: bend ? bend.source : null,
    bendDocument: bend ? bend.document : null,
  };
  if (cable && typeof cable === "object") routingCableInfoCache.set(cable, info);
  return info;
}

/** Длина дуги по оси кабеля на повороте: πR·угол/180. Для внутренних и
 * наружных кабелей R свой — его и передают. */
export function routingBendArcLength(radiusMm, angleDeg) {
  return Number.isFinite(radiusMm) && radiusMm >= 0 && Number.isFinite(angleDeg) && angleDeg >= 0
    ? Math.PI * radiusMm * angleDeg / 180 : null;
}

/** Раскладка участка: ряды, ширина, дефицит и место каждого кабеля.
 * Без заданной раскладки возвращается осевой статус «не задана». */
export function routingSegmentLayout(project, segmentId) {
  const segment = (project.routingSegments || []).find(row => row.id === segmentId);
  if (!segment) return null;
  const layout = segment.layout || null;
  const cables = (project.routingCables || []).filter(cable => (cable.walk || []).some(step => step.segmentId === segment.id));
  const infos = new Map(cables.map(cable => [cable.id, routingCableLayoutInfo(cable)]));
  const configuredRows = Array.isArray(layout?.rows) && layout.rows.length ? layout.rows : null;
  const rows = (configuredRows || [cables.map(cable => cable.id)])
    .map(row => [...new Set((row || []).filter(id => infos.has(id)))])
    .filter(row => row.length);
  const placed = new Set(rows.flat());
  const gap = layoutNumber(layout?.gapMm) ? layout.gapMm : 0;
  const extraBefore = id => Object.hasOwn(layout?.extraBeforeMm || {}, id) && layoutNumber(layout.extraBeforeMm[id]) ? layout.extraBeforeMm[id] : 0;
  // Диаметр неизвестен — кабель всё равно занимает место по догадке 8 мм,
  // иначе он схлопывается на общую ось и на углах сходится в точку. Догадка
  // не выдаётся за паспорт: замечание «диаметр не задан» остаётся.
  const displayDiameter = info => Number.isFinite(info?.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
  const offsets = new Map();
  const rowWidths = rows.map((row, rowIndex) => {
    let width = 0;
    const unknown = [];
    for (const [index, id] of row.entries()) {
      const info = infos.get(id);
      if (info.diameterMm == null) unknown.push(id);
      const diameter = displayDiameter(info);
      width += (index ? gap : 0) + extraBefore(id);
      offsets.set(id, { row: rowIndex, offsetMm: width + diameter / 2, diameterMm: diameter, guessed: info.diameterMm == null });
      width += diameter;
    }
    return { width, unknown };
  });
  const usedWidth = rowWidths.length ? Math.max(...rowWidths.map(row => row.width)) : 0;
  const availableWidth = layoutNumber(layout?.widthMm) ? layout.widthMm : null;
  const unknown = [...new Set(rowWidths.flatMap(row => row.unknown))];
  const unplaced = cables.filter(cable => !placed.has(cable.id)).map(cable => ({ cableId: cable.id, reason: "notInRows" }));
  // Крепёж: монтажный габарит выбранного изделия ограничивает полосу сверху —
  // то же заполнение, что и доступная ширина участка, но названное изделием.
  // Загрузку (loadKg) сверить не с чем: масса кабеля в объекте не хранится,
  // поэтому она показывается в ведомости и остаётся ручной проверкой.
  const fastening = layout?.fastening || null;
  const fasteningWidth = layoutNumber(fastening?.widthMm) ? fastening.widthMm : null;
  const problems = [];
  if (!layout) problems.push({ code: "layoutMissing", segmentId: segment.id });
  if (Object.entries(layout?.extraBeforeMm || {}).some(([id, value]) => value > 0 && !infos.has(id))) problems.push({ code: "layoutExtraUnresolved", segmentId: segment.id });
  if (unknown.length) problems.push({ code: "layoutDiameterMissing", segmentId: segment.id, cableIds: unknown });
  if (availableWidth != null && usedWidth > availableWidth + 1e-9) problems.push({
    code: "layoutWidthExceeded", segmentId: segment.id, usedMm: usedWidth, availableMm: availableWidth, deficitMm: usedWidth - availableWidth,
  });
  if (fasteningWidth != null && usedWidth > fasteningWidth + 1e-9) problems.push({
    code: "fasteningWidthExceeded", segmentId: segment.id, usedMm: usedWidth, availableMm: fasteningWidth, deficitMm: usedWidth - fasteningWidth,
  });
  if (unplaced.length) problems.push({ code: "layoutCablesUnplaced", segmentId: segment.id, cableIds: unplaced.map(row => row.cableId) });
  return {
    segmentId: segment.id, layout, rows, rowWidths, usedWidth, availableWidth,
    deficitMm: availableWidth != null ? Math.max(0, usedWidth - availableWidth) : null,
    offsets, unplaced, unknown, configured: Boolean(layout), problems,
    side: layout?.side === "right" ? "right" : "left",
    gapMm: gap,
    heightMm: layoutNumber(layout?.heightMm) ? layout.heightMm : null,
    fastening,
    fasteningWidth,
    fasteningDeficitMm: fasteningWidth != null ? Math.max(0, usedWidth - fasteningWidth) : null,
  };
}

/** Смещённая полилиния с дугами на углах. Каждое ребро несёт своё смещение
 * (место в пучке). Кабель идёт по своей линии: на повороте две смещённые
 * линии пересекаются, и угол скругляется дугой радиуса изгиба — кабель не
 * обходит осевую вершину петлёй и не разворачивается назад. Смена места в
 * пучке на прямой — короткий переход. Вертикальные рёбра (спуск) в плане не
 * смещаются: пучок на стене идёт тем же ровным рядом, что и на потолке. */
export function routingOffsetPolyline(edges, { stepDeg = 10, alignRisers = false, onBendProblem = null, desiredRadiusAt = null, onBend = null } = {}) {
  const xy = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const { straight, turns: geometryTurns, problems } = routingOffsetBendGeometry(edges, { stepDeg, alignRisers });
  for (const problem of problems) onBendProblem?.(problem);
  const turns = geometryTurns.map(bend => {
    if (!bend) return null;
    const desired = desiredRadiusAt?.(bend);
    const coordinated = Number.isFinite(desired) && desired >= bend.minimumMm;
    const radius = coordinated ? desired : bend.spatial ? bend.minimumMm : Math.max(bend.minimumMm, 60);
    return { ...bend, required: (coordinated ? radius : bend.minimumMm) * bend.halfTurn,
      tangent: radius * bend.halfTurn };
  });
  // Соседние дуги делят общую прямую. Сначала оставляем место заданным
  // радиусам и только затем распределяем декоративное скругление.
  for (let index = 0; index + 1 < straight.length; index++) {
    const left = turns[index], right = turns[index + 1];
    const first = left?.tangent || 0, second = right?.tangent || 0;
    const length = left?.spatial || right?.spatial
      ? Math.hypot(straight[index + 1].x - straight[index].x, straight[index + 1].y - straight[index].y,
        (straight[index + 1].z ?? 0) - (straight[index].z ?? 0))
      : xy(straight[index], straight[index + 1]);
    if (first + second <= length + 1e-9) continue;
    const reqLeft = Math.min(first, left?.required || 0);
    const reqRight = Math.min(second, right?.required || 0);
    const required = reqLeft + reqRight;
    if (required > length) {
      const factor = length / required;
      for (const turn of [left, right]) if (turn)
        turn.deficitMm = Math.max(turn.deficitMm || 0, required - length);
      if (left) left.tangent = reqLeft * factor;
      if (right) right.tangent = reqRight * factor;
    } else {
      const extra = first + second - required;
      const factor = extra > 0 ? (length - required) / extra : 0;
      if (left) left.tangent = reqLeft + (first - reqLeft) * factor;
      if (right) right.tangent = reqRight + (second - reqRight) * factor;
    }
  }
  const rounded = [];
  for (let index = 0; index < straight.length; index += 1) {
    const vertex = straight[index], turn = turns[index];
    if (!turn) { rounded.push(vertex); continue; }
    const { inDir, outDir, cross, tangent } = turn;
    const radius = tangent / Math.max(turn.halfTurn, 1e-6);
    onBend?.({ ...turn, radiusMm: radius });
    if (vertex.bend > radius + 1e-6) onBendProblem?.({ point: { x: vertex.x, y: vertex.y, z: vertex.z },
      requiredMm: vertex.bend, drawnMm: radius, ...(turn.deficitMm ? { deficitMm: turn.deficitMm } : {}), ...(turn.spatial ? { reason: 'spatialBend' } : {}) });
    if (!(tangent > 0.5) || !(radius > 0.5)) { rounded.push(vertex); continue; }
    if (turn.spatial) {
      // Базис плоскости дуги ортонормированный и при наклонном выходе.
      const sweep = 2 * Math.atan(turn.halfTurn);
      const cos = Math.cos(sweep), sin = Math.sin(sweep);
      const at = (along, across) => {
        const point = {};
        for (const axis of ["x", "y", "z"]) {
          const normal = (outDir[axis] - cos * inDir[axis]) / sin;
          point[axis] = vertex[axis] + inDir[axis] * along + normal * across;
        }
        return point;
      };
      const steps = Math.max(2, Math.ceil(sweep * 180 / Math.PI / stepDeg));
      for (let step = 0; step <= steps; step++) {
        const angle = sweep * step / steps;
        rounded.push(at(-tangent + radius * Math.sin(angle), radius * (1 - Math.cos(angle))));
      }
      continue;
    }
    const from = { x: vertex.x - inDir.x * tangent, y: vertex.y - inDir.y * tangent, z: vertex.z };
    const to = { x: vertex.x + outDir.x * tangent, y: vertex.y + outDir.y * tangent, z: vertex.z };
    const side = cross > 0 ? 1 : -1;
    const center = { x: from.x - inDir.y * radius * side, y: from.y + inDir.x * radius * side };
    const startAngle = Math.atan2(from.y - center.y, from.x - center.x);
    const endAngle = Math.atan2(to.y - center.y, to.x - center.x);
    let delta = (endAngle - startAngle + Math.PI * 2) % (Math.PI * 2);
    let direction = 1;
    if (delta > Math.PI) { delta = Math.PI * 2 - delta; direction = -1; }
    const steps = Math.max(1, Math.ceil(delta / (stepDeg * Math.PI / 180)));
    rounded.push(from);
    for (let step = 1; step < steps; step += 1) {
      const angle = startAngle + direction * delta * step / steps;
      rounded.push({ x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle), z: vertex.z });
    }
    rounded.push(to);
  }
  return rounded.map(point => ({ x: point.x, y: point.y, z: point.z }));
}

/** Индивидуальная ось кабеля по раскладке: каждое ребро смещено на своё место
 * в пучке, углы скруглены дугами радиуса кабеля. Возвращает куски с этажами
 * (для плана и объёма) и полную длину, которую прокладывают. `laid` отличает
 * заданную раскладку от старого проекта с общей осью. */
const routingPreviewExitCache = new WeakMap();

/** Предварительные выходы по ширине шкафа, в порядке следующих полос.
 * Это только показ: явная раскладка и сохранённый маршрут не меняются. */
export function routingPreviewCabinetExits(project, geometry) {
  let byGeometry = routingPreviewExitCache.get(project);
  if (!byGeometry) { byGeometry = new WeakMap(); routingPreviewExitCache.set(project, byGeometry); }
  if (byGeometry.has(geometry)) return byGeometry.get(geometry);
  const segments = new Map((geometry.segments || []).map(item => [item.id, item]));
  const savedSegments = new Map((project.routingSegments || []).map(item => [item.id, item]));
  const nodes = new Map((project.routingNodes || []).map(item => [item.id, item]));
  const marks = new Map((project.marks || []).map(item => [item.id, item]));
  const objects = new Map((project.schemeObjects || []).map(item => [item.id, item]));
  const floors = new Map((geometry.floors || []).map(item => [item.schemeId, item]));
  const units = new Map((project.equipmentUnits || []).map(item => [item.id, item]));
  const boards = new Map((project.equipmentBoards || []).map(item => [item.id, item]));
  const systems = new Map((project.routingLines || []).map(item => [item.id, item.system]));
  const groups = new Map(), result = { exits: new Map(), explicitRises: new Set(), problems: [] };
  const clearanceOf = (a, b) => (a.diameter + b.diameter) / 2 + Math.max(
    a.system === b.system ? 0 : 5,
    Number.isFinite(a.gapMm) ? a.gapMm : 5,
    Number.isFinite(b.gapMm) ? b.gapMm : 5);
  const pointsOf = step => {
    const points = segments.get(step?.segmentId)?.points || [];
    return step?.reverse ? [...points].reverse() : points;
  };
  for (const cable of project.routingCables || []) {
    const walk = cable.walk || [];
    const first = segments.get(walk[0]?.segmentId);
    const firstPoints = pointsOf(walk[0]);
    if (!first || firstPoints.length < 2) continue;
    const start = firstPoints[0];
    let top = start, planarIndex = 0;
    while (planarIndex < walk.length) {
      const current = segments.get(walk[planarIndex].segmentId), points = pointsOf(walk[planarIndex]);
      if (!current || current.schemeId !== first.schemeId || current.toSchemeId !== first.schemeId || points.length < 2 ||
          !points.every(point => Math.hypot(point.x - start.x, point.y - start.y) < 1e-6)) break;
      if (Math.abs(points[0].z - top.z) > 1e-6 || points.some((point, index) => !Number.isFinite(point.z) || index && point.z < points[index - 1].z - 1e-6)) break;
      top = points.at(-1);
      planarIndex++;
    }
    if (!planarIndex || !(top.z > start.z)) continue;
    const planar = pointsOf(walk[planarIndex]);
    if (planar.length < 2 || Math.hypot(planar[0].x - start.x, planar[0].y - start.y) > 1e-6 || Math.abs(planar[0].z - top.z) > 1e-6) continue;
    const end = planar.find(point => Math.hypot(point.x - start.x, point.y - start.y) > 1);
    if (!end) continue;
    const dx = end.x - planar[0].x, dy = end.y - planar[0].y, length = Math.hypot(dx, dy);
    if (!(length > 1)) continue;
    const nodeId = walk[0].reverse ? first.toNodeId : first.fromNodeId, node = nodes.get(nodeId);
    let unit = (project.equipmentUnits || []).find(item => item.kind === "enclosure" &&
      (node?.host?.markId != null && item.location?.markId === node.host.markId || node?.data?.equipmentUnitId === item.id));
    if (!unit) {
      const componentId = node?.data?.equipmentUnitId || (project.equipmentUnits || []).find(item => item.location?.routingNodeId === nodeId)?.id;
      const boardIds = [...new Set((project.equipmentBoardAllocations || []).filter(item => item.unitId === componentId).map(item => item.boardId))];
      if (boardIds.length === 1) unit = units.get(boards.get(boardIds[0])?.enclosureUnitId);
      if (unit?.kind !== "enclosure") unit = null;
    }
    const box = objects.get(marks.get(unit?.location?.markId)?.objectId), floor = floors.get(first.schemeId), origin = floor?.originMm;
    if (!(box?.widthMm > 0) || !(box.depthMm > 0) || !(box.heightMm > 0) || !Number.isFinite(box.heightAboveFloorMm) ||
        !Number.isFinite(floor?.datum?.baseMm) || !box.atMm || !origin) continue;
    const bottom = floor.datum.baseMm + box.heightAboveFloorMm;
    if (start.z < bottom - 1e-6 || start.z > bottom + box.heightMm + 1e-6) continue;
    const angle = (Number(box.turnDeg) || 0) * Math.PI / 180, axis = { x: Math.cos(angle), y: Math.sin(angle) };
    const normal = { x: -dy / length, y: dx / length };
    const alignment = normal.x * axis.x + normal.y * axis.y;
    const parallel = Math.abs(alignment) < .01;
    const center = { x: box.atMm.x + origin.x, y: box.atMm.y + origin.y };
    const diameter = routingCableLayoutInfo(cable).diameterMm ?? ROUTING_GUESS_DIAMETER_MM;
    const depth = -(start.x - center.x) * axis.y + (start.y - center.y) * axis.x;
    if (Math.abs(depth) + diameter / 2 > box.depthMm / 2 + 1e-6) continue;
    const layout = routingAutoLayout(project, walk[planarIndex].segmentId, geometry), place = layout?.offsets?.get(cable.id);
    if (!place) continue;
    const targetOffset = (layout.side === "right" ? -1 : 1) * place.offsetMm * (walk[planarIndex].reverse ? -1 : 1);
    const sourceAlong = (start.x - center.x) * axis.x + (start.y - center.y) * axis.y;
    if (Math.abs(sourceAlong) + diameter / 2 > box.widthMm / 2 + 1e-6) continue;
    const targetAlong = sourceAlong + targetOffset * alignment;
    // Совмещённые друг над другом щиты и размещённые в них модули делят
    // физически один ряд на совпадающем подъёме, даже если исходные узлы разные.
    const key = [first.schemeId, center.x, center.y, angle].join("|");
    const cabinetNode = (project.routingNodes || []).find(item => item.host?.markId != null && item.host.markId === unit.location?.markId);
    if (!groups.has(key)) groups.set(key, []);
    const system = [...new Set((cable.roles || []).map(role => systems.get(role.lineId)).filter(Boolean))].sort().join("/") || "unknown";
    groups.get(key).push({ cable, planarIndex, sourceAlong, targetAlong, targetOffset, alignment, length, diameter, depth, axis,
      direction: { x: dx / length, y: dy / length }, start, normal, schemeId: first.schemeId, parallel, gapMm: layout.gapMm,
      supported: planar.length === 2 && Number.isFinite(end.z) && Math.abs(end.z - top.z) < 1e-6 && (parallel || Math.abs(alignment) > .99), system, startZ: start.z, topZ: top.z, nodeId,
      widthMm: box.widthMm, depthMm: box.depthMm, label: cabinetNode?.label || unit.label || node?.label || "",
      explicit: !!savedSegments.get(walk[planarIndex].segmentId)?.locked || walk.slice(0, planarIndex).some(step => {
        const segment = savedSegments.get(step.segmentId);
        if (segment?.locked) return true;
        if (!segment?.layout) return false;
        const rows = segment.layout.rows;
        return !Array.isArray(rows) || !rows.length || rows.some(row => Array.isArray(row) && row.includes(cable.id));
      }) });
  }
  const overlapping = [];
  for (const entries of groups.values()) {
    let group = null;
    for (const entry of entries.sort((a, b) => a.startZ - b.startZ || a.topZ - b.topZ)) {
      if (!group || entry.startZ > group.topZ + 1e-6) {
        group = { widthMm: entry.widthMm, depthMm: entry.depthMm, nodeId: entry.nodeId, labels: new Set(), entries: [], explicit: false, topZ: entry.topZ };
        overlapping.push(group);
      }
      group.topZ = Math.max(group.topZ, entry.topZ);
      group.widthMm = Math.min(group.widthMm, entry.widthMm);
      group.depthMm = Math.min(group.depthMm, entry.depthMm);
      group.labels.add(entry.label);
      group.explicit ||= entry.explicit;
      group.entries.push(entry);
    }
  }
  for (const group of overlapping) {
    // Выход продолжает сохранённую плотность потолочного ряда. Зазор между
    // разными системными рядами ниже остаётся отдельным ограничением.
    const gapOf = entries => Math.max(0, ...entries.map(item => Number.isFinite(item.gapMm) ? item.gapMm : 5));
    const widthOf = entries => entries.reduce((sum, item) => sum + item.diameter, 0) + Math.max(0, entries.length - 1) * gapOf(entries);
    const width = widthOf(group.entries), label = [...group.labels].filter(Boolean).join(" / ");
    const depths = group.entries.map(entry => entry.depth).sort((a, b) => a - b);
    const baseDepth = depths[Math.floor(depths.length / 2)];
    if (group.explicit) {
      for (const entry of group.entries) if (entry.explicit) result.explicitRises.add(entry.cable.id);
      if (group.entries.some(entry => !entry.explicit)) result.problems.push({ code: "partialSaved", nodeId: group.nodeId, label });
      continue;
    }
    if (group.entries.some(entry => !entry.supported)) {
      result.problems.push({ code: "transition", nodeId: group.nodeId, label });
      continue;
    }
    let rows = [{ entries: group.entries, shift: 0, sign: 0 }];
    if (width > group.widthMm + 1e-6) {
      const bySystem = new Map();
      for (const entry of group.entries) {
        const sign = entry.parallel ? 0 : Math.sign(-entry.direction.x * entry.axis.y + entry.direction.y * entry.axis.x);
        const along = entry.parallel ? Math.sign(entry.direction.x * entry.axis.x + entry.direction.y * entry.axis.y) : 0;
        const key = entry.system + "/" + sign + "/" + along;
        if (!bySystem.has(key)) bySystem.set(key, []);
        bySystem.get(key).push(entry);
      }
      rows = [...bySystem.values()].map(entries => ({ entries, width: widthOf(entries), diameter: Math.max(...entries.map(item => item.diameter)), shift: 0, sign: 0 }))
        .sort((a, b) => b.width - a.width);
      const extent = [rows[0].diameter / 2, rows[0].diameter / 2];
      for (let i = 1; i < rows.length; i++) {
        const entry = rows[i].entries[0];
        const depthDirection = -entry.direction.x * entry.axis.y + entry.direction.y * entry.axis.x;
        const side = Math.abs(depthDirection) > .5 ? (depthDirection > 0 ? 1 : 0) : (extent[0] <= extent[1] ? 0 : 1);
        rows[i].sign = side ? 1 : -1;
        rows[i].shift = extent[side] + 5 + rows[i].diameter / 2;
        extent[side] += 5 + rows[i].diameter;
      }
      if (rows.length < 2 || rows.some(row => row.width > group.widthMm + 1e-6)) {
        result.problems.push({ code: "capacity", nodeId: group.nodeId, label, requiredMm: width, availableMm: group.widthMm });
        continue;
      }
    }
    for (const row of rows) {
      row.entries.sort((a, b) => a.targetAlong - b.targetAlong || String(a.cable.id).localeCompare(String(b.cable.id), "ru", { numeric: true }));
      const gap = gapOf(row.entries);
      row.fits = row.entries.every((item, index, entries) => Math.abs(item.targetAlong) + item.diameter / 2 <= group.widthMm / 2 + 1e-6 &&
        (!index || item.targetAlong - entries[index - 1].targetAlong >= (item.diameter + entries[index - 1].diameter) / 2 + gap - 1e-6));
      let at = -widthOf(row.entries) / 2;
      row.desired = row.entries.map(item => {
        const desired = row.fits ? item.targetAlong : at + item.diameter / 2;
        at += item.diameter + gap;
        return desired;
      });
    }
    if (rows.some(row => row.entries.some((item, index) => {
      const depthMove = baseDepth + row.sign * row.shift - item.depth;
      const forward = item.parallel ? (row.desired[index] - item.sourceAlong) * (item.direction.x * item.axis.x + item.direction.y * item.axis.y)
        : depthMove * (-item.direction.x * item.axis.y + item.direction.y * item.axis.x);
      return Math.abs(baseDepth + row.sign * row.shift) + item.diameter / 2 > group.depthMm / 2 + 1e-6 ||
        forward >= item.length - 1 || !row.fits && !item.parallel && item.length < 200;
    }))) {
      result.problems.push({ code: "transition", nodeId: group.nodeId, label });
      continue;
    }
    if (rows.length > 1) result.problems.push({ code: "rowsProposed", nodeId: group.nodeId, label, rows: rows.length });
    const exitOf = (entry, desired, shift, delay, row) => {
      const depthDelta = baseDepth + row.sign * row.shift - entry.depth;
      if (!entry.parallel) return { offset: shift, planarIndex: entry.planarIndex, delay,
        rowShift: { x: -entry.axis.y * depthDelta, y: entry.axis.x * depthDelta },
        rowDistance: Math.max(0, depthDelta * (-entry.direction.x * entry.axis.y + entry.direction.y * entry.axis.x)) };
      const axisMove = desired - entry.sourceAlong;
      const offsetDepth = entry.targetOffset * (entry.direction.y * entry.axis.y + entry.direction.x * entry.axis.x);
      const depthMove = depthDelta - offsetDepth;
      return { offset: entry.targetOffset, planarIndex: entry.planarIndex, delay: 0, rowDistance: 0, parallel: true,
        rowShift: { x: entry.axis.x * axisMove - entry.axis.y * depthMove, y: entry.axis.y * axisMove + entry.axis.x * depthMove } };
    };
    for (const row of rows) {
    const entries = row.entries;
    // Если продолжения уже помещаются в шкаф и не пересекаются, выходим
    // сразу в тех же местах: перемена полосы и лишние повороты не нужны.
    if (row.fits) {
      for (const entry of entries) result.exits.set(entry.cable.id, exitOf(entry, entry.targetAlong, entry.targetOffset, 0, row));
      continue;
    }
    entries.forEach((entry, index) => {
      const desired = row.desired[index];
      const shift = entry.parallel ? entry.targetOffset : (desired - entry.sourceAlong) / entry.alignment;
      const rank = entry.targetAlong > desired ? entries.length - index : index + 1;
      const delay = Math.max(0, entry.length - Math.min(60, entry.length * .15)) * rank / (entries.length + 1);
      result.exits.set(entry.cable.id, exitOf(entry, desired, shift, delay, row));
    });
    }
    // У выхода вдоль ширины шкафа ряд подъёмов иначе ложится на одну
    // горизонтальную линию: кабели идут друг по другу до перестроения.
    // По возможности ставим каждый подъём сразу на его продолжение,
    // проверяя габарит и все уже предложенные соседние подъёмы.
    const positionOf = entry => {
      const exit = result.exits.get(entry.cable.id), shift = exit?.rowShift || { x: 0, y: 0 };
      const x = entry.start.x + shift.x + entry.normal.x * (exit?.offset || 0);
      const y = entry.start.y + shift.y + entry.normal.y * (exit?.offset || 0);
      return { along: entry.sourceAlong + (x - entry.start.x) * entry.axis.x + (y - entry.start.y) * entry.axis.y,
        depth: entry.depth - (x - entry.start.x) * entry.axis.y + (y - entry.start.y) * entry.axis.x };
    };
    const targetDepth = entry => entry.depth + entry.targetOffset *
      (entry.direction.x * entry.axis.x + entry.direction.y * entry.axis.y);
    const parallelEntries = group.entries.filter(item => item.parallel).sort((a, b) => targetDepth(a) - targetDepth(b));
    const arranged = [];
    for (const entry of parallelEntries) {
      const exit = result.exits.get(entry.cable.id);
      if (!exit) continue;
      const current = positionOf(entry), half = entry.diameter / 2;
      let lower = -group.depthMm / 2 + half, upper = group.depthMm / 2 - half;
      const desired = targetDepth(entry);
      // Соосные участки в одном направлении должны сохранять поперечный
      // порядок от подъёма до своих полос. Одного расстояния в точках
      // подъёма недостаточно: кабели могут наложиться сразу над щитом.
      for (const other of arranged) {
        if (entry.direction.x * other.direction.x + entry.direction.y * other.direction.y < .999 || Math.abs(entry.topZ - other.topZ) > 1e-6) continue;
        const clearance = clearanceOf(entry, other);
        lower = Math.max(lower, positionOf(other).depth + clearance);
      }
      const intervals = [];
      for (const other of group.entries) {
        if (other === entry || Math.min(entry.topZ, other.topZ) <= Math.max(entry.startZ, other.startZ) + 1e-6) continue;
        const pos = positionOf(other), distance = clearanceOf(entry, other);
        const along = Math.abs(current.along - pos.along);
        if (along >= distance - 1e-6) continue;
        const margin = Math.sqrt(Math.max(0, distance * distance - along * along));
        intervals.push([pos.depth - margin, pos.depth + margin]);
      }
      const candidates = [desired, lower, upper, ...intervals.flatMap(([low, high]) => [low - 1e-5, high + 1e-5])]
        .filter(value => value >= lower - 1e-6 && value <= upper + 1e-6 &&
          intervals.every(([low, high]) => value <= low + 1e-6 || value >= high - 1e-6))
        .sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired));
      if (!candidates.length) {
        if (!result.problems.some(issue => issue.code === "transition" && issue.nodeId === group.nodeId))
          result.problems.push({ code: "transition", nodeId: group.nodeId, label });
        continue;
      }
      const delta = candidates[0] - current.depth;
      exit.rowShift = { x: exit.rowShift.x - entry.axis.y * delta, y: exit.rowShift.y + entry.axis.x * delta };
      arranged.push(entry);
    }
  }
  // Независимые шкафы могут занимать пересекающийся объём. Сверяем готовые
  // предложения также между группами и с неподвижными подъёмами; при
  // конфликте не показываем частично размещённый пучок как готовый.
  const riser = entry => {
    const exit = result.exits.get(entry.cable.id);
    return { exit, x: entry.start.x + (exit?.rowShift?.x || 0) + entry.normal.x * (exit?.offset || 0),
      y: entry.start.y + (exit?.rowShift?.y || 0) + entry.normal.y * (exit?.offset || 0) };
  };
  const conflicting = new Set();
  for (let i = 0; i < overlapping.length; i++) for (let j = i + 1; j < overlapping.length; j++) {
    const first = overlapping[i], second = overlapping[j];
    for (const a of first.entries) for (const b of second.entries) {
      if (a.schemeId !== b.schemeId || Math.min(a.topZ, b.topZ) <= Math.max(a.startZ, b.startZ) + 1e-6) continue;
      const x = riser(a), y = riser(b);
      if ((!x.exit && !y.exit) || Math.hypot(x.x - y.x, x.y - y.y) + 1e-6 >= clearanceOf(a, b)) continue;
      if (x.exit) conflicting.add(first);
      if (y.exit) conflicting.add(second);
    }
  }
  if (conflicting.size) {
    const nodes = new Set([...conflicting].map(group => group.nodeId));
    result.problems = result.problems.filter(issue => issue.code !== "rowsProposed" || !nodes.has(issue.nodeId));
    for (const group of conflicting) {
      for (const entry of group.entries) result.exits.delete(entry.cable.id);
      result.problems.push({ code: "transition", nodeId: group.nodeId, label: [...group.labels].filter(Boolean).join(" / ") });
    }
  }
  byGeometry.set(geometry, result);
  return result;
}

// Точка ввода с жёсткой привязкой остаётся на месте. Для свободного
// начала прямой учитываем один и тот же заданный ряд по обе стороны стыка.
function routingStraightStart(project, cable, orientedPoints, layoutOf) {
  const [first, second] = cable.walk;
  if (!second || project.routingNodes?.find(n => n.id === cable.from?.nodeId)?.host?.markId) return false;
  const offset = step => {
    const layout = layoutOf(step.segmentId);
    const place = layout?.offsets?.get(cable.id);
    return layout?.configured && place
      ? place.offsetMm * (layout.side === "right" ? -1 : 1) * (step.reverse ? -1 : 1) : null;
  };
  const x = offset(first), y = offset(second);
  if (x == null || y == null || Math.abs(x - y) > 1e-6) return false;
  const a = orientedPoints(first), b = orientedPoints(second);
  if (a.length !== 2 || b.length < 2) return false;
  const [p, q] = a, [r, s] = b;
  if (Math.hypot(q.x - r.x, q.y - r.y) > 1e-6 || [p, q, r, s].some(v => Math.abs(v.z - p.z) > 1e-6)) return false;
  const dx = q.x - p.x, dy = q.y - p.y, ex = s.x - r.x, ey = s.y - r.y;
  return dx * ex + dy * ey > 0 && Math.abs(dx * ey - dy * ex) < 1e-6;
}

const routingLaidCableCache = new WeakMap();
function routingUnbundledCablePath(project, cableId, geometry, options = {}) {
  const cable = (project.routingCables || []).find(row => row.id === cableId);
  if (!cable) return null;
  // Один и тот же путь спрашивают карточка кабеля, расчёт длины и выдача.
  // Геометрия кэшируется на редакцию объекта, поэтому ключ по ней верен;
  // выбор кабеля больше не перестраивает пути соседей.
  const cacheKey = cableId + (options.auto ? "|auto" : "|saved");
  const cacheable = !options.draft && geometry && typeof geometry === "object";
  if (cacheable) {
    const cached = routingLaidCableCache.get(geometry);
    if (cached?.has(cacheKey)) return cached.get(cacheKey);
  }
  const remember = value => {
    if (!cacheable) return value;
    let cached = routingLaidCableCache.get(geometry);
    if (!cached) { cached = new Map(); routingLaidCableCache.set(geometry, cached); }
    cached.set(cacheKey, value);
    return value;
  };
  const segmentById = options.segmentById || new Map((geometry.segments || []).map(segment => [segment.id, segment]));
  const layouts = options.layouts || new Map();
  const layoutOf = id => {
    if (!layouts.has(id)) {
      const saved = routingSegmentLayout(project, id);
      // Для показа действует и автоматическая раскладка; для длины и расчёта —
      // только сохранённая, чтобы старый объект не менял свои числа сам.
      layouts.set(id, options.auto && !saved?.configured ? routingAutoLayout(project, id, geometry) : saved);
    }
    return layouts.get(id);
  };
  const pieces = [];
  const bendProblems = [];
  let axisLengthMm = 0;
  let laid = false;
  let current = null;
  const cableInfo = routingCableLayoutInfo(cable);
  let bendRadiusMm = cableInfo.bendRadiusMm ?? 0;
  if (bendRadiusMm && cableInfo.bendBasis === "inner") bendRadiusMm += (cableInfo.diameterMm ?? 0) / 2;
  if (bendRadiusMm && cableInfo.bendBasis === "outer") bendRadiusMm = Math.max(0, bendRadiusMm - (cableInfo.diameterMm ?? 0) / 2);
  const walk = cable.walk || [];
  const orientedPoints = step => {
    const points = segmentById.get(step?.segmentId)?.points || [];
    return step?.reverse ? [...points].reverse() : points;
  };
  const planarLength = points => points.slice(1).reduce((sum, point, index) =>
    sum + Math.hypot(point.x - points[index].x, point.y - points[index].y), 0);
  const firstPlanarIndex = walk.findIndex(step => planarLength(orientedPoints(step)) > 1e-6);
  // Повторно используем проверку монотонного подъёма из реального корпуса.
  // Старый расчёт по записанному узлу не меняется; это физический auto-показ.
  const preview = options.auto ? options.exits || routingPreviewCabinetExits(project, geometry) : null;
  const previewExit = preview?.exits.get(cable.id);
  const startOnRow = cable.layout?.startOnRow ?? Boolean(options.auto && (
    preview?.explicitRises.has(cable.id) || routingStraightStart(project, cable, orientedPoints, layoutOf)));
  for (let walkIndex = 0; walkIndex < walk.length; walkIndex += 1) {
    const step = walk[walkIndex];
    const segment = segmentById.get(step.segmentId);
    if (!segment?.points?.length) return remember(null);
    const raw = step.reverse ? [...segment.points].reverse() : segment.points;
    const leadingRiser = firstPlanarIndex > 0 && walkIndex < firstPlanarIndex;
    // Маршрут и длина начинаются с записанного участка. Перенос подъёма
    // менял сохранённую геометрию даже для кабелей между двумя щитами.
    const source = leadingRiser && previewExit?.rowShift ? raw.map(point => ({ ...point,
      x: point.x + previewExit.rowShift.x, y: point.y + previewExit.rowShift.y })) : raw;
    axisLengthMm += raw.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - raw[index].x, point.y - raw[index].y, point.z - raw[index].z), 0);
    const layout = layoutOf(segment.id);
    // Без заданной или автоматической раскладки старый объект остаётся на
    // общей оси: показанные смещения — ещё не принятая раскладка.
    const place = layout?.configured || layout?.auto ? layout.offsets?.get(cable.id) : null;
    const side = layout?.side === "right" ? -1 : 1;
    // Место в пучке — физическая линия коридора, а не «слева по ходу».
    // При движении по участку в обратную сторону нормаль тоже меняется,
    // поэтому знак смещения переворачивается: иначе кабель перескочил бы на
    // противоположную сторону полосы и на угле развернулся бы назад.
    let offsetMm = place ? side * place.offsetMm * (step.reverse ? -1 : 1) : 0;
    // Короткий вывод из шкафа (спуск по стене или стаб до коридора)
    // начинается в самом узле: провода выходят из шкафа, а не сбоку от
    // него; своё место в пучке кабель занимает на длинном участке.
    if (leadingRiser && options.auto && !layout?.configured) {
      offsetMm = previewExit?.offset ?? 0;
    } else if (walkIndex === 0 && place && walk.length > 1 && !(startOnRow && layout?.configured)) offsetMm = 0;
    if (place) laid = true;
    if (!current) current = { schemeId: step.reverse ? segment.toSchemeId : segment.schemeId, toSchemeId: step.reverse ? segment.schemeId : segment.toSchemeId, edges: [], edgeSegmentIds: [], segmentIds: [] };
    current.segmentIds.push(segment.id);
    for (let i = 1; i < source.length; i += 1) {
      const a = source[i - 1], b = source[i];
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      // На автоматическом участке переносим смену полосы от самого щита
      // вдоль его реального продолжения. Сохранённый порядок не перезаписываем.
      if (previewExit?.parallel && walkIndex === previewExit.planarIndex && i === 1 && distance > 1e-6) {
        // Если подъём сдвинут вдоль первого потолочного участка, начинаем
        // этот участок в новой точке, а не возвращаемся к старому узлу.
        // Разницу поперечных мест распределяем плавно по прямой.
        const dir = { x: (b.x - a.x) / distance, y: (b.y - a.y) / distance };
        const normal = { x: -dir.y, y: dir.x }, shift = previewExit.rowShift;
        const along = shift.x * dir.x + shift.y * dir.y;
        const startOffset = previewExit.offset + shift.x * normal.x + shift.y * normal.y;
        const start = { ...a, x: a.x + dir.x * along, y: a.y + dir.y * along };
        const radius = Math.max(60, bendRadiusMm);
        const difference = Math.abs(offsetMm - startOffset);
        const required = 2 * radius * Math.sin(Math.acos(Math.max(-1, 1 - Math.min(difference, 2 * radius) / (2 * radius))));
        const length = Math.hypot(b.x - start.x, b.y - start.y);
        const fraction = Math.min(.5, Math.max(.001, required / (2 * length)));
        const mid = { x: start.x + (b.x - start.x) * fraction, y: start.y + (b.y - start.y) * fraction, z: start.z + (b.z - start.z) * fraction };
        current.edges.push([start, mid, startOffset, bendRadiusMm], [mid, b, offsetMm, bendRadiusMm]);
      } else if (previewExit && walkIndex === previewExit.planarIndex && i === 1 &&
          !layout?.layout?.rows?.some(row => row.includes(cable.id)) && previewExit.delay > (previewExit.rowDistance || 0) + 1 && distance > previewExit.delay + 1) {
        const t = previewExit.delay / distance;
        const mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        current.edges.push([a, mid, previewExit.offset, bendRadiusMm], [mid, b, offsetMm, bendRadiusMm]);
      } else current.edges.push([a, b, offsetMm, bendRadiusMm]);
    }
    // После склейки на одной прямой остаётся несколько редактируемых
    // участков. Привязка хранится для каждого исходного ребра, включая
    // два ребра искусственного перехода и профиль наклонного потолка.
    while (current.edgeSegmentIds.length < current.edges.length) current.edgeSegmentIds.push(segment.id);
    const next = step.reverse ? segment.schemeId : segment.toSchemeId;
    if (next !== current.schemeId || walkIndex === walk.length - 1) {
      const solve = alignRisers => {
        const issues = [];
        const points = routingOffsetPolyline(current.edges, {alignRisers,
          onBendProblem: problem => issues.push({...problem, schemeId:current.schemeId})});
        return {points, issues, alignRisers};
      };
      const adjustable = current.schemeId === next && !current.segmentIds.some(id => {
        const s = segmentById.get(id);
        return !layoutOf(id)?.configured || s.locked || s.passageId && s.passageId !== "0";
      });
      let solution = solve(cable.layout?.alignRisers === true);
      if (options.auto && adjustable && cable.layout?.alignRisers == null &&
          solution.issues.some(issue => issue.reason === "spatialBend")) {
        const alternate = solve(true);
        if (alternate.issues.length < solution.issues.length) solution = alternate;
      }
      bendProblems.push(...solution.issues);
      pieces.push({...current, points:solution.points, alignRisers:solution.alignRisers});
      current = null;
    }
  }
  const points = pieces.flatMap(piece => piece.points);
  const lengthMm = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y, point.z - points[index].z), 0);
  return remember({ points, pieces, lengthMm, axisLengthMm, laid, startOnRow, bendProblems });
}

const routingLaidPathsCache = new WeakMap();
/** Готовые оси всех кабелей по раскладке: считаются один раз на редакцию
 * объекта и отдаются плану, объёму и длинам без повторного построения. */
export function routingLaidCablePaths(project, geometry, options = {}) {
  const key = options.auto ? "auto" : "saved";
  let cached = routingLaidPathsCache.get(project);
  if (!cached) { cached = new Map(); routingLaidPathsCache.set(project, cached); }
  if (!cached.get(key) || cached.get(key).geometry !== geometry) {
    const paths = new Map();
    const shared = { ...options, layouts: new Map(), segmentById: new Map(geometry.segments.map(s => [s.id, s])) };
    for (const cable of project.routingCables || []) {
      const laid = routingUnbundledCablePath(project, cable.id, geometry, shared);
      if (laid) paths.set(cable.id, laid);
    }
    cached.set(key, { geometry, paths: routingBundlePaths(paths, geometry) });
  }
  return cached.get(key).paths;
}

// Оставляем места в рядах неподвижными на время жеста. На отпускании
// пересчитываем предложение целиком для новой редакции.
export function routingGesturePaths(project, geometry, changed, next, affected, command, mode) {
  const auto = mode !== "saved";
  const paths = new Map(routingPlacementView(project, geometry, mode).paths);
  const layouts = auto ? new Map(routingAutoLayoutMap(project, geometry)) : new Map();
  if (auto && command.kind === "insertBend") layouts.set(next.segments.at(-1).id, layouts.get(command.segmentId));
  const options = { auto, draft: true, layouts, segmentById: new Map(next.segments.map(s => [s.id, s])),
    exits: auto ? routingPreviewCabinetExits(project, geometry) : null };
  const moved = new Map();
  for (const id of affected) {
    const path = routingUnbundledCablePath(changed, id, next, options);
    if (path) moved.set(id, path);
    else paths.delete(id);
  }
  for (const [id, path] of routingBundlePaths(moved, next)) paths.set(id, routingVisiblePath(path));
  return paths;
}

// Точка на готовой дуге относится к ближайшему из смещённых рёбер.
// Проецируем именно место попадания, а не середину склеенной прямой.
export function routingPathSource(piece, point) {
  if (piece.segmentIds.length === 1) return piece.segmentIds[0];
  let nearest = Infinity, result = null;
  for (const [index, [a, b, offset]] of piece.edges.entries()) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const length = Math.hypot(dx, dy);
    const shift = length ? offset / length : 0;
    const x = point.x - a.x + dy * shift, y = point.y - a.y - dx * shift, z = point.z - a.z;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / (dx * dx + dy * dy + dz * dz || 1)));
    const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2;
    if (distance < nearest) {
      nearest = distance;
      result = piece.edgeSegmentIds[index];
    }
  }
  return result;
}

/** Одиночный запрос получает тот же второй проход, что план и ведомость. */
export function routingLaidCablePath(project, cableId, geometry, options = {}) {
  if (!(project.routingCables || []).some(cable => cable.id === cableId)) return null;
  return routingLaidCablePaths(project, geometry, options).get(cableId) || null;
}

// Порядок/паспорта объекта не меняются. Согласуем только доказанные плоские
// углы с одинаковым взаимным порядком. При обрезке хотя бы одной дуги вся
// группа возвращается к исходной геометрии — не оставляем половину пучка.
function routingBundlePaths(paths, geometry) {
  const segmentsById = new Map((geometry.segments || []).map(segment => [segment.id, segment]));
  const input = [...paths].flatMap(([cableId, path]) => path.laid ? path.pieces.map(piece => ({
    cableId, schemeId: piece.schemeId, toSchemeId: piece.toSchemeId, pieces: [piece],
  })) : []);
  if (!input.length) return paths;
  const plan = routingSharedBendGroups(input, { segmentsById });
  if (!plan.complete) return paths;
  // Сервисная диагностика остаётся у показанного пути даже при невозможном
  // согласовании. Это не запись в проект и не подтверждение монтажа.
  const diagnostics = new Map();
  const record = (cableId, problem) => {
    if (!diagnostics.has(cableId)) diagnostics.set(cableId, []);
    diagnostics.get(cableId).push(problem);
  };
  for (const skipped of plan.skipped) for (const member of skipped.members || [])
    record(member.cableId, { reason: skipped.reason, schemeId: skipped.schemeId || member.piece?.schemeId, pointMm: member.pointMm,
      requiredMm: member.radiusMm, beforeMm: member.beforeMm, afterMm: member.afterMm, deficitMm: member.deficitMm });
  const finish = result => {
    for (const [id, bundleBendProblems] of diagnostics) result.set(id, { ...result.get(id), bundleBendProblems });
    return result;
  };
  let groups = plan.groups;
  // Идентификатор — часть и индекс подготовленной вершины, а не поиск по
  // координате сырого угла, который мог исчезнуть при склейке рёбер.
  // Каждый повтор удаляет непоместившуюся группу; число повторов ограничено.
  while (groups.length) {
    const members = new Map();
    for (const group of groups) for (const member of group.members) {
      if (!members.has(member.cableId)) members.set(member.cableId, []);
      members.get(member.cableId).push({ ...member, group });
    }
    const failed = new Set(), result = new Map(paths);
    for (const [id, proposals] of members) {
      const old = paths.get(id);
      // Части без предложений остаются прежними вместе с их предупреждениями.
      // На затронутых схемах пересчитываем все части и собираем их заново.
      const bendProblems = old.bendProblems.filter(problem => !proposals.some(member =>
        member.piece.schemeId === problem.schemeId));
      const matched = new Map();
      const pieces = old.pieces.map(piece => {
        const eligible = proposals.filter(member => member.piece === piece);
        if (!eligible.length) {
          if (proposals.some(member => member.piece.schemeId === piece.schemeId))
            routingOffsetPolyline(piece.edges, { alignRisers:piece.alignRisers, onBendProblem: problem => bendProblems.push({ ...problem, schemeId: piece.schemeId }) });
          return piece;
        }
        const find = bend => eligible.find(member => member.bendIndex === bend.index);
        const points = routingOffsetPolyline(piece.edges, {
          alignRisers: piece.alignRisers,
          desiredRadiusAt: bend => find(bend)?.radiusMm,
          onBend: bend => {
            const member = find(bend);
            if (!member) return;
            matched.set(member, (matched.get(member) || 0) + 1);
            if (Math.abs(bend.radiusMm - member.radiusMm) > 1e-4) failed.add(member.group);
          },
          onBendProblem: problem => bendProblems.push({ ...problem, schemeId: piece.schemeId }),
        });
        return { ...piece, points };
      });
      for (const member of proposals) if (matched.get(member) !== 1) failed.add(member.group);
      const points = pieces.flatMap(piece => piece.points);
      const lengthMm = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x,
        point.y - points[index].y, point.z - points[index].z), 0);
      result.set(id, { ...old, pieces, points, lengthMm, bendProblems });
    }
    if (!failed.size) return finish(result);
    for (const group of failed) for (const member of group.members)
      record(member.cableId, { reason: 'adjacentBends', schemeId: group.schemeId, pointMm: member.pointMm, requiredMm: member.radiusMm });
    groups = groups.filter(group => !failed.has(group));
  }
  return finish(new Map(paths));
}

const routingPreviewBendCache = new WeakMap();
/** Не утверждённые места, где показанный изгиб меньше заданного радиуса. */
export function routingPreviewBendProblems(project, geometry, auto = true) {
  const paths = routingLaidCablePaths(project, geometry, { auto });
  const cached = routingPreviewBendCache.get(paths);
  if (cached?.geometry === geometry) return cached.issues;
  const issues = [];
  for (const [cableId, path] of paths) {
    if (!auto && !path.laid) continue;
    for (const [index, problem] of (path.bundleBendProblems || []).entries()) {
      issues.push({ key: "routing:previewBundleBend:" + cableId + ":" + index, code: "previewBundleBend", severity: "incomplete", scope: "routing",
        field: "layout.bendRadiusMm", messageKey: "routing.problems.previewBundleBend", args: {},
        refs: [{ collection: "routingCables", id: cableId }],
        target: { selection: { kind: "cable", id: cableId }, cableId, schemeId: problem.schemeId, field: "layout.bendRadiusMm" },
        evidence: { ...problem } });
    }
    for (const [index, problem] of path.bendProblems.entries()) {
      issues.push({ key: "routing:previewBend:" + cableId + ":" + index, code: "previewBend", severity: "incomplete", scope: "routing",
        field: "layout.bendRadiusMm", messageKey: "routing.problems.previewBend", args: {},
        refs: [{ collection: "routingCables", id: cableId }],
        target: { selection: { kind: "cable", id: cableId }, cableId, schemeId: problem.schemeId, field: "layout.bendRadiusMm" },
        evidence: { schemeId: problem.schemeId, pointMm: problem.point, requiredMm: problem.requiredMm, drawnMm: problem.drawnMm,
          ...(problem.deficitMm > 0 ? { deficitMm: problem.deficitMm } : {}) } });
    }
  }
  routingPreviewBendCache.set(paths, { geometry, issues });
  return issues;
}

const routingPreviewRiserCache = new WeakMap();
/** Пересечения чужих горизонтальных линий с предложенными подъёмами.
 * Это проверка изображения по доступным диаметрам, а не приёмка монтажа. */
export function routingPreviewRiserProblems(project, geometry) {
  const cached = routingPreviewRiserCache.get(project);
  if (cached?.geometry === geometry) return cached.issues;
  const paths = routingLaidCablePaths(project, geometry, { auto: true });
  const exits = routingPreviewCabinetExits(project, geometry).exits;
  const cables = new Map((project.routingCables || []).map(cable => [cable.id, cable]));
  const systems = new Map((project.routingLines || []).map(line => [line.id, line.system]));
  const savedSegments = new Map((project.routingSegments || []).map(segment => [segment.id, segment]));
  const risers = [], spans = [];
  for (const [id, path] of paths) {
    const diameter = routingCableLayoutInfo(cables.get(id)).diameterMm;
    for (const piece of path.pieces) {
      if (piece.schemeId !== piece.toSchemeId) continue;
      const points = piece.points || [];
      if (exits.has(id) && piece === path.pieces[0] && points.length > 1) {
        const start = points[0]; let end = start;
        for (const point of points.slice(1)) {
          if (Math.hypot(point.x - start.x, point.y - start.y) > 1e-6 || point.z < end.z - 1e-6) break;
          end = point;
        }
        if (Number.isFinite(start.z) && Number.isFinite(end.z) && end.z > start.z + 1e-6) {
          const cable = cables.get(id), walk = cable?.walk?.slice(0, exits.get(id).planarIndex) || [];
          const methods = walk.map(step => savedSegments.get(step.segmentId)?.installationProfileSnapshot?.data?.method || null);
          risers.push({ id, diameter, schemeId: piece.schemeId, start, end,
            systems: [...new Set((cable?.roles || []).map(role => systems.get(role.lineId)).filter(Boolean))],
            methods: methods.every(Boolean) ? methods : [] });
        }
      }
      if (!(diameter > 0)) continue;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        if (!Number.isFinite(a.z) || !Number.isFinite(b.z) || Math.abs(a.z - b.z) > 1e-6 || Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
        spans.push({ id, diameter, schemeId: piece.schemeId, a, b });
      }
    }
  }
  const issues = [], seen = new Map();
  // Расстояние систем относится к осям и может быть значительно больше
  // физических диаметров. Это проверка предложенного положения, а не
  // подтверждение способа прокладки или отмена локальных решений.
  for (let i = 0; i < risers.length; i++) for (let j = i + 1; j < risers.length; j++) {
    const a = risers[i], b = risers[j];
    if (a.schemeId !== b.schemeId || !a.systems.length || !b.systems.length) continue;
    const low = Math.max(a.start.z, b.start.z), high = Math.min(a.end.z, b.end.z);
    if (high <= low + 1e-6) continue;
    const methods = a.methods.length && b.methods.length ? [...a.methods, ...b.methods] : [];
    const rule = routingSeparationBetween(project, a.systems, b.systems, { methods });
    const distance = Math.hypot(a.start.x - b.start.x, a.start.y - b.start.y), limit = rule.distanceMm;
    if (rule.contextMissing) {
      const context = rule.pairs.find(pair => pair.origin === 'context');
      const keys = new Set(rule.pairs.map(pair => [...pair.systems].sort().join('/')));
      const configured = Array.isArray(project.routingSettings?.separationRules) ? project.routingSettings.separationRules : [];
      const possible = Math.max(0, project.routingSettings?.systemDistanceMm || 0,
        ...configured.filter(item => Array.isArray(item?.systems) && keys.has([...item.systems].sort().join('/'))).map(item => item.distanceMm || 0));
      if (distance < possible - 1e-6) issues.push({
        key: 'routing:previewSeparationContext:' + [a.id, b.id].sort().join(':'), code: 'previewSeparationContext', severity: 'incomplete', scope: 'routing',
        field: 'walk', messageKey: 'routing.problems.previewSeparationContext', args: {},
        refs: [{ collection: 'routingCables', id: a.id }, { collection: 'routingCables', id: b.id }],
        target: { selection: { kind: 'cable', id: a.id }, cableId: a.id, schemeId: a.schemeId, field: 'walk' },
        evidence: { schemeId: a.schemeId, pointMm: { x: (a.start.x + b.start.x) / 2, y: (a.start.y + b.start.y) / 2, z: (low + high) / 2 },
          distanceMm: distance, kind: 'parallel', parallelLengthMm: high - low, requiredMethod: context?.requiredMethod,
          rule: 'separationRules:' + context.systems.join('/'), source: context.source || null,
          sourceHidden: context.sourceHidden === true, ruleStatus: context.status || null } });
      continue;
    }
    if (!Number.isFinite(limit) || limit <= 0 || distance >= limit - 1e-6) continue;
    const governing = rule.pairs.find(pair => pair.distanceMm === limit);
    issues.push({ key: 'routing:previewSeparation:' + [a.id, b.id].sort().join(':'), code: 'previewSeparation', severity: 'incomplete', scope: 'routing',
      field: 'walk', messageKey: 'routing.problems.previewSeparation', args: {},
      refs: [{ collection: 'routingCables', id: a.id }, { collection: 'routingCables', id: b.id }],
      target: { selection: { kind: 'cable', id: a.id }, cableId: a.id, schemeId: a.schemeId, field: 'walk' },
      evidence: { schemeId: a.schemeId, pointMm: { x: (a.start.x + b.start.x) / 2, y: (a.start.y + b.start.y) / 2, z: (low + high) / 2 },
        distanceMm: distance, limitMm: limit, kind: 'parallel', parallelLengthMm: high - low,
        rule: governing?.origin === 'explicit' ? 'separationRules:' + governing.systems.join('/') : 'routingSettings.systemDistanceMm',
        source: governing?.source || null, sourceHidden: governing?.sourceHidden === true,
        ruleStatus: governing?.origin === 'explicit' ? governing.status || null : 'owner',
        cableDiametersMm: [a.diameter, b.diameter] } });
  }
  for (const riser of risers) for (const span of spans) {
    if (!(riser.diameter > 0)) continue;
    if (riser.id === span.id || riser.schemeId !== span.schemeId) continue;
    const height = Math.max(riser.start.z, Math.min(riser.end.z, span.a.z));
    const limit = (riser.diameter + span.diameter) / 2;
    if (Math.abs(span.a.z - height) >= limit - 1e-6) continue;
    const dx = span.b.x - span.a.x, dy = span.b.y - span.a.y;
    const t = Math.max(0, Math.min(1, ((riser.start.x - span.a.x) * dx + (riser.start.y - span.a.y) * dy) / (dx * dx + dy * dy)));
    const distance = Math.hypot(riser.start.x - span.a.x - t * dx, riser.start.y - span.a.y - t * dy, span.a.z - height);
    if (distance >= limit - 1e-6) continue;
    const key = [riser.id, span.id, span.schemeId, Math.round(span.a.z * 10) / 10].join(':');
    const previous = seen.get(key);
    if (previous) {
      if (distance < previous.evidence.axisDistanceMm) {
        previous.evidence.axisDistanceMm = distance;
        previous.evidence.pointMm.z = height;
      }
      continue;
    }
    const issue = { key: 'routing:previewRiser:' + key, code: 'previewRiser', severity: 'incomplete', scope: 'routing',
      field: 'walk', messageKey: 'routing.problems.previewRiser', args: {},
      refs: [{ collection: 'routingCables', id: riser.id }, { collection: 'routingCables', id: span.id }],
      target: { selection: { kind: 'cable', id: riser.id }, cableId: riser.id, schemeId: span.schemeId, field: 'walk' },
      evidence: { schemeId: span.schemeId, pointMm: { x: riser.start.x, y: riser.start.y, z: height },
        axisDistanceMm: distance, touchingDistanceMm: limit, cableDiametersMm: [riser.diameter, span.diameter] } };
    issues.push(issue); seen.set(key, issue);
  }
  routingPreviewRiserCache.set(project, { geometry, issues });
  return issues;
}

// Один физический ряд: в новом ряду смещения вновь считались бы от нуля.
// Внутри ряда идут соседние группы систем, а внутри них — пучки источников.
// У нескольких ролей один физический кабель. Без роли систему не угадываем.
function routingBandCompare(cables, lineSystems, saved = null) {
  const groups = new Map();
  const systemCounts = new Map();
  const sourceCounts = new Map();
  const savedSystems = new Set();
  const savedSources = new Set();
  for (const cable of cables) {
    const systems = [...new Set((cable.roles || []).map(role => lineSystems.get(role.lineId)).filter(Boolean))].sort();
    const system = systems.join("/"), source = cable.from?.nodeId || "";
    const rank = system === "power" ? 0 : systems.includes("power") ? 1 : system ? 2 : 3;
    groups.set(cable.id, { system, source, rank });
    systemCounts.set(system, (systemCounts.get(system) || 0) + 1);
    sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
    if (saved?.has(cable.id)) {
      if (system) savedSystems.add(system);
      if (source) savedSources.add(source);
    }
  }
  return (a, b) => {
    const left = groups.get(a), right = groups.get(b);
    if (left.system !== right.system) {
      return Number(savedSystems.has(right.system)) - Number(savedSystems.has(left.system)) ||
        left.rank - right.rank || systemCounts.get(right.system) - systemCounts.get(left.system) ||
        left.system.localeCompare(right.system, "ru");
    }
    if (left.source === right.source) return 0;
    if (!left.source || !right.source) return left.source ? -1 : 1;
    return Number(savedSources.has(right.source)) - Number(savedSources.has(left.source)) ||
      sourceCounts.get(right.source) - sourceCounts.get(left.source) ||
      left.source.localeCompare(right.source, "ru", { numeric: true });
  };
}

/** Предложение порядка кабелей в полосе от щита. Кабели группируются по
 * стороне ухода с участка: уходящие направо — справа, налево — слева,
 * продолжающие прямо и заканчивающиеся на оси — по центру. Так отвод не
 * пересекает соседей, а пучок у щита уже стоит в порядке будущих поворотов.
 * Внутри стороны порядок — по остатку пути. Предложение можно править. */
export function routingLayoutOrderProposal(project, segmentId, geometry = null) {
  const segment = (project.routingSegments || []).find(row => row.id === segmentId);
  if (!segment) return null;
  const cables = (project.routingCables || []).filter(cable => (cable.walk || []).some(step => step.segmentId === segmentId));
  if (!cables.length) return null;
  const segmentById = new Map((geometry?.segments || []).map(row => [row.id, row]));
  const nodesById = new Map((project.routingNodes || []).map(row => [row.id, row]));
  const lengthOf = id => {
    const known = segmentById.get(id)?.lengthMm;
    return Number.isFinite(known) ? known : 0;
  };
  const turnOf = cable => {
    const walk = cable.walk || [];
    const index = walk.findIndex(step => step.segmentId === segmentId);
    if (index < 0) return { turn: "straight", remainingMm: 0 };
    const current = segmentById.get(walk[index].segmentId);
    const currentPoints = current?.points?.length ? (walk[index].reverse ? [...current.points].reverse() : current.points) : [];
    const a = currentPoints.at(-2) || currentPoints[0];
    const b = currentPoints.at(-1);
    const dirIn = a && b ? { x: b.x - a.x, y: b.y - a.y } : null;
    const remainingMm = walk.slice(index + 1).reduce((sum, step) => sum + lengthOf(step.segmentId), 0);
    let dirOut = null;
    if (index === walk.length - 1) {
      // Кабель заканчивается на участке: сторона — по его конечной точке.
      const end = nodesById.get(cable.to?.nodeId);
      const endPoint = end?.position;
      if (endPoint && b) dirOut = { x: endPoint.xMm - b.x, y: endPoint.yMm - b.y };
    } else {
      // Общая прямая может состоять из нескольких участков. Место у края
      // нужно занять до ответвления. Через смену высоты порядок не переносим.
      for (let i = index + 1; dirIn && i < walk.length; i++) {
        const points = segmentById.get(walk[i].segmentId)?.points;
        if (!points || points.length < 2) break;
        const start = walk[i].reverse ? points.at(-1) : points[0];
        const end = walk[i].reverse ? points.at(-2) : points[1];
        dirOut = { x: end.x - start.x, y: end.y - start.y };
        const dot = dirIn.x * dirOut.x + dirIn.y * dirOut.y;
        const cross = dirIn.x * dirOut.y - dirIn.y * dirOut.x;
        if (dot <= 0 || Math.abs(cross) > 1e-6 * dot || start.z !== end.z) break;
      }
    }
    if (!dirIn || !dirOut) return { turn: "straight", remainingMm };
    const lenIn = Math.hypot(dirIn.x, dirIn.y);
    const lenOut = Math.hypot(dirOut.x, dirOut.y);
    // Сторона полосы определяется направлением записанной оси участка.
    const sign = walk[index].reverse ? -1 : 1;
    const sine = lenIn && lenOut ? sign * (dirIn.x * dirOut.y - dirIn.y * dirOut.x) / (lenIn * lenOut) : 0;
    // Порог 10°: меньшие изломы — та же сторона, пучок от них не пересекается.
    const turn = sine > 0.17 ? "left" : sine < -0.17 ? "right" : "straight";
    return { turn, remainingMm };
  };
  const exits = cables.map(cable => ({
    cableId: cable.id,
    label: String(cable.label || cable.id),
    ...turnOf(cable),
    ends: (cable.walk || []).findIndex(step => step.segmentId === segmentId) === (cable.walk || []).length - 1,
  }));
  // Прямые — по центру, направо и налево — по своим сторонам пучка.
  const rank = turn => turn === "straight" ? 1 : turn === "right" ? 0 : 2;
  const compare = routingBandCompare(cables, new Map((project.routingLines || []).map(line => [line.id, line.system])));
  exits.sort((left, right) => compare(left.cableId, right.cableId)
    || rank(left.turn) - rank(right.turn)
    || right.remainingMm - left.remainingMm
    || left.label.localeCompare(right.label, "ru")
    || left.cableId.localeCompare(right.cableId, "ru", { numeric: true }));
  const neighbors = [...new Set([segment.fromNodeId, segment.toNodeId].flatMap(nodeId =>
    (project.routingSegments || []).filter(row => row.id !== segmentId && (row.fromNodeId === nodeId || row.toNodeId === nodeId)).map(row => row.id)))];
  return { segmentId, order: exits.map(row => row.cableId), rows: [exits.map(row => row.cableId)], exits, neighbors };
}

// Диаметр для показа, когда паспорт и тип неизвестны: кабель всё равно должен
// занять своё место в полосе, а не идти по общей оси и сходиться в точку на
// углах. Догадка называется в проверке «диаметр не задан» и не выдаётся за
// паспорт; расчёт длины от неё не зависит.
const ROUTING_GUESS_DIAMETER_MM = 8;
const ROUTING_AUTO_GAP_MM = 5;

// Смещения соседей на повороте сравнимы только в направлении движения.
// У обратной оси и у правого ряда знак нормали меняется. Если отсортировать
// участки независимо, два одинаковых списка могут дать скрещённые дуги.
function routingContinueBendOrder(project, byId, placements) {
  // Участки одной прямой делят offsets. Коридоры с заданной раскладкой
  // служат опорами, но никогда не меняются, в том числе при двух опорах.
  const fixed = new Set(), neighbors = new Map();
  for (const segment of project.routingSegments || []) {
    const row = placements.get(segment.id)?.offsets;
    if (row && (segment.layout || segment.locked)) fixed.add(row);
  }
  const link = (a, b, sign, id) => {
    if (!neighbors.has(a)) neighbors.set(a, new Map());
    const links = neighbors.get(a);
    if (!links.has(b)) links.set(b, { sign, ids: new Set() });
    const connection = links.get(b);
    if (connection.sign !== sign) connection.sign = 0;
    connection.ids.add(id);
  };
  const sign = (place, step) => (place.side === 'right' ? -1 : 1) * (step.reverse ? -1 : 1);
  for (const cable of project.routingCables || []) {
    const steps = cable.walk || [];
    for (let i = 1; i < steps.length; i++) {
      const first = steps[i - 1], second = steps[i];
      const a = placements.get(first.segmentId), b = placements.get(second.segmentId);
      if (!a || !b || a.offsets === b.offsets || Math.min(a.offsets.size, b.offsets.size) < 2 ||
          fixed.has(a.offsets) && fixed.has(b.offsets)) continue;
      const left = byId.get(first.segmentId), right = byId.get(second.segmentId);
      if (left.schemeId !== right.schemeId || left.schemeId !== left.toSchemeId || right.schemeId !== right.toSchemeId) continue;
      const start = first.reverse ? left.points[1] : left.points.at(-2);
      const end = second.reverse ? right.points.at(-2) : right.points[1];
      const u = first.reverse ? left.points[0] : left.points.at(-1);
      const v = second.reverse ? right.points.at(-1) : right.points[0];
      if (!Number.isFinite(u.z) || u.z !== v.z || start.z !== u.z || end.z !== u.z ||
          Math.hypot(u.x - v.x, u.y - v.y) > 1e-6) continue;
      const dx = u.x - start.x, dy = u.y - start.y, ex = end.x - v.x, ey = end.y - v.y;
      const scale = Math.hypot(dx, dy) * Math.hypot(ex, ey);
      if (scale < 1e-6 || Math.abs(dx * ex + dy * ey) > 1e-6 * scale) continue;
      const orientation = sign(a, first) * sign(b, second);
      link(a.offsets, b.offsets, orientation, cable.id);
      link(b.offsets, a.offsets, orientation, cable.id);
    }
  }
  // Распространяем порядок от сохранённых рядов, затем от самых широких
  // пучков. В замкнутой трассе уже обработанный ряд не меняется повторно.
  const seen = new Set(fixed);
  const assigned = new Map();
  const queue = [...fixed];
  const propagate = () => {
    for (const source of queue) {
      seen.add(source);
      for (const [target, {sign, ids}] of neighbors.get(source) || []) {
        if (seen.has(target) || !sign || ids.size < 2) continue;
        const shared = [...ids];
        // В один коридор могут повернуть две независимые группы. Пока
        // порядок не передан дальше, каждой оставляем её места в ряду.
        const placed = assigned.get(target);
        if (shared.some(id => placed?.has(id) || !source.has(id) || !target.has(id) ||
            source.get(id).row !== source.get(shared[0]).row)) continue;
        shared.sort((a, b) => sign * (source.get(a).offsetMm - source.get(b).offsetMm));
        const order = [...target.keys()].sort((a, b) => target.get(a).offsetMm - target.get(b).offsetMm);
        let index = 0, at = 0;
        for (const current of order) {
          const id = ids.has(current) ? shared[index++] : current;
          const place = target.get(id);
          target.set(id, {...place, offsetMm: at + place.diameterMm / 2});
          at += place.diameterMm + ROUTING_AUTO_GAP_MM;
        }
        if (!placed) {
          assigned.set(target, new Set(ids));
          queue.push(target);
        } else {
          for (const id of shared) placed.add(id);
        }
      }
    }
    queue.length = 0;
  };
  propagate();
  for (const row of [...neighbors.keys()].sort((a, b) => b.size-a.size)) {
    if (seen.has(row)) continue;
    queue.push(row);
    propagate();
  }
}

const routingChainCache = new WeakMap();
/** Места кабелей, общие для прямого коридора: соседние коллинеарные участки
 * получают один порядок и одно смещение. Иначе на каждом стыке кабель менял
 * бы место в пучке и рисовал зигзаг, хотя коридор прямой. */
export function routingChainPlacements(project, geometry) {
  let byGeometry = routingChainCache.get(project);
  if (!byGeometry) { byGeometry = new WeakMap(); routingChainCache.set(project, byGeometry); }
  if (byGeometry.has(geometry)) return byGeometry.get(geometry);
  const segments = geometry.segments || [];
  const byId = new Map(segments.map(segment => [segment.id, segment]));
  const directionOf = segment => {
    const points = segment.points;
    if (!points || points.length < 2) return null;
    const from = points[0], to = points[points.length - 1];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    return length > 1e-6 ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length } : null;
  };
  const sameElevation = (first, second, direction) => {
    const projection = point => point.x * direction.x + point.y * direction.y;
    const profile = segment => {
      const points = segment.points, start = points[0], end = points.at(-1);
      if (!points.every(point => Number.isFinite(point.z))) return null;
      const a = projection(start), b = projection(end), span = b - a;
      if (Math.abs(span) < 1e-6) return null;
      const slope = (end.z - start.z) / span;
      if (points.some(point => Math.abs(point.z - (start.z + slope * (projection(point) - a))) > 1)) return null;
      return { a, b, z: start.z, slope };
    };
    const a = profile(first), b = profile(second);
    if (!a || !b || Math.abs(a.slope - b.slope) > 1e-6) return false;
    const position = (Math.max(Math.min(a.a, a.b), Math.min(b.a, b.b)) + Math.min(Math.max(a.a, a.b), Math.max(b.a, b.b))) / 2;
    return Math.abs(a.z + a.slope * (position - a.a) - b.z - b.slope * (position - b.a)) <= 1;
  };
  const cableIdsOf = new Map();
  for (const cable of project.routingCables || []) for (const step of cable.walk || []) {
    if (!cableIdsOf.has(step.segmentId)) cableIdsOf.set(step.segmentId, new Set());
    cableIdsOf.get(step.segmentId).add(cable.id);
  }
  const cableById = new Map((project.routingCables || []).map(cable => [cable.id, cable]));
  const lineSystems = new Map((project.routingLines || []).map(line => [line.id, line.system]));
  const placements = new Map();
  const chained = new Set();
  for (const seed of segments) {
    if (chained.has(seed.id) || !cableIdsOf.get(seed.id)?.size) continue;
    const direction = directionOf(seed);
    if (!direction) continue;
    const chain = [seed.id];
    const inChain = new Set(chain);
    let grown = true;
    while (grown) {
      grown = false;
      for (const id of [...chain]) {
        const segment = byId.get(id);
        const dir = directionOf(segment);
        if (!dir) continue;
        const from = segment.points[0], to = segment.points[segment.points.length - 1];
        const project = point => point.x * dir.x + point.y * dir.y;
        const low = Math.min(project(from), project(to));
        const high = Math.max(project(from), project(to));
        for (const other of segments) {
          if (inChain.has(other.id) || other.schemeId !== segment.schemeId || !other.points?.length) continue;
          const otherDir = directionOf(other);
          // Коридор — одна физическая линия: участки могут не стыковаться
          // концами, а лежать на ней внахлёст (по одному кабелю на участок).
          // Такие куски обязаны делить один порядок мест, иначе на двери
          // пучки перекрещиваются.
          if (!otherDir || Math.abs(dir.x * otherDir.x + dir.y * otherDir.y) < 0.9995) continue;
          const lineDistance = point => Math.abs((point.x - from.x) * dir.y - (point.y - from.y) * dir.x);
          if (lineDistance(other.points[0]) > 1 || lineDistance(other.points[other.points.length - 1]) > 1) continue;
          if (!sameElevation(segment, other, dir)) continue;
          const otherLow = Math.min(project(other.points[0]), project(other.points[other.points.length - 1]));
          const otherHigh = Math.max(project(other.points[0]), project(other.points[other.points.length - 1]));
          // Стык концами — прежний прямой коридор; нахлёст — та же линия,
          // разложенная по кабелям на несколько участков. Годятся оба.
          const continues = (segment.toNodeId === other.fromNodeId) || (segment.fromNodeId === other.toNodeId);
          if (!continues && Math.min(high, otherHigh) - Math.max(low, otherLow) <= 1) continue;
          inChain.add(other.id); chain.push(other.id); grown = true;
        }
      }
    }
    for (const id of chain) chained.add(id);
    const union = [...new Set(chain.flatMap(id => [...(cableIdsOf.get(id) || [])]))];
    if (!union.length) continue;
    // Сохранённая раскладка задаёт порядок всего коридора: соседние участки
    // без своей раскладки продолжают её места, а не начинают счёт заново —
    // иначе на двери пучок перекрещивается.
    const saved = chain.map(id => routingSegmentLayout(project, id)).filter(layout => layout?.configured && layout.offsets?.size)
      .sort((a, b) => b.offsets.size - a.offsets.size)[0] || null;
    let offsets = new Map();
    const unknown = [];
    let side = "left";
    let normalDirection = direction;
    let at = 0;
    if (saved) {
      side = saved.side === "right" ? "right" : "left";
      normalDirection = directionOf(byId.get(saved.segmentId)) || direction;
      for (const [id, place] of saved.offsets) if (union.includes(id)) {
        offsets.set(id, { ...place });
        if (place.guessed) unknown.push(id);
      }
      at = Math.max(0, ...[...offsets.values()].map(place => place.offsetMm + place.diameterMm / 2)) + ROUTING_AUTO_GAP_MM;
    }
    const order = saved
      ? [...union.filter(id => !offsets.has(id)).sort((a, b) => String(a).localeCompare(String(b), "ru", { numeric: true }))]
      : (() => {
          const representative = chain.map(id => ({ id, count: cableIdsOf.get(id)?.size || 0 })).sort((a, b) => b.count - a.count)[0].id;
          normalDirection = directionOf(byId.get(representative)) || direction;
          const proposal = routingLayoutOrderProposal(project, representative, geometry);
          const base = (proposal?.order || []).filter(id => union.includes(id));
          return [...base, ...union.filter(id => !base.includes(id)).sort((a, b) => String(a).localeCompare(String(b), "ru", { numeric: true }))];
        })();
    // В коридор могут входить и кабели вне выбранного участка. Объединяем
    // их с группами предложения, сохраняя порядок отводов и ручные места.
    order.sort(routingBandCompare(union.map(id => cableById.get(id)), lineSystems, offsets));
    for (const id of order) {
      const info = routingCableLayoutInfo(cableById.get(id));
      const diameter = Number.isFinite(info.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
      if (!Number.isFinite(info.diameterMm)) unknown.push(id);
      offsets.set(id, { row: 0, offsetMm: at + diameter / 2, diameterMm: diameter, guessed: !Number.isFinite(info.diameterMm) });
      at += diameter + ROUTING_AUTO_GAP_MM;
    }
    for (const id of chain) {
      // side задан относительно сохранённой оси представителя. Обратная
      // запись соседней оси не должна переносить кабель через весь пучок.
      const axis = directionOf(byId.get(id));
      const opposite = axis && normalDirection.x * axis.x + normalDirection.y * axis.y < 0;
      const localSide = opposite ? (side === "left" ? "right" : "left") : side;
      placements.set(id, { offsets, unknown, side: localSide });
    }
  }
  routingContinueBendOrder(project, byId, placements);
  byGeometry.set(geometry, placements);
  return placements;
}

/** Автоматическая раскладка участка: если инженер ещё не задал свою, кабели
 * раскладываются сами — в порядке от щита, с типовым просветом 5 мм и
 * диаметрами проекта/паспорта/типовыми. Это показ и черновик: сохранённая
 * раскладка всегда главнее, а инженер правит и закрепляет её формой. */
export function routingAutoLayout(project, segmentId, geometry = null) {
  const segment = (project.routingSegments || []).find(row => row.id === segmentId);
  if (!segment) return null;
  if (segment.layout) return routingSegmentLayout(project, segmentId);
  const cables = (project.routingCables || []).filter(cable => (cable.walk || []).some(step => step.segmentId === segmentId));
  if (!cables.length) return null;
  // Прямой коридор раскладывается целиком: место кабеля не меняется на стыках.
  const chain = geometry ? routingChainPlacements(project, geometry).get(segmentId) : null;
  if (chain) {
    // У сохранённого участка может быть несколько рядов. Продолжаем каждый
    // отдельно, ширину считаем по дальнему краю с учётом ручных отступов.
    const placed = cables.map(cable => cable.id).filter(id => chain.offsets.has(id)).sort((a, b) => {
      const left = chain.offsets.get(a), right = chain.offsets.get(b);
      return left.row - right.row || left.offsetMm - right.offsetMm;
    });
    const offsets = new Map(), rows = [], rowWidths = [];
    let previousRow = null;
    for (const id of placed) {
      const place = chain.offsets.get(id);
      if (previousRow !== place.row) {
        rows.push([]);
        rowWidths.push({ width: 0, unknown: [] });
        previousRow = place.row;
      }
      rows.at(-1).push(id);
      const row = rowWidths.at(-1);
      row.width = Math.max(row.width, place.offsetMm + place.diameterMm / 2);
      if (place.guessed) row.unknown.push(id);
      offsets.set(id, { ...place, row: rows.length - 1 });
    }
    const usedWidth = Math.max(0, ...rowWidths.map(row => row.width));
    const unknown = rowWidths.flatMap(row => row.unknown);
    return { segmentId, layout: null, auto: true, rows, rowWidths, usedWidth, availableWidth: null,
      deficitMm: null, offsets, unplaced: [], unknown, configured: false,
      problems: [], side: chain.side || "left", gapMm: ROUTING_AUTO_GAP_MM, heightMm: null };
  }
  const proposal = routingLayoutOrderProposal(project, segmentId, geometry);
  const order = proposal?.order?.length ? proposal.order : cables.map(cable => cable.id).sort();
  const infos = new Map(cables.map(cable => [cable.id, routingCableLayoutInfo(cable)]));
  const gap = ROUTING_AUTO_GAP_MM;
  const placed = [...order];
  const unknown = order.filter(id => !Number.isFinite(infos.get(id)?.diameterMm));
  let at = 0;
  const offsets = new Map();
  for (const id of placed) {
    const info = infos.get(id);
    const diameter = Number.isFinite(info?.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
    offsets.set(id, { row: 0, offsetMm: at + diameter / 2, diameterMm: diameter, guessed: !Number.isFinite(info?.diameterMm) });
    at += diameter + gap;
  }
  const usedWidth = placed.length ? at - gap : 0;
  return { segmentId, layout: null, auto: true, rows: [placed], rowWidths: [{ width: usedWidth, unknown }], usedWidth, availableWidth: null,
    deficitMm: null, offsets, unplaced: [], unknown, configured: false,
    problems: [], side: "left", gapMm: gap, heightMm: null };
}

const routingAutoLayoutCache = new WeakMap();
/** Готовая карта участков для показа: сохранённая раскладка главнее
 * автоматической. Считается один раз на редакцию объекта. */
export function routingAutoLayoutMap(project, geometry = null) {
  let byProject = routingAutoLayoutCache.get(project);
  if (!byProject) { byProject = new Map(); routingAutoLayoutCache.set(project, byProject); }
  const key = geometry || "no-geometry";
  if (!byProject.has(key)) byProject.set(key, new Map((project.routingSegments || []).map(segment => [segment.id, routingAutoLayout(project, segment.id, geometry)])));
  return byProject.get(key);
}

export function routingUnusedSegments(project) {
  const used = new Set((project.routingCables || []).flatMap(c => (c.walk || []).map(step => step.segmentId)));
  return (project.routingSegments || []).filter(s => !used.has(s.id));
}

/** Проверки раскладки для валидатора: только настроенные участки. Старый
 * объект без раскладки не получает сотни «не задано» — его состояние
 * показывается отдельной строкой статуса. */
export function routingLayoutProblems(project) {
  const out = [];
  const unused = new Set(routingUnusedSegments(project));
  for (const segment of project.routingSegments || []) {
    if (!segment.layout || unused.has(segment)) continue;
    const layout = routingSegmentLayout(project, segment.id);
    for (const problem of layout?.problems || []) {
      if (problem.code === "layoutMissing") continue;
      out.push({ ...problem, refs: [{ collection: "routingSegments", id: segment.id }, ...(problem.cableIds || []).map(id => ({ collection: "routingCables", id }))] });
    }
  }
  return out;
}

// Автоматический коридор может резервировать места для кабелей, которые
// уйдут на ответвление. Записываем реальные расстояния, включая такие места.
export function routingLayoutSettings(layout) {
  if (!layout?.auto) return layout?.layout || null;
  const rows = layout.rows.map(row => [...row]);
  let gapMm = layout.gapMm;
  const distances = new Map();
  for (const row of rows) {
    let edge = 0;
    for (const [index, id] of row.entries()) {
      const place = layout.offsets.get(id);
      const distance = place.offsetMm - place.diameterMm / 2 - edge;
      if (distance < -1e-6) return null;
      if (index) gapMm = Math.min(gapMm, Math.max(0, distance));
      distances.set(id, { distance, index });
      edge = place.offsetMm + place.diameterMm / 2;
    }
  }
  const extras = [];
  for (const [id, { distance, index }] of distances) {
    const extra = distance - (index ? gapMm : 0);
    if (extra > 1e-6) extras.push([id, extra]);
  }
  return { rows, gapMm, side: layout.side, ...(extras.length ? { extraBeforeMm: Object.fromEntries(extras) } : {}) };
}

const routingCrossingCache = new WeakMap();

// Отдельная диагностика видимых пересечений. Оцениваем внутренние точки
// прямых, в том числе диагоналей, без общих выводов и стыков дуг.
export function routingPathCrossings(project, paths) {
  if (routingCrossingCache.has(paths)) return routingCrossingCache.get(paths);
  const spans = [], issues = [];
  for (const cable of project.routingCables || []) {
    const ends = [cable.from?.nodeId, cable.to?.nodeId].filter(id => id && id !== "0");
    for (const piece of paths.get(cable.id)?.pieces || []) {
      if (piece.schemeId !== piece.toSchemeId) continue;
      for (let i = 1; i < piece.points.length; i++) {
        const a = piece.points[i - 1], b = piece.points[i];
        const dx = b.x - a.x, dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        if (length < 120 || !Number.isFinite(a.z) || Math.abs(a.z - b.z) > 1e-6) continue;
        spans.push({ id: cable.id, schemeId: piece.schemeId, ends, a, dx, dy, length,
          left: Math.min(a.x, b.x), right: Math.max(a.x, b.x) });
      }
    }
  }
  spans.sort((a, b) => a.left - b.left);
  for (const [i, p] of spans.entries()) {
    for (let j = i + 1; j < spans.length && spans[j].left <= p.right; j++) {
      const q = spans[j];
      if (p.id === q.id || p.schemeId !== q.schemeId || Math.abs(p.a.z - q.a.z) > .001) continue;
      const cross = p.dx * q.dy - p.dy * q.dx;
      if (Math.abs(cross) < 1e-6 || p.ends.some(end => q.ends.includes(end))) continue;
      const dx = q.a.x - p.a.x, dy = q.a.y - p.a.y;
      const t = (dx * q.dy - dy * q.dx) / cross, u = (dx * p.dy - dy * p.dx) / cross;
      if (Math.min(t, 1 - t) * p.length < 50 || Math.min(u, 1 - u) * q.length < 50) continue;
      const pointMm = { x: p.a.x + p.dx * t, y: p.a.y + p.dy * t, z: p.a.z };
      issues.push({
        key: ["routing","layoutCrossing",p.id,q.id,i,j].join(":"), code: "layoutCrossing",
        severity: "incomplete", scope: "routing", field: "walk", messageKey: "routing.problems.layoutCrossing", args: {},
        refs: [p.id, q.id].map(id => ({ collection: "routingCables", id })),
        target: { selection: {kind: "cable", id: p.id}, cableId: p.id, schemeId: p.schemeId, field: "walk" },
        evidence: { pointMm, schemeId: p.schemeId },
      });
    }
  }
  routingCrossingCache.set(paths, issues);
  return issues;
}

const routingPlacementCache = new WeakMap();

// Вариант показа определяет одновременно линии плана, объёма и диагностики.
// Без принятой раскладки длина и координаты остаются на исходной оси.
export function routingPlacementView(project, geometry, mode) {
  const auto = mode !== "saved";
  const computed = routingLaidCablePaths(project, geometry, {auto});
  if (routingPlacementCache.has(computed)) return routingPlacementCache.get(computed);
  const layouts = auto ? routingAutoLayoutMap(project, geometry)
    : new Map((project.routingSegments || []).filter(s => s.layout).map(s => [s.id, routingSegmentLayout(project,s.id)]));
  const paths = new Map();
  for (const [id, path] of computed) paths.set(id, routingVisiblePath(path));
  const view = { layouts, paths };
  routingPlacementCache.set(computed, view);
  return view;
}

function routingVisiblePath(path) {
  if (path.laid) return path;
  const pieces = path.pieces.map(piece => ({ ...piece,
    points: piece.edges.length ? [piece.edges[0][0], ...piece.edges.map(e => e[1])] : [],
  }));
  return { ...path, pieces, points: pieces.flatMap(p => p.points), lengthMm: path.axisLengthMm, axis: true };
}

// На прямой после отвода в ряду остаётся свободное место. Предлагаем
// продолжить соседние полосы в прежнем порядке, без уплотнения у стыка.
// Противоречивый порядок, проход, узкий крепёж или замок требуют ручной правки.
export function routingCorridorChanges(project, geometry, cableId) {
  const cable = project.routingCables.find(c => c.id === cableId);
  if (!cable) return [];
  const spans = new Map(geometry.segments.map(s => [s.id, s]));
  const source = new Map(project.routingSegments.map(s => [s.id, s]));
  const changes = [];
  let chain = [];
  const propose = () => {
    if (chain.length < 2) return;
    const offsets = new Map();
    for (const {layout} of chain) for (const [id, place] of layout.offsets)
      offsets.set(id, Math.max(offsets.get(id) || 0, place.offsetMm));
    const batch = [];
    for (const {segment, layout} of chain) {
      let edge = 0, changed = false;
      const extraBeforeMm = {...segment.layout.extraBeforeMm};
      for (const id of layout.rows[0]) {
        const place = layout.offsets.get(id);
        const center = offsets.get(id);
        const gap = center - place.diameterMm / 2 - edge;
        if (gap < -1e-6) return;
        if (gap > 1e-6) extraBeforeMm[id] = gap;
        else delete extraBeforeMm[id];
        edge = center + place.diameterMm / 2 + layout.gapMm;
        if (Math.abs(center - place.offsetMm) > 1e-6) changed = true;
      }
      const width = edge - layout.gapMm;
      if ([layout.availableWidth, layout.fasteningWidth].some(limit => Number.isFinite(limit) && width > limit + 1e-6)) return;
      if (changed) batch.push({...segment,layout:{...segment.layout,extraBeforeMm}});
    }
    changes.push(...batch);
  };
  const seen = new Set();
  for (const step of cable.walk) {
    const s = spans.get(step.segmentId);
    if (!s || seen.has(s.id)) return [];
    seen.add(s.id);
    const segment = source.get(s.id);
    const layout = segment?.layout && routingSegmentLayout(project, s.id);
    if (!layout || layout.rows.length !== 1 || !layout.offsets.has(cableId) ||
        layout.unplaced.length || layout.unknown.length || segment.locked ||
        (segment.passageId && segment.passageId !== "0") || s.schemeId !== s.toSchemeId ||
        s.points.length !== 2 || Math.abs(s.points[0].z - s.points[1].z) > 1e-6) {
      propose(); chain = []; continue;
    }
    const a = s.points[step.reverse ? 1 : 0], b = s.points[step.reverse ? 0 : 1];
    const length = Math.hypot(b.x-a.x,b.y-a.y);
    if (length < 1e-6) { propose(); chain=[]; continue; }
    const dx = (b.x-a.x)/length, dy = (b.y-a.y)/length;
    const side = (layout.side === "right") !== Boolean(step.reverse);
    const previous = chain.at(-1);
    if (previous && (previous.side !== side || previous.dx * dx + previous.dy * dy < 1-1e-9 ||
        Math.hypot(previous.b.x-a.x,previous.b.y-a.y,previous.b.z-a.z) > 1e-6)) {
      propose(); chain = [];
    }
    chain.push({segment, layout, side, dx, dy, b});
  }
  propose();
  return changes;
}
