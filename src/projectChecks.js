import {objectAccessReport} from "./installationInspection.js";
import {effectiveMarkGeometry,effectiveSchemeObject,objectClearanceGeometry} from "./model.js";
import {clearanceObstacles,clearanceMaterialOverlap} from "./clearanceGeometry.js";
import { buildRoutingReport, routingIssueState, validateRouting } from "./routing/checks.js";
import { routingElectricalOverview, routingOutputReports, routingFreezeOutput } from "./routing/presentation.js";
import { routingContactGraphWithin } from "./routing/terminals.js";
import { routingInputStampScope } from "./routing/model.js";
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
  "checkMissingHeight", "checkMissingEquipment", "checkMissingLightControl", "checkFurnitureOverlap", "checkFurnitureGeometry", "checkServiceAccess", "checkServiceUnknown", "checkAirflow", "checkAirflowUnknown", "checkMountSectionAccess", "checkMountSectionUnknown",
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

function installationSectionChecks(project) {
 const result=[];
 for(const mark of project.marks||[]){
  const owner=markPlace(project,mark).object||mark,h=owner.mounting?.host;
  if(h?.kind!=="objectSection")continue;
  const section=project.objectMountSections?.find(s=>s.id===h.sectionId&&s.objectId===h.id);
  if(!section)continue;
  const object=project.schemeObjects?.find(o=>o.id===h.id);
  const own=object&&objectClearanceGeometry(project,object);
  const body=effectiveMarkGeometry(project,mark).body;
  const free=(own?.volumes||[]).filter(v=>section.freeVolumeIds?.includes(v.id));
  const service=objectAccessReport(project,h.id,"service",{volumeIds:section.serviceVolumeIds||[]});
  const outside=!!body&&free.length>0&&free.every(v=>v.body)&&clearanceMaterialOverlap(body,body,free.map(v=>v.body));
  const blocked=outside||section.access?.status==="inaccessible"||service.status==="blocked";
  const unknown=!body||!free.length||free.some(v=>!v.body)||section.access?.status!=="accessible"||service.status==="unknown";
  const code=blocked?"checkMountSectionAccess":unknown?"checkMountSectionUnknown":null;
  if(code)result.push({code,key:code+":"+mark.id+"#"+section.id,kind:"warning",level:"ask",recommendation:true,ref:mark.id,markId:mark.id,schemeId:mark.schemeId,message:blocked?text("problems.checkMountSectionAccess",{label:labelOf(project,mark.id)}):text("problems.checkMountSectionUnknown",{label:labelOf(project,mark.id)})});
 }
 return result;
}

const installationAccessMessage={
 checkServiceAccess:name=>text("problems.checkServiceAccess",{name}),
 checkServiceUnknown:name=>text("problems.checkServiceUnknown",{name}),
 checkAirflow:name=>text("problems.checkAirflow",{name}),
 checkAirflowUnknown:name=>text("problems.checkAirflowUnknown",{name})
};
function installationAccessChecks(project) {
 const result=[];
 for(const object of project.schemeObjects||[])for(const [kind,blocked,unknown] of [["service","checkServiceAccess","checkServiceUnknown"],["airflow","checkAirflow","checkAirflowUnknown"]]){
  if(!project.objectVolumes?.some(v=>v.objectId===object.id&&v.kind===kind))continue;
  const report=objectAccessReport(project,object.id,kind);
  const ids=new Set(report.modes.flatMap(mode=>mode.rows.map(row=>row.volumeId)));
  for(const id of ids){
   const rows=report.modes.flatMap(mode=>mode.rows.filter(row=>row.volumeId===id));
   const code=rows.some(row=>row.status==="blocked")?blocked:rows.some(row=>row.status==="unknown")?unknown:null;
   if(!code)continue;
   result.push({code,key:code+":"+object.id+"#"+id,ref:object.id,objectId:object.id,schemeId:object.schemeId,kind:"warning",level:"ask",recommendation:true,message:installationAccessMessage[code](schemeObjectNameOf(project,object))});
  }
 }
 return result;
}

export function projectChecks(project) {
  if (!project) return [];
  const result = [...installationAccessChecks(project),...installationSectionChecks(project)];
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
    const physical=effectiveMarkGeometry(project,mark);
    const explicit=!!(mark.mounting||place.object?.mounting);
    const height = explicit?physical.centerMm:place.heightAboveFloor;
    // В legacy-модели размеры без высоты задают потолочную посадку.
    // Полностью неизвестные размеры и неизвестная высота связанной вещи
    // остаются вопросом; числовую высоту потолка здесь не подставляем.
    const legacyCeiling = !explicit && place.from === "mark" && height === null && !sizesSaidNothing(place.sizes);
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
      }).map(object => {
        const geometry = objectClearanceGeometry(project, object);
        const corners = schemeObjectCorners(geometry.completeness === "known" ? object : effectiveSchemeObject(project, object));
        return { object, geometry, corners };
      }));
    }
    for (const { object, geometry, corners } of furnitureByScheme.get(mark.schemeId)) {
      if (object.id === markObjectId(mark)) continue;
      if(geometry.completeness!=="known"){
        if(pointInOutline(physical.pointMm||place.atMm,corners))result.push(projectCheckIssue("checkFurnitureGeometry",project,mark,object));
        continue;
      }
      if(physical.body?clearanceObstacles(physical.body,[geometry]).length:!explicit&&!geometry.volumes.length&&height>object.heightAboveFloorMm&&height<schemeObjectTopMm(object)&&pointInOutline(place.atMm,corners))result.push(projectCheckIssue("checkFurnitureOverlap",project,mark,object));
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
  const states = new Map(), listeners = new Set(), validity = new WeakMap();
  const empty = Object.freeze([]);
  const rowsOf = project => project ? reports.get(project.id) || project.routingReports || empty : empty;
  const keep = (project, rows, next) => {
    const changed = rowsOf(project) !== rows;
    reports.set(project.id, rows);
    if (next) states.set(project.id, { project, states: next });
    else states.delete(project.id);
    if (changed) {
      validity.set(project, new Map(rows.filter(r => next?.[r.kind] === "current").map(r => [r, "current"])));
      for (const listener of listeners) listener(project);
    }
  };
  return {
    run(project) {
      // Отчёты перебирают все кабели: печать проекта и граф контактов
      // считаются один раз на всю работу. Актуальность считается здесь же:
      // на главной нити её пересчёт по каждому отчёту занимает секунды.
      return routingContactGraphWithin(project, () => routingInputStampScope(project, () => {
        const result = [];
        const context = {issues:validateRouting(project)};
        for (const cable of project.routingCables || []) for (const kind of ["geometry","topology"]) result.push(buildRoutingReport(project,kind,{cableIds:[cable.id]},context));
        for (const section of project.routingLedSections || []) result.push(buildRoutingReport(project,"geometry",{sectionIds:[section.id]},context));
        // Только что рассчитанные отчёты и их входы относятся к этой
        // редакции. Повторный обход нужен лишь при смене объекта.
        // Отделяем входы от редактируемого проекта одной копией всего
        // графа. Соседи общие и не могут быть изменены через другой отчёт.
        const rows = routingFreezeOutput(structuredClone(result));
        keep(project, rows, routingReportStates(project, rows, true));
        return rows;
      }));
    },
    reports: rowsOf,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    rememberValidity(project, rows, values) {
      if (rows === rowsOf(project)) validity.set(project, new Map(rows.map((row, i) => [row, values[i]])));
    },
    validity(project) { return validity.get(project); },
    /** Актуальность для той же редакции объекта, если её уже считали. */
    reportStates(project) {
      const row = project ? states.get(project.id) : null;
      return row && row.project === project ? row.states : null;
    },
    /** Готовые отчёты из потока: та же карта, что заполняет run. */
    adopt(project, rows, next = null) {
      if (!project) return;
      const stored = Array.isArray(rows) ? rows : [];
      keep(project, stored, next || routingReportStates(project, stored));
    },
  };
}

/** Актуальность отчётов по видам проверки. Пересчёт входа отчёта тяжёлый:
 * в главной нити его спрашивают на каждый отчёт, поэтому поток считает это
 * вместе с самими отчётами и отдаёт готовые состояния. */
export function routingReportStates(project, reports, fresh = false, validity = null) {
  const out = {}, context = {};
  for (const kind of ["geometry", "topology"]) {
    const chosen = (reports || []).filter(report => report.kind === kind);
    const states = chosen.map(report => fresh ? "current" : validity?.get(report) || routingIssueState(project, report, context));
    out[kind] = !states.length ? "idle" : states.every(state => state === "current") ? "current" : "stale";
  }
  out.electrical = routingElectricalOverview(project, routingOutputReports(project, reports)).outputState;
  return out;
}
export const routingWorkspaceChecks = createRoutingCheckSession();
