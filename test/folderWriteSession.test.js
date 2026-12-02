import test from "node:test";
import assert from "node:assert/strict";
import { createProject } from "../src/model.js";
import { autosaveBaseProject, autosaveForget, autosavePickFolder, autosaveStatus, autosaveWrite } from "../src/autosave.js";

function delayedFolder(name) {
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const writing = new Promise(resolve => { started = resolve; });
  const files = new Map();
  return {
    name, files, writing, release,
    queryPermission: async () => "granted",
    async getFileHandle(filename) {
      return {
        getFile: async () => files.get(filename),
        createWritable: async () => {
          let contents;
          return {
            write: async blob => { contents = blob; },
            close: async () => {
              started();
              const error = await gate;
              if (error) throw error;
              contents.lastModified = Date.now();
              files.set(filename, contents);
            },
          };
        },
      };
    },
  };
}

test("поздний отказ старой папки не отзывает доступ и не завершает запись новой", async () => {
  const previousWindow = globalThis.window;
  const first = delayedFolder("Одинаковое имя");
  const second = delayedFolder("Одинаковое имя");
  let chosen = first;
  globalThis.window = { showDirectoryPicker: async () => chosen };
  const oldProject = createProject({ name: "Старый снимок" });
  const currentProject = createProject({ name: "Текущий снимок" });
  try {
    await autosavePickFolder();
    const oldWrite = autosaveWrite(oldProject);
    await first.writing;
    chosen = second;
    await autosavePickFolder();
    const currentWrite = autosaveWrite(currentProject);
    await second.writing;
    first.release(new DOMException("Access revoked", "NotAllowedError"));
    assert.equal((await oldWrite).reason, "folderChanged");
    assert.equal(autosaveStatus().busy, true, "старый finally завершил новую запись");
    assert.equal(autosaveStatus().permission, "granted");
    assert.equal(autosaveStatus().error, null);
    second.release();
    const result = await currentWrite;
    assert.equal(result.ok, true);
    assert.equal(result.epoch, autosaveStatus().epoch);
    assert.equal(autosaveStatus().busy, false);
    assert.equal(autosaveBaseProject(), currentProject);
    assert.equal(first.files.size, 0);
    assert.equal(second.files.size, 1);
  } finally {
    first.release(); second.release();
    await autosaveForget();
    globalThis.window = previousWindow;
  }
});
