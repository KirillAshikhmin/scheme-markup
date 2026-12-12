import { routingConcentricBendRadii } from './bundleBends.js';
import { routingOffsetBendGeometry } from './offsetGeometry.js';

const bundleGroupEpsilon = 1e-6;
const bundleGroupNumber = n => Number.isFinite(n) && Math.abs(n) <= 1e9;
const bundleGroupFinite = p => p && [p.x, p.y, p.z].every(bundleGroupNumber);
const bundleGroupRound = n => Math.round(n * 1e6) / 1e6;

/** Согласуем реальные вершины смещённых линий, а не сырые рёбра маршрута.
 * Плоские полосы одного этажа могут идти на разных высотах: согласуем их
 * центры в XY, сохраняя Z каждой жилы. Иначе наложение независимых дуг
 * разных высот выглядит на плане как переплетение одного коридора.
 * У параллельных прямоугольных поворотов общий центр тогда и только тогда,
 * когда в ортонормированном базисе входа/выхода совпадает сумма координат
 * вершины. Радиусы отличаются на смещение по нормали, а не равны численно.
 * Доступное место берётся ПОСЛЕ склейки и митеров; совместное потребление
 * прямой соседними углами проверяет второй проход routingBundlePaths. */
export function routingConcentricBendGroups(paths, options = {}) {
  if (!Array.isArray(paths) || paths.length > 20000 || !options || typeof options !== 'object' || Array.isArray(options))
    return { complete: false, reason: 'input', groups: [], skipped: [] };
  const { visualMinimumMm = 0, segmentsById = null } = options;
  if (!bundleGroupNumber(visualMinimumMm) || visualMinimumMm < 0) return { complete: false, reason: 'input', groups: [], skipped: [] };
  const buckets = new Map(), skipped = [];
  let edgeCount = 0;
  for (const path of paths) {
    const pieces = Array.isArray(path?.pieces) ? path.pieces : [{ edges: path?.edges }];
    if (typeof path?.cableId !== 'string' || !path.cableId || typeof path.schemeId !== 'string' || !path.schemeId ||
        typeof path.toSchemeId !== 'string' || !path.toSchemeId || !pieces.some(piece => piece?.edges?.length))
      return { complete: false, reason: 'input', groups: [], skipped: [] };
    if (path.schemeId !== path.toSchemeId) { skipped.push({ reason: 'floorTransition', cableId: path.cableId }); continue; }
    for (const piece of pieces) {
      const edges = piece?.edges;
      if (!Array.isArray(edges)) return { complete: false, reason: 'input', groups: [], skipped: [] };
      edgeCount += edges.length;
      if (edgeCount > 200000) return { complete: false, reason: 'budget', groups: [], skipped: [] };
      if (Array.isArray(path.pieces) && !(piece.schemeId === path.schemeId && piece.toSchemeId === path.schemeId &&
          piece.segmentIds?.length && segmentsById instanceof Map && piece.segmentIds.every(id => {
            const segment = segmentsById.get(id);
            return segment?.schemeId === path.schemeId && segment.toSchemeId === path.schemeId;
          }))) {
        skipped.push({ reason: 'floorTransition', cableId: path.cableId });
        continue;
      }
      if (edges.some(edge => !Array.isArray(edge) || edge.length < 4 || !bundleGroupFinite(edge[0]) || !bundleGroupFinite(edge[1]) ||
          !bundleGroupNumber(edge[2]) || !bundleGroupNumber(edge[3]) || edge[3] < 0)) {
        if (!Array.isArray(path.pieces)) return { complete: false, reason: 'input', groups: [], skipped: [] };
        skipped.push({ reason: 'riserPiece', cableId: path.cableId });
        continue;
      }
      if (edges.some(edge => Math.abs(edge[0].z - edge[1].z) > bundleGroupEpsilon))
        skipped.push({ reason: 'riserPiece', cableId: path.cableId });
      const { turns } = routingOffsetBendGeometry(edges);
      for (const bend of turns) {
        if (!bend || bend.spatial) continue;
        const { inDir, outDir, cross, point } = bend;
        if (Math.abs(inDir.x * outDir.x + inDir.y * outDir.y) > 1e-9 ||
            Math.min(Math.abs(inDir.x), Math.abs(inDir.y)) > 1e-9 || Math.min(Math.abs(outDir.x), Math.abs(outDir.y)) > 1e-9) continue;
        const forward = [inDir.x, inDir.y, outDir.x, outDir.y].map(bundleGroupRound);
        const backward = [-outDir.x, -outDir.y, -inDir.x, -inDir.y].map(bundleGroupRound);
        const reverse = JSON.stringify(backward) < JSON.stringify(forward);
        const [ux, uy, vx, vy] = reverse ? backward : forward;
        const sign = (reverse ? -cross : cross) > 0 ? 1 : -1;
        const incoming = point.x * ux + point.y * uy, outgoing = point.x * vx + point.y * vy;
        const key = JSON.stringify([path.schemeId, reverse ? backward : forward, bundleGroupRound(incoming + outgoing)]);
        if (!buckets.has(key)) buckets.set(key, { schemeId: path.schemeId, turn: sign > 0 ? 'left' : 'right', cornerMm: { ...point }, rows: [] });
        // Соседний паспортный изгиб нельзя вытеснить декоративным радиусом
        // пучка. Остаток реальной прямой — верхняя граница этого поворота.
        const before = turns[bend.index - 1], after = turns[bend.index + 1];
        buckets.get(key).rows.push({ cableId: path.cableId, offsetMm: sign * outgoing, minimumMm: bend.minimumMm,
          beforeMm: Math.max(0, bend.beforeMm - (before ? before.minimumMm * before.halfTurn : 0)),
          afterMm: Math.max(0, bend.afterMm - (after ? after.minimumMm * after.halfTurn : 0)),
          pointMm: point, turn: bend.turn, bendIndex: bend.index,
          incomingRange: [incoming - (reverse ? bend.afterMm : bend.beforeMm), incoming],
          outgoingRange: [outgoing, outgoing + (reverse ? bend.beforeMm : bend.afterMm)],
          piece: Array.isArray(path.pieces) ? piece : null });
      }
    }
  }
  // Диагональный ключ задаёт возможный общий центр, но не общий коридор:
  // независимый угол в нескольких метрах может иметь ровно тот же ключ.
  // Связываем только углы с перекрывающимися входными И выходными прямыми.
  // Берём полные прямые, до вычитания радиусов: реальную нехватку места
  // внутри связного пучка по-прежнему диагностирует расчёт ниже.
  const localBuckets = [];
  let overlapChecks = 0;
  const overlaps = (a, b) => Math.max(a[0], b[0]) <= Math.min(a[1], b[1]) + bundleGroupEpsilon;
  for (const bucket of buckets.values()) {
    const pending = new Set(bucket.rows);
    while (pending.size) {
      const first = pending.values().next().value, rows = [first];
      pending.delete(first);
      for (let i = 0; i < rows.length; i++) {
        for (const row of pending) {
          if (++overlapChecks > 2000000) return { complete: false, reason: 'budget', groups: [], skipped };
          if (overlaps(rows[i].incomingRange, row.incomingRange) && overlaps(rows[i].outgoingRange, row.outgoingRange)) {
            rows.push(row);
            pending.delete(row);
          }
        }
      }
      localBuckets.push({ ...bucket, cornerMm: { ...first.pointMm }, rows });
    }
  }
  const groups = [];
  for (const bucket of localBuckets) {
    if (bucket.rows.length < 2) continue;
    if (new Set(bucket.rows.map(row => row.cableId)).size !== bucket.rows.length) { skipped.push({ reason: 'ambiguous', cornerMm: bucket.cornerMm }); continue; }
    const plan = routingConcentricBendRadii(bucket.rows, { turn: bucket.turn, visualMinimumMm });
    if (!plan.complete) { skipped.push({ reason: plan.reason, cornerMm: bucket.cornerMm,
      cableIds: bucket.rows.map(row => row.cableId), members: bucket.rows.map((row, i) => ({
        cableId: row.cableId, pointMm: row.pointMm, bendIndex: row.bendIndex,
        radiusMm: plan.radii?.[i]?.radiusMm, beforeMm: row.beforeMm, afterMm: row.afterMm,
        deficitMm: plan.radii ? Math.max(0, plan.radii[i].radiusMm - Math.min(row.beforeMm, row.afterMm)) : null,
        piece: row.piece,
      })) }); continue; }
    groups.push({ schemeId: bucket.schemeId, cornerMm: bucket.cornerMm, turn: bucket.turn,
      members: plan.radii.map((radius, i) => ({ ...radius, pointMm: bucket.rows[i].pointMm, turn: bucket.rows[i].turn,
        bendIndex: bucket.rows[i].bendIndex, piece: bucket.rows[i].piece })) });
  }
  return { complete: true, groups, skipped };
}
