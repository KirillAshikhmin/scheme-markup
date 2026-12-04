import { buildRoutingReport, validateRouting } from "./routing/checks.js";
// Проверка полноты — рекомендации инженеру, без назначения значений.
// Дорогая геометрия запускается только по явному запросу панели.
import {
  findEquipment,
  deviceFollowers,
  findScheme,
  labelOf,
  markControlledBy,
  markDeviceOf,
  markIsComment,
  markObjectId,
  markPlace,
  placementsAt,
  placementsLinkedTo,
  planFractionToMm,
  pointInOutline,
  schemeObjectCorners,
  schemeObjectKeyOf,
  schemeObjectNameOf,
  schemeObjectTopMm,
  schemeObjectsOnScheme,
  sizesSaidNothing,
} from "./model.js";
import { objectCatalogEntry } from "./objectCatalog.js";
import { text } from "./strings.js";

export const PROJECT_CHECK_CODES = Object.freeze([
  "checkMissingHeight", "checkMissingEquipment", "checkMissingLightControl", "checkFurnitureOverlap",
]);

function projectCheckIssue(code, project, mark, object) {
  return {
    code,
    key: code + ":" + mark.id + (object ? "#" + object.id : ""),
    kind: "warning",
    level: "ask",
    recommendation: true,
    ref: mark.id,
    markId: mark.id,
    schemeId: mark.schemeId,
    message: text("problems." + code, { label: labelOf(project, mark.id), object: object ? schemeObjectNameOf(project, object) : "" }),
  };
}

export function projectChecks(project) {
  if (!project) return [];
  const result = [];
  const furnitureByScheme = new Map();
  const followers = deviceFollowers(project);
  const accessoryMembers = new Map();
  const accessoryControls = new Map();
  for (const mark of project.marks || []) {
    const leader = followers.get(mark.id) || mark.id;
    if (!accessoryMembers.has(leader)) accessoryMembers.set(leader, []);
    accessoryMembers.get(leader).push(mark.id);
  }
  for (const mark of project.marks || []) {
    if (markIsComment(mark) || !findScheme(project, mark.schemeId)) continue;
    const device = markDeviceOf(project, mark.id);
    // У «Без устройства» и произвольных условных обозначений нельзя угадать,
    // нужны ли им оборудование, высота или управление.
    if (!device || device.kind === "virtualSwitch") continue;
    const place = markPlace(project, mark);
    const height = place.heightAboveFloor;
    // В legacy-модели размеры без высоты задают потолочную посадку.
    // Полностью неизвестные размеры и неизвестная высота связанной вещи
    // остаются вопросом; числовую высоту потолка здесь не подставляем.
    const legacyCeiling = place.from === "mark" && height === null && !sizesSaidNothing(place.sizes);
    if (!Number.isFinite(height) && !legacyCeiling) result.push(projectCheckIssue("checkMissingHeight", project, mark));
    const placements = [...placementsAt(project, mark.id), ...placementsLinkedTo(project, mark.id)];
    if (!placements.some((placement) => findEquipment(project, placement.equipmentId))) {
      result.push(projectCheckIssue("checkMissingEquipment", project, mark));
    }
    const light = (device.services || []).some((service) => service.type === "Lightbulb");
    if (light) {
      const leader = followers.get(mark.id) || mark.id;
      if (!accessoryControls.has(leader)) {
        accessoryControls.set(leader, accessoryMembers.get(leader).some((id) => markControlledBy(project, id).length > 0));
      }
      if (!accessoryControls.get(leader)) result.push(projectCheckIssue("checkMissingLightControl", project, mark));
    }
    // Точки известны в одной системе координат, высота — эффективная. Линии,
    // блоки, полосы мебели и неизвестные высоты не дают надёжного конфликта.
    if (mark.kind !== "point" || (mark.points || []).length !== 1 || !Number.isFinite(height)) continue;
    if (!planFractionToMm(project, mark.schemeId, mark.points[0]) || !place.atMm) continue;
    if (!furnitureByScheme.has(mark.schemeId)) {
      furnitureByScheme.set(mark.schemeId, schemeObjectsOnScheme(project, mark.schemeId).filter((object) => {
        const entry = objectCatalogEntry(schemeObjectKeyOf(project, object));
        return entry && entry.category === "furniture" && object.shape === "rect" && Number.isFinite(object.heightMm) && object.heightMm > 0;
      }));
    }
    for (const object of furnitureByScheme.get(mark.schemeId)) {
      if (object.id === markObjectId(mark)) continue;
      const bottom = object.heightAboveFloorMm;
      const top = schemeObjectTopMm(object);
      if (!Number.isFinite(bottom) || !Number.isFinite(top) || !(height > bottom && height < top)) continue;
      if (pointInOutline(place.atMm, schemeObjectCorners(object))) result.push(projectCheckIssue("checkFurnitureOverlap", project, mark, object));
    }
  }
  return result;
}

// Снимок удерживается по ссылке: никакая правка проекта не показывает старый
// анализ как свежий. В state/project/файл результат никогда не записывается.
export function createProjectCheckSession() {
  let checked = null;
  let result = [];
  return {
    run(project) {
      result = projectChecks(project);
      checked = project;
      return result;
    },
    issues: (project) => checked === project ? result : [],
    status: (project) => checked === project && project ? "ready" : checked && project && checked.id === project.id ? "stale" : "idle",
  };
}

// Each routing result keeps its own inputs. General recommendations keep their
// existing lifecycle and never supply a ready flag for routing.
export function createRoutingCheckSession() {
  const reports = new Map();
  return {
    run(project) {
      const result = [];
      const context = {issues:validateRouting(project)};
      for (const cable of project.routingCables || []) for (const kind of ["geometry","topology"]) result.push(buildRoutingReport(project,kind,{cableIds:[cable.id]},context));
      for (const section of project.routingLedSections || []) result.push(buildRoutingReport(project,"geometry",{sectionIds:[section.id]},context));
      reports.set(project.id,result);
      return result;
    },
    reports(project) { return project ? reports.get(project.id) || project.routingReports || [] : []; },
  };
}
export const routingWorkspaceChecks = createRoutingCheckSession();
