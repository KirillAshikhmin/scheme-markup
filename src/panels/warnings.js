import { validateRouting } from "../routing/checks.js";
import { routingElectricalOverview, routingIssueTarget, routingIssueEvidenceScheme, routingIssueGroups, routingIssuePairLabel } from "../routing/presentation.js";
// Предупреждения объекта: всё, что нашёл `model.validate`, одним списком со
// счётчиком в шапке.
//
// До этого таска `validate` считался и выбрасывался: повторы номеров,
// потерянные связи и типы со смешанными метками никто не видел. Панель их
// показывает и приводит к виновнику на плане — но не правит: решение за
// пользователем, и «починить всё» здесь нет и не будет.
//
// Строку можно закрыть крестиком «так и задумано»: повтор номера бывает
// приёмом, и программа обязана запомнить ответ. Запоминает его модель —
// `acceptProblem` кладёт запись в сам объект, а не в настройки браузера, —
// панель только показывает крестик и строку «Принято: N», из которой принятое
// возвращается в работу.
//
// Здесь же живут вопросы о виде типа, которые до этого задавало модальное
// окно при открытии объекта (таск 46). На слабо размеченном объекте это была
// простыня на полтора десятка строк поверх плана; строкой панели тот же вопрос
// ждёт, пока до него дойдут руки. Отметка «разобрано» как была в объекте
// (`type.kindGuessed`), так и осталась: она уезжает вместе с файлом.
import { appAllows, PANEL_IDS, registerPanel, reportAppError, setScreen } from "../app.js";
import {
  acceptProblem,
  acceptedProblems,
  applyTypeViewOffers,
  closeTypeKindReview,
  findGroup,
  findLogicBinding,
  findMark,
  findOutline,
  findPlacement,
  findRoom,
  findScenario,
  findScheme,
  schemeAnchorOriginMm,
  findSchemeObject,effectiveObjectGeometry,planMmToFraction,
  findType,
  problemAccepted,
  markPlaceHolder,
  markIsComment,
  typeKindOf,
  typeKindReview,
  typeViewReview,
  unacceptProblem,
  updateType,
  validate,
} from "../model.js";
import { PROJECT_CHECK_CODES, createProjectCheckSession, routingReportStates, routingWorkspaceChecks } from "../projectChecks.js";
import { routingCheckRequest } from "../routingCheckClient.js";
import { routingRunChecks } from "./routingJobs.js";
import { strings, text } from "../strings.js";
import { canvasCommit } from "../canvas.js";
import { uiButton, uiDialogDepth, uiEl, uiIcon, uiIconButton } from "./ui.js";
// Подводит холст к метке — тем же занят поиск в шапке и список меток.
import { marksCenteredView } from "./marks.js";
import { editLogicBindingService } from "./deviceSettings.js";
// Переключатель вида типа — тот же, что в справочнике: два вида, две кнопки.
import { typesKindSwitch } from "./types.js";
// Картинка изображения в клетке — тот же кирпич, которым рисуются плитки
// выбора: второго рисовальщика изображений в сборке быть не должно.
import { catalogTileInk, objectTileIcon } from "./objectPicker.js";

// Картинка в строке предложения: мера меньше плитки выбора — в строке их две
// рядом со стрелкой, и сорок точек развалили бы список на два этажа.
const WARNING_VIEW_ICON = 22;

// Кто виновник предупреждения. Код проблемы знает только `ref`, а что это за
// идентификатор — знание здесь: в модели ссылка нарочно без типа, чтобы
// `validate` оставался таблицей правил, а не картой интерфейса.
export const WARNING_TARGETS = {
  duplicateCode: "type",
  typeWithoutCategory: "type",
  counterBehind: "type",
  typeKindMixed: "type",
  // Повтор знака ведёт к первому типу под ним, похожий цвет — к категории:
  // смотреть пользователю на метки, а не на строку справочника.
  sharedShape: "type",
  // Предложенное изображение ведёт к меткам типа: решая, менять ли картинку,
  // человек смотрит на то, где эти метки стоят, а не на строку справочника.
  typeViewOffer: "type",
  closeColors: "category",
  markWithoutType: "mark",
  markWithoutScheme: "mark",
  markWithoutRoom: "mark",
  emptyPoints: "mark",
  shortLine: "mark",
  // Пустая плашка ведёт к самому комментарию: его правят на плане — в списке
  // меток комментариев нет (G167).
  commentEmpty: "mark",
  controlsMissing: "mark",
  controlsChannelMissing: "mark",
  controlsChannelBeyond: "mark",
  repeatedNumber: "mark",
  // Метка в проёме ведёт к самой метке: смотреть надо на план, где она стоит.
  markInOpening: "mark",
  checkMissingHeight: "mark",
  checkMissingEquipment: "mark",
  checkMissingLightControl: "mark",
  checkFurnitureOverlap: "mark",
  checkFurnitureGeometry: "mark",
  mountingMarkInvalid: "mark",
  sensorSectionInvalid: "mark",
  curtainMarkIncomplete: "mark",
  mountingObjectInvalid: "object",
  curtainObjectIncomplete: "object",
  ceilingSchemeInvalid: "scheme",
  ceilingOutlineInvalid: "outline",
  openingSectionInvalid: "openingSection",
  mountingConnectionInvalid: "connection",
  objectVolumeInvalid: "objectVolume",
  objectMountSectionInvalid: "mountSection",
  curtainRowInvalid: "curtainRow",
  checkMountSectionAccess: "mark",
  checkMountSectionUnknown: "mark",
  checkServiceAccess: "object",
  checkServiceUnknown: "object",
  checkAirflow: "object",
  checkAirflowUnknown: "object",

  outlineWithoutScheme: "outline",
  outlineWithoutRoom: "outline",
  shortOutline: "outline",
  placementWithoutEquipment: "placement",
  placementWithoutMark: "placement",
  placementLinkMissing: "placement",
  smallGroup: "group",
  groupAcrossSchemes: "group",
  // Чертёж, который не лёг на план, ведёт к самой схеме: править там нечего,
  // кроме неё — задать масштаб или привязать чертёж.
  drawingNoScale: "scheme",
  drawingNotPlaced: "scheme",
  // Этаж без точки привязки ведёт к своей схеме: точку задают в её свойствах
  // (таск 205).
  schemeAnchorMissing: "scheme",
  // Сценарий со ссылкой на удалённую метку ведёт к самому сценарию (таск 01
  // сценариев): переход открывает режим «Сценарии» на этом сценарии (таск 10,
  // `warningScreenPatch`).
  scenarioDeviceMissing: "scenario",
  scenarioServiceMissing: "scenario",
  bindingServiceMissing: "logicBinding",
};

// Ошибки сверху, вопросы о виде снизу: сперва то, что сломано, потом то, что
// сделано намеренно, и только потом то, о чём спрашивают.
export const WARNING_LEVELS = ["error", "warning", "ask"];

/**
 * Куда переключить экран при переходе к виновнику: у сценария — режим
 * «Сценарии» с открытым этим сценарием, у остальных — ничего (`null`, режим не
 * меняется, как и раньше). Чистая — по ней проверяется, что переход ведёт куда
 * надо.
 */
export function warningScreenPatch(place) {
  if (!place) return null;
  if (place.recommendation) return { screen: "scheme" };
  if (!place.scenarioId) return null;
  return { screen: "scenarios", scenarioId: place.scenarioId };
}

// Переход — явное намерение увидеть адресат. Раскрываем его тип/категорию,
// снимаем исключающие помещение/поиск; остальные скрытые типы сохраняются.
export function warningRevealFilter(project, place, filter) {
  const mark = project && place && place.markId ? findMark(project, place.markId) : null;
  if (!mark) return filter;
  const next = { ...(filter || {}), roomId: null, query: "" };
  const add = (values, id) => Array.isArray(values) ? [...new Set([...values, id])] : values;
  if (markIsComment(mark)) next.comments = true;
  else {
    const type = findType(project, mark.typeId);
    next.typeIds = add(next.typeIds, mark.typeId);
    // Если сломан сам тип, категориальный фильтр не может его раскрыть.
    next.categoryIds = type ? add(next.categoryIds, type.categoryId) : null;
  }
  if (next.markIds instanceof Set) next.markIds = new Set([...next.markIds, mark.id]);
  return next;
}

function warningMarkPlace(project, markId) {
  const mark = markId ? findMark(project, markId) : null;
  if (!mark) return null;
  const holder = markPlaceHolder(project, mark);
  const point = Array.isArray(holder.points) && holder.points.length > 0 ? holder.points[0] : null;
  return { markId: mark.id, schemeId: mark.schemeId || null, typeId: mark.typeId || null, point };
}

// Тип: виновник — сам тип, но смотреть пользователю на метки. У смешанного
// типа ведём к метке не того вида: она и есть то, о чём предупреждение.
function warningTypePlace(project, typeId, code) {
  const type = findType(project, typeId);
  if (!type) return null;
  const kind = typeKindOf(project, typeId);
  const marks = project.marks.filter((mark) => mark.typeId === typeId);
  const wrong = code === "typeKindMixed" ? marks.find((mark) => mark.kind !== kind) : null;
  const place = warningMarkPlace(project, (wrong || marks[0] || {}).id);
  return { markId: null, schemeId: null, point: null, ...(place || {}), typeId };
}

/**
 * Где искать виновника предупреждения: метка, тип, контур и схема, на которой
 * это лежит. Чистая функция — по ней и проверяется, что переход ведёт куда
 * надо. `null` — перехода нет (виновник уже не существует).
 */
export function warningPlace(project, problem) {
  if (!project || !problem || !problem.ref) return null;
  const target = WARNING_TARGETS[problem.code];
  if(target==="object"){
    const object=findSchemeObject(project,problem.ref);
    const geometry=object&&effectiveObjectGeometry(project,object);
    return object?{markId:null,typeId:null,objectId:object.id,schemeId:object.schemeId,point:geometry.pointMm?planMmToFraction(project,object.schemeId,geometry.pointMm):null,recommendation:true}:null;
  }
  const installationCollection={openingSection:"openingSections",connection:"mountingConnections",objectVolume:"objectVolumes",mountSection:"objectMountSections",curtainRow:"curtainRows"}[target];
  if(installationCollection){
    const row=(project[installationCollection]||[]).find(r=>r.id===problem.ref);
    if(row?.markId)return warningMarkPlace(project,row.markId);
    if(row?.objectId)return warningPlace(project,{code:"mountingObjectInvalid",ref:row.objectId});
    const opening=row?.openingId&&project.openings?.find(o=>o.id===row.openingId);
    const wall=opening&&project.walls?.find(w=>w.id===opening.wallId);
    return wall?{markId:null,typeId:null,schemeId:wall.schemeId,point:null}:null;
  }
  if (target === "mark") {
    const place = warningMarkPlace(project, problem.ref);
    return place && PROJECT_CHECK_CODES.includes(problem.code) ? { ...place, recommendation: true } : place;
  }
  if (target === "type") return warningTypePlace(project, problem.ref, problem.code);
  if (target === "group") {
    const group = findGroup(project, problem.ref);
    if (!group) return null;
    const first = (group.markIds || []).map((id) => warningMarkPlace(project, id)).find(Boolean);
    return first || null;
  }
  if (target === "outline") {
    const outline = findOutline(project, problem.ref);
    if (!outline) return null;
    const points = Array.isArray(outline.points) ? outline.points : [];
    return {
      markId: null,
      typeId: null,
      outlineId: outline.id,
      schemeId: outline.schemeId || null,
      point: points.length > 0 ? points[0] : null,
    };
  }
  if (target === "scheme") {
    const scheme = findScheme(project, problem.ref);
    return scheme ? { markId: null, typeId: null, schemeId: scheme.id, point: null } : null;
  }
  if (target === "category") {
    // У категории своих меток нет — ведём к первой метке любого её типа.
    const types = new Set(
      project.markTypes.filter((type) => type.categoryId === problem.ref).map((type) => type.id),
    );
    const first = project.marks.find((mark) => types.has(mark.typeId));
    return first ? warningMarkPlace(project, first.id) : null;
  }
  if (target === "placement") {
    const placement = findPlacement(project, problem.ref);
    return placement ? warningMarkPlace(project, placement.markId) : null;
  }
  if (target === "logicBinding") {
    const binding = findLogicBinding(project, problem.ref);
    if (!binding) return null;
    return { ...(warningMarkPlace(project, binding.markId) || { markId: null, typeId: null, schemeId: null, point: null }), bindingId: binding.id, scenarioId: binding.scenarioId };
  }
  if (target === "scenario") {
    const scenario = findScenario(project, problem.ref);
    return scenario ? { markId: null, typeId: null, schemeId: null, point: null, scenarioId: scenario.id } : null;
  }
  return null;
}

// Где это на объекте. Помещение — всегда, когда оно у метки есть; схему
// называем, только если планов больше одного: на объекте с единственным планом
// это слово в каждой строке и ни одного ответа.
export function warningWhere(project, place) {
  if (!project || !place) return "";
  const mark = place.markId ? findMark(project, place.markId) : null;
  const room = mark && mark.roomId ? findRoom(project, mark.roomId) : null;
  const scheme = place.schemeId ? findScheme(project, place.schemeId) : null;
  const parts = [];
  if (room) parts.push(room.name);
  if (scheme && project.schemes.length > 1) parts.push(scheme.name);
  return parts.join(" · ");
}

// В шапке показываем рабочие пункты. Для пересечений это места на этаже,
// в раскрытом списке остаются все пары, включая положительные зазоры.
function warningRoutingGroups(project, issues) {
  if (!issues.length) return [];
  const nodes = new Map((project.routingNodes || []).map(n => [n.id, n.schemeId]));
  const segments = new Map((project.routingSegments || []).map(s => [s.id, {
    schemeId: nodes.get(s.fromNodeId), toSchemeId: nodes.get(s.toNodeId),
  }]));
  const buckets = new Map();
  for (const issue of issues) {
    const key = issue.severity === "error" ? "errors" : issue.code !== "distanceCrossing" ? "review"
      : issue.evidence?.clearanceMm < 0 ? "overlaps" : "crossings";
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(issue);
  }
  const groups = [];
  for (const key of ["errors", "overlaps", "crossings", "review"]) {
    const rows = buckets.get(key);
    if (!rows) continue;
    const spatial = key === "overlaps" || key === "crossings";
    const places = spatial ? routingIssueGroups(rows.map(issue => ({
      ...issue, placeScope: issue.placeScope || routingIssueEvidenceScheme(issue, null, segments),
    }))) : null;
    const count = places ? places.length : rows.length;
    const title = text("warnings.routing." + key, {count, pairs: rows.length});
    groups.push({key, title, issues: rows, count, places});
  }
  return groups;
}

/**
 * Список для панели: группы одинаковых предупреждений, внутри — по одной
 * строке на случай. Чистая функция от объекта — её и считает панель, один раз
 * на правку объекта, а не на кадр отрисовки.
 *
 * `{ total, level, groups: [{ key, code, level, title, count, items }], accepted }`
 *
 * Принятое («так и задумано») в группы не попадает и в `total` не считается:
 * счётчик в шапке показывает то, что ещё ждёт ответа. Сами ответы — списком
 * `accepted`, из него их и возвращают в работу.
 */
export function warningsModel(project, recommendations = [], checkedRoutingIssues = null) {
  if (!project) return { total: 0, level: "ok", groups: [], accepted: [] };
  const byCode = new Map();
  // Что общая база предлагает типу (таск 218): строке мало текста — ей нужны
  // имя изображения, чтобы нарисовать картинки «нынешнее → предложенное», и
  // сам тип, чтобы применить. Спрашивается это один раз на весь список.
  const offers = new Map(typeViewReview(project).map((row) => [row.typeId, row]));
  for (const problem of [...validate(project), ...recommendations]) {
    // Принятое не показывается вовсе — и не пересчитывается заново: ключ
    // принятия нарочно не знает, сколько меток под предупреждением, иначе
    // четвёртый светильник в группе вернул бы уже закрытую строку.
    if (problemAccepted(project, problem.key)) continue;
    const level = problem.recommendation ? "ask" : problem.kind === "warning" ? "warning" : "error";
    const key = level + ":" + problem.code;
    if (!byCode.has(key)) byCode.set(key, { key, code: problem.code, level, recommendation: Boolean(problem.recommendation), items: [] });
    const group = byCode.get(key);
    const place = warningPlace(project, problem);
    group.items.push({
      key: key + ":" + (problem.ref || group.items.length),
      code: problem.code,
      level,
      message: problem.message,
      // Сама проблема — ею и принимают: в ней ключ, вид и текст, который
      // пользователь видел, когда отвечал «так и задумано».
      problem,
      place,
      where: warningWhere(project, place),
      // Предложение общей базы: `{typeId, code, name, view, now}`. У остальных
      // кодов его нет, и строка рисуется обычной.
      offer: problem.code === "typeViewOffer" ? offers.get(problem.ref) || null : null,
    });
  }
  const groups = [...byCode.values()]
    .sort((a, b) => WARNING_LEVELS.indexOf(a.level) - WARNING_LEVELS.indexOf(b.level))
    .map((group) => ({
      ...group,
      count: group.items.length,
      title: text("warnings.groups." + group.code, { count: group.items.length }),
    }));

  // Вопросы о виде — отдельной группой в конце: это не поломка объекта, а
  // ответ, которого ждут от пользователя.
  const kinds = typeKindReview(project);
  if (kinds.length > 0) {
    groups.push({
      key: "ask:typeKind",
      code: "typeKind",
      level: "ask",
      count: kinds.length,
      title: text("warnings.kindGroup", { count: kinds.length }),
      items: kinds.map((row) => ({
        key: "ask:typeKind:" + row.typeId,
        code: "typeKind",
        level: "ask",
        typeId: row.typeId,
        typeCode: row.code,
        typeName: row.name,
        kind: typeKindOf(project, row.typeId),
        message: row.reason === "mixed" ? strings.warnings.kindMixed : strings.warnings.kindNoMarks,
        place: warningTypePlace(project, row.typeId, "typeKind"),
      })),
    });
  }

  const routingIssues = checkedRoutingIssues ?? (project.routingVersion ? [...new Map(validateRouting(project).map(issue=>[issue.key,issue])).values()] : []);
  const total = groups.reduce((sum, group) => sum + group.count, 0) + routingIssues.length;
  // Принятые ошибки видно отдельно от принятых предупреждений: «принял и
  // забыл» не должно навсегда спрятать порванную связь.
  const accepted = acceptedProblems(project).map((record) => ({
    ...record,
    level: PROJECT_CHECK_CODES.includes(record.code) ? "ask" : record.kind === "warning" ? "warning" : "error",
  }));
  const routingGroups = warningRoutingGroups(project, routingIssues);
  const items = [...groups, ...routingGroups];
  const errors = items.reduce((n, group) => n + (group.level === "error" || group.key === "errors" ? group.count : 0), 0);
  const reviewCount = items.reduce((n, group) => n + group.count, 0) - errors;
  const level = !total ? "ok" : errors ? "error" : routingIssues.length ? "warning" : groups[0].level;
  return {total, errors, reviewCount, level, groups, accepted, routingIssues, routingGroups};
}

/** Адресный переход открывает выбранную привязку, включая выключенную. */
export function warningEditBinding(api, place, options = {}) {
  const before = api.getState().project;
  if (!before || !place?.bindingId) return Promise.resolve(false);
  return editLogicBindingService({ before, bindingId: place.bindingId, getProject: () => api.getState().project, canEdit: () => appAllows("editScenarios", api.getState()), ask: options.ask, commit: options.commit || (project => canvasCommit(before, project, strings.history.logicBindingService)) });
}

function mountWarningsPanel(host, api) {
  const { getState, setState, subscribe } = api;
  let model = warningsModel(null);
  const checks = createProjectCheckSession();
  let open = false;
  let routingCheckPending = null;
  let routingNotice = "";
  let routingIssuesAvailable = false;
  // Состояние отчётов считается в потоке: на главной нити пересчёт входа
  // каждого отчёта занимает секунды. Кэш не даёт пересчитать его снова при
  // следующей отрисовке списка.
  let reportStatesCache = { project: null, reports: null, states: null };
  // Раскрытые группы помнятся по ключу: правка объекта не должна схлопывать
  // список, который пользователь только что раскрыл.
  const expanded = new Set();
  // Метка, к которой ведём: картинка новой схемы приходит не мгновенно, и
  // холст вписывает план, когда её дождётся, — тогда центрируем ещё раз.
  let pending = null;

  const count = uiEl("span", { class: "warnings__count" });
  const toggle = uiIconButton("warning", {
    class: "ui-btn warnings__toggle",
    label: strings.warnings.open,
    title: strings.warnings.openHint,
    on: { click: () => setOpen(!open) },
  });
  toggle.setAttribute("aria-expanded", "false");
  const drop = uiEl("div", { class: "warnings__drop" });
  drop.hidden = true;
  host.replaceChildren(toggle, drop);

  function setOpen(value) {
    open = Boolean(value);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
    drop.hidden = !open;
    if (open) renderDrop();
    else drop.replaceChildren();
  }

  // ——— переход к виновнику ————————————————————————————————————————————

  function center(place) {
    const state = getState();
    if (!place || !place.point || !place.schemeId || state.schemeId !== place.schemeId) return false;
    const scheme = findScheme(state.project, place.schemeId);
    if (!scheme) return false;
    setState({ view: marksCenteredView(state.project, scheme, { points: [place.point] }, state.view) });
    return true;
  }

  function jump(place) {
    if (!place) return;
    const state = getState();
    if (!state.project) return;
    const patch = {};
    const screenPatch = warningScreenPatch(place);
    if (screenPatch) {
      // Сценарий: режим «Сценарии», на нём открыт этот сценарий. Правка
      // сценария на узком экране закрыта, но просмотр доступен везде.
      setScreen(screenPatch.screen);
      if (screenPatch.scenarioId) patch.scenarioId = screenPatch.scenarioId;
    }
    if (place.markId) {
      patch.selectedMarkIds = [place.markId];
      patch.selectedOutlineId = null;
      patch.filter = warningRevealFilter(state.project, place, state.filter);
    } else if (place.outlineId) {
      patch.selectedOutlineId = place.outlineId;
      patch.selectedMarkIds = [];
    }
    // Тип виновника делается выбранным: следующая правка в панели инструментов
    // и в справочнике окажется про него.
    if (place.typeId) patch.activeTypeId = place.typeId;
    if (place.schemeId && state.schemeId !== place.schemeId) patch.schemeId = place.schemeId;
    setState(patch);
    // Список закрывается: он занимает середину экрана, а подведённая метка
    // оказалась бы ровно под ним. Открыть его снова — один клик по счётчику,
    // и он на прежнем месте.
    setOpen(false);
    if (place.bindingId) {
      warningEditBinding(api, place).catch(reportAppError);
      return;
    }
    pending = place;
    queueMicrotask(() => {
      if (pending === place && center(place)) pending = null;
    });
  }

  // ——— правка вида типа ————————————————————————————————————————————————

  function setKind(typeId, kind) {
    const project = getState().project;
    if (!project) return;
    try {
      canvasCommit(project, updateType(project, typeId, { kind }).project, strings.history.typeKind);
    } catch (error) {
      reportAppError(error);
    }
  }

  // ——— «так и задумано» ————————————————————————————————————————————————
  //
  // Принятие — правка объекта: `canvasCommit`, шаг истории, Ctrl+Z. Ответ
  // ложится в сам объект и уезжает с файлом; в настройках браузера ему делать
  // нечего — файл откроют на другой машине и вторым человеком.

  function accept(problem) {
    const project = getState().project;
    if (!project) return;
    const next = acceptProblem(project, problem).project;
    if (next === project) return;
    canvasCommit(project, next, strings.history.acceptProblem);
  }

  function unaccept(key) {
    const project = getState().project;
    if (!project) return;
    const next = unacceptProblem(project, key).project;
    if (next === project) return;
    canvasCommit(project, next, strings.history.unacceptProblem);
  }

  // ——— изображение из общей базы (таск 218) ————————————————————————————
  //
  // Применяет человек, и только нажатием: до него в объекте не меняется ни
  // одного ключа (G68). `typeIds` не передан — применяется весь список, и это
  // **один** шаг истории: одна отмена возвращает все шесть типов.

  function applyViews(typeIds) {
    const project = getState().project;
    if (!project) return;
    try {
      const result = applyTypeViewOffers(project, typeIds);
      if (result.applied.length === 0) return;
      canvasCommit(project, result.project, strings.history[typeIds ? "typeView" : "typeViewAll"]);
      if (result.applied.length > 1) {
        api.notify(text("warnings.viewApplied", { count: result.applied.length }), "success");
      }
    } catch (error) {
      reportAppError(error);
    }
  }

  function dismissKinds() {
    const project = getState().project;
    if (!project) return;
    const cleared = closeTypeKindReview(project);
    if (cleared.project === project) return;
    canvasCommit(project, cleared.project, strings.history.typeKindReview);
  }

  // ——— отрисовка ————————————————————————————————————————————————————————

  function levelDot(level) {
    return uiEl("span", { class: "warnings__dot warnings__dot--" + level, attrs: { "aria-hidden": "true" } });
  }

  function problemRow(item) {
    const row = uiEl(
      "button",
      {
        class: "warnings__row warnings__row--" + item.level,
        type: "button",
        title: item.place ? strings.warnings.hint : item.message,
        on: { click: () => jump(item.place) },
      },
      [
        levelDot(item.level),
        uiEl("span", { class: "warnings__text", text: item.message }),
        // Где это на плане — второй строкой: «Р3» на объекте с тремя планами
        // глазами не находится, даже когда клик уже перенёс.
        item.where ? uiEl("span", { class: "warnings__where", text: item.where }) : null,
      ],
    );
    // Виновника уже нет — вести некуда, и обещать переход нечестно.
    row.disabled = !item.place;
    // Крестик — второй кнопкой рядом, а не внутри строки: кнопка в кнопке
    // разметкой не бывает, и клик по ней всё равно уходил бы в переход.
    // Принять можно и то, к чему уже некуда вести: ответ о самой проблеме.
    return uiEl("div", { class: "warnings__line" }, [
      row,
      uiIconButton("close", {
        class: "ui-btn warnings__accept",
        label: strings.warnings.accept,
        title: strings.warnings.acceptHint,
        on: { click: () => accept(item.problem) },
      }),
    ]);
  }

  // ——— принятое —————————————————————————————————————————————————————————

  // Строка принятого: текст — тот, который пользователь видел, когда отвечал.
  // Пересчитывать его нечем и незачем: виновника может уже не быть, а ответ
  // всё равно остаётся ответом.
  function acceptedRow(record) {
    return uiEl("div", { class: "warnings__line" }, [
      uiEl("div", { class: "warnings__row warnings__row--done warnings__row--" + record.level }, [
        levelDot(record.level),
        uiEl("span", { class: "warnings__text", text: record.label }),
        // Принятая ошибка помечена словами: точка уровня красная, но «принял и
        // забыл» не должно навсегда спрятать порванную связь.
        record.level === "error"
          ? uiEl("span", { class: "warnings__where", text: strings.warnings.acceptedError })
          : null,
      ]),
      uiIconButton("undo", {
        class: "ui-btn warnings__return",
        label: strings.warnings.acceptedReturn,
        title: strings.warnings.acceptedReturn,
        on: { click: () => unaccept(record.key) },
      }),
    ]);
  }

  // Строка «Принято: N» внизу панели. Свёрнута по умолчанию и раскрывается,
  // как группа предупреждений: без неё случайный крестик был бы необратим.
  function acceptedNode() {
    const key = "accepted";
    const isOpen = expanded.has(key);
    const body = uiEl("div", { class: "warnings__items" }, [
      uiEl("p", { class: "warnings__why warnings__kindHint", text: strings.warnings.acceptedHint }),
      ...model.accepted.map((record) => acceptedRow(record)),
    ]);
    body.hidden = !isOpen;
    const chevron = uiIcon("chevron");
    chevron.classList.add("warnings__chevron");
    const head = uiEl(
      "button",
      {
        class: "warnings__group warnings__row--accepted" + (isOpen ? " is-open" : ""),
        type: "button",
        title: isOpen ? strings.warnings.collapse : strings.warnings.expand,
        attrs: { "aria-expanded": isOpen ? "true" : "false" },
        on: {
          click: () => {
            if (expanded.has(key)) expanded.delete(key);
            else expanded.add(key);
            renderDrop();
          },
        },
      },
      [
        levelDot("accepted"),
        uiEl("span", {
          class: "warnings__text",
          text: text("warnings.acceptedGroup", { count: model.accepted.length }),
        }),
        chevron,
      ],
    );
    return uiEl("div", { class: "warnings__section" }, [head, body]);
  }

  // Строка вопроса о виде: сам вопрос ведёт к меткам типа, переключатель
  // отвечает на него. Ответ — команда справочника `updateType`, та же, что в
  // окне до этого таска: панель своей правки объекта не знает.
  function kindRow(item) {
    return uiEl("div", { class: "warnings__row warnings__row--ask warnings__row--kind" }, [
      uiEl(
        "button",
        {
          class: "warnings__jump",
          type: "button",
          title: strings.warnings.hint,
          on: { click: () => jump(item.place) },
        },
        [
          levelDot(item.level),
          uiEl("span", { class: "warnings__code", text: item.typeCode }),
          uiEl("span", { class: "warnings__text", text: item.typeName }),
          uiEl("span", { class: "warnings__why", text: item.message }),
        ],
      ),
      typesKindSwitch({
        kind: item.kind,
        // Выбранное руками — уже не догадка, и подтверждение того же вида тоже
        // ответ: строка уходит, отметка снимается с типа и уезжает в файл.
        allowSame: true,
        sameTitle: strings.warnings.kindConfirm,
        onPick: (value) => setKind(item.typeId, value),
      }),
    ]);
  }

  // Строка предложения изображения (таск 218). Словом изображения не назвать —
  // поэтому в строке стоят **две картинки**: нынешняя и предложенная, со
  // стрелкой между ними. У «Ночника» нынешней нет вовсе, и на её месте стоит
  // прочерк с подписью — так видно, что до правки на развёртке у него был
  // условный знак.
  //
  // Применение — кнопкой; крестик рядом (`problemRow` его тоже ставит) закрывает
  // строку ответом «так и задумано». Ни то, ни другое не делается само.
  function viewRow(item) {
    const offer = item.offer;
    const color = viewRowColor(item);
    return uiEl("div", { class: "warnings__line" }, [
      uiEl(
        "button",
        {
          class: "warnings__row warnings__row--warning warnings__row--view",
          type: "button",
          // У типа без нынешнего изображения в строке стоит короткое «нет»:
          // длинная фраза наезжала бы на название типа. Сама фраза — здесь.
          title: offer && !offer.now ? strings.warnings.viewNoneHint : strings.warnings.hint,
          on: { click: () => jump(item.place) },
        },
        [
          levelDot(item.level),
          uiEl("span", { class: "warnings__code", text: offer ? offer.code : "" }),
          uiEl("span", { class: "warnings__text", text: offer ? offer.name : item.message }),
          uiEl("span", { class: "warnings__views" }, [
            offer && offer.now
              ? objectTileIcon(offer.now, WARNING_VIEW_ICON, color)
              : uiEl("span", { class: "warnings__viewNone", text: strings.warnings.viewNone }),
            uiEl("span", { class: "warnings__viewArrow", text: "→", attrs: { "aria-hidden": "true" } }),
            offer ? objectTileIcon(offer.view, WARNING_VIEW_ICON, color) : null,
          ]),
        ],
      ),
      uiButton(strings.warnings.viewApply, {
        class: "ui-btn ui-btn--accent warnings__apply",
        title: strings.warnings.viewApplyHint,
        on: { click: () => applyViews(offer ? [offer.typeId] : null) },
      }),
      uiIconButton("close", {
        class: "ui-btn warnings__accept",
        label: strings.warnings.accept,
        title: strings.warnings.acceptHint,
        on: { click: () => accept(item.problem) },
      }),
    ]);
  }

  // Цвет картинок в строке — цвет категории типа: ровно та краска, которой
  // изображение встанет на развёртку. Категории нет — цвет текста панели.
  function viewRowColor(item) {
    const project = getState().project;
    const type = project && item.offer ? findType(project, item.offer.typeId) : null;
    const category = type ? (project.categories || []).find((row) => row.id === type.categoryId) : null;
    return category ? category.color : catalogTileInk();
  }

  function groupNode(group) {
    const single = group.count === 1;
    const items = group.items.map((item) => {
      if (item.code === "typeKind") return kindRow(item);
      if (item.code === "typeViewOffer") return viewRow(item);
      return problemRow(item);
    });
    if (single && group.level !== "ask") return items[0];
    // Свёрнуто по умолчанию — в том числе вопросы о виде: полтора десятка
    // строк, развёрнутых самими собой, и были той простынёй, из-за которой
    // список уехал из модального окна сюда.
    const isOpen = expanded.has(group.key);
    const body = uiEl("div", { class: "warnings__items" }, items);
    body.hidden = !isOpen;
    const chevron = uiIcon("chevron");
    chevron.classList.add("warnings__chevron");
    const head = uiEl(
      "button",
      {
        class: "warnings__group warnings__row--" + group.level + (isOpen ? " is-open" : ""),
        type: "button",
        title: isOpen ? strings.warnings.collapse : strings.warnings.expand,
        attrs: { "aria-expanded": isOpen ? "true" : "false" },
        on: {
          click: () => {
            if (expanded.has(group.key)) expanded.delete(group.key);
            else expanded.add(group.key);
            renderDrop();
          },
        },
      },
      [levelDot(group.level), uiEl("span", { class: "warnings__text", text: group.title }), chevron],
    );
    // Вопросы о виде можно закрыть разом — тем же, чем их закрывала кнопка
    // «Понятно» в прежнем окне. Кнопка живёт внутри раскрытой группы: закрыть
    // разом то, чего не видел, — не ответ.
    if (group.code === "typeKind") {
      body.prepend(uiEl("p", { class: "warnings__why warnings__kindHint", text: strings.warnings.kindHint }));
      body.append(
        uiEl("div", { class: "warnings__foot" }, [
          uiButton(strings.warnings.kindAll, {
            title: strings.warnings.kindAllHint,
            on: { click: () => dismissKinds() },
          }),
        ]),
      );
    }
    // Предложения изображений (таск 218) — тем же устройством: объяснение
    // сверху, «Применить все» внизу раскрытой группы. Закрыть разом то, чего
    // не видел, нельзя — и применить разом тоже.
    if (group.code === "typeViewOffer") {
      body.prepend(uiEl("p", { class: "warnings__why warnings__kindHint", text: strings.warnings.viewHint }));
      body.append(
        uiEl("div", { class: "warnings__foot" }, [
          uiButton(strings.warnings.viewApplyAll, {
            class: "ui-btn ui-btn--accent",
            title: strings.warnings.viewApplyAllHint,
            on: { click: () => applyViews(null) },
          }),
        ]),
      );
    }
    return uiEl("div", { class: "warnings__section" }, [head, body]);
  }

  // Строки состояния отчётов — единственное, что меняет «Проверить трассы».
  // Список из тысячи предупреждений перерисовывать нельзя: это занимает
  // секунды и снова замораживает окно. Поэтому после ответа потока меняются
  // только эти три строки, а готовое состояние отчётов берётся из ответа.
  function reportStatesOf(project) {
    const reports = routingWorkspaceChecks.reports(project);
    const shared = routingWorkspaceChecks.reportStates(project);
    if (shared) return shared;
    const validity = routingWorkspaceChecks.validity(project);
    if (reportStatesCache.project === project && reportStatesCache.reports === reports && reportStatesCache.validity === validity) return reportStatesCache.states;
    // Подробные статусы для изменённого объекта приходят вместе с замечаниями.
    // Пока они не готовы, никакая старая проверка не объявляется действующей.
    const pending = kind => reports.some(r => r.kind === kind) ? "stale" : "idle";
    const states = validity ? routingReportStates(project, reports, false, validity) : {
      geometry: pending("geometry"), topology: pending("topology"),
      electrical: routingElectricalOverview(project, project.routingReports || []).outputState,
    };
    reportStatesCache = { project, reports, validity, states };
    return states;
  }

  function reportStateLabel(kind, status) {
    const label = kind === "electrical" ? strings.routingOutput.states[status] : strings.routing.checkStates[status];
    return strings.routing.checkKinds[kind] + " · " + label;
  }

  function syncRoutingReportStates(project) {
    if (!open || project !== getState().project) return;
    const states = reportStatesOf(project);
    for (const kind of ["geometry", "topology", "electrical"]) {
      const line = drop.querySelector('[data-warnings-routing-state="' + kind + '"]');
      if (line) line.textContent = reportStateLabel(kind, states[kind]);
    }
    const button = drop.querySelector("[data-warnings-routing-check]");
    if (button) button.disabled = routingCheckPending === project;
    const status = drop.querySelector("[data-warnings-routing-status]");
    if (status) status.textContent = routingNotice;
  }
  routingWorkspaceChecks.subscribe(syncRoutingReportStates);

  function runRoutingCheck() {
    const state = getState(), project = state.project;
    if (!project || !appAllows("checkRouting", state) || routingCheckPending === project) return;
    routingCheckPending = project;
    routingNotice = strings.routing.issueCheckPending;
    syncRoutingReportStates(project);
    routingRunChecks(project, () => getState().project === project && routingCheckPending === project, result => {
      routingCheckPending = null;
      routingNotice = result.error ? text("routing.issueCheckFailed", {message:result.error}) : result.cancelled ? strings.routing.issueCheckCancelled : "";
      if (result.issues && !routingIssuesAvailable) {
        model = warningsModel(project, checks.issues(project), result.issues);
        routingIssuesAvailable = true;
        renderToggle();
        renderDrop();
      }
      syncRoutingReportStates(project);
    });
  }

  function renderDrop() {
    if (!open) return;
    // Список переписывается целиком на каждую правку объекта; место, до
    // которого пользователь долистал, при этом не теряется.
    const scroll = drop.scrollTop;
    renderDropBody();
    drop.scrollTop = scroll;
  }

  function shortCablePair(issue) {
    const ids = (issue.refs || []).filter(r => r.collection === "routingCables").map(r => r.id);
    if (ids.length !== 2) return "";
    const label = id => {
      const cable = getState().project.routingCables.find(c => c.id === id);
      return cable?.label?.split(" · ")[0] || text("routing.issueCableFallback", {id});
    };
    return text("routing.issuePairLabel", {first: label(ids[0]), second: label(ids[1])});
  }

  function routingWarningRow(issue) {
    const project = getState().project;
    const message = text(issue.messageKey, issue.args);
    const pair = shortCablePair(issue);
    const clearance = issue.evidence?.clearanceMm;
    const ref = issue.refs?.[0];
    const label = pair || [message, ref?.id && "№ " + ref.id].filter(Boolean).join(" · ");
    const gap = Number.isFinite(clearance) ? text("warnings.routing.gap", {
      value: clearance.toLocaleString("ru-RU", {maximumFractionDigits: 2}),
    }) : "";
    return uiButton([label, gap].filter(Boolean).join(" · "), {
      class: "ui-btn ui-btn--wide" + (issue.severity === "error" ? " routing-error" : ""),
      title: pair ? routingIssuePairLabel(issue, project.routingCables) + " · " + message : message,
      attrs: {"data-warnings-issue": issue.key},
      on: {click: () => {
        const target = routingIssueTarget(getState().project, issue);
        setOpen(false);
        setScreen("routing");
        setState({routingSelection: target.selection, ...(target.schemeId ? {schemeId: target.schemeId} : {})});
        queueMicrotask(() => document.dispatchEvent(new window.CustomEvent("routing-issue", {detail: issue})));
      }},
    });
  }

  function routingWarningGroup(group) {
    const level = group.key === "errors" ? "error" : group.key === "overlaps" ? "warning" : "ask";
    const key = "routing:" + group.key;
    const section = uiEl("div", {class: "warnings__section"});
    const chevron = uiIcon("chevron");
    chevron.classList.add("warnings__chevron");
    const show = expanded.has(key);
    section.append(uiEl("button", {
      class: "warnings__group warnings__row--" + level + (show ? " is-open" : ""), type: "button",
      attrs: {"aria-expanded": String(show), "data-warnings-group": group.key},
      on: {click: () => {
        if (show) expanded.delete(key);
        else expanded.add(key);
        renderDrop();
        drop.querySelector('[data-warnings-group="' + group.key + '"]')?.focus({preventScroll: true});
      }},
    }, [levelDot(level), uiEl("span", {class: "warnings__text", text: group.title}), chevron]));
    if (!show) return section;
    // Раскрытие одного места не создаёт сотни кнопок для остальных мест.
    for (const place of group.places || []) {
      if (place.issues.length === 1) {
        section.append(routingWarningRow(place.issues[0]));
        continue;
      }
      const details = uiEl("details", {class: "warnings__section"});
      const first = place.issues[0];
      const point = place.pointMm;
      const scheme = first.placeScope && findScheme(getState().project, first.placeScope);
      const origin = scheme && schemeAnchorOriginMm(getState().project, scheme.id);
      const where = point && origin ? text("routing.issuePointValue", {
        x: Math.round(point.x - origin.x), y: Math.round(point.y - origin.y),
      }) : shortCablePair(first);
      details.append(uiEl("summary", {class:"warnings__place", text:text("warnings.routing.place", {
        where: where || text(first.messageKey, first.args), count: place.issues.length,
      })}));
      details.addEventListener("toggle", () => {
        if (details.open && details.childElementCount === 1) details.append(...place.issues.map(routingWarningRow));
      });
      section.append(details);
    }
    if (!group.places) section.append(...group.issues.map(routingWarningRow));
    return section;
  }

  function warningSummary() {
    return text("warnings.routing.summary", {errors:model.errors, review:model.reviewCount, total:model.total});
  }

  function renderDropBody() {
    if (model.total == null) {
      drop.replaceChildren(uiEl("p", { class: "warnings__why", text: strings.warnings.checking }));
      return;
    }
    // Принятое показывается и тогда, когда смотреть больше нечего: иначе
    // ответы «так и задумано» стали бы невидимыми, а вернуть их было бы нечем.
    const accepted = model.accepted.length > 0 ? acceptedNode() : null;
    const state = getState();
    const status = checks.status(state.project);
    const analysis = uiEl("div", { class: "warnings__section" }, [
      uiButton(status === "idle" ? strings.projectChecks.run : strings.projectChecks.rerun, {
        class: "ui-btn ui-btn--wide",
        title: strings.projectChecks.hint,
        on: { click: () => { checks.run(getState().project); refresh(getState()); } },
      }),
      uiEl("p", { class: "warnings__why", text: strings.projectChecks[status] }),
    ]);
    if(state.project.routingVersion && appAllows("viewRouting",state)) {
      const routing=uiEl("div",{class:"warnings__section"});
      routing.append(uiButton(strings.routing.check,{class:"ui-btn ui-btn--wide",attrs:{"data-warnings-routing-check":""},on:{click:runRoutingCheck}}));
      routing.querySelector("[data-warnings-routing-check]").disabled = routingCheckPending === state.project;
      routing.append(uiEl("p",{class:"warnings__why",attrs:{role:"status","data-warnings-routing-status":""},text:routingNotice}));
      const reportStates=reportStatesOf(state.project);
      for(const kind of ["geometry","topology","electrical"])routing.append(uiEl("p",{class:"warnings__why",attrs:{"data-warnings-routing-state":kind},text:reportStateLabel(kind,reportStates[kind])}));
      if (model.routingGroups.length) {
        routing.prepend(uiEl("p", {class: "warnings__head", text: warningSummary()}));
        routing.append(...model.routingGroups.map(routingWarningGroup));
      }
      analysis.append(routing);
    }
    if (model.total === 0) {
      const icon = uiIcon("ok");
      icon.classList.add("warnings__okIcon");
      drop.replaceChildren(
        analysis,
        uiEl("div", { class: "warnings__ok" }, [
          icon,
          uiEl("p", { class: "warnings__okTitle", text: strings.warnings.okTitle }),
          uiEl("p", { class: "warnings__why", text: strings.warnings.okText }),
        ]),
        ...(accepted ? [accepted] : []),
      );
      return;
    }
    const recommendations = model.groups.filter((group) => group.recommendation);
    drop.replaceChildren(
      analysis,
      uiEl("p", { class: "warnings__head", text: strings.warnings.title }),
      ...model.groups.filter((group) => !group.recommendation).map((group) => groupNode(group)),
      ...(recommendations.length ? [uiEl("p", { class: "warnings__head", text: strings.projectChecks.recommendations }), ...recommendations.map((group) => groupNode(group))] : []),
      ...(accepted ? [accepted] : []),
      uiEl("p", { class: "warnings__why warnings__hint", text: strings.warnings.hint }),
    );
  }

  function renderToggle() {
    const level = model.level;
    const pending = model.total == null;
    toggle.classList.toggle("is-error", !pending && level === "error");
    toggle.classList.toggle("is-warning", !pending && level === "warning");
    toggle.classList.toggle("is-ask", pending || level === "ask");
    toggle.classList.toggle("is-ok", !pending && level === "ok");
    const icon = uiIcon(!pending && level === "ok" ? "ok" : "warning");
    const grouped = !pending && model.routingIssues?.length > 0;
    count.textContent = pending ? "…" : grouped ? text(model.errors ? "warnings.routing.errorsBadge" : "warnings.routing.reviewBadge",
      {count: model.errors || model.reviewCount}) : model.total > 0 ? String(model.total) : "";
    toggle.replaceChildren(icon, count);
    const label = pending ? strings.warnings.checking : model.total > 0 ? strings.warnings.open : strings.warnings.okLabel;
    toggle.setAttribute("aria-label", grouped ? label + ". " + warningSummary() : label);
    toggle.title = pending ? strings.warnings.checkingHint : grouped ? warningSummary() : model.total > 0 ? strings.warnings.openHint : strings.warnings.okLabel;
  }

  // Пересчёт — только на смену объекта: на кадр отрисовки и на движение мыши
  // счётчик не реагирует, иначе он мигал бы на каждый ход. Сама проверка
  // трасс тяжёлая: на открытии объекта она не должна задерживать первый кадр,
  // поэтому считается следующим кадром и только для той же редакции.
  let modelProject = null;
  let refreshToken = 0;
  function refresh(state) {
    const project = state.project;
    const shown = Boolean(project) && appAllows("warnings", state);
    host.hidden = !shown;
    if (!shown && open) setOpen(false);
    if (modelProject !== project) {
      routingCheckPending = null;
      routingNotice = "";
      routingIssuesAvailable = false;
      model = { total: null, level: "ask", groups: [], accepted: [], routingIssues: [] };
      renderToggle();
    }
    const token = ++refreshToken;
    // Позволяем браузеру нарисовать первый кадр: на открытии объекта проверка
    // трасс занимает секунды, и запускать её до отрисовки нельзя.
    const schedule = typeof requestIdleCallback === "function"
      ? callback => requestIdleCallback(callback, { timeout: 2000 })
      : callback => setTimeout(callback, 300);
    schedule(() => {
      if (token !== refreshToken || getState().project !== project) return;
      if (modelProject !== project) {
        modelProject = project;
        // Проверка трасс — в потоке: счётчик сначала показывает «идёт
        // проверка», а список остальных предупреждений появляется сразу же.
        routingCheckRequest(project, null, result => {
          if (getState().project !== project || routingIssuesAvailable && !result.issues) return;
          routingIssuesAvailable = Boolean(result.issues);
          model = warningsModel(project, checks.issues(project), result.issues || []);
          renderToggle();
          if (open) renderDrop();
        });
        return;
      }
      renderToggle();
      if (open) renderDrop();
    });
  }

  subscribe((state, changed) => {
    if ("project" in changed || "layout" in changed) refresh(state);
    // Картинка схемы доехала — холст вписал план и сбил наведение: повторяем.
    if ("schemeImage" in changed && pending && center(pending)) pending = null;
  });

  // Закрывается тем же, чем открывается: повторным нажатием, кликом мимо и
  // Escape. Диалогом панель не становится — клавиатура холста остаётся у
  // холста, пока список не открыт.
  document.addEventListener("pointerdown", (event) => {
    if (!open || host.contains(event.target)) return;
    setOpen(false);
  });
  document.addEventListener("keydown", (event) => {
    if (!open || event.key !== "Escape") return;
    // Пока открыт диалог, клавиатура принадлежит ему: Escape закрывает окно,
    // а не список под ним.
    if (uiDialogDepth() > 0) return;
    event.preventDefault();
    setOpen(false);
    toggle.focus();
  });

  refresh(getState());
}

registerPanel(PANEL_IDS.headerWarnings, mountWarningsPanel);
