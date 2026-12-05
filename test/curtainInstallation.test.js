import test from "node:test";
import assert from "node:assert/strict";
import * as c from "../src/curtainGeometry.js";
import {clearanceMaterialOverlap} from "../src/clearanceGeometry.js";
import {mountingBody,mountingFrame} from "../src/mountingGeometry.js";
import * as m from "../src/model.js";
import { volumeSheerPlaces } from "../src/volume/sun.js";
const row=(patch={})=>({id:"1",label:"Row",offsetMm:0,fabricDropMm:2400,fabricThicknessMm:5,stackStartMm:250,stackEndMm:250,stackProjectionMm:150,source:"measured",...patch});
const base=()=>({pointsMm:[{x:0,y:500},{x:4000,y:500}],topMm:2700,curtainSide:"left",installation:{span:{kind:"drawn"},motorSide:"end"},rows:[row()]});
test("motor and connection end do not depend on fabric opening direction",()=>{
 const a=c.resolveCurtainGeometry(base(),1),b=c.resolveCurtainGeometry({...base(),curtainSide:"right"},1);
 assert.deepEqual(a.motorPoints,b.motorPoints);assert.deepEqual(a.motorPoints,[{x:4000,y:500,z:2700}]);
 assert.ok(a.rows[0].bodies[0].frame.origin.x<500);assert.ok(b.rows[0].bodies[0].frame.origin.x>3500);
});
test("wall-to-wall uses inner faces with 50 mm setbacks and ignores wall endpoint order",()=>{
 const walls=[{id:"1",aMm:{x:0,y:0},bMm:{x:0,y:3000},thicknessMm:200},{id:"2",aMm:{x:4000,y:0},bMm:{x:4000,y:3000},thicknessMm:200}];
 const context={...base(),walls,installation:{span:{kind:"betweenWalls",start:{wallId:"1",face:"inside",setbackMm:50},end:{wallId:"2",face:"inside",setbackMm:50}},motorSide:"end"}};
 const a=c.resolveCurtainGeometry(context,0);
 assert.equal(a.lengthMm,3700);assert.deepEqual(a.pointsMm,[{x:150,y:500},{x:3850,y:500}]);
 const reversed=c.resolveCurtainGeometry({...context,walls:walls.map(w=>({...w,aMm:w.bMm,bMm:w.aMm}))},0);
 assert.deepEqual(reversed.pointsMm,a.pointsMm);assert.deepEqual(reversed.motorPoints,a.motorPoints);
});
test("separate rows and measured packets block service only in the actual position",()=>{
 const context={...base(),rows:[row(),row({id:"2",offsetMm:200,stackStartMm:400})]};
 const closed=c.resolveCurtainGeometry(context,0),open=c.resolveCurtainGeometry(context,1);
 assert.equal(closed.rows.length,2);assert.equal(open.rows[1].bodies[0].sizeMm.x,400);
 const service=mountingBody(mountingFrame({x:2000,y:500,z:1000}),{x:200,y:100,z:200});
 assert.equal(closed.rows.flatMap(r=>r.bodies).some(b=>clearanceMaterialOverlap(service,b)),true);
 assert.equal(open.rows.flatMap(r=>r.bodies).some(b=>clearanceMaterialOverlap(service,b)),false);
});
test("unknown packet never becomes a measured 20 percent or a clear access result",()=>{
 const g=c.resolveCurtainGeometry({...base(),rows:[row({stackStartMm:null})]},1);
 assert.equal(g.completeness,"partial");assert.ok(g.issues.some(i=>i.code==="curtainStackUnknown"));assert.equal(g.rows[0].bodies.length,0);
});
test("карниз по установке — штора, даже когда стоит между стенами, а не на стене",()=>{
 const installed={markId:"67",mode:"room",frame:{at:{x:2000,y:500},widthMm:4000},repeat:{parts:[{name:"fold",x:-0.5,width:1,clear:"sheer"}]},curtainGeometry:()=>base()};
 const plain={markId:"70",mode:"room",repeat:{parts:[{name:"rail",x:-0.5,width:1}]}};
 assert.deepEqual(volumeSheerPlaces([installed,plain]).map(p=>p.markId),["67"]);
});

test("curtain installation and rows are explicit edits; old project gains no fields on read",()=>{
 const a=m.addScheme(m.createProject(),{name:"Floor",width:1000,height:1000});
 const b=m.addMark(a.project,{schemeId:a.scheme.id,typeId:a.project.markTypes.find(t=>t.code==="КШ").id,kind:"line",points:[{x:0.1,y:0.1},{x:0.8,y:0.1}]});
 const before=JSON.stringify(b.project);m.effectiveCurtainGeometry(b.project,{kind:"mark",id:b.mark.id},1);assert.equal(JSON.stringify(b.project),before);
 const r=m.setCurtainInstallation(b.project,{kind:"mark",id:b.mark.id},{installation:base().installation,rows:[row({id:undefined})]});
 assert.equal(r.changed,true);assert.equal(r.project.curtainRows.length,1);assert.equal(r.project.marks.find(x=>x.id===b.mark.id).curtainInstallation.motorSide,"end");
});
