const equipmentTrackObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const equipmentTrackText=value=>typeof value==='string'&&!!value.trim();
function equipmentTrackEvidence(value){return value==null||equipmentTrackObject(value)&&['draft','owner','proposed','selected','verified'].includes(value.status)&&['source','sourceUrl'].every(key=>value[key]==null||typeof value[key]==='string')&&(value.status!=='verified'||equipmentTrackText(value.source));}
export function equipmentTrackRailValid(value){return value==null||equipmentTrackObject(value)&&(value.interface==null||equipmentTrackText(value.interface))&&(value.voltageV==null||Number.isFinite(value.voltageV)&&value.voltageV>0)&&equipmentTrackEvidence(value.evidence);}
export function equipmentTrackMountValid(value){return value==null||equipmentTrackObject(value)&&typeof value.railUnitId==='string'&&/^(0|[1-9][0-9]*)$/.test(value.railUnitId)&&(value.alongMm==null||Number.isFinite(value.alongMm)&&value.alongMm>=0)&&(value.turnDeg==null||Number.isFinite(value.turnDeg))&&equipmentTrackRailValid(value);}
export function equipmentTrackIssue(unitId,code,railId='0',field='trackMount',severity='incomplete') {return {code,key:'equipmentUnits:'+unitId+':'+code,field,messageKey:'equipmentProject.problems.'+code,severity,args:{},refs:[...new Set([String(unitId),String(railId)])].map(id=>({collection:'equipmentUnits',id}))};}
export function equipmentTrackReferenceProblems(project){
 const units=Array.isArray(project.equipmentUnits)?project.equipmentUnits:[],out=[];
 for(const unit of units){
  if(unit?.trackRail!=null&&(unit.kind!=='linearMaterial'||unit.measurement?.lengthSource?.kind!=='railPath'))out.push(equipmentTrackIssue(unit.id,'trackRailShape',unit.id,'trackRail','error'));
  if(unit?.trackMount==null)continue;
  const rail=units.find(row=>row.id===unit.trackMount.railUnitId);
  if(!rail||rail===unit||rail.kind!=='linearMaterial'||rail.measurement?.lengthSource?.kind!=='railPath'||unit.kind!=='device')out.push(equipmentTrackIssue(unit.id,'trackRailMissing',unit.trackMount.railUnitId,'trackMount.railUnitId','error'));
 }
 return out;
}
