import { buildRoutingView } from "../routing/presentation.js";
import { routingFloorStamp } from "../routing/geometry.js";
import { routingSystemList } from "../routing/systemStyle.js";
import { schemeAnchorOf } from "../model.js";

/** Projection only. World points stay available for parity with plan/PDF;
 * scene translation subtracts the selected physical floor datum and XY origin. */
export function volumeRoutingOverlay(project, schemeId, options = {}) {
  const view = options.view || buildRoutingView(project, options.selection, options);
  const floor = view.geometry.floors.find(f=>f.schemeId === schemeId);
  const baseMm = floor?.datum ? floor.datum.baseMm : project.schemes.length === 1 ? 0 : null;
  const origin = floor?.originMm;
  const local = p => ({x:p.x-origin.x,y:p.y-origin.y,z:p.z-baseMm});
  const visible = view.visibleCables || view.cables;
  const stack = volumeRoutingFloorPlan(project,schemeId,view.geometry);
  const floors = new Set(stack ? stack.floors.map(f=>f.schemeId) : [schemeId]);
  const segments = !origin || !Number.isFinite(baseMm) ? [] : view.geometry.segments.filter(s=>s.points.length && floors.has(s.schemeId) && floors.has(s.toSchemeId) && visible.some(c=>c.walk.some(step=>step.segmentId === s.id))).map(s=>{
    const cables = visible.filter(c=>c.walk.some(step=>step.segmentId === s.id));
    const issues = (view.geometry.problems || []).filter(issue=>issue.refs.some(ref=>ref.collection==="routingSegments" && ref.id===s.id));
    return {id:s.id,points:s.points.map(local),systems:routingSystemList(cables.flatMap(c=>c.systems?.length?c.systems:c.system?[c.system]:[])),
      selected:cables.some(c=>c.selected),reserve:cables.every(c=>c.status === "reserve"),cableIds:cables.map(c=>c.id),
      issues:issues.map(issue=>issue.severity)};
  });
  const nodeKinds=["junction","powerSupply","controller","ledFeed"];
  const nodes = !origin || !Number.isFinite(baseMm) ? [] : view.geometry.nodes.filter(n=>n.xyzMm && floors.has(n.schemeId) && view.nodes.some(raw=>raw.id===n.id && nodeKinds.includes(raw.kind))).map(n=>({id:n.id,point:local(n.xyzMm),kind:view.nodes.find(raw=>raw.id===n.id).kind}));
  return {readonly:true,segmentPoints:view.segmentPointsWorld,segments,nodes,baseMm,originMm:origin,problems:view.problems};
}

/** Physical stack; unmeasured floors are omitted, never positioned by the visual
 * stack's height/slab defaults. Missing inputs remain visible in routing checks. */
export function volumeRoutingFloorPlan(project, schemeId, geometry) {
  const current = geometry.floors.find(f=>f.schemeId===schemeId);
  const base = current?.datum?.baseMm;
  if (!Number.isFinite(base)) return null;
  const floors = geometry.floors.filter(f=>Number.isFinite(f.datum?.baseMm) && schemeAnchorOf(project,f.schemeId)
    && f.datum.alignmentConfirmed && f.datum.geometryStamp===routingFloorStamp(project,f.schemeId))
    .map(f=>({schemeId:f.schemeId,current:f.schemeId===schemeId,baseMm:f.datum.baseMm-base,shiftMm:{x:f.originMm.x-current.originMm.x,y:f.originMm.y-current.originMm.y}}))
    .sort((a,b)=>a.baseMm-b.baseMm);
  return floors.length>1 && floors.some(f=>f.current) ? {floors} : null;
}
