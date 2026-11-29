import { LAYOUT_NARROW_WIDTH, PANEL_IDS, PANEL_SIDES, panelHidden, setPanelHidden, registerPanel } from "../app.js";
import { workspaceContext, workspaceToolDock, workspaceFocusTransition } from "../workspace.js";
import { markIsComment } from "../model.js";
import { strings } from "../strings.js";
import { uiIconButton } from "./ui.js";

// Карточка остаётся той же: на телефоне и в 3D она принадлежит полю,
// на настольной схеме — единой колонке свойств.
function mountWorkspace(host, api) {
  const app = document.getElementById("app");
  const card = document.getElementById(PANEL_IDS.canvasCard);
  const canvas = document.getElementById("canvas-area");
  const dock = document.getElementById("workspace-card");
  const empty = host.querySelector(".workspace__empty");
  const rooms = document.getElementById("workspace-room-properties");
  const marks = document.getElementById("workspace-mark-properties");
  const tools = document.getElementById("workspace-dock-tools");
  const common = document.getElementById("workspace-dock-common");
  const toolbar = document.getElementById("workspace-tool-dock");
  const nav = document.getElementById("workspace-nav");
  // Переносим сами узлы с обработчиками; на телефоне возвращаем точно на место.
  const moves = [
    ["panel-tools", tools, "scheme"], ["panel-draw-tools", tools, "drawing"],
    ["header-measure", common], ["header-links", common, null, nav],
    ["header-search", null, null, nav],
  ].map(([id, target, screen, mobileTarget]) => {
    const node = document.getElementById(id);
    if (!node || (!target && !mobileTarget)) return null;
    const anchor = document.createComment(id);
    node.before(anchor);
    return { node, anchor, target, screen, mobileTarget };
  }).filter(Boolean);
  let previousPanels = null;
  let previousLayout = api.getState().layout;
  const focus = uiIconButton("panels", {
    title: strings.workspace.focus,
    on: { click: () => {
      const next = workspaceFocusTransition(PANEL_SIDES.filter(panelHidden), previousPanels);
      previousPanels = next.previous;
      for (const side of PANEL_SIDES) setPanelHidden(side, next.hidden.includes(side));
      syncFocus();
    } },
  });
  document.getElementById("workspace-focus")?.append(focus);
  function syncFocus() {
    const state = api.getState();
    focus.hidden = state.layout !== "desktop" || state.screen === "scenarios";
    const active = PANEL_SIDES.every(panelHidden);
    focus.title = active ? strings.workspace.restorePanels : strings.workspace.focus;
    focus.setAttribute("aria-label", focus.title);
    focus.setAttribute("aria-pressed", String(active));
    focus.classList.toggle("is-on", active);
  }
  // Ручки колонок и асинхронное восстановление настроек тоже меняют кнопку.
  new MutationObserver(syncFocus).observe(app, { attributes: true, attributeFilter: ["class"] });
  if (toolbar) new ResizeObserver(() => {
    app.style.setProperty("--workspace-dock-inset", toolbar.hidden ? "12px" : `${toolbar.offsetHeight + 24}px`);
  }).observe(toolbar);
  const header = document.getElementById("app-header");
  if (header) new ResizeObserver(() => {
    app.style.setProperty("--workspace-header-inset", `${header.offsetHeight + 6}px`);
  }).observe(header);
  const simulation = document.getElementById("sim-bar");
  if (simulation) new ResizeObserver(() => {
    app.style.setProperty("--workspace-sim-inset", simulation.hidden ? "8px" : `${simulation.offsetHeight + 24}px`);
  }).observe(simulation);
  const render = () => {
    const state = api.getState();
    // «Полная версия» на телефоне открывает редактируемый план. Колонки
    // доступны ручками поверх поля, а прежняя раскладка — кнопкой возврата.
    if (previousLayout === "mobile" && state.layout === "desktop" && window.innerWidth <= LAYOUT_NARROW_WIDTH) {
      const hidden = PANEL_SIDES.filter(panelHidden);
      if (hidden.length !== PANEL_SIDES.length) {
        previousPanels = hidden;
        for (const side of PANEL_SIDES) setPanelHidden(side, true);
      }
    }
    previousLayout = state.layout;
    const onField = workspaceToolDock(state);
    app.classList.toggle("has-tool-dock", onField);
    if (toolbar) toolbar.hidden = !onField;
    const active = document.activeElement;
    const selection = active && typeof active.selectionStart === "number"
      ? [active.selectionStart, active.selectionEnd, active.selectionDirection] : null;
    let movedFocus = false;
    for (const move of moves) {
      const target = state.layout === "mobile" && move.mobileTarget ? move.mobileTarget
        : onField && (!move.screen || move.screen === state.screen) ? move.target : null;
      if (target && move.node.parentNode !== target) {
        movedFocus ||= move.node.contains(active);
        target.append(move.node);
      } else if (!target && move.node.parentNode !== move.anchor.parentNode) {
        movedFocus ||= move.node.contains(active);
        move.anchor.after(move.node);
      }
    }
    // append/after снимают DOM-фокус. Возвращаем его до отложенного focusout
    // поиска, иначе поворот телефона закрывал список и прерывал ввод.
    if (movedFocus && active.isConnected && active.getClientRects().length) {
      active.focus({ preventScroll: true });
      if (selection) active.setSelectionRange(...selection);
    }
    syncFocus();
    const context = workspaceContext(state);
    host.hidden = context.kind === "hidden";
    host.classList.toggle("is-empty", context.kind === "empty");
    empty.hidden = context.kind !== "empty";
    rooms.hidden = context.kind !== "room";
    marks.hidden = context.kind !== "mark";
    const selected = context.kind === "mark" ? state.project.marks.find((mark) => mark.id === context.ids[0]) : null;
    dock.hidden = context.kind === "empty" || context.kind === "room";
    dock.classList.toggle("is-details", Boolean(selected) && !markIsComment(selected) && !state.simRunning);
    dock.classList.toggle("is-live-details", Boolean(selected) && !markIsComment(selected) && state.simRunning);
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
