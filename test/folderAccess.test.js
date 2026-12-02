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
  for (const id of ["app-header", "dialog-host", "project-file-tools"]) { const host = make("div"); host.id = id; doc.append(host); }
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

test("восстановление доступа сразу открывает выбор папки и не ждёт старого разрешения", async () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousInterval = globalThis.setInterval;
  const intervals = [];
  const doc = folderAccessDocument();
  const project = createProject({ name: "Проверка доступа" });
  const before = JSON.stringify(project);
  let picked = 0;
  let requested = 0;
  let picking = false;
  let finishPick;
  let nextPick = () => new Promise(resolve => { finishPick = resolve; });
  const staleFolder = folderAccessHandle("prompt", () => {
    requested += 1;
    return new Promise(() => {}); // Браузер не отвечает на старое разрешение.
  });
  const nextFolder = folderAccessHandle("granted");
  globalThis.document = doc;
  setState({ project });
  globalThis.window = { addEventListener() {}, showDirectoryPicker: () => {
    assert.equal(picking, true, "выбор папки потерял пользовательский жест");
    picked += 1;
    return nextPick();
  } };
  globalThis.setInterval = (...args) => { const timer = previousInterval(...args); timer.unref(); intervals.push(timer); return timer; };
  const buttons = () => folderAccessNodes(doc).filter(node => node.tagName === "BUTTON");
  const button = label => buttons().find(node => (node.getAttribute("aria-label") || node.textContent) === label);
  const closeDialog = async () => { if (uiDialogDepth()) await button(strings.dialog.close).click(); };
  const clickToPick = node => {
    picking = true;
    const result = node.click();
    picking = false;
    return result;
  };
  try {
    await setSetting("autosaveFolder", staleFolder);
    await import("../src/panels/file.js?folder-access-test");
    await doc.fire("DOMContentLoaded");
    await autosaveRestore();
    const folder = doc.querySelector(".file__folder") || button(strings.autosave.allow);
    const pending = clickToPick(folder);
    assert.equal(picked, 1, "клик ждёт старое разрешение вместо прямого выбора папки");
    assert.equal(requested, 0);
    assert.equal(folder.disabled, true);
    assert.equal(folder.dataset.state, "choosing");
    await clickToPick(folder);
    assert.equal(picked, 1, "повторный клик открыл второе окно");
    finishPick(nextFolder);
    await pending;
    assert.equal(autosaveStatus().permission, "granted");
    assert.equal(uiDialogDepth(), 0);
    assert.equal(folder.disabled, false);
    assert.equal(folder.dataset.state, "saved");
    assert.equal(folder.parentNode.className, "file", "статус спрятан в меню объекта");
    assert.equal(doc.getElementById("project-file-tools").children.filter(node => node.classList.contains("file__folder")).length, 0, "в меню остался дубликат статуса");
    assert.equal(nextFolder.files.size, 1, "новая папка не получила снимок сразу после выбора");
    const loaded = await unpackProject([...nextFolder.files.values()][0]);
    assert.deepEqual(loaded.project, project);
    assert.equal(await getSetting("autosaveFolder"), nextFolder);

    // Отмена смены папки сохраняет действующую настройку и её подтверждение.
    await folder.click();
    assert.equal(uiDialogDepth(), 1);
    nextPick = async () => { throw new DOMException("Cancelled", "AbortError"); };
    await clickToPick(button(strings.autosave.change));
    assert.equal(await getSetting("autosaveFolder"), nextFolder);
    assert.equal(folder.dataset.state, "saved");
    assert.equal(folder.disabled, false);

    // Ошибка выбора не блокирует повторную попытку и не обещает сохранение.
    await setSetting("autosaveFolder", staleFolder);
    await autosaveRestore();
    nextPick = async () => { throw new DOMException("Denied", "NotAllowedError"); };
    await clickToPick(folder);
    assert.equal(folder.dataset.state, "access");
    assert.equal(folder.disabled, false);
    nextPick = async () => nextFolder;
    await clickToPick(folder);
    assert.equal(folder.dataset.state, "saved");
    assert.equal(requested, 0);
    await setSetting("autosaveFolder", staleFolder);
    await autosaveRestore();
    const settings = doc.querySelector(".file__folderSettings");
    assert.ok(settings, "нет настройки для отключения недоступной папки");
    assert.equal(settings.hidden, false);
    await settings.click();
    assert.equal(uiDialogDepth(), 1);
    await button(strings.autosave.off).click();
    assert.equal(autosaveStatus().folder, null);
    assert.equal(folder.dataset.state, "off");
    assert.equal(requested, 0, "отключение запросило доступ");
    // Старая запись A завершается после неудачной записи в B: B не сохранена.
    let finishOldWrite;
    let oldWriteStarted;
    const started = new Promise(resolve => { oldWriteStarted = resolve; });
    const oldFolder = folderAccessHandle("granted");
    const oldFileHandle = oldFolder.getFileHandle.bind(oldFolder);
    oldFolder.getFileHandle = async name => {
      const handle = await oldFileHandle(name);
      const writable = await handle.createWritable();
      return { ...handle, createWritable: async () => ({
        write: blob => writable.write(blob),
        close: async () => { oldWriteStarted(); await new Promise(resolve => { finishOldWrite = resolve; }); await writable.close(); },
      }) };
    };
    nextPick = async () => oldFolder;
    const oldWrite = clickToPick(folder);
    await started;
    const failedFolder = folderAccessHandle("granted");
    failedFolder.getFileHandle = async () => ({ createWritable: async () => ({
      write: async () => {}, close: async () => { throw new Error("disk full"); },
    }) });
    await folder.click();
    nextPick = async () => failedFolder;
    await clickToPick(button(strings.autosave.change));
    assert.equal(folder.dataset.state, "error");
    finishOldWrite();
    await oldWrite;
    assert.equal(failedFolder.files.size, 0);
    assert.equal(folder.dataset.state, "error", "старая папка подтвердила новую, в которую запись не удалась");
    assert.match(autosaveStatus().error?.message || "", /disk full/);
    assert.equal(getState().project, project);
    assert.equal(JSON.stringify(project), before, "настройка папки изменила объект");
  } finally {
    await closeDialog();
    await autosaveForget();
    for (const timer of intervals) clearInterval(timer);
    globalThis.setInterval = previousInterval;
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }
});
