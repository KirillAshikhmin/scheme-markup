import test from "node:test";
import assert from "node:assert/strict";
import { workspaceContext, workspaceRoomSelection, workspaceToolDock, workspaceFocusTransition } from "../src/workspace.js";
import { addRoom, createProject, updateRoom } from "../src/model.js";
import { roomsSelection } from "../src/panels/rooms.js";

const project = {
  id: "1", rooms: [{ id: "1" }, { id: "2" }],
  marks: [{ id: "1", schemeId: "1" }, { id: "2", schemeId: "1" }, { id: "3", schemeId: "2" }],
  outlines: [{ id: "1", schemeId: "1", roomId: "1" }],
};
const state = { project, schemeId: "1", screen: "scheme", layout: "desktop", selectedMarkIds: [] };

test("инструменты поля остаются в колонке на телефоне и без открытой схемы", () => {
  const editor = { ...state, project: { ...project, schemes: [{ id: "1" }] } };
  assert.equal(workspaceToolDock(editor), true);
  assert.equal(workspaceToolDock({ ...editor, screen: "drawing" }), true);
  for (const patch of [{ layout: "mobile" }, { app: "view" }, { screen: "volume" }, { screen: "scenarios" }, { project: null }, { schemeId: null }, { schemeId: "gone" }]) {
    assert.equal(workspaceToolDock({ ...editor, ...patch }), false);
  }
});

test("только план возвращает прежнюю видимость колонок, включая одну скрытую", () => {
  assert.deepEqual(workspaceFocusTransition([]), { hidden: ["left", "right"], previous: [] });
  assert.deepEqual(workspaceFocusTransition(["left", "right"], []), { hidden: [], previous: null });
  assert.deepEqual(workspaceFocusTransition(["left"]), { hidden: ["left", "right"], previous: ["left"] });
  assert.deepEqual(workspaceFocusTransition(["left", "right"], ["left"]), { hidden: ["left"], previous: null });
});

test("ручка колонки и сохранённые скрытые колонки не запирают только план", () => {
  assert.deepEqual(workspaceFocusTransition(["left", "right"]), { hidden: [], previous: null });
  // Пользователь вышел ручкой: новый вход запоминает уже изменённую раскладку.
  assert.deepEqual(workspaceFocusTransition(["right"], []), { hidden: ["left", "right"], previous: ["right"] });
});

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

test("режим Чертёж показывает свойства выбранного контура, но не карточку метки", () => {
  const drawing = { ...state, screen: "drawing", selectedOutlineId: "1", editPathId: "1", selectedMarkIds: ["1"] };
  assert.deepEqual(workspaceContext(drawing), { kind: "room", roomId: "1" });
  assert.deepEqual(
    workspaceContext({ ...drawing, selectedOutlineId: null, editPathId: null, inspectorRoomId: "2" }),
    { kind: "room", roomId: "2" },
  );
  assert.deepEqual(
    workspaceContext({ ...drawing, selectedOutlineId: null, editPathId: null, inspectorRoomId: null }),
    { kind: "empty" },
  );
});
test("настольный инспектор не забирает карточку у телефона, просмотра и других режимов", () => {
  for (const patch of [{ layout: "mobile" }, { app: "view" }, { screen: "volume" }, { screen: "scenarios" }, { project: null }]) {
    assert.deepEqual(workspaceContext({ ...state, selectedMarkIds: ["1"], ...patch }), { kind: "hidden" });
  }
});

test("в «Чертеже» лист открывает помещение, но не метку с прошлого экрана", () => {
  assert.deepEqual(workspaceContext({ ...state, screen: "drawing", selectedMarkIds: ["1"] }), { kind: "empty" });
  assert.deepEqual(workspaceContext({ ...state, screen: "drawing", inspectorRoomId: "2" }), { kind: "room", roomId: "2" });
  assert.deepEqual(workspaceContext({ ...state, screen: "drawing", selectedOutlineId: "1" }), { kind: "room", roomId: "1" });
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
