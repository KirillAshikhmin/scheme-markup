import test from "node:test";
import assert from "node:assert/strict";
import * as mg from "../src/mountingGeometry.js";

const base = () => ({owner:{kind:"mark",id:"1"}, pointMm:{x:2000,y:500}, turnDeg:0,
 sizes:{length:400,width:800,depth:100,heightAboveFloor:null}, legacySeat:"flat", finishedMm:2700, hostValid:true});
const mounting = (orientation="upright", anchor="bottom", offsetMm=600) => ({
 host:{kind:"free"}, orientation, position:{}, elevation:{reference:"floor",anchor,offsetMm}, source:"manual"
});

test("explicit body bottom and independent floor cable entry remain different heights",()=>{
 const g=mg.resolveMountingGeometry({...base(),mounting:mounting(),connections:[{id:"8",reference:"floor",position:{xMm:2000,yMm:500,zMm:700},source:"measured"}]});
 assert.equal(g.bottomMm,600);assert.equal(g.centerMm,1000);assert.equal(g.topMm,1400);
 assert.deepEqual(g.connectionPoints[0].pointMm,{x:2000,y:500,z:700});assert.equal(g.completeness,"known");
});
test("flat positive world elevation keeps its flat dimensions; upright is independent",()=>{
 const flat=mg.resolveMountingGeometry({...base(),mounting:mounting("flat","center",1000)});
 const upright=mg.resolveMountingGeometry({...base(),mounting:mounting("upright","center",1000)});
 assert.deepEqual(flat.body.sizeMm,{x:400,y:800,z:100});
 assert.equal(flat.bottomMm,950);assert.equal(upright.bottomMm,600);
});
test("legacy null remains ceiling seating without changing any input",()=>{
 const c=base(),before=JSON.stringify(c),g=mg.resolveMountingGeometry(c);
 assert.equal(g.topMm,2700);assert.equal(g.bottomMm,2600);assert.equal(g.orientation,"flat");
 assert.equal(JSON.stringify(c),before);assert.equal(g.provenance.mode,"legacy");
});
test("unknown dimensions/calibration/ceiling stay unknown instead of becoming display fallbacks",()=>{
 const g=mg.resolveMountingGeometry({owner:{kind:"mark",id:"1"},sizes:{},pointMm:null,legacySeat:"flat"});
 assert.equal(g.centerMm,null);assert.equal(g.body,null);assert.equal(g.frame.origin,null);assert.equal(g.completeness,"unknown");
});
test("rotated body input follows owner but fixed floor input does not",()=>{
 const g=mg.resolveMountingGeometry({...base(),turnDeg:90,mounting:mounting(),connections:[
 {id:"1",reference:"body",position:{xMm:100,yMm:0,zMm:0},source:"manual"},
 {id:"2",reference:"floor",position:{xMm:100,yMm:0,zMm:700},source:"manual"}]});
 assert.ok(Math.abs(g.connectionPoints[0].pointMm.x-2000)<1e-8);
 assert.equal(g.connectionPoints[0].pointMm.y,600);assert.equal(g.connectionPoints[0].pointMm.z,1000);
 assert.deepEqual(g.connectionPoints[1].pointMm,{x:100,y:0,z:700});
});
test("invalid host is diagnosed and never interpreted as a free position",()=>{
 const g=mg.resolveMountingGeometry({...base(),mounting:{...mounting(),host:{kind:"wall",id:"999"}},hostValid:false});
 assert.equal(g.completeness,"partial");assert.equal(g.centerMm,null);assert.ok(g.issues.some(i=>i.code==="mountingHost"));
});
test("mounting command schema rejects string numbers and contradictory host details",()=>{
 assert.equal(mg.mountingValid(mounting()),true);
 assert.equal(mg.mountingValid({...mounting(),elevation:{reference:"floor",anchor:"bottom",offsetMm:"600"}}),false);
 assert.equal(mg.mountingValid({...mounting(),host:{kind:"opening",id:"1",part:"sash"}}),false);
 assert.equal(mg.mountingValid({...mounting(),orientation:"diagonal"}),false);
});
test("runtime leaf transform moves body and body input together, while a fixed floor input stays put",()=>{
 const context={...base(),mounting:mounting(),connections:[{id:"a",reference:"body",position:{xMm:0,yMm:0,zMm:100},source:"manual"},{id:"b",reference:"floor",position:{xMm:2000,yMm:3000,zMm:700},source:"manual"}]};
 const g=mg.resolveMountingGeometry(context),from=mg.mountingFrame({x:0,y:0,z:0}),to=mg.mountingFrame({x:0,y:0,z:0},90);
 const changed=mg.mountingGeometryInFrame(g,from,to);
 assert.ok(Math.abs(changed.pointMm.x+g.pointMm.y)<1e-6);assert.ok(Math.abs(changed.pointMm.y-g.pointMm.x)<1e-6);
 assert.deepEqual(changed.connectionPoints[1].pointMm,{x:2000,y:3000,z:700});
 assert.ok(Math.abs(changed.connectionPoints[0].pointMm.x+g.connectionPoints[0].pointMm.y)<1e-6);
 assert.deepEqual(g.frame.origin,mg.resolveMountingGeometry(context).frame.origin);
});

test("horizontal ceiling derives only missing values and reports contradictory supplied ones",()=>{
 const r=mg.resolveCeilingSurfaces({ceiling:{finished:{heightMm:2700},structural:{heightMm:3000},source:"measured"}});
 assert.equal(r.dropMm,300);assert.equal(r.finishedMm,2700);assert.equal(r.structuralMm,3000);assert.equal(r.provenance.dropMm,"derived");
 const bad=mg.resolveCeilingSurfaces({ceiling:{finished:{heightMm:2700},structural:{heightMm:3000},dropMm:200,source:"manual"}});
 assert.equal(bad.dropMm,200);assert.ok(bad.issues.some(i=>i.code==="ceilingConflict"));
 const unknown=mg.resolveCeilingSurfaces({});assert.equal(unknown.finishedMm,null);
 assert.equal(mg.resolveCeilingSurfaces({legacyFinishedMm:2700,hasCeiling:false}).finishedMm,null);
});
test("ceiling pairs override a legacy fallback and parallel slope offsets both surfaces",()=>{
 const a=mg.resolveCeilingSurfaces({legacyFinishedMm:2800,ceiling:{structural:{heightMm:3000},dropMm:300,source:"measured"}});
 assert.equal(a.finishedMm,2700);assert.equal(a.issues.length,0);
 const b=mg.resolveCeilingSurfaces({sloped:true,slopeHeightMm:2400,ceiling:{finished:{heightMm:2700},structural:{heightMm:3000},dropMm:300,parallel:true,source:"measured"}});
 assert.equal(b.finishedMm,2400);assert.equal(b.structuralMm,2700);assert.equal(b.issues.length,0);
});

test("sloped finished ceiling uses actual height; constant drop requires explicit parallel surfaces",()=>{
 const c={ceiling:{dropMm:300,source:"drawing"},slopeHeightMm:2400,sloped:true};
 const a=mg.resolveCeilingSurfaces(c);assert.equal(a.finishedMm,2400);assert.equal(a.structuralMm,null);
 const b=mg.resolveCeilingSurfaces({...c,ceiling:{...c.ceiling,parallel:true}});
 assert.equal(b.structuralMm,2700);
});
