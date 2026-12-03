import { PANEL_IDS, registerPanel, appAllows, panelHidden, setPanelHidden } from "../app.js";
import { createRoutingLine, applyRoutingPatch, routingInputStamp, findScheme, schemesInOrder, labelOf, markPlace, planFractionToMm, drawingBoundsMm, schemeAnchorOriginMm } from "../model.js";
import { ROUTING_SYSTEMS } from "../routing/model.js";
import { routingEndpointFromMark } from "../routing/geometry.js";
import { buildRoutingView } from "../routing/presentation.js";
import { canvasCommit } from "../canvas.js";
import { drawDrawing, drawingUnitBridge, drawFont } from "../render.js";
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
  const fingers = new Map();
  const views = new Map();
  const nav = createPlanNav({ getView: () => view, setView: next => { view = next; views.set(viewKey, view); paint(); }, clampZoom: zoom => Math.max(.002, Math.min(5, zoom)), box: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }) });
  const pointOf = event => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  const filtered = () => (data?.cables || []).filter(cable => (!system || cable.system === system) && (!status || cable.status === status) && [cable.label, cable.fromLabel, cable.toLabel].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase()));

  function fit() {
    const state = getState();
    if (!state.project || !state.schemeId) return;
    const bounds = drawingBoundsMm(state.project, state.schemeId);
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
    if (state.screen !== "routing" || !state.project || !state.schemeId) return;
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
    const origin = schemeAnchorOriginMm(state.project, state.schemeId);
    for (const cable of filtered()) {
      if (cable.schemeId !== state.schemeId) continue;
      const vertices = cable.path.points.map(point => bridge.toScreen({ x: point.x - origin.x, y: point.y - origin.y }));
      ctx.strokeStyle = cable.selected ? "#d97706" : cable.status === "reserve" ? "#64748b" : "#1565c0";
      ctx.lineWidth = cable.selected ? 4 : 2;
      ctx.setLineDash(cable.status === "reserve" ? [7, 5] : []);
      ctx.beginPath();
      vertices.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
      ctx.stroke(); ctx.setLineDash([]);
      for (const point of [vertices[0], vertices.at(-1)].filter(Boolean)) {
        ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
      }
      if (vertices[0]) ctx.fillText(cable.label, vertices[0].x + 8, vertices[0].y + 16);
    }
  }

  function showProperties() {
    if (form) return;
    right.replaceChildren();
    const cable = data?.selected;
    if (!cable) { right.append(uiEl("p", { text: words.select })); return; }
    right.append(uiEl("h3", { text: cable.label }), uiEl("p", { text: (cable.fromLabel || words.missing) + " → " + (cable.toLabel || words.missing) }), uiEl("p", { text: cable.path.lengthMm === null ? words.missing : text("routing.length", { value: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(cable.path.lengthMm / 1000) }) }), uiEl("p", { text: words[cable.status] }));
    for (const issue of cable.path.problems) right.append(uiEl("p", { class: "routing-error", text: text(issue.messageKey, issue.args) }));
    if (appAllows("editRouting", getState())) {
      right.append(uiButton(words.delete, { class: "ui-btn ui-btn--danger", on: { click: () => {
        const state = getState();
        const result = applyRoutingPatch(state.project, { remove: { routingCables: [cable.id] } });
        if (result.changed) canvasCommit(state.project, result.project, words.delete, { patch: { routingSelection: null } });
      } } }));
    }
  }

  function showList() {
    const state = getState();
    left.replaceChildren(uiEl("h2", { text: words.title }));
    const schemes = routingSelectControl(schemesInOrder(state.project).map(scheme => [scheme.id, scheme.name]), state.schemeId, event => setState({ schemeId: event.target.value }));
    const search = uiEl("input", { class: "ui-input", value: query, placeholder: words.search, attrs: { "aria-label": words.search }, on: { input: event => { query = event.target.value; showRows(); paint(); } } });
    const systems = routingSelectControl([["", words.all], ...ROUTING_SYSTEMS.map(key => [key, words.systems[key]])], system, event => { system = event.target.value; showRows(); paint(); });
    const statuses = routingSelectControl([["", words.allStatuses], ["connected", words.connected], ["reserve", words.reserve]], status, event => { status = event.target.value; showRows(); paint(); });
    left.append(uiField(words.floor, schemes), search, systems, statuses);
    const rows = uiEl("div", { class: "routing-rows" });
    left.append(rows);
    function showRows() {
      rows.replaceChildren();
      if (data.empty) rows.append(uiEl("p", { text: words.empty }));
      for (const cable of filtered()) rows.append(uiButton(cable.label + " · " + words[cable.status], { class: "ui-btn routing-cable" + (cable.selected ? " is-on" : ""), attrs: { "data-routing-cable": cable.id, "aria-pressed": String(cable.selected) }, on: { click: () => setState({ routingSelection: { kind: "cable", id: cable.id }, ...(cable.schemeId && cable.schemeId !== "0" ? { schemeId: cable.schemeId } : {}) }) } }));
    }
    showRows();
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
      const entry = { name, fields, select, schemeId: state.schemeId };
      endpoints.push(entry);
      box.append(uiField(words.mark, select), uiField(words.label, name));
      for (const key of ["x", "y", "height"]) box.append(uiField(words[key], fields[key]));
      box.append(uiButton(words.pick, { on: { click: () => { pickEndpoint = entry; error.textContent = words.picking; canvas.focus(); } } }));
      endpointsHost.append(box);
    }
    endpoint(words.source);
    endpoint(words.recipient);
    form.append(uiEl("h3", { text: words.newLine }), uiField(words.label, label), uiField(words.system, systemInput), uiField(words.status, statusInput), uiEl("p", { text: words.localBase }), endpointsHost, uiButton(words.addRecipient, { on: { click: () => endpoint(words.recipient) } }), error);
    const submit = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.save });
    form.append(submit, uiButton(words.cancel, { on: { click: cancelForm } }));
    form.addEventListener("submit", event => {
      event.preventDefault();
      const now = getState();
      if (!appAllows("editRouting", now) || now.project !== initialProject && routingInputStamp(now.project) !== stamp) { error.textContent = words.problems.stale; return; }
      if (!form.reportValidity()) return;
      const entries = endpoints.map(entry => {
        const position = { xMm: Number(entry.fields.x.value), yMm: Number(entry.fields.y.value), zRef: "floor", offsetMm: Number(entry.fields.height.value) };
        const bound = entry.select.value ? routingEndpointFromMark(now.project, entry.select.value, position.offsetMm) : null;
        return { label: entry.name.value, schemeId: entry.schemeId, position, ...(bound ? { host: bound.host } : {}) };
      });
      const result = createRoutingLine(now.project, { label: label.value, system: systemInput.value, status: statusInput.value, source: entries[0], recipients: entries.slice(1) });
      if (!result.changed) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
      form = null; pickEndpoint = null;
      canvasCommit(now.project, result.project, words.create, { patch: { routingSelection: { kind: "cable", id: result.project.routingCables.at(-1).id } } });
      fit();
    });
    right.replaceChildren(form);
    root.classList.remove("is-plan-only");
    if (getState().layout === "desktop") { setPanelHidden("left", false); setPanelHidden("right", false); }
    label.focus();
  }

  function cancelForm() { form = null; pickEndpoint = null; showProperties(); }

  function render() {
    const state = getState();
    if (!state.project || !state.schemeId) return;
    const nextKey = state.project.id + ":" + state.schemeId;
    if (nextKey !== viewKey) { cancelForm(); viewKey = nextKey; view = views.get(viewKey) || view; }
    if (state.screen !== "routing") { nav.panKeyUp(null); cancelForm(); return; }
    if (!appAllows("editRouting", state)) cancelForm();
    if (state.layout === "desktop") root.classList.toggle("is-plan-only", panelHidden("left") && panelHidden("right"));
    data = buildRoutingView(state.project, state.routingSelection);
    showList(); showProperties();
    dock.replaceChildren(uiButton(words.fit, { on: { click: fit } }), uiIconButton("minus", { title: strings.routing.zoomOut, on: { click: () => nav.zoomBy(1 / 1.2) } }), uiIconButton("plus", { title: strings.routing.zoomIn, on: { click: () => nav.zoomBy(1.2) } }), uiButton(root.classList.contains("is-plan-only") ? words.panels : words.planOnly, { on: { click: () => { if (getState().layout === "desktop") document.querySelector("#workspace-focus button")?.click(); else root.classList.toggle("is-plan-only"); render(); } } }));
    if (appAllows("editRouting", state)) dock.append(uiButton(words.create, { class: "ui-btn ui-btn--primary", on: { click: showForm } }));
    note.textContent = appAllows("editRouting", state) ? words.draft : words.readonly;
    if (!views.has(viewKey)) requestAnimationFrame(fit);
    const scheme = findScheme(state.project, state.schemeId);
    if (imageKey !== scheme?.imageId) {
      imageKey = scheme?.imageId;
      image = null;
      const requested = imageKey;
      if (requested) getImage(requested).then(blob => blob ? createImageBitmap(blob) : null).then(bitmap => { if (imageKey === requested) { image = bitmap; paint(); } else bitmap?.close(); }).catch(() => {});
    }
    paint();
  }

  canvas.addEventListener("wheel", event => nav.wheel(event, pointOf(event)), { passive: false });
  canvas.addEventListener("pointerdown", event => {
    canvas.focus(); canvas.setPointerCapture(event.pointerId);
    const point = pointOf(event); fingers.set(event.pointerId, point);
    if (fingers.size === 2) nav.pinchStart([...fingers.values()]);
    else nav.dragStart(point, { touch: event.pointerType === "touch" });
  });
  canvas.addEventListener("pointermove", event => {
    if (!fingers.has(event.pointerId)) return;
    const point = pointOf(event); fingers.set(event.pointerId, point);
    if (fingers.size > 1) nav.pinchMove([...fingers.values()]); else nav.dragMove(point);
  });
  canvas.addEventListener("pointerup", event => {
    const pinched = nav.pinching();
    const moved = nav.dragEnd();
    fingers.delete(event.pointerId); nav.pinchEnd();
    if (moved || pinched) return;
    const point = pointOf(event);
    if (pickEndpoint) {
      pickEndpoint.fields.x.value = Math.round((point.x - view.offsetX) / view.zoom);
      pickEndpoint.fields.y.value = Math.round((point.y - view.offsetY) / view.zoom);
      pickEndpoint.select.value = "";
      pickEndpoint.fields.height.focus();
      pickEndpoint = null;
      return;
    }
    const state = getState();
    const origin = schemeAnchorOriginMm(state.project, state.schemeId);
    const hit = filtered().filter(cable => cable.schemeId === state.schemeId).find(cable => cable.path.spans.some(span => {
      const points = span.points.map(p => ({ x: view.offsetX + (p.x - origin.x) * view.zoom, y: view.offsetY + (p.y - origin.y) * view.zoom }));
      const [a, b] = points;
      const dx = b.x - a.x; const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy) < 9;
    }));
    setState({ routingSelection: hit ? { kind: "cable", id: hit.id } : null });
  });
  canvas.addEventListener("pointercancel", () => { fingers.clear(); nav.dragEnd(); nav.pinchEnd(); });
  host.addEventListener("keydown", event => {
    if (getState().screen !== "routing") return;
    if (event.key === "Escape") { cancelForm(); return; }
    if (uiTypingTarget(event.target) || uiFieldTarget(event.target)) return;
    if (nav.panKeyDown(event.code) || nav.zoomKey(event)) event.preventDefault();
  });
  host.addEventListener("keyup", event => nav.panKeyUp(event.code));
  new ResizeObserver(paint).observe(middle);
  new MutationObserver(() => { if (getState().screen === "routing") render(); }).observe(document.getElementById("app"), { attributes: true, attributeFilter: ["class"] });
  subscribe((state, changed) => { if (["project", "screen", "schemeId", "routingSelection", "layout"].some(key => key in changed)) render(); });
  render();
}

registerPanel(PANEL_IDS.screenRouting, mountRouting);
