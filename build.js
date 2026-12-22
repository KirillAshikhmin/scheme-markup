// Сборка страницы: src/*.js + styles.css + index.html -> dist/index.html, а рядом
// её собственные файлы. Модули склеиваются в порядке зависимостей, строки
// import/export срезаются.
//
// Правило «результат сборки — единственный самодостаточный файл» снято
// заказчиком (ADR 006): шрифт и будущую библиотеку PDF встраивать в страницу
// незачем. Осталось то, что это правило защищало, и проверяется это здесь:
// страница ссылается **только на свои файлы рядом в `dist/`**, каждый такой
// файл сборка действительно положила, чужих хостов нет ни одного.
//
// `dist/` целиком — то, что выкладывает Pages и что нужно скопировать, чтобы
// открыть страницу с диска.
import { createHash } from "node:crypto";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { loadingModels } from "./src/loadingModels.js";
import { strings, text } from "./src/strings.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(root, "src");
// Ресурсы страницы: файлы, которые она тянет сама. Сборщик бандла сюда не
// смотрит — он берёт из `src/` только `.js` и `.css`.
const assetsDir = path.join(srcDir, "assets");
const webDir = path.join(root, "web");
// Копия brotli (G18): единственная зависимость сборки лежит **вне `src/`** —
// иначе сборщик бандла втянул бы мегабайт кодека в обе страницы. Страница
// грузит её динамическим `import("./vendor/…")` (`src/brotliCodec.js`).
const vendorDir = path.join(webDir, "vendor");
// Библиотека сценариев (G23): скрипты Sprut.Hub_Tools с отпечатком в имени и
// реестр `index.json`. Собирает её руками `tools/scenario-lib.mjs`, итог лежит
// в git; сборка о команде не знает и внешних папок не читает — просто кладёт
// готовые файлы рядом со страницами, как копию кодека.
const scenarioLibDir = path.join(webDir, "scenarios");
const distDir = path.join(root, "dist");

// Имя страницы в `dist/`: на неё тоже можно сослаться, и это не ошибка.
export const PAGE_FILE = "index.html";
// Манифест установки: единственный файл, ссылка на который обязательна.
export const MANIFEST_FILE = "manifest.webmanifest";
// ——— вторая страница: просмотр объекта (таск 01 просмотра) ————————————————
//
// Собирается **тем же путём**, что главная: тот же бандл, те же стили, те же
// проверки — различается только шаблон разметки. Своего бандла у неё нет
// нарочно: в страницу попадает каждый файл `src/**/*.js`, списка включения в
// сборке не существует, и второй состав пришлось бы заводить и поддерживать.
// Цена решения честная: страница заказчика весит столько же, сколько
// «Разметка».
//
// В `extras` она не «как есть» (так лежит памятка `guide.html`), а шаблоном со
// вклеенным кодом; имя её попадает в `written`, а служебный скрипт узнаёт её
// среди соседних адресов папки по тому же правилу, что памятку (D46).
export const VIEW_PAGE_FILE = "view.html";
// Свой манифест: значок с домашнего экрана ведёт в просмотр, а не в «Разметку»
// (G20.1). Ссылка на него в `src/view.html` обязательна — её и проверяет
// `assertLocalLinks`.
export const VIEW_MANIFEST_FILE = "view.webmanifest";
// Значок приложения: тот же рисунок, что во вкладке, — он не рисуется заново,
// а достаётся из `<link rel="icon">` и кладётся файлом. Одна картинка на все
// размеры: SVG тянется без потерь, и разъехаться двум рисункам негде.
const ICON_FILE = "icon.svg";
// Тот же рисунок с полями — под маску Android (круг, капля, скруглённый
// квадрат). Обрез гарантированно не задевает только центральные 80%, а у
// значка вкладки рамка плана идёт почти от края.
const ICON_MASKABLE_FILE = "icon-maskable.svg";
export const WORKER_FILE = "sw.js";
// Памятка — тот же рассказ, что в `AGENTS.md`, но страницей на сайте (таск 236,
// G355). Исходник лежит в `web/` рядом со служебным скриптом и едет в `dist/`
// как есть: в `src/` ему нельзя — туда смотрит сборщик бандла, и памятка стала
// бы либо куском страницы, либо исключением в каждом обходе исходников.
//
// Имя — адрес, который заказчик рассылает людям, и он нарочно тот же, с
// которого отдаётся сервис: `…/scheme-markup/guide.html` рядом с `…/scheme-markup/`.
export const GUIDE_FILE = "guide.html";
// Точка входа склеивается последней: к моменту её выполнения определены все модули.
const entryFile = path.join(srcDir, "app.js");
// Поток имитации умного дома (таск 07 сценариев): свой бандл — движок, блочные
// сценарии и хозяин скриптов — едет в страницу строкой `SIM_WORKER_SOURCE`.
const workerEntryFile = path.join(srcDir, "sim", "worker.js");
const workerSourceFile = path.join(srcDir, "sim", "workerSource.js");
// Пустая строка в исходнике, на место которой встаёт бандл; ровно одна.
const WORKER_SOURCE_SLOT = /export const SIM_WORKER_SOURCE = "";/g;
// Вызов, который сборка дописывает в конец бандла: модуль только объявляет функцию.
const WORKER_BUNDLE_CALL = "simWorkerMain(self);";
// Проверка трасс — вторым потоком: отдельный файл рядом со страницами, чтобы
// 5-секундный перебор не занимал главную нить и не раздувал страницу словарём.
const routingWorkerEntryFile = path.join(srcDir, "routing", "checkWorker.js");
const ROUTING_WORKER_BUNDLE_CALL = "routingCheckWorkerMain(self);";
export const ROUTING_WORKER_FILE = "routing-check-worker.js";
// Снимок выдачи — третьим потоком: он собирает ведомости и потому несёт
// модули оборудования, которые для проверки трасс не нужны.
const snapshotWorkerEntryFile = path.join(srcDir, "routing", "snapshotWorker.js");
const SNAPSHOT_WORKER_BUNDLE_CALL = "routingSnapshotWorkerMain(self);";
export const SNAPSHOT_WORKER_FILE = "routing-snapshot-worker.js";

async function listFiles(dir, extension) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listFiles(full, extension)));
    else if (entry.name.endsWith(extension)) files.push(full);
  }
  return files.sort();
}

// Ресурсы кладутся в `dist/assets/` под теми же именами: имя файла — часть
// ссылки в стилях, и переименовывать его по дороге нельзя.
export async function listAssets() {
  let files = [];
  try {
    files = await listFiles(assetsDir, "");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
  return files
    // Служебный мусор файловой системы (`.DS_Store`) ресурсом не считается.
    .filter((file) => !path.basename(file).startsWith("."))
    .map((file) => ({
      name: path.relative(srcDir, file).split(path.sep).join("/"),
      file,
    }));
}

// Файлы кодека, которые нужны **сразу** и без сети: страница просмотра
// разбирает ссылку при открытии. Они и только они идут в `__ASSETS__`, то есть
// в офлайн-кэш установки. Кодировщик (1,03 МБ) нужен только «Разметке» и
// только по нажатию «Ссылкой» — мегабайт в кэш заказчику не кладётся.
export const VENDOR_CACHED = Object.freeze([
  "vendor/brotli-dec-wasm/brotli_dec_wasm.js",
  "vendor/brotli-dec-wasm/brotli_dec_wasm_bg.wasm",
]);

// Копия кодека целиком (оба направления и лицензии): едет в `dist/vendor/`
// побайтово, как ресурсы страницы. Лицензия обязана лежать рядом с копией.
export async function listVendor() {
  let files = [];
  try {
    files = await listFiles(vendorDir, "");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
  return files
    .filter((file) => !path.basename(file).startsWith("."))
    .map((file) => ({
      name: "vendor/" + path.relative(vendorDir, file).split(path.sep).join("/"),
      file,
    }));
}

// Библиотека сценариев: едет в `dist/scenarios/` теми же файлами и именами,
// что лежат в git. В офлайн-кэш установки она **не** идёт: объект ссылается на
// два-три скрипта из нескольких десятков, и класть в кэш всю библиотеку
// заказчику незачем — нужные страница скачивает при открытии и держит в своём
// кэше (`src/scenarioLib.js`).
export async function listScenarioLib() {
  let files = [];
  try {
    files = await listFiles(scenarioLibDir, "");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
  return files
    .filter((file) => !path.basename(file).startsWith("."))
    .map((file) => ({
      name: "scenarios/" + path.relative(scenarioLibDir, file).split(path.sep).join("/"),
      file,
    }));
}

const IMPORT_RE = /^\s*import\s[\s\S]*?from\s*["']([^"']+)["'];?\s*$/gm;
const BARE_IMPORT_RE = /^\s*import\s*["'][^"']+["'];?\s*$/gm;
const EXPORT_LIST_RE = /^\s*export\s*\{[^}]*\}\s*;?\s*$/gm;

function dependenciesOf(source, file) {
  const deps = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const target = match[1];
    if (!target.startsWith(".")) {
      throw new Error("Внешняя зависимость запрещена: " + target + " в " + path.relative(root, file));
    }
    deps.push(path.resolve(path.dirname(file), target));
  }
  return deps;
}

function stripModuleSyntax(source, file) {
  if (/^\s*export\s+default\b/m.test(source)) {
    throw new Error("export default запрещён: " + path.relative(root, file));
  }
  return source
    .replace(IMPORT_RE, "")
    .replace(BARE_IMPORT_RE, "")
    .replace(EXPORT_LIST_RE, "")
    .replace(/^\s*export\s+(?=(const|let|var|function|async function|class)\b)/gm, "")
    .trim();
}

const TOP_LEVEL_DECL_RE =
  /^(?:export\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;

const REGEX_ALLOWED_BEFORE = /[(,=:[!&|?{};+\-*%^~<>]$|\b(?:return|typeof|instanceof|case|in|of|new|delete|void|do|else|yield|await)$/;

// Строки, шаблоны, регулярные выражения и комментарии заменяются пробелами
// (переводы строк сохраняются): иначе `const` внутри шаблонной разметки или
// закомментированный `function` считались бы объявлением и роняли сборку.
//
// Вынесено наружу ради проверки имён (`test/danglingNames.test.js`): второго
// такого разбора в сборке быть не должно — разойдись они, и одна проверка
// считала бы кодом то, что другая считает строкой.
export function blankLiterals(source) {
  let out = "";
  let state = "code";
  let quote = "";
  let inClass = false;
  let braceDepth = 0;
  const templateFrames = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "code") {
      if (ch === "/" && next === "/") { state = "line"; out += "  "; i += 2; continue; }
      if (ch === "/" && next === "*") { state = "block"; out += "  "; i += 2; continue; }
      if (ch === '"' || ch === "'") { state = "string"; quote = ch; out += " "; i += 1; continue; }
      if (ch === "`") { state = "template"; out += " "; i += 1; continue; }
      if (ch === "/" && REGEX_ALLOWED_BEFORE.test(out.trimEnd())) {
        state = "regex"; inClass = false; out += " "; i += 1; continue;
      }
      if (ch === "{") braceDepth += 1;
      else if (ch === "}") {
        if (templateFrames.length > 0 && braceDepth === templateFrames[templateFrames.length - 1]) {
          templateFrames.pop();
          state = "template";
          out += " ";
          i += 1;
          continue;
        }
        braceDepth -= 1;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "\n") {
      out += "\n";
      i += 1;
      if (state === "line") state = "code";
      continue;
    }
    if (state === "line") { out += " "; i += 1; continue; }
    if (state === "block") {
      if (ch === "*" && next === "/") { state = "code"; out += "  "; i += 2; continue; }
      out += " "; i += 1; continue;
    }
    if (ch === "\\") { out += "  "; i += 2; continue; }
    if (state === "string" && ch === quote) { state = "code"; out += " "; i += 1; continue; }
    if (state === "template") {
      if (ch === "$" && next === "{") {
        templateFrames.push(braceDepth);
        state = "code";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "`") { state = "code"; out += " "; i += 1; continue; }
    }
    if (state === "regex") {
      if (ch === "[") inClass = true;
      else if (ch === "]") inClass = false;
      else if (ch === "/" && !inClass) { state = "code"; out += " "; i += 1; continue; }
    }
    out += " ";
    i += 1;
  }
  return out;
}

// ——— комментарии вон ————————————————————————————————————————————————————————
//
// Исходники — наполовину русские комментарии: страница весила 7,2 МБ, из них
// 3,5 МБ — слова для того, кто правит код (замер 2026-10-24). Человеку с
// телефоном они не нужны, поэтому в `dist/` код едет без них: комментарий
// выпадает, отступы в начале строк и пустые строки — тоже. Строки, шаблоны и
// регулярные выражения переносятся байт в байт.
//
// Разбор свой и проще `blankLiterals`: там нужен только ответ «код или нет»,
// здесь — сам текст. Регулярное выражение от деления отличается по последнему
// значимому слову: после имени, числа, строки и закрывающей скобки — деление,
// после ключевых слов и знаков — выражение. Ошибку разбора ловит не он сам, а
// три независимые проверки: `blankLiterals` исходника и итога сходятся до
// пробела (`test/buildStrip.test.js`), итог разбирается движком JS
// (`assertParses`), и весь прогон тестов исполняет бандл потока.
//
// Многострочный комментарий становится переводом строки, однострочный —
// пробелом: перевод строки внутри `/* */` для правила точки с запятой (ASI)
// значим (`return /*\n*/ x` — это `return;`).

const STRIP_REGEX_AFTER_WORDS = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await",
]);
const STRIP_WORD = /[A-Za-z0-9_$\u0080-\uffff]/;
// \u042d\u0442\u0438 \u0437\u043d\u0430\u043a\u0438 \u043d\u0435 \u0441\u043a\u043b\u0435\u0438\u0432\u0430\u044e\u0442\u0441\u044f \u0441 \u0441\u043e\u0441\u0435\u0434\u044f\u043c\u0438 \u0432 \u0434\u0440\u0443\u0433\u043e\u0439 \u0442\u043e\u043a\u0435\u043d. \u041f\u0435\u0440\u0435\u043d\u043e\u0441\u044b \u0441\u0442\u0440\u043e\u043a
// \u043d\u0435 \u0442\u0440\u043e\u0433\u0430\u0435\u043c: \u043e\u043d\u0438 \u043c\u043e\u0433\u0443\u0442 \u0432\u043b\u0438\u044f\u0442\u044c \u043d\u0430 ASI.
const STRIP_SPACE_NEAR = new Set([",", ":", ";", "(", ")", "[", "]"]);

// В странице склеиваем оператор только с соседним словом или кавычкой.
// Между операторами пробел значим (a + +b), как и перенос строки для ASI.
// Содержимое строк, шаблонов и регулярных выражений разбирается отдельно.
const PAGE_OPERATOR = /^[=+*?!&|<>-]$/;
const PAGE_OPERAND = /[a-zA-Z0-9_$"']/;
function pageSpaceOptional(before, after) {
  if (!before || !after) return false;
  if (before === "{" || before === "}" || after === "}") return true;
  if (after === "{") return before !== "import";
  return PAGE_OPERATOR.test(before) && PAGE_OPERAND.test(after) ||
    PAGE_OPERATOR.test(after) && PAGE_OPERAND.test(before.at(-1));
}
export function stripComments(source, compactPage = false) {
  const out = [];
  let i = 0;
  // Последнее значимое: "word" (+ само слово), "value" (число, строка,
  // шаблон, выражение, `)` `]` `}`), "punct" — после него `/` открывает выражение.
  let last = "punct";
  let lastWord = "";
  let lineStart = true;
  const frames = [];
  let depth = 0;
  const emitNewline = () => {
    while (out.length > 0 && (out[out.length - 1] === " " || out[out.length - 1] === "\t")) out.pop();
    // Внутри только что открытой скобки и после запятой выражение
    // не закончено. Перед закрывающей скобкой перевод строки не нужен.
    // Сохраняем ASI после return, break и перед новой инструкцией.
    // На верхнем уровне сохраняем строки импорта и экспорта для сборщика.
    const joined = compactPage && ([",","{","(","[",":","=","?","&","|",">"].includes(out.at(-1)) ||
      (depth > 0 && out.at(-1) === ";"));
    if (!joined && out.length > 0 && out[out.length - 1] !== "\n") out.push("\n");
    lineStart = true;
  };
  // Шаблон с позиции после «`» или «}» подстановки: до «`» или «${».
  const template = () => {
    const from = i;
    while (i < source.length) {
      const ch = source[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "`") {
        i += 1;
        out.push(source.slice(from, i));
        last = "value";
        return;
      }
      if (ch === "$" && source[i + 1] === "{") {
        i += 2;
        out.push(source.slice(from, i));
        frames.push(depth);
        last = "punct";
        return;
      }
      i += 1;
    }
    throw new Error("stripComments: незакрытый шаблон");
  };
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === "\n" || ch === "\r") {
      i += 1;
      emitNewline();
      continue;
    }
    if (ch === " " || ch === "\t") {
      i += 1;
      if (!lineStart && out.length > 0 && out[out.length - 1] !== " " && !STRIP_SPACE_NEAR.has(out[out.length - 1])) out.push(" ");
      continue;
    }
    // Перед продолжением выражения или после закрытия блока внутри
    // функции. Не склеиваем два идентификатора и границы строк импорта.
    if (compactPage && out.at(-1) === "\n" &&
        (["}",")","]",":","?"].includes(ch) || ch === "." && next !== "." && !/[0-9]/.test(out.at(-2)?.at(-1)) ||
         depth > 0 && out.at(-2) === "}" && /[a-zA-Z_$]/.test(ch))) out.pop();
    if (out.at(-1) === " " && (STRIP_SPACE_NEAR.has(ch) || (compactPage && pageSpaceOptional(out.at(-2), ch)))) out.pop();
    if (ch === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) throw new Error("stripComments: незакрытый комментарий");
      const body = source.slice(i, end + 2);
      i = end + 2;
      if (/[\n\r\u2028\u2029]/.test(body)) emitNewline();
      else if (!lineStart && out.length > 0 && out[out.length - 1] !== " ") out.push(" ");
      continue;
    }
    lineStart = false;
    if (ch === '"' || ch === "'") {
      const from = i;
      i += 1;
      while (i < source.length && source[i] !== ch) i += source[i] === "\\" ? 2 : 1;
      i += 1;
      out.push(source.slice(from, i));
      last = "value";
      continue;
    }
    if (ch === "`") {
      out.push("`");
      i += 1;
      template();
      continue;
    }
    if (ch === "/" && (last === "punct" || (last === "word" && STRIP_REGEX_AFTER_WORDS.has(lastWord)))) {
      const from = i;
      let inClass = false;
      i += 1;
      while (i < source.length) {
        const c = source[i];
        if (c === "\\") {
          i += 2;
          continue;
        }
        if (c === "\n") throw new Error("stripComments: регулярное выражение без конца строки");
        i += 1;
        if (c === "[") inClass = true;
        else if (c === "]") inClass = false;
        else if (c === "/" && !inClass) break;
      }
      while (i < source.length && STRIP_WORD.test(source[i])) i += 1;
      out.push(source.slice(from, i));
      last = "value";
      continue;
    }
    if (STRIP_WORD.test(ch)) {
      const from = i;
      while (i < source.length && STRIP_WORD.test(source[i])) i += 1;
      const word = source.slice(from, i);
      out.push(word);
      last = /^[0-9]/.test(word) ? "value" : "word";
      lastWord = word;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      if (frames.length > 0 && frames[frames.length - 1] === depth) {
        frames.pop();
        out.push("}");
        i += 1;
        template();
        continue;
      }
      depth -= 1;
    }
    out.push(ch);
    i += 1;
    last = ch === ")" || ch === "]" || ch === "}" ? "value" : "punct";
  }
  emitNewline();
  return out.join("");
}

// Стили без комментариев, отступов и пустых строк; строки в кавычках — как есть.
export function stripCssComments(css, compactPage = false) {
  const out = [];
  let i = 0;
  let lineStart = true;
  while (i < css.length) {
    const ch = css[i];
    if (ch === "\n" || ch === "\r") {
      i += 1;
      while (out.length > 0 && (out[out.length - 1] === " " || out[out.length - 1] === "\t")) out.pop();
      if (out.length > 0 && out[out.length - 1] !== "\n") out.push("\n");
      lineStart = true;
      continue;
    }
    if (ch === " " || ch === "\t") {
      i += 1;
      if (!lineStart && out[out.length - 1] !== " ") out.push(" ");
      continue;
    }
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) throw new Error("stripCssComments: незакрытый комментарий");
      i = end + 2;
      if (!lineStart && out[out.length - 1] !== " ") out.push(" ");
      continue;
    }
    // Сохраняем пробел потомка в селекторах, пробелы в calc() и строках.
    if (compactPage && (out.at(-1) === " " || out.at(-1) === "\n") &&
        ("{};,>".includes(ch) || "{};,>".includes(out.at(-2)))) out.pop();
    lineStart = false;
    if (ch === '"' || ch === "'") {
      const from = i;
      i += 1;
      while (i < css.length && css[i] !== ch && css[i] !== "\n") i += css[i] === "\\" ? 2 : 1;
      i += 1;
      out.push(css.slice(from, i));
      continue;
    }
    out.push(ch);
    i += 1;
  }
  return out.join("").trim() + "\n";
}

// Итог разбора обязан разбираться движком JS: сорванная склейка или
// испорченный разбор комментариев падают здесь, а не у человека в браузере.
function assertParses(code, where) {
  try {
    new vm.Script(code, { filename: where });
  } catch (error) {
    throw new Error("Собранный код не разбирается (" + where + "): " + error.message);
  }
}

// Бандл — одна область видимости: одноимённые объявления в разных модулях
// стали бы SyntaxError в браузере, поэтому ловим их здесь.
function assertUniqueTopLevelNames(sources) {
  const owners = new Map();
  const functions = new Set();
  for (const [file, entry] of sources) {
    for (const match of blankLiterals(entry.source).matchAll(TOP_LEVEL_DECL_RE)) {
      const name = match[1];
      const owner = owners.get(name);
      if (owner && owner !== file) {
        throw new Error(
          "Имя верхнего уровня " + name + " объявлено дважды: " +
            path.relative(root, owner) + " и " + path.relative(root, file),
        );
      }
      owners.set(name, file);
      if (/\bfunction\s/.test(match[0])) functions.add(name);
    }
  }
  return functions;
}

// Сокращаем только имена функций верхнего уровня внутри замыкания страницы.
// Все употребления должны быть объявлениями или прямыми вызовами. Даже одно
// обращение как к свойству, методу или значению оставляет исходное имя везде.
// Рабочие потоки, строки, шаблонный текст и регулярные выражения не меняем.
export function compactPageCalls(modules, functions) {
  const calls = new Map();
  for (const name of functions) if (name.length >= 12) calls.set(name, []);
  const reserved = new Set();
  const edits = modules.map(() => []);
  for (const [file, source] of modules.entries()) {
    const code = blankLiterals(source);
    for (const { 0: name, index } of code.matchAll(/[\w$\u0080-\uffff]+/g)) {
      if (name.startsWith("$")) reserved.add(name);
      const uses = calls.get(name);
      if (!uses) continue;
      const before = source.slice(0, index).trimEnd();
      if (code[index + name.length] !== "(" ||
          !/[=(?!&|:+<>\[-]$|\$\{$|\b(?:function|return|await|throw|typeof|void)$/.test(before)) {
        calls.delete(name);
      } else {
        uses.push({ file, index });
      }
    }
  }
  let serial = 0;
  for (const [name, uses] of calls) {
    if (uses.length < 2) continue;
    let alias;
    do { alias = "$" + (serial++).toString(36); } while (reserved.has(alias));
    for (const { file, index } of uses) edits[file].push({ index, name, alias });
  }
  return modules.map((source, file) => {
    let text = "", start = 0;
    for (const { index, name, alias } of edits[file].sort((a,b) => a.index - b.index)) {
      text += source.slice(start, index) + alias;
      start = index + name.length;
    }
    return text + source.slice(start);
  }).join("\n\n");
}

// Обход в глубину даёт единственную гарантию, которая тут и нужна: зависимость
// склеивается раньше зависящего, а цикл ловится множеством walking.
function walkModules(sources, starts) {
  const ordered = [];
  const done = new Set();
  const walking = new Set();
  const visit = (file) => {
    if (done.has(file)) return;
    if (walking.has(file)) throw new Error("Циклический импорт: " + path.relative(root, file));
    if (!sources.has(file)) throw new Error("Нет модуля " + path.relative(root, file));
    walking.add(file);
    for (const dep of sources.get(file).deps) {
      if (!sources.has(dep)) throw new Error("Нет модуля " + path.relative(root, dep));
      visit(dep);
    }
    walking.delete(file);
    done.add(file);
    ordered.push(file);
  };
  for (const file of starts) visit(file);
  return ordered;
}

// Точка входа обходится последней, но «последняя в бандле» она лишь пока её
// никто не импортирует: панель, взявшая registerPanel из app.js, встанет после
// него. Поэтому каркас и не стартует на месте — startApp отложен в app.js.
function orderModules(sources) {
  const rest = [...sources.keys()].filter((file) => file !== entryFile).sort();
  const ordered = walkModules(sources, sources.has(entryFile) ? [...rest, entryFile] : rest);
  // Текст автономного Worker повторяет модули имитации. Размещаем его рядом
  // с ними, чтобы gzip не терял повторения за пределами скользящего словаря.
  // Перестановка допустима только для независимого модуля и до всех его
  // потребителей; если граф изменится, обычный топологический порядок остаётся.
  const sourceAt = ordered.indexOf(workerSourceFile);
  const workerDeps = sources.get(workerEntryFile)?.deps || [];
  const anchorAt = ordered.indexOf(workerDeps.at(-1));
  if (sourceAt >= 0 && anchorAt > sourceAt && sources.get(workerSourceFile).deps.length === 0 &&
      !ordered.slice(sourceAt + 1, anchorAt).some(file => sources.get(file).deps.includes(workerSourceFile))) {
    ordered.splice(sourceAt, 1);
    ordered.splice(anchorAt - 1, 0, workerSourceFile);
  }
  return ordered;
}

function relativeName(file) {
  return path.relative(root, file).split(path.sep).join("/");
}

// ——— поток имитации ————————————————————————————————————————————————————————
//
// В потоке нет страницы: ни `document`, ни `window`, ни хранилища. Модуль,
// который до них дотягивается, в бандл воркера попасть не должен — там он
// упадёт не при сборке, а у человека на первом же сообщении. Ловится по
// обращению к этим именам (ключ объекта `window:` и свойство `.window` — не
// обращение) и по месту модуля: панели и каркас — страница по определению.
const WORKER_DOM_NAMES =
  /(?<![.\w$])(document|window|localStorage|sessionStorage|indexedDB|requestAnimationFrame|cancelAnimationFrame|navigator|getComputedStyle|matchMedia|Image|FileReader|HTMLElement)\b(?!\s*:)/;

export function assertWorkerPure(modules) {
  for (const { name, source } of modules) {
    if (name.startsWith("src/panels/") || name === "src/app.js") {
      throw new Error("Бандл воркера тянет DOM-модуль " + name + ": в потоке имитации страницы нет");
    }
    const found = blankLiterals(source).match(WORKER_DOM_NAMES);
    if (found) {
      throw new Error(
        "Бандл воркера тянет DOM-модуль " + name + " (" + found[1] + "): в потоке имитации страницы нет",
      );
    }
  }
}

// ——— словарь потока —————————————————————————————————————————————————————————
//
// Поток говорит журналом и подписями имитации, а остальной словарь страницы
// (окна, панели, ошибки модели) ему не нужен: целиком он вёз вторую копию
// `strings.js` — 343 КБ на каждую загрузку (известный баг). В бандл потока
// вместо модуля идёт его выжимка: разделы `WORKER_STRINGS` тем же значением,
// что в странице (подписи хаба уже вписаны), и та же функция `text`.
// Обращение модуля потока к строке вне выжимки роняет сборку: в потоке
// `text` молча вернул бы ключ вместо слов.
export const WORKER_STRINGS = Object.freeze([
  "sim.journal", "sim.values", "sim.chars", "sim.services", "sim.kinds",
  "sim.units", "sim.workerNoCode", "sim.hubImport", "rooms.none",
]);
const stringsFile = path.join(srcDir, "strings.js");

function workerStringKeys(source) {
  const keys = [];
  for (const match of source.matchAll(/\btext\(\s*["']([A-Za-z][\w.]*)/g)) keys.push(match[1].replace(/\.$/, ""));
  for (const match of source.matchAll(/\bstrings\.([A-Za-z][\w.]*)/g)) {
    if (!match[1].endsWith("js")) keys.push(match[1]);
  }
  return keys;
}

export function assertWorkerStrings(modules) {
  for (const { name, source } of modules) {
    if (name === "src/strings.js") continue;
    for (const key of workerStringKeys(source)) {
      const inside = WORKER_STRINGS.some((own) => key === own || key.startsWith(own + ".") || own.startsWith(key + "."));
      if (!inside) {
        throw new Error("Модуль потока " + name + " читает строку " + key + ", которой нет в словаре потока (WORKER_STRINGS в build.js)");
      }
    }
  }
}

export function workerStringsSource() {
  const picked = {};
  for (const key of WORKER_STRINGS) {
    const parts = key.split(".");
    let from = strings;
    let into = picked;
    parts.forEach((part, at) => {
      from = from[part];
      if (at === parts.length - 1) into[part] = from;
      else into = into[part] || (into[part] = {});
    });
  }
  return "const strings = " + JSON.stringify(picked) + ";\n" + text.toString() + "\n";
}

// Словарь страницы больше окна gzip. Повторяющиеся слова заменяем кодами
// только внутри JSON. Исходные символы из диапазона кодов оставляем
// в виде JSON-экрана до распаковки. Сами слова в таблице занимают по
// одному байту на букву. Алфавит не содержит кавычек, слешей и <.
export function pageStringsSource(dictionary = strings) {
  // Соседние ключи и соседние переводы сжимаются лучше, чем чередующиеся.
  // Обход JSON идёт в одном порядке при сериализации и восстановлении листьев.
  const values = [];
  const shape = JSON.stringify(dictionary, (_, value) => {
    if (typeof value !== "string") return value;
    values.push(value);
    return "";
  });
  const pattern = /[а-яА-ЯёЁ]{2,}/g;
  // Вкладываем готовый JSON структуры как объект. Повторное экранирование
  // кавычек всех ключей раздувало страницу и требовало второго JSON.parse.
  const json = ("[" + shape + "," + JSON.stringify(values) + "]").replace(/[\ua000-\ucfff]/g, c => "\\u" + c.charCodeAt(0).toString(16));
  const counts = new Map();
  for (const [word] of json.matchAll(pattern)) counts.set(word, (counts.get(word) || 0) + 1);
  const letters = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#_";
  const gain = word => counts.get(word) * word.length;
  // Лексикографический порядок сближает общие префиксы в сжатом словаре.
  const words = [...counts.keys()]
    .sort((a, b) => gain(b) - gain(a)).slice(0, 0x3000).sort();
  const packed = words.map(word => [...word].map(c => alphabet[letters.indexOf(c)]).join("")).join(" ");
  const codes = new Map(words.map((w, i) => [w, String.fromCharCode(0xa000 + i)]));
  const data = json.replace(pattern, w => codes.get(w) || w)
    .replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("<", "\\x3c")
    .replace(/(src|href)(\s*)=/gi, "$1$2\\x3d").replace(/(url)(\s*)\(/gi, "$1$2\\x28");
  return "const strings=(()=>{const words='" + packed + "'.split(' ').map(w=>w.replace(/./g,c=>'" + letters + "'['" + alphabet + "'.indexOf(c)]));" +
    "const [shape,values]=JSON.parse('" + data + "'.replace(/[\\ua000-\\ucfff]/g,c=>words[c.charCodeAt(0)-0xa000]));" +
    "let i=0;function fill(v){if(v==='')return values[i++];" +
    "if(v&&typeof v==='object')for(const k of Object.keys(v))v[k]=fill(v[k]);return v}return fill(shape);})();\n" +
    text.toString() + "\n";
}

// Бандл потока: `worker.js` и всё, что он импортирует, — тем же разбором, что
// страница, в той же одной области видимости, плюс вызов входа в конце.
function workerBundleFrom(sources) {
  const files = walkModules(sources, [workerEntryFile]);
  const modules = files.map((file) => ({ name: relativeName(file), source: sources.get(file).source }));
  assertWorkerPure(modules);
  assertWorkerStrings(modules);
  // Код потока попадает в HTML строкой. Уплотняем до экранирования,
  // сохраняя перенос между модулями и отдельный вызов точки входа.
  const body = files
    .map((file) => file === stringsFile ? workerStringsSource() : stripModuleSyntax(stripComments(sources.get(file).source, true), file))
    .join("\n");
  const source = "(function () {\n" + body + "\n" + WORKER_BUNDLE_CALL + "\n})();\n";
  assertParses(source, "бандл потока имитации");
  return { source, modules: files.map(relativeName) };
}

// Модуль в бандл: без комментариев и без строк `import`/`export`.
function moduleCode(source, file) {
  return stripModuleSyntax(stripComments(source), file);
}

// Бандл проверки трасс: тот же разбор зависимостей, но словарь едет целиком.
// Проверки строят `messageKey` и в рантайме читают подписи соседних модулей
// (оборудование, электрика); выжимка потока имитации здесь не годится.
function routingWorkerBundleFrom(sources) {
  const files = walkModules(sources, [routingWorkerEntryFile]);
  const modules = files.map((file) => ({ name: relativeName(file), source: sources.get(file).source }));
  assertWorkerPure(modules);
  const body = files
    .map((file) => "// " + relativeName(file) + "\n" + moduleCode(sources.get(file).source, file))
    .join("\n\n");
  const source = "(function () {\n" + body + "\n" + ROUTING_WORKER_BUNDLE_CALL + "\n})();\n";
  assertParses(source, "бандл проверки трасс");
  return { source, modules: files.map(relativeName) };
}

/**
 * Бандл потока строкой JS для вставки в страницу. Страница — это один
 * `<script>`, и вся строка проходит её проверки (`notes.md` §9 п.8):
 * `</script` закрыл бы скрипт посреди строки, поэтому каждое `<` — экраном;
 * управляющие символы и разделители строк — экранами; `src=`, `href=` и
 * `url(` из кода движка проверка ссылок приняла бы за ссылку на файл —
 * у них экранирован знак после имени. В памяти строка та же байт в байт.
 */
export function simWorkerLiteral(source) {
  return JSON.stringify(String(source))
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/(src|href)(\s*)=/gi, (match, name, space) => name + space + "\\u003d")
    .replace(/(url)(\s*)\(/gi, (match, name, space) => name + space + "\\u0028");
}

function withWorkerSource(source, bundle) {
  const slots = source.match(WORKER_SOURCE_SLOT) || [];
  if (slots.length !== 1) {
    throw new Error("В src/sim/workerSource.js должна быть ровно одна строка `export const SIM_WORKER_SOURCE = \"\";`");
  }
  // Подстановка функцией: в бандле полно `$`, а строка замены их толковала бы.
  return source.replace(WORKER_SOURCE_SLOT, () => "export const SIM_WORKER_SOURCE = " + simWorkerLiteral(bundle) + ";");
}

async function readSources() {
  const jsFiles = await listFiles(srcDir, ".js");
  const sources = new Map();
  for (const file of jsFiles) {
    const source = await readFile(file, "utf8");
    sources.set(file, { source, deps: dependenciesOf(source, file) });
  }
  return sources;
}

// Снимок выдачи собирает ведомости оборудования: в его графе есть модули
// рисования (`render.js`) ради чистых таблиц. В потоке они только загружаются
// и не рисуют — проверка «без DOM» сюда не годится; зато сборка проверяет,
// что бандл разбирается, а испытание в Node — что он загружается без document.
function snapshotWorkerBundleFrom(sources) {
  const files = walkModules(sources, [snapshotWorkerEntryFile]);
  const modules = files.map((file) => ({ name: relativeName(file), source: sources.get(file).source }));
  const body = files
    .map((file) => "// " + relativeName(file) + "\n" + moduleCode(sources.get(file).source, file))
    .join("\n\n");
  const source = "(function () {\n" + body + "\n" + SNAPSHOT_WORKER_BUNDLE_CALL + "\n})();\n";
  assertParses(source, "бандл потока расчёта");
  return { source, modules: files.map(relativeName) };
}

/** Бандл потока имитации без записи на диск: `{source, modules}`. */
export async function workerBundle() {
  return workerBundleFrom(await readSources());
}

// Управляющий символ, доживший до страницы (например, живой U+0000 внутри
// регулярки), браузер при разборе HTML заменяет на U+FFFD — и весь бандл падает
// с SyntaxError ещё до старта. В Node тот же файл разбирается молча, поэтому
// проверка стоит здесь, на выходе сборки.
function assertPlainText(html, where = "собранной странице") {
  const found = html.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  if (!found) return;
  const at = html.indexOf(found[0]);
  const line = html.slice(0, at).split("\n").length;
  const code = found[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
  throw new Error(
    "Управляющий символ U+" + code + " в " + where + ", строка " + line +
      ": в браузере он ломает разбор. Пиши его экранированием (\\x00-\\x1f), а не байтом.",
  );
}

// Код и стили вклеиваются в саму страницу — это снятое правило «один файл» не
// затронуло (ADR 006). Отдельным файлом рядом лежат ресурсы (шрифт), а не
// бандл: `<script src>` в результате почти всегда значит, что подстановка в
// `build()` не сработала и страница вышла пустой.
const CODE_OUTSIDE = [
  /<script[^>]+src=/i,
  /<link[^>]+rel=["']?stylesheet/i,
  /@import\s/i,
];

function assertCodeInside(html) {
  for (const pattern of CODE_OUTSIDE) {
    const found = html.match(pattern);
    if (found) throw new Error("Код или стили не попали внутрь страницы: " + found[0]);
  }
}

function assertOffline(html, files) {
  assertCodeInside(html);
  assertLocalLinks(html, files);
}

// Все адреса страницы: и атрибуты разметки, и `url()` стилей. Шрифт в
// `@font-face` живёт именно в `url()` — не смотреть туда значило бы не
// проверять самое новое место, откуда страница тянет файл.
//
// Страница — это ещё и весь склеенный код, поэтому имя не должно продолжать
// чужое слово: без оговорки `(?<![-\w.$])` проверка спотыкалась на
// `URL.createObjectURL(data.blob)` в `exporter.js` и считала выгрузку PNG
// ссылкой на соседний файл.
function pageLinks(html) {
  const links = [];
  for (const [, double, single] of html.matchAll(/(?<![-\w.$])(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    links.push(double ?? single ?? "");
  }
  // Адрес в `url()` бывает в кавычках любого вида и вовсе без них.
  for (const [, double, single, bare] of html.matchAll(
    /(?<![-\w.$])url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/gi,
  )) {
    links.push(double ?? single ?? bare ?? "");
  }
  return links;
}

// Правило «один файл» снято (ADR 006), но слабее проверка не стала — она просто
// проверяет другое. Разрешено ровно одно: относительная ссылка на файл, который
// сборка **положила рядом в `dist/`**. Всё остальное — ошибка сборки:
//
//  - чужой хост (`https://`, `//cdn…`) — страница перестала бы работать офлайн;
//  - абсолютный путь (`/sw.js`) — на Pages приложение живёт в подпапке, и такой
//    путь уводит в корень чужого сайта;
//  - выход из папки (`../`) — за пределами `dist/` ничего не выкладывается;
//  - **имя, которого в `dist/` нет** — опечатка иначе превратилась бы в молча
//    неработающий шрифт: страница открылась, а знаки не те.
//
// `own` — всё, что сборка пишет в `dist/`; этот список знает только `build()`,
// поэтому он приходит аргументом, а не собирается здесь заново.
function assertOwnFile(raw, own) {
  const target = raw.trim();
  // Пустой адрес, рисунок в самом адресе и якорь внутри страницы никуда не ведут.
  if (target === "" || target.startsWith("#") || target.startsWith("data:")) return;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//")) {
    throw new Error(
      "В собранной странице внешняя ссылка: " + target +
        ". Рядом в dist/ могут лежать только свои файлы, чужих хостов нет ни одного.",
    );
  }
  if (target.startsWith("/")) {
    throw new Error(
      "Абсолютный путь в собранной странице: " + target +
        ". На GitHub Pages приложение живёт в подпапке — ссылка должна быть относительной.",
    );
  }
  const name = target.replace(/[?#].*$/, "").replace(/^\.\//, "");
  if (name.split("/").includes("..")) {
    throw new Error(
      "Ссылка уводит выше папки страницы: " + target + ". Pages выкладывает dist/ и ничего кроме.",
    );
  }
  // Папка приложения — тоже свой адрес: `./` ведёт в `dist/`, то есть на саму
  // страницу. Так на неё ссылается памятка, и это не опечатка в имени файла.
  if (name === "" || name === "./") return;
  if (!own.has(name)) {
    throw new Error(
      "Ссылка на файл, которого в dist/ нет: " + name + " (опечатка в имени?). " +
        "Сборка положила рядом: " + [...own].join(", "),
    );
  }
}

// Страница приложения: каждый её адрес — свой файл рядом, и ссылка на манифест
// обязательна. Манифест называется аргументом: страниц две, и у каждой он свой
// — у просмотра чужой означал бы, что с домашнего экрана открывается
// «Разметка» (G20.1).
export function assertLocalLinks(html, files, manifest = MANIFEST_FILE) {
  const own = new Set(files);
  for (const raw of pageLinks(html)) assertOwnFile(raw, own);
  if (!html.includes('href="' + manifest + '"')) {
    throw new Error("Пропала ссылка на " + manifest + ": с сайта страницу перестанут предлагать к установке");
  }
}

// Адреса, по которым памятка **грузит файлы**: `src` любого тега, `href` тега
// `<link>` и `url()` стилей. Ссылку `<a href>` сюда не берут нарочно — см.
// `assertGuideOffline`.
function guideResourceLinks(html) {
  const links = [];
  for (const [, double, single] of html.matchAll(/(?<![-\w.$])src\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    links.push(double ?? single ?? "");
  }
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const href = tag.match(/(?<![-\w.$])href\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (href) links.push(href[1] ?? href[2] ?? "");
  }
  for (const [, double, single, bare] of html.matchAll(
    /(?<![-\w.$])url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/gi,
  )) {
    links.push(double ?? single ?? bare ?? "");
  }
  return links;
}

/**
 * Памятка под тем же правилом офлайна, что и страница приложения, — но ссылки
 * у неё двух родов, и путать их нельзя.
 *
 * Файл, который страница **грузит** (стиль, скрипт, значок, шрифт), обязан
 * лежать рядом в `dist/`: с чужого хоста он не дойдёт ни с диска, ни на объекте
 * без сети, и памятка осталась бы без вида. Поэтому стили у неё внутри, а шрифты
 * системные — своего файла шрифта она не заводит.
 *
 * Ссылка `<a href>` — другое дело: по ней человек уходит сам, страница от её
 * недоступности не меняется, и назвать репозиторий она вправе. Поэтому
 * проверяется то, что грузится, а не то, куда ведёт.
 */
export function assertGuideOffline(html, files) {
  assertCodeInside(html);
  const own = new Set(files);
  for (const raw of guideResourceLinks(html)) assertOwnFile(raw, own);
}

// Значок приложения достаётся из самой страницы: рисунок вкладки и рисунок на
// домашнем экране — один и тот же файл, и разойтись им негде.
export function iconSvgFrom(html) {
  const found = html.match(/<link[^>]+rel="icon"[^>]+href="data:image\/svg\+xml,([^"]+)"/i);
  if (!found) throw new Error("В странице нет значка `data:image/svg+xml` — из чего делать значок приложения?");
  return decodeURIComponent(found[1]);
}

// Тот же значок, отодвинутый от краёв: не новый рисунок, а старый на подложке.
// Доля 0,6 выбрана с запасом от 0,8 — обрез маской не заденет ни рамку плана,
// ни метку на нём.
export function maskableSvgFrom(svg) {
  const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<rect width="32" height="32" fill="#0d1117"/>' +
    '<g transform="translate(6.4 6.4) scale(0.6)">' +
    inner +
    "</g></svg>"
  );
}

// Манифест установки. Имя и описание — из общего словаря: под значком на
// домашнем экране это такая же видимая строка, как заголовок окна.
//
// `start_url` и `scope` относительные: на GitHub Pages приложение живёт в
// подпапке, и «/» указывал бы в корень чужого сайта. Ориентация не задана
// нарочно — работают и стоймя, и лёжа.
export function manifestJson() {
  return manifestFor({
    name: strings.app.title,
    short_name: strings.app.installShortName,
    description: strings.app.installDescription,
    start_url: ".",
  });
}

/**
 * Манифест страницы просмотра (G20.1): «значок с домашнего экрана ведёт в
 * просмотр, а не в «Разметку»». Своё имя и своё описание — под значком это
 * такая же видимая строка, как заголовок окна; `start_url` — сама страница.
 *
 * Значки те же два: это один сервис, и двух рисунков у него быть не должно.
 *
 * Область (`scope`) — та же папка, а не одна страница. Опознание приложения
 * считается от `start_url` (своего `id` мы не задаём), поэтому два значка на
 * домашнем экране не сливаются; а узкая область выбросила бы из приложения
 * соседние адреса той же папки — и ссылку с хвостом, и служебный скрипт,
 * область видимости которого и есть папка.
 */
export function viewManifestJson() {
  return manifestFor({
    name: strings.view.title,
    short_name: strings.view.installShortName,
    description: strings.view.installDescription,
    start_url: "./" + VIEW_PAGE_FILE,
  });
}

function manifestFor({ name, short_name: shortName, description, start_url: startUrl }) {
  return JSON.stringify(
    {
      name,
      short_name: shortName,
      description,
      lang: "ru",
      start_url: startUrl,
      scope: ".",
      // `id` не задан нарочно: он считается от происхождения сайта, а не от
      // папки манифеста, и «.» указал бы в корень — на GitHub Pages туда же,
      // куда и соседний проект. Без него браузер берёт за опознание сам
      // `start_url`, то есть папку приложения.
      display: "standalone",
      background_color: "#0d1117",
      theme_color: "#0d1117",
      icons: [
        // Один рисунок на все размеры: `any` означает «тянется куда угодно».
        { src: ICON_FILE, sizes: "any", type: "image/svg+xml", purpose: "any" },
        // Под маску Android — тот же рисунок, но с полями.
        { src: ICON_MASKABLE_FILE, sizes: "any", type: "image/svg+xml", purpose: "maskable" },
      ],
    },
    null,
    2,
  );
}

// Служебный скрипт лежит отдельным файлом (в `src/` его держать нельзя — туда
// смотрит сборщик бандла). Версия кэша — отпечаток собранной страницы: новая
// сборка даёт новое имя кэша, старое сносится при активации.
//
// Список ресурсов подставляется сюда же: без шрифта в офлайн-кэше установленное
// приложение на объекте без сети осталось бы с запасным шрифтом. Знает, что
// положено рядом, только сборка — значит и список составляет она.
//
// Имя файла страницы — туда же, и по той же причине: по нему скрипт узнаёт свою
// страницу среди соседних адресов той же папки (D46), а хозяин имени один —
// `PAGE_FILE` здесь.
export async function workerScript(html, assets, view = "") {
  const source = await readFile(path.join(webDir, WORKER_FILE), "utf8");
  // Отпечаток считается по **обеим** страницам: разметка просмотра правится
  // отдельно от кода, и без неё в отпечатке у заказчика осталась бы прежняя
  // офлайн-копия его страницы.
  const version = createHash("sha256").update(html).update(view).digest("hex").slice(0, 12);
  const result = source
    .replaceAll("__CACHE_VERSION__", version)
    .replaceAll("__PAGE_FILE__", "./" + PAGE_FILE)
    // Страница просмотра — вторая страница той же сборки: по этому имени
    // служебный скрипт узнаёт её среди соседних адресов папки и отдаёт без
    // сети её, а не «Разметку» (D46).
    .replaceAll("__VIEW_FILE__", "./" + VIEW_PAGE_FILE)
    // Имя памятки — тоже отсюда: по нему скрипт узнаёт её среди соседних
    // адресов папки и отдаёт без сети её, а не схему (таск 236).
    .replaceAll("__GUIDE_FILE__", "./" + GUIDE_FILE)
    .replaceAll("__ASSETS__", JSON.stringify(assets.map((name) => "./" + name)));
  const left = result.match(/__[A-Z_]+__/);
  if (left) throw new Error("В служебном скрипте осталась незаполненная подстановка " + left[0]);
  return result;
}

/**
 * Собрать страницу и всё, что рядом, без записи на диск: `{html, extras,
 * assets, worker, modules}`. Проверки те же, что у `build()`, — она пишет
 * ровно это.
 */
// ——— заставка загрузки (правка без автопилота, 2026-11-20) ————————————————
const SPLASH_FILE = "splash.html";
const SPLASH_SLOT = /[ \t]*<!--\s*splash:[\s\S]*?-->\s*/;

/**
 * Заставка для страницы: разметка `src/splash.html` без её шапки-комментария,
 * с подписями из словаря и размером страницы. Подписи и заголовок идут в
 * страницу **данными сборки**: скрипт заставки работает раньше словаря.
 */
export function splashFrom(template, bytes) {
  const escapeHtml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const steps = JSON.stringify(strings.splash.steps).replace(/</g, "\\u003c");
  // Комментарии заставки — для того, кто её правит; в страницу они не едут,
  // как не едут комментарии бандла и стилей.
  const body = template
    .replace(/^\s*<!--[\s\S]*?-->\s*/, "")
    .replace(/(<style>)([\s\S]*?)(<\/style>)/, (match, open, css, close) => open + stripCssComments(css) + close)
    .replace(/(<script>)([\s\S]*?)(<\/script>)/, (match, open, code, close) => open + stripComments(code) + close);
  for (const slot of ["{{title}}", "{{steps}}", "{{bytes}}", "{{loadingModels}}"]) {
    if (!body.includes(slot)) throw new Error("В заставке нет места подстановки " + slot);
  }
  return (
    body
      .replace("{{title}}", () => escapeHtml(strings.app.title))
      .replace("{{steps}}", () => steps)
      .replace("{{loadingModels}}", () => loadingModels.toString())
      .replace("{{bytes}}", () => String(Math.max(0, Math.round(bytes))))
      .split("\n")
      .map((line) => (line ? "    " + line : line))
      .join("\n") + "\n"
  );
}

export async function buildPage() {
  const sources = await readSources();

  const functions = assertUniqueTopLevelNames(sources);

  const worker = workerBundleFrom(sources);
  const routingWorker = routingWorkerBundleFrom(sources);
  const snapshotWorker = snapshotWorkerBundleFrom(sources);
  const modules = orderModules(sources)
    .map((file) => {
      if (file === stringsFile) return pageStringsSource();
      const own = stripComments(sources.get(file).source, file !== workerSourceFile);
      const source = file === workerSourceFile ? withWorkerSource(own, worker.source) : own;
      // Имена модулей нужны сборщику для ошибок, но не исполняемому бандлу.
      // Повторные заголовки файлов съедают сетевой бюджет страницы.
      return stripModuleSyntax(source, file);
    });
  const script = compactPageCalls(modules, functions);
  assertParses("(function () {\n" + script + "\n})();", "страница");

  const cssFiles = await listFiles(srcDir, ".css");
  const css = stripCssComments((await Promise.all(cssFiles.map((file) => readFile(file, "utf8")))).join("\n"), true);

  // Шаблон страницы: стиль и скрипт встают внутрь неё. Обе страницы собираются
  // этой же подстановкой — различается только разметка.
  const pageFrom = (template) =>
    template
      // Комментарии шаблона нужны разработчику, но не браузеру. Снимаем их
      // ДО вклейки JS/CSS, чтобы не затронуть строки программ и выгрузок.
      .replace(/[ \t]*<!--[\s\S]*?-->/g, (comment) => SPLASH_SLOT.test(comment) ? comment : "")
      .replace(/[ \t]*<link[^>]+rel="stylesheet"[^>]*>\s*/i, () => "    <style>\n" + css + "\n    </style>\n")
      .replace(
        /[ \t]*<script[^>]+src="app\.js"[^>]*><\/script>\s*/i,
        () => "    <script>\n(function () {\n" + script + "\n})();\n    </script>\n",
      );

  // Заставка загрузки встаёт первой в `<body>` обеих страниц: её стиль и скрипт
  // работают, пока бандл ниже ещё едет. Размер страницы она узнаёт отсюда.
  const splash = splashFrom(await readFile(path.join(srcDir, SPLASH_FILE), "utf8"), script.length + css.length);
  const withSplash = (page) => {
    if (!SPLASH_SLOT.test(page)) throw new Error("В шаблоне страницы нет отметки заставки (<!-- splash: … -->)");
    return page.replace(SPLASH_SLOT, () => splash);
  };
  const html = withSplash(pageFrom(await readFile(path.join(srcDir, "index.html"), "utf8")));
  const view = withSplash(pageFrom(await readFile(path.join(srcDir, VIEW_PAGE_FILE), "utf8")));

  // Ресурсы страницы (шрифт), копия кодека и файлы веб-версии. Проверка ссылок
  // идёт по этому же списку: страница вправе сослаться только на то, что
  // сборка положила.
  const assets = await listAssets();
  const assetNames = assets.map((asset) => asset.name);
  const vendor = await listVendor();
  const library = await listScenarioLib();
  const extras = [
    [MANIFEST_FILE, manifestJson() + "\n"],
    [VIEW_MANIFEST_FILE, viewManifestJson() + "\n"],
    [VIEW_PAGE_FILE, view],
    [ICON_FILE, iconSvgFrom(html) + "\n"],
    [ICON_MASKABLE_FILE, maskableSvgFrom(iconSvgFrom(html)) + "\n"],
    // Проверка трасс — отдельным файлом: страница получает поток по имени и не
    // несёт вторую копию словаря в себе.
    [ROUTING_WORKER_FILE, routingWorker.source],
    [SNAPSHOT_WORKER_FILE, snapshotWorker.source],
    // В офлайн-кэш установки идут шрифт и распаковщик кодека: без первого
    // подписи на объекте без сети рисуются запасным шрифтом, без второго не
    // откроется ссылка.
    [WORKER_FILE, await workerScript(html, [...assetNames, ROUTING_WORKER_FILE, SNAPSHOT_WORKER_FILE, ...VENDOR_CACHED], view)],
    // Памятка едет в `dist/` как есть: ни склейки, ни подстановок в ней нет.
    [GUIDE_FILE, await readFile(path.join(webDir, GUIDE_FILE), "utf8")],
  ];
  const written = [
    PAGE_FILE,
    ...extras.map(([name]) => name),
    ...assetNames,
    ...vendor.map((file) => file.name),
    ...library.map((file) => file.name),
  ];

  assertPlainText(html);
  assertOffline(html, written);
  // Страница просмотра проходит те же проверки, что главная, — и ссылку на
  // **свой** манифест: чужой означал бы, что с домашнего экрана открывается
  // «Разметка».
  assertPlainText(view, VIEW_PAGE_FILE);
  assertCodeInside(view);
  assertLocalLinks(view, written, VIEW_MANIFEST_FILE);
  // Памятка — ещё одна страница той же папки, и правило офлайна на неё
  // распространяется: ни одного файла с чужого хоста (`assertGuideOffline`).
  const guide = extras.find(([name]) => name === GUIDE_FILE)[1];
  assertPlainText(guide, GUIDE_FILE);
  assertGuideOffline(guide, written);

  return { html, view, extras, assets, vendor, library, worker, modules: sources.size };
}

// Публикация копирует всю папку. Чужие файлы на диске не удаляем.
export async function assertPublishFiles(dir, allowed, prefix = "") {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) await assertPublishFiles(path.join(dir,entry.name),allowed,name + "/");
    else if (!entry.isFile() || !allowed.has(name)) throw new Error("Посторонний файл в dist/. Перенесите его из папки публикации перед сборкой.");
  }
}

export async function build() {
  const { html, view, extras, assets, vendor, library, worker, modules } = await buildPage();

  await mkdir(distDir, { recursive: true });
  const allowed = new Set([PAGE_FILE, ...extras.map(([name]) => name), ...[...assets,...vendor,...library].map(file => file.name)]);
  await assertPublishFiles(distDir, allowed);
  const out = path.join(distDir, PAGE_FILE);
  await writeFile(out, html, "utf8");
  for (const [name, content] of extras) await writeFile(path.join(distDir, name), content, "utf8");
  // Ресурсы, копия кодека и библиотека сценариев — побайтово: шрифт и wasm
  // двоичные, через utf8 они бы не выжили, а скрипт библиотеки обязан доехать
  // байт в байт — по нему сверяется отпечаток.
  for (const file of [...assets, ...vendor, ...library]) {
    const target = path.join(distDir, file.name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, await readFile(file.file));
  }

  return {
    file: out,
    bytes: Buffer.byteLength(html, "utf8"),
    viewBytes: Buffer.byteLength(view, "utf8"),
    modules,
    extras: extras.map(([name]) => name),
    assets: assets.map((asset) => asset.name),
    vendor: vendor.map((file) => file.name),
    library: library.map((file) => file.name),
    workerBytes: Buffer.byteLength(worker.source, "utf8"),
    workerModules: worker.modules.length,
  };
}

const runDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (runDirectly) {
  const result = await build();
  console.log(
    "dist/index.html: " + (result.bytes / 1024).toFixed(1) + " КБ, модулей: " + result.modules,
  );
  console.log("dist/" + VIEW_PAGE_FILE + ": " + (result.viewBytes / 1024).toFixed(1) + " КБ (тот же бандл)");
  console.log(
    "поток имитации внутри страницы: " + (result.workerBytes / 1024).toFixed(1) + " КБ, модулей: " + result.workerModules,
  );
  if (result.assets.length > 0) console.log("ресурсы страницы: " + result.assets.join(", "));
  if (result.vendor.length > 0) console.log("копия кодека: " + result.vendor.join(", "));
  if (result.library.length > 0) console.log("библиотека сценариев: " + result.library.length + " файлов в dist/scenarios/");
  console.log("рядом для веб-версии: " + result.extras.join(", "));
}
