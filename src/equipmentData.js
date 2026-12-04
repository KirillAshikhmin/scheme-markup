import {equipmentTrackRailValid,equipmentTrackMountValid} from "./equipmentTrackData.js";
import {equipmentUnitElectricalValid,equipmentFunctionElectricalValid} from "./equipmentConnectionData.js";
import {equipmentUnitMountingValid,equipmentUnitThermalValid} from "./equipmentBoardData.js";
// Shape and ID ownership only; dependencies are import-free data validators.
export const EQUIPMENT_COLLECTIONS = Object.freeze(['equipmentUnits', 'equipmentFunctions', 'equipmentKits', 'equipmentSelections']);
export const EQUIPMENT_UNIT_KINDS = Object.freeze(['device', 'linearMaterial', 'enclosure']);
export const EQUIPMENT_FUNCTION_KINDS = Object.freeze(['input', 'output', 'control', 'sense', 'bus']);
export const EQUIPMENT_EVIDENCE_STATUSES = Object.freeze(['draft', 'owner', 'proposed', 'selected', 'verified']);
export const EQUIPMENT_ID_OWNERS = Object.freeze([
  { key: 'equipmentUnits', refs: { equipmentId: 'equipment' }, paths: { 'trackMount.railUnitId':'equipmentUnits', 'location.markId': 'marks', 'location.objectId': 'schemeObjects', 'location.routingNodeId': 'routingNodes', 'measurement.lengthSource.sectionIds.*': 'routingLedSections', 'measurement.lengthSource.markId': 'marks' } },
  { key: 'equipmentFunctions', refs: { unitId: 'equipmentUnits' }, lists: { markIds: 'marks', sourcePlacementIds: 'placements' }, paths: { 'endpoints.*.nodeId': 'routingNodes', 'endpoints.*.portId': 'routingPorts', 'electrical.switching.inputFunctionId': 'equipmentFunctions', 'electrical.switching.outputFunctionId': 'equipmentFunctions' } },
  { key: 'equipmentKits', refs: { equipmentId: 'equipment' }, paths: { 'members.*.unitId': 'equipmentUnits' } },
  { key: 'equipmentSelections', refs: { selectedEquipmentId: 'equipment' }, lists: { candidateEquipmentIds: 'equipment', fulfilledUnitIds: 'equipmentUnits', sourcePlacementIds: 'placements' } },
]);

const equipmentDataObject = value => !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const equipmentDataText = value => typeof value === 'string' && !!value.trim();
const equipmentDataId = (value, zero = true) => typeof value === 'string' && (zero ? /^(0|[1-9][0-9]*)$/ : /^[1-9][0-9]*$/).test(value) && Number.isSafeInteger(Number(value));
const equipmentDataNumber = value => Number.isFinite(value) && value >= 0;
const equipmentDataOptionalRef = value => value == null || equipmentDataId(value);
const equipmentDataRefs = value => Array.isArray(value) && value.every(id => equipmentDataId(id)) && new Set(value).size === value.length;
function equipmentDataJson(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (!Array.isArray(value) && !equipmentDataObject(value) || seen.has(value)) return false;
  seen.add(value);
  const valid = Object.values(value).every(item => equipmentDataJson(item, seen));
  seen.delete(value);
  return valid;
}
function equipmentDataEvidence(value) {
  return value == null || equipmentDataObject(value) && EQUIPMENT_EVIDENCE_STATUSES.includes(value.status) &&
    ['source', 'sourceUrl'].every(key => value[key] == null || typeof value[key] === 'string') &&
    (value.status !== 'verified' || equipmentDataText(value.source));
}
function equipmentDataLocation(value) {
  if (value == null) return true;
  if (!equipmentDataObject(value)) return false;
  const keys = ['markId', 'objectId', 'routingNodeId'].filter(key => value[key] != null);
  return keys.length === 1 && equipmentDataId(value[keys[0]]);
}
function equipmentDataMeasurement(value, kind) {
  if (value == null) return true;
  if (!equipmentDataObject(value) || !['piece', 'length'].includes(value.kind)) return false;
  if (value.kind === 'piece') return kind !== 'linearMaterial' && value.lengthMm == null && value.lengthSource == null;
  if (kind !== 'linearMaterial') return false;
  const source = value.lengthSource;
  if (source == null || equipmentDataObject(source) && source.kind === 'explicit') return value.lengthMm == null || equipmentDataNumber(value.lengthMm);
  if (!equipmentDataObject(source) || value.lengthMm != null) return false;
  if (source.kind === 'ledSections') return equipmentDataRefs(source.sectionIds) && source.sectionIds.length > 0 && source.markId == null;
  if (source.kind === 'railPath') return equipmentDataId(source.markId) && source.sectionIds == null;
  return false;
}
function equipmentDataProcurement(value) {
  if (value == null) return true;
  if (!equipmentDataObject(value) || !['separate', 'included', 'notRequired', 'unknown'].includes(value.mode)) return false;
  const reserve = value.reserve;
  if (reserve != null && (!equipmentDataObject(reserve) || !['pieces', 'lengthMm', 'percent'].includes(reserve.kind) ||
    reserve.value != null && (!equipmentDataNumber(reserve.value) || reserve.kind === 'pieces' && !Number.isSafeInteger(reserve.value)))) return false;
  const packaging = value.packaging;
  return packaging == null || equipmentDataObject(packaging) && ['piece', 'lengthMm'].includes(packaging.unit) && Number.isFinite(packaging.size) && packaging.size > 0 && (packaging.unit !== 'piece' || Number.isSafeInteger(packaging.size));
}
function equipmentDataEndpoint(value) {
  return equipmentDataObject(value) && equipmentDataId(value.nodeId) && equipmentDataId(value.portId) && (value.signal == null || equipmentDataText(value.signal));
}

/** Zero refs survive deletion; the project reader diagnoses them without migration. */
export function equipmentRecordValid(collection, record) {
  if (!EQUIPMENT_COLLECTIONS.includes(collection) || !equipmentDataObject(record) || !equipmentDataId(record.id, false) || typeof record.label !== 'string' ||
    record.key != null && !equipmentDataText(record.key) || record.sourcePlacementIds!=null&&!equipmentDataRefs(record.sourcePlacementIds) || !equipmentDataEvidence(record.evidence)) return false;
  if (collection === 'equipmentUnits') return EQUIPMENT_UNIT_KINDS.includes(record.kind) && equipmentDataOptionalRef(record.equipmentId) &&
    equipmentDataLocation(record.location) && equipmentDataMeasurement(record.measurement, record.kind) && equipmentDataProcurement(record.procurement) && equipmentUnitElectricalValid(record.electrical) && equipmentUnitMountingValid(record.mounting) && equipmentUnitThermalValid(record.thermal) && equipmentTrackRailValid(record.trackRail) && equipmentTrackMountValid(record.trackMount);
  if (collection === 'equipmentFunctions') return EQUIPMENT_FUNCTION_KINDS.includes(record.kind) && equipmentDataOptionalRef(record.unitId) &&
    (record.channelKey == null || equipmentDataText(record.channelKey)) && Array.isArray(record.endpoints) && record.endpoints.every(equipmentDataEndpoint) &&
    new Set(record.endpoints.map(end => JSON.stringify([end.nodeId, end.portId, end.signal ?? null]))).size === record.endpoints.length &&
    equipmentDataRefs(record.markIds) && equipmentFunctionElectricalValid(record.electrical);
  if (collection === 'equipmentKits') return equipmentDataOptionalRef(record.equipmentId) && ['kit', 'components', 'unknown'].includes(record.procurementMode) &&
    Array.isArray(record.members) && record.members.every(member => equipmentDataObject(member) && equipmentDataId(member.unitId) && typeof member.includedInDelivery === 'boolean') &&
    new Set(record.members.map(member => member.unitId)).size === record.members.length;
  const quantity = record.requiredQuantity;
  return EQUIPMENT_UNIT_KINDS.includes(record.requiredKind) && equipmentDataObject(quantity) &&
    quantity.unit === (record.requiredKind === 'linearMaterial' ? 'lengthMm' : 'piece') &&
    (quantity.value == null || equipmentDataNumber(quantity.value) && (quantity.unit !== 'piece' || Number.isSafeInteger(quantity.value))) &&
    equipmentDataRefs(record.candidateEquipmentIds) && equipmentDataOptionalRef(record.selectedEquipmentId) && equipmentDataRefs(record.fulfilledUnitIds) &&
    (record.modelStatus == null || EQUIPMENT_EVIDENCE_STATUSES.includes(record.modelStatus)) &&
    (record.requirements == null || equipmentDataObject(record.requirements) && equipmentDataJson(record.requirements));
}
