import test from "node:test";
import assert from "node:assert/strict";
import {createProject} from "../src/model.js";
import {putImage, getImage, sweepOrphanImages, STORE_IMAGE_GRACE_MS, scheduleProjectSave,flushProjectSave,projectSavePending,loadProject,deleteProject} from "../src/store.js";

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

test("уборка учитывает снимок из очереди до подтверждения записи", async t => {
  const blob = new Blob(["план"]);
  const imageId = await putImage(blob);
  const unused = await putImage(blob);
  const project = {...createProject(),schemes:[{imageId}]};
  scheduleProjectSave(project);
  const future = Date.now() + STORE_IMAGE_GRACE_MS + 1000;
  t.mock.method(Date,"now",() => future);
  try {
    await sweepOrphanImages([createProject()]);
    assert.equal(await getImage(imageId),blob);
    assert.equal(await getImage(unused),null);
  } finally { await flushProjectSave(); }
});
