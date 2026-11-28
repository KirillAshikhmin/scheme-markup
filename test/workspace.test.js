import test from "node:test";
import assert from "node:assert/strict";
import { workspaceContext, workspaceRoomSelection } from "../src/workspace.js";
import { addRoom, createProject, updateRoom } from "../src/model.js";
import { roomsSelection } from "../src/panels/rooms.js";

const project = {
  id: "1", rooms: [{ id: "1" }, { id: "2" }],
  marks: [{ id: "1", schemeId: "1" }, { id: "2", schemeId: "1" }, { id: "3", schemeId: "2" }],
  outlines: [{ id: "1", schemeId: "1", roomId: "1" }],
};
const state = { project, schemeId: "1", screen: "scheme", layout: "desktop", selectedMarkIds: [] };

test("свойства не показывают первую метку вместо выбранной группы", () => {
  assert.deepEqual(workspaceContext({ ...state, selectedMarkIds: ["1", "2", "1"] }), { kind: "group", ids: ["1", "2"] });
  assert.deepEqual(workspaceContext({ ...state, selectedMarkIds: ["gone", "3", "2"] }), { kind: "mark", ids: ["2"] });
});

test("свойства помещения берут выбранный контур и не вспоминают старую комнату при выборе метки", () => {
  assert.deepEqual(workspaceContext({ ...state, selectedOutlineId: "1" }), { kind: "room", roomId: "1" });
  assert.deepEqual(workspaceContext({ ...state, inspectorRoomId: "2" }), { kind: "room", roomId: "2" });
  assert.deepEqual(workspaceContext({ ...state, inspectorRoomId: "2", selectedMarkIds: ["1"] }), { kind: "mark", ids: ["1"] });
  assert.deepEqual(workspaceContext({ ...state, inspectorRoomId: "gone" }), { kind: "empty" });
});

test("настольный инспектор не забирает карточку у телефона, просмотра и других режимов", () => {
  for (const patch of [{ layout: "mobile" }, { app: "view" }, { screen: "drawing" }, { screen: "volume" }, { screen: "scenarios" }, { project: null }]) {
    assert.deepEqual(workspaceContext({ ...state, selectedMarkIds: ["1"], ...patch }), { kind: "hidden" });
  }
});

test("помещение можно править до добавления первой схемы и после сохранения имени", () => {
  const created = addRoom(createProject({ name: "Новый объект" }), "Кухня");
  const selected = { ...state, project: created.project, ...roomsSelection(created.project, null, created.room.id) };
  assert.deepEqual(workspaceContext(selected), { kind: "room", roomId: created.room.id });
  const patch = {
    project: updateRoom(created.project, created.room.id, { name: "Кухня-гостиная" }).project,
    schemeId: null, selectedMarkIds: [],
  };
  const after = { ...selected, ...patch, inspectorRoomId: workspaceRoomSelection(selected, patch) };
  assert.deepEqual(workspaceContext(after), { kind: "room", roomId: created.room.id });
  assert.equal(after.project.rooms[0].name, "Кухня-гостиная");
});

test("commit с прежним выделением сохраняет инспектор комнаты без контура, явный выбор снимает", () => {
  const current = { ...state, inspectorRoomId: "2" };
  assert.equal(workspaceRoomSelection(current, { project: { ...project }, schemeId: "1", selectedMarkIds: [] }), "2");
  assert.equal(workspaceRoomSelection(current, { project: { ...project }, selectedMarkIds: ["1"] }), null);
  assert.equal(workspaceRoomSelection(current, { selectedMarkIds: [] }), null);
});

test("смена схемы, объекта и выделения снимает отдельный выбор комнаты, правка комнаты сохраняет", () => {
  const current = { ...state, inspectorRoomId: "2" };
  assert.equal(workspaceRoomSelection(current, { schemeId: "2" }), null);
  assert.equal(workspaceRoomSelection(current, { project: { ...project, id: "2" } }), null);
  assert.equal(workspaceRoomSelection(current, { selectedMarkIds: [] }), null);
  assert.equal(workspaceRoomSelection(current, { selectedOutlineId: null }), null);
  assert.equal(workspaceRoomSelection(current, { project: { ...project } }), "2");
  assert.equal(workspaceRoomSelection(current, { inspectorRoomId: "1", selectedMarkIds: [] }), "1");
});
