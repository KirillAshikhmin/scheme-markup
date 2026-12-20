// Проверка и выдача выполняются в независимых экземплярах Worker.
// Та же функция обслуживает явный локальный расчёт при работе с диска.
import { buildRoutingOutputSnapshot } from "./presentation.js";
import { validateRouting } from "./checks.js";
import { createRoutingCheckSession } from "../projectChecks.js";

export function routingSnapshotWork(data) {
  if (data.kind === "reports") {
    const session = createRoutingCheckSession();
    const reports = session.run(data.project);
    // validateRouting для той же редакции уже посчитан при создании отчётов.
    return { reports, states: session.reportStates(data.project), issues: validateRouting(data.project) };
  }
  return { snapshot: buildRoutingOutputSnapshot(data.project, data.options || {}) };
}

export function routingSnapshotWorkerMain(scope) {
  scope.onmessage = event => {
    const data = event?.data;
    if (!data || typeof data.token !== "number" || !data.project) return;
    const reply = { token: data.token, kind: data.kind === "reports" ? "reports" : "snapshot" };
    try {
      scope.postMessage({ ...reply, ...routingSnapshotWork(data) });
    } catch (error) {
      scope.postMessage({ ...reply, error: String(error?.message || error) });
    }
  };
}
