// Помещения по этажам: группировка списка и перехода в комнату.
import test from "node:test";
import assert from "node:assert/strict";

import {
  addMark,
  addOutline,
  addRoom,
  addScheme,
  createProject,
  setSchemeFloor,
  updateMark,
} from "../src/model.js";
import { roomsByFloor, roomsFloorLabel } from "../src/roomsByFloor.js";

const SQUARE = [
  { x: 0.1, y: 0.1 },
  { x: 0.5, y: 0.1 },
  { x: 0.5, y: 0.6 },
  { x: 0.1, y: 0.6 },
];

function fixture() {
  let project = createProject({ name: "Дом" });
  const first = addScheme(project, { name: "Первый", width: 1000, height: 800 });
  project = setSchemeFloor(first.project, first.scheme.id, 1).project;
  const second = addScheme(project, { name: "Второй", width: 1000, height: 800 });
  project = setSchemeFloor(second.project, second.scheme.id, 2).project;

  const kitchen = addRoom(project, "Кухня");
  project = addOutline(kitchen.project, { schemeId: first.scheme.id, roomId: kitchen.room.id, points: SQUARE }).project;
  const bedroom = addRoom(project, "Спальня");
  project = addOutline(bedroom.project, { schemeId: second.scheme.id, roomId: bedroom.room.id, points: SQUARE }).project;
  const hall = addRoom(project, "Холл");
  project = hall.project;
  const typeId = project.markTypes.find((type) => type.code === "В").id;
  const mark = addMark(project, {
    schemeId: second.scheme.id,
    typeId,
    kind: "point",
    points: [{ x: 0.2, y: 0.2 }],
  });
  project = updateMark(mark.project, mark.mark.id, { roomId: hall.room.id }).project;
  const loose = addRoom(project, "Гардероб");
  project = loose.project;

  return {
    project,
    first: first.scheme.id,
    second: second.scheme.id,
    kitchen: kitchen.room,
    bedroom: bedroom.room,
    hall: hall.room,
    loose: loose.room,
  };
}

test("комнаты собираются по этажам в порядке схем, без контура — последней группой", () => {
  const { project, first, second, kitchen, bedroom, hall, loose } = fixture();
  const layout = roomsByFloor(project, first);
  assert.deepEqual(layout.groups.map((group) => group.schemeId), [first, second]);
  assert.deepEqual(layout.groups.map((group) => group.floor), [1, 2]);
  assert.deepEqual(layout.groups[0].rooms.map((room) => room.id), [kitchen.id]);
  assert.deepEqual(layout.groups[1].rooms.map((room) => room.id), [bedroom.id, hall.id]);
  assert.deepEqual(layout.loose.map((room) => room.id), [loose.id]);
});

test("открытая схема поднимает свою группу первой", () => {
  const { project, first, second } = fixture();
  const layout = roomsByFloor(project, second);
  assert.deepEqual(layout.groups.map((group) => group.schemeId), [second, first]);
});

test("комната с контуром на двух этажах остаётся на открытом", () => {
  const { project: initial, first, second, kitchen } = fixture();
  const project = addOutline(initial, { schemeId: second, roomId: kitchen.id, points: SQUARE }).project;
  const layout = roomsByFloor(project, second);
  const onFirst = layout.groups.find((group) => group.schemeId === first);
  const onSecond = layout.groups.find((group) => group.schemeId === second);
  assert.ok(onSecond.rooms.some((room) => room.id === kitchen.id));
  assert.ok(!onFirst || !onFirst.rooms.some((room) => room.id === kitchen.id), "комната перечислена дважды");
  const occurrences = layout.groups.flatMap((group) => group.rooms).filter((room) => room.id === kitchen.id);
  assert.equal(occurrences.length, 1, "одна комната — одна строка списка");
});

test("метка на другом этаже не уводит комнату с её контура", () => {
  const { project, first, second, kitchen } = fixture();
  const typeId = project.markTypes.find((type) => type.code === "В").id;
  const mark = addMark(project, {
    schemeId: second,
    typeId,
    kind: "point",
    points: [{ x: 0.2, y: 0.2 }],
  });
  const next = updateMark(mark.project, mark.mark.id, { roomId: kitchen.id }).project;
  const layout = roomsByFloor(next, second);
  const onFirst = layout.groups.find((group) => group.schemeId === first);
  const onSecond = layout.groups.find((group) => group.schemeId === second);
  assert.ok(onFirst.rooms.some((room) => room.id === kitchen.id));
  assert.ok(!onSecond.rooms.some((room) => room.id === kitchen.id));
});

test("подпись этажа не повторяет «этаж» дважды и умеет жить без имени схемы", () => {
  assert.equal(roomsFloorLabel({ name: "1 этаж", floor: 1 }), "1 этаж");
  assert.equal(roomsFloorLabel({ name: "План дома", floor: 2 }), "Этаж 2 · План дома");
  assert.equal(roomsFloorLabel({ name: "", floor: 3 }), "Этаж 3");
  assert.equal(roomsFloorLabel({ name: "План", floor: null }), "План");
});

test("этаж без помещений группы не заводит; пустой проект — пустая раскладка", () => {
  const { project, first, second } = fixture();
  const one = roomsByFloor({ ...project, rooms: [] }, first);
  assert.deepEqual(one, { groups: [], loose: [] });
  const schemeOnly = roomsByFloor({ ...project, rooms: [], outlines: [], marks: [] }, second);
  assert.deepEqual(schemeOnly, { groups: [], loose: [] });
});
