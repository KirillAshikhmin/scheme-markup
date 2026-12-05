// Один поток проверки трасс на страницу. Кабельная панель и счётчик
// предупреждений спрашивают у него один и тот же проект: повторный расчёт той
// же редакции переиспользует готовый ответ или ждёт текущий.
//
// Поток получает проект один раз; ответ несёт номер запроса. Новая редакция
// отменяет прежний расчёт, а запоздавший ответ не применяется.
let worker = null;
let broken = false;
let seq = 0;
let cache = null;
// Снимок выдачи — своя нить на том же файле: проверка и ведомости не ждут
// друг друга, а долгий снимок не задерживает замечания.
let snapshotWorker = null;
let snapshotBroken = false;
let snapshotCache = null;
// Отчёты проверок («Проверить») считаются тем же тяжёлым графом: своя нить.
let reportsWorker = null;
let reportsBroken = false;
let reportsCache = null;

function fail() {
  broken = true;
  worker = null;
  if (cache && !cache.done) {
    const callbacks = cache.callbacks.slice();
    cache.callbacks = [];
    for (const callback of callbacks) callback({ error: "worker" });
  }
  cache = null;
}

function ensure() {
  if (broken) return null;
  if (worker) return worker;
  try {
    const WorkerClass = globalThis.Worker;
    if (typeof WorkerClass !== "function") return null;
    worker = new WorkerClass("routing-check-worker.js");
    worker.onmessage = event => {
      const data = event && event.data;
      if (!data || !cache || data.token !== cache.token) return;
      if (data.error) { fail(); return; }
      cache.done = true;
      cache.issues = data.issues || [];
      const callbacks = cache.callbacks.slice();
      cache.callbacks = [];
      for (const callback of callbacks) callback({ issues: cache.issues });
    };
    worker.onerror = fail;
    return worker;
  } catch {
    broken = true;
    worker = null;
    return null;
  }
}

function failSnapshot() {
  snapshotBroken = true;
  snapshotWorker = null;
  if (snapshotCache && !snapshotCache.done) {
    const callbacks = snapshotCache.callbacks.slice();
    snapshotCache.callbacks = [];
    for (const callback of callbacks) callback({ error: "worker" });
  }
  snapshotCache = null;
}

function ensureSnapshot() {
  if (snapshotBroken) return null;
  if (snapshotWorker) return snapshotWorker;
  try {
    const WorkerClass = globalThis.Worker;
    if (typeof WorkerClass !== "function") return null;
    snapshotWorker = new WorkerClass("routing-snapshot-worker.js");
    snapshotWorker.onmessage = event => {
      const data = event && event.data;
      if (!data || data.kind !== "snapshot" || !snapshotCache || data.token !== snapshotCache.token) return;
      if (data.error) { failSnapshot(); return; }
      snapshotCache.done = true;
      snapshotCache.snapshot = data.snapshot;
      const callbacks = snapshotCache.callbacks.slice();
      snapshotCache.callbacks = [];
      for (const callback of callbacks) callback({ snapshot: snapshotCache.snapshot });
    };
    snapshotWorker.onerror = failSnapshot;
    return snapshotWorker;
  } catch {
    snapshotBroken = true;
    snapshotWorker = null;
    return null;
  }
}

function failReports() {
  reportsBroken = true;
  reportsWorker = null;
  if (reportsCache && !reportsCache.done) {
    const callbacks = reportsCache.callbacks.slice();
    reportsCache.callbacks = [];
    for (const callback of callbacks) callback({ error: "worker" });
  }
  reportsCache = null;
}

function ensureReports() {
  if (reportsBroken) return null;
  if (reportsWorker) return reportsWorker;
  try {
    const WorkerClass = globalThis.Worker;
    if (typeof WorkerClass !== "function") return null;
    reportsWorker = new WorkerClass("routing-snapshot-worker.js");
    reportsWorker.onmessage = event => {
      const data = event && event.data;
      if (!data || data.kind !== "reports" || !reportsCache || data.token !== reportsCache.token) return;
      if (data.error) { failReports(); return; }
      reportsCache.done = true;
      reportsCache.reports = data.reports || [];
      reportsCache.states = data.states || null;
      const callbacks = reportsCache.callbacks.slice();
      reportsCache.callbacks = [];
      for (const callback of callbacks) callback({ reports: reportsCache.reports, states: reportsCache.states });
    };
    reportsWorker.onerror = failReports;
    return reportsWorker;
  } catch {
    reportsBroken = true;
    reportsWorker = null;
    return null;
  }
}

export function routingReportsRequest(project, callback) {
  if (!project) { callback({ error: "project" }); return null; }
  if (reportsCache && reportsCache.project === project) {
    if (reportsCache.done) { callback({ reports: reportsCache.reports, states: reportsCache.states }); return reportsCache.token; }
    reportsCache.callbacks.push(callback);
    return reportsCache.token;
  }
  if (reportsWorker) { reportsWorker.terminate(); reportsWorker = null; }
  const instance = ensureReports();
  if (!instance) { callback({ error: "worker" }); return null; }
  const token = ++seq;
  reportsCache = { project, token, done: false, reports: null, states: null, callbacks: [callback] };
  instance.postMessage({ token, kind: "reports", project });
  return token;
}

export function routingCheckBroken() {
  return broken;
}

export function routingCheckCached(project) {
  return cache && cache.project === project && cache.done ? cache.issues : null;
}

/** Запросить проверку редакции. `geometry` — уже построенная геометрия плана,
 * если она есть: тогда поток не строит её заново. Ответ приходит один раз
 * каждому подписчику; повторный запрос той же редакции ждёт текущий или берёт
 * готовый. */
export function routingCheckRequest(project, geometry, callback) {
  if (!project) { callback({ issues: [] }); return null; }
  if (cache && cache.project === project) {
    if (cache.done) { callback({ issues: cache.issues }); return cache.token; }
    cache.callbacks.push(callback);
    return cache.token;
  }
  // Другая редакция: старый расчёт не нужен, поток перезапускается.
  if (worker) { worker.terminate(); worker = null; }
  const instance = ensure();
  if (!instance) { callback({ error: "worker" }); return null; }
  const token = ++seq;
  cache = { project, token, done: false, issues: null, callbacks: [callback] };
  instance.postMessage({ token, project, geometry: geometry || null });
  return token;
}

/** Снимок выдачи по редакции. Ответ один раз каждому подписчику; повторный
 * запрос той же редакции ждёт текущий или берёт готовый. */
export function routingSnapshotRequest(project, options, callback, key = "") {
  if (!project) { callback({ error: "project" }); return null; }
  if (snapshotCache && snapshotCache.project === project && snapshotCache.key === key) {
    if (snapshotCache.done) { callback({ snapshot: snapshotCache.snapshot }); return snapshotCache.token; }
    snapshotCache.callbacks.push(callback);
    return snapshotCache.token;
  }
  if (snapshotWorker) { snapshotWorker.terminate(); snapshotWorker = null; }
  const instance = ensureSnapshot();
  if (!instance) { callback({ error: "worker" }); return null; }
  const token = ++seq;
  snapshotCache = { project, key, token, done: false, snapshot: null, callbacks: [callback] };
  instance.postMessage({ token, kind: "snapshot", project, options: options || {} });
  return token;
}

export function routingSnapshotCached(project, key = "") {
  return snapshotCache && snapshotCache.project === project && snapshotCache.key === key && snapshotCache.done ? snapshotCache.snapshot : null;
}

/** Отмена снимка: результат не применяется, поток освобождается. */
export function routingSnapshotCancel() {
  if (snapshotWorker) { snapshotWorker.terminate(); snapshotWorker = null; }
  snapshotCache = null;
}

/** Отмена: результат не применяется, поток освобождается. */
export function routingCheckCancel() {
  if (worker) { worker.terminate(); worker = null; }
  cache = null;
}
