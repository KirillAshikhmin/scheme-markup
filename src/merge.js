import {MOUNTING_COLLECTIONS} from "./mountingData.js";
import { EQUIPMENT_PERSISTED_COLLECTIONS } from "./equipmentStorage.js";
import { ROUTING_COLLECTIONS, routingReconcile, routingInputStamp } from "./routing/model.js";
// Слияние двух экземпляров одного объекта. Чистый модуль: ни DOM, ни файлов —
// на вход два объекта и общий предок (если он есть), на выход слитый объект и
// перечень того, что разошлось.
//
// Зачем оно вообще: общая папка (WebDAV, облачный диск) даёт двум инженерам
// один проект, но синхронизацию файлов делает не наш код. Кто записал
// последним, тот и затёр — если сливать по файлу целиком. Поэтому сливаем по
// сущностям: чаще всего двое ставят **разные** метки, и такие правки обязаны
// сложиться без единого вопроса; спорное — редкость, и о нём надо сказать.
//
// Правило на спор одно и симметричное: побеждает сторона, чей объект правился
// позже (`updatedAt`), при равенстве — та, у кого меньше `id`. Симметричное
// потому, что обе стороны считают его из одной и той же пары и приходят к
// одному ответу: иначе файлы в папке ходили бы по кругу, переписывая друг
// друга. Проигравший вариант не пропадает молча — он попадает в `conflicts`.
//
// Правка важнее удаления: если одна сторона сущность удалила, а вторая
// правила, сущность остаётся (с пометкой в `conflicts`). Вернуть лишнюю метку
// — минута работы, восстановить потерянную — некому.

import {
  COMMENT_TYPE_ID,
  equipmentModelReferences,
  projectFormatVersion,
  MARK_NUMBER_MAX,
  commentCodeOf,
  idNumberOf,
  idsReplace,
  markObjectId,
  markWithoutObject,
  markWithoutWall,
  nextIds,
  mergeProjectReviewNotes,
  projectBuilding,
  projectSite,
  renumberAcceptedRepeats,
} from "./model.js";
import { strings } from "./strings.js";

// Сущности объекта, которые сливаются поимённо, по `id`.
//
// `equipmentTypes` здесь такой же справочник, как `categories` и `markTypes`:
// без него слитый объект брал бы типы только у «нас», и заведённое вторым
// участником («Реле 4 канала») пропадало бы молча вместе с колонкой типа у его
// моделей.
//
// Чертёж (таск 123) сливается здесь же и по тем же правилам. Это не
// формальность: в таске 121 выяснилось, что слияние молча выбрасывает метки с
// незнакомым типом, и без оговорки оно уносило бы все плашки разом. Стены,
// проёмы, объекты схемы и справочник их видов перечислены поимённо ровно
// поэтому — коллекция, которой здесь нет, в слитый объект не попадает вовсе,
// и чертёж напарника пропал бы целиком и молча.
export const MERGE_ENTITIES = [
  ...ROUTING_COLLECTIONS,
  ...EQUIPMENT_PERSISTED_COLLECTIONS,
  ...MOUNTING_COLLECTIONS,
  "categories",
  "markTypes",
  "rooms",
  "schemes",
  "marks",
  "groups",
  "outlines",
  "equipmentTypes",
  "equipment",
  "placements",
  "walls",
  "openings",
  "schemeObjects",
  "schemeObjectKinds",
  // Сценарии и привязки логики (таск 01 сценариев) — самостоятельные вещи со
  // своим `id`, и сливаются поштучно, как метки: сценарий, заведённый вторым
  // участником, не пропадает, а одинаковый с двух машин не двоится. Профиль
  // устройства у типа и своя настройка метки — поля внутри типа и метки и
  // едут вместе с ними.
  "scenarios",
  "logicBindings",
  "reviewNotes",
  "savedViews",
];

// Коллекции, у которых есть поле `order`: после слияния порядок пересобирается.
const MERGE_ORDERED = [
  "categories",
  "markTypes",
  "schemes",
  "equipmentTypes",
  "equipment",
  "schemeObjectKinds",
  "scenarios",
  "savedViews",
];

// Коллекции, которых у объекта прежней разметки нет вовсе. Слияние двух таких
// объектов не должно заводить их пустыми: это была бы правка на пустом месте,
// и два одинаковых файла перестали бы сливаться в «ничего не изменилось».
const MERGE_OPTIONAL = [
  ...ROUTING_COLLECTIONS,
  ...EQUIPMENT_PERSISTED_COLLECTIONS,
  ...MOUNTING_COLLECTIONS,
  "outlines",
  "equipmentTypes",
  "equipment",
  "placements",
  "walls",
  "openings",
  "schemeObjects",
  "schemeObjectKinds",
  "scenarios",
  "logicBindings",
  "reviewNotes",
  "savedViews",
];

/**
 * Принятые предупреждения: **объединение по ключу, а не конфликт.**
 *
 * «Так и задумано» — это ответ на вопрос, а не правка разметки. Если один
 * ответил, а второй нет, вопрос уже отвечен, и повторно спрашивать второго
 * незачем: никто при этом не теряет работу, у обоих остаётся тот же объект.
 *
 * **Чего эта механика не умеет и почему.** Запись принятия либо есть, либо её
 * нет — следа от снятия не остаётся. Значит «второй ещё не принимал» и «второй
 * вернул принятое в работу» для слияния выглядят одинаково, и объединение в
 * обоих случаях оставит принятие. Сторона выбрана сознательно: лишняя строка
 * «принято» снимается одним нажатием и видна в панели целиком, а потерянные
 * ответы пришлось бы давать заново по всему объекту — и молча. Тому, кто
 * вернул строку в работу, достаточно вернуть её ещё раз после обмена файлами.
 *
 * Дублей не появляется: ключ у записи один, и повторный обмен файлами ничего
 * не добавляет. Своя запись при совпадении ключа остаётся своей — у неё своё
 * время принятия и свой текст на момент ответа.
 */
function mergeAccepted(merged, ours, theirs) {
  const mine = mergeList(ours, "accepted");
  const other = mergeList(theirs, "accepted");
  // Ни у кого нет даже поля — объект прежней разметки остаётся как был.
  if (mine.length === 0 && other.length === 0) {
    if (!Array.isArray(ours.accepted) && !Array.isArray(theirs.accepted)) return;
    merged.accepted = Array.isArray(ours.accepted) ? ours.accepted : [];
    return;
  }
  const keys = new Set(mine.map((item) => item && item.key).filter(Boolean));
  const added = other.filter((item) => item && item.key && !keys.has(item.key));
  merged.accepted = added.length === 0 ? mine : [...mine, ...added];
}

function mergeList(project, key) {
  return project && Array.isArray(project[key]) ? project[key] : [];
}

function mergeIndex(list) {
  const index = new Map();
  for (const item of list) {
    if (item && typeof item.id === "string") index.set(item.id, item);
  }
  return index;
}

// Сравнение по содержимому, устойчивое к порядку ключей: один и тот же объект,
// прошедший через JSON и миграцию на другой машине, обязан считаться равным.
function mergeText(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value) || "null";
  if (Array.isArray(value)) return "[" + value.map(mergeText).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + mergeText(value[key])).join(",") + "}";
}

function mergeSame(a, b) {
  return mergeText(a) === mergeText(b);
}

/**
 * Данные штампа: **графа к графе, а не поле целиком.**
 *
 * Графы заполняют разные люди и в разное время: один вписал шифр, другой —
 * организацию и свою фамилию. Возьми слияние штамп победителя целиком — работа
 * второго пропала бы молча, хотя спора между «шифром» и «организацией» нет.
 * Спорит только одна и та же графа, заполненная по-разному, — там решает тот
 * же победитель, что и везде.
 *
 * Поля нет ни у кого — оно и не заводится: объект прежней разметки остаётся
 * прежним, и два одинаковых файла сходятся в «ничего не изменилось» (G68).
 */
function mergeStamp(merged, ours, theirs, winner) {
  const mine = ours.stamp && typeof ours.stamp === "object" ? ours.stamp : null;
  const other = theirs.stamp && typeof theirs.stamp === "object" ? theirs.stamp : null;
  if (!mine && !other) return;
  const stamp = {};
  for (const field of new Set([...Object.keys(mine || {}), ...Object.keys(other || {})])) {
    const left = mine ? mine[field] : "";
    const right = other ? other[field] : "";
    const value = !left ? right : !right ? left : winner === "theirs" ? right : left;
    if (value) stamp[field] = value;
  }
  if (Object.keys(stamp).length > 0) merged.stamp = stamp;
  else delete merged.stamp;
}

/**
 * Свойства объекта: адрес, координаты и направление верха чертежа (таск 188).
 *
 * Сливаются **слотами**, по той же причине, что графы штампа: один вписал
 * адрес, второй вставил координаты из карты — спора между ними нет, и работа
 * обоих обязана сложиться. Спорит только один и тот же слот, заполненный
 * по-разному, — там решает общий победитель.
 *
 * **Широта и долгота — один слот, а не два.** Половина пары не точка, и взять
 * широту у одного, а долготу у другого значило бы поставить дом в чистое поле
 * между ними. Направление в ноль градусов и пустой адрес «заполненными» не
 * считаются: ноль — это умолчание «верх на север», и перебить им чужое число
 * нельзя (`projectSite` читает их одинаково).
 *
 * Поля нет ни у кого — оно и не заводится: объект прежней разметки остаётся
 * прежним, и два одинаковых файла сходятся в «ничего не изменилось» (G68).
 */
/**
 * Дом объекта (`project.building`, правка 2026-11-20) — один слот: есть у
 * одного — берут оба, есть у обоих и разный — победитель спора. Нет ни у кого
 * — не заводится (G68).
 */
function mergeBuilding(merged, ours, theirs, winner) {
  const mine = projectBuilding(ours);
  const other = projectBuilding(theirs);
  if (mine.floors === null && other.floors === null) return;
  const kept = mine.floors === null ? other : other.floors === null ? mine : winner === "theirs" ? other : mine;
  merged.building = kept.storeyMm === null ? { floors: kept.floors } : { floors: kept.floors, storeyMm: kept.storeyMm };
}

function mergeSite(merged, ours, theirs, winner) {
  const has = (project) => Boolean(project && project.site && typeof project.site === "object");
  if (!has(ours) && !has(theirs)) return;
  const mine = projectSite(ours);
  const other = projectSite(theirs);
  const pick = (left, right) => (!left ? right : !right ? left : winner === "theirs" ? right : left);
  const site = {};
  const address = pick(mine.address, other.address);
  if (address) site.address = address;
  const coords = pick(
    mine.lat === null ? null : { lat: mine.lat, lon: mine.lon },
    other.lat === null ? null : { lat: other.lat, lon: other.lon },
  );
  if (coords) {
    site.lat = coords.lat;
    site.lon = coords.lon;
  }
  const top = pick(mine.topAzimuthDeg || null, other.topAzimuthDeg || null);
  if (top) site.topAzimuthDeg = top;
  if (Object.keys(site).length > 0) merged.site = site;
  else delete merged.site;
}

// Кто выигрывает спор. Обе стороны считают это из одной пары и получают один
// ответ — иначе слияние не сходится.
export function mergeWinner(ours, theirs) {
  const oursAt = String((ours && ours.updatedAt) || "");
  const theirsAt = String((theirs && theirs.updatedAt) || "");
  if (oursAt !== theirsAt) return theirsAt > oursAt ? "theirs" : "ours";
  const oursId = String((ours && ours.id) || "");
  const theirsId = String((theirs && theirs.id) || "");
  return theirsId < oursId ? "theirs" : "ours";
}

// Постоянный ключ проекта, если он у объекта есть.
function mergeKeyOf(project) {
  const key = project && project.key;
  return typeof key === "string" && key ? key : null;
}

/**
 * Об одном ли объекте речь.
 *
 * Прямой ответ даёт постоянный ключ (`project.key`): он заводится при создании
 * объекта и переживает и загрузку файла, и копирование, и переименование.
 * Совпал — это один проект, и доказывать больше нечего.
 *
 * **Разные ключи «нет» не значат.** Две копии одного проекта, разошедшиеся до
 * того, как ключи появились, получат каждая свой — и отказ по несовпадению
 * оставил бы их без слияния навсегда. Поэтому дальше работает прежняя догадка:
 * два человека получают проект из одного файла, и идентификаторы схем и меток
 * у них общие (свой `id` объекта и свои id картинок каждый браузер выдаёт
 * сам). Ничего общего — значит, это чужой файл, сливать его нельзя.
 */
export function areRelatedProjects(ours, theirs) {
  if (!ours || !theirs) return false;
  const ourKey = mergeKeyOf(ours);
  const theirKey = mergeKeyOf(theirs);
  if (ourKey && theirKey && ourKey === theirKey) return true;
  if (ours.id && ours.id === theirs.id) return true;
  for (const key of ["schemes", "marks", "rooms", "markTypes"]) {
    const mine = mergeIndex(mergeList(ours, key));
    for (const item of mergeList(theirs, key)) {
      // **Общий номер родства не доказывает, общий uuid — доказывает.** Номер
      // раздаёт счётчик самого объекта, и справочник у двух объектов, созданных
      // из одного шаблона, нумеруется одинаково: прими это за родство — и
      // слияние складывало бы два **чужих** объекта. Догадка эта и заведена для
      // копий, разошедшихся до появления ключа, то есть для поры uuid, —
      // поэтому она и спрашивает только uuid.
      if (mine.has(item.id) && idNumberOf(item.id) === null) return true;
    }
  }
  return false;
}

// Какой ключ останется у слитого объекта. Правило симметрично: обе стороны
// приходят к одному ответу, иначе ключи гуляли бы туда-сюда.
function mergeMergeKeys(ourKey, theirKey) {
  if (ourKey && theirKey) return ourKey < theirKey ? ourKey : theirKey;
  return ourKey || theirKey || null;
}

// Род сущности для отчёта. Нужен тем видам, у которых нет ни обозначения, ни
// имени: строка «похоже, пришло дважды» без подлежащего не говорит ничего.
// Стена, проём, объект схемы и привязка логики названы в `mergeLabel` — там
// слово нужно всегда, а здесь только когда имени не нашлось.
const MERGE_SUBJECTS = {
  groups: strings.subjects.group,
  outlines: strings.subjects.outline,
  placements: strings.subjects.placement,
};

function mergeLabel(entity, item, typeCodes) {
  if (!item) return "";
  if (entity === "reviewNotes") return item.text || strings.reviewNotes.title;
  if (entity === "marks") {
    const code = typeCodes.get(item.typeId) || "";
    return code ? code + item.number : String(item.number || "");
  }
  if (entity === "markTypes") return item.code || item.name || "";
  // У стены, проёма и объекта схемы своего обозначения нет — как у контура
  // помещения. Но строка отчёта «ссылка вела в никуда — снято» без подлежащего
  // не говорит ничего, а снимается ею чужая работа, поэтому род называется
  // словом из словаря.
  if (entity === "walls") return strings.subjects.wall;
  if (entity === "openings") return strings.subjects.opening;
  if (entity === "schemeObjects") return strings.subjects.schemeObject;
  // У привязки логики имени нет — в отчёте её называет род, как стену.
  if (entity === "logicBindings") return strings.subjects.logicBinding;
  return item.label || item.name || "";
}

// Слияние одной коллекции. Возвращает список сущностей и дописывает в отчёт
// то, что пришло со стороны и то, что разошлось.
function mergeCollection(entity, ours, theirs, base, report, winner) {
  const oursIndex = mergeIndex(mergeList(ours, entity));
  const theirsIndex = mergeIndex(mergeList(theirs, entity));
  const baseIndex = mergeIndex(mergeList(base, entity));
  const ids = [...oursIndex.keys()];
  for (const id of theirsIndex.keys()) {
    if (!oursIndex.has(id)) ids.push(id);
  }

  const result = [];
  for (const id of ids) {
    const mine = oursIndex.get(id) || null;
    const other = theirsIndex.get(id) || null;
    const was = baseIndex.get(id) || null;

    if (mine && other) {
      if (mergeSame(mine, other)) {
        result.push(mine);
      } else if (was && mergeSame(was, mine)) {
        result.push(other);
        report.changes.push({ entity, id, action: "updated", item: other });
      } else if (was && mergeSame(was, other)) {
        result.push(mine);
      } else {
        const kept = winner === "theirs" ? other : mine;
        result.push(kept);
        report.conflicts.push({ code: "bothChanged", entity, id, kept: winner, item: kept, other: winner === "theirs" ? mine : other });
        if (winner === "theirs") report.changes.push({ entity, id, action: "updated", item: other });
      }
      continue;
    }

    if (mine && !other) {
      // У них сущности нет. Либо они её удалили, либо у нас она только появилась.
      if (!was) {
        result.push(mine);
      } else if (mergeSame(was, mine)) {
        report.changes.push({ entity, id, action: "removed", item: mine });
      } else {
        result.push(mine);
        report.conflicts.push({ code: "deletedElsewhere", entity, id, kept: "ours", item: mine });
      }
      continue;
    }

    if (!mine && other) {
      if (!was) {
        result.push(other);
        report.changes.push({ entity, id, action: "added", item: other });
      } else if (mergeSame(was, other)) {
        // Удалили мы, они не трогали — сущность остаётся удалённой.
      } else {
        result.push(other);
        report.conflicts.push({ code: "deletedHere", entity, id, kept: "theirs", item: other });
        report.changes.push({ entity, id, action: "added", item: other });
      }
    }
  }

  return MERGE_ORDERED.includes(entity) ? mergeReorder(result) : result;
}

// Порядок коллекции со своим `order`: сначала по нему, при равенстве — по `id`,
// потом сплошная нумерация без дыр. Тем же порядком встаёт и запись, которую
// вернуло `mergeRestore`.
function mergeReorder(list) {
  const sorted = [...list].sort((a, b) => {
    const byOrder = (Number(a.order) || 0) - (Number(b.order) || 0);
    if (byOrder !== 0) return byOrder;
    return String(a.id) < String(b.id) ? -1 : 1;
  });
  return sorted.map((item, index) => (item.order === index ? item : { ...item, order: index }));
}

/**
 * Возвращает запись справочника, на которую в слитом объекте осталась ссылка.
 *
 * Модель не даёт удалить то, чем пользуются: `deleteCategory` отказывает, пока
 * у категории есть типы, `deleteType` — пока у типа есть метки,
 * `deleteEquipmentType` и `deleteEquipment` — пока на них ссылаются модели и
 * размещения. Через двух участников это правило обходится: у меня меток на
 * типе нет, я его удаляю; у вас в это же время появляется пять меток этого
 * типа. Раньше слияние соглашалось с удалением и сносило ваши метки — пять
 * строк «ссылка вела в никуда» и `clearHistory()` следом, вернуть нечем.
 *
 * Правило теперь то же, что у правки против удаления: **ссылка важнее
 * удаления.** Удалить запись на одной стороне было законно только потому, что
 * чужой работы не было видно.
 *
 * Чья версия возвращается: той стороны, у которой запись ещё жива — только она
 * могла её переименовать или перекрасить, у удалившей ничего нет. Живы обе
 * (запись унесло цепочкой, а не удалением) — версия победителя спора, как
 * везде. Не осталось ни у кого — из общего снимка. Каждое возвращение идёт в
 * `conflicts` строкой `restoredRef` с указанием версии.
 */
function mergeRestore(merged, entity, needed, sources, report, winner) {
  const live = mergeIndex(merged[entity]);
  const missing = [...needed].filter((id) => id && !live.has(id));
  if (missing.length === 0) return;
  const oursIndex = mergeIndex(mergeList(sources.ours, entity));
  const theirsIndex = mergeIndex(mergeList(sources.theirs, entity));
  const baseIndex = mergeIndex(mergeList(sources.base, entity));

  const restored = [];
  for (const id of missing.sort()) {
    const mine = oursIndex.get(id) || null;
    const other = theirsIndex.get(id) || null;
    let item = null;
    let kept = "base";
    if (mine && other) {
      item = winner === "theirs" ? other : mine;
      kept = winner;
    } else if (mine || other) {
      item = mine || other;
      kept = mine ? "ours" : "theirs";
    } else {
      item = baseIndex.get(id) || null;
    }
    // Вернуть неоткуда: записи нет ни у кого. Дальше сработает обычная чистка
    // висячих ссылок — она хотя бы скажет об этом вслух.
    if (!item) continue;
    restored.push(item);
    report.conflicts.push({ code: "restoredRef", entity, id, kept, item });
  }
  if (restored.length === 0) return;
  const next = [...merged[entity], ...restored];
  merged[entity] = MERGE_ORDERED.includes(entity) ? mergeReorder(next) : next;
}

// Чем пользуются: множество идентификаторов, на которые ссылается коллекция.
function mergeRefs(list, key) {
  const ids = new Set();
  for (const item of list) if (item && item[key]) ids.add(item[key]);
  return ids;
}

// Счётчики номеров: номер не переиспользуется, поэтому берётся больший.
function mergeCounters(ours, theirs) {
  const counters = { ...((ours && ours.counters) || {}) };
  for (const [code, value] of Object.entries((theirs && theirs.counters) || {})) {
    const mine = Number(counters[code]) || 0;
    const other = Number(value) || 0;
    counters[code] = Math.max(mine, other);
  }
  return counters;
}

/**
 * Кластеры совместного номера.
 *
 * Метки, уже стоявшие под одним обозначением **в одном объекте** — у нас, у
 * них или в общем предке, — спорить между собой не могут: это намеренный
 * повтор, приём заказчика (G25, G96), а не столкновение двух счётчиков.
 * Такие метки собираются в кластер и дальше живут одним номером на всех.
 *
 * Отношение считается по каждому обозначению отдельно: метки, делившие «Т1»,
 * не становятся роднёй под «С5», куда одна из них потом переехала.
 *
 * Возвращает `(key, markId) -> id кластера`; одиночка сама себе кластер.
 */
function mergeNumberClusters(sources, codes) {
  const byKey = new Map();
  const find = (parent, id) => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root);
    let step = id;
    while (parent.get(step) !== root) {
      const next = parent.get(step);
      parent.set(step, root);
      step = next;
    }
    return root;
  };
  for (const source of sources) {
    if (!source) continue;
    const groups = new Map();
    for (const mark of mergeList(source, "marks")) {
      const code = mark && codes.get(mark.typeId);
      if (!code || typeof mark.id !== "string") continue;
      const key = code + "|" + mark.number;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(mark.id);
    }
    for (const [key, ids] of groups) {
      if (ids.length < 2) continue;
      let parent = byKey.get(key);
      if (!parent) {
        parent = new Map();
        byKey.set(key, parent);
      }
      for (const id of ids) if (!parent.has(id)) parent.set(id, id);
      const root = find(parent, ids[0]);
      for (const id of ids) {
        const other = find(parent, id);
        if (other !== root) parent.set(other, root);
      }
    }
  }
  return (key, markId) => {
    const parent = byKey.get(key);
    return parent && parent.has(markId) ? find(parent, markId) : markId;
  };
}

/**
 * Номера после слияния.
 *
 * Двое поставили по «Р15»: номер выдаётся счётчиком в пределах объекта, и в
 * разных браузерах он один и тот же. Разводить надо ровно такие метки — и
 * только их. Повтор номера сам по себе не поломка: несколько точечных
 * светильников одной группы носят «Т1» нарочно, модель это бережёт
 * (`compactNumbers`), и слияние обязано беречь тоже. Номер уже написан на
 * схеме, в таблице и в голове у монтажника, а результат слияния применяется
 * без спроса и обрывает историю — переписать его молча нельзя.
 *
 * Поэтому разводятся не метки, а **кластеры**: намеренная группа переезжает на
 * новый номер целиком, оставаясь группой. На номере остаётся кластер из общего
 * предка (его и написали на схеме), при равенстве — с меньшим id метки.
 * Правило симметрично: обе стороны считают его из одной пары и приходят к
 * одному ответу, иначе файлы в папке ходили бы по кругу.
 *
 * Возвращает `{marks, moves}`; `moves` — переезды намеренных повторов, по ним
 * переселяются принятые предупреждения.
 */
function mergeNumbers(marks, types, counters, sources, report) {
  const codes = new Map(types.map((type) => [type.id, type.code]));
  const known = mergeIndex(mergeList(sources.base, "marks"));
  const clusterOf = mergeNumberClusters([sources.base, sources.ours, sources.theirs], codes);

  const byKey = new Map();
  for (const mark of marks) {
    const code = codes.get(mark.typeId);
    if (!code || typeof mark.id !== "string") continue;
    const key = code + "|" + mark.number;
    let clusters = byKey.get(key);
    if (!clusters) {
      clusters = new Map();
      byKey.set(key, clusters);
    }
    const id = clusterOf(key, mark.id);
    let cluster = clusters.get(id);
    if (!cluster) {
      cluster = { key, code, number: mark.number, marks: [], inBase: false, minId: mark.id };
      clusters.set(id, cluster);
    }
    cluster.marks.push(mark);
    if (known.has(mark.id)) cluster.inBase = true;
    if (mark.id < cluster.minId) cluster.minId = mark.id;
  }

  // Занято всё, что в слитом объекте уже стоит: на каждом обозначении кто-то
  // да остаётся.
  const taken = new Set(byKey.keys());
  const moving = [];
  const staying = new Map();
  for (const [key, clusters] of byKey) {
    const list = [...clusters.values()];
    list.sort((a, b) => {
      const byBase = (a.inBase ? 0 : 1) - (b.inBase ? 0 : 1);
      if (byBase !== 0) return byBase;
      return a.minId < b.minId ? -1 : 1;
    });
    staying.set(key, list[0]);
    for (const cluster of list.slice(1)) moving.push(cluster);
  }
  if (moving.length === 0) return { marks, moves: [] };

  // Порядок выдачи не зависит от того, чей файл назвали «нашим».
  moving.sort((a, b) => (a.key === b.key ? (a.minId < b.minId ? -1 : 1) : a.key < b.key ? -1 : 1));

  const fixed = new Map();
  const moves = [];
  for (const cluster of moving) {
    const code = cluster.code;
    let next = Math.max(Number(counters[code]) || 0, Number(cluster.number) || 0);
    let candidate;
    do {
      next += 1;
      candidate = code + "|" + next;
    } while (taken.has(candidate) && next <= MARK_NUMBER_MAX);
    // Свободного номера в потолке `setMarkNumber` не нашлось. Выдать то, чего
    // руками не поставить, слияние не вправе — метка остаётся на своём номере,
    // а повтор покажет панель предупреждений.
    if (next > MARK_NUMBER_MAX) continue;
    taken.add(candidate);
    counters[code] = Math.max(Number(counters[code]) || 0, next);
    for (const mark of cluster.marks) fixed.set(mark.id, next);
    report.renumbered.push({
      markId: cluster.marks[0].id,
      markIds: cluster.marks.map((mark) => mark.id),
      code,
      from: cluster.number,
      to: next,
    });
    // Переехал намеренный повтор — вместе с ним переезжает и ответ «так и
    // задумано». Одиночной метке переносить нечего: вопроса о повторе на её
    // новом номере не возникнет.
    const typeIds = new Set(cluster.marks.map((mark) => mark.typeId));
    if (cluster.marks.length > 1 && typeIds.size === 1) {
      const rest = staying.get(cluster.key);
      moves.push({
        typeId: cluster.marks[0].typeId,
        code,
        from: cluster.number,
        to: next,
        // Старый номер остаётся повтором — значит вопрос там не снят, и ответ
        // не переезжает, а копируется.
        keepFrom: rest.marks.length > 1 && rest.marks[0].typeId === cluster.marks[0].typeId,
      });
    }
  }
  return {
    marks: marks.map((mark) => (fixed.has(mark.id) ? { ...mark, number: fixed.get(mark.id) } : mark)),
    moves,
  };
}

/**
 * Ссылки на то, чего в слитом объекте нет.
 *
 * Два разных случая, и путать их нельзя.
 *
 * **Справочник.** Категорию, тип метки, тип оборудования и модель модель
 * удалить, пока на них ссылаются, не даёт вовсе. Значит такое удаление здесь
 * не выполняется, а откатывается: запись возвращается (`mergeRestore`), и
 * ручная работа второго участника остаётся на месте.
 *
 * **Схема и помещение.** Их модель удалять разрешает и сама описывает, что при
 * этом уходит: `deleteScheme` уносит свои метки, блоки, контуры и размещения,
 * `deleteRoom` — свои контуры, а меткам обнуляет помещение. Слияние повторяет
 * её правило, а не выдумывает своё: воскрешать схему было бы гаданием ещё и
 * потому, что подложка лежит вне объекта. Каждая потеря — в отчёт, и само
 * удаление схемы или комнаты уже стоит там строкой «удалено: …».
 */
function mergeReferences(merged, report, sources, winner) {
  const schemes = mergeIndex(merged.schemes);
  const rooms = mergeIndex(merged.rooms);

  // Метка без схемы уходит вместе со схемой — по правилу `deleteScheme`.
  merged.marks = merged.marks.filter((mark) => {
    if (schemes.has(mark.schemeId)) return true;
    report.conflicts.push({ code: "danglingRef", entity: "marks", id: mark.id, kept: "none", item: mark });
    return false;
  });

  // Тип, на котором остались метки, и категория, на которой остались типы,
  // возвращаются: `typeHasMarks` и `categoryHasTypes` такого удаления не
  // допускают. Порядок важен — у вернувшегося типа тоже должна быть категория.
  mergeRestore(merged, "markTypes", mergeRefs(merged.marks, "typeId"), sources, report, winner);
  mergeRestore(merged, "categories", mergeRefs(merged.markTypes, "categoryId"), sources, report, winner);

  const categories = mergeIndex(merged.categories);
  merged.markTypes = merged.markTypes.filter((type) => {
    if (categories.has(type.categoryId)) return true;
    report.conflicts.push({ code: "danglingRef", entity: "markTypes", id: type.id, kept: "none", item: type });
    return false;
  });
  const liveTypes = mergeIndex(merged.markTypes);

  merged.marks = merged.marks.filter((mark) => {
    if (liveTypes.has(mark.typeId)) return true;
    // Комментарий ссылается на встроенный тип (G173), и в справочнике его нет
    // ни у одной из сторон — это не висячая ссылка. Без этой строки слияние
    // двух файлов выбрасывало бы все плашки как метки без типа.
    if (mark.typeId === COMMENT_TYPE_ID) return true;
    report.conflicts.push({ code: "danglingRef", entity: "marks", id: mark.id, kept: "none", item: mark });
    return false;
  });
  const marks = mergeIndex(merged.marks);

  merged.groups = merged.groups
    .map((group) => {
      const markIds = (group.markIds || []).filter((id) => marks.has(id));
      return markIds.length === group.markIds.length ? group : { ...group, markIds };
    })
    .filter((group) => {
      if (schemes.has(group.schemeId) && (group.markIds || []).length > 1) return true;
      report.conflicts.push({ code: "danglingRef", entity: "groups", id: group.id, kept: "none", item: group });
      return false;
    });
  const groups = mergeIndex(merged.groups);

  merged.outlines = merged.outlines.filter((outline) => {
    if (schemes.has(outline.schemeId) && rooms.has(outline.roomId)) return true;
    report.conflicts.push({ code: "danglingRef", entity: "outlines", id: outline.id, kept: "none", item: outline });
    return false;
  });

  /**
   * Чертёж: стены, проёмы и объекты схемы. Правило каждой ссылки взято у
   * модели, а не придумано здесь, — и ответы получаются **разные**:
   *
   *   — стена без схемы уходит вместе со схемой (`deleteScheme` уносит стены),
   *     объект схемы — тоже;
   *   — **проём без стены уходит вместе со стеной.** Воскрешать стену ради
   *     проёма не станем, хотя с типами меток поступаем наоборот (D13): там
   *     модель удалить занятую запись **не даёт**, а удалить стену вместе с её
   *     окнами она разрешает — так рисуют, стену переставляют десять раз за
   *     вечер. Возвращённая стена, которой человек решил не быть, молча
   *     осталась бы в развёртке и соврала; потерянное окно, наоборот,
   *     названо в отчёте вслух;
   *   — **вид объекта возвращается**: `deleteSchemeObjectKind` занятый вид
   *     удалить не даёт, и через двух участников это правило обходится ровно
   *     как с категориями и типами меток.
   */
  merged.walls = merged.walls.filter((wall) => {
    if (schemes.has(wall.schemeId)) return true;
    report.conflicts.push({ code: "danglingRef", entity: "walls", id: wall.id, kept: "none", item: wall });
    return false;
  });
  const walls = mergeIndex(merged.walls);

  merged.openings = merged.openings.filter((opening) => {
    if (walls.has(opening.wallId)) return true;
    report.conflicts.push({ code: "danglingRef", entity: "openings", id: opening.id, kept: "none", item: opening });
    return false;
  });

  const dropObject = (object) => {
    report.conflicts.push({
      code: "danglingRef",
      entity: "schemeObjects",
      id: object.id,
      kept: "none",
      item: object,
    });
    return false;
  };
  merged.schemeObjects = merged.schemeObjects.filter((object) =>
    schemes.has(object.schemeId) ? true : dropObject(object),
  );
  // Вид возвращается уже по уцелевшим объектам: вернуть его ради объекта,
  // который сам сейчас уйдёт вместе со своей схемой, — лишняя строка в отчёте
  // и лишняя запись в справочнике.
  mergeRestore(merged, "schemeObjectKinds", mergeRefs(merged.schemeObjects, "kindId"), sources, report, winner);
  const objectKinds = mergeIndex(merged.schemeObjectKinds);
  // Вид у объекта обязателен: безымянный прямоугольник на чертеже не значит
  // ничего. Вернуть его не вышло — значит записи нет ни у кого и ни в общем
  // снимке, и объект уходит вслед за ней, как тип без категории.
  //
  // **Вещь встроенного каталога (таск 154) этой проверки не знает**: её имя
  // лежит не в объекте, а в сборке, и справочнику она не ссылка. Спроси с неё
  // `kindId` — и каждая вещь, поставленная после каталога, вылетала бы при
  // первом же слиянии, то есть работа терялась бы молча.
  merged.schemeObjects = merged.schemeObjects.filter((object) =>
    object.catalogKey || objectKinds.has(object.kindId) ? true : dropObject(object),
  );

  // Тип модели и сама модель — такой же справочник: `equipmentTypeInUse` и
  // `equipmentInUse` удалить их «под» чужой работой не дают. Модель возвращаем
  // ради размещений, которые пережили чистку меток.
  mergeRestore(merged, "equipmentTypes", mergeRefs(merged.equipment, "typeId"), sources, report, winner);
  const placed = merged.placements.filter((placement) => marks.has(placement.markId));
  mergeRestore(merged, "equipment", new Set(equipmentModelReferences({ ...merged, placements: placed }).map(ref => ref.equipmentId)), sources, report, winner);
  mergeRestore(merged, "equipmentTypes", mergeRefs(merged.equipment, "typeId"), sources, report, winner);

  // Вернуть тип модели оказалось неоткуда. Тип у единицы необязателен («тип не
  // заполнен» — не поломка), а ссылка в никуда читается как пустая колонка и
  // молчит, — поэтому поле чистим, но вслух.
  const equipmentTypes = mergeIndex(merged.equipmentTypes);
  merged.equipment = merged.equipment.map((item) => {
    if (!item.typeId || equipmentTypes.has(item.typeId)) return item;
    report.conflicts.push({ code: "danglingType", entity: "equipment", id: item.id, kept: "ours", item });
    return { ...item, typeId: "" };
  });

  const equipment = mergeIndex(merged.equipment);
  merged.placements = merged.placements
    .map((placement) => {
      const links = Array.isArray(placement.links) ? placement.links.filter((id) => marks.has(id)) : placement.links;
      return Array.isArray(links) && links.length !== placement.links.length ? { ...placement, links } : placement;
    })
    .filter((placement) => {
      if (equipment.has(placement.equipmentId) && marks.has(placement.markId)) return true;
      report.conflicts.push({ code: "danglingRef", entity: "placements", id: placement.id, kept: "none", item: placement });
      return false;
    });

  // Привязка логики живёт, пока живы и метка, и логический сценарий: по
  // правилу модели обе уходят вместе с тем, к чему привязаны (`deleteMark`,
  // `deleteScenario`). Ссылки **блоков** сценариев на метки не чистятся — так
  // же, как при удалении метки: блок остаётся и называется «устройство
  // удалено», а `validate` говорит о сценарии строкой.
  const scenarios = mergeIndex(merged.scenarios);
  merged.logicBindings = merged.logicBindings.filter((binding) => {
    const scenario = scenarios.get(binding.scenarioId);
    if (marks.has(binding.markId) && scenario && scenario.kind === "logic") return true;
    report.conflicts.push({ code: "danglingRef", entity: "logicBindings", id: binding.id, kept: "none", item: binding });
    return false;
  });

  // Связь метки с вещью чертежа (R01). Вещь одна на связь, поэтому занятость
  // держится **здесь**: у двух участников могли связаться с одной вещью разные
  // метки, и в слитом объекте у прибора появилось бы две строки в списке — то
  // самое двоение, от которого пара и заводится. Первая по массиву —
  // по порядку постановки — связь сохраняет, остальные её теряют.
  const objects = mergeIndex(merged.schemeObjects);
  const linkedObjects = new Set();
  merged.marks = merged.marks.map((mark) => {
    const patch = {};
    if (mark.groupId && !groups.has(mark.groupId)) patch.groupId = null;
    if (mark.roomId && !rooms.has(mark.roomId)) patch.roomId = null;
    // Канал — часть связи, и записи перекладываются **как есть**: связь без
    // канала записана строкой, связь с каналом — объектом `{id, channel}`, и
    // пересборка списка из одних идентификаторов теряла бы канал на каждом
    // слиянии. Отсюда же и `id` берётся из обеих форм, а не прямо из элемента.
    const controls = Array.isArray(mark.controls)
      ? mark.controls.filter((item) => marks.has(typeof item === "string" ? item : item && item.id))
      : mark.controls;
    if (Array.isArray(controls) && controls.length !== mark.controls.length) patch.controls = controls;
    const next = Object.keys(patch).length === 0 ? mark : { ...mark, ...patch };
    // Привязка к стене, которой больше нет. Поля **убираются**, а не
    // обнуляются: метка без привязки и метка со снятой привязкой обязаны
    // читаться одинаково, иначе слияние дописало бы старой метке то, чего в
    // ней не было (G68). Строки в отчёт не идёт: привязку ставит автоматика по
    // месту метки (таск 127), а выбранную рукой стену (G202) здесь уже некому
    // держать — самой стены в слитом объекте нет, и терять, кроме ссылки в
    // пустоту, нечего.
    // Какие поля составляют привязку, знает модель, а не слияние: с таском
    // 143 их четыре (появился признак ручного выбора), и список в двух местах
    // разошёлся бы на первой же правке.
    if (mark.wallId && !walls.has(mark.wallId)) return markWithoutWall(next);
    // Связь с вещью, которой больше нет, или с вещью, уже занятой другой
    // меткой. Поле **убирается**, а не обнуляется: метка без связи и метка со
    // снятой связью обязаны читаться одинаково (G68). Какое поле составляет
    // связь, знает модель, а не слияние.
    const linked = markObjectId(next);
    if (linked === null) return next;
    const object = objects.get(linked);
    if (!object || object.schemeId !== next.schemeId || linkedObjects.has(linked)) {
      return markWithoutObject(next);
    }
    linkedObjects.add(linked);
    return next;
  });
  return merged;
}

/**
 * **Один номер у двух разных сущностей.**
 *
 * Номера сущностей раздают счётчики объекта (`model.nextId`), а счётчики у двух
 * разошедшихся копий **одни**: поставив каждый свою метку, напарники получают
 * один и тот же номер. Сложи такие копии по `id` — и метка одного из них молча
 * исчезнет, слившись с чужой. Это самая дорогая из возможных потерь: «вернуть
 * лишнюю метку — минута работы, восстановить потерянную — некому», и правило
 * здесь то же.
 *
 * Столкновением считается номер, который **у каждой стороны называет своё**
 * (`mergeSame` говорит «разные») и которого **нет у общего предка** — то есть
 * обе сущности заведены после расхождения. Есть у предка — это одна сущность,
 * правленная с двух сторон, и о ней говорит обычное правило спора.
 *
 * **Номер ищется внутри своего вида** (ADR 038). Счётчик у каждого вида свой,
 * и метка 110 рядом со стеной 110 — обычное состояние объекта, а не
 * столкновение: разведи их — и слияние переставляло бы номера на каждом
 * обмене файлами, без всякой на то причины. Спорят только две метки 110, и
 * переезд тоже идёт в своём виде: номер берётся у счётчика меток, а таблица
 * переездов отдаётся `idsReplace` названной по виду.
 *
 * До таска 251 номер был уникален по всем видам сразу, и правило было
 * обратным — «искать сразу по всем коллекциям». Перепутать два правила значит
 * либо потерять сущность (искали в своём виде при общем счётчике), либо
 * двигать номера впустую (ищем по всем видам при своих счётчиках); какое из них
 * верно, говорит версия формата объекта, а её ставит открытие.
 *
 * **Предка нет — номер всё равно разводится.** Без предка «оба завели» и «оба
 * правили» выглядят одинаково, и переезд превратит одну правленную сущность в
 * две. Это дешевле склейки: сложенные по одному номеру метка в (0,1; 0,1) и
 * метка в (0,9; 0,9) становятся одной, и одна из них пропадает молча. Правило
 * здесь то же, что у всего слияния, — «вернуть лишнюю метку минута работы,
 * восстановить потерянную некому», — поэтому без предка проигравший переезжает,
 * а не склеивается. Снимок-предок (`autosaveBase`) пишется на каждую нашу
 * запись ровно для того, чтобы этот случай и не наступал.
 *
 * ——— где это правило всё-таки слепо ———
 *
 * Содержимое — не доказательство, а лучшая из доступных примет, и обе её
 * слепоты названы здесь вслух:
 *
 *   — **двое завели одинаковое**: тот же тип, та же точка, тот же номер. Для
 *     слияния это одна сущность, и одна из двух пропадёт. Случай редкий
 *     (розетка в ту же точку с тем же номером) и видимый — метки на плане
 *     видно, — но он есть;
 *   — **сущность доехала до нас и напарник её правил**, а наш снимок-предок
 *     этого ещё не видел: содержимое разошлось, и переезд задвоит её. Поэтому
 *     предком для спора с напарником берётся **прежде прочитанный файл этого
 *     же напарника** (`autosave.autosaveFileBase`, таск 287): в нём сущность
 *     есть, и спорить не о чем. Сам снимок-предок с таска 287 лежит в
 *     хранилище браузера, а не только в памяти вкладки, — и состояния «предка
 *     нет вовсе» у объекта в общей папке больше не бывает.
 *
 * Где предка всё-таки нет — слияние об этом **говорит вслух**: переехавшие без
 * предка сущности идут в отчёт списком `doubled` (`mergeDoubled`).
 *
 * Сторона выбрана по правилу самого слияния: «вернуть лишнюю метку — минута
 * работы, восстановить потерянную — некому». Из двух слепот первая теряет, а
 * вторая двоит, и потому строже проверяется именно пропажа.
 *
 * Разобрать оба случая до конца может только номер, уникальный **между
 * участниками** (uuid или «номер плюс метка участника»). Нынешний номер —
 * счётчик объекта с единицы, слово заказчика, — и это его объявленная цена.
 *
 * Переезжает сторона, проигравшая спор, и переезжает **со всеми ссылками на
 * себя** (`model.idsReplace`). Свободные номера берутся у счётчика, сведённого
 * по обеим сторонам: иначе переезд встал бы на номер, занятый у напарника.
 *
 * В отчёт это не идёт: номер сущности человеку не виден, обозначение метки
 * остаётся её обозначением. Видимый **номер метки** разводит `mergeNumbers`, и
 * о нём слияние говорит вслух.
 */
function mergeIdClash(ours, theirs, base, winner) {
  // Таблица на каждый вид: номера свои у каждого вида, и спорят только
  // однородные сущности.
  const clashed = new Map();
  for (const entity of MERGE_ENTITIES) {
    if (entity === "reviewNotes") continue;
    const mine = new Map();
    for (const item of mergeList(ours, entity)) {
      if (item && typeof item.id === "string") mine.set(item.id, item);
    }
    const known = new Set();
    for (const item of mergeList(base, entity)) {
      if (item && typeof item.id === "string") known.add(item.id);
    }
    const found = [];
    for (const item of mergeList(theirs, entity)) {
      if (!item || typeof item.id !== "string" || known.has(item.id)) continue;
      const twin = mine.get(item.id);
      if (!twin || mergeSame(twin, item)) continue;
      if (!found.includes(item.id)) found.push(item.id);
    }
    if (found.length > 0) clashed.set(entity, found);
  }
  // Новый граф разводится целиком: совпавшая геометрия его узла не даёт
  // права склеить два физических назначения. Вложенные порты — свой вид.
  if (ROUTING_COLLECTIONS.some(kind => clashed.has(kind))) {
    for (const kind of ROUTING_COLLECTIONS) {
      const known = new Set(mergeList(base, kind).map(item => item.id));
      const mine = new Set(mergeList(ours, kind).map(item => item.id));
      const ids = mergeList(theirs, kind).filter(item => mine.has(item.id) && !known.has(item.id)).map(item => item.id);
      if (ids.length) clashed.set(kind, ids);
    }
  }
  // Совпадение тела порта не склеивает клеммы, добавленные к разным
  // прежним узлам: владельца сравниваем до переселения номеров.
  const portList = source => mergeList(source, "routingNodes").flatMap(node => (node.ports || []).map(port => ({ nodeId: node.id, port })));
  const basePorts = new Set(portList(base).map(entry => entry.port.id));
  const oursPorts = new Map(portList(ours).map(entry => [entry.port.id, entry]));
  const clashPorts = portList(theirs).filter(entry => !basePorts.has(entry.port.id) && oursPorts.has(entry.port.id) && (clashed.has("routingNodes") || oursPorts.get(entry.port.id).nodeId !== entry.nodeId || !mergeSame(oursPorts.get(entry.port.id).port, entry.port))).map(entry => entry.port.id);
  if (clashPorts.length) clashed.set("routingPorts", clashPorts);
  // A concurrent physical graph moves as a whole; identical display bindings
  // must not join functions belonging to different newly created units.
  if (EQUIPMENT_PERSISTED_COLLECTIONS.some(kind => clashed.has(kind))) {
    for (const kind of [...EQUIPMENT_PERSISTED_COLLECTIONS, "placements"]) {
      const known = new Set(mergeList(base, kind).map(item => item.id));
      const mine = new Set(mergeList(ours, kind).map(item => item.id));
      const ids = mergeList(theirs, kind).filter(item => mine.has(item.id) && !known.has(item.id) && (kind !== "placements" || item.unitId || item.functionId)).map(item => item.id);
      if (ids.length) clashed.set(kind, ids);
    }
  }
  if (clashed.size === 0) return { ours, theirs, reissued: [] };
  // Переезжает проигравший спор: обе стороны считают это из одной пары и
  // приходят к одному ответу.
  const moving = winner === "theirs" ? ours : theirs;
  const other = winner === "theirs" ? theirs : ours;
  const side = winner === "theirs" ? "ours" : "theirs";
  // Счётчики берутся по обеим сторонам, иначе новый номер встал бы на занятый
  // у напарника.
  let project = { ...moving, counters: mergeCounters(moving, other) };
  const moves = new Map();
  const reissued = [];
  for (const [entity, ids] of clashed) {
    const fresh = nextIds(project, entity, ids.length);
    project = fresh.project;
    moves.set(entity, new Map(ids.map((id, at) => [id, fresh.ids[at]])));
    ids.forEach((id, at) => reissued.push({ side, entity, was: id, now: fresh.ids[at] }));
  }
  const moved = idsReplace(project, moves);
  return winner === "theirs"
    ? { ours: moved.project, theirs, reissued }
    : { ours, theirs: moved.project, reissued };
}

/**
 * **Задвоенные сущности — то, о чём слияние до таска 287 молчало.**
 *
 * Переезд номера (`reissued`) бывает двух родов, и различает их **наличие
 * общего предка**:
 *
 *   — предок есть: столкнувшиеся сущности заведены **после** расхождения, то
 *     есть это две разные вещи, которым счётчик выдал один номер. Разводить их
 *     правильно, человеку сказать нечего — номер сущности он не видит;
 *   — предка нет: «каждый завёл своё» и «одно правили оба» снаружи выглядят
 *     одинаково (шапка `mergeIdClash`), и переезд мог развести **одну** вещь на
 *     две. Вот об этом и говорится вслух: что именно могло задвоиться и сколько.
 *
 * Поэтому список пуст ровно тогда, когда предок был, — и это же делает таск 287
 * проверяемым: предок у общей папки есть всегда, значит строка о задвоении на
 * общей папке не появляется вовсе.
 *
 * Отчёт `reissued` при этом не тронут (на нём стоят таски 272 и 275): список
 * считается **из** него, по слитому объекту, и ничего в нём не меняет.
 */
function mergeDoubled(reissued, merged, ancestor, typeCodes) {
  if (ancestor || reissued.length === 0) return [];
  const doubled = [];
  for (const item of reissued) {
    const list = Array.isArray(merged[item.entity]) ? merged[item.entity] : [];
    const moved = list.find((one) => one && one.id === item.now) || null;
    const label = mergeLabel(item.entity, moved, typeCodes) || MERGE_SUBJECTS[item.entity] || item.now;
    doubled.push({ entity: item.entity, id: item.now, label });
  }
  return doubled;
}

/**
 * Сливает два экземпляра одного объекта.
 *
 * `base` — общий предок (последний снимок, который видели обе стороны); без
 * него слияние становится объединением: удаления не видны, потому что «нет
 * сущности» и «сущность удалили» снаружи выглядят одинаково.
 *
 * Возвращает `{project, changed, changes, conflicts, renumbered, reissued,
 * doubled, counts}`: `changes` — что пришло со стороны (added | updated |
 * removed) с подписью каждой сущности, `conflicts` — где стороны разошлись и
 * чей вариант оставлен, `reissued` — сущности, чей номер переехал из-за
 * столкновения (`mergeIdClash`), `doubled` — те из них, которые могли
 * задвоиться, потому что общего предка не было (`mergeDoubled`).
 */
export function mergeProjects(ours, theirs, base, options = {}) {
  if (!ours || !theirs) return { project: ours || theirs || null, changed: false, changes: [], conflicts: [], renumbered: [], reissued: [], doubled: [], counts: { added: 0, updated: 0, removed: 0, conflicts: 0, renumbered: 0, doubled: 0 } };

  const winner = options.winner === "ours" || options.winner === "theirs" ? options.winner : mergeWinner(ours, theirs);
  const ancestor = base && areRelatedProjects(ours, base) ? base : null;
  const report = { changes: [], conflicts: [], renumbered: [], reissued: [] };

  // Один номер у двух разных сущностей — и одна из них переезжает (см.
  // `mergeIdClash`). Делается это **до** сложения коллекций: дальше сущности
  // ищутся по `id`, и столкнувшиеся были бы сложены в одну.
  const parted = mergeIdClash(ours, theirs, ancestor, winner);
  ours = parted.ours;
  theirs = parted.theirs;
  report.reissued = parted.reissued;

  const merged = { ...ours };
  // Коллекция, которой не знала ни одна сторона, так и остаётся незаведённой:
  // список пуст и заводить его не на чем.
  const absent = [];
  for (const entity of MERGE_ENTITIES) {
    if (entity === "reviewNotes") continue;
    merged[entity] = mergeCollection(entity, ours, theirs, ancestor, report, winner);
    if (
      MERGE_OPTIONAL.includes(entity) &&
      !Array.isArray(ours[entity]) &&
      !Array.isArray(theirs[entity])
    ) {
      absent.push(entity);
    }
  }

  const sources = { ours, theirs, base: ancestor };
  merged.counters = mergeCounters(ours, theirs);
  if (Array.isArray(ours.reviewNotes) || Array.isArray(theirs.reviewNotes)) {
    const preferred = winner === "theirs" ? theirs : ours;
    const incoming = winner === "theirs" ? ours : theirs;
    const notes = mergeProjectReviewNotes({ ...merged, reviewNotes: preferred.reviewNotes || [] }, incoming.reviewNotes || []);
    merged.reviewNotes = notes.project.reviewNotes;
    merged.counters = notes.project.counters;
    for (const conflict of notes.conflicts) {
      const item = merged.reviewNotes.find(note => note.key === conflict.key);
      report.conflicts.push({code: "bothChanged", entity: "reviewNotes", id: item?.id, kept: winner, item, other: conflict.incoming});
    }
    for (const item of merged.reviewNotes) {
      const prior = (ours.reviewNotes || []).find(note => note.key === item.key);
      if (!prior || !mergeSame(prior, item)) report.changes.push({entity: "reviewNotes", id: item.id, action: prior ? "updated" : "added", item});
    }
  }

  mergeAccepted(merged, ours, theirs);
  // Сначала состав, потом номера: вернувшийся тип приводит с собой свои метки,
  // и разводить обозначения надо уже по окончательному списку.
  mergeReferences(merged, report, sources, winner);
  const numbered = mergeNumbers(merged.marks, merged.markTypes, merged.counters, sources, report);
  merged.marks = numbered.marks;
  // Ответы «так и задумано» едут за своими обозначениями: вопрос уже задан и
  // закрыт, а переспросить слияние не может — оно применяется молча.
  const accepted = renumberAcceptedRepeats(merged, numbered.moves);
  if (accepted) merged.accepted = accepted;
  for (const entity of absent) {
    if (merged[entity].length === 0) delete merged[entity];
  }

  // Дата всего документа нужна только для настоящего конфликта.
  // Например, новая метка коллеги не должна отменить наше переименование.
  const sideFor = key => !ancestor ? null
    : mergeSame(theirs[key],ancestor[key]) ? "ours"
    : mergeSame(ours[key],ancestor[key]) ? "theirs" : null;
  if (!mergeSame(ours.name, theirs.name)) {
    const changed = sideFor("name");
    merged.name = (changed || winner) === "theirs" ? theirs.name : ours.name;
    if (!changed) report.conflicts.push({ code: "bothChanged", entity: "name", id: ours.id, kept: winner,
      item: { name: merged.name }, other: { name: winner === "theirs" ? ours.name : theirs.name } });
  }
  if (!mergeSame(ours.view, theirs.view)) merged.view = (sideFor("view") || winner) === "theirs" ? theirs.view : ours.view;
  for (const [key,merge] of [["stamp",mergeStamp],["site",mergeSite],["building",mergeBuilding]]) {
    const changed = sideFor(key);
    if (!changed) merge(merged,ours,theirs,winner);
    else if (changed === "theirs") {
      if (theirs[key] === undefined) delete merged[key];
      else merged[key] = theirs[key];
    }
  }
  if (ours.routingVersion === 1 || theirs.routingVersion === 1) {
    merged.routingVersion = 1;
    merged.formatVersion = 11;
    const mine = ours.routingSettings, incoming = theirs.routingSettings, prior = ancestor?.routingSettings;
    const settings = mine === undefined ? incoming : incoming === undefined ? mine : mergeSame(mine, prior) ? incoming : mergeSame(incoming, prior) ? mine : winner === "theirs" ? incoming : mine;
    if (settings !== undefined) merged.routingSettings = settings;
    if (mine !== undefined && incoming !== undefined && !mergeSame(mine, incoming) && !mergeSame(mine, prior) && !mergeSame(incoming, prior)) report.conflicts.push({ code: "bothChanged", entity: "routingSettings", id: ours.id, kept: winner, item: settings, other: settings === mine ? incoming : mine });
    const reconciled = routingReconcile(merged);
    for (const kind of ROUTING_COLLECTIONS) {
      if (!merged[kind]) continue;
      for (const item of merged[kind]) {
        const repaired = reconciled[kind].find(record => record.id === item.id);
        if (routingInputStamp(item) !== routingInputStamp(repaired)) report.conflicts.push({ code: "danglingRef", entity: kind, id: item.id, kept: winner, item: repaired, other: item });
      }
    }
    Object.assign(merged, reconciled);
    // Снимок проверки не подтверждает граф, чьи части пришли из разных копий.
    const routingChanged = ROUTING_COLLECTIONS.some(kind => !mergeSame(ours[kind], merged[kind])) || !mergeSame(ours.routingSettings, merged.routingSettings);
    if (routingChanged) for (const kind of ["routingLines", "routingCables"]) if (merged[kind]) merged[kind] = merged[kind].map(item => ({ ...item, review: { ...item.review, status: "stale" } }));
  }
  // Ключ проекта сходится. Есть у одного — берут оба: это факт, а не мнение, и
  // после первой же встречи родство перестаёт быть догадкой. Есть у обоих и
  // разные (копии разошлись до появления ключей) — берётся меньший по строке:
  // правило одинаково с обеих сторон, поэтому за один обмен файлами ключ у них
  // становится общим. Нет ни у кого — поле не заводится, старый объект
  // остаётся прежним.
  const mergedKey = mergeMergeKeys(mergeKeyOf(ours), mergeKeyOf(theirs));
  if (mergedKey) merged.key = mergedKey;
  if (theirs.createdAt && (!merged.createdAt || theirs.createdAt < merged.createdAt)) merged.createdAt = theirs.createdAt;
  merged.updatedAt = String(theirs.updatedAt || "") > String(ours.updatedAt || "") ? theirs.updatedAt : ours.updatedAt;

  // Подписи для отчёта считаются по слитому справочнику: тип метки мог приехать
  // тем же слиянием.
  // Код встроенного комментария в отчёт подставляется отдельно: в справочнике
  // его нет, и без этого плашка значилась бы в отчёте голым номером.
  const typeCodes = new Map(merged.markTypes.map((type) => [type.id, type.code]));
  typeCodes.set(COMMENT_TYPE_ID, commentCodeOf(merged));
  for (const change of report.changes) change.label = mergeLabel(change.entity, change.item, typeCodes);
  for (const conflict of report.conflicts) conflict.label = mergeLabel(conflict.entity, conflict.item, typeCodes);

  const doubled = mergeDoubled(report.reissued, merged, ancestor, typeCodes);

  const counts = {
    added: report.changes.filter((change) => change.action === "added").length,
    updated: report.changes.filter((change) => change.action === "updated").length,
    removed: report.changes.filter((change) => change.action === "removed").length,
    conflicts: report.conflicts.length,
    renumbered: report.renumbered.length,
    doubled: doubled.length,
  };

  // Слияние, в котором не изменилось ничего, кроме служебных полей — ключа
  // проекта и отметки времени, — применяется молча: показывать «приехали
  // правки: 0» и обрывать историю не за что. Работой это не является ни в
  // каком смысле, а ключ до объекта доехать должен.
  if (EQUIPMENT_PERSISTED_COLLECTIONS.some(kind => (merged[kind] || []).length) || (merged.placements || []).some(row => row.unitId != null || row.functionId != null || row.bindingRole != null)) merged.formatVersion = projectFormatVersion(merged);
  const quiet = mergeSame({ ...ours, key: merged.key, updatedAt: merged.updatedAt }, merged);

  return {
    project: merged,
    changed: !mergeSame(ours, merged),
    quiet,
    changes: report.changes,
    conflicts: report.conflicts,
    renumbered: report.renumbered,
    // Переехавшие номера сущностей: `[{side, entity, was, now}]`. Вид назван:
    // номер свой у каждого вида (ADR 038), и `was: "110"` без вида не говорит,
    // чей ключ сменился. Человеку они не показываются — номер сущности он не
    // видит, — но тому, кто держит состояние по `markId` (выделение, живое
    // состояние дома), нужно знать, что ключ сменился.
    reissued: report.reissued,
    // Что из переехавшего могло оказаться одной и той же сущностью дважды:
    // список непуст только там, где общего предка не было (`mergeDoubled`).
    // Об этом слияние говорит человеку словами — в отчёте панели.
    doubled,
    counts,
  };
}
