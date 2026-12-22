import test from 'node:test';
import assert from 'node:assert/strict';
import { routingAutoLayout, routingLaidCablePath, routingLayoutOrderProposal } from '../src/routing/layout.js';
import { drawRoutingPlan } from '../src/routing/render.js';

const segment = { id: '1', fromNodeId: 'n1', toNodeId: 'n2' };
const geometry = { segments: [{ id: '1', lengthMm: 1000, points: [{ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }] }] };

const project = {
  routingSegments: [segment],
  routingLines: [
    { id: 'l1', system: 'power' },
    { id: 'l2', system: 'signal' },
  ],
  routingCables: [
    { id: 'a', label: 'Сила', walk: [{ segmentId: '1' }], roles: [{ lineId: 'l1' }], profileSnapshot: { data: { diameterMm: 10, cores: [{ sectionMm2: 1.5 }] } } },
    { id: 'b', label: 'Сигнал', walk: [{ segmentId: '1' }], roles: [{ lineId: 'l2' }], profileSnapshot: { data: { diameterMm: 6, cores: [{ sectionMm2: 0.5 }] } } },
    { id: 'c', label: 'Без роли', walk: [{ segmentId: '1' }], profileSnapshot: { data: { diameterMm: 8, cores: [{ sectionMm2: 0.5 }] } } },
  ],
};

test('полоса: силовой кабель, сигнал и кабель без роли разнесены в одном физическом ряду', () => {
  // При сохранении новый ряд начинает отсчёт ширины заново. Группы
  // разных систем располагаем рядом, сохраняя один ряд и просвет.
  const proposal = routingLayoutOrderProposal(project, '1', geometry);
  assert.deepEqual(proposal.rows, [['a', 'b', 'c']]);
  const auto = routingAutoLayout(project, '1', geometry);
  assert.deepEqual(auto.rows, proposal.rows);
  assert.deepEqual([...auto.offsets.values()].map(item => item.offsetMm), [5, 18, 30]);
  assert.deepEqual(auto.rowWidths, [{ width: 34, unknown: [] }], 'паспортные 8 мм известны');
  const saved = { ...project, routingSegments: [{ ...segment, layout: { rows: auto.rows, gapMm: 5 } }] };
  assert.deepEqual(routingAutoLayout(saved, '1', geometry).offsets, auto.offsets);
});

test('системы определяются ролями, несколько ролей не удваивают кабель, неизвестные идут отдельно', () => {
  const [power, signal, unknown] = project.routingCables;
  const mixed = { ...signal, id: 'm', roles: [...signal.roles, ...power.roles] };
  const p = { ...project, routingCables: [unknown, signal, mixed, { ...signal, id: 'd', label: 'А' }, power] };
  for (const g of [null, geometry]) {
    const auto = routingAutoLayout(p, '1', g);
    assert.deepEqual(auto.rows, [['a', 'm', 'd', 'b', 'c']]);
    assert.equal(auto.offsets.size, 5);
  }
});

test('ручной порядок, зазоры и сторона сохраняются, автоматический показ не меняет расчёт', () => {
  const layout = { side: 'right', rows: [['c', 'b', 'a']], gapMm: 2, extraBeforeMm: { b: 10 } };
  const saved = { ...project, routingSegments: [{ ...segment, layout }] };
  const auto = routingAutoLayout(saved, '1', geometry);
  assert.deepEqual(auto.rows, layout.rows);
  assert.equal(auto.side, 'right');
  assert.deepEqual([...auto.offsets.values()].map(item => item.offsetMm), [4, 23, 33]);
  assert.equal(routingLaidCablePath(project, 'b', geometry).laid, false);
  assert.equal(routingLaidCablePath(project, 'b', geometry).lengthMm, 1000);
});

test('продолжение ручной полосы сохраняет ряды и различает паспортный и условный диаметр 8 мм', () => {
  const layout = { side: 'right', rows: [['c', 'b'], ['a']], gapMm: 5, extraBeforeMm: { a: 10 } };
  const segments = [{ ...segment, ...geometry.segments[0] },
    { id: '2', fromNodeId: 'n2', toNodeId: 'n3', points: [{ x: 1000, y: 0, z: 0 }, { x: 2000, y: 0, z: 0 }] }];
  const p = { ...project, routingSegments: [{ ...segment, layout }, segments[1]],
    routingCables: project.routingCables.map(cable => ({ ...cable, walk: [...cable.walk, { segmentId: '2' }],
      profileSnapshot: cable.id === 'a' ? null : cable.profileSnapshot })) };
  const before = structuredClone(p);
  const continued = routingAutoLayout(p, '2', { segments });
  assert.deepEqual(continued.rows, layout.rows);
  assert.equal(continued.offsets.get('a').row, 1);
  assert.equal(continued.offsets.get('a').offsetMm, 14);
  assert.deepEqual(continued.rowWidths, [{ width: 19, unknown: [] }, { width: 18, unknown: ['a'] }]);
  assert.deepEqual(continued.unknown, ['a']);
  assert.equal(continued.usedWidth, 19);
  assert.equal(continued.side, 'right');
  assert.deepEqual(p, before);
});

test('отводы в конце прямой цепочки оказываются по своим краям каждой группы уже в начале пучка', () => {
  const segments = [
    { ...segment, points: geometry.segments[0].points },
    { id: '2', fromNodeId: 'n2', toNodeId: 'n3', points: [{ x: 1000, y: 0, z: 0 }, { x: 2000, y: 0, z: 0 }] },
    ...[-1, 1].map((sign, i) => ({ id: String(3 + i), fromNodeId: 'n3', toNodeId: 'out' + i,
      points: [{ x: 2000, y: 0, z: 0 }, { x: 2000, y: sign * 300, z: 0 }] })),
  ];
  const cables = ['l2', 'l1'].flatMap(lineId => ['4', '', '3'].map((exit, i) => ({
    id: lineId + i, label: String(i), roles: [{ lineId }],
    walk: ['1', '2', exit].filter(Boolean).map(segmentId => ({ segmentId })),
  })));
  const p = { routingLines: project.routingLines, routingSegments: segments, routingCables: cables };
  for (const id of ['1', '2']) {
    const expected = [['l12', 'l11', 'l10', 'l22', 'l21', 'l20']];
    assert.deepEqual(routingLayoutOrderProposal(p, id, { segments }).rows, expected);
    assert.deepEqual(routingAutoLayout(p, id, { segments }).rows, expected);
  }
  const reversed = { segments: segments.map(s => s.id === '1' ? { ...s, points: [...s.points].reverse() } : s) };
  const reverseWalk = { ...p, routingCables: cables.map(c => ({ ...c, walk: [{ segmentId: '1', reverse: true }, ...c.walk.slice(1)] })) };
  assert.deepEqual(routingLayoutOrderProposal(reverseWalk, '1', reversed).rows, [['l10', 'l11', 'l12', 'l20', 'l21', 'l22']]);
});

test('полоса: оси двух кабелей разнесены в мировых мм, а не в экранных', () => {
  const laidA = routingLaidCablePath(project, 'a', geometry, { auto: true });
  const laidB = routingLaidCablePath(project, 'b', geometry, { auto: true });
  assert.ok(laidA.laid && laidB.laid, 'автоматическая раскладка действует для показа');
  const midA = laidA.points[Math.floor(laidA.points.length / 2)];
  const midB = laidB.points[Math.floor(laidB.points.length / 2)];
  const separationMm = Math.abs(midA.y - midB.y);
  assert.ok(separationMm >= 5, `разнос осей ${separationMm.toFixed(2)} мм — в мировых мм, не зависит от зума`);
});

function pathsDrawn(segment, cablePaths) {
  const strokes = [];
  let dash, points;
  const ctx = { save() {}, restore() {}, setLineDash(value) { dash = value; }, beginPath() { points = []; },
    moveTo(x, y) { points.push([x, y]); }, lineTo(x, y) { points.push([x, y]); },
    stroke() { strokes.push({ dash, points, color: this.strokeStyle, alpha: this.globalAlpha }); } };
  drawRoutingPlan(ctx, { segments: [segment], cablePaths, handles: [], obstacles: [] }, { zoom: 1, offsetX: 0, offsetY: 0 });
  return strokes;
}

test('выбор кабеля на участке с монтажными местами до построения сплошных линий', () => {
  const layout = { configured: true, offsets: new Map([['a', { offsetMm: 10 }], ['b', { offsetMm: 20 }]]) };
  const section = { ...geometry.segments[0], cableIds: ['a', 'b'], systems: ['power'], issues: [], layout };
  assert.deepEqual(pathsDrawn(section, []).map(s => s.alpha), [.55, .95, .95]);
  assert.deepEqual(pathsDrawn({ ...section, selectedCableIds: ['a'] }, []).map(s => s.alpha), [.55, .4, .95, .5]);
});

test('план не дублирует готовую линию осью, но сохраняет ориентир при выборе, ошибке и неполной раскладке', () => {
  const section = { ...geometry.segments[0], cableIds: ['a'], systems: ['power'], issues: [] };
  const paths = [{ cableId: 'a', systems: ['power'], pieces: [{ segmentIds: ['1'], points: section.points.map(p => ({ ...p, y: 5 })) }] }];
  const strokes = pathsDrawn(section, paths);
  assert.deepEqual(strokes.map(s => s.points), [[[0, 5], [1000, 5]]]);
  for (const overrides of [{ selected: true }, { cableIds: ['a', 'b'] }, { layout: { problems: [{ code: 'layoutWidthExceeded' }] } }]) {
    const drawn = pathsDrawn({ ...section, ...overrides }, paths);
    assert.equal(drawn.length, 2);
    assert.deepEqual(drawn[0].dash, [3, 3]);
    if (overrides.layout) assert.equal(drawn[0].color, '#b42330');
  }
});

test('места из расчёта без включённого показа и сохранённой раскладки не создают вторую линию', () => {
  const layout = { configured: false, offsets: new Map([['a', { offsetMm: 50 }]]) };
  const section = { ...geometry.segments[0], cableIds: ['a'], systems: ['power'], issues: [], layout };
  assert.deepEqual(pathsDrawn(section, []).map(s => s.points), [[[0, 0], [1000, 0]]]);
});

function turnFixture() {
  const pt = (x, y) => ({x, y, z:2700});
  const nodes = [pt(0,0), pt(900,0), pt(900,700), pt(200,700)];
  const segments = ['a','b','c'].map((id, i) => ({
    id, schemeId:'1', toSchemeId:'1', lengthMm:700,
    points:i === 1 ? [nodes[2], nodes[1]] : [nodes[i], nodes[i+1]],
  }));
  const cables = ['1','2','3'].map((id,i) => ({
    id, label:id, layout:{diameterMm:10+i*2, bendRadiusMm:60, bendBasis:'axis'}, walk:segments.map(s=>({segmentId:s.id,reverse:s.id==='b'})),
  }));
  const p = { routingCables:cables, routingSegments:segments.map(s=>({id:s.id})) };
  return { p, g:{segments} };
}

test('две дуги подряд сохраняют физический порядок полос даже при обратной записи средней оси', () => {
  const {p,g} = turnFixture();
  const original = structuredClone(p);
  const rows = g.segments.map(s => routingAutoLayout(p,s.id,g).rows[0]);
  assert.deepEqual(rows[1], [...rows[0]].reverse());
  assert.deepEqual(rows[2], rows[0]);
  assert.deepEqual(p,original);
});

test('сохранённый ряд задаёт порядок через два поворота, диаметры и зазор остаются у своих кабелей', () => {
  const {p,g} = turnFixture();
  p.routingSegments[2].layout = {rows:[['2','1','3']],side:'right',gapMm:8};
  const original = structuredClone(p);
  const first = routingAutoLayout(p,'a',g);
  assert.deepEqual(first.rows,[['3','1','2']]);
  assert.deepEqual(first.rows[0].map(id=>first.offsets.get(id).offsetMm),[7,24,40]);
  assert.deepEqual(routingAutoLayout(p,'b',g).rows,[['2','1','3']]);
  assert.deepEqual(routingAutoLayout(p,'c',g).rows,original.routingSegments[2].layout.rows);
  assert.deepEqual(p,original);
});

test('у наклонного перехода нет плоского поворота, ручные места за ним не переносятся', () => {
  const {p,g} = turnFixture();
  p.routingSegments[0].layout = {rows:[['2','1','3']],side:'left',gapMm:8};
  g.segments[0].points[0].z = 200;
  assert.deepEqual(routingAutoLayout(p,'b',g).rows,[['1','2','3']]);
});

test('поворот в готовой геометрии не меняет порядок кабелей на скруглениях', () => {
  const {p,g} = turnFixture();
  p.routingSegments[0].layout = {rows:[['2','1','3']],side:'left',gapMm:5};
  for (const cable of p.routingCables) cable.layout.startOnRow = true;
  const lines = p.routingCables.map(cable=>routingLaidCablePath(p,cable.id,g,{auto:true}).points);
  const orient = (a,b,c) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  for (const [i,line] of lines.entries()) {
    assert.ok(line.length > 10);
    for (const other of lines.slice(i+1)) {
      for (let j=1; j<line.length; j++) for (let k=1; k<other.length; k++) {
        const a=line[j-1], b=line[j], c=other[k-1], d=other[k];
        assert.ok(orient(a,b,c)*orient(a,b,d) >= 0 || orient(c,d,a)*orient(c,d,b) >= 0,
          'отрезки двух кабелей пересекаются');
      }
    }
  }
});

test('два независимых пучка в одном коридоре продолжают каждый свой сохранённый порядок', () => {
  const {p,g} = turnFixture();
  const ids = ['1','2','3','4'];
  p.routingCables = ids.map((id,i)=>({
    id, label:id, walk:i < 2 ? [{segmentId:'a'},{segmentId:'b',reverse:true}]
      : [{segmentId:'b',reverse:true},{segmentId:'c'}],
  }));
  p.routingSegments[0].layout = {rows:[['1','2']],side:'left'};
  p.routingSegments[2].layout = {rows:[['3','4']],side:'left'};
  const order = routingAutoLayout(p,'b',g).rows[0];
  assert.ok(order.indexOf('2') < order.indexOf('1'));
  assert.ok(order.indexOf('4') < order.indexOf('3'));
});

test('ранний отвод уходит с края своей полосы независимо от длины за поворотом', () => {
  const edge = (id, x, y, x1, y1) => ({ id, points: [{x,y,z:0},{x:x1,y:y1,z:0}], lengthMm: Math.hypot(x1-x,y1-y) });
  const segments = [edge('a',0,0,500,0), edge('b',500,0,900,0),
    edge('earlyR',500,0,500,-60), edge('lateR',900,0,900,-900),
    edge('earlyL',500,0,500,1600), edge('lateL',900,0,900,90)];
  const cables = ['lateL','earlyR','earlyL','lateR'].map(id => ({
    id, from:{nodeId:'board'}, roles:[{lineId:'l1'}],
    walk: (id.startsWith('early') ? ['a',id] : ['a','b',id]).map(segmentId=>({segmentId})),
  }));
  const p = { routingSegments:segments, routingLines:project.routingLines, routingCables:cables };
  const expected = ['earlyR','lateR','lateL','earlyL'];
  assert.deepEqual(routingLayoutOrderProposal(p,'a',{segments}).order, expected);
  assert.deepEqual(routingAutoLayout(p,'a',{segments}).rows, [expected]);
  const reversed = [{...segments[0],points:segments[0].points.slice().reverse()}, ...segments.slice(1)];
  const backwards = cables.map(c=>({...c,walk:[{segmentId:'a',reverse:true},...c.walk.slice(1)]}));
  assert.deepEqual(routingLayoutOrderProposal({...p,routingCables:backwards},'a',{segments:reversed}).order, expected.slice().reverse());
});
