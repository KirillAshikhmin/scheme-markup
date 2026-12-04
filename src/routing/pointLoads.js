import {routingInputStamp} from "./model.js";
import {electricalMarkIsPhysical} from "../model.js";
import {ELECTRICAL_LOAD_FIELDS} from "./electricalData.js";
export function electricalControlProblems(project,mark,line=null) {
  const data=mark?.electrical||{},ids=Array.isArray(data.controlledMarkIds)?data.controlledMarkIds:[];
  const state=data.controlledLoadState||(ids.length?"linked":data.role==="control"?"unknown":"none"),problems=[];
  if(state==="unknown"||state==="linked"&&!ids.length)problems.push("controlledLoadUnknown");
  if(state==="none"&&ids.length)problems.push("controlledStateConflict");
  for(const id of ids) {
    if(!electricalMarkIsPhysical(project,id))problems.push("controlledLoadMissing");
    else if(line?.settings?.powerGroup&&!line.settings.powerGroup.consumerMarkIds.includes(id))problems.push("controlledGroupMissing");
  }
  return [...new Set(problems)];
}
export function electricalCurrentConflict(data,network=data?.network) {
  return data?.currentKind==="dc"&&["singlePhaseAC","balancedThreePhaseAC"].includes(network)||data?.currentKind==="ac"&&network==="dc";
}
export function electricalLegacyNodeLoad(project,node,line=null) {
  const mark=project.marks?.find(m=>m.id===node?.host?.markId),data=mark?.electrical;
  const missing=electricalControlProblems(project,mark,line).map(code=>"electrical."+code);
  if(mark&&!electricalMarkIsPhysical(project,mark))return {snapshot:null,origin:"virtual",missing:["electrical.nature"]};
  const hosts=mark?(project.routingNodes||[]).filter(item=>item.host?.markId===mark.id):[];
  if(node&&!hosts.some(item=>item===node||item.id&&item.id===node.id))hosts.push(node);
  const passports=hosts.filter(item=>item.data?.loadSnapshot?.family==="load");
  const distinct=new Set(passports.map(item=>routingInputStamp({snapshot:item.data.loadSnapshot,quantity:item.data.loadQuantity??1})));
  if(distinct.size>1)return {snapshot:null,origin:"passport",ambiguous:true,quantity:null,missing:[...missing,"electrical.loadAmbiguous"]};
  const assigned=passports[0];
  if(assigned) {
    if(electricalCurrentConflict(data,assigned.data.loadSnapshot.data?.network))missing.push("electrical.currentKind");
    return {snapshot:assigned.data.loadSnapshot,origin:"passport",quantity:assigned.data.loadQuantity??1,equipmentId:assigned.data.equipmentId||null,missing};
  }
  const quantities=new Set(hosts.filter(item=>item.data?.loadQuantity!=null).map(item=>item.data.loadQuantity));
  if(quantities.size>1)return {snapshot:null,origin:"mark",ambiguous:true,quantity:null,missing:[...missing,"electrical.loadAmbiguous"]};
  const quantity=quantities.size?[...quantities][0]:1;
  if(!data)return {snapshot:null,origin:null,quantity,missing};
  const own={...data};
  if(data.powerBasis==="design")own.powerW=data.designPowerW;
  else if(!data.powerBasis&&data.designPowerW!=null){delete own.powerW;missing.push("electrical.powerBasis");}
  if(electricalCurrentConflict(data))missing.push("electrical.currentKind");
  const snapshot={family:"load",data:Object.fromEntries(ELECTRICAL_LOAD_FIELDS.filter(k=>own[k]!=null).map(k=>[k,own[k]])),source:{document:data.source||data.sourceUrl||"",url:data.sourceUrl||"",status:data.status||"draft",kind:"mark"}};
  return {snapshot,origin:"mark",quantity,missing};
}
