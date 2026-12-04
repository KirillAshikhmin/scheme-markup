import {strings} from '../strings.js';
import {openEquipmentUnit,openEquipmentFunction,openEquipmentKit,openEquipmentSelection} from './equipmentProject.js';
import {openEquipmentElectrical,openEquipmentFunctionElectrical,openEquipmentDriverAssignment} from './equipmentElectrical.js';
import {openEquipmentBoard,openEquipmentBoardRail,openEquipmentBoardAllocation,openEquipmentMounting} from './equipmentBoards.js';
/** Navigate to the explicit record named by a check, never infer a replacement. */
export function openEquipmentCheck(api,issue) {
 const project=api.getState().project;
 const refs=issue.refs.filter(row=>['equipmentUnits','equipmentFunctions','equipmentKits','equipmentSelections','driverBindings','equipmentBoards','equipmentBoardRails','equipmentBoardAllocations'].includes(row.collection));
 const ref=refs.find(row=>project[row.collection]?.some(item=>item.id===row.id))||refs[0];
 if(!ref)return false;
 const row=project[ref.collection]?.find(item=>item.id===ref.id);
 const electrical=issue.messageKey.startsWith('equipmentConnections.');
 if(!row){api.notify(strings.equipmentProject.missing,'error');return true;}
 if(ref.collection==='equipmentUnits'){
  if(electrical)openEquipmentElectrical(api,row.id);
  else if(issue.messageKey.startsWith('equipmentBoards.'))openEquipmentMounting(api,row.id);
  else openEquipmentUnit(api,row.id);
 }else if(ref.collection==='equipmentFunctions'){
  if(electrical&&['input','output'].includes(row.kind))openEquipmentFunctionElectrical(api,row.id);else openEquipmentFunction(api,row.id);
 }else if(ref.collection==='equipmentKits')openEquipmentKit(api,row.id);
 else if(ref.collection==='equipmentSelections')openEquipmentSelection(api,row.id);
 else if(ref.collection==='driverBindings')openEquipmentDriverAssignment(api,row.id);
 else if(ref.collection==='equipmentBoards')openEquipmentBoard(api,row.id);
 else if(ref.collection==='equipmentBoardRails')openEquipmentBoardRail(api,row.boardId,row.id);
 else if(ref.collection==='equipmentBoardAllocations')openEquipmentBoardAllocation(api,row.boardId,row.id);
 return true;
}
