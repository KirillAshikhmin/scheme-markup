import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/model.js";
import {packProject,unpackProject} from "../src/projectFile.js";
import {canvasCommitKind,canvasCommitAllowed} from "../src/canvas.js";
import {appAllows} from "../src/app.js";
import {mergeProjects} from "../src/merge.js";

function metadataFixture() {
  const s=M.addScheme(M.createProject({name:"Обсуждение"}),{name:"Схема",width:1000,height:500});
  const a=M.addMark(s.project,{schemeId:s.scheme.id,typeId:s.project.markTypes.find(t=>t.code==="Р").id,points:[{x:.3,y:.4}]});
  return {project:a.project,schemeId:s.scheme.id};
}
function note(p,schemeId,text="Передвинуть розетку") {
  assert.equal(typeof M.addReviewNote,"function");
  return M.addReviewNote(p,{schemeId,x:.2,y:.3,text,author:"Заказчик"});
}
test("замечания и виды имеют отдельные пространства id и формат 10 только при наличии данных",async()=>{
  const s=metadataFixture();
  assert.equal(M.projectFormatVersion(s.project),9);
  const a=note(s.project,s.schemeId);
  assert.equal(a.note.id,"1");
  assert.equal(M.projectFormatVersion(a.project),10);
  const replied=M.addReviewReply(a.project,a.note.id,{text:"Учтено",author:"Инженер"});
  assert.equal(replied.reply.id,"1");
  const read=await unpackProject(await packProject(replied.project,new Map()));
  assert.deepEqual(read.project.marks,s.project.marks);
  assert.deepEqual(read.project.reviewNotes,replied.project.reviewNotes);
  assert.equal(read.project.formatVersion,10);
  const old=(await unpackProject(await packProject(s.project,new Map()))).project;
  assert.deepEqual(old.marks,s.project.marks);
  assert.equal(Object.hasOwn(old,"reviewNotes"),false);
  assert.equal(Object.hasOwn(old,"savedViews"),false);
});
test("правка замечаний не запускает геометрическую автоматику и не открывает чертёж в просмотре",()=>{
  const s=metadataFixture(),a=note(s.project,s.schemeId);
  assert.equal(canvasCommitKind(s.project,a.project),"metadata");
  const editor={app:"edit",layout:"desktop",simRunning:true};
  assert.equal(canvasCommitAllowed(editor,s.project,a.project),true);
  assert.equal(canvasCommitAllowed({app:"view",layout:"desktop"},s.project,a.project),false);
  assert.equal(canvasCommitKind(s.project,{...a.project,name:"Подмена"}),"marks");
  assert.equal(canvasCommitKind(s.project,{...a.project,counters:{...a.project.counters,"Р":100}}),"marks");
  for(const layout of ["desktop","mobile"]) {
    assert.equal(appAllows("reviewNotes",{app:"view",layout}),true);
    assert.equal(appAllows("editReviewNotes",{app:"view",layout}),false);
    assert.equal(appAllows("editSavedViews",{app:"view",layout}),false);
  }
});
test("слияние замечаний по ключам сохраняет ответы обеих сторон и не задваивает запись без предка",()=>{
  const s=metadataFixture(),a=note(s.project,s.schemeId);
  const ours=M.addReviewReply(a.project,a.note.id,{text:"Ответ A",author:"А"}).project;
  const theirs=M.addReviewReply(a.project,a.note.id,{text:"Ответ B",author:"Б"}).project;
  const merged=mergeProjects(ours,theirs).project;
  assert.equal(merged.reviewNotes.length,1);
  assert.equal(merged.reviewNotes[0].replies.length,2);
  assert.equal(new Set(merged.reviewNotes[0].replies.map(v=>v.id)).size,2);
  assert.equal(mergeProjects(merged,theirs).project.reviewNotes[0].replies.length,2);
  assert.deepEqual(merged.marks,s.project.marks);
});
test("новые замечания с одинаковым локальным id не теряются, конфликт статуса виден",()=>{
  const s=metadataFixture();
  const a=note(s.project,s.schemeId,"Первое"),b=note(s.project,s.schemeId,"Второе");
  const merged=mergeProjects(a.project,b.project).project;
  assert.equal(merged.reviewNotes.length,2);
  assert.equal(new Set(merged.reviewNotes.map(v=>v.id)).size,2);
  const ours=M.updateReviewNote(a.project,a.note.id,{text:"Правка А"}).project;
  const theirs=M.updateReviewNote(a.project,a.note.id,{text:"Правка Б",status:"resolved"}).project;
  const conflict=mergeProjects(ours,theirs,a.project);
  assert.equal(conflict.project.reviewNotes.length,1);
  assert.ok(conflict.conflicts.some(v=>v.entity==="reviewNotes"));
});
