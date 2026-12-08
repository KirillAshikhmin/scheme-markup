// Счётчик кадров «Объёма»: либо настройкой браузера, либо адресом `?fps` (правка
// без автопилота, 2026-10-25). Частоту кадров на живом телефоне не мерил никто:
// в headless её видно, а у человека в руке — нет. Адрес остаётся быстрой дверью
// замера; выбор в параметрах живёт только в браузере, не в объекте.
//
// Кадр «Объёма» рисуется по событию, а не постоянно (§6.1 карты), поэтому
// «кадров в секунду» — это темп, с которым поле успевает рисовать, пока его
// двигают: интервал между соседними кадрами, а не число кадров за секунду
// простоя. Время кадра — только счёт и вызовы холста в JS; заливку видеокарта
// делает потом, и её видно по темпу: не успевает — кадры реже.
//
// Чистый модуль: часы и узлы приходят снаружи, DOM нет.

/** За какое окно считаются темп и время кадра, мс. */
export const FPS_WINDOW_MS = 1000;
/** Без непрерывного движения длинный интервал считается простоем, мс. */
export const FPS_GAP_MS = 250;

/** Включён ли счётчик по адресу: `?fps`, `?fps=1`, `&fps`, `#fps`. */
export function fpsMeterOn(search = "", hash = "") {
  return /(?:^|[?&#])fps(?:[=&#]|$)/.test(String(search || "")) || /(?:^|[#&])fps(?:[=&]|$)/.test(String(hash || ""));
}

/** Показывать ли счётчик: выбор браузера или прежняя быстрая дверь `?fps`. */
export function fpsMeterShown(shown, search = "", hash = "") {
  return shown === true || fpsMeterOn(search, hash);
}

/**
 * Счётчик: `frame(start, end, polygons, continuous = false)` — кадр рисовался с `start` по `end`
 * (мс одних часов), `read(now)` — `{fps, ms, maxMs, polygons, frames}` за
 * последнее окно. `continuous` отмечает непрерывное движение: даже 1–4 FPS
 * должны оставаться темпом, а не превращаться в простой.
 */
export function createFpsMeter() {
  const frames = [];
  let previous = null;

  function trim(now) {
    while (frames.length > 0 && now - frames[0].end > FPS_WINDOW_MS) frames.shift();
  }

  return {
    frame(start, end, polygons = 0, continuous = false) {
      if (!Number.isFinite(start) || !Number.isFinite(end)) return;
      const gap = previous ? start - previous.start : 0;
      const activeGap = gap > 0 && (gap <= FPS_GAP_MS || (continuous && previous.continuous));
      frames.push({ start, end, gap: activeGap ? gap : 0, ms: Math.max(0, end - start), polygons: Number(polygons) || 0 });
      previous = { start, continuous };
      trim(end);
    },
    read(now) {
      trim(now);
      if (frames.length === 0) return { fps: null, ms: null, maxMs: null, polygons: null, frames: 0 };
      let gaps = 0;
      let span = 0;
      for (const item of frames) {
        const gap = item.gap;
        if (gap > 0) {
          gaps += 1;
          span += gap;
        }
      }
      const total = frames.reduce((sum, item) => sum + item.ms, 0);
      return {
        fps: gaps > 0 ? (1000 * gaps) / span : null,
        ms: total / frames.length,
        maxMs: Math.max(...frames.map((item) => item.ms)),
        polygons: frames[frames.length - 1].polygons,
        frames: frames.length,
      };
    },
  };
}
