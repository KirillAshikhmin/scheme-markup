// Предварительное сравнение фактически показанных пространственных путей.
// Сами полилинии не подтверждают монтаж, перегородки и точность сглаживания.
const corridorEpsilon = 1e-6;
const corridorIncludeAll = () => true;
const corridorFinitePoint = point => point && [point.x, point.y, point.z].every(Number.isFinite);
const corridorLength = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const corridorBox = (a, b) => ({
  minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x),
  minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y),
  minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z),
});
const corridorNear = (a, b, distance) => !(
  a.maxX + distance < b.minX || b.maxX + distance < a.minX ||
  a.maxY + distance < b.minY || b.maxY + distance < a.minY ||
  a.maxZ + distance < b.minZ || b.maxZ + distance < a.minZ
);

// Интервальное дерево не перебирает каждый раз весь давний участок длинной
// линии. В каждом поддереве хранится крайняя правая граница отрезков.
function corridorEdgeTree(edges, start = 0, end = edges.length) {
  if (start >= end) return null;
  if (end - start === 1) return { minX: edges[start].box.minX, maxX: edges[start].box.maxX, edge: edges[start] };
  const mid = Math.floor((start + end) / 2);
  const left = corridorEdgeTree(edges, start, mid), right = corridorEdgeTree(edges, mid, end);
  return { minX: left.minX, maxX: Math.max(left.maxX, right.maxX), left, right };
}

function corridorEdgeCandidates(tree, low, high, counter, maxVisits) {
  const result = [];
  const stack = tree ? [tree] : [];
  while (stack.length) {
    if (counter.visits >= maxVisits) return null;
    counter.visits++;
    const node = stack.pop();
    if (node.maxX < low || node.minX > high) continue;
    if (node.edge) result.push(node.edge);
    else { stack.push(node.right); stack.push(node.left); }
  }
  return result;
}

function corridorClosest(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const square = dx * dx + dy * dy + dz * dz;
  const projection = (point.x - a.x) * dx + (point.y - a.y) * dy + (point.z - a.z) * dz;
  if (!Number.isFinite(square) || !Number.isFinite(projection)) return null;
  const t = square ? Math.max(0, Math.min(1, projection / square)) : 0;
  return { x: a.x + dx * t, y: a.y + dy * t, z: a.z + dz * t };
}

// Векторное произведение сохраняет малый угол между длинными отрезками:
// вычитание квадратов скалярных произведений здесь неустойчиво.
function corridorNearest(a, b, c, d) {
  let best = null;
  let invalid = false;
  const consider = (first, second) => {
    if (!first || !second) { invalid = true; return; }
    const distance = corridorLength(first, second);
    if (!Number.isFinite(distance)) { invalid = true; return; }
    if (!best || distance < best.distance) best = { first, second, distance };
  };
  consider(a, corridorClosest(a, c, d)); consider(b, corridorClosest(b, c, d));
  consider(corridorClosest(c, a, b), c); consider(corridorClosest(d, a, b), d);
  const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const v = { x: d.x - c.x, y: d.y - c.y, z: d.z - c.z };
  const w = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
  const dot = (one, two) => one.x * two.x + one.y * two.y + one.z * two.z;
  const cross = (one, two) => ({ x: one.y * two.z - one.z * two.y, y: one.z * two.x - one.x * two.z, z: one.x * two.y - one.y * two.x });
  const normal = cross(u, v), denominator = dot(normal, normal);
  if (!Number.isFinite(denominator)) return null;
  if (denominator > 0 && Number.isFinite(denominator)) {
    const s = dot(cross(w, v), normal) / denominator;
    const t = dot(cross(w, u), normal) / denominator;
    if (!Number.isFinite(s) || !Number.isFinite(t)) return null;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) consider(
      { x: a.x + s * u.x, y: a.y + s * u.y, z: a.z + s * u.z },
      { x: c.x + t * v.x, y: c.y + t * v.y, z: c.z + t * v.z },
    );
  }
  return invalid ? null : best;
}

/**
 * Оценка показанных полилиний. Возвращает все найденные пары и отдельные
 * удалённые места внутри одной схемы; complete=false запрещает считать
 * отсутствие записей успехом. Это полнота расчёта, а не приёмка монтажа.
 * Функция separation получает два исходных описания кабелей и возвращает
 * {distanceMm}; отсутствие проектного правила остаётся неизвестным.
 */
export function assessRoutingCorridors(paths, { separation, includePair = corridorIncludeAll, maxChecks = 2000000, maxCandidates = 10000000, maxEdges = 200000, placeRadiusMm = 150 } = {}) {
  const reasons = new Set();
  const problems = [];
  let checks = 0;
  let candidates = 0;
  let assessedPairs = 0;
  let edgeCount = 0;
  const finish = () => ({ complete: reasons.size === 0, scope: 'sameSchemeOnly', reasons: [...reasons], assessedPairs, checks, candidates, edgeCount, problems });
  if (!Array.isArray(paths) || typeof separation !== 'function' || typeof includePair !== 'function' || !Number.isSafeInteger(maxChecks) || maxChecks < 0 ||
      !Number.isSafeInteger(maxCandidates) || maxCandidates < 0 || !Number.isSafeInteger(maxEdges) || maxEdges < 0 ||
      !Number.isFinite(placeRadiusMm) || placeRadiusMm <= 0 ||
      paths.some(path => typeof path?.id !== 'string' || !path.id) || new Set(paths.map(path => path.id)).size !== paths.length) {
    reasons.add('input'); return finish();
  }
  const prepared = [];
  for (const path of paths) {
    const pathReasons = new Set();
    const diameter = Number.isFinite(path.diameterMm) && path.diameterMm > 0 ? path.diameterMm : null;
    if (diameter == null) pathReasons.add('diameterMissing');
    const pieces = [];
    if (!Array.isArray(path.pieces) || !path.pieces.length) pathReasons.add('input');
    for (const piece of Array.isArray(path.pieces) ? path.pieces : []) {
      if (!piece?.schemeId || !Array.isArray(piece.points) || piece.points.length < 2 || !piece.points.every(corridorFinitePoint)) { pathReasons.add('input'); continue; }
      if (piece.toSchemeId && piece.toSchemeId !== piece.schemeId) { pathReasons.add('floorTransition'); continue; }
      const edges = [];
      for (let i = 1; i < piece.points.length; i++) {
        const a = piece.points[i - 1], b = piece.points[i];
        const length = corridorLength(a, b);
        if (!Number.isFinite(length)) { pathReasons.add('input'); continue; }
        if (length <= corridorEpsilon) continue;
        if (edgeCount >= maxEdges) { reasons.add('budget'); return finish(); }
        edgeCount++;
        edges.push({ a, b, box: corridorBox(a, b) });
      }
      if (!edges.length) { pathReasons.add('input'); continue; }
      const bounds = edges.reduce((box, edge) => ({
        minX: Math.min(box.minX, edge.box.minX), maxX: Math.max(box.maxX, edge.box.maxX),
        minY: Math.min(box.minY, edge.box.minY), maxY: Math.max(box.maxY, edge.box.maxY),
        minZ: Math.min(box.minZ, edge.box.minZ), maxZ: Math.max(box.maxZ, edge.box.maxZ),
      }), { ...edges[0].box });
      edges.sort((a, b) => a.box.minX - b.box.minX);
      pieces.push({ schemeId: piece.schemeId, edges, bounds, tree: corridorEdgeTree(edges) });
    }
    prepared.push({ path, diameter, pieces, reasons: pathReasons });
  }
  const treeCounter = { visits: 0 };
  const maxTreeVisits = Math.min(Number.MAX_SAFE_INTEGER, maxCandidates * 64 + 2048);
  for (let i = 0; i < prepared.length; i++) for (let j = i + 1; j < prepared.length; j++) {
    const first = prepared[i], second = prepared[j];
    let included = false;
    try { included = includePair(first.path, second.path); } catch { reasons.add('input'); continue; }
    if (included !== true && included !== false) { reasons.add('input'); continue; }
    if (!included) continue;
    for (const reason of first.reasons) if (reason !== 'diameterMissing') reasons.add(reason);
    for (const reason of second.reasons) if (reason !== 'diameterMissing') reasons.add(reason);
    if (!first.pieces.some(one => second.pieces.some(two => one.schemeId === two.schemeId))) continue;
    assessedPairs++;
    if (first.diameter == null || second.diameter == null) reasons.add('diameterMissing');
    let rule = null;
    try { rule = separation(first.path, second.path); } catch { reasons.add('separationMissing'); }
    const limit = Number.isFinite(rule?.distanceMm) && rule.distanceMm >= 0 ? rule.distanceMm : null;
    if (limit == null || rule?.contextMissing) reasons.add('separationMissing');
    const contactLimit = first.diameter != null && second.diameter != null ? (first.diameter + second.diameter) / 2 : 0;
    if (!Number.isFinite(contactLimit)) { reasons.add('input'); continue; }
    const searchLimit = Math.max(limit ?? 0, contactLimit);
    if (!(searchLimit > 0)) continue;
    const places = [];
    for (const one of first.pieces) for (const two of second.pieces) {
      if (one.schemeId !== two.schemeId || !corridorNear(one.bounds, two.bounds, searchLimit)) continue;
      for (const a of one.edges) {
        const nearby = corridorEdgeCandidates(two.tree, a.box.minX - searchLimit, a.box.maxX + searchLimit, treeCounter, maxTreeVisits);
        if (!nearby) { reasons.add('budget'); return finish(); }
        for (const b of nearby) {
          if (candidates >= maxCandidates) { reasons.add('budget'); return finish(); }
          candidates++;
          if (!corridorNear(a.box, b.box, searchLimit)) continue;
          if (checks >= maxChecks) { reasons.add('budget'); return finish(); }
          checks++;
          const nearest = corridorNearest(a.a, a.b, b.a, b.b);
          if (!nearest) { reasons.add('input'); continue; }
          const overlap = contactLimit > 0 && nearest.distance < contactLimit - corridorEpsilon;
          const tooClose = limit != null && !rule?.contextMissing && nearest.distance < limit - corridorEpsilon;
          if (!overlap && !tooClose) continue;
          const point = { x: (nearest.first.x + nearest.second.x) / 2, y: (nearest.first.y + nearest.second.y) / 2, z: (nearest.first.z + nearest.second.z) / 2 };
          const existing = places.find(place => place.schemeId === one.schemeId && corridorLength(place.pointMm, point) <= placeRadiusMm);
          const row = { cableIds: [first.path.id, second.path.id], schemeId: one.schemeId, pointMm: point,
            distanceMm: nearest.distance, clearanceMm: first.diameter != null && second.diameter != null ? nearest.distance - contactLimit : null,
            limitMm: limit, overlap, separation: tooClose };
          if (!existing) { places.push(row); problems.push(row); }
          else if (nearest.distance < existing.distanceMm) Object.assign(existing, row);
          else { existing.overlap ||= overlap; existing.separation ||= tooClose; }
        }
      }
    }
  }
  return finish();
}
