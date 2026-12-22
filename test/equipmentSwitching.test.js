import test from 'node:test';
import assert from 'node:assert/strict';
import { equipmentFunctionElectricalValid, equipmentFunctionSwitchingValid } from '../src/equipmentConnectionData.js';
import { electricalProjectIssues } from '../src/routing/electricalProject.js';

const ref = (collection, id) => ({ collection, id });
const signal = (name, purpose) => ({ signal: name, purpose });
function relayFixture(switching) {
  const ports = {
    source: { id: '1', signals: [signal('L', 'phase'), signal('N', 'neutral'), signal('PE', 'earth')], requiredSignals: ['L', 'N', 'PE'] },
    relay: { id: '2', signals: [signal('Lin', 'phase'), signal('N', 'neutral'), signal('PE', 'earth'), signal('Lout', 'switched')] },
    load: { id: '3', signals: [signal('L', 'phase'), signal('N', 'neutral'), signal('PE', 'earth')], requiredSignals: ['L', 'N', 'PE'] },
  };
  const end = (nodeId, portId, name) => ({ nodeId, portId, signal: name });
  const cores = (from, to, pairs) => pairs.map(([core, fn, a, b]) => ({ core, function: fn, from: end(from.nodeId, from.portId, a), to: end(to.nodeId, to.portId, b) }));
  return {
    marks: ['1', '2', '3'].map(id => ({ id, typeId: '1' })),
    markTypes: [{ id: '1', code: '' }],
    routingNodes: [
      { id: '1', kind: 'powerSupply', host: { markId: '1' }, ports: [ports.source] },
      { id: '2', kind: 'controller', host: { markId: '2' }, data: { equipmentUnitId: '1' }, ports: [ports.relay] },
      { id: '3', kind: 'controller', host: { markId: '3' }, ports: [ports.load] },
    ],
    routingCables: [
      { id: '1', status: 'connected', from: { nodeId: '1', portId: '1' }, to: { nodeId: '2', portId: '2' }, walk: [], roles: [{ lineId: '1', coreMap: cores({ nodeId: '1', portId: '1' }, { nodeId: '2', portId: '2' }, [['1', 'phase', 'L', 'Lin'], ['2', 'neutral', 'N', 'N'], ['3', 'earth', 'PE', 'PE']]) }] },
      { id: '2', status: 'connected', from: { nodeId: '1', portId: '1' }, to: { nodeId: '3', portId: '3' }, walk: [], roles: [{ lineId: '1', coreMap: cores({ nodeId: '1', portId: '1' }, { nodeId: '3', portId: '3' }, [['1', 'phase', 'L', 'L'], ['2', 'neutral', 'N', 'N'], ['3', 'earth', 'PE', 'PE']]) }] },
    ],
    routingLines: [{ id: '1', system: 'power', topology: 'star', source: { nodeId: '1', portId: '1' }, members: [{ nodeId: '3', portId: '3' }],
      settings: { contactModelVersion: 1, powerGroup: { designation: 'QF1', sourceMarkId: '1', consumerMarkIds: ['3'] } } }],
    routingTerminals: [], routingConstraints: [],
    equipmentUnits: [{ id: '1', kind: 'device', label: 'Реле', location: { routingNodeId: '2' } }],
    equipmentFunctions: [
      { id: '1', unitId: '1', kind: 'input', label: 'Управление', endpoints: [{ nodeId: '2', portId: '2' }] },
      { id: '2', unitId: '1', kind: 'output', label: 'Контакт', endpoints: [{ nodeId: '2', portId: '2' }], electrical: switching ? { switching } : undefined },
    ],
  };
}
const codes = project => electricalProjectIssues(project);

// Второй кабель фикстуры соединяет источник напрямую с нагрузкой, поэтому
// для проверки реле он заменяется кабелем «реле → нагрузка».
function relayOnly(switching) {
  const project = relayFixture(switching);
  project.routingCables[1] = { id: '2', status: 'connected', from: { nodeId: '2', portId: '2' }, to: { nodeId: '3', portId: '3' }, walk: [], roles: [{ lineId: '1', coreMap: [
    { core: '1', function: 'phase', from: { nodeId: '2', portId: '2', signal: 'Lout' }, to: { nodeId: '3', portId: '3', signal: 'L' } },
    { core: '2', function: 'neutral', from: { nodeId: '2', portId: '2', signal: 'N' }, to: { nodeId: '3', portId: '3', signal: 'N' } },
    { core: '3', function: 'earth', from: { nodeId: '2', portId: '2', signal: 'PE' }, to: { nodeId: '3', portId: '3', signal: 'PE' } },
  ] }] };
  return project;
}

test('переключающий контакт: тип, вход и выход хранятся и проверяются', () => {
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'NO', inputFunctionId: '1', outputFunctionId: '2' }), true);
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'NC', inputFunctionId: '1' }), true);
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'conditional', condition: 'по датчику движения', inputFunctionId: '1', outputFunctionId: '2' }), true);
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'conditional', inputFunctionId: '1' }), false, 'условие обязательно');
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'toggle' }), false, 'неизвестный тип контакта');
  assert.equal(equipmentFunctionSwitchingValid({ contactType: 'NO', inputFunctionId: 'x' }), false, 'ссылка должна быть идентификатором');
  assert.equal(equipmentFunctionElectricalValid({ switching: { contactType: 'NO', outputFunctionId: '2' } }), true);
  assert.equal(equipmentFunctionElectricalValid({ switching: { contactType: 'NO', outputFunctionId: 'x' } }), false);
});

test('QF: реле с описанным контактом не даёт разрыва и не выдаёт связь за постоянную', () => {
  const issues = codes(relayOnly({ contactType: 'NO', inputFunctionId: '1', outputFunctionId: '2' }));
  assert.equal(issues.some(issue => issue.code === 'groupDisconnected'), false, 'управляемый контакт — не разрыв');
  assert.equal(issues.some(issue => issue.code === 'switchingUnknown'), false, 'данные о контакте достаточны');
  assert.equal(issues.some(issue => ['switchingLinksMissing', 'switchingReferenceMissing', 'switchingKindMismatch'].includes(issue.code)), false);
});

test('QF: устройство на пути без данных о контакте — незавершённость, а не разрыв', () => {
  const issues = codes(relayOnly(null));
  assert.equal(issues.some(issue => issue.code === 'groupDisconnected'), false, 'молчание модели не становится ошибкой объекта');
  assert.ok(issues.some(issue => issue.code === 'switchingUnknown'), 'нет данных о типе контакта и входе/выходе');
});

test('узел с клеммами и реле проводит через точно назначенную пару, соседние контакты не соединяются', () => {
  const p = relayOnly({ contactType: 'NO', inputFunctionId: '1', outputFunctionId: '2' });
  p.routingNodes[1].kind = 'junction';
  const [input, output] = p.equipmentFunctions;
  const broken = () => codes(p).some(issue => issue.code === 'groupDisconnected');
  assert.ok(broken());
  input.endpoints[0].signal = 'Lin';
  output.endpoints[0].signal = 'Lout';
  assert.equal(broken(), false);
  output.endpoints[0].signal = 'N';
  assert.ok(broken());
  output.endpoints[0].signal = 'Lout';
  input.endpoints[0].signal = 'PE';
  assert.ok(broken());
  input.endpoints[0].signal = 'Lin';
  p.routingCables[1].roles[0].coreMap[1].from.signal = 'unconnected';
  assert.ok(broken());
});

test('QF: потерянная ссылка контакта не считается доказанным замыканием', () => {
  const issues = codes(relayOnly({ contactType: 'NO', inputFunctionId: '99', outputFunctionId: '2' }));
  assert.ok(issues.some(issue => issue.code === 'switchingReferenceMissing'));
  assert.equal(issues.some(issue => issue.code === 'groupDisconnected'), false);
});
