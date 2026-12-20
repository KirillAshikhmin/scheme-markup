// Проверка и выдача выполняются в независимых экземплярах Worker.
// Та же функция обслуживает явный локальный расчёт при работе с диска.
import { buildRoutingOutputSnapshot } from "./presentation.js";
import { validateRouting } from "./checks.js";
import { createRoutingCheckSession } from "../projectChecks.js";

import { viewLinkPack } from "../viewLink.js";
import { brotliCompress } from "../brotliCodec.js";

export function routingSnapshotWork(data, compress = brotliCompress) {
  if (data.kind === "link") {
    return viewLinkPack(data.project, {...data.options, compress})
      .then(({text,stats}) => ({packed:{text,stats}}));
  }
  if (data.kind === "reports") {
    const session = createRoutingCheckSession();
    const reports = session.run(data.project);
    // validateRouting для той же редакции уже посчитан при создании отчётов.
    return { reports, states: session.reportStates(data.project), issues: validateRouting(data.project) };
  }
  return { snapshot: buildRoutingOutputSnapshot(data.project, data.options || {}) };
}

export function routingSnapshotWorkerMain(scope, compress = brotliCompress) {
  scope.onmessage = async event => {
    const data = event?.data;
    if (!data || typeof data.token !== "number" || !data.project) return;
    const reply = { token: data.token, kind: data.kind === "link" || data.kind === "reports" ? data.kind : "snapshot" };
    try {
      const result = routingSnapshotWork(data, compress);
      scope.postMessage({ ...reply, ...(data.kind === "link" ? await result : result) });
    } catch (error) {
      scope.postMessage({ ...reply, error: String(error?.message || error) });
    }
  };
}
