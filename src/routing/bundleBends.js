/**
 * Радиусы по осям соседних кабелей для общего прямого угла.
 * offsetMm измеряется слева по ходу движения, beforeMm/afterMm — доступная
 * длина каждой смещённой прямой от её пересечения до соседнего поворота.
 * Это только геометрическое предложение: источники данных, свободное место,
 * разнесение систем и монтаж должны быть проверены вызывающим кодом.
 */
export function routingConcentricBendRadii(rows, options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) return { complete: false, reason: 'input' };
  const { turn, visualMinimumMm = 0 } = options;
  if (!Array.isArray(rows) || !rows.length || rows.length > 20000 ||
      !['left', 'right'].includes(turn) || !Number.isFinite(visualMinimumMm) || visualMinimumMm < 0)
    return { complete: false, reason: 'input' };
  const ids = new Set();
  for (const row of rows) {
    if (typeof row?.cableId !== 'string' || !row.cableId || ids.has(row.cableId) ||
        !Number.isFinite(row.offsetMm) || !Number.isFinite(row.minimumMm) || row.minimumMm < 0 ||
        !Number.isFinite(row.beforeMm) || row.beforeMm < 0 || !Number.isFinite(row.afterMm) || row.afterMm < 0)
      return { complete: false, reason: 'input' };
    ids.add(row.cableId);
  }
  const sign = turn === 'left' ? 1 : -1;
  // Отсчёт от первого кабеля сохраняет точность для мировых координат
  // подготовленных вершин: большой общий сдвиг не меняет радиусы пучка.
  const reference = rows[0].offsetMm;
  const offsets = rows.map(row => sign * (row.offsetMm - reference));
  if (!offsets.every(Number.isFinite)) return { complete: false, reason: 'input' };
  let commonRadiusMm = -Infinity;
  for (const [i, row] of rows.entries()) commonRadiusMm = Math.max(commonRadiusMm, Math.max(row.minimumMm, visualMinimumMm) + offsets[i]);
  const axisRadiusMm = commonRadiusMm + sign * reference;
  if (!Number.isFinite(axisRadiusMm)) return { complete: false, reason: 'input' };
  const radii = rows.map((row, i) => ({ cableId: row.cableId,
    radiusMm: Math.max(row.minimumMm, visualMinimumMm, commonRadiusMm - offsets[i]) }));
  if (radii.some(value => !Number.isFinite(value.radiusMm) || value.radiusMm < 0)) return { complete: false, reason: 'input' };
  if (radii.some((value, i) => value.radiusMm > rows[i].beforeMm + 1e-6 || value.radiusMm > rows[i].afterMm + 1e-6))
    return { complete: false, reason: 'insufficientSpace', radii };
  return { complete: true, radii };
}
