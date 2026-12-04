import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as toolsPanel from "../src/panels/tools.js";
import { selectionEditDialog } from "../src/panels/selection.js";
import { uiDialogDepth } from "../src/panels/ui.js";
import { strings } from "../src/strings.js";

function typeChangeFixture({ exact = false } = {}) {
  const added = model.addScheme(model.createProject(), { name: "Тест", width: 1000, height: 800 });
  const oldTypeId = added.project.markTypes.find(type => type.code === "В").id;
  const typeId = added.project.markTypes.find(type => type.code === "Р").id;
  let project = model.setTypeDevice(added.project, typeId, { kind: exact ? "switchRelay" : "virtualSwitch" }).project;
  const logic = model.addScenario(project, { kind: "logic", name: "Связь", source: "info = {}" });
  project = logic.project;
  const ids = [], bindings = [];
  for (let at = 0; at < 3; at += 1) {
    const marked = model.addMark(project, { schemeId: added.scheme.id, typeId: oldTypeId, points: [{ x: 0.2 + at * 0.2, y: 0.3 }] });
    const bound = model.addLogicBinding(marked.project, { scenarioId: logic.scenario.id, markId: marked.mark.id, service: 0, active: at === 1, options: { keep: at } });
    project = bound.project; ids.push(marked.mark.id); bindings.push(bound.binding.id);
  }
  return { project, ids, bindings, typeId, schemeId: added.scheme.id };
}

function typeChangeState(box, count = 1) {
  return { project: box.project, schemeId: box.schemeId, screen: "scheme", app: "edit", layout: "desktop", simRunning: false, selectedMarkIds: box.ids.slice(0, count) };
}

function typeChangeDocument() {
  const make = tag => ({
    tagName: tag.toUpperCase(), children: [], parentNode: null, listeners: new Map(), attrs: new Map(), className: "", value: "", style: { setProperty() {} }, dataset: {},
    get classList() { return { contains: name => this.className.split(/\s+/).includes(name), add: name => { this.className += " " + name; }, remove: name => { this.className = this.className.split(/\s+/).filter(item => item !== name).join(" "); } }; },
    append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
    prepend(...nodes) { for (const node of nodes) node.parentNode = this; this.children.unshift(...nodes); },
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
    setAttribute(name, value) { this.attrs.set(name, value); }, getAttribute(name) { return this.attrs.get(name); },
    addEventListener(name, listener) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(listener); },
    removeEventListener(name, listener) { this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener)); },
    fire(name, extra = {}) { return Promise.all([...(this.listeners.get(name) || [])].map(listener => listener({ target: this, preventDefault() {}, ...extra }))); },
    click() { return this.disabled ? Promise.resolve() : this.fire("click"); }, focus() { doc.activeElement = this; },
    checkValidity() { return true; }, reportValidity() { return true; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); this.parentNode = null; },
    querySelector(selector) { return this.all().find(node => selector.split(",").some(part => part.trim().startsWith(".") ? node.classList.contains(part.trim().slice(1)) : node.tagName === part.trim().toUpperCase())) || null; },
    all() { return this.children.flatMap(node => [node, ...node.all()]); },
  });
  const doc = make("document"), host = make("div");
  doc.append(host); doc.createElement = make; doc.createElementNS = (_ns, tag) => make(tag);
  doc.getElementById = id => id === "dialog-host" ? host : null; doc.activeElement = null;
  return doc;
}

async function typeChangeWithDocument(run) {
  const previous = globalThis.document, doc = typeChangeDocument();
  globalThis.document = doc;
  try { await run(doc); }
  finally { while (uiDialogDepth()) await doc.fire("keydown", { key: "Escape" }); globalThis.document = previous; }
}
const typeChangeFlush = () => new Promise(resolve => setImmediate(resolve));
function typeChangeTop(doc) { return doc.all().filter(node => node.classList.contains("modal")).at(-1); }
function typeChangeActions(card) { return card.all().find(node => node.classList.contains("modal__actions")).children; }
function typeChangeChooseRows(card, values) {
  const selects = card.all().filter(node => node.tagName === "SELECT");
  assert.equal(selects.length, values.length);
  selects.forEach((select, at) => { select.value = values[at]; select.fire("change"); });
}
function typeChangeBulkStart(doc, box, api, options = {}) {
  selectionEditDialog(api, options);
  const card = typeChangeTop(doc), select = card.all().find(node => node.tagName === "SELECT");
  select.value = box.typeId; select.fire("change");
  return { card, apply: typeChangeActions(card).at(-1) };
}

for (const choice of ["0", "none", "cancel"]) test("одиночная смена типа ждёт настоящую карту: " + choice, async () => {
  assert.equal(typeof toolsPanel.toolsChangeSelectedType, "function");
  await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture(), state = typeChangeState(box), commits = [], notices = [], before = structuredClone(box.project);
    const pending = toolsPanel.toolsChangeSelectedType({ getState: () => state, notify: (...args) => notices.push(args) }, {
      pickType: async () => ({ typeId: box.typeId }), commit: (...args) => commits.push(args),
    });
    await typeChangeFlush();
    assert.equal(commits.length, 0);
    const card = typeChangeTop(doc), actions = typeChangeActions(card);
    assert.equal(actions.at(-1).disabled, true);
    if (choice === "cancel") await actions[0].click();
    else { typeChangeChooseRows(card, [choice]); await actions.at(-1).click(); }
    assert.equal(await pending, choice !== "cancel");
    assert.equal(commits.length, choice === "cancel" ? 0 : 1);
    if (commits.length) {
      const [old, after, label, options] = commits[0];
      assert.equal(old, box.project); assert.equal(label, strings.history.changeType); assert.deepEqual(options.selection, [box.ids[0]]);
      assert.equal(model.findLogicBinding(after, box.bindings[0]).service, choice === "0" ? 0 : 1);
      assert.equal(model.findLogicBinding(after, box.bindings[0]).active, false);
      assert.deepEqual(model.findLogicBinding(after, box.bindings[0]).options, { keep: 0 });
      assert.deepEqual(after.scenarios, box.project.scenarios);
      assert.deepEqual(model.findMark(after, box.ids[2]), model.findMark(box.project, box.ids[2]));
    }
    assert.deepEqual(box.project, before);
  });
});

test("одиночный picker: отмена, точный сервис и созданный тип в одном commit", async () => {
  assert.equal(typeof toolsPanel.toolsChangeSelectedType, "function");
  const box = typeChangeFixture({ exact: true }), state = typeChangeState(box), commits = [];
  const api = { getState: () => state, notify() {} };
  const commit = (...args) => commits.push(args);
  assert.equal(await toolsPanel.toolsChangeSelectedType(api, { pickType: async () => null, commit }), false);
  assert.equal(await toolsPanel.toolsChangeSelectedType(api, { pickType: async () => ({ typeId: box.typeId }), ask: () => { throw Error("лишнее окно"); }, commit }), true);
  assert.equal(commits.length, 1);
  const added = model.addType(box.project, { code: "ЮЯ", name: "Новый тип", kind: "point", categoryId: model.findType(box.project, box.typeId).categoryId });
  const draft = model.setTypeDevice(added.project, added.type.id, { kind: "virtualSwitch" }).project;
  assert.equal(await toolsPanel.toolsChangeSelectedType(api, {
    pickType: async () => ({ created: true, typeId: added.type.id, project: draft }),
    ask: async rows => rows.map(row => ({ markId: row.markId, from: row.from, to: 0 })), commit,
  }), true);
  assert.equal(commits.length, 2);
  assert.equal(commits[1][0], box.project);
  assert.ok(model.findType(commits[1][1], added.type.id));
  assert.equal(model.findMark(commits[1][1], box.ids[0]).typeId, added.type.id);
});

for (const phase of ["picker", "mapping"]) test("одиночная смена: stale context после " + phase, async () => {
  assert.equal(typeof toolsPanel.toolsChangeSelectedType, "function");
  for (const what of ["project", "selection", "scheme", "screen", "permission", "simulation"]) {
    const box = typeChangeFixture(), state = typeChangeState(box), commits = [];
    function stale() {
      if (what === "project") state.project = { ...state.project, name: "Другой снимок" };
      if (what === "selection") state.selectedMarkIds = [box.ids[1]];
      if (what === "scheme") state.schemeId = "other";
      if (what === "screen") state.screen = "volume";
      if (what === "permission") state.app = "view";
      if (what === "simulation") state.simRunning = true;
    }
    assert.equal(await toolsPanel.toolsChangeSelectedType({ getState: () => state, notify() {} }, {
      pickType: async () => { if (phase === "picker") stale(); return { typeId: box.typeId, created: true, project: box.project }; },
      ask: async rows => { assert.equal(phase, "mapping"); stale(); return rows.map(row => ({ markId: row.markId, from: row.from, to: 0 })); },
      commit: (...args) => commits.push(args),
    }), false, what);
    assert.equal(commits.length, 0, what);
  }
});

test("массовая смена: общая настоящая карта, explicit null, один commit, повторный Apply", async () => {
  await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture(), state = typeChangeState(box, 2), commits = [], before = structuredClone(box.project);
    const { apply } = typeChangeBulkStart(doc, box, { getState: () => state }, { commit: (...args) => commits.push(args) });
    const pending = apply.click();
    await typeChangeFlush();
    assert.equal(uiDialogDepth(), 2);
    assert.equal(commits.length, 0);
    assert.equal(apply.disabled, true);
    await apply.click();
    const map = typeChangeTop(doc), actions = typeChangeActions(map);
    assert.equal(actions.at(-1).disabled, true);
    typeChangeChooseRows(map, ["0", "none"]); await actions.at(-1).click(); await pending;
    assert.equal(uiDialogDepth(), 0);
    assert.equal(commits.length, 1);
    const [old, after, label, options] = commits[0];
    assert.equal(old, box.project); assert.equal(label, strings.selectionEdit.history); assert.deepEqual(options.selection, box.ids.slice(0, 2));
    assert.deepEqual(after.logicBindings.map(binding => binding.service), [0, 1, 0]);
    assert.deepEqual(after.logicBindings.map(binding => binding.active), [false, true, false]);
    assert.deepEqual(after.logicBindings.map(binding => binding.options), [{ keep: 0 }, { keep: 1 }, { keep: 2 }]);
    assert.deepEqual(model.findMark(after, box.ids[2]), model.findMark(box.project, box.ids[2]));
    assert.deepEqual(after.scenarios, box.project.scenarios);
    assert.deepEqual(box.project, before);
  });
});

test("массовая карта: пустой выбор не применим, Cancel возвращает форму без мутации", async () => {
  await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture(), state = typeChangeState(box, 2), commits = [];
    const { card, apply } = typeChangeBulkStart(doc, box, { getState: () => state }, { commit: (...args) => commits.push(args) });
    const pending = apply.click(); await typeChangeFlush();
    assert.equal(uiDialogDepth(), 2);
    const map = typeChangeTop(doc), actions = typeChangeActions(map);
    await actions.at(-1).click(); assert.equal(commits.length, 0); assert.equal(uiDialogDepth(), 2);
    await actions[0].click(); await pending;
    assert.equal(uiDialogDepth(), 1); assert.equal(typeChangeTop(doc), card); assert.equal(apply.disabled, false);
    assert.equal(commits.length, 0); assert.equal(state.project, box.project);
  });
});

test("массовая смена: контекст и закрытие формы во время await запрещают commit", async () => {
  for (const what of ["project", "selection", "scheme", "screen", "permission", "simulation", "closed"]) await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture(), state = typeChangeState(box, 2), commits = [];
    let asked = 0;
    const { apply } = typeChangeBulkStart(doc, box, { getState: () => state }, {
      commit: (...args) => commits.push(args), ask: async rows => {
        asked += 1;
        if (what === "project") state.project = { ...state.project, name: "Другой снимок" };
        if (what === "selection") state.selectedMarkIds = [box.ids[0], box.ids[2]];
        if (what === "scheme") state.schemeId = "other";
        if (what === "screen") state.screen = "volume";
        if (what === "permission") state.app = "view";
        if (what === "simulation") state.simRunning = true;
        if (what === "closed") await doc.fire("keydown", { key: "Escape" });
        return rows.map(row => ({ markId: row.markId, from: row.from, to: 0 }));
      },
    });
    await apply.click(); assert.equal(asked, 1, what); assert.equal(commits.length, 0, what);
  });
});

test("массовая смена с точными сервисами сохраняется без дополнительного окна", async () => {
  await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture({ exact: true }), state = typeChangeState(box, 2), commits = [];
    const { apply } = typeChangeBulkStart(doc, box, { getState: () => state }, {
      commit: (...args) => commits.push(args), ask: () => { throw Error("лишнее окно"); },
    });
    await apply.click(); assert.equal(commits.length, 1); assert.equal(uiDialogDepth(), 0);
    assert.deepEqual(commits[0][1].logicBindings.map(binding => binding.service), [0, 0, 0]);
  });
});


test("массовое расположение без смены профиля сохраняет быстрый путь", async () => {
  await typeChangeWithDocument(async doc => {
    const box = typeChangeFixture(), state = typeChangeState(box, 2), commits = [];
    selectionEditDialog({ getState: () => state }, { commit: (...args) => commits.push(args), ask: () => { throw Error("лишнее окно"); } });
    const card = typeChangeTop(doc), location = card.all().find(node => node.tagName === "INPUT" && node.type === "text");
    location.value = "У двери"; location.fire("change");
    await typeChangeActions(card).at(-1).click();
    assert.equal(commits.length, 1); assert.equal(uiDialogDepth(), 0);
    assert.equal(model.findMark(commits[0][1], box.ids[0]).location, "У двери");
    assert.equal(model.findMark(commits[0][1], box.ids[1]).location, "У двери");
    assert.deepEqual(commits[0][1].logicBindings, box.project.logicBindings);
  });
});
