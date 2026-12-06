import test from 'node:test';
import assert from 'node:assert/strict';
import { routingPlannerCandidatePairs } from '../src/routing/plannerCandidates.js';

const key = (a, b) => a < b ? a + '>' + b : b + '>' + a;
async function collect(list, fixed = []) {
  const found = [];
  for await (const pair of routingPlannerCandidatePairs(list, vertex => vertex.mounted, fixed, vertex => vertex.world)) found.push(pair);
  return found;
}
function full(list, fixed = []) {
  const locked = new Set(fixed.map(pair => key(pair.first, pair.last))), found = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    if (a.schemeId !== b.schemeId && (!a.world || !b.world || Math.hypot(a.world.x - b.world.x, a.world.y - b.world.y) > .001)) continue;
    const vertical = a.schemeId === b.schemeId && a.position.xMm === b.position.xMm && a.position.yMm === b.position.yMm;
    if (!(a.mounted && b.mounted) && !vertical && !locked.has(key(a.key, b.key))) continue;
    found.push([i, j]);
  }
  return found;
}

test('индекс не пропускает и не переставляет подходящие пары относительно полного перебора', async () => {
  let state = 42;
  const random = () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let run = 0; run < 200; run++) {
    const count = 2 + Math.floor(random() * 40), list = [];
    for (let i = 0; i < count; i++) {
      const schemeId = String(Math.floor(random() * 3)), x = Math.floor(random() * 6), y = Math.floor(random() * 6);
      list.push({ key: 'v' + String(i).padStart(3, '0'), schemeId, position: { xMm: x, yMm: y }, mounted: random() < .3,
        world: random() < .05 ? null : { x: x + (schemeId === '2' ? .0009 : 0), y } });
    }
    const fixed = Array.from({ length: 5 }, () => ({ first: list[Math.floor(random() * count)].key, last: list[Math.floor(random() * count)].key }));
    assert.deepEqual(await collect(list, fixed), full(list, fixed), 'случай ' + run);
  }
});

test('вертикали, закреплённые рёбра и допуск совмещения этажей учитываются отдельно', async () => {
  const v = (key, schemeId, x, y, mounted, worldX = x) => ({ key, schemeId, position: { xMm: x, yMm: y }, mounted, world: { x: worldX, y } });
  const list = [v('a', '1', 0, 0, true), v('b', '1', 0, 0, false), v('c', '1', 4, 0, false),
    v('d', '2', 10, 0, true, .0009), v('e', '2', 11, 0, true, .0011), v('f', '2', 12, 0, false, 0)];
  const fixed = [{ first: 'b', last: 'c' }, { first: 'a', last: 'f' }, { first: 'c', last: 'f' }];
  assert.deepEqual(await collect(list, fixed), full(list, fixed));
  assert.deepEqual((await collect(list, fixed)).filter(([a]) => a === 0), [[0, 1], [0, 3], [0, 5]]);
});

test('индекс отдаёт управление и не скрывает отмену при построении', async () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ key: String(i), schemeId: '1', position: { xMm: i, yMm: 0 }, mounted: true }));
  let checks = 0;
  await assert.rejects(async () => {
    for await (const _ of routingPlannerCandidatePairs(list, vertex => vertex.mounted, [], vertex => vertex.world, {
      checkpoint: async () => { if (++checks === 10) throw new Error('cancel'); },
    })) { /* consume */ }
  }, /cancel/);
});

test('слишком большие координаты не теряют совпадающие пары этажей', async () => {
  const list = [
    { key: 'a', schemeId: '1', position: { xMm: 0, yMm: 0 }, mounted: true, world: { x: 1e16, y: 0 } },
    { key: 'b', schemeId: '2', position: { xMm: 1, yMm: 0 }, mounted: true, world: { x: 1e16, y: 0 } },
  ];
  assert.deepEqual(await collect(list), [[0, 1]]);
});
