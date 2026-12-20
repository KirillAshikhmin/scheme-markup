// Хранение в браузере: IndexedDB своими руками, без единой зависимости.
// База `scheme-markup`, хранилища `projects` (документ объекта), `images`
// (Blob планов) и `settings` (ключ-значение).
//
// Правило файла: потеря хранилища не должна ронять приложение. По file://
// IndexedDB доступен не везде, в приватном окне запись может отказать в любой
// момент — тогда store переходит в память, сообщает о беде подписчикам
// (панель показывает строку и советует выгрузить проект в файл) и продолжает
// работать. Данные сеанса живут в памяти в любом случае.

import { text } from "./strings.js";
import { usedImageIds } from "./model.js";

export const STORE_DB_NAME = "scheme-markup";
export const STORE_DB_VERSION = 1;
export const STORE_NAMES = { projects: "projects", images: "images", settings: "settings" };

// ——— два пространства на один origin (таск 01 просмотра) ———————————————————
//
// Страниц у сервиса две, и обе лежат в одной папке, то есть на одном origin —
// база IndexedDB у них была бы одна. Так нельзя: интегратор, открывший
// просмотр у себя, нашёл бы просмотренные копии в списке своей «Разметки», а
// объект из ссылки — с переписанными идентификаторами — лёг бы туда новым
// объектом. Настройки показа разводятся тем же: они лежат в той же базе.
//
// Поэтому у просмотра своё пространство — своя база с теми же тремя
// хранилищами. Вызывающие о нём не знают: `storeUse` зовётся один раз при
// старте (`app.appUseKind`), и дальше весь остальной API прежний.
export function storeNamespace(kind) {
  return kind === "view" ? STORE_DB_NAME + "-view" : STORE_DB_NAME;
}

let storeDbName = STORE_DB_NAME;

/** Имя базы, в которой сейчас работает хранилище. */
export function storeDatabaseName() {
  return storeDbName;
}

/**
 * Выбрать пространство. Зовётся один раз при старте, до первого обращения к
 * хранилищу; успей база открыться раньше — снимок сбрасывается, и следующее
 * обращение откроет уже своё пространство. Молча оставить открытой чужую базу
 * было бы хуже отказа: объекты просмотра легли бы в список «Разметки».
 */
export function storeUse(kind) {
  const name = storeNamespace(kind);
  if (name === storeDbName) return storeDbName;
  storeDbName = name;
  if (storeDb) {
    try {
      storeDb.onclose = null;
      storeDb.close();
    } catch (error) {
      /* закрытая база закрытой и остаётся */
    }
  }
  storeDb = null;
  storeOpening = null;
  storeModeValue = "unknown";
  storeReported = false;
  storeWriteReported = false;
  // Память сеанса принадлежала прежнему пространству: её записи в новое не едут.
  for (const id of projectPending.keys()) cancelProjectSave(id);
  projectVersions.clear();
  conflictCopies.clear();
  storeMemory.projects.clear();
  storeMemory.images.clear();
  storeMemory.settings.clear();
  storeMemberCache = null;
  return storeDbName;
}
// Ниже этого порога свободного места пользователя предупреждают заранее.
export const STORE_LOW_SPACE_BYTES = 50 * 1024 * 1024;
// Открытие базы иногда не отвечает вовсе (приватное окно, заблокированная
// вкладка): ждём ограниченное время и уходим в память.
export const STORE_OPEN_TIMEOUT_MS = 4000;
// Картинка моложе этого возраста неприкосновенна: её объект мог не успеть
// досохраниться — в этой вкладке (автосохранение отложено) или в соседней,
// открытой на том же хранилище.
export const STORE_IMAGE_GRACE_MS = 5 * 60 * 1000;

const storeMemory = { projects: new Map(), images: new Map(), settings: new Map() };
const storeListeners = new Set();
let storeDb = null;
let storeModeValue = "unknown";
let storeOpening = null;
let storeReported = false;
let storeWriteReported = false;

export function storeMode() {
  return storeModeValue;
}

export function onStoreProblem(listener) {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
}

function reportStoreProblem(kind, error) {
  const problem = { kind, error: error || null };
  for (const listener of [...storeListeners]) {
    try {
      listener(problem);
    } catch (ignored) {
      /* подписчик не должен ломать запись */
    }
  }
}

function newStoreId() {
  return crypto.randomUUID();
}

function idbRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("indexeddb-failed"));
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined" || indexedDB === null) {
      reject(new Error("indexeddb-unavailable"));
      return;
    }
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const timer = setTimeout(() => finish(reject, new Error("indexeddb-timeout")), STORE_OPEN_TIMEOUT_MS);
    let request;
    try {
      request = indexedDB.open(storeDbName, STORE_DB_VERSION);
    } catch (error) {
      clearTimeout(timer);
      finish(reject, error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAMES.projects)) {
        db.createObjectStore(STORE_NAMES.projects, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.images)) {
        db.createObjectStore(STORE_NAMES.images, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_NAMES.settings)) {
        db.createObjectStore(STORE_NAMES.settings, { keyPath: "key" });
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      finish(resolve, request.result);
    };
    request.onerror = () => {
      clearTimeout(timer);
      finish(reject, request.error || new Error("indexeddb-failed"));
    };
    request.onblocked = () => {
      clearTimeout(timer);
      finish(reject, new Error("indexeddb-blocked"));
    };
  });
}

export async function openStore() {
  if (storeModeValue !== "unknown") return storeModeValue;
  if (!storeOpening) {
    storeOpening = openDatabase()
      .then((db) => {
        storeDb = db;
        storeModeValue = "idb";
        db.onclose = () => degradeToMemory(new Error("indexeddb-closed"));
        return storeModeValue;
      })
      .catch((error) => {
        degradeToMemory(error);
        return storeModeValue;
      });
  }
  return storeOpening;
}

function degradeToMemory(error) {
  storeDb = null;
  storeModeValue = "memory";
  if (storeReported) return;
  storeReported = true;
  reportStoreProblem("unavailable", error);
}

// Одна транзакция — одно действие: запись документа объекта атомарна, вкладка,
// закрытая посреди сохранения, оставляет прежнее состояние, а не половину.
async function runTransaction(name, mode, action) {
  await openStore();
  if (storeModeValue !== "idb" || !storeDb) return { ok: false, memory: true };
  try {
    return await new Promise((resolve, reject) => {
      const tx = storeDb.transaction(name, mode);
      let result;
      tx.oncomplete = () => {
        if (mode === "readwrite") storeWriteReported = false;
        resolve({ ok: true, result });
      };
      tx.onerror = () => reject(tx.error || new Error("indexeddb-failed"));
      tx.onabort = () => reject(tx.error || new Error("indexeddb-aborted"));
      Promise.resolve(action(tx.objectStore(Array.isArray(name) ? name[0] : name), tx))
        .then((value) => {
          result = value;
        })
        .catch((error) => {
          try {
            tx.abort();
          } catch (ignored) {
            /* транзакция уже завершилась */
          }
          reject(error);
        });
    });
  } catch (error) {
    // Автосохранение идёт на каждую правку: об отказавшей записи говорим один
    // раз — до тех пор, пока запись снова не пройдёт.
    if (mode === "readwrite" && !storeWriteReported) {
      storeWriteReported = true;
      reportStoreProblem("writeFailed", error);
    }
    return { ok: false, error };
  }
}

// ——— объекты ——————————————————————————————————————————————————————————

/**
 * Сводки объектов, новые сверху. **Чтение, которое не состоялось, отдаёт
 * `null`, а не пустой список** (дефект D75, живой прогон таска 268): «базу
 * прочитали, и она пуста» и «прочитать не вышло» — разные ответы, и путать их
 * нельзя. Отказ, выданный за пустоту, доходит до человека словами «Объектов
 * пока нет» и окном первого запуска поверх целой работы.
 *
 * Тем же правилом живёт `sweepOrphanImages` ниже: по неполному списку нельзя ни
 * показывать, ни удалять. В памяти (`storeMode() === "memory"`) базы нет
 * вовсе, и пустота там — честный ответ, а не отказ.
 */
export async function listProjects() {
  const summaries = new Map();
  const read = await runTransaction(STORE_NAMES.projects, "readonly", (store) => idbRequest(store.getAll()));
  if (!read.ok && storeModeValue === "idb") return null;
  if (read.ok) {
    for (const doc of read.result || []) summaries.set(doc.id, summaryOf(doc));
  }
  for (const doc of storeMemory.projects.values()) summaries.set(doc.id, summaryOf(doc));
  return [...summaries.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

function summaryOf(project) {
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    schemes: (project.schemes || []).length,
    marks: (project.marks || []).length,
  };
}

// Редакция принадлежит записи IndexedDB, не JSON проекта. Старые записи
// без редакции сравниваем целиком до их первой успешной записи.
const projectVersions = new Map();
const savedVersions = new WeakMap();
const projectPending = new Map();
const projectWrites = new Map();
const conflictCopies = new Map();
function projectVersion(row) {
  return row ? row.__storeRevision || JSON.stringify(row) : null;
}

function rememberProject(project, revision) {
  projectVersions.set(project.id,revision);
  savedVersions.set(project,revision);
}

export function projectStored(project) {
  return !!project && savedVersions.has(project) && savedVersions.get(project) === projectVersions.get(project.id);
}

// Между локальной записью и закрытием ZIP другая вкладка могла обновить
// объект. Устаревший снимок не должен занять общее имя файла в папке.
export async function projectRevisionCurrent(project) {
  if (!projectVersions.has(project.id) && !savedVersions.has(project)) return true;
  const read = await runTransaction(STORE_NAMES.projects, "readonly", store => idbRequest(store.get(project.id)));
  if (!read.ok) return Boolean(read.memory);
  const expected = savedVersions.get(project) ?? projectVersions.get(project.id);
  return projectVersion(read.result) === expected;
}

export function cancelProjectSave(id) {
  const item = projectPending.get(id);
  if (item) clearTimeout(item.timer);
  projectPending.delete(id);
}

export function scheduleProjectSave(project, done, delay = 400) {
  cancelProjectSave(project.id);
  if (projectStored(project) && !projectWrites.has(project.id)) return;
  const timer = setTimeout(() => flushProjectSave(project.id),delay);
  projectPending.set(project.id,{timer,project,done});
}

export function flushProjectSave(id) {
  if (!id) return Promise.all([...new Set([...projectPending.keys(), ...projectWrites.keys()])].map(flushProjectSave));
  const pending = projectPending.get(id);
  if (!pending) return projectWrites.get(id) || Promise.resolve();
  cancelProjectSave(id);
  const saving = saveProject(pending.project);
  saving.then(result => pending.done?.(result,pending.project));
  return saving;
}

export function projectSavePending() {
  return projectPending.size > 0 || projectWrites.size > 0;
}

export async function loadProject(id) {
  if (!id) return null;
  await flushProjectSave(id);
  if (storeMemory.projects.has(id)) return storeMemory.projects.get(id);
  const read = await runTransaction(STORE_NAMES.projects, "readonly", store => idbRequest(store.get(id)));
  if (!read.ok || !read.result) return null;
  const {__storeRevision, ...project} = read.result;
  conflictCopies.delete(id);
  rememberProject(project,projectVersion(read.result));
  return project;
}

// Записи одного документа идут последовательно даже при медленном диске.
// Сравнение и запись выполняются внутри одной транзакции на обе коллекции.
function serializeProjectWrite(id, action) {
  const next = (projectWrites.get(id) || Promise.resolve()).then(action);
  projectWrites.set(id,next);
  return next.finally(() => {
    if (projectWrites.get(id) === next) projectWrites.delete(id);
  });
}

export function saveProject(project, options = {}) {
  if (!project?.id) return Promise.resolve({ok:false});
  const id = project.id;
  cancelProjectSave(id);
  return serializeProjectWrite(id, async () => {
    const revision = newStoreId();
    let target = project;
    const pendingImages = [];
    const written = await runTransaction([STORE_NAMES.projects,STORE_NAMES.images],"readwrite",async (store,tx) => {
      const current = await idbRequest(store.get(id));
      if (projectVersion(current) !== (projectVersions.get(id) ?? null)) {
        if (options.replace) return {refused:true};
        // Конкурирующая вкладка может даже удалить исходный объект.
        // Копия получает свой ключ, чтобы общая папка не слила её обратно.
        const fork = conflictCopies.get(id) || {id:newStoreId(),key:newStoreId()};
        target = {...project,...fork,name:text("storage.conflictName",{name:project.name})};
      }
      const images = tx.objectStore(STORE_NAMES.images);
      for (const imageId of usedImageIds(target)) {
        const image = storeMemory.images.get(imageId);
        if (image) {
          await idbRequest(images.put({id:imageId,...image,type:image.blob.type,size:image.blob.size}));
          pendingImages.push(imageId);
        } else if (await idbRequest(images.getKey(imageId)) === undefined) {
          throw new Error("missing-project-image");
        }
      }
      await idbRequest(store.put({...target,__storeRevision:revision}));
      return {id:target.id};
    });
    if (written.ok && written.result?.refused) return {ok:false,conflict:true};
    if (written.ok) {
      for (const imageId of pendingImages) storeMemory.images.delete(imageId);
      storeMemory.projects.delete(id);
      rememberProject(target,revision);
      if (target !== project) conflictCopies.set(id,{id:target.id,key:target.key});
      return {ok:true,mode:"idb",project:target,conflict:target !== project};
    }
    // Не затеняем прежнюю запись неудавшейся заменой.
    if (!options.replace || storeModeValue === "memory") storeMemory.projects.set(id,project);
    return {ok:false,mode:"memory",error:written.error || null};
  });
}

export function deleteProject(id) {
  cancelProjectSave(id);
  return serializeProjectWrite(id,async () => {
    const removed = await runTransaction(STORE_NAMES.projects,"readwrite",async store => {
      const row = await idbRequest(store.get(id));
      if (projectVersion(row) !== (projectVersions.get(id) ?? null)) return false;
      await idbRequest(store.delete(id));
      return true;
    });
    const ok = removed.ok ? removed.result : storeModeValue === "memory";
    if (ok) { storeMemory.projects.delete(id); projectVersions.delete(id); conflictCopies.delete(id); }
    return {ok,conflict:removed.ok && !removed.result};
  });
}

// ——— изображения ——————————————————————————————————————————————————————

// `imageId` задаётся, когда план приехал из чужого файла: в общей папке схема
// ссылается на картинку по идентификатору из файла, и переименовать его —
// значит развести ссылки двух браузеров.
export async function putImage(blob, imageId) {
  const id = typeof imageId === "string" && imageId ? imageId : newStoreId();
  const createdAt = Date.now();
  const written = await runTransaction(STORE_NAMES.images, "readwrite", (store) =>
    idbRequest(store.put({ id, blob, type: blob.type || "", size: blob.size || 0, createdAt })),
  );
  if (!written.ok) storeMemory.images.set(id, { blob, createdAt });
  return id;
}

export async function getImage(id) {
  if (!id) return null;
  if (storeMemory.images.has(id)) return storeMemory.images.get(id).blob;
  const read = await runTransaction(STORE_NAMES.images, "readonly", (store) => idbRequest(store.get(id)));
  return read.ok && read.result ? read.result.blob : null;
}

export async function deleteImage(id) {
  if (!id) return { ok: true };
  storeMemory.images.delete(id);
  const removed = await runTransaction(STORE_NAMES.images, "readwrite", (store) => idbRequest(store.delete(id)));
  return { ok: removed.ok || storeModeValue === "memory" };
}

// ——— уборка ———————————————————————————————————————————————————————————

// Картинки лежат общей кучей на все объекты, поэтому «ничья» — та, на которую
// не ссылается ни один объект. Чистая половина уборки: её и проверяют тесты.
//
// Два правила, оба про «лучше не тронуть, чем потерять план»:
// список объектов пуст или не список — сирот нет вовсе (нечего сверять,
// значит нечего и удалять); картинка моложе `minAgeMs` — не сирота, её объект
// мог ещё не досохраниться, в том числе в соседней вкладке.
export function orphanImageIds(projects, images, options = {}) {
  if (!Array.isArray(projects) || projects.length === 0) return [];
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const minAgeMs = Number.isFinite(options.minAgeMs) ? options.minAgeMs : STORE_IMAGE_GRACE_MS;
  const used = new Set();
  for (const project of projects) {
    for (const id of usedImageIds(project)) used.add(id);
  }
  const orphans = [];
  for (const entry of images || []) {
    const id = typeof entry === "string" ? entry : entry && entry.id;
    if (!id || used.has(id)) continue;
    const createdAt = typeof entry === "string" ? null : entry && entry.createdAt;
    // Без отметки — запись из прежних версий: она заведомо старше сеанса.
    if (Number.isFinite(createdAt) && now - createdAt < minAgeMs) continue;
    orphans.push(id);
  }
  return orphans;
}

// Записи, а не одни ключи: возраст картинки решает, можно ли её трогать.
export async function listImageRecords() {
  const read = await runTransaction(STORE_NAMES.images, "readonly", (store) => idbRequest(store.getAll()));
  if (!read.ok && storeModeValue === "idb") return null;
  const records = (read.result || []).map((item) => ({ id: String(item.id), createdAt: item.createdAt }));
  for (const [id, item] of storeMemory.images) records.push({ id, createdAt: item.createdAt });
  return records;
}

// Список ссылок и удаление читают одну редакцию базы. Запись соседней
// вкладки идёт целиком до или после уборки. При отказе ничего не удаляем.
export async function sweepOrphanImages(extraProjects = []) {
  function candidates(docs, records) {
    if (projectWrites.size) return [];
    const queued = [...projectPending.values()].map(item => item.project);
    const projects = [...docs, ...storeMemory.projects.values(), ...extraProjects, ...queued];
    const local = [...storeMemory.images].map(([id,item]) => ({id,createdAt:item.createdAt}));
    return orphanImageIds(projects, [...records, ...local]);
  }
  const swept = await runTransaction([STORE_NAMES.projects, STORE_NAMES.images], "readwrite", async (projects,tx) => {
    const images = tx.objectStore(STORE_NAMES.images);
    const docs = await idbRequest(projects.getAll());
    const orphans = candidates(docs, await idbRequest(images.getAll()));
    for (const id of orphans) await idbRequest(images.delete(id));
    return orphans;
  });
  if (!swept.ok && !swept.memory) return { removed: 0, skipped: true };
  const removed = swept.ok ? swept.result : candidates([], []);
  for (const id of removed) storeMemory.images.delete(id);
  return { removed: removed.length, skipped: false };
}

// ——— настройки ————————————————————————————————————————————————————————

export async function getSetting(key) {
  if (storeMemory.settings.has(key)) return storeMemory.settings.get(key);
  const read = await runTransaction(STORE_NAMES.settings, "readonly", (store) => idbRequest(store.get(key)));
  return read.ok && read.result ? read.result.value : null;
}

export async function setSetting(key, value) {
  const written = await runTransaction(STORE_NAMES.settings, "readwrite", (store) =>
    idbRequest(store.put({ key, value })),
  );
  if (written.ok) storeMemory.settings.delete(key);
  else storeMemory.settings.set(key, value);
  return { ok: written.ok };
}

// ——— участник ——————————————————————————————————————————————————————————
//
// Кто пишет — этот браузер. Идентификатор нужен автосохранению в общую папку:
// им помечается снимок, и по нему свой файл отличается от файла соседа. Здесь
// он живёт потому, что это свойство браузера, а не объекта: попади он в
// `project.json`, он поехал бы вместе с данными — и два человека, открывшие
// один файл, снова стали бы одним участником.
export const STORE_MEMBER_KEY = "memberId";
// Запасная полка для того же идентификатора. Настройки лежат в IndexedDB, а он
// бывает недоступен (приватное окно, запрет данных сайта) — тогда `setSetting`
// уходит в память, и после перезагрузки идентификатор был бы новым. Для объекта
// это не беда, а для имени файла беда: каждая перезагрузка заводила бы в папке
// пользователя ещё один файл. Одна строка в localStorage дешевле такой беды.
const STORE_MEMBER_BACKUP = "scheme-markup-member";

let storeMemberCache = null;

function readMemberBackup() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return null;
    const saved = localStorage.getItem(STORE_MEMBER_BACKUP);
    return typeof saved === "string" && saved ? saved : null;
  } catch (error) {
    return null;
  }
}

function writeMemberBackup(id) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return;
    localStorage.setItem(STORE_MEMBER_BACKUP, id);
  } catch (error) {
    /* не сохранилось — идентификатор всё равно живёт в настройках */
  }
}

/**
 * Идентификатор этого браузера: заводится один раз при первой надобности и
 * дальше не меняется. Один на все вкладки — две вкладки одного человека над
 * одним объектом это один участник, а не два.
 */
export async function storeMemberId() {
  if (storeMemberCache) return storeMemberCache;
  const saved = await getSetting(STORE_MEMBER_KEY);
  if (typeof saved === "string" && saved) {
    storeMemberCache = saved;
    writeMemberBackup(saved);
    return saved;
  }
  // Настроек нет — но идентификатор мог уцелеть на запасной полке: чистка
  // IndexedDB не должна выдавать давнего участника за нового.
  const id = readMemberBackup() || newStoreId();
  storeMemberCache = id;
  await setSetting(STORE_MEMBER_KEY, id);
  writeMemberBackup(id);
  return id;
}

// Только для тестов: следующий вызов `storeMemberId` снова пойдёт в настройки.
export function storeForgetMember() {
  storeMemberCache = null;
}

// ——— место ————————————————————————————————————————————————————————————

export async function estimateSpace() {
  const empty = { usage: null, quota: null, free: null, low: false };
  if (typeof navigator === "undefined" || !navigator.storage || !navigator.storage.estimate) return empty;
  try {
    const { usage, quota } = await navigator.storage.estimate();
    if (typeof quota !== "number" || typeof usage !== "number") return empty;
    const free = Math.max(0, quota - usage);
    return { usage, quota, free, low: free < STORE_LOW_SPACE_BYTES };
  } catch (error) {
    return empty;
  }
}
