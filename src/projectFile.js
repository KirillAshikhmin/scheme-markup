import { usedImageIds, migrateWallThicknessOffsets } from "./model.js";
import { routingReconcile } from "./routing/model.js";
// Формат файла проекта: один zip с project.json, планами в schemes/ и README.txt.
// Zip пишется и читается здесь же, без библиотек: CompressionStream("deflate-raw")
// там, где он есть, и «stored» (без сжатия) там, где его нет. Читаются оба варианта.
import { strings, text } from "./strings.js";
import { migrateDevices, migrateThingMarks, thingMarksMigrated } from "./deviceMigrate.js";
import {
  FORMAT_VERSION,
  FORMAT_VERSION_IDS,
  FORMAT_VERSION_KIND_IDS,
  FORMAT_VERSION_MAX,
  fillTypeSizes,
  idsMigrate,
  migrateCommentType,
  migrateScenarioLib,
  migrateScenarios,
  migrateTypeKinds,
  migrateVacuumShape,
  projectFormatVersion,
} from "./model.js";

// `FORMAT_VERSION` — историческая пятёрка (объект без сценариев прежней
// сборки); `FORMAT_VERSION_IDS` — восьмёрка, объект с общим счётчиком номеров
// (ADR 030); `FORMAT_VERSION_KIND_IDS` — версия, которой пишет эта сборка:
// счётчик у каждого вида (ADR 038).
export { FORMAT_VERSION, FORMAT_VERSION_IDS, FORMAT_VERSION_KIND_IDS };

export const PROJECT_ENTRY = "project.json";
export const SCHEMES_DIR = "schemes/";
export const README_ENTRY = "README.txt";
// Кто записал этот архив. Отдельной записью, а не полем в `project.json`:
// участник — свойство браузера, а не объекта, и ехать вместе с данными ему
// нельзя. Записи может не быть вовсе — у файлов прежних сборок её нет.
export const WRITER_ENTRY = "writer.json";

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIGNATURE = 0x06054b50;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const END_HEADER_SIZE = 22;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const UTF8_FLAG = 0x0800;
const ZIP64_MARK = 0xffffffff;
const MAX_ZIP_BYTES = 0xfffffffe;

// Тип картинки восстанавливается по расширению: имя файла в архиве — всё,
// что о ней известно после распаковки.
const IMAGE_TYPES = [
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/jpeg", "jpeg"],
];

function fileError(key, vars) {
  const error = new Error(text("errors." + key, vars));
  error.code = key;
  return error;
}

// ——— байты ———————————————————————————————————————————————————————————

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder("utf-8");

function encodeText(value) {
  return utf8Encoder.encode(value);
}

function decodeText(bytes) {
  return utf8Decoder.decode(bytes);
}

async function toBytes(data) {
  if (data == null) return new Uint8Array(0);
  if (data instanceof Uint8Array) return data;
  if (typeof data === "string") return encodeText(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data.arrayBuffer === "function") return new Uint8Array(await data.arrayBuffer());
  throw fileError("archiveBroken");
}

let crcTable = null;

export function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      }
      crcTable[n] = value >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function hasCompression() {
  return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
}

async function collectStream(readable) {
  const reader = readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    const chunk = step.value instanceof Uint8Array ? step.value : new Uint8Array(step.value);
    chunks.push(chunk);
    total += chunk.length;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

// Поток, а не один кусок: большой план не держит вкладку — между чтениями
// управление возвращается странице.
async function pipeBytes(bytes, transform) {
  const source = new Blob([bytes]).stream().pipeThrough(transform);
  return collectStream(source);
}

async function deflateRaw(bytes) {
  return pipeBytes(bytes, new CompressionStream("deflate-raw"));
}

async function inflateRaw(bytes) {
  try {
    return await pipeBytes(bytes, new DecompressionStream("deflate-raw"));
  } catch {
    throw fileError("archiveBroken");
  }
}

// ——— запись zip ——————————————————————————————————————————————————————

function dosStamp(date) {
  const year = date.getUTCFullYear();
  if (year < 1980) return { time: 0, date: (1 << 5) | 1 };
  return {
    time: (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate(),
  };
}

function headerBuffer(size) {
  const bytes = new Uint8Array(size);
  return { bytes, view: new DataView(bytes.buffer) };
}

/**
 * Собирает zip из списка {name, data, compress}. `data` — Uint8Array, ArrayBuffer,
 * строка или Blob. Размеры известны заранее, дескрипторов данных нет — архив
 * открывается штатным распаковщиком ОС.
 */
export async function writeZip(files, options = {}) {
  const allowCompression = options.compress !== false && hasCompression();
  const stamp = dosStamp(options.date instanceof Date ? options.date : new Date());
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  const list = [...files];

  const parts = [];
  const central = [];
  let offset = 0;

  for (let index = 0; index < list.length; index += 1) {
    const entry = list[index];
    const nameBytes = encodeText(entry.name);
    const source = await toBytes(entry.data);
    const wantCompression = entry.compress === false ? false : allowCompression;

    let method = METHOD_STORED;
    let payload = source;
    if (wantCompression && source.length > 0) {
      const packed = await deflateRaw(source);
      if (packed.length < source.length) {
        method = METHOD_DEFLATE;
        payload = packed;
      }
    }
    const crc = crc32(source);

    const local = headerBuffer(LOCAL_HEADER_SIZE + nameBytes.length);
    local.view.setUint32(0, LOCAL_SIGNATURE, true);
    local.view.setUint16(4, 20, true);
    local.view.setUint16(6, UTF8_FLAG, true);
    local.view.setUint16(8, method, true);
    local.view.setUint16(10, stamp.time, true);
    local.view.setUint16(12, stamp.date, true);
    local.view.setUint32(14, crc, true);
    local.view.setUint32(18, payload.length, true);
    local.view.setUint32(22, source.length, true);
    local.view.setUint16(26, nameBytes.length, true);
    local.view.setUint16(28, 0, true);
    local.bytes.set(nameBytes, LOCAL_HEADER_SIZE);

    parts.push(local.bytes, payload);
    central.push({ nameBytes, method, crc, packedSize: payload.length, size: source.length, offset });
    offset += local.bytes.length + payload.length;
    if (offset > MAX_ZIP_BYTES) throw fileError("archiveTooBig");
    if (onProgress) onProgress({ done: index + 1, total: list.length, name: entry.name });
  }

  const directoryOffset = offset;
  let directorySize = 0;
  for (const entry of central) {
    const header = headerBuffer(CENTRAL_HEADER_SIZE + entry.nameBytes.length);
    header.view.setUint32(0, CENTRAL_SIGNATURE, true);
    header.view.setUint16(4, 20, true);
    header.view.setUint16(6, 20, true);
    header.view.setUint16(8, UTF8_FLAG, true);
    header.view.setUint16(10, entry.method, true);
    header.view.setUint16(12, stamp.time, true);
    header.view.setUint16(14, stamp.date, true);
    header.view.setUint32(16, entry.crc, true);
    header.view.setUint32(20, entry.packedSize, true);
    header.view.setUint32(24, entry.size, true);
    header.view.setUint16(28, entry.nameBytes.length, true);
    header.view.setUint32(42, entry.offset, true);
    header.bytes.set(entry.nameBytes, CENTRAL_HEADER_SIZE);
    parts.push(header.bytes);
    directorySize += header.bytes.length;
  }

  const end = headerBuffer(END_HEADER_SIZE);
  end.view.setUint32(0, END_SIGNATURE, true);
  end.view.setUint16(8, central.length, true);
  end.view.setUint16(10, central.length, true);
  end.view.setUint32(12, directorySize, true);
  end.view.setUint32(16, directoryOffset, true);
  parts.push(end.bytes);
  if (directoryOffset + directorySize + END_HEADER_SIZE > MAX_ZIP_BYTES) throw fileError("archiveTooBig");

  return new Blob(parts, { type: "application/zip" });
}

// ——— чтение zip ——————————————————————————————————————————————————————

function findEndHeader(bytes, view) {
  const limit = Math.max(0, bytes.length - 0xffff - END_HEADER_SIZE);
  for (let at = bytes.length - END_HEADER_SIZE; at >= limit; at -= 1) {
    if (view.getUint32(at, true) === END_SIGNATURE) return at;
  }
  return -1;
}

/** Распаковывает zip в Map «имя файла → байты». Понимает stored и deflate. */
export async function readZip(blob) {
  const bytes = await toBytes(blob);
  if (bytes.length < END_HEADER_SIZE) throw fileError("notAProject");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const endAt = findEndHeader(bytes, view);
  if (endAt < 0) throw fileError("notAProject");

  const count = view.getUint16(endAt + 10, true);
  const directorySize = view.getUint32(endAt + 12, true);
  const directoryOffset = view.getUint32(endAt + 16, true);
  if (directoryOffset === ZIP64_MARK || directorySize === ZIP64_MARK || count === 0xffff) {
    throw fileError("zip64Unsupported");
  }
  if (directoryOffset + directorySize > bytes.length) throw fileError("archiveBroken");

  const entries = new Map();
  let at = directoryOffset;
  for (let index = 0; index < count; index += 1) {
    if (at + CENTRAL_HEADER_SIZE > bytes.length) throw fileError("archiveBroken");
    if (view.getUint32(at, true) !== CENTRAL_SIGNATURE) throw fileError("archiveBroken");
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localOffset = view.getUint32(at + 42, true);
    const name = decodeText(bytes.subarray(at + CENTRAL_HEADER_SIZE, at + CENTRAL_HEADER_SIZE + nameLength));
    at += CENTRAL_HEADER_SIZE + nameLength + extraLength + commentLength;

    if (name.endsWith("/")) continue;
    if (packedSize === ZIP64_MARK || size === ZIP64_MARK || localOffset === ZIP64_MARK) {
      throw fileError("zip64Unsupported");
    }
    if (localOffset + LOCAL_HEADER_SIZE > bytes.length) throw fileError("archiveBroken");
    if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) throw fileError("archiveBroken");

    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataAt = localOffset + LOCAL_HEADER_SIZE + localNameLength + localExtraLength;
    if (dataAt + packedSize > bytes.length) throw fileError("archiveBroken");

    const payload = bytes.subarray(dataAt, dataAt + packedSize);
    let content;
    if (method === METHOD_STORED) content = payload.slice();
    else if (method === METHOD_DEFLATE) content = await inflateRaw(payload);
    else throw fileError("archiveBroken");

    if (content.length !== size || crc32(content) !== crc) {
      // Имя записи едет вместе с ошибкой: сверке архива есть что назвать
      // пользователю, а «архив повреждён» без места ему ничего не говорит.
      const broken = fileError("archiveBroken");
      broken.entry = name;
      throw broken;
    }
    entries.set(name, content);
  }
  return entries;
}

// ——— файл проекта ————————————————————————————————————————————————————

function extensionFor(type) {
  const found = IMAGE_TYPES.find((pair) => pair[0] === String(type || "").toLowerCase());
  return found ? found[1] : "bin";
}

function typeForExtension(extension) {
  const found = IMAGE_TYPES.find((pair) => pair[1] === String(extension || "").toLowerCase());
  return found ? found[0] : "";
}

// Идентификатор изображения попадает в имя файла: кодируем, чтобы «/» и прочее
// не разъехались по папкам, и раскодируем обратно — id восстанавливается точно.
function encodeImageId(id) {
  return encodeURIComponent(String(id));
}

function decodeImageId(name) {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

// Поставщик один — store отдаёт Map. Всё остальное отвергается: тихо вернуть
// пустой список значило бы упаковать объект без единого плана и промолчать.
export function assertProjectImages(project, images) {
  const available = new Map(imageEntries(images));
  for (const id of usedImageIds(project)) {
    const file = available.get(id);
    if (!file || (file.size ?? file.byteLength) === 0) {
      const scheme = project.schemes.find(row => row.imageId === id);
      throw fileError("missingPlanFile", {name: scheme.name || id});
    }
  }
}

function imageEntries(images) {
  if (images == null) return [];
  if (!(images instanceof Map)) throw fileError("imagesNotMap");
  return [...images.entries()];
}

function looksLikeProject(value) {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    typeof value.id === "string" &&
    Array.isArray(value.categories) &&
    Array.isArray(value.markTypes) &&
    Array.isArray(value.schemes) &&
    Array.isArray(value.marks)
  );
}

// Единственное место, где живут миграции формата: версия из будущего отвергается,
// прошлые версии доводятся до текущей здесь.
//
// `options.library` — дверь узнавания библиотечного скрипта (`(source) -> ref |
// null`, её делает `src/scenarioLib.js`). Её передаёт тот, у кого есть реестр:
// `unpackProject` — от вызывающего, упаковка — не передаёт вовсе (объект к тому
// времени уже переведён, а заново узнавать нечего). Двери нет — текст
// сценариев остаётся текстом, и файл читается ровно как прежде (G68).
export function migrateProject(loaded, options = {}) {
  const version = options.stored && loaded.formatVersion == null ? 1 : Number(loaded.formatVersion);
  if (!Number.isFinite(version) || version < 1) throw fileError("foreignProject");
  // Читаются все версии этой сборки: 5 — объект без сценариев, 6 — с ними
  // (таск 01 сценариев), 7 — со ссылками на библиотеку (таск 06 просмотра).
  // Версия выше — файл более новой сборки.
  if (version > FORMAT_VERSION_MAX) {
    throw fileError("futureVersion", { version, current: FORMAT_VERSION_MAX });
  }
  migrateWallThicknessOffsets(loaded);
  // Объект из базы и файл проходят одну последовательность преобразований.
  // В базе ссылка на уже актуальный объект нужна для пропуска лишней записи.
  const complete = Array.isArray(loaded.rooms) && Array.isArray(loaded.outlines)
    && Array.isArray(loaded.groups) && loaded.counters && typeof loaded.counters === "object";
  const filled = options.stored && complete ? loaded : {
    ...loaded,
    // Версия — по содержимому (`projectFormatVersion`): объект без сценариев
    // остаётся версией 5 и байт в байт прежним файлом.
    formatVersion: projectFormatVersion(loaded),
    rooms: Array.isArray(loaded.rooms) ? loaded.rooms : [],
    // Файл версии 1 контуров не знает: поле дописывается здесь, чтобы дальше
    // по коду `project.outlines` всегда был списком, а не «иногда undefined».
    outlines: Array.isArray(loaded.outlines) ? loaded.outlines : [],
    groups: Array.isArray(loaded.groups) ? loaded.groups : [],
    counters: loaded.counters && typeof loaded.counters === "object" ? loaded.counters : {},
  };
  // Вид типа (точка или линия) в файлах версий 1 и 2 не записан. Правило вывода
  // — в модели: тип с метками одного вида переводится молча, а догадка
  // отмечается и показывается пользователю списком на правку. Миграция
  // идемпотентна: у объекта, где вид уже проставлен, она возвращает тот же
  // объект — иначе упаковка правила бы то, что сама же и сверяет.
  // Комментарий перестал быть строкой справочника (G173): объект сборки, где
  // он ею был, переводится на встроенный тип — молча и без правки подписей.
  // Размеры по умолчанию (D28) доходят до справочника, заведённого раньше них:
  // у типа без размеров они проставляются по шаблону. Трогается только
  // справочник — метки новых полей не получают.
  // Знак «РП» (таск 280, G414): трапеция, доставшаяся от прежнего шаблона,
  // становится кругом со срезом — у типа с этим кодом, ровно этим знаком и без
  // названного изображения. Меняется одно поле справочника, метки не трогаются.
  // Сценарии (таск 01): терпимое чтение, у объекта без них — тот же объект.
  // Ссылка на библиотечный скрипт (таск 06 просмотра): текст, совпавший с
  // библиотечным побайтово, уезжает в `scenario.lib`; без реестра — ничего.
  // Аксессуары (правка после сборки сценариев): выключатель без реле — с
  // реле, кондиционер — термостат; ссылки сценариев переезжают вслед.
  // Номера вместо uuid (G08–G11, ADR 030) — **после** миграций, которые
  // удаляют сущности (комментарий-тип, нечитаемый сценарий), чтобы ушедшее не
  // съедало номера, и **до** перевода аксессуаров: тот переселяет адреса в
  // опциях привязок, а адрес — это номер метки, и считать его он умеет только
  // у пронумерованного объекта. Следом метки приборов получают вещи: их номера
  // идут за номерами всего прежнего. Вещи достраиваются **один раз на объект**
  // (`thingMarksMigrated`): файл, уже прошедший эту сборку, приходит версией 8,
  // и снятую рукой связь второе открытие не возвращает.
  const dictionary = migrateVacuumShape(
    fillTypeSizes(migrateCommentType(migrateTypeKinds(filled).project).project).project,
  ).project;
  const renumbered = idsMigrate(
    migrateScenarioLib(migrateScenarios(dictionary).project, options.library).project,
  ).project;
  const numbered = thingMarksMigrated(loaded) ? renumbered : migrateThingMarks(renumbered).project;
  const migrated = routingReconcile(migrateDevices(numbered).project);
  // Миграция могла убрать нечитаемые записи — версия считается по итогу.
  const current = projectFormatVersion(migrated);
  return migrated.formatVersion === current ? migrated : { ...migrated, formatVersion: current };
}

// Календарный день пользователя, а не UTC: разметку правят вечером, и
// `toISOString()` в UTC+3 после девяти вечера помечает файл вчерашним числом —
// в папке загрузок это путает сильнее, чем кажется.
function fileLocalDay(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

// Отметка времени с местным смещением: «2026-09-16T01:19:00+03:00».
// По-прежнему ISO-8601 с зоной, но читается тем, кто файл и сделал.
function fileLocalStamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? "-" : "+";
  const minutes = Math.abs(offset);
  return (
    fileLocalDay(date) +
    "T" +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes()) +
    ":" +
    pad(date.getSeconds()) +
    sign +
    pad(Math.floor(minutes / 60)) +
    ":" +
    pad(minutes % 60)
  );
}

function readmeText(project, date) {
  return text("file.readme", {
    name: project.name || strings.project.untitled,
    date: fileLocalStamp(date),
    schemes: project.schemes.length,
    marks: project.marks.length,
    version: projectFormatVersion(project),
  }) + "\n";
}

// Имя записи плана в архиве: одно место и на упаковку, и на сверку.
function imageEntryName(id, blob) {
  return SCHEMES_DIR + encodeImageId(id) + "." + extensionFor(blob && blob.type);
}

// Текст project.json. Объект проводится через ту же нормализацию, что и при
// чтении: тогда сверка сравнивает текст с текстом, а не «почти то же самое».
function projectJsonText(project) {
  return JSON.stringify(migrateProject({ ...project, formatVersion: projectFormatVersion(project) }), null, 2);
}

/**
 * Имя объекта, пригодное для файла: без запрещённых символов, в одну строку и
 * не длиннее шестидесяти знаков. Отдельно от `projectFileName` потому, что
 * имён у объекта два и различает их ровно дата: ручная выгрузка — копия «на
 * память», и день в её имени полезен; снимок в папке автосохранения
 * переписывается сам, и дата завела бы там по файлу на каждый день
 * (`autosave.autosaveSnapshotName`).
 */
export function projectFileBase(project) {
  const raw = String((project && project.name) || strings.project.untitled);
  const safe = raw
    .replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    // Обрезка — **после** чистки и ещё раз подчищенная: разрез по шестидесятому
    // знаку может прийтись на пробел, и в папку загрузок уехало бы имя вида
    // «… — Развёртки -2026-10-10.png» (видно на живом прогоне T130).
    .slice(0, 60)
    .trim();
  return safe || strings.project.untitled;
}

/** Имя для ручной выгрузки: «<объект>-<дата>.zip». */
export function projectFileName(project, now) {
  const date = now instanceof Date ? now : new Date();
  return projectFileBase(project) + "-" + fileLocalDay(date) + ".zip";
}

// Текст writer.json. Формат нарочно скудный: кто писал, про какой проект и
// когда. Ключ проекта здесь — копия того, что лежит в `project.json`: главным
// остаётся объект, а эта запись делает файл понятным сам по себе, без разбора
// всего архива. Слова заказчика: «надо в writer писать идентификатор объекта
// постоянный».
function writerJsonText(member, projectKey, date) {
  const writer = { member: String(member), writtenAt: date.toISOString() };
  if (projectKey) writer.projectKey = String(projectKey);
  return JSON.stringify(writer, null, 2) + "\n";
}

/**
 * Упаковывает объект и планы в один zip.
 * `images` — Map «imageId → Blob» (или ничего, если планов нет); картинки кладутся
 * как есть, без пережатия. `options.onProgress({done, total, name})`.
 * `options.member` — идентификатор участника; с ним в архив кладётся
 * `writer.json`, и файл опознаётся своим даже после переименования руками.
 */
export async function packProject(project, images, options = {}) {
  if (!looksLikeProject(project)) throw fileError("foreignProject");
  const date = options.date instanceof Date ? options.date : new Date();
  assertProjectImages(project, images);
  const forFile = migrateProject({ ...project, formatVersion: projectFormatVersion(project) });
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;

  const files = [{ name: PROJECT_ENTRY, data: projectJsonText(forFile) }];
  for (const [id, blob] of imageEntries(images)) {
    if (!id || !blob) continue;
    files.push({ name: imageEntryName(id, blob), data: blob, compress: false });
  }
  files.push({ name: README_ENTRY, data: readmeText(forFile, date) });
  // Отметка участника — только у снимка в общей папке: его и надо узнавать
  // среди чужих. В копию «на память», которую отдаёт «Сохранить в файл»,
  // метка браузера не кладётся — эту копию уносят и передают.
  if (typeof options.member === "string" && options.member) {
    files.push({ name: WRITER_ENTRY, data: writerJsonText(options.member, forFile.key, date) });
  }

  const blob = await writeZip(files, {
    date,
    compress: options.compress,
    onProgress: onProgress ? (step) => onProgress({ ...step, phase: "pack" }) : undefined,
  });

  // Файл проекта — единственная настоящая резервная копия объекта. Отдать его,
  // не прочитав обратно, значит узнать о сбое записи в день восстановления,
  // когда восстанавливать будет уже нечего.
  if (options.verify !== false) {
    await verifyProjectFile(blob, forFile, images, { onProgress, member: options.member });
  }
  return blob;
}

/**
 * Сверяет собранный архив с тем, что в него клали: читает его обратно тем же
 * кодом, которым его прочитает пользователь, и сравнивает по существу — текст
 * `project.json`, разобранный объект, состав и содержимое планов, наличие
 * `README.txt`. Расхождение — ошибка `fileCheckFailed` с указанием места.
 *
 * Планы сверяются длиной и CRC32 исходных байтов против распакованных.
 * `readZip` уже сверил каждую запись с контрольной суммой из её заголовка;
 * здесь замыкается вторая половина — что в заголовок попала сумма тех самых
 * байтов, которые клали. Побайтовое сравнение дало бы ровно тот же ответ
 * дороже: лишний проход по всем планам и вторая их копия в памяти.
 */
export async function verifyProjectFile(blob, project, images, options = {}) {
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  assertProjectImages(project, images);
  const expected = imageEntries(images).filter(([id, image]) => id && image);
  const expectedJson = projectJsonText(project);

  let entries;
  let restored;
  try {
    // Полный проход чтения: сходятся CRC всех записей, разбирается project.json.
    entries = await readZip(blob);
    restored = readProjectEntries(entries, null);
  } catch (error) {
    throw fileError("fileCheckFailed", {
      part: (error && (error.entry || error.message)) || PROJECT_ENTRY,
    });
  }

  if (!entries.has(PROJECT_ENTRY) || decodeText(entries.get(PROJECT_ENTRY)) !== expectedJson) {
    throw fileError("fileCheckFailed", { part: PROJECT_ENTRY });
  }
  // И то же самое глазами читателя: объект, который поднимется из файла,
  // должен совпасть с упакованным, а не просто «разобраться без ошибок».
  if (JSON.stringify(restored.project, null, 2) !== expectedJson) {
    throw fileError("fileCheckFailed", { part: PROJECT_ENTRY });
  }
  if (!entries.has(README_ENTRY)) throw fileError("fileCheckFailed", { part: README_ENTRY });
  // Отметка участника сверяется наравне с остальным: по ней снимок узнают
  // своим, и молча потерянная метка означала бы, что свой файл приедет как
  // чужая работа.
  const member = typeof options.member === "string" && options.member ? options.member : null;
  if (member && restored.member !== member) throw fileError("fileCheckFailed", { part: WRITER_ENTRY });
  if (!member && entries.has(WRITER_ENTRY)) throw fileError("fileCheckFailed", { part: WRITER_ENTRY });
  // Ключ в отметке — копия ключа объекта, и разойтись они не имеют права:
  // файл, где эти два поля спорят, не опознать ни по одному из них.
  if (member && (restored.projectKey || null) !== (project.key || null)) {
    throw fileError("fileCheckFailed", { part: WRITER_ENTRY });
  }

  const packedNames = [...entries.keys()].filter((name) => name.startsWith(SCHEMES_DIR));
  if (packedNames.length !== expected.length || restored.images.size !== expected.length) {
    throw fileError("fileCheckFailed", { part: SCHEMES_DIR });
  }

  for (let index = 0; index < expected.length; index += 1) {
    const [id, image] = expected[index];
    const name = imageEntryName(id, image);
    const stored = entries.get(name);
    const source = await toBytes(image);
    if (!stored || !restored.images.has(id)) throw fileError("fileCheckFailed", { part: name });
    if (stored.length !== source.length || crc32(stored) !== crc32(source)) {
      throw fileError("fileCheckFailed", { part: name });
    }
    if (onProgress) onProgress({ done: index + 1, total: expected.length, name, phase: "check" });
  }

  return {
    ok: true,
    bytes: blob && typeof blob.size === "number" ? blob.size : 0,
    marks: restored.project.marks.length,
    schemes: restored.project.schemes.length,
    images: expected.length,
  };
}

// Свой архив кладёт project.json в корень; перепакованный вместе с папкой —
// на уровень глубже. Из нескольких кандидатов берётся самый неглубокий:
// сравниваются префиксы с префиксами, а не имя файла с префиксом.
function projectPrefix(entries) {
  let prefix = null;
  for (const name of entries.keys()) {
    if (name === PROJECT_ENTRY) return "";
    if (name.endsWith("/" + PROJECT_ENTRY)) {
      const candidate = name.slice(0, -PROJECT_ENTRY.length);
      if (prefix === null || candidate.length < prefix.length) prefix = candidate;
    }
  }
  return prefix;
}

/**
 * Читает файл проекта: `{project, images, member, projectKey, writtenAt}`, где
 * images — Map «imageId → Blob». Чужой или битый файл отвергается ошибкой с
 * `.code` из strings.errors, текущий объект при этом не трогается — вызывающий
 * получает исключение до того, как что-то заменит.
 *
 * `options.library` — дверь узнавания библиотечного скрипта (см.
 * `migrateProject`): с ней текст сценария, совпавший с библиотечным побайтово,
 * уезжает в ссылку сразу при чтении файла.
 */
export async function unpackProject(blob, options = {}) {
  if (!blob) throw fileError("notAProject");
  const entries = await readZip(blob);
  return readProjectEntries(entries, typeof options.onProgress === "function" ? options.onProgress : null, {
    library: options.library,
  });
}

// Сборка объекта из уже прочитанных записей. Отдельно от `unpackProject`
// потому, что сверка (`verifyProjectFile`) читает архив один раз и смотрит
// и на записи, и на собранный объект: второй полный проход по десятку планов
// стоит дороже всей упаковки.
function readProjectEntries(entries, onProgress, options = {}) {
  const prefix = projectPrefix(entries);
  if (prefix === null) throw fileError("noProjectJson");

  let loaded;
  try {
    loaded = JSON.parse(decodeText(entries.get(prefix + PROJECT_ENTRY)));
  } catch {
    throw fileError("brokenProjectJson");
  }
  if (!looksLikeProject(loaded)) throw fileError("foreignProject");
  const project = migrateProject(loaded, { library: options.library });

  const imageNames = [...entries.keys()].filter(
    (name) => name.startsWith(prefix + SCHEMES_DIR) && name.length > (prefix + SCHEMES_DIR).length,
  );
  const images = new Map();
  for (let index = 0; index < imageNames.length; index += 1) {
    const name = imageNames[index];
    const tail = name.slice((prefix + SCHEMES_DIR).length);
    const dot = tail.lastIndexOf(".");
    const id = decodeImageId(dot > 0 ? tail.slice(0, dot) : tail);
    const type = typeForExtension(dot > 0 ? tail.slice(dot + 1) : "");
    images.set(id, new Blob([entries.get(name)], type ? { type } : undefined));
    if (onProgress) onProgress({ done: index + 1, total: imageNames.length, name });
  }

  // Отметка участника необязательна: у файлов прежних сборок её нет, а битую
  // читать как «ничей файл» честнее, чем ронять на ней открытие объекта.
  let member = null;
  let projectKey = null;
  let writtenAt = null;
  const writer = entries.get(prefix + WRITER_ENTRY);
  if (writer) {
    try {
      const parsed = JSON.parse(decodeText(writer));
      if (parsed && typeof parsed.member === "string" && parsed.member) member = parsed.member;
      if (parsed && typeof parsed.projectKey === "string" && parsed.projectKey) projectKey = parsed.projectKey;
      // Когда файл записан — единственная дата, которую знает сам файл.
      // Страница просмотра ставит её в шапку («выгружено такого-то числа»):
      // `project.updatedAt` там врёт, он про последнюю правку объекта, а не
      // про выгрузку. Непохожее на дату не берётся вовсе — лучше без даты,
      // чем «Invalid Date» в шапке у заказчика.
      if (parsed && typeof parsed.writtenAt === "string" && !Number.isNaN(Date.parse(parsed.writtenAt))) {
        writtenAt = parsed.writtenAt;
      }
    } catch {
      member = null;
      projectKey = null;
      writtenAt = null;
    }
  }

  // `projectKey` — то, что записано в отметке; главный ключ живёт в объекте
  // (`project.key`), и решения принимаются по нему.
  return { project, images, member, projectKey, writtenAt };
}
