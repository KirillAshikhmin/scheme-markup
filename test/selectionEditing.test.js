import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/model.js";

function selectionEditingFixture() {
  const s = M.addScheme(M.createProject({name:"Групповая правка"}), {name:"План",width:1000,height:500});
  let project=s.project;
  const ids=[];
  for(const x of [.2,.4,.7]) {
    const added=M.addMark(project,{schemeId:s.scheme.id,typeId:project.markTypes.find(t=>t.code==="Р").id,points:[{x,y:.4}]});
    project=added.project; ids.push(added.mark.id);
  }
  return {project,ids,schemeId:s.scheme.id};
}
test("общие свойства различают общую и разную эффективную высоту",()=>{
  const s=selectionEditingFixture();
  const p=M.updateMark(s.project,s.ids[0],{heightAboveFloor:450,location:"У двери"}).project;
  assert.equal(typeof M.selectionProperties,"function");
  const got=M.selectionProperties(p,s.ids);
  assert.equal(got.fields.typeId.mixed,false);
  assert.equal(got.fields.heightAboveFloor.mixed,true);
  assert.equal(got.fields.location.mixed,true);
  assert.equal(got.count,3);
});
test("пакет меняет только явно названные поля, исходный снимок и номера целы",()=>{
  const s=selectionEditingFixture();
  const p=M.updateMark(s.project,s.ids[0],{heightAboveFloor:450,location:"Своё место"}).project;
  const before=structuredClone(p);
  assert.equal(typeof M.updateSelectedMarks,"function");
  const after=M.updateSelectedMarks(p,[...s.ids,s.ids[0]],{heightAboveFloor:900}).project;
  assert.deepEqual(p,before);
  assert.deepEqual(after.marks.map(m=>m.heightAboveFloor),[900,900,900]);
  assert.equal(after.marks[0].location,"Своё место");
  assert.deepEqual(after.marks.map(m=>[m.id,m.number,m.points]),p.marks.map(m=>[m.id,m.number,m.points]));
  assert.equal(M.updateSelectedMarks(p,s.ids,{}).project,p);
});
test("пакет отвергается целиком при пропавшей метке, чужой схеме или неверном поле",()=>{
  const s=selectionEditingFixture(), before=structuredClone(s.project);
  assert.equal(typeof M.updateSelectedMarks,"function");
  assert.throws(()=>M.updateSelectedMarks(s.project,[s.ids[0],"missing"],{heightAboveFloor:400}));
  assert.throws(()=>M.updateSelectedMarks(s.project,s.ids,{heightAboveFloor:-1}));
  assert.throws(()=>M.updateSelectedMarks(s.project,s.ids,{points:[{x:0,y:0}]}));
  const other=M.addScheme(s.project,{name:"Другой",width:500,height:500});
  const mark=M.addMark(other.project,{schemeId:other.scheme.id,typeId:s.project.marks[0].typeId,points:[{x:.3,y:.3}]});
  assert.throws(()=>M.updateSelectedMarks(mark.project,[s.ids[0],mark.mark.id],{location:"Х"}));
  assert.deepEqual(s.project,before);
});
test("помещение назначается явно, пустое убирает назначение",()=>{
  const s=selectionEditingFixture(), room=M.addRoom(s.project,{name:"Комната"});
  assert.equal(typeof M.updateSelectedMarks,"function");
  const p=M.updateSelectedMarks(room.project,s.ids,{roomId:room.room.id}).project;
  assert.ok(p.marks.every(m=>m.roomId===room.room.id&&m.roomManual));
  assert.ok(M.updateSelectedMarks(p,s.ids,{roomId:""}).project.marks.every(m=>!m.roomId&&m.roomManual));
  assert.throws(()=>M.updateSelectedMarks(p,s.ids,{roomId:"missing"}));
});
test("смена типа даёт уникальные номера через существующее правило и не меняет геометрию",()=>{
  const s=selectionEditingFixture();
  const type=s.project.markTypes.find(t=>t.code==="В");
  assert.equal(typeof M.updateSelectedMarks,"function");
  const p=M.updateSelectedMarks(s.project,s.ids,{typeId:type.id}).project;
  assert.equal(new Set(p.marks.map(m=>m.number)).size,3);
  assert.ok(p.marks.every(m=>m.typeId===type.id));
  assert.deepEqual(p.marks.map(m=>m.points),s.project.marks.map(m=>m.points));
  assert.throws(()=>M.updateSelectedMarks(s.project,s.ids,{typeId:s.project.markTypes.find(t=>t.kind==="line").id}));
});
test("назначение оборудования сохраняет связи существующей единицы и не дублирует её",()=>{
  const s=selectionEditingFixture();
  const a=M.addEquipment(s.project,{name:"Прибор A"}), b=M.addEquipment(a.project,{name:"Прибор B"});
  const placed=M.addPlacement(b.project,{markId:s.ids[0],equipmentId:a.equipment.id,links:[s.ids[1]]});
  assert.equal(typeof M.updateSelectedMarks,"function");
  const p=M.updateSelectedMarks(placed.project,s.ids,{equipmentId:b.equipment.id}).project;
  assert.equal(p.placements.length,3);
  assert.equal(p.placements[0].id,placed.placement.id);
  assert.deepEqual(p.placements[0].links,[s.ids[1]]);
  assert.ok(p.placements.every(v=>v.equipmentId===b.equipment.id));
  const double=M.addPlacement(placed.project,{markId:s.ids[1],equipmentId:a.equipment.id});
  const triple=M.addPlacement(double.project,{markId:s.ids[1],equipmentId:a.equipment.id});
  assert.throws(()=>M.updateSelectedMarks(triple.project,s.ids,{equipmentId:b.equipment.id}));
  assert.equal(triple.project.placements.length,3);
});
test("комментарий допускает расположение, но отвергает высоту и оборудование",()=>{
  const s=selectionEditingFixture();
  const type={id:M.COMMENT_TYPE_ID};
  const a=M.addMark(s.project,{schemeId:s.schemeId,typeId:type.id,kind:"comment",points:[{x:.1,y:.1}]});
  assert.equal(typeof M.updateSelectedMarks,"function");
  assert.throws(()=>M.updateSelectedMarks(a.project,[s.ids[0],a.mark.id],{heightAboveFloor:300}));
  assert.equal(M.updateSelectedMarks(a.project,[s.ids[0],a.mark.id],{location:"Текст"}).project.marks.find(m=>m.id===a.mark.id).location,"Текст");
});

import * as selectionPanel from "../src/panels/selection.js";
test("общий выбор типа содержит сами типы из категорий, а не безымянные группы",()=>{
  const s=selectionEditingFixture();
  assert.equal(typeof selectionPanel.selectionEditTypeChoices,"function");
  const choices=selectionPanel.selectionEditTypeChoices(s.project,"point");
  assert.ok(choices.length>20);
  assert.ok(choices.some(([id,label])=>id===s.project.marks[0].typeId&&label.startsWith("Р · ")));
  assert.ok(choices.every(([id,label])=>typeof id==="string"&&!label.includes("undefined")&&M.typeKindOf(s.project,id)==="point"));
});
