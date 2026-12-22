import { workshopSnapMm, WORKSHOP_UNIT, drawWorkshopDimension } from "./workshop.js";
import {openEquipmentNodeUnit} from "./equipmentElectrical.js";
import { openEquipmentWindow } from "./equipment.js";
import { routingCableCoreDialog, routingTerminalDialog, routingPortSignalsDialog, routingTraceDialog, routingTraceLinesForMark } from "./routingTerminals.js";
import { routingNetworkDialog, routingSeparationDialog, routingZoneDialog } from "./routingNetwork.js";
import { routingDecisionDialog } from "./routingDecisions.js";
import { routingJunctionPatch, splitCableAtJunction } from "../routing/junctions.js";
import { openElectricalProject } from "./electricalProject.js";
import { electricalAccessOf, electricalMarkIsPhysical, electricalGroupRows } from "../routing/electricalProject.js";
import { openRoutingCalculation } from "./routingCalculation.js";
import { volumeParamsRead, volumeParamsClock, volumeParamsWatch, volumeParamsFlag } from "./volumeParams.js";
import { volumeSimLive, volumeKeyMove, volumeStanceKey, volumeTouchZone, volumeStickFollow, volumePadVector, volumeTouchLook, volumeClampPitch, VOLUME_STICK_RADIUS, VOLUME_STICK_RUN, VOLUME_TAP_SLOP_PX } from "./volume.js";
import { volumeRoomKeyAt, volumeScreenAt } from "../volume.js";
import { volumeNavigationLook, volumeNavigationZoom, volumeNavigationFly, volumeNavigationInput, volumeNavigationTouches } from "../volume/navigation.js";
import { volumeAroundEye, volumeAroundReach, volumeAroundPan, volumeAroundFit, VOLUME_AROUND_PITCH_DEG } from "../volume.js";
import { gestureWheel, gestureMeasureFree } from "../gestures.js";
import { simLive, simWatch } from "../simulation.js";
import { volumeLiveLight, volumeMeshLamps, volumeMood, volumeSiteOf } from "../volume.js";
import { volumeClockStamp, volumeDayDateOf, volumeDayTimes } from "../clockMath.js";
import { volumeScene, volumeStackScene } from "../volume/scene.js";
import { volumeRoutingOverlay, volumeRoutingFloorPlan } from "../volume/routing.js";
import { volumeGlLoad, volumeGlMake } from "../volumeGl.js";
import { routingWorkspaceChecks } from "../projectChecks.js";
import { measureAdd, measureAim, measureEnds, measureDrop, measureKeyOf, measureDrawingLines } from "../measure.js";
import { buildRoutingInput, planRouting } from "../routing/planner.js";
import { routingTwistCard, routingCableContacts, routingConnectionsButton, routingConnectionsPicker, routingBusDialog, routingBusCableDialog } from "./routingConnections.js";
import { PANEL_IDS, registerPanel, appAllows, panelHidden, setPanelHidden, setScreen } from "../app.js";
import { createRoutingLine, setRoutingLedFeeds, applyRoutingPatch, applyRoutingProposal, routingInputStamp, findScheme, schemesInOrder, labelOf, findType, styleOf, markSizes, markPlace, effectiveMarkPlace,effectiveMarkGeometry, planFractionToMm, drawingBoundsMm, schemeAnchorOriginMm, setSchemeAnchor, setSchemeWallHeight, schemeAnchorOf, wallHeightOf, nextIds, wallCornerTargets } from "../model.js";
import { ROUTING_SYSTEMS, routingIssue } from "../routing/model.js";
import { routingAlignCorridor, routingAcceptLayout, routingEditPatch, routingAffectedCables, routingGestureFrame } from "../routing/editing.js";
import { routingPlanItems, drawRoutingPlan, hitRoutingPlan, routingPlanLegend, routingPlanLabels, layoutRoutingLabels, drawRoutingLabels } from "../routing/render.js";
import { ROUTING_SYSTEM_ORDER, routingSystemPaint, routingSystemList, routingSystemText } from "../routing/systemStyle.js";
import { routingEndpointFromMark, routingFloorStamp, routingPassageStamp, buildRoutingGeometry, routingLedGeometry, routingLedHostGeometry, routingLedHostStamp, routingLedPoint } from "../routing/geometry.js";
import { routingCheckRequest, routingCheckCancel, routingCheckCached } from "../routingCheckClient.js";
import { routingRunChecks } from "./routingJobs.js";
import { routingCorridorChanges, routingUnusedSegments, routingSegmentLayout, routingLayoutOrderProposal, routingAutoLayout, routingPlacementView, routingLayoutSettings, routingPathCrossings, routingPreviewCabinetExits, routingPreviewBendProblems, routingPreviewRiserProblems } from "../routing/layout.js";
import { routingOutputCheckState, buildRoutingView, routingIssueTarget, routingNodeLabel, routingIssueGroups, routingPlannerIssueGroups, routingIssueSummary, routingIssuePlanMarkers, routingClusterIssueMarkers, routingIssuePairLabel, routingFilterIssues, routingRoomIndex, routingCableInRoom, routingIssueRooms, routingSelectionCableIds, routingLineMarks } from "../routing/presentation.js";
import { canvasCommit } from "../canvas.js";
import { drawShape, drawDrawing, drawMeasure, drawingUnitBridge, drawFont, DRAWING_ACTIVE, drawDraftGuides, drawSnapCorner } from "../render.js";
import { createPlanNav } from "../planNav.js";
import { getImage } from "../store.js";
import { strings, text } from "../strings.js";
import { uiEl, uiButton, uiIconButton, uiField, uiTypingTarget, uiFieldTarget, uiSpaceTarget, uiDialogDepth } from "./ui.js";

function routingSelectControl(options, value, change) {
  const select = uiEl("select", { class: "ui-select", on: change ? { change } : {} });
  for (const [id, label] of options) select.append(uiEl("option", { value: id, text: label }));
  select.value = value;
  return select;
}

function routingLedEquipmentChoice(choices,value,missingLabel,name) {
  const selected=value??"",rows=[...choices];
  if(selected!==""&&!rows.some(([id])=>id===selected))rows.push([selected,missingLabel(selected)]);
  const control=routingSelectControl(rows,selected);control.name=name;return control;
}
function routingLedEquipmentUnitPhysical(project,unit) {
  if(unit.location?.markId!=null&&!electricalMarkIsPhysical(project,unit.location.markId))return false;
  if(unit.location?.routingNodeId!=null){
    const node=project.routingNodes?.find(row=>row.id===unit.location.routingNodeId);
    if(!node||node.host?.markId&&!electricalMarkIsPhysical(project,node.host.markId))return false;
  }
  return true;
}
function routingLedEquipmentFunctionRows(project,nodeId,portId,signal) {
  const node=project.routingNodes?.find(row=>row.id===nodeId);
  return (project.equipmentFunctions||[]).filter(fn=>["input","output"].includes(fn.kind)&&project.equipmentUnits?.some(unit=>unit.id===fn.unitId&&routingLedEquipmentUnitPhysical(project,unit))&&(!node?.host?.markId||electricalMarkIsPhysical(project,node.host.markId))&&(node?.data?.equipmentUnitId==null||node.data.equipmentUnitId===fn.unitId)&&fn.endpoints?.some(end=>end.nodeId===nodeId&&end.portId===portId&&(!signal||end.signal==null||end.signal===signal))).map(fn=>[fn.id,(project.equipmentUnits.find(unit=>unit.id===fn.unitId)?.label||"")+" · "+fn.label+" (#"+fn.id+")"]);
}
/** The actual LED form uses this editor; reading it does not allocate IDs or change ports. */
export function routingLedEquipmentFields(project,section=null,options={}) {
  const words=strings.routing,w=strings.electricalProject,editable=options.editable!==false;
  const element=uiEl("div",{class:"routing-led-feeds",attrs:{"data-routing-led-equipment":""}});
  const unknown=id=>text("routing.ledFunctionMapUnknown",{id});
  const units=(project.equipmentUnits||[]).filter(unit=>unit.kind==="linearMaterial"&&routingLedEquipmentUnitPhysical(project,unit));
  const unit=routingLedEquipmentChoice([["",words.unassigned],...units.map(row=>[row.id,row.label+" (#"+row.id+")"])],section?.equipmentUnitId,id=>text("routing.ledEquipmentMissing",{id}),"led.equipmentUnitId");unit.disabled=!editable;
  element.append(uiField(words.ledEquipmentUnit,unit),uiEl("h4",{text:words.ledFunctionLinks}),uiEl("p",{class:"routing-note",text:words.ledFunctionLinksHint}));
  const list=uiEl("div",{class:"routing-led-feed-list",attrs:{"data-routing-led-channel-map":""}});const rows=[];let serial=0;
  const nodeIds=()=>options.nodeIds?options.nodeIds():[section?.powerSupplyNodeId,section?.controllerNodeId,...(section?.feedNodeIds||[])].filter(Boolean);
  const replace=(control,choices)=>{const value=control.value;const entries=[...choices];if(value&&!entries.some(([id])=>id===value))entries.push([value,unknown(value)]);control.replaceChildren(...entries.map(([value,text])=>uiEl("option",{value,text})));control.value=value;};
  const add=(prior={},index=null)=>{
    const row={index,removed:false,prior,element:uiEl("fieldset",{class:"routing-led-feed",attrs:{"data-led-map-row":index==null?"new-"+(++serial):String(index)}})};
    row.node=routingLedEquipmentChoice([["",words.unassigned],...(project.routingNodes||[]).filter(node=>nodeIds().includes(node.id)).map(node=>[node.id,node.label||node.id])],prior.nodeId,unknown,"led.channelMap.nodeId");
    row.port=routingLedEquipmentChoice([["",words.unassigned],...(project.routingNodes?.find(node=>node.id===prior.nodeId)?.ports||[]).map(port=>[port.id,port.label||port.id])],prior.portId,unknown,"led.channelMap.portId");
    row.channel=uiEl("input",{class:"ui-input",type:"text",value:prior.channel??"",attrs:{name:"led.channelMap.channel"}});
    row.signal=routingLedEquipmentChoice([["",words.unassigned],...(project.routingNodes?.find(node=>node.id===prior.nodeId)?.ports?.find(port=>port.id===prior.portId)?.signals||[]).map(contact=>[contact.signal,contact.signal])],prior.signal,unknown,"led.channelMap.signal");
    row.fn=routingLedEquipmentChoice([["",w.functionUnbound],...routingLedEquipmentFunctionRows(project,prior.nodeId,prior.portId,prior.signal)],prior.functionId,id=>text("electricalProject.functionMissing",{id}),"led.channelMap.functionId");
    const refresh=()=>{
      replace(row.node,[["",words.unassigned],...(project.routingNodes||[]).filter(node=>nodeIds().includes(node.id)).map(node=>[node.id,node.label||node.id])]);
      const node=project.routingNodes?.find(node=>node.id===row.node.value);replace(row.port,[["",words.unassigned],...(node?.ports||[]).map(port=>[port.id,port.label||port.id])]);
      const port=node?.ports?.find(port=>port.id===row.port.value);replace(row.signal,[["",words.unassigned],...(port?.signals||[]).map(contact=>[contact.signal,contact.signal])]);
      replace(row.fn,[["",w.functionUnbound],...routingLedEquipmentFunctionRows(project,row.node.value,row.port.value,row.signal.value)]);
    };
    row.refresh=refresh;row.node.addEventListener("change",refresh);row.port.addEventListener("change",refresh);row.signal.addEventListener("change",refresh);
    row.element.append(uiField(words.ledFunctionMapNode,row.node),uiField(words.ledFunctionMapPort,row.port),uiField(words.ledFunctionMapChannel,row.channel),uiField(words.ledFunctionMapSignal,row.signal),uiField(w.equipmentFunction,row.fn));
    const remove=uiButton(words.ledFunctionMapRemove,{attrs:{"data-led-map-remove":""},on:{click:()=>{row.removed=true;row.element.remove();}}});remove.disabled=!editable;row.element.append(remove);
    for(const control of [row.node,row.port,row.channel,row.signal,row.fn])control.disabled=!editable;
    if(index==null)for(const control of [row.node,row.port,row.channel])control.required=true;
    rows.push(row);list.append(row.element);return row;
  };
  for(const [index,row] of (section?.channelMap||[]).entries())add(row,index);
  const addButton=uiButton(words.ledFunctionMapAdd,{attrs:{"data-led-map-add":""},on:{click:()=>add().node.focus()}});addButton.disabled=!editable;element.append(list,addButton);
  return {element,refresh:()=>rows.filter(row=>!row.removed).forEach(row=>row.refresh()),read:()=>({equipmentUnitId:unit.value||null,channelRows:rows.map(row=>({...((row.index==null)?{}:{index:row.index}),...(row.removed?{remove:true}:{nodeId:row.node.value,portId:row.port.value,channel:row.channel.value,signal:row.signal.value,functionId:row.fn.value})}))})};
}
function routingLedEquipmentPrepared(project,section,assignment={}) {
  const problems=[];const previous=section.channelMap||[];const mapped=[];const seen=new Set();const editedChannels=new Set();
  const fail=field=>problems.push(routingIssue("input",field,[{collection:"routingLedSections",id:section.id}]));
  const next={...section};
  if(Object.hasOwn(assignment,"equipmentUnitId")){
    const id=assignment.equipmentUnitId||null;
    if(id!== (section.equipmentUnitId??null)){
      if(id){const units=(project.equipmentUnits||[]).filter(unit=>unit.id===id);const unit=units.length===1?units[0]:null;if(!unit||unit.kind!=="linearMaterial"||!routingLedEquipmentUnitPhysical(project,unit))fail("equipmentUnitId");else next.equipmentUnitId=id;}
      else delete next.equipmentUnitId;
    }
  }
  if(!Object.hasOwn(assignment,"channelRows"))return {section:next,problems};
  if(!Array.isArray(assignment.channelRows)){fail("channelMap");return {section:next,problems};}
  for(const input of assignment.channelRows){
    const existing=input.index!=null;
    if(existing&&(!Number.isInteger(input.index)||!previous[input.index]||seen.has(input.index))){fail("channelMap.index");continue;}
    if(existing)seen.add(input.index);if(input.remove)continue;
    const old=existing?previous[input.index]:{};const row={...old};
    for(const key of ["nodeId","portId","channel","signal","functionId"]){
      if(!Object.hasOwn(input,key))continue;
      if(typeof input[key]!=="string"&&input[key]!==null){fail("channelMap."+key);continue;}
      const value=input[key]??"";
      if(value===(old[key]??""))continue;
      if(["signal","functionId"].includes(key)&&value==="")delete row[key];else row[key]=value.trim();
    }
    const changed=["nodeId","portId","channel","signal"].some(key=>row[key]!==old[key]);
    const changedFunction=row.functionId!==old.functionId;
    const assigning=changedFunction&&row.functionId!=null;
    if(!existing||changed||assigning){
      editedChannels.add(JSON.stringify([row.nodeId,row.channel]));
      const node=project.routingNodes?.find(node=>node.id===row.nodeId),port=node?.ports?.find(port=>port.id===row.portId);
      if(!node||!port||![section.powerSupplyNodeId,section.controllerNodeId,...(section.feedNodeIds||[])].includes(node.id)||node.host?.markId&&!electricalMarkIsPhysical(project,node.host.markId))fail("channelMap.portId");
      if(typeof row.channel!=="string"||!row.channel.trim())fail("channelMap.channel");
      if(row.signal!=null&&!port?.signals?.some(contact=>contact.signal===row.signal))fail("channelMap.signal");
      if(row.functionId!=null&&!routingLedEquipmentFunctionRows(project,row.nodeId,row.portId,row.signal).some(([id])=>id===row.functionId))fail("channelMap.functionId");
    }
    mapped.push(row);
  }
  if(previous.some((_row,index)=>!seen.has(index)))fail("channelMap.index");
  for(const key of editedChannels)if(mapped.filter(row=>JSON.stringify([row.nodeId,row.channel])===key).length>1)fail("channelMap.channel");
  next.channelMap=mapped;return {section:next,problems};
}
/** Both model writes are private drafts; the caller records one final history step. */
export function routingLedEquipmentSave(project,input,assignment={}) {
  const drafted=setRoutingLedFeeds(project,input);
  if(drafted.problems.length)return drafted;
  const section=input.sectionId?drafted.project.routingLedSections.find(row=>row.id===input.sectionId):drafted.project.routingLedSections.at(-1);
  if(!section)return {project,changed:false,problems:[routingIssue("input","sectionId")]};
  const prepared=routingLedEquipmentPrepared(drafted.project,section,assignment);
  if(prepared.problems.length)return {project,changed:false,problems:prepared.problems};
  const final=routingInputStamp(section)===routingInputStamp(prepared.section)?drafted:applyRoutingPatch(drafted.project,{put:{routingLedSections:[prepared.section]}},{expectedStamp:routingInputStamp(drafted.project)});
  if(final.problems.length)return {project,changed:false,problems:final.problems};
  return {...final,changed:routingInputStamp(final.project)!==routingInputStamp(project)};
}

/** Верхние подсказки, нижняя панель и открытые поверх поля списки.
 * На широком экране колонки стоят за краями холста и в расчёт не входят. */
export function routingPlanArea(canvas, above, below) {
  const covers = box => box.right > canvas.left && box.left < canvas.right &&
    box.bottom > canvas.top && box.top < canvas.bottom && box.right > box.left && box.bottom > box.top;
  const top = Math.max(canvas.top, ...above.filter(covers).map(box => box.bottom));
  const bottom = Math.min(canvas.bottom, ...below.filter(covers).map(box => box.top));
  return { x: 8, y: top - canvas.top + 8, width: Math.max(0,canvas.width - 16), height: Math.max(0,bottom - top - 16) };
}

export function routingFitView(bounds, points, area) {
  let minX = bounds?.minX ?? Infinity, minY = bounds?.minY ?? Infinity;
  let maxX = bounds?.maxX ?? -Infinity, maxY = bounds?.maxY ?? -Infinity;
  for (const point of points) {
    if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
  }
  if (!Number.isFinite(minX)) { minX = minY = 0; maxX = 6000; maxY = 5000; }
  const pad = Math.min(20, area.width / 5, area.height / 5);
  const zoom = Math.max(Number.EPSILON, Math.min(
    (area.width - 2 * pad) / Math.max(1000,maxX - minX),
    (area.height - 2 * pad) / Math.max(1000,maxY - minY),
  ));
  return { zoom, offsetX: area.x + (area.width - (minX + maxX) * zoom) / 2,
    offsetY: area.y + (area.height - (minY + maxY) * zoom) / 2 };
}

export function routingCanvasSize(canvas, width, height, dpr) {
  const w = Math.round(width * dpr), h = Math.round(height * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

/** Координаты и подписи принадлежат неизменяемой редакции объекта.
 * При сдвиге все точки и прежние удачные прямоугольники смещаются одинаково.
 * Заново ищем место для свободных точек и тех, чья плашка упёрлась в край. */
export function routingLabelCache() {
  let source = null, scheme = null, labels = null;
  let last = null, zoom = null, offsets = new Map();
  const widths = new Map();
  return {
    world(project, schemeId, nodes) {
      if (project !== source || scheme !== schemeId) {
        source = project;
        scheme = schemeId;
        labels = routingPlanLabels(project, schemeId, nodes);
      }
      return labels;
    },
    reset() { last = null; widths.clear(); offsets.clear(); },
    place(entries, view, {bounds, occupied = [], measure, showText}) {
      if (last !== entries || zoom !== view.zoom) {
        offsets.clear();
        if (last !== entries) widths.clear();
        last = entries;
        zoom = view.zoom;
      }
      const {toScreen} = drawingUnitBridge(view);
      const inside = (p, width = 0, height = 0) => p.x >= bounds.x && p.y >= bounds.y &&
        p.x + width <= bounds.x + bounds.width && p.y + height <= bounds.y + bounds.height;
      const boxes = occupied.slice(), waiting = [], next = new Map();
      const projected = entries.map(entry => {
        const point = toScreen(entry.point);
        const row = {...entry, point, box: null};
        if (!inside(point) || (showText && !showText(entry))) return row;
        const old = offsets.get(entry.key);
        if (old) {
          const box = {x:point.x + old.dx, y:point.y + old.dy, width:old.width, height:old.height};
          if (inside(box,box.width,box.height)) {
            row.box = box;
            boxes.push(box);
            next.set(entry.key,old);
            return row;
          }
        }
        waiting.push(row);
        return row;
      });
      const placed = layoutRoutingLabels(waiting, { bounds, occupied: boxes, lineHeight:16, reach:56,
        measure: value => {
          if (!widths.has(value)) widths.set(value, measure(value));
          return widths.get(value);
        },
      });
      placed.forEach(({key, point, box}, index) => {
        if (!box) return;
        waiting[index].box = box;
        next.set(key, {dx:box.x-point.x, dy:box.y-point.y, width:box.width, height:box.height});
      });
      offsets = next;
      return projected;
    },
  };
}

// Развёртка по длине пути. Ближайшую точку ищем в пространстве,
// поэтому нижний и верхний концы вертикали различаются и на профиле.
export function routingHeightProfile(points, target) {
  let lengthMm = 0;
  let nearest = Infinity;
  let atMm = null;
  let zMm = null;
  const samples = [];
  for (const [i, b] of points.entries()) {
    if (![b.x,b.y,b.z].every(Number.isFinite)) return null;
    if (i) {
      const a = points[i-1];
      const dx = b.x-a.x, dy = b.y-a.y, dz = b.z-a.z;
      const length = Math.hypot(dx,dy,dz);
      if (!length) continue;
      if (target) {
        const t = Math.max(0, Math.min(1, ((target.x-a.x)*dx + (target.y-a.y)*dy + (target.z-a.z)*dz)/(length*length)));
        const distance = Math.hypot(a.x+dx*t-target.x, a.y+dy*t-target.y, a.z+dz*t-target.z);
        if (distance < nearest) {
          nearest = distance;
          atMm = lengthMm + length*t;
          zMm = a.z + dz*t;
        }
      }
      lengthMm += length;
    }
    samples.push({lengthMm,zMm:b.z});
  }
  return lengthMm ? {lengthMm, samples, atMm, zMm} : null;
}

function routingProfileChart(profile, label) {
  const chart = uiEl("canvas", {class:"routing-height-chart", attrs:{width:"420",height:"120",role:"img","aria-label":label}});
  const ctx = chart.getContext("2d");
  const heights = profile.samples.map(p => p.zMm);
  const low = Math.min(...heights), high = Math.max(...heights);
  const x = mm => 12 + 396*mm/profile.lengthMm;
  const y = mm => high === low ? 60 : 106 - 92*(mm-low)/(high-low);
  ctx.strokeStyle = "#83c6ff"; ctx.lineWidth = 4;
  ctx.beginPath();
  for (const p of profile.samples) ctx.lineTo(x(p.lengthMm), y(p.zMm));
  ctx.stroke();
  if (profile.atMm != null) {
    ctx.fillStyle = "#ffb36c"; ctx.beginPath();
    ctx.arc(x(profile.atMm),y(profile.zMm),8,0,Math.PI*2); ctx.fill();
  }
  return chart;
}

// Точки блока имеют общую подпись, у каждой иконки свой адрес и область попадания.
export function routingMarkIcons(entries, view) {
  const { toScreen } = drawingUnitBridge(view);
  return entries.flatMap(entry => (entry.markIds || []).map((id, i) => ({
    kind: "mark", markIds: [id], point: toScreen(entry.points[i]),
  })));
}

export function routingNearestIcon(icons, point, reach = 9) {
  let nearest = null;
  for (const icon of icons) {
    const distance = Math.hypot(point.x - icon.point.x, point.y - icon.point.y);
    if (distance <= reach) { nearest = icon; reach = distance; }
  }
  return nearest;
}

export function routingLabelHit(labels, point) {
  return labels.find(entry => {
    const box = entry.drawnBox || entry.box;
    return (box && point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height)
      || (entry.point && Math.hypot(point.x - entry.point.x, point.y - entry.point.y) <= 10);
  }) || null;
}

function routingCorners(project, schemeId, skip) {
  return [...wallCornerTargets(project, schemeId),
    ...(project.routingNodes || []).filter(n => n.schemeId === schemeId && !skip.includes(n.id) && n.position)
      .map(n => ({ x: n.position.xMm, y: n.position.yMm }))];
}

export function routingEditSnap(project, schemeId, hit, point, view, free) {
  const segments = project.routingSegments || [];
  const node = hit.kind === "node";
  const segment = !node && segments.find(s => s.id === hit.id);
  const skip = node ? [hit.id] : segment ? [segment.fromNodeId, segment.toNodeId] : [];
  const ids = node ? segments.filter(s=>s.fromNodeId===hit.id || s.toNodeId===hit.id)
    .map(s=>s.fromNodeId===hit.id ? s.toNodeId : s.fromNodeId).reverse() :
    hit.kind === "insert" && segment ? [segment.toNodeId,segment.fromNodeId] : [];
  const nodes = new Map(ids.length ? (project.routingNodes || []).filter(n=>n.schemeId===schemeId).map(n=>[n.id,n.position]) : []);
  const origin = node ? nodes.get(hit.id) : null;
  const points = ids.map(id=>nodes.get(id)).filter(p=>p && (!origin || p.xMm!==origin.xMm || p.yMm!==origin.yMm))
    .map(p=>({x:p.xMm,y:p.yMm}));
  const corners = free ? [] : routingCorners(project, schemeId, skip);
  return workshopSnapMm(points, point, view, {corners, free, lineSnap:true});
}

/** И для показа, и для фиксации мерки, в том числе над препятствием. */
export function routingMeasurePoint(project, schemeId, screen, view, event, ends) {
  return workshopSnapMm(ends?.live && ends.from ? [ends.from] : [], drawingUnitBridge(view).toMm(screen), view,
    {free:gestureMeasureFree(event), corners:routingCorners(project, schemeId, []), lineSnap:true}).point;
}

export function routingCableLines(lines, cable) {
  const ids = new Set(cable.roles.map(role => role.lineId));
  return lines.filter(line => ids.has(line.id));
}

function mountRouting(host, api) {
  const { getState, setState, subscribe } = api;
  const words = strings.routing;
  const left = uiEl("aside", { class: "routing-pane routing-lines" });
  const middle = uiEl("div", { class: "routing-plan" });
  const right = uiEl("aside", { class: "routing-pane routing-properties" });
  const root = uiEl("div", { class: "routing-workspace" }, [left, middle, right]);
  const canvas = uiEl("canvas", { class: "routing-canvas", attrs: { tabindex: "0", "aria-label": words.title } });
  const note = uiEl("p", { text: words.draft });
  const hint=uiEl("details",{class:"routing-plan-note"},[uiEl("summary",{text:words.planHelp}),note]);
  const legendRows=uiEl("dl"),legend=uiEl("details",{class:"routing-plan-legend"},[uiEl("summary",{text:strings.routingOutput.routeLegend}),legendRows]);
  let legendStamp="";
  const compactMedia=window.matchMedia("(max-width: 860px)");
  const compact=()=>getState().layout!=="desktop"||compactMedia.matches;
  const dock = uiEl("div", { class: "routing-dock" });
  // Одна краткая подсказка при наведении; на сенсоре её нет — там выбор.
  const hoverTip = uiEl("div", { class: "routing-hover", attrs: { "aria-hidden": "true", hidden: "" } });
  const zoneHint = uiEl("div", {class:"routing-zone-hint",attrs:{role:"status",hidden:""}});
  middle.append(canvas, hint, legend, dock, hoverTip, zoneHint);
  host.append(root);
  let view = { zoom: .1, offsetX: 40, offsetY: 40 };
  let viewKey = "";
  let form = null;
  let propertyFormKey=null;
  let pickEndpoint = null;
  let data = null;
  let image = null;
  let imageKey = null;
  let query = "";
  let system = "";
  let status = "";
  let group = "";
  let checkStatus = "";
  let floorFilter = "";
  let roomFilter = "";
  let rowsEl = null;
  let roomIndexCache = { project: null, index: null };
  let display="plan";
  const measuring = () => getState().measuring === true;
  let volumeRenderer=null;
  let volumeAsked=false;
  let volumeSceneData=null;
  let volumeOverlayKey="";
  let volumeOverlayData=null;
  let volumeProject=null;
  let volumeScheme=null;
  let volumeDrag=null;
  let volumeClick=null;
  let freeCamera={eye:{x:3000,y:2500,z:7000},yaw:-2.2,pitch:VOLUME_AROUND_PITCH_DEG*Math.PI/180};
  let volumeWheelStreak=null;
  let volumeStick=null;
  let volumePad=null;
  let volumeFrame=0;
  let volumeTime=0;
  const volumeKeys = new Set();
  const volumeTouches = volumeNavigationTouches(VOLUME_TAP_SLOP_PX);
  root.dataset.display=display; root.dataset.pane="";
  let editSelection = null;
  let routeEditCableId = null;
  let routingLayoutShown = false;
  let placementMode = "preview";
  let corridorPreview = null;
  let activeReview = null;
  let profileIssue = null;
  let highlightedCircuit = null;
  const highlightIds = state => state.routingSelection?.kind === "cable" && state.routingSelection.id !== highlightedCircuit
    ? [state.routingSelection.id] : routingSelectionCableIds(state.project, state.routingSelection);
  const placementFor = state => routingLayoutShown ? routingPlacementView(state.project, data.geometry, placementMode) : null;
  let previewBendIssues = [];
  let gesture = null;
  let planItems = null;
  let labelItems = [], markIcons = [], issueIcons = [];
  let issuePlanMarkers = [];
  let issueMarkersShown = true;
  const labelCache = routingLabelCache();
  let panHeld = false;
  let pointPicker = null;
  let orthogonalDrag = false;
  let zoneDraft = null;
  let notice = "";
  let issueSeverity = "";
  let issueRoom = "";
  let issueKind = "";
  let issuePoint = null;
  let issueScheme = null;
  let planJob = null;
  let plannerResume = null;
  let proposed = null;
  let automaticProject = null;
  const fingers = new Map();
  const views = new Map();
  const nav = createPlanNav({ getView: () => view, setView: next => { view = next; views.set(viewKey, view); paint(); }, clampZoom: zoom => Math.max(.002, Math.min(5, zoom)), box: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }) });
  const pointOf = event => { const box = canvas.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  function hideHoverTip() { if (!hoverTip.hidden) { hoverTip.hidden = true; hoverTip.textContent = ""; } }
  function showHoverTip(point) {
    if (!planItems || !data) { hideHoverTip(); return; }
    const marker = routingNearestIcon(issueIcons, point);
    if (marker?.sample) {
      const pair = routingIssuePairLabel(marker.sample, data.cables);
      const gap = marker.sample.evidence?.clearanceMm;
      return placeTip(point, [words.issueSeverities[marker.severity], text(marker.sample.messageKey, marker.sample.args), pair,
        Number.isFinite(gap) && text("routing.hoverGap", { value: Number(gap.toFixed(1)).toLocaleString("ru-RU") }),
        marker.records > 1 && text("routing.hoverCluster", { places: marker.places, count: marker.records })].filter(Boolean).join("\n"));
    }
    const hit = hitRoutingPlan(planItems, point, view, { handles: false });
    if (hit?.obstacleKind === "passage") {
      const passage = planItems.obstacles.find(row => row.id === hit.id);
      return placeTip(point, [words.hoverPassage, passage.label, passage.passageConfirmed ? words.hoverConfirmed : words.hoverProjected].filter(Boolean).join("\n"));
    }
    const icon = routingNearestIcon(markIcons, point);
    if (icon) {
      const project = getState().project, mark = project.marks.find(row => row.id === icon.markIds[0]);
      if (mark) return placeTip(point, [labelOf(project, mark.id), findType(project, mark.typeId)?.name].filter(Boolean).join(" · "));
    }
    if (!hit || hit.kind !== "segment" || !hit.cableIds?.length) { hideHoverTip(); return; }
    const cables = hit.cableIds.map(id => data.cables.find(cable => cable.id === id)).filter(Boolean);
    if (!cables.length) { hideHoverTip(); return; }
    const labels = cables.length === 1 ? cables[0].label : text("routing.hoverMany", { label: cables[0].label, count: cables.length - 1 });
    const systems = routingSystemText([...new Set(cables.flatMap(cable => cable.systems || (cable.system ? [cable.system] : [])))], words.systems);
    const lengths = cables.map(cable => cable.laidLengthMm ?? cable.path?.lengthMm).filter(value => Number.isFinite(value));
    const length = lengths.length ? text("routing.hoverLength", { value: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(lengths.reduce((sum, value) => sum + value, 0) / 1000) }) : null;
    const summary = [labels, systems, length, [...new Set(cables.map(cable => words[cable.status]))].join(" / ")].filter(Boolean).join(" · ");
    const cable = cables.length === 1 ? cables[0] : null;
    const ends = cable?.fromLabel && cable.toLabel ? cable.fromLabel + " → " + cable.toLabel : null;
    placeTip(point, [summary, ends, hit.guide && words.legendGuide].filter(Boolean).join("\n"));
  }
  function placeTip(point, message) {
    hoverTip.textContent = message;
    hoverTip.hidden = false;
    const box = middle.getBoundingClientRect();
    const x = Math.max(8, Math.min(point.x + 16, box.width - hoverTip.offsetWidth - 8));
    const y = Math.max(8, Math.min(point.y + 16, box.height - hoverTip.offsetHeight - 8));
    hoverTip.style.left = x + "px"; hoverTip.style.top = y + "px";
  }
  // Комнаты кабеля — по меткам его концов и узлов участков (тот же индекс,
  // что у замечаний): фильтр не пересчитывает геометрию на каждую строку.
  const roomIndexFor = project => {
    if (roomIndexCache.project !== project) {
      roomIndexCache = { project, index: routingRoomIndex(project) };
      // Помещение исчезло из объекта — фильтр снимается сам, иначе список
      // молча пустел бы навсегда.
      if (roomFilter && !(project.rooms || []).some(room => room.id === roomFilter)) roomFilter = "";
    }
    return roomIndexCache.index;
  };
  const filtered = (source = data) => (source?.cables || []).filter(c => (!system || c.systems.includes(system)) && (!status || c.status === status) && (!group || c.groups.includes(group)) && (!checkStatus || c.checkStatus === checkStatus) && (!floorFilter || c.schemeIds.includes(floorFilter))
    && routingCableInRoom(roomIndexFor(getState().project), c.id, roomFilter)
    && [c.label,c.fromLabel,c.toLabel,...c.groups].join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));

  const allRoutingIssues = () => [...(data?.problems || []), ...previewBendIssues];
  const visibleRoutingIssues = project => routingFilterIssues(project, allRoutingIssues(), {
    severity: issueSeverity, kind: issueKind, cableIds: new Set(filtered().map(cable => cable.id)),
    roomId: issueRoom, roomIndex: roomIndexFor(project),
  });

  function stopPlanning() {
    if (planJob) planJob.controller.abort();
    planJob = null;
    proposed = null;
    paint();
  }

  function showPlanner(ids = null, automatic = false) {
    const initial = getState();
    if (!appAllows("editRouting", initial) || display!=="plan") return;
    if (!data.cables.length) { cancelForm(false); showForm({ planAfterCreate: true }); return; }
    stopPlanning(); cancelForm(false); revealProperties();
    form = uiEl("form", { class: "routing-form", attrs: { "data-routing-planner": "" } });
    const editor = form;
    if (plannerResume && (typeof initial.project.id !== "string" || !initial.project.id || plannerResume.projectId !== initial.project.id || ids && !automatic)) plannerResume = null;
    const resume = !ids && !automatic && plannerResume?.projectId === initial.project.id ? plannerResume : null;
    if (resume) plannerResume = null;
    const chosen = new Set(ids || resume?.cableIds || (initial.routingSelection?.id ? [initial.routingSelection.id] : filtered().map(c => c.id)));
    const choices = new Map();
    const visible = data.cables.filter(c => chosen.has(c.id) || filtered().some(item => item.id === c.id));
    const source = visible.length ? visible : data.cables;
    const controls = uiEl("div");
    const selectedLines = data.lines.filter(l => data.cables.some(c => chosen.has(c.id) && c.roles.some(r => r.lineId === l.id)));
    const profile = routingSelectControl(Object.entries(words.plannerProfiles), selectedLines.length && selectedLines.every(l => l.settings.mount) ? "existing" : "floor");
    profile.name = "plannerProfile";
    const connections = routingSelectControl(Object.entries(words.plannerConnectionModes), selectedLines.some(l => l.system === "modbusRtu" && !l.settings.modbus?.segments?.length || l.topology === "chain") ? "auto" : "keep");
    connections.name = "plannerConnections";
    const offset = numberInput(0, "plannerOffset"); offset.min = "0";
    if (resume) { profile.value = resume.profile; offset.value = resume.offset; connections.value = resume.connections; }
    const resultBox = uiEl("div", { attrs: { "data-routing-proposal": "" } });
    const progress = uiEl("p", { attrs: { role: "status", "aria-live": "polite", tabindex: "-1", "data-routing-progress": "" } });
    const selectedCount = uiEl("p", { class: "routing-note", attrs: { "data-routing-plan-count": "", "aria-live": "polite", "aria-atomic": "true" } });
    const error = errorNode();
    const build = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.plannerBuild });
    const bottomBuild = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.plannerBuild, attrs: { "data-routing-plan-bottom": "" } });
    const setBuildDisabled = disabled => { build.disabled = disabled; bottomBuild.disabled = disabled; };
    const stopSearch = () => { stopPlanning(); setBuildDisabled(false); progress.textContent = words.plannerCancelled; resultBox.replaceChildren(); };
    const cancelPlanner = () => { stopPlanning(); cancelForm(); };
    const stop = uiButton(words.plannerStop, { attrs: { "data-routing-stop": "" }, on: { click: stopSearch } });
    const invalidate = () => { stopPlanning(); resultBox.replaceChildren(); progress.textContent = ""; setBuildDisabled(false);
      selectedCount.textContent = text("routing.plannerSelectedCount", { count: [...choices.values()].filter(input => input.checked).length }); };
    for (const cable of source) {
      const check = uiEl("input", { type: "checkbox", attrs: { "data-routing-plan-cable": cable.id } }); check.checked = chosen.has(cable.id);
      check.addEventListener("change", invalidate); choices.set(cable.id, check);
      controls.append(uiField(cable.label, check));
    }
    const offsetField = uiField(words.offset, offset);
    const updateProfile = () => { offsetField.hidden = profile.value === "existing"; offset.required = profile.value !== "existing"; invalidate(); };
    connections.addEventListener("change", invalidate); profile.addEventListener("change", updateProfile); offset.addEventListener("input", invalidate); updateProfile();
    editor.append(uiEl("h3", { text: words.plannerTitle }), uiEl("p", { text: words.plannerHint }), uiEl("h4", { text: words.plannerChoose }),
      uiButton(words.plannerAll, { on: { click: () => { choices.forEach(c => { c.checked = true; }); invalidate(); } } }),
      uiButton(words.plannerNone, { on: { click: () => { choices.forEach(c => { c.checked = false; }); invalidate(); } } }), selectedCount,
      uiField(words.plannerProfile, profile), offsetField, uiField(words.plannerConnections, connections), uiEl("p", { text: words.plannerConnectionsFixed }), build, stop, progress, error, resultBox,
      uiButton(words.cancel, { on: { click: cancelPlanner } }), uiEl("h4", { text: words.plannerList }), controls,
      bottomBuild, uiButton(words.plannerStop, { on: { click: () => { stopSearch(); progress.scrollIntoView({ block: "start" }); progress.focus({ preventScroll: true }); } } }),
      uiButton(words.cancel, { on: { click: cancelPlanner } }));
    editor.addEventListener("submit", async event => {
      event.preventDefault();
      if (!appAllows("editRouting", getState()) || !offset.reportValidity()) return;
      if (event.submitter === bottomBuild) { build.scrollIntoView({ block: "start" }); progress.focus({ preventScroll: true }); }
      stopPlanning(); error.textContent = ""; resultBox.replaceChildren();
      const before = getState().project;
      const cableIds = [...choices].filter(([, c]) => c.checked).map(([id]) => id);
      const mount = profile.value === "existing" ? null : { zRef: profile.value === "ceiling" ? "ceiling" : "floor", offsetMm: numberValue(offset), ...(profile.value === "wall" ? { surface: "wall" } : {}) };
      const { input } = buildRoutingInput(before, { cableIds, connections: connections.value, ...(mount ? { mount } : {}) });
      const job = { controller: new AbortController(), project: before }; planJob = job; setBuildDisabled(true);
      progress.textContent = text("routing.plannerProgress", { done: 0, total: cableIds.length });
      try {
        const proposal = await planRouting(input, { signal: job.controller.signal, onProgress: value => {
          if (planJob !== job) return;
          if (getState().project !== before || !appAllows("editRouting", getState())) { job.controller.abort(); return; }
          progress.textContent = text("routing.plannerProgress", { done: value.completed, total: value.total });
        } });
        if (planJob !== job || form !== editor) return;
        setBuildDisabled(false);
        if (getState().project !== before) { error.textContent = words.problems.stale; return; }
        if (proposal.status === "cancelled") { progress.textContent = words.plannerCancelled; return; }
        const showPlannerIssue = (issue, cableId = null) => {
          const current = getState().project;
          if (current !== before) { error.textContent = words.problems.stale; return; }
          const segmentRef = issue.refs?.find(ref => ref.collection === "routingSegments");
          const cable = cableId && current.routingCables?.find(row => row.id === cableId);
          if (segmentRef && !current.routingSegments?.some(row => row.id === segmentRef.id) || cableId && (!cable || segmentRef && !cable.walk.some(step => step.segmentId === segmentRef.id))) {
            error.textContent = words.problems.reference; return;
          }
          const target = cableId ? { ...issue, refs: [...issue.refs.filter(ref => ref.collection !== "routingCables"), { collection: "routingCables", id: cableId }] } : issue;
          plannerResume = { projectId: before.id, cableIds, profile: profile.value, offset: offset.value, connections: connections.value };
          cancelPlanner(); focusIssue(target);
        };
        for (const group of routingPlannerIssueGroups(before, proposal.diagnostics, cableIds)) {
          const issue = group.issues[0];
          const message = group.segmentId ? text("routing.plannerSegmentIssue", { id: group.segmentId, message: issueText(issue) }) : issueText(issue);
          if (group.segmentId && group.cableIds.length > 1) resultBox.append(uiEl("details", { class: "routing-error", attrs: { "data-routing-planner-issue": group.segmentId } }, [
            uiEl("summary", { text: text(issue.code === "plannerObstacleUnknown" ? "routing.plannerUnknownGroup" : "routing.plannerLockedGroup", { id: group.segmentId, count: group.cableIds.length }) }),
            uiEl("p", { text: issueText(issue) }),
            uiButton(words.plannerShowSegment, { on: { click: () => showPlannerIssue(issue) } }),
            ...group.cableIds.map(id => uiButton((before.routingCables.find(cable => cable.id === id)?.label || id) + (group.selectedCableIds.includes(id) ? "" : " · " + words.plannerOutsideSelection), { on: { click: () => showPlannerIssue(issue, id) } })),
          ]));
          else resultBox.append(uiButton(message, { class: "ui-btn routing-error", on: { click: () => showPlannerIssue(issue, group.cableIds[0] || null) } }));
        }
        const unroutedLabel = pair => before.routingCables.find(cable => cable.id === pair.cableId)?.label || pair.cableId;
        if (proposal.unrouted.length === 1) resultBox.append(uiEl("p", { class: "routing-error", text: text("routing.plannerUnrouted", { label: unroutedLabel(proposal.unrouted[0]) }) }));
        else if (proposal.unrouted.length > 1) resultBox.append(uiEl("details", { class: "routing-error", attrs: { "data-routing-unrouted": "" } }, [
          uiEl("summary", { text: text("routing.plannerUnroutedCount", { count: proposal.unrouted.length }) }),
          uiEl("p", { text: words.plannerUnroutedHint }), ...proposal.unrouted.map(pair => uiEl("p", { text: unroutedLabel(pair) })),
        ]));
        if (proposal.status !== "ready") { progress.textContent = words.problems.plannerBlocked; return; }
        proposed = proposal; paint(); progress.textContent = words.plannerPreview;
        const millimetres = value => Number.isFinite(value) ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(value / 1000) : words.unknown;
        for (const route of proposal.preview.routes) {
          const cable = data.cables.find(c => c.id === route.cableId);
          resultBox.append(uiEl("p", { text: text("routing.plannerRoute", { label: cable?.label || route.cableId, before: millimetres(cable?.path.lengthMm), after: millimetres(route.lengthMm) }) }),
            uiEl("p", { text: text("routing.plannerCost", { length: millimetres(route.cost[0]), passages: route.cost[1], bends: route.cost[2] }) }));
        }
        if (proposal.preview.connections.length) resultBox.append(uiEl("h4", { text: words.plannerConnectionChanges }));
        const endLabel = end => { const node = before.routingNodes.find(n => n.id === end.nodeId); return (node?.label || words.node) + " / " + (node?.ports?.find(p => p.id === end.portId)?.label || words.unknown); };
        for (const change of proposal.preview.connections) resultBox.append(uiEl("p", { attrs: { "data-routing-connection-change": change.cableId }, text: text("routing.plannerConnectionChange", { label: before.routingCables.find(c => c.id === change.cableId)?.label || change.cableId, before: endLabel(change.before.from) + " / " + endLabel(change.before.to), after: endLabel(change.after.from) + " / " + endLabel(change.after.to) }) }));
        const confirmations = [];
        if (proposal.requiredConfirmations.length) resultBox.append(uiEl("h4", { text: words.plannerConfirmations }), uiEl("p", { text: words.passageNote }));
        for (const [index, required] of proposal.requiredConfirmations.entries()) {
          const box = uiEl("fieldset");
          const width = numberInput(required.geometry.widthMm, "passageWidth" + index), height = numberInput(required.geometry.heightMm, "passageHeight" + index);
          width.min = ".001"; height.min = ".001";
          if (required.existing) { width.readOnly = true; height.readOnly = true; box.dataset.routingExistingPassage = required.constraintId; }
          const check = uiEl("input", { type: "checkbox", attrs: { required: "", "data-routing-confirm-passage": required.constraintId } });
          const g = required.geometry;
          box.append(uiEl("legend", { text: text("routing.plannerHole", { number: index + 1 }) }), uiEl("p", { text: text("routing.plannerPassageAt", { x1: Math.round(g.entry.xMm), y1: Math.round(g.entry.yMm), x2: Math.round(g.exit.xMm), y2: Math.round(g.exit.yMm) }) }));
          if (required.existing) box.append(uiEl("p", { text: words.plannerExistingPassage }));
          box.append(uiField(words.passageWidth, width), uiField(words.passageHeight, height), uiField(words.plannerConfirmPassage, check, { class: "routing-confirm-check" }));
          resultBox.append(box); confirmations.push({ required, width, height, check });
        }
        const accept = uiButton(words.plannerApply, { class: "ui-btn ui-btn--primary", attrs: { "data-routing-accept": "" }, on: { click: () => {
          const state = getState();
          if (!appAllows("editRouting", state)) { error.textContent = words.readonly; return; }
          if (!editor.reportValidity()) return;
          accept.disabled = true;
          const result = applyRoutingProposal(state.project, { ...proposal, confirmations: confirmations.map(c => ({ constraintId: c.required.constraintId, confirmed: c.check.checked, widthMm: numberValue(c.width), heightMm: numberValue(c.height) })) });
          if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); accept.disabled = false; return; }
          stopPlanning(); form = null; editSelection = null;
          if (result.changed) canvasCommit(state.project, result.project, words.plannerApplied); else showProperties();
        } } });
        resultBox.append(uiEl("p", { text: words.plannerGeometryOnly }), accept);
      } catch (failure) { if (planJob === job) { error.textContent = failure.message; setBuildDisabled(false); } }
    });
    right.replaceChildren(editor); syncPaneClose();
    if (automatic) editor.requestSubmit();
  }

  function planArea() {
    return routingPlanArea(canvas.getBoundingClientRect(), [hint, legend].map(el => el.getBoundingClientRect()),
      [dock, left, right].map(el => el.getBoundingClientRect()));
  }

  function fit() {
    if (display === "volume") { fitVolume(); return; }
    const state = getState();
    if (!state.project || !state.schemeId || state.screen !== "routing") return;
    const area = planArea();
    if (!area.width || !area.height) return;
    const points = (data?.nodes || []).filter(node => node.schemeId === state.schemeId && node.position)
      .map(node => ({ x: node.position.xMm, y: node.position.yMm }));
    for (const entry of labelCache.world(state.project, state.schemeId, data.nodes)) points.push(...(entry.points || [entry.point]));
    view = routingFitView(drawingBoundsMm(state.project, state.schemeId), points, area);
    views.set(viewKey, view);
    paint();
  }

  function paint() {
    const state = getState();
    if (state.screen !== "routing" || !state.project || !state.schemeId || !data?.geometry) return;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    routingCanvasSize(canvas, width, height, dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, width, height);
    zoneHint.hidden = !pointPicker?.rectangle || display!=="plan";
    if (!zoneHint.hidden) zoneHint.textContent=pointPicker.message;
    if(display==="volume"){paintVolume(ctx,width,height,dpr);return;}
    const bridge = drawingUnitBridge(view);
    const scheme = findScheme(state.project, state.schemeId);
    if (image && scheme && state.routingPlanShown === true) {
      const corners = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }].map(point => planFractionToMm(state.project, state.schemeId, point));
      if (corners.every(Boolean)) {
        const [a, b, c] = corners.map(point => bridge.toScreen(point));
        ctx.save();
        ctx.transform((b.x - a.x) / image.width, (b.y - a.y) / image.width, (c.x - a.x) / image.height, (c.y - a.y) / image.height, a.x, a.y);
        ctx.globalAlpha = .6;
        ctx.drawImage(image, 0, 0);
        ctx.restore();
      }
    }
    drawDrawing(ctx, { project: state.project, schemeId: state.schemeId, bridge, letters: false });
    ctx.font = drawFont(12);
    // Осмысленные обозначения плана: электроточки (блок — одной подписью) и
    // узлы трасс. Подписи раскладываются общим алгоритмом — тем же, что на
    // PNG и PDF; не влезла рядом — строка остаётся в перечне, без паутины.
    const markerBoxes = [];
    const frame = gesture?.frame;
    const planNodes = frame?.project.routingNodes || data.nodes;
    const labelEntries = labelCache.world(frame?.project || state.project, state.schemeId, planNodes);
    const showMarkLabels = state.markLabelsShown !== false;
    for (const entry of labelEntries) {
      if (entry.kind !== "node") continue;
      const point = bridge.toScreen(entry.point);
      const selected = state.routingSelection?.kind === "node" && state.routingSelection.id === entry.key.slice(5);
      ctx.fillStyle = selected ? "#ea580c" : "#9d247a";
      ctx.fillRect(point.x - 7, point.y - 7, 14, 14);
      markerBoxes.push({ x: point.x - 8, y: point.y - 8, width: 16, height: 16 });
    }
    for(const section of data.ledSections) if(state.project.marks.find(m=>m.id===section.markId)?.schemeId===state.schemeId && section.geometry.points.length){
      const origin=schemeAnchorOriginMm(state.project,state.schemeId);ctx.strokeStyle="#9333ea";ctx.lineWidth=4;ctx.beginPath();
      section.geometry.points.forEach((p,i)=>{const at=bridge.toScreen({x:p.x-origin.x,y:p.y-origin.y});if(i)ctx.lineTo(at.x,at.y);else ctx.moveTo(at.x,at.y);});ctx.stroke();
    }
    const measured=measuring() && measureEnds("drawing",measureKeyOf(state));
    if(measured?.from && measured.to)drawMeasure(ctx,bridge.toScreen(measured.from),bridge.toScreen(measured.to),measureDrawingLines(measured.from,measured.to));
    const shown = frame ? { ...data, geometry: frame.geometry, problems: [] } : data;
    if (frame && gesture.hit.kind === "insert") {
      const byId = new Map(frame.project.routingCables.map(c => [c.id, c.walk]));
      shown.cables = data.cables.map(c => ({ ...c, walk: byId.get(c.id) || c.walk }));
    }
    // Режим «Раскладка» показывает каждый кабель отдельно: сохранённая
    // раскладка главнее, остальные участки раскладываются автоматически.
    // Карта берётся готовой редакции и не пересчитывается на каждый кадр жеста.
    const placement = placementFor(state);
    planItems = routingPlanItems(shown.geometry, filtered(shown), state.schemeId, highlightIds(state),
      shown.problems, placement?.layouts, frame?.paths || placement?.paths, { nodes: planNodes });
    const passageById = new Map((data.passages || []).map(passage => [passage.id, passage]));
    for (const obstacle of planItems.obstacles) if (obstacle.kind === "passage") obstacle.passageConfirmed = passageById.get(obstacle.id)?.confirmed === true;
    const legendItems=routingPlanLegend(planItems);
    if (issuePlanMarkers.length && issueMarkersShown) legendItems.push({key:"issues",kind:"issue",mark:words.issuePlanMark,description:words.issuePlanMarkHint});
    const nextLegend=JSON.stringify(legendItems.map(row=>[row.key,row.mark]));
    if(nextLegend!==legendStamp){legendStamp=nextLegend;legendRows.replaceChildren(...legendItems.flatMap(row=>{
      const term=uiEl("dt",{text:row.mark});
      if(row.kind==="system")term.style.color=routingSystemPaint(row.system).ink;
      return [term,uiEl("dd",{text:row.description})];
    }));}
    legend.hidden=!legendItems.length;
    const area = planArea();
    drawRoutingPlan(ctx, planItems, view, { editSelection, editing: appAllows("editRouting", state) && !proposed, bounds:area, occupied:markerBoxes });
    const radius = Math.max(3, Math.min(7, 26 * view.zoom));
    const marks = new Map(state.project.marks.map(mark => [mark.id, mark]));
    markIcons = routingMarkIcons(labelEntries, view).filter(({ point }) =>
      point.x >= -radius && point.x <= width + radius && point.y >= -radius && point.y <= height + radius);
    for (const { point, markIds: [id] } of markIcons) {
      const style = styleOf(state.project, marks.get(id).typeId);
      drawShape(ctx, style.shape, point.x, point.y, radius, style.color);
      markerBoxes.push({ x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2 });
    }
    if (corridorPreview?.panel.isConnected && corridorPreview.project === state.project && !gesture) {
      ctx.save();
      ctx.strokeStyle = "#006b59";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 5]);
      for (const piece of corridorPreview.pieces) {
        ctx.beginPath();
        for (const [i, point] of piece.entries()) {
          const screen = bridge.toScreen(point);
          if (!i) ctx.moveTo(screen.x, screen.y);
          else ctx.lineTo(screen.x, screen.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // На общем плане оставляем подписи выходов выбранного пути. Точки
    // остальных устройств и попадания по ним остаются на месте.
    const selected = data.selection?.kind === "cable" && data.selected;
    const compactLabels = selected && routingLayoutShown && view.zoom < .12 && labelEntries.length > 50;
    labelItems = showMarkLabels ? labelCache.place(labelEntries, view, {
      showText: entry => !compactLabels || entry.kind === "node" ||
        entry.markIds?.some(id => id === selected.fromMarkId || id === selected.toMarkId),
      bounds: area, occupied: markerBoxes, measure: value => ctx.measureText(value).width,
    }) : [];
    drawRoutingLabels(ctx, labelItems);
    // Маркеры не перехватывают мышь: выбор и перенос кабелей остаются на месте.
    issueIcons = issueMarkersShown ? routingClusterIssueMarkers(issuePlanMarkers, bridge.toScreen) : [];
    for (const marker of issueIcons) {
      const at = marker.point;
      if (at.x < -10 || at.y < -10 || at.x > width + 10 || at.y > height + 10) continue;
      ctx.save(); ctx.fillStyle = marker.severity === "error" ? "#b42330" : "#b45309"; ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(at.x, at.y - 6); ctx.lineTo(at.x + 6, at.y); ctx.lineTo(at.x, at.y + 6); ctx.lineTo(at.x - 6, at.y); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    if (issuePoint && issueScheme === state.schemeId) {
      const at = bridge.toScreen(issuePoint);
      ctx.save(); ctx.strokeStyle = "#b42330"; ctx.lineWidth = 2; ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(at.x, at.y, 14, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(at.x - 19, at.y); ctx.lineTo(at.x + 19, at.y); ctx.moveTo(at.x, at.y - 19); ctx.lineTo(at.x, at.y + 19); ctx.stroke();
      ctx.restore();
    }
    if (proposed) {
      const origin = schemeAnchorOriginMm(state.project, state.schemeId);
      ctx.save(); ctx.strokeStyle = "#0e7490"; ctx.lineWidth = 3; ctx.setLineDash([6, 5]);
      for (const route of proposed.preview.routes) for (const span of route.spans || []) {
        if (![span.schemeId, span.toSchemeId].includes(state.schemeId)) continue;
        ctx.beginPath(); span.points.forEach((p, i) => { const x = view.offsetX + (p.x - origin.x) * view.zoom, y = view.offsetY + (p.y - origin.y) * view.zoom; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
      }
      ctx.setLineDash([]);
      for (const passage of proposed.requiredConfirmations) if (passage.schemeId === state.schemeId) {
        const at = passage.geometry.entry; ctx.beginPath(); ctx.arc(view.offsetX + at.xMm * view.zoom, view.offsetY + at.yMm * view.zoom, 10, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
    if (zoneDraft && zoneDraft.editor!==form) zoneDraft=null;
    if (zoneDraft && !pointPicker?.first) {
      const corners=zoneDraft.points();
      if (corners.length>=3 && corners.every(p=>Number.isFinite(p.x) && Number.isFinite(p.y))) {
        ctx.save();
        ctx.fillStyle="#dc262620"; ctx.strokeStyle="#b42330"; ctx.lineWidth=2;
        ctx.setLineDash([6,4]); ctx.beginPath();
        for (const p of corners) { const at=bridge.toScreen(p); ctx.lineTo(at.x,at.y); }
        ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
      }
    }
    if (pointPicker?.first) {
      const first=bridge.toScreen(pointPicker.first);
      const last=bridge.toScreen(pointPicker.cursor || pointPicker.first);
      ctx.save();
      ctx.fillStyle="#dc262620"; ctx.strokeStyle="#b42330"; ctx.lineWidth=2;
      ctx.fillRect(first.x,first.y,last.x-first.x,last.y-first.y);
      ctx.setLineDash([6,4]);
      ctx.strokeRect(first.x,first.y,last.x-first.x,last.y-first.y);
      ctx.restore();
      drawSnapCorner(ctx,first,"#b42330");
    }
    if (frame && gesture?.snap) {
      const snap = gesture.snap;
      const source = new Map(gesture.project.routingNodes.map(n=>[n.id,n]));
      const moved = new Map(frame.project.routingNodes.map(n=>[n.id,n]));
      const onPlan = n => n?.schemeId===state.schemeId && n.position;
      const point = n => ({x:n.position.xMm,y:n.position.yMm});
      const changed = n => {
        const old = source.get(n.id)?.position;
        return !old || n.position.xMm!==old.xMm || n.position.yMm!==old.yMm;
      };
      const drawn = new Set();
      drawDraftGuides(ctx, WORKSHOP_UNIT, snap.guides, view, DRAWING_ACTIVE);
      for (const s of frame.project.routingSegments) {
        const a=moved.get(s.fromNodeId), b=moved.get(s.toNodeId);
        if (!onPlan(a) || !onPlan(b) || !changed(a) && !changed(b)) continue;
        const [from,to] = changed(a) && !changed(b) ? [point(b),point(a)] : [point(a),point(b)];
        const key = [from.x,from.y,to.x,to.y].join(",");
        if (drawn.has(key)) continue;
        drawn.add(key);
        drawWorkshopDimension(ctx,bridge.toScreen,from,to,snap.snapped && to.x===snap.point.x && to.y===snap.point.y);
      }
      if (snap.corner) drawSnapCorner(ctx,bridge.toScreen(snap.corner),DRAWING_ACTIVE);
    }

  }

  function showSelection(selection, schemeId, event) {
    cancelForm(false);
    editSelection = null;
    revealProperties();
    setState({routingSelection:selection, ...(schemeId && schemeId !== "0" ? {schemeId} : {})});
    if (event?.detail === 0) {
      // После Enter список может скрыться на узком экране. Следующий Tab
      // должен вести к связанной линии или кабелю, а не в начало страницы.
      const heading = right.querySelector("h3");
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }
  }

  function planButton(label, options) {
    const button = uiButton(label, options);
    if (display !== "plan") {
      button.disabled = true;
      button.title = words.needsPlan;
      button.setAttribute("aria-description", words.needsPlan);
    }
    return button;
  }

  function showLineCard(selection) {
    const state = getState(), project = state.project;
    const node = selection.kind === "node" ? project.routingNodes?.find(row => row.id === selection.id) : null;
    const markId = selection.kind === "mark" ? selection.id : node?.host?.markId || null;
    const line = selection.kind === "line" ? project.routingLines?.find(row => row.id === selection.id) : null;
    const title = markId ? labelOf(project, markId) : line ? line.label : node ? routingNodeLabel(project, node) : words.lineCard;
    right.append(uiEl("h3", { text: title }));
    if (selection.kind === "mark") {
      const mark = project.marks.find(row => row.id === markId);
      const height = markSizes(project, mark).heightAboveFloor;
      const room = project.rooms?.find(row => row.id === mark.roomId);
      right.append(uiEl("p", { attrs: { "data-routing-mark-info": markId }, text: [
        findType(project, mark.typeId)?.name, room?.name, Number.isFinite(height) && text("routing.markElevation", {value:height}),
      ].filter(Boolean).join(" · ") }));
    } else right.append(uiEl("p", { text: words.lineCard }));
    const lines = line ? [line] : (project.routingLines || []).filter(row => markId ? routingLineMarks(project, row).includes(markId) : false);
    if (lines.length) {
      const box = uiEl("div", { class: "routing-line-card", attrs: { "data-routing-line-card": markId || line?.id || node?.id || "" } });
      for (const row of lines) {
        const systems = routingSystemText([row.system], words.systems);
        box.append(uiEl("p", { text: row.label + (systems ? " · " + systems : "") }));
        const marks = routingLineMarks(project, row);
        if (marks.length) box.append(uiEl("p", { text: words.lineCardConsumers + ": " + marks.map(id => labelOf(project, id)).filter(Boolean).join(", ") }));
      }
      const groups = electricalGroupRows(project).filter(group => lines.some(row => row.id === group.lineId));
      for (const group of groups) box.append(uiEl("p", { text: words.lineCardQf + ": " + group.designation + " · " + words.lineCardSource + " " + labelOf(project, group.sourceMarkId) }));
      const switches = markId ? (project.marks || []).filter(mark => (mark.electrical?.controlledMarkIds || []).includes(markId)) : [];
      if (switches.length) box.append(uiEl("p", { text: words.lineCardSwitches + ": " + switches.map(mark => labelOf(project, mark.id)).join(", ") }));
      const cableIds = routingSelectionCableIds(project, selection);
      const cables = data?.cables.filter(cable => cableIds.includes(cable.id)) || [];
      box.append(uiEl("p", { text: text("routing.lineCardCableCount", { count: cables.length }) }));
      box.append(uiEl("p", { text: words.lineCardCables }));
      const list = uiEl("div", { class: "routing-line-card__cables" });
      for (const cable of cables.slice(0, 60)) list.append(uiButton(cable.label + " · " + words[cable.status], { class: "ui-btn routing-cable", attrs: { "data-routing-line-cable": cable.id }, on: { click: event => showSelection({kind:"cable", id:cable.id}, cable.schemeId, event) } }));
      if (cables.length > 60) list.append(uiEl("p", { class: "routing-note", text: text("routing.issuePairsHidden", { count: cables.length - 60 }) }));
      box.append(list);
      right.append(box);
    } else {
      right.append(uiEl("p", { text: words.lineCardNone }));
    }
    const actions = uiEl("div", { class: "routing-panel-actions" });
    if (node && appAllows("editRouting", state)) actions.append(uiButton(display === "plan" ? words.lineCardEdit : words.properties, { attrs: { "data-routing-node-edit": node.id }, on: { click: () => showNodeForm(node.kind, node) } }));
    if (markId && routingTraceLinesForMark(project, markId).length) actions.append(uiButton(strings.routingTerminals.traceTitle, { attrs: { "data-routing-trace-mark": markId }, on: { click: () => routingTraceDialog(api, { markId }) } }));
    if (line) actions.append(uiButton(words.lineCardEdit, { on: { click: () => routingTraceDialog(api, { lineId: line.id }) } }));
    if (actions.children.length) right.append(actions);
  }

  function showCablePlacement(cable) {
    const state = getState(), project = state.project;
    const circuit = routingSelectionCableIds(project, state.routingSelection);
    const tools = uiEl("div", { class: "routing-quick" });
    if (appAllows("editRouting", state)) tools.append(planButton(routeEditCableId === cable.id ? words.routeEditClose : words.routeEdit, {
      attrs: { "data-routing-route-edit": cable.id }, on: { click: () => {
        routeEditCableId = routeEditCableId === cable.id ? null : cable.id;
        showProperties(); paint();
      } },
    }));
    if (circuit.length > 1) tools.append(uiButton(highlightedCircuit === cable.id ? words.highlightCable :
      text("routing.highlightCircuit", { count: circuit.length }), {attrs:{"data-routing-circuit":"", "aria-pressed":String(highlightedCircuit === cable.id)},
      on:{click: () => {
        highlightedCircuit = highlightedCircuit === cable.id ? null : cable.id;
        showProperties(); paint();
      }} }));
    for(const board of project.equipmentBoards||[]){
      if(!board.design?.wires?.some(w=>w.cableId===cable.id))continue;
      tools.append(uiButton(strings.cabinet.findBoard+" · "+board.label,{attrs:{"data-show-board":board.id},on:{click:()=>{
        setScreen("boards");
        if(getState().screen==="boards")document.dispatchEvent(new window.CustomEvent("cabinet-cable",{detail:{board:board.id,cable:cable.id}}));
      }}}));
    }
    right.append(tools);
    if (!routingLayoutShown) return;
    const saved = routingPlacementView(project, data.geometry, "saved").paths.get(cable.id);
    const proposal = routingPlacementView(project, data.geometry, "preview").paths.get(cable.id);
    if (!saved?.points.length || !proposal?.points.length) return;
    const box = uiEl("div", {class:"routing-compare"});
    const mm = n => new Intl.NumberFormat("ru-RU", {maximumFractionDigits: 1}).format(n);
    const delta = proposal.lengthMm - saved.lengthMm;
    const different = saved.points.length !== proposal.points.length || saved.points.some((a,i) => {
      const b = proposal.points[i];
      return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) > .001;
    });
    if (different) {
      for (const [label, path, mode] of [[words.placementSaved, saved, "saved"], [words.placementPreview, proposal, "preview"]])
        box.append(uiEl("div", {class:"routing-length" + (placementMode === mode ? " is-active" : "")}, [
          uiEl("span", {text: label}), uiEl("strong", {text: mm(path.lengthMm)+" "+words.mm}),
        ]));
      box.append(uiEl("div", {text: text("routing.placementDelta", {value: (delta > 0 ? "+" : "") + mm(delta)})}));
      const a = saved.points[0], b = proposal.points[0];
      const shift = Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
      if (shift > .001) box.append(uiEl("div", {class:"routing-shift", text:text("routing.placementShift",{value:mm(shift)})}));
      if (appAllows("editRouting",state) && placementMode === "preview") {
        const panel = uiEl("div",{attrs:{"aria-live":"polite"}});
        box.append(planButton(words.placementCompare,{attrs:{"data-routing-compare":""},on:{click:()=>{
          const result = routingAcceptLayout(project, data.geometry, cable.id);
          if (!result.candidate) {panel.textContent = result.problems.map(issueText).join(" ");return;}
          showPathChanges(panel, project, result, errorNode(), words.placementCompareHint, () => {
            placementMode = "saved";
            canvasCommit(project, result.candidate.project, words.layoutSave);
          });
        }}}),panel);
      }
    } else box.append(uiEl("div", {text:words.layoutMatched}));
    if (proposal.pieces.some(piece => piece.alignRisers) && !saved.pieces.some(piece => piece.alignRisers))
      box.append(uiEl("div",{class:"routing-shift",text:words.alignRisersHint}));
    if (appAllows("editRouting",state) && routingCorridorChanges(project, data.geometry, cable.id).length) {
      const panel = uiEl("div",{attrs:{"aria-live":"polite"}});
      box.append(planButton(words.alignBundle,{attrs:{"data-routing-align":""},on:{click:()=>{
        const result = routingAlignCorridor(project, data.geometry, cable.id);
        if (!result.candidate) {panel.textContent = result.problems.map(issueText).join(" ");return;}
        const variant = result.variants[placementMode];
        const origin = schemeAnchorOriginMm(project,state.schemeId);
        const pieces = result.changes.flatMap(c => (variant.paths.get(c.id)?.pieces || [])
          .filter(piece=>piece.schemeId === state.schemeId && piece.toSchemeId === state.schemeId)
          .map(piece=>piece.points.map(point=>({ x:point.x-origin.x,y:point.y-origin.y }))));
        const ids = new Set(result.patch.put.routingSegments.map(s=>s.id));
        const points = data.geometry.segments.filter(s=>ids.has(s.id) && s.schemeId===state.schemeId)
          .flatMap(s=>s.points.map(p=>({x:p.x-origin.x,y:p.y-origin.y})));
        if (points.length) view = routingFitView(null,points,planArea());
        corridorPreview = { panel, project, pieces };
        const hint = text("routing.alignPreview",{before:variant.before,after:variant.after});
        showPathChanges(panel, project, result, errorNode(), hint, () => {
          canvasCommit(project, result.candidate.project, words.alignApplied);
        });
        paint();
      }}}),panel);
    }
    const problems = previewBendIssues.filter(issue => issue.refs.some(r => r.collection === "routingCables" && r.id === cable.id));
    const focused = profileIssue?.project === project && profileIssue.mode === placementMode &&
      problems.find(issue => issue.key === profileIssue.key);
    const path = placementMode === "saved" ? saved : proposal;
    const profile = routingHeightProfile(path.points, focused?.evidence?.pointMm);
    if (profile) {
      const caption = profile.atMm == null ? words.heightProfile : text("routing.heightPosition", {
        distance: mm(profile.atMm), height:mm(profile.zMm),
      });
      const section = detailBox(words.heightProfile, !!focused);
      section.append(routingProfileChart(profile, caption));
      const heights = profile.samples.map(p => p.zMm);
      section.append(uiEl("div",{text:text("routing.heightRange", {
        min:mm(Math.min(...heights)), max:mm(Math.max(...heights)),
      })}));
      if (profile.atMm != null) section.append(uiEl("div",{class:"routing-shift",text:caption}));
      box.append(section);
    }
    if (problems.length) {
      const list = detailBox(text("routing.placementIssues", {count:problems.length}), !!focused);
      for (const issue of problems) {
        const e = issue.evidence || {};
        const other = issue.refs.find(r => r.collection === "routingCables" && r.id !== cable.id);
        const partner = other && data.cables.find(c => c.id === other.id);
        const label = issue.code === "layoutCrossing" && partner ? text("routing.placementCross", {cable:partner.label})
          : issue.code === "previewBend" ? text("routing.placementRadius", {actual:mm(e.drawnMm),required:mm(e.requiredMm)})
          : issue.code === "previewBundleBend" ? words.placementBundle : issueText(issue);
        const place = Number.isFinite(e.pointMm?.z) ? text("routing.placementIssue", {name: label, height:mm(e.pointMm.z)}) : label;
        list.append(uiButton(place + (e.deficitMm > 0 ? " · " + text("routing.placementDeficit", {value:mm(e.deficitMm)}) : ""), {
          class:"ui-btn routing-cable", on:{click:()=>focusIssue({...issue,refs:[{collection:"routingCables",id:cable.id},...issue.refs]})},
        }));
      }
      box.append(list);
    }
    right.append(box);
  }

  function showProperties() {
    if (form) return;
    corridorPreview = null;
    activeReview = null;
    propertyFormKey=null;
    right.replaceChildren(); syncPaneClose();
    if(data?.selection?.kind==="node" && data.selected){showLineCard({kind:"node",id:data.selected.id});return;}
    if(data?.selection?.kind==="mark" && data.selected){showLineCard({kind:"mark",id:data.selected.id});return;}
    if(data?.selection?.kind==="line" && data.selected){showLineCard({kind:"line",id:data.selected.id});return;}
    if(data?.selection?.kind==="ledSection" && data.selected){showLedForm(data.selected);return;}
    const cable = data?.selection?.kind==="cable" ? data.selected : null;
    if (!cable) { right.append(uiEl("p", { text: words.select })); return; }
    const systemsLabel = routingSystemText(cable.systems?.length ? cable.systems : cable.system ? [cable.system] : [], words.systems);
    const pathLengthMm = cable.laidLengthMm ?? cable.path.lengthMm;
    right.append(uiEl("h3", { text: cable.label }), uiEl("p", { text: (cable.fromLabel || words.missing) + " → " + (cable.toLabel || words.missing) }), uiEl("p", { text: pathLengthMm === null ? words.missing : text("routing.length", { value: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(pathLengthMm / 1000) }) }), uiEl("p", { text: words[cable.status] }));
    if (systemsLabel) right.append(uiEl("p", { attrs: { "data-routing-cable-systems": cable.id }, text: text("routing.systemLine", { systems: systemsLabel }) }));
    if (routeEditCableId && routeEditCableId !== cable.id) routeEditCableId = null;
    const twists=routingTwistCard(cable,data.lines);
    if(twists)right.append(twists);
    showCablePlacement(cable);
    if (display === "plan" && routeEditCableId === cable.id && appAllows("editRouting", getState())) {
      showRouteEditor(getState().project.routingCables.find(c => c.id === cable.id));
    }
    const linkedLines = routingCableLines(data.lines, cable);
    for (const line of linkedLines) right.append(uiButton(text("routing.linkedLine", {line:line.label || line.id}), {
      class: "ui-btn routing-cable", attrs: { "data-routing-cable-line":line.id },
      on: {click:event => showSelection({kind:"line",id:line.id}, null, event)},
    }));
    // Общий путь: перечень физических кабелей этого пути. Группировка картинки
    // кабели не объединяет — выбрать можно каждый.
    const ownSegments = new Set((cable.walk || []).map(step => step.segmentId));
    const owners = (data?.cables || []).filter(item => item.id !== cable.id && item.walk?.some(step => ownSegments.has(step.segmentId)));
    if (owners.length) {
      const box = uiEl("div", { class: "routing-shared-path", attrs: { "data-routing-shared-path": cable.id } });
      box.append(uiEl("p", { text: text("routing.sharedPath", { count: owners.length + 1 }) }));
      const neighbors = uiEl("div", {class:"routing-neighbors"});
      for (const item of owners) neighbors.append(uiButton(item.label + " · " + words[item.status], { class: "ui-btn routing-cable", attrs: { "data-routing-shared-cable": item.id }, on: { click: event => showSelection({kind:"cable", id:item.id}, item.schemeId, event) } }));
      box.append(neighbors);
      right.append(box);
    }
    // Решения по общему пути: действующее решение видно своей ступенью, а для
    // пары из замечания предлагается принять новое. Правило «общий участок
    // запрещён» закрывает именно решение, а не общий узел само по себе.
    const cableDecisions = (data?.decisions || []).filter(decision => decision.cableIds.includes(cable.id));
    const partners = new Map();
    for (const issue of data?.problems || []) {
      if (!["sharedPathForbidden", "sharedPathUnknown"].includes(issue.code)) continue;
      const pair = [...new Set((issue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id))];
      if (!pair.includes(cable.id)) continue;
      const partner = pair.find(id => id !== cable.id);
      if (partner && !cableDecisions.some(decision => decision.cableIds.includes(partner))) partners.set(partner, issue);
    }
    if (cableDecisions.length || partners.size) {
      const box = uiEl("div", { class: "routing-decisions", attrs: { "data-routing-decisions": cable.id } });
      box.append(uiEl("p", { text: words.decisions.title }));
      for (const decision of cableDecisions) {
        const otherLabel = decision.cableIds.filter(id => id !== cable.id).map(id => data.cables.find(row => row.id === id)?.label || "К-" + id).join(", ");
        box.append(uiButton((words.decisions.states[decision.state] || decision.state) + " · " + otherLabel, { class: "ui-btn routing-cable" + (decision.state === "current" ? "" : " is-stale"), attrs: { "data-routing-decision": decision.id }, on: { click: () => routingDecisionDialog(api, { decisionId: decision.id }) } }));
      }
      for (const [partner] of partners) {
        const partnerLabel = data.cables.find(row => row.id === partner)?.label || "К-" + partner;
        box.append(uiButton(words.decisions.create + " · " + partnerLabel, { class: "ui-btn", attrs: { "data-routing-decision-create": partner }, on: { click: () => routingDecisionDialog(api, { cableIds: [cable.id, partner] }) } }));
      }
      right.append(box);
    }
    const contacts = routingCableContacts(api, cable);
    if (contacts) right.append(contacts);
    const actions=uiEl("div",{class:"routing-panel-actions",attrs:{role:"group","aria-label":words.panelActions}});right.append(actions);
    actions.append(uiButton(strings.routingTerminals.coresTitle,{attrs:{"data-routing-core-open":cable.id},on:{click:()=>routingCableCoreDialog(api,cable.id)}}));
    const bus = linkedLines.find(line => ["dali", "modbusRtu"].includes(line.system));
    if (bus) actions.append(
      uiButton(text("routingBus.title", { system: words.systems[bus.system] }), { attrs: { "data-routing-bus": bus.id }, on: { click: () => routingBusDialog(api, bus.id) } }),
      uiButton(strings.routingBus.cable, { attrs: { "data-routing-bus-cable": cable.id }, on: { click: () => routingBusCableDialog(api, cable.id, bus) } }),
    );
    for(const line of linkedLines.filter(l=>["ethernet","signal"].includes(l.system)))actions.append(uiButton(line.system==="ethernet"?strings.routingNetwork.ethernet:strings.routingNetwork.contact,{attrs:{"data-routing-network":line.id},on:{click:()=>routingNetworkDialog(api,line.id)}}));
    for(const line of linkedLines)actions.append(uiButton(text("routing.zoneButton",{line:line.label}),{attrs:{"data-routing-zone":line.id},on:{click:()=>routingZoneDialog(api,line.id)}}));
    for (const markId of new Set([cable.fromMarkId, cable.toMarkId].filter(Boolean))) {
      const button = routingConnectionsButton(getState(), api, markId, { showCable: showConnectionCable });
      if (button) {
        button.textContent += " · " + labelOf(getState().project, markId);
        actions.append(button);
      }
      if(routingTraceLinesForMark(getState().project,markId).length)actions.append(uiButton(strings.routingTerminals.traceTitle+" · "+labelOf(getState().project,markId),{attrs:{"data-routing-trace-mark":markId},on:{click:()=>routingTraceDialog(api,{markId})}}));
    }
    for (const issue of cable.path.problems) right.append(uiEl("p", { class: "routing-error", text: text(issue.messageKey, issue.args) }));
    if (appAllows("editRouting", getState())) {
      actions.append(planButton(words.plannerBuild, { attrs: { "data-routing-plan-selected": "" }, on: { click: () => showPlanner([cable.id]) } }));
      actions.append(planButton(strings.electricalProject.split,{attrs:{"data-routing-junction":cable.id},on:{click:()=>showJunctionForm(cable.id,editSelection?.kind==="segment"?editSelection.id:null)}}));
      actions.append(uiButton(strings.routingCalculation.passports,{attrs:{"data-routing-cable-passports":cable.id},on:{click:()=>openRoutingCalculation(api,{cableId:cable.id})}}));
      // Редактор трассы — только по кнопке или двойному клику. Одиночный
      // клик по кабелю оставляет выделение и карточку.
      right.append(planButton(words.delete, { class: "ui-btn ui-btn--danger", on: { click: () => {
        const state = getState();
        const result = applyRoutingPatch(state.project, { remove: { routingCables: [cable.id] } });
        if (result.changed) canvasCommit(state.project, result.project, words.delete, { patch: { routingSelection: null } });
      } } }));
    }
  }

  function showUnusedSegment(project, segment, extra) {
    if (project !== getState().project || !segment?.points.length) return;
    if (display !== "plan") switchDisplay("plan");
    const schemeId = segment.schemeId, origin = schemeAnchorOriginMm(project, schemeId);
    if (getState().schemeId !== schemeId) setState({ schemeId });
    const first = segment.points[0], last = segment.points.at(-1);
    issuePoint = { x: (first.x + last.x) / 2 - origin.x, y: (first.y + last.y) / 2 - origin.y };
    issueScheme = schemeId;
    view = { ...view, offsetX: canvas.clientWidth / 2 - view.zoom * issuePoint.x, offsetY: canvas.clientHeight / 2 - view.zoom * issuePoint.y };
    revealProperties();
    right.replaceChildren();
    syncPaneClose();
    right.append(uiEl("h3", { text: text("routing.unusedRow", { id: segment.id, length: Math.round(segment.lengthMm) }) }),
      uiEl("p", { text: words.unusedHint }));
    if (extra && !segment.locked) {
      const error = errorNode();
      right.append(planButton(words.unusedClear, { on: { click: () => {
        if (project !== getState().project) { error.textContent = words.problems.stale; return; }
        const original = project.routingSegments.find(s => s.id === segment.id);
        const layout = { ...original.layout };
        delete layout.extraBeforeMm;
        commitPatch({ put: { routingSegments: [{ ...original, layout }] } }, words.unusedSaved, error);
      } } }), error);
    }
    paint();
  }

  document.addEventListener("routing-from-board",()=>{
    const state=getState(),id=state.routingSelection?.id;
    if(state.screen!=="routing"||!id||!data?.geometry)return;
    revealProperties();
    if(display==="volume"){fitVolume();return;}
    const path=routingPlacementView(state.project,data.geometry,placementMode).paths.get(id);
    const origin=schemeAnchorOriginMm(state.project,state.schemeId);
    const points=path?.pieces.filter(p=>p.schemeId===state.schemeId&&p.toSchemeId===state.schemeId)
      .flatMap(p=>p.points.map(q=>({x:q.x-origin.x,y:q.y-origin.y})));
    const area=planArea();
    if(points?.length&&area.width&&area.height){
      view=routingFitView(null,points,area);
      views.set(viewKey,view);
    }
    paint();
  });

  function showConnectionCable(row) {
    const cable = data.cables.find(item => item.id === row.cableId);
    if (!cable) return;
    revealProperties();
    setState({ routingSelection: { kind: "cable", id: cable.id }, ...(row.node?.schemeId ? { schemeId: row.node.schemeId } : {}) });
  }

  function showList() {
    const state = getState();
    const previousSearch = left.querySelector("input[type=search]");
    const selection = previousSearch && previousSearch === document.activeElement
      ? [previousSearch.selectionStart, previousSearch.selectionEnd] : null;
    left.replaceChildren();
    syncPaneClose();
    const header = left.querySelector(".routing-pane-head");
    header.prepend(uiEl("h2", {text:words.title}));
    if (routingLayoutShown && placementMode === "preview") {
      const exits = routingPreviewCabinetExits(state.project, data.geometry);
      for (const issue of exits.problems) {
        const node = state.project.routingNodes?.find(item => item.id === issue.nodeId);
        if (node?.schemeId !== state.schemeId) continue;
        left.append(uiEl("p", { class: "routing-error", attrs: { role: "status", "data-routing-exit-capacity": "" },
          text: issue.code === "rowsProposed"
            ? text("routing.layoutExitRowsProposed", { name: issue.label || words.node, count: issue.rows })
            : issue.code === "transition" ? text("routing.layoutExitTransition", { name: issue.label || words.node })
            : issue.code === "partialSaved" ? text("routing.layoutExitPartialSaved", { name: issue.label || words.node })
            : text("routing.layoutExitCapacity", { name: issue.label || words.node, required: Math.ceil(issue.requiredMm), available: Math.floor(issue.availableMm) }) }));
      }
    }
    const schemes = routingSelectControl(schemesInOrder(state.project).map(scheme => [scheme.id, scheme.name]), state.schemeId, event => setState({ schemeId: event.target.value }));
    const search = uiEl("input", { class:"ui-input", type:"search", value:query, placeholder:words.search, attrs:{"aria-label":words.search}, on:{
      input: event => { query = event.target.value; showRows(); left.scrollTop = 0; paint(); },
      keydown: event => {
        if (event.isComposing || (event.key !== "Enter" && event.key !== "ArrowDown")) return;
        const first = rows.querySelector("[data-routing-cable]");
        if (!first) return;
        event.preventDefault();
        if (event.key === "Enter") first.click();
        else first.focus();
      },
    }});
    header.append(uiField(words.floor, schemes), search);
    if (selection) { search.focus({preventScroll:true}); search.setSelectionRange(...selection); }
    const systems = routingSelectControl([["", words.all], ...ROUTING_SYSTEMS.map(key => [key, words.systems[key]])], system, event => { system = event.target.value; showRows(); paint(); });
    const statuses = routingSelectControl([["", words.allStatuses], ["connected", words.connected], ["reserve", words.reserve]], status, event => { status = event.target.value; showRows(); paint(); });
    function actionGroup(label) {
      return uiEl("div",{ class:"routing-panel-actions routing-action-group", attrs:{role:"group","aria-label":label} },
        [uiEl("h3",{text:label})]);
    }
    const calculation = actionGroup(words.actionGroups.calculation);
    const equipment = actionGroup(words.actionGroups.equipment);
    const electrical = actionGroup(words.actionGroups.electrical);
    if (appAllows("viewRouting",state)) {
      for (const page of ["passports", "summary", "journal", "allowances"]) {
        calculation.append(uiButton(strings.routingCalculation[page], {
          attrs:{["data-routing-" + page]:""},
          on:{click:() => openRoutingCalculation(api, page === "passports" ? {} : {page})},
        }));
      }
      equipment.append(uiButton(strings.equipmentProject.title,{attrs:{"data-equipment-open":""},on:{click:()=>openEquipmentWindow(api)}}));
    }
    if (appAllows("editRouting",state) || state.project.routingNodes?.length) {
      electrical.append(uiButton(strings.routingConnections.title, { on:{click:() => routingConnectionsPicker(api, showConnectionCable)} }));
    }
    if (appAllows("editRouting",state)) for (const page of ["groups","consumers","nodes"]) {
      const group = page === "nodes" ? equipment : electrical;
      group.append(uiButton(strings.electricalProject[page], {
        attrs:{"data-electrical-open":page},
        on:{click:() => openElectricalProject(api, { page, onRouteGroup:showGroupRoutes, onBranch:showJunctionBranch,
          onNode:id => {
            const node = getState().project.routingNodes?.find(n => n.id === id);
            if (node) showSelection({kind:"node",id},node.schemeId);
          },
        })},
      }));
    }
    for (const group of [calculation,equipment,electrical]) if (group.children.length > 1) left.append(group);
    const floorChoice=routingSelectControl([["",words.allFloors],...schemesInOrder(state.project).map(s=>[s.id,s.name])],floorFilter,event=>{floorFilter=event.target.value;showRows();paint();});floorChoice.name="floorFilter";
    const roomChoice=routingSelectControl([["",words.allRooms],...(state.project.rooms||[]).map(room=>[room.id,room.name]).sort((a,b)=>String(a[1]).localeCompare(String(b[1]),"ru"))],roomFilter,event=>{roomFilter=event.target.value;showRows();paint();});roomChoice.name="roomFilter";
    const groups=routingSelectControl([["",words.allGroups],...data.groups.map(g=>[g,g])],group,event=>{group=event.target.value;showRows();paint();});groups.name="groupFilter";
    const checked=routingSelectControl([["",words.allChecks],...Object.entries(words.checkStatuses)],checkStatus,event=>{checkStatus=event.target.value;showRows();paint();});checked.name="checkFilter";
    systems.name="systemFilter";statuses.name="reserveFilter";
    left.append(uiEl("div",{class:"routing-filters"},[uiField(words.filterFloor,floorChoice),uiField(words.roomFilter,roomChoice),uiField(words.system,systems),uiField(words.group,groups),uiField(words.reserveFilter,statuses),uiField(words.checkStatus,checked)]));
    // Быстрые фильтры систем — тем же выбором, что и в списке: кнопка
    // ставит фильтр, повторный щелчок снимает. Селект остаётся для привычки.
    const systemChips=uiEl("div",{class:"routing-system-chips",attrs:{role:"group","aria-label":words.system}});
    for(const key of routingSystemList(ROUTING_SYSTEM_ORDER)){
      const chip=uiButton(words.systems[key],{class:"ui-btn routing-system-chip"+(system===key?" is-on":""),attrs:{"data-routing-system":key,"aria-pressed":String(system===key)},on:{click:()=>{system=system===key?"":key;showList();paint();}}});
      chip.style.setProperty("--routing-system-color",routingSystemPaint(key).ink);
      systemChips.append(chip);
    }
    left.append(systemChips);
    const checkBox=detailBox(words.checkTitle,true);
    for(const kind of ["geometry","topology","electrical"]){const check=data.checks[kind];checkBox.append(uiEl("p",{attrs:{"data-routing-check-state":kind},text:words.checkKinds[kind]+" · "+strings.routingOutput.states[routingOutputCheckState(check)]}));}

    const rows = uiEl("div", { class: "routing-rows" });
    rowsEl = rows;
    left.append(rows);
    function showRows() {
      const searchActive = Boolean(query.trim());
      const before = searchActive ? header : systemChips;
      if (rows.previousElementSibling !== before) before.after(rows);
      rows.classList.toggle("is-search", searchActive);
      rows.replaceChildren();
      const visible = filtered();
      if (data.empty) rows.append(uiEl("p", { text: words.empty }));
      if(!data.empty && !visible.length)rows.append(uiEl("p",{text:words.noResults}));
      for (const cable of visible) rows.append(uiButton(cable.label + " · " + words[cable.status]+" · "+words.checkStatuses[cable.checkStatus], { class: "ui-btn routing-cable" + (cable.selected ? " is-on" : ""), attrs: { "data-routing-cable": cable.id, "aria-pressed": String(cable.selected) }, on: { click: event => showSelection({kind:"cable", id:cable.id}, cable.schemeId, event) } }));
    }
    showRows();left.append(checkBox);
    const unused = routingUnusedSegments(state.project);
    if (unused.length && appAllows("editRouting", state)) {
      const list = detailBox(text("routing.unusedSegments", { count: unused.length }));
      list.addEventListener("toggle", () => {
        if (!list.open || list.childElementCount > 1) return;
        const segments = new Map(data.geometry.segments.map(item => [item.id, item]));
        list.append(uiEl("p", {text: words.unusedHint}));
        for (const item of unused) {
          const s = segments.get(item.id);
          const extra = Object.values(item.layout?.extraBeforeMm || {}).some(value => value > 0);
          const label = text("routing.unusedRow", { id: item.id, length: s?.lengthMm == null ? "—" : Math.round(s.lengthMm) });
          list.append(uiButton(label + (extra ? " · " + words.unusedExtra : ""), {
            class: "ui-btn routing-cable", disabled: !s?.points.length,
            on: { click: () => showUnusedSegment(state.project, s, extra) },
          }));
        }
      });
      left.append(list);
    }
    const led=detailBox(words.ledTitle,true);
    if(appAllows("editRouting",state)) {
      const createActions=uiEl("div",{class:"routing-panel-actions",attrs:{role:"group","aria-label":words.ledTitle}});
      for(const kind of ["junction","powerSupply","controller"])createActions.append(planButton(words.addNode[kind],{attrs:{"data-routing-create-node":kind},on:{click:()=>showNodeForm(kind)}}));
      createActions.append(planButton(words.addLed,{attrs:{"data-routing-create-led":""},on:{click:()=>showLedForm()}}));
      createActions.append(planButton(words.equipmentZone,{attrs:{"data-routing-create-zone":""},on:{click:()=>showConstraintForm("equipmentZone")}}));led.append(createActions);
    }
    led.append(uiButton(strings.routingPlacement.title,{attrs:{"data-routing-placement":""},on:{click:()=>openRoutingCalculation(api,{page:"placement"})}}));
    for(const node of data.nodes.filter(n=>["junction","powerSupply","controller","ledFeed"].includes(n.kind)))led.append(uiButton(node.label || words.nodeKinds[node.kind],{class:"ui-btn routing-cable",attrs:{"data-routing-node-select":node.id},on:{click:()=>{cancelForm(false);setState({routingSelection:{kind:"node",id:node.id},schemeId:node.schemeId});revealProperties();}}}));
    for(const section of data.ledSections)led.append(uiButton(labelOf(state.project,section.markId)+" · "+section.start.alongMm+"–"+section.end.alongMm+" "+words.mm,{class:"ui-btn routing-cable",attrs:{"data-routing-led-select":section.id},on:{click:()=>{cancelForm(false);setState({routingSelection:{kind:"ledSection",id:section.id},schemeId:state.project.marks.find(m=>m.id===section.markId)?.schemeId || state.schemeId});revealProperties();}}}));
    left.append(led);
    showEnvironment(left);
  }

  const numberValue = input => input.value.trim() === "" ? null : Number(input.value);
  const numberInput = (value, name, required = true) => uiEl("input", { class: "ui-input", type: "number", value: value ?? "", attrs: { name, step: "any", ...(required ? { required: "" } : {}) } });
  const errorNode = () => uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
  const submitButton = () => uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: words.apply });
  const issueText = issue => (issue.messageKey.startsWith("routingBus.") ? strings.routingBus.severity[issue.severity] + " · " : "") + text(issue.messageKey, issue.args) + (Number.isFinite(issue.evidence?.distanceMm) && Number.isFinite(issue.evidence?.limitMm) ? " " + text("routing.distanceConflict", { value: Math.round(issue.evidence.distanceMm), limit: issue.evidence.limitMm }) : "");
  const detailBox = (label, open = false) => uiEl("details", { attrs: open ? { open: "" } : {} }, [uiEl("summary", { text: label })]);

  function syncPaneClose() {
    for(const pane of [left,right]) if(!pane.querySelector(":scope > .routing-pane-head")) {
      pane.prepend(uiEl("div",{class:"routing-pane-head"},[uiButton(words.close,{on:{click:()=>{root.dataset.pane="";canvas.focus();}}})]));
    }
  }

  function revealProperties() {
    root.dataset.pane="properties";
    root.classList.remove("is-plan-only");
    if (getState().layout === "desktop") { setPanelHidden("left", false); setPanelHidden("right", false); }
  }

  function commitPatch(patch, label, error, selection = null) {
    const state = getState();
    if (!appAllows("editRouting", state) || display!=="plan") { if (error) error.textContent = words.readonly; return false; }
    const result = applyRoutingPatch(state.project, patch);
    if (result.problems.length) { if (error) error.textContent = result.problems.map(issueText).join(" "); return false; }
    if (!result.changed) return true;
    editSelection = selection || editSelection;
    form = null; pointPicker = null; pickEndpoint = null;
    canvasCommit(state.project, result.project, label);
    return true;
  }

  function applyEdit(command, error) {
    const state = getState();
    if (!appAllows("editRouting", state) || display!=="plan") { if (error) error.textContent = words.readonly; return false; }
    const result = routingEditPatch(state.project, command);
    if (!result.patch) { if (error) error.textContent = result.problems.map(issueText).join(" "); return false; }
    if (result.candidate.changed) {
      editSelection = result.selection || editSelection;
      canvasCommit(state.project, result.candidate.project, words.moved);
    }
    return true;
  }

  function heightFields(target, initial, title, command) {
    const box = detailBox(title);
    const editor = uiEl("form", { class: "routing-form" });
    const ref = routingSelectControl(Object.entries(words.zRefs), initial?.zRef || "floor");
    const offset = numberInput(initial?.offsetMm, "offsetMm");
    const limitOffset = () => { if (ref.value === "absolute") offset.removeAttribute("min"); else offset.min = "0"; }; limitOffset(); ref.addEventListener("change", limitOffset);
    const error = errorNode();
    editor.append(uiField(words.zRef, ref), uiField(words.offset, offset));
    if (command.lineId) editor.append(uiEl("p", { text: words.groupHeightHint }));
    editor.append(error, submitButton());
    editor.addEventListener("submit", event => {
      event.preventDefault();
      if (editor.reportValidity() && !applyEdit({ kind: "height", ...command, zRef: ref.value, offsetMm: numberValue(offset) }, error)) offset.focus();
    });
    box.append(editor); target.append(box);
  }

  function showPathChanges(target, project, result, error, title, apply) {
    if (activeReview && activeReview !== target) activeReview.replaceChildren();
    activeReview = target;
    if (corridorPreview && corridorPreview.panel !== target) { corridorPreview = null; paint(); }
    const changes = result.changes;
    const distance = item => !item ? "0" : item.lengthMm == null ? "—" : (item.lengthMm > 0 ? "+" : "") + Number(item.lengthMm.toFixed(1));
    target.replaceChildren(uiEl("strong", { text: text("routing.pathChanges", {count: changes.length}) }),
      uiEl("p", {text: title}));
    if (result.newCrossings?.length) {
      const names = new Map(project.routingCables.map(c=>[c.id,c.label]));
      const pairs = detailBox(text("routing.extraCrossings",{count:result.newCrossings.length}),true);
      pairs.className = "routing-shift";
      for (const issue of result.newCrossings)
        pairs.append(uiEl("p",{text:issue.refs.map(r=>names.get(r.id) || r.id).join(" × ")}));
      target.append(pairs);
    }
    const rows = changes.length > 4 ? detailBox(words.changedCables) : target;
    if (rows !== target) target.append(rows);
    for (const row of changes) rows.append(uiEl("p", {text: text("routing.changeDistance", {
      cable: row.label, saved: distance(row.saved), preview: distance(row.preview),
    })}));
    target.append(planButton(words.applyRoute, { on: { click: () => {
      if (activeReview !== target || project !== getState().project || !appAllows("editRouting", getState())) { error.textContent = words.problems.stale; return; }
      apply();
    } } }), uiButton(words.cancel, { on: { click: () => {
      target.replaceChildren();
      activeReview = null;
      if (corridorPreview?.panel === target) { corridorPreview = null; paint(); }
    } } }), error);
  }

  function showRouteEditor(cable) {
    const project = getState().project;
    const ownedSegments = new Set(cable.walk.map(step => step.segmentId));
    const ownedNodes = new Set(project.routingSegments.filter(s => ownedSegments.has(s.id)).flatMap(s => [s.fromNodeId, s.toNodeId]));
    if (editSelection && !(editSelection.kind === "node" ? ownedNodes : ownedSegments).has(editSelection.id)) editSelection = null;
    const segment = editSelection?.kind === "segment" ? project.routingSegments?.find(s => s.id === editSelection.id) : null;
    const node = editSelection?.kind === "node" ? project.routingNodes?.find(n => n.id === editSelection.id) : null;
    const index = new Map(project.routingSegments.map(s => [s.id,s]));
    const segments = [...ownedSegments].map(id => index.get(id)).filter(Boolean);
    const commands = uiEl("div", {class:"routing-commands"});
    right.append(commands);
    const affected = routingAffectedCables(project, node ? { nodeIds: [node.id] } : { segmentIds: segment ? [segment.id] : segments.map(s => s.id) });
    const affectedList = detailBox(text("routing.affectedCount", {count:affected.length}), affected.length <= 2);
    affectedList.setAttribute("data-routing-affected", "");
    for (const item of project.routingCables.filter(c => affected.includes(c.id))) affectedList.append(uiEl("p", {text:item.label}));
    right.append(affectedList);
    const error = errorNode();
    if (affected.length > 1) {
      const preview = uiEl("div", { attrs: { "aria-live": "polite" } });
      const detach = segmentId => {
        const result = routingEditPatch(project, { kind: "detach", cableId: cable.id, segmentId });
        const failure = errorNode();
        if (!result.patch) {
          failure.textContent = result.problems.map(issueText).join(" ");
          preview.replaceChildren(failure);
          return;
        }
        showPathChanges(preview, project, result, failure, words.detachHint, () => {
          editSelection = result.selection;
          canvasCommit(project, result.candidate.project, words.detached);
        });
      };
      if (segment) right.append(uiButton(words.detachSegment, { attrs: { "data-routing-detach-segment": segment.id }, on: { click: () => detach(segment.id) } }));
      right.append(uiButton(segment ? words.detachWhole : words.detach, { attrs: { "data-routing-detach": "" }, on: { click: () => detach() } }), preview);
    }
    const line = project.routingLines?.find(line => line.id === cable.roles[0]?.lineId);
    if (line) {
      const groupForm=uiEl("form",{class:"routing-form"}); const groupInput=uiEl("input",{class:"ui-input",value:line.settings.group || "",attrs:{name:"group"}});
      groupForm.append(uiField(words.group,groupInput),submitButton());
      groupForm.addEventListener("submit",event=>{event.preventDefault();commitPatch({put:{routingLines:[{...line,settings:{...line.settings,group:groupInput.value}}]}},words.groupSaved,error);});right.append(groupForm);
      heightFields(right, line.settings.mount, words.groupHeight, { lineId: line.id });
    }
    // Физическая раскладка выбранного участка: ширина, просвет, высота и
    // сторона. Ряды и порядок кабелей — следующие шаги; здесь показывается
    // фактическая занятая ширина и нехватка.
    // Данные кабеля для раскладки: проектный диаметр и радиус изгиба с
    // источником. Пустое значение не подменяет паспорт.
    if (appAllows("editRouting", getState())) {
      const cableLayout = cable.layout || {};
      const cableForm = uiEl("form", { class: "routing-form" });
      const diameter = numberInput(cableLayout.diameterMm, "cableDiameterMm", false); diameter.min = "0";
      const diameterSource = uiEl("input", { class: "ui-input", value: cableLayout.source || "", attrs: { name: "cableDiameterSource" } });
      const bend = numberInput(cableLayout.bendRadiusMm, "cableBendMm", false); bend.min = "0";
      const bendBasis = routingSelectControl(Object.entries(words.bendBases), cableLayout.bendBasis || "axis");
      bendBasis.name = "cableBendBasis";
      const bendSource = uiEl("input", { class: "ui-input", value: cableLayout.bendSource || "", attrs: { name: "cableBendSource" } });
      const start = routingSelectControl([["auto", words.placementStartAuto],["node",words.placementStartNode],["row",words.placementStartRow]],
        cableLayout.startOnRow == null ? "auto" : cableLayout.startOnRow ? "row" : "node");
      const risers = routingSelectControl([["auto", words.alignRisersAuto],["axis",words.alignRisersNo],["row",words.alignRisersYes]],
        cableLayout.alignRisers == null ? "auto" : cableLayout.alignRisers ? "row" : "axis");
      start.disabled = !!segments[0]?.locked;
      risers.disabled = segments.some(s => s.locked || s.passageId && s.passageId !== "0");
      const cableError = errorNode();
      cableForm.append(uiField(words.placementStart, start),uiField(words.alignRisers, risers));
      cableForm.append(uiEl("p", { text: words.cableDiameterHint }), uiField(words.cableDiameter, diameter), uiField(words.cableDiameterSource, diameterSource),
        uiField(words.bendRadius, bend), uiField(words.bendBasis, bendBasis), uiField(words.bendSource, bendSource), cableError, submitButton());
      cableForm.addEventListener("submit", event => {
        event.preventDefault();
        if (!cableForm.reportValidity()) return;
        const next = { ...cableLayout };
        for (const [key, input] of [["diameterMm", diameter], ["bendRadiusMm", bend]]) {
          const value = numberValue(input);
          if (value == null) delete next[key]; else next[key] = value;
        }
        for (const [key, input] of [["source", diameterSource], ["bendSource", bendSource]]) {
          const value = input.value.trim();
          if (value) next[key] = value; else delete next[key];
        }
        next.bendBasis = bendBasis.value;
        if (risers.value === "auto") delete next.alignRisers;
        else next.alignRisers = risers.value === "row";
        if (start.value === "auto") delete next.startOnRow;
        else next.startOnRow = start.value === "row";
        commitPatch({ put: { routingCables: [{ ...cable, layout: next }] } }, words.layoutSave, cableError);
      });
      right.append(cableForm);
    }
    const layoutSegment = segment || segments[0];
    if (layoutSegment) {

      // Сохранённой раскладки ещё нет — форма показывает автоматическую:
      // кабели уже разложены по типовым диаметрам, инженеру остаётся поправить
      // и сохранить. Сохранённая раскладка всегда главнее.
      const auto = layoutSegment.layout ? null : routingAutoLayout(project, layoutSegment.id, buildRoutingGeometry(project, { constraints: false }));
      const layout = layoutSegment.layout || routingLayoutSettings(auto) || {};
      const box = uiEl("fieldset", {}, [uiEl("legend", { text: words.layoutTitle })]);
      const info = routingSegmentLayout(project, layoutSegment.id);
      if (auto) box.append(uiEl("p", { class: "routing-note", text: words.layoutAuto }));
      if (info?.configured && info.availableWidth != null) box.append(uiEl("p", { text: text("routing.layoutUsed", { used: Math.round(info.usedWidth), available: Math.round(info.availableWidth), deficit: Math.round(info.deficitMm || 0) }) }));
      if (info?.configured && info.fasteningWidth != null) {
        box.append(uiEl("p", { class: info.fasteningDeficitMm > 0 ? "routing-error" : "", text: text("routing.layoutFasteningUsed", { label: layout.fastening?.label || words.layoutFastening, used: Math.round(info.usedWidth), available: Math.round(info.fasteningWidth) }) }));
        if (info.fasteningDeficitMm > 0) box.append(uiEl("p", { class: "routing-error", text: text("routing.problems.fasteningWidthExceeded", { used: Math.round(info.usedWidth), available: Math.round(info.fasteningWidth), deficit: Math.round(info.fasteningDeficitMm) }) }));
      }
      const shownInfo = auto || info;
      if (shownInfo) box.append(uiEl("p", { text: text("routing.layoutOffsets", { placed: shownInfo.offsets.size, total: shownInfo.offsets.size + shownInfo.unplaced.length }) }));
      if (shownInfo?.unknown.length) box.append(uiEl("p", { class: "routing-error", text: text("routing.layoutUnknown", { count: shownInfo.unknown.length }) }));
      const layoutForm = uiEl("form", { class: "routing-form" });
      const width = numberInput(layout.widthMm ?? (auto?.usedWidth ? Math.ceil(auto.usedWidth) : undefined), "layoutWidthMm", false); width.min = "0";
      const gap = numberInput(layout.gapMm ?? auto?.gapMm, "layoutGapMm", false); gap.min = "0";
      const height = numberInput(layout.heightMm, "layoutHeightMm", false); height.min = "0";
      const side = routingSelectControl(Object.entries(words.layoutSides), layout.side || "left");
      side.name = "layoutSide";
      // Крепёж участка: изделие, монтажный габарит, допустимая нагрузка и шаг.
      // Поля свёрнуты — на частом пути раскладки они не нужны, а габарит сразу
      // проверяется в замечаниях; нагрузку инженер сверяет с массой кабеля.
      const fastening = layout.fastening || {};
      const fasteningLabel = uiEl("input", { class: "ui-input", value: fastening.label || "", attrs: { name: "layoutFasteningLabel" } });
      const fasteningSource = uiEl("input", { class: "ui-input", value: fastening.source || "", attrs: { name: "layoutFasteningSource" } });
      const fasteningWidth = numberInput(fastening.widthMm, "layoutFasteningWidth", false); fasteningWidth.min = "0";
      const fasteningLoad = numberInput(fastening.loadKg, "layoutFasteningLoad", false); fasteningLoad.min = "0";
      const fasteningSpacing = numberInput(fastening.spacingMm, "layoutFasteningSpacing", false); fasteningSpacing.min = "0";
      const fasteningBox = uiEl("details", {}, [
        uiEl("summary", { text: words.layoutFastening }),
        uiEl("p", { class: "routing-note", text: words.layoutFasteningHint }),
        uiField(words.layoutFasteningLabel, fasteningLabel), uiField(words.layoutFasteningSource, fasteningSource),
        uiField(words.layoutFasteningWidth, fasteningWidth), uiField(words.layoutFasteningLoad, fasteningLoad),
        uiField(words.layoutFasteningSpacing, fasteningSpacing),
      ]);
      // Ряды и порядок: один кабель — одна строка, пустая строка разделяет
      // ряды. Запятая не годится: обозначение кабеля само содержит запятые
      // («Свет кухни, туалета и лоджии»), и разбор по ней рвал названия.
      const segmentCables = (project.routingCables || []).filter(cable => (cable.walk || []).some(step => step.segmentId === layoutSegment.id));
      const cableLabelOf = id => segmentCables.find(cable => cable.id === id)?.label || id;
      const rowsValue = rows => rows.map(row => row.map(cableLabelOf).join("\n")).join("\n\n");
      const initialRows = layout.rows?.length ? layout.rows : auto?.rows?.length ? auto.rows : [segmentCables.map(cable => cable.id)];
      const rowsInput = uiEl("textarea", { class: "ui-input", value: rowsValue(initialRows), attrs: { name: "layoutRows", rows: "6" } });
      const extraValues = layout.extraBeforeMm || {};
      const extraInputs = new Map(segmentCables.map(cable => {
        const input = numberInput(Object.hasOwn(extraValues, cable.id) ? extraValues[cable.id] : null, "", false);
        input.min = "0";
        return [cable.id, input];
      }));
      const unresolvedExtras = Object.entries(extraValues).filter(([id]) => !extraInputs.has(id));
      const unresolvedInputs = new Map(unresolvedExtras.map(([id, value]) => {
        const input = numberInput(value, "", false); input.min = "0"; return [id, input];
      }));
      const extraCount = Object.values(extraValues).filter(value => value > 0).length;
      const extraBox = uiEl("details", {}, [uiEl("summary", { text: words.layoutExtraBefore + (extraCount ? " · " + extraCount : "") }),
        uiEl("p", { class: "routing-note", text: words.layoutExtraBeforeHint }),
        ...segmentCables.map(cable => uiField((cable.label || cable.id) + " · мм", extraInputs.get(cable.id))),
        ...(unresolvedExtras.length ? [uiEl("p", { class: "routing-error", text: words.layoutExtraUnresolvedHint })] : []),
        ...unresolvedExtras.map(([id]) => uiField(text("routing.layoutExtraUnresolvedField", { id: id.replace(/^orphan:/, "") }), unresolvedInputs.get(id)))]);
      const rowsNote = uiEl("p", { class: "routing-note" });
      const segmentNumbers = new Map((project.routingSegments || []).map((row, index) => [row.id, index + 1]));
      const propose = uiButton(words.layoutOrderPropose, { attrs: { "data-routing-layout-order": "" }, on: { click: () => {
        const proposal = routingLayoutOrderProposal(project, layoutSegment.id, buildRoutingGeometry(project, { constraints: false }));
        if (!proposal) return;
        rowsInput.value = rowsValue(proposal.rows);
        rowsNote.textContent = words.layoutOrderPreview + (proposal.neighbors.length
          ? " " + text("routing.layoutOrderNeighbors", { list: proposal.neighbors.map(id => text("routingOutput.routeMark", { number: segmentNumbers.get(id) || id })).join(", ") }) : "");
      } } });
      const layoutError = errorNode();
      layoutForm.append(uiField(words.layoutWidth, width), uiField(words.layoutGap, gap), uiField(words.layoutHeight, height), uiField(words.layoutSide, side),
        fasteningBox, uiField(words.layoutRows, rowsInput), uiEl("p", { class: "routing-note", text: words.layoutRowsHint }), propose, rowsNote, extraBox, layoutError, submitButton());
      layoutForm.addEventListener("submit", event => {
        event.preventDefault();
        if (!layoutForm.reportValidity()) return;
        const next = { ...layout, side: side.value };
        for (const [key, input] of [["widthMm", width], ["gapMm", gap], ["heightMm", height]]) {
          const value = numberValue(input);
          if (value == null) delete next[key]; else next[key] = value;
        }
        const fasteningNext = {};
        for (const [key, input] of [["label", fasteningLabel], ["source", fasteningSource]]) {
          const value = input.value.trim();
          if (value) fasteningNext[key] = value;
        }
        for (const [key, input] of [["widthMm", fasteningWidth], ["loadKg", fasteningLoad], ["spacingMm", fasteningSpacing]]) {
          const value = numberValue(input);
          if (value != null) fasteningNext[key] = value;
        }
        if (Object.keys(fasteningNext).length) next.fastening = fasteningNext; else delete next.fastening;
        const byLabel = new Map(segmentCables.map(cable => [String(cable.label || cable.id), cable.id]));
        const validIds = new Set(segmentCables.map(cable => cable.id));
        const rows = rowsInput.value.split(/\n\s*\n/).map(block => block.split(/\n/).map(value => value.trim()).filter(Boolean)).filter(row => row.length);
        const mapped = rows.map(row => row.map(value => byLabel.get(value) || (validIds.has(value) ? value : null)));
        if (mapped.some(row => row.some(id => !id))) { layoutError.textContent = words.layoutRowsUnknown; return; }
        const flat = mapped.flat();
        if (new Set(flat).size !== flat.length) { layoutError.textContent = words.layoutRowsDuplicate; return; }
        if (mapped.length) next.rows = mapped; else delete next.rows;
        const extras = new Map(Object.entries(layout.extraBeforeMm || {}));
        for (const [id, input] of [...extraInputs, ...unresolvedInputs]) {
          const value = numberValue(input);
          if (value > 0) extras.set(id, value); else extras.delete(id);
        }
        if (extras.size) next.extraBeforeMm = Object.fromEntries(extras); else delete next.extraBeforeMm;
        commitPatch({ put: { routingSegments: [{ ...layoutSegment, layout: next }] } }, words.layoutSave, layoutError);
      });
      box.append(layoutForm);
      right.append(box);
    }
    const choose = routingSelectControl([["", words.noSelection], ...segments.map((s, i) => [s.id, words.segment + " " + (i + 1)])], segment?.id || "", event => { editSelection = event.target.value ? { kind: "segment", id: event.target.value } : null; showProperties(); paint(); });
    commands.append(uiField(words.segment, choose));
    const orthogonal = uiEl("input", {type:"checkbox",attrs:{"data-routing-orthogonal":""}});
    orthogonal.checked = orthogonalDrag;
    orthogonal.addEventListener("change",()=>{orthogonalDrag=orthogonal.checked;});
    commands.append(uiField(words.orthogonalDrag, orthogonal));
    if (node?.position) {
      const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-node": node.id } });
      const x = numberInput(node.position.xMm, "xMm"); const y = numberInput(node.position.yMm, "yMm");
      const height = numberInput(node.position.offsetMm, "offsetMm");
      const ref = routingSelectControl(Object.entries(words.zRefs), node.position.zRef);
      const limitHeight = () => { if (ref.value === "absolute") height.removeAttribute("min"); else height.min = "0"; }; limitHeight(); ref.addEventListener("change", limitHeight);
      const scheme = routingSelectControl(schemesInOrder(project).map(s => [s.id, s.name]), node.schemeId);
      editor.append(uiEl("h3", { text: node.label || words.node }), uiField(words.floor, scheme), uiField(words.x, x), uiField(words.y, y), uiField(words.zRef, ref), uiField(words.offset, height), error, submitButton());
      editor.addEventListener("submit", event => { event.preventDefault(); if (editor.reportValidity()) applyEdit({ kind: "movePoint", nodeId: node.id, schemeId: scheme.value, xMm: numberValue(x), yMm: numberValue(y), zRef: ref.value, offsetMm: numberValue(height) }, error); });
      editor.append(uiButton(words.pick, { on: { click: () => { pointPicker = p => { x.value = p.x; y.value = p.y; pointPicker = null; height.focus(); }; note.textContent = words.picking; canvas.focus(); } } }));
      if (node.kind === "waypoint") editor.append(uiButton(words.removeBend, { attrs: { "data-routing-remove-bend": "" }, on: { click: () => applyEdit({ kind: "removeBend", nodeId: node.id }, error) } }));
      commands.append(editor);
    } else if (segment) {
      const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-segment": segment.id } });
      const dx = numberInput(0, "dxMm"); const dy = numberInput(0, "dyMm");
      editor.append(uiField(words.deltaX, dx), uiField(words.deltaY, dy), error, submitButton());
      editor.addEventListener("submit", event => { event.preventDefault(); if (editor.reportValidity()) applyEdit({ kind: "moveSegment", segmentId: segment.id, dxMm: numberValue(dx), dyMm: numberValue(dy) }, error); });
      editor.append(uiButton(strings.electricalProject.split,{attrs:{"data-routing-segment-junction":segment.id},on:{click:()=>showJunctionForm(cable.id,segment.id)}}));
      editor.append(uiButton(segment.locked ? words.unlock : words.lock, { attrs: { "data-routing-lock": "" }, on: { click: () => applyEdit({ kind: "lock", segmentIds: [segment.id], locked: !segment.locked }, error) } }));
      const from = project.routingNodes.find(n => n.id === segment.fromNodeId); const to = project.routingNodes.find(n => n.id === segment.toNodeId);
      if (from?.position && to?.position) editor.append(uiButton(words.insertBend, { attrs: { "data-routing-insert": "" }, on: { click: () => applyEdit({ kind: "insertBend", segmentId: segment.id, schemeId: getState().schemeId, position: midpointPosition(project, segment) }, error) } }));
      heightFields(right, from?.position, words.nodeHeight, { segmentIds: [segment.id] });
      const passages = (project.routingConstraints || []).filter(c => c.kind === "passage");
      const passageLabelOf = (c, i) => {
        const current = c.confirmation.confirmed && c.confirmation.geometryStamp === routingPassageStamp(project, c);
        const state = words.passageStates[c.confirmation.status] || words.passageStates.projected;
        return (c.label || words.constraintKinds.passage + " " + (i + 1)) + " · " + state + (current ? "" : " · " + words.unconfirmed);
      };
      const passage = routingSelectControl([["", words.noPassage], ...passages.map((c, i) => [c.id, passageLabelOf(c, i)])], segment.passageId === "0" ? "" : segment.passageId || "", event => {
        const copy = { ...segment }; if (event.target.value) copy.passageId = event.target.value; else delete copy.passageId;
        commitPatch({ put: { routingSegments: [copy] } }, words.assignPassage, error);
      });
      editor.append(uiField(words.assignPassage, passage), uiButton(words.constraintKinds.passage, { on: { click: () => showConstraintForm("passage") } }));
      commands.append(editor);
    } else right.append(uiEl("p", { text: words.editHint }), error);
  }

  function midpointPosition(project, segment) {
    const a = project.routingNodes.find(n => n.id === segment.fromNodeId); const b = project.routingNodes.find(n => n.id === segment.toNodeId);
    const same = a.schemeId === b.schemeId && a.position.zRef === b.position.zRef;
    const geom = same ? null : buildRoutingGeometry(project, { constraints: false });
    const world = id => geom.nodes.find(n => n.id === id)?.xyzMm?.z;
    const origin = schemeAnchorOriginMm(project, getState().schemeId);
    const first = geom?.nodes.find(n => n.id === a.id)?.xyzMm;
    const last = geom?.nodes.find(n => n.id === b.id)?.xyzMm;
    return { xMm: !same && first && last ? (first.x + last.x) / 2 - origin.x : (a.position.xMm + b.position.xMm) / 2, yMm: !same && first && last ? (first.y + last.y) / 2 - origin.y : (a.position.yMm + b.position.yMm) / 2, zRef: same ? a.position.zRef : "absolute", offsetMm: same ? (a.position.offsetMm + b.position.offsetMm) / 2 : Number.isFinite(world(a.id)) && Number.isFinite(world(b.id)) ? (world(a.id) + world(b.id)) / 2 : null };
  }

  function showEnvironment(target) {
    const state = getState(); const project = state.project;
    // Замечания: заголовок, количества по серьёзности, фильтр и группы по
    // физическим местам. Цвет строки — только признак серьёзности, не весь
    // список красным.
    const issueSummary = routingIssueSummary(allRoutingIssues());
    const issuesBox = detailBox(words.issues + " (" + issueSummary.total + ")", true);
    // Состояние проверок — агрегат интерфейса, исходный результат он не меняет:
    // устаревшее, неполное и непроверенное называются явно.
    const checkStates = Object.values(data.checks || {}).map(check => routingOutputCheckState(check));
    const checksArePending = checkStates.includes("pending");
    const checkSummary = uiEl("p", { class: "routing-note routing-issue-check", attrs: { "data-routing-check-summary": "" },
      text: checksArePending ? words.issueCheckPending
        : checkStates.some(state => state === "stale") ? words.issueCheckStale
        : checkStates.some(state => ["draft", "partial"].includes(state)) ? words.issueCheckIncomplete
        : checkStates.every(state => state === "notRun") || !checkStates.length ? words.issueCheckNotRun
        : words.issueCheckActual });
    const cancelChecksButton = checksArePending ? uiButton(words.issueCheckCancel, { class: "ui-btn", attrs: { "data-routing-check-cancel": "" }, on: { click: () => { notice = words.issueCheckCancelled; cancelChecks(); } } }) : null;
    const counts = uiEl("p", { class: "routing-issue-counts" });
    const severityChoice = routingSelectControl([["", words.issueAll], ...Object.entries(words.issueSeverities)], issueSeverity, event => { issueSeverity = event.target.value; drawIssues(true); });
    severityChoice.name = "issueSeverity";
    // Помещение считается по точке конфликта, концам кабеля или узлу. Кабель,
    // проходящий через несколько комнат, находится в каждой из них.
    const roomIndex = routingRoomIndex(project);
    const roomIds = new Set();
    for (const issue of allRoutingIssues()) for (const id of routingIssueRooms(roomIndex, issue, issue.target || routingIssueTarget(project, issue))) roomIds.add(id);
    const roomName = id => project.rooms?.find(room => room.id === id)?.name || text("routing.roomFallback", { id });
    const roomChoice = routingSelectControl([["", words.issueRoomsAll], ...[...roomIds].sort((a, b) => roomName(a).localeCompare(roomName(b), "ru")).map(id => [id, roomName(id)]), ["__none", words.issueRoomNone]], issueRoom, event => { issueRoom = event.target.value; drawIssues(true); });
    roomChoice.name = "issueRoom";
    roomChoice.setAttribute("aria-label", words.issueRoom);
    // Отдельный фильтр по совпадению осей: параллельный ход, пересечение или
    // косое сближение. Замечания о расстоянии называют свой вид в evidence.
    const kindChoice = routingSelectControl([["", words.issueAll], ...Object.entries(words.distanceKinds)], issueKind, event => { issueKind = event.target.value; drawIssues(true); });
    kindChoice.name = "issueKind";
    kindChoice.setAttribute("aria-label", words.axisFilter);
    const markerCheck = uiEl("input", { type: "checkbox", attrs: { "data-routing-issue-markers": "" }, on: { change: event => { issueMarkersShown = event.target.checked; paint(); } } });
    markerCheck.checked = issueMarkersShown;
    const markerControl = uiEl("label", { class: "routing-issue-marker-control" }, [markerCheck, uiEl("span", { text: words.issueMarkersShow })]);
    const groupList = uiEl("div", { class: "routing-issue-groups" });
    const issueCard = (issue, target, group = null) => {
      const evidence = issue.evidence || {};
      const rows = [];
      const push = (label, value) => { if (value != null && String(value).trim() !== "") rows.push([label, String(value)]); };
      push(words.issueReason, issueText(issue));
      const scheme = target?.schemeId ? findScheme(project, target.schemeId) : null;
      const point = evidence.pointMm;
      const pointOrigin = target?.schemeId ? schemeAnchorOriginMm(project, target.schemeId) : null;
      const segments = [...new Set([...(evidence.segments || []), ...(group?.segments ? [...group.segments] : [])].filter(Boolean))];
      push(words.issuePlace, [
        scheme?.name || target?.schemeId,
        point && Number.isFinite(point.x) ? text("routing.issuePointValue", { x: Math.round(point.x - (pointOrigin?.x || 0)), y: Math.round(point.y - (pointOrigin?.y || 0)) }) : null,
        segments.length ? words.issueSegments + ": " + segments.join(", ") : null,
      ].filter(Boolean).join(" · "));
      if (evidence.passageState) push(words.passageStateLabel, words.passageStates[evidence.passageState] || evidence.passageState);
      if (evidence.distanceMm != null) {
        const kind = evidence.kind && !(evidence.kind === "parallel" && evidence.parallelLengthMm > 0) ? " · " + (words.distanceKinds[evidence.kind] || evidence.kind) : "";
        const angle = Number.isFinite(evidence.angleDeg) ? " · " + text("routing.issueAngleValue", { value: Math.round(evidence.angleDeg) }) : "";
        const parallel = Number.isFinite(evidence.parallelLengthMm) && evidence.parallelLengthMm > 0 ? " · " + text("routing.issueParallelValue", { value: Math.round(evidence.parallelLengthMm) }) : "";
        push(words.issueActual, text("routing.issueDistanceValue", { value: Math.round(evidence.distanceMm) }) + kind + angle + parallel);
      }
      if (evidence.limitMm != null) push(words.issueLimit, text("routing.issueDistanceValue", { value: Math.round(evidence.limitMm) }));
      if (evidence.requiredMethod) push(words.issueRequiredMethod, strings.routingNetwork.methods[evidence.requiredMethod] || evidence.requiredMethod);
      if (issue.code === "previewBend" || issue.code === "previewBundleBend") {
        push(words.issueBendRequired, text("routing.issueDistanceValue", { value: Math.round(evidence.requiredMm) }));
        if (issue.code === "previewBend") push(words.issueBendDrawn, text("routing.issueDistanceValue", { value: Math.round(evidence.drawnMm) }));
        if (issue.code === "previewBundleBend" || evidence.deficitMm > 0) {
          const format = value => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
          for (const [label, value] of [[words.issueBendBefore, evidence.beforeMm], [words.issueBendAfter, evidence.afterMm], [words.issueBendDeficit, evidence.deficitMm]]) {
            if (Number.isFinite(value)) push(label, text("routing.issueDistanceValue", { value: format(value) }));
          }
        }
      }
      if (issue.code === "previewRiser") {
        const format = value => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
        push(words.issueAxisDistance, text("routing.issueDistanceValue", { value: format(evidence.axisDistanceMm) }));
        push(words.issueTouchingDistance, text("routing.issueDistanceValue", { value: format(evidence.touchingDistanceMm) }));
      }
      // Физический зазор по диаметрам и месту в пучке: ось — не поверхность
      // кабеля, и монтажнику нужен именно просвет между оболочками.
      if (evidence.clearanceMm != null) push(words.issueClearance, text("routing.issueDistanceValue", { value: Math.round(evidence.clearanceMm) }));
      if (Array.isArray(evidence.cableDiametersMm)) push(words.issueDiameters, evidence.cableDiametersMm.map(value => Number.isFinite(value)
        ? (issue.code === "previewRiser" ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value) : Math.round(value)) + " " + words.mm
        : words.unknown).join(" / "));
      if (Array.isArray(evidence.bundleOffsetMm)) push(words.issueBundleOffset, evidence.bundleOffsetMm.map(value => Number.isFinite(value) ? Math.round(value) + " " + words.mm : words.unknown).join(" / "));
      if (Array.isArray(evidence.fastening)) push(words.issueFastening, evidence.fastening.map(value => value || words.unknown).join(" / "));
      const ruleLabel = evidence.rule === "routingSettings.systemDistanceMm" ? words.issueRuleProject
        : evidence.rule?.startsWith("separationRules:") ? text("routing.issueRulePair", { systems: evidence.rule.slice("separationRules:".length).split("/").map(system => words.systems[system] || system).join(" / ") })
        : evidence.rule || null;
      push(words.issueRule, ruleLabel);
      if (!["previewBend", "previewBundleBend", "previewRiser"].includes(issue.code)) push(words.issueSource, evidence.sourceHidden ? words.sourceHidden : evidence.source || words.issueRuleLegacy);
      push(words.issueRuleStatus, strings.equipmentProject?.evidenceKinds?.[evidence.ruleStatus] || evidence.ruleStatus || null);
      const missing = [...(issue.missing || []), ...(evidence.missing || [])].map(code => words.issueMissingCodes[code] || code);
      push(words.issueMissing, missing.length ? [...new Set(missing)].join(", ") : issue.severity === "incomplete" ? (issue.code === "previewBundleBend" ? words.issueBundleBendAction : issue.code === "previewBend" ? words.issueBendAction : issue.code === "distanceCrossing" ? words.issueNeedsInstallationDecision : words.issueNeedsDecision) : words.issueNothingMissing);
      const cableIds = [...new Set([...(issue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id), target?.cableId].filter(Boolean))];
      push(words.issueCables, cableIds.map(id => data.cables.find(cable => cable.id === id)?.label || "К-" + id).join(", "));
      return uiEl("dl", { class: "routing-issue-card" }, rows.flatMap(([label, value]) => [uiEl("dt", { text: label }), uiEl("dd", { text: value })]));
    };
    const drawIssues = (repaint = false) => {
      counts.textContent = text("routing.issueCounts", issueSummary);
      const visible = visibleRoutingIssues(project);
      issuePlanMarkers = routingIssuePlanMarkers(visible, data.geometry, getState().schemeId);
      if (repaint) paint();
      const groups = routingIssueGroups(visible);
      const createGroup = group => {
        const first = group.issues[0];
        const target = first.target || routingIssueTarget(project, first);
        const box = uiEl("details", { class: "routing-issue-group routing-issue-group--" + group.severity });
        box.append(uiEl("summary", {}, [
          uiEl("span", { class: "routing-issue-state", text: words.issueSeverities[group.severity] || group.severity }),
          uiEl("span", { class: "routing-issue-title", text: first.messageKey && text(first.messageKey, first.args) !== first.messageKey ? text(first.messageKey, first.args) : strings.routingOutput.publicIssue }),
          group.issues.length > 1 ? uiEl("span", { class: "routing-issue-count", text: text("routing.issuePairs", { count: group.issues.length }) }) : null,
        ].filter(Boolean)));
        const inner = uiEl("div", { class: "routing-issue-pairs" });
        const actions = uiEl("div", { class: "routing-panel-actions" });
        actions.append(uiButton(words.issueShowPlan, { class: "ui-btn", attrs: { "data-routing-issue-plan": group.key }, on: { click: () => focusIssue(first, "plan") } }));
        if (typeof volumeRoutingOverlay === "function") actions.append(uiButton(words.issueShowVolume, { class: "ui-btn", attrs: { "data-routing-issue-volume": group.key }, on: { click: () => focusIssue(first, "volume") } }));
        // Общий путь закрывается локальным решением пары кабелей — дверь стоит
        // прямо у замечания, но само замечание остаётся, пока решения нет.
        const sharedIssue = group.issues.find(issue => ["sharedPathForbidden", "sharedPathUnknown"].includes(issue.code));
        const sharedPair = sharedIssue ? [...new Set((sharedIssue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id))] : [];
        if (sharedPair.length >= 2 && appAllows("editRouting", state)) actions.append(uiButton(words.decisions.create, { class: "ui-btn", attrs: { "data-routing-decision-pair": sharedPair.join(":") }, on: { click: () => routingDecisionDialog(api, { cableIds: sharedPair }) } }));
        inner.append(actions, issueCard(first, target, group));
        if (group.kind === "place") inner.append(uiButton(words.issueShowPlace, { attrs: { "data-routing-issue-place": group.key }, on: { click: () => focusIssue(first) } }));
        let pairOffset = 0;
        const morePairs = uiButton(words.issueMorePairs, { class: "ui-btn", attrs: { "data-routing-issue-more-pairs": group.key }, on: { click: () => appendPairs() } });
        const appendPairs = () => {
          const slice = group.issues.slice(pairOffset, pairOffset + 40);
          for (const issue of slice) {
            const pair = [...new Set((issue.refs || []).filter(ref => ref.collection === "routingCables").map(ref => ref.id))];
            const label = ["previewBend", "previewBundleBend"].includes(issue.code) ? (data.cables.find(cable => cable.id === pair[0])?.label || issueText(issue)) : routingIssuePairLabel(issue, data.cables) || issueText(issue);
            const row = uiEl("div", { class: "routing-issue-pair-row" }, [uiButton(label, { class: "ui-btn routing-issue-pair", title: issueText(issue), on: { click: () => focusIssue(issue) } })]);
            const pairTarget = issue.target || routingIssueTarget(project, issue);
            const details = uiEl("details", { class: "routing-issue-pair-detail" }, [uiEl("summary", { text: ["previewBend", "previewBundleBend"].includes(issue.code) ? words.issueBendDetails : words.issuePairDetails }), issueCard(issue, pairTarget)]);
            if (["sharedPathForbidden", "sharedPathUnknown"].includes(issue.code) && pair.length >= 2 && appAllows("editRouting", state)) details.append(uiButton(words.decisions.create, { class: "ui-btn", attrs: { "data-routing-decision-pair": pair.join(":") }, on: { click: () => routingDecisionDialog(api, { cableIds: pair }) } }));
            row.append(details);
            inner.insertBefore(row, morePairs);
          }
          pairOffset += slice.length;
          morePairs.hidden = pairOffset >= group.issues.length;
          morePairs.textContent = text("routing.issueMorePairsRemaining", { count: group.issues.length - pairOffset });
        };
        inner.append(morePairs);
        let pairsLoaded = false;
        box.addEventListener("toggle", () => { if (box.open && !pairsLoaded) { pairsLoaded = true; appendPairs(); } });
        box.append(inner);
        return box;
      };
      groupList.replaceChildren();
      let groupOffset = 0;
      const moreGroups = uiButton(words.issueMorePairs, { class: "ui-btn", attrs: { "data-routing-issue-more-groups": "" }, on: { click: () => appendGroups() } });
      const appendGroups = () => {
        const slice = groups.slice(groupOffset, groupOffset + 200);
        for (const group of slice) groupList.insertBefore(createGroup(group), moreGroups);
        groupOffset += slice.length;
        moreGroups.hidden = groupOffset >= groups.length;
        moreGroups.textContent = text("routing.issueMoreGroups", { count: groups.length - groupOffset });
      };
      groupList.append(moreGroups);
      appendGroups();
      if (!visible.length) groupList.append(uiEl("p", { text: words.noIssues }));
    };
    drawIssues();
    issuesBox.append(checkSummary, ...(cancelChecksButton ? [cancelChecksButton] : []), counts, severityChoice, kindChoice, roomChoice, markerControl, groupList);
    target.append(issuesBox);
    const editable = appAllows("editRouting", state);
    const constraints = detailBox(words.constraints);
    for (const c of project.routingConstraints || []) if (!c.schemeId || c.schemeId === state.schemeId) constraints.append(planButton(c.label || words.constraintKinds[c.kind], { class: "ui-btn routing-cable", attrs: !editable?{disabled:""}:{}, on: { click: () => { if (editable) showConstraintForm(c.kind, c); } } }));
    if (editable) constraints.append(planButton(words.newConstraint, { attrs: { "data-routing-constraint": "" }, on: { click: () => showConstraintForm("forbiddenZone") } }));
    target.append(constraints);
    if (!editable) return;
    const floor = detailBox(words.floorSettings); const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-floor": "" } });
    const datum = project.routingSettings?.floorDatums?.find(d => d.schemeId === state.schemeId);
    const anchor = schemeAnchorOf(project, state.schemeId);
    const base = numberInput(datum ? datum.baseMm : project.schemes.length === 1 ? 0 : null, "baseMm", false);
    const slab = numberInput(datum?.slabMm, "slabMm", false); slab.min = "0";
    const existingHeight = wallHeightOf(project, { schemeId: state.schemeId });
    const height = numberInput(existingHeight, "ceilingMm", false); height.min = "0";
    const x = numberInput(anchor?.x, "anchorX", false); const y = numberInput(anchor?.y, "anchorY", false);
    const check = uiEl("input", { type: "checkbox", attrs: { name: "alignmentConfirmed" } }); check.checked = !!(datum?.alignmentConfirmed && datum.geometryStamp === routingFloorStamp(project, state.schemeId));
    const error = errorNode();
    editor.append(uiEl("p", { text: words.localBase }), uiEl("p", { text: words.localHeight }), uiField(words.floorBase, base), uiField(words.slab, slab), uiField(words.measuredHeight, height), uiField(words.anchorX, x), uiField(words.anchorY, y), uiField(words.alignment, check), error, submitButton());
    for (const input of [x, y]) input.addEventListener("input", () => { check.checked = false; });
    editor.addEventListener("submit", event => {
      event.preventDefault(); if (!editor.reportValidity()) return;
      try {
        const before = getState().project;
        if (before !== project) { error.textContent = words.problems.stale; return; }
        // Настройка общей отметки не переустанавливает высоту чертежа.
        const enteredHeight = numberValue(height);
        let after = enteredHeight === existingHeight ? before : setSchemeWallHeight(before, state.schemeId, enteredHeight).project;
        after = setSchemeAnchor(after, state.schemeId, { x: numberValue(x), y: numberValue(y) }).project;
        if (check.checked && !schemeAnchorOf(after, state.schemeId)) { error.textContent = words.problems.alignment; x.focus(); return; }
        const newDatum = { schemeId: state.schemeId, baseMm: numberValue(base), slabMm: numberValue(slab), alignmentConfirmed: check.checked, geometryStamp: routingFloorStamp(after, state.schemeId) };
        const result = applyRoutingPatch(after, { settings: { ...after.routingSettings, floorDatums: [...(after.routingSettings?.floorDatums || []).filter(d => d.schemeId !== state.schemeId), newDatum] } });
        if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); return; }
        canvasCommit(before, result.project, words.floorSaved);
      } catch (failure) { error.textContent = failure.message; }
    });
    editor.append(uiButton(words.scaleAction, { on: { click: () => setScreen("scheme") } }));
    floor.append(editor); target.append(floor);
    const distance = detailBox(words.systemDistance); const distanceForm = uiEl("form", { class: "routing-form" });
    const value = numberInput(project.routingSettings?.systemDistanceMm, "systemDistanceMm", false); value.min = "0";
    const distanceError = errorNode(); distanceForm.append(uiEl("p", { text: words.distanceHint }), uiField(words.systemDistance, value), distanceError, submitButton());
    distanceForm.addEventListener("submit", event => { event.preventDefault(); if (distanceForm.reportValidity()) commitPatch({ settings: { ...getState().project.routingSettings, systemDistanceMm: numberValue(value) } }, words.distanceSaved, distanceError); });
    distance.append(distanceForm,uiButton(strings.routingNetwork.separation,{attrs:{"data-network-separation-open":""},on:{click:()=>routingSeparationDialog(api)}})); target.append(distance);
  }

  function focusIssue(issue, mode = "plan") {
    if (mode === "plan" && display !== "plan") switchDisplay("plan");
    focusIssueTarget(issue);
    // «Показать в объёме» — то же место и выбор, но в 3D. Частый путь
    // «Показать на плане» остаётся первым и не меняет режим.
    if (mode === "volume") { switchDisplay("volume"); fitVolume(); }
  }

  function focusIssueTarget(issue) {
    const project = getState().project;
    profileIssue = { project, mode: placementMode, key: issue.key };
    const target=issue.target || routingIssueTarget(project,issue);
    // Конкретное место конфликта: для расстояния показываем точку ближайших
    // участков, а не только выбираем кабель.
    const evidencePoint=issue.evidence?.pointMm;
    if(["systemDistance","distanceCrossing","layoutCrossing","previewBend","previewBundleBend","previewRiser","previewSeparation","previewSeparationContext"].includes(issue.code) && evidencePoint && Number.isFinite(evidencePoint.x)){
      const schemeId=target.schemeId || getState().schemeId;
      const origin=schemeAnchorOriginMm(project,schemeId);
      issuePoint={x:evidencePoint.x-origin.x,y:evidencePoint.y-origin.y};issueScheme=schemeId;
      if(getState().schemeId!==schemeId)setState({schemeId});
      if (display === "plan") {
        const zoom = Math.max(.45, view.zoom);
        view = {...view, zoom, offsetX:canvas.clientWidth/2 - issuePoint.x*zoom, offsetY:canvas.clientHeight/2 - issuePoint.y*zoom};
      }
      paint();
    }
    const focusField=()=>{const controls=[...right.querySelectorAll("input,select,textarea")];const input=controls.find(n=>n.name===target.field || n.name===target.field.split(".").at(-1));if(input){input.focus();input.scrollIntoView({block:"center"});}};
    if(form){focusField();return;}
    if(target.selection && ["ledSection","node"].includes(target.selection.kind)) {revealProperties();setState({routingSelection:target.selection,...(target.schemeId?{schemeId:target.schemeId}:{})});queueMicrotask(focusField);return;}
    const constraintRef = issue.refs.find(ref => ref.collection === "routingConstraints");
    const constraint = constraintRef && project.routingConstraints?.find(c => c.id === constraintRef.id);
    if (constraint && appAllows("editRouting", getState())) { showConstraintForm(constraint.kind, constraint); revealProperties(); return; }
    const node = issue.refs.find(ref => ref.collection === "routingNodes");
    const segment = issue.refs.find(ref => ref.collection === "routingSegments");
    const cableRef = issue.refs.find(ref => ref.collection === "routingCables");
    const lineRef = issue.refs.find(ref => ref.collection === "routingLines");
    const affected = routingAffectedCables(project, { nodeIds: node ? [node.id] : [], segmentIds: segment ? [segment.id] : [] });
    const cable = project.routingCables?.find(c => c.id === cableRef?.id) || project.routingCables?.find(c => affected.includes(c.id) || c.roles.some(role => role.lineId === lineRef?.id));
    editSelection = node ? { kind: "node", id: node.id } : segment ? { kind: "segment", id: segment.id } : null;
    const schemeId = node ? project.routingNodes.find(n => n.id === node.id)?.schemeId : segment ? project.routingNodes.find(n => n.id === project.routingSegments.find(s => s.id === segment.id)?.fromNodeId)?.schemeId : null;
    if (cable) setState({ routingSelection: { kind: "cable", id: cable.id }, ...(schemeId ? { schemeId } : {}) });
    revealProperties();
    if (lineRef && issue.messageKey.startsWith("routingBus.")) routingBusDialog(api, lineRef.id);
    else queueMicrotask(focusField);
  }

  function showConstraintForm(kind, existing = null) {
    const state = getState(); if (!appAllows("editRouting", state) || display!=="plan") return;
    cancelGesture();
    const initial = state.project; const schemeId = existing?.schemeId || state.schemeId;
    const id = existing?.id || nextIds(initial, "routingConstraints", 1).ids[0];
    const editor = uiEl("form", { class: "routing-form", attrs: { "data-routing-constraint-form": kind } });
    form = editor; pickEndpoint = null; pointPicker = null;
    const kindSelect = routingSelectControl(Object.entries(words.constraintKinds).filter(([k]) => k !== "equipmentZone" || kind === k), kind, event => showConstraintForm(event.target.value));
    const label = uiEl("input", { class: "ui-input", value: existing?.label || "", attrs: { name: "constraintLabel" } });
    const systemInput = routingSelectControl([["", words.all], ...ROUTING_SYSTEMS.map(k => [k, words.systems[k]])], existing?.settings.system || "");
    const error = errorNode();
    const confirm = uiEl("input", { type: "checkbox", attrs: { name: "confirmed" } });
    confirm.checked = !!(existing?.confirmation.confirmed && existing.confirmation.geometryStamp === routingPassageStamp(initial, existing));
    const g = existing?.geometry || {};
    editor.append(uiEl("h3", { text: words.constraints }), uiField(words.constraintKind, kindSelect), uiField(words.label, label));
    if (kind !== "passage") editor.append(uiField(words.system, systemInput));
    function positionFields(title, value, targetScheme = () => schemeId) {
      const box = uiEl("fieldset", {}, [uiEl("legend", { text: title })]);
      const x = numberInput(value?.xMm, title + "X"); const y = numberInput(value?.yMm, title + "Y");
      const z = numberInput(value?.offsetMm, title + "Z"); const ref = routingSelectControl(Object.entries(words.zRefs), value?.zRef || "floor");
      box.append(uiField(words.x, x), uiField(words.y, y), uiField(words.zRef, ref), uiField(words.offset, z));
      box.append(uiButton(words.pick, { on: { click: () => {
        pointPicker = p => { x.value = p.x; y.value = p.y; pointPicker = null; confirm.checked = false; z.focus(); note.textContent = words.editHint; };
        if (getState().schemeId !== targetScheme()) setState({ schemeId: targetScheme() });
        note.textContent = words.picking; canvas.focus();
      } } }));
      editor.append(box);
      return () => ({ xMm: numberValue(x), yMm: numberValue(y), zRef: ref.value, offsetMm: numberValue(z) });
    }
    let readGeometry; let readSettings = () => ({ system: systemInput.value });
    let readConfirmation = () => ({ confirmed: false });
    let assign = null;
    if (["forbiddenZone", "equipmentZone"].includes(kind)) {
      const pointRows = uiEl("div"); const vertices = [];
      const addVertex = value => {
        const x = numberInput(value?.x, "vertexX"); const y = numberInput(value?.y, "vertexY");
        const row = uiEl("fieldset", {}, [uiField(words.x, x), uiField(words.y, y)]);
        const item = { x, y, row }; vertices.push(item);
        row.append(uiButton(words.removeVertex, { on: { click: () => { vertices.splice(vertices.indexOf(item), 1); row.remove(); } } })); pointRows.append(row);
      };
      for (const p of g.pointsMm || []) addVertex(p);
      const full = uiEl("input", { type: "checkbox", attrs: { name: "fullHeight" } }); full.checked = existing ? existing.settings.fullHeight === true : true;
      const min = numberInput(g.minZMm, "minZMm"); const max = numberInput(g.maxZMm, "maxZMm");
      const toggle = () => { min.disabled = full.checked; max.disabled = full.checked; }; toggle(); full.addEventListener("change", toggle);
      if (kind === "forbiddenZone") {
        const rectangle = uiButton(words.rectangle, {attrs:{"data-routing-rectangle":""}, on:{click:()=>{
          const picker = p => {
            if (!picker.first) {
              picker.first = p;
              picker.message = words.rectangleEnd;
              return;
            }
            const a = picker.first;
            if (p.x===a.x || p.y===a.y) { picker.message=words.rectangleSize; return; }
            pointRows.replaceChildren();
            vertices.length=0;
            for (const v of [a,{x:p.x,y:a.y},p,{x:a.x,y:p.y}]) addVertex(v);
            pointPicker=null;
            enablePreview();
            note.textContent=words.editHint;
            revealProperties();
            editor.querySelector('[type="submit"]')?.focus();
          };
          picker.rectangle=true;
          picker.message=words.rectangleStart;
          pointPicker=picker;
          if (compact()) root.dataset.pane="";
          note.textContent=words.rectangleStart;
          canvas.focus();
          paint();
        }}});
        editor.append(rectangle);
        const enablePreview = () => {
          zoneDraft={editor,points:()=>readGeometry().pointsMm};
          paint();
        };
        editor.addEventListener("input",enablePreview);
        pointRows.addEventListener("click",enablePreview);
        if (!existing) zoneDraft={editor,points:()=>readGeometry().pointsMm};
      }
      editor.append(uiEl("p", { text: words.pickZone }), pointRows, uiButton(words.addVertex, { attrs: { "data-routing-pick-zone": "" }, on: { click: () => { pointPicker = p => addVertex(p); note.textContent = words.pickZone; canvas.focus(); } } }), uiButton(words.pickCancel, { on: { click: () => { pointPicker = null; note.textContent = words.editHint; paint(); } } }), uiField(kind === "equipmentZone" ? strings.routingPlacement.fullHeight : words.fullHeight, full), uiField(words.minZ, min), uiField(words.maxZ, max));
      readGeometry = () => ({ pointsMm: vertices.map(p => ({ x: numberValue(p.x), y: numberValue(p.y) })), ...(!full.checked ? { minZMm: numberValue(min), maxZMm: numberValue(max) } : {}) });
      readSettings = () => ({ ...existing?.settings, system: systemInput.value, fullHeight: full.checked });
      if(kind === "equipmentZone") {
        const pw=strings.routingPlacement,cw=strings.routingCalculation,settings=existing?.settings||{};
        const position=positionFields(pw.position,settings.position);
        const box=uiEl("fieldset",{},[uiEl("legend",{text:pw.conditions})]),controls={};
        for(const key of ["widthMm","depthMm","heightMm","ambientC"]){const control=numberInput(settings[key],"zone."+key,false);controls[key]=control;box.append(uiField(cw.fields[key],control));}
        const cooling=uiEl("input",{class:"ui-input",value:settings.cooling||"",attrs:{name:"zone.cooling"}});
        const access=routingSelectControl([["",cw.unknown],["true",cw.yes],["false",cw.no]],settings.accessible==null?"":String(settings.accessible));access.name="zone.accessible";
        box.append(uiField(cw.fields.cooling,cooling),uiField(pw.accessible,access));editor.append(box);
        readSettings=()=>({...settings,system:systemInput.value,fullHeight:full.checked,position:position(),...Object.fromEntries(Object.entries(controls).map(([key,control])=>[key,numberValue(control)])),cooling:cooling.value,accessible:access.value===""?null:access.value==="true"});
      }
    } else if (kind === "requiredPoint") {
      const position = positionFields(words.constraintKinds.requiredPoint, g.position || initial.routingNodes?.find(n => n.id === g.nodeId)?.position);
      const tolerance = numberInput(existing?.settings.toleranceMm ?? 0, "toleranceMm"); tolerance.min = "0";
      editor.append(uiField(words.tolerance, tolerance));
      readGeometry = () => ({ position: position() }); readSettings = () => ({ system: systemInput.value, toleranceMm: numberValue(tolerance) });
    } else {
      const walls = (initial.walls || []).filter(w => w.schemeId === schemeId);
      const wall = routingSelectControl([["", words.slabPassage], ...walls.map(w => [w.id, text("routing.wallAt", { x1: w.aMm.x, y1: w.aMm.y, x2: w.bMm.x, y2: w.bMm.y })])], g.wallId || "");
      const next = routingSelectControl(schemesInOrder(initial).filter(s => s.id !== schemeId).map(s => [s.id, s.name]), g.toSchemeId || initial.schemes.find(s => s.id !== schemeId)?.id || "");
      next.disabled = !!wall.value; wall.addEventListener("change", () => { next.disabled = !!wall.value; confirm.checked = false; });
      editor.append(uiEl("p", { text: words.passageNote }), uiField(words.wall, wall), uiField(words.nextFloor, next));
      const entry = positionFields(words.passageEntry, g.entry);
      const exit = positionFields(words.passageExit, g.exit, () => wall.value ? schemeId : next.value);
      const width = numberInput(g.widthMm, "widthMm"); const height = numberInput(g.heightMm, "heightMm"); width.min = "0.001"; height.min = "0.001";
      const allSegments = initial.routingSegments || [];
      assign = routingSelectControl([["", words.noPassage], ...allSegments.map((s, i) => [s.id, (initial.routingCables || []).filter(c => c.walk.some(step => step.segmentId === s.id)).map(c => c.label).join(" / ") + " · " + words.segment + " " + (i + 1)])], editSelection?.kind === "segment" ? editSelection.id : allSegments.find(s => s.passageId === id)?.id || "");
      // Проектный проход, обследованный существующий и разрешение на отверстие
      // — разные состояния. Источник и статус сохраняются вместе с отметкой
      // геометрии; изменение хозяина по-прежнему делает подтверждение устаревшим.
      const passageState = routingSelectControl(Object.entries(words.passageStates), existing?.confirmation?.status || "projected");
      passageState.name = "passageState";
      const passageSource = uiEl("input", { class: "ui-input", value: existing?.confirmation?.source || "", attrs: { name: "passageSource" } });
      readConfirmation = () => {
        const source = passageSource.value.trim();
        return { confirmed: confirm.checked, status: passageState.value, ...(source ? { source } : {}) };
      };
      editor.append(uiField(words.passageWidth, width), uiField(words.passageHeight, height), uiField(words.segment, assign), uiField(words.passageStateLabel, passageState), uiField(words.passageSource, passageSource), uiField(words.confirmPassage, confirm));
      readGeometry = () => ({ ...(wall.value ? { wallId: wall.value } : { toSchemeId: next.value }), entry: entry(), exit: exit(), widthMm: numberValue(width), heightMm: numberValue(height) });
      readSettings = () => ({});
      editor.addEventListener("input", event => { if (![confirm, label, passageSource, passageState].includes(event.target)) confirm.checked = false; });
    }
    editor.append(error, submitButton(), uiButton(words.cancel, { on: { click: cancelForm } }));
    if (existing) editor.append(uiButton(words.deleteConstraint, { class: "ui-btn ui-btn--danger", on: { click: () => commitPatch({ remove: { routingConstraints: [existing.id] } }, words.deleteConstraint, error) } }));
    editor.addEventListener("submit", event => {
      event.preventDefault(); if (!editor.reportValidity()) return;
      if (pointPicker?.first) { error.textContent=words.rectangleEnd; return; }
      if (getState().project !== initial) { error.textContent = words.problems.stale; return; }
      const record = { id, label: label.value, kind, schemeId, geometry: readGeometry(), settings: readSettings(), confirmation: readConfirmation() };
      if (record.confirmation.confirmed) record.confirmation.geometryStamp = routingPassageStamp(initial, record);
      const put = { routingConstraints: [record] };
      if (assign?.value) put.routingSegments = [{ ...initial.routingSegments.find(s => s.id === assign.value), passageId: id }];
      const result = applyRoutingPatch(initial, { put });
      if (result.problems.length) { error.textContent = result.problems.map(issueText).join(" "); (editor.querySelector("[name=vertexX]") || editor.querySelector("input[type=number]") || label).focus(); return; }
      if (record.confirmation.confirmed) {
        const issue = buildRoutingGeometry(result.project).problems.find(p => p.refs.some(r => r.collection === "routingConstraints" && r.id === id) && ["position", "passageHost", "slab"].includes(p.code));
        if (issue) { error.textContent = issueText(issue); confirm.focus(); return; }
      }
      commitPatch({ put }, words.constraintSaved, error);
    });
    right.replaceChildren(editor); syncPaneClose(); revealProperties(); label.focus();
  }

  function cancelGesture() {
    if (!gesture) return;
    gesture = null; notice = ""; fingers.clear(); nav.dragEnd(); nav.pinchEnd(); paint();
  }

  function routingReportsNow() {
    const state = getState();
    return appAllows("checkRouting",state) ? routingWorkspaceChecks.reports(state.project) : state.project.routingReports || [];
  }
  // Тяжёлая проверка не считается внутри отрисовки: план показывается сразу,
  // замечания приходят следующим кадром. Повторный расчёт на ту же редакцию
  // объекта не запускается; отменённый результат не применяется.
  let checksProject = null;
  let checksIssues = null;
  let checksPending = false;
  let checksCancelled = false;
  let checksToken = 0;
  function ensureChecks(project) {
    const cached = routingCheckCached(project);
    if (cached) { checksProject = project; checksIssues = cached; return cached; }
    if (checksProject === project) return checksIssues;
    checksProject = project; checksIssues = null; checksPending = true; checksCancelled = false;
    const token = ++checksToken;
    routingCheckRequest(project, null, result => {
      if (token !== checksToken || checksCancelled || getState().project !== project) return;
      // Отказ worker запоминаем для этой редакции. Сброс checksProject
      // запускал новый запрос из render, а синхронный отказ — новую render
      // до переполнения стека. Явная «Проверить» по-прежнему доступна.
      if (result.error || result.cancelled) { checksPending = false; render(); return; }
      checksIssues = result.issues; checksPending = false; render();
    });
    return null;
  }
  function cancelChecks() {
    // Отмена оставляет редакцию без результата: автоматически заново не
    // запускаем, пока инженер явно не нажмёт «Проверить».
    checksCancelled = true; checksToken += 1; checksPending = false;
    routingCheckCancel();
    checksProject = getState().project; checksIssues = null;
    render();
  }
  function refreshView(source = getState().project) {
    if (checksProject !== source) {
      checksPending = false;
      if (notice === words.issueCheckPending) notice = "";
    }
    const canCheck = appAllows("checkRouting", getState());
    if (canCheck) ensureChecks(source);
    const ready = canCheck && checksProject === source && checksIssues && !checksPending;
    return buildRoutingView(source,getState().routingSelection,{reports:routingReportsNow(),validity:routingWorkspaceChecks.validity(source),readonly:!canCheck,...(ready?{validateResults:checksIssues}:{}),...(canCheck&&!ready?{deferChecks:true,stopped:!checksPending}:{}),filters:{query,system,group,reserve:status,status:checkStatus,schemeId:floorFilter}});
  }
  function togglePane(name) { root.classList.remove("is-plan-only");root.dataset.pane = root.dataset.pane === name ? "" : name; }
  function runChecks() {
    const state = getState();
    if (!appAllows("checkRouting",state)) return;
    const project = state.project;
    checksProject = project; checksIssues = null; checksPending = true; checksCancelled = false;
    const token = ++checksToken;
    notice = words.issueCheckPending;
    render();
    routingRunChecks(project, () => token === checksToken && !checksCancelled && getState().project === project, result => {
      checksPending = false;
      checksIssues = result.issues || routingCheckCached(project);
      notice = result.error ? text("routing.issueCheckFailed", {message:result.error}) : result.cancelled ? words.issueCheckCancelled : "";
      render();
    });
  }

  function volumeZoomBy(factor) { freeCamera = volumeNavigationZoom(freeCamera, factor, volumeSceneData); }
  function volumeSlideBy(x, y) {
    const moved = volumeAroundPan({...freeCamera, distance:volumeAroundReach(freeCamera.eye,freeCamera.pitch)},
      {width:canvas.clientWidth,height:canvas.clientHeight},x,y);
    freeCamera = {...freeCamera,eye:{...freeCamera.eye,x:freeCamera.eye.x+moved.dx,y:freeCamera.eye.y+moved.dy}};
  }
  function stopVolumeNavigation() {
    volumeKeys.clear(); volumeTouches.clear(); volumeStick=null; volumePad=null; volumeDrag=null; volumeClick=null;
    if(volumeFrame)cancelAnimationFrame(volumeFrame);volumeFrame=0;
  }
  function volumeSchedule() {
    if(volumeFrame)return;
    volumeTime=performance.now(); volumeFrame=requestAnimationFrame(volumeStepFrame);
  }
  function volumeStepFrame(now) {
    volumeFrame=0;
    if(display!=="volume" || getState().screen!=="routing" || uiDialogDepth()) { stopVolumeNavigation(); return; }
    const seconds=Math.min(.1,Math.max(0,(now-volumeTime)/1000));volumeTime=now;
    const move = volumeNavigationInput(volumeKeys, volumePad, seconds, freeCamera);
    freeCamera = volumeNavigationFly({...freeCamera, yaw: freeCamera.yaw + move.spin}, move, volumeSceneData);
    if (move.forward || move.side || move.spin || move.lift) paint();
    if(volumeKeys.size||volumePad)volumeFrame=requestAnimationFrame(volumeStepFrame);
  }
  function volumePointerDown(event,point) {
    if(event.button!==0)return;
    if(event.pointerType==="touch"){
      event.preventDefault();
      if(volumeTouchZone(point.x,canvas.clientWidth)==="move"&&!volumeStick){
        volumeStick={id:event.pointerId,base:point,start:point};return;
      }
      volumeTouches.down(event.pointerId, point);
    }else{volumeDrag={id:event.pointerId,point};volumeClick={id:event.pointerId,start:point,moved:false};}
  }
  // Клик в 3D — выбор кабеля: ближайший участок к щелчку по экранной проекции.
  function volumeCableAt(point){
    const segments=volumeOverlayData?.segments||[];
    if(!segments.length)return null;
    const camera={at:freeCamera.eye,yaw:freeCamera.yaw,pitch:freeCamera.pitch};
    const box={width:canvas.clientWidth,height:canvas.clientHeight};
    let best=null;
    for(const segment of segments)for(let i=1;i<segment.points.length;i++){
      const a=volumeScreenAt(segment.points[i-1],camera,box),b=volumeScreenAt(segment.points[i],camera,box);
      if(!a||!b)continue;
      const dx=b.x-a.x,dy=b.y-a.y,den=dx*dx+dy*dy;
      const t=den?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/den)):0;
      const distance=Math.hypot(point.x-a.x-dx*t,point.y-a.y-dy*t);
      if(distance<=9&&(!best||distance<best.distance))best={segment,distance};
    }
    return best;
  }
  function volumeMarkAt(point){
    const places=volumeSceneData?.marks||[];
    if(!places.length)return null;
    const overlay=volumeOverlayData;
    const origin=overlay?.originMm,base=overlay?.baseMm;
    const camera={at:freeCamera.eye,yaw:freeCamera.yaw,pitch:freeCamera.pitch};
    const box={width:canvas.clientWidth,height:canvas.clientHeight};
    let best=null;
    for(const place of places){
      if(!place?.anchor||!place.markId)continue;
      const local=origin?{x:place.anchor.x-origin.x,y:place.anchor.y-origin.y,z:place.anchor.z-base}:place.anchor;
      const at=volumeScreenAt(local,camera,box);
      if(!at)continue;
      const distance=Math.hypot(point.x-at.x,point.y-at.y);
      if(distance<=16&&(!best||distance<best.distance))best={markId:place.markId,distance};
    }
    return best;
  }
  function volumeNodeAt(point){
    const nodes=volumeOverlayData?.nodes||[];
    const camera={at:freeCamera.eye,yaw:freeCamera.yaw,pitch:freeCamera.pitch};
    const box={width:canvas.clientWidth,height:canvas.clientHeight};
    let best=null;
    for(const node of nodes){
      const at=volumeScreenAt(node.point,camera,box);
      if(!at)continue;
      const distance=Math.hypot(point.x-at.x,point.y-at.y);
      if(distance<=14&&(!best||distance<best.distance))best={node,distance};
    }
    return best;
  }
  function volumePickCable(point){
    if(!appAllows("viewRouting",getState()))return;
    const mark=volumeMarkAt(point);
    if(mark?.markId){showSelection({kind:"mark",id:mark.markId});return;}
    const node=volumeNodeAt(point);
    if(node?.node?.id){showSelection({kind:"node",id:node.node.id});return;}
    const hit=volumeCableAt(point);
    if(!hit?.segment?.cableIds?.length)return;
    const current=getState().routingSelection?.id;
    const id=hit.segment.cableIds.includes(current)?current:hit.segment.cableIds[0];
    showSelection({kind:"cable",id});
  }
  function volumePointerMove(event,point) {
    if(volumeStick?.id===event.pointerId){
      const next=volumeStickFollow(volumeStick.base,point,VOLUME_STICK_RADIUS);volumeStick.base=next.base;
      if(Math.hypot(point.x-volumeStick.start.x,point.y-volumeStick.start.y)<=VOLUME_TAP_SLOP_PX&&!volumePad)return;
      const move=volumePadVector(next.dx,next.dy,VOLUME_STICK_RADIUS);
      volumePad={...move,run:Math.hypot(move.forward,move.side)>=VOLUME_STICK_RUN};volumeSchedule();return;
    }
    const step = volumeTouches.move(event.pointerId, point);
    if (step) {
      if (step.kind === "pending") return;
      if (step.kind === "pinch") {
        volumeZoomBy(step.factor);
        volumeSlideBy(step.panX, step.panY);
      } else {
        const chosen = volumeParamsRead();
        const turn = volumeTouchLook(step.dx, step.dy, chosen.lookSpeed, chosen.lookInvert);
        freeCamera = {...freeCamera, yaw:freeCamera.yaw+turn.yaw, pitch:volumeClampPitch(freeCamera.pitch+turn.pitch)};
      }
      paint();return;
    }
    if(volumeDrag?.id===event.pointerId){
      if(volumeClick?.id===event.pointerId&&Math.hypot(point.x-volumeClick.start.x,point.y-volumeClick.start.y)>VOLUME_TAP_SLOP_PX)volumeClick.moved=true;
      freeCamera=volumeNavigationLook(freeCamera,point.x-volumeDrag.point.x,point.y-volumeDrag.point.y);
      volumeDrag.point=point;paint();
    }
  }
  function volumePointerUp(event) {
    if(volumeStick?.id===event.pointerId){volumeStick=null;volumePad=null;}
    if(volumeDrag?.id===event.pointerId)volumeDrag=null;
    const touched = volumeTouches.up(event.pointerId);
    if (touched?.tap && event.type === "pointerup") volumePickCable(touched);
    if (volumeClick?.id === event.pointerId) {
      if (!volumeClick.moved && event.type === "pointerup") volumePickCable(volumeClick.start);
      volumeClick = null;
    }
  }
  function volumeKeyDown(event) {
    if(uiDialogDepth()||uiTypingTarget(event.target)||uiFieldTarget(event.target))return;
    if(event.code==="Space"&&(uiSpaceTarget(event.target)||event.target?.closest?.("button, summary")))return;
    const stance=volumeStanceKey(event);
    if(stance==="combo"){volumeKeys.delete("ControlLeft");volumeKeys.delete("ControlRight");return;}
    if(stance==="crouch"){volumeKeys.add(event.code);volumeSchedule();return;}
    if(stance==="jump"){volumeKeys.add("Space");volumeSchedule();event.preventDefault();return;}
    if(event.ctrlKey||event.metaKey||event.altKey)return;
    if(event.code==="KeyF"){fitVolume();event.preventDefault();return;}
    if(volumeKeyMove(event.code)||event.code==="ShiftLeft"||event.code==="ShiftRight"){
      volumeKeys.add(event.code);volumeSchedule();event.preventDefault();
    }
  }

  function switchDisplay(next) {
    cancelGesture(); stopVolumeNavigation(); fingers.clear(); nav.dragEnd(); nav.pinchEnd();
    if (form && display !== next) {
      // Уже начатый ввод на плане сохраняется до возврата в 2D. Карточка,
      // открытая для чтения в 3D, при возврате строится с правами на правку.
      if (display === "plan") form.inert = true;
      else if (form.inert) form.inert = false;
      else cancelForm(false);
    }
    display=next; root.dataset.display=display;
    if (next === "volume") { measureDrop("drawing"); setState({measuring: false}); }
    document.dispatchEvent(new window.Event("routing-display-change"));
    if (display === "volume") {
      if (!volumeRenderer && !volumeAsked) { volumeAsked=true; volumeGlLoad().then(library=>{ if (library) { try { volumeRenderer=volumeGlMake(library); } catch { volumeRenderer=null; } } paint(); }); }
      volumeProject=null;
    }
    render();
  }
  function changeZoom(factor) {if(display==="volume"){volumeZoomBy(factor);paint();}else nav.zoomBy(factor);}
  function fitVolume() {
    const points=[...(data?.geometry.segments || []).flatMap(s=>s.points),...(data?.geometry.nodes || []).map(n=>n.xyzMm).filter(Boolean)];
    const floor=data?.geometry.floors.find(f=>f.schemeId===getState().schemeId),origin=floor?.originMm || {x:0,y:0},base=floor?.datum?.baseMm ?? 0;
    const bounds=drawingBoundsMm(getState().project,getState().schemeId);
    if(bounds) points.push({x:bounds.minX+origin.x,y:bounds.minY+origin.y,z:base},{x:bounds.maxX+origin.x,y:bounds.maxY+origin.y,z:base+2500});
    if(!points.length) points.push({x:origin.x,y:origin.y,z:base},{x:origin.x+6000,y:origin.y+5000,z:base+2500});
    const range=key=>[Math.min(...points.map(p=>p[key])),Math.max(...points.map(p=>p[key]))];
    const [x0,x1]=range("x"),[y0,y1]=range("y"),[z0,z1]=range("z");
    const fitted=volumeAroundFit({boundsMm:{minX:x0-origin.x,maxX:x1-origin.x,minY:y0-origin.y,maxY:y1-origin.y,widthMm:x1-x0,heightMm:y1-y0},stackMm:{bottomMm:z0-base,topMm:z1-base}},
      {width:canvas.clientWidth,height:canvas.clientHeight});
    const pitch=Math.min(freeCamera.pitch,VOLUME_AROUND_PITCH_DEG*Math.PI/180);
    freeCamera={eye:volumeAroundEye(fitted.target,freeCamera.yaw,pitch,fitted.distance),yaw:freeCamera.yaw,pitch};paint();
  }
  function paintVolume(ctx,width,height,dpr) {
    const state=getState();
    if (!volumeRenderer) {ctx.fillStyle="#475569";ctx.font=drawFont(14);ctx.fillText(volumeAsked ? words.volumeUnavailable : words.volumeLoading,20,80);return;}
    if(volumeProject!==state.project || volumeScheme!==state.schemeId) {
      const params=volumeParamsRead();
      // В режиме кабелей вещи и мебель прозрачны всегда: иначе за ними не
      // видно розеток и других электроточек, а кабели уходят под мебель.
      const options={order:false,objectsClear:true,roofOff:params.roofOff===true,routing:{view:data}};
      const stack=volumeRoutingFloorPlan(state.project,state.schemeId,data.geometry);
      volumeSceneData=stack ? volumeStackScene(state.project,stack,()=>({order:false,objectsClear:true,roofOff:params.roofOff===true})) : volumeScene(state.project,state.schemeId,options);
      volumeProject=state.project;volumeScheme=state.schemeId;
    }
    if(!volumeSceneData) return;
    // Кабели соседних помещений — полупрозрачно: в кадре видно, что лежит в
    // текущей комнате, а что за стеной. Пересборка — только на смену данных,
    // фильтра, выбора или помещения камеры: движение камеры внутри комнаты
    // кадр не пересчитывает.
    const focusRoom=volumeRoomKeyAt(volumeSceneData,freeCamera.eye);
    const overlayKey=[state.project.id,state.project.updatedAt,state.schemeId,system,status,group,checkStatus,floorFilter,roomFilter,query,state.routingSelection?.kind||"",state.routingSelection?.id||"",routingLayoutShown,placementMode,highlightedCircuit,focusRoom].join("|");
    if(volumeOverlayKey!==overlayKey){
      volumeOverlayKey=overlayKey;
      const placement = placementFor(state);
      volumeOverlayData=volumeRoutingOverlay(state.project,state.schemeId,{view:{...data,visibleCables:filtered()},rooms:volumeSceneData,focusRoom,highlightCableIds:highlightIds(state),layoutBySegment:placement?.layouts,cablePaths:placement?.paths});
    }
    const overlay=volumeOverlayData;
    const scene=volumeSceneData;
    scene.routing=overlay;
    // The physical overlay has its own no-light material; the house renderer
    // and its light parameters are the same renderer used by the Volume mode.

    const clock=volumeClockStamp(volumeParamsClock(Date.now()),Date.now());
    const site=volumeSiteOf(state.project);
    const mood=volumeMood({minutes:clock.minutes,times:volumeDayTimes(site,volumeDayDateOf(clock.day)),topDeg:site.topDeg,kind:volumeParamsRead().kind});
    const live=volumeSimLive(state.project,simLive(state.project));
    const light=volumeLiveLight(scene,live,{physical:false});
    const image=volumeRenderer.draw({scene,eye:{at:freeCamera.eye,yaw:freeCamera.yaw,pitch:freeCamera.pitch},box:{width,height},ratio:dpr,mood,lamps:light?volumeMeshLamps(scene,light,live):[],glow:light?.glow || null,extra:null});
    if(image) ctx.drawImage(image,0,0,width,height);
  }
  function showNodeForm(kind,existing=null) {
    const state=getState(),initial=state.project,editable=appAllows("editRouting",state) && display==="plan";
    if(!existing && !editable) return;
    cancelForm(false);revealProperties();
    const editor=uiEl("form",{class:"routing-form",attrs:{"data-routing-equipment":kind}});form=editor;propertyFormKey=existing?"node:"+existing.id:null;
    const name=uiEl("input",{class:"ui-input",value:existing?.label || words.nodeKinds[kind],attrs:{name:"nodeLabel",required:""}});
    const scheme=routingSelectControl(schemesInOrder(initial).map(s=>[s.id,s.name]),existing?.schemeId || state.schemeId);
    const ref=routingSelectControl(Object.entries(words.zRefs),existing?.position?.zRef || "floor");
    const x=numberInput(existing?.position?.xMm,"xMm"),y=numberInput(existing?.position?.yMm,"yMm"),height=numberInput(existing?.position?.offsetMm,"offsetMm");
    const voltage=numberInput(existing?.data?.[kind==="powerSupply"?"outputVoltageV":"voltageV"],"voltageV",false);voltage.min=".001";
    const noteInput=uiEl("input",{class:"ui-input",value:existing?.data?.installation || "",attrs:{name:"installation"}});
    const error=errorNode();
    editor.append(uiEl("h3",{text:words.nodeKinds[kind] || words.node}),uiField(words.label,name),uiField(words.floor,scheme),uiField(words.x,x),uiField(words.y,y),uiField(words.zRef,ref),uiField(words.offset,height));
    if(["powerSupply","controller"].includes(kind)) editor.append(uiField(words.voltage,voltage),uiField(words.installation,noteInput));
    const access=electricalAccessOf(existing);const accessStatus=routingSelectControl(Object.entries(strings.electricalProject.accessStates),access.status);const accessLocation=uiEl("input",{class:"ui-input",value:access.location||"",attrs:{name:"serviceLocation"}});const accessNote=uiEl("input",{class:"ui-input",value:access.note||"",attrs:{name:"serviceNote"}});
    if(["junction","powerSupply","controller"].includes(kind))editor.append(uiField(strings.electricalProject.access,accessStatus),uiField(strings.electricalProject.accessLocation,accessLocation),uiField(strings.electricalProject.accessNote,accessNote));
    if(existing?.kind==="junction"&&editable)editor.append(uiButton(strings.electricalProject.branch,{attrs:{"data-junction-branch":existing.id},on:{click:()=>showJunctionBranch(existing.id)}}));
    if(existing?.kind==="junction")editor.append(uiButton(strings.routingTerminals.terminalsTitle,{attrs:{"data-routing-terminals-open":existing.id},on:{click:()=>routingTerminalDialog(api,existing.id)}}));
    if(existing)editor.append(uiButton(strings.equipmentConnections.nodeUnit,{on:{click:()=>openEquipmentNodeUnit(api,existing.id)}}));
    if(existing?.ports?.length)editor.append(uiButton(strings.routingTerminals.requiredTitle,{attrs:{"data-routing-required-open":existing.id},on:{click:()=>routingPortSignalsDialog(api,existing.id)}}));
    if(existing?.host?.markId&&routingTraceLinesForMark(getState().project,existing.host.markId).length)editor.append(uiButton(strings.routingTerminals.traceTitle,{attrs:{"data-routing-trace-mark":existing.host.markId},on:{click:()=>routingTraceDialog(api,{markId:existing.host.markId})}}));
    for(const port of existing?.ports || []) editor.append(uiEl("p",{text:words.portKinds[port.kind] || port.label}));
    if(kind==="ledFeed") editor.append(uiEl("p",{text:words.feedEditHint}));
    if(editable && kind!=="ledFeed") {
      editor.append(uiButton(words.pick,{on:{click:()=>{pointPicker=point=>{x.value=point.x;y.value=point.y;pointPicker=null;height.focus();};canvas.focus();}}}),error,submitButton());
      editor.addEventListener("submit",event=>{
        event.preventDefault();if(!editor.reportValidity())return;
        if(!appAllows("editRouting",getState()) || display!=="plan" || getState().project!==initial){error.textContent=words.problems.stale;return;}
        const portKinds=kind==="junction"?["power"]:kind==="powerSupply"?["acInput","dcOutput"]:["dcInput","dcOutput"];
        const node={...existing,label:name.value,kind,schemeId:scheme.value,position:{xMm:numberValue(x),yMm:numberValue(y),zRef:ref.value,offsetMm:numberValue(height)},ports:existing?.ports || portKinds.map(kind=>({label:words.portKinds[kind] || words.systems[kind],kind,signals:[]})),data:{...existing?.data,installation:noteInput.value,[kind==="powerSupply"?"outputVoltageV":"voltageV"]:numberValue(voltage)}};
        if(["junction","powerSupply","controller"].includes(kind)) {
          node.data.serviceAccess={status:accessStatus.value,location:accessLocation.value.trim(),note:accessNote.value.trim()};
          if(kind!=="junction"){node.data.ledConditions={...node.data.ledConditions};if(accessStatus.value==="accessible")node.data.ledConditions.accessible=true;else if(accessStatus.value==="inaccessible")node.data.ledConditions.accessible=false;else delete node.data.ledConditions.accessible;}
        }
        const result=applyRoutingPatch(initial,{put:{routingNodes:[node]}},{expectedStamp:routingInputStamp(initial)});
        if(result.problems.length){error.textContent=result.problems.map(issueText).join(" ");return;}
        form=null;pointPicker=null;
        const id=existing?.id || result.project.routingNodes.at(-1).id;
        if(result.changed)canvasCommit(initial,result.project,words.nodeSaved,{patch:{routingSelection:{kind:"node",id}}});else showProperties();
      });
      if(existing) editor.append(uiButton(strings.electricalProject.deleteNode,{class:"ui-btn ui-btn--danger",on:{click:()=>{commitPatch({remove:{routingNodes:[existing.id]}},words.delete,error);}}}));
    } else for(const input of editor.querySelectorAll("input,select"))input.disabled=true;
    editor.append(uiButton(words.close,{on:{click:cancelForm}}));right.replaceChildren(editor); syncPaneClose();
  }
  function showLedForm(existing=null) {
    const state=getState(),initial=state.project,editable=appAllows("editRouting",state) && display==="plan";
    if(!existing && !editable)return;
    cancelForm(false);revealProperties();
    const editor=uiEl("form",{class:"routing-form",attrs:{"data-routing-led":""}});form=editor;propertyFormKey=existing?"ledSection:"+existing.id:null;
    const marks=initial.marks.filter(m=>m.kind==="line"&&(electricalMarkIsPhysical(initial,m)||m.id===existing?.markId));
    const mark=routingSelectControl([["",words.chooseLed],...marks.map(m=>[m.id,labelOf(initial,m.id)])],existing?.markId || "");mark.name="markId";mark.required=true;
    const start=numberInput(existing?.start?.alongMm ?? 0,"start.alongMm"),end=numberInput(existing?.end?.alongMm,"end.alongMm");start.min="0";end.min=".001";
    const feeds=uiEl("div",{class:"routing-led-feeds"});
    const feedRows=[];let feedNumber=0;
    const feedList=uiEl("div",{class:"routing-led-feed-list"});
    const renderFeeds=()=>{
      for(const [index,row] of feedRows.entries()) {row.up.disabled=!editable||index===0;row.down.disabled=!editable||index===feedRows.length-1;}
      feedList.replaceChildren(...feedRows.map(row=>row.element));
    };
    const addFeed=(node=null)=>{
      const number=++feedNumber,along=numberInput(node?.data?.alongMm,"feeds."+number+".alongMm");along.min="0";along.disabled=!editable;
      const row={id:node?.id,input:along,element:uiEl("fieldset",{class:"routing-led-feed",attrs:{"data-routing-feed":node?.id || "new"}})};
      row.element.append(uiEl("legend",{text:text("routing.ledFeedNumber",{number})}),uiField(words.ledFeedPosition,along));
      const move=delta=>{const index=feedRows.indexOf(row),next=index+delta;if(next<0||next>=feedRows.length)return;feedRows.splice(index,1);feedRows.splice(next,0,row);renderFeeds();along.focus();};
      row.up=uiButton(words.ledFeedUp,{attrs:{"data-feed-up":""},on:{click:()=>move(-1)}});
      row.down=uiButton(words.ledFeedDown,{attrs:{"data-feed-down":""},on:{click:()=>move(1)}});
      const remove=uiButton(words.ledFeedRemove,{attrs:{"data-feed-remove":""},on:{click:()=>{feedRows.splice(feedRows.indexOf(row),1);renderFeeds();}}});remove.disabled=!editable;
      row.element.append(uiEl("div",{class:"routing-led-feed-actions"},[row.up,row.down,remove]));feedRows.push(row);renderFeeds();return row;
    };
    for(const id of existing?.feedNodeIds || []) addFeed((initial.routingNodes || []).find(node=>node.id===id));
    const addFeedButton=uiButton(words.ledFeedAdd,{attrs:{"data-feed-add":""},on:{click:()=>addFeed().input.focus()}});addFeedButton.disabled=!editable;
    feeds.append(feedList,addFeedButton,uiEl("p",{class:"routing-note",text:words.ledFeedIdentity}));
    const mode=routingSelectControl(Object.entries(words.ledModes),existing?.profileSnapshot?.data?.mode || "mono");mode.name="mode";
    const voltage=numberInput(existing?.profileSnapshot?.data?.voltageV,"voltageV",false),cut=numberInput(existing?.profileSnapshot?.data?.cutStepMm,"cutStepMm",false),limit=numberInput(existing?.profileSnapshot?.data?.maxLengthMm,"maxLengthMm",false);
    for(const input of [voltage,cut,limit])input.min=".001";
    const supply=routingSelectControl([["",words.unassigned],...(initial.routingNodes || []).filter(n=>n.kind==="powerSupply").map(n=>[n.id,n.label])],existing?.powerSupplyNodeId || "");supply.name="powerSupplyNodeId";
    const control=routingSelectControl([["",words.noController],...(initial.routingNodes || []).filter(n=>n.kind==="controller").map(n=>[n.id,n.label])],existing?.controllerNodeId || "");control.name="controllerNodeId";
    const equipmentFields=routingLedEquipmentFields(initial,existing,{editable,nodeIds:()=>[supply.value,control.value,...feedRows.map(row=>row.id)].filter(Boolean)});
    supply.addEventListener("change",equipmentFields.refresh);control.addEventListener("change",equipmentFields.refresh);
    const length=uiEl("p"),error=errorNode();
    const hostLength=()=>{const path=mark.value && routingLedHostGeometry(initial,mark.value);length.textContent=path?.lengthMm!=null?text("routing.ledHostLength",{value:new Intl.NumberFormat("ru-RU").format(path.lengthMm)}):words.problems.scale;};mark.addEventListener("change",hostLength);hostLength();
    editor.append(uiEl("h3",{text:words.ledSection}),uiEl("p",{text:words.ledManual}),uiField(words.mark,mark),length,uiField(words.ledStart,start),uiField(words.ledEnd,end),uiEl("div",{class:"ui-field"},[uiEl("span",{class:"ui-field__label",text:words.ledFeeds}),feeds]),uiField(words.ledMode,mode),uiField(words.voltage,voltage),uiField(words.cutStep,cut),uiField(words.maxLength,limit),uiField(words.nodeKinds.powerSupply,supply),uiField(words.nodeKinds.controller,control),equipmentFields.element,error);
    if(existing) for(const issue of data.problems.filter(i=>i.refs.some(r=>r.collection==="routingLedSections" && r.id===existing.id)))editor.append(uiEl("p",{class:"routing-error",text:issueText(issue)}));
    if(editable){editor.append(submitButton());editor.addEventListener("submit",event=>{
      event.preventDefault();if(!editor.reportValidity())return;
      if(!appAllows("editRouting",getState()) || display!=="plan" || getState().project!==initial){error.textContent=words.problems.stale;return;}
      const positions=feedRows.map(row=>numberValue(row.input));
      if(positions.some(n=>!Number.isFinite(n)||n<0)){error.textContent=words.problems.led.feedPosition;feedRows[positions.findIndex(n=>!Number.isFinite(n)||n<0)]?.input.focus();return;}
      const stamp=routingLedHostStamp(initial,mark.value);
      const points=positions.map((alongMm,index)=>{const point=routingLedPoint(initial,mark.value,alongMm);return {id:feedRows[index].id,alongMm,hostGeometryStamp:stamp,position:point.position};});
      if(points.some(p=>!p.position)){error.textContent=words.problems.led.feedPosition;feedRows[points.findIndex(p=>!p.position)]?.input.focus();return;}
      const input={sectionId:existing?.id,markId:mark.value,start:{alongMm:numberValue(start),hostGeometryStamp:stamp},end:{alongMm:numberValue(end),hostGeometryStamp:stamp},feeds:points.map(p=>p.id?p:(({id,...rest})=>rest)(p)),powerSupply:supply.value || null,controller:control.value || null,
        profileSnapshot:{...existing?.profileSnapshot,data:{...existing?.profileSnapshot?.data,mode:mode.value,voltageV:numberValue(voltage),cutStepMm:numberValue(cut),maxLengthMm:numberValue(limit)}},channelMap:existing?.channelMap || [],expectedStamp:routingInputStamp(initial)};
      const result=routingLedEquipmentSave(initial,input,equipmentFields.read());
      if(result.problems.length){error.textContent=result.problems.map(issueText).join(" ");return;}
      form=null;const id=existing?.id || result.project.routingLedSections.at(-1).id;
      if(result.changed)canvasCommit(initial,result.project,words.ledSaved,{patch:{routingSelection:{kind:"ledSection",id}}});else showProperties();
    });}else for(const input of editor.querySelectorAll("input,select,textarea"))input.disabled=true;
    editor.append(uiButton(words.close,{on:{click:()=>{cancelForm(false);setState({routingSelection:null});root.dataset.pane="";canvas.focus();}}}));right.replaceChildren(editor); syncPaneClose();
  }


  function showJunctionForm(cableId,segmentId=null) {
    const state=getState(),initial=state.project,cable=initial.routingCables?.find(c=>c.id===cableId);
    if(!cable||!appAllows("editRouting",state)||display!=="plan")return;
    cancelForm(false);revealProperties();
    const w=strings.electricalProject,geometry=buildRoutingGeometry(initial),editor=uiEl("form",{class:"routing-form",attrs:{"data-routing-junction-form":cableId}});form=editor;
    const rows=cable.walk.map((step,index)=>({step,index,span:geometry.segments.find(s=>s.id===step.segmentId)}));
    const first=rows.find(row=>row.step.segmentId===segmentId)||rows[0];
    const choice=routingSelectControl(rows.map(row=>[String(row.index),words.segment+" "+(row.index+1)+" · "+(Number.isFinite(row.span?.lengthMm)?Math.round(row.span.lengthMm):"—")+" "+words.mm]),String(first?.index??0));choice.name="junctionWalkIndex";
    const along=numberInput(null,"junctionAlongMm");along.min="0.001";
    const name=uiEl("input",{class:"ui-input",value:w.defaultJunction+" "+nextIds(initial,"routingNodes",1).ids[0],attrs:{name:"junctionLabel",required:""}});
    const incoming=numberInput(null,"incomingEndMm");const outgoing=numberInput(null,"outgoingStartMm");incoming.min="0";outgoing.min="0";
    const access=routingSelectControl(Object.entries(w.accessStates),"unknown");access.name="junctionAccess";
    const location=uiEl("input",{class:"ui-input",attrs:{name:"junctionLocation"}});
    const err=errorNode(),preview=uiEl("p",{class:"electrical-project-hint",attrs:{"data-junction-preview":""}});
    const request=()=>({cableId,occurrence:{walkIndex:Number(choice.value),segmentId:rows[Number(choice.value)]?.step.segmentId,alongMm:numberValue(along)},junction:{label:name.value,serviceAccess:{status:access.value,location:location.value.trim(),note:""}},allowance:{incomingEndMm:numberValue(incoming),outgoingStartMm:numberValue(outgoing)}});
    const showPreview=()=>{
      const prepared=routingJunctionPatch(initial,request());
      preview.textContent=prepared.problems.length?"":w.splitParts+": "+prepared.patch.put.routingCables.filter(c=>prepared.cableIds.includes(c.id)).map(c=>c.label).join(" · ");
    };
    const selectSegment=()=>{const length=rows[Number(choice.value)]?.span?.lengthMm;along.value=Number.isFinite(length)?String(Math.round(length/2*1000)/1000):"";if(Number.isFinite(length))along.max=String(length-.001);else along.removeAttribute("max");showPreview();};
    choice.addEventListener("change",selectSegment);selectSegment();
    editor.append(uiEl("h3",{text:w.split}),uiEl("p",{class:"electrical-project-hint",text:w.splitHint}),uiField(w.junctionLabel,name),uiField(w.segment,choice),uiField(w.along,along));
    editor.append(uiButton(words.pick,{on:{click:()=>{
      const row=rows[Number(choice.value)],segment=initial.routingSegments.find(s=>s.id===row?.step.segmentId),node=initial.routingNodes.find(n=>n.id===segment?.fromNodeId);
      if(!node||!row?.span?.points?.length){err.textContent=words.problems.junctionPosition;return;}
      if(state.schemeId!==node.schemeId)setState({schemeId:node.schemeId});
      pointPicker=local=>{
        const origin=schemeAnchorOriginMm(initial,node.schemeId),point={x:local.x+origin.x,y:local.y+origin.y};let best=null,total=0;
        for(let i=1;i<row.span.points.length;i++){
          const a=row.span.points[i-1],b=row.span.points[i],dx=b.x-a.x,dy=b.y-a.y,flat=dx*dx+dy*dy,length=Math.hypot(dx,dy,b.z-a.z);
          if(flat>1e-6){const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/flat)),distance=Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);if(!best||distance<best.distance)best={distance,along:total+t*length};}
          total+=length;
        }
        if(!best){err.textContent=words.problems.junctionPosition;pointPicker=null;return;}
        along.value=String(Math.round((row.step.reverse?total-best.along:best.along)*1000)/1000);pointPicker=null;along.focus();showPreview();
      };canvas.focus();
    }}}));
    editor.append(uiField(w.incomingAllowance,incoming),uiField(w.outgoingAllowance,outgoing),uiField(w.access,access),uiField(w.accessLocation,location),preview,err,submitButton(),uiButton(words.cancel,{on:{click:cancelForm}}));
    editor.addEventListener("input",showPreview);
    editor.addEventListener("submit",event=>{
      event.preventDefault();if(!editor.reportValidity())return;
      if(getState().project!==initial||!appAllows("editRouting",getState())){err.textContent=w.stale;return;}
      const result=splitCableAtJunction(initial,request(),{expectedStamp:routingInputStamp(initial)});
      if(!result.changed){err.textContent=result.problems.map(issueText).join(" ");return;}
      form=null;pointPicker=null;editSelection=null;
      canvasCommit(initial,result.project,w.splitSaved,{patch:{routingSelection:{kind:"node",id:result.junctionId}}});
    });
    right.replaceChildren(editor);syncPaneClose();name.focus();
  }

  function showGroupRoutes(lineId) {
    const project=getState().project,line=project.routingLines?.find(l=>l.id===lineId),group=line?.settings.powerGroup;
    if(!group||!appAllows("editRouting",getState()))return;
    const cables=(project.routingCables||[]).filter(c=>c.status==="connected"&&c.roles.some(r=>r.lineId===lineId));
    const live=new Set(cables.flatMap(c=>[c.from.nodeId,c.to.nodeId]).map(id=>project.routingNodes.find(n=>n.id===id)?.host?.markId).filter(Boolean));
    const missing=group.consumerMarkIds.filter(id=>!live.has(id));
    cancelForm(false);if(display!=="plan")switchDisplay("plan");
    if(!missing.length&&cables.length){showPlanner(cables.map(c=>c.id));return;}
    showForm({existingLineId:lineId,label:group.designation,system:"power",source:line.source.nodeId!=="0"?line.source:{markId:group.sourceMarkId},recipients:missing.map(markId=>({markId})),planAfterCreate:true});
  }
  function showJunctionBranch(nodeId) {
    const project=getState().project,node=project.routingNodes?.find(n=>n.id===nodeId);
    if(!node||!appAllows("editRouting",getState()))return;
    cancelForm(false);if(display!=="plan")switchDisplay("plan");revealProperties();
    const choices=new Map();
    for(const cable of project.routingCables||[])for(const role of cable.roles) {
      const line=project.routingLines?.find(l=>l.id===role.lineId);if(!line||line.topology==="classic")continue;
      const ends=role.coreMap.length?role.coreMap.flatMap(core=>[core.from,core.to]):[cable.from,cable.to];
      for(const end of ends)if(end?.nodeId===nodeId&&end.portId&&node.ports?.some(p=>p.id===end.portId))choices.set(line.id+"/"+end.portId,{line,end});
    }
    const start=choice=>{cancelForm(false);showForm({existingLineId:choice.line.id,label:choice.line.settings.powerGroup?.designation||choice.line.label,system:choice.line.system,source:choice.end,planAfterCreate:true});};
    if(choices.size===1){start([...choices.values()][0]);return;}
    const editor=uiEl("form",{class:"routing-form"});form=editor;
    const select=routingSelectControl([...choices].map(([key,choice])=>[key,choice.line.label+" · "+words.systems[choice.line.system]]),"");
    editor.append(uiEl("h3",{text:strings.electricalProject.branch}),uiField(strings.electricalProject.role,select));
    if(choices.size)editor.append(submitButton());else editor.append(uiEl("p",{class:"routing-error",text:words.problems.plannerConnections}));
    editor.append(uiButton(words.cancel,{on:{click:cancelForm}}));
    editor.addEventListener("submit",event=>{event.preventDefault();const choice=choices.get(select.value);if(choice)start(choice);});
    right.replaceChildren(editor);syncPaneClose();
  }
  function showForm(options = {}) {
    const state = getState();
    if (!appAllows("editRouting", state) || display!=="plan" || form) return;
    const initialProject = state.project;
    const stamp = routingInputStamp(initialProject);
    form = uiEl("form", { class: "routing-form", attrs: { "data-routing-form": "" } });
    const label = uiEl("input", { class: "ui-input", attrs: { name: "label", required: "" } });
    const systemInput = routingSelectControl(ROUTING_SYSTEMS.map(key => [key, words.systems[key]]), "power");
    const statusInput = routingSelectControl([["connected", words.connected], ["reserve", words.reserve]], "connected");
    const topologyInput = routingSelectControl(Object.entries(words.topologies), "star"); topologyInput.name = "topology";
    const error = uiEl("p", { class: "routing-error", attrs: { role: "alert" } });
    const endpoints = [];
    const endpointsHost = uiEl("div", { class: "routing-endpoints" });
    function endpoint(title) {
      const box = uiEl("fieldset", {}, [uiEl("legend", { text: title })]);
      const name = uiEl("input", { class: "ui-input", attrs: { required: "", name: "endpointLabel" } });
      const fields = {};
      for (const key of ["x", "y", "height"]) fields[key] = uiEl("input", { class: "ui-input", type: "number", attrs: { required: "", name: key, step: "any", ...(key === "height" ? { min: "0" } : {}) } });
      const choices = [["", words.manual], ...(state.project.marks || []).filter(mark => mark.schemeId === state.schemeId && electricalMarkIsPhysical(state.project,mark)).map(mark => [mark.id, labelOf(state.project, mark.id)])];
      const select = routingSelectControl(choices, "", event => {
        if (!event.target.value) return;
        const found = routingEndpointFromMark(state.project, event.target.value, 0);
        if (!found) { error.textContent = words.problems.scale; return; }
        fields.x.value = found.position.xMm; fields.y.value = found.position.yMm;
        name.value = labelOf(state.project, event.target.value);
        const height = effectiveMarkPlace(state.project, state.project.marks.find(mark => mark.id === event.target.value)).heightAboveFloor;
        fields.height.value = Number.isFinite(height) ? height : "";
        ref.value = "floor";
        error.textContent = "";
      });
      const ref = routingSelectControl(Object.entries(words.zRefs), "floor");
      const schemeInput = routingSelectControl(schemesInOrder(state.project).map(s => [s.id, s.name]), state.schemeId, event => {
        entry.schemeId = event.target.value; select.replaceChildren(uiEl("option", { value: "", text: words.manual }));
        for (const mark of state.project.marks || []) if (mark.schemeId === entry.schemeId && electricalMarkIsPhysical(state.project,mark)) select.append(uiEl("option", { value: mark.id, text: labelOf(state.project, mark.id) }));
        select.value = "";
      });
      const existing=routingSelectControl([["",words.manual],...(state.project.routingNodes || []).filter(n=>n.position&&(!n.host?.markId||electricalMarkIsPhysical(state.project,n.host.markId))).flatMap(n=>(n.ports || []).map(p=>[n.id+"/"+p.id,routingNodeLabel(state.project,n)+" · "+(words.portKinds[p.kind] || p.label)]))],"");existing.name="existingPort";
      const inputPoint=routingSelectControl([["",strings.mounting.center]],"");
      inputPoint.name="connectionPoint";
      const applyInputPoint=()=>{
        const bound=select.value?routingEndpointFromMark(state.project,select.value,null,{connectionPointId:inputPoint.value||null}):null;
        const locked=!!inputPoint.value;
        for(const control of [...Object.values(fields),ref])control.disabled=locked||!!existing.value;
        if(bound&&locked){fields.x.value=bound.position.xMm;fields.y.value=bound.position.yMm;fields.height.value=bound.position.offsetMm;ref.value="floor";}
      };
      select.addEventListener("change",()=>{
        const mark=state.project.marks.find(m=>m.id===select.value);
        inputPoint.replaceChildren(...[["",strings.mounting.center],...(mark?effectiveMarkGeometry(state.project,mark).connectionPoints.map(c=>[c.id,c.label||"#"+c.id]):[])].map(([value,label])=>uiEl("option",{value,text:label})));
        applyInputPoint();
      });
      inputPoint.addEventListener("change",applyInputPoint);
      const entry = { name, fields, select, ref, box, existing, inputPoint, schemeInput, schemeId: state.schemeId };
      existing.addEventListener("change",()=>{const chosen=!!existing.value;for(const control of [name,...Object.values(fields),select,inputPoint,ref,schemeInput])control.disabled=chosen;applyInputPoint();});
      endpoints.push(entry);
      box.append(uiField(words.existingPort,existing),uiField(words.floor, schemeInput), uiField(words.mark, select),uiField(strings.mounting.connection,inputPoint), uiField(words.label, name), uiField(words.zRef, ref));
      for (const key of ["x", "y", "height"]) box.append(uiField(key === "height" ? words.offset : words[key], fields[key]));
      ref.addEventListener("change", () => { if (ref.value === "absolute") fields.height.removeAttribute("min"); else fields.height.min = "0"; });
      box.append(uiButton(words.pick, { on: { click: () => { pickEndpoint = entry; if (getState().schemeId !== entry.schemeId) setState({ schemeId: entry.schemeId }); error.textContent = words.picking; canvas.focus(); } } }));
      endpointsHost.append(box);
      return entry;
    }
    const sourceEntry=endpoint(words.source);
    const recipientEntry=endpoint(words.recipient);
    const junction = endpoint(words.junction); junction.box.hidden = true;
    const toggleJunction = () => { junction.box.hidden = topologyInput.value !== "tree"; for (const input of junction.box.querySelectorAll("input,select,button")) input.disabled = junction.box.hidden; };
    topologyInput.addEventListener("change", toggleJunction); toggleJunction();
    form.append(uiEl("h3", { text: options.planAfterCreate ? words.plannerSetupTitle : words.newLine }), ...(options.planAfterCreate ? [uiEl("p", {text: words.plannerSetupHint})] : []), uiField(words.label, label), uiField(words.system, systemInput), uiField(words.status, statusInput), uiField(words.topology, topologyInput), uiEl("p", { text: words.localBase }), endpointsHost, uiButton(words.addRecipient, { on: { click: () => endpoint(words.recipient) } }), error);
    const seedEndpoint=(entry,seed)=>{
      if(!seed)return;
      if(seed.nodeId&&seed.portId){entry.existing.value=seed.nodeId+"/"+seed.portId;entry.existing.dispatchEvent(new window.Event("change"));return;}
      const mark=state.project.marks.find(m=>m.id===seed.markId);
      if(mark&&electricalMarkIsPhysical(state.project,mark)){entry.schemeInput.value=mark.schemeId;entry.schemeInput.dispatchEvent(new window.Event("change"));entry.select.value=mark.id;entry.select.dispatchEvent(new window.Event("change"));}
    };
    if(options.label)label.value=options.label;
    if(options.system){systemInput.value=options.system;if(options.existingLineId)systemInput.disabled=true;}
    if(options.source)seedEndpoint(sourceEntry,options.source);
    if(options.recipients?.length){seedEndpoint(recipientEntry,options.recipients[0]);for(const seed of options.recipients.slice(1))seedEndpoint(endpoint(words.recipient),seed);}
    const submit = uiEl("button", { class: "ui-btn ui-btn--primary", type: "submit", text: options.planAfterCreate ? words.plannerSetupCreate : words.save });
    form.append(submit, uiButton(words.cancel, { on: { click: cancelForm } }));
    form.addEventListener("submit", event => {
      event.preventDefault();
      const now = getState();
      if (!appAllows("editRouting", now) || now.project !== initialProject && routingInputStamp(now.project) !== stamp) { error.textContent = words.problems.stale; return; }
      if (!form.reportValidity()) return;
      const entries = endpoints.filter(entry => entry !== junction || topologyInput.value === "tree").map(entry => {
        if(entry.existing.value){const [nodeId,portId]=entry.existing.value.split("/");return {nodeId,portId,isJunction:entry===junction};}
        const position = { xMm: Number(entry.fields.x.value), yMm: Number(entry.fields.y.value), zRef: entry.ref.value, offsetMm: Number(entry.fields.height.value) };
        const bound = entry.select.value ? routingEndpointFromMark(now.project, entry.select.value, position.offsetMm,{connectionPointId:entry.inputPoint.value||null}) : null;
        if(entry.inputPoint.value&&bound)Object.assign(position,bound.position);
        return { label: entry.name.value, schemeId: entry.schemeId, position, ...(bound ? { host: bound.host } : {}), isJunction: entry === junction };
      });
      const result = createRoutingLine(now.project, { ...(options.existingLineId?{existingLineId:options.existingLineId}:{}), label: label.value, system: systemInput.value, status: statusInput.value, source: entries[0], recipients: entries.slice(1).filter(e => !e.isJunction), topology: topologyInput.value, ...(topologyInput.value === "tree" ? { junction: entries.find(e => e.isJunction) } : {}) });
      if (!result.changed) { error.textContent = result.problems.map(issue => text(issue.messageKey, issue.args)).join(" "); return; }
      form = null; pickEndpoint = null; editSelection = null;
      canvasCommit(now.project, result.project, words.create, { patch: { routingSelection: { kind: "cable", id: result.project.routingCables.at(-1).id } } });
      fit();
      if (options.planAfterCreate) {
        const existingIds = new Set((now.project.routingCables || []).map(c => c.id));
        showPlanner(result.project.routingCables.filter(c => !existingIds.has(c.id)).map(c => c.id));
      }
    });
    right.replaceChildren(form); syncPaneClose();
    root.dataset.pane="properties";
    root.classList.remove("is-plan-only");
    if (getState().layout === "desktop") { setPanelHidden("left", false); setPanelHidden("right", false); }
    label.focus();
  }

  function cancelForm(update = true) { stopPlanning(); form = null; propertyFormKey=null; pickEndpoint = null; pointPicker = null; if (update) showProperties(); }

  // Выделение кабеля меняет только подсветку строк, плана и карточки. Полный
  // список — 245 кнопок с фильтрами — на каждый щелчок пересобирать незачем:
  // это давало заметный рывок интерфейса. Строки обновляются на месте.
  function syncRowSelection(selection) {
    if (!rowsEl?.isConnected) return false;
    const selectedId = selection?.kind === "cable" ? String(selection.id) : null;
    for (const button of rowsEl.querySelectorAll("[data-routing-cable]")) {
      const on = selectedId != null && String(button.dataset.routingCable) === selectedId;
      button.classList.toggle("is-on", on);
      button.setAttribute("aria-pressed", String(on));
    }
    return true;
  }

  function render(changed = null) {
    const state = getState();
    if (!state.project || !state.schemeId) return;
    if(propertyFormKey && propertyFormKey!==state.routingSelection?.kind+":"+state.routingSelection?.id)cancelForm(false);
    if (gesture && (gesture.project !== state.project || measuring())) cancelGesture();
    const nextKey = state.project.id + ":" + state.schemeId;
    if (nextKey !== viewKey) { cancelGesture(); if (!pickEndpoint && !pointPicker) cancelForm(false); viewKey = nextKey; view = views.get(viewKey) || view; }
    if (state.screen !== "routing") { nav.panKeyUp(null); cancelGesture(); cancelForm(false); return; }
    if (!appAllows("editRouting", state)) { cancelGesture(); cancelForm(false); }
    root.classList.toggle("is-compact",compact());
    if (state.layout === "desktop") root.classList.toggle("is-plan-only", panelHidden("left") && panelHidden("right"));
    data = refreshView(state.project);
    if (state.routingSelection?.kind !== "cable" || state.routingSelection.id !== highlightedCircuit) highlightedCircuit = null;
    const auto = placementMode === "preview";
    previewBendIssues = routingLayoutShown ? [
      ...routingPreviewBendProblems(state.project, data.geometry, auto),
      ...(auto ? routingPreviewRiserProblems(state.project, data.geometry) : []),
      ...routingPathCrossings(state.project, placementFor(state).paths),
    ] : [];
    issuePlanMarkers = routingIssuePlanMarkers(visibleRoutingIssues(state.project), data.geometry, state.schemeId);
    const selectionOnly = changed && Object.keys(changed).length === 1 && "routingSelection" in changed;
    if (!selectionOnly || !syncRowSelection(state.routingSelection)) showList();
    showProperties();
    if (display === "volume" && appAllows("editRouting", state)) {
      if (!right.querySelector(".routing-edit-notice")) {
        right.querySelector(".routing-pane-head")?.after(uiEl("p", {class:"routing-edit-notice", text:words.needsPlan}));
      }
    } else right.querySelector(".routing-edit-notice")?.remove();
    dock.replaceChildren(uiButton(words.fit, { on: { click: fit } }), uiIconButton("minus", { title: strings.routing.zoomOut, on: { click: () => changeZoom(1 / 1.2) } }), uiIconButton("plus", { title: strings.routing.zoomIn, on: { click: () => changeZoom(1.2) } }), ...(state.layout !== "desktop" ? [uiButton(root.classList.contains("is-plan-only") ? words.panels : words.planOnly, { on: { click: () => { if (getState().layout === "desktop") document.querySelector("#workspace-focus button")?.click(); else root.classList.toggle("is-plan-only"); if(compact())root.dataset.pane=root.classList.contains("is-plan-only")?"":"lines"; render(); } } })] : []));
    if (appAllows("editRouting", state)) dock.append(planButton(words.create, { class: "ui-btn ui-btn--primary", on: { click: showForm } }), planButton(words.plannerTitle, { attrs: { "data-routing-plan": "" }, on: { click: () => showPlanner() } }));
    if (display==="plan" && appAllows("editRouting",state)) {
      dock.append(planButton(words.constraintKinds.forbiddenZone, {attrs:{"data-routing-forbid":""},on:{click:()=>{
        if (measuring()) setState({measuring:false});
        showConstraintForm("forbiddenZone");
        form.querySelector("[data-routing-rectangle]").click();
      }}}));
    }
    dock.prepend(uiButton(words.plan,{attrs:{"data-routing-display":"plan","aria-pressed":String(display==="plan")},on:{click:()=>{if(compact())root.dataset.pane="";switchDisplay("plan");}}}),uiButton("3D",{attrs:{"data-routing-display":"volume","aria-pressed":String(display==="volume")},on:{click:()=>{switchDisplay("volume");fitVolume();}}}));
    dock.append(uiButton(words.layoutMode,{class:"ui-btn"+(routingLayoutShown?" is-on":""),title:words.layoutHint,attrs:{"data-routing-layout-mode":"","aria-pressed":String(routingLayoutShown)},on:{click:()=>{routingLayoutShown=!routingLayoutShown;render();paint();}}}));
    if (routingLayoutShown) {
      const mode = routingSelectControl([["saved",words.placementSaved],["preview",words.placementPreview]],placementMode,
        event => { placementMode = event.target.value; issuePoint = null; render(); paint(); });
      mode.setAttribute("aria-label", words.placementVersion);
      mode.setAttribute("data-routing-version", "");
      dock.append(mode);
    }
    if (appAllows("checkRouting",state)) dock.append(uiButton(words.check,{attrs:{"data-routing-check":""},on:{click:runChecks}}));
    if(display==="volume"){
      const params=volumeParamsRead();
      // «Прозрачные объекты» в кабелях включены постоянно; на поле — только
      // то, что действительно переключает кадр этой панели.
      for(const [flag,label,hint] of [["roofOff",strings.volume.roofOff,strings.volume.roofOffHint]]){
        dock.append(uiButton(label,{class:"ui-btn"+(params[flag]?" is-on":""),title:hint,attrs:{"aria-pressed":String(params[flag]===true),"data-routing-volume-flag":flag},on:{click:()=>{volumeParamsFlag(flag,!volumeParamsRead()[flag]);volumeProject=null;render();paint();}}}));
      }
    }
    if(compact())dock.append(uiButton(words.linesAndSearch,{attrs:{"data-routing-search-open":""},on:{click:()=>{root.classList.remove("is-plan-only");root.dataset.pane="lines";left.querySelector("input[type=search]")?.focus();}}}),uiButton(words.properties,{attrs:{"data-routing-properties-open":""},on:{click:()=>togglePane("properties")}}));
    note.textContent = display==="volume" ? words.volumeHint : notice || (appAllows("editRouting", state) ? words.draft + " " + words.editHint : words.readonly);
    if (!views.has(viewKey) && display==="plan") requestAnimationFrame(fit);
    const scheme = findScheme(state.project, state.schemeId);
    const underlayId = state.routingPlanShown === true ? scheme?.imageId : undefined;
    if (imageKey !== underlayId) {
      imageKey = underlayId;
      image?.close();
      image = null;
      const requested = imageKey;
      if (requested) getImage(requested).then(blob => blob ? createImageBitmap(blob) : null).then(bitmap => { if (imageKey === requested) { image = bitmap; paint(); } else bitmap?.close(); }).catch(() => {});
    }
    paint();
    const selectedNodeIds = new Set(data.selection?.kind === "cable" && data.selected ? [data.selected.from.nodeId, data.selected.to.nodeId] : []);
    if (display === "plan" && !form && appAllows("editRouting", state) && automaticProject !== state.project && data.geometry.problems.some(p => p.code === "hostStale" && p.refs.some(r => r.collection === "routingNodes" && selectedNodeIds.has(r.id)))) {
      automaticProject = state.project; showPlanner([data.selected.id], true);
    }
  }

  function snappedPoint(project, hit, point, free, current = null) {
    const snap = routingEditSnap(project, getState().schemeId, hit, point, view, free);
    if (current) current.snap = snap;
    return snap.point;
  }

  function measurePoint(event, screen) {
    const state = getState();
    const ends = measureEnds("drawing", measureKeyOf(state));
    return routingMeasurePoint(state.project, state.schemeId, screen, view, event, ends);
  }

  function gestureCommand(current, point, free) {
    const project = current.project; const hit = current.hit;
    const raw = { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom };
    const delta = { x: raw.x - current.start.x, y: raw.y - current.start.y };
    let command;
    if (hit.kind === "node") {
      const node = project.routingNodes.find(n => n.id === hit.id);
      const at = snappedPoint(project, hit, { x: node.position.xMm + delta.x, y: node.position.yMm + delta.y }, free, current);
      command = { kind: "movePoint", orthogonal: orthogonalDrag && !free && !current.snap?.corner && node.kind === "waypoint", nodeId: node.id, xMm: at.x, yMm: at.y };
    } else if (hit.kind === "insert") {
      const segment = project.routingSegments.find(s => s.id === hit.id);
      const position = midpointPosition(project, segment);
      const at = snappedPoint(project, hit, raw, free, current);
      command = { kind: "insertBend", segmentId: segment.id, schemeId: getState().schemeId, position: { ...position, xMm: at.x, yMm: at.y } };
    } else {
      const segment = project.routingSegments.find(s => s.id === hit.id); const node = project.routingNodes.find(n => n.id === segment.fromNodeId);
      const at = snappedPoint(project, hit, { x: node.position.xMm + delta.x, y: node.position.yMm + delta.y }, free, current);
      command = { kind: "moveSegment", orthogonal: orthogonalDrag && !free && !current.snap?.corner, segmentId: hit.id, dxMm: at.x - node.position.xMm, dyMm: at.y - node.position.yMm };
    }
    return command;
  }

  function previewGesture(point, free) {
    const current = gesture;
    current.pending = { point, free };
    if (current.scheduled) return;
    current.scheduled = requestAnimationFrame(() => {
      current.scheduled = null;
      if (current !== gesture || current.project !== getState().project) return;
      const { point, free } = current.pending;
      const command = gestureCommand(current, point, free);
      const frame = routingGestureFrame(current.project, command, data.geometry, routingLayoutShown && placementMode);
      current.frame = frame.project ? frame : null;
      notice = frame.project
        ? text("routing.affected", { labels: current.project.routingCables.filter(c => frame.affectedCableIds.includes(c.id)).map(c => c.label).join(", ") })
        : frame.problems.map(issueText).join(" ");
      note.textContent = notice;
      paint();
    });
  }

  canvas.addEventListener("pointerleave", () => hideHoverTip());
  canvas.addEventListener("wheel", event => { hideHoverTip(); if(display==="volume"){
      event.preventDefault();const step=gestureWheel(event,volumeWheelStreak);volumeWheelStreak=step.streak;
      if(step.kind==="pan")volumeSlideBy(step.panX,step.panY);else volumeZoomBy(step.factor);paint();return;
    } if (!gesture) nav.wheel(event, pointOf(event)); else event.preventDefault(); }, { passive: false });
  canvas.addEventListener("pointerdown", event => {
    canvas.focus(); canvas.setPointerCapture(event.pointerId); hideHoverTip();
    const point = pointOf(event);
    if(display==="volume"){volumePointerDown(event,point);return;}
    fingers.set(event.pointerId, point);
    if (fingers.size === 2) { gesture = null; nav.dragEnd(); nav.pinchStart([...fingers.values()]); paint(); return; }
    if (measuring()) {
      nav.dragStart(point, {touch: event.pointerType === "touch"});
      return;
    }
    const state = getState();
    const hit = planItems && hitRoutingPlan(planItems, point, view, { handles: appAllows("editRouting", state) });
    if (hit?.kind === "constraint" && !form && !pointPicker && !event.shiftKey && event.button === 0) {
      const constraint = state.project.routingConstraints?.find(item => item.id === hit.id);
      if (constraint && appAllows("editRouting", state)) showConstraintForm(constraint.kind, constraint);
      return;
    }
    if (!measuring() && !form && !pointPicker && !pickEndpoint && !event.shiftKey && !panHeld && event.button === 0 && appAllows("editRouting", state) && hit && !hit.guide && (hit.kind !== "segment" || (hit.selected && !routingLabelAt(point)))) {
      editSelection = hit.kind === "insert" ? { kind: "segment", id: hit.id } : { kind: hit.kind, id: hit.id };
      gesture = { project: state.project, hit, start: { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom }, screenStart: point };
      showProperties(); paint();
      if (hit.kind === "insert") previewGesture(point, gestureMeasureFree(event));
      return;
    }
    nav.dragStart(point, { touch: event.pointerType === "touch" });
  });
  canvas.addEventListener("pointermove", event => {
    if(display==="volume"){volumePointerMove(event,pointOf(event));hideHoverTip();return;}
    if (measuring() && fingers.size < 2 && measureAim("drawing", measureKeyOf(getState()), measurePoint(event, pointOf(event)))) paint();
    if (pointPicker?.first && !event.buttons) {
      hideHoverTip();
      pointPicker.cursor=snappedPoint(getState().project,{kind:"pick"},drawingUnitBridge(view).toMm(pointOf(event)),gestureMeasureFree(event));
      if (!pointPicker.pending) pointPicker.pending=requestAnimationFrame(()=>{
        if (pointPicker) pointPicker.pending=null;
        paint();
      });
      return;
    }
    if (!fingers.has(event.pointerId)) {
      if (!measuring() && display === "plan" && event.pointerType !== "touch" && !event.buttons && !gesture) showHoverTip(pointOf(event));
      else hideHoverTip();
      return;
    }
    hideHoverTip();
    const point = pointOf(event); fingers.set(event.pointerId, point);
    if (fingers.size > 1) nav.pinchMove([...fingers.values()]);
    else if (gesture) previewGesture(point, gestureMeasureFree(event));
    else nav.dragMove(point);
  });
  canvas.addEventListener("pointerup", event => {
    if(display==="volume"){volumePointerUp(event);return;}
    if (!fingers.has(event.pointerId)) return;
    const point = pointOf(event); const pinched = nav.pinching(); const moved = nav.dragEnd();
    fingers.delete(event.pointerId); nav.pinchEnd();
    if (gesture) {
      const finished = gesture; gesture = null;
      if (finished.project !== getState().project) { notice = words.problems.stale; paint(); return; }
      const moved = Math.hypot(point.x - finished.screenStart.x, point.y - finished.screenStart.y) > 3;
      if (moved || finished.hit.kind === "insert") {
        // Последнее событие движения могло ещё не попасть в кадр.
        const command = gestureCommand(finished, point, gestureMeasureFree(event));
        const result = routingEditPatch(finished.project, command);
        notice = result.problems.map(issueText).join(" ");
        note.textContent = notice;
        if (result.candidate?.changed) {
          editSelection = result.selection || editSelection;
          canvasCommit(finished.project, result.candidate.project, words.moved);
        }
      }
      showProperties(); paint(); return;
    }
    if (pinched) { fingers.clear(); return; }
    if (moved) return;
    if (measuring()) {
      if (event.button === 0 && !panHeld && !event.shiftKey) {
        measureAdd("drawing", measureKeyOf(getState()), measurePoint(event, point));
        paint();
      }
      return;
    }
    const mm = snappedPoint(getState().project, { kind: "pick" }, { x: (point.x - view.offsetX) / view.zoom, y: (point.y - view.offsetY) / view.zoom }, gestureMeasureFree(event));
    if (!form && !pointPicker && !pickEndpoint && !event.shiftKey && !panHeld && event.button === 0) {
      const icon = routingNearestIcon(markIcons, point);
      if (icon) { showSelection({ kind:"mark", id:icon.markIds[0] }); return; }
    }
    if(!form && !pointPicker && !pickEndpoint){const node=data.nodes.find(n=>n.schemeId===getState().schemeId && ["junction","powerSupply","controller","ledFeed"].includes(n.kind) && Math.hypot((n.position.xMm-mm.x)*view.zoom,(n.position.yMm-mm.y)*view.zoom)<13);if(node){setState({routingSelection:{kind:"node",id:node.id}});return;}}
    if (pointPicker) { if (event.button===0 && !event.shiftKey && !panHeld) pointPicker(mm); paint(); return; }
    if (pickEndpoint) {
      pickEndpoint.fields.x.value = mm.x; pickEndpoint.fields.y.value = mm.y;
      pickEndpoint.select.value = ""; pickEndpoint.fields.height.focus(); pickEndpoint = null; return;
    }
    const hit = planItems && hitRoutingPlan(planItems, point, view, { handles: appAllows("editRouting", getState()) });
    const label = !hit || hit.kind === "segment" ? routingLabelAt(point) : null;
    if (label?.kind === "node") setState({ routingSelection: { kind: "node", id: label.key.slice(5) } });
    else if (label?.kind === "mark" && label.markIds?.length) showSelection({ kind: "mark", id: label.markIds[0] });
    else if (hit?.kind === "segment") { editSelection = hit.guide ? null : { kind: "segment", id: hit.id }; setState({ routingSelection: { kind: "cable", id: hit.cableIds.includes(getState().routingSelection?.id) ? getState().routingSelection.id : hit.cableIds[0] } }); }
    else if (!hit) { editSelection = null; issuePoint = null; issueScheme = null; setState({ routingSelection: null }); }
  });
  function routingLabelAt(point) {
    return routingNearestIcon(markIcons, point) || routingLabelHit(labelItems, point);
  }
  canvas.addEventListener("dblclick", event => {
    if (measuring() || !appAllows("editRouting", getState()) || form || display!=="plan") return;
    const point = pointOf(event);
    if (routingNearestIcon(markIcons, point)) return;
    const hit = planItems && hitRoutingPlan(planItems, point, view);
    if (hit?.kind === "segment" && hit.cableIds?.length) {
      const state = getState();
      const cableId = hit.cableIds.includes(state.routingSelection?.id) ? state.routingSelection.id : hit.cableIds[0];
      routeEditCableId = cableId;
      if (state.routingSelection?.id !== cableId) setState({ routingSelection: { kind: "cable", id: cableId } });
      revealProperties();
      showProperties(); paint();
      return;
    }
    if (hit?.kind === "node") { const error = errorNode(); right.append(error); applyEdit({ kind: "removeBend", nodeId: hit.id }, error); return; }
    const label = routingLabelAt(point);
    if (label?.kind === "mark" && label.markIds?.length) { routingTraceDialog(api, { markId: label.markIds[0] }); return; }
    if (label?.kind === "node") {
      const node = getState().project.routingNodes?.find(row => row.id === label.key.slice(5));
      if (node) showNodeForm(node.kind, node);
    }
  });
  canvas.addEventListener("pointercancel", () => { stopVolumeNavigation(); cancelGesture(); fingers.clear(); nav.dragEnd(); nav.pinchEnd(); });
  canvas.addEventListener("lostpointercapture", event => { if(display==="volume")volumePointerUp(event); else if (fingers.has(event.pointerId)) cancelGesture(); });
  right.addEventListener("submit",event=>{if(display!=="plan"){event.preventDefault();event.stopImmediatePropagation();}},true);
  host.addEventListener("keydown", event => {
    if (getState().screen !== "routing" || uiDialogDepth()) return;
    if (event.key === "Escape") { setState({measuring:false});measureDrop("drawing");stopVolumeNavigation(); cancelGesture(); pointPicker = null; pickEndpoint = null; cancelForm(); root.dataset.pane="";canvas.focus(); notice = ""; note.textContent = words.editHint; event.preventDefault(); event.stopPropagation(); return; }
    if(display==="volume"){volumeKeyDown(event);return;}
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && gesture) { cancelGesture(); event.preventDefault(); event.stopPropagation(); return; }
    if (uiTypingTarget(event.target) || uiFieldTarget(event.target)) return;
    if (event.code === "Space" || event.key === "Shift") { panHeld = true; event.preventDefault(); }
    if (!measuring() && (event.key === "Delete" || event.key === "Backspace") && editSelection?.kind === "node" && appAllows("editRouting", getState())) { const error = errorNode(); right.append(error); applyEdit({ kind: "removeBend", nodeId: editSelection.id }, error); event.preventDefault(); }
    if (nav.panKeyDown(event.code) || nav.zoomKey(event)) event.preventDefault();
  });
  host.addEventListener("keyup", event => { if (event.code === "Space" || event.key === "Shift") panHeld = false; nav.panKeyUp(event.code); });
  window.addEventListener("keyup",event=>{volumeKeys.delete(event.code);});
  window.addEventListener("blur", () => { stopVolumeNavigation(); panHeld = false; nav.panKeyUp(null); cancelGesture(); });
  compactMedia.addEventListener("change",()=>render());
  new ResizeObserver(() => { cancelGesture(); paint(); }).observe(middle);
  const panelSizes = new ResizeObserver(() => paint());
  for (const panel of [hint, legend, dock, left, right]) panelSizes.observe(panel);
  document.fonts?.addEventListener("loadingdone", () => { labelCache.reset(); paint(); });
  new ResizeObserver(() => { root.style.setProperty("--routing-dock-height",dock.getBoundingClientRect().height+"px"); }).observe(dock);
  new MutationObserver(() => { if (getState().screen === "routing") render(); }).observe(document.getElementById("app"), { attributes: true, attributeFilter: ["class"] });
  simWatch(()=>{if(getState().screen==="routing" && display==="volume")paint();});
  volumeParamsWatch(()=>{volumeProject=null;if(getState().screen==="routing" && display==="volume")paint();});
  routingWorkspaceChecks.subscribe(project => {
    if (getState().project === project && !checksPending && getState().screen === "routing") render();
  });
  document.addEventListener("routing-issue",event=>{if(getState().screen==="routing")focusIssue(event.detail);});
  subscribe((state, changed) => { if ("project" in changed || "screen" in changed || "schemeId" in changed) stopVolumeNavigation(); if (["project", "screen", "schemeId", "routingSelection", "layout", "measuring", "routingPlanShown", "drawingShown", "markLabelsShown"].some(key => key in changed)) render(changed); });
  render();
}

registerPanel(PANEL_IDS.screenRouting, mountRouting);
