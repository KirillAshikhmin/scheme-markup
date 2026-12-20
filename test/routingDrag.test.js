import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";
import * as editing from "../src/routing/editing.js";
import { buildRoutingGeometry } from "../src/routing/geometry.js";
import { routingLaidCablePaths } from "../src/routing/layout.js";
import { hitRoutingPlan, routingPlanItems } from "../src/routing/render.js";

function fixture() {
  const { project: base, scheme } = model.addScheme(model.createProject(), { name: "Этаж", width: 800, height: 600 });
  const point = xMm => ({ label: "Порт", schemeId: scheme.id, position: {xMm, yMm: 0, zRef: "floor", offsetMm: 0} });
  let project = model.createRoutingLine(base,{label:"Линия",system:"power",source:point(0),recipients:[point(6000)]}).project;
  for (const [segmentId,x] of [["1",2000],["2",4000]]) {
    const { patch } = editing.routingEditPatch(project,{kind:"insertBend",segmentId,position:point(x).position});
    project = model.applyRoutingPatch(project, patch).project;
  }
  return model.applyRoutingPatch(project,{put:{
    routingCables: project.routingCables.map(c=>({...c,layout:{diameterMm:10,bendRadiusMm:60}})),
    routingSegments:project.routingSegments.map(s=>({...s,layout:{rows:[["1"]],gapMm:0}})),
  }}).project;
}

test("раскладка сохраняет выбранный участок даже на склеенной прямой",()=>{
  const project=fixture(), geometry=buildRoutingGeometry(project,{constraints:false});
  const paths=routingLaidCablePaths(project,geometry,{auto:true});
  const items=routingPlanItems(geometry,project.routingCables,"1",["1"],[],null,paths);
  assert.equal(items.cablePaths.length,1);
  for(const [x,id] of [[4550,"3"], [2770,"2"], [1250,"1"]]){
    const hit=hitRoutingPlan(items,{x,y:5},{offsetX:0,offsetY:0,zoom:1});
    assert.equal(hit?.id,id);
    assert.equal(hit.selected,true);
  }
  items.selectedCableIds=[];
  assert.equal(hitRoutingPlan(items,{x:4550,y:5},{offsetX:0,offsetY:0,zoom:1}).selected,false);
});

test("перенос обновляет цветную трассу и ось, не затрагивая другой конец и исходный проект",()=>{
  const project=fixture(), before=structuredClone(project);
  const geometry=buildRoutingGeometry(project,{constraints:false});
  assert.equal(typeof editing.routingGestureFrame,"function");
  const frame=editing.routingGestureFrame(project,{kind:"movePoint",nodeId:"3",xMm:2000,yMm:800},geometry,true);
  assert.equal(frame.geometry.nodes.find(n=>n.id==="3").position.yMm,800);
  assert.equal(frame.geometry.segments[2],geometry.segments[2]);
  assert.ok(frame.paths.get("1").points.some(p=>p.y>750));
  assert.deepEqual(frame.affectedCableIds,["1"]);
  assert.deepEqual(project,before);
  const insert=editing.routingGestureFrame(project,{kind:"insertBend",segmentId:"2",position:{xMm:3000,yMm:400,zRef:"floor",offsetMm:0}},geometry,true);
  assert.equal(insert.project.routingCables[0].walk.length,4);
  assert.ok(insert.paths.get("1").points.some(p=>p.y>350));
  const locked={...project,routingSegments:project.routingSegments.map(s=>({...s,locked:true}))};
  const failed=editing.routingGestureFrame(locked,{kind:"moveSegment",segmentId:"2",dxMm:10,dyMm:10},geometry,false);
  assert.equal(failed.problems[0].code,"locked");
  assert.ok(!failed.project);
});
