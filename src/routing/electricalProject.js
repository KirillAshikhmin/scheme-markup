import { routingIssue, routingInputStamp, routingPowerGroupValid, routingServiceAccessValid } from "./model.js";

// Данные электропроекта не читают состояние симуляции и не создают проводку.
export const ELECTRICAL_PROTOCOLS = Object.freeze(["power","signal","dali","modbusRtu","knx","ethernet","other"]);
export const ELECTRICAL_LOAD_FIELDS = Object.freeze(["inputKind","network","powerW","currentA","voltageV","cosPhi","efficiency","simultaneity","phase","balanced","thirdHarmonicPercent","inrushA","inrushMs","leakageMa","requiredRcdType","voltageDropPercent"]);
const ELECTRICAL_NUMBERS = new Set(["powerW","currentA","voltageV","cosPhi","efficiency","simultaneity"]);
const electricalMarkFields = new Set([...ELECTRICAL_NUMBERS,"inputKind","network","connection","ip","protocols","source","status","balanced"]);
const electricalText = value => typeof value === "string" && !!value.trim();
const projectElectricalRef = (collection,id) => ({collection,id});
function electricalIssue(code, refs=[], field="", severity="incomplete") {
  return {...routingIssue(code,field,refs),key:"electricalProject:"+code+":"+refs.map(r=>r.collection+"."+r.id).join(":")+":"+field,severity,messageKey:"electricalProject.problems."+code};
}
export function electricalMarkData(input) {
  const fail = field => ({value:null,problems:[electricalIssue("invalidData",[],field,"error")]});
  if(!input || typeof input !== "object" || Array.isArray(input)) return fail("electrical");
  const value={};
  for(const [key,item] of Object.entries(input)) {
    if(!electricalMarkFields.has(key)) return fail(key);
    if(item === null || item === undefined || item === "") continue;
    if(ELECTRICAL_NUMBERS.has(key)) {
      if(!Number.isFinite(item) || item < 0 || ["voltageV","cosPhi","efficiency"].includes(key)&&item===0 || ["cosPhi","efficiency","simultaneity"].includes(key)&&item>1) return fail(key);
      value[key]=item;
    } else if(key==="balanced") {
      if(typeof item!=="boolean")return fail(key);
      value[key]=item;
    } else if(key==="protocols") {
      if(!Array.isArray(item)||item.some(p=>!ELECTRICAL_PROTOCOLS.includes(p))) return fail(key);
      if(item.length)value[key]=[...new Set(item)];
    } else {
      if(typeof item!=="string") return fail(key);
      const s=item.trim();if(!s)continue;
      if(key==="status"&&!["draft","verified"].includes(s) || key==="inputKind"&&!["activeInput","activeOutput","current"].includes(s) || key==="network"&&!["singlePhaseAC","balancedThreePhaseAC","dc"].includes(s)) return fail(key);
      if(key==="ip"&&!/^IP[0-6X][0-9X]$/i.test(s)) return fail(key);
      value[key]=key==="ip"?s.toUpperCase():s;
    }
  }
  if(value.status==="verified"&&!value.source) return fail("source");
  return {value:Object.keys(value).length?value:null,problems:[]};
}
export function electricalNodeLoad(project,node) {
  if(node?.data?.loadSnapshot?.family==="load") return {snapshot:node.data.loadSnapshot,origin:"passport"};
  const mark=project.marks?.find(m=>m.id===node?.host?.markId),data=mark?.electrical;
  if(!data)return {snapshot:null,origin:null};
  return {snapshot:{family:"load",data:Object.fromEntries(ELECTRICAL_LOAD_FIELDS.filter(k=>data[k]!=null).map(k=>[k,data[k]])),source:{document:data.source||"",status:data.status||"draft",kind:"mark"}},origin:"mark"};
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
  const markIds=new Set((project.marks||[]).filter(m=>m.kind!=="comment").map(m=>m.id));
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
  const memberIds=new Set((line?.members||[]).map(m=>m.nodeId));
  const nodes=(project.routingNodes||[]).filter(n=>n.host?.markId===markId&&(!line||memberIds.has(n.id)));
  const passports=nodes.filter(n=>n.data?.loadSnapshot?.family==="load");
  const distinct=new Set(passports.map(n=>routingInputStamp({snapshot:n.data.loadSnapshot,quantity:n.data.loadQuantity??1})));
  if(distinct.size>1)return {markId,powerW:null,ambiguous:true,origin:"passport",verified:false};
  const node=passports[0]||nodes[0]||{host:{markId}};
  const load=electricalNodeLoad(project,node),d=load.snapshot?.data||{};const quantity=node.data?.loadQuantity??1;
  // Сумма установленной входной мощности. Ток и выходная мощность без полного
  // набора исходных данных не превращаются в догадку о ваттах.
  let powerW=null;
  if(Number.isFinite(quantity)&&quantity>=0&&d.inputKind==="activeInput"&&Number.isFinite(d.powerW)&&d.powerW>=0)powerW=d.powerW*quantity;
  if(Number.isFinite(quantity)&&quantity>=0&&d.inputKind==="activeOutput"&&Number.isFinite(d.powerW)&&d.powerW>=0&&Number.isFinite(d.efficiency)&&d.efficiency>0&&d.efficiency<=1)powerW=d.powerW/d.efficiency*quantity;
  const verified=load.origin==="passport"?electricalText(load.snapshot?.source?.document):load.snapshot?.source?.status==="verified"&&electricalText(load.snapshot.source.document);
  return {markId,powerW,origin:load.origin,verified,snapshot:load.snapshot,ambiguous:false};
}
export function electricalGroupRows(project) {
  return (project.routingLines||[]).filter(l=>l.system==="power"&&routingPowerGroupValid(l.settings?.powerGroup)).map(line=>{
    const group=line.settings.powerGroup,consumers=[...new Set(group.consumerMarkIds||[])].map(id=>electricalConsumerLoad(project,id,line));
    const unknownCount=consumers.filter(c=>c.powerW===null).length;
    return {lineId:line.id,...group,consumerCount:consumers.length,consumers,knownPowerW:consumers.reduce((sum,c)=>sum+(c.powerW??0),0),unknownCount,unverifiedCount:consumers.filter(c=>!c.verified).length,complete:!unknownCount&&consumers.length>0&&consumers.every(c=>c.verified),protection:line.settings.protectionSnapshot||null};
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
    if(!binding||!project.marks?.some(m=>m.id===binding.moduleMarkId&&m.kind!=="comment")||!["input","output","bus"].includes(binding.direction)||!electricalText(binding.channel)||!["draft","verified"].includes(binding.status)||binding.status==="verified"&&!electricalText(binding.source))return fail();
    if(["terminal","source"].some(k=>binding[k]!=null&&typeof binding[k]!=="string"))return fail();
    next.ioBinding={moduleMarkId:binding.moduleMarkId,direction:binding.direction,channel:binding.channel.trim(),terminal:(binding.terminal||"").trim(),source:(binding.source||"").trim(),status:binding.status};
  }
  return {patch:{put:{routingNodes:[{...node,ports:node.ports.map(p=>p.id===portId?next:p)}]}},problems:[]};
}
export function electricalProjectIssues(project) {
  const out=[],marks=new Map((project.marks||[]).map(m=>[m.id,m])),nodes=new Map((project.routingNodes||[]).map(n=>[n.id,n]));
  const add=(code,refs,field="",severity="incomplete")=>out.push(electricalIssue(code,refs,field,severity));
  const assignments=new Map();
  for(const line of project.routingLines||[])if(line.settings?.powerGroup&&!routingPowerGroupValid(line.settings.powerGroup))add("invalidGroup",[projectElectricalRef("routingLines",line.id)],"powerGroup","error");
  for(const row of electricalGroupRows(project)) {
    const refs=[projectElectricalRef("routingLines",row.lineId)],line=project.routingLines.find(l=>l.id===row.lineId);
    if(!marks.has(row.sourceMarkId))add("groupSourceMissing",refs,"source","error");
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
    if(["junction","powerSupply","controller"].includes(node.kind)) {
      const access=electricalAccessOf(node);
      if(access.status!=="accessible")add(access.status==="inaccessible"?"accessBlocked":"accessUnknown",refs,"serviceAccess",access.status==="inaccessible"?"error":"incomplete");
      if(!(project.routingCables||[]).some(c=>c.status==="connected"&&[c.from.nodeId,c.to.nodeId].includes(node.id)))add("nodeDisconnected",refs,"cables");
    }
    for(const port of node.ports||[]) {
      const binding=port.ioBinding;if(!binding)continue;
      const pr=[...refs,projectElectricalRef("routingPorts",port.id)];
      if(!marks.has(binding.moduleMarkId))add("moduleMissing",pr,"module","error");
      if(binding.status!=="verified"||!electricalText(binding.source))add("bindingUnverified",pr,"source");
      if(binding.direction==="bus")continue;
      const key=binding.moduleMarkId+"/"+binding.direction+"/"+String(binding.channel).trim().toUpperCase(),list=io.get(key)||[];
      list.push(...pr);io.set(key,list);
    }
  }
  for(const [key,refs] of io)if(refs.length>2)add("ioConflict",refs,key,"error");
  return out;
}
