import { migrateWallThicknessOffsets } from "../model.js";
import { routingReconcile } from "../routing/model.js";
// Объекты: список в шапке, переключение, переименование, удаление,
// первый запуск и автосохранение в браузер.
import { appAllows, LAST_PROJECT_KEY, PANEL_IDS, registerPanel, setScreen } from "../app.js";
import {
  createProject,
  addScheme,
  ensureProjectKey,
  fillTypeSizes,
  idsMigrate,
  migrateCommentType,
  migrateScenarioLib,
  migrateScenarios,
  migrateTypeKinds,
  migrateVacuumShape,
  projectFormatVersion,
} from "../model.js";
import { autosaveCancel, autosaveDropBase } from "../autosave.js";
import { scenarioLibIndex, scenarioLibRefOf } from "../scenarioLib.js";
import {
  scheduleProjectSave, flushProjectSave, projectSavePending,
  deleteProject,
  estimateSpace,
  getSetting,
  listProjects,
  loadProject,
  onStoreProblem,
  openStore,
  saveProject,
  setSetting,
  storeMode,
} from "../store.js";
import { strings, text } from "../strings.js";
import { migrateDevices, migrateThingMarks, thingMarksMigrated } from "../deviceMigrate.js";
import { formatMegabytes, uiButton, uiConfirm, uiEl, uiIconLabelButton, uiModal } from "./ui.js";
import { projectPropsDialog } from "./projectProps.js";
import { TYPE_TEMPLATE_KEY, typesTemplateFrom } from "./types.js";
import { openProjectFileDialog } from "./file.js";

const SAVE_DELAY_MS = 400;

/**
 * Объект из базы браузера, доведённый до этой сборки, — второй конвейер
 * открытия рядом с `projectFile.migrateProject` (тот — для файла). Миграции
 * те же и в том же порядке: иначе один объект открывался бы по-разному из
 * базы и из архива. Каждая миграция у объекта, которому нечего менять,
 * отдаёт тот же объект, — и прежний объект из базы открывается байт в байт
 * таким, каким лёг туда (G68).
 */
export function projectsMigrateStored(stored, library = null) {
  migrateWallThicknessOffsets(stored);
  const migrated = fillTypeSizes(migrateCommentType(migrateTypeKinds(stored).project).project).project;
  // Знак «РП» (таск 280, G414) — тем же местом в череде, что у файла: трапеция
  // прежнего шаблона становится кругом со срезом у типа с этим кодом, ровно
  // этим знаком и без названного изображения. Меняется одно поле справочника.
  const shaped = migrateVacuumShape(migrated).project;
  // Сценарии и привязки логики (таск 01 сценариев): терпимое чтение. Затем
  // ссылка на библиотечный скрипт (таск 06 просмотра): текст, совпавший с
  // библиотечным побайтово, уезжает в `scenario.lib`; двери узнавания нет —
  // объект остаётся прежним (G68). Затем аксессуары (правка после сборки
  // сценариев) — тем же порядком, что у файла.
  const pinned = migrateScenarioLib(migrateScenarios(shaped).project, library).project;
  // Номера вместо uuid и вещи меткам приборов (G08–G11, G01) — тем же порядком,
  // что у файла: перенумерация после миграций, которые удаляют сущности, и до
  // перевода аксессуаров (он переселяет адреса в опциях привязок, а адрес — это
  // номер метки).
  // Вещи достраиваются **один раз на объект**: признак — версия формата, с
  // которой объект лёг в базу (`thingMarksMigrated`). Иначе каждое открытие
  // возвращало бы снятую рукой связь и достраивало заново удалённую вещь.
  const renumbered = idsMigrate(pinned).project;
  const numbered = thingMarksMigrated(stored) ? renumbered : migrateThingMarks(renumbered).project;
  const devices = routingReconcile(migrateDevices(numbered).project);
  // Версия формата дописывается **итогу**: объект, прошедший эту трубу,
  // пронумерован целиком и потому всегда версии 8 (ADR 030), а в базе он до
  // сих пор лежал версией 5/6 — то есть на следующем открытии выглядел
  // непереведённым. Совпала — тот же объект по ссылке, как и у всех миграций
  // здесь (G68).
  const version = projectFormatVersion(devices);
  return devices.formatVersion === version ? devices : { ...devices, formatVersion: version };
}

/**
 * Дверь узнавания библиотечного скрипта для миграций: `{refOf(source)}` или
 * `null`, если реестра нет (нет сети на первом открытии, выкладка без
 * библиотеки). Реестр просят у `scenarioLib` — он сам решает, брать его из
 * сети, из кэша браузера или из памяти сеанса, и за сеанс спрашивает один раз.
 */
export async function projectsLibraryDoor() {
  try {
    const index = await scenarioLibIndex({});
    if (!index || index.size === 0) return null;
    return { refOf: (source) => scenarioLibRefOf(source, index) };
  } catch {
    return null;
  }
}

function uniqueProjectName(list) {
  const base = strings.project.untitled;
  const taken = new Set(list.map((item) => item.name));
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(base + " " + index)) index += 1;
  return base + " " + index;
}

/**
 * Что стоит в списке шапки — чистое правило, вынесенное ради теста (дефект
 * D75). DOM и база сюда не ходят.
 *
 * Пустота у списка **троякая**, и все три говорят разными словами:
 *
 *   * `known === null` — список ещё не прочитан: «Читаем список объектов…»;
 *   * `known === null` и `failed` — прочитать не вышло (отказ базы, живой
 *     прогон таска 268): «Список объектов не прочитан». Молчаливое «читаем»
 *     здесь тоже неправда: никто не читает;
 *   * `[]` — база ответила, и объектов правда нет: «Объектов пока нет».
 *
 * Открытый объект стоит в списке всегда, даже если список его ещё не знает:
 * строка, отрицающая открытый объект, читается как «моя работа пропала».
 */
export function projectListItems({ known, failed, id, name } = {}) {
  const list = Array.isArray(known) ? known : [];
  const unread = known === null || known === undefined;
  const empty = unread
    ? failed
      ? strings.projects.unread
      : strings.projects.reading
    : strings.projects.empty;
  if (!id) return { items: list, empty };
  if (list.some((item) => item.id === id)) return { items: list, empty };
  return { items: [{ id, name: name || strings.project.untitled }, ...list], empty };
}

/**
 * Список после того, как объект записан **нами самими**: знакомая строка
 * обновляется на месте, незнакомый объект встаёт первым (список идёт новыми
 * сверху, а только что записанный — самый новый).
 *
 * Зачем (живой прогон таска 268): под медленной базой перечитка идёт
 * секунды, и всё это время принесённый файлом объект держался в шапке только
 * тем, что открыт. Стоило переключиться на соседний — и он пропадал из
 * списка до конца перечитки, то есть ровно симптом D75. А мы про него знаем
 * больше базы: мы его туда и записали.
 *
 * Непрочитанный список остаётся непрочитанным: превратить `null` в список из
 * одного объекта — значит сказать «в базе он один», чего мы не знаем.
 */
export function projectListAfterSave(known, project) {
  if (!Array.isArray(known) || !project) return known;
  const summary = {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    schemes: project.schemes.length,
    marks: project.marks.length,
  };
  if (known.some((item) => item.id === project.id)) {
    return known.map((item) => (item.id === project.id ? { ...item, ...summary } : item));
  }
  return [summary, ...known];
}

function mountProjectsPanel(host, api) {
  const { getState, setState, notify, subscribe } = api;
  // **`null` — список ещё не прочитан, `[]` — объектов правда нет** (дефект
  // D75). До таска 223 это было одним состоянием, и шапка на пустом `known`
  // писала «Объектов пока нет» — то есть врала человеку, у которого объект
  // открыт и цел. Замер: объект, пришедший **из файла**, в список не попадал
  // вовсе — `panels/file.js` кладёт его в состояние, а перечитывать список
  // панели не говорит, и перерисовка шла по устаревшему `known`.
  let known = null;
  // Чтение списка не состоялось (живой прогон таска 268). Отдельный признак,
  // а не ещё одно значение `known`: прежний список при отказе остаётся
  // прежним, а непрочитанный — непрочитанным.
  let listFailed = false;
  let listFailReported = false;
  let previousId = null;
  let opening = 0;
  let otherTabs;
  try {
    otherTabs = new BroadcastChannel("scheme-markup-projects");
    otherTabs.onmessage = ({ data }) => {
      if (data?.id === getState().project?.id) notify(strings.storage.changedElsewhere,"info");
      refreshList();
    };
  } catch { /* при недоступном канале проверка версии всё равно работает */ }
  let lowSpaceReported = false;

  const select = uiEl("select", {
    class: "ui-select",
    title: strings.projects.switch,
    on: {
      change: () => {
        const id = select.value;
        if (id && id !== currentId()) openProjectById(id);
      },
    },
  });
  // Значки, а не символы шрифта: рядом в шапке стоят отмена, возврат и поиск,
  // нарисованные линиями, и «＋» с корзиной-эмодзи выпадали из ряда — у них
  // своя толщина, свой размер и свой цвет. Слово у каждой кнопки осталось:
  // оно в подсказке и в `aria-label`.
  // Карандаш открывает свойства объекта (таск 188): имя, адрес, координаты,
  // направление верха чертежа и графы штампа. Прежде он открывал одно имя, а
  // графы штампа жили за кнопкой в окне выгрузки.
  const propsButton = uiIconLabelButton("edit", strings.projects.props, {
    on: { click: () => projectPropsDialog(api) },
  });
  const createButton = uiIconLabelButton("plus", strings.projects.create, {
    on: { click: () => createAndOpen() },
  });
  const createDrawingButton = uiIconLabelButton("plus", strings.projects.createDrawing, {
    title: strings.projects.createDrawingHint,
    on: { click: () => createAndOpen({ drawing: true }) },
  });
  // Опасность удаления несла красная эмодзи; теперь её несёт сама кнопка —
  // красной рамкой и подложкой под курсором (`.ui-btn--danger` в panels.css).
  const removeButton = uiButton(strings.projects.remove, {
    class: "ui-btn ui-btn--danger",
    on: { click: () => removeCurrent() },
  });
  const projectMenu = uiEl("details", { class: "file__projectMenu" }, [
    uiEl("summary", { class: "ui-btn", text: "⋯", title: strings.workflowUi.projectMenu,
      attrs: { "aria-label": strings.workflowUi.projectMenu } }),
    uiEl("div", { class: "file__projectDrop" }, [
      createButton, createDrawingButton, propsButton,
      uiEl("div", { class: "file__projectFiles", attrs: { id: "project-file-tools" } }),
      removeButton,
    ]),
  ]);
  // До открытия диалога: его opener должен остаться видимым после закрытия.
  projectMenu.addEventListener("click", (event) => {
    if (!event.target.closest("button")) return;
    projectMenu.open = false;
    projectMenu.querySelector("summary").focus({ preventScroll: true });
  }, true);
  host.replaceChildren(select, projectMenu);

  function currentId() {
    const state = getState();
    return state.project ? state.project.id : "";
  }

  /**
   * Перерисовать шапку. Два правила, оба про одно — **пустота не имеет права
   * врать** (дефект D75):
   *
   * 1. Пока список не прочитан (`known === null`), на месте пустоты стоит
   *    «читаем», а не «объектов пока нет». Прочитанная пустота — ответ базы,
   *    непрочитанная — ещё ничей, а отказ чтения (`listFailed`, таск 268) —
   *    третий ответ со своими словами.
   * 2. Открытый объект стоит в списке **всегда**, даже если список его ещё не
   *    знает: он открыт, он на экране, и строка, которая его отрицает, — это
   *    и есть «моя работа пропала». Так приходит объект из файла: `file.js`
   *    кладёт его в состояние сам, а список о нём узнаёт только с перечитки.
   */
  function renderList() {
    const id = currentId();
    const state = getState();
    const { items, empty } = projectListItems({
      known,
      failed: listFailed,
      id,
      name: state.project ? state.project.name : "",
    });
    select.replaceChildren();
    if (items.length === 0) {
      select.append(uiEl("option", { value: "", text: empty }));
    }
    for (const item of items) {
      select.append(uiEl("option", { value: item.id, text: item.name }));
    }
    select.value = id;
    // Список объектов — своё умение (`switchProject`): на странице просмотра
    // объект один, и выбирать не из чего.
    select.hidden = !appAllows("switchProject", state);
    const has = Boolean(id);
    propsButton.disabled = !has;
    removeButton.disabled = !has;
    // Режим просмотра: объект выбирается, но не заводится, не переименовывается
    // и не удаляется — на объекте с телефоном это только риск.
    const editable = appAllows("editProject", getState());
    createButton.hidden = !editable;
    propsButton.hidden = !editable;
    removeButton.hidden = !editable;
    projectMenu.hidden = !editable && !appAllows("openFile", state) && !appAllows("saveFile", state);
  }

  /**
   * Перечитать список. **Чтение, которое не состоялось, список не трогает**
   * (живой прогон таска 268): `listProjects` отдаёт `null`, и прежний список
   * остаётся прежним, а непрочитанный — непрочитанным. До этой правки отказ
   * базы ложился в `known` пустым массивом, то есть выходил человеку словами
   * «Объектов пока нет» и окном первого запуска поверх целой работы — тот
   * самый обман, ради которого затевался таск 223.
   *
   * Об отказе говорят вслух, но один раз за сеанс: перечитка идёт по многим
   * поводам, и молчать о ней нельзя, а повторять на каждый повод — тоже.
   */
  async function refreshList() {
    const list = await listProjects();
    listFailed = !list;
    if (list) known = list;
    renderList();
    if (listFailed && !listFailReported) {
      listFailReported = true;
      notify(strings.storage.listFailed, "error");
    }
    return list;
  }

  /**
   * Объект появился в состоянии, а список о нём не знает — значит его завёл
   * кто-то другой (приёмка файла, папка автосохранения). Список перечитывается
   * сам: до таска 223 он оставался устаревшим до конца сеанса, и переключиться
   * на принесённый объект было нечем.
   *
   * **Спрашивается смена объекта, а не факт правки** (дефект D76, таск 225).
   * Подписка на `project` срабатывает на каждый штрих: каждая метка, каждая
   * стена идут через `setState({project})`. Пока объект не попал в список,
   * прежнее условие звало `listProjects` на **каждую** правку, а та читает
   * документы целиком (`getAll`), а не сводки. Поэтому сравнивается
   * идентификатор: сменился объект — спросили список один раз, двигают метку
   * в том же объекте — не спросили ни разу.
   */
  let lastProjectId = null;
  function refreshIfUnknown(project) {
    const id = project ? project.id : null;
    if (id === lastProjectId) return;
    lastProjectId = id;
    if (!id) return;
    if (known && known.some((item) => item.id === id)) return;
    refreshList().catch(() => {});
  }

  /**
   * Перевод текста сценариев на ссылку в библиотеку — **после** открытия, а не
   * во время (G24).
   *
   * Реестр лежит рядом со страницей, и за ним идут в сеть. Держать на этом
   * открытие объекта нельзя: первый кадр приложения ждал бы запроса, который
   * к показу объекта никакого отношения не имеет. Поэтому объект открывается
   * ровно как прежде, а когда реестр доехал — текст, совпавший с библиотечным
   * побайтово, уезжает в `scenario.lib`.
   *
   * Это **миграция, а не правка**: истории отмены не появляется, `updatedAt`
   * не трогается (`migrateScenarioLib` возвращает объект без него), а в базу
   * укороченный объект ложится тем же `scheduleSave`, которым ложится любая
   * смена `state.project`. Второй раз он не переведётся: у записи со ссылкой
   * текста уже нет, и миграция отдаёт тот же объект.
   *
   * Один вход на все трубы: объект из базы, из файла и из ссылки приходит в
   * состояние, и этого достаточно — своего крючка каждому пути не нужно. Дом к
   * этому времени ещё не запущен (его поднимают кнопкой или входом в
   * «Объём»), поэтому смена записи сценария ничьих таймеров не сбрасывает.
   */
  let pinnedProjectId = null;
  async function pinLibraryScripts(project) {
    const id = project ? project.id : null;
    if (!id || id === pinnedProjectId) return;
    pinnedProjectId = id;
    const library = await projectsLibraryDoor();
    if (!library) return;
    const now = getState().project;
    // Объект успели сменить, пока ехал реестр — переводить уже нечего.
    if (!now || now.id !== id) return;
    const pinned = migrateScenarioLib(now, library);
    if (pinned.changed) setState({ project: pinned.project });
  }

  async function openProjectById(id) {
    const token = ++opening;
    const stored = await loadProject(id);
    if (token !== opening) return;
    if (!stored) {
      await refreshList();
      return;
    }
    // Объект из базы браузера мимо `projectFile.migrateProject` не проходит,
    // а вид типа (точка или линия) у прежних объектов не записан. Дописывается
    // он тем же правилом, что и при чтении файла, — иначе один и тот же объект
    // открывался бы по-разному из базы и из архива. Тем же правилом и там же
    // переезжает комментарий со строки справочника на встроенный тип (G173).
    const migrated = projectsMigrateStored(stored);
    // Постоянный ключ у объектов, заведённых до его появления, дописывается
    // здесь — один раз, при открытии. Это не правка разметки: `updatedAt` не
    // трогается, в истории отмены ничего не появляется, а в базу объект
    // ложится сразу, чтобы ключ не заводился заново при каждом открытии.
    const keyed = ensureProjectKey(migrated);
    const project = keyed.project;
    if (token !== opening) return;
    setState({
      project,
      schemeId: project.schemes.length > 0 ? project.schemes[0].id : null,
      selectedMarkIds: [],
      activeTypeId: null,
    });
    await setSetting(LAST_PROJECT_KEY, id);
    renderList();
  }

  // Новый объект начинается с сохранённого справочника, если он есть: копия
  // шаблона с новыми идентификаторами, дальше объект живёт своей жизнью.
  async function createAndOpen({ drawing = false } = {}) {
    const saved = await getSetting(TYPE_TEMPLATE_KEY);
    const template = typesTemplateFrom(saved);
    // Шаблон мог быть сохранён до перевода аксессуаров — он доходит до
    // нынешних видов сразу, а не при следующем открытии.
    let project = migrateDevices(createProject({ name: uniqueProjectName(known || []), ...(template || {}) })).project;
    let schemeId = null;
    if (drawing) {
      const added = addScheme(project, { name: text("schemes.defaultName", { number: 1 }) });
      project = added.project;
      schemeId = added.scheme.id;
    }
    await saveProject(project);
    await refreshList();
    setState({ project, schemeId, selectedMarkIds: [], activeTypeId: null });
    if (drawing) setScreen("drawing");
    await setSetting(LAST_PROJECT_KEY, project.id);
    renderList();
    notify(text("projects.created", { name: project.name }), "success");
    return project;
  }

  async function removeCurrent() {
    const state = getState();
    if (!state.project) return;
    const project = state.project;
    const agreed = await uiConfirm({
      title: strings.projects.removeTitle,
      message: text("projects.removeMessage", { name: project.name }),
      confirmLabel: strings.dialog.confirm,
    });
    if (!agreed) return;
    if (project !== getState().project) return notify(strings.storage.changed,"error");
    const result = await deleteProject(project.id);
    if (!result.ok) return notify(result.conflict ? strings.storage.conflictRefused : strings.storage.writeFailed,"error");
    autosaveCancel(project.id);
    otherTabs?.postMessage({id:project.id});
    // Снимок-предок общей папки уходит вместе с объектом (таск 287): без этого
    // копия `project.json` осталась бы лежать в хранилище и рассказывать про
    // объект, которого больше нет.
    await autosaveDropBase(project.id);
    // Удалённый уходит из списка сразу: про него мы знаем больше базы, и
    // перечитка, которая не состоится, не должна вернуть его в шапку (268).
    if (Array.isArray(known)) known = known.filter((item) => item.id !== project.id);
    setState({ project: null, schemeId: null, selectedMarkIds: [], activeTypeId: null });
    notify(text("projects.removed", { name: project.name }), "success");
    await refreshList();
    if (known && known.length > 0) await openProjectById(known[0].id);
    else showWelcome();
  }

  // Первый запуск: не пустая серая страница, а две кнопки — завести объект и
  // открыть принесённый файл. Человек с файлом от напарника до этого заводил
  // пустой объект только затем, чтобы добраться до кнопки в шапке.
  //
  // Главное действие — «Создать объект»: оно акцентное и отвечает на Enter.
  // «Открыть файл» стоит рядом обычной кнопкой: это равноправный вход, но
  // выбирают его реже, а два акцента в ряду не оставили бы главного вовсе.
  function showWelcome() {
    // Окно не знает, чем кончился выбор файла, и знать не должно: оно ждёт
    // самого события — появился объект. Так оно закрывается и после открытия
    // файла, и после создания, и если объект пришёл со стороны. Отказ от
    // выбора, отмена в вопросе «каким объектом» и битый архив объекта не
    // создают — окно остаётся стоять, и человек пробует снова.
    let stopWatching = null;
    const finish = () => {
      if (stopWatching) stopWatching();
      stopWatching = null;
      modal.close();
    };
    const modal = uiModal({
      title: strings.projects.welcomeTitle,
      dismissable: false,
      body: [
        uiEl("p", { class: "modal__text", text: strings.projects.welcomeText }),
        uiEl("p", { class: "modal__hint", text: strings.projects.welcomeFile }),
      ],
      actions: [
        uiButton(strings.file.open, {
          title: strings.file.openHint,
          on: { click: () => openProjectFileDialog() },
        }),
        uiButton(strings.projects.createDrawing, {
          title: strings.projects.createDrawingHint,
          class: "ui-btn ui-btn--accent",
          on: { click: async () => { finish(); await createAndOpen({ drawing: true }); } },
        }),
        uiButton(strings.projects.createTitle, {
          on: {
            click: async () => {
              finish();
              await createAndOpen();
            },
          },
        }),
      ],
    });
    stopWatching = subscribe((state, changed) => {
      if ("project" in changed && state.project) finish();
    });
  }

  function scheduleSave(project) {
    scheduleProjectSave(project, (result, snapshot) => {
      if (!result.ok) return;
      const saved = result.project;
      otherTabs?.postMessage({id:saved.id});
      if (result.conflict) {
        autosaveCancel(snapshot.id);
        const live = getState().project;
        if (live?.id === snapshot.id) {
          const copy = live === snapshot ? saved : {...live,id:saved.id,key:saved.key,name:saved.name};
          setState({project:copy,dirty:true});
          setSetting(LAST_PROJECT_KEY,saved.id);
        }
        notify(text("storage.conflictCopy",{name:saved.name}),"error");
        refreshList();
      }
      known = projectListAfterSave(known,saved);
      renderList();
      checkSpace();
    },SAVE_DELAY_MS);
  }

  document.addEventListener("visibilitychange", () => { if (document.hidden) flushProjectSave(); });
  window.addEventListener("pagehide", () => flushProjectSave());
  window.addEventListener("beforeunload", event => {
    if (!projectSavePending()) return;
    flushProjectSave();
    event.preventDefault();
    event.returnValue = "";
  });

  async function checkSpace() {
    if (lowSpaceReported) return;
    const space = await estimateSpace();
    if (!space.low) return;
    lowSpaceReported = true;
    notify(text("storage.lowSpace", { free: formatMegabytes(space.free) }), "error");
  }

  onStoreProblem((problem) => {
    notify(problem.kind === "unavailable" ? strings.storage.memory : strings.storage.writeFailed, "error");
  });

  subscribe((state, changed) => {
    if ("layout" in changed) renderList();
    if (!("project" in changed)) return;
    renderList();
    refreshIfUnknown(state.project);
    pinLibraryScripts(state.project).catch(() => {});
    if (previousId && previousId !== state.project?.id) flushProjectSave(previousId);
    previousId = state.project?.id;
    if (state.project) scheduleSave(state.project);
  });

  // Первый кадр шапки — **до** того, как база ответила (таск 225): иначе
  // слова «читаем список» некому показать, и в окне ожидания стоит пустой
  // селект без единой строки. Рисуется он тем же `renderList`, просто с
  // непрочитанным списком.
  renderList();

  (async () => {
    await openStore();
    await refreshList();
    const lastId = await getSetting(LAST_PROJECT_KEY);
    const target = (known || []).find((item) => item.id === lastId) || (known || [])[0] || null;
    // Окно первого запуска поднимается **только по прочитанному списку**
    // (таск 268). «Начнём с объекта» поверх целой работы — это не приглашение,
    // а сообщение о пропаже: база, которая не ответила, о пустоте не говорит.
    if (target) await openProjectById(target.id);
    else if (known) showWelcome();
    await checkSpace();
    if (storeMode() === "memory") renderList();
  })();
}

registerPanel(PANEL_IDS.projectActions, mountProjectsPanel);
