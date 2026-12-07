import { routingSeparationBetween } from './networkData.js';
import { routingConcentricBendGroups } from './bundleBendGroups.js';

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
export function routingOffsetPolyline(edges, { stepDeg = 10, onBendProblem = null, desiredRadiusAt = null, onBend = null } = {}) {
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
        const heights = [prevFrom.z, prevTo.z, from.z, to.z];
        const flatUnknown = heights.every(value => !Number.isFinite(value));
        const sameSlope = heights.every(Number.isFinite) && Math.abs(prevTo.z - from.z) < 1e-6 &&
          Math.abs((prevTo.z - prevFrom.z) / prevLength - (to.z - from.z) / nextLength) < 1e-9;
        if (prevDir.x * nextDir.x + prevDir.y * nextDir.y > 0.998 && (flatUnknown || sameSlope)) {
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
        dir: null, bend: bendMm, offset: offsetMm, vertical: true });
      continue;
    }
    const nx = -(to.y - from.y) / length, ny = (to.x - from.x) / length;
    const previousZ = parts.at(-1)?.b.z;
    const z = zOf(to) ?? zOf(from) ?? previousZ ?? null;
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    parts.push({ a: { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zOf(from) ?? z },
      b: { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z },
      dir, bend: bendMm, offset: offsetMm, vertical: false });
    prevDir = dir;
  }
  // Короткое осевое ребро между двумя полосами может быть меньше их
  // смещения. Если сами полосы пересекаются внутри обоих участков, стыкуем
  // их в этой точке: обход такого ребра иначе разворачивает кабель на себя.
  for (let i = 1; i + 1 < parts.length; i++) {
    const before = parts[i - 1], middle = parts[i], after = parts[i + 1];
    if (before.vertical || middle.vertical || after.vertical || !before.dir || !after.dir) continue;
    const height = before.a.z;
    if (![before.b.z, middle.a.z, middle.b.z, after.a.z, after.b.z].every(z => Number.isFinite(z) && Math.abs(z - height) < 1e-6)) continue;
    if (xy(middle.a, middle.b) >= Math.max(Math.abs(before.offset), Math.abs(after.offset), Math.abs(middle.offset)) - 1e-6) continue;
    const den = before.dir.x * after.dir.y - before.dir.y * after.dir.x;
    if (Math.abs(den) < 1e-9) continue;
    const dx = after.a.x - before.a.x, dy = after.a.y - before.a.y;
    const first = (dx * after.dir.y - dy * after.dir.x) / den;
    const second = (dx * before.dir.y - dy * before.dir.x) / den;
    if (first < -1e-6 || first > xy(before.a, before.b) + 1e-6 || second < -1e-6 || second > xy(after.a, after.b) + 1e-6) continue;
    const at = { x: before.a.x + before.dir.x * first, y: before.a.y + before.dir.y * first, z: height };
    before.b = at;
    after.a = at;
    parts.splice(i, 1);
    i--;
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
    if (previous.dir && part.dir && previous.dir.x * part.dir.x + previous.dir.y * part.dir.y < -0.9) last.keep = true;
    // Две параллельные полосы соединяем двумя касательными дугами, если
    // вдоль прямой хватает места. Иначе короткая ступенька обрезала радиус
    // и рисовала встречные повороты у каждого кабеля пучка.
    if (!part.vertical && !previous.vertical && part.dir && previous.dir && points.length >= 2 &&
        previous.dir.x * part.dir.x + previous.dir.y * part.dir.y > 1 - 1e-9 &&
        [previous.a.z, previous.b.z, part.a.z, part.b.z].every(z => Math.abs((z ?? 0) - (part.a.z ?? 0)) < 1e-6)) {
      const u = part.dir, normal = { x: -u.y, y: u.x };
      const dx = part.a.x - last.x, dy = part.a.y - last.y;
      const along = dx * u.x + dy * u.y;
      const lateral = dx * normal.x + dy * normal.y;
      const distance = Math.abs(lateral), radius = Math.max(visualBendMm, previous.bend || 0, part.bend || 0);
      const turn = Math.acos(Math.max(-1, 1 - Math.min(distance, 2 * radius) / (2 * radius)));
      const length = 2 * radius * Math.sin(turn);
      const beforePoint = points[points.length - 2];
      const beforeAvailable = (last.x - beforePoint.x) * u.x + (last.y - beforePoint.y) * u.y;
      const afterAvailable = (part.b.x - part.a.x) * u.x + (part.b.y - part.a.y) * u.y;
      if (Math.abs(along) < 1e-6 && distance > 1e-6 && beforeAvailable >= 0 && afterAvailable >= 0 && length <= beforeAvailable + afterAvailable + 1e-6) {
        const before = Math.max(length - afterAvailable, Math.min(length / 2, beforeAvailable));
        const start = { x: last.x - u.x * before, y: last.y - u.y * before };
        const sign = Math.sign(lateral), steps = Math.max(1, Math.ceil(turn / (stepDeg * Math.PI / 180)));
        const add = (forward, across) => ({ x: start.x + u.x * forward + normal.x * across * sign,
          y: start.y + u.y * forward + normal.y * across * sign, z: last.z, bend: 0, noRound: true });
        points[points.length - 1] = add(0, 0);
        for (let step = 1; step <= steps; step++) {
          const angle = turn * step / steps;
          points.push(add(radius * Math.sin(angle), radius * (1 - Math.cos(angle))));
        }
        if (distance > 2 * radius) points.push(add(radius, distance - radius));
        for (let step = 1; step <= steps; step++) {
          const angle = turn * (steps - step) / steps;
          points.push(add(length - radius * Math.sin(angle), distance - radius * (1 - Math.cos(angle))));
        }
        points.push({ ...part.b, bend: part.bend });
        continue;
      }
    }
    let mitred = false;
    if (!part.vertical && !previous.vertical && part.dir && previous.dir &&
        [previous.a.z, previous.b.z, part.a.z, part.b.z].every(z => Math.abs((z ?? 0) - (part.a.z ?? 0)) < 1e-6)) {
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
      if (middle.keep) break;
      if (Math.abs((first.z ?? 0) - (middle.z ?? 0)) > 1e-6 || Math.abs((point.z ?? 0) - (middle.z ?? 0)) > 1e-6) break;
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
  const turns = straight.map((vertex, index) => {
    if (index === 0 || index === straight.length - 1 || vertex.noRound) return null;
    const previous = straight[index - 1], next = straight[index + 1];
    const lengthIn = xy(previous, vertex);
    const lengthOut = xy(vertex, next);
    if (lengthIn < 1e-6 || lengthOut < 1e-6) return null;
    const inDir = { x: (vertex.x - previous.x) / lengthIn, y: (vertex.y - previous.y) / lengthIn };
    const outDir = { x: (next.x - vertex.x) / lengthOut, y: (next.y - vertex.y) / lengthOut };
    const dot = inDir.x * outDir.x + inDir.y * outDir.y;
    const cross = inDir.x * outDir.y - inDir.y * outDir.x;
    if (dot > 1 - 1e-9) return null;
    const changingHeight = Math.abs((previous.z ?? 0) - (vertex.z ?? 0)) > 1e-6 || Math.abs((next.z ?? 0) - (vertex.z ?? 0)) > 1e-6;
    if (dot < -0.99 || Math.abs(cross) < 1e-9 || changingHeight) {
      if (vertex.bend > 0) onBendProblem?.({ point: { x: vertex.x, y: vertex.y, z: vertex.z }, requiredMm: vertex.bend, drawnMm: 0 });
      return null;
    }
    const halfTurn = Math.tan(Math.acos(Math.max(-1, Math.min(1, dot))) / 2);
    const required = (vertex.bend || 0) * halfTurn;
    const desired = desiredRadiusAt?.({ point: { x: vertex.x, y: vertex.y, z: vertex.z }, turn: cross > 0 ? 'left' : 'right' });
    const radius = Number.isFinite(desired) && desired >= (vertex.bend || 0) ? desired : Math.max(vertex.bend || 0, visualBendMm);
    return { inDir, outDir, cross, halfTurn, required, tangent: radius * halfTurn };
  });
  // Соседние дуги делят общую прямую. Сначала оставляем место заданным
  // радиусам и только затем распределяем декоративное скругление.
  for (let index = 0; index + 1 < straight.length; index++) {
    const left = turns[index], right = turns[index + 1];
    const first = left?.tangent || 0, second = right?.tangent || 0;
    const length = xy(straight[index], straight[index + 1]);
    if (first + second <= length + 1e-9) continue;
    const reqLeft = Math.min(first, left?.required || 0);
    const reqRight = Math.min(second, right?.required || 0);
    const required = reqLeft + reqRight;
    if (required > length) {
      const factor = length / required;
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
    onBend?.({ point: { x: vertex.x, y: vertex.y, z: vertex.z }, turn: cross > 0 ? 'left' : 'right', radiusMm: radius });
    if (vertex.bend > radius + 1e-6) onBendProblem?.({ point: { x: vertex.x, y: vertex.y, z: vertex.z }, requiredMm: vertex.bend, drawnMm: radius });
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
  const groups = new Map(), result = { exits: new Map(), problems: [] };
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
      direction: { x: dx / length, y: dy / length }, start, normal, schemeId: first.schemeId, parallel,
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
    const widthOf = entries => entries.reduce((sum, item) => sum + item.diameter, 0) + Math.max(0, entries.length - 1) * 5;
    const width = widthOf(group.entries), label = [...group.labels].filter(Boolean).join(" / ");
    const depths = group.entries.map(entry => entry.depth).sort((a, b) => a - b);
    const baseDepth = depths[Math.floor(depths.length / 2)];
    if (group.explicit) {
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
      row.fits = row.entries.every((item, index, entries) => Math.abs(item.targetAlong) + item.diameter / 2 <= group.widthMm / 2 + 1e-6 &&
        (!index || item.targetAlong - entries[index - 1].targetAlong >= (item.diameter + entries[index - 1].diameter) / 2 + 5 - 1e-6));
      let at = -widthOf(row.entries) / 2;
      row.desired = row.entries.map(item => {
        const desired = row.fits ? item.targetAlong : at + item.diameter / 2;
        at += item.diameter + 5;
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
        const clearance = (entry.diameter + other.diameter) / 2 + 5;
        lower = Math.max(lower, positionOf(other).depth + clearance);
      }
      const intervals = [];
      for (const other of group.entries) {
        if (other === entry || Math.min(entry.topZ, other.topZ) <= Math.max(entry.startZ, other.startZ) + 1e-6) continue;
        const pos = positionOf(other), distance = (entry.diameter + other.diameter) / 2 + 5;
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
      if ((!x.exit && !y.exit) || Math.hypot(x.x - y.x, x.y - y.y) + 1e-6 >= (a.diameter + b.diameter) / 2 + 5) continue;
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

const routingLaidCableCache = new WeakMap();
function routingUnbundledCablePath(project, cableId, geometry, options = {}) {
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
  const previewExit = options.auto ? routingPreviewCabinetExits(project, geometry).exits.get(cable.id) : null;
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
    } else if (walkIndex === 0 && place && walk.length > 1) offsetMm = 0;
    if (place) laid = true;
    if (!current) current = { schemeId: step.reverse ? segment.toSchemeId : segment.schemeId, toSchemeId: step.reverse ? segment.schemeId : segment.toSchemeId, edges: [], segmentIds: [] };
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
    const next = step.reverse ? segment.schemeId : segment.toSchemeId;
    if (next !== current.schemeId || walkIndex === walk.length - 1) {
      pieces.push({ ...current, points: routingOffsetPolyline(current.edges, { onBendProblem: problem => bendProblems.push({ ...problem, schemeId: current.schemeId }) }) });
      current = null;
    }
  }
  const points = pieces.flatMap(piece => piece.points);
  const lengthMm = points.slice(1).reduce((sum, point, index) => sum + Math.hypot(point.x - points[index].x, point.y - points[index].y, point.z - points[index].z), 0);
  return remember({ points, pieces, lengthMm, axisLengthMm, laid, bendProblems });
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
      const laid = routingUnbundledCablePath(project, cable.id, geometry, options);
      if (laid) paths.set(cable.id, laid);
    }
    cached.set(key, { geometry, paths: routingBundlePaths(paths, geometry) });
  }
  return cached.get(key).paths;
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
  const plan = routingConcentricBendGroups(input, { visualMinimumMm: 60, segmentsById });
  if (!plan.complete || !plan.groups.length) return paths;
  let groups = plan.groups;
  const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0)) < 1e-4;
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
      const bendProblems = old.bendProblems.filter(problem =>
        !proposals.some(member => member.group.schemeId === problem.schemeId));
      const matched = new Map();
      const pieces = old.pieces.map(piece => {
        const eligible = proposals.filter(member => member.group.schemeId === piece.schemeId);
        if (!eligible.length) return piece;
        const find = bend => eligible.find(member => member.turn === bend.turn && close(member.pointMm, bend.point));
        const points = routingOffsetPolyline(piece.edges, {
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
    if (!failed.size) return result;
    groups = groups.filter(group => !failed.has(group));
  }
  return paths;
}

const routingPreviewBendCache = new WeakMap();
/** Не утверждённые места, где показанный изгиб меньше заданного радиуса. */
export function routingPreviewBendProblems(project, geometry) {
  const cached = routingPreviewBendCache.get(project);
  if (cached?.geometry === geometry) return cached.issues;
  const issues = [];
  for (const [cableId, path] of routingLaidCablePaths(project, geometry, { auto: true })) {
    for (const [index, problem] of path.bendProblems.entries()) {
      issues.push({ key: "routing:previewBend:" + cableId + ":" + index, code: "previewBend", severity: "incomplete", scope: "routing",
        field: "layout.bendRadiusMm", messageKey: "routing.problems.previewBend", args: {},
        refs: [{ collection: "routingCables", id: cableId }],
        target: { selection: { kind: "cable", id: cableId }, cableId, schemeId: problem.schemeId, field: "layout.bendRadiusMm" },
        evidence: { schemeId: problem.schemeId, pointMm: problem.point, requiredMm: problem.requiredMm, drawnMm: problem.drawnMm } });
    }
  }
  routingPreviewBendCache.set(project, { geometry, issues });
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
      for (const [id, place] of saved.offsets) if (union.includes(id)) offsets.set(id, { ...place });
      at = Math.max(0, ...[...offsets.values()].map(place => place.offsetMm + place.diameterMm / 2)) + 5;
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
    // Кабели, вошедшие в общий коридор одним пучком, оставляем рядом:
    // сортировка только по номерам перемешивала независимые источники и
    // вынуждала их пересекаться сразу после щита. Порядок внутри источника
    // остаётся порядком предложенных ответвлений; сохранённые места главнее.
    const sourceOf = id => cableById.get(id)?.from?.nodeId || null;
    const systemOf = id => [...new Set((cableById.get(id)?.roles || []).map(role => lineSystems.get(role.lineId)).filter(Boolean))].sort().join("/");
    const sourceCounts = new Map(), systemCounts = new Map();
    for (const id of union) {
      const source = sourceOf(id);
      if (source) sourceCounts.set(source, (sourceCounts.get(source) || 0) + 1);
      const system = systemOf(id);
      if (system) systemCounts.set(system, (systemCounts.get(system) || 0) + 1);
    }
    if (sourceCounts.size > 1 || systemCounts.size > 1) {
      const originalOrder = new Map(order.map((id, index) => [id, index]));
      const savedSources = new Set([...offsets.keys()].map(sourceOf).filter(Boolean));
      const savedSystems = new Set([...offsets.keys()].map(systemOf).filter(Boolean));
      order.sort((a, b) => {
        const leftSystem = systemOf(a), rightSystem = systemOf(b);
        if (leftSystem !== rightSystem) {
          if (!leftSystem || !rightSystem) return leftSystem ? -1 : 1;
          return Number(savedSystems.has(rightSystem)) - Number(savedSystems.has(leftSystem)) ||
            systemCounts.get(rightSystem) - systemCounts.get(leftSystem) || leftSystem.localeCompare(rightSystem, "ru");
        }
        const left = sourceOf(a), right = sourceOf(b);
        if (!left || !right) return left ? -1 : right ? 1 : originalOrder.get(a) - originalOrder.get(b);
        if (left === right) return originalOrder.get(a) - originalOrder.get(b);
        return Number(savedSources.has(right)) - Number(savedSources.has(left)) ||
          sourceCounts.get(right) - sourceCounts.get(left) || left.localeCompare(right, "ru", { numeric: true });
      });
    }
    for (const id of order) {
      const info = routingCableLayoutInfo(cableById.get(id));
      const diameter = Number.isFinite(info.diameterMm) ? info.diameterMm : ROUTING_GUESS_DIAMETER_MM;
      if (!Number.isFinite(info.diameterMm)) unknown.push(id);
      offsets.set(id, { row: 0, offsetMm: at + diameter / 2, diameterMm: diameter, guessed: !Number.isFinite(info.diameterMm) });
      at += diameter + 5;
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
  const order = proposal?.order?.length ? proposal.order : cables.map(cable => cable.id).sort();
  const infos = new Map(cables.map(cable => [cable.id, routingCableLayoutInfo(cable)]));
  const gap = 5;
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
