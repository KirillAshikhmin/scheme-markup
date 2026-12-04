import {electricalMarkIsPhysical} from "./model.js";
import {electricalLegacyNodeLoad} from "./routing/pointLoads.js";
import {electricalInputPower} from "./routing/loadValues.js";
import {equipmentUnitLoad,equipmentInputLoadRows} from "./equipmentConnections.js";
import {buildRoutingGeometry,routingLedGeometry} from "./routing/geometry.js";
import {routingRuleSet} from "./routing/rules.js";
import {ledSectionLoad} from "./routing/ledLoad.js";

/** Explicit physical ownership only; model names and simulated functions are not ownership. */
export function equipmentNodeOwners(project,node) {
 const units=project.equipmentUnits||[];
 const direct=[...(node?.data?.equipmentUnitId!=null?[node.data.equipmentUnitId]:[]),...units.filter(unit=>node?.id&&unit.location?.routingNodeId===node.id).map(unit=>unit.id)];
 const explicit=[...new Set(direct)];
 if(explicit.length)return {unitIds:explicit,ambiguous:explicit.length!==1||!units.some(unit=>unit.id===explicit[0])};
 const markId=node?.host?.markId;
 if(!markId)return {unitIds:[],ambiguous:false};
 const ids=[...new Set([...units.filter(unit=>unit.location?.markId===markId).map(unit=>unit.id),...(project.placements||[]).filter(row=>row.markId===markId&&row.unitId!=null).map(row=>row.unitId)])];
 return {unitIds:ids,ambiguous:ids.some(id=>!units.some(unit=>unit.id===id))};
}
function equipmentLoadUnknown(node,field) {
 return {key:"node:"+(node?.id||node?.host?.markId||"0"),snapshot:null,quantity:null,powerW:null,origin:"equipment",missing:[field],ambiguous:true,nodeId:node?.id||null,markId:node?.host?.markId||null,coveredTargets:[],problems:[]};
}
function equipmentLoadLegacy(project,node,line) {
 const row=electricalLegacyNodeLoad(project,node,line);
 const quantity=Object.hasOwn(row,"quantity")?row.quantity:1;
 const powerW=row.missing?.some(field=>field.endsWith("currentKind")||field.endsWith("powerBasis"))?null:electricalInputPower(row.snapshot,quantity);
 return {...row,quantity,powerW,key:node?.host?.markId?"marks:"+node.host.markId:"node:"+node?.id,nodeId:node?.id||null,markId:node?.host?.markId||null,coveredTargets:[]};
}
/** Shared adapters for the unit reader, QF, cable calculations and the equipment UI. */
export function equipmentLoadContext(project,line=null) {
 let geometry;
 const activeTargets=new Set();
 const context={isPhysicalMark:electricalMarkIsPhysical,standard:true,readNodeLoad:(p,node)=>electricalLegacyNodeLoad(p,node,line)};
 context.readTargetLoad=(p,target)=>{
  if(target.kind==="markPort") {
   const node=p.routingNodes?.find(row=>row.id===target.nodeId);
   if(!node||node.host?.markId!==target.markId||!node.ports?.some(port=>port.id===target.portId))return equipmentLoadUnknown(node,"target.port");
   const owners=equipmentNodeOwners(p,node);
   if(owners.ambiguous||owners.unitIds.length>1)return equipmentLoadUnknown(node,"target.unitOwner");
   if(!owners.unitIds.length)return equipmentLoadLegacy(p,node,line);
   const unitId=owners.unitIds[0];
   if(activeTargets.has(unitId))return equipmentLoadUnknown(node,"target.conversionCycle");
   activeTargets.add(unitId);
   try{return equipmentUnitLoad(p,unitId,context);}finally{activeTargets.delete(unitId);}
  }
  if(target.kind==="ledChannel") {
   const section=p.routingLedSections?.find(row=>row.id===target.ledSectionId);
   if(!section)return {snapshot:null,powerW:null,missing:["target.ledSectionId"],ambiguous:false};
   geometry ||= buildRoutingGeometry(p);
   const shape=routingLedGeometry(p,section.id,geometry),checks=[],assumptions=[];
   const nominal=ledSectionLoad({...section,geometry:shape},routingRuleSet(),checks,assumptions);
   const channel=nominal.out.channels.find(row=>row.label===target.channel);
   const missing=[...shape.problems.map(row=>"geometry."+row.code),...checks.filter(row=>row.status!=="pass").flatMap(row=>row.missing||[row.reason]),...(!channel?["target.channel"]:[])];
   const powerW=shape.problems.length?null:channel?.powerW??null;
   const data={inputKind:"activeInput",network:"dc",supplyKind:"CV",voltageV:nominal.out.voltageV,powerW,simultaneity:1};
   return {key:"ledChannel:"+section.id+":"+target.channel,snapshot:{family:"load",data,source:section.profileSnapshot?.source},powerW,missing,ambiguous:false};
  }
  return {snapshot:null,powerW:null,missing:["target.kind"],ambiguous:false};
 };
 return context;
}
/** Retain graphical consumers, but sum each physical input once. */
export function equipmentLoadRows(project,nodes,line=null) {
 const legacy=new Map();
 const unitNodes=new Map();
 const unknown=[];
 for(const node of nodes) {
  const owners=equipmentNodeOwners(project,node);
  if(owners.ambiguous){unknown.push(equipmentLoadUnknown(node,"equipment.unitOwner"));continue;}
  if(owners.unitIds.length)for(const id of owners.unitIds){const refs=unitNodes.get(id)||[];refs.push(node);unitNodes.set(id,refs);}
  else {const row=equipmentLoadLegacy(project,node,line);if(!legacy.has(row.key))legacy.set(row.key,row);}
 }
 const input=unitNodes.size?equipmentInputLoadRows(project,{unitIds:[...unitNodes.keys()]},equipmentLoadContext(project,line)):{rows:[],coveredTargets:[],problems:[],ambiguous:false};
 const coveredKeys=new Set(input.ambiguous?[]:input.coveredTargets.map(row=>row.key));
 const rows=[...input.rows.map(row=>({...row,origin:"equipment",nodeId:unitNodes.get(row.unitId)?.find(node=>node.id)?.id||null,markIds:[...new Set((unitNodes.get(row.unitId)||[]).map(node=>node.host?.markId).filter(Boolean))]})),...[...legacy.values()].filter(row=>!coveredKeys.has(row.key)),...unknown];
 return {rows,coveredTargets:input.coveredTargets,problems:input.problems,knownPowerW:rows.reduce((sum,row)=>sum+(Number.isFinite(row.powerW)?row.powerW:0),0),unknownCount:rows.filter(row=>!Number.isFinite(row.powerW)).length};
}
export function equipmentNodeLoad(project,node,line=null) {
 const result=equipmentLoadRows(project,[node],line);
 if(result.rows.length===1)return result.rows[0];
 return {...equipmentLoadUnknown(node,"equipment.multipleInputs"),powerW:result.unknownCount?null:result.knownPowerW,loadRows:result.rows};
}
/** A mark can have several technical nodes. Explicit line members scope its inputs. */
export function equipmentMarkNodes(project,markId,line=null) {
 const all=(project.routingNodes||[]).filter(node=>node.host?.markId===markId);
 const memberIds=new Set((line?.members||[]).map(end=>end.nodeId));
 const assigned=all.filter(node=>memberIds.has(node.id));
 const candidates=assigned.length?assigned:all.length?all:[{host:{markId}}];
 const owned=candidates.filter(node=>equipmentNodeOwners(project,node).unitIds.length>0);
 return owned.length?owned:candidates;
}
export function equipmentMarkLoad(project,markId,line=null) {
 const nodes=equipmentMarkNodes(project,markId,line);
 const result=equipmentLoadRows(project,nodes,line);
 if(result.rows.length===1)return result.rows[0];
 return {...equipmentLoadUnknown({host:{markId}},"equipment.multipleInputs"),powerW:result.unknownCount?null:result.knownPowerW,loadRows:result.rows};
}
