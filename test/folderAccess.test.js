import test from "node:test";
import assert from "node:assert/strict";
import { getState, setState } from "../src/app.js";
import { createProject } from "../src/model.js";
import { getSetting, setSetting } from "../src/store.js";
import { autosaveForget, autosaveRestore, autosaveStatus } from "../src/autosave.js";
import { unpackProject } from "../src/projectFile.js";
import { strings } from "../src/strings.js";
import { uiDialogDepth } from "../src/panels/ui.js";
// Зависимости поднимаются без DOM; ниже монтируется только настоящая панель
// файла через её DOMContentLoaded. Подменены браузерные API, а не обработчики.
import "../src/panels/file.js";

function folderAccessDocument() {
  const make = (tag) => ({
    tagName: tag.toUpperCase(), children: [], parentNode: null, listeners: new Map(), attrs: new Map(),
    className: "", textContent: "", style: {}, dataset: {},
    get classList() {
      const has = (name) => this.className.split(/\s+/).includes(name);
      const toggle = (name, value = !has(name)) => {
        this.className = this.className.split(/\s+/).filter(item => item && item !== name).concat(value ? [name] : []).join(" ");
      };
      return { contains: has, toggle, add: (name) => toggle(name, true), remove: (name) => toggle(name, false) };
    },
    append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
    prepend(...nodes) { for (const node of nodes) node.parentNode = this; this.children.unshift(...nodes); },
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); this.parentNode = null; },
    setAttribute(name, value) { this.attrs.set(name, String(value)); },
    getAttribute(name) { return this.attrs.get(name) || null; },
    addEventListener(name, listener) { if (!this.listeners.has(name)) this.listeners.set(name, []); this.listeners.get(name).push(listener); },
    removeEventListener(name, listener) { this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== listener)); },
    async fire(name, extra = {}) { for (const listener of this.listeners.get(name) || []) await listener({ target: this, preventDefault() {}, ...extra }); },
    click() { return this.fire("click"); },
    focus() { doc.activeElement = this; },
    querySelector(selector) {
      const matches = node => selector.startsWith(".") ? node.classList.contains(selector.slice(1)) : selector.startsWith("#") && node.id === selector.slice(1);
      for (const node of this.children) { if (matches(node)) return node; const found = node.querySelector(selector); if (found) return found; }
      return null;
    },
  });
  const doc = make("document");
  doc.createElement = make;
  doc.createElementNS = (namespace, tag) => make(tag);
  doc.getElementById = id => doc.querySelector("#" + id);
  doc.readyState = "loading";
  for (const id of ["app-header", "dialog-host"]) { const host = make("div"); host.id = id; doc.append(host); }
  return doc;
}

function folderAccessNodes(node) {
  return [node, ...node.children.flatMap(folderAccessNodes)];
}

function folderAccessHandle(permission, request) {
  const files = new Map();
  return {
    kind: "directory", name: "Папка проверки", files,
    queryPermission: async () => permission,
    requestPermission: request || (async () => permission),
    async *values() {},
    async getFileHandle(name) {
      return {
        getFile: async () => files.get(name),
        async createWritable() {
          let written;
          return { async write(blob) { written = blob; }, async close() { written.lastModified = Date.now(); files.set(name, written); } };
        },
      };
    },
  };
}

test("отказ доступа к сохранённой папке оставляет явный путь к повторному выбору", async () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousInterval = globalThis.setInterval;
  const intervals = [];
  const doc = folderAccessDocument();
  const project = createProject({ name: "Проверка доступа" });
  const before = JSON.stringify(project);
  let picked = 0;
  let nextFolder = folderAccessHandle("granted");
  let picking = false;
  globalThis.document = doc;
  setState({ project });
  globalThis.window = { addEventListener() {}, showDirectoryPicker: async () => {
    // Выбор разрешён только внутри явного клика, а не после await разрешения.
    assert.equal(picking, true, "выбор папки потерял пользовательский жест");
    picked += 1;
    return nextFolder;
  } };
  globalThis.setInterval = (...args) => { const timer = previousInterval(...args); timer.unref(); intervals.push(timer); return timer; };
  const buttons = () => folderAccessNodes(doc).filter(node => node.tagName === "BUTTON");
  const button = label => buttons().find(node => (node.getAttribute("aria-label") || node.textContent) === label);
  const closeDialog = async () => { if (uiDialogDepth()) await button(strings.dialog.close).click(); };
  try {
    await setSetting("autosaveFolder", folderAccessHandle("denied"));
    await import("../src/panels/file.js?folder-access-test");
    await doc.fire("DOMContentLoaded");
    await autosaveRestore();

    for (const [permission, request] of [
      ["denied"],
      ["prompt", async () => "denied"],
      ["prompt", async () => { throw new DOMException("Permission revoked", "NotAllowedError"); }],
    ]) {
      await setSetting("autosaveFolder", folderAccessHandle(permission, request));
      await autosaveRestore();
      await button(strings.autosave.allow).click();
      assert.equal(uiDialogDepth(), 1, "отказ разрешения остался молчаливым: окно восстановления не открыто");
      const body = folderAccessNodes(doc).find(node => node.className === "modal__text");
      assert.match(body.textContent, /нет доступа/i);
      assert.equal(picked, 0, "системный выбор открылся без отдельного клика");
      assert.ok(button(strings.autosave.change), "из недоступной папки невозможно выйти");
      assert.equal(nextFolder.files.size, 0);
      await closeDialog();
    }

    await button(strings.autosave.allow).click();
    picking = true;
    const changed = button(strings.autosave.change).click();
    picking = false;
    await changed;
    assert.equal(picked, 1);
    assert.equal(autosaveStatus().permission, "granted");
    assert.equal(uiDialogDepth(), 0);
    assert.equal(nextFolder.files.size, 1, "новая папка не получила снимок сразу после выбора");
    const loaded = await unpackProject([...nextFolder.files.values()][0]);
    assert.deepEqual(loaded.project, project, "записан другой объект");
    assert.equal(await getSetting("autosaveFolder"), nextFolder);
    assert.equal(getState().project, project);
    assert.equal(JSON.stringify(project), before, "включение автосохранения изменило объект");
  } finally {
    await closeDialog();
    await autosaveForget();
    for (const timer of intervals) clearInterval(timer);
    globalThis.setInterval = previousInterval;
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});
