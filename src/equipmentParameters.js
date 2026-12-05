import { strings } from "./strings.js";
import { equipmentMarkLoad } from "./equipmentLoads.js";

/** Единая таблица параметров: проектное значение, выбранная модель и паспорт
 * стоят рядом с фактически действующим значением и источником. Противоречие
 * не перекрывается последним записанным числом. */
export function equipmentParameterRows(project) {
  const w = strings.equipmentParameters;
  const rows = [];
  const modelName = id => (project.equipment || []).find(item => item.id === id)?.name || null;
  const sourceOf = snapshot => {
    const source = snapshot?.source;
    if (!source) return { status: "missing", text: null };
    const text = source.document || source.url || null;
    return { status: source.status === "verified" && text ? "passport" : text ? "draft" : "missing", text };
  };
  const conflict = (design, passport) => Number.isFinite(design) && Number.isFinite(passport) && Math.abs(design - passport) > Math.max(1, Math.abs(passport) * .01);
  for (const mark of project.marks || []) {
    const data = mark.electrical;
    if (!data) continue;
    const load = equipmentMarkLoad(project, mark.id, null);
    const passport = Number.isFinite(data.powerW) ? data.powerW : load.snapshot?.data?.powerW ?? null;
    const design = Number.isFinite(data.designPowerW) ? data.designPowerW : null;
    const effective = Number.isFinite(load.powerW) ? load.powerW : (passport ?? null);
    const source = sourceOf(load.snapshot);
    const status = conflict(design, passport) ? "conflict" : source.status !== "missing" ? source.status : design != null ? "design" : "missing";
    rows.push({ subject: "mark", subjectId: mark.id, subjectLabel: null, parameter: "powerW",
      designValue: design, selectedModel: modelName(data.modelEquipmentId), passportValue: passport ?? null,
      effectiveValue: effective, status, source: source.text, loadOrigin: load.origin ?? null, ambiguous: load.ambiguous === true });
    for (const [key, value] of [["voltageV", load.snapshot?.data?.voltageV], ["currentA", load.snapshot?.data?.currentA]]) {
      if (value == null && data[key] == null) continue;
      rows.push({ subject: "mark", subjectId: mark.id, subjectLabel: null, parameter: key,
        designValue: Number.isFinite(data[key]) ? data[key] : null, selectedModel: modelName(data.modelEquipmentId),
        passportValue: Number.isFinite(value) ? value : null, effectiveValue: Number.isFinite(value) ? value : data[key] ?? null,
        status: source.status !== "missing" ? source.status : "design", source: source.text, loadOrigin: load.origin ?? null, ambiguous: false });
    }
  }
  for (const unit of project.equipmentUnits || []) {
    const snapshots = [
      ["inputPowerW", unit.electrical?.inputSnapshot],
      ["ratedPowerW", unit.electrical?.driverSnapshot],
      ...(project.equipmentFunctions || []).filter(fn => fn.unitId === unit.id && fn.electrical?.snapshot).map(fn => ["channel" + fn.id, fn.electrical.snapshot]),
    ];
    for (const [parameter, snapshot] of snapshots) {
      if (!snapshot?.data) continue;
      const source = sourceOf(snapshot);
      const value = parameter === "ratedPowerW" ? snapshot.data.ratedPowerW : parameter === "inputPowerW" ? snapshot.data.powerW : snapshot.data.ratedPowerW ?? snapshot.data.powerW;
      rows.push({ subject: "unit", subjectId: unit.id, subjectLabel: unit.label || null, parameter,
        designValue: null, selectedModel: modelName(unit.equipmentId), passportValue: Number.isFinite(value) ? value : null,
        effectiveValue: Number.isFinite(value) ? value : null, status: source.status, source: source.text, loadOrigin: null, ambiguous: false });
    }
  }
  return rows;
}

/** Явная незавершённость: чего не хватает для проверки, а не «всё зелёное».
 * Значения здесь не подставляются по типовому умолчанию. */
export function equipmentOpenData(project) {
  const w = strings.equipmentParameters;
  const open = [];
  const push = (code, subject, id, hint) => open.push({ code, subject, id, hint });
  for (const unit of project.equipmentUnits || []) {
    if (unit.kind !== "device") continue;
    if (!unit.equipmentId) push("unitModelMissing", "equipmentUnits", unit.id, w.openUnitModel);
    const hasInput = unit.electrical?.inputSnapshot || unit.electrical?.inputBasis === "outputs";
    if (unit.electrical?.inputBasis == null && !unit.electrical?.inputSnapshot && !unit.electrical?.driverSnapshot) push("unitElectricalMissing", "equipmentUnits", unit.id, w.openUnitElectrical);
    if (unit.electrical?.driverSnapshot && !unit.electrical?.inputSnapshot && unit.electrical?.inputBasis !== "outputs") push("unitInputMissing", "equipmentUnits", unit.id, w.openUnitInput);
    if (hasInput && unit.electrical?.inputSnapshot?.data?.powerW == null) push("unitPowerMissing", "equipmentUnits", unit.id, w.openUnitPower);
  }
  for (const line of project.routingLines || []) {
    if (line.system === "power" && line.settings?.powerGroup && !line.settings?.protectionSnapshot) push("groupProtectionMissing", "routingLines", line.id, w.openProtection);
  }
  for (const fn of project.equipmentFunctions || []) {
    if (fn.kind === "sense" && !fn.electrical?.snapshot) push("sensorDataMissing", "equipmentFunctions", fn.id, w.openSensor);
    if (fn.electrical?.switching && (fn.electrical.switching.inputFunctionId == null && fn.electrical.switching.outputFunctionId == null)) push("switchingLinksMissing", "equipmentFunctions", fn.id, w.openSwitching);
  }
  return open;
}
