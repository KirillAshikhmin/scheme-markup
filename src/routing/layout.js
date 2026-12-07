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
  // Диаметр неизвестен — кабель всё равно занимает место по догадке 8 мм,
  // иначе он схлопывается на общую ось и на углах сходится в точку. Догадка
  // не выдаётся за паспорт: замечание «диаметр не задан» остаётся.
  const displayDiameter = info => Number.isFinite(info?.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
  const rowWidths = rows.map(row => {
    let width = 0;
    const unknown = [];
    for (const id of row) {
      const info = infos.get(id);
      if (info.diameterMm == null) unknown.push(id);
      width += displayDiameter(info) + (width > 0 ? gap : 0);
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
      const diameter = displayDiameter(info);
      offsets.set(id, { row: rows.indexOf(row), offsetMm: at + diameter / 2, diameterMm: diameter, guessed: info.diameterMm == null });
      at += diameter + gap;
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

/** Первый вывод из шкафа — вертикально: наклонный первый участок
 * заменяется прямым углом, первая нога идёт вдоль стены шкафа. Остальные
 * участки остаются маршрутом объекта. */
export function routingFirstLegPath(points) {
  const out = [];
  const push = point => {
    const last = out[out.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-6 || Math.abs((point.z ?? 0) - (last.z ?? 0)) > 1e-6) out.push(point);
  };
  if (points.length) out.push(points[0]);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1], to = points[index];
    const dx = to.x - from.x, dy = to.y - from.y;
    if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) { push(to); continue; }
    const elbow = { x: from.x, y: to.y, z: from.z };
    push(elbow);
    push(to);
  }
  return out;
}

/** Подъём к рабочему уровню переносится к началу пути: кабель выходит из
 * шкафа вертикально по его стене, а не боком. Старый вывод до подъёма
 * выбрасывается — иначе после переноса он стал бы заворотом назад, — а
 * маршрут продолжается от точки подъёма: если начало лежит на продолжении,
 * оно и становится его началом, иначе маршрут подходит прямым углом. */
export function routingRiseAtStart(points) {
  if (!Array.isArray(points) || points.length < 2) return points;
  const start = points[0];
  if (!Number.isFinite(start.z)) return points;
  const riseAt = points.findIndex((point, index) => index > 0 && Number.isFinite(point.z) && Math.abs(point.z - start.z) > 1e-6);
  if (riseAt < 0 || !(points[riseAt].z > start.z)) return points;
  const level = points[riseAt].z;
  // Начало на продолжении: кабель поднимается в узле и идёт дальше с него,
  // не возвращаясь назад к месту прежнего подъёма.
  const onSegment = (a, b, point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(length > 1e-6)) return Math.hypot(point.x - a.x, point.y - a.y) < 0.5;
    const cross = ((point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x)) / length;
    if (Math.abs(cross) > 0.5) return false;
    const along = ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length;
    return along >= -0.5 && along <= length + 0.5;
  };
  const rest = points.slice(riseAt);
  let continuation = rest;
  for (let index = 1; index < rest.length; index += 1) {
    if (!onSegment(rest[index - 1], rest[index], start)) continue;
    continuation = [{ ...start, z: level }, ...rest.slice(index)];
    break;
  }
  const out = [];
  const push = point => {
    const last = out[out.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-6 || Math.abs((point.z ?? 0) - (last.z ?? 0)) > 1e-6) out.push(point);
  };
  push({ ...start });
  push({ ...start, z: level });
  if (continuation[0] !== rest[0] || continuation.length !== rest.length) {
    for (const point of continuation) push(point);
  } else {
    // Начало не лежит на продолжении: подходим прямым углом, первой ногой
    // вертикально — так же, как выходит проложенный кабель.
    const first = rest[0];
    push({ x: start.x, y: first.y, z: level });
    for (const point of rest) push(point);
  }
  return out;
}

/** Выход из шкафа: все кабели одного шкафа получают своё место вдоль его
 * ширины и поднимаются к потолку у самого шкафа, а не выходят из одной точки
 * и не расходятся по нему боком. Карта считается один раз на редакцию. */
const routingCabinetFanCache = new WeakMap();
export function routingCabinetFanFor(project, cableId, geometry) {
  if (!geometry || typeof geometry !== "object") return null;
  let fans = routingCabinetFanCache.get(geometry);
  if (!fans) { fans = routingCabinetFans(project, geometry); routingCabinetFanCache.set(geometry, fans); }
  return fans.get(cableId) || null;
}

export function routingCabinetFans(project, geometry) {
  const fans = new Map();
  const units = (project.equipmentUnits || []).filter(unit => unit.kind === "enclosure" && unit.location?.markId != null);
  if (!units.length || !geometry?.segments?.length) return fans;
  const marks = new Map((project.marks || []).map(mark => [mark.id, mark]));
  const objects = new Map((project.schemeObjects || []).map(object => [object.id, object]));
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const segments = new Map(geometry.segments.map(segment => [segment.id, segment]));
  const floors = new Map((geometry.floors || []).map(floor => [floor.schemeId, floor]));
  const unitOfNode = node => node?.host?.markId != null ? units.find(unit => unit.location.markId === node.host.markId) || null : null;
  const starts = new Map();
  for (const cable of project.routingCables || []) {
    const step = cable.walk?.[0];
    if (!step) continue;
    const segment = segments.get(step.segmentId);
    if (!segment?.points?.length) continue;
    const points = step.reverse ? [...segment.points].reverse() : segment.points;
    const node = nodes.get(step.reverse ? segment.toNodeId : segment.fromNodeId);
    const unit = unitOfNode(node);
    if (!unit) continue;
    // Уровень выхода — самый высокий в пути (потолок), а не первый подъём:
    // кабель из шкафа может сначала подняться на слаботочный шкаф.
    let level = -Infinity, cont = null;
    for (const st of cable.walk || []) {
      const sg = segments.get(st.segmentId);
      if (!sg?.points?.length) continue;
      for (const point of sg.points) {
        if (!Number.isFinite(point.z) || point.z <= level) continue;
        level = point.z;
        cont = { x: point.x, y: point.y, z: point.z };
      }
    }
    if (!cont || !(level > points[0].z)) continue;
    if (!starts.has(unit.id)) starts.set(unit.id, []);
    starts.get(unit.id).push({ cable, start: points[0] });
  }
  for (const [unitId, rows] of starts) {
    const unit = units.find(item => item.id === unitId);
    const mark = marks.get(unit.location.markId);
    const object = objects.get(mark?.objectId);
    const floor = floors.get(object?.schemeId || mark?.schemeId || nodes.get(rows[0].cable.from?.nodeId)?.schemeId);
    if (!object || !floor?.originMm || !(object.widthMm > 0) || !(object.depthMm > 0)) continue;
    const angle = ((Number(object.turnDeg) || 0) * Math.PI) / 180;
    const u = { x: Math.cos(angle), y: Math.sin(angle) };
    const v = { x: -Math.sin(angle), y: Math.cos(angle) };
    const center = { x: Number(object.atMm?.x || 0) + floor.originMm.x, y: Number(object.atMm?.y || 0) + floor.originMm.y };
    const inner = Math.max(0, Number(object.widthMm) - 80);
    const maxDiameter = Math.max(8, ...rows.map(row => routingCableLayoutInfo(row.cable).diameterMm || 0));
    const pitch = Math.max(8, Math.min(maxDiameter + 5, rows.length ? inner / rows.length : 12));
    const order = [...rows].sort((a, b) => {
      const ca = contOf(segments, a.cable);
      const cb = contOf(segments, b.cable);
      const pa = (ca.x - center.x) * u.x + (ca.y - center.y) * u.y;
      const pb = (cb.x - center.x) * u.x + (cb.y - center.y) * u.y;
      return pa - pb || String(a.cable.id).localeCompare(String(b.cable.id));
    });
    order.forEach((row, index) => {
      const along = (index - (order.length - 1) / 2) * pitch;
      const depth = (row.start.x - center.x) * v.x + (row.start.y - center.y) * v.y;
      const fanStart = { x: center.x + u.x * along + v.x * depth, y: center.y + u.y * along + v.y * depth, z: row.start.z };
      const base = Math.max(60, Number(object.depthMm) / 2 - depth + 50);
      fans.set(row.cable.id, { start: fanStart, u, v, exitDistance: base, joinDepth: base + index * Math.max(9, pitch) });
    });
  }
  return fans;
}

function contOf(segments, cable) {
  let level = -Infinity, cont = null;
  for (const st of cable.walk || []) {
    const sg = segments.get(st.segmentId);
    if (!sg?.points?.length) continue;
    for (const point of sg.points) if (Number.isFinite(point.z) && point.z > level) { level = point.z; cont = point; }
  }
  return cont || { x: 0, y: 0 };
}

/** Путь выхода из шкафа: вертикальный подъём в своём месте вдоль ширины
 * шкафа, вывод из корпуса и прямой угол к продолжению маршрута. */
export function routingCabinetExitPath(points, fan) {
  if (!Array.isArray(points) || points.length < 2 || !fan) return points;
  let level = -Infinity, riseAt = -1;
  for (let index = 0; index < points.length; index += 1) {
    if (Number.isFinite(points[index].z) && points[index].z > level) { level = points[index].z; riseAt = index; }
  }
  if (riseAt <= 0 || !(level > points[0].z)) return routingRiseAtStart(points);
  const start = { x: fan.start.x, y: fan.start.y, z: points[0].z };
  // Цель — начало первого прямого куска маршрута после подъёма: дуга угла
  // и переход места в пучке остаются позади, и веер не идёт назад по своей
  // же линии. Прямой кусок узнаётся по осям шкафа.
  const axisOf = (a, b, minLength = 0) => {
    const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
    if (length < Math.max(1, minLength)) return null;
    const along = Math.abs(dx * fan.u.x + dy * fan.u.y) / length;
    const across = Math.abs(dx * fan.v.x + dy * fan.v.y) / length;
    return along > 0.98 ? "u" : across > 0.98 ? "v" : null;
  };
  let cont = points[riseAt];
  let contAt = riseAt;
  for (const minLength of [200, 0]) {
    let found = false;
    for (let index = riseAt; index < points.length - 1; index += 1) {
      if (Math.abs((points[index].z ?? 0) - level) > 1e-6) continue;
      if (!axisOf(points[index], points[index + 1], minLength)) continue;
      // Маршрут не должен уходить назад, к тому месту, откуда пришёл веер.
      const vx = points[index].x - start.x, vy = points[index].y - start.y;
      const length = Math.hypot(vx, vy);
      const dx = points[index + 1].x - points[index].x, dy = points[index + 1].y - points[index].y;
      const next = Math.hypot(dx, dy) || 1;
      if (length > 1 && (dx * vx + dy * vy) / (length * next) < -0.2) continue;
      cont = points[index]; contAt = index; found = true; break;
    }
    if (found) break;
  }
  const dx = cont.x - start.x, dy = cont.y - start.y;
  const front = dx * fan.v.x + dy * fan.v.y;
  const along = dx * fan.u.x + dy * fan.u.y;
  const exit = Number.isFinite(fan.joinDepth) ? Math.min(fan.joinDepth, Math.max(front, 0)) : Math.max(front, 0);
  const p = { x: start.x + fan.v.x * exit, y: start.y + fan.v.y * exit, z: level };
  const q = { x: p.x + fan.u.x * along, y: p.y + fan.u.y * along, z: level };
  const out = [];
  const push = point => {
    const last = out[out.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 1e-6 || Math.abs((point.z ?? 0) - (last.z ?? 0)) > 1e-6) out.push(point);
  };
  push({ ...start });
  push({ ...start, z: level });
  push(p);
  push(q);
  push(cont);
  for (let index = contAt + 1; index < points.length; index += 1) push(points[index]);
  return out;
}

/** Смещённая полилиния с дугами на углах. Каждое ребро несёт своё смещение
 * (место в пучке). Кабель идёт по своей линии: на повороте две смещённые
 * линии пересекаются, и угол скругляется дугой радиуса изгиба — кабель не
 * обходит осевую вершину петлёй и не разворачивается назад. Смена места в
 * пучке на прямой — короткий переход. Вертикальные рёбра (спуск) в плане не
 * смещаются: пучок на стене идёт тем же ровным рядом, что и на потолке. */
export function routingOffsetPolyline(edges, { stepDeg = 10 } = {}) {
  const xy = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const zOf = point => Number.isFinite(point.z) ? point.z : null;
  // Радиус скругления — паспортный радиус изгиба кабеля, но не меньше
  // наглядного: тонкая линия без дуги читается как излом. Ограничитель —
  // половина свободного прямого участка до соседнего угла.
  const visualBendMm = 60;
  const joinLimitMm = 4000;
  // Прямые куски одного коридора с общим местом в пучке — одно ребро. Без
  // склейки короткий участок заканчивается раньше, чем кабель доходит до
  // пересечения со своей следующей линией, и путь делает крюк назад.
  const merged = [];
  for (const edge of edges) {
    const [from, to, offsetMm, bendMm = 0] = edge;
    const previous = merged.at(-1);
    if (previous) {
      const [prevFrom, prevTo, prevOffset, prevBend = 0] = previous;
      const prevLength = xy(prevFrom, prevTo);
      const nextLength = xy(from, to);
      if (prevLength > 1e-6 && nextLength > 1e-6 && Math.abs(prevOffset - offsetMm) < 1e-6 && xy(prevTo, from) < 1e-6) {
        const prevDir = { x: (prevTo.x - prevFrom.x) / prevLength, y: (prevTo.y - prevFrom.y) / prevLength };
        const nextDir = { x: (to.x - from.x) / nextLength, y: (to.y - from.y) / nextLength };
        if (prevDir.x * nextDir.x + prevDir.y * nextDir.y > 0.998) {
          merged[merged.length - 1] = [prevFrom, to, prevOffset, Math.max(prevBend, bendMm)];
          continue;
        }
      }
    }
    merged.push([from, to, offsetMm, bendMm]);
  }
  const parts = [];
  let prevDir = null;
  for (let edgeIndex = 0; edgeIndex < merged.length; edgeIndex += 1) {
    const [from, to, offsetMm, bendMm = 0] = merged[edgeIndex];
    const length = xy(from, to);
    if (length < 1e-6) {
      // Спуск/подъём по стене: направление в плане берётся у соседнего
      // горизонтального ребра, смещение — тем же рядом.
      let dir = prevDir;
      if (!dir) {
        for (let next = edgeIndex + 1; next < merged.length; next += 1) {
          const [nextFrom, nextTo] = merged[next];
          const nextLength = xy(nextFrom, nextTo);
          if (nextLength > 1e-6) { dir = { x: (nextTo.x - nextFrom.x) / nextLength, y: (nextTo.y - nextFrom.y) / nextLength }; break; }
        }
      }
      const nx = dir ? -dir.y : 0, ny = dir ? dir.x : 0;
      const previousZ = parts.at(-1)?.b.z;
      const zFrom = zOf(from) ?? previousZ ?? null;
      const zTo = zOf(to) ?? zFrom;
      parts.push({ a: { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zFrom },
        b: { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z: zTo },
        dir: null, bend: bendMm, vertical: true });
      continue;
    }
    const nx = -(to.y - from.y) / length, ny = (to.x - from.x) / length;
    const previousZ = parts.at(-1)?.b.z;
    const z = zOf(to) ?? zOf(from) ?? previousZ ?? null;
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    parts.push({ a: { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zOf(from) ?? z },
      b: { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z },
      dir, bend: bendMm, vertical: false });
    prevDir = dir;
  }
  // Стык смещённых линий: митер — последняя точка предыдущего ребра
  // продлевается до пересечения двух смещённых линий. Кабель проходит угол
  // по своей линии, а не огибает ось. Если пересечение далеко или позади,
  // остаётся короткий прямой переход.
  const points = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (index === 0) { points.push({ ...part.a, bend: part.bend }, { ...part.b, bend: part.bend }); continue; }
    const previous = parts[index - 1];
    const last = points[points.length - 1];
    let mitred = false;
    if (!part.vertical && !previous.vertical && part.dir && previous.dir) {
      const denominator = previous.dir.x * part.dir.y - previous.dir.y * part.dir.x;
      if (Math.abs(denominator) > 1e-9) {
        const qx = part.a.x - previous.a.x;
        const qy = part.a.y - previous.a.y;
        const along = (qx * part.dir.y - qy * part.dir.x) / denominator;
        const at = { x: previous.a.x + previous.dir.x * along, y: previous.a.y + previous.dir.y * along };
        if (Number.isFinite(at.x) && Number.isFinite(at.y) && along > -1e-6 && xy(last, at) <= joinLimitMm) {
          points[points.length - 1] = { x: at.x, y: at.y, z: part.a.z ?? last.z, bend: Math.max(previous.bend || 0, part.bend || 0) };
          mitred = true;
        }
      }
    }
    if (!mitred) {
      // Стык без митера: подходим к линии следующего ребра по нормали к ней.
      // Прямая диагональ через полосу назад заменяется коротким прямым
      // подводом — линии остаются ровными, без пересекающих пучок диагоналей.
      let joined = false;
      if (part.dir) {
        const foot = { x: part.a.x + part.dir.x * ((last.x - part.a.x) * part.dir.x + (last.y - part.a.y) * part.dir.y),
          y: part.a.y + part.dir.y * ((last.x - part.a.x) * part.dir.x + (last.y - part.a.y) * part.dir.y) };
        const along = (foot.x - part.a.x) * part.dir.x + (foot.y - part.a.y) * part.dir.y;
        const laneLength = xy(part.a, part.b);
        if (along >= -1e-6 && along <= laneLength + 1e-6 && xy(last, foot) <= joinLimitMm) {
          if (xy(last, foot) > 1e-6) points.push({ ...foot, z: part.a.z, bend: part.bend });
          points.push({ ...part.b, bend: part.bend });
          joined = true;
        }
      }
      if (!joined) {
        if (xy(last, part.a) > 1e-6) points.push({ ...part.a, bend: part.bend });
        points.push({ ...part.b, bend: part.bend });
      }
    } else {
      points.push({ ...part.b, bend: part.bend });
    }
  }
  // Короткий встречный ход (игла стыка) — не поворот: точка уводит линию
  // на десятки миллиметров и сразу возвращает её. Убираем её, пока не
  // дошли до скругления; длинный разворот оставляем — это маршрут объекта.
  const cleaned = [];
  for (const point of points) {
    while (cleaned.length >= 2) {
      const first = cleaned[cleaned.length - 2], middle = cleaned[cleaned.length - 1];
      const lengthIn = xy(first, middle), lengthOut = xy(middle, point);
      if (lengthIn < 1e-6 || lengthOut < 1e-6) break;
      const inDir = { x: (middle.x - first.x) / lengthIn, y: (middle.y - first.y) / lengthIn };
      const outDir = { x: (point.x - middle.x) / lengthOut, y: (point.y - middle.y) / lengthOut };
      if (inDir.x * outDir.x + inDir.y * outDir.y >= -0.9 || Math.min(lengthIn, lengthOut) >= 250) break;
      cleaned.pop();
    }
    const last = cleaned[cleaned.length - 1];
    if (!last || xy(last, point) > 0.5 || Math.abs((last.z ?? 0) - (point.z ?? 0)) > 0.5) cleaned.push(point);
  }
  // Потолок — только горизонтали и вертикали: диагональный подвод между
  // двумя линиями заменяется прямым углом. Порядок ног выбирается по
  // направлению подхода, чтобы поворот остался один, а не два встречных.
  const orthogonal = [];
  const axisAligned = (a, b) => Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (!orthogonal.length) { orthogonal.push(point); continue; }
    const last = orthogonal[orthogonal.length - 1];
    const dx = point.x - last.x, dy = point.y - last.y;
    if (Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6) {
      // Прямой угол ставим только между осевыми линиями. Если сам маршрут
      // здесь наклонный (диагональный участок объекта), подвод повторяет
      // его направление: иначе на стыке появляются иглы и развороты.
      const previous = points[index - 2] || null;
      const next = points[index + 1] || null;
      const previousAxis = !previous || axisAligned(previous, last);
      const nextAxis = !next || axisAligned(point, next);
      if (previousAxis && nextAxis) {
        const previousHorizontal = previous ? Math.abs(last.y - previous.y) < 1e-6 : Math.abs(dx) >= Math.abs(dy);
        orthogonal.push(previousHorizontal
          ? { x: point.x, y: last.y, z: point.z, bend: point.bend }
          : { x: last.x, y: point.y, z: point.z, bend: point.bend });
      }
    }
    orthogonal.push(point);
  }
  // Прямой угол мог сам создать короткую иглу (маленькая нога подвода).
  // Повторяем чистку уже по ортогональным точкам — тогда на плане не
  // остаётся даже миллиметрового разворота.
  const straight = [];
  for (const point of orthogonal) {
    while (straight.length >= 2) {
      const first = straight[straight.length - 2], middle = straight[straight.length - 1];
      const lengthIn = xy(first, middle), lengthOut = xy(middle, point);
      if (lengthIn < 1e-6 || lengthOut < 1e-6) break;
      const inDir = { x: (middle.x - first.x) / lengthIn, y: (middle.y - first.y) / lengthIn };
      const outDir = { x: (point.x - middle.x) / lengthOut, y: (point.y - middle.y) / lengthOut };
      if (inDir.x * outDir.x + inDir.y * outDir.y >= -0.9 || Math.min(lengthIn, lengthOut) >= 250) break;
      straight.pop();
    }
    const last = straight[straight.length - 1];
    if (!last || xy(last, point) > 0.5 || Math.abs((last.z ?? 0) - (point.z ?? 0)) > 0.5) straight.push(point);
  }
  // Скругление вершин: дуга радиуса изгиба между точками касания на двух
  // сторонах угла. Разворот (180°) дугой не скругляется — там своя петля.
  const rounded = [];
  for (let index = 0; index < straight.length; index += 1) {
    if (index === 0 || index === straight.length - 1) { rounded.push(straight[index]); continue; }
    const previous = straight[index - 1], vertex = straight[index], next = straight[index + 1];
    const lengthIn = xy(previous, vertex);
    const lengthOut = xy(vertex, next);
    if (lengthIn < 1e-6 || lengthOut < 1e-6) { rounded.push(vertex); continue; }
    const inDir = { x: (vertex.x - previous.x) / lengthIn, y: (vertex.y - previous.y) / lengthIn };
    const outDir = { x: (next.x - vertex.x) / lengthOut, y: (next.y - vertex.y) / lengthOut };
    const dot = inDir.x * outDir.x + inDir.y * outDir.y;
    const cross = inDir.x * outDir.y - inDir.y * outDir.x;
    if (dot > 1 - 1e-9 || dot < -0.99 || Math.abs(cross) < 1e-9) { rounded.push(vertex); continue; }
    const turn = Math.acos(Math.max(-1, Math.min(1, dot)));
    const halfTurn = Math.tan(turn / 2);
    let radius = Math.max(vertex.bend || 0, visualBendMm);
    let tangent = radius * halfTurn;
    const limit = 0.45 * Math.min(lengthIn, lengthOut);
    if (tangent > limit) { tangent = limit; radius = tangent / Math.max(halfTurn, 1e-6); }
    if (!(tangent > 0.5) || !(radius > 0.5)) { rounded.push(vertex); continue; }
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
const routingLaidCableCache = new WeakMap();
export function routingLaidCablePath(project, cableId, geometry, options = {}) {
  const cable = (project.routingCables || []).find(row => row.id === cableId);
  if (!cable) return null;
  // Один и тот же путь спрашивают карточка кабеля, расчёт длины и выдача.
  // Геометрия кэшируется на редакцию объекта, поэтому ключ по ней верен;
  // выбор кабеля больше не перестраивает пути соседей.
  const cacheKey = cableId + (options.auto ? "|auto" : "|saved");
  const cacheable = geometry && typeof geometry === "object";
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
  const segmentById = new Map((geometry.segments || []).map(segment => [segment.id, segment]));
  const nodesById = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const unitsById = new Map((project.equipmentUnits || []).map(unit => [unit.id, unit]));
  const unitOfNode = nodeId => {
    const node = nodesById.get(nodeId);
    if (node?.data?.equipmentUnitId != null) return unitsById.get(node.data.equipmentUnitId) || null;
    return (project.equipmentUnits || []).find(unit => unit.location?.routingNodeId === nodeId) || null;
  };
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
  const walk = cable.walk || [];
  for (let walkIndex = 0; walkIndex < walk.length; walkIndex += 1) {
    const step = walk[walkIndex];
    const segment = segmentById.get(step.segmentId);
    if (!segment?.points?.length) return remember(null);
    const raw = step.reverse ? [...segment.points].reverse() : segment.points;
    // Первый вывод из шкафа — вертикально вдоль его стены.
    const source = walkIndex === 0 ? routingFirstLegPath(raw) : raw;
    axisLengthMm += source.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - source[index].x, point.y - source[index].y, point.z - source[index].z), 0);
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
    const firstPlanarLength = source.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - source[index].x, point.y - source[index].y), 0);
    if (walkIndex === 0 && place && walk.length > 1) offsetMm = 0;
    // Короткий участок не вмещает своё место в пучке: смещение на нём
    // заставило бы кабель вернуться назад. Он проходит стык по оси, а место
    // занимает на длинном участке.
    if (firstPlanarLength > 0 && firstPlanarLength < Math.abs(offsetMm)) offsetMm = 0;
    if (place) laid = true;
    if (!current) current = { schemeId: step.reverse ? segment.toSchemeId : segment.schemeId, toSchemeId: step.reverse ? segment.schemeId : segment.toSchemeId, edges: [], segmentIds: [] };
    current.segmentIds.push(segment.id);
    for (let i = 1; i < source.length; i += 1) current.edges.push([source[i - 1], source[i], offsetMm, bendRadiusMm]);
    const next = step.reverse ? segment.schemeId : segment.toSchemeId;
    if (next !== current.schemeId || walkIndex === walk.length - 1) {
      pieces.push({ ...current, points: routingOffsetPolyline(current.edges) });
      current = null;
    }
  }
  // Кабель начинается в шкафу — у шкафа свой веер выхода: место вдоль
  // ширины корпуса, вертикальный подъём и прямой угол к маршруту. Коробка
  // без веера поднимает кабель в начале пути.
  if (pieces.length) {
    const firstStep = walk[0];
    const firstSegment = firstStep ? segmentById.get(firstStep.segmentId) : null;
    const startNodeId = firstSegment ? (firstStep.reverse ? firstSegment.toNodeId : firstSegment.fromNodeId) : null;
    const fan = routingCabinetFanFor(project, cable.id, geometry);
    if (fan) pieces[0] = { ...pieces[0], points: routingCabinetExitPath(pieces[0].points, fan) };
    else if (unitOfNode(startNodeId)?.kind === "enclosure") {
      const lifted = routingRiseAtStart(pieces[0].points);
      if (lifted !== pieces[0].points) pieces[0] = { ...pieces[0], points: lifted };
    }
  }
  const points = pieces.flatMap(piece => piece.points);
  const lengthMm = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y, point.z - points[index].z), 0);
  return remember({ points, pieces, lengthMm, axisLengthMm, laid });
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
    // Системы кабеля: силовая идёт отдельным рядом от слаботочных — линии
    // разных систем не лежат в одном пучке и не пересекают друг друга при
    // уходе в свои стороны. Кабель без ролей ложится к слаботочным.
    power: Boolean(cable.roles?.length) && cable.roles.every(role => (project.routingLines || []).find(line => line.id === role.lineId)?.system === "power"),
    ...turnOf(cable),
    ends: (cable.walk || []).findIndex(step => step.segmentId === segmentId) === (cable.walk || []).length - 1,
  }));
  // Прямые — по центру, направо и налево — по своим сторонам пучка: кабели
  // расходятся по очереди в свои стороны, не пересекая соседей.
  const rank = turn => turn === "straight" ? 1 : turn === "right" ? 0 : 2;
  exits.sort((left, right) => (left.power === right.power ? 0 : left.power ? -1 : 1)
    || rank(left.turn) - rank(right.turn)
    || right.remainingMm - left.remainingMm
    || left.label.localeCompare(right.label, "ru"));
  const powerRow = exits.filter(row => row.power).map(row => row.cableId);
  const signalRow = exits.filter(row => !row.power).map(row => row.cableId);
  const rows = [powerRow, signalRow].filter(row => row.length);
  const neighbors = [...new Set([segment.fromNodeId, segment.toNodeId].flatMap(nodeId =>
    (project.routingSegments || []).filter(row => row.id !== segmentId && (row.fromNodeId === nodeId || row.toNodeId === nodeId)).map(row => row.id)))];
  return { segmentId, order: [...powerRow, ...signalRow], rows, exits, neighbors };
}

// Диаметр для показа, когда паспорт и тип неизвестны: кабель всё равно должен
// занять своё место в полосе, а не идти по общей оси и сходиться в точку на
// углах. Догадка называется в проверке «диаметр не задан» и не выдаётся за
// паспорт; расчёт длины от неё не зависит.
const ROUTING_GUESS_DIAMETER_MM = 8;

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
  const cableIdsOf = new Map();
  for (const cable of project.routingCables || []) for (const step of cable.walk || []) {
    if (!cableIdsOf.has(step.segmentId)) cableIdsOf.set(step.segmentId, new Set());
    cableIdsOf.get(step.segmentId).add(cable.id);
  }
  const cableById = new Map((project.routingCables || []).map(cable => [cable.id, cable]));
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
    let at = 0;
    if (saved) {
      side = saved.side === "right" ? "right" : "left";
      for (const [id, place] of saved.offsets) if (union.includes(id)) offsets.set(id, { ...place });
      at = Math.max(0, ...[...offsets.values()].map(place => place.offsetMm + place.diameterMm / 2)) + 5;
    }
    const order = saved
      ? [...union.filter(id => !offsets.has(id)).sort((a, b) => String(a).localeCompare(String(b), "ru", { numeric: true }))]
      : (() => {
          const representative = chain.map(id => ({ id, count: cableIdsOf.get(id)?.size || 0 })).sort((a, b) => b.count - a.count)[0].id;
          const proposal = routingLayoutOrderProposal(project, representative, geometry);
          const base = (proposal?.order || []).filter(id => union.includes(id));
          return [...base, ...union.filter(id => !base.includes(id)).sort((a, b) => String(a).localeCompare(String(b), "ru", { numeric: true }))];
        })();
    for (const id of order) {
      const info = routingCableLayoutInfo(cableById.get(id));
      const diameter = Number.isFinite(info.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
      if (!Number.isFinite(info.diameterMm)) unknown.push(id);
      offsets.set(id, { row: 0, offsetMm: at + diameter / 2, diameterMm: diameter, guessed: !Number.isFinite(info.diameterMm) });
      at += diameter + 5;
    }
    for (const id of chain) placements.set(id, { offsets, unknown, side });
  }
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
    const placed = cables.filter(cable => chain.offsets.has(cable.id))
      .map(cable => ({ id: cable.id, ...chain.offsets.get(cable.id) }))
      .sort((a, b) => a.offsetMm - b.offsetMm);
    const offsets = new Map(placed.map(place => [place.id, { row: 0, offsetMm: place.offsetMm, diameterMm: place.diameterMm, guessed: place.guessed }]));
    const usedWidth = placed.length ? Math.max(...placed.map(place => place.offsetMm + place.diameterMm / 2)) : 0;
    const unknown = chain.unknown.filter(id => cables.some(cable => cable.id === id));
    return { segmentId, layout: null, auto: true, rows: [placed.map(place => place.id)], rowWidths: [{ width: usedWidth, unknown }], usedWidth, availableWidth: null,
      deficitMm: null, offsets, unplaced: [], unknown, configured: false,
      problems: [], side: chain.side || "left", gapMm: 5, heightMm: null };
  }
  const proposal = routingLayoutOrderProposal(project, segmentId, geometry);
  const rows = (proposal?.rows?.length ? proposal.rows : [cables.map(cable => cable.id)]).map(row => row.filter(id => cables.some(cable => cable.id === id))).filter(row => row.length);
  const order = proposal?.order?.length ? proposal.order : cables.map(cable => cable.id).sort();
  const infos = new Map(cables.map(cable => [cable.id, routingCableLayoutInfo(cable)]));
  const gap = 5;
  // Силовая и слаботочные системы лежат отдельными полосами: второй ряд
  // смещён за ширину первого, линии систем не пересекаются в пучке.
  const offsets = new Map();
  let baseOffset = 0;
  for (const row of rows) {
    const placed = row;
    let at = 0;
    const rowWidth = placed.reduce((sum, id) => sum + (Number.isFinite(infos.get(id)?.diameterMm) ? infos.get(id).diameterMm : ROUTING_GUESS_DIAMETER_MM) + gap, 0);
    for (const id of placed) {
      const info = infos.get(id);
      const diameter = Number.isFinite(info?.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
      offsets.set(id, { row: rows.indexOf(row), offsetMm: baseOffset + at + diameter / 2, diameterMm: diameter, guessed: !Number.isFinite(info?.diameterMm) });
      at += diameter + gap;
    }
    baseOffset += rowWidth;
  }
  const unknown = order.filter(id => !Number.isFinite(infos.get(id)?.diameterMm));
  const usedWidth = baseOffset - gap;
  return { segmentId, layout: null, auto: true, rows, rowWidths: rows.map(row => ({ width: row.reduce((sum, id) => sum + (Number.isFinite(infos.get(id)?.diameterMm) ? infos.get(id).diameterMm : ROUTING_GUESS_DIAMETER_MM) + gap, 0), unknown: row.filter(id => !Number.isFinite(infos.get(id)?.diameterMm)) })), usedWidth, availableWidth: null,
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
