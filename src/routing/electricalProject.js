import { routingInputStamp, routingPowerGroupValid, routingServiceAccessValid } from "./model.js";
import { electricalMarkIsPhysical } from "../model.js";
import { electricalMarkData, ELECTRICAL_PROTOCOLS, ELECTRICAL_LOAD_FIELDS, electricalText, projectElectricalRef, electricalIssue } from "./electricalData.js";
export { electricalMarkData, electricalMarkIsPhysical, ELECTRICAL_PROTOCOLS, ELECTRICAL_LOAD_FIELDS };

function electricalControlProblems(project,mark,line=null) {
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
function electricalCurrentConflict(data,network=data?.network) {
  return data?.currentKind==="dc"&&["singlePhaseAC","balancedThreePhaseAC"].includes(network)||data?.currentKind==="ac"&&network==="dc";
}
export function electricalNodeLoad(project,node,line=null) {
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
export function electricalGroupPatch(project,input={}) {
  const fail=field=>({patch:null,problems:[electricalIssue("invalidGroup",[],field,"error")]});
  const line=input.lineId?(project.routingLines||[]).find(l=>l.id===input.lineId):null;
  if(input.lineId&&(!line||line.system!=="power"))return fail("lineId");
  if(input.remove) {
    if(!line)return fail("lineId");
    const settings={...line.settings};delete settings.powerGroup;
    return {patch:{put:{routingLines:[{...line,settings}]}},problems:[]};
  }
  const markIds=new Set((project.marks||[]).filter(m=>electricalMarkIsPhysical(project,m)).map(m=>m.id));
  if(!electricalText(input.designation)||!markIds.has(input.sourceMarkId)||!Array.isArray(input.consumerMarkIds)||!input.consumerMarkIds.length
    ||input.consumerMarkIds.some(id=>!markIds.has(id)||id===input.sourceMarkId)||new Set(input.consumerMarkIds).size!==input.consumerMarkIds.length)return fail("members");
  const designation=input.designation.trim();
  if((project.routingLines||[]).some(l=>l.id!==line?.id&&l.settings?.powerGroup?.sourceMarkId===input.sourceMarkId&&String(l.settings.powerGroup.designation||"").toUpperCase()===designation.toUpperCase()))return fail("designation");
  const group={designation,sourceMarkId:input.sourceMarkId,consumerMarkIds:[...input.consumerMarkIds]};
  const settings={...line?.settings,powerGroup:group};
  if(Object.hasOwn(input,"protectionProfileId")) {
    if(input.protectionProfileId) {
      const profile=(project.routingProfiles||[]).find(p=>p.id===input.protectionProfileId&&p.family==="protection");
      if(!profile)return fail("protectionProfileId");
      settings.protectionSnapshot=structuredClone(profile);
    } else delete settings.protectionSnapshot;
  }
  const next=line?{...line,settings}:{label:designation,system:"power",topology:"star",source:{nodeId:"0",portId:"0"},members:[],settings,review:{}};
  return {patch:{put:{routingLines:[next]}},problems:[]};
}
function electricalConsumerLoad(project,markId,line) {
  const node=project.routingNodes?.find(item=>item.host?.markId===markId)||{host:{markId}};
  const load=electricalNodeLoad(project,node,line),d=load.snapshot?.data||{};const quantity=load.quantity??1;
  // Сумма установленной входной мощности. Ток и выходная мощность без полного
  // набора исходных данных не превращаются в догадку о ваттах.
  let powerW=null;
  if(Number.isFinite(quantity)&&quantity>=0&&d.inputKind==="activeInput"&&Number.isFinite(d.powerW)&&d.powerW>=0)powerW=d.powerW*quantity;
  if(Number.isFinite(quantity)&&quantity>=0&&d.inputKind==="activeOutput"&&Number.isFinite(d.powerW)&&d.powerW>=0&&Number.isFinite(d.efficiency)&&d.efficiency>0&&d.efficiency<=1)powerW=d.powerW/d.efficiency*quantity;
  if(load.missing?.some(field=>field.endsWith("currentKind")||field.endsWith("powerBasis")))powerW=null;
  const verified=load.origin==="passport"?electricalText(load.snapshot?.source?.document):load.snapshot?.source?.status==="verified"&&electricalText(load.snapshot.source.document);
  return {markId,powerW,origin:load.origin,verified,snapshot:load.snapshot,ambiguous:load.ambiguous===true,missing:load.missing||[]};
}
export function electricalPointRow(project,markId) {
  const mark=project.marks?.find(m=>m.id===markId);if(!mark)return null;
  const data=mark.electrical||{},load=electricalConsumerLoad(project,markId,null);
  return {...data,markId,nature:electricalMarkIsPhysical(project,mark)?"physical":"virtual",inputPowerW:load.powerW,loadVoltageV:load.snapshot?.data?.voltageV??null,loadNetwork:load.snapshot?.data?.network??null,loadStatus:load.origin==="passport"?(load.verified?"verified":null):data.status||null,loadOrigin:load.origin,dataVerified:load.verified,loadMissing:load.missing||[],modelName:data.modelName||project.equipment?.find(item=>item.id===data.modelEquipmentId)?.name||null};
}
export function electricalGroupRows(project) {
  return (project.routingLines||[]).filter(l=>l.system==="power"&&routingPowerGroupValid(l.settings?.powerGroup)).map(line=>{
    const group=line.settings.powerGroup,consumers=[...new Set(group.consumerMarkIds||[])].map(id=>electricalConsumerLoad(project,id,line));
    const unknownCount=consumers.filter(c=>c.powerW===null).length;
    const controlledIssueCount=consumers.filter(c=>electricalControlProblems(project,project.marks?.find(m=>m.id===c.markId),line).length).length;
    return {lineId:line.id,...group,consumerCount:consumers.length,consumers,knownPowerW:consumers.reduce((sum,c)=>sum+(c.powerW??0),0),unknownCount,controlledIssueCount,unverifiedCount:consumers.filter(c=>!c.verified).length,complete:!unknownCount&&!controlledIssueCount&&consumers.length>0&&consumers.every(c=>c.verified&&!c.missing?.length),protection:line.settings.protectionSnapshot||null};
  });
}
export function electricalAccessOf(node) {
  const own=node?.data?.serviceAccess;
  if(routingServiceAccessValid(own))return own;
  const legacy=node?.data?.ledConditions?.accessible;
  return {status:legacy===true?"accessible":legacy===false?"inaccessible":"unknown",location:"",note:""};
}
export function electricalNodeAccessPatch(project,{nodeId,access}={}) {
  const node=project.routingNodes?.find(n=>n.id===nodeId),fail=()=>({patch:null,problems:[electricalIssue("invalidAccess",node?[projectElectricalRef("routingNodes",nodeId)]:[],"access","error")]});
  if(!node||!["junction","powerSupply","controller"].includes(node.kind)||!access||!["unknown","accessible","restricted","inaccessible"].includes(access.status)||["location","note"].some(k=>access[k]!=null&&typeof access[k]!=="string"))return fail();
  const serviceAccess={status:access.status,location:(access.location||"").trim(),note:(access.note||"").trim()};
  const data={...node.data,serviceAccess};
  if(["powerSupply","controller"].includes(node.kind)) {
    const conditions={...data.ledConditions};
    if(serviceAccess.status==="accessible")conditions.accessible=true;
    else if(serviceAccess.status==="inaccessible")conditions.accessible=false;
    else delete conditions.accessible;
    data.ledConditions=conditions;
  }
  return {patch:{put:{routingNodes:[{...node,data}]}},problems:[]};
}
export function electricalPortBindingPatch(project,{nodeId,portId,binding}={}) {
  const node=project.routingNodes?.find(n=>n.id===nodeId),port=node?.ports?.find(p=>p.id===portId);
  const fail=()=>({patch:null,problems:[electricalIssue("invalidBinding",[projectElectricalRef("routingNodes",nodeId)],"ioBinding","error")]});
  if(!port)return fail();
  const next={...port};
  if(binding===null)delete next.ioBinding;
  else {
    if(!binding||!electricalMarkIsPhysical(project,binding.moduleMarkId)||!["input","output","bus"].includes(binding.direction)||!electricalText(binding.channel)||!["draft","verified"].includes(binding.status)||binding.status==="verified"&&!electricalText(binding.source))return fail();
    if(["terminal","source"].some(k=>binding[k]!=null&&typeof binding[k]!=="string"))return fail();
    next.ioBinding={moduleMarkId:binding.moduleMarkId,direction:binding.direction,channel:binding.channel.trim(),terminal:(binding.terminal||"").trim(),source:(binding.source||"").trim(),status:binding.status};
  }
  return {patch:{put:{routingNodes:[{...node,ports:node.ports.map(p=>p.id===portId?next:p)}]}},problems:[]};
}
export function electricalProjectIssues(project) {
  const out=[],marks=new Map((project.marks||[]).map(m=>[m.id,m])),nodes=new Map((project.routingNodes||[]).map(n=>[n.id,n]));
  const add=(code,refs,field="",severity="incomplete")=>out.push(electricalIssue(code,refs,field,severity));
  for(const mark of marks.values()) {
    if(!mark.electrical)continue;
    const refs=[projectElectricalRef("marks",mark.id)];
    if(electricalCurrentConflict(mark.electrical))add("currentKindConflict",refs,"currentKind","error");
    if(mark.electrical.designPowerW!=null&&!mark.electrical.powerBasis)add("powerBasisMissing",refs,"powerBasis");
    for(const code of electricalControlProblems(project,mark))add(code,refs,"controlledLoad");
    if(mark.electrical.modelEquipmentId&&!project.equipment?.some(item=>item.id===mark.electrical.modelEquipmentId))add("modelMissing",refs,"modelEquipmentId");
  }
  const assignments=new Map();
  for(const line of project.routingLines||[])if(line.settings?.powerGroup&&!routingPowerGroupValid(line.settings.powerGroup))add("invalidGroup",[projectElectricalRef("routingLines",line.id)],"powerGroup","error");
  for(const row of electricalGroupRows(project)) {
    const refs=[projectElectricalRef("routingLines",row.lineId)],line=project.routingLines.find(l=>l.id===row.lineId);
    if(!marks.has(row.sourceMarkId))add("groupSourceMissing",refs,"source","error");
    else if(!electricalMarkIsPhysical(project,row.sourceMarkId))add("virtualPhysicalAssignment",[...refs,projectElectricalRef("marks",row.sourceMarkId)],"source","error");
    if(!row.protection)add("groupProtectionMissing",refs,"protection");
    const sourceNode=nodes.get(line.source.nodeId);const sourcePort=sourceNode?.ports?.find(p=>p.id===line.source.portId);
    const sourceValid=sourcePort&&sourceNode.host?.markId===row.sourceMarkId;
    if(!sourceValid)add("groupUnrouted",refs,"source");
    const key=end=>end?.portId&&end.portId!=="0"&&nodes.get(end.nodeId)?.ports?.some(p=>p.id===end.portId)?end.nodeId+"/"+end.portId:null;
    const graph=new Map(),attach=(a,b)=>{if(a&&b){if(!graph.has(a))graph.set(a,new Set());graph.get(a).add(b);}};
    for(const cable of project.routingCables||[]) {
      if(cable.status!=="connected")continue;
      const role=cable.roles.find(r=>r.lineId===line.id);if(!role)continue;
      const maps=role.coreMap||[];
      // Физический путь до назначенного силового порта; проверка функций жил
      // остаётся существующей отдельной проверкой соединений/расчёта.
      const pairs=maps.length?maps.filter(m=>!["earth","PE","neutral","N"].includes(m.function)).map(m=>[key(m.from),key(m.to)]):[[key(cable.from),key(cable.to)]];
      for(const [a,b] of pairs){attach(a,b);attach(b,a);}
    }
    const reached=new Set(),queue=sourceValid?[key(line.source)]:[];
    while(queue.length){const current=queue.pop();if(!current||reached.has(current))continue;reached.add(current);for(const next of graph.get(current)||[])queue.push(next);}
    for(const consumer of row.consumers) {
      const cr=[...refs,projectElectricalRef("marks",consumer.markId)];
      if(!marks.has(consumer.markId)){add("consumerMissing",cr,"consumer","error");continue;}
      if(!electricalMarkIsPhysical(project,consumer.markId))add("virtualPhysicalAssignment",cr,"nature","error");
      for(const code of electricalControlProblems(project,marks.get(consumer.markId),line))if(code==="controlledGroupMissing")add(code,cr,"controlledLoad");
      if(consumer.powerW===null)add("consumerLoadMissing",cr,"powerW");
      if(!consumer.verified)add("consumerUnverified",cr,"source");
      if(consumer.ambiguous)add("consumerAmbiguous",cr,"load","error");
      const assigned=(line.members||[]).filter(m=>nodes.get(m.nodeId)?.host?.markId===consumer.markId);
      const endpoints=[...new Set(assigned.map(key).filter(Boolean))];
      if(endpoints.length>1)add("consumerPortAmbiguous",cr,"port");
      if(endpoints.length!==1||!reached.has(endpoints[0]))add("groupDisconnected",cr,"connection");
      const previous=assignments.get(consumer.markId)||[];previous.push(row.lineId);assignments.set(consumer.markId,previous);
    }
    const expected=new Set(row.consumerMarkIds);
    for(const member of line.members||[]) {
      const node=nodes.get(member.nodeId),markId=node?.host?.markId;
      if(node?.kind==="junction"||!markId||markId===row.sourceMarkId)continue;
      if(!expected.has(markId))add("consumerUnassigned",[...refs,projectElectricalRef("marks",markId)],"members");
    }
  }
  for(const [id,lineIds] of assignments)if(lineIds.length>1)add("consumerMultipleGroups",[projectElectricalRef("marks",id),...lineIds.map(l=>projectElectricalRef("routingLines",l))],"groups","warning");
  const io=new Map();
  for(const node of nodes.values()) {
    const refs=[projectElectricalRef("routingNodes",node.id)];
    if(node.host?.markId&&marks.has(node.host.markId)&&!electricalMarkIsPhysical(project,node.host.markId))add("virtualPhysicalAssignment",[...refs,projectElectricalRef("marks",node.host.markId)],"host","error");
    if(["junction","powerSupply","controller"].includes(node.kind)) {
      const access=electricalAccessOf(node);
      if(access.status!=="accessible")add(access.status==="inaccessible"?"accessBlocked":"accessUnknown",refs,"serviceAccess",access.status==="inaccessible"?"error":"incomplete");
      if(!(project.routingCables||[]).some(c=>c.status==="connected"&&[c.from.nodeId,c.to.nodeId].includes(node.id)))add("nodeDisconnected",refs,"cables");
    }
    for(const port of node.ports||[]) {
      const binding=port.ioBinding;if(!binding)continue;
      const pr=[...refs,projectElectricalRef("routingPorts",port.id)];
      if(!marks.has(binding.moduleMarkId))add("moduleMissing",pr,"module","error");
      else if(!electricalMarkIsPhysical(project,binding.moduleMarkId))add("virtualPhysicalAssignment",[...pr,projectElectricalRef("marks",binding.moduleMarkId)],"ioBinding","error");
      if(binding.status!=="verified"||!electricalText(binding.source))add("bindingUnverified",pr,"source");
      if(binding.direction==="bus")continue;
      const key=binding.moduleMarkId+"/"+binding.direction+"/"+String(binding.channel).trim().toUpperCase(),list=io.get(key)||[];
      list.push(...pr);io.set(key,list);
    }
  }
  for(const [key,refs] of io)if(refs.length>2)add("ioConflict",refs,key,"error");
  return out;
}
