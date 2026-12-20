import { routingReportsRequest } from "../routingCheckClient.js";
import { routingSnapshotWork } from "../routing/snapshotWorker.js";
import { routingWorkspaceChecks } from "../projectChecks.js";
import { strings } from "../strings.js";
import { uiConfirm } from "./ui.js";
import { busyRun } from "./busy.js";

// file:// может запрещать Worker. Крупный расчёт нельзя незаметно
// перезапустить в интерфейсе. При отказе остаётся доступен локальный запуск.
export async function routingLocalFallback(message, active) {
  const { project } = message;
  const heavy = (message.kind !== "link" || message.options.includeRouting)
    && (project.routingCables?.length > 64 || project.routingSegments?.length > 256);
  if (heavy && !await uiConfirm({
    title: strings.routing.localTitle, message: strings.routing.localWarning,
    confirmLabel: strings.routing.localRun, confirmClass: "ui-btn ui-btn--accent",
  })) return { cancelled: true };
  if (!active()) return { cancelled: true };
  return busyRun(() => active() ? routingSnapshotWork(message) : { cancelled: true });
}

export function routingRunChecks(project, current, done) {
  routingReportsRequest(project, result => {
    if (!current()) return;
    if (result.reports) routingWorkspaceChecks.adopt(project, result.reports, result.states);
    done(result);
  }, routingLocalFallback);
}
