// Шов таблиц: что окажется на бумаге у монтажника. Чистые функции от объекта
// модели — ни DOM, ни canvas. Проверяются группировки, сортировка и три
// текстовых формата; картинку и печать проверяет приёмка.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addCategory,
  addEquipment,
  addMark,
  addRoom,
  addScheme,
  addPlacement,
  addToGroup,
  addType,
  createProject,
  equipmentTypesInOrder,
  equipmentUsage,
  findRoom,
  blockLabelOf,
  labelOf,
  styleOf,
  setMarkControls,
  setMarkNumber,
  updateMark,
} from "../src/model.js";
import {
  equipmentTable,
  linksTable,
  marksTable,
  tableRowCount,
  toCsv,
  toMarkdown,
  toTsv,
  typesTable,
} from "../src/tables.js";

// Комната с рукописного листа: свет, выключатели и розетки одной спальни.
function tablesFixture() {
  let project = createProject({ name: "Квартира на Ленина" });
  const scheme = addScheme(project, { name: "1 этаж", width: 1000, height: 800 });
  project = scheme.project;
  const schemeId = scheme.scheme.id;
  const bedroom = addRoom(project, "Спальная Оли");
  project = bedroom.project;
  const hall = addRoom(project, "Холл");
  project = hall.project;

  const typeOf = (code) => project.markTypes.find((type) => type.code === code).id;
  const put = (code, patch) => {
    const added = addMark(project, {
      schemeId,
      typeId: typeOf(code),
      kind: "point",
      points: [{ x: 0.2, y: 0.3 }],
    });
    project = patch ? updateMark(added.project, added.mark.id, patch).project : added.project;
    return added.mark.id;
  };

  const room = bedroom.room.id;
  const spot1 = put("Т", { roomId: room, location: "точка под зеркалом", original: "В33" });
  const spot2 = put("Т", { roomId: room, location: "над кроватью", original: "В33" });
  const lamp1 = put("С", { roomId: room, location: "светильник над тумбой слева", original: "В34" });
  const socket1 = put("Р", { roomId: hall.room.id, location: "розетки у кресла" });

  return {
    get project() {
      return project;
    },
    set project(value) {
      project = value;
    },
    schemeId,
    typeOf,
    put,
    rooms: { bedroom: room, hall: hall.room.id },
    marks: { spot1, spot2, lamp1, socket1 },
  };
}

// Переименование поля — только в том, что видит человек (G164). Ключ в данных
// остался прежним (`mark.original`), и объект, размеченный до переименования,
// обязан открыться как был: тот же текст, в той же колонке, под новым именем.
// Метка здесь собирается руками, как её читают из файла прежней разметки, —
// через модель такую уже не поставишь мимо `updateMark`.
test("поле «Комментарий» читается из прежнего ключа данных", () => {
  const box = tablesFixture();
  const raw = { ...box.project.marks[0], location: "над кроватью", original: "L-12" };
  box.project = { ...box.project, marks: [raw, ...box.project.marks.slice(1)] };
  const table = marksTable(box.project, null, "category");
  assert.equal(table.columns[table.columns.length - 1], "Комментарий");
  assert.equal(table.columns.includes("В оригинале"), false, "прежнее имя поля осталось в шапке");
  const row = table.groups
    .flatMap((group) => group.rows)
    .find((item) => item.cells[0] === labelOf(box.project, raw.id));
  assert.equal(row.cells[row.cells.length - 1], "L-12");
  assert.equal(row.cells[row.cells.length - 2], "над кроватью");
});

test("таблица меток: шесть колонок, группы по категориям в порядке справочника, внутри — по типу и номеру", () => {
  const box = tablesFixture();
  const table = marksTable(box.project, null, "category");

  assert.deepEqual(table.columns, ["Обозначение", "Точек", "Тип", "Помещение", "Расположение", "Комментарий"]);
  assert.deepEqual(
    table.groups.map((group) => group.title),
    ["Свет", "Розетки"],
  );
  assert.equal(table.groups[0].color, "#1F6FEB");
  assert.equal(table.groups[1].color, "#D1242F");
  assert.deepEqual(
    table.groups[0].rows.map((row) => row.cells[0]),
    ["Т1", "Т2", "С1"],
  );
  assert.deepEqual(table.groups[0].rows[0].cells, [
    "Т1",
    "1",
    "Точечный светильник",
    "Спальная Оли",
    "точка под зеркалом",
    "В33",
  ]);
  assert.equal(table.groups[1].rows[0].color, "#D1242F");
});

test("разбивка переключается: по типам, по помещениям; метка без помещения уходит в последнюю группу", () => {
  const box = tablesFixture();
  const byType = marksTable(box.project, null, "type");
  assert.deepEqual(
    byType.groups.map((group) => group.title),
    ["Т — Точечный светильник", "С — Светильник", "Р — Розетка"],
  );
  assert.deepEqual(byType.groups[0].rows.map((row) => row.cells[0]), ["Т1", "Т2"]);

  box.put("В");
  const byRoom = marksTable(box.project, null, "room");
  assert.deepEqual(
    byRoom.groups.map((group) => group.title),
    ["Спальная Оли", "Холл", "Без помещения"],
  );
  assert.deepEqual(byRoom.groups[0].rows.map((row) => row.cells[0]), ["Т1", "Т2", "С1"]);
  assert.deepEqual(byRoom.groups[2].rows.map((row) => row.cells[0]), ["В1"]);
});

// Цвет помещения виден на плане контуром; на бумаге тем же цветом красится
// заголовок его группы — лист и схема должны узнаваться одним цветом.
test("заголовок группы по помещению взят из цвета помещения", () => {
  const box = tablesFixture();
  box.put("В");
  const byRoom = marksTable(box.project, null, "room");
  const bedroom = box.project.rooms.find((room) => room.id === box.rooms.bedroom);
  const hall = box.project.rooms.find((room) => room.id === box.rooms.hall);
  assert.equal(byRoom.groups[0].color, bedroom.color);
  assert.equal(byRoom.groups[1].color, hall.color);
  assert.notEqual(bedroom.color, hall.color);
  // «Без помещения» красить нечем.
  assert.equal(byRoom.groups[2].color, null);
});

test("скрытое фильтром в таблицу не попадает: категории, поиск и отдельная схема", () => {
  const box = tablesFixture();
  const sockets = box.project.categories.find((category) => category.name === "Розетки");
  const onlySockets = marksTable(box.project, { categoryIds: [sockets.id] }, "category");
  assert.deepEqual(onlySockets.groups.map((group) => group.title), ["Розетки"]);

  const byQuery = marksTable(box.project, { query: "в33" }, "category");
  assert.deepEqual(byQuery.groups[0].rows.map((row) => row.cells[0]), ["Т1", "Т2"]);

  const second = addScheme(box.project, { name: "2 этаж", width: 1000, height: 800 });
  box.project = second.project;
  const alien = addMark(box.project, {
    schemeId: second.scheme.id,
    typeId: box.typeOf("Т"),
    kind: "point",
    points: [{ x: 0.5, y: 0.5 }],
  });
  box.project = alien.project;
  const whole = marksTable(box.project, null, "category");
  assert.deepEqual(whole.groups[0].rows.map((row) => row.cells[0]), ["Т1", "Т2", "Т3", "С1"]);
  const onlySecond = marksTable(box.project, { schemeId: second.scheme.id }, "category");
  assert.deepEqual(onlySecond.groups[0].rows.map((row) => row.cells[0]), ["Т3"]);
});

test("блок даёт строку на каждую метку; от урезанного фильтром блока остаются видимые", () => {
  const box = tablesFixture();
  const block = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: box.typeOf("Р"),
    kind: "point",
    points: [{ x: 0.4, y: 0.4 }, { x: 0.45, y: 0.4 }],
    blockMode: "each",
  });
  box.project = block.project;
  box.project = updateMark(box.project, block.marks[0].id, { location: "розетки у кровати слева" }).project;
  box.project = updateMark(box.project, block.marks[1].id, { location: "розетки у кровати справа" }).project;

  const table = marksTable(box.project, null, "category");
  const sockets = table.groups.find((group) => group.title === "Розетки");
  assert.deepEqual(sockets.rows.map((row) => row.cells[0]), ["Р1", "Р2", "Р3"]);
  assert.equal(sockets.rows[1].cells[2], "Розетка");
  assert.equal(sockets.rows[1].cells[4], "розетки у кровати слева");
  assert.equal(sockets.rows[2].cells[4], "розетки у кровати справа");

  const half = marksTable(box.project, { query: "кровати справа" }, "category");
  assert.deepEqual(half.groups[0].rows.map((row) => row.cells[0]), ["Р3"]);
});

test("смешанный блок — строка на каждую метку, у каждой свой тип", () => {
  const box = tablesFixture();
  const sw = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: box.typeOf("В"),
    kind: "point",
    points: [{ x: 0.6, y: 0.6 }],
  });
  box.project = sw.project;
  const socket = addToGroup(box.project, sw.mark.id, "right", { typeId: box.typeOf("Р") });
  box.project = socket.project;
  const twin = addToGroup(box.project, socket.mark.id, "right", { typeId: box.typeOf("Р") });
  box.project = twin.project;
  box.project = updateMark(box.project, sw.mark.id, { location: "у двери" }).project;

  const table = marksTable(box.project, null, "category");
  const rows = table.groups.flatMap((group) => group.rows.map((row) => ({ title: group.title, cells: row.cells })));
  const switches = rows.filter((row) => row.cells[0] === "В1");
  assert.equal(switches.length, 1);
  assert.equal(switches[0].title, "Выключатели");
  assert.equal(switches[0].cells[2], "Выключатель");
  assert.equal(switches[0].cells[4], "у двери");

  // Розетки из того же блока стоят своими строками в своей категории:
  // общей строки «В1, Р2Р3» на листе больше нет.
  assert.deepEqual(
    rows.filter((row) => row.title === "Розетки").map((row) => [row.cells[0], row.cells[2]]),
    [["Р1", "Розетка"], ["Р2", "Розетка"], ["Р3", "Розетка"]],
  );

  // Лист розеток: от смешанного блока остаются видимые метки, каждая строкой.
  const sockets = box.project.categories.find((category) => category.name === "Розетки");
  const onlySockets = marksTable(box.project, { categoryIds: [sockets.id] }, "category");
  assert.deepEqual(onlySockets.groups.map((group) => group.title), ["Розетки"]);
  assert.deepEqual(onlySockets.groups[0].rows.map((row) => row.cells[0]), ["Р1", "Р2", "Р3"]);
  assert.equal(onlySockets.groups[0].rows[1].cells[2], "Розетка");
});

// Маленькая таблица на одну строку: её текстовый вид выписан вручную, чтобы
// сверять не «то же, что считает код», а то, что увидит Excel и Markdown.
function tablesOneRow(box) {
  const sockets = box.project.categories.find((category) => category.name === "Розетки");
  return marksTable(box.project, { categoryIds: [sockets.id] }, "category");
}

test("CSV для русского Excel: BOM, CRLF, кавычки вокруг разделителя", () => {
  const box = tablesFixture();
  const csv = toCsv(tablesOneRow(box));
  // Раскладку листа держит отдельный тест ниже; здесь — кодировка и кавычки.
  assert.ok(csv.startsWith("\uFEFF"), "BOM в начале — иначе Excel читает кириллицу как «ÐŸÐš1»");
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(csv.split("\n").every((line) => line === "" || line.endsWith("\r")), true);

  box.project = updateMark(box.project, box.marks.socket1, { location: 'слева; справа "у окна"' }).project;
  const quoted = toCsv(tablesOneRow(box));
  assert.ok(quoted.includes(';"слева; справа ""у окна""";'));
});

test("Markdown читается как документ: заголовок объекта, подзаголовок группы, таблица", () => {
  const box = tablesFixture();
  assert.equal(
    toMarkdown(tablesOneRow(box)),
    [
      "# Квартира на Ленина",
      "",
      "_Показаны только: Розетки_",
      "",
      "## Розетки",
      "",
      "| Обозначение | Точек | Тип | Помещение | Расположение | Комментарий |",
      "| --- | --- | --- | --- | --- | --- |",
      "| Р1 | 1 | Розетка | Холл | розетки у кресла |  |",
      "",
      "## Итого",
      "",
      "| Название | Точек |",
      "| --- | --- |",
      "| Розетки | 1 |",
      "| — Р — Розетка | 1 |",
      "| Всего точек | 1 |",
      "",
    ].join("\n"),
  );

  box.project = updateMark(box.project, box.marks.socket1, { location: "слева | справа" }).project;
  assert.ok(toMarkdown(tablesOneRow(box)).includes("| слева \\| справа |"));
});

test("буфер обмена — табуляции без BOM: вставляется в Таблицы колонками", () => {
  const box = tablesFixture();
  assert.equal(
    toTsv(tablesOneRow(box)),
    [
      "Обозначение\tТочек\tТип\tПомещение\tРасположение\tКомментарий",
      "Розетки",
      "Р1\t1\tРозетка\tХолл\tрозетки у кресла\t",
    ].join("\n"),
  );
});

// Все строки справочника подряд, в порядке секций — прежний плоский список.
function tablesTypeRows(table) {
  return table.groups.flatMap((group) => group.rows);
}

test("справочник типов — легенда листа: код, название, знак", () => {
  const box = tablesFixture();
  const table = typesTable(box.project);
  // Колонки «Цвет» нет — заказчик попросил её убрать. Колонки «Категория»
  // тоже: она дублировала заголовок секции в каждой строке. И колонки
  // «Линия» нет: знак у типа один, и колонка знака одна.
  assert.deepEqual(table.columns, ["Код", "Название", "Форма"]);
  const rows = tablesTypeRows(table);
  assert.equal(rows.length, 56);
  assert.deepEqual(rows[0].cells, ["Т", "Точечный светильник", "Круг с крестом (как у категории)"]);
  // Сам цвет никуда не делся: он остался полосой слева у строки.
  assert.equal(rows[0].color, "#1F6FEB");
  assert.equal(rows.every((row) => !row.cells.some((cell) => /^#[0-9A-F]{6}$/.test(cell))), true);
  assert.deepEqual(
    rows.map((row) => row.cells[0]),
    // prettier-ignore
    ["Т", "С", "ПК", "ТР", "ПС", "Л", "ПШ", "ППл", "ПКШ", "ЛЮ", "Н", "Бр", "ЛВ", "ПЛ", "ПЗ",
     "В", "ВВ", "П", "ПП", "ВВВ", "МВ", "Р", "РC", "Б", "К", "ВЫТ", "ОВ", "ВЕНТ", "ТМ", "ТП", "W", "ПУ", "ВП", "УК",
     "Д", "КШ", "СУШ", "ДЭП", "РП", "КАМ", "НЕ", "РЕС", "ПРО", "ТВ", "ДП", "ДД", "ДО", "ДПр", "ДК", "ДОС",
     "Щ", "ЩС", "ВР", "КН", "КВ", "ПОС"],
  );
  assert.equal(tableRowCount(table), 56);
});

test("знак типа — одна колонка: у точечного фигура, у линейного начертание со словом «линия»", () => {
  const box = tablesFixture();
  const rows = tablesTypeRows(typesTable(box.project));
  const signOf = (code) => rows.find((row) => row.cells[0] === code).cells[2];

  // Точечный тип со своей фигурой — фигура и есть.
  assert.equal(signOf("ВВ"), "Квадрат с чертой");
  assert.equal(signOf("ПУ"), "Квадрат с разъёмом");
  assert.equal(signOf("В"), "Квадрат");
  assert.equal(signOf("Р"), "Круг с двумя точками");

  // Линейный: начертание, и в конце «линия» — иначе «Двойная» в колонке
  // «Форма» читалась бы как ещё одна фигура.
  assert.equal(signOf("ТР"), "Двойная, линия");
  assert.equal(signOf("ПШ"), "Пунктирная, линия");
  assert.equal(signOf("ПКШ"), "Волнистая, линия");
  assert.equal(signOf("ПЛ"), "Змейка, линия");

  // Знак, взятый у категории, назван унаследованным, но сам знак идёт первым:
  // слова заказчика — «пусть название будет первым». Колонку читают сверху
  // вниз, ища знак, и приставка отодвигала бы его вправо.
  assert.equal(signOf("Т"), "Круг с крестом (как у категории)");
  assert.equal(signOf("КШ"), "Ромб (как у категории)");
  assert.equal(signOf("Л"), "Сплошная, линия (как у категории)");
  // Все унаследованные строки шаблона — и ни одной лишней. Их четырнадцать:
  // справочник заказчика нарочно держит семь типов света под знаком категории.
  assert.deepEqual(
    rows.filter((row) => row.cells[2].includes("(как у категории)")).map((row) => row.cells[0]),
    // prettier-ignore
    ["Т", "С", "ПК", "ПС", "Л", "ППл", "ЛЮ", "Бр", "Д", "КШ", "СУШ", "ДЭП", "РЕС", "ВР"],
  );

  // Название знака не трогается: регистр остаётся тем же, что в словаре.
  const own = addCategory(box.project, { name: "Слаботочка", color: "#7A3B12", shape: "square-jack" });
  const withType = addType(own.project, { code: "СЛ", name: "Слаботочная линия", categoryId: own.category.id });
  const custom = tablesTypeRows(typesTable(withType.project));
  assert.equal(custom.at(-1).cells[2], "Квадрат с разъёмом (как у категории)");

  // Вид у типа один, и колонок знака тоже одна: пустых ячеек в ней нет.
  assert.equal(rows.every((row) => row.cells[2].trim().length > 0), true);
  assert.equal(rows.every((row) => row.cells.length === 3), true);
});

test("справочник типов разбит по категориям, в заголовке — цвет словами и кодом", () => {
  const box = tablesFixture();
  const table = typesTable(box.project);
  // Слова заказчика: «у категории пиши её название, потом цвет: зелёный
  // (#00FF00)». Тёмная бирюза датчиков и коричневый щита называются так, как
  // их называет сам шаблон, — значит, счёт имени сходится с глазом.
  assert.deepEqual(
    table.groups.map((group) => group.title),
    [
      "Свет · синий (#1F6FEB)",
      "Выключатели · зелёный (#2DA44E)",
      "Розетки · красный (#D1242F)",
      "Климат · оранжевый (#E36209)",
      "Сетевое оборудование · фиолетовый (#8250DF)",
      "Домофон · пурпурный (#D901C4)",
      "Карнизы · коричневый (#9D4C01)",
      "Электроприборы · зелёный (#1DAB1D)",
      "Кинотеатр · синий (#001BDD)",
      "Датчики · тёмно-бирюзовый (#164E63)",
      "Щит · коричневый (#6E4B1F)",
      "Сантехника · пурпурный (#E80098)",
    ],
  );
  // Цвет секции — тот же, которым PNG и печать красят заголовок: своего
  // способа рисовать полосу у справочника нет.
  // prettier-ignore
  assert.deepEqual(table.groups.map((group) => group.color), [
    "#1F6FEB", "#2DA44E", "#D1242F", "#E36209", "#8250DF", "#D901C4", "#9d4c01",
    "#1DAB1D", "#001BDD", "#164E63", "#6E4B1F", "#E80098",
  ]);
  assert.deepEqual(table.groups.map((group) => group.level), table.groups.map(() => 1));
  assert.equal(table.groups[2].rows[0].cells[0], "Р");

  // Цвет, заведённый пользователем, называется так же, как цвета шаблона:
  // словарь соответствий тут ничего бы не нашёл.
  const own = addCategory(box.project, { name: "Слаботочка", color: "#7A3B12", shape: "circle" });
  const custom = typesTable(
    addType(own.project, { code: "СЛ", name: "Слаботочная линия", categoryId: own.category.id }).project,
  );
  assert.equal(custom.groups.at(-1).title, "Слаботочка · коричневый (#7A3B12)");
});

test("справочник типов: разбивка доезжает в Markdown и в буфер, а в CSV — колонкой", () => {
  const box = tablesFixture();
  const table = typesTable(box.project);

  // CSV читают фильтром Excel, и заголовок-строка утаскивался бы в данные:
  // категория возвращается колонкой — той самой, что ушла из строк.
  const csv = toCsv(table).split("\r\n");
  assert.equal(csv[0], "﻿Справочник типов");
  assert.equal(csv[2], "Категория;Код;Название;Форма");
  assert.equal(csv[3], "Свет;Т;Точечный светильник;Круг с крестом (как у категории)");
  // Начертание с запятой внутри ячейки CSV не разъезжается на две колонки:
  // разделитель здесь «;», и «Двойная, линия» остаётся одной ячейкой.
  assert.ok(csv.includes("Свет;ТР;Трек;Двойная, линия"));
  // Пустого столбца в CSV нет: шапка и каждая строка одной длины.
  const width = csv[2].split(";").length;
  assert.equal(width, 4);
  for (const line of csv.slice(3)) {
    if (line === "") continue;
    assert.equal(line.split(";").length, width, "строка CSV другой ширины: " + line);
  }
  assert.equal(csv.join("\r\n").includes(";;"), false);

  const markdown = toMarkdown(table).split("\n");
  assert.equal(markdown[0], "# Справочник типов");
  assert.equal(markdown[2], "## Свет · синий (#1F6FEB)");
  assert.equal(markdown[4], "| Код | Название | Форма |");
  assert.ok(markdown.includes("## Розетки · красный (#D1242F)"));
  assert.ok(markdown.includes("| Л | Лента | Сплошная, линия (как у категории) |"));

  const tsv = toTsv(table).split("\n");
  assert.deepEqual(tsv.slice(0, 3), [
    "Код\tНазвание\tФорма",
    "Свет · синий (#1F6FEB)",
    "Т\tТочечный светильник\tКруг с крестом (как у категории)",
  ]);
  // Запятая в буфер обмена едет как есть: на колонки там режет табуляция.
  assert.ok(tsv.includes("ТР\tТрек\tДвойная, линия"));
});

test("лист, сужённый фильтром по помещению, называет это помещение — как на рукописном листе", () => {
  const box = tablesFixture();
  const table = marksTable(box.project, { roomId: box.rooms.bedroom }, "category");
  assert.equal(table.title, "Квартира на Ленина");
  assert.equal(table.room, "Спальная Оли");
  assert.deepEqual(table.groups.map((group) => group.title), ["Свет"]);
  assert.equal(marksTable(box.project, null, "category").room, "");

  // Комната идёт отдельной строкой сразу под заголовком объекта, а не только
  // в колонке «Помещение»: по распечатке должно быть видно, что лист — по комнате.
  assert.equal(toCsv(table).split("\r\n")[1], "Спальная Оли");
  assert.deepEqual(toMarkdown(table).split("\n").slice(0, 3), ["# Квартира на Ленина", "", "**Спальная Оли**"]);
});

test("перевод строки в ячейке не разрывает вставку в Таблицы", () => {
  const box = tablesFixture();
  box.project = updateMark(box.project, box.marks.socket1, { location: "слева\nи справа\tу окна" }).project;
  const lines = toTsv(tablesOneRow(box)).split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "Р1\t1\tРозетка\tХолл\tслева и справа у окна\t");
});

test("лист, сужённый галочками или поиском, говорит об этом строкой; полный лист молчит", () => {
  const box = tablesFixture();
  const sockets = box.project.categories.find((category) => category.name === "Розетки");

  const onlySockets = marksTable(box.project, { categoryIds: [sockets.id] }, "category");
  assert.equal(onlySockets.note, "Показаны только: Розетки");
  // Строка идёт рядом с комнатой — сразу под заголовком объекта.
  assert.equal(toCsv(onlySockets).split("\r\n")[1], "Показаны только: Розетки");

  const partialType = marksTable(box.project, { typeIds: [box.typeOf("Т")] }, "category");
  assert.equal(partialType.note, "Часть меток скрыта фильтром — лист неполный");
  assert.equal(marksTable(box.project, { query: "в33" }, "category").note, "Часть меток скрыта фильтром — лист неполный");

  assert.equal(marksTable(box.project, null, "category").note, "");
  assert.equal(
    marksTable(box.project, { categoryIds: null, typeIds: null, roomId: null, query: "" }, "category").note,
    "",
  );
  assert.equal(marksTable(box.project, { roomId: box.rooms.bedroom }, "category").note, "");
});

// Повтор номера — приём заказчика: несколько точечных светильников одной группы
// подписаны Т1. Обозначение у них одно — значит, и строка одна, а расположение
// каждой склеивается в её ячейке.
test("метки блока с повторённым номером дают одну строку и одно обозначение", () => {
  const box = tablesFixture();
  const added = addToGroup(box.project, box.marks.spot1, "right");
  box.project = setMarkNumber(added.project, added.mark.id, 1).project;
  box.project = updateMark(box.project, added.mark.id, { location: "вторая в группе" }).project;

  const table = marksTable(box.project, null, "category");
  assert.deepEqual(
    table.groups[0].rows.map((row) => row.cells[0]),
    ["Т1", "Т2", "С1"],
  );
  assert.deepEqual(table.groups[0].rows[0].cells.slice(1, 5), [
    "2",
    "Точечный светильник",
    "Спальная Оли",
    "точка под зеркалом; вторая в группе",
  ]);
});

// Обозначение — это то, что написано на плане: две метки с одним обозначением
// монтажник читает как одну позицию, и строка у них одна — даже когда они
// стоят в разных комнатах и в блок не собраны.
test("метки с совпадающим обозначением сводятся в одну строку и вне блока", () => {
  const box = tablesFixture();
  box.project = setMarkNumber(box.project, box.marks.spot2, 1).project;
  box.project = updateMark(box.project, box.marks.spot2, { roomId: box.rooms.hall }).project;

  const light = marksTable(box.project, null, "category").groups[0];
  assert.deepEqual(light.rows.map((row) => row.cells[0]), ["Т1", "С1"]);
  assert.deepEqual(light.rows[0].cells, [
    "Т1",
    "2",
    "Точечный светильник",
    "Спальная Оли, Холл",
    "точка под зеркалом; над кроватью",
    "В33",
  ]);
});

// Длинный код («ПОДСВЕТКА» вместо «П») доезжает в колонку целиком: сворачивать
// в таблице нечего — строка на метку, и обозначение у каждой своё.
test("длинный код виден в колонке «Обозначение» целиком, а на плане блок свёрнут", () => {
  const box = tablesFixture();
  const light = box.project.categories.find((category) => category.name === "Свет");
  const added = addType(box.project, { code: "ПОДСВЕТКА", name: "Подсветка ниши", categoryId: light.id });
  box.project = added.project;
  const block = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: added.type.id,
    kind: "point",
    points: [{ x: 0.5, y: 0.5 }, { x: 0.55, y: 0.5 }, { x: 0.6, y: 0.5 }],
    blockMode: "each",
  });
  box.project = block.project;

  const group = marksTable(box.project, null, "type").groups.find(
    (item) => item.title === "ПОДСВЕТКА — Подсветка ниши",
  );
  assert.deepEqual(group.rows.map((row) => row.cells[0]), ["ПОДСВЕТКА1", "ПОДСВЕТКА2", "ПОДСВЕТКА3"]);
  // Подпись блока на плане заказчик не трогал: она одна и свёрнута в диапазон.
  assert.equal(blockLabelOf(box.project, block.group.id), "ПОДСВЕТКА1–3");
});

// ——— двухуровневая разбивка: помещение, внутри — категории или типы ————

test("галка «по помещениям» даёт два уровня: помещение, внутри — прежняя разбивка", () => {
  const box = tablesFixture();
  box.put("В");
  const table = marksTable(box.project, null, "category", { byRoom: true });

  assert.equal(table.byRoom, true);
  assert.deepEqual(
    table.groups.map((group) => [group.level, group.title]),
    [
      [1, "Спальная Оли"],
      [2, "Свет"],
      [1, "Холл"],
      [2, "Розетки"],
      [1, "Без помещения"],
      [2, "Выключатели"],
    ],
  );
  // Строки живут только во внутренних группах; заголовок помещения их не несёт.
  assert.deepEqual(table.groups[0].rows, []);
  assert.deepEqual(table.groups[1].rows.map((row) => row.cells[0]), ["Т1", "Т2", "С1"]);
  assert.deepEqual(table.groups[3].rows.map((row) => row.cells[0]), ["Р1"]);
  assert.deepEqual(table.groups[5].rows.map((row) => row.cells[0]), ["В1"]);

  // Цвет помещения — у его заголовка, цвет категории — у внутренней группы.
  const bedroom = box.project.rooms.find((room) => room.id === box.rooms.bedroom);
  assert.equal(table.groups[0].color, bedroom.color);
  assert.equal(table.groups[1].color, "#1F6FEB");
  assert.equal(table.groups[4].color, null);
  // Идентификаторы внутренних групп не сталкиваются между помещениями.
  assert.equal(new Set(table.groups.map((group) => group.id)).size, table.groups.length);
});

test("внутри помещений разбивка переключается на типы; «по помещениям» в списке не задваивает уровень", () => {
  const box = tablesFixture();
  const byType = marksTable(box.project, null, "type", { byRoom: true });
  assert.deepEqual(
    byType.groups.map((group) => [group.level, group.title]),
    [
      [1, "Спальная Оли"],
      [2, "Т — Точечный светильник"],
      [2, "С — Светильник"],
      [1, "Холл"],
      [2, "Р — Розетка"],
    ],
  );
  assert.deepEqual(byType.groups[1].rows.map((row) => row.cells[0]), ["Т1", "Т2"]);

  const twice = marksTable(box.project, null, "room", { byRoom: true });
  assert.equal(twice.byRoom, false);
  assert.deepEqual(
    twice.groups.map((group) => [group.level, group.title]),
    [
      [1, "Спальная Оли"],
      [1, "Холл"],
    ],
  );
  assert.deepEqual(twice.groups[0].rows.map((row) => row.cells[0]), ["Т1", "Т2", "С1"]);
});

test("два уровня видны и в тексте: помещение — заголовок, разбивка внутри — подзаголовок", () => {
  const box = tablesFixture();
  const table = marksTable(box.project, { roomId: box.rooms.hall }, "category", { byRoom: true });
  assert.deepEqual(toMarkdown(table).split("\n").slice(0, 8), [
    "# Квартира на Ленина",
    "",
    "**Холл**",
    "",
    "## Холл",
    "",
    "### Розетки",
    "",
  ]);
  // В CSV уровней нет: заголовки групп заменены колонкой «Категория».
  assert.deepEqual(toCsv(table).split("\r\n").slice(0, 5), [
    "﻿Квартира на Ленина",
    "Холл",
    "",
    "Категория;Обозначение;Точек;Тип;Помещение;Расположение;Комментарий",
    "Розетки;Р1;1;Розетка;Холл;розетки у кресла;",
  ]);
});

// ——— таблица связей: что чем управляет ————————————————————————————————

// К меткам примера добавлены два выключателя: В1 в спальне управляет точками
// Т1 и Т2, В2 из холла — светильником С1 в спальне («В3 → Т1, Т2, Т3»
// с рукописного листа).
function tablesLinksFixture() {
  const box = tablesFixture();
  const switchOne = box.put("В", { roomId: box.rooms.bedroom, location: "у входа" });
  const switchTwo = box.put("В", { roomId: box.rooms.hall });
  box.project = setMarkControls(box.project, switchOne, [box.marks.spot1, box.marks.spot2]).project;
  box.project = setMarkControls(box.project, switchTwo, [box.marks.lamp1]).project;
  return { box, switchOne, switchTwo };
}

test("таблица связей: обе стороны, обозначение с помещением, чужая комната в скобках", () => {
  const { box } = tablesLinksFixture();
  const table = linksTable(box.project, null);

  assert.deepEqual(table.columns, ["Обозначение", "Тип", "Помещение", "Расположение", "Канал", "Связанные метки"]);
  assert.deepEqual(
    table.groups.map((group) => [group.level, group.title]),
    [
      [1, "Управляет"],
      [1, "Управляется от"],
    ],
  );

  const forward = table.groups[0];
  assert.deepEqual(forward.rows.map((row) => row.cells[0]), ["В1", "В2"]);
  // Канал не указан — колонка пустая: связь без канала законна, и лист
  // объекта, размеченного до каналов, читается как читался.
  assert.deepEqual(forward.rows[0].cells, ["В1", "Выключатель", "Спальная Оли", "у входа", "", "Т1, Т2"]);
  // Метка из другой комнаты названа вместе с комнатой: на объекте в три этажа
  // «С1» без помещения ничего не говорит.
  assert.deepEqual(forward.rows[1].cells, ["В2", "Выключатель", "Холл", "", "", "С1 (Спальная Оли)"]);

  const back = table.groups[1];
  assert.deepEqual(back.rows.map((row) => row.cells[0]), ["Т1", "Т2", "С1"]);
  assert.equal(back.rows[0].cells[5], "В1");
  assert.equal(back.rows[2].cells[5], "В2 (Холл)");
});

test("в таблице связей нет меток без связей, а висящая ссылка не выглядит нормальной строкой", () => {
  const { box, switchOne } = tablesLinksFixture();
  const table = linksTable(box.project, null);
  // Р1 ничем не управляет и никем не управляется — строки у неё нет,
  // но лист говорит, сколько таких меток осталось за бортом.
  assert.equal(
    table.groups.every((group) => group.rows.every((row) => row.cells[0] !== "Р1")),
    true,
  );
  assert.equal(table.unlinked, 1);

  // Ссылка в никуда: метку удалили мимо модели, ссылка осталась.
  const broken = {
    ...box.project,
    marks: box.project.marks.map((mark) =>
      mark.id === switchOne ? { ...mark, controls: [...mark.controls, "нет-такой-метки"] } : mark,
    ),
  };
  const row = linksTable(broken, null).groups[0].rows[0];
  assert.equal(row.cells[5], "Т1, Т2, ссылка потеряна");
  assert.equal(row.problem, true);
});

test("галка «по помещениям» разводит связи по комнатам внутри каждой стороны", () => {
  const { box } = tablesLinksFixture();
  const table = linksTable(box.project, null, { byRoom: true });
  assert.deepEqual(
    table.groups.map((group) => [group.level, group.title]),
    [
      [1, "Управляет"],
      [2, "Спальная Оли"],
      [2, "Холл"],
      [1, "Управляется от"],
      [2, "Спальная Оли"],
    ],
  );
  assert.deepEqual(table.groups[1].rows.map((row) => row.cells[0]), ["В1"]);
  assert.deepEqual(table.groups[2].rows.map((row) => row.cells[0]), ["В2"]);
  assert.deepEqual(table.groups[4].rows.map((row) => row.cells[0]), ["Т1", "Т2", "С1"]);
  assert.deepEqual(table.groups[0].rows, []);
});

// ——— количество точек за строкой и итоги ——————————————————————————————

test("строка называет, сколько точек за ней стоит: блок одной меткой, повторы обозначения, лента", () => {
  const box = tablesFixture();
  // «Одна метка на блок» — три розетки в одной рамке под общим обозначением.
  const block = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: box.typeOf("Р"),
    kind: "point",
    points: [{ x: 0.4, y: 0.4 }, { x: 0.45, y: 0.4 }, { x: 0.5, y: 0.4 }],
    blockMode: "single",
  });
  box.project = block.project;
  // Лента — одна линия из четырёх вершин, а не четыре ленты.
  const strip = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: box.typeOf("Л"),
    kind: "line",
    points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.3, y: 0.3 }, { x: 0.1, y: 0.3 }],
  });
  box.project = strip.project;
  // Два светильника с одним обозначением сводятся в строку — точек всё равно две.
  const twin = box.put("С");
  box.project = setMarkNumber(box.project, twin, 1).project;

  const table = marksTable(box.project, null, "category");
  assert.equal(table.columns[1], "Точек");
  const cell = (label) => {
    for (const group of table.groups) {
      const row = group.rows.find((item) => item.cells[0] === label);
      if (row) return row.cells[1];
    }
    return null;
  };
  assert.equal(cell("Р2"), "3");
  assert.equal(cell("Л1"), "1");
  assert.equal(cell("С1"), "2");
  assert.equal(cell("Т1"), "1");
});

test("итоги считают точки по типам и категориям, а не последний номер", () => {
  const box = tablesFixture();
  box.project = addMark(box.project, {
    schemeId: box.schemeId,
    typeId: box.typeOf("Р"),
    kind: "point",
    points: [{ x: 0.4, y: 0.4 }, { x: 0.45, y: 0.4 }, { x: 0.5, y: 0.4 }],
    blockMode: "single",
  }).project;

  const table = marksTable(box.project, null, "category");
  assert.deepEqual(
    table.totals.map((row) => [row.level, row.title, row.count]),
    [
      [1, "Свет", 3],
      [2, "Т — Точечный светильник", 2],
      [2, "С — Светильник", 1],
      [1, "Розетки", 4],
      [2, "Р — Розетка", 4],
    ],
  );
  assert.equal(table.totalCount, 7);
  assert.equal(table.totals[3].category, "Розетки");

  // Сужение листа комнатой и фильтром доезжает до итогов: иначе по ним закажут не то.
  const hall = marksTable(box.project, { roomId: box.rooms.hall }, "category");
  assert.deepEqual(hall.totals.map((row) => [row.title, row.count]), [["Розетки", 1], ["Р — Розетка", 1]]);
  assert.equal(hall.totalCount, 1);
});

test("CSV — таблица для Excel: шапка сверху, категория колонкой, итоги за пустой строкой", () => {
  const box = tablesFixture();
  const csv = toCsv(tablesOneRow(box));
  assert.equal(
    csv,
    "﻿" +
      [
        "Квартира на Ленина",
        "Показаны только: Розетки",
        "",
        "Категория;Обозначение;Точек;Тип;Помещение;Расположение;Комментарий",
        "Розетки;Р1;1;Розетка;Холл;розетки у кресла;",
        "",
        "Итого",
        "Категория;Тип;Точек",
        "Розетки;Р — Розетка;1",
        "Всего точек;;1",
      ].join("\r\n") +
      "\r\n",
  );
  // Заголовков-строк между данными больше нет: фильтр Excel их не подхватит.
  assert.equal(csv.includes("\r\nРозетки\r\n"), false);
});

// ——— таблица оборудования: что куда ставить и сколько закупать ————————

function tablesEquipmentFixture() {
  const box = tablesFixture();
  // Тип берётся из стартового справочника объекта — того самого, что копируется
  // в новый объект вместе с типами меток. У диммера типа нет намеренно: пустой
  // тип законен, и лист обязан это пережить.
  const relayType = equipmentTypesInOrder(box.project).find((item) => item.name === "Реле 2 канала");
  const relay = addEquipment(box.project, {
    name: "Реле двухканальное",
    vendor: "Aqara",
    code: "RL-2",
    typeId: relayType.id,
  });
  box.project = relay.project;
  const dimmer = addEquipment(box.project, { name: "Диммер", vendor: "Shelly" });
  box.project = dimmer.project;

  box.project = addPlacement(box.project, {
    equipmentId: relay.equipment.id,
    markId: box.marks.spot1,
    links: [box.marks.lamp1],
  }).project;
  box.project = addPlacement(box.project, { equipmentId: relay.equipment.id, markId: box.marks.spot2 }).project;
  box.project = addPlacement(box.project, { equipmentId: dimmer.equipment.id, markId: box.marks.socket1 }).project;
  return { box, relay: relay.equipment.id, dimmer: dimmer.equipment.id };
}

// Заказчик: «не объединяй по устройству, а так же как в таблице Метки —
// отдельным столбцом указывай название оборудования». Объединение прятало
// главное: подряд шли три строки одного реле, и чтобы узнать, что стоит в
// этой точке, приходилось искать заголовок выше.
test("таблица оборудования: строка на размещение, модель — колонкой", () => {
  const { box } = tablesEquipmentFixture();
  const table = equipmentTable(box.project, null);

  assert.deepEqual(table.columns, [
    "Обозначение",
    "Модель",
    "Тип оборудования",
    "Помещение",
    "Расположение",
    "Связанные метки",
  ]);
  // Групп по модели больше нет: один список без заголовков.
  assert.deepEqual(table.groups.map((group) => [group.level, group.title]), [[1, ""]]);
  const rows = table.groups[0].rows;
  assert.deepEqual(rows.map((row) => row.cells[0]), ["Т1", "Т2", "Р1"]);
  assert.deepEqual(rows.map((row) => row.cells[1]), ["Реле двухканальное", "Реле двухканальное", "Диммер"]);
  assert.deepEqual(rows[0].cells, ["Т1", "Реле двухканальное", "Реле 2 канала", "Спальная Оли", "точка под зеркалом", "С1"]);
  // Тип у модели не заполнен — ячейка пустая, и это не поломка.
  assert.deepEqual(rows[2].cells, ["Р1", "Диммер", "", "Холл", "розетки у кресла", ""]);
  // Цвет строки — цвет типа метки: по нему строка на бумаге узнаётся так же,
  // как метка на плане.
  assert.equal(rows[0].color, styleOf(box.project, box.project.marks[0].typeId).color);
  // Колонки группы у этого листа нет — иначе в CSV встала бы пустая шестая.
  assert.equal(table.groupColumn, "");
  assert.equal(rows[0].group, undefined);
  assert.equal(tableRowCount(table), 3);
});

// Разбивка по помещениям осталась одна и работает как в листе меток: секция
// на помещение, строки внутри неё, без второго уровня по моделям.
test("оборудование по помещениям: секция на помещение, строки внутри", () => {
  const { box } = tablesEquipmentFixture();
  const table = equipmentTable(box.project, null, { byRoom: true });

  assert.equal(table.byRoom, true);
  assert.deepEqual(
    table.groups.map((group) => [group.level, group.title, group.rows.map((row) => row.cells[0])]),
    [
      [1, "Спальная Оли", ["Т1", "Т2"]],
      [1, "Холл", ["Р1"]],
    ],
  );
  assert.deepEqual(table.groups[0].rows.map((row) => row.cells[1]), ["Реле двухканальное", "Реле двухканальное"]);
  assert.equal(table.groups[0].color, findRoom(box.project, box.rooms.bedroom).color);
  // Подвал от разбивки не зависит: закупка считается по размещениям.
  assert.deepEqual(
    table.totals.map((row) => [row.title, row.count]),
    equipmentTable(box.project, null).totals.map((row) => [row.title, row.count]),
  );
  assert.equal(table.totalCount, 3);
});

test("лист оборудования, сужённый помещением, показывает только его строки", () => {
  const { box } = tablesEquipmentFixture();
  const table = equipmentTable(box.project, { roomId: box.rooms.hall });
  assert.deepEqual(table.groups[0].rows.map((row) => row.cells.slice(0, 4)), [["Р1", "Диммер", "", "Холл"]]);
  assert.equal(table.room, "Холл");
  assert.equal(tableRowCount(table), 1);
});

test("подвал размещений — прежние записи по моделям и производителям", () => {
  const { box, relay, dimmer } = tablesEquipmentFixture();
  const table = equipmentTable(box.project, null);

  assert.deepEqual(
    table.totals.map((row) => [row.level, row.title, row.count]),
    [
      [1, "Aqara", 2],
      [2, "Реле двухканальное (RL-2)", 2],
      [1, "Shelly", 1],
      [2, "Диммер", 1],
    ],
  );
  assert.equal(table.totalCount, 3);
  assert.equal(table.totalLabel, "Всего размещений");
  // На несужённом листе число записей сходится с прежним счётчиком использования.
  assert.equal(table.totals[1].count, equipmentUsage(box.project, relay));
  assert.equal(table.totals[3].count, equipmentUsage(box.project, dimmer));

  // Лист по помещению — и закупка по нему же, иначе закажут не то.
  const hall = equipmentTable(box.project, { roomId: box.rooms.hall });
  assert.deepEqual(hall.totals.map((row) => [row.title, row.count]), [["Shelly", 1], ["Диммер", 1]]);
  assert.equal(hall.totalCount, 1);
  assert.equal(hall.room, "Холл");
});

test("размещение без модели, без метки и с потерянной связью не выглядит нормальной строкой", () => {
  const { box, relay } = tablesEquipmentFixture();
  const broken = {
    ...box.project,
    placements: [
      ...box.project.placements,
      { id: "p-нет-метки", equipmentId: relay, markId: "нет-такой-метки", links: [] },
      { id: "p-нет-модели", equipmentId: "нет-такой-модели", markId: box.marks.socket1, links: ["нет-такой-метки"] },
    ],
  };
  const table = equipmentTable(broken, null);

  const rows = table.groups[0].rows;
  const lostMark = rows.find((row) => row.cells[0] === "ссылка потеряна");
  assert.equal(lostMark.problem, true);
  assert.equal(lostMark.cells[1], "Реле двухканальное", "модель известна, потеряна метка");

  // Потерянная модель — не пустая ячейка: оборудование там есть, пропала его
  // запись, и строку надо чинить, а не читать как «тут ничего не стоит».
  const lostModel = rows.find((row) => row.cells[1] === "Модель потеряна");
  assert.equal(lostModel.cells[0], "Р1");
  assert.equal(lostModel.problem, true);
  assert.equal(lostModel.cells[5], "ссылка потеряна");
});

// Плоский лист должен доехать плоским во все форматы: заголовков моделей
// между строками больше нет нигде, а подвал закупки — везде.
test("Markdown и буфер обмена: модель в строке, заголовков модели нет, подвал на месте", () => {
  const { box } = tablesEquipmentFixture();
  const table = equipmentTable(box.project, null);

  const markdown = toMarkdown(table);
  assert.ok(markdown.includes("| Обозначение | Модель | Тип оборудования | Помещение | Расположение | Связанные метки |"));
  assert.ok(markdown.includes("| Т1 | Реле двухканальное | Реле 2 канала | Спальная Оли | точка под зеркалом | С1 |"));
  assert.equal(markdown.includes("## Реле двухканальное"), false, "модель снова стала заголовком группы");
  assert.ok(markdown.includes("## Итого"));
  assert.ok(markdown.includes("| — Реле двухканальное (RL-2) | 2 |"));
  assert.ok(markdown.includes("| Всего размещений | 3 |"));

  const tsv = toTsv(table).split("\n");
  assert.deepEqual(tsv, [
    "Обозначение\tМодель\tТип оборудования\tПомещение\tРасположение\tСвязанные метки",
    "Т1\tРеле двухканальное\tРеле 2 канала\tСпальная Оли\tточка под зеркалом\tС1",
    "Т2\tРеле двухканальное\tРеле 2 канала\tСпальная Оли\tнад кроватью\t",
    "Р1\tДиммер\t\tХолл\tрозетки у кресла\t",
  ]);

  // С разбивкой по помещениям заголовок один — помещение, как в листе меток.
  const rooms = toTsv(equipmentTable(box.project, null, { byRoom: true })).split("\n");
  assert.equal(rooms[1], "Спальная Оли");
  assert.equal(rooms[4], "Холл");
});

test("CSV размещений — таблица для Excel: прежнее количество явно подписано как размещения", () => {
  const { box } = tablesEquipmentFixture();
  const csv = toCsv(equipmentTable(box.project, { roomId: box.rooms.hall }));
  assert.deepEqual(csv.replace(/^﻿/, "").split("\r\n"), [
    "Квартира на Ленина",
    "Холл",
    "",
    "Обозначение;Модель;Тип оборудования;Помещение;Расположение;Связанные метки",
    "Р1;Диммер;;Холл;розетки у кресла;",
    "",
    "Итого",
    "Производитель;Модель;Прежние размещения",
    "Shelly;Диммер;1",
    "Всего размещений;;1",
    "",
  ]);
});
