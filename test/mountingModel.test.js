import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {routingEndpointFromMark,routingPointWorld} from "../src/routing/geometry.js";
function fixture(){
 const added=m.addScheme(m.createProject({name:"Mounting QA"}),{name:"Floor",imageId:"p",width:1000,height:1000});
 let p=m.setPlanScale(added.project,added.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,added.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const a=m.addMark(p,{schemeId:added.scheme.id,typeId:p.markTypes.find(t=>t.code==="Р").id,kind:"point",points:[{x:0.2,y:0.3}]});
 p=m.setMarkDimensions(a.project,a.mark.id,{length:400,width:800,depth:100,heightAboveFloor:null}).project;
 return {p,id:a.mark.id,sid:added.scheme.id};
}
const mount=()=>({host:{kind:"free"},orientation:"upright",position:{},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual"});
test("host reference uses the chosen ceiling surface, not the floor origin",()=>{
 const {p,id,sid}=fixture();const q=m.setEntityCeiling(p,{kind:"scheme",id:sid},{finished:{heightMm:2700},structural:{heightMm:3000},source:"measured"}).project;
 for(const [part,z] of [["finished",2700],["structural",3000]]){
  const r=m.setEntityMounting(q,{kind:"mark",id},{mounting:{...mount(),host:{kind:"ceiling",id:sid,part},orientation:"flat",elevation:{reference:"host",anchor:"mount",offsetMm:0}}});
  assert.equal(r.changed,true);const g=m.effectiveMarkGeometry(r.project,m.findMark(r.project,id));assert.equal(g.topMm,z);assert.equal(g.centerMm,z-50);
 }
});
test("left and right mounting faces follow the existing drawing wall sides",()=>{
 const {p,id,sid}=fixture();const w=m.addWall(p,{schemeId:sid,aMm:{x:0,y:2000},bMm:{x:5000,y:2000},thicknessMm:200});
 for(const [face,y] of [["left",1880],["right",2120]]){
  const q=m.setEntityMounting(w.project,{kind:"mark",id},{mounting:{...mount(),host:{kind:"wall",id:w.wall.id,face},position:{alongMm:2000,normalMm:20}}}).project;
  assert.equal(m.effectiveMarkGeometry(q,m.findMark(q,id)).pointMm.y,y);
  assert.equal(m.markWallSideOn(q,m.findMark(q,id),w.wall.id),face);
 }
});
test("shared effective geometry preserves legacy project; explicit save is atomic and versioned",()=>{
 const {p,id}=fixture(),before=JSON.stringify(p);
 m.effectiveMarkGeometry(p,m.findMark(p,id));assert.equal(JSON.stringify(p),before);assert.equal(m.projectFormatVersion(p),9);
 const r=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{label:"Hidden entry",reference:"floor",position:{xMm:2000,yMm:3000,zMm:700},source:"manual"}]});
 assert.equal(r.changed,true);assert.equal(m.projectFormatVersion(r.project),15);
 const g=m.effectiveMarkGeometry(r.project,m.findMark(r.project,id));
 assert.equal(g.centerMm,1000);assert.equal(g.connectionPoints[0].pointMm.z,700);
 assert.deepEqual(m.findMark(r.project,id).points,m.findMark(p,id).points);
 assert.equal(JSON.stringify(p),before);assert.equal(r.project.mountingConnections.length,1);
});
test("invalid/stale mounting edits do not consume identifiers or mutate the project",()=>{
 const {p,id}=fixture(),before=JSON.stringify(p);
 for(const patch of [{mounting:{...mount(),elevation:{reference:"floor",anchor:"bottom",offsetMm:"600"}}},{mounting:{...mount(),host:{kind:"wall",id:"999"}}}]){
 const r=m.setEntityMounting(p,{kind:"mark",id},patch);assert.equal(r.project,p);assert.equal(r.changed,false);assert.ok(r.problems.length);
 }
 const r=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount()},{expectedStamp:"old"});
 assert.equal(r.changed,false);assert.ok(r.problems.some(i=>i.code==="mountingStale"));assert.equal(JSON.stringify(p),before);
});
test("linked body is owned by object, its previous mark mounting cannot override it",()=>{
 const {p,id,sid}=fixture();
 const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"tv",shape:"rect",atMm:{x:4000,y:1000},widthMm:1000,depthMm:100,heightMm:800,heightAboveFloorMm:600,turnDeg:90});
 let q=m.setMarkObject(a.project,id,a.schemeObject.id).project;
 q={...q,marks:q.marks.map(x=>x.id===id?{...x,mounting:{...mount(),elevation:{reference:"floor",anchor:"center",offsetMm:50}}}:x)};
 const g=m.effectiveMarkGeometry(q,m.findMark(q,id));
 assert.deepEqual(g.owner,{kind:"object",id:a.schemeObject.id});assert.equal(g.centerMm,1000);assert.deepEqual(g.pointMm,{x:4000,y:1000});
 const r=m.setEntityMounting(q,{kind:"mark",id},{mounting:mount()});
 assert.equal(r.changed,false);assert.ok(r.problems.some(i=>i.code==="mountingOwner"));
});
test("mounted object cycles are rejected and missing hosts stay diagnosable",()=>{
 const {p,sid}=fixture();
 const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"table",shape:"rect",atMm:{x:1000,y:1000},widthMm:1000,depthMm:1000,heightMm:800});
 const q={...a.project,objectMountSections:[{id:"1",objectId:a.schemeObject.id,label:"Section",surface:"top",freeVolumeIds:[],serviceVolumeIds:[]}]};
 const r=m.setEntityMounting(q,{kind:"object",id:a.schemeObject.id},{mounting:{...mount(),host:{kind:"objectSection",id:a.schemeObject.id,sectionId:"1"}}});
 assert.equal(r.changed,false);assert.ok(r.problems.some(i=>i.code==="mountingCycle"));
});
test("typed connection references remap without changing independent body/floor coordinates",()=>{
 const {p,id}=fixture();
 const r=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{reference:"body",position:{xMm:10,yMm:0,zMm:0},source:"manual"}]});
 const conn=r.project.mountingConnections[0];
 const q=m.idsReplace(r.project,new Map([["marks",new Map([[id,"99"]])],["mountingConnections",new Map([[conn.id,"88"]])]])).project;
 assert.equal(q.mountingConnections[0].markId,"99");assert.equal(q.mountingConnections[0].id,"88");assert.equal(q.mountingConnections[0].position.xMm,10);
});
test("explicit ceiling is known without legacy wall height and never changes routing floor datums",()=>{
 const {p,sid}=fixture(),datums=[{schemeId:sid,baseMm:0,slabMm:200}];
 const q={...p,routingSettings:{floorDatums:datums}};
 const r=m.setEntityCeiling(q,{kind:"scheme",id:sid},{finished:{heightMm:2700},structural:{heightMm:3000},source:"measured"});
 assert.equal(r.changed,true);assert.equal(m.effectiveCeilingSurfaces(r.project,sid,{x:2000,y:3000}).dropMm,300);
 assert.deepEqual(r.project.routingSettings.floorDatums,datums);
});
test("renumbering typed owners and cable inputs does not stale unchanged physical geometry",()=>{
 const {p,id}=fixture();const r=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{reference:"body",position:{xMm:0,yMm:0,zMm:0},source:"manual"}]});
 const cp=r.project.mountingConnections[0],endpoint=routingEndpointFromMark(r.project,id,null,{connectionPointId:cp.id});
 const withNode={...r.project,routingNodes:[{id:"1",label:"Entry",kind:"device",...endpoint,ports:[]}]};
 const remapped=m.idsReplace(withNode,{marks:{[id]:"71"},mountingConnections:{[cp.id]:"81"}}).project;
 assert.equal(routingPointWorld(remapped,remapped.routingNodes[0]).problems.some(i=>i.code==="hostStale"),false);
});

test("connection host snapshots become stale after body or entry changes without moving node",()=>{
 const {p,id}=fixture();
 const r=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{reference:"floor",position:{xMm:2000,yMm:3000,zMm:700},source:"manual"}]});
 const conn=r.project.mountingConnections[0],host=routingEndpointFromMark(r.project,id,null,{connectionPointId:conn.id});
 assert.equal(host.position.offsetMm,700);
 const node={id:"1",...host},before=JSON.stringify(node);
 const next=m.setEntityMounting(r.project,{kind:"mark",id},{mounting:{...mount(),elevation:{reference:"floor",anchor:"bottom",offsetMm:900}}}).project;
 const g=routingPointWorld(next,node);
 assert.ok(g.problems.some(x=>x.code==="hostStale"));assert.equal(JSON.stringify(node),before);assert.equal(g.xyzMm.z,700);
});
