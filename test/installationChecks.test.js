import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {projectChecks} from "../src/projectChecks.js";
test("an explicitly selected furniture section reports unavailable service access",()=>{
 const f=scene();let p=m.setObjectClearance(f.p,f.oid,{volumes:[{id:"draft:1",kind:"free",shape:"box",frame:{origin:{x:0,y:0,z:0},turnDeg:0},sizeMm:{x:1000,y:600,z:2000},source:"measured"}],mountSections:[{label:"Socket section",surface:"front",freeVolumeIds:["draft:1"],serviceVolumeIds:[],access:{status:"inaccessible",location:"Closed panel"}}]}).project;
 const a=m.addMark(p,{schemeId:f.sid,typeId:p.markTypes.find(t=>t.code==="Р").id,points:[{x:.3,y:.3}]});p=m.setMarkDimensions(a.project,a.mark.id,{length:80,width:80,depth:40,heightAboveFloor:1000}).project;
 p=m.setEntityMounting(p,{kind:"mark",id:a.mark.id},{mounting:{host:{kind:"objectSection",id:f.oid,sectionId:p.objectMountSections[0].id},orientation:"upright",position:{alongMm:0,normalMm:-40},elevation:{reference:"host",anchor:"center",offsetMm:0},source:"manual"}}).project;
 assert.ok(projectChecks(p).some(i=>i.code==="checkMountSectionAccess"&&i.ref===a.mark.id));
 assert.ok(Math.abs(m.effectiveMarkGeometry(p,m.findMark(p,a.mark.id)).pointMm.y-3260)<1e-6);
 const bad={...p,objectMountSections:p.objectMountSections.map(s=>({...s,surface:"inside"}))};
 assert.ok(m.validate(bad).some(i=>i.code==="objectMountSectionInvalid"));
});

function scene(){
 const s=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});let p=m.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;p=m.setPlanOrigin(p,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const o=m.addSchemeObject(p,{schemeId:s.scheme.id,catalogKey:"table",atMm:{x:3000,y:3000},widthMm:1000,depthMm:600,heightMm:2000,heightAboveFloorMm:0});
 return {p:o.project,sid:s.scheme.id,oid:o.schemeObject.id};
}
test("lost host and controlled section are diagnosed without rewriting imported choices",()=>{
 const f=scene();const a=m.addMark(f.p,{schemeId:f.sid,typeId:f.p.markTypes.find(t=>t.code==="Р").id,points:[{x:.3,y:.3}]});
 const p={...a.project,marks:a.project.marks.map(x=>({...x,mounting:{host:{kind:"wall",id:"999"},orientation:"upright",position:{},elevation:{reference:"floor",anchor:"center",offsetMm:900},source:"manual"},device:{...x.device,doorId:"999",sectionId:"999"}}))};
 const before=JSON.stringify(p),issues=m.validate(p);
 assert.ok(issues.some(i=>i.code==="mountingMarkInvalid"));assert.ok(issues.some(i=>i.code==="sensorSectionInvalid"));
 assert.equal(JSON.stringify(p),before);
});
test("expanded checks detect blocked service volume and retain stable owner-volume key",()=>{
 const f=scene();let p=m.setObjectClearance(f.p,f.oid,{volumes:[{kind:"service",shape:"box",frame:{origin:{x:0,y:-800,z:0},turnDeg:0},sizeMm:{x:1000,y:1000,z:2000},source:"measured"}],mountSections:[]}).project;
 const b=m.addSchemeObject(p,{schemeId:f.sid,catalogKey:"table",atMm:{x:3000,y:2000},widthMm:500,depthMm:500,heightMm:700,heightAboveFloorMm:0});p=b.project;
 const before=JSON.stringify(p),issues=projectChecks(p),issue=issues.find(i=>i.code==="checkServiceAccess");
 assert.ok(issue);assert.equal(issue.ref,f.oid);assert.equal(issue.key,"checkServiceAccess:"+f.oid+"#"+p.objectVolumes[0].id);
 const q=m.idsReplace(p,{schemeObjects:{[f.oid]:"71"},objectVolumes:{[p.objectVolumes[0].id]:"81"}}).project;
 assert.equal(projectChecks(q).find(i=>i.code==="checkServiceAccess").key,"checkServiceAccess:71#81");assert.equal(JSON.stringify(p),before);
});
