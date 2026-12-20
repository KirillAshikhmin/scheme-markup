// Обводки соседних комнат могут разойтись на несколько сантиметров.
// Сопоставляем только встречные рёбра в пределах их общей длины. Никакого
// расширения по наружному контуру и исправлений самого чертежа.
import { wallVectors } from "../model.js";
import { wallBodyGeometry } from "../wallBodyGeometry.js";
import { volumeAt, volumeClockwise, volumeFace, volumePainted } from "./faces.js";
import { VOLUME_CEILING_RGB, VOLUME_FLOOR_RGB } from "./measures.js";
import { VOLUME_FLOOR_LAP, VOLUME_SUN_PROBE_MM, VOLUME_WALL_SAME_DEG, volumeRoomKey } from "./shapes.js";

const SEAM_COS = Math.cos(VOLUME_WALL_SAME_DEG * Math.PI / 180);
const SEAM_EPS = 1e-6;

function seamEdge(a, b) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length < SEAM_EPS) return null;
  const x = (b.x - a.x) / length, y = (b.y - a.y) / length;
  return {
    a, b, length,
    along: p => (p.x - a.x) * x + (p.y - a.y) * y,
    across: p => (p.x - a.x) * y - (p.y - a.y) * x,
    point: (t, d) => ({ x: a.x + x * t + y * d, y: a.y + y * t - x * d }),
  };
}

// Более широкий промежуток разрешён лишь в пределах реальной перегородки.
// Учитываем смещение оси и ограничиваем длину вставки торцами стены.
function seamRanges(edge, other, walls = [], reach = VOLUME_SUN_PROBE_MM) {
  const start = edge.along(other.b), end = edge.along(other.a);
  if (end - start < other.length * SEAM_COS) return [];
  const from = Math.max(0, start), to = Math.min(edge.length, end);
  if (to - from < SEAM_EPS) return [];
  const d = edge.across(other.b);
  const slope = (edge.across(other.a) - d) / (end - start);
  const gap = t => d + (t - start) * slope;
  const min = Math.min(gap(from), gap(to)), max = Math.max(gap(from), gap(to));
  if (max < SEAM_EPS || min > reach + SEAM_EPS) return [];
  const ranges = [];
  function add(lo, hi, limit) {
    // Расходящиеся рёбра могут пересекаться. За пересечением уже есть
    // покрытие. В противоположную сторону не выходим за допуск обводки.
    if (Math.abs(slope) > 1e-12) {
      const zero = start - d / slope, far = start + (limit - d) / slope;
      lo = Math.max(lo, Math.min(zero, far));
      hi = Math.min(hi, Math.max(zero, far));
    }
    if (hi - lo < SEAM_EPS || gap((lo + hi) / 2) > limit + SEAM_EPS) return;
    const line = fraction => [lo, hi].map(t => edge.point(t, Math.max(0, gap(t)) * fraction));
    ranges.push([line(0), line(0.5), line(1)]);
  }
  if (max > VOLUME_SUN_PROBE_MM + SEAM_EPS) {
    for (const wall of walls) {
      const width = Number(wall.thicknessMm);
      if (min > width + 2 * VOLUME_FLOOR_LAP) continue;
      const a = edge.along(wall.aMm), b = edge.along(wall.bMm);
      const lo = Math.max(from, Math.min(a, b)), hi = Math.min(to, Math.max(a, b));
      if (hi - lo < SEAM_EPS) continue;
      const da = edge.across(wall.aMm), db = edge.across(wall.bMm);
      if (Math.abs(a - b) < Math.hypot(a - b, da - db) * SEAM_COS) continue;
      const touches = t => {
        const axis = da + (db - da) * (t - a) / (b - a);
        return Math.max(Math.abs(axis), Math.abs(gap(t) - axis)) <= width / 2 + VOLUME_FLOOR_LAP + SEAM_EPS;
      };
      if (touches(lo) && touches(hi)) add(lo, hi, width + 2 * VOLUME_FLOOR_LAP);
    }
  }
  if (min <= VOLUME_SUN_PROBE_MM + SEAM_EPS) add(from, to, VOLUME_SUN_PROBE_MM);
  return ranges;
}

export function volumeRoomSeams(rooms, walls, flatCeilings, { roofOff, storeyMm, wallHeights }) {
  const result = [];
  const bodies = walls.map(wallBodyGeometry);
  const reach = Math.max(VOLUME_SUN_PROBE_MM, ...bodies.map(w => Number(w.thicknessMm) + 2 * VOLUME_FLOOR_LAP));
  const ends = [];
  function strip(owner, line, middle, floor, ceiling) {
    const points = volumeClockwise([...line, middle[1], middle[0]]);
    const room = volumeRoomKey(owner);
    if (floor) result.push(volumePainted(volumeFace(points.map(p => volumeAt(p, 0)), VOLUME_FLOOR_RGB,
      { normal: { x: 0, y: 0, z: 1 }, room }), owner.floorRgb, "floor"));
    if (ceiling) result.push(volumePainted(volumeFace(points.map(p => volumeAt(p, owner.heightMm)).reverse(), VOLUME_CEILING_RGB,
      { normal: { x: 0, y: 0, z: -1 }, both: !roofOff, room }), owner.ceilingRgb, "ceiling"));
  }
  const edges = rooms.map(({ pointsMm }) => pointsMm.map((a, i) => seamEdge(a, pointsMm[(i + 1) % pointsMm.length])).filter(Boolean));
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i], b = rooms[j];
    const floor = a.hasFloor && b.hasFloor;
    const ceiling = flatCeilings.has(a) && flatCeilings.has(b);
    if (!floor && !ceiling) continue;
    for (const edge of edges[i]) for (const other of edges[j]) {
      for (const [left, middle, right] of seamRanges(edge, other, bodies, reach)) {
        strip(a, left, middle, floor, ceiling);
        strip(b, right, middle, floor, ceiling);
        for (const end of [seamEdge(left[0], right[0]), seamEdge(right[1], left[1])]) {
          if (end) ends.push({ end, a, b, floor, ceiling: ceiling && a.heightMm === b.heightMm });
        }
        // Перепад отделки в пределах этажа. Над двусветным залом соседняя
        // комната этажом выше может быть открыта в него.
        if (ceiling && a.heightMm !== b.heightMm && Math.max(a.heightMm, b.heightMm) <= storeyMm) {
          const [p, q] = middle;
          const owner = a.heightMm > b.heightMm ? a : b;
          result.push(volumePainted(volumeFace([volumeAt(p, a.heightMm), volumeAt(q, a.heightMm),
            volumeAt(q, b.heightMm), volumeAt(p, b.heightMm)], VOLUME_CEILING_RGB,
          { both: true, room: volumeRoomKey(owner) }), owner.ceilingRgb, "ceiling"));
        }
      }
    }
  }
  // При встрече трёх комнат торец упирается в контур третьей, при
  // встрече четырёх — в другой торец. Повторно торцы уже не наращиваем.
  for (const [index, joint] of ends.entries()) {
    function close(other, floor, ceiling) {
      if (!floor && !ceiling) return;
      for (const [left, , right] of seamRanges(joint.end, other)) {
        strip(joint.a, left, right, floor, ceiling);
      }
    }
    for (const [i, room] of rooms.entries()) {
      if (joint.a === room || joint.b === room) continue;
      const ceiling = joint.ceiling && flatCeilings.has(room) && joint.a.heightMm === room.heightMm;
      for (const edge of edges[i]) close(edge, joint.floor && room.hasFloor, ceiling);
    }
    for (let k = 0; k < index; k++) {
      const other = ends[k];
      close(other.end, joint.floor && other.floor, joint.ceiling && other.ceiling && joint.a.heightMm === other.a.heightMm);
    }
  }
  // Где парной обводки нет, зазор может заканчиваться на ближайшей
  // грани стены. Напуск под стеной уже учтён при вычитании поверхностей.
  for (const wall of bodies) {
    const v = wallVectors(wall);
    if (!v) continue;
    for (const sign of [-1, 1]) {
      const offset = Number(wall.thicknessMm) * sign / 2;
      const side = p => ({ x: Number(p.x) + v.n.x * offset, y: Number(p.y) + v.n.y * offset });
      const face = sign > 0 ? seamEdge(side(wall.aMm), side(wall.bMm)) : seamEdge(side(wall.bMm), side(wall.aMm));
      if (!face) continue;
      for (const [i, room] of rooms.entries()) {
        const ceiling = flatCeilings.has(room) && wallHeights.get(wall.id) >= room.heightMm;
        if (!room.hasFloor && !ceiling) continue;
        for (const edge of edges[i]) {
          for (const [near, , far] of seamRanges(face, edge)) {
            strip(room, far, near, room.hasFloor, ceiling);
          }
        }
      }
    }
  }
  return result;
}
