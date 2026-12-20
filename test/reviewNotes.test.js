import test from "node:test";
import assert from "node:assert/strict";
import * as model from "../src/model.js";

function base() {
  return model.addScheme(model.createProject(), { name: "План", width: 2000, height: 1000 }).project;
}
function input(project, extra = {}) {
  return { schemeId: project.schemes[0].id, x: 0.25, y: 0.7, text: "Перенести точку", author: "Заказчик", ...extra };
}

test("замечание получает свой номер и устойчивый ключ, исходный проект не изменяется", () => {
  const before = base();
  const saved = JSON.stringify(before);
  const result = model.addReviewNote?.(before, input(before));
  assert.equal(result?.project?.reviewNotes?.length, 1);
  assert.equal(result.note.id, "1");
  assert.ok(result.note.key);
  assert.equal(result.note.schemeName, "План");
  assert.equal(result.note.status, "open");
  assert.equal(JSON.stringify(before), saved);
});

test("неверная точка и пустой текст не создают частичной записи", () => {
  const project = base();
  for (const extra of [{ x: -0.1 }, { y: Infinity }, { x: 1.01 }, { text: " " }, { author: " " }, { schemeId: "gone" }]) {
    assert.throws(() => model.addReviewNote(project, input(project, extra)));
  }
  assert.equal(project.reviewNotes, undefined);
});

test("редактирование статуса не меняет координаты и создаёт ссылку на исходную редакцию", () => {
  const created = model.addReviewNote(base(), input(base()));
  const result = model.updateReviewNote(created.project, created.note.id, { status: "resolved" });
  assert.equal(result.note.baseRevision, created.note.revision);
  assert.notEqual(result.note.revision, created.note.revision);
  assert.equal(result.note.x, 0.25);
  assert.equal(result.note.status, "resolved");
  assert.throws(() => model.updateReviewNote(result.project, result.note.id, { schemeId: "7" }));
});

test("ответ получает отдельный числовой id и ключ доставки", () => {
  const project = base();
  const created = model.addReviewNote(project, input(project));
  const answered = model.addReviewReply(created.project, created.note.id, { text: "Готово", author: "Инженер" });
  assert.equal(answered.reply.id, "1");
  assert.ok(answered.reply.key);
  assert.equal(answered.note.replies.length, 1);
  assert.equal(created.note.replies.length, 0);
  assert.equal(answered.note.revision, created.note.revision);
});

test("удалённая схема оставляет текст и имя плана замечания читаемыми", () => {
  const project = base();
  const created = model.addReviewNote(project, input(project));
  const removed = model.deleteScheme(created.project, project.schemes[0].id).project;
  assert.equal(removed.reviewNotes[0].text, "Перенести точку");
  assert.equal(removed.reviewNotes[0].schemeName, "План");
  assert.equal(removed.schemes.length, 0);
});

test("JSON повторяется без новых заметок, ответов, номера и updatedAt", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const created = model.addReviewNote(project, input(project));
  const answered = model.addReviewReply(created.project, created.note.id, { text: "Проверено", author: "Автор" });
  const pack = reviewNotesRead(reviewNotesPack(answered.project), project.key);
  const first = model.importReviewNotes(project, pack);
  const second = model.importReviewNotes(first.project, pack);
  assert.equal(first.added, 1);
  assert.equal(first.project.reviewNotes[0].replies.length, 1);
  assert.equal(second.project, first.project);
  assert.equal(second.changed, false);
  assert.equal(second.conflicts.length, 0);
});

test("импорт чужого проекта, неизвестного протокола и невалидной записи атомарно отклоняется", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const created = model.addReviewNote(project, input(project));
  const raw = JSON.parse(reviewNotesPack(created.project));
  assert.throws(() => reviewNotesRead(raw, "other-project"), { code: "reviewForeignProject" });
  assert.throws(() => reviewNotesRead({ ...raw, version: 99 }, project.key), { code: "reviewFormat" });
  const malformed = { ...raw, notes: [...raw.notes, { ...raw.notes[0], key: "other", x: 4 }] };
  assert.throws(() => model.importReviewNotes(project, malformed));
  assert.equal(project.reviewNotes, undefined);
});

test("старый файл не возвращает исправленное замечание в открытое", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const raw = reviewNotesRead(reviewNotesPack(made.project), project.key);
  const resolved = model.updateReviewNote(made.project, made.note.id, { status: "resolved" }).project;
  const imported = model.importReviewNotes(resolved, raw);
  assert.equal(imported.project, resolved);
  assert.equal(imported.project.reviewNotes[0].status, "resolved");
});

test("две независимые правки текста сохраняют инженерную и сообщают конфликт", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const ours = model.updateReviewNote(made.project, made.note.id, { text: "Вариант инженера" }).project;
  const theirs = model.updateReviewNote(made.project, made.note.id, { text: "Вариант заказчика" }).project;
  const result = model.importReviewNotes(ours, reviewNotesRead(reviewNotesPack(theirs), project.key));
  assert.equal(result.project.reviewNotes[0].text, "Вариант инженера");
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].incoming.text, "Вариант заказчика");
});

test("ответы двух сторон объединяются даже при конфликте текста", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  let ours = model.updateReviewNote(made.project, made.note.id, { text: "Наш" }).project;
  ours = model.addReviewReply(ours, made.note.id, { text: "Ответ А", author: "А" }).project;
  let theirs = model.updateReviewNote(made.project, made.note.id, { text: "Чужой" }).project;
  theirs = model.addReviewReply(theirs, made.note.id, { text: "Ответ Б", author: "Б" }).project;
  const pack = reviewNotesRead(reviewNotesPack(theirs), project.key);
  const first = model.importReviewNotes(ours, pack);
  assert.deepEqual(first.project.reviewNotes[0].replies.map(reply => reply.text), ["Ответ А", "Ответ Б"]);
  assert.equal(new Set(first.project.reviewNotes[0].replies.map(reply => reply.id)).size, 2);
  assert.equal(model.importReviewNotes(first.project, pack).project, first.project);
});

test("доставка одного ответа с другим содержимым не перезаписывает прочитанный ответ", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const ours = model.addReviewReply(made.project, made.note.id, { text: "Сохранён", author: "А" }).project;
  const raw = JSON.parse(reviewNotesPack(ours));
  raw.notes[0].replies[0].text = "Подмена";
  const result = model.importReviewNotes(ours, reviewNotesRead(raw, project.key));
  assert.equal(result.project, ours);
  assert.equal(result.conflicts[0].code, "replyConflict");
});

test("номера чужих записей не сталкиваются с локальными, связь со схемой сохраняется", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const ours = model.addReviewNote(project, input(project)).project;
  const theirs = model.addReviewNote(project, input(project, { text: "Другое" })).project;
  const merged = model.importReviewNotes(ours, reviewNotesRead(reviewNotesPack(theirs), project.key)).project;
  assert.deepEqual(merged.reviewNotes.map(note => note.id), ["1", "2"]);
  assert.ok(merged.reviewNotes.every(note => note.schemeId === project.schemes[0].id));
});

test("черновик просмотра совмещается с новой выдачей без записи в проект", async () => {
  const { reviewNotesMerge } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const draft = model.addReviewReply(made.project, made.note.id, { text: "Уточнение", author: "Клиент" }).project;
  const published = model.updateReviewNote(made.project, made.note.id, { status: "resolved" }).project;
  const snapshot = JSON.stringify(published);
  const result = reviewNotesMerge(published.reviewNotes, draft.reviewNotes);
  assert.equal(result.notes[0].status, "resolved");
  assert.equal(result.notes[0].replies[0].text, "Уточнение");
  assert.equal(JSON.stringify(published), snapshot);
});

test("несколько последовательных правок доставляются без ложного конфликта и не оживляют старый файл", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const first = model.updateReviewNote(made.project, made.note.id, { text: "Уточнение" }).project;
  const second = model.updateReviewNote(first, made.note.id, { status: "resolved" }).project;
  const delivered = model.importReviewNotes(made.project, reviewNotesRead(reviewNotesPack(second), project.key));
  assert.equal(delivered.conflicts.length, 0);
  assert.equal(delivered.project.reviewNotes[0].text, "Уточнение");
  assert.equal(delivered.project.reviewNotes[0].status, "resolved");
  const replay = model.importReviewNotes(delivered.project, reviewNotesRead(reviewNotesPack(made.project), project.key));
  assert.equal(replay.project, delivered.project);
  assert.equal(replay.conflicts.length, 0);
});

test("ключ ответа нельзя повторно доставить в другой ветке обсуждения", async () => {
  const { reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const first = model.addReviewNote(project, input(project));
  const answered = model.addReviewReply(first.project, first.note.id, { text: "Один ответ", author: "Автор" });
  const second = model.addReviewNote(answered.project, input(project, { text: "Вторая тема" }));
  const payload = JSON.parse(reviewNotesPack(second.project));
  payload.notes = [{ ...payload.notes[1], replies: [payload.notes[0].replies[0]] }];
  assert.throws(() => model.importReviewNotes(second.project, reviewNotesRead(payload, project.key)));
});

test("переоткрытый файл и ссылка узнают проект и сохраняют замечания с точной доставкой", async () => {
  const { adoptLoadedProject } = await import("../src/autosave.js");
  const { viewLinkStrip } = await import("../src/viewLink.js");
  const { reviewNotesMerge } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project, { x: 0.123456789 }));
  const reopened = adoptLoadedProject({ project: made.project, images: new Map() }).project;
  assert.equal(reopened.key, made.project.key);
  assert.notEqual(reopened.id, made.project.id);
  const shared = viewLinkStrip(made.project);
  assert.equal(shared.reviewNotes[0].key, made.note.key);
  const merged = reviewNotesMerge(made.project.reviewNotes, shared.reviewNotes);
  assert.equal(merged.changed, false);
  assert.equal(merged.conflicts.length, 0);
});

test("центрирование замечания использует независимые ширину и высоту неквадратного плана", async () => {
  const { reviewNoteCenteredView } = await import("../src/panels/reviewNotes.js");
  const view = reviewNoteCenteredView({ x: 0.25, y: 0.7 }, { width: 2000, height: 1000 }, { zoom: 2, offsetX: 20, offsetY: 30 }, { width: 800, height: 600 });
  assert.deepEqual(view, { zoom: 2, offsetX: -600, offsetY: -1100 });
});

test("правка одного клиентского черновика не удаляет локальный конфликт в другом", async () => {
  const { reviewDraftRecord } = await import("../src/reviewNotes.js");
  const original = { notes: [{ key: "one", text: "Несогласованный текст" }, { key: "two", text: "Было" }] };
  const result = reviewDraftRecord(original, { key: "two", text: "Стало" });
  assert.equal(result.notes[0], original.notes[0]);
  assert.equal(result.notes[1].text, "Стало");
  assert.equal(original.notes[1].text, "Было");
});

test("явно забытый проект удаляет только собственный черновик", async () => {
  const review = await import("../src/reviewNotes.js");
  const saved = { first: { notes: [{ key: "one" }] }, second: { notes: [{ key: "two" }] } };
  const result = review.reviewDraftForget?.(saved, "first");
  assert.deepEqual(result, { second: saved.second });
  assert.equal(saved.first.notes[0].key, "one");
  assert.deepEqual(review.reviewDraftForget(null, "first"), {});
});

test("доставка потомка с прежним статусом запоминает его и отвергает позднего предка", async () => {
  const { reviewNotesPack } = await import("../src/reviewNotes.js");
  const project = base();
  const r0 = model.addReviewNote(project, input(project));
  const r1 = model.updateReviewNote(r0.project, r0.note.id, { status: "resolved" });
  const r2 = model.updateReviewNote(r1.project, r1.note.id, { status: "open" });
  const first = model.importReviewNotes(r0.project, reviewNotesPack(r2.project));
  const late = model.importReviewNotes(first.project, reviewNotesPack(r1.project));
  assert.equal(first.project.reviewNotes[0].revision, r2.note.revision);
  assert.equal(late.project.reviewNotes[0].status, "open");
  assert.equal(late.project, first.project);
  assert.equal(late.conflicts.length, 0);
});

test("ответ при конфликте не стирает клиентский вариант текста из черновика и выгрузки", async () => {
  const { reviewDraftRecord, reviewNotesPack, reviewNotesRead } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const local = model.updateReviewNote(made.project, made.note.id, { text: "Клиентский вариант" });
  const engineer = model.updateReviewNote(made.project, made.note.id, { text: "Инженерный вариант" });
  const replied = model.addReviewReply(engineer.project, engineer.note.id, { text: "Обсудим оба", author: "Клиент" });
  const draft = reviewDraftRecord({ notes: [local.note] }, replied.note, { preserveProposal: true });
  assert.equal(draft.notes[0].text, "Клиентский вариант");
  assert.equal(draft.notes[0].revision, local.note.revision);
  assert.equal(draft.notes[0].replies[0].text, "Обсудим оба");
  const pack = reviewNotesRead(reviewNotesPack(engineer.project, { notes: draft.notes }), project.key);
  assert.equal(pack.notes[0].text, "Клиентский вариант");
  assert.equal(engineer.note.replies.length, 0);
});

test("смена статуса при конфликте сохраняет клиентский текст и его ветку доставки", async () => {
  const { reviewDraftRecord } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const local = model.updateReviewNote(made.project, made.note.id, { text: "Клиентский вариант" });
  const engineer = model.updateReviewNote(made.project, made.note.id, { text: "Инженерный вариант" });
  const resolved = model.updateReviewNote(engineer.project, engineer.note.id, { status: "resolved" });
  const draft = reviewDraftRecord({ notes: [local.note] }, resolved.note, { preserveProposal: true, statusChanged: true });
  assert.equal(draft.notes[0].text, "Клиентский вариант");
  assert.equal(draft.notes[0].status, "resolved");
  assert.equal(draft.notes[0].baseRevision, local.note.revision);
  assert.equal(draft.notes[0].revision, resolved.note.revision);
});

test("лимит JSON считается в UTF-8 байтах при чтении и до скачивания", async () => {
  const { reviewNotesPack, reviewNotesRead, REVIEW_FILE_LIMIT } = await import("../src/reviewNotes.js");
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const small = JSON.parse(reviewNotesPack(made.project));
  const notes = Array.from({ length: 300 }, (_, index) => ({ ...small.notes[0], id: String(index + 1), key: "large-" + index, text: "Я".repeat(8000) }));
  const json = JSON.stringify({ ...small, notes });
  assert.ok(json.length < REVIEW_FILE_LIMIT);
  assert.ok(new TextEncoder().encode(json).length > REVIEW_FILE_LIMIT);
  assert.throws(() => reviewNotesRead(json, project.key));
  assert.throws(() => reviewNotesPack(made.project, { notes }));
});

test("последний допустимый ответ сохраняется, следующий не создаёт непередаваемую запись", () => {
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const sample = model.addReviewReply(made.project, made.note.id, { text: "Ответ", author: "Автор" }).reply;
  const replies = Array.from({ length: 1999 }, (_, index) => ({ ...sample, id: String(index + 1), key: "reply-" + index }));
  const full = { ...made.project, reviewNotes: [{ ...made.note, replies }] };
  const last = model.addReviewReply(full, made.note.id, { text: "Последний", author: "Автор" });
  assert.equal(last.note.replies.length, 2000);
  assert.equal(last.reply.id, "2000");
  assert.throws(() => model.addReviewReply(last.project, made.note.id, { text: "Лишний", author: "Автор" }));
  assert.equal(last.note.replies.length, 2000);
});

test("предел количества замечаний проверяется до изменения проекта", () => {
  const project = base();
  const made = model.addReviewNote(project, input(project));
  const notes = Array.from({ length: 9999 }, (_, index) => ({ ...made.note, id: String(index + 1), key: "note-" + index }));
  const full = { ...made.project, reviewNotes: notes };
  const last = model.addReviewNote(full, input(full));
  assert.equal(last.note.id, "10000");
  assert.equal(last.project.reviewNotes.length, 10000);
  assert.throws(() => model.addReviewNote(last.project, input(last.project)));
  assert.equal(last.project.reviewNotes.length, 10000);
});

test("удаление обсуждения сохраняет факт удаления и ответы, не меняя исходный объект", () => {
  const made = model.addReviewNote(base(), input(base()));
  const answered = model.addReviewReply(made.project, made.note.id, {text: "Ответ", author: "Инженер"});
  const snapshot = JSON.stringify(answered.project);
  assert.equal(typeof model.deleteReviewNote, "function");
  const removed = model.deleteReviewNote(answered.project, made.note.id);
  assert.equal(removed.note.deleted, true);
  assert.equal(removed.note.key, made.note.key);
  assert.equal(removed.note.baseRevision, answered.note.revision);
  assert.deepEqual(removed.note.replies, answered.note.replies);
  assert.equal(JSON.stringify(answered.project), snapshot);
  assert.equal(model.deleteReviewNote(removed.project, made.note.id).project, removed.project);
  assert.throws(() => model.updateReviewNote(removed.project, made.note.id, {text: "Нельзя"}));
  assert.throws(() => model.addReviewReply(removed.project, made.note.id, {text: "Нельзя", author: "Автор"}));
});

test("удаление передаётся через JSON и старый пакет не возвращает замечание", async () => {
  const {reviewNotesPack} = await import("../src/reviewNotes.js");
  const made = model.addReviewNote(base(), input(base()));
  assert.equal(typeof model.deleteReviewNote, "function");
  const removed = model.deleteReviewNote(made.project, made.note.id).project;
  const delivered = model.importReviewNotes(made.project, reviewNotesPack(removed));
  assert.equal(delivered.updated, 1);
  assert.equal(delivered.project.reviewNotes[0].deleted, true);
  const replayed = model.importReviewNotes(delivered.project, reviewNotesPack(made.project));
  assert.equal(replayed.project, delivered.project);
  assert.deepEqual(replayed.conflicts, []);
});

test("удаление в черновике просмотра не изменяет выдачу и сохраняется при повторном открытии", async () => {
  const {reviewDraftRecord, reviewNotesMerge} = await import("../src/reviewNotes.js");
  const made = model.addReviewNote(base(), input(base()));
  assert.equal(typeof model.deleteReviewNote, "function");
  const removed = model.deleteReviewNote(made.project, made.note.id);
  const draft = JSON.parse(JSON.stringify(reviewDraftRecord({notes: []}, removed.note)));
  assert.equal(reviewNotesMerge(made.project.reviewNotes, draft.notes).notes[0].deleted, true);
  assert.equal(made.project.reviewNotes[0].deleted, undefined);
});

test("удаление и независимая правка дают конфликт без молчаливого восстановления", async () => {
  const {reviewNotesMerge} = await import("../src/reviewNotes.js");
  const made = model.addReviewNote(base(), input(base()));
  assert.equal(typeof model.deleteReviewNote, "function");
  const removed = model.deleteReviewNote(made.project, made.note.id);
  const edited = model.updateReviewNote(made.project, made.note.id, {text: "Другой текст"});
  const result = reviewNotesMerge(removed.project.reviewNotes, edited.project.reviewNotes);
  assert.equal(result.notes[0].deleted, true);
  assert.equal(result.conflicts[0].incoming.text, "Другой текст");
  const reverse = reviewNotesMerge(edited.project.reviewNotes, removed.project.reviewNotes);
  assert.equal(reverse.notes[0].deleted, undefined);
  assert.equal(reverse.conflicts[0].incoming.deleted, true);
});

test("старые замечания не получают новых полей, невалидный флаг удаления отвергается", async () => {
  const {reviewNoteRead} = await import("../src/reviewNotes.js");
  const made = model.addReviewNote(base(), input(base()));
  assert.deepEqual(reviewNoteRead(made.note), made.note);
  for (const deleted of ["true", 1, null, {}, []]) {
    assert.throws(() => reviewNoteRead({...made.note, deleted}), {code:"reviewNoteInvalid"});
  }
});

test("факт удаления сохраняется в проекте, в ссылку обсуждение не уходит", async () => {
  const {adoptLoadedProject} = await import("../src/autosave.js");
  const {viewLinkStrip} = await import("../src/viewLink.js");
  const made = model.addReviewNote(base(), input(base()));
  assert.equal(typeof model.deleteReviewNote, "function");
  const removed = model.deleteReviewNote(made.project, made.note.id).project;
  const loaded = adoptLoadedProject({project: JSON.parse(JSON.stringify(removed)), images:new Map()}).project;
  assert.equal(loaded.reviewNotes[0].deleted, true);
  assert.equal(viewLinkStrip(loaded).reviewNotes?.length ?? 0, 0);
});
