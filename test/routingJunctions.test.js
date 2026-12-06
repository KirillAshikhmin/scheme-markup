import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { buildRoutingGeometry, routingCablePath, routingPointWorld } from '../src/routing/geometry.js';
import { buildCalculationInput, calculateCableQuantities } from '../src/routing/calculations.js';
import { buildRoutingReport, routingIssueState, validateRouting } from '../src/routing/checks.js';
import { buildClassicCircuit, classicCircuitProblems, updateDaliCableMode } from '../src/routing/connections.js';

const junctions = await import('../src/routing/junctions.js').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url.endsWith('/routing/junctions.js')) return {};
  throw error;
});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);
const end = (nodeId, portId = nodeId) => ({ nodeId, portId });
const at = (xMm, yMm = 0, zRef = 'floor', offsetMm = 1000) => ({ xMm, yMm, zRef, offsetMm });
function write(project, patch) {
  const result = model.applyRoutingPatch(project, patch);
  assert.deepEqual(result.problems, [], 'fixture must be accepted by the real model');
  return result.project;
}
function fixture(system = 'power') {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  const endpoint = (label, xMm) => ({ label, schemeId: made.scheme.id, position: at(xMm) });
  let project = model.createRoutingLine(made.project, { label: 'Линия', system, source: endpoint('Щит', 0), recipients: [endpoint('Потребитель', 10000)] }).project;
  const cable = project.routingCables[0];
  project = write(project, { settings: { startAllowanceMm: 100, endAllowanceMm: 200, otherInstalledAllowanceMm: 300, purchasePercent: 10 }, put: {
    routingCables: [{ ...cable, label: 'К1', profileSnapshot: { family: 'cable', label: 'Снимок', revision: 1, source: { document: 'Fixture' }, data: { execution: 'ВВГ', material: 'copper', cores: ['1', '2', '3', '4', '5'].map(label => ({ label, sectionMm2: 1.5 })) } } }],
    routingNodes: [{ ...project.routingNodes[1], data: { loadQuantity: 2, loadSnapshot: { family: 'load', revision: 1, label: 'Нагрузка', data: { powerW: 60 } } } }],
  } });
  return project;
}
function input(project, changes = {}) {
  const cable = project.routingCables[0];
  return { cableId: cable.id, occurrence: { walkIndex: 0, segmentId: cable.walk[0].segmentId, alongMm: 4000 }, junction: { label: 'РК1', serviceAccess: { status: 'accessible', location: 'Коридор', note: 'Через люк' } }, allowance: { incomingEndMm: 20, outgoingStartMm: 20 }, ...changes };
}
function split(project, command = input(project), options = {}) {
  assert.equal(typeof junctions.splitCableAtJunction, 'function', 'нужна атомарная команда физического разреза');
  return junctions.splitCableAtJunction(project, command, options);
}
function success(project, command = input(project)) {
  const result = split(project, command, { expectedStamp: model.routingInputStamp(project) });
  assert.deepEqual(result.problems, []);
  assert.equal(result.changed, true);
  return result;
}

test('коробка делит физический кабель, сохраняет внешние endpoints и не удваивает нагрузку/запасы', () => {
  const project = fixture(), saved = structuredClone(project), original = project.routingCables[0];
  const result = success(project), after = result.project;
  const [first, second] = result.cableIds.map(id => after.routingCables.find(c => c.id === id));
  assert.equal(first.id, original.id);
  assert.notEqual(second.id, first.id);
  assert.deepEqual(first.from, original.from);
  assert.deepEqual(second.to, original.to);
  assert.deepEqual(first.to, second.from);
  assert.equal(first.to.nodeId, result.junctionId);
  assert.equal(new Set([first.label, second.label]).size, 2);
  assert.deepEqual(first.profileSnapshot, original.profileSnapshot);
  assert.deepEqual(second.profileSnapshot, original.profileSnapshot);
  assert.deepEqual(after.routingNodes.slice(0, 2), project.routingNodes);
  assert.deepEqual(after.routingLines, project.routingLines);
  const node = after.routingNodes.find(n => n.id === result.junctionId);
  assert.equal(node.kind, 'junction');
  assert.deepEqual(node.position, at(4000));
  assert.deepEqual(node.data.serviceAccess, input(project).junction.serviceAccess);
  assert.equal(node.host, undefined);
  assert.equal(node.data.loadSnapshot, undefined);
  close(routingCablePath(after, first.id).lengthMm, 4000);
  close(routingCablePath(after, second.id).lengthMm, 6000);
  const calculation = buildCalculationInput(after).input;
  assert.equal(calculation.lines[0].load.entries.length, 1);
  assert.equal(calculation.lines[0].load.entries[0].quantity, 2);
  const quantities = calculateCableQuantities(calculation);
  close(quantities.procurement[0].installedM, 10.64);
  close(quantities.procurement[0].purchaseM, 11.704);
  assert.deepEqual(project, saved);
});

test('общий сегмент и повторный reverse: разрезано только выбранное вхождение физического кабеля', () => {
  let project = fixture(); const original = project.routingCables[0];
  project = write(project, { put: { routingCables: [
    { ...original, walk: [{ segmentId: '1', reverse: false }, { segmentId: '1', reverse: true }, { segmentId: '1', reverse: false }] },
    { ...original, id: '2', label: 'Чужой', from: original.to, to: original.from, walk: [{ segmentId: '1', reverse: true }] },
  ] } });
  const other = project.routingCables[1], saved = structuredClone(project);
  const result = success(project, input(project, { occurrence: { walkIndex: 1, segmentId: '1', alongMm: 2000 } }));
  const after = result.project;
  close(routingCablePath(after, result.cableIds[0]).lengthMm, 12000);
  close(routingCablePath(after, result.cableIds[1]).lengthMm, 18000);
  close(routingCablePath(after, other.id).lengthMm, 10000);
  const changedOther = after.routingCables.find(c => c.id === other.id);
  assert.deepEqual({ ...changedOther, walk: other.walk }, other, 'у попутного кабеля меняется только представление walk');
  assert.equal(changedOther.walk.length, 2);
  assert.ok(changedOther.walk.every(step => step.reverse));
  assert.equal(after.routingNodes.find(n => n.id === result.junctionId).position.xMm, 8000);
  assert.deepEqual(new Set(result.affectedCableIds), new Set(after.routingCables.map(c => c.id)));
  assert.deepEqual(project, saved);
});

test('расстояние разреза отсчитывается от направления reverse, а не from геометрического сегмента', () => {
  let project = fixture(); const original = project.routingCables[0];
  project = write(project, { put: { routingCables: [{ ...original, from: original.to, to: original.from, walk: [{ segmentId: '1', reverse: true }] }] } });
  const result = success(project);
  assert.equal(result.project.routingNodes.find(n => n.id === result.junctionId).position.xMm, 6000);
  close(routingCablePath(result.project, result.cableIds[0]).lengthMm, 4000);
  close(routingCablePath(result.project, result.cableIds[1]).lengthMm, 6000);
});

for (const reverse of [false, true]) test(`коробка сохраняет порядок и дополнительные места кабелей после разреза, reverse=${reverse}`, () => {
  let project = fixture(); const cable = project.routingCables[0];
  const second = { ...cable, id: '2', label: 'Попутный' };
  const layout = { rows: [['1', '2']], gapMm: 10, extraBeforeMm: { '1': 40, '2': 15 } };
  project = write(project, { put: { routingSegments: [{ ...project.routingSegments[0], layout }], routingCables: [reverse ? { ...cable, from: cable.to, to: cable.from, walk: [{ segmentId: '1', reverse: true }] } : cable, second] } });
  const saved = structuredClone(project), result = success(project), [left, right] = result.cableIds;
  for (const id of result.cableIds) {
    const part = result.project.routingCables.find(row => row.id === id);
    const partSegment = result.project.routingSegments.find(row => row.id === part.walk[0].segmentId);
    assert.deepEqual(partSegment.layout.rows, [[id, '2']]);
    assert.deepEqual(partSegment.layout.extraBeforeMm, { [id]: 40, '2': 15 });
  }
  assert.notEqual(left, right);
  assert.deepEqual(project, saved);
});

test('коробка переносит место кабеля и на последующих участках', async () => {
  const { routingEditPatch } = await import('../src/routing/editing.js');
  let project = fixture();
  const bend = routingEditPatch(project, { kind: 'insertBend', segmentId: '1', position: at(7000) });
  project = write(project, bend.patch);
  const segments = project.routingSegments.map(row => ({ ...row, layout: { rows: [['1']], gapMm: 10, extraBeforeMm: { '1': 35 } } }));
  project = write(project, { put: { routingSegments: segments } });
  const saved = structuredClone(project), result = success(project), right = result.cableIds[1];
  const following = result.project.routingSegments.find(row => row.id === segments[1].id);
  assert.deepEqual(following.layout.rows, [[right]]);
  assert.deepEqual(following.layout.extraBeforeMm, { [right]: 35 });
  assert.deepEqual(project, saved);
});

test('коробка не перезаписывает неоднозначную раскладку повторного прохода', () => {
  let project = fixture(); const cable = project.routingCables[0], segment = project.routingSegments[0];
  project = write(project, { put: { routingSegments: [{ ...segment, layout: { rows: [[cable.id]], extraBeforeMm: { [cable.id]: 30 } } }],
    routingCables: [{ ...cable, walk: [{ segmentId: segment.id, reverse: false }, { segmentId: segment.id, reverse: true }, { segmentId: segment.id, reverse: false }] }] } });
  const saved = structuredClone(project);
  const result = split(project, input(project, { occurrence: { walkIndex: 1, segmentId: segment.id, alongMm: 2000 } }));
  assert.equal(result.changed, false);
  assert.equal(result.problems[0].code, 'junctionLayout');
  assert.deepEqual(project, saved);
});

test('разрез на скатном потолке сохраняет две независимые тройки 3–4–5', () => {
  let project = fixture(); const schemeId = project.schemes[0].id;
  project = model.setPlanScale(project, schemeId, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  project = model.setPlanOrigin(project, schemeId, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const room = model.addRoom(project, { name: 'Комната' });
  const outline = model.addOutline(room.project, { schemeId, roomId: room.room.id, points: [{ x: 0, y: 0 }, { x: .6, y: 0 }, { x: .6, y: .4 }, { x: 0, y: .4 }] });
  project = outline.project;
  for (const slope of [
    { pointsMm: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3000, y: 4000 }, { x: 0, y: 4000 }], edge: 3, lowMm: 1000, highMm: 5000 },
    { pointsMm: [{ x: 3000, y: 0 }, { x: 6000, y: 0 }, { x: 6000, y: 4000 }, { x: 3000, y: 4000 }], edge: 1, lowMm: 1000, highMm: 5000 },
  ]) project = model.addOutlineSlope(project, outline.outline.id, slope).project;
  project = write(project, { put: { routingNodes: project.routingNodes.map((node, i) => ({ ...node, position: at(i * 6000, 2000, 'ceiling', 0) })) } });
  close(routingCablePath(project, '1').lengthMm, 10000);
  const result = success(project, input(project, { occurrence: { walkIndex: 0, segmentId: '1', alongMm: 2000 } }));
  const junction = result.project.routingNodes.find(n => n.id === result.junctionId);
  assert.equal(junction.position.zRef, 'ceiling');
  const xyz = routingPointWorld(result.project, junction).xyzMm;
  close(xyz.x, 1200); close(xyz.z, 2600);
  close(routingCablePath(result.project, result.cableIds[0]).lengthMm, 2000);
  close(routingCablePath(result.project, result.cableIds[1]).lengthMm, 8000);
});

test('ошибочный ввод, locked и stale отклоняются атомарно без расхода ID', () => {
  const project = fixture(); const saved = structuredClone(project);
  for (const [changes, code] of [
    [{ cableId: '999' }, 'junctionInput'],
    [{ occurrence: { walkIndex: 2, segmentId: '1', alongMm: 4000 } }, 'junctionInput'],
    [{ occurrence: { walkIndex: 0, segmentId: '999', alongMm: 4000 } }, 'junctionInput'],
    ...[0, 10000, -1, NaN].map(alongMm => [{ occurrence: { walkIndex: 0, segmentId: '1', alongMm } }, 'junctionPosition']),
    [{ allowance: { incomingEndMm: -1, outgoingStartMm: 20 } }, 'junctionInput'],
    [{ allowance: { outgoingStartMm: 20 } }, 'junctionInput'],
    [{ junction: { label: ' ', serviceAccess: { status: 'unknown', location: '', note: '' } } }, 'junctionInput'],
    [{ junction: { label: 'J', serviceAccess: { status: 'yes', location: '', note: '' } } }, 'junctionInput'],
  ]) {
    const result = split(project, input(project, changes));
    assert.equal(result.changed, false);
    assert.equal(result.project, project);
    assert.equal(result.problems[0].code, code);
  }
  const locked = write(project, { put: { routingSegments: [{ ...project.routingSegments[0], locked: true }] } });
  assert.equal(split(locked).problems[0].code, 'junctionLocked');
  const stale = split(project, input(project), { expectedStamp: 'old' });
  assert.equal(stale.problems[0].code, 'stale'); assert.equal(stale.project, project);
  assert.deepEqual(project, saved);
});

test('проход и неразрешённая межэтажная позиция не превращаются в произвольный разрез', () => {
  const project = fixture();
  const passage = { ...project, routingSegments: [{ ...project.routingSegments[0], passageId: '99' }] };
  assert.equal(split(passage).problems[0].code, 'junctionUnsupported');
  const upper = model.addScheme(project, { name: 'Верх', width: 100, height: 100 }).project;
  const between = write(upper, { put: { routingNodes: [{ ...upper.routingNodes[1], schemeId: upper.schemes[1].id }] } });
  assert.equal(split(between).problems[0].code, 'junctionUnsupported');
});

test('power+DALI сохраняет все роли, внешние сигналы и раздельные порты коробки', () => {
  let project = fixture('dali');
  const shared = updateDaliCableMode(project, '1', { mode: 'shared', powerLabel: 'Питание', insulation: true, construction: true, equipment: true, passport: 'Fixture', daliCores: ['1', '2'], powerCores: { phase: '3', neutral: '4', earth: '5' } });
  assert.equal(shared.changed, true); project = shared.project;
  const original = project.routingCables[0], result = success(project);
  const [a, b] = result.cableIds.map(id => result.project.routingCables.find(c => c.id === id));
  assert.deepEqual(a.daliSharing, original.daliSharing);
  assert.deepEqual(result.project.routingLines, project.routingLines);
  assert.equal(result.project.routingNodes.find(n => n.id === result.junctionId).ports.length, 2);
  const rolePorts = new Set();
  for (const [i, role] of original.roles.entries()) for (const [j, core] of role.coreMap.entries()) {
    const left = a.roles[i].coreMap[j], right = b.roles[i].coreMap[j];
    assert.equal(left.core, core.core); assert.equal(right.function, core.function);
    assert.deepEqual(left.from, core.from); assert.deepEqual(right.to, core.to);
    assert.deepEqual(left.to, right.from); rolePorts.add(left.to.portId);
  }
  assert.equal(rolePorts.size, 2);
  const conflicted = write(project, { put: { routingCables: [{ ...original, roles: original.roles.map((role, i) => i ? { ...role, coreMap: role.coreMap.map((core, j) => j ? core : { ...core, core: '1' }) } : role) }] } });
  assert.equal(split(conflicted).problems[0].code, 'junctionCores');
});

test('DC аппарат остаётся единственным у исходного физического конца, запасной кабель не активируется', () => {
  for (const protectedEnd of ['from', 'to']) {
    let project = fixture('ledDc'); const cable = project.routingCables[0];
    const snapshot = { family: 'protection', label: 'DC', revision: 1, data: { currentKind: 'DC', ratedA: 4 } };
    project = write(project, { put: { routingCables: [{ ...cable, dcProtectionSnapshot: snapshot, dcProtectionEnd: protectedEnd, dcFaultCurrentA: 50 }] } });
    const result = success(project), cables = result.cableIds.map(id => result.project.routingCables.find(c => c.id === id));
    const owners = cables.filter(c => c.dcProtectionSnapshot);
    assert.equal(owners.length, 1);
    assert.equal(owners[0][owners[0].dcProtectionEnd].nodeId, cable[protectedEnd].nodeId);
    assert.deepEqual(owners[0].dcProtectionSnapshot, snapshot);
    assert.equal(cables.find(c => c !== owners[0]).dcFaultCurrentA ?? null, null);
  }
  let project = fixture();
  project = write(project, { put: { routingCables: [{ ...project.routingCables[0], status: 'reserve', to: { nodeId: '2' } }] } });
  const result = success(project);
  assert.ok(result.project.routingCables.every(c => c.status === 'reserve'));
  assert.deepEqual(result.project.routingCables.at(-1).to, { nodeId: '2' });
});

function classicFixture() {
  const base = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 }).project;
  const circuit = buildClassicCircuit({ template: 'ordinary', junction: 'boxes', source: { markId: '1' }, load: { markId: '2' }, switches: [{ markId: '3', channel: 1 }] });
  assert.deepEqual(circuit.problems, []);
  const ends = new Map(circuit.ports.map((port, i) => [port.key, end(String(i + 1))]));
  const nodes = circuit.ports.map((port, i) => ({ id: String(i + 1), label: port.key, kind: 'port', schemeId: base.schemes[0].id, position: at(i * 10000), ports: [{ id: String(i + 1), kind: port.role, label: port.key, signals: port.signals }] }));
  const cables = circuit.cables.map((c, i) => ({ id: String(i + 1), label: 'К' + (i + 1), from: ends.get(c.from), to: ends.get(c.to), walk: [{ segmentId: String(i + 1), reverse: false }], roles: [{ lineId: '1', coreMap: c.coreMap.map(core => ({ function: core.function, from: { ...ends.get(core.from.port), signal: core.from.signal }, to: { ...ends.get(core.to.port), signal: core.to.signal } })) }], status: 'connected', allowance: {}, review: {} }));
  return write(base, { put: { routingNodes: nodes, routingSegments: cables.map(c => ({ id: c.id, fromNodeId: c.from.nodeId, toNodeId: c.to.nodeId, locked: false })), routingCables: cables, routingLines: [{ id: '1', label: 'Свет', system: 'power', topology: 'classic', source: ends.get('source'), members: circuit.ports.filter(p => p.key !== 'source').map(p => ends.get(p.key)), settings: { classic: { template: 'ordinary', junction: 'boxes' } }, review: {} }] } });
}

test('classic: у каждой жилы свой сигнальный контакт, а повторный разрез сохраняет проверяемую цепь', () => {
  let project = classicFixture();
  assert.deepEqual(classicCircuitProblems(project, '1'), []);
  const first = success(project), node = first.project.routingNodes.find(n => n.id === first.junctionId);
  assert.equal(node.ports[0].kind, 'junction');
  assert.ok(node.ports[0].signals.every(s => s.purpose));
  assert.equal(new Set(node.ports[0].signals.map(s => s.signal)).size, node.ports[0].signals.length);
  assert.ok(first.project.routingLines[0].members.some(m => m.nodeId === node.id));
  assert.deepEqual(classicCircuitProblems(first.project, '1'), []);
  project = first.project;
  const cable = project.routingCables.find(c => c.id === first.cableIds[1]);
  const second = success(project, input(project, { cableId: cable.id, occurrence: { walkIndex: 0, segmentId: cable.walk[0].segmentId, alongMm: 2000 } }));
  assert.deepEqual(classicCircuitProblems(second.project, '1'), []);
});

test('classic: разрез многожильной ветви не объединяет нейтраль с защитным проводником', () => {
  const project = classicFixture();
  const cable = project.routingCables.find(c => c.roles[0].coreMap.length === 2);
  assert.ok(cable);
  const result = success(project, input(project, { cableId: cable.id, occurrence: { walkIndex: 0, segmentId: cable.walk[0].segmentId, alongMm: 4000 } }));
  const node = result.project.routingNodes.find(n => n.id === result.junctionId);
  assert.deepEqual(node.ports[0].signals.map(s => s.purpose), ['neutral', 'earth']);
  assert.equal(new Set(node.ports[0].signals.map(s => s.signal)).size, 2);
  assert.deepEqual(classicCircuitProblems(result.project, '1'), []);
});

test('монтажный снимок сохраняется на обеих половинах, нулевая ссылка прохода не запрещает разрез', () => {
  let project = fixture();
  const snapshot = { family: 'installation', label: 'Способ', revision: 3, source: { document: 'Старый паспорт' }, data: { method: 'B2', ambientC: 30 } };
  project = write(project, { put: { routingSegments: [{ ...project.routingSegments[0], passageId: '0', installationProfileSnapshot: snapshot }] } });
  const result = success(project);
  assert.equal(result.project.routingSegments.length, 2);
  for (const segment of result.project.routingSegments) {
    assert.deepEqual(segment.installationProfileSnapshot, snapshot);
    assert.equal(segment.passageId, '0');
    assert.equal(segment.locked, false);
  }
  result.project.routingSegments[1].installationProfileSnapshot.data.ambientC = 50;
  assert.equal(project.routingSegments[0].installationProfileSnapshot.data.ambientC, 30);
  assert.equal(result.project.routingSegments[0].installationProfileSnapshot.data.ambientC, 30);
});

test('Modbus trunk: splice занимает место между соседями, не становится адресуемым устройством; stub отклоняется', () => {
  let project = fixture('modbusRtu'); const line = project.routingLines[0], points = [line.source, ...line.members].map(e => ({ ...e, terminated: true, terminationOhm: 120 }));
  project = write(project, { put: { routingLines: [{ ...line, settings: { busOrder: points.map(p => p.nodeId), modbus: { segments: [{ points }], repeaters: [] } } }] } });
  const result = success(project), after = result.project;
  const actual = after.routingLines[0].settings.modbus.segments[0].points;
  assert.equal(actual.length, 3); assert.deepEqual(actual[0], points[0]); assert.deepEqual(actual[2], points[1]);
  assert.equal(actual[1].nodeId, result.junctionId); assert.equal(actual[1].terminated, false);
  assert.equal(after.routingNodes.find(n => n.id === result.junctionId).ports[0].kind, 'busJunction');
  assert.deepEqual(after.routingLines[0].members, line.members);
  assert.deepEqual(after.routingLines[0].settings.busOrder, ['1', result.junctionId, '2']);
  assert.equal(validateRouting(after).some(i => ['modbus.segmentOrder', 'modbus.segmentAssignment'].includes(i.code)), false);
  const stub = write(project, { put: { routingLines: [{ ...project.routingLines[0], settings: { modbus: { segments: [{ points: [points[0], { ...points[1], tap: line.source }] }] } } }] } });
  assert.equal(split(stub).problems[0].code, 'junctionUnsupported');
});

test('предпросмотр чистый, отчёт становится stale, перенумерация сохраняет порты/жилы', () => {
  let project = classicFixture(); project = { ...project, counters: { ...project.counters, '#routingNodes': 100, '#routingPorts': 200, '#routingCables': 300, '#routingSegments': 400 } };
  const saved = structuredClone(project), report = buildRoutingReport(project, 'geometry');
  assert.equal(routingIssueState(project, report), 'current');
  assert.equal(typeof junctions.routingJunctionPatch, 'function');
  const prepared = junctions.routingJunctionPatch(project, input(project));
  assert.deepEqual(prepared.problems, []); assert.ok(prepared.patch);
  assert.deepEqual(project, saved);
  const result = success(project);
  assert.equal(routingIssueState(result.project, report), 'stale');
  const migrated = model.idsMigrate(JSON.parse(JSON.stringify(result.project))).project;
  assert.deepEqual(classicCircuitProblems(migrated, migrated.routingLines[0].id), []);
  assert.ok(migrated.routingCables.every(c => routingCablePath(migrated, c.id).lengthMm !== null));
  assert.deepEqual(project, saved);
});

test('неизвестный запас не становится нулём, фиксированный дополнительный запас не копируется дважды', () => {
  let project = fixture();
  project = write(project, { put: { routingCables: [{ ...project.routingCables[0], allowance: { startAllowanceMm: null, otherInstalledAllowanceMm: 900 } }] } });
  const result = success(project), [a, b] = result.cableIds.map(id => result.project.routingCables.find(c => c.id === id));
  assert.equal(a.allowance.startAllowanceMm, null);
  assert.equal(a.allowance.otherInstalledAllowanceMm, 900);
  assert.equal(b.allowance.otherInstalledAllowanceMm, 0);
  const quantities = calculateCableQuantities(buildCalculationInput(result.project).input);
  assert.equal(quantities.procurement[0].installedM, null);
});

test('снятие общей роли DALI после разреза не удаляет силовую линию другой половины', () => {
  let project=fixture('dali');
  project=updateDaliCableMode(project,'1',{mode:'shared',powerLabel:'Питание',insulation:true,construction:true,equipment:true,passport:'Fixture',daliCores:['1','2'],powerCores:{phase:'3',neutral:'4',earth:'5'}}).project;
  const result=success(project),powerLine=result.project.routingLines.find(l=>l.system==='power'),second=result.cableIds[1];
  const separated=updateDaliCableMode(result.project,'1',{mode:'separate'});
  assert.ok(separated.project.routingLines.some(l=>l.id===powerLine.id));
  assert.ok(separated.project.routingCables.find(c=>c.id===second).roles.some(r=>r.lineId===powerLine.id));
});


test('ответвление силовой роли из коробки общего DALI-кабеля сохраняет выбранную линию', () => {
  let project=fixture('dali');
  project=updateDaliCableMode(project,'1',{mode:'shared',powerLabel:'Питание',insulation:true,construction:true,equipment:true,passport:'Fixture',daliCores:['1','2'],powerCores:{phase:'3',neutral:'4',earth:'5'}}).project;
  const cut=success(project);project=cut.project;
  const power=project.routingLines.find(line=>line.system==='power');
  const junction=project.routingNodes.find(node=>node.id===cut.junctionId);
  const port=junction.ports.find(port=>port.kind==='power');
  const result=model.createRoutingLine(project,{existingLineId:power.id,label:'Питание',system:'power',source:{nodeId:junction.id,portId:port.id},recipients:[{label:'Новый потребитель',schemeId:junction.schemeId,position:at(4000,2000)}]});
  assert.deepEqual(result.problems,[]);
  assert.equal(result.project.routingLines.length,project.routingLines.length);
  assert.deepEqual(result.project.routingLines.find(line=>line.id===power.id).source,power.source);
  const branch=result.project.routingCables.at(-1);
  assert.equal(branch.roles[0].lineId,power.id);
  assert.deepEqual(branch.from,{nodeId:junction.id,portId:port.id});
});


test('разрез резервного кабеля не меняет рабочую топологию Modbus и classic', () => {
  let bus=fixture('modbusRtu');
  const line=bus.routingLines[0];
  const points=[line.source,...line.members].map(endpoint=>({...endpoint,terminated:true,terminationOhm:120}));
  bus=write(bus,{put:{routingLines:[{...line,settings:{busOrder:points.map(point=>point.nodeId),modbus:{segments:[{points}],repeaters:[]}}}]}});
  for(let project of [bus,classicFixture()]) {
    const original=project.routingCables[0];
    const reserve={...structuredClone(original),id:model.nextIds(project,'routingCables',1).ids[0],label:'Резерв',status:'reserve'};
    project=write(project,{put:{routingCables:[reserve]}});
    const before=structuredClone(project.routingLines);
    const result=success(project,input(project,{cableId:reserve.id}));
    assert.deepEqual(result.project.routingLines,before,'резерв не участвует в действующей электрической топологии');
    assert.ok(result.cableIds.every(id=>result.project.routingCables.find(c=>c.id===id).status==='reserve'));
    if(project.routingLines[0].topology==='classic')assert.deepEqual(classicCircuitProblems(result.project,'1'),classicCircuitProblems(project,'1'));
  }
});
