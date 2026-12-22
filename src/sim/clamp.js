// Знаков после запятой у шага: 0,1 → 1, 0,0001 → 4. По ним округляется итог,
// иначе 22,3 приходило бы как 22,299999999999997.
function simStepDecimals(step) {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

function simNumber(meta, value) {
  let number = typeof value === "boolean" ? Number(value) : Number(value);
  if (value === null || value === "" || !Number.isFinite(number)) number = meta.min ?? 0;
  if (meta.min !== null) number = Math.max(number, meta.min);
  if (meta.max !== null) number = Math.min(number, meta.max);
  if (meta.step) {
    const base = meta.min ?? 0;
    number = base + Math.round((number - base) / meta.step) * meta.step;
    number = Number(number.toFixed(Math.max(simStepDecimals(meta.step), simStepDecimals(base))));
    if (meta.max !== null && number > meta.max) number = meta.max;
  }
  if (meta.format === "int") number = Math.round(number);
  return number === 0 ? 0 : number;
}

function simEnumKey(meta, value) {
  const values = meta.values || [];
  const byKey = values.find((item) => item.key === value);
  if (byKey) return byKey.key;
  const code = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof code === "number") {
    const byCode = values.find((item) => item.code === code);
    if (byCode) return byCode.key;
  }
  return null;
}

/**
 * Значение, приведённое к характеристике (история 1.13): число — в `min…max`
 * с шагом, логика — к `true/false`, перечисление — к имени константы (число
 * переводится по коду), строка — к строке. Чужое значение перечисления
 * становится первым допустимым: неверное значение не ломает устройство.
 * У события состояния нет — чужое нажатие даёт `null`.
 */
export function simClamp(meta, value) {
  if (!meta) return value;
  switch (meta.format) {
    case "bool":
      if (value === true || value === 1 || value === "true" || value === "1") return true;
      if (value === false || value === 0 || value === "false" || value === "0" || value == null) return false;
      return Boolean(value);
    case "int":
    case "float":
      return simNumber(meta, value);
    case "enum": {
      const key = simEnumKey(meta, value);
      if (key !== null) return key;
      return meta.values && meta.values.length > 0 ? meta.values[0].key : null;
    }
    case "event":
      return simEnumKey(meta, value);
    case "string":
      return value == null ? "" : String(value);
    default:
      return value;
  }
}
