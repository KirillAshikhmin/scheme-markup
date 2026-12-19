import { LAYOUT_NARROW_WIDTH, PANEL_IDS, PANEL_SIDES, panelHidden, setPanelHidden, registerPanel } from "../app.js";
import { workspaceContext, workspaceToolDock, workspaceFocusTransition } from "../workspace.js";
import { markIsComment } from "../model.js";
import { strings } from "../strings.js";
import { uiEl, uiIconButton } from "./ui.js";

// Карточка остаётся той же: на телефоне и в 3D она принадлежит полю,
// на настольной схеме — единой колонке свойств.
function mountWorkspace(host, api) {
  const app = document.getElementById("app");
  const card = document.getElementById(PANEL_IDS.canvasCard);
  const canvas = document.getElementById("canvas-area");
  const dock = document.getElementById("workspace-card");
  const rightPanel = document.getElementById("panel-right");
  const empty = host.querySelector(".workspace__empty");
  const rooms = document.getElementById("workspace-room-properties");
  const marks = document.getElementById("workspace-mark-properties");
  const tools = document.getElementById("workspace-dock-tools");
  const toolbar = document.getElementById("workspace-tool-dock");
  const nav = document.getElementById("workspace-nav");
  // Окно свойств снизу по центру. Оно не модальное: под ним и вокруг него поле
  // живёт своей жизнью — список меток листается, план выбирается и правится.
  // Поэтому у окна нет затемнения, а `pointer-events` снят с оболочки и
  // возвращён самой коробке (стили — `marks.css`).
  const windowHost = document.getElementById(PANEL_IDS.markWindow);
  const windowBody = uiEl("div", { class: "mark-window__body" });
  // Крестик закрывает и метку, и помещение: свойства живут в одном листе.
  const closeInspector = () =>
    api.setState({ selectedMarkIds: [], inspectorRoomId: null, selectedOutlineId: null });
  const windowTitle = uiEl("h2", { class: "mark-window__title", text: strings.markCard.properties });
  // Голова метки (значок, код, номер, тип) переезжает сюда из полей: она и
  // есть заголовок окна, а не отдельная колонка в теле.
  const windowIdentity = uiEl("div", { class: "mark-window__identity", attrs: { id: "mark-window-identity" } });
  // «Сменить тип» — в шапке после имени метки (слова заказчика): из нижней
  // строки действий кнопка уходит, и «Порядок» сдвигается влево.
  const windowActions = uiEl("div", { class: "mark-window__actions" });
  const markActions = document.getElementById("workspace-mark-actions");
  const windowBox = uiEl("div", { class: "mark-window__box" }, [
    uiEl("div", { class: "mark-window__head" }, [
      windowIdentity,
      windowActions,
      windowTitle,
      uiIconButton("close", {
        class: "ui-btn mark-window__close",
        label: strings.markCard.closeProperties,
        on: { click: closeInspector },
      }),
    ]),
    windowBody,
  ]);
  if (windowHost) windowHost.append(windowBox);
  // Инспектор свойств — тот же узел, что и раньше, и стоит он в правой колонке
  // для помещения. У выделенной метки он переезжает в окно: правый столбец
  // остаётся списком, и быстрый перебор меток больше не дёргает прокрутку.
  const rightAnchor = rightPanel ? rightPanel.querySelector(".panel__section") : null;
  function placeInspector(inWindow) {
    if (!windowHost) return;
    if (inWindow) {
      if (host.parentNode !== windowBody) windowBody.append(host);
      if (markActions && markActions.parentNode !== windowActions) windowActions.append(markActions);
      windowHost.hidden = false;
      return;
    }
    windowHost.hidden = true;
    if (markActions && markActions.parentNode !== host) host.insertBefore(markActions, dock);
    if (rightPanel && host.parentNode !== rightPanel) rightPanel.insertBefore(host, rightAnchor);
  }
  // Переносим сами узлы с обработчиками; на телефоне возвращаем точно на место.
  const moves = [
    ["panel-tools", tools, "scheme"], ["panel-draw-tools", tools, "drawing"],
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
  const properties = document.getElementById("panel-right");
  const overlays = [
    document.getElementById(PANEL_IDS.canvasCard),
    document.getElementById("mark-window"),
  ].filter(Boolean);
  const syncPropertiesInset = () => {
    const compact = app.classList.contains("is-compact-workspace");
    const rightVisible = properties && compact && app.dataset.compactPane === "right" && !app.classList.contains("is-right-hidden") && !properties.hidden;
    let rise = rightVisible && canvas ? Math.max(0, canvas.getBoundingClientRect().bottom - properties.getBoundingClientRect().top) : 0;
    for (const overlay of overlays) {
      if ((overlay === card ? overlay.parentNode === canvas : canvas?.contains(overlay)) && !overlay.hidden && overlay.getClientRects().length && canvas) {
        rise = Math.max(rise, canvas.getBoundingClientRect().bottom - overlay.getBoundingClientRect().top);
      }
    }
    app.style.setProperty("--workspace-properties-rise", `${rise}px`);
  };
  const syncDockInset = () => {
    if (!toolbar) return;
    app.style.setProperty("--workspace-dock-inset", toolbar.hidden ? "12px" : `${toolbar.offsetHeight + 24}px`);
    syncPropertiesInset();
  };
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
    focus.hidden = false;
    focus.disabled = state.layout !== "desktop" || state.screen === "scenarios" || !state.project;
    const active = PANEL_SIDES.every(panelHidden);
    focus.title = active ? strings.workspace.restorePanels : strings.workspace.focus;
    focus.setAttribute("aria-label", focus.title);
    focus.setAttribute("aria-pressed", String(active));
    focus.classList.toggle("is-on", active);
  }
  // Ручки колонок и асинхронное восстановление настроек тоже меняют кнопку.
  new MutationObserver(syncFocus).observe(app, { attributes: true, attributeFilter: ["class"] });
  // Изменение высоты свойств (включая раскрытие секций) поднимает док
  // только в компактной раскладке; inset журнала и развёртки не меняется.
  if (properties && typeof ResizeObserver === "function") new ResizeObserver(syncPropertiesInset).observe(properties);
  if (typeof ResizeObserver === "function") for (const overlay of overlays) new ResizeObserver(syncPropertiesInset).observe(overlay);
  for (const overlay of [properties, ...overlays].filter(Boolean)) {
    new MutationObserver(syncPropertiesInset).observe(overlay, { attributes: true, attributeFilter: ["hidden", "class", "style"] });
  }
  new MutationObserver(syncPropertiesInset).observe(app, { attributes: true, attributeFilter: ["class", "data-compact-pane"] });
  if (toolbar && typeof ResizeObserver === "function") {
    new ResizeObserver(syncDockInset).observe(toolbar);
    // hidden не меняет размеры элемента: следим и за атрибутом, чтобы отступ
    // обновлялся сразу при показе/скрытии панели.
    new MutationObserver(syncDockInset).observe(toolbar, { attributes: true, attributeFilter: ["hidden"] });
    syncDockInset();
  }
  const header = document.getElementById("app-header");
  if (header) new ResizeObserver(() => {
    app.style.setProperty("--workspace-header-inset", `${header.offsetHeight + 6}px`);
  }).observe(header);
  const simulation = document.getElementById("workspace-status");
  if (simulation) new ResizeObserver(() => {
    app.style.setProperty("--workspace-status-height", `${simulation.offsetHeight}px`);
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
    // Свойства — и метки, и помещения — в нижнем листе. Правая колонка теперь
    // только список: пустая плашка «Свойства — выберите метку» больше не
    // занимает место над ним.
    const inWindow = context.kind === "mark" || context.kind === "room" || context.kind === "group";
    placeInspector(inWindow);
    host.hidden = !inWindow;
    host.classList.toggle("is-empty", context.kind === "empty");
    empty.hidden = context.kind !== "empty";
    rooms.hidden = context.kind !== "room";
    marks.hidden = context.kind !== "mark";
    windowTitle.textContent =
      context.kind === "room"
        ? strings.workspace.propertiesRoom
        : context.kind === "group"
          ? api.text("selection.count", { count: context.ids.length })
          : strings.markCard.properties;
    windowTitle.hidden = context.kind === "mark" || context.kind === "group";
    windowIdentity.hidden = context.kind !== "mark";
    if (context.kind !== "mark") windowIdentity.replaceChildren();
    const selected = context.kind === "mark" ? state.project.marks.find((mark) => mark.id === context.ids[0]) : null;
    dock.hidden = context.kind === "empty" || context.kind === "room";
    dock.classList.toggle("is-details", Boolean(selected) && !markIsComment(selected) && !state.simRunning);
    dock.classList.toggle("is-live-details", Boolean(selected) && !markIsComment(selected) && state.simRunning);
    if (card) {
      // Одиночная метка — карточка внутри окна свойств (инспектор переехал
      // туда целиком); выборка из нескольких — прямо на поле, потому что
      // правый столбец теперь список и свойств не держит.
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
