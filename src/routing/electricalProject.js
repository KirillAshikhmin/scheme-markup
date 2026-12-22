import {equipmentProjectChecks} from "../equipmentChecks.js";
import {equipmentNodeLoad,equipmentLoadRows,equipmentMarkLoad,equipmentMarkNodes} from "../equipmentLoads.js";
import {electricalControlProblems,electricalCurrentConflict,electricalLegacyNodeLoad} from "./pointLoads.js";
import {electricalInputPower} from "./loadValues.js";
import { routingInputStamp, routingPowerGroupValid, routingServiceAccessValid } from "./model.js";
import { electricalMarkIsPhysical } from "../model.js";
import { electricalMarkData, ELECTRICAL_PROTOCOLS, ELECTRICAL_LOAD_FIELDS, electricalText, projectElectricalRef, electricalIssue } from "./electricalData.js";
import { routingContactMode, routingContactPath, routingPortConductors } from "./contactPaths.js";
import { routingContactGraph, routingContactKey } from "./terminals.js";
export { electricalMarkData, electricalMarkIsPhysical, ELECTRICAL_PROTOCOLS, ELECTRICAL_LOAD_FIELDS };

/** Класс проводника: фаза, нейтраль, земля. Коммутируемая фаза относится к
 * классу фазы: непрерывность до управляемого контакта и через него — разные
 * проверки, но питание потребителю даёт один класс. */
function electricalConductorClass(fn) {
  if (["phase", "switchedPhase", "switched", "phase1", "phase2", "phase3", "common"].includes(fn)) return "phase";
  if (fn === "neutral") return "neutral";
  if (fn === "earth") return "earth";
  return fn;
}

function electricalContactReach(graph, keys, lineId) {
  const roots = new Set();
  for (const key of keys) { const root = graph.representatives.get(routingContactKey(key)); if (root) roots.add(root); }
  const seen = new Set(roots), queue = [...roots];
  while (queue.length) {
    const root = queue.pop();
    for (const edge of graph.adjacency.get(root) || []) {
      if (edge.wire.lineId !== lineId || seen.has(edge.to)) continue;
      seen.add(edge.to); queue.push(edge.to);
    }
  }
  return seen;
}

/** Управляемый контакт: достижимые от источника и от потребителя проводники
 * встречаются на одном устройстве. Это не постоянная перемычка
 * и не разрыв. Состояние «включено/выключено» проверяется отдельно по
 * объявленному контакту NO/NC/условие, а не по одному лишь узлу. */
function electricalSwitchAt(context, node) {
  const project = context.project;
  const unitIds = new Set();
  if (node.data?.equipmentUnitId != null) unitIds.add(node.data.equipmentUnitId);
  for (const unit of project.equipmentUnits || []) {
    if (unit.location?.routingNodeId === node.id) unitIds.add(unit.id);
    else if (node.host?.markId != null && unit.location?.markId === node.host.markId) unitIds.add(unit.id);
  }
  const functions = (project.equipmentFunctions || []).filter(fn => unitIds.has(fn.unitId) && fn.electrical?.switching != null);
  const byId = new Map((project.equipmentFunctions || []).map(fn => [fn.id, fn]));
  const switches = functions.map(fn => {
    const switching = fn.electrical.switching;
    const input = switching.inputFunctionId != null ? byId.get(switching.inputFunctionId) : null;
    const output = switching.outputFunctionId != null ? byId.get(switching.outputFunctionId) : null;
    const problems = [];
    if (switching.inputFunctionId == null && switching.outputFunctionId == null) problems.push("switchingLinksMissing");
    if (switching.inputFunctionId != null && !input || switching.outputFunctionId != null && !output) problems.push("switchingReferenceMissing");
    if (input && !["input", "control"].includes(input.kind) || output && !["output", "control"].includes(output.kind)) problems.push("switchingKindMismatch");
    return { functionId: fn.id, contactType: switching.contactType, condition: switching.condition || null,
      inputFunctionId: switching.inputFunctionId ?? null, outputFunctionId: switching.outputFunctionId ?? null,
      inputOk: !!input, outputOk: !!output, problems };
  });
  const problems = [...new Set(switches.flatMap(row => row.problems))];
  // Устройство на пути найдено, но контакт не описан — это незавершённость,
  // а не доказанное управляемое соединение и не разрыв.
  return { found: true, proven: switches.length > 0 && problems.length === 0, switches, problems };
}

function electricalSwitchedAt(context, sourceReach, consumerReach) {
  const nodes = new Map();
  for (const [key, contact] of context.graph.contacts) {
    const root = context.graph.representatives.get(key);
    const entry = nodes.get(contact.nodeId) || { source: false, consumer: false };
    if (sourceReach.has(root)) entry.source = true;
    if (consumerReach.has(root)) entry.consumer = true;
    nodes.set(contact.nodeId, entry);
  }
  for (const [nodeId, entry] of nodes) {
    if (!entry.source || !entry.consumer) continue;
    const node = context.project.routingNodes?.find(row => row.id === nodeId);
    if (node && node.kind !== "junction") return electricalSwitchAt(context, node);
    // В узле с распределительными клеммами может стоять реле. Совпадения
    // узла недостаточно: проверить обе стороны одного указанного контакта.
    const unitId = node?.data?.equipmentUnitId;
    if (!unitId) continue;
    const onSide = (id, reachable) => (context.project.equipmentFunctions || []).some(fn =>
      fn.id === id && fn.unitId === unitId && fn.endpoints?.some(end =>
        end.nodeId === nodeId && end.signal && reachable.has(context.graph.representatives.get(routingContactKey(end)))));
    const switches = electricalSwitchAt(context, node).switches.filter(sw =>
      !sw.problems.length && onSide(sw.functionId, consumerReach) &&
      onSide(sw.inputFunctionId, sourceReach) && onSide(sw.outputFunctionId, consumerReach));
    if (switches.length) return { found: true, proven: true, switches, problems: [] };
  }
  return { found: false, proven: false, switches: [], problems: [] };
}

/** Питание потребителя по контактной модели: все проводники порта должны
 * иметь непрерывный путь от источника. Отсутствие данных и физический разрыв
 * различаются — молчание модели не становится ошибкой объекта. */
function electricalContactSupply(context, endpoint) {
  const consumerConductors = routingPortConductors(context, endpoint);
  if (!consumerConductors.size) return {status: "contactsUnknown", functions: []};
  const sourceConductors = routingPortConductors(context, context.line.source);
  if (!sourceConductors.size) return {status: "sourceUnknown", functions: [...consumerConductors.keys()]};
  // Классы собираются по фактическим проводникам контактного графа: у
  // коммутируемой фазы функция называется switchedPhase, но класс тот же.
  const byClass = conductors => {
    const out = new Map();
    for (const [fn, contacts] of conductors) {
      const klass = electricalConductorClass(fn);
      if (!out.has(klass)) out.set(klass, []);
      out.get(klass).push(...contacts);
    }
    return out;
  };
  const consumerClasses = byClass(consumerConductors);
  const sourceClasses = byClass(sourceConductors);
  const results = [];
  for (const [klass, ends] of consumerClasses) {
    const starts = sourceClasses.get(klass) || [];
    if (!starts.length) { results.push({class: klass, status: "sourceDataMissing"}); continue; }
    let complete = false;
    for (const from of starts) for (const to of ends) {
      if (routingContactPath(context.graph, from, to, context.line.id).status === "complete") { complete = true; break; }
    }
    if (complete) { results.push({class: klass, status: "complete"}); continue; }
    const sourceReach = electricalContactReach(context.graph, starts, context.line.id);
    const consumerReach = electricalContactReach(context.graph, ends, context.line.id);
    if (klass === "phase") {
      const switching = electricalSwitchedAt(context, sourceReach, consumerReach);
      if (switching.proven) { results.push({class: klass, status: "switched", switching}); continue; }
      if (switching.found) { results.push({class: klass, status: "switchingUnknown", switching}); continue; }
    }
    results.push({class: klass, status: "broken"});
  }
  const switching = results.find(row => row.switching)?.switching;
  const answer = status => ({status, results, ...(switching ? {switching} : {})});
  if (results.every(row => row.status === "complete")) return answer("complete");
  if (results.some(row => row.status === "broken")) return answer("broken");
  if (results.some(row => row.status === "sourceDataMissing")) return answer("sourceDataMissing");
  if (results.every(row => row.status === "complete" || row.status === "switched")) return answer("switched");
  return answer("switchingUnknown");
}

/** Вторичный потребитель: у него есть типизированный выход устройства или
 * фактическая линия от другого потребителя группы («ТП ТМ → ТП»,
 * «МБ НБ → К»). Прямой проводящей связи с QF у него не бывает, проверка идёт
 * через устройство; второй кабель от щита ему не назначается. */
function electricalConsumerSupply(project, markId, groupMarkIds = null) {
  const nodes = new Map((project.routingNodes || []).map(node => [node.id, node]));
  const hostMark = nodeId => nodes.get(nodeId)?.host?.markId || null;
  for (const line of project.routingLines || []) {
    if (line.system !== "power") continue;
    const source = hostMark(line.source?.nodeId);
    if (!source || source === markId) continue;
    if (groupMarkIds && !groupMarkIds.includes(source)) continue;
    if ((line.members || []).some(member => hostMark(member.nodeId) === markId)) return { lineId: line.id, fromMarkId: source };
  }
  return null;
}
function electricalConsumerDevice(project, markId, groupMarkIds = null) {
  return (project.equipmentFunctions || []).some(fn => ["output", "bus"].includes(fn.kind) && Array.isArray(fn.markIds) && fn.markIds.includes(markId))
    || !!electricalConsumerSupply(project, markId, groupMarkIds);
}

/** Вход устройства и его выход проверяются независимо. Между ними нет
 * проводящей перемычки. Сохранённая ранее трассировка не доказывает
 * целостность после удаления жилы, смены устройства или переноса нагрузки. */
function electricalSecondaryConnected(context, nodes, marks, row, markId) {
  const { project, line, graph } = context;
  const host = end => nodes.get(end?.nodeId)?.host?.markId;
  const candidates = project.routingLines.filter(child => child !== line &&
    ["power", "ledDc"].includes(child.system) && child.members?.some(end => host(end) === markId));
  if (candidates.length !== 1) return false;
  const child = candidates[0];
  const output = child.source;
  const deviceId = host(output);
  if (!deviceId || deviceId === markId || !row.consumerMarkIds.includes(deviceId) ||
      !marks.get(deviceId)?.electrical?.controlledMarkIds?.includes(markId)) return false;
  const inputs = (line.members || []).filter(end => host(end) === deviceId);
  const loads = child.members.filter(end => host(end) === markId);
  if (inputs.length !== 1 || loads.length !== 1) return false;
  const input = inputs[0], load = loads[0];
  const unitId = nodes.get(input.nodeId)?.data?.equipmentUnitId;
  if (!unitId || unitId !== nodes.get(output.nodeId)?.data?.equipmentUnitId ||
      !project.equipmentUnits?.some(unit => unit.id === unitId && unit.location?.markId === deviceId) ||
      input.nodeId === output.nodeId && input.portId === output.portId) return false;
  const port = end => nodes.get(end?.nodeId)?.ports?.find(p => p.id === end.portId);
  const connected = (branch, start, end) => {
    const signals = port(end)?.requiredSignals;
    const sourceSignals = port(start)?.requiredSignals;
    if (!Array.isArray(signals) || !signals.length || !Array.isArray(sourceSignals)) return false;
    if (branch.system === "power" && !["L", "N"].every(signal => signals.includes(signal))) return false;
    if (branch.system === "ledDc" && (signals.length < 2 || sourceSignals.some(signal => !signals.includes(signal)))) return false;
    return signals.every(signal => {
      if (!sourceSignals.includes(signal)) return false;
      const path = routingContactPath(graph, { ...start, signal }, { ...end, signal }, branch.id);
      return path.status === "complete" && path.wires.length > 0 &&
        path.wires.every(wire => wire.from.signal === signal && wire.to.signal === signal);
    });
  };
  if (child.system === "ledDc") {
    if (port(output)?.kind !== "dcOutput" || port(load)?.kind !== "dcInput" ||
        !project.equipmentFunctions?.some(fn => fn.unitId === unitId && fn.kind === "output" &&
          fn.markIds?.includes(markId) && port(load).requiredSignals?.every(signal =>
            fn.endpoints?.some(end => end.nodeId === output.nodeId && end.portId === output.portId && end.signal === signal)))) return false;
  } else if (port(output)?.kind !== "power" || port(load)?.kind !== "power") return false;
  return connected(line, line.source, input) && connected(child, output, load);
}

export function electricalNodeLoad(project,node,line=null) {
  return equipmentNodeLoad(project,node,line);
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
  if(Object.hasOwn(input,"protectionUnitId")) {
    if(input.protectionUnitId) {
      if(!project.equipmentUnits?.some(unit=>unit.id===input.protectionUnitId&&unit.kind==="device"))return fail("protectionUnitId");
      settings.protectionUnitId=input.protectionUnitId;
    } else delete settings.protectionUnitId;
  }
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
  const load=equipmentMarkLoad(project,markId,line),d=load.snapshot?.data||{};const quantity=Object.hasOwn(load,"quantity")?load.quantity:1;
  // Сумма установленной входной мощности. Ток и выходная мощность без полного
  // набора исходных данных не превращаются в догадку о ваттах.
  let powerW=Object.hasOwn(load,"powerW")?load.powerW:electricalInputPower(load.snapshot,quantity);
  if(load.missing?.some(field=>field.endsWith("currentKind")||field.endsWith("powerBasis")))powerW=null;
  const verified=["passport","equipment"].includes(load.origin)?electricalText(load.snapshot?.source?.document)&&(load.snapshot?.source?.status==null||load.snapshot.source.status==="verified"):load.snapshot?.source?.status==="verified"&&electricalText(load.snapshot.source.document);
  return {markId,powerW,origin:load.origin,verified,snapshot:load.snapshot,ambiguous:load.ambiguous===true,missing:load.missing||[]};
}
export function electricalPointRow(project,markId) {
  const mark=project.marks?.find(m=>m.id===markId);if(!mark)return null;
  const data=mark.electrical||{},load=electricalConsumerLoad(project,markId,null);
  return {...data,markId,nature:electricalMarkIsPhysical(project,mark)?"physical":"virtual",inputPowerW:load.powerW,passportPowerW:load.snapshot?.data?.powerW??data.powerW??null,loadVoltageV:load.snapshot?.data?.voltageV??null,loadNetwork:load.snapshot?.data?.network??null,loadStatus:load.snapshot?.source?.status||(load.verified?"verified":null),loadOrigin:load.origin,dataVerified:load.verified,loadMissing:load.missing||[],modelName:data.modelName||project.equipment?.find(item=>item.id===data.modelEquipmentId)?.name||null};
}
// Строки QF пересчитываются только на новый объект: панель предупреждений и
// монтажные листы спрашивают их повторно, а расчёт нагрузок на контрольном
// объекте занимает секунды.
const electricalGroupRowsCache = new WeakMap();
export function electricalGroupRows(project) {
  if (electricalGroupRowsCache.has(project)) return electricalGroupRowsCache.get(project);
  const result = (project.routingLines||[]).filter(l=>l.system==="power"&&routingPowerGroupValid(l.settings?.powerGroup)).map(line=>{
    const group=line.settings.powerGroup,consumers=[...new Set(group.consumerMarkIds||[])].map(id=>({...electricalConsumerLoad(project,id,line),supply:electricalConsumerSupply(project,id,group.consumerMarkIds)}));
    const loadRows=equipmentLoadRows(project,group.consumerMarkIds.flatMap(markId=>equipmentMarkNodes(project,markId,line)),line);
    const unknownCount=loadRows.unknownCount;
    const controlledIssueCount=consumers.filter(c=>electricalControlProblems(project,project.marks?.find(m=>m.id===c.markId),line).length).length;
    return {lineId:line.id,...group,consumerCount:consumers.length,consumers,loadRows:loadRows.rows,coveredTargets:loadRows.coveredTargets,knownPowerW:loadRows.knownPowerW,unknownCount,controlledIssueCount,unverifiedCount:consumers.filter(c=>!c.verified).length,complete:!unknownCount&&!controlledIssueCount&&consumers.length>0&&loadRows.rows.every(row=>!row.missing?.length&&electricalText(row.snapshot?.source?.document)&&(!row.snapshot.source.status||row.snapshot.source.status==="verified")),protection:line.settings.protectionSnapshot||null};
  });
  electricalGroupRowsCache.set(project,result);
  return result;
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
  const fail=()=>({patch:null,problems:[electricalIssue("invalidBinding",[projectElectricalRef("routingNodes",nodeId),projectElectricalRef("routingPorts",portId)],"ioBinding","error")]});
  if(!port)return fail();
  const next={...port};
  if(binding===null)delete next.ioBinding;
  else {
    if(!binding||typeof binding!=="object"||Array.isArray(binding))return fail();
    const previous=port.ioBinding||{},value={...previous,...binding};
    if(!electricalMarkIsPhysical(project,value.moduleMarkId)||!["input","output","bus"].includes(value.direction)||!electricalText(value.channel)||!["draft","verified"].includes(value.status)||value.status==="verified"&&!electricalText(value.source))return fail();
    if(["terminal","source","signal"].some(k=>value[k]!=null&&typeof value[k]!=="string"))return fail();
    for(const key of ["channel","terminal","source"])if(value[key]!==previous[key]||!Object.hasOwn(previous,key))value[key]=(value[key]||"").trim();
    if(Object.hasOwn(binding,"equipmentFunctionId")&&(binding.equipmentFunctionId===null||binding.equipmentFunctionId===""))delete value.equipmentFunctionId;
    const changed=["equipmentFunctionId","moduleMarkId","direction","signal"].some(key=>value[key]!==previous[key]);
    if(value.equipmentFunctionId!=null&&changed){
      const functions=(project.equipmentFunctions||[]).filter(row=>row.id===value.equipmentFunctionId),fn=functions.length===1?functions[0]:null;
      const units=fn?(project.equipmentUnits||[]).filter(row=>row.id===fn.unitId):[],unit=units.length===1?units[0]:null;
      if(!fn||!unit||fn.kind!==value.direction)return fail();
      const owners=new Set([unit.location?.markId]);
      const located=project.routingNodes?.find(row=>row.id===unit.location?.routingNodeId);
      if(unit.location?.routingNodeId!=null&&!located||located?.host?.markId&&!electricalMarkIsPhysical(project,located.host.markId))return fail();
      if(located?.host?.markId)owners.add(located.host.markId);
      for(const owned of project.routingNodes||[])if(owned.data?.equipmentUnitId===unit.id&&owned.host?.markId)owners.add(owned.host.markId);
      for(const end of fn.endpoints||[]){
        const owner=project.routingNodes?.find(row=>row.id===end.nodeId),endpoint=owner?.ports?.find(row=>row.id===end.portId);
        if(!endpoint||owner.data?.equipmentUnitId!=null&&owner.data.equipmentUnitId!==unit.id||owner.host?.markId&&!electricalMarkIsPhysical(project,owner.host.markId))return fail();
        if(owner.host?.markId)owners.add(owner.host.markId);
      }
      if(!owners.has(value.moduleMarkId)||unit.location?.markId&&!electricalMarkIsPhysical(project,unit.location.markId))return fail();
      const signals=(fn.endpoints||[]).filter(end=>end.signal!=null).map(end=>end.signal);
      if(value.signal!=null&&signals.length&&!signals.includes(value.signal))return fail();
    }
    next.ioBinding=value;
  }
  if(routingInputStamp(next)===routingInputStamp(port))return {patch:null,problems:[]};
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
  // Контактная модель проекта: проверка QF идёт по общему графу реальных
  // проводников и клемм, а не по одним портам. Старый проект без контактной
  // модели остаётся на прежнем портовом графе (совместимость).
  const contactGraph=routingContactMode(project)?routingContactGraph(project):null;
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
    const context=contactGraph?{project,graph:contactGraph,wires:contactGraph.wires.filter(wire=>wire.lineId===line.id),line,problems:contactGraph.problems}:null;
    const graph=new Map(),attach=(a,b)=>{if(a&&b){if(!graph.has(a))graph.set(a,new Set());graph.get(a).add(b);}};
    if(!context)for(const cable of project.routingCables||[]) {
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
      if(endpoints.length===0){
        // Нет назначенного порта: это не разрыв. Вторичный потребитель за
        // драйвером, терморегулятором или реле проверяется через устройство;
        // без данных о такой связи честно остаётся незавершённостью.
        if (!sourceValid || !context || !electricalSecondaryConnected(context,nodes,marks,row,consumer.markId)) {
          add(electricalConsumerDevice(project,consumer.markId,row.consumerMarkIds)?"consumerThroughDevice":"consumerPortMissing",cr,"connection","incomplete");
        }
      }else if(context){
        const endpoint=assigned.find(end=>key(end)===endpoints[0]) || assigned[0];
        const supply=electricalContactSupply(context,endpoint);
        if(supply.status==="contactsUnknown")add("consumerContactsMissing",cr,"connection","incomplete");
        else if(supply.status==="sourceUnknown"||supply.status==="sourceDataMissing")add("sourceContactsMissing",refs,"connection","incomplete");
        else if(supply.status==="switchingUnknown") {
          const problems=(supply.switching?.switches||[]).flatMap(sw=>(sw.problems||[]).map(problem=>({problem,functionId:sw.functionId})));
          for(const row of problems)add(row.problem,[...cr,projectElectricalRef("equipmentFunctions",row.functionId)],"switching","incomplete");
          if(!problems.length)add("switchingUnknown",cr,"connection","incomplete");
        }
        else if(supply.status==="broken")add("groupDisconnected",cr,"connection","error");
      }else if(!reached.has(endpoints[0]))add("groupDisconnected",cr,"connection","error");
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
  return [...out,...equipmentProjectChecks(project)];
}
