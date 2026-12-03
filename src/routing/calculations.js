import { buildRoutingGeometry, routingCablePath, routingLedGeometry } from "./geometry.js";
import { routingInputStamp, routingIssue } from "./model.js";

export const ROUTING_ALLOWANCE_FIELDS = Object.freeze(["startAllowanceMm", "endAllowanceMm", "otherInstalledAllowanceMm", "purchasePercent"]);
function frozenCopy(value) {
  const copied=structuredClone(value);
  const freeze=item=>{if(item&&typeof item==="object"){Object.values(item).forEach(freeze);Object.freeze(item);}return item;};
  return freeze(copied);
}
function quantityIssue(collection,id,field,code="quantityInput") {
  return {...routingIssue(code,field,[{collection,id}]),severity:"incomplete",key:`routing:${code}:${collection}:${id}:${field}`};
}
function allowanceFor(project,cable) {
  return Object.fromEntries(ROUTING_ALLOWANCE_FIELDS.map(field=>{
    const own=Object.hasOwn(cable.allowance || {},field),value=own?cable.allowance[field]:project.routingSettings?.[field];
    return [field,{value:value==null?null:value,source:own?"cable":"project"}];
  }));
}

function calculationLoad(project,line) {
  const source=line.settings?.loadSource || "equipment",entries=[],missing=[];
  const connected=(project.routingCables||[]).filter(c=>c.status==="connected"&&c.roles.some(r=>r.lineId===line.id));
  if(!connected.length)return {source,entries,missing,inactiveReason:"noConnectedCable"};
  if(source==="circuitOverride") {
    const snapshot=line.settings?.loadOverrideSnapshot;
    if(snapshot?.family==="load")entries.push({snapshot:structuredClone(snapshot),quantity:1,nodeId:null,equipmentId:snapshot.equipmentId||null});
    else missing.push("loadOverrideSnapshot");
  } else if(source==="equipment") {
    const live=new Set(connected.flatMap(c=>[c.from.nodeId,c.to.nodeId]));
    const seen=new Set();
    for(const member of line.members||[]) {
      if(!live.has(member.nodeId))continue;
      const node=project.routingNodes?.find(n=>n.id===member.nodeId),key=node?.host?.markId&&node.host.markId!=="0"?"mark:"+node.host.markId:"node:"+member.nodeId;
      if(seen.has(key))continue;seen.add(key);
      const snapshot=node?.data?.loadSnapshot;
      if(snapshot?.family==="load")entries.push({nodeId:node.id,equipmentId:node.data?.equipmentId||snapshot.equipmentId||null,quantity:node.data?.loadQuantity??1,snapshot:structuredClone(snapshot)});
      else missing.push("nodes."+member.nodeId+".loadSnapshot");
    }
  } else missing.push("loadSource");
  return {source,entries,missing};
}

// Отдельный неизменяемый вход: только назначенные паспорта и физическая модель.
// Библиотечная редакция и состояние имитации не переписывают расчёт.
export function buildCalculationInput(project,selection={}) {
  const chosen=selection || {},geometry=buildRoutingGeometry(project),problems=[];
  const selected=c=>(!chosen.cableIds?.length||chosen.cableIds.includes(c.id))&&(!chosen.lineIds?.length||c.roles.some(r=>chosen.lineIds.includes(r.lineId)));
  const cables=(project.routingCables||[]).filter(selected).map(cable=>{
    const path=routingCablePath(project,cable.id,geometry);problems.push(...path.problems);
    return {...structuredClone(cable),routeMm:path.lengthMm,path:structuredClone(path),allowanceResolved:allowanceFor(project,cable)};
  });
  const lineIds=new Set(cables.flatMap(c=>c.roles.map(r=>r.lineId)));
  const lines=(project.routingLines||[]).filter(line=>!chosen.cableIds?.length&&!chosen.lineIds?.length||lineIds.has(line.id)||chosen.lineIds?.includes(line.id)).map(line=>({...structuredClone(line),load:calculationLoad(project,line)}));
  const input={version:1,selection:structuredClone(chosen),cables,lines,nodes:structuredClone(project.routingNodes||[]),segments:structuredClone(project.routingSegments||[]),
    sections:(project.routingLedSections||[]).map(section=>({...structuredClone(section),geometry:routingLedGeometry(project,section.id,geometry)})),settings:structuredClone(project.routingSettings||{}),geometryProblems:problems};
  const stamp=routingInputStamp(input);
  return {input:frozenCopy(input),problems:structuredClone(problems),stamp};
}

export function calculateCableQuantities(input) {
  const issues=[...(input?.geometryProblems||[])];
  const cables=(input?.cables||[]).map(cable=>{
    const missing=[];
    const value=field=>{
      const n=cable.allowanceResolved?.[field]?.value;
      if(!Number.isFinite(n)||n<0){missing.push(field);return null;}return n;
    };
    const start=value("startAllowanceMm");const end=value("endAllowanceMm");const other=value("otherInstalledAllowanceMm");const percent=value("purchasePercent");
    const routeM=Number.isFinite(cable.routeMm)&&cable.routeMm>=0?cable.routeMm/1000:null;
    if(routeM===null)missing.push("routeMm");
    const installedM=routeM!==null&&[start,end,other].every(n=>n!==null)?routeM+(start+end+other)/1000:null;
    const purchaseExtraM=installedM!==null&&percent!==null?installedM*percent/100:null;
    const purchaseM=purchaseExtraM!==null?installedM+purchaseExtraM:null;
    const profile=cable.profileSnapshot;
    if(!profile||profile.family!=="cable"||!profile.data?.execution||!profile.data?.material||!Array.isArray(profile.data.cores)||!profile.data.cores.length||profile.data.cores.some(core=>!Number.isFinite(core.sectionMm2)||core.sectionMm2<=0))missing.push("profileSnapshot");
    issues.push(...missing.map(field=>quantityIssue("routingCables",cable.id,field)));
    return {cableId:cable.id,label:cable.label,status:cable.status,profileSnapshot:profile?structuredClone(profile):null,routeM,startAllowanceM:start===null?null:start/1000,endAllowanceM:end===null?null:end/1000,otherInstalledAllowanceM:other===null?null:other/1000,
      installedM,electricalM:installedM,purchasePercent:percent,purchaseExtraM,purchaseM,allowanceSources:structuredClone(cable.allowanceResolved||{}),missing};
  });
  const groups=new Map();
  for(const cable of cables){
    const specified=!cable.missing.includes("profileSnapshot");
    const key=specified?routingInputStamp(cable.profileSnapshot.data):"unassigned:"+cable.cableId;
    let group=groups.get(key);
    if(!group){group={key,profileSnapshot:cable.profileSnapshot,cableIds:[],reserveCableIds:[],installedM:0,purchaseExtraM:0,purchaseM:0,missing:[]};groups.set(key,group);}
    group.cableIds.push(cable.cableId);if(cable.status==="reserve")group.reserveCableIds.push(cable.cableId);
    for(const field of ["installedM","purchaseExtraM","purchaseM"])group[field]=group[field]===null||cable[field]===null?null:group[field]+cable[field];
    group.missing.push(...cable.missing.map(field=>({cableId:cable.cableId,field})));
  }
  return {status:issues.length?"partial":"complete",cables,procurement:[...groups.values()],issues,inputStamp:routingInputStamp(input),methodVersion:"quantities-1.0.0",electricalChecked:false};
}
