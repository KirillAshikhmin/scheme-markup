import { buildRoutingGeometry, routingCablePath } from "./geometry.js";
import { routingState } from "./model.js";

export function buildRoutingView(project, selection = null, context = {}) {
  const state = routingState(project);
  const geometry = context.geometry || buildRoutingGeometry(project);
  const cables = state.routingCables.map(cable => {
    const line = state.routingLines.find(item => item.id === cable.roles[0]?.lineId);
    const from = state.routingNodes.find(item => item.id === cable.from.nodeId);
    const to = state.routingNodes.find(item => item.id === cable.to.nodeId);
    return { ...cable, system: line?.system || null, fromLabel: from?.label || null, toLabel: to?.label || null, schemeId: from?.schemeId, path: routingCablePath(project, cable.id, geometry), selected: selection?.kind === "cable" && selection.id === cable.id };
  });
  return { geometry, cables, lines: state.routingLines, nodes: state.routingNodes, empty: cables.length === 0, selected: cables.find(cable => cable.selected) || null, problems: [...geometry.problems, ...cables.flatMap(cable => cable.path.problems)] };
}
