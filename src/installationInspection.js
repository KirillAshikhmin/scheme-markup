import {inspectClearance} from "./clearanceInspection.js";
import {effectiveObjectGeometry,effectiveMarkGeometry,effectiveMarkBodies,effectiveCurtainGeometry,objectClearanceGeometry,schemeObjectKeyOf,
 findType,markPlace,wallHeightOf,mountingOwnerOf,electricalMarkIsPhysical} from "./model.js";
import {mountingBody,mountingFrame} from "./mountingGeometry.js";
function installationWallObstacle(project,wall) {
 const dx=wall.bMm.x-wall.aMm.x,dy=wall.bMm.y-wall.aMm.y,length=Math.hypot(dx,dy);
 const height=wall.heightMm??wallHeightOf(project,wall);
 const turn=Math.atan2(dy,dx)*180/Math.PI;
 const centre={x:(wall.aMm.x+wall.bMm.x)/2,y:(wall.aMm.y+wall.bMm.y)/2};
 const body=Number.isFinite(height)&&height>0?mountingBody(mountingFrame({...centre,z:height/2},turn),{x:length,y:wall.thicknessMm,z:height}):null;
 const free=(project.openings||[]).filter(o=>o.wallId===wall.id).map(o=>mountingBody(mountingFrame({
  x:wall.aMm.x+dx/length*(o.atMm+o.widthMm/2),y:wall.aMm.y+dy/length*(o.atMm+o.widthMm/2),z:o.heightAboveFloorMm+o.heightMm/2},turn),
  {x:o.widthMm,y:wall.thicknessMm+2,z:o.heightMm})).filter(Boolean);
 return {id:wall.id,collection:"walls",solids:body?[body]:[],free,completeness:body?"known":"unknown",bounds:body?.bounds};
}
export function objectAccessReport(project,objectId,kind="service",options={}) {
 const object=(project.schemeObjects||[]).find(o=>o.id===objectId);
 if(!object)return {status:"unknown",refs:[],modes:[]};
 const own=objectClearanceGeometry(project,object);
 const required=own.volumes.filter(v=>v.kind===kind&&(!options.volumeIds||options.volumeIds.includes(v.id)));
 const fixed=[],curtains=[];
 for(const other of (project.schemeObjects||[]).filter(o=>o.schemeId===object.schemeId&&o.id!==objectId)){
  const profile=objectClearanceGeometry(project,other);
  const base={id:other.id,collection:"schemeObjects",...profile,bounds:profile.geometry.body?.bounds};
  if(other.curtainInstallation||/curtain/i.test(schemeObjectKeyOf(project,other)))curtains.push({target:{kind:"object",id:other.id},base});
  else fixed.push(base);
 }
 for(const mark of (project.marks||[]).filter(m=>m.schemeId===object.schemeId&&m.kind!=="comment"&&electricalMarkIsPhysical(project,m)&&!markPlace(project,m).object)){
  const geometry=effectiveMarkGeometry(project,mark);
  const solids=effectiveMarkBodies(project,mark);
  const base={id:mark.id,collection:"marks",solids,free:[],completeness:solids.length?geometry.completeness:"unknown",bounds:mark.kind==="line"?null:geometry.body?.bounds};
  if(mark.curtainInstallation||findType(project,mark.typeId)?.code==="КШ")curtains.push({target:{kind:"mark",id:mark.id},base});
  else fixed.push(base);
 }
 for(const wall of (project.walls||[]).filter(w=>w.schemeId===object.schemeId&&w.thicknessMm>0&&w.heightMm!==0))fixed.push(installationWallObstacle(project,wall));
 const modes=[0,1].map(openShare=>{
  const obstacles=[...fixed,...curtains.map(({target,base})=>{
   const curtain=effectiveCurtainGeometry(project,target,openShare);
   return {...base,solids:curtain.rows.flatMap(r=>r.bodies),free:[],completeness:curtain.completeness,
    bounds:curtain.completeness==="known"?base.bounds:base.bounds?{min:{...base.bounds.min,z:-Infinity},max:{...base.bounds.max,z:Infinity}}:null};
  })];
  const rows=required.map(v=>({volumeId:v.id,...inspectClearance([v.body],obstacles)}));
  return {openShare,rows,status:!rows.length||rows.some(r=>r.status==="unknown")?"unknown":rows.some(r=>r.status==="blocked")?"blocked":"clear"};
 });
 const blocked=modes.some(m=>m.rows.some(r=>r.status==="blocked"));
 const refs=[...new Map(modes.flatMap(m=>m.rows.flatMap(r=>[...r.hits,...r.unknown].map(o=>[o.collection+":"+o.id,{collection:o.collection,id:o.id}])))).values()];
 return {status:blocked?"blocked":modes.some(m=>m.status==="unknown")?"unknown":"clear",refs,modes};
}
export function equipmentBoardClearance(project,board) {
 const unit=(project.equipmentUnits||[]).find(u=>u.id===board.enclosureUnitId);
 const node=(project.routingNodes||[]).find(n=>n.id===unit?.location?.routingNodeId);
 const mark=(project.marks||[]).find(m=>m.id===(unit?.location?.markId||node?.host?.markId));
 const owner=mark?mountingOwnerOf(project,mark):null;
 const objectId=unit?.location?.objectId||(owner?.kind==="object"?owner.id:null);
 return objectId?objectAccessReport(project,objectId):{status:"unknown",refs:[],modes:[]};
}
