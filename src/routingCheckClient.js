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

/** Отмена: результат не применяется, поток освобождается. */
export function routingCheckCancel() {
  if (worker) { worker.terminate(); worker = null; }
  cache = null;
}
