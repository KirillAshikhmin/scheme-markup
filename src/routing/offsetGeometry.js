/** Общая подготовка смещённого пути до скругления. Планировщик пучка и
 * отрисовка получают одни вершины ПОСЛЕ склейки, митеров и удаления игл.
 * Индекс вершины устойчив к выбору радиуса; объект и исходные edges не меняются. */
export function routingOffsetBendGeometry(edges, { stepDeg = 10, alignRisers = false } = {}) {
  const problems = [];
  const xy = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const zOf = point => Number.isFinite(point.z) ? point.z : null;
  // Минимум наглядности для S-перехода полосы; бюджеты обычных углов
  // проверяются отдельно по реальным соседним вершинам.
  const visualBendMm = 60;
  const joinLimitMm = 4000;
  // Прямые куски одного коридора с общим местом в пучке — одно ребро. Без
  // склейки короткий участок заканчивается раньше, чем кабель доходит до
  // пересечения со своей следующей линией, и путь делает крюк назад.
  const merged = [];
  for (const edge of edges) {
    const [from, to, offsetMm, bendMm = 0] = edge;
    const previous = merged.at(-1);
    if (previous) {
      const [prevFrom, prevTo, prevOffset, prevBend = 0] = previous;
      const prevLength = xy(prevFrom, prevTo);
      const nextLength = xy(from, to);
      if (prevLength > 1e-6 && nextLength > 1e-6 && Math.abs(prevOffset - offsetMm) < 1e-6 && xy(prevTo, from) < 1e-6) {
        const prevDir = { x: (prevTo.x - prevFrom.x) / prevLength, y: (prevTo.y - prevFrom.y) / prevLength };
        const nextDir = { x: (to.x - from.x) / nextLength, y: (to.y - from.y) / nextLength };
        const heights = [prevFrom.z, prevTo.z, from.z, to.z];
        const flatUnknown = heights.every(value => !Number.isFinite(value));
        const sameSlope = heights.every(Number.isFinite) && Math.abs(prevTo.z - from.z) < 1e-6 &&
          Math.abs((prevTo.z - prevFrom.z) / prevLength - (to.z - from.z) / nextLength) < 1e-9;
        if (prevDir.x * nextDir.x + prevDir.y * nextDir.y > 0.998 && (flatUnknown || sameSlope)) {
          merged[merged.length - 1] = [prevFrom, to, prevOffset, Math.max(prevBend, bendMm)];
          continue;
        }
      }
    }
    merged.push([from, to, offsetMm, bendMm]);
  }
  const parts = [];
  let prevDir = null;
  for (let edgeIndex = 0; edgeIndex < merged.length; edgeIndex += 1) {
    const [from, to, offsetMm, bendMm = 0] = merged[edgeIndex];
    const length = xy(from, to);
    if (length < 1e-6) {
      // Спуск/подъём по стене: направление в плане берётся у соседнего
      // горизонтального ребра, смещение — тем же рядом.
      let dir = prevDir;
      if (!dir) {
        for (let next = edgeIndex + 1; next < merged.length; next += 1) {
          const [nextFrom, nextTo] = merged[next];
          const nextLength = xy(nextFrom, nextTo);
          if (nextLength > 1e-6) { dir = { x: (nextTo.x - nextFrom.x) / nextLength, y: (nextTo.y - nextFrom.y) / nextLength }; break; }
        }
      }
      const nx = dir ? -dir.y : 0, ny = dir ? dir.x : 0;
      const previousZ = parts.at(-1)?.b.z;
      const zFrom = zOf(from) ?? previousZ ?? null;
      const zTo = zOf(to) ?? zFrom;
      parts.push({ a: { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zFrom },
        b: { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z: zTo },
        dir: null, bend: bendMm, offset: offsetMm, vertical: true });
      continue;
    }
    const nx = -(to.y - from.y) / length, ny = (to.x - from.x) / length;
    const previousZ = parts.at(-1)?.b.z;
    const z = zOf(to) ?? zOf(from) ?? previousZ ?? null;
    const dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    parts.push({ a: { x: from.x + nx * offsetMm, y: from.y + ny * offsetMm, z: zOf(from) ?? z },
      b: { x: to.x + nx * offsetMm, y: to.y + ny * offsetMm, z },
      dir, bend: bendMm, offset: offsetMm, vertical: false });
    prevDir = dir;
  }
  // При зеркальной передаче места между рядами подъём на прямоугольном
  // углу проходит через пересечение двух реальных полос. Одна нормаль входа
  // добавляла на потолке S-переход вместо передачи на противоположную сторону.
  // Существующее ведение по одной стороне и отдельно заданную смену места
  // (разные величины offset) оставляем без автоматического переноса подъёма.
  for (let first = 1; first + 1 < parts.length; first++) {
    if (!parts[first].vertical) continue;
    let last = first;
    while (last + 1 < parts.length && parts[last + 1].vertical) last++;
    const before = parts[first - 1], after = parts[last + 1];
    if (!before.dir || !after?.dir) { first = last; continue; }
    const cross = before.dir.x * after.dir.y - before.dir.y * after.dir.x;
    const directionZ = Math.sign(parts[last].b.z - parts[first].a.z);
    const continuousRiser = directionZ && Number.isFinite(before.b.z) && Number.isFinite(after.a.z) &&
      Math.abs(before.b.z - parts[first].a.z) < 1e-6 && Math.abs(after.a.z - parts[last].b.z) < 1e-6 &&
      parts.slice(first, last + 1).every((part, i, group) => Number.isFinite(part.a.z) && Number.isFinite(part.b.z) &&
        (part.b.z - part.a.z) * directionZ >= 0 && (!i || Math.abs(group[i - 1].b.z - part.a.z) < 1e-6));
    const offset = Math.abs(before.offset);
    const samePlace = before.offset * after.offset < 0 && Math.abs(Math.abs(after.offset) - offset) < 1e-6 &&
      parts.slice(first, last + 1).every(part => Math.abs(Math.abs(part.offset) - offset) < 1e-6);
    const corner = merged[first][0];
    const sharedAxis = [merged[first - 1][1], ...merged.slice(first, last + 1).flatMap(edge => edge.slice(0, 2)), merged[last + 1][0]]
      .every(p => xy(p, corner) < 1e-6);
    // Продолжение ряда выхода по вертикали. У отдельно заданного
    // места подъёма, не совпадающего с выходом, приоритет над подбором.
    const continues = alignRisers && Math.abs(after.offset) > 1e-6 &&
      parts.slice(first, last + 1).every(part => Math.abs(part.offset - after.offset) < 1e-6);
    if (!continuousRiser || !(samePlace || continues) || !sharedAxis || Math.abs(Math.abs(cross) - 1) > 1e-9) { first = last; continue; }
    const dx = after.a.x - before.a.x, dy = after.a.y - before.a.y;
    const incoming = (dx * after.dir.y - dy * after.dir.x) / cross;
    const outgoing = (dx * before.dir.y - dy * before.dir.x) / cross;
    if (incoming < 0 || incoming > xy(before.a, before.b) + joinLimitMm ||
        outgoing < -joinLimitMm || outgoing > xy(after.a, after.b)) { first = last; continue; }
    if (!samePlace) {
      const radius = Math.max(before.bend, after.bend, parts[first].bend, parts[last].bend);
      if (incoming < radius || xy(after.a, after.b) - outgoing < radius ||
          Math.abs(parts[last].b.z - parts[first].a.z) < 2 * radius) { first = last; continue; }
    }
    const at = { x: before.a.x + before.dir.x * incoming, y: before.a.y + before.dir.y * incoming };
    Object.assign(before.b, at);
    Object.assign(after.a, at);
    for (let i = first; i <= last; i++) { Object.assign(parts[i].a, at); Object.assign(parts[i].b, at); }
    first = last;
  }
  // Короткое осевое ребро между двумя полосами может быть меньше их
  // смещения. Если сами полосы пересекаются внутри обоих участков, стыкуем
  // их в этой точке: обход такого ребра иначе разворачивает кабель на себя.
  for (let i = 1; i + 1 < parts.length; i++) {
    const before = parts[i - 1], middle = parts[i], after = parts[i + 1];
    if (before.vertical || middle.vertical || after.vertical || !before.dir || !after.dir) continue;
    const height = before.a.z;
    if (![before.b.z, middle.a.z, middle.b.z, after.a.z, after.b.z].every(z => Number.isFinite(z) && Math.abs(z - height) < 1e-6)) continue;
    if (xy(middle.a, middle.b) >= Math.max(Math.abs(before.offset), Math.abs(after.offset), Math.abs(middle.offset)) - 1e-6) continue;
    const den = before.dir.x * after.dir.y - before.dir.y * after.dir.x;
    if (Math.abs(den) < 1e-9) {
      // Малый поперечный dogleg оси между параллельными ногами не задаёт
      // два монтажных поворота. Его offset иначе создаёт встречные 90°
      // длиной в несколько миллиметров. Соединяем реальные полосы S-дугами.
      if (before.dir.x * after.dir.x + before.dir.y * after.dir.y > 1 - 1e-9 &&
          Math.abs((after.a.x - before.b.x) * before.dir.x + (after.a.y - before.b.y) * before.dir.y) < 1e-6) {
        // Смещения могут расширять реальный поперечный участок: если на
        // нём помещаются оба поворота, не стираем заданную полосу. Малые
        // ступеньки, где два паспортных угла не помещаются, остаются S-подводом.
        const radius = Math.max(before.bend, middle.bend, after.bend);
        if (xy(before.b, after.a) > 2 * radius + 1e-6) continue;
        before.bend = after.bend = radius;
        parts.splice(i, 1);
        i--;
      }
      continue;
    }
    const dx = after.a.x - before.a.x, dy = after.a.y - before.a.y;
    const first = (dx * after.dir.y - dy * after.dir.x) / den;
    const second = (dx * before.dir.y - dy * before.dir.x) / den;
    if (first < -1e-6 || first > xy(before.a, before.b) + 1e-6 || second < -1e-6 || second > xy(after.a, after.b) + 1e-6) continue;
    const at = { x: before.a.x + before.dir.x * first, y: before.a.y + before.dir.y * first, z: height };
    before.b = at;
    after.a = at;
    parts.splice(i, 1);
    i--;
  }
  // Смена полосы у подъёма/спуска распределяется на горизонтальной ноге,
  // а не отдельным миллиметровым 90° у вертикали. Нулевая касательная даёт
  // существующему S-переходу только реальный доступный участок; оба конца
  // и положение вертикали остаются прежними. Сам пространственный угол
  // пока не скругляется — его нулевой радиус явно диагностируется.
  for (let i = 1; i < parts.length; i++) {
    const previous = parts[i - 1], part = parts[i];
    if (previous.vertical === part.vertical || xy(previous.b, part.a) < 1e-6 ||
        !Number.isFinite(previous.b.z) || Math.abs(previous.b.z - part.a.z) > 1e-6) continue;
    const horizontal = previous.vertical ? part : previous;
    if (!horizontal.dir || Math.abs(horizontal.a.z - horizontal.b.z) > 1e-6) continue;
    const dir = horizontal.dir;
    const along = (part.a.x - previous.b.x) * dir.x + (part.a.y - previous.b.y) * dir.y;
    if (!previous.vertical && Math.abs(along) > 1e-6) continue;
    if (previous.vertical) part.a = { ...part.a, x: part.a.x - dir.x * along, y: part.a.y - dir.y * along };
    const at = previous.vertical ? previous.b : part.a;
    const minimum = Math.max(previous.bend || 0, part.bend || 0);
    const tangent = { a: { ...at }, b: { ...at }, dir, bend: minimum, offset: horizontal.offset, vertical: false };
    parts.splice(i, 0, tangent);
    problems.push({ point: { ...at }, requiredMm: minimum, drawnMm: 0, reason: 'spatialBend' });
    i++;
  }
  // Стык смещённых линий: митер — последняя точка предыдущего ребра
  // продлевается до пересечения двух смещённых линий. Кабель проходит угол
  // по своей линии, а не огибает ось. Если пересечение далеко или позади,
  // остаётся короткий прямой переход.
  const points = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (index === 0) { points.push({ ...part.a, bend: part.bend }, { ...part.b, bend: part.bend }); continue; }
    const previous = parts[index - 1];
    const last = points[points.length - 1];
    if (previous.dir && part.dir && previous.dir.x * part.dir.x + previous.dir.y * part.dir.y < -0.9) last.keep = true;
    // Две параллельные полосы соединяем двумя касательными дугами, если
    // вдоль прямой хватает места. Иначе короткая ступенька обрезала радиус
    // и рисовала встречные повороты у каждого кабеля пучка.
    if (!part.vertical && !previous.vertical && part.dir && previous.dir && points.length >= 2 &&
        previous.dir.x * part.dir.x + previous.dir.y * part.dir.y > 1 - 1e-9 &&
        [previous.a.z, previous.b.z, part.a.z, part.b.z].every(z => Math.abs((z ?? 0) - (part.a.z ?? 0)) < 1e-6)) {
      const u = part.dir, normal = { x: -u.y, y: u.x };
      const dx = part.a.x - last.x, dy = part.a.y - last.y;
      const along = dx * u.x + dy * u.y;
      const lateral = dx * normal.x + dy * normal.y;
      const distance = Math.abs(lateral), radius = Math.max(visualBendMm, previous.bend || 0, part.bend || 0);
      const turn = Math.acos(Math.max(-1, 1 - Math.min(distance, 2 * radius) / (2 * radius)));
      const length = 2 * radius * Math.sin(turn);
      const beforePoint = points[points.length - 2];
      let beforeAvailable = (last.x - beforePoint.x) * u.x + (last.y - beforePoint.y) * u.y;
      let afterAvailable = (part.b.x - part.a.x) * u.x + (part.b.y - part.a.y) * u.y;
      const forwardLegs = beforeAvailable >= -1e-6 && afterAvailable >= -1e-6;
      // S-подвод не вправе занять место паспортного угла на соседнем
      // ребре. Учитываем также будущий митер: offset следующей полосы
      // может укоротить ногу ещё до скругления этого угла.
      const prior = points[points.length - 3];
      if (prior && !beforePoint.noRound && xy(prior, beforePoint) > 1e-6 &&
          Math.abs((prior.z ?? 0) - (beforePoint.z ?? 0)) < 1e-6) {
        const incoming = { x: (beforePoint.x - prior.x) / xy(prior, beforePoint),
          y: (beforePoint.y - prior.y) / xy(prior, beforePoint) };
        const dot = incoming.x * u.x + incoming.y * u.y;
        if (dot > -1 + 1e-9) beforeAvailable -= (beforePoint.bend || 0) * Math.tan(Math.acos(Math.min(1, dot)) / 2);
      }
      const next = parts[index + 1];
      if (next?.dir && !next.vertical &&
          [part.a.z, part.b.z, next.a.z, next.b.z].every(z => Math.abs((z ?? 0) - (part.a.z ?? 0)) < 1e-6)) {
        const den = u.x * next.dir.y - u.y * next.dir.x;
        if (Math.abs(den) > 1e-9) {
          const dx = next.a.x - part.a.x, dy = next.a.y - part.a.y;
          const alongNext = (dx * next.dir.y - dy * next.dir.x) / den;
          const at = { x: part.a.x + u.x * alongNext, y: part.a.y + u.y * alongNext };
          if (alongNext > -1e-6 && xy(part.b, at) <= joinLimitMm) {
            const dot = u.x * next.dir.x + u.y * next.dir.y;
            afterAvailable = alongNext - Math.max(part.bend || 0, next.bend || 0) * Math.tan(Math.acos(Math.max(-1, Math.min(1, dot))) / 2);
          }
        }
      }
      beforeAvailable = Math.max(0, beforeAvailable);
      afterAvailable = Math.max(0, afterAvailable);
      if (forwardLegs && Math.abs(along) < 1e-6 && distance > 1e-6 && length <= beforeAvailable + afterAvailable + 1e-6) {
        const before = Math.max(length - afterAvailable, Math.min(length / 2, beforeAvailable));
        const start = { x: last.x - u.x * before, y: last.y - u.y * before };
        const sign = Math.sign(lateral), steps = Math.max(2, Math.ceil(turn / (stepDeg * Math.PI / 180)));
        const add = (forward, across) => ({ x: start.x + u.x * forward + normal.x * across * sign,
          y: start.y + u.y * forward + normal.y * across * sign, z: last.z, bend: 0, noRound: true });
        points[points.length - 1] = add(0, 0);
        for (let step = 1; step <= steps; step++) {
          const angle = turn * step / steps;
          points.push(add(radius * Math.sin(angle), radius * (1 - Math.cos(angle))));
        }
        if (distance > 2 * radius) points.push(add(radius, distance - radius));
        for (let step = 1; step <= steps; step++) {
          const angle = turn * (steps - step) / steps;
          points.push(add(length - radius * Math.sin(angle), distance - radius * (1 - Math.cos(angle))));
        }
        points.push({ ...part.b, bend: part.bend });
        continue;
      }
      if (distance > 1e-6 && Math.abs(along) < 1e-6) problems.push({
        point: { x: last.x, y: last.y, z: last.z }, requiredMm: Math.max(previous.bend || 0, part.bend || 0),
        drawnMm: 0, reason: 'offsetTransition', requiredLengthMm: length,
        deficitMm: Math.max(0, length - beforeAvailable - afterAvailable),
        availableLengthMm: Math.max(0, beforeAvailable) + Math.max(0, afterAvailable),
      });
    }
    let mitred = false;
    if (!part.vertical && !previous.vertical && part.dir && previous.dir &&
        [previous.a.z, previous.b.z, part.a.z, part.b.z].every(z => Math.abs((z ?? 0) - (part.a.z ?? 0)) < 1e-6)) {
      const denominator = previous.dir.x * part.dir.y - previous.dir.y * part.dir.x;
      if (Math.abs(denominator) > 1e-9) {
        const qx = part.a.x - previous.a.x;
        const qy = part.a.y - previous.a.y;
        const along = (qx * part.dir.y - qy * part.dir.x) / denominator;
        const at = { x: previous.a.x + previous.dir.x * along, y: previous.a.y + previous.dir.y * along };
        if (Number.isFinite(at.x) && Number.isFinite(at.y) && along > -1e-6 && xy(last, at) <= joinLimitMm) {
          points[points.length - 1] = { x: at.x, y: at.y, z: part.a.z ?? last.z, bend: Math.max(previous.bend || 0, part.bend || 0) };
          mitred = true;
        }
      }
    }
    if (!mitred) {
      // Стык без митера: подходим к линии следующего ребра по нормали к ней.
      // Прямая диагональ через полосу назад заменяется коротким прямым
      // подводом — линии остаются ровными, без пересекающих пучок диагоналей.
      let joined = false;
      if (part.dir) {
        const foot = { x: part.a.x + part.dir.x * ((last.x - part.a.x) * part.dir.x + (last.y - part.a.y) * part.dir.y),
          y: part.a.y + part.dir.y * ((last.x - part.a.x) * part.dir.x + (last.y - part.a.y) * part.dir.y) };
        const along = (foot.x - part.a.x) * part.dir.x + (foot.y - part.a.y) * part.dir.y;
        const laneLength = xy(part.a, part.b);
        if (along >= -1e-6 && along <= laneLength + 1e-6 && xy(last, foot) <= joinLimitMm) {
          if (xy(last, foot) > 1e-6) points.push({ ...foot, z: part.a.z, bend: part.bend });
          points.push({ ...part.b, bend: part.bend });
          joined = true;
        }
      }
      if (!joined) {
        if (xy(last, part.a) > 1e-6) points.push({ ...part.a, bend: part.bend });
        points.push({ ...part.b, bend: part.bend });
      }
    } else {
      points.push({ ...part.b, bend: part.bend });
    }
  }
  // Потолок — только горизонтали и вертикали: диагональный подвод между
  // двумя линиями заменяется прямым углом. Порядок ног выбирается по
  // направлению подхода, чтобы поворот остался один, а не два встречных.
  const orthogonal = [];
  const axisAligned = (a, b) => Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6;
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (!orthogonal.length) { orthogonal.push(point); continue; }
    const last = orthogonal[orthogonal.length - 1];
    const dx = point.x - last.x, dy = point.y - last.y;
    if (Math.abs(dx) > 1e-6 && Math.abs(dy) > 1e-6) {
      // Прямой угол ставим только между осевыми линиями. Если сам маршрут
      // здесь наклонный (диагональный участок объекта), подвод повторяет
      // его направление: иначе на стыке появляются иглы и развороты.
      const previous = points[index - 2] || null;
      const next = points[index + 1] || null;
      const previousAxis = !previous || axisAligned(previous, last);
      const nextAxis = !next || axisAligned(point, next);
      if (previousAxis && nextAxis) {
        const previousHorizontal = previous ? Math.abs(last.y - previous.y) < 1e-6 : Math.abs(dx) >= Math.abs(dy);
        orthogonal.push(previousHorizontal
          ? { x: point.x, y: last.y, z: point.z, bend: point.bend }
          : { x: last.x, y: point.y, z: point.z, bend: point.bend });
      }
    }
    orthogonal.push(point);
  }
  // Прямой угол мог сам создать короткую иглу (маленькая нога подвода).
  // Повторяем чистку уже по ортогональным точкам — тогда на плане не
  // остаётся даже миллиметрового разворота.
  const straight = [];
  for (const point of orthogonal) {
    while (straight.length >= 2) {
      const first = straight[straight.length - 2], middle = straight[straight.length - 1];
      if (middle.keep) break;
      if (Math.abs((first.z ?? 0) - (middle.z ?? 0)) > 1e-6 || Math.abs((point.z ?? 0) - (middle.z ?? 0)) > 1e-6) break;
      const lengthIn = xy(first, middle), lengthOut = xy(middle, point);
      if (lengthIn < 1e-6 || lengthOut < 1e-6) break;
      const inDir = { x: (middle.x - first.x) / lengthIn, y: (middle.y - first.y) / lengthIn };
      const outDir = { x: (point.x - middle.x) / lengthOut, y: (point.y - middle.y) / lengthOut };
      if (inDir.x * outDir.x + inDir.y * outDir.y >= -0.9 || Math.min(lengthIn, lengthOut) >= 250) break;
      straight.pop();
    }
    const last = straight[straight.length - 1];
    if (!last || xy(last, point) > 0.5 || Math.abs((last.z ?? 0) - (point.z ?? 0)) > 0.5) straight.push(point);
  }
  // Скругление вершин: дуга радиуса изгиба между точками касания на двух
  // сторонах угла. Разворот (180°) дугой не скругляется — там своя петля.
  const turns = straight.map((vertex, index) => {
    if (index === 0 || index === straight.length - 1 || vertex.noRound) return null;
    const previous = straight[index - 1], next = straight[index + 1];
    const changingHeight = Math.abs((previous.z ?? 0) - (vertex.z ?? 0)) > 1e-6 || Math.abs((next.z ?? 0) - (vertex.z ?? 0)) > 1e-6;
    // Подъём или спуск на прямой трассе лежит в продольной плоскости.
    // Для одновременного изменения направления в плане оставляем диагностику.
    if (changingHeight) {
      const axes = ['x', 'y', 'z'];
      const incoming = axes.map(axis => (vertex[axis] ?? 0) - (previous[axis] ?? 0));
      const outgoing = axes.map(axis => (next[axis] ?? 0) - (vertex[axis] ?? 0));
      const before = Math.hypot(...incoming), after = Math.hypot(...outgoing);
      const dot = before > 1e-6 && after > 1e-6
        ? incoming.reduce((sum, value, axis) => sum + value * outgoing[axis], 0) / (before * after) : 1;
      if (dot > 1 - 1e-9) return null;
      const axial = (direction, length) => Math.max(...direction.map(Math.abs)) >= length * (1 - 1e-9);
      const runIn = xy(previous, vertex); const runOut = xy(vertex, next);
      const ramp = runIn > 1e-6 && runOut > 1e-6 && dot > -0.99 &&
        incoming[0] * outgoing[0] + incoming[1] * outgoing[1] >= runIn * runOut * (1 - 1e-9);
      if (ramp || (Math.abs(dot) < 1e-9 && axial(incoming, before) && axial(outgoing, after))) {
        if (!(vertex.bend > 0)) return null;
        const unit = (direction, length) => ({ x: direction[0] / length, y: direction[1] / length, z: direction[2] / length });
        return { index, point: { x: vertex.x, y: vertex.y, z: vertex.z }, spatial: true,
          inDir: unit(incoming, before), outDir: unit(outgoing, after), halfTurn: ramp ? Math.tan(Math.acos(dot) / 2) : 1, minimumMm: vertex.bend, beforeMm: before, afterMm: after };
      }
      if (vertex.bend > 0 && !problems.some(problem => problem.reason === 'spatialBend' &&
          xy(problem.point, vertex) < 1e-6 && Math.abs((problem.point.z ?? 0) - (vertex.z ?? 0)) < 1e-6 &&
          problem.requiredMm >= vertex.bend)) problems.push({ point: { x: vertex.x, y: vertex.y, z: vertex.z },
        requiredMm: vertex.bend, drawnMm: 0, reason: 'spatialBend' });
      return null;
    }
    const lengthIn = xy(previous, vertex);
    const lengthOut = xy(vertex, next);
    if (lengthIn < 1e-6 || lengthOut < 1e-6) return null;
    const inDir = { x: (vertex.x - previous.x) / lengthIn, y: (vertex.y - previous.y) / lengthIn };
    const outDir = { x: (next.x - vertex.x) / lengthOut, y: (next.y - vertex.y) / lengthOut };
    const dot = inDir.x * outDir.x + inDir.y * outDir.y;
    const cross = inDir.x * outDir.y - inDir.y * outDir.x;
    if (dot > 1 - 1e-9) return null;
    if (dot < -0.99 || Math.abs(cross) < 1e-9) {
      if (vertex.bend > 0) problems.push({ point: { x: vertex.x, y: vertex.y, z: vertex.z }, requiredMm: vertex.bend, drawnMm: 0 });
      return null;
    }
    const halfTurn = Math.tan(Math.acos(Math.max(-1, Math.min(1, dot))) / 2);
    return { index, point: { x: vertex.x, y: vertex.y, z: vertex.z },
      turn: cross > 0 ? 'left' : 'right', inDir, outDir, cross, halfTurn,
      minimumMm: vertex.bend || 0, beforeMm: lengthIn, afterMm: lengthOut };
  });
  // Пространственную дугу вводим только целиком, без уменьшения паспортного
  // радиуса и без вытеснения соседнего изгиба. При дефиците оставляем
  // исходный стык с явной диагностикой, а не короткую дугу с новым пересечением.
  const rejected = turns.filter(bend => bend?.spatial && (
    bend.beforeMm + 1e-6 < bend.minimumMm * bend.halfTurn + (turns[bend.index - 1]?.minimumMm || 0) * (turns[bend.index - 1]?.halfTurn || 0) ||
    bend.afterMm + 1e-6 < bend.minimumMm * bend.halfTurn + (turns[bend.index + 1]?.minimumMm || 0) * (turns[bend.index + 1]?.halfTurn || 0)
  ));
  // Вычисляем дефицит до исключения соседей, иначе у второй дуги
  // исчезает уже занятое первой место.
  for (const bend of rejected) {
    if (!problems.some(problem => problem.reason === 'spatialBend' &&
        xy(problem.point, bend.point) < 1e-6 && Math.abs((problem.point.z ?? 0) - bend.point.z) < 1e-6 &&
        problem.requiredMm >= bend.minimumMm)) {
      const reserve = other => other ? other.minimumMm * other.halfTurn : 0;
      const deficitMm = Math.max(0, reserve(bend) + reserve(turns[bend.index - 1]) - bend.beforeMm,
        reserve(bend) + reserve(turns[bend.index + 1]) - bend.afterMm);
      problems.push({ point: { ...bend.point }, requiredMm: bend.minimumMm, drawnMm: 0, reason: 'spatialBend', deficitMm });
    }
  }
  for (const bend of rejected) turns[bend.index] = null;
  return { straight, turns, problems };
}
