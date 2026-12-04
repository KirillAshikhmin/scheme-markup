import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as settings from "../src/panels/deviceSettings.js";
import * as warnings from "../src/panels/warnings.js";
import { uiDialogDepth } from "../src/panels/ui.js";

function uiServiceHouse() {
  const scheme = model.addScheme(model.createProject(), { name: "Тест", width: 1000, height: 800 });
  const typeId = scheme.project.markTypes.find(type => type.code === "В").id;
  const mark = model.addMark(scheme.project, { schemeId: scheme.scheme.id, typeId, points: [{ x: 0.2, y: 0.2 }] });
  const logic = model.addScenario(mark.project, { kind: "logic", name: "Привязка для проверки", source: "info = {}" });
  const bound = model.addLogicBinding(logic.project, { scenarioId: logic.scenario.id, markId: mark.mark.id, service: 0, active: false, options: { keep: 7 } });
  const before = bound.project;
  const after = model.setMarkDevice(before, mark.mark.id, { kind: "virtualSwitch" }).project;
  return { before, after, markId: mark.mark.id, bindingId: bound.binding.id, scenarioId: logic.scenario.id };
}

for (const decision of ["cancel", "default", "explicit", "unbound"]) test("смена профиля: " + decision + ", один commit только после явного выбора", async () => {
  const box = uiServiceHouse(), commits = [];
  const snapshot = structuredClone(box.before);
  const run = settings.commitDeviceServiceChange({ before: box.before, after: box.after, getProject: () => box.before, canEdit: () => true, commit: project => commits.push(project), ask: async changes => {
    assert.equal(commits.length, 0);
    assert.equal(changes.length, 1);
    return decision === "cancel" ? null : decision === "default" ? [] : [{ markId: box.markId, from: 0, to: decision === "explicit" ? 0 : null }];
  } });
  if (decision === "default") await assert.rejects(run, /сопостав/i);
  else assert.equal(await run, decision !== "cancel");
  assert.equal(commits.length, decision === "explicit" || decision === "unbound" ? 1 : 0);
  if (commits.length) {
    const binding = model.findLogicBinding(commits[0], box.bindingId);
    assert.equal(binding.service, decision === "explicit" ? 0 : 1);
    assert.equal(binding.active, false);
    assert.deepEqual(binding.options, { keep: 7 });
  }
  assert.deepEqual(box.before, snapshot);
});

test("после await устаревший проект и отозванное право не сохраняют черновик", async () => {
  for (const stale of [true, false]) {
    const box = uiServiceHouse(), commits = [];
    let current = box.before, editable = true;
    const run = settings.commitDeviceServiceChange({ before: box.before, after: box.after, getProject: () => current, canEdit: () => editable, commit: project => commits.push(project), ask: async () => {
      if (stale) current = { ...current, name: "Изменён" };
      else editable = false;
      return [{ markId: box.markId, from: 0, to: 0 }];
    } });
    if (stale) await assert.rejects(run, /измен/i);
    else assert.equal(await run, false);
    assert.equal(commits.length, 0);
  }
});

test("точные функции не требуют окна сопоставления", async () => {
  const box = uiServiceHouse(), commits = [];
  const after = model.setMarkDevice(box.before, box.markId, { services: [{ type: "Switch", chars: ["On"], perChannel: true }] }).project;
  assert.equal(await settings.commitDeviceServiceChange({ before: box.before, after, getProject: () => box.before, canEdit: () => true, commit: project => commits.push(project), ask: () => { throw new Error("лишнее окно"); } }), true);
  assert.deepEqual(commits, [after]);
});

function serviceMappingDocument() {
  const make = tag => ({
    tagName: tag.toUpperCase(), children: [], parentNode: null, listeners: new Map(), attrs: new Map(), className: "", style: { setProperty() {} }, dataset: {},
    get classList() { return { contains: name => this.className.split(/\s+/).includes(name), add: name => { this.className += " " + name; }, remove: name => { this.className = this.className.split(/\s+/).filter(item => item !== name).join(" "); } }; },
    append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
    setAttribute(name, value) { this.attrs.set(name, value); }, getAttribute(name) { return this.attrs.get(name); },
    addEventListener(name, listener) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(listener); },
    removeEventListener(name, listener) { this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener)); },
    fire(name, extra = {}) { for (const listener of [...(this.listeners.get(name) || [])]) listener({ target: this, preventDefault() {}, ...extra }); },
    click() { if (!this.disabled) this.fire("click"); }, focus() { doc.activeElement = this; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); this.parentNode = null; },
    querySelector(selector) { return this.all().find(node => selector.split(",").some(part => part.trim().startsWith(".") ? node.classList.contains(part.trim().slice(1)) : node.tagName === part.trim().toUpperCase())) || null; },
    all() { return this.children.flatMap(node => [node, ...node.all()]); },
  });
  const doc = make("document"), host = make("div");
  doc.append(host); doc.createElement = make; doc.createElementNS = (ns, tag) => make(tag);
  doc.getElementById = id => id === "dialog-host" ? host : null; doc.activeElement = null;
  return doc;
}

for (const value of ["0", "none", "cancel", "escape"]) test("настоящее окно сопоставления: " + value, async () => {
  const previous = globalThis.document, doc = serviceMappingDocument();
  globalThis.document = doc;
  try {
    const box = uiServiceHouse();
    const pending = settings.openServiceRefMapping(model.serviceRefChanges(box.before, box.after));
    assert.equal(uiDialogDepth(), 1);
    const select = doc.all().find(node => node.tagName === "SELECT");
    const buttons = doc.all().filter(node => node.tagName === "BUTTON");
    const apply = buttons.at(-1), cancel = buttons[0];
    assert.equal(select.value, "");
    assert.equal(apply.disabled, true);
    if (value === "escape") doc.fire("keydown", { key: "Escape" });
    else if (value === "cancel") cancel.click();
    else { select.value = value; select.fire("change"); assert.equal(apply.disabled, false); apply.click(); }
    assert.deepEqual(await pending, value === "escape" || value === "cancel" ? null : [{ markId: box.markId, from: 0, to: value === "none" ? null : 0 }]);
    assert.equal(uiDialogDepth(), 0);
  } finally {
    if (uiDialogDepth()) doc.fire("keydown", { key: "Escape" });
    globalThis.document = previous;
  }
});

test("предупреждение ведёт в форму нужной выключенной привязки; сохранение не включает её", async () => {
  const box = uiServiceHouse(), commits = [];
  const issue = model.validate(box.after).find(item => item.code === "bindingServiceMissing");
  const place = warnings.warningPlace(box.after, issue);
  assert.equal(place.bindingId, box.bindingId);
  assert.equal(place.markId, box.markId);
  assert.equal(place.scenarioId, box.scenarioId);
  assert.equal(warnings.WARNING_TARGETS.bindingServiceMissing, "logicBinding");
  let shown = null;
  const state = { project: box.after, app: "edit", layout: "desktop" };
  assert.equal(await warnings.warningEditBinding({ getState: () => state }, place, { ask: async (project, bindingId) => { shown = bindingId; assert.equal(project, box.after); return { service: 0 }; }, commit: project => commits.push(project) }), true);
  assert.equal(shown, box.bindingId);
  assert.equal(commits.length, 1);
  assert.equal(model.findLogicBinding(commits[0], box.bindingId).active, false);
  assert.deepEqual(model.findLogicBinding(commits[0], box.bindingId).options, { keep: 7 });
});

test("форма нужной привязки не подставляет индекс и отменяется без записи", async () => {
  const previous = globalThis.document, doc = serviceMappingDocument();
  globalThis.document = doc;
  try {
    const box = uiServiceHouse();
    const pending = settings.openLogicBindingServiceWindow(box.after, box.bindingId);
    const select = doc.all().find(node => node.tagName === "SELECT");
    assert.equal(select.value, "");
    assert.ok(doc.all().some(node => String(node.textContent).includes("Привязка для проверки")));
    doc.fire("keydown", { key: "Escape" });
    assert.equal(await pending, null);
  } finally {
    if (uiDialogDepth()) doc.fire("keydown", { key: "Escape" });
    globalThis.document = previous;
  }
});
