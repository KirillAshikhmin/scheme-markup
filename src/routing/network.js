import { routingContactMode, routingLineContacts, routingPortConductors, routingContactPortBridges, routingBusConductorPaths } from "./contactPaths.js";
import { routingContactKey } from "./terminals.js";
import { routingIssue } from "./model.js";
import { routingNetworkSettingsValid, routingSeparationBetween, routingSeparationRulesValid } from "./networkData.js";
import { buildCalculationInput, calculateCableQuantities } from "./calculations.js";

const networkPortKey = end => end?.nodeId && end?.portId && end.nodeId!=="0" && end.portId!=="0" ? end.nodeId+"/"+end.portId : null;
function networkProblem(code,collection,id,field="",severity="incomplete",evidence={}) {
  return {...routingIssue(code,field,[{collection,id}]),key:["routing",code,collection,id,field].join(":"),severity,scope:"topology",evidence};
}
function networkHasBranch(graph){
  const seen=new Set();
  for(const first of graph.keys()){
    if(seen.has(first))continue;
    const queue=[first];let degree=0;
    for(const node of queue){
      if(seen.has(node))continue;seen.add(node);
      for(const edge of graph.get(node)||[])if(edge.terminal){if(!seen.has(edge.to))queue.push(edge.to);}else degree++;
    }
    if(degree>2)return true;
  }
  return false;
}
export function routingNetworkProblems(project) {
  const issues=[],lines=project.routingLines||[],cables=project.routingCables||[];
  if(!routingSeparationRulesValid(project.routingSettings?.separationRules))issues.push(networkProblem("networkRulesInvalid","routingLines",lines[0]?.id||"0","separationRules","error"));
  for(const [index,rule] of (Array.isArray(project.routingSettings?.separationRules)?project.routingSettings.separationRules:[]).entries()) {
    if(rule.status!=="verified" || !(typeof rule.source==="string"&&rule.source.trim()))issues.push(networkProblem("networkRuleUnverified","routingLines",lines[0]?.id||"0","separationRules."+index));
  }
  for(const cable of cables) {
    const systems=[...new Set((cable.roles||[]).map(role=>lines.find(l=>l.id===role.lineId)?.system).filter(Boolean))];
    for(let i=0;i<systems.length;i++)for(let j=i+1;j<systems.length;j++) {
      const pair=routingSeparationBetween(project,[systems[i]],[systems[j]]);
      if(pair.sharedCable==="forbidden")issues.push(networkProblem("sharedCableForbidden","routingCables",cable.id,"roles","error",{systems:[systems[i],systems[j]]}));
      else if(pair.sharedCable!=="allowed" && !(pair.pairs[0].origin==="legacy"&&systems.includes("dali")&&systems.length===2&&systems.includes("power")))issues.push(networkProblem("sharedCableUnknown","routingCables",cable.id,"roles"));
    }
  }
  const networkLines=lines.filter(line=>line.system==="ethernet"||line.system==="signal"&&line.settings?.contact);
  if(!networkLines.length)return issues;
  const quantities=calculateCableQuantities(buildCalculationInput(project,{lineIds:networkLines.map(l=>l.id)}).input);
  const lengths=new Map(quantities.cables.map(c=>[c.cableId,c.installedM===null?null:c.installedM*1000]));
  for(const line of networkLines) {
    const ethernet=line.system==="ethernet";
    const field=ethernet?"ethernet":"contact",data=line.settings?.[field]||{};
    const issue=(code,suffix="",severity="incomplete",evidence={})=>issues.push(networkProblem(code,"routingLines",line.id,"settings."+field+(suffix?"."+suffix:""),severity,evidence));
    if(!routingNetworkSettingsValid(line.settings)){issue("networkDataInvalid","","error");continue;}
    const missing=[];
    if(data.status!=="verified"||!(typeof data.source==="string"&&data.source.trim()))missing.push("source");
    if(ethernet) {
      for(const key of ["medium","linkMode","speedMbps","pairs","category","shield","poe","maxChannelLengthMm"])if(data[key]==null||data[key]===""||data[key]==="unknown")missing.push(key);
      if(data.medium==="other"||data.linkMode==="multidrop"||data.poe==="present")issue("networkProtocolReview");
    } else for(const key of ["type","currentKind","voltageV","maxCurrentA","maxLengthMm"])if(data[key]==null||data[key]==="unknown")missing.push(key);
    for(const key of missing)issue("networkDataMissing",key);
    const connected=cables.filter(c=>c.status==="connected"&&c.roles.some(role=>role.lineId===line.id)),graph=new Map();
    const add=(a,b,cable)=>{if(!graph.has(a))graph.set(a,[]);graph.get(a).push({to:b,cableId:cable.id,length:lengths.get(cable.id)??null});};
    for(const cable of connected) {
      const role=cable.roles.find(r=>r.lineId===line.id),from=role.coreMap?.[0]?.from||cable.from,to=role.coreMap?.[0]?.to||cable.to;
      const a=networkPortKey(from),b=networkPortKey(to);
      if(!a||!b){issue("networkWiringUnknown");continue;}
      add(a,b,cable);add(b,a,cable);
      if(!role.coreMap?.length||role.coreMap.some(core=>!core.core||!core.from?.signal||!core.to?.signal))issue("networkWiringUnknown");
    }
    if(routingContactMode(project,line)){
      const contacts=routingLineContacts(project,line),checked=routingBusConductorPaths(contacts);
      const count=ethernet?(Number.isInteger(data.pairs)?2*data.pairs:null):2;
      if(count!==null){
        const ends=[line.source,...(line.members||[]).filter(end=>contacts.project.routingNodes.find(n=>n.id===end.nodeId)?.kind!=="junction")];
        const inadequate=connected.some(c=>{const rows=c.roles.find(role=>role.lineId===line.id)?.coreMap||[];return new Set(rows.filter(row=>row.core&&row.from?.signal&&row.to?.signal).map(row=>row.core)).size<count;})||ends.some(end=>routingPortConductors(contacts,end).size<count);
        if(inadequate)issue("networkConductorsMissing");
      }
      for(const problem of checked.problems)issues.push({...networkProblem(problem.code,"routingLines",line.id,"contacts",problem.severity),refs:problem.refs});
      // Метраж слаботочной линии идёт по проверенным проводниковым путям:
      // клеммы соединяют конкретные жилы (COM, назначенный вход), а не полный
      // набор порта, — перемычка в отводе геркона несёт только эти жилы.
      // Портовый граф требовал бы совпадения всех проводников и не находил бы
      // путь до датчика (networkLengthUnknown на каждом).
      if(!ethernet){
        graph.clear();
        for(const wire of contacts.graph.wires){
          if(wire.lineId!==line.id)continue;
          const length=lengths.get(wire.cableId)??null;
          for(const [from,to] of [[wire.fromRoot,wire.toRoot],[wire.toRoot,wire.fromRoot]]){
            if(!graph.has(from))graph.set(from,[]);
            graph.get(from).push({to,cableId:wire.cableId,length});
          }
        }
      } else {
        for(const [index,bridge] of routingContactPortBridges(contacts).entries()){
          const a=networkPortKey(bridge.from),b=networkPortKey(bridge.to),id="terminal:"+line.id+":"+index;
          for(const [from,to] of [[a,b],[b,a]]){if(!graph.has(from))graph.set(from,[]);graph.get(from).push({to,cableId:id,length:0,terminal:true});}
        }
      }
    }
    // Для слаботочной линии в контактной модели узлы графа — корни клемм:
    // источник входит всеми проводниками порта, цели — первым проводником
    // своего порта (путь COM и назначенного входа даёт ту же длину кабеля).
    let source=networkPortKey(line.source),targets=(line.members||[]).filter(end=>project.routingNodes?.find(n=>n.id===end.nodeId)?.kind!=="junction").map(networkPortKey).filter(Boolean);
    let sourceRoots=null,targetRoots=null;
    if(routingContactMode(project,line) && !ethernet){
      const contacts=routingLineContacts(project,line);
      const rootsOf=end=>[...new Set([...routingPortConductors(contacts,end).values()].flat().map(contact=>contacts.graph.representatives.get(routingContactKey(contact))).filter(Boolean))];
      sourceRoots=rootsOf(line.source);
      const members=(line.members||[]).filter(end=>project.routingNodes?.find(n=>n.id===end.nodeId)?.kind!=="junction");
      targetRoots=members.map(end=>rootsOf(end)[0]||null).filter(Boolean);
    }
    const starts=sourceRoots||(source?[source]:[]);
    if(!starts.length||!starts.some(root=>graph.has(root))||!(targets.length||targetRoots?.length)){issue("networkWiringUnknown");continue;}
    const parents=new Map(starts.map(root=>[root,null]));const pathLengths=new Map(starts.map(root=>[root,0]));const queue=[...starts];let ambiguous=false;
    for(const at of queue)for(const edge of graph.get(at)||[]) {
      if(edge.cableId===parents.get(at)?.cableId)continue;
      if(parents.has(edge.to)){ambiguous=true;continue;}
      parents.set(edge.to,{from:at,cableId:edge.cableId});
      const previous=pathLengths.get(at);pathLengths.set(edge.to,previous===null||edge.length===null?null:previous+edge.length);queue.push(edge.to);
    }
    if(ambiguous){issue("networkTopologyAmbiguous");continue;}
    if(ethernet&&data.linkMode==="pointToPoint"&&(targets.length!==1||networkHasBranch(graph)))issue("networkTopologyInvalid","","error");
    const limit=data[ethernet?"maxChannelLengthMm":"maxLengthMm"];
    for(const target of targetRoots||targets) {
      const length=pathLengths.get(target);
      if(length==null)issue("networkLengthUnknown");
      else if(Number.isFinite(limit)&&length>limit)issue("networkLengthExceeded","","error",{lengthMm:length,limitMm:limit});
    }
  }
  return issues;
}
