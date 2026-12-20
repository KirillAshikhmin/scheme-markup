// Выделение чертежа — только состояние сеанса, не формат проекта.
import { effectiveSchemeObject, findWall, openingsInWall, schemeObjectCorners, schemeObjectsOnScheme, wallsOnScheme, wallVectors, wallThicknessAnchorOf, wallOwnHeightMm, wallGlassOf, wallPaintOf, openingHasLeaf, openingCanGlaze, openingGlazed, OPENING_KINDS, OPENING_HINGES, OPENING_SWINGS, openingTitle, schemeObjectColors, schemeObjectMountOf, schemeObjectKeyOf } from "./model.js";
import { strings } from "./strings.js";
import { objectCatalogInOrder } from "./objectCatalog.js";
import { wallBodyGeometry } from "./wallBodyGeometry.js";
import { markSelectionBox, markSelectionSegment, markSelectionToggle } from "./markSelection.js";

export function drawingSelectionKey(item) { return item.kind + ":" + item.id; }

export function drawingSelectionToggle(selected, hits) {
  const entries = [...(selected || []), ...(hits || [])].filter((item) => item && ["wall", "opening", "object"].includes(item.kind));
  const byKey = new Map(entries.map((item) => [drawingSelectionKey(item), item]));
  return markSelectionToggle((selected || []).filter((item) => item.kind !== "outline").map(drawingSelectionKey), (hits || []).map(drawingSelectionKey)).map((key) => byKey.get(key));
}

/** Видимые элементы только этой схемы; скрытые вещи рамке не принадлежат. */
export function drawingSelectionSubjects(project, schemeId, options = {}) {
  const result = [];
  if (options.walls !== false) for (const wall of wallsOnScheme(project, schemeId)) {
    result.push({ kind: "wall", id: wall.id });
    for (const opening of openingsInWall(project, wall.id)) result.push({ kind: "opening", id: opening.id });
  }
  const hidden = new Set(options.hiddenObjectIds || []);
  if (options.objects !== false) for (const object of schemeObjectsOnScheme(project, schemeId)) {
    if (!hidden.has(object.id)) result.push({ kind: "object", id: object.id });
  }
  return result;
}

function drawingSelectionBand(a, b, width) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  const nx = length ? -dy / length * width / 2 : 0, ny = length ? dx / length * width / 2 : 0;
  return [{x:a.x+nx,y:a.y+ny},{x:b.x+nx,y:b.y+ny},{x:b.x-nx,y:b.y-ny},{x:a.x-nx,y:a.y-ny}];
}

/** Реальные многоугольники в мм: смещённое тело стены, ширина проёма, полосы. */
export function drawingSelectionPolygons(project, item) {
  if (item.kind === "wall") {
    const wall = findWall(project, item.id);
    if (!wall) return [];
    const body = wallBodyGeometry(wall);
    return [drawingSelectionBand(body.aMm, body.bMm, wall.thicknessMm)];
  }
  if (item.kind === "opening") {
    const opening = (project.openings || []).find((entry) => entry.id === item.id);
    const wall = opening && findWall(project, opening.wallId);
    const body = wall && wallBodyGeometry(wall), vector = body && wallVectors(body);
    if (!vector) return [];
    const point = (at) => ({x:body.aMm.x+vector.u.x*at,y:body.aMm.y+vector.u.y*at});
    return [drawingSelectionBand(point(opening.atMm), point(opening.atMm+opening.widthMm), wall.thicknessMm)];
  }
  const source = (project.schemeObjects || []).find((entry) => entry.id === item.id);
  if (!source) return [];
  const object = effectiveSchemeObject(project, source);
  if (object.shape !== "polyline") return [schemeObjectCorners(object)];
  return (object.pointsMm || []).slice(1).map((point, index) => drawingSelectionBand(object.pointsMm[index], point, object.depthMm));
}

function drawingSelectionPolygonHit(points, rect) {
  if (!points.length) return false;
  if (points.some((point, index) => markSelectionSegment(point, points[(index+1)%points.length], rect))) return true;
  // Рамка может целиком оказаться внутри большой вещи или толстой стены.
  const p = {x:rect.x,y:rect.y};
  let inside = false;
  for (let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[i],b=points[j];
    if ((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}

/** Рамка задана в экранных px, view — обычный мост мастерской мм → px. */
export function drawingSelectionInRect(project, schemeId, view, box, options = {}) {
  const rect = markSelectionBox(box);
  if (!rect || !rect.width || !rect.height) return [];
  const screen = (point) => ({x:point.x*view.zoom+view.offsetX,y:point.y*view.zoom+view.offsetY});
  return drawingSelectionSubjects(project, schemeId, options).filter((item) =>
    drawingSelectionPolygons(project, item).some((polygon) => drawingSelectionPolygonHit(polygon.map(screen), rect)));
}

/** Поля общей карточки с явной применимостью и смешанным значением.
 * Чтение не материализует значения по умолчанию в старом объекте. */
export function drawingSelectionProperties(project, selection) {
  const chosen = new Set((selection || []).map(drawingSelectionKey));
  const groups = { wall: (project.walls || []).filter((item) => chosen.has("wall:"+item.id)), opening: (project.openings || []).filter((item) => chosen.has("opening:"+item.id)), object: (project.schemeObjects || []).filter((item) => chosen.has("object:"+item.id)) };
  const fields = [];
  const add = (kind, key, label, read, options = {}) => {
    const items = groups[kind].filter(options.applies || (() => true));
    if (!items.length) return;
    const values = items.map(read), mixed = values.some((value) => value !== values[0]);
    fields.push({kind,key,label,count:items.length,value:mixed?null:values[0],mixed,...options});
  };
  add("wall","thicknessMm",strings.workshop.thickness,(wall)=>wall.thicknessMm);
  add("wall","anchor",strings.workshop.wallAnchor,wallThicknessAnchorOf,{choices:[["center",strings.workshop.wallAnchorCenter],["left",strings.elevation.side_left],["right",strings.elevation.side_right]]});
  add("wall","heightMm",strings.workshop.wallHeight,wallOwnHeightMm,{nullable:true});
  add("wall","glass",strings.workshop.wallGlass,wallGlassOf,{boolean:true});
  for (const side of ["left","right"]) add("wall","paint_"+side,strings.workshop.paint+" · "+strings.elevation["side_"+side],(wall)=>wallPaintOf(wall,side),{color:true,nullable:true});
  add("opening","kind",strings.workshop.groupOpeningKind,(opening)=>opening.kind,{choices:OPENING_KINDS.map((kind)=>[kind,openingTitle({kind})])});
  for (const [key,label] of [["widthMm","openingWidth"],["heightMm","openingHeight"],["heightAboveFloorMm","openingFloor"],["atMm","openingAt"]]) add("opening",key,strings.workshop[label],(opening)=>opening[key]);
  add("opening","glazed",strings.workshop.openingGlazed,(opening)=>openingGlazed(opening),{boolean:true,applies:(opening)=>openingCanGlaze(opening.kind)});
  add("opening","hinge",strings.workshop.groupHinge,(opening)=>opening.hinge,{choices:OPENING_HINGES.map((key)=>[key,strings.openingHinges[key]]),applies:(opening)=>openingHasLeaf(opening.kind)});
  add("opening","swing",strings.workshop.groupSwing,(opening)=>opening.swing,{choices:OPENING_SWINGS.map((key)=>[key,strings.openingSwings[key]]),applies:(opening)=>openingHasLeaf(opening.kind)});
  add("object","catalogKey",strings.workshop.objectChange,(object)=>schemeObjectKeyOf(project,object),{choices:objectCatalogInOrder().map((entry)=>[entry.key,entry.name])});
  add("object","widthMm",strings.workshop.objectWidth,(object)=>object.widthMm,{applies:(object)=>object.shape!=="polyline"});
  add("object","depthMm",strings.workshop.objectDepth,(object)=>object.depthMm);
  add("object","turnDeg",strings.workshop.objectTurn,(object)=>object.turnDeg||0,{applies:(object)=>object.shape!=="polyline" && !object.mounting});
  add("object","heightMm",strings.workshop.objectHeight,(object)=>object.heightMm??null,{nullable:true});
  add("object","heightAboveFloorMm",strings.workshop.objectFloor,(object)=>object.heightAboveFloorMm||0,{applies:(object)=>!object.mounting && schemeObjectMountOf(project,object)!=="ceiling"});
  add("object","dropMm",strings.workshop.objectDrop,(object)=>object.heightAboveFloorMm||0,{applies:(object)=>!object.mounting && schemeObjectMountOf(project,object)==="ceiling"});
  for (const part of ["main","second"]) add("object","color_"+part,strings.workshop["objectColor_"+part],(object)=>schemeObjectColors(object)[part],{color:true,nullable:true});
  return fields;
}
