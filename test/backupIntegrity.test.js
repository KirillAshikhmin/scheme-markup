import test from "node:test";
import assert from "node:assert/strict";
import { addScheme, createProject } from "../src/model.js";
import { packProject, verifyProjectFile, unpackProject } from "../src/projectFile.js";
import { adoptLoadedProject } from "../src/autosave.js";

test("отсутствие хотя бы одного плана блокирует сохранение, сверку и замену", async () => {
  let project = createProject();
  for (const id of ["one","two"]) project = addScheme(project,{name:id,imageId:id,width:100,height:100}).project;
  const images = new Map([["one",new Blob(["1"])],["two",new Blob(["2"])]]);
  const zip = await packProject(project,images);
  images.delete("two");
  await assert.rejects(packProject(project,images,{verify:false}),/two/);
  await assert.rejects(verifyProjectFile(zip,project,images),/two/);
  assert.throws(()=>adoptLoadedProject({project,images},{mode:"replace",currentId:"old"}),/two/);
  images.set("two",new Blob([]));
  await assert.rejects(packProject(project,images),/two/);
  assert.equal((await unpackProject(zip)).images.size,2);
});
test("чертёж без подложки по-прежнему выгружается", async () => {
  const {project} = addScheme(createProject(),{name:"План"});
  assert.equal((await unpackProject(await packProject(project))).images.size,0);
});

test("устаревший редактор не перезаписывает будущую версию из базы", async () => {
  const {projectsMigrateStored} = await import("../src/panels/projects.js");
  const current = createProject();
  assert.throws(() => projectsMigrateStored({...current,formatVersion:999}),{code:"futureVersion"});
  const loaded = projectsMigrateStored(current);
  assert.equal(projectsMigrateStored(loaded),loaded);
});
