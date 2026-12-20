import test from 'node:test';
import assert from 'node:assert/strict';
import { routingOffsetBendGeometry } from '../src/routing/offsetGeometry.js';

const point = (x, y, z) => ({ x, y, z });

test('подъём на углу двух рядов проходит через их смещённое пересечение без S-перехода', () => {
  for (const reverse of [false, true]) for (const turnDeg of [0, 90, 180, 270]) {
    const edges = [
      [point(500, 0, 1000), point(0, 0, 1000), -80, 60],
      [point(0, 0, 1000), point(0, 0, 2700), -80, 60],
      [point(0, 0, 2700), point(0, -1000, 2700), 80, 60],
    ];
    const angle = turnDeg * Math.PI / 180, cos = Math.round(Math.cos(angle)), sin = Math.round(Math.sin(angle));
    const rotate = p => ({ ...p, x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });
    const rotated = edges.map(([a, b, offset, radius]) => [rotate(a), rotate(b), offset, radius]);
    const input = reverse ? rotated.toReversed().map(([a, b, offset, radius]) => [b, a, -offset, radius]) : rotated;
    const before = structuredClone(input);
    const result = routingOffsetBendGeometry(input);
    assert.deepEqual(input, before);
    assert.equal(result.turns.filter(p => p?.spatial).length, 2);
    assert.ok(!result.problems.some(p => p.reason === 'offsetTransition'));
    const expected = [point(500, 80, 1000), point(80, 80, 1000), point(80, 80, 2700), point(80, -1000, 2700)].map(rotate);
    assert.deepEqual(result.straight.map(({ x, y, z }) => ({ x, y, z })), reverse ? expected.toReversed() : expected);
  }
});

test('составной зеркальный подъём сохраняет вертикальность и все высоты', () => {
  const edges = [
    [point(500, 0, 1000), point(0, 0, 1000), -80, 60],
    [point(0, 0, 1000), point(0, 0, 1800), -80, 60],
    [point(0, 0, 1800), point(0, 0, 2700), -80, 60],
    [point(0, 0, 2700), point(0, -1000, 2700), 80, 60],
  ];
  const before = structuredClone(edges), result = routingOffsetBendGeometry(edges);
  assert.deepEqual(edges, before);
  assert.ok(result.straight.slice(1, -1).every(p => p.x === 80 && p.y === 80));
  assert.ok(result.straight.some(p => p.z === 1800));
  assert.equal(result.turns.filter(p => p?.spatial).length, 2);
});

test('угловой стык не переносит отдельно заданную полосу вертикали', () => {
  const edges = [
    [point(500, 0, 1000), point(0, 0, 1000), -80, 60],
    [point(0, 0, 1000), point(0, 0, 2700), -40, 60],
    [point(0, 0, 2700), point(0, -1000, 2700), 80, 60],
  ];
  const result = routingOffsetBendGeometry(edges);
  assert.ok(result.straight.some(p => p.x === 0 && p.y === 40 && p.z === 2700));
});

test('существующий подъём без зеркальной передачи не переносится', () => {
  const result = routingOffsetBendGeometry([
    [point(500, 0, 1000), point(0, 0, 1000), 80, 60],
    [point(0, 0, 1000), point(0, 0, 2700), 80, 60],
    [point(0, 0, 2700), point(0, -1000, 2700), 80, 60],
  ]);
  assert.ok(result.straight.some(p => p.x === 0 && p.y === -80 && p.z === 2700));
});

test('предложение на углу продолжает выходную полосу вверх и резервирует оба поворота', () => {
  const edges = [
    [point(0,0,1000),point(1000,0,1000),135,98],
    [point(1000,0,1000),point(1000,0,2700),103,98],
    [point(1000,0,2700),point(1000,-1000,2700),103,98],
  ];
  const result=routingOffsetBendGeometry(edges,{alignRisers:true});
  assert.deepEqual(result.problems,[]);
  assert.deepEqual(result.straight.slice(1,-1).map(p=>[p.x,p.y,p.z]),[[1103,135,1000],[1103,135,2700]]);
  assert.equal(result.turns.filter(t=>t?.spatial).length,2);
  const old=routingOffsetBendGeometry(edges);
  assert.ok(old.problems.length);
  const independent=[edges[0],[edges[1][0],edges[1][1],40,98],edges[2]];
  assert.deepEqual(routingOffsetBendGeometry(independent,{alignRisers:true}),routingOffsetBendGeometry(independent));
});
