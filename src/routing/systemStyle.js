// Единые правила изображения систем кабелей. Один источник для плана,
// объёма, карточек и выгрузок: тип берётся из routingLines (ролей кабеля),
// а не из имени кабеля, цвета метки или текста группы.
//
// Цвет — не единственный признак: у каждой системы есть знак для легенды и
// для чёрно-белой печати. Ошибка, выбор и резерв — отдельные состояния
// (ореол, обводка, штриховка), они не подменяют цвет системы.
export const ROUTING_SYSTEM_ORDER = Object.freeze(["power", "dali", "ledDc", "ethernet", "modbusRtu", "signal"]);

// ink — на светлой подложке плана и листа, glow — на тёмном фоне «Объёма».
export const ROUTING_SYSTEM_PAINT = Object.freeze({
  power: Object.freeze({ ink: "#d9480f", glow: "#ff9a4d", sign: "circle" }),
  dali: Object.freeze({ ink: "#1d5fd1", glow: "#6aa5ff", sign: "square" }),
  ledDc: Object.freeze({ ink: "#8b3fd9", glow: "#c08bff", sign: "diamond" }),
  ethernet: Object.freeze({ ink: "#0b8f9b", glow: "#3fd8e6", sign: "chevron" }),
  modbusRtu: Object.freeze({ ink: "#2f8f3f", glow: "#62d174", sign: "triangle" }),
  signal: Object.freeze({ ink: "#c2185b", glow: "#ff6f9c", sign: "cross" }),
});
export const ROUTING_SYSTEM_PAINT_OTHER = Object.freeze({ ink: "#334155", glow: "#9fb0c4", sign: "dot" });

export function routingSystemPaint(system) {
  return ROUTING_SYSTEM_PAINT[system] || ROUTING_SYSTEM_PAINT_OTHER;
}

/** Системы в устойчивом порядке описания; неизвестные — в конце. */
export function routingSystemList(list) {
  const unique = new Set((list || []).filter(Boolean));
  const known = ROUTING_SYSTEM_ORDER.filter(system => unique.delete(system));
  return [...known, ...unique];
}

/** Цвет стиля в 0…1 для видеокарты: ink для светлой подложки, glow для тёмного. */
export function routingSystemRgb(style, mode = "ink") {
  const hex = String(style?.[mode] || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(hex)) return [0.2, 0.25, 0.33];
  return [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
}

/** Подписи систем в порядке списка: «Силовая + DALI». */
export function routingSystemText(systems, dictionary) {
  return routingSystemList(systems).map(system => dictionary[system] || system).join(" + ");
}
