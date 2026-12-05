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
 * типового. Типовой называется своим статусом и не выдаётся за паспорт. */
export function routingCableLayoutInfo(cable) {
  const project = Number.isFinite(cable?.layout?.diameterMm) ? { value: cable.layout.diameterMm, source: "project", document: cable.layout.source || null } : null;
  const passport = Number.isFinite(cable?.profileSnapshot?.data?.diameterMm) ? { value: cable.profileSnapshot.data.diameterMm, source: "passport", document: cable.profileSnapshot?.source?.document || null } : null;
  const typical = routingTypicalDiameter(cable);
  const diameter = project || passport || (typical ? { value: typical.value, source: "typical", document: typical.document } : null);
  const bend = Number.isFinite(cable?.layout?.bendRadiusMm)
    ? { value: cable.layout.bendRadiusMm, basis: ROUTING_BEND_BASES.includes(cable.layout.bendBasis) ? cable.layout.bendBasis : "axis", source: "project", document: cable.layout.bendSource || null }
    : null;
  return {
    diameterMm: diameter ? diameter.value : null,
    diameterSource: diameter ? diameter.source : null,
    diameterDocument: diameter ? diameter.document : null,
    bendRadiusMm: bend ? bend.value : null,
    bendBasis: bend ? bend.basis : null,
    bendSource: bend ? bend.source : null,
    bendDocument: bend ? bend.document : null,
  };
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
  const rowWidths = rows.map(row => {
    let width = 0;
    const unknown = [];
    for (const id of row) {
      const info = infos.get(id);
      if (info.diameterMm == null) { unknown.push(id); continue; }
      width += info.diameterMm + (width > 0 ? gap : 0);
    }
    return { width, unknown };
  });
  const usedWidth = rowWidths.length ? Math.max(...rowWidths.map(row => row.width)) : 0;
  const availableWidth = layoutNumber(layout?.widthMm) ? layout.widthMm : null;
  const offsets = new Map();
  for (const row of rows) {
    let at = 0;
    for (const id of row) {
      const info = infos.get(id);
      if (info.diameterMm == null) continue;
      offsets.set(id, { row: rows.indexOf(row), offsetMm: at + info.diameterMm / 2, diameterMm: info.diameterMm });
      at += info.diameterMm + gap;
    }
  }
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
 * (место в пучке): на углу с одинаковым смещением вставляется дуга радиуса
 * |смещение| вокруг вершины — внутренние кабели получают малый радиус,
 * наружные — большой, линия идёт ровно и прослеживается от щита до прибора.
 * Стык с другим смещением (сосед ушёл из полосы) — короткий прямой переход.
 * Вертикальные рёбра (спуск) в плане не смещаются: пучок сходится в штробе. */
export function routingOffsetPolyline(edges, { stepDeg = 10 } = {}) {
  const out = [];
  const xy = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const zOf = point => Number.isFinite(point.z) ? point.z : null;
  let prevEnd = null;
  let prevDir = null;
  let prevOffset = 0;
  let prevBend = 0;
  let prevVertex = null;
  const arc = (vertex, from, toAngle, radiusFrom, radiusTo, z) => {
    const a1 = Math.atan2(from.y - vertex.y, from.x - vertex.x);
    const a2 = toAngle;
    let delta = (a2 - a1 + Math.PI * 2) % (Math.PI * 2);
    const direction = delta <= Math.PI ? 1 : -1;
    if (delta > Math.PI) delta = Math.PI * 2 - delta;
    const steps = Math.max(1, Math.ceil(delta / (stepDeg * Math.PI / 180)));
    for (let i = 1; i <= steps; i += 1) {
      const share = i / steps;
      const angle = a1 + direction * delta * share;
      const radius = radiusFrom + (radiusTo - radiusFrom) * share;
      out.push({ x: vertex.x + radius * Math.cos(angle), y: vertex.y + radius * Math.sin(angle), z });
    }
  };
  for (let edgeIndex = 0; edgeIndex < edges.length; edgeIndex += 1) {
    const [from, to, offsetMm, bendMm = 0] = edges[edgeIndex];
    const length = xy(from, to);
    if (length < 1e-6) {
      // Спуск/подъём по стене: смещение в плане берётся от соседнего
      // горизонтального ребра — пучок на стене идёт тем же ровным рядом, что
      // на потолке, а не сходится в одну точку у щита.
      let dir = prevDir;
      if (!dir) {
        for (let k = edgeIndex + 1; k < edges.length; k += 1) {
          const [nextFrom, nextTo] = edges[k];
          const nextLength = xy(nextFrom, nextTo);
          if (nextLength > 1e-6) { dir = { x: (nextTo.x - nextFrom.x) / nextLength, y: (nextTo.y - nextFrom.y) / nextLength }; break; }
        }
      }
      const nx = dir ? -dir.y : 0, ny = dir ? dir.x : 0;
      const zFrom = zOf(from) ?? prevEnd?.z ?? null;
      const zTo = zOf(to) ?? zFrom;
      const a = { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zFrom };
      const b = { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z: zTo };
      if (!prevEnd) out.push(a);
      else if (xy(prevEnd, a) > 1e-6) out.push(a);
      out.push(b);
      prevEnd = b; prevOffset = offsetMm; prevBend = bendMm; prevVertex = to;
      continue;
    }
    const nx = -(to.y - from.y) / length, ny = (to.x - from.x) / length;
    const z = zOf(to) ?? zOf(from) ?? prevEnd?.z ?? null;
    const a = { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zOf(from) ?? z };
    const b = { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z };
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    if (!prevEnd) {
      out.push(a);
    } else {
      const angle = prevDir ? prevDir.x * dir.y - prevDir.y * dir.x : 0;
      const straight = prevDir && Math.abs(angle) < 1e-9;
      const jump = xy(prevEnd, a);
      // После спуска по стене горизонтального направления ещё нет: дугу
      // вокруг вершины строить не из чего, стык идёт коротким переходом.
      if (prevDir && !straight && jump > 1e-6 && prevVertex) {
        // Поворот: дуга со своим радиусом вокруг вершины. Радиус — не меньше
        // паспортного минимального радиуса изгиба кабеля: дуга не может быть
        // круче, чем кабель способен согнуться. При смене смещения (отвод из
        // пучка) радиус переходит от места в пучке к радиусу изгиба — отвод
        // скругляется спиралью, а не зигзагом 135° + 45°.
        const normalOf = (edgeDir, edgeOffset) => {
          const n = { x: -edgeDir.y, y: edgeDir.x };
          return edgeOffset < 0 ? { x: -n.x, y: -n.y } : n;
        };
        const n1 = normalOf(prevDir, prevOffset);
        const n2 = normalOf(dir, offsetMm);
        arc(prevVertex, prevEnd, Math.atan2(n2.y, n2.x), Math.max(Math.abs(prevOffset), prevBend || 0), Math.max(Math.abs(offsetMm), bendMm || 0), z);
      } else if (jump > 1e-6) {
        // Стык полос разного состава на прямой или конец спуска: короткий переход.
        out.push(a);
      }
    }
    out.push(b);
    prevEnd = b; prevDir = dir; prevOffset = offsetMm; prevBend = bendMm; prevVertex = to;
  }
  return out;
}

/** Индивидуальная ось кабеля по раскладке: каждое ребро смещено на своё место
 * в пучке, углы скруглены дугами радиуса кабеля. Возвращает куски с этажами
 * (для плана и объёма) и полную длину, которую прокладывают. `laid` отличает
 * заданную раскладку от старого проекта с общей осью. */
export function routingLaidCablePath(project, cableId, geometry, options = {}) {
  const cable = (project.routingCables || []).find(row => row.id === cableId);
  if (!cable) return null;
  const segmentById = new Map((geometry.segments || []).map(segment => [segment.id, segment]));
  const layouts = new Map();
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
  let axisLengthMm = 0;
  let laid = false;
  let current = null;
  const bendRadiusMm = routingCableLayoutInfo(cable).bendRadiusMm ?? 0;
  for (const step of cable.walk || []) {
    const segment = segmentById.get(step.segmentId);
    if (!segment?.points?.length) return null;
    const source = step.reverse ? [...segment.points].reverse() : segment.points;
    axisLengthMm += Number.isFinite(segment.lengthMm) ? segment.lengthMm : source.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - source[index].x, point.y - source[index].y, point.z - source[index].z), 0);
    const layout = layoutOf(segment.id);
    const place = layout?.offsets?.get(cable.id);
    const side = layout?.side === "right" ? -1 : 1;
    const offsetMm = place ? side * place.offsetMm : 0;
    if (place) laid = true;
    if (!current) current = { schemeId: step.reverse ? segment.toSchemeId : segment.schemeId, toSchemeId: step.reverse ? segment.schemeId : segment.toSchemeId, edges: [], segmentIds: [] };
    current.segmentIds.push(segment.id);
    for (let i = 1; i < source.length; i += 1) current.edges.push([source[i - 1], source[i], offsetMm, bendRadiusMm]);
    const next = step.reverse ? segment.schemeId : segment.toSchemeId;
    if (next !== current.schemeId || step === cable.walk.at(-1)) {
      pieces.push({ ...current, points: routingOffsetPolyline(current.edges) });
      current = null;
    }
  }
  const points = pieces.flatMap(piece => piece.points);
  const lengthMm = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y, point.z - points[index].z), 0);
  return { points, pieces, lengthMm, axisLengthMm, laid };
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
    for (const cable of project.routingCables || []) {
      const laid = routingLaidCablePath(project, cable.id, geometry, options);
      if (laid) paths.set(cable.id, laid);
    }
    cached.set(key, { geometry, paths });
  }
  return cached.get(key).paths;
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
      const next = segmentById.get(walk[index + 1].segmentId);
      const nextPoints = next?.points?.length ? (walk[index + 1].reverse ? [...next.points].reverse() : next.points) : [];
      const c = nextPoints[1] || nextPoints[0];
      if (b && c) dirOut = { x: c.x - b.x, y: c.y - b.y };
    }
    if (!dirIn || !dirOut) return { turn: "straight", remainingMm };
    const lenIn = Math.hypot(dirIn.x, dirIn.y);
    const lenOut = Math.hypot(dirOut.x, dirOut.y);
    const sine = lenIn && lenOut ? (dirIn.x * dirOut.y - dirIn.y * dirOut.x) / (lenIn * lenOut) : 0;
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
  exits.sort((left, right) => rank(left.turn) - rank(right.turn)
    || right.remainingMm - left.remainingMm
    || left.label.localeCompare(right.label, "ru"));
  const neighbors = [...new Set([segment.fromNodeId, segment.toNodeId].flatMap(nodeId =>
    (project.routingSegments || []).filter(row => row.id !== segmentId && (row.fromNodeId === nodeId || row.toNodeId === nodeId)).map(row => row.id)))];
  return { segmentId, order: exits.map(row => row.cableId), rows: [exits.map(row => row.cableId)], exits, neighbors };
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
  const proposal = routingLayoutOrderProposal(project, segmentId, geometry);
  const order = proposal?.order?.length ? proposal.order : cables.map(cable => cable.id).sort();
  const infos = new Map(cables.map(cable => [cable.id, routingCableLayoutInfo(cable)]));
  const gap = 5;
  const placed = order.filter(id => Number.isFinite(infos.get(id)?.diameterMm));
  const unknown = order.filter(id => !Number.isFinite(infos.get(id)?.diameterMm));
  let at = 0;
  const offsets = new Map();
  for (const id of placed) {
    const diameter = infos.get(id).diameterMm;
    offsets.set(id, { row: 0, offsetMm: at + diameter / 2, diameterMm: diameter });
    at += diameter + gap;
  }
  const usedWidth = placed.length ? at - gap : 0;
  return { segmentId, layout: null, auto: true, rows: [placed], rowWidths: [{ width: usedWidth, unknown }], usedWidth, availableWidth: null,
    deficitMm: null, offsets, unplaced: unknown.map(id => ({ cableId: id, reason: "diameterMissing" })), unknown, configured: false,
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

/** Проверки раскладки для валидатора: только настроенные участки. Старый
 * объект без раскладки не получает сотни «не задано» — его состояние
 * показывается отдельной строкой статуса. */
export function routingLayoutProblems(project) {
  const out = [];
  for (const segment of project.routingSegments || []) {
    if (!segment.layout) continue;
    const layout = routingSegmentLayout(project, segment.id);
    for (const problem of layout?.problems || []) {
      if (problem.code === "layoutMissing") continue;
      out.push({ ...problem, refs: [{ collection: "routingSegments", id: segment.id }, ...(problem.cableIds || []).map(id => ({ collection: "routingCables", id }))] });
    }
  }
  return out;
}
