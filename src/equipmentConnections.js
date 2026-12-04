import { equipmentDriverBindingValid, equipmentUnitElectricalValid, equipmentFunctionElectricalValid } from './equipmentConnectionData.js';
import { routingInputStamp } from './routing/model.js';
import { electricalInputPower } from './routing/loadValues.js';
import { routingLineContacts, routingPortConductors, routingContactPath } from './routing/contactPaths.js';

const equipmentWireRows = (project,key) => Array.isArray(project?.[key]) ? project[key] : [];
const equipmentWireObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const equipmentWireFinite = value => Number.isFinite(value) && value >= 0;
const equipmentWirePositive = value => Number.isFinite(value) && value > 0;
const equipmentWireClone = value => structuredClone(value);
const equipmentWireRef = (collection,id) => ({collection,id:String(id ?? '0')});
const equipmentWireUnique = (rows,id) => {const found=rows.filter(row=>row?.id===id);return found.length===1?found[0]:null;};
const equipmentWireGet = (project,key,id) => equipmentWireUnique(equipmentWireRows(project,key),id);
const equipmentWireTargetKey = target => routingInputStamp(target?.kind==='inputFunction'?['inputFunction',target.functionId]:target?.kind==='markPort'?['markPort',target.markId,target.nodeId,target.portId]:['ledChannel',target?.ledSectionId,target?.channel]);
const equipmentWireDedupe = rows => [...new Map(rows.map(row=>[routingInputStamp(row),row])).values()];
function equipmentWireIssue(code,collection='equipmentUnits',id='0',field='',refs=[],severity='incomplete',args={}) {
  return {code,key:[collection,id,code,field].join(':'),messageKey:'equipmentConnections.problems.'+code,args,refs:equipmentWireDedupe([equipmentWireRef(collection,id),...refs]),severity,field};
}
function equipmentWireMerge(previous,next) {
  if(!equipmentWireObject(previous)||!equipmentWireObject(next))return equipmentWireClone(next);
  return Object.fromEntries([...new Set([...Object.keys(previous),...Object.keys(next)])].map(key=>[key,Object.hasOwn(next,key)?equipmentWireMerge(previous[key],next[key]):equipmentWireClone(previous[key])]));
}
function equipmentWirePort(project,end) {
  const node=equipmentWireGet(project,'routingNodes',end?.nodeId);
  const port=equipmentWireUnique(Array.isArray(node?.ports)?node.ports:[],end?.portId);
  return node&&port?{node,port}:null;
}
function equipmentWireSourceVerified(snapshot) {
  return typeof snapshot?.source?.document==='string' && !!snapshot.source.document.trim() && (snapshot.source.status==null||snapshot.source.status==='verified');
}
function equipmentWireEvidenceVerified(evidence) {return evidence?.status==='verified'&&typeof evidence.source==='string'&&!!evidence.source.trim();}
function equipmentWireInspect(project,context) {
  const problems=[];
  const add=(code,kind,row,field='',refs=[],severity='error',args={})=>problems.push(equipmentWireIssue(code,kind,row?.id,field,refs,severity,args));
  const get=(kind,id)=>equipmentWireGet(project,kind,id);
  if(typeof context?.isPhysicalMark!=='function')add('contextMissing','driverBindings',null,'context.isPhysicalMark');
  for(const node of equipmentWireRows(project,'routingNodes')) {
    const declared=node.data?.equipmentUnitId;
    if(declared!=null&&!get('equipmentUnits',declared))add('bindingReferenceMissing','routingNodes',node,'data.equipmentUnitId',[equipmentWireRef('equipmentUnits',declared)]);
    const owners=[...new Set([...(declared!=null?[declared]:[]),...equipmentWireRows(project,'equipmentUnits').filter(unit=>unit.location?.routingNodeId===node.id).map(unit=>unit.id)])];
    if(owners.length>1)add('bindingOwnerMismatch','routingNodes',node,'data.equipmentUnitId',owners.map(id=>equipmentWireRef('equipmentUnits',id)));
  }
  for(const section of equipmentWireRows(project,'routingLedSections'))if(section.equipmentUnitId!=null&&!get('equipmentUnits',section.equipmentUnitId))add('bindingReferenceMissing','routingLedSections',section,'equipmentUnitId',[equipmentWireRef('equipmentUnits',section.equipmentUnitId)]);

  const physical=(kind,row,id,field)=>{
    const mark=get('marks',id);
    if(!mark)add('bindingReferenceMissing',kind,row,field,[equipmentWireRef('marks',id)]);
    else if(typeof context?.isPhysicalMark==='function'){
      const decision=context.isPhysicalMark(project,id);
      if(decision!==true)add(decision===false?'virtualEndpoint':'contextMissing',kind,row,field,[equipmentWireRef('marks',id)]);
    }
  };
  const nodeEnd=(kind,row,end,field,unitId=null)=>{
    const found=equipmentWirePort(project,end);
    if(!found){add('bindingReferenceMissing',kind,row,field,[equipmentWireRef('routingNodes',end?.nodeId),equipmentWireRef('routingPorts',end?.portId)]);return null;}
    if(found.node.host?.markId!=null)physical(kind,row,found.node.host.markId,field);
    if(unitId&&found.node.data?.equipmentUnitId!=null&&found.node.data.equipmentUnitId!==unitId)add('bindingOwnerMismatch',kind,row,field,[equipmentWireRef('routingNodes',found.node.id),equipmentWireRef('equipmentUnits',found.node.data.equipmentUnitId)]);
    if(end.signal!=null&&(found.port.signals||[]).filter(signal=>signal.signal===end.signal).length!==1)add('bindingSignalMissing',kind,row,field,[equipmentWireRef('routingPorts',found.port.id)],'error',{signal:end.signal});
    return found;
  };
  for(const kind of ['equipmentUnits','equipmentFunctions','driverBindings']){
    const rows=equipmentWireRows(project,kind);
    if(project?.[kind]!=null&&!Array.isArray(project[kind]))add('recordInvalid',kind,null,kind);
    for(const row of rows){
      if(!equipmentWireObject(row)){add('recordInvalid',kind,row);continue;}
      if(rows.filter(other=>other?.id===row.id).length>1)add('identityConflict',kind,row,'id');
      if(row.key&&rows.filter(other=>other?.key===row.key).length>1)add('identityConflict',kind,row,'key');
      if(kind==='equipmentUnits'&&!equipmentUnitElectricalValid(row.electrical)||kind==='equipmentFunctions'&&!equipmentFunctionElectricalValid(row.electrical)||kind==='driverBindings'&&!equipmentDriverBindingValid(row))add('recordInvalid',kind,row);
      if(kind==='equipmentUnits'){
        if(row.location?.markId!=null)physical(kind,row,row.location.markId,'location.markId');
        if(row.location?.routingNodeId!=null){const node=get('routingNodes',row.location.routingNodeId);if(!node)add('bindingReferenceMissing',kind,row,'location.routingNodeId',[equipmentWireRef('routingNodes',row.location.routingNodeId)]);else if(node.host?.markId!=null)physical(kind,row,node.host.markId,'location.routingNodeId');}
      }
      if(kind==='equipmentFunctions'){
        if(row.unitId!=null&&!get('equipmentUnits',row.unitId))add('bindingReferenceMissing',kind,row,'unitId',[equipmentWireRef('equipmentUnits',row.unitId)]);
        for(const end of Array.isArray(row.endpoints)?row.endpoints:[])nodeEnd(kind,row,end,'endpoints',row.unitId);
      }
    }
  }
  const bindings=equipmentWireRows(project,'driverBindings').filter(equipmentWireObject);
  for(const row of bindings){
    const source=get('equipmentFunctions',row.outputFunctionId);
    if(!source)add('bindingReferenceMissing','driverBindings',row,'outputFunctionId',[equipmentWireRef('equipmentFunctions',row.outputFunctionId)]);
    else if(source.kind!=='output')add('bindingRoleMismatch','driverBindings',row,'outputFunctionId',[equipmentWireRef('equipmentFunctions',source.id)]);
    const target=row.target;
    if(target?.kind==='inputFunction'){
      const fn=get('equipmentFunctions',target.functionId);
      if(!fn)add('bindingReferenceMissing','driverBindings',row,'target.functionId',[equipmentWireRef('equipmentFunctions',target.functionId)]);
      else if(fn.kind!=='input')add('bindingRoleMismatch','driverBindings',row,'target.functionId',[equipmentWireRef('equipmentFunctions',fn.id)]);
    }else if(target?.kind==='markPort'){
      physical('driverBindings',row,target.markId,'target.markId');
      const end=nodeEnd('driverBindings',row,target,'target.portId');
      if(end&&end.node.host?.markId!==target.markId)add('bindingOwnerMismatch','driverBindings',row,'target.markId',[equipmentWireRef('routingNodes',target.nodeId),equipmentWireRef('marks',target.markId)]);
    }else if(target?.kind==='ledChannel'){
      const section=get('routingLedSections',target.ledSectionId);
      if(!section)add('bindingReferenceMissing','driverBindings',row,'target.ledSectionId',[equipmentWireRef('routingLedSections',target.ledSectionId)]);
      else {
        if(section.markId!=null)physical('driverBindings',row,section.markId,'target.ledSectionId');
        const maps=(section.channelMap||[]).filter(map=>map.channel===target.channel);
        if(!maps.length&&!(section.profileSnapshot?.data?.channels||[]).some(channel=>channel.label===target.channel))add('bindingSignalMissing','driverBindings',row,'target.channel',[equipmentWireRef('routingLedSections',section.id)],'error',{signal:target.channel});
        for(const map of maps)if(map.nodeId&&map.portId)nodeEnd('driverBindings',row,map,'target.channelMap');
      }
    }
    if(row.lineId!=null&&!get('routingLines',row.lineId))add('bindingReferenceMissing','driverBindings',row,'lineId',[equipmentWireRef('routingLines',row.lineId)]);
    const peers=bindings.filter(other=>equipmentWireTargetKey(other.target)===equipmentWireTargetKey(target));
    if(peers.length>1)add('bindingTargetAmbiguous','driverBindings',row,'target',peers.map(other=>equipmentWireRef('driverBindings',other.id)));
  }
  const assignmentEdges=bindings.flatMap(binding=>{
    const source=get('equipmentFunctions',binding.outputFunctionId);
    const target=binding.target?.kind==='inputFunction'?get('equipmentFunctions',binding.target.functionId):null;
    return source?.unitId&&target?.unitId?[{binding,from:source.unitId,to:target.unitId}]:[];
  });
  for(const edge of assignmentEdges){
    const seen=new Set();const queue=[edge.to];
    for(const id of queue){if(seen.has(id))continue;seen.add(id);for(const next of assignmentEdges.filter(item=>item.from===id))queue.push(next.to);}
    if(seen.has(edge.from))add('conversionCycle','driverBindings',edge.binding,'target',[equipmentWireRef('equipmentUnits',edge.from),equipmentWireRef('equipmentUnits',edge.to)]);
  }
  for(const section of equipmentWireRows(project,'routingLedSections'))for(const map of section.channelMap||[]){
    if(map.functionId==null)continue;
    const fn=get('equipmentFunctions',map.functionId);const refs=[equipmentWireRef('equipmentFunctions',map.functionId)];
    if(!fn){add('bindingReferenceMissing','routingLedSections',section,'channelMap.functionId',refs);continue;}
    const ends=(fn.endpoints||[]).filter(end=>end.nodeId===map.nodeId&&end.portId===map.portId);
    if(!ends.length)add('bindingOwnerMismatch','routingLedSections',section,'channelMap.functionId',refs);
    else if(map.signal!=null&&ends.some(end=>end.signal!=null)){
      if(!ends.some(end=>end.signal===map.signal))add('bindingSignalMissing','routingLedSections',section,'channelMap.signal',refs);
    }else add('bindingSignalUnknown','routingLedSections',section,'channelMap.signal',refs,'incomplete');
  }
  for(const node of equipmentWireRows(project,'routingNodes'))for(const port of node.ports||[]){
    const binding=port.ioBinding;if(binding?.equipmentFunctionId==null)continue;
    const fn=get('equipmentFunctions',binding.equipmentFunctionId);const refs=[equipmentWireRef('equipmentFunctions',binding.equipmentFunctionId),equipmentWireRef('routingNodes',node.id)];
    if(!fn){add('bindingReferenceMissing','routingPorts',port,'ioBinding.equipmentFunctionId',refs);continue;}
    if(fn.kind!==binding.direction)add('bindingRoleMismatch','routingPorts',port,'ioBinding.direction',refs);
    const unit=get('equipmentUnits',fn.unitId);
    const marks=new Set([unit?.location?.markId,...equipmentWireHostNodes(project,unit).map(host=>host.host?.markId),...(fn.endpoints||[]).map(end=>get('routingNodes',end.nodeId)?.host?.markId)]);
    if(!marks.has(binding.moduleMarkId))add('bindingOwnerMismatch','routingPorts',port,'ioBinding.moduleMarkId',[...refs,equipmentWireRef('marks',binding.moduleMarkId)]);
    const explicit=(fn.endpoints||[]).filter(end=>end.signal!=null);
    if(binding.signal!=null&&explicit.length){if(!explicit.some(end=>end.signal===binding.signal))add('bindingSignalMissing','routingPorts',port,'ioBinding.signal',refs);}
    else add('bindingSignalUnknown','routingPorts',port,'ioBinding.signal',refs,'incomplete');
  }
  return equipmentWireDedupe(problems);
}
// Полная проверка пересчитывается на каждого потребителя. Кэш берётся
// только для штатного признака физической метки: нестандартный контекст
// (правки, тесты) считается заново и видит свежие данные.
const equipmentWireInspectCache = new WeakMap();
function equipmentWireInspected(project, context) {
  if (context?.standard !== true) return equipmentWireInspect(project, context);
  if (!equipmentWireInspectCache.has(project)) equipmentWireInspectCache.set(project, equipmentWireInspect(project, context));
  return equipmentWireInspectCache.get(project);
}
export function equipmentConnectionProblems(project,context={}) {return equipmentWireInspected(project,context);}

/** A binding assigns a load. It never creates or proves a physical conductor. */
export function equipmentDriverBindingPatch(project,input={},context={}) {
  const inputStamp=routingInputStamp(project);
  const fail=code=>({patch:null,problems:[equipmentWireIssue(code,'driverBindings',input?.id,'',[], 'error')],inputStamp});
  if(context.expectedStamp!=null&&context.expectedStamp!==inputStamp)return fail('stale');
  if(!equipmentWireObject(input)||typeof input.id!=='string')return fail('input');
  const old=equipmentWireGet(project,'driverBindings',input.id);
  if(equipmentWireRows(project,'driverBindings').filter(row=>row.id===input.id).length>1)return fail('identityConflict');
  if(old?.key!=null&&input.key!=null&&old.key!==input.key)return fail('identityConflict');
  let replacement=null;
  if(!input.remove){
    replacement=equipmentWireMerge(old||{},input);
    if(old?.target&&input.target?.kind&&old.target.kind!==input.target.kind){
      const metadata=Object.fromEntries(Object.entries(old.target).filter(([key])=>!['kind','functionId','markId','nodeId','portId','ledSectionId','channel'].includes(key)));
      replacement.target=equipmentWireMerge(metadata,input.target);
    }
    delete replacement.remove;
    if(!equipmentDriverBindingValid(replacement))return fail('recordInvalid');
  }
  if(input.remove&&!old||old&&replacement&&routingInputStamp(old)===routingInputStamp(replacement))return {patch:null,problems:[],inputStamp};
  const next={...project,driverBindings:equipmentWireRows(project,'driverBindings').filter(row=>row.id!==input.id).concat(replacement?[replacement]:[])};
  const before=new Set(equipmentWireInspect(project,context).map(issue=>routingInputStamp(issue)));
  const after=equipmentWireInspect(next,context);
  const source=replacement&&equipmentWireGet(next,'equipmentFunctions',replacement.outputFunctionId);
  const dependencies=replacement?equipmentWireRelevant({project:next,problems:after},equipmentWireGet(next,'equipmentUnits',source?.unitId),[replacement]):[];
  const problems=equipmentWireDedupe([...after.filter(issue=>!before.has(routingInputStamp(issue))),...dependencies.filter(issue=>issue.severity==='error')]);
  if(typeof context.isPhysicalMark!=='function'&&!problems.some(issue=>issue.code==='contextMissing'))problems.push(equipmentWireIssue('contextMissing','driverBindings',input.id,'context.isPhysicalMark',[],'error'));
  if(problems.length)return {patch:null,problems,inputStamp};
  return {patch:replacement?{put:{driverBindings:[replacement]}}:{remove:{driverBindings:[input.id]}},problems:[],inputStamp};
}

function equipmentWireHostNodes(project,unit) {
  if(!unit)return [];
  return equipmentWireRows(project,'routingNodes').filter(node=>node.data?.equipmentUnitId===unit.id||unit.location?.routingNodeId===node.id);
}
function equipmentWireOwnInput(project,unit,context={}) {
  const hosts=equipmentWireHostNodes(project,unit);
  const unitSnapshot=unit?.electrical?.inputSnapshot;
  const hostLoads=hosts.map(node=>({node,load:typeof context.readNodeLoad==='function'?context.readNodeLoad(project,node):{snapshot:node.data?.loadSnapshot||null,quantity:Object.hasOwn(node.data||{},'loadQuantity')?node.data.loadQuantity:1,missing:[]}}));
  const hostSnapshots=hostLoads.filter(row=>row.load?.snapshot!=null).map(row=>({snapshot:row.load.snapshot,ref:equipmentWireRef('routingNodes',row.node.id)}));
  const inputs=equipmentWireRows(project,'equipmentFunctions').filter(fn=>fn.unitId===unit?.id&&fn.kind==='input'&&fn.electrical?.snapshot!=null);
  const candidates=[...(unitSnapshot?[{snapshot:unitSnapshot,ref:equipmentWireRef('equipmentUnits',unit.id)}]:[]),...hostSnapshots,...inputs.map(fn=>({snapshot:fn.electrical.snapshot,ref:equipmentWireRef('equipmentFunctions',fn.id)}))];
  const problems=[];
  const hostAmbiguous=hostLoads.some(row=>row.load?.ambiguous===true||row.load!=null&&Object.hasOwn(row.load,'quantity')&&row.load.quantity!==1||row.node.data?.equipmentUnitId!=null&&row.node.data.equipmentUnitId!==unit?.id);
  const conflict=hostAmbiguous||new Set(candidates.map(row=>routingInputStamp(row.snapshot))).size>1;
  if(conflict)problems.push(equipmentWireIssue('unitInputAmbiguous','equipmentUnits',unit?.id,'electrical.inputSnapshot',candidates.map(row=>row.ref), 'error'));
  const snapshot=conflict?null:candidates[0]?.snapshot||null;
  const missing=hostLoads.flatMap(row=>Array.isArray(row.load?.missing)?row.load.missing:['host.loadReader']);
  if(!snapshot)missing.push('inputSnapshot');
  else {
    if(!equipmentUnitElectricalValid({inputSnapshot:snapshot}))missing.push('inputSnapshot.invalid');
    if(!equipmentWireSourceVerified(snapshot))missing.push('inputSnapshot.source');
    if(!equipmentWireFinite(electricalInputPower(snapshot)))missing.push('inputSnapshot.powerW');
  }
  return {snapshot,powerW:!conflict?electricalInputPower(snapshot):null,quantity:conflict?null:1,ambiguous:conflict,missing,problems,hosts,hostLoads,hostAmbiguous,candidates};
}
function equipmentWireState(project,context) {return {project,context,problems:equipmentWireInspected(project,context),stack:new Set(),inputStamp:null};}
// Отпечаток проекта — один на прогон: он одинаков у всех строк и стоит
// секунд, если сериализовать проект на каждую нагрузку.
const equipmentWireStamp = state => state.inputStamp || (state.inputStamp = routingInputStamp(state.project));
function equipmentWireRelevant(state,unit,bindings=[]) {
  const functionIds=new Set(equipmentWireRows(state.project,'equipmentFunctions').filter(fn=>fn.unitId===unit?.id).map(fn=>fn.id));
  const bindingIds=new Set(bindings.map(row=>row.id));
  const unitIds=new Set([unit?.id]);
  for(const row of bindings)functionIds.add(row.outputFunctionId);
  for(const row of bindings)if(row.target?.kind==='inputFunction'){
    functionIds.add(row.target.functionId);
    const fn=equipmentWireGet(state.project,'equipmentFunctions',row.target.functionId);if(fn?.unitId)unitIds.add(fn.unitId);
  }
  return state.problems.filter(issue=>issue.code==='contextMissing'||issue.refs.some(ref=>ref.collection==='equipmentUnits'&&unitIds.has(ref.id)||ref.collection==='equipmentFunctions'&&functionIds.has(ref.id)||ref.collection==='driverBindings'&&bindingIds.has(ref.id)));
}
function equipmentWireLoadResult(state,unit,extra={}) {
  return {unitId:unit?.id||'0',key:'equipmentUnits:'+(unit?.id||'0'),snapshot:null,quantity:1,powerW:null,origin:null,missing:[],ambiguous:false,coveredTargets:[],problems:[],inputStamp:equipmentWireStamp(state),...extra};
}
function equipmentWireUnitLoad(state,unitId) {
  const unit=equipmentWireGet(state.project,'equipmentUnits',unitId);
  if(!unit)return equipmentWireLoadResult(state,{id:unitId},{quantity:null,missing:['unitId'],problems:[equipmentWireIssue('bindingReferenceMissing','equipmentUnits',unitId)]});
  if(state.stack.has(unitId))return equipmentWireLoadResult(state,unit,{quantity:null,ambiguous:true,missing:['conversionCycle'],problems:[equipmentWireIssue('conversionCycle','equipmentUnits',unitId,'electrical',[],'error')]});
  const relevant=equipmentWireRelevant(state,unit);
  if(relevant.some(issue=>issue.severity==='error'))return equipmentWireLoadResult(state,unit,{quantity:null,ambiguous:true,missing:['unit.invalid'],problems:relevant});
  state.stack.add(unitId);
  let result;
  if(unit.electrical?.inputBasis==='outputs'){
    const report=equipmentWireDriverReport(state,unit);
    const template=unit.electrical?.inputSnapshot;
    const snapshot=equipmentWireFinite(report.inputPowerW)&&template?{...equipmentWireClone(template),data:{...equipmentWireClone(template.data),inputKind:'activeInput',powerW:report.inputPowerW}}:null;
    const ambiguous=report.ambiguous;
    result=equipmentWireLoadResult(state,unit,{snapshot:ambiguous?null:snapshot,quantity:ambiguous?null:1,powerW:ambiguous?null:report.inputPowerW,origin:'outputs',missing:[...report.missing,...(!snapshot?['inputSnapshot']:[])],ambiguous,coveredTargets:ambiguous?[]:report.coveredTargets,problems:report.problems,topology:report.topology,compatibility:report.compatibility});
  }else if(unit.electrical?.inputBasis==='passport'||unit.electrical?.inputBasis==null){
    const own=equipmentWireOwnInput(state.project,unit,state.context);
    const driver=unit.electrical?.driverSnapshot?equipmentWireDriverReport(state,unit):null;
    const ambiguous=own.ambiguous||driver?.ambiguous===true;
    result=equipmentWireLoadResult(state,unit,{snapshot:ambiguous?null:own.snapshot?equipmentWireClone(own.snapshot):null,powerW:ambiguous?null:own.powerW,quantity:ambiguous?null:own.quantity,origin:'passport',missing:[...own.missing,...(driver?.missing||[])],ambiguous,coveredTargets:ambiguous?[]:driver?.coveredTargets||[],problems:[...own.problems,...(driver?.problems||[])],...(driver?{topology:driver.topology,compatibility:driver.compatibility}:{})});
  }else result=equipmentWireLoadResult(state,unit,{missing:['inputBasis'],problems:[equipmentWireIssue('recordInvalid','equipmentUnits',unit.id,'electrical.inputBasis',[], 'error')]});
  state.stack.delete(unitId);
  return result;
}
export function equipmentUnitLoad(project,unitId,context={}) {return equipmentWireUnitLoad(equipmentWireState(project,context),unitId);}

function equipmentWireTargetLoad(state,binding) {
  const target=binding.target;
  if(target?.kind==='inputFunction'){
    const fn=equipmentWireGet(state.project,'equipmentFunctions',target.functionId);
    if(!fn)return {snapshot:null,powerW:null,missing:['target.functionId'],ambiguous:true,coveredTargets:[]};
    const row=equipmentWireUnitLoad(state,fn.unitId);
    const inputs=equipmentWireRows(state.project,'equipmentFunctions').filter(item=>item.unitId===fn.unitId&&item.kind==='input');
    // CCT и подобные потребители: несколько входных функций — один физический
    // вход с общим проводником. Иначе это по-прежнему неоднозначность.
    const unit=equipmentWireGet(state.project,'equipmentUnits',fn.unitId);
    const shared=unit?.electrical?.sharedConductor===true&&inputs.length>=1;
    const exact=(inputs.length===1&&inputs[0].id===fn.id)||(shared&&inputs.some(item=>item.id===fn.id));
    return {...row,shared,powerW:exact?row.powerW:null,ambiguous:row.ambiguous||!exact,missing:[...row.missing,...(!exact?['target.inputFunctionAmbiguous']:[])],coveredTargets:!row.ambiguous&&exact?[{target:equipmentWireClone(target),key:row.key,unitId:fn.unitId},...row.coveredTargets]:[],endpoints:fn.endpoints||[]};
  }
  if(typeof state.context.readTargetLoad!=='function')return {snapshot:null,powerW:null,missing:['target.loadReader'],ambiguous:false,coveredTargets:[],endpoints:equipmentWireTargetEnds(state.project,target)};
  const supplied=state.context.readTargetLoad(state.project,equipmentWireClone(target));
  if(!equipmentWireObject(supplied))return {snapshot:null,powerW:null,missing:['target.loadReader'],ambiguous:false,coveredTargets:[],endpoints:equipmentWireTargetEnds(state.project,target)};
  const valid=equipmentWireFinite(supplied.powerW);
  const key=supplied.key||equipmentWireTargetKey(target);
  const wholeUnit=typeof supplied.unitId==='string'&&key==='equipmentUnits:'+supplied.unitId&&equipmentWireGet(state.project,'equipmentUnits',supplied.unitId);
  return {key,...(wholeUnit?{unitId:supplied.unitId}:{}),snapshot:supplied.snapshot?equipmentWireClone(supplied.snapshot):null,powerW:supplied.ambiguous?null:valid?supplied.powerW:null,missing:[...(Array.isArray(supplied.missing)?supplied.missing:['target.missing']),...(!valid?['target.powerW']:[])],ambiguous:supplied.ambiguous===true,coveredTargets:supplied.ambiguous?[]:[{target:equipmentWireClone(target),key,...(wholeUnit?{unitId:supplied.unitId}:{})}],endpoints:equipmentWireTargetEnds(state.project,target),problems:[]};
}
function equipmentWireTargetEnds(project,target) {
  if(target?.kind==='markPort')return [{nodeId:target.nodeId,portId:target.portId}];
  if(target?.kind==='ledChannel'){
    const section=equipmentWireGet(project,'routingLedSections',target.ledSectionId);
    return equipmentWireDedupe((section?.channelMap||[]).filter(map=>map.channel===target.channel&&map.nodeId&&map.portId).map(map=>({nodeId:map.nodeId,portId:map.portId,...(map.signal!=null?{signal:map.signal}:{})})));
  }
  return [];
}
function equipmentWireBindingPath(state,binding,source,targets) {
  const project=state.project;
  const froms=equipmentWireDedupe(source.endpoints||[]);
  const ends=equipmentWireDedupe(targets||[]);
  const problems=[];
  const fail=(field,ambiguous=false)=>({bindingId:binding.id,status:ambiguous?'ambiguous':'partial',conductors:[],cableIds:[],problems:[...problems,equipmentWireIssue(ambiguous?'pathAmbiguous':'pathMissing','driverBindings',binding.id,field,[],'incomplete')]});
  if(!froms.length||!ends.length)return fail('endpoints');
  const requiredContacts=equipmentWireDedupe(ends.flatMap(end=>(equipmentWirePort(project,end)?.port.requiredSignals||[]).map(signal=>({nodeId:end.nodeId,portId:end.portId,signal}))));
  if(requiredContacts.length<2)return fail('requiredSignals');
  const touches=(line,endpoint)=>[line.source,...(line.members||[]),...equipmentWireRows(project,'routingCables').filter(c=>c.status==='connected'&&c.roles?.some(role=>role.lineId===line.id)).flatMap(c=>[c.from,c.to])].some(end=>end?.nodeId===endpoint.nodeId&&end?.portId===endpoint.portId);
  const candidates=binding.lineId?equipmentWireRows(project,'routingLines').filter(line=>line.id===binding.lineId):equipmentWireRows(project,'routingLines').filter(line=>froms.some(end=>touches(line,end))&&ends.some(end=>touches(line,end)));
  if(candidates.length!==1)return fail('lineId',candidates.length>1);
  const line=candidates[0];
  const contact=routingLineContacts(project,line);
  problems.push(...contact.problems);
  const conductors=[];
  for(const end of ends){
    const found=equipmentWirePort(project,end);
    if(!found||!Array.isArray(found.port.requiredSignals)||!found.port.requiredSignals.length)return fail('requiredSignals');
    const targetMap=routingPortConductors(contact,end);
    for(const signal of found.port.requiredSignals){
      const targetContact={nodeId:end.nodeId,portId:end.portId,signal};
      if(end.signal!=null&&end.signal!==signal&&!ends.some(other=>other.nodeId===end.nodeId&&other.portId===end.portId&&other.signal===signal))return fail('requiredSignals');
      const purposes=[...targetMap].filter(([,contacts])=>contacts.some(item=>item.signal===signal)).map(([purpose])=>purpose);
      if(purposes.length!==1)return fail('requiredSignals');
      const candidates=equipmentWireDedupe(froms.flatMap(sourceEnd=>(routingPortConductors(contact,sourceEnd).get(purposes[0])||[]).filter(item=>sourceEnd.signal==null||sourceEnd.signal===item.signal)));
      if(candidates.length!==1)return fail('source.contacts',candidates.length>1);
      const path=routingContactPath(contact.graph,candidates[0],targetContact,line.id);
      conductors.push({signal,purpose:purposes[0],from:candidates[0],to:targetContact,status:path.status,wires:path.wires});
    }
  }
  const conditional=line.topology==='classic'||line.system==='classicLighting'||line.settings?.classic!=null;
  const ambiguous=conductors.some(row=>row.status==='ambiguous');
  const status=ambiguous?'ambiguous':!conditional&&!problems.length&&conductors.length&&conductors.every(row=>row.status==='complete')?'complete':'partial';
  if(status!=='complete')problems.push(equipmentWireIssue(ambiguous?'pathAmbiguous':conditional?'conditionalPath':'pathMissing','driverBindings',binding.id,'conductors'));
  return {bindingId:binding.id,lineId:line.id,status,conductors,cableIds:[...new Set(conductors.flatMap(row=>row.wires.map(wire=>wire.cableId)))],problems};
}

function equipmentWireDriverReport(state,unit) {
  const project=state.project;
  const functions=equipmentWireRows(project,'equipmentFunctions').filter(fn=>fn.unitId===unit.id&&fn.kind==='output');
  const bindings=equipmentWireRows(project,'driverBindings').filter(row=>functions.some(fn=>fn.id===row.outputFunctionId));
  const problems=[...equipmentWireRelevant(state,unit,bindings)];
  const missing=[];
  let failed=false;
  let incomplete=problems.length>0;
  let ambiguous=problems.some(issue=>['identityConflict','bindingTargetAmbiguous','unitInputAmbiguous','bindingReferenceMissing','bindingOwnerMismatch','virtualEndpoint','conversionCycle'].includes(issue.code));
  const add=(code,field,refs=[],fail=false)=>{problems.push(equipmentWireIssue(code,'equipmentUnits',unit.id,field,refs,fail?'error':'incomplete'));if(fail)failed=true;else incomplete=true;};
  const passport=unit.electrical?.driverSnapshot;
  const driver=passport?.data||{};
  if(!equipmentWireSourceVerified(passport)){add('passportMissing','electrical.driverSnapshot.source');missing.push('driverSnapshot.source');}
  if(!['CV','CC'].includes(driver.outputKind))add('passportMissing','electrical.driverSnapshot.outputKind');
  if(!Number.isSafeInteger(driver.channelCount)||driver.channelCount<1||typeof driver.channelsIndependent!=='boolean')add('channelInventoryMissing','electrical.driverSnapshot.channelCount');
  else if(functions.length>driver.channelCount)add('channelInventoryConflict','electrical.driverSnapshot.channelCount',[],true);
  else if(functions.length!==driver.channelCount)add('channelInventoryMissing','electrical.driverSnapshot.channelCount');
  if(driver.channelsIndependent===false&&functions.length>1&&!equipmentWireSourceVerified(passport))add('channelCouplingUnknown','electrical.driverSnapshot.channelsIndependent');
  if(!functions.length)add('channelInventoryMissing','equipmentFunctions');
  for(const key of ['ratedPowerW','ratedCurrentA'])if(!equipmentWirePositive(driver[key]))add('passportMissing','electrical.driverSnapshot.'+key);
  const channels=[];
  const topologyPaths=[];
  const coveredTargets=[];
  const targetClaims=new Map();
  for(const fn of functions){
    const refs=[equipmentWireRef('equipmentFunctions',fn.id)];
    const channelSnapshot=fn.electrical?.snapshot;
    const channel=channelSnapshot?.data||{};
    const assigned=bindings.filter(row=>row.outputFunctionId===fn.id);
    const loads=assigned.map(binding=>({binding,load:equipmentWireTargetLoad(state,binding)}));
    const row={functionId:fn.id,powerW:null,currentA:null,voltageRangeV:null,targetKeys:loads.map(item=>equipmentWireTargetKey(item.binding.target))};
    if(!equipmentWireSourceVerified(channelSnapshot))add('passportMissing','channel.'+fn.id+'.source',refs);
    if(!assigned.length)add('targetLoadMissing','channel.'+fn.id+'.targets',refs);
    if(!['CV','CC'].includes(channel.outputKind))add('passportMissing','channel.'+fn.id+'.outputKind',refs);
    else if(driver.outputKind&&channel.outputKind!==driver.outputKind)add('supplyMismatch','channel.'+fn.id+'.outputKind',refs,true);
    if(!equipmentWireFinite(channel.simultaneity)||channel.simultaneity>1)add('passportMissing','channel.'+fn.id+'.simultaneity',refs);
    for(const key of ['ratedPowerW','ratedCurrentA'])if(!equipmentWirePositive(channel[key]))add('passportMissing','channel.'+fn.id+'.'+key,refs);
    for(const {binding,load} of loads){
      if(!equipmentWireEvidenceVerified(binding.evidence))add('bindingUnverified','binding.'+binding.id,[equipmentWireRef('driverBindings',binding.id)]);
      if(load.ambiguous){ambiguous=true;add('targetLoadAmbiguous','binding.'+binding.id,[equipmentWireRef('driverBindings',binding.id)]);}
      if(!load.snapshot||!equipmentWireSourceVerified(load.snapshot)||load.missing?.some(field=>!['inputSnapshot.powerW'].includes(field)))add('targetLoadMissing','binding.'+binding.id,[equipmentWireRef('driverBindings',binding.id)]);
      problems.push(...(load.problems||[]));
      coveredTargets.push(...(load.coveredTargets||[]));
      for(const key of new Set([load.key,...(load.coveredTargets||[]).map(row=>row.key)].filter(Boolean))){
        if(!targetClaims.has(key))targetClaims.set(key,new Set());
        const claims=targetClaims.get(key);
        if(claims.has(binding.id))continue;
        claims.add(binding.id);
        // Общий физический вход CCT может питаться двумя каналами — это не спор.
        if(claims.size>1&&!load.shared){ambiguous=true;add('targetLoadAmbiguous','binding.'+binding.id,[equipmentWireRef('driverBindings',binding.id)]);}
      }
      const path=equipmentWireBindingPath(state,binding,fn,load.endpoints);
      if(channel.outputKind==='CC'){
        path.status=path.status==='ambiguous'?'ambiguous':'partial';
        path.problems.push(equipmentWireIssue('ccContinuityUnknown','driverBindings',binding.id,'conductors'));
      }
      topologyPaths.push(path);problems.push(...path.problems);
    }
    if(channel.outputKind==='CV'){
      if(!['single','parallel'].includes(channel.fanout))add('fanoutUnsupported','channel.'+fn.id+'.fanout',refs);
      else if(channel.fanout==='single'&&loads.length>1)add('fanoutUnsupported','channel.'+fn.id+'.fanout',refs,true);
      const voltage=channel.voltageV;
      if(!equipmentWirePositive(voltage)||!equipmentWirePositive(driver.outputVoltageV))add('passportMissing','channel.'+fn.id+'.voltageV',refs);
      else if(Math.abs(voltage-driver.outputVoltageV)>1e-9)add('voltageMismatch','channel.'+fn.id+'.voltageV',refs,true);
      for(const {load,binding} of loads){
        const data=load.snapshot?.data||{};
        if(data.supplyKind!=='CV')add(data.supplyKind==='CC'?'supplyMismatch':'passportMissing','binding.'+binding.id+'.supplyKind',refs,data.supplyKind==='CC');
        if(!equipmentWirePositive(data.voltageV))add('passportMissing','binding.'+binding.id+'.voltageV',refs);
        else if(equipmentWirePositive(voltage)&&Math.abs(data.voltageV-voltage)>1e-9)add('voltageMismatch','binding.'+binding.id+'.voltageV',refs,true);
      }
      if(loads.length&&loads.every(item=>equipmentWireFinite(item.load.powerW)&&!item.load.ambiguous)&&equipmentWireFinite(channel.simultaneity))row.powerW=loads.reduce((sum,item)=>sum+item.load.powerW,0)*channel.simultaneity;
      else add('targetLoadMissing','channel.'+fn.id+'.powerW',refs);
      row.currentA=equipmentWireFinite(row.powerW)&&equipmentWirePositive(voltage)?row.powerW/voltage:null;
    }else if(channel.outputKind==='CC'){
      if(channel.fanout!=='series'&&!(channel.fanout==='single'&&loads.length===1))add('fanoutUnsupported','channel.'+fn.id+'.fanout',refs);
      const current=channel.outputCurrentA;
      if(!equipmentWirePositive(current)||!equipmentWirePositive(driver.outputCurrentA))add('passportMissing','channel.'+fn.id+'.outputCurrentA',refs);
      else if(Math.abs(current-driver.outputCurrentA)>1e-9)add('currentMismatch','channel.'+fn.id+'.outputCurrentA',refs,true);
      row.currentA=equipmentWirePositive(current)?current:null;
      let rangesKnown=loads.length>0;
      let low=0;
      let high=0;
      for(const {load,binding} of loads){
        const data=load.snapshot?.data||{};
        if(data.supplyKind!=='CC')add(data.supplyKind==='CV'?'supplyMismatch':'passportMissing','binding.'+binding.id+'.supplyKind',refs,data.supplyKind==='CV');
        if(!equipmentWirePositive(data.currentA))add('passportMissing','binding.'+binding.id+'.currentA',refs);
        else if(equipmentWirePositive(current)&&Math.abs(data.currentA-current)>1e-9)add('currentMismatch','binding.'+binding.id+'.currentA',refs,true);
        if(!equipmentWirePositive(data.minimumVoltageV)||!equipmentWirePositive(data.maximumVoltageV)||data.minimumVoltageV>data.maximumVoltageV){rangesKnown=false;add('passportMissing','binding.'+binding.id+'.voltageRangeV',refs);}else{low+=data.minimumVoltageV;high+=data.maximumVoltageV;}
      }
      row.voltageRangeV=rangesKnown?{min:low,max:high}:null;
      for(const [name,data] of [['channel',channel],['driver',driver]]){
        if(!equipmentWirePositive(data.minimumOutputVoltageV)||!equipmentWirePositive(data.maximumOutputVoltageV))add('passportMissing',name+'.'+fn.id+'.voltageRangeV',refs);
        else if(rangesKnown&&(low<data.minimumOutputVoltageV-1e-9||high>data.maximumOutputVoltageV+1e-9))add('voltageMismatch',name+'.'+fn.id+'.voltageRangeV',refs,true);
      }
      if(rangesKnown&&equipmentWirePositive(current))row.powerRangeW={min:low*current,max:high*current};
    }
    const maximum=row.powerRangeW?.max??row.powerW;
    if(equipmentWireFinite(maximum)&&equipmentWirePositive(channel.ratedPowerW)&&maximum>channel.ratedPowerW+1e-9)add('channelOverload','channel.'+fn.id+'.ratedPowerW',refs,true);
    if(equipmentWireFinite(row.currentA)&&equipmentWirePositive(channel.ratedCurrentA)&&row.currentA>channel.ratedCurrentA+1e-9)add('channelOverload','channel.'+fn.id+'.ratedCurrentA',refs,true);
    channels.push(row);
  }
  const allPower=channels.length>0&&channels.every(channel=>equipmentWireFinite(channel.powerW));
  const powerW=!ambiguous&&allPower?channels.reduce((sum,row)=>sum+row.powerW,0):null;
  const maximumPower=channels.length&&channels.every(row=>equipmentWireFinite(row.powerRangeW?.max??row.powerW))?channels.reduce((sum,row)=>sum+(row.powerRangeW?.max??row.powerW),0):null;
  const totalCurrent=channels.length&&channels.every(row=>equipmentWireFinite(row.currentA))?channels.reduce((sum,row)=>sum+row.currentA,0):null;
  if(equipmentWireFinite(maximumPower)&&equipmentWirePositive(driver.ratedPowerW)&&maximumPower>driver.ratedPowerW+1e-9)add('driverOverload','electrical.driverSnapshot.ratedPowerW',[],true);
  if(equipmentWireFinite(totalCurrent)&&equipmentWirePositive(driver.ratedCurrentA)&&totalCurrent>driver.ratedCurrentA+1e-9)add('driverOverload','electrical.driverSnapshot.ratedCurrentA',[],true);
  if(!equipmentWirePositive(driver.efficiency)||driver.efficiency>1){missing.push('driverSnapshot.efficiency');add('passportMissing','electrical.driverSnapshot.efficiency');}
  let inputPowerW=equipmentWireFinite(powerW)&&equipmentWirePositive(driver.efficiency)&&driver.efficiency<=1?powerW/driver.efficiency:null;
  const own=equipmentWireOwnInput(project,unit,state.context);
  if(unit.electrical?.inputBasis==='passport'){
    inputPowerW=own.powerW;
    if(own.ambiguous){ambiguous=true;problems.push(...own.problems);}
    if(own.missing.length){missing.push(...own.missing);incomplete=true;}
  }else {
    const template=unit.electrical?.inputSnapshot;
    const actual=own.candidates.filter(row=>row.snapshot!==template||row.snapshot.data?.inputKind==='activeInput');
    missing.push(...own.hostLoads.flatMap(row=>Array.isArray(row.load?.missing)?row.load.missing:['host.loadReader']));
    const expected={...template?.data,inputKind:'activeInput',...(inputPowerW!=null?{powerW:inputPowerW}:{})};
    const contradiction=own.hostAmbiguous||new Set(actual.map(row=>routingInputStamp(row.snapshot))).size>1||actual.some(row=>{
      const power=electricalInputPower(row.snapshot);
      const data=equipmentWireFinite(power)?{...row.snapshot.data,inputKind:'activeInput',powerW:power}:row.snapshot.data||{};
      return row.snapshot?.family!=='load'||Object.entries(data).some(([field,value])=>value!=null&&expected[field]!=null&&routingInputStamp(value)!==routingInputStamp(expected[field]));
    });
    if(contradiction){ambiguous=true;add('unitInputAmbiguous','electrical.inputSnapshot',actual.map(row=>row.ref));}
  }
  if(!unit.electrical?.inputSnapshot)missing.push('inputSnapshot');
  else if(!equipmentWireSourceVerified(unit.electrical.inputSnapshot))missing.push('inputSnapshot.source');
  if(ambiguous)inputPowerW=null;
  if(!equipmentWireFinite(inputPowerW))missing.push('inputPowerW');
  const status=failed?'fail':incomplete||ambiguous?'incomplete':'pass';
  const topologyStatus=topologyPaths.some(path=>path.status==='ambiguous')?'ambiguous':topologyPaths.length===bindings.length&&bindings.length>0&&topologyPaths.every(path=>path.status==='complete')?'complete':'partial';
  missing.push(...problems.map(issue=>'driver.'+issue.code+(issue.field?'.'+issue.field:'')));
  return {unitId:unit.id,powerW:ambiguous?null:powerW,inputPowerW,channels,compatibility:{status},topology:{status:topologyStatus,paths:topologyPaths,cableIds:[...new Set(topologyPaths.flatMap(path=>path.cableIds))]},status:status==='fail'?'fail':status==='pass'&&topologyStatus==='complete'&&!missing.length?'pass':'incomplete',ambiguous,missing:equipmentWireDedupe(missing),coveredTargets:ambiguous?[]:equipmentWireDedupe(coveredTargets),problems:equipmentWireDedupe(problems),inputStamp:equipmentWireStamp(state)};
}
export function equipmentDriverReport(project,unitId,context={}) {
  const state=equipmentWireState(project,context);
  const unit=equipmentWireGet(project,'equipmentUnits',unitId);
  if(!unit)return {unitId,powerW:null,inputPowerW:null,channels:[],compatibility:{status:'incomplete'},topology:{status:'partial',paths:[],cableIds:[]},status:'incomplete',ambiguous:false,missing:['unitId'],coveredTargets:[],problems:[equipmentWireIssue('bindingReferenceMissing','equipmentUnits',unitId)],inputStamp:equipmentWireStamp(state)};
  state.stack.add(unitId);
  return equipmentWireDriverReport(state,unit);
}
export function equipmentInputLoadRows(project,filter={},context={}) {
  const ids=[...new Set(Array.isArray(filter.unitIds)?filter.unitIds:equipmentWireRows(project,'equipmentUnits').map(row=>row.id))];
  const state=equipmentWireState(project,context);
  const all=ids.map(id=>equipmentWireUnitLoad(state,id));
  const ambiguous=all.some(row=>row.ambiguous);
  const coveredTargets=ambiguous?[]:equipmentWireDedupe(all.flatMap(row=>row.coveredTargets));
  const coveredKeys=new Set(coveredTargets.filter(row=>row.unitId!=null).map(row=>row.key));
  const rows=ambiguous?all:all.filter(row=>!coveredKeys.has(row.key));
  const knownPowerW=rows.filter(row=>equipmentWireFinite(row.powerW)).reduce((sum,row)=>sum+row.powerW,0);
  return {rows,powerW:!ambiguous&&rows.length>0&&rows.every(row=>equipmentWireFinite(row.powerW))?knownPowerW:null,knownPowerW,coveredTargets,ambiguous,missing:equipmentWireDedupe(rows.flatMap(row=>row.missing)),problems:equipmentWireDedupe(rows.flatMap(row=>row.problems)),inputStamp:equipmentWireStamp(state)};
}
