// Автоматическая плотность только WebGL-сцены на ходу. Накладки остаются
// в исходной плотности; неподвижный кадр и ручная плотность не меняются.
// Нагрузка измеряется интервалом последовательных кадров, а не временем
// отправки команд JS: видеокарта выполняет их асинхронно.
export function volumeGlResolutionMake() {
  let ratio = null;
  let previous = null;
  let samples = [];
  let cooldown = 0;
  return {
    read({ full = 1, automatic = false, moving = false, time = 0 } = {}) {
      full = Number.isFinite(full) && full > 0 ? full : 1;
      if (!automatic) {
        ratio = null;
        previous = null;
        samples = [];
        cooldown = 0;
        return full;
      }
      ratio = Math.min(full, ratio === null ? full : ratio);
      if (!moving) {
        previous = null;
        samples = [];
        return full;
      }
      const gap = previous === null ? 0 : time - previous;
      previous = time;
      if (cooldown > 0) {
        cooldown -= 1;
        return ratio;
      }
      // Вкладка могла уснуть: такой провал не должен портить выбор плотности.
      if (!(gap > 0) || gap > 1000) return ratio;
      samples.push(gap);
      const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
      let next = ratio;
      if (samples.length >= 3 && mean > 45) {
        // Площадь растёт как квадрат плотности. Шаг 1/4 не даёт холсту
        // переразмечаться из-за каждого колебания времени кадра.
        next = Math.min(full, Math.max(0.5, Math.floor(ratio * Math.sqrt(30 / mean) * 4) / 4));
      } else if (samples.length >= 12 && mean < 22) {
        next = Math.min(full, ratio + 0.25);
      }
      if (next !== ratio) {
        ratio = next;
        samples = [];
        cooldown = 6;
      } else if (samples.length >= 12) samples = [];
      return ratio;
    },
  };
}
