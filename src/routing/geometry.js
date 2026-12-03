import { schemeAnchorOriginMm, findScheme, wallHeightShownMm, ceilingHeightAt, planFractionToMm, markPlace } from "../model.js";
import { routingState, routingIssue, routingInputStamp } from "./model.js";

export function routingPointWorld(project, node, context = {}) {
  const position = node?.position;
  const scheme = node && findScheme(project, node.schemeId);
  if (!scheme || !position || ![position.xMm, position.yMm, position.offsetMm].every(Number.isFinite)) return { xyzMm: null, source: null, problems: [routingIssue("position", node?.id)] };
  const datum = project.routingSettings?.floorDatums?.find(item => item.schemeId === node.schemeId);
  const single = (project.schemes || []).length === 1;
  const base = Number.isFinite(datum?.baseMm) ? datum.baseMm : single ? 0 : null;
  if (base === null && position.zRef !== "absolute") return { xyzMm: null, source: null, problems: [routingIssue("datum", node.id)] };
  let z = position.offsetMm;
  if (position.zRef === "floor") z += base;
  if (position.zRef === "ceiling") {
    // Визуальная высота, достроенная рендерером, не является измерением.
    if (!wallHeightShownMm(project, { schemeId: node.schemeId }).known) return { xyzMm: null, source: null, problems: [routingIssue("height", node.id)] };
    z = base + ceilingHeightAt(project, node.schemeId, { x: position.xMm, y: position.yMm }) - position.offsetMm;
  }
  const origin = schemeAnchorOriginMm(project, node.schemeId);
  return { xyzMm: { x: position.xMm + origin.x, y: position.yMm + origin.y, z }, source: { schemeId: node.schemeId, baseMm: base, localBase: !datum && single, zRef: position.zRef }, problems: [] };
}

export function buildRoutingGeometry(project) {
  const state = routingState(project);
  const problems = [];
  const nodes = state.routingNodes.map(node => {
    const point = routingPointWorld(project, node);
    problems.push(...point.problems);
    return { id: node.id, schemeId: node.schemeId, ...point };
  });
  const byId = new Map(nodes.map(node => [node.id, node]));
  const segments = state.routingSegments.map(segment => {
    const from = byId.get(segment.fromNodeId);
    const to = byId.get(segment.toNodeId);
    if (!from?.xyzMm || !to?.xyzMm) {
      problems.push(routingIssue("reference", segment.id));
      return { id: segment.id, points: [], lengthMm: null };
    }
    if (from.schemeId !== to.schemeId) {
      const datums = project.routingSettings?.floorDatums || [];
      if (![from.schemeId, to.schemeId].every(id => datums.some(item => item.schemeId === id && item.alignmentConfirmed === true && Number.isFinite(item.baseMm)))) {
        problems.push(routingIssue("datum", segment.id));
        return { id: segment.id, points: [], lengthMm: null };
      }
    }
    const a = from.xyzMm;
    const b = to.xyzMm;
    return { id: segment.id, fromNodeId: segment.fromNodeId, toNodeId: segment.toNodeId, schemeId: from.schemeId, points: [a, b], lengthMm: Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) };
  });
  return { floors: (project.schemes || []).map(scheme => ({ schemeId: scheme.id, datum: state.routingSettings.floorDatums?.find(item => item.schemeId === scheme.id) || null })), nodes, segments, surfaces: [], obstacles: [], problems, stamp: routingInputStamp({ nodes: state.routingNodes, segments: state.routingSegments, schemes: project.schemes, settings: state.routingSettings }) };
}

export function routingCablePath(project, cableId, geometry = buildRoutingGeometry(project)) {
  const cable = (project.routingCables || []).find(item => item.id === cableId);
  const spans = [];
  const points = [];
  const problems = [];
  let lengthMm = 0;
  let lastNodeId = cable?.from?.nodeId;
  if (!cable) return { points, spans, lengthMm: null, problems: [routingIssue("reference", cableId)] };
  for (const step of cable.walk) {
    const segment = geometry.segments.find(item => item.id === step.segmentId);
    if (!segment || segment.lengthMm === null) { problems.push(routingIssue("reference", cableId)); continue; }
    const from = step.reverse ? segment.toNodeId : segment.fromNodeId;
    const to = step.reverse ? segment.fromNodeId : segment.toNodeId;
    if (from !== lastNodeId) problems.push(routingIssue("disconnected", cableId));
    const vertices = step.reverse ? [...segment.points].reverse() : segment.points;
    spans.push({ segmentId: segment.id, reverse: step.reverse, points: vertices, lengthMm: segment.lengthMm });
    points.push(...(points.length ? vertices.slice(1) : vertices));
    lengthMm += segment.lengthMm;
    lastNodeId = to;
  }
  if (!cable.walk.length || lastNodeId !== cable.to.nodeId) problems.push(routingIssue("disconnected", cableId));
  return { points, spans, lengthMm: problems.length ? null : lengthMm, problems };
}

export function routingEndpointFromMark(project, markId, offsetMm) {
  const mark = project.marks?.find(item => item.id === markId);
  const point = mark && markPlace(project, mark)?.points?.[0];
  const mm = point && planFractionToMm(project, mark.schemeId, point);
  if (!mm || !Number.isFinite(offsetMm) || offsetMm < 0) return null;
  return { schemeId: mark.schemeId, position: { xMm: mm.x, yMm: mm.y, zRef: "floor", offsetMm }, host: { markId, binding: "point", geometryStamp: routingInputStamp(point) } };
}
