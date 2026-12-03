import { strings } from "../strings.js";
const PROJECT_FILE_DROP_ZIP_TYPES = new Set(["application/zip", "application/x-zip", "application/x-zip-compressed"]);

function projectFileDropIsZip(file) {
  const mime = String(file.type || "").split(";", 1)[0].trim().toLowerCase();
  return /\.zip$/i.test(file.name || "") || PROJECT_FILE_DROP_ZIP_TYPES.has(mime);
}

/** A dropped archive uses the existing import dialog; image drops keep their own handlers. */
export function mountProjectFileDrop(options) {
  const { target, canOpen, openFile, notify } = options;
  const isDialogOpen = options.isDialogOpen || (() => false);
  const onArchiveDrop = options.onArchiveDrop || (() => {});
  let busy = false;
  function onDragOver(event) {
    const transfer = event.dataTransfer;
    if (!transfer || !Array.from(transfer.types || []).includes("Files")) return;
    event.preventDefault();
    transfer.dropEffect = canOpen() && !busy && !isDialogOpen() ? "copy" : "none";
  }
  async function onDrop(event) {
    const files = Array.from(event.dataTransfer?.files || []);
    if (!files.some(projectFileDropIsZip)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    onArchiveDrop();
    if (!canOpen()) return;
    if (files.length !== 1) { notify(strings.file.dropOneArchive, "warning"); return; }
    if (busy || isDialogOpen()) { notify(strings.file.dropBusy, "warning"); return; }
    busy = true;
    try { await openFile(files[0]); }
    catch { notify(strings.file.dropFailed, "error"); }
    finally { busy = false; }
  }
  target.addEventListener("dragover", onDragOver, true);
  target.addEventListener("drop", onDrop, true);
  return () => {
    target.removeEventListener("dragover", onDragOver, true);
    target.removeEventListener("drop", onDrop, true);
  };
}
