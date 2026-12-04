import test from 'node:test';
import assert from 'node:assert/strict';
import * as model from '../src/model.js';
import { createClassicCircuit } from '../src/routing/connections.js';
import { electricalGroupPatch, electricalProjectIssues } from '../src/routing/electricalProject.js';
import { routingContactGraph, routingContactKey } from '../src/routing/terminals.js';
import { validateRouting } from '../src/routing/checks.js';

// Контрольная фикстура ТЗ 5.6: источник → вход коробки → отдельные клеммы
// L/N/PE → нагрузка. Клеммы — единственное место, где вход и выход коробки
// соединены; сами порты не объединяются.
function contactFixture() {
  const made = model.addScheme(model.createProject(), { name: 'Этаж', width: 1000, height: 1000 });
  let p = made.project;
  const marks = [];
  for (const [index, code] of ['Щ', 'ВВ', 'Т', 'ЩС'].entries()) {
    const next = model.addMark(p, { schemeId: made.scheme.id, typeId: p.markTypes.find(t => t.code === code).id, points: [{ x: .1 * (index + 1), y: .2 }] });
    p = next.project; marks.push(next.mark);
  }
  const end = mark => ({ markId: mark.id, schemeId: made.scheme.id, position: { xMm: Number(mark.id) * 1000, yMm: 0, zRef: 'floor', offsetMm: 1000 } });
  const created = createClassicCircuit(p, { label: 'Фикстура', template: 'ordinary', junction: 'box', source: end(marks[0]), load: end(marks[2]), switches: [{ ...end(marks[1]), channel: 1 }], junctionPoint: end(marks[3]) });
  assert.deepEqual(created.problems, []);
  p = structuredClone(created.project);
  const box = p.routingNodes.find(node => node.kind === 'junction'), original = box.ports[0], groups = new Map();
  let portId = 100, terminalId = 1;
  for (const cable of p.routingCables) {
    const side = cable.from.nodeId === box.id ? 'from' : cable.to.nodeId === box.id ? 'to' : null;
    if (!side) continue;
    const port = { ...structuredClone(original), id: String(portId++) };
    box.ports.push(port); cable[side].portId = port.id;
    for (const role of cable.roles) for (const core of role.coreMap) {
      core.core = core.function; core[side].portId = port.id;
      const signal = core[side].signal;
      if (!groups.has(signal)) groups.set(signal, []);
      groups.get(signal).push({ portId: port.id, signal });
    }
    port.signals = port.signals.filter(row => groups.get(row.signal)?.some(contact => contact.portId === port.id));
    cable.profileSnapshot = { family: 'cable', source: { document: 'Фикстура' }, data: { execution: 'Фикстура', material: 'Cu', cores: cable.roles[0].coreMap.map(core => ({ label: core.core, function: core.function, material: 'Cu', sectionMm2: 2.5, r20OhmKm: 10, xOhmKm: 0, temperatureC: 20, faultTemperatureC: 20 })) } };
  }
  p.routingTerminals = [...groups].filter(([, contacts]) => contacts.length > 1).map(([label, contacts]) => ({ id: String(terminalId++), nodeId: box.id, label, contacts }));
  p.routingLines[0].settings.contactModelVersion = 1;
  p.routingSettings = { startAllowanceMm: 0, endAllowanceMm: 0, otherInstalledAllowanceMm: 0, purchasePercent: 0 };
  const line = p.routingLines[0], sourceNode = p.routingNodes.find(node => node.id === line.source.nodeId), loadNode = p.routingNodes.find(node => node.ports.some(port => port.kind === 'load'));
  p = model.applyRoutingPatch(p, electricalGroupPatch(p, { lineId: line.id, designation: 'QF1', sourceMarkId: sourceNode.host.markId, consumerMarkIds: [loadNode.host.markId] }).patch).project;
  return { p, box, loadMarkId: loadNode.host.markId, sourceMarkId: sourceNode.host.markId };
}

const disconnected = (project, markId) => electricalProjectIssues(project).filter(issue => issue.code === 'groupDisconnected' && issue.refs.some(ref => ref.collection === 'marks' && ref.id === markId));

test('QF: источник → вход коробки → клеммы L/N/PE → нагрузка связен', () => {
  const { p, loadMarkId } = contactFixture();
  assert.deepEqual(disconnected(p, loadMarkId), [], 'клеммы коробки подтверждают связь всех проводников');
});

test('QF: убрать клемму L, N или PE — разрыв каждого проводника обнаруживается', () => {
  const { p, box, loadMarkId } = contactFixture();
  const purposeOf = terminal => {
    const contact = terminal.contacts[0];
    const port = box.ports.find(row => row.id === contact.portId);
    return port?.signals.find(row => row.signal === contact.signal)?.purpose;
  };
  for (const purpose of ['phase', 'neutral', 'earth']) {
    const terminal = p.routingTerminals.find(row => purposeOf(row) === purpose);
    assert.ok(terminal, 'в фикстуре есть клемма ' + purpose);
    const without = { ...p, routingTerminals: p.routingTerminals.filter(row => row.id !== terminal.id) };
    assert.equal(disconnected(without, loadMarkId).length, 1, 'разрыв ' + purpose + ' обнаружен');
  }
});

test('QF: резервный отходящий кабель не считается подключённой цепью', () => {
  const { p, box, loadMarkId } = contactFixture();
  const away = p.routingCables.find(cable => cable.from.nodeId === box.id || cable.to.nodeId === box.id);
  const reserved = { ...p, routingCables: p.routingCables.map(cable => cable === away ? { ...cable, status: 'reserve' } : cable) };
  assert.equal(disconnected(reserved, loadMarkId).length, 1);
});

test('QF: два порта в одной точке без клеммы соединения не дают', () => {
  const { p, box, loadMarkId } = contactFixture();
  const entry = p.routingTerminals.find(terminal => {
    const contact = terminal.contacts[0], port = box.ports.find(row => row.id === contact.portId);
    return port?.signals.find(row => row.signal === contact.signal)?.purpose === 'phase';
  });
  const without = { ...p, routingTerminals: p.routingTerminals.filter(row => row.id !== entry.id) };
  assert.equal(disconnected(without, loadMarkId).length, 1);
});

test('L-in и L-out одного порта реле не являются постоянной перемычкой', () => {
  const project = {
    routingNodes: [{ id: '1', kind: 'controller', ports: [{ id: '1', signals: [{ signal: 'Lin', purpose: 'phase' }, { signal: 'Lout', purpose: 'switched' }] }] }],
    routingTerminals: [], routingCables: [], routingLines: [],
  };
  const graph = routingContactGraph(project);
  const from = routingContactKey({ nodeId: '1', portId: '1', signal: 'Lin' }), to = routingContactKey({ nodeId: '1', portId: '1', signal: 'Lout' });
  assert.notEqual(graph.representatives.get(from), graph.representatives.get(to), 'контакты реле — разные вершины');
});

test('DALI: посторонняя силовая коробка не рвёт шину, обрыв жилы — рвёт', () => {
  const source = { nodeId: '1', portId: '1' }, member = { nodeId: '2', portId: '2', dali: { currentMa: 6, passport: 'Фикстура', units: [{ kind: 'gear', address: 0 }] } };
  const base = () => ({
    routingNodes: [
      { id: '1', kind: 'controller', ports: [{ id: '1', kind: 'dali', signals: [{ signal: 'DA1', purpose: 'busA' }, { signal: 'DA2', purpose: 'busB' }] }] },
      { id: '2', kind: 'controller', ports: [{ id: '2', kind: 'dali', signals: [{ signal: 'DA1', purpose: 'busA' }, { signal: 'DA2', purpose: 'busB' }] }] },
      { id: '3', kind: 'junction', ports: [
        { id: '3', kind: 'dali', signals: [{ signal: 'DA1', purpose: 'busA' }, { signal: 'DA2', purpose: 'busB' }] },
        { id: '4', kind: 'dali', signals: [{ signal: 'DA1', purpose: 'busA' }, { signal: 'DA2', purpose: 'busB' }] },
        { id: '5', kind: 'power', signals: [{ signal: 'L', purpose: 'phase' }] },
        { id: '6', kind: 'power', signals: [{ signal: 'L', purpose: 'phase' }] },
      ] },
    ],
    routingLines: [{ id: '1', label: 'DALI', system: 'dali', source, members: [member], settings: { contactModelVersion: 1, dali: { supply: { kind: 'integrated', guaranteedMa: 10, maximumMa: 10, source: 'Фикстура' }, profileSnapshot: { source: { document: 'Паспорт шины' }, data: { passport: 'Паспорт шины', maxPathMm: 300000, maxTotalMm: 300000 } } } } }],
    routingCables: [
      { id: '1', walk: [], from: source, to: { nodeId: '3', portId: '3' }, status: 'connected', roles: [{ lineId: '1', coreMap: [
        { core: 'DA1', function: 'busA', from: { nodeId: '1', portId: '1', signal: 'DA1' }, to: { nodeId: '3', portId: '3', signal: 'DA1' } },
        { core: 'DA2', function: 'busB', from: { nodeId: '1', portId: '1', signal: 'DA2' }, to: { nodeId: '3', portId: '3', signal: 'DA2' } },
      ] }], profileSnapshot: { data: { passport: 'Кабель', adjacentPair: true, crossSectionMm2: 1.5, cores: [{ label: 'DA1' }, { label: 'DA2' }] } } },
      { id: '2', walk: [], from: { nodeId: '3', portId: '4' }, to: member, status: 'connected', roles: [{ lineId: '1', coreMap: [
        { core: 'DA1', function: 'busA', from: { nodeId: '3', portId: '4', signal: 'DA1' }, to: { nodeId: '2', portId: '2', signal: 'DA1' } },
        { core: 'DA2', function: 'busB', from: { nodeId: '3', portId: '4', signal: 'DA2' }, to: { nodeId: '2', portId: '2', signal: 'DA2' } },
      ] }], profileSnapshot: { data: { passport: 'Кабель', adjacentPair: true, crossSectionMm2: 1.5, cores: [{ label: 'DA1' }, { label: 'DA2' }] } } },
    ],
    routingTerminals: [{ id: '1', nodeId: '3', label: 'Шина', contacts: [{ portId: '3', signal: 'DA1' }, { portId: '4', signal: 'DA1' }] }, { id: '2', nodeId: '3', label: 'Шина', contacts: [{ portId: '3', signal: 'DA2' }, { portId: '4', signal: 'DA2' }] }],
    routingConstraints: [],
  });
  const geometry = { problems: [], segments: [], nodes: [] };
  const issues = project => validateRouting(project, { geometry, cableLength: () => 1000 });
  const clean = base();
  const before = issues(clean).filter(issue => issue.code === 'dali.disconnected');
  // Посторонняя силовая коробка: свои порты и своя перемычка.
  clean.routingNodes.push({ id: '4', kind: 'junction', ports: [
    { id: '7', kind: 'power', signals: [{ signal: 'L', purpose: 'phase' }] },
    { id: '8', kind: 'power', signals: [{ signal: 'L', purpose: 'phase' }] },
  ] });
  clean.routingTerminals.push({ id: '3', nodeId: '4', label: 'Чужая', contacts: [{ portId: '7', signal: 'L' }, { portId: '8', signal: 'L' }] });
  const withForeign = issues(clean).filter(issue => issue.code === 'dali.disconnected');
  assert.equal(withForeign.length, before.length, 'чужая коробка не добавляет разрывов DALI');
  // Обрыв одной жилы DALI: убираем перемычку DA2.
  clean.routingTerminals = clean.routingTerminals.filter(terminal => terminal.id !== '2');
  assert.ok(issues(clean).some(issue => issue.code === 'dali.disconnected'), 'обрыв жилы шины обнаружен');
});
