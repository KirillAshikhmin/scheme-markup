import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import * as geometry from '../src/routing/geometry.js';

function fixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let project = model.setPlanScale(made.project, made.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, made.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  return { project, schemeId: made.scheme.id };
}
function route(project, schemeId, positions) {
  const nodes = positions.map((position, i) => ({ id: String(i + 1), label: 'Узел', kind: 'waypoint', schemeId, position }));
  const segments = nodes.slice(1).map((node, i) => ({ id: String(i + 1), fromNodeId: nodes[i].id, toNodeId: node.id, locked: false }));
  return model.applyRoutingPatch(project, { put: { routingNodes: nodes, routingSegments: segments, routingCables: [{ id: '1', label: 'Кабель', from: { nodeId: '1' }, to: { nodeId: nodes.at(-1).id }, walk: segments.map(s => ({ segmentId: s.id, reverse: false })), roles: [], status: 'reserve', allowance: {}, review: {} }] } }).project;
}
const at = (xMm, yMm, zRef = 'floor', offsetMm = 0) => ({ xMm, yMm, zRef, offsetMm });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("общий минимум по XYZ учитывает пересечение, высоту, параллельность и вырожденные участки", () => {
  const p = (x, y, z = 0) => ({ x, y, z });
  const axis = [p(0, 0), p(10, 0)];
  const cases = [
    [axis, [p(4, -2), p(4, 3)], 0],
    [axis, [p(4, -2, 12), p(4, 3, 12)], 12],
    [axis, [p(8, 3, 4), p(2, 3, 4)], 5],
    [axis, [p(13, 4), p(17, 4)], 5],
    [axis, [p(5, 3, 4), p(5, 3, 4)], 5],
    [[p(0, 0), p(0, 0)], [p(3, 4, 12), p(3, 4, 12)], 13],
    [axis, [p(0, 5000), p(20, 5000), p(20, 1), p(9, 1)], 1],
    [[p(0, 0), p(1e6, 0)], [p(0, -.001), p(1e6, .001)], 0],
  ];
  for (const [a, b, distance] of cases) {
    close(geometry.routingPolylineDistance(a, b), distance);
    close(geometry.routingPolylineDistance(b, a, distance), distance);
  }
  const far = [p(0, 10000), p(10, 10000)];
  assert.equal(geometry.routingPolylineDistance(axis, far, 200), Infinity);
  assert.equal(geometry.routingPolylineDistance(axis, far), 10000);
});

test('XYZ: потолочный путь дробится на коньке, длины ломаной и повторов считаются по вхождениям', () => {
  let { project, schemeId } = fixture();
  const room = model.addRoom(project, { name: 'Комната' });
  project = room.project;
  const outline = model.addOutline(project, { schemeId, roomId: room.room.id, points: [{ x: 0, y: 0 }, { x: .6, y: 0 }, { x: .6, y: .4 }, { x: 0, y: .4 }] });
  project = outline.project;
  for (const slope of [
    { pointsMm: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 4000 }, { x: 0, y: 4000 }], edge: 3, lowMm: 1000, highMm: 5000 },
    { pointsMm: [{ x: 3000, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }, { x: 3000, y: 4000 }], edge: 1, lowMm: 1000, highMm: 5000 },
  ]) project = model.addOutlineSlope(project, outline.outline.id, slope).project;
  project = route(project, schemeId, [at(0, 2000, 'ceiling'), at(6000, 2000, 'ceiling')]);
  const path = geometry.routingCablePath(project, '1');
  // Две независимые тройки 3–4–5: концы на одной высоте, путь = 10 м.
  assert.equal(path.lengthMm, 10000);
  assert.deepEqual(path.points.map(p => p.z), [1000, 5000, 1000]);
  const half = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[1], position: at(3000, 2000, 'ceiling') }] } }).project;
  assert.equal(geometry.routingCablePath(half, '1').lengthMm, 5000);
  const plain = route(fixture().project, schemeId, [at(0, 0), at(3000, 0), at(3000, 4000)]);
  assert.equal(geometry.routingCablePath(plain, '1').lengthMm, 7000);
  const repeat = model.applyRoutingPatch(plain, { put: { routingCables: [{ ...plain.routingCables[0], to: { nodeId: '2' }, walk: [{ segmentId: '1', reverse: false }, { segmentId: '2', reverse: false }, { segmentId: '2', reverse: true }] }] } }).project;
  assert.equal(geometry.routingCablePath(repeat, '1').lengthMm, 11000);
  assert.ok(geometry.buildRoutingGeometry(project).surfaces.length > 0);
});

test('этажи: подтверждение относится к реальным XY и Z; нет визуальных высот, null не равен нулю', () => {
  let { project, schemeId } = fixture();
  project = model.addScheme(project, { name: 'Верх', width: 1000, height: 1000 }).project;
  project = route(project, schemeId, [at(0, 0), at(3000, 0)]);
  project = model.applyRoutingPatch(project, { put: { routingNodes: [{ ...project.routingNodes[1], schemeId: '2' }] }, settings: { floorDatums: [{ schemeId, baseMm: 0, slabMm: null, alignmentConfirmed: true }, { schemeId: '2', baseMm: 4000, slabMm: null, alignmentConfirmed: true }] } }).project;
  assert.equal(geometry.routingCablePath(project, '1').lengthMm, null, 'галка без заданной XY-привязки не разрешает межэтажный маршрут');
  for (const id of [schemeId, '2']) project = model.setSchemeAnchor(project, id, { x: 0, y: 0 }).project;
  const settings = { floorDatums: project.routingSettings.floorDatums.map(d => ({ ...d, geometryStamp: geometry.routingFloorStamp(project, d.schemeId) })) };
  project = model.applyRoutingPatch(project, { settings }).project;
  close(geometry.routingCablePath(project, '1').lengthMm, 5000);
  const shifted = model.setSchemeAnchor(project, '2', { x: 100, y: 0 }).project;
  assert.equal(geometry.routingCablePath(shifted, '1').lengthMm, null);
  assert.ok(geometry.buildRoutingGeometry(shifted).problems.some(p => p.code === 'alignment' && p.refs.some(r => r.collection === 'routingSegments')));
  const missing = model.applyRoutingPatch(project, { settings: { floorDatums: [{ schemeId, baseMm: null, slabMm: null }] } }).project;
  assert.equal(geometry.routingPointWorld(missing, missing.routingNodes[0]).xyzMm, null);
  const single = fixture();
  const floor = route(single.project, single.schemeId, [at(0, 0), at(0, 0, 'absolute', -100)]);
  assert.equal(geometry.routingPointWorld(floor, floor.routingNodes[0]).source.localBase, true);
  assert.equal(geometry.routingCablePath(floor, '1').lengthMm, 100);
  const unknown = geometry.routingPointWorld(floor, { ...floor.routingNodes[0], position: at(0, 0, 'ceiling') });
  assert.equal(unknown.xyzMm, null);
  const imported = model.addMark(single.project, { schemeId: single.schemeId, typeId: single.project.markTypes[0].id, kind: 'point', points: [{ x: .2, y: .2 }] });
  let unscaled = model.applyRoutingPatch(imported.project, { put: { routingNodes: [{ id: '1', kind: 'port', label: 'Устройство', schemeId: single.schemeId, position: at(2000, 2000), host: { markId: imported.mark.id } }] } }).project;
  unscaled = { ...unscaled, schemes: unscaled.schemes.map(({ scale, ...s }) => s) };
  assert.ok(geometry.buildRoutingGeometry(unscaled).problems.some(p => p.code === 'scale'));
});

test('линейная геометрия: ручной LED-участок использует пространственный путь и отпечаток хозяина', () => {
  assert.equal(typeof geometry.routingLedGeometry, 'function', 'нужен единый шов длины LED-участка');
  let { project, schemeId } = fixture();
  const type = project.markTypes.find(t => t.code === 'Л');
  const made = model.addMark(project, { schemeId, typeId: type.id, kind: 'line', points: [{ x: 0, y: 0 }, { x: .3, y: 0 }, { x: .3, y: .4 }] });
  project = model.updateMark(made.project, made.mark.id, { heightAboveFloor: 0 }).project;
  const stamp = geometry.routingLedHostStamp(project, made.mark.id);
  const section = { id: '1', markId: made.mark.id, start: { alongMm: 1000, hostGeometryStamp: stamp }, end: { alongMm: 6000, hostGeometryStamp: stamp }, feedNodeIds: [], profileSnapshot: {}, channelMap: [] };
  project = model.applyRoutingPatch(project, { put: { routingLedSections: [section] } }).project;
  assert.equal(geometry.routingLedGeometry(project, '1').lengthMm, 5000);
  const edited = model.updateMark(project, made.mark.id, { points: [{ x: 0, y: 0 }, { x: .4, y: 0 }, { x: .4, y: .4 }] }).project;
  assert.equal(geometry.routingLedGeometry(edited, '1').lengthMm, null);
  assert.ok(geometry.routingLedGeometry(edited, '1').problems.some(p => p.code === 'hostStale'));
});
