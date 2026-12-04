import {schemeAnchorOriginMm,planMmToFraction} from "./model.js";
import {routingLedHostGeometry} from "./routing/geometry.js";
import {equipmentTrackIssue,equipmentTrackReferenceProblems} from "./equipmentTrackData.js";
/** One physical path reader for drawing, volume and the equipment card. Legacy repeats are not units. */
export function equipmentTrackComposition(project,markId,context={}) {
 const units=project.equipmentUnits||[];
 const rails=units.filter(unit=>unit.kind==="linearMaterial"&&unit.measurement?.lengthSource?.kind==="railPath"&&unit.measurement.lengthSource.markId===markId&&(unit.trackRail!=null||units.some(other=>other.trackMount?.railUnitId===unit.id)));
 const result={explicit:rails.length>0,railUnitIds:rails.map(row=>row.id),lengthMm:null,fixtures:[],problems:[]};
 if(!rails.length)return result;
 const mark=project.marks?.find(row=>row.id===markId);
 if(rails.length!==1){result.problems.push(...rails.map(rail=>equipmentTrackIssue(rail.id,"trackRailAmbiguous",rail.id)));return result;}
 const rail=rails[0],host=routingLedHostGeometry(project,markId,context.geometry);
 result.lengthMm=host.lengthMm;result.problems.push(...equipmentTrackReferenceProblems(project).filter(issue=>issue.refs.some(ref=>ref.id===rail.id)));
 if(host.problems.length||!mark){result.problems.push(equipmentTrackIssue(rail.id,"measurementGeometryMissing",rail.id));return result;}
 const origin=schemeAnchorOriginMm(project,mark.schemeId);
 const legs=[];let total=0;
 for(let i=1;i<host.points.length;i++){const a=host.points[i-1],b=host.points[i];const length=Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z);if(length>0){legs.push({a,b,length,from:total});total+=length;}}
 for(const unit of units.filter(row=>row.trackMount?.railUnitId===rail.id)) {
  const mount=unit.trackMount,passport=rail.trackRail||{};
  if(!passport.interface||!mount.interface||!Number.isFinite(passport.voltageV)||!Number.isFinite(mount.voltageV))result.problems.push(equipmentTrackIssue(unit.id,"trackCompatibilityUnknown",rail.id));
  else if(passport.interface!==mount.interface||Math.abs(passport.voltageV-mount.voltageV)>1e-9)result.problems.push(equipmentTrackIssue(unit.id,"trackIncompatible",rail.id));
  if(!Number.isFinite(mount.alongMm)){result.problems.push(equipmentTrackIssue(unit.id,"trackPositionMissing",rail.id));continue;}
  if(mount.alongMm<0||mount.alongMm>total+.001){result.problems.push(equipmentTrackIssue(unit.id,"trackBeyondEnd",rail.id));continue;}
  const leg=legs.find(row=>mount.alongMm<=row.from+row.length+.001);if(!leg)continue;
  const t=Math.max(0,Math.min(1,(mount.alongMm-leg.from)/leg.length));
  const at={x:leg.a.x+(leg.b.x-leg.a.x)*t-origin.x,y:leg.a.y+(leg.b.y-leg.a.y)*t-origin.y};
  const turn=Math.atan2(leg.b.y-leg.a.y,leg.b.x-leg.a.x)+(mount.turnDeg||0)*Math.PI/180;
  result.fixtures.push({unitId:unit.id,railUnitId:rail.id,at,planPoint:planMmToFraction(project,mark.schemeId,at),worldZ:leg.a.z+(leg.b.z-leg.a.z)*t,u:{x:Math.cos(turn),y:Math.sin(turn)},alongMm:mount.alongMm,stepMm:0});
 }
 return result;
}
