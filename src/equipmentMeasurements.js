import {buildRoutingGeometry,routingLedGeometry,routingLedHostGeometry} from "./routing/geometry.js";
import {routingInputStamp} from "./routing/model.js";
import {routingRuleSet} from "./routing/rules.js";
import {ledSectionLoad} from "./routing/ledLoad.js";
function equipmentMeasureProblem(unit,code,refs=[],missing=[]) {
 return {code,key:"equipmentUnits:"+unit.id+":"+code,messageKey:"equipmentProject.problems."+code,args:{},refs:[{collection:"equipmentUnits",id:unit.id},...refs],severity:"incomplete",field:"measurement",missing};
}
/** Geometry and rating adapters share the existing cable geometry and LED nominal load implementation. */
export function equipmentMeasurement(project,unit,context={}) {
 const source=unit?.measurement?.lengthSource;
 const problems=[];
 const result={lengthMm:null,powerW:null,sections:[],problems,inputStamp:routingInputStamp(project)};
 if(!unit||unit.kind!=="linearMaterial")return result;
 if(!source||source.kind==="explicit")return {...result,lengthMm:Number.isFinite(unit.measurement?.lengthMm)&&unit.measurement.lengthMm>=0?unit.measurement.lengthMm:null};
 const geometry=context.geometry||buildRoutingGeometry(project);
 if(source.kind==="railPath") {
   const host=routingLedHostGeometry(project,source.markId,geometry);
   if(host.problems.length||host.lengthMm===null)problems.push(equipmentMeasureProblem(unit,"measurementGeometryMissing",[{collection:"marks",id:source.markId}],host.problems.map(row=>row.code)));
   return {...result,lengthMm:problems.length?null:host.lengthMm,points:host.points};
 }
 if(source.kind!=="ledSections"||!Array.isArray(source.sectionIds)||!source.sectionIds.length)return result;
 const sections=source.sectionIds.map(id=>project.routingLedSections?.find(row=>row.id===id));
 for(const [index,section]of sections.entries()) {
   const id=source.sectionIds[index];
   const refs=[{collection:"routingLedSections",id}];
   if(!section){problems.push(equipmentMeasureProblem(unit,"referenceMissing",refs));continue;}
   const owners=(project.equipmentUnits||[]).filter(row=>row?.measurement?.lengthSource?.kind==="ledSections"&&row.measurement.lengthSource.sectionIds?.includes(id));
   if(owners.length>1||section.equipmentUnitId!=null&&section.equipmentUnitId!==unit.id)problems.push(equipmentMeasureProblem(unit,"sectionOwnershipConflict",[...refs,...owners.map(row=>({collection:"equipmentUnits",id:row.id}))]));
   const shape=routingLedGeometry(project,id,geometry);
   if(shape.problems.length||shape.lengthMm===null)problems.push(equipmentMeasureProblem(unit,"measurementGeometryMissing",refs,shape.problems.map(row=>row.code)));
   const checks=[],assumptions=[];
   const nominal=ledSectionLoad({...section,geometry:shape},routingRuleSet(),checks,assumptions);
   const missing=checks.filter(row=>row.status!=="pass").flatMap(row=>row.missing||[]);
   const rated=checks.every(row=>row.status==="pass")&&Number.isFinite(nominal.out.powerW);
   if(!rated)problems.push(equipmentMeasureProblem(unit,"ledRatingMissing",refs,missing));
   result.sections.push({sectionId:id,lengthMm:shape.lengthMm,powerW:rated?nominal.out.powerW:null,nominal:nominal.out,checks,assumptions});
 }
 for(let a=0;a<sections.length;a++)for(let b=a+1;b<sections.length;b++) {
   const first=sections[a],second=sections[b];
   if(first&&second&&first.markId===second.markId&&Math.min(first.end?.alongMm,second.end?.alongMm)>Math.max(first.start?.alongMm,second.start?.alongMm)+.001)problems.push(equipmentMeasureProblem(unit,"sectionOverlap",[{collection:"routingLedSections",id:first.id},{collection:"routingLedSections",id:second.id}]));
 }
 const geometryValid=!problems.some(row=>row.code!=="ledRatingMissing")&&result.sections.length===sections.length&&result.sections.every(row=>Number.isFinite(row.lengthMm));
 result.lengthMm=geometryValid?result.sections.reduce((sum,row)=>sum+row.lengthMm,0):null;
 result.powerW=geometryValid&&result.sections.every(row=>row.powerW!==null)?result.sections.reduce((sum,row)=>sum+row.powerW,0):null;
 return result;
}
