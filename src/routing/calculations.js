import { routingContactSnapshot, routingContactMode, routingLineContacts, routingPortConductors, routingConductorPath } from "./contactPaths.js";
import { routingContactKey } from "./terminals.js";
import { electricalNodeLoad } from "./electricalProject.js";
import { pointInOutline } from "../model.js";
import { buildRoutingGeometry, routingCablePath, routingLedGeometry, routingPointWorld } from "./geometry.js";
import { routingInputStamp, routingIssue, ROUTING_PROFILE_FIELDS, ROUTING_ELECTRICAL_FIELDS, routingConstraintValid, registerRoutingPlacementValidator } from "./model.js";
import { routingRuleSet, lookupRoutingTable, routingCalculationCheck } from "./rules.js";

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
      if(line.topology==='classic'&&project.routingNodes?.find(n=>n.id===member.nodeId)?.ports?.find(p=>p.id===member.portId)?.kind!=='load')continue;
      const node=project.routingNodes?.find(n=>n.id===member.nodeId),key=node?.host?.markId&&node.host.markId!=="0"?"mark:"+node.host.markId:"node:"+member.nodeId;
      if(seen.has(key))continue;seen.add(key);
      if(node?.kind === "junction")continue;
      const resolved=electricalNodeLoad(project,node,line),snapshot=resolved.snapshot;
      for(const field of resolved.missing||[])missing.push("nodes."+member.nodeId+"."+field);
      if(resolved.origin === "mark" && (snapshot?.source?.status !== "verified" || !snapshot?.source?.document))missing.push("nodes."+member.nodeId+".electricalStatus");
      if(snapshot?.family==="load")entries.push({nodeId:node.id,equipmentId:resolved.equipmentId||snapshot.equipmentId||node.data?.equipmentId||null,quantity:resolved.quantity??1,snapshot:structuredClone(snapshot)});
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
  const input={version:1,selection:structuredClone(chosen),cables,lines,...(project.routingTerminals?.length?{terminals:structuredClone(project.routingTerminals)}:{}),nodes:structuredClone(project.routingNodes||[]),segments:structuredClone(project.routingSegments||[]),
    sections:(project.routingLedSections||[]).map(section=>({...structuredClone(section),geometry:routingLedGeometry(project,section.id,geometry)})),settings:structuredClone(project.routingSettings||{}),geometryProblems:problems};
  if(routingContactMode(project))input.contactNetwork=structuredClone(routingContactSnapshot(project));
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

export const ROUTING_ELECTRICAL_METHOD = 'electrical-1.0.1';
const electricalMethod=input=>routingContactMode(input)?'electrical-1.1.0':ROUTING_ELECTRICAL_METHOD;
const electricalNumber=value=>typeof value==='number'&&Number.isFinite(value);
const electricalPositive=value=>electricalNumber(value)&&value>0;
const electricalNonnegative=value=>electricalNumber(value)&&value>=0;
const electricalRef=(collection,id)=>({collection,id});
const electricalValue=(name,value,unit)=>({name,value:value??null,unit});
const electricalUnique=values=>[...new Set(values)];
function electricalStatus(checks) {
  return checks.some(c=>c.status==='fail')?'invalid':checks.some(c=>c.status==='incomplete')?'partial':'complete';
}
function electricalLoad(line,ruleSet) {
  const refs=[electricalRef('routingLines',line.id)],checks=[],entries=[];
  const add=detail=>{const check=routingCalculationCheck(ruleSet,'load',{refs,...detail});checks.push(check);return check;};
  if(line.load?.inactiveReason==='noConnectedCable'){
    add({status:'notApplicable',applicability:'notApplicable',reason:'reserveNoLoad',value:0,unit:'A'});
    return {loadA:0,entries,checks,inactive:true};
  }
  for(const field of line.load?.missing||[])add({missing:[field],reason:'missingInput'});
  if(!line.load?.entries?.length&&!checks.length)add({missing:['load.entries']});
  for(const [index,entry] of (line.load?.entries||[]).entries()){
    const d=entry.snapshot?.data||{},missing=[],bad=[];
    const require=(name,valid)=>{if(d[name]==null)missing.push('load.entries.'+index+'.'+name);else if(!valid(d[name]))bad.push(name);};
    require('network',v=>['singlePhaseAC','balancedThreePhaseAC'].includes(v));
    require('inputKind',v=>['activeInput','activeOutput','current'].includes(v));
    require('voltageV',electricalPositive);
    require('simultaneity',v=>electricalNonnegative(v)&&v<=1);
    if(d.network==='balancedThreePhaseAC'&&d.balanced!==true)missing.push('load.entries.'+index+'.balanced');
    if(d.inputKind==='current')require('currentA',electricalNonnegative);
    else {
      require('powerW',electricalNonnegative);require('cosPhi',v=>electricalPositive(v)&&v<=1);
      if(d.inputKind==='activeOutput')require('efficiency',v=>electricalPositive(v)&&v<=1);
    }
    if(!electricalNonnegative(entry.quantity))missing.push('load.entries.'+index+'.quantity');
    const inputNames=['inputKind','network','powerW','currentA','voltageV','cosPhi','efficiency','simultaneity','balanced'];
    const units={powerW:'W',currentA:'A',voltageV:'V',cosPhi:'1',efficiency:'1',simultaneity:'1'};
    const inputs=inputNames.map(name=>electricalValue(name,d[name],units[name]||'category'));
    if(entry.snapshot?.source)inputs.push(electricalValue('passportSource',entry.snapshot.source,'document'));
    const unsupported=bad.some(name=>name==='network'||name==='inputKind');
    if(missing.length||bad.length){add({inputs,missing:[...missing,...bad.map(name=>'load.entries.'+index+'.'+name)],status:bad.length&&!unsupported?'fail':'incomplete',reason:unsupported?'unsupportedNetwork':bad.length?'invalidInput':'missingInput'});entries.push({...entry,loadA:null,data:d});continue;}
    const loadA=(d.inputKind==='current'?d.currentA:d.powerW/((d.network==='balancedThreePhaseAC'?Math.sqrt(3):1)*d.voltageV*d.cosPhi*(d.inputKind==='activeOutput'?d.efficiency:1)))*entry.quantity*d.simultaneity;
    add({inputs,value:loadA,unit:'A',status:'pass',reason:'calculated',missing:[]});entries.push({...entry,loadA,data:d});
  }
  const known=entries.length&&entries.every(e=>e.loadA!==null)&&!(line.load?.missing||[]).length;
  const same=known&&entries.every(e=>e.data.network===entries[0].data.network&&e.data.voltageV===entries[0].data.voltageV);
  if(known&&!same)add({reason:'mixedNetworks',missing:['load.networkCompatibility']});
  const aggregate=same?electricalPhasor(entries):null;
  if(same&&entries.length>1&&!aggregate)add({reason:'missingPowerFactor',missing:['load.cosPhi']});
  return {loadA:same?(aggregate?aggregate.currentA:entries.length===1?entries[0].loadA:null):null,entries,checks,network:same?entries[0].data.network:null,voltageV:same?entries[0].data.voltageV:null,inactive:false};
}

export function calculateCircuit(input,ruleSet=routingRuleSet()) {
  const checks=[],lines=[];
  electricalValidateInput(input,ruleSet,checks);
  for(const line of input?.lines||[]){
    if(line.system!=='power')continue;
    const load=electricalLoad(line,ruleSet);checks.push(...load.checks);
    const detail=load.inactive?{}:electricalCircuitChecks(input,line,load,ruleSet,checks);
    lines.push({ref:electricalRef('routingLines',line.id),label:line.label,loadA:load.loadA,network:load.network,voltageV:load.voltageV,inactive:load.inactive,...detail});
  }
  if(!lines.length)checks.push(routingCalculationCheck(ruleSet,'load',{missing:['powerLines'],reason:'noPowerLines'}));
  const applicable=lines.some(line=>!line.inactive),status=electricalStatus(checks);
  return {status:status==='complete'&&!applicable?'partial':status,values:{applicable,loadA:lines.length===1?lines[0].loadA:null,lines},checks,missing:electricalUnique([...checks.flatMap(c=>c.missing),...(!applicable?['activePowerCircuit']:[])]),assumptions:[],methodVersion:electricalMethod(input),inputStamp:routingInputStamp(input),ruleSet:{id:ruleSet?.id||null,version:ruleSet?.version||null}};
}

const ELECTRICAL_UNITS=Object.freeze({material:'category',insulation:'category',method:'category',sectionMm2:'mm²',phaseSectionMm2:'mm²',loadedConductors:'count',frequencyHz:'Hz',ambientC:'°C',calibrationC:'°C',circuits:'count',soilThermalKmW:'K·m/W',depthMm:'mm',thirdHarmonicPercent:'%',ratedA:'A',breakingCapacityA:'A',ratedVoltageV:'V',u0V:'V',deltaMa:'mA',durationS:'s',testMultiplier:'1'});
function electricalContext(ruleSet,checks,refs){
  const add=(ruleId,detail)=>{const check=routingCalculationCheck(ruleSet,ruleId,{refs,...detail});checks.push(check);return check;};
  const table=(ruleId,id,query,scopeRefs=refs)=>{
    const found=lookupRoutingTable(id,query,ruleSet);
    add(ruleId,{refs:scopeRefs,inputs:[...Object.entries(query).map(([name,value])=>electricalValue(name,value,ELECTRICAL_UNITS[name]||ruleSet?.rules?.find(r=>r.id===ruleId)?.units?.[name]||(typeof value==='boolean'?'boolean':typeof value==='number'?'1':'category'))),electricalValue('table',found.clause,'clause')],
      ...(found.source?{source:found.source,sources:[found.source]}:{}),...(found.clause?{clauses:[found.clause]}:{}),value:found.value,unit:found.unit,status:found.status==='value'?'pass':'incomplete',reason:found.status==='value'?'tableValue':found.reason,missing:found.missing.map(key=>id+'.'+key),applicability:found.status==='unsupported'?'unsupported':'applicable'});
    return found.status==='value'?found.value:null;
  };
  return {add,table};
}
function electricalSource(snapshot){return typeof snapshot?.source?.document==='string'&&!!snapshot.source.document.trim();}
function electricalCoreRole(core){
  const f=String(core?.function||'').toLowerCase();
  return ['l','l1','l2','l3','phase','switchedphase','traveller1','traveller2'].includes(f)?'phase':['n','neutral'].includes(f)?'neutral':['pe','earth'].includes(f)?'earth':null;
}
function electricalAmpacity(input,line,cable,load,ctx,usage=null){
  const e={...input.settings?.electrical,...line.settings?.electrical},p=cable.profileSnapshot,d=p?.data||{},all=d.cores||[];
  const refs=[electricalRef('routingLines',line.id),electricalRef('routingCables',cable.id)];
  const loaded=usage?.cores||all.filter(c=>['phase','neutral'].includes(electricalCoreRole(c))&&(load.network!=='balancedThreePhaseAC'||electricalCoreRole(c)!=='neutral'));
  const actualCount=usage?.count??(load.network==='balancedThreePhaseAC'?3:2),n=d.loadedConductors??([2,3].includes(actualCount)?actualCount:null);
  if(![2,3].includes(n)||n<actualCount)ctx.add('ampacity',{refs,status:n!==null&&n<actualCount?'fail':'incomplete',reason:'loadedConductorScope',missing:['profileSnapshot.loadedConductors'],inputs:[electricalValue('actualLoadedConductors',actualCount,'count'),electricalValue('loadedConductors',n,'count')]});
  const section=loaded.length&&loaded.every(c=>electricalPositive(c.sectionMm2))?Math.min(...loaded.map(c=>c.sectionMm2)):null;
  if(!loaded.length||section===null)ctx.add('ampacity',{refs,missing:['profileSnapshot.cores'],reason:'missingConductors'});
  const currents=[];
  if(!cable.walk?.length)ctx.add('ampacity',{refs,missing:['walk.installationProfileSnapshot'],reason:'missingInstallation'});
  for(const step of cable.walk||[]){
    const segment=input.segments?.find(s=>s.id===step.segmentId),snapshot=segment?.installationProfileSnapshot,a=snapshot?.data||{};
    const segmentRefs=[...refs,electricalRef('routingSegments',step.segmentId)];
    const expectedMedium=['D1'].includes(a.method)?'groundDuct':a.method==='D2'?'groundDirect':'air';
    const compatible=a.medium===expectedMedium;
    if(!compatible)ctx.add('installation',{refs:segmentRefs,status:a.medium?'fail':'incomplete',missing:a.medium?[]:['installation.medium'],reason:'installationMedium'});
    const thermalKnown=a.thermalInsulation==='none'||a.thermalInsulation==='methodIncluded';
    if(!thermalKnown)ctx.add('installation',{refs:segmentRefs,missing:['installation.thermalInsulation'],reason:'thermalInsulationUnknown'});
    const tableId=(d.insulation==='PVC'?'ampacityPvc':d.insulation==='XLPE_EPR'?'ampacityXlpe':'unsupportedAmpacity')+n;
    const base=ctx.table('ampacity',tableId,{material:d.material,sectionMm2:section,method:a.method,continuousDuty:e.continuousDuty,frequencyHz:e.frequencyHz,installationConfirmed:a.confirmed,conductorShapeConfirmed:d.conductorShapeConfirmed},segmentRefs);
    function factor(field,ruleId,tableId,query){
      if(a[field]!=null){
        const ok=electricalPositive(a[field])&&electricalSource(snapshot)&&a.confirmed===true;
        ctx.add(ruleId,{refs:segmentRefs,inputs:[electricalValue(field,a[field],'1'),electricalValue('passportSource',snapshot?.source,'document')],value:ok?a[field]:null,unit:'1',status:ok?'pass':'incomplete',reason:ok?'documentedFactor':'missingSource',missing:ok?[]:['installation.'+field+'.source']});return ok?a[field]:null;
      }
      return ctx.table(ruleId,tableId,query,segmentRefs);
    }
    const temperature=factor('temperatureFactor','temperature',a.medium==='air'?'temperatureAir':'temperatureGround',{insulation:d.insulation,ambientC:a.ambientC,medium:a.medium});
    const grouping=factor('groupingFactor','grouping','groupingAir',{medium:a.medium,method:a.method,arrangement:a.arrangement,circuits:a.circuits,sameType:a.sameType,equallyLoaded:a.equallyLoaded,spacingConditionConfirmed:a.spacingConditionConfirmed});
    const soil=['D1','D2'].includes(a.method)?ctx.table('temperature','soilResistivity',{method:a.method,soilThermalKmW:a.soilThermalKmW,depthMm:a.depthMm,soilDrying:a.soilDrying},segmentRefs):1;
    const value=compatible&&thermalKnown&&[base,temperature,grouping,soil].every(electricalPositive)?base*temperature*grouping*soil:null;
    currents.push(value);
    ctx.add('ampacity',{refs:segmentRefs,inputs:[electricalValue('baseA',base,'A'),electricalValue('temperatureFactor',temperature,'1'),electricalValue('groupingFactor',grouping,'1'),electricalValue('soilFactor',soil,'1'),electricalValue('sectionMm2',section,'mm²'),electricalValue('loadedConductors',n,'count')],value,unit:'A',status:value===null?'incomplete':'pass',reason:value===null?'missingAmpacity':'calculated',missing:value===null?['ampacity.'+cable.id+'.'+step.segmentId]:[]});
  }
  const ampacityA=currents.length&&currents.every(electricalPositive)?Math.min(...currents):null;
  const min=ctx.table('minimumSection','minimumSection',{material:d.material,purpose:e.purpose,building:e.building},refs);
  ctx.add('minimumSection',{refs,inputs:[electricalValue('sectionMm2',section,'mm²')],limit:min,value:section,unit:'mm²',status:min===null||section===null?'incomplete':section>=min?'pass':'fail',reason:min===null?'outsideScope':section>=min?'withinLimit':'sectionTooSmall',missing:section===null?['profileSnapshot.cores.sectionMm2']:[]});
  return {ref:electricalRef('routingCables',cable.id),ampacityA,sectionMm2:section};
}
function electricalOvercurrent(protection){
  const d=protection?.data||{};
  return d.kind==='rccb'?{...d,kind:'mcb',standard:d.scpdStandard,curve:d.scpdCurve,ratedA:d.scpdRatedA,settingA:null,I2A:d.scpdI2A,breakingCapacityA:d.scpdBreakingCapacityA,poles:d.scpdPoles,timeCurve:d.scpdTimeCurve}:d;
}
function electricalDeviceCurve(e,d,ctx){
  const standard=(d.standard||'').replace(/[^0-9]/g,'');
  const proper=d.kind==='mcb'&&standard.startsWith('60898')||d.kind==='rcbo'&&standard.startsWith('61009');
  if(!proper){ctx.add('overload',{missing:['protection.standard'],reason:'unsupportedDevice',applicability:'unsupported'});return null;}
  return ctx.table('overload',d.kind==='mcb'?'mcbCurve':'rcboCurve',{curve:d.curve,testConditionsConfirmed:d.conditionsConfirmed,sinusoidal:e.sinusoidal,calibrationC:d.calibrationC,frequencyHz:e.frequencyHz,ratedA:d.ratedA,ratedVoltageV:d.ratedVoltageV,breakingCapacityA:d.breakingCapacityA});
}
function electricalCircuitChecks(input,line,load,ruleSet,checks){
  const refs=[electricalRef('routingLines',line.id)],ctx=electricalContext(ruleSet,checks,refs),e={...input.settings?.electrical,...line.settings?.electrical};
  const cables=(input.cables||[]).filter(c=>c.status==='connected'&&c.roles.some(r=>r.lineId===line.id));
  const groups=line.topology==='classic'?electricalClassicPaths(input,line,load,ctx):electricalGraphPaths(input,line,load,ctx);
  const usages=new Map();
  for(const group of groups){const byCable=new Map();for(const consumer of group.consumers)for(const wire of [...consumer.forward,...(load.network==='balancedThreePhaseAC'?[]:consumer.neutral)]){if(!byCable.has(wire.cable.id))byCable.set(wire.cable.id,new Set());const cores=load.network==='balancedThreePhaseAC'?(wire.cable.profileSnapshot?.data?.cores||[]).filter(core=>electricalCoreRole(core)==='phase'):[wire.core];for(const core of cores)if(core)byCable.get(wire.cable.id).add(core);}
    for(const [id,cores] of byCable){const old=usages.get(id);usages.set(id,{count:Math.max(old?.count||0,cores.size),cores:[...new Set([...(old?.cores||[]),...cores])]});}
  }
  const cableResults=cables.map(c=>electricalAmpacity(input,line,c,load,ctx,usages.get(c.id)));
  for(const cable of cables)if(cable.roles.filter(role=>input.lines.some(l=>l.id===role.lineId&&l.system==='power')).length>1)ctx.add('ampacity',{refs:[electricalRef('routingCables',cable.id)],reason:'sharedPowerCable',missing:['combinedCircuitAmpacity'],applicability:'unsupported'});
  const ampacityA=cableResults.length&&cableResults.every(c=>c.ampacityA!==null)?Math.min(...cableResults.map(c=>c.ampacityA)):null;
  const passport=line.settings?.protectionSnapshot,d=electricalOvercurrent(passport),curve=electricalDeviceCurve(e,d,ctx);
  const nominal=electricalPositive(d.settingA)?d.settingA:electricalPositive(d.ratedA)?d.ratedA:null;
  const I2A=electricalPositive(d.I2A)&&electricalSource(passport)?d.I2A:curve&&nominal===d.ratedA?curve.I2Multiplier*d.ratedA:null;
  const complete=[load.loadA,nominal,ampacityA,I2A].every(electricalNonnegative),ok=complete&&load.loadA<=nominal&&nominal<=ampacityA&&I2A<=1.45*ampacityA;
  ctx.add('overload',{inputs:[electricalValue('Ib',load.loadA,'A'),electricalValue('InOrIr',nominal,'A'),electricalValue('Iz',ampacityA,'A'),electricalValue('I2',I2A,'A')],value:load.loadA,limit:ampacityA,unit:'A',status:complete?ok?'pass':'fail':'incomplete',reason:complete?ok?'withinLimit':'overloadLimit':'missingInput',missing:complete?[]:[...(!electricalPositive(nominal)?['protectionSnapshot']:[]),...(ampacityA===null?['ampacity']:[]),...(I2A===null?['protection.I2A']:[])]});

  const voltage=electricalVoltage(input,line,load,ctx,groups);
  electricalConductors(input,line,load,ctx,cables);
  const fault=electricalFault(input,line,load,ctx,groups);
  const protection=electricalProtection(input,line,load,ctx,ruleSet,curve,fault,cables);
  return {ampacityA,cables:cableResults,...voltage,...fault,...protection};
}

function electricalEndpointKey(end){return end?.nodeId+':'+(end?.portId||'');}
function electricalPickCore(cable,role,wanted){
  const cores=cable.profileSnapshot?.data?.cores||[];
  const mapped=role?.coreMap?.filter(row=>electricalCoreRole({function:row.function})===wanted)||[];
  if(mapped.length){
    const first=mapped[0];
    const found=first.core?cores.filter(c=>c.label===first.core):cores.filter(c=>c.function===first.function);
    return found.length===1?found[0]:null;
  }
  const found=cores.filter(c=>electricalCoreRole(c)===wanted);
  return wanted==='phase'?found[0]||null:found.length===1?found[0]:null;
}
function electricalContactProblems(context,ctx){
  for(const problem of context.problems)ctx.add('voltageDrop',{refs:problem.refs,status:problem.severity==='error'?'fail':'incomplete',reason:problem.code,missing:[problem.field||'contactNetwork']});
  return context.problems.length>0;
}
function electricalContactPaths(input,line,load,ctx){
  const context=routingLineContacts(input,line);
  if(electricalContactProblems(context,ctx))return [];
  const cables=new Map((input.cables||[]).map(cable=>[cable.id,cable])),consumers=[];
  let failed=false;
  for(const [index,entry] of load.entries.entries()){
    const members=(line.members||[]).filter(end=>entry.nodeId?end.nodeId===entry.nodeId:line.members.length===1);
    const end=members.length===1?members[0]:null;
    const sourceFunctions=[...routingPortConductors(context,line.source).keys()];
    const phases=sourceFunctions.filter(fn=>fn==='phase'||/^L[123]$/.test(fn)||/^phase[123]$/.test(fn));
    const needed=load.network==='balancedThreePhaseAC'?3:1;
    const neutralNeeded=load.network!=='balancedThreePhaseAC'||end&&routingPortConductors(context,end).has('neutral');
    const functions=[...phases,...(neutralNeeded?['neutral']:[]),'earth'];
    const paths=end?functions.map(fn=>({function:fn,...routingConductorPath(context,line.source,end,fn)})):[];
    if(phases.length!==needed||!end||paths.some(path=>path.status!=='complete')){
      ctx.add('voltageDrop',{reason:'contactPathMissing',missing:['load.entries.'+index+'.conductorPaths'],inputs:[electricalValue('conductors',paths.map(path=>({function:path.function,status:path.status})),'contacts')]});failed=true;continue;
    }
    const phasePaths=paths.filter(path=>phases.includes(path.function));
    if(needed===3&&new Set(phasePaths.map(path=>JSON.stringify(path.wires.map(wire=>wire.cableId)))).size!==1){ctx.add('voltageDrop',{reason:'unequalPhaseImpedance',missing:['contactNetwork.balancedPhasePaths'],applicability:'unsupported'});failed=true;continue;}
    const convert=path=>path.wires.map(wire=>{const cable=cables.get(wire.cableId),cores=cable?.profileSnapshot?.data?.cores||[];return {cable,core:cores.find(core=>core.label===wire.core)};});
    const forward=convert(phasePaths[0]),neutral=neutralNeeded?convert(paths.find(path=>path.function==='neutral')):[],earth=convert(paths.find(path=>path.function==='earth'));
    if([...forward,...neutral,...earth].some(wire=>!wire.cable||!wire.core)){ctx.add('voltageDrop',{reason:'contactPathMissing',missing:['selectedCables.conductorPassports']});failed=true;continue;}
    consumers.push({entry,index,forward,neutral,earth});
  }
  return failed?[]:[{variant:0,consumers}];
}
function electricalGraphPaths(input,line,load,ctx){
  if(routingContactMode(input,line))return electricalContactPaths(input,line,load,ctx);
  const graph=new Map(),root=electricalEndpointKey(line.source),cables=(input.cables||[]).filter(c=>c.status==='connected'&&c.roles.some(r=>r.lineId===line.id));
  const connect=(a,b,edge)=>{if(!graph.has(a))graph.set(a,[]);graph.get(a).push({to:b,...edge});};
  for(const cable of cables){const role=cable.roles.find(r=>r.lineId===line.id),from=electricalEndpointKey(role.coreMap[0]?.from||cable.from),to=electricalEndpointKey(role.coreMap[0]?.to||cable.to);connect(from,to,{cable,role});connect(to,from,{cable,role});}
  const paths=new Map([[root,[]]]),queue=[root];let cycle=false;
  for(const node of queue)for(const edge of graph.get(node)||[]){
    const previous=paths.get(node).at(-1);if(previous?.cable.id===edge.cable.id)continue;
    if(paths.has(edge.to)){cycle=true;continue;}paths.set(edge.to,[...paths.get(node),edge]);queue.push(edge.to);
  }
  if(cycle){ctx.add('voltageDrop',{missing:['electricalTopology'],reason:'electricalCycle',applicability:'unsupported'});return [];}
  const members=(line.members||[]).filter(m=>line.topology!=='classic'||input.nodes?.find(n=>n.id===m.nodeId)?.ports?.find(p=>p.id===m.portId)?.kind==='load');
  const consumers=[];
  for(const [index,entry] of load.entries.entries()){
    const end=entry.nodeId?members.find(m=>m.nodeId===entry.nodeId):members.length===1?members[0]:null;
    if(!end||!paths.has(electricalEndpointKey(end))){ctx.add('voltageDrop',{missing:[entry.nodeId?'load.entries.'+index+'.electricalPath':'load.overrideDistribution'],reason:'missingElectricalPath'});continue;}
    const path=paths.get(electricalEndpointKey(end));
    consumers.push({entry,index,forward:path.map(edge=>({cable:edge.cable,core:electricalPickCore(edge.cable,edge.role,'phase')})),neutral:path.map(edge=>({cable:edge.cable,core:electricalPickCore(edge.cable,edge.role,'neutral')})),earth:path.map(edge=>({cable:edge.cable,core:electricalPickCore(edge.cable,edge.role,'earth')}))});
  }
  return [{variant:0,consumers}];
}
function electricalImpedance(cable,core,length,ctx,fault=false){
  const data=cable.profileSnapshot?.data||{},temp=fault?core?.faultTemperatureC:core?.temperatureC,missing=[];
  const need=(name,value,valid)=>{if(!valid(value))missing.push(name);};
  need('profileSnapshot.cores.r20OhmKm',core?.r20OhmKm,electricalNonnegative);need('profileSnapshot.cores.xOhmKm',core?.xOhmKm,electricalNonnegative);
  need('profileSnapshot.cores.'+(fault?'faultTemperatureC':'temperatureC'),temp,electricalNumber);
  need('electricalM',length,electricalNonnegative);
  if(!electricalSource(cable.profileSnapshot))missing.push('profileSnapshot.source.document');
  if(temp!==20){
    need('profileSnapshot.cores.alphaPerC',core?.alphaPerC,electricalNonnegative);
    if(data.resistanceModelConfirmed!==true||!electricalNumber(data.resistanceMinC)||!electricalNumber(data.resistanceMaxC)||temp<data.resistanceMinC||temp>data.resistanceMaxC)missing.push('profileSnapshot.resistanceModelConfirmed');
  }
  const r=missing.length?null:core.r20OhmKm/1000*(temp===20?1:1+core.alphaPerC*(temp-20));
  const x=missing.length?null:core.xOhmKm/1000;
  ctx.add('resistance',{refs:[electricalRef('routingCables',cable.id)],inputs:[electricalValue('core',core?.label,'label'),electricalValue('r20OhmM',core?.r20OhmKm==null?null:core.r20OhmKm/1000,'Ω/m'),electricalValue('alphaPerC',core?.alphaPerC,'1/°C'),electricalValue('temperatureC',temp,'°C'),electricalValue('xOhmM',x,'Ω/m'),electricalValue('lengthM',length,'m'),electricalValue('passportSource',cable.profileSnapshot?.source,'document')],value:r,unit:'Ω/m',status:missing.length?'incomplete':r<0?'fail':'pass',reason:missing.length?'missingResistance':r<0?'invalidInput':'calculated',missing});
  return {rOhm:r===null||r<0?null:r*length,xOhm:x===null?null:x*length};
}
function electricalPhasor(entries){
  if(!entries.length)return {real:0,imaginary:0,currentA:0};
  if(entries.some(e=>!electricalNonnegative(e.loadA)||!electricalPositive(e.data.cosPhi)||e.data.cosPhi>1))return null;
  const real=entries.reduce((n,e)=>n+e.loadA*e.data.cosPhi,0);const imaginary=entries.reduce((n,e)=>n+e.loadA*Math.sqrt(Math.max(0,1-e.data.cosPhi**2)),0);
  return {real,imaginary,currentA:Math.hypot(real,imaginary)};
}
function electricalVoltage(input,line,load,ctx,groups){
  const e={...input.settings?.electrical,...line.settings?.electrical};const quantities=calculateCableQuantities(input),lengths=new Map(quantities.cables.map(c=>[c.cableId,c.electricalM]));
  const impedance=new Map(),paths=[],currents=new Map();
  const impedanceFor=(wire)=>{const key=wire.cable.id+':'+wire.core?.label;if(!impedance.has(key))impedance.set(key,electricalImpedance(wire.cable,wire.core,lengths.get(wire.cable.id),ctx));return impedance.get(key);};
  for(const group of groups){
    const flows=new Map();
    for(const consumer of group.consumers)for(const wire of [...consumer.forward,...(load.network==='balancedThreePhaseAC'?[]:consumer.neutral)]){
      const key=wire.cable.id+':'+wire.core?.label;if(!flows.has(key))flows.set(key,[]);flows.get(key).push(consumer.entry);
    }
    for(const [key,entries] of flows){const phasor=electricalPhasor(entries);currents.set(key,phasor===null?null:Math.max(currents.get(key)||0,phasor.currentA));}
    for(const consumer of group.consumers){
      let drop=0;const wires=[...consumer.forward,...(load.network==='balancedThreePhaseAC'?[]:consumer.neutral)],parts=[];
      for(const wire of wires){const z=impedanceFor(wire),phasor=electricalPhasor(flows.get(wire.cable.id+':'+wire.core?.label)||[]);
        const value=phasor&&z.rOhm!==null&&z.xOhm!==null?(phasor.real*z.rOhm+phasor.imaginary*z.xOhm)*(load.network==='balancedThreePhaseAC'?Math.sqrt(3):1):null;
        if(value===null)drop=null;else if(drop!==null)drop+=value;
        parts.push({ref:electricalRef('routingCables',wire.cable.id),core:wire.core?.label||null,lengthM:lengths.get(wire.cable.id),currentA:phasor?.currentA??null,rOhm:z.rOhm,xOhm:z.xOhm,dropV:value});
      }
      paths.push({variant:group.variant,loadIndex:consumer.index,dropV:drop,parts});
    }
  }
  const local=paths.length&&paths.every(p=>p.dropV!==null)?Math.max(...paths.map(p=>p.dropV)):null;
  const upstream=electricalNonnegative(e.upstreamDropV)?e.upstreamDropV:null;
  const total=local!==null&&upstream!==null?local+upstream:null;
  const percent=total!==null&&electricalPositive(load.voltageV)?total/load.voltageV*100:null;
  const tableLimit=ctx.table('voltageDrop','voltageDropLimit',{purpose:e.purpose==='lighting'?'lighting':['socket','apartmentFeeder','gasStoveRiser','singlePhaseStove'].includes(e.purpose)?'other':e.purpose,origin:e.voltageOrigin,steadyState:e.continuousDuty});
  const lengthKnown=electricalNonnegative(e.supplyLengthM),extra=lengthKnown?Math.min(0.5,Math.max(0,e.supplyLengthM-100)*0.005):null;
  const loadLimits=load.entries.map(entry=>entry.data.voltageDropPercent).filter(electricalNonnegative);
  const limit=tableLimit!==null&&extra!==null?Math.min(tableLimit+extra,...loadLimits):null;
  const missing=[...(local===null?['voltageDrop.path']:[]),...(upstream===null?['electrical.upstreamDropV']:[]),...(!lengthKnown?['electrical.supplyLengthM']:[]),...(limit===null?['voltageDrop.limit']:[])];
  const hasPf=load.entries.every(entry=>electricalPositive(entry.data.cosPhi)&&entry.data.cosPhi<=1);
  if(!hasPf)missing.push('load.cosPhi');
  ctx.add('voltageDrop',{inputs:[electricalValue('localDropV',local,'V'),electricalValue('upstreamDropV',upstream,'V'),electricalValue('voltageV',load.voltageV,'V'),electricalValue('supplyLengthM',e.supplyLengthM,'m'),electricalValue('lengthIncrement',extra,'%'),electricalValue('passportLimits',loadLimits,'%')],value:percent,limit,unit:'%',status:missing.length?'incomplete':percent<=limit?'pass':'fail',reason:missing.length?'missingVoltageDrop':percent<=limit?'withinLimit':'voltageDropLimit',missing});
  return {voltageDropV:local,upstreamDropV:upstream,totalVoltageDropV:total,voltageDropPercent:percent,voltageDropLimitPercent:limit,voltagePaths:paths,coreCurrents:[...currents].map(([key,currentA])=>{const [id,...label]=key.split(':');return {ref:electricalRef('routingCables',id),core:label.join(':'),currentA};})};
}

function electricalConductors(input,line,load,ctx,cables){
  const e={...input.settings?.electrical,...line.settings?.electrical};
  const unsupported=load.entries.some(row=>row.data.thirdHarmonicPercent>0)||e.significantHigherHarmonics===true||e.sinusoidal===false;
  const unknown=load.entries.some(row=>!electricalNonnegative(row.data.thirdHarmonicPercent))||e.significantHigherHarmonics==null||e.sinusoidal==null;
  ctx.add('neutral',{inputs:[electricalValue('thirdHarmonicPercent',load.entries.map(row=>row.data.thirdHarmonicPercent??null),'%'),electricalValue('significantHigherHarmonics',e.significantHigherHarmonics,'boolean'),electricalValue('sinusoidal',e.sinusoidal,'boolean')],status:unsupported||unknown?'incomplete':'pass',applicability:unsupported?'unsupported':'applicable',reason:unsupported?'harmonicModelRequired':unknown?'missingHarmonics':'sinusoidalModel',missing:unsupported?['harmonicCalculationModel']:unknown?['load.thirdHarmonicPercent','electrical.sinusoidal','electrical.significantHigherHarmonics']:[]});
  for(const cable of cables){
    const data=cable.profileSnapshot?.data||{},cores=data.cores||[],phase=cores.filter(c=>electricalCoreRole(c)==='phase'),neutral=cores.filter(c=>electricalCoreRole(c)==='neutral'),earth=cores.filter(c=>electricalCoreRole(c)==='earth');
    const refs=[electricalRef('routingLines',line.id),electricalRef('routingCables',cable.id)];
    const referencePhase=phase.length?phase:line.topology==='classic'?cables.flatMap(c=>c.profileSnapshot?.data?.cores||[]).filter(c=>electricalCoreRole(c)==='phase'):[];
    const phaseSection=referencePhase.length&&referencePhase.every(c=>electricalPositive(c.sectionMm2))?Math.max(...referencePhase.map(c=>c.sectionMm2)):null;
    const ratedKnown=electricalPositive(data.ratedVoltageV)&&electricalPositive(load.voltageV);
    ctx.add('installation',{refs,inputs:[electricalValue('ratedVoltageV',data.ratedVoltageV,'V')],value:data.ratedVoltageV??null,limit:load.voltageV,unit:'V',status:ratedKnown?data.ratedVoltageV>=load.voltageV?'pass':'fail':'incomplete',reason:'cableVoltageRating',missing:ratedKnown?[]:['profileSnapshot.ratedVoltageV']});
    const temperaturesKnown=electricalNumber(data.maximumTemperatureC)&&cores.length&&cores.every(c=>electricalNumber(c.temperatureC));
    ctx.add('temperature',{refs,inputs:cores.map(c=>electricalValue(c.label,c.temperatureC,'°C')),value:temperaturesKnown?Math.max(...cores.map(c=>c.temperatureC)):null,limit:data.maximumTemperatureC??null,unit:'°C',status:temperaturesKnown?cores.every(c=>c.temperatureC<=data.maximumTemperatureC)?'pass':'fail':'incomplete',reason:'operatingTemperature',missing:temperaturesKnown?[]:['profileSnapshot.maximumTemperatureC']});
    if(cores.some(c=>c.material&&c.material!==data.material))ctx.add('ampacity',{refs,status:'incomplete',reason:'mixedConductorMaterials',missing:['individualConductorAmpacity'],applicability:'unsupported'});
    const neutralNeeded=line.topology!=='classic'||neutral.length>0;
    if(neutralNeeded){
      const nr=neutral.length===1?neutral[0]:null,known=phaseSection!==null&&nr&&electricalPositive(nr.sectionMm2),ok=known&&nr.sectionMm2>=phaseSection;
      ctx.add('neutral',{refs,inputs:[electricalValue('phaseSectionMm2',phaseSection,'mm²'),electricalValue('neutralSectionMm2',nr?.sectionMm2,'mm²')],value:nr?.sectionMm2??null,limit:phaseSection,unit:'mm²',status:known?ok?'pass':'fail':'incomplete',reason:known?ok?'withinLimit':'neutralTooSmall':'missingConductors',missing:known?[]:['profileSnapshot.cores.N']});
    }
    const peNeeded=line.topology!=='classic'||earth.length>0;
    if(peNeeded && {...input.settings?.electrical,...line.settings?.electrical}.earthing === 'TN-C') {
      ctx.add('PE',{refs:[{collection:'routingLines',id:line.id},...refs],status:'incomplete',reason:'outsideScope',applicability:'unsupported',missing:['electrical.penModel']});
    } else if(peNeeded){
      const pe=earth.length===1?earth[0]:null;
      const min=ctx.table('PE','protectiveSection',{phaseSectionMm2:phaseSection,material:referencePhase.length&&referencePhase.every(core=>core.material&&core.material===referencePhase[0].material)?referencePhase[0].material:null,peMaterial:pe?.material,sameMaterial:pe?.material&&referencePhase[0]?.material?pe.material===referencePhase[0].material:null,role:'PE',inCableOrCommonEnclosure:true},refs);
      const limit=min&&phaseSection!==null?Math.max(min.minimumMm2,min.factor*phaseSection):null;
      ctx.add('PE',{refs,inputs:[electricalValue('sectionMm2',pe?.sectionMm2,'mm²')],limit,value:pe?.sectionMm2??null,unit:'mm²',status:limit===null||!electricalPositive(pe?.sectionMm2)?'incomplete':pe.sectionMm2>=limit?'pass':'fail',reason:limit===null?'outsideScope':pe?.sectionMm2>=limit?'withinLimit':'protectiveTooSmall',missing:pe?[]:['profileSnapshot.cores.PE']});
    }
    if(load.network==='balancedThreePhaseAC'){
      const same=phase.length===3&&phase.every(c=>['sectionMm2','r20OhmKm','alphaPerC','xOhmKm','temperatureC','faultTemperatureC'].every(k=>c[k]===phase[0][k]));
      ctx.add('voltageDrop',{refs,inputs:[electricalValue('phaseConductorCount',phase.length,'count')],status:same?'pass':'incomplete',reason:same?'balancedConductors':'unequalPhaseImpedance',missing:same?[]:['profileSnapshot.threePhaseConductors'],applicability:same?'applicable':'unsupported'});
    }
  }
}
function electricalFault(input,line,load,ctx,groups){
  const e={...input.settings?.electrical,...line.settings?.electrical},tn=['TN-S','TN-C-S'].includes(e.earthing),tt=e.earthing==='TT';
  const lengths=new Map(calculateCableQuantities(input).cables.map(c=>[c.cableId,c.electricalM])),cached=new Map(),paths=[];
  const sourceDocumented=typeof e.source==='string'&&!!e.source.trim();
  const sourceKnown=electricalNonnegative(e.zSourceROhm)&&electricalNonnegative(e.zSourceXOhm)&&electricalPositive(e.cmin)&&e.cmin<=1&&electricalPositive(e.u0V)&&sourceDocumented;
  for(const group of groups)for(const consumer of group.consumers){
    let r=sourceKnown?e.zSourceROhm:null,x=sourceKnown?e.zSourceXOhm:null;
    for(const wire of [...consumer.forward,...consumer.earth]){
      const key=wire.cable.id+':'+wire.core?.label;
      if(!cached.has(key))cached.set(key,electricalImpedance(wire.cable,wire.core,lengths.get(wire.cable.id),ctx,true));
      const z=cached.get(key);r=r===null||z.rOhm===null?null:r+z.rOhm;x=x===null||z.xOhm===null?null:x+z.xOhm;
    }
    const impedanceOhm=r!==null&&x!==null?Math.hypot(r,x):null;
    const faultA=tn&&electricalPositive(impedanceOhm)?e.cmin*e.u0V/impedanceOhm:null;
    paths.push({variant:group.variant,loadIndex:consumer.index,resistanceOhm:r,reactanceOhm:x,impedanceOhm,faultA});
  }
  const current=tn&&paths.length&&paths.every(p=>p.faultA!==null)?Math.min(...paths.map(p=>p.faultA)):tt&&electricalPositive(e.residualFaultCurrentA)&&sourceDocumented?e.residualFaultCurrentA:null;
  const missing=current!==null?[]:tt?[...(!electricalPositive(e.residualFaultCurrentA)?['electrical.residualFaultCurrentA']:[]),...(!sourceDocumented?['electrical.source']:[])]:tn?[...(!electricalPositive(e.cmin)||e.cmin>1?['electrical.cmin']:[]),...(!electricalNonnegative(e.zSourceROhm)?['electrical.zSourceROhm']:[]),...(!electricalNonnegative(e.zSourceXOhm)?['electrical.zSourceXOhm']:[]),...(!electricalPositive(e.u0V)?['electrical.u0V']:[]),...(!sourceDocumented?['electrical.source']:[]),...(!paths.length||paths.some(p=>p.impedanceOhm===null)?['faultLoop']:[])]:['electrical.earthing'];
  ctx.add('faultProtection',{inputs:[electricalValue('earthing',e.earthing,'category'),electricalValue('cmin',e.cmin,'1'),electricalValue('u0V',e.u0V,'V'),electricalValue('zSourceR',e.zSourceROhm,'Ω'),electricalValue('zSourceX',e.zSourceXOhm,'Ω'),electricalValue('source',e.source,'document')],value:current,unit:'A',status:current===null?'incomplete':'pass',reason:current===null?'missingFaultLoop':tt?'documentedResidualCurrent':'calculated',missing,applicability:tn||tt?'applicable':'unsupported'});
  return {faultMinA:current,faultPaths:paths};
}
function electricalDocumentedTime(d,current,waveform){
  if(!electricalPositive(current)||d.conditionsConfirmed!==true)return null;
  const rows=(d.timeCurve||[]).filter(row=>electricalPositive(row.currentA)&&row.currentA<=current&&electricalPositive(row.maximumTimeS)&&row.waveform===waveform&&typeof row.source==='string'&&row.source.trim());
  // Точка описывает верхнюю огибающую начиная с указанного тока, без интерполяции.
  const row=rows.filter(row=>row.upperEnvelopeConfirmed===true).sort((a,b)=>a.maximumTimeS-b.maximumTimeS)[0];
  return row?{timeS:row.maximumTimeS,currentA:row.currentA,source:row.source,reason:'documentedCurve'}:null;
}
function electricalRcdTime(ruleSet,p,current,waveform){
  const direct=electricalDocumentedTime(p,current,waveform);
  if(direct)return {result:direct,lookups:[]};
  const standard=(p.standard||'').replace(/[^0-9]/g,'');const correct=p.kind==='rccb'&&standard.startsWith('61008')||p.kind==='rcbo'&&standard.startsWith('61009');
  if(!correct||!electricalPositive(p.deltaMa)||!electricalPositive(current))return {result:null,lookups:[],missing:['protection.standard','protection.timeCurve']};
  if(!['sine','halfWave'].includes(waveform)||waveform==='halfWave'&&p.rcdType!=='A')return {result:null,lookups:[],missing:['documentedDeviceTimeCurve']};
  const id=p.kind+(waveform==='sine'?'Ac':'Pulsating');
  const multiples=waveform==='sine'?[5,2,1]:p.deltaMa<30?[4,2]:[7,2.8,1.4];
  const lookups=[];
  for(const testMultiplier of multiples){
    if(current+Number.EPSILON<p.deltaMa/1000*testMultiplier)continue;
    const lookup=lookupRoutingTable(id,{delay:p.delay,testMultiplier,deltaMa:p.deltaMa,waveform,conditionsConfirmed:p.conditionsConfirmed,ratedA:p.ratedA},ruleSet);lookups.push(lookup);
    if(lookup.status==='value')return {result:{timeS:lookup.value,currentA:p.deltaMa/1000*testMultiplier,source:lookup.source,reason:'tableTime',lookup},lookups};
    if(lookup.reason==='ambiguousRcboTypeALowDeltaCell')return {result:null,lookups,missing:lookup.missing};
  }
  return {result:null,lookups,missing:['documentedDeviceTimeCurve']};
}
function electricalProtection(input,line,load,ctx,ruleSet,curve,fault,cables){
  const e={...input.settings?.electrical,...line.settings?.electrical},snapshot=line.settings?.protectionSnapshot,p=snapshot?.data||{},d=electricalOvercurrent(snapshot),tn=['TN-S','TN-C-S'].includes(e.earthing),tt=e.earthing==='TT';
  const rcd=['rcbo','rccb'].includes(p.kind),source=electricalSource(snapshot),nominal=electricalPositive(d.settingA)?d.settingA:d.ratedA;
  const voltageKnown=electricalPositive(p.ratedVoltageV)&&electricalPositive(load.voltageV);
  ctx.add('overload',{inputs:[electricalValue('ratedVoltageV',p.ratedVoltageV,'V')],value:p.ratedVoltageV??null,limit:load.voltageV,unit:'V',status:voltageKnown?p.ratedVoltageV>=load.voltageV?'pass':'fail':'incomplete',reason:'deviceVoltageRating',missing:voltageKnown?[]:['protection.ratedVoltageV']});
  if(!rcd){const poles=load.network==='balancedThreePhaseAC'?3:1;ctx.add('faultProtection',{value:p.poles??null,limit:poles,unit:'count',status:p.poles==null?'incomplete':Number.isInteger(p.poles)&&p.poles>=poles?'pass':'fail',reason:'overcurrentPoles',missing:p.poles==null?['protection.poles']:[]});}

  const max=e.faultCurrentMaxA,capacity=d.breakingCapacityA;const breakKnown=electricalPositive(max)&&electricalPositive(capacity);
  ctx.add('breakingCapacity',{inputs:[electricalValue('IkmaxAtDevice',max,'A'),electricalValue('breakingCapacityA',capacity,'A')],value:capacity,limit:max??null,unit:'A',status:breakKnown?capacity>=max?'pass':'fail':'incomplete',reason:breakKnown?capacity>=max?'withinLimit':'breakingCapacityTooSmall':'missingFaultCurrent',missing:breakKnown?[]:[...(!electricalPositive(max)?['faultCurrent','electrical.faultCurrentMaxA']:[]),...(!electricalPositive(capacity)?['protection.breakingCapacityA']:[])]});
  const startKnown=load.entries.length>0&&load.entries.every(row=>electricalNonnegative(row.data.inrushA)&&electricalNonnegative(row.data.inrushMs));
  const startA=startKnown?load.entries.reduce((n,row)=>n+row.data.inrushA*row.quantity,0):null;const startMs=startKnown?Math.max(...load.entries.map(row=>row.data.inrushMs)):null;
  const startPass=startKnown&&(startA===0||source&&electricalNonnegative(d.inrushWithstandA)&&electricalNonnegative(d.inrushWithstandMs)&&startA<=d.inrushWithstandA&&startMs<=d.inrushWithstandMs||curve&&startA<=curve.nonTripMultiplier*nominal&&startMs<=100&&d.conditionsConfirmed===true);
  ctx.add('overload',{inputs:[electricalValue('inrushA',startA,'A'),electricalValue('inrushMs',startMs,'ms')],value:startA,limit:curve?curve.nonTripMultiplier*nominal:null,unit:'A',status:startPass?'pass':'incomplete',reason:startPass?'inrushAllowed':startKnown?'inrushCurveRequired':'missingInrush',missing:startPass?[]:startKnown?['protection.inrushWithstand']:['load.inrushA','load.inrushMs']});
  const sockets=e.includesSockets;const finalScope=electricalPositive(nominal)&&typeof sockets==='boolean'&&(sockets?nominal<=63:nominal<=32);
  let timeLimit=null;
  if((tn||tt)&&electricalPositive(e.u0V)&&finalScope)timeLimit=ctx.table('disconnection','disconnection',{earthing:tn?'TN':'TT',u0V:e.u0V,circuit:'final',currentKind:'AC',finalScopeConfirmed:true});
  else if((tn||tt)&&electricalPositive(nominal)&&typeof sockets==='boolean')timeLimit=tn?5:1;
  const documented=electricalDocumentedTime(d,fault.faultMinA,'overcurrent');
  const overTime=documented||(curve&&fault.faultMinA>=curve.instantTripMultiplier*nominal?{timeS:curve.instantMaxS,currentA:curve.instantTripMultiplier*nominal,reason:'instantBoundary'}:null);
  const requiredKnown=e.building==='residential'&&typeof e.bathroom==='boolean'&&typeof e.dwellingHouse==='boolean'&&typeof sockets==='boolean'&&!!e.purpose;
  const required=requiredKnown&&(e.bathroom||e.purpose==='lighting'||sockets&&nominal<=32||e.dwellingHouse&&(sockets||e.purpose==='lighting'));
  const deltaLimit=e.specialBath==='jacuzzi'||e.specialBath==='sharedBath'?10:30;
  const applicabilityKnown=requiredKnown&&(!e.bathroom||['ordinary','jacuzzi','sharedBath'].includes(e.specialBath));
  ctx.add('rcdApplicability',{inputs:[electricalValue('purpose',e.purpose,'category'),electricalValue('bathroom',e.bathroom,'boolean'),electricalValue('dwellingHouse',e.dwellingHouse,'boolean'),electricalValue('required',requiredKnown?required:null,'boolean')],value:p.deltaMa??null,limit:required?deltaLimit:null,unit:'mA',status:!applicabilityKnown||!p.kind||rcd&&!electricalPositive(p.deltaMa)?'incomplete':required&&!rcd?'fail':rcd&&required&&p.deltaMa>deltaLimit?'fail':!required&&!rcd?'notApplicable':'pass',reason:!applicabilityKnown?'missingRcdApplicability':required&&!rcd?'rcdRequired':rcd&&required&&p.deltaMa>deltaLimit?'residualCurrentTooHigh':required?'rcdRequiredSatisfied':'rcdOptional',missing:[...(!applicabilityKnown?['electrical.rcdApplicability']:[]),...(!p.kind?['protectionSnapshot']:[]),...(rcd&&!electricalPositive(p.deltaMa)?['protection.deltaMa']:[])]});
  let residualTime=null;
  if(rcd){
    const typeKnown=load.entries.every(row=>['AC','A','F','B'].includes(row.data.requiredRcdType));
    const typeMatches=typeKnown&&load.entries.every(row=>row.data.requiredRcdType===p.rcdType||row.data.requiredRcdType==='AC'&&p.rcdType==='A');
    const poles=load.network==='balancedThreePhaseAC'?4:2;
    const ratingKnown=electricalPositive(p.ratedA)&&electricalNonnegative(load.loadA)&&electricalPositive(nominal);
    const leakageKnown=load.entries.every(row=>electricalNonnegative(row.data.leakageMa));const leakage=leakageKnown?load.entries.reduce((n,row)=>n+row.quantity*row.data.leakageMa,0):null;
    const leakagePass=leakage===0||electricalNonnegative(p.permittedLeakageMa)&&leakage!==null&&leakage<=p.permittedLeakageMa&&source;
    for(const [name,status,value,limit,missing] of [
      ['rcdType',typeKnown?typeMatches?'pass':'fail':'incomplete',p.rcdType,load.entries.map(row=>row.data.requiredRcdType||null),typeKnown?[]:['load.requiredRcdType']],
      ['rcdPoles',electricalPositive(p.poles)?p.poles>=poles?'pass':'fail':'incomplete',p.poles,poles,electricalPositive(p.poles)?[]:['protection.poles']],
      ['rcdRating',ratingKnown?p.ratedA>=load.loadA&&p.ratedA>=nominal?'pass':'fail':'incomplete',p.ratedA,Math.max(load.loadA||0,nominal||0),ratingKnown?[]:['protection.ratedA']],
      ['rcdLeakage',leakagePass?'pass':'incomplete',leakage,p.permittedLeakageMa??0,leakagePass?[]:[leakageKnown?'protection.permittedLeakageMa':'load.leakageMa']],
      ['rcdEarthing',e.earthing==='TN-C'?'fail':tn||tt?'pass':'incomplete',e.earthing,null,tn||tt?[]:['electrical.earthing']]])ctx.add('rcdApplicability',{inputs:[electricalValue('check',name,'category')],value:value??null,limit,status,reason:name,missing});
    if(p.kind==='rccb'){
      const conditionalKnown=electricalPositive(p.conditionalShortCircuitA)&&electricalPositive(max);
      ctx.add('breakingCapacity',{inputs:[electricalValue('pairedScpd',p.pairedScpd,'document'),electricalValue('IkmaxAtDevice',max,'A')],value:p.conditionalShortCircuitA??null,limit:max??null,unit:'A',status:conditionalKnown?p.conditionalShortCircuitA>=max?'pass':'fail':'incomplete',reason:conditionalKnown?'rccbConditionalCapacity':'rccbConditionalCapacityRequired',missing:conditionalKnown?[]:['protection.conditionalShortCircuitA']});
      const pair=typeof p.pairedScpd==='string'&&!!p.pairedScpd.trim()&&p.scpdCoordinationConfirmed===true&&source;
      ctx.add('rcdApplicability',{inputs:[electricalValue('pairedScpd',p.pairedScpd,'document'),electricalValue('scpdRatedA',nominal,'A')],status:pair?'pass':'incomplete',reason:pair?'rccbProtected':'rccbProtectionRequired',missing:pair?[]:['protection.pairedScpd','protection.scpdCoordinationConfirmed']});
    }
    const timing=electricalRcdTime(ruleSet,p,fault.faultMinA,e.leakageWaveform);residualTime=timing.result;
    ctx.add('disconnection',{inputs:[electricalValue('rcdFaultCurrentA',fault.faultMinA,'A'),electricalValue('waveform',e.leakageWaveform,'category'),electricalValue('deltaMa',p.deltaMa,'mA'),electricalValue('curve',residualTime?.source,'document')],value:residualTime?.timeS??null,limit:timeLimit,unit:'s',status:residualTime&&timeLimit!==null?residualTime.timeS<=timeLimit?'pass':'fail':'incomplete',reason:residualTime?'residualDisconnection':timing.lookups.at(-1)?.reason||'missingRcdCurve',missing:residualTime?[]:timing.missing||['protection.timeCurve']});
  }
  const time=tt?residualTime:overTime&&(!residualTime||overTime.timeS<=residualTime.timeS)?overTime:residualTime;
  ctx.add('disconnection',{inputs:[electricalValue('Ikmin',fault.faultMinA,'A'),electricalValue('Ia',time?.currentA,'A'),electricalValue('earthing',e.earthing,'category'),electricalValue('includesSockets',sockets,'boolean')],value:time?.timeS??null,limit:timeLimit,unit:'s',status:time&&timeLimit!==null?time.timeS<=timeLimit?'pass':'fail':'incomplete',reason:time?time.timeS<=timeLimit?'withinLimit':'disconnectionTooSlow':'missingTripCurve',missing:time&&timeLimit!==null?[]:['protection.timeCurve','electrical.disconnectionScope']});
  if(tt){
    const ra=e.earthResistanceOhm,touch=electricalNonnegative(ra)&&electricalPositive(p.deltaMa)&&rcd?ra*p.deltaMa/1000:null;
    ctx.add('faultProtection',{inputs:[electricalValue('Ra',ra,'Ω'),electricalValue('deltaA',p.deltaMa==null?null:p.deltaMa/1000,'A')],value:touch,limit:50,unit:'V',status:touch===null?'incomplete':touch<=50?'pass':'fail',reason:touch===null?'missingTTEarth':touch<=50?'withinLimit':'touchVoltageTooHigh',missing:touch===null?['electrical.earthResistanceOhm','protection.deltaMa']:[]});
  }else if(tn){
    const worst=fault.faultPaths.length&&fault.faultPaths.every(path=>electricalNonnegative(path.impedanceOhm))?Math.max(...fault.faultPaths.map(path=>path.impedanceOhm)):null;
    const touch=electricalNonnegative(worst)&&time?worst*time.currentA:null;
    ctx.add('faultProtection',{inputs:[electricalValue('Zs',worst,'Ω'),electricalValue('Ia',time?.currentA,'A')],value:touch,limit:e.u0V??null,unit:'V',status:touch===null?'incomplete':touch<=e.u0V?'pass':'fail',reason:touch===null?'missingFaultLoop':touch<=e.u0V?'withinLimit':'loopImpedanceTooHigh',missing:touch===null?['faultLoop','protection.timeCurve']:[]});
  }
  const energyKnown=electricalNonnegative(p.I2tA2s)&&electricalPositive(p.energyDurationS)&&p.energyDurationS<=5&&electricalPositive(p.energyMaxFaultA)&&electricalPositive(max)&&p.energyMaxFaultA>=max&&p.energyConditionsConfirmed===true&&source;
  for(const cable of cables)for(const core of cable.profileSnapshot?.data?.cores||[]){
    if(!['phase','neutral','earth'].includes(electricalCoreRole(core)))continue;
    const data=cable.profileSnapshot.data,refs=[electricalRef('routingLines',line.id),electricalRef('routingCables',cable.id)];
    const insulation=data.insulation==='PVC'&&core.faultTemperatureC===70?'PVC70':data.insulation==='XLPE_EPR'&&core.faultTemperatureC===90?'XLPE_EPR90':null;
    const k=ctx.table('shortCircuit','adiabaticK',{material:core.material,insulation,sectionMm2:core.sectionMm2,soldered:data.soldered,durationS:p.energyDurationS,conductorConditionsConfirmed:data.conductorConditionsConfirmed},refs);
    const capacityA2s=k!==null&&electricalPositive(core.sectionMm2)?k**2*core.sectionMm2**2:null;
    ctx.add('shortCircuit',{refs,inputs:[electricalValue('core',core.label,'label'),electricalValue('k',k,'A·√s/mm²'),electricalValue('sectionMm2',core.sectionMm2,'mm²'),electricalValue('energyMaxFaultA',p.energyMaxFaultA,'A'),electricalValue('durationS',p.energyDurationS,'s'),electricalValue('passportSource',snapshot?.source,'document')],value:energyKnown?p.I2tA2s:null,limit:capacityA2s,unit:'A²·s',status:energyKnown&&capacityA2s!==null?p.I2tA2s<=capacityA2s?'pass':'fail':'incomplete',reason:energyKnown?'adiabaticLimit':'documentedEnergyRequired',missing:energyKnown?[]:['protection.I2tA2s','protection.energyConditionsConfirmed']});
  }
  return {disconnectionTimeS:time?.timeS??null,disconnectionLimitS:timeLimit};
}

// Контакты и положения механизмов принадлежат физической схеме, не имитации.
// Перебираем все рабочие положения; ограничение ресурса явно оставляет расчёт неполным.
function electricalClassicPaths(input,line,load,ctx){
  const ends=[line.source,...line.members],ports=ends.map(end=>({end,port:input.nodes?.find(n=>n.id===end.nodeId)?.ports?.find(p=>p.id===end.portId)}));
  const mechanisms=ports.filter(row=>['ordinary','twoWay','crossover'].includes(row.port?.kind));
  if(!mechanisms.length||mechanisms.length>12){ctx.add('voltageDrop',{reason:'classicPathLimit',missing:['classic.workingPaths'],applicability:'unsupported'});return [];}
  const contacts=routingContactMode(input,line)?routingLineContacts(input,line):null;
  if(contacts&&electricalContactProblems(contacts,ctx))return [];
  const key=(end,signal)=>{const actual={...end,signal:signal||end.signal};return contacts?contacts.graph.representatives.get(routingContactKey(actual))||routingContactKey(actual):electricalEndpointKey(end)+':'+actual.signal;};
  const groups=[];
  const edges=[];
  for(const cable of input.cables||[]){
    if(cable.status!=='connected')continue;
    const role=cable.roles.find(r=>r.lineId===line.id);if(!role)continue;
    for(const mapping of role.coreMap){
      const found=(cable.profileSnapshot?.data?.cores||[]).filter(c=>mapping.core?c.label===mapping.core:c.function===mapping.function);
      edges.push({from:key(mapping.from),to:key(mapping.to),wire:{cable,core:found.length===1?found[0]:null}});
    }
  }
  for(let variant=0;variant<2**mechanisms.length;variant++){
    const graph=new Map();
    const join=(from,to,wire=null)=>{for(const [a,b] of [[from,to],[to,from]]){if(!graph.has(a))graph.set(a,[]);graph.get(a).push({to:b,wire});}};
    for(const edge of edges)join(edge.from,edge.to,edge.wire);
    for(const [i,row] of mechanisms.entries()){
      const on=!!(variant&(2**i)),link=(a,b)=>join(key(row.end,a),key(row.end,b));
      if(row.port.kind==='ordinary'&&on)link('common','switched');
      if(row.port.kind==='twoWay')link('common',on?'traveller2':'traveller1');
      if(row.port.kind==='crossover'){link('in1',on?'out2':'out1');link('in2',on?'out1':'out2');}
    }
    function find(from,to){
      const queue=[{node:from,path:[]}],visited=new Set([from]);
      for(const item of queue){if(item.node===to)return item.path;for(const edge of graph.get(item.node)||[]){if(visited.has(edge.to))continue;visited.add(edge.to);queue.push({node:edge.to,path:edge.wire?[...item.path,edge.wire]:item.path});}}return null;
    }
    const consumers=[];
    for(const [index,entry] of load.entries.entries()){
      const receivers=ports.filter(row=>row.port?.kind==='load'&&(!entry.nodeId||row.end.nodeId===entry.nodeId));
      if(receivers.length!==1)continue;const end=receivers[0].end;
      const forward=find(key(line.source,'phase'),key(end,'switchedPhase'));
      if(!forward)continue;
      const neutral=find(key(line.source,'neutral'),key(end,'neutral')),earth=find(key(line.source,'earth'),key(end,'earth'));
      if(!neutral||!earth){ctx.add('faultProtection',{reason:'classicReturnMissing',missing:['classic.neutralEarthPaths']});continue;}
      consumers.push({entry,index,forward,neutral,earth});
    }
    if(consumers.length)groups.push({variant,consumers});
  }
  if(!groups.length)ctx.add('voltageDrop',{reason:'classicNoWorkingPath',missing:['classic.workingPaths']});
  else ctx.add('voltageDrop',{status:'pass',reason:'classicWorkingPaths',value:groups.length,unit:'count',inputs:[electricalValue('examinedStates',2**mechanisms.length,'count')]});
  return groups;
}

export function suggestElectricalCharacteristics(input,ruleSet=routingRuleSet()){
  const {candidates,...base}=input||{},lines=(base.lines||[]).filter(line=>line.system==='power'&&line.load?.inactiveReason!=='noConnectedCable');
  const empty=reason=>({status:'partial',selected:null,variants:[],reasons:[reason],missing:[reason],methodVersion:electricalMethod(base),inputStamp:routingInputStamp(base)});
  if(lines.length!==1)return empty('selectOneCircuit');
  const cables=candidates?.cables||electricalUnique((base.cables||[]).map(c=>JSON.stringify(c.profileSnapshot))).filter(Boolean).map(value=>JSON.parse(value));
  const protections=candidates?.protections||[lines[0].settings?.protectionSnapshot].filter(Boolean);
  if(!cables.length||!protections.length)return empty('candidatePassports');
  if(cables.length*protections.length>1024)return empty('candidateResourceLimit');
  const variants=[];
  for(const cable of cables)for(const protection of protections){
    if(cable?.family!=='cable'||protection?.family!=='protection')continue;
    const candidate=structuredClone(base);
    for(const c of candidate.cables)if(c.roles.some(role=>role.lineId===lines[0].id))c.profileSnapshot=structuredClone(cable);
    candidate.lines.find(l=>l.id===lines[0].id).settings.protectionSnapshot=structuredClone(protection);
    const result=calculateCircuit(candidate,ruleSet),cores=cable.data?.cores||[];
    const phase=cores.filter(c=>electricalCoreRole(c)==='phase').map(c=>c.sectionMm2).filter(electricalPositive);
    const characteristics={material:cable.data?.material||null,phaseSectionMm2:phase.length?Math.max(...phase):null,coreSections:cores.map(c=>({label:c.label,sectionMm2:c.sectionMm2??null})),kind:protection.data.kind,ratedA:protection.data.ratedA??null,curve:protection.data.curve??null,breakingCapacityA:protection.data.breakingCapacityA??null,rcdType:protection.data.rcdType??null,deltaMa:protection.data.deltaMa??null,poles:protection.data.poles??null};
    variants.push({cable:structuredClone(cable),protection:structuredClone(protection),characteristics,status:result.status,reasons:result.checks.filter(check=>['fail','incomplete'].includes(check.status)),checks:result.checks,missing:result.missing,values:result.values});
  }
  const score=variant=>[variant.characteristics.phaseSectionMm2??Infinity,variant.characteristics.ratedA??Infinity,variant.characteristics.poles??Infinity,JSON.stringify(variant.characteristics),variant.cable.label||'',variant.protection.label||''];
  variants.sort((a,b)=>{const x=score(a),y=score(b);for(let i=0;i<x.length;i++){if(x[i]===y[i])continue;return x[i]<y[i]?-1:1;}return 0;});
  const selected=variants.find(v=>v.status==='complete')||variants.find(v=>v.status==='partial')||null;
  return {status:selected?.status||'invalid',selected,variants,reasons:selected?selected.reasons:variants.flatMap(v=>v.reasons),missing:electricalUnique((selected?.missing)||variants.flatMap(v=>v.missing)),methodVersion:electricalMethod(base),inputStamp:routingInputStamp(base)};
}

export function buildElectricalReport(project,selection={},ruleSet=routingRuleSet(),context={}){
  const {input}=buildCalculationInput(project,selection),result=calculateCircuit(input,ruleSet);
  return {createdAt:context.createdAt||new Date().toISOString(),kind:'electrical',methodVersion:result.methodVersion,inputStamp:result.inputStamp,inputSnapshot:structuredClone(input),sourceVersions:{ruleSetId:ruleSet?.id||null,ruleSetVersion:ruleSet?.version||null},results:{calculation:result,issues:result.checks.filter(c=>['fail','incomplete'].includes(c.status)).map((check,index)=>({key:'electrical:'+JSON.stringify([check.refs,check.ruleId,check.reason,check.missing]),scope:'electrical',code:check.reason,severity:check.status==='fail'?'error':'incomplete',refs:check.refs,field:check.missing[0]||'',ruleId:check.ruleId}))},issuedState:result.status==='complete'?'checked':'draft'};
}
export function routingElectricalReportState(project,report,ruleSet=routingRuleSet()){
  if(!report)return 'idle';
  if(report.kind!=='electrical'||report.methodVersion!==(report.inputSnapshot?electricalMethod(report.inputSnapshot):ROUTING_ELECTRICAL_METHOD)||report.sourceVersions?.ruleSetId!==ruleSet?.id||report.sourceVersions?.ruleSetVersion!==ruleSet?.version||!report.inputSnapshot)return 'stale';
  const current=buildCalculationInput(project,report.inputSnapshot.selection||{});
  return current.stamp===report.inputStamp&&routingInputStamp(report.inputSnapshot)===report.inputStamp?'current':'stale';
}


function electricalValidateInput(input,ruleSet,checks){
  const validate=(data,schema,refs,prefix)=>{
    if(!data)return;
    for(const [name,type] of Object.entries(schema)){
      const value=data[name];if(value==null)continue;
      let valid=true;
      if(typeof type==='object'){
        valid=Array.isArray(value);
        if(valid)for(const [index,row] of value.entries())validate(row,type,refs,prefix+'.'+name+'.'+index);
      }else if(type==='text')valid=typeof value==='string';
      else if(type==='boolean')valid=typeof value==='boolean';
      else valid=electricalNumber(value)&&(/C$/.test(name)||value>=0)&&(!['positive','fraction'].includes(type)||value>0)&&(!type.startsWith('fraction')||value<=1)&&(type!=='percent'||value<=100);
      if(!valid)checks.push(routingCalculationCheck(ruleSet,'load',{refs,inputs:[electricalValue(name,value,'input')],status:'fail',reason:'invalidInput',missing:[prefix+'.'+name]}));
    }
  };
  for(const line of input?.lines||[]){
    const refs=[electricalRef('routingLines',line.id)];validate(line.settings?.electrical,ROUTING_ELECTRICAL_FIELDS,refs,'electrical');
    validate(line.settings?.protectionSnapshot?.data,ROUTING_PROFILE_FIELDS.protection,refs,'protection');
    for(const entry of line.load?.entries||[])validate(entry.snapshot?.data,ROUTING_PROFILE_FIELDS.load,refs,'load');
  }
  validate(input?.settings?.electrical,ROUTING_ELECTRICAL_FIELDS,[],'electrical');
  for(const cable of input?.cables||[])validate(cable.profileSnapshot?.data,ROUTING_PROFILE_FIELDS.cable,[electricalRef('routingCables',cable.id)],'profileSnapshot');
  for(const segment of input?.segments||[])validate(segment.installationProfileSnapshot?.data,ROUTING_PROFILE_FIELDS.installation,[electricalRef('routingSegments',segment.id)],'installation');
  if(input?.geometryProblems?.length)checks.push(routingCalculationCheck(ruleSet,'installation',{refs:input.geometryProblems.flatMap(p=>p.refs||[]),status:'incomplete',reason:'geometryRequired',missing:['geometry']}));
}

export const ROUTING_LED_METHOD = 'led-supply-1.0.1';
const ledMethod=input=>routingContactMode(input)?'led-supply-1.1.0':ROUTING_LED_METHOD;
const LED_CHANNELS = Object.freeze({mono:['mono'],cct:['cw','ww'],rgb:['r','g','b'],rgbw:['r','g','b','w'],rgbcct:['r','g','b','cw','ww']});
const ledSum = values => values.every(electricalNonnegative) ? values.reduce((a,b)=>a+b,0) : null;
const ledMax = values => values.length && values.every(electricalNonnegative) ? Math.max(...values) : null;
const ledTerminal = end => JSON.stringify([end?.nodeId,end?.portId,end?.signal]);
function ledContext(ruleSet,checks,refs,rule='led') {
  return detail => {const check=routingCalculationCheck(ruleSet,detail.ruleId||rule,{refs,...detail});checks.push(check);return check;};
}
function ledSectionLoad(section,ruleSet,checks,assumptions) {
  const ref=electricalRef('routingLedSections',section.id),add=ledContext(ruleSet,checks,[ref]);
  const snapshot=section.profileSnapshot,d=snapshot?.data||{},lengthM=electricalPositive(section.geometry?.lengthMm)?section.geometry.lengthMm/1000:null;
  const names=Object.hasOwn(LED_CHANNELS,d.mode)?LED_CHANNELS[d.mode]:[];const missing=[];
  if(!lengthM)missing.push('geometry.lengthMm');if(!names.length)missing.push('led.mode');
  if(!electricalPositive(d.voltageV))missing.push('led.voltageV');if(!electricalSource(snapshot))missing.push('led.source.document');
  const channels=names.map(label=>{
    const matches=(d.channels||[]).filter(c=>c.label===label),c=matches.length===1?matches[0]:{};
    let perMeter=null;
    if(d.powerBasis==='perChannelPower'&&electricalNonnegative(c.powerPerMeterW))perMeter=c.powerPerMeterW;
    if(d.powerBasis==='perChannelCurrent'&&electricalNonnegative(c.currentPerMeterA)&&electricalPositive(d.voltageV))perMeter=c.currentPerMeterA*d.voltageV;
    if(d.powerBasis==='totalPower'&&electricalNonnegative(d.powerPerMeterW)&&electricalNonnegative(c.powerShare)&&c.powerShare<=1)perMeter=d.powerPerMeterW*c.powerShare;
    if(perMeter===null)missing.push('led.channels.'+label+'.rating');
    const powerW=lengthM!==null&&perMeter!==null?lengthM*perMeter:null;
    return {label,powerW,currentA:powerW!==null&&electricalPositive(d.voltageV)?powerW/d.voltageV:null,dropV:null,dropPercent:null};
  });
  if(d.powerBasis==='totalPower'&&(d.channels||[]).length===names.length&&(d.channels||[]).every(c=>electricalNonnegative(c.powerShare))&&Math.abs((d.channels||[]).reduce((n,c)=>n+c.powerShare,0)-1)>1e-9){missing.push('led.channels.powerShare');add({status:'fail',reason:'ledPowerShares',missing:['led.channels.powerShare']});}
  let modes=[{label:'allChannels',channels:names}],confirmed=d.simultaneityMode==='allChannels'&&electricalSource(snapshot);
  if(d.simultaneityMode==='operatingModes'&&d.operatingModes?.length){
    modes=d.operatingModes.map(m=>({label:m.label,channels:String(m.channels||'').split(',').map(s=>s.trim()).filter(Boolean)}));
    confirmed=electricalSource(snapshot)&&modes.every(m=>m.channels.length&&new Set(m.channels).size===m.channels.length&&m.channels.every(c=>names.includes(c)))&&names.every(c=>modes.some(m=>m.channels.includes(c)));
    if(!confirmed){modes=[{label:'allChannels',channels:names}];missing.push('led.operatingModes');}
  }
  if(!confirmed){missing.push('led.simultaneityMode');assumptions.push({reason:'ledAllChannelsEstimate',refs:[ref]});}
  const currents=modes.map(m=>ledSum(channels.filter(c=>m.channels.includes(c.label)).map(c=>c.currentA)));
  let powerW=ledMax(modes.map(m=>ledSum(channels.filter(c=>m.channels.includes(c.label)).map(c=>c.powerW))));
  if(!names.length)powerW=null;
  if(names.length&&powerW===null&&d.powerBasis==='totalPower'&&electricalNonnegative(d.powerPerMeterW)&&lengthM!==null)powerW=d.powerPerMeterW*lengthM;
  add({status:missing.length?'incomplete':'pass',reason:'ledNominalCurrent',formula:'Pchannel = W/m × actualLength; Ichannel = Pchannel / Unom; Icommon = Σ IactiveChannels',inputs:[electricalValue('lengthM',lengthM,'m'),electricalValue('voltageV',d.voltageV,'V'),electricalValue('powerBasis',d.powerBasis,'category'),electricalValue('simultaneityMode',d.simultaneityMode,'category'),electricalValue('passportSource',snapshot?.source,'document')],value:powerW,unit:'W',missing});
  const out={ref,markRef:electricalRef('marks',section.markId),powerSupplyRef:section.powerSupplyNodeId?electricalRef('routingNodes',section.powerSupplyNodeId):null,controllerRef:section.controllerNodeId?electricalRef('routingNodes',section.controllerNodeId):null,voltageV:d.voltageV??null,mode:d.mode||null,lengthM,powerW,commonCurrentA:names.length?(ledMax(currents)??(powerW!==null&&electricalPositive(d.voltageV)?powerW/d.voltageV:null)):null,channels,feeds:[],model:'nominalCvCurrent',internalVerified:false};
  if(d.commonCurrentPerMeterA!=null){const rating=lengthM!==null&&electricalNonnegative(d.commonCurrentPerMeterA)?lengthM*d.commonCurrentPerMeterA:null;add({reason:'ledCommonRating',status:rating===null||out.commonCurrentA===null?'incomplete':out.commonCurrentA<=rating?'pass':'fail',value:out.commonCurrentA,limit:rating,unit:'A',missing:rating===null?['led.commonCurrentPerMeterA']:[]});}
  return {section,data:d,out,modes,confirmed};
}
function ledWireGraph(input,ruleSet,checks) {
  const graph=new Map();const wires=new Map();const badLines=new Set();const representatives=new Map();
  for(const line of input.lines||[])if(line.system==='ledDc'&&routingContactMode(input,line)){
    const context=routingLineContacts(input,line);
    for(const [key,value] of context.graph.representatives)representatives.set(key,value);
    for(const problem of context.problems){badLines.add(line.id);ledContext(ruleSet,checks,problem.refs)({status:problem.severity==='error'?'fail':'incomplete',reason:problem.code,missing:[problem.field||'contactNetwork']});}
  }
  const representative=key=>representatives.get(key)||key;
  for(const cable of input.cables||[]){
    if(cable.status!=='connected')continue;
    for(const role of cable.roles||[]){
      if(!input.lines?.some(l=>l.id===role.lineId&&l.system==='ledDc')||badLines.has(role.lineId))continue;
      for(const mapping of role.coreMap||[]){
        const matches=(cable.profileSnapshot?.data?.cores||[]).filter(c=>mapping.core?c.label===mapping.core:c.function===mapping.function);
        if(matches.length!==1||!mapping.from?.signal||!mapping.to?.signal){ledContext(ruleSet,checks,[electricalRef('routingCables',cable.id)])({reason:'ledCoreMapping',missing:['coreMap']});continue;}
        const core=matches[0],key=cable.id+':'+core.label,from=ledTerminal(mapping.from),to=ledTerminal(mapping.to),old=wires.get(key);
        if(old){if(!([old.from,old.to].includes(from)&&[old.from,old.to].includes(to)))ledContext(ruleSet,checks,[electricalRef('routingCables',cable.id)])({status:'fail',reason:'ledCoreConflict'});continue;}
        const wire={key,cable,core,from,to};wires.set(key,wire);
        for(const [a,b] of [[from,to],[to,from]]){const root=representative(a);if(!graph.has(root))graph.set(root,[]);graph.get(root).push({to:representative(b),wire,travelFrom:a,travelTo:b});}
      }
    }
  }
  function path(from,to,refs){
    if(!from||!to)return null;
    const root=representative(ledTerminal(from)),target=representative(ledTerminal(to)),paths=new Map([[root,[]]]),queue=[root];let cycle=false;
    for(const key of queue)for(const edge of graph.get(key)||[]){if(paths.get(key).at(-1)?.key===edge.wire.key)continue;if(paths.has(edge.to)){cycle=true;continue;}paths.set(edge.to,[...paths.get(key),{...edge.wire,travelFrom:edge.travelFrom,travelTo:edge.travelTo}]);queue.push(edge.to);}
    if(cycle){ledContext(ruleSet,checks,refs)({reason:'ledParallelPaths',missing:['dc.currentDistribution'],applicability:'unsupported'});return null;}
    return paths.get(target)||null;
  }
  return {graph,wires,path};
}
function ledEnd(input,section,nodeId,channel,kind) {
  const node=input.nodes?.find(n=>n.id===nodeId),mapping=(section.channelMap||[]).find(m=>m.nodeId===nodeId&&m.channel===channel);
  const ports=(node?.ports||[]).filter(p=>mapping?.portId?p.id===mapping.portId:p.kind===kind);
  return ports.length===1?{nodeId,portId:ports[0].id,signal:mapping?.signal||channel}:null;
}
function ledResistance(wire,lengthM,ruleSet,checks){
  const {core,cable}=wire,d=cable.profileSnapshot?.data||{},missing=[],t=core.temperatureC;
  if(!electricalNonnegative(lengthM))missing.push('electricalM');if(!electricalNonnegative(core.r20OhmKm))missing.push('cores.r20OhmKm');
  if(!electricalNumber(t))missing.push('cores.temperatureC');if(!electricalSource(cable.profileSnapshot))missing.push('profileSnapshot.source.document');
  if(t!==20&&(!electricalNonnegative(core.alphaPerC)||d.resistanceModelConfirmed!==true||!electricalNumber(d.resistanceMinC)||!electricalNumber(d.resistanceMaxC)||t<d.resistanceMinC||t>d.resistanceMaxC))missing.push('resistanceModelConfirmed');
  const r=missing.length?null:core.r20OhmKm/1000*(t===20?1:1+core.alphaPerC*(t-20));
  const add=ledContext(ruleSet,checks,[electricalRef('routingCables',cable.id)],'resistance');
  add({status:missing.length?'incomplete':r<0?'fail':'pass',reason:missing.length?'missingResistance':'calculated',inputs:[electricalValue('core',core.label,'label'),electricalValue('r20OhmM',core.r20OhmKm==null?null:core.r20OhmKm/1000,'Ω/m'),electricalValue('temperatureC',t,'°C'),electricalValue('lengthM',lengthM,'m'),electricalValue('passportSource',cable.profileSnapshot?.source,'document')],value:r,unit:'Ω/m',missing});
  return r!==null&&r>=0?r*lengthM:null;
}
function ledDropLimit(data){
  const limits=[];
  if(electricalNonnegative(data.voltageDropPercent)&&electricalPositive(data.voltageV))limits.push(data.voltageV*data.voltageDropPercent/100);
  if(electricalPositive(data.minimumVoltageV)&&electricalPositive(data.voltageV))limits.push(data.voltageV-data.minimumVoltageV);
  return limits.length?Math.min(...limits):null;
}

export function calculateLedSupply(input={},ruleSet=routingRuleSet()){
  input=input&&typeof input==='object'?input:{};
  const checks=[],assumptions=[],sections=(input?.sections||[]).map(s=>ledSectionLoad(s,ruleSet,checks,assumptions));
  ledValidate(input||{},ruleSet,checks);
  const graph=ledWireGraph(input||{},ruleSet,checks),quantities=calculateCableQuantities(input),lengths=new Map(quantities.cables.map(c=>[c.cableId,c.electricalM]));
  const demands=[],currents=new Map();const resistances=new Map();const modeFlows=new Map();
  for(const row of sections){
    const {section,data,out}=row,refs=[out.ref],add=ledContext(ruleSet,checks,refs),root=section.controllerNodeId||section.powerSupplyNodeId;
    if(!root)add({reason:'ledSupplyMissing',missing:['powerSupplyNodeId']});
    const shares=section.calculation?.feedShares||[],conservative=section.feedNodeIds?.length>1&&section.calculation?.distributionMode==='conservative';
    const distributionKnown=section.feedNodeIds?.length===1&&!shares.length||section.calculation?.distributionMode==='specified'&&shares.length===section.feedNodeIds.length&&new Set(shares.map(s=>s.nodeId)).size===shares.length&&shares.every(s=>section.feedNodeIds.includes(s.nodeId)&&electricalNonnegative(s.fraction)&&s.fraction<=1)&&Math.abs(shares.reduce((n,s)=>n+s.fraction,0)-1)<1e-9;
    if(section.calculation?.distributionMode==='specified'&&shares.length&&shares.every(s=>electricalNonnegative(s.fraction))&&!distributionKnown)add({reason:'ledDistributionInvalid',status:'fail',missing:['calculation.feedShares']});
    row.conservative=conservative;
    add({reason:'ledDistribution',status:distributionKnown&&!!section.calculation?.source?'pass':'incomplete',inputs:[electricalValue('distributionMode',section.calculation?.distributionMode,'category'),electricalValue('feedShares',shares.map(s=>({ref:electricalRef('routingNodes',s.nodeId),fraction:s.fraction})),'1'),electricalValue('source',section.calculation?.source,'document')],missing:distributionKnown?(section.calculation?.source?[]:['calculation.source']):['calculation.feedShares']});
    if(conservative){assumptions.push({reason:'ledFullLoadEstimate',refs});add({reason:'ledFullLoadEstimate',missing:['calculation.feedShares']});}
    else if(!distributionKnown)add({reason:'ledDistributionMissing',missing:['calculation.feedShares']});
    for(const nodeId of section.feedNodeIds||[]){
      const fraction=conservative||section.feedNodeIds.length===1&&!shares.length?1:distributionKnown?shares.find(s=>s.nodeId===nodeId)?.fraction:null;
      const feed={ref:electricalRef('routingNodes',nodeId),fraction:electricalNonnegative(fraction)?fraction:null,channels:[]};out.feeds.push(feed);
      for(const channel of out.channels){
        const forward=graph.path(ledEnd(input,section,root,'common','dcOutput'),ledEnd(input,section,nodeId,'common','dcInput'),refs);
        const backward=graph.path(ledEnd(input,section,root,channel.label,'dcOutput'),ledEnd(input,section,nodeId,channel.label,'dcInput'),refs);
        if(!forward?.length||!backward?.length)add({refs:[...refs,feed.ref],reason:'ledPathMissing',missing:['coreMap.'+channel.label]});
        const currentA=electricalNonnegative(channel.currentA)&&electricalNonnegative(fraction)?channel.currentA*fraction:null;
        const demand={row,channel,feed,currentA,wires:forward&&backward?[...forward,...backward]:null};demands.push(demand);
      }
    }
    if(!section.feedNodeIds?.length)add({reason:'ledFeedsMissing',missing:['feedNodeIds']});
  }
  const controllerRows=ledControllers(input,sections,graph,ruleSet,checks,demands,assumptions),flowRows=[...sections,...controllerRows];
  ledSourceConnections(input,graph,sections,ruleSet,checks);
  for(const row of flowRows){
    const modeRows=row.modes.map(mode=>{
      const flows=new Map();
      for(const demand of demands.filter(d=>d.row===row&&mode.channels.includes(d.channel.label))){
        for(const wire of demand.wires||[]){
          if(!flows.has(wire.key))flows.set(wire.key,new Map());
          const byChannel=flows.get(wire.key);if(!byChannel.has(demand.channel.label))byChannel.set(demand.channel.label,[]);byChannel.get(demand.channel.label).push(demand.currentA);
        }
      }
      return new Map([...flows].map(([key,byChannel])=>[key,ledSum([...byChannel].map(([label,values])=>{const total=ledSum(values);const rated=row.out.channels.find(c=>c.label===label).currentA;return row.conservative&&total!==null&&rated!==null?Math.min(total,rated):total;}))]));
    });
    modeFlows.set(row,modeRows);
  }
  for(const wire of graph.wires.values()){
    if(!flowRows.some(row=>modeFlows.get(row).some(m=>m.has(wire.key))))continue;
    currents.set(wire.key,ledSum(flowRows.map(row=>ledMax(modeFlows.get(row).map(m=>m.has(wire.key)?m.get(wire.key):0)))));
    resistances.set(wire.key,ledResistance(wire,lengths.get(wire.cable.id),ruleSet,checks));
  }
  for(const demand of demands){
    const selected=new Map();
    for(const row of flowRows){
      const modes=modeFlows.get(row).map((flow,i)=>({flow,index:i})).filter(m=>row!==demand.row||row.modes[m.index].channels.includes(demand.channel.label));
      const sums=modes.map(m=>{const values=(demand.wires||[]).map(w=>{const current=m.flow.has(w.key)?m.flow.get(w.key):0,r=resistances.get(w.key);return current!==null&&electricalNonnegative(r)?current*r:null;});return {...m,drop:ledSum(values)};});
      selected.set(row,sums.length&&sums.every(m=>m.drop!==null)?sums.reduce((best,m)=>m.drop>best.drop?m:best):null);
    }
    const parts=demand.wires?.map(wire=>{
      const currentA=ledSum(flowRows.map(row=>{const flow=selected.get(row)?.flow;return flow?(flow.has(wire.key)?flow.get(wire.key):0):null;}));
      const resistanceOhm=resistances.get(wire.key)??null;
      return {ref:electricalRef('routingCables',wire.cable.id),core:wire.core.label,currentA,resistanceOhm,dropV:currentA!==null&&resistanceOhm!==null?currentA*resistanceOhm:null};
    })||[];
    const dropV=parts.length&&demand.currentA!==null?ledSum(parts.map(p=>p.dropV)):null,limit=ledDropLimit(demand.row.data);
    demand.feed.channels.push({label:demand.channel.label,currentA:demand.currentA,dropV,dropPercent:dropV===null?null:100*dropV/demand.row.data.voltageV,parts,estimate:demand.row.conservative});
    if(!demand.row.controller)ledContext(ruleSet,checks,[demand.row.out.ref,demand.feed.ref,...parts.map(p=>p.ref)])({status:dropV===null||limit===null?'incomplete':dropV<=limit?'pass':'fail',reason:'ledCableDrop',formula:'ΔUchannel = Σ(Icommon × Rcommon) + Σ(Ichannel × Rchannel)',inputs:[electricalValue('channel',demand.channel.label,'label'),electricalValue('voltageV',demand.row.data.voltageV,'V')],value:dropV,limit,unit:'V',missing:[...(dropV===null?['dc.path']:[]),...(limit===null?['led.voltageDropPercent']:[])]});
  }
  const supplies=[];
  for(const row of controllerRows)row.controller.supplyCableDropV=ledMax(row.out.feeds.flatMap(f=>f.channels.map(c=>c.dropV)));
  for(const row of sections){
    const controller=controllerRows.find(c=>c.controller.ref.id===row.section.controllerNodeId)?.controller;
    if(controller)for(const feed of row.out.feeds)for(const channel of feed.channels){
      channel.localDropV=channel.dropV;channel.supplyCableDropV=controller.supplyCableDropV;channel.controllerDropV=controller.controllerDropV;
      channel.dropV=ledSum([channel.localDropV,controller.supplyCableDropV,controller.controllerDropV]);channel.dropPercent=channel.dropV===null?null:100*channel.dropV/row.data.voltageV;
      const limit=ledDropLimit(row.data);ledContext(ruleSet,checks,[row.out.ref,controller.ref,feed.ref])({reason:'ledSupplyToFeedDrop',status:channel.dropV===null||limit===null?'incomplete':channel.dropV<=limit?'pass':'fail',value:channel.dropV,limit,unit:'V',missing:channel.dropV===null?['controller.inputPath','controller.controllerVoltageDropV']:limit===null?['led.voltageDropPercent']:[]});
    }
    for(const channel of row.out.channels){const values=row.out.feeds.flatMap(f=>f.channels.filter(c=>c.label===channel.label).map(c=>c.dropV));channel.dropV=ledMax(values);channel.dropPercent=channel.dropV===null?null:100*channel.dropV/row.data.voltageV;}
    ledSectionChecks(input,row,ruleSet,checks);
    const nodeId=row.section.powerSupplyNodeId;
    if(nodeId&&!supplies.some(s=>s.ref.id===nodeId))supplies.push({ref:electricalRef('routingNodes',nodeId),loadW:ledSum([...sections.filter(s=>s.section.powerSupplyNodeId===nodeId&&!s.section.controllerNodeId).map(s=>s.out.powerW),...controllerRows.filter(c=>c.section.powerSupplyNodeId===nodeId).map(c=>c.controller.inputPowerW)])});
  }
  const cables=[];
  for(const wire of graph.wires.values())if(currents.has(wire.key)){
    let cable=cables.find(c=>c.ref.id===wire.cable.id);if(!cable){cable={ref:electricalRef('routingCables',wire.cable.id),cores:[]};cables.push(cable);}
    cable.cores.push({core:wire.core.label,currentA:currents.get(wire.key),resistanceOhm:resistances.get(wire.key)});
  }
  ledSupplyChecks(input,sections,supplies,ruleSet,checks);
  ledDcCableChecks(input,cables,demands,ruleSet,checks);
  const acCircuits=ledAcCircuits(input,supplies,ruleSet,checks);
  if(!sections.length)checks.push(routingCalculationCheck(ruleSet,'led',{reason:'ledNoSections',missing:['sections']}));
  const invalidNumbers=[];
  const normalize=(value,path)=>{if(typeof value==='number'&&!Number.isFinite(value)){invalidNumbers.push(path);return null;}if(Array.isArray(value))return value.map((item,i)=>normalize(item,path+'.'+i));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,normalize(item,path+'.'+key)]));return value;};
  const values=normalize({sections:sections.map(s=>s.out),supplies,controllers:controllerRows.map(c=>c.controller),cables,acCircuits},'values');
  if(invalidNumbers.length)checks.push(routingCalculationCheck(ruleSet,'led',{status:'fail',reason:'invalidInput',refs:sections.map(s=>s.out.ref),missing:invalidNumbers}));
  return {status:electricalStatus(checks),values,checks,missing:electricalUnique(checks.flatMap(c=>c.missing)),assumptions,methodVersion:ledMethod(input),inputStamp:routingInputStamp(input),ruleSet:{id:ruleSet?.id||null,version:ruleSet?.version||null}};
}

function ledSupplyChecks(input,sections,supplies,ruleSet,checks){
  for(const supply of supplies){
    const node=input.nodes?.find(n=>n.id===supply.ref.id),snapshot=node?.data?.powerSupplySnapshot,d=snapshot?.data||{},conditions=node?.data?.ledConditions||{},refs=[supply.ref],add=ledContext(ruleSet,checks,refs,'supply');
    const assigned=sections.filter(s=>s.section.powerSupplyNodeId===supply.ref.id);
    const voltageKnown=electricalPositive(d.outputVoltageV)&&assigned.every(s=>electricalPositive(s.data.voltageV));
    const voltagePass=voltageKnown&&d.outputKind==='CV'&&assigned.every(s=>s.data.voltageV===d.outputVoltageV);
    add({reason:'ledSupplyVoltage',status:voltageKnown&&d.outputKind?voltagePass?'pass':'fail':'incomplete',inputs:[electricalValue('outputKind',d.outputKind,'category'),electricalValue('outputVoltageV',d.outputVoltageV,'V')],missing:voltageKnown&&d.outputKind?[]:['powerSupply.outputVoltageV','powerSupply.outputKind']});
    const deratingRows=(d.derating||[]).filter(r=>r.ambientC===conditions.ambientC);const temperatureMatches=d.ambientC===conditions.ambientC;
    const available=deratingRows.length===1?deratingRows[0].availablePowerW:temperatureMatches?d.availablePowerW:null;
    supply.availablePowerW=electricalNonnegative(available)&&electricalPositive(d.ratedPowerW)?Math.min(available,d.ratedPowerW):null;
    supply.availableCurrentA=electricalPositive(d.ratedCurrentA)&&electricalPositive(d.outputVoltageV)&&supply.availablePowerW!==null?Math.min(d.ratedCurrentA,supply.availablePowerW/d.outputVoltageV,...(electricalNonnegative(d.availableCurrentA)?[d.availableCurrentA]:[])):null;
    const reserve=electricalNonnegative(d.powerReservePercent)?d.powerReservePercent:null;
    supply.requiredPowerW=reserve!==null&&supply.loadW!==null?supply.loadW*(1+reserve/100):null;
    supply.requiredCurrentA=supply.requiredPowerW!==null&&electricalPositive(d.outputVoltageV)?supply.requiredPowerW/d.outputVoltageV:null;
    const missing=[];if(reserve===null)missing.push('powerSupply.powerReservePercent');if(supply.availablePowerW===null)missing.push('powerSupply.availablePowerW');if(supply.availableCurrentA===null)missing.push('powerSupply.availableCurrentA');if(supply.loadW===null)missing.push('led.loadW');if(!electricalSource(snapshot))missing.push('powerSupply.source.document');
    add({reason:'ledSupplyCapacity',status:missing.length?'incomplete':supply.requiredPowerW<=supply.availablePowerW&&supply.requiredCurrentA<=supply.availableCurrentA?'pass':'fail',formula:'requiredW = Σ uniqueSectionW × (1 + reservePercent / 100)',value:supply.requiredPowerW,limit:supply.availablePowerW,unit:'W',inputs:[electricalValue('powerReservePercent',reserve,'%'),electricalValue('requiredCurrentA',supply.requiredCurrentA,'A'),electricalValue('availableCurrentA',supply.availableCurrentA,'A'),electricalValue('passportSource',snapshot?.source,'document')],missing});
    const known=electricalNumber(conditions.ambientC)&&electricalNumber(d.minimumAmbientC)&&electricalNumber(d.maximumAmbientC)&&!!conditions.cooling&&!!d.cooling&&typeof conditions.accessible==='boolean';
    const pass=known&&conditions.ambientC>=d.minimumAmbientC&&conditions.ambientC<=d.maximumAmbientC&&conditions.cooling===d.cooling&&conditions.accessible;
    add({reason:'ledSupplyInstallation',status:known?pass?'pass':'fail':'incomplete',inputs:[electricalValue('ambientC',conditions.ambientC,'°C'),electricalValue('cooling',conditions.cooling,'category'),electricalValue('accessible',conditions.accessible,'boolean')],missing:known?[]:['ledConditions.ambientC','ledConditions.cooling','ledConditions.accessible','powerSupply.minimumAmbientC','powerSupply.maximumAmbientC']});
    if(d.componentKind==='combined')for(const label of electricalUnique(assigned.flatMap(s=>s.out.channels.map(c=>c.label)))){
      const currentA=ledSum(assigned.map(s=>{const channel=s.out.channels.find(c=>c.label===label);return channel?channel.currentA:0;}));const ratings=(d.channels||[]).filter(c=>c.label===label);const limit=ratings.length===1?ratings[0].ratedCurrentA:null;
      add({reason:'ledControllerChannel',status:currentA===null||!electricalPositive(limit)||!electricalSource(snapshot)?'incomplete':currentA<=limit?'pass':'fail',inputs:[electricalValue('channel',label,'label')],value:currentA,limit,unit:'A',missing:[...(currentA===null?['led.channels.'+label+'.currentA']:[]),...(electricalPositive(limit)&&electricalSource(snapshot)?[]:['powerSupply.channels.'+label+'.ratedCurrentA'])]});
    }
    const controlsKnown=!!d.control&&assigned.every(s=>!!s.data.control);const controlsMatch=controlsKnown&&assigned.every(s=>s.section.controllerNodeId||s.data.control===d.control);
    add({reason:'ledControlCompatibility',status:controlsKnown?controlsMatch?'pass':'fail':'incomplete',inputs:[electricalValue('control',d.control,'category')],missing:controlsKnown?[]:['powerSupply.control','led.control']});
  }
}
function ledDcCableChecks(input,cables,demands,ruleSet,checks){
  for(const value of cables){
    const cable=input.cables.find(c=>c.id===value.ref.id),snapshot=cable.profileSnapshot,d=snapshot?.data||{},refs=[value.ref],add=ledContext(ruleSet,checks,refs,'supply');
    const consuming=demands.filter(d=>d.wires?.some(w=>w.cable.id===cable.id));const roots=electricalUnique(consuming.map(d=>d.sourceNodeId||d.row.section.controllerNodeId||d.row.section.powerSupplyNodeId));
    const origin=input.nodes?.find(n=>n.id===roots[0]),source=origin?.data?.powerSupplySnapshot,p=source?.data||{};
    const segments=(cable.walk||[]).map(step=>input.segments?.find(s=>s.id===step.segmentId));
    const actual=value.cores.filter(c=>c.currentA!==0).length;
    const conditions=electricalSource(snapshot)&&d.dcConditionsConfirmed===true&&d.dcLoadedConductors>=actual&&segments.length>0&&segments.every(s=>{const a=s?.installationProfileSnapshot?.data||{};return a.confirmed===true&&a.method===d.dcMethod&&electricalNumber(a.ambientC)&&electricalNumber(d.dcAmbientMaxC)&&a.ambientC<=d.dcAmbientMaxC&&electricalPositive(a.circuits)&&electricalPositive(d.dcCircuitsMax)&&a.circuits<=d.dcCircuitsMax;});
    for(const core of value.cores){
      const c=d.cores.find(row=>row.label===core.core);const iz=conditions&&electricalPositive(c.dcAmpacityA)?c.dcAmpacityA:null;core.ampacityA=iz;
      add({ruleId:'ampacity',reason:'ledDcAmpacity',status:iz===null||core.currentA===null?'incomplete':core.currentA<=iz?'pass':'fail',inputs:[electricalValue('core',core.core,'label'),electricalValue('dcLoadedConductors',actual,'count'),electricalValue('passportSource',snapshot?.source,'document')],value:core.currentA,limit:iz,unit:'A',missing:iz===null?['cable.dcConditionsConfirmed','cores.dcAmpacityA']:[]});
      const thermalKnown=electricalNumber(c.temperatureC)&&electricalNumber(d.maximumTemperatureC);const thermalPass=thermalKnown&&c.temperatureC<=d.maximumTemperatureC;
      add({ruleId:'temperature',reason:'operatingTemperature',status:thermalKnown?thermalPass?'pass':'fail':'incomplete',value:c.temperatureC,limit:d.maximumTemperatureC,unit:'°C',missing:thermalKnown?[]:['cores.temperatureC','cable.maximumTemperatureC']});
    }
    const voltage=ledMax(consuming.map(d=>d.row.data.voltageV)),ratingKnown=electricalPositive(d.ratedVoltageV)&&electricalPositive(voltage);
    add({reason:'cableVoltageRating',status:ratingKnown?d.ratedVoltageV>=voltage?'pass':'fail':'incomplete',value:d.ratedVoltageV,limit:voltage,unit:'V',missing:ratingKnown?[]:['cable.ratedVoltageV']});
    const lowest=ledMax(value.cores.map(c=>c.currentA)),iz=value.cores.length&&value.cores.every(c=>electricalPositive(c.ampacityA))?Math.min(...value.cores.map(c=>c.ampacityA)):null;
    const energy=value.cores.length&&value.cores.every(c=>electricalNonnegative(d.cores.find(row=>row.label===c.core)?.shortCircuitWithstandA2s))?Math.min(...value.cores.map(c=>d.cores.find(row=>row.label===c.core).shortCircuitWithstandA2s)):null;
    let known=false,pass=false;let protectionInputs=[];const branch=cable.dcProtectionSnapshot,b=branch?.data||{};
    if(branch){
      const directions=consuming.flatMap(d=>d.wires.filter(w=>w.cable.id===cable.id).map(w=>JSON.parse(w.travelFrom||w.from)[0]));
      const at=cable.dcProtectionEnd==='from'?cable.from.nodeId:cable.dcProtectionEnd==='to'?cable.to.nodeId:null;
      known=electricalSource(branch)&&!!b.currentKind&&electricalPositive(b.ratedVoltageV)&&electricalPositive(b.ratedA)&&electricalPositive(b.I2A)&&electricalPositive(b.breakingCapacityA)&&electricalPositive(cable.dcFaultCurrentA)&&electricalNonnegative(b.I2tA2s)&&electricalPositive(b.energyMaxFaultA)&&b.conditionsConfirmed===true&&b.energyConditionsConfirmed===true&&iz!==null&&energy!==null&&lowest!==null&&!!at;
      pass=known&&b.currentKind==='DC'&&b.ratedVoltageV>=voltage&&lowest<=b.ratedA&&b.ratedA<=iz&&b.I2A<=1.45*iz&&b.breakingCapacityA>=cable.dcFaultCurrentA&&b.energyMaxFaultA>=cable.dcFaultCurrentA&&b.I2tA2s<=energy&&directions.every(n=>n===at);
      protectionInputs=[electricalValue('currentKind',b.currentKind,'category'),electricalValue('ratedA',b.ratedA,'A'),electricalValue('I2A',b.I2A,'A'),electricalValue('dcFaultCurrentA',cable.dcFaultCurrentA,'A'),electricalValue('I2tA2s',b.I2tA2s,'A²·s'),electricalValue('passportSource',branch.source,'document')];
    }else{
      known=roots.length===1&&electricalSource(source)&&p.outputProtection==='continuousLimit'&&p.dcProtectionConfirmed===true&&electricalNonnegative(p.currentLimitA)&&electricalNonnegative(p.outputFaultEnergyA2s)&&iz!==null&&energy!==null&&lowest!==null;
      pass=known&&lowest<=p.currentLimitA&&p.currentLimitA<=iz&&p.outputFaultEnergyA2s<=energy;
      protectionInputs=[electricalValue('currentLimitA',p.currentLimitA,'A'),electricalValue('outputFaultEnergyA2s',p.outputFaultEnergyA2s,'A²·s'),electricalValue('passportSource',source?.source,'document')];
    }
    add({reason:'ledDcProtection',status:known?pass?'pass':'fail':'incomplete',inputs:protectionInputs,value:lowest,limit:iz,unit:'A',missing:known?[]:[branch?'dcProtectionSnapshot':'powerSupply.dcProtectionConfirmed','cores.shortCircuitWithstandA2s']});
  }
}
function ledAcCircuits(input,supplies,ruleSet,checks){
  const adapted=structuredClone(input),selected=[];
  for(const line of adapted.lines||[]){
    if(line.system!=='power')continue;
    const members=(line.members||[]).filter(m=>supplies.some(s=>s.ref.id===m.nodeId));if(!members.length)continue;selected.push(line);
    if(line.load?.source==='circuitOverride')continue;
    const load={source:'equipment',entries:[...(line.load?.entries||[])],missing:[...(line.load?.missing||[])]};
    for(const member of members){
      if(load.entries.some(e=>e.nodeId===member.nodeId))continue;
      const node=input.nodes.find(n=>n.id===member.nodeId),snapshot=node?.data?.powerSupplySnapshot,d=snapshot?.data||{},supply=supplies.find(s=>s.ref.id===member.nodeId);
      const data={inputKind:d.inputKind,network:'singlePhaseAC',voltageV:d.inputVoltageV,currentA:d.inputCurrentA,powerW:d.inputKind==='activeInput'?d.inputPowerW:supply.loadW,cosPhi:d.powerFactor,efficiency:d.efficiency,simultaneity:1,inrushA:d.inrushA,inrushMs:d.inrushMs,thirdHarmonicPercent:d.thirdHarmonicPercent,leakageMa:d.leakageMa,requiredRcdType:d.requiredRcdType};
      load.entries.push({nodeId:node.id,quantity:1,snapshot:{family:'load',data,source:snapshot?.source}});load.missing=load.missing.filter(m=>m!=='nodes.'+node.id+'.loadSnapshot');
    }
    line.load=load;
  }
  for(const supply of supplies)if(!selected.some(l=>l.members.some(m=>m.nodeId===supply.ref.id)))ledContext(ruleSet,checks,[supply.ref],'supply')({reason:'ledAcMissing',missing:['acInputCircuit']});
  if(!selected.length)return [];
  adapted.lines=selected;const ids=new Set(selected.map(l=>l.id));adapted.cables=adapted.cables.filter(c=>c.roles.some(r=>ids.has(r.lineId)));
  const result=calculateCircuit(adapted,ruleSet);checks.push(...result.checks);return result.values.lines;
}

function ledValidate(input,ruleSet,checks){
  const visit=(data,refs,path)=>{if(!data||typeof data!=='object')return;for(const [key,value] of Object.entries(data)){
    if(typeof value==='number'&&(!Number.isFinite(value)||value<0&&!/C$/.test(key)))ledContext(ruleSet,checks,refs)({status:'fail',reason:'invalidInput',missing:[path+'.'+key],inputs:[electricalValue(key,value,'input')]});
    else if(value&&typeof value==='object')visit(value,refs,path+'.'+key);
  }};
  if(input.geometryProblems?.length)ledContext(ruleSet,checks,input.geometryProblems.flatMap(p=>p.refs||[]))({reason:'geometryRequired',missing:['geometry']});
  for(const row of input.sections||[])visit(row.profileSnapshot?.data,[electricalRef('routingLedSections',row.id)],'led');
  for(const node of input.nodes||[]){visit(node.data?.powerSupplySnapshot?.data,[electricalRef('routingNodes',node.id)],'powerSupply');visit(node.data?.ledConditions,[electricalRef('routingNodes',node.id)],'ledConditions');}
  for(const cable of input.cables||[]){visit(cable.profileSnapshot?.data,[electricalRef('routingCables',cable.id)],'cable');visit(cable.dcProtectionSnapshot?.data,[electricalRef('routingCables',cable.id)],'dcProtection');}
}
function ledSectionChecks(input,row,ruleSet,checks){
  const {section,data:d,out}=row,add=ledContext(ruleSet,checks,[out.ref]),scheme=section.calculation?.feedScheme;
  if(section.geometry?.problems?.length)add({reason:'geometryRequired',refs:[out.ref,...section.geometry.problems.flatMap(p=>p.refs||[])],missing:['geometry']});
  const cutKnown=electricalPositive(d.cutStepMm)&&[section.start?.alongMm,section.end?.alongMm].every(electricalNonnegative);
  const cutPass=cutKnown&&[section.start.alongMm,section.end.alongMm].every(n=>Math.abs(n/d.cutStepMm-Math.round(n/d.cutStepMm))<1e-8);
  add({reason:'ledCutStep',status:cutKnown?cutPass?'pass':'fail':'incomplete',value:[section.start?.alongMm,section.end?.alongMm],limit:d.cutStepMm,unit:'mm',missing:cutKnown?[]:['led.cutStepMm']});
  const maximum=d.maximumLengthM??(electricalPositive(d.maxLengthMm)?d.maxLengthMm/1000:null),lengthKnown=out.lengthM!==null&&electricalPositive(maximum);
  add({reason:'ledMaximumLength',status:lengthKnown?out.lengthM<=maximum?'pass':'fail':'incomplete',value:out.lengthM,limit:maximum,unit:'m',missing:lengthKnown?[]:['led.maximumLengthM']});
  const allowed=String(d.allowedFeeds||'').split(',').map(s=>s.trim()).filter(Boolean),points=section.geometry?.feedPoints||[],positions=points.map(p=>input.nodes?.find(n=>n.id===p.nodeId)?.data?.alongMm??p.alongMm);
  let correct=false;
  if(scheme==='singleEnd')correct=positions.length===1&&[section.start?.alongMm,section.end?.alongMm].some(n=>Math.abs(n-positions[0])<.001);
  if(scheme==='bothEnds')correct=positions.length===2&&[section.start?.alongMm,section.end?.alongMm].every(n=>positions.some(p=>Math.abs(n-p)<.001));
  if(scheme==='intermediate')correct=positions.length>0&&positions.every(n=>electricalNonnegative(n)&&n>=section.start?.alongMm&&n<=section.end?.alongMm);
  const known=allowed.length&&scheme&&points.length===section.feedNodeIds?.length;
  add({reason:'ledFeedScheme',status:known?allowed.includes(scheme)&&correct?'pass':'fail':'incomplete',inputs:[electricalValue('feedScheme',scheme,'category'),electricalValue('allowedFeeds',d.allowedFeeds,'category')],missing:known?[]:['led.allowedFeeds','calculation.feedScheme']});
  const maximumFeedDrop=ledMax(out.feeds.flatMap(f=>f.channels.map(c=>c.dropV))),limit=ledDropLimit(d);
  const boundKnown=d.internalModel==='documentedBound'&&d.internalModelConfirmed===true&&electricalSource(section.profileSnapshot)&&electricalNonnegative(d.internalDropV)&&electricalPositive(d.internalMaximumLengthM)&&electricalPositive(d.internalMaximumCurrentA)&&!!d.internalFeedScheme&&maximumFeedDrop!==null&&limit!==null;
  const boundPass=boundKnown&&out.lengthM<=d.internalMaximumLengthM&&out.commonCurrentA<=d.internalMaximumCurrentA&&scheme===d.internalFeedScheme&&maximumFeedDrop+d.internalDropV<=limit&&!row.conservative;
  out.internalVerified=!!boundPass;out.internalDropBoundV=boundKnown?d.internalDropV:null;
  add({reason:'ledInternalModel',status:boundKnown?boundPass?'pass':row.conservative?'incomplete':'fail':'incomplete',formula:'documented internal bound + supply cable drop ≤ receiver limit; no brightness model',inputs:[electricalValue('internalModel',d.internalModel,'category'),electricalValue('internalMaximumLengthM',d.internalMaximumLengthM,'m'),electricalValue('internalMaximumCurrentA',d.internalMaximumCurrentA,'A'),electricalValue('passportSource',section.profileSnapshot?.source,'document')],value:boundKnown?maximumFeedDrop+d.internalDropV:null,limit,unit:'V',missing:boundKnown&&!row.conservative?[]:['led.internalModel']});
}
function ledSourceConnections(input,graph,sections,ruleSet,checks){
  const visited=new Set();
  for(const root of graph.graph.keys()){
    if(visited.has(root))continue;const queue=[root],sources=[];visited.add(root);
    for(const key of queue){
      const [nodeId,portId,signal]=JSON.parse(key),node=input.nodes?.find(n=>n.id===nodeId),port=node?.ports?.find(p=>p.id===portId);
      if(['powerSupply','controller'].includes(node?.kind)&&port?.kind==='dcOutput')sources.push({nodeId,portId,signal});
      for(const edge of graph.graph.get(key)||[])if(!visited.has(edge.to)){visited.add(edge.to);queue.push(edge.to);}
    }
    if(sources.length>1)ledContext(ruleSet,checks,sources.map(s=>electricalRef('routingNodes',s.nodeId)))({status:'fail',reason:new Set(sources.map(s=>s.nodeId)).size>1?'ledParallelSupplies':'ledShortedChannels'});
  }
  for(let i=0;i<sections.length;i++)for(let j=i+1;j<sections.length;j++){
    const a=sections[i],b=sections[j];
    if(a.section.markId===b.section.markId&&Math.max(a.section.start.alongMm,b.section.start.alongMm)<Math.min(a.section.end.alongMm,b.section.end.alongMm))ledContext(ruleSet,checks,[a.out.ref,b.out.ref])({status:'fail',reason:'ledOverlappingSections'});
  }
}
function ledControllers(input,sections,graph,ruleSet,checks,demands,assumptions){
  const rows=[];
  for(const id of electricalUnique(sections.map(s=>s.section.controllerNodeId).filter(Boolean))){
    const assigned=sections.filter(s=>s.section.controllerNodeId===id),node=input.nodes?.find(n=>n.id===id),snapshot=node?.data?.powerSupplySnapshot,d=snapshot?.data||{},ref=electricalRef('routingNodes',id),add=ledContext(ruleSet,checks,[ref],'supply');
    const supplyIds=electricalUnique(assigned.map(s=>s.section.powerSupplyNodeId));
    const outputW=ledSum(assigned.map(s=>s.out.powerW)),voltage=d.outputVoltageV,known=electricalPositive(d.efficiency)&&d.efficiency<=1&&electricalNonnegative(d.idlePowerW)&&electricalPositive(voltage)&&outputW!==null;
    const inputPowerW=known?outputW/d.efficiency+d.idlePowerW:null;const inputCurrentA=inputPowerW!==null&&electricalPositive(d.inputVoltageV)?inputPowerW/d.inputVoltageV:null;
    const out={ref,outputW,inputPowerW,inputCurrentA,supplyCableDropV:null,controllerDropV:electricalNonnegative(d.controllerVoltageDropV)?d.controllerVoltageDropV:null,channels:[]};
    const sourceOk=electricalSource(snapshot);const inputVoltageKnown=electricalPositive(d.inputVoltageV)&&supplyIds.every(id=>electricalPositive(input.nodes?.find(n=>n.id===id)?.data?.powerSupplySnapshot?.data?.outputVoltageV));
    const compatible=sourceOk&&inputVoltageKnown&&d.inputVoltageV===voltage&&supplyIds.every(id=>input.nodes.find(n=>n.id===id).data.powerSupplySnapshot.data.outputVoltageV===d.inputVoltageV)&&d.outputKind==='CV'&&assigned.every(s=>s.data.voltageV===voltage&&!!s.data.control&&s.data.control===d.control);
    add({reason:'ledControllerCompatibility',status:sourceOk&&inputVoltageKnown&&d.outputKind&&electricalPositive(voltage)&&d.control?compatible?'pass':'fail':'incomplete',inputs:[electricalValue('outputVoltageV',voltage,'V'),electricalValue('control',d.control,'category')],missing:compatible?[]:['controller.inputVoltageV','controller.outputVoltageV','controller.control']});
    add({reason:'ledControllerInput',status:known&&inputCurrentA!==null?'pass':'incomplete',value:inputCurrentA,unit:'A',formula:'Iinput = (Σ uniqueSectionW / η + idleW) / Unom',inputs:[electricalValue('efficiency',d.efficiency,'1'),electricalValue('idlePowerW',d.idlePowerW,'W'),electricalValue('passportSource',snapshot?.source,'document')],missing:known&&inputCurrentA!==null?[]:['controller.efficiency','controller.idlePowerW','controller.inputVoltageV']});
    if(supplyIds.length!==1)add({status:'fail',reason:'ledParallelSupplies'});
    const current=ledSum(assigned.map(s=>s.out.commonCurrentA));const capacityKnown=electricalPositive(d.availableCurrentA)&&electricalNonnegative(d.availablePowerW)&&current!==null&&outputW!==null&&sourceOk;
    add({reason:'ledControllerCapacity',status:capacityKnown?current<=d.availableCurrentA&&outputW<=d.availablePowerW?'pass':'fail':'incomplete',value:current,limit:d.availableCurrentA,unit:'A',missing:capacityKnown?[]:['controller.availableCurrentA','controller.availablePowerW']});
    for(const label of electricalUnique(assigned.flatMap(s=>s.out.channels.map(c=>c.label)))){
      const currentA=ledSum(assigned.map(s=>{const channel=s.out.channels.find(c=>c.label===label);return channel?channel.currentA:0;}));const rating=d.channels?.filter(c=>c.label===label),limit=rating?.length===1?rating[0].ratedCurrentA:null;
      out.channels.push({label,currentA});add({reason:'ledControllerChannel',status:currentA===null||!electricalPositive(limit)||!sourceOk?'incomplete':currentA<=limit?'pass':'fail',inputs:[electricalValue('channel',label,'label')],value:currentA,limit,unit:'A',missing:[...(currentA===null?['led.channels.'+label+'.currentA']:[]),...(electricalPositive(limit)&&sourceOk?[]:['controller.channels.'+label+'.ratedCurrentA'])]});
    }
    const conditions=node?.data?.ledConditions||{};const conditionKnown=electricalNumber(conditions.ambientC)&&electricalNumber(d.minimumAmbientC)&&electricalNumber(d.maximumAmbientC)&&!!conditions.cooling&&!!d.cooling&&typeof conditions.accessible==='boolean';
    add({reason:'ledSupplyInstallation',status:conditionKnown?conditions.ambientC>=d.minimumAmbientC&&conditions.ambientC<=d.maximumAmbientC&&conditions.ambientC===d.ambientC&&conditions.cooling===d.cooling&&conditions.accessible?'pass':'fail':'incomplete',missing:conditionKnown?[]:['ledConditions','controller.minimumAmbientC','controller.maximumAmbientC']});
    if(out.controllerDropV===null)add({reason:'ledControllerDrop',missing:['controller.controllerVoltageDropV']});
    const section={...assigned[0].section,powerSupplyNodeId:supplyIds[0],controllerNodeId:null,channelMap:[]},row={section,data:{voltageV:voltage},out:{...out,channels:[{label:'return',currentA:inputCurrentA}],feeds:[]},modes:[{label:'controllerMaximum',channels:['return']}],conservative:false,controller:out};
    const refs=[ref],root=supplyIds[0],forward=graph.path(ledEnd(input,section,root,'common','dcOutput'),ledEnd(input,section,id,'common','dcInput'),refs),backward=graph.path(ledEnd(input,section,root,'return','dcOutput'),ledEnd(input,section,id,'return','dcInput'),refs);
    if(!forward?.length||!backward?.length)add({reason:'ledPathMissing',missing:['controller.inputPath']});
    const feed={ref,channels:[]};row.out.feeds.push(feed);
    demands.push({row,channel:row.out.channels[0],feed,currentA:inputCurrentA,wires:forward&&backward?[...forward,...backward]:null,sourceNodeId:root});
    if(assigned.some(s=>s.modes.length>1))assumptions.push({reason:'ledControllerMaximumEstimate',refs:[ref]});
    rows.push(row);
  }
  return rows;
}

export function buildLedSupplyReport(project,selection={},ruleSet=routingRuleSet(),context={}){
  const input=selection.placement ? preparePowerSupplyPlacement(project,selection.sectionIds,[]).input : buildCalculationInput(project,selection).input;
  const result=calculateLedSupply(input,ruleSet);
  return {createdAt:context.createdAt||new Date().toISOString(),kind:'ledSupply',methodVersion:result.methodVersion,inputStamp:result.inputStamp,inputSnapshot:structuredClone(input),sourceVersions:{ruleSetId:ruleSet?.id||null,ruleSetVersion:ruleSet?.version||null},results:{calculation:result,issues:result.checks.filter(c=>['fail','incomplete'].includes(c.status)).map((check,index)=>({key:'ledSupply:'+JSON.stringify([check.refs,check.ruleId,check.reason,check.missing]),scope:'ledSupply',code:check.reason,severity:check.status==='fail'?'error':'incomplete',refs:check.refs,field:check.missing[0]||'',ruleId:check.ruleId}))},issuedState:result.status==='complete'?'checked':'draft'};
}
export function routingLedReportState(project,report,ruleSet=routingRuleSet()){
  if(!report)return 'idle';
  if(report.kind!=='ledSupply'||report.methodVersion!==(report.inputSnapshot?ledMethod(report.inputSnapshot):ROUTING_LED_METHOD)||report.sourceVersions?.ruleSetId!==ruleSet?.id||report.sourceVersions?.ruleSetVersion!==ruleSet?.version||!report.inputSnapshot)return 'stale';
  const selection=report.inputSnapshot.selection||{};
  const current=selection.placement ? routingInputStamp(preparePowerSupplyPlacement(project,selection.sectionIds,[]).input) : buildCalculationInput(project,selection).stamp;
  return current===report.inputStamp&&routingInputStamp(report.inputSnapshot)===report.inputStamp?'current':'stale';
}

// Close over every section sharing these sources, every DC path, and all members
// of their AC circuits. An unrelated circuit/report cannot invalidate this choice.
function supplyPlacementCalculationInput(project,sectionIds,pendingPassageIds=[]) {
  const sections=(project.routingLedSections||[]).filter(s=>!sectionIds||sectionIds.includes(s.id)),nodes=new Set(sections.flatMap(s=>[s.powerSupplyNodeId,s.controllerNodeId,...s.feedNodeIds].filter(Boolean)));
  const lines=project.routingLines||[],cables=project.routingCables||[];const lineIds=new Set();
  let changed=true;
  while(changed){changed=false;for(const cable of cables){if(!cable.roles.some(r=>lines.some(l=>l.id===r.lineId&&l.system==='ledDc'))||![cable.from.nodeId,cable.to.nodeId].some(id=>nodes.has(id)))continue;
    for(const end of [cable.from,cable.to])if(!nodes.has(end.nodeId)){nodes.add(end.nodeId);changed=true;}
    for(const role of cable.roles)lineIds.add(role.lineId);
  }}
  for(const line of lines)if(line.system==='power'&&line.members.some(m=>sections.some(s=>s.powerSupplyNodeId===m.nodeId)))lineIds.add(line.id);
  const cableIds=cables.filter(c=>c.roles.some(r=>lineIds.has(r.lineId))).map(c=>c.id);
  // Empty selections have a legacy "all" meaning in buildCalculationInput.
  const raw=buildCalculationInput(project,{lineIds:[...lineIds],cableIds}).input;
  const selectedCables=raw.cables.filter(c=>cableIds.includes(c.id)),selectedLines=raw.lines.filter(l=>lineIds.has(l.id));
  for(const line of selectedLines)for(const end of [line.source,...line.members])nodes.add(end.nodeId);
  const segmentIds=new Set(selectedCables.flatMap(c=>c.walk.map(step=>step.segmentId)));
  for(const segment of raw.segments)if(segmentIds.has(segment.id)){nodes.add(segment.fromNodeId);nodes.add(segment.toNodeId);}
  const relevant=p=>p.refs?.some(r=>r.collection==='routingCables'&&cableIds.includes(r.id)||r.collection==='routingNodes'&&nodes.has(r.id)||r.collection==='routingSegments'&&segmentIds.has(r.id));
  const allProblems=[...raw.geometryProblems,...buildRoutingGeometry(project).problems].filter(relevant);
  const pendingGeometryProblems=allProblems.filter(p=>p.code==='passage'&&p.refs?.some(r=>r.collection==='routingSegments'&&raw.segments.some(s=>s.id===r.id&&pendingPassageIds.includes(s.passageId))));
  const geometryProblems=allProblems.filter(p=>!pendingGeometryProblems.includes(p)).filter((p,index,all)=>all.findIndex(other=>routingInputStamp(other)===routingInputStamp(p))===index);
  return {input:{...raw,sections:raw.sections.filter(s=>sections.some(row=>row.id===s.id)),cables:selectedCables,lines:selectedLines,nodes:raw.nodes.filter(n=>nodes.has(n.id)),segments:raw.segments.filter(s=>segmentIds.has(s.id)),geometryProblems},pendingGeometryProblems};
}

/** Authoritative placement assessment: the only permitted preliminary gap is the
 * strip's documented internal bound. Every related source/controller load and
 * member of the AC circuit participates, independently of stored reports.
 */
function preparePowerSupplyPlacement(project,sectionIds,pendingPassageIds) {
  const allSections=project.routingLedSections||[];
  const closeSections=(initial,includeAc)=>{
    const selected=new Set(initial),sources=new Set(),controllers=new Set();let expanded=true;
    while(expanded){expanded=false;for(const s of allSections){
      if(!selected.has(s.id)&&!sources.has(s.powerSupplyNodeId)&&!controllers.has(s.controllerNodeId))continue;
      if(!selected.has(s.id)){selected.add(s.id);expanded=true;}
      if(s.powerSupplyNodeId&&s.powerSupplyNodeId!=='0'&&!sources.has(s.powerSupplyNodeId)){sources.add(s.powerSupplyNodeId);expanded=true;}
      if(s.controllerNodeId&&!controllers.has(s.controllerNodeId)){controllers.add(s.controllerNodeId);expanded=true;}
    }
    if(includeAc)for(const line of project.routingLines||[])if(line.system==='power'&&line.members.some(m=>sources.has(m.nodeId)))for(const member of line.members){
      if(!sources.has(member.nodeId)&&project.routingNodes?.some(n=>n.id===member.nodeId&&n.kind==='powerSupply')){sources.add(member.nodeId);expanded=true;}
    }}
    return allSections.filter(s=>selected.has(s.id)).map(s=>s.id);
  };
  const ids=closeSections(sectionIds||allSections.map(s=>s.id),false);
  // Other sources sharing AC protection contribute their complete actual loads.
  // They are calculation dependencies, not permission to relocate/reassign them.
  const calculationSectionIds=closeSections(ids,true);
  const prepared=supplyPlacementCalculationInput(project,calculationSectionIds,pendingPassageIds);
  return {...prepared,sectionIds:ids,calculationSectionIds,input:{...prepared.input,selection:{...prepared.input.selection,placement:true,sectionIds:sectionIds || ids}}};
}

export function calculatePowerSupplyPlacement(project,sectionIds,{pendingPassageIds=[]}={}) {
  const prepared=preparePowerSupplyPlacement(project,sectionIds,pendingPassageIds);
  const calculation=calculateLedSupply(prepared.input);
  const preliminaryChecks=calculation.checks.filter(check=>check.status==='incomplete'&&check.reason==='ledInternalModel'&&check.missing.length>0&&check.missing.every(field=>field==='led.internalModel'));
  const blockingChecks=calculation.checks.filter(check=>check.status==='fail'||check.status==='incomplete'&&!preliminaryChecks.includes(check));
  return {status:blockingChecks.length||!prepared.sectionIds.length?'blocked':preliminaryChecks.length?'draft':'complete',calculation,sectionIds:prepared.sectionIds,calculationSectionIds:prepared.calculationSectionIds,blockingChecks,preliminaryChecks,pendingGeometryProblems:prepared.pendingGeometryProblems};
}

/** Site checks repeated by the model writer, using actual nodes and passports.
 * Preview labels, client statuses and claimed capacities confer no permission.
 */
export function validatePowerSupplyPlacementSites(project,placements,sectionIds) {
  const problems=[],nodes=project.routingNodes||[];
  const problem=(code,id,field)=>problems.push(routingIssue(code,field,[{collection:'routingNodes',id}]));
  const inside=(point,polygon)=>pointInOutline(point,polygon)||polygon.some((a,i)=>{const b=polygon[(i+1)%polygon.length],len=Math.hypot(b.x-a.x,b.y-a.y);return len>0&&Math.abs((b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x))<=.001*len&&(point.x-a.x)*(point.x-b.x)+(point.y-a.y)*(point.y-b.y)<=.001;});
  const required=[...new Set((project.routingLedSections||[]).filter(s=>sectionIds.includes(s.id)).map(s=>s.powerSupplyNodeId))];
  if(!Array.isArray(placements)||required.some(id=>placements.filter(p=>p.nodeId===id).length!==1))return [routingIssue('placementInvariant')];
  for(const placed of placements){
    const node=nodes.find(n=>n.id===placed.nodeId&&n.kind==='powerSupply'),zone=project.routingConstraints?.find(z=>z.id===placed.zoneId&&z.kind==='equipmentZone');
    if(!node||!zone||zone.schemeId!==node.schemeId||!routingConstraintValid(zone)){problem('placementZone',placed.nodeId,'position');continue;}
    const d=node.data?.powerSupplySnapshot?.data||{},conditions=node.data?.ledConditions||{},settings=zone.settings;
    if(settings.accessible!==true||!electricalNumber(settings.ambientC)||!settings.cooling||conditions.accessible!==true||conditions.ambientC!==settings.ambientC||conditions.cooling!==settings.cooling)problem('placementConditions',node.id,'data.ledConditions');
    if(['widthMm','depthMm','heightMm'].some(k=>!electricalPositive(d[k])||!electricalPositive(settings[k])||settings[k]<d[k])){problem('placementDimensions',node.id,'data.powerSupplySnapshot');continue;}
    const p=node.position,polygon=zone.geometry.pointsMm;
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>({x:p.xMm+x*d.widthMm/2,y:p.yMm+y*d.depthMm/2}));
    // Check corners and polygon/rectangle edge intersections, including concave places.
    const crosses=(a,b,c,e)=>{const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);return cross(a,b,c)*cross(a,b,e)<-1e-8&&cross(c,e,a)*cross(c,e,b)<-1e-8;};
    if(!corners.every(c=>inside(c,polygon))||corners.some((a,i)=>polygon.some((b,j)=>crosses(a,corners[(i+1)%4],b,polygon[(j+1)%polygon.length]))))problem('placementDimensions',node.id,'position');
    const world=routingPointWorld(project,node);
    if(!world.xyzMm||settings.fullHeight!==true&&(world.xyzMm.z-world.source.baseMm<zone.geometry.minZMm||world.xyzMm.z-world.source.baseMm+d.heightMm>zone.geometry.maxZMm))problem('placementDimensions',node.id,'position.offsetMm');
    for(const other of nodes){if(other.id===node.id||other.kind!=='powerSupply'||other.schemeId!==node.schemeId)continue;
      const od=other.data?.powerSupplySnapshot?.data||{};const ow=routingPointWorld(project,other);
      if(!ow.xyzMm||!world.xyzMm)continue;
      if(Math.abs(p.xMm-other.position.xMm)<(d.widthMm+(od.widthMm||0))/2&&Math.abs(p.yMm-other.position.yMm)<(d.depthMm+(od.depthMm||0))/2&&world.xyzMm.z<ow.xyzMm.z+(od.heightMm||.001)&&ow.xyzMm.z<world.xyzMm.z+d.heightMm)problem('placementDimensions',node.id,'position');
    }
  }
  return problems;
}

registerRoutingPlacementValidator((project,preview)=>{
  const assessment=calculatePowerSupplyPlacement(project,preview.scopeSectionIds);
  return {assessment,siteProblems:validatePowerSupplyPlacementSites(project,preview.powerSupplies,assessment.sectionIds)};
});
