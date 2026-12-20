import { nextIds, applyRoutingPatch } from "../model.js";
import { routingIssue, routingInputStamp } from "./model.js";
import { routingGesturePaths } from "./layout.js";
import { buildRoutingGeometry } from "./geometry.js";

export function routingAffectedCables(project, { nodeIds = [], segmentIds = [] } = {}) {
  const ids = new Set(segmentIds);
  for (const segment of project.routingSegments || []) if (nodeIds.includes(segment.fromNodeId) || nodeIds.includes(segment.toNodeId)) ids.add(segment.id);
  return (project.routingCables || []).filter(cable => cable.walk.some(step => ids.has(step.segmentId))).map(cable => cable.id);
}

// Чистая подготовка: промежуточные указатели не пишут объект и не занимают ID.
// applyRoutingPatch и canvasCommit вызываются только при завершении жеста.
function routingEditCandidate(project, command) {
  const fail = (code, field = "") => ({ patch: null, problems: [routingIssue(code, field)], affectedCableIds: [] });
  if (!command || typeof command !== "object") return fail("input");
  const nodes = project.routingNodes || []; const segments = project.routingSegments || []; const cables = project.routingCables || [];
  const byNode = new Map(nodes.map(node => [node.id, node]));
  const bySegment = new Map(segments.map(segment => [segment.id, segment]));
  const unresolvedPosition = ids => {
    const draft = ids.map(id => byNode.get(id)).find(node => node?.data?.connectionDraft === true && node.position === null);
    if (!draft) return null;
    return {
      patch: null,
      problems: [{ ...routingIssue("connectionPosition", "position", [{ collection: "routingNodes", id: draft.id }]), severity: "incomplete" }],
      affectedCableIds: routingAffectedCables(project, { nodeIds: [draft.id] }),
    };
  };
  let patch = null; let nodeIds = []; let segmentIds = []; let affectedCableIds = []; let selection = null;
  if (command.kind === "movePoint") {
    const node = byNode.get(command.nodeId);
    if (!node || ![command.xMm, command.yMm].every(Number.isFinite)) return fail("position");
    nodeIds = [node.id];
    const incomplete = unresolvedPosition(nodeIds);
    if (incomplete) return incomplete;
    const position = { ...node.position, xMm: command.xMm, yMm: command.yMm, ...(command.zRef ? { zRef: command.zRef, offsetMm: command.offsetMm } : {}) };
    patch = { put: { routingNodes: [{ ...node, ...(command.schemeId ? { schemeId: command.schemeId } : {}), ...(command.zRef ? { data: { ...node.data, heightOverride: true } } : {}), position }] } };
  } else if (command.kind === "moveSegment") {
    const segment = bySegment.get(command.segmentId);
    if (!segment || ![command.dxMm, command.dyMm].every(Number.isFinite)) return fail("position");
    nodeIds = [...new Set([segment.fromNodeId, segment.toNodeId])]; segmentIds = [segment.id];
    if (nodeIds.some(id => !byNode.has(id))) return fail("reference");
    const incomplete = unresolvedPosition(nodeIds);
    if (incomplete) return incomplete;
    patch = { put: { routingNodes: nodeIds.map(id => { const node = byNode.get(id); return { ...node, position: { ...node.position, xMm: node.position.xMm + command.dxMm, yMm: node.position.yMm + command.dyMm } }; }) } };
  } else if (command.kind === "height") {
    if (!["floor", "ceiling", "absolute"].includes(command.zRef) || !Number.isFinite(command.offsetMm) || command.zRef !== "absolute" && command.offsetMm < 0) return fail("position");
    const line = command.lineId && (project.routingLines || []).find(item => item.id === command.lineId);
    if (command.lineId && !line) return fail("reference");
    const chosenCables = line ? cables.filter(cable => cable.roles.some(role => role.lineId === line.id)) : command.cableId ? cables.filter(cable => cable.id === command.cableId) : [];
    segmentIds = [...new Set([...(command.segmentIds || []), ...chosenCables.flatMap(cable => cable.walk.map(step => step.segmentId))])];
    nodeIds = [...new Set([...(command.nodeIds || []), ...segments.filter(segment => segmentIds.includes(segment.id)).flatMap(segment => [segment.fromNodeId, segment.toNodeId])])];
    if (!nodeIds.length || nodeIds.some(id => !byNode.has(id))) return fail("reference");
    const incomplete = unresolvedPosition(nodeIds);
    if (incomplete) return incomplete;
    if (line) nodeIds = nodeIds.filter(id => !byNode.get(id).data?.heightOverride);
    patch = { put: { routingNodes: nodeIds.map(id => { const node = byNode.get(id); return { ...node, data: { ...node.data, heightOverride: !line }, position: { ...node.position, zRef: command.zRef, offsetMm: command.offsetMm } }; }) } };
    if (line) patch.put.routingLines = [{ ...line, settings: { ...line.settings, mount: { zRef: command.zRef, offsetMm: command.offsetMm } } }];
  } else if (command.kind === "lock") {
    segmentIds = command.segmentIds || [];
    if (!segmentIds.length || segmentIds.some(id => !bySegment.has(id)) || typeof command.locked !== "boolean") return fail("input");
    patch = { put: { routingSegments: segmentIds.map(id => ({ ...bySegment.get(id), locked: command.locked })) } };
  } else if (command.kind === "insertBend") {
    const segment = bySegment.get(command.segmentId);
    if (!segment) return fail("reference");
    const first = byNode.get(segment.fromNodeId); const last = byNode.get(segment.toNodeId);
    if (!first || !last) return fail("position");
    const incomplete = unresolvedPosition([first.id, last.id]);
    if (incomplete) return incomplete;
    const position = command.position;
    if (!position || ![position.xMm, position.yMm, position.offsetMm].every(Number.isFinite) || !["floor", "ceiling", "absolute"].includes(position.zRef) || position.zRef !== "absolute" && position.offsetMm < 0) return fail("position");
    const nodeId = nextIds(project, "routingNodes", 1).ids[0]; const newId = nextIds(project, "routingSegments", 1).ids[0];
    const node = { id: nodeId, label: "", kind: "waypoint", schemeId: command.schemeId || first.schemeId, position: { ...position } };
    patch = { put: { routingNodes: [node], routingSegments: [{ ...segment, toNodeId: nodeId }, { ...segment, id: newId, fromNodeId: nodeId }], routingCables: cables.filter(cable => cable.walk.some(step => step.segmentId === segment.id)).map(cable => ({ ...cable, walk: cable.walk.flatMap(step => step.segmentId !== segment.id ? [step] : step.reverse ? [{ segmentId: newId, reverse: true }, { segmentId: segment.id, reverse: true }] : [{ segmentId: segment.id, reverse: false }, { segmentId: newId, reverse: false }]) })) } };
    segmentIds = [segment.id]; selection = { kind: "node", id: nodeId };
  } else if (command.kind === "removeBend") {
    const node = byNode.get(command.nodeId);
    const adjacent = segments.filter(segment => [segment.fromNodeId, segment.toNodeId].includes(node?.id));
    if (!node || node.kind !== "waypoint" || node.ports?.length || adjacent.length !== 2 || (project.routingConstraints || []).some(c => c.geometry.nodeId === node.id) || cables.some(cable => [cable.from.nodeId, cable.to.nodeId].includes(node.id))) return fail("bendEndpoint");
    const [first, last] = adjacent; const outer = segment => segment.fromNodeId === node.id ? segment.toNodeId : segment.fromNodeId;
    if (outer(first) === outer(last)) return fail("bendEndpoint");
    if (JSON.stringify(first.layout ?? null) !== JSON.stringify(last.layout ?? null)) return fail("bendLayout");
    const newCables = [];
    for (const cable of cables) {
      if (!cable.walk.some(step => adjacent.some(s => s.id === step.segmentId))) continue;
      const walk = [];
      for (let i = 0; i < cable.walk.length; i++) {
        const step = cable.walk[i];
        if (!adjacent.some(s => s.id === step.segmentId)) { walk.push(step); continue; }
        const next = cable.walk[i + 1]; const s = bySegment.get(step.segmentId); const n = next && bySegment.get(next.segmentId);
        if (!n || n.id === s.id || !adjacent.some(item => item.id === n.id) || (step.reverse ? s.fromNodeId : s.toNodeId) !== node.id || (next.reverse ? n.toNodeId : n.fromNodeId) !== node.id) return fail("bendEndpoint");
        walk.push({ segmentId: first.id, reverse: s.id !== first.id }); i++;
      }
      newCables.push({ ...cable, walk });
    }
    patch = { put: { routingSegments: [{ ...first, fromNodeId: outer(first), toNodeId: outer(last) }], routingCables: newCables }, remove: { routingSegments: [last.id], routingNodes: [node.id] } };
    nodeIds = [node.id]; segmentIds = adjacent.map(s => s.id); selection = { kind: "segment", id: first.id };
  } else if (command.kind === "detach") {
    const cable = cables.find(item => item.id === command.cableId);
    if (!cable || cable.walk.some(step => !bySegment.has(step.segmentId))) return fail("reference");
    const usedSegments = [...new Set(cable.walk.map(step => step.segmentId))].map(id => bySegment.get(id));
    const usedNodes = [...new Set(usedSegments.flatMap(s => [s.fromNodeId, s.toNodeId]))];
    if (!usedSegments.length || usedNodes.some(id => !byNode.has(id))) return fail("reference");
    const incomplete = unresolvedPosition(usedNodes);
    if (incomplete) return incomplete;
    const ids = nextIds(project, "routingNodes", usedNodes.length).ids;
    const nodeMap = new Map(usedNodes.map((id, i) => [id, ids[i]]));
    const segmentNumbers = nextIds(project, "routingSegments", usedSegments.length + 2).ids;
    const segmentMap = new Map(usedSegments.map((segment, i) => [segment.id, segmentNumbers[i]]));
    const fromId = segmentNumbers.at(-2); const toId = segmentNumbers.at(-1);
    const privateNodes = usedNodes.map(id => { const node = byNode.get(id); return { id: nodeMap.get(id), label: node.label, kind: "waypoint", schemeId: node.schemeId, position: { ...node.position } }; });
    const privateSegments = usedSegments.map(s => ({ ...s, id: segmentMap.get(s.id), fromNodeId: nodeMap.get(s.fromNodeId), toNodeId: nodeMap.get(s.toNodeId) }));
    privateSegments.push({ id: fromId, fromNodeId: cable.from.nodeId, toNodeId: nodeMap.get(cable.from.nodeId), locked: false }, { id: toId, fromNodeId: nodeMap.get(cable.to.nodeId), toNodeId: cable.to.nodeId, locked: false });
    if (!nodeMap.has(cable.from.nodeId) || !nodeMap.has(cable.to.nodeId)) return fail("disconnected");
    patch = { put: { routingNodes: privateNodes, routingSegments: privateSegments, routingCables: [{ ...cable, walk: [{ segmentId: fromId, reverse: false }, ...cable.walk.map(step => ({ ...step, segmentId: segmentMap.get(step.segmentId) })), { segmentId: toId, reverse: false }] }] } };
    affectedCableIds = [cable.id]; selection = { kind: "segment", id: privateSegments[0].id };
  } else return fail("input");
  if (command.kind !== "lock" && command.kind !== "detach" && segments.some(segment => segment.locked && (segmentIds.includes(segment.id) || nodeIds.some(id => [segment.fromNodeId, segment.toNodeId].includes(id))))) return fail("locked");
  if (!affectedCableIds.length) affectedCableIds = routingAffectedCables(project, { nodeIds, segmentIds });
  return { patch, affectedCableIds, selection, nodeIds, segmentIds, problems: [] };
}

// Только добавление излома и перенос. Никаких записей, ведомостей или
// проверки всей сети при перемещении указателя.
export function routingGestureFrame(project, command, geometry, layout = false) {
  if (!["movePoint", "moveSegment", "insertBend"].includes(command?.kind))
    return { problems: [routingIssue("input")] };
  const draft = routingEditCandidate(project, command);
  if (!draft.patch) return draft;
  const changed = { ...project };
  for (const [key, values] of Object.entries(draft.patch.put)) {
    const byId = new Map(values.map(value => [value.id, value]));
    changed[key] = project[key].map(item => {
      const replacement = byId.get(item.id);
      byId.delete(item.id);
      return replacement || item;
    });
    changed[key].push(...byId.values());
  }
  const nodes = new Set(draft.patch.put.routingNodes.map(n => n.id));
  const segments = new Set((draft.patch.put.routingSegments || []).map(s => s.id));
  for (const s of changed.routingSegments) if (nodes.has(s.fromNodeId) || nodes.has(s.toNodeId)) segments.add(s.id);
  const oldNodes = new Map(geometry.nodes.map(n => [n.id, n]));
  const next = buildRoutingGeometry(changed, { constraints: false, draft: { geometry, nodes, segments, oldNodes } });
  const paths = layout ? routingGesturePaths(project, geometry, changed, next, draft.affectedCableIds, command, layout) : null;
  return { project: changed, geometry: next, paths, affectedCableIds: draft.affectedCableIds, problems: [] };
}

export function routingEditPatch(project, command) {
  const draft = routingEditCandidate(project, command);
  if (!draft.patch) return draft;
  const { patch, nodeIds, segmentIds, affectedCableIds, selection } = draft;
  const candidate = applyRoutingPatch(project, patch);
  if (candidate.problems.length) return { patch: null, problems: candidate.problems, affectedCableIds };
  const changedNodes = new Set([...(patch.put?.routingNodes || []).map(n => n.id), ...nodeIds]);
  const changedSegments = new Set([...(patch.put?.routingSegments || []).map(s => s.id), ...segmentIds, ...(candidate.project.routingSegments || []).filter(s => changedNodes.has(s.fromNodeId) || changedNodes.has(s.toNodeId)).map(s => s.id)]);
  const problems = ["lock", "detach"].includes(command.kind) ? [] : buildRoutingGeometry(candidate.project).problems.filter(issue => ["position", "surface", "forbidden", "selfIntersection"].includes(issue.code) && issue.refs.some(ref => ref.collection === "routingNodes" && changedNodes.has(ref.id) || ref.collection === "routingSegments" && changedSegments.has(ref.id) || ref.collection === "routingCables" && affectedCableIds.includes(ref.id)));
  return { patch: problems.length ? null : patch, problems, affectedCableIds, selection, sourceStamp: routingInputStamp(project), candidate: problems.length ? null : candidate };
}
