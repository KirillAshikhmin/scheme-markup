import { appAllows } from "../app.js";
import { canvasCommit } from "../canvas.js";
import { applyRoutingPatch, findScheme, labelOf, markSizes, routingInputStamp, typeChannels } from "../model.js";
import {
  CLASSIC_TEMPLATES, CLASSIC_JUNCTIONS, createClassicCircuit, createDeviceConnection,
  routingConnectionNeedsInput, routingConnectionTarget, routingDeviceEndpoint, routingMarkConnections, routingSelectionProperties, setRoutingPreset,
  updateRoutingConnection, updateRoutingSelection,
} from "../routing/connections.js";
import { ROUTING_SYSTEMS } from "../routing/model.js";
import { strings, text } from "../strings.js";
import { uiButton, uiEl, uiField, uiModal } from "./ui.js";

const connectionWords = strings.routingConnections;
const routingWords = strings.routing;
const connectionEmpty = ["", connectionWords.choose];
const connectionSystems = ROUTING_SYSTEMS.map(system => [system, routingWords.systems[system]]);
const connectionStatuses = ["connected", "reserve"].map(status => [status, routingWords[status]]);
const connectionOption = ([value, label]) => uiEl("option", { value, text: label });
const connectionInput = (value = "", attrs = {}) => uiEl("input", { class: "ui-input", value, attrs });
const connectionField = (label, control) => uiField(label, control);
const connectionChoose = (choices, value = "") => {
  const select = uiEl("select", { class: "ui-select" }, choices.map(connectionOption));
  select.value = value;
  return select;
};
const connectionButton = (name, click, attrs = {}) => uiButton(name, { attrs, on: { click } });
const connectionError = () => uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
const connectionBody = () => uiEl("div", { class: "routing-form" });

function connectionMountDialog(api, { title, body, submit, action, selection }) {
  const before = api.getState().project;
  const expectedStamp = routingInputStamp(before);
  const error = connectionError();
  body.append(error);
  const modal = uiModal({
    title, body, actions: [
      connectionButton(submit ? routingWords.cancel : connectionWords.close, () => modal.close()),
      ...(submit ? [uiButton(action || routingWords.apply, { class: "ui-btn ui-btn--primary", on: { click: () => {
        const current = api.getState();
        if (!appAllows("editRouting", current)) { error.textContent = routingWords.readonly; return; }
        if (before !== current.project || selection && JSON.stringify(selection) !== JSON.stringify(current.selectedMarkIds)) {
          error.textContent = routingWords.problems.stale;
          return;
        }
        const result = submit(before, expectedStamp, error);
        if (!result) return;
        if (result.problems.length) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
        if (result.changed) canvasCommit(before, result.project, title);
        modal.close();
      } } })] : []),
    ],
  });
  return modal;
}

function connectionMarkChoices(project, except = []) {
  return [
    connectionEmpty,
    ...project.marks.filter(mark => mark.kind !== "comment" && !except.includes(mark.id)).map(mark => [
      mark.id, labelOf(project, mark.id) + " · " + (findScheme(project, mark.schemeId)?.name || ""),
    ]),
  ];
}

function connectionChannels(project, markId, optional = false) {
  const mark = project.marks.find(item => item.id === markId);
  return [...(optional ? [["", connectionWords.devicePort]] : []), ...Array.from({ length: mark ? typeChannels(project, mark.typeId) : 0 }, (_, index) => [String(index + 1), String(index + 1)])];
}

function connectionEndpointFields(project, title, { initial = "", fixed = false, channel = false, optional = false, selectedChannel = null, except = [] } = {}) {
  const mark = connectionChoose(connectionMarkChoices(project, except), initial);
  mark.disabled = fixed;
  const height = uiEl("input", { class: "ui-input", type: "number", attrs: { min: "0", step: "any", placeholder: routingWords.unknown } });
  const key = connectionChoose([]);
  function refresh() {
    const found = project.marks.find(item => item.id === mark.value);
    height.value = found ? markSizes(project, found).heightAboveFloor ?? "" : "";
    key.replaceChildren(...connectionChannels(project, mark.value, optional).map(connectionOption));
    if (selectedChannel !== null) key.value = String(selectedChannel);
    if (key.selectedIndex < 0 && key.options.length) key.selectedIndex = 0;
  }
  mark.addEventListener("change", refresh);
  refresh();
  const node = connectionBody();
  node.append(connectionField(title, mark), connectionField(routingWords.height, height));
  if (channel) node.append(connectionField(connectionWords.channel, key));
  function read(error) {
    const endpoint = height.value === "" || !height.checkValidity() ? null : routingDeviceEndpoint(project, mark.value, Number(height.value));
    if (!endpoint) error.textContent = connectionWords.measuredEndpoint;
    return endpoint ? { ...endpoint, ...(channel && key.value ? { channel: Number(key.value) } : {}) } : null;
  }
  return { node, read, mark };
}

function connectionDeviceDialog(api, markId, draft = null) {
  const project = api.getState().project;
  const body = connectionBody();
  const label = connectionInput(draft?.label || "");
  const system = connectionChoose(connectionSystems, draft?.system || "power");
  const status = connectionChoose(connectionStatuses, draft?.status || "connected");
  const source = connectionEndpointFields(project, routingWords.source, { except: [markId] });
  const device = connectionEndpointFields(project, connectionWords.device, { initial: markId, fixed: true, channel: true, optional: true, selectedChannel: draft?.channel });
  const inputModule = connectionEndpointFields(project, connectionWords.inputModule, { except: [markId] });
  const modulePort = connectionInput();
  const module = connectionBody();
  module.append(inputModule.node, connectionField(connectionWords.modulePort, modulePort));
  function refresh() {
    module.hidden = !["dali", "modbusRtu"].includes(system.value) || status.value === "reserve";
  }
  system.addEventListener("change", refresh);
  status.addEventListener("change", refresh);
  refresh();
  body.append(connectionField(routingWords.label, label), connectionField(routingWords.system, system), connectionField(routingWords.status, status), source.node, device.node, module);
  connectionMountDialog(api, { title: connectionWords.add, action: routingWords.save, body, submit: (current, expectedStamp, error) => {
    const sender = source.read(error);
    const recipient = device.read(error);
    if (!sender || !recipient) return null;
    let input;
    if (!module.hidden && recipient.channel != null) {
      const point = inputModule.read(error);
      if (!point || !modulePort.value.trim()) { error.textContent = routingWords.problems.inputModule; return null; }
      input = { ...point, portLabel: modulePort.value };
    }
    return createDeviceConnection(current, { label: label.value, system: system.value, status: status.value, source: sender, device: recipient, inputModule: input, draftId: draft?.draftId }, { expectedStamp });
  } });
}

export function routingClassicDialog(api, markId = "") {
  const project = api.getState().project;
  const body = connectionBody();
  const label = connectionInput();
  const template = connectionChoose(CLASSIC_TEMPLATES.map(key => [key, connectionWords.templates[key]]), "ordinary");
  const junction = connectionChoose(CLASSIC_JUNCTIONS.map(key => [key, connectionWords.junctions[key]]), "boxes");
  const source = connectionEndpointFields(project, routingWords.source);
  const load = connectionEndpointFields(project, connectionWords.load);
  const box = connectionEndpointFields(project, connectionWords.box);
  const switches = connectionBody();
  let places = [];
  const add = connectionButton(connectionWords.addPlace, () => drawPlaces(places.length + 1));
  const remove = connectionButton(connectionWords.removePlace, () => drawPlaces(places.length - 1));
  function drawPlaces(count) {
    places = Array.from({ length: count }, (_, index) => places[index] || connectionEndpointFields(project, text("routingConnections.place", { number: index + 1 }), { initial: index === 0 ? markId : "", channel: true }));
    switches.replaceChildren(...places.map(place => place.node), add, remove);
    add.hidden = template.value !== "cross";
    remove.hidden = template.value !== "cross" || places.length === 3;
  }
  function toggleBox() { box.node.hidden = junction.value !== "box"; }
  template.addEventListener("change", () => drawPlaces({ ordinary: 1, twoWay: 2, cross: 3 }[template.value]));
  junction.addEventListener("change", toggleBox);
  toggleBox();
  drawPlaces(1);
  body.append(connectionField(routingWords.label, label), connectionField(connectionWords.template, template), connectionField(connectionWords.junction, junction), source.node, load.node, box.node, switches);
  connectionMountDialog(api, { title: connectionWords.classic, action: routingWords.save, body, submit: (current, expectedStamp, error) => {
    const sender = source.read(error);
    const receiver = load.read(error);
    const mechanisms = places.map(place => place.read(error));
    const junctionPoint = junction.value === "box" ? box.read(error) : null;
    if (!sender || !receiver || mechanisms.some(item => !item) || junction.value === "box" && !junctionPoint) return null;
    return createClassicCircuit(current, { label: label.value, template: template.value, junction: junction.value, source: sender, load: receiver, switches: mechanisms, junctionPoint }, null, { expectedStamp });
  } });
}

function connectionInputPlan(project, row, markId) {
  if (!routingConnectionNeedsInput(project, row)) return null;
  const wire = project.routingCables.find(item => item.id === row.cableId);
  const sender = project.routingNodes.find(item => item.id === wire.from.nodeId);
  const end = project.routingNodes.find(item => item.id === wire.to.nodeId);
  const point = connectionEndpointFields(project, connectionWords.inputModule, { except: [sender?.host?.markId, end?.host?.markId] });
  const port = connectionInput();
  const accepted = uiEl("input", { type: "checkbox" });
  const preview = uiEl("p");
  const node = connectionBody();
  function showPlan() {
    preview.textContent = text("routingConnections.inputPlan", {
      host: end?.label || labelOf(project, markId),
      module: labelOf(project, point.mark.value) || connectionWords.inputModule,
      system: routingWords.systems[row.system],
    });
    accepted.checked = false;
  }
  point.mark.addEventListener("change", showPlan);
  showPlan();
  node.append(point.node, connectionField(connectionWords.modulePort, port), preview, connectionField(connectionWords.acceptInputPlan, accepted));
  function read(error) {
    const chosen = point.read(error);
    if (!chosen || !port.value.trim()) { error.textContent = routingWords.problems.inputModule; return null; }
    if (!accepted.checked) { error.textContent = connectionWords.confirmInputPlan; return null; }
    return { ...chosen, portLabel: port.value.trim(), acceptExtension: true };
  }
  return { node, read };
}

function connectionEdit(api, markId, row) {
  const project = api.getState().project;
  const body = connectionBody();
  const label = connectionInput(row.label);
  const channel = row.channel != null ? connectionChoose(connectionChannels(project, markId), String(row.channel)) : null;
  const status = row.draftId || row.statusEditable ? connectionChoose(connectionStatuses, row.status) : null;
  const inputPlan = status ? connectionInputPlan(project, row, markId) : null;
  body.append(connectionField(routingWords.label, label));
  if (channel) body.append(connectionField(connectionWords.channel, channel));
  if (status) body.append(connectionField(routingWords.status, status));
  if (inputPlan) {
    inputPlan.node.hidden = true;
    status.addEventListener("change", () => { inputPlan.node.hidden = status.value !== "connected"; });
    body.append(inputPlan.node);
  }
  connectionMountDialog(api, { title: connectionWords.edit, body, submit: (current, expectedStamp, error) => {
    const fields = { label: label.value, ...(channel ? { channel: Number(channel.value) } : {}), ...(status ? { status: status.value } : {}) };
    const inputModule = inputPlan && status.value === "connected" ? inputPlan.read(error) : undefined;
    if (inputModule === null) return null;
    return updateRoutingConnection(current, markId, routingConnectionTarget(row), fields, { expectedStamp, inputModule });
  } });
}

export function routingConnectionsDialog(api, markId, { showCable } = {}) {
  const state = api.getState();
  const { project } = state;
  if (!project?.marks.some(mark => mark.id === markId && mark.kind !== "comment")) return;
  const editable = appAllows("editRouting", state);
  const body = connectionBody();
  const rows = routingMarkConnections(project, markId);
  if (!rows.length) body.append(uiEl("p", { text: connectionWords.none }));
  for (const row of rows) {
    const description = [row.label, routingWords.systems[row.system], row.channel != null ? text("routingConnections.key", { channel: row.channel }) : row.port?.label, row.draftId ? connectionWords.unassigned + " · " + routingWords[row.status] : routingWords[row.status]].filter(Boolean);
    const buttons = [];
    if (editable) buttons.push(connectionButton(connectionWords.edit, () => { dialog.close(); connectionEdit(api, markId, row); }));
    if (editable && row.draftId) buttons.push(connectionButton(connectionWords.assign, () => { dialog.close(); connectionDeviceDialog(api, markId, row); }));
    if (showCable && row.cableId) buttons.push(connectionButton(connectionWords.showCable, () => { dialog.close(); showCable(row); }));
    body.append(uiEl("div", { attrs: { "data-routing-connection": row.cableId || row.draftId } }, [
      uiEl("strong", { text: description.join(" · ") }), uiEl("div", { class: "selection-actions" }, buttons),
    ]));
  }
  if (editable) body.append(uiEl("div", { class: "selection-actions" }, [
    connectionButton(connectionWords.add, () => { dialog.close(); connectionDeviceDialog(api, markId); }),
    connectionButton(connectionWords.classic, () => { dialog.close(); routingClassicDialog(api, markId); }),
  ]));
  const dialog = connectionMountDialog(api, { title: connectionWords.title + " · " + labelOf(project, markId), body });
}

export function routingConnectionsButton(state, api, markId, options) {
  if (!state.project?.marks.some(mark => mark.id === markId && mark.kind !== "comment")) return null;
  if (!appAllows("editRouting", state) && !routingMarkConnections(state.project, markId).length) return null;
  return connectionButton(connectionWords.title, () => routingConnectionsDialog(api, markId, options), { "data-routing-mark-connections": markId });
}

export function routingConnectionsPicker(api, showCable) {
  const { project, selectedMarkIds } = api.getState();
  const body = connectionBody();
  const mark = connectionChoose(connectionMarkChoices(project), selectedMarkIds[0] || "");
  body.append(connectionField(connectionWords.device, mark));
  const dialog = connectionMountDialog(api, { title: connectionWords.title, body });
  const open = connectionButton(connectionWords.open, () => {
    if (!mark.value) return;
    dialog.close();
    routingConnectionsDialog(api, mark.value, { showCable });
  });
  body.append(open);
  mark.addEventListener("change", () => { open.disabled = !mark.value; });
  open.disabled = !mark.value;
}

export function routingPresetDialog(api, typeId) {
  const state = api.getState();
  if (!appAllows("editRouting", state)) return;
  const type = state.project.markTypes.find(item => item.id === typeId);
  if (!type) return;
  const body = connectionBody();
  const list = connectionBody();
  const rows = new Map();
  function add(row = { label: "", system: "power", status: "connected", channel: null }) {
    const label = connectionInput(row.label);
    const system = connectionChoose(connectionSystems, row.system);
    const status = connectionChoose(connectionStatuses, row.status);
    const channel = connectionChoose([["", connectionWords.devicePort], ...Array.from({ length: typeChannels(state.project, typeId) }, (_, i) => [String(i + 1), String(i + 1)])], row.channel == null ? "" : String(row.channel));
    const node = connectionBody();
    node.append(connectionField(routingWords.label, label), connectionField(routingWords.system, system), connectionField(routingWords.status, status), connectionField(connectionWords.channel, channel),
      connectionButton(connectionWords.remove, () => { rows.delete(node); node.remove(); }));
    rows.set(node, () => ({ label: label.value.trim(), system: system.value, status: status.value, channel: channel.value === "" ? null : Number(channel.value) }));
    list.append(node);
  }
  for (const row of type.routingPreset?.connections || []) add(row);
  body.append(uiEl("p", { text: connectionWords.presetHint }), list, connectionButton(connectionWords.add, () => add()));
  connectionMountDialog(api, { title: connectionWords.preset, body, submit: (project, expectedStamp) => setRoutingPreset(project, typeId, { connections: [...rows.values()].map(read => read()) }, { expectedStamp }) });
}

export function routingBulkDialog(api) {
  const state = api.getState();
  if (!appAllows("editRouting", state)) return;
  const ids = [...state.selectedMarkIds];
  const { project } = state;
  const system = connectionChoose(connectionSystems, "power");
  const body = connectionBody();
  const choices = connectionBody();
  const form = connectionBody();
  const plansBody = connectionBody();
  let fields;
  let options;
  let plans;
  const targets = () => options.map(({ markId, rows, selector }) => {
    const index = selector ? selector.value : "0";
    const row = index === "" ? null : rows[Number(index)];
    return row ? { markId, row, target: { markId, ...routingConnectionTarget(row) } } : null;
  });
  function renderChoices() {
    choices.replaceChildren();
    options = ids.map(markId => {
      const rows = routingMarkConnections(project, markId).filter(row => row.system === system.value);
      if (rows.length < 2) return { markId, rows };
      const named = rows.map((row, index) => [
        String(index), text("routingConnections.connectionChoice", { number: index + 1, label: row.label, status: routingWords[row.status],
          channel: row.channel ? text("routingConnections.key", { channel: row.channel }) : row.port?.label || connectionWords.devicePort }),
      ]);
      const selector = connectionChoose([["", connectionWords.chooseConnection], ...named]);
      selector.addEventListener("change", render);
      choices.append(connectionField(labelOf(project, markId), selector));
      return { markId, rows, selector };
    });
    render();
  }
  function render() {
    form.replaceChildren();
    plansBody.replaceChildren();
    fields = new Map();
    plans = new Map();
    const selected = targets();
    const data = selected.every(Boolean) ? routingSelectionProperties(project, ids, system.value, selected.map(item => item.target)) : null;
    if (!data?.editable.length) { form.append(uiEl("p", { text: routingWords.problems.connectionSelection })); return; }
    const labels = { label: routingWords.label, channel: connectionWords.channel, status: routingWords.status };
    for (const [key, { mixed, value }] of Object.entries(data.fields)) {
      if (!data.editable.includes(key)) {
        const current = mixed ? strings.selectionEdit.mixed : key === "status" ? routingWords[value] : value ?? routingWords.unknown;
        form.append(uiEl("p", { text: labels[key] + " · " + current }));
        continue;
      }
      const input = key === "status" ? connectionChoose(mixed ? [["", strings.selectionEdit.mixed], ...connectionStatuses] : connectionStatuses, mixed ? "" : value) : connectionInput(mixed ? "" : value, mixed ? { placeholder: strings.selectionEdit.mixed } : {});
      const check = uiEl("input", { type: "checkbox", attrs: { "aria-label": strings.selectionEdit.changed + " " + labels[key] } });
      if (key === "channel") { input.type = "number"; input.min = "1"; }
      if (key === "status") {
        for (const { markId, row } of selected) {
          const plan = connectionInputPlan(project, row, markId);
          if (!plan) continue;
          const legend = uiEl("legend", { text: row.label + " · " + labelOf(project, markId) });
          plansBody.append(uiEl("fieldset", {}, [legend, plan.node]));
          plans.set(markId, plan);
        }
        const update = () => { plansBody.hidden = !check.checked || input.value !== "connected"; };
        check.addEventListener("change", update);
        input.addEventListener("change", update);
        update();
      }
      fields.set(key, { input, check });
      form.append(uiEl("div", { class: "selection-edit__row" }, [check, connectionField(labels[key], input)]));
    }
  }
  system.addEventListener("change", renderChoices);
  renderChoices();
  body.append(connectionField(routingWords.system, system), uiEl("p", { text: strings.selectionEdit.hint }), choices, form, plansBody);
  connectionMountDialog(api, { title: connectionWords.bulk, body, selection: ids, submit: (current, expectedStamp, error) => {
    const chosen = [...fields].filter(([, { check }]) => check.checked);
    if (!chosen.length) { error.textContent = connectionWords.chooseFields; return null; }
    const changes = Object.fromEntries(chosen.map(([key, { input }]) => [key, key === "channel" ? Number(input.value) : input.value]));
    const targetRows = targets().map(item => item.target);
    if (changes.status === "connected") {
      for (const target of targetRows) {
        const plan = plans.get(target.markId);
        if (!plan) continue;
        target.inputModule = plan.read(error);
        if (!target.inputModule) return null;
      }
    }
    return updateRoutingSelection(current, ids, { expectedStamp, system: system.value, targets: targetRows, fields: changes });
  } });
}

export function routingCableContacts(api, cable) {
  const coreMap = cable.roles.flatMap(role => role.coreMap.map(core => ({ role, core })));
  if (!coreMap.some(({ core }) => core.from?.signal && core.to?.signal)) return null;
  const project = api.getState().project;
  const refs = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const findPort = end => refs.get(end.nodeId)?.ports?.find(port => port.id === end.portId);
  const signalLabel = (end, signal) => {
    const contact = findPort(end)?.signals.find(item => item.signal === signal);
    const purpose = connectionWords.contacts[contact?.purpose];
    const name = purpose && signal.startsWith("splice")
      ? text("routingConnections.splice", { number: signal.slice(6), purpose })
      : connectionWords.contacts[signal] || signal;
    return contact?.terminal ? name + " · " + contact.terminal : name;
  };
  const details = uiEl("details", {}, [uiEl("summary", { text: connectionWords.coreMap })]);
  const display = item => (refs.get(item.nodeId)?.label || routingWords.missing) + " · " + signalLabel(item, item.signal);
  for (const { core } of coreMap.filter(({ core }) => core.from?.signal && core.to?.signal)) details.append(uiEl("p", { text: display(core.from) + " → " + display(core.to) }));
  if (appAllows("editRouting", api.getState())) details.append(connectionButton(connectionWords.edit, () => {
    const body = connectionBody();
    const controls = cable.roles.map(role => role.coreMap.map(core => {
      if (!core.from?.signal || !core.to?.signal) return null;
      return ["from", "to"].map(key => {
        const end = core[key];
        const port = findPort(end);
        if (!port) return null;
        const input = connectionChoose(port.signals.map(item => [item.signal, signalLabel(end, item.signal)]), end.signal);
        body.append(connectionField(refs.get(end.nodeId).label, input));
        return input;
      });
    }));
    connectionMountDialog(api, { title: connectionWords.coreMap, body, submit: (current, expectedStamp) => applyRoutingPatch(current, { put: { routingCables: [{
      ...current.routingCables.find(item => item.id === cable.id), roles: cable.roles.map((role, i) => ({
        ...role, coreMap: role.coreMap.map((core, j) => {
          const pair = controls[i][j];
          return pair?.every(Boolean) ? { ...core, from: { ...core.from, signal: pair[0].value }, to: { ...core.to, signal: pair[1].value } } : core;
        }),
      })),
    }] } }, { expectedStamp }) });
  }));
  return details;
}
