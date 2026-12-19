// Помещения объекта: раздел левой колонки со списком комнат, цветом, числом
// меток и контурами. Заводятся они и на ходу — из поля «Помещение» в списке
// меток, — поэтому главное здесь не список, а `roomsEnsure`: одно и то же
// название не должно плодить двойников.
//
// Список слева выбирает помещение; его параметры живут в инспекторе справа.
// Команды и история остаются у этой панели.
import {
  PANEL_IDS,
  appAllows,
  registerPanel,
  reportAppError,
  SCREEN_DEFAULT,
  SECTION_IDS,
  setScreen,
  setSectionBadge,
} from "../app.js";
import {
  addRoom,
  colorsInUse,
  deleteRoom,
  findRoom,
  listedMarks,
  outlinesInOrder,
  rgbToHex,
  roomCeilingChosen,
  roomHasCeiling,
  roomHasFloor,
  roomPaintOf,
  roomWallsPaint,
  roomsInOrder,
  schemesInOrder,
  setRoomCeiling,
  setRoomFloor,
  setRoomPaint,
  setRoomWallsPaint,
  updateRoom,
} from "../model.js";
import { strings, text } from "../strings.js";
import { roomsByFloor, roomsFloorLabel } from "../roomsByFloor.js";
import { workspaceContext } from "../workspace.js";
import { uiButton, uiConfirm, uiEl, uiIconButton, uiIconLabelButton, uiModal } from "./ui.js";
import { colorPaintField, colorPickerButton } from "./colorPicker.js";
import { VOLUME_CEILING_RGB, VOLUME_FLOOR_RGB, VOLUME_WALL_RGB } from "../volume.js";
import { CANVAS_MODE_ROOM_TRACE, canvasCommit, canvasRoomTraceSaid, canvasStartRoomTrace } from "../canvas.js";
import { roomTraceReady } from "../roomTrace.js";

// Кнопка цвета помещения: открывает своё окно выбора. Занятыми в него уходят
// и цвета соседних комнат, и цвета категорий: контуров на плане бывает
// десяток, а метка своей же комнаты не должна повторять цвет её заливки.
function roomColorField(project, room, onChange) {
  return colorPickerButton({
    value: room.color,
    used: colorsInUse(project, { exceptRoomId: room.id }),
    title: strings.rooms.color,
    onPick: onChange,
  });
}

// Цвета, которыми «Объём» рисует некрашеное: поле краски показывает их
// пунктиром, пока человек своего не выбрал.
const ROOMS_PAINT_FALLBACK = {
  floor: rgbToHex({ r: VOLUME_FLOOR_RGB[0], g: VOLUME_FLOOR_RGB[1], b: VOLUME_FLOOR_RGB[2] }),
  ceiling: rgbToHex({ r: VOLUME_CEILING_RGB[0], g: VOLUME_CEILING_RGB[1], b: VOLUME_CEILING_RGB[2] }),
  walls: rgbToHex({ r: VOLUME_WALL_RGB[0], g: VOLUME_WALL_RGB[1], b: VOLUME_WALL_RGB[2] }),
};

function roomsKey(name) {
  return String(name == null ? "" : name).trim().toLowerCase();
}

export function roomsFind(project, name) {
  const key = roomsKey(name);
  if (!key) return null;
  return project.rooms.find((room) => roomsKey(room.name) === key) || null;
}

// «Было или заведём»: пустое название — это «без помещения», а не комната
// с пустым именем.
export function roomsEnsure(project, name) {
  const found = roomsFind(project, name);
  if (found) return { project, room: found };
  if (!roomsKey(name)) return { project, room: null };
  const created = addRoom(project, name);
  return { project: created.project, room: created.room };
}

/**
 * Сколько меток у комнаты. Комментарии не считаются (G167): число читают как
 * «сколько тут позиций», а плашка — надпись на чертеже.
 *
 * Помещение комментарию при этом проставляется, как всем, — по контуру. Это
 * нужно фильтру: сузив список комнатой, человек работает над ней, и
 * замечания, которые он сам же к этой комнате и написал, должны остаться на
 * плане. В карточке комментария помещение не показывается — там и без него
 * видно, где плашка стоит.
 */
export function roomsUsage(project, roomId) {
  return listedMarks(project.marks).filter((mark) => mark.roomId === roomId).length;
}

// Строки списка: комната, сколько у неё меток и есть ли контур на этой схеме.
// Чистая функция — на ней и стоят тесты раздела.
export function roomsRows(project, schemeId) {
  const outlines = schemeId ? outlinesInOrder(project, schemeId) : [];
  return roomsInOrder(project).map((room) => {
    const outline = outlines.find((item) => item.roomId === room.id) || null;
    return {
      room,
      marks: roomsUsage(project, room.id),
      outlineId: outline ? outline.id : null,
      // Пол помещения (таск 209): по умолчанию есть, и строка списка — его дом.
      hasFloor: roomHasFloor(project, room.id),
      // Потолок (правка после сборки сценариев): сам по стенам этой схемы или
      // выбранный рукой — кнопка говорит, что из двух.
      hasCeiling: roomHasCeiling(project, room.id, schemeId),
      ceilingChosen: roomCeilingChosen(project, room.id),
      // Крашены ли пол или потолок (покраска): кнопка краски тогда отмечена.
      painted: Boolean(roomPaintOf(room, "floor") || roomPaintOf(room, "ceiling")),
    };
  });
}

// Комната может быть на другом этаже. Сначала остаёмся на текущей схеме,
// если её контур уже здесь, иначе открываем существующее место помещения.
export function roomsSelection(project, schemeId, roomId) {
  const outlines = schemesInOrder(project).flatMap((scheme) => outlinesInOrder(project, scheme.id));
  const outline = outlines.find((item) => item.schemeId === schemeId && item.roomId === roomId) ||
    outlines.find((item) => item.roomId === roomId);
  const marks = project.marks.filter((mark) => mark.roomId === roomId);
  const mark = marks.find((item) => item.schemeId === schemeId) || marks[0];
  return {
    schemeId: outline ? outline.schemeId : mark ? mark.schemeId : schemeId,
    inspectorRoomId: roomId, activeRoomId: roomId,
    selectedOutlineId: outline ? outline.id : null, selectedMarkIds: [], mode: "select",
  };
}

// Что делает поле добавления: завести комнату или — если такая уже есть —
// сразу обвести её заново. Вторая ветка и заменяет прежний выбор помещения
// из раздела «Метки»: там можно было взять комнату с контуром и обвести ещё раз.
export function roomsAddAction(project, name) {
  const trimmed = String(name == null ? "" : name).trim();
  if (!trimmed) return { kind: "none", roomId: null, name: "" };
  const found = roomsFind(project, trimmed);
  return found
    ? { kind: "draw", roomId: found.id, name: trimmed }
    : { kind: "create", roomId: null, name: trimmed };
}

/**
 * Что делает кнопка «по чертежу»: `trace` — считать контур по стенам, `tell` —
 * сказать, чего не хватает, `name` — попросить название, `scheme` — попросить
 * план. Чистая функция, потому что проверок четыре и порядок у них важен:
 * сперва то, что мешает **вообще**, потом то, что мешает **этому** помещению.
 *
 * Кнопка при этом не гасится и не прячется: «чертежа нет» — это не поломка, а
 * состояние, у которого есть ответ, откуда чертёж берётся. Погашенная кнопка
 * этот ответ сказать не может — нажатия у неё не бывает.
 */
export function roomsTraceAction(project, schemeId, name, ready) {
  if (!project) return { kind: "none", roomId: null, name: "" };
  if (!schemeId) return { kind: "scheme", roomId: null, name: "" };
  if (ready && !ready.ok) return { kind: "tell", roomId: null, name: "", reason: ready.reason };
  const action = roomsAddAction(project, name);
  if (action.kind === "none") return { kind: "name", roomId: null, name: "" };
  return { kind: action.kind === "draw" ? "trace" : "create", roomId: action.roomId, name: action.name };
}

// Что делает кнопка контура: нарисовать новый или править вершины прежнего.
// Правка — это режим выбора с выделенным контуром: дальше вершины таскаются
// на холсте, «+» на стенке добавляет, двойной клик убирает.
export function roomsOutlineAction(row) {
  return row && row.outlineId ? "edit" : "draw";
}

function mountRoomsPanel(host, api) {
  const { getState, setState, subscribe, notify } = api;
  const list = uiEl("div", { class: "rooms" });
  let listKey = null;
  const inspector = document.getElementById("workspace-room-properties");
  const input = uiEl("input", {
    class: "ui-input",
    type: "text",
    placeholder: strings.rooms.namePlaceholder,
    on: {
      keydown: (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        addAndDraw();
      },
    },
  });
  const addButton = uiButton(strings.rooms.addAndDraw, {
    class: "ui-btn ui-btn--accent",
    title: strings.rooms.addAndDrawHint,
    on: { click: () => addAndDraw() },
  });
  // Второй способ — рядом, а не вместо: без чертежа обводят руками, и этот
  // порядок кнопок («обвести» первой) так и говорит.
  const traceButton = uiButton(strings.rooms.addAndTrace, {
    class: "ui-btn",
    title: strings.rooms.addAndTraceHint,
    on: { click: () => addAndTrace() },
  });
  const addRow = uiEl("div", { class: "rooms__add" }, [input, addButton, traceButton]);
  host.replaceChildren(addRow, list);

  function project() {
    return getState().project;
  }

  function fail(error) {
    reportAppError(error);
  }

  function commit(after, label, options) {
    canvasCommit(project(), after, label, options);
  }

  // Комната заводится и сразу берётся в обводку: режим рисования включается тем
  // же шагом истории, искать его отдельно не нужно.
  function addAndDraw() {
    const state = getState();
    if (!state.project) return;
    const action = roomsAddAction(state.project, input.value);
    // Пустое поле: прежде кнопка молчала, и нажатие выглядело поломкой.
    if (action.kind === "none") {
      notify(strings.rooms.needName);
      return;
    }
    if (action.kind === "draw") {
      input.value = "";
      startDrawing(action.roomId);
      return;
    }
    try {
      const created = addRoom(state.project, action.name);
      input.value = "";
      // Завели и обводим — значит идём на план: контур живёт там. Раздел
      // «Помещения» теперь стоит только в «Чертеже», и без этой строки
      // обводка начиналась бы за кадром.
      setScreen(SCREEN_DEFAULT);
      canvasCommit(state.project, created.project, strings.history.addRoom, {
        patch: drawPatch(created.room.id),
      });
      if (!state.schemeId) notify(strings.canvas.needScheme);
    } catch (error) {
      fail(error);
    }
  }

  // Та же дорога, что у обводки, но заканчивается она одним кликом по комнате:
  // режим холста ставит `canvasStartRoomTrace`, контур считает он же.
  function addAndTrace() {
    const state = getState();
    const ready = state.project && state.schemeId ? roomTraceReady(state.project, state.schemeId) : null;
    const action = roomsTraceAction(state.project, state.schemeId, input.value, ready);
    if (action.kind === "none") return;
    if (action.kind === "scheme") {
      notify(strings.canvas.needScheme);
      return;
    }
    // Чертежа нет — не молчим: сказано и чего не хватает, и откуда это берётся.
    if (action.kind === "tell") {
      notify(canvasRoomTraceSaid(state.project, action), "error");
      return;
    }
    if (action.kind === "name") {
      notify(strings.rooms.needName);
      return;
    }
    if (action.kind === "trace") {
      input.value = "";
      if (state.screen === "drawing") {
        setState({ activeRoomId: action.roomId, inspectorRoomId: action.roomId, mode: CANVAS_MODE_ROOM_TRACE, selectedOutlineId: null, selectedMarkIds: [], editPathId: null });
      } else canvasStartRoomTrace(action.roomId);
      return;
    }
    try {
      const created = addRoom(state.project, action.name);
      input.value = "";
      // При выборе точки нового контура остаёмся на текущем поле.
      if (state.screen !== "drawing") setScreen(SCREEN_DEFAULT);
      canvasCommit(state.project, created.project, strings.history.addRoom, {
        patch: { activeRoomId: created.room.id, inspectorRoomId: created.room.id, mode: CANVAS_MODE_ROOM_TRACE, selectedOutlineId: null, selectedMarkIds: [], editPathId: null },
      });
    } catch (error) {
      fail(error);
    }
  }

  // Без схемы рисовать негде: комната заводится, режим остаётся прежним.
  function drawPatch(roomId) {
    return getState().schemeId
      ? { activeRoomId: roomId, mode: "room", selectedOutlineId: null }
      : { activeRoomId: roomId };
  }

  // Кнопка у комнаты: нет контура — обводим, есть — выделяем его и правим
  // вершины на плане.
  //
  // И то и другое делается **на плане**, а раздел «Помещения» стоит в колонке
  // во всех трёх режимах (таск 153): если на экране чертёж или объём, план
  // надо вернуть — иначе обводка началась бы за кадром.
  function startOutline(roomId) {
    const state = getState();
    if (!state.schemeId) {
      notify(strings.canvas.needScheme);
      return;
    }
    const row = roomsRows(state.project, state.schemeId).find((item) => item.room.id === roomId);
    if (roomsOutlineAction(row) !== "edit") {
      startDrawing(roomId);
      return;
    }
    if (state.screen !== "drawing") setScreen(SCREEN_DEFAULT);
    setState({ mode: "select", selectedOutlineId: row.outlineId, selectedMarkIds: [], activeRoomId: roomId, inspectorRoomId: roomId, editPathId: row.outlineId });
    notify(strings.rooms.outlineEditing);
  }

  // Обводка с нуля — та самая дорога, что была в разделе «Метки»: она осталась
  // и для комнаты, у которой контур уже есть (вписать её название в поле).
  function startDrawing(roomId) {
    if (!getState().schemeId) {
      notify(strings.canvas.needScheme);
      return;
    }
    const state = getState();
    if (state.screen !== "drawing") setScreen(SCREEN_DEFAULT);
    setState({ activeRoomId: roomId, inspectorRoomId: roomId, mode: "room", selectedOutlineId: null, selectedMarkIds: [], editPathId: null });
  }

  function rename(roomId, name) {
    const current = findRoom(project(), roomId);
    if (!current || name.trim() === current.name) return;
    try {
      commit(updateRoom(project(), roomId, { name }).project, strings.history.renameRoom);
    } catch (error) {
      fail(error);
      render();
    }
  }

  /**
   * Снять или вернуть пол (таск 209, G317).
   *
   * Это **свойство помещения**, а не отметка показа: оно уезжает с объектом к
   * напарнику и меняет объём у обоих. Поэтому идёт оно через историю, как
   * имя и цвет, а не через настройки браузера.
   */
  function toggleFloor(roomId) {
    const before = project();
    const row = roomsRows(before, getState().schemeId).find((item) => item.room.id === roomId);
    if (!row) return;
    let after;
    try {
      after = setRoomFloor(before, roomId, !row.hasFloor);
    } catch (error) {
      fail(error);
      return;
    }
    if (!after.changed) return;
    commit(after.project, strings.history.roomFloor);
  }

  /**
   * Поставить или снять потолок (правка после сборки сценариев): «если высота
   * стены 0, то там потолка нет, только пол, если не указано иное». Выбор,
   * совпавший с выводом по стенам, модель снимает — помещение снова следует за
   * стенами (`setRoomCeiling`).
   */
  function toggleCeiling(roomId) {
    const before = project();
    const schemeId = getState().schemeId;
    const row = roomsRows(before, schemeId).find((item) => item.room.id === roomId);
    if (!row) return;
    let after;
    try {
      after = setRoomCeiling(before, roomId, !row.hasCeiling, schemeId);
    } catch (error) {
      fail(error);
      return;
    }
    if (!after.changed) return;
    commit(after.project, strings.history.roomCeiling);
  }

  // ——— покраска помещения (правка без автопилота, 2026-10-25) ———
  //
  // «Пол и потолок один цвет на помещение, включая их проёмы». Окно — по
  // кнопке в строке: три поля в строку не влезли бы, а колонка у помещений
  // одна на все режимы. Третье поле — все стены помещения разом: по одной их
  // красят в строке стены на «Чертеже», а квартиру из восьми комнат так
  // красили бы полсотни раз. Каждый выбор — свой шаг истории, окно лишь
  // показывает объект, каким он стал.
  function openPaint(roomId) {
    const room = findRoom(project(), roomId);
    if (!room) return;
    const paintPart = (part, color) => {
      const before = project();
      let after;
      try {
        after = setRoomPaint(before, roomId, part, color);
      } catch (error) {
        fail(error);
        return;
      }
      if (after.changed) commit(after.project, strings.history.roomPaint);
    };
    const paintWalls = (color) => {
      const before = project();
      let after;
      try {
        after = setRoomWallsPaint(before, roomId, color);
      } catch (error) {
        fail(error);
        return;
      }
      if (after.changed) commit(after.project, strings.history.roomPaint);
    };
    const fields = {
      floor: colorPaintField({ label: strings.rooms.paintFloor, fallback: ROOMS_PAINT_FALLBACK.floor, onPick: (color) => paintPart("floor", color) }),
      ceiling: colorPaintField({
        label: strings.rooms.paintCeiling,
        fallback: ROOMS_PAINT_FALLBACK.ceiling,
        onPick: (color) => paintPart("ceiling", color),
      }),
      walls: colorPaintField({ label: strings.rooms.paintWalls, fallback: ROOMS_PAINT_FALLBACK.walls, onPick: paintWalls }),
    };
    const wallsNote = uiEl("p", { class: "rooms__paintNote" });
    const row = (label, field) =>
      uiEl("div", { class: "rooms__paintRow" }, [uiEl("span", { class: "rooms__paintLabel", text: label }), field.node]);
    let modal = null;
    let stop = null;
    const sync = () => {
      const fresh = findRoom(project(), roomId);
      if (!fresh) {
        if (modal) modal.close();
        if (stop) stop();
        return;
      }
      fields.floor.set(roomPaintOf(fresh, "floor"));
      fields.ceiling.set(roomPaintOf(fresh, "ceiling"));
      const walls = roomWallsPaint(project(), roomId);
      fields.walls.set(walls.color, { mixed: walls.mixed, disabled: walls.count === 0 });
      wallsNote.textContent = walls.count > 0 ? text("rooms.paintWallsCount", { count: walls.count }) : strings.rooms.paintWallsNone;
    };
    const finish = () => {
      if (stop) stop();
      stop = null;
    };
    modal = uiModal({
      title: text("rooms.paintTitle", { name: room.name }),
      body: [
        uiEl("div", { class: "rooms__paint" }, [
          row(strings.rooms.paintFloor, fields.floor),
          row(strings.rooms.paintCeiling, fields.ceiling),
          row(strings.rooms.paintWalls, fields.walls),
          wallsNote,
          uiEl("p", { class: "rooms__paintNote", text: strings.rooms.paintHint }),
        ]),
      ],
      actions: [
        uiButton(strings.rooms.paintDone, {
          class: "ui-btn ui-btn--accent",
          on: {
            click: () => {
              finish();
              modal.close();
            },
          },
        }),
      ],
      dismissable: true,
      onCancel: finish,
    });
    // Отмена и правка в другом окне меняют объект под открытым окном — оно
    // показывает то, что есть, а не то, что было при открытии.
    stop = subscribe((state, changed) => {
      if ("project" in changed) sync();
    });
    sync();
  }

  function recolor(roomId, color) {
    const current = findRoom(project(), roomId);
    // Поле цвета отдаёт значение в нижнем регистре, модель хранит в верхнем:
    // сравнение без учёта регистра бережёт историю от пустого шага.
    if (!current || String(current.color || "").toUpperCase() === String(color).toUpperCase()) return;
    try {
      commit(updateRoom(project(), roomId, { color }).project, strings.history.roomColor);
    } catch (error) {
      fail(error);
      render();
    }
  }

  async function remove(roomId) {
    const current = findRoom(project(), roomId);
    if (!current) return;
    const agreed = await uiConfirm({
      title: strings.rooms.removeTitle,
      message: text("rooms.removeMessage", { name: current.name, count: roomsUsage(project(), roomId) }),
      confirmLabel: strings.dialog.confirm,
    });
    if (!agreed) return;
    const fresh = project();
    if (!findRoom(fresh, roomId)) return;
    canvasCommit(fresh, deleteRoom(fresh, roomId).project, strings.history.removeRoom);
  }

  function roomEditor(state, row) {
    const action = roomsOutlineAction(row);
    const name = uiEl("input", { class: "ui-input", type: "text", value: row.room.name,
      attrs: { "aria-label": strings.workspace.roomName },
      on: { change: (event) => rename(row.room.id, event.target.value) } });
    return uiEl("div", { class: "workspace-room" }, [
      uiEl("label", { class: "workspace__field" }, [
        uiEl("span", { text: strings.workspace.roomName }), name,
      ]),
      uiEl("div", { class: "workspace-room__color" }, [
        roomColorField(state.project, row.room, (color) => recolor(row.room.id, color)),
        uiEl("span", { text: text("rooms.marks", { count: row.marks }) }),
      ]),
      uiEl("p", { class: "workspace__label", text: strings.workspace.roomActions }),
      uiEl("div", { class: "workspace-room__actions" }, [
        uiIconLabelButton("outline", action === "edit" ? strings.rooms.outlineEdit : strings.rooms.outlineDraw, {
          class: "ui-btn", on: { click: () => startOutline(row.room.id) },
        }),
        uiIconLabelButton("floorSlab", row.hasFloor ? strings.rooms.floorOn : strings.rooms.floorOff, {
          class: "ui-btn" + (row.hasFloor ? " is-on" : ""), title: strings.rooms.floorHint,
          attrs: { "aria-pressed": String(row.hasFloor) }, on: { click: () => toggleFloor(row.room.id) },
        }),
        uiIconLabelButton("ceilingSlab", row.hasCeiling ? strings.rooms.ceilingOn : strings.rooms.ceilingOff, {
          class: "ui-btn" + (row.hasCeiling ? " is-on" : ""), title: strings.rooms.ceilingHint,
          attrs: { "aria-pressed": String(row.hasCeiling) }, on: { click: () => toggleCeiling(row.room.id) },
        }),
        uiIconLabelButton("paint", strings.rooms.paint, { class: "ui-btn", title: strings.rooms.paintHint, on: { click: () => openPaint(row.room.id) } }),
        uiButton(strings.rooms.remove, { class: "ui-btn ui-btn--danger", on: { click: () => remove(row.room.id) } }),
      ]),
    ]);
  }

  function render() {
    const state = getState();
    // Помещения заводят и правят по своему умению (`editRooms`): на странице
    // просмотра их читают контуром на плане, а завести новое нечем. Заводят их
    // **только в «Чертеже»**: план и объём этот раздел не показывают, а поле
    // добавления там осталось бы без адреса.
    addRow.hidden = !appAllows("editRooms", state) || state.screen !== "drawing";
    if (!state.project) {
      // «Объект не открыт», а не «Объектов пока нет»: про базу колонка не
      // знает ничего, и пока список читается, объектов в ней может быть
      // сколько угодно (живой прогон таска 268).
      list.replaceChildren(uiEl("p", { class: "panel__empty", text: strings.projects.none }));
      setSectionBadge(SECTION_IDS.rooms, "");
      input.disabled = true;
      addButton.disabled = true;
      traceButton.disabled = true;
      return;
    }
    input.disabled = false;
    addButton.disabled = false;
    traceButton.disabled = false;
    // Чего не хватает чертежу — в подсказке кнопки, а не в её погашенном виде:
    // так ответ виден до нажатия, а не только после.
    const ready = state.schemeId ? roomTraceReady(state.project, state.schemeId) : null;
    traceButton.title = ready && !ready.ok
      ? canvasRoomTraceSaid(state.project, ready)
      : strings.rooms.addAndTraceHint;
    traceButton.classList.toggle("is-active", state.mode === CANVAS_MODE_ROOM_TRACE);
    const rows = roomsRows(state.project, state.schemeId);
    setSectionBadge(SECTION_IDS.rooms, rows.length || "");
    if (rows.length === 0) {
      list.replaceChildren(uiEl("p", { class: "panel__empty", text: strings.rooms.empty }));
      return;
    }
    const context = workspaceContext(state);
    const selectedRoom = context.kind === "room" ? context.roomId : null;
    const byRoom = new Map(rows.map((row) => [row.room.id, row]));
    const nextListKey = JSON.stringify([state.schemeId, rows.map((row) => [row.room.id, row.room.name, row.room.color, row.marks, row.outlineId])]);
    if (nextListKey !== listKey) {
      listKey = nextListKey;
      const rowNode = (row) => uiEl("div", {
        class: "rooms__row rooms__treeRow" + (selectedRoom === row.room.id ? " is-active" : ""),
      }, [
        uiEl("span", { class: "rooms__dot", attrs: { style: "background:" + row.room.color } }),
        uiButton(row.room.name, {
          class: "rooms__select", title: strings.workspace.selectedRoom + ": " + row.room.name,
          attrs: { "aria-pressed": selectedRoom === row.room.id ? "true" : "false" },
          on: {
            click: () => {
              const fresh = getState();
              if (!fresh.project) return;
              const selection = roomsSelection(fresh.project, fresh.schemeId, row.room.id);
              if (fresh.screen !== "drawing") setScreen(SCREEN_DEFAULT);
              setState(selection);
            },
            dblclick: (event) => {
              event.preventDefault();
              const fresh = getState();
              if (!fresh.project) return;
              const selection = roomsSelection(fresh.project, fresh.schemeId, row.room.id);
              if (fresh.screen !== "drawing") setScreen(SCREEN_DEFAULT);
              setState({ ...selection, mode: selection.selectedOutlineId ? "select" : "room", editPathId: selection.selectedOutlineId });
            },
          },
        }),
        uiEl("span", { class: "rooms__count", text: String(row.marks), title: text("rooms.marks", { count: row.marks }) }),
      ]);
      const groupNode = (title, groupRows) => uiEl("section", { class: "rooms__group" }, [
        uiEl("div", { class: "rooms__groupHead" }, [
          uiEl("span", { class: "rooms__groupTitle", text: title }),
          uiEl("span", { class: "rooms__groupCount", text: String(groupRows.length) }),
        ]),
        ...groupRows.map(rowNode),
      ]);
      const layout = roomsByFloor(state.project, state.schemeId);
      const groups = layout.groups
        .map((group) => ({
          title: roomsFloorLabel(group) || strings.rooms.noSchemeGroup,
          rows: group.rooms.map((room) => byRoom.get(room.id)).filter(Boolean),
        }))
        .filter((group) => group.rows.length > 0);
      if (layout.loose.length > 0) groups.push({
        title: strings.rooms.noSchemeGroup,
        rows: layout.loose.map((room) => byRoom.get(room.id)).filter(Boolean),
      });
      list.replaceChildren(...groups.map((group) => groupNode(group.title, group.rows)));
    }
    rows.forEach((row, index) => {
      const node = list.querySelectorAll(".rooms__row")[index];
      if (!node) return;
      node.classList.toggle("is-active", selectedRoom === row.room.id);
      node.querySelector(".rooms__select")?.setAttribute("aria-pressed", String(selectedRoom === row.room.id));
    });
    const chosen = rows.find((row) => row.room.id === selectedRoom);
    if (inspector) inspector.replaceChildren(...(chosen ? [roomEditor(state, chosen)] : []));

  }

  subscribe((state, changed) => {
    if (
      "project" in changed ||
      "schemeId" in changed ||
      "mode" in changed ||
      "activeRoomId" in changed ||
      "selectedOutlineId" in changed ||
      "selectedMarkIds" in changed ||
      "inspectorRoomId" in changed ||
      "screen" in changed ||
      "layout" in changed
    ) {
      render();
    }
  });
  render();
}

registerPanel(PANEL_IDS.rooms, mountRoomsPanel);
