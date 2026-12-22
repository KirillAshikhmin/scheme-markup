// Additive board records and reference ownership; intentionally import-free.
export const EQUIPMENT_BOARD_COLLECTIONS = Object.freeze(['equipmentBoards','equipmentBoardRails','equipmentBoardAllocations']);
export const EQUIPMENT_BOARD_ID_OWNERS = Object.freeze([
  {key:'equipmentBoards',refs:{enclosureUnitId:'equipmentUnits'},paths:{'reserve.*.railId':'equipmentBoardRails',
    'design.wires.*.from':'equipmentUnits','design.wires.*.to':'equipmentUnits','design.wires.*.clampId':'equipmentUnits',
    'design.wires.*.lineId':'routingLines','design.wires.*.cableId':'routingCables'}},
  {key:'equipmentBoardRails',refs:{boardId:'equipmentBoards'}},
  {key:'equipmentBoardAllocations',refs:{boardId:'equipmentBoards',unitId:'equipmentUnits',railId:'equipmentBoardRails'},paths:{'device.lineId':'routingLines','device.extraLineIds.*':'routingLines'}},
]);
const equipmentBoardDataObject = value => !!value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const equipmentBoardDataText = value => typeof value==='string'&&!!value.trim();
const equipmentBoardDataId = (value,zero=true) => typeof value==='string'&&(zero?/^(0|[1-9][0-9]*)$/:/^[1-9][0-9]*$/).test(value)&&Number.isSafeInteger(Number(value));
const equipmentBoardDataNumber = value => Number.isFinite(value)&&value>=0;
const equipmentBoardDataOptionalRef = value => value==null||equipmentBoardDataId(value);
function equipmentBoardDataJson(value,seen=new Set()) {
  if(value===null||typeof value==='string'||typeof value==='boolean')return true;
  if(typeof value==='number')return Number.isFinite(value);
  if(!Array.isArray(value)&&!equipmentBoardDataObject(value)||seen.has(value))return false;
  seen.add(value);const valid=Object.values(value).every(row=>equipmentBoardDataJson(row,seen));seen.delete(value);return valid;
}
function equipmentBoardDataEvidence(value) {
  return value==null||equipmentBoardDataObject(value)&&['draft','owner','proposed','selected','verified'].includes(value.status)&&['source','sourceUrl'].every(key=>value[key]==null||typeof value[key]==='string')&&(value.status!=='verified'||equipmentBoardDataText(value.source));
}
function equipmentBoardDataConditions(value) {
  return value==null||equipmentBoardDataObject(value)&&(value.ambientC==null||Number.isFinite(value.ambientC))&&(value.ventilation==null||['natural','forced','sealed','other'].includes(value.ventilation))&&(value.loadCase==null||equipmentBoardDataText(value.loadCase));
}
function equipmentBoardDataThermal(value,board=false) {
  return value==null||equipmentBoardDataObject(value)&&(value.method==null||(board?['declaredBudget']:['declared','driverLoss']).includes(value.method))&&['lossW','limitW'].every(key=>value[key]==null||equipmentBoardDataNumber(value[key]))&&equipmentBoardDataConditions(value.conditions)&&equipmentBoardDataEvidence(value.evidence);
}
export function equipmentUnitMountingValid(value) {
  return value==null||equipmentBoardDataObject(value)&&equipmentBoardDataJson(value)&&['widthModules','widthMm','depthMm','clearanceBeforeMm','clearanceAfterMm'].every(key=>value[key]==null||equipmentBoardDataNumber(value[key]))&&['profile','orientation'].every(key=>value[key]==null||equipmentBoardDataText(value[key]))&&equipmentBoardDataEvidence(value.evidence);
}
export function equipmentUnitThermalValid(value) {return value==null||equipmentBoardDataJson(value)&&equipmentBoardDataThermal(value);}
function equipmentBoardDataReserve(value) {
  return equipmentBoardDataObject(value)&&['board','rail'].includes(value.scope)&&equipmentBoardDataOptionalRef(value.railId)&&(value.scope!=='board'||value.railId==null)&&['modules','mm','percent'].includes(value.kind)&&(value.unit==null||['modules','mm'].includes(value.unit))&&(value.value==null||equipmentBoardDataNumber(value.value)&&(value.kind!=='percent'||value.value<=100))&&(value.rounding==null||['ceil','none'].includes(value.rounding))&&equipmentBoardDataEvidence(value.evidence);
}
export function equipmentBoardRecordValid(collection,row) {
  if(!EQUIPMENT_BOARD_COLLECTIONS.includes(collection)||!equipmentBoardDataObject(row)||!equipmentBoardDataJson(row)||!equipmentBoardDataId(row.id,false)||row.key!=null&&!equipmentBoardDataText(row.key)||!equipmentBoardDataEvidence(row.evidence))return false;
  if(collection==='equipmentBoards')return equipmentBoardDesignValid(row.design)&&typeof row.label==='string'&&equipmentBoardDataId(row.enclosureUnitId)&&(row.reserve==null||Array.isArray(row.reserve)&&row.reserve.every(equipmentBoardDataReserve))&&equipmentBoardDataThermal(row.thermal,true)&&(row.serviceAccess==null||equipmentBoardDataObject(row.serviceAccess)&&['unknown','accessible','restricted','inaccessible'].includes(row.serviceAccess.status)&&['location','note'].every(key=>row.serviceAccess[key]==null||typeof row.serviceAccess[key]==='string'));
  if(collection==='equipmentBoardRails')return (row.externalRack==null||typeof row.externalRack==='boolean'&&(!row.externalRack||row.capacityModules==null))&&(row.busMount==null||typeof row.busMount==='boolean'&&(!row.busMount||row.capacityModules==null))&&typeof row.label==='string'&&equipmentBoardDataId(row.boardId)&&['capacityModules','usableLengthMm','usableDepthMm'].every(key=>row[key]==null||equipmentBoardDataNumber(row[key]))&&(row.modulePitchMm==null||Number.isFinite(row.modulePitchMm)&&row.modulePitchMm>0)&&['mountingProfile','orientation'].every(key=>row[key]==null||equipmentBoardDataText(row[key]))&&(row.keepouts==null||Array.isArray(row.keepouts)&&row.keepouts.every(item=>equipmentBoardDataObject(item)&&['modules','mm'].includes(item.unit)&&equipmentBoardDataNumber(item.start)&&equipmentBoardDataNumber(item.end)&&item.end>item.start));
  const hasModules=row.startModule!=null||row.spanModules!=null;
  const hasMm=row.positionMm!=null||row.spanMm!=null;
  return (row.device==null||equipmentBoardDataObject(row.device)&&equipmentBoardDataText(row.device.code)&&equipmentBoardDataText(row.device.tag)&&equipmentBoardDataOptionalRef(row.device.lineId)&&(row.device.extraLineIds==null||Array.isArray(row.device.extraLineIds)&&row.device.extraLineIds.every(equipmentBoardDataOptionalRef))&&
    (row.device.pins==null||Array.isArray(row.device.pins)&&row.device.pins.length===2&&row.device.pins.every(s=>typeof s==='string'&&s.trim().split(/\s+/).length<=64))&&
    (row.device.locked==null||typeof row.device.locked==='boolean')&&(row.device.spdAuto==null||typeof row.device.spdAuto==='boolean')&&(row.device.off==null||typeof row.device.off==='boolean')&&['rating','note','group','phase','bus','display'].every(k=>row.device[k]==null||typeof row.device[k]==='string'))&&
    equipmentBoardDataId(row.boardId)&&equipmentBoardDataId(row.unitId)&&equipmentBoardDataOptionalRef(row.railId)&&(row.label==null||typeof row.label==='string')&&!(hasModules&&hasMm)&&['startModule','spanModules','positionMm','spanMm'].every(key=>row[key]==null||equipmentBoardDataNumber(row[key]))&&(row.orientation==null||equipmentBoardDataText(row.orientation));
}

function equipmentBoardDesignValid(design) {
  if(design==null)return true;
  const edge=value=>value==null||value==="top"||value==="bottom";
  return equipmentBoardDataObject(design)&&edge(design.inEdge)&&edge(design.outEdge)&&['power','low'].includes(design.kind)&&[1,2,3].includes(design.phases)&&
    ['duct','left','right','direct'].includes(design.route)&&['note','inlet'].every(k=>design[k]==null||typeof design[k]==='string')&&
    (design.busSupply==null||typeof design.busSupply==="boolean")&&(design.cooling==null||Number.isInteger(design.cooling)&&design.cooling>=0)&&Array.isArray(design.wires)&&design.wires.every(w=>equipmentBoardDataObject(w)&&edge(w.edge)&&equipmentBoardDataText(w.signal)&&(w.comb==null||['PIN','FORK'].includes(w.comb)&&Number.isSafeInteger(w.combSet)&&w.combSet>0)&&
      (w.combTap==null||w.combTap===false||w.combTap===true&&w.comb&&w.from==null&&w.to!=null&&w.cableId==null&&w.lineId==null&&!w.clampId)&&
      ['from','to','clampId','lineId','cableId'].every(k=>equipmentBoardDataOptionalRef(w[k]))&&(w.from!=null||w.to!=null)&&
      (w.bends==null||Array.isArray(w.bends)&&w.bends.length<=128&&w.bends.every(pt=>Array.isArray(pt)&&pt.length===2&&pt.every(v=>Number.isFinite(v)&&Math.abs(v)<100000)))&&
      ['start','end','type','section','sectionNote','label','route','fromPin','toPin'].every(k=>w[k]==null||typeof w[k]==='string'));
}
