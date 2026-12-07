import { routingConcentricBendRadii } from './bundleBends.js';

const bundleGroupEpsilon = 1e-6;
const bundleGroupNumber = n => Number.isFinite(n) && Math.abs(n) <= 1e9;
const bundleGroupFinite = p => p && [p.x, p.y, p.z].every(bundleGroupNumber);
const bundleGroupClose = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= bundleGroupEpsilon;
const bundleGroupRound = n => Math.round(n * 1e6) / 1e6;

/** Части готового пути, которые вообще имеют право образовать плоский поворот:
 * доказанно одноэтажная часть без вертикального перехода. Проверяются ВСЕ
 * segmentIds части по исходной геометрии — piece.schemeId === piece.toSchemeId
 * не достаточно: после обычного сегмента внутри части может лежать межэтажный
 * переход с меткой первого сегмента (передача 7 декабря, пункт 4). */
const bundleGroupPlanarRanges = (path, segmentsById) => {
  const out = [];
  if (!path || typeof path !== 'object') return out;
  if (Array.isArray(path.pieces)) {
    for (const piece of path.pieces) {
      const knownFloor = piece?.schemeId && piece.schemeId === piece.toSchemeId &&
        Array.isArray(piece.segmentIds) && piece.segmentIds.length && segmentsById instanceof Map &&
        piece.segmentIds.every(id => {
          const segment = segmentsById.get(id);
          return segment?.schemeId === piece.schemeId && segment.toSchemeId === piece.schemeId;
        });
      if (!knownFloor) {
        out.push({ edges: [], piece, skipped: 'floorTransition' });
        continue;
      }
      // Подъём разрывает диапазон, но не запрещает следующие за ним
      // потолочные углы. Не склеиваем этажи по устаревшей метке piece.
      let edges = [];
      const flush = () => { if (edges.length) out.push({ edges }); edges = []; };
      for (const edge of piece.edges || []) {
        if (!Array.isArray(edge) || edge.length < 4 || !bundleGroupFinite(edge[0]) || !bundleGroupFinite(edge[1]) ||
            !bundleGroupNumber(edge[2]) || !bundleGroupNumber(edge[3]) || edge[3] < 0 ||
            Math.abs(edge[0].z - edge[1].z) > bundleGroupEpsilon) {
          flush();
          out.push({ edges: [], piece, skipped: 'riserPiece' });
        } else edges.push(edge);
      }
      flush();
    }
    return out;
  }
  if (!Array.isArray(path.edges)) return out;
  return [{ edges: path.edges }];
};

/** Предварительный план согласованных прямых углов по осям и смещениям.
 * Не применяет план и не проверяет другие трассы, препятствия и монтаж.
 * Половина длины каждой стороны зарезервирована соседнему повороту. */
export function routingConcentricBendGroups(paths, options = {}) {
  if (!Array.isArray(paths) || paths.length > 20000 || !options || typeof options !== 'object' || Array.isArray(options))
    return { complete: false, reason: 'input', groups: [], skipped: [] };
  const { visualMinimumMm = 0, segmentsById = null } = options;
  if (!bundleGroupNumber(visualMinimumMm) || visualMinimumMm < 0) return { complete: false, reason: 'input', groups: [], skipped: [] };
  const buckets = new Map();
  const skipped = [];
  let edgeCount = 0;
  const usable = path => {
    const hasFlat = Array.isArray(path.edges) && path.edges.length;
    const hasPieces = Array.isArray(path.pieces) && path.pieces.some(piece => Array.isArray(piece?.edges) && piece.edges.length);
    return hasFlat || hasPieces;
  };
  for (const path of paths) {
    if (typeof path?.cableId !== 'string' || !path.cableId || typeof path.schemeId !== 'string' || !path.schemeId ||
        typeof path.toSchemeId !== 'string' || !path.toSchemeId || !usable(path))
      return { complete: false, reason: 'input', groups: [], skipped: [] };
    let pathEdges = Array.isArray(path.edges) ? path.edges : [];
    edgeCount += pathEdges.length;
    if (edgeCount > 200000) return { complete: false, reason: 'budget', groups: [], skipped: [] };
    for (const edge of pathEdges) if (!Array.isArray(edge) || edge.length < 4 || !bundleGroupFinite(edge[0]) || !bundleGroupFinite(edge[1]) ||
      !bundleGroupNumber(edge[2]) || !bundleGroupNumber(edge[3]) || edge[3] < 0)
      return { complete: false, reason: 'input', groups: [], skipped: [] };
    if (path.schemeId !== path.toSchemeId) { skipped.push({ reason: 'floorTransition', cableId: path.cableId }); continue; }
    const ranges = bundleGroupPlanarRanges(path, segmentsById);
    let rangeEdges = 0;
    for (const range of ranges) {
      if (range.skipped) { skipped.push({ reason: range.skipped, cableId: path.cableId, cornerMm: range.piece?.cornerMm }); continue; }
      const edges = range.edges;
      rangeEdges += edges.length;
      for (let i = 1; i < edges.length; i += 1) {
        const previous = edges[i - 1], next = edges[i], a = previous[0], vertex = previous[1], b = next[1];
        if (!bundleGroupClose(vertex, next[0]) || Math.abs(a.z - vertex.z) > bundleGroupEpsilon || Math.abs(b.z - vertex.z) > bundleGroupEpsilon) continue;
        const inLength = Math.hypot(vertex.x - a.x, vertex.y - a.y);
        const outLength = Math.hypot(b.x - vertex.x, b.y - vertex.y);
        if (!(inLength > bundleGroupEpsilon && outLength > bundleGroupEpsilon)) continue;
        const inDir = { x: (vertex.x - a.x) / inLength, y: (vertex.y - a.y) / inLength };
        const outDir = { x: (b.x - vertex.x) / outLength, y: (b.y - vertex.y) / outLength };
        const cross = inDir.x * outDir.y - inDir.y * outDir.x, dot = inDir.x * outDir.x + inDir.y * outDir.y;
        if (Math.abs(dot) > 1e-9 || Math.abs(Math.abs(cross) - 1) > 1e-9 ||
            Math.min(Math.abs(inDir.x), Math.abs(inDir.y)) > 1e-9 || Math.min(Math.abs(outDir.x), Math.abs(outDir.y)) > 1e-9) continue;
        const forward = [inDir.x, inDir.y, outDir.x, outDir.y].map(bundleGroupRound);
        const backward = [-outDir.x, -outDir.y, -inDir.x, -inDir.y].map(bundleGroupRound);
        const reverse = JSON.stringify(backward) < JSON.stringify(forward);
        const incomingOffset = reverse ? -next[2] : previous[2];
        const outgoingOffset = reverse ? -previous[2] : next[2];
        const firstLength = reverse ? outLength : inLength, secondLength = reverse ? inLength : outLength;
        const sign = (reverse ? -cross : cross) > 0 ? 1 : -1;
        const beforeMm = (firstLength - sign * outgoingOffset) / 2;
        const afterMm = (secondLength - sign * incomingOffset) / 2;
        const key = JSON.stringify([path.schemeId, bundleGroupRound(vertex.x), bundleGroupRound(vertex.y), bundleGroupRound(vertex.z),
          reverse ? backward : forward, bundleGroupRound(incomingOffset - outgoingOffset)]);
        const pointMm = { x: vertex.x - inDir.y * previous[2] - inDir.x * cross * next[2],
          y: vertex.y + inDir.x * previous[2] - inDir.y * cross * next[2], z: vertex.z };
        if (!buckets.has(key)) buckets.set(key, { schemeId: path.schemeId, turn: sign > 0 ? 'left' : 'right', cornerMm: { ...vertex }, rows: [] });
        buckets.get(key).rows.push({ cableId: path.cableId, offsetMm: incomingOffset, minimumMm: Math.max(previous[3], next[3]), beforeMm, afterMm,
          pointMm, turn: cross > 0 ? 'left' : 'right' });
      }
    }
  }
  const groups = [];
  for (const bucket of buckets.values()) {
    if (bucket.rows.length < 2) continue;
    if (new Set(bucket.rows.map(row => row.cableId)).size !== bucket.rows.length) { skipped.push({ reason: 'ambiguous', cornerMm: bucket.cornerMm }); continue; }
    if (bucket.rows.some(row => row.beforeMm < 0 || row.afterMm < 0)) { skipped.push({ reason: 'insufficientSpace', cornerMm: bucket.cornerMm }); continue; }
    const plan = routingConcentricBendRadii(bucket.rows, { turn: bucket.turn, visualMinimumMm });
    if (!plan.complete) { skipped.push({ reason: plan.reason, cornerMm: bucket.cornerMm }); continue; }
    groups.push({ schemeId: bucket.schemeId, cornerMm: bucket.cornerMm, turn: bucket.turn,
      members: plan.radii.map((radius, i) => ({ ...radius, pointMm: bucket.rows[i].pointMm, turn: bucket.rows[i].turn })) });
  }
  return { complete: true, groups, skipped };
}