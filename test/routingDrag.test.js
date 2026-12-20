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

test("одинаковый ряд на начале прямой не получает искусственную ступеньку, ведомость меняется только после принятия",async()=>{
  const p=fixture();
  const project={...p,routingSegments:p.routingSegments.map(s=>({...s,layout:{...s.layout,extraBeforeMm:{"1":185}}}))};
  const geometry=buildRoutingGeometry(project,{constraints:false});
  const first=routingLaidCablePaths(project,geometry).get("1");
  const proposed=routingLaidCablePaths(project,geometry,{auto:true}).get("1");
  assert.equal(first.points[0].y,0);
  assert.equal(proposed.points[0].y,190);
  assert.ok(proposed.points.every(point=>point.y===190));
  assert.equal(proposed.lengthMm,6000);
  const applied=editing.routingAcceptLayout(project,geometry,"1");
  assert.ok(applied.candidate?.changed);
  const saved=applied.candidate.project;
  assert.equal(saved.routingCables[0].layout.startOnRow,true);
  assert.deepEqual(routingLaidCablePaths(saved,buildRoutingGeometry(saved)).get("1").points,proposed.points);
  assert.equal(project.routingCables[0].layout.startOnRow,undefined);
  assert.deepEqual(project.routingNodes,saved.routingNodes);
  const locked={...project,routingSegments:project.routingSegments.map(s=>({...s,locked:true}))};
  assert.ok(!editing.routingAcceptLayout(locked,buildRoutingGeometry(locked),"1").candidate);
});

test("координаты предложения переносятся в настроенный ряд вместе с просветом",async()=>{
  const p=fixture(),project={...p,routingSegments:p.routingSegments.map(s=>s.id==="2"?{...s,layout:null}:{...s,layout:{...s.layout,extraBeforeMm:{"1":21}}})};
  const g=buildRoutingGeometry(project,{constraints:false});
  const layout=await import("../src/routing/layout.js");
  const projected=layout.routingAutoLayoutMap(project,g).get("2");
  assert.equal(projected.offsets.get("1").offsetMm,26);
  assert.equal(typeof layout.routingLayoutSettings,"function");
  const settings=layout.routingLayoutSettings(projected);
  assert.equal(settings.extraBeforeMm["1"],21);
  assert.deepEqual(settings.rows,[["1"]]);
});

test("проверка пересечений использует фактическое место, высоту и оба направления",async()=>{
  const {routingPathCrossings}=await import("../src/routing/layout.js");
  const segment=(id,a,b,z)=>[id,{pieces:[{schemeId:"1",toSchemeId:"1",points:[{...a,z},{...b,z}]}]}];
  const paths=new Map([segment("1",{x:400,y:200},{x:0,y:200},1000),
    segment("2",{x:300,y:0},{x:300,y:500},1000),
    segment("3",{x:200,y:0},{x:200,y:500},1100)]);
  const project={routingCables:["1","2","3"].map(id=>({id,from:{nodeId:id},to:{nodeId:"t"+id}}))};
  assert.equal(typeof routingPathCrossings,"function");
  const problems=routingPathCrossings(project,paths);
  assert.equal(problems.length,1);
  assert.deepEqual(problems[0].evidence.pointMm,{x:300,y:200,z:1000});
  assert.deepEqual(problems[0].refs.map(r=>r.id).sort(),["1","2"]);
});

test("мало места между соседними поворотами — показан общий дефицит прямой",async()=>{
  const {routingOffsetPolyline}=await import("../src/routing/layout.js");
  const points=[[0,0],[500,0],[500,100],[900,100]].map(([x,y])=>({x,y,z:2500}));
  const issues=[];
  routingOffsetPolyline(points.slice(1).map((b,i)=>[points[i],b,0,80]),{onBendProblem:p=>issues.push(p)});
  assert.equal(issues.length,2);
  assert.equal(Math.round(issues[0].deficitMm),60);
});

test("план и 3D используют одну версию, принятый путь остаётся на оси у кабеля без настроек",async()=>{
  const {volumeRoutingOverlay}=await import("../src/volume/routing.js");
  const {routingPlacementView}=await import("../src/routing/layout.js");
  const p=fixture();
  const project={...p,routingSegments:p.routingSegments.map(s=>({...s,layout:null}))};
  const geometry=buildRoutingGeometry(project,{constraints:false});
  assert.equal(typeof routingPlacementView,"function");
  for (const mode of ["saved","preview"]){
    const placement=routingPlacementView(project,geometry,mode);
    const items=routingPlanItems(geometry,project.routingCables,"1",["1"],[],placement.layouts,placement.paths);
    const view={geometry,nodes:project.routingNodes,cables:project.routingCables,problems:[]};
    const overlay=volumeRoutingOverlay(project,"1",{view,layoutBySegment:placement.layouts,cablePaths:placement.paths});
    assert.equal(items.cablePaths.length,1);
    const points=items.cablePaths[0].pieces[0].points;
    assert.deepEqual(overlay.segments.flatMap(s=>s.points),points);
    if(mode==="saved")assert.ok(points.every(p=>p.y===0));
    else assert.ok(points.some(p=>p.y===5));
  }
});

test("выравнивание сохраняет место после отвода и не проходит сквозь замок или узкую полосу",async()=>{
  const {routingCorridorChanges,routingSegmentLayout}=await import("../src/routing/layout.js");
  const p=fixture();
  const project={...p,routingSegments:p.routingSegments.map(s=>({...s,layout:{...s.layout,extraBeforeMm:{"1":s.id==="2"?0:40}}}))};
  const geometry=buildRoutingGeometry(project,{constraints:false});
  assert.equal(typeof routingCorridorChanges,"function");
  const changes = routingCorridorChanges(project,geometry,"1");
  assert.deepEqual(changes.map(s=>s.id),["2"]);
  const q = model.applyRoutingPatch(project,{put:{routingSegments:changes}}).project;
  assert.equal(routingSegmentLayout(q,"2").offsets.get("1").offsetMm,45);
  assert.equal(routingSegmentLayout(project,"2").offsets.get("1").offsetMm,5);
  for (const tweak of [s=>({...s,locked:true}),s=>({...s,layout:{...s.layout,widthMm:30}}),s=>({...s,passageId:"10"})]){
    const guarded={...project,routingSegments:project.routingSegments.map(s=>s.id==="2"?tweak(s):s)};
    assert.deepEqual(routingCorridorChanges(guarded,buildRoutingGeometry(guarded,{constraints:false}),"1"),[]);
  }
});

test("выравнивание не меняет порядок кабелей ради продолжения чужого места",async()=>{
  const {routingCorridorChanges}=await import("../src/routing/layout.js");
  const p=fixture(),project={...p,routingCables:[...p.routingCables,{...p.routingCables[0],id:"2"}],
    routingSegments:p.routingSegments.map(s=>({...s,layout:{rows:[s.id==="2"?["2","1"]:["1","2"]],gapMm:5}}))};
  assert.equal(typeof routingCorridorChanges,"function");
  assert.deepEqual(routingCorridorChanges(project,buildRoutingGeometry(project,{constraints:false}),"1"),[]);
});

test("выравнивание пучка готовит одну обратимую правку и перечисляет изменённые пути",()=>{
  const base=fixture(),project={...base,routingSegments:base.routingSegments.map(s=>({...s,layout:{...s.layout,extraBeforeMm:{"1":s.id==="2"?0:40}}}))};
  const old=structuredClone(project);
  const geometry=buildRoutingGeometry(project,{constraints:false});
  assert.equal(typeof editing.routingAlignCorridor,"function");
  const proposed=editing.routingAlignCorridor(project,geometry,"1");
  assert.ok(proposed.candidate?.changed);
  assert.deepEqual(proposed.changes.map(c=>c.id),["1"]);
  assert.deepEqual(proposed.patch.put.routingSegments.map(s=>s.id),["2"]);
  assert.deepEqual(project,old);
});

test("принятое место ряда сохраняется в ZIP и не смешивается с представлением карточки",async()=>{
  const {packProject,unpackProject}=await import("../src/projectFile.js");
  const base=fixture();
  const project={...base,routingSegments:base.routingSegments.map(s=>({...s,layout:{...s.layout,extraBeforeMm:{"1":40}}}))};
  const q=editing.routingAcceptLayout(project,buildRoutingGeometry(project),"1").candidate.project;
  const reopened=(await unpackProject(await packProject(q,new Map()))).project;
  assert.equal(reopened.routingCables[0].layout.startOnRow,true);
  assert.deepEqual(reopened.routingCables[0].walk,project.routingCables[0].walk);
  assert.ok(!("path" in reopened.routingCables[0]));
  const saved=routingLaidCablePaths(reopened,buildRoutingGeometry(reopened)).get("1");
  assert.equal(saved.points[0].y,45);
});

test("перед записью сообщаем о новых пересечениях даже при неизменном общем количестве",()=>{
  const issue = (a,b) => ({refs:[{id:a},{id:b}]});
  const old = [issue("1","2"),issue("2","3")];
  const next = [issue("2","1"),issue("2","4")];
  assert.deepEqual(editing.routingNewCrossings(old,next),[next[1]]);
  assert.deepEqual(editing.routingNewCrossings(old,[old[0],...old]),[old[0]]);
});

test("на плане участок сдвигается поперёк, угол сохраняет соседние прямые, свободный перенос доступен",()=>{
  const p=fixture();
  for (const n of p.routingNodes) {
    if(n.id==="4" || n.id==="2") n.position.yMm=900;
    if(n.id==="4") n.position.xMm=2000;
  }
  const move={kind:"moveSegment",segmentId:"2",dxMm:130,dyMm:45,orthogonal:true};
  const moved=editing.routingEditPatch(p,move).candidate.project;
  const xy=z=>z.routingNodes.map(n=>[n.position.xMm,n.position.yMm]);
  assert.deepEqual(xy(moved),[[0,0],[6000,900],[2130,0],[2130,900]]);
  const free=editing.routingEditPatch(p,{...move,orthogonal:false}).candidate.project;
  assert.deepEqual(xy(free).slice(2),[[2130,45],[2130,945]]);
  const drag={kind:"movePoint",nodeId:"3",xMm:2345,yMm:90,orthogonal:true};
  const frame=editing.routingGestureFrame(p,drag,buildRoutingGeometry(p,{constraints:false}));
  assert.deepEqual(xy(frame.project),[[0,0],[6000,900],[2345,0],[2345,900]]);
  assert.deepEqual(xy(editing.routingEditPatch(p,drag).candidate.project),xy(frame.project));
  p.routingSegments[2].locked=true;
  assert.equal(editing.routingEditPatch(p,drag).problems[0].code,"locked");
});
