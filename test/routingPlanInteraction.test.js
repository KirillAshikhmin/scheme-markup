import test from "node:test";
import assert from "node:assert/strict";
import * as panel from "../src/panels/routing.js";

const bounds = {x:0, y:0, width:800, height:400};
const view = {zoom:1, offsetX:0, offsetY:0};
const measure = value => value === "WW" ? 30 : 10;
const node = (id, x, label = "ii") =>
  ({id, label, schemeId:"s", kind:"junction", position:{xMm:x, yMm:160}});

test("вошедшая в кадр подпись появляется при сдвиге, прежняя едет со своей точкой", () => {
  const cache = panel.routingLabelCache();
  const project = {};
  const entries = cache.world(project, "s", [node("a",620),node("b",900)]);
  const initial = cache.place(entries, view, {bounds, measure});
  assert.ok(initial[0].box);
  assert.equal(initial[1].box, null);
  const moved = cache.place(entries, {...view,offsetX:-500}, {bounds, measure});
  assert.equal(moved[0].box.x,initial[0].box.x-500);
  assert.equal(moved[1].point.x,400);
  assert.ok(moved[1].box);
  assert.equal(panel.routingLabelHit(moved, moved[1].point).key,"node:b");
  assert.equal(panel.routingLabelHit(moved, moved[1].box).key,"node:b");
  assert.equal(panel.routingLabelHit(moved, {x:900,y:160}),null);
});

test("новая редакция с той же длиной текста и новой точкой заново измеряет подпись", () => {
  const cache = panel.routingLabelCache();
  const entries = cache.world({}, "s", [node("a",280)]);
  const before = cache.place(entries,view,{bounds,measure})[0];
  const next = cache.world({}, "s", [node("a",340,"WW")]);
  const after = cache.place(next,view,{bounds,measure})[0];
  assert.ok(after.box.width > before.box.width);
  assert.equal(after.point.x,340);
  const edge = cache.place(next,{...view,offsetX:455},{bounds,measure})[0];
  assert.ok(edge.box && edge.box.x + edge.box.width <= 800);
});

test("при повторной отрисовке холст сохраняет буфер, смена плотности меняет размеры", () => {
  const resized = [];
  const canvas = new Proxy({ width:800, height:400 }, {
    set(target, key, value) { resized.push(key); target[key] = value; return true; },
  });
  panel.routingCanvasSize(canvas, 800, 400, 1);
  assert.deepEqual(resized, []);
  panel.routingCanvasSize(canvas, 800, 400, 2);
  assert.deepEqual([canvas.width,canvas.height],[1600,800]);
  panel.routingCanvasSize(canvas, 800, 405, 2);
  assert.deepEqual(resized,["width","height","height"]);
});

test("нулевые правый и нижний края не растягивают план, панели остаются за его пределами", () => {
  const canvas = {left:20,top:50,right:820,bottom:750,width:800,height:700};
  const top = [{left:32,top:58,right:160,bottom:112}];
  const dock = {left:32,right:810,top:610,bottom:735};
  const pane = {left:32,right:810,top:355,bottom:600};
  const side = {left:820,right:940,top:50,bottom:750};
  const full = panel.routingPlanArea(canvas, top, [side,dock]);
  const partial = panel.routingPlanArea(canvas, top, [pane,dock]);
  const drawing = {minX:-4000,minY:-4000,maxX:0,maxY:0};
  const open = panel.routingFitView(drawing, [], partial);
  const hidden = panel.routingFitView(drawing, [], full);
  assert.ok(hidden.zoom > open.zoom);
  assert.ok(open.offsetY < 305 && hidden.offsetY < 560);
  assert.ok(open.offsetY - 4000 * open.zoom > 62);
  assert.equal((open.offsetX - 2000 * open.zoom),400);
  const extended = panel.routingFitView(drawing, [{x:10000,y:12000}], partial);
  assert.ok(extended.offsetY + 12000 * extended.zoom < 305);
  assert.ok(extended.offsetX + 10000 * extended.zoom < 800);
});

test("точка линейки у угла стены совпадает с фиксацией, три модификатора сохраняют свободный ввод", () => {
  const project = {walls:[{id:"w",schemeId:"s",aMm:{x:100,y:100},bMm:{x:600,y:100}}]};
  const cursor = {x:104,y:101};
  const aim = event => panel.routingMeasurePoint(project,"s",cursor,view,event);
  assert.deepEqual(aim({type:"pointermove"}),{x:100,y:100});
  assert.deepEqual(aim({type:"pointerup"}),{x:100,y:100});
  for (const modifier of ["altKey","ctrlKey","metaKey"]) {
    assert.deepEqual(aim({type:"pointermove",[modifier]:true}),cursor);
    assert.deepEqual(aim({type:"pointerup",[modifier]:true}),cursor);
  }
});

test("с кабеля доступны все его линии ровно по одному разу, включая несколько ролей одной линии", () => {
  const lines = [{id:"1",label:"A"},{id:"2",label:"B"},{id:"3",label:"C"}];
  const cable = {roles:[{lineId:"1"},{lineId:"3"},{lineId:"1"}]};
  assert.deepEqual(panel.routingCableLines(lines,cable),[lines[0],lines[2]]);
});

test("общий план скрывает подпись, сохраняя попадание в точку устройства", () => {
  const cache = panel.routingLabelCache();
  const entries = [{key:"m",kind:"mark",markIds:["1"],text:"Датчик",point:{x:200,y:90}}];
  const options = {bounds,measure,showText:()=>false};
  const items = cache.place(entries,view,options);
  assert.equal(items[0].box,null);
  assert.equal(panel.routingLabelHit(items,entries[0].point)?.markIds[0],"1");
  assert.ok(cache.place(entries,view,{bounds,measure})[0].box);
});

test("профиль различает точки подъёма на одной координате плана и учитывает длину участка", () => {
  const points = [{x:0,y:0,z:100},{x:0,y:0,z:500},{x:300,y:400,z:500}];
  const profile = panel.routingHeightProfile(points,{x:0,y:0,z:400});
  assert.equal(profile.lengthMm,900);
  assert.equal(profile.atMm,300);
  assert.equal(profile.zMm,400);
  assert.equal(panel.routingHeightProfile(points,{x:150,y:200,z:500}).atMm,650);
  assert.equal(panel.routingHeightProfile([points[0],points[0]],null),null);
});

test("у кабеля те же углы, направляющие и приоритет угла стены, что в Чертеже",async()=>{
  const {workshopSnapMm}=await import("../src/panels/workshop.js");
  const anchor={x:100,y:100};
  const project={walls:[{id:"w",schemeId:"s",aMm:{x:1235,y:553},bMm:{x:1300,y:1000}}],
    routingNodes:[anchor,{x:1800,y:200}].map(({x,y},i)=>({id:String(i),schemeId:"s",position:{xMm:x,yMm:y}})),
    routingSegments:[{id:"a",fromNodeId:"0",toNodeId:"1"}]};
  for(const cursor of [{x:1600,y:106},{x:1600,y:1592},{x:1238,y:550}])for(const free of [false,true]){
    const target=workshopSnapMm([anchor],cursor,view,{corners:[project.walls[0].aMm],lineSnap:true,free});
    for(const hit of [{kind:"node",id:"1"},{kind:"insert",id:"a"}]){
      const snap=panel.routingEditSnap(project,"s",hit,cursor,view,free);
      assert.deepEqual(snap.point,target.point);
      assert.equal(snap.angle,target.angle);
      assert.deepEqual(snap.guides.map(g=>g.axis),target.guides.map(g=>g.axis));
      assert.equal(Boolean(snap.corner),Boolean(target.corner));
    }
  }
});

test("Иконки блока выбираются по отдельности даже при скрытых подписях", () => {
  const block = {kind:"block", markIds:["4","9"], points:[{x:0,y:0},{x:7,y:0}]};
  const icons = panel.routingMarkIcons([block], {zoom:2,offsetX:1,offsetY:3});
  assert.equal(icons.length, 2);
  assert.equal(panel.routingNearestIcon(icons, {x:11,y:3}).markIds[0], "9");
  assert.equal(panel.routingNearestIcon(icons, {x:1,y:3}).markIds[0], "4");
  assert.equal(panel.routingNearestIcon(icons, {x:66,y:3}), null);
});
