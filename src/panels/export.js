// Панель выгрузки: кнопка-значок в шапке, меню под ней и три диалога — таблица,
// схема и развёртки.
//
// Панель ничего не считает сама: таблицу строит `tables.js`, картинку и печать
// делает `exporter.js`. Здесь — выбор разбивки, области и множителя, да связь
// с состоянием сеанса: фильтр, схема и её план берутся ровно те, что на экране,
// поэтому скрытое фильтром не попадает ни в таблицу, ни в картинку, ни в легенду.
import {documentationSheetFilter,documentationSheetStats} from "../documentation.js";
import { PANEL_IDS, appAllows, registerPanel } from "../app.js";
import { brotliReachable } from "../brotliCodec.js";
import { scenarioLibIndex, scenarioLibRefOf } from "../scenarioLib.js";
import { strings, text } from "../strings.js";
import { VIEW_LINK_PARAM, viewLinkPack } from "../viewLink.js";
import { buildRoutingSheets, routingOutputDateTime } from "../routing/presentation.js";
import { routingOutputCsv } from "../routing/outputCsv.js";
import { routingSnapshotRequest, routingSnapshotCancel, routingLinkTask } from "../routingCheckClient.js";
import { routingLocalFallback } from "./routingJobs.js";
import { ROUTING_SYSTEMS } from "../routing/model.js";
import { routingWorkspaceChecks } from "../projectChecks.js";
import {
  elevationPlan,
  findRoom,
  findScheme,
  projectSite,
  projectStamp,
  roomsInOrder,
  schemeHeightPx,
  schemeWidthPx,
  schemesInOrder,
  wallElevations,
} from "../model.js";
import { screenToPlan,visibleMarks } from "../render.js";
import { getImage } from "../store.js";
import { decodePlanImage, releasePlanImage } from "../imagePrep.js";
import { electricalScheduleTable,equipmentScheduleTable, equipmentTable, linksTable, marksTable, tableRowCount, toCsv, toMarkdown, toTsv, typesTable } from "../tables.js";
import {
  EXPORT_SCALES,
  allSchemesPdf,
  allSchemesPlan,
  allSchemesZip,
  elevationSheet,
  elevationSheets,
  elevationSizeText,
  exportCopy,
  exportDownload,
  exportFileName,
  exportFitArea,
  exportPdf,
  exportRoutingPdf, routingPdfChoices, routingPdfPages,
  exportRoomArea,
  exportRoomFilter,
  exportRoomName,
  exportSizeText,
  exportTableNode,
  exportTableSizeText,
  exportText,
  gostPrintSheets,
  gostSchemePng,
  gostSchemeSheet,
  gostSheetSizeText,
  gostSheetsZip,
  gostTablePages,
  gostTableSheets,
  printView,
  schemePng,
  tablePng,
} from "../exporter.js";
import { GOST_FORMATS } from "../gostSheet.js";
import { monoSameShapes, monoSameText } from "../mono.js";
import { canvasStartScale } from "../canvas.js";
import { projectPropsDialog } from "./projectProps.js";
import { uiButton, uiDialogDepth, uiEl, uiField, uiIconLabelButton, uiModal } from "./ui.js";

// Выбор пользователя живёт между открытиями диалога: разбивку и множитель
// выставляют один раз на объект, а выгружают много раз.
const exportChoice = {
  kind: "marks",
  sheetKind: "all",
  groupBy: "category",
  // Галка «разбить по помещениям» и разбивка внутри — два разных выбора:
  // лист «Спальня → СВЕТ, ВЫКЛЮЧАТЕЛИ» заказчик читает как два уровня.
  byRoom: false,
  // Помещение листа таблицы: null — весь объект. Комнату листа выбирают здесь,
  // а не галочками панели меток (см. exportFilterOf).
  roomId: null,
  currentScheme: false,
  // Область схемы: "all" | "view" | "room:<id>".
  area: "all",
  legend: true,
  outlines: true,
  /**
   * Два слоя плана на листе: подложка-фотография и чертёж (G204).
   *
   * **Умолчание берётся с экрана** и переставляется на каждом открытии окна
   * (`exportSyncLayers`), а не живёт между ними, как соседние отметки. Причина
   * в том, что это не свойство листа, а слой: выключатели подложки и чертежа
   * стоят в «Размерах» (таск 127) и обещают, что «лист показывает то же, что
   * экран». Отметка здесь — возможность отступить от этого обещания один раз,
   * не трогая холст; закроешь окно — и лист снова повторяет экран.
   *
   * Умолчание «как на экране» ещё и единственное, при котором лист одного
   * листа не меняется (G68): `exportSchemeImage` слушал `state.planShown` с
   * таска 127.
   */
  plan: true,
  drawing: true,
  // Связи меток на бумаге. Умолчание — «нет»: лист по умолчанию остаётся
  // чертежом, а связи это разбор. Отметка живёт между открытиями диалога, как
  // и соседние, — поставил один раз и печатаешь с ней дальше.
  links: false,
  // Чёрно-белый лист (G170). Отметка живёт между открытиями диалога, как и
  // соседние, но **не в объекте**: это свойство печати, а не разметки, и
  // открытый после выгрузки объект остаётся цветным. Умолчание «нет» — у
  // прежних выгрузок ничего не меняется.
  mono: false,
  tableScale: 2,
  schemeScale: 2,
  // Лист по ГОСТ: рамка и основная надпись вместо голой картинки. Отметка одна
  // на схемы и таблицы — заказчик просил «всё», и держать два переключателя
  // для одного решения незачем. Умолчание «нет»: прежние выгрузки остаются
  // тем, чем были.
  gost: false,
  // Формат листа: «auto» — подобрать под план, остальное — выбор руками.
  gostFormat: "auto",
  // Вид файла: "png" | "pdf". Живёт между открытиями, как соседние, и одна на
  // оба окна — вопрос у неё один: «в чём отдаём файл». Умолчание «png»:
  // прежние выгрузки остаются тем, чем были, а название формата стоит на самой
  // кнопке, так что скрытым выбор не становится.
  format: "png",
  // Помещение листа развёрток: `null` — ещё не выбирали, `"loose"` — стены вне
  // контуров. Живёт между открытиями, как соседние: развёртки выгружают по
  // комнате и возвращаются к той же.
  elevationRoom: null,
};

// Выгружаем документом, а не картинкой.
function exportToPdf() {
  return exportChoice.format === "pdf";
}

// Выбор вида файла. Два пункта, а не галочка «PDF»: список называет оба вида
// словами, и «Картинка PNG» перестаёт быть умолчанием, о котором не сказано.
function exportElectricalSheetControl(project,onChange) {
 const w=strings.documentation;
 const note=uiEl("p",{class:"export__hint export__hint--warn"});
 const update=()=>{const count=documentationSheetStats(project).unknown;note.hidden=exportChoice.sheetKind==="all"||count===0;note.textContent=text("documentation.unassigned",{count});};
 const select=exportSelect(Object.entries(w.sheets).map(([value,label])=>({value,label})),exportChoice.sheetKind,value=>{exportChoice.sheetKind=value;update();onChange();});
 update();
 return uiEl("div",{class:"export__sheet-kind"},[exportField(w.sheet,select),note]);
}

function exportFileSelect(onChange) {
  return exportSelect(
    [
      { value: "png", label: strings.exportPanel.filePng },
      { value: "pdf", label: strings.exportPanel.filePdf },
    ],
    exportChoice.format,
    (value) => {
      exportChoice.format = value;
      onChange();
    },
  );
}

// Выбор формата: подбор плюс четыре формата. Ориентацию руками не выбирают —
// её решает план (лежачий ложится на альбомный лист), и третий переключатель
// рядом с двумя первыми только путал бы.
function exportFormatSelect(onChange) {
  return exportSelect(
    [
      { value: "auto", label: strings.gost.formatAuto },
      ...GOST_FORMATS.map((format) => ({ value: format.id, label: format.id })),
    ],
    exportChoice.gostFormat,
    (value) => {
      exportChoice.gostFormat = value;
      onChange();
    },
  );
}

function exportField(labelText, control) {
  return uiEl("label", { class: "export__field" }, [
    uiEl("span", { class: "export__field-label", text: labelText }),
    control,
  ]);
}

function exportSelect(options, value, onChange) {
  const select = uiEl("select", { class: "ui-input export__select", on: { change: () => onChange(select.value) } });
  for (const option of options) {
    const node = uiEl("option", { text: option.label, value: option.value });
    node.value = option.value;
    if (option.disabled) node.disabled = true;
    if (option.value === value) node.selected = true;
    select.append(node);
  }
  return select;
}

function exportCheck(labelText, checked, onChange) {
  const input = uiEl("input", { class: "export__check", type: "checkbox", on: { change: () => onChange(input.checked) } });
  input.checked = checked;
  return uiEl("label", { class: "export__toggle" }, [input, uiEl("span", { text: labelText })]);
}

function exportScaleSelect(value, onChange) {
  return exportSelect(
    EXPORT_SCALES.map((scale) => ({ value: String(scale), label: scale + "×" })),
    String(value),
    (next) => onChange(Number(next)),
  );
}

// Прямоугольник «как вижу» в пикселях плана: углы холста переводятся в доли
// плана тем же screenToPlan, что и клики по холсту.
function exportViewArea(state, scheme) {
  const host = document.getElementById("canvas-host");
  if (!host) return "all";
  const box = host.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return "all";
  const width = schemeWidthPx(scheme);
  const height = schemeHeightPx(scheme);
  const from = screenToPlan({ x: 0, y: 0 }, scheme, state.view);
  const to = screenToPlan({ x: box.width, y: box.height }, scheme, state.view);
  return {
    x: from.x * width,
    y: from.y * height,
    width: (to.x - from.x) * width,
    height: (to.y - from.y) * height,
  };
}

// Выбран ли пункт «все помещения отдельно». Это не область одного листа, а
// состав архива: у кнопок «Печать» и «Скачать» одного листа он ничего не
// меняет — им достаётся общий лист схемы, и подсказка об этом говорит прямо.
function exportByRooms() {
  return exportChoice.area === "rooms";
}

// Выбранная область: вся схема, видимое на экране или габариты помещения.
// Комната без контура на этой схеме области не даёт — лист берётся целиком.
function exportAreaOf(state, scheme) {
  if (exportChoice.area === "view") return exportViewArea(state, scheme);
  if (exportChoice.area.startsWith("room:")) {
    return exportRoomArea(state.project, scheme, exportChoice.area.slice(5)) || "all";
  }
  return "all";
}

function exportAreaRoomId() {
  return exportChoice.area.startsWith("room:") ? exportChoice.area.slice(5) : null;
}

// Фильтр листа: к выбранному на экране добавляется помещение, когда лист
// режется по комнате. Одна дорога и у окна, и у архива — иначе лист, снятый
// кнопкой «Скачать», отличался бы от такого же листа внутри zip.
function exportFilterOfSheet(state) {
  return documentationSheetFilter(state.project,exportRoomFilter(state.filter, exportAreaRoomId()),exportChoice.sheetKind);
}

// Кадр листа вместе с полями под подписи — тот же расчёт, что и в выгрузке:
// размер в диалоге обязан совпасть с тем, что ляжет на бумагу.
function exportFittedOf(state, scheme) {
  return exportFitArea(state.project, scheme, {
    area: exportAreaOf(state, scheme),
    filter: exportFilterOfSheet(state),
  });
}

function exportAreaSize(state, scheme) {
  const { area } = exportFittedOf(state, scheme);
  return { width: area.width, height: area.height };
}

// Подложка и чертёж этой выгрузки: умолчание — то, что на экране (таск 127),
// дальше окном владеет человек. Снимается на каждом открытии окна схемы, а не
// один раз: выключатель слоя человек трогает между выгрузками.
function exportSyncLayers(state) {
  exportChoice.plan = state.planShown !== false;
  exportChoice.drawing = state.drawingShown !== false;
}

// План схемы для рисования: уже разобранный на холсте — как есть, чужой —
// из хранилища. Разобранный здесь план здесь же и освобождается.
async function exportSchemeImage(state, scheme) {
  // Снятая подложка не уходит и на бумагу (таск 127, G204): человек скрыл
  // фотографию, потому что размечает по своему чертежу, и печатать под
  // метками то, чего он не видел, нельзя. Отметка окна умолчанием повторяет
  // экран, поэтому спрашивается только она — двух ответов на один вопрос быть
  // не должно.
  if (exportChoice.plan === false) return { image: null, release: null };
  const loaded = state.schemeImage;
  if (loaded && loaded.schemeId === scheme.id && loaded.image) return { image: loaded.image, release: null };
  if (!scheme.imageId) return { image: null, release: null };
  const blob = await getImage(scheme.imageId);
  if (!blob) return { image: null, release: null };
  const decoded = await decodePlanImage(blob);
  return { image: decoded.image, release: () => releasePlanImage(decoded) };
}

// Комнату листа задаёт диалог, всё остальное (категории, типы, поиск) —
// панель меток. Два способа сузить одно и то же не спорят: на открытии диалог
// берёт комнату с экрана, дальше владеет ею он, и в списке видно, какая стоит.
function exportFilterOf(state) {
  const filter = { ...state.filter, roomId: exportChoice.roomId || null };
  if (exportChoice.currentScheme && state.schemeId) filter.schemeId = state.schemeId;
  return filter;
}

function exportSyncRoom(state) {
  const fromScreen = state.filter && state.filter.roomId;
  exportChoice.roomId = fromScreen && findRoom(state.project, fromScreen) ? fromScreen : null;
}

function exportTableOf(state) {
  if (exportChoice.kind === "types") return typesTable(state.project);
  if(exportChoice.kind==="electrical")return electricalScheduleTable(state.project,exportFilterOf(state));
  if (exportChoice.kind === "links") {
    return linksTable(state.project, exportFilterOf(state), { byRoom: exportChoice.byRoom });
  }
  if (exportChoice.kind === "equipment") return equipmentScheduleTable(state.project, exportFilterOf(state));
  if (exportChoice.kind === "equipmentPlacements") return equipmentTable(state.project, exportFilterOf(state), {byRoom:exportChoice.byRoom});
  return marksTable(state.project, exportFilterOf(state), exportChoice.groupBy, { byRoom: exportChoice.byRoom });
}

function exportSubtitleOf(state, table) {
  const scheme = state.schemeId ? findScheme(state.project, state.schemeId) : null;
  const parts = [text("exportPanel.rows", { count: tableRowCount(table) })];
  // Лист связей молчит о метках без связей — а их отсутствие на листе не
  // означает, что на объекте всё связано.
  if (table.kind === "links" && table.unlinked > 0) {
    parts.push(text("tables.unlinked", { count: table.unlinked }));
  }
  if (exportChoice.currentScheme && scheme) parts.push(scheme.name);
  return parts.join(" · ");
}

// Имя файла называет то, чем лист сужен: схему и помещение. Иначе три выгрузки
// одного объекта лягут в папку одинаковыми именами и затрут друг друга.
function exportBaseName(state, suffix) {
  const parts = [];
  const scheme = exportChoice.currentScheme && state.schemeId ? findScheme(state.project, state.schemeId) : null;
  if (scheme) parts.push(scheme.name);
  const room = exportChoice.roomId ? findRoom(state.project, exportChoice.roomId) : null;
  if (room) parts.push(room.name);
  // Три таблицы одного объекта иначе легли бы в папку загрузок одним именем:
  // лист связей затёр бы лист меток, и молча.
  if (exportChoice.kind === "electrical") parts.push(strings.documentation.title);
  else if (exportChoice.kind === "links") parts.push(strings.exportPanel.kindLinks);
  else if (exportChoice.kind === "equipment") parts.push(strings.equipmentProject.scheduleTable);
  else if (exportChoice.kind === "equipmentPlacements") parts.push(strings.equipmentProject.placementsTable);
  else if (exportChoice.kind === "types") parts.push(strings.exportPanel.kindTypes);
  return exportFileName(state.project, parts.join(" — "), suffix);
}

// Что уходит в штамп листа таблицы: объект, название документа и данные,
// заполненные в окне «Данные для штампа». Название собирается там же, где и
// имя файла, — иначе лист и файл называли бы таблицу по-разному.
function exportGostTableOptions(api, table) {
  // Объект берётся свежим, а не из снимка, с которым открылся диалог: окно
  // «Данные для штампа» правит его из-под этого же диалога, и снимок к моменту
  // выгрузки уже без графы. Один раз на этом и попались — лист вышел с пустым
  // штампом и без единой жалобы.
  const project = api.getState().project;
  const room = exportChoice.roomId ? findRoom(project, exportChoice.roomId) : null;
  // Название документа — что это за таблица, а не имя объекта: имя объекта
  // стоит в штампе выше, и повторять его второй строкой незачем.
  const kind =
    exportChoice.kind === "electrical" ? strings.documentation.title :
    exportChoice.kind === "links"
      ? strings.exportPanel.kindLinks
      : exportChoice.kind === "equipmentPlacements"
        ? strings.equipmentProject.placementsTable
      : exportChoice.kind === "equipment"
        ? strings.equipmentProject.scheduleTable
        : exportChoice.kind === "types"
          ? strings.exportPanel.kindTypes
          : strings.exportPanel.kindMarks;
  const title = [kind, room ? room.name : ""].filter(Boolean).join(". ");
  return {
    scale: exportChoice.tableScale,
    format: exportChoice.gostFormat,
    mono: exportChoice.mono,
    stamp: projectStamp(project),
    object: project.name,
    // Адрес объекта (таск 188): графу «наименование здания» заполняет он, когда
    // лист не сужен помещением. Правило — в `gostStampValues`, здесь только
    // доставка, как и у имени объекта.
    address: projectSite(project).address,
    title,
  };
}

// Дверь к свойствам объекта из окна выгрузки (таск 188). Прежде здесь стояло
// «Данные для штампа» и открывало своё окно с шестью графами; графы переехали в
// свойства объекта, и кнопка ведёт туда же — с подсветкой нужного раздела.
// Выгрузка данные читает (`projectStamp`, `projectSite`), но не спрашивает.
function propsButton(api, onSaved) {
  return uiButton(strings.projectProps.open, {
    title: strings.projectProps.openHint,
    on: { click: () => projectPropsDialog(api, { focus: "stamp", onSaved }) },
  });
}

// ——— диалог таблицы ———————————————————————————————————————————————————

function exportTableDialog(api) {
  const { getState, notify } = api;
  const state = getState();
  exportSyncRoom(state);
  // Галка и «по помещениям» в списке — один и тот же уровень: вместе они
  // не живут, и список переводится на категории ещё до отрисовки.
  if (exportChoice.byRoom && exportChoice.groupBy === "room") exportChoice.groupBy = "category";
  const preview = uiEl("div", { class: "export__preview" });
  const hint = uiEl("p", { class: "export__hint" });
  let table = exportTableOf(state);
  // Название формата стоит на кнопке, и переключатель вида файла его меняет.
  // Присваивается после создания кнопок — до тех пор обновлять нечего.
  let syncLabels = () => {};

  const refresh = () => {
    syncLabels();
    table = exportTableOf(state);
    // Предпросмотр рисуется тем же узлом, что уходит в печать, поэтому
    // чёрно-белую отметку видно сразу: поднял галку — лист в окне побелел.
    preview.replaceChildren(
      exportTableNode(table, {
        title: table.title || state.project.name,
        subtitle: exportSubtitleOf(state, table),
        mono: exportChoice.mono,
      }),
    );
    if (!exportChoice.gost&&exportChoice.kind!=="electrical") {
      hint.textContent = exportTableSizeText(table, exportChoice.tableScale);
      return;
    }
    // Сколько листов даст таблица, видно до выгрузки: разбивка считается по
    // строкам, а не по нарисованному, и число листов тут же идёт в штамп.
    const plan = gostTablePages(table, { format: exportChoice.gostFormat });
    const parts = [gostSheetSizeText(plan.sheet, exportChoice.tableScale), text("gost.pages", { count: plan.pages.length })];
    // Главное отличие документа от картинок — говорится там же, где число
    // листов: в PNG несколько листов уходят архивом, в PDF одним файлом.
    if (exportToPdf() && plan.pages.length > 1) {
      parts.push(text("exportPanel.pdfPages", { count: plan.pages.length }));
    }
    hint.textContent = parts.join(" · ");
  };

  // Чёрно-белая отметка — **одна на оба окна** (`exportChoice.mono`), как и
  // «Лист по ГОСТ»: вопрос у неё один — «печатаю на чёрно-белом принтере», а
  // принтер у человека один. Спрятанным это решение не остаётся: окно
  // открывается с поднятой галкой, предпросмотр сразу белеет, а подсказка
  // говорит, что отметка общая.
  const monoTableToggle = exportCheck(strings.mono.sheet, exportChoice.mono, (on) => {
    exportChoice.mono = on;
    refresh();
  });
  monoTableToggle.title = strings.mono.sheetHint;

  const groupSelect = exportSelect(
    [
      { value: "category", label: strings.exportPanel.groupByCategory },
      { value: "type", label: strings.exportPanel.groupByType },
      { value: "room", label: strings.exportPanel.groupByRoom },
    ],
    exportChoice.groupBy,
    (value) => {
      exportChoice.groupBy = value;
      refresh();
    },
  );

  // Подпись переключателя меняется вместе с галкой: без неё «Разбивка» рядом
  // с «Разбить по помещениям» читается как второй способ сделать то же самое.
  const groupLabel = uiEl("span", {
    class: "export__field-label",
    text: exportChoice.byRoom ? strings.exportPanel.groupByInside : strings.exportPanel.groupBy,
  });
  const groupField = uiEl("label", { class: "export__field" }, [groupLabel, groupSelect]);
  const roomOption = [...groupSelect.options].find((option) => option.value === "room");
  if (roomOption) roomOption.disabled = exportChoice.byRoom;

  const byRoomField = exportCheck(strings.exportPanel.splitByRoom, exportChoice.byRoom, (on) => {
    exportChoice.byRoom = on;
    groupLabel.textContent = on ? strings.exportPanel.groupByInside : strings.exportPanel.groupBy;
    if (roomOption) roomOption.disabled = on;
    // «По помещениям» внутри помещений — тот же уровень дважды.
    if (on && groupSelect.value === "room") {
      groupSelect.value = "category";
      exportChoice.groupBy = "category";
    }
    refresh();
  });
  const byRoomInput = byRoomField.querySelector("input");

  // Весь объект или одно помещение. «Что на экране» здесь нет и быть не должно:
  // таблица не про кадр.
  const roomSelect = exportSelect(
    [
      { value: "", label: strings.exportPanel.roomAll },
      ...roomsInOrder(state.project).map((room) => ({ value: room.id, label: room.name })),
    ],
    exportChoice.roomId || "",
    (value) => {
      exportChoice.roomId = value || null;
      refresh();
    },
  );

  const kindSelect = exportSelect(
    [
      { value: "marks", label: strings.exportPanel.kindMarks },
      { value: "electrical", label: strings.documentation.title },
      { value: "links", label: strings.exportPanel.kindLinks },
      { value: "equipment", label: strings.equipmentProject.scheduleTable },
      { value: "equipmentPlacements", label: strings.equipmentProject.placementsTable },
      { value: "types", label: strings.exportPanel.kindTypes },
    ],
    exportChoice.kind,
    (value) => {
      exportChoice.kind = value;
      // У связей верхний уровень занят направлением («Управляет» и обратно),
      // поэтому разбивка внутри там не выбирается; помещения и галка — работают.
      groupSelect.disabled = value !== "marks";
      roomSelect.disabled = value === "types";
      byRoomInput.disabled = value === "types";
      refresh();
    },
  );
  groupSelect.disabled = exportChoice.kind !== "marks";
  roomSelect.disabled = exportChoice.kind === "types";
  byRoomInput.disabled = exportChoice.kind === "types";

  const fileField = exportField(strings.exportPanel.file, exportFileSelect(refresh));
  fileField.title = strings.exportPanel.fileHint;

  const controls = uiEl("div", { class: "export__controls" }, [
    exportField(strings.exportPanel.kind, kindSelect),
    exportField(strings.exportPanel.area, roomSelect),
    groupField,
    byRoomField,
    exportField(
      strings.exportPanel.scale,
      exportScaleSelect(exportChoice.tableScale, (value) => {
        exportChoice.tableScale = value;
        // Через `refresh`, а не своей строкой: у листа по ГОСТ подпись другая
        // (формат, миллиметры, число листов), и собранная здесь второй раз
        // она перебивала бы её на размер голой картинки.
        refresh();
      }),
    ),
    fileField,
    exportCheck(strings.exportPanel.currentScheme, exportChoice.currentScheme, (on) => {
      exportChoice.currentScheme = on;
      refresh();
    }),
    monoTableToggle,
  ]);

  // Таблица листами по ГОСТ: первый лист формы 5, последующие — формы 6.
  // Отметка и формат те же, что у схемы: вид выгрузки у объекта один.
  const formatField = exportField(strings.gost.format, exportFormatSelect(() => refresh()));
  const gostCheck = exportCheck(strings.gost.sheet, exportChoice.gost, (on) => {
    exportChoice.gost = on;
    formatField.hidden = !on;
    refresh();
  });
  gostCheck.title = strings.gost.sheetHint;
  formatField.hidden = !exportChoice.gost;
  controls.append(
    gostCheck,
    formatField,
    propsButton(api, refresh),
  );

  const saved = (name) => notify(text("exportPanel.saved", { name }), "success");
  const guard = async (run) => {
    try {
      await run();
    } catch (error) {
      notify(error && error.message ? error.message : strings.exportPanel.failed, "error");
    }
  };

  // Лист таблицы файлом: картинкой или документом — по выбору вида файла.
  // Рисование одно на оба вида, разными получаются только упаковка и имя.
  const fileButton = uiButton(strings.exportPanel.png, {
    on: {
      click: () =>
        guard(async () => {
          const plain = {
            scale: exportChoice.tableScale,
            title: table.title || state.project.name,
            subtitle: exportSubtitleOf(state, table),
            mono: exportChoice.mono,
          };
          if (!exportToPdf()) {
            if (!exportChoice.gost&&exportChoice.kind!=="electrical") {
              const blob = await tablePng(table, plain);
              const name = exportBaseName(state, "png");
              exportDownload(blob, name);
              saved(name);
              return;
            }
            // Таблица на несколько листов — это несколько файлов, и класть их
            // в папку загрузок по одному нельзя: браузер второй и третий
            // скачивает молча или не скачивает вовсе. Поэтому архив.
            const sheets = await gostTableSheets(table, {...exportGostTableOptions(api, table),frame:exportChoice.gost});
            const name = exportBaseName(state, sheets.length > 1 ? "zip" : "png");
            exportDownload(sheets.length > 1 ? await gostSheetsZip(sheets, exportBaseName(state, "png")) : sheets[0], name);
            saved(name);
            return;
          }
          // В документе несколько листов перестают быть несколькими файлами —
          // архив здесь не нужен ни при одном числе листов.
          const pages = exportChoice.gost||exportChoice.kind==="electrical"
            ? await gostTableSheets(table, { ...exportGostTableOptions(api, table), pdf: true,frame:exportChoice.gost })
            : [await tablePng(table, { ...plain, pdf: true })];
          const name = exportBaseName(state, "pdf");
          exportDownload(exportPdf(pages, { title: plain.title }), name);
          saved(name);
        }),
    },
  });
  syncLabels = () => {
    fileButton.textContent = exportToPdf() ? strings.exportPanel.pdf : strings.exportPanel.png;
  };

  const actions = [
    uiButton(strings.exportPanel.csv, {
      on: {
        click: () =>
          guard(async () => {
            const name = exportBaseName(state, "csv");
            exportText(toCsv(table), name, "text/csv;charset=utf-8");
            saved(name);
          }),
      },
    }),
    uiButton(strings.exportPanel.markdown, {
      on: {
        click: () =>
          guard(async () => {
            const name = exportBaseName(state, "md");
            exportText(toMarkdown(table), name, "text/markdown;charset=utf-8");
            saved(name);
          }),
      },
    }),
    uiButton(strings.exportPanel.copy, {
      on: {
        click: () =>
          guard(async () => {
            const ok = await exportCopy(toTsv(table));
            notify(ok ? strings.exportPanel.copied : strings.exportPanel.copyFailed, ok ? "success" : "error");
          }),
      },
    }),
    fileButton,
    uiButton(strings.exportPanel.print, {
      class: "ui-btn ui-btn--accent",
      on: {
        click: () =>
          guard(async () => {
            if (exportChoice.gost||exportChoice.kind==="electrical") {
              await gostPrintSheets(await gostTableSheets(table, {...exportGostTableOptions(api, table),frame:exportChoice.gost}));
              return;
            }
            await printView("table", {
              table,
              title: table.title || state.project.name,
              subtitle: exportSubtitleOf(state, table),
              mono: exportChoice.mono,
            });
          }),
      },
    }),
  ];

  const modal = uiModal({
    title: strings.exportPanel.tableDialog,
    body: uiEl("div", { class: "export__body" }, [controls, hint, preview]),
    actions: [uiButton(strings.dialog.close, { on: { click: () => modal.close() } }), ...actions],
    primary: actions[actions.length - 1],
  });
  refresh();
}

// Заголовок листа схемы: объект, схема и — когда лист режется по комнате —
// её имя. Иначе распечатка по комнате неотличима от полной.
function exportSchemeTitle(state, scheme) {
  const room = exportRoomName(state.project, exportAreaRoomId());
  return [state.project.name, scheme.name, room].filter(Boolean).join(" · ");
}

// ——— диалог схемы —————————————————————————————————————————————————————

function exportSchemeDialog(api) {
  const { getState, notify } = api;
  const state = getState();
  const scheme = findScheme(state.project, state.schemeId);
  const hint = uiEl("p", { class: "export__hint" });
  /**
   * Дверь к калибровке (таск 133).
   *
   * Подсказка «масштаб схемы не задан — в штампе будет „Без масштаба“,
   * откалибруйте план по отрезку» жила здесь с таска 112 и была **сообщением
   * без кнопки**: человеку говорили, что сделать, и не давали, чем. Зеркало
   * того же дефекта D22, где кнопка выглядела сообщением.
   *
   * Окно при этом закрывается: калибруют на холсте, и держать поверх него
   * окно выгрузки незачем. Выгрузку открывают заново — это один клик, а
   * выбранные формат и множитель переживают закрытие (`exportChoice`).
   */
  const scaleDoor = uiButton(strings.gost.noScaleFix, {
    class: "ui-btn ui-btn--wide",
    title: strings.gost.noScaleFixHint,
    on: {
      click: () => {
        modal.close();
        canvasStartScale(scheme.id);
      },
    },
  });
  scaleDoor.hidden = true;
  // Подложка и чертёж — то, что на экране: окно открылось, чтобы выгрузить
  // увиденное.
  exportSyncLayers(state);
  // Комната, выбранная раньше, могла остаться без контура на этой схеме —
  // тогда лист берётся целиком, а не молча по пустой рамке.
  if (exportAreaRoomId() && !exportRoomArea(state.project, scheme, exportAreaRoomId())) exportChoice.area = "all";
  // Сколько листов по помещениям даст объект. Ноль — значит, контуров нет
  // нигде: пункт остаётся в списке, но недоступен и говорит почему. Выбор,
  // сохранившийся с прошлого объекта, тоже сбрасывается — иначе кнопка «Все
  // схемы» молча делала бы прежний архив.
  const roomsPlan = allSchemesPlan(state.project, { rooms: true, filter: state.filter });
  if (exportChoice.area === "rooms" && roomsPlan.rooms === 0) exportChoice.area = "all";

  // Что теряется вместе с цветом — отдельной строкой под отметками, и только
  // при поднятой галке: совпадение знаков имеет значение, когда цвет снимают.
  // Считает это `mono.monoSameShapes` по тому же фильтру, с которым рисуется
  // лист, — область листа меняет и список, поэтому строка обновляется вместе с
  // подсказкой о размере.
  const monoNote = uiEl("p", { class: "export__hint export__hint--warn" });
  const monoSync = () => {
    const groups = exportChoice.mono ? monoSameShapes(state.project, scheme, exportFilterOfSheet(state)) : [];
    monoNote.textContent = monoSameText(groups);
    monoNote.hidden = groups.length === 0;
  };
  const monoToggle = exportCheck(strings.mono.sheet, exportChoice.mono, (on) => {
    exportChoice.mono = on;
    monoSync();
  });
  monoToggle.title = strings.mono.sheetHint;

  // Два слоя плана на листе (G204). Слова заказчика: «при экспорте схемы должна
  // быть опция рисовать ли подложку». Отметок две, а не одна, по той же причине,
  // по которой их два на холсте: подложку снимают, чтобы разметка легла на свой
  // чертёж, а чертёж — чтобы она легла на фотографию. Дай одну — и вторая
  // половина ответа осталась бы в чужой панели, а в архиве её не было бы вовсе.
  const planCheck = exportCheck(strings.exportPanel.withPlan, exportChoice.plan, (on) => {
    exportChoice.plan = on;
  });
  planCheck.title = strings.exportPanel.withPlanHint;
  const drawingCheck = exportCheck(strings.exportPanel.withDrawing, exportChoice.drawing, (on) => {
    exportChoice.drawing = on;
  });
  drawingCheck.title = strings.exportPanel.withDrawingHint;

  // Раскладка листа по ГОСТ считается тем же вызовом, что и выгрузка: формат,
  // поле чертежа и настоящий масштаб в подсказке обязаны совпасть с тем, что
  // ляжет на бумагу.
  //
  // Объект берётся свежим (`getState()`), а не из снимка, с которым открылся
  // диалог: окно «Данные для штампа» правит его из-под этого же диалога, и в
  // снимке графы остались бы пустыми — лист вышел бы без штампа молча.
  const gostPlanOf = () =>
    gostSchemeSheet(getState().project, scheme, {
      area: exportAreaOf(state, scheme),
      filter: exportFilterOfSheet(state),
      format: exportChoice.gostFormat,
    });

  // Название формата стоит на кнопках, и переключатель вида файла его меняет.
  // Присваивается после создания кнопок — до тех пор обновлять нечего.
  let syncLabels = () => {};

  const refreshHint = () => {
    syncLabels();
    monoSync();
    if (exportChoice.gost) {
      const plan = gostPlanOf();
      const parts = [gostSheetSizeText(plan.sheet, exportChoice.schemeScale), plan.scaleText];
      // Калибровки нет — в штампе будет «Без масштаба», и сказать об этом надо
      // до выгрузки: чертёж без масштаба меряют линейкой впустую. Рядом с этими
      // словами стоит и дверь к калибровке — сообщение без кнопки оставляло
      // человека ровно там же, где кнопка, похожая на сообщение (таск 133).
      if (!plan.denominator) parts.push(strings.gost.noScaleHint);
      scaleDoor.hidden = Boolean(plan.denominator) || !scheme || !scheme.imageId;
      if (plan.tooSmall) parts.push(strings.gost.tooSmall);
      if (exportByRooms()) parts.push(text("exportPanel.roomsPlan", { total: roomsPlan.total, rooms: roomsPlan.rooms }));
      hint.textContent = parts.join(" · ");
      return;
    }
    // Без листа по ГОСТ масштаб в штампе некуда писать — и дверь ни к чему.
    scaleDoor.hidden = true;
    const size = exportAreaSize(state, scheme);
    const line = exportSizeText(size.width, size.height, exportChoice.schemeScale);
    if (!exportByRooms()) {
      hint.textContent = line;
      return;
    }
    // Два десятка листов в высоком разрешении человек должен увидеть числом до
    // того, как нажмёт: счёт готов ещё до открытия окна и рисования не требует.
    const parts = [
      text("exportPanel.roomsPlan", { total: roomsPlan.total, rooms: roomsPlan.rooms }),
      line,
      exportToPdf() ? strings.exportPanel.roomsSinglePdf : strings.exportPanel.roomsSingle,
    ];
    if (roomsPlan.missing.length > 0) {
      parts.push(text("exportPanel.roomsMissing", { names: roomsPlan.missing.join(", ") }));
    }
    hint.textContent = parts.join(" · ");
  };

  const fileField = exportField(strings.exportPanel.file, exportFileSelect(refreshHint));
  fileField.title = strings.exportPanel.fileHint;

  const controls = uiEl("div", { class: "export__controls" }, [
    exportElectricalSheetControl(state.project,refreshHint),
    exportField(
      strings.exportPanel.area,
      exportSelect(
        [
          { value: "all", label: strings.exportPanel.areaAll },
          { value: "view", label: strings.exportPanel.areaView },
          // Не область, а состав архива: «Все схемы» положит и общие листы, и
          // по листу на помещение. Пункт стоит здесь, потому что заказчик
          // искал его здесь: «в раздел Что выгружаем добавь пункт».
          {
            value: "rooms",
            label: roomsPlan.rooms > 0 ? strings.exportPanel.areaRooms : strings.exportPanel.areaRoomsNone,
            disabled: roomsPlan.rooms === 0,
          },
          // Помещение режет лист по габаритам контура с полями. Комната без
          // контура на этой схеме остаётся в списке, но недоступна — и строка
          // говорит, почему: искать пропавший вариант хуже, чем прочесть причину.
          ...roomsInOrder(state.project).map((room) => {
            const has = Boolean(exportRoomArea(state.project, scheme, room.id));
            return {
              value: "room:" + room.id,
              label: has
                ? text("exportPanel.areaRoom", { name: room.name })
                : text("exportPanel.roomNoOutline", { name: room.name }),
              disabled: !has,
            };
          }),
        ],
        exportChoice.area,
        (value) => {
          exportChoice.area = value;
          refreshHint();
        },
      ),
    ),
    exportField(
      strings.exportPanel.scale,
      exportScaleSelect(exportChoice.schemeScale, (value) => {
        exportChoice.schemeScale = value;
        refreshHint();
      }),
    ),
    // Вид файла стоит рядом с множителем, а не среди отметок: это список, и
    // два списка подряд читаются как один вопрос «чем и в чём выгружаем».
    fileField,
    // Подложка и чертёж — первыми среди отметок (G204): это то, **на чём**
    // лист нарисован, а легенда, контуры и связи — то, что поверх. Названы они
    // теми же словами, что выключатели слоёв в «Размерах»: слой один, и второго
    // имени у него быть не должно.
    planCheck,
    drawingCheck,
    exportCheck(strings.exportPanel.withLegend, exportChoice.legend, (on) => {
      exportChoice.legend = on;
    }),
    exportCheck(strings.exportPanel.withRooms, exportChoice.outlines, (on) => {
      exportChoice.outlines = on;
    }),
    exportCheck(strings.exportPanel.withLinks, exportChoice.links, (on) => {
      exportChoice.links = on;
    }),
    monoToggle,
  ]);

  // Лист по ГОСТ — отдельной строкой под остальными отметками: это не ещё одна
  // галочка «с чем рисовать», а другой вид листа, и рядом с ним стоят формат и
  // кнопка в окно штампа.
  const formatField = exportField(strings.gost.format, exportFormatSelect(refreshHint));
  const gostCheck = exportCheck(strings.gost.sheet, exportChoice.gost, (on) => {
    exportChoice.gost = on;
    formatField.hidden = !on;
    refreshHint();
  });
  gostCheck.title = strings.gost.sheetHint;
  formatField.hidden = !exportChoice.gost;
  controls.append(
    gostCheck,
    formatField,
    propsButton(api, refreshHint),
  );

  const guard = async (run) => {
    try {
      await run();
    } catch (error) {
      notify(error && error.message ? error.message : strings.exportPanel.failed, "error");
    }
  };

  // `pdf` — не «другой лист», а другой конец одного и того же: лист считается
  // и рисуется тем же кодом, а дальше становится картинкой или страницей
  // документа. Печать зовёт это **всегда с картинкой**: печатается узел
  // страницы с PNG внутри, и страницы документа ей отдать нечем.
  const renderScheme = async (pdf) => {
    const { image, release } = await exportSchemeImage(state, scheme);
    // План может быть не загружен — метки тогда лягут на белый лист, и лучше
    // сказать об этом, чем отдать «пустую» на вид картинку молча. Снятая
    // отметка подложки об этом молчит: белый лист там и заказан.
    if (!image && exportChoice.plan !== false && scheme.imageId) {
      notify(strings.exportPanel.noImage, "info");
    }
    // Подпись, оттащенную далеко от метки, поля не догоняют: о таких говорим
    // до выгрузки — потерянное на бумаге обозначение молчать не должно.
    const { missed } = exportFittedOf(state, scheme);
    if (missed.length > 0) {
      notify(text("exportPanel.labelsOutside", { names: missed.slice(0, 5).join(", ") }), "error");
    }
    const common = {
      area: exportAreaOf(state, scheme),
      scale: exportChoice.schemeScale,
      legend: exportChoice.legend,
      outlines: exportChoice.outlines,
      links: exportChoice.links,
      mono: exportChoice.mono,
      filter: exportFilterOfSheet(state),
      drawing: exportChoice.drawing !== false,
      pdf: pdf === true,
    };
    try {
      if (!exportChoice.gost) return await schemePng(state.project, scheme, image, common);
      const plan = gostPlanOf();
      // О мелкоте говорим и здесь: подсказку в окне могли не прочесть, а лист
      // с нечитаемыми подписями уже уйдёт в файл.
      if (plan.tooSmall) notify(strings.gost.tooSmall, "error");
      return await gostSchemePng(getState().project, scheme, image, {
        ...common,
        layout: plan,
        format: exportChoice.gostFormat,
        building: exportRoomName(state.project, exportAreaRoomId()),
      });
    } finally {
      if (release) release();
    }
  };

  // Весь объект одним файлом: архивом картинок или документом. Обход листов,
  // их состав и нумерация «Лист N из M» общие (`allSchemesSheets` в
  // `exporter.js`) — иначе архив и документ разошлись бы содержимым.
  const allButton = uiButton(strings.exportPanel.allSchemes, {
    on: {
      click: () =>
        guard(async () => {
          const pdf = exportToPdf();
          const byRooms = exportByRooms();
          const plan = allSchemesPlan(state.project, { rooms: byRooms, filter: state.filter });
          // Два десятка листов рисуются заметно дольше одного, и молчащая
          // вкладка на этом месте выглядит как зависшая. Строка прогресса —
          // та же, что у упаковки файла проекта.
          const line = uiEl("p", { class: "modal__text", text: strings.exportPanel.busy });
          const busy = uiModal({
            title: pdf ? strings.exportPanel.busyTitlePdf : strings.exportPanel.busyTitle,
            body: line,
            actions: [],
            dismissable: false,
          });
          try {
            // Снятая подложка — это ещё и не читать из базы десяток
            // фотографий плана: рисовать их всё равно некуда.
            const images = new Map();
            for (const item of exportChoice.plan === false ? [] : schemesInOrder(state.project)) {
              if (!item.imageId || images.has(item.imageId)) continue;
              const blob = await getImage(item.imageId);
              if (blob) images.set(item.imageId, blob);
            }
            // Свежий объект — по той же причине, что и у одного листа: графы
            // штампа могли заполнить из-под этого окна.
            const options = {
              rooms: byRooms,
              gost: exportChoice.gost,
              format: exportChoice.gostFormat,
              scale: exportChoice.schemeScale,
              legend: exportChoice.legend,
              outlines: exportChoice.outlines,
              links: exportChoice.links,
              mono: exportChoice.mono,
              // Архив слушает те же две отметки, что и один лист (G204).
              // Прежде он не слушал ни одной: лист, скачанный кнопкой
              // «Скачать», уходил без подложки, а такой же лист внутри zip —
              // с подложкой, и расходились они молча.
              plan: exportChoice.plan !== false,
              drawing: exportChoice.drawing !== false,
              filter: documentationSheetFilter(getState().project,state.filter,exportChoice.sheetKind),
              onProgress: ({ done, total }) => {
                line.textContent = text("exportPanel.sheetsProgress", { done, total });
              },
            };
            const fresh = getState().project;
            const file = pdf ? await allSchemesPdf(fresh, images, options) : await allSchemesZip(fresh, images, options);
            const name = exportFileName(state.project, strings.exportPanel.schemesSuffix, pdf ? "pdf" : "zip");
            exportDownload(file, name);
            notify(
              byRooms
                ? text(pdf ? "exportPanel.sheetsDonePdf" : "exportPanel.sheetsDone", {
                    total: plan.total,
                    rooms: plan.rooms,
                  })
                : text(pdf ? "exportPanel.schemesDonePdf" : "exportPanel.schemesDone", { count: plan.schemes }),
              "success",
            );
            // Комната без контура листа не получила — сказать об этом надо
            // после выгрузки тоже: подсказку в окне могли и не читать.
            if (byRooms && plan.missing.length > 0) {
              notify(text("exportPanel.roomsMissing", { names: plan.missing.join(", ") }), "info");
            }
          } finally {
            busy.close();
          }
        }),
    },
  });

  const downloadButton = uiButton(strings.exportPanel.download, {
    class: "ui-btn ui-btn--accent",
    on: {
      click: () =>
        guard(async () => {
          const room = exportRoomName(state.project, exportAreaRoomId());
          const part = room ? scheme.name + " — " + room : scheme.name;
          if (!exportToPdf()) {
            const name = exportFileName(state.project, part, "png");
            exportDownload(await renderScheme(false), name);
            notify(text("exportPanel.saved", { name }), "success");
            return;
          }
          const name = exportFileName(state.project, part, "pdf");
          exportDownload(exportPdf([await renderScheme(true)], { title: exportSchemeTitle(state, scheme) }), name);
          notify(text("exportPanel.saved", { name }), "success");
        }),
    },
  });

  syncLabels = () => {
    const pdf = exportToPdf();
    allButton.textContent = pdf ? strings.exportPanel.allSchemesPdf : strings.exportPanel.allSchemes;
    downloadButton.textContent = pdf ? strings.exportPanel.downloadPdf : strings.exportPanel.download;
  };

  const actions = [
    allButton,
    uiButton(strings.exportPanel.print, {
      on: {
        click: () =>
          guard(async () => {
            // Печать всегда идёт картинкой: печатается узел страницы с PNG
            // внутри, и вид файла её не касается — браузер печатает страницу,
            // а не выгруженный документ.
            const blob = await renderScheme(false);
            // У листа по ГОСТ заголовка над картинкой нет: всё, что нужно,
            // написано в основной надписи, а строка сверху съела бы поле.
            if (exportChoice.gost) await gostPrintSheets([blob]);
            else await printView("scheme", { blob, title: exportSchemeTitle(state, scheme) });
          }),
      },
    }),
    downloadButton,
  ];

  const modal = uiModal({
    title: strings.exportPanel.schemeDialog,
    body: uiEl("div", { class: "export__body" }, [controls, monoNote, hint, scaleDoor]),
    actions: [uiButton(strings.dialog.close, { on: { click: () => modal.close() } }), ...actions],
    primary: actions[actions.length - 1],
  });
  refreshHint();
}

// ——— диалог развёрток —————————————————————————————————————————————————
//
// Лист на помещение (таск 130, требование G180). Что на лист попадает и в
// каком порядке — решает `model.elevationPlan` обходом контура; здесь только
// выбор комнаты, формата и вида файла.
//
// Окно **третье**, а не отметка в окне схемы: у схемы на листе план с метками,
// у развёрток — ряд чертежей, и общего у них ровно столько, сколько между
// таблицей и схемой. Новый вид выгрузки стоит рядом с прежними и ничего не
// заменяет (G68).

// Что предложить в списке: комнаты со стенами на этой схеме плюс, если есть,
// стены вне контуров. Комната без стен в список не попадает вовсе — пустых
// листов не бывает.
function exportElevationGroups(project, schemeId) {
  if (!project || !schemeId) return [];
  const plan = elevationPlan(project, schemeId);
  const groups = plan.rooms.map((room) => ({ value: room.roomId, label: room.name, sides: room.sides }));
  if (plan.loose.length > 0) {
    groups.push({ value: "loose", label: strings.elevationSheet.loose, sides: plan.loose });
  }
  return groups;
}

function exportElevationDialog(api) {
  const { getState, notify } = api;
  const state = getState();
  const scheme = findScheme(state.project, state.schemeId);
  const groups = exportElevationGroups(state.project, state.schemeId);
  if (groups.length === 0) {
    notify(strings.elevationSheet.noWalls, "info");
    return;
  }
  // Комната, выбранная на прошлом объекте или на другой схеме, могла исчезнуть
  // — тогда берётся первая, а не пустой выбор.
  if (!groups.some((group) => group.value === exportChoice.elevationRoom)) {
    exportChoice.elevationRoom = groups[0].value;
  }
  const chosen = () => groups.find((group) => group.value === exportChoice.elevationRoom) || groups[0];
  const hint = uiEl("p", { class: "export__hint" });
  // Правило «сколько развёрток на листе» стоит в самом окне: по нему человек и
  // решает, поднимать ли формат, а искать это в отчёте он не станет.
  const rule = uiEl("p", { class: "export__hint" });
  const monoNote = uiEl("p", { class: "export__hint export__hint--warn" });

  // Объект берётся свежим: окно «Данные для штампа» правит его из-под этого же
  // диалога (та же причина, что у диалога схемы).
  const elevationsOf = () => {
    const project=getState().project;
    const userFilter={...getState().filter,roomId:chosen().value==="loose"?null:chosen().value};
    const visible=new Set(visibleMarks(project,scheme,userFilter).map(m=>m.id));
    const filter=documentationSheetFilter(project,{markIds:visible},exportChoice.sheetKind);
    return wallElevations(project,chosen().sides).map(e=>({...e,marks:e.marks.filter(m=>!filter.markIds||filter.markIds.has(m.id))}));
  };
  const layoutOf = (elevations) => elevationSheet(elevations, { format: exportChoice.gostFormat });

  let syncLabels = () => {};

  const refreshHint = () => {
    syncLabels();
    const groups2 = exportChoice.mono ? monoSameShapes(state.project, scheme, state.filter) : [];
    monoNote.textContent = monoSameText(groups2);
    monoNote.hidden = groups2.length === 0;
    const layout = layoutOf(elevationsOf());
    const parts = [
      elevationSizeText(layout, { scale: exportChoice.schemeScale, gost: exportChoice.gost }),
      layout.scaleText,
      layout.pages.length === 1
        ? text("elevationSheet.sheetsOne", { per: layout.pages[0].to - layout.pages[0].from })
        : text("elevationSheet.sheets", { count: layout.pages.length, per: layout.perSheet }),
    ];
    if (layout.tooSmall) parts.push(strings.elevationSheet.tooSmall);
    hint.textContent = parts.join(" · ");
    rule.textContent =
      (chosen().value === "loose" ? strings.elevationSheet.looseHint : strings.elevationSheet.order) +
      " " +
      strings.elevationSheet.rule;
  };

  const fileField = exportField(strings.exportPanel.file, exportFileSelect(refreshHint));
  fileField.title = strings.exportPanel.fileHint;
  const formatField = exportField(strings.gost.format, exportFormatSelect(refreshHint));
  const gostCheck = exportCheck(strings.gost.sheet, exportChoice.gost, (on) => {
    exportChoice.gost = on;
    refreshHint();
  });
  gostCheck.title = strings.gost.sheetHint;
  const monoToggle = exportCheck(strings.mono.sheet, exportChoice.mono, (on) => {
    exportChoice.mono = on;
    refreshHint();
  });
  monoToggle.title = strings.mono.sheetHint;

  const controls = uiEl("div", { class: "export__controls" }, [
    exportElectricalSheetControl(state.project,refreshHint),
    exportField(
      strings.elevationSheet.room,
      exportSelect(
        groups.map((group) => ({ value: String(group.value), label: group.label })),
        String(chosen().value),
        (value) => {
          exportChoice.elevationRoom = value;
          refreshHint();
        },
      ),
    ),
    exportField(
      strings.exportPanel.scale,
      exportScaleSelect(exportChoice.schemeScale, (value) => {
        exportChoice.schemeScale = value;
        refreshHint();
      }),
    ),
    fileField,
    // Формат листа нужен и картинке: без рамки выгружается то же поле того же
    // формата, и число развёрток на листе у них одно.
    formatField,
    gostCheck,
    monoToggle,
  ]);

  const guard = async (run) => {
    try {
      await run();
    } catch (error) {
      notify(error && error.message ? error.message : strings.exportPanel.failed, "error");
    }
  };

  const roomName = () => (chosen().value === "loose" ? strings.elevationSheet.loose : chosen().label);
  const titleOf = () =>
    [state.project.name, scheme ? scheme.name : "", roomName(), strings.elevationSheet.drawing]
      .filter(Boolean)
      .join(" · ");
  // В имени файла — короткое слово, а не полное название чертежа: имя режется
  // по шестидесятому знаку, и «Развёртки стен» у комнаты с длинным именем до
  // него не доживало.
  const partOf = () => [scheme ? scheme.name : "", roomName(), strings.elevationSheet.button].filter(Boolean).join(" — ");

  const render = async (pdf) => {
    const elevations = elevationsOf();
    const layout = layoutOf(elevations);
    // О мелкоте говорим и здесь: подсказку в окне могли не прочесть, а лист с
    // нечитаемым чертежом уже уйдёт в файл.
    if (layout.tooSmall) notify(strings.elevationSheet.tooSmall, "error");
    return elevationSheets(getState().project, elevations, {
      layout,
      gost: exportChoice.gost,
      format: exportChoice.gostFormat,
      scale: exportChoice.schemeScale,
      mono: exportChoice.mono,
      // Изображения объектов — то же правило, что у слоёв чертежа (таск 127):
      // отметка с экрана уходит и в выгрузку, лист показывает проверенное.
      views: getState().elevationViews !== false,
      // Нижняя граница масштаба мелких вещей (таск 179, D42) — та же отметка с
      // того же экрана.
      grow: getState().elevationGrow === true,
      building: roomName(),
      drawing: [scheme ? scheme.name : "", strings.elevationSheet.drawing].filter(Boolean).join(" · "),
      pdf: pdf === true,
    });
  };

  const downloadButton = uiButton(strings.exportPanel.download, {
    class: "ui-btn ui-btn--accent",
    on: {
      click: () =>
        guard(async () => {
          if (exportToPdf()) {
            const pages = await render(true);
            const name = exportFileName(state.project, partOf(), "pdf");
            exportDownload(exportPdf(pages, { title: titleOf() }), name);
            notify(text("exportPanel.saved", { name }), "success");
            return;
          }
          const sheets = await render(false);
          // Несколько листов — это несколько файлов, и класть их в папку
          // загрузок по одному нельзя: браузер второй и третий скачивает молча
          // или не скачивает вовсе. Поэтому архив (как у таблицы по ГОСТ).
          const name = exportFileName(state.project, partOf(), sheets.length > 1 ? "zip" : "png");
          exportDownload(
            sheets.length > 1 ? await gostSheetsZip(sheets, exportFileName(state.project, partOf(), "png")) : sheets[0],
            name,
          );
          notify(text("exportPanel.saved", { name }), "success");
        }),
    },
  });

  syncLabels = () => {
    const pdf = exportToPdf();
    downloadButton.textContent = pdf ? strings.exportPanel.downloadPdf : strings.exportPanel.download;
  };

  const actions = [
    propsButton(api, refreshHint),
    uiButton(strings.exportPanel.print, {
      on: {
        click: () =>
          guard(async () => {
            // Печать всегда картинкой и по листу на страницу: на развёртке всё
            // нужное уже написано подписью и штампом, а заголовок над картинкой
            // съел бы поле чертежа.
            const sheets = await render(false);
            await gostPrintSheets(sheets);
          }),
      },
    }),
    downloadButton,
  ];

  const modal = uiModal({
    title: strings.elevationSheet.title,
    body: uiEl("div", { class: "export__body" }, [controls, monoNote, hint, rule]),
    actions: [uiButton(strings.dialog.close, { on: { click: () => modal.close() } }), ...actions],
    primary: actions[actions.length - 1],
  });
  refreshHint();
}

// ——— панель ———————————————————————————————————————————————————————————
//
// Три выгрузки стоят **под одним значком принтера** (таск 163, G242). Слова
// заказчика: «в верхней шапке кнопки Таблица, схема, развёртки спрячь в меню
// по иконке-кнопке с принтером».
//
// **Меню одно на все раскладки**, не только на узкие, и это решение:
//
//   — заказчик говорил про шапку, а телефон назвал мерой («тогда на смартфоне
//     вся верхняя панель должна уместиться в 1 строку»), а не границей правки:
//     двое разных шапок — это две разных привычки у одного человека, который
//     за столом работает на большом экране, а на объекте смотрит с телефона;
//   — ни один из трёх пунктов не делает ничего сам: все три открывают окно с
//     выбором разбивки, области, множителя и листа. Лишнее нажатие перед
//     окном, в котором всё равно будет пять, стоит дешевле двух расположений;
//   — три слова в шапке занимали 263 точки из 360 на телефоне — ровно то
//     место, из-за которого шапка расходилась на четыре строки.
//
// Погасший пункт остаётся погасшим **с причиной** — и в подсказке, и строкой
// под именем: в меню для неё есть место, которого у кнопки в шапке не было.

/**
 * Пункты меню выгрузок: что открывается и почему пункт погас.
 *
 * Чистая и вынесена наружу нарочно. Причина гашения — единственное, что
 * человек узнаёт о пустой выгрузке, и разойдись она с самой выгрузкой (кнопка
 * жива, а окно пустое, или наоборот), — поймать это глазами труднее всего.
 *
 * `reason` пустой означает «пункт жив»; `hint` — подсказка живого пункта.
 */
export function exportLinkAvailability(state) {
  const project = state && state.project ? state.project : null;
  return !project ? strings.exportPanel.linkNoProject : !brotliReachable() ? strings.exportPanel.linkNoCodec : null;
}

function hasRoutingOutput(project) {
  return Boolean(project?.equipmentBoards?.length || project?.equipmentUnits?.some(unit=>unit.electrical) || project?.routingNodes?.some(node=>node.position) || project?.routingLines?.length || project?.routingCables?.length || project?.routingLedSections?.length);
}

export function exportRoutingDialog(api, selected = null, onClose = null) {
  const state=api.getState(), words=strings.routingOutput;
  let project=selected?.project || state.project;
  if(!project || !appAllows("viewRouting",state))return;
  const schemes=schemesInOrder(project);
  const choices=schemes.map(scheme=>{
    const input=uiEl("input",{attrs:{type:"checkbox",checked:"checked"}});
    return {scheme,input,label:uiEl("label",{class:"ui-check"},[input,uiEl("span",{text:scheme.name})])};
  });
  const status=uiEl("p",{class:"modal__text",attrs:{role:"status"}});
  const snapshotLabel=uiEl("p",{class:"modal__text"});
  const csvKind=uiEl("select",{class:"ui-select",attrs:{"data-routing-csv-kind":""}});
  const floors=uiEl("fieldset",{},[uiEl("legend",{text:words.pickFloors}),...choices.map(choice=>choice.label)]);
  // План по выбранным системам: журнал и ведомости остаются по всем кабелям.
  const systemChoices=ROUTING_SYSTEMS.map(key=>{
    const input=uiEl("input",{attrs:{type:"checkbox",checked:"checked","data-routing-system-choice":key}});
    return {key,input,label:uiEl("label",{class:"ui-check"},[input,uiEl("span",{text:strings.routing.systems[key]})])};
  });
  const systems=uiEl("fieldset",{},[uiEl("legend",{text:words.pickSystems}),...systemChoices.map(choice=>choice.label)]);
  const pdfKind=uiEl("select",{class:"ui-select",attrs:{"data-routing-pdf-kind":""}});
  const pdfCount=uiEl("strong",{attrs:{"data-routing-pdf-pages":"","aria-live":"polite"}});
  const pdfHint=uiEl("p",{class:"modal__hint"});
  const body=uiEl("div",{class:"routing-output-dialog"},[
    uiField(words.pdfChoice,pdfKind),pdfCount,pdfHint,floors,systems,uiField(words.csvKind,csvKind),snapshotLabel,status,
  ]);
  let pdfMode="brief";
  let pdfPages=[];
  let snapshot=null;
  let snapshotToken=0;
  let pendingToken=null;
  let preparing=false;
  let closed=false;
  let failure="";
  function showPdfPages() {
    pdfPages=[];
    pdfCount.textContent=pdfHint.textContent="";
    if (snapshot) {
      try {
        pdfPages=routingPdfPages(snapshot.project,snapshot.sheets,pdfMode);
        pdfCount.textContent=text("routingOutput.pdfPages",{count:pdfPages.length});
        pdfHint.textContent=pdfMode==="brief" ? words.pdfBriefHint : pdfPages.length>100 ? words.pdfLarge : "";
      } catch (error) {
        pdfHint.textContent=text("routingOutput.failed",{message:String(error?.message || error)});
      }
    }
    pdf.disabled=preparing || !pdfPages.length;
  }
  pdfKind.addEventListener("change",()=>{
    pdfMode=pdfKind.value;
    status.textContent="";
    showPdfPages();
  });
  function snapshotReady() {
    const choices=snapshot ? routingPdfChoices(snapshot.sheets) : [];
    if (snapshot && !choices.some(choice=>choice.id===pdfMode)) pdfMode="brief";
    pdfKind.replaceChildren(...choices.map(choice=>uiEl("option",{value:choice.id,text:choice.label})));
    pdfKind.value=pdfMode;
    pdfKind.disabled=preparing||!choices.length;
    showPdfPages();
    const kind=csvKind.value, tables=snapshot?.tables.filter(table=>table.rows.length)||[];
    csvKind.replaceChildren(...tables.map(table=>uiEl("option",{value:table.kind,text:table.title})));
    if(tables.some(table=>table.kind===kind))csvKind.value=kind;
    csv.disabled=preparing||!tables.length;csvKind.disabled=csv.disabled;
    snapshotLabel.textContent=snapshot?words.snapshot+" · "+routingOutputDateTime(snapshot.createdAt)+" · "+strings.routingOutput.states[snapshot.view.checks.electrical.outputState]:"";
  }
  function invalidateSnapshot() {
    ++snapshotToken;
    if (pendingToken != null) routingSnapshotCancel(pendingToken);
    pendingToken=null;
    body.setAttribute("aria-busy","false");
  }
  function selectSnapshot() {
    invalidateSnapshot();
    const token=snapshotToken;
    snapshot=null;
    const schemeIds=choices.filter(choice=>choice.input.checked).map(choice=>choice.scheme.id);
    const chosenSystems=systemChoices.filter(choice=>choice.input.checked).map(choice=>choice.key);
    if (!schemeIds.length || !chosenSystems.length) {
      status.textContent = !schemeIds.length ? words.selectFloor : words.selectSystem;
      snapshotReady();
      return;
    }
    const systemsOption=chosenSystems.length<ROUTING_SYSTEMS.length?{systems:chosenSystems}:{};
    if(selected && schemeIds.length===schemes.length){
      try {
        const sheets=buildRoutingSheets(selected.view,null,{schemes,schemeIds,madeAt:new Date(selected.createdAt).toLocaleDateString("ru-RU"),revision:selected.revision,outputTables:selected.tables,...systemsOption});
        snapshot={...selected,sheets};
        failure=status.textContent="";
      } catch(error) {
        failure=status.textContent=text("routingOutput.failed",{message:String(error?.message || error)});
      }
      snapshotReady();return;
    }
    const reports=selected?.reports || routingWorkspaceChecks.reports(project);
    const options={reports,schemes,schemeIds,readonly:!appAllows("checkRouting",state),...systemsOption};
    snapshotReady();
    body.setAttribute("aria-busy","true");
    status.textContent=[failure,strings.routingCalculation.loading].filter(Boolean).join(" ");
    let done=false;
    const request=routingSnapshotRequest(project,options,result=>{
      done=true;
      if(token!==snapshotToken)return;
      pendingToken=null;
      body.setAttribute("aria-busy","false");
      snapshot=result.snapshot || null;
      if (result.error) failure=text("routingOutput.failed",{message:result.error});
      if (snapshot) failure="";
      status.textContent=failure || (result.cancelled ? words.cancelled : "");
      snapshotReady();
    },"",routingLocalFallback);
    if(!done)pendingToken=request;
  }
  const csv=uiButton(words.downloadCsv,{attrs:{"data-routing-export-csv":""},on:{click:()=>{
    const table=snapshot?.tables.find(item=>item.kind===csvKind.value);
    if(!table?.rows.length){status.textContent=words.noRows;return;}
    try {
      exportText(routingOutputCsv(table),exportFileName(snapshot.project,table.title,"csv"),"text/csv;charset=utf-8");
      status.textContent=words.handedOff;
    }catch(error){status.textContent=text("routingOutput.failed",{message:String(error?.message || error)});}
  }}});
  const pdf=uiButton(words.download,{class:"ui-btn ui-btn--accent",attrs:{"data-routing-export-pdf":""},on:{click:async()=>{
    if (preparing || !pdfPages.length || !snapshot) return;
    const issued=snapshot, pages=pdfPages, images=new Map();
    const section=routingPdfChoices(issued.sheets).find(choice=>choice.id===pdfMode);
    preparing=true;
    floors.disabled=systems.disabled=csv.disabled=csvKind.disabled=pdfKind.disabled=pdf.disabled=true;
    status.textContent=words.preparing;
    try {
      for (const sheet of pages.filter(sheet=>sheet.kind==="plan")) {
        if (closed || snapshot!==issued) return;
        const scheme=schemes.find(item=>item.id===sheet.floor.schemeId);
        if (!scheme?.imageId || images.has(scheme.id)) continue;
        const blob=await getImage(scheme.imageId);
        if(!blob)throw new Error(words.missingPlanImage);
        images.set(scheme.id,await decodePlanImage(blob));
      }
      const file=await exportRoutingPdf(issued.project,issued.sheets,{images,pages,progress(page,count){
        if (closed || snapshot!==issued) return false;
        pdfCount.textContent=text("routingOutput.pdfProgress",{page,count});
        return true;
      }});
      if (!file || closed || snapshot!==issued) return;
      exportDownload(file,exportFileName(issued.project,section?.label || words.suffix,"pdf"));
      if (snapshot===issued) status.textContent=words.handedOff;
    } catch (error) {
      if (snapshot===issued) status.textContent=text("routingOutput.failed",{message:String(error?.message || error)});
    } finally {
      for (const image of images.values()) releasePlanImage(image);
      preparing=false;
      floors.disabled=systems.disabled=false;
      if (!closed) snapshotReady();
    }
  }}});
  const unsubscribe = routingWorkspaceChecks.subscribe(changed => {
    if (changed !== state.project) return;
    selected=null;
    project=changed;
    selectSnapshot();
  });
  function closeOutput() {
    if (closed) return;
    closed=true;
    unsubscribe();
    invalidateSnapshot();
    modal.close();
    onClose?.();
  }
  const closeButton=uiButton(strings.dialog.close,{attrs:{"data-routing-output-close":""},on:{click:closeOutput}});
  const modal=uiModal({title:words.title,body,actions:[csv,pdf,closeButton],primary:pdf,onCancel:closeOutput});
  modal.card.classList.add("routing-calculation-modal");
  const head=uiEl("div",{class:"routing-calculation-head"});
  head.append(modal.card.querySelector(".modal__title"),closeButton);modal.card.prepend(head);
  Object.assign(modal.card.style,{width:"min(600px, 94vw)",maxWidth:"94vw"});
  modal.card.setAttribute("role","dialog");modal.card.setAttribute("aria-modal","true");modal.card.setAttribute("aria-label",words.title);
  modal.card.addEventListener("keydown",event=>{
    if(event.key==="Enter" && event.target.matches("button,select,input")) event.stopPropagation();
    if(event.key!=="Tab")return;
    const controls=[...modal.card.querySelectorAll("button,input,select")].filter(control=>!control.matches(":disabled"));
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first||!event.shiftKey&&document.activeElement===last){
      event.preventDefault();(event.shiftKey?last:first)?.focus();
    }
  });
  floors.addEventListener("change",selectSnapshot);
  systems.addEventListener("change",selectSnapshot);
  selectSnapshot();
}

export function exportMenuItems(state) {
  const project = state && state.project ? state.project : null;
  const marks = project ? project.marks.length : 0;
  const scheme = project && state.schemeId ? findScheme(project, state.schemeId) : null;
  // Развёрткам метки не нужны: пустая стена с проёмами это тоже чертёж для
  // монтажника. Нужны стены — и только они.
  const walls = project && scheme ? exportElevationGroups(project, scheme.id).length : 0;
  return [
    {
      id: "table",
      label: strings.exportPanel.tableTitle,
      hint: strings.exportPanel.tableDialog,
      reason: marks === 0 ? strings.exportPanel.noMarks : null,
    },
    {
      id: "scheme",
      label: strings.exportPanel.schemeTitle,
      hint: strings.exportPanel.schemeDialog,
      reason: !scheme ? strings.exportPanel.noScheme : marks === 0 ? strings.exportPanel.noMarks : null,
    },
    {
      id: "elevation",
      label: strings.elevationSheet.button,
      hint: strings.elevationSheet.dialog,
      reason: walls === 0 ? strings.elevationSheet.noWalls : null,
    },
    ...(hasRoutingOutput(project) ? [{id:"routing",label:strings.routingOutput.title,hint:strings.routingOutput.hint,
      reason:project.schemes.length ? null : strings.routingOutput.empty}] : []),
    {
      id: "link",
      label: strings.exportPanel.link,
      hint: strings.exportPanel.linkHint,
      // Ссылка собирает объект целиком: меток, схемы и стен ей не нужно.
      reason: exportLinkAvailability(state),
    },
  ];
}

// ——— «Ссылкой» (таск 04 просмотра; G09, G16) ———————————————————————————

/** Страница просмотра рядом со страницей «Разметки». */
export const EXPORT_LINK_PAGE = "view.html";
/** Длиннее — в сообщение мессенджера не влезает (строка окна говорит об этом прямо). */
export const EXPORT_LINK_MESSENGER_MAX = 4000;

export function exportLinkLong(chars) {
  return chars > EXPORT_LINK_MESSENGER_MAX;
}

/**
 * Собрать ссылку: `{url, chars, stats}`; `chars` — знаки нагрузки (то, что
 * называет окно). `options`: `{compress, index, base, madeAt}`; `index` — реестр
 * библиотеки сценариев. В поток уходят только узнанные исходники с их точными ссылками.
 */
export async function exportLinkBuild(project, options = {}) {
  const index = options.index instanceof Map ? options.index : new Map();
  const libraryIndex = [];
  for (const {source} of project.scenarios || []) {
    const ref = scenarioLibRefOf(source,index);
    if (ref) libraryIndex.push({...ref,source});
  }
  const payload = {
    libraryIndex, madeAt:options.madeAt, includeRouting:options.includeRouting,
    includeEquipment:options.includeEquipment, reports:options.includeRouting ? options.reports : undefined,
  };
  const packed = options.task
    ? await options.task.pack(project, payload, routingLocalFallback)
    : await viewLinkPack(project, {...payload, compress:options.compress});
  if (!packed) return null;
  return {
    url: String(options.base || EXPORT_LINK_PAGE) + "#" + VIEW_LINK_PARAM + "=" + packed.text,
    chars: packed.stats.chars,
    stats: packed.stats,
  };
}

function exportLinkBase() {
  // Строкой, а не `new URL(…)`: проверка сборки принимает такой вызов за ссылку на файл.
  return location.href.replace(/[#?].*$/, "").replace(/[^/]*$/, "") + EXPORT_LINK_PAGE;
}

export function exportLinkDialog(api) {
  const project = api.getState().project;
  if (!project) return;
  const include = uiEl("input",{attrs:{type:"checkbox"}});
  const contents = uiEl("div");
  const option = uiEl("label",{class:"ui-check"},[include,uiEl("span",{text:strings.routingOutput.includeRouting})]);
  option.hidden=!hasRoutingOutput(project);
  const includeEquipment=uiEl("input",{type:"checkbox"});
  const equipmentOption=uiEl("label",{class:"ui-check"},[includeEquipment,uiEl("span",{text:strings.equipmentProject.includeEquipment})]);
  equipmentOption.hidden=!(project.equipmentUnits?.length||project.equipmentFunctions?.length||project.equipmentKits?.length||project.equipmentSelections?.length||project.placements?.length);
  const body = uiEl("div", { class: "export__link" }, [option,equipmentOption,contents]);
  const task = routingLinkTask();
  let generation=0;
  function closeLink() {
    generation++;
    task.cancel();
    modal.close();
  }
  const modal = uiModal({
    title: strings.exportPanel.linkDialog, onCancel: closeLink,
    body,
    actions: [uiButton(strings.dialog.close, { class: "ui-btn", on: { click: closeLink } })],
  });
  const library = scenarioLibIndex().catch(()=>new Map());
  async function renderLink() {
    const requested=++generation;
    const includeRouting=include.checked;
    contents.replaceChildren(uiEl("p",{class:"modal__text",text:strings.exportPanel.linkBusy}));
    try {
      const index=await library;
      if (requested!==generation) return;
      const reports=includeRouting ? routingWorkspaceChecks.reports(project) : undefined;
      const built = await exportLinkBuild(project, {task, index, base: exportLinkBase(), includeRouting,includeEquipment:includeEquipment.checked,reports});
      if (requested!==generation) return;
      if (!built) { contents.textContent=strings.exportPanel.linkCancelled; return; }
      const field = uiEl("textarea", { class: "export__linkText", attrs: { readonly: "readonly", rows: "4" } });
      field.value = built.url;
      const copy = uiButton(strings.exportPanel.linkCopy, {
        class: "ui-btn ui-btn--accent",
        on: {
          click: async () => {
            try {
              await navigator.clipboard.writeText(built.url);
              api.notify(strings.exportPanel.linkCopied, "success");
            } catch (error) {
              field.focus();
              field.select();
              api.notify(strings.exportPanel.linkCopyFailed, "error");
            }
          },
        },
      });
      const openTab = uiButton(strings.exportPanel.linkOpen, {
        class: "ui-btn",
        on: { click: () => window.open(built.url, "_blank", "noopener") },
      });
      const lines = [
        uiEl("p", { class: "modal__text", text: text("exportPanel.linkLength", { chars: built.chars }) }),
        uiEl("p", {
          class: "modal__text",
          text: text("exportPanel.linkScenarios", { linked: built.stats.scenarios.linked, inlined: built.stats.scenarios.inlined }),
        }),
        uiEl("p", { class: "modal__text", text: strings.exportPanel.linkSkipped }),
      ];
      if (exportLinkLong(built.chars)) lines.push(uiEl("p", { class: "modal__text export__linkLong", text: strings.exportPanel.linkLong }));
      if(includeEquipment.checked)lines.push(uiEl("p",{class:"modal__text",text:strings.equipmentProject.equipmentIncluded}));
      if (includeRouting) lines.push(uiEl("p",{class:"modal__text",text:strings.routingOutput.routingIncluded}));
      contents.replaceChildren(...lines, field, uiEl("div", { class: "modal__actions" }, [copy, openTab]));
    } catch (error) {
      if (requested!==generation) return;
      contents.replaceChildren(
        uiEl("p", { class: "modal__text", text: text("exportPanel.linkFailed", { message: String((error && error.message) || error) }) }),
      );
    }
  }
  include.addEventListener("change",renderLink);
  includeEquipment.addEventListener("change",renderLink);
  renderLink();
}

function mountExportPanel(host, api) {
  const { getState, subscribe } = api;
  let open = false;

  const openers = {
    table: () => exportTableDialog(api),
    scheme: () => exportSchemeDialog(api),
    elevation: () => exportElevationDialog(api),
    link: () => exportLinkDialog(api),
    routing: () => exportRoutingDialog(api),
  };

  const toggle = uiIconLabelButton("printer", strings.workflowUi.documentation, {
    class: "ui-btn export__menu",
    title: strings.exportPanel.menuHint,
    on: { click: () => setOpen(!open) },
  });
  toggle.setAttribute("aria-expanded", "false");
  const drop = uiEl("div", { class: "export__drop", attrs: { role: "menu" } });
  drop.hidden = true;
  host.replaceChildren(uiEl("div", { class: "export" }, [toggle, drop]));

  function setOpen(value) {
    open = Boolean(value);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    toggle.setAttribute("aria-label", open ? strings.exportPanel.menuClose : strings.workflowUi.documentation);
    drop.hidden = !open;
    if (!open) {
      drop.replaceChildren();
      drop.style.right = "";
      return;
    }
    renderDrop();
    place();
  }

  /**
   * Меню растёт влево от своей кнопки, а кнопка стоит в правой половине шапки —
   * на телефоне список левым краем уезжал за экран. Край считается по живому:
   * ширина списка задана стилями, а место под него зависит от того, сколько в
   * шапке кнопок и как широк список объектов, — в стилях этого не знает никто.
   */
  function place() {
    drop.style.right = "";
    if (!drop.getBoundingClientRect) return;
    const box = drop.getBoundingClientRect();
    if (box.left >= 8) return;
    // Отрицательный отступ справа сдвигает список вправо ровно настолько,
    // чтобы его левый край встал у края экрана.
    drop.style.right = Math.round(box.left - 8) + "px";
  }

  function pick(item) {
    if (item.reason) return;
    // Меню закрывается до окна, а не после: иначе оно осталось бы раскрытым
    // под диалогом и ждало второго закрытия.
    setOpen(false);
    openers[item.id]();
  }

  function renderDrop() {
    const state = getState();
    // Таблица меток — своё умение (`tables`), и спрашивает его панель, а не
    // сам пункт: `exportMenuItems` чистая и о роде страницы не знает.
    drop.replaceChildren(
      ...exportMenuItems(state)
        .filter((item) => item.id !== "link" && (item.id !== "table" || appAllows("tables", state)))
        .map((item) => {
          const row = uiButton(item.label, {
            class: "ui-btn export__item",
            title: item.reason || item.hint,
            attrs: { role: "menuitem" },
            on: { click: () => pick(item) },
          });
          row.disabled = Boolean(item.reason);
          if (item.reason) {
            row.textContent = "";
            row.append(
              uiEl("span", { class: "export__itemName", text: item.label }),
              uiEl("span", { class: "export__itemWhy", text: item.reason }),
            );
          }
          return row;
        }),
    );
  }

  // Кнопка живёт по умению `exportFiles`: страница, где выгрузок нет, значка
  // принтера не показывает — пустое меню хуже отсутствующего.
  function syncShown() {
    const shown = appAllows("exportFiles", getState());
    toggle.hidden = !shown;
    if (!shown && open) setOpen(false);
  }

  // Состояние меню живёт в сеансе (G68) и в объект не попадает ничем: раскрыто
  // оно или нет, знает только эта панель, и при перерисовке меню закрывается.
  subscribe(() => {
    syncShown();
    if (open) renderDrop();
  });
  syncShown();

  // Закрывается тем же, чем открывается: повторным нажатием, нажатием мимо и
  // Escape — ровно как список предупреждений рядом. Диалогом панель не
  // становится: пока меню закрыто, клавиатура остаётся у холста.
  document.addEventListener("pointerdown", (event) => {
    if (!open || host.contains(event.target)) return;
    setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (!open || event.key !== "Escape") return;
    if (uiDialogDepth() > 0) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  });
}

registerPanel(PANEL_IDS.headerActions, mountExportPanel);
