import { appAllows, registerPanel, setScreen } from "../app.js";
import { addReviewNote, updateReviewNote, deleteReviewNote, addReviewReply, importReviewNotes, findScheme } from "../model.js";
import { canvasCommit } from "../canvas.js";
import { planToScreen, screenToPlan } from "../render.js";
import { createPlanNav } from "../planNav.js";
import { exportDownload } from "../exporter.js";
import { getSetting, setSetting } from "../store.js";
import { strings, text } from "../strings.js";
import { REVIEW_AUTHOR_SETTING, REVIEW_DRAFT_SETTING, REVIEW_FILE_LIMIT, REVIEW_TEXT_LIMIT,
  REVIEW_PROTOCOL_VERSION, reviewNotesPack, reviewNotesRead, reviewNotesMerge, reviewDraftRecord, reviewDraftForget,
  reviewNotesFileName, reviewProjectFingerprint } from "../reviewNotes.js";
import { VIEW_SLOT_SETTING } from "./viewStart.js";
import { uiEl, uiButton, uiIconLabelButton, uiField, uiModal, uiConfirm, uiDialogDepth, uiTypingTarget, uiCheckRow } from "./ui.js";

export function reviewNoteCenteredView(note, scheme, view, box) {
  if (!note || !scheme || !box || !(box.width > 0) || !(box.height > 0)) return null;
  const at = planToScreen(note, scheme, { ...view, offsetX: 0, offsetY: 0 });
  return { ...view, offsetX: box.width / 2 - at.x, offsetY: box.height / 2 - at.y };
}

function mountReviewNotes(host, api) {
  const { getState, setState, subscribe, notify } = api;
  const area = document.getElementById("canvas-area");
  const canvasHost = document.getElementById("canvas-host");
  if (!area || !canvasHost) return;
  let source = null;
  let draft = { notes: [] };
  let loading = false;
  let generation = 0;
  let author = "";
  let originDate = null;
  let storeWrites = Promise.resolve();
  let pinsShown = true;
  let dialog = null;
  let dialogKind = null;
  let dialogKey = null;
  let dialogBody = null;
  let armed = null;
  let focus = null;
  let space = false;
  let gestureMoved = false;
  let hadPinch = false;
  let conflicts = [];
  let memo = null;
  const pointers = new Map();
  const drafts = new Map();
  const pins = uiEl("div", { class: "review-pins", attrs: { "aria-label": strings.reviewNotes.title } });
  const hint = uiEl("div", { class: "review-place-hint" }, [uiEl("span", { text: strings.reviewNotes.placeHint }),
    uiButton(strings.reviewNotes.cancelPlace, { on: { click: () => cancelPlace() } })]);
  hint.hidden = true;
  area.append(pins, hint);
  const openButton = uiIconLabelButton("review", strings.reviewNotes.open, { class: "ui-btn review-header", on: { click: () => openList() } });
  const countBadge = uiEl("span", { class: "review-header__count", attrs: { "aria-hidden": "true" } });
  openButton.append(countBadge);
  const fileInput = uiEl("input", { type: "file", attrs: { accept: ".json,application/json", hidden: "" } });
  host.replaceChildren(openButton, fileInput);
  const nav = createPlanNav({ getView: () => getState().view, setView: view => setState({ view }),
    box: () => canvasHost.getBoundingClientRect() });

  function viewer() { return getState().app === "view"; }
  function canWrite() { return viewer() ? appAllows("reviewNotes", getState()) : appAllows("editReviewNotes", getState()); }
  function sourceContext() {
    return { updatedAt: originDate || source && source.updatedAt, fingerprint: reviewProjectFingerprint(source) };
  }
  function packet(notes) {
    return { kind: "scheme-review-notes", version: REVIEW_PROTOCOL_VERSION, projectKey: source.key, source: sourceContext(), notes };
  }
  function working() {
    const project = getState().project;
    if (!project) return null;
    if (!viewer() || draft.notes.length === 0) return project;
    if (memo && memo.source === project && memo.draft === draft) return memo.project;
    const result = importReviewNotes(project, packet(draft.notes));
    memo = { source: project, draft, project: result.project };
    return result.project;
  }
  function currentNotes() { return (working()?.reviewNotes || []).filter(note => !note.deleted); }
  function noteByKey(key) { return currentNotes().find(note => note.key === key); }
  function statusText(note) { return note.deleted ? strings.reviewNotes.deleted : note.status === "resolved" ? strings.reviewNotes.resolvedStatus : strings.reviewNotes.openStatus; }
  function dateText(date) {
    return date && Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }) : strings.reviewNotes.unknownDate;
  }
  function sayFailure(error) { notify(error && error.code ? error.message : strings.reviewNotes.readError, "error"); }
  function closeDialog() {
    const previous = dialog;
    dialog = null; dialogBody = null; dialogKind = null; dialogKey = null;
    if (previous) previous.close();
  }
  function buildDialog(kind, key, body) {
    closeDialog();
    dialogKind = kind; dialogKey = key || null; dialogBody = body;
    dialog = uiModal({ title: kind === "reply" ? strings.reviewNotes.replyTitle : strings.reviewNotes.title,
      body, actions: [uiButton(strings.dialog.close, { on: { click: closeDialog } })], onCancel: () => {
        dialog = null; dialogKind = null; dialogBody = null; dialogKey = null;
      } });
    dialog.card.classList.add("review-dialog");
  }

  function persistDraft() {
    const key = source.key;
    const value = draft;
    drafts.set(key, value);
    storeWrites = storeWrites.catch(() => {}).then(async () => {
      const existing = await getSetting(REVIEW_DRAFT_SETTING);
      const result = await setSetting(REVIEW_DRAFT_SETTING, { ...(existing && typeof existing === "object" ? existing : {}), [key]: value });
      if (!result.ok) notify(strings.reviewNotes.noStore, "warning");
      return result;
    }).catch(sayFailure);
    return storeWrites;
  }
  function forgetDraft(projectKey) {
    drafts.delete(projectKey);
    // Serialized after pending writes: an in-flight save must not resurrect a forgotten draft.
    storeWrites = storeWrites.catch(() => {}).then(async () => {
      const existing = await getSetting(REVIEW_DRAFT_SETTING);
      await setSetting(REVIEW_DRAFT_SETTING, reviewDraftForget(existing, projectKey));
    }).catch(sayFailure);
  }
  function apply(result, label, changedNote, options = {}) {
    if (viewer()) {
      draft = reviewDraftRecord(draft, changedNote, options);
      memo = null;
      persistDraft().then(result => { if (result?.ok) notify(strings.reviewNotes.localSaved); });
      render();
      return true;
    }
    const before = getState().project;
    canvasCommit(before, result.project, label);
    return getState().project === result.project;
  }
  function conflictBox(entries) {
    if (entries.length === 0) return null;
    return uiEl("details", { class: "review-conflicts" }, [
      uiEl("summary", { text: text("reviewNotes.conflicts", { count: entries.length }) }),
      ...entries.map(entry => uiEl("div", { class: "review-conflict" }, [
        uiEl("strong", { text: strings.reviewNotes.conflictCurrent }),
        uiEl("p", { text: entry.current.text + (entry.current.status ? " · " + statusText(entry.current) : "") }),
        uiEl("strong", { text: strings.reviewNotes.conflictIncoming }),
        uiEl("p", { text: entry.incoming.text + (entry.incoming.status ? " · " + statusText(entry.incoming) : "") }),
      ])),
    ]);
  }
  function draftConflicts() {
    if (!viewer() || !source || draft.notes.length === 0) return [];
    return reviewNotesMerge(source.reviewNotes || [], draft.notes).conflicts;
  }
  function renderList() {
    if (!dialogBody) return;
    const notes = currentNotes();
    const show = uiEl("input", { type: "checkbox", on: { change: () => { pinsShown = show.checked; renderPins(); } } });
    show.checked = pinsShown;
    const add = uiButton(strings.reviewNotes.add, { class: "ui-btn ui-btn--accent", on: { click: beginPlace } });
    add.disabled = !canWrite() || loading || !source || source.schemes.length === 0;
    const download = uiButton(strings.reviewNotes.download, { on: { click: downloadNotes } });
    download.disabled = loading;
    const upload = uiButton(strings.reviewNotes.upload, { on: { click: () => fileInput.click() } });
    upload.disabled = !canWrite() || loading;
    dialogBody.replaceChildren(uiEl("div", { class: "review-actions" }, [add, download, upload]),
      uiCheckRow(show, strings.reviewNotes.showPins),
      ...(viewer() ? [uiEl("p", { class: "review-help", text: strings.reviewNotes.draftInfo })] : []),
      ...(loading ? [uiEl("p", { text: strings.reviewNotes.loading })] : []),
      ...(conflicts.length || draftConflicts().length ? [conflictBox([...conflicts, ...draftConflicts()])] : []),
      ...(notes.length ? notes.map((note, index) => uiEl("div", { class: "review-row" }, [
        uiButton((index + 1) + ". " + statusText(note) + " · " + note.author, { class: "review-row__open", on: { click: () => openThread(note.key) } }),
        uiEl("p", { class: "review-row__text", text: note.text }),
        uiEl("small", { text: (findScheme(source, note.schemeId)?.name || note.schemeName || strings.reviewNotes.missingScheme) + " · " + dateText(note.createdAt) }),
        uiButton(strings.reviewNotes.goTo, { on: { click: () => jump(note) }, attrs: findScheme(source, note.schemeId) ? {} : { disabled: "" } }),
      ])) : [uiEl("p", { text: strings.reviewNotes.empty })]));
  }
  function openList() {
    if (!source || !appAllows("reviewNotes", getState())) return;
    cancelPlace();
    buildDialog("list", null, uiEl("div", { class: "review-list" }));
    renderList();
  }
  function renderThread() {
    const note = noteByKey(dialogKey);
    if (!note || !dialogBody) { closeDialog(); return; }
    const edit = uiButton(strings.reviewNotes.edit, { on: { click: () => openForm("edit", note.key) } });
    const reply = uiButton(strings.reviewNotes.reply, { on: { click: () => openForm("reply", note.key) } });
    const status = uiButton(note.status === "resolved" ? strings.reviewNotes.reopen : strings.reviewNotes.resolve,
      { on: { click: () => changeStatus(note.key) } });
    const remove = uiButton(strings.reviewNotes.remove, { class: "ui-btn ui-btn--danger", on: { click: () => deleteThread(note.key) } });
    for (const button of [edit, reply, status, remove]) button.disabled = !canWrite() || loading;
    const scheme = findScheme(source, note.schemeId);
    dialogBody.replaceChildren(uiEl("p", { class: "review-note-status", text: statusText(note) + " · " + note.author + " · " + dateText(note.createdAt) }),
      uiEl("p", { class: "review-note-text", text: note.text }),
      uiEl("p", { class: "review-help", text: scheme ? scheme.name : strings.reviewNotes.missingScheme + " · " + note.schemeName }),
      uiEl("p", { class: "review-help", text: text("reviewNotes.source", { date: dateText(note.source?.updatedAt) }) }),
      uiEl("p", { class: "review-help", text: strings.reviewNotes.sourceInfo }),
      uiEl("div", { class: "review-actions" }, [uiButton(strings.reviewNotes.goTo, { on: { click: () => jump(note) }, attrs: scheme ? {} : { disabled: "" } }), edit, status, reply, remove]),
      ...(note.replies || []).map(item => uiEl("div", { class: "review-reply" }, [
        uiEl("small", { text: item.author + " · " + dateText(item.createdAt) }), uiEl("p", { text: item.text }),
      ])),
      ...([...conflicts, ...draftConflicts()].filter(item => item.key === note.key).length ?
        [conflictBox([...conflicts, ...draftConflicts()].filter(item => item.key === note.key))] : []));
  }
  function openThread(key) {
    cancelPlace();
    buildDialog("thread", key, uiEl("div", { class: "review-thread" }));
    renderThread();
  }
  function openForm(kind, key = null, point = null) {
    const captured = getState().project;
    const schemeId = getState().schemeId;
    const held = key ? noteByKey(key) : null;
    closeDialog();
    const textInput = uiEl("textarea", { class: "ui-input review-textarea", value: kind === "edit" ? held.text : "",
      attrs: { rows: "5", maxlength: String(REVIEW_TEXT_LIMIT) } });
    const authorInput = uiEl("input", { class: "ui-input", type: "text", value: kind === "edit" ? held.author : author || (viewer() ? strings.reviewNotes.customer : strings.reviewNotes.engineer), attrs: { maxlength: "120" } });
    const errorLine = uiEl("p", { class: "review-form-error", attrs: { role: "alert" } });
    const submit = uiButton(strings.dialog.save, { class: "ui-btn ui-btn--accent", on: { click: () => {
      if (getState().project !== captured || !canWrite()) { errorLine.textContent = strings.reviewNotes.stale; return; }
      try {
        const project = working();
        const note = key ? project.reviewNotes.find(item => item.key === key) : null;
        if (key && !note) { errorLine.textContent = strings.reviewNotes.stale; return; }
        const input = { text: textInput.value, author: authorInput.value };
        const result = kind === "add" ? addReviewNote(project, { ...input, schemeId, ...point, source: sourceContext() })
          : kind === "reply" ? addReviewReply(project, note.id, input) : updateReviewNote(project, note.id, input);
        if (!apply(result, kind === "add" ? strings.reviewNotes.addHistory : kind === "reply" ? strings.reviewNotes.replyHistory : strings.reviewNotes.editHistory,
          result.note, { preserveProposal: kind === "reply" })) return;
        author = authorInput.value.trim();
        setSetting(REVIEW_AUTHOR_SETTING, author).catch(sayFailure);
        openThread(result.note.key);
      } catch (error) { errorLine.textContent = error.message; }
    } } });
    dialogKind = "form";
    dialog = uiModal({ title: kind === "reply" ? strings.reviewNotes.replyTitle : strings.reviewNotes.title,
      body: uiEl("div", {}, [uiField(strings.reviewNotes.author, authorInput), uiField(kind === "reply" ? strings.reviewNotes.reply : strings.reviewNotes.text, textInput), errorLine]),
      actions: [uiButton(strings.dialog.cancel, { on: { click: closeDialog } }), submit], onCancel: () => { dialog = null; dialogKind = null; } });
    dialog.card.classList.add("review-dialog");
    textInput.focus();
  }
  function changeStatus(key) {
    try {
      const project = working();
      const note = project.reviewNotes.find(item => item.key === key);
      if (!note || !canWrite()) return;
      const result = updateReviewNote(project, note.id, { status: note.status === "resolved" ? "open" : "resolved" });
      apply(result, strings.reviewNotes.editHistory, result.note, { preserveProposal: true, statusChanged: true });
      renderThread();
    } catch (error) { sayFailure(error); }
  }
  async function deleteThread(key) {
    const captured = getState().project;
    const held = noteByKey(key);
    if (!held || !canWrite() || loading) return;
    if (!await uiConfirm({ title: strings.reviewNotes.removeTitle, message: viewer() ? strings.reviewNotes.removeViewerMessage : strings.reviewNotes.removeMessage,
      confirmLabel: strings.reviewNotes.remove })) return;
    if (getState().project !== captured || !canWrite() || noteByKey(key)?.revision !== held.revision) {
      notify(strings.reviewNotes.stale, "warning"); return;
    }
    try {
      const result = deleteReviewNote(working(), held.id);
      if (apply(result, strings.reviewNotes.removeHistory, result.note)) {
        if (focus?.key === key) focus = null;
        conflicts = conflicts.filter(item => item.key !== key);
        openList(); renderPins();
      }
    } catch (error) { sayFailure(error); }
  }
  function downloadNotes() {
    try {
      const project = working();
      // Keep local conflicting proposals in the outgoing file; their source file is not silently lost.
      const notes = viewer() ? reviewNotesMerge(draft.notes, source.reviewNotes || []).notes : project.reviewNotes || [];
      exportDownload(new Blob([reviewNotesPack(project, { notes, source: sourceContext() })], { type: "application/json;charset=utf-8" }), reviewNotesFileName(project));
    } catch (error) { sayFailure(error); }
  }
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    const captured = getState().project;
    fileInput.value = "";
    if (!file || !captured || !canWrite()) return;
    try {
      if (file.size > REVIEW_FILE_LIMIT) throw Object.assign(new Error(strings.reviewNotes.badFormat), { code: "reviewFormat" });
      const input = reviewNotesRead(await file.text(), captured.key);
      if (getState().project !== captured) { notify(strings.reviewNotes.stale, "warning"); return; }
      const project = working();
      const result = importReviewNotes(project, input);
      conflicts = result.conflicts;
      if (viewer()) {
        const before = new Map((project.reviewNotes || []).map(note => [note.key, note]));
        for (const note of result.project.reviewNotes || []) if (before.get(note.key) !== note) draft = reviewDraftRecord(draft, note);
        if (result.changed) { memo = null; persistDraft(); }
      } else if (result.changed) canvasCommit(captured, result.project, strings.reviewNotes.importHistory);
      notify(text("reviewNotes.imported", { added: result.added, updated: result.updated, replies: result.repliesAdded }));
      openList();
      renderPins();
    } catch (error) { sayFailure(error); }
  });

  function jump(note) {
    if (!findScheme(source, note.schemeId)) { notify(strings.reviewNotes.missingScheme); return; }
    closeDialog(); cancelPlace();
    focus = { key: note.key, schemeId: note.schemeId, projectKey: source.key };
    setScreen("scheme");
    setState({ schemeId: note.schemeId, selectedMarkIds: [], selectedOutlineId: null });
    centerFocus();
  }
  function centerFocus() {
    if (!focus || source?.key !== focus.projectKey || getState().schemeId !== focus.schemeId) return;
    const note = noteByKey(focus.key);
    const scheme = findScheme(source, focus.schemeId);
    const view = reviewNoteCenteredView(note, scheme, getState().view, canvasHost.getBoundingClientRect());
    if (view) setState({ view });
  }
  function beginPlace() {
    if (!source || !canWrite() || loading) return;
    closeDialog();
    setScreen("scheme");
    setState({ mode: "select", measuring: false, selectedMarkIds: [], selectedOutlineId: null });
    armed = { project: getState().project, schemeId: getState().schemeId };
    hint.hidden = false;
    canvasHost.classList.add("review-placing");
  }
  function cancelPlace() {
    armed = null; pointers.clear(); nav.dragEnd(); nav.pinchEnd(); hint.hidden = true;
    canvasHost.classList.remove("review-placing");
  }
  function localPoint(event) {
    const box = canvasHost.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }
  function swallow(event) { event.preventDefault(); event.stopImmediatePropagation(); }
  area.addEventListener("pointerdown", event => {
    focus = null;
    if (!armed || uiDialogDepth() > 0 || !canvasHost.contains(event.target) || event.button > 0 || event.shiftKey || space) return;
    swallow(event);
    const point = localPoint(event);
    if (pointers.size === 0) { gestureMoved = false; hadPinch = false; nav.dragStart(point, { touch: event.pointerType === "touch" }); }
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) { hadPinch = true; nav.pinchStart(pointers.values()); }
    try { area.setPointerCapture(event.pointerId); } catch { /* Pointer capture is optional for synthetic events. */ }
  }, true);
  area.addEventListener("pointermove", event => {
    if (!pointers.has(event.pointerId)) return;
    swallow(event);
    const point = localPoint(event);
    pointers.set(event.pointerId, point);
    if (pointers.size > 1) nav.pinchMove(pointers.values());
    else gestureMoved = nav.dragMove(point) || gestureMoved;
  }, true);
  function release(event) {
    if (!pointers.has(event.pointerId)) return;
    swallow(event);
    pointers.delete(event.pointerId);
    const moved = nav.dragEnd() || gestureMoved;
    if (pointers.size < 2) nav.pinchEnd();
    if (pointers.size || moved || hadPinch || event.type === "pointercancel" || !armed) return;
    const held = armed;
    const state = getState();
    const scheme = findScheme(state.project, held.schemeId);
    if (state.project !== held.project || state.schemeId !== held.schemeId || !scheme) { cancelPlace(); return; }
    const point = screenToPlan(localPoint(event), scheme, state.view);
    if (point.x < 0 || point.y < 0 || point.x > 1 || point.y > 1) { notify(strings.reviewNotes.invalidNote, "warning"); return; }
    cancelPlace();
    openForm("add", null, point);
  }
  area.addEventListener("pointerup", release, true);
  area.addEventListener("pointercancel", release, true);
  area.addEventListener("wheel", () => { focus = null; }, { capture: true, passive: true });
  area.addEventListener("click", event => { if (armed && canvasHost.contains(event.target)) swallow(event); }, true);
  area.addEventListener("dblclick", event => { if (armed && canvasHost.contains(event.target)) swallow(event); }, true);
  document.addEventListener("keydown", event => {
    if (uiTypingTarget(event.target) || uiDialogDepth() > 0) return;
    if (event.code === "Space") space = true;
    if (event.key === "Escape" && armed) { swallow(event); cancelPlace(); }
  }, true);
  document.addEventListener("keyup", event => { if (event.code === "Space") space = false; }, true);
  window.addEventListener("blur", () => { space = false; pointers.clear(); nav.dragEnd(); nav.pinchEnd(); });

  function renderPins() {
    const state = getState();
    pins.hidden = !pinsShown || !source || state.screen !== "scheme" || loading;
    if (pins.hidden) { pins.replaceChildren(); return; }
    const scheme = findScheme(source, state.schemeId);
    if (!scheme) { pins.replaceChildren(); return; }
    pins.replaceChildren(...currentNotes().map((note, index) => ({ note, number: index + 1 }))
      .filter(({ note }) => note.schemeId === scheme.id).map(({ note, number }) => {
        const point = planToScreen(note, scheme, state.view);
        const label = text("reviewNotes.pointTitle", { number, text: note.text });
        const pin = uiButton(String(number), { class: "review-pin" + (note.status === "resolved" ? " is-resolved" : ""), title: label,
          attrs: { "aria-label": label }, on: { click: event => { event.stopPropagation(); openThread(note.key); } } });
        pin.style.left = point.x + "px"; pin.style.top = point.y + "px";
        return pin;
      }));
  }
  function render() {
    const state = getState();
    host.hidden = !appAllows("reviewNotes", state);
    openButton.disabled = !state.project;
    const count = currentNotes().length;
    countBadge.textContent = count ? "(" + count + ")" : "";
    countBadge.hidden = !count;
    const label = strings.reviewNotes.open + (count ? " (" + count + ")" : "");
    openButton.title = label;
    openButton.setAttribute("aria-label", label);
    renderPins();
    if (dialogKind === "list") renderList();
    if (dialogKind === "thread") renderThread();
  }
  async function loadFor(project) {
    const token = ++generation;
    source = project; memo = null; conflicts = []; originDate = null;
    draft = drafts.get(project?.key) || { notes: [] };
    loading = Boolean(project && viewer());
    render();
    if (!project) return;
    try {
      await storeWrites;
      const [all, savedAuthor, slot] = await Promise.all([viewer() ? getSetting(REVIEW_DRAFT_SETTING) : null,
        getSetting(REVIEW_AUTHOR_SETTING), viewer() ? getSetting(VIEW_SLOT_SETTING) : null]);
      if (token !== generation || getState().project?.key !== project.key) return;
      if (typeof savedAuthor === "string") author = savedAuthor;
      if (slot && slot.id === project.id && slot.madeAt) originDate = slot.madeAt;
      if (viewer() && !drafts.has(project.key) && all && Object.hasOwn(all, project.key)) {
        const stored = all[project.key];
        const checked = reviewNotesRead(packet(Array.isArray(stored?.notes) ? stored.notes : []), project.key);
        draft = { notes: checked.notes }; drafts.set(project.key, draft);
      }
    } catch (error) { sayFailure(error); }
    finally { if (token === generation) { loading = false; render(); } }
  }
  subscribe((state, changed) => {
    if ("project" in changed && (viewer() || state.project?.key !== source?.key || state.project?.id !== source?.id)) {
      if (viewer() && !state.project && source?.key) forgetDraft(source.key);
      cancelPlace(); closeDialog(); focus = null; loadFor(state.project); return;
    }
    if ("project" in changed) { source = state.project; memo = null; }
    if (armed && (state.project !== armed.project || state.schemeId !== armed.schemeId || state.screen !== "scheme")) cancelPlace();
    if (focus && "schemeImage" in changed) { centerFocus(); focus = null; }
    if ("view" in changed && pointers.size === 0 && !focus) renderPins();
    if (["project", "schemeId", "screen", "view", "layout"].some(key => key in changed)) render();
  });
  if (typeof ResizeObserver === "function") new ResizeObserver(renderPins).observe(canvasHost);
  loadFor(getState().project);
}

registerPanel("header-review", mountReviewNotes);
