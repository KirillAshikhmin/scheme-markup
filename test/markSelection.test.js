import test from "node:test";
import assert from "node:assert/strict";
import { markSelectionInRect, markSelectionToggle } from "../src/markSelection.js";
import { addMark, addScheme, createProject } from "../src/model.js";

function selectionScene() {
  const made = addScheme(createProject({ name: "Выбор" }), { name: "План", width: 1000, height: 800 });
  let project = made.project;
  const ids = [];
  for (const points of [[{x:.2,y:.25}], [{x:.8,y:.75}], [{x:.1,y:.5},{x:.9,y:.5}]]) {
    const added = addMark(project, { schemeId: made.scheme.id, typeId: project.markTypes.find(t => points.length > 1 ? t.kind === "line" : t.code === "Р").id, points, kind: points.length > 1 ? "line" : "point" });
    project = added.project; ids.push(added.mark.id);
  }
  return { project, schemeId: made.scheme.id, ids };
}
const view = { zoom: 1, offsetX: 0, offsetY: 0 };
const box = (x1,y1,x2,y2) => ({start:{x:x1,y:y1},end:{x:x2,y:y2}});

test("рамка принимает оба направления, границу и пересечение отрезка без вершин внутри", () => {
  const s = selectionScene();
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,box(200,200,400,400)), [s.ids[0], s.ids[2]]);
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,box(400,400,200,200)), [s.ids[0], s.ids[2]]);
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,box(400,390,600,410)), [s.ids[2]]);
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,box(990,0,999,10)), []);
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,box(200,200,200,400)), []);
});

test("скрытые метки и другая схема не входят в выбор; экранный zoom и offset учитываются", () => {
  const s = selectionScene();
  const other = addScheme(s.project, {name:"Вторая",width:1000,height:800});
  const a = addMark(other.project, {schemeId:other.scheme.id,typeId:s.project.marks[0].typeId,points:[{x:.2,y:.25}]});
  // Тест фильтра использует тот же контракт, что visibleMarks.
  assert.deepEqual(markSelectionInRect(a.project,s.schemeId,{zoom:2,offsetX:20,offsetY:30},box(419,429,421,431)), [s.ids[0]]);
  assert.deepEqual(markSelectionInRect(a.project,s.schemeId,view,box(0,0,1000,800),{markIds:new Set([s.ids[1]])}), [s.ids[1]]);
  assert.ok(!markSelectionInRect(a.project,s.schemeId,view,box(0,0,1000,800)).includes(a.mark.id));
});

test("Ctrl/Cmd объединяет новые метки и исключает уже выбранные без дубликатов", () => {
  assert.deepEqual(markSelectionToggle(["1","2"],["2","3","3"]), ["1","3"]);
  assert.deepEqual(markSelectionToggle(["1"],[]), ["1"]);
  assert.deepEqual(markSelectionToggle([],["1"]), ["1"]);
});

// Поведенческие помощники используются и реальным жестом, и карточкой.
import * as selectionCanvas from "../src/canvas.js";
import { addToGroup, findMark, addSchemeObject, setPlanScale, setPlanOrigin, setMarkObject, findSchemeObject } from "../src/model.js";
import { markCardState, MARK_CARD_FULL } from "../src/panels/markCard.js";

test("мультивыбор везёт всю выборку и скрытых соседей блока без повторных номеров; Ctrl везёт одну", () => {
  const s = selectionScene();
  const block = addToGroup(s.project,s.ids[0],"right",{step:20});
  const groupId = findMark(block.project,s.ids[0]).groupId;
  assert.equal(typeof selectionCanvas.canvasSelectionMoveIds,"function");
  assert.deepEqual(new Set(selectionCanvas.canvasSelectionMoveIds(block.project,[s.ids[0],s.ids[1]],s.ids[0],groupId,false)), new Set([s.ids[0],block.mark.id,s.ids[1]]));
  assert.deepEqual(selectionCanvas.canvasSelectionMoveIds(block.project,[s.ids[0],s.ids[1]],s.ids[0],groupId,true), [s.ids[0]]);
  const moved = selectionCanvas.canvasMoveMarks(block.project,[s.ids[0],s.ids[0]],{x:.05,y:0});
  assert.ok(Math.abs(findMark(moved,s.ids[0]).points[0].x-.25)<1e-10);
});

test("связанный знак выбирается по месту вещи, перенос вещи не удваивается", () => {
  const s = selectionScene();
  let project = setPlanScale(s.project,s.schemeId,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  project = setPlanOrigin(project,s.schemeId,{at:{x:0,y:0},turn:0}).project;
  const object = addSchemeObject(project,{schemeId:s.schemeId,catalogKey:"tv",shape:"rect",atMm:{x:6000,y:2000},widthMm:100,depthMm:100,heightMm:100});
  project = setMarkObject(object.project,s.ids[0],object.schemeObject.id).project;
  assert.deepEqual(markSelectionInRect(project,s.schemeId,view,box(599,199,601,201)), [s.ids[0]]);
  assert.deepEqual(markSelectionInRect(project,s.schemeId,view,box(199,199,201,201)), []);
  const moved = selectionCanvas.canvasMoveMarks(project,[s.ids[0],s.ids[0]],{x:.1,y:0});
  assert.equal(findSchemeObject(moved,object.schemeObject.id).atMm.x,7000);
  assert.deepEqual(findMark(moved,s.ids[0]).points,findMark(project,s.ids[0]).points);
});

test("удаляется вся выборка через модель; исходный снимок остаётся пригодным для одной отмены", () => {
  const s = selectionScene();
  assert.equal(typeof selectionCanvas.canvasDeleteMarks,"function");
  const after = selectionCanvas.canvasDeleteMarks(s.project,[s.ids[0],s.ids[1],s.ids[0],"gone"]);
  assert.deepEqual(after.marks.map(m=>m.id),[s.ids[2]]);
  assert.equal(s.project.marks.length,3);
});

test("общая карточка выборки открывается вместо свойств первой метки", () => {
  const s = selectionScene();
  assert.equal(markCardState({project:s.project,layout:"desktop",selectedMarkIds:s.ids}),MARK_CARD_FULL);
});

test("незаконченная рамка и потерянный контекст не создают выборку", () => {
  const s = selectionScene();
  const state = {project:s.project,schemeId:s.schemeId,mode:"marquee",selectedMarkIds:[]};
  const drag = {kind:"marquee",before:s.project,schemeId:s.schemeId,start:{x:0,y:0},end:{x:1000,y:800},moved:true,selected:[],toggle:false};
  assert.equal(typeof selectionCanvas.canvasMarqueeSelection,"function");
  assert.deepEqual(selectionCanvas.canvasMarqueeSelection(state,drag),s.ids);
  assert.equal(selectionCanvas.canvasMarqueeSelection(state,drag,{cancelled:true}),null);
  assert.equal(selectionCanvas.canvasMarqueeSelection(state,{...drag,moved:false}),null);
  assert.equal(selectionCanvas.canvasMarqueeSelection({...state,schemeId:"other"},drag),null);
  assert.equal(selectionCanvas.canvasMarqueeSelection({...state,mode:"select"},drag),null);
  assert.equal(selectionCanvas.canvasMarqueeSelection({...state,project:{...s.project}},drag),null);
  assert.deepEqual(selectionCanvas.canvasMarqueeSelection(state,{...drag,selected:[s.ids[0]],toggle:true}),s.ids.slice(1));
});

test("новая справка свёрнута; сохранённый false явно раскрывает её", () => {
  assert.equal(typeof selectionCanvas.canvasHintCollapsedFrom,"function");
  assert.equal(selectionCanvas.canvasHintCollapsedFrom(undefined),true);
  assert.equal(selectionCanvas.canvasHintCollapsedFrom(null),true);
  assert.equal(selectionCanvas.canvasHintCollapsedFrom(false),false);
  assert.equal(selectionCanvas.canvasHintCollapsedFrom(true),true);
});

import { gridDrawStepMm } from "../src/render.js";
test("экранный минимум сетки 16px не меняет стандартный шаг для других поверхностей", () => {
  assert.equal(gridDrawStepMm(100,.1),100);
  assert.equal(gridDrawStepMm(100,.1,16),200);
  assert.equal(gridDrawStepMm(100,1,16),100);
});

test("выборка у края плана сохраняет расстояние между метками", () => {
  const s = selectionScene();
  const after = selectionCanvas.canvasMoveMarks(s.project,s.ids.slice(0,2),{x:.5,y:0});
  assert.ok(Math.abs(findMark(after,s.ids[1]).points[0].x-1)<1e-10);
  assert.ok(Math.abs(findMark(after,s.ids[0]).points[0].x-.4)<1e-10);
});

test("пустой объект, неизвестная схема и незавершённая рамка дают пустой выбор", () => {
  const s = selectionScene();
  assert.deepEqual(markSelectionInRect(null,"missing",view,null),[]);
  assert.deepEqual(markSelectionInRect(s.project,"missing",view,box(0,0,1000,800)),[]);
  assert.deepEqual(markSelectionInRect(s.project,s.schemeId,view,{start:{x:0,y:0}}),[]);
});

test("метки стопки выбираются по разнесённым видимым знакам, а не общей исходной точке", () => {
  let project = addScheme(createProject(), {name:"План",width:1000,height:800}).project;
  const schemeId = project.schemes[0].id;
  const typeId = project.markTypes.find(t=>t.code === "Р").id;
  const ids = [];
  for (const heightAboveFloor of [300,1200]) {
    const made = addMark(project,{schemeId,typeId,points:[{x:.5,y:.5}],heightAboveFloor});
    project = made.project;
    ids.push(made.mark.id);
  }
  const seen = {...view,markSize:10};
  assert.deepEqual(markSelectionInRect(project,schemeId,seen,box(498,398,502,402)),[ids[0]]);
  assert.deepEqual(markSelectionInRect(project,schemeId,seen,box(498,368,502,372)),[ids[1]]);
  // Фильтр убрал нижний знак: оставшийся больше не сдвигается в стопку.
  assert.deepEqual(markSelectionInRect(project,schemeId,seen,box(498,398,502,402),{markIds:new Set([ids[1]])}),[ids[1]]);
});

test("в режиме рамки Ctrl/Cmd по любой метке сохраняет toggle/solo путь", () => {
  assert.equal(typeof selectionCanvas.canvasMarqueeStarts,"function");
  assert.equal(selectionCanvas.canvasMarqueeStarts(["1"],"2",false),true);
  assert.equal(selectionCanvas.canvasMarqueeStarts(["1"],"1",false),false);
  assert.equal(selectionCanvas.canvasMarqueeStarts(["1"],"2",true),false);
  assert.equal(selectionCanvas.canvasMarqueeStarts(["1"],"1",true),false);
  assert.equal(selectionCanvas.canvasMarqueeStarts(["1"],null,true),true);
});

import { deviceKeyPresser } from "../src/panels/deviceCard.js";
test("отмена жеста отпускает реальный распознаватель кнопки и убирает таймер долгого нажатия", () => {
  const timers = new Map();
  const fired = [];
  let timerId = 0;
  const presser = deviceKeyPresser({fire: p=>fired.push(p),now:()=>0,later:fn=>{timers.set(++timerId,fn);return timerId;},clear:id=>timers.delete(id)});
  presser.down();
  assert.equal(presser.idle(),false);
  assert.equal(timers.size,1);
  assert.equal(typeof selectionCanvas.canvasAbortGesture,"function");
  selectionCanvas.canvasAbortGesture({sim:{markId:"1",plan:{kind:"key"},presser}});
  assert.equal(presser.idle(),true);
  assert.equal(timers.size,0);
  assert.deepEqual(fired,[]);
});

import { updateMark } from "../src/model.js";
test("замыкающий сегмент замкнутой линии входит в рамку, даже если её вершины снаружи", () => {
  const s = selectionScene();
  const project = updateMark(s.project,s.ids[2],{points:[{x:.1,y:.1},{x:.9,y:.1},{x:.9,y:.9}],closed:true}).project;
  assert.deepEqual(markSelectionInRect(project,s.schemeId,view,box(490,390,510,410)),[s.ids[2]]);
});
