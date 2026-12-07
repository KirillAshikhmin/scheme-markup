import test from 'node:test';
import assert from 'node:assert/strict';
import { assessRoutingCorridors } from './helpers/corridorAssessment.js';

const p = (x, y, z = 2700) => ({ x, y, z });
const cable = (id, points, extra = {}) => ({ id, diameterMm: 10, pieces: [{ schemeId: '1', points }], ...extra });
const check = (paths, options = {}) => assessRoutingCorridors(paths, { separation: () => ({ distanceMm: 300 }), ...options });

test('пространственное расстояние и физический зазор считаются по проложенным линиям', () => {
  const result = check([cable('power', [p(0, 0), p(1000, 0)]), cable('signal', [p(0, 100, 2740), p(1000, 100, 2740)])]);
  assert.equal(result.complete, true);
  assert.equal(result.problems.length, 1);
  assert.ok(Math.abs(result.problems[0].distanceMm - Math.hypot(100, 40)) < 1e-6);
  assert.ok(Math.abs(result.problems[0].clearanceMm - (Math.hypot(100, 40) - 10)) < 1e-6);
  assert.deepEqual(result.problems[0].cableIds, ['power', 'signal']);
});

test('пересечение оболочек обнаруживается при нулевом требовании разделения', () => {
  const result = check([cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 8), p(1000, 8)])], { separation: () => ({ distanceMm: 0 }) });
  assert.equal(result.complete, true);
  assert.equal(result.problems.length, 1);
  assert.equal(result.problems[0].clearanceMm, -2);
  assert.equal(result.problems[0].overlap, true);
});

test('кабели могут прилегать друг к другу при нулевом требовании разделения', () => {
  const result = check([cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 10), p(1000, 10)])], { separation: () => ({ distanceMm: 0 }) });
  assert.equal(result.complete, true);
  assert.deepEqual(result.problems, [], 'касание оболочек без их пересечения допустимо в заданных условиях');
});

test('для разных пар систем применяются их собственные проектные расстояния', () => {
  const paths = [cable('power', [p(0, 0), p(1000, 0)], { system: 'power' }),
    cable('dali', [p(0, 50), p(1000, 50)], { system: 'dali' }),
    cable('signal', [p(0, 200), p(1000, 200)], { system: 'signal' })];
  const result = check(paths, { separation: (a, b) => ({
    distanceMm: [a.system, b.system].includes('signal') ? 300 : 0,
  }) });
  assert.equal(result.complete, true);
  assert.equal(result.problems.length, 2);
  assert.ok(result.problems.every(row => row.cableIds.includes('signal')));
});

test('несколько пространственно удалённых мест одной пары остаются разными', () => {
  const a = cable('1', [p(0, 0), p(2000, 0)]);
  const b = cable('2', [p(100, -500), p(100, 500), p(1800, 500), p(1800, -500)]);
  const result = check([a, b], { separation: () => ({ distanceMm: 20 }) });
  assert.equal(result.complete, true);
  assert.equal(result.problems.length, 2);
  assert.ok(Math.abs(result.problems[0].pointMm.x - result.problems[1].pointMm.x) > 1000);
});

test('большие почти параллельные отрезки не теряют пересечение', () => {
  const a = cable('1', [p(0, 0), p(1e8, 1)]);
  const b = cable('2', [p(0, 1), p(1e8, 0)]);
  const result = check([a, b], { separation: () => ({ distanceMm: 1 }) });
  assert.equal(result.complete, true);
  assert.ok(result.problems[0].distanceMm < 1e-5);
});

test('отсутствие диаметра и неизвестное правило не превращают частичную проверку в успех', () => {
  const unknown = cable('1', [p(0, 0), p(1000, 0)], { diameterMm: null });
  const other = cable('2', [p(0, 100), p(1000, 100)]);
  const result = check([unknown, other], { separation: () => ({ distanceMm: null }) });
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('diameterMissing'));
  assert.ok(result.reasons.includes('separationMissing'));
  assert.ok(!result.problems.some(row => row.clearanceMm != null));
});

test('исчерпание бюджета не объявляет частичный результат полным', () => {
  const result = check([cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 100), p(1000, 100)])], { maxChecks: 0 });
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('budget'));
});

test('перебор кандидатов тоже ограничен, даже если точных сравнений не выполнено', () => {
  const result = check([cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 100), p(1000, 100)])], { maxCandidates: 0 });
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('budget'));
});

test('ограничение входной геометрии не позволяет скрыть неполный расчёт', () => {
  const result = check([cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 100), p(1000, 100)])], { maxEdges: 1 });
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('budget'));
});

test('пространственный отбор не перебирает далёкое начало длинного коридора', () => {
  const first = Array.from({ length: 251 }, (_, i) => p(i * 100, 0));
  const second = Array.from({ length: 251 }, (_, i) => p(i * 100, 100));
  const result = check([cable('1', first), cable('2', second)], {
    separation: () => ({ distanceMm: 110 }), maxCandidates: 2000,
  });
  assert.equal(result.complete, true);
  assert.ok(result.candidates < 2000);
});

test('этажи разделены, одинаковые идентификаторы не принимаются', () => {
  const a = cable('1', [p(0, 0), p(1000, 0)]);
  const b = cable('2', [p(0, 0), p(1000, 0)], { pieces: [{ schemeId: '2', points: [p(0, 0), p(1000, 0)] }] });
  assert.deepEqual(check([a, b]).problems, []);
  const invalid = check([a, { ...b, id: '1' }]);
  assert.equal(invalid.complete, false);
  assert.ok(invalid.reasons.includes('input'));
});

test('разные схемы не требуют правила пары внутри ограниченного расчёта этажа', () => {
  const first = cable('1', [p(0, 0), p(1000, 0)], { diameterMm: null });
  const second = cable('2', [p(0, 0), p(1000, 0)], { pieces: [{ schemeId: '2', points: [p(0, 0), p(1000, 0)] }] });
  const result = check([first, second], { separation: () => ({ distanceMm: null }) });
  assert.equal(result.scope, 'sameSchemeOnly');
  assert.equal(result.complete, true);
  assert.deepEqual(result.problems, []);
});

test('индекс совпадает с независимым перебором прямых отрезков', () => {
  let seed = 6391;
  const random = maximum => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % maximum; };
  const paths = Array.from({ length: 60 }, (_, i) => {
    const x = random(2000), length = 20 + random(1000), y = random(300), z = 2700 + random(100);
    const horizontal = random(11) < 5;
    return cable(String(i + 1), [p(x, y, z), horizontal ? p(x + length, y, z) : p(x, y + length, z)]);
  });
  const result = check(paths, { separation: () => ({ distanceMm: 35 }) });
  assert.equal(result.complete, true);
  const expected = new Set();
  for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
    const [a, b] = paths[i].pieces[0].points, [c, d] = paths[j].pieces[0].points;
    const gapX = Math.max(0, Math.min(c.x, d.x) - Math.max(a.x, b.x), Math.min(a.x, b.x) - Math.max(c.x, d.x));
    const gapY = Math.max(0, Math.min(c.y, d.y) - Math.max(a.y, b.y), Math.min(a.y, b.y) - Math.max(c.y, d.y));
    if (Math.hypot(gapX, gapY, a.z - c.z) < 35 - 1e-6) expected.add([paths[i].id, paths[j].id].join('/'));
  }
  assert.deepEqual(new Set(result.problems.map(row => row.cableIds.join('/'))), expected);
});

test('фильтр пары ограничивает область проверки явно выбранными кабелями', () => {
  const paths = [cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 8), p(1000, 8)]), cable('3', [p(0, 16), p(1000, 16)])];
  const result = check(paths, { includePair: (a, b) => [a.id, b.id].includes('1') });
  assert.equal(result.complete, true);
  assert.ok(result.problems.every(row => row.cableIds.includes('1')));
  assert.equal(result.problems.length, 2);
});

test('невыбранный кабель без диаметра не делает выбранную проверку неполной', () => {
  const paths = [cable('1', [p(0, 0), p(1000, 0)]), cable('2', [p(0, 8), p(1000, 8)]),
    cable('3', [p(0, 16), p(1000, 16)], { diameterMm: null })];
  const result = check(paths, { includePair: (a, b) => ![a.id, b.id].includes('3') });
  assert.equal(result.complete, true);
  assert.equal(result.problems.length, 1);
});

test('повреждённая геометрия активного пути возвращает неполноту без исключения', () => {
  const paths = [cable('1', [p(0, 0), p(1000, 0)], { pieces: {} }), cable('2', [p(0, 8), p(1000, 8)])];
  const result = check(paths);
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('input'));
});

test('переполнение координат не считается успешной проверкой', () => {
  const paths = [cable('1', [p(-1e308, 0), p(1e308, 0)]), cable('2', [p(0, 0), p(1000, 0)])];
  const result = check(paths);
  assert.equal(result.complete, false);
  assert.ok(result.reasons.includes('input'));
});
