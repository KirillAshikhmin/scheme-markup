import { mountProjectFileDrop } from "./projectFileDrop.js";
// Файл проекта: «Экспорт», «Открыть файл», папка автосохранения и отметка
// свежести выгрузки в шапке.
//
// Панель тонкая: zip пишет и читает `projectFile.js`, переприсваивание
// идентификаторов и работу с папкой держит `autosave.js`. Здесь — кнопки,
// диалоги и связь с состоянием сеанса.
//
// Своей точки монтирования в разметке у панели нет: она создаёт контейнер в
// шапке сама, после того как каркас поднялся (`startApp` откладывается на конец
// загрузки, и наш обработчик встаёт в очередь следом).
import { LAST_PROJECT_KEY, appAllows, panelApi } from "../app.js";
import { schemesInOrder } from "../model.js";
import { unpackProject } from "../projectFile.js";
import { flushProjectSave, putImage, saveProject, setSetting, storeMode } from "../store.js";
import { exportDownload } from "../exporter.js";
import { exportLinkAvailability, exportLinkDialog } from "./export.js";
import { clearHistory } from "../history.js";
import { strings, text } from "../strings.js";
import { uiButton, uiButtonLabel, uiConfirm, uiDialogDepth, uiEl, uiIcon, uiIconButton, uiIconLabelButton, uiModal } from "./ui.js";
import {
  adoptLoadedProject,
  autosaveAdoptFolder, autosaveCancel,
  autosaveAgoText,
  autosaveDropBase,
  autosaveFlush,
  autosaveForget,
  autosaveLastExport,
  autosaveNoteExport,
  autosaveNoteStaleKept,
  autosaveOwnSnapshots,
  autosaveStaleKeptNames,
  autosavePack,
  autosavePendingWrite,
  autosavePickFolder,
  autosaveReady,
  autosaveRemoveSnapshots,
  autosaveResetSync,
  autosaveRestore,
  autosaveSchedule,
  autosaveSnapshotName,
  autosaveStatus,
  autosaveStopWatch,
  autosaveWatch,
  autosaveWrite,
  onAutosaveChange,
} from "../autosave.js";

// Отметка «выгружено N назад» стареет сама по себе: раз в минуту обновляем.
const FILE_TICK_MS = 60000;
// Сутки без выгрузки — уже «давно»: работа целого дня живёт только в браузере.
const FILE_OLD_MS = 24 * 60 * 60 * 1000;
// Четыре состояния отметки у кнопки экспорта. Цвет различает три — «выгружено
// и правок нет», «пора выгрузить», «ни разу», — а словами подсказка говорит,
// что именно случилось.
const FILE_EXPORT_STATE = {
  fresh: "file.exportStateFresh",
  stale: "file.exportStateStale",
  old: "file.exportStateOld",
  never: "file.exportStateNever",
};

/** Статус записи файла: локальная память не обещает запись на диск. */
export function fileSaveState({ dirty = false, pending = false, busy = false, error = null, folder = null, permission = null, downloaded = false, folderSaved = false, project = null, exportFailure = null } = {}) {
  // Ошибка относится к снимку упаковки, а не ко всем объектам с тем же id.
  // Подтверждённая запись этого снимка уже обеспечила сохранность данных.
  const exportError = exportFailure && exportFailure.project === project && !folderSaved ? exportFailure.error : null;
  const failure = error || exportError;
  const state = failure ? "error" : pending || busy ? "pending" : !dirty && folderSaved && folder && permission === "granted" ? "saved" : "local";
  return { state, label: downloaded && state === "local" && !dirty ? strings.workflowUi.download : strings.workflowUi[state] };
}

/** Подключение папки отдельно от скачивания ZIP и подтверждения записи. */
export function fileFolderState({ supported = false, folder = null, permission = null, choosing = false,
  dirty = false, pending = false, busy = false, error = null, folderSaved = false } = {}) {
  const state = choosing ? "choosing" : !supported ? "unsupported" : !folder ? "off"
    : permission !== "granted" ? "access" : error ? "error" : pending || busy ? "pending"
      : folderSaved && !dirty ? "saved" : "ready";
  const hint = state === "unsupported" ? strings.autosave.unsupported
    : state === "access" ? text("autosave.allowHint", { name: folder })
      : folder ? strings.autosave.manageHint : strings.autosave.pickHint;
  return { state, title: folder || strings.autosave.shortTitle, label: strings.autosave.status[state], hint };
}

// Выбор при загрузке: по умолчанию новый объект, перезапись — отдельной
// кнопкой и с подтверждением. Возвращает "new" | "replace" | null.
function fileAskMode(project, hasCurrent) {
  return new Promise((resolve) => {
    let modal;
    const answer = (value) => {
      modal.close();
      resolve(value);
    };
    const asNew = uiButton(strings.file.loadAsNew, {
      class: "ui-btn ui-btn--accent",
      on: { click: () => answer("new") },
    });
    const actions = [uiButton(strings.dialog.cancel, { on: { click: () => answer(null) } })];
    if (hasCurrent) {
      actions.push(uiButton(strings.file.loadReplace, { on: { click: () => answer("replace") } }));
    }
    actions.push(asNew);
    modal = uiModal({
      title: strings.file.loadTitle,
      body: [
        uiEl("p", {
          class: "modal__text",
          text: text("file.loadSummary", {
            name: project.name,
            schemes: (project.schemes || []).length,
            marks: (project.marks || []).length,
          }),
        }),
        uiEl("p", { class: "modal__hint", text: strings.file.loadHint }),
      ],
      actions,
      primary: asNew,
      onCancel: () => resolve(null),
    });
  });
}

// Единственная дверь к файлу проекта снаружи панели. Выбор файла, разбор
// архива, вопрос «новым объектом или вместо текущего» и приёмка живут здесь, и
// стартовое окно зовёт ровно это: второго пути к файлу в сборке быть не должно.
// Кнопка появляется до монтирования панели (она поднимается по DOMContentLoaded
// вместе с шапкой), поэтому вызов до готовности честно отвечает «нет».
let fileOpenDialog = null;

export function openProjectFileDialog() {
  if (!fileOpenDialog) return false;
  fileOpenDialog();
  return true;
}

function mountFilePanel(host, api) {
  const { getState, setState, notify, subscribe } = api;
  // Ссылка на объект, который целиком уехал в файл: сравнение по ссылке
  // честнее флага — правка, пришедшая во время упаковки, оставит dirty.
  let fileSavedProject = null;
  let fileFolderProject = null;
  let fileFolderEpoch = null;
  let fileFolderChoosing = false;
  let fileDownloadProject = null;
  let fileExportFailure = null;
  let fileFailReported = false;
  // Опрос общей папки заводится один раз на выбранную папку.
  let fileWatching = false;
  // Имя, под которым объект лежит в папке. Сменилось после записи — значит,
  // объект переименовали, и прежний файл больше не обновляется.
  let fileSnapshotName = null;
  // Про какие прежние файлы уже сказали и с какой парой «папка + объект» уже
  // разбирались: дважды за сеанс спрашивать об одном и том же незачем. Счёт
  // идёт по именам файлов, а не по объектам: у человека их несколько, и
  // переключение туда-сюда не должно поднимать одно и то же окно.
  const fileStaleTold = new Set();
  let fileAdoptedKey = null;

  // Частые файловые команды — постоянная группа иконок с подсказками.
  const saveButton = uiIconButton("fileSave", {
    class: "ui-btn file__download", label: strings.workflowUi.save,
    title: strings.file.saveHint,
    on: { click: () => saveToFile() },
  });
  const saveLinkItem = uiIconButton("share", {
    label: strings.workflowUi.share,
    title: strings.file.saveLinkHint,
    on: { click: () => { if (!saveLinkItem.disabled) exportLinkDialog(api); } },
  });
  const saveBox = uiEl("div", { class: "file__save" }, [saveButton]);
  const saveStatus = uiEl("span", { class: "file__status", attrs: { role: "status", "aria-live": "polite" } });
  // Состояние выгрузки доступно в подсказке и нижней строке состояния.
  const openButton = uiIconLabelButton("fileOpen", strings.file.open, {
    class: "ui-btn file__utility",
    title: strings.file.openHint,
    on: { click: () => picker.click() },
  });
  const folderButton = uiIconButton("folder", {
    class: "ui-btn file__folder", label: strings.autosave.shortTitle,
    on: { click: () => folderClick() },
  });
  const folderSettings = uiIconLabelButton("folder", strings.autosave.settings, {
    class: "ui-btn file__utility file__folderSettings",
    on: { click: () => folderDialog() },
  });
  const picker = uiEl("input", {
    class: "file__picker",
    type: "file",
    attrs: { accept: ".zip,application/zip", hidden: "hidden" },
    on: {
      change: async () => {
        const chosen = picker.files && picker.files[0];
        picker.value = "";
        if (chosen) await openFromFile(chosen);
      },
    },
  });

  // Открытие файла остаётся в меню объекта, состояние папки видно в шапке.
  const fileTools = document.getElementById("project-file-tools");
  if (fileTools) {
    fileTools.replaceChildren(openButton, folderSettings);
  }
  const statusHost = document.getElementById("workspace-file-status");
  if (statusHost) statusHost.replaceChildren(saveStatus);
  const row = uiEl("div", { class: "file" }, [
    ...(!fileTools ? [openButton, folderSettings] : []), folderButton, saveBox, saveLinkItem,
    ...(!statusHost ? [saveStatus] : []), picker,
  ]);
  host.replaceChildren(row);
  // Тот же выбор файла, что по кнопке в шапке: стартовое окно нажимает её же.
  fileOpenDialog = () => picker.click();
  mountProjectFileDrop({ target: document, canOpen: () => appAllows("openFile", getState()),
    openFile: openFromFile, notify, isDialogOpen: () => uiDialogDepth() > 0,
    onArchiveDrop: () => document.getElementById("canvas-area")?.classList.remove("is-dropping") });

  // ——— сохранение в файл ————————————————————————————————————————————

  async function saveToFile() {
    const project = getState().project;
    if (!project) {
      notify(strings.file.noProject, "error");
      return;
    }
    const line = uiEl("p", { class: "modal__text", text: strings.file.packing });
    const modal = uiModal({
      title: strings.file.packingTitle,
      body: line,
      actions: [],
      dismissable: false,
    });
    try {
      // Упаковка идёт через await на каждой записи: вкладка остаётся живой,
      // а строка прогресса успевает перерисоваться.
      const packedFile = await autosavePack(project, {
        onProgress: ({ done, total, phase }) => {
          // Сверка идёт после упаковки и на большом объекте занимает заметное
          // время: молчащее окно выглядело бы как зависшая вкладка.
          line.textContent =
            phase === "check" ? strings.file.checking : text("file.packingProgress", { done, total });
        },
      });
      exportDownload(packedFile.blob, packedFile.name);
      fileDownloadProject = project;
      fileExportFailure = null;
      await autosaveNoteExport(project.id);
      markSaved(project);
      notify(text("file.saved", { name: packedFile.name }), "success");
    } catch (error) {
      fileExportFailure = { project, error };
      if (getState().project === project && fileFolderProject !== project) {
        notify((error && error.message) || strings.file.saveFailed, "error");
      }
    } finally {
      modal.close();
      renderStatus();
    }
  }

  // ——— загрузка из файла ————————————————————————————————————————————

  async function openFromFile(chosen) {
    const line = uiEl("p", { class: "modal__text", text: strings.file.reading });
    const modal = uiModal({
      title: strings.file.readingTitle,
      body: line,
      actions: [],
      dismissable: false,
    });
    let loaded = null;
    try {
      loaded = await unpackProject(chosen, {
        onProgress: ({ done, total }) => {
          line.textContent = text("file.packingProgress", { done, total });
        },
      });
    } catch (error) {
      // Отказ ничего не трогает: текущий объект на экране и в базе как был.
      modal.close();
      notify((error && error.message) || strings.errors.notAProject, "error");
      return;
    }
    modal.close();

    const current = getState().project;
    const mode = await fileAskMode(loaded.project, Boolean(current));
    if (!mode) return;
    if (mode === "replace") {
      const agreed = await uiConfirm({
        title: strings.file.replaceTitle,
        message: text("file.replaceMessage", { name: current.name }),
        confirmLabel: strings.file.replaceConfirm,
      });
      if (!agreed) return;
    }
    await applyLoaded(loaded, mode, current);
  }

  async function applyLoaded(loaded, mode, current) {
    const line = uiEl("p", { class: "modal__text", text: strings.file.reading });
    const modal = uiModal({ title: strings.file.readingTitle, body: line, actions: [], dismissable: false });
    try {
      // Картинки сперва ложатся в хранилище — идентификаторы выдаёт оно,
      // и ровно эти идентификаторы получает приёмка объекта. Второго
      // переприсваивания в сборке нет: ссылки схем чинятся один раз.
      const imageIds = new Map();
      for (const [oldId, blob] of loaded.images) imageIds.set(oldId, await putImage(blob));
      const adopted = adoptLoadedProject(loaded, {
        mode,
        currentId: current ? current.id : null,
        imageIds,
      });
      const replacing = mode === "replace" && current;
      if (replacing) {
        await flushProjectSave(current.id);
        if (getState().project !== current) throw new Error(strings.storage.changed);
      }
      const saved = await saveProject(adopted.project,{replace:!!replacing});
      if (saved.conflict) throw new Error(strings.storage.conflictRefused);
      if (!saved.ok && storeMode() !== "memory") throw new Error(strings.storage.writeFailed);
      if (replacing) {
        autosaveCancel(current.id);
        autosaveResetSync();
        fileAdoptedKey = null;
        await autosaveDropBase(current.id);
      }
      await setSetting(LAST_PROJECT_KEY, adopted.project.id);
      const schemes = schemesInOrder(adopted.project);
      // Старая история не должна пережить замену с тем же id.
      clearHistory();
      setState({
        project: adopted.project,
        documentEpoch: getState().documentEpoch + 1,
        schemeId: schemes[0]?.id ?? null,
        selectedMarkIds: [], selectedWallId:null, selectedOutlineId:null, routingSelection:null,
        activeTypeId: null,
      });
      if (!saved.ok) {
        setState({dirty:true});
        notify(strings.storage.memory,"error");
        return;
      }
      await autosaveNoteExport(adopted.project.id);
      markSaved(adopted.project);
      notify(text("file.loaded", { name: adopted.project.name }), "success");
    } catch (error) {
      notify((error && error.message) || strings.errors.notAProject, "error");
    } finally {
      modal.close();
      renderStatus();
    }
  }

  // ——— папка автосохранения ————————————————————————————————————————

  async function folderClick() {
    if (fileFolderChoosing) return;
    const status = autosaveStatus();
    if (!status.supported) {
      notify(strings.autosave.unsupported, "info");
      return;
    }
    if (status.folder && status.permission === "granted") {
      folderDialog();
      return;
    }
    // Старый handle может ждать requestPermission без видимого окна.
    // Выбор открываем прямо в клике, пока браузер сохраняет пользовательский жест.
    await pickFolder();
  }

  async function pickFolder() {
    if (fileFolderChoosing) return;
    fileFolderChoosing = true;
    renderStatus();
    try {
      await autosavePickFolder();
      // Подтверждение старой папки не говорит о записи в только что выбранную.
      fileFolderProject = null;
      fileAdoptedKey = null;
      fileSnapshotName = null;
    } catch (error) {
      const name = error && error.name;
      // Отмена выбора оставляет прежнюю папку и подтверждённую запись в ней.
      if (name !== "AbortError") {
        fileFolderProject = null;
        notify(name === "SecurityError" || name === "NotAllowedError"
          ? strings.autosave.pickDenied : strings.autosave.pickFailed, "error");
      }
      return;
    } finally {
      fileFolderChoosing = false;
      renderStatus();
    }
    if (autosaveReady()) await writeToFolder();
    else notify(strings.autosave.pickDenied, "info");
    renderStatus();
  }

  function folderDialog() {
    const status = autosaveStatus();
    let modal;
    modal = uiModal({
      title: strings.autosave.dialogTitle,
      body: uiEl("p", {
        class: "modal__text",
        text: text(status.permission === "granted" ? "autosave.dialogText" : "autosave.noAccess", {
          name: status.folder, file: currentFileName(),
        }),
      }),
      actions: [
        uiButton(strings.dialog.close, { on: { click: () => modal.close() } }),
        uiButton(strings.autosave.off, {
          class: "ui-btn ui-btn--danger",
          on: {
            click: async () => {
              modal.close();
              await autosaveForget();
              notify(strings.autosave.offDone, "info");
              renderStatus();
            },
          },
        }),
        uiButton(strings.autosave.change, {
          class: "ui-btn ui-btn--accent",
          on: {
            click: async () => {
              modal.close();
              await pickFolder();
            },
          },
        }),
      ],
    });
  }

  function currentFileName() {
    const project = getState().project;
    return project ? autosaveSnapshotName(project) : "";
  }

  // Первая запись сразу после выбора папки: пользователь должен увидеть файл
  // на месте, а не ждать следующей правки.
  async function writeToFolder() {
    const project = getState().project;
    if (!project || !autosaveReady()) return;
    onFolderWritten(await autosaveWrite(project));
  }

  // Об отказавшей записи говорим один раз — правок много, а беда одна.
  function onFolderWritten(result) {
    if (result && result.epoch != null && result.epoch !== autosaveStatus().epoch) return;
    if (result?.ok && result.project?.id !== getState().project?.id) return;
    if (result && result.ok) {
      fileFailReported = false;
      if (result.project) {
        fileFolderProject = result.project;
        fileFolderEpoch = result.epoch;
        if (fileExportFailure && fileExportFailure.project === result.project) fileExportFailure = null;
        markSaved(result.project);
      }
      // Имя снимка идёт за именем объекта: переименовали — записался новый
      // файл, а прежний остался лежать. Молчать об этом нельзя, он ведь
      // выглядит как рабочий.
      if (result.name && result.name !== fileSnapshotName) {
        const renamed = Boolean(fileSnapshotName);
        fileSnapshotName = result.name;
        if (renamed) folderStale();
      }
    } else if (result && result.error && !fileFailReported) {
      fileFailReported = true;
      // Не прошедшая сверка — не то же, что «не смогли записать»: файл в папке
      // есть, но верить ему нельзя, и сказать надо именно это.
      const failed = result.error.code === "fileCheckFailed" ? strings.autosave.checkFailed
        : result.error.code === "missingPlanFile" || result.error.message === strings.storage.conflictRefused
          ? result.error.message : strings.autosave.failed;
      notify(failed, "error");
    }
    renderStatus();
  }

  // ——— прежние файлы объекта в папке ————————————————————————————————
  //
  // Раньше снимок звался «<объект>-<дата>-<хвост>.zip» и заводился заново
  // каждый день, поэтому у тех, кто ведёт объект давно, в папке лежит стопка
  // файлов. Теперь файл один, а прежние — данные пользователя: удалять их
  // молча нельзя, промолчать тоже (он их видит и не понимает, какой рабочий).

  // Папка открыта — берём из своего снимка общего предка для слияния и
  // заодно смотрим, не осталось ли в ней прежних файлов этого объекта.
  async function folderAdopt() {
    const project = getState().project;
    const status = autosaveStatus();
    if (!project || !autosaveReady()) return;
    const key = status.folder + "|" + project.id;
    if (fileAdoptedKey === key) return;
    fileAdoptedKey = key;
    fileSnapshotName = autosaveSnapshotName(project);
    try {
      const found = await autosaveAdoptFolder(project);
      if (found) await tellAboutStale(found.stale);
    } catch (error) {
      // Папка могла стать недоступной — об этом скажет первая же запись.
    }
  }

  // То же самое, но без предка: после переименования объекта предок у нас уже
  // свой, а список прежних файлов надо перечитать.
  async function folderStale() {
    const project = getState().project;
    if (!project || !autosaveReady()) return;
    try {
      const own = await autosaveOwnSnapshots(project);
      const current = autosaveSnapshotName(project);
      await tellAboutStale(own.filter((item) => item.name !== current));
    } catch (error) {
      /* папка недоступна — тем более не о чем говорить */
    }
  }

  async function tellAboutStale(stale) {
    const answered = await autosaveStaleKeptNames();
    const list = (stale || []).filter((item) => !fileStaleTold.has(item.name) && !answered.includes(item.name));
    if (list.length === 0) return;
    for (const item of list) fileStaleTold.add(item.name);
    staleDialog(list);
  }

  function staleDialog(stale) {
    const names = uiEl("ul", { class: "merge-list" });
    for (const item of stale) names.append(uiEl("li", { text: item.name }));
    let modal;
    const remove = uiButton(strings.autosave.staleRemove, {
      class: "ui-btn ui-btn--danger",
      on: {
        click: async () => {
          modal.close();
          await removeStale(stale.map((item) => item.name));
        },
      },
    });
    // Окно всплывает само, без просьбы, — поэтому по Enter файлы остаются, а
    // не удаляются: основное действие здесь безопасное. Ответ «оставить»
    // запоминается: человек уже решил, и в следующем сеансе его не переспросят.
    const keep = uiButton(strings.autosave.staleKeep, {
      class: "ui-btn ui-btn--accent",
      on: {
        click: () => {
          modal.close();
          autosaveNoteStaleKept(stale.map((item) => item.name));
        },
      },
    });
    modal = uiModal({
      title: strings.autosave.staleTitle,
      body: [
        uiEl("p", {
          class: "modal__text",
          text: text("autosave.staleText", { file: currentFileName(), count: stale.length }),
        }),
        names,
        uiEl("p", { class: "modal__hint", text: strings.autosave.staleSafe }),
      ],
      actions: [remove, keep],
      primary: keep,
    });
  }

  async function removeStale(names) {
    const project = getState().project;
    if (!project) return;
    let result = null;
    try {
      result = await autosaveRemoveSnapshots(project, names);
    } catch (error) {
      notify(strings.autosave.failed, "error");
      return;
    }
    if (result.removed.length > 0) {
      notify(text("autosave.staleRemoved", { count: result.removed.length }), "success");
    }
    if (result.kept.length > 0) {
      notify(text("autosave.staleKept", { count: result.kept.length }), "error");
    }
  }

  // ——— чужие правки в общей папке ————————————————————————————————————

  // Чей вариант оставлен. Сторон три, а не две: вернувшуюся запись справочника
  // слияние берёт и из общего снимка, когда у живых её не осталось.
  function mergeSideName(kept) {
    if (kept === "theirs") return strings.merge.sideTheirs;
    if (kept === "base") return strings.merge.sideBase;
    return strings.merge.sideOurs;
  }

  // Что пришло со стороны, построчно. Показывается, только когда есть о чём
  // говорить: тост сообщает факт, список — подробности.
  function mergeReport(result) {
    const body = [uiEl("p", { class: "modal__text", text: text("merge.from", { file: result.file }) })];
    const sections = [
      [
        strings.merge.incoming,
        result.changes.map((change) => text("merge." + change.action, { label: change.label || change.id })),
      ],
      [
        strings.merge.conflicts,
        result.conflicts.map((conflict) =>
          text("merge." + conflict.code, {
            label: conflict.label || conflict.id,
            side: mergeSideName(conflict.kept),
          }),
        ),
      ],
      [strings.merge.renumbered, result.renumbered.map((item) => text("merge.renumberedItem", item))],
      // Задвоенные сущности: называются там же, где слияние говорит о прочем.
      // Список непуст только у слияния без общего предка (`merge.mergeDoubled`).
      [
        text("merge.doubled", { count: result.doubled.length }),
        result.doubled.map((item) => text("merge.doubledItem", { label: item.label })),
      ],
    ];
    for (const [title, lines] of sections) {
      if (lines.length === 0) continue;
      body.push(uiEl("p", { class: "modal__text", text: title }));
      const list = uiEl("ul", { class: "merge-list" });
      for (const line of lines) list.append(uiEl("li", { text: line }));
      body.push(list);
    }
    // Почему задвоилось — отдельной строкой под списком: в самой строке списка
    // этому места нет, а без довода «похоже, пришло дважды» звучит приговором.
    if (result.doubled.length > 0) {
      body.push(uiEl("p", { class: "modal__hint", text: strings.merge.doubledWhy }));
    }
    if (result.plans) {
      body.push(uiEl("p", { class: "modal__text", text: text("merge.plans", { count: result.plans }) }));
    }
    body.push(uiEl("p", { class: "modal__text", text: strings.merge.historyCleared }));

    const modal = uiModal({
      title: strings.merge.title,
      body,
      actions: [uiButton(strings.merge.close, { on: { click: () => modal.close() } })],
    });
  }

  // Слияние пришло со стороны — применяем его к сеансу и сразу публикуем
  // обратно в папку: второй инженер должен увидеть сложенный объект, а не
  // только свою половину.
  function applyExternal(result) {
    const state = getState();
    if (!result || !result.project || !state.project || result.source !== state.project) return false;
    // Пока читали папку, объект могли переключить — тогда это не его правка.
    // Слияние не применено, а файл напарника уже записан предком для
    // следующего спора с ним (таск 287) — и это неверно: предком его делает
    // применённое слияние. Сбрасываем общие точки сеанса; их поднимет первая
    // же запись в папку и следующий заход опроса.
    if (result.project.id !== state.project.id) {
      autosaveResetSync();
      return;
    }
    // Тихое слияние: не изменилось ничего, кроме служебных полей — постоянного
    // ключа проекта и отметки времени. Ключ до объекта доехать должен (после
    // этого родство перестаёт быть догадкой), но работой это не является:
    // ни отчёта, ни обрыва истории, ни строки «приехали правки: 0».
    if (result.quiet) {
      setState({ project: result.project, dirty: true });
      autosaveSchedule(result.project, { onDone: onFolderWritten, beforeWrite: flushProjectSave });
      renderStatus();
      return;
    }
    setState({ project: result.project, dirty: true });
    // Ctrl+Z отменяет действия пользователя, а не чужие: откат поверх слияния
    // стёр бы чужую работу молча, поэтому стек истории здесь обрывается.
    clearHistory();
    // Задвоение — такой же повод открыть список, как и спор: человеку надо
    // посмотреть на план и удалить лишнее.
    const loud = result.counts.conflicts > 0 || result.doubled.length > 0;
    notify(loud ? strings.merge.toastConflicts : text("merge.toast", result.counts), loud ? "error" : "info");
    if (loud || result.counts.renumbered > 0) mergeReport(result);
    autosaveSchedule(result.project, { onDone: onFolderWritten, beforeWrite: flushProjectSave });
    renderStatus();
  }

  function syncWatch() {
    const ready = autosaveReady();
    if (ready && !fileWatching) {
      fileWatching = true;
      autosaveWatch({ getProject: () => getState().project, onExternal: applyExternal });
    } else if (!ready && fileWatching) {
      fileWatching = false;
      autosaveStopWatch();
    }
    // Не однажды: объект на экране появляется позже папки, а сам разбор
    // повторного вызова не боится — он идёт один раз на пару «папка + объект».
    if (ready) folderAdopt();
  }

  // ——— состояние и строка в шапке ————————————————————————————————————

  function markSaved(project) {
    fileSavedProject = project;
    if (getState().project === project) setState({ dirty: false });
  }

  function renderStatus() {
    const state = getState();
    const status = autosaveStatus();
    const projectId = state.project ? state.project.id : null;
    // Режим просмотра: файл открывают, чтобы посмотреть. Сохранять нечего —
    // объект не менялся, — поэтому на узком экране остаётся одна кнопка.
    const saving = appAllows("saveFile", state);
    saveBox.hidden = !saving;
    saveLinkItem.hidden = !appAllows("exportFiles", state);
    const linkReason = exportLinkAvailability(state);
    saveLinkItem.disabled = Boolean(linkReason);
    saveLinkItem.title = linkReason || strings.file.saveLinkHint;
    const written = fileSaveState({ ...status, dirty: state.dirty, pending: autosavePendingWrite(),
      folderSaved: fileFolderProject === state.project && fileFolderEpoch === status.epoch, downloaded: fileDownloadProject === state.project,
      project: state.project, exportFailure: fileExportFailure });
    saveStatus.textContent = written.label;
    saveStatus.title = written.label;
    saveStatus.dataset.state = written.state;
    saveStatus.hidden = !saving || !state.project;
    // Открыть файл — своё умение (`openFile`): страница просмотра на нём и
    // стоит, а страница, которой файл открывать нечем, кнопку не показывает.
    openButton.hidden = !appAllows("openFile", state);
    const exported = autosaveLastExport(projectId);
    const stamp = exported ? Date.parse(exported) : Number.NaN;
    let mark = "never";
    if (!Number.isNaN(stamp)) {
      if (state.dirty) mark = "stale";
      else mark = Date.now() - stamp > FILE_OLD_MS ? "old" : "fresh";
    }
    const said = text(FILE_EXPORT_STATE[mark], { ago: autosaveAgoText(exported) });
    saveButton.title = strings.file.saveHint + " · " + said;
    saveButton.setAttribute("aria-label", strings.workflowUi.save);
    row.classList.toggle("is-busy", Boolean(status.busy));
    row.classList.toggle("is-dirty", Boolean(state.dirty));

    const folder = fileFolderState({ ...status, dirty: state.dirty, pending: autosavePendingWrite(),
      folderSaved: Boolean(state.project) && fileFolderProject === state.project && fileFolderEpoch === status.epoch, choosing: fileFolderChoosing });
    folderSettings.hidden = !saving || !status.folder;
    folderSettings.disabled = fileFolderChoosing;
    folderButton.hidden = !saving;
    folderButton.disabled = fileFolderChoosing;
    folderButton.dataset.state = folder.state;
    folderButton.setAttribute("aria-busy", String(fileFolderChoosing));
    folderButton.setAttribute("aria-label", folder.title + ". " + folder.label);
    folderButton.title = folder.title + " · " + folder.label + ". " + folder.hint;
  }

  // Список объектов держит своя панель и перечитывает его по своим поводам:
  // объект, пришедший из файла, ей неизвестен. Чиним ровно одно — чтобы в
  // выпадающем списке стоял тот объект, который на экране.
  function syncProjectSelect(project) {
    const select = document.querySelector("#project-actions select");
    if (!select || !project) return;
    let option = [...select.options].find((item) => item.value === project.id);
    if (!option) {
      option = uiEl("option", { value: project.id, text: project.name });
      select.append(option);
    }
    option.textContent = project.name;
    select.value = project.id;
  }

  // Панель объектов перечитывает свой список только по своим поводам, в том
  // числе отложенно, после сохранения в браузер, — и объект, пришедший из
  // файла, ей неизвестен. Поэтому чиним не однажды, а на каждую перерисовку
  // списка: в нём должен стоять тот объект, который сейчас на экране.
  const projectSelect = document.querySelector("#project-actions select");
  if (projectSelect && typeof MutationObserver === "function") {
    new MutationObserver(() => syncProjectSelect(getState().project)).observe(projectSelect, { childList: true });
  }

  subscribe((state, changed) => {
    if ("layout" in changed) renderStatus();
    if (!("project" in changed)) {
      // Отметка у кнопки экспорта живёт на том же признаке: правка, ещё не
      // уехавшая в файл, обязана быть видна сразу.
      if ("dirty" in changed) renderStatus();
      return;
    }
    syncProjectSelect(state.project);
    // Объект переключили — предок слияния берётся из его снимка, а не из
    // чужого; заодно видно, не осталось ли в папке его прежних файлов.
    syncWatch();
    if (state.project && state.project !== fileSavedProject) {
      // Не вложенным вызовом: подписчики сейчас в середине обхода.
      queueMicrotask(() => {
        if (getState().project !== fileSavedProject) setState({ dirty: true });
      });
      // Пока папка выбрана, «несохранённого» состояния почти не бывает:
      // запись уходит сама, с задержкой и по одной за раз.
      autosaveSchedule(state.project, { onDone: onFolderWritten, beforeWrite: flushProjectSave });
    }
    renderStatus();
  });

  // Ctrl+S — привычка, а не сюрприз: браузерное «сохранить страницу» здесь
  // бесполезно. Пока открыт диалог, горячие клавиши молчат.
  //
  // Клавиша физическая (`event.code`), как и всё остальное здесь: в русской
  // раскладке на этой кнопке «ы», и сравнение по `event.key` молчало бы ровно
  // у тех, кто размечает планы по-русски, — то есть у всех.
  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.code !== "KeyS") return;
    if (uiDialogDepth() > 0) return;
    event.preventDefault();
    saveToFile();
  });

  // Вкладку прячут чаще, чем закрывают, и это единственный момент, когда
  // дослать отложенную запись можно по-настоящему: обработчик закрытия уже
  // ничего не дождётся.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && autosavePendingWrite()) autosaveFlush({ onDone: onFolderWritten, beforeWrite: flushProjectSave });
  });

  // Работа, которой нет ни в папке, ни в файле, не должна уезжать молча.
  // Отложенную запись досылаем прямо здесь — она успеет, если пользователь
  // задержится на вопросе или передумает закрывать. Пообещать это нельзя,
  // поэтому, пока запись не легла, вопрос задаётся и при выбранной папке.
  window.addEventListener("beforeunload", (event) => {
    const waiting = autosavePendingWrite();
    if (waiting) autosaveFlush({ onDone: onFolderWritten, beforeWrite: flushProjectSave });
    if (!getState().dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  onAutosaveChange(() => {
    renderStatus();
    syncWatch();
  });
  setInterval(() => renderStatus(), FILE_TICK_MS);

  (async () => {
    await autosaveRestore();
    syncWatch();
    renderStatus();
  })();
  renderStatus();
}

// Контейнер в шапке панель заводит сама: точки монтирования для неё в разметке
// нет, а править разметку последним таском — лишний повод сломать сборку.
function startFilePanel() {
  const header = document.getElementById("header-files") || document.getElementById("header-end") || document.getElementById("app-header");
  if (!header || document.getElementById("file-actions")) return;
  const host = uiEl("div", { class: "mount" });
  host.id = "file-actions";
  header.append(host);
  mountFilePanel(host, panelApi());
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startFilePanel, { once: true });
  } else {
    setTimeout(startFilePanel, 0);
  }
}
