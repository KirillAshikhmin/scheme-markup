// Именованные ракурсы: чистый снимок показа. Устройства, часы, погода и
// открытые двери/шторы сюда не входят. project меняет только model.js.
import { VOLUME_BACKDROP_KINDS } from "./volume/palette.js";

export const SAVED_VIEW_FLAGS = Object.freeze([
  "floorsAll", "roofOff", "smooth", "hideCard", "physical", "gl",
  "engineering", "objectsClear", "linkArrows",
]);
const savedViewRecord = (value) => value && typeof value === "object" && !Array.isArray(value);
const savedViewFinite = (value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e9;
const savedViewIds = (value) => Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === "string" && id))] : null;

export function savedViewCamera(value) {
  if (!savedViewRecord(value) || !savedViewFinite(value.x) || !savedViewFinite(value.y) || !savedViewRecord(value.look)) return null;
  const look = value.look;
  if (!["person", "around"].includes(look.view) || !savedViewFinite(look.yaw) || !savedViewFinite(look.pitch)) return null;
  const camera = { x: value.x, y: value.y };
  if (savedViewFinite(value.heightMm)) camera.heightMm = value.heightMm;
  camera.look = { view: look.view, yaw: look.yaw, pitch: look.pitch };
  if (look.view === "around") {
    if (!savedViewRecord(look.eye) || ![look.eye.dx, look.eye.dy, look.eye.z].every(savedViewFinite)) return null;
    camera.look.eye = { dx: look.eye.dx, dy: look.eye.dy, z: look.eye.z };
  }
  return camera;
}

export function savedViewSettings(value) {
  const next = {};
  if (!savedViewRecord(value)) return next;
  if (VOLUME_BACKDROP_KINDS.includes(value.kind)) next.kind = value.kind;
  if (typeof value.minimap === "boolean") next.minimap = value.minimap;
  for (const flag of SAVED_VIEW_FLAGS) if (typeof value[flag] === "boolean") next[flag] = value[flag];
  return next;
}

export function savedViewVisibility(value) {
  if (!savedViewRecord(value)) return {};
  const next = {};
  for (const key of ["objectsShown", "marksHighlight", "linksShown"]) {
    if (typeof value[key] === "boolean") next[key] = value[key];
  }
  next.query = typeof value.query === "string" ? value.query : "";
  next.comments = value.comments !== false;
  return next;
}

function savedViewRefs(value) {
  return {
    hiddenObjectIds: savedViewIds(value.hiddenObjectIds) || [],
    categoryIds: savedViewIds(value.categoryIds),
    typeIds: savedViewIds(value.typeIds),
    roomId: typeof value.roomId === "string" && value.roomId ? value.roomId : null,
  };
}

/** Белый список импортированных и пользовательских данных; без id/order. */
export function savedViewData(value) {
  if (!savedViewRecord(value) || typeof value.name !== "string") return null;
  const name = value.name.trim();
  const camera = savedViewCamera(value.camera);
  if (!name || name.length > 120 || typeof value.schemeId !== "string" || !value.schemeId || !camera) return null;
  return { name, schemeId: value.schemeId, camera, ...savedViewRefs(value), visibility: savedViewVisibility(value.visibility), settings: savedViewSettings(value.settings) };
}

/** Снимает живое поле, не удерживая ссылок на его изменяемое состояние. */
export function captureSavedView(state, camera, settings) {
  const kept = savedViewCamera(camera);
  if (!state || !state.schemeId || !kept) return null;
  const filter = state.filter || {};
  return { schemeId: state.schemeId, camera: kept, ...savedViewRefs({ ...filter, hiddenObjectIds: state.hiddenObjectIds }), visibility: savedViewVisibility({ ...state, query: filter.query, comments: filter.comments }), settings: savedViewSettings(settings) };
}

export function savedViewsInOrder(project) {
  const list = project && Array.isArray(project.savedViews) ? project.savedViews : [];
  return list.filter(savedViewRecord).slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

/** Применение готовит только сеансовые поля. Отказ ничего не меняет. */
export function savedViewApplyPlan(project, entry) {
  if (!entry || !(project && project.schemes || []).some((scheme) => scheme.id === entry.schemeId)) return { ok: false, code: "missingScheme" };
  const data = savedViewData(entry);
  if (!data) return { ok: false, code: "invalid" };
  const alive = new Set((project.schemeObjects || []).map((item) => item.id));
  const { query, comments, ...visibility } = data.visibility;
  const roomId = (project.rooms || []).some((room) => room.id === data.roomId) ? data.roomId : null;
  const patch = {
    schemeId: data.schemeId,
    ...visibility,
    hiddenObjectIds: data.hiddenObjectIds.filter((id) => alive.has(id)),
    filter: { categoryIds: data.categoryIds, typeIds: data.typeIds, roomId, query, comments },
  };
  return { ok: true, patch, camera: data.camera, settings: data.settings };
}

/** Показ идёт по кругу; удалённая схема остаётся в списке, но пропускается. */
export function nextSavedView(project, currentId, direction = 1) {
  const list = savedViewsInOrder(project).filter((entry) => savedViewApplyPlan(project, entry).ok);
  if (!list.length) return null;
  const at = list.findIndex((entry) => entry.id === currentId);
  if (at < 0) return direction < 0 ? list[list.length - 1] : list[0];
  return list[(at + (direction < 0 ? -1 : 1) + list.length) % list.length];
}

/** Ракурс показа не означает перемещения человека для датчиков дома. */
export function savedViewCameraMoved(before, after) {
  if (!before || !after) return false;
  return JSON.stringify(savedViewCamera(before)) !== JSON.stringify(savedViewCamera(after));
}
