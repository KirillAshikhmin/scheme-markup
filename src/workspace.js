// Контекст панели — состояние сеанса. Он не записывается в объект или файл.
export function workspaceToolDock(state) {
  return state.layout === "desktop" && state.app !== "view" &&
    ["drawing", "scheme"].includes(state.screen) &&
    Boolean(state.project?.schemes.some((scheme) => scheme.id === state.schemeId));
}

// Передаём фактическую видимость: пользователь мог вернуть колонку ручкой.
export function workspaceFocusTransition(hidden, previous = null) {
  const current = ["left", "right"].filter((side) => hidden.includes(side));
  return current.length === 2
    ? { hidden: previous ? [...previous] : [], previous: null }
    : { hidden: ["left", "right"], previous: current };
}

export function workspaceContext(state) {
  const project = state.project;
  const onScheme = state.screen === "scheme";
  const onDrawing = state.screen === "drawing";
  if (!project || state.layout !== "desktop" || state.app === "view" || (!onScheme && !onDrawing)) {
    return { kind: "hidden" };
  }
  // Метки живут на плане: в «Чертеже» их список не показан, и выделение,
  // оставшееся с прошлого экрана, не должно открывать лист свойств метки.
  const selected = new Set(onScheme ? state.selectedMarkIds || [] : []);
  const ids = (project.marks || []).filter((mark) => mark.schemeId === state.schemeId && selected.has(mark.id)).map((mark) => mark.id);
  if (ids.length) return { kind: ids.length === 1 ? "mark" : "group", ids };
  const outline = (project.outlines || []).find((item) => item.id === state.selectedOutlineId && item.schemeId === state.schemeId);
  const roomId = outline ? outline.roomId : state.inspectorRoomId;
  if (roomId && project.rooms.some((room) => room.id === roomId)) return { kind: "room", roomId };
  return { kind: "empty" };
}

export function workspaceRoomSelection(state, patch) {
  if ("inspectorRoomId" in patch) return patch.inspectorRoomId;
  if (("schemeId" in patch && patch.schemeId !== state.schemeId) ||
      ("project" in patch && patch.project?.id !== state.project?.id)) return null;
  // canvasCommit повторяет выделение при любой правке. Такое сохранение
  // комнаты не должно закрывать её свойства; отдельный клик по полю — должен.
  if ("selectedMarkIds" in patch) {
    const before = state.selectedMarkIds || [];
    const after = patch.selectedMarkIds || [];
    if (!("project" in patch) || before.length !== after.length || before.some((id, index) => id !== after[index])) return null;
  }
  if ("selectedOutlineId" in patch && (!("project" in patch) || patch.selectedOutlineId !== state.selectedOutlineId)) return null;
  return state.inspectorRoomId || null;
}
