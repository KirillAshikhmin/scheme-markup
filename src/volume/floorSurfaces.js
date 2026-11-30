// Пол помещения и полосы под стенами лежат на одной отметке. Их напуск
// закрывает щели ручной обводки, но в проёме две грани давали полосы z-buffer.
// Первой поверхности принадлежит пересечение, последующим — ещё свободная
// площадь. Комнаты собираются раньше полос; порядок совпадает с поиском
// помещения по точке. Исходные контуры, высоты и объект не меняются.
import { slopeConvexParts, slopePiecesCut } from "../slopes.js";
import { volumeIsFloor } from "./faces.js";
import { VOLUME_LAYER_BASE } from "./measures.js";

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

export function volumeFloorSurfaceFaces(faces) {
  const covered = [];
  const result = [];
  for (const face of faces) {
    const z = face.p?.[0]?.z;
    if (face.line || face.thing || face.markId || face.layer === VOLUME_LAYER_BASE || !volumeIsFloor(face) ||
      !(face.n?.z > 0.999999) || !face.p?.every(point => Math.abs(point.z - z) < 1e-6)) {
      result.push(face);
      continue;
    }
    const bounds = floorSurfaceBounds(face.p);
    const overlaps = covered.filter(item => Math.abs(item.z - z) < 1e-6 && floorSurfaceOverlap(bounds, item.bounds));
    // Ручной контур может замыкаться повтором первой точки или содержать
    // соседние дубликаты. Нулевое ребро нельзя использовать как полуплоскость.
    // Убираем его только из производной геометрии резки.
    const points = face.p.filter((point, index, list) => {
      const previous = list[(index + list.length - 1) % list.length];
      return point.x !== previous.x || point.y !== previous.y;
    });
    const parts = slopeConvexParts(points, FLOOR_SURFACE_AREA_MIN_MM2);
    let pieces = null;
    let changed = false;
    for (const prior of overlaps) {
      if (!pieces) pieces = parts.map(points => ({ points: points.map(point => ({ x: point.x, y: point.y, z })) }));
      for (const cut of prior.parts) {
        const clipped = slopePiecesCut(pieces, cut, FLOOR_SURFACE_AREA_MIN_MM2);
        if (clipped.cut.length) { changed = true; pieces = clipped.pieces; }
        if (!pieces.length) break;
      }
      if (!pieces.length) break;
    }
    if (changed) for (const piece of pieces) result.push({ ...face, p: piece.points });
    else result.push(face);
    // Храним исходное покрытие: его объединение совпадает с объединением
    // оставленных кусков. Это не даёт числу последующих резов расти от резки.
    covered.push({ z, bounds, parts });
  }
  return result;
}
