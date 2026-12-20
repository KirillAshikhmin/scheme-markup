import { routingWorkspaceChecks } from "./projectChecks.js";
import { routingFreezeOutput } from "./routing/presentation.js";

// Независимые задания. Проверка не ждёт выгрузку, два подписчика на
// один ключ ждут один и тот же ответ. Заменённое задание тоже завершает
// ожидание подписчиков, но его ответ уже не меняет ни кэш, ни интерфейс.
let routingTaskSequence = 0;
function routingWorkerTask(file, kind, read) {
  let slot = null;
  let broken = false;
  function notify(job, result) {
    for (const callback of job.callbacks.splice(0)) {
      try { callback(result); }
      catch (error) { queueMicrotask(() => { throw error; }); }
    }
  }
  function stop(job) {
    job.worker?.terminate();
    job.worker = null;
  }
  function cancel(token) {
    const job = slot;
    if (!job || token != null && job.token !== token) return;
    slot = null;
    stop(job);
    notify(job, { cancelled: true });
  }
  function matches(project, key) {
    return slot && slot.project === project && slot.key === key;
  }
  function request(project, key, payload, callback, fallback) {
    if (!project) { callback({ error: "project" }); return null; }
    if (matches(project, key)) {
      const job = slot;
      if (job.result) callback(job.result);
      else job.callbacks.push(callback);
      return job.token;
    }
    const previous = slot;
    const job = { project, key, callbacks: [callback], token: ++routingTaskSequence };
    slot = job;
    if (previous) { stop(previous); notify(previous, { cancelled: true }); }
    if (slot !== job) return null;
    const message = { token: job.token, ...(kind ? { kind } : {}), project, ...payload };
    function finish(result) {
      if (slot !== job) return;
      stop(job);
      if (result.error || result.cancelled) slot = null;
      else job.result = result;
      notify(job, result);
    }
    async function fail() {
      if (slot !== job || job.result || job.failed) return;
      job.failed = true;
      stop(job);
      broken = true;
      if (!fallback) { finish({ error: "worker" }); return; }
      try { finish(await fallback(message, () => slot === job)); }
      catch (error) { finish({ error: String(error?.message || error) }); }
    }
    try {
      const worker = job.worker = new globalThis.Worker(file);
      worker.onmessage = event => {
        const data = event?.data;
        if (slot !== job || job.worker !== worker || data?.token !== job.token || data.kind !== kind) return;
        if (data.error) { fail(); return; }
        broken = false;
        finish(read(data));
      };
      worker.onerror = worker.onmessageerror = fail;
      worker.postMessage(message);
    } catch { fail(); }
    return job.token;
  }
  return {
    request, cancel, broken: () => broken,
    cached: (project, key) => matches(project, key) ? slot.result : null,
    invalidate(project) { if (slot?.project.id === project.id) cancel(); },
  };
}

const routingIssuesTask = routingWorkerTask("routing-check-worker.js", undefined, data => ({
  issues: data.issues || [], validity: data.validity,
}));
const routingReportsTask = routingWorkerTask("routing-snapshot-worker.js", "reports", data => ({
  reports: routingFreezeOutput(data.reports || []), states: data.states, issues: data.issues,
}));
const routingOutputTask = routingWorkerTask("routing-snapshot-worker.js", "snapshot", data => ({ snapshot: data.snapshot }));

routingWorkspaceChecks.subscribe(project => routingOutputTask.invalidate(project));

// Окно ссылки владеет заданием. Закрытие освобождает и результат сжатия.
export function routingLinkTask() {
  const task = routingWorkerTask("routing-snapshot-worker.js", "link", data => ({packed:data.packed}));
  return {
    cancel: task.cancel,
    pack(project, options, fallback) {
      return new Promise((resolve,reject) => {
        task.request(project, options, {options}, result => {
          if (result.error) reject(new Error(result.error));
          else resolve(result.packed || null);
        }, fallback);
      });
    },
  };
}

export function routingReportsRequest(project, callback, fallback) {
  return routingReportsTask.request(project, "reports", {}, callback, fallback);
}

export function routingCheckBroken() {
  return routingIssuesTask.broken();
}

export function routingCheckCached(project) {
  return routingReportsTask.cached(project, "reports")?.issues || routingIssuesTask.cached(project, "issues")?.issues || null;
}

export function routingCheckRequest(project, geometry, callback) {
  if (!project) { callback({ issues: [] }); return null; }
  const cached = routingCheckCached(project);
  if (cached) { callback({ issues: cached }); return null; }
  const reports = routingWorkspaceChecks.reports(project);
  return routingIssuesTask.request(project, "issues", { geometry: geometry || null, reports }, result => {
    if (result.validity) routingWorkspaceChecks.rememberValidity(project, reports, result.validity);
    callback(result);
  });
}

// В ключ входят все параметры выдачи и сами редакции отчётов. Список
// отчётов может быть заново собран из тех же записей. Сериализовать их
// входные данные для ключа нельзя: там общий граф соседних трасс.
const routingReportKeys = new WeakMap();
let routingReportSequence = 0;
function routingSnapshotKey(options, key) {
  const reports = (options.reports || []).map(report => {
    if (!routingReportKeys.has(report)) routingReportKeys.set(report, ++routingReportSequence);
    return routingReportKeys.get(report);
  });
  return JSON.stringify([key, { ...options, reports }]);
}

export function routingSnapshotRequest(project, options, callback, key = "", fallback) {
  return routingOutputTask.request(project, routingSnapshotKey(options || {}, key), { options: options || {} }, callback, fallback);
}

export function routingSnapshotCached(project, key = "", options = {}) {
  return routingOutputTask.cached(project, routingSnapshotKey(options, key))?.snapshot || null;
}

export function routingSnapshotCancel(token) {
  routingOutputTask.cancel(token);
}

export function routingCheckCancel() {
  routingIssuesTask.cancel();
  routingReportsTask.cancel();
}
