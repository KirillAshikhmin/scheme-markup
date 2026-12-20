// Геометрия моделей для заставки и окна ожидания. Функция самодостаточна:
// build.js вставляет её в заставку до загрузки основного приложения.
export function loadingModels() {
  function busyPrism(sides, r1, r2, height, color, place) {
    const faces = [];
    const ring = (radius, y) => {
      const points = [];
      for (let n = 0; n < sides; n += 1) {
        const angle = ((n + 0.5) * Math.PI * 2) / sides;
        points.push([Math.cos(angle) * radius[0], y, Math.sin(angle) * radius[1]]);
      }
      return points;
    };
    const low = ring(r1, 0);
    const high = ring(r2, height);
    for (let n = 0; n < sides; n += 1) {
      const next = (n + 1) % sides;
      faces.push([low[next], low[n], high[n], high[next]]);
    }
    faces.push(high.slice().reverse());
    faces.push(low);
    return faces.map(points => ({
      color,
      glow: place.glow === true,
      points: points.map(point => {
        let x = point[0];
        let y = point[1];
        let z = point[2];
        if (place.lie) {
          const up = y;
          y = z;
          z = -up;
        }
        return [x + (place.x || 0), y + (place.y || 0), z + (place.z || 0)];
      }),
    }));
  }

  function busyBox(w, h, d, color, place) {
    const sq = Math.SQRT1_2 * 2;
    return busyPrism(4, [(w / 2) * sq, (d / 2) * sq], [(w / 2) * sq, (d / 2) * sq], h, color, place);
  }

  function busyCylinder(r, h, color, place, r2) {
    const top = r2 === undefined ? r : r2;
    return busyPrism(12, [r, r], [top, top], h, color, place);
  }

  function busyBuild(parts) {
    return [].concat(...parts);
  }

  const BUSY_PLATE = [222, 226, 230];
  const BUSY_DARK = [48, 54, 61];
  const BUSY_BLUE = [88, 166, 255];
  return [
    busyBuild([
      busyBox(1.5, 0.16, 1.5, BUSY_PLATE, { lie: true, z: 0.08 }),
      busyCylinder(0.5, 0.06, [196, 202, 208], { lie: true, z: -0.08 }),
      busyCylinder(0.07, 0.04, BUSY_DARK, { lie: true, x: -0.19, z: -0.14 }),
      busyCylinder(0.07, 0.04, BUSY_DARK, { lie: true, x: 0.19, z: -0.14 }),
    ]),
    busyBuild([
      busyBox(1.5, 0.16, 1.5, BUSY_PLATE, { lie: true, z: 0.08 }),
      busyBox(0.6, 0.1, 1.24, [240, 243, 246], { lie: true, x: -0.32, z: -0.08 }),
      busyBox(0.6, 0.06, 1.24, [205, 211, 217], { lie: true, x: 0.32, z: -0.08 }),
    ]),
    busyBuild([
      busyCylinder(0.22, 0.08, BUSY_DARK, { y: 0.92 }),
      busyBox(0.04, 0.6, 0.04, BUSY_DARK, { y: 0.32 }),
      busyCylinder(0.72, 0.5, [236, 196, 110], { y: -0.2 }, 0.26),
      busyCylinder(0.2, 0.22, [255, 236, 170], { y: -0.42, glow: true }),
    ]),
    busyBuild(
      [busyBox(1.3, 1.9, 0.4, [150, 158, 166], { y: -0.95 }), busyBox(1.1, 1.7, 0.06, [200, 206, 212], { y: -0.85, z: -0.22 })].concat(
        [0, 1, 2, 3, 4].map(n => busyBox(0.15, 0.34, 0.1, n === 0 ? [248, 81, 73] : BUSY_BLUE, { x: -0.36 + n * 0.18, y: 0.1, z: -0.28 })),
        [0, 1, 2, 3, 4].map(n => busyBox(0.15, 0.34, 0.1, [63, 185, 80], { x: -0.36 + n * 0.18, y: -0.5, z: -0.28 })),
      ),
    ),
    busyBuild([
      busyBox(1.4, 0.2, 1.4, BUSY_PLATE, { lie: true, z: 0.1 }),
      busyBox(1.0, 0.05, 0.62, [22, 60, 44], { lie: true, y: 0.18, z: -0.1 }),
      busyBox(0.56, 0.03, 0.26, [86, 211, 100], { lie: true, y: 0.18, z: -0.15, glow: true }),
      busyCylinder(0.11, 0.05, BUSY_BLUE, { lie: true, x: -0.3, y: -0.4, z: -0.1 }),
      busyCylinder(0.11, 0.05, [248, 81, 73], { lie: true, x: 0.3, y: -0.4, z: -0.1 }),
    ]),
    busyBuild([
      busyBox(0.5, 0.1, 0.5, BUSY_DARK, { y: 0.85 }),
      busyBox(0.1, 0.5, 0.1, BUSY_DARK, { y: 0.38 }),
      busyBox(0.62, 0.52, 1.3, BUSY_PLATE, { y: -0.14 }),
      busyCylinder(0.2, 0.12, BUSY_DARK, { lie: true, y: 0.12, z: -0.65 }),
      busyCylinder(0.11, 0.04, BUSY_BLUE, { lie: true, y: 0.12, z: -0.78, glow: true }),
    ]),
  ];
}
