import {addMark,addSchemeObject,addWall,addOpening,setEntityMounting,setOpeningSections,setObjectClearance,setCurtainInstallation} from "../../src/model.js";
const connection=()=>({reference:"floor",position:{xMm:100,yMm:200,zMm:700},source:"manual"});
const volume=kind=>({kind,shape:"box",frame:{origin:{x:0,y:0,z:0},turnDeg:0},sizeMm:{x:100,y:100,z:100},source:"measured"});
const section=()=>({label:"Leaf",bounds:{u0:0,u1:1,v0:0,v1:1},operation:"turn",hinge:"start",swing:"left",source:"manual"});
const curtain=()=>({label:"Fabric",offsetMm:0,fabricDropMm:2000,fabricThicknessMm:5,stackStartMm:200,stackEndMm:200,stackProjectionMm:100,source:"measured"});
function object(project,scene) {return addSchemeObject(project,{schemeId:scene.schemeId,catalogKey:"table",atMm:{x:2000,y:3000},widthMm:1000,depthMm:600,heightMm:700,heightAboveFloorMm:0});}
export function mountingIdDoor(project,scene,kind) {
 let r;
 if(kind==="mountingConnections"){
  const a=addMark(project,{schemeId:scene.schemeId,typeId:project.markTypes.find(t=>t.code==="Р").id,points:[{x:0.2,y:0.3}]});
  r=setEntityMounting(a.project,{kind:"mark",id:a.mark.id},{connectionPoints:[connection()]});
 }else if(kind==="openingSections"){
  const w=addWall(project,{schemeId:scene.schemeId,aMm:{x:0,y:10000},bMm:{x:5000,y:10000},thicknessMm:200});
  const a=addOpening(w.project,{wallId:w.wall.id,kind:"window",atMm:1000,widthMm:1000,heightMm:1500,heightAboveFloorMm:800});
  r=setOpeningSections(a.project,a.opening.id,[section()]);
 }else{
  const a=object(project,scene);
  if(kind==="curtainRows")r=setCurtainInstallation(a.project,{kind:"object",id:a.schemeObject.id},{installation:{span:{kind:"drawn"},motorSide:"end"},rows:[curtain()]});
  else r=setObjectClearance(a.project,a.schemeObject.id,kind==="objectVolumes"?{volumes:[volume("solid")]}:{mountSections:[{label:"Socket section",surface:"front",freeVolumeIds:[],serviceVolumeIds:[]}]});
 }
 if(r.problems.length)throw Error(JSON.stringify(r.problems));
 return {project:r.project,id:r.project[kind].at(-1).id};
}
export function mountingIdDrop(project,id,scene,kind) {
 const row=project[kind].find(r=>r.id===id);
 if(kind==="mountingConnections")return setEntityMounting(project,{kind:row.markId?"mark":"object",id:row.markId||row.objectId},{connectionPoints:[]}).project;
 if(kind==="openingSections")return setOpeningSections(project,row.openingId,null).project;
 if(kind==="curtainRows")return setCurtainInstallation(project,{kind:row.markId?"mark":"object",id:row.markId||row.objectId},{installation:null,rows:[]}).project;
 return setObjectClearance(project,row.objectId,kind==="objectVolumes"?{volumes:[]}:{mountSections:[]}).project;
}
export function mountingRichIds(project,scene,markId) {
 let r=setEntityMounting(project,{kind:"mark",id:markId},{connectionPoints:[connection()]});project=r.project;
 r=setEntityMounting(project,{kind:"object",id:scene.objectId},{connectionPoints:[connection()]});project=r.project;
 r=setOpeningSections(project,scene.openingId,[section()]);project=r.project;
 r=setObjectClearance(project,scene.objectId,{volumes:[volume("free"),volume("service")]});project=r.project;
 const [free,service]=project.objectVolumes.filter(v=>v.objectId===scene.objectId);
 r=setObjectClearance(project,scene.objectId,{mountSections:[{label:"Accessible",surface:"front",freeVolumeIds:[free.id],serviceVolumeIds:[service.id]}]});project=r.project;
 const extra=addMark(project,{schemeId:scene.schemeId,typeId:project.markTypes.find(t=>t.code==="КШ").id,points:[{x:0.3,y:0.4}]});project=extra.project;
 for(const target of [{kind:"mark",id:extra.mark.id},{kind:"object",id:scene.objectId}]){
  r=setCurtainInstallation(project,target,{installation:{span:{kind:"drawn"},motorSide:"end"},rows:[curtain()]});project=r.project;
 }
 return project;
}
