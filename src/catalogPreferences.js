// Личные предпочтения каталога хранятся в settings, вне проекта и истории.
import { getSetting, setSetting } from "./store.js";

const CATALOG_RECENT_LIMIT = 8;

function catalogIds(value) {
  return Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === "string" && id.length > 0))] : [];
}

function catalogPreferencesClean(value) {
  return {
    recent: catalogIds(value && value.recent).slice(0, CATALOG_RECENT_LIMIT),
    favorites: catalogIds(value && value.favorites),
  };
}

export function catalogPreferenceUpdate(previous, action) {
  const value = catalogPreferencesClean(previous);
  if (!action || typeof action.id !== "string" || !action.id) return value;
  if (action.type === "pick") value.recent = [action.id, ...value.recent.filter((id) => id !== action.id)].slice(0, CATALOG_RECENT_LIMIT);
  if (action.type === "favorite") {
    const on = typeof action.on === "boolean" ? action.on : !value.favorites.includes(action.id);
    value.favorites = on
      ? catalogIds([...value.favorites, action.id])
      : value.favorites.filter((id) => id !== action.id);
  }
  return value;
}

export function catalogPreferenceEntries(preferences, availableIds) {
  const value = catalogPreferencesClean(preferences);
  const available = new Set(catalogIds(availableIds));
  return {
    recent: value.recent.filter((id) => available.has(id)),
    favorites: value.favorites.filter((id) => available.has(id)),
  };
}

export function catalogPreferenceKey(catalog, projectId) {
  const scope = catalog === "types" || catalog === "equipment" ? String(projectId || "") : "shared";
  return "catalogBrowser:" + catalog + ":" + scope;
}

// Действия до чтения settings переигрываются поверх загруженного состояния.
// Записи сериализованы: медленная старая запись не затрёт новый выбор.
export function createCatalogPreferences(key, options = {}) {
  const load = options.load || getSetting;
  const save = options.save || setSetting;
  let value = catalogPreferencesClean(null);
  let pending = [];
  let loaded = false;
  let writing = Promise.resolve();
  const changed = () => { if (options.onChange) options.onChange(); };
  const persist = () => {
    const snapshot = catalogPreferencesClean(value);
    writing = writing.then(() => save(key, snapshot)).catch(() => {});
  };
  const ready = Promise.resolve(load(key)).catch(() => null).then((stored) => {
    value = pending.reduce(catalogPreferenceUpdate, catalogPreferencesClean(stored));
    loaded = true;
    if (pending.length) persist();
    pending = [];
    changed();
  });
  return {
    ready,
    entries: (ids) => catalogPreferenceEntries(value, ids),
    update(action) {
      value = catalogPreferenceUpdate(value, action);
      if (loaded) persist();
      // До чтения кнопка отражает локальное состояние. Переигрывается
      // достигнутое намерение «добавить/убрать», а не toggle другого снимка.
      else pending.push(action && action.type === "favorite"
        ? { ...action, on: value.favorites.includes(action.id) }
        : action);
      changed();
    },
    flush: async () => { await ready; await writing; },
  };
}
