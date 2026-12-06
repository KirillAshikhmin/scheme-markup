import { applyRoutingPatch, nextIds } from '../model.js';
import { routingInputStamp, routingIssue } from './model.js';
import { buildRoutingGeometry, routingCablePath, routingPointWorld } from './geometry.js';

const JUNCTION_EPS_MM = 0.001;
const junctionDistance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
const junctionSameEnd = (a, b) => !!a && !!b && a.nodeId === b.nodeId && a.portId === b.portId;
const junctionNonnegative = value => Number.isFinite(value) && value >= 0;
const junctionNonblank = value => typeof value === 'string' && !!value.trim();
const junctionFailure = (code, field = '') => ({ patch: null, problems: [routingIssue(code, field)], junctionId: null, cableIds: [], affectedCableIds: [] });

function junctionPointAlong(points, alongMm) {
  let remaining = alongMm;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], length = junctionDistance(a, b);
    if (length <= JUNCTION_EPS_MM) continue;
    if (remaining <= length + JUNCTION_EPS_MM) {
      const t = Math.min(1, remaining / length);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
    }
    remaining -= length;
  }
  return null;
}

// Retain ceiling-relative placement: replacing it with an absolute point can
// flatten one half of a roof polyline even when its endpoints are unchanged.
function junctionPositionAt(first, last, firstWorld, point, fraction) {
  const xMm = first.position.xMm + point.x - firstWorld.x;
  const yMm = first.position.yMm + point.y - firstWorld.y;
  const sameReference = first.position.zRef === last.position.zRef;
  if (!sameReference || first.position.zRef === 'absolute') return { xMm, yMm, zRef: 'absolute', offsetMm: point.z };
  const dx = last.position.xMm - first.position.xMm, dy = last.position.yMm - first.position.yMm;
  const t = first.position.zRef === 'ceiling' && dx * dx + dy * dy > JUNCTION_EPS_MM * JUNCTION_EPS_MM
    ? ((xMm - first.position.xMm) * dx + (yMm - first.position.yMm) * dy) / (dx * dx + dy * dy) : fraction;
  return { xMm, yMm, zRef: first.position.zRef, offsetMm: first.position.offsetMm + (last.position.offsetMm - first.position.offsetMm) * t };
}

function junctionRewriteWalk(walk, segmentId, secondId, selectedIndex = -1) {
  const steps = []; let cutIndex = null;
  for (const [index, step] of walk.entries()) {
    if (step.segmentId !== segmentId) steps.push({ ...step });
    else {
      const first = { ...step, segmentId: step.reverse ? secondId : segmentId };
      const second = { ...step, segmentId: step.reverse ? segmentId : secondId };
      steps.push(first);
      if (index === selectedIndex) cutIndex = steps.length;
      steps.push(second);
    }
  }
  return { steps, cutIndex };
}

function junctionCableLabel(project, cable, junctionLabel) {
  const used = new Set((project.routingCables || []).map(row => row.label));
  let number = 2, label;
  do { label = `${cable.label || junctionLabel} · ${number++}`; } while (used.has(label));
  return label;
}

function junctionPortOf(project, endpoint) {
  return project.routingNodes?.find(node => node.id === endpoint?.nodeId)?.ports?.find(port => port.id === endpoint?.portId);
}

function junctionRoleEnds(cable, role) {
  return { from: role.coreMap[0]?.from || cable.from, to: role.coreMap[0]?.to || cable.to };
}

function junctionRolesValid(project, cable, lines) {
  const physicalCores = new Set(), lineIds = new Set();
  for (const role of cable.roles) {
    const line = lines.get(role.lineId);
    if (!line || lineIds.has(role.lineId) || !Array.isArray(role.coreMap)) return false;
    lineIds.add(role.lineId);
    if (!role.coreMap.length) {
      if (cable.roles.length > 1 || line.topology === 'classic') return false;
      continue;
    }
    const ends = junctionRoleEnds(cable, role); const mappings = new Set();
    for (const core of role.coreMap) {
      if (!core || !junctionNonblank(core.function) || !core.from || !core.to ||
        core.from.nodeId !== cable.from.nodeId || core.to.nodeId !== cable.to.nodeId ||
        !junctionPortOf(project, core.from) || !junctionPortOf(project, core.to) ||
        !junctionSameEnd(core.from, ends.from) || !junctionSameEnd(core.to, ends.to)) return false;
      if (core.core != null) {
        if (!junctionNonblank(core.core)) return false;
        const key = core.core.trim().toLowerCase();
        if (physicalCores.has(key)) return false;
        physicalCores.add(key);
        const cores = cable.profileSnapshot?.data?.cores;
        if (cores && cores.filter(row => row.label === core.core).length !== 1) return false;
      } else if (cable.roles.length > 1) return false;
      if (['classic'].includes(line.topology) || line.system === 'ledDc') {
        if (!junctionNonblank(core.from.signal) || !junctionNonblank(core.to.signal)) return false;
      }
      const mapping = JSON.stringify([core.from, core.to, core.function, core.core]);
      if (mappings.has(mapping)) return false;
      mappings.add(mapping);
    }
  }
  return true;
}

function junctionSplitLine(line, cable, role, junctionEnd) {
  // Резерв разделяется физически и не меняет действующую топологию шины.
  if (cable.status === 'reserve') return structuredClone(line);
  let next = structuredClone(line);
  if (line.topology === 'classic') next.members.push(junctionEnd);
  const ends = junctionRoleEnds(cable, role), matches = (a, b) => junctionSameEnd(a, ends.from) && junctionSameEnd(b, ends.to) || junctionSameEnd(a, ends.to) && junctionSameEnd(b, ends.from);
  if (line.system === 'modbusRtu') {
    const segments = next.settings?.modbus?.segments;
    if (!Array.isArray(segments)) return null;
    const matchesAt = [];
    for (const segment of segments) {
      if (!Array.isArray(segment.points)) return null;
      if (segment.points.some(point => point.tap && matches(point, point.tap))) return null;
      const trunk = segment.points.filter(point => !point.tap);
      for (let i = 1; i < trunk.length; i++) if (matches(trunk[i - 1], trunk[i])) matchesAt.push({ segment, before: trunk[i] });
    }
    if (matchesAt.length !== 1) return null;
    const { segment, before } = matchesAt[0];
    segment.points.splice(segment.points.indexOf(before), 0, { ...junctionEnd, terminated: false });
  }
  if (Array.isArray(next.settings?.busOrder) && next.settings.busOrder.length) {
    const order = next.settings.busOrder; const indexes = [];
    for (let i = 1; i < order.length; i++) if (order[i - 1] === ends.from.nodeId && order[i] === ends.to.nodeId || order[i - 1] === ends.to.nodeId && order[i] === ends.from.nodeId) indexes.push(i);
    if (indexes.length !== 1) return null;
    order.splice(indexes[0], 0, junctionEnd.nodeId);
  }
  return next;
}

/** Prepare an atomic physical cut, without mutating the project or reserving IDs. */
export function routingJunctionPatch(project, input) {
  const cable = project?.routingCables?.find(row => row.id === input?.cableId);
  const occurrence = input?.occurrence, spec = input?.junction; const allowance = input?.allowance;
  if (!cable || !occurrence || !Number.isInteger(occurrence.walkIndex) || occurrence.walkIndex < 0 ||
    !junctionNonblank(spec?.label) || !junctionNonnegative(allowance?.incomingEndMm) || !junctionNonnegative(allowance?.outgoingStartMm)) return junctionFailure('junctionInput');
  const access = spec.serviceAccess ?? { status: 'unknown', location: '', note: '' };
  if (!['unknown', 'accessible', 'restricted', 'inaccessible'].includes(access.status) || typeof access.location !== 'string' || typeof access.note !== 'string') return junctionFailure('junctionInput', 'junction.serviceAccess');
  const step = cable.walk?.[occurrence.walkIndex];
  const segment = project.routingSegments?.find(row => row.id === occurrence.segmentId);
  if (!segment || step?.segmentId !== segment.id || typeof step.reverse !== 'boolean') return junctionFailure('junctionInput', 'occurrence');
  if (segment.locked) return junctionFailure('junctionLocked', 'occurrence.segmentId');
  const first = project.routingNodes?.find(row => row.id === segment.fromNodeId), last = project.routingNodes?.find(row => row.id === segment.toNodeId);
  if (segment.passageId && segment.passageId !== '0' || first?.schemeId !== last?.schemeId) return junctionFailure('junctionUnsupported', 'occurrence.segmentId');
  if (!first?.position || !last?.position) return junctionFailure('junctionPosition', 'occurrence.segmentId');
  const geometry = buildRoutingGeometry(project), span = geometry.segments.find(row => row.id === segment.id);
  if (!Number.isFinite(span?.lengthMm) || !Number.isFinite(occurrence.alongMm) || occurrence.alongMm <= JUNCTION_EPS_MM || occurrence.alongMm >= span.lengthMm - JUNCTION_EPS_MM) return junctionFailure('junctionPosition', 'occurrence.alongMm');
  const canonicalAlong = step.reverse ? span.lengthMm - occurrence.alongMm : occurrence.alongMm;
  const point = junctionPointAlong(span.points, canonicalAlong), firstWorld = geometry.nodes.find(row => row.id === first.id)?.xyzMm;
  if (!point || !firstWorld) return junctionFailure('junctionPosition');
  const affected = project.routingCables.filter(row => row.walk?.some(w => w.segmentId === segment.id));
  const oldPaths = new Map(affected.map(row => [row.id, routingCablePath(project, row.id, geometry)]));
  if ([...oldPaths.values()].some(path => path.lengthMm === null)) return junctionFailure('junctionPosition', 'walk');
  const lines = new Map((project.routingLines || []).map(line => [line.id, line]));
  if (!Array.isArray(cable.roles) || !junctionRolesValid(project, cable, lines)) return junctionFailure('junctionCores', 'roles');
  if (cable.roles.length > 1 && cable.roles.some(role => lines.get(role.lineId).topology === 'classic')) return junctionFailure('junctionUnsupported', 'roles');
  if (cable.dcProtectionSnapshot && !['from', 'to'].includes(cable.dcProtectionEnd)) return junctionFailure('junctionUnsupported', 'dcProtectionEnd');

  const junctionId = nextIds(project, 'routingNodes', 1).ids[0];
  const secondSegmentId = nextIds(project, 'routingSegments', 1).ids[0];
  const secondCableId = nextIds(project, 'routingCables', 1).ids[0];
  const portIds = nextIds(project, 'routingPorts', cable.roles.length).ids;
  const ports = cable.roles.map((role, i) => {
    const line = lines.get(role.lineId);
    return { id: portIds[i], label: line.label, kind: line.topology === 'classic' ? 'junction' : line.system === 'modbusRtu' ? 'busJunction' : line.system,
      signals: role.coreMap.map((core, j) => ({ signal: 'splice' + (j + 1), purpose: core.function })) };
  });
  const junction = { id: junctionId, label: spec.label.trim(), kind: 'junction', schemeId: first.schemeId,
    position: junctionPositionAt(first, last, firstWorld, point, canonicalAlong / span.lengthMm), ports,
    data: { serviceAccess: { status: access.status, location: access.location, note: access.note } } };
  const world = routingPointWorld(project, junction).xyzMm;
  if (!world || junctionDistance(world, point) > JUNCTION_EPS_MM) return junctionFailure('junctionPosition');
  let primary = cable.roles.findIndex(role => {
    const ends = junctionRoleEnds(cable, role);
    return junctionSameEnd(ends.from, cable.from) && junctionSameEnd(ends.to, cable.to);
  });
  if (primary < 0 && cable.roles.length > 1) return junctionFailure('junctionCores', 'from');
  if (primary < 0) primary = 0;
  const junctionEnd = { nodeId: junctionId, ...(ports[primary] ? { portId: ports[primary].id } : {}) };
  const changedLines = []; const firstRoles = []; const secondRoles = [];
  for (const [i, role] of cable.roles.entries()) {
    const roleEnd = { nodeId: junctionId, portId: ports[i].id }, line = lines.get(role.lineId);
    const changedLine = junctionSplitLine(line, cable, role, roleEnd);
    if (!changedLine) return junctionFailure('junctionUnsupported', 'routingLines.' + line.id);
    if (routingInputStamp(changedLine) !== routingInputStamp(line)) changedLines.push(changedLine);
    firstRoles.push({ ...structuredClone(role), coreMap: role.coreMap.map((core, j) => ({ ...structuredClone(core), to: { ...roleEnd, signal: ports[i].signals[j].signal } })) });
    secondRoles.push({ ...structuredClone(role), coreMap: role.coreMap.map((core, j) => ({ ...structuredClone(core), from: { ...roleEnd, signal: ports[i].signals[j].signal } })) });
  }
  const ownAllowance = cable.allowance || {}, other = Object.hasOwn(ownAllowance, 'otherInstalledAllowanceMm') ? ownAllowance.otherInstalledAllowanceMm : project.routingSettings?.otherInstalledAllowanceMm ?? null;
  const expanded = junctionRewriteWalk(cable.walk, segment.id, secondSegmentId, occurrence.walkIndex);
  const left = { ...structuredClone(cable), to: junctionEnd, walk: expanded.steps.slice(0, expanded.cutIndex), roles: firstRoles,
    allowance: { ...ownAllowance, endAllowanceMm: allowance.incomingEndMm, otherInstalledAllowanceMm: other } };
  const right = { ...structuredClone(cable), id: secondCableId, label: junctionCableLabel(project, cable, junction.label), from: junctionEnd, walk: expanded.steps.slice(expanded.cutIndex), roles: secondRoles,
    allowance: { ...ownAllowance, startAllowanceMm: allowance.outgoingStartMm, otherInstalledAllowanceMm: 0 } };
  if (cable.dcProtectionSnapshot || cable.dcProtectionEnd != null || cable.dcFaultCurrentA != null) {
    const unprotected = cable.dcProtectionEnd === 'to' ? left : right;
    delete unprotected.dcProtectionSnapshot;
    delete unprotected.dcProtectionEnd;
    // The old fault-current assessment covered another physical cable length.
    left.dcFaultCurrentA = null; right.dcFaultCurrentA = null;
  }
  const changedCables = affected.map(row => row.id === cable.id ? left : { ...structuredClone(row), walk: junctionRewriteWalk(row.walk, segment.id, secondSegmentId).steps });
  changedCables.push(right);
  const leftSegments = new Set(left.walk.map(step => step.segmentId));
  const rightSegments = new Set(right.walk.map(step => step.segmentId));
  const splitSegments = [{ ...structuredClone(segment), toNodeId: junctionId }, { ...structuredClone(segment), id: secondSegmentId, fromNodeId: junctionId }];
  const candidates = [...splitSegments, ...(project.routingSegments || []).filter(row => row.id !== segment.id && rightSegments.has(row.id))];
  const changedSegments = [];
  for (const original of candidates) {
    const row = structuredClone(original), layout = row.layout;
    if (layout && rightSegments.has(row.id)) {
      const hasRow = Array.isArray(layout.rows) && layout.rows.some(items => Array.isArray(items) && items.includes(cable.id));
      const hasExtra = layout.extraBeforeMm && Object.hasOwn(layout.extraBeforeMm, cable.id);
      if ((hasRow || hasExtra) && leftSegments.has(row.id)) return junctionFailure('junctionLayout', 'layout');
      if (hasRow) {
        if (layout.rows.some(items => Array.isArray(items) && items.includes(secondCableId))) return junctionFailure('junctionLayout', 'layout.rows');
        layout.rows = layout.rows.map(items => Array.isArray(items) ? items.map(id => id === cable.id ? secondCableId : id) : items);
      }
      if (hasExtra) {
        if (Object.hasOwn(layout.extraBeforeMm, secondCableId)) return junctionFailure('junctionLayout', 'layout.extraBeforeMm');
        layout.extraBeforeMm[secondCableId] = layout.extraBeforeMm[cable.id];
        delete layout.extraBeforeMm[cable.id];
      }
    }
    if (splitSegments.some(item => item.id === row.id) || JSON.stringify(row) !== JSON.stringify(original)) changedSegments.push(row);
  }
  const patch = { put: { routingNodes: [junction], routingSegments: changedSegments, routingCables: changedCables,
    ...(changedLines.length ? { routingLines: changedLines } : {}) } };
  const candidate = applyRoutingPatch(project, patch);
  if (candidate.problems.length) return junctionFailure('junctionInput', candidate.problems[0].field);
  const afterGeometry = buildRoutingGeometry(candidate.project);
  const leftPath = routingCablePath(candidate.project, left.id, afterGeometry); const rightPath = routingCablePath(candidate.project, right.id, afterGeometry);
  const prefixMm = oldPaths.get(cable.id).spans.slice(0, occurrence.walkIndex).reduce((sum, item) => sum + item.lengthMm, 0) + occurrence.alongMm;
  if (leftPath.lengthMm === null || rightPath.lengthMm === null || Math.abs(leftPath.lengthMm - prefixMm) > JUNCTION_EPS_MM || Math.abs(leftPath.lengthMm + rightPath.lengthMm - oldPaths.get(cable.id).lengthMm) > JUNCTION_EPS_MM) return junctionFailure('junctionPosition', 'walk');
  for (const row of affected) if (row.id !== cable.id) {
    const path = routingCablePath(candidate.project, row.id, afterGeometry);
    if (path.lengthMm === null || Math.abs(path.lengthMm - oldPaths.get(row.id).lengthMm) > JUNCTION_EPS_MM) return junctionFailure('junctionPosition', 'walk');
  }
  const affectedCableIds = [...affected.map(row => row.id), secondCableId];
  const changedRefs = new Set(['routingNodes:' + junctionId, 'routingSegments:' + segment.id, 'routingSegments:' + secondSegmentId, ...affectedCableIds.map(id => 'routingCables:' + id)]);
  if (afterGeometry.problems.some(issue => ['position', 'surface', 'forbidden', 'selfIntersection', 'requiredPoint', 'passage'].includes(issue.code) && issue.refs.some(ref => changedRefs.has(ref.collection + ':' + ref.id)))) return junctionFailure('junctionPosition');
  return { patch, problems: [], junctionId, cableIds: [cable.id, secondCableId], affectedCableIds, sourceStamp: routingInputStamp(project) };
}

export function splitCableAtJunction(project, input, options = {}) {
  if (options.expectedStamp !== undefined && options.expectedStamp !== routingInputStamp(project)) return { project, changed: false, ...junctionFailure('stale') };
  const prepared = routingJunctionPatch(project, input);
  if (prepared.problems.length) return { project, changed: false, ...prepared };
  return { ...prepared, ...applyRoutingPatch(project, prepared.patch, options) };
}
