// Файл проекта на диске: приёмка загруженного архива, автосохранение в папку
// и отметка «когда в последний раз выгружали».
//
// Почему отдельно от панели: здесь нет ни одной строки DOM — значит, приёмку
// загрузки (самое опасное место: чужие идентификаторы) можно проверить тестом,
// а панель остаётся тонкой. Zip читает и пишет только `projectFile.js`.
import { getImage, putImage, getSetting, setSetting, storeMemberId, projectRevisionCurrent } from "./store.js";
import {
  assertProjectImages, packProject,
  projectFileBase,
  projectFileName,
  unpackProject,
  verifyProjectFile,
} from "./projectFile.js";
import { mergeProjects, areRelatedProjects } from "./merge.js";
import { ensureProjectKey, updateProject } from "./model.js";
import { strings, text } from "./strings.js";

// Ключи настроек: ручка папки (структурно клонируется в IndexedDB как есть)
// и отметки последней выгрузки по объектам.
const AUTOSAVE_FOLDER_KEY = "autosaveFolder";
const AUTOSAVE_EXPORT_KEY = "lastFileExport";
// Файлы, про которые человек уже сказал «оставить». Ответ переживает
// перезагрузку: спрашивать о том же во второй раз — значит мозолить глаза.
// Хранится по имени файла; имя несёт хвосты объекта и участника, так что
// спутать его с файлом из другой папки практически нечем.
const AUTOSAVE_STALE_KEY = "staleKept";
/**
 * Снимок-предок общей папки лежит в хранилище браузера (таск 287).
 *
 * Зачем: без предка слияние становится объединением, и часть сущностей
 * **задваивается** — «каждый завёл своё» и «одно правили оба» снаружи выглядят
 * одинаково, а номера у разошедшихся копий одни (`merge.mergeIdClash`). На
 * настоящих объектах заказчика это 8–63 парные сущности за один обмен файлами.
 *
 * Где он был до этого: только в памяти сеанса. Переживал он перезагрузку
 * единственным способом — `autosaveAdoptFolder` распаковывал **наш же файл** из
 * папки. Архив битый, папка на миг недоступна, файл унесла синхронизация — и
 * предка нет вовсе.
 *
 * Ключ — на объект (`mergeBase:<id>`): объектов в одной папке бывает несколько,
 * и предок у каждого свой. Хранится `{folder, at, project}`: имя папки
 * сверяется, потому что предок одной папки для другой слишком новый —
 * удаления чужой стороны он показал бы там, где их не было. Записывается
 * **только** `autosaveKeepBase` и только после удачной записи в папку: предок —
 * это то, что видела вторая сторона.
 *
 * Цена названа: это копия `project.json` без планов. У самого большого объекта
 * заказчика 578 КБ — столько же, сколько сам документ объекта в базе, то есть
 * место под объект в браузере удваивается (у объекта с самым тяжёлым архивом —
 * 382 КБ, 28 % от его zip). Формат файла не тронут (G68): в архив предок не
 * идёт, и вес файла не меняется ни на байт.
 */
const AUTOSAVE_BASE_KEY = "mergeBase";
// Задержка больше, чем у сохранения в браузер (400 мс): запись на диск дороже,
// и пачка правок должна уложиться в одну запись.
const AUTOSAVE_DELAY_MS = 1500;
// Как часто снимок в папке перечитывается с диска и сверяется с объектом.
const AUTOSAVE_VERIFY_MS = 10 * 60 * 1000;
// Как часто заглядывать в папку за чужими правками. Пять секунд: синхронизацию
// файлов делает не наш код (WebDAV, облачный диск), и до папки чужая правка
// доезжает секундами; человек за это время не успевает уйти далеко, а сам опрос
// читает только служебные данные о файлах — тела архивов не трогаются, пока не
// изменилось время записи.
const AUTOSAVE_WATCH_MS = 5000;

let autosaveHandle = null;
// Поколение подключения: поздняя запись не подтверждает другую папку.
let autosaveFolderEpoch = 0;
let autosavePermission = "none"; // none | prompt | granted | denied
// Идентификатор участника — этого браузера. Читается из настроек один раз за
// сеанс: имя снимка собирается на каждой записи, а ходить за ним в хранилище
// каждый раз незачем.
let autosaveMember = null;
let autosaveExports = null;
let autosaveStaleKept = null;
let autosaveTimer = null;
let autosaveRunning = false;
const autosavePending = new Map();
const autosaveGeneration = new Map();
let watchGeneration = 0;
const basesByProject = new Map();
let autosaveLastError = null;
let autosaveVerified = null;
// Последний снимок, который мы отдали в папку: общий предок для слияния.
// Сдвигает его одно место — `autosaveKeepBase` на удачной записи, она же
// кладёт его в хранилище браузера.
let autosaveBase = null;
// Предок на каждого напарника: имя его файла -> объект, прочитанный из этого
// файла в прошлый раз. Доводы — у `autosaveFileBase`. Только память сеанса:
// после перезагрузки папка перечитывается целиком, и предки встают заново.
let autosaveFileBases = new Map();
// Время записи нашего снимка в папку. Всё, что старше, мы уже учли — и это
// же защита от «протухшего» файла соседа: попади он в слияние, откатил бы нашу
// работу. Свои снимки отсекаются раньше и по имени (`autosaveOwnSnapshot`).
const autosaveSyncSince = new Map();
// Что мы уже прочитали из папки: имя файла -> время его записи. Общая
// отметка времени тут не годится — в папке пишут трое, и файл второго,
// прочитанный после файла третьего, иначе остался бы незамеченным.
let autosaveSeen = new Map();
let autosaveWatchTimer = null;
let autosaveWatchBusy = false;
const autosaveListeners = new Set();

// ——— приёмка загруженного файла ———————————————————————————————————————

// Архив приходит с чужими идентификаторами: и объекта, и картинок. Оставить их
// как есть нельзя — вторая загрузка того же файла перезаписала бы объект в базе
// и перемешала картинки с чужими. Поэтому всё переприсваивается здесь, разом,
// вместе со ссылками `scheme.imageId`. Перед заменой проверяем комплектность.
export function adoptLoadedProject(loaded, options = {}) {
  const source = loaded && loaded.project ? loaded.project : null;
  if (!source) throw new Error(strings.errors.foreignProject);
  const mode = options.mode === "replace" ? "replace" : "new";
  const newId = typeof options.newId === "function" ? options.newId : () => crypto.randomUUID();

  assertProjectImages(source, loaded.images);
  const sourceImages = loaded.images instanceof Map ? loaded.images : new Map(loaded.images || []);
  // Идентификаторы картинок приходят снаружи, когда их уже выдало хранилище
  // браузера (`store.putImage`): переприсваивание остаётся одной операцией,
  // и панели не приходится перекладывать ссылки второй раз.
  const given = options.imageIds instanceof Map ? options.imageIds : null;
  const remap = new Map();
  const images = new Map();
  for (const [oldId, blob] of sourceImages) {
    if (!blob) continue;
    const id = (given && given.get(oldId)) || newId();
    remap.set(oldId, id);
    images.set(id, blob);
  }

  const schemes = (source.schemes || []).map((scheme) => ({
    ...scheme,
    imageId: scheme.imageId && remap.has(scheme.imageId) ? remap.get(scheme.imageId) : null,
  }));

  const base = {
    ...source,
    id: mode === "replace" && options.currentId ? options.currentId : newId(),
    schemes,
  };
  // Идентификатор объекта здесь перевыдаётся, а постоянный ключ — **нет**: он
  // и существует затем, чтобы пережить загрузку файла. Файлу прежней сборки,
  // у которого ключа нет вовсе, он заводится здесь: объект, пришедший извне,
  // дальше живёт как свой.
  const keyed = ensureProjectKey(base).project;
  // Отметку времени ставит модель: свой мутатор объекта в сборке не заводится.
  return { project: updateProject(keyed).project, images, mode };
}

// Картинки текущего объекта для упаковки: `packProject` принимает только Map.
async function autosaveCollectImages(project) {
  const images = new Map();
  for (const scheme of (project && project.schemes) || []) {
    if (!scheme.imageId || images.has(scheme.imageId)) continue;
    const blob = await getImage(scheme.imageId);
    if (blob) images.set(scheme.imageId, blob);
  }
  return images;
}

// Восемь знаков идентификатора — хвост, годный для имени файла.
function autosaveTag(value) {
  return String(value || "").replace(/[^0-9a-z]/gi, "").slice(0, 8).toLowerCase();
}

/**
 * Идентификатор участника — этого браузера. Заводится при первой надобности и
 * дальше не меняется; живёт в настройках хранилища, а не в объекте.
 */
export async function autosaveMemberId() {
  if (!autosaveMember) autosaveMember = await storeMemberId();
  return autosaveMember;
}

/**
 * Имя снимка в папке автосохранения: «<объект>-<хвост объекта>-<хвост
 * участника>.zip», **без даты**.
 *
 * Дата тут была бы новым файлом на каждый день: за неделю в папке копилась
 * неделя снимков, и вчерашний приезжал в слияние как чужая работа — возвращал
 * удалённое и путал номера. Файл один и переписывается сам, а когда он записан,
 * видно по времени файла. Дата живёт в имени ручной выгрузки
 * (`projectFile.projectFileName`): это копия «на память», и там она полезна.
 *
 * Хвостов два, и они про разное. Хвост объекта отвечает «какой объект»: два
 * объекта с одинаковым именем заводятся сами (файл, загруженный дважды) и без
 * него писали бы в один файл. Хвост участника отвечает «чья это копия» — он и
 * есть признак своего файла. Раньше эту роль исполнял хвост объекта, но
 * идентификатор объекта едет вместе с данными: копия профиля, восстановленная
 * база, объект, открытый с заменой, — и два браузера писали бы в один файл, а
 * работа соседа читалась бы как своя и не приезжала вовсе.
 *
 * Пока участник не прочитан (до `autosaveRestore`), имя собирается по-старому,
 * без хвоста участника: так вызов не выдумывает третьего имени файла.
 */
export function autosaveSnapshotName(project, member = autosaveMember) {
  const base = projectFileBase(project);
  const object = autosaveTag(project && project.id);
  // Участник — только строка: вторым доводом когда-то шла дата, и молчаливое
  // «сойдёт за идентификатор» дало бы третье имя файла.
  const writer = typeof member === "string" ? autosaveTag(member) : "";
  const tail = [object, writer].filter(Boolean).join("-");
  return tail ? base + "-" + tail + ".zip" : base + ".zip";
}

/**
 * Снимок **этого** объекта, писанный нами, — по имени, без чтения архива.
 * Узнаются разом: сегодняшний снимок, снимки прежних дней (у них в имени
 * стояла ещё и дата), снимок от прежнего имени объекта и снимок прежней
 * сборки, помеченный одним лишь хвостом объекта.
 *
 * Хвоста нужно два, и порядок важен: имя собирается как
 * «<объект>-<хвост объекта>-<хвост участника>.zip». По одному лишь хвосту
 * участника своим считался **любой** файл этого браузера — и в списке прежних
 * файлов «Белого дома» оказывалась «Данкова 60-142721c8-b06278c4.zip», чужой
 * объект, который окно предлагало удалить. Хвост участника отвечает «наш
 * браузер», хвост объекта — «этот объект»; на вопрос «мой ли это файл» нужны
 * оба ответа.
 */
export function autosaveOwnSnapshot(project, name, member = autosaveMember) {
  if (typeof name !== "string") return false;
  const object = autosaveTag(project && project.id);
  if (!object) return false;
  const lower = name.toLowerCase();
  const writer = typeof member === "string" ? autosaveTag(member) : "";
  if (writer && lower.endsWith("-" + object + "-" + writer + ".zip")) return true;
  // Прежние сборки ставили хвост объекта последним — и дата перед ним не мешает.
  return lower.endsWith("-" + object + ".zip");
}

/**
 * Файл этого браузера — неважно, для какого объекта. Нужен опросу папки: наш
 * же файл, пусть и от соседнего объекта, это не чужая работа и в слияние не
 * идёт. Особенно важно для объекта, заведённого загрузкой того же файла: у
 * двух таких объектов общие идентификаторы схем и меток, и `areRelatedProjects`
 * посчитал бы их роднёй.
 */
export function autosaveOurFile(name, member = autosaveMember) {
  const writer = typeof member === "string" ? autosaveTag(member) : "";
  if (!writer || typeof name !== "string") return false;
  return name.toLowerCase().endsWith("-" + writer + ".zip");
}

// Писал ли этот файл наш браузер — по тому, что лежит внутри, безразлично к
// объекту. Отметка участника отвечает прямо; у файла прежней сборки её нет, и
// тогда судить можно только по объекту внутри.
function autosaveWroteArchive(project, loaded, member) {
  if (!loaded || !loaded.project) return false;
  if (loaded.member) return Boolean(member) && loaded.member === member;
  return Boolean(project && project.id) && loaded.project.id === project.id;
}

/**
 * Наш снимок **этого** объекта — по тому, что лежит внутри. Только такой файл
 * попадает в список прежних и только его можно удалить по просьбе.
 *
 * Два условия, и оба обязательны: внутри наш объект и писал файл наш браузер.
 * Раньше хватало отметки участника, и снимок соседнего объекта, открытый на
 * проверку перед удалением, эту проверку **проходил**.
 *
 * Чужая отметка по-прежнему перевешивает совпадение объекта: файл с нашим
 * объектом внутри, но помеченный соседом, — это его работа, и она идёт в
 * слияние, а не в список на удаление.
 */
export function autosaveOwnArchive(project, loaded, member = autosaveMember) {
  if (!project || !project.id || !loaded || !loaded.project) return false;
  if (loaded.project.id !== project.id) return false;
  // Постоянный ключ здесь не заменяет `id`, а страхует его. Заменить нельзя:
  // у двух копий одного проекта в одном браузере (файл, загруженный дважды)
  // ключ общий, а объекты разные — по ключу снимок соседней копии попал бы в
  // список «прежних файлов» и под кнопку «Удалить». А вот разойтись ключи при
  // совпавшем `id` могут только у чужого файла: тогда это не наш снимок.
  const ourKey = project.key;
  const theirKey = loaded.project.key;
  if (ourKey && theirKey && ourKey !== theirKey) return false;
  return autosaveWroteArchive(project, loaded, member);
}

function autosaveVerifyKey(project, images) {
  const ids = images instanceof Map ? [...images.keys()] : [];
  return String((project && project.id) || "") + "|" + ids.sort().join(",");
}

// Сверять каждую запись в папку не нужно и вредно: правки идут пачками раз в
// полторы секунды, а сверка — полный проход по всем планам объекта (на десятке
// планов по паре мегабайт это сотни миллисекунд на каждую правку, и они лягут
// на тот же поток, что рисует холст). Сбой записи — свойство не отдельной
// правки, а пары «эти данные + этот браузер»: если архив из этих планов
// собрался верно, через минуту он соберётся так же. Меняется это ровно тогда,
// когда меняется состав планов. Поэтому сверяются: первая запись в папку,
// первая после ошибки, первая после смены состава планов — и дальше не реже
// раза в десять минут. Запись «Сохранить в файл» сверяется всегда: этот файл
// пользователь уносит с собой как резервную копию.
export function autosaveVerifyDue(project, images, now) {
  if (autosaveLastError) return true;
  if (!autosaveVerified) return true;
  if (autosaveVerified.key !== autosaveVerifyKey(project, images)) return true;
  const moment = now instanceof Date ? now.getTime() : Date.now();
  return moment - autosaveVerified.at >= AUTOSAVE_VERIFY_MS;
}

// Новая папка — снимок в ней ещё ни разу не проверен.
export function autosaveResetVerify() {
  autosaveVerified = null;
}

function autosaveMarkVerified(project, images, date) {
  autosaveVerified = {
    key: autosaveVerifyKey(project, images),
    at: (date instanceof Date ? date : new Date()).getTime(),
  };
}

// Один путь упаковки на всю панель: и «Сохранить в файл», и запись в папку.
export async function autosavePack(project, options = {}) {
  const images = await autosaveCollectImages(project);
  const date = options.date instanceof Date ? options.date : new Date();
  const blob = await packProject(project, images, {
    date,
    member: options.member,
    onProgress: options.onProgress,
    verify: options.verify,
  });
  return { blob, name: projectFileName(project, date), images };
}

// ——— папка ————————————————————————————————————————————————————————————

function autosaveSupported() {
  return typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
}

export function autosaveReady() {
  return Boolean(autosaveHandle) && autosavePermission === "granted";
}

export function autosaveStatus() {
  return {
    supported: autosaveSupported(),
    epoch: autosaveFolderEpoch,
    folder: autosaveHandle ? autosaveHandle.name : null,
    permission: autosavePermission,
    busy: autosaveRunning,
    error: autosaveLastError,
  };
}

export function onAutosaveChange(listener) {
  autosaveListeners.add(listener);
  return () => autosaveListeners.delete(listener);
}

function autosaveAnnounce() {
  const status = autosaveStatus();
  for (const listener of [...autosaveListeners]) {
    try {
      listener(status);
    } catch (ignored) {
      /* подписчик не должен ломать запись */
    }
  }
}

async function autosaveQueryPermission(handle) {
  if (!handle) return "none";
  if (typeof handle.queryPermission !== "function") return "granted";
  try {
    return await handle.queryPermission({ mode: "readwrite" });
  } catch (error) {
    return "denied";
  }
}

// При старте: ручка из прошлого сеанса ещё жива, но разрешение могло
// «остыть» — тогда панель предложит заново выбрать папку прямым кликом.
export async function autosaveRestore() {
  // Имя снимка собирается синхронно (панель показывает его в диалоге), а
  // участник живёт в хранилище — значит, прочитать его надо до того, как имя
  // кому-то понадобится. Старт панели ждёт `autosaveRestore`, и это место.
  await autosaveMemberId();
  autosaveExports = (await getSetting(AUTOSAVE_EXPORT_KEY)) || {};
  if (!autosaveSupported()) return autosaveStatus();
  let handle = null;
  try {
    handle = await getSetting(AUTOSAVE_FOLDER_KEY);
  } catch (error) {
    handle = null;
  }
  autosaveFolderEpoch += 1;
  autosavePending.clear();
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  autosaveRunning = false;
  if (!handle || typeof handle.getFileHandle !== "function") {
    autosaveHandle = null;
    autosavePermission = "none";
    return autosaveStatus();
  }
  autosaveHandle = handle;
  autosavePermission = await autosaveQueryPermission(handle);
  autosaveAnnounce();
  return autosaveStatus();
}

// Только из обработчика клика: браузер спрашивает папку лишь по жесту.
export async function autosavePickFolder() {
  if (!autosaveSupported()) return autosaveStatus();
  const handle = await window.showDirectoryPicker({ id: "scheme-markup", mode: "readwrite" });
  autosaveFolderEpoch += 1;
  autosavePending.clear();
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  autosaveRunning = false;
  autosaveHandle = handle;
  autosavePermission = await autosaveQueryPermission(handle);
  if (autosavePermission !== "granted") await autosaveGrant();
  autosaveLastError = null;
  autosaveResetVerify();
  autosaveResetSync();
  await setSetting(AUTOSAVE_FOLDER_KEY, handle);
  autosaveAnnounce();
  return autosaveStatus();
}

export async function autosaveGrant() {
  if (!autosaveHandle || typeof autosaveHandle.requestPermission !== "function") return autosaveStatus();
  try {
    autosavePermission = await autosaveHandle.requestPermission({ mode: "readwrite" });
  } catch (error) {
    autosavePermission = "denied";
  }
  autosaveAnnounce();
  return autosaveStatus();
}

export async function autosaveForget() {
  autosaveFolderEpoch += 1;
  autosavePending.clear();
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  autosaveRunning = false;
  autosaveHandle = null;
  autosavePermission = "none";
  autosaveLastError = null;
  autosaveResetVerify();
  autosaveResetSync();
  autosaveStopWatch();
  await setSetting(AUTOSAVE_FOLDER_KEY, null);
  autosaveAnnounce();
  return autosaveStatus();
}

// ——— запись ———————————————————————————————————————————————————————————

export async function autosaveWrite(project, options = {}) {
  if (!project) return { ok: false, reason: "noProject" };
  if (!autosaveReady()) return { ok: false, reason: "noFolder" };
  const folderHandle = autosaveHandle;
  const epoch = autosaveFolderEpoch;
  const generation = autosaveGeneration.get(project.id);
  const current = () => epoch === autosaveFolderEpoch && generation === autosaveGeneration.get(project.id);
  const stale = () => ({ ok: false, reason: "folderChanged", epoch });
  autosaveRunning = true;
  autosaveAnnounce();
  try {
    const date = options.date instanceof Date ? options.date : new Date();
    // Полный архив проверяем до открытия файла на запись. Периодически читаем и диск.
    // Участник читается до имени файла: сперва «кто пишет», потом «куда».
    const member = await autosaveMemberId();
    const packedFile = await autosavePack(project, { ...options, date, member, verify: true });
    const name = autosaveSnapshotName(project, member);
    if (!current()) return stale();
    const fileHandle = await folderHandle.getFileHandle(name, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(packedFile.blob);
      if (!await projectRevisionCurrent(project)) throw new Error(strings.storage.conflictRefused);
      if (!current()) { await writable.abort?.(); return stale(); }
      await writable.close();
    } catch (error) {
      try { await writable.abort?.(); } catch { /* поток уже закрыт */ }
      throw error;
    }
    if (!current()) return stale();
    const due =
      options.verify === true ||
      (options.verify !== false && autosaveVerifyDue(project, packedFile.images, date));
    if (due) {
      const written =
        typeof fileHandle.getFile === "function" ? await fileHandle.getFile() : packedFile.blob;
      await verifyProjectFile(written, project, packedFile.images, { member });
      if (!current()) return stale();
      autosaveMarkVerified(project, packedFile.images, date);
    }
    autosaveLastError = null;
    // Записанный снимок — новая общая точка отсчёта: с ней сливаются чужие
    // правки, и по её времени отсекаются файлы, которые мы уже учли. Он же
    // ложится в хранилище браузера: вкладку он переживает, а распаковывать
    // ради него свой архив больше не надо (таск 287).
    await autosaveKeepBase(project);
    if (!current()) return stale();
    if (typeof fileHandle.getFile === "function") {
      const stamp = await fileHandle.getFile();
      if (!current()) return stale();
      autosaveSyncSince.set(project.id, Math.max(autosaveSyncSince.get(project.id) || 0, stamp.lastModified || 0));
      autosaveSeen.set(autosaveFileBaseKey(project,name), stamp.lastModified || 0);
    } else {
      autosaveSyncSince.set(project.id, Math.max(autosaveSyncSince.get(project.id) || 0, date.getTime()));
    }
    const at = await autosaveNoteExport(project.id, options.at);
    // Объект возвращается вместе с результатом: пока шла запись, пользователь
    // мог успеть поправить ещё раз — панели надо знать, что именно легло в файл.
    if (!current()) return stale();
    return { ok: true, name, at, project, epoch };
  } catch (error) {
    if (!current()) return stale();
    // Разрешение могли отозвать между правками — тогда панель снова покажет
    // кнопку «Разрешить», а не будет молча терять записи.
    if (error && error.name === "NotAllowedError") autosavePermission = "prompt";
    autosaveLastError = error;
    return { ok: false, error, epoch };
  } finally {
    if (epoch === autosaveFolderEpoch) {
      autosaveRunning = false;
      if (autosavePending.size && !autosaveTimer) armFolderSave(0);
      autosaveAnnounce();
    }
  }
}

// Повторная правка заменяет только ожидающий снимок того же объекта.
// Каждый снимок помнит собственный обработчик подтверждения записи.
function armFolderSave(delay) {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => autosaveFlush(), delay);
}

export function autosaveCancel(id) {
  autosaveGeneration.set(id,(autosaveGeneration.get(id) || 0) + 1);
  autosavePending.delete(id);
  if (!autosavePending.size) { clearTimeout(autosaveTimer); autosaveTimer = null; }
}

export function autosaveSchedule(project, options = {}) {
  if (!autosaveReady() || !project) return false;
  autosavePending.set(project.id, {project,options});
  armFolderSave(autosavePending.size > 1 ? 0 : options.delay ?? AUTOSAVE_DELAY_MS);
  return true;
}

export function autosavePendingWrite() {
  return autosavePending.size > 0 || autosaveRunning;
}

export async function autosaveFlush(options = {}) {
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  let result = {ok:false,reason:"idle"};
  const epoch = autosaveFolderEpoch;
  for (const id of [...autosavePending.keys()]) {
    if (autosaveRunning || epoch !== autosaveFolderEpoch) break;
    const item = autosavePending.get(id);
    if (!item) continue;
    if (item.options.beforeWrite) await item.options.beforeWrite(id);
    if (autosaveRunning || autosavePending.get(id) !== item) continue;
    autosavePending.delete(id);
    result = await autosaveWrite(item.project, {...item.options,...options});
    (item.options.onDone || options.onDone)?.(result);
  }
  return result;
}

// ——— общая папка: чужие правки ————————————————————————————————————————
//
// Папку кладут в WebDAV или облачный диск, и над объектом работают вдвоём.
// Синхронизацию файлов делает не наш код: наше дело — заметить, что файл в
// папке изменился не нами, и слить чужую работу со своей, а не затереть.
// У каждого браузера свой файл снимка (имя включает идентификатор объекта):
// у файла ровно один писатель, а читают файлы все. Двум писателям в один файл
// поверх WebDAV всё равно никто не даст договориться — блокировок там нет.

export function autosaveBaseProject() {
  return autosaveBase;
}

// ——— снимок-предок: хранится всегда (таск 287) —————————————————————————

function autosaveBaseKey(projectId) {
  return AUTOSAVE_BASE_KEY + ":" + projectId;
}

function autosaveFolderName() {
  return autosaveHandle && autosaveHandle.name ? String(autosaveHandle.name) : "";
}

/**
 * Предок сдвинулся и доехал до папки — значит, его видела вторая сторона.
 * **Единственное место, которое пишет предка в хранилище.** Отказ записи
 * ничего не ломает: предок остаётся в памяти сеанса, как и до таска 287.
 */
async function autosaveKeepBase(project) {
  autosaveBase = project || null;
  if (project) basesByProject.set(project.id,project);
  if (!project || !project.id) return;
  try {
    await setSetting(autosaveBaseKey(project.id), {
      folder: autosaveFolderName(),
      at: Date.now(),
      project,
    });
  } catch (error) {
    /* хранилище могло отказать — предок жив в памяти сеанса */
  }
}

/**
 * Предок этого объекта из хранилища. Отдаётся, только если он того же объекта
 * и той же папки: предок другой папки нам слишком новый — он показал бы
 * удаления там, где их не было.
 */
async function autosaveStoredBase(project) {
  if (!project || !project.id) return null;
  let saved = null;
  try {
    saved = await getSetting(autosaveBaseKey(project.id));
  } catch (error) {
    return null;
  }
  if (!saved || !saved.project || saved.project.id !== project.id) return null;
  if (String(saved.folder || "") !== autosaveFolderName()) return null;
  return saved.project;
}

function autosaveFileBaseKey(project, name) {
  return (project && project.id ? project.id : "") + "|" + name;
}

/**
 * **Предок на напарника, а не один на всех** (таск 287).
 *
 * Трёхстороннее слияние требует от предка одного: быть предком **обеих**
 * сторон. Наш снимок в папке годится на это, только пока напарник его
 * прочитал, — а узнать это нечем, и для напарника, который ещё его не видел,
 * наш снимок не предок, а будущее.
 *
 * Прежде прочитанный файл напарника на роль предка годится без этой догадки:
 * он предок его нынешнего файла (напарник идёт только вперёд) и предок нашего
 * объекта (мы его слили — значит, всё из него у нас либо есть, либо удалено
 * нами с тех пор). Поэтому для напарника, чей файл мы уже читали, предком
 * берётся этот файл, и только для первой встречи — наш снимок, как и прежде.
 *
 * Что это чинит, кроме задвоения (замер на объектах заказчика — в отчёте таска):
 *
 *   — **свою свежую сущность больше не считают удалённой**. Наш снимок её
 *     содержит, файл напарника — нет, и прежнее правило читало это как «они
 *     удалили». Прежний файл напарника её не содержит вовсе — и она остаётся;
 *   — **наше удаление чужой сущности не отменяется** её же файлом, в котором
 *     она цела и не правлена.
 *
 * Объявленная цена: правку, которую напарник внёс в **нашу** сущность, взяв её
 * из нашего же файла, слияние покажет спором `bothChanged`, а не тихим
 * «изменено» — в его прежнем файле этой сущности не было. Правило спора решит
 * то же самое, и строка в отчёте честная.
 *
 * Чего это **не** чинит: первую встречу с напарником. Его файла мы ещё не
 * читали, и предком остаётся наш снимок — со всеми его догадками.
 */
function autosaveFileBase(project, name) {
  return autosaveFileBases.get(autosaveFileBaseKey(project, name)) || basesByProject.get(project.id) || null;
}

function autosaveKeepFileBase(project, name, loaded) {
  if (!loaded) return;
  autosaveFileBases.set(autosaveFileBaseKey(project, name), loaded);
}

/**
 * Забыть предка насовсем: объект удалили или заменили содержимым файла. Без
 * этого запись осталась бы лежать в хранилище и рассказывать про объект,
 * которого больше нет.
 */
export async function autosaveDropBase(projectId) {
  if (!projectId) return;
  if (autosaveBase && autosaveBase.id === projectId) autosaveBase = null;
  basesByProject.delete(projectId);
  autosaveSyncSince.delete(projectId);
  try {
    await setSetting(autosaveBaseKey(projectId), null);
  } catch (error) {
    /* не удалилось — запись перепишет первая же наша запись в папку */
  }
}

// Забыть общую точку в этом сеансе: другая папка — другая история. Запись в
// хранилище при этом остаётся: она названа своей папкой и своим объектом, и
// `autosaveStoredBase` сам решит, годится ли она. Снять её насовсем — дело
// `autosaveDropBase`.
export function autosaveResetSync() {
  autosaveBase = null;
  autosaveFileBases = new Map();
  autosaveSyncSince.clear();
  basesByProject.clear();
  autosaveSeen = new Map();
}

async function autosaveFolderEntries() {
  const entries = [];
  if (!autosaveHandle || typeof autosaveHandle.values !== "function") return entries;
  for await (const entry of autosaveHandle.values()) {
    if (entry.kind === "file" && /\.zip$/i.test(entry.name)) entries.push(entry);
  }
  return entries;
}

// Наши снимки этого объекта, что лежат в папке, от самого свежего к прежним.
// Ручки файлов нужны и для чтения, и для удаления, поэтому наружу отдаётся
// урезанный список (`autosaveOwnSnapshots`), а внутрь — вместе с ручками.
async function autosaveOwnEntries(project) {
  const own = [];
  if (!project) return own;
  for (const entry of await autosaveFolderEntries()) {
    if (!autosaveOwnSnapshot(project, entry.name)) continue;
    const file = await entry.getFile();
    own.push({ entry, name: entry.name, at: file.lastModified || 0 });
  }
  own.sort((one, other) => other.at - one.at || (one.name < other.name ? -1 : 1));
  return own;
}

/**
 * Открывает и сверяет файлы, прошедшие отбор по имени: имя — не улика, объект
 * переименовывают, а хвост короток, и список ведёт к кнопке «Удалить».
 *
 * Читать всю папку при старте дорого и от этого отказались; здесь читаются
 * только имена-кандидаты, а их единицы: у объекта с одним файлом — ни одного
 * сверх того, что и так открывает `autosaveAdoptFolder` ради общего предка.
 * `known` — уже прочитанное (чтобы не открывать один файл дважды).
 */
async function autosaveOwnChecked(project, entries, known) {
  const kept = [];
  for (const item of entries) {
    let loaded = known && known.get(item.name);
    if (!loaded) {
      try {
        loaded = await unpackProject(await item.entry.getFile());
      } catch (error) {
        // Нечитаемый архив в список не идёт: предлагать удалить то, чего мы не
        // смогли открыть, — значит предлагать удалить неизвестно что.
        continue;
      }
    }
    if (!autosaveOwnArchive(project, loaded)) continue;
    kept.push(item);
  }
  return kept;
}

/**
 * Что из наших снимков **этого объекта** лежит в папке: `[{name, at}]`, свежий
 * первым. Панели это нужно, чтобы сказать человеку про файлы, оставшиеся от
 * прежних дней и прежних имён объекта: удалять их сами мы не вправе — это его
 * данные. Каждый файл здесь открыт и сверен: в списке не бывает чужого.
 */
export async function autosaveOwnSnapshots(project) {
  if (!project || !autosaveReady()) return [];
  await autosaveMemberId();
  const checked = await autosaveOwnChecked(project, await autosaveOwnEntries(project));
  return checked.map(({ name, at }) => ({ name, at }));
}

/**
 * Открыли папку — поднимаем общего предка. До первой своей записи
 * `autosaveBase` пуст, а без предка слияние становится объединением: «сущности
 * нет» и «сущность удалили» снаружи выглядят одинаково, чужой файл возвращает
 * удалённое, а часть сущностей задваивается. Наш собственный снимок на это
 * годится ровно так же, как он годится после записи: это последнее, что мы
 * отдали в папку, — и именно его видела вторая сторона.
 *
 * Берётся он в двух местах, и порядок назван: сперва хранилище браузера
 * (`autosaveStoredBase`, таск 287), потом распаковка своего архива. Второе —
 * запасной ход: для папки, в которую этот браузер ещё не писал, и для файла
 * прежней сборки.
 *
 * Заодно отдаёт список прежних снимков этого объекта (`stale`) — всё, что лежит
 * в папке помимо текущего файла.
 *
 * Возвращает `{name, at, base, stale}` или `null`, если своих снимков в папке
 * нет. Время записи (`autosaveSyncSince`) не двигается: оно значит «что мы уже
 * учли», а учитывает правки соседей запись, а не чтение.
 */
export async function autosaveAdoptFolder(project) {
  if (!project || !autosaveReady()) return null;
  await autosaveMemberId();
  // Предок чужого объекта предком не бывает: объект переключили — прежний
  // снимок к этому спору отношения не имеет.
  const epoch = autosaveFolderEpoch;
  const generation = autosaveGeneration.get(project.id);
  const valid = () => epoch === autosaveFolderEpoch && generation === autosaveGeneration.get(project.id);
  const saved = basesByProject.get(project.id) || await autosaveStoredBase(project);
  const own = await autosaveOwnEntries(project);
  if (!valid()) return null;
  let base = basesByProject.get(project.id) || saved;
  if (base) basesByProject.set(project.id,base);
  autosaveBase = base;
  if (own.length === 0) return base ? { base, name:null, at:0, stale:[] } : null;
  const current = autosaveSnapshotName(project);
  let from = null;
  // Что открыли по дороге — сверке пригодится, второй раз файл не читаем.
  const read = new Map();
  for (const item of own) {
    if (base) break;
    let loaded = null;
    try {
      loaded = await unpackProject(await item.entry.getFile());
    } catch (error) {
      // Битый снимок — не повод ломать сеанс: просто не с чего брать предка.
      continue;
    }
    if (!valid()) return null;
    read.set(item.name, loaded);
    if (!autosaveOwnArchive(project, loaded)) continue;
    base = basesByProject.get(project.id) || loaded.project;
    from = item;
    autosaveBase = base;
    basesByProject.set(project.id,base);
  }
  // Свои файлы в слияние не идут ни при каком времени записи, но отметка
  // всё равно ставится: опрос не станет перечитывать их зря.
  for (const item of own) autosaveSeen.set(autosaveFileBaseKey(project,item.name), item.at);
  // Прежние файлы ведут к кнопке «Удалить», поэтому каждый открыт и сверен по
  // объекту внутри. Обычно их нет вовсе, и лишнего чтения не случается.
  const rest = own.filter((item) => item.name !== current);
  const stale = rest.length === 0 ? [] : await autosaveOwnChecked(project, rest, read);
  return {
    base,
    name: from ? from.name : null,
    at: from ? from.at : 0,
    stale: stale.map(({ name, at }) => ({ name, at })),
  };
}

/**
 * Удаляет названные снимки из папки. Только по просьбе человека: сами мы его
 * файлы не трогаем. Трогается лишь то, что писали мы, — имя обязано нести наш
 * хвост-идентификатор, а внутри должен лежать наш объект; текущий снимок не
 * удаляется никогда. Возвращает `{removed, kept}` именами: что не прочиталось
 * или оказалось чужим, остаётся на месте.
 */
export async function autosaveRemoveSnapshots(project, names) {
  const result = { removed: [], kept: [] };
  if (!project || !autosaveReady()) return result;
  if (typeof autosaveHandle.removeEntry !== "function") {
    result.kept = [...(names || [])];
    return result;
  }
  await autosaveMemberId();
  const wanted = new Set(Array.isArray(names) ? names : []);
  const current = autosaveSnapshotName(project);
  // Отбор по имени — только первое сито: перед удалением файл открывается и
  // сверяется по объекту внутри (`autosaveOwnArchive`).
  for (const item of await autosaveOwnEntries(project)) {
    if (!wanted.has(item.name) || item.name === current) continue;
    let loaded = null;
    try {
      loaded = await unpackProject(await item.entry.getFile());
    } catch (error) {
      result.kept.push(item.name);
      continue;
    }
    if (!autosaveOwnArchive(project, loaded)) {
      result.kept.push(item.name);
      continue;
    }
    try {
      await autosaveHandle.removeEntry(item.name);
      autosaveSeen.delete(autosaveFileBaseKey(project,item.name));
      result.removed.push(item.name);
    } catch (error) {
      autosaveLastError = error;
      result.kept.push(item.name);
    }
  }
  return result;
}

// Планы из чужого файла кладутся в хранилище под своими идентификаторами:
// схема ссылается на картинку по id из файла, и переименовать его значит
// развести ссылки двух браузеров.
async function autosaveAdoptImages(project, images) {
  if (!(images instanceof Map)) return 0;
  const needed = new Set((project.schemes || []).map((scheme) => scheme.imageId).filter(Boolean));
  let added = 0;
  for (const [id, blob] of images) {
    if (!needed.has(id) || !blob) continue;
    if (await getImage(id)) continue;
    await putImage(blob, id);
    added += 1;
  }
  return added;
}

/**
 * Один проход по папке: ищет файлы, записанные после нашего снимка, и сливает
 * первый, в котором действительно есть чужая работа. Возвращает результат
 * слияния (`merge.js`) с именем файла и числом принятых планов — или `null`,
 * если сливать нечего.
 */
export async function autosaveScanExternal(project, options = {}) {
  if (!project || !autosaveReady() || autosaveRunning || autosaveWatchBusy) return null;
  const epoch = autosaveFolderEpoch;
  const generation = autosaveGeneration.get(project.id);
  const liveProject = () => options.getProject ? options.getProject() : project;
  const active = () => epoch === autosaveFolderEpoch && generation === autosaveGeneration.get(project.id)
    && liveProject()?.id === project.id && (!options.active || options.active());
  autosaveWatchBusy = true;
  try {
    // Кто мы — до первого решения «своё или чужое»: без участника свой же
    // снимок выглядел бы чужим и поехал бы в слияние.
    await autosaveMemberId();
    const since = typeof options.since === "number" ? options.since : autosaveSyncSince.get(project.id) || 0;
    for (const entry of await autosaveFolderEntries()) {
      // Свой снимок — и сегодняшний, и оставшийся от прежних дней или от
      // прежнего имени объекта. Это не чужая работа, а наша же вчерашняя:
      // слияние с ней вернуло бы всё, что мы с тех пор удалили, а отменить
      // было бы нечем. Узнаётся по имени, до чтения архива. Файл соседнего
      // нашего объекта — тоже не чужая работа: его писали мы.
      if (autosaveOwnSnapshot(project, entry.name) || autosaveOurFile(entry.name)) continue;
      const file = await entry.getFile();
      const at = file.lastModified || 0;
      // Файл, который мы уже читали, интересен только если его переписали;
      // незнакомый — только если он новее нашего снимка. Второе и есть защита
      // от протухшего файла: всё, что старше, мы либо писали сами, либо учли.
      const seenKey = autosaveFileBaseKey(project,entry.name);
      const seenAt = autosaveSeen.get(seenKey);
      if (seenAt !== undefined ? at <= seenAt : at <= since) continue;

      let loaded = null;
      try {
        loaded = await unpackProject(file);
      } catch (error) {
        // В общей папке лежит и чужое: битый или посторонний архив — не повод
        // ломать сеанс, просто не наш файл.
        continue;
      }
      // Второй рубеж — на случай снимка, переименованного руками: хвоста в
      // имени уже нет, но отметка участника внутри осталась нашей (а у файла
      // прежней сборки — идентификатор объекта). Здесь тоже безразлично, для
      // какого из наших объектов файл писан: раз писали мы — не чужая работа.
      if (autosaveWroteArchive(project, loaded, autosaveMember)) continue;
      if (!areRelatedProjects(project, loaded.project)) continue;
      if (!active()) return null;
      assertProjectImages(loaded.project,loaded.images);
      const base = autosaveFileBase(project,entry.name);
      const plans = await autosaveAdoptImages(loaded.project,loaded.images);
      if (!active()) return null;
      // Последнее чтение асинхронно. Между ним, слиянием и выдачей
      // результата больше нет await, поэтому локальная правка не теряется.
      const source = liveProject();
      if (!areRelatedProjects(source,loaded.project)) continue;
      const merged = mergeProjects(source,loaded.project,base);
      const result = {...merged,source,file:entry.name,at,plans};
      if (merged.changed && options.onExternal?.(result) === false) return null;
      autosaveKeepFileBase(source,entry.name,loaded.project);
      autosaveSeen.set(seenKey,at);
      if (merged.changed) return result;
    }
    return null;
  } finally {
    autosaveWatchBusy = false;
  }
}

// Опрос папки. Останавливается сам, когда папку забыли или сменили.
export function autosaveWatch(options = {}) {
  const getProject = typeof options.getProject === "function" ? options.getProject : () => null;
  const onExternal = typeof options.onExternal === "function" ? options.onExternal : () => {};
  const delay = typeof options.interval === "number" ? options.interval : AUTOSAVE_WATCH_MS;
  autosaveStopWatch();
  const generation = watchGeneration;
  const active = () => generation === watchGeneration;

  const tick = async () => {
    autosaveWatchTimer = null;
    // Вкладка в фоне не опрашивает папку: вернётся — и сразу посмотрит.
    const hidden = typeof document !== "undefined" && document.hidden;
    if (!hidden) {
      try {
        await autosaveScanExternal(getProject(),{getProject,onExternal,active});
      } catch (error) {
        autosaveLastError = error;
      }
    }
    if (active()) autosaveWatchTimer = setTimeout(tick, delay);
  };
  autosaveWatchTimer = setTimeout(tick, delay);
  return autosaveStopWatch;
}

export function autosaveStopWatch() {
  watchGeneration++;
  if (autosaveWatchTimer) clearTimeout(autosaveWatchTimer);
  autosaveWatchTimer = null;
}

// ——— «выгружено N назад» ———————————————————————————————————————————————

// ——— «оставить» помнится ————————————————————————————————————————————

async function autosaveStaleMap() {
  if (!autosaveStaleKept) autosaveStaleKept = (await getSetting(AUTOSAVE_STALE_KEY)) || {};
  return autosaveStaleKept;
}

/** Имена прежних файлов, про которые человек уже сказал «оставить». */
export async function autosaveStaleKeptNames() {
  return Object.keys(await autosaveStaleMap());
}

/** Запомнить ответ «оставить»: об этих файлах больше не спрашиваем. */
export async function autosaveNoteStaleKept(names) {
  const list = (Array.isArray(names) ? names : []).filter((name) => typeof name === "string" && name);
  if (list.length === 0) return;
  const map = { ...(await autosaveStaleMap()) };
  for (const name of list) map[name] = true;
  autosaveStaleKept = map;
  await setSetting(AUTOSAVE_STALE_KEY, map);
}

export async function autosaveNoteExport(projectId, at) {
  const stamp = at || new Date().toISOString();
  if (!projectId) return stamp;
  if (!autosaveExports) autosaveExports = (await getSetting(AUTOSAVE_EXPORT_KEY)) || {};
  autosaveExports = { ...autosaveExports, [projectId]: stamp };
  await setSetting(AUTOSAVE_EXPORT_KEY, autosaveExports);
  autosaveAnnounce();
  return stamp;
}

export function autosaveLastExport(projectId) {
  if (!projectId || !autosaveExports) return null;
  return autosaveExports[projectId] || null;
}

// Русские числительные: «1 минуту», «2 минуты», «5 минут». Одиннадцать —
// исключение из правила последней цифры, поэтому второй десяток проверяется
// отдельно.
function autosavePlural(count, forms) {
  const tail = Math.abs(count) % 100;
  const last = tail % 10;
  if (tail > 10 && tail < 20) return forms[2];
  if (last === 1) return forms[0];
  if (last > 1 && last < 5) return forms[1];
  return forms[2];
}

// «в файл выгружено: 3 дня назад». Момент сравнения передаётся явно — так
// строку можно проверить тестом, не подменяя часы.
export function autosaveAgoText(at, now) {
  const words = strings.autosave.ago;
  const stamp = at ? Date.parse(at) : Number.NaN;
  if (Number.isNaN(stamp)) return words.never;
  const moment = now instanceof Date ? now.getTime() : Date.now();
  const minutes = Math.floor(Math.max(0, moment - stamp) / 60000);
  if (minutes < 1) return words.justNow;
  if (minutes < 60) return text("autosave.ago.pattern", { count: minutes, word: autosavePlural(minutes, words.minutes) });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return text("autosave.ago.pattern", { count: hours, word: autosavePlural(hours, words.hours) });
  const days = Math.floor(hours / 24);
  return text("autosave.ago.pattern", { count: days, word: autosavePlural(days, words.days) });
}
