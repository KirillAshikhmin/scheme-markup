import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import {volumeMarkPlacement,volumeMarkFaces} from "../src/volume/marks.js";
import {volumeLampSources} from "../src/volume/lamps.js";
import {routingLedHostGeometry,routingLedHostStamp} from "../src/routing/geometry.js";
import {volumeObjectFaces} from "../src/volume/floors.js";
function fixture(){
 const added=m.addScheme(m.createProject({name:"Geometry QA"}),{name:"Floor",imageId:"p",width:1000,height:1000});
 let p=m.setPlanScale(added.project,added.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
 p=m.setPlanOrigin(p,added.scheme.id,{at:{x:0,y:0},turn:0}).project;
 const a=m.addMark(p,{schemeId:added.scheme.id,typeId:p.markTypes.find(t=>t.code==="Р").id,kind:"point",points:[{x:0.2,y:0.3}]});
 p=m.setMarkDimensions(a.project,a.mark.id,{length:400,width:800,depth:100,heightAboveFloor:null}).project;
 return {p,id:a.mark.id,sid:added.scheme.id};
}
const mount=()=>({host:{kind:"free"},orientation:"upright",position:{xMm:4000,yMm:5000},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual"});
test("plan, volume and effective place share explicit body position and height",()=>{
 const {p,id}=fixture();const q=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount()}).project;
 const mark=m.findMark(q,id),held=m.markPlaceHolder(q,mark),g=m.effectiveMarkGeometry(q,mark);
 assert.deepEqual(held.points,[{x:.4,y:.5}]);
 assert.equal(m.effectiveMarkPlace(q,mark).heightAboveFloor,1000);
 const place=volumeMarkPlacement(q,mark);
 assert.deepEqual(place.anchor,{x:4000,y:5000,z:1000});
 const pts=volumeMarkFaces(place).flatMap(f=>f.p);
 assert.ok(pts.length>0);
 assert.ok(Math.min(...pts.map(x=>x.z))>=g.bottomMm-.3);
 assert.ok(Math.max(...pts.map(x=>x.z))<=g.topMm+.3);
 assert.ok(pts.every(p=>Math.abs(p.x-4000)<=201&&Math.abs(p.y-5000)<=51));
});
test("drag moves explicit mounting in one command and keeps the entry in body coordinates",()=>{
 const {p,id}=fixture();const q=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{reference:"body",position:{xMm:0,yMm:0,zMm:100},source:"manual"}]}).project;
 const moved=m.moveMarkPlace(q,id,{x:.1,y:-.2}).project;
 const geometry=m.effectiveMarkGeometry(moved,m.findMark(moved,id));
 assert.deepEqual(geometry.pointMm,{x:5000,y:3000});assert.equal(geometry.centerMm,1000);
 assert.deepEqual(geometry.connectionPoints[0].pointMm,{x:5000,y:3000,z:1100});
 assert.deepEqual(m.findMark(q,id).mounting.position,{xMm:4000,yMm:5000});
});
test("wall mounting rotates with host and drag changes local along/normal without detaching",()=>{
 const {p,id,sid}=fixture();const a=m.addWall(p,{schemeId:sid,aMm:{x:1000,y:1000},bMm:{x:1000,y:6000},thicknessMm:200});
 const mounted={...mount(),host:{kind:"wall",id:a.wall.id},position:{alongMm:2000,normalMm:100}};
 const q=m.setEntityMounting(a.project,{kind:"mark",id},{mounting:mounted}).project;
 const g=m.effectiveMarkGeometry(q,m.findMark(q,id));assert.ok(Math.abs(g.pointMm.x-900)<1e-6&&Math.abs(g.pointMm.y-3000)<1e-6);assert.ok(Math.abs(g.frame.x.y-1)<1e-8);
 const after=m.moveMarkPlace(q,id,{x:.02,y:.03}).project;
 const n=m.effectiveMarkGeometry(after,m.findMark(after,id));assert.ok(Math.abs(n.pointMm.x-1100)<1e-6);assert.ok(Math.abs(n.pointMm.y-3300)<1e-6);
 assert.equal(m.findMark(after,id).mounting.host.id,a.wall.id);
});
test("linked object and mark use one explicit body and retain detailed volume model",()=>{
 const {p,id,sid}=fixture();const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"tv",shape:"rect",atMm:{x:1000,y:1000},widthMm:1000,depthMm:100,heightMm:800,heightAboveFloorMm:100,turnDeg:0});
 let q=m.setEntityMounting(a.project,{kind:"object",id:a.schemeObject.id},{mounting:mount()}).project;
 q=m.setMarkObject(q,id,a.schemeObject.id).project;
 const o=m.findSchemeObject(q,a.schemeObject.id),g=m.effectiveObjectGeometry(q,o);
 assert.deepEqual(m.markPlaceHolder(q,m.findMark(q,id)).points,[{x:.4,y:.5}]);
 const faces=volumeObjectFaces(q,sid,o,2800,[],false),pts=faces.flatMap(x=>x.p);
 assert.ok(faces.length>6);assert.ok(pts.every(p=>Math.abs(p.x-g.pointMm.x)<501&&Math.abs(p.y-g.pointMm.y)<53));
 assert.ok(Math.min(...pts.map(x=>x.z))>=599.5);
 const moved=m.moveSchemeObject(q,o.id,{x:100,y:200}).project;
 assert.deepEqual(m.effectiveObjectGeometry(moved,m.findSchemeObject(moved,o.id)).pointMm,{x:4100,y:5200});
});
test("quick dimensions edit preserves explicit orientation and resolves the linked body owner",()=>{
 const {p,id,sid}=fixture();const q=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount()}).project;
 const moved=m.setEffectiveMarkDimensions(q,id,{length:500,width:900,depth:100,heightAboveFloor:1100}).project;
 const g=m.effectiveMarkGeometry(moved,m.findMark(moved,id));assert.equal(g.centerMm,1100);assert.equal(g.orientation,"upright");assert.equal(g.body.sizeMm.z,900);
 const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"tv",atMm:{x:2000,y:2000},widthMm:1000,depthMm:100,heightMm:800,heightAboveFloorMm:100});
 const linked=m.setMarkObject(a.project,id,a.schemeObject.id).project;
 const changed=m.setEffectiveMarkDimensions(linked,id,{length:1200,width:900,depth:120,heightAboveFloor:1000}).project;
 const o=m.findSchemeObject(changed,a.schemeObject.id);assert.equal(o.widthMm,1200);assert.equal(o.heightMm,900);assert.equal(o.heightAboveFloorMm,550);
 assert.equal(m.findMark(changed,id).objectId,o.id);
});

test("unlink of an explicit mounted body requires a concrete placement confirmation",()=>{
 const {p,id,sid}=fixture();const a=m.addSchemeObject(p,{schemeId:sid,catalogKey:"tv",atMm:{x:1000,y:1000},widthMm:1000,depthMm:100,heightMm:800,heightAboveFloorMm:100});
 let q=m.setEntityMounting(a.project,{kind:"mark",id},{mounting:mount()}).project;q=m.setMarkObject(q,id,a.schemeObject.id).project;
 const before=JSON.stringify(q),offer=m.setMarkObject(q,id,null);
 assert.equal(offer.project,q);assert.equal(offer.needsPlacementConfirmation,true);
 assert.equal(offer.placementBefore.pointMm.x,1000);assert.equal(offer.placementAfter.pointMm.x,4000);
 const accepted=m.setMarkObject(q,id,null,{confirmPlacement:true});
 assert.equal(m.findMark(accepted.project,id).objectId,undefined);assert.equal(JSON.stringify(q),before);
});

test("an explicit mounting height never collapses a linear mark into its profile width",()=>{
 const {p,sid}=fixture();const a=m.addMark(p,{schemeId:sid,typeId:p.markTypes.find(t=>t.code==="Л").id,kind:"line",points:[{x:.2,y:.3},{x:.7,y:.3}]});
 let q=m.setMarkDimensions(a.project,a.mark.id,{length:20,width:30,depth:10,heightAboveFloor:null}).project;
 q=m.setEntityMounting(q,{kind:"mark",id:a.mark.id},{mounting:{...mount(),position:{},orientation:"flat",elevation:{reference:"floor",anchor:"center",offsetMm:2000}}}).project;
 const place=volumeMarkPlacement(q,m.findMark(q,a.mark.id)),points=volumeMarkFaces(place).flatMap(f=>f.p);
 assert.ok(Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x))>=4999);
 assert.ok(points.every(p=>p.z>=1994&&p.z<=2006));
 const path=m.effectiveMarkPath(q,m.findMark(q,a.mark.id));assert.equal(path.lengthMm,5000);assert.equal(path.points[0].z,2000);
 const bodies=m.effectiveMarkBodies(q,m.findMark(q,a.mark.id));assert.equal(bodies.length,1);assert.equal(bodies[0].sizeMm.x,5000);assert.equal(bodies[0].bounds.min.z,1995);assert.equal(bodies[0].bounds.max.z,2005);
 const routed=routingLedHostGeometry(q,a.mark.id);assert.equal(routed.lengthMm,5000);assert.equal(routed.points[0].z,2000);
 const changed=m.setEntityMounting(q,{kind:"mark",id:a.mark.id},{mounting:{...m.findMark(q,a.mark.id).mounting,elevation:{reference:"floor",anchor:"center",offsetMm:2100}}}).project;
 assert.notEqual(routingLedHostStamp(q,a.mark.id),routingLedHostStamp(changed,a.mark.id));
 const lights=volumeLampSources(place);assert.ok(lights.length>=5);assert.ok(lights.every(s=>Math.abs(s.at.z-2000)<.1));
});

test("editing a mounted line vertex preserves all other visible vertices",()=>{
 const {p,sid}=fixture();const a=m.addMark(p,{schemeId:sid,typeId:p.markTypes.find(t=>t.code==="Л").id,kind:"line",points:[{x:.2,y:.3},{x:.7,y:.3}]});
 let q=m.setMarkDimensions(a.project,a.mark.id,{length:20,width:30,depth:10,heightAboveFloor:null}).project;
 q=m.setEntityMounting(q,{kind:"mark",id:a.mark.id},{mounting:{...mount(),orientation:"flat"}}).project;
 const moved=m.moveMarkPoint(q,a.mark.id,0,{x:.45,y:.55}).project;
 assert.deepEqual(m.effectiveMarkPath(moved,m.findMark(moved,a.mark.id)).vertices,[{x:4500,y:5500},{x:9000,y:5000}]);
});
test("bulk height, clipboard and repeat use effective mounting and copy independent input IDs",()=>{
 const {p,id,sid}=fixture();const q=m.setEntityMounting(p,{kind:"mark",id},{mounting:mount(),connectionPoints:[{reference:"body",position:{xMm:0,yMm:0,zMm:100},source:"manual"}]}).project;
 assert.equal(m.selectionProperties(q,[id]).fields.heightAboveFloor.value,1000);
 const bulk=m.updateSelectedMarks(q,[id],{heightAboveFloor:1500}).project;
 assert.equal(m.effectiveMarkGeometry(bulk,m.findMark(bulk,id)).centerMm,1500);
 const pasted=m.pasteMark(q,m.markSnapshot(q,id),{schemeId:sid,point:{x:.5,y:.5}});
 assert.equal(m.effectiveMarkGeometry(pasted.project,pasted.mark).centerMm,1000);
 assert.equal(m.effectiveMarkGeometry(pasted.project,pasted.mark).pointMm.x,5000);
 assert.equal(m.effectiveMarkGeometry(pasted.project,pasted.mark).connectionPoints[0].pointMm.z,1100);
 const repeated=m.arrangeSelectedMarks(q,[id],{kind:"repeat",count:2,axis:"x",stepMm:1000});
 const copy=m.findMark(repeated.project,repeated.ids[0]);
 assert.equal(m.effectiveMarkGeometry(repeated.project,copy).pointMm.x,5000);
 assert.equal(m.mountingConnectionsOf(repeated.project,{kind:"mark",id:copy.id}).length,1);
 assert.notEqual(m.mountingConnectionsOf(repeated.project,{kind:"mark",id:copy.id})[0].id,q.mountingConnections[0].id);
});
test("explicit flat body at positive height stays flat in readers",()=>{
 const {p,id}=fixture();const q=m.setEntityMounting(p,{kind:"mark",id},{mounting:{...mount(),orientation:"flat",elevation:{reference:"floor",anchor:"center",offsetMm:2500}}}).project;
 const g=m.effectiveMarkGeometry(q,m.findMark(q,id));assert.equal(g.body.sizeMm.z,100);assert.equal(g.orientation,"flat");
 assert.equal(m.effectiveMarkPlace(q,m.findMark(q,id)).orientation,"flat");
});

function mirrorFixture() {
  const added = m.addScheme(m.createProject({ name: "Mirror QA" }), { name: "Floor", width: 1000, height: 1000 });
  let p = m.setPlanScale(added.project, added.scheme.id, { a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, meters: 10 }).project;
  p = m.setPlanOrigin(p, added.scheme.id, { at: { x: 0, y: 0 }, turn: 0 }).project;
  const wall = m.addWall(p, { schemeId: added.scheme.id, aMm: { x: 1000, y: 1000 }, bMm: { x: 1000, y: 6000 }, thicknessMm: 200 });
  const mirror = m.addMark(wall.project, { schemeId: added.scheme.id, typeId: wall.project.markTypes.find(t => t.code === "ПЗ").id, kind: "point", points: [{ x: .2, y: .3 }] });
  let q = m.setMarkDimensions(mirror.project, mirror.mark.id, { length: 600, width: 600, depth: 30, heightAboveFloor: 1450 }).project;
  q = m.setEntityMounting(q, { kind: "mark", id: mirror.mark.id }, { mounting: { host: { kind: "wall", id: wall.wall.id, face: "right" }, orientation: "upright", position: { alongMm: 2000, normalMm: 15 }, elevation: { reference: "floor", anchor: "center", offsetMm: 1450 }, source: "manual" } }).project;
  return { project: q, id: mirror.mark.id, wallId: wall.wall.id, sid: added.scheme.id };
}
function mirrorFacesInside(project, id) {
  const mark = m.findMark(project, id);
  const g = m.effectiveMarkGeometry(project, mark);
  const place = volumeMarkPlacement(project, mark);
  const points = volumeMarkFaces(place, []).flatMap(face => face.p || []);
  assert.ok(points.length > 0);
  for (const axis of ["x", "y", "z"]) {
    const values = points.map(point => point[axis]);
    assert.ok(Math.min(...values) >= g.body.bounds.min[axis] - 0.5, axis + " min");
    assert.ok(Math.max(...values) <= g.body.bounds.max[axis] + 0.5, axis + " max");
  }
  return { g, place };
}
test("явная настенная посадка зеркала строит вертикальный корпус и лицо в комнату", () => {
  const { project, id } = mirrorFixture();
  const { g, place } = mirrorFacesInside(project, id);
  assert.equal(g.orientation, "upright");
  assert.deepEqual(g.body.sizeMm, { x: 600, y: 30, z: 600 });
  assert.equal(g.centerMm, 1450);
  assert.equal(place.mode, "wall");
  for (const axis of ["x", "y", "z"]) assert.ok(Math.abs(place.face.normal[axis] - g.frame.y[axis]) < 1e-9, "лицо смотрит по нормали посадки, а не вверх: " + axis);
  assert.ok(Math.abs(place.face.normal.x + 1) < 1e-9, "лицо зеркала обращено в комнату по −X");
});
test("старые поля привязки рядом с посадкой не зацикливают геометрию и не уводят со стены", () => {
  const { project, id, wallId } = mirrorFixture();
  const mixed = structuredClone(project);
  Object.assign(m.findMark(mixed, id), { wallId: String(wallId), wallAtMm: 1000, wallManual: false });
  const g = m.effectiveMarkGeometry(mixed, m.findMark(mixed, id));
  assert.equal(g.orientation, "upright");
  assert.equal(m.markWallSideOn(mixed, m.findMark(mixed, id), wallId), "right");
  assert.equal(m.markOnWall(mixed, m.findMark(mixed, id)), true);
  const { place } = mirrorFacesInside(mixed, id);
  assert.equal(place.mode, "wall");
  assert.equal(place.side, "right");
  assert.deepEqual(m.findMark(mixed, id).mounting.host.id, project.marks.find(mark => mark.id === id).mounting.host.id, "метка осталась на той же стене");
});
test("квадратное зеркало на настенной посадке тоже не выходит за габарит", () => {
  const { project, id } = mirrorFixture();
  const square = structuredClone(project);
  m.findMark(square, id).square = true;
  const { place } = mirrorFacesInside(square, id);
  assert.equal(place.mode, "wall");
  assert.deepEqual(place.face.normal, { x: -1, y: 0, z: 0 });
});
