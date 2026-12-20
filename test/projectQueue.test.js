import test from "node:test";
import assert from "node:assert/strict";
import {createProject} from "../src/model.js";
import {scheduleProjectSave,flushProjectSave,projectSavePending,loadProject,deleteProject} from "../src/store.js";

test("отложенные локальные записи независимы, повторный выбор сразу читает последнюю редакцию", async () => {
  const a = createProject({name:"A"}), b = createProject({name:"B"});
  scheduleProjectSave(a);
  scheduleProjectSave(b);
  scheduleProjectSave({...a, name:"A2"});
  assert.equal((await loadProject(a.id)).name,"A2");
  assert.ok(projectSavePending());
  await flushProjectSave();
  assert.equal((await loadProject(b.id)).name,"B");
  assert.equal(projectSavePending(),false);
});

test("после удаления ни таймер, ни начавшаяся запись не возвращают объект", async () => {
  const project = createProject();
  scheduleProjectSave(project);
  const started = flushProjectSave(project.id);
  scheduleProjectSave({...project,name:"поздняя правка"});
  await deleteProject(project.id);
  await started;
  await flushProjectSave();
  assert.equal(await loadProject(project.id), null);
});
