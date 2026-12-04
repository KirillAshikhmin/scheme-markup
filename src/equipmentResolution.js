import {equipmentPreparePatch,equipmentProjectStamp} from "./equipmentProject.js";
const equipmentResolutionObject=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
function equipmentResolutionIssue(code,placementId="0") {
 return {code,key:"equipmentResolution:"+placementId+":"+code,messageKey:"equipmentProject.problems."+code,args:{},refs:[{collection:"placements",id:placementId}],severity:"error",field:""};
}
/** Local numeric validation placeholders never change counters or issue persistent identities. */
export function prepareEquipmentResolutionData(project,input,context) {
 const inputStamp=equipmentProjectStamp(project);
 const fail=(code,id)=>({preview:null,patch:null,problems:[equipmentResolutionIssue(code,id)],inputStamp});
 if(!equipmentResolutionObject(input)||!Array.isArray(input.groups)||!input.groups.length||typeof context?.nextId!=="function")return fail("input");
 let draft;try{draft=structuredClone(input);}catch{return fail("input");}
 const seen=new Set(),units=[],functions=[],selections=[],bindings=[],preview=[];
 for(const [index,group]of draft.groups.entries()) {
  if(!equipmentResolutionObject(group)||!Array.isArray(group.placementIds)||!group.placementIds.length)return fail("input");
  const interpretations=["unitId","unit","function","selection"].filter(key=>group[key]!=null);
  if(interpretations.length!==1)return fail("input");
  const interpretation=interpretations[0];
  const placements=[];
  for(const id of group.placementIds) {
   if(typeof id!=="string"||seen.has(id))return fail("input",id);
   seen.add(id);
   const placement=project.placements?.find(row=>row.id===id);
   if(!placement)return fail("referenceMissing",id);
   placements.push(placement);
  }
  if(interpretation!=="unitId"&&(!equipmentResolutionObject(group[interpretation])||Object.hasOwn(group[interpretation],"id")||Object.hasOwn(group[interpretation],"key")))return fail("input");
  if(interpretation==="function"||interpretation==="selection") {
   const kind=interpretation==="function"?"equipmentFunctions":"equipmentSelections";
   const record={...group[interpretation],id:context.nextId(kind),sourcePlacementIds:[...new Set([...(group[interpretation].sourcePlacementIds||[]),...group.placementIds])]};
   (interpretation==="function"?functions:selections).push(record);
   for(const placement of placements)preview.push({placementId:placement.id,markId:placement.markId,equipmentId:placement.equipmentId,bindingRole:interpretation==="function"?"unresolvedFunction":"selection",newRecordIndex:index});
   continue;
  }
  const isNew=interpretation==="unit";
  const owner=isNew?{...group.unit,id:context.nextId("equipmentUnits")}:project.equipmentUnits?.find(row=>row.id===group.unitId);
  if(!owner)return fail("referenceMissing");
  if(isNew)units.push(owner);
  const ownMark=owner.location?.markId||project.routingNodes?.find(node=>node.id===owner.location?.routingNodeId)?.host?.markId;
  for(const placement of placements) {
   if(owner.equipmentId!==placement.equipmentId)return fail("placementModelConflict",placement.id);
   const bindingRole=group.bindingRole??(placement.markId===ownMark?"location":"reference");
   bindings.push({placementId:placement.id,unitId:owner.id,bindingRole,...(group.functionId!=null?{functionId:group.functionId}:{})});
   preview.push({placementId:placement.id,markId:placement.markId,equipmentId:placement.equipmentId,bindingRole,...(isNew?{newUnitIndex:index}:{unitId:owner.id}),...(group.functionId!=null?{functionId:group.functionId}:{})});
  }
 }
 const put={...(units.length?{equipmentUnits:units}:{}),...(functions.length?{equipmentFunctions:functions}:{}),...(selections.length?{equipmentSelections:selections}:{})};
 const materialized={...(Object.keys(put).length?{put}:{}),...(bindings.length?{placementBindings:bindings}:{})};
 const prepared=equipmentPreparePatch(project,materialized,context);
 if(prepared.problems.length)return {preview:null,patch:null,problems:prepared.problems,inputStamp};
 return {preview:{createdUnits:units.length,createdFunctions:functions.length,createdSelections:selections.length,linkedUnits:new Set(bindings.map(row=>row.unitId)).size,placements:preview},patch:draft,problems:[],inputStamp,materialized};
}
