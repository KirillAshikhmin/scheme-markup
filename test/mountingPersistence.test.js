import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";
import {mergeProjects} from "../src/merge.js";
import {viewLinkStrip} from "../src/viewLink.js";
import {mountingRichIds} from "./helpers/mountingIds.js";
function fixture(){
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 const w=m.addWall(a.project,{schemeId:a.scheme.id,aMm:{x:0,y:0},bMm:{x:5000,y:0},thicknessMm:200});
 const o=m.addOpening(w.project,{wallId:w.wall.id,kind:"window",atMm:1000,widthMm:1000,heightMm:1500,heightAboveFloorMm:800});
 const b=m.addSchemeObject(o.project,{schemeId:a.scheme.id,catalogKey:"table",atMm:{x:1000,y:1000},widthMm:1000,depthMm:600,heightMm:800});
 const t=m.addMark(b.project,{schemeId:a.scheme.id,typeId:b.project.markTypes.find(x=>x.code==="Р").id,points:[{x:0.1,y:0.1}]});
 return {project:mountingRichIds(t.project,{schemeId:a.scheme.id,openingId:o.opening.id,objectId:b.schemeObject.id},t.mark.id),markId:t.mark.id,objectId:b.schemeObject.id,openingId:o.opening.id};
}
const kinds=["mountingConnections","openingSections","objectVolumes","objectMountSections","curtainRows"];
test("native ZIP retains mounting data, ownership and accepted choices; reading legacy creates no collections",async()=>{
 const {project}=fixture(),before=JSON.stringify(project);
 const opened=(await unpackProject(await packProject(project,new Map()))).project;
 for(const kind of kinds)assert.deepEqual(opened[kind],project[kind]);
 assert.equal(opened.formatVersion,15);assert.equal(JSON.stringify(project),before);
 const old=m.createProject();const legacy=(await unpackProject(await packProject(old,new Map()))).project;
 for(const kind of kinds)assert.equal(Object.hasOwn(legacy,kind),false);
});
test("public physical projection keeps effective geometry but excludes private notes and unknown nested fields",()=>{
 const f=fixture(),p=f.project;
 p.marks[0].mounting={host:{kind:"free",secret:"PRIVATE"},orientation:"upright",position:{xMm:100,yMm:200},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual",note:"PRIVATE",secret:"PRIVATE"};
 p.schemes[0].ceiling={finished:{heightMm:2700,document:"PRIVATE"},structural:{heightMm:3000},source:"measured",note:"PRIVATE"};
 for(const kind of kinds)for(const row of p[kind]){row.privateNote="PRIVATE";row.document="PRIVATE";}
 p.objectVolumes[0].frame.secret="PRIVATE";
 const result=viewLinkStrip(p);
 assert.equal(JSON.stringify(result).includes("PRIVATE"),false);
 assert.equal(result.marks[0].mounting.elevation.offsetMm,600);
 assert.equal(result.schemes[0].ceiling.finished.heightMm,2700);
 for(const kind of kinds)assert.equal(result[kind].length,p[kind].length);
});
test("mounting section refs and shared routing entries remap once through a chained map",()=>{
 const {project,markId,objectId,openingId}=fixture();
 const section=project.openingSections[0].id,volume=project.objectVolumes[0].id,mountSection=project.objectMountSections[0].id,connection=project.mountingConnections[0].id;
 const q={...project,marks:project.marks.map(x=>x.id===markId?{...x,mounting:{host:{kind:"opening",id:openingId,part:"sash",sectionId:section},orientation:"upright",position:{},elevation:{reference:"floor",anchor:"center",offsetMm:2000},source:"manual"},device:{...x.device,doorId:openingId,sectionId:section}}:x),
 routingNodes:[{id:"1",host:{markId,connectionPointId:connection},ports:[{id:"1",connectionPointId:connection}]}]};
 const r=m.idsReplace(q,{openings:{[openingId]:"71"},openingSections:{[section]:"72","72":"73"},schemeObjects:{[objectId]:"81"},objectVolumes:{[volume]:"82"},objectMountSections:{[mountSection]:"83"},mountingConnections:{[connection]:"91"}}).project;
 assert.equal(r.marks[0].mounting.host.id,"71");assert.equal(r.marks[0].mounting.host.sectionId,"72");assert.equal(r.marks[0].device.sectionId,"72");
 assert.equal(r.objectMountSections[0].freeVolumeIds[0],"82");assert.equal(r.objectVolumes[0].objectId,"81");
 assert.equal(r.routingNodes[0].host.connectionPointId,"91");assert.equal(r.routingNodes[0].ports[0].connectionPointId,"91");
});
test("independent identical connection additions remain separate in merge with original owner refs",()=>{
 const f=fixture(),base=f.project;
 const side=key=>({...base,mountingConnections:[...base.mountingConnections,{id:"999",key,markId:f.markId,reference:"floor",position:{xMm:20,yMm:30,zMm:700},source:"manual"}]});
 const result=mergeProjects(side("ours"),side("theirs"),base).project;
 const found=result.mountingConnections.filter(r=>["ours","theirs"].includes(r.key));
 assert.equal(found.length,2);assert.notEqual(found[0].id,found[1].id);assert.ok(found.every(r=>r.markId===f.markId));
});
