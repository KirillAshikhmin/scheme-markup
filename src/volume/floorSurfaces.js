// Пол помещения и полосы под стенами лежат на одной отметке. Их напуск
// закрывает щели ручной обводки, но в проёме две грани давали полосы z-buffer.
// Первой поверхности принадлежит пересечение, последующим — ещё свободная
// площадь. Комнаты собираются раньше полос; порядок совпадает с поиском
// помещения по точке. Исходные контуры, высоты и объект не меняются.
import { slopeConvexParts, slopePiecesCut } from "../slopes.js";
import { volumeIsFloor, volumeIsCeiling, volumeIsWall } from "./faces.js";
import { VOLUME_SLAB_MM, volumeSlabFaces } from "./floors.js";
import { VOLUME_LAYER_BASE, VOLUME_PLANE_EPS_MM } from "./measures.js";

const FLOOR_SURFACE_AREA_MIN_MM2 = 1e-6;

function floorSurfaceBounds(points) {
  return {
    minX: Math.min(...points.map(point => point.x)), maxX: Math.max(...points.map(point => point.x)),
    minY: Math.min(...points.map(point => point.y)), maxY: Math.max(...points.map(point => point.y)),
  };
}

function floorSurfaceOverlap(a, b) {
  return Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) > 1e-6 &&
    Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) > 1e-6;
}

function floorSurfaceMask(polygon) {
  // Нулевым ребром нельзя резать соседнюю плоскость. Дубликаты исключаем
  // только из производной геометрии, в том числе у замкнутых обводок.
  const points = polygon.filter((point, index) => {
    const previous = polygon[(index + polygon.length - 1) % polygon.length];
    return Math.hypot(point.x - previous.x, point.y - previous.y) > 1e-8;
  });
  return { bounds: floorSurfaceBounds(points), parts: slopeConvexParts(points, FLOOR_SURFACE_AREA_MIN_MM2) };
}

function floorSurfaceCut(face, mask, covered) {
  let pieces = null;
  let changed = false;
  const z = face.p[0].z;
  for (const prior of covered) {
    if (!floorSurfaceOverlap(mask.bounds, prior.bounds)) continue;
    if (!pieces) pieces = mask.parts.map(points => ({ points: points.map(({ x, y }) => ({ x, y, z })) }));
    for (const cut of prior.parts) {
      const clipped = slopePiecesCut(pieces, cut, FLOOR_SURFACE_AREA_MIN_MM2);
      if (clipped.cut.length) { changed = true; pieces = clipped.pieces; }
      if (!pieces.length) return [];
    }
  }
  if (!changed) return [face];
  return pieces.map(({ points }) => ({ ...face, p: face.n.z < 0 ? points.reverse() : points }));
}

// Комнаты, полосы стен и в последнюю очередь стыки. Каждая отметка
// обрабатывается отдельно. Низ перекрытия и потолки смотрят вниз.
export function volumeFloorSurfaceFaces(faces, { seams = [], rooms = [], voids, capMm } = {}) {
  const covered = new Map();
  const caps = new Map();
  const result = [];
  const holes = (voids || []).map(floorSurfaceMask);
  const outlines = seams.length ? rooms.map(room => floorSurfaceMask(room.pointsMm)) : [];
  // Верх стен закрывает свою часть крыши. Режем совпадения и на
  // Т-стыках самих стен. Собираем маски до прохода потолков.
  const tops = new Map();
  for (const face of faces) {
    if (face.line || face.thing || face.markId || !volumeIsWall(face) || !(face.n.z > 0.999999)) continue;
    const z = face.p[0].z;
    if (!face.p.every(point => Math.abs(point.z - z) < 1e-6)) continue;
    if (!caps.has(z)) caps.set(z, []);
    const mask = floorSurfaceMask(face.p);
    tops.set(face, floorSurfaceCut(face, mask, caps.get(z)));
    caps.get(z).push(mask);
  }
  function add(face, seam) {
    if (tops.has(face)) {
      result.push(...tops.get(face));
      return;
    }
    if (face.line || face.thing || face.markId || face.layer === VOLUME_LAYER_BASE || !face.p?.length) {
      result.push(face);
      return;
    }
    const z = face.p[0].z;
    const floor = face.n.z > 0.999999 && volumeIsFloor(face);
    const ceiling = face.n.z < -0.999999 && volumeIsCeiling(face);
    if (!(floor || ceiling) || !face.p.every(point => Math.abs(point.z - z) < 1e-6)) {
      result.push(face);
      return;
    }
    const mask = floorSurfaceMask(face.p);
    const key = (floor ? "floor" : "ceiling") + z;
    if (!covered.has(key)) {
      const cutVoid = ceiling && capMm > VOLUME_SLAB_MM && Math.abs(z - (capMm - VOLUME_SLAB_MM)) <= VOLUME_PLANE_EPS_MM;
      covered.set(key, [...(cutVoid ? holes : []), ...(ceiling ? caps.get(z) || [] : [])]);
    }
    const prior = covered.get(key);
    // Вставка не должна заходить в третью комнату, в том числе открытую,
    // или конкурировать с верхом сплошной стены на той же отметке.
    const cuts = seam ? [...prior, ...outlines] : prior;
    const parts = floorSurfaceCut(face, mask, cuts);
    result.push(...parts);
    if (parts.length) prior.push(mask);
    if (seam && floor) for (const part of parts) {
      for (const slab of volumeSlabFaces(part.p, z)) add(slab, false);
    }
  }
  for (const face of faces) add(face, false);
  for (const face of seams) add(face, true);
  return result;
}
