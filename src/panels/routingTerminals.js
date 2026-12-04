import { appAllows, setScreen } from "../app.js";
import { canvasCommit } from "../canvas.js";
import { applyRoutingPatch, nextIds, routingInputStamp, labelOf } from "../model.js";
import { routingIssue } from "../routing/model.js";
import { routingCableCorePatch, routingDisconnectContactPatch, routingTerminalPatch, routingTerminalProblems } from "../routing/terminals.js";
import { routingTraceToSource } from "../routing/tracing.js";
import { buildCalculationInput, calculateCableQuantities } from "../routing/calculations.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

const terminalUiWords = strings.routingTerminals;
let terminalUiSequence = 0;
const terminalUiText = value => typeof value === "string" && !!value.trim();
const terminalUiIssue = (code, cableId) => ({ patch: null, problems: [routingIssue(code, "routingCables." + (cableId || "0"), [{ collection: "routingCables", id: cableId || "0" }])] });
function terminalUiDraftPut(project, patch) {
  const next = { ...project };
  for (const [collection, rows] of Object.entries(patch.put || {})) next[collection] = (project[collection] || []).map(old => rows.find(row => row.id === old.id) || old).concat(rows.filter(row => !(project[collection] || []).some(old => old.id === row.id)));
  return next;
}
function terminalUiProblemStamp(issue) { return JSON.stringify([issue.key, issue.refs.map(ref => ref.collection + ":" + ref.id).sort(), [...(issue.contactKeys || [])].sort()]); }

// Partial row list: existing rows are identified by their original index.
// Removal and disconnection are explicit; all other roles/metadata survive.
export function routingCoreBatchPatch(project, { cableId, rows } = {}) {
  const original = project.routingCables?.find(cable => cable.id === cableId), fail = code => terminalUiIssue(code, cableId);
  if (!original || !Array.isArray(rows)) return fail("terminalInput");
  const cable = structuredClone(original); const nodes = new Map(); const touched = new Set(); const declaredLines = new Set(); const operations = []; const selected = new Set();
  const roleRows = new Map(cable.roles.map(role => [role.lineId, role.coreMap.map((mapping, index) => ({ mapping, originalIndex: index }))]));
  for (const row of rows) {
    if (row.remove && row.coreIndex == null) continue;
    const role = original.roles.find(role => role.lineId === row.lineId), list = roleRows.get(row.lineId);
    if (!role || !list || !(project.routingLines || []).some(line => line.id === row.lineId)) return fail("terminalRole");
    const existing = row.coreIndex != null;
    if (existing && (!Number.isInteger(row.coreIndex) || row.coreIndex < 0 || row.coreIndex >= role.coreMap.length)) return fail("terminalInput");
    const selector = JSON.stringify([row.lineId, row.coreIndex]);
    if (existing && selected.has(selector)) return fail("terminalInput");
    if (existing) selected.add(selector);
    if (row.keep === true) { if (!existing) return fail("terminalInput"); continue; }
    const old = existing ? role.coreMap[row.coreIndex] : null, entry = existing ? list.find(entry => entry.originalIndex === row.coreIndex) : { originalIndex: null };
    if (row.remove) { if (existing) { entry.mapping = null; touched.add(row.lineId); } continue; }
    if ((!existing || terminalUiText(old?.core)) && !terminalUiText(row.core) || !terminalUiText(row.function)) return fail("terminalInput");
    const mapping = { ...structuredClone(old || {}), ...(terminalUiText(row.core) ? { core: row.core } : {}), function: row.function };
    for (const side of ["from", "to"]) {
      const end = row[side];
      if (!end || end.nodeId !== original[side].nodeId || !terminalUiText(end.signal)) return fail("terminalReference");
      const node = nodes.get(end.nodeId) || structuredClone(project.routingNodes?.find(node => node.id === end.nodeId));
      const ports = node?.ports?.filter(port => port.id === end.portId) || [];
      if (ports.length !== 1) return fail("terminalReference");
      const port = ports[0], declarations = port.signals.filter(contact => contact.signal === end.signal);
      if (declarations.length > 1) return fail("terminalContactConflict");
      const explicitSignal = !old || end.signal !== old[side]?.signal || end.portId !== old[side]?.portId || end.declare === true;
      if (!declarations.length && explicitSignal) { port.signals.push({ signal: end.signal, ...(terminalUiText(end.purpose) ? { purpose: end.purpose } : {}) }); nodes.set(node.id, node); declaredLines.add(row.lineId); }
      mapping[side] = { ...structuredClone(old?.[side] || {}), nodeId: end.nodeId, portId: end.portId, signal: end.signal };
    }
    entry.mapping = mapping;
    if (!existing) list.push(entry);
    if (!old || routingInputStamp(old) !== routingInputStamp(mapping)) { touched.add(row.lineId); entry.changed = true; }
    if (row.disconnectSides?.length) {
      if (!old || !Array.isArray(row.disconnectSides) || row.disconnectSides.some(side => !["from", "to"].includes(side))) return fail("terminalInput");
      operations.push({ entry, lineId: row.lineId, sides: [...new Set(row.disconnectSides)] }); touched.add(row.lineId);
    }
  }
  if (!touched.size && !nodes.size) return { patch: null, problems: [] };
  cable.roles = cable.roles.map(role => ({ ...role, coreMap: roleRows.get(role.lineId).flatMap(entry => entry.mapping ? [entry.mapping] : []) }));
  let draft = terminalUiDraftPut(project, { put: { routingCables: [cable], ...(nodes.size ? { routingNodes: [...nodes.values()] } : {}) } });
  for (const [lineId, list] of roleRows) for (const entry of list) if (entry.mapping && entry.changed && terminalUiText(entry.mapping.core)) {
    const prepared = routingCableCorePatch(draft, { cableId, lineId, ...entry.mapping });
    if (prepared.problems.length) return prepared;
    if (prepared.patch) draft = terminalUiDraftPut(draft, prepared.patch);
  }
  for (const operation of operations) for (const side of operation.sides) {
    const coreIndex = roleRows.get(operation.lineId).filter(entry => entry.mapping).indexOf(operation.entry);
    const prepared = routingDisconnectContactPatch(draft, { cableId, lineId: operation.lineId, coreIndex, side });
    if (prepared.problems.length) return prepared;
    draft = terminalUiDraftPut(draft, prepared.patch);
  }
  const previous = new Set(routingTerminalProblems(project).filter(issue => issue.severity === "error").map(terminalUiProblemStamp));
  const problems = routingTerminalProblems(draft).filter(issue => issue.severity === "error" && !previous.has(terminalUiProblemStamp(issue)));
  if (problems.length) return { patch: null, problems };
  const changedRoles = original.roles.filter(role => routingInputStamp(role.coreMap) !== routingInputStamp(draft.routingCables.find(cable => cable.id === cableId).roles.find(next => next.lineId === role.lineId)?.coreMap));
  const changedLines = draft.routingLines.filter(line => declaredLines.has(line.id) || changedRoles.some(role => role.lineId === line.id)).map(line => ({ ...line, settings: { ...line.settings, contactModelVersion: 1 } }));
  const changedNodes = draft.routingNodes.filter(node => routingInputStamp(node) !== routingInputStamp(project.routingNodes.find(old => old.id === node.id)));
  return { patch: { put: { routingCables: [draft.routingCables.find(cable => cable.id === cableId)], ...(changedNodes.length ? { routingNodes: changedNodes } : {}), ...(changedLines.length ? { routingLines: changedLines } : {}) } }, problems: [] };
}

function terminalUiSelect(choices, value, name) {
  const select = uiEl("select", { class: "ui-select", attrs: { name } }, choices.map(([value, label]) => uiEl("option", { value, text: label })));
  select.value = value ?? ""; return select;
}
function terminalUiInput(value, name, extra = {}) { return uiEl("input", { class: "ui-input", value: value ?? "", attrs: { name, ...extra } }); }
function terminalUiPurpose(value) { return strings.routingConnections.contacts[value] || value || terminalUiWords.unnamed; }
function terminalUiContactLabel(project, end) {
  const node = project.routingNodes?.find(node => node.id === end?.nodeId), port = node?.ports?.find(port => port.id === end?.portId), signal = port?.signals?.find(row => row.signal === end?.signal);
  return [node?.label || terminalUiWords.missing, port?.label || end?.portId, end?.signal, signal?.purpose ? terminalUiPurpose(signal.purpose) : ""].filter(Boolean).join(" · ");
}
function terminalUiMount(api, { title, body, kind, read, options = {} }) {
  const before = api.getState().project, stamp = routingInputStamp(before), editable = appAllows("editRouting", api.getState()); let closed = false;
  const error = uiEl("p", { class: "routing-terminal-error", attrs: { role: "alert", "data-routing-terminal-error": "" } }); body.append(error);
  let modal;
  const close = () => { closed = true; modal.close(); };
  const save = () => {
    if (closed) return;
    const state = api.getState();
    if (!appAllows("editRouting", state)) { error.textContent = terminalUiWords.readonly; return; }
    if (state.project !== before || routingInputStamp(state.project) !== stamp) { error.textContent = terminalUiWords.stale; return; }
    if (body.reportValidity && !body.reportValidity()) return;
    const prepared = read(before);
    if (!prepared) return;
    if (prepared.problems?.length) { error.textContent = prepared.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
    if (prepared.patch) {
      const result = applyRoutingPatch(before, prepared.patch, { expectedStamp: stamp });
      if (result.problems.length) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
      if (result.changed) (options.commit || canvasCommit)(before, result.project, title);
    }
    close(); options.onSaved?.();
  };
  const closeButton = uiButton(read && editable ? terminalUiWords.cancel : terminalUiWords.close, { attrs: { ["data-routing-" + kind + "-close"]: "" }, on: { click: close } });
  const saveButton = read ? uiButton(terminalUiWords.save, { class: "ui-btn ui-btn--primary", attrs: { ["data-routing-" + kind + "-save"]: "" }, on: { click: save } }) : null;
  if (saveButton) saveButton.disabled = !editable;
  if (read && !editable) { body.prepend(uiEl("p", { class: "routing-terminal-hint", text: terminalUiWords.readonly })); for (const control of body.querySelectorAll("input,select,textarea,button")) control.disabled = true; }
  if (read) body.addEventListener("submit", event => { event.preventDefault(); save(); });
  modal = uiModal({ title, body, actions: [closeButton, ...(saveButton ? [saveButton] : [])], onCancel: close });
  modal.card.classList.add("routing-calculation-modal", "routing-terminal-modal"); modal.card.setAttribute("role", "dialog"); modal.card.setAttribute("aria-modal", "true"); modal.card.setAttribute("aria-label", title);
  return { ...modal, close, save, error, saveButton };
}

export function routingCableCoreDialog(api, cableId, options = {}) {
  const project = api.getState().project, cable = project.routingCables?.find(cable => cable.id === cableId); if (!cable) return;
  const w = terminalUiWords, form = uiEl("form", { class: "routing-core-editor", attrs: { "data-routing-core-editor": cableId } }); const controls = []; const session = ++terminalUiSequence;
  form.append(uiEl("p", { class: "routing-terminal-hint", text: w.coreHint }), uiEl("p", { class: "routing-terminal-hint", text: w.removeHint }));
  const rows = uiEl("div", { class: "routing-core-rows" }); form.append(rows);
  const lineChoices = cable.roles.map(role => [role.lineId, project.routingLines?.find(line => line.id === role.lineId)?.label || w.missing]);
  function addRow(role, old = null, coreIndex = null) {
    const ordinal = controls.length, box = uiEl("fieldset", { class: "routing-core-row", attrs: { "data-routing-core-row": String(ordinal) } });
    box.append(uiEl("legend", { text: w.core + " " + (old?.core || "—") }));
    const grid = uiEl("div", { class: "routing-core-grid" }); box.append(grid);
    const line = terminalUiSelect([["", w.choose], ...lineChoices], role?.lineId || "", "core.lineId"); line.disabled = !!old;
    const core = terminalUiInput(old?.core, "core.name", { placeholder: w.unknownCore, ...(!old ? { required: "" } : {}) });
    const known = Object.hasOwn(strings.routingConnections.contacts, old?.function || ""), purpose = terminalUiSelect([["", w.choose], ...Object.entries(strings.routingConnections.contacts), ["__custom__", w.customPurpose]], old ? known ? old.function : "__custom__" : "", "core.function");
    const custom = terminalUiInput(known ? "" : old?.function, "core.customFunction"); const customField = uiField(w.customPurpose, custom);
    const refreshPurpose = () => { customField.hidden = purpose.value !== "__custom__"; }; purpose.addEventListener("change", refreshPurpose); refreshPurpose();
    grid.append(uiField(w.line, line), uiField(w.core, core), uiField(w.purpose, purpose), customField);
    const ends = {}; const disconnects = new Set();
    for (const side of ["from", "to"]) {
      const node = project.routingNodes?.find(node => node.id === cable[side].nodeId), ports = node?.ports || [], chosen = old?.[side]?.portId || (role?.coreMap?.length ? role.coreMap[0][side]?.portId : ports.length === 1 ? ports[0].id : "");
      const port = terminalUiSelect([["", w.choose], ...ports.map(port => [port.id, port.label || port.id])], chosen, "core." + side + ".port");
      const listId = "routing-core-signals-" + session + "-" + ordinal + "-" + side, signal = terminalUiInput(old?.[side]?.signal, "core." + side + ".signal", { list: listId });
      const list = uiEl("datalist", { attrs: { id: listId } });
      const update = () => list.replaceChildren(...(ports.find(row => row.id === port.value)?.signals || []).map(row => uiEl("option", { value: row.signal, text: terminalUiPurpose(row.purpose) })));
      port.addEventListener("change", update); update();
      const sideBox = uiEl("div", { class: "routing-core-end" }, [uiField(w[side] + " · " + (node?.label || w.missing), port), uiField(w.signal, signal), list]);
      const button = uiButton(side === "from" ? w.disconnectFrom : w.disconnectTo, { attrs: { "data-routing-core-disconnect": side, "aria-pressed": "false" }, on: { click: () => { if (disconnects.has(side)) disconnects.delete(side); else disconnects.add(side); button.textContent = disconnects.has(side) ? w.undoDisconnect : side === "from" ? w.disconnectFrom : w.disconnectTo; button.setAttribute("aria-pressed", String(disconnects.has(side))); signal.disabled = port.disabled = disconnects.has(side); pending.hidden = !disconnects.size; } } });
      button.disabled = !old; sideBox.append(button); grid.append(sideBox); ends[side] = { port, signal, declare: false }; signal.addEventListener("input", () => { ends[side].declare = true; });
    }
    const pending = uiEl("p", { class: "routing-terminal-hint", text: w.pendingDisconnect }); pending.hidden = true; box.append(pending);
    let removed = false;
    const remove = uiButton(w.removeAssignment, { attrs: { "data-routing-core-remove": String(ordinal), "aria-pressed": "false" }, on: { click: () => { removed = !removed; core.required = !old && !removed; grid.hidden = removed; pending.hidden = removed || !disconnects.size; remove.textContent = removed ? w.restoreAssignment : w.removeAssignment; remove.setAttribute("aria-pressed", String(removed)); } } }); box.append(remove); rows.append(box);
    const read = () => ({ lineId: line.value, ...(old ? { coreIndex } : {}), core: core.value, function: purpose.value === "__custom__" ? custom.value : purpose.value, from: { nodeId: cable.from.nodeId, portId: ends.from.port.value, signal: ends.from.signal.value, declare: ends.from.declare }, to: { nodeId: cable.to.nodeId, portId: ends.to.port.value, signal: ends.to.signal.value, declare: ends.to.declare }, remove: removed, disconnectSides: [...disconnects] });
    const initial = routingInputStamp(read());
    controls.push(() => { const row = read(); return old && routingInputStamp(row) === initial ? { lineId: role.lineId, coreIndex, keep: true } : row; });
  }
  for (const role of cable.roles) role.coreMap.forEach((mapping, index) => addRow(role, mapping, index));
  form.append(uiButton(w.addCore, { attrs: { "data-routing-core-add": "" }, on: { click: () => addRow(cable.roles.length === 1 ? cable.roles[0] : null) } }));
  return terminalUiMount(api, { title: w.coresTitle + " · " + cable.label, body: form, kind: "core", read: current => routingCoreBatchPatch(current, { cableId, rows: controls.map(read => read()) }), options });
}


export function routingTerminalDialog(api, nodeId, options = {}) {
  const project = api.getState().project, node = project.routingNodes?.find(node => node.id === nodeId); if (!node || node.kind !== "junction") return;
  const w = terminalUiWords, form = uiEl("form", { class: "routing-terminal-editor", attrs: { "data-routing-terminal-editor": nodeId } }), content = uiEl("div", { class: "routing-terminal-content" });
  form.append(uiEl("p", { class: "routing-terminal-hint", text: w.legacyHint }), content);
  let editing = null; let removeId = null; let label = null; let checkboxes = []; let modal;
  const editable = appAllows("editRouting", api.getState());
  const list = () => {
    editing = null; removeId = null; content.replaceChildren();
    const existing = (project.routingTerminals || []).filter(terminal => terminal.nodeId === nodeId);
    if (!existing.length) content.append(uiEl("p", { text: w.noTerminals }));
    for (const terminal of existing) {
      const row = uiEl("section", { class: "routing-terminal-row", attrs: { "data-routing-terminal-id": terminal.id } });
      row.append(uiEl("h4", { text: terminal.label || w.unnamed }), uiEl("p", { text: terminal.contacts.map(contact => terminalUiContactLabel(project, { nodeId, ...contact })).join("; ") }));
      row.append(uiButton(w.edit, { attrs: { "data-routing-terminal-edit": terminal.id }, on: { click: () => edit(terminal) } }));
      const remove = uiButton(w.remove, { class: "ui-btn ui-btn--danger", attrs: { "data-routing-terminal-delete": terminal.id }, on: { click: () => { removeId = terminal.id; modal.save(); } } }); remove.disabled = !editable; row.append(remove); content.append(row);
    }
    const add = uiButton(w.addTerminal, { attrs: { "data-routing-terminal-add": "" }, on: { click: () => edit({ id: nextIds(project, "routingTerminals", 1).ids[0], nodeId, label: "", contacts: [] }) } }); add.disabled = !editable; content.append(add);
    if (modal?.saveButton) modal.saveButton.disabled = true;
  };
  const edit = terminal => {
    editing = terminal; removeId = null; checkboxes = []; content.replaceChildren();
    label = terminalUiInput(terminal.label, "terminal.label", { required: "" }); label.disabled = !editable;
    content.append(uiEl("h4", { text: terminal.label || w.newTerminal }), uiField(w.label, label));
    const choices = uiEl("fieldset", { class: "routing-terminal-choices" }, [uiEl("legend", { text: w.contacts })]);
    const contacts = (node.ports || []).flatMap(port => (port.signals || []).map(signal => ({ portId: port.id, signal: signal.signal })));
    for (const contact of terminal.contacts) if (!contacts.some(row => row.portId === contact.portId && row.signal === contact.signal)) contacts.push(contact);
    if (!contacts.length) choices.append(uiEl("p", { text: w.noContacts }));
    for (const contact of contacts) {
      const checkbox = uiEl("input", { type: "checkbox", attrs: { "data-routing-terminal-contact": contact.portId + "/" + contact.signal } });
      checkbox.checked = terminal.contacts.some(old => old.portId === contact.portId && old.signal === contact.signal); checkbox.disabled = !editable;
      choices.append(uiEl("label", { class: "routing-terminal-choice" }, [checkbox, uiEl("span", { text: terminalUiContactLabel(project, { nodeId, ...contact }) })])); checkboxes.push({ checkbox, contact });
    }
    content.append(choices, uiButton(w.close, { attrs: { "data-routing-terminal-back": "" }, on: { click: list } })); if (modal?.saveButton) modal.saveButton.disabled = !editable;
  };
  list();
  modal = terminalUiMount(api, { title: w.terminalsTitle + " · " + node.label, body: form, kind: "terminal", read: current => removeId ? { patch: { remove: { routingTerminals: [removeId] } }, problems: [] } : editing ? routingTerminalPatch(current, { ...structuredClone(editing), label: label.value, contacts: checkboxes.filter(row => row.checkbox.checked).map(row => structuredClone(editing.contacts.find(old => old.portId === row.contact.portId && old.signal === row.contact.signal) || row.contact)) }) : null, options });
  modal.saveButton.disabled = true; return modal;
}

export function routingPortSignalsDialog(api, nodeId, portId, options = {}) {
  const project = api.getState().project, node = project.routingNodes?.find(node => node.id === nodeId); if (!node) return;
  const w = terminalUiWords, form = uiEl("form", { class: "routing-terminal-required", attrs: { "data-routing-required-editor": nodeId } }), readers = [];
  form.append(uiEl("p", { class: "routing-terminal-hint", text: w.requiredHint }));
  for (const port of node.ports || []) {
    if (portId && port.id !== portId) continue;
    const fieldset = uiEl("fieldset", { class: "routing-terminal-choices" }, [uiEl("legend", { text: port.label || port.id })]);
    const names = [...new Set([...(port.signals || []).map(row => row.signal), ...(port.requiredSignals || [])])], checks = [];
    if (!names.length) fieldset.append(uiEl("p", { text: w.noContacts }));
    for (const signal of names) {
      const checkbox = uiEl("input", { type: "checkbox", attrs: { "data-routing-required-signal": port.id + "/" + signal } }); checkbox.checked = (port.requiredSignals || []).includes(signal);
      fieldset.append(uiEl("label", { class: "routing-terminal-choice" }, [checkbox, uiEl("span", { text: terminalUiContactLabel(project, { nodeId, portId: port.id, signal }) })])); checks.push({ signal, checkbox });
    }
    readers.push({ port, checks }); form.append(fieldset);
  }
  return terminalUiMount(api, { title: w.requiredTitle + " · " + node.label, body: form, kind: "required", read: () => {
    const changed = new Map();
    for (const { port, checks } of readers) {
      const selected = checks.filter(row => row.checkbox.checked).map(row => row.signal);
      if (JSON.stringify([...selected].sort()) !== JSON.stringify([...(port.requiredSignals || [])].sort())) changed.set(port.id, { ...structuredClone(port), requiredSignals: selected });
    }
    return { patch: changed.size ? { put: { routingNodes: [{ ...structuredClone(node), ports: node.ports.map(port => changed.get(port.id) || structuredClone(port)) }] } } : null, problems: [] };
  }, options });
}

export function routingTraceQuantities(project, trace) {
  const ids = [...new Set([...(trace.cableIds || []), ...(trace.physicalSteps || []).filter(step => step.kind === "cable").map(step => step.cableId)])];
  if (!ids.length) return { rows: [], routeM: null, installedM: null, complete: false };
  const quantities = calculateCableQuantities(buildCalculationInput(project, { cableIds: ids }).input), rows = quantities.cables;
  const total = field => rows.length === ids.length && rows.every(row => Number.isFinite(row[field])) ? rows.reduce((sum, row) => sum + row[field], 0) : null;
  const routeM = total("routeM"), installedM = total("installedM"), complete = trace.status === "complete" && routeM !== null && installedM !== null;
  return { rows, routeM: complete ? routeM : null, installedM: complete ? installedM : null, complete };
}
function terminalUiLineMarks(project, line) {
  const ends = [...(line.members || []), ...(project.routingCables || []).flatMap(cable => cable.roles.filter(role => role.lineId === line.id).flatMap(role => role.coreMap?.length ? role.coreMap.flatMap(core => [core.from, core.to]) : [cable.from, cable.to]))];
  const assigned = line.settings?.powerGroup?.consumerMarkIds;
  const sourceMarkId = project.routingNodes?.find(node => node.id === line.source?.nodeId)?.host?.markId;
  const memberMarks = new Set((line.members || []).map(end => project.routingNodes?.find(node => node.id === end.nodeId)?.host?.markId));
  return [...new Set((assigned?.length ? assigned : ends.map(end => project.routingNodes?.find(node => node.id === end?.nodeId)?.host?.markId)).filter(id => id && (id !== sourceMarkId || memberMarks.has(id)) && project.marks?.some(mark => mark.id === id)))];
}
export function routingTraceLinesForMark(project,markId){
  return (project.routingLines||[]).filter(line=>terminalUiLineMarks(project,line).includes(markId));
}
export function routingTraceDialog(api, options = {}) {
  const w = terminalUiWords, body = uiEl("div", { class: "routing-trace-editor", attrs: { "data-routing-trace-editor": "" } }), content = uiEl("div"); body.append(content);
  const chosen = { lineId: options.lineId || "", markId: options.markId || "", portId: "", signal: "" }; let modal;
  const number = value => Number.isFinite(value) ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(value) : "—";
  const navigate = (kind, id) => {
    const project = api.getState().project, node = kind === "node" ? project.routingNodes?.find(node => node.id === id) : project.routingNodes?.find(node => node.id === project.routingCables?.find(cable => cable.id === id)?.from.nodeId);
    modal.close(); setScreen("routing"); api.setState({ screen: "routing", mode: "select", routingSelection: { kind, id }, ...(node?.schemeId ? { schemeId: node.schemeId } : {}) });
  };
  function stepsList(project, steps) {
    const list = uiEl("ol", { class: "routing-trace-steps" });
    for (const step of steps) {
      let label, kind, id;
      if (step.kind === "cable") { label = w.cable + " · " + (project.routingCables?.find(cable => cable.id === step.cableId)?.label || w.missing) + (step.core ? " · " + w.core + " " + step.core : ""); kind = "cable"; id = step.cableId; }
      else if (step.kind === "terminal") { label = w.terminal + " · " + (project.routingTerminals?.find(terminal => terminal.id === step.terminalId)?.label || w.unnamed); kind = "node"; id = step.nodeId; }
      else { label = w.contact + " · " + terminalUiContactLabel(project, step.contact); kind = "node"; id = step.contact?.nodeId; }
      const row = uiEl("li", {}, [uiEl("span", { text: label })]);
      if (id) row.append(uiButton(w.show, { attrs: { ["data-routing-trace-show-" + kind]: id }, on: { click: () => navigate(kind, id) } }));
      list.append(row);
    }
    return list;
  }
  function render() {
    const project = api.getState().project; const allLines = project.routingLines || [];
    content.replaceChildren();
    const lines = options.markId ? routingTraceLinesForMark(project,options.markId) : allLines;
    if (!chosen.lineId && options.markId && lines.length === 1) chosen.lineId = lines[0].id;
    const line = lines.find(line => line.id === chosen.lineId), fields = uiEl("div", { class: "routing-trace-fields" });
    const linePick = terminalUiSelect([["", w.choose], ...lines.map(line => [line.id, line.label])], chosen.lineId, "trace.line");
    linePick.addEventListener("change", () => { chosen.lineId = linePick.value; if (!options.markId) chosen.markId = ""; chosen.portId = chosen.signal = ""; render(); });
    fields.append(uiField(w.line, linePick));
    const markIds = line ? terminalUiLineMarks(project, line) : options.markId ? [options.markId] : [];
    const markPick = terminalUiSelect([["", w.choose], ...markIds.map(id => [id, labelOf(project, id) || id])], chosen.markId, "trace.consumer");
    markPick.addEventListener("change", () => { chosen.markId = markPick.value; chosen.portId = chosen.signal = ""; render(); }); fields.append(uiField(w.consumer, markPick)); content.append(fields);
    if (!line || !chosen.markId || !markIds.includes(chosen.markId)) { content.append(uiEl("p", { class: "routing-terminal-hint", text: w.selectTrace })); return; }
    let trace = routingTraceToSource(project, { markId: chosen.markId, lineId: line.id, ...(chosen.portId ? { portId: chosen.portId } : {}), ...(chosen.signal ? { signal: chosen.signal } : {}) });
    const portPick = terminalUiSelect([["", w.choose], ...trace.portChoices.map(port => [port.portId, port.label || port.portId])], chosen.portId || trace.selectedPort?.portId || "", "trace.port");
    portPick.addEventListener("change", () => { chosen.portId = portPick.value; chosen.signal = ""; render(); }); fields.append(uiField(w.port, portPick));
    const selected = trace.selectedPort, node = project.routingNodes?.find(node => node.id === selected?.nodeId), port = node?.ports?.find(port => port.id === selected?.portId);
    const signalPick = terminalUiSelect([["", w.allRequired], ...(port?.signals || []).map(signal => [signal.signal, signal.signal + (signal.purpose ? " · " + terminalUiPurpose(signal.purpose) : "")])], chosen.signal, "trace.signal");
    signalPick.disabled = !port; signalPick.addEventListener("change", () => { chosen.signal = signalPick.value; render(); }); fields.append(uiField(w.signal, signalPick));
    content.append(uiEl("p", { text: w.source + ": " + terminalUiContactLabel(project, line.source) }), uiEl("strong", { class: "routing-trace-status", attrs: { "data-routing-trace-status": trace.status }, text: w.statuses[trace.status] }));
    if (trace.conditional) content.append(uiEl("p", { class: "routing-terminal-hint", text: w.conditional }));
    const messages = [...new Set(trace.problems.map(problem => text(problem.messageKey, problem.args)))];
    if (messages.length) content.append(uiEl("ul", { class: "routing-trace-problems" }, messages.map(message => uiEl("li", { text: message }))));
    if (selected) {
      const required = uiButton(w.requiredTitle, { attrs: { "data-routing-trace-required": selected.portId }, on: { click: () => routingPortSignalsDialog(api, selected.nodeId, selected.portId, { onSaved: render }) } }); required.disabled = !appAllows("editRouting", api.getState()); content.append(required);
    }
    for (const conductor of trace.conductors) {
      const section = uiEl("section", { class: "routing-trace-conductor", attrs: { "data-routing-trace-signal": conductor.signal } });
      section.append(uiEl("h4", { text: conductor.signal + " · " + w.statuses[conductor.status] }));
      if (conductor.steps.length) section.append(stepsList(project, conductor.steps)); else section.append(uiEl("p", { text: w.noPath })); content.append(section);
    }
    if (trace.physicalSteps.length) content.append(uiEl("h4", { text: w.physical }), uiEl("p", { class: "routing-terminal-hint", text: w.physicalHint }), stepsList(project, trace.physicalSteps));
    const quantities = routingTraceQuantities(project, trace);
    if (quantities.rows.length) {
      const tbody = uiEl("tbody"), table = uiEl("table", { class: "routing-trace-table" }, [uiEl("thead", {}, [uiEl("tr", {}, [w.cable, w.routeLength, w.installedLength].map(label => uiEl("th", { text: label, attrs: { scope: "col" } })))]), tbody]);
      for (const row of quantities.rows) tbody.append(uiEl("tr", { attrs: { "data-routing-trace-length": row.cableId } }, [uiEl("th", { text: row.label, attrs: { scope: "row" } }), uiEl("td", { text: number(row.routeM) }), uiEl("td", { text: number(row.installedM) })]));
      content.append(uiEl("div", { class: "routing-trace-table-wrap", attrs: { tabindex: "0", role: "region", "aria-label": w.total } }, [table]));
      content.append(uiEl("p", { class: "routing-trace-total", attrs: { "data-routing-trace-total": quantities.complete ? "complete" : "partial" }, text: quantities.complete ? w.total + ": " + w.routeLength + " " + number(quantities.routeM) + "; " + w.installedLength + " " + number(quantities.installedM) : w.incompleteLength }));
    }
  }
  render(); modal = terminalUiMount(api, { title: w.traceTitle, body, kind: "trace" }); return modal;
}
