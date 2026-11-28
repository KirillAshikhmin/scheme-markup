// Правка участка ската без состояния интерфейса. Возвращает патч; проверку
// значений и запись объекта по-прежнему делает model.updateOutlineSlope.
export function slopeContourPatch(slope, handle, pointMm) {
  if (!slope || !handle || !Array.isArray(slope.pointsMm)) return null;
  const pointsMm = slope.pointsMm.map((point) => ({ x: point.x, y: point.y }));
  const index = handle.index;
  if (!Number.isInteger(index) || index < 0 || index >= pointsMm.length) return null;
  let edge = slope.edge;
  if (handle.kind === "remove") {
    pointsMm.splice(index, 1);
    // Удалили начало кромки — опорой становится объединённое ребро. При
    // удалении её конца начало остаётся прежним, только индекс сдвигается.
    if (index === edge) edge = (index - 1 + pointsMm.length) % pointsMm.length;
    else if (index < edge) edge -= 1;
  } else if (pointMm && handle.kind === "vertex") {
    pointsMm[index] = { x: pointMm.x, y: pointMm.y };
  } else if (pointMm && handle.kind === "insert") {
    pointsMm.splice(index + 1, 0, { x: pointMm.x, y: pointMm.y });
    if (index < edge) edge += 1;
  } else return null;
  return { pointsMm, edge };
}

/** Простой замкнутый контур: без касаний самого себя и наложенных рёбер. */
export function slopeContourSimple(points) {
  if (!Array.isArray(points) || points.length < 3) return false;
  if (points.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return false;
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const on = (a, b, c) => cross(a, b, c) === 0 &&
    c.x >= Math.min(a.x, b.x) && c.x <= Math.max(a.x, b.x) &&
    c.y >= Math.min(a.y, b.y) && c.y <= Math.max(a.y, b.y);
  const count = points.length;
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    if (a.x === b.x && a.y === b.y) return false;
    const before = points[(i + count - 1) % count];
    if (cross(before, a, b) === 0 && (before.x - a.x) * (b.x - a.x) + (before.y - a.y) * (b.y - a.y) > 0) return false;
    for (let j = i + 1; j < count; j += 1) {
      if (j === i + 1 || (i === 0 && j === count - 1)) continue;
      const c = points[j];
      const d = points[(j + 1) % count];
      const abC = cross(a, b, c);
      const abD = cross(a, b, d);
      const cdA = cross(c, d, a);
      const cdB = cross(c, d, b);
      if ((Math.sign(abC) * Math.sign(abD) < 0 && Math.sign(cdA) * Math.sign(cdB) < 0) ||
          on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return false;
    }
  }
  return true;
}
