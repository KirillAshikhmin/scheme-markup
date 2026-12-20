import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../src/model.js";
import { drawingSelectionInRect, drawingSelectionToggle, drawingSelectionSubjects, drawingSelectionProperties } from "../src/drawingSelection.js";

const view = { zoom: 1, offsetX: 0, offsetY: 0 };
const box = (x1,y1,x2,y2) => ({start:{x:x1,y:y1},end:{x:x2,y:y2}});
const entry = (kind, item) => ({kind,id:item.id});
function fixture() {
  const scene = m.addScheme(m.createProject({ name: "Тест" }), { name: "Схема",width:1000,height:1000 });
  let project=m.setPlanScale(scene.project,scene.scheme.id,{a:{x:0,y:0},b:{x:1,y:0},meters:10}).project;
  project=m.setPlanOrigin(project,scene.scheme.id,{at:{x:0,y:0},turn:0}).project;
  const wall = m.addWall(project, { schemeId: scene.scheme.id, aMm: { x: 0, y: 0 }, bMm: { x: 4000, y: 0 }, thicknessMm: 100 });
  const opening = m.addOpening(wall.project, { wallId: wall.wall.id, kind: "door", atMm: 1000, widthMm: 900, heightMm: 2000, heightAboveFloorMm: 0 });
  const other = m.addWall(opening.project, { schemeId: scene.scheme.id, aMm: { x: 0, y: 3000 }, bMm: { x: 4000, y: 3000 }, thicknessMm: 200 });
  const thing=m.addSchemeObject(other.project,{schemeId:scene.scheme.id,catalogKey:"tv",atMm:{x:8000,y:4000},widthMm:2000,depthMm:1000,heightMm:800,heightAboveFloorMm:500,turnDeg:45});
  const band=m.addSchemeObject(thing.project,{schemeId:scene.scheme.id,catalogKey:"radiator",shape:"polyline",pointsMm:[{x:6000,y:7000},{x:10000,y:7000},{x:10000,y:9000}],depthMm:200,heightMm:500});
  return { project: band.project, schemeId:scene.scheme.id, wall: wall.wall, opening: opening.opening, other: other.wall, thing:thing.schemeObject, band:band.schemeObject };
}
function group(f) { return [entry("wall",f.wall),entry("opening",f.opening),entry("object",f.thing),entry("object",f.band)]; }
function hits(f, bounds, options, frame=view) { return drawingSelectionInRect(f.project,f.schemeId,frame,bounds,options); }

// Не regexp: геометрия рамки проверяется на живых модельных сущностях.
test("рамка выбирает пересекающую стену без вершин внутри, в обоих направлениях",()=>{
  const f=fixture();
  assert.deepEqual(hits(f,box(2000,-10,2200,10)),[entry("wall",f.wall)]);
  assert.deepEqual(hits(f,box(2200,10,2000,-10)),[entry("wall",f.wall)]);
});
test("рамка учитывает толщину, смещение стены и рамку целиком внутри тела",()=>{
  const f=fixture();
  f.project=m.setWallThicknessAnchor(f.project,f.wall.id,"left").project;
  assert.deepEqual(hits(f,box(2200,-90,2300,-80)),[entry("wall",f.wall)]);
  assert.deepEqual(hits(f,box(2200,20,2300,30)),[]);
});
test("проём выбирается шириной, не только серединой; идентификатор совпадает с номером стены",()=>{
  const f=fixture();
  const result=hits(f,box(1000,-10,1010,10));
  assert.deepEqual(result,[entry("wall",f.wall),entry("opening",f.opening)]);
  assert.equal(f.opening.id,f.wall.id);
});
test("повёрнутая вещь выбирается углом и рамкой внутри; пустой угол AABB не выбирается",()=>{
  const f=fixture();
  assert.deepEqual(hits(f,box(7990,3990,8010,4010)),[entry("object",f.thing)]);
  assert.deepEqual(hits(f,box(8980,2980,9000,3000)),[]);
  const corner=m.schemeObjectCorners(f.thing)[0];
  assert.deepEqual(hits(f,box(corner.x-2,corner.y-2,corner.x+2,corner.y+2)),[entry("object",f.thing)]);
});
test("полоса выбирается реальной шириной каждого сегмента, а не её большим AABB",()=>{
  const f=fixture();
  assert.deepEqual(hits(f,box(7000,7050,7010,7060)),[entry("object",f.band)]);
  assert.deepEqual(hits(f,box(7000,8000,7010,8010)),[]);
});
test("рамка учитывает zoom/offset и игнорирует пустую или незавершённую геометрию",()=>{
  const f=fixture();
  assert.deepEqual(hits(f,box(4020,20,4420,40),{}, {zoom:2,offsetX:20,offsetY:30}),[entry("wall",f.wall)]);
  for (const invalid of [null,box(0,0,0,10),{start:{x:0,y:0}},box(NaN,0,10,10)]) assert.deepEqual(hits(f,invalid),[]);
});
test("скрытые слои и вещи, чужая схема и калька в рамку не попадают",()=>{
  const f=fixture();
  const all=box(-100,-100,12000,10000);
  assert.equal(hits(f,all).length,5);
  assert.equal(hits(f,all,{walls:false}).length,2);
  assert.equal(hits(f,all,{objects:false}).length,3);
  assert.equal(hits(f,all,{hiddenObjectIds:[f.thing.id]}).length,4);
  const other=m.addScheme(f.project,{name:"Другая"});
  const wall=m.addWall(other.project,{schemeId:other.scheme.id,aMm:{x:0,y:0},bMm:{x:4000,y:0},thicknessMm:100});
  f.project=wall.project;
  assert.equal(hits(f,all).some((item)=>item.kind==="wall"&&item.id===wall.wall.id),false);
  assert.deepEqual(drawingSelectionSubjects(f.project,"missing"),[]);
});
test("Ctrl/Cmd переключает наборы без дубликатов и различает одинаковые номера разных пород",()=>{
  const w={kind:"wall",id:"1"},o={kind:"opening",id:"1"},t={kind:"object",id:"1"};
  assert.deepEqual(drawingSelectionToggle([w,o],[o,t,t]),[w,t]);
  assert.deepEqual(drawingSelectionToggle([w],[]),[w]);
  assert.deepEqual(drawingSelectionToggle([{kind:"outline",id:"room"}],[w]),[w]);
});
test("чтение рамки и общих свойств не меняет старый файл и не добавляет новых полей",()=>{
  const f=fixture(),old=JSON.stringify(f.project);
  hits(f,box(-100,-100,12000,10000));
  drawingSelectionProperties(f.project,group(f));
  assert.equal(JSON.stringify(f.project),old);
  assert.equal(Object.hasOwn(f.project,"selectedItems"),false);
  assert.equal(Object.hasOwn(f.project,"drawingSelection"),false);
});

test("групповое перемещение стен и проёма двигает зависимый проём со стеной один раз",()=>{
  const f=fixture(),before=JSON.stringify(f.project);
  const result=m.moveDrawingSelection(f.project,[...group(f),entry("wall",f.other)],{x:250,y:500});
  assert.deepEqual(result.project.walls[0].aMm,{x:250,y:500});
  assert.deepEqual(result.project.walls[1].aMm,{x:250,y:3500});
  assert.equal(result.project.openings[0].atMm,1000);
  assert.deepEqual(result.project.schemeObjects[0].atMm,{x:8250,y:4500});
  assert.deepEqual(result.project.schemeObjects[1].pointsMm[0],{x:6250,y:7500});
  assert.equal(result.project.schemeObjects[0].turnDeg,45);
  assert.equal(JSON.stringify(f.project),before);
});
test("отдельный проём движется проекцией вдоль своей стены, а не поперёк",()=>{
  const f=fixture();
  const result=m.moveDrawingSelection(f.project,[entry("opening",f.opening)],{x:400,y:200});
  assert.equal(result.project.openings[0].atMm,1400);
});
test("несколько проёмов проходят старое место соседа и останавливаются у края без изменения расстояний",()=>{
  const f=fixture();
  const second=m.addOpening(f.project,{wallId:f.wall.id,kind:"door",atMm:2300,widthMm:800,heightMm:2000});
  const targets=[entry("opening",f.opening),entry("opening",second.opening)];
  const result=m.moveDrawingSelection(second.project,targets,{x:1500,y:100});
  assert.deepEqual(result.project.openings.map((opening)=>opening.atMm),[1900,3200]);
});
test("столкновение проёма с невыбранным соседом отклоняет всю смешанную группу",()=>{
  const f=fixture();
  const second=m.addOpening(f.project,{wallId:f.wall.id,kind:"door",atMm:2300,widthMm:800,heightMm:2000});
  const old=JSON.stringify(second.project);
  assert.throws(()=>m.moveDrawingSelection(second.project,[entry("opening",f.opening),entry("wall",f.other),entry("object",f.thing)],{x:700,y:0}));
  assert.equal(JSON.stringify(second.project),old);
});
test("пустое групповое перемещение и пустые свойства — идентичный объект без правки",()=>{
  const f=fixture();
  assert.equal(m.moveDrawingSelection(f.project,group(f),{x:0,y:0}).project,f.project);
  assert.equal(m.updateDrawingSelection(f.project,group(f),{}).project,f.project);
});
test("общие свойства показывают смешанные значения и точное число применимых элементов",()=>{
  const f=fixture();
  const fields=drawingSelectionProperties(f.project,[...group(f),entry("wall",f.other)]);
  const thickness=fields.find((field)=>field.kind==="wall"&&field.key==="thicknessMm");
  assert.equal(thickness.mixed,true);assert.equal(thickness.count,2);
  assert.equal(fields.find((field)=>field.kind==="object"&&field.key==="widthMm").count,1);
  assert.equal(fields.find((field)=>field.kind==="object"&&field.key==="depthMm").count,2);
  assert.equal(fields.find((field)=>field.key==="hinge").count,1);
  assert.ok(fields.filter((field)=>field.choices).every((field)=>field.choices.every(([,label])=>typeof label==="string"&&label.length)));
});
test("смешанная правка меняет только отмеченные поля соответствующей породы",()=>{
  const f=fixture(),old=JSON.stringify(f.project);
  const result=m.updateDrawingSelection(f.project,group(f),{wall:{thicknessMm:350},opening:{heightAboveFloorMm:50},object:{depthMm:250,color_main:"#112233"}});
  assert.equal(result.project.walls[0].thicknessMm,350);
  assert.equal(result.project.walls[1].thicknessMm,200);
  assert.equal(result.project.openings[0].heightAboveFloorMm,50);
  assert.equal(result.project.openings[0].widthMm,900);
  assert.equal(result.project.schemeObjects[0].widthMm,2000);
  assert.equal(result.project.schemeObjects[0].turnDeg,45);
  assert.equal(result.project.schemeObjects[0].depthMm,250);
  assert.equal(result.project.schemeObjects[1].depthMm,250);
  assert.deepEqual(result.project.schemeObjects[1].pointsMm,f.band.pointsMm);
  assert.equal(m.schemeObjectColors(result.project.schemeObjects[0]).main,"#112233");
  assert.equal(JSON.stringify(f.project),old);
});
test("ошибка последнего поля отклоняет ранее валидные изменения группы целиком",()=>{
  const f=fixture(),old=JSON.stringify(f.project);
  assert.throws(()=>m.updateDrawingSelection(f.project,group(f),{wall:{thicknessMm:350},opening:{widthMm:5000},object:{depthMm:250}}));
  assert.equal(JSON.stringify(f.project),old);
  assert.throws(()=>m.updateDrawingSelection(f.project,group(f),{wall:{thicknessMm:350},object:{depthMm:0}}));
  assert.equal(JSON.stringify(f.project),old);
});
test("пустая общая высота снимает собственную высоту; краски сторон сохраняются независимо",()=>{
  const f=fixture();
  let project=m.setWallHeight(f.project,f.wall.id,2500).project;
  project=m.setWallPaint(project,f.wall.id,"left","#AA1122").project;
  project=m.setWallPaint(project,f.wall.id,"right","#332211").project;
  const result=m.updateDrawingSelection(project,group(f),{wall:{heightMm:"",paint_left:"",glass:true},object:{heightMm:""}});
  assert.equal(m.wallOwnHeightMm(result.project.walls[0]),null);
  assert.equal(m.wallPaintOf(result.project.walls[0],"left"),null);
  assert.equal(m.wallPaintOf(result.project.walls[0],"right"),"#332211");
  assert.equal(m.wallGlassOf(result.project.walls[0]),true);
  assert.equal(result.project.schemeObjects[0].heightMm,null);
});
test("проём без створки не получает петли или остекление от общей правки дверей",()=>{
  const f=fixture();
  const window=m.addOpening(f.project,{wallId:f.other.id,kind:"window",atMm:1000,widthMm:1000,heightMm:1000,heightAboveFloorMm:1000});
  const targets=[entry("opening",f.opening),entry("opening",window.opening)];
  const result=m.updateDrawingSelection(window.project,targets,{opening:{hinge:"end",swing:"left",glazed:true}});
  assert.equal(result.project.openings[0].hinge,"end");
  assert.equal(Object.hasOwn(result.project.openings[1],"hinge"),false);
});
test("полоса не получает размеры прямоугольника и поворот от общей карточки",()=>{
  const f=fixture();
  const result=m.updateDrawingSelection(f.project,group(f),{object:{widthMm:1500,turnDeg:90}});
  assert.equal(result.project.schemeObjects[0].widthMm,1500);
  assert.deepEqual(result.project.schemeObjects[1],f.band);
});
test("установленная на стену вещь не получает двойного переноса основания",()=>{
  const f=fixture();
  const mounting={host:{kind:"wall",id:f.wall.id},orientation:"upright",position:{alongMm:2000,normalMm:100},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual"};
  const placed=m.setEntityMounting(f.project,{kind:"object",id:f.thing.id},{mounting}).project;
  const before=m.effectiveObjectGeometry(placed,m.findSchemeObject(placed,f.thing.id));
  const result=m.moveDrawingSelection(placed,[entry("wall",f.wall),entry("object",f.thing)],{x:200,y:300});
  const after=m.effectiveObjectGeometry(result.project,m.findSchemeObject(result.project,f.thing.id));
  assert.equal(Math.round(after.pointMm.x-before.pointMm.x),200);
  assert.equal(Math.round(after.pointMm.y-before.pointMm.y),300);
  assert.deepEqual(m.findSchemeObject(result.project,f.thing.id).mounting,mounting);
});
test("правка габарита установленной вещи сохраняет монтаж и неприменимые высоту/поворот",()=>{
  const f=fixture();
  const mounting={host:{kind:"free"},orientation:"upright",position:{xMm:4000,yMm:5000},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual"};
  const placed=m.setEntityMounting(f.project,{kind:"object",id:f.thing.id},{mounting}).project;
  const result=m.updateDrawingSelection(placed,group(f),{object:{depthMm:300,heightAboveFloorMm:999,turnDeg:90}});
  const object=m.findSchemeObject(result.project,f.thing.id);
  assert.deepEqual(object.mounting,mounting);
  assert.equal(object.depthMm,300);assert.equal(object.heightAboveFloorMm,500);assert.equal(object.turnDeg,45);
  const fields=drawingSelectionProperties(placed,[entry("object",f.thing)]);
  assert.equal(fields.some((field)=>["heightAboveFloorMm","turnDeg"].includes(field.key)),false);
});
test("удаление стены и её явно выбранного проёма безопасно и не трогает соседнюю стену",()=>{
  const f=fixture();
  const result=m.deleteDrawingSelection(f.project,[entry("wall",f.wall),entry("opening",f.opening),entry("object",f.thing)]);
  assert.equal(result.removed,2);
  assert.equal(result.project.walls.length,1);
  assert.equal(result.project.openings.length,0);
  assert.deepEqual(result.project.walls[0],f.other);
  assert.equal(result.project.schemeObjects.length,1);
  assert.equal(f.project.walls.length,2);
});
test("удаление связанных установленных вещей требует подтверждения каждой позиции и не даёт частичной правки",()=>{
  const f=fixture();let project=f.project;
  const targets=[entry("wall",f.wall)];
  for(const object of [f.thing,f.band]){
    const a=m.addMark(project,{schemeId:f.schemeId,typeId:project.markTypes.find((type)=>type.code==="Р").id,points:[{x:.1,y:.2}]});
    project=m.setEntityMounting(a.project,{kind:"mark",id:a.mark.id},{mounting:{host:{kind:"free"},orientation:"upright",position:{xMm:1000,yMm:2000},elevation:{reference:"floor",anchor:"bottom",offsetMm:600},source:"manual"}}).project;
    project=m.setMarkObject(project,a.mark.id,object.id).project;targets.push(entry("object",object));
  }
  const before=JSON.stringify(project),offer=m.deleteDrawingSelection(project,targets);
  assert.equal(offer.project,project);assert.equal(offer.removed,0);
  assert.equal(offer.needsPlacementConfirmation,true);assert.equal(offer.confirmations.length,2);
  const result=m.deleteDrawingSelection(project,targets,{confirmPlacement:true});
  assert.equal(result.project.schemeObjects.length,0);assert.equal(result.project.marks.length,2);
  assert.ok(result.project.marks.every((mark)=>!m.markObjectId(mark)));
  assert.equal(JSON.stringify(project),before);
});

test("совместное уменьшение и увеличение высот стены/проёма проверяет конечное состояние",()=>{
  const f=fixture(),targets=[entry("wall",f.wall),entry("opening",f.opening)];
  const lowered=m.updateDrawingSelection(f.project,targets,{wall:{heightMm:1800},opening:{heightMm:1700}});
  assert.equal(lowered.project.walls[0].heightMm,1800);
  assert.equal(lowered.project.openings[0].heightMm,1700);
  const raised=m.updateDrawingSelection(lowered.project,targets,{wall:{heightMm:3000},opening:{heightMm:2800}});
  assert.equal(raised.project.walls[0].heightMm,3000);
  assert.equal(raised.project.openings[0].heightMm,2800);
  assert.throws(()=>m.updateDrawingSelection(f.project,targets,{wall:{heightMm:1800},opening:{heightMm:1900}}));
});
test("при смене вида проёма применимость петли/остекления определяется итоговым видом",()=>{
  const f=fixture(),targets=[entry("opening",f.opening)];
  const window=m.updateDrawingSelection(f.project,targets,{opening:{kind:"window",heightMm:1000,hinge:"end",glazed:true}});
  assert.equal(window.project.openings[0].kind,"window");
  assert.equal(Object.hasOwn(window.project.openings[0],"hinge"),false);
  const door=m.updateDrawingSelection(window.project,targets,{opening:{kind:"door",hinge:"end",swing:"left",glazed:true}});
  assert.equal(door.project.openings[0].hinge,"end");
  assert.equal(door.project.openings[0].swing,"left");
  assert.equal(m.openingGlazed(door.project.openings[0]),true);
});
test("неразрешимая монтажная посадка отклоняет перенос всей группы, а не оставляет вещь позади",()=>{
  const f=fixture(),object={...f.thing,mounting:{host:{kind:"wall",id:"missing"},orientation:"upright",position:{alongMm:100},elevation:{reference:"floor",anchor:"bottom",offsetMm:100},source:"manual"}};
  const project={...f.project,schemeObjects:f.project.schemeObjects.map(item=>item.id===object.id?object:item)};
  const before=JSON.stringify(project);
  assert.throws(()=>m.moveDrawingSelection(project,group(f),{x:100,y:200}));
  assert.equal(JSON.stringify(project),before);
});
test("правка вещи сохраняет все optional-данные, но не переносит геометрию прежней формы",()=>{
  const f=fixture(),object={...f.thing,curtainSide:"left",curtainInstallation:{span:{kind:"body"}},clearance:{verified:true},futureOptional:{must:"survive"}};
  const project={...f.project,schemeObjects:f.project.schemeObjects.map(item=>item.id===object.id?object:item)};
  const result=m.updateDrawingSelection(project,group(f),{object:{depthMm:300}});
  const kept=m.findSchemeObject(result.project,object.id);
  for(const key of ["curtainSide","curtainInstallation","clearance","futureOptional"])assert.deepEqual(kept[key],object[key]);
  const line=m.updateSchemeObject(project,object.id,{shape:"polyline",pointsMm:[{x:100,y:100},{x:200,y:200}],depthMm:200}).schemeObject;
  assert.equal(Object.hasOwn(line,"atMm"),false);assert.equal(Object.hasOwn(line,"widthMm"),false);
});
