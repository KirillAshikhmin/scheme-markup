import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {drawElevation,elevationSeats} from "../src/render.js";
import {elevationNote} from "../src/panels/elevation.js";
import {elevationCallouts,openingSectionEdges} from "../src/elevationLayout.js";
test("explicit mounting preserves physical centers even when bodies overlap",()=>{
 assert.deepEqual(elevationSeats([{mountingExplicit:true},{mountingExplicit:true}],[2000,2050],[80,80]),[2000,2050]);
 assert.deepEqual(elevationSeats([{},{}],[2000,2050],[80,80]),[1985,2065]);
});
test("crowded elevations explain how to restore readable labels",()=>{
 assert.match(elevationNote({heightKnown:true,heightShownMm:2800,openings:[{}],marks:[],objects:[]},{calloutOverflow:8}),/8.*формат/);
});
test("a cropped wall keeps the original window section geometry",()=>{
 const s=m.addScheme(m.createProject(),{width:1000,height:1000,name:"Floor"});
 let p=m.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const wall=m.addWall(p,{schemeId:s.scheme.id,aMm:{x:1000,y:2000},bMm:{x:6000,y:2000},thicknessMm:200});
 const cross=m.addWall(wall.project,{schemeId:s.scheme.id,aMm:{x:3500,y:2000},bMm:{x:3500,y:5000},thicknessMm:200});
 const op=m.addOpening(cross.project,{wallId:wall.wall.id,kind:"window",atMm:1500,widthMm:2000,heightMm:1500,heightAboveFloorMm:800});
 p=m.setOpeningSections(op.project,op.opening.id,[{bounds:{u0:0,u1:.5,v0:0,v1:1},operation:"fixed",source:"manual"},{bounds:{u0:.5,u1:1,v0:0,v1:1},operation:"fixed",source:"manual"}]).project;
 const corners=m.wallCornersOn(p,wall.wall.id,"right");
 const cut={fromLetter:corners.find(c=>c.atMm===0).letter,toLetter:corners.find(c=>c.atMm===2500).letter};
 const opening=m.wallElevation(p,wall.wall.id,"right",cut).openings[0];
 assert.equal(opening.toMm,2500);
 assert.equal(opening.faceFromMm,1500);assert.equal(opening.faceToMm,3500);
 assert.equal(opening.faceFromMm+(opening.faceToMm-opening.faceFromMm)*.5,2500);
});
test("physical mark silhouettes are clipped to the wall",()=>{
 const sheet={wallId:"w",name:"A",lengthMm:5000,heightShownMm:2800,heightKnown:true,objects:[],openings:[],crossings:[],marks:[{id:"1",label:"P1",shape:"square",color:"#000",fromMm:100,toMm:null,heightMm:1000,sizeMm:{width:1000,height:800,depth:100},view:"socket",placeFrom:"mark"}]};
 const calls=[];const ctx=new Proxy({measureText:s=>({width:String(s).length*6})},{get:(t,k)=>k in t?t[k]:(...args)=>{calls.push({op:String(k),args});},set:(t,k,v)=>(t[k]=v,true)});
 drawElevation(ctx,sheet,{x:0,y:0,width:1000,height:600},{unit:1,views:true});
 assert.ok(calls.some(c=>c.op==="clip"),"the physical body must use a wall clip");
});

test("callouts stay near points while avoiding physical symbols",()=>{
 const items=[{x:200,y:90,width:60,height:14,label:"P1"},{x:200,y:90,width:60,height:14,label:"P2"}];
 const obstacle={x:200,y:90,width:30,height:30};
 const result=elevationCallouts(items,{left:0,right:800,top:0,bottom:400},4,[obstacle]);
 for(const item of result){assert.equal(item.overflow,false);assert.ok(Math.abs(item.x-200)>=49||Math.abs(item.y-90)>=26);assert.ok(Math.hypot(item.x-200,item.y-90)<100);}
});
test("dense captions keep their original anchors and occupy distinct readable boxes",()=>{
 const items=Array.from({length:8},(_,i)=>({x:200,y:90+i*4,width:100,height:14,label:"Point "+i}));
 const result=elevationCallouts(items,{left:0,right:400,top:0,bottom:400},4);
 assert.equal(result.length,8);
 for(let i=0;i<result.length;i++){
  const a=result[i];assert.equal(a.anchor.x,items[i].x);assert.equal(a.anchor.y,items[i].y);
  for(const b of result.slice(i+1))assert.ok(Math.abs(a.x-b.x)>=(a.width+b.width)/2+4-.01||Math.abs(a.y-b.y)>=(a.height+b.height)/2+4-.01);
 }
});
test("explicit T window partitions do not grow a mullion through the full glazing",()=>{
 const sections=[{bounds:{u0:0,u1:.5,v0:0,v1:1}},{bounds:{u0:.5,u1:1,v0:0,v1:.5}},{bounds:{u0:.5,u1:1,v0:.5,v1:1}}];
 const edges=openingSectionEdges(sections);
 assert.ok(edges.some(e=>Math.min(e.a.x,e.b.x)===.5&&Math.max(e.a.x,e.b.x)===1&&e.a.y===.5&&e.b.y===.5));
 assert.ok(!edges.some(e=>e.a.x===0&&e.b.x===1&&e.a.y===.5&&e.b.y===.5));
});
test("elevation uses the explicit mounting wall and actual height without legacy binding",()=>{
 const s=m.addScheme(m.createProject(),{width:1000,height:1000,name:"Floor"});
 let p=m.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const wall=m.addWall(p,{schemeId:s.scheme.id,aMm:{x:1000,y:2000},bMm:{x:5000,y:2000},thicknessMm:200});
 const added=m.addMark(wall.project,{schemeId:s.scheme.id,typeId:p.markTypes.find(t=>t.code==="Р").id,points:[{x:.8,y:.8}]});
 p=m.setMarkDimensions(added.project,added.mark.id,{length:80,width:100,depth:40,heightAboveFloor:300}).project;
 p=m.setEntityMounting(p,{kind:"mark",id:added.mark.id},{mounting:{host:{kind:"wall",id:wall.wall.id},orientation:"upright",position:{alongMm:2000,normalMm:-120},elevation:{reference:"floor",anchor:"center",offsetMm:1200},source:"manual"}}).project;
 const sheet=m.wallElevation(p,wall.wall.id,"left");
 assert.equal(sheet.marks.length,1);assert.equal(sheet.marks[0].fromMm,2000);assert.equal(sheet.marks[0].heightMm,1200);assert.equal(sheet.marks[0].sizeMm.height,100);
 const turned=m.setEntityMounting(p,{kind:"mark",id:added.mark.id},{mounting:{...m.findMark(p,added.mark.id).mounting,turnDeg:90}}).project;
 assert.ok(Math.abs(m.wallElevation(turned,wall.wall.id,"left").marks[0].sizeMm.width-40)<.001);
});
