// Additive driver contracts. Kept import-free for model/ZIP ownership registration.
export const EQUIPMENT_CONNECTION_COLLECTIONS = Object.freeze(['driverBindings']);
export const EQUIPMENT_CONNECTION_ID_OWNERS = Object.freeze([
  {key:'driverBindings',refs:{outputFunctionId:'equipmentFunctions',lineId:'routingLines'},paths:{'target.functionId':'equipmentFunctions','target.markId':'marks','target.nodeId':'routingNodes','target.portId':'routingPorts','target.ledSectionId':'routingLedSections'}},
]);
export const EQUIPMENT_ELECTRICAL_ID_PATHS = Object.freeze({
  equipmentUnits:{'electrical.inputSnapshot.id':'routingProfiles','electrical.inputSnapshot.equipmentId':'equipment','electrical.inputSnapshot.data.equipmentId':'equipment','electrical.driverSnapshot.id':'routingProfiles','electrical.driverSnapshot.equipmentId':'equipment','electrical.driverSnapshot.data.equipmentId':'equipment'},
  equipmentFunctions:{'electrical.snapshot.id':'routingProfiles','electrical.snapshot.equipmentId':'equipment','electrical.snapshot.data.equipmentId':'equipment'},
});
const equipmentWireDataObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const equipmentWireDataId = (value,zero=true) => typeof value === 'string' && (zero?/^(0|[1-9][0-9]*)$/:/^[1-9][0-9]*$/).test(value) && Number.isSafeInteger(Number(value));
const equipmentWireDataText = value => typeof value === 'string' && !!value.trim();
const equipmentWireDataStatuses = ['draft','owner','proposed','selected','verified'];
function equipmentWireEvidenceValid(value) {
  return value == null || equipmentWireDataObject(value) && equipmentWireDataStatuses.includes(value.status) && ['source','sourceUrl'].every(key=>value[key]==null||typeof value[key]==='string') && (value.status!=='verified'||equipmentWireDataText(value.source));
}
function equipmentWireSnapshotValid(snapshot,families) {
  if(snapshot==null)return true;
  if(!equipmentWireDataObject(snapshot)||!families.includes(snapshot.family)||!equipmentWireDataObject(snapshot.data))return false;
  const source=snapshot.source;
  if(source!=null&&(!equipmentWireDataObject(source)||['document','url'].some(key=>source[key]!=null&&typeof source[key]!=='string')||source.status!=null&&!equipmentWireDataStatuses.includes(source.status)||source.status==='verified'&&!equipmentWireDataText(source.document)))return false;
  const data=snapshot.data;
  const positive=['voltageV','minimumVoltageV','maximumVoltageV','outputVoltageV','outputCurrentA','minimumOutputVoltageV','maximumOutputVoltageV','ratedPowerW','ratedCurrentA','inputVoltageV'];
  const nonnegative=['powerW','currentA','inputPowerW','inputCurrentA','idlePowerW','availablePowerW','availableCurrentA','inrushA','inrushMs','leakageMa','thirdHarmonicPercent','powerReservePercent'];
  if(positive.some(key=>data[key]!=null&&(!Number.isFinite(data[key])||data[key]<=0))||nonnegative.some(key=>data[key]!=null&&(!Number.isFinite(data[key])||data[key]<0)))return false;
  if(['efficiency','cosPhi','powerFactor'].some(key=>data[key]!=null&&(!Number.isFinite(data[key])||data[key]<=0||data[key]>1)))return false;
  if(data.simultaneity!=null&&(!Number.isFinite(data.simultaneity)||data.simultaneity<0||data.simultaneity>1))return false;
  if(['channelsIndependent','balanced'].some(key=>data[key]!=null&&typeof data[key]!=='boolean'))return false;
  if(data.channelCount!=null&&(!Number.isSafeInteger(data.channelCount)||data.channelCount<0))return false;
  if(['outputKind','supplyKind'].some(key=>data[key]!=null&&!['CV','CC','unknown'].includes(data[key])))return false;
  if(data.fanout!=null&&!['single','parallel','series','unknown'].includes(data.fanout))return false;
  if(['inputKind','network','currentKind','phase','requiredRcdType'].some(key=>data[key]!=null&&typeof data[key]!=='string'))return false;
  for(const [low,high] of [['minimumVoltageV','maximumVoltageV'],['minimumOutputVoltageV','maximumOutputVoltageV']])if(data[low]!=null&&data[high]!=null&&data[low]>data[high])return false;
  return true;
}
export function equipmentUnitElectricalValid(value) {
  return value==null||equipmentWireDataObject(value)&&(value.inputBasis==null||['passport','outputs'].includes(value.inputBasis))
    &&(value.sharedConductor==null||typeof value.sharedConductor==='boolean')
    &&equipmentWireSnapshotValid(value.inputSnapshot,['load'])&&equipmentWireSnapshotValid(value.driverSnapshot,['powerSupply']);
}
const EQUIPMENT_SWITCHING_CONTACTS=Object.freeze(['NO','NC','conditional']);
/** Переключающий контакт реле/термостата: тип, управляющий вход и выход
 * хранятся отдельно от проводников. Само наличие функции не доказывает
 * замыкание: связность и состояние контакта — разные проверки. */
export function equipmentFunctionSwitchingValid(value) {
  if(value==null)return true;
  if(!equipmentWireDataObject(value)||!EQUIPMENT_SWITCHING_CONTACTS.includes(value.contactType)||
    value.condition!=null&&typeof value.condition!=='string'||
    value.contactType==='conditional'&&!equipmentWireDataText(value.condition))return false;
  for(const key of ['inputFunctionId','outputFunctionId'])if(value[key]!=null&&!equipmentWireDataId(value[key],false))return false;
  return true;
}
export function equipmentFunctionElectricalValid(value) {
  return value==null||equipmentWireDataObject(value)&&equipmentWireSnapshotValid(value.snapshot,['load','driverChannel'])&&equipmentFunctionSwitchingValid(value.switching);
}
export function equipmentDriverBindingValid(record) {
  if(!equipmentWireDataObject(record)||!equipmentWireDataId(record.id,false)||record.key!=null&&!equipmentWireDataText(record.key)||!equipmentWireDataId(record.outputFunctionId)||record.lineId!=null&&!equipmentWireDataId(record.lineId)||!equipmentWireEvidenceValid(record.evidence)||!equipmentWireDataObject(record.target))return false;
  const target=record.target;
  const fields={inputFunction:['functionId'],markPort:['markId','nodeId','portId'],ledChannel:['ledSectionId','channel']}[target.kind];
  if(!fields||['functionId','markId','nodeId','portId','ledSectionId','channel'].some(key=>!fields.includes(key)&&Object.hasOwn(target,key)))return false;
  return fields.every(key=>key==='channel'?equipmentWireDataText(target[key]):equipmentWireDataId(target[key]));
}
