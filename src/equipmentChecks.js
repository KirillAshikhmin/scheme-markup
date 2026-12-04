import {labelOf} from './model.js';
import {equipmentSchedule} from './equipmentRead.js';
import {equipmentDriverReport,equipmentConnectionProblems} from './equipmentConnections.js';
import {equipmentLoadContext} from './equipmentLoads.js';
import {equipmentBoardReadContext} from './equipmentBoardRead.js';
import {equipmentBoardProblems} from './equipmentBoards.js';
import {equipmentHasProjectData} from './equipmentStorage.js';
import {strings} from './strings.js';
/** The overview, detailed cards and exports share the same engineering checks. */
export function equipmentProjectChecks(project) {
 if(!equipmentHasProjectData(project))return [];
 const context=equipmentLoadContext(project);
 const drivers=(project.equipmentUnits||[]).filter(unit=>unit.electrical?.driverSnapshot||(project.equipmentFunctions||[]).some(fn=>fn.kind==='output'&&fn.unitId===unit.id));
 const all=[...equipmentSchedule(project).problems,...equipmentConnectionProblems(project,context),...drivers.flatMap(unit=>equipmentDriverReport(project,unit.id,context).problems),...equipmentBoardProblems(project,equipmentBoardReadContext(project))];
 // Противоречие источников — не ошибка одного числа: оба значения остаются
 // в карточке и таблице, решение принимает инженер. Здесь сравниваются
 // значения самой метки: полный паспортный расчёт для каждой точки на
 // открытии объекта стоил бы секунд и живёт в таблице параметров.
 all.push(...(project.marks || []).flatMap(mark => {
   const design = mark.electrical?.designPowerW, passport = mark.electrical?.powerW;
   if (!Number.isFinite(design) || !Number.isFinite(passport) || Math.abs(design - passport) <= Math.max(1, Math.abs(passport) * .01)) return [];
   return [{ key: "equipment:parameterConflict:marks:" + mark.id + ":powerW", code: "parameterConflict", severity: "incomplete", scope: "equipment",
     refs: [{ collection: "marks", id: mark.id }], field: "electrical.powerW",
     messageKey: "equipmentProject.problems.parameterConflict", args: { design, passport } }];
 }));
 const byKey=new Map();
 for(const issue of all){const prior=byKey.get(issue.key);byKey.set(issue.key,prior?{...issue,refs:[...new Map([...prior.refs,...issue.refs].map(ref=>[ref.collection+':'+ref.id,ref])).values()]}:issue);}
 return [...byKey.values()];
}
export function equipmentRefLabel(project,ref) {
 if(ref?.collection==='marks')return labelOf(project,ref.id)||strings.equipmentProject.missing;
 const row=project[ref?.collection]?.find(item=>item.id===ref.id);
 if(row&&['equipmentBoardRails','equipmentBoardAllocations'].includes(ref.collection)){const board=equipmentRefLabel(project,{collection:'equipmentBoards',id:row.boardId});return board+' / '+(ref.collection==='equipmentBoardAllocations'?equipmentRefLabel(project,{collection:'equipmentUnits',id:row.unitId}):row.label||strings.equipmentBoards.rail);}
 return row?.label||row?.name||row?.channelKey||strings.equipmentProject.missing;
}
export function equipmentRefUnitIds(project,ref) {
 if(ref.collection==='equipmentUnits')return [ref.id];
 const row=project[ref.collection]?.find(item=>item.id===ref.id);
 if(ref.collection==='equipmentBoards')return [row?.enclosureUnitId].filter(Boolean);
 if(['equipmentBoardRails','equipmentBoardAllocations'].includes(ref.collection))return equipmentRefUnitIds(project,{collection:'equipmentBoards',id:row?.boardId});
 if(ref.collection==='driverBindings')return equipmentRefUnitIds(project,{collection:'equipmentFunctions',id:row?.outputFunctionId});
 if(ref.collection==='equipmentFunctions')return [row?.unitId].filter(Boolean);
 if(ref.collection==='equipmentKits')return (row?.members||[]).map(member=>member.unitId);
 return row?.fulfilledUnitIds||[];
}
