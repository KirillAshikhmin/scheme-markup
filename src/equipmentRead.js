import {equipmentTrackComposition} from "./equipmentTrack.js";
import {buildEquipmentSchedule} from "./equipmentProject.js";
import {electricalMarkIsPhysical} from "./model.js";
import {buildRoutingGeometry} from "./routing/geometry.js";
import {equipmentMeasurement} from "./equipmentMeasurements.js";
/** One entry point for UI, documents and CLI. Commands validate pure records before committing. */
export function equipmentReadContext(project) {
 let geometry;
 return {isPhysicalMark:electricalMarkIsPhysical,measureUnit:(current,unit)=>{
   if(!geometry)geometry=buildRoutingGeometry(current);
   return equipmentMeasurement(current,unit,{geometry});
 }};
}
export function equipmentSchedule(project,filter={}) {
 const schedule=buildEquipmentSchedule(project,filter,equipmentReadContext(project));
 const ids=[...new Set(schedule.units.filter(row=>row.measurement?.lengthSource?.kind==="railPath").map(row=>row.measurement.lengthSource.markId))];
 const tracks=ids.map(id=>equipmentTrackComposition(project,id));
 schedule.tracks=tracks;for(const track of tracks)schedule.problems.push(...track.problems);
 const trackProblems=tracks.flatMap(track=>track.problems);
 for(const unit of schedule.units){const keys=trackProblems.filter(issue=>issue.refs.some(ref=>ref.collection==="equipmentUnits"&&ref.id===unit.id)).map(issue=>issue.key);if(keys.length){unit.problemKeys=[...new Set([...unit.problemKeys,...keys])];unit.status="partial";}}
 for(const row of schedule.quantities)if(trackProblems.some(issue=>issue.refs.some(ref=>ref.collection==="equipmentUnits"&&row.unitIds.includes(ref.id))))row.status="partial";
 return schedule;
}
