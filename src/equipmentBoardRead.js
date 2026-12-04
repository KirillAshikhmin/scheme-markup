import {equipmentBoardClearance} from "./installationInspection.js";
import {electricalMarkIsPhysical} from "./model.js";
import {equipmentDriverReport,equipmentUnitLoad} from "./equipmentConnections.js";
import {equipmentLoadContext} from "./equipmentLoads.js";
import {equipmentBoardCheck} from "./equipmentBoards.js";
/** Thermal loss uses the same declared driver demand; geometry access remains unknown until E5. */
export function equipmentBoardReadContext(project,options={}) {
 const context=equipmentLoadContext(project);
 return {isPhysicalMark:electricalMarkIsPhysical,readClearance:equipmentBoardClearance,...options,readUnitLoss:(current,unit)=>{
  const report=equipmentDriverReport(current,unit.id,context),input=equipmentUnitLoad(current,unit.id,context);
  const pathCodes=new Set(['pathMissing','pathAmbiguous','conditionalPath']);
  const missing=[...new Set(report.problems.filter(issue=>!pathCodes.has(issue.code)).map(issue=>issue.code))];
  for(const snapshot of [unit.electrical?.inputSnapshot,unit.electrical?.driverSnapshot])if(snapshot?.source?.status!=="verified"||!snapshot?.source?.document)missing.push('passport.source');
  const known=Number.isFinite(input.powerW)&&Number.isFinite(report.powerW)&&input.powerW>=report.powerW&&!input.ambiguous&&!report.ambiguous;
  if(!known)missing.push('driver.loss');
  return {lossW:known?input.powerW-report.powerW:null,method:'driverLoss',conditions:unit.thermal?.conditions,evidence:unit.thermal?.evidence,missing,ambiguous:input.ambiguous||report.ambiguous,inputStamp:report.inputStamp};
 }};
}
export function equipmentBoardReports(project,options={}) {
 const context=equipmentBoardReadContext(project,options);
 return (project.equipmentBoards||[]).map(board=>equipmentBoardCheck(project,board.id,context));
}
