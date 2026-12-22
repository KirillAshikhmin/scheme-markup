import { EQUIPMENT_BOARD_COLLECTIONS, equipmentBoardRecordValid, equipmentUnitMountingValid, equipmentUnitThermalValid } from './equipmentBoardData.js';
import { routingInputStamp } from './routing/model.js';

const equipmentBoardRows = (project,key) => Array.isArray(project?.[key])?project[key]:[];
const equipmentBoardObject = value => !!value&&typeof value==='object'&&!Array.isArray(value);
const equipmentBoardFinite = value => Number.isFinite(value)&&value>=0;
const equipmentBoardGet = (project,key,id) => {const rows=equipmentBoardRows(project,key).filter(row=>row?.id===id);return rows.length===1?rows[0]:null;};
const equipmentBoardRef = (collection,id) => ({collection,id:String(id??'0')});
const equipmentBoardUnique = rows => [...new Map(rows.map(row=>[routingInputStamp(row),row])).values()];
const equipmentBoardVerified = evidence => evidence?.status==='verified'&&typeof evidence.source==='string'&&!!evidence.source.trim();
const equipmentBoardState = problems => problems.some(row=>row.severity==='error')?'fail':problems.length?'incomplete':'pass';
const equipmentBoardConditionsKnown = value => Number.isFinite(value?.ambientC)&&['natural','forced','sealed','other'].includes(value?.ventilation)&&typeof value?.loadCase==='string'&&!!value.loadCase.trim();
const equipmentBoardConditionsEqual = (a,b) => equipmentBoardConditionsKnown(a)&&equipmentBoardConditionsKnown(b)&&a.ambientC===b.ambientC&&a.ventilation===b.ventilation&&a.loadCase===b.loadCase;
function equipmentBoardIssue(code,collection,id,field='',refs=[],severity='incomplete',area='structure',args={}) {
  return {code,key:[collection,id,code,field].join(':'),messageKey:'equipmentBoards.problems.'+code,args,refs:equipmentBoardUnique([equipmentBoardRef(collection,id),...refs]),severity,field,area};
}
function equipmentBoardProblemUnion(problems) {
  const byKey=new Map();
  for(const problem of problems){
    const key=problem.key||routingInputStamp(problem);const previous=byKey.get(key);
    if(!previous)byKey.set(key,problem);
    else byKey.set(key,{...previous,refs:equipmentBoardUnique([...(previous.refs||[]),...(problem.refs||[])]),severity:previous.severity==='error'||problem.severity==='error'?'error':previous.severity});
  }
  return [...byKey.values()];
}
function equipmentBoardArrayKey(row) {
  if(!equipmentBoardObject(row))return null;
  if(row.id!=null)return 'id:'+row.id;if(row.key!=null)return 'key:'+row.key;
  if(row.scope!=null)return routingInputStamp([row.scope,row.railId,row.kind]);
  if(row.unit!=null&&row.start!=null&&row.end!=null)return routingInputStamp([row.unit,row.start,row.end]);
  return null;
}
function equipmentBoardMerge(previous,next) {
  if(Array.isArray(previous)&&Array.isArray(next))return next.map(row=>{const key=equipmentBoardArrayKey(row);const matches=key==null?[]:previous.filter(old=>equipmentBoardArrayKey(old)===key);return matches.length===1?equipmentBoardMerge(matches[0],row):structuredClone(row);});
  if(!equipmentBoardObject(previous)||!equipmentBoardObject(next))return structuredClone(next);
  return Object.fromEntries([...new Set([...Object.keys(previous),...Object.keys(next)])].map(key=>[key,Object.hasOwn(next,key)?equipmentBoardMerge(previous[key],next[key]):structuredClone(previous[key])]));
}
function equipmentBoardInspect(project,context) {
  const problems=[];
  const add=(code,kind,row,field='',refs=[])=>problems.push(equipmentBoardIssue(code,kind,row?.id,field,refs,'error'));
  const reference=(kind,row,field,targetKind,id)=>{const target=equipmentBoardGet(project,targetKind,id);if(!target)add('referenceMissing',kind,row,field,[equipmentBoardRef(targetKind,id)]);return target;};
  const physical=(unit,kind,row)=>{
    const node=unit?.location?.routingNodeId?equipmentBoardGet(project,'routingNodes',unit.location.routingNodeId):null;
    const id=unit?.location?.markId??node?.host?.markId;
    if(id==null)return;
    const mark=equipmentBoardGet(project,'marks',id);
    if(!mark)add('referenceMissing',kind,row,'unit.location',[equipmentBoardRef('equipmentUnits',unit.id),equipmentBoardRef('marks',id)]);
    else if(typeof context.isPhysicalMark==='function'){
      const nature=context.isPhysicalMark(project,id);
      if(nature!==true)add(nature===false?'virtualLocation':'contextMissing',kind,row,'unit.location',[equipmentBoardRef('marks',id)]);
    }
  };
  if(typeof context.isPhysicalMark!=='function')add('contextMissing','equipmentBoards',null,'context.isPhysicalMark');
  for(const kind of EQUIPMENT_BOARD_COLLECTIONS){
    const rows=equipmentBoardRows(project,kind);
    if(project?.[kind]!=null&&!Array.isArray(project[kind]))add('recordInvalid',kind,null);
    for(const row of rows){
      if(!equipmentBoardRecordValid(kind,row))add('recordInvalid',kind,row);
      if(rows.filter(other=>other?.id===row?.id).length>1)add('identityConflict',kind,row,'id');
      if(row?.key!=null&&rows.filter(other=>other?.key===row.key).length>1)add('identityConflict',kind,row,'key');
      if(!equipmentBoardObject(row))continue;
      if(kind==='equipmentBoards'){
        const unit=reference(kind,row,'enclosureUnitId','equipmentUnits',row.enclosureUnitId);
        if(unit&&unit.kind!=='enclosure')add('enclosureKind',kind,row,'enclosureUnitId',[equipmentBoardRef('equipmentUnits',unit.id)]);
        physical(unit,kind,row);
        const peers=rows.filter(other=>other?.enclosureUnitId===row.enclosureUnitId);
        if(peers.length>1)add('enclosureOwnership',kind,row,'enclosureUnitId',peers.map(other=>equipmentBoardRef(kind,other?.id)));
        for(const reserve of Array.isArray(row.reserve)?row.reserve:[])if(reserve?.scope==='rail'&&reserve.railId!=null){
          const rail=reference(kind,row,'reserve.railId','equipmentBoardRails',reserve.railId);
          if(rail&&rail.boardId!==row.id)add('ownerMismatch',kind,row,'reserve.railId',[equipmentBoardRef('equipmentBoardRails',rail.id)]);
        }
      }else {
        reference(kind,row,'boardId','equipmentBoards',row?.boardId);
        if(kind==='equipmentBoardAllocations'){
          const unit=reference(kind,row,'unitId','equipmentUnits',row.unitId);physical(unit,kind,row);
          if(unit&&!equipmentUnitMountingValid(unit.mounting))add('recordInvalid','equipmentUnits',unit,'mounting');
          if(unit&&!equipmentUnitThermalValid(unit.thermal))add('recordInvalid','equipmentUnits',unit,'thermal');
          if(row.railId!=null){const rail=reference(kind,row,'railId','equipmentBoardRails',row.railId);if(rail&&rail.boardId!==row?.boardId)add('ownerMismatch',kind,row,'railId',[equipmentBoardRef('equipmentBoardRails',rail.id)]);}
          const peers=rows.filter(other=>other?.unitId===row.unitId);
          if(peers.length>1)add('unitOwnership',kind,row,'unitId',peers.map(other=>equipmentBoardRef(kind,other?.id)));
        }
      }
    }
  }
  const edges=equipmentBoardRows(project,'equipmentBoardAllocations').flatMap(row=>equipmentBoardRows(project,'equipmentBoards').filter(board=>board?.enclosureUnitId!=null&&board.enclosureUnitId===row?.unitId).map(child=>({row,from:row?.boardId,to:child.id})));
  for(const edge of edges){const visited=new Set();const queue=[edge.to];for(const id of queue){if(visited.has(id))continue;visited.add(id);for(const next of edges.filter(row=>row.from===id))queue.push(next.to);}if(visited.has(edge.from))add('containmentCycle','equipmentBoardAllocations',edge.row,'unitId',[equipmentBoardRef('equipmentBoards',edge.from),equipmentBoardRef('equipmentBoards',edge.to)]);}
  return equipmentBoardProblemUnion(problems);
}
function equipmentBoardRelated(project,board,problems) {
  const rails=new Set(equipmentBoardRows(project,'equipmentBoardRails').filter(row=>row?.boardId===board?.id).map(row=>row.id));
  const allocations=equipmentBoardRows(project,'equipmentBoardAllocations').filter(row=>row?.boardId===board?.id);
  const allocationIds=new Set(allocations.map(row=>row.id));const unitIds=new Set([board?.enclosureUnitId,...allocations.map(row=>row.unitId)]);
  return problems.filter(issue=>issue.code==='contextMissing'||issue.code==='recordInvalid'&&issue.refs.some(ref=>ref.id==='0')||issue.refs.some(ref=>ref.collection==='equipmentBoards'&&ref.id===board?.id||ref.collection==='equipmentBoardRails'&&rails.has(ref.id)||ref.collection==='equipmentBoardAllocations'&&allocationIds.has(ref.id)||ref.collection==='equipmentUnits'&&unitIds.has(ref.id)));
}
export function equipmentBoardPatch(project,input={},context={}) {
  const inputStamp=routingInputStamp(project);
  const fail=(code,refs=[])=>({patch:null,problems:[equipmentBoardIssue(code,'equipmentBoards','0','',refs,'error')],inputStamp});
  if(context.expectedStamp!=null&&context.expectedStamp!==inputStamp)return fail('stale');
  if(!equipmentBoardObject(input)||Object.keys(input).some(key=>!['put','remove'].includes(key))||['put','remove'].some(key=>input[key]!=null&&(!equipmentBoardObject(input[key])||Object.keys(input[key]).some(kind=>!EQUIPMENT_BOARD_COLLECTIONS.includes(kind)||!Array.isArray(input[key][kind])))))return fail('input');
  const next={...project};const put={};const remove={};const changed=new Set();
  for(const kind of EQUIPMENT_BOARD_COLLECTIONS){
    const rows=equipmentBoardRows(project,kind);const requested=input.put?.[kind]||[];const removed=input.remove?.[kind]||[];
    if(requested.some(row=>!equipmentBoardObject(row)||typeof row.id!=='string')||removed.some(id=>typeof id!=='string')||new Set(requested.map(row=>row.id)).size!==requested.length||new Set(removed).size!==removed.length||requested.some(row=>removed.includes(row.id)))return fail('input');
    const updates=[];
    for(const row of requested){
      const previous=equipmentBoardGet(project,kind,row.id);
      if(rows.filter(old=>old?.id===row.id).length>1||previous?.key!=null&&row.key!=null&&previous.key!==row.key)return fail('identityConflict',[equipmentBoardRef(kind,row.id)]);
      const merged=equipmentBoardMerge(previous||{},row);
      if(!equipmentBoardRecordValid(kind,merged))return fail('recordInvalid',[equipmentBoardRef(kind,row.id)]);
      if(!previous||routingInputStamp(previous)!==routingInputStamp(merged)){updates.push(merged);changed.add(kind+':'+row.id);}
    }
    const deletions=removed.filter(id=>rows.some(row=>row.id===id));for(const id of deletions)changed.add(kind+':'+id);
    if(updates.length||deletions.length)next[kind]=rows.filter(row=>!deletions.includes(row?.id)&&!updates.some(next=>next.id===row?.id)).concat(updates);
    if(updates.length)put[kind]=updates;if(deletions.length)remove[kind]=deletions;
  }
  if(!changed.size)return {patch:null,problems:[],inputStamp};
  const previous=new Set(equipmentBoardInspect(project,context).map(issue=>routingInputStamp(issue)));
  const after=equipmentBoardInspect(next,context);
  const boardIds=new Set([...changed].map(token=>{const [kind,id]=token.split(':');return kind==='equipmentBoards'?id:(equipmentBoardGet(next,kind,id)||equipmentBoardGet(project,kind,id))?.boardId;}));
  const dependencies=equipmentBoardRows(next,'equipmentBoards').filter(board=>boardIds.has(board?.id)).flatMap(board=>equipmentBoardRelated(next,board,after));
  const problems=equipmentBoardUnique([...after.filter(issue=>!previous.has(routingInputStamp(issue))||issue.code==='contextMissing'||issue.refs.some(ref=>changed.has(ref.collection+':'+ref.id))),...dependencies]);
  if(problems.length)return {patch:null,problems,inputStamp};
  return {patch:{...(Object.keys(put).length?{put}:{}),...(Object.keys(remove).length?{remove}:{})},problems:[],inputStamp};
}
function equipmentBoardConvert(value,from,to,rail) {
  if(!equipmentBoardFinite(value)||!from||!to)return null;
  if(from===to||value===0)return value;
  if(!Number.isFinite(rail.modulePitchMm)||rail.modulePitchMm<=0)return null;
  return from==='modules'?value*rail.modulePitchMm:value/rail.modulePitchMm;
}
function equipmentBoardIntervals(intervals) {
  const result=[];
  for(const interval of intervals.map(row=>[...row]).sort((a,b)=>a[0]-b[0])){const last=result.at(-1);if(last&&interval[0]<=last[1])last[1]=Math.max(last[1],interval[1]);else result.push(interval);}
  return result;
}
function equipmentBoardSpace(project,board,structure) {
  const problems=[];const rows=[];const allocations=[];
  const add=(code,kind,id,field,area,refs=[],failed=false,args={})=>problems.push(equipmentBoardIssue(code,kind,id,field,refs,failed?'error':'incomplete',area,args));
  const assigned=equipmentBoardRows(project,'equipmentBoardAllocations').filter(row=>row?.boardId===board.id);
  for(const allocation of assigned)if(allocation.railId==null&&!board.design?.wires?.some(w=>w.clampId===allocation.unitId))add('allocationUnplaced','equipmentBoardAllocations',allocation.id,'railId','continuousFit');
  for(const rail of equipmentBoardRows(project,'equipmentBoardRails').filter(row=>row?.boardId===board.id)){
    const unit=equipmentBoardFinite(rail.capacityModules)?'modules':equipmentBoardFinite(rail.usableLengthMm)?'mm':null;
    const capacity=unit==='modules'?rail.capacityModules:unit==='mm'?rail.usableLengthMm:null;
    const record={id:rail.id,unit,capacity,blocked:null,usable:null,occupied:null,knownOccupied:0,free:null,freeIntervals:[]};
    if(capacity===null)add('capacityUnknown','equipmentBoardRails',rail.id,'capacity','capacity');
    if(!equipmentBoardVerified(rail.evidence))add('evidenceMissing','equipmentBoardRails',rail.id,'evidence','capacity');
    if(equipmentBoardFinite(rail.capacityModules)&&equipmentBoardFinite(rail.usableLengthMm)&&Number.isFinite(rail.modulePitchMm)){
      const declared=rail.capacityModules*rail.modulePitchMm;
      if(declared>rail.usableLengthMm+1e-9)add('capacityMismatch','equipmentBoardRails',rail.id,'capacityModules','capacity',[],true);
      else if(Math.abs(declared-rail.usableLengthMm)>1e-9)add('capacityMismatch','equipmentBoardRails',rail.id,'capacityModules','capacity');
    }
    const keepouts=[];let keepoutsKnown=Array.isArray(rail.keepouts);
    if(!keepoutsKnown)add('keepoutsUnknown','equipmentBoardRails',rail.id,'keepouts','capacity');
    for(const keepout of Array.isArray(rail.keepouts)?rail.keepouts:[]){
      if(!equipmentBoardObject(keepout)){keepoutsKnown=false;continue;}
      const start=equipmentBoardConvert(keepout.start,keepout.unit,unit,rail);const end=equipmentBoardConvert(keepout.end,keepout.unit,unit,rail);
      if(start===null||end===null){keepoutsKnown=false;add('unitsIncomparable','equipmentBoardRails',rail.id,'keepouts','continuousFit');continue;}
      if(capacity!=null&&end>capacity+1e-9)add('keepoutOverflow','equipmentBoardRails',rail.id,'keepouts','continuousFit',[],true);
      keepouts.push([start,end]);
    }
    if(keepoutsKnown&&capacity!=null){record.blocked=equipmentBoardIntervals(keepouts.map(([a,b])=>[Math.max(0,a),Math.min(capacity,b)]).filter(([a,b])=>b>a)).reduce((sum,[a,b])=>sum+b-a,0);record.usable=capacity-record.blocked;}
    const local=assigned.filter(row=>row.railId===rail.id);const intervals=[];let occupationKnown=true;
    for(const allocation of local){
      const occupant=equipmentBoardGet(project,'equipmentUnits',allocation.unitId);const mounting=occupant?.mounting||{};const refs=[equipmentBoardRef('equipmentUnits',allocation.unitId),equipmentBoardRef('equipmentBoardRails',rail.id)];
      const sourceUnit=allocation.startModule!=null||allocation.spanModules!=null?'modules':allocation.positionMm!=null||allocation.spanMm!=null?'mm':null;
      const start=equipmentBoardConvert(sourceUnit==='modules'?allocation.startModule:allocation.positionMm,sourceUnit,unit,rail);
      const span=equipmentBoardConvert(sourceUnit==='modules'?allocation.spanModules:allocation.spanMm,sourceUnit,unit,rail);
      const end=start!==null&&span!==null?start+span:null;
      allocations.push({id:allocation.id,unitId:allocation.unitId,railId:rail.id,unit,start,span,end});
      if(span===null){occupationKnown=false;add('allocationSizeUnknown','equipmentBoardAllocations',allocation.id,'span','capacity',refs);}else record.knownOccupied+=span;
      if(start===null||end===null)add('unitsIncomparable','equipmentBoardAllocations',allocation.id,'position','continuousFit',refs);
      else {
        intervals.push({allocation,start,end});
        if(capacity!=null&&end>capacity+1e-9)add('allocationOverflow','equipmentBoardAllocations',allocation.id,'position','continuousFit',refs,true);
        if(keepouts.some(([a,b])=>Math.max(a,start)<Math.min(b,end)-1e-9))add('keepoutOverlap','equipmentBoardAllocations',allocation.id,'position','continuousFit',refs,true);
      }
      if(!equipmentBoardVerified(allocation.evidence)||!equipmentBoardVerified(mounting.evidence))add('evidenceMissing','equipmentBoardAllocations',allocation.id,'mounting.evidence','compatibility',refs);
      const width=equipmentBoardFinite(mounting.widthModules)?equipmentBoardConvert(mounting.widthModules,'modules',unit,rail):equipmentBoardConvert(mounting.widthMm,'mm',unit,rail);
      const before=equipmentBoardConvert(mounting.clearanceBeforeMm,'mm',unit,rail);const after=equipmentBoardConvert(mounting.clearanceAfterMm,'mm',unit,rail);
      if(width===null||before===null||after===null)add('mountingUnknown','equipmentBoardAllocations',allocation.id,'mounting.width','continuousFit',refs);
      else if(span!==null&&span<width+before+after-1e-9)add('allocationTooSmall','equipmentBoardAllocations',allocation.id,'span','continuousFit',refs,true);
      if(equipmentBoardFinite(mounting.widthModules)&&equipmentBoardFinite(mounting.widthMm)){const converted=equipmentBoardConvert(mounting.widthModules,'modules','mm',rail);if(converted!==null&&Math.abs(converted-mounting.widthMm)>1e-9)add('mountingMismatch','equipmentBoardAllocations',allocation.id,'mounting.width','compatibility',refs,true);}
      for(const [field,actual,expected] of [['profile',mounting.profile,rail.mountingProfile],['orientation',allocation.orientation,rail.orientation]]){
        if(typeof actual!=='string'||!actual||typeof expected!=='string'||!expected)add('mountingUnknown','equipmentBoardAllocations',allocation.id,'mounting.'+field,'compatibility',refs);
        else if(actual!==expected)add('mountingMismatch','equipmentBoardAllocations',allocation.id,'mounting.'+field,'compatibility',refs,true);
      }
      if(!mounting.orientation||!allocation.orientation)add('mountingUnknown','equipmentBoardAllocations',allocation.id,'mounting.orientation','compatibility',refs);
      else if(mounting.orientation!=='any'&&mounting.orientation!==allocation.orientation)add('mountingMismatch','equipmentBoardAllocations',allocation.id,'mounting.orientation','compatibility',refs,true);
      if(!equipmentBoardFinite(mounting.depthMm)||!equipmentBoardFinite(rail.usableDepthMm))add('mountingUnknown','equipmentBoardAllocations',allocation.id,'mounting.depthMm','compatibility',refs);
      else if(mounting.depthMm>rail.usableDepthMm+1e-9)add('mountingMismatch','equipmentBoardAllocations',allocation.id,'mounting.depthMm','compatibility',refs,true);
    }
    for(let i=0;i<intervals.length;i++)for(let j=i+1;j<intervals.length;j++)if(Math.max(intervals[i].start,intervals[j].start)<Math.min(intervals[i].end,intervals[j].end)-1e-9)add('allocationOverlap','equipmentBoardAllocations',intervals[i].allocation.id,'position','continuousFit',[equipmentBoardRef('equipmentBoardAllocations',intervals[j].allocation.id),equipmentBoardRef('equipmentBoardRails',rail.id)],true);
    const ambiguous=structure.some(issue=>issue.code==='unitOwnership'&&issue.refs.some(ref=>ref.collection==='equipmentBoardAllocations'&&local.some(row=>row.id===ref.id)));
    record.occupied=occupationKnown&&!ambiguous?record.knownOccupied:null;
    record.free=record.usable!==null&&record.occupied!==null?record.usable-record.occupied:null;
    if(record.free!==null&&record.free<-1e-9)add('capacityExceeded','equipmentBoardRails',rail.id,'capacity','capacity',[],true);
    if(capacity!==null&&keepoutsKnown&&intervals.length===local.length){let cursor=0;for(const [a,b] of equipmentBoardIntervals([...keepouts,...intervals.map(row=>[row.start,row.end])].map(([a,b])=>[Math.max(0,a),Math.min(capacity,b)]).filter(([a,b])=>b>a))){if(a>cursor)record.freeIntervals.push([cursor,Math.min(a,capacity)]);cursor=Math.max(cursor,b);}if(cursor<capacity)record.freeIntervals.push([cursor,capacity]);}
    rows.push(record);
  }
  for(const allocation of assigned)if(!allocations.some(row=>row.id===allocation.id))allocations.push({id:allocation.id,unitId:allocation.unitId,railId:allocation.railId??null,unit:null,start:null,span:null,end:null});
  if(!rows.length)add('capacityUnknown','equipmentBoards',board.id,'rails','capacity');
  const totals=[...new Set(rows.map(row=>row.unit))].map(unit=>{const group=rows.filter(row=>row.unit===unit);const result={unit};for(const field of ['capacity','blocked','usable','occupied','free'])result[field]=group.every(row=>row[field]!==null)?group.reduce((sum,row)=>sum+row[field],0):null;return result;});
  return {rows,allocations,totals,problems};
}
function equipmentBoardReserve(project,board,rails) {
  const problems=[];const rows=[];
  const add=(code,field,refs=[],failed=false)=>problems.push(equipmentBoardIssue(code,'equipmentBoards',board.id,field,refs,failed?'error':'incomplete','reserve'));
  if(!Array.isArray(board.reserve))add('reserveUnknown','reserve');
  for(const rule of (Array.isArray(board.reserve)?board.reserve:[])){
    if(!equipmentBoardObject(rule)){add('reserveUnknown','reserve');continue;}
    const selected=rule.scope==='rail'?rails.filter(row=>row.id===rule.railId):rails.filter(r=>{
      const rail=equipmentBoardGet(project,'equipmentBoardRails',r.id);
      return !rail?.busMount&&!rail?.externalRack;
    });
    const units=[...new Set(selected.map(row=>row.unit).filter(Boolean))];
    const unit=rule.kind==='percent'?(rule.unit||(units.length===1?units[0]:null)):rule.kind;
    const refs=selected.map(row=>equipmentBoardRef('equipmentBoardRails',row.id));
    const converted=selected.map(row=>{const rail=equipmentBoardGet(project,'equipmentBoardRails',row.id);const convertedFree=row.free==null?null:equipmentBoardConvert(Math.abs(row.free),row.unit,unit,rail);return {basis:equipmentBoardConvert(row.usable,row.unit,unit,rail),free:convertedFree===null?null:(row.free<0?-1:1)*convertedFree};});
    const basis=converted.length&&converted.every(row=>row.basis!==null)?converted.reduce((sum,row)=>sum+row.basis,0):null;
    const free=converted.length&&converted.every(row=>row.free!==null)?converted.reduce((sum,row)=>sum+row.free,0):null;
    let required=equipmentBoardFinite(rule.value)?rule.kind==='percent'?basis!==null?basis*rule.value/100:null:rule.value:null;
    if(required!==null&&rule.rounding==='ceil')required=Math.ceil(required-1e-9);
    if(!equipmentBoardVerified(rule.evidence)||!['ceil','none'].includes(rule.rounding)||basis===null||free===null||required===null)add('reserveUnknown','reserve',refs);
    if(required!==null&&free!==null&&free<required-1e-9)add('reserveInsufficient','reserve',refs,true);
    rows.push({scope:rule.scope,railId:rule.railId??null,unit,basis,free,required,kind:rule.kind,value:rule.value??null,rounding:rule.rounding??null});
  }
  return {status:equipmentBoardState(problems),rows,problems};
}
// The uncommitted layout has local rail IDs. Use the same allocation and
// reserve calculation as the equipment reports, without stamping a project.
export function equipmentBoardPreviewSpace({board,rails,items}) {
  const local={
    equipmentBoardRails:rails.map(row=>({...row,boardId:board.id})),
    equipmentBoardAllocations:items.map(row=>({...row,boardId:board.id}))
  };
  const space=equipmentBoardSpace(local,board,[]);
  return {space,reserve:equipmentBoardReserve(local,board,space.rows)};
}
function equipmentBoardHeat(project,board,assigned,context) {
  const problems=[];const rows=[];const missing=[];const budget=board.thermal||{};
  const add=(code,field,refs=[],failed=false)=>problems.push(equipmentBoardIssue(code,'equipmentBoards',board.id,field,refs,failed?'error':'incomplete','heat'));
  const limitW=equipmentBoardFinite(budget.limitW)?budget.limitW:null;
  const applicable=budget.method==='declaredBudget'&&limitW!==null&&equipmentBoardConditionsKnown(budget.conditions)&&equipmentBoardVerified(budget.evidence);
  if(!applicable){missing.push('thermal.budget');add('heatBudgetUnknown','thermal');}
  for(const unitId of [...new Set(assigned.map(row=>row.unitId))]){
    const unit=equipmentBoardGet(project,'equipmentUnits',unitId);const thermal=unit?.thermal||{};
    let read=thermal.method==='declared'?{lossW:thermal.lossW,method:'declared',conditions:thermal.conditions,evidence:thermal.evidence,missing:[]}:thermal.method==='driverLoss'&&typeof context.readUnitLoss==='function'?context.readUnitLoss(project,unit):null;
    if(!equipmentBoardObject(read))read={lossW:null,method:thermal.method||null,conditions:thermal.conditions,evidence:thermal.evidence,missing:['thermal.loss']};
    const ownershipAmbiguous=equipmentBoardRows(project,'equipmentBoardAllocations').filter(row=>row?.unitId===unitId).length>1;
    const lossW=!ownershipAmbiguous&&!read.ambiguous&&equipmentBoardFinite(read.lossW)?read.lossW:null;
    const rowMissing=[...(ownershipAmbiguous?['thermal.ownership']:[]),...(thermal.method==='driverLoss'&&(!equipmentBoardConditionsEqual(thermal.conditions,read.conditions)||read.method!=='driverLoss')?['thermal.declaredConditions']:[]),...(Array.isArray(read.missing)?read.missing:['thermal.reader']),...(lossW===null?['thermal.loss']:[]),...(!equipmentBoardVerified(read.evidence)?['thermal.source']:[]),...(!equipmentBoardConditionsEqual(read.conditions,budget.conditions)?['thermal.conditions']:[])];
    const refs=[equipmentBoardRef('equipmentUnits',unitId),...assigned.filter(row=>row.unitId===unitId).map(row=>equipmentBoardRef('equipmentBoardAllocations',row.id))];
    if(rowMissing.length)add('heatLossUnknown','thermal.loss',refs);
    rows.push({unitId,lossW,method:read.method??thermal.method??null,conditions:read.conditions?structuredClone(read.conditions):null,evidence:read.evidence?structuredClone(read.evidence):null,missing:equipmentBoardUnique(rowMissing),refs});
  }
  const knownLossW=rows.reduce((sum,row)=>sum+(row.lossW??0),0);
  const unknownUnitIds=rows.filter(row=>row.lossW===null).map(row=>row.unitId);
  const comparable=rows.filter(row=>row.lossW!==null&&!row.missing.length).reduce((sum,row)=>sum+row.lossW,0);
  if(applicable&&comparable>limitW+1e-9)add('heatExceeded','thermal.limitW',rows.flatMap(row=>row.refs),true);
  missing.push(...rows.flatMap(row=>row.missing));
  return {status:equipmentBoardState(problems),method:'declaredBudget',knownLossW,totalLossW:unknownUnitIds.length?null:knownLossW,unknownUnitIds,limitW,conditions:budget.conditions?structuredClone(budget.conditions):null,rows,missing:equipmentBoardUnique(missing),problems};
}
function equipmentBoardAccess(project,board,context) {
  const problems=[];const declaredStatus=board.serviceAccess?.status||'unknown';
  const read=typeof context.readClearance==='function'?context.readClearance(project,board):null;
  const geometryStatus=['clear','blocked','unknown'].includes(read?.status)?read.status:'unknown';
  const refs=Array.isArray(read?.refs)?read.refs:[];
  if(declaredStatus==='inaccessible'||geometryStatus==='blocked')problems.push(equipmentBoardIssue('accessBlocked','equipmentBoards',board.id,'serviceAccess',refs,'error','access'));
  if(declaredStatus!=='accessible'||geometryStatus==='unknown'||!equipmentBoardVerified(board.evidence))problems.push(equipmentBoardIssue('accessUnknown','equipmentBoards',board.id,'serviceAccess',refs,'incomplete','access'));
  if(Array.isArray(read?.problems))problems.push(...read.problems);
  return {status:equipmentBoardState(problems),declaredStatus,geometryStatus,missing:problems.length?['serviceAccess']:[],problems};
}
export function equipmentBoardCheck(project,boardId,context={}) {
  const board=equipmentBoardGet(project,'equipmentBoards',boardId);const inputStamp=routingInputStamp(project);
  if(!board){const problems=[equipmentBoardIssue('referenceMissing','equipmentBoards',boardId)];return {boardId,inputStamp,status:'incomplete',capacity:{status:'incomplete',totals:[]},continuousFit:{status:'incomplete'},compatibility:{status:'incomplete'},reserve:{status:'incomplete',rows:[]},heat:{status:'incomplete',knownLossW:0,totalLossW:null,unknownUnitIds:[],rows:[]},access:{status:'incomplete',declaredStatus:'unknown',geometryStatus:'unknown'},rails:[],allocations:[],problems};}
  const structure=equipmentBoardRelated(project,board,equipmentBoardInspect(project,context));
  const space=equipmentBoardSpace(project,board,structure);
  const reserve=equipmentBoardReserve(project,board,space.rows);
  const assigned=equipmentBoardRows(project,'equipmentBoardAllocations').filter(row=>row?.boardId===board.id);
  const heat=equipmentBoardHeat(project,board,assigned,context);const access=equipmentBoardAccess(project,board,context);
  const capacity={status:equipmentBoardState([...structure,...space.problems.filter(row=>row.area==='capacity')]),totals:space.totals};
  const continuousFit={status:equipmentBoardState([...structure,...space.problems.filter(row=>row.area==='continuousFit'||row.area==='capacity')])};
  const compatibility={status:equipmentBoardState([...structure,...space.problems.filter(row=>row.area==='compatibility')])};
  const problems=equipmentBoardProblemUnion([...structure,...space.problems,...reserve.problems,...heat.problems,...access.problems]);
  const statuses=[capacity,continuousFit,compatibility,reserve,heat,access].map(row=>row.status);
  return {boardId,inputStamp,status:statuses.includes('fail')?'fail':statuses.includes('incomplete')?'incomplete':'pass',capacity,continuousFit,compatibility,reserve,heat,access,rails:space.rows,allocations:space.allocations,problems};
}
export function equipmentBoardProblems(project,context={}) {
  return equipmentBoardProblemUnion([...equipmentBoardInspect(project,context),...equipmentBoardRows(project,'equipmentBoards').flatMap(board=>equipmentBoardCheck(project,board?.id,context).problems)]);
}
