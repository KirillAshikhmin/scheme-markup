import test from 'node:test';
import assert from 'node:assert/strict';
import { routingCabinetExitPath, routingRiseAtStart, routingCabinetFans, routingAutoLayout, routingLaidCablePath } from '../src/routing/layout.js';

const fan = { start: { x: 10, y: 0, z: 1000 }, u: { x: 1, y: 0 }, v: { x: 0, y: -1 }, exitDistance: 75 };

test('веер шкафа: подъём в начале пути, а не в стороне', () => {
  const points = [
    { x: 0, y: 0, z: 1000 },
    { x: 0, y: -100, z: 1000 },
    { x: 0, y: -100, z: 2770 },
    { x: 0, y: -1000, z: 2770 },
  ];
  const out = routingCabinetExitPath(points, fan);
  assert.deepEqual(out[0], { x: 10, y: 0, z: 1000 }, 'начало — своё место вдоль ширины шкафа');
  assert.deepEqual(out[1], { x: 10, y: 0, z: 2770 }, 'сразу подъём к потолку в шкафу');
  assert.ok(out.slice(2).every(point => point.z === 2770), 'дальше весь путь на потолке');
  assert.ok(Math.abs(out.at(-1).y + 1000) < 1e-6, 'маршрут заканчивается там же, где и прежде');
});

test('веер шкафа: путь на уровне потолка не трогается', () => {
  const points = [{ x: 0, y: 0, z: 2770 }, { x: 100, y: 0, z: 2770 }];
  assert.equal(routingCabinetExitPath(points, fan), points);
});

test('подъём коробки без веера: вертикальное ребро встаёт в первую точку', () => {
  const points = [
    { x: 0, y: 0, z: 1000 },
    { x: 100, y: 0, z: 1000 },
    { x: 100, y: 0, z: 2770 },
    { x: 100, y: 500, z: 2770 },
  ];
  const out = routingRiseAtStart(points);
  assert.deepEqual(out[0], { x: 0, y: 0, z: 1000 });
  assert.deepEqual(out[1], { x: 0, y: 0, z: 2770 });
  assert.ok(!out.some((point, index) => index > 1 && Math.hypot(point.x - out[index - 1].x, point.y - out[index - 1].y) === 0 && point.z === 1000), 'старый подъём не остался вторым');
});

test('веер шкафа: кабели одного шкафа получают разные места внутри корпуса', () => {
  const project = {
    schemes: [{ id: '1' }],
    marks: [{ id: 'm1', objectId: 'o1', schemeId: '1' }],
    schemeObjects: [{ id: 'o1', schemeId: '1', shape: 'rect', atMm: { x: 0, y: 0 }, widthMm: 600, depthMm: 150, turnDeg: 180 }],
    equipmentUnits: [{ id: 'u1', kind: 'enclosure', location: { markId: 'm1' }, measurement: { kind: 'piece' } }],
    routingNodes: [
      { id: 'n1', host: { markId: 'm1' }, schemeId: '1', position: { xMm: 0, yMm: 0, zRef: 'floor', offsetMm: 1000 } },
      { id: 'n2', schemeId: '1', position: { xMm: 0, yMm: 0, zRef: 'floor', offsetMm: 1000 } },
    ],
    routingSegments: [
      { id: '1', fromNodeId: 'n1', toNodeId: 'n2' },
      { id: '2', fromNodeId: 'n2', toNodeId: 'n2' },
    ],
    routingCables: [
      { id: 'a', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
      { id: 'b', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
    ],
  };
  const geometry = {
    floors: [{ schemeId: '1', originMm: { x: 0, y: 0 } }],
    segments: [
      { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'n1', toNodeId: 'n2', points: [{ x: 0, y: 0, z: 1000 }, { x: 200, y: 0, z: 1000 }] },
      { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: 'n2', toNodeId: 'n2', points: [{ x: 200, y: 0, z: 1000 }, { x: 200, y: 0, z: 2770 }, { x: 200, y: -500, z: 2770 }] },
    ],
  };
  const fans = routingCabinetFans(project, geometry);
  assert.equal(fans.size, 2, 'оба кабеля шкафа получили место');
  assert.notEqual(fans.get('a').start.x, fans.get('b').start.x, 'места вдоль ширины шкафа разные');
  for (const row of fans.values()) {
    assert.ok(Math.abs(row.start.y) <= 75 + 1e-6, 'начало внутри корпуса по глубине');
    assert.ok(Math.abs(row.start.x) <= 300, 'начало внутри корпуса по ширине');
  }
  const laid = routingLaidCablePath(project, 'a', geometry);
  assert.deepEqual([laid.points[0].z, laid.points[1].z], [1000, 2770], 'сразу подъём у шкафа');
  assert.ok(Math.hypot(laid.points[0].x - laid.points[1].x, laid.points[0].y - laid.points[1].y) < 1e-6, 'подъём вертикальный');
});

test('коридор: участки без раскладки продолжают порядок соседнего сохранённого', () => {
  const project = {
    routingSegments: [
      { id: '1', fromNodeId: 'a', toNodeId: 'b', layout: { rows: [['1', '2']], gapMm: 5, side: 'left' } },
      { id: '2', fromNodeId: 'b', toNodeId: 'c' },
      { id: '3', fromNodeId: 'b', toNodeId: 'd' },
    ],
    routingCables: [
      { id: '1', walk: [{ segmentId: '1' }, { segmentId: '2' }], profileSnapshot: { data: { diameterMm: 10 } } },
      { id: '2', walk: [{ segmentId: '1' }, { segmentId: '3' }], profileSnapshot: { data: { diameterMm: 6 } } },
    ],
  };
  const geometry = { segments: [
    { id: '1', schemeId: '1', toSchemeId: '1', fromNodeId: 'a', toNodeId: 'b', points: [{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }] },
    { id: '2', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'c', points: [{ x: 100, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }] },
    { id: '3', schemeId: '1', toSchemeId: '1', fromNodeId: 'b', toNodeId: 'd', points: [{ x: 100, y: 0, z: 0 }, { x: 300, y: 0, z: 0 }] },
  ] };
  const saved = routingAutoLayout(project, '1', geometry);
  const second = routingAutoLayout(project, '2', geometry);
  assert.equal(second.offsets.get('1').offsetMm, saved.offsets.get('1').offsetMm, 'место кабеля 1 продолжается за стыком');
  assert.equal(second.side, 'left');
  const third = routingAutoLayout(project, '3', geometry);
  assert.equal(third.offsets.get('2').offsetMm, saved.offsets.get('2').offsetMm, 'место кабеля 2 продолжается на нахлёстном участке');
  assert.notEqual(third.offsets.get('2').offsetMm, third.offsets.get('2').diameterMm / 2, 'кабель не начинает счёт заново с оси');
});
