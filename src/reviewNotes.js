// Pure review exchange. Numeric entity ids belong to model; delivery keys do not.
import { strings } from "./strings.js";

export const REVIEW_PROTOCOL_VERSION = 1;
export const REVIEW_DRAFT_SETTING = "reviewNotesDrafts";
export const REVIEW_AUTHOR_SETTING = "reviewNotesAuthor";
export const REVIEW_FILE_LIMIT = 4 * 1024 * 1024;
export const REVIEW_TEXT_LIMIT = 8000;
export const REVIEW_NOTE_LIMIT = 10000;
export const REVIEW_REPLY_LIMIT = 2000;

export function reviewNotesError(code = "reviewFormat") {
  const message = code === "reviewForeignProject" ? strings.reviewNotes.foreignProject
    : code === "reviewNoteLimit" ? strings.reviewNotes.noteLimit
      : code === "reviewReplyLimit" ? strings.reviewNotes.replyLimit
    : code === "reviewNoteInvalid" ? strings.reviewNotes.invalidNote
      : code === "reviewReplyInvalid" ? strings.reviewNotes.invalidReply : strings.reviewNotes.badFormat;
  const error = new Error(message);
  error.code = code;
  return error;
}

function reviewRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function reviewString(value, max, empty = false) {
  return typeof value === "string" && value.length <= max && (empty || value.trim().length > 0);
}
function reviewDate(value) {
  return reviewString(value, 80) && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
function reviewNumberId(value) {
  return typeof value === "string" && /^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(Number(value));
}
function reviewCoord(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function reviewNotesSource(value) {
  if (!reviewRecord(value)) return { updatedAt: null, fingerprint: null };
  return {
    updatedAt: reviewDate(value.updatedAt) ? value.updatedAt : null,
    fingerprint: reviewString(value.fingerprint, 160) ? value.fingerprint : null,
  };
}

// Context only, never an authorization token or a conflict decision.
export function reviewProjectFingerprint(project) {
  const value = JSON.stringify({ key: project && project.key, schemes: (project && project.schemes || []).map(s => ({
    id: s.id, name: s.name, width: s.width, height: s.height,
  })), marks: (project && project.marks || []).map(m => ({ id: m.id, schemeId: m.schemeId, points: m.points })) });
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619) >>> 0;
  return "context-" + hash.toString(16).padStart(8, "0");
}

export function reviewReplyRead(value) {
  if (!reviewRecord(value) || !reviewNumberId(value.id) || !reviewString(value.key, 160) ||
      !reviewString(value.text, REVIEW_TEXT_LIMIT) || !reviewString(value.author, 120) || !reviewDate(value.createdAt)) {
    throw reviewNotesError("reviewReplyInvalid");
  }
  return { id: value.id, key: value.key, text: value.text, author: value.author, createdAt: value.createdAt };
}

export function reviewNoteRead(value) {
  if (!reviewRecord(value) || !reviewNumberId(value.id) || !reviewString(value.key, 160) ||
      !reviewString(value.revision, 160) || (value.baseRevision != null && !reviewString(value.baseRevision, 160)) ||
      !reviewString(value.schemeId, 160) || !reviewString(value.schemeName, 300, true) ||
      !reviewCoord(value.x) || !reviewCoord(value.y) || !reviewString(value.text, REVIEW_TEXT_LIMIT) ||
      !reviewString(value.author, 120) || !reviewDate(value.createdAt) || !reviewDate(value.updatedAt) ||
      ("deleted" in value && typeof value.deleted !== "boolean") ||
      !["open", "resolved"].includes(value.status) || (value.replies != null && !Array.isArray(value.replies)) ||
      (value.ancestors != null && (!Array.isArray(value.ancestors) || value.ancestors.length > 4096 ||
        value.ancestors.some(key => !reviewString(key, 160) || key === value.revision)))) {
    throw reviewNotesError("reviewNoteInvalid");
  }
  if ((value.replies || []).length > REVIEW_REPLY_LIMIT) throw reviewNotesError("reviewReplyLimit");
  const replies = (value.replies || []).map(reviewReplyRead);
  if (new Set(replies.map(reply => reply.key)).size !== replies.length) throw reviewNotesError();
  return {
    id: value.id, key: value.key, revision: value.revision, baseRevision: value.baseRevision || null,
    ancestors: [...new Set([...(value.ancestors || []), ...(value.baseRevision ? [value.baseRevision] : [])])],
    schemeId: value.schemeId, schemeName: value.schemeName, x: value.x, y: value.y,
    text: value.text, author: value.author, createdAt: value.createdAt, updatedAt: value.updatedAt,
    status: value.status, ...(value.deleted ? { deleted: true } : {}), source: reviewNotesSource(value.source), replies,
  };
}

export function reviewNotesRead(input, projectKey) {
  let value = input;
  if (typeof input === "string") {
    if (input.length > REVIEW_FILE_LIMIT || new TextEncoder().encode(input).byteLength > REVIEW_FILE_LIMIT) throw reviewNotesError();
    try { value = JSON.parse(input); } catch { throw reviewNotesError(); }
  }
  if (!reviewRecord(value) || value.kind !== "scheme-review-notes" || value.version !== REVIEW_PROTOCOL_VERSION ||
      !reviewString(value.projectKey, 160) || !Array.isArray(value.notes)) throw reviewNotesError();
  if (value.notes.length > REVIEW_NOTE_LIMIT) throw reviewNotesError("reviewNoteLimit");
  if (projectKey != null && value.projectKey !== projectKey) throw reviewNotesError("reviewForeignProject");
  const notes = value.notes.map(reviewNoteRead);
  if (new Set(notes.map(note => note.key)).size !== notes.length) throw reviewNotesError();
  const replyKeys = notes.flatMap(note => note.replies.map(reply => reply.key));
  if (new Set(replyKeys).size !== replyKeys.length) throw reviewNotesError();
  return { kind: "scheme-review-notes", version: REVIEW_PROTOCOL_VERSION, projectKey: value.projectKey,
    source: reviewNotesSource(value.source), notes };
}

export function reviewNotesPack(project, options = {}) {
  const source = options.source || { updatedAt: project && project.updatedAt, fingerprint: reviewProjectFingerprint(project) };
  const pack = reviewNotesRead({ kind: "scheme-review-notes", version: REVIEW_PROTOCOL_VERSION,
    projectKey: project && project.key, source, notes: options.notes || project && project.reviewNotes || [] });
  const json = JSON.stringify(pack, null, 2);
  if (new TextEncoder().encode(json).byteLength > REVIEW_FILE_LIMIT) throw reviewNotesError();
  return json;
}

function reviewCore(note) {
  // Sharing links round coordinates to 6 decimals. Do not interpret that as editing.
  return JSON.stringify([note.key, note.schemeId, note.schemeName, Number(note.x.toFixed(6)), Number(note.y.toFixed(6)),
    note.text, note.author, note.createdAt, note.status, note.deleted === true]);
}
function reviewReplySame(a, b) {
  return a.key === b.key && a.text === b.text && a.author === b.author && a.createdAt === b.createdAt;
}

/** Merge delivery identities; preserve local data on conflicts, union independent replies. */
export function reviewNotesMerge(existing = [], incoming = []) {
  const current = Array.isArray(existing) ? existing : [];
  const additions = incoming.map(reviewNoteRead);
  if (new Set(additions.map(note => note.key)).size !== additions.length) throw reviewNotesError();
  const index = new Map(current.map((note, at) => [note.key, at]));
  const replyOwners = new Map(current.flatMap(note => (note.replies || []).map(reply => [reply.key, note.key])));
  for (const note of additions) {
    for (const reply of note.replies) {
      const owner = replyOwners.get(reply.key);
      if (owner && owner !== note.key) throw reviewNotesError();
      replyOwners.set(reply.key, note.key);
    }
  }
  const notes = [...current];
  const conflicts = [];
  let added = 0;
  let updated = 0;
  let repliesAdded = 0;
  for (const other of additions) {
    const at = index.get(other.key);
    if (at === undefined) {
      index.set(other.key, notes.length);
      notes.push(other);
      added += 1;
      repliesAdded += other.replies.length;
      continue;
    }
    const mine = notes[at];
    let next = mine;
    const sameCore = reviewCore(mine) === reviewCore(other);
    // A descendant advances delivery state even if its text/status reverted to the old value.
    if (other.revision !== mine.revision && (other.baseRevision === mine.revision || other.ancestors.includes(mine.revision))) {
      next = { ...other, id: mine.id, replies: mine.replies || [] };
      updated += 1;
    } else if (!sameCore && mine.baseRevision !== other.revision && !(mine.ancestors || []).includes(other.revision)) {
      conflicts.push({ code: "noteConflict", key: mine.key, current: mine, incoming: other });
    }
    const replies = [...(mine.replies || [])];
    const known = new Map(replies.map(reply => [reply.key, reply]));
    for (const reply of other.replies) {
      const old = known.get(reply.key);
      if (!old) {
        replies.push(reply);
        known.set(reply.key, reply);
        repliesAdded += 1;
      } else if (!reviewReplySame(old, reply)) {
        conflicts.push({ code: "replyConflict", key: mine.key, replyKey: reply.key, current: old, incoming: reply });
      }
    }
    if (replies.length !== (mine.replies || []).length) next = { ...next, replies };
    if (replies.length > REVIEW_REPLY_LIMIT) throw reviewNotesError("reviewReplyLimit");
    notes[at] = next;
  }
  if (notes.length > REVIEW_NOTE_LIMIT) throw reviewNotesError("reviewNoteLimit");
  const changed = added > 0 || updated > 0 || repliesAdded > 0;
  return { notes: changed ? notes : current, added, updated, repliesAdded, conflicts, changed };
}

/** Viewer stores only touched threads. A new issue must not erase untouched local conflicts. */
export function reviewDraftRecord(previous, note, options = {}) {
  const notes = Array.isArray(previous && previous.notes) ? previous.notes : [];
  const at = notes.findIndex(item => item.key === note.key);
  const next = [...notes];
  let kept = note;
  if (at >= 0 && options.preserveProposal) {
    const merge = reviewNotesMerge([notes[at]], [note]);
    kept = merge.notes[0];
    // The status was explicitly changed; the conflicting local text was not.
    if (options.statusChanged && merge.conflicts.some(item => item.code === "noteConflict")) {
      kept = reviewNoteRead({ ...kept, status: note.status, revision: note.revision,
        baseRevision: notes[at].revision, ancestors: [...(notes[at].ancestors || []), notes[at].revision], updatedAt: note.updatedAt });
    }
  }
  if (at < 0) next.push(kept); else next[at] = kept;
  return { notes: next };
}

export function reviewDraftForget(saved, projectKey) {
  return Object.fromEntries(Object.entries(reviewRecord(saved) ? saved : {}).filter(([key]) => key !== projectKey));
}

export function reviewNotesFileName(project) {
  const name = String(project && project.name || "project").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 120);
  return name + "-review.json";
}
