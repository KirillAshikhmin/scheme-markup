// Модальное ожидание: тёмный фон, по центру крутится модель оборудования,
// после полного оборота — следующая, рядом меняются подсказки. Тем же набором
// моделей и подсказок встречает заставка загрузки страницы (`splash.html`);
// здесь они живут в сборке, потому что поверхность уже открыта.
//
// Окно показывает не «зависание»: работа, ради которой его подняли, должна
// идти в стороне (поток проверки или расчёта), иначе кадр замер бы вместе с
// интерфейсом.
import { strings } from "../strings.js";

const BUSY_TURN_SECONDS = (Math.PI * 2) / 1.55;
const BUSY_PHRASE_MS = 1500;
const BUSY_LIGHT = [0.35, 0.8, -0.48];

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
const BUSY_MODELS = [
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

function busyCalm() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function busyCreate() {
  const root = document.createElement("div");
  root.className = "busy-overlay";
  root.hidden = true;
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  const card = document.createElement("div");
  card.className = "busy-overlay__card";
  const canvas = document.createElement("canvas");
  canvas.className = "busy-overlay__model";
  canvas.width = 260;
  canvas.height = 260;
  canvas.setAttribute("aria-hidden", "true");
  const phrase = document.createElement("div");
  phrase.className = "busy-overlay__phrase";
  card.append(canvas, phrase);
  root.append(card);
  document.body.append(root);
  const phrases = [...(strings.splash?.steps || [])];
  for (let i = phrases.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [phrases[i], phrases[j]] = [phrases[j], phrases[i]];
  }
  return { root, canvas, phrase, phrases, at: 0, depth: 0, started: 0, frame: 0, timer: 0, calm: busyCalm() };
}

function busyPhrase(state) {
  if (!state.phrases.length) return;
  state.phrase.textContent = state.phrases[state.at % state.phrases.length];
  state.at += 1;
  state.phrase.style.opacity = "1";
}

function busyNextPhrase(state) {
  state.phrase.style.opacity = "0";
  window.setTimeout(() => { if (state.depth > 0) busyPhrase(state); }, 180);
}

function busyPaintModel(state, now) {
  const canvas = state.canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  // Модель меняется ровно после полного оборота: один оборот — одна вещь.
  // rAF передаёт время начала кадра: busyShow может запуститься позже
  // внутри того же кадра. До первого полного кадра прошедшее время — ноль,
  // иначе отрицательный индекс модели роняет анимацию ожидания.
  const elapsed = Math.max(0, (now - state.started) / 1000);
  const slot = Math.floor(elapsed / BUSY_TURN_SECONDS) % BUSY_MODELS.length;
  const inside = (elapsed % BUSY_TURN_SECONDS) / BUSY_TURN_SECONDS;
  const alpha = Math.min(1, inside / 0.12, (1 - inside) / 0.12);
  const turn = state.calm ? 0.6 : elapsed * 1.55;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const tilt = 0.36;
  const tc = Math.cos(tilt);
  const ts = Math.sin(tilt);
  const size = canvas.width;
  const drawn = [];
  for (const face of BUSY_MODELS[slot]) {
    const points = [];
    let depth = 0;
    for (const p of face.points) {
      const x = p[0] * cos - p[2] * sin;
      let z = p[0] * sin + p[2] * cos;
      const y = p[1] * tc - z * ts;
      z = p[1] * ts + z * tc;
      points.push([x, y, z]);
      depth += z;
    }
    const a = points[0];
    const b = points[1];
    const c = points[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    if (nz / length > 0) continue;
    const lit = Math.max(0, (nx * BUSY_LIGHT[0] + ny * BUSY_LIGHT[1] + nz * BUSY_LIGHT[2]) / length);
    drawn.push({ points, depth: depth / points.length, color: face.color, shade: face.glow ? 1 : 0.5 + 0.5 * lit });
  }
  drawn.sort((first, second) => second.depth - first.depth);
  ctx.clearRect(0, 0, size, size);
  ctx.globalAlpha = Math.max(0, alpha);
  const scale = size / 3.4;
  for (const item of drawn) {
    ctx.beginPath();
    item.points.forEach((point, index) => {
      const px = size / 2 + point[0] * scale;
      const py = size / 2 - point[1] * scale;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    const tone = "rgb(" + Math.round(item.color[0] * item.shade) + "," + Math.round(item.color[1] * item.shade) + "," + Math.round(item.color[2] * item.shade) + ")";
    ctx.fillStyle = tone;
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function busyTick(state, now) {
  if (state.depth <= 0) return;
  busyPaintModel(state, now);
  state.frame = window.requestAnimationFrame(next => busyTick(state, next));
}

let busyState = null;

/** Показать ожидание. Вызовы складываются: окно уходит, когда счётчик дойдёт
 * до нуля. */
export function busyShow() {
  if (typeof document === "undefined" || !document.body) return;
  if (!busyState) busyState = busyCreate();
  const state = busyState;
  state.depth += 1;
  if (state.depth > 1) return;
  state.started = performance.now();
  state.at = 0;
  state.root.hidden = false;
  state.phrase.style.opacity = "1";
  busyPhrase(state);
  state.timer = window.setInterval(() => busyNextPhrase(state), BUSY_PHRASE_MS);
  state.frame = window.requestAnimationFrame(now => busyTick(state, now));
  window.requestAnimationFrame(() => { if (state.depth > 0) state.root.classList.add("is-open"); });
}

export function busyHide() {
  const state = busyState;
  if (!state) return;
  state.depth = Math.max(0, state.depth - 1);
  if (state.depth > 0) return;
  window.clearInterval(state.timer);
  window.cancelAnimationFrame(state.frame);
  state.root.classList.remove("is-open");
  window.setTimeout(() => { if (state.depth === 0) state.root.hidden = true; }, 180);
}

/** Показать ожидание вокруг работы и снять его, когда работа кончится. */
export async function busyRun(work) {
  busyShow();
  await new Promise(resolve => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)));
  try {
    return await work();
  } finally {
    busyHide();
  }
}
