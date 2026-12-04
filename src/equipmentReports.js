import {strings,text} from "./strings.js";
import {equipmentScheduleTable} from "./tables.js";
import {equipmentSchedule} from "./equipmentRead.js";
import {equipmentDriverReport} from "./equipmentConnections.js";
import {equipmentLoadContext} from "./equipmentLoads.js";
import {equipmentBoardReports} from "./equipmentBoardRead.js";
export function equipmentPublicSummary(project) {
 const table=equipmentScheduleTable(project);
 return {version:1,title:table.title,columns:table.columns.map(String),groups:table.groups.map(group=>({title:String(group.title),rows:group.rows.map(row=>({cells:row.cells.map(value=>value==null?null:typeof value==="number"&&Number.isFinite(value)?value:String(value))}))})).filter(group=>group.rows.length)};
}
export function equipmentEngineeringTables(project,options={}) {
 const w=strings.equipmentConnections,b=strings.equipmentBoards,e=strings.equipmentProject;
 const requested=options.schemeIds?new Set(options.schemeIds):null;
 const selected=requested&&(!(project.schemes||[]).length||!(project.schemes||[]).every(scheme=>requested.has(scheme.id)))?requested:null;
 const visible=selected?new Set(equipmentSchedule(project,{schemeIds:[...selected]}).units.map(unit=>unit.id)):null;
 const units=(project.equipmentUnits||[]).filter(unit=>!visible||visible.has(unit.id));
 const table=(kind,title,headers,rows,note="")=>({kind,title,headers,rows,note});
 const drivers=units.filter(unit=>unit.electrical?.driverSnapshot||(project.equipmentFunctions||[]).some(fn=>fn.kind==="output"&&fn.unitId===unit.id));
 const context=equipmentLoadContext(project),reports=drivers.map(unit=>({unit,report:equipmentDriverReport(project,unit.id,context)}));
 const output=[table("equipmentDrivers",w.report,[e.unit,w.inputPower,w.outputPower,w.compatibility,w.topology,strings.electricalProject.checks],reports.map(({unit,report})=>[unit.label,report.inputPowerW,report.powerW,w.statuses[report.compatibility.status],w.statuses[report.topology.status],[...new Set(report.problems.map(issue=>text(issue.messageKey,issue.args)))].join("; ")]),w.driverHint),
 table("equipmentDriverChannels",w.assignments,[e.unit,e.channel,w.outputPower,w.current,w.voltageRange,w.target],reports.flatMap(({unit,report})=>report.channels.map(channel=>{
  const fn=project.equipmentFunctions?.find(row=>row.id===channel.functionId);
  const targets=(project.driverBindings||[]).filter(row=>row.outputFunctionId===channel.functionId).map(row=>row.target.kind==="inputFunction"?project.equipmentFunctions?.find(fn=>fn.id===row.target.functionId)?.label||e.missing:row.target.kind==="markPort"?project.routingNodes?.find(node=>node.id===row.target.nodeId)?.label||e.missing:w.section+" "+row.target.ledSectionId+" · "+row.target.channel);
  return [unit.label,fn?.label||e.missing,channel.powerW,channel.currentA,channel.voltageRangeV?channel.voltageRangeV.min+" – "+channel.voltageRangeV.max:fn?.electrical?.snapshot?.data?.voltageV??null,targets.join(", ")];
 })),w.pathHint)];
 const boards=equipmentBoardReports(project).filter(report=>!visible||visible.has(project.equipmentBoards?.find(board=>board.id===report.boardId)?.enclosureUnitId));
 const boardLabel=id=>project.equipmentBoards?.find(board=>board.id===id)?.label||e.missing;
 const amount=(report,field)=>report.capacity.totals.map(row=>(row[field]??e.unknown)+" "+(b.units[row.unit]||e.unknown)).join("; ")||e.unknown;
 output.push(table("equipmentBoards",b.title,[e.label,b.capacity,b.occupied,b.free,b.fit,b.reserve,b.access,b.geometryAccess],boards.map(report=>[boardLabel(report.boardId),amount(report,"capacity"),amount(report,"occupied"),amount(report,"free"),w.statuses[report.continuousFit.status],w.statuses[report.reserve.status],w.statuses[report.access.status],b.geometryStatuses[report.access.geometryStatus]]),b.accessHint),
 table("equipmentBoardHeat",b.thermal,[e.label,b.knownLossW,b.unknownLosses,b.limitW,b.ambientC,b.ventilation,b.loadCase,e.dataStatus],boards.map(report=>[boardLabel(report.boardId),report.heat.knownLossW,report.heat.unknownUnitIds.length,report.heat.limitW,report.heat.conditions?.ambientC??null,b.ventilations[report.heat.conditions?.ventilation]||e.unknown,report.heat.conditions?.loadCase||null,w.statuses[report.heat.status]]),b.heatHint),
 table("equipmentBoardAllocations",b.allocations,[b.title,e.unit,b.rail,b.start,b.span,b.positionUnit],boards.flatMap(report=>report.allocations.map(row=>[boardLabel(report.boardId),project.equipmentUnits?.find(unit=>unit.id===row.unitId)?.label||e.missing,project.equipmentBoardRails?.find(rail=>rail.id===row.railId)?.label||b.noRail,row.start,row.span,b.units[row.unit]||e.unknown]))),
 table("equipmentBoardChecks",b.title+" · "+strings.electricalProject.checks,[e.label,e.dataStatus,strings.electricalProject.checks],boards.flatMap(report=>report.problems.map(issue=>[boardLabel(report.boardId),issue.severity==="error"?w.statuses.fail:w.statuses.incomplete,text(issue.messageKey,issue.args)]))));
 return output.filter(row=>row.rows.length);
}
