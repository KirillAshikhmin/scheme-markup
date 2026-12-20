import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertPublishFiles } from "../build.js";

test("публикация отвергает архив даже во вложенной папке и сохраняет файл", async t => {
  const dir = await mkdtemp(join(tmpdir(),"scheme-publish-"));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await mkdir(join(dir,"assets"));
  await writeFile(join(dir,"index.html"),"ok");
  const list = new Set(["index.html"]);
  await assertPublishFiles(dir,list);
  await writeFile(join(dir,"assets","test.zip"),"private");
  await assert.rejects(assertPublishFiles(dir,list),/Посторонний файл/);
  await assert.rejects(assertPublishFiles(dir,list),/Посторонний файл/);
});
