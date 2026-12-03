import { buildRoutingInput, planRouting } from "../routing/planner.js";
import { routingCableContacts, routingConnectionsButton, routingConnectionsPicker, routingBusDialog, routingBusCableDialog } from "./routingConnections.js";
import { PANEL_IDS, registerPanel, appAllows, panelHidden, setPanelHidden, setScreen } from "../app.js";
import { createRoutingLine, applyRoutingPatch, applyRoutingProposal, routingInputStamp, findScheme, schemesInOrder, labelOf, markPlace, planFractionToMm, drawingBoundsMm, schemeAnchorOriginMm, setSchemeAnchor, setSchemeWallHeight, schemeAnchorOf, wallHeightOf, nextIds, wallCornerTargets } from "../model.js";
import { ROUTING_SYSTEMS } from "../routing/model.js";
import { routingEditPatch, routingAffectedCables } from "../routing/editing.js";
import { routingPlanItems, drawRoutingPlan, hitRoutingPlan } from "../routing/render.js";
import { routingEndpointFromMark, routingFloorStamp, routingPassageStamp, buildRoutingGeometry } from "../routing/geometry.js";
import { validateRouting } from "../routing/checks.js";
import { buildRoutingView } from "../routing/presentation.js";
import { canvasCommit } from "../canvas.js";
import { drawDrawing, drawingUnitBridge, drawFont, draftSnap } from "../render.js";
import { createPlanNav } from "../planNav.js";
import { getImage } from "../store.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiIconButton, uiField, uiTypingTarget, uiFieldTarget } from "./ui.js";

function routingSelectControl(options, value, change) {
  const select = uiEl("select", { class: "ui-select", on: change ? { change } : {} });
  for (const [id, label] of options) select.append(uiEl("option", { value: id, text: label }));
  select.value = value;
  return select;
}

function mountRouting(host, api) {
  const { getState, setState, subscribe } = api;
  const words = strings.routing;
  const left = uiEl("aside", { class: "routing-pane routing-lines" });
  const middle = uiEl("div", { class: "routing-plan" });
  const right = uiEl("aside", { class: "routing-pane routing-properties" });
  const root = uiEl("div", { class: "routing-workspace" }, [left, middle, right]);
  const canvas = uiEl("canvas", { class: "routing-canvas", attrs: { tabindex: "0", "aria-label": words.title } });
  const note = uiEl("p", { class: "routing-plan-note", text: words.draft });
  const dock = uiEl("div", { class: "routing-dock" });
  middle.append(canvas, note, dock);
  host.append(root);
  let view = { zoom: .1, offsetX: 40, offsetY: 40 };
  let viewKey = "";
  let form = null;
  let pickEndpoint = null;
  let data = null;
  let image = null;
  let imageKey = null;
  let query = "";
  let system = "";
  let status = "";
  let editSelection = null;
  let gesture = null;
  let planItems = null;
  let panHeld = false;
  let pointPicker = null;
  let notice = "";
  let planJob = null;
  let proposed = null;
  let automaticProject = null;
  const fingers = new Map();
  const views = new Map();
  const nav = createPlanNav({ getView: () => view, setView: next => { view = next; views.set(viewKey, view); paint(); }, clampZoom: zoom => Math.max(.002, Math.min(5, zoom)), box: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }) });
  const pointOf = event => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  const filtered = (source = data) => (source?.cables || []).filter(cable => (!system || source.lines.some(line => line.system === system && cable.roles.some(role => role.lineId === line.id))) && (!status || cable.status === status) && [cable.label, cable.fromLabel, cable.toLabel].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase()));

  function stopPlanning() {
    if (planJob) planJob.controller.abort();
    planJob = null;
    proposed = null;
    paint();
  }

  function showPlanner(ids = null, automatic = false) {
    const initial = getState();
    if (!appAllows("editRouting", initial)) return;
    stopPlanning(); cancelForm(false); revealProperties();
    form = uiEl("form", { class: "routing-form", attrs: { "data-routing-planner": "" } });
    const editor = form;
    const chosen = new Set(ids || (initial.routingSelection?.id ? [initial.routingSelection.id] : filtered().map(c => c.id)));
    const choices = new Map();
    const source = data.cables.filter(c => chosen.has(c.id) || filtered().some(item => item.id === c.id));
    const controls = uiEl("div");
    const selectedLines = data.lines.filter(l => data.cables.some(c => chosen.has(c.id) && c.roles.some(r => r.lineId === l.id)));
    const profile = routingSelectControl(Object.entries(words.plannerProfiles), selectedLines.length && selectedLines.every(l => l.settings.mount) ? "existing" : "floor");
    profile.name = "plannerProfile";
    const connections = routingSelectControl(Object.entries(words.plannerConnectionModes), selectedLines.some(l => l.system === "modbusRtu" && !l.settings.modbus?.segments?.length || l.topology === "chain") ? "auto" : "keep");
    connections.name = "plannerConnections";
    const offset = numberInput(0, "plannerOffset"); offset.min = "0";
    const resultBox = uiEl("div", { attrs: { "data-routing-proposal": "" } });
    const progress = uiEl("p", { attrs: { role: "status", "aria-live": "polite", "data-routing-progress": "" } });
    const error = errorNode();
    const build = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.plannerBuild });
    const stop = uiButton(words.plannerStop, { attrs: { "data-routing-stop": "" }, on: { click: () => { stopPlanning(); build.disabled = false; progress.textContent = words.plannerCancelled; resultBox.replaceChildren(); } } });
    const invalidate = () => { stopPlanning(); resultBox.replaceChildren(); progress.textContent = ""; build.disabled = false; };
    for (const cable of source) {
      const check = uiEl("input", { type: "checkbox", attrs: { "data-routing-plan-cable": cable.id } }); check.checked = chosen.has(cable.id);
      check.addEventListener("change", invalidate); choices.set(cable.id, check);
      controls.append(uiField(cable.label, check));
    }
    const offsetField = uiField(words.offset, offset);
    const updateProfile = () => { offsetField.hidden = profile.value === "existing"; offset.required = profile.value !== "existing"; invalidate(); };
    connections.addEventListener("change", invalidate); profile.addEventListener("change", updateProfile); offset.addEventListener("input", invalidate); updateProfile();
    editor.append(uiEl("h3", { text: words.plannerTitle }), uiEl("p", { text: words.plannerHint }), uiEl("h4", { text: words.plannerChoose }),
      uiButton(words.plannerAll, { on: { click: () => { choices.forEach(c => { c.checked = true; }); invalidate(); } } }),
      uiButton(words.plannerNone, { on: { click: () => { choices.forEach(c => { c.checked = false; }); invalidate(); } } }), controls,
      uiField(words.plannerProfile, profile), offsetField, uiField(words.plannerConnections, connections), uiEl("p", { text: words.plannerConnectionsFixed }), build, stop, progress, error, resultBox,
      uiButton(words.cancel, { on: { click: () => { stopPlanning(); cancelForm(); } } }));
    editor.addEventListener("submit", async event => {
      event.preventDefault();
      if (!appAllows("editRouting", getState()) || !offset.reportValidity()) return;
      stopPlanning(); error.textContent = ""; resultBox.replaceChildren();
      const before = getState().project;
      const cableIds = [...choices].filter(([, c]) => c.checked).map(([id]) => id);
      const mount = profile.value === "existing" ? null : { zRef: profile.value === "ceiling" ? "ceiling" : "floor", offsetMm: numberValue(offset), ...(profile.value === "wall" ? { surface: "wall" } : {}) };
      const { input } = buildRoutingInput(before, { cableIds, connections: connections.value, ...(mount ? { mount } : {}) });
      const job = { controller: new AbortController(), project: before }; planJob = job; build.disabled = true;
      progress.textContent = text("routing.plannerProgress", { done: 0, total: cableIds.length });
      try {
        const proposal = await planRouting(input, { signal: job.controller.signal, onProgress: value => {
          if (planJob !== job) return;
          if (getState().project !== before || !appAllows("editRouting", getState())) { job.controller.abort(); return; }
          progress.textContent = text("routing.plannerProgress", { done: value.completed, total: value.total });
        } });
        if (planJob !== job || form !== editor) return;
        build.disabled = false;
        if (getState().project !== before) { error.textContent = words.problems.stale; return; }
        if (proposal.status === "cancelled") { progress.textContent = words.plannerCancelled; return; }
        for (const issue of proposal.diagnostics) resultBox.append(uiButton(issueText(issue), { class: "ui-btn routing-error", on: { click: () => focusIssue(issue) } }));
        for (const pair of proposal.unrouted) resultBox.append(uiEl("p", { class: "routing-error", text: text("routing.plannerUnrouted", { label: before.routingCables.find(c => c.id === pair.cableId)?.label || pair.cableId }) }));
        if (proposal.status !== "ready") { progress.textContent = words.problems.plannerBlocked; return; }
        proposed = proposal; paint(); progress.textContent = words.plannerPreview;
        const millimetres = value => Number.isFinite(value) ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(value / 1000) : words.unknown;
        for (const route of proposal.preview.routes) {
          const cable = data.cables.find(c => c.id === route.cableId);
          resultBox.append(uiEl("p", { text: text("routing.plannerRoute", { label: cable?.label || route.cableId, before: millimetres(cable?.path.lengthMm), after: millimetres(route.lengthMm) }) }),
            uiEl("p", { text: text("routing.plannerCost", { length: millimetres(route.cost[0]), passages: route.cost[1], bends: route.cost[2] }) }));
        }
        if (proposal.preview.connections.length) resultBox.append(uiEl("h4", { text: words.plannerConnectionChanges }));
        const endLabel = end => { const node = before.routingNodes.find(n => n.id === end.nodeId); return (node?.label || words.node) + " / " + (node?.ports?.find(p => p.id === end.portId)?.label || words.unknown); };
        for (const change of proposal.preview.connections) resultBox.append(uiEl("p", { attrs: { "data-routing-connection-change": change.cableId }, text: text("routing.plannerConnectionChange", { label: before.routingCables.find(c => c.id === change.cableId)?.label || change.cableId, before: endLabel(change.before.from) + " / " + endLabel(change.before.to), after: endLabel(change.after.from) + " / " + endLabel(change.after.to) }) }));
        const confirmations = [];
        if (proposal.requiredConfirmations.length) resultBox.append(uiEl("h4", { text: words.plannerConfirmations }), uiEl("p", { text: words.passageNote }));
        for (const [index, required] of proposal.requiredConfirmations.entries()) {
          const box = uiEl("fieldset");
          const width = numberInput(required.geometry.widthMm, "passageWidth" + index), height = numberInput(required.geometry.heightMm, "passageHeight" + index);
          width.min = ".001"; height.min = ".001";
          const check = uiEl("input", { type: "checkbox", attrs: { required: "", "data-routing-confirm-passage": required.constraintId } });
          const g = required.geometry;
          box.append(uiEl("legend", { text: text("routing.plannerHole", { number: index + 1 }) }), uiEl("p", { text: text("routing.plannerPassageAt", { x1: Math.round(g.entry.xMm), y1: Math.round(g.entry.yMm), x2: Math.round(g.exit.xMm), y2: Math.round(g.exit.yMm) }) }), uiField(words.passageWidth, width), uiField(words.passageHeight, height), uiField(words.confirmPassage, check));
          resultBox.append(box); confirmations.push({ required, width, height, check });
        }
        const accept = uiButton(words.plannerApply, { class: "ui-btn ui-btn--primary", attrs: { "data-routing-accept": "" }, on: { click: () => {
          const state = getState();
          if (!appAllows("editRouting", state)) { error.textContent = words.readonly; return; }
          if (!editor.reportValidity()) return;
          accept.disabled = true;
          const result = applyRoutingProposal(state.project, { ...proposal, confirmations: confirmations.map(c => ({ constraintId: c.required.constraintId, confirmed: c.check.checked, widthMm: numberValue(c.width), heightMm: numberValue(c.height) })) });
          if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); accept.disabled = false; return; }
          stopPlanning(); form = null; editSelection = null;
          if (result.changed) canvasCommit(state.project, result.project, words.plannerApplied); else showProperties();
        } } });
        resultBox.append(uiEl("p", { text: words.plannerGeometryOnly }), accept);
      } catch (failure) { if (planJob === job) { error.textContent = failure.message; build.disabled = false; } }
    });
    right.replaceChildren(editor);
    if (automatic) editor.requestSubmit();
  }

  function fit() {
    const state = getState();
    if (!state.project || !state.schemeId) return;
    const bounds = drawingBoundsMm(state.project, state.schemeId) || {};
    const points = (data?.nodes || []).filter(node => node.schemeId === state.schemeId).map(node => ({ x: node.position.xMm, y: node.position.yMm }));
    points.push({ x: bounds.minX || 0, y: bounds.minY || 0 }, { x: bounds.maxX || 6000, y: bounds.maxY || 5000 });
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const width = Math.max(1000, Math.max(...xs) - minX);
    const height = Math.max(1000, Math.max(...ys) - minY);
    const zoom = Math.min((canvas.clientWidth - 90) / width, (canvas.clientHeight - 100) / height);
    view = { zoom: Math.max(.002, zoom), offsetX: 45 - minX * zoom, offsetY: 45 - minY * zoom };
    views.set(viewKey, view);
    paint();
  }

  function paint() {
    const state = getState();
    if (state.screen !== "routing" || !state.project || !state.schemeId || !data?.geometry) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, width, height);
    const bridge = drawingUnitBridge(view);
    const scheme = findScheme(state.project, state.schemeId);
    if (image && scheme) {
      const corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }].map(point => planFractionToMm(state.project, state.schemeId, point));
      if (corners.every(Boolean)) {
        const [a, b, c] = corners.map(point => bridge.toScreen(point));
        ctx.save();
        ctx.transform((b.x - a.x) / image.width, (b.y - a.y) / image.width, (c.x - a.x) / image.height, (c.y - a.y) / image.height, a.x, a.y);
        ctx.globalAlpha = .6;
        ctx.drawImage(image, 0, 0);
        ctx.restore();
      }
    }
    drawDrawing(ctx, { project: state.project, schemeId: state.schemeId, bridge, letters: false });
    ctx.font = drawFont(12);
    for (const mark of state.project.marks || []) {
      if (mark.schemeId !== state.schemeId) continue;
      const place = markPlace(state.project, mark);
      const mm = place.atMm;
      if (!mm) continue;
      const point = bridge.toScreen(mm);
      ctx.fillStyle = "#64748b";
      ctx.beginPath(); ctx.arc(point.x, point.y, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(labelOf(state.project, mark.id), point.x + 6, point.y - 6);
    }
    const shown = gesture?.previewData || data;
    planItems = routingPlanItems(shown.geometry, filtered(shown), state.schemeId, state.routingSelection?.id);
    drawRoutingPlan(ctx, planItems, view, { editSelection, editing: appAllows("editRouting", state) && !proposed });
    if (proposed) {
      const origin = schemeAnchorOriginMm(state.project, state.schemeId);
      ctx.save(); ctx.strokeStyle = "#0e7490"; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
      for (const route of proposed.preview.routes) for (const span of route.spans || []) {
        if (![span.schemeId, span.toSchemeId].includes(state.schemeId)) continue;
        ctx.beginPath(); span.points.forEach((p, i) => { const x = view.offsetX + (p.x - origin.x) * view.zoom, y = view.offsetY + (p.y - origin.y) * view.zoom; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const passage of proposed.requiredConfirmations) if (passage.schemeId === state.schemeId) {
        const at = passage.geometry.entry; ctx.beginPath(); ctx.arc(view.offsetX + at.xMm * view.zoom, view.offsetY + at.yMm * view.zoom, 10, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function showProperties() {
    if (form) return;
    right.replaceChildren();
    const cable = data?.selected;
    if (!cable) { right.append(uiEl("p", { text: words.select })); return; }
    right.append(uiEl("h3", { text: cable.label }), uiEl("p", { text: (cable.fromLabel || words.missing) + " → " + (cable.toLabel || words.missing) }), uiEl("p", { text: cable.path.lengthMm === null ? words.missing : text("routing.length", { value: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(cable.path.lengthMm / 1000) }) }), uiEl("p", { text: words[cable.status] }));
    const contacts = routingCableContacts(api, cable);
    if (contacts) right.append(contacts);
    const bus = data.lines.find(line => ["dali", "modbusRtu"].includes(line.system) && cable.roles.some(role => role.lineId === line.id));
    if (bus) right.append(
      uiButton(text("routingBus.title", { system: words.systems[bus.system] }), { attrs: { "data-routing-bus": bus.id }, on: { click: () => routingBusDialog(api, bus.id) } }),
      uiButton(strings.routingBus.cable, { attrs: { "data-routing-bus-cable": cable.id }, on: { click: () => routingBusCableDialog(api, cable.id, bus) } }),
    );
    for (const markId of new Set([cable.fromMarkId, cable.toMarkId].filter(Boolean))) {
      const button = routingConnectionsButton(getState(), api, markId, { showCable: showConnectionCable });
      if (button) {
        button.textContent += " · " + labelOf(getState().project, markId);
        right.append(button);
      }
    }
    for (const issue of cable.path.problems) right.append(uiEl("p", { class: "routing-error", text: text(issue.messageKey, issue.args) }));
    if (appAllows("editRouting", getState())) {
      right.append(uiButton(words.plannerBuild, { attrs: { "data-routing-plan-selected": "" }, on: { click: () => showPlanner([cable.id]) } }));
      showRouteEditor(cable);
      right.append(uiButton(words.delete, { class: "ui-btn ui-btn--danger", on: { click: () => {
        const state = getState();
        const result = applyRoutingPatch(state.project, { remove: { routingCables: [cable.id] } });
        if (result.changed) canvasCommit(state.project, result.project, words.delete, { patch: { routingSelection: null } });
      } } }));
    }
  }

  function showConnectionCable(row) {
    const cable = data.cables.find(item => item.id === row.cableId);
    if (!cable) return;
    revealProperties();
    setState({ routingSelection: { kind: "cable", id: cable.id }, ...(row.node?.schemeId ? { schemeId: row.node.schemeId } : {}) });
  }

  function showList() {
    const state = getState();
    left.replaceChildren(uiEl("h2", { text: words.title }));
    const schemes = routingSelectControl(schemesInOrder(state.project).map(scheme => [scheme.id, scheme.name]), state.schemeId, event => setState({ schemeId: event.target.value }));
    const search = uiEl("input", { class: "ui-input", value: query, placeholder: words.search, attrs: { "aria-label": words.search }, on: { input: event => { query = event.target.value; showRows(); paint(); } } });
    const systems = routingSelectControl([["", words.all], ...ROUTING_SYSTEMS.map(key => [key, words.systems[key]])], system, event => { system = event.target.value; showRows(); paint(); });
    const statuses = routingSelectControl([["", words.allStatuses], ["connected", words.connected], ["reserve", words.reserve]], status, event => { status = event.target.value; showRows(); paint(); });
    if (appAllows("editRouting", state) || state.project.routingNodes?.length) left.append(uiButton(strings.routingConnections.title, { on: { click: () => routingConnectionsPicker(api, showConnectionCable) } }));
    left.append(uiField(words.floor, schemes), search, systems, statuses);
    const rows = uiEl("div", { class: "routing-rows" });
    left.append(rows);
    function showRows() {
      rows.replaceChildren();
      if (data.empty) rows.append(uiEl("p", { text: words.empty }));
      for (const cable of filtered()) rows.append(uiButton(cable.label + " · " + words[cable.status], { class: "ui-btn routing-cable" + (cable.selected ? " is-on" : ""), attrs: { "data-routing-cable": cable.id, "aria-pressed": String(cable.selected) }, on: { click: () => setState({ routingSelection: { kind: "cable", id: cable.id }, ...(cable.schemeId && cable.schemeId !== "0" ? { schemeId: cable.schemeId } : {}) }) } }));
    }
    showRows();
    showEnvironment(left);
  }

  const numberValue = input => input.value.trim() === "" ? null : Number(input.value);
  const numberInput = (value, name, required = true) => uiEl("input", { class: "ui-input", type: "number", value: value ?? "", attrs: { name, step: "any", ...(required ? { required: "" } : {}) } });
  const errorNode = () => uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
  const submitButton = () => uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.apply });
  const issueText = issue => (issue.messageKey.startsWith("routingBus.") ? strings.routingBus.severity[issue.severity] + " · " : "") + text(issue.messageKey, issue.args) + (issue.evidence?.distanceMm != null ? " " + text("routing.distanceConflict", { value: Math.round(issue.evidence.distanceMm), limit: issue.evidence.limitMm }) : "");
  const detailBox = (label, open = false) => uiEl("details", { attrs: open ? { open: "" } : {} }, [uiEl("summary", { text: label })]);

  function revealProperties() {
    root.classList.remove("is-plan-only");
    if (getState().layout === "desktop") { setPanelHidden("left", false); setPanelHidden("right", false); }
  }

  function commitPatch(patch, label, error, selection = null) {
    const state = getState();
    if (!appAllows("editRouting", state)) { if (error) error.textContent = words.readonly; return false; }
    const result = applyRoutingPatch(state.project, patch);
    if (result.problems.length) { if (error) error.textContent = result.problems.map(issueText).join(" "); return false; }
    if (!result.changed) return true;
    editSelection = selection || editSelection;
    form = null; pointPicker = null; pickEndpoint = null;
    canvasCommit(state.project, result.project, label);
    return true;
  }

  function applyEdit(command, error) {
    const state = getState();
    if (!appAllows("editRouting", state)) { if (error) error.textContent = words.readonly; return false; }
    const result = routingEditPatch(state.project, command);
    if (!result.patch) { if (error) error.textContent = result.problems.map(issueText).join(" "); return false; }
    return commitPatch(result.patch, words.moved, error, result.selection);
  }

  function heightFields(target, initial, title, command) {
    const box = detailBox(title);
    const editor = uiEl("form", { class: "routing-form" });
    const ref = routingSelectControl(Object.entries(words.zRefs), initial?.zRef || "floor");
    const offset = numberInput(initial?.offsetMm, "offsetMm");
    const limitOffset = () => { if (ref.value === "absolute") offset.removeAttribute("min"); else offset.min = "0"; }; limitOffset(); ref.addEventListener("change", limitOffset);
    const error = errorNode();
    editor.append(uiField(words.zRef, ref), uiField(words.offset, offset));
    if (command.lineId) editor.append(uiEl("p", { text: words.groupHeightHint }));
    editor.append(error, submitButton());
    editor.addEventListener("submit", event => {
      event.preventDefault();
      if (editor.reportValidity() && !applyEdit({ kind: "height", ...command, zRef: ref.value, offsetMm: numberValue(offset) }, error)) offset.focus();
    });
    box.append(editor); target.append(box);
  }

  function showRouteEditor(cable) {
    const project = getState().project;
    const ownedSegments = new Set(cable.walk.map(step => step.segmentId));
    const ownedNodes = new Set(project.routingSegments.filter(s => ownedSegments.has(s.id)).flatMap(s => [s.fromNodeId, s.toNodeId]));
    if (editSelection && !(editSelection.kind === "node" ? ownedNodes : ownedSegments).has(editSelection.id)) editSelection = null;
    const segment = editSelection?.kind === "segment" ? project.routingSegments?.find(s => s.id === editSelection.id) : null;
    const node = editSelection?.kind === "node" ? project.routingNodes?.find(n => n.id === editSelection.id) : null;
    const segments = project.routingSegments.filter(s => cable.walk.some(step => step.segmentId === s.id));
    const affected = routingAffectedCables(project, node ? { nodeIds: [node.id] } : { segmentIds: segment ? [segment.id] : segments.map(s => s.id) });
    right.append(uiEl("p", { text: text("routing.affected", { labels: project.routingCables.filter(c => affected.includes(c.id)).map(c => c.label).join(", ") }), attrs: { "data-routing-affected": "" } }));
    const error = errorNode();
    if (affected.length > 1) right.append(uiButton(words.detach, { attrs: { "data-routing-detach": "" }, on: { click: () => applyEdit({ kind: "detach", cableId: cable.id }, error) } }));
    const line = project.routingLines?.find(line => line.id === cable.roles[0]?.lineId);
    if (line) heightFields(right, line.settings.mount, words.groupHeight, { lineId: line.id });
    const choose = routingSelectControl([["", words.noSelection], ...segments.map((s, i) => [s.id, words.segment + " " + (i + 1)])], segment?.id || "", event => { editSelection = event.target.value ? { kind: "segment", id: event.target.value } : null; showProperties(); paint(); });
    right.append(uiField(words.segment, choose));
    if (node?.position) {
      const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-node": node.id } });
      const x = numberInput(node.position.xMm, "xMm"); const y = numberInput(node.position.yMm, "yMm");
      const height = numberInput(node.position.offsetMm, "offsetMm");
      const ref = routingSelectControl(Object.entries(words.zRefs), node.position.zRef);
      const limitHeight = () => { if (ref.value === "absolute") height.removeAttribute("min"); else height.min = "0"; }; limitHeight(); ref.addEventListener("change", limitHeight);
      const scheme = routingSelectControl(schemesInOrder(project).map(s => [s.id, s.name]), node.schemeId);
      editor.append(uiEl("h3", { text: node.label || words.node }), uiField(words.floor, scheme), uiField(words.x, x), uiField(words.y, y), uiField(words.zRef, ref), uiField(words.offset, height), error, submitButton());
      editor.addEventListener("submit", event => { event.preventDefault(); if (editor.reportValidity()) applyEdit({ kind: "movePoint", nodeId: node.id, schemeId: scheme.value, xMm: numberValue(x), yMm: numberValue(y), zRef: ref.value, offsetMm: numberValue(height) }, error); });
      editor.append(uiButton(words.pick, { on: { click: () => { pointPicker = p => { x.value = p.x; y.value = p.y; pointPicker = null; height.focus(); }; note.textContent = words.picking; canvas.focus(); } } }));
      if (node.kind === "waypoint") editor.append(uiButton(words.removeBend, { attrs: { "data-routing-remove-bend": "" }, on: { click: () => applyEdit({ kind: "removeBend", nodeId: node.id }, error) } }));
      right.append(editor);
    } else if (segment) {
      const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-segment": segment.id } });
      const dx = numberInput(0, "dxMm"); const dy = numberInput(0, "dyMm");
      editor.append(uiField(words.deltaX, dx), uiField(words.deltaY, dy), error, submitButton());
      editor.addEventListener("submit", event => { event.preventDefault(); if (editor.reportValidity()) applyEdit({ kind: "moveSegment", segmentId: segment.id, dxMm: numberValue(dx), dyMm: numberValue(dy) }, error); });
      editor.append(uiButton(segment.locked ? words.unlock : words.lock, { attrs: { "data-routing-lock": "" }, on: { click: () => applyEdit({ kind: "lock", segmentIds: [segment.id], locked: !segment.locked }, error) } }));
      const from = project.routingNodes.find(n => n.id === segment.fromNodeId); const to = project.routingNodes.find(n => n.id === segment.toNodeId);
      if (from?.position && to?.position) editor.append(uiButton(words.insertBend, { attrs: { "data-routing-insert": "" }, on: { click: () => applyEdit({ kind: "insertBend", segmentId: segment.id, schemeId: getState().schemeId, position: midpointPosition(project, segment) }, error) } }));
      heightFields(right, from?.position, words.nodeHeight, { segmentIds: [segment.id] });
      const passages = (project.routingConstraints || []).filter(c => c.kind === "passage");
      const passage = routingSelectControl([["", words.noPassage], ...passages.map((c, i) => [c.id, (c.label || words.constraintKinds.passage + " " + (i + 1)) + " · " + (c.confirmation.confirmed && c.confirmation.geometryStamp === routingPassageStamp(project, c) ? words.confirmed : words.unconfirmed)])], segment.passageId === "0" ? "" : segment.passageId || "", event => {
        const copy = { ...segment }; if (event.target.value) copy.passageId = event.target.value; else delete copy.passageId;
        commitPatch({ put: { routingSegments: [copy] } }, words.assignPassage, error);
      });
      editor.append(uiField(words.assignPassage, passage), uiButton(words.constraintKinds.passage, { on: { click: () => showConstraintForm("passage") } }));
      right.append(editor);
    } else right.append(uiEl("p", { text: words.editHint }), error);
  }

  function midpointPosition(project, segment) {
    const a = project.routingNodes.find(n => n.id === segment.fromNodeId); const b = project.routingNodes.find(n => n.id === segment.toNodeId);
    const same = a.schemeId === b.schemeId && a.position.zRef === b.position.zRef;
    const geom = same ? null : buildRoutingGeometry(project);
    const world = id => geom.nodes.find(n => n.id === id)?.xyzMm?.z;
    const origin = schemeAnchorOriginMm(project, getState().schemeId);
    const first = geom?.nodes.find(n => n.id === a.id)?.xyzMm;
    const last = geom?.nodes.find(n => n.id === b.id)?.xyzMm;
    return { xMm: !same && first && last ? (first.x + last.x) / 2 - origin.x : (a.position.xMm + b.position.xMm) / 2, yMm: !same && first && last ? (first.y + last.y) / 2 - origin.y : (a.position.yMm + b.position.yMm) / 2, zRef: same ? a.position.zRef : "absolute", offsetMm: same ? (a.position.offsetMm + b.position.offsetMm) / 2 : Number.isFinite(world(a.id)) && Number.isFinite(world(b.id)) ? (world(a.id) + world(b.id)) / 2 : null };
  }

  function showEnvironment(target) {
    const state = getState(); const project = state.project;
    const issues = detailBox(words.missingData + " (" + data.problems.length + ")", data.problems.length > 0);
    for (const issue of data.problems) issues.append(uiButton(issueText(issue), { class: "ui-btn routing-cable routing-error", on: { click: () => focusIssue(issue) } }));
    target.append(issues);
    const editable = appAllows("editRouting", state);
    const constraints = detailBox(words.constraints);
    for (const c of project.routingConstraints || []) if (!c.schemeId || c.schemeId === state.schemeId) constraints.append(uiButton(c.label || words.constraintKinds[c.kind], { class: "ui-btn routing-cable", on: { click: () => { if (editable) showConstraintForm(c.kind, c); } } }));
    if (editable) constraints.append(uiButton(words.newConstraint, { attrs: { "data-routing-constraint": "" }, on: { click: () => showConstraintForm("forbiddenZone") } }));
    target.append(constraints);
    if (!editable) return;
    const floor = detailBox(words.floorSettings); const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-floor": "" } });
    const datum = project.routingSettings?.floorDatums?.find(d => d.schemeId === state.schemeId);
    const anchor = schemeAnchorOf(project, state.schemeId);
    const base = numberInput(datum ? datum.baseMm : project.schemes.length === 1 ? 0 : null, "baseMm", false);
    const slab = numberInput(datum?.slabMm, "slabMm", false); slab.min = "0";
    const height = numberInput(wallHeightOf(project, { schemeId: state.schemeId }), "ceilingMm", false); height.min = "0";
    const x = numberInput(anchor?.x, "anchorX", false); const y = numberInput(anchor?.y, "anchorY", false);
    const check = uiEl("input", { type: "checkbox", attrs: { name: "alignmentConfirmed" } }); check.checked = !!(datum?.alignmentConfirmed && datum.geometryStamp === routingFloorStamp(project, state.schemeId));
    const error = errorNode();
    editor.append(uiEl("p", { text: words.localBase }), uiEl("p", { text: words.localHeight }), uiField(words.floorBase, base), uiField(words.slab, slab), uiField(words.measuredHeight, height), uiField(words.anchorX, x), uiField(words.anchorY, y), uiField(words.alignment, check), error, submitButton());
    for (const input of [x, y]) input.addEventListener("input", () => { check.checked = false; });
    editor.addEventListener("submit", event => {
      event.preventDefault(); if (!editor.reportValidity()) return;
      try {
        const before = getState().project;
        if (before !== project) { error.textContent = words.problems.stale; return; }
        let after = setSchemeWallHeight(before, state.schemeId, numberValue(height)).project;
        after = setSchemeAnchor(after, state.schemeId, { x: numberValue(x), y: numberValue(y) }).project;
        if (check.checked && !schemeAnchorOf(after, state.schemeId)) { error.textContent = words.problems.alignment; x.focus(); return; }
        const newDatum = { schemeId: state.schemeId, baseMm: numberValue(base), slabMm: numberValue(slab), alignmentConfirmed: check.checked, geometryStamp: routingFloorStamp(after, state.schemeId) };
        const result = applyRoutingPatch(after, { settings: { ...after.routingSettings, floorDatums: [...(after.routingSettings?.floorDatums || []).filter(d => d.schemeId !== state.schemeId), newDatum] } });
        if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); return; }
        canvasCommit(before, result.project, words.floorSaved);
      } catch (failure) { error.textContent = failure.message; }
    });
    editor.append(uiButton(words.scaleAction, { on: { click: () => setScreen("scheme") } }));
    floor.append(editor); target.append(floor);
    const distance = detailBox(words.systemDistance); const distanceForm = uiEl("form", { class: "routing-form" });
    const value = numberInput(project.routingSettings?.systemDistanceMm, "systemDistanceMm", false); value.min = "0";
    const distanceError = errorNode(); distanceForm.append(uiEl("p", { text: words.distanceHint }), uiField(words.systemDistance, value), distanceError, submitButton());
    distanceForm.addEventListener("submit", event => { event.preventDefault(); if (distanceForm.reportValidity()) commitPatch({ settings: { ...getState().project.routingSettings, systemDistanceMm: numberValue(value) } }, words.distanceSaved, distanceError); });
    distance.append(distanceForm); target.append(distance);
  }

  function focusIssue(issue) {
    const project = getState().project;
    const constraintRef = issue.refs.find(ref => ref.collection === "routingConstraints");
    const constraint = constraintRef && project.routingConstraints?.find(c => c.id === constraintRef.id);
    if (constraint && appAllows("editRouting", getState())) { showConstraintForm(constraint.kind, constraint); revealProperties(); return; }
    const node = issue.refs.find(ref => ref.collection === "routingNodes");
    const segment = issue.refs.find(ref => ref.collection === "routingSegments");
    const cableRef = issue.refs.find(ref => ref.collection === "routingCables");
    const lineRef = issue.refs.find(ref => ref.collection === "routingLines");
    const affected = routingAffectedCables(project, { nodeIds: node ? [node.id] : [], segmentIds: segment ? [segment.id] : [] });
    const cable = project.routingCables?.find(c => c.id === cableRef?.id || affected.includes(c.id) || c.roles.some(role => role.lineId === lineRef?.id));
    editSelection = node ? { kind: "node", id: node.id } : segment ? { kind: "segment", id: segment.id } : null;
    const schemeId = node ? project.routingNodes.find(n => n.id === node.id)?.schemeId : segment ? project.routingNodes.find(n => n.id === project.routingSegments.find(s => s.id === segment.id)?.fromNodeId)?.schemeId : null;
    if (cable) setState({ routingSelection: { kind: "cable", id: cable.id }, ...(schemeId ? { schemeId } : {}) });
    revealProperties();
    if (lineRef && issue.messageKey.startsWith("routingBus.")) routingBusDialog(api, lineRef.id);
  }

  function showConstraintForm(kind, existing = null) {
    const state = getState(); if (!appAllows("editRouting", state)) return;
    cancelGesture();
    const initial = state.project; const schemeId = existing?.schemeId || state.schemeId;
    const id = existing?.id || nextIds(initial, "routingConstraints", 1).ids[0];
    const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-constraint-form": kind } });
    form = editor; pickEndpoint = null; pointPicker = null;
    const kindSelect = routingSelectControl(Object.entries(words.constraintKinds).filter(([k]) => k !== "equipmentZone" || kind === k), kind, event => showConstraintForm(event.target.value));
    const label = uiEl("input", { class: "ui-input", value: existing?.label || "", attrs: { name: "constraintLabel" } });
    const systemInput = routingSelectControl([["", words.all], ...ROUTING_SYSTEMS.map(k => [k, words.systems[k]])], existing?.settings.system || "");
    const error = errorNode();
    const confirm = uiEl("input", { type: "checkbox", attrs: { name: "confirmed" } });
    confirm.checked = !!(existing?.confirmation.confirmed && existing.confirmation.geometryStamp === routingPassageStamp(initial, existing));
    const g = existing?.geometry || {};
    editor.append(uiEl("h3", { text: words.constraints }), uiField(words.constraintKind, kindSelect), uiField(words.label, label));
    if (kind !== "passage") editor.append(uiField(words.system, systemInput));
    function positionFields(title, value, targetScheme = () => schemeId) {
      const box = uiEl("fieldset", {}, [uiEl("legend", { text: title })]);
      const x = numberInput(value?.xMm, title + "X"); const y = numberInput(value?.yMm, title + "Y");
      const z = numberInput(value?.offsetMm, title + "Z"); const ref = routingSelectControl(Object.entries(words.zRefs), value?.zRef || "floor");
      box.append(uiField(words.x, x), uiField(words.y, y), uiField(words.zRef, ref), uiField(words.offset, z));
      box.append(uiButton(words.pick, { on: { click: () => {
        pointPicker = p => { x.value = p.x; y.value = p.y; pointPicker = null; confirm.checked = false; z.focus(); note.textContent = words.editHint; };
        if (getState().schemeId !== targetScheme()) setState({ schemeId: targetScheme() });
        note.textContent = words.picking; canvas.focus();
      } } }));
      editor.append(box);
      return () => ({ xMm: numberValue(x), yMm: numberValue(y), zRef: ref.value, offsetMm: numberValue(z) });
    }
    let readGeometry; let readSettings = () => ({ system: systemInput.value });
    let assign = null;
    if (["forbiddenZone", "equipmentZone"].includes(kind)) {
      const pointRows = uiEl("div"); const vertices = [];
      const addVertex = value => {
        const x = numberInput(value?.x, "vertexX"); const y = numberInput(value?.y, "vertexY");
        const row = uiEl("fieldset", {}, [uiField(words.x, x), uiField(words.y, y)]);
        const item = { x, y, row }; vertices.push(item);
        row.append(uiButton(words.removeVertex, { on: { click: () => { vertices.splice(vertices.indexOf(item), 1); row.remove(); } } })); pointRows.append(row);
      };
      for (const p of g.pointsMm || []) addVertex(p);
      const full = uiEl("input", { type: "checkbox", attrs: { name: "fullHeight" } }); full.checked = existing ? existing.settings.fullHeight === true : true;
      const min = numberInput(g.minZMm, "minZMm"); const max = numberInput(g.maxZMm, "maxZMm");
      const toggle = () => { min.disabled = full.checked; max.disabled = full.checked; }; toggle(); full.addEventListener("change", toggle);
      editor.append(uiEl("p", { text: words.pickZone }), pointRows, uiButton(words.addVertex, { attrs: { "data-routing-pick-zone": "" }, on: { click: () => { pointPicker = p => addVertex(p); note.textContent = words.pickZone; canvas.focus(); } } }), uiButton(words.pickCancel, { on: { click: () => { pointPicker = null; note.textContent = words.editHint; } } }), uiField(words.fullHeight, full), uiField(words.minZ, min), uiField(words.maxZ, max));
      readGeometry = () => ({ pointsMm: vertices.map(p => ({ x: numberValue(p.x), y: numberValue(p.y) })), ...(!full.checked ? { minZMm: numberValue(min), maxZMm: numberValue(max) } : {}) });
      readSettings = () => ({ system: systemInput.value, fullHeight: full.checked });
    } else if (kind === "requiredPoint") {
      const position = positionFields(words.constraintKinds.requiredPoint, g.position || initial.routingNodes?.find(n => n.id === g.nodeId)?.position);
      const tolerance = numberInput(existing?.settings.toleranceMm ?? 0, "toleranceMm"); tolerance.min = "0";
      editor.append(uiField(words.tolerance, tolerance));
      readGeometry = () => ({ position: position() }); readSettings = () => ({ system: systemInput.value, toleranceMm: numberValue(tolerance) });
    } else {
      const walls = (initial.walls || []).filter(w => w.schemeId === schemeId);
      const wall = routingSelectControl([["", words.slabPassage], ...walls.map(w => [w.id, text("routing.wallAt", { x1: w.aMm.x, y1: w.aMm.y, x2: w.bMm.x, y2: w.bMm.y })])], g.wallId || "");
      const next = routingSelectControl(schemesInOrder(initial).filter(s => s.id !== schemeId).map(s => [s.id, s.name]), g.toSchemeId || initial.schemes.find(s => s.id !== schemeId)?.id || "");
      next.disabled = !!wall.value; wall.addEventListener("change", () => { next.disabled = !!wall.value; confirm.checked = false; });
      editor.append(uiEl("p", { text: words.passageNote }), uiField(words.wall, wall), uiField(words.nextFloor, next));
      const entry = positionFields(words.passageEntry, g.entry);
      const exit = positionFields(words.passageExit, g.exit, () => wall.value ? schemeId : next.value);
      const width = numberInput(g.widthMm, "widthMm"); const height = numberInput(g.heightMm, "heightMm"); width.min = "0.001"; height.min = "0.001";
      const allSegments = initial.routingSegments || [];
      assign = routingSelectControl([["", words.noPassage], ...allSegments.map((s, i) => [s.id, (initial.routingCables || []).filter(c => c.walk.some(step => step.segmentId === s.id)).map(c => c.label).join(" / ") + " · " + words.segment + " " + (i + 1)])], editSelection?.kind === "segment" ? editSelection.id : allSegments.find(s => s.passageId === id)?.id || "");
      editor.append(uiField(words.passageWidth, width), uiField(words.passageHeight, height), uiField(words.segment, assign), uiField(words.confirmPassage, confirm));
      readGeometry = () => ({ ...(wall.value ? { wallId: wall.value } : { toSchemeId: next.value }), entry: entry(), exit: exit(), widthMm: numberValue(width), heightMm: numberValue(height) });
      readSettings = () => ({});
      editor.addEventListener("input", event => { if (event.target !== confirm && event.target !== label) confirm.checked = false; });
    }
    editor.append(error, submitButton(), uiButton(words.cancel, { on: { click: cancelForm } }));
    if (existing) editor.append(uiButton(words.deleteConstraint, { class: "ui-btn ui-btn--danger", on: { click: () => commitPatch({ remove: { routingConstraints: [existing.id] } }, words.deleteConstraint, error) } }));
    editor.addEventListener("submit", event => {
      event.preventDefault(); if (!editor.reportValidity()) return;
      if (getState().project !== initial) { error.textContent = words.problems.stale; return; }
      const record = { id, label: label.value, kind, schemeId, geometry: readGeometry(), settings: readSettings(), confirmation: { confirmed: kind === "passage" && confirm.checked } };
      if (record.confirmation.confirmed) record.confirmation.geometryStamp = routingPassageStamp(initial, record);
      const put = { routingConstraints: [record] };
      if (assign?.value) put.routingSegments = [{ ...initial.routingSegments.find(s => s.id === assign.value), passageId: id }];
      const result = applyRoutingPatch(initial, { put });
      if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); (editor.querySelector("[name=vertexX]") || editor.querySelector("input[type=number]") || label).focus(); return; }
      if (record.confirmation.confirmed) {
        const issue = buildRoutingGeometry(result.project).problems.find(p => p.refs.some(r => r.collection === "routingConstraints" && r.id === id) && ["position", "passageHost", "slab"].includes(p.code));
        if (issue) { error.textContent = issueText(issue); confirm.focus(); return; }
      }
      commitPatch({ put }, words.constraintSaved, error);
    });
    right.replaceChildren(editor); revealProperties(); label.focus();
  }

  function cancelGesture() {
    if (!gesture) return;
    gesture = null; notice = ""; fingers.clear(); nav.dragEnd(); nav.pinchEnd(); paint();
  }

  function showForm() {
    const state = getState();
    if (!appAllows("editRouting", state) || form) return;
    const initialProject = state.project;
    const stamp = routingInputStamp(initialProject);
    form = uiEl("form", { class: "routing-form", attrs: { "data-routing-form": "" } });
    const label = uiEl("input", { class: "ui-input", attrs: { name: "label", required: "" } });
    const systemInput = routingSelectControl(ROUTING_SYSTEMS.map(key => [key, words.systems[key]]), "power");
    const statusInput = routingSelectControl([["connected", words.connected], ["reserve", words.reserve]], "connected");
    const topologyInput = routingSelectControl(Object.entries(words.topologies), "star"); topologyInput.name = "topology";
    const error = uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
    const endpoints = [];
    const endpointsHost = uiEl("div", { class: "routing-endpoints" });
    function endpoint(title) {
      const box = uiEl("fieldset", {}, [uiEl("legend", { text: title })]);
      const name = uiEl("input", { class: "ui-input", attrs: { required: "", name: "endpointLabel" } });
      const fields = {};
      for (const key of ["x", "y", "height"]) fields[key] = uiEl("input", { class: "ui-input", type: "number", attrs: { required: "", name: key, step: "any", ...(key === "height" ? { min: "0" } : {}) } });
      const choices = [["", words.manual], ...(state.project.marks || []).filter(mark => mark.schemeId === state.schemeId).map(mark => [mark.id, labelOf(state.project, mark.id)])];
      const select = routingSelectControl(choices, "", event => {
        if (!event.target.value) return;
        const found = routingEndpointFromMark(state.project, event.target.value, 0);
        if (!found) { error.textContent = words.problems.scale; return; }
        fields.x.value = found.position.xMm; fields.y.value = found.position.yMm;
        name.value = labelOf(state.project, event.target.value);
        error.textContent = "";
      });
      const ref = routingSelectControl(Object.entries(words.zRefs), "floor");
      const schemeInput = routingSelectControl(schemesInOrder(state.project).map(s => [s.id, s.name]), state.schemeId, event => {
        entry.schemeId = event.target.value; select.replaceChildren(uiEl("option", { value: "", text: words.manual }));
        for (const mark of state.project.marks || []) if (mark.schemeId === entry.schemeId) select.append(uiEl("option", { value: mark.id, text: labelOf(state.project, mark.id) }));
        select.value = "";
      });
      const entry = { name, fields, select, ref, box, schemeId: state.schemeId };
      endpoints.push(entry);
      box.append(uiField(words.floor, schemeInput), uiField(words.mark, select), uiField(words.label, name), uiField(words.zRef, ref));
      for (const key of ["x", "y", "height"]) box.append(uiField(key === "height" ? words.offset : words[key], fields[key]));
      ref.addEventListener("change", () => { if (ref.value === "absolute") fields.height.removeAttribute("min"); else fields.height.min = "0"; });
      box.append(uiButton(words.pick, { on: { click: () => { pickEndpoint = entry; if (getState().schemeId !== entry.schemeId) setState({ schemeId: entry.schemeId }); error.textContent = words.picking; canvas.focus(); } } }));
      endpointsHost.append(box);
      return entry;
    }
    endpoint(words.source);
    endpoint(words.recipient);
    const junction = endpoint(words.junction); junction.box.hidden = true;
    const toggleJunction = () => { junction.box.hidden = topologyInput.value !== "tree"; for (const input of junction.box.querySelectorAll("input,select,button")) input.disabled = junction.box.hidden; };
    topologyInput.addEventListener("change", toggleJunction); toggleJunction();
    form.append(uiEl("h3", { text: words.newLine }), uiField(words.label, label), uiField(words.system, systemInput), uiField(words.status, statusInput), uiField(words.topology, topologyInput), uiEl("p", { text: words.localBase }), endpointsHost, uiButton(words.addRecipient, { on: { click: () => endpoint(words.recipient) } }), error);
    const submit = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.save });
    form.append(submit, uiButton(words.cancel, { on: { click: cancelForm } }));
    form.addEventListener("submit", event => {
      event.preventDefault();
      const now = getState();
      if (!appAllows("editRouting", now) || now.project !== initialProject && routingInputStamp(now.project) !== stamp) { error.textContent = words.problems.stale; return; }
      if (!form.reportValidity()) return;
      const entries = endpoints.filter(entry => entry !== junction || topologyInput.value === "tree").map(entry => {
        const position = { xMm: Number(entry.fields.x.value), yMm: Number(entry.fields.y.value), zRef: entry.ref.value, offsetMm: Number(entry.fields.height.value) };
        const bound = entry.select.value ? routingEndpointFromMark(now.project, entry.select.value, position.offsetMm) : null;
        return { label: entry.name.value, schemeId: entry.schemeId, position, ...(bound ? { host: bound.host } : {}), isJunction: entry === junction };
      });
      const result = createRoutingLine(now.project, { label: label.value, system: systemInput.value, status: statusInput.value, source: entries[0], recipients: entries.slice(1).filter(e => !e.isJunction), topology: topologyInput.value, ...(topologyInput.value === "tree" ? { junction: entries.find(e => e.isJunction) } : {}) });
      if (!result.changed) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
      form = null; pickEndpoint = null; editSelection = null;
      canvasCommit(now.project, result.project, words.create, { patch: { routingSelection: { kind: "cable", id: result.project.routingCables.at(-1).id } } });
      fit();
    });
    right.replaceChildren(form);
    root.classList.remove("is-plan-only");
    if (getState().layout === "desktop") { setPanelHidden("left", false); setPanelHidden("right", false); }
    label.focus();
  }

  function cancelForm(update = true) { stopPlanning(); form = null; pickEndpoint = null; pointPicker = null; if (update) showProperties(); }

  function render() {
    const state = getState();
    if (!state.project || !state.schemeId) return;
    if (gesture && gesture.project !== state.project) cancelGesture();
    const nextKey = state.project.id + ":" + state.schemeId;
    if (nextKey !== viewKey) { cancelGesture(); if (!pickEndpoint && !pointPicker) cancelForm(false); viewKey = nextKey; view = views.get(viewKey) || view; }
    if (state.screen !== "routing") { nav.panKeyUp(null); cancelGesture(); cancelForm(false); return; }
    if (!appAllows("editRouting", state)) { cancelGesture(); cancelForm(false); }
    if (state.layout === "desktop") root.classList.toggle("is-plan-only", panelHidden("left") && panelHidden("right"));
    data = buildRoutingView(state.project, state.routingSelection);
    if (data.lines.some(line => ["dali", "modbusRtu"].includes(line.system)) || data.cables.some(c => c.review?.routeStamp)) {
      data.problems.push(...validateRouting(state.project, { geometry: data.geometry, cableLength: cable => data.cables.find(item => item.id === cable.id)?.path.lengthMm })
        .filter(issue => issue.messageKey.startsWith("routingBus.") || issue.code === "routeStale"));
    }
    showList(); showProperties();
    dock.replaceChildren(uiButton(words.fit, { on: { click: fit } }), uiIconButton("minus", { title: strings.routing.zoomOut, on: { click: () => nav.zoomBy(1 / 1.2) } }), uiIconButton("plus", { title: strings.routing.zoomIn, on: { click: () => nav.zoomBy(1.2) } }), uiButton(root.classList.contains("is-plan-only") ? words.panels : words.planOnly, { on: { click: () => { if (getState().layout === "desktop") document.querySelector("#workspace-focus button")?.click(); else root.classList.toggle("is-plan-only"); render(); } } }));
    if (appAllows("editRouting", state)) dock.append(uiButton(words.create, { class: "ui-btn ui-btn--primary", on: { click: showForm } }), uiButton(words.plannerTitle, { attrs: { "data-routing-plan": "" }, on: { click: () => showPlanner() } }));
    note.textContent = notice || (appAllows("editRouting", state) ? words.draft + " " + words.editHint : words.readonly);
    if (!views.has(viewKey)) requestAnimationFrame(fit);
    const scheme = findScheme(state.project, state.schemeId);
    if (imageKey !== scheme?.imageId) {
      imageKey = scheme?.imageId;
      image = null;
      const requested = imageKey;
      if (requested) getImage(requested).then(blob => blob ? createImageBitmap(blob) : null).then(bitmap => { if (imageKey === requested) { image = bitmap; paint(); } else bitmap?.close(); }).catch(() => {});
    }
    paint();
    const selectedNodeIds = new Set(data.selected ? [data.selected.from.nodeId, data.selected.to.nodeId] : []);
    if (!form && appAllows("editRouting", state) && automaticProject !== state.project && data.geometry.problems.some(p => p.code === "hostStale" && p.refs.some(r => r.collection === "routingNodes" && selectedNodeIds.has(r.id)))) {
      automaticProject = state.project; showPlanner([data.selected.id], true);
    }
  }

  function snappedPoint(project, hit, point, free) {
    const segment = project.routingSegments?.find(s => s.id === hit.id);
    const skip = hit.kind === "node" ? [hit.id] : segment ? [segment.fromNodeId, segment.toNodeId] : [];
    const corners = [...wallCornerTargets(project, getState().schemeId), ...(project.routingNodes || []).filter(n => n.schemeId === getState().schemeId && !skip.includes(n.id) && n.position).map(n => ({ x: n.position.xMm, y: n.position.yMm }))];
    const pointOut = draftSnap([], point, { width: 1, height: 1 }, view, { corners, free }).point;
    return { x: Math.round(pointOut.x), y: Math.round(pointOut.y) };
  }

  function previewGesture(point, free = false) {
    const current = gesture; if (!current) return;
    const project = current.project; const hit = current.hit;
    const raw = { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom };
    const delta = { x: raw.x - current.start.x, y: raw.y - current.start.y };
    let command;
    if (hit.kind === "node") {
      const node = project.routingNodes.find(n => n.id === hit.id);
      const at = snappedPoint(project, hit, { x: node.position.xMm + delta.x, y: node.position.yMm + delta.y }, free);
      command = { kind: "movePoint", nodeId: node.id, xMm: at.x, yMm: at.y };
    } else if (hit.kind === "insert") {
      const segment = project.routingSegments.find(s => s.id === hit.id);
      const position = midpointPosition(project, segment);
      const at = snappedPoint(project, hit, raw, free);
      command = { kind: "insertBend", segmentId: segment.id, schemeId: getState().schemeId, position: { ...position, xMm: at.x, yMm: at.y } };
    } else {
      const segment = project.routingSegments.find(s => s.id === hit.id); const node = project.routingNodes.find(n => n.id === segment.fromNodeId);
      const at = snappedPoint(project, hit, { x: node.position.xMm + delta.x, y: node.position.yMm + delta.y }, free);
      command = { kind: "moveSegment", segmentId: hit.id, dxMm: at.x - node.position.xMm, dyMm: at.y - node.position.yMm };
    }
    const result = routingEditPatch(project, command);
    current.result = result;
    if (result.patch) {
      const preview = applyRoutingPatch(project, result.patch, { expectedStamp: result.sourceStamp });
      current.previewData = buildRoutingView(preview.project, getState().routingSelection);
      notice = text("routing.affected", { labels: project.routingCables.filter(c => result.affectedCableIds.includes(c.id)).map(c => c.label).join(", ") });
    } else { current.previewData = null; notice = result.problems.map(issueText).join(" "); }
    current.moved = Math.hypot(point.x - current.screenStart.x, point.y - current.screenStart.y) > 3;
    note.textContent = notice; paint();
  }

  canvas.addEventListener("wheel", event => { if (!gesture) nav.wheel(event, pointOf(event)); else event.preventDefault(); }, { passive: false });
  canvas.addEventListener("pointerdown", event => {
    canvas.focus(); canvas.setPointerCapture(event.pointerId);
    const point = pointOf(event); fingers.set(event.pointerId, point);
    if (fingers.size === 2) { gesture = null; nav.dragEnd(); nav.pinchStart([...fingers.values()]); paint(); return; }
    const state = getState();
    const hit = planItems && hitRoutingPlan(planItems, point, view, { handles: appAllows("editRouting", state) });
    if (!form && !pointPicker && !pickEndpoint && !event.shiftKey && !panHeld && event.button === 0 && appAllows("editRouting", state) && hit && (hit.kind !== "segment" || hit.selected)) {
      editSelection = hit.kind === "insert" ? { kind: "segment", id: hit.id } : { kind: hit.kind, id: hit.id };
      gesture = { project: state.project, hit, start: { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom }, screenStart: point, moved: false, result: null };
      showProperties(); paint();
      if (hit.kind === "insert") previewGesture(point, event.ctrlKey || event.metaKey);
      return;
    }
    nav.dragStart(point, { touch: event.pointerType === "touch" });
  });
  canvas.addEventListener("pointermove", event => {
    if (!fingers.has(event.pointerId)) return;
    const point = pointOf(event); fingers.set(event.pointerId, point);
    if (fingers.size > 1) nav.pinchMove([...fingers.values()]);
    else if (gesture) previewGesture(point, event.ctrlKey || event.metaKey);
    else nav.dragMove(point);
  });
  canvas.addEventListener("pointerup", event => {
    if (!fingers.has(event.pointerId)) return;
    const point = pointOf(event); const pinched = nav.pinching(); const moved = nav.dragEnd();
    fingers.delete(event.pointerId); nav.pinchEnd();
    if (gesture) {
      const finished = gesture; gesture = null;
      if (finished.project !== getState().project) { notice = words.problems.stale; paint(); return; }
      if (finished.result?.patch && (finished.moved || finished.hit.kind === "insert")) {
        notice = "";
        const result = applyRoutingPatch(finished.project, finished.result.patch, { expectedStamp: finished.result.sourceStamp });
        if (result.changed && !result.problems.length) { editSelection = finished.result.selection || editSelection; canvasCommit(finished.project, result.project, words.moved); }
      }
      showProperties(); paint(); return;
    }
    if (moved || pinched) return;
    const mm = snappedPoint(getState().project, { kind: "pick" }, { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom }, event.ctrlKey || event.metaKey);
    if (pointPicker) { pointPicker(mm); paint(); return; }
    if (pickEndpoint) {
      pickEndpoint.fields.x.value = mm.x; pickEndpoint.fields.y.value = mm.y;
      pickEndpoint.select.value = ""; pickEndpoint.fields.height.focus(); pickEndpoint = null; return;
    }
    const hit = planItems && hitRoutingPlan(planItems, point, view, { handles: appAllows("editRouting", getState()) });
    if (hit?.kind === "segment") { editSelection = { kind: "segment", id: hit.id }; setState({ routingSelection: { kind: "cable", id: hit.cableIds.includes(getState().routingSelection?.id) ? getState().routingSelection.id : hit.cableIds[0] } }); }
    else if (!hit) { editSelection = null; setState({ routingSelection: null }); }
  });
  canvas.addEventListener("dblclick", event => {
    if (!appAllows("editRouting", getState()) || form) return;
    const hit = planItems && hitRoutingPlan(planItems, pointOf(event), view);
    if (hit?.kind === "node") { const error = errorNode(); right.append(error); applyEdit({ kind: "removeBend", nodeId: hit.id }, error); }
  });
  canvas.addEventListener("pointercancel", () => { cancelGesture(); fingers.clear(); nav.dragEnd(); nav.pinchEnd(); });
  canvas.addEventListener("lostpointercapture", event => { if (fingers.has(event.pointerId)) cancelGesture(); });
  host.addEventListener("keydown", event => {
    if (getState().screen !== "routing") return;
    if (event.key === "Escape") { cancelGesture(); pointPicker = null; pickEndpoint = null; cancelForm(); notice = ""; note.textContent = words.editHint; event.preventDefault(); event.stopPropagation(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && gesture) { cancelGesture(); event.preventDefault(); event.stopPropagation(); return; }
    if (uiTypingTarget(event.target) || uiFieldTarget(event.target)) return;
    if (event.code === "Space" || event.key === "Shift") { panHeld = true; event.preventDefault(); }
    if ((event.key === "Delete" || event.key === "Backspace") && editSelection?.kind === "node" && appAllows("editRouting", getState())) { const error = errorNode(); right.append(error); applyEdit({ kind: "removeBend", nodeId: editSelection.id }, error); event.preventDefault(); }
    if (nav.panKeyDown(event.code) || nav.zoomKey(event)) event.preventDefault();
  });
  host.addEventListener("keyup", event => { if (event.code === "Space" || event.key === "Shift") panHeld = false; nav.panKeyUp(event.code); });
  window.addEventListener("blur", () => { panHeld = false; nav.panKeyUp(null); cancelGesture(); });
  new ResizeObserver(() => { cancelGesture(); paint(); }).observe(middle);
  new MutationObserver(() => { if (getState().screen === "routing") render(); }).observe(document.getElementById("app"), { attributes: true, attributeFilter: ["class"] });
  subscribe((state, changed) => { if (["project", "screen", "schemeId", "routingSelection", "layout"].some(key => key in changed)) render(); });
  render();
}

registerPanel(PANEL_IDS.screenRouting, mountRouting);
