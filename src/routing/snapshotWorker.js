// Вход потока снимка выдачи: «Сколько кабеля» и «Журнал» считают пути,
// ведомости и раскладку секундами. Считать их на главной нити — значит
// заморозить окно вместе с заставкой ожидания; поток оставляет интерфейс
// живым.
import { buildRoutingOutputSnapshot } from "./presentation.js";
import { createRoutingCheckSession } from "../projectChecks.js";

export function routingSnapshotWorkerMain(scope) {
  scope.onmessage = (event) => {
    const data = event && event.data;
    if (!data || typeof data !== "object" || typeof data.token !== "number" || !data.project) return;
    if (data.kind === "reports") {
      try {
        const session = createRoutingCheckSession();
        const reports = session.run(data.project);
        scope.postMessage({ token: data.token, kind: "reports", reports, states: session.reportStates(data.project) });
      } catch (error) {
        scope.postMessage({ token: data.token, kind: "reports", error: String(error && error.message ? error.message : error) });
      }
      return;
    }
    try {
      const snapshot = buildRoutingOutputSnapshot(data.project, data.options || {});
      scope.postMessage({ token: data.token, kind: "snapshot", snapshot });
    } catch (error) {
      scope.postMessage({ token: data.token, kind: "snapshot", error: String(error && error.message ? error.message : error) });
    }
  };
}
