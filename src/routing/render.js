import { strings, text } from "../strings.js";
import { drawFont } from "../render.js";

export function routingPlanItems(geometry, cables, schemeId, selectedCableId = null) {
  const floor = geometry.floors.find(item => item.schemeId === schemeId);
  const origin = floor?.originMm || { x: 0, y: 0 };
  const nodes = new Map(geometry.nodes.map(node => [node.id, node]));
  const onFloor = node => node?.schemeId === schemeId;
  const local = point => ({ x: point.x - origin.x, y: point.y - origin.y, z: point.z });
  const selected = cables.find(cable => cable.id === selectedCableId);
  const activeIds = new Set(selected?.walk.map(step => step.segmentId) || []);
  const segments = geometry.segments.flatMap((segment,index) => {
    const owners = cables.filter(cable => cable.walk.some(step => step.segmentId === segment.id));
    const a = nodes.get(segment.fromNodeId); const b = nodes.get(segment.toNodeId);
    if (!owners.length || !onFloor(a) && !onFloor(b)) return [];
    const points = segment.points.length ? segment.points.map(local) : [a, b].filter(Boolean).map(node => ({ x: node.position.xMm, y: node.position.yMm, z: node.xyzMm?.z ?? null }));
    const issues = geometry.problems.filter(issue => issue.refs.some(ref => ref.collection === "routingSegments" && ref.id === segment.id));
    return [{ ...segment, mark:text("routingOutput.routeMark",{number:index+1}), points, cableIds: owners.map(c => c.id), cableLabels: owners.map(c => c.label), selected: activeIds.has(segment.id), reserve: owners.every(c => c.status === "reserve"), issues }];
  });
  const activeNodes = new Set(segments.filter(s => s.selected).flatMap(s => [s.fromNodeId, s.toNodeId]));
  const handles = geometry.nodes.filter(node => activeNodes.has(node.id) && onFloor(node)).map(node => ({ kind: "node", id: node.id, point: { x: node.position.xMm, y: node.position.yMm }, xyzMm: node.xyzMm }));
  for (const segment of segments.filter(s => s.selected && s.points.length > 1 && !s.locked)) {
    const a = nodes.get(segment.fromNodeId); const b = nodes.get(segment.toNodeId);
    if (Math.hypot(b.position.xMm - a.position.xMm, b.position.yMm - a.position.yMm) < 1) continue;
    handles.push({ kind: "insert", id: segment.id, point: { x: (segment.points[0].x + segment.points.at(-1).x) / 2, y: (segment.points[0].y + segment.points.at(-1).y) / 2 } });
  }
  const passages = geometry.obstacles.filter(item=>item.kind==="passage");
  return { segments, handles, obstacles: geometry.obstacles.filter(item => item.schemeId === schemeId && item.kind !== "wall").map((item,index)=>({...item,
    mark:text(item.kind==="passage"?"routingOutput.passageCode":"routingOutput.constraintCode",{number:item.kind==="passage"?passages.indexOf(item)+1:index+1})})) };
}

export function hitRoutingPlan(items, point, view, { handles = true } = {}) {
  const screen = p => ({ x: view.offsetX + p.x * view.zoom, y: view.offsetY + p.y * view.zoom });
  if (handles) for (const handle of items.handles) {
    const at = screen(handle.point);
    if (Math.hypot(point.x - at.x, point.y - at.y) <= 11) return { ...handle };
  }
  let best = null;
  for (const segment of items.segments) for (let i = 1; i < segment.points.length; i++) {
    const a = screen(segment.points[i - 1]); const b = screen(segment.points[i]);
    const dx = b.x - a.x; const dy = b.y - a.y; const den = dx * dx + dy * dy;
    const t = den ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / den)) : 0;
    const distance = Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
    if (distance <= 9 && (!best || distance < best.distance)) best = { kind: "segment", id: segment.id, cableIds: segment.cableIds, selected: segment.selected, distance };
  }
  return best;
}

/** Short callouts and their complete, display-only legend; no project IDs are printed. */
export function routingPlanLegend(items) {
  const height = points => [...new Set(points.map(p=>Number.isFinite(p.z)?Math.round(p.z):strings.routing.unknown))].join(" → ");
  return [...items.segments.flatMap((segment,index)=>{
    const a=segment.points[0],b=segment.points.at(-1);
    if(!a||!b)return [];
    return [{key:"segment:"+segment.id,mark:segment.mark||text("routingOutput.routeMark",{number:index+1}),
      description:[...new Set(segment.cableLabels || [])].join(" / ")+" · "+text("routing.worldHeight",{value:height(segment.points)})+(segment.locked?" · "+strings.routing.locked:""),
      point:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},kind:"segment"}];
  }),...items.obstacles.flatMap((obstacle,index)=>{
    const g=obstacle.geometry,at=g.position||g.entry;
    const point=at?{x:at.xMm,y:at.yMm}:g.pointsMm?.[0];
    if(!point)return [];
    return [{key:"constraint:"+obstacle.id,mark:obstacle.mark||text("routingOutput.passageCode",{number:index+1}),
      description:[obstacle.label,strings.routing.constraintKinds[obstacle.kind],Number.isFinite(g.widthMm)&&Number.isFinite(g.heightMm)?g.widthMm+" × "+g.heightMm+" "+strings.routing.mm:null].filter(Boolean).join(" · "),point,kind:obstacle.kind}];
  })];
}

/** Collision-free labels in screen/page coordinates. Crowded entries stay in the legend. */
export function layoutRoutingLabels(entries,{bounds,occupied=[],measure,lineHeight=20}) {
  const boxes=occupied.slice(),result=[];
  const overlaps=(a,b)=>a.x<b.x+b.width+3&&b.x<a.x+a.width+3&&a.y<b.y+b.height+3&&b.y<a.y+a.height+3;
  const inside=b=>b.x>=bounds.x&&b.y>=bounds.y&&b.x+b.width<=bounds.x+bounds.width&&b.y+b.height<=bounds.y+bounds.height;
  for(const entry of entries) {
    const width=measure(entry.mark)+10,height=lineHeight;
    let box=null;
    const offsets=[[1,-1],[1,1],[-1,-1],[-1,1],[0,-1],[0,1],[1,0],[-1,0]];
    for(let radius=14;radius<Math.max(bounds.width,bounds.height)*2&&!box;radius+=lineHeight+4) {
      for(const [dx,dy] of offsets) {
        const candidate={x:Math.max(bounds.x,Math.min(bounds.x+bounds.width-width,entry.point.x+dx*radius-(dx<0?width:dx===0?width/2:0))),
          y:Math.max(bounds.y,Math.min(bounds.y+bounds.height-height,entry.point.y+dy*radius-(dy<=0?height:0))),width,height};
        if(inside(candidate)&&!boxes.some(other=>overlaps(candidate,other))){box=candidate;break;}
      }
    }
    if(box)boxes.push(box);
    result.push({...entry,box});
  }
  return result;
}

export function drawRoutingLabels(ctx,labels) {
  ctx.save();ctx.setLineDash([]);ctx.lineWidth=1;
  for(const entry of labels) {
    if(!entry.box)continue;
    const b=entry.box;
    ctx.strokeStyle="#64748b";ctx.beginPath();ctx.moveTo(entry.point.x,entry.point.y);
    ctx.lineTo(Math.max(b.x,Math.min(b.x+b.width,entry.point.x)),Math.max(b.y,Math.min(b.y+b.height,entry.point.y)));ctx.stroke();
    ctx.fillStyle="#ffffffef";ctx.fillRect(b.x,b.y,b.width,b.height);ctx.strokeRect(b.x,b.y,b.width,b.height);
    ctx.fillStyle="#173952";ctx.fillText(entry.mark,b.x+5,b.y+b.height-5);
  }
  ctx.restore();
}

export function drawRoutingPlan(ctx, items, view, { editSelection = null, editing = true, bounds = null, occupied = [] } = {}) {
  const screen = p => ({ x: view.offsetX + p.x * view.zoom, y: view.offsetY + p.y * view.zoom });
  const stroke = points => { ctx.beginPath(); points.forEach((p, i) => { const at = screen(p); if (i) ctx.lineTo(at.x, at.y); else ctx.moveTo(at.x, at.y); }); };
  ctx.save(); ctx.font = drawFont(12);
  for (const obstacle of items.obstacles) {
    const g = obstacle.geometry;
    ctx.strokeStyle = obstacle.kind === "forbiddenZone" ? "#b42330" : "#0e7490"; ctx.fillStyle = obstacle.kind === "forbiddenZone" ? "#dc262620" : "#0e749020"; ctx.lineWidth = 2;
    if (g.pointsMm?.length) { stroke(g.pointsMm); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    const p = g.position || g.entry;
    if (p) {
      const at = screen({ x: p.xMm, y: p.yMm });
      ctx.beginPath(); ctx.arc(at.x, at.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

      if (g.exit) { stroke([{ x: p.xMm, y: p.yMm }, { x: g.exit.xMm, y: g.exit.yMm }]); ctx.stroke(); }
    }
  }
  for (const segment of items.segments) {
    const focused = editSelection?.kind === "segment" && editSelection.id === segment.id;
    ctx.strokeStyle = segment.issues.some(p => p.severity === "error") ? "#b42330" : focused ? "#ea580c" : segment.selected ? "#b66b00" : segment.reserve ? "#64748b" : "#1565c0";
    ctx.lineWidth = focused ? 5 : segment.selected ? 4 : 2;
    ctx.setLineDash(segment.reserve || segment.schemeId !== segment.toSchemeId ? [7, 5] : []);
    stroke(segment.points); ctx.stroke(); ctx.setLineDash([]);
    if(segment.selected)for(const point of segment.points.slice(1,-1)){const p=screen(point);ctx.fillStyle=ctx.strokeStyle;ctx.fillRect(p.x-3,p.y-3,6,6);}
  }
  const entries=routingPlanLegend(items).map(entry=>({...entry,point:screen(entry.point)}));
  const markers=items.segments.flatMap(segment=>segment.points.map(p=>{const at=screen(p);return {x:at.x-8,y:at.y-8,width:16,height:16};}));
  const area=bounds||{x:8,y:8,width:Math.max(0,(ctx.canvas?.clientWidth||ctx.canvas?.width||1000)-16),height:Math.max(0,(ctx.canvas?.clientHeight||ctx.canvas?.height||800)-16)};
  drawRoutingLabels(ctx,layoutRoutingLabels(entries,{bounds:area,occupied:[...occupied,...markers],measure:label=>ctx.measureText(label).width}));
  for (const handle of items.handles) {
    if (handle.kind === "insert" && !editing) continue;
    const p = screen(handle.point); const active = editSelection?.kind === handle.kind && editSelection.id === handle.id;
    ctx.fillStyle = active ? "#ea580c" : "#fff"; ctx.strokeStyle = "#b66b00"; ctx.lineWidth = 2;
    if (handle.kind === "node") { ctx.fillRect(p.x - 6, p.y - 6, 12, 12); ctx.strokeRect(p.x - 6, p.y - 6, 12, 12); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(p.x - 4, p.y); ctx.lineTo(p.x + 4, p.y); ctx.moveTo(p.x, p.y - 4); ctx.lineTo(p.x, p.y + 4); ctx.stroke(); }
  }
  ctx.restore();
}
