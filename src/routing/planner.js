import { wallBodyGeometry } from "../wallBodyGeometry.js";
import { routingSeparationBetween, routingSharedSpan } from "./networkData.js";
import { routingPlannerCandidatePairs } from './plannerCandidates.js';
import { markPlace, planFractionToMm, schemeAnchorOriginMm, pointInOutline, wallHeightOf, schemeAnchorOf, applyRoutingPatch } from '../model.js';
import { routingInputStamp, routingIssue, routingConstraintValid, routingApplyProposal } from './model.js';
import { calculatePowerSupplyPlacement } from './calculations.js';
import { buildRoutingGeometry, routingFloorCrossings, routingPointWorld, routingEndpointFromMark, routingPassageStamp, routingPassageFits, routingCablePath, routingFloorStamp, routingPolylineDistance } from './geometry.js';

const routeEpsilon = .001;
const routeIdOrder = (a, b) => Number(a.id) - Number(b.id);
const routePointKey = node => [node.schemeId, node.position.xMm, node.position.yMm, node.position.zRef, node.position.offsetMm].join('/');
const routePairKey = (a, b) => a < b ? a + '>' + b : b + '>' + a;
const routeDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const routeIssue = (code, collection, id, field = '') => ({ ...routingIssue(code, field, [{ collection, id }]), key: ['routing', code, collection, id, field].join(':') });

/** cableIds/lineIds explicitly narrow the physical set; controls never create cables. */
export function buildRoutingInput(project, selection = {}) {
  let ids = selection.cableIds;
  if (!ids) ids = (project.routingCables || []).filter(c => !selection.lineIds || c.roles.some(r => selection.lineIds.includes(r.lineId))).map(c => c.id);
  ids = [...new Set(ids)].sort((a, b) => Number(a) - Number(b));
  const problems = [];
  if (!ids.length && !selection.draftIds?.length) problems.push(routingIssue('plannerSelection'));
  for (const id of ids) if (!project.routingCables?.some(c => c.id === id)) problems.push(routeIssue('reference', 'routingCables', id));
  return { input: { project: structuredClone(project), sourceStamp: routingInputStamp(project), selection: { ...structuredClone(selection), cableIds: ids }, problems }, problems };
}

function routeInside(point, polygon) {
  return pointInOutline(point, polygon) || polygon.some((a, i) => {
    const b = polygon[(i + 1) % polygon.length], length = routeDistance(a, b);
    return length > 0 && Math.abs((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)) < routeEpsilon * length && (point.x - a.x) * (point.x - b.x) + (point.y - a.y) * (point.y - b.y) <= routeEpsilon;
  });
}
function routeCuts(a, b, polygon) {
  const values = [];
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i], d = polygon[(i + 1) % polygon.length];
    const dx = b.x - a.x, dy = b.y - a.y, ex = d.x - c.x, ey = d.y - c.y, cross = dx * ey - dy * ex;
    if (Math.abs(cross) < 1e-9) continue;
    const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / cross, u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) values.push(t);
  }
  return values;
}
function routeOnSurface(a, b, surfaces, property) {
  const cuts = [...new Set([0, 1, ...surfaces.flatMap(s => routeCuts(a, b, s.points))])].sort((x, y) => x - y);
  return cuts.every((value, i) => {
    const t = i < cuts.length - 1 ? (value + cuts[i + 1]) / 2 : value;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    return surfaces.some(s => s[property] && routeInside(p, s.points));
  });
}
// Broad phase only: a query returns every intersecting box, never a truncated
// neighbour list. Exact surface, passage and separation predicates still decide.
function routeSpatialIndex() {
  const size=2000,buckets=new Map(),wide=new Set(),all=new Set();
  const cells=box=>({x0:Math.floor(box.minX/size),x1:Math.floor(box.maxX/size),y0:Math.floor(box.minY/size),y1:Math.floor(box.maxY/size)});
  return {
    add(item,points) {
      const box={minX:Math.min(...points.map(p=>p.x)),maxX:Math.max(...points.map(p=>p.x)),minY:Math.min(...points.map(p=>p.y)),maxY:Math.max(...points.map(p=>p.y))};
      const record={item,box};all.add(record);const range=cells(box);
      if((range.x1-range.x0+1)*(range.y1-range.y0+1)>4096) {wide.add(record);return;}
      for(let x=range.x0;x<=range.x1;x++)for(let y=range.y0;y<=range.y1;y++){const key=x+'/'+y;if(!buckets.has(key))buckets.set(key,new Set());buckets.get(key).add(record);}
    },
    query(points,margin=0) {
      const box={minX:Math.min(...points.map(p=>p.x))-margin,maxX:Math.max(...points.map(p=>p.x))+margin,minY:Math.min(...points.map(p=>p.y))-margin,maxY:Math.max(...points.map(p=>p.y))+margin};
      const range=cells(box);let matches;
      if((range.x1-range.x0+1)*(range.y1-range.y0+1)>4096)matches=all;
      else {matches=new Set(wide);for(let x=range.x0;x<=range.x1;x++)for(let y=range.y0;y<=range.y1;y++)for(const r of buckets.get(x+'/'+y)||[])matches.add(r);}
      return [...matches].filter(r=>r.box.minX<=box.maxX&&r.box.maxX>=box.minX&&r.box.minY<=box.maxY&&r.box.maxY>=box.minY).map(r=>r.item);
    }
  };
}
function routeCompare(a, b) {
  for (let i = 0; i < 4; i++) if (Math.abs(a[i] - b[i]) > 1e-7) return a[i] - b[i];
  return a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0;
}
function routeTurn(a, b, c) {
  if (!a || !b || !c) return 0;
  const u = { x: b.x-a.x, y: b.y-a.y, z: b.z-a.z }, v = { x: c.x-b.x, y: c.y-b.y, z: c.z-b.z };
  const first = Math.hypot(u.x,u.y,u.z), last = Math.hypot(v.x,v.y,v.z);
  return first < routeEpsilon || last < routeEpsilon || (u.x*v.x+u.y*v.y+u.z*v.z)/(first*last) > 1-1e-9 ? 0 : 1;
}
class RouteQueue {
  constructor() { this.items = []; }
  push(value) {
    let i = this.items.push(value) - 1;
    while (i) { const parent = (i-1)>>1; if (routeCompare(this.items[parent].cost, value.cost) <= 0) break; this.items[i] = this.items[parent]; i = parent; }
    this.items[i] = value;
  }
  pop() {
    const result = this.items[0], end = this.items.pop();
    if (this.items.length) {
      let i = 0;
      while (i*2+1 < this.items.length) { let child = i*2+1; if (child+1 < this.items.length && routeCompare(this.items[child+1].cost, this.items[child].cost)<0) child++; if (routeCompare(end.cost,this.items[child].cost)<=0) break; this.items[i]=this.items[child]; i=child; }
      this.items[i]=end;
    }
    return result;
  }
}

/** Pure, deterministic heuristic. Progress timing belongs to the session, never to the proposal. */
export async function planRouting(input, { signal, onProgress, maxOperations = 2000000, maxVertices = 12000, maxEdges = 120000 } = {}) {
  const project = input.project, selection = input.selection;
  const proposal = { sourceStamp: input.sourceStamp, status: 'ready', patch: null, preview: { routes: [], orders: [], connections: [] }, requiredConfirmations: [], unrouted: [], diagnostics: [...input.problems] };
  let phase='prepare';
  let completed = 0; let operations = 0; let sliceStart = performance.now();
  const total = selection.cableIds.length;
  async function checkpoint(force = false) {
    if (signal?.aborted) throw 'cancelled';
    if (++operations > maxOperations) throw 'resourceLimit';
    const elapsed = performance.now() - sliceStart;
    if (force || elapsed >= 8) {
      onProgress?.({ completed, total, operations, phase, chunkMs: elapsed });
      await new Promise(resolve => setTimeout(resolve, 0));
      sliceStart = performance.now();
      if (signal?.aborted) throw 'cancelled';
    }
  }
  const stop = code => { proposal.status = code; proposal.patch = null; proposal.unrouted=selection.cableIds.map(cableId=>({cableId,code:code==='resourceLimit'?'plannerLimit':'plannerCancelled'})); proposal.diagnostics.push(routingIssue(code === 'resourceLimit' ? 'plannerLimit' : 'plannerCancelled')); return proposal; };
  try {
    await checkpoint(true);
    const selected = new Set(selection.cableIds);
    let cables = (project.routingCables || []).filter(c => selected.has(c.id)).sort((a, b) => Number(a.roles[0]?.lineId || 0)-Number(b.roles[0]?.lineId || 0) || routeIdOrder(a,b));
    const nodes = new Map((project.routingNodes || []).map(n => [n.id, structuredClone(n)]));
    const lines = new Map((project.routingLines || []).map(l => [l.id, l]));
    const segments = new Map((project.routingSegments || []).map(s => [s.id, s]));
    // Подпись принятого решения охватывает весь путь обоих кабелей, а не
    // только непосредственно пересекающиеся участки.
    const acceptedDecisions = (project.routingDecisions || []).filter(decision => decision.project?.status === 'accepted');
    const decidedCables = new Set(acceptedDecisions.flatMap(decision => decision.cableIds || []));
    const decidedSegments = new Set(acceptedDecisions.flatMap(decision => decision.segmentIds || []));
    for (const cable of project.routingCables || []) if (decidedCables.has(cable.id)) for (const step of cable.walk) decidedSegments.add(step.segmentId);
    const protectedSegment = segment => !!segment && (segment.locked || !!segment.layout || decidedSegments.has(segment.id));
    const segmentAcceptsCable = (segment, cableId) => !segment?.layout?.rows?.length || segment.layout.rows.some(row => row.includes(cableId));
    const endpointIds = new Set(cables.flatMap(c => [c.from.nodeId, c.to.nodeId]));
    const nodeUpdates = new Map();
    for (const id of [...endpointIds, ...(selection.draftIds || [])]) {
      await checkpoint();
      const node = nodes.get(id);
      if (!node) { proposal.diagnostics.push(routeIssue('reference','routingNodes',id)); continue; }
      if (node.host?.markId && node.host.binding !== 'ledAlong') {
        const mark = project.marks?.find(m => m.id === node.host.markId), place = mark && markPlace(project, mark), point = place?.points?.[0];
        const mm = point && planFractionToMm(project, mark.schemeId, point);
        if (!mm) { proposal.diagnostics.push(routeIssue(mark ? 'scale' : 'reference','routingNodes',id,'host.markId')); continue; }
        if (node.data?.connectionDraft) {
          proposal.diagnostics.push(routeIssue('connectionPosition','routingNodes',id,'data.connection'));
          continue;
        }
        // Установка могла появиться уже после подключения. Перепрокладка
        // предлагает действующую точку и сохраняет выбранную высоту узла.
        if (node.host.geometryContract === 'mounting' || mark.mounting || place.object?.mounting) {
          const endpoint = routingEndpointFromMark(project, mark.id, node.position?.offsetMm, { connectionPointId: node.host.connectionPointId });
          if (!endpoint || endpoint.host.geometryContract !== 'mounting' || (endpoint.host.connectionPointId ?? null) !== (node.host.connectionPointId ?? null)) {
            proposal.diagnostics.push(routeIssue('connectionPosition','routingNodes',id,'host.connectionPointId'));
            continue;
          }
          node.schemeId = endpoint.schemeId;
          node.position = node.host.connectionPointId ? endpoint.position : { ...node.position, xMm: endpoint.position.xMm, yMm: endpoint.position.yMm };
          node.host = { ...node.host, ...endpoint.host };
        } else {
          node.schemeId = mark.schemeId;
          node.position = { ...node.position, xMm: mm.x, yMm: mm.y };
          node.host = { ...node.host, geometryStamp: routingInputStamp(point) };
        }
        if (routingInputStamp(node) !== routingInputStamp(project.routingNodes.find(n=>n.id===id))) nodeUpdates.set(id,node);
      }
    }
    for(const cable of project.routingCables||[]) if(!selected.has(cable.id)) {
      const affected=[cable.from.nodeId,cable.to.nodeId,...cable.walk.flatMap(step=>{const segment=segments.get(step.segmentId);return segment?[segment.fromNodeId,segment.toNodeId]:[];})].some(id=>nodeUpdates.has(id));
      if(affected)proposal.diagnostics.push(routeIssue('plannerSharedEndpoint','routingCables',cable.id));
    }
    const shell = { schemes: project.schemes, rooms: project.rooms, outlines: project.outlines, walls: project.walls, routingSettings: project.routingSettings, routingNodes: [], routingSegments: [], routingCables: [], routingLines: [], routingConstraints: [] };
    const foundation=buildRoutingGeometry(shell);
    const surfaces=foundation.surfaces;
    const geometryIndex=new Map(project.schemes.map(s=>[s.id,routeSpatialIndex()]));
    for(const surface of surfaces)geometryIndex.get(surface.schemeId).add({kind:'surface',value:surface},surface.points);
    for(const obstacle of foundation.obstacles)if(obstacle.kind==='wall'&&obstacle.geometry.pointsMm.length)geometryIndex.get(obstacle.schemeId).add({kind:'wall',value:project.walls.find(w=>w.id===obstacle.id)},obstacle.geometry.pointsMm);
    for(const constraint of project.routingConstraints||[])if(constraint.kind==='forbiddenZone'&&constraint.geometry?.pointsMm?.length)geometryIndex.get(constraint.schemeId)?.add({kind:'constraint',value:constraint},constraint.geometry.pointsMm);
    for(const constraint of project.routingConstraints||[])if(!routingConstraintValid(constraint))proposal.diagnostics.push(routeIssue('input','routingConstraints',constraint.id,'geometry'));
    const wallFaces=[];
    for(const sourceWall of project.walls||[]) {
      if (!(Number(sourceWall.thicknessMm) > 0)) continue;
      const wall=wallBodyGeometry(sourceWall);
      const length=routeDistance(wall.aMm,wall.bMm);if(!length || wall.heightMm===0)continue;
      const normal={x:-(wall.bMm.y-wall.aMm.y)/length,y:(wall.bMm.x-wall.aMm.x)/length};
      for(const side of [-1,1]) {
        const shift=(wall.thicknessMm/2+1)*side;
        const a={x:wall.aMm.x+normal.x*shift,y:wall.aMm.y+normal.y*shift},b={x:wall.bMm.x+normal.x*shift,y:wall.bMm.y+normal.y*shift};
        const points=[{x:a.x+normal.x*.1,y:a.y+normal.y*.1},{x:b.x+normal.x*.1,y:b.y+normal.y*.1},{x:b.x-normal.x*.1,y:b.y-normal.y*.1},{x:a.x-normal.x*.1,y:a.y-normal.y*.1}];
        wallFaces.push({schemeId:wall.schemeId,a,b,points,hasWall:true,heightMm:wall.heightMm??wallHeightOf(project,wall)});
      }
    }
    const wallAllowed=(a,b)=>{
      if(a.schemeId!==b.schemeId)return false;
      const first=routingPointWorld(project,a,{surfaces}),last=routingPointWorld(project,b,{surfaces});if(!first.xyzMm||!last.xyzMm)return false;
      const base=first.source.baseMm;
      const faces=wallFaces.filter(f=>f.schemeId===a.schemeId&&Number.isFinite(f.heightMm)&&Math.min(first.xyzMm.z,last.xyzMm.z)>=base&&Math.max(first.xyzMm.z,last.xyzMm.z)<=base+f.heightMm);
      return routeOnSurface({x:a.position.xMm,y:a.position.yMm},{x:b.position.xMm,y:b.position.yMm},faces,'hasWall');
    };
    const floors = new Map(project.schemes.map(s => [s.id, { surfaces: surfaces.filter(p=>p.schemeId===s.id), obstacles: (project.routingConstraints || []).filter(c=>c.schemeId===s.id) }]));
    const lineUpdates = new Map();
    const endpointKey = end => end.nodeId + '/' + end.portId;
    const endpointOrder = (a,b) => Number(a.nodeId)-Number(b.nodeId) || Number(a.portId)-Number(b.portId);
    const sameEnd = (a,b) => endpointKey(a)===endpointKey(b);
    for(const line of [...lines.values()].sort(routeIdOrder)) {
      await checkpoint();
      const owned=cables.filter(c=>c.roles.some(r=>r.lineId===line.id)&&c.status==='connected');
      if(!owned.length || line.topology==='classic') continue;
      const fixed=line.system==='modbusRtu' && (line.settings.modbus?.segments?.length || line.settings.busOrder?.length);
      const automatic=selection.connections!=='keep' && !fixed && (line.system==='modbusRtu' || line.topology==='chain' || line.system==='dali'&&line.topology==='tree'&&selection.connections==='auto'&&owned.every(c=>sameEnd(c.from,line.source)));
      if(!automatic) {
        proposal.preview.orders.push({lineId:line.id,system:line.system,kind:'fixed',endpoints:(line.settings.modbus?.segments||[]).flatMap(segment=>segment.points.map(({nodeId,portId})=>({nodeId,portId})))});
        continue;
      }
      const all=(project.routingCables||[]).filter(c=>c.status==='connected'&&c.roles.some(r=>r.lineId===line.id));
      const blocked=all.length!==owned.length || line.settings.modbus?.repeaters?.length || owned.some(c=>c.roles.length!==1);
      const byTarget=new Map(owned.map(c=>[endpointKey(c.to),c]));
      if(blocked || byTarget.size!==line.members.length || line.members.some(end=>!byTarget.has(endpointKey(end)))) {
        proposal.diagnostics.push(routeIssue('plannerConnections','routingLines',line.id));continue;
      }
      const endpoints=[line.source,...line.members].map(({nodeId,portId})=>({nodeId,portId}));
      const positions=new Map();
      for(const end of endpoints) {
        const point=routingPointWorld(project,nodes.get(end.nodeId),{surfaces});
        if(!point.xyzMm) proposal.diagnostics.push(...point.problems); else positions.set(endpointKey(end),point.xyzMm);
      }
      if(endpoints.some(end=>!positions.has(endpointKey(end)))) continue;
      const distance=(a,b)=>routeDistance(positions.get(endpointKey(a)),positions.get(endpointKey(b)));
      const remaining=endpoints.slice(1).sort(endpointOrder),order=[endpoints[0]],parent=new Map();
      if(line.system==='dali'&&line.topology==='tree') {
        // Prim insertion into the admitted electrical tree. The physical cable IDs
        // remain attached to their recipients; shared geometric nodes never join cores.
        while(remaining.length) {
          let best=null;
          for(const end of remaining) for(const source of order) {
            await checkpoint();
            const cost=distance(source,end);
            if(!best || cost<best.cost-routeEpsilon || Math.abs(cost-best.cost)<routeEpsilon&&(endpointOrder(end,best.end)<0 || sameEnd(end,best.end)&&endpointOrder(source,best.source)<0)) best={end,source,cost};
          }
          parent.set(endpointKey(best.end),best.source);order.push(best.end);remaining.splice(remaining.indexOf(best.end),1);
        }
      } else {
        // Cheapest insertion, followed by deterministic 2-opt; source never moves.
        while(remaining.length) {
          let best=null;
          for(const end of remaining) for(let slot=1;slot<=order.length;slot++) {
            await checkpoint();
            const before=order[slot-1],after=order[slot];
            const cost=distance(before,end)+(after?distance(end,after)-distance(before,after):0);
            if(!best||cost<best.cost-routeEpsilon||Math.abs(cost-best.cost)<routeEpsilon&&(endpointOrder(end,best.end)<0||sameEnd(end,best.end)&&slot<best.slot)) best={end,slot,cost};
          }
          order.splice(best.slot,0,best.end);remaining.splice(remaining.indexOf(best.end),1);
        }
        let improved=true;
        while(improved) {
          improved=false;
          for(let first=1;first<order.length-1&&!improved;first++) for(let last=first+1;last<order.length;last++) {
            await checkpoint();
            const old=distance(order[first-1],order[first])+(order[last+1]?distance(order[last],order[last+1]):0);
            const next=distance(order[first-1],order[last])+(order[last+1]?distance(order[first],order[last+1]):0);
            if(next<old-routeEpsilon) {order.splice(first,last-first+1,...order.slice(first,last+1).reverse());improved=true;break;}
          }
        }
        for(let i=1;i<order.length;i++) parent.set(endpointKey(order[i]),order[i-1]);
      }
      const changes=[];
      for(const target of order.slice(1)) {
        const cable=byTarget.get(endpointKey(target)),source=parent.get(endpointKey(target));
        if(sameEnd(cable.from,source)) continue;
        const incompatible=decidedCables.has(cable.id) || cable.walk.some(step=>protectedSegment(segments.get(step.segmentId))) || cable.roles[0].coreMap.some(core=>core.from&&!sameEnd(core.from,cable.from)||core.to&&!sameEnd(core.to,cable.to));
        if(incompatible) {proposal.diagnostics.push(routeIssue('plannerConnections','routingCables',cable.id));continue;}
        const roles=cable.roles.map(role=>({...role,coreMap:role.coreMap.map(core=>({...core,...(core.from?{from:{...core.from,...source}}:{}),...(core.to?{to:{...core.to,...target}}:{})}))}));
        const next={...cable,from:{...source},to:{...target},roles};
        changes.push(next);
        proposal.preview.connections.push({cableId:cable.id,before:{from:cable.from,to:cable.to},after:{from:next.from,to:next.to}});
      }
      for(const cable of changes) cables=cables.map(c=>c.id===cable.id?cable:c);
      if(line.system==='modbusRtu') {
        const next={...line,topology:'chain',settings:{...line.settings,modbus:{...line.settings.modbus,segments:[{points:order.map(end=>({...end,terminated:null,terminationOhm:null,unitLoad:null,passport:''}))}]}}};
        lineUpdates.set(line.id,next);lines.set(line.id,next);
      }
      proposal.preview.orders.push({lineId:line.id,system:line.system,kind:line.system==='dali'&&line.topology==='tree'?'tree':'chain',endpoints:order});
      const rank=new Map(order.map((end,i)=>[endpointKey(end),i]));
      const ordered=cables.filter(c=>owned.some(o=>o.id===c.id)).sort((a,b)=>(rank.get(endpointKey(a.to))||0)-(rank.get(endpointKey(b.to))||0)||routeIdOrder(a,b));
      let index=0;cables=cables.map(c=>owned.some(o=>o.id===c.id)?ordered[index++]:c);
    }
    const methods = new Map();
    for (const cable of cables) {
      await checkpoint();
      const line = lines.get(cable.roles[0]?.lineId), mount = selection.mount || line?.settings?.mount;
      if (!mount || !['floor','ceiling','absolute'].includes(mount.zRef) || !Number.isFinite(mount.offsetMm) || mount.zRef!=='absolute' && mount.offsetMm<0) { proposal.diagnostics.push(routeIssue('plannerProfile','routingCables',cable.id,'mount')); continue; }
      methods.set(cable.id, mount);
      const sourceNode=nodes.get(cable.from.nodeId),targetNode=nodes.get(cable.to.nodeId);
      if(sourceNode&&targetNode&&sourceNode.schemeId!==targetNode.schemeId) {
        const datums=[sourceNode.schemeId,targetNode.schemeId].map(id=>project.routingSettings?.floorDatums?.find(d=>d.schemeId===id));
        if(datums.some(d=>!d||!Number.isFinite(d.baseMm))) proposal.diagnostics.push(routeIssue('datum','routingCables',cable.id));
        else {
          if(datums.some(d=>!schemeAnchorOf(project,d.schemeId)||!d.alignmentConfirmed||d.geometryStamp!==routingFloorStamp(project,d.schemeId))) proposal.diagnostics.push(routeIssue('alignment','routingCables',cable.id));
          const lower=datums[0].baseMm<datums[1].baseMm?datums[0]:datums[1];
          if(!Number.isFinite(lower.slabMm)) proposal.diagnostics.push(routeIssue('slab','routingCables',cable.id));
        }
      }
      for (const end of [cable.from,cable.to]) {
        const n = nodes.get(end.nodeId), point = routingPointWorld(project,n,{surfaces});
        if (!point.xyzMm) proposal.diagnostics.push(...point.problems);
      }
      const ends=[sourceNode,targetNode].map(node=>routingPointWorld(project,node,{surfaces}).xyzMm);
      if(ends.every(Boolean)) proposal.diagnostics.push(...routingFloorCrossings(project,sourceNode.schemeId,targetNode.schemeId,ends).problems);
    }
    if (proposal.diagnostics.length) { proposal.status='blocked'; return proposal; }
    const counters = new Map();
    const mint = collection => {
      if (!counters.has(collection)) counters.set(collection, Math.max(Number(project.counters?.['#'+collection])||0,...(project[collection]||[]).map(item=>Number(item.id))));
      const id = counters.get(collection)+1; counters.set(collection,id); return String(id);
    };
    const put = { routingNodes: [], routingSegments: [], routingCables: [] };
    const materialNodes = new Map();
    for (const node of nodes.values()) if(node.position && !materialNodes.has(routePointKey(node))) materialNodes.set(routePointKey(node),node.id);
    const physicalEdges = new Map();
    for(const segment of segments.values()) {const key=routePairKey(segment.fromNodeId,segment.toNodeId);physicalEdges.set(key+'|'+(segment.passageId||''),segment);if(!segment.passageId)physicalEdges.set(key,segment);}
    const occupied = []; const occupiedByKey=new Map(); const occupiedSpatial=routeSpatialIndex();
    const occupy=span=>{occupied.push(span);if(!span.reusableOnly) occupiedSpatial.add(span,span.geometry.points);if(!span.reuseForbidden){const key=routePairKey(routePointKey(span.a),routePointKey(span.b));if(!occupiedByKey.has(key)) occupiedByKey.set(key,[]);occupiedByKey.get(key).push(span);}};
    const systemsCache=new Map();
    const systemsOf = cable => {if(!systemsCache.has(cable.id)) systemsCache.set(cable.id,[...new Set(cable.roles.map(r=>lines.get(r.lineId)?.system).filter(Boolean))]);return systemsCache.get(cable.id);};
    const differentSystems = (a,b) => a.some(x=>b.some(y=>x!==y));
    const allSystems=[...new Set((project.routingCables||[]).flatMap(systemsOf))];
    if ((project.routingCables||[]).length>1 && cables.some(c=>!Number.isFinite(routingSeparationBetween(project,systemsOf(c),allSystems).distanceMm))) {
      proposal.diagnostics.push(routingIssue('distanceMissing','systemDistanceMm'));proposal.status='blocked';return proposal;
    }
    for(const cable of cables) {const systems=systemsOf(cable);if(systems.some((a,i)=>systems.slice(i+1).some(b=>routingSeparationBetween(project,[a],[b]).sharedCable==="forbidden")))proposal.diagnostics.push(routeIssue("sharedCableForbidden","routingCables",cable.id));}
    for (const segment of segments.values()) if(protectedSegment(segment) && [segment.fromNodeId,segment.toNodeId].some(id=>nodeUpdates.has(id))) proposal.diagnostics.push(routeIssue('plannerLocked','routingSegments',segment.id));
    if(proposal.diagnostics.length) {proposal.status='blocked';return proposal;}
    const edgeCache = new Map();
    const edgeGeometry = (a,b,systems) => {
      const key=routePairKey(routePointKey(a),routePointKey(b))+'|'+systems.join(',');
      if(edgeCache.has(key)) {
        const stored=edgeCache.get(key);
        return stored;
      }
      const first=routingPointWorld(project,a,{surfaces}).xyzMm,last=routingPointWorld(project,b,{surfaces}).xyzMm;
      if(!first||!last){edgeCache.set(key,null);return null;}
      const crossed = routingFloorCrossings(project,a.schemeId,b.schemeId,[first,last]);
      if (crossed.problems.length) {edgeCache.set(key,null);return null;}
      const nearby=[];
      for(const schemeId of crossed.schemeIds) {
        const origin=schemeAnchorOriginMm(project,schemeId);
        nearby.push(...geometryIndex.get(schemeId).query([first,last].map(p=>({x:p.x-origin.x,y:p.y-origin.y}))));
      }
      const limits=nearby.filter(r=>r.kind==='constraint'&&(!r.value.settings.system||systems.includes(r.value.settings.system))).map(r=>r.value);
      const outlineIds=new Set(nearby.filter(r=>r.kind==='surface').map(r=>r.value.outlineId));
      const testProject={...shell,walls:nearby.filter(r=>r.kind==='wall').map(r=>r.value),outlines:project.outlines.filter(o=>outlineIds.has(o.id)),routingConstraints:limits,routingNodes:[{...a,id:'1',host:undefined},{...b,id:'2',host:undefined}],routingSegments:[{id:'1',fromNodeId:'1',toNodeId:'2',locked:false}],routingLines:systems.map((system,index)=>({id:String(index+1),system})),routingCables:[{id:'1',from:{nodeId:'1'},to:{nodeId:'2'},walk:[{segmentId:'1',reverse:false}],roles:systems.map((system,index)=>({lineId:String(index+1),coreMap:[]})),status:'reserve'}]};
      const geometry=buildRoutingGeometry(testProject), segment=geometry.segments[0];
      const faults=geometry.problems.filter(p=>!['hostStale'].includes(p.code));
      const passageFaults=faults.filter(p=>p.code==='passage');
      const crossings=[];
      let result=segment?.lengthMm!=null && faults.every(p=>p.code==='passage') ? {...segment,from:routePointKey(a),crossings} : null;
      const localPosition=(point,schemeId)=>{const origin=schemeAnchorOriginMm(project,schemeId);return {xMm:point.x-origin.x,yMm:point.y-origin.y,zRef:'absolute',offsetMm:point.z};};
      if(result) for(const wallId of new Set(passageFaults.flatMap(p=>p.refs.filter(r=>r.collection==='walls').map(r=>r.id)))) {
        const wall=project.walls.find(w=>w.id===wallId),obstacle=geometry.obstacles.find(o=>o.kind==='wall'&&o.id===wallId);
        let found=false;
        for(let i=1;i<segment.points.length;i++) {
          const start=segment.points[i-1],end=segment.points[i],origin=schemeAnchorOriginMm(project,wall.schemeId);
          const aLocal={x:start.x-origin.x,y:start.y-origin.y}; const bLocal={x:end.x-origin.x,y:end.y-origin.y};
          const cuts=routeCuts(aLocal,bLocal,obstacle.geometry.pointsMm).sort((a,b)=>a-b);
          if(cuts.length<2 || cuts[0]<=0 || cuts.at(-1)>=1) continue;
          const margin=Math.min(.001,1/routeDistance(start,end));
          const at=t=>({x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z:start.z+(end.z-start.z)*t});
          const entry=at(Math.max(0,cuts[0]-margin)),exit=at(Math.min(1,cuts.at(-1)+margin));
          crossings.push({schemeId:wall.schemeId,entry,exit,geometry:{wallId,entry:localPosition(entry,wall.schemeId),exit:localPosition(exit,wall.schemeId),widthMm:null,heightMm:null}});found=true;
        }
        if(!found) result=null;
      }
      if(result && crossed.crossings.length) {
        const start=segment.points[0],end=segment.points.at(-1),dz=end.z-start.z;
        const at=z=>{const t=(z-start.z)/dz;return t>=0&&t<=1?{x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z}:null;};
        for(const {lower,upper,lowMm,highMm} of crossed.crossings) {
          const low=at(lowMm),high=at(highMm);
          if(!dz||!low||!high){result=null;break;}
          const upward=dz>0,entry=upward?low:high,exit=upward?high:low,schemeId=upward?lower.schemeId:upper.schemeId,toSchemeId=upward?upper.schemeId:lower.schemeId;
          crossings.push({schemeId,toSchemeId,entry,exit,geometry:{toSchemeId,entry:localPosition(entry,schemeId),exit:localPosition(exit,toSchemeId),widthMm:null,heightMm:null}});
        }
      }
      if(result) for(const crossing of crossings) {
        const same=(project.routingConstraints||[]).find(c=>{
          if(c.kind!=='passage'||![c.geometry.entry,c.geometry.exit].every(Boolean)||![c.geometry.widthMm,c.geometry.heightMm].every(Number.isFinite))return false;
          const sameHost = crossing.geometry.wallId ? c.schemeId===crossing.schemeId && c.geometry.wallId===crossing.geometry.wallId
            : !c.geometry.wallId && typeof c.geometry.toSchemeId==='string' && typeof crossing.geometry.toSchemeId==='string' && c.schemeId!==c.geometry.toSchemeId && crossing.schemeId!==crossing.geometry.toSchemeId && [c.schemeId,c.geometry.toSchemeId].includes(crossing.schemeId) && [c.schemeId,c.geometry.toSchemeId].includes(crossing.geometry.toSchemeId);
          if(!sameHost)return false;
          const entry=routingPointWorld(project,{schemeId:c.schemeId,position:c.geometry.entry},{surfaces}).xyzMm;
          const exit=routingPointWorld(project,{schemeId:c.geometry.toSchemeId||c.schemeId,position:c.geometry.exit},{surfaces}).xyzMm;
          return routingPassageFits([crossing.entry,crossing.exit],c,{entry,exit});
        });
        crossing.existing=same||null;
        crossing.confirmed=!!(same?.confirmation.confirmed&&same.confirmation.geometryStamp===routingPassageStamp(project,same));
        crossing.key=same?'existing:'+same.id:routingInputStamp({schemeId:crossing.schemeId,geometry:crossing.geometry});
      }
      if(result && a.schemeId===b.schemeId && a.position.zRef==='floor' && b.position.zRef==='floor') {
        const first={x:a.position.xMm,y:a.position.yMm},last={x:b.position.xMm,y:b.position.yMm};
        if(!routeOnSurface(first,last,floors.get(a.schemeId).surfaces,'hasFloor')) result=null;
      }
      if(edgeCache.size>=maxEdges) throw 'resourceLimit';
      edgeCache.set(key,result); return result;
    };
    // Старый путь выбранного кабеля можно использовать повторно, но он не
    // должен блокировать совместную перепрокладку других выбранных линий.
    // Ручные раскладки и принятые решения остаются на своих участках.
    phase='corridors';
    const existingGeometry = new Map(buildRoutingGeometry(project, { constraints: false }).segments.map(segment => [segment.id, segment]));
    for (const cable of project.routingCables || []) for(const step of cable.walk) {
      await checkpoint();
      const segment=segments.get(step.segmentId),a=segment&&nodes.get(segment.fromNodeId),b=segment&&nodes.get(segment.toNodeId);
      const manualHeight = segment && [segment.fromNodeId,segment.toNodeId].some(id=>id!==cable.from.nodeId&&id!==cable.to.nodeId&&nodes.get(id)?.data?.heightOverride);
      const reusableOnly = selected.has(cable.id) && !protectedSegment(segment) && !manualHeight;
      if(!a?.position || !b?.position) { if(!reusableOnly) proposal.diagnostics.push(routeIssue('plannerObstacleUnknown','routingSegments',step.segmentId)); continue; }
      const geometry=edgeGeometry(a,b,systemsOf(cable));
      const reusable=geometry && !geometry.crossings?.some(c=>!c.confirmed);
      if(reusableOnly) { if(reusable) occupy({a,b,geometry,systems:systemsOf(cable),segment,reusableOnly:true}); continue; }
      const actual=existingGeometry.get(segment.id);
      if(!actual?.points || actual.points.length<2 || !actual.points.every(point=>[point.x,point.y,point.z].every(Number.isFinite))) {proposal.diagnostics.push(routeIssue('plannerObstacleUnknown','routingSegments',segment.id));continue;}
      occupy({a,b,geometry:actual,systems:systemsOf(cable),segment,reuseForbidden:!reusable});
    }
    if(proposal.diagnostics.length) {proposal.status='blocked';return proposal;}
    function materialNode(node, preferred) {
      if(preferred) { if(nodeUpdates.has(preferred)) return preferred; return preferred; }
      const key=routePointKey(node);
      if(!materialNodes.has(key)) { const id=mint('routingNodes'); materialNodes.set(key,id); put.routingNodes.push({id,label:'',kind:'waypoint',schemeId:node.schemeId,position:node.position}); }
      return materialNodes.get(key);
    }
    const distanceAllowed=(geometry,systems,cableId)=>{
      const radius=Math.max(routeEpsilon,routingSeparationBetween(project,systems,allSystems).distanceMm||0);
      return !occupiedSpatial.query(geometry.points,radius).some(span=>{const rule=routingSeparationBetween(project,systems,span.systems),shared=routingSharedSpan(geometry.points,span.geometry.points);return !Number.isFinite(rule.distanceMm)||routingPolylineDistance(geometry.points,span.geometry.points)+routeEpsilon<rule.distanceMm||shared&&(rule.sharedPath!=="allowed"||!segmentAcceptsCable(span.segment,cableId));});
    };
    const passageIds=new Map();
    const passageId=crossing=>{
      if(passageIds.has(crossing.key)) return passageIds.get(crossing.key);
      const existing=crossing.existing;
      const record=existing?structuredClone(existing):{id:mint('routingConstraints'),kind:'passage',schemeId:crossing.schemeId,geometry:structuredClone(crossing.geometry),settings:{},confirmation:{confirmed:false}};
      passageIds.set(crossing.key,record.id);
      if(!crossing.confirmed) {
        (put.routingConstraints ||= []).push(record);
        proposal.requiredConfirmations.push({constraintId:record.id,kind:'passage',schemeId:record.schemeId,geometry:structuredClone(record.geometry),geometryStamp:routingPassageStamp(project,record),...(existing?{existing:true}:{})});
      }
      return record.id;
    };
    const usedSegments=new Set(); const materialSegments=new Map(segments);
    const fixedGeometryCache = new Map();
    const existingFixedGeometry = (segment, systems) => {
      const key=segment.id+'|'+systems.join(',');
      if(fixedGeometryCache.has(key)) return fixedGeometryCache.get(key);
      const passage=(project.routingConstraints||[]).find(c=>c.id===segment.passageId&&c.kind==='passage');
      const actual=existingGeometry.get(segment.id),a=nodes.get(segment.fromNodeId),b=nodes.get(segment.toNodeId);
      let result=null;
      const entry=passage?.geometry.entry&&routingPointWorld(project,{schemeId:passage.schemeId,position:passage.geometry.entry},{surfaces}).xyzMm;
      const exit=passage?.geometry.exit&&routingPointWorld(project,{schemeId:passage.geometry.toSchemeId||passage.schemeId,position:passage.geometry.exit},{surfaces}).xyzMm;
      if(passage && [passage.geometry.widthMm,passage.geometry.heightMm].every(value=>Number.isFinite(value)&&value>0) && actual?.points?.length>=2 && a?.position && b?.position && routingPassageFits(actual.points,passage,{entry,exit})) {
        const testProject={...shell,routingNodes:[{...a,host:undefined},{...b,host:undefined}],routingSegments:[segment],
          routingCables:[{id:'1',from:{nodeId:a.id},to:{nodeId:b.id},walk:[{segmentId:segment.id,reverse:false}],roles:systems.map((system,index)=>({lineId:String(index+1),coreMap:[]})),status:'reserve'}],
          routingLines:systems.map((system,index)=>({id:String(index+1),system})),
          routingConstraints:[passage,...(project.routingConstraints||[]).filter(c=>c.kind==='forbiddenZone')]};
        const checked=buildRoutingGeometry(testProject);
        const pending=checked.problems.filter(issue=>['passage','passageStale'].includes(issue.code)&&issue.refs.some(ref=>ref.collection==='routingConstraints'&&ref.id===passage.id));
        if(checked.problems.length===pending.length) result={...actual,from:routePointKey(a),crossings:pending.length?[{schemeId:passage.schemeId,geometry:passage.geometry,existing:passage,confirmed:false,key:'existing:'+passage.id}]:[]};
      }
      fixedGeometryCache.set(key,result);return result;
    };
    for (const cable of cables) {
      phase='routing';
      await checkpoint(true);
      let interrupted = false;
      const diagnosticStart = proposal.diagnostics.length;
      try {
      const mount=methods.get(cable.id),systems=systemsOf(cable), vertices=new Map();
      const mountPosition={zRef:mount.zRef,offsetMm:mount.offsetMm};
      function vertex(node) {
        const key=routePointKey(node);
        if(!vertices.has(key)) { if(vertices.size>=maxVertices) throw 'resourceLimit'; vertices.set(key,{...node,key,edges:[]}); }
        return key;
      }
      const from=nodes.get(cable.from.nodeId),to=nodes.get(cable.to.nodeId);
      const start=vertex(from),end=vertex(to);
      const projectMount=node=>({...node,host:undefined,position:{xMm:node.position.xMm,yMm:node.position.yMm,...mountPosition}});
      vertex(projectMount(from));vertex(projectMount(to));
      if(from.schemeId!==to.schemeId) {
        for(const [a,b] of [[from,to],[to,from]]) {
          const startOrigin=schemeAnchorOriginMm(project,a.schemeId); const endOrigin=schemeAnchorOriginMm(project,b.schemeId);
          vertex({schemeId:b.schemeId,position:{xMm:a.position.xMm+startOrigin.x-endOrigin.x,yMm:a.position.yMm+startOrigin.y-endOrigin.y,...mountPosition}});
        }
      }
      const mountStart=routePointKey(projectMount(from)); const mountEnd=routePointKey(projectMount(to));
      const must=[mountStart];
      for(const node of [projectMount(from),projectMount(to)]) {
        const point=routingPointWorld(project,node,{surfaces});
        if(!point.xyzMm) proposal.diagnostics.push(...point.problems);
        else if(mount.zRef==='floor' && !routeOnSurface({x:node.position.xMm,y:node.position.yMm},{x:node.position.xMm,y:node.position.yMm},floors.get(node.schemeId).surfaces,'hasFloor')) proposal.diagnostics.push(routeIssue('plannerSurface','routingCables',cable.id));
      }
      if(proposal.diagnostics.length > diagnosticStart) continue;
      for (const c of project.routingConstraints||[]) if(c.kind==='requiredPoint' && [from.schemeId,to.schemeId].includes(c.schemeId) && (!c.settings.system || systems.includes(c.settings.system))) {
        const node=c.geometry.nodeId?nodes.get(c.geometry.nodeId):{schemeId:c.schemeId,position:c.geometry.position};
        if(node?.position) must.push(vertex(node)); else proposal.diagnostics.push(routeIssue('position','routingConstraints',c.id));
      }
      const compatible=span=>{const rule=routingSeparationBetween(project,systems,span.systems);return rule.distanceMm===0&&rule.sharedPath==='allowed';};
      const direct=edgeGeometry(from,to,systems);
      // A straight, already occupied corridor reaches the lexicographic lower bound
      // (0 new mm, 0 holes, 0 bends, Euclidean length). No quadratic graph is needed.
      const fast=(mount.surface!=='wall'||wallAllowed(from,to)) && must.length===1 && mountStart===start && mountEnd===end && direct?.points.length===2 && !direct.crossings?.length && !cable.walk.some(step=>{const s=segments.get(step.segmentId);return protectedSegment(s)||[s?.fromNodeId,s?.toNodeId].some(id=>id!==cable.from.nodeId&&id!==cable.to.nodeId&&nodes.get(id)?.data?.heightOverride);}) && occupiedByKey.get(routePairKey(start,end))?.some(compatible) && distanceAllowed(direct,systems,cable.id);
      if(!fast) for(const span of occupied) if([from.schemeId,to.schemeId].includes(span.a.schemeId)) { vertex(span.a);vertex(span.b); }
      if(mount.surface==='wall') {
        if(!wallAllowed(from,from)||!wallAllowed(to,to)) {proposal.diagnostics.push(routeIssue('plannerWall','routingCables',cable.id));continue;}
        const faces=wallFaces.filter(f=>[from.schemeId,to.schemeId].includes(f.schemeId));
        for(const face of faces) {
          for(const point of [face.a,face.b]) vertex({schemeId:face.schemeId,position:{xMm:point.x,yMm:point.y,...mountPosition}});
          for(const other of faces) if(face!==other && face.schemeId===other.schemeId) for(const t of routeCuts(face.a,face.b,[other.a,other.b])) vertex({schemeId:face.schemeId,position:{xMm:face.a.x+(face.b.x-face.a.x)*t,yMm:face.a.y+(face.b.y-face.a.y)*t,...mountPosition}});
        }
      }
      if(!fast) for(const schemeId of new Set([from.schemeId,to.schemeId])) {
        const floor=floors.get(schemeId);
        for(const surface of floor.surfaces) for(const p of surface.points) vertex({schemeId,position:{xMm:p.x,yMm:p.y,...mountPosition}});
        for(const c of floor.obstacles) if(c.kind==='forbiddenZone' && (!c.settings.system || systems.includes(c.settings.system))) {
          const polygon=c.geometry.pointsMm, cx=polygon.reduce((sum,p)=>sum+p.x,0)/polygon.length,cy=polygon.reduce((sum,p)=>sum+p.y,0)/polygon.length;
          for(const p of polygon) vertex({schemeId,position:{xMm:p.x+(p.x>=cx?1:-1),yMm:p.y+(p.y>=cy?1:-1),...mountPosition}});
        }
      }
      const fixed=[]; const fixedNodes=new Map();
      for(const step of cable.walk) {
        const segment=segments.get(step.segmentId);if(!segment)continue;
        const local=[segment.fromNodeId,segment.toNodeId].some(id=>id!==cable.from.nodeId&&id!==cable.to.nodeId&&nodes.get(id)?.data?.heightOverride);
        if(!protectedSegment(segment)&&!local)continue;
        const a=nodes.get(step.reverse?segment.toNodeId:segment.fromNodeId),b=nodes.get(step.reverse?segment.fromNodeId:segment.toNodeId);
        let geometry=a?.position&&b?.position&&edgeGeometry(a,b,systems);
        if(!geometry || geometry.crossings?.some(c=>!c.confirmed && c.existing?.id!==segment.passageId)) geometry=existingFixedGeometry(segment,systems);
        if(!geometry) {proposal.diagnostics.push(routeIssue('plannerLocked','routingSegments',segment.id));continue;}
        const first=vertex(a),last=vertex(b);
        if ([ [first,a.id], [last,b.id] ].some(([key,id])=>fixedNodes.has(key)&&fixedNodes.get(key)!==id)) {proposal.diagnostics.push(routeIssue('plannerLocked','routingSegments',segment.id));continue;}
        fixedNodes.set(first,a.id);fixedNodes.set(last,b.id);fixed.push({first,last,id:segment.id,geometry});
      }
      if(proposal.diagnostics.length > diagnosticStart) continue;
      const onMount=n=>n.position.zRef===mount.zRef && n.position.offsetMm===mount.offsetMm;
      const fixedByKey=new Map(fixed.map(f=>[routePairKey(f.first,f.last),f]));
      const fixedKeys=new Set(fixedByKey.keys());
      function allowedEdge(a,b) {
        const key=routePairKey(a.key,b.key);
        const fixedEdge=fixedByKey.get(key);
        if(mount.surface==='wall'&&!fixedEdge&&!wallAllowed(a,b))return null;
        const geometry=fixedEdge?.geometry || edgeGeometry(a,b,systems);
        if(!geometry||!distanceAllowed(geometry,systems,cable.id))return null;
        const shared=occupiedByKey.get(key)?.some(compatible);
        const passages=(geometry.crossings||[]).filter(c=>!c.confirmed&&!c.existing&&!passageIds.has(c.key)).length;
        return {a:a.key,b:b.key,key,geometry,newMm:shared||fixedEdge?0:geometry.lengthMm,passages};
      }
      if(fast) {const edge={a:start,b:end,key:routePairKey(start,end),geometry:direct,newMm:0,passages:0};vertices.get(start).edges.push(edge);vertices.get(end).edges.push(edge);}
      const list=fast?[]:[...vertices.values()].sort((a,b)=>a.key<b.key?-1:1);
      for await (const [i,j] of routingPlannerCandidatePairs(list,onMount,fixed,node=>routingPointWorld(project,node,{surfaces}).xyzMm,{epsilon:routeEpsilon,checkpoint})) {
        const a=list[i],b=list[j];
        if(a.schemeId!==b.schemeId) {
          const first=routingPointWorld(project,a,{surfaces}).xyzMm,last=routingPointWorld(project,b,{surfaces}).xyzMm;
          if(!first||!last||Math.hypot(first.x-last.x,first.y-last.y)>routeEpsilon)continue;
        }
        const vertical=a.schemeId===b.schemeId && a.position.xMm===b.position.xMm && a.position.yMm===b.position.yMm;
        if(!(onMount(a)&&onMount(b)) && !vertical && !fixedKeys.has(routePairKey(a.key,b.key))) continue;
        const edge=allowedEdge(a,b);if(!edge)continue;
        a.edges.push(edge);b.edges.push(edge);
      }
      async function search(startKey,endKey) {
        if(startKey===endKey) return {keys:[startKey],edges:[],cost:[0,0,0,0,'']};
        const queue=new RouteQueue(),best=new Map();
        queue.push({at:startKey,keys:[startKey],edges:[],points:[],cost:[0,0,0,0,'']});
        while(queue.items.length) {
          await checkpoint();
          const current=queue.pop(),previous=current.keys.at(-2)||'',state=previous+'>'+current.at;
          if(best.has(state) && routeCompare(best.get(state),current.cost)<=0) continue;
          best.set(state,current.cost);
          if(current.at===endKey) return current;
          for(const edge of vertices.get(current.at).edges) {
            const next=edge.a===current.at?edge.b:edge.a;
            if(current.keys.includes(next)) continue;
            const points=edge.geometry.from===current.at?edge.geometry.points:[...edge.geometry.points].reverse();
            // Distinct graph vertices can still retrace the same physical span.
            // Reject that dead end before it outranks a valid alternative by reuse.
            const before=current.points.at(-2),at=current.points.at(-1),after=points[1];
            if(before&&at&&after){const a=routeDistance(before,at),b=routeDistance(at,after),c=routeDistance(before,after);if(a>routeEpsilon&&b>routeEpsilon&&Math.abs(c-Math.abs(a-b))<routeEpsilon)continue;}
            let turns=routeTurn(current.points.at(-2),current.points.at(-1),points[1]);
            for(let p=2;p<points.length;p++) turns+=routeTurn(points[p-2],points[p-1],points[p]);
            const cost=[current.cost[0]+edge.newMm,current.cost[1]+edge.passages,current.cost[2]+turns,current.cost[3]+edge.geometry.lengthMm,current.cost[4]+'|'+next];
            queue.push({at:next,keys:[...current.keys,next],edges:[...current.edges,edge],points:[...current.points,...(current.points.length?points.slice(1):points)],cost});
          }
        }
        return null;
      }
      const routeKeys=[start],routeEdges=[];let failed=false;
      const stops=[...must.filter(key=>key!==mountStart||fixed[0]?.first!==start).map(key=>({key})),...fixed.flatMap(f=>[{key:f.first},{key:f.last,fixed:f}]),...(fixed.at(-1)?.last===end?[]:[{key:mountEnd}]),{key:end}];
      for(const stop of stops) {
        const target=stop.key;
        let path;
        if(stop.fixed) {
          const edge=vertices.get(routeKeys.at(-1)).edges.find(e=>e.key===routePairKey(stop.fixed.first,stop.fixed.last));
          path=edge?{keys:[stop.fixed.first,stop.fixed.last],edges:[edge]}:null;
        } else path=await search(routeKeys.at(-1),target);
        if(!path) {failed=true;break;}
        routeKeys.push(...path.keys.slice(1));routeEdges.push(...path.edges);
      }
      if(failed || new Set(routeKeys).size!==routeKeys.length) { proposal.unrouted.push({cableId:cable.id,from:cable.from,to:cable.to,code:'plannerNoPath'});continue; }
      // Прямой угол ищем только на выбранном пути, а не для каждой пары
      // графа. Существующую общую магистраль, ручные участки и уклоны
      // сохраняем. Угол принадлежит той же поверхности, что и оба конца.
      for(let i=0;i<routeEdges.length;i++) {
        const edge=routeEdges[i],a=vertices.get(routeKeys[i]),b=vertices.get(routeKeys[i+1]);
        if(fixedKeys.has(edge.key)||a.schemeId!==b.schemeId||!onMount(a)||!onMount(b))continue;
        const axis=edge.geometry.points;
        if(axis.length<2||axis.some(p=>Math.abs(p.z-axis[0].z)>routeEpsilon))continue;
        const p=a.position,q=b.position;
        if(Math.abs(p.xMm-q.xMm)<=routeEpsilon||Math.abs(p.yMm-q.yMm)<=routeEpsilon)continue;
        if(occupiedByKey.get(edge.key)?.some(span=>!span.reusableOnly&&compatible(span)))continue;
        let best=null;
        for(const [xMm,yMm] of [[q.xMm,p.yMm],[p.xMm,q.yMm]]) {
          await checkpoint();
          const corner={schemeId:a.schemeId,position:{xMm,yMm,...mountPosition}};
          corner.key=routePointKey(corner);
          if(routeKeys.includes(corner.key))continue;
          const first=allowedEdge(a,corner);
          if(!first)continue;
          const last=allowedEdge(corner,b);
          if(!last)continue;
          const legs=[first,last];
          if(legs.some(leg=>leg.geometry.points.some(point=>Math.abs(point.z-axis[0].z)>routeEpsilon)))continue;
          // На соседнем участке недопустим возврат вдоль той же оси.
          // С несоседним не должно появиться нового самопересечения.
          if(routeEdges.some((other,j)=>j!==i&&legs.some((leg,k)=>{
            const neighbor=k===0?i-1:i+1;
            return j===neighbor ? routingSharedSpan(leg.geometry.points,other.geometry.points)
              : routingPolylineDistance(leg.geometry.points,other.geometry.points,routeEpsilon)<routeEpsilon;
          })))continue;
          const cost=[first.passages+last.passages,first.newMm+last.newMm,0,first.geometry.lengthMm+last.geometry.lengthMm,''];
          if(!best||routeCompare(cost,best.cost)<0)best={corner,legs,cost};
        }
        if(!best)continue;
        // Два полноценных участка нужны и для сохранения, и для повторного
        // использования коридора следующим кабелем. Кэш прямой не изменяем.
        routeKeys.splice(i+1,0,vertex(best.corner));
        routeEdges.splice(i,1,...best.legs);
        i++;
      }
      // Маршрут становится общим коридором только после проверки целого
      // пути. Если проверка не прошла, промежуточные узлы и проходы не
      // должны влиять на поиск следующих кабелей.
      const snapshot = { nodes: put.routingNodes.length, segments: put.routingSegments.length, constraints: put.routingConstraints?.length ?? -1,
        confirmations: proposal.requiredConfirmations.length, materialNodes: new Map(materialNodes), physicalEdges: new Map(physicalEdges),
        materialSegments: new Map(materialSegments), usedSegments: new Set(usedSegments), passageIds: new Map(passageIds), counters: new Map(counters) };
      const restore = (target, saved) => { target.clear(); for (const item of saved) target instanceof Map ? target.set(item[0],item[1]) : target.add(item); };
      const pendingOccupied=[];
      const walk=[],points=[],spans=[];
      if(!routeEdges.length) {
        const geometry=edgeGeometry(from,to,systems),key=routePairKey(cable.from.nodeId,cable.to.nodeId);
        if(!geometry||!distanceAllowed(geometry,systems,cable.id)) {proposal.unrouted.push({cableId:cable.id,from:cable.from,to:cable.to,code:'plannerNoPath'});continue;}
        let segment=physicalEdges.get(key);
        if(!segmentAcceptsCable(segment,cable.id)) segment=null;
        if(!segment){segment={id:mint('routingSegments'),fromNodeId:cable.from.nodeId,toNodeId:cable.to.nodeId,locked:false};put.routingSegments.push(segment);materialSegments.set(segment.id,segment);physicalEdges.set(key,segment);}
        walk.push({segmentId:segment.id,reverse:segment.fromNodeId!==cable.from.nodeId});usedSegments.add(segment.id);
        points.push(...geometry.points);spans.push({schemeId:from.schemeId,toSchemeId:to.schemeId,points:geometry.points});
        pendingOccupied.push({a:from,b:to,geometry,systems});
      }
      // Recheck the whole walk; separately routed mandatory legs may touch again.
      // A failed heuristic remains an addressed dead end, never a partial write.
      for(let i=0;i<routeEdges.length;i++) {
        const a=vertices.get(routeKeys[i]),b=vertices.get(routeKeys[i+1]),edge=routeEdges[i];
        const locked=fixed.find(f=>routePairKey(f.first,f.last)===edge.key);
        if(locked) {
          const segment=segments.get(locked.id),edgePoints=edge.geometry.from===a.key?edge.geometry.points:[...edge.geometry.points].reverse();
          for(const crossing of edge.geometry.crossings||[]) if(!crossing.confirmed) passageId(crossing);
          walk.push({segmentId:segment.id,reverse:routePointKey(nodes.get(segment.fromNodeId))!==a.key});usedSegments.add(segment.id);
          points.push(...(points.length?edgePoints.slice(1):edgePoints));spans.push({schemeId:a.schemeId,toSchemeId:b.schemeId,points:edgePoints});
          pendingOccupied.push({a,b,geometry:{...edge.geometry,points:edgePoints},systems});continue;
        }
        const edgePoints=edge.geometry.from===a.key?edge.geometry.points:[...edge.geometry.points].reverse();
        const events=[];let along=0;
        for(let j=0;j<edgePoints.length;j++) {if(j) along+=routeDistance(edgePoints[j-1],edgePoints[j]);events.push({along,point:edgePoints[j],schemeId:j===edgePoints.length-1?b.schemeId:a.schemeId});}
        const alongOf=point=>{let distance=0;for(let j=1;j<edgePoints.length;j++){const span=routeDistance(edgePoints[j-1],edgePoints[j]);if(Math.abs(routeDistance(edgePoints[j-1],point)+routeDistance(point,edgePoints[j])-span)<routeEpsilon)return distance+routeDistance(edgePoints[j-1],point);distance+=span;}return null;};
        const crossingRanges=(edge.geometry.crossings||[]).map(c=>{
          const first=alongOf(c.entry),last=alongOf(c.exit),id=passageId(c);
          events.push({along:first,point:c.entry,schemeId:c.schemeId},{along:last,point:c.exit,schemeId:c.toSchemeId||c.schemeId});
          return {from:Math.min(first,last),to:Math.max(first,last),id};
        });
        events.sort((first,last)=>first.along-last.along || (first.schemeId===a.schemeId?0:1)-(last.schemeId===a.schemeId?0:1));
        const unique=events.filter((v,i)=>!i||Math.abs(v.along-events[i-1].along)>routeEpsilon || v.schemeId!==events[i-1].schemeId);
        for(let j=1;j<unique.length;j++) {
          const previous=unique[j-1],current=unique[j];
          const asNode=event=>{const origin=schemeAnchorOriginMm(project,event.schemeId);return {schemeId:event.schemeId,position:{xMm:event.point.x-origin.x,yMm:event.point.y-origin.y,zRef:'absolute',offsetMm:event.point.z}};};
          const an=j===1?a:asNode(previous); const bn=j===unique.length-1?b:asNode(current);
          const fromId=materialNode(an,i===0&&j===1?cable.from.nodeId:j===1?fixedNodes.get(a.key):null),toId=materialNode(bn,i===routeEdges.length-1&&j===unique.length-1?cable.to.nodeId:j===unique.length-1?fixedNodes.get(b.key):null);
          const passage=crossingRanges.find(c=>previous.along>=c.from-routeEpsilon&&current.along<=c.to+routeEpsilon);
          const key=routePairKey(fromId,toId)+'|'+(passage?.id||'');
          let segment=physicalEdges.get(key)||(!passage?physicalEdges.get(routePairKey(fromId,toId)):null);
          if(!segmentAcceptsCable(segment,cable.id)) segment=null;
          if(!segment) {segment={id:mint('routingSegments'),fromNodeId:fromId,toNodeId:toId,locked:false,...(passage?{passageId:passage.id}:{})};physicalEdges.set(key,segment);materialSegments.set(segment.id,segment);put.routingSegments.push(segment);}
          walk.push({segmentId:segment.id,reverse:segment.fromNodeId!==fromId});usedSegments.add(segment.id);
        }
        points.push(...(points.length?edgePoints.slice(1):edgePoints));
        spans.push({schemeId:a.schemeId,toSchemeId:b.schemeId,points:edgePoints});
        pendingOccupied.push({a,b,geometry:{...edge.geometry,points:edgePoints},systems});
      }
      const candidateCable={...cable,walk};
      const routeSegmentList=walk.map(step=>materialSegments.get(step.segmentId));
      const routeNodeIds=new Set(routeSegmentList.flatMap(s=>[s.fromNodeId,s.toNodeId]));
      const routePassageIds=new Set(routeSegmentList.map(s=>s.passageId));
      const constraints=[...(project.routingConstraints||[]).filter(c=>!put.routingConstraints?.some(n=>n.id===c.id)),...(put.routingConstraints||[])].filter(c=>c.kind!=='passage'||routePassageIds.has(c.id)).map(c=>{
        if(c.kind!=='passage'||!proposal.requiredConfirmations.some(r=>r.constraintId===c.id))return c;
        const confirmed={...c,geometry:{...c.geometry,widthMm:c.geometry.widthMm||.001,heightMm:c.geometry.heightMm||.001}};
        return {...confirmed,confirmation:{confirmed:true,geometryStamp:routingPassageStamp(project,confirmed)}};
      });
      const routeProject={...shell,routingNodes:[...nodes.values(),...put.routingNodes].filter(n=>routeNodeIds.has(n.id)).map(({host,...n})=>n),routingSegments:routeSegmentList,routingCables:[candidateCable],routingLines:[...lines.values()].filter(l=>cable.roles.some(r=>r.lineId===l.id)).map(l=>({id:l.id,system:l.system})),routingConstraints:constraints};
      const checked=buildRoutingGeometry(routeProject);
      const faults=[...checked.problems,...routingCablePath(routeProject,cable.id,checked).problems];
      if(faults.length) {
        put.routingNodes.length=snapshot.nodes;put.routingSegments.length=snapshot.segments;
        if(snapshot.constraints<0) delete put.routingConstraints; else put.routingConstraints.length=snapshot.constraints;
        proposal.requiredConfirmations.length=snapshot.confirmations;
        restore(materialNodes,snapshot.materialNodes);restore(physicalEdges,snapshot.physicalEdges);restore(materialSegments,snapshot.materialSegments);
        restore(usedSegments,snapshot.usedSegments);restore(passageIds,snapshot.passageIds);restore(counters,snapshot.counters);
        proposal.unrouted.push({cableId:cable.id,from:cable.from,to:cable.to,code:'plannerNoPath'});proposal.diagnostics.push(...faults);continue;
      }
      for (const span of pendingOccupied) occupy(span);
      put.routingCables.push(candidateCable);
      const routeCost=[
        routeEdges.reduce((sum,edge)=>sum+edge.newMm,0),
        routeEdges.reduce((sum,edge)=>sum+edge.passages,0),
        points.slice(2).reduce((sum,p,i)=>sum+routeTurn(points[i],points[i+1],p),0),
        routeEdges.reduce((sum,edge)=>sum+edge.geometry.lengthMm,0),
        routeKeys.slice(1).map(key=>'|'+key).join(''),
      ];
      proposal.preview.routes.push({cableId:cable.id,lengthMm:routeCost[3],cost:routeCost,points,spans});
      } catch (error) {
        interrupted = true;
        throw error;
      } finally {
        if (!interrupted) {
          completed++;
          onProgress?.({ completed, total, operations, phase, chunkMs: performance.now() - sliceStart });
          if (signal?.aborted) throw 'cancelled';
        }
      }
    }
    if(proposal.unrouted.length || proposal.diagnostics.length) {proposal.status='blocked';return proposal;}
    phase='seal';
    await checkpoint(true);
    put.routingNodes.push(...nodeUpdates.values());
    if(selection.mount) for(const id of new Set(cables.flatMap(c=>c.roles.map(r=>r.lineId)))) lineUpdates.set(id,{...lines.get(id),settings:{...lines.get(id).settings,mount:structuredClone(selection.mount)}});
    if(lineUpdates.size)put.routingLines=[...lineUpdates.values()];
    for(const cable of project.routingCables||[]) if(!selected.has(cable.id)) for(const step of cable.walk) usedSegments.add(step.segmentId);
    const oldSegments=new Set(cables.flatMap(c=>c.walk.map(step=>step.segmentId)));
    const remove=(project.routingSegments||[]).filter(s=>!usedSegments.has(s.id)&&oldSegments.has(s.id)).map(s=>s.id);
    await checkpoint();
    proposal.patch={put,remove:{routingSegments:remove}};
    proposal.proposalStamp=routingInputStamp({sourceStamp:proposal.sourceStamp,patch:proposal.patch,requiredConfirmations:proposal.requiredConfirmations,preview:proposal.preview});
    await checkpoint(true);
    return proposal;
  } catch(error) { if(error==='cancelled'||error==='resourceLimit') return stop(error);throw error; }
}

const supplyPlacementFixed = section => section.powerSupplyLocked === true;
const supplyPlacementNodeFixed = node => node.data?.placementLocked === true;
const supplyPlacementSeal = proposal => routingInputStamp({sourceStamp:proposal.sourceStamp,patch:proposal.patch,requiredConfirmations:proposal.requiredConfirmations,preview:proposal.preview});
function supplyPlacementIssue(code,collection,id,field='',extra={}) { return {...routeIssue(code,collection,id,field),...extra}; }
function supplyPlacementPatch(before,after) {
  const patch={put:{},remove:{}};
  for(const key of ['routingNodes','routingSegments','routingLines','routingCables','routingLedSections','routingConstraints']) {
    const old=before[key]||[],next=after[key]||[];
    const put=next.filter(row=>routingInputStamp(row)!==routingInputStamp(old.find(r=>r.id===row.id)));
    const removed=old.filter(row=>!next.some(r=>r.id===row.id)).map(row=>row.id);
    if(put.length)patch.put[key]=put;if(removed.length)patch.remove[key]=removed;
  }
  if(!patch.put.routingCables)patch.put.routingCables=[];
  return patch;
}
function supplyPlacementAt(project,node,zone,profile,position) {
  const settings=zone.settings||{},d=profile?.data||{};
  const issue=(code,field)=>supplyPlacementIssue(code,'routingConstraints',zone.id,field,{profileLabel:profile?.label||node.label});
  if(!routingConstraintValid(zone)||node.schemeId!==zone.schemeId)return {issue:issue('placementZone','geometry')};
  if(settings.accessible!==true||!Number.isFinite(settings.ambientC)||!settings.cooling)return {issue:issue('placementConditions','settings.accessible')};
  if(!profile?.source?.document||d.outputKind!=='CV'||!Number.isFinite(d.outputVoltageV)||!Number.isFinite(d.minimumAmbientC)||!Number.isFinite(d.maximumAmbientC)||!d.cooling)return {issue:supplyPlacementIssue('placementPassport','routingNodes',node.id,'data.powerSupplySnapshot')};
  if(settings.ambientC<d.minimumAmbientC||settings.ambientC>d.maximumAmbientC||settings.cooling!==d.cooling)return {issue:issue('placementConditions','settings.ambientC')};
  if(['widthMm','depthMm','heightMm'].some(k=>!Number.isFinite(d[k])||d[k]<=0||!Number.isFinite(settings[k])||settings[k]<d[k]))return {issue:issue('placementDimensions','settings.widthMm')};
  const p=position,polygon=zone.geometry.pointsMm;
  if(!p||!Number.isFinite(p.xMm)||!Number.isFinite(p.yMm)||!Number.isFinite(p.offsetMm)||!['floor','ceiling','absolute'].includes(p.zRef))return {issue:issue('placementZone','settings.position')};
  const corners=[[-1,-1],[-1,1],[1,-1],[1,1]].map(([x,y])=>({x:p.xMm+x*d.widthMm/2,y:p.yMm+y*d.depthMm/2}));
  if(!corners.every(point=>routeInside(point,polygon))||corners.some((a,i)=>!routeOnSurface(a,corners[(i+1)%4],[{points:polygon,inside:true}],'inside')))return {issue:issue('placementDimensions','geometry.pointsMm')};
  const world=routingPointWorld(project,{...node,position:p});
  if(!world.xyzMm)return {issue:issue('placementZone','settings.position')};
  if(settings.fullHeight!==true&&(world.xyzMm.z-world.source.baseMm<zone.geometry.minZMm||world.xyzMm.z-world.source.baseMm+d.heightMm>zone.geometry.maxZMm))return {issue:issue('placementDimensions','geometry.minZMm')};
  const available=(d.derating||[]).filter(row=>row.ambientC===settings.ambientC);
  const watts=available.length===1?available[0].availablePowerW:d.ambientC===settings.ambientC?d.availablePowerW:null;
  if(![watts,d.ratedPowerW,d.ratedCurrentA,d.powerReservePercent].every(n=>Number.isFinite(n)&&n>=0)||!d.ratedCurrentA||!d.ratedPowerW)return {issue:supplyPlacementIssue('placementPassport','routingNodes',node.id,'data.powerSupplySnapshot.data.availablePowerW')};
  const capacityW=Math.min(watts,d.ratedPowerW,d.ratedCurrentA*d.outputVoltageV,...(Number.isFinite(d.availableCurrentA)?[d.availableCurrentA*d.outputVoltageV]:[]))/(1+d.powerReservePercent/100);
  return {node,zone,profile,position:structuredClone(p),capacityW,conditions:{ambientC:settings.ambientC,cooling:settings.cooling,accessible:true}};
}

/** Enumerated, bounded heuristic over engineer-approved places and unchanged manual sections.
 * New units explicitly reuse the selected template's AC connection and cable specification.
 * Existing positions are preserved unless listed in movableNodeIds. All shared loads participate.
 */
export async function proposePowerSupplyPlacement(input,{signal,onProgress,maxCandidates=96,...routeOptions}={}) {
  const project=input?.project,options=input?.selection?.powerSupplyPlacement||{};
  const empty={sourceStamp:input?.sourceStamp,status:'blocked',patch:null,preview:{kind:'powerSupplyPlacement',routes:[],orders:[],connections:[],powerSupplies:[],assignments:[],rejections:[]},requiredConfirmations:[],unrouted:[],diagnostics:[],variants:[]};
  if(!project||input.sourceStamp!==routingInputStamp(project)){empty.diagnostics.push(routingIssue('stale'));return empty;}
  let operations=0,tried=0,searchStates=0,limit=false;const rejected=[];
  const progress=async phase=>{if(signal?.aborted)throw 'cancelled';onProgress?.({phase,completed:tried,total:maxCandidates,operations:++operations,chunkMs:0});await new Promise(resolve=>setTimeout(resolve,0));if(signal?.aborted)throw 'cancelled';};
  const reject=issue=>{if(!rejected.some(r=>routingInputStamp(r)===routingInputStamp(issue)))rejected.push(issue);};
  try {
    await progress('placementPrepare');
    let sections=[...(project.routingLedSections||[])].sort(routeIdOrder);const supplies=(project.routingNodes||[]).filter(n=>n.kind==='powerSupply').sort(routeIdOrder);
    const zones=(project.routingConstraints||[]).filter(z=>z.kind==='equipmentZone'&&(!options.zoneIds||options.zoneIds.includes(z.id))).sort(routeIdOrder);
    if(!sections.length)reject(routingIssue('placementSections'));
    if(!zones.length)reject(routingIssue('placementPlaces'));
    const template=supplies.find(n=>n.id===options.templateNodeId),additional=Number.isInteger(options.maxAdditional)&&options.maxAdditional>=0?options.maxAdditional:0;
    const requested=(options.profileIds||[]).map(id=>project.routingProfiles?.find(p=>p.id===id&&p.family==='powerSupply')).filter(Boolean);
    if((options.profileIds||[]).some(id=>!requested.some(p=>p.id===id))){empty.diagnostics=[routingIssue('placementPassport')];return empty;}
    const profiles=requested.length?requested:template?.data?.powerSupplySnapshot?[template.data.powerSupplySnapshot]:[];
    const possibilities=[];
    for(const node of supplies) {
      for(const zone of zones) {
        const positions=[node.position];if(!supplyPlacementNodeFixed(node)&&options.movableNodeIds?.includes(node.id)&&zone.settings.position)positions.push(zone.settings.position);
        const nodeProfiles=!supplyPlacementNodeFixed(node)&&requested.length?requested:[node.data?.powerSupplySnapshot];
        for(const position of positions)for(const profile of nodeProfiles){const candidate=supplyPlacementAt(project,node,zone,profile,position);if(candidate.issue){reject(candidate.issue);continue;}
          const key=node.id+'/'+zone.id+'/'+routingInputStamp(position)+'/'+routingInputStamp(profile);if(!possibilities.some(c=>c.key===key))possibilities.push({...candidate,key,additional:false});}
      }
    }
    if(additional&&template)for(const zone of zones)for(const profile of profiles){const node={...template,schemeId:zone.schemeId};const candidate=supplyPlacementAt(project,node,zone,profile,zone.settings.position);if(candidate.issue)reject(candidate.issue);else possibilities.push({...candidate,key:'new/'+zone.id+'/'+routingInputStamp(profile),additional:true});}
    if(additional&&!template)reject(routingIssue('placementTemplate'));
    if(!possibilities.length)reject(routingIssue('placementPassport'));
    if(!sections.length||!zones.length||!possibilities.length){empty.diagnostics=rejected;return empty;}
    if(input.selection.sectionIds){
      const selectedSections=new Set(input.selection.sectionIds);const sourceIds=new Set();const controllerIds=new Set();let expanded=true;
      if(input.selection.sectionIds.some(id=>!sections.some(s=>s.id===id))||!selectedSections.size){empty.diagnostics=[routingIssue('placementSections')];return empty;}
      while(expanded){expanded=false;for(const section of sections){if(!selectedSections.has(section.id)&&!sourceIds.has(section.powerSupplyNodeId)&&!controllerIds.has(section.controllerNodeId))continue;
        if(!selectedSections.has(section.id)){selectedSections.add(section.id);expanded=true;}
        if(section.powerSupplyNodeId&&section.powerSupplyNodeId!=='0'&&!sourceIds.has(section.powerSupplyNodeId)){sourceIds.add(section.powerSupplyNodeId);expanded=true;}
        if(section.controllerNodeId&&!controllerIds.has(section.controllerNodeId)){controllerIds.add(section.controllerNodeId);expanded=true;}
      }}sections=sections.filter(s=>selectedSections.has(s.id));
    }
    const scopeSectionIds=sections.map(s=>s.id);
    // Obtain independent calculated section demand, including a separate controller's input.
    const baseline=calculatePowerSupplyPlacement(project,scopeSectionIds).calculation;
    const groups=[];
    for(const section of sections){
      let group=section.controllerNodeId?groups.find(g=>g.controllerId===section.controllerNodeId):null;
      if(!group){group={sections:[],controllerId:section.controllerNodeId||null};groups.push(group);}group.sections.push(section);
    }
    for(const group of groups){
      const rows=group.sections.map(s=>baseline.values.sections.find(r=>r.ref.id===s.id));
      group.powerW=group.controllerId?baseline.values.controllers.find(c=>c.ref.id===group.controllerId)?.inputPowerW:rows.reduce((n,r)=>n===null||!Number.isFinite(r?.powerW)?null:n+r.powerW,0);
      group.fixedIds=[...new Set(group.sections.filter(s=>supplyPlacementFixed(s)||input.selection.sectionIds&&!input.selection.sectionIds.includes(s.id)).map(s=>s.powerSupplyNodeId))];
      if(!Number.isFinite(group.powerW)||group.fixedIds.length>1)reject(supplyPlacementIssue('placementLoad','routingLedSections',group.sections[0].id,'profileSnapshot'));
    }
    if(groups.some(g=>!Number.isFinite(g.powerW)||g.fixedIds.length>1)){empty.diagnostics=rejected;return empty;}
    groups.sort((a,b)=>b.fixedIds.length-a.fixedIds.length||b.powerW-a.powerW||routeIdOrder(a.sections[0],b.sections[0]));
    // A potential existing source is not yet an affected source. Reserve all of
    // its unchanged loads only when choosing it; an independent unfinished circuit
    // must not poison an otherwise complete choice on another source.
    const reserves=new Map();
    for(const option of possibilities){
      const outside=option.additional?[]:(project.routingLedSections||[]).filter(s=>s.powerSupplyNodeId===option.node.id&&!scopeSectionIds.includes(s.id));
      if(!outside.length){option.reservedGroups=[];option.reservedPowerW=0;continue;}
      if(!reserves.has(option.node.id)){
        const assessed=calculatePowerSupplyPlacement(project,outside.map(s=>s.id));
        const all=(project.routingLedSections||[]).filter(s=>assessed.sectionIds.includes(s.id)&&!scopeSectionIds.includes(s.id));
        const fixedIds=[...new Set(all.map(s=>s.powerSupplyNodeId))];
        const powerW=assessed.calculation.values.supplies.find(s=>s.ref.id===option.node.id)?.loadW;
        reserves.set(option.node.id,{sections:all,fixedIds,powerW});
      }
      const reserve=reserves.get(option.node.id);option.reservedGroups=[reserve];option.reservedPowerW=reserve.powerW;
      if(!Number.isFinite(reserve.powerW)||reserve.fixedIds.length!==1||!reserve.sections.every(s=>s.profileSnapshot?.data?.voltageV===option.profile.data.outputVoltageV&&(s.controllerNodeId||s.profileSnapshot?.data?.control===option.profile.data.control))){
        option.unavailable=true;reject(supplyPlacementIssue('placementLoad','routingLedSections',outside[0].id,'profileSnapshot'));
      }
    }
    const complete=[];
    async function evaluate(slots){
      await progress('placementRoutes');tried++;
      const next=structuredClone(project),counter={...project.counters};
      const mint=kind=>{counter['#'+kind]=Math.max(counter['#'+kind]||0,...(kind==='routingPorts'?next.routingNodes.flatMap(n=>n.ports||[]):next[kind]||[]).map(r=>Number(r.id)))+1;return String(counter['#'+kind]);};
      const selected=new Set();const installations=new Map();const previewSupplies=[];const assignments=[];
      function fail(code,collection,id,field){reject(supplyPlacementIssue(code,collection,id,field));return null;}
      const replaceEnd=(end,old,nextEnd)=>end?.nodeId===old.nodeId&&end.portId===old.portId?{...end,...nextEnd}:end;
      const rewire=(cable,old,newEnd)=>({...cable,from:replaceEnd(cable.from,old,newEnd),to:replaceEnd(cable.to,old,newEnd),roles:cable.roles.map(r=>({...r,coreMap:r.coreMap.map(m=>({...m,from:replaceEnd(m.from,old,newEnd),to:replaceEnd(m.to,old,newEnd)}))}))});
      for(const slot of slots){
        const source=slot.node,profile=slot.profile;
        let node=next.routingNodes.find(n=>n.id===source.id);
        if(slot.additional){
          node={...structuredClone(source),id:mint('routingNodes'),label:profile.label+' · '+(previewSupplies.length+1),schemeId:slot.zone.schemeId,ports:source.ports.map(port=>({...port,id:mint('routingPorts')}))};delete node.host;
          // A new unit has its own AC cable, connected to the template's existing AC circuit.
          const ac=source.ports.filter(p=>p.kind==='acInput');
          const originals=project.routingCables.filter(c=>c.status==='connected'&&[c.from,c.to].some(e=>e.nodeId===source.id&&ac.some(p=>p.id===e.portId)));
          if(originals.length!==1)return fail('placementAc','routingNodes',source.id,'ports');
          const old=originals[0];const oldEnd=[old.from,old.to].find(e=>e.nodeId===source.id);const port=node.ports.find(p=>p.kind==='acInput');
          const line=next.routingLines.find(l=>old.roles.some(r=>r.lineId===l.id)&&l.system==='power');
          if(!line||line.source.nodeId===source.id||old.roles.length!==1)return fail('placementAc','routingCables',old.id,'roles');
          const end={nodeId:node.id,portId:port.id},copy={...rewire(structuredClone(old),oldEnd,end),id:mint('routingCables'),label:old.label+' · '+node.label,walk:[],review:{}};
          next.routingCables.push(copy);line.members.push(end);selected.add(copy.id);
          installations.set(copy.id,old);
          node.data={};next.routingNodes.push(node);
        }
        node.position=structuredClone(slot.position);node.data={...node.data,powerSupplySnapshot:structuredClone(profile),ledConditions:slot.conditions};
        const port=node.ports?.filter(p=>p.kind==='dcOutput');if(port?.length!==1)return fail('placementWiring','routingNodes',node.id,'ports');
        previewSupplies.push({nodeId:node.id,label:node.label,zoneId:slot.zone.id,profileLabel:profile.label,profileSnapshot:profile,position:node.position,additional:slot.additional,loadW:slot.loadW,capacityW:slot.capacityW,sectionIds:slot.groups.flatMap(g=>g.sections.map(s=>s.id))});
        for(const group of slot.groups)for(const section of group.sections){
          const existing=next.routingLedSections.find(s=>s.id===section.id);const oldSource=project.routingNodes.find(n=>n.id===section.powerSupplyNodeId);const oldPort=oldSource?.ports?.filter(p=>p.kind==='dcOutput');
          assignments.push({sectionId:section.id,beforeNodeId:section.powerSupplyNodeId||null,powerSupplyNodeId:node.id,fixed:supplyPlacementFixed(section)});
          if(!oldSource||oldPort?.length!==1)return fail('placementWiring','routingLedSections',section.id,'powerSupplyNodeId');
          if(existing.powerSupplyNodeId!==node.id){
            const targets=group.controllerId?[group.controllerId]:section.feedNodeIds;
            const incoming=next.routingCables.filter(c=>c.status==='connected'&&c.roles.every(r=>next.routingLines.some(l=>l.id===r.lineId&&l.system==='ledDc'))&&[c.from,c.to].some(e=>e.nodeId===oldSource.id&&e.portId===oldPort[0].id)&&[c.from,c.to].some(e=>targets.includes(e.nodeId)));
            if(!targets.every(id=>incoming.some(c=>c.from.nodeId===id||c.to.nodeId===id)||group.controllerId&&next.routingCables.some(c=>c.from.nodeId===node.id&&c.to.nodeId===id||c.to.nodeId===node.id&&c.from.nodeId===id)))return fail('placementWiring','routingLedSections',section.id,'feedNodeIds');
            for(const cable of incoming){
              if(cable.walk.some(step=>next.routingSegments.find(s=>s.id===step.segmentId)?.locked))return fail('plannerLocked','routingCables',cable.id,'walk');
              const changed=rewire(cable,{nodeId:oldSource.id,portId:oldPort[0].id},{nodeId:node.id,portId:port[0].id});next.routingCables[next.routingCables.indexOf(cable)]=changed;selected.add(cable.id);
              for(const role of cable.roles){const line=next.routingLines.find(l=>l.id===role.lineId);const others=next.routingCables.filter(c=>c.id!==cable.id&&c.roles.some(r=>r.lineId===line.id));
                if(others.some(c=>c.from.nodeId===oldSource.id||c.to.nodeId===oldSource.id))return fail('placementWiring','routingLines',line.id,'source');
                line.source=replaceEnd(line.source,{nodeId:oldSource.id,portId:oldPort[0].id},{nodeId:node.id,portId:port[0].id});line.members=line.members.map(end=>replaceEnd(end,{nodeId:oldSource.id,portId:oldPort[0].id},{nodeId:node.id,portId:port[0].id}));}
            }
            existing.powerSupplyNodeId=node.id;
          }
        }
        // Include every incident cable: moving a common source cannot leave an unselected path behind.
        for(const cable of next.routingCables)if([cable.from.nodeId,cable.to.nodeId].includes(node.id))selected.add(cable.id);
      }
      for(const id of selected){const original=installations.get(id)||project.routingCables.find(c=>c.id===id);if(original)installations.set(id,original);}
      const route=await planRouting(buildRoutingInput(next,{cableIds:[...selected],connections:'keep'}).input,{signal,...routeOptions,onProgress:value=>onProgress?.({...value,phase:'placementRoutes',candidate:tried})});
      if(route.status==='cancelled'||route.status==='resourceLimit')throw route.status;
      if(route.status!=='ready'){route.diagnostics.forEach(reject);for(const pair of route.unrouted)reject(supplyPlacementIssue(pair.code||'plannerNoPath','routingCables',pair.cableId,'walk'));return;}
      // A uniform, explicitly shown installation passport follows a cable's new path.
      // Different old conditions are not interpolated onto a newly proposed segment.
      for(const cable of route.patch.put.routingCables){
        const original=installations.get(cable.id);const snapshots=original?.walk.map(step=>project.routingSegments.find(s=>s.id===step.segmentId)?.installationProfileSnapshot);
        const snapshot=snapshots?.[0];
        if(!snapshot||snapshots.some(s=>routingInputStamp(s)!==routingInputStamp(snapshot)))return fail('placementInstallation','routingCables',cable.id,'installationProfileSnapshot');
        for(const step of cable.walk){const segment=route.patch.put.routingSegments.find(s=>s.id===step.segmentId);if(!segment)continue;
          if(segment.installationProfileSnapshot&&routingInputStamp(segment.installationProfileSnapshot)!==routingInputStamp(snapshot))return fail('placementInstallation','routingCables',cable.id,'installationProfileSnapshot');
          segment.installationProfileSnapshot=structuredClone(snapshot);
        }
      }
      const applied=applyRoutingPatch(next,route.patch);if(applied.problems.length){applied.problems.forEach(reject);return;}
      const candidate=applied.project;const evaluationSectionIds=[...new Set([...scopeSectionIds,...slots.flatMap(s=>s.groups.flatMap(g=>g.sections.map(section=>section.id)))])];const assessment=calculatePowerSupplyPlacement(candidate,evaluationSectionIds,{pendingPassageIds:route.requiredConfirmations.map(c=>c.constraintId)});const calculation=assessment.calculation;
      if(assessment.status==='blocked'){
        for(const check of assessment.blockingChecks)reject({...routingIssue('placementCalculation',check.missing[0]||'',check.refs),check});return;
      }
      const routes=route.preview.routes.map(r=>({...r,system:candidate.routingLines.find(l=>candidate.routingCables.find(c=>c.id===r.cableId).roles.some(role=>role.lineId===l.id))?.system}));
      const dcMm=routes.filter(r=>r.system==='ledDc').reduce((n,r)=>n+r.lengthMm,0);const acMm=routes.filter(r=>r.system==='power').reduce((n,r)=>n+r.lengthMm,0);
      const key=slots.map(s=>s.key+':'+s.groups.flatMap(g=>g.sections.map(s=>s.id)).join(',')).join('|');
      const preview={...empty.preview,powerSupplies:previewSupplies,assignments,routes,orders:route.preview.orders,connections:route.preview.connections,calculation,placementStatus:route.requiredConfirmations.length?'pendingConfirmations':assessment.status,afterConfirmationsStatus:assessment.status,pendingGeometryProblems:assessment.pendingGeometryProblems,preliminaryChecks:assessment.preliminaryChecks,cost:[slots.filter(s=>s.additional).length,dcMm,acMm,key],installation:'existingUniformCablePassport',scopeSectionIds:evaluationSectionIds,movableNodeIds:options.movableNodeIds||[],rejections:[]};
      const proposal={sourceStamp:input.sourceStamp,status:'ready',patch:supplyPlacementPatch(project,candidate),preview,requiredConfirmations:route.requiredConfirmations,unrouted:[],diagnostics:[]};proposal.proposalStamp=supplyPlacementSeal(proposal);
      if(!proposal.requiredConfirmations.length){const checked=routingApplyProposal(project,proposal,applyRoutingPatch);if(checked.problems.length){checked.problems.forEach(reject);return;}}
      complete.push(proposal);
    }
    function compatible(group,slot){
      const d=slot.profile.data;
      return (!group.fixedIds.length||!slot.additional&&slot.node.id===group.fixedIds[0])&&group.sections.every(s=>s.profileSnapshot?.data?.voltageV===d.outputVoltageV&&(s.controllerNodeId||s.profileSnapshot?.data?.control===d.control));
    }
    async function visit(index,slots){
      if(++searchStates>5000||tried>=maxCandidates){limit=true;return;}
      if(searchStates%32===0)await progress('placementSearch');
      if(index===groups.length){await evaluate(slots);return;}
      const group=groups[index];
      for(let i=0;i<slots.length;i++)if(compatible(group,slots[i])&&slots[i].loadW+group.powerW<=slots[i].capacityW+1e-9){const next=slots.map((s,j)=>j===i?{...s,loadW:s.loadW+group.powerW,groups:[...s.groups,group]}:s);await visit(index+1,next);if(limit)return;}
      for(const option of possibilities){
        if(option.unavailable||!compatible(group,option)||group.powerW+option.reservedPowerW>option.capacityW+1e-9||slots.some(s=>s.key===option.key||!s.additional&&!option.additional&&s.node.id===option.node.id)||option.additional&&slots.filter(s=>s.additional).length>=additional)continue;
        // One explicit mounting position per zone: two physical units never overlap there.
        if(slots.some(s=>s.zone.id===option.zone.id))continue;
        await visit(index+1,[...slots,{...option,loadW:group.powerW+option.reservedPowerW,groups:[...option.reservedGroups,group]}]);if(limit)return;
      }
    }
    await visit(0,[]);await progress('placementComplete');
    if(limit){empty.status='resourceLimit';empty.diagnostics=[routingIssue('plannerLimit')];return empty;}
    complete.sort((a,b)=>{for(let i=0;i<3;i++){const delta=a.preview.cost[i]-b.preview.cost[i];if(Math.abs(delta)>1e-6)return delta;}return a.preview.cost[3].localeCompare(b.preview.cost[3]);});
    if(!complete.length){empty.status=limit?'resourceLimit':'blocked';empty.diagnostics=rejected.length?rejected:[routingIssue(limit?'plannerLimit':'placementCapacity')];return empty;}
    // Every returned choice is independently sealed; the UI applies exactly the chosen one.
    for(const p of complete){p.preview.rejections=rejected;p.preview.search={evaluated:tried,limited:limit,globalOptimum:false};p.proposalStamp=supplyPlacementSeal(p);}
    return {...complete[0],variants:complete};
  } catch(error){if(error==='cancelled'||error==='resourceLimit'){empty.status=error;empty.diagnostics=[routingIssue(error==='cancelled'?'plannerCancelled':'plannerLimit')];return empty;}throw error;}
}
