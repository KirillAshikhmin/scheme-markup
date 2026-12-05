// Помещения по этажам: одна раскладка на список «Помещения» в «Чертеже» и на
// переход в комнату в «Объёме».
//
// Помещение принадлежит этажу не полем, а контуром: контур живёт на схеме, у
// схемы есть этаж. Помещение без контура, но с меткой на схеме тоже знает свой
// этаж — по метке. Всё остальное — «без контура»: такие комнаты в списке стоят
// последней группой, а в переходе по комнатам их нет, идти некуда.
//
// Чистая функция: ни DOM, ни состояния сеанса. Порядок групп — порядок схем,
// кроме открытой: её группа поднимается первой, потому что с ней сейчас и
// работают.
import { outlinesInOrder, roomsInOrder, schemeFloorOf, schemesInOrder } from "./model.js";
import { text } from "./strings.js";

function rememberScheme(map, roomId, schemeId) {
  if (!roomId || !schemeId) return;
  if (!map.has(roomId)) map.set(roomId, new Set());
  map.get(roomId).add(schemeId);
}

function firstBySchemeOrder(found, order) {
  if (!found || found.size === 0) return null;
  return [...found].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))[0];
}

/**
 * `{ groups: [{ schemeId, name, floor, rooms }], loose: [room] }`.
 *
 * `preferredSchemeId` — открытая схема. Если у комнаты есть контур или метка
 * на ней, комната остаётся на открытом этаже, даже когда раньше был контур на
 * другом: человек смотрит на этот план, и перечислять комнату дважды нельзя.
 */
export function roomsByFloor(project, preferredSchemeId = null) {
  const rooms = roomsInOrder(project);
  const schemes = project && Array.isArray(project.schemes) ? schemesInOrder(project) : [];
  const order = new Map(schemes.map((scheme, index) => [scheme.id, index]));
  const outlines = new Map();
  const marks = new Map();
  for (const scheme of schemes) {
    for (const outline of outlinesInOrder(project, scheme.id)) rememberScheme(outlines, outline.roomId, scheme.id);
  }
  for (const mark of (project && Array.isArray(project.marks) ? project.marks : [])) {
    rememberScheme(marks, mark.roomId, mark.schemeId);
  }

  const homeOf = (roomId) => {
    // Контур — главный признак этажа. Метка говорит о комнате, только когда
    // контура нет вовсе; иначе комната с контуром на первом и меткой на
    // втором этаже числилась бы на втором, а переходить в неё пришлось бы на
    // первый.
    if (preferredSchemeId && outlines.get(roomId)?.has(preferredSchemeId)) return preferredSchemeId;
    const outline = firstBySchemeOrder(outlines.get(roomId), order);
    if (outline) return outline;
    if (preferredSchemeId && marks.get(roomId)?.has(preferredSchemeId)) return preferredSchemeId;
    return firstBySchemeOrder(marks.get(roomId), order);
  };

  const groups = new Map();
  const loose = [];
  for (const room of rooms) {
    const schemeId = homeOf(room.id);
    if (!schemeId) {
      loose.push(room);
      continue;
    }
    if (!groups.has(schemeId)) {
      const scheme = schemes.find((item) => item.id === schemeId);
      groups.set(schemeId, {
        schemeId,
        name: scheme ? String(scheme.name || "") : "",
        floor: schemeFloorOf(project, schemeId),
        rooms: [],
      });
    }
    groups.get(schemeId).rooms.push(room);
  }

  const list = [...groups.values()];
  const preferred = preferredSchemeId ? list.findIndex((group) => group.schemeId === preferredSchemeId) : -1;
  if (preferred > 0) list.unshift(list.splice(preferred, 1)[0]);
  return { groups: list, loose };
}

/**
 * Подпись группы: номер этажа и имя схемы, но без «этаж 1 · 1 этаж».
 * Схему часто и называют этажом — тогда второго номера не нужно.
 */
export function roomsFloorLabel(group) {
  const name = String((group && group.name) || "");
  const floor = group ? group.floor : null;
  if (floor === null || floor === undefined) return name;
  if (name && /этаж/i.test(name)) return name;
  return name ? text("rooms.floorGroup", { floor, name }) : text("rooms.floorGroupOnly", { floor });
}
