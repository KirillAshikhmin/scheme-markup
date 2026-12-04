import {effectiveMarkGeometry,effectiveMarkPath,electricalMarkIsPhysical,findRoom,labelOf,blockLabelOf,listedMarks} from "./model.js";
import {electricalPointRow} from "./routing/electricalProject.js";
// Read-only document membership; a mixed point belongs to every declared system.
export function documentationSystems(project,mark) {
 if(!electricalMarkIsPhysical(project,mark))return [];
 const systems=new Set(mark.electrical?.protocols||[]);
 if(["singlePhaseAC","balancedThreePhaseAC","dc"].includes(mark.electrical?.network))systems.add("power");
 const nodeIds=new Set((project.routingNodes||[]).filter(n=>n.host?.markId===mark.id||project.equipmentUnits?.some(u=>u.id===n.data?.equipmentUnitId&&u.location?.markId===mark.id)).map(n=>n.id));
 for(const line of project.routingLines||[]){
  const group=line.settings?.powerGroup;
  if(group&&(group.sourceMarkId===mark.id||group.consumerMarkIds?.includes(mark.id)))systems.add("power");
  if(nodeIds.has(line.source?.nodeId)||line.members?.some(e=>nodeIds.has(e.nodeId)))systems.add(line.system);
 }
 for(const cable of project.routingCables||[])if(nodeIds.has(cable.from?.nodeId)||nodeIds.has(cable.to?.nodeId)){
  for(const role of cable.roles||[]){const line=project.routingLines?.find(l=>l.id===role.lineId);if(line)systems.add(line.system);}
 }
 return [...systems];
}
export function documentationMembership(project,mark) {
 const systems=documentationSystems(project,mark);
 return {power:systems.some(s=>["power","ledDc"].includes(s)),lowCurrent:systems.some(s=>["signal","dali","modbusRtu","knx","ethernet"].includes(s))};
}
export function documentationSheetStats(project,markIds=null) {
 const out={power:0,lowCurrent:0,unknown:0};
 for(const mark of project.marks||[])if(mark.kind!=="comment"&&electricalMarkIsPhysical(project,mark)&&(!markIds||markIds.has(mark.id))){
  const member=documentationMembership(project,mark);
  if(member.power)out.power++;if(member.lowCurrent)out.lowCurrent++;if(!member.power&&!member.lowCurrent)out.unknown++;
 }
 return out;
}
export function documentationSheetFilter(project,filter,kind="all") {
 if(!["power","lowCurrent"].includes(kind))return filter||{};
 const markIds=new Set((project.marks||[]).filter(m=>(!(filter?.markIds instanceof Set)||filter.markIds.has(m.id))&&documentationMembership(project,m)[kind]).map(m=>m.id));
 return {...filter,markIds};
}
export function documentationRows(project,markIds=null) {
 return listedMarks(project.marks||[]).filter(m=>m.kind!=="comment"&&electricalMarkIsPhysical(project,m)&&(!markIds||markIds.has(m.id))).map(mark=>{
  const geometry=effectiveMarkGeometry(project,mark);
  const groups=(project.routingLines||[]).filter(l=>l.settings?.powerGroup?.consumerMarkIds?.includes(mark.id)).map(l=>l.settings.powerGroup.designation);
  return {markId:mark.id,label:labelOf(project,mark.id),schemeId:mark.schemeId,room:findRoom(project,mark.roomId)?.name||"",group:mark.groupId?blockLabelOf(project,mark.groupId):"",
   electrical:electricalPointRow(project,mark.id),geometry,qf:[...new Set(groups)],systems:documentationSystems(project,mark),
   pointCount:mark.kind==="line"?null:Math.max(1,mark.points?.length||0),lengthMm:mark.kind==="line"?effectiveMarkPath(project,mark).lengthMm:null,kind:mark.kind};
 });
}
