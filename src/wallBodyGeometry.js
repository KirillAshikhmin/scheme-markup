// Физическое тело стены относительно её неизменной оси А → Б.
// Без поля смещения возвращается исходная стена: старые объекты не меняются.
// Положительное смещение — влево (экранная Y направлена вниз).
export function wallBodyGeometry(wall) {
  const offset = Number(wall && wall.thicknessOffsetMm) || 0;
  if (!offset) return wall;
  const dx = Number(wall.bMm.x) - Number(wall.aMm.x);
  const dy = Number(wall.bMm.y) - Number(wall.aMm.y);
  const length = Math.hypot(dx, dy);
  if (!(length > 0)) return wall;
  const x = dy / length * offset;
  const y = -dx / length * offset;
  const { thicknessOffsetMm, ...body } = wall;
  return {
    ...body,
    aMm: { x: Number(wall.aMm.x) + x, y: Number(wall.aMm.y) + y },
    bMm: { x: Number(wall.bMm.x) + x, y: Number(wall.bMm.y) + y },
  };
}
