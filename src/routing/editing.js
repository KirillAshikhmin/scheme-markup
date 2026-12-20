import { nextIds, applyRoutingPatch } from "../model.js";
import { routingIssue, routingInputStamp } from "./model.js";
import { routingAutoLayoutMap, routingLayoutSettings, routingPlacementView, routingPreviewBendProblems, routingPathCrossings, routingCorridorChanges, routingGesturePaths, routingLaidCablePaths, routingSegmentLayout } from "./layout.js";
import { buildRoutingGeometry, routingEditProblems } from "./geometry.js";

export function routingAffectedCables(project, { nodeIds = [], segmentIds = [] } = {}) {
  const ids = new Set(segmentIds);
  for (const segment of project.routingSegments || []) if (nodeIds.includes(segment.fromNodeId) || nodeIds.includes(segment.toNodeId)) ids.add(segment.id);
  return (project.routingCables || []).filter(cable => cable.walk.some(step => ids.has(step.segmentId))).map(cable => cable.id);
}

// При отделении пустота, оставленная кабелем, становится отступом
// перед следующим. Сохраняем координаты и ручные настройки обеих ветвей.
function splitRoutingLayout(project, segment, id, branch) {
  if (!segment.layout) return segment;
  const resolved = routingSegmentLayout(project, segment.id);
  if (!resolved.offsets.has(id)) return branch ? { ...segment, layout: undefined } : segment;
  const rows = [];
  const extraBeforeMm = branch ? {} : { ...segment.layout.extraBeforeMm };
  delete extraBeforeMm[id];
  for (const row of resolved.rows) {
    const kept = row.filter(key => (key === id) === branch);
    if (!kept.length) continue;
    rows.push(kept);
    let at = 0;
    for (const key of kept) {
      const place = resolved.offsets.get(key);
      const gap = place.offsetMm - place.diameterMm / 2 - at;
      if (gap > 1e-6) {
        if (Math.abs(gap - (extraBeforeMm[key] || 0)) > 1e-6) extraBeforeMm[key] = gap;
      } else delete extraBeforeMm[key];
      at = place.offsetMm + place.diameterMm / 2 + resolved.gapMm;
    }
  }
  return { ...segment, layout: { ...segment.layout, rows, extraBeforeMm } };
}

function crossingPair(issue) {
  return issue.refs.map(r => r.id).sort().join("/");
}

// Общий счётчик скрывает ситуацию, когда одна пара разошлась, а другая
// пересеклась. Сравниваем кратность пересечений отдельно по каждой паре.
export function routingNewCrossings(before, after) {
  const prior = new Map();
  for (const issue of before) {
    const key = crossingPair(issue);
    prior.set(key, (prior.get(key) || 0) + 1);
  }
  return after.filter(issue => {
    const key = crossingPair(issue);
    const remaining = prior.get(key) || 0;
    if (!remaining) return true;
    prior.set(key, remaining - 1);
    return false;
  });
}

// Сравниваем именно видимые пути, включая возврат к оси без раскладки.
function routingPathReview(before, after) {
  const paths = project => {
    const geometry = buildRoutingGeometry(project, { constraints: false });
    return ["saved","preview"].map(mode => routingPlacementView(project, geometry, mode).paths);
  };
  const old = paths(before), next = paths(after);
  const changes = [];
  for (const { id, label } of before.routingCables || []) {
    const delta = old.map((map, i) => {
      const a = map.get(id), b = next[i].get(id);
      if (!a || !b) return a === b ? null : { lengthMm: null };
      if (a.points.length === b.points.length && a.points.every((p, j) => {
        const q = b.points[j];
        return Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6 && Math.abs(p.z - q.z) < 1e-6;
      })) return null;
      return { lengthMm: b.lengthMm - a.lengthMm };
    });
    if (delta.some(Boolean)) changes.push({id, label, saved: delta[0], preview: delta[1]});
  }
  const newCrossings = routingNewCrossings(routingPathCrossings(before,old[0]),routingPathCrossings(after,next[0]));
  return { changes, newCrossings };
}

export function routingChangedPaths(before, after) {
  return routingPathReview(before, after).changes;
}

// Вдоль прямой двигаем только свободные вершины. Точка прибора на её
// продолжении фиксирует координату. Ctrl/Cmd оставляет свободный перенос.
function routingOrthogonalDrag(byNode, segments, ids, dx, dy) {
  const adjacency = new Map();
  for (const {fromNodeId:a, toNodeId:b} of segments) {
    if (!adjacency.has(a)) adjacency.set(a, []);
    if (!adjacency.has(b)) adjacency.set(b, []);
    adjacency.get(a).push(b);
    adjacency.get(b).push(a);
  }
  const moved = new Map();
  for (const [axis, delta] of [["xMm",dx], ["yMm",dy]]) {
    if (!delta) continue;
    const run = new Set(ids);
    let pinned = false;
    for (const id of run) {
      const current = byNode.get(id);
      for (const other of adjacency.get(id) || []) {
        const next = byNode.get(other);
        if (run.has(other) || !next?.position || next.schemeId !== current.schemeId ||
            next.position[axis] !== current.position[axis]) continue;
        if (next.kind !== "waypoint") { pinned = true; break; }
        run.add(other);
      }
      if (pinned) break;
    }
    if (pinned) continue;
    for (const id of run) {
      const node = moved.get(id) || byNode.get(id);
      moved.set(id, { ...node, position: { ...node.position, [axis]: node.position[axis] + delta } });
    }
  }
  return [...moved.values()];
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
    const passages = new Set(adjacent.map(s=>s.passageId).filter(id=>id && id!=="0"));
    if (passages.size > 1) return fail("bendPassages");
    const joined = { ...first, fromNodeId: outer(first), toNodeId: outer(last) };
    if (passages.size) joined.passageId = [...passages][0];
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
    patch = { put: { routingSegments: [joined], routingCables: newCables }, remove: { routingSegments: [last.id], routingNodes: [node.id] } };
    nodeIds = [node.id]; segmentIds = adjacent.map(s => s.id); selection = { kind: "segment", id: first.id };
  } else if (command.kind === "detach") {
    const cable = cables.find(item => item.id === command.cableId);
    if (!cable || cable.walk.some(step => !bySegment.has(step.segmentId))) return fail("reference");
    const start = command.segmentId ? cable.walk.findIndex(step => step.segmentId === command.segmentId) : 0;
    if (start < 0) return fail("reference");
    const end = command.segmentId ? start + 1 : cable.walk.length;
    const steps = cable.walk.slice(start, end);
    const usedSegments = [...new Set(steps.map(step => step.segmentId))].map(id => bySegment.get(id));
    if (usedSegments.some(s => s.locked)) return fail("locked");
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
    const first = bySegment.get(steps[0].segmentId), last = bySegment.get(steps.at(-1).segmentId);
    const from = steps[0].reverse ? first.toNodeId : first.fromNodeId;
    const to = steps.at(-1).reverse ? last.fromNodeId : last.toNodeId;
    if ((!start && from !== cable.from.nodeId) || (end === cable.walk.length && to !== cable.to.nodeId)) return fail("disconnected");
    const privateSegments = usedSegments.map(s => ({ ...splitRoutingLayout(project, s, cable.id, true),
      id: segmentMap.get(s.id), fromNodeId: nodeMap.get(s.fromNodeId), toNodeId: nodeMap.get(s.toNodeId) }));
    privateSegments.push({ id: fromId, fromNodeId: from, toNodeId: nodeMap.get(from), locked: false },
      { id: toId, fromNodeId: nodeMap.get(to), toNodeId: to, locked: false });
    const retained = [...cable.walk.slice(0, start), ...cable.walk.slice(end)];
    const original = usedSegments.filter(s => s.layout && !retained.some(step => step.segmentId === s.id))
      .map(s => splitRoutingLayout(project, s, cable.id, false));
    const walk = [...cable.walk.slice(0, start), { segmentId: fromId, reverse: false },
      ...steps.map(step => ({ ...step, segmentId: segmentMap.get(step.segmentId) })),
      { segmentId: toId, reverse: false }, ...cable.walk.slice(end)];
    patch = { put: { routingNodes: privateNodes, routingSegments: [...privateSegments, ...original], routingCables: [{ ...cable, walk }] } };
    affectedCableIds = [cable.id]; selection = { kind: "segment", id: privateSegments[0].id };
  } else return fail("input");
  if (command.orthogonal && (command.kind === "moveSegment" || command.kind === "movePoint")) {
    const origin = byNode.get(nodeIds[0]).position;
    const target = patch.put.routingNodes[0].position;
    let dx = target.xMm - origin.xMm, dy = target.yMm - origin.yMm;
    if (command.kind === "moveSegment") {
      const end = byNode.get(nodeIds.at(-1)).position;
      if (end.xMm === origin.xMm && end.yMm !== origin.yMm) dy = 0;
      if (end.yMm === origin.yMm && end.xMm !== origin.xMm) dx = 0;
    }
    const moved = routingOrthogonalDrag(byNode, segments, nodeIds, dx, dy);
    if (!moved.length) return fail("axisPinned");
    nodeIds = moved.map(node => node.id);
    patch.put.routingNodes = moved;
  }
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
  const problems = ["lock", "detach"].includes(command.kind) ? [] : routingEditProblems(candidate.project, changedNodes, changedSegments);
  const { changes, newCrossings } = command.kind === "detach" ? routingPathReview(project, candidate.project) : { changes: [], newCrossings: [] };
  const affected = [...new Set([...affectedCableIds, ...changes.map(c => c.id)])];
  return { patch: problems.length ? null : patch, problems, affectedCableIds: affected, changes, newCrossings,
    selection, sourceStamp: routingInputStamp(project), candidate: problems.length ? null : candidate };
}

// Принять можно лишь представимое настройками предложение. Выходы из
// корпуса с дополнительным переносом узла требуют ручной привязки.
export function routingAcceptLayout(project, geometry, cableId) {
  const fail = code => ({ problems: [routingIssue(code, "layout")] });
  const cable = project.routingCables?.find(c => c.id === cableId);
  const target = routingLaidCablePaths(project, geometry, {auto:true}).get(cableId);
  if (!cable || !target?.laid) return fail("layoutManual");
  const segments = new Map(project.routingSegments.map(s => [s.id, s]));
  const auto = routingAutoLayoutMap(project, geometry);
  const patch = { put: { routingSegments: [] } };
  for (const id of new Set(cable.walk.map(step => step.segmentId))) {
    const s = segments.get(id);
    if (!s || s.layout) continue;
    if (s.locked) return fail("locked");
    const placement = auto.get(id);
    if (!placement || placement.unknown?.length) return fail("layoutManual");
    const layout = routingLayoutSettings(placement);
    if (!layout) return fail("layoutManual");
    patch.put.routingSegments.push({ ...s, layout });
  }
  const starts = target.startOnRow && !cable.layout?.startOnRow;
  const rises = target.pieces.some(piece => piece.alignRisers) && !cable.layout?.alignRisers;
  if (starts || rises) {
    if (segments.get(cable.walk[0]?.segmentId)?.locked) return fail("locked");
    const layout = { ...cable.layout };
    if (starts) layout.startOnRow = true;
    if (rises) layout.alignRisers = true;
    patch.put.routingCables = [{ ...cable, layout }];
  }
  const candidate = applyRoutingPatch(project, patch);
  if (candidate.problems.length) return candidate;
  if (!candidate.changed) return fail("layoutManual");
  const next = candidate.project;
  const saved = routingLaidCablePaths(next, buildRoutingGeometry(next, {constraints:false})).get(cableId);
  if (!saved?.laid || saved.points.length !== target.points.length || saved.points.some((v,i) => {
    const p = target.points[i];
    return Math.hypot(v.x-p.x,v.y-p.y,v.z-p.z) > .001;
  })) return fail("layoutManual");
  return { candidate, patch, ...routingPathReview(project, next), problems: [] };
}

// Не предлагаем уплотнять ряд за счёт соседнего кабеля. Сравнение по
// каждому кабелю и каждой паре нужно и для журнала, и для предпросмотра.
function routingAlignmentChecks(project, geometry, mode) {
  const paths = routingPlacementView(project, geometry, mode).paths;
  const counts = new Map();
  const bends = new Map();
  for (const issue of routingPreviewBendProblems(project, geometry, mode === "preview")) {
    const id = issue.refs[0].id;
    bends.set(id, (bends.get(id) || 0) + 1);
    const key = issue.code + "/" + id;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const issue of routingPathCrossings(project, paths)) {
    const pair = crossingPair(issue);
    counts.set(pair, (counts.get(pair) || 0) + 1);
  }
  return { counts, bends, paths };
}

export function routingAlignCorridor(project, geometry, cableId) {
  const fail = code => ({ problems: [routingIssue(code, "layout")] });
  const segments = routingCorridorChanges(project, geometry, cableId);
  if (!segments.length) return fail("corridorUnchanged");
  const patch = { put: {routingSegments: segments} };
  const candidate = applyRoutingPatch(project, patch);
  if (candidate.problems.length) return candidate;
  const next = buildRoutingGeometry(candidate.project,{constraints:false});
  const changes = routingChangedPaths(project,candidate.project);
  if (!changes.some(change => change.id === cableId)) return fail("corridorUnchanged");
  const variants = {};
  for (const mode of ["saved","preview"]) {
    const before = routingAlignmentChecks(project, geometry, mode);
    const after = routingAlignmentChecks(candidate.project, next, mode);
    for (const [key, count] of after.counts) if (count > (before.counts.get(key) || 0)) return fail("corridorConflict");
    variants[mode] = { paths: after.paths, before: before.bends.get(cableId) || 0, after: after.bends.get(cableId) || 0 };
  }
  return { patch, candidate, changes, variants, problems: [] };
}
