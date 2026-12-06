// Те же предварительные условия, что у рёбер планировщика, без полного
// квадратичного перебора вершин с заведомо разными отметками.
const candidatePairKey = (a, b) => a < b ? a + '>' + b : b + '>' + a;

export async function* routingPlannerCandidatePairs(list, onMount, fixed, pointWorld, { epsilon = .001, checkpoint = null } = {}) {
  const mountedByScheme = new Map();
  const vertical = new Map();
  const fixedAfter = new Map();
  const indices = new Map(list.map((vertex, index) => [vertex.key, index]));
  const schemes = new Set(list.map(vertex => vertex.schemeId));
  const mounted = list.map(onMount);
  const worlds = new Map();
  const global = new Map();
  const globalMounted = [];
  let useFallback = false;
  const tick = async () => { if (checkpoint) await checkpoint(); };
  const world = index => {
    if (!worlds.has(index)) worlds.set(index, pointWorld(list[index]));
    return worlds.get(index);
  };
  const column = vertex => JSON.stringify([vertex.schemeId, vertex.position.xMm, vertex.position.yMm]);
  const bucket = (x, y) => x + '/' + y;
  const locked = new Set();
  for (const pair of fixed) {
    const key = candidatePairKey(pair.first, pair.last);
    locked.add(key);
    let first = indices.get(pair.first), last = indices.get(pair.last);
    if (first === undefined || last === undefined || first === last) continue;
    if (first > last) [first, last] = [last, first];
    if (!fixedAfter.has(first)) fixedAfter.set(first, []);
    fixedAfter.get(first).push(last);
  }
  for (let i = 0; i < list.length; i++) {
    await tick();
    const vertex = list[i], col = column(vertex);
    if (!vertical.has(col)) vertical.set(col, []);
    vertical.get(col).push(i);
    if (!mounted[i]) continue;
    if (!mountedByScheme.has(vertex.schemeId)) mountedByScheme.set(vertex.schemeId, []);
    mountedByScheme.get(vertex.schemeId).push(i);
    if (schemes.size < 2) continue;
    const point = world(i);
    if (!point) continue;
    globalMounted.push(i);
    const x = Math.floor(point.x / epsilon), y = Math.floor(point.y / epsilon);
    // На очень больших или нечисловых координатах соседство ячеек нельзя
    // надёжно определить: сохраняем полный перебор между этажами.
    if (![x, y].every(Number.isFinite) || Math.max(Math.abs(x), Math.abs(y)) > 2 ** 42) { useFallback = true; continue; }
    const key = bucket(x, y);
    if (!global.has(key)) global.set(key, []);
    global.get(key).push(i);
  }
  for (let i = 0; i < list.length; i++) {
    await tick();
    const a = list[i], next = new Set(fixedAfter.get(i) || []);
    for (const j of vertical.get(column(a)) || []) if (j > i) next.add(j);
    if (mounted[i]) {
      for (const j of mountedByScheme.get(a.schemeId) || []) if (j > i) next.add(j);
      if (schemes.size > 1) {
        const point = world(i);
        if (point) {
          if (useFallback) {
            for (const j of globalMounted) if (j > i && list[j].schemeId !== a.schemeId) next.add(j);
          } else {
            const x = Math.floor(point.x / epsilon), y = Math.floor(point.y / epsilon);
            // С запасом на округление при переводе миллиметров в ячейки.
            for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
              for (const j of global.get(bucket(x + dx, y + dy)) || []) if (j > i && list[j].schemeId !== a.schemeId) next.add(j);
            }
          }
        }
      }
    }
    for (const j of [...next].sort((a, b) => a - b)) {
      await tick();
      const b = list[j];
      if (a.schemeId !== b.schemeId) {
        const first = world(i), last = world(j);
        if (!first || !last || Math.hypot(first.x - last.x, first.y - last.y) > epsilon) continue;
      }
      const sameColumn = a.schemeId === b.schemeId && a.position.xMm === b.position.xMm && a.position.yMm === b.position.yMm;
      if (!(mounted[i] && mounted[j]) && !sameColumn && !locked.has(candidatePairKey(a.key, b.key))) continue;
      yield [i, j];
    }
  }
}
