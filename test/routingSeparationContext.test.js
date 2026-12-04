import test from 'node:test';
import assert from 'node:assert/strict';
import { routingSeparationBetween, routingZoneValid } from '../src/routing/networkData.js';

const rule = extra => ({ systems: ['power', 'signal'], distanceMm: 300, sharedPath: 'forbidden', sharedCable: 'unknown', source: 'СП 256', status: 'verified', ...extra });
const project = rules => ({ routingSettings: { systemDistanceMm: 300, separationRules: rules } });

test('правило пары систем учитывает способ прокладки участка', () => {
  const p = project([rule({ method: 'wall' })]);
  const wall = routingSeparationBetween(p, ['power'], ['signal'], { methods: ['wall'] });
  assert.equal(wall.contextMissing, false);
  assert.equal(wall.distanceMm, 300);
  const tray = routingSeparationBetween(p, ['power'], ['signal'], { methods: ['tray'] });
  assert.equal(tray.contextMissing, true, 'правило стены не применяется к лотку');
  assert.equal(tray.distanceMm, null, 'вслепую предел не подставляется');
  const unknown = routingSeparationBetween(p, ['power'], ['signal'], { methods: [] });
  assert.equal(unknown.contextMissing, true, 'способ участка не угадывается');
});

test('правило без способа прокладки остаётся общим', () => {
  const p = project([rule()]);
  assert.equal(routingSeparationBetween(p, ['power'], ['signal'], { methods: ['tray'] }).distanceMm, 300);
});

test('экран ослабляет предел только с источником, статусом и областью действия', () => {
  const verified = project([rule({ screen: { type: 'partition', scope: 'pair', status: 'verified', source: 'Паспорт разделителя', distanceMm: 100 } })]);
  const applied = routingSeparationBetween(verified, ['power'], ['signal'], { methods: ['wall'] });
  assert.equal(applied.screenUnconfirmed, false);
  assert.equal(applied.distanceMm, 100, 'подтверждённый экран снижает предел');

  const unproven = project([rule({ screen: { type: 'partition', scope: 'pair', status: 'draft' } })]);
  const pending = routingSeparationBetween(unproven, ['power'], ['signal'], { methods: ['wall'] });
  assert.equal(pending.screenUnconfirmed, true);
  assert.equal(pending.distanceMm, 300, 'слово «экран» без источника предел не ослабляет');

  const noScope = project([rule({ screen: { type: 'shield', status: 'verified', source: 'Паспорт', distanceMm: 50 } })]);
  assert.equal(routingSeparationBetween(noScope, ['power'], ['signal'], { methods: ['wall'] }).screenUnconfirmed, true, 'без области действия экран не действует');
});

test('внутренняя зона требует щита, границ и условий', () => {
  assert.equal(routingZoneValid({ kind: 'external' }), true);
  assert.equal(routingZoneValid({ kind: 'external', boardUnitId: '1' }), false);
  assert.equal(routingZoneValid({ kind: 'internal' }), true, 'неполная зона остаётся записью, но проверка её назовёт');
  assert.equal(routingZoneValid({ kind: 'internal', boardUnitId: '1', boundaries: 'внутри корпуса', conditions: 'разделители' }), true);
  assert.equal(routingZoneValid({ kind: 'internal', boardUnitId: 1 }), false);
});
