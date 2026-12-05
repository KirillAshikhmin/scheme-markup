import test from 'node:test';
import assert from 'node:assert/strict';
import { routingRoomIndex, routingCableInRoom, routingIssueRooms } from '../src/routing/presentation.js';

function fixture() {
  return {
    schemes: [{ id: '1', name: 'Этаж', width: 1000, height: 1000, scale: { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 } }],
    rooms: [{ id: '1', name: 'Спальня' }, { id: '2', name: 'Кухня' }],
    outlines: [{ id: '1', schemeId: '1', roomId: '1', points: [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }] }],
    marks: [{ id: '1', schemeId: '1', roomId: '1' }, { id: '2', schemeId: '1', roomId: '1' }],
    routingNodes: [
      { id: '1', schemeId: '1', kind: 'junction', host: { markId: '1' } },
      { id: '2', schemeId: '1', kind: 'controller', host: { markId: '2' } },
    ],
    routingSegments: [{ id: '1', fromNodeId: '1', toNodeId: '2' }],
    routingCables: [{ id: '1', from: { nodeId: '1', portId: '1' }, to: { nodeId: '2', portId: '2' }, walk: [{ segmentId: '1' }] }],
  };
}

test('помещение замечания: точка конфликта попадает в комнату по полигону', () => {
  const project = fixture();
  const index = routingRoomIndex(project);
  const point = { x: 5000, y: 5000 };
  assert.deepEqual([...routingIssueRooms(index, { refs: [{ collection: 'routingNodes', id: '1' }], evidence: { pointMm: point } })], ['1']);
});

test('помещение замечания: кабель находится в комнате его узлов и участков', () => {
  const project = fixture();
  const index = routingRoomIndex(project);
  const rooms = routingIssueRooms(index, { refs: [{ collection: 'routingCables', id: '1' }] });
  assert.deepEqual([...rooms], ['1']);
});

test('помещение замечания: без комнаты фильтр не приписывает её произвольно', () => {
  const project = fixture();
  project.marks[0].roomId = null; project.marks[1].roomId = null;
  const index = routingRoomIndex(project);
  assert.equal(routingIssueRooms(index, { refs: [{ collection: 'routingCables', id: '1' }] }).size, 0);
  const point = { x: 9500, y: 9500 };
  assert.equal(routingIssueRooms(index, { refs: [{ collection: 'routingNodes', id: '1' }], evidence: { pointMm: point } }).size, 0);
});

test('помещение замечания: несколько комнат у кабеля не схлопываются в одну', () => {
  const project = fixture();
  project.marks[1].roomId = '2'; project.rooms.push({ id: '2', name: 'Кухня' });
  const index = routingRoomIndex(project);
  assert.deepEqual([...routingIssueRooms(index, { refs: [{ collection: 'routingCables', id: '1' }] })].sort(), ['1', '2']);
});

test('фильтр по помещению: кабель попадает в комнаты своих концов', () => {
  const project = fixture();
  project.marks[1].roomId = '2';
  const index = routingRoomIndex(project);
  assert.equal(routingCableInRoom(index, '1', '1'), true);
  assert.equal(routingCableInRoom(index, '1', '2'), true);
  assert.equal(routingCableInRoom(index, '1', '3'), false);
});

test('фильтр по помещению: пустое помещение снимает фильтр', () => {
  const index = routingRoomIndex(fixture());
  assert.equal(routingCableInRoom(index, '1', ''), true);
  assert.equal(routingCableInRoom(null, '1', ''), true);
});

test('фильтр по помещению: кабель без комнаты ничьим не считается', () => {
  const project = fixture();
  project.marks[0].roomId = null;
  project.marks[1].roomId = null;
  const index = routingRoomIndex(project);
  assert.equal(routingCableInRoom(index, '1', '1'), false);
});
