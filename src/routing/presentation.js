import { buildRoutingGeometry, routingCablePath } from "./geometry.js";
import { classicCircuitProblems } from "./connections.js";
import { routingState } from "./model.js";

export function buildRoutingView(project, selection = null, context = {}) {
  const state = routingState(project);
  const geometry = context.geometry || buildRoutingGeometry(project);
  const classicIssues = state.routingLines.flatMap(line => classicCircuitProblems(project, line.id));
  const cables = state.routingCables.map(cable => {
    const line = state.routingLines.find(item => item.id === cable.roles[0]?.lineId);
    const from = state.routingNodes.find(item => item.id === cable.from.nodeId);
    const to = state.routingNodes.find(item => item.id === cable.to.nodeId);
    return { ...cable, system: line?.system || null, fromLabel: from?.label || null, toLabel: to?.label || null, fromMarkId: from?.host?.markId, toMarkId: to?.host?.markId, schemeId: from?.schemeId, path: routingCablePath(project, cable.id, geometry), selected: selection?.kind === "cable" && selection.id === cable.id };
  });
  return { geometry, cables, lines: state.routingLines, nodes: state.routingNodes.filter(node => !node.data?.connectionDraft), empty: cables.length === 0, selected: cables.find(cable => cable.selected) || null, problems: [...geometry.problems, ...classicIssues, ...cables.flatMap(cable => cable.path.problems)] };
}
