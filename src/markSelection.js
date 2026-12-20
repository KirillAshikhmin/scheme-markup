// Выборка рамкой — экранный жест, не свойство объекта. Знак выбирается по
// фактическому месту (visibleMarks), подпись и её смещение сюда не входят.
import { findScheme } from "./model.js";
import { markStacks, markStackPoints, planToScreen, visibleMarks } from "./render.js";

/** Нормализованная рамка {start, end}, экранные пиксели. */
export function markSelectionBox(box) {
  const a = box && box.start;
  const b = box && box.end;
  if (!a || !b || ![a.x, a.y, b.x, b.y].every(Number.isFinite)) return null;
  return {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y),
  };
}

// Liang–Barsky: пересечение отрезка с замкнутым прямоугольником. Выбирает
// и длинную линию, у которой обе вершины остались за рамкой.
export function markSelectionSegment(a, b, rect) {
  let enter = 0;
  let leave = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const clips = [
    [-dx, a.x - rect.x], [dx, rect.x + rect.width - a.x],
    [-dy, a.y - rect.y], [dy, rect.y + rect.height - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const at = q / p;
    if (p < 0) enter = Math.max(enter, at);
    else leave = Math.min(leave, at);
    if (enter > leave) return false;
  }
  return true;
}

/** Видимые метки текущей схемы, чьи точки/отрезки пересекаются с рамкой. */
export function markSelectionInRect(project, schemeId, view, box, filter) {
  const scheme = project && findScheme(project, schemeId);
  const rect = markSelectionBox(box);
  if (!scheme || !rect || !rect.width || !rect.height) return [];
  const stacks = markStacks(project, scheme, filter, view);
  const inside = (p) => p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
  return visibleMarks(project, scheme, filter).filter((mark) => {
    const points = markStackPoints(mark, stacks).map((p) => planToScreen(p, scheme, view));
    if (points.some(inside)) return true;
    if (mark.kind !== "line") return false;
    if (points.some((p, i) => i > 0 && markSelectionSegment(points[i - 1], p, rect))) return true;
    return Boolean(mark.closed && points.length > 2 && markSelectionSegment(points[points.length - 1], points[0], rect));
  }).map((mark) => mark.id);
}

/** Ctrl/Cmd: новые номера добавляются, уже выбранные исключаются. */
export function markSelectionToggle(selected, hits) {
  const result = new Set(selected || []);
  for (const id of new Set(hits || [])) {
    if (result.has(id)) result.delete(id);
    else result.add(id);
  }
  return [...result];
}
