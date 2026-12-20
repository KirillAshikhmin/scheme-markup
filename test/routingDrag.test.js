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

test("отделение одного пролёта сохраняет у соседей отступы, остальные участки и порты",async()=>{
  const {routingSegmentLayout,routingLayoutProblems}=await import("../src/routing/layout.js");
  let p=fixture();
  const cable=p.routingCables[0];
  const layout={rows:[["1","2","3"]],gapMm:5,extraBeforeMm:{"1":10,"2":12,"3":8}};
  p=model.applyRoutingPatch(p,{put:{
    routingCables:["2","3"].map(id=>({...cable,id,label:"Кабель "+id})),
    routingSegments:p.routingSegments.map(s=>({...s,layout})),
  }}).project;
  assert.equal(p.routingCables.length,3);
  const old=structuredClone(p);
  const edit=editing.routingEditPatch(p,{kind:"detach",cableId:"2",segmentId:"2"});
  assert.deepEqual(edit.problems,[]);
  const q=model.applyRoutingPatch(p,edit.patch).project;
  const branch=q.routingCables[1];
  assert.equal(branch.walk.length,5);
  assert.deepEqual(branch.walk[0],cable.walk[0]);
  assert.deepEqual(branch.walk.at(-1),cable.walk.at(-1));
  assert.deepEqual(branch.from,cable.from);
  const shared=routingSegmentLayout(q,"2");
  assert.deepEqual(shared.rows,[["1","3"]]);
  assert.equal(shared.offsets.get("3").offsetMm,65);
  const copied=routingSegmentLayout(q,branch.walk[2].segmentId);
  assert.deepEqual(copied.rows,[["2"]]);
  assert.equal(copied.offsets.get("2").offsetMm,42);
  assert.deepEqual(routingLayoutProblems(q),[]);
  assert.deepEqual(p,old);
  assert.ok(edit.affectedCableIds.includes("2"));
  assert.equal(editing.routingEditPatch(p,{kind:"detach",cableId:"2",segmentId:"999"}).patch,null);
});

test("конфликт удалённых пролётов не блокирует правку конца, новая петля запрещена",()=>{
  const p=fixture(),n=p.routingNodes[0],s=p.routingSegments[0];
  const points=[[0,0],[900,0],[900,600],[450,600],[450,-200],[1500,-200],[1800,-200]];
  const nodes=points.map(([xMm,yMm],i)=>({...(i===0?n:i===6?p.routingNodes[1]:p.routingNodes[2]),id:String(i===0?1:i===6?2:i+2),position:{...n.position,xMm,yMm}}));
  const segments=nodes.slice(1).map((b,i)=>({...s,id:String(i+1),fromNodeId:nodes[i].id,toNodeId:b.id}));
  const cable={...p.routingCables[0],walk:segments.map(s=>({segmentId:s.id,reverse:false}))};
  const project={...p,routingNodes:nodes,routingSegments:segments,routingCables:[cable]};
  assert.ok(buildRoutingGeometry(project).problems.some(x=>x.code==="selfIntersection"));
  const move=(xMm,yMm)=>editing.routingEditPatch(project,{kind:"movePoint",nodeId:"2",xMm,yMm});
  assert.deepEqual(move(2000,-200).problems,[]);
  assert.equal(move(0,200).problems[0].code,"selfIntersection");
});

test("отступы свободных участков остаются доступны отдельно от замечаний действующих трасс",async()=>{
  const {routingLayoutProblems,routingUnusedSegments}=await import("../src/routing/layout.js");
  const p=fixture();
  p.routingSegments.push({...p.routingSegments[0],id:"4",layout:{rows:[["1"]],extraBeforeMm:{"1":10}}});
  assert.deepEqual(routingLayoutProblems(p),[]);
  assert.deepEqual(routingUnusedSegments(p).map(s=>s.id),["4"]);
});

test("у сильно смещённого угла выбирается видимый вертикальный отрезок, даже когда ближе поперечная ось",async()=>{
  const {routingPathSource}=await import("../src/routing/layout.js");
  const a={x:200,y:0,z:1000},b={x:200,y:200,z:1000},c={x:80,y:200,z:1000};
  const piece={segmentIds:["1","2"],edgeSegmentIds:["1","2"],edges:[[a,b,128,88],[b,c,-143,88]]};
  assert.equal(routingPathSource(piece,{x:72,y:195,z:1000}),"1");
});
