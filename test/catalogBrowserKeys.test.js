import test from "node:test";
import assert from "node:assert/strict";
import { createCatalogBrowser } from "../src/panels/typePicker.js";
import { createProject, addCategory, addType } from "../src/model.js";
import { openTypesDictionary } from "../src/panels/types.js";
import { uiDialogDepth, uiEl, uiPickCard } from "../src/panels/ui.js";

// Узкая DOM-оснастка для настоящей цепочки production handlers: кнопка →
// контейнер → uiModal/document. Путь события фиксируется до возможного redraw.
function pickerKeyboardDocument() {
  const makeNode = (tag) => ({
    tagName: tag.toUpperCase(), children: [], parentNode: null, listeners: new Map(), attrs: new Map(), className: "",
    style: { setProperty() {} }, dataset: {},
    get classList() { return {
      contains: (name) => this.className.split(/\s+/).includes(name),
      add: (name) => { this.className += " " + name; },
      remove: (name) => { this.className = this.className.split(/\s+/).filter((item) => item !== name).join(" "); },
    }; },
    append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
    replaceChildren(...nodes) { for (const node of this.children) node.parentNode = null; this.children = []; this.append(...nodes); },
    setAttribute(name, value) { this.attrs.set(name, value); },
    getAttribute(name) { return this.attrs.get(name); },
    addEventListener(name, listener) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(listener); },
    removeEventListener(name, listener) { this.listeners.set(name, (this.listeners.get(name) || []).filter((item) => item !== listener)); },
    click() { if (!this.disabled) for (const listener of this.listeners.get("click") || []) listener({ target: this }); },
    focus() { doc.activeElement = this; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((node) => node !== this); this.parentNode = null; },
    querySelector(selector) {
      const matches = (node) => selector.startsWith(".") && node.classList.contains(selector.slice(1));
      for (const child of this.children) { if (matches(child)) return child; const found = child.querySelector(selector); if (found) return found; }
      return null;
    },
  });
  const doc = makeNode("document");
  const host = makeNode("div");
  doc.append(host);
  doc.createElement = makeNode;
  doc.createElementNS = (namespace, tag) => makeNode(tag);
  doc.getElementById = (id) => id === "dialog-host" ? host : null;
  doc.activeElement = null;
  return {
    document: doc,
    enter(target) {
      const path = [];
      for (let node = target; node; node = node.parentNode) path.push(node);
      const event = { key: "Enter", target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
      for (const node of path) for (const listener of [...(node.listeners.get("keydown") || [])]) listener(event);
      return event;
    },
  };
}

for (const kind of ["quickPick", "favorite"]) {
  test("Enter на " + kind + " выполняет действие и не всплывает в Отмену uiModal", async () => {
    const previousDocument = globalThis.document;
    const dom = pickerKeyboardDocument();
    globalThis.document = dom.document;
    let modal;
    try {
      let cancelled = 0;
      const picked = [];
      const browser = createCatalogBrowser({ catalog: "keys-" + kind, onPick: (id) => picked.push(id) });
      browser.setEntries([{ id: "lamp", name: "Светильник" }], "");
      browser.remember("lamp");
      const favorite = browser.favorite("lamp");
      const body = uiEl("div", {}, [browser.quick, favorite]);
      modal = uiPickCard({ body, cancel: () => { cancelled += 1; modal.close(); } });
      const target = kind === "quickPick" ? browser.quick.querySelector(".catalogBrowser__quickPick") : favorite;
      assert.ok(target);
      const event = dom.enter(target);
      assert.equal(cancelled, 0, "Enter дошёл до primary=Отмена");
      assert.equal(event.defaultPrevented, true);
      assert.equal(uiDialogDepth(), 1);
      if (kind === "quickPick") assert.deepEqual(picked, ["lamp"]);
      else {
        assert.deepEqual(picked, []);
        assert.equal(favorite.getAttribute("aria-pressed"), "true");
      }
    } finally {
      // Завершаем async load settings даже при RED, до освобождения document.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (modal) modal.close();
      globalThis.document = previousDocument;
    }
  });
}


for (const kind of ["category", "type"]) {
  test("Enter открывает и закрывает редактор " + kind + " без primary Закрыть справочника", () => {
    const previousDocument = globalThis.document;
    const dom = pickerKeyboardDocument();
    globalThis.document = dom.document;
    let dictionary;
    try {
      const category = addCategory(createProject({ categories: [], markTypes: [] }), { name: "Свет", color: "#1F6FEB", shape: "circle", lineStyle: "solid" });
      const project = addType(category.project, { categoryId: category.category.id, code: "Т", name: "Светильник" }).project;
      dictionary = openTypesDictionary({ getState: () => ({ project }), subscribe: () => () => {} });
      const host = dom.document.getElementById("dialog-host");
      const find = (node, match) => match(node) ? node : node.children.map((child) => find(child, match)).find(Boolean);
      // У fake DOM textContent — обычное свойство; подпись позволяет выбрать
      // нужную строку, а не первую кнопку из справочника.
      const browse = find(host, (node) => node.classList.contains("dict__browse") && node.children.some((child) =>
        child.children.some((item) => item.textContent === (kind === "category" ? "Свет" : "Т — Светильник"))));
      assert.ok(browse);
      const edit = browse.children.at(-1);
      const open = dom.enter(edit);
      assert.equal(uiDialogDepth(), 1, "Enter закрыл справочник вместо открытия редактора");
      assert.equal(open.defaultPrevented, true);
      const done = find(host, (node) => node.tagName === "BUTTON" && node.textContent === "Готово");
      assert.ok(done);
      const close = dom.enter(done);
      assert.equal(uiDialogDepth(), 1, "Enter закрыл справочник вместо возврата к просмотру");
      assert.equal(close.defaultPrevented, true);
      assert.equal(find(host, (node) => node.tagName === "BUTTON" && node.textContent === "Готово"), undefined);
    } finally {
      if (dictionary) dictionary.close();
      globalThis.document = previousDocument;
    }
  });
}
