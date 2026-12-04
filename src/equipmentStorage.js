import {EQUIPMENT_COLLECTIONS} from "./equipmentData.js";
import {EQUIPMENT_CONNECTION_COLLECTIONS} from "./equipmentConnectionData.js";
import {EQUIPMENT_BOARD_COLLECTIONS} from "./equipmentBoardData.js";
export const EQUIPMENT_PERSISTED_COLLECTIONS=Object.freeze([...EQUIPMENT_COLLECTIONS,...EQUIPMENT_CONNECTION_COLLECTIONS,...EQUIPMENT_BOARD_COLLECTIONS]);

export function equipmentHasProjectData(project) {
 return EQUIPMENT_PERSISTED_COLLECTIONS.some(kind=>project[kind]?.length)||(project.placements||[]).some(row=>row.unitId!=null||row.functionId!=null)||(project.routingNodes||[]).some(node=>node.data?.equipmentUnitId!=null||node.ports?.some(port=>port.ioBinding?.equipmentFunctionId!=null))||(project.routingLedSections||[]).some(section=>section.equipmentUnitId!=null||section.channelMap?.some(row=>row.functionId!=null));
}
