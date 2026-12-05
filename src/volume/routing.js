import { buildRoutingView, routingCabinetNodeIds } from "../routing/presentation.js";
import { routingFloorStamp } from "../routing/geometry.js";
import { routingSystemList } from "../routing/systemStyle.js";
import { routingLaidCablePaths, routingFirstLegPath } from "../routing/layout.js";
import { routingCeilingBoxes } from "../routing/boxes.js";
import { schemeAnchorOf } from "../model.js";
import { volumeRoomKeyAt } from "./shapes.js";

function routingSegmentMiddle(points) {
  if (!points.length) return null;
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y, points[i].z - points[i - 1].z);
  if (!total) return points[0];
  let along = 0;
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y, points[i].z - points[i - 1].z);
    if (along + length >= total / 2) {
      const t = (total / 2 - along) / length;
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t, z: points[i - 1].z + (points[i].z - points[i - 1].z) * t };
    }
    along += length;
  }
  return points.at(-1);
}

/** Projection only. World points stay available for parity with plan/PDF;
 * scene translation subtracts the selected physical floor datum and XY origin.
 * Каждый участок получает помещение: кадр приглушает чужие помещения, чтобы
 * линии за стеной не сливались с линиями текущей комнаты. */
export function volumeRoutingOverlay(project, schemeId, options = {}) {
  const view = options.view || buildRoutingView(project, options.selection, options);
  const floor = view.geometry.floors.find(f=>f.schemeId === schemeId);
  const baseMm = floor?.datum ? floor.datum.baseMm : project.schemes.length === 1 ? 0 : null;
  const origin = floor?.originMm;
  const local = p => ({x:p.x-origin.x,y:p.y-origin.y,z:p.z-baseMm});
  const visible = view.visibleCables || view.cables;
  const highlight = options.highlightCableIds instanceof Set ? options.highlightCableIds : new Set(options.highlightCableIds || []);
  const layoutBySegment = options.layoutBySegment || null;
  const laidPaths = layoutBySegment ? routingLaidCablePaths(project, view.geometry, { auto: true }) : null;
  const focusRoom = options.focusRoom ?? null;
  const stack = volumeRoutingFloorPlan(project,schemeId,view.geometry);
  const floors = new Set(stack ? stack.floors.map(f=>f.schemeId) : [schemeId]);
  // Монтажная раскладка: каждый кабель — свои куски с дугами на углах, а не
  // осевой сегмент со сдвигом. Оси остаются для проекта без раскладки.
  const laidSegments = !origin || !Number.isFinite(baseMm) || !laidPaths ? [] : visible.flatMap(cable => {
    const laid = laidPaths.get(cable.id);
    if (!laid?.laid) return [];
    return laid.pieces.filter(piece => floors.has(piece.schemeId) && floors.has(piece.toSchemeId)).map(piece => {
      const linePoints = piece.points.map(local);
      const room = options.rooms ? volumeRoomKeyAt(options.rooms, routingSegmentMiddle(linePoints)) : null;
      return { id: "laid:" + cable.id + ":" + piece.schemeId + ":" + piece.toSchemeId, points: linePoints,
        systems: routingSystemList(cable.systems?.length ? cable.systems : cable.system ? [cable.system] : []),
        selected: cable.selected || highlight.has(cable.id),
        reserve: cable.status === "reserve",
        cableIds: [cable.id], issues: [], room, foreign: focusRoom != null && room !== focusRoom };
    });
  });
  const cabinetNodes = !origin || !Number.isFinite(baseMm) ? new Set() : routingCabinetNodeIds(project);
  const segments = !origin || !Number.isFinite(baseMm) ? [] : view.geometry.segments.filter(s=>s.points.length && floors.has(s.schemeId) && floors.has(s.toSchemeId) && visible.some(c=>c.walk.some(step=>step.segmentId === s.id))).flatMap(s=>{
    const cables = visible.filter(c=>c.walk.some(step=>step.segmentId === s.id));
    const issues = (view.geometry.problems || []).filter(issue=>issue.refs.some(ref=>ref.collection==="routingSegments" && ref.id===s.id));
    const shownPoints = cabinetNodes.has(s.fromNodeId) ? routingFirstLegPath(s.points)
      : cabinetNodes.has(s.toNodeId) ? routingFirstLegPath([...s.points].reverse()).reverse()
      : s.points;
    const points=shownPoints.map(local);
    const layout=layoutBySegment?.get(s.id);
    const segmentOf = (linePoints, cable) => {
      const room=options.rooms ? volumeRoomKeyAt(options.rooms,routingSegmentMiddle(linePoints)) : null;
      return {id:cable ? s.id+":"+cable.id : s.id,points:linePoints,
        systems:routingSystemList((cable ? (cable.systems?.length?cable.systems:cable.system?[cable.system]:[]) : cables.flatMap(c=>c.systems?.length?c.systems:c.system?[c.system]:[]))),
        selected:cable ? (cable.selected || highlight.has(cable.id)) : cables.some(c=>c.selected || highlight.has(c.id)),
        reserve:cable ? cable.status === "reserve" : cables.every(c=>c.status === "reserve"),
        cableIds:cable ? [cable.id] : cables.map(c=>c.id),
        issues:issues.map(issue=>issue.severity),room,foreign:focusRoom!=null && room!==focusRoom};
    };
    // В режиме раскладки кабели рисует laidSegments; оси не задваиваются.
    if (layout?.offsets?.size && !laidPaths) {
      const side = layout.side === "right" ? -1 : 1;
      return cables.flatMap(cable => {
        const place = layout.offsets.get(cable.id);
        if (!place) return [];
        const shifted = points.map((point, index) => {
          const before = points[Math.max(0, index - 1)], after = points[Math.min(points.length - 1, index + 1)];
          const dx = after.x - before.x, dy = after.y - before.y, length = Math.hypot(dx, dy) || 1;
          const shift = side * place.offsetMm;
          return { x: point.x - dy / length * shift, y: point.y + dx / length * shift, z: point.z };
        });
        return [segmentOf(shifted, cable)];
      });
    }
    if (laidPaths) return [];
    return [segmentOf(points, null)];
  });
  const nodeKinds=["junction","powerSupply","controller","ledFeed"];
  const nodes = !origin || !Number.isFinite(baseMm) ? [] : view.geometry.nodes.filter(n=>n.xyzMm && floors.has(n.schemeId) && view.nodes.some(raw=>raw.id===n.id && nodeKinds.includes(raw.kind))).map(n=>({id:n.id,point:local(n.xyzMm),kind:view.nodes.find(raw=>raw.id===n.id).kind}));
  return {readonly:true,segmentPoints:view.segmentPointsWorld,segments:[...segments,...laidSegments],nodes,boxes:routingCeilingBoxes(project),baseMm,originMm:origin,problems:view.problems,focusRoom};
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
