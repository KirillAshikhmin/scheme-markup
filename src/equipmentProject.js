import {equipmentTrackReferenceProblems} from "./equipmentTrackData.js";
import { EQUIPMENT_COLLECTIONS, equipmentRecordValid } from './equipmentData.js';
import { routingInputStamp, routingStampDigest } from './routing/model.js';

const equipmentCoreObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const equipmentCoreRows = (project, key) => Array.isArray(project?.[key]) ? project[key] : [];
const equipmentCoreFinite = value => Number.isFinite(value) && value >= 0;
const equipmentCoreRef = (collection, id) => ({ collection, id: String(id ?? '0') });
const equipmentCoreUnique = (rows, id) => { const matches = rows.filter(row => row?.id === id); return matches.length === 1 ? matches[0] : null; };
const equipmentCoreClone = value => structuredClone(value);
const equipmentCoreIssueToken = issue => routingInputStamp({ code: issue.code, field: issue.field, refs: [...issue.refs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), args: issue.args });
function equipmentCoreIssue(code, collection = 'equipmentUnits', id = '0', field = '', refs = [], severity = 'incomplete', args = {}) {
  const allRefs = [equipmentCoreRef(collection, id), ...refs];
  return { code, key: [collection, id, code, field].join(':'), messageKey: 'equipmentProject.problems.' + code, args, refs: [...new Map(allRefs.map(ref => [JSON.stringify(ref), ref])).values()], severity, field };
}
function equipmentCoreMemberKey(row) {
  if (!equipmentCoreObject(row)) return null;
  if (typeof row.id === 'string') return JSON.stringify(['id', row.id]);
  if (typeof row.nodeId === 'string' && typeof row.portId === 'string') return JSON.stringify(['endpoint', row.nodeId, row.portId, row.signal ?? null]);
  if (typeof row.unitId === 'string') return JSON.stringify(['unit', row.unitId]);
  return null;
}
function equipmentCoreMerge(previous, next) {
  if (next === undefined) return equipmentCoreClone(previous);
  if (Array.isArray(previous) && Array.isArray(next)) return next.map(row => {
    const key = equipmentCoreMemberKey(row);
    const matches = key === null ? [] : previous.filter(old => equipmentCoreMemberKey(old) === key);
    return matches.length === 1 ? equipmentCoreMerge(matches[0], row) : equipmentCoreClone(row);
  });
  if (!equipmentCoreObject(previous) || !equipmentCoreObject(next)) return equipmentCoreClone(next);
  return Object.fromEntries([...new Set([...Object.keys(previous), ...Object.keys(next)])].map(key => [key, Object.hasOwn(next, key) ? equipmentCoreMerge(previous[key], next[key]) : equipmentCoreClone(previous[key])]));
}
export function equipmentProjectStamp(project) { return routingInputStamp(project); }

function equipmentCoreInspect(project, context) {
  const problems = equipmentTrackReferenceProblems(project);
  const rows = Object.fromEntries(EQUIPMENT_COLLECTIONS.map(key => [key, equipmentCoreRows(project, key)]));
  const placements = equipmentCoreRows(project, 'placements');
  // Физическое местоположение выводится из размещения в щите, если сам щит
  // связан с физическим корпусом: отдельная координата аппарата не нужна.
  const boardAllocations = new Map();
  for (const allocation of equipmentCoreRows(project, 'equipmentBoardAllocations')) {
    if (allocation?.unitId == null) continue;
    const board = equipmentCoreRows(project, 'equipmentBoards').find(row => row?.id === allocation.boardId && row.enclosureUnitId != null);
    if (board) boardAllocations.set(String(allocation.unitId), board);
  }
  const get = (kind, id) => equipmentCoreUnique(equipmentCoreRows(project, kind), id);
  const add = (code, kind, row, field = '', refs = [], severity = 'incomplete', args = {}) => problems.push(equipmentCoreIssue(code, kind, row?.id, field, refs, severity, args));
  const physical = id => typeof context?.isPhysicalMark === 'function' ? context.isPhysicalMark(project, id) : null;
  if (typeof context?.isPhysicalMark !== 'function') add('contextMissing', 'equipmentUnits', null, 'context.isPhysicalMark');
  const reference = (kind, row, field, targetKind, id) => {
    const target = id && id !== '0' ? get(targetKind, id) : null;
    if (!target) add('referenceMissing', kind, row, field, [equipmentCoreRef(targetKind, id)]);
    return target;
  };
  const physicalMark = (kind, row, field, id) => {
    const mark = reference(kind, row, field, 'marks', id);
    if (!mark) return;
    const decision = physical(id);
    if (decision === false) add('virtualLocation', kind, row, field, [equipmentCoreRef('marks', id)], 'error');
    else if (decision !== true) add('contextMissing', kind, row, field, [equipmentCoreRef('marks', id)]);
  };
  const physicalNode = (kind, row, field, node) => {
    if (node?.host?.markId != null) physicalMark(kind, row, field, node.host.markId);
  };
  for (const kind of EQUIPMENT_COLLECTIONS) {
    if (project?.[kind] != null && !Array.isArray(project[kind])) add('recordInvalid', kind, null, kind, [], 'error');
    const ids = new Map();
    const keys = new Map();
    for (const row of rows[kind]) {
      if (!equipmentRecordValid(kind, row)) add('recordInvalid', kind, row, '', [], 'error');
      if (row?.id) { const list = ids.get(row.id) || []; list.push(row); ids.set(row.id, list); }
      if (row?.key) { const list = keys.get(row.key) || []; list.push(row); keys.set(row.key, list); }
    }
    for (const [id, matches] of ids) if (matches.length > 1) add('duplicateId', kind, {id}, 'id', [], 'error');
    for (const matches of keys.values()) if (matches.length > 1) for (const row of matches) add('identityConflict', kind, row, 'key', matches.map(item => equipmentCoreRef(kind, item.id)), 'error');
  }
  for(const line of equipmentCoreRows(project,'routingLines'))if(line.settings?.protectionUnitId!=null)reference('routingLines',line,'settings.protectionUnitId','equipmentUnits',line.settings.protectionUnitId);
  // Согласованное требование и фактический выбор — разные ступени. Позиция,
  // которую закрывает подбор без выбранной модели, остаётся на стадии выбора:
  // один открытый пункт на подбор, а не «нет модели» на каждую единицу.
  const selectionByUnit = new Map();
  for (const selection of rows.equipmentSelections.filter(equipmentCoreObject)) {
    for (const id of Array.isArray(selection.fulfilledUnitIds) ? selection.fulfilledUnitIds : []) if (!selectionByUnit.has(id)) selectionByUnit.set(id, selection);
  }
  for (const row of rows.equipmentUnits.filter(equipmentCoreObject)) {
    if (row.equipmentId != null) reference('equipmentUnits', row, 'equipmentId', 'equipment', row.equipmentId);
    else if (!selectionByUnit.has(row.id)) add('unitModelMissing', 'equipmentUnits', row, 'equipmentId');
    if (!row.location&&!row.trackMount&&!boardAllocations.has(String(row.id))) add('unitLocationMissing', 'equipmentUnits', row, 'location');
    else if (row.location?.markId != null) physicalMark('equipmentUnits', row, 'location.markId', row.location.markId);
    else if (row.location?.objectId != null) reference('equipmentUnits', row, 'location.objectId', 'schemeObjects', row.location.objectId);
    else if (row.location?.routingNodeId != null) physicalNode('equipmentUnits', row, 'location.routingNodeId', reference('equipmentUnits', row, 'location.routingNodeId', 'routingNodes', row.location.routingNodeId));
    const source = row.measurement?.lengthSource;
    if (source?.kind === 'ledSections') for (const id of Array.isArray(source.sectionIds) ? source.sectionIds : []) reference('equipmentUnits', row, 'measurement.lengthSource.sectionIds', 'routingLedSections', id);
    if (source?.kind === 'railPath') physicalMark('equipmentUnits', row, 'measurement.lengthSource.markId', source.markId);
  }
  // Требование согласовано, артикул ещё не выбран: одна открытая позиция на
  // подбор, паспортные проверки — после выбора модели.
  for (const selection of rows.equipmentSelections.filter(equipmentCoreObject)) {
    if (selection.selectedEquipmentId != null) continue;
    const units = (Array.isArray(selection.fulfilledUnitIds) ? selection.fulfilledUnitIds : []).map(id => equipmentCoreRef('equipmentUnits', id));
    add('selectionOpen', 'equipmentSelections', selection, 'selectedEquipmentId', units, 'incomplete', { requirements: selection.requirements || {} });
  }
  for (const kind of ['equipmentFunctions','equipmentSelections']) for(const row of rows[kind].filter(equipmentCoreObject)) for(const id of Array.isArray(row.sourcePlacementIds)?row.sourcePlacementIds:[]) reference(kind,row,'sourcePlacementIds','placements',id);
  for (const row of rows.equipmentFunctions.filter(equipmentCoreObject)) {
    if (row.unitId != null) reference('equipmentFunctions', row, 'unitId', 'equipmentUnits', row.unitId);
    else add('functionUnitMissing', 'equipmentFunctions', row, 'unitId');
    for (const id of Array.isArray(row.markIds) ? row.markIds : []) reference('equipmentFunctions', row, 'markIds', 'marks', id);
    for (const end of Array.isArray(row.endpoints) ? row.endpoints : []) {
      if (!equipmentCoreObject(end)) continue;
      const node = reference('equipmentFunctions', row, 'endpoints.nodeId', 'routingNodes', end.nodeId);
      if (!node) continue;
      physicalNode('equipmentFunctions', row, 'endpoints.nodeId', node);
      const port = equipmentCoreUnique(Array.isArray(node.ports) ? node.ports : [], end.portId);
      if (!port) {
        const owner = equipmentCoreRows(project, 'routingNodes').find(item => item.ports?.some(candidate => candidate.id === end.portId));
        add(owner ? 'endpointOwnerMismatch' : 'referenceMissing', 'equipmentFunctions', row, 'endpoints.portId', [equipmentCoreRef('routingPorts', end.portId), equipmentCoreRef('routingNodes', end.nodeId)], owner ? 'error' : 'incomplete');
      } else if (end.signal != null && !port.signals?.some(signal => signal.signal === end.signal)) add('signalMissing', 'equipmentFunctions', row, 'endpoints.signal', [equipmentCoreRef('routingPorts', end.portId)], 'incomplete', { signal: end.signal });
      if (node.data?.equipmentUnitId != null && node.data.equipmentUnitId !== row.unitId) add('functionOwnerMismatch', 'equipmentFunctions', row, 'endpoints.nodeId', [equipmentCoreRef('routingNodes', node.id), equipmentCoreRef('equipmentUnits', node.data.equipmentUnitId)], 'error');
    }
  }
  for (const row of placements.filter(equipmentCoreObject)) {
    if (row.unitId == null) {
      if (row.functionId != null) add('functionOwnerMismatch', 'placements', row, 'functionId', [equipmentCoreRef('equipmentFunctions', row.functionId)], 'error');
      continue;
    }
    const owner = reference('placements', row, 'unitId', 'equipmentUnits', row.unitId);
    reference('placements', row, 'markId', 'marks', row.markId);
    if (owner && (!owner.equipmentId || owner.equipmentId !== row.equipmentId)) add('placementModelConflict', 'placements', row, 'equipmentId', [equipmentCoreRef('equipmentUnits', owner.id)], 'error');
    const functional = row.functionId != null ? reference('placements', row, 'functionId', 'equipmentFunctions', row.functionId) : null;
    if (functional && functional.unitId !== row.unitId) add('functionOwnerMismatch', 'placements', row, 'functionId', [equipmentCoreRef('equipmentFunctions', functional.id), equipmentCoreRef('equipmentUnits', row.unitId)], 'error');
    if (!['location', 'function', 'reference'].includes(row.bindingRole) || row.bindingRole === 'function' && !functional) add('placementRoleConflict', 'placements', row, 'bindingRole', [], 'error');
    if (row.bindingRole === 'location') {
      physicalMark('placements', row, 'markId', row.markId);
      const ownMark = owner?.location?.markId || get('routingNodes', owner?.location?.routingNodeId)?.host?.markId;
      if (ownMark && ownMark !== row.markId) add('placementRoleConflict', 'placements', row, 'markId', [equipmentCoreRef('equipmentUnits', row.unitId)], 'error');
    }
  }
  const included = new Map();
  for (const row of rows.equipmentKits.filter(equipmentCoreObject)) {
    if (row.equipmentId != null) reference('equipmentKits', row, 'equipmentId', 'equipment', row.equipmentId);
    else if (row.procurementMode === 'kit') add('unitModelMissing', 'equipmentKits', row, 'equipmentId');
    if (row.procurementMode === 'unknown') add('kitModeUnknown', 'equipmentKits', row, 'procurementMode');
    for (const member of Array.isArray(row.members) ? row.members : []) {
      if (!equipmentCoreObject(member)) continue;
      reference('equipmentKits', row, 'members.unitId', 'equipmentUnits', member.unitId);
      if (row.procurementMode === 'kit' && member.includedInDelivery === true) { const list = included.get(member.unitId) || []; list.push(row); included.set(member.unitId, list); }
    }
  }
  for (const [unitId, kits] of included) if (kits.length > 1) add('kitOwnershipConflict', 'equipmentUnits', {id:unitId}, 'procurement', kits.map(kit => equipmentCoreRef('equipmentKits', kit.id)), 'error');
  for (const row of rows.equipmentSelections.filter(equipmentCoreObject)) {
    for (const id of Array.isArray(row.candidateEquipmentIds) ? row.candidateEquipmentIds : []) reference('equipmentSelections', row, 'candidateEquipmentIds', 'equipment', id);
    if (row.selectedEquipmentId != null) {
      reference('equipmentSelections', row, 'selectedEquipmentId', 'equipment', row.selectedEquipmentId);
      if (row.candidateEquipmentIds?.length && !row.candidateEquipmentIds.includes(row.selectedEquipmentId)) add('selectionModelConflict', 'equipmentSelections', row, 'selectedEquipmentId', [], 'error');
    }
    for (const id of Array.isArray(row.fulfilledUnitIds) ? row.fulfilledUnitIds : []) {
      const assigned = reference('equipmentSelections', row, 'fulfilledUnitIds', 'equipmentUnits', id);
      if (assigned && (assigned.kind !== row.requiredKind || row.selectedEquipmentId && assigned.equipmentId !== row.selectedEquipmentId)) add('selectionModelConflict', 'equipmentSelections', row, 'fulfilledUnitIds', [equipmentCoreRef('equipmentUnits', id)], 'error');
    }
  }
  return {rows, placements, included, problems, add, get, physical, project, measure:context?.measureUnit, measurements:new Map()};
}
function equipmentCoreUnitQuantity(row, state) {
  const unit = row.kind === 'linearMaterial' ? 'lengthMm' : 'piece';
  const geometry = ['ledSections', 'railPath'].includes(row.measurement?.lengthSource?.kind);
  const measured=geometry&&typeof state.measure==='function'?state.measure(state.project,row):null;
  if(measured){state.measurements.set(row.id,measured);state.problems.push(...(measured.problems||[]));}
  let installed = unit === 'piece' ? 1 : geometry ? (equipmentCoreFinite(measured?.lengthMm)?measured.lengthMm:null) : equipmentCoreFinite(row.measurement?.lengthMm) ? row.measurement.lengthMm : null;
  if (!equipmentRecordValid('equipmentUnits', row) || state.rows.equipmentUnits.filter(item => item?.id === row.id).length !== 1 || row.key && state.rows.equipmentUnits.filter(item => item?.key === row.key).length !== 1) installed = null;
  if (installed === null) state.add(geometry ? 'lengthSourcePending' : 'quantityUnknown', 'equipmentUnits', row, 'measurement');
  const owners = state.included.get(row.id) || [];
  const procurement = row.procurement || {};
  const mode = owners.length === 1 && (!procurement.mode || procurement.mode === 'unknown') ? 'included' : procurement.mode || 'unknown';
  const conflict = owners.length > 1 || owners.length === 1 && mode !== 'included' || mode === 'included' && owners.length !== 1;
  if (conflict) state.add('procurementConflict', 'equipmentUnits', row, 'procurement.mode', owners.map(kit => equipmentCoreRef('equipmentKits', kit.id)), 'error');
  let required = null;
  if (!conflict && ['included', 'notRequired'].includes(mode)) required = 0;
  else if (!conflict && mode === 'separate') {
    const reserve = procurement.reserve;
    const compatible = unit === 'piece' ? reserve?.kind === 'pieces' : ['lengthMm', 'percent'].includes(reserve?.kind);
    if (!reserve || reserve.value == null) state.add('reserveUnknown', 'equipmentUnits', row, 'procurement.reserve');
    else if (!compatible || procurement.packaging && procurement.packaging.unit !== unit) state.add('procurementConflict', 'equipmentUnits', row, 'procurement.reserve', [], 'error');
    else if (installed !== null) {
      const total = installed + (reserve.kind === 'percent' ? installed * reserve.value / 100 : reserve.value);
      if (equipmentCoreFinite(total)) required = total;
      else state.add('quantityUnknown', 'equipmentUnits', row, 'procurement.reserve');
    }
  } else if (!conflict) state.add('procurementUnknown', 'equipmentUnits', row, 'procurement.mode');
  return {unit, installed, required, delivery: required, procurementMode: mode};
}
function equipmentCoreRelated(problems, kind, id) { return problems.filter(issue => issue.refs.some(ref => ref.collection === kind && ref.id === id)); }
function equipmentCoreMarkIds(project, row, placements, functions, seen=new Set()) {
  if(seen.has(row.id))return new Set();seen.add(row.id);
  const location = row.location || {};
  const node = equipmentCoreUnique(equipmentCoreRows(project, 'routingNodes'), location.routingNodeId);
  const parentIds=[row.trackMount?.railUnitId,...equipmentCoreRows(project,'equipmentBoardAllocations').filter(item=>item.unitId===row.id).map(item=>equipmentCoreRows(project,'equipmentBoards').find(board=>board.id===item.boardId)?.enclosureUnitId)].filter(Boolean);
  const inherited=parentIds.flatMap(id=>{const parent=equipmentCoreRows(project,'equipmentUnits').find(item=>item.id===id);return parent?[...equipmentCoreMarkIds(project,parent,placements,functions,seen)]:[];});
  return new Set([...inherited,location.markId, node?.host?.markId, ...placements.filter(p => p.unitId === row.id).flatMap(p => [p.markId, ...(p.links || [])]), ...functions.filter(f => f.unitId === row.id).flatMap(f => f.markIds || [])].filter(Boolean));
}
// Physical locations take precedence over marks of remote functions on another floor.
function equipmentCoreSchemeIds(project, row, placements, functions, seen=new Set()) {
  if(seen.has(row.id))return new Set();seen.add(row.id);
  const location=row.location||{};
  const scheme=(kind,id)=>equipmentCoreUnique(equipmentCoreRows(project,kind),id)?.schemeId;
  const node=equipmentCoreUnique(equipmentCoreRows(project,'routingNodes'),location.routingNodeId);
  const direct=[scheme('marks',location.markId),scheme('schemeObjects',location.objectId),node?.schemeId||scheme('marks',node?.host?.markId)].filter(Boolean);
  const parents=[row.trackMount?.railUnitId,...equipmentCoreRows(project,'equipmentBoardAllocations').filter(item=>item.unitId===row.id).map(item=>equipmentCoreRows(project,'equipmentBoards').find(board=>board.id===item.boardId)?.enclosureUnitId)].filter(Boolean);
  const inherited=parents.flatMap(id=>{const parent=equipmentCoreUnique(equipmentCoreRows(project,'equipmentUnits'),id);return parent?[...equipmentCoreSchemeIds(project,parent,placements,functions,seen)]:[];});
  if(direct.length||inherited.length)return new Set([...direct,...inherited]);
  // Explicit but lost physical ownership must not fall back to a remote function.
  if(Object.keys(location).length||parents.length)return new Set();
  const ownedNodes=equipmentCoreRows(project,'routingNodes').filter(item=>item.data?.equipmentUnitId===row.id);
  if(ownedNodes.length)return new Set(ownedNodes.map(item=>item.schemeId||scheme('marks',item.host?.markId)).filter(Boolean));
  return new Set([...equipmentCoreMarkIds(project,row,placements,functions)].map(id=>scheme('marks',id)).filter(Boolean));
}
function equipmentCoreTotals(rows, problems) {
  const groups = new Map();
  const sum = (total, value) => { if (equipmentCoreFinite(value) && Number.isFinite(total.known + value)) total.known += value; else total.unknown++; };
  for (const entry of rows) {
    const record = entry.row;
    const quantity = record.quantity;
    const packaging = quantity.procurementMode === 'separate' ? record.procurement?.packaging || null : null;
    const groupKey = 'equipment-group:' + routingStampDigest({ equipmentId: record.equipmentId || null, unresolved: record.equipmentId ? null : [entry.kind, record.id], unit: quantity.unit, mode: quantity.procurementMode, packaging, evidence: record.evidence || null });
    if (!groups.has(groupKey)) groups.set(groupKey, {key:groupKey, equipmentId:record.equipmentId || null, unit:quantity.unit, procurementMode:quantity.procurementMode, packaging:equipmentCoreClone(packaging), evidence:equipmentCoreClone(record.evidence || null), unitIds:[], kitIds:[], installed:{known:0,unknown:0}, required:{known:0,unknown:0}, delivery:{known:0,unknown:0}, status:'complete'});
    const group = groups.get(groupKey);
    group[entry.kind === 'equipmentUnits' ? 'unitIds' : 'kitIds'].push(record.id);
    sum(group.installed, quantity.installed);
    sum(group.required, quantity.required);
    if (equipmentCoreRelated(problems, entry.kind, record.id).length) group.status = 'partial';
    if (packaging) { record.quantity.delivery = null; record.deliveryScope = 'group'; record.deliveryGroupKey = groupKey; }
  }
  for (const group of groups.values()) {
    const delivered = group.packaging ? Math.ceil(group.required.known / group.packaging.size) * group.packaging.size : group.required.known;
    group.delivery = Number.isFinite(delivered) ? {known:delivered, unknown:group.required.unknown} : {known:0, unknown:group.required.unknown + group.unitIds.length + group.kitIds.length};
    if (group.installed.unknown || group.required.unknown || group.delivery.unknown) group.status = 'partial';
  }
  return [...groups.values()];
}
function equipmentCoreAggregateProblems(atoms) {
  const byKey = new Map();
  for (const issue of atoms) {
    if (!byKey.has(issue.key)) { byKey.set(issue.key, equipmentCoreClone(issue)); continue; }
    const grouped = byKey.get(issue.key);
    grouped.refs = [...new Map([...grouped.refs, ...issue.refs].map(ref => [JSON.stringify(ref), ref])).values()];
    if (issue.severity === 'error') grouped.severity = 'error';
    for (const [field, value] of Object.entries(issue.args)) if (grouped.args[field] !== value) grouped.args[field] = [...new Set([...(Array.isArray(grouped.args[field]) ? grouped.args[field] : [grouped.args[field]]), value])].filter(item => item !== undefined);
  }
  return [...byKey.values()];
}
function equipmentCoreRead(project, filter, context, aggregate = true) {
  const state = equipmentCoreInspect(project, context);
  const allUnits = state.rows.equipmentUnits.filter(equipmentCoreObject).map(row => ({...equipmentCoreClone(row), placementIds:state.placements.filter(p => p && typeof row.id === 'string' && p.unitId === row.id).map(p => p.id), functionIds:state.rows.equipmentFunctions.filter(f => f && typeof row.id === 'string' && f.unitId === row.id).map(f => f.id), quantity:equipmentCoreUnitQuantity(row, state),measurementResult:state.measurements.get(row.id)||null}));
  const allKits = state.rows.equipmentKits.filter(equipmentCoreObject).map(row => {
    const bad = equipmentCoreRelated(state.problems, 'equipmentKits', row.id).some(problem => problem.severity === 'error');
    const count = !bad && row.procurementMode === 'kit' ? 1 : row.procurementMode === 'components' ? 0 : null;
    return {...equipmentCoreClone(row), quantity:{unit:'kit', installed:0, required:count, delivery:count, procurementMode:row.procurementMode}};
  });
  const allSelections = state.rows.equipmentSelections.filter(equipmentCoreObject).map(row => {
    const assigned = (Array.isArray(row.fulfilledUnitIds) ? row.fulfilledUnitIds : []).map(id => equipmentCoreUnique(allUnits, id));
    const knownFulfilledQuantity = assigned.reduce((sum, item) => sum + (equipmentCoreFinite(item?.quantity.installed) ? item.quantity.installed : 0), 0);
    const ambiguous = assigned.some(item => !item || item.quantity.installed === null) || equipmentCoreRelated(state.problems, 'equipmentSelections', row.id).some(problem => ['recordInvalid', 'referenceMissing', 'selectionModelConflict'].includes(problem.code));
    const fulfilledQuantity = ambiguous || !Number.isFinite(knownFulfilledQuantity) ? null : knownFulfilledQuantity;
    const requested = row.requiredQuantity?.value;
    const remainingQuantity = fulfilledQuantity !== null && equipmentCoreFinite(requested) ? Math.max(0, requested - fulfilledQuantity) : null;
    if (remainingQuantity === null || remainingQuantity > 0) state.add('selectionUnfulfilled', 'equipmentSelections', row, 'fulfilledUnitIds');
    if (fulfilledQuantity !== null && equipmentCoreFinite(requested) && fulfilledQuantity > requested) state.add('selectionOverfilled', 'equipmentSelections', row, 'fulfilledUnitIds', [], 'error');
    return {...equipmentCoreClone(row), fulfilledQuantity, knownFulfilledQuantity, remainingQuantity, requirementsStatus:Object.keys(row.requirements || {}).length ? 'notChecked' : 'notApplicable'};
  });
  const marked = Array.isArray(filter?.markIds) ? new Set(filter.markIds) : null;
  const selected = Array.isArray(filter?.unitIds) ? new Set(filter.unitIds) : null;
  const schemes = Array.isArray(filter?.schemeIds) ? new Set(filter.schemeIds) : null;
  const allFunctions=state.rows.equipmentFunctions.filter(equipmentCoreObject);
  const markVisible=id=>(!marked||marked.has(id))&&(!schemes||schemes.has(equipmentCoreUnique(equipmentCoreRows(project,'marks'),id)?.schemeId));
  const units = allUnits.filter(row => (!selected || selected.has(row.id)) && (!marked || [...equipmentCoreMarkIds(project, row, state.placements, allFunctions)].some(id => marked.has(id))) && (!schemes || [...equipmentCoreSchemeIds(project,row,state.placements,allFunctions)].some(id=>schemes.has(id))));
  const unitIds = new Set(units.map(row => row.id));
  const narrowed = !!marked || !!selected || !!schemes;
  const functions = allFunctions.filter(row => !narrowed || unitIds.has(row.unitId) || !selected && (row.markIds?.some(markVisible) || !marked&&schemes&&row.endpoints?.some(end=>schemes.has(equipmentCoreUnique(equipmentCoreRows(project,'routingNodes'),end.nodeId)?.schemeId)))).map(equipmentCoreClone);
  const kits = allKits.filter(row => !narrowed || row.members?.some(member => unitIds.has(member.unitId)));
  const selections = allSelections.filter(row => !narrowed || row.fulfilledUnitIds?.some(id => unitIds.has(id)) || !selected&&row.sourcePlacementIds?.some(id=>state.placements.some(placement=>placement.id===id&&markVisible(placement.markId))));
  const resolvedPlacements=new Set([...state.rows.equipmentFunctions,...state.rows.equipmentSelections].filter(equipmentCoreObject).flatMap(row=>Array.isArray(row.sourcePlacementIds)?row.sourcePlacementIds:[]));
  const legacyPlacements = state.placements.filter(equipmentCoreObject).filter(row => row.unitId == null && !resolvedPlacements.has(row.id) && !selected && (!marked&&!schemes || [row.markId, ...(row.links || [])].some(markVisible))).map(row => ({...equipmentCoreClone(row), quantity:null, physical:state.physical(row.markId)}));
  const atoms = [...new Map(state.problems.map(issue => [equipmentCoreIssueToken(issue), issue])).values()];
  const problems = aggregate ? equipmentCoreAggregateProblems(atoms) : atoms;
  const quantities = equipmentCoreTotals([...units.map(row => ({kind:'equipmentUnits',row})), ...kits.map(row => ({kind:'equipmentKits',row}))], problems);
  for (const [kind, list] of [['equipmentUnits',units],['equipmentFunctions',functions],['equipmentKits',kits],['equipmentSelections',selections]]) for (const row of list) {
    row.problemKeys = equipmentCoreRelated(problems, kind, row.id).map(issue => issue.key);
    row.status = row.problemKeys.length ? 'partial' : 'complete';
  }
  return {units, functions, kits, selections, legacyPlacements, quantities, problems, inputStamp:equipmentProjectStamp(project)};
}
export function buildEquipmentSchedule(project, filter = {}, context = {}) { return equipmentCoreRead(project || {}, filter, context); }
export function equipmentProjectProblems(project, context = {}) { return equipmentCoreRead(project || {}, {}, context).problems; }

/** Pre-minted IDs in, one atomic domain patch out. Never commits or allocates IDs. */
export function equipmentPreparePatch(project, input, context = {}) {
  const inputStamp = equipmentProjectStamp(project);
  const fail = (code, kind = 'equipmentUnits', id = '0', field = '', refs = []) => ({patch:null, problems:[equipmentCoreIssue(code, kind, id, field, refs, 'error')], inputStamp});
  if (typeof context.isPhysicalMark !== 'function') return {patch:null, problems:[equipmentCoreIssue('contextMissing', 'equipmentUnits', '0', 'context.isPhysicalMark')], inputStamp};
  if (context.expectedStamp !== undefined && context.expectedStamp !== inputStamp) return fail('stale');
  if (!equipmentCoreObject(input) || Object.keys(input).some(key => !['put','remove','placementBindings'].includes(key))) return fail('input');
  for (const field of ['put','remove']) if (input[field] != null && (!equipmentCoreObject(input[field]) || Object.keys(input[field]).some(key => !EQUIPMENT_COLLECTIONS.includes(key) || !Array.isArray(input[field][key])))) return fail('input', 'equipmentUnits', '0', field);
  if (input.placementBindings != null && !Array.isArray(input.placementBindings)) return fail('input', 'placements', '0', 'placementBindings');
  const candidate = equipmentCoreClone(project);
  const touched = new Set();
  for (const kind of EQUIPMENT_COLLECTIONS) {
    const put = input.put?.[kind] || [];
    const remove = input.remove?.[kind] || [];
    if (new Set(put.map(row => row?.id)).size !== put.length || new Set(remove).size !== remove.length || put.some(row => remove.includes(row?.id))) return fail('input', kind);
    if (!put.length && !remove.length) continue;
    let rows = [...equipmentCoreRows(candidate, kind)];
    for (const id of remove) if (!equipmentCoreUnique(rows, id)) return fail('referenceMissing', kind, id, 'remove');
    rows = rows.filter(row => !remove.includes(row?.id));
    for (const record of put) {
      if (!equipmentCoreObject(record)) return fail('recordInvalid', kind, record?.id);
      const old = equipmentCoreUnique(rows, record.id);
      if (old?.key != null && record.key !== undefined && record.key !== old.key) return fail('identityConflict', kind, record.id, 'key');
      const next = equipmentCoreMerge(old, record);
      if (!equipmentRecordValid(kind, next)) return fail('recordInvalid', kind, record.id);
      const index = rows.findIndex(row => row?.id === record.id);
      if (index < 0) rows.push(next); else rows[index] = next;
    }
    candidate[kind] = rows;
    touched.add(kind);
  }
  const bindings = input.placementBindings || [];
  if (new Set(bindings.map(row => row?.placementId)).size !== bindings.length) return fail('input', 'placements');
  for (const binding of bindings) {
    if (!equipmentCoreObject(binding) || !Object.hasOwn(binding, 'unitId')) return fail('input', 'placements');
    const current = equipmentCoreUnique(equipmentCoreRows(candidate, 'placements'), binding.placementId);
    if (!current) return fail('referenceMissing', 'placements', binding.placementId);
    const next = equipmentCoreClone(current);
    if (binding.unitId === null) { delete next.unitId; delete next.functionId; delete next.bindingRole; }
    else {
      const owner = equipmentCoreUnique(equipmentCoreRows(candidate, 'equipmentUnits'), binding.unitId);
      if (!owner) return fail('referenceMissing', 'placements', current.id, 'unitId', [equipmentCoreRef('equipmentUnits', binding.unitId)]);
      if (!owner.equipmentId || !equipmentCoreUnique(equipmentCoreRows(candidate, 'equipment'), owner.equipmentId)) return fail('placementModelConflict', 'placements', current.id, 'equipmentId', [equipmentCoreRef('equipmentUnits', owner.id)]);
      next.unitId = owner.id;
      next.equipmentId = owner.equipmentId;
      if (Object.hasOwn(binding, 'functionId')) { if (binding.functionId === null) delete next.functionId; else next.functionId = binding.functionId; }
      next.bindingRole = binding.bindingRole ?? next.bindingRole ?? (next.functionId ? 'function' : 'reference');
    }
    candidate.placements = candidate.placements.map(row => row.id === current.id ? next : row);
    touched.add('placements');
  }
  const previous = new Set(equipmentCoreRead(project, {}, context, false).problems.map(equipmentCoreIssueToken));
  const problems = equipmentCoreRead(candidate, {}, context, false).problems;
  const blocking = problems.filter(issue => (issue.severity === 'error' || ['referenceMissing','signalMissing','contextMissing'].includes(issue.code)) && !previous.has(equipmentCoreIssueToken(issue)));
  if (blocking.length) return {patch:null, problems:blocking, inputStamp};
  const patch = {put:{},remove:{}};
  for (const kind of touched) {
    const before = equipmentCoreRows(project, kind);
    const after = equipmentCoreRows(candidate, kind);
    const changed = after.filter(row => routingInputStamp(row) !== routingInputStamp(equipmentCoreUnique(before, row.id)));
    const removed = before.filter(row => !after.some(next => next.id === row.id)).map(row => row.id);
    if (changed.length) patch.put[kind] = changed;
    if (removed.length) patch.remove[kind] = removed;
  }
  return {patch:Object.keys(patch.put).length || Object.keys(patch.remove).length ? patch : null, problems:[], inputStamp};
}
