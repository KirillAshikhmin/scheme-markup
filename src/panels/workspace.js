import { PANEL_IDS, registerPanel } from "../app.js";
import { workspaceContext } from "../workspace.js";
import { markIsComment } from "../model.js";

// Карточка остаётся той же: на телефоне и в 3D она принадлежит полю,
// на настольной схеме — единой колонке свойств.
function mountWorkspace(host, api) {
  const card = document.getElementById(PANEL_IDS.canvasCard);
  const canvas = document.getElementById("canvas-area");
  const dock = document.getElementById("workspace-card");
  const empty = host.querySelector(".workspace__empty");
  const rooms = document.getElementById("workspace-room-properties");
  const marks = document.getElementById("workspace-mark-properties");
  const render = () => {
    const state = api.getState();
    const context = workspaceContext(state);
    host.hidden = context.kind === "hidden";
    empty.hidden = context.kind !== "empty";
    rooms.hidden = context.kind !== "room";
    marks.hidden = context.kind !== "mark";
    const selected = context.kind === "mark" ? state.project.marks.find((mark) => mark.id === context.ids[0]) : null;
    dock.hidden = context.kind === "empty" || context.kind === "room";
    dock.classList.toggle("is-details", Boolean(selected) && !markIsComment(selected) && !state.simRunning);
    if (card) {
      const parent = context.kind === "hidden" ? canvas : dock;
      if (parent && card.parentNode !== parent) parent.append(card);
    }
  };
  api.subscribe((state, changed) => {
    if (["project", "schemeId", "screen", "layout", "selectedMarkIds", "selectedOutlineId", "inspectorRoomId", "simRunning"].some((key) => key in changed)) render();
  });
  render();
}

registerPanel(PANEL_IDS.workspace, mountWorkspace);
