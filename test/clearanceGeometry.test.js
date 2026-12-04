import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../src/clearanceGeometry.js";
import {mountingBody,mountingFrame} from "../src/mountingGeometry.js";
import * as m from "../src/model.js";
import {projectChecks} from "../src/projectChecks.js";
const box=(x,y,z,w,d,h,turn=0)=>mountingBody(mountingFrame({x,y,z},turn),{x:w,y:d,z:h});
test("physical socket body intersects only the measured tabletop, not entire desk height",()=>{
 const top=box(0,0,740,1200,600,40);
 for(const z of [300,1000])assert.equal(c.clearanceMaterialOverlap(box(0,0,z,80,40,80),top,[]),false);
 assert.equal(c.clearanceMaterialOverlap(box(0,0,740,80,40,80),top,[]),true);
 assert.equal(c.clearanceMaterialOverlap(box(0,0,790,80,40,80),top,[]),true,"centre outside still has body penetration");
});
test("free volume removes only its own material, not another object occupying that niche",()=>{
 const cabinet=box(0,0,1000,1000,600,2000),free=box(0,0,1000,800,400,1600),socket=box(0,0,1000,80,40,80);
 assert.equal(c.clearanceMaterialOverlap(socket,cabinet,[free]),false);
 assert.equal(c.clearanceMaterialOverlap(socket,box(0,0,1000,200,100,200),[]),true);
 const crossing=box(390,0,1000,100,40,80);
 assert.equal(c.clearanceMaterialOverlap(crossing,cabinet,[free]),true,"partial cut cannot remove remaining material");
});
test("rotated geometry rejects AABB-only overlap and touching is not penetration",()=>{
 const a=box(0,0,100,1000,40,100,45),b=box(-100,100,100,1000,40,100,45);
 assert.equal(c.clearanceMaterialOverlap(a,b,[]),false);
 assert.equal(c.clearanceMaterialOverlap(box(0,0,50,100,100,100),box(100,0,50,100,100,100),[]),false);
 assert.equal(c.clearanceMaterialOverlap(box(0,0,50,100,100,100),box(99,0,50,100,100,100),[]),true);
});
test("prism uses its polygon instead of rectangular bounds and validates non-convex inputs explicitly",()=>{
 const row={id:"1",kind:"solid",shape:"prism",frame:{origin:{x:0,y:0,z:0},turnDeg:0},polygonMm:[{x:0,y:0},{x:1000,y:0},{x:0,y:1000}],zRangeMm:{bottom:0,top:1000},source:"measured"};
 const g=c.clearanceVolume(row,mountingFrame({x:0,y:0,z:0}));
 assert.equal(c.clearanceMaterialOverlap(box(900,900,500,40,40,40),g,[]),false);
 assert.equal(c.clearanceMaterialOverlap(box(100,100,500,40,40,40),g,[]),true);
 assert.equal(c.clearanceVolumeValid({...row,zRangeMm:{bottom:100,top:0}}),false);
});
test("deskSet without measured parts reports incompleteness rather than solid false collision",()=>{
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 let p=m.setPlanScale(a.project,a.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,a.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const d=m.addSchemeObject(p,{schemeId:a.scheme.id,catalogKey:"deskSet",atMm:{x:5000,y:5000},widthMm:1200,depthMm:1000,heightMm:1200,heightAboveFloorMm:0});
 const mark=m.addMark(d.project,{schemeId:a.scheme.id,typeId:p.markTypes.find(t=>t.code==="Р").id,points:[{x:0.5,y:0.5}]});
 p=m.setMarkDimensions(mark.project,mark.mark.id,{length:80,width:80,depth:40,heightAboveFloor:1000}).project;
 const before=JSON.stringify(p),issues=projectChecks(p);
 assert.equal(issues.filter(i=>i.code==="checkFurnitureOverlap").length,0);
 assert.ok(issues.some(i=>i.code==="checkFurnitureGeometry"));
 assert.equal(JSON.stringify(p),before);
 const row={kind:"solid",shape:"box",frame:{origin:{x:0,y:0,z:140},turnDeg:0},sizeMm:{x:1200,y:600,z:40},source:"measured"};
 const r=m.setObjectClearance(p,d.schemeObject.id,{volumes:[row],mountSections:[]});
 assert.equal(r.changed,true);
 assert.equal(projectChecks(r.project).filter(i=>i.code==="checkFurnitureGeometry"||i.code==="checkFurnitureOverlap").length,0);
 const moved=m.setMarkDimensions(r.project,mark.mark.id,{heightAboveFloor:740}).project;
 assert.equal(projectChecks(moved).filter(i=>i.code==="checkFurnitureOverlap").length,1);
});

test("a new free volume and mounting section save atomically without borrowing an existing ID",()=>{
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 const b=m.addSchemeObject(a.project,{schemeId:a.scheme.id,catalogKey:"table",atMm:{x:0,y:0},widthMm:1000,depthMm:600,heightMm:800});
 const row={id:"draft:1",kind:"free",shape:"box",frame:{origin:{x:0,y:0,z:0},turnDeg:0},sizeMm:{x:100,y:100,z:100},source:"manual"};
 const r=m.setObjectClearance(b.project,b.schemeObject.id,{volumes:[row],mountSections:[{label:"Socket",surface:"front",freeVolumeIds:["draft:1"],serviceVolumeIds:[]}]});
 assert.equal(r.changed,true);assert.match(r.project.objectVolumes[0].id,/^[1-9][0-9]*$/);
 assert.equal(r.project.objectMountSections[0].freeVolumeIds[0],r.project.objectVolumes[0].id);
 assert.equal(JSON.stringify(r.project).includes("draft:1"),false);
});
