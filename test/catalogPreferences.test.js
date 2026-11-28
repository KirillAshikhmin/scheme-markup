import test from "node:test";
import assert from "node:assert/strict";
import * as catalog from "../src/catalogPreferences.js";

// Перестановка вместо очереди, мутация входа и доверие сохранённым ключам
// должны ломать эти проверки поведения.
test("последние сохраняют порядок выбора, повтор переносится вперёд, предел восемь", () => {
  let value = null;
  for (let i = 0; i < 10; i += 1) value = catalog.catalogPreferenceUpdate(value, { type: "pick", id: "id" + i });
  assert.deepEqual(value.recent, ["id9", "id8", "id7", "id6", "id5", "id4", "id3", "id2"]);
  const before = structuredClone(value);
  const next = catalog.catalogPreferenceUpdate(value, { type: "pick", id: "id4" });
  assert.deepEqual(next.recent, ["id4", "id9", "id8", "id7", "id6", "id5", "id3", "id2"]);
  assert.deepEqual(value, before);
});

test("избранное переключается независимо от последних", () => {
  const first = catalog.catalogPreferenceUpdate({ recent: ["a"] }, { type: "favorite", id: "b" });
  assert.deepEqual(first, { recent: ["a"], favorites: ["b"] });
  assert.deepEqual(catalog.catalogPreferenceUpdate(first, { type: "favorite", id: "b" }), { recent: ["a"], favorites: [] });
});

test("испорченные настройки, дубли и недействительные ключи не попадают в показ", () => {
  assert.deepEqual(catalog.catalogPreferenceEntries(null, ["a"]), { recent: [], favorites: [] });
  assert.deepEqual(catalog.catalogPreferenceEntries({ recent: [null, "gone", "a", "a", 3], favorites: "bad" }, ["a"]), { recent: ["a"], favorites: [] });
  assert.deepEqual(catalog.catalogPreferenceEntries({ recent: ["a"], favorites: ["a"] }, []), { recent: [], favorites: [] });
});

test("scope типов зависит от объекта, встроенные каталоги общие", () => {
  assert.notEqual(catalog.catalogPreferenceKey("types", "a"), catalog.catalogPreferenceKey("types", "b"));
  assert.equal(catalog.catalogPreferenceKey("objects", "a"), catalog.catalogPreferenceKey("objects", "b"));
  assert.notEqual(catalog.catalogPreferenceKey("objects"), catalog.catalogPreferenceKey("openings"));
});

test("быстрое действие сохраняется поверх поздней загрузки и запись ждёт загрузку", async () => {
  let loaded;
  const writes = [];
  const prefs = catalog.createCatalogPreferences("test", {
    load: () => new Promise((resolve) => { loaded = resolve; }),
    save: async (key, value) => writes.push(structuredClone(value)),
  });
  prefs.update({ type: "pick", id: "new" });
  prefs.update({ type: "favorite", id: "saved" });
  assert.deepEqual(prefs.entries(["new", "old", "saved"]), { recent: ["new"], favorites: ["saved"] });
  assert.equal(writes.length, 0);
  loaded({ recent: ["old"], favorites: ["saved"] });
  await prefs.ready;
  await prefs.flush();
  assert.deepEqual(prefs.entries(["new", "old", "saved"]), { recent: ["new", "old"], favorites: ["saved"] });
  assert.deepEqual(writes.at(-1), { recent: ["new", "old"], favorites: ["saved"] });
});


test("два быстрых нажатия избранного сохраняют видимое намерение убрать после загрузки", async () => {
  let loaded;
  const writes = [];
  const prefs = catalog.createCatalogPreferences("favorite-intent", {
    load: () => new Promise((resolve) => { loaded = resolve; }),
    save: async (key, value) => writes.push(structuredClone(value)),
  });
  prefs.update({ type: "favorite", id: "a" });
  prefs.update({ type: "favorite", id: "a" });
  assert.deepEqual(prefs.entries(["a"]).favorites, []);
  loaded({ favorites: ["a"] });
  await prefs.flush();
  assert.deepEqual(prefs.entries(["a"]).favorites, []);
  assert.deepEqual(writes.at(-1).favorites, []);
});
