import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/model.js";

function arrangeFixture() {
  const s=M.addScheme(M.createProject({name:"Расстановка"}),{name:"План",width:1000,height:500});
  let project=M.setPlanScale(s.project,s.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  project=M.setPlanOrigin(project,s.scheme.id,{at:{x:0,y:0},turn:0}).project;
  const ids=[];
  for (const point of [{x:.2,y:.2},{x:.3,y:.4},{x:.7,y:.6}]) {
    const a=M.addMark(project,{schemeId:s.scheme.id,typeId:project.markTypes.find(t=>t.code==="Т").id,points:[point]});
    project=a.project;ids.push(a.mark.id);
  }
  return {project,ids,schemeId:s.scheme.id};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test("выравнивание и равные промежутки не меняют номера и исходный объект",()=>{
  const s=arrangeFixture(),before=structuredClone(s.project);
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const a=M.arrangeSelectedMarks(s.project,s.ids,{kind:"align",axis:"y"}).project;
  assert.ok(a.marks.every(m=>Math.abs(m.points[0].y-.4)<1e-8));
  const d=M.arrangeSelectedMarks(s.project,s.ids,{kind:"distribute",axis:"x"}).project;
  close(d.marks[1].points[0].x,.45);
  assert.deepEqual(d.marks.map(m=>[m.id,m.number]),s.project.marks.map(m=>[m.id,m.number]));
  assert.deepEqual(s.project,before);
});
test("миллиметровый шаг учитывает разные ширину и высоту плана",()=>{
  const s=arrangeFixture();
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const x=M.arrangeSelectedMarks(s.project,s.ids,{kind:"step",axis:"x",stepMm:1000}).project;
  close(x.marks[1].points[0].x,.3);close(x.marks[2].points[0].x,.4);
  const y=M.arrangeSelectedMarks(s.project,s.ids,{kind:"step",axis:"y",stepMm:1000}).project;
  close(y.marks[1].points[0].y,.4);close(y.marks[2].points[0].y,.6);
});
test("поворот на неквадратном плане сохраняет расстояния в физических координатах",()=>{
  const s=arrangeFixture();
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const ids=s.ids.slice(0,2),p=M.arrangeSelectedMarks(s.project,ids,{kind:"rotate",angle:90}).project;
  const a=p.marks[0].points[0],b=p.marks[1].points[0];
  close(a.x,.3);close(a.y,.2);close(b.x,.2);close(b.y,.4);
  const back=M.arrangeSelectedMarks(p,ids,{kind:"rotate",angle:-90}).project;
  for(let i=0;i<2;i++) {close(back.marks[i].points[0].x,s.project.marks[i].points[0].x);close(back.marks[i].points[0].y,s.project.marks[i].points[0].y);}
});
test("отражение дважды возвращает геометрию и не зеркалит текст",()=>{
  const s=arrangeFixture();
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const p=M.arrangeSelectedMarks(s.project,s.ids,{kind:"mirror",axis:"x"}).project;
  const back=M.arrangeSelectedMarks(p,s.ids,{kind:"mirror",axis:"x"}).project;
  for(let i=0;i<3;i++) close(back.marks[i].points[0].x,s.project.marks[i].points[0].x);
  assert.deepEqual(back.marks.map(m=>m.original),s.project.marks.map(m=>m.original));
});
test("соседи блока расширяют выборку и сохраняют взаимный шаг при выравнивании",()=>{
  const s=arrangeFixture(),b=M.addToGroup(s.project,s.ids[0],"right",{step:20});
  assert.equal(typeof M.selectionArrangement,"function");
  const plan=M.selectionArrangement(b.project,[s.ids[0],s.ids[2]],{kind:"align",axis:"y"});
  assert.ok(plan.ids.includes(b.mark.id));
  const p=M.arrangeSelectedMarks(b.project,[s.ids[0],s.ids[2]],{kind:"align",axis:"y"}).project;
  close(M.findMark(p,b.mark.id).points[0].x-M.findMark(p,s.ids[0]).points[0].x,M.findMark(b.project,b.mark.id).points[0].x-M.findMark(b.project,s.ids[0]).points[0].x);
});
test("выход за границу, неверный шаг и отсутствие калибровки отвергают операцию",()=>{
  const s=arrangeFixture();
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  assert.throws(()=>M.arrangeSelectedMarks(s.project,s.ids,{kind:"step",axis:"x",stepMm:10000}));
  assert.throws(()=>M.arrangeSelectedMarks(s.project,s.ids,{kind:"step",axis:"x",stepMm:0}));
  const raw={...s.project,schemes:s.project.schemes.map(v=>({...v,scale:null}))};
  assert.throws(()=>M.arrangeSelectedMarks(raw,s.ids,{kind:"step",axis:"x",stepMm:1000}));
  assert.doesNotThrow(()=>M.arrangeSelectedMarks(raw,s.ids,{kind:"align",axis:"y"}));
});
test("повтор сохраняет исходник и создаёт новые номера, внутренние связи и оборудование",()=>{
  const s=arrangeFixture();
  let p=M.setMarkControls(s.project,s.ids[0],[s.ids[1],s.ids[2]]).project;
  const e=M.addEquipment(p,{name:"Спот"});p=M.addPlacement(e.project,{markId:s.ids[0],equipmentId:e.equipment.id,links:[s.ids[1],s.ids[2]]}).project;
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const result=M.arrangeSelectedMarks(p,s.ids.slice(0,2),{kind:"repeat",axis:"x",stepMm:1000,count:3});
  assert.equal(result.project.marks.length,7);
  assert.equal(new Set(result.project.marks.map(m=>m.id)).size,7);
  assert.equal(new Set(result.project.marks.map(m=>m.number)).size,7);
  assert.deepEqual(result.project.marks.slice(0,3),p.marks);
  assert.deepEqual(M.markControlIds(result.project.marks[3]),[result.project.marks[4].id]);
  assert.deepEqual(result.project.placements[1].links,[result.project.marks[4].id]);
  assert.equal(result.project.placements.length,3);
});
test("связанная мебель движется и поворачивается вместе со знаком",()=>{
  const s=arrangeFixture();
  const o=M.addSchemeObject(s.project,{schemeId:s.schemeId,catalogKey:"tv",shape:"rect",atMm:{x:2000,y:1000},widthMm:500,depthMm:100,heightMm:500});
  const p=M.setMarkObject(o.project,s.ids[0],o.schemeObject.id).project;
  assert.equal(typeof M.arrangeSelectedMarks,"function");
  const a=M.arrangeSelectedMarks(p,s.ids.slice(0,2),{kind:"align",axis:"y"}).project;
  assert.equal(M.findSchemeObject(a,o.schemeObject.id).atMm.y,1500);
  const r=M.arrangeSelectedMarks(p,s.ids.slice(0,2),{kind:"rotate",angle:90}).project;
  assert.equal(M.findSchemeObject(r,o.schemeObject.id).turnDeg,90);
  const repeated=M.arrangeSelectedMarks(p,[s.ids[0]],{kind:"repeat",axis:"x",stepMm:1000,count:2}).project;
  assert.equal(repeated.schemeObjects.length,2);
  assert.notEqual(repeated.marks.at(-1).objectId,o.schemeObject.id);
});

import {objectStairModel} from "../src/objectModels/stairs.js";
test("отражение связанной Г-образной лестницы отражает ступени по выбранной оси",()=>{
  const s=arrangeFixture();
  function tread(object) {
    const part=objectStairModel("stairsL",object)[0];
    const x=(part.x+part.width/2)*object.widthMm,y=(part.y+part.depth/2)*object.depthMm;
    const angle=object.turnDeg*Math.PI/180;
    return {x:object.atMm.x+x*Math.cos(angle)-y*Math.sin(angle),y:object.atMm.y+x*Math.sin(angle)+y*Math.cos(angle)};
  }
  for(const axis of ["x","y"]) for(const mirror of [false,true]) for(const turnDeg of [0,30,90]) {
    const o=M.addSchemeObject(s.project,{schemeId:s.schemeId,catalogKey:"stairsL",shape:"rect",atMm:{x:5000,y:2500},widthMm:1000,depthMm:1800,heightMm:2800,turnDeg,mirror});
    const p=M.setMarkObject(o.project,s.ids[0],o.schemeObject.id).project;
    const before=tread(o.schemeObject);
    const after=M.arrangeSelectedMarks(p,[s.ids[0]],{kind:"mirror",axis}).project;
    const actual=tread(M.findSchemeObject(after,o.schemeObject.id));
    close(actual.x,axis==="x"?10000-before.x:before.x);
    close(actual.y,axis==="y"?5000-before.y:before.y);
  }
});
