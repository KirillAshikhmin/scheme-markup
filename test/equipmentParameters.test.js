import test from 'node:test';
import assert from 'node:assert/strict';
import { equipmentParameterRows, equipmentOpenData } from '../src/equipmentParameters.js';

const project = () => ({
  marks: [{ id: '1', typeId: '1', electrical: { designPowerW: 100, powerW: 50, status: 'owner' } }],
  markTypes: [{ id: '1', code: '' }],
  schemes: [], equipment: [], routingLines: [],
  equipmentUnits: [{ id: '1', kind: 'device', label: 'Прибор' }],
  equipmentFunctions: [{ id: '1', unitId: '1', kind: 'sense', label: 'Датчик' }],
});

test('параметры: проектное значение, паспорт и действующее стоят рядом', () => {
  const rows = equipmentParameterRows(project());
  const power = rows.find(row => row.parameter === 'powerW');
  assert.equal(power.designValue, 100);
  assert.equal(power.passportValue, 50);
  assert.equal(power.effectiveValue, 50);
  assert.equal(power.status, 'conflict', 'противоречие названо, а не перекрыто последним числом');
});

test('параметры: без паспорта проектное значение остаётся проектным', () => {
  const p = project(); p.marks[0].electrical = { designPowerW: 100, status: 'owner' };
  const power = equipmentParameterRows(p).find(row => row.parameter === 'powerW');
  assert.equal(power.designValue, 100);
  assert.equal(power.passportValue, null);
  assert.equal(power.status, 'design');
});

test('незавершённость: модель, электрические данные и паспорт датчика перечислены явно', () => {
  const open = equipmentOpenData(project());
  const codes = open.map(row => row.code);
  assert.ok(codes.includes('unitModelMissing'));
  assert.ok(codes.includes('unitElectricalMissing'));
  assert.ok(codes.includes('sensorDataMissing'));
  assert.equal(new Set(codes).size, codes.length, 'одна причина не дублируется');
});

test('незавершённость: контакт без входа и выхода не считается описанным', () => {
  const p = project();
  p.equipmentFunctions[0] = { id: '1', unitId: '1', kind: 'output', label: 'Реле', electrical: { switching: { contactType: 'NO' } } };
  assert.ok(equipmentOpenData(p).some(row => row.code === 'switchingLinksMissing'));
});
