// Сборка везёт код без комментариев (`stripComments`, `stripCssComments` в
// `build.js`) и поток со своей выжимкой словаря (`WORKER_STRINGS`). Разбор
// комментариев — свой, поэтому его сверяет независимый разбор `blankLiterals`:
// у исходника и итога код до пробела один и тот же — выпали только
// комментарии и пробелы, ни одного знака кода, строки или выражения.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {gzipSync} from "node:zlib";

import { WORKER_STRINGS, assertWorkerStrings, pageStringsSource, blankLiterals, buildPage, compactPageCalls, stripComments, stripCssComments, workerBundle, workerStringsSource } from "../build.js";
import { strings, text } from "../src/strings.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");

function files(dir, extension) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(full, extension));
    else if (entry.name.endsWith(extension)) out.push(full);
  }
  return out;
}

// Код без строк, выражений, комментариев и пробелов: что остаётся сравнимым.
const bare = (source) => blankLiterals(source).replace(/\s+/g, "");
// Слова того, что `blankLiterals` гасит: строк, шаблонов, выражений — и
// комментариев, если они есть.
function literals(source) {
  const blank = blankLiterals(source);
  const out = [];
  let run = "";
  for (let i = 0; i < source.length; i += 1) {
    if (blank[i] !== source[i] && !/\s/.test(source[i])) run += source[i];
    else if (run) {
      out.push(run);
      run = "";
    }
  }
  if (run) out.push(run);
  return out;
}

// Слова литералов итога идут в исходнике в том же порядке (между ними там ещё
// слова комментариев): испорченная строка или выражение в исходнике не найдётся.
function inOrder(small, big) {
  let at = 0;
  for (const word of small) {
    while (at < big.length && big[at] !== word) at += 1;
    if (at === big.length) return word;
    at += 1;
  }
  return null;
}

test("каждый модуль src/: без комментариев — тот же код, те же строки и выражения", () => {
  const all = files(SRC, ".js");
  assert.ok(all.length > 100, "модули не нашлись");
  for (const file of all) {
    const source = readFileSync(file, "utf8");
    const stripped = stripComments(source);
    const compact = stripComments(source,true);
    assert.equal(bare(compact),bare(source),relative(ROOT,file));
    assert.equal(inOrder(literals(compact),literals(source)),null,relative(ROOT,file));
    const name = relative(ROOT, file);
    assert.equal(bare(stripped), bare(source), name + ": разбор комментариев задел код");
    assert.equal(inOrder(literals(stripped), literals(source)), null, name + ": строка или выражение испорчены");
    assert.equal(stripComments(stripped), stripped, name + ": разбор неустойчив");
    assert.ok(!/^[ \t]+\S/m.test(stripped.split("`").filter((part, at) => at % 2 === 0).join("")), name + ": остались отступы");
  }
});

test("разбор комментариев: выражения, строки и шаблоны с // и /* остаются, перевод строки в /* */ значим", () => {
  const cases = [
    ['const re = /\\/\\/x/g; // хвост', "const re = /\\/\\/x/g;\n"],
    ['const url = "http://a/*b*/"; /* c */ const n = 1;', 'const url = "http://a/*b*/"; const n = 1;\n'],
    ["const t = `a // ${b /* c */ + `d ${'/*'}`} //e`;", "const t = `a // ${b + `d ${'/*'}`} //e`;\n"],
    ["const half = a / b / c; // деление", "const half = a / b / c;\n"],
    ['if (x) return /[/]/.test(y);', 'if(x)return /[/]/.test(y);\n'],
    ["function f() {\n  return /*\n*/ 1;\n}", "function f(){\nreturn\n1;\n}\n"],
    ["const a = 1;\n\n\n    // одна\n    const b = 2;   \n", "const a = 1;\nconst b = 2;\n"],
    ["x = y\n/re/.test(z)", "x = y\n/re/.test(z)\n"],
  ];
  for (const [source, wanted] of cases) assert.equal(stripComments(source), wanted, JSON.stringify(source));
  // ASI: `return` с переводом строки в комментарии — пустой `return`, как и в исходнике.
  const run = (code) => vm.runInNewContext("(function () {" + code + "})()");
  assert.equal(run(stripComments("return /*\n*/ 1;")), run("return /*\n*/ 1;"));
});

test("сборка убирает пробел после запятой вне строк, шаблонов и регулярных выражений", () => {
  const source = 'const f = (a, b) => [a, b, "a, b", `x, y`, /a, b/];';
  const stripped = stripComments(source);
  assert.equal(stripped, 'const f =(a,b)=>[a,b,"a, b",`x, y`,/a, b/];\n');
  assert.equal(JSON.stringify(vm.runInNewContext(stripped + 'f(1, 2).slice(0, 4)')),
    JSON.stringify(vm.runInNewContext(source + 'f(1, 2).slice(0, 4)')));
});

test("сборка убирает пробел после двоеточия вне литералов и сохраняет смысл выражений", () => {
  const source = 'const o = { a: 2, b: "x: y", re: /x: y/ }; const f = n => n ? o.a : 0;';
  const stripped = stripComments(source);
  assert.equal(stripped, 'const o = { a:2,b:"x: y",re:/x: y/ };const f = n => n ? o.a:0;\n');
  assert.equal(vm.runInNewContext(stripped + 'f(1) + f(0)'), vm.runInNewContext(source + 'f(1) + f(0)'));
  const labeled = 'let n = 0; outer: for (let i=0;i<3;i++) { switch(i) { case 1: break outer; default: n++; } } n;';
  assert.equal(vm.runInNewContext(stripComments(labeled)), vm.runInNewContext(labeled));
});

test("упаковка скобок сохраняет переносы, разные операторы и пробелы в литералах", () => {
  const source = 'const f = () => { return\n[ 1 ]; }; const n = 3;\n[ f() === undefined, n + +n, " ( ) ", ` [ ] `, /[ ]/.test(" ") ];';
  const stripped = stripComments(source);
  assert.ok(stripped.includes('return\n[1]'));
  assert.ok(stripped.includes('n + +n'));
  assert.deepEqual(Array.from(vm.runInNewContext(stripped)), Array.from(vm.runInNewContext(source)));
});

test("уплотнение страницы оставляет границы операторов, импорты, переносы и содержимое литералов",()=>{
  const code='const a = 2; const b = 3; const f = () => {return\\n 3}; [a + +b, b - -a, a !== b, "a + b", /[ =<>]/.test(" "), f()]'.replace("\\n","\n");
  const expr='function f(){const a=[1,\n 2];\nreturn\n(a)}\nf()';
  assert.equal(vm.runInNewContext(stripComments(expr,true)),undefined);
  assert.match(stripComments(expr,true),/1,2\];return\n/);
  const compact=stripComments(code,true);
  assert.ok(compact.length<code.length);
  assert.deepEqual(Array.from(vm.runInNewContext(compact)),Array.from(vm.runInNewContext(code)));
  assert.match(stripComments('import { name } from "./a.js";',true),/^import\s/);
});

test("страница сворачивает переносы у скобок, сохраняя ASI, селекторы и значения",()=>{
  const script="function f(){\n const a = [\n  {\n v:1\n }\n ];\n return\n a[0].v\n}\nf()";
  const packed=stripComments(script,true);
  assert.match(packed,/\{const a=\[\{v:1\}\];return\na\[0\]\.v\}/);
  assert.equal(vm.runInNewContext(packed),undefined);
  assert.equal(stripCssComments('.a .b, .c > i {\n width: calc(3px + 1em); content: " } , ";\n}',true).trim(),'.a .b,.c>i{width: calc(3px + 1em);content: " } , ";}');
});

test("стили: комментарии и отступы уходят, строки в кавычках — как есть", () => {
  const css = '.a { /* x */\n    content: "/* не комментарий */";\n}\n\n/* блок\n*/\n.b{color:red}  \n';
  assert.equal(stripCssComments(css), '.a {\ncontent: "/* не комментарий */";\n}\n.b{color:red}\n');
  for (const file of files(SRC, ".css")) {
    const source = readFileSync(file, "utf8");
    const plain = (value) => value.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, "");
    assert.equal(plain(stripCssComments(source)), plain(source), relative(ROOT, file));
    assert.equal(plain(stripCssComments(source,true)), plain(source), relative(ROOT, file));
  }
});

test("словарь потока — выжимка: разделы WORKER_STRINGS тем же значением и та же text", () => {
  const scope = vm.runInNewContext(workerStringsSource() + ";({ strings, text })");
  const used = ["journal","values","chars","services","kinds","units","workerNoCode","hubImport"];
  const picked = Object.fromEntries(used.map(key => [key, strings.sim[key]]));
  assert.deepEqual(JSON.parse(JSON.stringify(scope.strings.sim)), JSON.parse(JSON.stringify(picked)));
  assert.equal(scope.strings.rooms.none, strings.rooms.none);
  assert.equal(scope.text("sim.journal.workerError", { message: "x" }), text("sim.journal.workerError", { message: "x" }));
  assert.equal(scope.strings.errors, undefined, "в поток уехал весь словарь");
  assert.deepEqual(WORKER_STRINGS, [...used.map(k => "sim." + k), "rooms.none"]);
  assert.throws(() => assertWorkerStrings([{ name: "src/sim/x.js", source: "strings.sim.card" }]), /sim\.card/);
  // Модуль потока, читающий строку вне выжимки, роняет сборку.
  assert.throws(() => assertWorkerStrings([{ name: "src/sim/x.js", source: 'text("errors.codeTaken")' }]), /errors\.codeTaken/);
  assert.doesNotThrow(() => assertWorkerStrings([{ name: "src/sim/x.js", source: 'text("sim.journal." + code); strings.sim.units; text("rooms.none")' }]));
});

test("словарь страницы восстанавливается полностью, текст не становится кодом",()=>{
  for (const dict of [strings, "", {["__proto__"]:"ключ", "a'\\b":[null, "", {x:"тест"}]}, {номер:{"2":"", "1":"тест", a:[1,null,true,"тест",{"\uE000":"\uE001"}]}}, {test:["слово слово слово", "\ue000", "\uf8ff", "\uA000", "\uCFFF", "ёж ЁЖ АЯ ая ЪЫЬЭЮЯ", "x'\\y", "</script>", "href=url("]}]) {
    const source=pageStringsSource(dict);
    assert.ok(!/<\/script|href=|url\(/i.test(source));
    assert.deepEqual(JSON.parse(vm.runInNewContext(source+";JSON.stringify(strings)")),dict);
  }
});

test("короткие имена общие для модулей, только у прямых вызовов, без правок свойств, строк и потока", () => {
  const modules = [
    'function directCallExample(x){return x+1} function passedByValue(){return 2} function propertyName(){return 3}',
    'const $0 = 5, obj = {passedByValue, propertyName(){return 4}};',
    'const worker = "directCallExample(2)", check = /directCallExample[(]/;',
    'const result = directCallExample($0);',
    '[obj.passedByValue(),obj.propertyName(),propertyName(),result,check.test(worker),`directCallExample(${directCallExample(0)})`].join(",")'
  ];
  const packed = compactPageCalls(modules, ["directCallExample", "passedByValue", "propertyName"]);
  assert.ok(packed.includes("function $1(x)") && packed.includes("result = $1($0)"));
  assert.ok(packed.includes("function passedByValue()") && packed.includes("function propertyName()"));
  assert.ok(packed.includes(modules[2]));
  assert.equal(vm.runInNewContext(packed), vm.runInNewContext(modules.join("\n")));
});

test("собранная страница и поток: без комментариев, разбираются, поток без второй копии словаря", async () => {
  const { html, worker } = await buildPage();
  // Бандл — **последний** скрипт страницы: первым стоит маленький скрипт
  // заставки загрузки (`src/splash.html`), он едет раньше.
  const script = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
  const splash = html.slice(html.indexOf("<script>") + 8, html.indexOf("</script>"));
  assert.doesNotThrow(() => new vm.Script(splash));
  assert.ok(!html.slice(0, html.lastIndexOf("<script>")).includes("<!--"), "служебные HTML-комментарии не должны ехать в страницу");
  assert.ok(!/^\s*\/\/ /m.test(splash), "в скрипте заставки остался строчный комментарий");
  assert.doesNotThrow(() => new vm.Script(script));
  // 5,5 МБ: слои выделения линии, статичных подписей и карточки цепи (main) и
  // новые модели, вещи и настройки отрисовки (правка 2026-12-05) добавили к
  // странице около двадцати килобайт; сжатая страница по-прежнему укладывается
  // в 1,30 МиБ — этот предел важнее, он про сеть. Бюджет увеличен
  // по решению пользователя 2026-12-20 для группового выделения чертежа.
  assert.ok(Buffer.byteLength(html) < 5.5 * 1024 * 1024, "страница снова тяжелее 5,5 МБ: " + Buffer.byteLength(html));
  assert.ok(!/^\s*\/\//m.test(script), "в странице остался строчный комментарий, включая заголовки модулей");
  // Фиксируем максимальный уровень сжатия: default zlib различается по Node
  // и ОС, а GitHub Pages сам отдаёт страницу через gzip/Brotli на своей стороне.
  const compressedPageBytes = gzipSync(html, { level: 9 }).length;
  assert.ok(compressedPageBytes < 1.30 * 1024 * 1024, "compressed page exceeds 1.30 MiB: " + compressedPageBytes);
  assert.ok(compressedPageBytes < 1.30 * 1024 * 1024 - 2048, "нет запаса для разных реализаций gzip: " + compressedPageBytes);
  const { source } = await workerBundle();
  assert.equal(source, worker.source);
  assert.ok(!/^\s*\/\/ src\//m.test(source), "поток не должен дублировать заголовки модулей");
  assert.doesNotThrow(()=>new vm.Script(source));
  assert.ok(Buffer.byteLength(source) < 450 * 1024, "поток снова везёт лишнее: " + Buffer.byteLength(source));
  assert.ok(!source.includes(strings.errors.codeTaken), "поток везёт словарь ошибок модели");
});
