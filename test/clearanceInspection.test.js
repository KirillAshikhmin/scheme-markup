import test from "node:test";
import assert from "node:assert/strict";
import {mountingBody,mountingFrame} from "../src/mountingGeometry.js";
import {objectClearanceProfile} from "../src/objectClearanceProfiles.js";
import {inspectClearance} from "../src/clearanceInspection.js";
const body=(x,y,z,sx,sy,sz)=>mountingBody(mountingFrame({x,y,z}),{x:sx,y:sy,z:sz});
test("a declared free/service volume never erases the physical cabinet body",()=>{
 const g={body:body(0,0,500,1000,600,1000)};
 const p=objectClearanceProfile("cupboard",g,[{kind:"free",body:body(0,0,500,100,100,100)},{kind:"service",body:body(0,700,500,1000,800,1000)}]);
 assert.equal(p.solids.length,1);assert.equal(p.completeness,"known");
 const desk=objectClearanceProfile("deskSet",g,[{kind:"free",body:body(0,0,500,100,100,100)}]);
 assert.equal(desk.completeness,"unknown");
});
test("service access distinguishes measured clear, blocked and unresolved geometry",()=>{
 const target=body(0,0,1000,1000,800,2000);
 assert.equal(inspectClearance([target],[]).status,"clear");
 assert.equal(inspectClearance([],[]).status,"unknown");
 const obstacle={id:"chair",solids:[body(0,350,500,200,200,1000)],free:[],completeness:"known"};
 assert.equal(inspectClearance([target],[obstacle]).status,"blocked");
 assert.equal(inspectClearance([target],[{...obstacle,solids:[],completeness:"unknown",bounds:obstacle.solids[0].bounds}]).status,"unknown");
 const outside={...obstacle,solids:[],completeness:"unknown",bounds:body(3000,350,500,200,200,1000).bounds};
 assert.equal(inspectClearance([target],[outside]).status,"clear");
});
test("airflow detects a measured curtain packet without blocking a remote closed cloth",()=>{
 const outlet=body(0,0,2000,300,800,400);
 const closed={id:"curtain",solids:[body(0,-600,1600,2000,20,2800)],free:[],completeness:"known"};
 const packet={id:"curtain",solids:[body(0,-100,1600,400,300,2800)],free:[],completeness:"known"};
 assert.equal(inspectClearance([outlet],[closed]).status,"clear");assert.equal(inspectClearance([outlet],[packet]).status,"blocked");
});
