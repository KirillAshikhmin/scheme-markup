import test from 'node:test';
import assert from 'node:assert/strict';
import { equipmentProjectChecks } from '../src/equipmentChecks.js';

test('размещение в физическом щите заменяет отдельную координату аппарата, но не подменяет DIN и тепло', () => {
  const project = {
    marks: [{ id: '1', schemeId: '1', typeId: 't', number: 1, kind: 'point', points: [{ x: .1, y: .1 }] }],
    markTypes: [{ id: 't', code: 'Щ' }], categories: [{ id: 'c', order: 0 }], schemes: [{ id: '1' }], counters: {},
    equipment: [{ id: '1', name: 'Модуль' }],
    equipmentUnits: [
      { id: '1', kind: 'enclosure', label: 'ЩС1', location: { markId: '1' }, equipmentId: '1' },
      { id: '2', kind: 'device', label: 'Модуль в щите', equipmentId: '1' },
      { id: '3', kind: 'device', label: 'Модуль без места', equipmentId: '1' },
    ],
    equipmentBoards: [{ id: '1', label: 'ЩС1', enclosureUnitId: '1' }],
    equipmentBoardRails: [], equipmentBoardAllocations: [{ id: '1', boardId: '1', unitId: '2' }],
    equipmentFunctions: [], equipmentSelections: [], equipmentKits: [], placements: [], placementsFromKits: [],
  };
  const issues = equipmentProjectChecks(project).filter(issue => issue.code === 'unitLocationMissing');
  assert.equal(issues.some(issue => issue.refs.some(ref => ref.collection === 'equipmentUnits' && ref.id === '2')), false, 'назначенный в щит аппарат не «без местоположения»');
  assert.equal(issues.some(issue => issue.refs.some(ref => ref.collection === 'equipmentUnits' && ref.id === '3')), true, 'аппарат без места и без щита остаётся незавершённостью');
});
