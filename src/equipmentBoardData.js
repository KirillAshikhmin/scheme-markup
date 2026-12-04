// Additive board records and reference ownership; intentionally import-free.
export const EQUIPMENT_BOARD_COLLECTIONS = Object.freeze(['equipmentBoards','equipmentBoardRails','equipmentBoardAllocations']);
export const EQUIPMENT_BOARD_ID_OWNERS = Object.freeze([
  {key:'equipmentBoards',refs:{enclosureUnitId:'equipmentUnits'},paths:{'reserve.*.railId':'equipmentBoardRails'}},
  {key:'equipmentBoardRails',refs:{boardId:'equipmentBoards'}},
  {key:'equipmentBoardAllocations',refs:{boardId:'equipmentBoards',unitId:'equipmentUnits',railId:'equipmentBoardRails'}},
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
  if(collection==='equipmentBoards')return typeof row.label==='string'&&equipmentBoardDataId(row.enclosureUnitId)&&(row.reserve==null||Array.isArray(row.reserve)&&row.reserve.every(equipmentBoardDataReserve))&&equipmentBoardDataThermal(row.thermal,true)&&(row.serviceAccess==null||equipmentBoardDataObject(row.serviceAccess)&&['unknown','accessible','restricted','inaccessible'].includes(row.serviceAccess.status)&&['location','note'].every(key=>row.serviceAccess[key]==null||typeof row.serviceAccess[key]==='string'));
  if(collection==='equipmentBoardRails')return typeof row.label==='string'&&equipmentBoardDataId(row.boardId)&&['capacityModules','usableLengthMm','usableDepthMm'].every(key=>row[key]==null||equipmentBoardDataNumber(row[key]))&&(row.modulePitchMm==null||Number.isFinite(row.modulePitchMm)&&row.modulePitchMm>0)&&['mountingProfile','orientation'].every(key=>row[key]==null||equipmentBoardDataText(row[key]))&&(row.keepouts==null||Array.isArray(row.keepouts)&&row.keepouts.every(item=>equipmentBoardDataObject(item)&&['modules','mm'].includes(item.unit)&&equipmentBoardDataNumber(item.start)&&equipmentBoardDataNumber(item.end)&&item.end>item.start));
  const hasModules=row.startModule!=null||row.spanModules!=null;
  const hasMm=row.positionMm!=null||row.spanMm!=null;
  return equipmentBoardDataId(row.boardId)&&equipmentBoardDataId(row.unitId)&&equipmentBoardDataOptionalRef(row.railId)&&(row.label==null||typeof row.label==='string')&&!(hasModules&&hasMm)&&['startModule','spanModules','positionMm','spanMm'].every(key=>row[key]==null||equipmentBoardDataNumber(row[key]))&&(row.orientation==null||equipmentBoardDataText(row.orientation));
}
