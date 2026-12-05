// Локальное решение по общему пути двух кабелей: диалог и его запись.
//
// Решение — не «разрешение» правила вообще, а имя, способ и границы того, как
// два физических подвода разделены на конкретных участках. Поэтому запись
// привязана к двум кабелям и их участкам, а не к паре систем: соседняя пара
// тех же систем проверяется как прежде.
import { appAllows } from "../app.js";
import { applyRoutingPatch, routingInputStamp } from "../model.js";
import { ROUTING_DECISION_METHODS, routingDecisionStamp } from "../routing/model.js";
import { routingSharedDecisionRuns } from "../routing/geometry.js";
import { canvasCommit } from "../canvas.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiField, uiModal } from "./ui.js";

function routingDecisionChoose(choices, value, name) {
  const input = uiEl("select", { class: "ui-select", attrs: { name } }, choices.map(([id, label]) => uiEl("option", { value: id, text: label })));
  input.value = value ?? "";
  return input;
}

function routingDecisionInput(value, name, type = "text") {
  return uiEl("input", { class: "ui-input", type, value: value ?? "", attrs: { name, ...(type === "number" ? { min: "0", step: "any" } : {}) } });
}

/**
 * Диалог решения. `options.cableIds` — пара кабелей из карточки замечания или
 * из карточки кабеля; `options.decisionId` — перепроверка уже принятого.
 * Возвращает `nearby`-модаль или `null`, если пара не годится.
 */
export function routingDecisionDialog(api, options = {}) {
  const project = api.getState().project;
  const words = strings.routing.decisions;
  const existing = options.decisionId ? (project.routingDecisions || []).find(row => row.id === options.decisionId) : null;
  const cableIds = existing ? existing.cableIds : options.cableIds;
  if (!Array.isArray(cableIds) || cableIds.length !== 2) return null;
  const cables = cableIds.map(id => (project.routingCables || []).find(cable => cable.id === id) || null);
  if (cables.some(cable => !cable)) return null;
  // Границы пересчитываются по текущей геометрии: перепроверка после правки
  // маршрута не тащит в новый отпечаток прежние числа.
  const runs = routingSharedDecisionRuns(project, cableIds[0], cableIds[1]);
  const stamp = routingInputStamp(project);
  const live = !!(existing && routingDecisionStamp(project, existing) === existing.geometryStamp);
  const title = text("routing.decisions.sharedTitle", { a: cables[0].label || "К-" + cables[0].id, b: cables[1].label || "К-" + cables[1].id });
  const form = uiEl("form", { class: "routing-network-form", attrs: { "data-routing-decision": existing?.id || cableIds.join(":") } });
  const error = uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
  form.append(uiEl("p", { text: words.hint }));
  if (!runs.length) form.append(uiEl("p", { class: "routing-note", text: words.noRuns }));
  for (const run of runs) form.append(uiEl("p", { class: "routing-note", text: text("routing.decisions.run", {
    length: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 }).format(run.lengthMm / 1000),
    from: [run.fromMm.x, run.fromMm.y, run.fromMm.z].map(value => Math.round(value)).join(" / "),
    to: [run.toMm.x, run.toMm.y, run.toMm.z].map(value => Math.round(value)).join(" / "),
  }) }));
  const method = routingDecisionChoose(ROUTING_DECISION_METHODS.map(id => [id, words.methods[id]]), existing?.method || "separateConduit", "decisionMethod");
  const separation = routingDecisionInput(existing?.separationMm ?? "", "decisionSeparationMm", "number");
  const author = routingDecisionInput(existing?.author || "", "decisionAuthor");
  const note = routingDecisionInput(existing?.note || "", "decisionNote");
  form.append(uiField(words.method, method), uiField(words.separation, separation), uiField(words.author, author), uiField(words.note, note));
  if (existing) {
    form.append(uiEl("p", { class: "routing-note", text: [words.project + ": " + (existing.project?.at || "—"), words.installation + ": " + (words.installationStates[existing.installation?.status] || "—"), words.equipment + ": " + (words.equipmentStates[existing.equipment?.status] || "—"), words.state + ": " + (words.states[live ? "current" : "stale"])].join(" · ") }));
  }
  form.append(error);
  let closed = false;
  const close = () => { closed = true; modal.close(); };
  const actions = [uiButton(strings.routingNetwork.cancel, { attrs: { "data-decision-cancel": "" }, on: { click: close } })];
  if (existing) actions.push(uiButton(words.delete, { class: "ui-btn ui-btn--danger", attrs: { "data-decision-delete": "" }, on: { click: () => {
    if (closed) return;
    const state = api.getState();
    if (state.project !== project) { error.textContent = strings.routing.problems.stale; return; }
    const result = applyRoutingPatch(project, { remove: { routingDecisions: [existing.id] } });
    if (result.changed) canvasCommit(project, result.project, words.delete);
    close();
  } } }));
  const save = uiButton(existing && !live ? words.reverify : words.save, { class: "ui-btn ui-btn--primary", attrs: { "data-decision-save": "" }, on: { click: () => form.requestSubmit() } });
  actions.push(save);
  const modal = uiModal({ title, body: form, actions, onCancel: close });
  modal.card.classList.add("routing-calculation-modal", "routing-network-modal");
  modal.card.setAttribute("role", "dialog");
  modal.card.setAttribute("aria-label", title);
  modal.card.setAttribute("aria-modal", "true");
  if (!appAllows("editRouting", api.getState())) {
    save.disabled = true;
    for (const control of form.querySelectorAll("input,select,button")) control.disabled = true;
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (closed || !form.reportValidity()) return;
    if (!runs.length) { error.textContent = words.noRuns; return; }
    if (!appAllows("editRouting", api.getState()) || api.getState().project !== project) { error.textContent = strings.routing.problems.stale; return; }
    const at = new Date().toISOString();
    const record = {
      ...(existing ? { id: existing.id } : {}),
      kind: "sharedRoute",
      cableIds: [...cableIds],
      segmentIds: [...new Set(runs.flatMap(run => [run.first, run.second]))],
      method: method.value,
      ...(separation.value === "" ? {} : { separationMm: Number(separation.value) }),
      ...(note.value.trim() ? { note: note.value.trim() } : {}),
      author: author.value.trim(),
      createdAt: existing?.createdAt || at,
      // Три ступени раздельны: проектное решение не подтверждает монтаж и не
      // проверяет совместимость выбранного оборудования.
      project: { status: "accepted", at },
      installation: existing?.installation || { status: "unknown" },
      equipment: existing?.equipment || { status: "unknown" },
      runs,
      geometryStamp: "",
    };
    record.geometryStamp = routingDecisionStamp(project, record);
    const result = applyRoutingPatch(project, { put: { routingDecisions: [record] } }, { expectedStamp: stamp });
    if (result.problems.length) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
    if (result.changed) canvasCommit(project, result.project, words.saved);
    close();
  });
  return modal;
}
