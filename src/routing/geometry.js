import { wallBodyGeometry } from "../wallBodyGeometry.js";
import {effectiveMarkGeometry,effectiveMarkPath,effectiveCeilingSurfaces,mountingGeometryStamp} from "../model.js";
import { routingSeparationBetween, routingSharedSpan } from "./networkData.js";
import { schemeAnchorOriginMm, findScheme, wallHeightOf, planFractionToMm, markPlace, outlineSlopes, outlineHasCeiling, roomHasFloor, pointInOutline, schemeAnchorOf, outlinesInOrder, openingsInWall } from "../model.js";
import { slopeProfile, slopesHeightAt, slopePlane } from "../slopes.js";
import { routingState, routingIssue, routingInputStamp, routingConstraintValid, routingDecisionValid, routingDecisionStamp } from "./model.js";
import { routingCableLayoutInfo, routingSegmentLayout, routingLaidCablePaths } from "./layout.js";

const ROUTING_EPS_MM = 0.001;
const routingXYZDistance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const routingLerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function routingOnPolygon(point, points) {
  return pointInOutline(point, points) || points.some((a, i) => {
    const b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    return len > 0 && Math.abs((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)) / len < ROUTING_EPS_MM && (point.x - a.x) * (point.x - b.x) + (point.y - a.y) * (point.y - b.y) <= ROUTING_EPS_MM;
  });
}

function routingSurfaces(project) {
  return outlinesInOrder(project).flatMap(outline => {
    const points = (outline.points || []).map(point => planFractionToMm(project, outline.schemeId, point));
    if (points.length < 3 || points.some(point => !point)) return [];
    return [{ schemeId: outline.schemeId, outlineId: outline.id, points, slopes: outlineSlopes(outline), heightMm: effectiveCeilingSurfaces(project,outline.schemeId,null,outline.id).finishedMm, hasCeiling: outlineHasCeiling(project, outline), hasFloor: roomHasFloor(project, outline.roomId) }];
  });
}

function routingSurfaceAt(surfaces, schemeId, point) {
  return surfaces.filter(surface => surface.schemeId === schemeId && routingOnPolygon(point, surface.points)).at(-1) || null;
}

function routingCeiling(project, schemeId, point, surfaces) {
  const surface = routingSurfaceAt(surfaces, schemeId, point);
  if (!surface?.hasCeiling) return { heightMm: null, code: "surface" };
  if(project.schemes?.some(s=>s.id===schemeId&&s.ceiling)||project.outlines?.some(o=>o.id===surface.outlineId&&o.ceiling)) {
    const result=effectiveCeilingSurfaces(project,schemeId,point);
    return {heightMm:result.issues.length?null:result.finishedMm,code:"height"};
  }
  const knownSlope = surface.slopes.some(slope => routingOnPolygon(point, slope.pointsMm) && slopePlane(slope));
  if (!knownSlope && !Number.isFinite(surface.heightMm)) return { heightMm: null, code: "height" };
  const heightMm = slopesHeightAt(surface.slopes, point, surface.heightMm, ROUTING_EPS_MM);
  return { heightMm: Number.isFinite(heightMm) ? heightMm : null, code: "height" };
}

function routingGeomIssue(code, collection, id, field = "", extraRefs = []) {
  const issue = routingIssue(code, field, [{ collection, id }, ...extraRefs]);
  return { ...issue, key: ["routing", code, collection, id, field].join(":"), severity: ["height", "datum", "alignment", "scale", "passage", "surface", "distanceMissing", "connectionPosition", "decisionStale", "decisionInvalid"].includes(code) ? "incomplete" : "error" };
}

// Подтверждение XY связано с введённой привязкой, калибровкой и началом плана.
export function routingFloorStamp(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  return routingInputStamp({ anchor: schemeAnchorOf(project, schemeId), origin: scheme?.origin || null, scale: scheme?.scale || null });
}

// Physical storeys are ordered by their measured levels, never by scheme ID.
// Without a level for an intermediate scheme a cross-storey path is unresolved.
export function routingFloorCrossings(project, fromSchemeId, toSchemeId, points) {
  const datums = project.routingSettings?.floorDatums || [], problems = [], crossings = [];
  const schemeIds = new Set([fromSchemeId,toSchemeId]);
  if (!points?.length) return {schemeIds:[...schemeIds],crossings,problems};
  const low = Math.min(...points.map(point=>point.z)), high = Math.max(...points.map(point=>point.z));
  const interFloor = fromSchemeId !== toSchemeId;
  if (interFloor) for (const scheme of project.schemes || []) if (!datums.some(d=>d.schemeId===scheme.id&&Number.isFinite(d.baseMm))) problems.push(routingGeomIssue("datum","schemes",scheme.id,"floorDatums.baseMm"));
  const ordered = datums.filter(d=>Number.isFinite(d.baseMm)&&project.schemes?.some(s=>s.id===d.schemeId)).sort((a,b)=>a.baseMm-b.baseMm||Number(a.schemeId)-Number(b.schemeId));
  for (const datum of ordered) if (datum.baseMm >= low && datum.baseMm <= high) schemeIds.add(datum.schemeId);
  for (let index=1;index<ordered.length;index++) {
    const lower=ordered[index-1],upper=ordered[index], slab=lower.slabMm;
    if (!Number.isFinite(slab) || slab < 0) {
      if (low < upper.baseMm && high >= upper.baseMm) problems.push(routingGeomIssue("slab","schemes",lower.schemeId,"floorDatums.slabMm"));
      continue;
    }
    const lowMm=upper.baseMm-slab,highMm=upper.baseMm;
    const intersects = slab > ROUTING_EPS_MM ? high > lowMm+ROUTING_EPS_MM && low < highMm-ROUTING_EPS_MM
      : interFloor && low <= highMm && high >= highMm;
    if (!intersects) continue;
    schemeIds.add(lower.schemeId);schemeIds.add(upper.schemeId);
    crossings.push({lower,upper,lowMm,highMm});
  }
  if (interFloor || crossings.length) for (const schemeId of schemeIds) {
    const datum=datums.find(d=>d.schemeId===schemeId);
    if (datum && (!schemeAnchorOf(project,schemeId)||datum.alignmentConfirmed!==true||datum.geometryStamp!==routingFloorStamp(project,schemeId))) problems.push(routingGeomIssue("alignment","schemes",schemeId,"floorDatums.alignmentConfirmed"));
  }
  return {schemeIds:[...schemeIds],crossings,problems};
}

export function routingPointWorld(project, node, context = {}) {
  const position = node?.position;
  const scheme = node && findScheme(project, node.schemeId);
  const nodeIssue = (code, field = "position") => routingGeomIssue(code, "routingNodes", node?.id || "0", field);
  if (node?.data?.connectionDraft === true && position === null) return { xyzMm: null, source: null, problems: [nodeIssue("connectionPosition")] };
  if (!scheme || !position || ![position.xMm, position.yMm, position.offsetMm].every(Number.isFinite) || !["floor", "ceiling", "absolute"].includes(position.zRef) || position.zRef !== "absolute" && position.offsetMm < 0) return { xyzMm: null, source: null, problems: [nodeIssue("position")] };
  const datum = project.routingSettings?.floorDatums?.find(item => item.schemeId === node.schemeId);
  const single = (project.schemes || []).length === 1;
  const base = datum ? datum.baseMm : single ? 0 : null;
  if (!Number.isFinite(base) && position.zRef !== "absolute") return { xyzMm: null, source: null, problems: [nodeIssue("datum")] };
  const surfaces = context.surfaces || routingSurfaces(project);
  let z = position.offsetMm;
  if (position.zRef === "floor") z += base;
  if (position.zRef === "ceiling") {
    const ceiling = routingCeiling(project, node.schemeId, { x: position.xMm, y: position.yMm }, surfaces);
    if (ceiling.heightMm === null) return { xyzMm: null, source: null, problems: [nodeIssue(ceiling.code)] };
    if (ceiling.heightMm < position.offsetMm) return { xyzMm: null, source: null, problems: [nodeIssue("position")] };
    z = base + ceiling.heightMm - position.offsetMm;
  }
  const problems = [];
  if (node.host?.markId && node.host.binding !== "ledAlong") {
    const mark = (project.marks || []).find(item => item.id === node.host.markId);
    const point = mark && markPlace(project, mark)?.points?.[0];
    const mm = point && planFractionToMm(project, node.schemeId, point);
    if (!mark) problems.push(nodeIssue("reference", "host.markId"));
    else if (!mm) problems.push(nodeIssue("scale", "host.markId"));
    else if(node.host.geometryContract==="mounting") {
      const current=effectiveMarkGeometry(project,mark);
      const entry=node.host.connectionPointId?current.connectionPoints.find(c=>c.id===node.host.connectionPointId)?.pointMm:current.frame.origin;
      if(!entry||node.host.geometryStamp!==mountingGeometryStamp(project,mark.id)||Math.hypot(entry.x-position.xMm,entry.y-position.yMm)>ROUTING_EPS_MM||node.host.connectionPointId&&(position.zRef!=="floor"||Math.abs(entry.z-position.offsetMm)>ROUTING_EPS_MM))problems.push(nodeIssue("hostStale","host.markId"));
    } else if (node.host.geometryStamp && (mark.mounting||markPlace(project,mark).object?.mounting||node.host.geometryStamp !== routingInputStamp(point) || Math.hypot(mm.x - position.xMm, mm.y - position.yMm) > ROUTING_EPS_MM)) problems.push(nodeIssue("hostStale", "host.markId"));
  }
  const origin = schemeAnchorOriginMm(project, node.schemeId);
  return { xyzMm: { x: position.xMm + origin.x, y: position.yMm + origin.y, z }, source: { schemeId: node.schemeId, baseMm: base, localBase: !datum && single, zRef: position.zRef }, problems };
}

function routingLineCuts(a, b, polygon) {
  const cuts = [];
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i]; const d = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x; const dy = b.y - a.y; const ex = d.x - c.x; const ey = d.y - c.y;
    const cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / cross;
    const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / cross;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
  }
  return cuts;
}

function routingCeilingPath(project, from, to, surfaces, base) {
  const a = { x: from.position.xMm, y: from.position.yMm };
  const b = { x: to.position.xMm, y: to.position.yMm };
  const localSurfaces = surfaces.filter(surface => surface.schemeId === from.schemeId);
  const cuts = [...new Set([0, 1, ...localSurfaces.flatMap(surface => routingLineCuts(a, b, surface.points))])].sort((x, y) => x - y);
  const origin = schemeAnchorOriginMm(project, from.schemeId);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < ROUTING_EPS_MM) return null;
  const points = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const surface = routingSurfaceAt(surfaces, from.schemeId, routingLerp(a, b, (cuts[i] + cuts[i + 1]) / 2));
    if (!surface?.hasCeiling) return { points: [], code: "surface" };
    const start = routingLerp(a, b, cuts[i]); const end = routingLerp(a, b, cuts[i + 1]);
    const profile = slopeProfile(surface.slopes, start, end, surface.heightMm, 0);
    for (const part of profile) {
      for (const [along, height] of [[part.fromMm, part.fromZ], [part.toMm, part.toZ]]) {
        if (!Number.isFinite(height)) return { points: [], code: "height" };
        const t = cuts[i] + along / length;
        const xy = routingLerp(a, b, t);
        const offset = from.position.offsetMm + (to.position.offsetMm - from.position.offsetMm) * t;
        if (offset > height) return { points: [], code: "position" };
        const point = { x: xy.x + origin.x, y: xy.y + origin.y, z: base + height - offset };
        if (!points.length || routingXYZDistance(points.at(-1), point) > ROUTING_EPS_MM) points.push(point);
      }
    }
  }
  return { points };
}

let routingGeometryCache = null;
// Объект неизменяем: та же ссылка — та же геометрия. Ключ по ссылке дешевле
// стабильной сериализации всего проекта на каждый вызов вида маршрутов.
const routingGeometryByProject = new WeakMap();
const routingGeometryFastCache = new WeakMap();
export function buildRoutingGeometry(project, options = {}) {
  // Быстрый режим — только то, что нужно для рисования: узлы, участки,
  // поверхности. Тяжёлые проверки расстояний, проходов и запретов остаются
  // полному расчёту (и его потоку), иначе перенос одной точки ждёт перебор
  // тысяч пар кабелей.
  const fast = options.constraints === false;
  const cache = fast ? routingGeometryFastCache : routingGeometryByProject;
  const cached = cache.get(project);
  if (cached) return cached;
  const state = routingState(project);
  const stamp = fast ? null : routingInputStamp({ nodes: state.routingNodes, segments: state.routingSegments, schemes: project.schemes, settings: state.routingSettings, outlines: project.outlines, rooms: project.rooms, walls: project.walls, marks: project.marks, objects: project.schemeObjects, mountingConnections:project.mountingConnections, objectMountSections:project.objectMountSections, objectVolumes:project.objectVolumes, constraints: state.routingConstraints, decisions: state.routingDecisions, cables: state.routingCables, lines: state.routingLines });
  if (!fast && routingGeometryCache?.stamp === stamp) return routingGeometryCache.geometry;
  // Во время жеста меняются только координаты узлов или один излом.
  // Все остальные поверхности и участки принадлежат исходному снимку.
  const reuse = fast && options.draft;
  const surfaces = reuse ? reuse.geometry.surfaces : routingSurfaces(project);
  const problems = [];
  const usedNodeIds = new Set([
    ...state.routingSegments.flatMap(segment => [segment.fromNodeId, segment.toNodeId]),
    ...state.routingCables.flatMap(cable => [cable.from.nodeId, cable.to.nodeId]),
  ]);
  const nodes = state.routingNodes.filter(node => node.data?.connectionDraft !== true || usedNodeIds.has(node.id)).map(node => {
    if (reuse && !reuse.nodes.has(node.id) && reuse.oldNodes.has(node.id)) return reuse.oldNodes.get(node.id);
    const point = routingPointWorld(project, node, { surfaces });
    problems.push(...point.problems);
    return { id: node.id, schemeId: node.schemeId, position: node.position, ...point };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  const rawNodes = new Map(state.routingNodes.map(node => [node.id, node]));
  const segments = state.routingSegments.map((segment, i) => {
    if (reuse && !reuse.segments.has(segment.id) && reuse.geometry.segments[i]?.id === segment.id)
      return reuse.geometry.segments[i];
    const from = byId.get(segment.fromNodeId); const to = byId.get(segment.toNodeId);
    const result = { ...segment, schemeId: from?.schemeId, toSchemeId: to?.schemeId, points: [], lengthMm: null, problems: [] };
    const fail = code => { const issue = routingGeomIssue(code, "routingSegments", segment.id); result.problems.push(issue); problems.push(issue); return result; };
    if (!from?.xyzMm || !to?.xyzMm) return fail("reference");
    if (from.schemeId !== to.schemeId) {
      const datums = project.routingSettings?.floorDatums || [];
      if (![from.schemeId, to.schemeId].every(id => datums.some(item => item.schemeId === id && Number.isFinite(item.baseMm)))) return fail("datum");
      if (![from.schemeId, to.schemeId].every(id => schemeAnchorOf(project, id) && datums.some(item => item.schemeId === id && item.alignmentConfirmed === true && item.geometryStamp === routingFloorStamp(project, id)))) return fail("alignment");
    }
    const first = rawNodes.get(from.id); const last = rawNodes.get(to.id);
    let points = [from.xyzMm, to.xyzMm];
    if (from.schemeId === to.schemeId && first.position.zRef === "ceiling" && last.position.zRef === "ceiling") {
      const ceiling = routingCeilingPath(project, first, last, surfaces, from.source.baseMm);
      if (ceiling?.code) return fail(ceiling.code);
      if (ceiling) points = ceiling.points;
    }
    result.points = points;
    result.lengthMm = points.slice(1).reduce((sum, point, i) => sum + routingXYZDistance(points[i], point), 0);
    return result;
  });
  const geometry = { floors: (project.schemes || []).map(scheme => ({ schemeId: scheme.id, originMm: schemeAnchorOriginMm(project, scheme.id), datum: state.routingSettings.floorDatums?.find(item => item.schemeId === scheme.id) || null })), nodes, segments, surfaces, obstacles: [], problems, stamp };
  geometry.obstacles = [...state.routingConstraints.map(c => ({ ...c })), ...(project.walls || []).filter(wall => Number(wall.thicknessMm) > 0).map(wall => ({ id: wall.id, kind: "wall", schemeId: wall.schemeId, geometry: { pointsMm: routingWallPolygon(wall) } }))];
  if (!fast) {
    geometry.problems.push(...routingConstraintProblems(project, geometry));
    geometry.problems.push(...routingDecisionProblems(project));
    routingGeometryCache = { stamp, geometry };
  }
  cache.set(project, geometry);
  return geometry;
}

// Путь кабеля по неизменяемой геометрии считается один раз: выбор кабеля и
// перерисовка панели не должны заново искать участки для всех 253 кабелей.
const routingCablePathCache = new WeakMap();
const cableSegmentIndexCache = new WeakMap();
function cableSegmentIndex(geometry) {
  let index = cableSegmentIndexCache.get(geometry);
  if (!index) { index = new Map(geometry.segments.map(segment => [segment.id, segment])); cableSegmentIndexCache.set(geometry, index); }
  return index;
}

export function routingCablePath(project, cableId, geometry = buildRoutingGeometry(project)) {
  const cached = routingCablePathCache.get(geometry)?.get(cableId);
  if (cached) return cached;
  const cable = (project.routingCables || []).find(item => item.id === cableId);
  const segments = cableSegmentIndex(geometry);
  const spans = []; const points = []; const problems = [];
  let lengthMm = 0; let lastNodeId = cable?.from?.nodeId;
  if (!cable) return { points, spans, lengthMm: null, problems: [routingGeomIssue("reference", "routingCables", cableId)] };
  for (const step of cable.walk) {
    const segment = segments.get(step.segmentId);
    if (!segment || segment.lengthMm === null) { problems.push(...(segment?.problems || [routingGeomIssue("reference", "routingCables", cableId)])); continue; }
    const from = step.reverse ? segment.toNodeId : segment.fromNodeId;
    const to = step.reverse ? segment.fromNodeId : segment.toNodeId;
    if (from !== lastNodeId) problems.push(routingGeomIssue("disconnected", "routingCables", cableId));
    const vertices = step.reverse ? [...segment.points].reverse() : segment.points;
    spans.push({ segmentId: segment.id, reverse: step.reverse, points: vertices, lengthMm: segment.lengthMm, schemeId: step.reverse ? segment.toSchemeId : segment.schemeId, toSchemeId: step.reverse ? segment.schemeId : segment.toSchemeId });
    points.push(...(points.length && routingXYZDistance(points.at(-1), vertices[0]) < ROUTING_EPS_MM ? vertices.slice(1) : vertices));
    lengthMm += segment.lengthMm;
    lastNodeId = to;
  }
  if (!cable.walk.length || lastNodeId !== cable.to.nodeId) problems.push(routingGeomIssue("disconnected", "routingCables", cableId));
  const result = { points, spans, lengthMm: problems.length ? null : lengthMm, problems };
  if (!routingCablePathCache.has(geometry)) routingCablePathCache.set(geometry, new Map());
  routingCablePathCache.get(geometry).set(cableId, result);
  return result;
}

export function routingEndpointFromMark(project, markId, offsetMm, options={}) {
  const mark = project.marks?.find(item => item.id === markId);
  if(mark && (options.connectionPointId || mark.mounting || markPlace(project,mark).object?.mounting)) {
    const geometry=effectiveMarkGeometry(project,mark);
    const entry=options.connectionPointId?geometry.connectionPoints.find(c=>c.id===options.connectionPointId)?.pointMm:geometry.frame.origin;
    if(!entry || geometry.issues.length || !Number.isFinite(entry.z) || entry.z<0)return null;
    const height=options.connectionPointId?entry.z:Number.isFinite(offsetMm)?offsetMm:entry.z;
    return {schemeId:mark.schemeId,position:{xMm:entry.x,yMm:entry.y,zRef:"floor",offsetMm:height},
      host:{markId,binding:"point",geometryContract:"mounting",geometryStamp:mountingGeometryStamp(project,markId),...(options.connectionPointId?{connectionPointId:options.connectionPointId}:{})}};
  }
  const point = mark && markPlace(project, mark)?.points?.[0];
  const mm = point && planFractionToMm(project, mark.schemeId, point);
  if (!mm || !Number.isFinite(offsetMm) || offsetMm < 0) return null;
  return { schemeId: mark.schemeId, position: { xMm: mm.x, yMm: mm.y, zRef: "floor", offsetMm }, host: { markId, binding: "point", geometryStamp: routingInputStamp(point) } };
}

/** Реальная редакция хозяина прохода и введённая геометрия отверстия. */
export function routingPassageStamp(project, constraint) {
  const g = constraint.geometry || {};
  const wall = (project.walls || []).find(item => item.id === g.wallId);
  const floor = id => {
    const datum = project.routingSettings?.floorDatums?.find(item => item.schemeId === id);
    return { baseMm: datum?.baseMm ?? null, slabMm: datum?.slabMm ?? null, alignment: routingFloorStamp(project, id), heightMm: wallHeightOf(project, { schemeId: id }) };
  };
  return routingInputStamp({ geometry: g, wall: wall ? { schemeId: wall.schemeId, aMm: wall.aMm, bMm: wall.bMm, thicknessMm: wall.thicknessMm, ...(wall.thicknessOffsetMm ? { thicknessOffsetMm: wall.thicknessOffsetMm } : {}), heightMm: wall.heightMm ?? wallHeightOf(project, wall) } : null, from: floor(constraint.schemeId), to: g.toSchemeId ? floor(g.toSchemeId) : null });
}

function routingClosestPoint(point, a, b) {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const dot = d.x * d.x + d.y * d.y + d.z * d.z;
  const t = dot ? Math.max(0, Math.min(1, ((point.x - a.x) * d.x + (point.y - a.y) * d.y + (point.z - a.z) * d.z) / dot)) : 0;
  return { x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t };
}

function routingSegmentBounds(a, b) {
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

/** Расстояние между габаритами участков: 0 — пересекаются. Если оно больше
 * действующего предела, сами отрезки заведомо дальше, и дорогое вычисление
 * точного расстояния не нужно. */
function routingBoundsGap(a, b) {
  const dx = a.maxX < b.minX ? b.minX - a.maxX : b.maxX < a.minX ? a.minX - b.maxX : 0;
  const dy = a.maxY < b.minY ? b.minY - a.maxY : b.maxY < a.minY ? a.minY - b.maxY : 0;
  const dz = a.maxZ < b.minZ ? b.minZ - a.maxZ : b.maxZ < a.minZ ? a.minZ - b.maxZ : 0;
  return Math.hypot(dx, dy, dz);
}

/** Точный минимум XYZ без предела. Для проверки порога можно пропустить пары
 * за пределом cap. Если пропущены все пары, ответ Infinity. */
export function routingPolylineDistance(first, second, cap = Infinity) {
  let value = Infinity;
  const limited = Number.isFinite(cap) || first.length * second.length > 64;
  const boxes = limited ? second.slice(1).map((b, j) => routingSegmentBounds(second[j], b)) : null;
  for (let i = 1; i < first.length; i++) {
    const a = first[i - 1], b = first[i];
    const box = limited ? routingSegmentBounds(a, b) : null;
    for (let j = 1; j < second.length; j++) {
      if (limited && routingBoundsGap(box, boxes[j - 1]) > Math.min(value, cap)) continue;
      const nearest = routingSegmentNearest(a, b, second[j - 1], second[j], false);
      value = Math.min(value, nearest.distance);
      if (value === 0) return 0;
    }
  }
  return value;
}

/** Для разбора монтажного случая вместе с расстоянием нужны угол и длины.
 * Планировщику достаточно расстояния, угол для каждой пары не вычисляем. */
function routingSegmentNearest(a, b, c, d, withAngle = true) {
  const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
  const dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
  const cross = (p, q) => ({ x: p.y * q.z - p.z * q.y, y: p.z * q.x - p.x * q.z, z: p.x * q.y - p.y * q.x });
  const u = sub(b, a), v = sub(d, c), normal = cross(u, v);
  // Квадрат векторного произведения сохраняет малый угол, который теряется
  // при вычитании почти равных квадратов скалярных произведений.
  const den = dot(normal, normal);
  let best = null;
  const consider = (p, q) => {
    const distance = routingXYZDistance(p, q);
    if (!best || distance < best.distance) best = { distance, p, q };
  };
  if (den > 0) {
    const w = sub(c, a);
    const s = dot(cross(w, v), normal) / den;
    const t = dot(cross(w, u), normal) / den;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) {
      consider({ x: a.x + s * u.x, y: a.y + s * u.y, z: a.z + s * u.z },
        { x: c.x + t * v.x, y: c.y + t * v.y, z: c.z + t * v.z });
    }
  }
  // Иначе минимум лежит на одном из концов. Сюда же попадают параллельные
  // и нулевые отрезки, у которых нет единственного общего перпендикуляра.
  if (!best) {
    consider(a, routingClosestPoint(a, c, d)); consider(b, routingClosestPoint(b, c, d));
    consider(routingClosestPoint(c, a, b), c); consider(routingClosestPoint(d, a, b), d);
  }
  if (!withAngle) return best;
  const ulen = Math.hypot(u.x, u.y, u.z);
  const vlen = Math.hypot(v.x, v.y, v.z);
  const cos = ulen && vlen ? Math.abs(dot(u, v) / (ulen * vlen)) : 0;
  return { ...best, angleDeg: Math.acos(Math.min(1, cos)) * 180 / Math.PI, lengthFirst: ulen, lengthSecond: vlen };
}

function routingClosestCablePair(firstSpans, secondSpans) {
  let best = null;
  for (const first of firstSpans) for (let i = 1; i < first.points.length; i++) {
    for (const second of secondSpans) for (let j = 1; j < second.points.length; j++) {
      const info = routingSegmentNearest(first.points[i - 1], first.points[i], second.points[j - 1], second.points[j]);
      if (!best || info.distance < best.distance) best = { ...info, segmentId: first.id, otherSegmentId: second.id,
        pointMm: { x: (info.p.x + info.q.x) / 2, y: (info.p.y + info.q.y) / 2, z: (info.p.z + info.q.z) / 2 } };
    }
  }
  return best;
}

/** Длина параллельного соседства ближе предела — контекст правила, а не
 * решение о допустимости. Считается продольное перекрытие отрезков, а не
 * длина одного из них: подходы к одному прибору с противоположных сторон
 * встречаются в точке и параллельного хода не дают. */
function routingParallelLength(firstSpans, secondSpans, limit) {
  let total = 0;
  for (const first of firstSpans) for (let i = 1; i < first.points.length; i++) {
    const a = first.points[i - 1], b = first.points[i];
    const ulen = routingXYZDistance(a, b);
    if (!ulen) continue;
    const ux = (b.x - a.x) / ulen, uy = (b.y - a.y) / ulen, uz = (b.z - a.z) / ulen;
    const intervals = [];
    for (const second of secondSpans) for (let j = 1; j < second.points.length; j++) {
      const info = routingSegmentNearest(a, b, second.points[j - 1], second.points[j]);
      if (info.distance >= limit || info.angleDeg > 25) continue;
      const at = p => (p.x - a.x) * ux + (p.y - a.y) * uy + (p.z - a.z) * uz;
      const t1 = at(second.points[j - 1]), t2 = at(second.points[j]);
      const low = Math.max(0, Math.min(t1, t2)), high = Math.min(ulen, Math.max(t1, t2));
      if (high - low > ROUTING_EPS_MM) intervals.push([low, high]);
    }
    intervals.sort((left, right) => left[0] - right[0]);
    let current = null;
    for (const [low, high] of intervals) {
      if (!current) current = [low, high];
      else if (low <= current[1] + ROUTING_EPS_MM) current[1] = Math.max(current[1], high);
      else { total += current[1] - current[0]; current = [low, high]; }
    }
    if (current) total += current[1] - current[0];
  }
  return total;
}

// Пары участков двух кабелей, которые физически лежат на одной оси. Именно
// они дают «общий путь»; решение проектировщика привязывается к ним.
function routingSharedSegmentPairs(firstSpans, secondSpans) {
  const pairs = [];
  for (const first of firstSpans) for (const second of secondSpans)
    if (routingSharedSpan(first.points, second.points)) pairs.push([first.id, second.id]);
  return pairs;
}

function routingDecisionKey(first, second) {
  return first < second ? first + "|" + second : second + "|" + first;
}

// Действующие решения: запись цела и геометрия с момента принятия не менялась.
// Устаревшее решение ничего не закрывает — конфликт возвращается, а рядом
// встаёт замечание «проверьте решение повторно».
function routingActiveDecisions(project) {
  const index = new Map();
  for (const decision of project.routingDecisions || []) {
    if (!routingDecisionValid(decision) || routingDecisionStamp(project, decision) !== decision.geometryStamp) continue;
    const key = routingDecisionKey(decision.cableIds[0], decision.cableIds[1]);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(new Set(decision.segmentIds));
  }
  return index;
}

// Решение закрывает общий путь только той пары участков, которая в нём
// названа. Общий участок, появившийся где-то ещё или выросший за границы
// решения, снова показывается конфликтом.
function routingDecisionCovers(index, firstCableId, secondCableId, firstSegmentId, secondSegmentId) {
  const entries = index.get(routingDecisionKey(firstCableId, secondCableId));
  return !!entries && entries.some(segments => segments.has(firstSegmentId) && segments.has(secondSegmentId));
}

function routingDecisionProblems(project) {
  const issues = [];
  const cableRefs = decision => (decision?.cableIds || []).filter(id => (project.routingCables || []).some(cable => cable.id === id)).map(id => ({ collection: "routingCables", id }));
  for (const decision of project.routingDecisions || []) {
    if (!routingDecisionValid(decision)) { issues.push(routingGeomIssue("decisionInvalid", "routingDecisions", decision?.id, "", cableRefs(decision))); continue; }
    if (routingDecisionStamp(project, decision) !== decision.geometryStamp) {
      // Клик по замечанию ведёт к кабелю решения: там его карточка и
      // перепроверка. Само замечание называет решение, а не пару кабелей.
      issues.push({ ...routingGeomIssue("decisionStale", "routingDecisions", decision.id, "geometryStamp", cableRefs(decision)),
        evidence: { cableIds: decision.cableIds, segmentIds: decision.segmentIds, method: decision.method, author: decision.author } });
    }
  }
  return issues;
}

// Границы общей прокладки на участке первой полилинии: перекрытие второй.
function routingSharedRun(first, second) {
  if (!routingSharedSpan(first, second)) return null;
  for (let i = 1; i < first.length; i++) {
    const a = first[i - 1], b = first[i];
    const length = routingXYZDistance(a, b);
    if (!length) continue;
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length, uz = (b.z - a.z) / length;
    const project = point => {
      const along = (point.x - a.x) * ux + (point.y - a.y) * uy + (point.z - a.z) * uz;
      return { along, distance: Math.hypot(point.x - (a.x + ux * along), point.y - (a.y + uy * along), point.z - (a.z + uz * along)) };
    };
    let low = Infinity, high = -Infinity;
    for (let j = 1; j < second.length; j++) {
      const start = project(second[j - 1]), end = project(second[j]);
      if (start.distance > ROUTING_EPS_MM || end.distance > ROUTING_EPS_MM) continue;
      low = Math.min(low, start.along, end.along);
      high = Math.max(high, start.along, end.along);
    }
    const from = Math.max(0, low), to = Math.min(length, high);
    if (to - from > ROUTING_EPS_MM) return { lengthMm: to - from,
      fromMm: { x: a.x + ux * from, y: a.y + uy * from, z: a.z + uz * from },
      toMm: { x: a.x + ux * to, y: a.y + uy * to, z: a.z + uz * to } };
  }
  return null;
}

/** Общие отрезки двух кабелей — материал для локального решения и границы,
 * которые оно закрывает. Пустой ответ значит «решать нечего». */
export function routingSharedDecisionRuns(project, firstCableId, secondCableId, geometry = buildRoutingGeometry(project, { constraints: false })) {
  const segmentById = new Map(geometry.segments.map(segment => [segment.id, segment]));
  const spansOf = cable => !cable ? [] : cable.walk.map(step => {
    const segment = segmentById.get(step.segmentId);
    if (!segment?.points.length) return null;
    return { id: segment.id, points: step.reverse ? [...segment.points].reverse() : segment.points };
  }).filter(Boolean);
  const cables = project.routingCables || [];
  const first = spansOf(cables.find(cable => cable.id === firstCableId));
  const second = spansOf(cables.find(cable => cable.id === secondCableId));
  const runs = [];
  for (const a of first) for (const b of second) {
    const run = routingSharedRun(a.points, b.points);
    if (run) runs.push({ first: a.id, second: b.id, ...run });
  }
  return runs;
}

/** Точки, где полилиния проходит внутри стены (не касается грани). */
function routingWallInsidePoints(wall, points) {
  const polygon = routingWallPolygon(wall);
  if (!polygon.length) return [];
  const result = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const cuts = [...new Set([0, 1, ...routingLineCuts(a, b, polygon)])].sort((x, y) => x - y);
    for (let k = 0; k + 1 < cuts.length; k++) {
      const t = (cuts[k] + cuts[k + 1]) / 2;
      const point = routingLerp(a, b, t);
      if (!pointInOutline(point, polygon)) continue;
      result.push({ ...point, z: a.z + (b.z - a.z) * t });
    }
  }
  return result;
}

/** Проём покрывает точку стены по положению вдоль неё и по высоте. Граница
 * проёма — не проём: касание кромки требует собственной проверки. */
function routingOpeningCovers(project, wall, point) {
  const length = Math.hypot(wall.bMm.x - wall.aMm.x, wall.bMm.y - wall.aMm.y);
  if (!(length > 0)) return false;
  const ux = (wall.bMm.x - wall.aMm.x) / length, uy = (wall.bMm.y - wall.aMm.y) / length;
  const along = (point.x - wall.aMm.x) * ux + (point.y - wall.aMm.y) * uy;
  const baseMm = project.routingSettings?.floorDatums?.find(datum => datum.schemeId === wall.schemeId)?.baseMm ?? (project.schemes?.length === 1 ? 0 : null);
  for (const opening of openingsInWall(project, wall.id)) {
    const from = Number(opening.atMm), to = from + Number(opening.widthMm);
    if (!(along > from + ROUTING_EPS_MM && along < to - ROUTING_EPS_MM)) continue;
    const low = Number.isFinite(baseMm) ? baseMm + Number(opening.heightAboveFloorMm || 0) : Number(opening.heightAboveFloorMm || 0);
    const high = low + Number(opening.heightMm);
    if (point.z > low + ROUTING_EPS_MM && point.z < high - ROUTING_EPS_MM) return true;
  }
  return false;
}

function routingWallPolygon(wall) {
  if (!(Number(wall.thicknessMm) > 0)) return [];
  wall = wallBodyGeometry(wall);
  const a = wall.aMm; const b = wall.bMm; const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(len > 0)) return [];
  const x = (b.y - a.y) / len * wall.thicknessMm / 2; const y = (a.x - b.x) / len * wall.thicknessMm / 2;
  return [{ x: a.x + x, y: a.y + y }, { x: b.x + x, y: b.y + y }, { x: b.x - x, y: b.y - y }, { x: a.x - x, y: a.y - y }];
}

function routingInsideSpan(a, b, polygon, low, high) {
  const cuts = [...new Set([0, 1, ...routingLineCuts(a, b, polygon)])].sort((x, y) => x - y);
  for (let i = 0; i < cuts.length; i++) {
    const t = i + 1 < cuts.length ? (cuts[i] + cuts[i + 1]) / 2 : cuts[i];
    if (!routingOnPolygon(routingLerp(a, b, t), polygon)) continue;
    const z0 = a.z + (b.z - a.z) * cuts[i]; const z1 = a.z + (b.z - a.z) * (cuts[i + 1] ?? cuts[i]);
    if (Math.max(z0, z1) >= low && Math.min(z0, z1) <= high) return true;
  }
  return false;
}

// Проверяем и внешний край кабеля. В повороте он может зайти в зону,
// даже если ось трассы и обе вершины лежат за её границей.
function routingZoneContact(points, polygon, low, high, radius) {
  const edges = polygon.map(({x,y}) => ({x,y,z:0}));
  const xs = edges.map(p => p.x), ys = edges.map(p => p.y);
  const x0 = Math.min(...xs) - radius, x1 = Math.max(...xs) + radius;
  const y0 = Math.min(...ys) - radius, y1 = Math.max(...ys) + radius;
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    if (Math.max(a.x,b.x) < x0 || Math.min(a.x,b.x) > x1 ||
        Math.max(a.y,b.y) < y0 || Math.min(a.y,b.y) > y1 ||
        Math.max(a.z,b.z) < low-radius || Math.min(a.z,b.z) > high+radius) continue;
    if (routingInsideSpan(a,b,polygon,low,high)) return [a,b];
    if (!(radius > 0)) continue;
    // Расстояние до вертикальной призмы. Внутри высотного диапазона
    // сравниваем проекции, выше и ниже — расстояние до края крышки.
    const cuts = [0,1];
    if (a.z !== b.z) for (const z of [low,high]) {
      const t = (z-a.z)/(b.z-a.z);
      if (t>0 && t<1) cuts.push(t);
    }
    cuts.sort((u,v)=>u-v);
    const relative = t => {
      const p = routingLerp(a,b,t);
      const z = a.z + t * (b.z - a.z);
      return {...p, z: z - Math.max(low, Math.min(high, z))};
    };
    for (let j=1; j<cuts.length; j++) {
      const u=relative(cuts[j-1]), v=relative(cuts[j]);
      if ([u,v].some(p=>Math.abs(p.z)<=radius && routingOnPolygon(p,polygon)) ||
          edges.some((p,k)=>routingSegmentNearest(u,v,p,edges[(k+1)%edges.length],false).distance<=radius)) return [a,b];
    }
  }
  return null;
}

function routingPassageWorld(project, passage, surfaces) {
  const g = passage.geometry;
  const entry = routingPointWorld(project, { id: passage.id, schemeId: passage.schemeId, position: g.entry }, { surfaces }).xyzMm;
  const exit = routingPointWorld(project, { id: passage.id, schemeId: g.toSchemeId || passage.schemeId, position: g.exit }, { surfaces }).xyzMm;
  return { entry, exit };
}

export function routingPassageFits(points, passage, endpoints) {
  if (!endpoints.entry || !endpoints.exit) return false;
  return [endpoints.entry, endpoints.exit].every(point => points.slice(1).some((end, i) => {
    const closest = routingClosestPoint(point, points[i], end);
    return Math.hypot(point.x - closest.x, point.y - closest.y) <= passage.geometry.widthMm / 2 + ROUTING_EPS_MM && Math.abs(point.z - closest.z) <= passage.geometry.heightMm / 2 + ROUTING_EPS_MM;
  }));
}

// Перед записью проверяем только блокирующие нарушения на изменённых
// участках. Полный обход пар трасс остаётся у фоновой проверки.
export function routingEditProblems(project, changedNodes, changedSegments) {
  const geometry = buildRoutingGeometry(project, { constraints: false });
  const errors = geometry.problems.filter(issue => ["position", "surface"].includes(issue.code) &&
    issue.refs.some(ref => ref.collection === "routingNodes" && changedNodes.has(ref.id) ||
      ref.collection === "routingSegments" && changedSegments.has(ref.id)));
  return errors.concat(routingConstraintProblems(project, geometry, changedSegments)
    .filter(issue => issue.code === "forbidden" || issue.code === "selfIntersection"));
}

function routingConstraintProblems(project, geometry, changed = null) {
  const issues = []; const state = routingState(project);
  const decisions = changed ? null : routingActiveDecisions(project);
  const constraints = state.routingConstraints.filter(c => {
    if (routingConstraintValid(c)) return true;
    issues.push(routingGeomIssue("input", "routingConstraints", c.id, "geometry")); return false;
  });
  const segmentById = new Map(geometry.segments.map(s => [s.id, s]));
  const constraintById = new Map(constraints.map(c => [c.id, c]));
  const lineById = new Map(state.routingLines.map(l => [l.id, l]));
  const cableSystems = cable => [...new Set(cable.roles.map(role => lineById.get(role.lineId)?.system).filter(Boolean))];
  const cableSegments = cable => cable.walk.map(step => segmentById.get(step.segmentId)).filter(s => s?.points.length);
  // Физический зазор пары: диаметры кабелей и их место в пучке участка.
  // Раскладка считается один раз на участок — на объекте тысячи пар.
  const layoutBySegment = new Map();
  const segmentLayout = id => {
    if (!layoutBySegment.has(id)) layoutBySegment.set(id, routingSegmentLayout(project, id));
    return layoutBySegment.get(id);
  };
  // Инженерное правило проверяет расстояние между осями магистралей.
  // Физический зазор измеряем по тем же принятым путям, что и в журнале,
  // включая спуски, дуги, стыки и смену места в ряду.
  let savedPaths;
  const physical = cable => {
    savedPaths ||= routingLaidCablePaths(project, geometry);
    const path = savedPaths.get(cable.id);
    return path?.laid ? path.points : routingCablePath(project, cable.id, geometry).points;
  };
  // Внутренняя зона щита — только по явной принадлежности линии. Два кабеля,
  // чьи концы привязаны к одному прибору, сами по себе зону не образуют.
  const cableZone = cable => {
    let internal = null, external = false;
    for (const role of cable.roles || []) {
      const zone = lineById.get(role.lineId)?.settings?.zone;
      if (!zone || zone.kind === "external") { external = true; continue; }
      if (!internal) internal = zone;
      else if (internal.boardUnitId !== zone.boardUnitId) external = true;
    }
    return { internal, external };
  };
  const base = id => geometry.nodes.find(n => n.schemeId === id && Number.isFinite(n.source?.baseMm))?.source.baseMm ?? project.routingSettings?.floorDatums?.find(d => d.schemeId === id)?.baseMm ?? (project.schemes.length === 1 ? 0 : null);
  const passageProblems = new Map();
  if (!changed) for (const c of constraints.filter(c => c.kind === "passage")) {
    let code = null;
    const ends = routingPassageWorld(project, c, geometry.surfaces);
    const wall = wallBodyGeometry((project.walls || []).find(w => w.id === c.geometry.wallId));
    if (!ends.entry || !ends.exit) code = "position";
    else if (c.geometry.wallId) {
      if (!wall || wall.schemeId !== c.schemeId) code = "passageHost";
      else {
        const origin = schemeAnchorOriginMm(project, c.schemeId);
        const side = p => (wall.bMm.x - wall.aMm.x) * (p.y - origin.y - wall.aMm.y) - (wall.bMm.y - wall.aMm.y) * (p.x - origin.x - wall.aMm.x);
        if (side(ends.entry) * side(ends.exit) >= 0 || !routingInsideSpan({ ...ends.entry, x: ends.entry.x - origin.x, y: ends.entry.y - origin.y }, { ...ends.exit, x: ends.exit.x - origin.x, y: ends.exit.y - origin.y }, routingWallPolygon(wall), -Infinity, Infinity)) code = "passageHost";
      }
    } else {
      const a = base(c.schemeId); const b = base(c.geometry.toSchemeId);
      const lower = a < b ? c.schemeId : c.geometry.toSchemeId;
      const slab = state.routingSettings.floorDatums?.find(d => d.schemeId === lower)?.slabMm;
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(slab)) code = "slab";
      else if (a === b || Math.min(ends.entry.z, ends.exit.z) > Math.max(a, b) - slab + ROUTING_EPS_MM || Math.max(ends.entry.z, ends.exit.z) < Math.max(a, b) - ROUTING_EPS_MM) code = "passageHost";
    }
    if (!code && c.confirmation.confirmed !== true) code = "passage";
    if (!code && c.confirmation.geometryStamp !== routingPassageStamp(project, c)) code = "passageStale";
    if (code) {
      // Один открытый пункт на проход: участки, которые на него опираются,
      // перечислены здесь, а не повторяются каждый своим замечанием.
      const dependents = state.routingSegments.filter(segment => segment.passageId === c.id).map(segment => segment.id);
      issues.push({ ...routingGeomIssue(code, "routingConstraints", c.id, "confirmation"),
        evidence: { segments: dependents, ...(c.geometry.wallId ? { wallId: c.geometry.wallId } : { toSchemeId: c.geometry.toSchemeId || null }),
          passageState: c.confirmation?.status || "projected" } });
    }
    passageProblems.set(c.id, code);
  }
  for (const segment of geometry.segments) {
    if (!segment.points.length || changed && !changed.has(segment.id)) continue;
    const passage = constraintById.get(segment.passageId);
    const floors = routingFloorCrossings(project,segment.schemeId,segment.toSchemeId,segment.points);
    issues.push(...floors.problems.map(issue=>routingGeomIssue(issue.code,"routingSegments",segment.id,issue.field,issue.refs)));
    // Проход, у которого есть собственный открытый пункт, уже назвал свои
    // участки; отдельное замечание участка остаётся только там, где геометрия
    // в этот проход не проходит.
    const passageWorld = passage?.kind === "passage" ? routingPassageWorld(project, passage, geometry.surfaces) : null;
    const passageFits = wallId => passage?.kind === "passage" && (wallId ? passage.geometry.wallId === wallId : !passage.geometry.wallId && [passage.schemeId, passage.geometry.toSchemeId].includes(segment.schemeId) && [passage.schemeId, passage.geometry.toSchemeId].includes(segment.toSchemeId))
      && routingPassageFits(segment.points, passage, passageWorld);
    const passageBroken = passage?.kind === "passage" && !!passageProblems.get(passage.id);
    const allowPassage = wallId => passageFits(wallId) && !passageBroken;
    for (const c of constraints.filter(c => c.kind === "forbiddenZone" && floors.schemeIds.includes(c.schemeId))) {
      if (c.settings.system && !state.routingCables.some(cable => cable.walk.some(step => step.segmentId === segment.id) && cableSystems(cable).includes(c.settings.system))) continue;
      const zoneOrigin = schemeAnchorOriginMm(project, c.schemeId);
      const zonePoints = segment.points.map(p => ({ ...p, x: p.x - zoneOrigin.x, y: p.y - zoneOrigin.y }));
      const zBase = base(c.schemeId);
      const low = c.settings.fullHeight === true ? -Infinity : Number.isFinite(zBase) ? zBase + c.geometry.minZMm : null;
      const high = c.settings.fullHeight === true ? Infinity : Number.isFinite(zBase) ? zBase + c.geometry.maxZMm : null;
      if (low === null || high === null) { issues.push(routingGeomIssue("datum", "routingConstraints", c.id)); continue; }
      if (zonePoints.slice(1).some((end, i) => routingInsideSpan(zonePoints[i], end, c.geometry.pointsMm, low, high))) issues.push(routingGeomIssue("forbidden", "routingSegments", segment.id, "constraint:" + c.id, [{ collection: "routingConstraints", id: c.id }]));
    }
    if (changed) continue;
    for (const crossing of floors.crossings) {
      const endpoints = [passage?.schemeId,passage?.geometry.toSchemeId];
      const fitsFloors = endpoints.includes(crossing.lower.schemeId) && endpoints.includes(crossing.upper.schemeId);
      if (fitsFloors && passageBroken && passageFits(null)) continue;
      if (!allowPassage(null) || !fitsFloors) issues.push({...routingGeomIssue("passage", "routingSegments", segment.id, "passageId", [{collection:"schemes",id:crossing.upper.schemeId}]),key:"routing:passage:routingSegments:"+segment.id+":passageId:"+crossing.upper.schemeId});
    }
    if (segment.schemeId !== segment.toSchemeId && !floors.crossings.length && !allowPassage(null) && !(passageBroken && passageFits(null))) issues.push(routingGeomIssue("passage", "routingSegments", segment.id, "passageId"));
    for (const wall of (project.walls || []).filter(w => floors.schemeIds.includes(w.schemeId) && w.heightMm !== 0)) {
      const wallOrigin = schemeAnchorOriginMm(project, wall.schemeId);
      const wallPoints = segment.points.map(p => ({ ...p, x: p.x - wallOrigin.x, y: p.y - wallOrigin.y }));
      const measured = wall.heightMm ?? wallHeightOf(project, wall); const zBase = base(wall.schemeId);
      const zLow = Number.isFinite(zBase) ? zBase : -Infinity;
      const zHigh = Number.isFinite(measured) && Number.isFinite(zBase) ? zBase + measured : Infinity;
      // Проход ищется только там, где полилиния действительно внутри кладки:
      // касание грани — не сквозное пересечение, а проём по высоте и
      // положению снимает пересечение только в своих пределах.
      const inside = routingWallInsidePoints(wall, wallPoints).filter(point => point.z >= zLow - ROUTING_EPS_MM && point.z <= zHigh + ROUTING_EPS_MM);
      const closed = inside.filter(point => !routingOpeningCovers(project, wall, point));
      if (!closed.length) continue;
      // Сломанный проход этой же стены уже назвал участок в своём пункте;
      // отдельное замечание нужно, только если участок в проход не проходит.
      if (allowPassage(wall.id) || passageBroken && passageFits(wall.id)) continue;
      issues.push({...routingGeomIssue("passage", "routingSegments", segment.id, "wall:" + wall.id, [{ collection: "walls", id: wall.id }]),
        evidence: { wallId: wall.id, segments: [segment.id], pointMm: closed[0], openings: openingsInWall(project, wall.id).length }});
    }
  }
  // Одна адресная запись на кабель и зону, без повтора ошибки общей оси.
  for (const c of constraints.filter(c=>c.kind==="forbiddenZone")) {
    const z = base(c.schemeId);
    if (!c.settings.fullHeight && !Number.isFinite(z)) continue;
    const low = c.settings.fullHeight ? -Infinity : z+c.geometry.minZMm;
    const high = c.settings.fullHeight ? Infinity : z+c.geometry.maxZMm;
    const origin = schemeAnchorOriginMm(project,c.schemeId);
    const polygon = c.geometry.pointsMm.map(p=>({x:p.x+origin.x,y:p.y+origin.y}));
    const field = "constraint:"+c.id;
    const blocked = new Set(issues.filter(i=>i.code==="forbidden" && i.field===field).map(i=>i.refs[0].id));
    for (const cable of state.routingCables) {
      if (changed && !cable.walk.some(w=>changed.has(w.segmentId))) continue;
      if (c.settings.system && !cableSystems(cable).includes(c.settings.system)) continue;
      const spans = cableSegments(cable).filter(s=>s.schemeId===c.schemeId || s.toSchemeId===c.schemeId);
      if (!spans.length || spans.some(s=>blocked.has(s.id))) continue;
      const radius = (routingCableLayoutInfo(cable).diameterMm || 0)/2;
      // Не протягиваем призму через горизонтальные участки других этажей.
      savedPaths ||= routingLaidCablePaths(project, geometry);
      const path = savedPaths.get(cable.id);
      const pieces = path?.laid ? path.pieces.filter(piece =>
        piece.schemeId===c.schemeId || piece.toSchemeId===c.schemeId) : spans;
      let contact = null;
      for (const piece of pieces) {
        contact = routingZoneContact(piece.points, polygon, low, high, radius);
        if (contact) break;
      }
      if (!contact) continue;
      let nearest = null, distance = Infinity;
      for (const span of spans) for (let i=1; i<span.points.length; i++) {
        const d = routingSegmentNearest(...contact,span.points[i-1],span.points[i],false).distance;
        if (d<distance) { nearest=span; distance=d; }
      }
      if (!nearest || changed && !changed.has(nearest.id)) continue;
      issues.push(routingGeomIssue("forbidden","routingCables",cable.id,field,
        [{collection:"routingConstraints",id:c.id},{collection:"routingSegments",id:nearest.id}]));
    }
  }
  if (!changed) for (const c of constraints.filter(c => c.kind === "requiredPoint")) {
    const node = c.geometry.nodeId ? state.routingNodes.find(n => n.id === c.geometry.nodeId) : { id: c.id, schemeId: c.schemeId, position: c.geometry.position };
    const point = routingPointWorld(project, node, { surfaces: geometry.surfaces }).xyzMm;
    if (!point) { issues.push(routingGeomIssue("position", "routingConstraints", c.id)); continue; }
    for (const cable of state.routingCables) {
      if (c.settings.system && !cableSystems(cable).includes(c.settings.system)) continue;
      const spans = cableSegments(cable).filter(s => [s.schemeId, s.toSchemeId].includes(c.schemeId));
      if (!spans.length) continue;
      const distance = Math.min(...spans.flatMap(span => span.points.slice(1).map((end, i) => routingXYZDistance(point, routingClosestPoint(point, span.points[i], end)))));
      if (distance > c.settings.toleranceMm + ROUTING_EPS_MM) issues.push(routingGeomIssue("requiredPoint", "routingCables", cable.id, "constraint:" + c.id, [{ collection: "routingConstraints", id: c.id }]));
    }
  }
  // Пространственный отбор: если действующий предел известен и ни одно
  // правило не зависит от способа прокладки, экрана или ввода, то пары
  // участков, чьи габариты дальше предела, не могут дать замечания о
  // расстоянии. Правила с контекстом требуют полного перебора.
  const separationRules = Array.isArray(project.routingSettings?.separationRules) ? project.routingSettings.separationRules : [];
  const generalDistance = project.routingSettings?.systemDistanceMm;
  const spatialCap = Number.isFinite(generalDistance) &&
    separationRules.every(rule => Number.isFinite(rule.distanceMm)) &&
    !separationRules.some(rule => rule.method || rule.entry || rule.screen)
    ? Math.max(generalDistance, ...separationRules.map(rule => rule.distanceMm), 0)
    : Infinity;
  for (let i = 0; i < state.routingCables.length; i++) {
    const cable = state.routingCables[i]; const spans = cableSegments(cable);
    if (changed && !spans.some(span => changed.has(span.id))) continue;
    if (!changed) for (let j = i + 1; j < state.routingCables.length; j++) {
      const other = state.routingCables[j];
      const otherSpans = cableSegments(other);
      const distance = Math.min(...spans.flatMap(a => otherSpans.map(b => routingPolylineDistance(a.points, b.points, spatialCap))));
      if (!Number.isFinite(distance)) continue;
      const nearest = routingClosestCablePair(spans, otherSpans);
      // Способ прокладки — по ближайшим участкам, а не по всему проекту.
      const segmentMethod = id => project.routingSegments?.find(segment => segment.id === id)?.installationProfileSnapshot?.data?.method ?? null;
      const methods = [segmentMethod(nearest?.segmentId), segmentMethod(nearest?.otherSegmentId)].filter(Boolean);
      const separation = routingSeparationBetween(project,cableSystems(cable),cableSystems(other),{methods});
      if (separation.pairs.every(pair=>pair.origin==="same")) continue;
      const zoneA = cableZone(cable), zoneB = cableZone(other);
      if (zoneA.internal && !zoneA.external && zoneB.internal && !zoneB.external) {
        const complete = zoneA.internal.boardUnitId && zoneA.internal.boardUnitId === zoneB.internal.boardUnitId &&
          [zoneA.internal.boundaries, zoneA.internal.conditions, zoneB.internal.boundaries, zoneB.internal.conditions].every(value => typeof value === "string" && value.trim());
        if (complete) continue;
        issues.push({ ...routingGeomIssue("internalZoneIncomplete", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]),
          severity: "incomplete", evidence: { segments: [nearest?.segmentId || null, nearest?.otherSegmentId || null], pointMm: nearest?.pointMm || null,
            zones: [zoneA.internal, zoneB.internal] } });
        continue;
      }
      const limit = separation.distanceMm;
      const sharedPairs = routingSharedSegmentPairs(spans, otherSpans);
      const shared = sharedPairs.length > 0;
      if (separation.contextMissing) {
        const rule = separation.pairs.find(pair => pair.origin === "context");
        issues.push({ ...routingGeomIssue("separationRuleContext", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]),
          severity: "incomplete", evidence: { rule: "separationRules:" + rule.systems.join("/"), requiredMethod: rule.requiredMethod,
            methods, source: rule.source || null, ruleStatus: rule.status || null,
            segments: [nearest?.segmentId || null, nearest?.otherSegmentId || null], pointMm: nearest?.pointMm || null } });
        continue;
      }
      const endNodes = new Set([cable.from?.nodeId, cable.to?.nodeId].filter(Boolean));
      const sharedEquipment = [other.from?.nodeId, other.to?.nodeId].some(id => id && endNodes.has(id));
      // Ввод в оборудование — допустимое исключение только по подтверждённому
      // правилу с источником. Общая точка сама по себе ничего не разрешает.
      const entryRules = separation.pairs.filter(pair => pair.entry === "allowed");
      const entryProven = sharedEquipment && entryRules.length > 0 && entryRules.every(pair => pair.status === "verified" && (String(pair.source || "").trim() || pair.sourceHidden === true));
      if (sharedEquipment && entryRules.length && !entryProven) {
        issues.push({ ...routingGeomIssue("entryRuleUnconfirmed", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]),
          severity: "incomplete", evidence: { rule: "separationRules:" + entryRules[0].systems.join("/"), source: entryRules[0].source || null, ruleStatus: entryRules[0].status || null,
            segments: [nearest?.segmentId || null, nearest?.otherSegmentId || null], pointMm: nearest?.pointMm || null } });
      }
      if (entryProven) continue;
      // Локальное проектное решение закрывает общий путь только своих двух
      // кабелей и только названных участков. Всё, что вне решения, — правило
      // действует в полном объёме.
      if(shared && separation.sharedPath!=="allowed" && !sharedPairs.every(([first, second]) => routingDecisionCovers(decisions, cable.id, other.id, first, second)))
        issues.push({...routingGeomIssue(separation.sharedPath==="forbidden"?"sharedPathForbidden":"sharedPathUnknown","routingCables",cable.id,"cable:"+other.id,[{collection:"routingCables",id:other.id}]),severity:separation.sharedPath==="forbidden"?"error":"incomplete"});
      // Общий путь — отдельное замечание; расстояние для совпавшей геометрии
      // ничего не говорит о сближении.
      if (shared) continue;
      if (separation.screenUnconfirmed) {
        const screen = separation.screens[0]?.screen;
        issues.push({ ...routingGeomIssue("screenUnconfirmed", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]),
          severity: "incomplete", evidence: { rule: "separationRules:" + separation.screens[0].systems.join("/"), screen, source: screen?.source || null, ruleStatus: screen?.status || null,
            segments: [nearest?.segmentId || null, nearest?.otherSegmentId || null], pointMm: nearest?.pointMm || null } });
      }
      if (!Number.isFinite(limit)) { issues.push(routingGeomIssue("distanceMissing", "routingCables", cable.id, "systemDistanceMm", [{ collection: "routingCables", id: other.id }])); continue; }
      if (distance + ROUTING_EPS_MM >= limit) continue;
      const angleDeg = nearest?.angleDeg ?? 0;
      // Параллельное соседство — принятое ограничение; локальное пересечение
      // одним числом не решается и остаётся предметом проверки, а не ошибкой.
      let kind = angleDeg <= 25 ? "parallel" : angleDeg >= 60 ? "crossing" : "oblique";
      const parallelLengthMm = kind === "parallel" ? routingParallelLength(spans, otherSpans, limit) : 0;
      // Подходы к одному прибору с противоположных сторон встречаются в точке:
      // продольного соседства нет, это не параллельная прокладка и не разрыв.
      if (kind === "parallel" && parallelLengthMm <= ROUTING_EPS_MM) {
        if (sharedEquipment) continue;
        kind = "crossing";
      }
      const explicit = separation.pairs.find(pair => pair.origin === "explicit");
      const appliedScreen = separation.screens.find(pair => pair.screen?.status === "verified" && pair.screen?.source && pair.screen?.scope)?.screen;
      // Физический зазор: сначала место кабеля в пучке участка, затем минус
      // радиусы. Неизвестный диаметр не выдумывается — зазор не называется.
      const diameters = [cable, other].map(row => routingCableLayoutInfo(row).diameterMm);
      const laidFirst = physical(cable);
      const laidSecond = physical(other);
      const laidDistanceMm = laidFirst?.length > 1 && laidSecond?.length > 1
        ? routingPolylineDistance(laidFirst, laidSecond) : distance;
      const clearanceMm = diameters.every(Number.isFinite) ? laidDistanceMm - (diameters[0] + diameters[1]) / 2 : null;
      const bundleOffsetMm = [nearest?.segmentId, nearest?.otherSegmentId].map((id, index) => {
        const layout = segmentLayout(id);
        return layout?.configured ? layout.offsets?.get(index ? other.id : cable.id)?.offsetMm ?? null : null;
      });
      const fastening = [nearest?.segmentId, nearest?.otherSegmentId].map(id => segmentLayout(id)?.layout?.fastening?.label || null);
      const evidence = { distanceMm: distance, limitMm: limit, angleDeg, parallelLengthMm, kind,
        segments: [nearest?.segmentId || null, nearest?.otherSegmentId || null], pointMm: nearest?.pointMm || null,
        rule: explicit ? "separationRules:" + explicit.systems.join("/") : "routingSettings.systemDistanceMm",
        source: explicit?.source || "Проектное условие объекта",
        ruleStatus: explicit?.status || "owner",
        ...(explicit?.sourceHidden ? { sourceHidden: true } : {}),
        ...(methods.length ? { installationMethods: methods } : {}),
        ...(appliedScreen ? { screen: appliedScreen } : {}),
        ...(Math.abs(laidDistanceMm - distance) > ROUTING_EPS_MM ? { laidDistanceMm } : {}),
        ...(clearanceMm != null ? { clearanceMm } : {}),
        cableDiametersMm: diameters,
        ...(bundleOffsetMm.some(value => value != null) ? { bundleOffsetMm } : {}),
        ...(fastening.some(Boolean) ? { fastening } : {}),
        ...(sharedEquipment ? { equipmentEntry: true } : {}) };
      if (kind === "parallel") {
        issues.push({ ...routingGeomIssue("systemDistance", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]), evidence });
      } else {
        issues.push({ ...routingGeomIssue("distanceCrossing", "routingCables", cable.id, "cable:" + other.id, [{ collection: "routingCables", id: other.id }]),
          severity: "incomplete", evidence });
      }
    }
    for (let a = 0; a < spans.length; a++) for (let b = a + 2; b < spans.length; b++) {
      const first = spans[a]; const last = spans[b];
      if (changed && !changed.has(first.id) && !changed.has(last.id)) continue;
      if (first.id === last.id || [first.fromNodeId, first.toNodeId].some(id => [last.fromNodeId, last.toNodeId].includes(id))) continue;
      if (routingPolylineDistance(first.points, last.points) < ROUTING_EPS_MM) issues.push({
        ...routingGeomIssue("selfIntersection", "routingCables", cable.id, "",
          [first, last].map(segment => ({ collection: "routingSegments", id: segment.id }))),
        evidence: { segments: [first.id, last.id] },
      });
    }
  }
  return issues;
}

export function routingLedHostStamp(project, markId) {
  const mark = (project.marks || []).find(item => item.id === markId);
  const place = mark && markPlace(project, mark);
  const scheme = findScheme(project, mark?.schemeId);
  const outlines = (project.outlines || []).filter(o => o.schemeId === mark?.schemeId);
  return routingInputStamp({ schemeId: mark?.schemeId, points: place?.points, heightMm: place?.heightAboveFloor, closed: mark?.closed || false,
    ...((mark?.mounting||place?.object?.mounting)?{mounting:mountingGeometryStamp(project,mark.id),path:effectiveMarkPath(project,mark)}:{}),
    scheme: scheme && { scale: scheme.scale, origin: scheme.origin, anchor: scheme.anchor, width: scheme.width, height: scheme.height, wallHeightMm: scheme.wallHeightMm },
    outlines, rooms: (project.rooms || []).filter(r => outlines.some(o => o.roomId === r.id)),
    datum: project.routingSettings?.floorDatums?.find(d => d.schemeId === mark?.schemeId) || null });
}

export function routingLedGeometry(project, sectionId, geometry = buildRoutingGeometry(project)) {
  const section = (project.routingLedSections || []).find(item => item.id === sectionId);
  const mark = (project.marks || []).find(item => item.id === section?.markId);
  const fail = code => ({ lengthMm: null, feedPoints: [], points: [], problems: [routingGeomIssue(code, "routingLedSections", sectionId)] });
  if (!section || !mark) return fail("reference");
  const stamp = routingLedHostStamp(project, mark.id);
  if (section.start.hostGeometryStamp !== stamp || section.end.hostGeometryStamp !== stamp) return fail("hostStale");
  const host = routingLedHostGeometry(project, mark.id, geometry);
  if (host.lengthMm === null) return { ...host, feedPoints: [] };
  const paths = host.points, points = [], total = host.lengthMm;
  const start = section.start.alongMm; const end = section.end.alongMm;
  if (![start, end].every(Number.isFinite) || start < 0 || end <= start || end > total + ROUTING_EPS_MM) return fail("position");
  let along = 0;
  for (let i = 1; i < paths.length; i++) {
    const a = paths[i - 1]; const b = paths[i]; const len = routingXYZDistance(a, b);
    const from = Math.max(start, along); const to = Math.min(end, along + len);
    if (to > from && len > 0) for (const t of [(from - along) / len, (to - along) / len]) {
      const p = { ...routingLerp(a, b, t), z: a.z + (b.z - a.z) * t };
      if (!points.length || routingXYZDistance(points.at(-1), p) > ROUTING_EPS_MM) points.push(p);
    }
    along += len;
  }
  const problems = [];
  const feedPoints = section.feedNodeIds.flatMap(nodeId => {
    const node = geometry.nodes.find(item => item.id === nodeId);
    const raw = project.routingNodes?.find(item => item.id === nodeId);
    if (raw?.host?.binding === "ledAlong") {
      const expected = routingPointAlong(paths, raw.data?.alongMm);
      if (raw.data?.hostGeometryStamp !== stamp) { problems.push(routingGeomIssue("led.geometryChanged", "routingNodes", nodeId, "data.hostGeometryStamp")); return []; }
      if (raw.host.markId !== mark.id || !expected || !node?.xyzMm || raw.data.alongMm < start || raw.data.alongMm > end || routingXYZDistance(expected, node.xyzMm) > ROUTING_EPS_MM) {
        problems.push(routingGeomIssue("led.feedPosition", "routingNodes", nodeId, "data.alongMm")); return [];
      }
    }
    if (!node?.xyzMm || !points.slice(1).some((p, i) => routingXYZDistance(node.xyzMm, routingClosestPoint(node.xyzMm, points[i], p)) < ROUTING_EPS_MM)) { problems.push(routingGeomIssue("led.feedPosition", "routingNodes", nodeId, "position")); return []; }
    return [{ nodeId, xyzMm: node.xyzMm }];
  });
  return { lengthMm: end - start, feedPoints, points, problems };
}


/** Physical host path. Reads only; never cuts marks or creates feed nodes. */
export function routingLedHostGeometry(project, markId, geometry = buildRoutingGeometry(project)) {
  const mark = (project.marks || []).find(item => item.id === markId);
  const fail = code => ({ lengthMm: null, points: [], problems: [routingGeomIssue(code, "marks", markId)] });
  if (!mark || mark.kind !== "line") return fail("reference");
  const place = markPlace(project, mark);
  if(mark.mounting||place.object?.mounting){
    const path=effectiveMarkPath(project,mark);
    if(path.lengthMm===null)return fail("height");
    const paths=[];
    for(const point of path.points){
      const resolved=routingPointWorld(project,{id:mark.id,schemeId:mark.schemeId,position:{xMm:point.x,yMm:point.y,zRef:"floor",offsetMm:point.z}},{surfaces:geometry.surfaces});
      if(!resolved.xyzMm)return {lengthMm:null,points:[],problems:resolved.problems};
      paths.push(resolved.xyzMm);
    }
    return {lengthMm:path.lengthMm,points:paths,problems:[]};
  }
  const mm = place.points.map(p => planFractionToMm(project, mark.schemeId, p));
  if (mm.length < 2 || mm.some(p => !p)) return fail("scale");
  if (mark.closed) mm.push(mm[0]);
  const nodes = mm.map(p => ({ id: mark.id, schemeId: mark.schemeId, position: { xMm: p.x, yMm: p.y, zRef: place.heightAboveFloor === null ? "ceiling" : "floor", offsetMm: place.heightAboveFloor ?? 0 } }));
  const paths = [];
  for (let i = 1; i < nodes.length; i++) {
    const a = routingPointWorld(project, nodes[i - 1], { surfaces: geometry.surfaces }); const b = routingPointWorld(project, nodes[i], { surfaces: geometry.surfaces });
    if (!a.xyzMm || !b.xyzMm) return fail("height");
    const ceiling = nodes[i].position.zRef === "ceiling" ? routingCeilingPath(project, nodes[i - 1], nodes[i], geometry.surfaces, a.source.baseMm) : null;
    if (ceiling?.code) return fail(ceiling.code);
    const vertices = ceiling?.points || [a.xyzMm, b.xyzMm];
    paths.push(...(paths.length ? vertices.slice(1) : vertices));
  }
  const total = paths.slice(1).reduce((sum, p, i) => sum + routingXYZDistance(paths[i], p), 0);
  return { lengthMm: total, points: paths, problems: [] };
}

function routingPointAlong(points, alongMm) {
  if (!Number.isFinite(alongMm) || alongMm < 0) return null;
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = routingXYZDistance(a, b);
    if (length && alongMm <= along + length + ROUTING_EPS_MM) {
      const t = Math.min(1, (alongMm - along) / length);
      return { ...routingLerp(a, b, t), z: a.z + (b.z - a.z) * t };
    }
    along += length;
  }
  return null;
}

export function routingLedPoint(project, markId, alongMm, geometry = buildRoutingGeometry(project)) {
  const host = routingLedHostGeometry(project, markId, geometry);
  const xyzMm = routingPointAlong(host.points, alongMm);
  const mark = project.marks?.find(m => m.id === markId);
  const origin = schemeAnchorOriginMm(project, mark?.schemeId);
  return { xyzMm, position: xyzMm ? { xMm: xyzMm.x - origin.x, yMm: xyzMm.y - origin.y, zRef: "absolute", offsetMm: xyzMm.z } : null,
    hostGeometryStamp: routingLedHostStamp(project, markId), problems: host.problems };
}
