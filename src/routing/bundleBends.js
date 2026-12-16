/** Наименьший общий радиус, допустимый для каждого кабеля в повороте. */
export function routingSharedBendRadii(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 20000) return { complete: false, reason: 'input' };
  const ids = new Set();
  let radiusMm = 0;
  for (const row of rows) {
    if (typeof row?.cableId !== 'string' || !row.cableId || ids.has(row.cableId) ||
        !Number.isFinite(row.minimumMm) || row.minimumMm < 0 ||
        !Number.isFinite(row.beforeMm) || row.beforeMm < 0 || !Number.isFinite(row.afterMm) || row.afterMm < 0)
      return { complete: false, reason: 'input' };
    ids.add(row.cableId);
    radiusMm = Math.max(radiusMm, row.minimumMm);
  }
  const radii = rows.map(({ cableId }) => ({ cableId, radiusMm }));
  if (rows.some(row => radiusMm > Math.min(row.beforeMm, row.afterMm) + 1e-6))
    return { complete: false, reason: 'insufficientSpace', radii };
  return { complete: true, radii };
}
