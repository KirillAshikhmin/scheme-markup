import { buildRoutingGeometry, routingCablePath, routingLedGeometry } from "./geometry.js";
import { routingInputStamp, routingIssue, ROUTING_PROFILE_FIELDS, ROUTING_ELECTRICAL_FIELDS } from "./model.js";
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

export const ROUTING_ELECTRICAL_METHOD = 'electrical-1.0.0';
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
  return {status:status==='complete'&&!applicable?'partial':status,values:{applicable,loadA:lines.length===1?lines[0].loadA:null,lines},checks,missing:electricalUnique([...checks.flatMap(c=>c.missing),...(!applicable?['activePowerCircuit']:[])]),assumptions:[],methodVersion:ROUTING_ELECTRICAL_METHOD,inputStamp:routingInputStamp(input),ruleSet:{id:ruleSet?.id||null,version:ruleSet?.version||null}};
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
function electricalGraphPaths(input,line,load,ctx){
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
    if(peNeeded){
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
  const e={...input.settings?.electrical,...line.settings?.electrical},tn=['TN-S','TN-C-S','TN-C'].includes(e.earthing),tt=e.earthing==='TT';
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
  const e={...input.settings?.electrical,...line.settings?.electrical},snapshot=line.settings?.protectionSnapshot,p=snapshot?.data||{},d=electricalOvercurrent(snapshot),tn=['TN-S','TN-C-S','TN-C'].includes(e.earthing),tt=e.earthing==='TT';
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
  const key=(end,signal)=>electricalEndpointKey(end)+':'+(signal||end.signal),groups=[];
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
  const empty=reason=>({status:'partial',selected:null,variants:[],reasons:[reason],missing:[reason],methodVersion:ROUTING_ELECTRICAL_METHOD,inputStamp:routingInputStamp(base)});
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
  return {status:selected?.status||'invalid',selected,variants,reasons:selected?selected.reasons:variants.flatMap(v=>v.reasons),missing:electricalUnique((selected?.missing)||variants.flatMap(v=>v.missing)),methodVersion:ROUTING_ELECTRICAL_METHOD,inputStamp:routingInputStamp(base)};
}

export function buildElectricalReport(project,selection={},ruleSet=routingRuleSet(),context={}){
  const {input}=buildCalculationInput(project,selection),result=calculateCircuit(input,ruleSet);
  return {createdAt:context.createdAt||new Date().toISOString(),kind:'electrical',methodVersion:ROUTING_ELECTRICAL_METHOD,inputStamp:result.inputStamp,inputSnapshot:structuredClone(input),sourceVersions:{ruleSetId:ruleSet?.id||null,ruleSetVersion:ruleSet?.version||null},results:{calculation:result,issues:result.checks.filter(c=>['fail','incomplete'].includes(c.status)).map((check,index)=>({key:'electrical:'+index,code:check.reason,severity:check.status==='fail'?'error':'incomplete',refs:check.refs,field:check.missing[0]||'',ruleId:check.ruleId}))},issuedState:result.status==='complete'?'checked':'draft'};
}
export function routingElectricalReportState(project,report,ruleSet=routingRuleSet()){
  if(!report)return 'idle';
  if(report.kind!=='electrical'||report.methodVersion!==ROUTING_ELECTRICAL_METHOD||report.sourceVersions?.ruleSetId!==ruleSet?.id||report.sourceVersions?.ruleSetVersion!==ruleSet?.version||!report.inputSnapshot)return 'stale';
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
