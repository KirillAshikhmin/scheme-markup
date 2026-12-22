import {cableTwists,cabParkedCore} from "../twistedPairs.js";
import { routingCableCoreDialog } from "./routingTerminals.js";
import { electricalMarkIsPhysical } from "../routing/electricalProject.js";
import { appAllows } from "../app.js";
import { canvasCommit } from "../canvas.js";
import { applyRoutingPatch, findScheme, labelOf, markSizes, effectiveMarkPlace, effectiveMarkGeometry, routingInputStamp, typeChannels } from "../model.js";
import {
  CLASSIC_TEMPLATES, CLASSIC_JUNCTIONS, createClassicCircuit, createDeviceConnection,
  routingConnectionNeedsInput, routingConnectionTarget, routingDeviceEndpoint, routingMarkConnections, routingSelectionProperties, setRoutingPreset,
  updateRoutingConnection, updateRoutingSelection, updateRoutingBus, updateDaliCableMode,
} from "../routing/connections.js";
import { validateRouting } from "../routing/checks.js";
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

function connectionMountDialog(api, { title, body, submit, action, selection, busCard = false }) {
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
        if (result.problems.length) {
          error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" ");
          if (busCard) error.scrollIntoView({ block: "nearest" });
          return;
        }
        if (result.changed) canvasCommit(before, result.project, title);
        modal.close();
      } } })] : []),
    ],
  });
  if (busCard) {
    const content = modal.card.querySelector(".modal__body");
    content.style.maxHeight = "min(68dvh, calc(90dvh - 105px))";
    content.style.overflowY = "auto";
  }
  return modal;
}

function connectionMarkChoices(project, except = []) {
  return [
    connectionEmpty,
    ...project.marks.filter(mark => electricalMarkIsPhysical(project,mark) && !except.includes(mark.id)).map(mark => [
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
  const entry=connectionChoose([["",strings.mounting.center]]);
  const entryHeight=()=>{const found=project.marks.find(m=>m.id===mark.value);const point=found&&effectiveMarkGeometry(project,found).connectionPoints.find(c=>c.id===entry.value)?.pointMm;height.disabled=!!entry.value;height.value=entry.value?point?.z??"":found?effectiveMarkPlace(project,found).heightAboveFloor??"":"";};
  entry.addEventListener("change",entryHeight);
  function refresh() {
    const found = project.marks.find(item => item.id === mark.value);
    entry.replaceChildren(...[["",strings.mounting.center],...(found?effectiveMarkGeometry(project,found).connectionPoints.map(c=>[c.id,c.label||"#"+c.id]):[])].map(connectionOption));
    entryHeight();
    key.replaceChildren(...connectionChannels(project, mark.value, optional).map(connectionOption));
    if (selectedChannel !== null) key.value = String(selectedChannel);
    if (key.selectedIndex < 0 && key.options.length) key.selectedIndex = 0;
  }
  mark.addEventListener("change", refresh);
  refresh();
  const node = connectionBody();
  node.append(connectionField(title, mark),connectionField(strings.mounting.connection,entry), connectionField(routingWords.height, height));
  if (channel) node.append(connectionField(connectionWords.channel, key));
  function read(error) {
    const endpoint = height.value === "" || !height.checkValidity() ? null : routingDeviceEndpoint(project, mark.value, Number(height.value),{connectionPointId:entry.value||null});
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
  const busPick = connectionChoose([["", strings.routingBus.newLine]]);
  const branchPick = connectionChoose([]);
  const portLabel = connectionInput();
  const busField = connectionField(strings.routingBus.line, busPick);
  const branchField = connectionField(strings.routingBus.branch, branchPick);
  const portField = connectionField(strings.routingBus.portLabel, portLabel);
  function refreshBranch() {
    const line = project.routingLines?.find(item => item.id === busPick.value);
    const choices = line ? [line.source, ...line.members, ...(line.settings.modbus?.segments || []).flatMap(segment => segment.points)] : [];
    branchPick.replaceChildren(...routingBusPortChoices(project, system.value).filter(([value]) => choices.some(end => value === routingBusOptionValue(end))).map(connectionOption));
    branchPick.value = line ? routingBusOptionValue(line.source) : "";
    branchField.hidden = !line;
    portField.hidden = busField.hidden || !!line;
    source.node.hidden = !!line;
  }
  busPick.addEventListener("change", refreshBranch);
  const device = connectionEndpointFields(project, connectionWords.device, { initial: markId, fixed: true, channel: true, optional: true, selectedChannel: draft?.channel });
  const inputModule = connectionEndpointFields(project, connectionWords.inputModule, { except: [markId] });
  const modulePort = connectionInput();
  const module = connectionBody();
  module.append(inputModule.node, connectionField(connectionWords.modulePort, modulePort));
  function refresh() {
    busField.hidden = !["dali", "modbusRtu"].includes(system.value);
    const previous = busPick.value;
    busPick.replaceChildren(connectionOption(["", strings.routingBus.newLine]), ...(project.routingLines || []).filter(line => line.system === system.value).map(line => connectionOption([line.id, line.label])));
    busPick.value = Array.from(busPick.options).some(option => option.value === previous) ? previous : "";
    refreshBranch();
    module.hidden = busField.hidden || status.value === "reserve";
  }
  system.addEventListener("change", refresh);
  status.addEventListener("change", refresh);
  refresh();
  body.append(connectionField(routingWords.label, label), connectionField(routingWords.system, system), connectionField(routingWords.status, status), busField, branchField, source.node, portField, device.node, module);
  connectionMountDialog(api, { title: connectionWords.add, action: routingWords.save, body, submit: (current, expectedStamp, error) => {
    const sender = busPick.value ? null : source.read(error);
    const recipient = device.read(error);
    if ((!sender && !busPick.value) || !recipient) return null;
    let input;
    if (!module.hidden && recipient.channel != null) {
      const point = inputModule.read(error);
      if (!point || !modulePort.value.trim()) { error.textContent = routingWords.problems.inputModule; return null; }
      input = { ...point, portLabel: modulePort.value };
    }
    return createDeviceConnection(current, { label: label.value, system: system.value, status: status.value, source: sender, device: recipient, inputModule: input, draftId: draft?.draftId, lineId: busPick.value, branch: routingBusReadEndpoint(branchPick.value), sourcePortLabel: portLabel.value.trim() }, { expectedStamp });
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
    if (row.line && ["dali", "modbusRtu"].includes(row.line.system)) buttons.push(connectionButton(strings.routingBus.line, () => { dialog.close(); routingBusDialog(api, row.lineId); }));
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

export function routingTwistCard(cable,lines){
  const pairs=cableTwists(cable);
  if(!pairs.length)return null;
  const w=strings.cabinet;
  const map=new Map();
  for(const role of cable.roles){
    const line=lines.find(l=>l.id===role.lineId);
    for(const m of role.coreMap){
      const reserve=cabParkedCore(line,m.function);
      map.set(m.core,{...m,reserve,line:line?.label});
    }
  }
  const card=uiEl("div",{class:"routing-twists",attrs:{"data-twists":cable.id}},[
    uiEl("strong",{text:w.purchaseData+" · "+cable.profileSnapshot.label}),
    uiEl("div",{text:text("cabinet.pairUsage",{used:pairs.flat().filter(p=>map.has(p.core)&&!map.get(p.core).reserve).length,total:pairs.length*2})})
  ]);
  const svg=(tag,attrs)=>{
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value);
    return el;
  };
  for(const pair of pairs){
    const graphic=svg("svg",{viewBox:"0 0 52 16",width:52,height:16,"aria-hidden":true});
    for(let i=0;i<4;i++)for(let j=0;j<2;j++){
      const high=!!((i+j)%2);
      const d="M"+(i*13)+" "+(high?4:12)+"c6 0 7 "+(high?8:-8)+" 13 "+(high?8:-8);
      graphic.append(svg("path",{d,fill:"none",stroke:"#596978","stroke-width":4}),
        svg("path",{d,fill:"none",stroke:j?pair[0].hue:"white","stroke-width":2.5}));
    }
    const cells=pair.map(p=>{
      const c=map.get(p.core);
      return p.core+" · "+(c?[cable.roles.length>1&&c.line,c.function,c.reserve&&w.parkedCore].filter(Boolean).join(" · "):w.pairSpare);
    });
    card.append(uiEl("div",{class:"routing-pair",title:pair.map(p=>cable.profileSnapshot.data.cores.find(c=>c.label===p.core).color).join(" / ")},
      [graphic,uiEl("span",{text:cells.join("   /   ")})]));
  }
  return card;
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
  if (appAllows("editRouting", api.getState())) details.append(connectionButton(connectionWords.edit, () => routingCableCoreDialog(api, cable.id)));
  return details;
}

const busWords = strings.routingBus;
const routingBusUnset = ["", busWords.noValue];
const routingBusOptionValue = end => end?.nodeId && end?.portId ? end.nodeId + "/" + end.portId : "";
function routingBusReadEndpoint(value) {
  const [nodeId, portId] = value.split("/");
  return nodeId && portId ? { nodeId, portId } : null;
}
function routingBusPortChoices(project, system) {
  return (project.routingNodes || []).filter(node => node.position).flatMap(node =>
    (node.ports || []).filter(port => port.kind === system || port.protocol === system || port.kind === "busJunction").map(port =>
      [routingBusOptionValue({ nodeId: node.id, portId: port.id }), node.label + " · " + port.label]));
}
const routingBusTitle = line => text("routingBus.title", { system: routingWords.systems[line.system] }) + " · " + line.label;
const routingBusDetails = (title, open = false) => uiEl("details", { attrs: open ? { open: "" } : {} }, [uiEl("summary", { text: title })]);

function routingBusFields(body, fields, initial = {}) {
  const controls = fields.map(([key, type, choices, label]) => {
    const value = initial[key];
    const control = type === "select"
      ? connectionChoose([routingBusUnset, ...choices], value?.toString() || "")
      : type === "boolean"
        ? connectionChoose([routingBusUnset, ["true", busWords.yes], ["false", busWords.no]], value?.toString() || "")
        : connectionInput(value ?? "", type === "number" ? { type: "number", step: "any" } : {});
    control.name = key;
    body.append(connectionField(busWords[label || key], control));
    return [key, type, control];
  });
  const read = () => Object.fromEntries(controls.map(([key, type, control]) => {
    const value = control.value.trim();
    return [key, type === "number" ? (value === "" ? null : Number(value)) : type === "boolean" ? (value === "" ? null : value === "true") : value];
  }));
  read.set = values => { for (const [key, , control] of controls) control.value = values[key] ?? ""; };
  return read;
}

function routingBusRows(body, initial, make, addLabel, { ordered = false, seed = () => ({}) } = {}) {
  const rows = [];
  const box = uiEl("div", { class: "routing-form" });
  const render = () => box.replaceChildren(...rows.map(row => row.node));
  function add(item) {
    const node = connectionBody();
    const row = { node, read: make(node, item, rows.length) };
    const remove = connectionButton(busWords.remove, () => { rows.splice(rows.indexOf(row), 1); render(); });
    function move(delta) {
      const index = rows.indexOf(row);
      const swap = rows[index + delta];
      if (!swap) return;
      [rows[index], rows[index + delta]] = [swap, row];
      render();
    }
    node.append(uiEl("div", { class: "selection-actions" }, [
      ...(ordered ? [connectionButton(busWords.moveUp, () => move(-1)), connectionButton(busWords.moveDown, () => move(1))] : []),
      remove,
    ]));
    rows.push(row);
    render();
  }
  initial.forEach(add);
  body.append(box, connectionButton(addLabel, () => add(seed())));
  return () => rows.map(row => row.read());
}

function routingBusSerialFields(body, payload) {
  return routingBusFields(body, [
    ["baud", "number"], ["parity", "select", ["even", "odd", "none"].map(key => [key, busWords[key]])],
    ["dataBits", "number"], ["stopBits", "number"],
  ], payload);
}

function routingBusTerminals(body, payload) {
  const fields = routingBusDetails(busWords.terminals);
  body.append(fields);
  return routingBusFields(fields, [["d0", "text"], ["d1", "text"], ["common", "text"]], payload);
}

function routingDaliForm(body, settings, choices) {
  const supply = routingBusDetails(busWords.supply, true);
  const supplyFields = routingBusFields(supply, [
    ["kind", "select", [["integrated", busWords.integrated], ["external", busWords.external]], "supply"],
    ["port", "select", choices, "supplyPort"], ["guaranteedMa", "number"], ["maximumMa", "number"], ["source", "text"],
  ], { ...settings.supply, port: routingBusOptionValue(settings.supply?.endpoint) });
  const limits = routingBusDetails(busWords.profile);
  const limitFields = routingBusFields(limits, [
    ["passport", "text", null, "source"], ["maxGear", "number"], ["maxDevices", "number", null, "maxDaliDevices"],
    ["maxPathMm", "number"], ["maxTotalMm", "number"],
  ], settings.limits);
  const choicesTopology = ["star", "tree", "chain"].map(key => {
    const field = uiEl("input", { attrs: { type: "checkbox" } });
    field.checked = settings.limits?.topologies?.includes(key) || false;
    limits.append(connectionField(busWords[key], field));
    return [key, field];
  });
  body.append(supply, limits);
  return () => {
    const { port, ...values } = supplyFields();
    const endpoint = routingBusReadEndpoint(port);
    return { ...settings, supply: { ...values, ...(values.kind === "external" && endpoint ? { endpoint } : {}) },
      limits: { ...limitFields(), topologies: choicesTopology.filter(([, field]) => field.checked).map(([key]) => key) } };
  };
}

const routingModbusLimitFields = [
  ["passport", "text", null, "source"], ["maxUnitLoad", "number"], ["maxDevices", "number"], ["maxTrunkMm", "number"], ["maxStubMm", "number"],
  ["minTerminationOhm", "number"], ["maxTerminationOhm", "number"],
];

function routingModbusForm(body, settings, choices, line) {
  const serial = routingBusSerialFields(body, settings.serial);
  const terminals = routingBusTerminals(body, settings.terminals);
  const limits = routingBusDetails(busWords.profile);
  const commonLimits = routingBusFields(limits, routingModbusLimitFields, settings.limits);
  body.append(limits);
  const readSegments = routingBusRows(body, settings.segments || [], (row, segment, index) => {
    const details = routingBusDetails(text("routingBus.segment", { number: index + 1 }), true);
    row.append(details);
    const profile = routingBusDetails(busWords.profile);
    const fields = routingBusFields(profile, routingModbusLimitFields, segment.limits);
    details.append(profile);
    const points = routingBusRows(details, segment.points || [], (pointBody, point) => {
      const inputs = routingBusFields(pointBody, [
        ["port", "select", choices, "point"], ["tapPort", "select", choices, "tap"], ["terminated", "boolean"],
        ["terminationOhm", "number"], ["unitLoad", "number"], ["passport", "text", null, "source"],
      ], { ...point, port: routingBusOptionValue(point), tapPort: routingBusOptionValue(point.tap) });
      return () => {
        const { port, tapPort, ...value } = inputs();
        const tap = routingBusReadEndpoint(tapPort);
        const end = routingBusReadEndpoint(port);
        return end ? { ...end, ...value, ...(tap ? { tap } : {}) } : null;
      };
    }, busWords.addPoint, { ordered: true });
    return () => {
      const limitData = fields();
      return { ...(Object.values(limitData).some(value => value != null && value !== "") ? { limits: limitData } : {}), points: points().filter(Boolean) };
    };
  }, busWords.addSegment, { seed: () => ({ points: [{ ...line.source }] }) });
  const repeaters = routingBusRows(body, settings.repeaters || [], (row, repeater) => {
    const read = routingBusFields(row, [
      ["from", "select", choices, "repeaterFrom"], ["to", "select", choices, "repeaterTo"], ["passport", "text", null, "source"],
    ], { ...repeater, from: routingBusOptionValue(repeater.from), to: routingBusOptionValue(repeater.to) });
    return () => {
      const { from, to, passport } = read();
      const first = routingBusReadEndpoint(from), last = routingBusReadEndpoint(to);
      return { ...(first ? { from: first } : {}), ...(last ? { to: last } : {}), passport };
    };
  }, busWords.addRepeater);
  return { read: () => ({ ...settings, serial: serial(), terminals: terminals(), limits: commonLimits(), segments: readSegments(), repeaters: repeaters() }), serial };
}

function routingDaliMember(body, member) {
  const read = routingBusFields(body, [
    ["role", "select", [["participant", busWords.member], ["supply", busWords.external]], "member"],
    ["currentMa", "number"], ["passport", "text", null, "source"],
  ], { role: "participant", ...member.dali });
  const units = routingBusRows(body, member.dali?.units || [], (row, unit) => {
    const values = routingBusFields(row, [
      ["kind", "select", [["gear", "Control gear"], ["device", "Control device"]], "unitKind"],
      ["address", "number"],
    ], unit);
    const instances = routingBusRows(row, unit.instances || [], (box, instance) =>
      routingBusFields(box, [["number", "number", null, "instance"], ["label", "text", null, "instanceLabel"]], instance), busWords.addInstance);
    return () => ({ ...values(), instances: instances() });
  }, busWords.addUnit);
  return () => ({ ...member, dali: { ...read(), units: units() } });
}

function routingModbusMember(body, member, serial) {
  const values = routingBusFields(body, [
    ["role", "select", [["participant", busWords.member], ["repeater", busWords.repeater]], "member"],
    ["address", "number"],
  ], { role: "participant", ...member.modbus });
  const format = routingBusSerialFields(body, member.modbus?.serial);
  const terminals = routingBusTerminals(body, member.modbus?.terminals);
  body.append(connectionButton(busWords.inherit, () => format.set(serial())));
  return () => ({ ...member, modbus: { ...values(), serial: format(), terminals: terminals() } });
}

export function routingBusDialog(api, lineId) {
  const state = api.getState();
  const project = state.project;
  const line = project.routingLines?.find(item => item.id === lineId);
  if (!line || !["dali", "modbusRtu"].includes(line.system)) return;
  const editable = appAllows("editRouting", state);
  const dali = line.system === "dali";
  const body = connectionBody();
  const fields = uiEl("fieldset", { attrs: editable ? {} : { disabled: "" }, class: "routing-form" });
  const choices = routingBusPortChoices(project, line.system);
  const sourceEnd = routingBusOptionValue(line.source);
  const sourceOptions = choices.filter(([value]) => routingBusReadEndpoint(value)?.nodeId === line.source.nodeId);
  if (!sourceOptions.some(([value]) => value === sourceEnd)) sourceOptions.unshift([sourceEnd, routingWords.missing]);
  const source = connectionChoose(sourceOptions, sourceEnd);
  const node = project.routingNodes?.find(item => item.id === line.source.nodeId);
  const portLabel = connectionInput(node?.ports?.find(item => item.id === line.source.portId)?.label || "");
  source.addEventListener("change", () => { portLabel.value = node?.ports?.find(item => item.id === routingBusReadEndpoint(source.value)?.portId)?.label || ""; });
  const label = connectionInput(line.label);
  const topology = connectionChoose(["star", "tree", "chain"].map(key => [key, busWords[key]]), line.topology);
  fields.append(connectionField(routingWords.label, label), connectionField(busWords.sourcePort, source), connectionField(busWords.portLabel, portLabel), connectionField(busWords.topology, topology));
  const settings = dali ? { read: routingDaliForm(fields, line.settings.dali || {}, choices) } : routingModbusForm(fields, line.settings.modbus || {}, choices, line);
  if (!line.members.length) fields.append(uiEl("p", { text: busWords.noMembers }));
  const members = line.members.map(member => {
    const details = routingBusDetails(choices.find(([key]) => key === routingBusOptionValue(member))?.[1] || routingWords.missing);
    fields.append(details);
    return dali ? routingDaliMember(details, member) : routingModbusMember(details, member, settings.serial);
  });
  const extra = !dali && line.members.length ? routingBusFields(fields, [
    ["nodeId", "select", [...new Map(line.members.map(member => [member.nodeId, project.routingNodes.find(node => node.id === member.nodeId)?.label || routingWords.missing]))], "repeater"],
    ["label", "text", null, "addPort"],
  ]) : null;
  body.append(fields);
  const problems = validateRouting(project).filter(issue => issue.refs.some(ref => ref.collection === "routingLines" && ref.id === lineId) && issue.messageKey.startsWith("routingBus."));
  const result = routingBusDetails(busWords.results, true);
  if (!problems.length) result.append(uiEl("p", { text: busWords.noIssues }));
  for (const issue of problems) {
    const names = issue.refs.filter(ref => ref.collection === "routingPorts").map(ref => choices.find(([id]) => id.split("/")[1] === ref.id)?.[1]).filter(Boolean);
    result.append(uiEl("p", { class: "routing-error", attrs: { "data-bus-issue": issue.code }, text: [busWords.severity[issue.severity], text(issue.messageKey, issue.args), ...new Set(names)].join(" · ") }));
  }
  body.append(result);
  connectionMountDialog(api, { title: routingBusTitle(line), body, busCard: true, ...(editable ? { submit: (current, expectedStamp) => updateRoutingBus(current, lineId, {
    label: label.value, ...(source.value !== sourceEnd ? { source: routingBusReadEndpoint(source.value) } : {}), portLabel: portLabel.value,
    topology: topology.value, members: members.map(read => read()), settings: settings.read(), ...(extra ? { extraPort: extra() } : {}),
  }, { expectedStamp }) } : {}) });
}

export function routingBusCableDialog(api, cableId, line) {
  const project = api.getState().project;
  const cable = project.routingCables.find(item => item.id === cableId);
  const editable = appAllows("editRouting", api.getState());
  const body = connectionBody();
  const dali = line.system === "dali";
  const fields = uiEl("fieldset", { attrs: editable ? {} : { disabled: "" }, class: "routing-form" });
  body.append(fields);
  const passport = routingBusFields(fields, [["passport", "text", null, "cablePassport"], ...(dali ?
    [["crossSectionMm2", "number"], ["adjacentPair", "boolean"]] : [["rs485Compatible", "boolean"]])], cable.busCable || cable.profileSnapshot?.data);
  let sharing;
  if (dali) {
    const power = cable.roles.find(role => project.routingLines.some(item => item.id === role.lineId && item.settings.daliShared));
    const daliRole = cable.roles.find(role => role.lineId === line.id);
    const mode = connectionChoose([["separate", busWords.separate], ["shared", busWords.shared]], cable.daliSharing ? "shared" : "separate");
    const details = connectionBody();
    const config = routingBusFields(details, [
      ["insulation", "boolean"], ["construction", "boolean"], ["equipment", "boolean"], ["passport", "text", null, "source"],
      ["powerLabel", "text"], ["daliCore1", "text"], ["daliCore2", "text"], ["phase", "text"], ["neutral", "text"], ["earth", "text"],
    ], {
      ...cable.daliSharing, powerLabel: project.routingLines.find(item => item.id === power?.lineId)?.label,
      daliCore1: daliRole?.coreMap[0]?.core, daliCore2: daliRole?.coreMap[1]?.core,
      ...Object.fromEntries((power?.coreMap || []).map(core => [core.function, core.core])),
    });
    const refresh = () => { details.style.display = mode.value === "shared" ? "" : "none"; };
    mode.addEventListener("change", refresh);
    refresh();
    fields.append(connectionField(busWords.sharing, mode), details);
    sharing = () => {
      const { daliCore1, daliCore2, phase, neutral, earth, ...data } = config();
      return { ...data, mode: mode.value, daliCores: [daliCore1, daliCore2], powerCores: { phase, neutral, earth } };
    };
  }
  connectionMountDialog(api, { title: busWords.cable + " · " + cable.label, body, busCard: true, ...(editable ? { submit: (current, expectedStamp) => {
    const first = applyRoutingPatch(current, { put: { routingCables: [{ ...cable, busCable: passport() }] } }, { expectedStamp });
    if (first.problems.length || !sharing) return first;
    const second = updateDaliCableMode(first.project, cableId, sharing());
    return second.problems.length ? { ...second, changed: false, project: current } : { ...second, changed: first.changed || second.changed };
  } } : {}) });
}
