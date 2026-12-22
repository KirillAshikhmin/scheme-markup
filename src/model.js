import { wallBodyGeometry } from "./wallBodyGeometry.js";
import {resolveCurtainGeometry,curtainRowValid,curtainInstallationValid} from "./curtainGeometry.js";
import {clearanceVolume,clearanceVolumeValid} from "./clearanceGeometry.js";
import {objectClearanceProfile} from "./objectClearanceProfiles.js";
import {openingSectionsValid,resolveOpeningSections,openingSectionLeaf,openingSectionIsOpen} from "./openingSections.js";
import {MOUNTING_COLLECTIONS,MOUNTING_ID_OWNERS,mountingHasData,mountingMoveRecord} from "./mountingData.js";
import {resolveMountingGeometry,resolveCeilingSurfaces,mountingValid,mountingCeilingValid,mountingConnectionValid,mountingBody,mountingFrame,mountingTransform,mountingGeometryInFrame,mountingHostPoint,mountingResolveConnections,mountingSplitPath} from "./mountingGeometry.js";
import {equipmentBoardPatch,equipmentBoardProblems} from "./equipmentBoards.js";
import {equipmentConnectionProblems,equipmentDriverBindingPatch} from "./equipmentConnections.js";
import {EQUIPMENT_CONNECTION_ID_OWNERS,EQUIPMENT_ELECTRICAL_ID_PATHS} from "./equipmentConnectionData.js";
import {EQUIPMENT_BOARD_ID_OWNERS,EQUIPMENT_BOARD_COLLECTIONS} from "./equipmentBoardData.js";
import {EQUIPMENT_PERSISTED_COLLECTIONS} from "./equipmentStorage.js";
import { prepareEquipmentResolutionData } from "./equipmentResolution.js";
import { equipmentPreparePatch, equipmentProjectProblems, equipmentProjectStamp } from "./equipmentProject.js";
import { EQUIPMENT_COLLECTIONS, EQUIPMENT_ID_OWNERS } from "./equipmentData.js";
import { electricalMarkData } from "./routing/electricalData.js";
import { ROUTING_COLLECTIONS, ROUTING_FIELDS, ROUTING_ID_OWNERS, routingState, routingInputStamp, routingMovePath, routingMapReferences, routingReconcile, routingPrepareLine, routingPreparePatch, routingReportReferences, routingIssue, routingPresetRowValid, routingApplyProposal, routingSetLedFeeds, routingDependencies } from "./routing/model.js";
export { routingState, routingInputStamp, routingDependencies };
import { savedViewData, savedViewsInOrder } from "./savedViews.js";
import { REVIEW_NOTE_LIMIT, reviewNoteRead, reviewReplyRead, reviewNotesRead, reviewNotesMerge, reviewNotesError, reviewNotesSource, reviewProjectFingerprint } from "./reviewNotes.js";
import { arrangeMatrices, arrangePoint } from "./markArrange.js";
// Правила объекта: справочники, метки, группы, нумерация.
// Чистый модуль: ни DOM, ни хранилища. Все функции возвращают новый объект,
// исходный не меняется.
import { strings, text } from "./strings.js";
import { slopeContourSimple } from "./slopeEditing.js";
// Встроенный каталог вещей чертежа (таск 154): ключи, имена, габариты и место
// установки. Данные сборки, а не справочник объекта, — поэтому модель их
// читает, но никогда не правит.
import { OBJECT_SKYLIGHT_KEY, objectCatalogEntry, objectCatalogKeyByName, objectCatalogRetired } from "./objectCatalog.js";
import { openingCatalogEntry, openingCatalogKinds } from "./openingCatalog.js";
// Реестр изображений (таск 135) — тоже данные сборки. Модель читает его, чтобы
// знать, какое имя изображения существует и к чему ведёт форма знака: имя, в
// реестре не названное, справочник принимать не должен — у типа оказалось бы
// поле, не рисующее ничего.
import { objectViewByName, objectViewForShape } from "./objectViews/registry.js";
// Реестр тел (таск 155) — данные сборки рядом с реестром изображений. Модель
// читает у него **один** список: у каких изображений есть висячий вариант тела
// (таск 256). Своего списка здесь не заводится — отметка «Висячая» обязана
// предлагаться ровно там, где её есть чем нарисовать.
import { objectModelHangingKeys, objectModelSquareKeys, objectModelUpdownKeys } from "./objectModels/registry.js";
// Скаты потолка (ADR 043): чистая геометрия плоскости и профиля.
import {
  slopeArea,
  slopeIndexAt,
  slopePlane,
  slopeProfile,
  slopeProfileMax,
  slopeProfileTidy,
  slopesHeightAt,
} from "./slopes.js";
// Словарь устройств имитации (таск 01 сценариев) — данные сборки, как
// каталоги выше: объект хранит у типа и метки только ключи вида и сервисов,
// а форматы и состав живут там.
import {
  DEVICE_PARAMS,
  deviceKind,
  deviceKindForTemplateCode,
  simServiceChars,
} from "./sim/catalog.js";

// Версия формата объекта. Поднимается, когда в project.json появляются поля,
// без которых работа теряется. История:
//   1 — схемы, метки, блоки, группы, помещения списком;
//   2 — контуры помещений (`project.outlines`), признак ручной правки
//       помещения у метки (`mark.roomManual`) и цвет помещения (`room.color`).
//   3 — вид типа (`type.kind`: точка или линия) и отметка выведенного вида
//       (`type.kindGuessed`), по которой показывается список на правку.
//   4 — канал связи: запись в `mark.controls` бывает и объектом
//       `{id, channel}`, и число каналов у типа (`type.channels`).
//   5 — ключ встроенного каталога у вещи чертежа (`schemeObject.catalogKey`)
//       вместо вида из справочника объекта (таск 154).
// Совместимости вперёд нет сознательно: страница версии 1 не знает о контурах
// и, открыв такой файл, молча потеряла бы их вместе с ручной правкой —
// поэтому она честно откажется («файл сделан более новой версией»). Со
// страницей версии 2 та же история: вид типа она не знает, показывает у
// линейного типа выбор фигуры и ставит его метки точками. Со страницей версии
// 3 — третья: связь с каналом она прочитать не умеет, и на её плане такая
// связь превратилась бы в потерянную.
// Назад совместимость обязательна: файл версии 1 читается и дополняется
// умолчаниями в `projectFile.migrateProject`, метка без `roomManual`
// считается правленной руками (`markRoomManual`), а вид типа выводится по его
// меткам (`migrateTypeKinds`), а тип без `channels` — одноканальным
// (`typeChannels`). Связь строкой и связь объектом с каналом законны обе —
// старая запись не переписывается (`markControlLinks`).
// Вещь чертежа, названная ключом каталога, страницей версии 4 была бы прочтена
// как вещь без вида: на её чертеже она осталась бы безымянным прямоугольником,
// а слияние с чужой правкой выбросило бы её как ссылку в никуда. Поэтому
// версия поднята — такой файл честно не откроется, а не потеряет вещи молча.
export const FORMAT_VERSION = 5;

// 6 — сценарии и привязки логики (`project.scenarios`, `project.logicBindings`,
//     таск 01 сценариев). **Только у объекта, где они есть**: версию файла
//     считает `projectFormatVersion` по содержимому. Объект без сценариев
//     пишется версией 5 и читается прежней сборкой как раньше, а объект со
//     сценариями прежняя сборка честно откажется открывать — иначе слияние
//     папки (`merge.js`) молча выбросило бы незнакомые ей коллекции.
//     Профиль устройства у типа и своя настройка метки (`type.device`,
//     `mark.device`) версию не поднимают: прежняя сборка их не читает, но и не
//     теряет — поля едут внутри типа и метки целиком.
export const FORMAT_VERSION_SCENARIOS = 6;

// 7 — ссылка на библиотечный скрипт вместо его текста (`scenario.lib`, таск 06
//     просмотра, G24). Текст логического и глобального сценария — десятки
//     килобайт, и каждый объект носил свою копию; теперь скрипты лежат рядом со
//     страницей (`web/scenarios/`), а в записи остаётся `{name, version, hash}`.
//     **Только у объекта, где такая ссылка есть** (`projectFormatVersion`):
//     объект с текстом остаётся версией 6, а объект со ссылкой прежняя сборка
//     честно откажется открывать — иначе она показала бы сценарий без текста и
//     сочла его пустым, а слияние папки выбросило бы незнакомое ей поле.
//     Перевод текста на ссылку — только при **побайтовом** совпадении с
//     библиотечным (`migrateScenarioLib`, G24.1): скрипт, поправленный своей
//     рукой, остаётся текстом в объекте, и подменять его библиотечным нельзя
//     ни при каких обстоятельствах.
export const FORMAT_VERSION_LIB = 7;

// 8 — номера вместо uuid (`idsMigrate`, сборка «связь метки и вещи», G08–G11;
//     ADR 030). Здесь кончается лестница «версия по содержимому»: прежние
//     ступени поднимала **новая коллекция или новое поле**, а эта —
//     идентификатор **каждой** сущности. Объект, прошедший открытие, пронумерован
//     целиком, поэтому версию 8 получает любой объект этой сборки, а не только
//     тот, у кого завелось что-то новое.
//
//     Что теряет прежняя сборка, прочитав такой файл: адрес аксессуара она
//     считает хэшем от id (`deviceAid` до таска 04), и у метки с номером
//     получила бы совсем другой адрес — живые адреса в опциях привязок логики
//     (`logicBindings[].options`) указали бы в пустоту, а дом пошёл бы «как
//     будто датчик не привязан». Связь метки с вещью (`mark.objectId`) она
//     тоже не знает и потеряла бы её при слиянии папки. Поэтому честный отказ
//     «файл сделан более новой версией» лучше тихой потери.
export const FORMAT_VERSION_IDS = 8;

// 9 — **свой счётчик у каждого вида** (таск 251, G391; ADR 038). Номера формата
//     8 раздавал один счётчик на весь объект, и справочник съедал первую сотню:
//     на новом объекте первая метка была №117. Заказчик: «у каждого свои
//     идентификаторы. У типов свои, у меток свои, у помещений свои, и все
//     инкремент. Справочник не должен пересекаться с готовыми митками, это же
//     бред». Теперь счётчик свой у каждого вида (`idCounterKey`), и метки на
//     любом объекте — 1…N.
//
//     Почему версия, а не доопределение восьмёрки: номер перестал быть
//     уникальным между видами, и сборка формата 8 **портит** такой объект тихо.
//     Её `idsMigrate` видит номер, занятый дважды (метка 5 и помещение 5),
//     считает объект непронумерованным и перенумеровывает его своим общим
//     счётчиком — адреса аксессуаров уезжают второй раз; хуже того, общая
//     таблица переездов у неё выбрасывает все номера, занятые дважды, и ключи
//     принятых предупреждений не переписываются вовсе — человек получает заново
//     весь список жёлтых строк, на которые уже ответил (на объектах заказчика
//     это 5…62 записи). Честный отказ «файл сделан более новой версией» дешевле.
//
//     Признак девятки — **счётчики по видам в самом объекте**
//     (`idsNumberedByKind`): объект формата 8 несёт один `"#id"` и ни одного
//     `"#marks"`. Отсюда же тождество, на котором стоит идемпотентность: файл
//     версии 9 всегда несёт свои счётчики, а значит второе открытие его не
//     перенумерует.
export const FORMAT_VERSION_KIND_IDS = 9;

// 10 — замечания заказчика и сохранённые виды; только при наличии данных.
export const FORMAT_VERSION_WORKSPACE = 10;
export const FORMAT_VERSION_ROUTING = 11;
export const FORMAT_VERSION_ELECTRICAL = 12;
export const FORMAT_VERSION_NETWORK = 13;
export const FORMAT_VERSION_EQUIPMENT = 14;
export const FORMAT_VERSION_MOUNTING = 15;
export const FORMAT_VERSION_MAX = FORMAT_VERSION_MOUNTING;

// Условные обозначения, которые предлагает сетка выбора. Их различают на
// чёрно-белой распечатке в размере метки, поэтому семейства разведены контуром,
// а внутри семейства — засечкой: перекрестье, точка, сплошная заливка.
// Порядок — порядок сетки. Различимость проверяет test/shapes.test.js:
// фигура, которая сливается с соседкой в размере метки, красит его.
export const SHAPE_PALETTE = [
  // Порядок — порядок сетки выбора, и держится он семьями: сперва все круглые
  // знаки, потом квадратные и так далее. В размере метки знак узнают по
  // силуэту, и рядом стоящая родня даёт выбрать нужную засечку, а не искать её
  // по всей сетке.
  "circle",
  "circle-cross",
  "circle-dot",
  "circle-fill",
  // Узнаваемые значки: клавиша выключателя, две клавиши, переключатель на два
  // направления, беспроводная точка. Рисуются своим кодом на холсте — ни шрифта,
  // ни эмодзи, иначе распечатка разойдётся с экраном на чужой системе.
  "circle-slash",
  "circle-slash-two",
  "circle-chevron",
  "circle-wave",
  "circle-ring",
  // Евророзетка: круг с двумя отверстиями под контакты. Следом трёхфазная — три
  // отверстия по кругу: перепутать их на плане нельзя.
  "circle-socket",
  "circle-triple",
  // Оборудование: молния — силовой вывод, антенна — телевизионная розетка,
  // бабочка — запорный кран, стрелка вниз — сток, термометр — тепло, три луча —
  // вентилятор, подвес — люстра, черта — база на полу.
  "circle-bolt",
  "circle-antenna",
  "circle-valve",
  "circle-drain",
  "circle-thermo",
  "circle-fan",
  "circle-rays",
  "circle-bar",
  // Круг с прямым срезом: шайба робота-пылесоса сверху. Силуэт у него свой —
  // единственный в палитре круг, у которого контур прерван прямой, — и этим он
  // расходится со всеми круглыми знаками сразу, а не засечкой внутри.
  "circle-cut",
  "square",
  // Клавиши выключателя: квадрат, квадрат с чертой, квадрат с двумя чертами —
  // одна, две и три клавиши, как они выглядят на стене. Следом переключатель:
  // проходной выключатель стоит в том же ряду, что и обычные, и квадрат держит
  // ряд — круг выпадал бы из него формой.
  "square-bar",
  "square-bar-two",
  "square-chevron",
  "square-cross",
  "square-fill",
  "square-jack",
  "square-bolt",
  "square-split",
  "square-hatch",
  "square-wave",
  // Кольцо в корпусе — объектив камеры, четыре точки — кнопочная панель.
  "square-ring",
  "square-grid",
  "triangle",
  "triangle-dot",
  "triangle-down",
  "triangle-down-fill",
  "diamond",
  "diamond-dot",
  "diamond-cross",
  "diamond-ring",
  "star",
  "plus",
  // Узкий прямоугольник стоймя: кусок чего-то длинного, поставленный
  // вертикально. Своё семейство контура — ни с круглыми, ни с квадратными
  // знаками он не спорит даже без засечки внутри. Лёжа — настенный блок:
  // кондиционер, корпус техники; засечки поперёк корпуса делают его решёткой.
  "rect-vertical",
  "rect-vertical-ticks",
  "rect-horizontal",
  "rect-horizontal-ticks",
  // Трапеция раструбом вниз: зонт вытяжки, луч проектора, поддон осушителя.
  "trapezoid",
  "trapezoid-dot",
  "trapezoid-bar",
  // Капля: вода. Пустая, с точкой — подвод.
  "drop",
  "drop-dot",
  // Полукруг: настенный светильник, потолочный датчик.
  "dome",
  "dome-dot",
];

// Начертание линейной метки. Сплошная и пунктирная значат разное, поэтому
// начертание — часть условного обозначения и живёт там же, где форма:
// у категории, с перебивкой у типа. Третьего правила в сборке нет.
//
// Выбирают начертание по изображению — сеткой нарисованных отрезков, как
// фигуру. Поэтому список держит не число вариантов, а различимость: каждая
// пара обязана разойтись на чёрно-белой распечатке в толщине линии метки,
// и это проверяет отпечаток в `test/lineStyle.test.js` — тем же приёмом, каким
// `test/shapes.test.js` разводит фигуры. Порядок — порядок сетки: сперва
// штриховые (их различает длина штриха), потом двойная, потом волнистые.
export const LINE_STYLES = [
  "solid",
  "dashed",
  "long-dash",
  "dotted",
  "dash-dot",
  "dash-dot-dot",
  "double",
  "wave",
  "zigzag",
  "meander",
  // Жирная стоит последней: она не рисунок узора, а толщина, и в сетке её
  // место — рядом со сплошной по смыслу, но в конце по новизне.
  "bold",
];

// Фигуры, которые ещё встречаются в объектах, но сетка их больше не предлагает:
// в размере метки шестиугольник неотличим от круга, залитый ромб — от залитого
// квадрата, а круг, залитый наполовину, — от залитого целиком. Рисоваться они
// продолжают как раньше: объекты с ними уже существуют.
export const SHAPE_LEGACY = ["hexagon", "diamond-fill", "circle-half"];

// Допустимые значения поля формы: палитра плюс старые значения.
export const SHAPE_NAMES = [...SHAPE_PALETTE, ...SHAPE_LEGACY];
export const BLOCK_MODES = ["each", "single"];
/**
 * Вид метки и вид типа — одни и те же значения: вид типа говорит, какие метки
 * этим типом ставятся.
 *
 * Третий вид — **комментарий** (G163). Слова заказчика: «нужен отдельный тип
 * меток - комментарий и комментарий с указателем. Просто комментарий -
 * прямоугольник со скруглёнными углами и внутри текст». На плане он рисуется
 * не знаком, а плашкой, и текст в плашке — поле «Комментарий» (`mark.original`,
 * то самое, что переименовали в таске 117): «плашка - да, пусть текст из поля
 * комментария будет».
 *
 * **Указатель — свойство метки, а не четвёртый вид** (его слова: «можно просто
 * как свойство комментария»): `mark.pointer`. Без него плашка стоит на своей
 * точке; с ним она отъезжает, а к точке идёт всегда видимая линия со стрелкой.
 * Механизм отъезда — тот же `labelOffset`/`labelLeader`, что у подписи обычной
 * метки: «Да, механизм тот же используем с поводком. Как раз это и правильно».
 * Второго механизма в сборке нет.
 *
 * Комментарий **не позиция**, а подпись к чертежу (G167: «В список меток в
 * таблицу и т.д. эти комментарии не должны попадать»), поэтому ни в списках,
 * ни в листах, ни в подсчётах его нет — см. `listedMarks` и `listedTypes`.
 *
 * И он **не строка справочника** (G173): «давай комментарий сделаем не просто
 * как отдельный тип метки, а всегда предустановленную, которая не помечается
 * в справочнике, так же у других меток оставь только Точка и линия». Тип у
 * него есть — метка без типа в этой модели не живёт, — но он **виртуальный**:
 * лежит не в `project.markTypes`, а в коде, под зарезервированным
 * идентификатором `COMMENT_TYPE_ID`. Отсюда вытекает всё остальное даром:
 * справочник, дерево фильтров, сетка выбора, легенда, лист справочника,
 * «Добавить из общей базы» и предупреждения перебирают `project.markTypes` —
 * и комментария там просто нет, фильтровать его в каждом месте не нужно.
 */
export const MARK_KIND_COMMENT = "comment";
export const MARK_KINDS = ["point", "line", MARK_KIND_COMMENT];

/**
 * Зарезервированные идентификаторы встроенного типа-комментария и его
 * категории.
 *
 * Не UUID намеренно: `crypto.randomUUID()` такого не выдаст никогда, значит
 * столкнуться с типом пользователя невозможно. В файле проекта они читаются
 * глазами — `"typeId": "comment"`, — и это тоже нарочно: разбирая чужой
 * объект руками, видно, что это за метка.
 */
export const COMMENT_TYPE_ID = "comment";
export const COMMENT_CATEGORY_ID = "comments";
// Код по умолчанию назвал заказчик: «Пусть код будет „Коммент"». Номер
// сквозной, счётчик ведётся на код — с чужими он не пересекается.
export const COMMENT_TYPE_CODE = "Коммент";

// Встроенная категория комментария. Цвет чернильный, почти чёрный: это не
// условное обозначение железки, а надпись на чертеже. Выбран счётом — до
// каждой категории шаблона ΔE больше `COLOR_NEAR_DISTANCE`, — хотя теперь это
// и не проверяется предупреждениями: категории нет в объекте, и
// `closeCategoryColors` её не видит. Знак — лежачий прямоугольник, та же
// плашка: на плане знак комментария не рисуется вовсе, но в окне выбора и в
// карточке метки значок нужен.
const COMMENT_CATEGORY = {
  id: COMMENT_CATEGORY_ID,
  name: strings.categories.comments,
  color: "#111418",
  shape: "rect-horizontal",
  lineStyle: null,
  order: -1,
};

/**
 * Код встроенного типа в этом объекте.
 *
 * Обычно это `COMMENT_TYPE_CODE`. Поле `project.commentCode` появляется
 * только у объекта, который пришёл из сборки таска 116 с **переименованным**
 * типом комментария: миграция переносит метки на встроенный тип и забирает
 * с собой код, иначе у человека сменились бы подписи всех плашек, а счётчик
 * начал бы нумерацию заново. У обычного объекта поля нет вовсе.
 */
export function commentCodeOf(project) {
  const own = project && typeof project.commentCode === "string" ? project.commentCode.trim() : "";
  return own || COMMENT_TYPE_CODE;
}

// Встроенный тип-комментарий этого объекта. Собирается на каждый вызов, как
// и положено значению, которого нет в данных.
function commentType(project) {
  return {
    id: COMMENT_TYPE_ID,
    categoryId: COMMENT_CATEGORY_ID,
    code: commentCodeOf(project),
    name: strings.types.comment,
    kind: MARK_KIND_COMMENT,
    shape: null,
    lineStyle: null,
    blockMode: "each",
    channels: TYPE_CHANNELS_DEFAULT,
    order: -1,
  };
}

/**
 * Сколько каналов у типа: одна клавиша у В, две у ВВ, три у ВВВ, четыре у
 * реле, шесть у сценарной панели. Канал — понятие, а не частный случай
 * двойного выключателя, поэтому число живёт у типа, а не выводится из кода.
 *
 * **У типа прежнего объекта поля нет, и это один канал.** Выводить число из
 * кода («ВВ — значит два») нельзя: код в справочнике заводит пользователь, и
 * догадка молча включила бы ему выбор канала там, где его не просили.
 * Потолок — здравый смысл: панелей больше чем на два десятка кнопок не бывает,
 * а список выбора на сотню строк был бы не выбором, а свалкой.
 */
export const TYPE_CHANNELS_DEFAULT = 1;
export const TYPE_CHANNELS_MAX = 24;

// Код типа: от одной буквы до шестнадцати. Заказчик снял прежний предел в две
// буквы, чтобы писать «ПОДСВЕТКА», а не «П».
export const CODE_MAX_LENGTH = 16;
// До двух букв подпись блока склеивается слитно — «В1В2», как на рукописном
// листе; длинный код так превращается в кашу и сворачивается в диапазон.
const CODE_GLUE_MAX = 2;
/**
 * С какого числа подряд идущих номеров подпись сворачивается в диапазон (D29).
 *
 * Слова заказчика со снимком: «почему-то у подписей меток слишком большая
 * длина» — блок из трёх розеток и витой пары был подписан «Р8Р9Р10, RJ2», и
 * строка вышла длиннее самого блока.
 *
 * Три, а не два: диапазон из пары ровно той же длины, что слитная пара
 * («Р8–9» и «Р8Р9» — по четыре знака), а менять вид подписи без выигрыша
 * незачем — слитная пара стоит на рукописном листе заказчика. С трёх свёртка
 * начинает экономить, с шести режет строку втрое («Р1–6» против «Р1Р2Р3Р4Р5Р6»).
 *
 * Дыры в номерах к диапазону не сводятся — их считает `blockLabelParts`, и
 * «Р8, Р10» диапазоном не станет никогда: диапазон обещает, что внутри есть
 * каждый номер.
 */
const BLOCK_RANGE_MIN = 3;

// Величина знака метки нового объекта — радиус в пикселях плана. Объявлена
// здесь, а не в `DEFAULT_VIEW`, потому что от неё считается шаг блока, и обе
// величины обязаны читаться рядом: разойдись они — соседняя метка встанет не
// там, где нарисована ручка «+».
export const DEFAULT_MARK_SIZE = 16;

/**
 * Шаг соседней точки блока — **в радиусах знака метки**, а не в пикселях.
 *
 * Слова заказчика: «добавляй метку прям рядом с текущей, а то сейчас на
 * большом расстоянии». Рядом — это как розетки в одной рамке, и мерить такое
 * абсолютным числом нельзя: у метки есть настройка величины, и при мелком
 * знаке прежние 28 пикселей разносили блок на семь радиусов.
 *
 * Откуда 2,22 (G182: «добавляй эту метку вплотную к текущей, её иконку именно,
 * а не на отступе, как сейчас»):
 *   — знак рисуется радиусом `markSize`, обводка добавляет ещё 0,11 радиуса,
 *     то есть внешний край знака лежит на 1,11 радиуса от центра, а два
 *     соседних знака **касаются краями** ровно на 2,22 радиуса. Это и есть
 *     «вплотную»: ближе — знаки наезжают друг на друга, дальше — остаётся
 *     зазор, от которого заказчик и отказался (прежние 2,4 давали просвет
 *     в 0,18 радиуса);
 *   — мера, а не число: «вплотную» посчитано от нынешней величины знака,
 *     поэтому ползунок величины меток двигает шаг вместе с собой;
 *   — ручка «+» стоит на том же расстоянии от центра метки (`HANDLE_GAP`
 *     в `render.js` берёт эту самую константу), и новая метка встаёт **ровно
 *     туда, куда нажали**.
 * Согласие с ручкой проверено `test/blockStep.test.js` через `hitHandle`.
 */
export const BLOCK_STEP_RATIO = 2.22;

// Шаг блока в пикселях плана для заданной величины метки.
export function blockStepPx(markSize) {
  const size = Number.isFinite(markSize) && markSize > 0 ? markSize : DEFAULT_MARK_SIZE;
  return size * BLOCK_STEP_RATIO;
}

// Шаг для величины метки по умолчанию: им пользуется тот, кто величины не знает.
export const BLOCK_STEP_PX = blockStepPx(DEFAULT_MARK_SIZE);

// ——— сетка блока: полметки под рукой (таск 262, G380) ————————————————————
//
// Слова заказчика: «если в шахматном порядке или ещё как-то, то так и рисуй.
// Кстати может на схеме в одном блоке метки тоже двигать по сетке с шагом пол
// метки?» — и следом «Про сетку на схеме - давай».
//
// Зачем она вообще: рисунок блока на плане не украшение. По нему «Объём»
// раскладывает рамку — сколько рядов нарисовано в глубину комнаты, столько
// рядов у рамки (таск 242), сколько колонок вдоль стены — столько колонок
// (таск 246), а граница ряда и колонки меряется полпостом. Нарисованный от
// руки блок давал неровную рамку: два поста, разъехавшиеся на треть знака,
// читались то одной колонкой, то двумя. Сетка убирает именно эту дрожь.
//
// **Своего числа у сетки нет.** Шаг — половина `BLOCK_STEP_RATIO`, то есть
// половина знака, и значит:
//   — ползунок величины меток двигает сетку вместе с собой, как двигает шаг
//     блока и ручку «+»;
//   — ручка «+» ставит метку через **целый** шаг, то есть через две клетки, и
//     новая метка блока попадает в узел сама, а не рядом с ним. Это
//     тождество, а не совпадение: другого числа у сетки взять негде.
export function blockGridPx(project) {
  return blockStepPx(projectViewSizes(project).markSize) / 2;
}

/**
 * Начало отсчёта сетки — знак **первой метки блока** (`group.markIds[0]`), в
 * долях плана; `null` — метка не в блоке, и ловить её сеткой нечем.
 *
 * Почему не плана: сетка, привязанная к листу, поймала бы первую же метку
 * блока между узлами — её ставят «куда нажали», и попадать в чужую клетку она
 * не обязана. Сетка — свойство блока и едет вместе с ним.
 *
 * Почему не середина блока: середина лежит посередине между крайними постами,
 * то есть в полклетки от них, и двигается на каждом переносе соседа. Узлы
 * прыгали бы под рукой от чужого жеста.
 *
 * Почему `group.markIds[0]`, а не `blockMembers`: первая в списке группы — та,
 * **от которой блок растили** ручкой «+» (`addToGroup` приписывает новую в
 * хвост, `joinToBlock` оставляет список хозяина впереди). Все метки,
 * поставленные «+», стоят от неё через целый шаг, значит они уже в узлах, и
 * сетка не двигает ни одной (G68). `blockMembers` упорядочен справочником —
 * переставь типы в справочнике, и начало отсчёта уехало бы на другую метку.
 *
 * Вышла первая метка из блока — отсчёт достаётся следующей, а она стоит от
 * прежней через целый шаг: сетка остаётся той же сеткой.
 *
 * Знак, **каким его видно** (`markPlaceHolder`): у связанного прибора он стоит
 * на вещи, и считать от записанной точки значило бы мерить от пустого места —
 * то же правило, по которому притягивается рука в `canvasDragTo`.
 */
function blockGridOrigin(project, mark) {
  const group = mark && mark.groupId ? findGroup(project, mark.groupId) : null;
  if (!group) return null;
  const members = (group.markIds || []).map((id) => findMark(project, id)).filter(Boolean);
  // Блок — это двое и больше. Висячая группа из одной метки (соседей удалили)
  // — та же одиночка, и ловить её сеткой не за что.
  if (members.length < 2) return null;
  const point = markPlaceHolder(project, members[0]).points[0];
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) ? point : null;
}

/**
 * Куда ляжет точка, которую ведут внутри блока: ближайший узел сетки в долях
 * плана. Метка не в блоке — точка возвращается как пришла.
 *
 * Клетка квадратная **в пикселях плана**, а не в долях: доли по осям разные
 * (план шире, чем выше), и шахматный порядок, посчитанный в долях, вышел бы
 * вытянутым прямоугольником.
 *
 * Притяжка безусловная, без допуска: сетка на то и сетка, а допуск оставлял бы
 * между клетками полосы «куда довели». Отпускает руку Alt — тот же Alt, что
 * снимает направляющие (`canvasBlockSnap` в `canvas.js`): вторая клавиша «без
 * магнита» в сборке не заводится.
 */
export function blockGridSnap(project, markId, point) {
  const mark = findMark(project, markId);
  if (!mark || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return point;
  const origin = blockGridOrigin(project, mark);
  if (!origin) return point;
  const scheme = findScheme(project, mark.schemeId);
  const width = schemeWidthPx(scheme);
  const height = schemeHeightPx(scheme);
  if (!(width > 0) || !(height > 0)) return point;
  const stepPx = blockGridPx(project);
  const cell = (value, base, size) => {
    const step = stepPx / size;
    return clampFraction(base + Math.round((value - base) / step) * step);
  };
  return { x: cell(point.x, origin.x, width), y: cell(point.y, origin.y, height) };
}

// Цвет метки, когда категория недоступна.
const FALLBACK_COLOR = "#8B949E";
export const BLOCK_SIDES = ["left", "right", "up", "down"];

// Цвета помещений и категорий: цветом комнаты обводится её контур на плане,
// цветом категории красятся метки и заголовки групп в таблицах. На одном
// плане контуров бывает под десяток, поэтому палитра подобрана числами,
// а не на глаз:
//   — любые два цвета расходятся не меньше чем на 22 ΔE (CIE76) — тонкую
//     линию одного не спутать с линией другого;
//   — контраст к белому не ниже 2,9 (цвет не теряется на белом плане)
//     и к чёрному не ниже 2,4 (не сливается с карандашными стенами);
//   — насыщенность ограничена сверху: кислотный цвет поверх плана режет глаз;
//   — каждый цвет разведён с цветами категорий шаблона при любой плотности
//     заливки, вплоть до сплошной: метка рисуется поверх заливки своей же
//     комнаты и не должна в ней раствориться (собственные категории
//     пользователя стережёт `colorsInUse` — окно выбора считает их занятыми).
// Порядок не случайный: каждый следующий цвет максимально далёк от всех
// предыдущих, поэтому первые шесть комнат получают самые несхожие контуры,
// а запаса хватает на квартиру целиком.
export const ROOM_PALETTE = [
  "#0F766E",
  "#B45309",
  "#7E22CE",
  "#BE123C",
  "#15803D",
  "#2A78D1",
  "#D169B9",
  "#9C931A",
  "#664733",
  "#1DAB1D",
  "#374F6E",
  "#852E51",
  "#633894",
  "#289EC9",
  "#D17669",
  "#D124C0",
  "#5B6624",
  "#B38F59",
  "#D1247A",
  "#4141C4",
  "#8C2F20",
  "#689C2D",
  "#8C1875",
  "#A856D1",
];

// ——— арифметика цвета ——————————————————————————————————————————————————
//
// Переводы нужны окну выбора цвета: поле «насыщенность/яркость» живёт в HSV,
// поля R, G, B — в байтах, а хранится и рисуется всё в hex. Отдельно —
// расстояние между цветами: сравнивать сырые байты бесполезно, два далёких
// по числам цвета глаз читает как один. Поэтому цвета переводятся в CIE Lab
// (sRGB, D65) и меряются по ΔE76: ΔE ≈ 2 — предел различимости рядом,
// ΔE > 20 — «явно разные цвета».

export function hexToRgb(value) {
  const hex = String(value == null ? "" : value).trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

function colorByte(value) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return 0;
  return Math.min(255, Math.max(0, number));
}

export function rgbToHex(rgb) {
  const parts = [colorByte(rgb && rgb.r), colorByte(rgb && rgb.g), colorByte(rgb && rgb.b)];
  return "#" + parts.map((part) => part.toString(16).padStart(2, "0").toUpperCase()).join("");
}

// Оттенок — градусы 0…360 (360 сворачивается в 0), насыщенность и яркость — доли.
export function rgbToHsv(rgb) {
  const r = colorByte(rgb && rgb.r) / 255;
  const g = colorByte(rgb && rgb.g) / 255;
  const b = colorByte(rgb && rgb.b) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const span = max - min;
  let h = 0;
  if (span > 0) {
    if (max === r) h = 60 * (((g - b) / span) % 6);
    else if (max === g) h = 60 * ((b - r) / span + 2);
    else h = 60 * ((r - g) / span + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : span / max, v: max };
}

export function hsvToRgb(hsv) {
  const h = ((Number(hsv && hsv.h) || 0) % 360 + 360) % 360;
  const s = Math.min(1, Math.max(0, Number(hsv && hsv.s) || 0));
  const v = Math.min(1, Math.max(0, Number(hsv && hsv.v) || 0));
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const sector = Math.floor(h / 60) % 6;
  const table = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][sector];
  return {
    r: Math.round((table[0] + m) * 255),
    g: Math.round((table[1] + m) * 255),
    b: Math.round((table[2] + m) * 255),
  };
}

function colorLinear(byte) {
  const channel = byte / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

// sRGB → XYZ (D65) → Lab. Константы — из определения пространства.
function colorToLab(rgb) {
  const r = colorLinear(rgb.r);
  const g = colorLinear(rgb.g);
  const b = colorLinear(rgb.b);
  const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
  const y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
  const z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

// Неизвестный цвет ничего не ограничивает: расстояние до него бесконечно,
// и проверка «занят ли цвет» такой цвет просто не замечает.
export function colorDistance(first, second) {
  const a = hexToRgb(first);
  const b = hexToRgb(second);
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const left = colorToLab(a);
  const right = colorToLab(b);
  return Math.hypot(left[0] - right[0], left[1] - right[1], left[2] - right[2]);
}

// Ближе этого расстояния два цвета читаются как один и тот же: цвет палитры,
// рядом с которым уже стоит чужой, свободным не считается.
export const COLOR_SAME_DISTANCE = 10;

// А ближе этого два цвета категорий на плане ещё различимы, но уже похожи:
// двадцать девять — разрыв самой близкой пары из пяти категорий первого брифа
// (зелень выключателей и оранжевый климата). Число не запрет: справочник
// заказчика держит пять пар ближе порога, и он об этом знает. Оно нужно, чтобы
// об этом было сказано вслух — предупреждением в панели (`closeCategoryColors`).
export const COLOR_NEAR_DISTANCE = 29;

// Свободный цвет: первый в палитре, рядом с которым ещё ничего не покрашено.
// Палитра кончилась — берём тот, что стоит дальше всех от занятых, а при
// равенстве самый редкий: слепой круг «следующий по счёту» повторял бы цвет
// соседней комнаты, даже когда в палитре есть менее ходовой.
export function freeColor(used, options = {}) {
  const palette = Array.isArray(options.palette) && options.palette.length > 0 ? options.palette : ROOM_PALETTE;
  const limit = Number.isFinite(options.minDistance) ? options.minDistance : COLOR_SAME_DISTANCE;
  const taken = (Array.isArray(used) ? used : [])
    .map((value) => (hexToRgb(value) ? String(value).trim().toUpperCase() : null))
    .filter(Boolean);
  let best = null;
  for (const color of palette) {
    const key = String(color).trim().toUpperCase();
    let nearest = Number.POSITIVE_INFINITY;
    let count = 0;
    for (const other of taken) {
      const distance = colorDistance(color, other);
      if (distance < nearest) nearest = distance;
      if (other === key) count += 1;
    }
    if (nearest >= limit) return color;
    if (!best || nearest > best.nearest || (nearest === best.nearest && count < best.count)) {
      best = { color, nearest, count };
    }
  }
  return best ? best.color : palette[0];
}

// Заливка контура комнаты — её цвет, разведённый белизной плана. Метка
// рисуется поверх этой заливки цветом своей категории, поэтому смешивание
// нужно и окну выбора (показать, как цвет ляжет на план), и проверке
// «не потеряется ли метка в заливке».
export function colorBlend(color, base, alpha) {
  const over = hexToRgb(color);
  const under = hexToRgb(base);
  if (!over || !under) return rgbToHex(over || under || { r: 0, g: 0, b: 0 });
  const share = Math.min(1, Math.max(0, Number(alpha) || 0));
  return rgbToHex({
    r: over.r * share + under.r * (1 - share),
    g: over.g * share + under.g * (1 - share),
    b: over.b * share + under.b * (1 - share),
  });
}

// Поле «насыщенность/яркость» окна выбора цвета: курсор ходит по прямоугольнику
// в долях от его размера — слева направо растёт насыщенность, сверху вниз
// падает яркость. Перевод в обе стороны живёт здесь, а не в панели: от него
// зависит, какой цвет получит пользователь, а ошибается он молча — цвет просто
// оказывается не тем, куда щёлкнули.
export function colorFieldToHsv({ h, x, y }) {
  return {
    h: (((Number(h) || 0) % 360) + 360) % 360,
    s: Math.min(1, Math.max(0, Number(x) || 0)),
    v: 1 - Math.min(1, Math.max(0, Number(y) || 0)),
  };
}

export function colorHsvToField(hsv) {
  return {
    x: Math.min(1, Math.max(0, Number(hsv && hsv.s) || 0)),
    y: 1 - Math.min(1, Math.max(0, Number(hsv && hsv.v) || 0)),
  };
}

// «Цвет уже занят»: не побайтное совпадение, а близость на глаз — иначе
// сосед, отличающийся на единицу в последнем разряде, считался бы свободным.
export function colorTaken(color, used, minDistance = COLOR_SAME_DISTANCE) {
  return (Array.isArray(used) ? used : []).some((other) => colorDistance(color, other) < minDistance);
}

// Цвет, который глаз читает как «другой»: ΔE ниже — уже оттенок того же.
export const COLOR_FAR_DISTANCE = 22;
// Границы яркости, в которых цвет виден и на белом плане, и на карандашных
// стенах (те же, по которым подобрана палитра).
const COLOR_MIN_LUMINANCE = 0.075;
const COLOR_MAX_LUMINANCE = 0.3;
const COLOR_RANDOM_TRIES = 60;

function colorLuminance(rgb) {
  return 0.2126 * colorLinear(rgb.r) + 0.7152 * colorLinear(rgb.g) + 0.0722 * colorLinear(rgb.b);
}

// Случайный цвет для кнопки «Случайный цвет»: наугад берётся оттенок, но
// годится не любой — слишком светлый потеряется на плане, слишком тёмный
// сольётся со стенами, а похожий на занятый не отличить от соседней комнаты.
// Не нашлось за отведённые попытки — отдаём свободный цвет палитры: лучше
// предсказуемый цвет, чем похожий на чужой.
export function randomColor(used, options = {}) {
  const random = typeof options.random === "function" ? options.random : Math.random;
  const goal = Number.isFinite(options.minDistance) ? options.minDistance : COLOR_FAR_DISTANCE;
  const taken = (Array.isArray(used) ? used : []).filter((value) => hexToRgb(value));
  for (let attempt = 0; attempt < COLOR_RANDOM_TRIES; attempt += 1) {
    const rgb = hsvToRgb({ h: random() * 360, s: 0.5 + random() * 0.35, v: 0.42 + random() * 0.42 });
    const light = colorLuminance(rgb);
    if (light < COLOR_MIN_LUMINANCE || light > COLOR_MAX_LUMINANCE) continue;
    const color = rgbToHex(rgb);
    if (taken.every((other) => colorDistance(color, other) >= goal)) return color;
  }
  return freeColor(taken, { ...options, minDistance: goal });
}

// Наименьшее число вершин замкнутого контура: двумя точками комнату не обвести.
// Столько же вершин требует жест замыкания (`gestures.GESTURE_CLOSE_MIN`), но
// это другая мерка с тем же значением — см. разбор у неё.
export const OUTLINE_MIN_POINTS = 3;

// Углы подписи. Девяносто градусов — подпись вдоль стены: в узком коридоре и у
// простенка горизонтальная не влезает, на рукописном эталоне заказчик поворачивал
// её от руки. Третьего угла нет нарочно: 180° читается вверх ногами, а 270°
// от 90° отличается только направлением чтения.
export const LABEL_ANGLES = [0, 90];

// Поводок подписи — та самая полоска от метки к отведённой подписи. Правило по
// умолчанию считает раскладка: подпись, которую увели на ряд и дальше, поводок
// получает, а стоящая вплотную — нет; оттащенной рукой поводка не полагалось
// вовсе. Заказчику этого мало: «у тех, которые подвинул — пропадают».
//
// Поэтому у метки есть **перебивка**: `true` — поводок рисуется всегда,
// `false` — не рисуется никогда, поля нет вовсе — работает прежнее правило.
// Третьего значения нет: `null` в поле значит ровно то же, что отсутствие
// поля, и записывается, когда пользователь возвращает метку к правилу.
// У метки прежней разметки поля нет — и это не поломка: читать перебивку
// самому, минуя `markLabelLeader`, нельзя (G68).
export function markLabelLeader(mark) {
  if (!mark) return null;
  return mark.labelLeader === true || mark.labelLeader === false ? mark.labelLeader : null;
}

// ——— комментарий ——————————————————————————————————————————————————————
//
// Три читалки на весь инструмент: вид метки, указатель и текст плашки. Считать
// это самому нельзя по той же причине, по которой нельзя читать `type.kind`
// мимо `typeKindOf`: у метки прежней разметки ни `pointer`, ни `kind:
// "comment"` нет вовсе, и `undefined` разошёлся бы с «нет указателя».

/** Метка-комментарий: плашка с текстом вместо знака. */
export function markIsComment(mark) {
  return Boolean(mark) && mark.kind === MARK_KIND_COMMENT;
}

/**
 * Есть ли у комментария указатель. У метки без поля — нет: плашка стоит на
 * своей точке, и это умолчание новой метки. У не-комментария указателя нет
 * никогда, какое бы поле ему ни дописали чужие руки.
 */
export function markPointer(mark) {
  return markIsComment(mark) && mark.pointer === true;
}

/**
 * Текст плашки — поле «Комментарий» (`mark.original`), без краевых пробелов.
 * Пустая строка значит «плашка пустая»: рисуется она подсказкой, а `validate`
 * показывает это находкой — пустой комментарий на плане ничего не сообщает.
 */
export function markCommentText(mark) {
  return mark && typeof mark.original === "string" ? mark.original.trim() : "";
}

/** Тип, которым ставятся комментарии. */
export function typeIsComment(project, typeId) {
  return typeKindOf(project, typeId) === MARK_KIND_COMMENT;
}

/**
 * Метки, которые попадают в списки, листы и подсчёты, — то есть все, кроме
 * комментариев (G167).
 *
 * Одно место на весь инструмент, а не фильтр в каждом списке: заказчик
 * перечислил не одно место, а породу — «в список меток в таблицу и т.д.».
 * Разойдись такие фильтры, счётчик «Показано N из M» разошёлся бы с тем, что
 * видно в списке.
 */
export function listedMarks(marks) {
  return (Array.isArray(marks) ? marks : []).filter((mark) => !markIsComment(mark));
}

/**
 * Типы, которые попадают в листы и в легенду: комментарий — не позиция, его
 * знак на плане не рисуется, и объяснять в легенде нечего.
 */
export function listedTypes(project, types) {
  return (Array.isArray(types) ? types : []).filter((type) => !typeIsComment(project, type.id));
}

/**
 * Включить или выключить указатель у комментария.
 *
 * Отдельная команда, а не поле в `updateMark`: указатель меняет не вид
 * плашки, а её место на плане — без него плашка пришита к точке. Смещение
 * плашки при этом не трогается: выключили указатель, передумали, включили —
 * плашка вернулась туда, где её оставили рукой.
 */
export function setMarkPointer(project, markId, on) {
  const mark = requireMark(project, markId);
  if (!markIsComment(mark)) throw modelError("pointerOnlyComment");
  return updateMark(project, markId, { pointer: on === true });
}

// Размер метки и подписи в пикселях плана — с них начинается новый объект.
// Считано от бумаги: план в 2500 пикселей по большей стороне на листе A3 это
// 0,16 мм на пиксель, монтажник читает с расстояния вытянутой руки, значит
// подпись должна быть от двух с половиной миллиметров. Прежние 12 пикселей
// давали 1,9 мм, и проверяющий выгрузил схему, так и не узнав, что регулятор
// вообще есть. Двадцать пикселей — это 3,2 мм подписи и 5 мм значка.
// Регулятор никуда не делся: это только начальное значение нового объекта,
// у размеченных объектов свои числа уже записаны.
//
// **Умолчание одно на всю сборку, и оно здесь** (находка 3 разбора механик).
// Отдано наружу затем, что спрашивают его трое: отрисовка (`render.js`),
// ползунки раздела «Размеры» (`panels/tools.js`) и ручки блока на холсте. До
// этого у каждого стояли свои числа — 10 и 12, те самые прежние, которые
// заказчик отверг, — и объект **без поля `view`** рисовался отвергнутым кеглем
// и уезжал в печать. Путь к такому объекту живой: `createProject` поле
// заводит, а чужой файл или сборка руками — нет (`autosave.adoptLoadedProject`
// растекает `...source` и своего `view` не добавляет).
//
// Объект при этом не правится (G68): умолчание читается на кадре, в
// `project.json` не попадает, и у кого свои числа записаны — у того не
// меняется ничего.
export const DEFAULT_VIEW = { markSize: DEFAULT_MARK_SIZE, labelSize: 20 };

/**
 * Размеры знака и подписи объекта: его собственные, а где их нет —
 * умолчание. Единственная дверь к ним, и нужна она потому, что `view` у
 * объекта может не быть вовсе, может быть пустым и может нести только одно
 * число из двух.
 */
export function projectViewSizes(project) {
  const view = project && project.view ? project.view : {};
  const markSize = Number.isFinite(view.markSize) && view.markSize > 0 ? view.markSize : DEFAULT_VIEW.markSize;
  const labelSize = Number.isFinite(view.labelSize) && view.labelSize > 0 ? view.labelSize : DEFAULT_VIEW.labelSize;
  return { markSize, labelSize };
}

// Стартовый справочник — справочник рабочего объекта заказчика. Его слова:
// «справочник типов в общий возьми из этого проекта». Комнаты он прислал
// вместе с ним и тут же добавил «Комнаты не нужны» — в шаблон они не попали.
//
// Двенадцать категорий и сорок семь типов приехали как есть, включая коды,
// которые разошлись с прежним шаблоном: `П` теперь переключатель (был
// подсветкой), `ВП` — витая пара (был проходным переключателем), а подсветка
// зовётся `ПС`. Размеченный объект от этого не меняется: справочник копируется
// при создании и дальше живёт отдельно (G68), новые типы попадают в старый
// объект только кнопкой «Добавить из общей базы».
//
// Категорию «Не назначено» (`#FF007F`, крест) с единственным типом `ВОПРОС` он
// потом попросил убрать — «категорию „Не назначено“ удали», — и она ушла
// вместе с типом: тип без категории в модели не живёт. Заодно ушла самая
// тесная пара цветов, 21,4 с «Сантехникой».
//
// Справочник **нарушает два наших правила** — повтор знака у точечных типов и
// близкий цвет у категорий, — и нарушает сознательно: заказчику показали числа
// (семь типов «Света» под одним кругом с крестом, ещё четыре пары знаков,
// пары цветов ближе порога 29), и он выбрал «взять как есть». Довод его
// сильный: рядом со знаком на плане **всегда стоит подпись** — Т1, С2, ПК1, —
// и монтажник читает её, а не форму; правило заводилось, воображая знак без
// подписи, а такого на плане не бывает.
//
// Поэтому оба правила стали предупреждением, а не запретом: `validate` собирает
// их через `sharedShapes` и `closeCategoryColors`. На новом объекте эти
// предупреждения сразу же принимаются за пользователя (`acceptFromDictionary`):
// его слова — «в стандартной схеме не должно быть предупреждений», — и он прав,
// пустой объект обязан встречать тишиной. Ничего при этом не прячется: список
// принятых виден в панели, и любая строка возвращается одним нажатием. Строгими остались отпечаток самих
// фигур и начертаний (`test/shapes.test.js`, `test/lineStyle.test.js` — они про
// палитру, а не про справочник) и пометка занятых и близких цветов в окне
// выбора цвета: заводя новую категорию, человек по-прежнему видит, куда не
// стоит целиться.
const TEMPLATE_CATEGORIES = [
  { key: "light", name: strings.categories.light, color: "#1F6FEB", shape: "circle-cross" },
  // Форма категории у выключателей и розеток не используется ни одним типом:
  // у всех пяти выключателей и у обеих розеток знак свой. Круг и квадрат здесь
  // стоят так, как их оставил заказчик, — это умолчание для типа, который он
  // заведёт потом.
  { key: "switches", name: strings.categories.switches, color: "#2DA44E", shape: "circle" },
  { key: "sockets", name: strings.categories.sockets, color: "#D1242F", shape: "square" },
  { key: "climate", name: strings.categories.climate, color: "#E36209", shape: "triangle" },
  { key: "network", name: strings.categories.network, color: "#8250DF", shape: "star" },
  { key: "intercom", name: strings.categories.intercom, color: "#D901C4", shape: "triangle-down" },
  { key: "curtains", name: strings.categories.curtains, color: "#9d4c01", shape: "diamond" },
  { key: "appliances", name: strings.categories.appliances, color: "#1DAB1D", shape: "square-bolt" },
  { key: "cinema", name: strings.categories.cinema, color: "#001BDD", shape: "square-wave" },
  { key: "sensors", name: strings.categories.sensors, color: "#164E63", shape: "circle-ring" },
  { key: "panel", name: strings.categories.panel, color: "#6E4B1F", shape: "square-bolt" },
  { key: "plumbing", name: strings.categories.plumbing, color: "#E80098", shape: "drop-dot" },
];

// Порядок — порядок справочника заказчика, а не наша перекладка по категориям:
// он этим списком работает, и привычка искать тип глазами дороже стройности.
const TEMPLATE_TYPES = [
  // Свет. Семь точечных типов идут без своей формы и берут круг с крестом у
  // категории — тот самый повтор, на который заказчик согласился сознательно.
  { category: "light", code: "Т", name: strings.types.spot, sizes: { length: 90, width: 90, depth: 0 } },
  { category: "light", code: "С", name: strings.types.lamp, sizes: { length: 200, width: 120, depth: 90 } },
  { category: "light", code: "ПК", name: strings.types.bedLight, sizes: { length: 40, width: 40, depth: 15 } },
  // Линейные типы света разведены начертанием: цвет в категории общий, и на
  // чёрно-белой распечатке линию от линии отличает только рисунок.
  { category: "light", code: "ТР", name: strings.types.track, kind: "line", lineStyle: "double", sizes: { length: 60, width: 60, depth: 60 } },
  { category: "light", code: "ПС", name: strings.types.backlight, sizes: { length: 40, width: 40, depth: 15 } },
  // Лента своего начертания не имеет: берёт категорийное, то есть сплошную.
  { category: "light", code: "Л", name: strings.types.strip, kind: "line", sizes: { length: 10, width: 10, depth: 10 } },
  { category: "light", code: "ПШ", name: strings.types.wardrobeLight, kind: "line", lineStyle: "dashed", sizes: { length: 10, width: 10, depth: 10 } },
  // Выключатели: число каналов — число клавиш, связь с нагрузкой получает номер
  // клавиши. Каналы приехали из объекта заказчика вместе со справочником.
  { category: "switches", code: "В", name: strings.types.switch, shape: "square", channels: 1, sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  { category: "switches", code: "ВВ", name: strings.types.switchDouble, shape: "square-bar", channels: 2, sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  { category: "sockets", code: "Р", name: strings.types.socket, shape: "circle-socket", sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 300 } },
  { category: "climate", code: "Б", name: strings.types.breezer, shape: "dome-dot", sizes: { length: 600, width: 350, depth: 200, heightAboveFloor: 2100 } },
  { category: "climate", code: "К", name: strings.types.conditioner, shape: "circle-thermo", sizes: { length: 900, width: 300, depth: 200, heightAboveFloor: 2300 } },
  { category: "network", code: "W", name: strings.types.wifi, shape: "circle-wave", sizes: { length: 120, width: 120, depth: 35, heightAboveFloor: 2400 } },
  { category: "intercom", code: "Д", name: strings.types.intercom, sizes: { length: 150, width: 200, depth: 25, heightAboveFloor: 1500 } },
  { category: "curtains", code: "КШ", name: strings.types.curtainRail, sizes: { length: 400, width: 120, depth: 120, heightAboveFloor: 2400 } },
  { category: "light", code: "ППл", name: strings.types.floorLight, sizes: { length: 40, width: 40, depth: 15, heightAboveFloor: 100 } },
  { category: "light", code: "ПКШ", name: strings.types.corniceLight, kind: "line", lineStyle: "wave", sizes: { length: 40, width: 40, depth: 15, heightAboveFloor: 2400 } },
  // Люстре — **своё изображение** (таск 216, G323): имя изображения это ключ её
  // тела в объёме, и без него она приходила к общему плафону и была в кадре
  // шайбой. Знака у неё нет нарочно — «Круг с подвесом» носит мастер-выключатель
  // заказчика, и переезд знака сменил бы тому тело (G68).
  { category: "light", code: "ЛЮ", name: strings.types.chandelier, view: "chandelier", sizes: { length: 500, width: 400, depth: 300 } },
  { category: "switches", code: "П", name: strings.types.switchToggle, shape: "square-chevron", channels: 1, sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  { category: "switches", code: "ПП", name: strings.types.switchToggleDouble, shape: "square-cross", channels: 2, view: "switchToggle", sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  { category: "light", code: "Н", name: strings.types.nightLight, shape: "circle-drain", view: "nightLight", sizes: { length: 80, width: 80, depth: 25, heightAboveFloor: 300 } },
  // Розетка 380: три отверстия по кругу против двух у обычной — на плане их
  // не спутать.
  { category: "sockets", code: "РC", name: strings.types.socket380, shape: "circle-triple", sizes: { length: 80, width: 80, depth: 12, heightAboveFloor: 300 } },
  { category: "sensors", code: "ДП", name: strings.types.presence, shape: "circle-fan", sizes: { length: 70, width: 70, depth: 25, heightAboveFloor: 2400 } },
  { category: "appliances", code: "СУШ", name: strings.types.dryer, sizes: { length: 500, width: 800, depth: 110, heightAboveFloor: 900 } },
  { category: "panel", code: "Щ", name: strings.types.panel, shape: "square-hatch", sizes: { length: 450, width: 600, depth: -30, heightAboveFloor: 1400 } },
  { category: "climate", code: "ВЫТ", name: strings.types.hood, shape: "circle-fill", sizes: { length: 600, width: 350, depth: 500, heightAboveFloor: 1700 } },
  { category: "light", code: "Бр", name: strings.types.sconce, sizes: { length: 150, width: 250, depth: 120, heightAboveFloor: 1800 } },
  { category: "appliances", code: "ДЭП", name: strings.types.cabinetDoor, sizes: { length: 400, width: 500, depth: 20, heightAboveFloor: 600 } },
  { category: "network", code: "ПУ", name: strings.types.controlPanel, shape: "square-jack", sizes: { length: 120, width: 120, depth: 12, heightAboveFloor: 1400 } },
  { category: "climate", code: "ОВ", name: strings.types.dehumidifier, shape: "drop-dot", sizes: { length: 400, width: 600, depth: 250, heightAboveFloor: 0 } },
  { category: "network", code: "ВП", name: strings.types.ethernet, shape: "square-cross", sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 300 } },
  { category: "cinema", code: "РЕС", name: strings.types.receiver, sizes: { length: 430, width: 80, depth: 300, heightAboveFloor: 400 } },
  { category: "cinema", code: "ПРО", name: strings.types.projector, shape: "diamond-dot", sizes: { length: 300, width: 120, depth: 250, heightAboveFloor: 2400 } },
  { category: "network", code: "УК", name: strings.types.smartSpeaker, shape: "circle-antenna", sizes: { length: 150, width: 180, depth: 90, heightAboveFloor: 900 } },
  // Вертикальный кусок ленты ставится одной точкой, а не тянется по плану.
  { category: "light", code: "ЛВ", name: strings.types.stripVertical, shape: "rect-vertical", sizes: { length: 40, width: 600, depth: 15, heightAboveFloor: 900 } },
  { category: "switches", code: "ВВВ", name: strings.types.switchTriple, shape: "square-bar-two", channels: 3, sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  { category: "sensors", code: "ДД", name: strings.types.motion, shape: "triangle-dot", sizes: { length: 70, width: 70, depth: 30, heightAboveFloor: 2200 } },
  { category: "sensors", code: "ДО", name: strings.types.opening, shape: "square-split", sizes: { length: 70, width: 40, depth: 15, heightAboveFloor: 2000 } },
  { category: "sensors", code: "ДПр", name: strings.types.leak, shape: "drop", sizes: { length: 60, width: 60, depth: 15, heightAboveFloor: 0 } },
  { category: "panel", code: "ЩС", name: strings.types.panelLow, shape: "square-cross", view: "panelBox", sizes: { length: 300, width: 400, depth: 90, heightAboveFloor: 1400 } },
  // Робот-пылесос: габарит **самого робота**, круглого (таск 261, G403, слова
  // заказчика: «поправь габарит РП»). Было 350 × 100 при выступе 100 — размер
  // шайбы **сбоку**, каким нарисовано её изображение, — и в объёме из него
  // выходил овал: доли тела считаются от габарита. Теперь 350 × 350 в плане
  // при высоте 95: ходовой домашний робот, те же числа, что у вещи каталога
  // `robotVacuum`. У метки на полу вверх идёт `depth` (`MARK_AXIS_FLAT`).
  //
  // **Чужих объектов это не касается** (G68): справочник копируется при
  // создании объекта, и у кого «РП» уже размечен, там остаются его числа —
  // менять их он будет сам в своём справочнике типов. Миграции нет нарочно.
  //
  // **Знак — круг со срезом** (таск 270, требование G409, слова заказчика
  // «Сделать круглым и на плане»): изображение таска 264 стало круглым роботом
  // сверху, а условный знак оставался трапецией с чертой — видом шайбы сбоку,
  // от прежней картинки. Трапеция осталась в палитре за тем, чему она и
  // положена (зонт вытяжки, луч проектора, поддон осушителя), а круглый
  // предмет получил круглый знак.
  //
  // **У готовых объектов знак меняет миграция** (таск 280, G414,
  // `migrateVacuumShape`): правка шаблона до размеченного объекта не доезжает,
  // и заказчик, предупреждённый о смене легенды, ответил «Да». Условие там
  // узкое — код «РП», знак ровно трапеция, своего изображения не названо, —
  // поэтому выбранный рукой знак остаётся выбранным. Размеры этой миграции не
  // касаются: их заказчик правит у себя сам (абзац выше).
  //
  // Имя изображения стоит рядом со знаком нарочно — тем же приёмом, что у
  // «ПЗ»: оно держит робота за типом даже у того, кто поменяет знак.
  { category: "appliances", code: "РП", name: strings.types.vacuum, shape: "circle-cut", view: "vacuum", sizes: { length: 350, width: 350, depth: 95, heightAboveFloor: 0 } },
  { category: "plumbing", code: "ВР", name: strings.types.waterOutlet, view: "waterOutlet", sizes: { length: 60, width: 60, depth: 20, heightAboveFloor: 600 } },
  { category: "plumbing", code: "КН", name: strings.types.sewer, shape: "circle-drain", view: "drain", sizes: { length: 110, width: 110, depth: 40, heightAboveFloor: 100 } },
  { category: "plumbing", code: "КВ", name: strings.types.waterValve, shape: "circle-valve", sizes: { length: 100, width: 100, depth: 60, heightAboveFloor: 400 } },
  { category: "light", code: "ПЛ", name: strings.types.stairLight, kind: "line", lineStyle: "meander", sizes: { length: 40, width: 40, depth: 10, heightAboveFloor: 100 } },
  // Подсветка зеркала (таск 177, G262: «Метку Подсветка зеркала отрисовывай как
  // зеркало, круглое»). Габарит стал габаритом **зеркала**: 600 × 600 при
  // выступе 30 и середине на 1600 — круглое зеркало над раковиной с подсветкой
  // по контуру, то самое, что заказчик и просит рисовать. Было 300 × 60 × 25 —
  // габарит светодиодной полосы, из которого круглое зеркало выходит овалом.
  //
  // Это **умолчание**, а не правка размеченного: у метки с заполненными
  // размерами ничего не меняется (G68), а у типа, у которого размеров нет
  // вовсе, их подтянет `fillTypeSizes` по коду — как и у остальных типов.
  //
  // Имя изображения стоит рядом со знаком нарочно: знак «кольцо» ведёт на
  // зеркало сам (`objectViews/light.js`), и поле `view` держит зеркало за
  // типом даже у того, кто поменяет знак.
  { category: "light", code: "ПЗ", name: strings.types.mirrorLight, shape: "circle-ring", view: "mirror", sizes: { length: 600, width: 600, depth: 30, heightAboveFloor: 1600 } },
  { category: "appliances", code: "КАМ", name: strings.types.camera, shape: "diamond-ring", sizes: { length: 120, width: 80, depth: 70, heightAboveFloor: 2300 } },
  // Вентиляция (G206). Слова заказчика: «это просто вентиляционный вентилятор,
  // как обычно в санузлах ставят».
  //
  // **Знак** — горизонтальный прямоугольник с засечками: в палитре он и значит
  // решётку («засечки поперёк корпуса делают его решёткой»), и не занят никем
  // — ни в «Климате», где уже стоят полукруг с точкой, круг с термометром,
  // залитый круг и капля, ни в чужой категории. Круг с тремя лучами —
  // настоящий вентилятор — занят датчиком присутствия, и брать его значило бы
  // завести объекту новое предупреждение на пустом месте (G145).
  //
  // **Числа** — у решётки канального вентилятора санузла: лицевая панель около
  // 150 × 150 при канале Ø100. Выступ 25 мм — корпус сидит в канале, наружу
  // выходит только панель; это не «механизм в подрозетнике» (10) и не
  // «настенный прибор корпусом» (120…200), а встроенное с панелью. Высота
  // 2300 — середина решётки: при потолке санузла 2500 её верх оказывается в
  // 2375, то есть вплотную под потолком, как её и ставят.
  { category: "climate", code: "ВЕНТ", name: strings.types.vent, shape: "rect-horizontal-ticks", sizes: { length: 150, width: 150, depth: 25, heightAboveFloor: 2300 } },
  // Мастер-выключатель (таск 160, G239). Слова заказчика: «Мастер выключатель
  // - это тоже выключатель, а изображён как светильник, надо поменять». В
  // стартовом справочнике его не было вовсе: заказчик завёл тип себе руками, в
  // «Свете» и знаком «Круг с подвесом», — а по лестнице ADR 005 изображение и
  // модель берутся у формы знака, и подвес ведёт на светильник. Отсюда плафон в
  // объёме и лампа на развёртке у вещи, которая гасит свет, а не светит.
  //
  // **Знак — круг с клавишей.** Из свободных форм палитры только он и значит
  // выключатель: так он назван в словаре и так же подписан в самой палитре —
  // «клавиша выключателя». Это обозначение выключателя на чертеже, и инженер
  // читает его без легенды. С обычным «В» он не спорит ничем: круг против
  // квадрата расходится на 70% знака при пороге различимости 12% — мастер
  // гасит всё, и спутать его с одноклавишным нельзя.
  //
  // Закрашенный квадрат — второй кандидат: он держал бы квадратную семью
  // выключателей и тоже разошёлся бы с «В» (46%). Отвергнут из-за изображения:
  // «залитый квадрат» сам по себе не значит ничего, по нему не найти ни
  // изображения, ни модели, и такому типу пришлось бы прописывать `view`
  // руками — поля, которого в интерфейсе нет.
  //
  // **Изображение и модель приходят формой**, а не полем `view`: «Круг с
  // клавишей» разобран изображением `switch1` (`objectViews/power.js`), и
  // модель садится на его имя. Это не придирка к механизму, а единственный
  // путь для **его собственного** типа: справочник правят знаком, и, поменяв
  // знак своему МВ одним щелчком, он получит на развёртке и в объёме клавишу
  // выключателя вместо плафона — без миграции и не тронув ни одной метки (G68).
  //
  // **Числа — как у остальных выключателей:** механизм в подрозетнике, 80 × 80
  // при выступе рамки 10, посадка 900. Канал один: клавиша у мастера одна.
  { category: "switches", code: "МВ", name: strings.types.switchMaster, shape: "circle-slash", channels: 1, sizes: { length: 80, width: 80, depth: 10, heightAboveFloor: 900 } },
  // ——— телевизор и полотенцесушитель (таск 186, G279) ————————————————————
  //
  // Слова заказчика: «Телевизор давай всё-таки уберём из объектов и сделаем
  // меткой, потому что он будет интерактивным (включаться). И
  // полотенцесушитель тоже, для него уже метка есть». Это его же граница из
  // G225 — статичные вещи в каталоге, интерактивные метками, — применённая к
  // двум вещам, которые в каталог попали зря.
  //
  // **Телевизор — в «Кинотеатр».** Из двух названных им категорий это та, где
  // телевизор стоит рядом с родней: ресивер и проектор уже там, а проектор —
  // прямо его замена (где на плане один, там нет другого). Общий цвет
  // категории связывает их в одну цепочку, которую электрик и читает вместе:
  // розетка плюс витая пара за экраном. «Электроприборы» — про бытовые
  // приборы с приводом (сушилка, дверца, пылесос, камера), и телевизор там
  // оказался бы в чужом ряду.
  //
  // **Числа — те же, что были у вещи каталога** (таск 177), и переехали они
  // без правки: 1240 × 720 — панель 55 дюймов (диагональ 1397 при 16:9 даёт
  // 1218 × 685, плюс рамка), выступ 80 — панель с кронштейном, низ на 850 —
  // середина экрана приходится на 1210, то есть на уровень глаз сидящего.
  // Ключи размеров врут именами нарочно (таск 158): `width` — это высота.
  //
  // **Знак — закрашенный квадрат**, тёмный экран: он ведёт на то же
  // изображение и то же тело, что были у вещи (`objectViews/things.js`), и
  // ведёт сам — тип, взятый из общей базы, несёт знак, но не имя изображения.
  // Поле `view` стоит рядом с ним ради того, кто поменяет знак своему
  // телевизору: изображение останется телевизором.
  { category: "cinema", code: "ТВ", name: strings.types.tv, shape: "square-fill", view: "tv", sizes: { length: 1240, width: 720, depth: 80, heightAboveFloor: 850 } },
  // **Полотенцесушитель — в «Сантехнику».** Туда же, куда его положил сам
  // заказчик: в его рабочем объекте тип «Пос — Полотенцесушитель» стоит в
  // «Сантехнике». В стартовом справочнике такого типа не было вовсе (ближайший
  // «СУШ — Сушилка Электрическая» в «Электроприборах» — у него своя вещь), и
  // здесь он заводится впервые.
  //
  // Числа — вещи каталога: 500 × 800 при выступе 100 и посадке 900. Это
  // ходовой полотенцесушитель над раковиной, и ровно от этих 900 отмеряют ему
  // вывод.
  { category: "plumbing", code: "ПОС", name: strings.types.towelDryer, shape: "rect-vertical-ticks", view: "towelDryer", sizes: { length: 500, width: 800, depth: 100, heightAboveFloor: 900 } },
  // ——— климат и праздник (правки после сборки сценариев) ——————————————————
  //
  // **Датчик климата** — «3 шкалы вертикальных как на ртутном градуснике»:
  // корпус 80 × 120 на стене на уровне глаз, три шкалы — температура, влажность
  // и CO₂ своего помещения (`volumeLiveSigns`). Знак — круг с чертой: свободен и
  // в палитре, и у изображений.
  { category: "sensors", code: "ДК", name: strings.types.climateSensor, shape: "circle-bar", view: "climateSensor", sizes: { length: 80, width: 120, depth: 25, heightAboveFloor: 1500 } },
  // **Термостат** — настенный регулятор 86 × 86, как рамка выключателя, на
  // 1500: его уставкой ведётся тёплый пол («через термостат»).
  { category: "climate", code: "ТМ", name: strings.types.thermostat, shape: "diamond-cross", view: "thermostat", sizes: { length: 86, width: 86, depth: 15, heightAboveFloor: 1500 } },
  // **Тёплый пол** — мат метр на метр на полу; греет помещение до своей
  // уставки или до уставки термостата, который им управляет.
  { category: "climate", code: "ТП", name: strings.types.warmFloor, shape: "trapezoid-dot", view: "warmFloor", sizes: { length: 1000, width: 1000, depth: 5, heightAboveFloor: 0 } },
  // **Новогодняя ель** — ставится на пол: метр в обхвате, два десять ростом.
  // У вещи на полу вверх идёт выступ (`volumeMarks`), поэтому рост — `depth`.
  // Гирлянда и звезда — две лампы, включаются порознь. Знак — трапеция,
  // силуэт ели: звезда занята категорией «Сеть», и общий знак завёл бы
  // объекту предупреждение на пустом месте (G145). Категория — «Электроприборы»:
  // её зелёный цвет и есть хвоя модели.
  { category: "appliances", code: "НЕ", name: strings.types.xmasTree, shape: "trapezoid", view: "xmasTree", sizes: { length: 1000, width: 1000, depth: 2100, heightAboveFloor: 0 } },
  // **Датчик освещённости** (правка после сборки сценариев: «Датчик
  // освещённости добавь ещё в виде метки»). Шайба 60 мм на стене под
  // потолком, вдали от ламп: так их и ставят, чтобы свет люстры не обманывал
  // датчик. Код «ДОС» — «ДО» занят датчиком открытия. Знак — круг с точкой,
  // глазок фотоэлемента: свободен в палитре. «Круг с подвесом» (`circle-rays`)
  // — знак светильника, а наполовину закрашенный круг — старая форма вне
  // палитры. Освещённость в имитации считает климат дома по окнам, часу,
  // погоде и горящим лампам (`sim/climate.js`).
  { category: "sensors", code: "ДОС", name: strings.types.lightSensor, shape: "circle-dot", view: "lightSensor", sizes: { length: 60, width: 60, depth: 20, heightAboveFloor: 2200 } },
];

// Идентификатор, которому номер **не положен**: ключи хранилищ браузера.
// Почему именно эти три — у `nextId` ниже.
function newStorageId() {
  return globalThis.crypto.randomUUID();
}

// ——— номера вместо uuid, у каждого вида свой счётчик (G08–G11, G391) ————————
//
// Слова заказчика: «Давай переделаем метки на инкремент, начиная с 1, вместо
// UUID. При чем он постоянно увеличивается». И следом, на вопрос «у чего» —
// «Всё, у чего есть id», «Свой у каждого объекта».
//
// И поправка (таск 251, G391), когда он прочёл в отчёте, что на новом объекте
// первая метка получает №117, потому что встроенный справочник съедает первую
// сотню номеров общего счётчика:
//
//     «в смысле я так сказал? у каждого свои идентификаторы. У типов свои, у
//     меток свои, у помещений свои, и все инкремент. Справочник не должен
//     пересекаться с готовыми митками, это же бред».
//
// ——— что получилось ———
//
// Счётчик живёт **в объекте**, в том же `project.counters`, где уже лежат
// счётчики номеров меток по коду типа, и **свой у каждого вида**: ключ — это
// решётка и имя коллекции (`"#marks"`, `"#rooms"`, дверь `idCounterKey`). С
// кодом типа такой ключ столкнуться не может: код — это только буквы
// (`normalizeCode`), а здесь решётка. Прежний **общий** счётчик (`"#id"`,
// формат 8) остался надгробием `ID_COUNTER_SHARED_KEY`: по его одиночеству
// узнаётся объект, который надо перенумеровать ещё раз, и перенумерация этот
// ключ убирает.
//
// На новом объекте метка — №1, и двести типов справочника её не касаются.
//
// Счётчик **только растёт**: номер удалённой сущности никому больше не
// достаётся (G09) — внутри своего вида. Дыры в номерах — то же сознательное
// решение, что у номеров меток (ADR 003): распечатка с «Р14» не должна
// протухать от того, что кто-то удалил Р13.
//
// ——— чем это оплачено ———
//
// **Номер больше не уникален между видами**: 3 — это и помещение, и стена, и
// метка. Прежде уникальность была страховкой: ссылка, попавшая не в ту
// коллекцию, приводила в пустоту и была видна. Теперь она **правдоподобна**, и
// держит всё одно правило: **вид названного числа назван, а не угадан**.
// Названия живут в трёх таблицах и больше нигде:
//
//   — `ID_OWNERS` — поле ссылки → коллекция, на которую оно смотрит;
//   — `idsRewrite` — ссылки непростой формы, каждая поимённо («чем управляет»,
//     дверь аксессуара, дерево блоков сценария, адреса в опциях привязок);
//   — `ID_KEY_SUBJECTS` — ключи принятых предупреждений: код проблемы → вид
//     каждого сегмента ключа.
//
// Таблицы переездов **без вида** в сборке не осталось ни одной: прежняя общая
// (`all`) снята вместе с общим счётчиком, а `idsReplace` принимает замены
// только названными по коллекциям. Код проблемы, которого нет в
// `ID_KEY_SUBJECTS`, не переписывается вовсе — промолчать дешевле, чем увезти
// ответ человека на чужой вопрос.
//
// ——— почему номер — строка, а не число ———
//
// Это развилка, и выбор здесь объявлен вслух. В файле номер читается как
// `"id": "17"` — короткое целое, uuid не остаётся ни одного, и ровно это
// заказчик и просил. Но тип значения остался **строкой**, а не числом, и вот
// чем это оплачено и что на этом сэкономлено.
//
// Идентификатор в этой сборке — строка по всему коду: по нему ключуются
// `Map`/`Set` и записи `{ [markId]: … }`, его проверяют `typeof id ===
// "string"` стражи в потоке имитации (`sim/home.js`, `sim/blocks.js`,
// `sim/engine.js`), в разборе блочных сценариев (`scenarioMarkRefs` здесь же,
// `scenarioTree.js`), в памяти вида (`app.js`, `screenPlace.js`) и в слиянии
// (`merge.js`). Замер прогоном: смена типа на число роняет **около шестисот**
// тестов в 85 файлах — весь дом, сценарии, слияние, ссылку на объект; смена
// на строку-число роняет два, и оба проверяют форму uuid, а не поведение.
// Стража `typeof === "string"` — это не придирка к типу, это «ссылка на
// месте»: для числа она отвечает «нет ссылки», и дом молча теряет связи.
//
// Поэтому номер — десятичная строка. Само число отдаёт `idNumberOf`, и адрес
// аксессуара читается из него (`deviceAid`), а не из хэша.

/**
 * Ключ счётчика вида в `project.counters`: `"marks"` → `"#marks"`.
 *
 * Единственная дверь: своего склеивания решётки с именем не заводить — ключ
 * счётчика и имя коллекции расходятся молча, а разойдясь, дают выдачу номера
 * поверх занятого.
 */
export function idCounterKey(collection) {
  return "#" + collection;
}

/**
 * **Ссылка в никуда после перенумерации.** Ноль идентификатором не бывает
 * никогда (`idNumberOf("0")` — `null`, номера идут с единицы), и поэтому им
 * гасится неизвестная ссылка-число: ожить чужой сущностью она больше не
 * может, а проверки, спрашивающие «жива ли она», видят строку и говорят то же,
 * что говорили. Подробнее — у `idsMigrate`.
 */
export const ID_GONE = "0";

/**
 * **Надгробие общего счётчика** (формат 8, ADR 030): один `"#id"` на весь
 * объект. Нужен ровно для одного — узнать объект, который нумеровался общим
 * счётчиком, и перенумеровать его по видам; перенумерация ключ убирает.
 * Выдавать по нему номера нельзя: вид у числа тогда снова станет догадкой.
 */
export const ID_COUNTER_SHARED_KEY = "#id";

/**
 * Номер идентификатора числом: `"17"` → `17`. `null` — это не номер, а uuid
 * прежней разметки, встроенный ключ (`COMMENT_TYPE_ID`) или мусор.
 *
 * Единственная дверь к числу: своего `Number(id)` не заводить — он принял бы и
 * `" 17 "`, и `"17px"`, и `"1e3"`.
 *
 * **Только десятичная строка. Число идентификатором не считается** (D01,
 * ADR 035; требование G392, когда дверь адреса аксессуара была снята в пользу
 * этой). Это не придирка к типу: прими здесь ещё и число — и `17` с `"17"`
 * дали бы один адрес аксессуара, а второй аксессуар того же адреса хаб молча
 * потерял бы (`byAid` в `hubApi`). Число в чужом JSON (руками собранный файл)
 * не принимается как id и отправляет объект на перенумерацию — там он и
 * получит честную десятичную строку.
 */
export function idNumberOf(id) {
  if (typeof id !== "string" || !/^[1-9][0-9]*$/.test(id)) return null;
  const value = Number(id);
  return Number.isSafeInteger(value) ? value : null;
}

// Самые большие номера, уже занятые в объекте, — **по видам**: `Map<вид,
// номер>`. Нужны ровно для одного: счётчик мог потеряться (объект собран
// руками, пришёл из ссылки без `counters`, слит из двух), и выдавать поверх
// занятого номера нельзя — это сшивка двух разных сущностей в одну, самая
// дорогая из возможных поломок. Правило то же, что у номеров меток
// (`nextNumber` смотрит на `highestNumber`).
//
// Снимок помнится на объект (`WeakMap`): каждая правка даёт новый объект, и
// обход всех коллекций идёт раз на правку, а не раз на сущность.
const ID_FLOOR_CACHE = new WeakMap();
const ID_FLOORS_NONE = new Map();

function idFloors(project) {
  if (!project || typeof project !== "object") return ID_FLOORS_NONE;
  const known = ID_FLOOR_CACHE.get(project);
  if (known !== undefined) return known;
  const floors = new Map();
  const see = (collection, value) => {
    const number = idNumberOf(value);
    if (number === null) return;
    if (number > (floors.get(collection) || 0)) floors.set(collection, number);
  };
  for (const owner of ID_OWNERS) {
    for (const item of idOwnList(project, owner)) {
      for (const [collection, entity] of idOwnPairs(item, owner)) see(collection, entity && entity.id);
    }
  }
  ID_FLOOR_CACHE.set(project, floors);
  return floors;
}

/** Хоть одна сущность объекта пронумерована — то есть он прошёл перенумерацию. */
function idsAnyNumbered(project) {
  for (const floor of idFloors(project).values()) if (floor > 0) return true;
  return false;
}

// Касса номеров на одну правку: копия `counters`, из которой берут номера, и
// она же едет в патч. Так устроена и выдача номеров меток в `addMark` — две
// метки одной правки обязаны получить два разных номера, а счётчик обязан
// доехать до объекта один раз.
//
// `next(collection)` — вид называет вызывающий, и это не формальность:
// промахнись он видом, метка получила бы номер из счётчика стен и встала бы
// поверх живой метки.
//
// `claim(collection, id)` — **номер, названный снаружи**, занимается тем же
// счётчиком. Принять его и счётчик не сдвинуть — это тихая порча: `idFloors`
// прикрывает выдачу лишь пока сущность **жива**, а удалённая сущность из
// обхода уходит, и счётчик, оставшийся позади, выдаёт её номер второй раз
// (G09). Ссылки на удалённую сущность в объекте остаются **нарочно** («запусти
// сценарий» после `deleteScenario` показывает редактор), и такая ссылка ожила
// бы чужой сущностью молча — ровно та порча, из-за которой при перенумерации
// гасится ссылка в никуда (`ID_GONE`).
function idMint(project) {
  const counters = { ...(project && project.counters ? project.counters : {}) };
  const floors = idFloors(project);
  return {
    counters,
    next(collection) {
      const key = idCounterKey(collection);
      const value = Math.max(Number(counters[key]) || 0, floors.get(collection) || 0) + 1;
      counters[key] = value;
      return String(value);
    },
    claim(collection, id) {
      const number = idNumberOf(id);
      if (number === null) return null;
      const key = idCounterKey(collection);
      if ((Number(counters[key]) || 0) < number) counters[key] = number;
      return id;
    },
  };
}

// ——— где в объекте лежат идентификаторы и ссылки на них ————————————————————
//
// **Одна таблица, два читателя.** По ней считается занятый номер (`idFloor`) и
// по ней же идёт перенумерация (`idsMigrate`). Второго списка коллекций в
// сборке быть не должно: разойдись они — перенумерация переписала бы не все
// ссылки, а это молча испорченный объект, самая дорогая из поломок.
//
// `key` — коллекция верхнего уровня и **имя её числового пространства**: по
// нему считается счётчик (`idCounterKey`) и занятый номер (`idFloors`). `refs`
// — поля сущности, где лежит ссылка: **имя поля → коллекция, на которую оно
// смотрит**. Коллекция названа, а не угадывается по значению, и это главное:
// номера внутри вида свои, 3 — это и помещение, и стена, и отвечать «чей это
// номер» догадкой нельзя. `lists` — то же, но поле держит список ссылок.
// `nested` — поле сущности со вложенными сущностями, у которых свой
// идентификатор (направляющие схемы); `nestedKey` — их **своё** числовое
// пространство: направляющая и схема номер не делят, и таблицы переездов у них
// тоже две.
//
// Чего в таблице нет и почему:
//   — `project.id`, `project.key`, `scheme.imageId` — ключи в хранилищах
//     браузера, общих для всех объектов (G08.1). Номер им не положен;
//   — `mark.controls` («чем управляет»), `mark.device.doorId`, дерево блоков
//     сценария, ключи принятых предупреждений и адреса аксессуаров в опциях
//     привязок логики — ссылки непростой формы, и каждая переписывается своим
//     куском `idsMigrate` поимённо;
//   — **собственные `id` блоков внутри сценария** (`scenario.targets[].id` и
//     так далее вглубь). Это не сущности объекта, а ключи узлов дерева: ими
//     живёт только редактор блоков (`scenarioTree.js`), и ни одна коллекция,
//     ни один сценарий и ни одна привязка на них не ссылаются. Поэтому они
//     остаются такими, какими их записал редактор, — в объектах заказчика это
//     единственные uuid, уцелевшие после перенумерации.
const ID_OWNERS = [
  ...MOUNTING_ID_OWNERS,
  ...ROUTING_ID_OWNERS,
  ...EQUIPMENT_ID_OWNERS.map(owner=>({...owner,paths:{...owner.paths,...EQUIPMENT_ELECTRICAL_ID_PATHS[owner.key]}})),
  ...EQUIPMENT_CONNECTION_ID_OWNERS,
  ...EQUIPMENT_BOARD_ID_OWNERS,
  // Метки первыми — слова заказчика «начиная с 1»: в готовом объекте они и
  // получают 1…N подряд.
  {
    key: "marks",
    refs: {
      schemeId: "schemes",
      typeId: "markTypes",
      groupId: "groups",
      roomId: "rooms",
      wallId: "walls",
      objectId: "schemeObjects",
    },
    paths: { "device.sectionId":"openingSections", "electrical.controlledMarkIds.*": "marks", "electrical.modelEquipmentId": "equipment" },
  },
  { key: "groups", refs: { schemeId: "schemes" }, lists: { markIds: "marks" } },
  { key: "outlines", refs: { schemeId: "schemes", roomId: "rooms" } },
  { key: "schemes", nested: "guides", nestedKey: "guides" },
  { key: "rooms" },
  { key: "categories" },
  { key: "markTypes", refs: { categoryId: "categories" } },
  { key: "walls", refs: { schemeId: "schemes" } },
  { key: "openings", refs: { wallId: "walls" } },
  { key: "schemeObjects", refs: { schemeId: "schemes", kindId: "schemeObjectKinds" } },
  { key: "schemeObjectKinds" },
  { key: "equipmentTypes" },
  { key: "equipment", refs: { typeId: "equipmentTypes" } },
  {
    key: "placements",
    refs: { equipmentId: "equipment", markId: "marks", unitId: "equipmentUnits", functionId: "equipmentFunctions" },
    lists: { links: "marks" },
  },
  { key: "scenarios" },
  { key: "logicBindings", refs: { scenarioId: "scenarios", markId: "marks" } },
  { key: "reviewNotes", refs: { schemeId: "schemes" }, nested: "replies", nestedKey: "reviewReplies" },
  { key: "savedViews", refs: { schemeId: "schemes", roomId: "rooms" }, lists: { hiddenObjectIds: "schemeObjects", categoryIds: "categories", typeIds: "markTypes" } },
];

/**
 * Все числовые пространства объекта: коллекции и вложенные в них виды. У
 * каждого свой счётчик, и список здесь — **один на сборку**: тесты счётчиков
 * берут двери отсюда, а не ведут свой перечень руками (прежний такой перечень
 * отстал на двенадцать коллекций и был зелёным при нарушенном правиле).
 */
export const ID_OWNER_KEYS = Object.freeze(
  ID_OWNERS.flatMap((owner) => (owner.nestedKey ? [owner.key, owner.nestedKey] : [owner.key])),
);

/**
 * Все **простые** поля-ссылки объекта поимённо: `[{owner, field, to, many}]` —
 * чья это запись, имя поля, вид, на который поле смотрит, и держит ли оно
 * список. Снято с той же таблицы `ID_OWNERS`, по которой идёт перенумерация, и
 * существует ради тестов: свой перечень ссылок они не ведут. Поле, которое
 * перенумерация не переписала, — это объект, у которого розетка управляет
 * чужим светильником, и проверять такое надо на фикстуре, где заполнена
 * **каждая** ссылка, а полноту такой фикстуры сверяют с этим перечнем.
 *
 * Ссылок непростой формы здесь нет: `mark.controls`, `mark.device.doorId`,
 * дерево блоков сценария, ключи принятых предупреждений и адреса в опциях
 * привязок названы поимённо в `idsRewrite` — и в фикстуре тоже называются
 * поимённо.
 */
export const ID_OWNER_REFS = Object.freeze(
  ID_OWNERS.flatMap((owner) => [
    ...Object.entries(owner.refs || {}).map(([field, to]) => Object.freeze({ owner: owner.key, field, to, many: false })),
    ...Object.entries(owner.lists || {}).map(([field, to]) => Object.freeze({ owner: owner.key, field, to, many: true })),
  ]),
);

function idOwnList(project, owner) {
  const list = project[owner.key];
  return Array.isArray(list) ? list : [];
}

function idNestedList(item, owner) {
  const list = item && owner.nested ? item[owner.nested] : null;
  return Array.isArray(list) ? list : [];
}

// Сущности одной записи коллекции вместе со **именем их вида**: сама запись и
// вложенные в неё. Один обход на все три читателя таблицы (`idFloors`,
// `idsNumberedByKind`, `idsMigrate`) — чтобы «вид назван» значило одно и то же
// во всех трёх.
function idOwnPairs(item, owner) {
  const pairs = [[owner.key, item]];
  if (owner.nested) for (const child of idNestedList(item, owner)) pairs.push([owner.nestedKey, child]);
  return pairs;
}

// Касса для **шаблона** — справочника, который живёт вне объекта (стартовый
// набор, сохранённая заготовка). Счётчика у него нет и быть не может: он не
// объект. Номера здесь свои, с единицы **у каждого вида**, и уникальны внутри
// одного вызова; попав в объект, они раздаются заново его счётчиками
// (`createProject` → `idsMigrate`).
function templateMint() {
  const last = new Map();
  return (collection) => {
    const value = (last.get(collection) || 0) + 1;
    last.set(collection, value);
    return String(value);
  };
}

/**
 * Следующий номер **названного вида**: `{project, id}`. Счётчик этого вида в
 * объекте сдвинут, номер больше никому в этом виде не достанется.
 *
 * Дверь для того, кто заводит сущность **вне модели** (и для тестов): внутри
 * модели номера берёт касса `idMint`, чтобы одна правка двигала счётчик один
 * раз. `collection` — имя из `ID_OWNER_KEYS`, и назвать его обязан вызывающий:
 * номера свои у каждого вида, и угадывать вид по значению нельзя.
 */
export function nextId(project, collection) {
  const mint = idMint(project);
  const id = mint.next(collection);
  return { project: { ...project, counters: mint.counters }, id };
}

/**
 * То же пачкой: `{project, ids}` на `count` сущностей **одного вида** — и
 * **одна** правка счётчика на всех. Поштучный `nextId` в цикле дал бы те же
 * номера, но столько же промежуточных объектов.
 */
export function nextIds(project, collection, count) {
  const want = Number.isFinite(Number(count)) ? Math.max(0, Math.floor(Number(count))) : 0;
  const mint = idMint(project);
  const ids = [];
  for (let index = 0; index < want; index += 1) ids.push(mint.next(collection));
  return { project: { ...project, counters: mint.counters }, ids };
}

function nowIso() {
  return new Date().toISOString();
}

function modelError(key, vars) {
  const error = new Error(text("errors." + key, vars));
  error.code = key;
  return error;
}

function clone(value) {
  return value == null ? value : structuredClone(value);
}

// Новый объект проекта с обновлённым updatedAt; списки подменяются поштучно.
function withProject(project, patch) {
  return routingReconcile({ ...project, ...patch, updatedAt: nowIso() });
}

export function defaultTemplate() {
  // Номера новые на каждый вызов и свои внутри шаблона: два объекта не делят
  // ни категорию, ни тип. Шаблон живёт **вне объекта** — ни счётчика, ни
  // `project.counters` у него нет, — поэтому номера здесь свои, с единицы, и
  // `createProject` раздаёт их заново своей кассой (`idsMigrate`).
  const mint = templateMint();
  const categoryIds = new Map(TEMPLATE_CATEGORIES.map((category) => [category.key, mint("categories")]));
  const categories = TEMPLATE_CATEGORIES.map((category, index) => ({
    id: categoryIds.get(category.key),
    name: category.name,
    color: category.color,
    shape: category.shape,
    lineStyle: null,
    order: index,
  }));
  const markTypes = TEMPLATE_TYPES.map((type, index) => ({
    id: mint("markTypes"),
    categoryId: categoryIds.get(type.category),
    code: type.code,
    name: type.name,
    // Вид типа: точечных в шаблоне большинство, линейные и комментарий
    // названы поимённо в самом списке. Переключается строкой в справочнике.
    kind: MARK_KINDS.includes(type.kind) ? type.kind : "point",
    shape: type.shape || null,
    // Начертание своё только там, где оно разводит линейные типы одной
    // категории; остальные берут категорийное — как форму берёт тип, который
    // в своей категории один такой.
    lineStyle: type.lineStyle || null,
    blockMode: "each",
    // Каналы: у выключателей столько, сколько клавиш, у остальных один.
    channels: type.channels || TYPE_CHANNELS_DEFAULT,
    // Имя изображения объекта — только там, где форма знака двусмысленна и по
    // ней не угадать (таск 135): ночник и выход канализации делят
    // `circle-drain`, осушитель и водорозетка — `drop-dot`. Остальные типы
    // поля не получают и берут изображение по форме: так же, как его возьмёт
    // объект, размеченный до этого таска.
    ...(type.view ? { view: type.view } : {}),
    // Умолчания размеров (G192): «для меток надо бы прописать дефолтные
    // размеры, которые уже можно будет править». Метка их наследует, пока не
    // задала своё, и развёртка рисует вещь этим размером.
    //
    // **Выступ от стены** (таск 139, G197) заполнен у всех типов справочника.
    // Числа взяты у того, что ставят в квартире, и держатся трёх правил:
    // механизм в подрозетнике выходит наружу рамкой — десять миллиметров
    // (розетки, выключатели, панели); настенный прибор выступает своим
    // корпусом — внутренний блок сплита и бризер по двести, бра сто двадцать,
    // колонка девяносто; потолочное и встроенное выступа от стены не имеет —
    // точечный светильник ноль, встраиваемый щит **минус тридцать**: он
    // утоплен в нишу, и это то же измерение в другую сторону, а не отдельное
    // свойство.
    ...(type.sizes ? { sizes: type.sizes } : {}),
    order: index,
  }));
  return { categories, markTypes, equipmentTypes: equipmentTypeTemplate() };
}

export function createProject(template) {
  const source = template && template.categories && template.markTypes ? clone(template) : defaultTemplate();
  const stamp = nowIso();
  const project = {
    // Версия, которой пишет эта сборка: сущности нового объекта пронумерованы
    // с рождения, и каждый вид своим счётчиком (ADR 030, ADR 038), а прежняя
    // сборка посчитала бы адреса аксессуаров по-своему. Та же версия выходит и
    // из `projectFormatVersion`.
    formatVersion: FORMAT_VERSION_KIND_IDS,
    // Номер объекту **не положен**: его `id` и `key` — ключи в хранилищах
    // браузера, общих для всех объектов, и два объекта с номером 1 затёрли бы
    // друг друга (G08.1). То же у `scheme.imageId`: это ключ подложки в общем
    // хранилище картинок.
    id: newStorageId(),
    // Постоянный ключ объекта: заводится здесь и не меняется никогда — ни при
    // загрузке файла, ни при копировании, ни при переименовании. По нему два
    // файла узнают друг в друге один проект. `id` для этого не годится: его
    // перевыдаёт приёмка файла (`autosave.adoptLoadedProject`), иначе двое
    // писали бы в один снимок, — и у участников одного проекта он разный.
    key: newStorageId(),
    name: (template && template.name) || strings.project.untitled,
    createdAt: stamp,
    updatedAt: stamp,
    categories: source.categories.map((category, index) => ({ ...category, order: index })),
    markTypes: source.markTypes.map((type, index) => ({
      shape: null,
      blockMode: "each",
      // Шаблон мог быть сохранён до того, как у типа появился вид: без
      // умолчания поле уехало бы в объект пустым. То же и с каналами.
      kind: "point",
      channels: TYPE_CHANNELS_DEFAULT,
      ...type,
      order: index,
    })),
    rooms: source.rooms ? clone(source.rooms) : [],
    schemes: [],
    marks: [],
    groups: [],
    // Контуры помещений на схемах: у одной комнаты на разных схемах свои
    // обводки или ни одной. Объект старого формата их не знает — читается
    // список везде через `outlinesOf`, поэтому пустого поля здесь достаточно.
    outlines: [],
    // Оборудование: справочник моделей объекта и размещённые единицы.
    // Объект старого формата их не знает — читают списки через `equipmentOf`
    // и `placementsOf`, поэтому пустых полей здесь достаточно.
    equipment: [],
    placements: [],
    // Справочник типов оборудования — часть шаблона, как категории и типы
    // меток. Шаблон, сохранённый до появления типов, их не несёт: новый объект
    // тогда получает встроенный стартовый набор, а не пустой справочник.
    equipmentTypes: (Array.isArray(source.equipmentTypes) && source.equipmentTypes.length > 0
      ? source.equipmentTypes
      : equipmentTypeTemplate()
    ).map((type, index) => ({ ...type, order: index })),
    // Принятые предупреждения — ответы «так и задумано». Ответ живёт в объекте
    // и уезжает вместе с файлом, а не в настройках браузера: файл открывают на
    // другой машине и вторым человеком. Список читают через
    // `acceptedProblems`, поэтому объект прежнего формата без него открывается
    // как раньше.
    accepted: [],
    counters: {},
    view: { ...DEFAULT_VIEW, ...(source.view || {}) },
  };
  // Всё, о чём справочник нового объекта мог бы предупредить, он принёс с
  // собой: человек этих знаков и цветов не выбирал, он только что нажал
  // «Создать объект». Поэтому ответ «так и задумано» даётся сразу — иначе
  // пустой объект встречал бы десятком жёлтых строк. Список принятых при этом
  // виден, и любую строку возвращают одним нажатием.
  //
  // Нумерация идёт **до** этого: ключ принятия складывается из идентификаторов
  // типов и категорий, и принять их под номерами шаблона значило бы записать в
  // объект ответы на вопросы о сущностях, которых в нём уже нет. Заодно у
  // нового объекта сразу стоят счётчики видов (`idCounterKey`): справочник
  // пришёл из шаблона со своей нумерацией, и в объекте она раздаётся заново.
  return acceptFromDictionary(idsMigrate(project).project, new Set());
}

// ——— поиск ———————————————————————————————————————————————————————————

// Граница слова — всё, что не буква и не цифра (пробел, дефис, точка, скобка):
// «12» обязано находить «L-12».
const QUERY_LETTER = /[0-9a-zа-яё]/;
// **И стык буквы с цифрой — тоже граница.** Без него правило «с начала слова»
// отнимало у поиска номер: обозначение метки — это код плюс номер («В1»,
// «ПОДСВЕТКА2»), и запрос «1» на настоящем объекте заказчика находил 206 меток
// до правки и **ноль** после (замер живого прогона таска 182). А ведь
// «найди четырнадцатую» — обычный вопрос, и цифра в обозначении начинает своё
// слово ровно так же, как цифра за дефисом в «L-12».
//
// Урок, ради которого правило и заведено, это не рушит: он про **буквы** —
// одна «в» поднимала весь свет, потому что стояла в середине слова. Буква
// после буквы серединой слова и осталась.
const QUERY_DIGIT = /[0-9]/;

/**
 * **Одно правило поиска по строке на всю сборку** (находка 7 разбора механик):
 * запрос ловится **с начала слова**, а не где попало в строке.
 *
 * Правило не украшение, и выучено оно дорого: одна буква «В» при поиске
 * серединой строки поднимала весь свет — «с-в-етильник», — а Enter отмечает
 * первую строку, и первой оказывалась не та. С начала слова «В» — это
 * выключатели, «свет» — светильники, «12» — «L-12» из комментария.
 *
 * До сведения правил было четыре на пять окон, и урок был применён в одном:
 * поиск в шапке, окно выбора типа, окно выбора модели оборудования и фильтр
 * списка меток искали серединой строки. Ранги при этом у окон **свои** и
 * сводить их не надо: у типа код сильнее названия, в поиске по объекту
 * обозначение сильнее помещения — это про дело, а не про расхождение.
 *
 * `haystack` и `needle` — уже приведённые к нижнему регистру.
 */
export function queryHit(haystack, needle) {
  if (!needle) return true;
  if (!haystack) return false;
  let at = haystack.indexOf(needle);
  while (at >= 0) {
    if (queryWordStart(haystack, at)) return true;
    at = haystack.indexOf(needle, at + 1);
  }
  return false;
}

// Начало слова: начало строки, знак-разделитель перед ним или стык буквы с
// цифрой.
function queryWordStart(haystack, at) {
  if (at === 0) return true;
  const before = haystack[at - 1];
  if (!QUERY_LETTER.test(before)) return true;
  return QUERY_DIGIT.test(before) !== QUERY_DIGIT.test(haystack[at]);
}

/** Запрос в приведённом виде: без краёв и без регистра. Пустой — «всё». */
export function queryNeedle(query) {
  return String(query == null ? "" : query).trim().toLowerCase();
}

/**
 * Подходит ли строка под запрос. Та же `queryHit`, но принимает строку и
 * запрос как они есть — так зовут из панелей.
 */
export function queryMatches(value, query) {
  return queryHit(String(value == null ? "" : value).toLowerCase(), queryNeedle(query));
}

export function findScheme(project, schemeId) {
  return project.schemes.find((scheme) => scheme.id === schemeId) || null;
}

/**
 * Тип по идентификатору — **единственная** дверь к типу во всей сборке, и
 * поэтому именно здесь живёт встроенный комментарий (G173). Всё, что спрашивает
 * тип у метки, — подпись, цвет, знак, вид, карточка, холст — получает его, не
 * зная, что в справочнике такой строки нет.
 */
export function findType(project, typeId) {
  if (typeId === COMMENT_TYPE_ID) return commentType(project);
  return project.markTypes.find((type) => type.id === typeId) || null;
}

export function findCategory(project, categoryId) {
  if (categoryId === COMMENT_CATEGORY_ID) return COMMENT_CATEGORY;
  return project.categories.find((category) => category.id === categoryId) || null;
}

export function findMark(project, markId) {
  return project.marks.find((mark) => mark.id === markId) || null;
}

// Одно правило «та же категория» на всю модель: имя без краёв и без учёта
// регистра. Правил тут должно быть ровно одно — «Датчики» и «датчики» обязаны
// значить одну строку и общей базе, и шаблону нового объекта. Разойдись они —
// в справочнике заводится двойник, и метки двух категорий с одним именем
// красятся в разные цвета.
export function categoryNameKey(name) {
  return String(name == null ? "" : name).trim().toLowerCase();
}

export function findCategoryByName(project, name) {
  const key = categoryNameKey(name);
  if (!project || !key || !Array.isArray(project.categories)) return null;
  return project.categories.find((category) => categoryNameKey(category.name) === key) || null;
}

export function findGroup(project, groupId) {
  return project.groups.find((group) => group.id === groupId) || null;
}

export function findOutline(project, outlineId) {
  return outlinesOf(project).find((outline) => outline.id === outlineId) || null;
}

export function findRoom(project, roomId) {
  return project.rooms.find((room) => room.id === roomId) || null;
}

// Первая метка с таким обозначением. Номер может повторяться намеренно
// (три светильника одной группы — Т1), и тогда это первая из них в порядке
// объекта; все повторы перечисляет `repeatedNumbers`.
export function markByCode(project, code, number) {
  return (
    project.marks.find((mark) => {
      const type = findType(project, mark.typeId);
      return type && type.code === code && mark.number === number;
    }) || null
  );
}

function requireScheme(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  if (!scheme) throw modelError("schemeNotFound");
  return scheme;
}

function requireType(project, typeId) {
  const type = findType(project, typeId);
  if (!type) throw modelError("typeNotFound");
  return type;
}

function requireMark(project, markId) {
  const mark = findMark(project, markId);
  if (!mark) throw modelError("markNotFound");
  return mark;
}

// ——— схемы ———————————————————————————————————————————————————————————

/**
 * Размер плана в пикселях, когда схема своих не знает.
 *
 * Знать их она обязана — точки лежат долями от размера плана (ADR 002), и
 * `width`/`height` поэтому обязательная часть данных. Но схема без подложки
 * заводится нулями, пока ей не нарисовали чертёж, и делить на ноль нельзя
 * никому: ни попаданию клика, ни выгрузке, ни шагу блока. Отсюда квадрат в
 * тысячу точек — условный план, на котором доли остаются долями.
 *
 * Число и обе функции живут **здесь**: до таска 173 та же тысяча стояла в
 * восьми местах пяти файлов (холст, выгрузка, панель выгрузки, отрисовка, шаг
 * блока), а каноническая пара функций была приватной в `render.js` — и поэтому
 * её переписывали заново вместо того, чтобы позвать. Модель — нижний слой:
 * позвать её может любой, а она не зовёт никого.
 *
 * **Запасной размер — обещание, а не правда**, и однажды оно становится
 * правдой: у схемы появляется свой размер. Всё, что было поставлено до этого,
 * переносит `resizeSchemePlan` — см. её абзац ниже (дефект D67).
 */
export const SCHEME_FALLBACK_PX = 1000;

export function schemeWidthPx(scheme) {
  return scheme && scheme.width > 0 ? scheme.width : SCHEME_FALLBACK_PX;
}

export function schemeHeightPx(scheme) {
  return scheme && scheme.height > 0 ? scheme.height : SCHEME_FALLBACK_PX;
}

/**
 * **У плана появился (или сменился) свой размер — и всё остаётся на своих
 * пикселях плана.** Дефект D67, найден исполнителем таска 217.
 *
 * Схема без подложки заводится нулями, и доля метки до этой минуты считалась
 * от запасного квадрата `SCHEME_FALLBACK_PX` — тысяча на тысячу. Первая стена
 * (или первая вещь) заводит схеме лист 4000 × 3000, и та же доля начинает
 * значить другое место: 0,56 была 560-м пикселем квадрата, а стала 2240-м
 * пикселем листа. Замер таска 217: три метки в 60–70 точках друг от друга
 * оказались в 2,4 м и 1,2 м, да ещё и с перекошенной пропорцией — лист 4:3
 * против квадрата 1:1.
 *
 * **Правило пересчёта одно: расстояние в пикселях плана не меняется.** План
 * растёт вокруг своей середины, и доля каждой точки пересчитывается так, чтобы
 * её отступ от середины в пикселях остался прежним:
 *
 *     доля′ = ½ + (доля − ½) · прежний размер / новый
 *
 * Отсюда и главное свойство: между любыми двумя точками было столько же
 * пикселей плана, сколько стало. Почему мерить надо в пикселях, а не в долях:
 * в пикселях плана задано всё остальное — размер знака, смещение подписи, шаг
 * блока, порог попадания по клику. Сохрани долю — метки остались бы на своих
 * долях, а подписи, знаки и блоки, вчетверо мельче плана, разъехались бы по
 * всему листу; сохрани пиксель — не меняется ни одно из этих чисел, и
 * пересчитывать их не приходится вовсе. Взаимная геометрия точек при этом
 * точная: каждая ось делится на свой множитель, и прямоугольник остаётся
 * прямоугольником, а не перекашивается 4:3.
 *
 * Почему вокруг середины, а не от угла: середина листа — это начало координат
 * чертежа (`WORKSHOP_ORIGIN_AT`), то есть то самое место, вокруг которого
 * человек в эту минуту рисует первые стены. От угла метки уехали бы за
 * пятнадцать метров от чертежа — формально «на своём пикселе», а по делу в
 * пустое поле.
 *
 * Пересчитывается **всё, что задано долями этого плана**: точки меток, точки
 * контуров помещений, направляющие (у горизонтальной доля — от высоты, у
 * вертикальной — от ширины), точки калибровки и привязка чертежа. Калибровку
 * это не портит: пиксельная длина отрезка и метры те же — значит и px/м тот
 * же. Пиксельные величины (смещения подписей) не трогаются ни одна — ровно
 * потому, что пиксель остался собой.
 *
 * Размер тот же — возвращается **тот же объект по ссылке**: ни шага истории,
 * ни `updatedAt` на пустом месте (G68).
 */
export function resizeSchemePlan(project, schemeId, { width, height } = {}) {
  const scheme = requireScheme(project, schemeId);
  const nextWidth = Math.round(Number(width));
  const nextHeight = Math.round(Number(height));
  if (!(nextWidth > 0) || !(nextHeight > 0)) throw modelError("planSizeInvalid");
  // Доли считались от того размера, который за схемой числился: у схемы без
  // своего — от запасного.
  const kx = schemeWidthPx(scheme) / nextWidth;
  const ky = schemeHeightPx(scheme) / nextHeight;
  if (kx === 1 && ky === 1) return { project, scheme, marks: 0, outlines: 0, changed: false };
  const keep = (value, k) => 0.5 + (Number(value) - 0.5) * k;
  const keepPoint = (point) => ({ x: clampFraction(keep(point.x, kx)), y: clampFraction(keep(point.y, ky)) });
  let next = updateScheme(project, schemeId, { width: nextWidth, height: nextHeight }).project;
  const marks = project.marks.filter((mark) => mark.schemeId === schemeId);
  for (const mark of marks) {
    next = updateMark(next, mark.id, { points: (mark.points || []).map(keepPoint) }).project;
  }
  const outlines = outlinesOf(project).filter((outline) => outline.schemeId === schemeId);
  for (const outline of outlines) {
    next = updateOutline(next, outline.id, { points: (outline.points || []).map(keepPoint) }).project;
  }
  // Направляющие едут через ту же дверь, что и у правки плана целиком
  // (`setSchemeGuides`, таск 222): у списка один хозяин, и второго места, где
  // он переписывается, быть не должно.
  const guides = schemeGuides(project, schemeId);
  if (guides.length > 0) {
    next = setSchemeGuides(
      next,
      schemeId,
      guides.map((guide) => ({ ...guide, at: keep(guide.at, guide.axis === "h" ? ky : kx) })),
    ).project;
  }
  const scale = planScaleOf(project, schemeId);
  if (scale) {
    next = setPlanScale(next, schemeId, { a: keepPoint(scale.a), b: keepPoint(scale.b), meters: scale.meters }).project;
  }
  const origin = planOriginOf(project, schemeId);
  if (origin) {
    // Якорь чертежа к краю плана **не** прижимается — причина у `setPlanOrigin`.
    next = setPlanOrigin(next, schemeId, {
      at: { x: keep(origin.at.x, kx), y: keep(origin.at.y, ky) },
      turn: origin.turn,
    }).project;
  }
  return {
    project: next,
    scheme: findScheme(next, schemeId),
    marks: marks.length,
    outlines: outlines.length,
    changed: true,
  };
}

export function addScheme(project, { name, imageId = null, width = 0, height = 0 } = {}) {
  const mint = idMint(project);
  const scheme = {
    id: mint.next("schemes"),
    name: String(name || "").trim() || strings.project.defaultSchemeName,
    imageId,
    width,
    height,
    order: project.schemes.length,
  };
  return {
    project: withProject(project, { schemes: [...project.schemes, scheme], counters: mint.counters }),
    scheme,
  };
}

export function updateScheme(project, schemeId, patch) {
  requireScheme(project, schemeId);
  const allowed = ["name", "imageId", "width", "height", "order"];
  const schemes = project.schemes.map((scheme) =>
    scheme.id === schemeId ? { ...scheme, ...pick(patch, allowed) } : scheme,
  );
  return { project: withProject(project, { schemes }), scheme: schemes.find((s) => s.id === schemeId) };
}

// Смена подложки: картинка другая, разметка та же. Доли меток и контуров не
// трогаются — при той же пропорции всё встаёт на свои места само, при другой
// разметка поедет, и спросить об этом обязан вызывающий, до правки.
// Пересчитывается только то, что задано в пикселях плана, — смещения подписей:
// на картинке вдвое крупнее прежние 12 px означали бы вдвое меньший отступ.
//
// **Калибровка масштаба снимается.** Доли указывают на то же место картинки,
// но картинка другая: новый файл — это другой чертёж, снятый неизвестно с
// какого кадра, и прежние «четыре метра между этими точками» на нём значат
// неизвестно что. Пересчитать это нечем — кадр нового файла не сравнить со
// старым ничем, кроме глаз, — а длина ленты из вранья уедет в закупку. Поэтому
// масштаб честно сбрасывается (`scaleDropped`), об этом говорят вслух, и схема
// возвращается в прежнее состояние «длин не показываем»; калибровка заново —
// два клика. Отмена шага возвращает и её.
export function replaceSchemeImage(project, schemeId, { imageId, width, height } = {}) {
  const scheme = requireScheme(project, schemeId);
  if (typeof imageId !== "string" || imageId === "") throw modelError("imageRequired");
  const nextWidth = Math.round(Number(width));
  const nextHeight = Math.round(Number(height));
  if (!(nextWidth > 0) || !(nextHeight > 0)) throw modelError("planSizeInvalid");
  const scaleX = scheme.width > 0 ? nextWidth / scheme.width : 1;
  const scaleY = scheme.height > 0 ? nextHeight / scheme.height : 1;
  const scaleOffset = (offset) =>
    offset ? { dx: roundOffset(offset.dx * scaleX), dy: roundOffset(offset.dy * scaleY) } : offset;
  const scaleDropped = Boolean(planScaleOf(project, schemeId));
  // **Привязка чертежа снимается вместе с масштабом, а сам чертёж цел.** Он в
  // миллиметрах и от картинки не зависит — ни одна стена не трогается. А вот
  // место, где лежало его начало координат, указывало на точку **прежней**
  // картинки: на новой там неизвестно что, да и пикселей на метр больше нет,
  // так что положить чертёж на подложку всё равно нечем. Оставь привязку —
  // после новой калибровки чертёж молча встал бы не туда; снять её честнее,
  // а привязать заново — два клика. Отмена шага возвращает и её.
  const originDropped = Boolean(planOriginOf(project, schemeId));
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    const { scale, origin, ...rest } = item;
    return { ...rest, imageId, width: nextWidth, height: nextHeight };
  });
  const marks = project.marks.map((mark) =>
    mark.schemeId === schemeId && mark.labelOffset ? { ...mark, labelOffset: scaleOffset(mark.labelOffset) } : mark,
  );
  const groups = project.groups.map((group) =>
    group.schemeId === schemeId && group.labelOffset
      ? { ...group, labelOffset: scaleOffset(group.labelOffset) }
      : group,
  );
  // Подпись комнаты держит своё смещение в тех же пикселях плана — и уезжает
  // вместе с ними.
  const outlines = outlinesOf(project).map((outline) =>
    outline.schemeId === schemeId && outline.labelOffset
      ? { ...outline, labelOffset: scaleOffset(outline.labelOffset) }
      : outline,
  );
  return {
    project: withProject(project, { schemes, marks, groups, outlines }),
    scheme: schemes.find((item) => item.id === schemeId),
    scaleDropped,
    originDropped,
  };
}

function roundOffset(value) {
  return Math.round(Number(value) * 100) / 100;
}

// ——— этаж схемы ———————————————————————————————————————————————————————
//
// Таск 149 (G205). Решение заказчика: «У схем можно задавать этаж, а при
// подходе к любой лестнице спрашивать нужный этаж».
//
// Схема и так была этажом по смыслу — высота стен живёт у неё именно потому,
// что «у подвала, первого этажа и мансарды высота разная». Номер делает это
// числом: по нему объёмный режим знает, куда ведёт лестница, и ничего больше.
// Ни нумерация меток, ни таблицы, ни выгрузки этажа не знают и знать не
// должны — иначе одно необязательное поле расползлось бы по всей сборке.
//
// **Поле необязательное, и это главное** (G68). У объекта, которому этажей не
// задавали, в схеме нет и ключа `floor`: пустое значение ключ **удаляет**, а не
// кладёт в него `null`. Поэтому прежний объект открывается и выгружается байт в
// байт тем же файлом — ровно как с `wallHeightMm`, по образцу которого это и
// сделано.
//
// Целое со знаком: подвал — минус первый, цоколь — нулевой. Дробных этажей не
// бывает; «полтора» на середине марша — это площадка, а не этаж.
export const SCHEME_FLOOR_MIN = -50;
export const SCHEME_FLOOR_MAX = 300;

/** Этаж схемы или `null`, если его не задавали. */
export function schemeFloorOf(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  return scheme && typeof scheme.floor === "number" ? scheme.floor : null;
}

// Пусто — «не задано». Запятую принимаем как десятичную точку, чтобы «1,0»
// отвергалось по той же причине, что «1.5», а не разбиралось в единицу молча.
function schemeFloorValue(value) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
  const number = Number(String(value).trim().replace(",", "."));
  if (!Number.isFinite(number) || !Number.isInteger(number)) throw modelError("schemeFloorInvalid");
  if (number < SCHEME_FLOOR_MIN || number > SCHEME_FLOOR_MAX) {
    throw modelError("schemeFloorRange", { min: SCHEME_FLOOR_MIN, max: SCHEME_FLOOR_MAX });
  }
  return number;
}

/**
 * Задать или снять этаж схемы. `changed: false` — ничего не поменялось, и шага
 * истории на это не нужно (тот же договор, что у `setSchemeWallHeight`).
 */
export function setSchemeFloor(project, schemeId, value) {
  const scheme = requireScheme(project, schemeId);
  const floor = schemeFloorValue(value);
  if (floor === null && !Object.prototype.hasOwnProperty.call(scheme, "floor")) {
    return { project, scheme, changed: false };
  }
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    if (floor === null) {
      const { floor: dropped, ...rest } = item;
      return rest;
    }
    return { ...item, floor };
  });
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), changed: true };
}

// ——— точка привязки схемы ————————————————————————————————————————————
//
// Таск 205 (G309). Слова заказчика: «надо синхронизировать схемы для наложения
// одной на другую. Можно точку привязки указать например. Кстати лестница как
// раз таки может стать такой. Указываем в 1 месте лестницу и над ней выход с
// лестницы».
//
// **Что это за точка.** Место, которое на всех планах дома одно и то же. У
// каждой схемы свои оси: план первого этажа чертили от одного угла, план
// второго — от другого, и ноль у них в разных местах дома. Сложи их по нулям —
// этажи разъедутся на метры. Привязка отвечает на единственный вопрос: «где в
// этой схеме та точка, которая у всех этажей общая».
//
// **Миллиметры чертежа, а не доли плана** — хотя у меток ровно наоборот
// (ADR 002). Доводы:
//
//   — совмещают **чертежи**, и считается это вычитанием из координат стен:
//     доля потребовала бы калибровки и привязки к подложке на каждый чих, а
//     без подложки её вообще нет;
//   — миллиметры к картинке не привязаны (ADR 008): поворот, обрезка и замена
//     подложки чертежа не трогают, и привязку, выраженную в них, тоже —
//     пересчитывать нечего;
//   — лестница, из которой точку и берут, стоит на чертеже в миллиметрах.
//
// **Поле необязательное** (G68): у схемы без привязки нет и ключа `anchor`, и
// этажи совмещаются по началу координат чертежа — ровно как до таска. Пустое
// значение ключ **удаляет**, по образцу `floor` и `wallHeightMm`.
//
// Точку **ставит человек**, а лестница — дверь, через которую она ставится в
// один щелчок (`schemeAnchorCandidates`). Считать её из лестницы на лету нельзя
// по двум причинам сразу: лестниц на плане бывает несколько (и тогда это
// догадка, а догадку по G68 показывают, а не применяют), а сдвинутая лестница
// молча увезла бы целый этаж — человек не связал бы причину со следствием.

/**
 * **Марши лестничной клетки** — четыре вида одной вещи (таск 216, G322).
 *
 * Слова заказчика: «Лестные Прямая, Г-Образная, П-образная, спиральная». До
 * таска марш был один (`stairs`, он же прямой), и его ключ стоял словом сразу
 * в двух местах — у перехода по этажам (таск 149) и у точки привязки (таск
 * 205). Заведи я три новых ключа мимо этого списка — и Г-образная лестница
 * **выглядела бы лестницей, но не работала как лестница**: ни перехода, ни
 * привязки.
 *
 * Поэтому список один на сборку и лежит здесь, рядом с привязкой: завести вид
 * лестницы — дописать сюда ключ, и больше никуда. `stairs` остался первым и
 * прежним — это прямой марш, его ключом размечены чужие чертежи, и у него
 * сменилось только имя в словаре (G68).
 */
export const SCHEME_STAIR_OBJECT_KEYS = ["stairs", "stairsL", "stairsU", "stairsSpiral"];

/**
 * **Выход с лестницы** — парная маршу вещь (таск 204): на нижнем этаже марш, на
 * верхнем над ним выход. Вид у него один на все четыре марша: каким бы маршем
 * ни поднимались, выходят в один и тот же проём в плите.
 */
export const SCHEME_STAIR_EXIT_KEY = "stairsExit";

/**
 * **Лифт** (таск 224, G336) — третья вещь лестничной клетки, и устроена она
 * иначе, чем лестница. Решение и довод:
 *
 *   **Лифт переводит по этажам — значит он вещь клетки, а не картинка.**
 *   Нарисовать его и не дать им подняться значило бы соврать глазами: человек
 *   видит в объёме лифт и подходит к нему ровно за тем же, за чем к лестнице.
 *   Окно у перехода при этом **одно на всех** (G316, слова заказчика: «сделай
 *   что бы она одна была»): ключ лифта просто стоит в том же списке, и
 *   `volumeStairs` с `schemeAnchorCandidates` узнают его сами, без второго
 *   механизма и без второго окна.
 *
 *   **Но пары у него нет, и ключ поэтому один.** У лестницы два конца и они
 *   разные: внизу марш, наверху проём с выходом, и нарисованы они по-разному.
 *   Лифт на каждом этаже **один и тот же**: та же шахта, та же дверь, то же
 *   пятно плана. Заводить ему «шахту» и «выход из шахты» значило бы раздваивать
 *   вещь, которой в доме одна.
 *
 *   Следствие для прибытия: **уехал лифтом — приехал в лифт** (см.
 *   `schemeStairArrivalKeys`). Это и есть вся разница с лестницей, и она
 *   выражена одним правилом, а не вторым путём.
 *
 * Пятно шахты к тому же — лучшая точка привязки, какая есть у дома: оно
 * совпадает на всех этажах по самому устройству лифта.
 */
export const SCHEME_LIFT_KEY = "lift";

/**
 * Вещи чертежа, из которых берётся точка привязки, — марши лестницы, парный им
 * выход (таск 204; четыре марша — таск 216) и лифт (таск 224).
 *
 * Порядок — порядок показа в окне: сперва марши порядком каталога, выход за
 * ними, лифт последним. **Слово здесь обязано совпадать с ключом каталога** —
 * другого места, где лестничную клетку знают по ключу, ни у привязки, ни у
 * перехода по этажам нет.
 */
export const SCHEME_ANCHOR_OBJECT_KEYS = [...SCHEME_STAIR_OBJECT_KEYS, SCHEME_STAIR_EXIT_KEY, SCHEME_LIFT_KEY];

/**
 * **Во что приходят, уйдя отсюда** — ключи вещей лестничной клетки, которые
 * годятся местом прибытия на другом этаже (дефект D58, лифт — таск 224).
 *
 * Правило одно на все три породы, и читается оно вслух:
 *
 *   - ушли **маршем** — приходят в **выход**: поднялись по лестнице и вышли из
 *     проёма наверху;
 *   - ушли **выходом** — приходят в **марш**: спустились в тот проём и сошли с
 *     лестницы внизу;
 *   - ушли **лифтом** — приходят в **лифт**: шахта на том этаже та же самая.
 *
 * Пусто на том этаже — зовущий берёт, что нарисовано (`volumeStairLanding`):
 * другого места, где клетка выходит на этаж, всё равно нет.
 */
export function schemeStairArrivalKeys(fromKey) {
  if (fromKey === SCHEME_LIFT_KEY) return [SCHEME_LIFT_KEY];
  if (fromKey === SCHEME_STAIR_EXIT_KEY) return [...SCHEME_STAIR_OBJECT_KEYS];
  return [SCHEME_STAIR_EXIT_KEY];
}

/** Точка привязки схемы в миллиметрах чертежа или `null`, если её не задавали. */
export function schemeAnchorOf(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  const raw = scheme && scheme.anchor;
  if (!raw || typeof raw !== "object") return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: Math.round(x), y: Math.round(y) };
}

// Пусто — «не задано». Половина — ошибка: одна координата точки не задаёт, а
// молча дополнить её нулём значило бы привязать этаж к началу координат.
function schemeAnchorValue(value) {
  const blank = (item) =>
    item === null || item === undefined || (typeof item === "string" && item.trim() === "");
  if (blank(value)) return null;
  if (typeof value !== "object") throw modelError("schemeAnchorInvalid");
  if (blank(value.x) && blank(value.y)) return null;
  if (blank(value.x) || blank(value.y)) throw modelError("schemeAnchorHalf");
  return { x: drawingMmValue(value.x), y: drawingMmValue(value.y) };
}

/**
 * Задать или снять точку привязки. `changed: false` — ничего не поменялось, и
 * шага истории на это не нужно (тот же договор, что у `setSchemeFloor`).
 */
export function setSchemeAnchor(project, schemeId, value) {
  const scheme = requireScheme(project, schemeId);
  const anchor = schemeAnchorValue(value);
  const had = schemeAnchorOf(project, schemeId);
  if (anchor === null && !Object.prototype.hasOwnProperty.call(scheme, "anchor")) {
    return { project, scheme, changed: false };
  }
  if (anchor && had && had.x === anchor.x && had.y === anchor.y) {
    return { project, scheme, changed: false };
  }
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    if (anchor === null) {
      const { anchor: dropped, ...rest } = item;
      return rest;
    }
    return { ...item, anchor };
  });
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), changed: true };
}

/**
 * **Где начало координат этой схемы в общем плане дома** — единственный шов
 * совмещения этажей (таск 205, G309; стопку этажей складывает таск 202).
 *
 * Общий план — те же миллиметры, в которых начерчена каждая схема, только ноль
 * у них один на дом: он поставлен в точку привязки. Значит начало координат
 * схемы, у которой привязка стоит в `a`, лежит в общем плане в `−a`, а разница
 * начал двух схем есть разница их привязок со знаком минус. Точка `p` схемы
 * едет в общий план как `p − a`, и привязки всех этажей сходятся в одну точку —
 * ровно то, о чём просил заказчик.
 *
 * **Нет привязки — ноль**, то есть схема стоит началом координат, как стояла
 * до таска. Это и есть миграция старых объектов (G68): у них привязки нет ни у
 * одной схемы, разницы нулевые, и стопка складывается по нулям — так же, как
 * складывалась бы без этого таска вовсе. Смешанный случай определён тем же
 * правилом: у кого привязка есть — встаёт по ней, у кого нет — по своему нулю,
 * и половинчатую привязку называет вслух `validate` (`schemeAnchorMissing`).
 *
 * **Поворота здесь нет, и это решение.** Одна точка даёт только сдвиг; угол
 * между осями двух схем она не выражает и выразить не может — для него нужна
 * вторая точка или само число градусов. Поворот не делается потому, что
 * механизм для него уже есть, и не здесь: кривой скан выпрямляют четвертями
 * оборота у самой подложки (`imagePrep`), а `scheme.origin.turn` поворачивает
 * вместе с ней и чертёж. Инженер выпрямляет план **до** того, как обводить по
 * нему стены, — иначе у него и стены пойдут вкось, и это он увидит сразу, без
 * всяких этажей. Произвольный угол между двумя этажами одного дома означал бы,
 * что один из планов обведён вкось: второй угол привязки такую ошибку не
 * исправил бы, а спрятал. Если поворот понадобится — он придёт **вторым
 * необязательным ключом** рядом с `x` и `y` (привязка хранится объектом
 * нарочно), и ни формат, ни этот шов менять не придётся.
 *
 * **Масштаб сводить не надо, и это проверено.** Чертёж у всех схем в целых
 * миллиметрах (ADR 008), своего масштаба у него нет вовсе. Калибровка
 * (px/метр) принадлежит **подложке** и живёт у каждой схемы своя, но в общий
 * план она не попадает: метки переводятся в те же миллиметры мостом
 * `planFractionToMm` ещё до того, как их увидит объём.
 */
export function schemeAnchorOriginMm(project, schemeId) {
  const anchor = schemeAnchorOf(project, schemeId);
  if (!anchor) return { x: 0, y: 0 };
  return { x: -anchor.x, y: -anchor.y };
}

/**
 * Откуда предложить точку: лестницы и выходы с лестницы, стоящие на чертеже
 * этой схемы. Порядок — `SCHEME_ANCHOR_OBJECT_KEYS`, внутри ключа — порядок
 * вещей на схеме.
 *
 * Точка вещи — **середина её габарита**, а не `atMm`: у ломаной (лестницу
 * обводят и контуром) `atMm` нет вовсе, а у прямоугольника середина габарита и
 * есть `atMm`, так что одно правило покрывает обе породы. Углы спрашиваются у
 * `schemeObjectCorners` — своей геометрии вещи здесь не считается.
 *
 * Прежние вещи попадают сюда наравне с каталожными: ключ им даёт
 * `schemeObjectKeyOf` по имени вида, и «Лестница на 2 этаж» из объекта,
 * размеченного до каталога, узнаётся как лестница (G68).
 */
export function schemeAnchorCandidates(project, schemeId) {
  const found = [];
  for (const key of SCHEME_ANCHOR_OBJECT_KEYS) {
    for (const object of schemeObjectsOnScheme(project, schemeId)) {
      if (schemeObjectKeyOf(project, object) !== key) continue;
      const corners = schemeObjectCorners(object);
      if (corners.length === 0) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const point of corners) {
        minX = Math.min(minX, point.x);
        minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x);
        maxY = Math.max(maxY, point.y);
      }
      found.push({
        objectId: object.id,
        key,
        name: schemeObjectNameOf(project, object),
        atMm: { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) },
      });
    }
  }
  return found;
}

// Какие картинки объекту нужны: по этому списку хранилище понимает, что в нём
// осталось от прежних подложек и больше никому не принадлежит.
export function usedImageIds(project) {
  const ids = new Set();
  for (const scheme of (project && project.schemes) || []) {
    if (scheme.imageId) ids.add(scheme.imageId);
  }
  return ids;
}

export function deleteScheme(project, schemeId) {
  requireScheme(project, schemeId);
  const removed = new Set(project.marks.filter((mark) => mark.schemeId === schemeId).map((mark) => mark.id));
  // Чертёж принадлежит схеме так же, как метки и контуры: стены уходят вместе
  // с ней, проёмы — вместе со стенами, а метки чужих схем теряют привязку к
  // ушедшим стенам.
  const goneWalls = new Set(wallsOnScheme(project, schemeId).map((wall) => wall.id));
  const marks = dropControls(
    project.marks
      .filter((mark) => mark.schemeId !== schemeId)
      .map((mark) => (goneWalls.has(mark.wallId) ? markWithoutWall(mark) : mark)),
    removed,
  );
  const groups = project.groups.filter((group) => group.schemeId !== schemeId);
  // Контуры помещений живут на схеме — вместе с ней и уходят.
  const outlines = outlinesOf(project).filter((outline) => outline.schemeId !== schemeId);
  const schemes = project.schemes
    .filter((scheme) => scheme.id !== schemeId)
    .map((scheme, index) => ({ ...scheme, order: index }));
  const placements = dropPlacements(project, removed);
  // Привязки логики меток схемы уходят вместе с метками (таск 01 сценариев);
  // ссылки сценариев на них остаются и показываются «устройство удалено».
  const patch = { schemes, marks, groups, outlines, placements, ...dropLogicBindings(project, removed) };
  // Списки чертежа попадают в патч только у того объекта, у которого они уже
  // есть: иначе удаление схемы дописало бы старому объекту три пустых списка
  // на пустом месте (G68).
  if (Array.isArray(project.walls)) patch.walls = project.walls.filter((wall) => wall.schemeId !== schemeId);
  if (Array.isArray(project.openings)) {
    patch.openings = project.openings.filter((opening) => !goneWalls.has(opening.wallId));
  }
  if (Array.isArray(project.schemeObjects)) {
    patch.schemeObjects = project.schemeObjects.filter((object) => object.schemeId !== schemeId);
  }
  return { project: withProject(project, patch) };
}

// Единственный порядок справочника: категории по своему order, типы внутри —
// по своему. Им пользуются и окно выбора типа, и легенда в выгрузке, и таблицы:
// разойдись они — на бумаге окажется не тот порядок, что на экране.
export function typesInOrder(project) {
  if (!project) return [];
  return project.categories
    .map((category, index) => ({ category, order: category.order == null ? index : category.order }))
    .sort((a, b) => a.order - b.order)
    .map(({ category }) => ({
      category,
      types: project.markTypes
        .filter((type) => type.categoryId === category.id)
        .map((type, index) => ({ type, order: type.order == null ? index : type.order }))
        .sort((a, b) => a.order - b.order)
        .map((item) => item.type),
    }))
    .filter((group) => group.types.length > 0);
}

// Поиск типа по строке из окна «Тип метки»: по коду и по названию с начала
// слова, без учёта регистра (`queryHit` — одно правило на всю сборку). Точное
// совпадение кода идёт первым — и в своей категории, и среди категорий: «Р» —
// это Розетка, а не «Подсветка кровати», где та же буква стоит в середине
// названия. Порядок всего остального — порядок справочника, своей сортировки
// здесь нет. Пустой запрос отдаёт справочник целиком.
//
// По названию искалось серединой строки (находка 7): «в» поднимало весь свет,
// и Enter отмечал не ту строку. Код искался с начала строки, а теперь — с
// начала слова: у кода вроде «L-12» запрос «12» наконец находит его сам.
function typeMatchesQuery(type, needle) {
  if (!needle) return true;
  return queryHit(type.code.toLowerCase(), needle) || queryHit(type.name.toLowerCase(), needle);
}

// Сила совпадения. Точным считается не только код, но и название целиком:
// «Светильник» — это тип «С», а не «Точечный светильник», где запрос сидит
// в середине. Код сильнее названия: его вводят, чтобы попасть в тип одним
// словом. Ниже — совпадение с начала названия, ещё ниже — в середине;
// внутри одной силы порядок остаётся порядком справочника.
function typeExactRank(type, needle) {
  if (!type || !needle) return 0;
  const code = type.code.toLowerCase();
  const name = type.name.toLowerCase();
  if (code === needle) return 3;
  if (name === needle) return 2;
  if (code.startsWith(needle) || name.startsWith(needle)) return 1;
  return 0;
}

// Тип, у которого код или название совпадают с запросом целиком. Нужен окну
// выбора: пока такой тип есть, заводить второй с тем же названием незачем —
// на этом проверяющий и поставил две метки не того типа.
export function matchTypeExactly(project, query) {
  const needle = String(query == null ? "" : query).trim().toLowerCase();
  if (!needle || !project) return null;
  return (
    (project.markTypes || []).find(
      (type) => type.code.toLowerCase() === needle || type.name.toLowerCase() === needle,
    ) || null
  );
}

export function searchTypes(project, query) {
  const needle = String(query == null ? "" : query).trim().toLowerCase();
  const groups = typesInOrder(project)
    .map(({ category, types }) => ({
      category,
      types: types
        .filter((type) => typeMatchesQuery(type, needle))
        .sort((a, b) => typeExactRank(b, needle) - typeExactRank(a, needle)),
    }))
    .filter((group) => group.types.length > 0);
  return groups.sort((a, b) => typeExactRank(b.types[0], needle) - typeExactRank(a.types[0], needle));
}

// Порядок помещений — порядок появления: их заводят по ходу разметки, и этот
// порядок пользователю знаком. Живёт рядом со schemesInOrder и typesInOrder:
// порядок сущностей объекта — правило объекта, а не панели.
export function roomsInOrder(project) {
  return project && Array.isArray(project.rooms) ? [...project.rooms] : [];
}

// Порядок схем объекта — одно правило на всех: нумерация, панели и выгрузки
// обходят схемы одинаково.
export function schemesInOrder(project) {
  return project.schemes
    .map((scheme, index) => ({ scheme, index }))
    .sort((a, b) => {
      const orderA = a.scheme.order ?? a.index;
      const orderB = b.scheme.order ?? b.index;
      return orderA === orderB ? a.index - b.index : orderA - orderB;
    })
    .map((item) => item.scheme);
}

function pick(source, allowed) {
  const result = {};
  if (!source) return result;
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(source, key)) result[key] = clone(source[key]);
  }
  return result;
}

// ——— метки ———————————————————————————————————————————————————————————

/**
 * Точки метки или контура: числа и **доли плана**, то есть 0…1 (дефект D73).
 *
 * Зажим стоит здесь, в единственном месте, через которое точки попадают в
 * объект: `addMark`, `updateMark` и всё, что ходит через них, — перенос
 * вершины, вставка, продолжение линии, вставка копии, контур помещения.
 *
 * **Почему зажимать, а не отказывать в клике за планом.** Доля вне 0…1 — не
 * доля ни от чего: её одинаково не ждут ни попадание по клику, ни выгрузка, ни
 * объём, ни мост в миллиметры. Главное — такая метка **не печатается**: лист
 * ГОСТ, PNG и архив рисуют прямоугольник плана, и метка остаётся в таблице, в
 * CSV и в нумерации, а на бумаге её нет. Это и есть тихая потеря работы.
 * Отказать в клике было бы честно на схеме с подложкой, где край плана видно,
 * и нечестно на схеме без неё: там не нарисовано ничего, край запасного
 * квадрата невидим, и поле молча отказывало бы в клике по пустому месту.
 * Поэтому метка встаёт у края — там, где её видно и откуда её можно утащить
 * рукой, — а о том, что её прижало, сказано словом (`markPinned`).
 *
 * **Чужую метку, уже лежащую за планом, это не двигает** (G68): зажим стоит на
 * входе, а не проходом по объекту. Открытый файл прежней разметки остаётся
 * байт в байт тем же, пока человек сам не возьмёт метку рукой.
 */
function normalizePoints(points) {
  if (!Array.isArray(points) || points.length === 0) throw modelError("noPoints");
  return points.map((point) => ({ x: clampFraction(Number(point.x)), y: clampFraction(Number(point.y)) }));
}

/** Была ли точка за планом до зажима — об этом говорят вслух. */
function pointOutsidePlan(point) {
  const x = Number(point && point.x);
  const y = Number(point && point.y);
  return !(x >= 0 && x <= 1) || !(y >= 0 && y <= 1);
}

function pointsOutsidePlan(points) {
  return Array.isArray(points) && points.some(pointOutsidePlan);
}

// Самый большой номер, выданный меткам этого кода типа.
function highestNumber(project, code) {
  let top = 0;
  for (const mark of project.marks) {
    const type = findType(project, mark.typeId);
    if (type && type.code === code && mark.number > top) top = mark.number;
  }
  return top;
}

// Следующий свободный номер типа. Счётчик ведёт нумерацию и только растёт, но
// выше него может оказаться номер, поставленный вручную, или счётчик, потерянный
// при переносе объекта, — поэтому на занятые номера смотрим тоже: новая метка
// получает свободный номер, а не молчаливый дубль.
function nextNumber(project, counters, code) {
  return Math.max(counters[code] || 0, highestNumber(project, code)) + 1;
}

function makeMark({ id, schemeId, typeId, kind, points, number, groupId = null }) {
  // Указатель есть только у комментария, и поле заводится только ему: розетке
  // `pointer` ничего не значил бы, а в файле проекта лежал бы у каждой метки.
  const comment = kind === MARK_KIND_COMMENT ? { pointer: false } : null;
  return {
    // Номер метки как сущности приходит доводом: одна правка ставит блок из
    // трёх меток, и касса объекта обязана двинуться на три, а не трижды.
    id,
    schemeId,
    typeId,
    number,
    kind,
    points,
    closed: false,
    groupId,
    labelOffset: null,
    roomId: null,
    // Помещение проставляет автоматика по контуру, пока пользователь не вписал
    // его руками: после этого метка принадлежит ему, а не сервису.
    roomManual: false,
    location: "",
    original: "",
    // Размеры в миллиметрах (`MARK_DIMENSION_UNIT`): все три необязательные,
    // `null` — «не задано». У метки из старого объекта этих полей нет вовсе,
    // и читать их надо только через `markDimensions`.
    length: null,
    width: null,
    heightAboveFloor: null,
    // Чем управляет: ссылки на другие метки объекта. Именно ссылки, а не текст, —
    // смена типа и уплотнение номеров переписывают обозначения, а связь должна
    // это пережить.
    controls: [],
    ...comment,
  };
}

// Линия короче двух вершин не линия: одно правило и для постановки, и для
// правки вершин.
export const MARK_LINE_MIN_POINTS = 2;

function routingInstantiatePresets(project, marks) {
  const nodes = marks.flatMap(mark => {
    if (mark.kind === "comment") return [];
    const rows = project.markTypes.find(type => type.id === mark.typeId)?.routingPreset?.connections;
    if (!Array.isArray(rows)) return [];
    return rows.filter(row => routingPresetRowValid(row, typeChannels(project, mark.typeId))).map(row => ({
      label: row.label,
      kind: "port",
      schemeId: mark.schemeId,
      position: null,
      host: { markId: mark.id, binding: "point" },
      ports: [],
      data: { connectionDraft: true, connection: row },
    }));
  });
  return nodes.length ? applyRoutingPatch(project, { put: { routingNodes: nodes } }).project : project;
}

export function addMark(project, { schemeId, typeId, kind = "point", points, blockMode } = {}) {
  requireScheme(project, schemeId);
  const type = requireType(project, typeId);
  if (!MARK_KINDS.includes(kind)) throw modelError("unknownKind");
  const vertices = normalizePoints(points);
  if (kind === "line" && vertices.length < MARK_LINE_MIN_POINTS) throw modelError("shortLine");
  // Комментарий — одна плашка в одном месте: вторая точка у него значила бы
  // блок из плашек, а блока у комментария нет (см. `addToGroup`).
  if (kind === MARK_KIND_COMMENT && vertices.length !== 1) throw modelError("commentOnePoint");

  const mode = blockMode || type.blockMode || "each";
  if (!BLOCK_MODES.includes(mode)) throw modelError("unknownBlockMode");

  // Касса одна на правку: в `counters` лежат и номера меток по коду типа, и
  // номер сущности. Две метки одной правки обязаны получить два разных номера,
  // а счётчик обязан доехать до объекта один раз.
  const mint = idMint(project);
  const counters = mint.counters;
  const created = [];

  if (kind === "point" && vertices.length > 1 && mode === "each") {
    for (const point of vertices) {
      const number = nextNumber(project, counters, type.code);
      counters[type.code] = number;
      created.push(makeMark({ id: mint.next("marks"), schemeId, typeId, kind, points: [point], number }));
    }
  } else {
    const number = nextNumber(project, counters, type.code);
    counters[type.code] = number;
    created.push(makeMark({ id: mint.next("marks"), schemeId, typeId, kind, points: vertices, number }));
  }

  let groups = project.groups;
  let group = null;
  if (created.length > 1) {
    group = {
      id: mint.next("groups"),
      schemeId,
      markIds: created.map((mark) => mark.id),
      labelOffset: null,
    };
    for (const mark of created) mark.groupId = group.id;
    groups = [...groups, group];
  }

  const next = routingInstantiatePresets(withProject(project, { marks: [...project.marks, ...created], groups, counters }), created);
  // `pinned` — метку поставили за планом, и её прижало к краю (дефект D73).
  // Сказать об этом обязан вызывающий: молча метка встала бы не туда, куда
  // щёлкнули, и человек списал бы это на дрожь руки.
  return { project: next, mark: created[0], marks: created, group, pinned: pointsOutsidePlan(points) };
}

// ——— обозначения —————————————————————————————————————————————————————

/**
 * Обозначение **метки**: код типа и номер («Р1»). Нет такой метки — пустая
 * строка.
 *
 * До таска 251 эта дверь принимала и метку, и блок: номер был уникален по всем
 * видам, и «найдём метку, а не нашли — поищем группу» было ответом, а не
 * догадкой. Со своим счётчиком у каждого вида (ADR 038) метка 1 и группа 1
 * живут в объекте одновременно, и такой поиск отвечал бы обозначением метки на
 * вопрос о блоке: подпись блока «В1–3» превращалась в «В1». Поэтому дверей две,
 * и вид называет вызывающий — `blockLabelOf` для блока.
 */
export function labelOf(project, markId) {
  const mark = findMark(project, markId);
  return mark ? markLabel(project, mark) : "";
}

/** Обозначение **блока** по номеру его группы: «В1–3», «В1, Р1». */
export function blockLabelOf(project, groupId) {
  const group = findGroup(project, groupId);
  return group ? blockLabel(project, group.markIds) : "";
}

function markLabel(project, mark) {
  const type = findType(project, mark.typeId);
  return (type ? type.code : "?") + mark.number;
}

/**
 * Перечень обозначений без повторов: `[{label, count}]` в порядке первого
 * появления.
 *
 * Повтор номера — приём заказчика: группа светильников под одним номером это
 * несколько меток «Т3». В перечне связей они превращались в «Т3, Т3, Т3, ППл1,
 * ППл1, ППл2, ППл1…» — строка уезжала за край панели. Его слова: «если метки
 * с одинаковым номером, то в интерфейсе указывай только 1 раз».
 *
 * Число повторов возвращается вместе с именем, а не выбрасывается: связей
 * больше, чем имён, и сказать об этом больше нечем. Как его показать, решает
 * панель — модель словами не распоряжается.
 *
 * Тем же правилом живёт подпись блока (`blockLabelParts`): одинаковые
 * обозначения в ней тоже названы один раз.
 */
export function labelCounts(labels) {
  const known = new Map();
  const order = [];
  for (const label of Array.isArray(labels) ? labels : []) {
    if (!label) continue;
    const seen = known.get(label);
    if (seen) {
      seen.count += 1;
      continue;
    }
    const entry = { label, count: 1 };
    known.set(label, entry);
    order.push(entry);
  }
  return order;
}

// Порядок меток внутри блока — один на всё приложение: сперва порядок типа
// в справочнике (тот же typesInOrder, что у легенды и таблиц), потом номер.
// По нему собирается подпись и по нему же берут ведущую метку блока — ту,
// с которой подпись начинается. В смешанном блоке это не обязательно та,
// которую поставили первой.
export function blockMembers(project, markIds) {
  const order = new Map();
  let index = 0;
  for (const { types } of typesInOrder(project)) for (const type of types) order.set(type.id, index++);
  const rank = (mark) => (order.has(mark.typeId) ? order.get(mark.typeId) : Number.MAX_SAFE_INTEGER);
  return (markIds || [])
    .map((markId, position) => ({ mark: findMark(project, markId), position }))
    .filter((item) => item.mark)
    .sort((a, b) => {
      if (rank(a.mark) !== rank(b.mark)) return rank(a.mark) - rank(b.mark);
      if (a.mark.number !== b.mark.number) return a.mark.number - b.mark.number;
      return a.position - b.position;
    })
    .map((item) => item.mark);
}

// Разделитель кусков подписи блока. Объявлен отдельно, потому что теперь он
// ещё и **кусок без типа**: рисование красит его цветом соседа слева, и обе
// стороны должны говорить об одной и той же строке.
export const BLOCK_LABEL_SEPARATOR = ", ";

// Подпись блока: пара подряд идущих номеров одного типа склеивается слитно,
// три и больше сворачиваются в диапазон («Р8–10»), разнородные идут через
// запятую («В1, Р1» — выключатель и розетка в одной рамке).
// Список меток задаёт вызывающий: у группы это её метки, а на плане под
// фильтром — только видимые, иначе подпись обещает то, чего на листе нет.
export function blockLabel(project, markIds) {
  return blockLabelParts(project, markIds)
    .map((part) => part.text)
    .join("");
}

/**
 * Та же подпись блока, но кусками: `[{text, typeId}]`.
 *
 * Понадобилось оттого, что блок бывает **смешанным** — выключатель и розетка в
 * одной рамке (G22), — и подпись «В37, Р77Р78» красилась целиком цветом
 * первого типа. Слова заказчика: «если в группе метки разных типов, то цвет
 * группы целиком первого типа, а должны быть так же разным».
 *
 * Разделитель — отдельный кусок **без типа** (`typeId: null`): своего типа у
 * запятой нет, и решение, чем её красить, принимает рисование, а не модель.
 *
 * `blockLabel` склеивается **отсюда же**. Двух правил склейки быть не должно:
 * разойдись они — на плане и в таблице оказались бы разные подписи.
 */
export function blockLabelParts(project, markIds) {
  const runs = [];
  let previous = null;
  const named = new Set();
  for (const mark of blockMembers(project, markIds)) {
    const type = findType(project, mark.typeId);
    const code = type ? type.code : "?";
    const key = code + "\u0000" + mark.number;
    if (named.has(key)) continue;
    named.add(key);
    const sameRun = previous && previous.code === code && mark.number === previous.number + 1;
    if (sameRun) runs[runs.length - 1].numbers.push(mark.number);
    else runs.push({ code, numbers: [mark.number], typeId: mark.typeId });
    previous = { code, number: mark.number };
  }
  const parts = [];
  for (const run of runs) {
    if (parts.length > 0) parts.push({ text: BLOCK_LABEL_SEPARATOR, typeId: null });
    parts.push({ text: blockRunLabel(run), typeId: run.typeId });
  }
  return parts;
}

/**
 * Подряд идущие номера одного типа.
 *
 * Пара коротким кодом склеивается слитно («В1В2»), как на рукописном листе
 * заказчика. Всё остальное сворачивается в диапазон: три номера и больше
 * (`BLOCK_RANGE_MIN`, D29) или длинный код, которому слитная склейка даёт кашу
 * («ПОДСВЕТКА1–3»).
 *
 * Диапазон записывается полным кодом слева и **только номером** справа
 * («Р8–10», не «Р8–Р10»): код у диапазона один, и повторять его незачем —
 * запись та же, что у длинного кода, где она появилась раньше.
 * Свёртка — дело подписи, а не данных: у каждой метки остаётся своё
 * обозначение, по которому её находят поиск, таблицы и выгрузка.
 */
function blockRunLabel(run) {
  if (run.numbers.length === 1) return run.code + run.numbers[0];
  const glued = run.numbers.length < BLOCK_RANGE_MIN && [...run.code].length <= CODE_GLUE_MAX;
  if (glued) return run.numbers.map((number) => run.code + number).join("");
  return run.code + run.numbers[0] + "–" + run.numbers[run.numbers.length - 1];
}

// Хозяин новой точки в режиме «одна метка на блок» — метка того же типа:
// сама соседка, если тип совпал, иначе первая метка этого типа в блоке.
// Своей метки этого типа в блоке может и не быть — тогда её ставят первой.
function blockHost(project, mark, typeId) {
  if (mark.typeId === typeId) return mark;
  const group = findGroup(project, mark.groupId);
  if (!group) return null;
  for (const id of group.markIds) {
    const member = findMark(project, id);
    if (member && member.typeId === typeId && member.kind === "point") return member;
  }
  return null;
}

// Режим блока берётся у типа ставящейся метки, а не у соседней: в смешанном
// блоке выключатели могут идти «каждая своя», а розетки — «одна на блок».
// Исключение одно: метка, уже собранная как «одна на блок», растёт точками
// независимо от умолчания типа — её собственная форма важнее справочника.
function blockModeOf(mark, type) {
  if (mark.typeId === type.id && mark.kind === "point" && mark.points.length > 1) return "single";
  return type.blockMode || "each";
}

// Соседняя точка блока: сдвиг на шаг плана в долях от размера схемы.
// `options.typeId` — тип ставящейся метки (в одной рамке подрозетника рядом
// с выключателем стоит розетка); по умолчанию — тип соседней метки.
// Номер новая метка получает по счётчику своего типа.
// ——— «чем управляет» —————————————————————————————————————————————————
//
// **Канал — свойство связи.** Слова заказчика: «если выключатель одинарный, то
// он управляет своей нагрузкой и связь 1 к 1. а вот если двойной, то связи
// получаются к 2 нагрузкам сразу и фактически какой канал выключателя к какой
// нагрузке идёт — не понятно». Канал мог бы стоять у метки списком клавиш, но
// связей у метки много, а нагрузок у одной клавиши бывает шесть: канал живёт
// на самой связи и больше нигде.
//
// Поэтому запись в `mark.controls` бывает двух видов, и оба законны:
//
//   "id"                — канал не указан (так писали до появления каналов);
//   { id, channel: 2 }  — вторая клавиша, второй выход реле.
//
// **Старая запись читается как «канал не указан» и не переписывается.**
// Миграции значений здесь нет и быть не должно: объект заказчика обязан
// открыться ровно тем, чем закрывался, — те же дуги на плане, те же строки в
// таблице, ни одного вопроса при открытии. Поэтому и обратно: связь без канала
// пишется строкой, а не объектом с пустым полем.

// Номер канала, каким его можно прочитать. Верхнего предела при чтении нет
// нарочно: `TYPE_CHANNELS_MAX` ограничивает то, что кладут руками, а прочитать
// объект надо любой — иначе правка файла снаружи молча съела бы связь.
function channelValue(value) {
  return Number.isInteger(value) && value >= 1 ? value : null;
}

// Номер канала на запись: здесь предел уже есть.
function checkChannel(value) {
  const number = typeof value === "string" ? Number(value.trim()) : value;
  if (!Number.isInteger(number) || number < 1 || number > TYPE_CHANNELS_MAX) {
    throw modelError("channelInvalid", { max: TYPE_CHANNELS_MAX });
  }
  return number;
}

/**
 * Связи метки как есть: `[{id, channel}]`, где `channel` — число или `null`
 * («канал не указан»). Единственное место, где разбираются две формы записи;
 * всё остальное читает связь отсюда и про формы не знает.
 */
export function markControlLinks(mark) {
  const list = mark && Array.isArray(mark.controls) ? mark.controls : [];
  const links = [];
  for (const item of list) {
    if (typeof item === "string") {
      links.push({ id: item, channel: null });
      continue;
    }
    if (item && typeof item === "object" && typeof item.id === "string") {
      links.push({ id: item.id, channel: channelValue(item.channel) });
    }
  }
  return links;
}

// Поле появилось не сразу: у метки из старого файла или из браузерного
// хранилища его просто нет, и это не поломка. Читают связь только отсюда.
export function markControlIds(mark) {
  return markControlLinks(mark).map((link) => link.id);
}

// Канал связи с этой меткой: число или `null`. Дубли в списке не заводятся
// (`setMarkControls` их снимает), поэтому берётся первое совпадение.
export function markControlChannel(mark, id) {
  const link = markControlLinks(mark).find((item) => item.id === id);
  return link ? link.channel : null;
}

/**
 * Как канал зовётся в перечне: «①», «②». Канал не указан — пустая строка, и
 * перечень у объекта прежнего формата выглядит ровно как раньше.
 *
 * Кружок, а не «канал 2», — потому что перечень стоит в кнопке строки метки и
 * в ячейке таблицы, где слово съело бы место, отведённое обозначениям. Дальше
 * двадцатого кружков в наборе нет: там цифра в скобках.
 */
export function channelLabel(channel) {
  const value = channelValue(channel);
  if (value === null) return "";
  const digits = [...strings.channels.digits];
  return value <= digits.length ? digits[value - 1] : text("channels.over", { channel: value });
}

// Метки, которыми управляет эта, — в порядке объекта, а не в порядке кликов:
// строка списка и таблица должны читаться одинаково после каждой правки.
export function markControls(project, markId) {
  const mark = findMark(project, markId);
  if (!mark) return [];
  const wanted = new Set(markControlIds(mark));
  return wanted.size === 0 ? [] : marksInOrder(project, (item) => wanted.has(item.id));
}

// Порядок каналов в перечне: сперва названные по возрастанию, «канал не
// указан» — хвостом. Так читается «① Т16 ×6 · ② С1 · Р3»: сперва разложенное
// по клавишам, потом то, что ещё не разложили.
export function channelOrder(channel) {
  return channelValue(channel) === null ? Number.POSITIVE_INFINITY : channel;
}

/**
 * Нагрузки метки, сгруппированные по каналам: `[{channel, marks}]`.
 *
 * Группа с `channel: null` — связи без канала; у объекта прежнего формата
 * группа ровно одна, и перечень в строке метки выглядит в точности как
 * раньше. Метки внутри группы — в порядке объекта, как у `markControls`:
 * перечень не должен зависеть от того, в каком порядке щёлкали.
 *
 * Потерянные связи сюда не попадают — о них говорит `validate` и отдельная
 * пометка в таблице; здесь их не отличить от живых.
 */
export function markControlsByChannel(project, markId) {
  const mark = findMark(project, markId);
  if (!mark) return [];
  const channels = new Map();
  for (const link of markControlLinks(mark)) {
    if (!channels.has(link.id)) channels.set(link.id, link.channel);
  }
  if (channels.size === 0) return [];
  const groups = new Map();
  for (const item of marksInOrder(project, (candidate) => channels.has(candidate.id))) {
    const channel = channels.get(item.id);
    const key = channel === null ? "" : channel;
    if (!groups.has(key)) groups.set(key, { channel, marks: [] });
    groups.get(key).marks.push(item);
  }
  return [...groups.values()].sort((first, second) => channelOrder(first.channel) - channelOrder(second.channel));
}

// Обратная сторона: кто управляет этой меткой. Отдельного поля у неё нет —
// хранить связь с двух концов значит однажды их разойтись.
export function markControlledBy(project, markId) {
  if (!findMark(project, markId)) return [];
  return marksInOrder(project, (item) => markControlIds(item).includes(markId));
}

/**
 * Вся связная группа метки — транзитивное замыкание по трём родам отношений:
 * управление в обе стороны, общая цепь (у меток есть общий подопечный) и общий
 * номер (тип и номер совпали).
 *
 * Слова заказчика: «если выделили выключатель, у которого есть ещё один
 * переключатель и управляет группой светильников, то и группу света выделяй и
 * между выключателями связь и стрелки. Если хоть 1 элемент из цепочки
 * выделен». То есть выделение поднимает не соседей метки, а **всю цепочку**, в
 * какой бы её точке ни начали.
 *
 * Отношения здесь симметричны все три: управление берётся в обе стороны
 * нарочно — выделив светильник, пользователь хочет увидеть тех, кто его
 * включает, ровно так же, как выделив выключатель, хочет увидеть, что тот
 * включает.
 *
 * Считается по всему объекту, а не по схеме: связная группа — свойство
 * разметки, а какую её часть видно на открытом листе, решает уже холст.
 * Возвращает идентификаторы **в порядке объекта**, вместе с самой меткой;
 * несуществующая метка — пустой список.
 */
export function linkedMarkIds(project, markId) {
  if (!project || !findMark(project, markId)) return [];
  // Три карты на один обход всех меток: дальше замыкание ходит по ним, а не
  // перебирает объект заново на каждом шаге.
  const controls = new Map();
  const controlledBy = new Map();
  const byNumber = new Map();
  const add = (map, key, value) => {
    let list = map.get(key);
    if (!list) map.set(key, (list = new Set()));
    list.add(value);
  };
  for (const mark of project.marks) {
    add(byNumber, mark.typeId + "#" + mark.number, mark.id);
    for (const id of markControlIds(mark)) {
      add(controls, mark.id, id);
      add(controlledBy, id, mark.id);
    }
  }
  const seen = new Set([markId]);
  const queue = [markId];
  while (queue.length > 0) {
    const current = queue.shift();
    const neighbours = new Set();
    for (const id of controls.get(current) || []) neighbours.add(id);
    for (const id of controlledBy.get(current) || []) neighbours.add(id);
    // Общая цепь: у метки и соседа есть общий подопечный.
    for (const target of controls.get(current) || []) {
      for (const id of controlledBy.get(target) || []) neighbours.add(id);
    }
    const mark = findMark(project, current);
    if (mark) for (const id of byNumber.get(mark.typeId + "#" + mark.number) || []) neighbours.add(id);
    for (const id of neighbours) {
      if (seen.has(id) || !findMark(project, id)) continue;
      seen.add(id);
      queue.push(id);
    }
  }
  return project.marks.filter((mark) => seen.has(mark.id)).map((mark) => mark.id);
}

/**
 * Список переписывается целиком: окно выбора отдаёт то, что отмечено
 * галочками. На вход принимаются обе формы записи — идентификатор строкой и
 * `{id, channel}`; наружу уходит та же пара форм.
 *
 * **Канал не указан — пишется строкой.** Объект `{id, channel: null}` был бы
 * той же связью, но другим байтом в файле: открыв и сохранив объект прежнего
 * формата, пользователь получил бы «правку», которой не делал.
 */
export function setMarkControls(project, markId, controlled) {
  const owner = requireMark(project, markId);
  // Комментарий в связях не участвует (решение таска 116): «чем управляет» —
  // утверждение инженера про железки, а плашка — надпись на чертеже. Пустить
  // её в связи значило бы пустить её и в лист связей, откуда G167 её убирает.
  if (markIsComment(owner)) throw modelError("commentNoLinks");
  const wanted = [];
  const seen = new Set();
  for (const item of Array.isArray(controlled) ? controlled : []) {
    const id = typeof item === "string" ? item : item && typeof item === "object" ? item.id : null;
    if (typeof id !== "string") throw modelError("markNotFound");
    if (id === markId) throw modelError("controlsSelf");
    requireMark(project, id);
    if (seen.has(id)) continue;
    seen.add(id);
    const raw = typeof item === "string" ? null : item.channel;
    const channel = raw === null || raw === undefined || raw === "" ? null : checkChannel(raw);
    wanted.push(channel === null ? id : { id, channel });
  }
  // Хранится в порядке объекта — тогда и файл, и таблица, и строка списка
  // показывают одно и то же независимо от того, в каком порядке щёлкали.
  const order = new Map(marksInOrder(project).map((mark, index) => [mark.id, index]));
  const idOf = (item) => (typeof item === "string" ? item : item.id);
  wanted.sort((first, second) => order.get(idOf(first)) - order.get(idOf(second)));
  const marks = project.marks.map((mark) => (mark.id === markId ? { ...mark, controls: wanted } : mark));
  return { project: withProject(project, { marks }), mark: marks.find((mark) => mark.id === markId) };
}

// Ссылки на исчезнувшие метки снимаются одним проходом: висячая связь — это
// пустое место в таблице и вопрос «а что это было». Уцелевшие записи
// перекладываются **как есть**: канал — часть связи, и пересобирать список из
// одних идентификаторов значило бы терять его на каждом удалении метки.
function dropControls(marks, removed) {
  if (removed.size === 0) return marks;
  return marks.map((mark) => {
    const list = Array.isArray(mark.controls) ? mark.controls : [];
    const kept = list.filter((item) => !removed.has(typeof item === "string" ? item : item && item.id));
    if (kept.length === list.length) return mark;
    return { ...mark, controls: kept };
  });
}

export function addToGroup(project, markId, side, options = {}) {
  const mark = requireMark(project, markId);
  if (mark.kind !== "point") throw modelError("blockOnlyForPoints");
  if (!BLOCK_SIDES.includes(side)) throw modelError("unknownSide");
  const scheme = requireScheme(project, mark.schemeId);
  const type = requireType(project, options.typeId || mark.typeId);
  const stepPx = options.step || BLOCK_STEP_PX;
  const width = schemeWidthPx(scheme);
  const height = schemeHeightPx(scheme);
  const dx = stepPx / width;
  const dy = stepPx / height;
  const from = mark.points[mark.points.length - 1];
  // `fromPx` — откуда отсчитывать шаг, в пикселях плана. Нужен он ровно одному
  // случаю: отрисовка отодвинула знак метки стопкой совпавших (G181), ручка
  // «+» нарисована у **знака**, и новая метка обязана встать под ручку, а не
  // под настоящую точку, над которой сейчас стоит другой знак. Своего мнения о
  // стопке у модели нет и быть не может — ей передают готовое смещение, как
  // передают `step`; без него всё считается как считалось.
  const shift = options.fromPx || null;
  const base = {
    x: from.x + (shift ? Number(shift.x) / width : 0),
    y: from.y + (shift ? Number(shift.y) / height : 0),
  };
  const point = {
    x: clampFraction(base.x + (side === "left" ? -dx : side === "right" ? dx : 0)),
    y: clampFraction(base.y + (side === "up" ? -dy : side === "down" ? dy : 0)),
  };

  const mode = options.blockMode || blockModeOf(mark, type);
  const host = mode === "single" ? blockHost(project, mark, type.id) : null;
  if (host) {
    const grown = updateMark(project, host.id, { points: [...host.points, point] });
    return { project: grown.project, mark: grown.mark, group: findGroup(project, mark.groupId) };
  }

  const mint = idMint(project);
  const counters = mint.counters;
  const number = nextNumber(project, counters, type.code);
  counters[type.code] = number;
  const created = makeMark({
    id: mint.next("marks"),
    schemeId: mark.schemeId,
    typeId: type.id,
    kind: "point",
    points: [point],
    number,
    groupId: mark.groupId,
  });

  let groups = project.groups;
  let group = findGroup(project, mark.groupId);
  let marks = [...project.marks, created];
  if (group) {
    groups = groups.map((item) =>
      item.id === group.id ? { ...item, markIds: [...item.markIds, created.id] } : item,
    );
    group = groups.find((item) => item.id === group.id);
  } else {
    group = { id: mint.next("groups"), schemeId: mark.schemeId, markIds: [markId, created.id], labelOffset: null };
    created.groupId = group.id;
    groups = [...groups, group];
    marks = marks.map((item) => (item.id === markId ? { ...item, groupId: group.id } : item));
  }
  return { project: routingInstantiatePresets(withProject(project, { marks, groups, counters }), [created]), mark: created, group };
}

function clampFraction(value) {
  return Math.min(1, Math.max(0, value));
}

// ——— собрать блок из уже стоящих меток и разобрать его (таск 244) ————————
//
// Слова заказчика (G366): «А ещё у метки кнопку - добавить в блок. При наатии
// предлагает кликнуть на метку в другом блоке. Если метка уже была в блоке, то
// эти блоки мёржатся в один, позиция меток остаётся. Если же нажали на метку
// без блока, то они обе создают блок». И следом (G367): «Убрать из блока -
// тоже сделай».
//
// До этого блок росла только ручка «+» (`addToGroup`): она **ставит новую**
// метку рядом с данной. Две уже стоящие метки свести было нечем — ровно то, о
// чём заказчик: рамку размечают по месту, а потом оказывается, что выключатель
// у двери и диммер рядом с ним — один подрозетник.
//
// **Ни одна точка не двигается.** Это главное требование и оно же — причина,
// по которой здесь нет ничего, кроме правки `groupId` и списка `markIds`: шаг
// блока (`BLOCK_STEP_PX`) к сведению готовых меток отношения не имеет, они уже
// стоят там, где их поставил инженер.
//
// **Порядок массива `project.marks` не трогается** — ни здесь, ни в разборе. На
// нём держатся трое (доводы — у `mark.z`): смыкание номеров, перечень «чем
// управляет» и выбор ведущей метки устройства (`deviceFollowers` берёт первую
// по массиву). Перестановка молча передала бы аксессуар другой метке.
//
// Что при этом пересчитывается само и потому не хранится: подпись блока
// (`blockLabelParts` по `blockMembers`), порядок внутри него, раскладка рамки в
// «Объёме». Ярусы (`mark.z`) остаются своими у каждой метки: свести их в один
// слой — это «порядок меток», отдельная команда, и делать её заодно значило бы
// двинуть на экране то, чего человек не просил.

/**
 * Свести две метки в один блок: `{project, group}`.
 *
 * Отказы — именованными ошибками модели, и каждая называет причину, а не
 * «нельзя»: человек щёлкает по плану, и молчаливый отказ выглядел бы сбоем.
 * Комментарию отвечает свой код, а не общий `blockOnlyForPoints`: про плашку
 * надо сказать плашкой, иначе человек ищет в ней «точку», которой у неё нет.
 *
 * Хозяин — блок **второй** метки (той, по которой щёлкнули): команда зовётся
 * «добавить в блок», и добавляют в тот, который показали. Это не формальность —
 * у блока есть смещение подписи, и живёт оно у первой метки списка
 * (`render.labelOffsetOf`, `labelLeaderHolder`): у хозяина подпись остаётся
 * там, куда её оттащили рукой, а у приходящего блока она всё равно пропала бы
 * — подпись у блока одна. Отданное смещение не стирается: лежит в своей метке
 * и вернётся, если её однажды вынуть.
 *
 * Своей группы нет ни у той, ни у другой — заводится новая, и первой в ней
 * стоит та же вторая метка.
 */
export function joinToBlock(project, markId, otherId) {
  const mark = requireMark(project, markId);
  const other = requireMark(project, otherId);
  if (mark.id === other.id) throw modelError("blockJoinSelf");
  // Комментарий — надпись на плане, а не изделие: в подрозетнике ему не место.
  if (markIsComment(mark) || markIsComment(other)) throw modelError("commentNoBlock");
  if (mark.kind !== "point" || other.kind !== "point") throw modelError("blockOnlyForPoints");
  // Блок — соседство на одном листе: группа меток двух схем уже считается
  // поломкой (`validate: groupAcrossSchemes`), и заводить её руками нельзя.
  if (mark.schemeId !== other.schemeId) throw modelError("blockJoinScheme");
  if (mark.groupId && mark.groupId === other.groupId) throw modelError("blockJoinSame");
  const theirs = findGroup(project, other.groupId);
  const ours = findGroup(project, mark.groupId);
  const host = theirs || ours;
  if (!host) {
    const mint = idMint(project);
    const group = { id: mint.next("groups"), schemeId: other.schemeId, markIds: [other.id, mark.id], labelOffset: null };
    const joined = new Set(group.markIds);
    const marks = project.marks.map((item) => (joined.has(item.id) ? { ...item, groupId: group.id } : item));
    return {
      project: withProject(project, { marks, groups: [...project.groups, group], counters: mint.counters }),
      group,
    };
  }
  // Кого приводят: всю группу приходящей стороны или её одну метку. Блока нет
  // у второй метки — приходит она сама, и хозяином остаётся блок первой. Дыр в
  // списке не остаётся: хозяин мог уже держать кого-то из приходящих.
  const guest = theirs ? ours : null;
  const brought = theirs ? (guest ? guest.markIds : [mark.id]) : [other.id];
  const coming = brought.filter((id) => !host.markIds.includes(id));
  const markIds = [...host.markIds, ...coming];
  const groups = project.groups
    .filter((item) => !guest || item.id !== guest.id)
    .map((item) => (item.id === host.id ? { ...item, markIds } : item));
  const joined = new Set(coming);
  const marks = project.marks.map((item) => (joined.has(item.id) ? { ...item, groupId: host.id } : item));
  return {
    project: withProject(project, { marks, groups }),
    group: groups.find((item) => item.id === host.id),
  };
}

/**
 * Вынуть метку из блока: `{project, dissolved}`, где `dissolved` — блок
 * распался целиком (в нём осталась одна метка).
 *
 * Метка остаётся на своём месте: из неё уходит только `groupId`. Правило
 * «группа меньше двух меток недопустима» здесь не новое — так же разбирает
 * группу `deleteMark`, и то же говорит `validate: smallGroup`; разница одна —
 * метки при этом никуда не девается.
 *
 * Блок-одна-метка (одна метка со многими точками, режим «Одна метка на блок»)
 * сюда не ходит вовсе: вынимать из неё нечего — она сама себе блок, и «убрать»
 * означало бы для неё **удалить точку**, то есть потерять место установки, а не
 * освободить метку. Два разных дела под одним именем — ловушка; точка убирается
 * своим жестом, а не этой командой.
 */
export function leaveBlock(project, markId) {
  const mark = requireMark(project, markId);
  const group = findGroup(project, mark.groupId);
  // Поля нет, или оно показывает в пустоту: блока у метки нет — значит и
  // выходить ей некуда. Висячий `groupId` при этом чистится: он и сам поломка.
  if (!group) {
    if (!mark.groupId) throw modelError("blockLeaveAlone");
    const marks = project.marks.map((item) => (item.id === markId ? { ...item, groupId: null } : item));
    return { project: withProject(project, { marks }), dissolved: false };
  }
  const rest = group.markIds.filter((id) => id !== markId);
  const dissolved = rest.filter((id) => findMark(project, id)).length < 2;
  const groups = dissolved
    ? project.groups.filter((item) => item.id !== group.id)
    : project.groups.map((item) => (item.id === group.id ? { ...item, markIds: rest } : item));
  const freed = new Set(dissolved ? group.markIds : [markId]);
  const marks = project.marks.map((item) => (freed.has(item.id) ? { ...item, groupId: null } : item));
  return { project: withProject(project, { marks, groups }), dissolved };
}

// ——— размеры метки ———————————————————————————————————————————————————
//
// Длина, ширина, высота и высота над полом — четыре необязательных числа.
// Масштаба у плана нет (доли, а не метры), вывести единицу неоткуда — поэтому она
// объявлена здесь и означает, что в этих полях лежат **миллиметры**: так в
// строительных чертежах пишут высоту установки («розетка на 300»). Смена
// единицы — правка этой константы и строки `strings.markSizes.unit`, больше
// нигде число в другую меру не переводится.
export const MARK_DIMENSION_UNIT = "mm";

// Потолок разумного размера — сто метров в миллиметрах. Смысл тот же, что у
// `MARK_NUMBER_MAX`: опечатка в поле не должна превратиться в размер, которого
// не бывает, и молча уехать в файл.
export const MARK_DIMENSION_MAX = 100000;

/**
 * Четыре числа метки: **три габарита вещи и одно место, куда её вешают.**
 * Порядок здесь — порядок полей в окне и в подписи кнопки: тройка габаритов
 * стоит в ряд, посадка идёт за ней.
 *
 * ——— что чем стало (таск 158, требование G233) ——————————————————————————
 *
 * Слова заказчика: «у меток ещё должна быть характеристика Высота… Напримре
 * ленте вертикальной надо указать высоту от пола до потолка». Высоты в
 * справочнике и правда не было — **по имени**. По существу она лежала там с
 * самого начала, только звалась шириной:
 *
 * | ключ в файле       | звалось до 158    | зовётся теперь    | ось           |
 * |--------------------|-------------------|-------------------|---------------|
 * | `length`           | Длина             | Длина             | вдоль стены   |
 * | `depth`            | Выступ от стены   | **Ширина**        | поперёк стены |
 * | `width`            | Ширина            | **Высота**        | вверх         |
 * | `heightAboveFloor` | Высота над полом  | Высота над полом  | посадка       |
 *
 * Доказательство не в рассуждении, а в числах самого справочника: сушилка
 * 500 × 800 при выступе 110, щит 450 × 600 при −30, ресивер 430 × 80 при 300,
 * вертикальная лента 40 × 600 при 15. Второе число у всех — размер **вверх**;
 * у кондиционера 900 × 300 триста — это высота корпуса, а глубина записана
 * выступом (200). Развёртка это знала и так: в сцене листа поле зовётся
 * `sizeMm.height` (`wallElevation`), и объём рисует его вверх от высоты над
 * полом. Врала одна подпись в окне — её и поправили.
 *
 * **Ширина и выступ — одно число, а не два.** Вещь толщиной 200, повешенная
 * на стену, выступает на 200; утопленная уходит за плоскость стены, и это тот
 * же размер в другую сторону (щит в нише: −30). Отдельный признак «утоплено»
 * потребовал бы двух полей, двух проверок и ответа на вопрос, что значит
 * «утоплено на −10». Поэтому `depth` остаётся единственным полем, которое
 * принимает отрицательное; остальные три не меньше нуля. «Глубиной» этот
 * размер не зовётся нарочно: глубина в сборке занята объектом чертежа, где
 * она означает размер **по полу** (столешница глубиной 600).
 *
 * **Ключи в файле не переименованы, и это решение.** Ключ — это формат: у
 * заказчика объекты в IndexedDB и в zip, а страница лежит папкой на диске и
 * на флешке. Переименуй `width` в `height` — и файл, записанный новой
 * страницей, потеряет высоту в старой, которая у него уже скопирована.
 * Чтение по двум именам спасает только одну сторону. Выгоды же никакой:
 * человек видит подписи, а не ключи. Поэтому имя оси живёт здесь — в этой
 * таблице и в словаре, — а в файле остаются те же `length`, `width`, `depth`.
 *
 * **Чего таск не менял:** ни одного числа, ни одной оси, ни одной картинки.
 * Готовый объект открывается и выглядит как закрывался (G68), и это держит
 * `test/markHeight.test.js` на объекте прежнего формата.
 *
 * **Эта таблица — про вещь на стене** (таких у заказчика 79 метки из 86). У
 * вещи под потолком лицо смотрит вниз, и те же два поля меняются именами:
 * вниз свисает `depth` («Высота»), в плане лежит `width` («Ширина»). Это
 * дефект D36, закрытый таском 161 — **правкой подписи, а не геометрии**:
 * выбирает пару имён `markAxisSeat` (там же разбор, почему посадку решают
 * числа метки, а не стена). Числа, оси и картинка остались те же.
 */
export const MARK_DIMENSION_FIELDS = ["length", "depth", "width", "heightAboveFloor"];

// Ширина — единственный размер, у которого бывает минус: утопленное уходит за
// плоскость стены (щит в нише). См. разбор у `MARK_DIMENSION_FIELDS`.
//
// Минус привязан к **ключу**, а не к имени: у вещи под потолком то же поле
// подписано «Высотой» (таск 161), и минус у него принимается по-прежнему —
// файл один на обе посадки. Картинку он там не меняет: вниз от потолка объём
// откладывает `Math.abs(depth)` (`volumeMarkPlacement`), утопленное есть
// только у стены. Поэтому карточка потолочной вещи об утопленном молчит, а не
// обещает его (`strings.markSizes.flat.hint`).
export const MARK_DIMENSION_SIGNED = ["depth"];

/**
 * Одно значение размера.
 *
 * Пусто (`""`, `null`, `undefined`) — «не задано»: такая метка ничем не
 * отличается от размеченной до этого таска. Ноль — значение, а не пустота:
 * у метки в полу высота над полом равна нулю, и стереть её обратно в «не
 * задано» было бы враньём. Отрицательное и нечисловое не принимаются.
 *
 * Запятая принимается наравне с точкой: «1,5» набирают чаще, чем «1.5».
 */
export function markDimensionValue(value, field) {
  if (value === null || value === undefined) return null;
  const raw = typeof value === "string" ? value.trim().replace(",", ".") : value;
  if (raw === "") return null;
  const number = typeof raw === "number" ? raw : Number(raw);
  const signed = MARK_DIMENSION_SIGNED.includes(field);
  if (!Number.isFinite(number) || (!signed && number < 0)) throw modelError("badDimension");
  if (Math.abs(number) > MARK_DIMENSION_MAX) {
    throw modelError("dimensionTooBig", { max: MARK_DIMENSION_MAX, unit: strings.markSizes.unit });
  }
  return number;
}

/**
 * Размеры метки. У метки из старого файла этих полей нет вовсе — и это не
 * поломка: читают их только отсюда, и отсутствие приходит тем же `null`, что
 * и очищенное поле.
 */
export function markDimensions(mark) {
  const values = {};
  for (const field of MARK_DIMENSION_FIELDS) {
    const value = mark ? mark[field] : null;
    values[field] = typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  return values;
}

/**
 * Размеры **с умолчаниями типа** (таск 135, требование G192). Слова заказчика:
 * «для меток надо бы прописать дефолтные размеры, которые уже можно будет
 * править, и на развёртке отображать уже указанные».
 *
 * Лестница та же, что у цвета и формы (ADR 005): у метки — её значение, нет —
 * умолчание типа, нет и там — `null`.
 *
 * **Наследование, а не подстановка в метку**, и это решение, а не мелочь.
 * Подставить умолчания при создании значило бы оставить уже размеченные
 * объекты без них: в присланном объекте заказчика размеры заполнены у **нуля**
 * меток из 592, и ни одна не ожила бы, пока он не переставит их заново.
 * Наследование оживляет его объект в тот же день и ничего в нём не меняет —
 * поправил умолчание у типа, и все его метки поехали за ним.
 *
 * `own` говорит, что значение **своё**, а не унаследованное: по нему окно
 * показывает умолчание заглушкой, а не числом, и развёртка знает, о скольких
 * высотах она догадалась.
 *
 * **Третья ступень лестницы — высота группы** (таск 143, требование G203):
 * «если в группе у хотя бы одной метки есть высота, то она распространяется
 * на все метки». Порядок такой: своё → группы → типа.
 *
 * Почему ступень наследования, а не правка данных и не хитрость развёртки.
 * Правка данных (проставить высоту всем меткам группы) выдавала бы догадку
 * сборки за введённое человеком число и тронула бы объект там, где он ничего
 * не просил менять; хитрость развёртки знала бы правду в одном месте, а
 * карточка метки и таблица — нет. Ступень лестницы отвечает всем одинаково,
 * ничего не пишет в объект и честно говорит `own: false`.
 *
 * `from` — **откуда** взято значение: `"own"`, `"group"`, `"type"` или `null`.
 * Без него подпись развёртки о догадках стала бы врать: высота, записанная
 * рукой у соседней метки той же группы, — не умолчание типа, а то же самое
 * число человека, и считать её догадкой нельзя.
 */
export function markSizes(project, mark) {
  const type = mark ? findType(project, mark.typeId) : null;
  const defaults = typeSizes(type);
  const values = markDimensions(mark);
  const shared = groupHeightMm(project, mark);
  const result = {};
  for (const field of MARK_DIMENSION_FIELDS) {
    const own = values[field] !== null;
    // Группа делится только высотой **над полом**: габариты у неё делить
    // нечему — в одной рамке стоят и розетка, и выключатель, и длина с
    // шириной и высотой у них свои.
    const fromGroup = !own && field === "heightAboveFloor" ? shared : null;
    const value = own ? values[field] : fromGroup !== null ? fromGroup : defaults[field];
    result[field] = value;
    result[field + "Own"] = own;
    result[field + "From"] = own ? "own" : fromGroup !== null ? "group" : value === null ? null : "type";
  }
  return result;
}

/**
 * Высота группы для метки, у которой своей высоты нет (G203): самая низкая из
 * **своих** высот её соседей по группе.
 *
 * Своих — чтобы не было круга: метка спрашивает соседей, соседи её. Нижняя —
 * потому что так уже решено у ряда на развёртке (G191, «одну высоту указывать
 * у группы по нижнему объекту»), и двух правил «какая высота у группы» в
 * сборке быть не должно.
 *
 * Метка со своей высотой этого не спрашивает вовсе — её число старше: столбик
 * подрозетников тем и держится, что у каждого своя высота, и распространять по
 * группе нужно **недостающее**, а не переписывать записанное.
 */
function groupHeightMm(project, mark) {
  if (!mark || !mark.groupId) return null;
  const group = findGroup(project, mark.groupId);
  if (!group) return null;
  let best = null;
  for (const id of group.markIds || []) {
    if (id === mark.id) continue;
    const member = findMark(project, id);
    const height = member ? markDimensions(member).heightAboveFloor : null;
    if (height === null) continue;
    if (best === null || height < best) best = height;
  }
  return best;
}

/**
 * Имя изображения объекта у типа. Читается **по обоим именам**: поле
 * называлось `icon`, пока изображения звались значками (таск 135), и объект,
 * заведённый до переименования, обязан открыться как закрывался.
 */
export function typeObjectView(type) {
  if (!type) return null;
  return type.view || type.icon || null;
}

// ——— изображение у типа: своё имя, предложение общей базы ——————————————
//
// **Чем это было до таска 218.** Имя изображения у типа (`view`) в формате
// лежит с таска 135, и стартовый справочник его заполняет — но UI, чтобы его
// задать, в сборке не было вовсе. А справочник копируется в объект **при
// создании** и дальше живёт сам: правка шаблона до размеченного объекта не
// доезжает. Отсюда и цена, названная в таске 216: люстра, которой дали своё
// изображение и своё тело, у заказчика осталась шайбой — и не она одна.
//
// **Правило отсюда одно (G68):** догадку показывают, а не применяют. Ни одна
// функция в этом разделе объект сама не правит — правят только `setTypeView`
// и `applyTypeViewOffers`, и обе зовутся из рук человека.
//
// **Чужого изображения никто не отнимает.** Имя живёт **у типа**, а не у формы
// знака: реестр `shapes` — данные сборки, и этот раздел его не трогает ни
// одной строкой. Поэтому выбор изображения у одного типа не меняет ни
// развёртку, ни тело ни одного другого — тот самый «Круг с подвесом», который
// у заказчика носит мастер-выключатель, остаётся светильником (таск 216).
// И изображения не исключительны: двенадцать типов света справочника делят
// одно изображение сознательно, так что «занято» здесь не запрет, а сведение.

// Что общая база знает об изображениях: код типа → имя изображения. Считается
// один раз из `TEMPLATE_TYPES` — без `defaultTemplate()`, который на каждый
// вызов выдаёт шесть десятков свежих UUID: эта карта нужна `validate`, а он
// зовётся на каждую правку объекта.
const TEMPLATE_VIEW_BY_CODE = new Map();
for (const row of TEMPLATE_TYPES) {
  // Имя, которого в реестре нет, в предложение не попадает: предложить
  // изображение, которого не существует, — это обещание пустой клетки.
  if (row.view && objectViewByName(row.view)) TEMPLATE_VIEW_BY_CODE.set(catalogRowKey(row.code), row.view);
}

/**
 * Изображение, к которому приходит тип **сейчас** (ADR 005): имя у типа старше
 * формы знака, форма — старше ничего. `null` — у типа нет ни того, ни другого,
 * и развёртка рисует условный знак.
 *
 * Считать это самому нельзя: тот же ответ читают развёртка (`elevationViewOf`)
 * и объём (`volumeMarkView`), и разойдись они — вещь на листе и вещь в кадре
 * стали бы двумя разными вещами.
 */
export function typeViewName(project, typeId) {
  const type = findType(project, typeId);
  if (!type) return null;
  const own = objectViewByName(typeObjectView(type));
  if (own) return own.name;
  const byShape = objectViewForShape(styleOf(project, typeId).shape);
  return byShape ? byShape.name : null;
}

/** Задано ли имя изображения **руками** (своё у типа), а не выведено по знаку. */
export function typeViewOwn(type) {
  const own = objectViewByName(typeObjectView(type));
  return own ? own.name : null;
}

/**
 * Что общая база предлагает типу — или `null`, если предлагать нечего.
 *
 * Предложение появляется при трёх условиях сразу, и каждое из них — ответ на
 * «не лезь, куда не просили»:
 *
 *   1. **У типа нет своего имени.** Задал человек изображение руками — он уже
 *      ответил, и база с его ответом не спорит. Так же молчит база о типе,
 *      заведённом руками: своей строки у него в ней нет.
 *   2. **В базе у этого кода имя есть.** Про мастер-выключатель (`МВ`) база
 *      молчит: имени у него в шаблоне нет нарочно, он приходит к своему
 *      изображению знаком.
 *   3. **Предложенное отличается от нынешнего.** «Подсветка зеркала» приходит
 *      к `mirror` по знаку — ровно к тому, что предложила бы база; строка о
 *      ней была бы вопросом без разницы.
 *
 * Ответ — `{view, now}`: что предлагается и к чему тип приходит сейчас
 * (`now` бывает `null` — у «Ночника» изображения нет вовсе).
 */
export function typeViewOffer(project, typeId) {
  const type = findType(project, typeId);
  if (!type) return null;
  if (typeViewOwn(type)) return null;
  const offer = TEMPLATE_VIEW_BY_CODE.get(catalogRowKey(type.code)) || null;
  if (!offer) return null;
  const now = typeViewName(project, typeId);
  if (now === offer) return null;
  return { view: offer, now };
}

/**
 * Типы, которые разошлись с общей базой, в порядке справочника:
 * `[{typeId, code, name, view, now}]`. Это список **на правку**, а не правка:
 * его показывают предупреждения и справочник.
 */
export function typeViewReview(project) {
  const rows = [];
  // Порядок справочника, а не порядок `markTypes`: список читают глазами, и
  // идти он должен так же, как идут строки справочника (`typesInOrder` —
  // единственный владелец этого порядка, и отдаёт он категории с типами).
  for (const group of typesInOrder(project)) {
    for (const type of group.types) {
      const offer = typeViewOffer(project, type.id);
      if (!offer) continue;
      rows.push({ typeId: type.id, code: type.code, name: type.name, view: offer.view, now: offer.now });
    }
  }
  return rows;
}

/**
 * Записать имя изображения у типа. `null` (или пустая строка) **убирает** имя —
 * тип возвращается к изображению по знаку и становится ровно таким, каким был
 * до правки (G68, образец — `setTypeSizes` и `site` объекта).
 *
 * Убирается при этом и прежнее имя поля (`icon`, таск 135): «вернуть к знаку»,
 * оставив второе имя лежать, значило бы соврать — изображение осталось бы
 * прежним, а кнопка сказала бы, что своего имени у типа нет.
 */
export function setTypeView(project, typeId, view) {
  const type = findType(project, typeId);
  if (!type) throw modelError("typeNotFound");
  const name = view === null || view === undefined || view === "" ? null : String(view);
  if (name !== null && !objectViewByName(name)) throw modelError("unknownView");
  if (typeObjectView(type) === name) return { project, type };
  const markTypes = project.markTypes.map((item) => {
    if (item.id !== typeId) return item;
    const copy = { ...item };
    delete copy.icon;
    if (name === null) delete copy.view;
    else copy.view = name;
    return copy;
  });
  return { project: withProject(project, { markTypes }), type: markTypes.find((item) => item.id === typeId) };
}

/**
 * Применить предложения общей базы — **одним шагом**, чтобы одна отмена
 * вернула всё. `typeIds` сужает до названных типов; без него применяется весь
 * список `typeViewReview`.
 *
 * Применять нечего — возвращается **тот же** объект: пустого шага истории быть
 * не должно.
 */
export function applyTypeViewOffers(project, typeIds) {
  const only = typeIds ? new Set(typeIds) : null;
  let next = project;
  const applied = [];
  for (const row of typeViewReview(project)) {
    if (only && !only.has(row.typeId)) continue;
    next = setTypeView(next, row.typeId, row.view).project;
    applied.push(row);
  }
  return { project: next, applied };
}

/** Умолчания размеров у типа. У типа без них — четыре `null`. */
export function typeSizes(type) {
  const sizes = type && type.sizes ? type.sizes : null;
  const values = {};
  for (const field of MARK_DIMENSION_FIELDS) {
    const value = sizes ? sizes[field] : null;
    values[field] = typeof value === "number" && Number.isFinite(value) ? value : null;
  }
  return values;
}

/**
 * **Как вещь посажена — для имён осей, и только для них** (таск 161, дефект
 * D36). Геометрии здесь нет вовсе: ни одного числа и ни одного пикселя эти
 * функции не двигают, они решают, каким словом подписать поле.
 *
 * Имена, распутанные в таске 158, верны для вещи **на стене**: лицо смотрит в
 * комнату, вверх идёт `width` («Высота»), поперёк — `depth` («Ширина»). У вещи
 * **под потолком** лицо смотрит вниз, и объём кладёт в план длину и `width`, а
 * свешивает вниз `depth` (`volumeMarkPlacement`, ветка без стены). У люстры
 * 500 × 400 при выступе 300 свисают именно 300 — а карточка звала их
 * «Шириной». Врала подпись, а не число: у такой вещи то же поле и есть её
 * высота.
 *
 * Поэтому посадка выбирает **пару имён**, а габарит остаётся лежать в тех же
 * трёх ключах файла:
 *
 * | посадка             | вверх (вниз)      | в плане                     |
 * |---------------------|-------------------|-----------------------------|
 * | `MARK_AXIS_UPRIGHT` | `width` «Высота»  | `length`, `depth` «Ширина»  |
 * | `MARK_AXIS_FLAT`    | `depth` «Высота»  | `length`, `width` «Ширина»  |
 *
 * **Решают числа самой метки, а не стена.** Лицом вниз вещь лежит там, где об
 * этом сказано её полями:
 *
 *   - **высоты над полом нет вовсе** — вещь под потолком. Это не догадка, а то
 *     же правило, по которому её рисует объём (`heightMm === null` →
 *     `VOLUME_MARK_CEILING`), и стартовый справочник подтверждает его точно:
 *     высоты над полом нет ровно у восьми типов, и все восемь потолочные —
 *     спот, светильник, подсветка, трек, лента, люстра;
 *   - **высота ровно ноль и стены нет** — вещь на полу (`axisOnFloor`,
 *     дефект D34): робот-пылесос занимает от нуля до своего `depth`, и вверх у
 *     него идёт он же.
 *
 * **Вещь на высоте без привязки к стене читается как стенная** — и это
 * решение, а не недосмотр. Объём такую вещь кладёт плашмя (`VOLUME_MARK_ROOM`),
 * потому что опереть её не на что; но «чертежа ещё нет» — самое частое
 * состояние разметки, а без чертежа не привязана ни одна метка. Пойди имя за
 * картинкой — и кондиционер 900 × 300 × 200, набранный по паспорту, читался бы
 * «Д 900 · Ш 300 · В 200» у каждого объекта без чертежа; человек поменял бы
 * числа местами, чтобы подпись сошлась, — и испортил бы их уже по-настоящему.
 * Подпись, идущая за догадкой сборки, портит данные. Поэтому наверх здесь
 * смотрит та же ось, что и у вещи на стене, а карточка говорит об этом словом
 * («Вещь на стене…»). Это единственное место, где имя и картинка расходятся, и
 * оно названо вслух, а не спрятано.
 */
export const MARK_AXIS_UPRIGHT = "upright";
export const MARK_AXIS_FLAT = "flat";

/**
 * Правило посадки на двух доводах: высота над полом (`null` — «не задано») и
 * «привязана ли к стене». Чистое и отдельное — его спрашивает и карточка
 * метки, и карточка типа, где метки ещё нет.
 */
export function axisSeatOf(heightAboveFloor, onWall) {
  if (heightAboveFloor === null || heightAboveFloor === undefined) return MARK_AXIS_FLAT;
  if (heightAboveFloor === 0 && !onWall) return MARK_AXIS_FLAT;
  return MARK_AXIS_UPRIGHT;
}

/**
 * **Какое поле габарита идёт вверх при этой посадке** — та самая таблица из
 * шапки выше, записанная один раз (таск 264, требование G405).
 *
 * До этого таска ответ лежал в сборке **дважды**: подписи карточки читали его
 * через словарь (`panels/markSizes.js`), а лист развёртки брал `width` всегда
 * — и у вещи, лежащей лицом вверх, мерял высотой то, что лежит в плане. Два
 * ответа на один вопрос расходятся на первой же правке, поэтому здесь он один,
 * и спрашивают его оба: `sizes[axisUpField(seat)]` — это высота вещи, какой бы
 * посадки она ни была.
 *
 * Второе поле лица при этом остаётся вторым: вдоль поверхности всегда идёт
 * `length` («Длина»), и посадка его не трогает.
 */
export const MARK_AXIS_UP_FIELD = {
  [MARK_AXIS_UPRIGHT]: "width",
  [MARK_AXIS_FLAT]: "depth",
};

/** Поле, идущее вверх. Незнакомая посадка читается стенной — ею она и была. */
export function axisUpField(seat) {
  return MARK_AXIS_UP_FIELD[seat] || MARK_AXIS_UP_FIELD[MARK_AXIS_UPRIGHT];
}

/**
 * **Вещь с нулевой высотой стоит на полу**: на нуле её низ, а не середина
 * (дефект D34).
 *
 * Высота над полом — это **середина** вещи: розетка на 300 занимает от 260 до
 * 340, и иначе её не поставить — ни верх, ни низ у висящей вещи не главнее
 * другого. Но ровно на этом правиле вещь с высотой **нуль** — осушитель,
 * робот-пылесос, датчик протечки, вертикальная лента — вставала серединой на
 * нуле, то есть нижней половиной под полом.
 *
 * Признак — **сама нулевая высота, и больше ничего**. Проверять «есть ли под
 * ней пол» незачем: пол есть всегда (обведённое помещение или плита под всем
 * чертежом, `volumeScene`; на листе развёртки — линия пола), так что проверка
 * была бы истинной везде и не различала бы ничего. Поля «где стоит» у метки нет
 * (у вещей чертежа оно появилось в таске 154), и заводить его ради этого не
 * нужно: вещи, у которой середина **на уровне пола**, не бывает. Записанный
 * ноль у висящей вещи означал бы, что её половина замурована в стяжку, —
 * такого не размечают, и читать ноль как «низ на полу» значит понять человека,
 * а не догадаться за него.
 *
 * Поэтому правило узкое: **двигается только нулевая высота**. Вещь на 50 мм
 * останется серединой на пятидесяти, даже если её низ при этом уйдёт ниже нуля:
 * пятьдесят человек написал сам, и перетолковывать его число нельзя (G68 —
 * готовый объект не должен меняться сверх того, что прямо исправляют). Высоты
 * **нет вовсе** (`null`) — это другое правило и другой случай: в объёме такая
 * вещь потолочная, на листе она уходит в полосу под полом, и ни то, ни другое
 * здесь не решается.
 *
 * **Спрашивают это правило двое, и копии у них нет** (таск 269):
 * `volume/marks.js` (`volumeMarkPlace` — и на стене, и в комнате) и лист
 * развёртки (`render.drawElevation`). До таска 269 оно жило только в объёме
 * (`volumeMarkOnFloor`), а лист центрировал силуэт на записанном числе всегда —
 * и шестиметровая вертикальная лента висела на три метра под полом. Два ответа
 * на один вопрос расходятся на первой же правке, поэтому ответ переехал сюда, к
 * посадке: здесь он чистый, без DOM и без сцены, и читается обеими
 * поверхностями. **Арифметика у каждой своя**, и это не копия правила: в объёме
 * низ — ноль миллиметров, на листе — линия пола в точках холста, а мера
 * нарисованного тела у них разная (объём подтягивает сторону до
 * `VOLUME_MARK_MIN_MM`, лист — до `ELEVATION_VIEW_MIN_PX`).
 */
export function axisOnFloor(heightAboveFloor) {
  return heightAboveFloor === 0;
}

/**
 * Стоит ли метка на стене — так, как это понимает объём: мало записанной
 * привязки, нужна живая стена и сторона у неё (`volumeMarkPlacement`). Читать
 * поля привязки руками нельзя: у метки прежней разметки их нет вовсе.
 */
export function markOnWall(project, mark) {
  // Явная настенная посадка главнее прежней привязки: у метки нового формата
  // полей wallId нет вовсе, а сторона записана в посадке. Так же решается и
  // смешанная запись — старые поля поверх mounting, — иначе сторона искалась
  // бы через геометрию, которую этот же вызов ещё считает.
  const mounted = markWallMountingHost(mark);
  if (mounted) {
    const wall = findWall(project, mounted.id);
    return Boolean(wall && wallVectors(wall));
  }
  const binding = markWall(mark);
  const wall = binding ? findWall(project, binding.wallId) : null;
  if (!wall || !wallVectors(wall)) return false;
  return Boolean(markWallSideOn(project, mark, wall.id));
}

/** Стена явной посадки метки — только когда посадка настенная. */
function markWallMountingHost(mark) {
  const host = mark?.mounting?.host;
  return host?.kind === "wall" ? host : null;
}

/**
 * Посадка метки. Высота берётся по лестнице наследования (`markSizes`: своя →
 * группы → типа) — той же, по которой её берёт объём: разойдись они, и подпись
 * заспорила бы с картинкой у метки, высота которой унаследована от типа.
 */
export function markAxisSeat(project, mark) {
  return axisSeatOf(markSizes(project, mark).heightAboveFloor, markOnWall(project, mark));
}

/**
 * **О вещи не сказано ничего** — пусты все четыре поля размеров.
 *
 * Отвечает на один вопрос, и этот вопрос важнее, чем кажется: «высоты над полом
 * нет» значит в сборке **две разные вещи**. У вещи, назвавшей габарит и
 * умолчавшей о посадке, высоты **не бывает** — она потолочная, и объём вешает
 * её под потолок (`VOLUME_MARK_CEILING`). У вещи, не сказавшей о себе ничего,
 * высота просто **не задана**: поля ещё не заполняли.
 *
 * Хозяин у различения один — это место. Его читают посадка типа (`typeAxisSeat`,
 * дефект D28: таких типов у заказчика сорок девять, и окно у них открывается
 * пустым) и рамка блока в «Объёме» (таск 245, G369: пост без **заданной**
 * высоты берёт её у соседей, а потолочный остаётся под потолком). Два ответа на
 * один вопрос разошлись бы на первой же правке.
 *
 * Принимает готовые размеры — `typeSizes(type)` или `markSizes(project, mark)`:
 * у метки лестница наследования та же, и спрашивать её здесь заново нельзя,
 * иначе ответ разойдётся с числом, по которому рисует сборка.
 *
 * **Почему «ничего не сказано» — редкий и честный случай.** Типу без размеров
 * их проставляет миграция `fillTypeSizes` — по коду, потом по форме знака. Что
 * уцелело после неё, сборка не узнала вовсе: у заказчика это «кабель-канал» и
 * «не определено». Светильник, спот, лента и люстра так не читаются никогда —
 * их код и знак в шаблоне есть, габарит у них проставлен, и высоты у них нет
 * потому, что её у потолочной вещи не бывает.
 */
export function sizesSaidNothing(sizes) {
  return MARK_DIMENSION_FIELDS.every((field) => !sizes || sizes[field] === null);
}

/**
 * **Высоту над полом назвал человек** — своей рукой у этой метки или своей
 * рукой у соседа по группе (G203). Высота из умолчания типа и высота, которой
 * нет вовсе, — не названная.
 *
 * Отвечает на один вопрос — **чьё это число**, — и вопрос этот решает картинку
 * (таск 263, требование G379). Слова заказчика: «если высота указана, то
 * используется она. Если не указана, то рисонок важнее». `markSizes` лестницу
 * наследования сворачивает в одно число и сама о старшинстве не говорит ничего:
 * розетка на 300 бывает и вписанной рукой, и взятой у справочника, а рамку блока
 * в «Объёме» эти два случая раскладывают по-разному.
 *
 * **Дверь одна, и это то же правило, по которому один на всю сборку
 * `sizesSaidNothing`:** второго ответа на «чьё это число» быть не должно —
 * разойдись они, и рамка в объёме заспорила бы с развёрткой и карточкой.
 * Принимает готовые размеры (`markSizes(project, mark)` или `typeSizes(type)`),
 * а не метку: лестница у числа одна, и считать её здесь заново нельзя.
 *
 * **Высота группы названа человеком.** Она приходит от соседа по блоку, у
 * которого это число **своё** (`groupHeightMm` делится только своими), — то
 * есть её тоже вписали руками, просто у другой метки той же рамки. У типа
 * наоборот: умолчание справочника человек этой метке не называл, и спорить им с
 * рисунком не за что.
 */
export function sizesHeightSaid(sizes) {
  if (!sizes) return false;
  return sizes.heightAboveFloorFrom === "own" || sizes.heightAboveFloorFrom === "group";
}

/**
 * Посадка **типа**, у которого метки ещё нет (таск 161: что показывать в
 * справочнике).
 *
 * Берётся по его же умолчанию высоты над полом — тому самому числу, которым
 * посадка и решается: метка наследует его (`markSizes`), пока не задала своё,
 * значит тип без высоты над полом даёт метки под потолком. Стены у типа нет и
 * быть не может, поэтому второго довода здесь нет. Стартовый справочник
 * подтверждает правило точно: умолчания высоты нет ровно у восьми типов, и все
 * восемь потолочные (ЛЮ 500 × 400 × 300 — та самая люстра), а нулевая высота
 * стоит у трёх напольных — осушитель, датчик протечки, робот-пылесос.
 *
 * **Тип, который не сказал о себе ничего, считается стенным.** У него пусты
 * все четыре поля, и «высоты над полом нет» значит здесь не «под потолком», а
 * «ещё не заполняли»: таких типов у заказчика сорок девять (дефект D28), и
 * окно у них открывается пустым — в него набирают по паспорту, Д × Ш × В, как
 * написано на коробке. Подпиши их потолочными именами, и человек впишет высоту
 * корпуса в поле, которое его сборка кладёт в план.
 *
 * **Чего это правило не умеет.** Тип, который назвал габарит, но не назвал
 * высоту над полом, а стоит при этом на стене, прочтётся потолочным — такой
 * тип есть, например, в тестовой фикстуре прежнего формата (ЛВ 40 × 2700 × 15,
 * вертикальная лента). Отличить его от люстры в данных нечем, и лечится он
 * тем же полем, которым решается посадка: впишите высоту над полом, и имена
 * станут стенными. Про это сказано в подсказке окна, а не оставлено на
 * догадку.
 */
export function typeAxisSeat(type) {
  const sizes = typeSizes(type);
  if (sizesSaidNothing(sizes)) return MARK_AXIS_UPRIGHT;
  return axisSeatOf(sizes.heightAboveFloor, false);
}

/**
 * Записать умолчания размеров у типа. Пустое поле **убирает** умолчание, а не
 * обнуляет его: ноль у высоты над полом — это «в полу», и путать его с «не
 * задано» нельзя. Когда не осталось ни одного, поле `sizes` у типа исчезает —
 * тип становится ровно таким, каким был до этого таска (G68).
 */
export function setTypeSizes(project, typeId, patch) {
  const type = findType(project, typeId);
  if (!type) throw modelError("typeNotFound");
  const next = { ...typeSizes(type) };
  for (const field of MARK_DIMENSION_FIELDS) {
    if (!patch || !Object.prototype.hasOwnProperty.call(patch, field)) continue;
    next[field] = markDimensionValue(patch[field], field);
  }
  const kept = {};
  for (const field of MARK_DIMENSION_FIELDS) {
    if (next[field] !== null) kept[field] = next[field];
  }
  const markTypes = project.markTypes.map((item) => {
    if (item.id !== typeId) return item;
    const copy = { ...item };
    if (Object.keys(kept).length === 0) delete copy.sizes;
    else copy.sizes = kept;
    return copy;
  });
  return { project: withProject(project, { markTypes }), type: markTypes.find((item) => item.id === typeId) };
}

// Задан ли у метки хоть один размер: по этому строка списка показывает, что
// в окно заглядывать есть зачем.
export function markHasDimensions(mark) {
  const values = markDimensions(mark);
  return MARK_DIMENSION_FIELDS.some((field) => values[field] !== null);
}

/**
 * Записать размеры. Поля, которых в `patch` нет, остаются как были: окно
 * отдаёт все три сразу, а команда не обязана.
 */
export function setEffectiveMarkDimensions(project,markId,patch) {
 const mark=requireMark(project,markId),place=markPlace(project,mark),entity=place.object||mark;
 if(!place.object&&!entity.mounting)return setMarkDimensions(project,markId,patch);
 const geometry=effectiveMarkGeometry(project,mark);
 const values={};
 for(const field of MARK_DIMENSION_FIELDS)if(Object.hasOwn(patch||{},field))values[field]=markDimensionValue(patch[field],field);
 const hasHeight=Object.hasOwn(values,"heightAboveFloor");
 if(entity.mounting&&hasHeight&&values.heightAboveFloor==null)throw modelError("badDimension");
 let next=project;
 if(place.object){
  const upright=geometry.orientation==="upright";
  const changes={};
  if(Object.hasOwn(values,"length"))changes.widthMm=values.length;
  if(Object.hasOwn(values,upright?"depth":"width"))changes.depthMm=values[upright?"depth":"width"];
  if(Object.hasOwn(values,upright?"width":"depth"))changes.heightMm=values[upright?"width":"depth"];
  if(!entity.mounting&&hasHeight){
   const high=changes.heightMm??entity.heightMm;
   changes.heightAboveFloorMm=values.heightAboveFloor==null?0:values.heightAboveFloor-(high||0)/2;
  }
  next=updateSchemeObject(project,entity.id,changes).project;
 }else{
  const dimensions={...values};delete dimensions.heightAboveFloor;
  next=setMarkDimensions(project,markId,dimensions).project;
 }
 if(entity.mounting&&hasHeight&&values.heightAboveFloor!==geometry.centerMm){
  const result=setEntityMounting(next,{kind:place.object?"object":"mark",id:entity.id},{mounting:{...entity.mounting,elevation:{reference:"floor",anchor:"center",offsetMm:values.heightAboveFloor}}});
  if(result.problems.length)throw modelError("badDimension");
  next=result.project;
 }
 return {project:next,mark:findMark(next,markId),changed:next!==project};
}

export function setMarkDimensions(project, markId, patch) {
  requireMark(project, markId);
  const changes = {};
  for (const field of MARK_DIMENSION_FIELDS) {
    if (!patch || !Object.prototype.hasOwnProperty.call(patch, field)) continue;
    changes[field] = patch[field];
  }
  return updateMark(project, markId, changes);
}

const MARK_PATCH_FIELDS = [
  "points",
  "closed",
  "labelOffset",
  "labelAngle",
  "labelLeader",
  "roomId",
  "roomManual",
  "location",
  "original",
  "pointer",
  "curtainSide",
  // Отметка «Висячая» у люстры (таск 256, G397) — такое же необязательное поле
  // метки, как сторона открывания шторы, и живёт по тем же правилам.
  "hanging",
  // Отметка «В откосе» (правка 2026-11-20) — того же рода.
  "reveal",
  // Отметка «Квадратное» у зеркала подсветки (правка 2026-11-21) — того же рода.
  "square",
  // Отметка «Светит вверх и вниз» у бра (правка 2026-11-21) — того же рода.
  "updown",
  // Связь с вещью чертежа (R01). Поле стоит здесь, а не правится в обход
  // белого списка, как ярус `z`: иначе оно молча исчезало бы на первой же
  // правке карточки. Правило у связи одно — `markObjectCan`, — и проверяется
  // оно здесь же; названная дверь `setMarkObject` ходит через эту.
  "objectId",
  ...MARK_DIMENSION_FIELDS,
];

export function updateMark(project, markId, patch) {
  requireMark(project, markId);
  const changes = pick(patch, MARK_PATCH_FIELDS);
  if (Object.prototype.hasOwnProperty.call(changes, "points")) {
    changes.points = normalizePoints(changes.points);
  }
  // Угол подписи — из списка и числом. Сорок пять градусов или строка «90»
  // означали бы, что подпись нарисована в одном месте, а ловится в другом:
  // габарит и попадание по клику считаются по этому же числу.
  if (Object.prototype.hasOwnProperty.call(changes, "labelAngle")) {
    if (!LABEL_ANGLES.includes(changes.labelAngle)) throw modelError("labelAngleUnknown");
  }
  // Перебивка поводка — только да, нет или «как решит раскладка». Пустое
  // значение приводится к `null`: метка без поля и метка с `labelLeader: null`
  // обязаны читаться одинаково, иначе упаковка старого объекта дописала бы ему
  // поле, которого там не было.
  if (Object.prototype.hasOwnProperty.call(changes, "labelLeader")) {
    const value = changes.labelLeader;
    if (value !== true && value !== false && value !== null && value !== undefined) {
      throw modelError("labelLeaderUnknown");
    }
    changes.labelLeader = value === true || value === false ? value : null;
  }
  // Указатель — только у комментария и только «да» или «нет». Поле у чужой
  // метки значило бы, что `markPointer` обязан разбираться, кому верить;
  // проще не дать его записать. Правится он `setMarkPointer`, а здесь стоит
  // та же стража, что у угла и поводка подписи: объект правит модель.
  if (Object.prototype.hasOwnProperty.call(changes, "pointer")) {
    const current = project.marks.find((mark) => mark.id === markId);
    if (!markIsComment(current)) throw modelError("pointerOnlyComment");
    if (changes.pointer !== true && changes.pointer !== false) throw modelError("pointerUnknown");
  }
  // Сторона открывания шторы (правка после сборки сценариев) — из списка или
  // `null`: «как открывалась до правки» (`markCurtainSide`).
  if (Object.prototype.hasOwnProperty.call(changes, "curtainSide")) {
    if (changes.curtainSide !== null && !MARK_CURTAIN_SIDES.includes(changes.curtainSide)) throw modelError("curtainSideUnknown");
  }
  // Размеры приводятся к числу или к `null` здесь — второго места, где они
  // попадают в метку, нет: `setMarkDimensions` идёт через эту же функцию.
  for (const field of MARK_DIMENSION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(changes, field)) {
      changes[field] = markDimensionValue(changes[field], field);
    }
  }
  // Отметка «Висячая» (таск 256, G397) — та же стража, что у стекла в двери
  // (`openingGlazeField`): поставить её можно только там, где её предлагают,
  // иначе в файл уехало бы то, чего рисунок не покажет. Снятая **убирает**
  // ключ: метка без отметки и метка со снятой обязаны читаться одинаково,
  // иначе упаковка дописала бы старому объекту поле, которого в нём не было.
  let unhang = false;
  if (Object.prototype.hasOwnProperty.call(changes, "hanging")) {
    if (changes.hanging === true) {
      if (!markHangingCan(project, project.marks.find((mark) => mark.id === markId))) {
        throw modelError("hangingOnlyChandelier");
      }
    } else {
      unhang = true;
      delete changes.hanging;
    }
  }
  // «В откосе» — тем же порядком: ставится только там, где откос рядом есть,
  // снятая убирает ключ.
  let unreveal = false;
  if (Object.prototype.hasOwnProperty.call(changes, "reveal")) {
    if (changes.reveal === true) {
      if (!markRevealCan(project, project.marks.find((mark) => mark.id === markId))) {
        throw modelError("revealNoOpening");
      }
    } else {
      unreveal = true;
      delete changes.reveal;
    }
  }
  // «Квадратное» зеркало — тем же порядком: ставится только там, где у
  // изображения есть квадратный вариант, снятая убирает ключ.
  let unsquare = false;
  if (Object.prototype.hasOwnProperty.call(changes, "square")) {
    if (changes.square === true) {
      if (!markSquareCan(project, project.marks.find((mark) => mark.id === markId))) {
        throw modelError("squareOnlyMirror");
      }
    } else {
      unsquare = true;
      delete changes.square;
    }
  }
  // «Светит вверх и вниз» у бра — тем же порядком: ставится только
  // светильнику на стене, снятая убирает ключ.
  let unupdown = false;
  if (Object.prototype.hasOwnProperty.call(changes, "updown")) {
    if (changes.updown === true) {
      if (!markUpdownCan(project, project.marks.find((mark) => mark.id === markId))) {
        throw modelError("updownOnlyWallLamp");
      }
    } else {
      unupdown = true;
      delete changes.updown;
    }
  }
  // Связь с вещью: одно правило на обе двери. Пустое значение — «снять», и
  // поле тогда **убирается**, а не обнуляется (G68).
  let unlink = false;
  if (Object.prototype.hasOwnProperty.call(changes, "objectId")) {
    const wanted = changes.objectId == null || changes.objectId === "" ? null : changes.objectId;
    if (wanted === null) {
      unlink = true;
      delete changes.objectId;
    } else {
      const can = markObjectCan(project, markId, wanted);
      if (!can.ok) throw modelError("markObjectRefused", { why: can.why });
      changes.objectId = wanted;
    }
  }
  const marks = project.marks.map((mark) => {
    if (mark.id !== markId) return mark;
    const next = { ...mark, ...changes };
    if (unhang) delete next.hanging;
    if (unreveal) delete next.reveal;
    if (unsquare) delete next.square;
    if (unupdown) delete next.updown;
    return unlink ? markWithoutObject(next) : next;
  });
  return { project: withProject(project, { marks }), mark: marks.find((mark) => mark.id === markId) };
}

// Счётчик не трогаем: номер остаётся дырой, чтобы распечатка не протухла.
export function deleteMark(project, markId) {
  const mark = requireMark(project, markId);
  const marks = project.marks.filter((item) => item.id !== markId);
  const groups = [];
  const dissolved = [];
  for (const group of project.groups) {
    if (!group.markIds.includes(markId)) {
      groups.push(group);
      continue;
    }
    const markIds = group.markIds.filter((id) => id !== markId);
    if (markIds.length >= 2) groups.push({ ...group, markIds });
    else dissolved.push({ ...group, markIds });
  }
  const freed = new Set(dissolved.flatMap((group) => group.markIds));
  const cleaned = marks.map((item) => (freed.has(item.id) ? { ...item, groupId: null } : item));
  // Метка ушла — и из чужих списков «чем управляет» тоже: висячая ссылка
  // доехала бы до файла и до таблицы связей.
  const gone = new Set([markId]);
  const linked = dropControls(cleaned, gone);
  const placements = dropPlacements(project, gone);
  // Привязки логики к метке уходят с ней, как единицы оборудования: стоять им
  // негде. Ссылки сценариев на метку остаются (история 1.15) — блок
  // становится красным, `validate` называет сценарий.
  return {
    project: withProject(project, { marks: linked, groups, placements, ...dropLogicBindings(project, gone) }),
    deleted: mark,
  };
}

// ——— ярус метки на плане (таск 238) ——————————————————————————————————
//
// Слова заказчика: «Порядок меток на экране (на передний план, на задний план,
// ниже, выше)». Наложение меток — дело обычное: блок розеток под выключателем,
// плашка комментария поверх знаков, метка на метке в тесном углу. До этого
// таска порядок на экране был порядком массива `project.marks` — порядком
// постановки, — и управлять им человек не мог ничем.
//
// **Порядок хранится своим полем `mark.z`, а не перестановкой массива**, и это
// решение, а не вкус. Место в массиве уже занято — его читают как «порядок
// постановки» трое, и у каждого от этого зависит не картинка, а данные:
//
//   — `marksInRoomOrder` → `compactNumbers` («Сомкнуть номера»): внутри
//     помещения номера раздаются в порядке постановки. Подними метку наверх
//     ради вида — и та же кнопка выдала бы другие номера;
//   — `marksInOrder` → `markControls`, `markControlsByChannel`,
//     `markControlledBy`, `setMarkControls`: перечень «чем управляет» хранится
//     и показывается в порядке объекта, «а не в порядке кликов». Перестановка
//     массива переписала бы этот перечень в файле;
//   — `deviceFollowers`: у меток с одним обозначением ведущая — **первая по
//     массиву**. Перестановка молча передала бы аксессуар, адрес (`aid`) и
//     свою запись `mark.device` другой метке — в имитации это другой дом.
//
// Ярус от них не зависит вовсе, миграции не требует и в старый объект не
// дописывается: поля нет — значит ярус 0.
//
// **Ноль — это верх.** Умолчание выбрано так, чтобы «без яруса» значило «как
// рисовалось до таска 238» для обоих случаев сразу: у объекта, которому
// порядок не правили, все ярусы равны и порядок остаётся порядком массива; а
// новая, скопированная и вставленная метка попадает **наверх**, как и прежде,
// — и после того, как порядок на схеме уже правили руками. Поэтому правка
// раздаёт схеме ярусы от нуля вниз (`0, -1, -2, …`), а не от нуля вверх.
export const MARK_ORDER_FRONT = "front";
export const MARK_ORDER_BACK = "back";
export const MARK_ORDER_UP = "up";
export const MARK_ORDER_DOWN = "down";

/** Четыре команды порядка — в том порядке, в каком они стоят в интерфейсе. */
export const MARK_ORDER_MOVES = [MARK_ORDER_FRONT, MARK_ORDER_UP, MARK_ORDER_DOWN, MARK_ORDER_BACK];

/**
 * Ярус метки на плане: 0 — верх, отрицательное — ниже. Чтение терпимое: поля
 * нет, оно пустое или пришло из чужого файла строкой — ярус 0.
 */
export function markZ(mark) {
  return mark && Number.isFinite(mark.z) ? mark.z : 0;
}

/**
 * Метки в порядке рисования — снизу вверх. Одно правило на всех: по нему
 * рисует `drawScheme`, по нему же ищет попадание `hitTest`, и то же самое
 * уходит в PNG, в лист ГОСТ, в печать и в архив всех схем. Разойдись они —
 * клик достался бы не той метке, которую видно сверху.
 *
 * Сортировка **устойчивая** (это требование языка с ES2019): при равных
 * ярусах порядок остаётся порядком массива, поэтому объект, которому порядок
 * не правили, рисуется ровно как рисовался.
 */
export function marksInDrawOrder(marks) {
  return (Array.isArray(marks) ? [...marks] : []).sort((first, second) => markZ(first) - markZ(second));
}

/**
 * Куда встанет выделенное: новый порядок меток схемы или `null`, если команда
 * ничего не меняет (метка и так наверху, одна на схеме, неизвестная команда).
 *
 * `options.among` — идентификаторы меток, которые человек **видит** (холст
 * передаёт видимые под фильтром). На шаг «выше»/«ниже» он влияет: шагать надо
 * через ту метку, которую видно, иначе нажатие не меняло бы на экране ничего.
 * «На передний план» и «на задний план» фильтр не слушают нарочно: они про
 * весь лист, и метка, поднятая наверх, обязана остаться наверху и после того,
 * как фильтр сняли.
 */
function markOrderPlan(project, markIds, move, options = {}) {
  const picked = [];
  for (const id of Array.isArray(markIds) ? markIds : []) {
    const mark = findMark(project, id);
    if (mark) picked.push(mark);
  }
  if (picked.length === 0) throw modelError("markNotFound");
  // Ярус — порядок на одном листе: метки чужих схем в переносе не участвуют.
  // Выделение холста всегда с одной схемы, и блок тоже; разошлись — значит
  // зовёт не холст, и чужой лист трогать нечего.
  const schemeId = picked[0].schemeId;
  const ids = new Set(picked.filter((mark) => mark.schemeId === schemeId).map((mark) => mark.id));
  const list = marksInDrawOrder(project.marks.filter((mark) => mark.schemeId === schemeId));
  const rest = list.filter((mark) => !ids.has(mark.id));
  if (rest.length === 0) return null;
  const among = Array.isArray(options.among) ? new Set(options.among) : null;
  const seen = (mark) => !among || among.has(mark.id);
  const at = new Map(rest.map((mark, index) => [mark.id, index]));
  let slot = null;
  if (move === MARK_ORDER_FRONT) slot = rest.length;
  else if (move === MARK_ORDER_BACK) slot = 0;
  else if (move === MARK_ORDER_UP || move === MARK_ORDER_DOWN) {
    const up = move === MARK_ORDER_UP;
    // Край выделенного, от которого шагаем: наверх — от верхней метки группы,
    // вниз — от нижней. Группа едет целиком и смыкается: так же, как блок
    // едет целиком на перетаскивании (G189).
    let edge = -1;
    for (let index = 0; index < list.length; index += 1) {
      if (!ids.has(list[index].id)) continue;
      if (up || edge < 0) edge = index;
    }
    let step = -1;
    for (let index = edge + (up ? 1 : -1); index >= 0 && index < list.length; index += up ? 1 : -1) {
      if (ids.has(list[index].id) || !seen(list[index])) continue;
      step = index;
      break;
    }
    if (step < 0) return null;
    slot = at.get(list[step].id) + (up ? 1 : 0);
  }
  if (slot === null) return null;
  const moving = list.filter((mark) => ids.has(mark.id));
  const arranged = [...rest.slice(0, slot), ...moving, ...rest.slice(slot)];
  return arranged.every((mark, index) => mark === list[index]) ? null : arranged;
}

/** Сделает ли команда что-нибудь: кнопка, которая ничего не меняет, гаснет. */
export function markOrderCan(project, markIds, move, options = {}) {
  try {
    return markOrderPlan(project, markIds, move, options) !== null;
  } catch {
    return false;
  }
}

/**
 * Переставить выделенные метки по ярусам: `{project, moved}`. `moved: false`
 * — команда ничего не меняет, и шага истории быть не должно.
 *
 * Ярусы раздаются **всей схеме** сразу (`0` верхней и вниз по единице):
 * плотный ряд без дыр не оставляет вопроса «а что между −1 и 0», и
 * относительный порядок тех, кого не двигали, при этом сохраняется. Ярус 0
 * поле не получает вовсе — у верхней метки оно удаляется: так объект, которому
 * порядок правили один раз, не копит `z: 0` на каждой метке.
 */
export function moveMarkOrder(project, markIds, move, options = {}) {
  const arranged = markOrderPlan(project, markIds, move, options);
  if (!arranged) return { project, moved: false };
  const top = arranged.length - 1;
  const wanted = new Map(arranged.map((mark, index) => [mark.id, index - top]));
  const marks = project.marks.map((mark) => {
    if (!wanted.has(mark.id)) return mark;
    const value = wanted.get(mark.id);
    if (markZ(mark) === value && (value !== 0 || !("z" in mark))) return mark;
    if (value === 0) {
      const { z: dropped, ...without } = mark;
      return without;
    }
    return { ...mark, z: value };
  });
  return { project: withProject(project, { marks }), moved: true };
}

// ——— копия метки —————————————————————————————————————————————————————
//
// Заказчик: «копируем тип и вставляем туда, где курсор». Тип — это минимум;
// вопрос в том, что ещё переезжает в копию, и отвечает на него сам приём, ради
// которого копируют: розетку у кровати слева копируют, чтобы поставить такую же
// справа. У этой пары одинаково не только обозначение — одинаковы «Расположение»
// («у кровати»), «Комментарий» (поле `original`, G164) и высота над
// полом. Копия без них заставляла бы вписывать всё это заново, и копировать было
// бы незачем: тип и так ставится кликом.
//
// Что в копию **не** переезжает и почему:
//   — номер: нумерация сквозная, копия — новая метка со следующим номером;
//   — блок (`groupId`): блок — это соседство на плане, а копия встаёт в другом
//     месте; пришлось бы тащить за ней и подпись-перечисление;
//   — смещение, угол и поводок подписи: они про место подписи на плане, а не
//     про метку, и в новой точке ничего не значат;
//   — помещение: его проставляет автоматика по контуру в точке вставки, и
//     чужое помещение из исходной метки было бы враньём про место;
//   — «Чем управляет»: это утверждение инженера про конкретные светильники, а
//     не свойство розетки. Копия, которая молча повторяет чужие связи, дорисует
//     в таблице то, чего никто не говорил.
//   — связь с вещью: она **в списке**, но доезжает до копии редко и нарочно.
//     Связь у вещи одна, и пока жив исходник, вещь занята — копия выходит без
//     связи (`markObjectCan` отказывает, и поле просто не ставится). А вот
//     «скопировал, удалил, вставил» — перенос прибора, и там связь доезжает:
//     вещь освободилась. Молчаливого отказа здесь бояться нечего — связь видна
//     на плане контуром вещи.
export const MARK_COPY_FIELDS = ["location", "original", "objectId", ...MARK_DIMENSION_FIELDS];

/**
 * Снимок метки для буфера обмена.
 *
 * Именно снимок, а не ссылка: между «скопировать» и «вставить» исходную метку
 * успевают удалить, сменить ей тип или уйти на другую схему — буфер это
 * переживает. В снимке лежит форма в долях плана: у точки одна вершина, у
 * линии — вся ломаная, иначе «такая же линия» получилась бы другой формы.
 */
export function markSnapshot(project, markId) {
  const mark = requireMark(project, markId);
  const snapshot = {
    typeId: mark.typeId,
    kind: mark.kind,
    points: mark.points.map((point) => ({ x: point.x, y: point.y })),
    closed: mark.closed === true,
    location: typeof mark.location === "string" ? mark.location : "",
    original: typeof mark.original === "string" ? mark.original : "",
  };
  // Связь с вещью — тем же правилом, что размеры: ключ в снимке есть всегда, а
  // «связи нет» приходит честным `null`. Снимок — это буфер обмена, а не
  // объект: в нём `null` ничего не дописывает ни одной метке, зато отсутствие
  // ключа читалось бы как `undefined` и доехало бы до копии.
  snapshot.objectId = markObjectId(mark);
  // Размеры читаются только через `markDimensions`: у метки из старого объекта
  // этих полей нет вовсе, и `undefined` в снимке доехал бы до копии.
  const sizes = markDimensions(mark);
  for (const field of MARK_DIMENSION_FIELDS) snapshot[field] = sizes[field];
  // Своя настройка устройства едет в копию (таск 01 сценариев): такой же
  // светильник с цветовой температурой рядом — та же настройка. Ключ — только
  // у метки, где она есть: копия обычной метки обязана выйти обычной.
  const device = markDeviceCopy(mark);
  if (device) snapshot.device = device;
  const owner=mountingOwnerOf(project,mark),body=mountingEntity(project,owner);
  if(body?.mounting||body?.curtainInstallation||mountingConnectionsOf(project,owner).length||mountingConnectionsOf(project,{kind:"mark",id:markId}).length){
   snapshot.installation=mountingCopySnapshot(project,owner);
   const own=mountingConnectionsOf(project,{kind:"mark",id:markId});if(own.length)snapshot.installation.connections=clone(own);
   const place=effectiveMarkPlace(project,mark);snapshot.points=clone(place.points);
   if(place.object){
    for(const field of MARK_DIMENSION_FIELDS)snapshot[field]=place.sizes[field];
    const g=effectiveMarkGeometry(project,mark);
    if(snapshot.installation.mounting)snapshot.installation.mounting.turnDeg=(snapshot.installation.mounting.turnDeg||0)+(body.turnDeg||0);
    else if(g.frame.origin)snapshot.installation.mounting={host:{kind:"free"},orientation:g.orientation,turnDeg:Math.atan2(g.frame.x.y,g.frame.x.x)*180/Math.PI,position:{xMm:g.pointMm.x,yMm:g.pointMm.y},elevation:{reference:"floor",anchor:"center",offsetMm:g.centerMm},source:"manual"};
   }
  }
  return snapshot;
}

/**
 * Форма метки, перенесённая так, чтобы первая вершина легла в `point`.
 *
 * Сдвиг общий на все вершины и подрезан по краям плана целиком: подрезать
 * каждую вершину порознь значило бы смять ломаную — лента по периметру комнаты,
 * вставленная у края, вышла бы другой формы.
 */
function markShapeAt(points, point) {
  const shape = normalizePoints(points);
  const target = { x: Number(point && point.x), y: Number(point && point.y) };
  if (!Number.isFinite(target.x) || !Number.isFinite(target.y)) throw modelError("noPoints");
  const from = shape[0];
  const xs = shape.map((item) => item.x);
  const ys = shape.map((item) => item.y);
  const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), target.x - from.x));
  const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), target.y - from.y));
  return shape.map((item) => ({ x: item.x + dx, y: item.y + dy }));
}

/**
 * Поставить копию из снимка: та же метка со следующим номером, первая вершина
 * в точке `point`.
 *
 * Схема берётся от вызывающего, а не из снимка: копию ставят и на другой лист.
 */
export function pasteMark(project, snapshot, { schemeId, point } = {}) {
  if (!snapshot || typeof snapshot !== "object") throw modelError("nothingToPaste");
  requireScheme(project, schemeId);
  requireType(project, snapshot.typeId);
  const shape = markShapeAt(snapshot.points, point);
  // Вид копии — вид исходной метки: копия комментария обязана остаться
  // комментарием, иначе текст плашки уехал бы в поле розетки.
  const kind = MARK_KINDS.includes(snapshot.kind) ? snapshot.kind : "point";
  const result = addMark(project, {
    schemeId,
    typeId: snapshot.typeId,
    kind,
    points: shape,
    // Метка «одна на блок» держит несколько точек одним номером — копия обязана
    // остаться одной меткой, а не рассыпаться на три самостоятельных.
    blockMode: kind === "point" && shape.length > 1 ? "single" : undefined,
  });
  // Правятся только поля, в которых что-то есть: копия метки без расположения
  // и размеров обязана получиться такой же, как метка, поставленная кликом.
  const patch = {};
  if (kind === "line" && snapshot.closed === true) patch.closed = true;
  for (const field of MARK_COPY_FIELDS) {
    const value = snapshot[field];
    if (value === null || value === undefined || value === "") continue;
    // Вещь занята исходником — копия выходит без связи, и это не отказ, а
    // правило: связь у вещи одна.
    if (field === "objectId" && !markObjectCan(result.project, result.mark.id, value).ok) continue;
    patch[field] = value;
  }
  // Про зажим у вставки своего слова нет, и оно ей не нужно: `markShapeAt`
  // двигает **всю** копию целиком, пока она не войдёт в план, — правило
  // старше таска 222 и лучше поточечного зажима, потому что не плющит форму.
  let pasted = result;
  if (Object.keys(patch).length > 0) pasted = updateMark(result.project, result.mark.id, patch);
  if (deviceObject(snapshot.device)) {
    const own = {};
    for (const key of DEVICE_PROFILE_KEYS) if (deviceHas(snapshot.device, key)) own[key] = snapshot.device[key];
    if (Object.keys(own).length > 0) pasted = setMarkDevice(pasted.project, pasted.mark.id, own);
  }
  if(snapshot.installation){
    const linked=markPlace(pasted.project,pasted.mark).object;
    const from=snapshot.installation.pointMm,to=linked?effectiveMarkGeometry(pasted.project,pasted.mark).pointMm:planFractionToMm(pasted.project,schemeId,shape[0]);
    const installation=linked?{...snapshot.installation,mounting:null,curtainInstallation:null}:snapshot.installation;
    const q=mountingCopyTo(pasted.project,installation,{kind:"mark",id:pasted.mark.id},from&&to?{x:to.x-from.x,y:to.y-from.y}:{x:0,y:0});
    pasted={project:q,mark:findMark(q,pasted.mark.id)};
  }
  return { project: pasted.project, mark: pasted.mark };
}

// ——— поиск по объекту ————————————————————————————————————————————————
//
// Ищем по всему объекту, а не по открытой схеме: «где Р14» — вопрос про дом,
// а не про лист. Четыре поля, которые человек и держит в голове: обозначение,
// расположение словами, обозначение из оригинального проекта и помещение.
// Помещение отдельной строкой не выдаётся: выбор строки ведёт к метке, и
// «показать метки комнаты» — это просто её метки в списке.
const SEARCH_FIELDS = [
  { field: "label", rank: 0 },
  { field: "location", rank: 3 },
  { field: "original", rank: 6 },
  { field: "room", rank: 9 },
];

export function searchProject(project, query, { comments = true } = {}) {
  const needle = String(query == null ? "" : query).trim().toLowerCase();
  if (!project || needle === "") return [];
  const order = new Map(schemesInOrder(project).map((scheme, index) => [scheme.id, index]));
  const last = order.size;
  const rows = [];
  for (const mark of project.marks) {
    const room = mark.roomId ? findRoom(project, mark.roomId) : null;
    const values = {
      label: labelOf(project, mark.id) || "",
      location: mark.location || "",
      original: comments ? mark.original || "" : "",
      room: room ? room.name : "",
    };
    let best = null;
    for (const item of SEARCH_FIELDS) {
      const value = values[item.field];
      const lower = value.toLowerCase();
      // С начала слова, а не серединой строки (`queryHit`, находка 7): «в» в
      // поиске шапки поднимало весь свет — ровно то, что в окне связей уже
      // признали бедой и починили.
      if (!lower || !queryHit(lower, needle)) continue;
      // Точное совпадение сильнее начала строки, начало — сильнее середины.
      const closeness = lower === needle ? 0 : lower.startsWith(needle) ? 1 : 2;
      const rank = item.rank + closeness;
      if (!best || rank < best.rank) best = { field: item.field, rank, value };
    }
    if (!best) continue;
    const type = findType(project, mark.typeId);
    const scheme = findScheme(project, mark.schemeId);
    rows.push({
      markId: mark.id,
      schemeId: mark.schemeId,
      schemeName: scheme ? scheme.name : "",
      typeId: mark.typeId,
      typeName: type ? type.name : "",
      roomName: room ? room.name : "",
      label: values.label,
      field: best.field,
      value: best.value,
      rank: best.rank,
      order: order.has(mark.schemeId) ? order.get(mark.schemeId) : last,
    });
  }
  return rows.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.order !== b.order) return a.order - b.order;
    return a.label.localeCompare(b.label, "ru", { numeric: true });
  });
}

// ——— нумерация ———————————————————————————————————————————————————————

// Верхняя граница ручного номера: опечатка в поле не должна унести счётчик типа
// в тысячи и выдать следующей метке Т100001.
export const MARK_NUMBER_MAX = 9999;

function normalizeNumber(value) {
  const number = typeof value === "string" ? Number(value.trim()) : Number(value);
  if (!Number.isInteger(number) || number < 1) throw modelError("badNumber");
  if (number > MARK_NUMBER_MAX) throw modelError("numberTooBig", { max: MARK_NUMBER_MAX });
  return number;
}

// Номер ставится руками: несколько одинаковых светильников, подключённых к одной
// группе, носят на схеме один номер — Т1, Т1, Т1. Повтор здесь приём, а не
// ошибка, поэтому он не запрещён; видимым его делает `validate`.
export function setMarkNumber(project, markId, number) {
  const mark = requireMark(project, markId);
  const value = normalizeNumber(number);
  if (mark.number === value) return { project, mark };
  const marks = project.marks.map((item) => (item.id === markId ? { ...item, number: value } : item));
  // Счётчик не опускается ниже занятого номера: следующая новая метка типа
  // должна получить свободный номер, а не повторить поставленный вручную.
  const type = findType(project, mark.typeId);
  const counters = type
    ? { ...project.counters, [type.code]: Math.max(project.counters[type.code] || 0, value) }
    : project.counters;
  return { project: withProject(project, { marks, counters }), mark: marks.find((item) => item.id === markId) };
}

/**
 * Свободный номер типа — следующий за наибольшим занятым и за счётчиком: тот
 * самый, что достался бы новой метке этого типа.
 *
 * Выбор между «следующий за наибольшим» и «первая дыра в ряду» решён в пользу
 * первого, и это не вкус:
 *
 * - **Дыра — не свободное место.** ADR 003 отдельно отверг переиспользование
 *   освободившихся номеров: Т7 удалённой метки уже назван вслух, напечатан на
 *   распечатке и написан в чужом письме. Займи его вторая точка — и старая
 *   бумага начинает врать молча.
 * - **Одно правило на всю сборку.** Постановка метки (`nextNumber`), смена
 *   типа и разведение номеров при слиянии (`mergeNumbers`) ищут свободный
 *   номер вверх от счётчика. Кнопка с другим правилом поссорила бы их между
 *   собой: «свободный» значило бы в разных местах разное.
 * - **«Рядом» — это и есть «следующий».** Отделяют метку из группы, которую
 *   только что поставили, а она стоит у головы нумерации: Т13 ×3 отпускает
 *   метку на Т14 — соседний номер, видный в таблице тут же. Первая дыра увела
 *   бы её на Т2 — вниз через всю таблицу и на номер, который когда-то значил
 *   другую точку.
 *
 * Цена решения: нумерация растёт, дыры остаются дырами. Смыкает их отдельная
 * ручная команда — ровно как задумано в ADR 003.
 */
export function freeMarkNumber(project, typeId) {
  const type = requireType(project, typeId);
  const number = nextNumber(project, project.counters, type.code);
  // Потолок тот же, что у ручного номера: выдать то, чего руками не поставить,
  // кнопка не вправе.
  if (number > MARK_NUMBER_MAX) throw modelError("noFreeNumber", { max: MARK_NUMBER_MAX });
  return number;
}

/**
 * Отделить метку от одинаковых: номер, которого у её типа ещё не было.
 *
 * Повтор номера — приём заказчика (три светильника под одним Т13 — одна
 * позиция в его учёте), но иногда одну метку из группы надо отделить. Искать
 * свободный номер глазами по таблице для этого не нужно.
 *
 * Поверх `setMarkNumber`, а не мимо неё: счётчик типа двигается тем же
 * правилом, а принятое «так и задумано» остаётся на месте. Оставшиеся метки
 * своего номера не меняют, ключ принятия (`repeatedNumber:<typeId>#<номер>`)
 * тот же — вопрос, на который уже ответили, не задаётся заново, и ответ не
 * теряется. Из трёх меток остаётся две — повтор никуда не делся, только стал
 * меньше.
 */
export function setMarkFreeNumber(project, markId) {
  const mark = requireMark(project, markId);
  return setMarkNumber(project, markId, freeMarkNumber(project, mark.typeId));
}

// Порядок обхода: схемы по order, внутри схемы — порядок постановки меток.
function marksInOrder(project, filter) {
  const schemeOrder = new Map(schemesInOrder(project).map((scheme, index) => [scheme.id, index]));
  return project.marks
    .map((mark, index) => ({ mark, index }))
    .filter((item) => (filter ? filter(item.mark) : true))
    .sort((a, b) => {
      const orderA = schemeOrder.has(a.mark.schemeId) ? schemeOrder.get(a.mark.schemeId) : Number.MAX_SAFE_INTEGER;
      const orderB = schemeOrder.has(b.mark.schemeId) ? schemeOrder.get(b.mark.schemeId) : Number.MAX_SAFE_INTEGER;
      return orderA === orderB ? a.index - b.index : orderA - orderB;
    })
    .map((item) => item.mark);
}

/**
 * Порядок смыкания номеров: **схема → помещение → порядок постановки**.
 *
 * Слова заказчика: «„Сомкнуть номера“ — сделай что бы метки расположенные
 * подряд были в одном помещении. То есть не просто рандомно по объекту, а то
 * сперва по одному помещению, потом по другому, и все метки так в одном
 * порядке». Раздача номеров по одному порядку постановки давала Т1 в спальне,
 * Т2 в коридоре, Т3 снова в спальне — по такой распечатке ходить нельзя.
 *
 * **Порядок помещений — их порядок в объекте** (`roomsInOrder`): этот список у
 * пользователя перед глазами и правится им же. Алфавит и «по числу меток» были
 * бы нашим порядком, а не его.
 *
 * **Схема остаётся старшим ключом.** Помещение в модели принадлежит объекту, а
 * не листу, и у сложенного руками объекта одна комната может оказаться на двух
 * этажах. Пусти помещение вперёд схемы — и на первом листе пошло бы «Т1, Т2,
 * Т3, Т5»: Т4 уехал бы на второй этаж. А лист читают целиком: и таблица меток,
 * и список сбоку, и легенда идут схема за схемой. Поэтому на каждом листе ряд
 * остаётся сплошным, а комнаты внутри листа идут в порядке списка помещений.
 * Цена решения одна: комната, размеченная на двух листах, получает два ряда
 * номеров — и это честно, они на разных листах.
 *
 * **Внутри помещения порядок не трогается** — он остаётся тем же порядком
 * постановки, что и был. Смыкание это команда про **дыры** в нумерации, а
 * пользователь просил про **группировку**; перекладывать метки внутри комнаты
 * слева направо значило бы сделать заодно то, чего не просили, и заплатить
 * дважды: такой порядок зависит от того, как повёрнут и обрезан план (тот же
 * объект после поворота ответил бы иначе), а у линии и у блока «где метка» не
 * одно число, и ради сортировки пришлось бы завести второе определение места.
 * Маршрут по комнате — это отдельная команда, и заводить её надо вслух.
 *
 * **Метка без помещения идёт в конец** — за всеми комнатами, как «Без
 * помещения» в таблицах. Такая метка чаще всего ещё не разобрана, и хвостом
 * это видно; поставь её в начало — и номера всех комнат сдвинулись бы из-за
 * недоделки. Туда же попадает метка, чьё помещение удалили: ссылка в никуда
 * — это «без помещения», и `validate` о ней говорит отдельно.
 */
export function marksInRoomOrder(project, filter) {
  const schemeOrder = new Map(schemesInOrder(project).map((scheme, index) => [scheme.id, index]));
  const roomOrder = new Map(roomsInOrder(project).map((room, index) => [room.id, index]));
  const at = (order, key) => (key && order.has(key) ? order.get(key) : Number.MAX_SAFE_INTEGER);
  return project.marks
    .map((mark, index) => ({ mark, index }))
    .filter((item) => (filter ? filter(item.mark) : true))
    .sort(
      (a, b) =>
        at(schemeOrder, a.mark.schemeId) - at(schemeOrder, b.mark.schemeId) ||
        at(roomOrder, a.mark.roomId) - at(roomOrder, b.mark.roomId) ||
        a.index - b.index,
    )
    .map((item) => item.mark);
}

// Возвращает список замен и уже уплотнённый объект; применять или нет —
// решает вызывающий: исходный project не меняется.
export function compactNumbers(project, typeId) {
  const type = requireType(project, typeId);
  const ordered = marksInRoomOrder(project, (mark) => mark.typeId === typeId);
  const changes = [];
  const numbers = new Map();
  // Номер выдаётся не метке, а номеру: первое появление старого номера в порядке
  // обхода забирает следующий свободный, а всякий его повтор получает тот же
  // новый. Так намеренный повтор (три светильника одной группы — Т1) переживает
  // уплотнение, а ряд номеров смыкается без дыр.
  const renumbered = new Map();
  for (const mark of ordered) {
    let number = renumbered.get(mark.number);
    if (number === undefined) {
      number = renumbered.size + 1;
      renumbered.set(mark.number, number);
    }
    numbers.set(mark.id, number);
    if (mark.number !== number) {
      changes.push({
        markId: mark.id,
        code: type.code,
        from: mark.number,
        to: number,
        fromLabel: type.code + mark.number,
        toLabel: type.code + number,
      });
    }
  }
  const marks = project.marks.map((mark) =>
    numbers.has(mark.id) ? { ...mark, number: numbers.get(mark.id) } : mark,
  );
  const counters = { ...project.counters, [type.code]: renumbered.size };
  // Принятое «так и задумано» переезжает на новый номер здесь же: ответ на
  // «Т4 повторяется намеренно» обязан пережить смыкание, иначе он повиснет на
  // номере, которого больше нет, а на Т2 тот же вопрос задастся заново. Одна
  // операция — один шаг истории: отмена возвращает и номера, и принятия.
  const accepted = renumberAccepted(project, typeId, type.code, renumbered);
  const patch = { marks, counters };
  if (accepted) patch.accepted = accepted;
  return { changes, project: withProject(project, patch) };
}

/**
 * Уплотнение по всем типам разом. Правил своих нет ни одного: считает та же
 * `compactNumbers`, тип за типом по накапливающемуся объекту, — иначе окно
 * обещало бы одно, а команда делала другое.
 *
 * Тип без дыр не трогается вовсе: его нет ни в ответе, ни в объекте. Это
 * важнее, чем кажется, — `compactNumbers` заодно подтягивает счётчик типа, и
 * прогон по всем типам «на всякий случай» сбросил бы счётчики там, где
 * пользователь ничего не просил.
 *
 * Порядок — справочника (`typesInOrder`), тот же, что у легенды и таблиц.
 * Возвращает `{project, groups:[{typeId, code, name, changes}], changes}`;
 * когда уплотнять нечего, `project` — тот же объект, что пришёл.
 */
export function compactAllNumbers(project) {
  const groups = [];
  let next = project;
  let changes = 0;
  for (const { types } of typesInOrder(project)) {
    // «Сомкнуть у всех» идёт по обычным типам (G167): номер комментария не
    // видно ни на плане, ни в листах, и список замен «Коммент3 → Коммент1»
    // пользователю сверять не с чем. Нумерация комментария от этого не
    // ломается — она сквозная по своему коду и с чужой не пересекается.
    for (const type of listedTypes(project, types)) {
      const result = compactNumbers(next, type.id);
      if (result.changes.length === 0) continue;
      next = result.project;
      groups.push({ typeId: type.id, code: type.code, name: type.name, changes: result.changes });
      changes += result.changes.length;
    }
  }
  return { project: changes === 0 ? project : next, groups, changes };
}

// Повторяющиеся обозначения: метки одного типа с одним номером. Повтор
// разрешён — три точечных светильника одной группы носят Т1, — но собирается
// сюда, чтобы список меток и `validate` показали его, а случайный дубль не
// остался незамеченным. Порядок — порядок справочника, потом номер.
export function repeatedNumbers(project) {
  const order = new Map();
  let index = 0;
  for (const { types } of typesInOrder(project)) for (const type of types) order.set(type.id, index++);
  const rank = (typeId) => (order.has(typeId) ? order.get(typeId) : Number.MAX_SAFE_INTEGER);

  const byNumber = new Map();
  // Комментарии в проверку дублей не идут (G167): их номер нигде не виден —
  // ни на плане (там текст плашки), ни в списке, ни в листах, — и
  // предупреждение о повторе невидимого номера было бы шумом.
  for (const mark of listedMarks(project.marks)) {
    const type = findType(project, mark.typeId);
    if (!type) continue;
    const key = mark.typeId + "#" + mark.number;
    let item = byNumber.get(key);
    if (!item) {
      item = { typeId: type.id, code: type.code, number: mark.number, label: type.code + mark.number, markIds: [] };
      byNumber.set(key, item);
    }
    item.markIds.push(mark.id);
  }
  return [...byNumber.values()]
    .filter((item) => item.markIds.length > 1)
    .map((item) => ({ ...item, count: item.markIds.length }))
    .sort((a, b) => (rank(a.typeId) === rank(b.typeId) ? a.number - b.number : rank(a.typeId) - rank(b.typeId)));
}

// Новый номер по новому типу; старый номер остаётся дырой.
//
// Сменить тип можно только внутри вида метки — слова заказчика: «у метки если
// тип линия, то только на другой тип линии можно сменить, а точки только на
// другой тип с типом точка». Точка, которой достался линейный тип, рисовалась
// бы точкой с начертанием вместо фигуры, а нарисованная ломаная — линией с
// формой, которую негде показать. Правило живёт здесь, а не в окне выбора:
// окно уже показывает только свой вид, но правку объекта стережёт модель.
// Метка прежнего объекта, у которой вид разошёлся с типом (тип точечный,
// а метка нарисована линией), под это правило не попадает: у неё меняется
// именно тип, и разрешены ей линейные — те, что подходят самой метке.
export function changeMarkType(project, markId, typeId) {
  const mark = requireMark(project, markId);
  const type = requireType(project, typeId);
  if (mark.typeId === typeId) return { project, mark };
  const kind = MARK_KINDS.includes(mark.kind) ? mark.kind : "point";
  if (typeKindOf(project, typeId) !== kind) {
    if (kind === "line") throw modelError("typeKindNotLine", { code: type.code });
    // Комментарий меняется только на другой комментарий: плашку нельзя
    // превратить в знак, не выбросив её текст, а знак в плашку — не выдумав
    // текста. Обратная сторона того же правила: обычной метке комментарий тоже
    // не достанется.
    if (kind === MARK_KIND_COMMENT) throw modelError("typeKindNotComment", { code: type.code });
    throw modelError("typeKindNotPoint", { code: type.code });
  }
  const counters = { ...project.counters };
  const number = nextNumber(project, counters, type.code);
  counters[type.code] = number;
  // Своя настройка устройства была настройкой прежнего устройства (история
  // 1.14): метка берёт профиль нового типа. Ctrl+Z возвращает её целиком —
  // шаг истории хранит объект до правки.
  const marks = project.marks.map((item) =>
    item.id === markId ? markWithoutOwnDevice({ ...item, typeId, number }) : item,
  );
  return { project: followServiceRefs(project, withProject(project, { marks, counters })), mark: marks.find((m) => m.id === markId) };
}

// ——— справочник ———————————————————————————————————————————————————————

/**
 * Годится ли строка в код типа: тот же разбор, что у `addType` и `updateType`
 * (буквы, длина, занятость), только ошибка возвращается, а не бросается.
 * Это единственный ответ на вопрос во всей сборке — панелям своей копии
 * правила держать нельзя: прежняя копия в окне выбора типа пережила снятие
 * предела в две буквы и отказывалась заводить длинные коды.
 */
export function codeProblem(project, code, exceptTypeId) {
  try {
    normalizeCode(code, project, exceptTypeId);
    return null;
  } catch (failure) {
    return failure;
  }
}

function normalizeCode(code, project, exceptTypeId) {
  const value = String(code == null ? "" : code).trim();
  const limit = { max: CODE_MAX_LENGTH };
  if (!value) throw modelError("codeRequired", limit);
  if ([...value].length > CODE_MAX_LENGTH) throw modelError("codeTooLong", limit);
  if (!/^[A-Za-zА-Яа-яЁё]+$/u.test(value)) throw modelError("codeLetters", limit);
  // Код встроенного комментария занят, хотя строки в справочнике нет: счётчик
  // номеров ведётся на код, и второй тип с тем же кодом поделил бы с плашками
  // одну нумерацию.
  if (value.toUpperCase() === commentCodeOf(project).toUpperCase()) {
    throw modelError("codeTaken", { code: value });
  }
  const taken = project.markTypes.some(
    (type) => type.id !== exceptTypeId && type.code.toUpperCase() === value.toUpperCase(),
  );
  if (taken) throw modelError("codeTaken", { code: value });
  return value;
}

function normalizeName(name) {
  const value = String(name == null ? "" : name).trim();
  if (!value) throw modelError("nameRequired");
  return value;
}

function checkShape(shape, { allowNull }) {
  if (shape == null) {
    if (allowNull) return null;
    throw modelError("unknownShape");
  }
  if (!SHAPE_NAMES.includes(shape)) throw modelError("unknownShape");
  return shape;
}

function checkLineStyle(style, { allowNull }) {
  if (style == null) {
    if (allowNull) return null;
    throw modelError("lineStyleUnknown");
  }
  if (!LINE_STYLES.includes(style)) throw modelError("lineStyleUnknown");
  return style;
}

function checkBlockMode(mode) {
  if (!BLOCK_MODES.includes(mode)) throw modelError("unknownBlockMode");
  return mode;
}

// Вид типа: точка или линия. Значения те же, что у метки (`MARK_KINDS`), и
// это не совпадение — вид типа говорит, какие метки этим типом ставятся.
function checkTypeKind(kind) {
  if (!MARK_KINDS.includes(kind)) throw modelError("unknownKind");
  return kind;
}

// Число каналов на запись. Пустое поле справочника — один канал: у типа
// каналов не бывает ноль, а «не знаю» здесь означает «один».
function checkChannels(value) {
  if (value === null || value === undefined || value === "") return TYPE_CHANNELS_DEFAULT;
  const number = typeof value === "string" ? Number(value.trim()) : value;
  if (!Number.isInteger(number) || number < 1 || number > TYPE_CHANNELS_MAX) {
    throw modelError("channelsInvalid", { max: TYPE_CHANNELS_MAX });
  }
  return number;
}

/**
 * Сколько каналов у типа. У типа объекта прежнего формата поля нет — это один
 * канал, и окно «Чем управляет» у такого типа выглядит ровно как раньше.
 * Считать это самому нельзя: разойдись справочник с окном — канал спрашивали
 * бы там, где его негде показать.
 */
export function typeChannels(project, typeId) {
  const type = findType(project, typeId);
  const value = type ? type.channels : null;
  return Number.isInteger(value) && value >= 1 ? value : TYPE_CHANNELS_DEFAULT;
}

export function addType(
  project,
  {
    code,
    name,
    categoryId,
    shape = null,
    lineStyle = null,
    blockMode = "each",
    kind = "point",
    channels = TYPE_CHANNELS_DEFAULT,
    view = null,
    device,
  } = {},
) {
  const mint = idMint(project);
  const type = {
    id: mint.next("markTypes"),
    categoryId,
    code: normalizeCode(code, project),
    name: normalizeName(name),
    // Вид типа: у точечного выбирается фигура, у линейного — начертание.
    // Умолчание — точка: их в разы больше, и заведённый руками тип почти
    // всегда точечный.
    kind: checkTypeKind(kind),
    shape: checkShape(shape, { allowNull: true }),
    lineStyle: checkLineStyle(lineStyle, { allowNull: true }),
    blockMode: checkBlockMode(blockMode),
    // Каналов у заведённого руками типа один: клавиша, выход, кнопка — их
    // число знает только пользователь, и умолчание не должно за него гадать.
    channels: checkChannels(channels),
    order: project.markTypes.length,
  };
  // Имя изображения — только там, где его назвали: тип, заведённый руками,
  // приходит к изображению по знаку и поля не получает вовсе (таск 218).
  // Незнакомое имя — отказ, а не тихое `undefined`: его приносит сохранённый
  // шаблон, и молча оставленное поле не рисовало бы ничего.
  if (view !== null && view !== undefined && view !== "") {
    if (!objectViewByName(view)) throw modelError("unknownView");
    type.view = String(view);
  }
  // Профиль устройства — только там, где его задали (таск 01 сценариев): тип
  // без поля выводит профиль сам, и пустого поля в объекте быть не должно.
  // `null` — «без устройства», объект — профиль; мусор — отказ вслух.
  const record = deviceRecordFromEdit(device);
  if (record !== undefined) type.device = record;
  if (!findCategory(project, categoryId)) throw modelError("categoryNotFound");
  return {
    project: withProject(project, { markTypes: [...project.markTypes, type], counters: mint.counters }),
    type,
  };
}

export function updateType(project, typeId, patch = {}) {
  const current = requireType(project, typeId);
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "code")) next.code = normalizeCode(patch.code, project, typeId);
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "shape")) next.shape = checkShape(patch.shape, { allowNull: true });
  if (Object.prototype.hasOwnProperty.call(patch, "lineStyle")) {
    next.lineStyle = checkLineStyle(patch.lineStyle, { allowNull: true });
  }
  if (Object.prototype.hasOwnProperty.call(patch, "blockMode")) next.blockMode = checkBlockMode(patch.blockMode);
  // Число каналов уменьшают так же легко, как увеличивают, и связи на
  // отпавшем канале при этом остаются: терять их молча нельзя — о них говорит
  // `validate` предупреждением, а решает пользователь.
  if (Object.prototype.hasOwnProperty.call(patch, "channels")) next.channels = checkChannels(patch.channels);
  // Вид, выбранный руками, больше не догадка: отметка снимается, и тип уходит
  // из списка на правку — даже если пользователь подтвердил то же самое.
  if (Object.prototype.hasOwnProperty.call(patch, "kind")) {
    next.kind = checkTypeKind(patch.kind);
    delete next.kindGuessed;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "categoryId")) {
    if (!findCategory(project, patch.categoryId)) throw modelError("categoryNotFound");
    next.categoryId = patch.categoryId;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "order")) next.order = patch.order;
  // Профиль устройства — по правилу `setTypeDevice`: `undefined` снимает своё,
  // `null` — «без устройства».
  if (Object.prototype.hasOwnProperty.call(patch, "device")) {
    const record = deviceRecordFromEdit(patch.device);
    if (record === undefined) delete next.device;
    else next.device = record;
  } else if (next.code !== current.code && typeDeviceRecord(current) === null && typeId !== COMMENT_TYPE_ID) {
    // Профиль без своей записи выводится по коду: новый код таблице незнаком
    // (Т→ТЛ), и смена кода молча сняла бы аксессуар у всех меток типа. Вид,
    // который давал прежний код, записывается в тип этой же командой — сервисы
    // и адреса `aid.sid` меток остаются прежними.
    const derived = deviceKindForTemplateCode(current.code);
    if (derived && derived !== DEVICE_KIND_NONE) next.device = { kind: derived };
  }

  const markTypes = project.markTypes.map((type) => (type.id === typeId ? next : type));
  let counters = project.counters;
  if (next.code !== current.code) {
    counters = { ...counters };
    const carried = counters[current.code] || 0;
    counters[next.code] = Math.max(counters[next.code] || 0, carried);
    delete counters[current.code];
  }
  return { project: followServiceRefs(project, withProject(project, { markTypes, counters })), type: next };
}

export function deleteType(project, typeId) {
  const type = requireType(project, typeId);
  const used = project.marks.filter((mark) => mark.typeId === typeId).length;
  if (used > 0) throw modelError("typeHasMarks", { code: type.code, count: used });
  const markTypes = project.markTypes
    .filter((item) => item.id !== typeId)
    .map((item, index) => ({ ...item, order: index }));
  return { project: withProject(project, { markTypes }), deleted: type };
}

export function addCategory(project, { name, color, shape, lineStyle = null } = {}) {
  const mint = idMint(project);
  const category = {
    id: mint.next("categories"),
    name: normalizeName(name),
    color: String(color || FALLBACK_COLOR),
    shape: checkShape(shape, { allowNull: false }),
    lineStyle: checkLineStyle(lineStyle, { allowNull: true }),
    order: project.categories.length,
  };
  return {
    project: withProject(project, { categories: [...project.categories, category], counters: mint.counters }),
    category,
  };
}

export function updateCategory(project, categoryId, patch = {}) {
  const current = findCategory(project, categoryId);
  if (!current) throw modelError("categoryNotFound");
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "color")) next.color = String(patch.color);
  if (Object.prototype.hasOwnProperty.call(patch, "shape")) next.shape = checkShape(patch.shape, { allowNull: false });
  if (Object.prototype.hasOwnProperty.call(patch, "lineStyle")) {
    next.lineStyle = checkLineStyle(patch.lineStyle, { allowNull: true });
  }
  if (Object.prototype.hasOwnProperty.call(patch, "order")) next.order = patch.order;
  const categories = project.categories.map((item) => (item.id === categoryId ? next : item));
  return { project: withProject(project, { categories }), category: next };
}

export function deleteCategory(project, categoryId) {
  const current = findCategory(project, categoryId);
  if (!current) throw modelError("categoryNotFound");
  if (project.markTypes.some((type) => type.categoryId === categoryId)) throw modelError("categoryHasTypes");
  const categories = project.categories
    .filter((item) => item.id !== categoryId)
    .map((item, index) => ({ ...item, order: index }));
  return { project: withProject(project, { categories }), deleted: current };
}

// ——— общая база типов ————————————————————————————————————————————————
//
// Справочник у каждого объекта свой, и это правильно: на одном объекте «Р» —
// розетка, на другом её вовсе нет. Но когда в стартовый справочник добавляется
// новый тип (проходной переключатель, вывод витой пары, целая категория
// датчиков), уже размеченные объекты о нём не узнают: единственным путём был
// возврат к стандартному шаблону, а он стирает и правки пользователя.
//
// Отсюда общая база: встроенный `defaultTemplate()` плюс сохранённый
// пользователем шаблон, объединённые по коду. Один и тот же код в обоих —
// побеждает сохранённый: его правили руками. Позиция строки при этом остаётся
// от встроенного справочника, чтобы привычный порядок не перетасовывался.
//
// Хранилища модель не знает: шаблон достаёт и передаёт сюда панель.

// Ключ строки общей базы — код в верхнем регистре и без краёв. Это ключ
// строки, а **не** правило занятости кода: занятость спрашивается у
// `codeProblem`, чтобы правило кода во всей сборке оставалось одно. Своя копия
// правила здесь молча разошлась бы с `addType` — и окно предлагало бы то,
// чего справочник не примет.
function catalogRowKey(code) {
  return String(code == null ? "" : code).trim().toUpperCase();
}

function catalogSources(templates) {
  const extra = Array.isArray(templates) ? templates : templates ? [templates] : [];
  return [defaultTemplate(), ...extra].filter(
    (source) => source && Array.isArray(source.categories) && Array.isArray(source.markTypes),
  );
}

// Слияние источников в одну базу. `Map.set` по существующему ключу меняет
// значение, но не место — отсюда и правило «позиция от первого источника,
// содержимое от последнего». Форма, начертание, режим блока и цвет сверяются
// со списками модели: шаблон мог быть сохранён давно, а неизвестное значение
// объект бы не принял. Код при этом не правится: негодный код — негодная
// строка целиком, и её судьбу решает `codeProblem`, а не догадка о том, что
// пользователь имел в виду.
function catalogMerge(templates) {
  const categories = new Map();
  const types = new Map();
  for (const source of catalogSources(templates)) {
    const byId = new Map(source.categories.map((category) => [category.id, category]));
    for (const category of source.categories) {
      const key = categoryNameKey(category.name);
      if (!key) continue;
      categories.set(key, {
        name: String(category.name).trim(),
        color: normalizeColor(category.color, FALLBACK_COLOR),
        shape: SHAPE_NAMES.includes(category.shape) ? category.shape : SHAPE_PALETTE[0],
        lineStyle: LINE_STYLES.includes(category.lineStyle) ? category.lineStyle : null,
      });
    }
    for (const type of source.markTypes) {
      const key = catalogRowKey(type.code);
      const category = byId.get(type.categoryId);
      const categoryKey = category ? categoryNameKey(category.name) : "";
      if (!key || !categoryKey) continue;
      const code = String(type.code).trim();
      types.set(key, {
        key,
        code,
        name: String(type.name == null ? "" : type.name).trim() || code,
        // Шаблон мог быть сохранён до того, как у типа появился вид: без
        // умолчания строка базы приехала бы в справочник с пустым полем.
        kind: MARK_KINDS.includes(type.kind) ? type.kind : "point",
        shape: SHAPE_NAMES.includes(type.shape) ? type.shape : null,
        lineStyle: LINE_STYLES.includes(type.lineStyle) ? type.lineStyle : null,
        blockMode: BLOCK_MODES.includes(type.blockMode) ? type.blockMode : BLOCK_MODES[0],
        // Каналы едут из общей базы вместе с типом: ВВ, взятый из неё, — это
        // двухклавишный выключатель, а не «такой же, но без клавиш». Шаблон
        // мог быть сохранён до появления каналов — тогда их один.
        channels:
          Number.isInteger(type.channels) && type.channels >= 1 ? Math.min(type.channels, TYPE_CHANNELS_MAX) : TYPE_CHANNELS_DEFAULT,
        // Имя изображения едет из общей базы вместе с типом (таск 218): ЛЮ,
        // взятая из неё, — это люстра, а не «такая же, но шайбой». До этого
        // таска имя оставалось дома, и единственной дверью к изображению был
        // знак — поэтому у телевизора и полотенцесушителя знак и ведёт на их
        // изображение (таск 186). Эта дверь не закрывается: она работает и
        // для того, кто поменяет знак своему телевизору.
        //
        // Имя сверяется с реестром: шаблон мог быть сохранён давно, а
        // изображение — переименовано.
        view: objectViewByName(typeObjectView(type)) ? typeObjectView(type) : null,
        // Профиль устройства едет из общей базы вместе с типом — но только
        // свой, заданный руками в сохранённом шаблоне: встроенный справочник
        // профилей не пишет, они выводятся по коду и у добавленного типа.
        device: typeDeviceRecord(type),
        categoryKey,
      });
    }
  }
  return { categories, types };
}

// Объект, по которому спрашивают правило кода: `codeProblem` смотрит в
// `markTypes`, и объекта может ещё не быть вовсе.
function catalogTarget(project) {
  return project && Array.isArray(project.markTypes) ? project : { markTypes: [] };
}

/**
 * Что из общей базы можно добавить в справочник объекта: строки, которые
 * справочник и правда примет, сгруппированные по категориям в порядке базы.
 * Пустых групп в ответе не бывает.
 *
 * `templates` — сохранённый шаблон (или список шаблонов) поверх встроенного;
 * `null` означает «только встроенный».
 *
 * Годность строки решает `codeProblem` — та же функция, что разбирает код,
 * введённый руками. Поэтому из окна выпадают и занятые коды, и негодные:
 * шаблон, сохранённый до правила «только буквы», несёт код вида «Т1», и
 * показать его значило бы предложить то, на чём добавление споткнётся.
 *
 * Категория ответа — та, какой она станет: у знакомой объекту категории это
 * её собственные имя, цвет и форма (`existingId` — её идентификатор), у новой —
 * значения из базы. Окно рисует ровно то, что получится после добавления.
 */
export function catalogOffer(project, templates) {
  const { categories, types } = catalogMerge(templates);
  const target = catalogTarget(project);
  const groups = new Map();
  for (const [key, base] of categories) {
    const found = findCategoryByName(project, base.name);
    groups.set(key, {
      category: {
        name: found ? found.name : base.name,
        color: found ? found.color : base.color,
        shape: found ? found.shape : base.shape,
        lineStyle: (found ? found.lineStyle : base.lineStyle) || null,
        existingId: found ? found.id : null,
      },
      types: [],
    });
  }
  for (const entry of types.values()) {
    if (codeProblem(target, entry.code)) continue;
    const group = groups.get(entry.categoryKey);
    if (!group) continue;
    group.types.push({
      key: entry.key,
      code: entry.code,
      name: entry.name,
      kind: entry.kind,
      shape: entry.shape,
      lineStyle: entry.lineStyle,
      blockMode: entry.blockMode,
      // Имя изображения — для того, кто захочет знать, что приедет вместе с
      // типом. Строка окна рисует знак, а не изображение: на плане стоит знак,
      // и обещать в окне картинку развёртки значило бы показать не то.
      view: entry.view,
      // Свой профиль устройства из сохранённого шаблона — только там, где он
      // есть: строка встроенной базы профиль выводит и поля не несёт.
      ...(entry.device ? { device: entry.device } : {}),
    });
  }
  return [...groups.values()].filter((group) => group.types.length > 0);
}

/**
 * Добавить в справочник объекта отмеченные строки общей базы. `typeKeys` —
 * ключи строк из `catalogOffer` (они же коды в любом регистре); порядок и
 * повторы значения не имеют.
 *
 * Годность каждой строки проверяется здесь заново и по живому объекту, а не
 * по тому, что показало окно: окно могло устареть, а список ключей приходит
 * снаружи. Негодная строка выпадает из пакета одна — остальные добавляются, и
 * пропущенное названо в `skipped` (`{key, code, name, reason}`, `reason` — код
 * ошибки модели). Иначе один шаблон с кодом «Т1» уносил бы весь набор, и шесть
 * годных типов терялись бы молча. Занятый код в `skipped` не попадает: это не
 * беда, а «такой тип и так есть».
 *
 * Существующее не трогается: категория, знакомая объекту по имени,
 * переиспользуется как есть — ни цвет, ни форма её не меняются. Недостающая
 * заводится вместе с первым своим типом (и убирается, если ни один его тип
 * так и не добавился). Новые типы встают в конец своей категории.
 *
 * Добавлять нечего — возвращается тот же объект: пустого шага истории быть
 * не должно.
 */
export function addTypesFromCatalog(project, templates, typeKeys) {
  const wanted = new Set([...(typeKeys || [])].map(catalogRowKey).filter(Boolean));
  const base = catalogMerge(templates);
  // Что объект знал о своём справочнике до добавления: повторы и близкие цвета,
  // которые человек уже видел, останутся видимыми, а то, что принесёт с собой
  // общая база, примется молча — знаков в ней он не выбирал.
  const known = openDictionarySubjects(project);
  let next = project;
  const types = [];
  const created = [];
  const skipped = [];
  for (const entry of base.types.values()) {
    if (!wanted.has(entry.key)) continue;
    const trouble = codeProblem(catalogTarget(next), entry.code);
    if (trouble) {
      if (trouble.code !== "codeTaken") {
        skipped.push({ key: entry.key, code: entry.code, name: entry.name, reason: trouble.code });
      }
      continue;
    }
    const source = base.categories.get(entry.categoryKey);
    if (!source) continue;
    try {
      let category = findCategoryByName(next, source.name);
      if (!category) {
        const result = addCategory(next, {
          name: source.name,
          color: source.color,
          shape: source.shape,
          lineStyle: source.lineStyle,
        });
        next = result.project;
        category = result.category;
        created.push(category);
      }
      const added = addType(next, {
        code: entry.code,
        name: entry.name,
        categoryId: category.id,
        kind: entry.kind,
        shape: entry.shape,
        lineStyle: entry.lineStyle,
        blockMode: entry.blockMode,
        channels: entry.channels,
        view: entry.view,
        device: entry.device || undefined,
      });
      next = added.project;
      types.push(added.type);
    } catch (failure) {
      skipped.push({ key: entry.key, code: entry.code, name: entry.name, reason: failure.code });
    }
  }
  // Категория, заведённая под тип, который так и не добавился, остаётся пустой.
  // Пустая строка в справочнике — мусор, которого пользователь не заказывал.
  const categories = [];
  for (const category of created) {
    if (next.markTypes.some((type) => type.categoryId === category.id)) {
      categories.push(category);
      continue;
    }
    next = deleteCategory(next, category.id).project;
  }
  return { project: acceptFromDictionary(next, known), types, categories, skipped };
}

// ——— устройство метки: профиль у типа, своя настройка у метки ———————————————
//
// Таск 01 сценариев (истории 1.3–1.16). Метка-устройство в имитации — это
// **аксессуар** Sprut.Hub: упорядоченный список сервисов с характеристиками.
// Описание аксессуара живёт у типа (**профиль**) и может быть поправлено у
// конкретной метки (**своя настройка**); собирает аксессуар `sim/home.js`.
//
// **Профиль выводится, а не пишется** (G68). У типа без поля `device` профиль
// берётся из таблицы «тип → профиль» спецификации по коду стартового
// справочника (`deviceKindForTemplateCode`) — чтением, на каждый спрос. В
// объект от этого не попадает ни байта: уже размеченный объект открывается
// таким, каким был, а его профили при этом видны. Записывается поле только
// правкой человека — `setTypeDevice`, `addType`/`updateType` с `device`.
//
// Формы записи (подробно — `interfaces.md`, «Данные в объекте»):
//   type.device = {kind, services?, decoupled?, params?}  — вид обязателен,
//     `"none"` — явно «без устройства»; без `services` берутся сервисы вида;
//   mark.device = {kind?, services?, decoupled?, params?, doorId?} — ключи
//     частичные: отсутствующий наследуется от типа.
// Сервис — `{type, chars, name?, perChannel?}`; `perChannel` разворачивается
// в сервис на каждый канал типа (клавиши ВВ, ВВВ), см. `deviceExpand`.

export const DEVICE_KIND_NONE = "none";
// Ключи своей настройки метки, которые составляют **профиль**. Дверь датчика
// открытия (`doorId`) профилем не является: это место метки, а не устройство,
// и «Вернуть как у типа» её не снимает.
const DEVICE_PROFILE_KEYS = ["kind", "services", "decoupled", "params"];
const DEVICE_SERVICE_NAME_MAX = 60;
// Тип сервиса-клавиши: отметка «отвязана» имеет смысл только у неё (история 1.12).
const DEVICE_KEY_SERVICE = "StatelessProgrammableSwitch";

function deviceObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function deviceHas(source, key) {
  return Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined;
}

// Сервис профиля: `{type, chars, name?, perChannel?}` или `null`, если сервиса
// словарь не знает. Характеристики приводятся к словарю: обязательные всегда,
// необязательные — выбранные, в порядке словаря (он же порядок адресов).
function deviceServiceFrom(raw) {
  if (!deviceObject(raw)) return null;
  const chars = simServiceChars(raw.type, raw.chars);
  if (!chars) return null;
  const service = { type: raw.type, chars };
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, DEVICE_SERVICE_NAME_MAX) : "";
  if (name) service.name = name;
  if (raw.perChannel === true) service.perChannel = true;
  return service;
}

function deviceServiceCopy(service) {
  return {
    type: service.type,
    chars: [...service.chars],
    ...(service.name ? { name: service.name } : {}),
    ...(service.perChannel ? { perChannel: true } : {}),
  };
}

// Строгий разбор — для правки человеком (ошибка вслух), терпимый — для
// чтения объекта (мусор из файла читается как «не задано»).
function deviceServicesFrom(raw, strict) {
  if (!Array.isArray(raw)) {
    if (strict) throw modelError("deviceServiceUnknown");
    return null;
  }
  const services = [];
  for (const item of raw) {
    const service = deviceServiceFrom(item);
    if (service) services.push(service);
    else if (strict) throw modelError("deviceServiceUnknown");
  }
  return services;
}

function deviceDecoupledFrom(raw, strict) {
  if (!Array.isArray(raw)) {
    if (strict) throw modelError("deviceDecoupledInvalid", { max: TYPE_CHANNELS_MAX });
    return null;
  }
  const keys = new Set();
  for (const value of raw) {
    if (Number.isInteger(value) && value >= 1 && value <= TYPE_CHANNELS_MAX) keys.add(value);
    else if (strict) throw modelError("deviceDecoupledInvalid", { max: TYPE_CHANNELS_MAX });
  }
  return [...keys].sort((first, second) => first - second);
}

function deviceParamsFrom(raw, strict) {
  if (!deviceObject(raw)) {
    if (strict) throw modelError("deviceParamInvalid");
    return null;
  }
  const params = {};
  for (const [name, value] of Object.entries(raw)) {
    const range = Object.prototype.hasOwnProperty.call(DEVICE_PARAMS, name) ? DEVICE_PARAMS[name] : null;
    if (range && Number.isInteger(value) && value >= range.min && value <= range.max) params[name] = value;
    else if (strict) throw modelError("deviceParamInvalid");
  }
  return params;
}

function deviceKindFrom(raw, strict) {
  if (raw === DEVICE_KIND_NONE || (typeof raw === "string" && deviceKind(raw))) return raw;
  if (strict) throw modelError("deviceKindUnknown");
  return null;
}

// Запись профиля у типа — или `null`, если записи нет (мусор читается так же).
function deviceRecord(raw, strict) {
  if (!deviceObject(raw)) {
    if (strict) throw modelError("deviceKindUnknown");
    return null;
  }
  const kind = deviceKindFrom(raw.kind, strict);
  if (!kind) return null;
  if (kind === DEVICE_KIND_NONE) return { kind };
  const record = { kind };
  if (deviceHas(raw, "services")) {
    const services = deviceServicesFrom(raw.services, strict);
    if (services && services.length > 0) record.services = services;
  }
  if (deviceHas(raw, "decoupled")) {
    const decoupled = deviceDecoupledFrom(raw.decoupled, strict);
    if (decoupled && decoupled.length > 0) record.decoupled = decoupled;
  }
  if (deviceHas(raw, "params")) {
    const params = deviceParamsFrom(raw.params, strict);
    if (params && Object.keys(params).length > 0) record.params = params;
  }
  return record;
}

function deviceSame(first, second) {
  return JSON.stringify(first === undefined ? null : first) === JSON.stringify(second === undefined ? null : second);
}

// Действуют ли два профиля одинаково: вид, сервисы, отвязка, параметры.
// Пометки `derived`/`own` — откуда профиль взялся, а не каков он.
function deviceProfileSame(first, second) {
  const plain = (profile) =>
    profile ? { kind: profile.kind, services: profile.services, decoupled: profile.decoupled, params: profile.params } : null;
  return deviceSame(plain(first), plain(second));
}

// Полный профиль из записи: сервисы вида там, где своих нет, параметры вида
// под своими.
function deviceProfile(record, derived) {
  const kind = deviceKind(record.kind);
  return {
    kind: record.kind,
    services: (record.services || kind.services).map(deviceServiceCopy),
    decoupled: [...(record.decoupled || [])],
    params: { ...kind.params, ...(record.params || {}) },
    derived,
  };
}

/**
 * Своя запись профиля у типа, приведённая к словарю, — или `null`, если тип
 * профиль не задавал (или в поле мусор). Её и только её везёт шаблон
 * справочника: выведенный профиль в шаблон не пишется, он выведется и там.
 */
export function typeDeviceRecord(type) {
  if (!type || type.device === undefined) return null;
  return deviceRecord(type.device, false);
}

/**
 * Профиль устройства типа: `{kind, services, decoupled, params, derived}` или
 * `null` — тип устройством не является (щит, витая пара, комментарий, своё
 * «без устройства»). `derived: true` — профиль выведен по коду стартового
 * справочника, а не задан руками. Сервисы с `perChannel` здесь ещё не
 * развёрнуты: число каналов — у метки (`markDeviceOf`).
 */
export function typeDeviceOf(project, typeId) {
  const type = findType(project, typeId);
  if (!type || typeId === COMMENT_TYPE_ID) return null;
  const own = typeDeviceRecord(type);
  if (own) return own.kind === DEVICE_KIND_NONE ? null : deviceProfile(own, false);
  const key = deviceKindForTemplateCode(type.code);
  if (!key || key === DEVICE_KIND_NONE) return null;
  return deviceProfile({ kind: key }, true);
}

/** Задан ли профиль у типа руками (в том числе «без устройства»). */
export function typeDeviceOwn(project, typeId) {
  return typeDeviceRecord(findType(project, typeId)) !== null;
}

/**
 * Профиль типа не угадать (история 1.7): своего нет, а код стартовому
 * справочнику незнаком. Такой тип остаётся «без устройства» и попадает в
 * список на правку — догадка сама не применяется.
 */
export function typeDeviceUnknown(project, typeId) {
  const type = findType(project, typeId);
  if (!type || typeId === COMMENT_TYPE_ID || typeDeviceRecord(type)) return false;
  return deviceKindForTemplateCode(type.code) === null;
}

// Запись `device` для типа из правки: `undefined` — снять (профиль снова
// выводится), `null` — «без устройства», объект — профиль.
function deviceRecordFromEdit(profile) {
  if (profile === undefined) return undefined;
  if (profile === null) return { kind: DEVICE_KIND_NONE };
  return deviceRecord(profile, true);
}

function typeWithDevice(type, record) {
  const copy = { ...type };
  if (record === undefined) delete copy.device;
  else copy.device = record;
  return copy;
}

/**
 * Задать профиль типа: объект — профиль, `null` — «без устройства»,
 * `undefined` — снять своё и вернуться к выведенному. Меняются все метки типа
 * без своей настройки (история 1.8). Правка, которой нечего менять, отдаёт
 * **тот же** объект: пустого шага истории быть не должно.
 */
export function setTypeDevice(project, typeId, profile) {
  const type = requireType(project, typeId);
  if (typeId === COMMENT_TYPE_ID) throw modelError("commentNoDevice");
  const record = deviceRecordFromEdit(profile);
  if (deviceSame(type.device, record)) return { project, type };
  // Своей записи нет, а записанное совпало бы с выведенным профилем — писать
  // нечего: окно, отдавшее профиль целиком, не делает тип «заданным руками».
  // Код, который таблица не знает, — исключение: «без устройства» у него —
  // решение человека, тип уходит из списка на правку.
  if (record !== undefined && typeDeviceRecord(type) === null && deviceKindForTemplateCode(type.code) !== null) {
    const wanted = record.kind === DEVICE_KIND_NONE ? null : deviceProfile(record, false);
    if (deviceProfileSame(typeDeviceOf(project, typeId), wanted)) return { project, type };
  }
  const markTypes = project.markTypes.map((item) => (item.id === typeId ? typeWithDevice(item, record) : item));
  return { project: followServiceRefs(project, withProject(project, { markTypes })), type: markTypes.find((item) => item.id === typeId) };
}

// Своя настройка метки, приведённая к словарю: частичная запись или `null`.
function markDeviceRecord(raw) {
  if (!deviceObject(raw)) return null;
  const record = {};
  if (deviceHas(raw, "kind")) {
    const kind = deviceKindFrom(raw.kind, false);
    if (kind) record.kind = kind;
  }
  if (deviceHas(raw, "services")) {
    const services = deviceServicesFrom(raw.services, false);
    if (services && services.length > 0) record.services = services;
  }
  // Пустой список у метки законен: «у этой клавиши ничего не отвязано»
  // перебивает отвязку, заданную у типа.
  if (deviceHas(raw, "decoupled")) {
    const decoupled = deviceDecoupledFrom(raw.decoupled, false);
    if (decoupled) record.decoupled = decoupled;
  }
  if (deviceHas(raw, "params")) {
    const params = deviceParamsFrom(raw.params, false);
    if (params && Object.keys(params).length > 0) record.params = params;
  }
  if (raw.doorId === null || (typeof raw.doorId === "string" && raw.doorId)) record.doorId = raw.doorId;
  if(typeof raw.sectionId==="string"&&raw.sectionId)record.sectionId=raw.sectionId;
  return Object.keys(record).length > 0 ? record : null;
}

function markDeviceRecordOwn(record) {
  return Boolean(record) && DEVICE_PROFILE_KEYS.some((key) => deviceHas(record, key));
}

/**
 * Развернуть профиль по каналам: сервис с `perChannel` становится сервисом на
 * каждый канал (`channel` 1…N), остальные — одним (`channel: null`). У клавиши
 * (`StatelessProgrammableSwitch`) — отметка `decoupled` по списку профиля.
 * Индекс сервиса в развёрнутом списке — его место, по нему сценарии и
 * привязки ссылаются на сервис.
 */
export function deviceExpand(profile, channels) {
  if (!profile) return null;
  const count =
    Number.isInteger(channels) && channels >= 1 ? Math.min(channels, TYPE_CHANNELS_MAX) : TYPE_CHANNELS_DEFAULT;
  const decoupled = new Set(profile.decoupled || []);
  const services = [];
  for (const service of profile.services) {
    const copies = service.perChannel ? count : 1;
    for (let channel = 1; channel <= copies; channel += 1) {
      const own = service.perChannel ? channel : null;
      services.push({
        type: service.type,
        chars: [...service.chars],
        ...(service.name ? { name: service.name } : {}),
        channel: own,
        decoupled: service.type === DEVICE_KEY_SERVICE && own !== null && decoupled.has(own),
      });
    }
  }
  return { ...profile, services };
}

/**
 * Профиль устройства метки **без развёртки по каналам** — тот, что правят
 * окна устройства: сервисы с `perChannel` в нём ещё одной строкой. Именно в
 * этой форме сервисы и передаются в `setMarkDevice`/`setTypeDevice`:
 * развёрнутый список (`markDeviceOf`) записал бы клавиши поштучно, без канала.
 */
export function markDeviceProfile(project, markId) {
  const mark = findMark(project, markId);
  if (!mark || markIsComment(mark)) return null;
  // Ведомая метка — аксессуар ведущей с тем же обозначением (правка после
  // сборки сценариев); `leader` говорит окну, у кого его править.
  const leader = markDeviceLeader(project, markId);
  if (leader) {
    const shared = markDeviceProfile(project, leader);
    return shared ? { ...shared, own: false, leader } : null;
  }
  return markProfileFrom(typeDeviceOf(project, mark.typeId), markDeviceRecord(mark.device));
}

// ——— одно обозначение — один аксессуар (правка после сборки сценариев) ————
//
// Слова заказчика: «Если в группе несколько светильников или других меток, то
// аксессуар пусть задаётся у первой, а у других нельзя менять — берётся от
// первой, что бы и сценарию на одну делать»; и уточнение: «Речь была не про
// группы меток, например розеток, а именно метки с одним идентификатором,
// например 4 точечных светильника с идентификатором Т1, в сценариях они
// должны быть одной сущностью».
//
// Повтор номера в этой сборке — приём, а не ошибка (`setMarkNumber`): четыре
// точечных светильника одной линии носят на плане одно обозначение Т1. Это и
// есть одно устройство умного дома — одна линия на одном реле. Поэтому
// **ведущая** — первая из меток с тем же типом и номером в порядке объекта (та
// же, что отдаёт `markByCode`), остальные — **ведомые**. Ведомая своего
// аксессуара не имеет: в доме имитации её нет (`sim/home.js`), сценарий,
// связь и щелчок по ней достаются ведущей, а состояние ведущей видно на всех
// метках с этим обозначением.
//
// Группа-блок (рамка из розеток) здесь ни при чём: у каждой розетки блока свой
// номер и свой аксессуар.
//
// **Своя настройка ведомой не стирается** (G68): она лежит в объекте как
// лежала и вернётся, если метке дать свой номер. Пока метка ведомая, запись
// просто не читается.

const DEVICE_LEADER_CACHE = new WeakMap();

/** Ведущие меток объекта: `Map<ведомая, ведущая>`; метки с неповторённым обозначением в ней не стоят. */
export function deviceFollowers(project) {
  if (!project || typeof project !== "object") return new Map();
  const held = DEVICE_LEADER_CACHE.get(project);
  if (held) return held;
  const out = new Map();
  const leaders = new Map();
  for (const mark of Array.isArray(project.marks) ? project.marks : []) {
    if (!mark || markIsComment(mark) || !Number.isInteger(mark.number)) continue;
    const key = mark.typeId + "#" + mark.number;
    if (!leaders.has(key)) leaders.set(key, mark.id);
    else out.set(mark.id, leaders.get(key));
  }
  DEVICE_LEADER_CACHE.set(project, out);
  return out;
}

/** Ведущая метка для этой (`null` — метка ведёт сама: её обозначение первое или не повторено). */
export function markDeviceLeader(project, markId) {
  return deviceFollowers(project).get(markId) || null;
}

/** Сколько меток делят аксессуар с этой (вместе с ней самой); 1 — она одна. */
export function markDeviceShared(project, markId) {
  const followers = deviceFollowers(project);
  const leader = followers.get(markId) || markId;
  let count = 1;
  for (const [, lead] of followers) if (lead === leader) count += 1;
  return count;
}

// Профиль метки из профиля типа `base` и своей записи `own` (приведённой
// `markDeviceRecord`) — одно правило для чтения и для сверки в `setMarkDevice`.
function markProfileFrom(base, own) {
  if (!markDeviceRecordOwn(own)) return base ? { ...base, own: false } : null;
  const key = own.kind || (base ? base.kind : DEVICE_KIND_NONE);
  if (key === DEVICE_KIND_NONE) return null;
  const kind = deviceKind(key);
  const same = base && base.kind === key ? base : null;
  return {
    kind: key,
    services: (own.services || (same ? same.services : kind.services)).map(deviceServiceCopy),
    decoupled: [...(own.decoupled || (same ? same.decoupled : []))],
    params: { ...kind.params, ...(same ? same.params : {}), ...(own.params || {}) },
    derived: false,
    own: true,
  };
}

/**
 * Профиль устройства метки: профиль типа под своей настройкой метки, каналы
 * развёрнуты (`deviceExpand`). `null` — метка устройством не является.
 * `own: true` — у метки своя настройка (история 1.9).
 */
export function markDeviceOf(project, markId) {
  const profile = markDeviceProfile(project, markId);
  if (!profile) return null;
  return deviceExpand(profile, typeChannels(project, findMark(project, markId).typeId));
}

/** Есть ли у метки своя настройка устройства (дверь датчика не в счёт). */
export function markDeviceOwn(project, markId) {
  const mark = findMark(project, markId);
  if (!mark || markDeviceLeader(project, markId)) return false;
  return markDeviceRecordOwn(markDeviceRecord(mark.device));
}

function markDeviceValue(project, key, value) {
  if(key==="sectionId"){if(!project.openingSections?.some(s=>s.id===value))throw modelError("deviceDoorInvalid");return value;}
  if (key === "kind") return deviceKindFrom(value, true);
  if (key === "services") {
    const services = deviceServicesFrom(value, true);
    return services.length > 0 ? services : undefined;
  }
  if (key === "decoupled") return deviceDecoupledFrom(value, true);
  if (key === "params") {
    const params = deviceParamsFrom(value, true);
    return Object.keys(params).length > 0 ? params : undefined;
  }
  // Дверь датчика открытия: `null` — связь снята рукой, строка — своя дверь.
  if (value !== null && !(typeof value === "string" && findOpening(project, value))) {
    throw modelError("deviceDoorInvalid");
  }
  return value;
}

/**
 * Своя настройка метки (история 1.9). `patch` частичный: ключ со значением —
 * задать, ключ с `undefined` — снять (наследовать от типа), отсутствующий —
 * оставить. `patch === undefined` — «Вернуть как у типа»: снимается весь
 * профиль, дверь датчика остаётся. Смена вида без своих сервисов снимает
 * прежние свои сервисы — они были сервисами другого устройства.
 */
export function setMarkDevice(project, markId, patch) {
  const mark = requireMark(project, markId);
  if (markIsComment(mark)) throw modelError("commentNoDevice");
  // Аксессуар ведомой — аксессуар ведущей: правят его там (правка после
  // сборки сценариев). Дверь датчика — место метки, а не аксессуар, и она
  // правится у каждой.
  const leader = markDeviceLeader(project, markId);
  const onlyDoor = deviceObject(patch) && Object.keys(patch).every((key) => key === "doorId" || key==="sectionId");
  if (leader && !onlyDoor) throw modelError("deviceGroupFollower", { label: labelOf(project, leader) });
  const current = deviceObject(mark.device) ? mark.device : null;
  const next = current ? { ...current } : {};
  if (patch === undefined) {
    for (const key of DEVICE_PROFILE_KEYS) delete next[key];
  } else {
    if (!deviceObject(patch)) throw modelError("deviceKindUnknown");
    for (const key of [...DEVICE_PROFILE_KEYS, "doorId", "sectionId"]) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      const value = patch[key] === undefined ? undefined : markDeviceValue(project, key, patch[key]);
      if (value === undefined) delete next[key];
      else next[key] = value;
    }
    if (deviceHas(patch, "kind") && !Object.prototype.hasOwnProperty.call(patch, "services")) {
      const before = markDeviceOf(project, markId);
      if ((before ? before.kind : DEVICE_KIND_NONE) !== patch.kind) delete next.services;
    }
    // Своей настройки не было, а записанное действует так же, как профиль
    // типа, — это не своя настройка: профильные ключи не пишутся (дверь
    // датчика из той же записи — пишется).
    const had = markDeviceRecord(current);
    if (!markDeviceRecordOwn(had)) {
      const base = typeDeviceOf(project, mark.typeId);
      if (deviceProfileSame(markProfileFrom(base, markDeviceRecord(next)), markProfileFrom(base, had))) {
        for (const key of DEVICE_PROFILE_KEYS) delete next[key];
      }
    }
  }
  const record = Object.keys(next).length > 0 ? next : undefined;
  if (deviceSame(current || undefined, record)) return { project, mark };
  const marks = project.marks.map((item) => {
    if (item.id !== markId) return item;
    const copy = { ...item };
    if (record === undefined) delete copy.device;
    else copy.device = record;
    return copy;
  });
  return { project: followServiceRefs(project, withProject(project, { marks })), mark: marks.find((item) => item.id === markId) };
}

// Метка без своего профиля — для смены типа (история 1.14): своя настройка
// была настройкой прежнего устройства. Дверь датчика остаётся — это место.
function markWithoutOwnDevice(mark) {
  if (!deviceObject(mark.device) || !DEVICE_PROFILE_KEYS.some((key) => key in mark.device)) return mark;
  const device = { ...mark.device };
  for (const key of DEVICE_PROFILE_KEYS) delete device[key];
  const copy = { ...mark };
  if (Object.keys(device).length > 0) copy.device = device;
  else delete copy.device;
  return copy;
}

// Что из своей настройки едет в копию метки: профиль — да (такой же
// светильник рядом), дверь датчика — нет: копия стоит в другом месте.
function markDeviceCopy(mark) {
  const own = markDeviceRecord(mark.device);
  if (!markDeviceRecordOwn(own)) return null;
  const copy = {};
  for (const key of DEVICE_PROFILE_KEYS) if (deviceHas(own, key)) copy[key] = clone(own[key]);
  return copy;
}

// Все цвета объекта, которые уже чем-то заняты: и комнаты, и категории.
// Одним списком, потому что на плане они встречаются — метка категории лежит
// поверх заливки комнаты, и повтор цвета там означает потерянную метку.
// `exceptRoomId` и `exceptCategoryId` убирают из списка ту строку, цвет
// которой правят: свой же цвет не должен выглядеть чужим.
export function colorsInUse(project, options = {}) {
  if (!project) return [];
  const colors = [];
  for (const category of project.categories || []) {
    if (category.id === options.exceptCategoryId) continue;
    if (category.color) colors.push(category.color);
  }
  for (const room of project.rooms || []) {
    if (room.id === options.exceptRoomId) continue;
    if (room.color) colors.push(room.color);
  }
  return colors;
}

// Цвет новой комнаты: незанятый цвет палитры — незанятый и комнатами,
// и категориями. Перекрашенная вручную комната освобождает свой цвет,
// он снова первый в очереди.
function nextRoomColor(project) {
  return freeColor(colorsInUse(project));
}

function normalizeColor(value, fallback) {
  const color = String(value == null ? "" : value).trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : fallback;
}

export function addRoom(project, room) {
  const name = normalizeName(typeof room === "string" ? room : room && room.name);
  const wanted = typeof room === "object" && room ? room.color : null;
  const mint = idMint(project);
  const created = { id: mint.next("rooms"), name, color: normalizeColor(wanted, nextRoomColor(project)) };
  return {
    project: withProject(project, { rooms: [...project.rooms, created], counters: mint.counters }),
    room: created,
  };
}

export function updateRoom(project, roomId, patch = {}) {
  const current = findRoom(project, roomId);
  if (!current) throw modelError("roomNotFound");
  const rooms = project.rooms.map((room) => {
    if (room.id !== roomId) return room;
    const next = { ...room };
    if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
    if (Object.prototype.hasOwnProperty.call(patch, "color")) {
      next.color = normalizeColor(patch.color, room.color || nextRoomColor(project));
    }
    return next;
  });
  return { project: withProject(project, { rooms }), room: rooms.find((room) => room.id === roomId) };
}

export function deleteRoom(project, roomId) {
  const room = findRoom(project, roomId);
  if (!room) throw modelError("roomNotFound");
  const rooms = project.rooms.filter((item) => item.id !== roomId);
  // Метка теряет помещение, но не признак ручной правки: вписанное руками
  // «без помещения» остаётся решением пользователя, и контур его не перебьёт.
  const marks = project.marks.map((mark) => (mark.roomId === roomId ? { ...mark, roomId: null } : mark));
  const outlines = outlinesOf(project).filter((outline) => outline.roomId !== roomId);
  return { project: withProject(project, { rooms, marks, outlines }), deleted: room };
}

// ——— контуры помещений ————————————————————————————————————————————————
//
// План загружается на весь объект одной картинкой, а комната обводится по
// стенам замкнутым многоугольником — с эркерами, нишами и Г-образной формой.
// Контур принадлежит схеме: у одной комнаты на разных этажах свои обводки.

function outlinesOf(project) {
  return project && Array.isArray(project.outlines) ? project.outlines : [];
}

// Площадь многоугольника (формула шнурков) в квадрате входных единиц. Знак обхода не важен:
// сравнивать площади надо и у контура, нарисованного по часовой, и против.
export function outlineArea(points) {
  const list = Array.isArray(points) ? points : [];
  if (list.length < OUTLINE_MIN_POINTS) return 0;
  let sum = 0;
  for (let i = 0, j = list.length - 1; i < list.length; j = i, i += 1) {
    sum += (list[j].x + list[i].x) * (list[j].y - list[i].y);
  }
  return Math.abs(sum) / 2;
}

// Точка внутри многоугольника — луч вправо и счёт пересечений. При общей
// границе луч относит точку только к одному соседу. Допуск для захвата
// ребра или вершины учитывается отдельно, в координатах поля. Форма любая:
// для невыпуклой комнаты вырез считается наружной частью, ради чего всё и
// затевалось (рамка Г-образной комнаты накрывает вырез, контур — нет).
export function pointInOutline(point, points) {
  const list = Array.isArray(points) ? points : [];
  if (!point || list.length < OUTLINE_MIN_POINTS) return false;
  let inside = false;
  for (let i = 0, j = list.length - 1; i < list.length; j = i, i += 1) {
    const a = list[i];
    const b = list[j];
    const crosses = a.y > point.y !== b.y > point.y;
    if (crosses && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Порядок контуров схемы — от большего к меньшему. Один порядок на всё:
// рисование (меньший ложится поверх большего) и попадание точки (комната
// внутри комнаты выигрывает). Своей сортировки заводить негде.
export function outlinesInOrder(project, schemeId) {
  return outlinesOf(project)
    .filter((outline) => !schemeId || outline.schemeId === schemeId)
    .map((outline) => ({ outline, area: outlineArea(outline.points) }))
    .sort((a, b) => b.area - a.area)
    .map((item) => item.outline);
}

// Контур под точкой: последний из порядка, то есть наименьший по площади.
export function outlineAtPoint(project, schemeId, point) {
  const found = outlinesInOrder(project, schemeId).filter((outline) => pointInOutline(point, outline.points));
  return found.length > 0 ? found[found.length - 1] : null;
}

export function roomAtPoint(project, schemeId, point) {
  const outline = outlineAtPoint(project, schemeId, point);
  return outline ? outline.roomId : null;
}

// ——— чьё место в толще стены (правка после сборки сценариев) ——————————————
//
// Слова заказчика: «Стою в дверном проеме внутри квартиры, а оно считает что
// я на улице… Дверные проемы и прочие — это часть квартиры. И они должны
// относиться к одному из смежных помещений. За исключением помещений без
// крыши… исправь их сразу и координально. Что бы не сталкивались больше.
// Можно, например, всю стену приписывать комнате».
//
// Контуры помещений обводят по граням стен, и толща стены — порог, откосы
// проёма, ниша — не лежит ни в одном из них. Спрашивать «где это» по одним
// контурам значило звать её улицей: человек в проёме попадал под снег и
// уличный градусник, метка на стене оставалась без помещения. Теперь правило
// одно на план и на «Объём», и живёт оно здесь (`wallPlaceRoom`):
//
//   — точка в контуре — его помещение, как и было;
//   — точка в толще стены — помещение **своей половины** стены: щуп за гранью
//     с той стороны оси, где лежит точка. Там улица или помещение без крыши —
//     помещение под крышей с другой стороны: проём из комнаты на улицу, на
//     лестницу, на балкон — комнатный. Под крышей нет ни с одной стороны —
//     что есть (балкон), а нет ничего — улица;
//   — у самой грани, на щуп от неё, — помещение только **своей** стороны:
//     контур, недотянутый до стены, не делает улицей полосу у стены, а
//     стоящий на улице у наружной стены в дом не попадает.
//
// Это вопрос «где стоит» — человек, метка, вещь. Щупы «что за этой гранью»
// (свет сторон стены, стороны проёма, воздух через проём, развёртка) им не
// спрашивают: они нарочно выходят из стены и спрашивают контур.

/** Насколько за грань стены ищется помещение её стороны, мм. */
export const WALL_PLACE_PROBE_MM = 150;

/** Стены для `wallPlaceRoom`: `{a, u, n, len, half}` в мм; вырожденные выпадают. */
export function wallPlaceBands(walls) {
  walls = (walls || []).map(wallBodyGeometry);
  const bands = [];
  for (const wall of walls || []) {
    const vectors = wallVectors(wall);
    if (!vectors) continue;
    bands.push({
      a: { x: Number(wall.aMm.x), y: Number(wall.aMm.y) },
      u: vectors.u,
      n: vectors.n,
      len: vectors.len,
      half: Math.max(0, Number(wall.thicknessMm) || 0) / 2,
    });
  }
  return bands;
}

/**
 * Помещение точки `at` (мм) в толще стены или у её грани — или `null`, если
 * точка не у стены или со всех сторон улица. `contourAt(point)` — помещение
 * по контуру в точке (мм), `roofed(room)` — под крышей ли оно. Точку в
 * контуре спрашивают у контура, а не здесь.
 */
export function wallPlaceRoom(bands, at, contourAt, roofed = () => true) {
  if (!at) return null;
  let open = null;
  for (const band of bands || []) {
    const dx = at.x - band.a.x;
    const dy = at.y - band.a.y;
    const along = dx * band.u.x + dy * band.u.y;
    if (along < 0 || along > band.len) continue;
    const across = dx * band.n.x + dy * band.n.y;
    const reach = Math.abs(across);
    if (reach > band.half + WALL_PLACE_PROBE_MM) continue;
    const away = band.half + WALL_PLACE_PROBE_MM;
    const probe = (sign) =>
      contourAt({
        x: band.a.x + band.u.x * along + band.n.x * sign * away,
        y: band.a.y + band.u.y * along + band.n.y * sign * away,
      });
    const sign = across < 0 ? -1 : 1;
    const mine = probe(sign);
    if (mine && roofed(mine)) return mine;
    // За гранью — только своя сторона: другая лежит за стеной.
    if (reach > band.half) {
      open = open || mine;
      continue;
    }
    const other = probe(-sign);
    if (other && roofed(other)) return other;
    open = open || mine || other;
  }
  return open;
}

/**
 * Контур места на плане: точка в контуре — он, в толще стены и у её грани —
 * по правилу `wallPlaceRoom`. Это вопрос «где стоит» (метка, устройство,
 * вещь); `outlineAtPoint` остаётся вопросом «что в этом контуре».
 */
export function outlineAtPlace(project, schemeId, point) {
  const own = outlineAtPoint(project, schemeId, point);
  if (own || !point) return own;
  const at = planFractionToMm(project, schemeId, point);
  if (!at) return null;
  return wallPlaceRoom(
    wallPlaceBands(wallsOnScheme(project, schemeId)),
    at,
    (probe) => {
      const fraction = planMmToFraction(project, schemeId, probe);
      return fraction ? outlineAtPoint(project, schemeId, fraction) : null;
    },
    (outline) => outlineHasCeiling(project, outline),
  );
}

/** Помещение места на плане — `outlineAtPlace`, ключом помещения. */
export function roomAtPlace(project, schemeId, point) {
  const outline = outlineAtPlace(project, schemeId, point);
  return outline ? outline.roomId : null;
}

function normalizeOutlinePoints(points) {
  const list = normalizePoints(points);
  if (list.length < OUTLINE_MIN_POINTS) throw modelError("shortOutline");
  return list;
}

export function addOutline(project, { schemeId, roomId, points } = {}) {
  requireScheme(project, schemeId);
  if (!findRoom(project, roomId)) throw modelError("roomNotFound");
  // Смещение подписи — в пикселях плана, как у метки и у блока; угол — из
  // `LABEL_ANGLES`. У контуров, размеченных до этого, полей нет вовсе: пустое
  // смещение и нулевой угол — это и есть прежняя подпись в центре контура.
  const mint = idMint(project);
  const outline = {
    id: mint.next("outlines"),
    schemeId,
    roomId,
    points: normalizeOutlinePoints(points),
    labelOffset: null,
    labelAngle: 0,
  };
  return {
    project: withProject(project, { outlines: [...outlinesOf(project), outline], counters: mint.counters }),
    outline,
  };
}

const OUTLINE_PATCH_FIELDS = ["points", "roomId", "labelOffset", "labelAngle"];

export function updateOutline(project, outlineId, patch) {
  if (!findOutline(project, outlineId)) throw modelError("outlineNotFound");
  const changes = pick(patch, OUTLINE_PATCH_FIELDS);
  if (Object.prototype.hasOwnProperty.call(changes, "points")) {
    changes.points = normalizeOutlinePoints(changes.points);
  }
  if (Object.prototype.hasOwnProperty.call(changes, "roomId") && !findRoom(project, changes.roomId)) {
    throw modelError("roomNotFound");
  }
  // Угол подписи — из списка и числом, ровно как у метки: габарит и попадание
  // по клику считаются по этому же числу.
  if (Object.prototype.hasOwnProperty.call(changes, "labelAngle")) {
    if (!LABEL_ANGLES.includes(changes.labelAngle)) throw modelError("labelAngleUnknown");
  }
  const outlines = outlinesOf(project).map((outline) =>
    outline.id === outlineId ? { ...outline, ...changes } : outline,
  );
  return { project: withProject(project, { outlines }), outline: outlines.find((item) => item.id === outlineId) };
}

export function deleteOutline(project, outlineId) {
  const outline = findOutline(project, outlineId);
  if (!outline) throw modelError("outlineNotFound");
  const outlines = outlinesOf(project).filter((item) => item.id !== outlineId);
  return { project: withProject(project, { outlines }), deleted: outline };
}

// ——— правка вершин контура ————————————————————————————————————————————
//
// Обводка по стенам с первого раза не выходит: вершину двигают, добавляют
// между соседними и удаляют. Всё через updateOutline — второго места, где
// меняются точки контура, нет.

function outlinePointsAt(project, outlineId) {
  const outline = findOutline(project, outlineId);
  if (!outline) throw modelError("outlineNotFound");
  return [...outline.points];
}

export function moveOutlinePoint(project, outlineId, index, point) {
  const points = outlinePointsAt(project, outlineId);
  if (!(index >= 0 && index < points.length)) throw modelError("outlinePointNotFound");
  points[index] = { x: point.x, y: point.y };
  return updateOutline(project, outlineId, { points });
}

// Новая вершина встаёт после `index` — на сегменте от неё к следующей,
// замыкающий сегмент считается таким же (последняя → первая).
export function insertOutlinePoint(project, outlineId, index, point) {
  const points = outlinePointsAt(project, outlineId);
  if (!(index >= 0 && index < points.length)) throw modelError("outlinePointNotFound");
  points.splice(index + 1, 0, { x: point.x, y: point.y });
  return updateOutline(project, outlineId, { points });
}

export function removeOutlinePoint(project, outlineId, index) {
  const points = outlinePointsAt(project, outlineId);
  if (!(index >= 0 && index < points.length)) throw modelError("outlinePointNotFound");
  if (points.length <= OUTLINE_MIN_POINTS) throw modelError("shortOutline");
  points.splice(index, 1);
  return updateOutline(project, outlineId, { points });
}

// ——— направляющие схемы ————————————————————————————————————————————————
//
// Заказчик: «поставил 2 горизонтальных направляющих, 6 вертикальных и на
// перекрестия ставишь точки». Направляющие — рабочая оснастка, а не часть
// чертежа: на распечатку они не попадают, но лежат в объекте, потому что
// переживают перезагрузку и уезжают с файлом проекта.
//
// Живут **у схемы**: у каждого плана свои. Координата — **доля 0…1** от размера
// плана, как точки меток (ADR 002): при замене подложки они остаются там же,
// где их поставили, а не разъезжаются в пикселях. До таска 222 это было
// обещанием без исполнения: правка плана целиком (`applyPlanEdit`) двигала
// метки, контуры, калибровку и привязку, а направляющие оставляла как лежали —
// после поворота подложки они указывали поперёк (дефект D72).
export const GUIDE_AXES = ["h", "v"];

export function schemeGuides(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  return scheme && Array.isArray(scheme.guides) ? scheme.guides : [];
}

function withGuides(project, schemeId, guides, counters) {
  const schemes = project.schemes.map((scheme) => (scheme.id === schemeId ? { ...scheme, guides } : scheme));
  return withProject(project, counters ? { schemes, counters } : { schemes });
}

/**
 * Переписать направляющие схемы целиком — дверь для правок **всего плана**:
 * поворота с обрезкой (`panels/schemes.applyPlanEdit`) и смены размера
 * (`resizeSchemePlan`). Поштучные правки ходят своими дверьми; здесь список
 * едет разом, потому что преобразование плана трогает каждую.
 *
 * Род и доля проверяются тем же правилом, что у `addSchemeGuide`: доля
 * зажимается в 0…1. Направляющая, вышедшая за рамку обрезки, прижимается к
 * краю, а не пропадает: она рабочая оснастка, и прижатую видно, а пропавшую
 * человек ищет глазами.
 *
 * **Ничего не изменилось — тот же объект по ссылке** (G68): у схемы, которой
 * направляющих не ставили, не появляется ни пустого списка, ни `updatedAt`.
 */
export function setSchemeGuides(project, schemeId, guides) {
  requireScheme(project, schemeId);
  const before = schemeGuides(project, schemeId);
  const mint = idMint(project);
  const list = (Array.isArray(guides) ? guides : []).map((guide) => {
    if (!guide || !GUIDE_AXES.includes(guide.axis)) throw modelError("guideAxisUnknown");
    const at = clampFraction(Number(guide.at));
    if (!Number.isFinite(at)) throw modelError("guideAtInvalid");
    return { id: guide.id || mint.next("guides"), axis: guide.axis, at };
  });
  const same =
    before.length === list.length &&
    before.every((guide, index) => guide.id === list[index].id && guide.axis === list[index].axis && guide.at === list[index].at);
  if (same) return { project, guides: before, changed: false };
  return { project: withGuides(project, schemeId, list, mint.counters), guides: list, changed: true };
}

export function addSchemeGuide(project, schemeId, { axis, at } = {}) {
  requireScheme(project, schemeId);
  if (!GUIDE_AXES.includes(axis)) throw modelError("guideAxisUnknown");
  const mint = idMint(project);
  const guide = { id: mint.next("guides"), axis, at: clampFraction(Number(at)) };
  if (!Number.isFinite(guide.at)) throw modelError("guideAtInvalid");
  return {
    project: withGuides(project, schemeId, [...schemeGuides(project, schemeId), guide], mint.counters),
    guide,
  };
}

export function moveSchemeGuide(project, schemeId, guideId, at) {
  requireScheme(project, schemeId);
  const guides = schemeGuides(project, schemeId);
  if (!guides.some((guide) => guide.id === guideId)) throw modelError("guideNotFound");
  const value = clampFraction(Number(at));
  if (!Number.isFinite(value)) throw modelError("guideAtInvalid");
  const next = guides.map((guide) => (guide.id === guideId ? { ...guide, at: value } : guide));
  return { project: withGuides(project, schemeId, next), guide: next.find((guide) => guide.id === guideId) };
}

export function deleteSchemeGuide(project, schemeId, guideId) {
  requireScheme(project, schemeId);
  const guides = schemeGuides(project, schemeId);
  const deleted = guides.find((guide) => guide.id === guideId);
  if (!deleted) throw modelError("guideNotFound");
  return { project: withGuides(project, schemeId, guides.filter((guide) => guide.id !== guideId)), deleted };
}

// ——— масштаб плана: калибровка по отрезку ——————————————————————————————
//
// В первый день сборки заказчик сказал «масштаба и длин пока не надо» (G13),
// теперь — «давай делаем настоящий масштаб», и способ назвал сам: **калибровка
// по отрезку**. Показывают две точки на плане и говорят, сколько между ними
// метров. Это работает со сканом, с фотографией чертежа и с выгрузкой из любой
// программы — в отличие от «введите dpi», которого у фотографии нет вовсе.
//
// Масштаб живёт **у схемы**, а не у объекта: у этажей разные планы, снятые с
// разных чертежей и в разном разрешении, и общего масштаба у них не бывает.
//
// Точки калибровки хранятся **долями** плана, как точки меток (ADR 002), а не
// пикселями и не готовым «px на метр». Это и есть то, за что доли плачены:
// поворот и обрезка пересчитывают доли тем же преобразованием, что и метки,
// размер плана меняется вместе с ними — и метры остаются те же, без миграции
// и без второго места, где живёт правда о масштабе. Готовое число px/м
// приходилось бы пересчитывать на каждую правку картинки, и ошибка такого
// пересчёта врала бы молча — в метрах, по которым закупают ленту.
//
// Поля нет у схем прежней разметки, и это не ошибка: без калибровки длины
// просто не показываются, а всё остальное работает как раньше (G68).
// `FORMAT_VERSION` не поднят — отсутствие поля даёт прежний вид.

// Потолок разумного отрезка: сто километров между двумя точками одного плана
// не бывает, а опечатка в поле не должна уехать в файл масштабом.
export const PLAN_SCALE_METERS_MAX = 100000;

// Короткий отрезок калибровки. Ошибка в пару пикселей неизбежна — палец
// целится не точнее, — и она делится на длину отрезка: откалибровал по
// полуметровому проёму, получил проценты ошибки по всему плану. Мерка —
// доля диагонали плана, а не метры: промах руки задан в пикселях, и
// относительная ошибка считается в них же.
export const PLAN_SCALE_SHORT_SHARE = 0.08;

function planDiagonalPx(scheme) {
  const width = Number(scheme && scheme.width) || 0;
  const height = Number(scheme && scheme.height) || 0;
  return Math.hypot(width, height);
}

function scalePointOk(point) {
  return Boolean(point) && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y));
}

function scaleFraction(point) {
  return { x: clampFraction(Number(point.x)), y: clampFraction(Number(point.y)) };
}

// Длина отрезка в пикселях плана: доли умножаются на размер плана — тот самый
// обратный перевод, которым рисуется всё остальное.
function planSegmentPx(scheme, a, b) {
  const width = Number(scheme && scheme.width) || 0;
  const height = Number(scheme && scheme.height) || 0;
  return Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
}

/**
 * Калибровка схемы или `null`. Читать `scheme.scale` самому нельзя: у схемы
 * прежней разметки поля нет вовсе, а испорченное (ноль метров, выродившийся
 * в точку отрезок) здесь же превращается в «масштаба нет» — это честнее, чем
 * показать длину, посчитанную из мусора.
 */
export function planScaleOf(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  const raw = scheme && scheme.scale;
  if (!raw || !scalePointOk(raw.a) || !scalePointOk(raw.b)) return null;
  const meters = Number(raw.meters);
  if (!(meters > 0) || !Number.isFinite(meters)) return null;
  const a = scaleFraction(raw.a);
  const b = scaleFraction(raw.b);
  if (!(planSegmentPx(scheme, a, b) > 0)) return null;
  return { a, b, meters, setAt: raw.setAt || null };
}

// Пикселей плана на метр — то число, через которое считается любая длина.
// Ноль значит «масштаба нет»: ни одна длина наружу не выйдет.
export function planPixelsPerMeter(project, schemeId) {
  const scale = planScaleOf(project, schemeId);
  if (!scale) return 0;
  const px = planSegmentPx(findScheme(project, schemeId), scale.a, scale.b);
  return px > 0 ? px / scale.meters : 0;
}

export function planHasScale(project, schemeId) {
  return planPixelsPerMeter(project, schemeId) > 0;
}

/**
 * Размер всего плана в метрах — или `null` без калибровки. Это ещё и способ
 * проверить калибровку глазом: инженер знает, что дом по фасаду двенадцать
 * метров, и «план 12,4 × 8,6 м» подтверждает масштаб, а «124 × 86» выдаёт
 * запятую, поставленную не туда.
 */
export function planSizeMeters(project, schemeId) {
  const perMeter = planPixelsPerMeter(project, schemeId);
  if (!(perMeter > 0)) return null;
  const scheme = findScheme(project, schemeId);
  return { width: Number(scheme.width) / perMeter, height: Number(scheme.height) / perMeter };
}

// Слишком короткий отрезок калибровки. Не отказ, а повод спросить: решает
// пользователь, но молча такое проходить не должно.
export function planScaleShort(project, schemeId, { a, b } = {}) {
  const scheme = findScheme(project, schemeId);
  if (!scheme || !scalePointOk(a) || !scalePointOk(b)) return false;
  const px = planSegmentPx(scheme, scaleFraction(a), scaleFraction(b));
  const diagonal = planDiagonalPx(scheme);
  if (!(px > 0) || !(diagonal > 0)) return false;
  return px < diagonal * PLAN_SCALE_SHORT_SHARE;
}

/**
 * Калибровка: две точки плана (в долях) и расстояние между ними в метрах.
 * Метры запоминаются как сказал человек, px/м считается из них и из размера
 * плана на каждый вопрос — поэтому поворот и обрезка ничего здесь не портят.
 */
export function setPlanScale(project, schemeId, { a, b, meters } = {}) {
  const scheme = requireScheme(project, schemeId);
  if (!scalePointOk(a) || !scalePointOk(b)) throw modelError("scalePointsInvalid");
  const value = Number(meters);
  if (!Number.isFinite(value) || !(value > 0)) throw modelError("scaleMetersInvalid");
  if (value > PLAN_SCALE_METERS_MAX) throw modelError("scaleMetersTooBig", { max: PLAN_SCALE_METERS_MAX });
  const first = scaleFraction(a);
  const second = scaleFraction(b);
  // Отрезок в один пиксель плана — это не калибровка, а промах мышью:
  // масштаб из него вышел бы любым.
  if (!(planSegmentPx(scheme, first, second) >= 1)) throw modelError("scaleSegmentEmpty");
  const scale = {
    a: first,
    b: second,
    // Три знака после запятой: миллиметры в метрах, дальше — шум ввода.
    meters: Math.round(value * 1000) / 1000,
    setAt: nowIso(),
  };
  const schemes = project.schemes.map((item) => (item.id === schemeId ? { ...item, scale } : item));
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), scale };
}

// Снятие масштаба: поле **убирается**, а не обнуляется, — схема становится
// ровно такой, какой была до калибровки.
export function clearPlanScale(project, schemeId) {
  const scheme = requireScheme(project, schemeId);
  if (!Object.prototype.hasOwnProperty.call(scheme, "scale")) {
    return { project, scheme, cleared: false };
  }
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    const { scale, ...rest } = item;
    return rest;
  });
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), cleared: true };
}

/**
 * Длина ломаной в метрах — или `null`, когда у схемы нет калибровки. Считается
 * по тем же долям, что рисуются: сумма отрезков в пикселях плана, делённая на
 * px/м. Замкнутая ломаная (лента по периметру комнаты) считается с последним
 * отрезком — тем, который возвращается в первую вершину.
 */
export function planLengthMeters(project, schemeId, points, closed = false) {
  const perMeter = planPixelsPerMeter(project, schemeId);
  if (!(perMeter > 0)) return null;
  const scheme = findScheme(project, schemeId);
  const list = (Array.isArray(points) ? points : []).filter(scalePointOk).map(scaleFraction);
  if (list.length < 2) return 0;
  let px = 0;
  for (let index = 1; index < list.length; index += 1) {
    px += planSegmentPx(scheme, list[index - 1], list[index]);
  }
  if (closed && list.length > 2) px += planSegmentPx(scheme, list[list.length - 1], list[0]);
  return px / perMeter;
}

/**
 * Длина линейной метки в метрах — главный ответ этой задачи: сколько метров
 * ленты, трека или тёплого пола заказывать. У точечной метки длины нет
 * (`null`): её «длина» в карточке — размер изделия в миллиметрах, и путать их
 * нельзя. Без калибровки — тоже `null`, и нигде ничего не показывается.
 */
export function markLengthMeters(project, markId) {
  const mark = findMark(project, markId);
  if (!mark || mark.kind !== "line") return null;
  return planLengthMeters(project, mark.schemeId, mark.points, mark.closed);
}

/**
 * Метры числом для показа: запятая десятичным разделителем, как в чертеже,
 * и не больше двух знаков — калибровка руками точнее сантиметра не бывает,
 * а третий знак обещал бы точность, которой нет. Единицу приписывает строка
 * словаря (`scale.meters`), здесь только число.
 */
export function formatMeters(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "";
  return String(Math.round(number * 100) / 100).replace(".", ",");
}

// ——— чертёж: единицы и начало координат ———————————————————————————————
//
// Требование G174: «реализуем слои… рисуем все стены с указанием толщины и
// общая высота помещения задаётся, так же возможность разместить окна, двери…
// схему эту не переводим в растр, должна быть векторная». Разбор затеи и
// ответы заказчика — в таске 122; здесь только модель, без единой кнопки.
//
// **Это вторая система координат рядом с долями плана, и граница между ними
// названа словами в ADR 008.** Коротко: доли (ADR 002) остаются у меток,
// контуров, направляющих и калибровки — они живут **по чужой картинке**;
// чертёж живёт в **целых миллиметрах** от своего начала координат, потому что
// толщина стены 0,004 доли — это не толщина, а бессмыслица, а без подложки
// долям не от чего считаться вовсе.
//
// Целые, а не дробные, нарочно: стена 3000 мм остаётся 3000 мм через любое
// число правок, и — что важнее — **совпадение концов двух стен проверяется
// равенством**, без допуска. Цепочка стен поэтому надёжный граф, а не
// «почти сходится».
//
// Все поля с миллиметрами названы с хвостом `Mm` — ровно для того, чтобы в
// коде не перепутать их с долями, у которых хвоста нет.

// Потолок координаты и длины чертежа — километр. План больше километра
// по стороне — это опечатка в поле, а не дом.
export const DRAWING_MM_MAX = 1000000;

// Толще двух метров стен не бывает: это уже не стена, а объект схемы.
export const WALL_THICKNESS_MM_MAX = 2000;

// Высоты чертежа (помещение, проём, объект) мерятся тем же потолком, что
// высота у метки, — `MARK_DIMENSION_MAX`, сто метров. Иначе «розетка на 300»
// и «потолок 2700» жили бы по разным правилам, и в одном окне рядом стояли бы
// два разных предела.

/**
 * Координата чертежа: целые миллиметры, знак любой — начало координат внутри
 * плана, и стена левее него имеет отрицательный `x`.
 *
 * Запятая принимается наравне с точкой, дробное округляется: клик по холсту
 * даёт дробные миллиметры, и округлять их надо здесь, на границе модели, а не
 * в каждом вызывающем.
 */
export function drawingMmValue(value) {
  const raw = typeof value === "string" ? value.trim().replace(",", ".") : value;
  if (raw === "" || raw === null || raw === undefined) throw modelError("drawingMmInvalid");
  const number = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(number)) throw modelError("drawingMmInvalid");
  // `|| 0` здесь не от нуля, а от **минус нуля**: `Math.round(-0.4)` даёт
  // `-0`, и такая координата сравнивалась бы с нулём неравной — а совпадение
  // концов двух стен у нас проверяется именно равенством.
  const mm = Math.round(number) || 0;
  if (Math.abs(mm) > DRAWING_MM_MAX) throw modelError("drawingMmTooBig", { max: DRAWING_MM_MAX });
  return mm;
}

/** Размер чертежа: то же, но строго больше нуля — толщина, ширина, высота. */
export function drawingPositiveMm(value) {
  const mm = drawingMmValue(value);
  if (!(mm > 0)) throw modelError("drawingMmNotPositive");
  return mm;
}

/**
 * Отступ чертежа: то же, но не меньше нуля. Ноль — значение, а не пустота:
 * у двери высота от пола равна нулю, и стереть её в «не задано» было бы
 * враньём (то же правило, что у размеров метки).
 */
export function drawingOffsetMm(value) {
  const mm = drawingMmValue(value);
  if (mm < 0) throw modelError("drawingMmNegative");
  return mm;
}

/**
 * Необязательная высота: пусто (`""`, `null`, `undefined`) — «не задано».
 * У объекта схемы это значит «во всю высоту помещения», у схемы и помещения —
 * «высота не задана».
 *
 * Наружу — ради колонки чертежа (находка 9 разбора механик): она разбирает
 * набранное **полем за полем**, чтобы сказать, какое из пяти чисел не
 * понравилось, и правило разбора обязано быть модельным. Своё `Number()`
 * превращало «абв» в ноль молча.
 */
export function drawingHeightMm(value) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
  const mm = drawingPositiveMm(value);
  if (mm > MARK_DIMENSION_MAX) {
    throw modelError("drawingHeightTooBig", { max: MARK_DIMENSION_MAX, unit: strings.markSizes.unit });
  }
  return mm;
}

// Четверти оборота — те же, что у правки плана (`imagePrep.ROTATION_STEPS`).
// Повторены здесь, а не взяты оттуда: модель не знает ни о картинках, ни о
// браузере, и зависеть от модуля подготовки изображений не должна.
export const PLAN_TURNS = [0, 90, 180, 270];

/**
 * Начало координат чертежа на подложке — или `null`, если чертёж к подложке не
 * привязан (её нет, её заменили, или чертёж начали рисовать без неё).
 *
 * `at` — **доля** плана (ADR 002), куда попадает точка (0, 0) чертежа;
 * `turn` — на сколько повёрнуты оси чертежа относительно осей плана, по
 * часовой, четвертями оборота.
 *
 * Почему доля, а не пиксели: поворот и обрезка пересчитывают доли тем же
 * преобразованием, что точки меток, — ровно за это доли и плачены (ADR 002).
 * Почему ещё и `turn`: перенести одну точку мало. Повернули подложку на 90° —
 * вместе с картинкой повернулись и её стены, и чертёж обязан повернуться с
 * ними, иначе нарисованная стена ляжет поперёк той, по которой её обводили.
 * Четверть оборота — целое число, поэтому поворот туда и обратно возвращает
 * ровно прежнее значение, а миллиметры стен при этом **не трогаются вовсе**.
 */
export function planOriginOf(project, schemeId) {
  const scheme = findScheme(project, schemeId);
  const raw = scheme && scheme.origin;
  if (!raw || !scalePointOk(raw.at)) return null;
  const turn = Number(raw.turn) || 0;
  return { at: { x: Number(raw.at.x), y: Number(raw.at.y) }, turn: PLAN_TURNS.includes(turn) ? turn : 0 };
}

export function setPlanOrigin(project, schemeId, { at, turn = 0 } = {}) {
  requireScheme(project, schemeId);
  if (!scalePointOk(at)) throw modelError("originPointInvalid");
  const quarter = Number(turn) || 0;
  if (!PLAN_TURNS.includes(quarter)) throw modelError("originTurnUnknown");
  // Доля **не** зажимается в 0…1, в отличие от точек меток: начало координат —
  // якорь, а не место, на которое смотрят. Прижми его к краю при обрезке — и
  // уехал бы весь чертёж целиком, все стены разом.
  const origin = { at: { x: Number(at.x), y: Number(at.y) }, turn: quarter };
  const schemes = project.schemes.map((item) => (item.id === schemeId ? { ...item, origin } : item));
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), origin };
}

/** Снятие привязки: поле **убирается**, а не обнуляется. */
export function clearPlanOrigin(project, schemeId) {
  const scheme = requireScheme(project, schemeId);
  if (!Object.prototype.hasOwnProperty.call(scheme, "origin")) return { project, scheme, cleared: false };
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    const { origin, ...rest } = item;
    return rest;
  });
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), cleared: true };
}

// Поворот вектора на четверть оборота по часовой — в экранных осях, где `y`
// вниз. Та же арифметика, что у `imagePrep.transformOffset` для смещения
// подписи: вектор внутри картинки едет вместе с картинкой.
function turnVector(point, turn) {
  if (turn === 90) return { x: -point.y, y: point.x };
  if (turn === 180) return { x: -point.x, y: -point.y };
  if (turn === 270) return { x: point.y, y: -point.x };
  return { x: point.x, y: point.y };
}

/**
 * Мост между системами: точка чертежа (мм) в доли плана — или `null`, если
 * моста нет. Нужны обе половины: калибровка (таск 111) даёт пиксели на метр,
 * привязка — начало координат и поворот. Нет хотя бы одной — чертёж на
 * подложку не ложится, и показывать его там нельзя.
 */
export function planMmToFraction(project, schemeId, pointMm) {
  const perMeter = planPixelsPerMeter(project, schemeId);
  const origin = planOriginOf(project, schemeId);
  if (!(perMeter > 0) || !origin || !pointMm) return null;
  const scheme = findScheme(project, schemeId);
  const width = Number(scheme.width) || 0;
  const height = Number(scheme.height) || 0;
  if (!(width > 0) || !(height > 0)) return null;
  const px = turnVector(
    { x: (Number(pointMm.x) / 1000) * perMeter, y: (Number(pointMm.y) / 1000) * perMeter },
    origin.turn,
  );
  return { x: origin.at.x + px.x / width, y: origin.at.y + px.y / height };
}

/** Обратный перевод: доля плана в целые миллиметры чертежа. */
export function planFractionToMm(project, schemeId, point) {
  const perMeter = planPixelsPerMeter(project, schemeId);
  const origin = planOriginOf(project, schemeId);
  if (!(perMeter > 0) || !origin || !scalePointOk(point)) return null;
  const scheme = findScheme(project, schemeId);
  const width = Number(scheme.width) || 0;
  const height = Number(scheme.height) || 0;
  if (!(width > 0) || !(height > 0)) return null;
  const px = { x: (Number(point.x) - origin.at.x) * width, y: (Number(point.y) - origin.at.y) * height };
  const back = turnVector(px, (360 - origin.turn) % 360);
  return { x: Math.round((back.x / perMeter) * 1000), y: Math.round((back.y / perMeter) * 1000) };
}

/**
 * **Сдвиг**, а не точка: вектор в долях плана — в целые миллиметры чертежа,
 * или `null`, если моста нет. Нужен там, где рука ведёт знак по плану, а
 * переезжает вещь в миллиметрах (`moveMarkPlace`).
 *
 * Считается разностью двух переводов, а не своей арифметикой из `perMeter` и
 * `turn`: перевод один на всю сборку, и формула сдвига обязана быть той же
 * самой, иначе поворот плана или смена калибровки развели бы точку и вектор.
 * Отсчёт идёт от начала координат — там перевод даёт ровно (0, 0), — поэтому
 * округление до миллиметра случается один раз, на самом векторе.
 */
export function planShiftToMm(project, schemeId, shift) {
  const origin = planOriginOf(project, schemeId);
  if (!origin || !shift || !Number.isFinite(Number(shift.x)) || !Number.isFinite(Number(shift.y))) return null;
  const from = planFractionToMm(project, schemeId, origin.at);
  const to = planFractionToMm(project, schemeId, {
    x: origin.at.x + Number(shift.x),
    y: origin.at.y + Number(shift.y),
  });
  if (!from || !to) return null;
  return { x: to.x - from.x, y: to.y - from.y };
}

// ——— чертёж: стены —————————————————————————————————————————————————————
//
// **Стена — один отрезок, а не полилиния.** Решение объяснено развёрнуто,
// потому что от него зависит всё остальное (таск 122, развилка 1):
//
//   — проём живёт в стене отступом от её начала. У полилинии «отступ вдоль»
//     пересекал бы углы, и проём мог бы оказаться наполовину на одной стене,
//     наполовину на другой — чего не бывает;
//   — развёртка стены, ради которой всё затевается, — это одна плоская грань,
//     то есть ровно один отрезок. Полилинию пришлось бы резать на отрезки при
//     отрисовке и заново раздавать проёмы по кускам — угадывая;
//   — толщина принадлежит куску: несущая 400 и перегородка 100 — разные стены,
//     и правка толщины одного куска полилинии требовала бы её разрезать;
//   — удаление куска из цепочки не рвёт её соседей.
//
// Полилиния при этом не потеряна: она остаётся **жестом рисования** — таск 124
// заведёт из одного росчерка цепочку стен с общими концами. Соседство
// выражено не ссылкой, а совпадением точек, и в целых миллиметрах это
// совпадение точное.
//
// Стены лежат списком **у объекта**, а не внутри схемы: по `id` их сливает
// `merge.js`, и вложенный в схему чертёж сливался бы одним куском — двое
// рисовали бы по очереди, а не вместе.

function wallsOf(project) {
  return project && Array.isArray(project.walls) ? project.walls : [];
}

/** Стены схемы. Порядок — только отсюда, своей сортировки не заводить. */
export function wallsOnScheme(project, schemeId) {
  return wallsOf(project).filter((wall) => wall.schemeId === schemeId);
}

export function findWall(project, wallId) {
  if (!wallId) return null;
  return wallsOf(project).find((wall) => wall.id === wallId) || null;
}

function requireWall(project, wallId) {
  const wall = findWall(project, wallId);
  if (!wall) throw modelError("wallNotFound");
  return wall;
}

function drawingPointMm(point) {
  if (!point || typeof point !== "object") throw modelError("drawingMmInvalid");
  return { x: drawingMmValue(point.x), y: drawingMmValue(point.y) };
}

function wallThicknessMm(value) {
  const mm = drawingOffsetMm(value);
  if (mm > WALL_THICKNESS_MM_MAX) throw modelError("wallThicknessTooBig", { max: WALL_THICKNESS_MM_MAX });
  return mm;
}

/**
 * Длина стены в целых миллиметрах. Корень из целых чисел целым не бывает,
 * поэтому округляется здесь — и в одном месте, иначе проверка «проём влез» и
 * подпись длины расходились бы на миллиметр.
 */
/**
 * Единичные векторы стены: `u` — вдоль, от `a` к `b`; `n` — **влево** от него.
 * «Влево» — то же слово, которым названа сторона открывания двери: та, что
 * слева, если идти от `a` к `b`. Ось `y` на экране растёт вниз, поэтому левая
 * нормаль это `(u.y, −u.x)`, и перевёрнут этот знак ровно здесь, в одном месте
 * на всю сборку.
 *
 * Живёт в модели, а не в отрисовке: это геометрия самой стены, и нужна она не
 * только тому, кто рисует, — развёртка считает по ней стороны и проекции.
 */
export function wallVectors(wall) {
  if (!wall) return null;
  const dx = Number(wall.bMm.x) - Number(wall.aMm.x);
  const dy = Number(wall.bMm.y) - Number(wall.aMm.y);
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  // `|| 0` — от **минус нуля**: у вертикальной стены `−dx / len` даёт `-0`, и
  // он поехал бы дальше в координаты створки (ADR 008, `drawingMmValue`).
  return {
    len,
    u: { x: dx / len || 0, y: dy / len || 0 },
    n: { x: dy / len || 0, y: -dx / len || 0 },
  };
}

/** Расстояние в единицах входных координат. Допуск в мм или пикселях задаёт вызывающий. */
export function segmentDistance2D(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = dx * dx + dy * dy;
  if (length === 0) return Math.hypot(point.x - from.x, point.y - from.y);
  let t = ((point.x - from.x) * dx + (point.y - from.y) * dy) / length;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

export const segmentDistanceMm = segmentDistance2D;

export function wallLengthMm(wall) {
  if (!wall || !wall.aMm || !wall.bMm) return 0;
  return Math.round(Math.hypot(Number(wall.bMm.x) - Number(wall.aMm.x), Number(wall.bMm.y) - Number(wall.aMm.y)));
}

export function addWall(project, { schemeId, aMm, bMm, thicknessMm, thicknessOffsetMm = 0, thicknessAnchor } = {}) {
  requireScheme(project, schemeId);
  const a = drawingPointMm(aMm);
  const b = drawingPointMm(bMm);
  if (a.x === b.x && a.y === b.y) throw modelError("wallPointsSame");
  const mint = idMint(project);
  const wall = { id: mint.next("walls"), schemeId, aMm: a, bMm: b, thicknessMm: wallThicknessMm(thicknessMm) };
  const offset = wallThicknessOffsetValue(thicknessOffsetMm);
  if (offset) wall.thicknessOffsetMm = offset;
  if (thicknessAnchor !== undefined) {
    wallThicknessAnchorValue(thicknessAnchor);
    wall.thicknessAnchor = thicknessAnchor;
    const anchored = wallThicknessAnchorOffset(wall.thicknessMm, thicknessAnchor);
    if (anchored) wall.thicknessOffsetMm = anchored;
    else delete wall.thicknessOffsetMm;
  }
  return {
    project: withProject(project, { walls: [...wallsOf(project), wall], counters: mint.counters }),
    wall,
  };
}

/** Длина стены: начало неподвижно, общий конечный узел перемещается целиком.
 * Все проверки выполняются до возврата результата: при отказе исходный объект цел.
 */
export function setWallLength(project, wallId, value) {
  const wall = requireWall(project, wallId);
  const length = drawingPositiveMm(value);
  if (wallLengthMm(wall) === length) return { project, changed: false };
  const dx = wall.bMm.x - wall.aMm.x;
  const dy = wall.bMm.y - wall.aMm.y;
  const previous = Math.hypot(dx, dy);
  const point = drawingPointMm({
    x: wall.aMm.x + dx * length / previous,
    y: wall.aMm.y + dy * length / previous,
  });
  let next = project;
  for (const item of wallsOnScheme(project, wall.schemeId)) {
    const patch = {};
    for (const end of ["aMm", "bMm"]) {
      if (item[end].x === wall.bMm.x && item[end].y === wall.bMm.y) patch[end] = point;
    }
    if (Object.keys(patch).length) next = updateWall(next, item.id, patch).project;
  }
  return { project: next, changed: true };
}

/**
 * Правка стены. Концы двигаются, толщина меняется — а проёмы остаются там,
 * где стояли: отступ отсчитывается от конца `a`, поэтому проём едет вместе со
 * стеной, как и задумано.
 *
 * Укоротить стену **под** проёмом нельзя: модель отказывает (`openingOutsideWall`).
 * Прижать проём к новому концу значило бы угадать, что человек хотел, а
 * промолчать — оставить проём, висящий в воздухе, и соврать в развёртке.
 */
export function updateWall(project, wallId, patch = {}) {
  const current = requireWall(project, wallId);
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "aMm")) next.aMm = drawingPointMm(patch.aMm);
  if (Object.prototype.hasOwnProperty.call(patch, "bMm")) next.bMm = drawingPointMm(patch.bMm);
  if (Object.prototype.hasOwnProperty.call(patch, "thicknessMm")) next.thicknessMm = wallThicknessMm(patch.thicknessMm);
  if (Object.prototype.hasOwnProperty.call(patch, "thicknessOffsetMm")) {
    const offset = wallThicknessOffsetValue(patch.thicknessOffsetMm);
    if (offset) next.thicknessOffsetMm = offset;
    else delete next.thicknessOffsetMm;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "thicknessAnchor")) {
    if (patch.thicknessAnchor === null) delete next.thicknessAnchor;
    else { wallThicknessAnchorValue(patch.thicknessAnchor); next.thicknessAnchor = patch.thicknessAnchor; }
  }
  if (next.thicknessAnchor) {
    const offset = wallThicknessAnchorOffset(next.thicknessMm, next.thicknessAnchor);
    if (offset) next.thicknessOffsetMm = offset;
    else delete next.thicknessOffsetMm;
  }
  if (next.aMm.x === next.bMm.x && next.aMm.y === next.bMm.y) throw modelError("wallPointsSame");
  const length = wallLengthMm(next);
  for (const opening of openingsInWall(project, wallId)) {
    checkOpeningFits(opening, length);
  }
  const walls = wallsOf(project).map((wall) => (wall.id === wallId ? next : wall));
  return { project: withProject(project, { walls }), wall: next };
}

/** Миграция optional-смещения: отсутствие означает прежнюю симметрию.
 * Старым стенам ключ не дописывается; ошибочные новые данные не угадываются.
 * Используется обеими трубами открытия — ZIP и IndexedDB.
 */
export function migrateWallThicknessOffsets(project) {
  for (const wall of wallsOf(project)) {
    if (wall.thicknessAnchor !== undefined) {
      wallThicknessAnchorValue(wall.thicknessAnchor);
      if ((wall.thicknessOffsetMm || 0) !== wallThicknessAnchorOffset(wall.thicknessMm, wall.thicknessAnchor)) throw modelError("drawingMmInvalid");
    }
    if (!Object.prototype.hasOwnProperty.call(wall, "thicknessOffsetMm")) continue;
    if (typeof wall.thicknessOffsetMm !== "number") throw modelError("drawingMmInvalid");
    wallThicknessOffsetValue(wall.thicknessOffsetMm);
  }
  return project;
}

/** Чтение стороны не меняет старую стену; произвольное смещение не угадывается. */
export function wallThicknessAnchorOf(wall) {
  if (wall.thicknessAnchor) return wall.thicknessAnchor;
  const offset = Number(wall.thicknessOffsetMm) || 0;
  if (!offset) return "center";
  if (offset === wall.thicknessMm / 2) return "left";
  if (offset === -wall.thicknessMm / 2) return "right";
  return "";
}

function wallThicknessAnchorValue(side) {
  if (!["center", "left", "right"].includes(side)) throw modelError("drawingMmInvalid");
  return side;
}

function wallThicknessAnchorOffset(thickness, side) {
  return side === "left" ? thickness / 2 : side === "right" ? -thickness / 2 : 0;
}

/** Выбрать расположение тела относительно неизменной оси, включая стену 0 мм. */
export function setWallThicknessAnchor(project, wallId, side) {
  const wall = requireWall(project, wallId);
  wallThicknessAnchorValue(side);
  if (wall.thicknessAnchor === side) return { project, changed: false };
  return { project: updateWall(project, wallId, { thicknessAnchor: side }).project, changed: true };
}

function wallThicknessOffsetValue(value) {
  if (!Number.isFinite(value) || Math.abs(value) > DRAWING_MM_MAX || !Number.isInteger(value * 2)) throw modelError("drawingMmInvalid");
  return value || 0;
}

/** Изменить толщину, сохранив противоположную выбранной стороне грань.
 * Ось стены и её общие вершины не двигаются. Симметричная правка сохраняет
 * текущий центр тела, в том числе после прежней односторонней правки.
 */
export function setWallThickness(project, wallId, value, side = "center") {
  const wall = requireWall(project, wallId);
  const thickness = wallThicknessMm(value);
  if (!["center", "left", "right"].includes(side)) throw modelError("drawingMmInvalid");
  if (thickness === wall.thicknessMm) return { project, changed: false };
  if (wall.thicknessAnchor && side === "center") return { project: updateWall(project, wallId, { thicknessMm: thickness }).project, changed: true };
  const delta = thickness - wall.thicknessMm;
  const offset = (Number(wall.thicknessOffsetMm) || 0) + (side === "left" ? delta / 2 : side === "right" ? -delta / 2 : 0);
  wallThicknessOffsetValue(offset);
  return { project: updateWall(project, wallId, { thicknessMm: thickness, thicknessOffsetMm: offset, thicknessAnchor: null }).project, changed: true };
}

/**
 * Удаление стены уносит её проёмы — они живут в ней и нигде больше, — и
 * снимает привязку к ней у меток. Метка при этом остаётся на месте: привязка
 * говорит, на какой стене розетка, а не где она на плане.
 */
export function deleteWall(project, wallId) {
  const wall = requireWall(project, wallId);
  const walls = wallsOf(project).filter((item) => item.id !== wallId);
  const openings = openingsOf(project).filter((opening) => opening.wallId !== wallId);
  const marks = project.marks.map((mark) => (mark.wallId === wallId ? markWithoutWall(mark) : mark));
  return { project: withProject(project, { walls, openings, marks }), deleted: wall };
}

/**
 * Габарит нарисованного на схеме — в миллиметрах, или `null`, если не
 * нарисовано ничего. Это и есть «размер схемы без подложки»: `scheme.width` и
 * `height` у неё нули (подложки нет), и единственный размер, который у такой
 * схемы бывает, — размер самого чертежа.
 */
export function drawingBoundsMm(project, schemeId) {
  const points = [];
  for (const wall of wallsOnScheme(project, schemeId)) points.push(wall.aMm, wall.bMm);
  for (const object of schemeObjectsOnScheme(project, schemeId)) points.push(...schemeObjectCorners(object));
  if (points.length === 0) return null;
  const xs = points.map((point) => Number(point.x));
  const ys = points.map((point) => Number(point.y));
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  return { minX, minY, maxX, maxY, widthMm: maxX - minX, heightMm: maxY - minY };
}

// ——— имена углов и стен ————————————————————————————————————————————————
//
// Требование G200, слова заказчика: «Стенам сделай наименования для каждой —
// один край А, второй Б, то есть стена АБ, вторая стена, смежная с этой БВ. То
// есть буквы присваиваются углам. Если стен много, то добавляй вторую букву —
// АА-АБ и т.д.»
//
// **Буква принадлежит углу, а не стене** — в этом всё требование. Смежные
// стены делят букву общего угла, и по именам видно, что они сходятся: АБ и БВ
// встречаются в углу Б. Назови буквами сами стены — и соседство пропадёт.
//
// **Имена — производная, а не данные.** Здесь они считаются от чертежа и в
// объект не пишутся ни одним полем (G68). Записанное имя разошлось бы с
// геометрией при первой правке: передвинул конец стены — угол стал другим, а
// буква осталась бы прежней и соврала.
//
// **Угол — это точка, в которой сошлись концы.** Концы стен совпадают точно,
// миллиметр в миллиметр (ADR 008), поэтому угол находится равенством, без
// допуска, и буква у него одна на всех сошедшихся. Стена, ни с кем не
// сошедшаяся, получает свои две буквы: конец без соседа — тоже угол.

/**
 * Буквы обозначений — русский алфавит **без** Ё, З, Й, О, Х, Ц, Ч, Щ, Ъ, Ы, Ь.
 *
 * Список не придуман: ровно эти одиннадцать букв запрещает ГОСТ 21.101 для
 * обозначения координационных осей на строительных чертежах — то есть для
 * того же самого дела. У каждой свой изъян на бумаге: у Ё и Й точки и галочка
 * пропадают при печати и копировании, З и О читаются как 3 и 0 среди размеров,
 * Х похожа на знак умножения и на перечёркивание, Ц, Ч и Щ путаются друг с
 * другом и с 4, а Ъ, Ы и Ь прописными не бывают вовсе и читаются как опечатка.
 * Своего списка мы не заводим: чертёж попадает к монтажнику, который привык к
 * осям по ГОСТу.
 */
export const WALL_LETTERS = "АБВГДЕЖИКЛМНПРСТУФШЭЮЯ";

/**
 * Буква угла по его номеру в обходе: `0` → «А», `21` → «Я», `22` → «АА».
 *
 * После алфавита идут двухбуквенные — так заказчик и сказал («добавляй вторую
 * букву — АА-АБ»). Счёт бижективный, как у столбцов таблицы: после «АЯ» идёт
 * «БА», после «ЯЯ» — «ААА». Двадцать две буквы дают 22 угла однобуквенными и
 * 506 всего двумя — на квартиру и на дом с запасом.
 */
export function wallCornerLetter(index) {
  const base = WALL_LETTERS.length;
  let left = Math.floor(Number(index));
  if (!(left >= 0)) return "";
  let name = "";
  do {
    name = WALL_LETTERS[left % base] + name;
    left = Math.floor(left / base) - 1;
  } while (left >= 0);
  return name;
}

/**
 * Имя стены из букв её углов.
 *
 * Однобуквенные углы пишутся слитно — «стена АБ», как сказал заказчик;
 * двухбуквенные через дефис — «АА-АБ», как он же их и записал. Дефис здесь не
 * украшение: слитное «ААБ» читалось бы и как «АА + Б», и как «А + АБ», а по
 * имени стены ещё предстоит привязывать метки руками (G202).
 */
export function wallNameOf(aLetter, bLetter) {
  if (!aLetter || !bLetter) return "";
  const long = aLetter.length > 1 || bLetter.length > 1;
  return long ? aLetter + "-" + bLetter : aLetter + bLetter;
}

// Угол по координатам: ключ из целых миллиметров. Равенство, а не допуск —
// ADR 008 платил за целые миллиметры ровно этим.
function wallCornerKey(point) {
  return Math.round(Number(point.x)) + ":" + Math.round(Number(point.y));
}

// Направление ребра — углом **по часовой от севера**: ось `y` на плане растёт
// вниз, поэтому восток это +90°, юг +180°, запад +270°.
function wallEdgeTurn(from, to) {
  const turn = Math.atan2(to.x - from.x, -(to.y - from.y));
  return turn < 0 ? turn + Math.PI * 2 : turn;
}

/**
 * Углы чертежа с буквами — и то, из каких углов составлено имя каждой стены.
 *
 * **Устойчивость порядка здесь важнее всего остального.** Тот же чертёж обязан
 * давать те же имена при каждом открытии: иначе ручная привязка метки к «стене
 * БВ» однажды покажет на другую стену. Поэтому порядок считается **только от
 * геометрии** — ни порядок стен в списке, ни направление, в котором их рисовали,
 * на буквы не влияют.
 *
 * Правило взято у таска 130, где так же нормализован обход контура комнаты:
 *
 * 1. Стены разбираются на **граф**: узлы — углы, рёбра — сами стены. Несвязных
 *    кусков может быть сколько угодно (отдельная перегородка, второй корпус).
 * 2. Каждый кусок начинается с угла, **ближайшего к левому верхнему углу его
 *    габарита**; при равенстве — тот, что выше, затем левее. Куски идут в том
 *    же порядке по своим началам.
 * 3. Из угла обход уходит по ребру, **первому по часовой от севера**, и так в
 *    глубину, пока не кончатся непройденные стены; потом возвращается к
 *    последнему углу, где они остались. Буква выдаётся углу при первой встрече.
 *
 * На простой комнате из четырёх стен это ровно обход по часовой: А в левом
 * верхнем углу, дальше Б, В, Г — и стены читаются АБ, БВ, ВГ, АГ. На чертеже
 * посложнее это уже не кольцо, а обход в глубину с ветками по часовой — но
 * устойчивость от этого не зависит, а она и есть цена вопроса.
 */
function wallNaming(project, schemeId) {
  const nodes = new Map();
  const nodeAt = (point) => {
    const key = wallCornerKey(point);
    if (!nodes.has(key))
      nodes.set(key, { key, x: Math.round(Number(point.x)), y: Math.round(Number(point.y)), links: [] });
    return nodes.get(key);
  };
  const byWall = new Map();
  for (const wall of wallsOnScheme(project, schemeId)) {
    const a = nodeAt(wall.aMm);
    const b = nodeAt(wall.bMm);
    // Концов в одной точке у стены не бывает (`wallPointsSame`), но округление
    // ключа теоретически может их сложить — такая стена ребром не становится.
    if (a === b) continue;
    const edge = { wallId: wall.id, a, b };
    byWall.set(wall.id, edge);
    a.links.push({ edge, to: b });
    b.links.push({ edge, to: a });
  }
  for (const node of nodes.values()) {
    node.links.sort(
      (first, second) =>
        wallEdgeTurn(node, first.to) - wallEdgeTurn(node, second.to) ||
        first.to.y - second.to.y ||
        first.to.x - second.to.x,
    );
  }
  // Связные куски и начало каждого.
  const taken = new Set();
  const parts = [];
  for (const node of nodes.values()) {
    if (taken.has(node.key)) continue;
    taken.add(node.key);
    const stack = [node];
    const group = [];
    while (stack.length > 0) {
      const current = stack.pop();
      group.push(current);
      for (const link of current.links) {
        if (taken.has(link.to.key)) continue;
        taken.add(link.to.key);
        stack.push(link.to);
      }
    }
    parts.push({ group, start: wallPartStart(group) });
  }
  parts.sort((first, second) => first.start.y - second.start.y || first.start.x - second.start.x);
  // Обход в глубину: буква выдаётся углу при первой встрече.
  const corners = [];
  const letters = new Map();
  const order = new Map();
  const give = (node) => {
    if (letters.has(node.key)) return;
    const letter = wallCornerLetter(corners.length);
    order.set(letter, corners.length);
    letters.set(node.key, letter);
    corners.push({ letter, atMm: { x: node.x, y: node.y }, wallIds: node.links.map((link) => link.edge.wallId) });
  };
  for (const part of parts) {
    give(part.start);
    const used = new Set();
    const stack = [part.start];
    while (stack.length > 0) {
      const node = stack[stack.length - 1];
      const next = node.links.find((link) => !used.has(link.edge));
      if (!next) {
        stack.pop();
        continue;
      }
      used.add(next.edge);
      give(next.to);
      stack.push(next.to);
    }
  }
  const walls = new Map();
  for (const [wallId, edge] of byWall) {
    const aLetter = letters.get(edge.a.key) || "";
    const bLetter = letters.get(edge.b.key) || "";
    // Имя составлено **в порядке букв**, а не концов стены: иначе стена,
    // нарисованная справа налево, звалась бы «БА», и одна комната читалась бы
    // то так, то так. Концы при этом названы каждый своей буквой — развёртке
    // нужно знать, какой угол у неё слева на листе.
    const ahead = order.get(aLetter) <= order.get(bLetter);
    walls.set(wallId, {
      wallId,
      aLetter,
      bLetter,
      name: ahead ? wallNameOf(aLetter, bLetter) : wallNameOf(bLetter, aLetter),
    });
  }
  return { corners, walls };
}

// Начало обхода куска: угол, ближайший к левому верхнему углу его габарита.
// Равенство разводится по «выше, затем левее» — на симметричной комнате до
// угла габарита одинаково далеко сразу двум вершинам, и без этого правила
// буквы зависели бы от порядка стен в списке.
function wallPartStart(group) {
  const minX = Math.min(...group.map((node) => node.x));
  const minY = Math.min(...group.map((node) => node.y));
  let best = null;
  for (const node of group) {
    const gap = Math.hypot(node.x - minX, node.y - minY);
    const better =
      best === null ||
      gap < best.gap - 1e-9 ||
      (gap <= best.gap + 1e-9 && (node.y < best.node.y || (node.y === best.node.y && node.x < best.node.x)));
    if (better) best = { gap, node };
  }
  return best.node;
}

/**
 * Углы чертежа схемы: `[{letter, atMm, wallIds}]` в порядке обхода (он же
 * порядок букв). Пустой список — стен на схеме нет.
 */
export function wallCorners(project, schemeId) {
  return wallNaming(project, schemeId).corners;
}

/**
 * Углы как **цели магнита** «от угла до угла» (таск 266, G386):
 * `[{x, y, letter}]` в миллиметрах чертежа, порядок — тот же, что у букв.
 *
 * **Что считается углом — не решается заново.** Угол здесь тот же, что носит
 * букву и ездит в имени стены («АБ»): узел `wallNaming`, то есть конец стены,
 * сложенный с концами всех стен, пришедших в ту же точку. Поэтому магнит ловит
 * ровно то, что человек **видит нарисованным** — кружок с буквой
 * (`render.drawDrawingLetters`), — и учить его отдельно нечему. Своего разбора
 * геометрии у магнита нет: второй ответ на «что такое угол» разошёлся бы с
 * буквами на первой же правке.
 *
 * Сюда попадают: концы цепочки, стыки стен (у них один узел на всех) и торец
 * перегородки, упёртой в середину чужой стены, — он конец своей стены, и узел у
 * него свой. **Не попадает перекрестие двух стен, прошедших одна сквозь
 * другую:** там нет конца ни у одной, буквы у него нет тоже, и считать его
 * значило бы придумать точку, которой на чертеже не нарисовано (перебор пар
 * стен на каждый ход мыши — отдельная цена к тому же).
 *
 * `options.skipWallIds` убирает углы названных стен: **свой угол стена ловить
 * не должна** — она либо стояла бы приклеенной к месту, с которого её повели,
 * либо схлопнулась бы сама в себя. Список, а не одно имя (таск 271): у вершины
 * цепочки с рукой едут **все** стены, чей конец стоит в этом узле
 * (`workshopMoveVertex`), и одного имени на них не хватило бы.
 *
 * Фильтр считается **по стене, а не по точке**: угол, за который названная
 * стена держится вместе с соседкой, уходит целиком. Так решено в таске 266, и
 * правило остаётся прежним — предлагать точку, в которой едущая стена
 * перестанет быть стеной, нельзя, а разбирать, какая из двух стен в этом узле
 * едет, значило бы второй ответ на «чей это угол».
 */
export function wallCornerTargets(project, schemeId, options = {}) {
  const skip = Array.isArray(options.skipWallIds) ? options.skipWallIds.filter(Boolean) : [];
  const corners = wallCorners(project, schemeId);
  const fit =
    skip.length === 0
      ? corners
      : corners.filter((corner) => !corner.wallIds.some((wallId) => skip.includes(wallId)));
  return fit.map((corner) => ({ x: corner.atMm.x, y: corner.atMm.y, letter: corner.letter }));
}

/**
 * Имена стен схемы: `[{wallId, name, aLetter, bLetter}]` в порядке
 * `wallsOnScheme`. Своей сортировки не заводить — порядок сущностей только из
 * модели.
 */
export function wallNames(project, schemeId) {
  const named = wallNaming(project, schemeId).walls;
  return wallsOnScheme(project, schemeId)
    .map((wall) => named.get(wall.id))
    .filter(Boolean);
}

/** Имя одной стены — «АБ». Пустая строка, если стены такой нет. */
export function wallName(project, wallId) {
  const wall = findWall(project, wallId);
  if (!wall) return "";
  const named = wallNaming(project, wall.schemeId).walls.get(wallId);
  return named ? named.name : "";
}

// ——— чертёж идёт за исправленным масштабом ——————————————————————————————
//
// Требование G186, таск 134. Слова заказчика: «если ошибся с масштабом то при
// его изменении чертёж может не совпасть, как бы масштабировать его. Точнее
// только стены, проёмы и т.д. не меняем в размере».
//
// Откуда беда: чертёж живёт в миллиметрах, подложка — в долях плана, связывает
// их калибровка. Обвели стены при одном масштабе, нашли ошибку, откалибровали
// заново — и стены остались прежней длины в миллиметрах, а подложка стала
// другого размера в метрах. Чертёж съехал, и руками это не поправить.
//
// **Что пересчитывается, а что нет**, заказчик назвал сам, и разделение
// верное: пересчитываются **координаты** (вершины стен, отступ проёма вдоль
// стены, место объекта, привязка метки к стене), не пересчитываются
// **введённые руками размеры** (толщина стены, ширина и высота проёма,
// габариты объекта, высоты помещений). Координаты сняты с подложки и ошиблись
// вместе с ней; размеры человек вводил числом, и они верны независимо от того,
// какой масштаб стоял у плана.
//
// Проверка на радиаторе под окном: окно уедет вместе со стеной, радиатор —
// вместе со своим местом, но оба останутся прежнего размера. Перестал
// помещаться — это честный ответ, а не ошибка пересчёта.

/**
 * Во сколько раз чертёж должен вырасти, чтобы остаться на том же месте
 * картинки после перекалибровки. `null` — считать не из чего (масштаба не было
 * или не стало) или пересчитывать нечего (множитель единица).
 *
 * **Откуда дробь.** Точка чертежа ложится на план через «пикселей плана в
 * миллиметре»: смещение в пикселях равно `мм · px_на_метр / 1000`. Чтобы
 * смещение в пикселях осталось прежним при новой калибровке, миллиметры обязаны
 * измениться обратно пропорционально: `мм' = мм · px_было / px_стало`.
 *
 * Проверка в уме: план считали по 100 px/м (12 м по ширине), оказалось 50 px/м
 * (24 м) — всё вдвое крупнее, множитель 2. Так и выходит: 100 / 50.
 */
export function drawingScaleFactor(before, after, schemeId) {
  const was = planPixelsPerMeter(before, schemeId);
  const now = planPixelsPerMeter(after, schemeId);
  if (!(was > 0) || !(now > 0)) return null;
  const factor = was / now;
  if (!Number.isFinite(factor) || !(factor > 0) || factor === 1) return null;
  return factor;
}

/**
 * Сколько чего в чертеже схемы — цена вопроса, который задают перед
 * пересчётом. «Чертёж станет в 1,2 раза крупнее: 14 стен, 3 проёма, 2 объекта»
 * понятнее, чем «пересчитать?».
 *
 * Метки считаются только привязанные к стенам: остальных пересчёт не касается
 * вовсе — они живут долями плана и за калибровкой идут сами (ADR 002).
 */
export function drawingCounts(project, schemeId) {
  const walls = wallsOnScheme(project, schemeId);
  const wallIds = new Set(walls.map((wall) => wall.id));
  const openings = openingsOf(project).filter((opening) => wallIds.has(opening.wallId)).length;
  const marks = (project.marks || []).filter((mark) => mark.wallId && wallIds.has(mark.wallId)).length;
  return { walls: walls.length, openings, objects: schemeObjectsOnScheme(project, schemeId).length, marks };
}

const scaledMm = (value, factor) => Math.round(Number(value) * factor) || 0;
const scaledPoint = (point, factor) => ({ x: scaledMm(point.x, factor), y: scaledMm(point.y, factor) });

/**
 * Пересчитать чертёж схемы в `factor` раз: координаты умножаются, введённые
 * руками размеры не трогаются.
 *
 * Пишет напрямую, а не через `addWall`/`updateOpening`, нарочно: это одно
 * преобразование всего чертежа, и проводить его по одной правке значило бы
 * тридцать раз пересобрать объект и тридцать раз проверить инварианты, из
 * которых здесь важен ровно один — проём не выходит за свою стену.
 *
 * **Проём прижимается к стене**, если после пересчёта за её концом не хватает
 * места: то же правило, по которому его ставят мышью (`workshopOpeningAt`).
 * Когда стена стала короче самого проёма, прижимать некуда — такой проём
 * остаётся в начале стены и **торчит за её конец**: ширину ему менять нельзя
 * (её вводили руками), а молча выбросить дверь нельзя тем более. Сколько их
 * таких, возвращается числом — об этом говорят вслух.
 *
 * Привязки меток к стенам пересчитываются здесь же, чтобы объект, который
 * вернула эта функция, был согласован сам с собой. Последнее слово всё равно за
 * `applyMarkWalls` из `canvasCommit`: привязка — следствие места метки на
 * плане, и после пересчёта она подтверждается, а где метка и правда отошла от
 * стены дальше порога — снимается. Это не второе правило, а его проверка.
 *
 * Множитель единица или пересчитывать нечего — возвращается **тот же объект по
 * ссылке**: ни шага истории, ни `updatedAt` на пустом месте (G68).
 */
export function scaleDrawing(project, schemeId, factor) {
  const empty = { project, walls: 0, openings: 0, objects: 0, marks: 0, stuck: 0 };
  const k = Number(factor);
  if (!Number.isFinite(k) || !(k > 0) || k === 1) return empty;
  const mine = wallsOnScheme(project, schemeId);
  const objectsMine = schemeObjectsOnScheme(project, schemeId);
  if (mine.length === 0 && objectsMine.length === 0) return empty;
  const wallIds = new Set(mine.map((wall) => wall.id));
  const lengths = new Map();

  const walls = wallsOf(project).map((wall) => {
    if (!wallIds.has(wall.id)) return wall;
    const next = { ...wall, aMm: scaledPoint(wall.aMm, k), bMm: scaledPoint(wall.bMm, k) };
    lengths.set(wall.id, wallLengthMm(next));
    return next;
  });

  let stuck = 0;
  let openingCount = 0;
  const openings = openingsOf(project).map((opening) => {
    if (!wallIds.has(opening.wallId)) return opening;
    openingCount += 1;
    const length = lengths.get(opening.wallId) || 0;
    const room = length - Number(opening.widthMm);
    if (room < 0) stuck += 1;
    const at = Math.min(Math.max(0, scaledMm(opening.atMm, k)), Math.max(0, room));
    return at === opening.atMm ? opening : { ...opening, atMm: at };
  });

  const objects = schemeObjectsOf(project).map((object) => {
    if (object.schemeId !== schemeId) return object;
    if (object.shape === "polyline") {
      return { ...object, pointsMm: (object.pointsMm || []).map((point) => scaledPoint(point, k)) };
    }
    return { ...object, atMm: scaledPoint(object.atMm, k) };
  });

  let markCount = 0;
  const marks = (project.marks || []).map((mark) => {
    if (!mark.wallId || !wallIds.has(mark.wallId)) return mark;
    markCount += 1;
    const next = { ...mark, wallAtMm: scaledMm(mark.wallAtMm, k) };
    if (typeof mark.wallToMm === "number") next.wallToMm = scaledMm(mark.wallToMm, k);
    return next;
  });

  // В объект кладётся только то, что в нём и было: пустых списков модель
  // чертежа не заводит (G68), и пересчёт не повод завести их первым.
  const patch = {};
  if (Array.isArray(project.walls)) patch.walls = walls;
  if (Array.isArray(project.openings)) patch.openings = openings;
  if (Array.isArray(project.schemeObjects)) patch.schemeObjects = objects;
  if (markCount > 0) patch.marks = marks;
  return {
    project: withProject(project, patch),
    walls: mine.length,
    openings: openingCount,
    objects: objectsMine.length,
    marks: markCount,
    stuck,
  };
}

// ——— чертёж: проёмы ———————————————————————————————————————————————————
//
// Проём — объект **на стене**, а не на плане: стена, отступ от её начала,
// ширина, высота, высота от пола, вид. Тогда он сам едет со стеной, сам
// исчезает с ней и сам встаёт в будущую развёртку; будь он самостоятельной
// фигурой на плане — пришлось бы каждый раз заново угадывать, в какой он
// стене и на каком расстоянии от её угла.
//
// **Сторона открывания двери — два независимых признака**, и четыре их
// сочетания — это ровно четыре двери, какие рисуют на плане:
//   `hinge` — петли у начала проёма (ближе к концу `a` стены) или у конца;
//   `swing` — полотно открывается на левую сторону стены или на правую, где
//   «левая» — та, что слева, если идти от `a` к `b`.
// Обе названы через **направление самой стены**, а не «внутрь/наружу»: что
// внутри, а что снаружи, модель не знает — помещения выводятся из контуров, а
// не из стен (таск 122, развилка 2), и «внутрь» пришлось бы угадывать.

// Виды проёма живут **встроенным каталогом** (таск 215, `openingCatalog.js`) —
// там же их разделы, породы, умолчания и описание того, чем вид отличается на
// рисунке. Здесь остаются вопросы о виде: что у него есть полотно, можно ли его
// остеклить, ходят ли сквозь него. Порядок списка — порядок каталога (сперва
// двери, как в разговоре заказчика), а **вид нового проёма по умолчанию назван
// прямо** — `OPENING_KIND_DEFAULT`: до таска 215 им был первый в списке, и
// пополнение каталога молча переставило бы кнопку, которой человек пользуется
// каждый день.
//
// **Стеклянная дверь стоит рядом с обычной** (таск 180, G269), но с таска 215
// стекло — **отметка** `glazed` у любой двери, а не порода: слова заказчика —
// «у всех этих вариантов ещё и опция — стеклянные». Вид `glassDoor` остался в
// каталоге отметкой `legacy`: по нему открываются уже размеченные чертежи, а
// новая разметка пишет породу плюс отметку (G68).
export const OPENING_KINDS = openingCatalogKinds();
export const OPENING_KIND_DOOR = "door";
export const OPENING_KIND_GLASS_DOOR = "glassDoor";
/** Вид нового проёма, пока человек не выбрал другой: окно, как было всегда. */
export const OPENING_KIND_DEFAULT = "window";
/** Виды с полотном: петли, сторона открывания, ручка, открывание в объёме. */
export const OPENING_DOOR_KINDS = OPENING_KINDS.filter((kind) => openingHasLeaf(kind));
export const OPENING_HINGES = ["start", "end"];
export const OPENING_SWINGS = ["left", "right"];

/** Порода вида: `door`, `window`, `plain`, `gate`. Чужой вид — пусто. */
export function openingFamilyOf(kind) {
  const entry = openingCatalogEntry(kind);
  return entry ? entry.family : "";
}

/** Как ходит полотно: `swing`, `slide`, `fold`, `pocket`, `lift` или `null`. */
export function openingMotionOf(kind) {
  const entry = openingCatalogEntry(kind);
  return entry && entry.motion ? entry.motion : null;
}

/** Сколько створок у вида: 0, 1 или 2. */
export function openingLeavesOf(kind) {
  const entry = openingCatalogEntry(kind);
  return entry ? Number(entry.leaves) || 0 : 0;
}

/**
 * **Есть ли у этого вида полотно со стороной.** Один вопрос — один хозяин: до
 * таска 180 его задавали восемь раз сравнением `kind === OPENING_KIND_DOOR`, и
 * стеклянной двери пришлось бы завести девятое. Спрашивать вид напрямую больше
 * нельзя: разойдись эти сравнения — у двери в колонке появились бы петли, а в
 * объёме нет, или наоборот.
 *
 * С таска 215 отвечает «да» не только распашным: у сдвижной, гармошки и
 * портальной та же пара признаков — по какой стороне стены идёт полотно
 * (`swing`) и в какую сторону оно уходит (`hinge`), — и кольцо `Q`/`E` ведёт их
 * по тем же четырём положениям. Роллетные и секционные ворота отвечают «нет»:
 * их полотно уходит **вверх**, и ни петель, ни стороны стены у него нет.
 */
export function openingHasLeaf(kind) {
  return openingLeavesOf(kind) > 0 && openingMotionOf(kind) !== "lift";
}

/**
 * **Какая плитка каталога горит у этого вида.** У всех — своя, у стеклянной
 * двери прежней разметки — распашная: стекло у неё отметка, а не порода, и
 * второй плитки «Распашная стеклянная» в выборе быть не должно (мнение
 * заказчика: «иначе плиток вдвое больше, а разница в одном»).
 */
export function openingKindBase(kind) {
  const entry = openingCatalogEntry(kind);
  return entry && entry.base ? entry.base : entry ? entry.kind : "";
}

/**
 * **Предлагается ли у этого вида отметка «стеклянная»** (таск 230, G347).
 *
 * Стекло — отметка у дверей, и только у них: у окна и арки стеклить нечего. С
 * таска 230 из дверей выпала **гармошка**, и причина названа рисунком, а не
 * вкусом: её полотно делится на звенья (`openingFoldLinks`), звено у двери
 * каталога — 900 / 4 = 225 мм, у́же трёх рам `OPENING_GLASS_FRAME_MM`, и стекла
 * в нём не остаётся. Сложенный пакет рисовался бы глухим, а врать про стекло
 * там, где его негде нарисовать, нельзя (правило таска 180). Слова заказчика:
 * «как будто гармошка стеклянной и не может быть».
 *
 * Спрашивается у записи каталога — у движения полотна, — а не по списку
 * ключей: заведётся второй складной вид, и отметки у него не будет само собой.
 *
 * Это вопрос **«можно ли поставить»**, а не «стоит ли она». У проёма, которому
 * отметку поставили прежней сборкой, стекло остаётся: за это отвечает
 * `openingGlazed`, и молча оно не снимается (G68).
 */
export function openingCanGlaze(kind) {
  return openingFamilyOf(kind) === "door" && openingMotionOf(kind) !== "fold";
}

/**
 * **Стеклянная ли это дверь** — один вопрос на три поверхности.
 *
 * Отвечает «да» двумя путями, и это G68 буквально: новая разметка ставит
 * отметку `glazed` у породы (`door` + `glazed`), а прежняя писала отдельный вид
 * `glassDoor`. Читается то и другое, а пишется только первое — «переименованное
 * читается по обоим именам».
 *
 * **Спрашивается здесь порода, а не `openingCanGlaze`** (таск 230): отметку
 * перестали предлагать у гармошки, но у той, что уже размечена стеклянной в
 * чужом объекте, стекло обязано остаться — рисунок чужого чертежа от нашего
 * решения не меняется (G68). Снять отметку человек может сам, и тогда она уже
 * не вернётся — та же односторонняя дорога, что у `glassDoor`.
 */
export function openingGlazed(opening) {
  if (!opening) return false;
  const entry = openingCatalogEntry(opening.kind);
  if (entry && entry.glazed) return true;
  // Отметка у **породы**, которая стеклянной не бывает, не значит ничего. В
  // объект такая не попадает (модель её не пустит), а вот в настройках окна
  // «Что добавить» она переживает смену вида — и без этой строки строка «что
  // поставит следующий клик» обещала бы «Балконное окно, стеклянная» (поймано
  // живым прогоном таска 215).
  return opening.glazed === true && openingFamilyOf(opening.kind) === "door";
}

/**
 * **Как проём называется в строке** — имя вида и отметка «стеклянная».
 *
 * Одно место на всех: список чертежа, подсказка метки, попавшей в проём, строка
 * «что поставит следующий клик» и плашка выделенного. Разойдись они — человек
 * читал бы в списке «Сдвижная дверь», а в плашке «Сдвижная дверь, стеклянная»
 * про один и тот же проём.
 */
export function openingTitle(opening) {
  const kind = opening && opening.kind;
  const entry = openingCatalogEntry(kind);
  const name = entry ? entry.name : strings.openingKinds[kind] || kind || "";
  if (!openingGlazed(opening)) return name;
  // У вида, остеклённого самой породой, приписка не нужна: «Стеклянная дверь,
  // стеклянная» — это не подпись, а описка.
  if (entry && entry.glazed) return name;
  return text("openingLabel.glazed", { name });
}

/**
 * Ходят ли сквозь такой проём. Сквозь окно — нет, сквозь дверь, проём, арку и
 * ворота — да.
 *
 * Вид, которого в каталоге нет, отвечает «да»: так отвечал и прежний счёт
 * (единственным исключением было окно), и проём из чужого файла не должен
 * внезапно стать стеной.
 */
export function openingWalkThrough(kind) {
  return openingFamilyOf(kind) !== "window";
}

/**
 * **Открывается ли этот проём** (таск 219, G328) — то есть есть ли у него
 * полотно, которое куда-то девается. Это **не** то же, что `openingHasLeaf`:
 * у поднимающихся ворот полотно есть, а стороны и петель у него нет, и по
 * кольцу `Q`/`E` их не водят — положений у них два, закрыто и открыто.
 *
 * По этому вопросу объём собирает список дверей сцены: `R` открывает их все, а
 * строка «открыто N из M» их считает. До таска 219 список спрашивал
 * `openingHasLeaf`, и ворота в него не попадали вовсе — то есть и `R` их не
 * трогал, и счётчик их не видел.
 */
export function openingOpens(kind) {
  return openingLeavesOf(kind) > 0;
}

/**
 * **Из ламелей ли полотно** (таск 219, G328). Вопрос один, и ответ у него
 * тоже один: полотно из ламелей сворачивается в **рулон** (роллетные ворота),
 * полотно из панелей складывается в **пакет** и уезжает под потолок
 * (подъёмно-секционные). Спрашивается у лица вида — там, где у роллеты стоит
 * шаг ламели, — а не списком ключей: заведись третий вид с ламелями, он
 * свернётся в рулон сам.
 */
export function openingSlatted(kind) {
  const entry = openingCatalogEntry(kind);
  return Boolean(entry && entry.face && Number(entry.face.slatMm) > 0);
}

/**
 * **Дуга арки** — одно описание на лист развёртки, объём и плитку выбора
 * (таск 219, требование G329). Слова заказчика: «У арки дорисуй дугу и на
 * развёртке и в объёме».
 *
 * `null` — верх у вида прямой, и ни одна поверхность ничего не дорисовывает.
 * Иначе отдаются два числа, из которых выводится всё остальное:
 *
 *   `riseMm`   — насколько дуга поднимается над пятой (стрела подъёма);
 *   `radiusMm` — радиус той окружности, по которой она идёт.
 *
 * ——— почему полуциркульная ———————————————————————————————————————————————
 *
 * В жилом доме арка в проёме — это прежде всего **полуциркульная**: радиус в
 * половину ширины, пята на высоте «верх минус полуширина». Так её кладут в
 * кирпиче, так её режут из гипсокартона и так она выглядит на рендерах. Арка
 * 1200 × 2100 (умолчание каталога) по этому правилу поднимается на 600 от
 * пяты на 1500 — ровно то, что рисуют.
 *
 * ——— что делать с низким проёмом ————————————————————————————————————————
 *
 * Полуциркульная дуга съедает по высоте полширины, и в проёме ниже своей
 * полуширины ей **негде встать**: у арки 3000 × 1400 пята ушла бы на минус
 * сто. Поэтому подъём зажат половиной высоты: `rise = min(ширина/2, высота/2)`.
 * Пока проём выше своей ширины — дуга полуциркульная (это весь обычный случай);
 * шире — она становится **сегментной**, и половина высоты остаётся прямыми
 * откосами. Второго числа для этого не заведено нарочно: порог взят из самого
 * проёма, и выдуманной доли, которую потом некому объяснить, здесь нет.
 *
 * Радиус сегментной дуги выводится из подъёма и полуширины по той же
 * окружности: `R = (a² + f²) / 2f`. При `f = a` он равен `a` — то есть
 * полуциркульная выходит из той же формулы сама, а не отдельной веткой.
 */
export function openingArchGeometry(opening) {
  const entry = openingCatalogEntry(opening && opening.kind);
  if (!entry || entry.head !== "arch") return null;
  const width = Number(opening.widthMm) || 0;
  const height = Number(opening.heightMm) || 0;
  if (!(width > 0) || !(height > 0)) return null;
  const half = width / 2;
  const rise = Math.min(half, height / 2);
  if (!(rise > 0)) return null;
  return { riseMm: rise, radiusMm: (half * half + rise * rise) / (2 * rise) };
}

/**
 * Насколько дуга опустилась ниже верха проёма в доле `part` его ширины
 * (0 — левый косяк, 1 — правый). У вида с прямым верхом — ноль везде.
 *
 * Этим одним счётом пользуются обе поверхности, которым дуга нужна ломаной:
 * объём режет ею свод и перемычку, а лист развёртки рисует её целиком
 * (`ctx.arc` по тем же двум числам). Разойтись им негде.
 */
export function openingArchDropMm(opening, part) {
  const arch = openingArchGeometry(opening);
  if (!arch) return 0;
  const half = (Number(opening.widthMm) || 0) / 2;
  const away = Math.max(-half, Math.min(half, (Number(part) || 0) * 2 * half - half));
  const radius = arch.radiusMm;
  return radius - Math.sqrt(Math.max(0, radius * radius - away * away));
}

/**
 * **Чем делится просвет проёма в лицевой проекции** — один ответ на развёртку,
 * объём и плитку выбора.
 *
 * Отдаёт доли, а не миллиметры: доля ложится и на лист развёртки, и на грань в
 * объёме, и в клетку плитки сорока точек — а миллиметры пришлось бы делить на
 * три разные мерки и разойтись в одной из них.
 *
 *   `xs` — где стоят вертикальные импосты, долями ширины просвета;
 *   `ys` — где горизонтальные, долями высоты **от низа** просвета.
 *
 * Равные секции делятся ровно; у балконного окна полосы **не равны**: нижняя —
 * пояс (`OPENING_BELT_MM`), верхняя — всё остальное, и это ровно то, о чём
 * просил заказчик. Роллетные ворота задают не число полос, а шаг ламели:
 * полос у них столько, сколько ламелей влезло в высоту.
 */
export function openingFaceGrid(opening) {
  if(opening?.sections?.length)return {xs:[...new Set(opening.sections.flatMap(s=>[s.bounds.u0,s.bounds.u1]).filter(x=>x>0&&x<1))].sort((a,b)=>a-b),ys:[...new Set(opening.sections.flatMap(s=>[s.bounds.v0,s.bounds.v1]).filter(x=>x>0&&x<1))].sort((a,b)=>a-b)};
  const entry = openingCatalogEntry(opening && opening.kind);
  const face = entry && entry.face ? entry.face : {};
  const height = Number(opening && opening.heightMm) || 0;
  const cols = Math.max(1, Math.round(Number(face.cols) || 1));
  const xs = [];
  for (let index = 1; index < cols; index += 1) xs.push(index / cols);
  const ys = [];
  if (face.slatMm > 0 && height > 0) {
    const slats = Math.max(1, Math.round(height / face.slatMm));
    for (let index = 1; index < slats; index += 1) ys.push(index / slats);
  } else if (face.beltMm > 0 && height > face.beltMm) {
    // Пояс и всё, что выше: полос ровно две, и равными они не бывают.
    ys.push(face.beltMm / height);
  } else {
    const rows = Math.max(1, Math.round(Number(face.rows) || 1));
    for (let index = 1; index < rows; index += 1) ys.push(index / rows);
  }
  return { xs, ys };
}

// ——— окно, которое открывают (правка без автопилота, 2026-10-25) ————————
//
// Климат проветривался только через двери: «сборка не умеет открывать окна».
// Окно открывается створкой — одной секцией лица (`openingFaceGrid`), как у
// настоящего окна, где поворотная створка одна, а остальные глухие: первая
// секция по ширине и верхняя по высоте (у балконного — над поясом). Витраж в
// пол — сплошное остекление, створки у него нет. Положение створки — экран и
// дом имитации, а не объект: в `project.json` не пишется ничего (G68).

/** Открывается ли у вида проёма створка окна: окна, кроме витража в пол. */
export function openingVents(kind) {
  return openingFamilyOf(kind) === "window" && kind !== "windowGlazing";
}

/**
 * Створка окна долями просвета: `{fromShare, toShare, bottomShare,
 * topShare}` — или `null`, если створки у вида нет.
 */
export function openingVentCell(opening) {
  if (!opening || !openingVents(opening.kind)) return null;
  const grid = openingFaceGrid(opening);
  return {
    fromShare: 0,
    toShare: grid.xs.length > 0 ? grid.xs[0] : 1,
    bottomShare: grid.ys.length > 0 ? grid.ys[grid.ys.length - 1] : 0,
    topShare: 1,
  };
}

/**
 * **Сколько у гармошки звеньев** — одно число на план, развёртку и объём
 * (таск 226, требование G338).
 *
 * Берётся из той же сетки `face`, которой нарисовано полотно: сколько секций у
 * лица, столько и звеньев. Второго числа для гармошки в сборке нет и быть не
 * должно — разойдись они, на плане зигзаг был бы из четырёх колен, а в объёме
 * пакет из трёх звеньев, и правым оказался бы тот, кто смотрит.
 *
 * Меньше двух не бывает: полотно из одного звена не гармошка, а просто дверь.
 * На `doorFolding` каталога это ничего не меняет (секций четыре) — порог стоит
 * ради вида, которому однажды зададут одну секцию.
 */
export function openingFoldLinks(opening) {
  return Math.max(2, openingFaceGrid(opening).xs.length + 1);
}

/**
 * **Четыре состояния двери кольцом** (таск 180, G268). Слова заказчика: «при
 * установке дверей так же вращай их по Q/E причём сразу по 4 значениям —
 * сперва сторона петель, потом сторона открытия».
 *
 * Петли и сторона открывания независимы, и сочетаний у них ровно четыре.
 * Кольцо выстроено так, что **каждый шаг меняет ровно один признак**, и первый
 * шаг — петли: `start/left → end/left → end/right → start/right →` и снова
 * сначала. Это и есть «сперва сторона петель, потом сторона открытия»: на
 * чётном нажатии переезжают петли, на нечётном — сторона.
 *
 * Двоичный счётчик (петли — младший разряд) дал бы то же множество, но два
 * шага из четырёх переставляли бы оба признака сразу: призрак прыгал бы через
 * дверь, которой человек не просил. Поэтому кольцо, а не счётчик.
 *
 * Выведено из `OPENING_HINGES` и `OPENING_SWINGS`, а не выписано словами:
 * второго описания того, какие бывают петли, в сборке быть не должно.
 */
export const OPENING_DOOR_STATES = [
  { hinge: OPENING_HINGES[0], swing: OPENING_SWINGS[0] },
  { hinge: OPENING_HINGES[1], swing: OPENING_SWINGS[0] },
  { hinge: OPENING_HINGES[1], swing: OPENING_SWINGS[1] },
  { hinge: OPENING_HINGES[0], swing: OPENING_SWINGS[1] },
];

/**
 * **Кольцо этого вида** (таск 215). У одностворчатой двери оно то самое, из
 * четырёх; у двустворчатой и у распашных ворот — из **двух**, и это не
 * урезание, а правда о них: петли у двупольной двери стоят у обоих косяков
 * сразу, выбирать между «у начала» и «у конца» нечего, и `Q`/`E` обязаны
 * показывать две разные двери, а не щёлкать дважды впустую.
 *
 * Петли в объекте у такой двери всё равно лежат (их пишет `openingDoorFields`):
 * пара `hinge`/`swing` — одно состояние, и разбирать её по видам значило бы
 * заводить второй вид записи. Кнопка «Петли» у двустворчатой спрятана, и
 * рисунок её не спрашивает — врать ей негде.
 */
export function openingDoorStates(kind) {
  if (openingLeavesOf(kind) > 1) return OPENING_SWINGS.map((swing) => ({ hinge: OPENING_HINGES[0], swing }));
  return OPENING_DOOR_STATES;
}

/** Какое это из состояний кольца. Чужое или пустое — первое, а не `-1`. */
export function openingDoorStateIndex(state, kind) {
  const ring = openingDoorStates(kind);
  const hinge = state && state.hinge != null ? state.hinge : OPENING_HINGES[0];
  const swing = state && state.swing != null ? state.swing : OPENING_SWINGS[0];
  const found = ring.findIndex((item) => item.hinge === hinge && item.swing === swing);
  if (found >= 0) return found;
  // Кольцо из двух петель не различает: дверь с петлями у конца стоит на том
  // же месте кольца, что с петлями у начала, — иначе `Q` у двустворчатой
  // прыгал бы на первое состояние вместо соседнего.
  const bySwing = ring.findIndex((item) => item.swing === swing);
  return bySwing < 0 ? 0 : bySwing;
}

/**
 * Следующее состояние двери: `+1` — по кольцу вперёд (`E`), `−1` — назад (`Q`).
 * Отдаёт **новый** объект `{hinge, swing}`, как и всё в модели.
 */
export function openingDoorStep(state, delta = 1, kind) {
  const ring = openingDoorStates(kind);
  const count = ring.length;
  const step = Number(delta) || 0;
  const index = (((openingDoorStateIndex(state, kind) + step) % count) + count) % count;
  return { ...ring[index] };
}

/**
 * **Ширина рамы стеклянной двери** — одна мерка на все три поверхности (план,
 * развёртка, объём): рама по контуру полотна, в середине стекло. Девяносто
 * миллиметров — обычная балконная дверь (рама 60–100 мм), и на плане этого
 * ровно хватает, чтобы двойная линия полотна читалась как остеклённое.
 *
 * Живёт в модели по тому же правилу, что `WALL_HEIGHT_FALLBACK_MM`: число,
 * нужное двум рисовальщикам сразу, принадлежит одному хозяину, иначе рама в
 * объёме разойдётся с рамой на развёртке.
 */
export const OPENING_GLASS_FRAME_MM = 90;

function openingsOf(project) {
  return project && Array.isArray(project.openings) ? project.openings : [];
}

/** Проёмы стены по порядку вдоль неё. Порядок — только отсюда. */
export function openingsInWall(project, wallId) {
  return openingsOf(project)
    .filter((opening) => opening.wallId === wallId)
    .map(opening=>{const sections=openingSectionsOf(project,opening.id);return sections.length?{...opening,sections}:opening;})
    .sort((first, second) => Number(first.atMm) - Number(second.atMm));
}

export function findOpening(project, openingId) {
  if (!openingId) return null;
  return openingsOf(project).find((opening) => opening.id === openingId) || null;
}

// Проём влез в стену: шире стены не бывает, за её конец не торчит.
function checkOpeningFits(opening, length) {
  const width = Number(opening.widthMm);
  const at = Number(opening.atMm);
  if (width > length) throw modelError("openingWiderThanWall", { opening: width, wall: length });
  if (at + width > length) throw modelError("openingOutsideWall", { from: at, to: at + width, length });
}

// Проёмы в одной стене не налезают друг на друга: дверь внахлёст с окном —
// это не чертёж, а описка, и молча пустить её значит соврать в развёртке.
function checkOpeningFree(project, opening) {
  const from = Number(opening.atMm);
  const to = from + Number(opening.widthMm);
  for (const other of openingsInWall(project, opening.wallId)) {
    if (other.id === opening.id) continue;
    const otherFrom = Number(other.atMm);
    const otherTo = otherFrom + Number(other.widthMm);
    if (from < otherTo && otherFrom < to) {
      throw modelError("openingsOverlap", { from: otherFrom, to: otherTo });
    }
  }
}

/**
 * Проём не выше помещения. Сверяется с высотой **схемы**: в какой комнате
 * стоит стена, модель не знает (стены помещениям не принадлежат), поэтому
 * переопределённая высота комнаты здесь не участвует, а высоты у схемы может
 * не быть вовсе — тогда и сверять нечего.
 */
function checkOpeningHeight(project, wall, opening) {
  // Своя высота стены (правка после сборки сценариев) главнее схемы: у стены
  // двусвета в 6000 окно на 4000 законно, а в стену высотой ноль проём не
  // ставится вовсе.
  const own = wallOwnHeightMm(wall);
  let height = own !== null ? own : Number(wallHeightOf(project, { schemeId: wall.schemeId })) || 0;
  if (own === null && !(height > 0)) return;
  // Стена под скатом (ADR 043) бывает выше схемы: окно во фронтоне законно до
  // самой высокой точки её профиля, а выше ската его обрежет сам скат.
  const profile = own === null ? wallTopProfile(project, wall.id) : null;
  if (profile) for (const part of profile) height = Math.max(height, part.fromZ, part.toZ);
  const top = Number(opening.heightAboveFloorMm) + Number(opening.heightMm);
  if (top > height) throw modelError("openingAboveHeight", { top, height });
}

/**
 * **Отметка «стеклянная»** (таск 215, G321). Слова заказчика: «у всех этих
 * вариантов ещё и опция — стеклянные, по сути как добавили со стеклом по
 * центру».
 *
 * Поле появляется в объекте **только когда оно `true`**: снятая отметка
 * удаляет ключ, как пустое поле удаляет `floor` у схемы и `site` у объекта
 * (G68, образец таска 188). У вида, который стеклянным не бывает, отметку не
 * принимают молча — отказывают: пустить её значило бы записать в чертёж то,
 * чего рисунок не покажет.
 *
 * Вид прежней разметки `glassDoor` остеклён сам, и ключа у него нет вовсе:
 * читает оба пути `openingGlazed`, пишется всегда новый.
 *
 * **Уже стоящая отметка переживает правку** (таск 230, G347). Отметку перестали
 * предлагать у гармошки, но в чужом объекте стеклянная гармошка может лежать, и
 * G68 говорит: чужой чертёж от нашего решения не меняется. Поэтому отказ —
 * только на **просьбу поставить** её там, где её не предлагают; та, что уже
 * записана, остаётся, пока вид не меняют: иначе правка ширины упиралась бы в
 * стекло, которого мы сами не ставили, и проём стал бы неправимым. Снять
 * отметку человек может, вернуть — нет; смена вида на гармошку её тоже не
 * пронесёт (`current.kind === kind`).
 */
function openingGlazeField(kind, patch, current) {
  const has = patch && Object.prototype.hasOwnProperty.call(patch, "glazed");
  const asked = has ? patch.glazed === true : Boolean(current && current.glazed === true);
  if (!asked) return {};
  const kept = Boolean(current && current.glazed === true && current.kind === kind);
  if (!openingCanGlaze(kind) && !kept) throw modelError("openingGlazedOnlyDoor");
  // У вида, остеклённого самой породой, отметке взяться негде: она ничего не
  // добавляет и только развела бы два написания одного и того же.
  const entry = openingCatalogEntry(kind);
  if (entry && entry.glazed) return {};
  return { glazed: true };
}

function openingDoorFields(kind, patch, current) {
  const has = (key) => patch && Object.prototype.hasOwnProperty.call(patch, key);
  const value = (key) => (has(key) ? patch[key] : current ? current[key] : undefined);
  if (!openingHasLeaf(kind)) {
    // Сторона открывания у окна и у арки не значит ничего: полотна нет.
    if ((has("hinge") && patch.hinge != null) || (has("swing") && patch.swing != null)) {
      throw modelError("openingSwingOnlyDoor");
    }
    return {};
  }
  const hinge = value("hinge") == null ? OPENING_HINGES[0] : value("hinge");
  const swing = value("swing") == null ? OPENING_SWINGS[0] : value("swing");
  if (!OPENING_HINGES.includes(hinge)) throw modelError("openingHingeUnknown");
  if (!OPENING_SWINGS.includes(swing)) throw modelError("openingSwingUnknown");
  return { hinge, swing };
}

export function addOpening(
  project,
  { wallId, kind, atMm, widthMm, heightMm, heightAboveFloorMm = 0, hinge, swing, glazed } = {},
) {
  const wall = requireWall(project, wallId);
  if (!OPENING_KINDS.includes(kind)) throw modelError("openingKindUnknown");
  const height = drawingHeightMm(heightMm);
  if (height === null) throw modelError("drawingMmNotPositive");
  const mint = idMint(project);
  const opening = {
    id: mint.next("openings"),
    wallId,
    kind,
    atMm: drawingOffsetMm(atMm),
    widthMm: drawingPositiveMm(widthMm),
    heightMm: height,
    heightAboveFloorMm: drawingOffsetMm(heightAboveFloorMm),
    ...openingDoorFields(kind, { hinge, swing }, null),
    ...openingGlazeField(kind, { glazed }, null),
  };
  checkOpeningFits(opening, wallLengthMm(wall));
  checkOpeningFree(project, opening);
  checkOpeningHeight(project, wall, opening);
  return {
    project: withProject(project, { openings: [...openingsOf(project), opening], counters: mint.counters }),
    opening,
  };
}

export function updateOpening(project, openingId, patch = {}) {
  const current = findOpening(project, openingId);
  if (!current) throw modelError("openingNotFound");
  const wall = requireWall(project, current.wallId);
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "kind")) {
    if (!OPENING_KINDS.includes(patch.kind)) throw modelError("openingKindUnknown");
    next.kind = patch.kind;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "atMm")) next.atMm = drawingOffsetMm(patch.atMm);
  if (Object.prototype.hasOwnProperty.call(patch, "widthMm")) next.widthMm = drawingPositiveMm(patch.widthMm);
  if (Object.prototype.hasOwnProperty.call(patch, "heightMm")) {
    const height = drawingHeightMm(patch.heightMm);
    if (height === null) throw modelError("drawingMmNotPositive");
    next.heightMm = height;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "heightAboveFloorMm")) {
    next.heightAboveFloorMm = drawingOffsetMm(patch.heightAboveFloorMm);
  }
  // Стала дверью — у неё появилась сторона открывания; перестала — поля
  // убираются, а не остаются лежать соврать в развёртке. То же и с отметкой
  // «стеклянная»: окно со снятой отметкой не носит её ключ.
  delete next.hinge;
  delete next.swing;
  delete next.glazed;
  Object.assign(next, openingDoorFields(next.kind, patch, current));
  Object.assign(next, openingGlazeField(next.kind, patch, current));
  checkOpeningFits(next, wallLengthMm(wall));
  checkOpeningFree(project, next);
  checkOpeningHeight(project, wall, next);
  const openings = openingsOf(project).map((opening) => (opening.id === openingId ? next : opening));
  return { project: withProject(project, { openings }), opening: next };
}

export function deleteOpening(project, openingId) {
  const opening = findOpening(project, openingId);
  if (!opening) throw modelError("openingNotFound");
  const openings = openingsOf(project).filter((item) => item.id !== openingId);
  return { project: withProject(project, { openings }), deleted: opening };
}

// ——— чертёж: объекты схемы —————————————————————————————————————————————
//
// Заказчик просил «другие основные объекты для схемы дома» и список велел
// придумать. Вместо того чтобы кодить каждый вид отдельно, здесь **один
// механизм**: объект схемы — это габарит на полу с размерами в миллиметрах и
// видом из своего справочника, а справочник пополняется как справочник типов
// меток, а не правкой кода.
//
// Имя в коде — `schemeObject`, никогда просто `object`: «объектом» во всём
// инструменте называется сам размеченный проект, и короткое имя читалось бы
// как он.
//
// Две формы, и обе нужны:
//   `rect` — середина, ширина, глубина и поворот. Так габарит **набирают**:
//     радиатор 1200 × 80 вписывают числами, а не обводят мышью. Середина, а
//     не угол, потому что поворот вокруг середины оставляет вещь там, где её
//     поставили, и «радиатор по центру окна» — это про середину;
//   `polyline` — ломаная и ширина полосы. Так задают кухонный фронт, короб и
//     лестничный марш: длина идёт по стене с поворотом, а глубина одна.
//
// Высота необязательна: у колонны, ниши и короба она «во всю высоту
// помещения», и выдумывать ей число — врать. Высота от пола, наоборот, всегда
// есть и по умолчанию нулевая: вещь стоит на полу.
//
// Два вида из списка — самые ценные для электрика, и размеры выражают именно
// то, ради чего они заведены: у **радиатора** есть высота от пола и высота
// (он висит под окном ровно там, где хочется розетка), у **столешницы** верх
// считается как `heightAboveFloorMm + heightMm` (`schemeObjectTopMm`) — это и
// есть та высота, от которой отмеряют розетки над ней.

export const SCHEME_OBJECT_SHAPES = ["rect", "polyline"];

// ——— справочник видов прежней разметки ——————————————————————————————————
//
// С таска 154 вещь чертежа названа **ключом встроенного каталога**, и ничего
// из того, что ниже, новыми вещами больше не пользуется. Справочник внутри
// объекта остаётся ради уже размеченных чертежей (G68): у них вид назван
// своим id, человек мог его переименовать, и подменять его каталожным именем
// нельзя. Поэтому команды целы, а зовут их тесты и чужие объекты.
//
// Стартовый набор видов: список заказчика плюс придуманное, утверждён в
// таске 122. Те же девять ключей стоят и в каталоге — имена берутся из одного
// словаря, чтобы вид и вещь не разошлись словом.
const TEMPLATE_SCHEME_OBJECT_KINDS = [
  "column",
  "niche",
  "duct",
  "stairs",
  "panel",
  "radiator",
  "counter",
  "plumbing",
  "cabinet",
];

// Свежие идентификаторы на каждый вызов — как у `defaultTemplate`: два объекта
// не должны делить id справочника.
export function schemeObjectKindTemplate() {
  const mint = templateMint();
  return TEMPLATE_SCHEME_OBJECT_KINDS.map((key, index) => ({
    id: mint("schemeObjectKinds"),
    name: strings.schemeObjectKinds[key] || key,
    order: index,
  }));
}

// Справочник объекта прежней разметки пуст, и это не ошибка: чертежа у него
// нет, значит и видов ему не нужно. Новая вещь его не заводит вовсе — она
// носит ключ каталога, — а у объекта, который чертили до таска 154, он лежит
// как лежал и не правится ни одной записью (G68).
function schemeObjectKindsOf(project) {
  return project && Array.isArray(project.schemeObjectKinds) ? project.schemeObjectKinds : [];
}

export function schemeObjectKindsInOrder(project) {
  return schemeObjectKindsOf(project)
    .map((item, index) => ({ item, order: item.order == null ? index : item.order, index }))
    .sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order))
    .map((entry) => entry.item);
}

export function findSchemeObjectKind(project, kindId) {
  if (!kindId) return null;
  return schemeObjectKindsOf(project).find((item) => item.id === kindId) || null;
}

// ——— чем вещь чертежа названа и узнана (таск 154) ————————————————————————
//
// Вещей на чертеже две породы, и читаются они одним местом — этим:
//
//   **новая** носит `catalogKey` — ключ встроенного каталога. Имя, габариты,
//     место установки, модель и изображение берутся по нему, и одинаковы они у
//     всех объектов и на всех машинах;
//   **прежняя** носит `kindId` — ссылку в справочник внутри объекта. Имя у неё
//     своё, и человек мог его переписать; ключ ей **выводится из имени** и
//     нигде не записывается (G68: объект, который не трогали, остаётся байт в
//     байт таким, каким закрывался).
//
// Выводить молча здесь можно потому, что ответ однозначен: вывод ничего не
// меняет ни в объекте, ни на чертеже — он только включает вещи модель в объёме
// и узнавание лестницы. Не вывелось — вещь остаётся на месте со своим именем и
// своим габаритом, как было до каталога.
//
// Ключ **ушедшей в метки** вещи (таск 186: телевизор, полотенцесушитель)
// читается здесь наравне с каталожным, и это ровно то, ради чего надгробие
// заведено: поставить такую вещь больше нельзя, а та, что уже стоит на
// чертеже, обязана открыться со своим именем, своим местом установки и своим
// телом в объёме (G68). Новую она не заводит ни одна дверь — `addSchemeObject`
// такой ключ отвергает.

// Что сборка знает о ключе вещи: запись каталога или надгробие ушедшей.
// Порядок именно такой — каталог старше, и совпасть эти два списка не могут.
function schemeObjectCatalogKnown(key) {
  return objectCatalogEntry(key) || objectCatalogRetired(key);
}

/** Ключ каталога у вещи чертежа. `null` — вещь вне каталога. */
export function schemeObjectKeyOf(project, object) {
  if (!object) return null;
  if (object.catalogKey && schemeObjectCatalogKnown(object.catalogKey)) return object.catalogKey;
  const kind = findSchemeObjectKind(project, object.kindId);
  return kind ? objectCatalogKeyByName(kind.name) : null;
}

/**
 * Имя вещи на чертеже, в списке и на развёртке.
 *
 * У вещи каталога — имя каталога, у прежней — **её собственное имя из
 * справочника объекта**, и подменять его именем каталога нельзя: человек мог
 * назвать вид «Шкаф в прихожей», и на его чертеже так и написано.
 */
export function schemeObjectNameOf(project, object) {
  if (!object) return "";
  const entry = object.catalogKey ? schemeObjectCatalogKnown(object.catalogKey) : null;
  if (entry) return entry.name;
  const kind = findSchemeObjectKind(project, object.kindId);
  return kind ? kind.name : "";
}

/** Где вещь стоит: на полу, на стене, в полу. `null` — вещь вне каталога. */
export function schemeObjectMountOf(project, object) {
  const entry = schemeObjectCatalogKnown(schemeObjectKeyOf(project, object));
  return entry ? entry.mount : null;
}

// Вещь каталога ссылается на сборку, а не на справочник объекта: проверять её
// надо против каталога, и отказ называет ключ, а не «вид не найден».
function requireSchemeObjectKey(key) {
  if (!objectCatalogEntry(key)) throw modelError("schemeObjectCatalogUnknown", { key });
  return key;
}

/**
 * Завести справочник видов, если его ещё нет.
 *
 * Со встроенным каталогом (таск 154) сборка этого больше не делает: вещь
 * названа ключом, и заводить ей справочник не нужно. Команда осталась дверью
 * для объектов прежней разметки и для тестов — и по-прежнему ничего не делает
 * молча: объект, которого не трогали, обязан остаться прежним байт в байт.
 *
 * Заводить нечего — возвращается **тот же** объект по ссылке: ни `updatedAt`,
 * ни шага истории.
 */
export function ensureSchemeObjectKinds(project) {
  if (schemeObjectKindsOf(project).length > 0) return { project, added: false };
  // Номера шаблона свои, с единицы, — в объекте они обязаны стать номерами
  // его кассы, иначе справочник видов занял бы номера, которые касса потом
  // выдала бы метке.
  const mint = idMint(project);
  const schemeObjectKinds = schemeObjectKindTemplate().map((item) => ({ ...item, id: mint.next("schemeObjectKinds") }));
  return {
    project: withProject(project, { schemeObjectKinds, counters: mint.counters }),
    added: true,
  };
}

export function addSchemeObjectKind(project, { name } = {}) {
  const mint = idMint(project);
  const item = { id: mint.next("schemeObjectKinds"), name: normalizeName(name), order: schemeObjectKindsOf(project).length };
  return {
    project: withProject(project, {
      schemeObjectKinds: [...schemeObjectKindsOf(project), item],
      counters: mint.counters,
    }),
    schemeObjectKind: item,
  };
}

export function updateSchemeObjectKind(project, kindId, patch = {}) {
  const current = findSchemeObjectKind(project, kindId);
  if (!current) throw modelError("schemeObjectKindNotFound");
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "order")) next.order = patch.order;
  const schemeObjectKinds = schemeObjectKindsOf(project).map((item) => (item.id === kindId ? next : item));
  return { project: withProject(project, { schemeObjectKinds }), schemeObjectKind: next };
}

export function schemeObjectKindUsage(project, kindId) {
  return schemeObjectsOf(project).filter((object) => object.kindId === kindId).length;
}

// Вид с объектами не удаляется молча: у объекта осталась бы ссылка в никуда, а
// вид у него обязателен — безымянный прямоугольник на чертеже не значит ничего.
export function deleteSchemeObjectKind(project, kindId) {
  const item = findSchemeObjectKind(project, kindId);
  if (!item) throw modelError("schemeObjectKindNotFound");
  const used = schemeObjectKindUsage(project, kindId);
  if (used > 0) throw modelError("schemeObjectKindInUse", { name: item.name, count: used });
  const schemeObjectKinds = schemeObjectKindsOf(project)
    .filter((entry) => entry.id !== kindId)
    .map((entry, index) => ({ ...entry, order: index }));
  return { project: withProject(project, { schemeObjectKinds }), deleted: item };
}

function schemeObjectsOf(project) {
  return project && Array.isArray(project.schemeObjects) ? project.schemeObjects : [];
}

/** Объекты схемы. Порядок — только отсюда. */
export function schemeObjectsOnScheme(project, schemeId) {
  return schemeObjectsOf(project).filter((object) => object.schemeId === schemeId);
}

export function findSchemeObject(project, objectId) {
  if (!objectId) return null;
  return schemeObjectsOf(project).find((object) => object.id === objectId) || null;
}

export function schemeObjectTurnDeg(value) {
  const number = Number(value === "" || value === null || value === undefined ? 0 : value);
  if (!Number.isFinite(number)) throw modelError("schemeObjectTurnInvalid");
  return ((Math.round(number) % 360) + 360) % 360;
}

/**
 * Верх объекта над полом — высота от пола плюс своя высота, или `null`, если
 * высота не задана («во всю высоту помещения»). Ради столешницы и заведено:
 * розетки над кухонным фронтом отмеряют именно от этого числа.
 */
export function schemeObjectTopMm(object) {
  if (!object || typeof object.heightMm !== "number") return null;
  return Number(object.heightAboveFloorMm || 0) + Number(object.heightMm);
}

/**
 * Площадь вещи на плане, мм². Нужна там, где из накрывших одну точку вещей
 * берут **меньшую** (телевизор на тумбе, а не тумбу): предложение связи и
 * щелчок по вещи в режиме связи.
 *
 * Отдельной дверью — потому что у полосы записанной ширины нет вовсе, и
 * `widthMm * depthMm` даёт у неё `NaN`: такая вещь молча проигрывала любой
 * другой, а там, где кроме полос ничего не нарисовано, не находилась никогда.
 * Длину и ширину в её осях считает то же место, что и для `markPlace`.
 */
export function schemeObjectFootprintMm2(object) {
  if (!object) return 0;
  const spans = schemeObjectSpansMm(object, schemeObjectCorners(object));
  const area = Number(spans.widthMm) * Number(spans.depthMm);
  return Number.isFinite(area) ? area : 0;
}

// Углы габарита в миллиметрах: ими считается размер чертежа и по ним он
// рисуется. У прямоугольника это четыре повёрнутых угла, у ломаной — её
// вершины (полоса шириной `depthMm` ложится по ним).
export function schemeObjectCorners(object) {
  if (!object) return [];
  if (object.shape === "polyline") return (object.pointsMm || []).map((point) => ({ x: Number(point.x), y: Number(point.y) }));
  const at = object.atMm || { x: 0, y: 0 };
  const halfWidth = Number(object.widthMm) / 2;
  const halfDepth = Number(object.depthMm) / 2;
  const angle = ((Number(object.turnDeg) || 0) * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth],
  ].map(([x, y]) => ({
    x: Math.round(Number(at.x) + x * cos - y * sin),
    y: Math.round(Number(at.y) + x * sin + y * cos),
  }));
}

function schemeObjectShapeFields(shape, source, current) {
  const has = (key) => source && Object.prototype.hasOwnProperty.call(source, key);
  const value = (key) => (has(key) ? source[key] : current ? current[key] : undefined);
  if (shape === "polyline") {
    const raw = value("pointsMm");
    const points = Array.isArray(raw) ? raw.map(drawingPointMm) : [];
    if (points.length < 2) throw modelError("schemeObjectShortLine");
    return { pointsMm: points, depthMm: drawingPositiveMm(value("depthMm")) };
  }
  return {
    atMm: drawingPointMm(value("atMm")),
    widthMm: drawingPositiveMm(value("widthMm")),
    depthMm: drawingPositiveMm(value("depthMm")),
    turnDeg: schemeObjectTurnDeg(value("turnDeg")),
  };
}

/**
 * Поставить вещь на чертёж.
 *
 * Чем она названа — `catalogKey` (вещь встроенного каталога, так ставят с
 * таска 154) или `kindId` (вид из справочника объекта, так стояли прежние).
 * Оба сразу не принимаются: два ответа на «что это» разошлись бы при первой же
 * правке, и вещь на чертеже стала бы называться одним, а в объёме выглядеть
 * другим.
 */
export function addSchemeObject(
  project,
  { schemeId, catalogKey, kindId, shape = "rect", heightMm, heightAboveFloorMm = 0, mirror = false, ...rest } = {},
) {
  requireScheme(project, schemeId);
  if (catalogKey) requireSchemeObjectKey(catalogKey);
  else if (!findSchemeObjectKind(project, kindId)) throw modelError("schemeObjectKindNotFound");
  if (!SCHEME_OBJECT_SHAPES.includes(shape)) throw modelError("schemeObjectShapeUnknown");
  const mint = idMint(project);
  const object = {
    id: mint.next("schemeObjects"),
    schemeId,
    ...(catalogKey ? { catalogKey } : { kindId }),
    shape,
    ...schemeObjectShapeFields(shape, rest, null),
    heightMm: drawingHeightMm(heightMm),
    heightAboveFloorMm: drawingOffsetMm(heightAboveFloorMm),
    ...schemeObjectMirrorField(shape, mirror),
  };
  skylightSeat(project, object);
  return {
    project: withProject(project, {
      schemeObjects: [...schemeObjectsOf(project), object],
      counters: mint.counters,
    }),
    schemeObject: object,
  };
}

// Чем вещь названа после правки. Ключ каталога и вид справочника — два
// взаимоисключающих ответа: пришёл новый — прежний уходит вместе со своим
// полем, а не остаётся лежать вторым мнением.
function schemeObjectNaming(current, patch) {
  const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);
  if (has("catalogKey")) return { catalogKey: requireSchemeObjectKey(patch.catalogKey) };
  if (has("kindId")) return { kindId: patch.kindId };
  return current.catalogKey ? { catalogKey: current.catalogKey } : { kindId: current.kindId };
}

export function updateSchemeObject(project, objectId, patch = {}) {
  const current = findSchemeObject(project, objectId);
  if (!current) throw modelError("schemeObjectNotFound");
  const shape = Object.prototype.hasOwnProperty.call(patch, "shape") ? patch.shape : current.shape;
  if (!SCHEME_OBJECT_SHAPES.includes(shape)) throw modelError("schemeObjectShapeUnknown");
  if (Object.prototype.hasOwnProperty.call(patch, "kindId") && !findSchemeObjectKind(project, patch.kindId)) {
    throw modelError("schemeObjectKindNotFound");
  }
  // Сохраняем optional-данные монтажа и будущих расширений; только поля
  // взаимоисключающих геометрий/имён собираются заново.
  const {catalogKey:oldCatalog,kindId:oldKind,pointsMm:oldPoints,atMm:oldAt,
    widthMm:oldWidth,depthMm:oldDepth,turnDeg:oldTurn,mirror:oldMirror,colors:oldColors,...retained}=current;
  const next = {
    ...retained,
    id: current.id,
    schemeId: current.schemeId,
    ...schemeObjectNaming(current, patch),
    shape,
    ...schemeObjectShapeFields(shape, patch, current.shape === shape ? current : null),
    heightMm: Object.prototype.hasOwnProperty.call(patch, "heightMm")
      ? drawingHeightMm(patch.heightMm)
      : current.heightMm,
    heightAboveFloorMm: Object.prototype.hasOwnProperty.call(patch, "heightAboveFloorMm")
      ? drawingOffsetMm(patch.heightAboveFloorMm)
      : current.heightAboveFloorMm,
    ...schemeObjectMirrorField(
      shape,
      Object.prototype.hasOwnProperty.call(patch, "mirror") ? patch.mirror : current.mirror,
    ),
    // Цвета вещи переживают любую её правку: запись собирается здесь заново, и
    // без этой строки краска молча пропадала бы при первом же сдвиге ширины.
    ...schemeObjectColorsField(schemeObjectColors(current)),
  };
  // Окно, которое двигают или которым стала другая вещь, обязано встать в
  // скат; прочая правка окна, оставшегося без ската (скат сняли), проходит.
  if (next.catalogKey !== current.catalogKey || JSON.stringify(next.atMm) !== JSON.stringify(current.atMm)) {
    skylightSeat(project, next);
  }
  const schemeObjects = schemeObjectsOf(project).map((object) => (object.id === objectId ? next : object));
  return { project: withProject(project, { schemeObjects }), schemeObject: next };
}

// ——— вещь под потолком (правка без автопилота, 2026-11-21) ————————————————
//
// Слова заказчика: «Балки и короба с подсветкой вдоль конька… сделай их тоже
// отдельной задачей», «Воздуховоды включи». Балка, потолочный короб и
// воздуховод — вещи каталога с местом установки `ceiling`. Как и у
// мансардного окна (`slope`), высоты от пола у них нет: её даёт потолок над
// вещью, и спрашивают его у той же двери — `ceilingHeightAt`.
//
// **Вещь ложится вдоль своей длины.** Длина — «ширина» габарита (`widthMm`),
// концы стоят на оси поворота. У каждого конца потолок берётся наименьший по
// торцу (две кромки и середина) — поперёк вещь не наклоняется и в потолок не
// врезается, — а между концами верх идёт прямой: под скатом это уклон ската,
// под ровным потолком — горизонталь. Если посередине потолок ниже этой прямой
// (вещь переброшена через ендову), она опускается целиком.
//
// В объект не пишется ничего: посадка считается чтением (G68). Поле
// `heightAboveFloorMm` у такой вещи читается как **опуск от потолка** (в
// каталоге ноль): воздуховод вешают ниже балок, короб — ниже ленты. Второго
// поля под это не заведено — формат объекта прежний.

/** Зазор между верхом вещи и потолком, мм: грани в одной плоскости спорят. */
const CEILING_SEAT_GAP_MM = 2;

/** Висит ли вещь под потолком: вещь каталога с местом установки `ceiling`, не ломаная. */
export function schemeObjectIsCeiling(project, object) {
  return Boolean(object && object.shape !== "polyline" && object.atMm && schemeObjectMountOf(project, object) === "ceiling");
}

/**
 * **Посадка вещи под потолком:** `{bottomMm, topMm, perMm, u}` — низ и верх в
 * середине вещи, подъём на миллиметр длины и орт длины; `null` — вещь стоит
 * не под потолком. Высота вещи без своего числа — 200 мм.
 */
export function schemeObjectCeilingSeat(project, object) {
  if (!schemeObjectIsCeiling(project, object)) return null;
  const angle = ((Number(object.turnDeg) || 0) * Math.PI) / 180;
  const u = { x: Math.cos(angle), y: Math.sin(angle) };
  const half = Number(object.widthMm) / 2;
  const side = Number(object.depthMm) / 2;
  const at = { x: Number(object.atMm.x), y: Number(object.atMm.y) };
  // Торец чуть внутрь: вещь, дотянутая до стены, не щупает потолок за стеной.
  const inset = Math.min(half, 20);
  const lowestAt = (along) => {
    let best = Infinity;
    for (const across of [-side, 0, side]) {
      const point = { x: at.x + u.x * along - u.y * across, y: at.y + u.y * along + u.x * across };
      best = Math.min(best, ceilingHeightAt(project, object.schemeId, point));
    }
    return best;
  };
  let from = lowestAt(-(half - inset));
  let to = lowestAt(half - inset);
  const perMm = half > inset ? (to - from) / (2 * (half - inset)) : 0;
  // Высоты у самих концов — по той же прямой.
  from -= perMm * inset;
  to += perMm * inset;
  const sag = (from + to) / 2 - lowestAt(0);
  const drop = sag > 0 ? sag : 0;
  const heightMm = typeof object.heightMm === "number" && object.heightMm > 0 ? object.heightMm : 200;
  // «От пола» у такой вещи — опуск от потолка: воздуховод висит ниже балок.
  const hang = Math.max(0, Number(object.heightAboveFloorMm) || 0);
  const topMm = (from + to) / 2 - drop - hang - CEILING_SEAT_GAP_MM;
  return { bottomMm: topMm - heightMm, topMm, perMm, u };
}

/** Мансардное ли это окно — вещь каталога, которая врезается в скат (ADR 043). */
export function schemeObjectIsSkylight(object) {
  return Boolean(object && object.catalogKey === OBJECT_SKYLIGHT_KEY && object.shape !== "polyline");
}

// Мансардное окно ставится только в скат: над его серединой должен быть
// наклонный потолок. Иначе — отказ словами, а не окно, висящее в воздухе.
function skylightSeat(project, object) {
  if (!schemeObjectIsSkylight(object)) return;
  if (!slopeAtPoint(project, object.schemeId, object.atMm)) throw modelError("skylightNoSlope");
}

// ——— цвета вещи чертежа (правка без автопилота, 2026-11-20) ————————————————
//
// Слова заказчика: «для объектов чертежа сделай выбор цвета. У шкафа отдельно
// основной цвет и цвет дверей, и так же по всем. Как раз большинство
// двуцветные сейчас. Хотя можно просто цвет 1 и цвет 2 сделать».
//
// Цветов два, и делит их **материал тела модели**, а не имя вещи: основной —
// корпус (`body`, от него же считаются тёмные тела, металл и стекло), второй —
// светлые тела (`light`): фасад шкафа, столешница, подушки, абажур. Так одно
// правило красит все вещи каталога, и новой модели свой список «что у неё
// второе» не нужен.
//
// Хранится, как краска стены: необязательный ключ `object.colors = {main,
// second}`, сброс удаляет ключ (G68 — прежний объект не меняется, вещь без
// ключа рисуется как рисовалась). Плана это не касается: на чертеже вещь
// остаётся контуром, красится только «Объём».

/** Какие цвета есть у вещи: основной и второй. */
export const SCHEME_OBJECT_COLOR_PARTS = Object.freeze(["main", "second"]);

/** Цвета вещи: `{main, second}`, `null` — не задан (рисуется цветом сборки). */
export function schemeObjectColors(object) {
  const colors = object && object.colors && typeof object.colors === "object" ? object.colors : null;
  return { main: colors ? paintHex(colors.main) : null, second: colors ? paintHex(colors.second) : null };
}

function schemeObjectColorsField(colors) {
  const next = {};
  for (const part of SCHEME_OBJECT_COLOR_PARTS) if (colors[part]) next[part] = colors[part];
  return Object.keys(next).length > 0 ? { colors: next } : {};
}

/** Задать цвет вещи или снять его (`null`, `""`): `{project, schemeObject, changed}`. */
export function setSchemeObjectColor(project, objectId, part, value) {
  const current = findSchemeObject(project, objectId);
  if (!current) throw modelError("schemeObjectNotFound");
  if (!SCHEME_OBJECT_COLOR_PARTS.includes(part)) throw modelError("paintPartInvalid");
  const color = paintColorValue(value);
  const colors = schemeObjectColors(current);
  if (colors[part] === color) return { project, schemeObject: current, changed: false };
  const { colors: dropped, ...rest } = current;
  const next = { ...rest, ...schemeObjectColorsField({ ...colors, [part]: color }) };
  const schemeObjects = schemeObjectsOf(project).map((object) => (object.id === objectId ? next : object));
  return { project: withProject(project, { schemeObjects }), schemeObject: next, changed: true };
}

/**
 * **Отражение вещи** (правка 2026-10-27): `mirror: true` меняет у её модели
 * лево и право. Заведено ради лестниц — слова заказчика: «сделай у ней опцию
 * поворота вокруг оси, например сейчас у G-образной если смотреть на неё
 * спереди нижняя ступень слева, а надо что бы справа». Поворотом этого не
 * сделать: Г-образный марш, развёрнутый на полоборота, ставит нижнюю ступень
 * к заднику, а не вправо.
 *
 * Ключ необязательный и лежит только тогда, когда вещь отражена: у вещи
 * прежней разметки его нет, и она остаётся какой была (G68). У полосы
 * отражать нечего — её форма задана точками.
 */
function schemeObjectMirrorField(shape, mirror) {
  return shape !== "polyline" && mirror === true ? { mirror: true } : {};
}

/**
 * **Переставить вещь** на вектор в целых миллиметрах: `{project, schemeObject}`.
 *
 * Одна дверь на оба жеста — ручной перенос в «Чертеже» и перенос знака
 * связанного прибора по плану (`moveMarkPlace`, таск 252). Прежде арифметика
 * жила в самой мастерской, и второй жест завёл бы её копию: у прямоугольника
 * едет записанная середина, у полосы — все её вершины.
 *
 * **Поворот и отражение не трогаются** — вещь переставили, а не повернули. То
 * же про «К стене»: это команда руки (`workshopWallTurnDeg`), а не хранимая
 * привязка, и переносу о ней знать нечего. Правило одно на все переносы, и
 * второго не заводить.
 */
export function moveSchemeObject(project, objectId, deltaMm) {
  const object = findSchemeObject(project, objectId);
  if (!object) throw modelError("schemeObjectNotFound");
  const dx = Math.round(Number(deltaMm && deltaMm.x) || 0);
  const dy = Math.round(Number(deltaMm && deltaMm.y) || 0);
  if (dx === 0 && dy === 0) return { project, schemeObject: object };
  if(object.mounting){const r=moveEntityMounting(project,{kind:"object",id:objectId},{x:dx,y:dy});return {...r,schemeObject:findSchemeObject(r.project,objectId)};}
  const patch =
    object.shape === "polyline"
      ? { pointsMm: (object.pointsMm || []).map((point) => ({ x: Number(point.x) + dx, y: Number(point.y) + dy })) }
      : { atMm: { x: Number(object.atMm.x) + dx, y: Number(object.atMm.y) + dy } };
  return updateSchemeObject(project, objectId, patch);
}

/** Перенос смешанного выделения: одна команда модели, одна запись истории. */
export function moveDrawingSelection(project, selection, deltaMm) {
  const dx = Math.round(Number(deltaMm && deltaMm.x) || 0);
  const dy = Math.round(Number(deltaMm && deltaMm.y) || 0);
  if (!dx && !dy) return { project, moved: 0 };
  const chosen = new Set((selection || []).map((item) => item.kind + ":" + item.id));
  let next = project;
  let moved = 0;
  for (const wall of wallsOf(project)) if (chosen.has("wall:" + wall.id)) {
    const current = findWall(next, wall.id);
    if (!current) continue;
    next = updateWall(next, wall.id, { aMm: { x: current.aMm.x + dx, y: current.aMm.y + dy }, bMm: { x: current.bMm.x + dx, y: current.bMm.y + dy } }).project;
    moved += 1;
  }
  const openingMoves = [];
  for (const opening of openingsOf(project)) if (chosen.has("opening:" + opening.id) && !chosen.has("wall:" + opening.wallId)) {
    const wall = findWall(next, opening.wallId);
    if (!wall) continue;
    const length = wallLengthMm(wall);
    const projection = length ? ((wall.bMm.x - wall.aMm.x) * dx + (wall.bMm.y - wall.aMm.y) * dy) / length : 0;
    const siblings = openingsInWall(project,opening.wallId).filter((item)=>chosen.has("opening:"+item.id));
    const lower = -Math.min(...siblings.map((item)=>item.atMm));
    const upper = length-Math.max(...siblings.map((item)=>item.atMm+item.widthMm));
    const atMm = opening.atMm + Math.max(lower, Math.min(upper, Math.round(projection)));
    if (atMm !== opening.atMm) {
      openingMoves.push({ id: opening.id, patch: { atMm } });
      moved += 1;
    }
  }
  next = drawingOpeningBatch(next, openingMoves);
  for (const object of schemeObjectsOf(project)) if (chosen.has("object:" + object.id)) {
    if (drawingSelectionHostMoves(project,object,chosen)) { moved += 1; continue; }
    const result = moveSchemeObject(next, object.id, { x: dx, y: dy });
    if (result.project === next || result.problems?.length) throw new Error(strings.workshop.groupMountingInvalid);
    next = result.project;
    moved += 1;
  }
  return { project: next, moved };
}

// Установленная вещь едет со своим основанием, не ещё раз поверх него.
function drawingSelectionHostMoves(project, object, chosen, seen = new Set()) {
  if(seen.has(object.id))return false;
  seen.add(object.id);
  const host=object.mounting?.host;
  if(!host)return false;
  if(host.kind==="wall")return chosen.has("wall:"+host.id);
  if(host.kind==="opening"){
    const opening=findOpening(project,host.id);
    return chosen.has("opening:"+host.id)||Boolean(opening&&chosen.has("wall:"+opening.wallId));
  }
  if(host.kind==="objectSection"){
    if(chosen.has("object:"+host.id))return true;
    const parent=findSchemeObject(project,host.id);
    return Boolean(parent&&drawingSelectionHostMoves(project,parent,chosen,seen));
  }
  return false;
}

/** Сначала проверяем конечное расположение всех проёмов, не промежуточное.
 * Два окна, едущие вместе, могут пересечь старое место соседа. */
function drawingOpeningBatch(project, changes) {
  if (!changes.length) return project;
  const ids = new Set(changes.map((change) => change.id));
  const originals = openingsOf(project);
  const replacements = new Map();
  for (const change of changes) {
    const isolated = withProject(project, { openings: originals.filter((opening) => !ids.has(opening.id) || opening.id === change.id) });
    replacements.set(change.id, updateOpening(isolated, change.id, change.patch).opening);
  }
  const openings = originals.map((opening) => replacements.get(opening.id) || opening);
  const candidate = withProject(project, { openings });
  for (const opening of replacements.values()) checkOpeningFree(candidate, opening);
  return candidate;
}

/** Общие свойства применяются только к соответствующей породе и отмеченным
 * полям. Любой отказ выбрасывает весь результат, исходный проект неизменен. */
export function updateDrawingSelection(project, selection, patches = {}) {
  const chosen = new Set((selection || []).map((item) => item.kind + ":" + item.id));
  let next = project;
  const wallPatch = patches.wall || {};
  for (const wall of wallsOf(project)) if (chosen.has("wall:" + wall.id)) {
    if (Object.hasOwn(wallPatch, "lengthMm")) next = setWallLength(next, wall.id, wallPatch.lengthMm).project;
    if (Object.hasOwn(wallPatch, "thicknessMm")) next = setWallThickness(next, wall.id, wallPatch.thicknessMm).project;
    if (Object.hasOwn(wallPatch, "anchor")) next = setWallThicknessAnchor(next, wall.id, wallPatch.anchor).project;
    if (Object.hasOwn(wallPatch, "glass")) next = setWallGlass(next, wall.id, wallPatch.glass).project;
    for (const side of WALL_PAINT_SIDES) if (Object.hasOwn(wallPatch, "paint_" + side)) next = setWallPaint(next, wall.id, side, wallPatch["paint_" + side]).project;
  }
  // Высоты проверяются по конечному состоянию всей команды, не по старому
  // проёму в уже уменьшенной стене (и наоборот при увеличении обоих).
  if (Object.hasOwn(wallPatch,"heightMm")) {
    const height = wallHeightValueMm(wallPatch.heightMm);
    const walls = wallsOf(next).map((wall) => {
      if (!chosen.has("wall:"+wall.id) || wallOwnHeightMm(wall) === height) return wall;
      const {heightMm:dropped,...rest}=wall;
      return height === null ? rest : {...wall,heightMm:height};
    });
    if (walls.some((wall,index)=>wall!==wallsOf(next)[index])) next=withProject(next,{walls});
  }
  if (patches.opening && Object.keys(patches.opening).length) {
    const changes = openingsOf(next).filter((opening) => chosen.has("opening:" + opening.id)).map((opening) => {
      const patch = { ...patches.opening };
      const kind=Object.hasOwn(patch,"kind")?patch.kind:opening.kind;
      if (!openingHasLeaf(kind)) { delete patch.hinge; delete patch.swing; }
      if (!openingCanGlaze(kind)) delete patch.glazed;
      return { id: opening.id, patch };
    });
    if (changes.length) next = drawingOpeningBatch(next, changes);
  }
  if (Object.hasOwn(wallPatch,"heightMm")) for (const wall of wallsOf(next)) if (chosen.has("wall:"+wall.id)) {
    for (const opening of openingsInWall(next,wall.id)) checkOpeningHeight(next,wall,opening);
  }
  if (patches.object) for (const object of schemeObjectsOf(next)) if (chosen.has("object:" + object.id)) {
    const patch = { ...patches.object };
    if (schemeObjectMountOf(project,object) === "ceiling") {
      delete patch.heightAboveFloorMm;
      if (Object.hasOwn(patch,"dropMm")) patch.heightAboveFloorMm=patch.dropMm;
    }
    delete patch.dropMm;
    if (object.mounting) { delete patch.heightAboveFloorMm; delete patch.turnDeg; }
    for (const part of SCHEME_OBJECT_COLOR_PARTS) delete patch["color_" + part];
    if (object.shape === "polyline") { delete patch.widthMm; delete patch.turnDeg; delete patch.mirror; }
    if (Object.keys(patch).length) next = updateSchemeObject(next, object.id, patch).project;
    for (const part of SCHEME_OBJECT_COLOR_PARTS) if (Object.hasOwn(patches.object, "color_" + part)) next = setSchemeObjectColor(next, object.id, part, patches.object["color_" + part]).project;
  }
  return { project: next, changed: next !== project };
}

/** Удаление смешанной выборки делегируется существующим правилам модели. */
export function deleteDrawingSelection(project, selection, options = {}) {
  const chosen = new Set((selection || []).map((item) => item.kind + ":" + item.id));
  const confirmations = [];
  if (!options.confirmPlacement) for (const object of schemeObjectsOf(project)) if (chosen.has("object:" + object.id)) {
    const result = deleteSchemeObject(project, object.id);
    if (result.needsPlacementConfirmation) confirmations.push({objectId:object.id, placementBefore:result.placementBefore, placementAfter:result.placementAfter});
  }
  if (confirmations.length) return {project,removed:0,needsPlacementConfirmation:true,confirmations};
  let next = project;
  let removed = 0;
  for (const wall of wallsOf(project)) if (chosen.has("wall:" + wall.id) && findWall(next, wall.id)) { next = deleteWall(next, wall.id).project; removed += 1; }
  for (const opening of openingsOf(project)) if (chosen.has("opening:" + opening.id) && findOpening(next, opening.id)) { next = deleteOpening(next, opening.id).project; removed += 1; }
  for (const object of schemeObjectsOf(project)) if (chosen.has("object:" + object.id) && findSchemeObject(next, object.id)) {
    next = deleteSchemeObject(next, object.id, {confirmPlacement: true}).project; removed += 1;
  }
  return { project: next, removed, needsPlacementConfirmation: false };
}

export function deleteSchemeObject(project, objectId, options={}) {
  const object = findSchemeObject(project, objectId);
  if (!object) throw modelError("schemeObjectNotFound");
  if(!options.confirmPlacement){const mark=markOfObject(project,objectId);if(mark){const offer=setMarkObject(project,mark.id,null);if(offer.needsPlacementConfirmation)return {...offer,deleted:null};}}
  const schemeObjects = schemeObjectsOf(project).filter((item) => item.id !== objectId);
  // Вещь ушла — связь с ней снята, а метка осталась **там, где стояла**
  // (R01.4). Стоять ей есть где без единой правки: `mark.points` у связанной
  // метки не переписывается никогда, и место она берёт у вещи только пока
  // вещь есть. Электрика — номер, аксессуар, связи, сценарии — цела: носитель
  // всего этого метка, а не вещь.
  const marks = marksWithoutObject(project, new Set([objectId]));
  return {
    project: withProject(project, marks ? { schemeObjects, marks } : { schemeObjects }),
    deleted: object,
  };
}

// ——— связь метки и вещи чертежа (R01, история 1) ——————————————————————————
//
// Слова заказчика: «Давай подумаем про объединение меток и объектов чертежа
// (ТВ, вытяжка, бра на шкафе и т.д.), что бы их нормально отрисовывать,
// располагать, поворачивать и т.д. Может просто связь объекта и связи, а может
// ещё что придумаешь».
//
// Придумано и выбрано на брифинге три решения, и держится на них всё
// остальное:
//
//   1. **Связь — одно поле у метки** (`mark.objectId`), без обратной ссылки у
//      вещи. Два источника правды об одной связи расходятся на первой же
//      правке, и тогда вещь считала бы себя связанной с меткой, которая о ней
//      не знает. Поле необязательное: у метки, которую не связывали, его нет
//      вовсе (G68).
//   2. **Место связанной метки считается, а не переписывается** — резолвер
//      `markPlace`. Переписывай мы `mark.points` на каждую правку вещи, объект
//      менялся бы от сдвига мебели, а у готовых объектов доли плана поехали бы
//      на первом же открытии.
//   3. **Носитель электрики остаётся меткой.** Ключ устройства — `mark.id` —
//      стоит примерно в тысяче мест: адрес аксессуара, `buildHomeSpec`,
//      `simLive`, сценарии, привязки логики, свет в объёме, связи,
//      оборудование, поиск, таблицы. «Вещь-устройство» строится как **вещь
//      плюс связанная метка**, и тогда ни одна из этих ссылок не меняется, а
//      человек видит один прибор.
//
// Снаружи поле не читает никто: хранение, правила занятости и порядок обхода
// прячутся за четырьмя дверьми ниже.

/**
 * Вещь чертежа, с которой связана метка, или `null`.
 *
 * Единственная дверь к полю. У метки прежней разметки его нет вовсе, и
 * отсутствие приходит тем же `null`, что снятая связь.
 */
export function markObjectId(mark) {
  const value = mark ? mark.objectId : null;
  if (value == null || value === "") return null;
  return typeof value === "string" || typeof value === "number" ? value : null;
}

/**
 * Связанная метка вещи или `null`.
 *
 * Считается **обходом меток**, а не обратной ссылкой: обратной ссылки в файле
 * нет нарочно (решение 1 выше). Обход идёт в порядке массива — порядке
 * постановки, — поэтому ответ устойчив: связь у вещи одна, и первая же метка с
 * этим номером и есть она.
 */
export function markOfObject(project, objectId) {
  if (!project || !objectId) return null;
  return project.marks.find((mark) => markObjectId(mark) === objectId) || null;
}

/**
 * Можно ли связать метку с вещью: `{ok: true}` или `{ok: false, why}`.
 *
 * `why` — готовая строка человеку: по ней гаснет команда и пишется причина. «Не
 * показать команду молча» — это требование истории 1.3: инженер должен узнать,
 * **почему** нельзя, а не гадать.
 *
 * Правила три, и все три про целость пары:
 *
 *   — **вещь другой схемы** связана быть не может: метка стоит на своём листе,
 *     и место с чужого листа означало бы прибор, которого на этом листе нет;
 *   — **занятая вещь**: связь у вещи одна. Иначе `markOfObject` перестал бы
 *     отвечать, две метки спорили бы за один габарит, а в списке у одного
 *     прибора появилось бы две строки — ровно то, от чего пара и заводится;
 *   — **комментарий** не связывается ни с чем: это надпись на чертеже, а не
 *     изделие (`markIsComment`), и в списках, таблицах и подсчётах его нет.
 *     То же правило у привязки к стене (`markWallBindable`) и у блока.
 */
export function markObjectCan(project, markId, objectId) {
  const mark = findMark(project, markId);
  if (!mark) return { ok: false, why: strings.markObject.whyNoMark };
  if (markIsComment(mark)) return { ok: false, why: strings.markObject.whyComment };
  const object = findSchemeObject(project, objectId);
  if (!object) return { ok: false, why: strings.markObject.whyNoObject };
  if (object.schemeId !== mark.schemeId) return { ok: false, why: strings.markObject.whyOtherScheme };
  const taken = markOfObject(project, object.id);
  if (taken && taken.id !== mark.id) {
    return { ok: false, why: text("markObject.whyTaken", { label: markLabel(project, taken) }) };
  }
  return { ok: true };
}

/**
 * Поставить или снять связь: `{project, mark}`. `null` — снять.
 *
 * Снятая связь **убирает поле**, а не обнуляет его: метка без связи и метка со
 * снятой связью обязаны читаться одинаково, иначе упаковка дописала бы старому
 * объекту то, чего в нём не было (G68; то же правило у привязки к стене).
 *
 * Связь уже такая — **тот же** объект по ссылке: ни `updatedAt`, ни лишнего
 * шага истории эта тишина не стоит.
 */
export function setMarkObject(project, markId, objectId, options={}) {
  const mark = requireMark(project, markId);
  const wanted = objectId == null || objectId === "" ? null : objectId;
  if (markObjectId(mark) === wanted) return { project, mark };
  const owner=markPlace(project,mark).object;
  if(wanted===null&&owner&&(mark.mounting||owner.mounting)&&!options.confirmPlacement){
    const preview=updateMark(project,markId,{objectId:null}).project;
    return {project,mark,needsPlacementConfirmation:true,placementBefore:effectiveMarkGeometry(project,mark),placementAfter:effectiveMarkGeometry(preview,findMark(preview,markId))};
  }
  return updateMark(project, markId, { objectId: wanted });
}

/**
 * Запись метки без связи: поле **удаляется**. Дверь для слияния и для правок,
 * которые снимают связь не через `setMarkObject` (ушла вещь, ушла схема) —
 * какое поле составляет связь, знает модель, а не они.
 */
export function markWithoutObject(mark) {
  if (!mark || !Object.prototype.hasOwnProperty.call(mark, "objectId")) return mark;
  const rest = { ...mark };
  delete rest.objectId;
  return rest;
}

// Метки без связи с ушедшими вещами. `null` — связи ни у одной, и список меток
// в патч не идёт: правка на пустом месте стоила бы `updatedAt` каждому
// удалению вещи.
function marksWithoutObject(project, goneIds) {
  if (!project || goneIds.size === 0) return null;
  let touched = false;
  const marks = project.marks.map((mark) => {
    const linked = markObjectId(mark);
    if (linked === null || !goneIds.has(linked)) return mark;
    touched = true;
    return markWithoutObject(mark);
  });
  return touched ? marks : null;
}

// ——— пара в списках и выгрузках (R06, история 14) ————————————————————————
//
// Правило одно: **строку даёт метка**, а связанная вещь своей строки не
// получает. Пара — один прибор, и две строки на него в списке меток, в
// таблицах и на листе ГОСТ были бы тем же двоением, от которого связь и
// заводится. Несвязанная вещь ведёт себя как сегодня: её в этих списках нет
// вовсе — у неё нет ни номера, ни типа.

/**
 * Имя прибора для строки: обозначение метки плюс имя связанной вещи («ТВ1 ·
 * Телевизор»).
 *
 * Без связи — **ровно** обозначение метки, то есть то же, что отдаёт `labelOf`
 * сегодня: список, таблица и лист объекта без связей не меняются ни на знак
 * (G68). У вещи прежней разметки имя берётся её собственное, переименованное
 * человеком, — то же, что написано у неё на чертеже (`schemeObjectNameOf`).
 *
 * Склейка — в словаре (`markObject.pairLabel`), а не здесь: это видимая
 * строка, и разделитель у неё один на всю сборку.
 */
export function markPairLabel(project, mark) {
  const label = mark ? labelOf(project, mark.id) : "";
  const object = mark ? findSchemeObject(project, markObjectId(mark)) : null;
  if (!object) return label;
  const name = schemeObjectNameOf(project, object);
  return name ? text("markObject.pairLabel", { label, name }) : label;
}

/**
 * Связана ли вещь с меткой. По этому ответу вещь **не даёт второй строки**:
 * строку на пару уже дала метка.
 *
 * Отдельная дверь, а не `markOfObject(...) !== null` на месте: читателей у
 * этого вопроса столько же, сколько списков и выгрузок, и правило «связь у
 * вещи одна» живёт в модели, а не в каждом из них.
 */
export function schemeObjectPaired(project, object) {
  return markOfObject(project, object ? object.id : null) !== null;
}

/**
 * **Место прибора — один резолвер, и своей арифметики к нему не заводить.**
 *
 * `{points, atMm, turnDeg, sizes, heightAboveFloor, object, from, bridged}`:
 *
 *   `points`           — доли плана, где стоит знак;
 *   `atMm`             — то же в миллиметрах чертежа или `null`, если моста нет;
 *   `turnDeg`          — угол вещи; `null` у метки: **своего угла у метки нет
 *                        вовсе** (R05.1), и нового поля под него не заводится;
 *   `sizes`            — размеры в осях метки, той же формы, что у `markSizes`
 *                        (`<поле>`, `<поле>Own`, `<поле>From`);
 *   `heightAboveFloor` — посадка в осях метки, то есть **середина** прибора;
 *   `object`           — сама вещь или `null`;
 *   `from`             — `"object"` или `"mark"`;
 *   `bridged`          — пришли ли `points` от вещи.
 *
 * **Без связи ответ равен сегодняшнему**, и это главное его свойство: точки —
 * точки метки, размеры — `markSizes` со всей лестницей наследования, угла нет.
 * Поэтому кадр объекта без связей не меняется ни на вызов (проверяется
 * журналом вызовов `ctx`).
 *
 * **Со связью место, габарит, угол и высоту даёт вещь**, с переводом осей: у
 * метки `length` идёт вдоль поверхности, `depth` — от неё, `width` — вверх, а
 * `heightAboveFloor` — **середина**; у вещи это `widthMm`, `depthMm`,
 * `heightMm` и **низ** (`heightAboveFloorMm`). Отсюда середина = низ + высота
 * / 2. Высоты у вещи может не быть вовсе («во всю высоту помещения») — тогда
 * не бывает и середины, и ответ честный `null`, как у метки без высоты.
 *
 * **Моста мм ↔ доли может не быть** (нет калибровки или привязки начала
 * координат): тогда чертёж на подложку не ложится вовсе, вещь на плане не
 * рисуется, и знак остаётся там, где стоит сама метка — `bridged: false`.
 * Выдумывать ему место нельзя: доли плана без моста не считаются.
 *
 * **Полоса** (`shape: "polyline"`) угла не имеет и в объекте (`turnDeg` у неё
 * нет), поэтому и здесь его нет; место — середина её габарита, а габарит берёт
 * ширину полосы и её протяжённость. Связать с полосой разрешено: «Любая вещь»
 * — решение брифинга, а столешница с подсветкой — обычное дело.
 */
export function markPlace(project, mark) {
  const own = {
    points: mark && Array.isArray(mark.points) ? mark.points : [],
    atMm: mark && Array.isArray(mark.points) && mark.points.length > 0
      ? planFractionToMm(project, mark.schemeId, mark.points[0])
      : null,
    turnDeg: null,
    sizes: markSizes(project, mark),
    object: null,
    from: "mark",
    bridged: false,
  };
  own.heightAboveFloor = own.sizes.heightAboveFloor;
  const object = mark ? findSchemeObject(project, markObjectId(mark)) : null;
  if (!object || object.schemeId !== mark.schemeId) return own;

  const corners = schemeObjectCorners(object);
  // У прямоугольника место записано серединой — его и берём, а не считаем по
  // углам: углы округлены до миллиметра порознь, и обратный счёт давал бы
  // полмиллиметра разницы на пустом месте. У полосы середины не записано.
  const atMm = object.shape === "polyline" ? schemeObjectMiddleMm(corners) : drawingPointMm(object.atMm);
  const heightMm = typeof object.heightMm === "number" ? object.heightMm : null;
  const bottomMm = Number(object.heightAboveFloorMm || 0);
  const sizes = {};
  const spans = schemeObjectSpansMm(object, corners);
  const values = {
    length: spans.widthMm,
    depth: spans.depthMm,
    width: heightMm,
    heightAboveFloor: heightMm === null ? null : bottomMm + heightMm / 2,
  };
  for (const field of MARK_DIMENSION_FIELDS) {
    sizes[field] = values[field];
    // Габарит вещи — не «своё число метки»: в карточке он виден как
    // унаследованный, и правится он у вещи. Ступень лестницы называется
    // `"object"` и стоит выше всех прочих.
    sizes[field + "Own"] = false;
    sizes[field + "From"] = values[field] === null ? null : "object";
  }
  // **Место знака вещь даёт только точечной метке.** У линии и у блока форма
  // своя — её провёл человек, — и свести ломаную ленты к середине шкафа
  // значило бы стереть его работу; у линии в одну вершину и кадра-то нет
  // (`MARK_LINE_MIN_POINTS`). Габарит, угол и высоту такая метка берёт у вещи
  // наравне с точечной: это про прибор, а не про рисунок.
  const single = mark.kind === "point" && own.points.length <= 1;
  const fraction = single ? planMmToFraction(project, mark.schemeId, atMm) : null;
  return {
    points: fraction ? [fraction] : own.points,
    atMm,
    turnDeg: object.shape === "polyline" ? null : schemeObjectTurnDeg(object.turnDeg),
    sizes,
    heightAboveFloor: sizes.heightAboveFloor,
    object,
    from: "object",
    bridged: Boolean(fraction),
  };
}

// Середина габарита по углам — в целых миллиметрах чертежа, как всё в нём.
function schemeObjectMiddleMm(corners) {
  if (corners.length === 0) return { x: 0, y: 0 };
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  return {
    x: Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
    y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
  };
}

// Длина и глубина вещи в её собственных осях: у прямоугольника записанные
// числа, у полосы — протяжённость по углам и её ширина.
function schemeObjectSpansMm(object, corners) {
  if (object.shape !== "polyline") {
    return { widthMm: Number(object.widthMm), depthMm: Number(object.depthMm) };
  }
  let length = 0;
  for (let index = 1; index < corners.length; index += 1) {
    length += Math.hypot(corners[index].x - corners[index - 1].x, corners[index].y - corners[index - 1].y);
  }
  return { widthMm: Math.round(length), depthMm: Number(object.depthMm) };
}

// ——— кто держит место знака, и кого везёт рука (G390, таск 252) ———————————
//
// Слова заказчика после сборки связи: «"тащишь метку — едет вещь" - сделай».
//
// Правило вышло **одно**, и оно уже было написано резолвером: **едет тот, чьё
// место знак на плане и держит.** `markPlace` отвечает на это двумя полями —
// `from` и `bridged`, — и из них следует всё остальное без единого «если»:
//
//   — связанная точечная метка на калиброванной схеме: знак нарисован на
//     вещи, значит рука везёт **вещь**, а `mark.points` не переписывается
//     никогда (ADR 032: иначе место начало бы зависеть от того, кого тащили
//     последним, а после «Отвязать» метка прыгала бы туда, куда её тащили);
//   — **нет моста мм ↔ доли** (нет калибровки или нет привязки чертежа к
//     плану): вещь на плане не рисуется вовсе, а знак стоит на своей точке —
//     её и везёт рука, молча и как у несвязанной метки. Отказывать здесь было
//     бы неправдой: человек тащит то, что видит;
//   — **линия и блок многих точек**: форму провела рука, и резолвер не сводит
//     её к середине вещи — значит и везутся её точки. Габарит, угол и высоту
//     такая метка по-прежнему берёт у вещи;
//   — метка без связи — как была.
//
// Отсюда же вторая половина: **привязка метки к стене и помещение** — тоже
// следствие места знака, и обе автоматики `canvasCommit` спрашивают его здесь,
// а не сырую `mark.points` (прежде сдвинутая вещь уезжала, а привязка стояла,
// и развёртка показывала прибор в стороне от плана).

/**
 * Что держит место знака метки на плане: `{object, points}`.
 *
 * `object` — вещь, если место знака даёт она; `null` — место держит сама
 * метка. `points` — доли плана с учётом явной установки метки или вещи.
 * Без установки и вещи сохраняется исходная ссылка на `mark.points`.
 *
 * Координаты даёт `effectiveMarkPlace`.
 */
export function markPlaceHolder(project, mark) {
  const own = mark && Array.isArray(mark.points) ? mark.points : [];
  if (!mark || markObjectId(mark) === null && !mark.mounting) return { object: null, points: own, atMm: null };
  const place = effectiveMarkPlace(project, mark);
  if (mark.mounting && !place.object) return {object:null,points:place.points,atMm:place.atMm};
  if (place.from !== "object" || !place.bridged || !place.object) return { object: null, points: own, atMm: null };
  return { object: place.object, points: place.points, atMm: place.atMm };
}

/**
 * **Край плана держит знак** — зажим переноса прибора, в целых миллиметрах.
 *
 * Правило в сборке старше жеста: точка метки зажимается долями 0…1
 * (`clampFraction` в `normalizePoints`, дефект D73), вставленная копия едет
 * целиком, пока не войдёт в план (`markShapeAt`, таск 222). Метка за планом —
 * это тихая потеря работы: она не печатается, её нет ни на листе, ни в архиве,
 * а в объекте она есть. У связанного прибора ровно та же беда: уехала вещь —
 * уехал и знак, а в перечне неразмещённых его нет, потому что точки метки
 * целы.
 *
 * Зажимается **вещь**, а не точка знака: место знака считает резолвер по вещи,
 * и зажми мы его отдельно, знак и вещь разошлись бы на то, что отрезали.
 *
 * На плане держат **знак**, а не габарит: у метки её размер за край тоже
 * никто не подрезает. Поэтому границей служит место знака — середина вещи, та
 * самая, которую отдаёт `markPlace().atMm`.
 *
 * **Вещь, уже стоящая за планом, рывком внутрь не втягивается.** Чертёж живёт
 * в миллиметрах и подложкой не ограничен (ручной перенос вещи в «Чертеже»
 * зажима не знает и знать не должен); сюда такая вещь попадает только рукой за
 * знак, и дёрнуть её на другой конец листа в ответ на сдвиг в миллиметр было
 * бы хуже, чем оставить как есть. Поэтому в допустимый отрезок всегда входит
 * ноль: к плану такая вещь едет свободно, от плана — не дальше, чем стоит.
 */
function planFitShiftMm(project, schemeId, atMm, deltaMm) {
  if (!atMm || !deltaMm) return deltaMm;
  const box = planBoxMm(project, schemeId);
  if (!box) return deltaMm;
  // В отрезок допустимого сдвига **всегда входит ноль**: к плану едем
  // свободно, от плана — не дальше, чем уже стоим.
  const fit = (raw, at, low, high) => Math.min(Math.max(raw, Math.min(0, low - at)), Math.max(0, high - at));
  return {
    x: fit(deltaMm.x, atMm.x, box.minX, box.maxX),
    y: fit(deltaMm.y, atMm.y, box.minY, box.maxY),
  };
}

/**
 * Прямоугольник плана в целых миллиметрах чертежа — или `null`, если моста
 * нет. Это те же доли 0…1, в которых живут точки метки (ADR 002), переведённые
 * тем же мостом: своего понятия «край плана» у чертежа не заводится.
 *
 * Границы **поджимаются проверкой, а не арифметикой**: `planFractionToMm`
 * округляет до целого миллиметра, и посчитанный им угол может оказаться на
 * полмиллиметра снаружи доли 1. Каждая граница спрашивается обратным переводом
 * и отступает на миллиметр внутрь, если вышла наружу; направление «внутрь»
 * берётся от середины прямоугольника, поэтому поворот привязки на четверть
 * оборота ничего не путает.
 */
function planBoxMm(project, schemeId) {
  const corners = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ].map((point) => planFractionToMm(project, schemeId, point));
  if (corners.some((point) => !point)) return null;
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const box = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  const outside = (point) => {
    const fraction = planMmToFraction(project, schemeId, point);
    return !fraction || fraction.x < 0 || fraction.x > 1 || fraction.y < 0 || fraction.y > 1;
  };
  if (outside({ x: box.minX, y: midY })) box.minX += 1;
  if (outside({ x: box.maxX, y: midY })) box.maxX -= 1;
  if (outside({ x: midX, y: box.minY })) box.minY += 1;
  if (outside({ x: midX, y: box.maxY })) box.maxY -= 1;
  return box;
}

/**
 * **Сдвинуть прибор по плану** на вектор в долях: `{project, moved}`, где
 * `moved` — `"object"` (поехала вещь), `"mark"` (поехали точки метки) или
 * `null` (ехать было некому).
 *
 * Одна дверь на весь жест переноса, и решает она по `markPlaceHolder`: у
 * связанного прибора правится **вещь** в миллиметрах, у всех прочих — точки
 * метки в долях, ровно как правились всегда. Блок из этого складывается сам:
 * холст зовёт дверь на каждую свою метку одним и тем же вектором, связанная
 * везёт свою вещь, соседи — свои точки, и всё это одним шагом истории.
 *
 * Сдвиг переводится в миллиметры **один раз на метку** (`planShiftToMm`), от
 * снимка «до»: при ведении руки кадр считается заново от того же снимка, и
 * округление до миллиметра не накапливается.
 */
export function moveMarkPlace(project, markId, shift) {
  const mark = requireMark(project, markId);
  const held = markPlaceHolder(project, mark);
  if (mark.mounting && !held.object) {
    const delta=planShiftToMm(project,mark.schemeId,shift);
    if(!delta)return {project,moved:null};
    const r=moveEntityMounting(project,{kind:"mark",id:markId},planFitShiftMm(project,mark.schemeId,held.atMm,delta));
    return {...r,moved:r.changed?"mark":null};
  }
  if (!held.object) {
    const points = held.points.map((point) => ({ x: point.x + Number(shift.x), y: point.y + Number(shift.y) }));
    return { project: updateMark(project, markId, { points }).project, moved: "mark" };
  }
  // Мост обязан быть: его наличие и есть `bridged` у резолвера. Но проверка
  // стоит, потому что молчаливый `NaN` в миллиметрах уехал бы в объект.
  const deltaMm = planShiftToMm(project, mark.schemeId, shift);
  if (!deltaMm) return { project, moved: null };
  // Край плана держит знак — тем же правилом, каким его держит зажим точки
  // метки (`planFitShiftMm`). Зажим стоит **здесь, у жеста плана**, а не в
  // `moveSchemeObject`: ручной перенос вещи в «Чертеже» подложкой не
  // ограничен, и ограничивать его нельзя — чертят и за краем картинки.
  const fitted = planFitShiftMm(project, mark.schemeId, held.atMm, deltaMm);
  return { project: moveSchemeObject(project, held.object.id, fitted).project, moved: "object" };
}

// ——— вещь становится устройством (R02.1–R02.3, история 7в) ————————————————
//
// Направление выбрал заказчик: «Вещь можно сделать устройством», «Любая вещь»,
// «Вещь берёт тип из справочника». Поэтому команда есть у **всякой** вещи
// каталога, тип человек выбирает из справочника типов объекта, а сборка заводит
// метку этого типа на месте вещи и связывает их — одним действием, без
// рисования метки руками.
//
// Второго носителя электрики при этом не появляется: устройство — это по-
// прежнему метка, а вещь даёт ей форму. Обозначение и номер выдаются обычными
// правилами нумерации типа (`addMark`), и отменяется всё одним шагом истории,
// потому что одна правка объекта.

/**
 * Сделать вещь устройством: `{project, mark}` — метка выбранного типа на месте
 * вещи, связанная с ней.
 *
 * Точки метки — середина вещи. Место всё равно считается у вещи резолвером
 * (`markPlace`), и записанная точка нужна для другого: по ней работают
 * автоматика помещения и привязки к стене, и по ней метка остаётся там, где
 * стояла, если вещь удалят (R01.4).
 *
 * **Нет моста мм ↔ доли — отказ вслух.** Без калибровки плана и привязки
 * начала координат доли плана не считаются, и класть метку «куда-нибудь»
 * нельзя: человек увидел бы прибор не там, где стоит вещь. Это тот же принцип
 * «догадку показывают, а не применяют».
 */
export function objectDeviceMake(project, objectId, typeId) {
  const object = findSchemeObject(project, objectId);
  if (!object) throw modelError("schemeObjectNotFound");
  const type = requireType(project, typeId);
  const taken = markOfObject(project, object.id);
  if (taken) throw modelError("markObjectRefused", { why: text("markObject.whyTaken", { label: markLabel(project, taken) }) });
  const corners = schemeObjectCorners(object);
  const atMm = object.shape === "polyline" ? schemeObjectMiddleMm(corners) : object.atMm;
  const kind = typeKindOf(project, type.id);
  // Линейному типу нужна форма, а не точка: лента по фасаду шкафа проводится
  // **по самой вещи** — вдоль её лица, — и человек её потом правит, как любой
  // черновик. Вершины берутся из геометрии вещи, а не гадаются: у
  // прямоугольника это передняя кромка габарита, у полосы — её концы.
  const line =
    object.shape === "polyline"
      ? [corners[0], corners[corners.length - 1]]
      : [corners[0], corners[1]];
  const wanted = kind === "line" ? line : [atMm];
  const points = [];
  for (const value of wanted) {
    const fraction = planMmToFraction(project, object.schemeId, value);
    if (!fraction) throw modelError("objectDeviceNoPlan");
    points.push(fraction);
  }
  const added = addMark(project, { schemeId: object.schemeId, typeId: type.id, kind, points });
  const linked = setMarkObject(added.project, added.mark.id, object.id);
  return { project: linked.project, mark: linked.mark, schemeObject: object };
}

/**
 * Убрать устройство у вещи: `{project, deleted}` — связь снята, метка удалена
 * ровно как её удаление (группы, связи, оборудование и привязки логики уходят
 * по правилам `deleteMark`). Вещь остаётся на чертеже.
 *
 * Устройства у вещи нет — **тот же** объект и `deleted: null`.
 */
export function objectDeviceDrop(project, objectId) {
  const object = findSchemeObject(project, objectId);
  if (!object) throw modelError("schemeObjectNotFound");
  const mark = markOfObject(project, object.id);
  if (!mark) return { project, deleted: null };
  return { project: deleteMark(project, mark.id).project, deleted: mark };
}

// ——— чертёж: высота помещения ——————————————————————————————————————————
//
// Заказчик: «Задаётся общая высота, но у помещений можно менять и задавать
// свою». Общая живёт **у схемы**, а не у объекта: схема — это этаж, а у
// подвала, первого этажа и мансарды высота разная, и одно число на весь дом
// было бы неверным с первой же минуты — его пришлось бы перебивать по каждой
// комнате, ровно от чего переопределение и спасает. К тому же стены лежат на
// схеме, и высоту стены находят, не выходя из её схемы.
//
// У помещения — необязательное переопределение. Поля нет ни у схем, ни у
// комнат прежней разметки: читают высоту только через `wallHeightOf`, и
// отсутствие приходит честным `null`.

export function wallHeightOf(project, { schemeId, roomId } = {}) {
  const room = roomId ? findRoom(project, roomId) : null;
  if (room && typeof room.wallHeightMm === "number") return room.wallHeightMm;
  const scheme = schemeId ? findScheme(project, schemeId) : null;
  if (scheme && typeof scheme.wallHeightMm === "number") return scheme.wallHeightMm;
  return null;
}

/**
 * Какой высоты показывать стену, которой высоту не задали, — **2800 мм**,
 * слово заказчика (таск 173, G255: «Высота стен по умолчанию сделай 2800»).
 *
 * Число одно на все поверхности и живёт здесь: объём рисует им комнату
 * (`volumeHeightMm`), развёртка берёт его полом показанной высоты
 * (`wallElevation`), а панели вставляют его в свои строки. До этого таска их
 * было два — плоские 2700 в объёме и выведенные «не ниже 2000» на развёртке, —
 * и про одну и ту же стену человек читал два числа.
 *
 * **Данных это не касается.** Умолчание нигде не записывается в `project.json`:
 * у схемы и комнаты по-прежнему либо есть своё число, либо нет его вовсе
 * (`wallHeightOf` отдаёт честный `null`), и у кого высота задана — у того
 * ничего не меняется. Правило «готовый проект не ломается» здесь выполняется
 * тем, что показанное умолчание остаётся показанным.
 */
export const WALL_HEIGHT_FALLBACK_MM = 2800;

// Воздух над самым высоким, что стоит на этаже без заданной высоты. Триста
// миллиметров — ровно про то, чтобы верхний косяк не упёрся в потолок: лист
// развёртки с ними читается, а объёмная комната не срезает дверь.
export const WALL_HEIGHT_AIR_MM = 300;

// Счёт самого высокого на схеме по объекту, который не трогали, выходит один и
// тот же, а стоит он полмиллисекунды на шести сотнях меток — и спрашивают его
// и развёртка каждой стены, и каждая комната объёма. Объект после любой правки
// **новый** (модель не меняет данные на месте), поэтому `WeakMap` по объекту
// сам забывает устаревшее — тот же приём, которым `render.js` помнит стопки
// меток и раскладку подписей.
const SCHEME_TOP_CACHE = new WeakMap();

/**
 * Самое высокое, что стоит на схеме: верх проёма, верх вещи, посадка метки.
 *
 * Мерки те же, какими их кладёт на лист развёртка (`wallElevation`), и те же
 * хозяева: у проёма верх считается от высоты над полом, у вещи его отдаёт
 * `schemeObjectTopMm`, у метки — `markSizes` вместе с умолчаниями типа (G192).
 * Мусор (нечисло, пустая строка) в счёт не идёт: он сделал бы высоту `NaN`, а
 * с ней пропала бы вся картинка.
 */
function schemeTopMm(project, schemeId) {
  if (!project || !schemeId) return 0;
  let perScheme = SCHEME_TOP_CACHE.get(project);
  if (!perScheme) {
    perScheme = new Map();
    SCHEME_TOP_CACHE.set(project, perScheme);
  }
  if (perScheme.has(schemeId)) return perScheme.get(schemeId);
  let top = 0;
  const raise = (value) => {
    const mm = Number(value);
    if (Number.isFinite(mm) && mm > top) top = mm;
  };
  for (const wall of wallsOnScheme(project, schemeId)) {
    for (const opening of openingsInWall(project, wall.id)) {
      raise(Number(opening.heightAboveFloorMm) + Number(opening.heightMm));
    }
  }
  for (const object of schemeObjectsOnScheme(project, schemeId)) raise(schemeObjectTopMm(object));
  for (const mark of project.marks || []) {
    if (mark.schemeId !== schemeId) continue;
    raise(markSizes(project, mark).heightAboveFloor);
  }
  perScheme.set(schemeId, top);
  return top;
}

/**
 * **Показанная высота стены — одна на объём и развёртку** (таск 228, G340).
 *
 * `{mm, known}`: `mm` — то, во что рисовать, `known` — своё это число человека
 * или наше. Заданная высота берётся как есть (переопределение комнаты старше
 * высоты схемы — `wallHeightOf`), незаданная **выводится**: умолчание
 * `WALL_HEIGHT_FALLBACK_MM`, поднятое над самым высоким на схеме, если то выше.
 *
 * **Почему вывод по схеме, а не по стене.** До этого таска вывод жил только на
 * развёртке и считался по тому, что стоит на **этой** стене, а объём рисовал
 * комнату плоским умолчанием. Выходило два числа про одну стену: полоса
 * развёртки писала «показано 3100 мм», окно объёма — «комната показана высотой
 * 2800», и объёмная комната срезала дверь, которую лист рисовал целиком
 * (`volumeWallTiles` прижимает верх проёма к потолку). Высоту задают **схеме**
 * — это этаж, и потолок у этажа один; выводить её по отдельной стене значило бы
 * показать в одной комнате два потолка: голой стене 2800, стене со шкафом 3100.
 *
 * Выведенное число **только растёт**: самое высокое на схеме не ниже самого
 * высокого на любой её стене, поэтому лист развёртки после этого таска нигде не
 * стал короче, чем был, и срезать то, что рисовалось, ему нечем.
 *
 * **Данных это не касается** (G68): в `project.json` выведенное не пишется
 * никогда, и у кого высота задана — у того ничего не изменилось.
 */
export function wallHeightShownMm(project, { schemeId, roomId } = {}) {
  const known = wallHeightOf(project, { schemeId, roomId });
  if (known > 0) return { mm: known, known: true };
  return { mm: Math.max(WALL_HEIGHT_FALLBACK_MM, schemeTopMm(project, schemeId) + WALL_HEIGHT_AIR_MM), known: false };
}

// Снижать высоту под уже стоящим проёмом модель не даёт: промолчать значило бы
// оставить окно выше потолка, а прижать его — угадать за человека.
function checkHeightOverOpenings(project, schemeId, height) {
  if (!(height > 0)) return;
  for (const wall of wallsOnScheme(project, schemeId)) {
    // У стены со своей высотой схема ничего не решает.
    if (wallOwnHeightMm(wall) !== null) continue;
    for (const opening of openingsInWall(project, wall.id)) {
      const top = Number(opening.heightAboveFloorMm) + Number(opening.heightMm);
      if (top > height) throw modelError("openingAboveHeight", { top, height });
    }
  }
}

export function setSchemeWallHeight(project, schemeId, value) {
  const scheme = requireScheme(project, schemeId);
  const height = drawingHeightMm(value);
  if (height !== null) checkHeightOverOpenings(project, schemeId, height);
  if (height === null && !Object.prototype.hasOwnProperty.call(scheme, "wallHeightMm")) {
    return { project, scheme, changed: false };
  }
  const schemes = project.schemes.map((item) => {
    if (item.id !== schemeId) return item;
    if (height === null) {
      const { wallHeightMm, ...rest } = item;
      return rest;
    }
    return { ...item, wallHeightMm: height };
  });
  return { project: withProject(project, { schemes }), scheme: schemes.find((item) => item.id === schemeId), changed: true };
}

// ——— пол помещения (таск 209, требование G317) ———————————————————————————
//
// Слова заказчика: «сделаем на чертеже пол и возможность его убрать или
// добавить. при чем по умолчанию он есть во всех замкнутых помещениях. Для
// чего — бывают дома, когда часть помещения в одном объёме на оба этажа, а
// часть с разделением на этажи».
//
// **Ключ отрицательный и необязательный**: `hasFloor: false` пишется только
// тому помещению, у которого пол сняли, а у всех остальных ключа нет вовсе.
// Это и есть миграция (G68): объект прежней сборки открывается с полами у всех
// комнат и упаковывается байт в байт прежним, потому что писать в него нечего.
//
// **Имя не `floor`** нарочно: `floor` у схемы — это **номер этажа** (таск 149),
// и одно слово в двух смыслах в одном файле стоило бы кому-нибудь часа. Здесь
// спрашивают «есть ли пол», и ключ отвечает ровно на этот вопрос.
//
// Двусветное помещение собирается **двумя готовыми ручками**, а не третьей
// новой: у комнаты нижнего этажа задают высоту в два этажа (таск 173), а у
// помещения над ней снимают пол. Поэтому высота этажа в стопке считается по
// схеме, а не по самой высокой комнате — см. `volumeFloorTopMm`.

/** Есть ли у помещения пол. Нет ключа — есть: так открывается прежний объект. */
export function roomHasFloor(project, roomId) {
  const room = roomId ? findRoom(project, roomId) : null;
  return !room || room.hasFloor !== false;
}

/**
 * Снять или вернуть пол помещению. Возвращённый пол **удаляет ключ**, а не
 * пишет `true`: образец — `floor` у схемы и `wallHeightMm` у комнаты.
 */
export function setRoomFloor(project, roomId, on) {
  const room = findRoom(project, roomId);
  if (!room) throw modelError("roomNotFound");
  const want = on !== false;
  if (want && !Object.prototype.hasOwnProperty.call(room, "hasFloor")) {
    return { project, room, changed: false };
  }
  if (!want && room.hasFloor === false) return { project, room, changed: false };
  const rooms = project.rooms.map((item) => {
    if (item.id !== roomId) return item;
    if (want) {
      const { hasFloor, ...rest } = item;
      return rest;
    }
    return { ...item, hasFloor: false };
  });
  return { project: withProject(project, { rooms }), room: rooms.find((item) => item.id === roomId), changed: true };
}

export function setRoomWallHeight(project, roomId, value) {
  const room = findRoom(project, roomId);
  if (!room) throw modelError("roomNotFound");
  const height = drawingHeightMm(value);
  if (height === null && !Object.prototype.hasOwnProperty.call(room, "wallHeightMm")) {
    return { project, room, changed: false };
  }
  const rooms = project.rooms.map((item) => {
    if (item.id !== roomId) return item;
    if (height === null) {
      const { wallHeightMm, ...rest } = item;
      return rest;
    }
    return { ...item, wallHeightMm: height };
  });
  return { project: withProject(project, { rooms }), room: rooms.find((item) => item.id === roomId), changed: true };
}

// ——— своя высота стены (правка после сборки сценариев) ————————————————————
//
// Слова заказчика: «Хочу сделать балкон, рисую стены, потом ставлю высоту
// помещения балкона в 10 см, в итоге стена всё равно есть»; «лучше высоту
// задавать не помещениям, а конкретным стенам. и, если высота стены 0, то там
// потолка нет, только пол, если не указано иное»; «Общую высоту схемы задать ок,
// а потом уже править для каждого отрезка стены».
//
// **Почему высота помещения балкон не делала.** Стена одна на две стороны, и
// высоту ей даёт **большая** из сторон (`wallHeightMm`): у стены между кухней
// и гостиной с потолками 2700 и 3000 правда — 3000. Улица в этом счёте стоит
// высотой схемы, поэтому помещение может стену только поднять, а опустить —
// никогда. Менять это правило нельзя: у санузла с подшивным потолком 2500 тогда
// опустилась бы наружная стена.
//
// Поэтому у стены **своё** число (`wall.heightMm`), и оно главнее всех — схемы
// и помещений по обе стороны. Поле необязательное (G68): нет его — стена
// считается как считалась, и прежний объект открывается тем же.
//
// **Ноль — значение, а не пустота**: стены нет, под ней остаётся пол. Так и
// собирается французский балкон — три стены в ноль.

/** Своя высота стены: число (ноль тоже) или `null` — своей нет. */
export function wallOwnHeightMm(wall) {
  return wall && typeof wall.heightMm === "number" && wall.heightMm >= 0 ? wall.heightMm : null;
}

/**
 * Разбор своей высоты стены: пусто — `null` («как у помещения»), иначе целые
 * миллиметры не меньше нуля. Ноль — значение: «стены нет».
 */
export function wallHeightValueMm(value) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
  const mm = drawingOffsetMm(value);
  if (mm > MARK_DIMENSION_MAX) {
    throw modelError("drawingHeightTooBig", { max: MARK_DIMENSION_MAX, unit: strings.markSizes.unit });
  }
  return mm;
}

/**
 * Высота стены **без своей**: большая из сторон (помещение со своей высотой
 * или схема), а нет ни того ни другого — показанная высота схемы. Это то
 * самое правило, которым объём рисовал стены до правки, и то число, которое
 * поле высоты стены показывает подсказкой.
 */
export function wallHeightInheritedMm(project, wallId) {
  const wall = findWall(project, wallId);
  if (!wall) return 0;
  const side = (name) => wallHeightOf(project, { schemeId: wall.schemeId, roomId: wallRoomId(project, wallId, name) });
  const left = side("left");
  const right = side("right");
  return Math.max(left > 0 ? left : 0, right > 0 ? right : 0) || wallHeightShownMm(project, { schemeId: wall.schemeId }).mm;
}

/** Высота стены в объёме: своя, а нет её — по помещениям и схеме. */
export function wallHeightMm(project, wallId) {
  const own = wallOwnHeightMm(findWall(project, wallId));
  return own !== null ? own : wallHeightInheritedMm(project, wallId);
}

/**
 * Задать стене свою высоту или снять её (`""`, `null` — «как у помещения»).
 * Опустить стену под стоящий в ней проём модель не даёт — тот же довод, что у
 * высоты схемы: прижать проём значило бы угадать за человека.
 */
export function setWallHeight(project, wallId, value) {
  const wall = requireWall(project, wallId);
  const height = wallHeightValueMm(value);
  if (height === null && wallOwnHeightMm(wall) === null) return { project, wall, changed: false };
  if (height !== null && height === wallOwnHeightMm(wall)) return { project, wall, changed: false };
  if (height !== null) {
    for (const opening of openingsInWall(project, wallId)) {
      const top = Number(opening.heightAboveFloorMm) + Number(opening.heightMm);
      if (top > height) throw modelError("openingAboveHeight", { top, height });
    }
  }
  let next;
  if (height === null) {
    const { heightMm, ...rest } = wall;
    next = rest;
  } else {
    next = { ...wall, heightMm: height };
  }
  const walls = wallsOf(project).map((item) => (item.id === wallId ? next : item));
  return { project: withProject(project, { walls }), wall: next, changed: true };
}

// ——— потолок помещения: сам по стенам и по выбору ———————————————————————
//
// «Если высота стены 0, то там потолка нет, только пол, если не указано иное».
//
// **Сам** — это вывод из стен: потолок не держится там, где помещение выходит
// на улицу стеной ниже этажа. Ноль — крайний случай того же правила; балкон с
// парапетом в метр открыт небу точно так же. Стена ниже между двумя помещениями
// потолка не снимает: полустенка между кухней и гостиной — не улица.
//
// «Ниже этажа» — ниже **большего** из потолка помещения и высоты схемы. Так у
// санузла с подшивным потолком 2500 наружная стена 2800 ниже не считается, а
// балкон, которому прежде задали высоту 100 мм, открывается парапетом в метр.
//
// Спрашиваются только стены **со своей высотой**: у прочих высота — большая из
// сторон, то есть не ниже потолка помещения по построению, и прежний объект
// не теряет ни одного потолка (G68).
//
// **«Если не указано иное»** — ключ `hasCeiling` у помещения: крытая терраса на
// столбах (стены в ноль, а навес есть) или лоджия. Пишется только тогда, когда
// выбор расходится с выводом; совпал — ключ снимается, и помещение снова
// следует за стенами.

/** Шаг щупа вдоль стены: стена фасада идёт мимо нескольких помещений. */
const WALL_SKY_STEP_MM = 300;

const OUTLINE_SKY_CACHE = new WeakMap();

/**
 * Открыт ли контур небу по стенам: есть стена со своей высотой ниже этажа, с
 * одной стороны которой этот контур, а с другой — улица (ни одного контура).
 */
export function outlineOpenToSky(project, outline) {
  if (!project || !outline || !outline.schemeId) return false;
  let held = OUTLINE_SKY_CACHE.get(project);
  if (!held) {
    held = new Map();
    OUTLINE_SKY_CACHE.set(project, held);
  }
  if (held.has(outline.id)) return held.get(outline.id);
  const schemeId = outline.schemeId;
  const floor = Math.max(
    wallHeightShownMm(project, { schemeId, roomId: outline.roomId }).mm,
    wallHeightShownMm(project, { schemeId }).mm,
  );
  let open = false;
  for (const wall of wallsOnScheme(project, schemeId)) {
    const own = wallOwnHeightMm(wall);
    if (own === null || own >= floor) continue;
    const vectors = wallVectors(wall);
    if (!vectors) continue;
    const away = Number(wall.thicknessMm) / 2 + WALL_ROOM_PROBE_MM;
    const steps = Math.max(1, Math.round(vectors.len / WALL_SKY_STEP_MM));
    for (let index = 0; index < steps && !open; index += 1) {
      const along = ((index + 0.5) / steps) * vectors.len;
      const probe = (sign) =>
        planMmToFraction(project, schemeId, {
          x: Number(wall.aMm.x) + vectors.u.x * along + vectors.n.x * sign * away,
          y: Number(wall.aMm.y) + vectors.u.y * along + vectors.n.y * sign * away,
        });
      const left = probe(1);
      const right = probe(-1);
      if (!left || !right) break;
      const inLeft = pointInOutline(left, outline.points);
      if (inLeft === pointInOutline(right, outline.points)) continue;
      if (!outlineAtPoint(project, schemeId, inLeft ? right : left)) open = true;
    }
    if (open) break;
  }
  held.set(outline.id, open);
  return open;
}

/**
 * Потолок помещения по стенам, без выбора человека: нет, если хоть один его
 * контур на этой схеме (или на любой, без `schemeId`) открыт небу.
 */
export function roomCeilingAuto(project, roomId, schemeId = null) {
  if (!roomId) return true;
  return !outlinesOf(project).some(
    (outline) => outline.roomId === roomId && (!schemeId || outline.schemeId === schemeId) && outlineOpenToSky(project, outline),
  );
}

/** Есть ли у помещения потолок: выбор человека, а нет его — по стенам. */
export function roomHasCeiling(project, roomId, schemeId = null) {
  const room = roomId ? findRoom(project, roomId) : null;
  if (room && typeof room.hasCeiling === "boolean") return room.hasCeiling;
  return roomCeilingAuto(project, roomId, schemeId);
}

/** Потолок контура в объёме: выбор помещения, а нет его — по стенам этого контура. */
export function outlineHasCeiling(project, outline) {
  const room = outline && outline.roomId ? findRoom(project, outline.roomId) : null;
  if (room && typeof room.hasCeiling === "boolean") return room.hasCeiling;
  return !outlineOpenToSky(project, outline);
}

/** Выбрал ли человек потолок помещению сам (ключ есть) или тот следует за стенами. */
export function roomCeilingChosen(project, roomId) {
  const room = roomId ? findRoom(project, roomId) : null;
  return Boolean(room && typeof room.hasCeiling === "boolean");
}

/**
 * Поставить или снять потолок. Выбор, совпавший с выводом по стенам
 * (`roomCeilingAuto` на этой схеме), **удаляет ключ**: помещение снова следует
 * за стенами, и объект прежней сборки упаковывается байт в байт.
 */
export function setRoomCeiling(project, roomId, on, schemeId = null) {
  const room = findRoom(project, roomId);
  if (!room) throw modelError("roomNotFound");
  const want = on !== false;
  const auto = roomCeilingAuto(project, roomId, schemeId);
  const has = typeof room.hasCeiling === "boolean";
  if (want === auto ? !has : has && room.hasCeiling === want) return { project, room, changed: false };
  const rooms = project.rooms.map((item) => {
    if (item.id !== roomId) return item;
    const { hasCeiling, ...rest } = item;
    return want === auto ? rest : { ...rest, hasCeiling: want };
  });
  return { project: withProject(project, { rooms }), room: rooms.find((item) => item.id === roomId), changed: true };
}

// ——— скаты: наклонный потолок мансарды (ADR 043, правка 2026-11-21) —————————
//
// Слова заказчика: «делать второй вариант однозначно» (свойством помещения, а
// не вещью-клином); ввод — «участок и две высоты».
//
// **Где лежит.** У контура помещения — там, где помещение встречается со
// схемой: `outline.slopes = [{pointsMm, edge, lowMm, highMm}]`. У самого
// помещения (`room`) скату не место: помещение одно на все схемы, а участок
// потолка начерчен на одной, и ссылку на схему пришлось бы называть в таблице
// номеров (`ID_OWNERS`) вложенной ссылкой. Контур уже несёт и схему, и
// помещение, уходит вместе с ними при удалении и сливается одной сущностью.
//
// **Ключ необязательный** (G68): нет его — потолок плоский, и объект прежней
// сборки собирается грань в грань прежним и упаковывается байт в байт.
// Последний снятый скат удаляет ключ.
//
// **Координаты — целые миллиметры чертежа** (ADR 008), как у стен: участок
// обводят по углам стен, и калибровка плана его не двигает. Высоты — от пола.
//
// **Одна дверь высоты** — `ceilingHeightAt`: её спрашивают «Объём», развёртка
// и посадка метки. Счёт плоскости — `slopes.js`, второго нет.

/** Меньше этой площади участок ската — не участок, а промах руки, мм². */
const SLOPE_PLOT_MIN_MM2 = 10000;

function slopeValue(input) {
  const source = input && typeof input === "object" ? input : {};
  if (!Array.isArray(source.pointsMm) || source.pointsMm.length < 3) throw modelError("slopeShort");
  const pointsMm = source.pointsMm.map(drawingPointMm);
  const edge = Number(source.edge);
  if (!Number.isInteger(edge) || edge < 0 || edge >= pointsMm.length) throw modelError("slopeEdgeUnknown");
  const height = (value) => {
    const mm = drawingOffsetMm(value);
    if (mm > MARK_DIMENSION_MAX) {
      throw modelError("drawingHeightTooBig", { max: MARK_DIMENSION_MAX, unit: strings.markSizes.unit });
    }
    return mm;
  };
  const slope = { pointsMm, edge, lowMm: height(source.lowMm), highMm: height(source.highMm) };
  if (!(slopeArea(pointsMm) >= SLOPE_PLOT_MIN_MM2) || !slopePlane(slope)) throw modelError("slopeDegenerate");
  if (!slopeContourSimple(pointsMm)) throw modelError("slopeContourInvalid");
  return slope;
}

function slopeReadable(item) {
  if (!item || typeof item !== "object" || !Array.isArray(item.pointsMm) || item.pointsMm.length < 3) return false;
  if (!item.pointsMm.every((point) => point && Number.isFinite(Number(point.x)) && Number.isFinite(Number(point.y)))) return false;
  return slopePlane(item) !== null;
}

/**
 * Скаты контура помещения: список `{pointsMm, edge, lowMm, highMm}`. Нет ключа
 * — пустой список. Запись, которую не прочесть (файл мог править не этот код),
 * пропускается: счёту она не мешает, а в объекте остаётся как лежала.
 */
export function outlineSlopes(outline) {
  const list = outline && Array.isArray(outline.slopes) ? outline.slopes : [];
  return list.filter(slopeReadable);
}

/** Есть ли на схеме хоть один скат: сцена без них идёт прежней дорогой. */
export function schemeHasSlopes(project, schemeId) {
  return slopeSchemeOutlines(project, schemeId).sloped;
}

function outlineSlopesWith(project, outlineId, change) {
  const outline = findOutline(project, outlineId);
  if (!outline) throw modelError("outlineNotFound");
  const next = change(Array.isArray(outline.slopes) ? [...outline.slopes] : []);
  const outlines = outlinesOf(project).map((item) => {
    if (item.id !== outlineId) return item;
    const { slopes, ...rest } = item;
    return next.length > 0 ? { ...rest, slopes: next } : rest;
  });
  return { project: withProject(project, { outlines }), outline: outlines.find((item) => item.id === outlineId) };
}

/** Добавить скат контуру помещения. Отдаёт и его номер в списке. */
export function addOutlineSlope(project, outlineId, input) {
  const slope = slopeValue(input);
  let index = 0;
  const result = outlineSlopesWith(project, outlineId, (list) => {
    index = list.length;
    return [...list, slope];
  });
  return { ...result, slope, index, changed: true };
}

/** Поправить скат: участок, кромку, высоты — что названо в `patch`. */
export function updateOutlineSlope(project, outlineId, index, patch) {
  const outline = findOutline(project, outlineId);
  if (!outline) throw modelError("outlineNotFound");
  const was = Array.isArray(outline.slopes) ? outline.slopes[index] : null;
  if (!was) throw modelError("slopeNotFound");
  const slope = slopeValue({ ...was, ...pick(patch, ["pointsMm", "edge", "lowMm", "highMm"]) });
  if (JSON.stringify(slope) === JSON.stringify(was)) return { project, outline, slope: was, index, changed: false };
  const result = outlineSlopesWith(project, outlineId, (list) => list.map((item, at) => (at === index ? slope : item)));
  return { ...result, slope, index, changed: true };
}

/** Снять скат. Последний снятый удаляет ключ `slopes` у контура. */
export function deleteOutlineSlope(project, outlineId, index) {
  const outline = findOutline(project, outlineId);
  if (!outline) throw modelError("outlineNotFound");
  if (!Array.isArray(outline.slopes) || !outline.slopes[index]) throw modelError("slopeNotFound");
  const result = outlineSlopesWith(project, outlineId, (list) => list.filter((item, at) => at !== index));
  return { ...result, changed: true };
}

const SLOPE_SCHEME_CACHE = new WeakMap();
/** Кусок стороны стены без помещения короче этого отходит соседнему, мм. */
const WALL_SLOPE_GAP_MM = 600;

// Контуры схемы в миллиметрах, от большего к меньшему, со скатами и плоской
// высотой. Считается раз на объект: объект неизменяем, правка даёт новый.
// Схема без скатов отвечает пустым списком — её никто дальше не спрашивает.
function slopeSchemeOutlines(project, schemeId) {
  if (!project || !schemeId) return { sloped: false, list: [] };
  let held = SLOPE_SCHEME_CACHE.get(project);
  if (!held) {
    held = new Map();
    SLOPE_SCHEME_CACHE.set(project, held);
  }
  if (held.has(schemeId)) return held.get(schemeId);
  const list = [];
  let sloped = false;
  if (outlinesOf(project).some((outline) => outline.schemeId === schemeId && outlineSlopes(outline).length > 0)) {
    for (const outline of outlinesInOrder(project, schemeId)) {
      const pointsMm = [];
      for (const point of outline.points || []) {
        const mm = planFractionToMm(project, schemeId, point);
        if (!mm) break;
        pointsMm.push(mm);
      }
      if (pointsMm.length < 3 || pointsMm.length !== (outline.points || []).length) continue;
      const slopes = outlineSlopes(outline);
      if (slopes.length > 0) sloped = true;
      list.push({ outline, pointsMm, slopes, flatMm: wallHeightShownMm(project, { schemeId, roomId: outline.roomId }).mm });
    }
  }
  const answer = { sloped, list };
  held.set(schemeId, answer);
  return answer;
}

function slopeOutlineAt(held, pointMm) {
  let found = null;
  for (const item of held.list) if (pointInOutline(pointMm, item.pointsMm)) found = item;
  return found;
}

/**
 * **Высота потолка в точке чертежа** — одна дверь на «Объём», развёртку и
 * посадку метки: под скатом — его плоскость (под несколькими — наименьшая),
 * иначе высота помещения, а вне помещений — высота схемы.
 */
export function ceilingHeightAt(project, schemeId, pointMm) {
  const held = slopeSchemeOutlines(project, schemeId);
  if (held.sloped && pointMm) {
    const item = slopeOutlineAt(held, pointMm);
    if (item) return slopesHeightAt(item.slopes, pointMm, item.flatMm);
  }
  const fraction = pointMm ? planMmToFraction(project, schemeId, pointMm) : null;
  const outline = fraction ? outlineAtPoint(project, schemeId, fraction) : null;
  return wallHeightShownMm(project, { schemeId, roomId: outline ? outline.roomId : null }).mm;
}

/** Скат над точкой чертежа: `{outline, index, slope}` или `null`. */
export function slopeAtPoint(project, schemeId, pointMm) {
  const held = slopeSchemeOutlines(project, schemeId);
  if (!held.sloped || !pointMm) return null;
  const item = slopeOutlineAt(held, pointMm);
  if (!item) return null;
  const at = slopeIndexAt(item.slopes, pointMm);
  if (at < 0) return null;
  const slope = item.slopes[at];
  return { outline: item.outline, index: (item.outline.slopes || []).indexOf(slope), slope };
}

/**
 * **Профиль верха стены** под скатами: `[{fromMm, toMm, fromZ, toZ}]` вдоль
 * стены от конца `a`, или `null` — скатов у стены нет и она ровная, высотой
 * `wallHeightMm`, как всегда.
 *
 * Правило — продолжение правила плоских потолков («высоту стене даёт большая
 * из сторон»): в каждой точке берётся больший из потолков двух сторон. Скат
 * говорит только там, где он над гранью стены; сторона без помещения (улица)
 * молчит, и наружная стена под скатом опускается вместе с ним. Где не говорит
 * ни одна сторона — прежняя высота стены. Своя высота стены (`wall.heightMm`)
 * главнее и здесь: такая стена ровная.
 */
export function wallTopProfile(project, wallId) {
  const wall = findWall(project, wallId);
  if (!wall || wallOwnHeightMm(wall) !== null) return null;
  const held = slopeSchemeOutlines(project, wall.schemeId);
  if (!held.sloped) return null;
  const vectors = wallVectors(wall);
  if (!vectors) return null;
  const { len } = vectors;
  const left = wallSideCeiling(wall, vectors, held, 1);
  const right = wallSideCeiling(wall, vectors, held, -1);
  if (!left.spoke && !right.spoke) return null;
  const top = slopeProfileMax(left.parts, right.parts);
  const rest = wallHeightInheritedMm(project, wallId);
  const out = [];
  let cursor = 0;
  for (const part of top) {
    if (part.fromMm - cursor > 0.5) out.push({ fromMm: cursor, toMm: part.fromMm, fromZ: rest, toZ: rest });
    out.push(part);
    cursor = part.toMm;
  }
  if (len - cursor > 0.5) out.push({ fromMm: cursor, toMm: len, fromZ: rest, toZ: rest });
  return slopeProfileTidy(out);
}

/**
 * **Потолок вдоль одной стороны стены** — то, что видит человек в комнате и
 * что рисует развёртка этой стороны: `[{fromMm, toMm, fromZ, toZ}]` от конца
 * `a`, или `null` — скатов над этой стороной нет. Куски без помещения в ответ
 * не входят; плоская часть помещения со скатами идёт своей высотой.
 */
export function wallSideProfile(project, wallId, side) {
  const wall = findWall(project, wallId);
  if (!wall) return null;
  const held = slopeSchemeOutlines(project, wall.schemeId);
  if (!held.sloped) return null;
  const vectors = wallVectors(wall);
  if (!vectors) return null;
  const answer = wallSideCeiling(wall, vectors, held, side === "right" ? -1 : 1);
  return answer.spoke ? answer.parts : null;
}

// Потолок над гранью стены со стороны `sign`: под скатом — его профиль,
// вне ската — плоская высота найденного помещения. Только улица молчит.
function wallSideCeiling(wall, vectors, held, sign) {
  wall = wallBodyGeometry(wall);
  const { u, n, len } = vectors;
  const half = Number(wall.thicknessMm) / 2;
  const at = (along, across) => ({
    x: Number(wall.aMm.x) + u.x * along + n.x * across,
    y: Number(wall.aMm.y) + u.y * along + n.y * across,
  });
  let spoke = false;
  const probe = (half + WALL_ROOM_PROBE_MM) * sign;
  const start = at(0, probe);
  {
    const cuts = [0, len];
    for (const item of held.list) {
      for (let index = 0; index < item.pointsMm.length; index += 1) {
        const p = item.pointsMm[index];
        const q = item.pointsMm[(index + 1) % item.pointsMm.length];
        const ex = q.x - p.x;
        const ey = q.y - p.y;
        const cross = u.x * ey - u.y * ex;
        if (Math.abs(cross) < 1e-9) continue;
        const t = ((p.x - start.x) * ey - (p.y - start.y) * ex) / cross;
        const s = ((p.x - start.x) * u.y - (p.y - start.y) * u.x) / cross;
        if (s >= 0 && s <= 1 && t > 1 && t < len - 1) cuts.push(t);
      }
    }
    cuts.sort((first, second) => first - second);
    const spans = [];
    for (let index = 0; index + 1 < cuts.length; index += 1) {
      const from = cuts[index];
      const to = cuts[index + 1];
      if (!(to - from > 0.5)) continue;
      spans.push({ from, to, item: slopeOutlineAt(held, at((from + to) / 2, probe)) });
    }
    // Короткий кусок без помещения — угол за соседней стеной или промах обводки
    // мимо оси: он отходит соседу, иначе у угла стена встала бы зубцом.
    spans.forEach((span, index) => {
      if (span.item || span.to - span.from >= WALL_SLOPE_GAP_MM) return;
      const before = index > 0 ? spans[index - 1].item : null;
      const after = index + 1 < spans.length ? spans[index + 1].item : null;
      span.near = before || after;
    });
    const parts = [];
    for (const span of spans) {
      const { from, to } = span;
      const item = span.item || span.near;
      if (!item) continue;
      if (item.slopes.length === 0) {
        parts.push({ fromMm: from, toMm: to, fromZ: item.flatMm, toZ: item.flatMm });
        continue;
      }
      // Минус единица отличает плоскую часть от ската. Она тоже держит
      // общую стену: скат напротив не должен срезать её ниже этого потолка.
      for (const part of slopeProfile(item.slopes, at(from, half * sign), at(to, half * sign), -1)) {
        const flat = part.fromZ < 0 || part.toZ < 0;
        if (!flat) spoke = true;
        parts.push({
          fromMm: from + part.fromMm,
          toMm: from + part.toMm,
          fromZ: flat ? item.flatMm : part.fromZ,
          toZ: flat ? item.flatMm : part.toZ,
        });
      }
    }
    return { parts: slopeProfileTidy(parts), spoke };
  }
}

// ——— покраска стен, пола и потолка (правка без автопилота, 2026-10-25) ————————
//
// Слова заказчика: «Сделай функцию покраски пола стен, и потолка, при чем
// каждый отрезок стены отдельно. Пол и потолок один цвет на помещение, включая
// их проёмы». На вопросы сборки он ответил: красить «полями в „Чертеже“ и
// „Помещениях“», а отрезок между двумя помещениями — «каждую сторону своим
// цветом».
//
// **Краска — свойство объекта, а не вид**: она уезжает с файлом к напарнику, и
// правка идёт через историю, как высота стены. Рисует её только «Объём»: план,
// развёртка и выгрузки — чертёж, и цветом стен они не говорят.
//
// **Ключи необязательные** (G68): `wall.paint = {left, right}` и
// `room.paint = {floor, ceiling}`, значение — `#RRGGBB` в верхнем регистре.
// Сброшенная краска удаляет свой ключ, опустевший `paint` удаляет сам себя
// (образец — `project.site`). Объект прежней сборки открывается некрашеным и
// упаковывается байт в байт прежним: писать в него нечего.
//
// **Сторона стены** — `left`/`right` от её направления, теми же словами, что у
// развёртки и стороны открывания двери (`wallVectors`). Что за стороной, модель
// не хранит, а выводит по контурам (`wallRoomId`), поэтому краска держится
// стороны, а не помещения: обвели комнату заново — стена осталась крашеной.
// Деление стены (`splitWall`) отдаёт краску обоим кускам: они и были одной
// стороной одного цвета.
//
// **Пол — вместе со своими проёмами**: полоса пола под стеной поделена по
// сторонам и берёт помещение своей стороны (`volumeScene`), поэтому порог в
// проёме наполовину пол одной комнаты, наполовину другой — ровно там, где в
// жизни стык покрытий под полотном двери. Откосы проёма поделены так же и берут
// краску стороны своей стены.

/** Стороны стены, которые красятся порознь. */
export const WALL_PAINT_SIDES = ["left", "right"];
/** Что красится у помещения: один цвет на все его контуры. */
export const ROOM_PAINT_PARTS = ["floor", "ceiling"];

/**
 * Палитра окна краски: стены и потолки, затем полы. Палитра плана
 * (`ROOM_PALETTE`) для этого не годится — она подобрана, чтобы десяток контуров
 * различался на белом листе, а стены красят светлым и тёплым. Число то же,
 * двадцать четыре, — сетка окна рассчитана на шесть столбцов.
 */
export const PAINT_PALETTE = [
  "#FFFFFF",
  "#F4F1EA",
  "#EFE6D2",
  "#E3D5BC",
  "#CFC1A8",
  "#BDB5A6",
  "#DADAD6",
  "#A7A9A8",
  "#5E6264",
  "#3A3D40",
  "#B9C4AE",
  "#8A9268",
  "#BFD8CF",
  "#BCD0DE",
  "#7D93A6",
  "#2F4A63",
  "#C9775A",
  "#DDB7AE",
  "#D9B45A",
  "#9E9E99",
  "#D8B98C",
  "#B08556",
  "#7A5236",
  "#4A3226",
];

function paintHex(value) {
  const color = typeof value === "string" ? value.trim() : "";
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : null;
}

/**
 * Разбор краски: пусто — `null` («снять»), иначе `#RRGGBB` в верхнем регистре.
 * Мусор — отказ словами: угадывать цвет за человека нельзя.
 */
export function paintColorValue(value) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
  const color = paintHex(value);
  if (!color) throw modelError("paintColorInvalid");
  return color;
}

function paintRead(item, key) {
  const paint = item && item.paint && typeof item.paint === "object" ? item.paint : null;
  return paint ? paintHex(paint[key]) : null;
}

// Краска одной части с остальными как были; опустевший `paint` уходит целиком.
function paintWith(item, key, color) {
  const paint = { ...(item.paint && typeof item.paint === "object" ? item.paint : {}) };
  if (color === null) delete paint[key];
  else paint[key] = color;
  const { paint: was, ...rest } = item;
  return Object.keys(paint).length > 0 ? { ...rest, paint } : rest;
}

/** Краска стороны стены (`left`/`right`): `#RRGGBB` или `null` — некрашеная. */
export function wallPaintOf(wall, side) {
  return paintRead(wall, side);
}

/** Краска пола или потолка помещения (`floor`/`ceiling`), или `null`. */
export function roomPaintOf(room, part) {
  return paintRead(room, part);
}

/** Покрасить сторону стены или снять краску (`null`, `""`). */
export function setWallPaint(project, wallId, side, value) {
  const wall = requireWall(project, wallId);
  if (!WALL_PAINT_SIDES.includes(side)) throw modelError("paintPartInvalid");
  const color = paintColorValue(value);
  if (color === wallPaintOf(wall, side)) return { project, wall, changed: false };
  const next = paintWith(wall, side, color);
  const walls = wallsOf(project).map((item) => (item.id === wallId ? next : item));
  return { project: withProject(project, { walls }), wall: next, changed: true };
}

/**
 * **Стеклянная стена** (правка 2026-10-27): «Стены тоже добавь возможность
 * сделать стеклянными, например в меню цвета». Стекло — свойство всей стены, а
 * не стороны: у стекла сторон нет. Ключ необязательный: `wall.glass = true`
 * лежит только у стеклянной, снятое удаляет ключ (G68 — прежний объект не
 * меняется). Краска сторон при этом остаётся в объекте и вернётся, когда
 * стекло снимут.
 */
export function wallGlassOf(wall) {
  return Boolean(wall && wall.glass === true);
}

export function setWallGlass(project, wallId, on) {
  const wall = requireWall(project, wallId);
  const glass = on === true;
  if (glass === wallGlassOf(wall)) return { project, wall, changed: false };
  const next = { ...wall };
  if (glass) next.glass = true;
  else delete next.glass;
  const walls = wallsOf(project).map((item) => (item.id === wallId ? next : item));
  return { project: withProject(project, { walls }), wall: next, changed: true };
}

/** Покрасить пол или потолок помещения или снять краску (`null`, `""`). */
export function setRoomPaint(project, roomId, part, value) {
  const room = findRoom(project, roomId);
  if (!room) throw modelError("roomNotFound");
  if (!ROOM_PAINT_PARTS.includes(part)) throw modelError("paintPartInvalid");
  const color = paintColorValue(value);
  if (color === roomPaintOf(room, part)) return { project, room, changed: false };
  const next = paintWith(room, part, color);
  const rooms = project.rooms.map((item) => (item.id === roomId ? next : item));
  return { project: withProject(project, { rooms }), room: next, changed: true };
}

/**
 * Стороны стен, обращённые в помещение, на всех схемах, где оно обведено:
 * `[{wallId, side}]`. Правило «чья сторона» не своё, а развёртки
 * (`roomWallSides`: щуп середины стороны, `wallSideOutline`), — те же стены,
 * что лист «развёртки помещения». Стена фасада, идущая мимо трёх комнат,
 * достаётся той, что у её середины; разводят их делением (`splitWall`).
 */
export function roomPaintSides(project, roomId) {
  if (!roomId) return [];
  const sides = [];
  for (const scheme of project.schemes || []) {
    if (!outlinesOf(project).some((outline) => outline.roomId === roomId && outline.schemeId === scheme.id)) continue;
    sides.push(...roomWallSides(project, scheme.id, roomId));
  }
  return sides;
}

/**
 * Все стены помещения одним цветом (или снять краску со всех): каждая сторона,
 * обращённая в него (`roomPaintSides`), получает свою краску — та же запись,
 * что у одной стороны, только разом. `{project, changed, count}`.
 */
export function setRoomWallsPaint(project, roomId, value) {
  if (!findRoom(project, roomId)) throw modelError("roomNotFound");
  const color = paintColorValue(value);
  const sides = roomPaintSides(project, roomId);
  let next = project;
  let changed = false;
  for (const { wallId, side } of sides) {
    const result = setWallPaint(next, wallId, side, color);
    if (!result.changed) continue;
    next = result.project;
    changed = true;
  }
  return { project: next, changed, count: sides.length };
}

/**
 * Краска стен помещения одним ответом: `{color, mixed, count}`. `color` — общий
 * цвет всех сторон (`null` — все некрашеные), `mixed` — стороны крашены
 * по-разному. Так окно помещения показывает одну кнопку на все стены.
 */
export function roomWallsPaint(project, roomId) {
  const sides = roomPaintSides(project, roomId);
  const colors = new Set(sides.map(({ wallId, side }) => wallPaintOf(findWall(project, wallId), side)));
  if (colors.size > 1) return { color: null, mixed: true, count: sides.length };
  const [color = null] = colors;
  return { color, mixed: false, count: sides.length };
}

// ——— разделить стену (правка после сборки сценариев) ——————————————————————
//
// «Править для каждого отрезка стены». Стена — один отрезок (ADR 008), и
// фасад, начерченный одним росчерком, остаётся одной стеной, сколько бы
// помещений вдоль него ни шло. На объекте заказчика стена в 17 700 мм идёт мимо
// холла в два света на 3200 мм из них — и поднималась в два этажа целиком,
// потому что высоту стене дают по её середине. Разделить её — и у каждого куска
// свои стороны и своя высота.
//
// Первый кусок **сохраняет `id`**: на нём остаются выделение, открытая
// развёртка и всё, что лежит до точки деления. Проёмы и метки уходят в тот
// кусок, где лежат (метка-отрезок — по своей середине), с отступом от его
// начала. Резать проём модель не даёт: две половинки окна — это не окно.

/** Ближе этого к концу стену не делят: кусок короче — не стена, а шов. */
export const WALL_SPLIT_MIN_MM = 50;

/** Шаг щупа вдоль стены, которым ищется смена помещения у её стороны. */
const WALL_STOP_STEP_MM = 50;
/**
 * Граница помещения ближе этого к примыканию стены — то же место: контур
 * обводят по грани перегородки, то есть в полутолщине от её оси, плюс рука.
 */
const WALL_STOP_JOIN_MM = 250;

/**
 * Где делить удобно: места вдоль стены, где к ней примыкают или её пересекают
 * другие стены схемы (их оси), и места, где у какой-то её стороны **меняется
 * помещение**, — отступы от конца `a`, по возрастанию. По ним притягивается
 * точка деления.
 *
 * Смена помещения нужна не меньше примыканий: на объекте заказчика холл в два
 * света переходит в гостиную без перегородки, и примыкания на этой границе нет
 * — а высота стены у холла и у гостиной разная. Граница ищется щупом стороны
 * (тот же отход, что у `wallRoomId`) и уточняется делением пополам до
 * миллиметров, а ставится с шагом в 10 мм — так её и подписывают.
 */
export function wallSplitStops(project, wallId) {
  const wall = findWall(project, wallId);
  const vectors = wallVectors(wall);
  if (!vectors) return [];
  const stops = [];
  // У самого конца помещение меняется всегда — там угол, и контур кончается у
  // грани соседней стены. Такая граница делить не помогает.
  const add = (at) => {
    if (at < WALL_STOP_JOIN_MM || at > vectors.len - WALL_STOP_JOIN_MM) return;
    if (!stops.some((item) => Math.abs(item - at) < 15)) stops.push(at);
  };
  const away = Number(wall.thicknessMm) / 2 + WALL_ROOM_PROBE_MM;
  for (const sign of [1, -1]) {
    const roomOf = (along) => {
      const point = planMmToFraction(project, wall.schemeId, {
        x: Number(wall.aMm.x) + vectors.u.x * along + vectors.n.x * sign * away,
        y: Number(wall.aMm.y) + vectors.u.y * along + vectors.n.y * sign * away,
      });
      const outline = point ? outlineAtPoint(project, wall.schemeId, point) : null;
      return outline ? outline.id : null;
    };
    const steps = Math.max(1, Math.ceil(vectors.len / WALL_STOP_STEP_MM));
    let was = roomOf(0);
    for (let index = 1; index <= steps; index += 1) {
      const along = Math.min(vectors.len, index * WALL_STOP_STEP_MM);
      const now = roomOf(along);
      if (now !== was) {
        let low = along - WALL_STOP_STEP_MM;
        let high = along;
        for (let step = 0; step < 6; step += 1) {
          const middle = (low + high) / 2;
          if (roomOf(middle) === was) low = middle;
          else high = middle;
        }
        add(Math.round((low + high) / 2 / 10) * 10);
      }
      was = now;
    }
  }
  const joins = [];
  for (const other of wallsOnScheme(project, wall.schemeId)) {
    if (other.id === wall.id) continue;
    const them = wallVectors(other);
    if (!them) continue;
    const cross = vectors.u.x * them.u.y - vectors.u.y * them.u.x;
    if (Math.abs(cross) < 0.2) continue;
    const dx = Number(other.aMm.x) - Number(wall.aMm.x);
    const dy = Number(other.aMm.y) - Number(wall.aMm.y);
    // Пересечение осей: `t` — вдоль этой стены, `s` — вдоль той.
    const t = (dx * them.u.y - dy * them.u.x) / cross;
    const s = (dx * vectors.u.y - dy * vectors.u.x) / cross;
    // Та стена кончается у грани этой, а не у её оси: запас — полтолщины.
    const reach = Number(wall.thicknessMm) / 2 + 1;
    if (s < -reach || s > them.len + reach) continue;
    // Примыкание точнее границы контура (контур обводят рукой): оно вытесняет
    // соседнюю границу помещения, а не встаёт рядом с ней.
    const at = Math.round(t);
    if (at < WALL_SPLIT_MIN_MM || at > vectors.len - WALL_SPLIT_MIN_MM) continue;
    joins.push(at);
  }
  const kept = stops.filter((item) => !joins.some((at) => Math.abs(item - at) < WALL_STOP_JOIN_MM));
  return [...new Set([...kept, ...joins])].sort((a, b) => a - b);
}

// Та же ось, по которой mountingHostPoint читает монтаж и старое поле xMm.
function wallMountAlong(mounting) {
  return mounting.position?.alongMm ?? mounting.position?.xMm ?? 0;
}

/** Разделить стену в `atMm` от конца `a`: `{project, first, second}`. */
export function splitWall(project, wallId, atMm) {
  const wall = requireWall(project, wallId);
  const vectors = wallVectors(wall);
  const length = wallLengthMm(wall);
  const at = Math.round(Number(atMm));
  if (!vectors || !Number.isFinite(at) || at < WALL_SPLIT_MIN_MM || at > length - WALL_SPLIT_MIN_MM) {
    throw modelError("wallSplitEnd", { min: WALL_SPLIT_MIN_MM });
  }
  const openings = openingsInWall(project, wallId);
  for (const opening of openings) {
    const from = Number(opening.atMm);
    if (at > from && at < from + Number(opening.widthMm)) throw modelError("wallSplitOpening");
  }
  const point = {
    x: Math.round(Number(wall.aMm.x) + vectors.u.x * at) || 0,
    y: Math.round(Number(wall.aMm.y) + vectors.u.y * at) || 0,
  };
  const first = { ...wall, bMm: point };
  const mint = idMint(project);
  const second = { ...wall, id: mint.next("walls"), aMm: point };
  const firstLength = wallLengthMm(first);
  const secondLength = wallLengthMm(second);
  // Отступы — от начала своего куска; округление точки деления сдвигает длины
  // на миллиметр, и проём у самого шва прижимается внутрь, а не вылезает.
  const fit = (from, width, room) => Math.max(0, Math.min(from, room - width));
  const moved = new Map();
  for (const opening of openings) {
    const from = Number(opening.atMm);
    const width = Number(opening.widthMm);
    moved.set(
      opening.id,
      from >= at
        ? { ...opening, wallId: second.id, atMm: fit(from - at, width, secondLength) }
        : { ...opening, atMm: fit(from, width, firstLength) },
    );
  }
  // Точка на шве начинает второй участок, как у проёмов. Явная установка
  // и старая привязка могут сосуществовать, переносим их независимо.
  const onSecond = (entity) => {
    const mounting = entity?.mounting;
    return mounting?.host?.kind === "wall" && mounting.host.id === wallId && wallMountAlong(mounting) >= at;
  };
  const moveMount = (entity) => {
    if (!onSecond(entity)) return entity;
    const { mounting } = entity;
    const along = wallMountAlong(mounting);
    const local = along <= length ? Math.min(along - at, secondLength) : along - at;
    const field = mounting.position.alongMm == null ? "xMm" : "alongMm";
    return { ...entity, mounting: { ...mounting, host: { ...mounting.host, id: second.id },
      position: { ...mounting.position, [field]: local } } };
  };
  const marks = project.marks.map((original) => {
    const mark = moveMount(original);
    const binding = markWall(mark);
    if (!binding || binding.wallId !== wallId) return mark;
    const middle = binding.toMm === null ? binding.atMm : (binding.atMm + binding.toMm) / 2;
    if (middle < at) {
      if (binding.toMm === null || binding.toMm <= firstLength) return mark;
      return { ...mark, wallToMm: firstLength };
    }
    const next = { ...mark, wallId: second.id, wallAtMm: Math.max(0, Math.min(secondLength, binding.atMm - at)) };
    if (binding.toMm !== null) next.wallToMm = Math.max(0, Math.min(secondLength, binding.toMm - at));
    return next;
  });
  const walls = [];
  for (const item of wallsOf(project)) {
    if (item.id !== wallId) {
      walls.push(item);
      continue;
    }
    walls.push(first, second);
  }
  const allOpenings = openingsOf(project).map((opening) => moved.get(opening.id) || opening);
  const patch = { walls, openings: allOpenings, marks, counters: mint.counters };
  if (schemeObjectsOf(project).some(onSecond)) patch.schemeObjects = project.schemeObjects.map(moveMount);
  // Ввод «от поверхности» отсчитывается от начала той же стены, в том числе
  // у метки, тело которой задаёт вещь. Вводы от корпуса и пола не меняются.
  if (project.mountingConnections?.length) {
    patch.mountingConnections = project.mountingConnections.map((entry) => {
      if (entry.reference !== "host" || !Number.isFinite(entry.position?.xMm)) return entry;
      const mark = entry.markId && findMark(project, entry.markId);
      const owner = mark ? markPlace(project, mark).object || mark : findSchemeObject(project, entry.objectId);
      if (!onSecond(owner)) return entry;
      return { ...entry, position: { ...entry.position, xMm: entry.position.xMm - at } };
    });
  }
  return {
    project: withProject(project, patch),
    first,
    second,
  };
}

// ——— чертёж: метка на стене ————————————————————————————————————————————
//
// Для развёртки стены надо знать, **какие метки на этой стене и на какой
// высоте**. Высота у метки уже есть (G118), привязки к стене не было.
//
// Привязка **необязательна** и пустой бывает чаще, чем заполненной: потолочный
// светильник посреди комнаты стены не имеет и иметь не должен. В этом таске
// только поле и его чтение с записью; проставлять её автоматически при
// постановке метки — таск 127.
//
// Чего здесь сознательно нет: **стороны стены**. Для развёртки она нужна, но
// выводится из места метки в ту же минуту, когда привязка проставляется
// автоматикой, — то есть в таске 127, где привязка и записывается. Сторону
// открывания двери, наоборот, не вывести никогда, поэтому она заведена сразу.

/**
 * Метка без привязки к стене — **все** её поля убраны, включая признак ручной
 * привязки. Поля именно убираются, а не обнуляются: метка без привязки и метка
 * со снятой привязкой обязаны читаться одинаково, иначе упаковка дописала бы
 * старой метке то, чего в ней не было (G68).
 *
 * Одна дверь на всё приложение: из какого набора полей состоит привязка, знает
 * только это место — и слияние (`merge`), которое выбрасывает привязку к
 * исчезнувшей стене, спрашивает здесь же.
 */
export function markWithoutWall(mark) {
  const { wallId, wallAtMm, wallToMm, wallManual, ...rest } = mark;
  return rest;
}

/**
 * Привязка метки к стене — `{wallId, atMm}` или `null`. Читать поля самому
 * нельзя: у метки прежней разметки их нет вовсе, и отсутствие обязано
 * приходить тем же `null`, что и снятая привязка.
 */
export function markWall(mark) {
  if (!mark || typeof mark.wallId !== "string" || !mark.wallId) return null;
  return {
    wallId: mark.wallId,
    atMm: typeof mark.wallAtMm === "number" ? mark.wallAtMm : 0,
    // **Линия привязывается отрезком, а не точкой** (дыра, найденная таском
    // 128): лента вдоль стены — обычное дело у этого заказчика, и одним
    // отступом её не назвать. `toMm` есть только у линии; у точки он `null`, и
    // у метки прежней разметки поля нет вовсе.
    toMm: typeof mark.wallToMm === "number" ? mark.wallToMm : null,
  };
}

// ——— сторона открывания шторы (правка после сборки сценариев) ——————————————
//
// Слова заказчика: «как у дверей есть опция Стеклянная, так и у штор добавить
// опцию Сторона открывания. Вправо, влево или от центра в стороны». Стороны —
// **глазами из комнаты**, лицом к шторе: так их называет человек у окна, а не
// чертёж, у которого стена бывает начерчена в любую сторону.
//
// Поле у метки необязательное (`mark.curtainSide`). Нет его — штора
// открывается, как открывалась до правки: ткань собирается к началу стены (у
// линии — к началу пути). Какая это сторона глазами из комнаты, выводит
// `markCurtainLegacySide`, и окно показывает её выбранной: старый объект
// выглядит как был (G68), а человек видит, куда штора открывается сейчас.

/** Стороны открывания шторы: влево, вправо, от центра в стороны. */
export const MARK_CURTAIN_SIDES = Object.freeze(["left", "right", "center"]);

/** Штора ли метка: изображение карниза штор или аксессуар-штора. */
export function markIsCurtain(project, markId) {
  const mark = findMark(project, markId);
  if (!mark || markIsComment(mark)) return false;
  if (typeObjectView(findType(project, mark.typeId)) === "curtainRail") return true;
  const profile = markDeviceOf(project, markId);
  return Boolean(profile && profile.services.some((service) => service.type === "WindowCovering"));
}

/** Куда открывается штора: своя сторона или та, куда она открывалась до правки. */
export function markCurtainSide(project, markId) {
  const mark = findMark(project, markId);
  if (!mark) return null;
  if (MARK_CURTAIN_SIDES.includes(mark.curtainSide)) return mark.curtainSide;
  return markCurtainLegacySide(project, mark);
}

/**
 * Сторона, к которой ткань собиралась до правки, глазами из комнаты: к началу
 * оси стены (у линии — пути). Смотрящий стоит лицом к стене, его правая рука в
 * осях плана (`y` вниз) — `(n.y, −n.x)`, где `n` — нормаль в комнату. Без
 * стены — «влево».
 */
export function markCurtainLegacySide(project, mark) {
  const binding = markWall(mark);
  const wall = binding ? findWall(project, binding.wallId) : null;
  const vectors = wall ? wallVectors(wall) : null;
  const side = wall && vectors ? markWallSideOn(project, mark, wall.id) : null;
  if (!vectors || !side) return "left";
  const sign = side === "left" ? 1 : -1;
  const normal = { x: vectors.n.x * sign, y: vectors.n.y * sign };
  let u = vectors.u;
  if (mark.kind === "line" && Array.isArray(mark.points) && mark.points.length >= 2) {
    const from = planFractionToMm(project, mark.schemeId, mark.points[0]);
    const to = planFractionToMm(project, mark.schemeId, mark.points[mark.points.length - 1]);
    const length = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    if (length > 0) u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  }
  return u.x * normal.y + u.y * -normal.x > 0 ? "left" : "right";
}

/** Задать сторону открывания: `"left" | "right" | "center"`, `null` — как до правки. */
export function setMarkCurtainSide(project, markId, side) {
  return updateMark(project, markId, { curtainSide: side === null || side === undefined ? null : side });
}

// ——— висячая люстра (таск 256, требование G397) ——————————————————————————
//
// Слова заказчика: «Люстре добавь другой вариант - висячая, [фото] вот типо
// такого, и что бы переключалось как и у тех же дверей опция Стеклянные».
//
// **Повторена механика стеклянной двери, и повторена буквально.** У проёма это
// отметка `glazed` (таск 215, G321): необязательное поле, которое попадает в
// объект **только когда оно стоит**, вопрос «предлагается ли она здесь»
// (`openingCanGlaze`) и вопрос «стоит ли она» (`openingGlazed`) — разные
// двери, а написанная в чужом объекте отметка переживает наши решения о том,
// кому её предлагать. Здесь всё то же самое, только хозяин поля — метка.
//
// **Разница с проёмом ровно одна, и она про рисунок.** Стекло меняет дверь и
// на плане, и на развёртке, и в объёме, потому что проём рисуется **своей
// геометрией** в стене, а не картинкой из реестра (`openingCatalog.js`,
// «сколько у проёма реестров»). У метки картинка живёт в реестре изображений и
// принадлежит **типу** (ADR 005): один знак на все метки этого типа, и за ним
// стоят легенда, таблицы и развёртка. Поэтому висячая люстра меняет **тело в
// «Объёме»**, а знак на плане у обеих люстр общий — как он общий у восьми
// точечных типов света. Разведёт их на плане тот день, когда заказчик
// попросит разный знак: лечится это знаком у типа, а не вторым изображением у
// метки (тот же ответ, что в шапке `objectModels/light.js`).
//
// **Миграции у поля нет, и это не упущение.** Поля нет — люстра обычная,
// ровно та, какой она была до этой правки; дописать отметку «не висячая» в
// метки готового объекта значило бы переписать чужой файл ради значения,
// которое и так выводится чтением (G68, то же решение, что у `glazed`,
// `curtainSide`, `scheme.floor` и `wall.glass`). Обе трубы открытия поэтому
// пропускают такой объект насквозь, и тест этого таска проверяет обе.

/**
 * **Предлагается ли у этой метки отметка «Висячая»** — вопрос «можно ли
 * поставить», а не «стоит ли».
 *
 * Отвечает реестр тел (`objectModelHangingKeys`), а не список кодов типов:
 * вариант существует у **изображения**, и спрашивать надо там, где он
 * объявлен. Изображение берётся лестницей ADR 005 одной дверью `typeViewName`
 * — той же, которой его берут развёртка и объём.
 *
 * Берёт метку, а не её номер: спрашивают это на каждую метку схемы при сборке
 * сцены, а поиск метки по номеру — проход по всему списку.
 */
export function markHangingCan(project, mark) {
  if (!mark || mark.kind !== "point" || markIsComment(mark)) return false;
  const name = typeViewName(project, mark.typeId);
  return name !== null && objectModelHangingKeys().includes(name);
}

/**
 * **Висячая ли эта люстра.** Один вопрос на всех, как `openingGlazed`.
 *
 * Отметка у метки, которой висячий вариант не предлагается (сменили тип,
 * сменили у типа изображение), не значит ничего — но и не снимается молча: в
 * файле она остаётся, и вернувшись к люстре, метка снова висит. Это то же
 * правило, по которому стекло не снимается с гармошки в чужом чертеже (G68).
 */
export function markHanging(project, mark) {
  if (!mark || mark.hanging !== true) return false;
  return markHangingCan(project, mark);
}

/** Поставить или снять отметку «Висячая». Снятая **убирает** ключ, а не пишет `false`. */
export function setMarkHanging(project, markId, on) {
  return updateMark(project, markId, { hanging: on === true ? true : null });
}

// ——— квадратное зеркало (правка без автопилота, 2026-11-21) ————————————————
//
// Слова заказчика: «если какие-то есть на дизайн проекте объекты, но таких у
// нас нет — пусть добавит, если они важны. Например опция у зеркала —
// квадратное». Метка «Подсветка зеркала» с таска 177 рисуется в «Объёме»
// круглым зеркалом, а в дизайн-проектах зеркало над раковиной чаще
// прямоугольное.
//
// **Повторена механика «Висячей» люстры** (таск 256): необязательное поле
// метки (`mark.square`), которое попадает в объект, только когда оно стоит;
// «предлагается ли» (`markSquareCan`) и «стоит ли» (`markSquare`) — разные
// двери; отметка у метки, которой вариант больше не предлагается, не значит
// ничего, но и не снимается молча (G68). Миграции у поля нет: нет его —
// зеркало круглое, как было. Знак на плане и изображение на развёртке у обоих
// зеркал общие — меняется только тело в «Объёме».

/** Предлагается ли метке отметка «Квадратное»: у её изображения есть квадратный вариант тела. */
export function markSquareCan(project, mark) {
  if (!mark || mark.kind !== "point" || markIsComment(mark)) return false;
  const name = typeViewName(project, mark.typeId);
  return name !== null && objectModelSquareKeys().includes(name);
}

/** Квадратное ли зеркало этой метки: отметка стоит и вариант у изображения есть. */
export function markSquare(project, mark) {
  if (!mark || mark.square !== true) return false;
  return markSquareCan(project, mark);
}

/** Поставить или снять отметку «Квадратное». Снятая **убирает** ключ, а не пишет `false`. */
export function setMarkSquare(project, markId, on) {
  return updateMark(project, markId, { square: on === true ? true : null });
}

// ——— бра «вверх и вниз» (правка без автопилота, 2026-11-21) ————————————————
//
// Слова заказчика: «Бра сделай которые светят вверх и вниз» — на рендере
// дизайн-проекта это чёрный кубик на стене и два узких луча по стене от него.
//
// **Та же механика, что у «Висячей» и «Квадратного»:** необязательное поле
// метки (`mark.updown`), которое попадает в объект, только когда оно стоит;
// «предлагается ли» (`markUpdownCan`) и «стоит ли» (`markUpdown`) — разные
// двери; отметка у метки, которой вариант больше не предлагается (метку сняли
// со стены, сменили тип), не значит ничего, но и не снимается молча (G68).
// Миграции нет: нет поля — бра прежнее. Знак на плане и рисунок на развёртке
// общие; меняются тело и свет в «Объёме».
//
// Правил два, и оба нужны: у изображения метки есть такой вариант тела
// (реестр, `objectModelUpdownKeys` — сегодня это общий светильник `lamp`) **и**
// метка привязана к стене — лучам нужна стена, по которой идти.

/** Предлагается ли метке отметка «Светит вверх и вниз»: точечный светильник на стене. */
export function markUpdownCan(project, mark) {
  if (!mark || mark.kind !== "point" || markIsComment(mark)) return false;
  const binding = markWall(mark);
  if (!binding || !findWall(project, binding.wallId)) return false;
  const name = typeViewName(project, mark.typeId);
  return name !== null && objectModelUpdownKeys().includes(name);
}

/** Светит ли это бра вверх и вниз: отметка стоит и предлагается. */
export function markUpdown(project, mark) {
  if (!mark || mark.updown !== true) return false;
  return markUpdownCan(project, mark);
}

/** Поставить или снять отметку «Светит вверх и вниз». Снятая **убирает** ключ. */
export function setMarkUpdown(project, markId, on) {
  return updateMark(project, markId, { updown: on === true ? true : null });
}

// ——— метка в откосе (правка без автопилота, 2026-11-20) ————————————————————
//
// Слова заказчика: «про розетки в откосах — надо сделать как-то, это частая
// история на объектах и надо их научиться размещать. Возможно просто им
// параметр "В откосе", а на схеме ставить рядом с краем окна на нужную высоту
// и тогда в рендере они переносятся на откос» — и на предложение: «Да, давай
// отметкой».
//
// **Повторена механика «Висячей» люстры** (таск 256): необязательное поле
// метки (`mark.reveal`), которое попадает в объект, только когда оно стоит;
// вопрос «предлагается ли она здесь» (`markRevealCan`) и вопрос «стоит ли она»
// (`markInReveal`) — разные двери; отметка у метки, которой она больше не
// предлагается (метку увезли от окна), не значит ничего, но и не снимается
// молча — вернётся к проёму, снова встанет в откос (G68).
//
// **На плане метка не двигается.** Её ставят у края проёма, как и просил
// заказчик; в откос её переносит только «Объём» (`volume/marks.js`), а таблицы
// дописывают «в откосе» к расположению (`markLocationText`). Проверка «метка в
// проёме» про такую метку молчит: в проёме ей и место.
//
// Миграции у поля нет: нет его — метка стоит на стене, как стояла.

/** Как далеко от края проёма вдоль стены метка ещё «у края» и может уйти в откос. */
export const MARK_REVEAL_REACH_MM = 400;

/**
 * Откос, в который может встать метка: `{opening, edge, atMm}` или `null`.
 * `edge` — `"from"` (край проёма ближе к началу стены) или `"to"`, `atMm` —
 * место этого края вдоль стены.
 *
 * Условия: метка — точка, привязана к стене, стоит не дальше
 * `MARK_REVEAL_REACH_MM` от края проёма (или в самом проёме) и по высоте
 * попадает в проём — ниже подоконника откоса нет. Метка без высоты подходит:
 * высоту ей ещё впишут. Из нескольких краёв — ближний.
 */
export function markRevealOpening(project, mark) {
  if (!mark || mark.kind !== "point" || markIsComment(mark)) return null;
  const binding = markWall(mark);
  const wall = binding ? findWall(project, binding.wallId) : null;
  if (!wall) return null;
  const height = markDimensions(mark).heightAboveFloor;
  let best = null;
  for (const opening of openingsInWall(project, wall.id)) {
    const from = Number(opening.atMm);
    const to = from + Number(opening.widthMm);
    const floor = Number(opening.heightAboveFloorMm) || 0;
    if (height !== null && (height < floor || height > floor + Number(opening.heightMm))) continue;
    for (const [edge, atMm] of [["from", from], ["to", to]]) {
      const gap = Math.abs(binding.atMm - atMm);
      if (gap > MARK_REVEAL_REACH_MM) continue;
      if (!best || gap < best.gap) best = { opening, edge, atMm, gap };
    }
  }
  return best ? { opening: best.opening, edge: best.edge, atMm: best.atMm } : null;
}

/** Предлагается ли метке отметка «В откосе». */
export function markRevealCan(project, mark) {
  return markRevealOpening(project, mark) !== null;
}

/** Стоит ли метка в откосе: отметка поставлена и откос рядом есть. */
export function markInReveal(project, mark) {
  if (!mark || mark.reveal !== true) return false;
  return markRevealCan(project, mark);
}

/** Поставить или снять отметку «В откосе». Снятая **убирает** ключ, а не пишет `false`. */
export function setMarkReveal(project, markId, on) {
  return updateMark(project, markId, { reveal: on === true ? true : null });
}

/**
 * Расположение метки словами для таблиц и выгрузок: вписанное человеком и —
 * у метки в откосе — «в откосе» следом. Вписанное не меняется (G68).
 */
export function markLocationText(project, mark) {
  const own = mark && typeof mark.location === "string" ? mark.location.trim() : "";
  if (!markInReveal(project, mark)) return own;
  if (own.toLowerCase().includes(strings.marks.revealPlace.toLowerCase())) return own;
  return own ? own + ", " + strings.marks.revealPlace : strings.marks.revealPlace;
}

/**
 * Выбрана ли стена метки **рукой** (требование G202). Правило то же, что у
 * помещения (`markRoomManual`): выбрал человек — автоматика больше не
 * перебивает.
 *
 * Разница с помещением одна, и она про прежние объекты: помещение до контуров
 * могло взяться только из рук, поэтому метка без признака считается вписанной
 * руками. Привязку к стене, наоборот, с самого её появления (таск 128) ставила
 * только автоматика — значит метка без признака привязана автоматикой, и
 * прежние объекты открываются как были (G68).
 */
export function markWallManual(mark) {
  return Boolean(mark && mark.wallManual);
}

/**
 * Привязать метку к стене или снять привязку (`null`). Снятие **убирает**
 * поля, а не обнуляет их: метка без привязки и метка со снятой привязкой
 * обязаны читаться одинаково, иначе упаковка дописала бы старой метке поля,
 * которых в ней не было (G68).
 *
 * `options.manual` — выбор сделан рукой (G202). Признак ставится и на снятие:
 * «эта метка не на стене» — такое же решение человека, как «эта метка на стене
 * БВ», и автоматике его перебивать нельзя. Вернуть метку автоматике —
 * `setMarkWall(project, id, null)` без признака: поля уходят вместе с ним, и
 * ближайший `applyMarkWalls` проставит привязку по месту.
 */
export function setMarkWall(project, markId, binding, options = {}) {
  const mark = requireMark(project, markId);
  const manual = Boolean(options && options.manual);
  if (binding === null || binding === undefined) {
    if (!markWall(mark) && markWallManual(mark) === manual) return { project, mark, changed: false };
    const bare = markWithoutWall(mark);
    const next = manual ? { ...bare, wallManual: true } : bare;
    const marks = project.marks.map((item) => (item.id === markId ? next : item));
    return { project: withProject(project, { marks }), mark: next, changed: true };
  }
  const wall = requireWall(project, binding.wallId);
  if (wall.schemeId !== mark.schemeId) throw modelError("wallOtherScheme");
  const at = drawingOffsetMm(binding.atMm);
  const length = wallLengthMm(wall);
  if (at > length) throw modelError("markWallAtOutside", { at, length });
  const next = { ...mark, wallId: wall.id, wallAtMm: at };
  delete next.wallToMm;
  if (binding.toMm !== null && binding.toMm !== undefined) {
    const to = drawingOffsetMm(binding.toMm);
    if (to > length) throw modelError("markWallAtOutside", { at: to, length });
    next.wallToMm = to;
  }
  if (manual) next.wallManual = true;
  else delete next.wallManual;
  const marks = project.marks.map((item) => (item.id === markId ? next : item));
  return { project: withProject(project, { marks }), mark: next, changed: true };
}

// ——— автопривязка метки к стене ———————————————————————————————————————
//
// Ради этого затевалась вся модель чертежа (таск 122, вопрос 3): у розетки
// появляется стена, расстояние вдоль неё и высота над полом — всё, из чего
// рисуется развёртка. Без привязки развёртка оказалась бы работой по
// угадыванию «какая розетка к какой стене ближе», и угадывать пришлось бы
// каждый раз заново.
//
// **Ставится она сама, по месту метки.** Кнопки «привязать» в холсте нет:
// человек ставит розетки, а не ведёт учёт стен, и привязка равна тому, что
// видно на плане.
//
// **Рука при этом старше автоматики** (требование G202, таск 143): заказчик
// попросил называть стену по имени сам — «эта метка на стене БВ» — и снимать
// привязку, которую поставила автоматика. Устроено это ровно как у помещения
// (`roomManual`), третьего способа не заведено: признак `wallManual` у метки,
// автоматика такую метку не перебивает, «вернуть автоматике» снимает признак.
//
// Руками выбирают **стену, а не метр на ней**: отступ `wallAtMm` и у ручной
// привязки считается по месту метки (`markWallAlong`) на каждой правке. Иначе
// метка, которую подвинули вдоль стены, осталась бы на развёртке стоять там,
// где её привязали, — ровно тот разъезд плана и развёртки, из-за которого
// заводился дефект D27.
//
// **Порог — в миллиметрах чертежа, а не в пикселях экрана.** Пиксели привычнее
// руке, но привязка пересчитывается на каждой правке объекта, а масштаб
// экрана в эту минуту может быть любым: та же метка привязывалась бы или нет
// в зависимости от того, насколько человек приблизил план. Данные зависели бы
// от взгляда — ровно то, чего в этой сборке нет нигде.
//
// Порог считается **от грани стены**, то есть сверх половины её толщины.
//
// Было триста (таск 128) — и заказчик сказал, что мало: «расстояние привязки
// увеличь автоматической». Шестьсот — не вдвое ради круглого числа, а
// **глубина кухонной столешницы и обычного шкафа**: розетка за ними рисуется
// на плане внутри комнаты, а стоит всё равно на стене, и это самый частый
// случай «метка далеко от линии стены, но настенная». Второй такой случай —
// подложка: стены обведены по растровому плану, и линия чертежа отходит от
// нарисованной стены на те же сантиметры, на которые человек промахнулся
// обводкой.
//
// Больше брать нельзя: порог обязан остаться меньше половины **узкой**
// комнаты, иначе светильник посреди неё станет настенным. В комнате три метра
// до середины полтора — шестьсот от неё далеко.
//
// Прежний довод «полметра было бы много» снят не числом, а тем, что появилось
// рядом: с таска 143 привязку ставят и снимают руками (G202), и лишняя
// привязка стоит один щелчок, а недостающая стоила развёртки.
export const MARK_WALL_REACH_MM = 600;

/**
 * Привязывается ли метка к стене вообще.
 *
 * Только **точка**. У линии два конца, и одним числом `wallAtMm` не сказать,
 * где она на стене: лента вдоль стены — это отрезок развёртки, а поля под
 * отрезок в модели нет. Плашка комментария — надпись на чертеже, а не
 * изделие, и на развёртке ей места нет тем более.
 */
export function markWallBindable(mark) {
  if (!mark) return false;
  // Плашка комментария — надпись на чертеже, а не изделие: на развёртке ей
  // места нет. Линия, наоборот, привязывается — отрезком (`wallToMm`), и это
  // закрытая дыра таска 128: лента вдоль стены у этого заказчика обычное дело,
  // пять линейных типов в стартовом справочнике.
  return !markIsComment(mark);
}

// Точки метки в миллиметрах чертежа — или пусто, если моста нет (ADR 008:
// нужны и калибровка, и привязка чертежа к плану).
//
// Берутся **там, где знак на плане и нарисован** (`markPlaceHolder`): у
// связанного прибора место держит вещь, и привязка к стене обязана быть
// следствием этого места. Прежде здесь читалась сырая `mark.points`, и
// сдвинутая вещь уезжала, а привязка оставалась на прежнем метре стены — план
// и развёртка показывали один прибор в двух местах. У метки без связи ответ
// равен прежнему до миллиметра: тот же массив, тот же перевод.
function markPointsMm(project, mark) {
  const points = markPlaceHolder(project, mark).points;
  const out = [];
  for (const point of points) {
    const at = planFractionToMm(project, mark.schemeId, point);
    if (!at) return [];
    out.push(at);
  }
  return out;
}

// Середина метки: у точки она же, у линии — середина её габарита.
function markMiddleMm(project, mark) {
  const points = markPointsMm(project, mark);
  if (points.length === 0) return null;
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
}

/**
 * С какой стороны стены стоит метка: `"left"` — та, что слева, если идти от
 * конца `a` к концу `b`, `"right"` — противоположная. То же слово и та же
 * сторона, что у стороны открывания двери (ADR 008): других сторон у стены
 * модель не знает, и заводить вторую систему названий нельзя.
 *
 * **Не хранится, а считается.** Сторона — чистая производная места метки и
 * геометрии стены, и обе уже лежат в объекте. Храни её — и она начала бы врать
 * при первом же переносе метки или стены, как врал бы незачем пересчитанный
 * `wallAtMm`; лишнее поле в каждой привязанной метке файл тоже не красит.
 *
 * **Попадание ровно на ось стены — ничья, а не «стороны нет»** (ремонт таска
 * 252). Прежде здесь отвечал `null` с доводом «доли плана дробные, точное
 * попадание почти невозможно», и довод этот держался ровно до связи с вещью: у
 * связанного прибора на вход приходит записанное **целое число миллиметров**,
 * которое магнит сетки чертежа сажает на круглые значения, а вещь в стене
 * (колонна, ниша, короб) — обычное дело, так и сказано в шапке
 * `workshopWallTurnDeg`. Ответ `null` уносил такой прибор **с обеих**
 * развёрток разом и менял ему посадку в «Объёме», и ничего об этом не
 * говорилось.
 *
 * Ничью разнимает `wallTieSide` — одним правилом на план, развёртку и объём.
 * `null` остаётся только там, где стороны правда не из чего считать: нет
 * стены, нет её длины, нет места метки.
 */
export function markWallSide(project, mark) {
  const binding = markWall(mark);
  if (!binding) return null;
  return markWallSideOn(project, mark, binding.wallId);
}

/**
 * То же самое, но у **заданной** стены, а не у записанной в привязке. Нужно
 * там, где стена выбрана местом метки, а не её полями: ручной привязке (G202)
 * и направлению стопки на плане (дефект D26). Записанная привязка и сторона
 * считаются одним кодом — второй системы названий сторон не заводится.
 */
export function markWallSideOn(project, mark, wallId) {
  // У явной настенной посадки сторона записана в ней самой: читать её через
  // место метки — значит спрашивать геометрию, которая ещё не досчитана.
  const mounted = markWallMountingHost(mark);
  if (mounted && String(mounted.id) === String(wallId) && (mounted.face === "left" || mounted.face === "right")) return mounted.face;
  const wall = findWall(project, wallId);
  // У линии сторону решает её середина: концы ленты лежат у самой стены, и
  // первый из них может оказаться по другую сторону от оси на миллиметр.
  const at = wall ? markMiddleMm(project, mark) : null;
  if (!wall || !at) return null;
  const dx = Number(wall.bMm.x) - Number(wall.aMm.x);
  const dy = Number(wall.bMm.y) - Number(wall.aMm.y);
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  // Левая нормаль в экранных осях (`y` вниз) — `(u.y, −u.x)`, та же, что у
  // стороны открывания двери.
  const side = ((at.x - wall.aMm.x) * dy - (at.y - wall.aMm.y) * dx) / len;
  if (side === 0) return wallTieSide(project, mark, wall);
  return side > 0 ? "left" : "right";
}

/**
 * Чья сторона, когда прибор стоит **ровно на оси стены**: он в самой стене, и
 * обе стороны одинаково его. Ответ обязан быть устойчивым — его спрашивают
 * план, развёртка и «Объём», и разойдись они, прибор оказался бы в трёх местах.
 *
 * Порядок правил — от самого осмысленного к запасному:
 *
 *   1. **помещение метки**: у прибора оно уже записано (`applyRoomOutlines`),
 *      и сторона, под которой лежит это помещение, — его сторона. Розетка в
 *      торце простенка кухни остаётся на развёртке кухни;
 *   2. **единственная сторона с помещением**: стена между комнатой и улицей
 *      отдаёт прибор комнате — на развёртке улицы ему делать нечего;
 *   3. **«слева»** — запасной ответ, когда обе стороны равны (внутренняя
 *      стена без контуров, две одинаковые комнаты). Это ничья, а не измерение,
 *      и названа она так прямо: лучше одна развёртка, чем ни одной.
 *
 * Пробы помещения стоят **только на этой ветке**: на объектах заказчика ничья
 * не случается ни разу (0 вещей из 174), и кадр за неё не платит.
 */
function wallTieSide(project, mark, wall) {
  const along = markWall(mark);
  const atMm = along && along.wallId === wall.id ? along.atMm : null;
  const rooms = WALL_SIDES.map((side) => ({ side, roomId: wallRoomId(project, wall.id, side, atMm) }));
  const own = mark && mark.roomId ? rooms.find((item) => item.roomId === mark.roomId) : null;
  if (own) return own.side;
  const named = rooms.filter((item) => item.roomId);
  if (named.length === 1) return named[0].side;
  return "left";
}

// Отступ метки вдоль одной стены и зазор до её **грани**. Зазор у линии — по
// худшей вершине: лента, которая идёт вдоль стены и уходит в комнату, на этой
// стене не лежит, и отрезок «от и до» по ней соврал бы.
function wallAlongOf(wall, points) {
  wall = wallBodyGeometry(wall);
  const vectors = wallVectors(wall);
  if (!vectors) return null;
  const half = Number(wall.thicknessMm) / 2;
  let worst = 0;
  const along = [];
  for (const at of points) {
    const distance = Math.min(
      vectors.len,
      Math.max(0, (at.x - wall.aMm.x) * vectors.u.x + (at.y - wall.aMm.y) * vectors.u.y),
    );
    along.push(distance);
    const foot = {
      x: wall.aMm.x + vectors.u.x * distance,
      y: wall.aMm.y + vectors.u.y * distance,
    };
    worst = Math.max(worst, Math.hypot(at.x - foot.x, at.y - foot.y) - half);
  }
  return {
    gap: worst,
    atMm: Math.round(along[0]),
    toMm: points.length > 1 ? Math.round(along[along.length - 1]) : null,
  };
}

function markWallNearestRaw(project, mark, walls) {
  if (!markWallBindable(mark)) return null;
  const list = walls || wallsOnScheme(project, mark.schemeId);
  if (list.length === 0) return null;
  const points = markPointsMm(project, mark);
  if (points.length === 0) return null;
  let best = null;
  for (const wall of list) {
    const along = wallAlongOf(wall, points);
    if (!along) continue;
    if (best && along.gap >= best.gap) continue;
    best = { wallId: wall.id, ...along };
  }
  return best;
}

const alongOut = (best) =>
  best === null
    ? null
    : { wallId: best.wallId, atMm: best.atMm, toMm: best.toMm, gapMm: Math.round(Math.max(0, best.gap)) };

/**
 * Отступ метки вдоль **названной** стены — `{wallId, atMm, toMm, gapMm}` или
 * `null`. Порога здесь нет: стену назвала рука (G202), и далеко она или
 * близко — не нам решать. Отступ при этом по-прежнему считается, а не
 * задаётся: руками выбирают стену, а не метр на ней.
 */
export function markWallAlong(project, mark, wallId) {
  const wall = findWall(project, wallId);
  if (!wall || !mark || wall.schemeId !== mark.schemeId) return null;
  if (!markWallBindable(mark)) return null;
  const points = markPointsMm(project, mark);
  if (points.length === 0) return null;
  const along = wallAlongOf(wall, points);
  return alongOut(along ? { wallId, ...along } : null);
}

/**
 * Ближайшая к метке стена — **без порога**. Спорят стены расстоянием до
 * грани: короб из двух перегородок в полуметре друг от друга иначе забирал бы
 * метку то одной, то другой.
 *
 * Отдельно от `markWallNear` она нужна рисованию: направление стопки знаков
 * обязано зависеть от места метки, а не от того, записана ли уже привязка
 * (дефект D26) — иначе знак улетал из-под курсора в тот самый миг, когда
 * привязка появлялась.
 */
export function markWallNearest(project, mark, walls) {
  return alongOut(markWallNearestRaw(project, mark, walls));
}

/**
 * Ближайшая стена под меткой — или `null`, если ни одна не ближе порога.
 * Это и есть автопривязка: порог решает, считать ли метку настенной.
 */
export function markWallNear(project, mark, walls) {
  const best = markWallNearestRaw(project, mark, walls);
  if (!best || best.gap > MARK_WALL_REACH_MM) return null;
  return alongOut(best);
}

/**
 * Довести привязки меток до того, что видно на плане. Зовётся из
 * `canvasCommit` на каждой правке объекта — тем же путём, что автопривязка
 * помещения по контуру, и по той же причине: привязка обязана быть следствием
 * места метки, а не отдельного действия.
 *
 * **Что происходит при правке стены**, решается этим же вызовом и поэтому не
 * нуждается в отдельном правиле: стену подвинули — расстояние вдоль неё
 * пересчиталось; стену увели далеко — привязка снялась; стену укоротили так,
 * что метка осталась за её концом дальше порога, — снялась тоже. Метка не
 * может молча оказаться «на стене» в полуметре от неё: правило одно, и
 * проверяется оно после каждой правки.
 *
 * **Метку с ручной привязкой (G202) автоматика не перебивает** — как не
 * перебивает помещение, вписанное руками. Стену за неё никто не выбирает
 * заново; пересчитывается только отступ вдоль выбранной стены, потому что
 * отступ — следствие места метки, а не выбор человека. Метка, у которой руками
 * снята привязка, остаётся без стены. А вот стену, которой больше нет, не
 * удержит и рука: выбора больше не существует, поля уходят вместе с признаком
 * (`markWithoutWall`), и метка возвращается автоматике.
 *
 * У объекта без чертежа не делается **ничего**: схем со стенами нет, и тот же
 * объект возвращается по ссылке (G68).
 */
export function applyMarkWalls(project, schemeId) {
  const changed = [];
  const byScheme = new Map();
  const wallsOf = (id) => {
    if (!byScheme.has(id)) byScheme.set(id, wallsOnScheme(project, id));
    return byScheme.get(id);
  };
  const marks = project.marks.map((mark) => {
    if (schemeId && mark.schemeId !== schemeId) return mark;
    if (!markWallBindable(mark)) return mark;
    const walls = wallsOf(mark.schemeId);
    if (walls.length === 0) return mark;
    const now = markWall(mark);
    const next = markWallManual(mark)
      ? // Рука назвала стену — считаем по ней, а не по ближайшей. Если такой
        // стены на схеме нет (удалили), привязку уносит `markWithoutWall`
        // ниже, вместе с признаком.
        (now ? markWallAlong(project, mark, now.wallId) : null)
      : markWallNear(project, mark, walls);
    if (!next) {
      if (!now) return mark;
      changed.push(mark.id);
      return markWithoutWall(mark);
    }
    if (now && now.wallId === next.wallId && now.atMm === next.atMm && now.toMm === next.toMm) return mark;
    changed.push(mark.id);
    const bound = { ...mark, wallId: next.wallId, wallAtMm: next.atMm };
    if (next.toMm === null) delete bound.wallToMm;
    else bound.wallToMm = next.toMm;
    return bound;
  });
  if (changed.length === 0) return { project, changed };
  return { project: withProject(project, { marks }), changed };
}

/**
 * Попала ли метка в проём — и в какой. Та самая проверка, ради которой
 * заказчик просил чертёж на холсте: розетка в дверном проёме на монтаже стоит
 * дорого.
 *
 * Вдоль стены пересечение считается точно: отступ проёма и его ширина
 * известны. По высоте правило зависит от самого проёма, и это не осторожность,
 * а то, как оно и есть:
 *
 *   — проём **от пола** (дверь, арка, проём без полотна) перекрывает стену во
 *     всю её полосу, и высота метки не меняет ничего — розетке там не место
 *     при любой высоте, даже если её не записали;
 *   — проём **над полом** (окно) мешает только тому, что попадает в него по
 *     высоте. Розетка под подоконником — обычное дело, и ругаться на неё
 *     значило бы приучить закрывать панель не глядя. Высота метки не задана —
 *     сказать нечего, и мы молчим.
 */
export function markOpeningHit(project, mark) {
  const binding = markWall(mark);
  if (!binding) return null;
  const wall = findWall(project, binding.wallId);
  if (!wall) return null;
  const height = markDimensions(mark).heightAboveFloor;
  for (const opening of openingsInWall(project, wall.id)) {
    const from = Number(opening.atMm);
    const to = from + Number(opening.widthMm);
    if (binding.atMm < from || binding.atMm > to) continue;
    const floor = Number(opening.heightAboveFloorMm) || 0;
    if (floor === 0) return opening;
    if (height === null) continue;
    if (height >= floor && height <= floor + Number(opening.heightMm)) return opening;
  }
  return null;
}

// ——— развёртка стены ———————————————————————————————————————————————————
//
// То, ради чего заводились стены, проёмы, высоты и привязка меток (G179).
// Здесь собираются **данные** развёртки; рисует их `render.drawElevation`, и
// разделены они нарочно: выгрузка развёртки в PNG и на лист по ГОСТ —
// следующий шаг, и он должен стоить дёшево (тот же приём, что у чертежа в
// таске 127: один слой, два моста).
//
// **Стороны у стены две, и они разные.** На одной розетки кухни, на другой —
// прихожей; высота потолка у этих комнат тоже может не совпадать. Поэтому
// сторона — довод каждой функции здесь, а не настройка: «развёртка стены» без
// стороны не существует.

export const WALL_SIDES = ["left", "right"];

// Насколько отходим от грани стены, когда спрашиваем, в какой комнате эта
// сторона. Сто миллиметров: ближе — и точка попадёт в сам контур, который
// обводят по стене, дальше — и в узком коридоре мы окажемся за его дальней
// стеной.
const WALL_ROOM_PROBE_MM = 100;

/**
 * В какой комнате **эта сторона** стены.
 *
 * Считается на лету по контурам, а не хранится полем у стены. Помещения в этой
 * сборке выводятся из контуров (решение таска 122, развилка 2), и поле `roomId`
 * у стены завело бы вторую правду о том же: обвёл комнату заново — и поле
 * врёт, а починить его нечем, кроме той же проверки по контуру. Считать
 * дешевле и честнее: спрашивают об этом только развёртка и только для той
 * стены, которую открыли.
 *
 * Пробная точка отходит от середины стены на её сторону: сама середина лежит
 * внутри стены, то есть на границе контура, и ответ там был бы случайным.
 *
 * `alongMm` — где именно по стене спрашивать, отсчёт от конца `a`; умолчание
 * середина. Нужен участку развёртки (таск 197): стена ЛМ на объекте заказчика
 * длиной 9200 проходит мимо трёх комнат, и её середина отвечает за всю длину
 * неверно — у участка Л-Ю своя комната и своя высота.
 */
export function wallRoomId(project, wallId, side, alongMm) {
  const wall = findWall(project, wallId);
  const point = wallSideProbe(project, wallId, side, alongMm);
  return wall && point ? roomAtPoint(project, wall.schemeId, point) : null;
}

// Пробная точка стороны: место на стене, отодвинутое за её грань на эту
// сторону, в долях плана — такими контуры и спрашивают. Вынесена из
// `wallRoomId` ради выгрузки: ей нужен не только `roomId`, но и **тот самый
// контур**, по которому пойдёт обход (таск 130).
function wallSideProbe(project, wallId, side, alongMm) {
  const wall = wallBodyGeometry(findWall(project, wallId));
  const vectors = wallVectors(wall);
  if (!wall || !vectors) return null;
  const away = (side === "right" ? -1 : 1) * (Number(wall.thicknessMm) / 2 + WALL_ROOM_PROBE_MM);
  const along = Number.isFinite(Number(alongMm)) ? Math.max(0, Math.min(vectors.len, Number(alongMm))) : vectors.len / 2;
  const at = {
    x: Number(wall.aMm.x) + vectors.u.x * along + vectors.n.x * away,
    y: Number(wall.aMm.y) + vectors.u.y * along + vectors.n.y * away,
  };
  return planMmToFraction(project, wall.schemeId, at);
}

// Контур под этой стороной. Не `roomId`: у комнаты контуров может быть
// несколько (две части одной комнаты), и обход идёт по тому, который накрывает
// именно эту грань.
function wallSideOutline(project, wallId, side) {
  const wall = findWall(project, wallId);
  const point = wallSideProbe(project, wallId, side);
  return wall && point ? outlineAtPoint(project, wall.schemeId, point) : null;
}

/**
 * Высота стены с этой стороны: переопределение комнаты, если сторона в ней
 * лежит, иначе высота схемы. `null` — высота не задана вовсе.
 *
 * Это и есть закрытая дыра таска 128: `wallHeightOf` умеет брать
 * переопределение по комнате, но у стены комнаты не было, и развёртка брала
 * высоту этажа. Теперь комната находится по стороне, а не по стене целиком —
 * у стены между кухней и прихожей две разные высоты, и обе верные.
 */
export function wallHeightOnSide(project, wallId, side, alongMm) {
  const wall = findWall(project, wallId);
  if (!wall) return null;
  // Своя высота стены — одна на обе стороны и главнее помещений.
  const own = wallOwnHeightMm(wall);
  if (own !== null) return own;
  return wallHeightOf(project, { schemeId: wall.schemeId, roomId: wallRoomId(project, wallId, side, alongMm) });
}

// Отступ вдоль стены с нужной стороны.
//
// **Зеркалится левая сторона, а не правая** — и это не произвол. Левая
// сторона та, что слева, если идти от `a` к `b`; встань на неё и повернись к
// стене — направление `a → b` пойдёт справа налево, и отсчёт от `a` окажется
// справа. С правой стороны, наоборот, `a → b` идёт слева направо, и отступы
// ложатся на лист как есть.
function sideAlong(lengthMm, atMm, side) {
  return side === "left" ? lengthMm - atMm : atMm;
}

function sideSpan(lengthMm, fromMm, toMm, side) {
  const first = sideAlong(lengthMm, fromMm, side);
  const second = sideAlong(lengthMm, toMm, side);
  return { fromMm: Math.min(first, second), toMm: Math.max(first, second) };
}

/**
 * Объекты схемы, попавшие на эту стену, — спроецированные на неё.
 *
 * Привязки у объекта **нет и не заводится**, в отличие от метки, и это не
 * недоделка. Метка — точка, и «какой стене она принадлежит» вопрос спорный:
 * ответ нужно выбрать, запомнить и показать человеку в карточке. У объекта
 * есть размер, и вопрос другой — «накрывает ли он полосу этой стены», а он
 * решается однозначно и считается за десять строк. Хранить ответ значило бы
 * завести поле, которое врёт после первого же переноса стены, — ровно то, от
 * чего мы отказались у стороны метки.
 */
export function wallObjectsOn(project, wallId, side) {
  const wall = wallBodyGeometry(findWall(project, wallId));
  const vectors = wallVectors(wall);
  if (!wall || !vectors) return [];
  const half = Number(wall.thicknessMm) / 2;
  const found = [];
  for (const raw of schemeObjectsOnScheme(project, wall.schemeId)) {
    const object=effectiveSchemeObject(project,raw);
    // Мансардное окно лежит в скате, а не стоит у стены (ADR 043); балка,
    // короб и воздуховод висят под потолком — развёртка стены их не рисует.
    if (schemeObjectIsSkylight(object) || schemeObjectIsCeiling(project, object)) continue;
    const corners = schemeObjectCorners(object);
    if (corners.length === 0) continue;
    const gap = Math.min(...corners.map((point) => segmentDistanceMm(point, wall.aMm, wall.bMm)));
    if (gap - half > MARK_WALL_REACH_MM) continue;
    // Сторона объекта — та, где лежит его середина. Объект, который сидит в
    // самой стене (колонна, ниша, короб), виден с обеих.
    const across =
      corners.reduce(
        (sum, point) => sum + (point.x - wall.aMm.x) * vectors.n.x + (point.y - wall.aMm.y) * vectors.n.y,
        0,
      ) / corners.length;
    const inside = Math.abs(across) <= half;
    if (!inside && (across > 0 ? "left" : "right") !== side) continue;
    const along = corners.map(
      (point) => (point.x - wall.aMm.x) * vectors.u.x + (point.y - wall.aMm.y) * vectors.u.y,
    );
    const span = sideSpan(vectors.len, Math.min(...along), Math.max(...along), side);
    found.push({
      id: object.id,
      name: schemeObjectNameOf(project, object),
      fromMm: Math.round(span.fromMm),
      toMm: Math.round(span.toMm),
      floorMm: Number(object.heightAboveFloorMm) || 0,
      topMm: schemeObjectTopMm(object),
    });
  }
  return found.sort((first, second) => first.fromMm - second.fromMm);
}

// ——— перпендикулярные стены на развёртке ——————————————————————————————
//
// Требование G201, слова заказчика: «На развёртке если в стене есть
// перпендикулярная стена, то её надо рисовать». Монтажник обязан видеть, что
// здесь угол, а не чистое поле: розетку в двадцати миллиметрах от угла не
// поставить, а по пустой развёртке этого не узнать.
//
// **Строго 90° не требуется, и это решение, а не поблажка.** Квартиры бывают с
// косыми стенами, и упирающаяся под 80° стена — такой же угол, как под 90°:
// места у неё отнимается столько же. Исключается только то, что **почти вдоль**:
// у такой стены торец размазывается по нашей стене в `толщина / sin угла`, и на
// пятнадцати градусах это уже вчетверо — полоса читается не торцом, а участком
// стены. Пятнадцать градусов — тот же шаг, которым встают направляющие при
// рисовании (таск 49): стену, нарисованную «не вдоль этой», человек повернул
// хотя бы на одну засечку.
export const WALL_CROSS_MIN_DEG = 15;

// Насколько стена должна выйти за нашу грань, чтобы её было видно с этой
// стороны. Полмиллиметра — не допуск на совпадение концов (он не нужен, ADR
// 008), а защита от шума поворота: координаты целые, а синусы с косинусами нет.
const WALL_CROSS_OUT_MM = 0.5;

// Насколько стена дотягивается до нашей грани. Концы стен цепочки совпадают
// точно, но упирающуюся перегородку рисуют и «на глаз»: конец, не доехавший до
// грани на сантиметр, — это неточность чертежа, а не проём, и молча терять
// из-за неё целый угол нельзя. Сто миллиметров — самая тонкая перегородка,
// какую строят (профиль 50, 75, 100): в щель у́же этого не встанет ничего, а
// щель крупнее человек оставил нарочно.
//
// Число отвечает только на «дотянулась ли». **Место** торца считается по
// настоящим размерам, без всякого запаса: раздутая полоса соврала бы о том,
// сколько стены занято.
export const WALL_CROSS_REACH_MM = 100;

/**
 * Стены, упирающиеся в эту стену и **видные с этой стороны** — торцом, на своём
 * месте вдоль стены, с зеркальными по стороне отступами и со своим именем.
 *
 * Считается на месте, как и объекты на стене (`wallObjectsOn`): ссылок между
 * стенами нет, соседство выражено геометрией (ADR 008), и поле «мои соседи»
 * врало бы после первого же переноса стены.
 *
 * **Сторона решает и здесь.** Перегородка, упирающаяся справа, с левой стороны
 * не видна — она за стеной. Поэтому в список идёт только та, что **выходит за
 * нашу грань** на эту сторону; стена, прошедшая сквозь нашу, видна с обеих.
 *
 * **Место и ширина торца** считаются по пересечению оси соседки с плоскостью
 * нашей грани: там она нашу стену и перекрывает. Ширина — `толщина / sin угла`:
 * у перпендикулярной это ровно её толщина, у косой — больше, ровно настолько,
 * насколько она косая. Столько места она и отнимает в жизни.
 */
export function wallCrossings(project, wallId, side) {
  const wall = wallBodyGeometry(findWall(project, wallId));
  const vectors = wallVectors(wall);
  if (!wall || !vectors) return [];
  const view = WALL_SIDES.includes(side) ? side : "left";
  const half = Number(wall.thicknessMm) / 2;
  const length = wallLengthMm(wall);
  const limit = Math.sin((WALL_CROSS_MIN_DEG * Math.PI) / 180);
  // Поперечная координата нашей грани с этой стороны: `n` смотрит влево, и
  // грань правой стороны лежит в минусе.
  const face = view === "left" ? half : -half;
  const named = wallNaming(project, wall.schemeId).walls;
  const found = [];
  for (const sourceOther of wallsOnScheme(project, wall.schemeId)) {
    const other = wallBodyGeometry(sourceOther);
    if (other.id === wallId) continue;
    const cross = wallVectors(other);
    if (!cross) continue;
    // Синус угла между стенами — он же крутизна, с которой ось соседки
    // переходит нашу толщину. Почти вдоль (меньше `WALL_CROSS_MIN_DEG`) — это
    // не угол, а второй слой стены, и торца у неё не видно.
    const slope = cross.u.x * vectors.n.x + cross.u.y * vectors.n.y;
    if (Math.abs(slope) < limit) continue;
    const thick = Number(other.thicknessMm);
    const alongOf = (point) =>
      (Number(point.x) - wall.aMm.x) * vectors.u.x + (Number(point.y) - wall.aMm.y) * vectors.u.y;
    const acrossOf = (point) =>
      (Number(point.x) - wall.aMm.x) * vectors.n.x + (Number(point.y) - wall.aMm.y) * vectors.n.y;
    const fromA = acrossOf(other.aMm);
    // Докуда по своей оси соседке идти до нашей грани. Отрицательное или
    // больше длины — грань за её концом; на сто миллиметров это ещё угол.
    const reach = (face - fromA) / slope;
    if (reach < -WALL_CROSS_REACH_MM || reach > cross.len + WALL_CROSS_REACH_MM) continue;
    // Видно ли её с этой стороны: торчит ли её тело за нашу грань наружу.
    // Считается по настоящим концам — продлённая ось вылезла бы за дальнюю
    // грань и показала бы слева то, что уткнулось справа.
    const ends = [acrossOf(other.aMm), acrossOf(other.bMm)];
    // Поперёк тело соседки шире оси на половину толщины, повёрнутую углом между
    // стенами: у перпендикулярной торец параллелен нашей стене, и шире оси она
    // не становится вовсе.
    const spread = (thick / 2) * Math.abs(cross.n.x * vectors.n.x + cross.n.y * vectors.n.y);
    const out = view === "left" ? Math.max(...ends) + spread : -(Math.min(...ends) - spread);
    if (out <= half + WALL_CROSS_OUT_MM) continue;
    const at = alongOf(other.aMm) + reach * (cross.u.x * vectors.u.x + cross.u.y * vectors.u.y);
    const width = Math.abs(thick / slope);
    const fromMm = Math.max(0, at - width / 2);
    const toMm = Math.min(length, at + width / 2);
    if (!(toMm - fromMm > 0)) continue;
    const span = sideSpan(length, fromMm, toMm, view);
    found.push({
      wallId: other.id,
      name: (named.get(other.id) || {}).name || "",
      fromMm: Math.round(span.fromMm),
      toMm: Math.round(span.toMm),
    });
  }
  return found.sort((first, second) => first.fromMm - second.fromMm || (first.name < second.name ? -1 : 1));
}

// ——— участок развёртки задаётся парой углов ——————————————————————————————
//
// Требование G302, таск 197 — правка решения таска 179 (G267). Слова
// заказчика: «там должны быть не стены слева справа, а углы. Вот на примере
// текущей схемы — выделил я Л-М стену, но хочу посмотреть участок стены, и вот
// в правом выпадающем списке выбираю Ю, отображается уже Л-Ю, потом хочу
// другую, и вместо Л выбираю К и смотрю другую стену кухни. И вот в выпадающих
// списках должны быть только связанные стеной углы».
//
// **Что значит «связаны стеной»: оба угла лежат на одной и той же стене** — её
// концами или местом, где в неё уткнулась чужая стена. Это не третье прочтение
// вместо двух очевидных, а единственное, которое сходится с примером
// заказчика. На его объекте Ю — конец перегородки, уткнувшейся в стену ЛМ (24
// мм не доехав до её оси), и в графе «углы — узлы, стены — рёбра» Ю с Л не
// связан вовсе: они в разных связных кусках. Ни «соседние по чертежу углы»
// (общего ребра нет), ни «сплошная линия стен» (пути нет) до Ю не доводят. А
// «лежат на одной стене» доводит: Л — конец ЛМ, Ю — точка на ней, и Л-Ю это
// первые 2979 мм её листа. Так же читается и К-Ю: К — место, где в перегородку
// ФЮ уткнулась ИК, Ю — её конец, и К-Ю это участок листа ФЮ длиной 4126.
//
// **Поэтому участок всегда плоский, и ломаным он не бывает.** Оба угла пары
// лежат на одной стене, значит лист остаётся плоскостью одной стены с одной
// размерной цепочкой — тем, чем развёртка и была (G179). Ломаную пару взять
// неоткуда: её никто не положит в список. Разворачивать ломаную по сгибу — это
// другой вид листа (два отсчёта, излом, и мерить по нему нельзя), и его никто
// не просил.
//
// **Соседство таска 179 при этом не потеряно, а расширено.** Угол принадлежит
// **каждой** стене, на которой лежит, и через него видны все такие стены:
// перегородка, уткнувшаяся в середину чужой стены, делит с ней свой угол.
// Поэтому две стены объекта заказчика, не делящие угла ни с кем (АИ-АК и
// АЕ-АЖ, довод таска 179 против углов), из списков достижимы. Сверено на
// объекте: ни одна из 25 стен не потеряла ни одного соседа, а четыре нашли
// новых — продолжение той же стены за углом (ИЛ и ЛТ лежат в одну линию, и
// `wallCrossings` их не видел: угол между ними меньше `WALL_CROSS_MIN_DEG`).

// Короче этого участок не бывает: два угла, сошедшиеся в одной точке листа,
// дали бы лист нулевой ширины. Миллиметр — цена деления чертежа (ADR 008).
export const WALL_SECTION_MIN_MM = 1;

// Углы, лежащие на этой стене, в отсчёте от конца `a`: `[{letter, order,
// alongMm, end}]` в порядке букв. `end` — наш собственный конец, `order` —
// место угла в обходе чертежа (он же порядок букв).
//
// Свой конец проверки на близость не проходит, а получает её даром: он и есть
// угол этой стены, где бы ни оказался после правки чертежа.
function wallCornerList(project, wall) {
  const vectors = wallVectors(wall);
  if (!vectors) return [];
  const length = wallLengthMm(wall);
  // Дотянуться до стены угол может не точно: концы цепочки совпадают
  // миллиметр в миллиметр (ADR 008), а упирающуюся перегородку рисуют и на
  // глаз — у заказчика Ю не доехал до оси ЛМ на 24 мм, а Э остановился в 50.
  // Запас тот же, которым `wallCrossings` отвечает на «дотянулась ли», и
  // второго такого числа заводить нельзя: разойдись они — торец на листе
  // нарисуется, а угла, которым его режут, в списке не будет.
  const reach = Number(wall.thicknessMm) / 2 + WALL_CROSS_REACH_MM;
  const found = [];
  wallCorners(project, wall.schemeId).forEach((corner, order) => {
    const end = corner.wallIds.includes(wall.id);
    const along =
      (corner.atMm.x - Number(wall.aMm.x)) * vectors.u.x + (corner.atMm.y - Number(wall.aMm.y)) * vectors.u.y;
    if (!end) {
      // За концом стены — не её угол: там она кончилась. Иначе угол далёкой
      // стены, стоящей на одной линии с нашей, резал бы наш лист снаружи.
      if (along < 0 || along > length) return;
      if (segmentDistanceMm(corner.atMm, wall.aMm, wall.bMm) > reach) return;
    }
    found.push({ letter: corner.letter, order, alongMm: Math.round(Math.max(0, Math.min(length, along))), end });
  });
  return found;
}

/**
 * Углы, лежащие на этой стене, слева направо **по листу** этой стороны:
 * `[{letter, order, atMm, alongMm, end}]`.
 *
 * `atMm` — отступ угла по листу, уже зеркальный по стороне: по нему и видно,
 * какой угол у листа слева. Список **от стороны не зависит** ничем, кроме
 * порядка и отсчёта: угол принадлежит стене, а не её грани. Это нарочно —
 * перегородка, уткнувшаяся с другой стороны, на нашем листе не нарисована, но
 * место, где она к стене подходит, никуда не делось, и резать по нему стену
 * человек вправе. Фильтруй список стороной — и пример заказчика сломался бы
 * первым же шагом: он открыл ЛМ стороной по умолчанию и ждёт в списке Ю,
 * который подходит к стене с обратной грани.
 */
export function wallCornersOn(project, wallId, side) {
  const wall = findWall(project, wallId);
  if (!wall) return [];
  const view = WALL_SIDES.includes(side) ? side : "left";
  const length = wallLengthMm(wall);
  return wallCornerList(project, wall)
    .map((corner) => ({ ...corner, atMm: Math.round(sideAlong(length, corner.alongMm, view)) }))
    .sort((first, second) => first.atMm - second.atMm || first.order - second.order);
}

/**
 * Участок стены между парой углов в отсчёте листа: `{fromMm, toMm, lengthMm,
 * fromLetter, toLetter, name, whole}`.
 *
 * `cut` пустой — стена целиком, и тогда буквы и длина те же, что были до
 * таска 197 (развёртки выгрузок считаются ровно этим путём). Пара, которой на
 * этой стене нет, — `null`: вызывающий покажет стену целиком, а не пустоту.
 *
 * `fromLetter` — угол у **левого** края листа, `toLetter` — у правого. Порядок
 * решает лист, а не порядок букв в паре: поля под развёрткой называют её края,
 * и спорить с картинкой им нельзя. `name` же, наоборот, собрано в порядке
 * букв — так названы стены (`wallNameOf`), так их читает заказчик («Л-М»,
 * «К-Ю») и так имя участка не меняется от того, с какой стороны смотрят.
 */
export function wallCornerSpan(project, wallId, side, cut = null) {
  const wall = findWall(project, wallId);
  if (!wall) return null;
  const view = WALL_SIDES.includes(side) ? side : "left";
  const length = wallLengthMm(wall);
  const named = wallNaming(project, wall.schemeId).walls.get(wallId) || { name: "", aLetter: "", bLetter: "" };
  if (!cut || !cut.fromLetter || !cut.toLetter) {
    return {
      fromMm: 0,
      toMm: length,
      lengthMm: length,
      // Отсчёт с левой стороны зеркалится, и вместе с ним меняются местами
      // углы: конец `a` уходит направо (таск 142).
      fromLetter: view === "left" ? named.bLetter : named.aLetter,
      toLetter: view === "left" ? named.aLetter : named.bLetter,
      name: named.name,
      whole: true,
    };
  }
  const corners = wallCornersOn(project, wallId, view);
  const from = corners.find((corner) => corner.letter === cut.fromLetter);
  const to = corners.find((corner) => corner.letter === cut.toLetter);
  if (!from || !to) return null;
  const [left, right] = from.atMm <= to.atMm ? [from, to] : [to, from];
  if (!(right.atMm - left.atMm >= WALL_SECTION_MIN_MM)) return null;
  const ahead = left.order <= right.order;
  return {
    fromMm: left.atMm,
    toMm: right.atMm,
    lengthMm: right.atMm - left.atMm,
    fromLetter: left.letter,
    toLetter: right.letter,
    name: ahead ? wallNameOf(left.letter, right.letter) : wallNameOf(right.letter, left.letter),
    whole: left.atMm === 0 && right.atMm === length,
  };
}

/**
 * Куда ведут углы, связанные стеной с опорным: `[{letter, wallId, side, cut,
 * lengthMm, wallName, sameWall}]` — каждая запись готовый участок.
 *
 * Опорный угол — тот, что стоит в **противоположном** поле: заказчик просил
 * ровно это («в каждом списке только связанные стеной углы» с углом второго
 * списка). `edge` говорит, какое поле заполняют — `"from"` (левый угол листа)
 * или `"to"` (правый).
 *
 * Порядок: сперва углы показанной стены, слева направо по её листу — ими
 * режут тот самый лист, который перед человеком; потом углы остальных стен в
 * порядке букв, то есть в порядке обхода чертежа.
 */
export function wallCornerMoves(project, { wallId, side, fromLetter, toLetter, edge = "from" } = {}) {
  const wall = findWall(project, wallId);
  if (!wall) return [];
  const view = WALL_SIDES.includes(side) ? side : "left";
  const keepLetter = edge === "to" ? fromLetter : toLetter;
  // Угол, который в этом поле уже стоит, повторять нечем: он и есть первая
  // запись списка — «этот угол». Без этого у стены, у которой других углов нет
  // вовсе, поле предлагало бы самого себя и выглядело бы рабочим.
  const skipLetter = edge === "to" ? toLetter : fromLetter;
  if (!keepLetter) return [];
  const here = wallCornerSpan(project, wallId, view, { fromLetter, toLetter }) || wallCornerSpan(project, wallId, view, null);
  // Комната, в которой человек стоит, — у середины **показанного участка**, а
  // не стены: длинная стена проходит мимо нескольких комнат.
  const length = wallLengthMm(wall);
  const roomId = wallRoomId(project, wallId, view, sideAlong(length, (here.fromMm + here.toMm) / 2, view));
  const walls = wallsOnScheme(project, wall.schemeId);
  const byLetter = new Map();
  walls.forEach((item, order) => {
    const corners = wallCornerList(project, item);
    const keep = corners.find((corner) => corner.letter === keepLetter);
    if (!keep) return;
    for (const corner of corners) {
      if (corner.letter === keepLetter || corner.letter === skipLetter) continue;
      // Участок нулевой ширины — не участок: два угла в одной точке листа
      // бывают у перегородок, уткнувшихся в стену с двух сторон напротив.
      if (Math.abs(corner.alongMm - keep.alongMm) < WALL_SECTION_MIN_MM) continue;
      const both = corner.end && keep.end;
      // Та же пара углов может лежать сразу на двух стенах (стена, обведённая
      // дважды). Выбор между ними — правилом, а не случаем: показанная стена,
      // потом та, чьи это **собственные** концы (ею пара и названа), потом по
      // порядку стен в модели.
      const rank = (item.id === wallId ? 0 : both ? 1 : 2) * 1000 + order;
      const known = byLetter.get(corner.letter);
      if (known && known.rank <= rank) continue;
      byLetter.set(corner.letter, {
        letter: corner.letter,
        order: corner.order,
        rank,
        sameWall: item.id === wallId,
        wallId: item.id,
        wallName: wallName(project, item.id),
        lengthMm: Math.abs(corner.alongMm - keep.alongMm),
        atMm: item.id === wallId ? Math.round(sideAlong(length, corner.alongMm, view)) : 0,
        side:
          item.id === wallId
            ? view
            : wallCornerMoveSide(project, {
                wallId: item.id,
                roomId,
                middleMm: (corner.alongMm + keep.alongMm) / 2,
                ahead: corner.alongMm < keep.alongMm,
                edge,
              }),
        cut: { fromLetter: corner.letter, toLetter: keepLetter },
      });
    }
  });
  return [...byLetter.values()].sort(
    (first, second) =>
      Number(second.sameWall) - Number(first.sameWall) ||
      (first.sameWall ? first.atMm - second.atMm : first.order - second.order),
  );
}

/**
 * Какой грани показать стену, на которую переходят парой углов.
 *
 * **Первое слово за помещением** — довод таска 179 остаётся в силе: стороны
 * называются «слева» и «справа» от собственного направления стены, а
 * направления соседок между собой никак не связаны, и без этого правила
 * переход по углу комнаты показывал бы наружную грань, то есть соседнюю
 * квартиру. Нужна та грань соседки, что стоит в той же комнате, и спрашивается
 * она у середины **нового участка**, а не всей стены.
 *
 * Помещение отвечает не всегда: контуров может не быть вовсе, обе грани могут
 * стоять в нашей комнате (перегородка внутри неё) или ни одна — у стены,
 * уткнутой в нашу снаружи. Тогда слово за **полем, в которое человек поставил
 * угол**: поставил в левое — показываем ту грань, при которой этот угол у
 * левого края листа. Прежнее умолчание «сторона остаётся наша» было честным,
 * пока поля назывались сторонами; у пары углов оно хуже — лист поворачивался
 * бы наугад, и выбранный угол оказывался не там, куда его положили. На объекте
 * заказчика это ровно его третий шаг: К-Ю, помещение не отвечает, и грань
 * выходит та, где К слева, — западная, кухонная.
 */
function wallCornerMoveSide(project, { wallId, roomId, middleMm, ahead, edge }) {
  if (roomId) {
    const facing = WALL_SIDES.filter((side) => wallRoomId(project, wallId, side, middleMm) === roomId);
    if (facing.length === 1) return facing[0];
  }
  // Лист стороны «справа» читается от конца `a`, стороны «слева» — наоборот.
  // Значит «выбранный угол слева на листе» — это `right` при меньшем отступе
  // от `a` и `left` при большем.
  return ahead === (edge !== "to") ? "right" : "left";
}

/**
 * Развёртка стены с одной стороны — всё, что на ней есть, на своих местах.
 *
 * Отступы здесь уже **зеркальные по стороне**: рисующему остаётся отложить их
 * слева направо и ничего не знать ни про стороны, ни про направление стены.
 * `heightMm` — высота этой стороны (`null`, если её не задавали);
 * `heightShownMm` — то, во что рисовать, и это **то же число, которым объём
 * рисует комнату** (`wallHeightShownMm`, таск 228): заданная высота или
 * умолчание, поднятое над самым высоким на схеме. Без числа развёртка была бы
 * картинкой, а с выдуманным молча — враньём, поэтому признак `heightKnown`
 * идёт рядом.
 */
export function effectiveMarkWall(project,mark) {
 const owner=markPlace(project,mark).object||mark;
 if(!owner.mounting)return markWall(mark);
 const h=owner.mounting.host;
 const wallId=h.kind==="wall"?h.id:h.kind==="opening"?findOpening(project,h.id)?.wallId:null;
 return wallId?markWallAlong(project,mark,wallId):markWallNear(project,mark);
}
export function wallElevation(project, wallId, side = "left", cut = null) {
  const wall = findWall(project, wallId);
  if (!wall) return null;
  const length = wallLengthMm(wall);
  const view = WALL_SIDES.includes(side) ? side : "left";
  // Участок между парой углов (таск 197) или стена целиком. Негодная пара —
  // стену поправили, буквы поехали — молча читается как целая стена: развёртка
  // не обязана пропадать с экрана из-за того, что участок стал невозможен.
  const span = wallCornerSpan(project, wallId, view, cut) || wallCornerSpan(project, wallId, view, null);
  const openings = openingsInWall(project, wallId).map((opening) => {
    const span = sideSpan(length, Number(opening.atMm), Number(opening.atMm) + Number(opening.widthMm), view);
    return {
      id: opening.id,
      kind: opening.kind,
      fromMm: Math.round(span.fromMm),
      toMm: Math.round(span.toMm),
      floorMm: Number(opening.heightAboveFloorMm) || 0,
      topMm: Number(opening.heightAboveFloorMm) + Number(opening.heightMm),
      // Вид проёма на листе — это его лицо: сколько секций, стеклянный ли он и
      // как ходит полотно. Считается **здесь**, а не на листе: развёртку рисуют
      // и холст, и лист ГОСТ, и архив всех схем, и спрашивать каталог трижды
      // значило бы развести их в первой же правке.
      glazed: openingGlazed(opening),
      motion: openingMotionOf(opening.kind),
      leaves: openingLeavesOf(opening.kind),
      grid: openingFaceGrid(opening),
      ...(opening.sections?.length?{sections:opening.sections.map(s=>({...s,bounds:view==="left"?{...s.bounds,u0:1-s.bounds.u1,u1:1-s.bounds.u0}:s.bounds}))}:{}),
      // Дуга арки (таск 219, G329) — теми же двумя числами, какими её режет
      // объём: `null` у всех, у кого верх прямой.
      arch: openingArchGeometry(opening),
      // Петли и сторона открывания названы **от направления стены**, и при
      // взгляде с зеркальной стороны обе переворачиваются: дверь,
      // открывающаяся налево, с обратной стороны открывается направо.
      hinge: opening.hinge ? (view === "left" ? flipHinge(opening.hinge) : opening.hinge) : null,
      swing: opening.swing ? (view === "left" ? flipSwing(opening.swing) : opening.swing) : null,
    };
  });
  // Порядок — слева направо **на листе**, а не в модели: после зеркала проём,
  // который в модели шёл первым, оказывается последним, и список, читаемый
  // не по картинке, сбивал бы с толку и размерную цепочку.
  openings.sort((first, second) => first.fromMm - second.fromMm);
  const marks = [];
  for (const mark of project.marks) {
    const binding = effectiveMarkWall(project,mark);
    if (!binding || binding.wallId !== wallId) continue;
    if (markWallSideOn(project, mark,wallId) !== view) continue;
    const style = styleOf(project, mark.typeId);
    // **Габарит, посадку и угол даёт резолвер места, а не метка напрямую**
    // (история 12): у связанной метки их даёт вещь, у несвязанной ответ
    // равен сегодняшнему до поля (`markPlace` без связи = `markSizes`), и
    // лист объекта без связей не меняется ни на штрих (G68).
    const place = effectiveMarkPlace(project, mark);
    const sizes = place.sizes;
    const type = findType(project, mark.typeId);
    // **Высоту вещи на листе называет посадка, а не ключ файла** (таск 264,
    // требование G405). Высота берётся у того же правила, по которому её
    // называет карточка (`axisSeatOf` + `axisUpField`): у вещи на стене вверх
    // идёт `width`, у лежащей лицом вверх — `depth`. Своего условия здесь нет
    // и быть не должно: лист и подпись поля обязаны мерять одно и то же.
    //
    // Довод приходит из того же места, что у карточки метки: высота — из
    // `markPlace` (у связанного прибора её даёт вещь), стена — `markOnWall`.
    //
    // **Вещь на стене с нулевой высотой остаётся стоячей**, и это не поблажка
    // правилу, а его смысл: ноль у стенной вещи значит «низ на полу», а не «в
    // полу». У заказчика этим нулём размечены вертикальные ленты 40 × 15 ×
    // 3000 и × 6000 — переверни их, и шестиметровая полоса света стала бы на
    // листе чёрточкой в пятнадцать миллиметров.
    const seat = axisSeatOf(sizes.heightAboveFloor, markOnWall(project, mark));
    const span =
      binding.toMm === null
        ? { fromMm: sideAlong(length, binding.atMm, view), toMm: null }
        : sideSpan(length, binding.atMm, binding.toMm, view);
    marks.push({
      id: mark.id,
      // Имя прибора — одно на все листы (`markPairLabel`): у связанной метки
      // это пара «ТВ1 · Телевизор», у несвязанной — прежнее обозначение, и
      // лист объекта без связей не меняется ни на штрих (G68).
      label: markPairLabel(project, mark),
      color: style.color,
      shape: style.shape,
      lineStyle: style.lineStyle,
      kind: mark.kind === "line" ? "line" : "point",
      fromMm: Math.round(span.fromMm),
      toMm: span.toMm === null ? null : Math.round(span.toMm),
      // Размеры и высота — **с умолчаниями типа** (G192): у заказчика в 592
      // метках не заполнено ни одной, и без наследования развёртка осталась бы
      // такой же мёртвой, какой была.
      heightMm: sizes.heightAboveFloor,
      // Лицо вещи на листе: вдоль стены — `length`, вверх — поле посадки.
      // Имена ключей здесь про **лист**, а не про файл (`markBoxMm`).
      sizeMm: { width: place.geometry?.body?Math.max(...place.geometry.body.corners.map(p=>p.x*wallVectors(wall).u.x+p.y*wallVectors(wall).u.y))-Math.min(...place.geometry.body.corners.map(p=>p.x*wallVectors(wall).u.x+p.y*wallVectors(wall).u.y)):sizes.length, height: place.geometry?.body?place.geometry.topMm-place.geometry.bottomMm:sizes[axisUpField(seat)] },
      ...(place.geometry?{mountingExplicit:true}:{}),
      heightOwn: sizes.heightAboveFloorOwn,
      // Откуда высота: своя, от группы (G203) или умолчание типа (G192).
      // Подпись листа считает догадками только последние — высота, записанная
      // рукой у соседки по группе, такое же число человека, как своё.
      heightFrom: sizes.heightAboveFloorFrom,
      // Имя изображения объекта. Поле переименовано в таске 139 (`icon` →
      // `view`: это не значок, а упрощённое изображение самой вещи) и
      // читается по обоим именам — объект, заведённый между тасками 135 и
      // 139, не теряет своих пяти уточнённых изображений.
      view: typeObjectView(type),
      // **Угол вещи-хозяина** (история 12, R05): «поворачиваю вещь, и прибор
      // смотрит куда надо — на развёртке изображение развёрнуто по `turnDeg`
      // вещи». Своего угла у метки нет вовсе (R05.1), поэтому без связи здесь
      // `null` — и рисующий поворачивает ровно то, о чём ему сказали, а не
      // гадает по полю, которого у метки не бывает. У полосы угла нет и у
      // самой вещи.
      turnDeg: place.geometry?null:place.turnDeg,
      // Чьё это место: `"object"` — габарит и посадка пришли от вещи,
      // `"mark"` — от метки с её лестницей наследования. Рисующему это нужно,
      // чтобы не называть догадкой число, которое человек вписал вещи.
      placeFrom: place.from,
      // Имя вещи-хозяина: лист называет прибор парой (`markPairLabel`), и
      // собирать это имя второй раз по `schemeObjects` рисующему незачем.
      objectName: place.object ? schemeObjectNameOf(project, place.object) : "",
      // **Какую вещь называет эта подпись** (таск 276). Имя прибора на листе
      // печатается один раз: вещь, названную подписью метки, второй раз
      // подписывать нечему, — и узнать её рисующий обязан **отсюда**. Сличать
      // имена и места на листе он не вправе: совпадение имени и места — это
      // догадка, а не связь, и в этой сборке догадку показывают, а не
      // применяют. Поле у метки, а не у вещи, потому что подпись печатает
      // метка: «у вещи есть связанная метка» и «эту вещь на этом листе уже
      // назвали» — разные утверждения, и второе зависит и от листа (привязка к
      // стене, сторона, участок между углами), и от раскладки подписей.
      //
      // Номер и имя приходят из одного ответа — резолвера места (`markPlace`):
      // что попало в пару, то и названо. `null` у метки без связи.
      objectId: place.object ? place.object.id : null,
      // Группа едет с меткой на развёртку (таск 135, G190 и G191): там метки
      // одной группы встают вплотную, как подрозетники в стене, и получают
      // одну отметку высоты на всех. Решает это отрисовка — здесь только
      // ключ и общая подпись, которую иначе пришлось бы собирать второй раз.
      groupId: mark.groupId || null,
      groupLabel: mark.groupId ? blockLabelOf(project, mark.groupId) : "",
    });
  }
  marks.sort((first, second) => first.fromMm - second.fromMm);
  // Участок режет лист: что лежит за парой углов — уходит, что пара пересекла —
  // обрезается по ней, и отступы считаются от **левого угла участка**. Иначе
  // размерная цепочка соврала бы: она отсчитывает от левого края листа.
  //
  // У стены целиком обрезки нет вовсе, и это не оптимизация: `onSpan` выкинул
  // бы метку, вылезшую за конец стены (бывает у привязки, сделанной рукой), а
  // до таска 197 такая метка рисовалась — пусть и за краем листа. Целая стена
  // обязана остаться той же, какой была (G68).
  const onSpan = (list) => {
    if (span.whole) return list;
    const moved = [];
    for (const item of list) {
      if (item.toMm === null || item.toMm === undefined) {
        if (item.fromMm < span.fromMm || item.fromMm > span.toMm) continue;
        moved.push({ ...item, fromMm: Math.round(item.fromMm - span.fromMm) });
        continue;
      }
      const from = Math.max(item.fromMm, span.fromMm);
      const to = Math.min(item.toMm, span.toMm);
      if (!(to - from > 0)) continue;
      moved.push({ ...item, fromMm: Math.round(from - span.fromMm), toMm: Math.round(to - span.fromMm) });
    }
    return moved;
  };
  const shownOpenings = onSpan(openings).map(opening=>{
    if(span.whole)return opening;
    const original=openings.find(item=>item.id===opening.id);
    return {...opening,faceFromMm:original.fromMm-span.fromMm,faceToMm:original.toMm-span.fromMm};
  });
  const shownMarks = onSpan(marks);
  const objects = onSpan(wallObjectsOn(project, wallId, view));
  const crossings = onSpan(wallCrossings(project, wallId, view));
  // Комната и высота — у середины **участка**, а не стены: стена ЛМ на объекте
  // заказчика идёт мимо трёх комнат, и у её участков разные хозяева. У целой
  // стены это по-прежнему её середина.
  const middleAlongMm = sideAlong(length, (span.fromMm + span.toMm) / 2, view);
  const known = wallHeightOnSide(project, wallId, view, middleAlongMm);
  const roomId = wallRoomId(project, wallId, view, middleAlongMm);
  // Показанная высота — у модели, одна на лист и на объёмную комнату (таск
  // 228). Своего счёта у развёртки больше нет: прежде она выводила его по
  // тому, что стоит на **этой** стене, и расходилась с объёмом на той же
  // стене. Комната та же, по которой взята заданная высота, — иначе лист
  // спрашивал бы об одной стороне у двух разных хозяев.
  const own = wallOwnHeightMm(wall);
  const shown = own !== null ? { mm: own, known: true } : wallHeightShownMm(project, { schemeId: wall.schemeId, roomId });
  const room = roomId ? findRoom(project, roomId) : null;
  const named = wallNaming(project, wall.schemeId).walls.get(wallId) || { name: "", aLetter: "", bLetter: "" };
  // **Верх стороны под скатом** (ADR 043): потолок этой стороны ломаной, в
  // осях листа — слева направо от левого угла участка. Ключ появляется только
  // у стороны со скатом: лист стены без него прежний поле в поле (G68).
  const sloped = own === null ? wallSideProfile(project, wallId, view) : null;
  let topProfile = null;
  if (sloped) {
    topProfile = [];
    for (const part of sloped) {
      // Сторона «слева» читается от конца `b`: кусок зеркалится целиком.
      const sheet = sideSpan(length, part.fromMm, part.toMm, view);
      const flipped = view === "left";
      const fromZ = flipped ? part.toZ : part.fromZ;
      const toZ = flipped ? part.fromZ : part.toZ;
      const from = Math.max(sheet.fromMm, span.fromMm);
      const to = Math.min(sheet.toMm, span.toMm);
      if (!(to - from > 0.5)) continue;
      const wide = sheet.toMm - sheet.fromMm;
      const zAt = (along) => fromZ + ((toZ - fromZ) * (along - sheet.fromMm)) / wide;
      topProfile.push({
        fromMm: Math.round(from - span.fromMm),
        toMm: Math.round(to - span.fromMm),
        fromZ: Math.round(zAt(from)),
        toZ: Math.round(zAt(to)),
      });
    }
    topProfile.sort((first, second) => first.fromMm - second.fromMm);
    if (topProfile.length === 0) topProfile = null;
  }
  const slopedTop = topProfile ? Math.max(...topProfile.map((part) => Math.max(part.fromZ, part.toZ))) : 0;
  const sheet = {
    wallId,
    side: view,
    // Имя стены (G200) и буквы углов участка — каждая на своём краю листа.
    // Отсчёт с левой стороны зеркалится, и вместе с ним меняются местами углы:
    // конец `a` уходит направо. Без этого подпись «А» стояла бы на листе у
    // того угла, который на плане зовётся Б.
    name: named.name,
    // Имя участка (таск 197) — в порядке букв, как имя стены; у целой стены это
    // и есть её имя. Признак `partial` отвечает на «это вся стена или кусок»:
    // заголовок полосы и подпись листа говорят об этом по-разному.
    sectionName: span.name,
    partial: !span.whole,
    fromLetter: span.fromLetter,
    toLetter: span.toLetter,
    lengthMm: span.lengthMm,
    thicknessMm: Number(wall.thicknessMm),
    heightMm: known,
    heightKnown: shown.known,
    // Незаданная высота — выведенная (`wallHeightShownMm`): умолчание,
    // поднятое над самым высоким на схеме. Убрать вывод совсем было нельзя —
    // на объекте заказчика шесть сторон из пятидесяти несут вещь или метку
    // ростом в самый потолок, и по плоскому умолчанию у них срезало бы верх.
    heightShownMm: shown.mm,
    roomId,
    roomName: room ? room.name : "",
    openings: shownOpenings,
    marks: shownMarks,
    objects,
    // Упирающиеся стены, видные с этой стороны (G201).
    crossings,
  };
  if (topProfile) {
    // Лист поднимается до самой высокой точки ската, если она выше помещения.
    sheet.heightShownMm = Math.max(shown.mm, slopedTop);
    sheet.topProfile = topProfile;
  }
  return sheet;
}

function flipHinge(value) {
  return value === "end" ? "start" : "end";
}

function flipSwing(value) {
  return value === "right" ? "left" : "right";
}

// ——— развёртки листом на помещение ————————————————————————————————————
//
// Требование G180, слова заказчика: «да, стены комнаты на листе». Правило
// отбора здесь важнее самой выгрузки: у квартиры десятки стен, и «выгрузить
// все развёртки» без правила даёт пачку листов, половина которых пустая.
//
// **Принадлежит комнате не стена, а сторона стены** — это находка таска 128, и
// здесь она окупается дважды: на лист идут те стороны, что смотрят внутрь, и
// высота берётся та, что задана этой комнате (`wallHeightOnSide`).
//
// **Порядок задаёт обход контура.** Грань стены проецируется на контур, и
// развёртки сортируются по пройденному пути. Обход нормализуется по часовой
// стрелке на плане и начинается с вершины, ближайшей к левому верхнему углу
// контура: тогда порядок не зависит от того, с какого угла комнату обводили, и
// две выгрузки одной комнаты совпадают. На **невыпуклой** комнате (ниша,
// эркер) это единственный способ не запутаться: габаритная рамка там накрывает
// вырез, а контур идёт вдоль стен и ведёт вдоль них же.

// Что делать со стеной, которой нет в контуре, — молча потерять нельзя:
//
// 1. Сторона, которую накрывает контур → лист этой комнаты.
// 2. Стена, у которой **ни одна** сторона не в контуре (перегородка в поле,
//    стена без обводки) → лист «вне помещений»: там её видно, и видно, что
//    комнату надо обвести.
// 3. Наружная грань стены, которая другой стороной стоит в комнате, — это
//    фасад: развёртки с улицы никто не просил, и на лист она идёт **только
//    если на ней есть метки** (камера, фасадный светильник). Иначе её нет, но
//    и потери нет: сама стена показана со стороны комнаты.
//
// Перегородка внутри одной комнаты попадает на её лист **дважды** — по разу на
// сторону, и это верно: на двух гранях разные метки.

function wallSideFaceMm(wall, side) {
  wall = wallBodyGeometry(wall);
  const vectors = wallVectors(wall);
  if (!wall || !vectors) return null;
  const away = (side === "right" ? -1 : 1) * (Number(wall.thicknessMm) / 2);
  return {
    x: (Number(wall.aMm.x) + Number(wall.bMm.x)) / 2 + vectors.n.x * away,
    y: (Number(wall.aMm.y) + Number(wall.bMm.y)) / 2 + vectors.n.y * away,
  };
}

// Знак обхода кольца. Ось `y` на плане смотрит вниз, поэтому положительная
// сумма — обход по часовой стрелке так, как его видит человек на листе.
function ringTurn(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum;
}

/**
 * Контур в миллиметрах чертежа, нормализованный для обхода: по часовой и с
 * началом у левого верхнего угла. Пустой список — привязки чертежа нет, и
 * обходить нечего (тогда и комнат у сторон нет: они считаются через ту же
 * привязку).
 */
function outlineRingMm(project, outline) {
  const points = (outline && Array.isArray(outline.points) ? outline.points : [])
    .map((point) => planFractionToMm(project, outline.schemeId, point))
    .filter(Boolean);
  if (points.length < OUTLINE_MIN_POINTS) return [];
  const ring = ringTurn(points) < 0 ? points.slice().reverse() : points;
  const minX = Math.min(...ring.map((point) => point.x));
  const minY = Math.min(...ring.map((point) => point.y));
  let start = 0;
  let best = Infinity;
  ring.forEach((point, index) => {
    const gap = Math.hypot(point.x - minX, point.y - minY);
    if (gap < best) {
      best = gap;
      start = index;
    }
  });
  return [...ring.slice(start), ...ring.slice(0, start)];
}

// Пройденный путь до ближайшей к точке точки кольца. Проецируется **грань**
// стены, а не её середина: грань лежит на самом контуре, и у неё нет спора за
// угол, который был бы у точки внутри стены.
function ringPositionMm(ring, point) {
  let run = 0;
  let best = null;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const t = length > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (length * length))) : 0;
    const gap = Math.hypot(point.x - (a.x + dx * t), point.y - (a.y + dy * t));
    if (best === null || gap < best.gap) best = { gap, at: run + length * t };
    run += length;
  }
  return best ? best.at : 0;
}

function wallMarkedOn(project, wallId, side) {
  return project.marks.some((mark) => {
    const binding = effectiveMarkWall(project,mark);
    return binding && binding.wallId === wallId && markWallSideOn(project, mark,wallId) === side;
  });
}

/**
 * Что выгружать листами развёрток: `{rooms, loose}`.
 *
 * `rooms` — комнаты, у которых **есть** стены на этой схеме, в порядке
 * `roomsInOrder`; у каждой `sides: [{wallId, side}]` в порядке обхода контура.
 * Комната без стен в список не попадает вовсе — пустых листов не бывает (G68).
 * Комната со стенами, но без меток, попадает: пустая стена с проёмами это тоже
 * чертёж для монтажника.
 *
 * `loose` — стороны вне контуров по правилу выше.
 */
export function elevationPlan(project, schemeId) {
  const ordered = outlinesInOrder(project, schemeId);
  const ringOf = new Map();
  ordered.forEach((outline, index) => ringOf.set(outline.id, { index, ring: outlineRingMm(project, outline) }));
  const byRoom = new Map();
  const loose = [];
  for (const wall of wallsOnScheme(project, schemeId)) {
    const probed = WALL_SIDES.map((side) => ({ side, outline: wallSideOutline(project, wall.id, side) }));
    const homeless = probed.every((item) => !item.outline);
    for (const item of probed) {
      if (!item.outline) {
        if (homeless || wallMarkedOn(project, wall.id, item.side)) loose.push({ wallId: wall.id, side: item.side });
        continue;
      }
      const roomId = item.outline.roomId;
      if (!byRoom.has(roomId)) byRoom.set(roomId, []);
      const place = ringOf.get(item.outline.id) || { index: 0, ring: [] };
      const face = wallSideFaceMm(wall, item.side);
      byRoom.get(roomId).push({
        wallId: wall.id,
        side: item.side,
        ring: place.index,
        at: place.ring.length > 1 && face ? ringPositionMm(place.ring, face) : 0,
      });
    }
  }
  const rooms = [];
  for (const room of roomsInOrder(project)) {
    const sides = byRoom.get(room.id);
    if (!sides || sides.length === 0) continue;
    sides.sort((first, second) => first.ring - second.ring || first.at - second.at || (first.side < second.side ? -1 : 1));
    rooms.push({ roomId: room.id, name: room.name, sides: sides.map(({ wallId, side }) => ({ wallId, side })) });
  }
  return { rooms, loose };
}

/** Стороны стен одной комнаты в порядке обхода её контура. */
export function roomWallSides(project, schemeId, roomId) {
  const found = elevationPlan(project, schemeId).rooms.find((room) => room.roomId === roomId);
  return found ? found.sides : [];
}

/** Развёртки по списку сторон — ровно то, что рисует `render.drawElevation`. */
export function wallElevations(project, sides) {
  return (Array.isArray(sides) ? sides : [])
    .map((item) => wallElevation(project, item.wallId, item.side))
    .filter(Boolean);
}

// ——— данные для штампа ————————————————————————————————————————————————
//
// Графы основной надписи, которых в разметке не было: шифр документа, стадия,
// фамилии и организация. Живут **у объекта** (а не у схемы): шифр и
// организация одни на весь комплект, и переписывать их на каждом этаже
// человек не должен.
//
// Поля нет у объектов прежней разметки, и `FORMAT_VERSION` ради него не
// поднят: читают его только через `projectStamp`, который отсутствующее поле
// отдаёт пустыми графами. Объект, который не трогали, открывается и
// выгружается ровно как раньше — ни одного нового ключа в его `project.json`
// не появляется (G68).

export const PROJECT_STAMP_FIELDS = ["code", "stage", "author", "checker", "approver", "org"];

// Потолок строки графы: в ячейку шириной 50 мм и больше ста знаков не влезет,
// а вставленный туда абзац раздул бы файл и ничего не показал.
export const PROJECT_STAMP_MAX = 120;

function stampValue(raw) {
  // Переводы строк из буфера обмена схлопываются в пробел: графа штампа —
  // одна строка, а переносы в ней разложит уже отрисовка по ширине ячейки.
  return String(raw == null ? "" : raw).replace(/\s+/g, " ").trim().slice(0, PROJECT_STAMP_MAX);
}

/**
 * Данные штампа объекта: все графы строками, незаполненные — пустые.
 * Читать `project.stamp` самому нельзя: у объекта прежней разметки поля нет
 * вовсе, а мусор (число, строка вместо объекта) здесь же становится пустыми
 * графами — лист выйдет, просто без этих надписей.
 */
export function projectStamp(project) {
  const raw = project && project.stamp && typeof project.stamp === "object" && !Array.isArray(project.stamp)
    ? project.stamp
    : {};
  const stamp = {};
  for (const field of PROJECT_STAMP_FIELDS) stamp[field] = stampValue(raw[field]);
  return stamp;
}

// Заполнена ли хоть одна графа. Нужно диалогу и подсказке: пустой штамп — это
// не ошибка, но сказать «графы не заполнены» честнее, чем промолчать.
export function projectHasStamp(project) {
  const stamp = projectStamp(project);
  return PROJECT_STAMP_FIELDS.some((field) => stamp[field] !== "");
}

/**
 * Правка данных штампа. Пустые графы в объекте не хранятся, а когда пустыми
 * стали все — поле `stamp` **убирается**: объект возвращается ровно в то
 * состояние, в котором был до заполнения, и два одинаковых файла снова
 * сливаются в «ничего не изменилось».
 */
export function setProjectStamp(project, patch = {}) {
  const before = projectStamp(project);
  const next = { ...before };
  for (const field of PROJECT_STAMP_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) next[field] = stampValue(patch[field]);
  }
  const stamp = {};
  for (const field of PROJECT_STAMP_FIELDS) {
    if (next[field] !== "") stamp[field] = next[field];
  }
  const filled = Object.keys(stamp).length > 0;
  // Правка, ничего не изменившая, объект не трогает: иначе «Сохранить» в окне
  // без единой правки переписывало бы время объекта и ломало сравнение файлов.
  const same = PROJECT_STAMP_FIELDS.every((field) => next[field] === before[field]);
  if (same) return { project, stamp: next, changed: false };
  if (!filled) {
    const { stamp: dropped, ...rest } = project;
    return { project: withProject(rest, {}), stamp: next, changed: true };
  }
  return { project: withProject(project, { stamp }), stamp: next, changed: true };
}

// ——— где стоит объект: адрес, координаты, направление верха чертежа ————
//
// Таск 188 (требования G283 и G284). Слова заказчика: «в свойствах проекта
// (новый раздел, там данные что в данных для штампа, адрес, координаты и т.д.)
// можно указать координаты и тогда по ним надо считать», и отдельно про верх:
// «Сейчас же по умолчанию у схемы сверху север? А в жизни не всегда так, надо
// указать направление, куда указывает верх чертежа. В градусах».
//
// Три вопроса, но один ответ на «чьё это свойство»: `project.site` — объекта, а
// не схемы и не метки. Адрес и координаты одни на весь дом; направление — тоже
// свойство дома, повернуть второй этаж относительно первого нельзя.
//
// **Направление ничего не рисует.** Решение заказчика: «направление живёт в
// свойствах объекта и влияет по сути только на 3д сцену». Ни план, ни чертёж,
// ни развёртка, ни выгрузки его не спрашивают — его читает объём, когда ставит
// солнце и месяц (таск 181). Держит это `test/projectSite.test.js`: поворот
// направления не меняет ни одной нарисованной линии и ни одной строки CSV, а
// заодно сверяет по исходникам, что ключ никому, кроме объёма, не виден.
//
// **Поля необязательные все до единого** (G68; образец — `floor` схемы и
// `view.gridStepMm`): пустое значение ключ **удаляет**, а когда опустели все —
// удаляется и сам `site`. Объект, которому ничего этого не задавали, остаётся
// байт в байт прежним файлом, и `FORMAT_VERSION` ради поля не поднят. Чтение
// терпимое нарочно: мусор в ключе (чужая версия, правка файла руками) читается
// как «не задано» и объект не роняет.

// Адрес — одна строка: «Москва, ул. Ленина, 14, кв. 56». Двести знаков с
// запасом хватает и на садовое товарищество с длинным именем.
export const PROJECT_ADDRESS_MAX = 200;
export const PROJECT_LAT_MAX = 90;
export const PROJECT_LON_MAX = 180;
// Шесть знаков после точки — это одиннадцать сантиметров на земле. Больше в
// координатах дома смысла нет: их берут из карты, где палец крупнее дома.
export const PROJECT_COORDS_DECIMALS = 6;
// Верх чертежа смотрит на север, пока не сказано иное. Ноль — это и есть
// «север», поэтому в файл он не пишется: объект без направления и объект, где
// направление задали нулём, — это один и тот же объект.
export const PROJECT_TOP_AZIMUTH_DEFAULT = 0;

// Румбы: восемь сторон по 45°, север начинается за 22,5° до нуля. Нужны, чтобы
// окно сказало словом то, что человек набрал числом, — «90°» и «смотрит на
// восток» вместе не дают отсчитать градусы в обратную сторону.
export const AZIMUTH_RHUMBS = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

/** Румб направления: ключ стороны света для подписи. */
export function azimuthRhumb(deg) {
  const value = (((Number(deg) || 0) % 360) + 360) % 360;
  return AZIMUTH_RHUMBS[Math.round(value / 45) % 8];
}

function siteText(raw, limit) {
  // Переводы строк из буфера схлопываются в пробел: адрес — одна строка, а
  // перенос в ней разложит отрисовка по ширине поля.
  return String(raw == null ? "" : raw).replace(/\s+/g, " ").trim().slice(0, limit);
}

function siteRound(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

// Число из файла: вне диапазона и не число — «не задано».
function siteDegrees(raw, limit) {
  if (typeof raw !== "number" || !Number.isFinite(raw) || Math.abs(raw) > limit) return null;
  return siteRound(raw, PROJECT_COORDS_DECIMALS);
}

function siteAzimuth(raw) {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return PROJECT_TOP_AZIMUTH_DEFAULT;
  const value = siteRound(((raw % 360) + 360) % 360, 1);
  return value >= 360 ? 0 : value;
}

// ——— разбор координат ————————————————————————————————————————————————
//
// Человек берёт координаты из карты и вставляет как есть: «55.7558, 37.6173».
// Это главный вид, и он обязан проходить без правки руками. Рядом с ним без
// лишнего кода ложатся ещё три: пробел вместо запятой, запятая вместо точки
// («55,7558 37,6173» — так копирует карта в русской локали) и градусы с
// минутами из энциклопедии («55°45′21″N 37°37′02″E»).
//
// **Мусор не угадывается.** Одно число, три числа, буквы, «Москва» — отказ
// строкой в окне: набранного человек не теряет, а молча подставленная точка
// увела бы солнце в другую страну. Буквы сторон света требуются парой и разных
// осей: по одной букве непонятно, к какому из двух чисел она относится, а
// «55N 37N» — это не точка.

const COORD_UNITS = new Map([
  ["°", "deg"],
  ["'", "min"],
  ["′", "min"],
  ["’", "min"],
  ['"', "sec"],
  ["″", "sec"],
  ["”", "sec"],
]);

const COORD_HEMIS = new Map([
  ["N", { axis: "lat", sign: 1 }],
  ["S", { axis: "lat", sign: -1 }],
  ["E", { axis: "lon", sign: 1 }],
  ["W", { axis: "lon", sign: -1 }],
  ["С", { axis: "lat", sign: 1 }],
  ["Ю", { axis: "lat", sign: -1 }],
  ["В", { axis: "lon", sign: 1 }],
  ["З", { axis: "lon", sign: -1 }],
]);

const COORD_NUMBER = /(-?\d+(?:[.,]\d+)?)\s*(°|'|′|’|"|″|”)?/g;

// Число с единицей и его знак. Минус живёт отдельно от величины: «-55°45′» —
// это минус у всей группы, а не у градусов внутри неё.
function coordTokens(source) {
  const tokens = [];
  for (const match of source.matchAll(COORD_NUMBER)) {
    tokens.push({
      value: Math.abs(Number(match[1].replace(",", "."))),
      unit: COORD_UNITS.get(match[2]) || "",
      minus: match[1].startsWith("-"),
    });
  }
  // Всё, что не число, не единица и не разделитель, — мусор: «55.7, Москва»
  // лучше отвергнуть, чем взять от него первую половину.
  if (/[^\s,;]/.test(source.replace(COORD_NUMBER, " "))) throw modelError("coordsInvalid");
  return tokens;
}

// Группа — это одно число координаты: градусы и, если их писали минутами,
// минуты с секундами.
function coordGroupValue(group) {
  const order = ["deg", "min", "sec"];
  if (group.length > 3) throw modelError("coordsInvalid");
  group.forEach((token, index) => {
    if (token.unit && token.unit !== order[index]) throw modelError("coordsInvalid");
  });
  for (const token of group.slice(1)) {
    // Минус и шестьдесят минут внутри градуса — описка, а не координата.
    if (token.minus || token.value >= 60) throw modelError("coordsInvalid");
  }
  const value = group[0].value + (group[1] ? group[1].value / 60 : 0) + (group[2] ? group[2].value / 3600 : 0);
  return { value, minus: group[0].minus };
}

function coordsChecked(lat, lon) {
  if (Math.abs(lat) > PROJECT_LAT_MAX || Math.abs(lon) > PROJECT_LON_MAX) {
    throw modelError("coordsRange", { lat: PROJECT_LAT_MAX, lon: PROJECT_LON_MAX });
  }
  return { lat: siteRound(lat, PROJECT_COORDS_DECIMALS), lon: siteRound(lon, PROJECT_COORDS_DECIMALS) };
}

/**
 * Координаты из строки: `null` — пусто («не задано»), мусор — отказ с текстом.
 * Принимает и пару чисел, и градусы с минутами; буквы сторон света, если они
 * есть, сами говорят, где из двух чисел широта («37.6173E 55.7558N» — та же
 * точка, просто записанная наоборот).
 */
export function parseCoords(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") {
    const lat = siteDegrees(value.lat, PROJECT_LAT_MAX);
    const lon = siteDegrees(value.lon, PROJECT_LON_MAX);
    return lat === null || lon === null ? null : { lat, lon };
  }
  const raw = String(value).trim();
  if (raw === "") return null;
  // Неразрывный пробел из карты, типографский минус и сдвоенный штрих вместо
  // секунд — невидимая глазом разница, из-за которой вставка не должна падать.
  let source = raw
    .replace(/[   ]/g, " ")
    .replace(/[−–—]/g, "-")
    .replace(/''/g, "″");
  const hemis = [];
  source = source.replace(/[A-Za-zА-Яа-яЁё]+/g, (word) => {
    const key = word.toUpperCase();
    if (word.length !== 1 || !COORD_HEMIS.has(key)) throw modelError("coordsInvalid");
    hemis.push(COORD_HEMIS.get(key));
    return " ";
  });
  const tokens = coordTokens(source);
  // Знак градуса в строке и решает, как её читать: с ним числа собираются в
  // две группы «градусы-минуты-секунды», без него каждое число само себе
  // координата — «55.7558, 37.6173» это пара, а не градусы с минутами.
  const sexagesimal = tokens.some((token) => token.unit !== "");
  const groups = [];
  for (const token of tokens) {
    if (!sexagesimal || token.unit === "deg" || groups.length === 0) groups.push([token]);
    else groups[groups.length - 1].push(token);
  }
  if (groups.length !== 2) throw modelError("coordsInvalid");
  const parts = groups.map(coordGroupValue);
  if (hemis.length === 0) {
    return coordsChecked((parts[0].minus ? -1 : 1) * parts[0].value, (parts[1].minus ? -1 : 1) * parts[1].value);
  }
  if (hemis.length !== 2 || hemis[0].axis === hemis[1].axis) throw modelError("coordsInvalid");
  // Буква уже сказала сторону — минус рядом с ней значил бы её же наоборот.
  if (parts.some((part) => part.minus)) throw modelError("coordsInvalid");
  const byAxis = {};
  hemis.forEach((hemi, index) => {
    byAxis[hemi.axis] = hemi.sign * parts[index].value;
  });
  return coordsChecked(byAxis.lat, byAxis.lon);
}

/** Координаты строкой в том же виде, в каком их дала карта. */
export function formatCoords(coords) {
  if (!coords || typeof coords.lat !== "number" || typeof coords.lon !== "number") return "";
  return coords.lat + ", " + coords.lon;
}

/** Направление верха чертежа из строки: `null` — пусто, мусор — отказ. */
export function parseTopAzimuth(value) {
  if (value === null || value === undefined) return null;
  const raw = String(value).replace(/°/g, "").trim();
  if (raw === "") return null;
  const number = Number(raw.replace(",", "."));
  if (!Number.isFinite(number)) throw modelError("azimuthInvalid");
  // Круг замкнут, и «-90» — это законные 270: человек вправе отсчитать против
  // часовой. Дальше круга — описка («3600»), и её лучше вернуть вслух.
  if (Math.abs(number) > 360) throw modelError("azimuthRange");
  return siteAzimuth(number);
}

/**
 * Свойства объекта: адрес, координаты и направление верха чертежа. Читать
 * `project.site` самому нельзя — у объекта прежней разметки поля нет вовсе, а
 * мусор здесь же становится «не задано».
 *
 * Широта и долгота — **пара**: одна без другой не точка, и половина пары
 * читается как «координат нет».
 */
export function projectSite(project) {
  const raw =
    project && project.site && typeof project.site === "object" && !Array.isArray(project.site) ? project.site : {};
  const lat = siteDegrees(raw.lat, PROJECT_LAT_MAX);
  const lon = siteDegrees(raw.lon, PROJECT_LON_MAX);
  const paired = lat !== null && lon !== null;
  return {
    address: siteText(raw.address, PROJECT_ADDRESS_MAX),
    lat: paired ? lat : null,
    lon: paired ? lon : null,
    topAzimuthDeg: siteAzimuth(raw.topAzimuthDeg),
  };
}

/** Координаты объекта или `null`. По ним объём считает рассвет и закат. */
export function projectCoords(project) {
  const site = projectSite(project);
  return site.lat === null || site.lon === null ? null : { lat: site.lat, lon: site.lon };
}

/**
 * Направление верха чертежа в градусах от севера по часовой стрелке. Не
 * задано — ноль, то есть верх плана смотрит на север.
 */
export function projectTopAzimuth(project) {
  return projectSite(project).topAzimuthDeg;
}

/** Заполнено ли хоть что-нибудь. Пусто — это не ошибка, но сказать честнее. */
export function projectHasSite(project) {
  const site = projectSite(project);
  return site.address !== "" || site.lat !== null || site.topAzimuthDeg !== PROJECT_TOP_AZIMUTH_DEFAULT;
}

/**
 * Правка свойств объекта. `coords` принимает строку из карты (разбор —
 * `parseCoords`), `topAzimuthDeg` — строку или число. Пустые поля в объекте не
 * хранятся, а когда пустыми стали все — поле `site` **убирается**: объект
 * возвращается ровно в то состояние, в котором был до заполнения.
 */
export function setProjectSite(project, patch = {}) {
  const before = projectSite(project);
  const next = { ...before };
  const given = (field) => Object.prototype.hasOwnProperty.call(patch, field);
  if (given("address")) next.address = siteText(patch.address, PROJECT_ADDRESS_MAX);
  if (given("coords")) {
    const coords = parseCoords(patch.coords);
    next.lat = coords ? coords.lat : null;
    next.lon = coords ? coords.lon : null;
  }
  if (given("topAzimuthDeg")) {
    const azimuth = parseTopAzimuth(patch.topAzimuthDeg);
    next.topAzimuthDeg = azimuth === null ? PROJECT_TOP_AZIMUTH_DEFAULT : azimuth;
  }
  // Правка, ничего не изменившая, объект не трогает: иначе «Сохранить» без
  // единой правки переписывало бы время объекта и ломало сравнение файлов.
  const same =
    next.address === before.address &&
    next.lat === before.lat &&
    next.lon === before.lon &&
    next.topAzimuthDeg === before.topAzimuthDeg;
  if (same) return { project, site: next, changed: false };
  const site = {};
  if (next.address !== "") site.address = next.address;
  if (next.lat !== null && next.lon !== null) {
    site.lat = next.lat;
    site.lon = next.lon;
  }
  if (next.topAzimuthDeg !== PROJECT_TOP_AZIMUTH_DEFAULT) site.topAzimuthDeg = next.topAzimuthDeg;
  if (Object.keys(site).length === 0) {
    const { site: dropped, ...rest } = project;
    return { project: withProject(rest, {}), site: next, changed: true };
  }
  return { project: withProject(project, { site }), site: next, changed: true };
}

// ——— дом, в котором стоит объект (правка без автопилота, 2026-11-20) ————————
//
// Слова заказчика: «что бы указанный этаж у чертежа поднимал сам объект на
// нужную высоту — если объект квартира, то как раз мы не на земле же, а где-то
// наверху в доме. Ну и, естественно, дом тоже отрисовать» — и на вопрос, как
// отличить квартиру от коттеджа: «В чертеже уже указывается этаж. Можно в
// свойствах объекта добавить поле — количество этажей в здании».
//
// Отсюда правило: **объект становится «квартирой в доме» только тогда, когда
// человек заполнил «Этажей в доме»**. Этаж квартиры — прежнее поле «Этаж»
// схемы. Ключа `project.building` нет — всё как было, байт в байт: коттедж с
// этажами 1 и 2 не взлетает, миграции нет, версия формата не поднимается (тот
// же приём, что у `project.site`). Догадку «нижняя схема на 17 этаже — значит
// квартира» сборка **не применяет**: объект, где начерчен один второй этаж
// коттеджа, взлетел бы молча (G68).
//
// `storeyMm` — высота типового этажа дома «пол–пол». Необязательная: не задана
// — «Объём» выводит её из высоты стен схемы и плиты.

/** Сколько этажей бывает в доме: тот же потолок, что у номера этажа схемы. */
export const BUILDING_FLOORS_MAX = SCHEME_FLOOR_MAX;
export const BUILDING_STOREY_MIN_MM = 2200;
export const BUILDING_STOREY_MAX_MM = 6000;

/** Дом объекта: `{floors, storeyMm}`; `null` — не задано. Мусор читается как «не задано». */
export function projectBuilding(project) {
  const own = project && project.building && typeof project.building === "object" ? project.building : null;
  const floors = own && Number.isInteger(own.floors) && own.floors >= 1 && own.floors <= BUILDING_FLOORS_MAX ? own.floors : null;
  const storey =
    own && Number.isFinite(own.storeyMm) && own.storeyMm >= BUILDING_STOREY_MIN_MM && own.storeyMm <= BUILDING_STOREY_MAX_MM
      ? Math.round(own.storeyMm)
      : null;
  return { floors, storeyMm: floors === null ? null : storey };
}

// Число из поля: `{value}` или `{bad: "invalid" | "range"}`. Ошибку бросает
// вызывающий — своим кодом, названным строкой: по этим строкам словарь ошибок
// сверяется с кодом (`test/strings.test.js`).
function buildingNumber(value, min, max) {
  if (value === null || value === undefined) return { value: null };
  const text = typeof value === "string" ? value.trim().replace(",", ".") : value;
  if (text === "") return { value: null };
  const number = Number(text);
  if (!Number.isFinite(number) || !Number.isInteger(number)) return { bad: "invalid" };
  if (number < min || number > max) return { bad: "range" };
  return { value: number };
}

/**
 * Задать дом объекта: `{project, building, changed}`. `floors` — число или
 * строка из поля; пустое **убирает** ключ целиком, вместе с высотой этажа.
 */
export function setProjectBuilding(project, patch = {}) {
  const before = projectBuilding(project);
  const next = { ...before };
  const given = (field) => Object.prototype.hasOwnProperty.call(patch, field);
  if (given("floors")) {
    const read = buildingNumber(patch.floors, 1, BUILDING_FLOORS_MAX);
    if (read.bad === "invalid") throw modelError("buildingFloorsInvalid");
    if (read.bad === "range") throw modelError("buildingFloorsRange", { min: 1, max: BUILDING_FLOORS_MAX });
    next.floors = read.value;
  }
  if (given("storeyMm")) {
    const read = buildingNumber(patch.storeyMm, BUILDING_STOREY_MIN_MM, BUILDING_STOREY_MAX_MM);
    if (read.bad === "invalid") throw modelError("buildingStoreyInvalid");
    if (read.bad === "range") throw modelError("buildingStoreyRange", { min: BUILDING_STOREY_MIN_MM, max: BUILDING_STOREY_MAX_MM });
    next.storeyMm = read.value;
  }
  if (next.floors === null) next.storeyMm = null;
  if (next.floors === before.floors && next.storeyMm === before.storeyMm) return { project, building: next, changed: false };
  if (next.floors === null) {
    const { building: dropped, ...rest } = project;
    return { project: withProject(rest, {}), building: next, changed: true };
  }
  const building = { floors: next.floors };
  if (next.storeyMm !== null) building.storeyMm = next.storeyMm;
  return { project: withProject(project, { building }), building: next, changed: true };
}

// ——— правка вершин ломаной ————————————————————————————————————————————
//
// Та же рука, что правит контур помещения: вершину двигают, добавляют между
// соседними и удаляют. Ошибся на третьей вершине из десяти — правится третья,
// а не перерисовывается вся линия. Всё через `updateMark`: второго места, где
// меняются точки метки, нет.

function markPointsAt(project, markId) {
  const mark=requireMark(project,markId);
  return [...(mark.kind==="line"&&mark.mounting&&!mark.objectId?effectiveMarkPlace(project,mark).points:mark.points)];
}
function updateMarkPoints(project,markId,points) {
 const mark=requireMark(project,markId);
 if(mark.mounting&&!mark.objectId){
  const before=effectiveMarkGeometry(project,mark).pointMm;
  const after=planFractionToMm(project,mark.schemeId,points[0]);
  if(before&&after)project=moveEntityMounting(project,{kind:"mark",id:markId},{x:after.x-before.x,y:after.y-before.y}).project;
 }
 return updateMark(project,markId,{points});
}

export function moveMarkPoint(project, markId, index, point) {
  const points = markPointsAt(project, markId);
  if (!(index >= 0 && index < points.length)) throw modelError("markPointNotFound");
  points[index] = { x: point.x, y: point.y };
  return updateMarkPoints(project, markId, points);
}

// Новая вершина встаёт после `index` — на сегменте от неё к следующей. У
// замкнутой линии замыкающий сегмент такой же, как все: последняя → первая.
export function insertMarkPoint(project, markId, index, point) {
  const points = markPointsAt(project, markId);
  if (!(index >= 0 && index < points.length)) throw modelError("markPointNotFound");
  points.splice(index + 1, 0, { x: point.x, y: point.y });
  return updateMarkPoints(project, markId, points);
}

// Продолжение незамкнутой линии: новая вершина встаёт **за концом**, с любого
// из двух концов. Отдельная функция, а не `insertMarkPoint`, ровно по одной
// причине: продолжить линию с начала вставкой «после индекса» можно было бы
// только перевернув её, а порядок вершин у линии значащий — по первому сегменту
// уходит подпись, за первую вершину держится стрелка связи. Здесь порядок цел:
// с начала вершина дописывается в голову списка, с конца — в хвост.
export const MARK_LINE_ENDS = ["start", "end"];

export function extendMarkLine(project, markId, end, point) {
  const mark = requireMark(project, markId);
  if (mark.kind !== "line") throw modelError("extendOnlyLine");
  // Замкнутой линии расти некуда: у кольца концов нет.
  if (mark.closed) throw modelError("extendClosedLine");
  if (!MARK_LINE_ENDS.includes(end)) throw modelError("markEndUnknown");
  const points = markPointsAt(project, markId);
  const added = { x: point.x, y: point.y };
  if (end === "start") points.unshift(added);
  else points.push(added);
  return updateMarkPoints(project, markId, points);
}

export function removeMarkPoint(project, markId, index) {
  const mark = requireMark(project, markId);
  const points = markPointsAt(project, markId);
  if (!(index >= 0 && index < points.length)) throw modelError("markPointNotFound");
  // Линия короче двух вершин не существует — модель её и не примет.
  if (mark.kind === "line" && points.length <= MARK_LINE_MIN_POINTS) throw modelError("shortLine");
  if (points.length <= 1) throw modelError("shortLine");
  points.splice(index, 1);
  return updateMarkPoints(project, markId, points);
}

// ——— автопривязка метки к помещению ——————————————————————————————————
//
// Решение заказчика: «Подставлять автоматически, ручная правка главнее».
// Метка внутри контура получает его помещение сама, на стене — помещение своей
// стороны (`roomAtPlace`), вне контуров и стен — поле
// пустое. Метку, которой помещение вписали руками (`roomManual`), автоматика
// не трогает больше никогда: ни при перемещении, ни при перерисовке контура.
// Вписано ли помещение метки руками. Объекты, размеченные до появления
// контуров, признака не знают вовсе — и там помещение могло взяться только
// из рук: такую метку автоматика тоже не трогает, иначе первая же правка
// старого объекта стёрла бы всю работу со списком меток.
export function markRoomManual(mark) {
  if (!mark) return false;
  return mark.roomManual === undefined ? Boolean(mark.roomId) : Boolean(mark.roomManual);
}

export function applyRoomOutlines(project, schemeId) {
  const changed = [];
  const marks = project.marks.map((mark) => {
    if (markRoomManual(mark)) return mark;
    if (schemeId && mark.schemeId !== schemeId) return mark;
    // Точка — там, где знак нарисован (`markPlaceHolder`): у связанного
    // прибора место держит вещь, и помещение — такое же следствие места, как
    // привязка к стене. Увёз человек телевизор в спальню — в спальне он и
    // числится. У метки без связи ответ прежний до поля.
    const shown = markPlaceHolder(project, mark).points;
    const point = shown.length > 0 ? shown[0] : null;
    // Метка на стене — помещения своей стороны (`roomAtPlace`): выключатель у
    // двери стоит в толще стены, вне контуров, и оставался без помещения.
    const roomId = point ? roomAtPlace(project, mark.schemeId, point) : null;
    if ((mark.roomId || null) === roomId) return mark;
    changed.push(mark.id);
    return { ...mark, roomId };
  });
  if (changed.length === 0) return { project, changed };
  return { project: withProject(project, { marks }), changed };
}

/**
 * Дописывает объекту постоянный ключ, если его ещё нет. Возвращает
 * `{project, changed}`; `changed: false` — ключ уже был, объект тот же самый
 * по ссылке.
 *
 * Это не правка данных, а недостающая метка: `updatedAt` не трогается, чтобы
 * ключ, появившийся при открытии, не выглядел для второй стороны свежей
 * работой. Идемпотентно: второй вызов ничего не делает.
 */
export function ensureProjectKey(project) {
  if (!project) return { project, changed: false };
  if (typeof project.key === "string" && project.key) return { project, changed: false };
  return { project: { ...project, key: newStorageId() }, changed: true };
}

export function updateProject(project, patch = {}) {
  const next = {};
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "view")) next.view = { ...project.view, ...patch.view };
  return { project: withProject(project, next) };
}

// ——— шаг сетки чертежа ————————————————————————————————————————————————
//
// Таск 175 (G258). Слова заказчика: «Раздел Сетка в левом меню перенеси под
// Высота и сделай по умолчанию значение 100 и сохраняй выбранное значение в
// проекте».
//
// Шаг жил в памяти страницы и начинался с пятисот: открыл объект на другой
// день — и сетка снова не та, по которой этот дом чертили. Теперь он лежит в
// объекте, в `view`, рядом с размером меток и подписей: это тот же вопрос
// «как показывается **этот** объект», и отвечают на него в том же разделе
// «Интерфейс проекта».
//
// **Поле необязательное** (G68; образец — `floor` схемы и `wallHeightMm`):
// пустое значение ключ **удаляет**, а не кладёт в него `null`, и у объекта,
// которому шага не задавали, ключа нет вовсе — он открывается и упаковывается
// прежним файлом, а сетка рисуется умолчанием. Чтение терпимое нарочно: мусор
// в ключе (чужая версия, правка файла руками) не роняет объект, а читается
// как «не задано».
export const GRID_STEP_DEFAULT_MM = 100;

/** Шаг сетки этого объекта в миллиметрах. Не задан — умолчание. */
export function gridStepOf(project) {
  const value = project && project.view ? project.view.gridStepMm : null;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : GRID_STEP_DEFAULT_MM;
}

/** Задан ли шаг у объекта своим числом. Ложь — объект живёт умолчанием. */
export function gridStepSet(project) {
  return Boolean(project && project.view) && typeof project.view.gridStepMm === "number" && project.view.gridStepMm > 0;
}

/**
 * Задать или снять шаг сетки. `changed: false` — ничего не поменялось, и шага
 * истории на это не нужно (тот же договор, что у `setSchemeFloor`).
 *
 * Миллиметры проверяются общей дверью чертежа (`drawingPositiveMm`): целые,
 * больше нуля, не больше километра — сетка мерится тем же, чем стены.
 */
export function setGridStep(project, value) {
  const empty = value === null || value === undefined || (typeof value === "string" && value.trim() === "");
  const step = empty ? null : drawingPositiveMm(value);
  const had = project && project.view ? Object.prototype.hasOwnProperty.call(project.view, "gridStepMm") : false;
  if (step === null && !had) return { project, changed: false };
  if (step !== null && project && project.view && project.view.gridStepMm === step) {
    return { project, changed: false };
  }
  const view = { ...((project && project.view) || {}) };
  if (step === null) delete view.gridStepMm;
  else view.gridStepMm = step;
  return { project: withProject(project, { view }), changed: true };
}

// ——— вид типа: точка или линия ————————————————————————————————————————
//
// Поле `type.kind` появилось у типов позже самих типов, и объекты заказчика
// его не знают. Молча подставить «точку» всем — значит перерисовать готовый
// план: тип, которым размечали трек, стал бы точечным. Поэтому вид выводится
// из того, что уже нарисовано, и только там, где ответ однозначен.

// Виды меток этого типа: что из них есть на самом деле.
function typeMarkKinds(project, typeId) {
  const kinds = new Set();
  for (const mark of (project && project.marks) || []) {
    if (mark.typeId !== typeId) continue;
    kinds.add(MARK_KINDS.includes(mark.kind) ? mark.kind : "point");
  }
  return kinds;
}

/**
 * Какой вид приписать типу, у которого его нет, и насколько это догадка.
 * `reason`:
 *   `marks`   — все метки типа одного вида, ответ однозначен (молча);
 *   `noMarks` — меток нет, вид взят по умолчанию (точка);
 *   `mixed`   — метки обоих видов; тип считается точечным, а метки-линии
 *               остаются нарисованными как есть. Раздваивать тип нельзя:
 *               нумерация сквозная по типу, и раздвоение её порвёт.
 */
export function typeKindGuess(project, typeId) {
  const kinds = typeMarkKinds(project, typeId);
  if (kinds.size === 1) return { kind: [...kinds][0], reason: "marks" };
  if (kinds.size === 0) return { kind: "point", reason: "noMarks" };
  return { kind: "point", reason: "mixed" };
}

/** Вид типа: записанный, а у объекта прежнего формата — выведенный по меткам. */
export function typeKindOf(project, typeId) {
  const type = findType(project, typeId);
  if (type && MARK_KINDS.includes(type.kind)) return type.kind;
  if (!type) return "point";
  return typeKindGuess(project, typeId).kind;
}

/**
 * Дописать вид всем типам, у которых его нет. Однозначное проставляется молча,
 * догадка отмечается `kindGuessed` — по ней собирается список на правку.
 * Дописывать нечего — возвращается **тот же** объект: ни `updatedAt`, ни шага
 * истории миграция не трогает, иначе открытие объекта выглядело бы правкой.
 */
export function migrateTypeKinds(project) {
  if (!project || !Array.isArray(project.markTypes)) return { project, guessed: [] };
  const guessed = [];
  let changed = false;
  const markTypes = project.markTypes.map((type) => {
    if (MARK_KINDS.includes(type.kind)) return type;
    const guess = typeKindGuess(project, type.id);
    changed = true;
    const next = { ...type, kind: guess.kind };
    if (guess.reason !== "marks") {
      next.kindGuessed = guess.reason;
      guessed.push({ typeId: type.id, code: type.code, name: type.name, kind: guess.kind, reason: guess.reason });
    }
    return next;
  });
  if (!changed) return { project, guessed: [] };
  return { project: { ...project, markTypes }, guessed };
}

/**
 * Перевести объект сборки таска 116 на встроенный комментарий (G173).
 *
 * Тогда комментарий был обычной строкой справочника, и в объекты заказчика он
 * попал двумя путями — из шаблона нового объекта и кнопкой «Добавить из общей
 * базы». Теперь строки в справочнике нет, а метки на неё ссылаются: миграция
 * переводит их на `COMMENT_TYPE_ID` и убирает из справочника сам тип и
 * осиротевшую категорию.
 *
 * **Ни одна метка ничего не теряет.** Идентификатор метки, номер, точки,
 * текст, указатель и смещение плашки не трогаются вовсе — меняется одно поле
 * `typeId`. Подпись (`код + номер`) остаётся прежней, потому что миграция
 * **забирает код с собой**: переименуй пользователь тип в «Прим», и плашки
 * звались бы «Прим1» — после миграции они зовутся так же, код живёт в
 * `project.commentCode`. Счётчик номеров ведётся на код и поэтому тоже цел.
 *
 * Миграция **молчалива и идемпотентна**: переводить нечего — возвращается тот
 * же объект по ссылке, без `updatedAt` и без шага истории. Спрашивать у
 * человека ей нечего: догадок здесь нет, вид типа записан в самих данных.
 *
 * Редкий случай, названный вслух: типов-комментариев в справочнике оказалось
 * несколько (в сборке 116 переключатель вида позволял завести второй). Все их
 * метки сходятся на одном встроенном типе — он на то и один, — а код берётся
 * у того, где меток больше; у меток остальных сменится приставка подписи.
 * Из двух путей, какими тип попадал в объект, так получиться не могло.
 */
// ——— перенумерация: uuid → номера (G08, G09, G11) ———————————————————————————

// Ссылка непростой формы: дерево блоков сценария. `markId` и `scenarioId`
// лежат в нём на любой глубине, и обход идёт **по имени поля**, а не по формам
// блоков: форму ведёт `scenarioTree.js`, а ссылку переписывают здесь — ровно
// так же, как `scenarioMarkRefs` собирает её при удалении метки. Имя поля и
// называет вид: `markId` — метка, `scenarioId` — сценарий.
//
// `kinds` — имя поля → вид, `move` — дверь переезда (`idsRewrite.moveBy`): она
// же и гасит неизвестное число, поэтому ссылка на удалённую метку не оживает
// чужой.
function idsMovedTree(value, kinds, move) {
  if (Array.isArray(value)) {
    let out = value;
    for (let index = 0; index < value.length; index += 1) {
      const next = idsMovedTree(value[index], kinds, move);
      if (next === value[index]) continue;
      if (out === value) out = [...value];
      out[index] = next;
    }
    return out;
  }
  if (!value || typeof value !== "object") return value;
  let out = value;
  for (const key of Object.keys(value)) {
    const kind = typeof value[key] === "string" ? kinds[key] : undefined;
    const next = kind === undefined ? idsMovedTree(value[key], kinds, move) : move(kind, value[key]);
    if (next === value[key]) continue;
    if (out === value) out = { ...value };
    out[key] = next;
  }
  return out;
}

// Ключ принятого предупреждения: `код:о чём`. «О чём» — либо сам
// идентификатор, либо составной признак набора (`sharedShape:круг#тип,тип`,
// `closeColors:кат+кат`).
//
// **Это единственное место объекта, где вид числа не записан рядом с ним.**
// Ключ — строка, собранная `problem()` из кода проблемы и её предмета, и
// понять, помещение там или тип, можно только по коду. Пока номера были
// уникальны по всем видам, здесь хватало одной таблицы переездов на весь
// объект; со своим счётчиком у каждого вида такой таблицы не существует —
// номер 5 в ключе значил бы и метку, и помещение, и ответ человека уехал бы на
// чужой вопрос. Поэтому вид назван: `ID_KEY_SUBJECTS` — код проблемы →
// **сегменты** его ключа (через `#`) с видом каждого.
//
// Код, которого в таблице нет, не переписывается **вовсе**: промолчать дешевле,
// чем угадать. Цена названа вслух — завёл кто-то новую проверку и забыл строку
// в таблице, и ответ «так и задумано» на её вопрос перенумерацию не переживёт;
// держит это тест (`test/markIds.test.js`: каждый код `strings.problems` обязан
// быть назван здесь).
//
// `null` в сегменте — он не идентификатор: имя знака (`sharedShape:круг#…`),
// имя изображения (`typeViewOffer:<typeId>#<вид>`) и **видимый номер метки**
// (`repeatedNumber:<typeId>#<номер>`). Последний особенно: переносят его свои
// двери — `renumberAccepted` при смыкании и `renumberAcceptedRepeats` при
// слиянии, — а подставь его наравне с идентификатором, и переезд сущности с тем
// же номером увезёт ответ на чужое обозначение (на объекте заказчика в 592
// метки переезд сущности 16 превращал `repeatedNumber:741#16` в `…#5000`).
//
// `{of, by}` в сегменте — список идентификаторов одного вида через
// разделитель. Он **пересортировывается**, а не подставляется на прежние места:
// признак набора собран из отсортированных идентификаторов
// (`sharedShapeSubject`, `closeColorsSubject`), и порядок в нём — часть ключа.
// Подставь номера на прежние места — и ключ принятия перестанет совпадать с
// ключом вопроса: человек получит заново все жёлтые строки, на которые уже
// ответил (на объектах заказчика — 23 из 91), а в списке принятых останется
// столько же записей-сирот. Сортировка здесь та же, что там: `sort()` по
// строкам.
const ID_KEY_SUBJECTS = Object.freeze({
  // Метка: её обозначение, точки, связи, попадание в проём.
  markWithoutType: ["marks"],
  markWithoutScheme: ["marks"],
  markWithoutRoom: ["marks"],
  emptyPoints: ["marks"],
  shortLine: ["marks"],
  commentEmpty: ["marks"],
  controlsMissing: ["marks"],
  controlsChannelMissing: ["marks"],
  controlsChannelBeyond: ["marks"],
  markInOpening: ["marks"],
  // Рекомендации расширенной проверки: метка; у конфликта — ещё вещь.
  checkMissingHeight: ["marks"],
  checkMissingEquipment: ["marks"],
  checkMissingLightControl: ["marks"],
  checkFurnitureOverlap: ["marks", "schemeObjects"],
  checkFurnitureGeometry: ["marks", "schemeObjects"],
  mountingMarkInvalid: ["marks"],
  sensorSectionInvalid: ["marks"],
  curtainMarkIncomplete: ["marks"],
  mountingObjectInvalid: ["schemeObjects"],
  curtainObjectIncomplete: ["schemeObjects"],
  ceilingSchemeInvalid: ["schemes"],
  ceilingOutlineInvalid: ["outlines"],
  openingSectionInvalid: ["openingSections"],
  mountingConnectionInvalid: ["mountingConnections"],
  objectVolumeInvalid: ["objectVolumes"],
  objectMountSectionInvalid: ["objectMountSections"],
  curtainRowInvalid: ["curtainRows"],
  checkMountSectionAccess: ["marks","objectMountSections"],
  checkMountSectionUnknown: ["marks","objectMountSections"],
  checkServiceAccess: ["schemeObjects","objectVolumes"],
  checkServiceUnknown: ["schemeObjects","objectVolumes"],
  checkAirflow: ["schemeObjects","objectVolumes"],
  checkAirflowUnknown: ["schemeObjects","objectVolumes"],

  // Тип справочника.
  duplicateCode: ["markTypes"],
  typeWithoutCategory: ["markTypes"],
  counterBehind: ["markTypes"],
  typeKindMixed: ["markTypes"],
  // Приём заказчика: три светильника под одним обозначением. Второй сегмент —
  // видимый номер метки, не идентификатор.
  repeatedNumber: ["markTypes", null],
  // Знак, под которым сидит несколько типов: сам знак, затем список типов.
  sharedShape: [null, { of: "markTypes", by: "," }],
  // Пара категорий похожего цвета.
  closeColors: [{ of: "categories", by: "+" }],
  // Тип и предложенное ему изображение.
  typeViewOffer: ["markTypes", null],
  // Схема: чертёж без калибровки или без привязки, этаж без точки привязки.
  drawingNotPlaced: ["schemes"],
  drawingNoScale: ["schemes"],
  schemeAnchorMissing: ["schemes"],
  // Контур помещения.
  outlineWithoutScheme: ["outlines"],
  outlineWithoutRoom: ["outlines"],
  shortOutline: ["outlines"],
  // Размещённая единица оборудования.
  placementWithoutEquipment: ["placements"],
  placementWithoutMark: ["placements"],
  placementLinkMissing: ["placements"],
  // Блок меток.
  smallGroup: ["groups"],
  groupAcrossSchemes: ["groups"],
  // Сценарий.
  scenarioDeviceMissing: ["scenarios"],
  scenarioServiceMissing: ["scenarios"],
  bindingServiceMissing: ["logicBindings"],
});

/**
 * Коды проблем, у которых вид сегментов ключа назван. Перечень отдан наружу
 * ради теста полноты: новая проверка `validate` обязана попасть в таблицу,
 * иначе ответы «так и задумано» на её вопрос не переживут перенумерацию.
 */
export const ID_KEY_PROBLEM_CODES = Object.freeze(Object.keys(ID_KEY_SUBJECTS));

function idsMovedKey(key, moveBy) {
  const at = String(key == null ? "" : key).indexOf(":");
  if (at < 0) return key;
  const code = key.slice(0, at);
  const segments = ID_KEY_SUBJECTS[code];
  if (!segments) return key;
  let touched = false;
  const moved = key
    .slice(at + 1)
    .split("#")
    .map((segment, index) => {
      const spec = segments[index];
      const collection = typeof spec === "string" ? spec : spec && spec.of;
      if (!collection) return segment;
      const move = (piece) => {
        const next = moveBy(collection, piece);
        if (next === piece) return piece;
        touched = true;
        return next;
      };
      if (typeof spec === "string") return move(segment);
      const pieces = segment.split(spec.by).map(move);
      pieces.sort();
      return pieces.join(spec.by);
    });
  return touched ? code + ":" + moved.join("#") : key;
}

/**
 * **Объект пронумерован по видам?** — то есть именно так, как нумерует эта
 * сборка (ADR 038): у каждой сущности номер, номера не повторяются **внутри
 * своего вида**, и у каждого непустого вида в объекте стоит свой счётчик.
 *
 * Счётчик в этом вопросе — не придирка к аккуратности, а **единственный
 * признак**, которым объект формата 8 отличается от объекта формата 9. У
 * восьмёрки номера тоже стоят у всех и тоже уникальны внутри вида (они были
 * уникальны по всем видам сразу), и отличить её по самим номерам нечем:
 * «метки начинаются с 117» — примета, а не доказательство. А вот счётчики
 * разные: у восьмёрки один общий `"#id"`, у девятки — `"#marks"`, `"#rooms"` и
 * так далее.
 *
 * Отсюда и тождество, на котором стоит идемпотентность открытия: перенумерация
 * всегда пишет счётчики по видам, значит её итог этот вопрос проходит, значит
 * второе открытие объект не трогает. И обратное: объект, у которого счётчиков
 * нет, перенумеровывается — доказать, что его номера раздавались по видам,
 * нечем, а поверить на слово значит оставить справочник сидеть на номерах
 * меток.
 */
function idsNumberedByKind(project) {
  if (!project || typeof project !== "object") return false;
  const counters = project.counters && typeof project.counters === "object" ? project.counters : {};
  const seen = new Map();
  for (const owner of ID_OWNERS) {
    for (const item of idOwnList(project, owner)) {
      for (const [collection, entity] of idOwnPairs(item, owner)) {
        const number = idNumberOf(entity && entity.id);
        if (number === null) return false;
        let taken = seen.get(collection);
        if (!taken) {
          taken = new Set();
          seen.set(collection, taken);
        }
        if (taken.has(number)) return false;
        taken.add(number);
      }
    }
  }
  // Ни одной сущности — отвечать «пронумерован» не за что: такой объект
  // читается прежней лестницей версий, как читался (`projectFormatVersion`).
  if (seen.size === 0) return false;
  for (const collection of seen.keys()) {
    if (!(Number(counters[idCounterKey(collection)]) > 0)) return false;
  }
  return true;
}

/**
 * **Перенумеровать объект целиком — по видам** (G08, G11, G391).
 *
 * Слова заказчика: «Давай переделаем метки на инкремент, начиная с 1, вместо
 * UUID… Идентификаторы меток мигрируй. Понимаю риск, что в сценариях оно
 * сломается». И поправка таска 251: «у каждого свои идентификаторы. У типов
 * свои, у меток свои, у помещений свои, и все инкремент».
 *
 * **Три входа, и все обязаны работать:**
 *
 *   1. объект поры uuid (формат ≤ 7) — нумеруется сразу по видам, минуя общий
 *      счётчик, которого в сборке больше нет;
 *   2. объект формата 8 с **общими** номерами — перенумеровывается по видам, и
 *      все ссылки с адресами переезжают второй раз: прежний адрес метки — её
 *      прежний номер, новый — её номер в своём виде (`idsAidMoves`);
 *   3. объект, уже пронумерованный по видам, — возвращается **тем же** по
 *      ссылке (`idsNumberedByKind`), и второе открытие его не переписывает.
 *
 * Переписываются **все** идентификаторы и **каждая** ссылка на них: таблица
 * `ID_OWNERS` плюс пять ссылок непростой формы — «чем управляет»
 * (`mark.controls`, где элемент бывает и строкой, и `{id, channel}`), дверь
 * аксессуара (`mark.device.doorId`), дерево блоков сценария, ключи принятых
 * предупреждений (`ID_KEY_SUBJECTS`) и адреса аксессуаров в опциях привязок
 * логики. Пропущенное место — это не «почти перенумеровали», это объект, у
 * которого розетка управляет чужим светильником.
 *
 * **Не переписываются** `project.id`, `project.key` и `scheme.imageId`: это
 * ключи в хранилищах браузера, общих для **всех** объектов (G08.1). Два
 * объекта с номером 1 затёрли бы друг друга, а картинки — чужие подложки.
 *
 * **Ссылка в никуда остаётся ссылкой в никуда, и для числа этого мало.**
 * Значение, которого нет среди прежних идентификаторов **своего вида**, живой
 * сущностью стать не вправе — иначе битая ссылка совпала бы с чьим-то новым
 * номером и ожила чужой. Пока идентификаторы были uuid, довода хватало:
 * «оставить как есть» и означало «в никуда», потому что битый uuid совпасть не
 * мог. На номерах это перестало держаться: перенумерация смыкает дыры, новые
 * номера берутся из того же диапазона, и `markId: "10"` удалённой метки после
 * открытия показывал бы на **живую чужую** метку — сценарий управлял бы не тем
 * прибором, а жёлтая строка про удалённое устройство исчезала бы.
 *
 * Поэтому неизвестная ссылка-**число** гасится: вместо номера встаёт `ID_GONE`.
 * Это по-прежнему строка (значит все проверки, которые спрашивают «а жива ли
 * она» — `scenarioDeviceMissing`, `controlsMissing`, `markWithoutRoom` и
 * прочие, — говорят то же, что говорили), но строка, которой не бывает у
 * сущности. Неизвестное значение, которое числом **не** является (uuid прежней
 * разметки, встроенный тип комментария `COMMENT_TYPE_ID`), проходит насквозь
 * как проходило: совпасть оно не может, и трогать его не за что.
 *
 * **Цена, принятая заказчиком:** адрес аксессуара считается из номера метки, и
 * адреса, вписанные числами прямо в текст его JS-сценариев, после
 * перенумерации указывают в пустоту. Он выбрал это сознательно, отвергнув и
 * сохранение прежних адресов, и список «было → стало»; дом при этом обязан
 * идти, а ненайденный адрес — называться в журнале.
 *
 * `{project, changed, renumbered}` — сколько идентификаторов выдано заново.
 */
export function idsMigrate(project) {
  if (!project || typeof project !== "object") return { project, changed: false, renumbered: 0 };
  if (idsNumberedByKind(project)) {
    // Нумеровать нечего — осталось довести счётчики видов до занятых номеров,
    // если какой-то отстал (объект из ссылки, слитый из двух). Не отстал ни
    // один — **тот же** объект: ни правки, ни шага истории эта тишина не стоит.
    let counters = null;
    for (const [collection, floor] of idFloors(project)) {
      const key = idCounterKey(collection);
      if ((Number(project.counters[key]) || 0) >= floor) continue;
      if (!counters) counters = { ...project.counters };
      counters[key] = floor;
    }
    if (!counters) return { project, changed: false, renumbered: 0 };
    return { project: { ...project, counters }, changed: true, renumbered: 0 };
  }

  // Номера выдаются с единицы **в каждом виде**: прежние не сохраняются ни
  // одного, и метки получают 1…N подряд независимо от того, сколько типов в
  // справочнике.
  const mints = new Map();
  const maps = new Map();
  let renumbered = 0;
  for (const owner of ID_OWNERS) {
    for (const item of idOwnList(project, owner)) {
      for (const [collection, entity] of idOwnPairs(item, owner)) {
        const was = entity && entity.id;
        if (was == null || was === "") continue;
        let map = maps.get(collection);
        if (!map) {
          map = new Map();
          maps.set(collection, map);
        }
        if (map.has(was)) continue;
        const fresh = (mints.get(collection) || 0) + 1;
        mints.set(collection, fresh);
        map.set(was, String(fresh));
        renumbered += 1;
      }
    }
  }
  // Нумеровать было нечего вовсе (пустой объект, собранный руками): правкой
  // это не является.
  if (renumbered === 0) return { project, changed: false, renumbered: 0 };

  // Таблицы полны — здесь в них каждый идентификатор объекта, и неизвестное
  // число гасится (`whole`).
  const patch = idsRewrite(project, maps, idsAidMoves(project, maps.get("marks")), true);
  const counters = { ...project.counters };
  // Общий счётчик — надгробие (ADR 030): он отвечал за все виды сразу, и
  // оставить его значило бы хранить в объекте число, по которому ничего не
  // выдаётся, да ещё и путающее сборку в вопросе «какой это формат».
  delete counters[ID_COUNTER_SHARED_KEY];
  for (const [collection, last] of mints) counters[idCounterKey(collection)] = last;
  patch.counters = counters;
  return { project: { ...project, ...patch }, changed: true, renumbered };
}

// ——— адрес аксессуара в опциях привязки логики ——————————————————————————
//
// **Пятая ссылка непростой формы, и единственная, которая ссылается не
// идентификатором.** Логический сценарий хаба сам собирает список устройств из
// адресов (`getUUID`: аксессуар `aid`, сервис `aid.sid`, характеристика
// `aid.sid.cid`), человек выбирает строку в окне «Опции», и выбранный **адрес
// строкой** ложится в `logicBindings[].options`. В объектах заказчика это
// живые ссылки: тринадцать адресов на четыре объекта — датчики движения,
// ручное управление, датчики влажности, «не трогать этот аксессуар».
//
// Перенумерация меняет `aid` (он и есть номер метки, ADR 012 + таск 04),
// поэтому адрес в опциях обязан переехать вместе с меткой. Не переедет — дом
// пойдёт, но сценарий «включать свет по датчику» датчика не найдёт, и человек
// об этом узнает не сразу: отличить «датчик не привязан» от «привязан не туда»
// на глаз нельзя.
//
// В **текстах** сценариев адреса трогать не надо: разбор объектов заказчика
// показал, что числами там стоят только константы (`100000`, `86400000`) и
// адреса в комментариях. Цена, принятая заказчиком, относится именно к текстам:
// адрес, вписанный рукой в исходник, после перенумерации указывает в пустоту, и
// об этом говорит журнал.
const ID_ADDRESS_RE = /^([0-9]+)((?:\.[0-9]+){0,2})$/;

// Адрес аксессуара, каким его считала сборка **до** номеров: FNV-1a по строке
// `mark.id` в диапазон 100000000…999999999, совпадения разведены пробой вверх
// по кольцу в порядке id (`deviceAid`/`deviceAidsOf` в `sim/home.js` до таска
// 04). Надгробие: ничего, кроме миграции, этого счёта больше не знает и знать
// не должно — но без него адреса в опциях готового объекта не переселить, а
// заказчик их не вписывал руками, их выбрала сборка.
const ID_LEGACY_AID_MIN = 100000000;
const ID_LEGACY_AID_MAX = 999999999;
const ID_LEGACY_AID_TEXT = new TextEncoder();

function idsLegacyAid(markId) {
  let hash = 0x811c9dc5;
  for (const byte of ID_LEGACY_AID_TEXT.encode(String(markId))) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return ID_LEGACY_AID_MIN + (hash % (ID_LEGACY_AID_MAX - ID_LEGACY_AID_MIN + 1));
}

function idsLegacyAids(project) {
  const ids = (Array.isArray(project.marks) ? project.marks : [])
    .map((mark) => mark && mark.id)
    .filter((id) => typeof id === "string")
    .sort();
  const taken = new Set();
  const aids = new Map();
  for (const id of ids) {
    if (aids.has(id)) continue;
    let aid = idsLegacyAid(id);
    while (taken.has(aid)) aid = aid === ID_LEGACY_AID_MAX ? ID_LEGACY_AID_MIN : aid + 1;
    taken.add(aid);
    aids.set(id, aid);
  }
  return aids;
}

/**
 * Переезд адресов: `Map<было, стало>` строками, по переезду **меток**.
 *
 * Берётся из таблицы переездов **меток** и ниоткуда больше: `aid` — номер
 * метки, и переезд стены с номера 17 не вправе задеть адрес `17.13.15`. Со
 * своим счётчиком у каждого вида это стало не осторожностью, а условием: стена
 * 17 в объекте есть почти всегда.
 *
 * **Прежний адрес метки считается двумя рецептами, и оба — надгробия:**
 *
 *   — был у метки **номер** (объект формата 8, общий счётчик) — адресом был сам
 *     этот номер: 117, 118, … Так адреса стоят в объектах заказчика, которые
 *     он уже открывал прод-сборкой;
 *   — был **uuid** (формат ≤ 7) — адресом был хэш `idsLegacyAid`.
 *
 * Новый адрес — всегда номер метки в своём виде. Поэтому у объекта формата 8
 * адреса в опциях привязок переезжают **второй раз** — с общего номера на свой;
 * заказчик их не вписывал руками, их выбрала сборка, и переселить их обязана
 * она же.
 */
function idsAidMoves(project, markMoves) {
  const moves = new Map();
  if (!markMoves || markMoves.size === 0) return moves;
  let legacy = null;
  for (const mark of Array.isArray(project.marks) ? project.marks : []) {
    const was = mark && mark.id;
    const now = markMoves.get(was);
    if (now === undefined || idNumberOf(now) === null) continue;
    const from = idNumberOf(was);
    if (from !== null) {
      moves.set(String(from), String(idNumberOf(now)));
      continue;
    }
    if (legacy === null) legacy = idsLegacyAids(project);
    const old = legacy.get(was);
    if (old !== undefined) moves.set(String(old), String(idNumberOf(now)));
  }
  return moves;
}

// Один адрес: переезжает **аксессуарная** часть, сервис и характеристика
// остаются своими номерами (они считаются из профиля и перенумерации не
// касаются). Значение не похоже на адрес — то же значение.
//
// `gone` — метки объекта **были пронумерованы**, то есть аксессуарная часть
// адреса и номер метки жили в одном числовом пространстве. Тогда адрес, чьего
// аксессуара в таблице переездов нет, называет метку, которой в объекте нет, и
// оставить его числом нельзя: смыкание дыр подведёт под это число живую метку,
// и сценарий станет управлять чужим прибором молча. Гасим: вместо
// аксессуарной части встаёт `ID_GONE`, и дом честно скажет `hubAddressMissing`
// — ровно то, что он говорил до открытия.
//
// У объекта поры uuid адресами были девятизначные хэши, и короткое число в
// опциях адресом не являлось вовсе — там гасить нечего и нельзя.
function idsMovedAddress(value, aids, gone) {
  if (typeof value !== "string") return value;
  const match = ID_ADDRESS_RE.exec(value);
  if (!match) return value;
  const moved = aids.get(match[1]);
  if (moved !== undefined) return moved + match[2];
  return gone ? ID_GONE + match[2] : value;
}

/**
 * **Движок перенумерации: один проход по объекту, таблица на каждый вид.**
 * Отдаёт патч — только те коллекции, которые есть у объекта (пустых полей
 * старому объекту не дописывается, G68).
 *
 * `maps` — `Map<вид, Map<было, стало>>`, где вид назван по таблице `ID_OWNERS`;
 * `aids` — переезд адресов аксессуаров для опций привязок логики
 * (`idsAidMoves`). Таблицы «без вида» здесь нет и быть не может: номера свои у
 * каждого вида, и одна общая таблица увезла бы помещение 5 вместе с меткой 5.
 *
 * `whole` — **таблицы полны**: в них лежит каждый идентификатор объекта, и
 * значит значение, которого в своей таблице нет, не называет ни одной живой
 * сущности. Так зовёт `idsMigrate`, и только тогда неизвестное число гасится
 * (`ID_GONE`): иначе оно совпало бы с чьим-то новым номером и ожило чужим.
 * `idsReplace` называет лишь несколько переездов, её таблицы неполны, и гасить
 * по ним нельзя — там «нет в таблице» значит «не переезжает».
 *
 * Двух таких проходов в сборке быть не должно: `idsMigrate` зовёт его на весь
 * объект, `idsReplace` — на поимённо названные номера, и переписывают они
 * одно и то же место.
 */
function idsRewrite(project, maps, aids, whole) {
  const moveBy = (collection, value) => {
    const map = maps.get(collection);
    const moved = map ? map.get(value) : undefined;
    if (moved !== undefined) return moved;
    // Вид назван, значения в его таблице нет — ссылка в никуда. Число гасим,
    // всё прочее (uuid прежней разметки, встроенный `COMMENT_TYPE_ID`)
    // оставляем: совпасть с новым номером оно не может.
    return whole && idNumberOf(value) !== null ? ID_GONE : value;
  };
  const patch = {};
  for (const owner of ID_OWNERS) {
    const list = idOwnList(project, owner);
    if (list.length === 0) continue;
    patch[owner.key] = list.map((item) => {
      const fresh = { ...item, id: moveBy(owner.key, item.id) };
      for (const [field, collection] of Object.entries(owner.refs || {})) {
        if (!Object.prototype.hasOwnProperty.call(item, field) || item[field] == null) continue;
        fresh[field] = moveBy(collection, item[field]);
      }
      for (const [field, collection] of Object.entries(owner.lists || {})) {
        if (!Array.isArray(item[field])) continue;
        fresh[field] = item[field].map((value) => moveBy(collection, value));
      }
      for (const [path, collection] of Object.entries(owner.paths || {})) {
        Object.assign(fresh, routingMovePath(fresh, path.split("."), collection, moveBy));
      }
      // Ряды и дополнительные места содержат номера кабелей как значения и
      // ключи карты. Их нужно переносить вместе с кабелями; потерянные ключи
      // сохраняем с префиксом, чтобы они не совпали с новым номером.
      if (owner.key === "routingSegments" && item.layout) {
        const layout = { ...item.layout };
        if (Array.isArray(layout.rows)) layout.rows = layout.rows.map(row => Array.isArray(row) ? row.map(id => moveBy("routingCables", id)) : row);
        if (layout.extraBeforeMm && typeof layout.extraBeforeMm === "object" && !Array.isArray(layout.extraBeforeMm)) {
          const entries = [];
          const used = new Set();
          for (const [id, value] of Object.entries(layout.extraBeforeMm)) {
            let moved = moveBy("routingCables", id);
            if (moved === ID_GONE && id !== ID_GONE || used.has(moved)) moved = "orphan:" + id;
            while (used.has(moved)) moved = "orphan:" + moved;
            used.add(moved);
            entries.push([moved, value]);
          }
          layout.extraBeforeMm = Object.fromEntries(entries);
        }
        fresh.layout = layout;
      }
      if (owner.nested && Array.isArray(item[owner.nested])) {
        fresh[owner.nested] = fresh[owner.nested].map((child) => ({
          ...child,
          id: moveBy(owner.nestedKey, child.id),
        }));
      }
      return fresh;
    });
  }

  for (const kind of ["marks","schemeObjects"]) if (patch[kind]) patch[kind]=patch[kind].map(row=>mountingMoveRecord(row,moveBy));
  if(patch.routingNodes)patch.routingNodes=patch.routingNodes.map(n=>({...n,...(n.host?.connectionPointId!=null?{host:{...n.host,connectionPointId:moveBy("mountingConnections",n.host.connectionPointId)}}:{}),...(n.ports?{ports:n.ports.map(p=>p.connectionPointId!=null?{...p,connectionPointId:moveBy("mountingConnections",p.connectionPointId)}:p)}:{})}));
  if (patch.routingReports) patch.routingReports = patch.routingReports.map(report => {
    const next = routingReportReferences(report, moveBy);
    if (report.kind === "electrical") return next;
    if (report.kind === "ledSupply") return next;
    if (!report.inputSnapshot || typeof report.inputSnapshot !== "object") return next;
    return { ...next, inputSnapshot: { ...report.inputSnapshot, ...idsRewrite(report.inputSnapshot, maps, null, whole), ...(next.inputSnapshot?.terminals?{terminals:next.inputSnapshot.terminals}:{}) } };
  });
  if (project.routingSettings) patch.routingSettings = routingMovePath(project.routingSettings, ["floorDatums", "*", "schemeId"], "schemes", moveBy);
  if (patch.markTypes) patch.markTypes = patch.markTypes.map(type => routingMovePath(type, ["routingPreset", "profileId"], "routingProfiles", moveBy));

  // «Чем управляет» и дверь аксессуара — внутри метки, поимённо: элемент
  // списка связей бывает и строкой, и `{id, channel}`, и пересборка его из
  // одних идентификаторов теряла бы канал.
  if (Array.isArray(patch.marks)) {
    patch.marks = patch.marks.map((mark) => {
      const fresh = { ...mark };
      if (Array.isArray(mark.controls)) {
        fresh.controls = mark.controls.map((item) =>
          typeof item === "string"
            ? moveBy("marks", item)
            : item && typeof item === "object"
              ? { ...item, id: moveBy("marks", item.id) }
              : item,
        );
      }
      if (deviceObject(mark.device) && mark.device.doorId) {
        fresh.device = { ...mark.device, doorId: moveBy("openings", mark.device.doorId) };
      }
      return fresh;
    });
  }

  // Дерево блоков сценария: `markId` и `scenarioId` на любой глубине. Вид
  // называет имя поля, а переезд (и гашение неизвестного числа) идёт той же
  // дверью, что у всех остальных ссылок.
  if (Array.isArray(patch.scenarios)) {
    const kinds = { markId: "marks", scenarioId: "scenarios" };
    patch.scenarios = patch.scenarios.map((scenario) =>
      scenario && scenario.kind === "block" && scenario.targets
        ? { ...scenario, targets: idsMovedTree(scenario.targets, kinds, moveBy) }
        : scenario,
    );
  }

  // Опции привязки логики: выбранный человеком **адрес аксессуара** строкой.
  // Переезжает аксессуарная часть адреса; остальные опции (числа, выключатели,
  // имена) остаются как есть.
  if (Array.isArray(patch.logicBindings) && aids && aids.size > 0) {
    // Гасить неизвестный адрес можно только там, где он и был номером метки:
    // у объекта, чьи метки пронумерованы, и при полных таблицах.
    const gone = Boolean(whole) && (project.marks || []).some((mark) => idNumberOf(mark && mark.id) !== null);
    patch.logicBindings = patch.logicBindings.map((binding) => {
      if (!deviceObject(binding) || !deviceObject(binding.options)) return binding;
      let options = binding.options;
      for (const [key, value] of Object.entries(binding.options)) {
        const moved = idsMovedAddress(value, aids, gone);
        if (moved === value) continue;
        if (options === binding.options) options = { ...binding.options };
        options[key] = moved;
      }
      return options === binding.options ? binding : { ...binding, options };
    });
  }

  // Принятые предупреждения: ответ «так и задумано» привязан к ключу, а в ключе
  // стоят идентификаторы. Не перепиши их — и человек получил бы заново весь
  // список вопросов, на которые уже ответил. Вид каждого сегмента ключа назван
  // кодом проблемы (`ID_KEY_SUBJECTS`): по значению его теперь не угадать.
  const accepted = acceptedOf(project);
  if (accepted.length > 0 && maps.size > 0) {
    patch.accepted = accepted.map((record) => {
      const key = idsMovedKey(record.key, moveBy);
      return key === record.key ? record : { ...record, key };
    });
  }
  return patch;
}

/**
 * **Переселить названные номера внутри объекта**: `{project, changed}`.
 *
 * Дверь для слияния. Два участника работают от **одних** счётчиков, и, поставив
 * каждый свою метку, оба получают один номер: уникальность номера держится
 * счётчиком объекта, а счётчики у разошедшихся копий одни. Сложи такие копии по
 * `id` — и метка напарника молча исчезнет, слившись с нашей. Поэтому одна из
 * двух сущностей переезжает на свободный номер, и переезжает **со всеми**
 * ссылками на себя: тем же проходом, которым нумерует `idsMigrate`.
 *
 * Номер человеку не виден (видно обозначение, а оно остаётся), поэтому переезд
 * идёт молча и в отчёт слияния не попадает — в отличие от **номера метки**,
 * который виден и о котором слияние говорит вслух.
 *
 * `moves` — замены, **названные по видам**: `{marks: {было: стало}, rooms: …}`
 * или `Map<вид, Map<было, стало>>`. Вид называет вызывающий, и это не
 * формальность: со своим счётчиком у каждого вида (ADR 038) помещение 5 и метка
 * 5 в объекте живут одновременно, и одна таблица на все виды увезла бы обоих.
 * Вид, которого нет в `ID_OWNER_KEYS`, не спрашивается ни разу — такая замена
 * просто не случится.
 *
 * Нечего переселять — **тот же** объект по ссылке.
 */
export function idsReplace(project, moves) {
  if (!project || typeof project !== "object") return { project, changed: false };
  const source = moves instanceof Map ? moves.entries() : Object.entries(moves || {});
  const maps = new Map();
  for (const [collection, table] of source) {
    const pairs = table instanceof Map ? [...table] : Object.entries(table || {});
    const map = new Map();
    for (const [was, now] of pairs) if (was !== now && now != null) map.set(was, now);
    if (map.size > 0) maps.set(collection, map);
  }
  if (maps.size === 0) return { project, changed: false };
  return {
    project: { ...project, ...idsRewrite(project, maps, idsAidMoves(project, maps.get("marks")), false) },
    changed: true,
  };
}

/**
 * Умолчания размеров доходят до справочника, заведённого раньше них.
 *
 * Размеры у типов появились в таске 139 — но **в шаблоне**, то есть достались
 * только новому объекту. У заказчика справочник собран давно: сорок девять
 * своих типов, и ни у одного нет `sizes`. Наследование при этом исправно —
 * наследовать нечего, и в карточке метки размеров не видно (дефект D28).
 *
 * Поэтому типу без размеров они проставляются по шаблону: сперва **по коду**
 * («Т», «Р», «В» — коды заказчика совпадают со стартовыми), потом **по форме
 * знака**, как это сделано у изображений объектов. Не нашлось ни там, ни там —
 * поле остаётся пустым: выдумывать размер вещи, которую мы не узнали, нельзя.
 *
 * Трогается **только справочник**: метки не получают ни одного нового поля,
 * и записанное у типа число продолжает следовать за правкой умолчания.
 */
export function fillTypeSizes(project) {
  if (!project || !Array.isArray(project.markTypes)) return { project, changed: false, filled: 0 };
  const byCode = new Map();
  const byShape = new Map();
  for (const item of TEMPLATE_TYPES) {
    if (!item.sizes) continue;
    if (item.code && !byCode.has(item.code)) byCode.set(item.code, item.sizes);
    if (item.shape && !byShape.has(item.shape)) byShape.set(item.shape, item.sizes);
  }
  let filled = 0;
  const markTypes = project.markTypes.map((type) => {
    const known = typeSizes(type);
    if (MARK_DIMENSION_FIELDS.some((field) => known[field] !== null)) return type;
    const source = byCode.get(type.code) || (type.shape ? byShape.get(type.shape) : null);
    if (!source) return type;
    filled += 1;
    return { ...type, sizes: { ...source } };
  });
  if (filled === 0) return { project, changed: false, filled: 0 };
  return { project: { ...project, markTypes }, changed: true, filled };
}

export function migrateCommentType(project) {
  if (!project || !Array.isArray(project.markTypes)) return { project, changed: false, moved: 0 };
  const own = project.markTypes.filter((type) => type.kind === MARK_KIND_COMMENT);
  if (own.length === 0) return { project, changed: false, moved: 0 };
  const ids = new Set(own.map((type) => type.id));
  const marks = Array.isArray(project.marks) ? project.marks : [];
  const count = (typeId) => marks.filter((mark) => mark.typeId === typeId).length;
  // Главный — тот, на котором больше меток: его код и переезжает. При равенстве
  // выигрывает первый в справочнике, чтобы ответ не зависел от порядка обхода.
  const main = own.reduce((best, type) => (count(type.id) > count(best.id) ? type : best), own[0]);
  const next = { ...project };
  let moved = 0;
  next.marks = marks.map((mark) => {
    if (!ids.has(mark.typeId)) return mark;
    moved += 1;
    return { ...mark, typeId: COMMENT_TYPE_ID };
  });
  next.markTypes = project.markTypes.filter((type) => !ids.has(type.id));
  // Категория уходит только вместе с последним своим типом: заведи пользователь
  // в «Комментариях» что-то своё — категория останется ему.
  const orphan = new Set(own.map((type) => type.categoryId));
  for (const type of next.markTypes) orphan.delete(type.categoryId);
  next.categories = (project.categories || []).filter((category) => !orphan.has(category.id));
  const code = String(main.code || "").trim();
  if (code && code !== COMMENT_TYPE_CODE) next.commentCode = code;
  return { project: next, changed: true, moved };
}

// ——— знак «РП»: трапеция шаблона → круг со срезом ————————————————————————
//
// Код типа и два знака — ровно те три слова, из которых сложено условие ниже.
// Выписаны они здесь, а не в строку условия, чтобы следующий, кто прочтёт
// миграцию, увидел: других кодов и других знаков она не касается.
const VACUUM_TYPE_CODE = "РП";
const VACUUM_SHAPE_WAS = "trapezoid-bar";
const VACUUM_SHAPE_NOW = "circle-cut";

/**
 * Знак робота-пылесоса у готового объекта: трапеция шаблона → круг со срезом
 * (таск 280, требование G414).
 *
 * Таск 270 сменил знак «РП» **в шаблоне** (`defaultTemplate`): круглый предмет
 * получил круглый знак `circle-cut`, а трапеция с чертой осталась в палитре
 * тому, чему она и положена (зонт вытяжки, луч проектора, поддон осушителя).
 * До размеченного объекта правка шаблона не доезжает — справочник копируется
 * при создании и дальше живёт сам, — и у заказчика «РП» остался трапецией во
 * всех четырёх объектах. На вопрос «трогать ли готовые» ответ 2026-11-10 —
 * «Да», то есть точечная миграция при открытии; заказчик предупреждён, что
 * легенда его объектов изменится.
 *
 * **Условие узкое нарочно**, и каждое из трёх слов в нём — ответ «не лезь,
 * куда не просили»:
 *
 *   1. **код ровно `РП`.** У другого кода трапеция не наследство этого
 *      шаблона, а чей-то выбор — хоть у вытяжки, хоть у типа, заведённого
 *      руками.
 *   2. **знак ровно `trapezoid-bar`** — тот самый, что доставался от шаблона.
 *      Уже круглый не трогается (менять нечего, миграция идемпотентна), и
 *      любой другой выбранный знак — тоже: человек на этот вопрос ответил.
 *   3. **своего изображения не названо** (`typeObjectView`, то есть ни `view`,
 *      ни `icon` прежнего формата). Назвал человек изображение — он этот тип
 *      **уже правил руками**, и трапеция у него не наследство, а выбор; мы его
 *      не перетолковываем. Это же — дверь наружу для того, кто захочет
 *      трапецию вернуть: знак рукой в справочнике миграция вернула бы на
 *      следующем открытии, а знак вместе с названным изображением — её
 *      условие, и больше она к этому типу не придёт.
 *
 * **Меняется ровно знак.** Ни одна метка не трогается: знак живёт у типа (у
 * метки своего нет вовсе), изображение `vacuum` реестр отдаёт обоим знакам
 * (`objectViews/things.js`, G68 таска 270) — поэтому робот на развёртке и тело
 * в объёме остаются теми же, — а номера, подписи и точки не при чём.
 *
 * **Молча — и это решение, а не недоделка.** Журнала правок объекта в сборке
 * нет: миграции нарочно не трогают ни `updatedAt`, ни шаг истории, иначе
 * открытие объекта выглядело бы правкой. Единственное, чем сборка умеет
 * сказать слово о состоянии объекта, — панель предупреждений, но она живёт на
 * отметке принятия **в самом объекте**, то есть сменила бы не только знак, а
 * этого таск не разрешает. Невидимой смена при этом не становится: круглый
 * знак стоит в легенде, на плане и в карточке типа — ровно там, где рука
 * вернёт трапецию, если заказчик её захочет.
 *
 * Нечего менять — **тот же** объект по ссылке, как у всех миграций рядом (G68).
 */
export function migrateVacuumShape(project) {
  if (!project || !Array.isArray(project.markTypes)) return { project, changed: false, fixed: 0 };
  let fixed = 0;
  const markTypes = project.markTypes.map((type) => {
    if (!type || type.code !== VACUUM_TYPE_CODE || type.shape !== VACUUM_SHAPE_WAS) return type;
    if (typeObjectView(type)) return type;
    fixed += 1;
    return { ...type, shape: VACUUM_SHAPE_NOW };
  });
  if (fixed === 0) return { project, changed: false, fixed: 0 };
  return { project: { ...project, markTypes }, changed: true, fixed };
}

/**
 * Типы, вид которых не выведен, а угадан: показываются одним списком на правку.
 * Пусто — список не показывается вовсе, и это обычный случай размеченного
 * объекта.
 */
export function typeKindReview(project) {
  const rows = [];
  for (const type of (project && project.markTypes) || []) {
    if (!type.kindGuessed) continue;
    rows.push({
      typeId: type.id,
      code: type.code,
      name: type.name,
      kind: MARK_KINDS.includes(type.kind) ? type.kind : "point",
      reason: type.kindGuessed === "mixed" ? "mixed" : "noMarks",
    });
  }
  return rows;
}

/**
 * Список закрыт — больше не показывается. Отметка живёт в самом объекте, а не
 * в настройках браузера: файл переедет на другую машину вместе с ней.
 */
export function closeTypeKindReview(project) {
  if (!project || !Array.isArray(project.markTypes)) return { project };
  if (!project.markTypes.some((type) => type.kindGuessed)) return { project };
  const markTypes = project.markTypes.map((type) => {
    if (!type.kindGuessed) return type;
    const next = { ...type };
    delete next.kindGuessed;
    return next;
  });
  return { project: withProject(project, { markTypes }) };
}

// Цвет — всегда у категории; форма у типа, если задана, иначе у категории.
export function styleOf(project, typeId) {
  const type = findType(project, typeId);
  const category = type ? findCategory(project, type.categoryId) : null;
  return {
    color: category ? category.color : FALLBACK_COLOR,
    shape: (type && type.shape) || (category && category.shape) || "circle",
    // Пунктир — свойство обозначения, а не отдельной метки: по нему легенда и
    // отличает условную линию от трека.
    lineStyle: (type && type.lineStyle) || (category && category.lineStyle) || "solid",
  };
}

// ——— оборудование ————————————————————————————————————————————————————
//
// Две разные вещи, и заказчик их разделил сам. Модель — это товар в справочнике
// объекта: «Shelly 1PM», одна модель стоит на многих метках, и по ней считается
// закупка. Размещённая единица — «одна штука тут»: модель, метка места и связи
// с другими метками (реле стоит в щите, а связано со светильниками и
// выключателем). Поля модели — только то, чем заказывают: название,
// производитель, артикул.

// ——— типы оборудования ————————————————————————————————————————————————
//
// Свой справочник, не тот, что у меток. Слова заказчика: «для оборудования
// добавь поле Тип, которое можно расширять, но по умолчанию добавь все что
// есть по меткам, а так же всё, что может применяться в умном доме».
//
// Два справочника, а не один, потому что они отвечают на разные вопросы. Тип
// метки — чем точка обозначена на плане: у него есть код, цвет, форма и
// номер. Тип оборудования — что за железка куплена: реле на четыре канала и
// блок питания на плане не помечаются ничем, а закупаются и ставятся в щит.
// Свести их в один справочник значило бы завести «тип метки без метки».
//
// Стартовый набор — две части: то, что размечено метками (светильники,
// розетки, датчики, климат, сеть), и начинка щита с обвязкой. Живёт он в
// шаблоне и копируется в объект при создании: дальше объект правит свой
// справочник сам, и правка шаблона до него больше не доезжает — ровно как у
// типов меток.
const TEMPLATE_EQUIPMENT_TYPES = [
  // Размечается меткой на плане.
  "spot",
  "lamp",
  "strip",
  "track",
  "switchUnit",
  "socket",
  "breezer",
  "conditioner",
  "wifi",
  "ethernet",
  "motion",
  "opening",
  "leak",
  "smoke",
  "climate",
  "waterValve",
  // Ставится, но меткой на плане не помечается: щит и обвязка.
  "relay1",
  "relay2",
  "relay3",
  "relay4",
  "dimmer",
  "ledSingle",
  "ledRgb",
  "ledRgbw",
  "ledCct",
  "power",
  "button",
  "scenePanel",
  "gateway",
  "hub",
  "module",
  "curtainDrive",
  "thermostat",
  "irBlaster",
  "netSwitch",
  "router",
  "breaker",
  "rcd",
  "contactor",
  "enclosure",
];

// Свежие номера на каждый вызов — как у `defaultTemplate`: два объекта не
// должны делить id справочника. Номера свои внутри шаблона; попав в объект,
// они раздаются заново его счётчиком.
export function equipmentTypeTemplate() {
  const mint = templateMint();
  return TEMPLATE_EQUIPMENT_TYPES.map((key, index) => ({
    id: mint("equipmentTypes"),
    name: strings.equipmentTypes[key] || key,
    order: index,
  }));
}

// Справочник объекта прежнего формата пуст — это не ошибка: тип у единицы
// необязателен, и старый объект открывается как раньше.
function equipmentTypesOf(project) {
  return project && Array.isArray(project.equipmentTypes) ? project.equipmentTypes : [];
}

export function equipmentTypesInOrder(project) {
  return equipmentTypesOf(project)
    .map((item, index) => ({ item, order: item.order == null ? index : item.order, index }))
    .sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order))
    .map((entry) => entry.item);
}

export function findEquipmentType(project, typeId) {
  if (!typeId) return null;
  return equipmentTypesOf(project).find((item) => item.id === typeId) || null;
}

export function addEquipmentType(project, { name } = {}) {
  const mint = idMint(project);
  const item = { id: mint.next("equipmentTypes"), name: normalizeName(name), order: equipmentTypesOf(project).length };
  return {
    project: withProject(project, {
      equipmentTypes: [...equipmentTypesOf(project), item],
      counters: mint.counters,
    }),
    equipmentType: item,
  };
}

export function updateEquipmentType(project, typeId, patch = {}) {
  const current = findEquipmentType(project, typeId);
  if (!current) throw modelError("equipmentTypeNotFound");
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "order")) next.order = patch.order;
  const equipmentTypes = equipmentTypesOf(project).map((item) => (item.id === typeId ? next : item));
  return { project: withProject(project, { equipmentTypes }), equipmentType: next };
}

// Сколько моделей этого типа — и заодно ответ, можно ли тип удалить.
export function equipmentTypeUsage(project, typeId) {
  return equipmentOf(project).filter((item) => item.typeId === typeId).length;
}

// Тип с моделями не удаляется молча: иначе у модели осталась бы ссылка в
// никуда, и в таблице она читалась бы как «тип не заполнен».
export function deleteEquipmentType(project, typeId) {
  const item = findEquipmentType(project, typeId);
  if (!item) throw modelError("equipmentTypeNotFound");
  const used = equipmentTypeUsage(project, typeId);
  if (used > 0) throw modelError("equipmentTypeInUse", { name: item.name, count: used });
  const equipmentTypes = equipmentTypesOf(project)
    .filter((entry) => entry.id !== typeId)
    .map((entry, index) => ({ ...entry, order: index }));
  return { project: withProject(project, { equipmentTypes }), deleted: item };
}

function equipmentOf(project) {
  return project && Array.isArray(project.equipment) ? project.equipment : [];
}

function placementsOf(project) {
  return project && Array.isArray(project.placements) ? project.placements : [];
}

export function equipmentInOrder(project) {
  return equipmentOf(project)
    .map((item, index) => ({ item, order: item.order == null ? index : item.order, index }))
    .sort((a, b) => (a.order === b.order ? a.index - b.index : a.order - b.order))
    .map((entry) => entry.item);
}

export function findEquipment(project, equipmentId) {
  return equipmentOf(project).find((item) => item.id === equipmentId) || null;
}

export function findPlacement(project, placementId) {
  return placementsOf(project).find((item) => item.id === placementId) || null;
}

function requireEquipment(project, equipmentId) {
  const item = findEquipment(project, equipmentId);
  if (!item) throw modelError("equipmentNotFound");
  return item;
}

function requirePlacement(project, placementId) {
  const item = findPlacement(project, placementId);
  if (!item) throw modelError("placementNotFound");
  return item;
}

// Необязательное поле — пустая строка, а не «иногда undefined»: его печатают
// в таблице закупки.
function equipmentText(value) {
  return String(value == null ? "" : value).trim();
}

// Тип у модели необязателен, и пустой тип — не ошибка: у единиц, заведённых до
// появления справочника, его нет вовсе. Ссылка в никуда сюда не проходит:
// несуществующий тип превращается в пустой, а не остаётся висеть.
function equipmentTypeRef(project, value) {
  const id = value == null ? "" : String(value);
  return id && findEquipmentType(project, id) ? id : "";
}

export function addEquipment(project, { name, vendor, code, typeId } = {}) {
  const mint = idMint(project);
  const item = {
    id: mint.next("equipment"),
    name: normalizeName(name),
    vendor: equipmentText(vendor),
    code: equipmentText(code),
    typeId: equipmentTypeRef(project, typeId),
    order: equipmentOf(project).length,
  };
  return {
    project: withProject(project, { equipment: [...equipmentOf(project), item], counters: mint.counters }),
    equipment: item,
  };
}

export function updateEquipment(project, equipmentId, patch = {}) {
  const current = requireEquipment(project, equipmentId);
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "name")) next.name = normalizeName(patch.name);
  if (Object.prototype.hasOwnProperty.call(patch, "vendor")) next.vendor = equipmentText(patch.vendor);
  if (Object.prototype.hasOwnProperty.call(patch, "code")) next.code = equipmentText(patch.code);
  if (Object.prototype.hasOwnProperty.call(patch, "typeId")) next.typeId = equipmentTypeRef(project, patch.typeId);
  if (Object.prototype.hasOwnProperty.call(patch, "order")) next.order = patch.order;
  const equipment = equipmentOf(project).map((item) => (item.id === equipmentId ? next : item));
  return { project: withProject(project, { equipment }), equipment: next };
}

// Тип единицы читают только отсюда: у модели из старого файла поля нет вовсе,
// а ссылка могла остаться от типа, которого уже нет.
export function equipmentTypeOf(project, equipmentId) {
  const item = findEquipment(project, equipmentId);
  return item ? findEquipmentType(project, item.typeId) : null;
}

// ——— поиск модели ——————————————————————————————————————————————————————
//
// Окно выбора ищет так же, как окно выбора типа метки: строка совпадает с
// названием, производителем или артикулом, точное совпадение идёт первым.
// Правило поиска живёт здесь, а не в панели: разойдись они — Enter в окне
// брал бы не ту строку, что стоит первой.
//
// Совпадение — с начала слова (`queryHit`, находка 7), одним правилом со
// всеми окнами. Серединой артикула искать нельзя по той же причине, по
// которой нельзя серединой названия: «12» подняло бы всё, где эти цифры
// встретились, а Enter берёт первую строку. Начало слова у артикула живое:
// у «ABB 2CKA001» запрос «2cka» находит его, а разделитель внутри артикула
// («GW-1234») делит его на слова и находится оба куска.
function equipmentMatches(item, needle) {
  if (!needle) return true;
  return [item.name, item.vendor, item.code].some((value) => queryHit(String(value || "").toLowerCase(), needle));
}

function equipmentExactRank(item, needle) {
  if (!needle || !item) return 0;
  const name = String(item.name || "").toLowerCase();
  if (name === needle) return 3;
  if (String(item.code || "").toLowerCase() === needle) return 2;
  return name.startsWith(needle) ? 1 : 0;
}

/**
 * Модели под фильтр окна выбора. `query` — строка поиска, `typeId` — тип
 * («» — любой), `vendor` — производитель как он записан у модели («» — любой,
 * причём модели без производителя отбираются пустой строкой отдельным
 * признаком `noVendor`).
 *
 * Порядок: точное совпадение первым, дальше порядок справочника — тот же, что
 * в таблице закупки, чтобы список не перетасовывался от одной буквы.
 */
export function searchEquipment(project, { query, typeId, vendor, noVendor } = {}) {
  const needle = String(query == null ? "" : query).trim().toLowerCase();
  const wantType = typeId == null ? "" : String(typeId);
  const wantVendor = vendor == null ? "" : String(vendor).trim().toLowerCase();
  return equipmentInOrder(project)
    .filter((item) => equipmentMatches(item, needle))
    .filter((item) => (wantType ? item.typeId === wantType : true))
    .filter((item) => {
      if (noVendor) return !String(item.vendor || "").trim();
      return wantVendor ? String(item.vendor || "").trim().toLowerCase() === wantVendor : true;
    })
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const rank = equipmentExactRank(b.item, needle) - equipmentExactRank(a.item, needle);
      return rank === 0 ? a.index - b.index : rank;
    })
    .map((entry) => entry.item);
}

// Такая модель уже заведена — заводить вторую незачем: она стоит первой в
// списке, и Enter берёт именно её.
export function matchEquipmentExactly(project, query) {
  const needle = String(query == null ? "" : query).trim().toLowerCase();
  if (!needle) return null;
  return (
    equipmentOf(project).find(
      (item) => String(item.name || "").toLowerCase() === needle || String(item.code || "").toLowerCase() === needle,
    ) || null
  );
}

// Производители, встреченные у моделей, — список для фильтра окна выбора.
// Порядок справочника, без повторов и без пустых.
export function equipmentVendors(project) {
  const seen = [];
  for (const item of equipmentInOrder(project)) {
    const vendor = String(item.vendor || "").trim();
    if (vendor && !seen.includes(vendor)) seen.push(vendor);
  }
  return seen;
}

// Совместимый счётчик размещений; физическое количество и поставка читаются отдельно.
export function equipmentUsage(project, equipmentId) {
  return placementsOf(project).filter((item) => item.equipmentId === equipmentId).length;
}


// Uses the same typed ownership table as ID rewriting; never guesses model IDs from text.
export function equipmentModelReferences(project, equipmentId) {
  const found = [];
  const values = (value, path) => {
    if (!path.length) return [value];
    if (value == null || typeof value !== "object") return [];
    const [key, ...rest] = path;
    if (key === "*") return Array.isArray(value) ? value.flatMap(item => values(item, rest)) : [];
    return Object.hasOwn(value, key) ? values(value[key], rest) : [];
  };
  for (const owner of ID_OWNERS) {
    const paths = [
      ...Object.entries(owner.refs || {}).filter(([,to]) => to === "equipment").map(([field]) => field),
      ...Object.entries(owner.lists || {}).filter(([,to]) => to === "equipment").map(([field]) => field + ".*"),
      ...Object.entries(owner.paths || {}).filter(([,to]) => to === "equipment").map(([field]) => field),
    ];
    for (const item of project[owner.key] || []) for (const field of paths) {
      for (const id of values(item, field.split("."))) {
        if (typeof id !== "string" || !id || id === "0" || equipmentId != null && id !== equipmentId) continue;
        found.push({ collection: owner.key, id: item.id, field, equipmentId: id });
      }
    }
  }
  return found;
}

export function deleteEquipment(project, equipmentId) {
  const item = requireEquipment(project, equipmentId);
  const used = equipmentModelReferences(project, equipmentId).length;
  if (used > 0) throw modelError("equipmentInUse", { name: item.name, count: used });
  const equipment = equipmentOf(project)
    .filter((entry) => entry.id !== equipmentId)
    .map((entry, index) => ({ ...entry, order: index }));
  return { project: withProject(project, { equipment }), deleted: item };
}

// Связи единицы читают только отсюда: у единицы из старого файла поля нет.

function equipmentCommandProblem(code, collection = "equipmentUnits", id = "0") {
  return { code, key: "equipment:" + collection + ":" + id + ":" + code, messageKey: "equipmentProject.problems." + code, args: {}, refs: [{ collection, id }], severity: "error", field: "" };
}
function equipmentCommandContext(options = {}) {
  return { isPhysicalMark: electricalMarkIsPhysical, ...(options.expectedStamp ? { expectedStamp: options.expectedStamp } : {}) };
}
export function equipmentProblems(project) {
  return [...equipmentProjectProblems(project, equipmentCommandContext()),...equipmentConnectionProblems(project,equipmentCommandContext()),...equipmentBoardProblems(project,equipmentCommandContext())];
}
/** Mint only inside the atomic model door. A rejected or no-op patch returns the original object. */
export function applyEquipmentPatch(project, input, options = {}) {
  const fail = code => ({ project, changed: false, problems: [equipmentCommandProblem(code)] });
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("input");
  if (options.expectedStamp && options.expectedStamp !== equipmentProjectStamp(project)) return fail("stale");
  let draft;
  try { draft = structuredClone(input); } catch { return fail("input"); }
  const mint = idMint(project);
  if (draft.put && (typeof draft.put !== "object" || Array.isArray(draft.put))) return fail("input");
  for (const [collection, rows] of Object.entries(draft.put || {})) {
    if (!EQUIPMENT_COLLECTIONS.includes(collection) || !Array.isArray(rows)) return fail("input");
    for (const record of rows) {
      if (!record || typeof record !== "object" || Array.isArray(record)) return fail("recordInvalid");
      if (record.id == null) record.id = mint.next(collection);
      else if (!mint.claim(collection, record.id)) return fail("recordInvalid");
      const prior = project[collection]?.find(item => item.id === record.id);
      if (prior) {
        if (Object.hasOwn(prior, "key") && !Object.hasOwn(record, "key")) record.key = prior.key;
      } else if (record.key == null) record.key = newStorageId();
    }
  }
  const prepared = equipmentPreparePatch(project, draft, equipmentCommandContext(options));
  if (prepared.problems.length || !prepared.patch) return { project, changed: false, problems: prepared.problems };
  const changed = {};
  const kinds = new Set([...Object.keys(prepared.patch.put || {}), ...Object.keys(prepared.patch.remove || {})]);
  for (const collection of kinds) {
    const puts = prepared.patch.put?.[collection] || [];
    const removes = new Set(prepared.patch.remove?.[collection] || []);
    const before = project[collection] || [];
    changed[collection] = before.filter(row => !removes.has(row.id)).map(row => puts.find(next => next.id === row.id) || row)
      .concat(puts.filter(row => !before.some(old => old.id === row.id) && !removes.has(row.id)));
  }
  const candidate={...project,...changed};
  const inspect=state=>[...equipmentConnectionProblems(state,equipmentCommandContext()),...equipmentBoardProblems(state,equipmentCommandContext()).filter(issue=>issue.area==="structure")];
  const beforeIssues=new Set(inspect(project).filter(issue=>issue.severity==="error").map(routingInputStamp));
  const addedIssues=inspect(candidate).filter(issue=>issue.severity==="error"&&!beforeIssues.has(routingInputStamp(issue)));
  if(addedIssues.length)return {project,changed:false,problems:addedIssues};
  const after = withProject(project, { ...changed, counters: mint.counters });
  return { project: { ...after, formatVersion: projectFormatVersion(after) }, changed: true, problems: [] };
}
export function applyEquipmentBoardPatch(project,input,options={}) {
  const fail=code=>({project,changed:false,problems:[equipmentCommandProblem(code,"equipmentBoards")]});
  if(!input||typeof input!=="object"||Array.isArray(input))return fail("input");
  if(options.expectedStamp&&options.expectedStamp!==routingInputStamp(project))return fail("stale");
  const draft=structuredClone(input),mint=idMint(project);
  if(draft.put&&(typeof draft.put!=="object"||Array.isArray(draft.put)))return fail("input");
  for(const [kind,rows]of Object.entries(draft.put||{})) {
    if(!EQUIPMENT_BOARD_COLLECTIONS.includes(kind)||!Array.isArray(rows))return fail("input");
    for(const row of rows){
      if(!row||typeof row!=="object"||Array.isArray(row))return fail("recordInvalid");
      if(row.id==null)row.id=mint.next(kind);else if(!mint.claim(kind,row.id))return fail("recordInvalid");
      const previous=project[kind]?.find(old=>old.id===row.id);
      if(!previous&&row.key==null)row.key=newStorageId();
    }
  }
  const prepared=equipmentBoardPatch(project,draft,equipmentCommandContext(options));
  if(!prepared.patch||prepared.problems.length)return {project,changed:false,problems:prepared.problems};
  const changed={};
  for(const kind of new Set([...Object.keys(prepared.patch.put||{}),...Object.keys(prepared.patch.remove||{})])) {
    const put=prepared.patch.put?.[kind]||[],removed=new Set(prepared.patch.remove?.[kind]||[]),before=project[kind]||[];
    changed[kind]=before.filter(row=>!removed.has(row.id)).map(row=>put.find(next=>next.id===row.id)||row).concat(put.filter(row=>!before.some(old=>old.id===row.id)));
  }
  const after=withProject(project,{...changed,counters:mint.counters});
  return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}
export function setEquipmentDriverBinding(project,input,options={}) {
  const fail=code=>({project,changed:false,problems:[equipmentCommandProblem(code,"driverBindings")]});
  if(!input||typeof input!=="object"||Array.isArray(input))return fail("input");
  if(options.expectedStamp&&options.expectedStamp!==routingInputStamp(project))return fail("stale");
  const mint=idMint(project);
  const id=input.id??mint.next("driverBindings");
  if(!mint.claim("driverBindings",id))return fail("input");
  const current=project.driverBindings?.find(row=>row.id===id);
  const draft={...input,id,...(!current&&!input.remove&&input.key==null?{key:newStorageId()}:{})};
  const prepared=equipmentDriverBindingPatch(project,draft,equipmentCommandContext(options));
  if(!prepared.patch||prepared.problems.length)return {project,changed:false,problems:prepared.problems};
  const binding=prepared.patch.put?.driverBindings?.[0];
  const rows=(project.driverBindings||[]).filter(row=>row.id!==id).concat(binding?[binding]:[]);
  const after=withProject(project,{driverBindings:rows,counters:mint.counters});
  return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[],binding};
}
function equipmentCreateRecord(project, collection, input, resultKey, options) {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.hasOwn(input, "id") || Object.hasOwn(input, "key")) {
    return { project, changed: false, problems: [equipmentCommandProblem("input", collection)] };
  }
  const result = applyEquipmentPatch(project, { put: { [collection]: [input] } }, options);
  return result.changed ? { ...result, [resultKey]: result.project[collection].at(-1) } : result;
}
function equipmentUpdateRecord(project, collection, id, patch, resultKey, options) {
  const current = project[collection]?.find(row => row.id === id);
  if (!current || !patch || typeof patch !== "object" || Array.isArray(patch) || Object.hasOwn(patch, "id") && patch.id !== id || Object.hasOwn(patch, "key") && patch.key !== current.key) {
    return { project, changed: false, problems: [equipmentCommandProblem("input", collection, id)] };
  }
  const next = { ...current, ...patch };
  const bindings = collection === "equipmentUnits" && next.equipmentId !== current.equipmentId
    ? (project.placements || []).filter(row => row.unitId === id).map(row => ({ placementId: row.id, unitId: id, ...(row.functionId != null ? { functionId: row.functionId } : {}), ...(row.bindingRole != null ? { bindingRole: row.bindingRole } : {}) })) : [];
  const result = applyEquipmentPatch(project, { put: { [collection]: [next] }, ...(bindings.length ? { placementBindings: bindings } : {}) }, options);
  return { ...result, [resultKey]: result.project[collection]?.find(row => row.id === id) };
}
function equipmentDeleteRecord(project, collection, id, options) {
  if (!project[collection]?.some(row => row.id === id)) return { project, changed: false, problems: [equipmentCommandProblem("referenceMissing", collection, id)] };
  return applyEquipmentPatch(project, { remove: { [collection]: [id] } }, options);
}
export function addEquipmentUnit(project, input, options = {}) { return equipmentCreateRecord(project, "equipmentUnits", input, "unit", options); }
export function updateEquipmentUnit(project, id, patch, options = {}) { return equipmentUpdateRecord(project, "equipmentUnits", id, patch, "unit", options); }
export function deleteEquipmentUnit(project, id, options = {}) { return equipmentDeleteRecord(project, "equipmentUnits", id, options); }
export function addEquipmentFunction(project, input, options = {}) { return equipmentCreateRecord(project, "equipmentFunctions", input, "function", options); }
export function updateEquipmentFunction(project, id, patch, options = {}) { return equipmentUpdateRecord(project, "equipmentFunctions", id, patch, "function", options); }
export function deleteEquipmentFunction(project, id, options = {}) { return equipmentDeleteRecord(project, "equipmentFunctions", id, options); }
export function addEquipmentKit(project, input, options = {}) { return equipmentCreateRecord(project, "equipmentKits", input, "kit", options); }
export function updateEquipmentKit(project, id, patch, options = {}) { return equipmentUpdateRecord(project, "equipmentKits", id, patch, "kit", options); }
export function deleteEquipmentKit(project, id, options = {}) { return equipmentDeleteRecord(project, "equipmentKits", id, options); }
export function addEquipmentSelection(project, input, options = {}) { return equipmentCreateRecord(project, "equipmentSelections", input, "selection", options); }
export function updateEquipmentSelection(project, id, patch, options = {}) { return equipmentUpdateRecord(project, "equipmentSelections", id, patch, "selection", options); }
export function deleteEquipmentSelection(project, id, options = {}) { return equipmentDeleteRecord(project, "equipmentSelections", id, options); }
export function linkPlacementToUnit(project, placementId, input, options = {}) {
  return applyEquipmentPatch(project, { placementBindings: [{ ...input, placementId }] }, options);
}

export function prepareEquipmentResolution(project,input) {
  const mint=idMint(project);
  const {materialized,...proposal}=prepareEquipmentResolutionData(project,input,{...equipmentCommandContext(),nextId:collection=>mint.next(collection)});
  return proposal;
}
export function applyEquipmentResolution(project,proposal) {
  const rejected=code=>({project,changed:false,problems:[equipmentCommandProblem(code)]});
  if (!proposal||typeof proposal.inputStamp!=="string"||!proposal.patch) return rejected("input");
  if (proposal.inputStamp!==equipmentProjectStamp(project)) return rejected("stale");
  const mint=idMint(project);
  const prepared=prepareEquipmentResolutionData(project,proposal.patch,{...equipmentCommandContext(),nextId:collection=>mint.next(collection)});
  if (prepared.problems.length) return {project,changed:false,problems:prepared.problems};
  return applyEquipmentPatch(project,prepared.materialized,{expectedStamp:proposal.inputStamp});
}

export function placementLinkIds(placement) {
  return placement && Array.isArray(placement.links) ? placement.links : [];
}

export function placementsInOrder(project) {
  return placementsOf(project);
}

// Что стоит на этой метке и что с ней связано — два разных вопроса.
export function placementsAt(project, markId) {
  return placementsOf(project).filter((item) => item.markId === markId);
}

export function placementsLinkedTo(project, markId) {
  return placementsOf(project).filter((item) => placementLinkIds(item).includes(markId));
}

function placementLinks(project, links, markId) {
  const wanted = [];
  for (const id of Array.isArray(links) ? links : []) {
    requireMark(project, id);
    if (id !== markId && !wanted.includes(id)) wanted.push(id);
  }
  return wanted;
}

export function addPlacement(project, { equipmentId, markId, links } = {}) {
  requireEquipment(project, equipmentId);
  const mark = requireMark(project, markId);
  // Оборудование ставят в точку, а не в надпись: лист оборудования — это
  // закупка, и комментария в нём нет (G167).
  if (markIsComment(mark)) throw modelError("commentNoEquipment");
  const mint = idMint(project);
  const placement = {
    id: mint.next("placements"),
    equipmentId,
    markId,
    links: placementLinks(project, links, markId),
  };
  return {
    project: withProject(project, {
      placements: [...placementsOf(project), placement],
      counters: mint.counters,
    }),
    placement,
  };
}

export function updatePlacement(project, placementId, patch = {}) {
  const current = requirePlacement(project, placementId);
  const next = { ...current };
  if (Object.prototype.hasOwnProperty.call(patch, "equipmentId")) {
    requireEquipment(project, patch.equipmentId);
    next.equipmentId = patch.equipmentId;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "markId")) {
    requireMark(project, patch.markId);
    next.markId = patch.markId;
  }
  if (Object.prototype.hasOwnProperty.call(patch, "links")) {
    next.links = placementLinks(project, patch.links, next.markId);
  }
  const placements = placementsOf(project).map((item) => (item.id === placementId ? next : item));

  if (current.unitId || current.functionId) {
    const prior = new Set(equipmentProblems(project).filter(issue => issue.severity === "error").map(issue => JSON.stringify([issue.key, issue.refs])));
    const conflicts = equipmentProblems({ ...project, placements }).filter(issue => issue.severity === "error" && !prior.has(JSON.stringify([issue.key, issue.refs])));
    if (conflicts.length) throw modelError("equipmentPlacementConflict");
  }
  return { project: withProject(project, { placements }), placement: next };
}

export function deletePlacement(project, placementId) {
  const placement = requirePlacement(project, placementId);
  const placements = placementsOf(project).filter((item) => item.id !== placementId);
  return { project: withProject(project, { placements }), deleted: placement };
}

// Метка ушла — с ней уходят стоящие на ней единицы (стоять им негде) и ссылки
// на неё в связях соседних единиц.
function dropPlacements(project, removed) {
  if (removed.size === 0) return placementsOf(project);
  return placementsOf(project)
    .filter((item) => !removed.has(item.markId))
    .map((item) => {
      const links = placementLinkIds(item);
      if (!links.some((id) => removed.has(id))) return item;
      return { ...item, links: links.filter((id) => !removed.has(id)) };
    });
}

// ——— сценарии и привязки логики ————————————————————————————————————————————
//
// Таск 01 сценариев (раздел 7 спецификации). Две новые коллекции объекта:
//
//   project.scenarios     — сценарии трёх видов: блочный (`targets` — дерево
//                           блоков «Если — Тогда — Иначе»), логический и
//                           глобальный (`source` — текст JS Sprut.Hub);
//   project.logicBindings — привязка логического сценария к сервису метки:
//                           `{id, scenarioId, markId, service, options, active}`.
//
// Обе **необязательны**: у объекта прежней разметки их нет, и пустыми они не
// заводятся — читаются терпимыми читателями, как `outlines` и чертёж. Дерево
// блоков правит `scenarioTree.js` над значением сценария; здесь — только
// хранение, порядок и связь с метками. Ссылки блоков на устройства — `markId`
// и индекс сервиса: они переживают перенумерацию меток и приёмку файла
// (`adoptLoadedProject` переприсваивает только `project.id`).
//
// Удаление метки привязки логики уносит с собой (как `placements`: стоять им
// негде), а ссылки сценариев на метку **оставляет** — блок становится красным
// «устройство удалено», а `validate` говорит об этом строкой
// `scenarioDeviceMissing` (история 1.15).

export const SCENARIO_KINDS = ["block", "logic", "global"];
const SCENARIO_ORIGINS = ["js", "json"];
const SCENARIO_NAME_MAX = 120;

function scenariosList(project) {
  return project && Array.isArray(project.scenarios) ? project.scenarios : [];
}

function logicBindingsList(project) {
  return project && Array.isArray(project.logicBindings) ? project.logicBindings : [];
}

/** Сценарии объекта в порядке хранения (терпимо: у прежнего объекта — `[]`). */
export function scenariosOf(project) {
  return scenariosList(project);
}

/**
 * Сценарии в порядке списка (поле `order`, при равенстве — порядок хранения).
 * Единственный порядок сценариев в сборке: список режима, мини-план и журнал
 * обходят их одинаково.
 */
export function scenariosInOrder(project) {
  return scenariosList(project)
    .map((scenario, index) => ({ scenario, index }))
    .sort((a, b) => {
      const first = Number.isFinite(a.scenario.order) ? a.scenario.order : a.index;
      const second = Number.isFinite(b.scenario.order) ? b.scenario.order : b.index;
      return first === second ? a.index - b.index : first - second;
    })
    .map((item) => item.scenario);
}

export function findScenario(project, scenarioId) {
  return scenariosList(project).find((scenario) => scenario && scenario.id === scenarioId) || null;
}

function requireScenario(project, scenarioId) {
  const scenario = findScenario(project, scenarioId);
  if (!scenario) throw modelError("scenarioNotFound");
  return scenario;
}

function scenarioName(value) {
  const name = typeof value === "string" ? value.trim().slice(0, SCENARIO_NAME_MAX) : "";
  return name || strings.sim.scenarioUntitled;
}

function scenarioFlag(value, fallback) {
  return value === true || value === false ? value : fallback;
}

// Ссылка на библиотечный скрипт в записи сценария: `{name, version, hash}`
// (G24). Отпечаток — SHA-256 текста целиком (64 знака), и он здесь **главное**:
// имя и версия только для глаз, а узнаёт скрипт отпечаток
// (`src/scenarioLib.js`). Кривой отпечаток ссылкой не считается — иначе объект
// стоял бы на ссылке в никуда и остался без текста вовсе.
//
// Порядок ключей задан здесь: `project.json` сверяется текстом с текстом
// (`projectFile.verifyProjectFile`), и ключи, расставленные по-разному, развели
// бы упаковку со сверкой.
function scenarioLibPin(value) {
  if (!deviceObject(value)) return null;
  const hash = typeof value.hash === "string" ? value.hash.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  return {
    name: typeof value.name === "string" ? value.name : "",
    version: typeof value.version === "string" ? value.version : "",
    hash,
  };
}

/** Ссылка на библиотечный скрипт у записи сценария или `null`. */
export function scenarioLibOf(scenario) {
  return scenarioLibPin(scenario && typeof scenario === "object" ? scenario.lib : null);
}

// Поля сценария из правки — по белому списку и с умолчаниями. Остальное в
// `source` (`id`, `order`, `kind`) решает вызывающая команда.
function scenarioFields(source, current) {
  const has = (key) => Object.prototype.hasOwnProperty.call(source, key);
  const kind = current.kind;
  const next = { ...current };
  if (has("name")) next.name = scenarioName(source.name);
  if (has("active")) next.active = scenarioFlag(source.active, true);
  if (has("onStart")) next.onStart = scenarioFlag(source.onStart, false);
  if (has("sequential")) next.sequential = scenarioFlag(source.sequential, false);
  if (has("description")) next.description = typeof source.description === "string" ? source.description : "";
  if (kind === "block") {
    if (has("targets")) next.targets = Array.isArray(source.targets) ? clone(source.targets) : [];
  } else {
    // Текст и ссылка на библиотеку — одно место записи, а не два (G24):
    // записанный текст снимает ссылку, записанная ссылка снимает текст.
    // Поэтому человек, поправивший библиотечный скрипт в редакторе, получает
    // **свой** сценарий (ссылка уходит сама), а обновление до новой версии
    // (`{lib}`) не оставляет под ссылкой чужого текста.
    if (has("source")) {
      next.source = typeof source.source === "string" ? source.source : "";
      delete next.lib;
    }
    if (has("lib")) {
      const lib = scenarioLibPin(source.lib);
      if (lib) {
        next.lib = lib;
        delete next.source;
      } else {
        delete next.lib;
      }
    }
    if (has("origin")) next.origin = SCENARIO_ORIGINS.includes(source.origin) ? source.origin : SCENARIO_ORIGINS[0];
    if (has("fileName")) next.fileName = typeof source.fileName === "string" ? source.fileName : "";
    if (has("template")) {
      if (deviceObject(source.template)) next.template = clone(source.template);
      else delete next.template;
    }
  }
  return next;
}

function withScenarios(project, scenarios, extra = {}) {
  return withProject(project, { scenarios, ...extra });
}

/**
 * Добавить сценарий в конец списка: `{project, scenario}`. Вид обязателен
 * (`block | logic | global`); id сохраняется, если он **свободный номер**, и
 * счётчик вида при этом доводится до него (`idMint.claim`), иначе выдаётся
 * новый.
 */
export function addScenario(project, scenario = {}) {
  const source = deviceObject(scenario) ? scenario : {};
  if (!SCENARIO_KINDS.includes(source.kind)) throw modelError("scenarioKindUnknown");
  const list = scenariosList(project);
  const mint = idMint(project);
  // Свой идентификатор вызывающего принимается, только если он **номер** и
  // свободен. Без проверки на номер сюда прошёл бы uuid — и объект перестал бы
  // быть пронумерованным по видам: `projectFormatVersion` показал бы восьмёрку,
  // а следующее открытие перенумеровало бы **весь** объект, сдвинув адреса
  // аксессуаров у всех меток. Живых вызовов с `id` сейчас нет, и это защита, а
  // не починка: цена промаха — адресация всего дома, а стоит она одного условия.
  //
  // И принятый номер **идёт через счётчик** (`mint.claim`), как все прочие:
  // иначе счётчик остался бы позади занятого номера, а после удаления этого
  // сценария выдал бы его второй раз — и ссылка «запусти сценарий», которую
  // `deleteScenario` нарочно не чистит, ожила бы чужим сценарием молча. Тихого
  // «приняли чужой номер и счётчик не сдвинули» в сборке нет (ADR 038).
  const given = typeof source.id === "string" && idNumberOf(source.id) !== null && !findScenario(project, source.id);
  const id = given ? mint.claim("scenarios", source.id) : mint.next("scenarios");
  const base = {
    id,
    kind: source.kind,
    name: scenarioName(source.name),
    order: list.length,
    active: true,
    onStart: false,
    sequential: false,
    description: "",
    ...(source.kind === "block" ? { targets: [] } : { source: "", origin: SCENARIO_ORIGINS[0], fileName: "" }),
  };
  const created = scenarioFields(source, base);
  return {
    project: withScenarios(project, [...list, created], { counters: mint.counters }),
    scenario: created,
  };
}

/**
 * Правка сценария: поля из `patch` по белому списку; `id`, `kind` и `order`
 * здесь не меняются (порядок — `moveScenario`). Нечего менять — тот же объект.
 */
export function updateScenario(project, scenarioId, patch = {}) {
  const current = requireScenario(project, scenarioId);
  const next = scenarioFields(deviceObject(patch) ? patch : {}, current);
  if (JSON.stringify(next) === JSON.stringify(current)) return { project, scenario: current };
  const scenarios = scenariosList(project).map((item) => (item === current ? next : item));
  return { project: withScenarios(project, scenarios), scenario: next };
}

function scenariosRenumbered(list) {
  return list.map((item, index) => (item.order === index ? item : { ...item, order: index }));
}

/**
 * Удалить сценарий; его привязки логики уходят вместе с ним. Ссылки других
 * сценариев на него («запустить сценарий») остаются — их покажет редактор.
 */
export function deleteScenario(project, scenarioId) {
  const scenario = requireScenario(project, scenarioId);
  const scenarios = scenariosRenumbered(scenariosInOrder(project).filter((item) => item !== scenario));
  const extra = {};
  if (Array.isArray(project.logicBindings)) {
    extra.logicBindings = project.logicBindings.filter((binding) => binding.scenarioId !== scenarioId);
  }
  return { project: withScenarios(project, scenarios, extra), deleted: scenario };
}

/** Переставить сценарий на место `index` списка (0 — первым). */
export function moveScenario(project, scenarioId, index) {
  const scenario = requireScenario(project, scenarioId);
  const ordered = scenariosInOrder(project);
  const from = ordered.indexOf(scenario);
  const rest = ordered.filter((item) => item !== scenario);
  const target = Math.max(0, Math.min(rest.length, Number.isInteger(index) ? index : from));
  rest.splice(target, 0, scenario);
  const scenarios = scenariosRenumbered(rest);
  const same = scenarios.length === scenariosList(project).length && scenarios.every((item, at) => item === scenariosList(project)[at]);
  if (same) return { project, scenario };
  return { project: withScenarios(project, scenarios), scenario: scenarios.find((item) => item.id === scenarioId) };
}

/** Привязки логики объекта (терпимо: у прежнего объекта — `[]`). */
export function logicBindingsOf(project) {
  return logicBindingsList(project);
}

export function findLogicBinding(project, bindingId) {
  return logicBindingsList(project).find((binding) => binding && binding.id === bindingId) || null;
}

function requireLogicBinding(project, bindingId) {
  const binding = findLogicBinding(project, bindingId);
  if (!binding) throw modelError("logicBindingNotFound");
  return binding;
}

function logicBindingChecked(project, binding) {
  const scenario = requireScenario(project, binding.scenarioId);
  if (scenario.kind !== "logic") throw modelError("logicBindingNotLogic");
  requireMark(project, binding.markId);
  if (!Number.isInteger(binding.service) || binding.service < 0) throw modelError("logicBindingService");
  return binding;
}

/**
 * Привязать логический сценарий к сервису метки: `{project, binding}`.
 * `service` — индекс сервиса в развёрнутом профиле метки (`markDeviceOf`).
 */
export function addLogicBinding(project, { scenarioId, markId, service = 0, options = {}, active = true } = {}) {
  const mint = idMint(project);
  const binding = logicBindingChecked(project, {
    id: mint.next("logicBindings"),
    scenarioId,
    markId,
    service,
    options: deviceObject(options) ? clone(options) : {},
    active: active !== false,
  });
  return {
    project: withProject(project, {
      logicBindings: [...logicBindingsList(project), binding],
      counters: mint.counters,
    }),
    binding,
  };
}

/** Правка привязки: `markId`, `service`, `options`, `active`. Нечего менять — тот же объект. */
export function updateLogicBinding(project, bindingId, patch = {}) {
  const current = requireLogicBinding(project, bindingId);
  const source = deviceObject(patch) ? patch : {};
  const has = (key) => Object.prototype.hasOwnProperty.call(source, key);
  const next = { ...current };
  if (has("markId")) next.markId = source.markId;
  if (has("service")) next.service = source.service;
  if (has("options")) next.options = deviceObject(source.options) ? clone(source.options) : {};
  if (has("active")) next.active = source.active !== false;
  logicBindingChecked(project, next);
  if (JSON.stringify(next) === JSON.stringify(current)) return { project, binding: current };
  const logicBindings = logicBindingsList(project).map((item) => (item === current ? next : item));
  return { project: withProject(project, { logicBindings }), binding: next };
}

export function deleteLogicBinding(project, bindingId) {
  const binding = requireLogicBinding(project, bindingId);
  const logicBindings = logicBindingsList(project).filter((item) => item !== binding);
  return { project: withProject(project, { logicBindings }), deleted: binding };
}

// Метки ушли — их привязки логики уходят с ними. Патч только у объекта, у
// которого список уже есть: удаление метки не дописывает старому объекту
// пустого списка (G68).
function dropLogicBindings(project, removed) {
  if (!Array.isArray(project.logicBindings) || removed.size === 0) return {};
  return { logicBindings: project.logicBindings.filter((binding) => !removed.has(binding.markId)) };
}

/**
 * Версия формата файла по содержимому: `FORMAT_VERSION_KIND_IDS` (9) — у
 * объекта, где у каждого вида свой счётчик (`idsNumberedByKind`, ADR 038);
 * `FORMAT_VERSION_IDS` (8) — где сущности пронумерованы одним общим счётчиком
 * (`idsMigrate` прежней сборки, ADR 030); `FORMAT_VERSION_LIB` (7) — где хотя
 * бы один сценарий стоит на ссылке в библиотеку (`scenario.lib`);
 * `FORMAT_VERSION_SCENARIOS` (6) — где есть сценарий или привязка логики;
 * иначе `FORMAT_VERSION` (5).
 *
 * Лестница ниже девятки осталась не для красоты: ею читается объект, которого
 * нынешняя перенумерация ещё не касалась, — файл прежней сборки (восьмёрка со
 * своими живыми адресами) и объект, собранный руками в тесте. Врать такому
 * объекту девяткой нельзя: прежняя сборка прочла бы его верно. Но всякий
 * объект, прошедший открытие, пронумерован по видам целиком — и поэтому эта
 * сборка пишет девятку всегда.
 */
export function projectFormatVersion(project) {
  if (mountingHasData(project)) return FORMAT_VERSION_MOUNTING;
  if (EQUIPMENT_PERSISTED_COLLECTIONS.some(kind => (project[kind] || []).length) || (project.placements || []).some(row => row.unitId != null || row.functionId != null || row.bindingRole != null) || (project.routingNodes||[]).some(node=>node.data?.equipmentUnitId!=null||node.ports?.some(port=>port.ioBinding?.equipmentFunctionId!=null)) || (project.routingLedSections||[]).some(section=>section.equipmentUnitId!=null||section.channelMap?.some(row=>row.functionId!=null))) return FORMAT_VERSION_EQUIPMENT;
  if ((project.routingTerminals || []).length || project.routingSettings?.separationRules?.length || (project.routingLines || []).some(line => line.system === "ethernet" || line.settings?.ethernet != null || line.settings?.contact != null || line.settings?.contactModelVersion != null) || (project.routingNodes || []).some(node => node.ports?.some(port => port.requiredSignals != null))) return FORMAT_VERSION_NETWORK;
  if ((project.marks || []).some(mark => mark.electrical != null)) return FORMAT_VERSION_ELECTRICAL;
  if (project.routingVersion === 1) return FORMAT_VERSION_ROUTING;
  if ((project.reviewNotes || []).length || (project.savedViews || []).length) return FORMAT_VERSION_WORKSPACE;
  // Счётчики по видам — признак нынешней нумерации; один общий номер хоть у
  // одной сущности — признак прежней (она нумеровала **всё или ничего**, и
  // половинчатого объекта не бывает).
  if (idsNumberedByKind(project)) return FORMAT_VERSION_KIND_IDS;
  if (idsAnyNumbered(project)) return FORMAT_VERSION_IDS;
  const list = scenariosList(project);
  if (list.some((item) => scenarioLibOf(item))) return FORMAT_VERSION_LIB;
  return list.length > 0 || logicBindingsList(project).length > 0 ? FORMAT_VERSION_SCENARIOS : FORMAT_VERSION;
}

/**
 * Перевод текста сценария на ссылку в библиотеку — одна на оба конвейера
 * открытия (файл и база браузера), G24/G24.1.
 *
 * `library` — дверь узнавания: функция `(source) -> {name, version, hash} |
 * null` или объект с таким `refOf`. Её делает `src/scenarioLib.js`
 * (`scenarioLibRefOf`), а модель про отпечатки, реестр и сеть не знает ничего:
 * иначе модель зависела бы от хранилища и сети, а она чистая.
 *
 * **Переводится только побайтовое совпадение.** Узнавание — дело двери, и она
 * отвечает «да» лишь на тот текст, который лежит в библиотеке целиком; скрипт,
 * поправленный своей рукой (а такой у заказчика есть), остаётся текстом в
 * объекте. Молча подменить чужой скрипт библиотечным эта миграция не может: у
 * неё нет текстов библиотеки, только ответ «этот текст — вот эта запись».
 *
 * Двери нет — возвращается **тот же** объект: страница без реестра (нет сети на
 * первом открытии) открывает объект ровно как прежде, а переведёт его в
 * следующий раз. Идемпотентна: у записи со ссылкой текста уже нет, и второй
 * проход ничего не меняет.
 */
export function migrateScenarioLib(project, library) {
  const refOf = typeof library === "function" ? library : deviceObject(library) && typeof library.refOf === "function" ? library.refOf : null;
  if (!refOf || !project || !Array.isArray(project.scenarios)) return { project, changed: false };
  let changed = false;
  const scenarios = project.scenarios.map((scenario) => {
    if (!deviceObject(scenario) || scenario.kind === "block" || scenarioLibOf(scenario)) return scenario;
    const source = typeof scenario.source === "string" ? scenario.source : "";
    if (!source) return scenario;
    const lib = scenarioLibPin(refOf(source));
    if (!lib) return scenario;
    changed = true;
    // Текст уходит, ссылка остаётся: порядок полей записи сохраняется, а
    // `source` занимал в файле и в ссылке десятки килобайт на сценарий.
    //
    // Прежний `lib` в запись **не переносится**: сюда запись доходит только с
    // непринятой ссылкой (принятую отсекает `scenarioLibOf` выше), и ляг она
    // вторым проходом по ключам на место новой — объект остался бы и без
    // текста, и со ссылкой в никуда (ревью ветки, F1).
    const next = {};
    for (const key of Object.keys(scenario)) {
      if (key === "source") next.lib = lib;
      else if (key !== "lib") next[key] = scenario[key];
    }
    return next;
  });
  return changed ? { project: { ...project, scenarios }, changed } : { project, changed: false };
}

/**
 * Миграция сценариев — одна на оба конвейера открытия (файл и база браузера).
 * Ничего не дописывает: у объекта без сценариев возвращает **тот же** объект.
 * Убирает только то, что прочесть нельзя: записи без `id` и привязки, чьей
 * метки или логического сценария в объекте нет (их оставила бы правка вне
 * этой сборки). Идемпотентна.
 */
export function migrateScenarios(project) {
  if (!project) return { project, changed: false };
  const patch = {};
  if (project.scenarios !== undefined) {
    const scenarios = scenariosList(project).filter((item) => deviceObject(item) && typeof item.id === "string" && item.id);
    if (!Array.isArray(project.scenarios) || scenarios.length !== project.scenarios.length) patch.scenarios = scenarios;
  }
  if (project.logicBindings !== undefined) {
    const marks = new Set((project.marks || []).map((mark) => mark.id));
    const logic = new Set(
      (patch.scenarios || scenariosList(project)).filter((item) => item.kind === "logic").map((item) => item.id),
    );
    const bindings = logicBindingsList(project).filter(
      (item) => deviceObject(item) && typeof item.id === "string" && marks.has(item.markId) && logic.has(item.scenarioId),
    );
    if (!Array.isArray(project.logicBindings) || bindings.length !== project.logicBindings.length) {
      patch.logicBindings = bindings;
    }
  }
  if (Object.keys(patch).length === 0) return { project, changed: false };
  return { project: { ...project, ...patch }, changed: true };
}

// Ссылки блочного сценария на метки: каждый `markId` в дереве блоков (условия,
// действия, «значение из» другого устройства). Обход по значению, а не по
// формам блоков: форму ведёт `scenarioTree.js`, а метку удаляют здесь.
function scenarioMarkRefs(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) scenarioMarkRefs(item, out);
  } else if (value && typeof value === "object") {
    if (typeof value.markId === "string") out.push(value.markId);
    for (const key of Object.keys(value)) {
      if (key !== "markId") scenarioMarkRefs(value[key], out);
    }
  }
  return out;
}

// ——— ссылка на сервис идёт за сервисом ————————————————————————————————————
//
// Блоки сценариев и привязки логики ссылаются на сервис метки его **местом** в
// развёрнутом профиле (`markDeviceOf`). Место — не имя: у выключателя ВВ
// развёрнуто [реле 1, реле 2, кнопка 1, кнопка 2], у ставшего трёхклавишным —
// [реле 1…3, кнопка 1…3], и «кнопка 1» уезжает с места 2 на место 3. Без
// поправки ссылка на место 2 молча стала бы ссылкой на третье реле (известный
// баг «ВВ 2→3»). Поэтому каждая команда, которая меняет профиль или каналы
// (`updateType`, `setTypeDevice`, `setMarkDevice`, `changeMarkType`),
// переводит ссылки: сервис узнаётся по виду, каналу и порядку среди таких же.
//
// Ссылка на сервис, которого больше нет (ВВВ→ВВ, третья клавиша), уходит за
// конец списка: блок красный «устройство удалено», привязка — без сервиса,
// `validate` говорит строкой `scenarioServiceMissing`. Вернуть клавишу —
// значит выбрать её заново: случайным другим сервисом такая ссылка уже не
// оживёт. Ctrl+Z возвращает всё целиком — шаг истории хранит объект до правки.
// Исчезновение профиля тоже переводит ссылки за пустой список. Возврат
// профиля не назначает старому индексу случайный новый сервис.

function serviceIdentities(services) {
  const seen = new Map();
  return services.map((service) => {
    const base = service.type + "|" + (Number.isInteger(service.channel) ? service.channel : "");
    const nth = seen.get(base) || 0;
    seen.set(base, nth + 1);
    return base + "|" + nth;
  });
}

// Перевод мест сервисов метки: функция «старое место → новое» или `null`,
// если список сервисов не сдвинулся.
function serviceMoves(before, after, markId) {
  const was = markDeviceOf(before, markId);
  const now = markDeviceOf(after, markId);
  const from = serviceIdentities(was ? was.services : []);
  const to = serviceIdentities(now ? now.services : []);
  if (from.length === to.length && from.every((key, at) => key === to[at])) return null;
  const places = new Map(to.map((key, at) => [key, at]));
  return (index) => (index < from.length && places.has(from[index]) ? places.get(from[index]) : to.length);
}

// Дерево блоков с переведёнными ссылками; нечего переводить — то же значение.
function scenarioRefsMoved(value, moves) {
  if (Array.isArray(value)) {
    let out = value;
    value.forEach((item, at) => {
      const next = scenarioRefsMoved(item, moves);
      if (next === item) return;
      if (out === value) out = [...value];
      out[at] = next;
    });
    return out;
  }
  if (!value || typeof value !== "object") return value;
  let out = value;
  for (const key of Object.keys(value)) {
    const next = scenarioRefsMoved(value[key], moves);
    if (next === value[key]) continue;
    if (out === value) out = { ...value };
    out[key] = next;
  }
  const move = typeof value.markId === "string" ? moves.get(value.markId) : null;
  if (move && Number.isInteger(value.service) && value.service >= 0) {
    const service = move(value.service);
    if (service !== value.service) {
      if (out === value) out = { ...value };
      out.service = service;
    }
  }
  return out;
}

/**
 * Ссылки сценариев и привязок логики объекта `after` на сервисы — вслед за
 * сервисами, как они стояли в `before`. Сдвига нет — **тот же** объект.
 */
export function followServiceRefs(before, after) {
  const scenarios = scenariosList(after);
  const bindings = logicBindingsList(after);
  if (scenarios.length === 0 && bindings.length === 0) return after;
  const marks = new Set(bindings.map((binding) => binding.markId));
  for (const scenario of scenarios) {
    if (scenario && scenario.kind === "block") for (const markId of scenarioMarkRefs(scenario.targets, [])) marks.add(markId);
  }
  const moves = new Map();
  for (const markId of marks) {
    const move = serviceMoves(before, after, markId);
    if (move) moves.set(markId, move);
  }
  if (moves.size === 0) return after;
  const patch = {};
  const movedScenarios = scenarios.map((scenario) => {
    if (!scenario || scenario.kind !== "block") return scenario;
    const targets = scenarioRefsMoved(scenario.targets, moves);
    return targets === scenario.targets ? scenario : { ...scenario, targets };
  });
  if (movedScenarios.some((scenario, at) => scenario !== scenarios[at])) patch.scenarios = movedScenarios;
  const movedBindings = bindings.map((binding) => {
    const move = moves.get(binding.markId);
    if (!move || !Number.isInteger(binding.service) || binding.service < 0) return binding;
    const service = move(binding.service);
    return service === binding.service ? binding : { ...binding, service };
  });
  if (movedBindings.some((binding, at) => binding !== bindings[at])) patch.logicBindings = movedBindings;
  return Object.keys(patch).length > 0 ? { ...after, ...patch } : after;
}

/** Используемые функции, потерявшие точное соответствие при смене профиля. */
export function serviceRefChanges(before, after) {
  const used = new Map();
  const remember = (markId, from, kind, id) => {
    if (!Number.isInteger(from) || from < 0) return;
    const key = markId + ":" + from;
    if (!used.has(key)) used.set(key, { markId, from, bindingIds: new Set(), scenarioIds: new Set() });
    used.get(key)[kind].add(id);
  };
  const bindings = new Map(logicBindingsList(after).map(binding => [binding.id, binding]));
  for (const binding of logicBindingsList(before)) {
    if (bindings.get(binding.id)?.markId === binding.markId) remember(binding.markId, binding.service, "bindingIds", binding.id);
  }
  const scenarios = new Map(scenariosList(after).map(scenario => [scenario.id, scenario]));
  for (const scenario of scenariosList(before)) {
    if (scenario.kind !== "block" || scenarios.get(scenario.id)?.kind !== "block") continue;
    for (const ref of scenarioServiceRefs(scenario.targets, [])) remember(ref.markId, ref.service, "scenarioIds", scenario.id);
  }
  const profiles = new Map();
  const changes = [];
  for (const row of used.values()) {
    if (!profiles.has(row.markId)) {
      const was = markDeviceOf(before, row.markId)?.services || [];
      const now = markDeviceOf(after, row.markId)?.services || [];
      profiles.set(row.markId, { was, now, from: serviceIdentities(was), to: new Set(serviceIdentities(now)) });
    }
    const profile = profiles.get(row.markId);
    if (!profile.was[row.from] || profile.to.has(profile.from[row.from])) continue;
    changes.push({ ...row, service: profile.was[row.from], choices: profile.now.map((service, index) => ({ ...service, index })), bindingIds: [...row.bindingIds], scenarioIds: [...row.scenarioIds] });
  }
  return changes;
}

// Сверяем деревья по ID узлов; объекты ref внутри узла сопоставляются по ключам.
// Читаем исходный индекс из before, сохраняя порядок и прочие поля after.
function serviceRefTreeMapped(before, after, moves) {
  if (Array.isArray(after)) {
    if (!Array.isArray(before)) return after;
    const keyed = new Map(before.filter(item => item && typeof item.id === "string").map(item => [item.id, item]));
    let out = after;
    after.forEach((item, at) => {
      const previous = item && typeof item.id === "string" ? keyed.get(item.id) : before[at];
      const next = serviceRefTreeMapped(previous, item, moves);
      if (next === item) return;
      if (out === after) out = [...after];
      out[at] = next;
    });
    return out;
  }
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return after;
  let out = after;
  for (const key of Object.keys(after)) {
    const next = serviceRefTreeMapped(before[key], after[key], moves);
    if (next === after[key]) continue;
    if (out === after) out = { ...after };
    out[key] = next;
  }
  const key = before.markId + ":" + before.service;
  if (typeof before.markId === "string" && after.markId === before.markId && Number.isInteger(before.service) && moves.has(key)) {
    const service = moves.get(key);
    if (service !== after.service) out = { ...out, service };
  }
  return out;
}

/**
 * Явная карта исчезнувших функций; after уже прошёл точный followServiceRefs.
 * null вместо карты отменяет смену. to:null оставляет индекс за концом списка,
 * как обычная потерянная ссылка: файл совместим, новый сервис её не оживит.
 */
export function applyServiceRefMapping(before, after, mapping = []) {
  if (!before || !after || before.id !== after.id) throw modelError("serviceRefMapping");
  if (mapping === null) return { project: before, changed: false };
  const changes = serviceRefChanges(before, after);
  if (!Array.isArray(mapping) || mapping.length !== changes.length) throw modelError("serviceRefMapping");
  const expected = new Map(changes.map(row => [row.markId + ":" + row.from, row]));
  const moves = new Map();
  for (const row of mapping) {
    const key = row?.markId + ":" + row?.from;
    const change = expected.get(key);
    if (!change || typeof row.markId !== "string" || moves.has(key) || !Number.isInteger(row.from) || row.to !== null && (!Number.isInteger(row.to) || !change.choices.some(choice => choice.index === row.to))) throw modelError("serviceRefMapping");
    moves.set(key, row.to === null ? change.choices.length : row.to);
  }
  if (moves.size === 0) return { project: after, changed: after !== before };
  const patch = {};
  const beforeBindings = new Map(logicBindingsList(before).map(binding => [binding.id, binding]));
  const bindings = logicBindingsList(after);
  const mappedBindings = bindings.map(binding => {
    const previous = beforeBindings.get(binding.id);
    const key = previous?.markId + ":" + previous?.service;
    if (!previous || previous.markId !== binding.markId || !moves.has(key) || moves.get(key) === binding.service) return binding;
    return { ...binding, service: moves.get(key) };
  });
  if (mappedBindings.some((binding, at) => binding !== bindings[at])) patch.logicBindings = mappedBindings;
  const beforeScenarios = new Map(scenariosList(before).map(scenario => [scenario.id, scenario]));
  const scenarios = scenariosList(after);
  const mappedScenarios = scenarios.map(scenario => {
    const previous = beforeScenarios.get(scenario.id);
    if (scenario.kind !== "block" || previous?.kind !== "block") return scenario;
    const targets = serviceRefTreeMapped(previous.targets, scenario.targets, moves);
    return targets === scenario.targets ? scenario : { ...scenario, targets };
  });
  if (mappedScenarios.some((scenario, at) => scenario !== scenarios[at])) patch.scenarios = mappedScenarios;
  const project = Object.keys(patch).length ? { ...after, ...patch } : after;
  return { project, changed: project !== before };
}

// Ссылки блоков на сервисы, которых у живой метки нет: `[{markId, service}]`.
function scenarioServiceRefs(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) scenarioServiceRefs(item, out);
  } else if (value && typeof value === "object") {
    if (typeof value.markId === "string" && Number.isInteger(value.service) && value.service >= 0) {
      out.push({ markId: value.markId, service: value.service });
    }
    for (const key of Object.keys(value)) scenarioServiceRefs(value[key], out);
  }
  return out;
}

// ——— проверка объекта —————————————————————————————————————————————————

// Вид проблемы: «error» — объект поломан, «warning» — сделано намеренно, но
// стоит увидеть. Повтор номера — единственное предупреждение: запрещать его
// нельзя, молчать о нём тоже.
//
// Проблема **называет виновника**: `{label}` в тексте — обозначение метки,
// название помещения у контура, подпись блока у группы. Три одинаковые строки
// «метка ссылается на несуществующее помещение» в списке предупреждений
// неразличимы, и посмотреть, о какой из них речь, можно было только кликом.
function problem(code, vars, ref, kind, subject) {
  return {
    code,
    message: text("problems." + code, vars),
    ref: ref || null,
    kind: kind || "error",
    // Ключ принятия: код проблемы и то, о чём она. По умолчанию это `ref` —
    // метка, тип, контур; там, где `ref` только представитель набора,
    // подставляется свой устойчивый признак (`subject`). От ключа зависит,
    // вернётся ли принятое, когда набор под ним изменится.
    key: code + ":" + (subject || ref || ""),
  };
}

// Чем назвать виновника, у которого нет своего обозначения: метка без типа
// обозначение всё-таки имеет («?7» — так её показывает и список меток), а вот
// контур без помещения и группа без меток — нет.
function problemSubject(kind) {
  return strings.subjects[kind] || strings.subjects.mark;
}

function outlineLabel(project, outline) {
  const room = outline && outline.roomId ? findRoom(project, outline.roomId) : null;
  return room ? room.name : problemSubject("outline");
}

/**
 * Знаки, которые носят несколько точечных типов справочника.
 *
 * Правило «у каждого точечного типа свой знак» держалось с первого брифа и
 * было запретом: тест шаблона краснел на повторе. Справочник заказчика его
 * нарушает семь раз подряд — под кругом с крестом сидят Т, С, ПК, ПС, ППл, ЛЮ
 * и Бр, — и нарушает сознательно. Его довод: рядом со знаком на плане
 * **всегда стоит подпись** — Т1, С2, ПК1, — и монтажник читает её, а не форму;
 * правило заводилось, воображая знак без подписи, а такого на плане не бывает.
 *
 * Поэтому повтор стал предупреждением, а не запретом: здесь он собирается,
 * `validate` его называет, панель показывает, а пользователь закрывает строку
 * «так и задумано». Линейные типы сюда не входят — их обозначение не форма, а
 * начертание, и разводит их своя проверка.
 *
 * Возвращает `[{ shape, name, codes, typeIds }]` в порядке справочника.
 */
export function sharedShapes(project) {
  const groups = new Map();
  for (const { types } of typesInOrder(project)) {
    for (const type of types) {
      if (typeKindOf(project, type.id) !== "point") continue;
      const shape = styleOf(project, type.id).shape;
      if (!groups.has(shape)) groups.set(shape, { shape, name: strings.shapes[shape] || shape, codes: [], typeIds: [] });
      const group = groups.get(shape);
      group.codes.push(type.code);
      group.typeIds.push(type.id);
    }
  }
  return [...groups.values()].filter((group) => group.typeIds.length > 1);
}

/**
 * Пары категорий, чьи цвета на плане похожи (ближе `COLOR_NEAR_DISTANCE`).
 *
 * История та же, что у знаков: порог был запретом в тесте шаблона, а справочник
 * заказчика держит пять пар ближе него — и это его выбор, сделанный по числам.
 * Окно выбора цвета при этом строгим и осталось: заводя новую категорию, человек
 * видит занятые и близкие цвета помеченными. Здесь — только рассказать о том,
 * что уже есть в объекте.
 *
 * Возвращает `[{ first, second, distance, categoryIds }]`, ближайшая пара первой.
 */
export function closeCategoryColors(project) {
  // Порядок — тот, в котором категории лежат в объекте: своей сортировки
  // сущностей здесь не заводится, а пары в конце выстраиваются по близости.
  const categories = project && Array.isArray(project.categories) ? project.categories : [];
  const pairs = [];
  for (let i = 0; i < categories.length; i += 1) {
    for (let j = i + 1; j < categories.length; j += 1) {
      const distance = colorDistance(categories[i].color, categories[j].color);
      if (!(distance < COLOR_NEAR_DISTANCE)) continue;
      pairs.push({
        first: categories[i].name,
        second: categories[j].name,
        distance,
        categoryIds: [categories[i].id, categories[j].id],
      });
    }
  }
  return pairs.sort((a, b) => a.distance - b.distance);
}

// Расстояние цвета — число с запятой, как его читает пользователь.
function colorDistanceText(distance) {
  return distance.toFixed(1).replace(".", ",");
}

function installationValidationProblems(project) {
 const result=[];
 for(const mark of project.marks||[]){
  if(mark.mounting&&(!mountingValid(mark.mounting)||(!markPlace(project,mark).object&&effectiveMarkGeometry(project,mark).issues.length)))result.push(problem("mountingMarkInvalid",{label:labelOf(project,mark.id)},mark.id,"warning"));
  if(mark.device?.sectionId&&!openingSectionsOf(project,mark.device.doorId).some(s=>s.id===mark.device.sectionId&&s.operation!=="fixed"))result.push(problem("sensorSectionInvalid",{label:labelOf(project,mark.id)},mark.id,"warning"));
  if(mark.curtainInstallation&&(!curtainInstallationValid(mark.curtainInstallation)||effectiveCurtainGeometry(project,{kind:"mark",id:mark.id},1).issues.length))result.push(problem("curtainMarkIncomplete",{label:labelOf(project,mark.id)},mark.id,"warning"));
 }
 for(const object of project.schemeObjects||[]){
  if(object.mounting&&(!mountingValid(object.mounting)||effectiveObjectGeometry(project,object).issues.length))result.push(problem("mountingObjectInvalid",{name:schemeObjectNameOf(project,object)},object.id,"warning"));
  if(object.curtainInstallation&&(!curtainInstallationValid(object.curtainInstallation)||effectiveCurtainGeometry(project,{kind:"object",id:object.id},1).issues.length))result.push(problem("curtainObjectIncomplete",{name:schemeObjectNameOf(project,object)},object.id,"warning"));
 }
 for(const scheme of project.schemes||[])if(scheme.ceiling&&(!mountingCeilingValid(scheme.ceiling)||effectiveCeilingSurfaces(project,scheme.id,null).issues.length))result.push(problem("ceilingSchemeInvalid",{name:scheme.name},scheme.id,"warning"));
 for(const outline of project.outlines||[])if(outline.ceiling&&(!mountingCeilingValid(outline.ceiling)||effectiveCeilingSurfaces(project,outline.schemeId,null,outline.id).issues.length))result.push(problem("ceilingOutlineInvalid",{name:outlineLabel(project,outline)},outline.id,"warning"));
 for(const openingId of new Set((project.openingSections||[]).map(r=>r.openingId))){
  const opening=findOpening(project,openingId);
  if(!opening||!openingSectionsValid(openingSectionsOf(project,openingId)))for(const section of openingSectionsOf(project,openingId))result.push(problem("openingSectionInvalid",{id:section.id},section.id,"warning"));
 }
 const owner=row=>!!row.markId!==!!row.objectId&&(row.markId?!!findMark(project,row.markId):!!findSchemeObject(project,row.objectId));
 for(const row of project.mountingConnections||[])if(!owner(row)||!mountingConnectionValid(row))result.push(problem("mountingConnectionInvalid",{id:row.id},row.id,"warning"));
 for(const row of project.objectVolumes||[])if(!findSchemeObject(project,row.objectId)||!clearanceVolumeValid(row))result.push(problem("objectVolumeInvalid",{id:row.id},row.id,"warning"));
 for(const row of project.objectMountSections||[]){
  const refs=[...(Array.isArray(row.freeVolumeIds)?row.freeVolumeIds:[]),...(Array.isArray(row.serviceVolumeIds)?row.serviceVolumeIds:[])];
  if(!findSchemeObject(project,row.objectId)||typeof row.label!=="string"||!["front","back","left","right","top","bottom"].includes(row.surface)||!Array.isArray(row.freeVolumeIds)||!Array.isArray(row.serviceVolumeIds)||refs.some(id=>!project.objectVolumes?.some(v=>v.id===id&&v.objectId===row.objectId))||[["freeVolumeIds","free"],["serviceVolumeIds","service"]].some(([field,kind])=>(row[field]||[]).some?.(id=>project.objectVolumes?.find(v=>v.id===id)?.kind!==kind)))result.push(problem("objectMountSectionInvalid",{id:row.id},row.id,"warning"));
 }
 for(const row of project.curtainRows||[])if(!owner(row)||!curtainRowValid(row))result.push(problem("curtainRowInvalid",{id:row.id},row.id,"warning"));
 return result;
}

export function validate(project) {
  const problems = installationValidationProblems(project);

  const seenCodes = new Map();
  for (const type of project.markTypes) {
    const key = type.code.toUpperCase();
    if (seenCodes.has(key)) problems.push(problem("duplicateCode", { code: type.code }, type.id));
    else seenCodes.set(key, type.id);
    if (!findCategory(project, type.categoryId)) {
      problems.push(problem("typeWithoutCategory", { code: type.code }, type.id));
    }
  }

  const behindTypes = new Map();
  for (const mark of project.marks) {
    const type = findType(project, mark.typeId);
    const label = markLabel(project, mark);
    if (!type) problems.push(problem("markWithoutType", { label }, mark.id));
    if (!findScheme(project, mark.schemeId)) problems.push(problem("markWithoutScheme", { label }, mark.id));
    if (mark.roomId && !findRoom(project, mark.roomId)) problems.push(problem("markWithoutRoom", { label }, mark.id));
    if (!Array.isArray(mark.points) || mark.points.length === 0) {
      problems.push(problem("emptyPoints", { label }, mark.id));
    } else if (mark.kind === "line" && mark.points.length < 2) {
      problems.push(problem("shortLine", { label }, mark.id));
    }

    // Пустая плашка — находка, а не поломка: комментарий без текста занимает
    // место на плане и ничего не сообщает, и о нём стоит сказать вслух.
    // Предупреждения «метка без подписи» у комментария, наоборот, быть не
    // может: подписи у него нет вовсе — вместо неё плашка.
    if (markIsComment(mark) && markCommentText(mark) === "") {
      problems.push(problem("commentEmpty", { label }, mark.id, "warning"));
    }

    for (const controlled of markControlIds(mark)) {
      if (!findMark(project, controlled)) problems.push(problem("controlsMissing", { label }, mark.id));
    }

    // Каналы связей. Оба случая — предупреждения, а не ошибки: объект цел, но
    // читается неоднозначно, и решает пользователь.
    if (type) {
      const channels = typeChannels(project, mark.typeId);
      const links = markControlLinks(mark).filter((link) => findMark(project, link.id));
      // «У ВВ3 две нагрузки, канал не указан» — какая клавиша какую включает,
      // по плану не видно. Одна нагрузка без канала загадки не создаёт, а один
      // канал на шесть светильников — приём заказчика, а не оплошность.
      if (channels > 1 && links.length > 1 && links.some((link) => link.channel === null)) {
        problems.push(problem("controlsChannelMissing", { label, count: links.length }, mark.id, "warning"));
      }
      // Уменьшили число каналов у типа, а связь на третьем осталась. Связь
      // цела и работает как работала — но об этом надо сказать вслух.
      const beyond = [...new Set(links.map((link) => link.channel).filter((value) => value !== null && value > channels))];
      if (beyond.length > 0) {
        problems.push(
          problem(
            "controlsChannelBeyond",
            { label, code: type.code, channels, over: beyond.sort((first, second) => first - second).join(", ") },
            mark.id,
            "warning",
          ),
        );
      }
    }

    if (type) {
      const counter = project.counters[type.code] || 0;
      if (mark.number > counter) behindTypes.set(type.id, type.code);
    }
  }

  // Отставший счётчик — свойство типа, а не каждой его метки.
  for (const [id, code] of behindTypes) problems.push(problem("counterBehind", { code }, id));

  // **Метка в проёме** (таск 128). Та самая проверка, ради которой заказчик
  // просил чертёж на холсте: розетка, попавшая в дверной проём, на монтаже
  // стоит дорого. Это находка, а не поломка: данные целы, а права ли она —
  // решает человек, иногда розетка у самого косяка и задумана.
  for (const mark of project.marks) {
    const opening = markOpeningHit(project, mark);
    if (!opening) continue;
    // Метке в откосе в проёме и место (правка 2026-11-20).
    if (markInReveal(project, mark)) continue;
    // Явная связь контакта с этим проёмом уже задаёт назначенное место.
    // Раму, створку и секцию из неё не выводим; геометрический hit сохраняется.
    if (Object.hasOwn(mark.device || {}, "doorId") && mark.device.doorId === opening.id
      && markDeviceOf(project, mark.id)?.services.some(service => service.type === "ContactSensor")) continue;
    problems.push(
      problem(
        "markInOpening",
        { label: markLabel(project, mark), kind: openingTitle(opening) },
        mark.id,
        "warning",
      ),
    );
  }

  // **Чертёж есть, а на план его не положить** (таск 127). Чертёж виден на
  // подложке только при двух условиях сразу — калибровка и привязка (ADR 008),
  // и когда одного не хватает, холст его просто не рисует. Молчать об этом
  // нельзя: человек чертил и не видит нарисованного, а причина не в нём.
  // Это находка, а не поломка: данные целы, и чинится она двумя кликами.
  for (const scheme of project.schemes) {
    if (wallsOnScheme(project, scheme.id).length === 0 && schemeObjectsOnScheme(project, scheme.id).length === 0) {
      continue;
    }
    if (planMmToFraction(project, scheme.id, { x: 0, y: 0 })) continue;
    // Код пишется словом, а не складывается из переменной: сверка словаря
    // ищет его в исходниках буквально, и склеенный код прошёл бы мимо неё
    // (тем самым путём, от которого `strings.test.js` и заведён).
    if (planPixelsPerMeter(project, scheme.id) > 0) {
      problems.push(problem("drawingNotPlaced", { name: scheme.name }, scheme.id, "warning"));
    } else {
      problems.push(problem("drawingNoScale", { name: scheme.name }, scheme.id, "warning"));
    }
  }

  // **Привязка задана не у всех этажей** (таск 205, G309). Находка, а не
  // поломка: объект цел, а дом в объёме складывается наполовину по привязкам,
  // наполовину по нулям чертежей — и этаж без точки уезжает в сторону.
  //
  // Условие нарочно узкое: говорится об этом только тогда, когда привязку
  // **начали** ставить и бросили на полпути. Если её нет ни у одного этажа —
  // ничего не сломано: этажи совмещаются по началу координат, как до таска, и
  // строка здесь была бы шумом у каждого, у кого в объекте два плана. Слово
  // про «привязки нет вовсе» говорит окно свойств схемы, где её и задают.
  const floored = project.schemes.filter((scheme) => {
    if (schemeFloorOf(project, scheme.id) === null) return false;
    return wallsOnScheme(project, scheme.id).length > 0 || schemeObjectsOnScheme(project, scheme.id).length > 0;
  });
  if (floored.length > 1 && floored.some((scheme) => schemeAnchorOf(project, scheme.id))) {
    for (const scheme of floored) {
      if (schemeAnchorOf(project, scheme.id)) continue;
      problems.push(problem("schemeAnchorMissing", { name: scheme.name }, scheme.id, "warning"));
    }
  }

  // Метка не того вида, что её тип. Это не поломка: так открывается объект,
  // который размечали до того, как у типа появился вид, — линии остались
  // нарисованными, и трогать их молча нельзя. Но и промолчать нельзя:
  // предупреждение называет тип, а решает пользователь.
  for (const type of project.markTypes) {
    const kind = typeKindOf(project, type.id);
    const other = [...typeMarkKinds(project, type.id)].some((item) => item !== kind);
    if (other) problems.push(problem("typeKindMixed", { code: type.code }, type.id, "warning"));
  }

  // Повтор номера — приём заказчика, а не поломка: одно предупреждение на
  // обозначение, с числом меток, чтобы случайный дубль было видно.
  for (const item of repeatedNumbers(project)) {
    problems.push(
      problem(
        "repeatedNumber",
        { label: item.label, count: item.count },
        item.markIds[0],
        "warning",
        // Принимают не «вот эти три метки», а сам приём: тип и номер. Ключ по
        // первой метке вернул бы уже принятое, стоило добавить к группе
        // четвёртый светильник или убрать из неё первый.
        item.typeId + "#" + item.number,
      ),
    );
  }

  // Повтор знака и похожий цвет категорий — сведения об объекте, а не поломка.
  // Справочник заказчика держит и то и другое сознательно (см. `sharedShapes`),
  // и панель показывает это строкой, которую можно закрыть «так и задумано».
  // Ключ принятия — не сам знак, а **состав** под ним: принято «вот эти семь
  // типов носят круг с крестом». Развёл человек знаки руками и завёл новый
  // повтор тем же кругом — состав другой, и он об этом узнает.
  for (const group of sharedShapes(project)) {
    problems.push(
      problem(
        "sharedShape",
        { shape: group.name, codes: group.codes.join(", ") },
        group.typeIds[0],
        "warning",
        sharedShapeSubject(group),
      ),
    );
  }
  for (const pair of closeCategoryColors(project)) {
    problems.push(
      problem(
        "closeColors",
        { first: pair.first, second: pair.second, distance: colorDistanceText(pair.distance) },
        pair.categoryIds[0],
        "warning",
        closeColorsSubject(pair),
      ),
    );
  }

  // Тип разошёлся с общей базой по изображению (таск 218, требование G327).
  // Это тоже сведение о справочнике, а не поломка разметки: справочник
  // копируется в объект при создании, и правка шаблона до него не доезжает —
  // у заказчика так разошлись шесть типов, а у «Ночника» изображения нет
  // вовсе. Строка **предлагает**, а не правит: применяет её человек, а
  // крестиком «так и задумано» закрывает навсегда.
  //
  // Ключ принятия — тип и предложенное имя: сменится предложение в базе —
  // вопрос задаётся заново, переименование кода вопроса не возвращает (как у
  // повтора знака, где ключ считается по идентификаторам типов).
  for (const row of typeViewReview(project)) {
    problems.push(
      problem(
        "typeViewOffer",
        { code: row.code, name: row.name },
        row.typeId,
        "warning",
        typeViewSubject(row),
      ),
    );
  }

  for (const outline of outlinesOf(project)) {
    const label = outlineLabel(project, outline);
    if (!findScheme(project, outline.schemeId)) problems.push(problem("outlineWithoutScheme", { label }, outline.id));
    if (!findRoom(project, outline.roomId)) problems.push(problem("outlineWithoutRoom", { label }, outline.id));
    if (!Array.isArray(outline.points) || outline.points.length < OUTLINE_MIN_POINTS) {
      problems.push(problem("shortOutline", { label }, outline.id));
    }
  }

  for (const placement of placementsOf(project)) {
    // Единицу оборудования называют меткой, на которой она стоит: своего
    // обозначения у неё нет, а найти её пользователь будет по метке.
    const mark = findMark(project, placement.markId);
    const label = mark ? markLabel(project, mark) : problemSubject("placement");
    if (!findEquipment(project, placement.equipmentId)) {
      problems.push(problem("placementWithoutEquipment", { label }, placement.id));
    }
    if (!mark) problems.push(problem("placementWithoutMark", { label }, placement.id));
    for (const link of placementLinkIds(placement)) {
      if (!findMark(project, link)) problems.push(problem("placementLinkMissing", { label }, placement.id));
    }
  }

  for (const group of project.groups) {
    const members = group.markIds.map((markId) => findMark(project, markId)).filter(Boolean);
    const label = blockLabel(project, group.markIds) || problemSubject("group");
    if (members.length < 2) problems.push(problem("smallGroup", { label }, group.id));
    if (new Set(members.map((mark) => mark.schemeId)).size > 1) {
      problems.push(problem("groupAcrossSchemes", { label }, group.id));
    }
  }

  // **Сценарий ссылается на удалённое устройство** (история 1.15). Удаление
  // метки сценарий не трогает: блок со ссылкой остаётся и при исполнении
  // пропускается, — но молчать об этом нельзя. Одна строка на сценарий, а не
  // на блок: чинят сценарий, открыв его. Обход линейный — `validate` зовётся
  // на каждую правку.
  const scenarios = scenariosList(project);
  if (scenarios.length > 0) {
    const live = new Set(project.marks.map((mark) => mark.id));
    // Сколько сервисов у метки — раз на метку, а не на ссылку.
    const counts = new Map();
    const serviceCount = (markId) => {
      if (!counts.has(markId)) {
        const profile = markDeviceOf(project, markId);
        counts.set(markId, profile ? profile.services.length : null);
      }
      return counts.get(markId);
    };
    for (const scenario of scenarios) {
      if (!scenario || scenario.kind !== "block") continue;
      if (scenarioMarkRefs(scenario.targets, []).some((markId) => !live.has(markId))) {
        problems.push(problem("scenarioDeviceMissing", { name: scenario.name || "" }, scenario.id, "warning"));
        continue;
      }
      // Метка жива, а сервиса на этом месте нет: клавишу убрали числом каналов
      // или сервис — правкой аксессуара (`followServiceRefs`).
      const gone = scenarioServiceRefs(scenario.targets, []).some((ref) => {
        const count = serviceCount(ref.markId);
        return count === null || ref.service >= count;
      });
      if (gone) problems.push(problem("scenarioServiceMissing", { name: scenario.name || "" }, scenario.id, "warning"));
    }
  }
  const bindingProfiles = new Map();
  for (const binding of logicBindingsList(project)) {
    if (!binding) continue;
    if (!bindingProfiles.has(binding.markId)) bindingProfiles.set(binding.markId, markDeviceOf(project, binding.markId));
    const profile = bindingProfiles.get(binding.markId);
    if (profile && Number.isInteger(binding.service) && binding.service >= 0 && binding.service < profile.services.length) continue;
    const mark = findMark(project, binding.markId);
    const scenario = findScenario(project, binding.scenarioId);
    problems.push(problem("bindingServiceMissing", { name: scenario?.name || "", label: mark ? markLabel(project, mark) : problemSubject("mark") }, binding.id, "warning"));
  }

  return problems;
}

// ——— принятые предупреждения ————————————————————————————————————————
//
// Повтор номера — приём заказчика: три светильника одной группы носят Т4
// намеренно. Программа об этом знать не может и обязана спросить один раз, а
// потом помнить ответ. Помнить — в самом объекте, как отметку `kindGuessed` у
// типа: файл переезжает на другую машину и открывается вторым человеком из
// общей папки, и ответ должен ехать вместе с ним.
//
// **Ключ принятия** — `problem.key`: код проблемы и то, о чём она. Он нарочно
// не считает меток: принято «Т4 повторяется намеренно», а не «таких меток
// три». Четвёртый светильник в группе не возвращает того, что пользователь уже
// закрыл, — иначе крестик пришлось бы нажимать после каждой новой метки.
// Возвращает предупреждение в работу только сам пользователь, строкой
// «Принято: N».
//
// Номер в ключе — не вечная величина: смыкание номеров меняет Т4 на Т2, и
// принятое переезжает вместе с обозначением (`renumberAccepted` зовётся прямо
// из `compactNumbers`). Слова заказчика: «по метке, типо Т4 — корректно. Но
// это тоже должно переживать уплотнение меток».
//
// Отсюда же цена решения: принятое молчит и тогда, когда повтор сложился
// заново — тем же номером, но из других меток. Поэтому ни одна запись не
// пропадает молча: весь список виден в панели, и каждую строку можно вернуть.

// ——— предупреждения, пришедшие не из рук человека ————————————————————
//
// Два предупреждения говорят не о разметке, а о самом справочнике: один знак
// на нескольких типах и похожий цвет у двух категорий. Справочник заказчика
// держит и то и другое сознательно, и на новом объекте он же и приезжает —
// значит на пустом объекте эти строки говорили бы человеку о том, чего он не
// делал. Слова заказчика: «в стандартной схеме не должно быть предупреждений».
//
// Правило при этом не выброшено. Развёл человек знаки руками, а потом завёл
// новый повтор — предупреждение он получит: принимается только то, что
// приехало со справочником, и только в тот момент, когда справочник приехал —
// при создании объекта и при «Добавить из общей базы». Всё, что появилось
// потом, считается как считалось.
//
// Выбран путь «принять за пользователя», а не «не считать шаблонное
// предупреждением»: второй требует признака «из шаблона» у каждого типа, а
// такой признак поехал бы в данные и начал бы врать при первой же правке
// знака. Принятие — механизм, который в сборке уже есть, и главное: оно
// ничего не прячет. Список принятых виден в панели, каждая строка называет
// то, на что ответили, и возвращается в работу одним нажатием.
// Предложение изображения (таск 218) — третья такая строка, и попадает она
// сюда по тому же доводу: новый объект приезжает со справочником, в котором
// изображения уже расставлены, и предлагать ему нечего. А вот объект, созданный
// из **сохранённого** шаблона, у которого имён нет, строку получит — и это
// верно: справочник у него и правда разошёлся с базой. Поэтому принимается она
// в тот же момент, что и остальные: при создании объекта и при «Добавить из
// общей базы».
export const DICTIONARY_PROBLEM_CODES = ["sharedShape", "closeColors", "typeViewOffer"];

// Предмет предупреждения и его нынешний состав — две разные вещи, и обе нужны.
//
// **Состав** идёт в ключ принятия: принято не «круг с крестом», а «вот эти семь
// типов носят круг с крестом». Состав считается по идентификаторам типов, а не
// по кодам: переименование кода — не повод спрашивать заново, а вот другой
// набор типов под тем же знаком — уже другой вопрос. Отсюда и требование
// тикета: развёл человек знаки руками, а потом завёл новый повтор тем же
// кругом — состав другой, и он получит предупреждение.
//
// **Предмет** (сам знак, сама пара категорий) нужен, чтобы решить, можно ли
// молча принять новый состав: если про этот знак у человека уже висит открытое
// предупреждение, добавление типа из общей базы не имеет права его погасить.
function sharedShapeSubject(group) {
  return group.shape + "#" + [...group.typeIds].sort().join(",");
}

function closeColorsSubject(pair) {
  return [...pair.categoryIds].sort().join("+");
}

// Предмет предложения изображения: тип и то, что предложено. Нынешнее
// изображение в ключ не входит нарочно — сменил человек знак своему типу, и
// картинка под ним поехала, но вопрос остался тем же вопросом.
function typeViewSubject(row) {
  return row.typeId + "#" + row.view;
}

// Нынешние строки справочника: ключ принятия → предмет.
function dictionaryRows(project) {
  const rows = new Map();
  for (const group of sharedShapes(project)) {
    rows.set("sharedShape:" + sharedShapeSubject(group), "sharedShape:" + group.shape);
  }
  for (const pair of closeCategoryColors(project)) {
    const subject = closeColorsSubject(pair);
    rows.set("closeColors:" + subject, "closeColors:" + subject);
  }
  for (const row of typeViewReview(project)) {
    const subject = typeViewSubject(row);
    rows.set("typeViewOffer:" + subject, "typeViewOffer:" + subject);
  }
  return rows;
}

/**
 * Предметы, о которых у человека прямо сейчас висит **открытое** предупреждение
 * справочника: знак, повтор которого он ещё не закрыл, пара категорий, про
 * которую ему ещё не ответили. Снимок берут до операции, приносящей типы из
 * общей базы, — чтобы та не погасила вопрос, который уже задан.
 */
export function openDictionarySubjects(project) {
  const open = new Set();
  for (const [key, subject] of dictionaryRows(project)) {
    if (!problemAccepted(project, key)) open.add(subject);
  }
  return open;
}

// Принять строки справочника, предмет которых в `known` ещё не значился.
// Принимать нечего — возвращается **тот же** объект: ни `updatedAt`, ни лишнего
// шага истории эта тишина не стоит.
function acceptFromDictionary(project, known) {
  const rows = dictionaryRows(project);
  const fresh = validate(project).filter(
    (problem) =>
      DICTIONARY_PROBLEM_CODES.includes(problem.code) &&
      rows.has(problem.key) &&
      !known.has(rows.get(problem.key)) &&
      !problemAccepted(project, problem.key),
  );
  if (fresh.length === 0) return project;
  const stamp = nowIso();
  const records = fresh.map((problem) => ({
    key: problem.key,
    code: problem.code,
    kind: "warning",
    label: String(problem.message || ""),
    at: stamp,
  }));
  return { ...project, accepted: [...acceptedOf(project), ...records] };
}

function acceptedOf(project) {
  return project && Array.isArray(project.accepted) ? project.accepted : [];
}

/**
 * Принятые предупреждения в порядке принятия:
 * `[{key, code, kind, label, at}]`. `label` — текст на момент принятия: это
 * то, на что пользователь ответил «так и задумано», и показывать в списке
 * принятых надо именно его, даже когда виновника уже нет.
 */
export function acceptedProblems(project) {
  return acceptedOf(project).slice();
}

/** Принято ли предупреждение с таким ключом. */
export function problemAccepted(project, key) {
  if (!key) return false;
  return acceptedOf(project).some((item) => item.key === key);
}

/**
 * «Так и задумано»: предупреждение уходит из списка, ответ остаётся в объекте.
 * Принимается и ошибка — объект принадлежит пользователю, — но её вид
 * запоминается, чтобы в списке принятых порванную связь было видно.
 * Принято повторно — возвращается **тот же** объект: ни второй записи, ни
 * лишнего шага истории.
 */
export function acceptProblem(project, problem) {
  if (!project || !problem || !problem.key) return { project };
  if (problemAccepted(project, problem.key)) return { project };
  const record = {
    key: problem.key,
    code: problem.code,
    kind: problem.kind === "warning" ? "warning" : "error",
    label: String(problem.message || ""),
    at: nowIso(),
  };
  return { project: withProject(project, { accepted: [...acceptedOf(project), record] }) };
}

/**
 * Вернуть принятое в работу: запись уходит, и предупреждение снова считается —
 * если оно всё ещё есть. Нечего возвращать — тот же объект.
 */
export function unacceptProblem(project, key) {
  if (!project) return { project };
  const list = acceptedOf(project);
  const next = list.filter((item) => item.key !== key);
  if (next.length === list.length) return { project };
  return { project: withProject(project, { accepted: next }) };
}

/**
 * Перенос принятого на новые номера. Смыкание меняет Т4 на Т2, и ответ «так и
 * задумано» обязан переехать вместе с обозначением: иначе он повиснет на
 * номере, которого больше нет, а на новом номере тот же вопрос задастся
 * заново — пользователь ответит дважды на одно и то же.
 *
 * Зовётся из `compactNumbers` по её же таблице замен, поэтому работает и для
 * «у всех типов» (`compactAllNumbers` считает той же функцией), и в том же
 * шаге истории: отмена смыкания возвращает и номера, и принятия.
 *
 * Номер, под которым меток уже нет, смыкание не переносит — переносить его
 * некуда; такая запись остаётся в списке принятых и видна пользователю.
 *
 * Переносить нечего — `null`: объект прежнего формата не должен обзавестись
 * пустым списком принятых только потому, что в нём сомкнули номера.
 */
function renumberAccepted(project, typeId, code, renumbered) {
  const list = acceptedOf(project);
  if (list.length === 0) return null;
  const prefix = "repeatedNumber:" + typeId + "#";
  let changed = false;
  const next = list.map((record) => {
    if (typeof record.key !== "string" || !record.key.startsWith(prefix)) return record;
    const was = Number(record.key.slice(prefix.length));
    const now = renumbered.get(was);
    if (!now || now === was) return record;
    changed = true;
    return { ...record, key: prefix + now, label: relabelAccepted(record.label, code + was, code + now) };
  });
  return changed ? next : null;
}

/**
 * Перенос принятого на номера, разведённые слиянием.
 *
 * Слияние двух экземпляров объекта иногда обязано развести номер: двое, не
 * видя друг друга, выдали новым меткам одно обозначение. Если переезжает целая
 * намеренная группа («три светильника Т4»), вместе с ней обязан переехать и
 * ответ «так и задумано» — иначе на новом номере тот же вопрос задастся
 * заново, и задастся молча, потому что слияние применяется без спроса.
 *
 * `moves` — `[{typeId, code, from, to, keepFrom}]`. `keepFrom` говорит, что на
 * старом номере повтор остался (номер разошёлся надвое): тогда ответ не
 * переезжает, а **копируется** — пользователь отвечал про эти метки, и обе
 * половины несут тот же замысел. Без `keepFrom` запись переименовывается.
 *
 * Своя запись не подменяется: если на новом номере ответ уже есть, чужой
 * поверх него не ложится. Переносить нечего — `null`: объект прежнего формата
 * не обзаводится пустым списком принятых из-за чужого слияния.
 */
export function renumberAcceptedRepeats(project, moves) {
  const list = acceptedOf(project);
  if (list.length === 0 || !Array.isArray(moves) || moves.length === 0) return null;
  const keys = new Set(list.map((record) => record.key));
  const renamed = new Map();
  const added = [];
  for (const move of moves) {
    if (!move || !move.typeId || move.from === move.to) continue;
    const prefix = "repeatedNumber:" + move.typeId + "#";
    const fromKey = prefix + move.from;
    const toKey = prefix + move.to;
    if (!keys.has(fromKey) || keys.has(toKey) || renamed.has(fromKey)) continue;
    const record = list.find((item) => item.key === fromKey);
    const next = {
      ...record,
      key: toKey,
      label: relabelAccepted(record.label, move.code + move.from, move.code + move.to),
    };
    keys.add(toKey);
    if (move.keepFrom) added.push(next);
    else renamed.set(fromKey, next);
  }
  if (renamed.size === 0 && added.length === 0) return null;
  const next = list.map((record) => renamed.get(record.key) || record);
  return added.length === 0 ? next : [...next, ...added];
}

// Обозначение в запомненном тексте: «Т4 — таких меток 3» после смыкания читается
// как «Т2 — таких меток 3». Меняется только обозначение в начале строки и только
// целиком — «Т1» внутри «Т10» не тронется.
function relabelAccepted(label, from, to) {
  const value = String(label == null ? "" : label);
  if (!value.startsWith(from)) return value;
  const rest = value.slice(from.length);
  if (/^\d/.test(rest)) return value;
  return to + rest;
}

// Общая правка выборки. Ни одного поля первой метки не переносим неявно.
function selectionMarks(project, ids) {
  const unique = [...new Set(ids || [])];
  if (!unique.length) throw new Error(strings.selectionEdit.invalidSelection);
  const marks = unique.map((id) => requireMark(project, id));
  if (new Set(marks.map((mark) => mark.schemeId)).size !== 1) throw new Error(strings.selectionEdit.invalidSelection);
  return marks;
}

export function selectionProperties(project, ids) {
  const marks = selectionMarks(project, ids);
  const values = {
    typeId: (mark) => mark.typeId,
    roomId: (mark) => markRoomManual(mark) ? mark.roomId || "" : "@auto",
    location: (mark) => mark.location || "",
    heightAboveFloor: (mark) => effectiveMarkPlace(project, mark).heightAboveFloor,
    equipmentId: (mark) => {
      const placed = placementsAt(project, mark.id);
      return placed.length > 1 ? "@multiple" : placed[0]?.equipmentId || "";
    },
  };
  const fields = {};
  for (const [key, read] of Object.entries(values)) {
    const value = read(marks[0]);
    fields[key] = { value, mixed: marks.some((mark) => read(mark) !== value) };
  }
  return { count: marks.length, ids: marks.map((mark) => mark.id), fields,
    electrical: marks.every((mark) => !markIsComment(mark)),
    kind: marks.every((mark) => mark.kind === marks[0].kind) ? marks[0].kind : null };
}

export function updateSelectedMarks(project, ids, patch = {}) {
  const marks = selectionMarks(project, ids);
  const allowed = new Set(["typeId", "roomId", "location", "heightAboveFloor", "equipmentId"]);
  if (Object.keys(patch).some((key) => !allowed.has(key))) throw new Error(strings.selectionEdit.invalidField);
  if (!Object.keys(patch).length) return { project, ids: marks.map((mark) => mark.id) };
  if (("heightAboveFloor" in patch || "equipmentId" in patch) && marks.some(markIsComment)) {
    throw new Error(strings.selectionEdit.comments);
  }
  if ("roomId" in patch && patch.roomId && patch.roomId !== "@auto" && !findRoom(project, patch.roomId)) {
    throw new Error(strings.selectionEdit.invalidRoom);
  }
  if ("equipmentId" in patch) {
    if (patch.equipmentId) requireEquipment(project, patch.equipmentId);
    if (marks.some((mark) => placementsAt(project, mark.id).length > 1)) throw new Error(strings.selectionEdit.multipleEquipment);
  }
  let next = project;
  for (const mark of marks) {
    if ("typeId" in patch) next = changeMarkType(next, mark.id, patch.typeId).project;
    const fields = {};
    if ("roomId" in patch) {
      fields.roomManual = patch.roomId !== "@auto";
      fields.roomId = patch.roomId === "@auto" ? mark.roomId : patch.roomId || null;
    }
    if ("location" in patch) fields.location = String(patch.location || "");
    if (Object.keys(fields).length) next = updateMark(next, mark.id, fields).project;
    if ("heightAboveFloor" in patch) next=setEffectiveMarkDimensions(next,mark.id,{heightAboveFloor:patch.heightAboveFloor}).project;
    if ("equipmentId" in patch) {
      const placed = placementsAt(next, mark.id)[0];
      if (placed) {
        next = patch.equipmentId
          ? updatePlacement(next, placed.id, {equipmentId: patch.equipmentId}).project
          : deletePlacement(next, placed.id).project;
      } else if (patch.equipmentId) next = addPlacement(next, {markId: mark.id, equipmentId: patch.equipmentId}).project;
    }
  }
  if (patch.roomId === "@auto") next = applyRoomOutlines(next, marks[0].schemeId).project;
  return { project: next, ids: marks.map((mark) => mark.id) };
}

function selectionArrangeUnits(project, ids) {
  const selected=selectionMarks(project,ids),units=[],seen=new Set();
  const scheme=requireScheme(project,selected[0].schemeId);
  for(const selectedMark of selected) {
    if(seen.has(selectedMark.id)) continue;
    const group=selectedMark.groupId&&findGroup(project,selectedMark.groupId);
    const members=group ? group.markIds.map(id=>requireMark(project,id)) : [selectedMark];
    if(members.some(mark=>mark.schemeId!==scheme.id)) throw new Error(strings.selectionEdit.invalidSelection);
    members.forEach(mark=>seen.add(mark.id));
    const points=members.flatMap(mark=>markPlaceHolder(project,mark).points.map(point=>({x:point.x*scheme.width,y:point.y*scheme.height})));
    units.push({ids:members.map(mark=>mark.id),points,groupId:group?.id||null});
  }
  return {scheme,units,ids:[...seen]};
}

function selectionArrangeFraction(scheme,matrix,point) {
  const next=arrangePoint(matrix,{x:point.x*scheme.width,y:point.y*scheme.height});
  return {x:next.x/scheme.width,y:next.y/scheme.height};
}
function selectionArrangeInside(points) {
  if(points.some(p=>![p.x,p.y].every(Number.isFinite)||p.x < -1e-9||p.y < -1e-9||p.x > 1+1e-9||p.y > 1+1e-9)) throw new Error(strings.arrange.outside);
}
function selectionArrangeObject(project,scheme,object,matrix) {
  object=effectiveSchemeObject(project,object);
  const transform=point=>{
    const fraction=planMmToFraction(project,scheme.id,point);
    if(!fraction) throw new Error(strings.arrange.noOrigin);
    return planFractionToMm(project,scheme.id,selectionArrangeFraction(scheme,matrix,fraction));
  };
  const corners=schemeObjectCorners(object).map(point=>planMmToFraction(project,scheme.id,point));
  if(corners.some(p=>!p)) throw new Error(strings.arrange.noOrigin);
  selectionArrangeInside(corners.map(point=>selectionArrangeFraction(scheme,matrix,point)));
  if(object.shape==="polyline") return {pointsMm:object.pointsMm.map(transform)};
  const origin=planOriginOf(project,scheme.id);
  const angle=((object.turnDeg||0)+(origin?.turn||0))*Math.PI/180;
  const mirrorFactor=matrix.a*matrix.d-matrix.b*matrix.c<0?-1:1;
  const direction={x:Math.cos(angle)*mirrorFactor,y:Math.sin(angle)*mirrorFactor};
  const turnDeg=(Math.atan2(matrix.b*direction.x+matrix.d*direction.y,matrix.a*direction.x+matrix.c*direction.y)*180/Math.PI-(origin?.turn||0)+720)%360;
  return {atMm:transform(object.atMm),turnDeg:Math.round(turnDeg*1e8)/1e8,mirror:matrix.a*matrix.d-matrix.b*matrix.c<0?!object.mirror:!!object.mirror};
}

export function selectionArrangement(project, ids, options) {
  const selected=selectionArrangeUnits(project,ids),{scheme,units}=selected;
  const matrices=arrangeMatrices(units,options,planPixelsPerMeter(project,scheme.id));
  if(options.kind==="repeat" && selected.ids.length*options.count>2000) throw new Error(strings.arrange.invalidCount);
  const rows=matrices.map(row=>({ ...row,groupId:units[row.index].groupId,marks:units[row.index].ids.map(id=>{
    const mark=requireMark(project,id),held=markPlaceHolder(project,mark);
    const points=held.points.map(point=>selectionArrangeFraction(scheme,row.matrix,point));
    selectionArrangeInside(points);
    const object=held.object ? {id:held.object.id,patch:selectionArrangeObject(project,scheme,held.object,row.matrix)} : null;
    return {id,points,object};
  })}));
  const selectedIds=new Set(selected.ids);
  const externalLinks=selected.ids.reduce((count,id)=>count+markControlIds(requireMark(project,id)).filter(target=>!selectedIds.has(target)).length,0);
  return {...selected,schemeId:scheme.id,rows,externalLinks};
}

export function arrangeSelectedMarks(project, ids, options) {
  const plan=selectionArrangement(project,ids,options);
  if(options.kind==="repeat") return selectionRepeatMarks(project,plan,options);
  let next=project;
  const movedObjects=new Set();
  for(const row of plan.rows) for(const item of row.marks) {
    if(item.object) {
      if(!movedObjects.has(item.object.id)){
       const body=findSchemeObject(next,item.object.id),before=effectiveObjectGeometry(next,body).pointMm,after=item.object.patch.atMm;
       if(body.mounting&&before&&after)next=moveEntityMounting(next,{kind:"object",id:body.id},{x:after.x-before.x,y:after.y-before.y}).project;
       next=updateSchemeObject(next,item.object.id,item.object.patch).project;
      }
      movedObjects.add(item.object.id);
    } else next=updateMarkPoints(next,item.id,item.points).project;
  }
  return {project:next,ids:plan.ids};
}

function selectionRepeatMarks(project,plan,options) {
  let next=project;
  const ids=[];
  for(let copy=1;copy<options.count;copy++) {
    const rows=plan.rows.filter(row=>row.copy===copy);
    const mapping=new Map();
    const objects=new Map();
    const numbers=new Map();
    for(const row of rows) for(const item of row.marks) {
      const original=requireMark(project,item.id);
      const made=addMark(next,{schemeId:plan.schemeId,typeId:original.typeId,kind:original.kind,points:item.points,blockMode:"single"});
      next=made.project;
      const copied={...clone(original),id:made.mark.id,number:made.mark.number,points:item.points,groupId:null,controls:[]};
      delete copied.objectId;
      // Привязку к комнате/стене вычислит общий commit по новому месту.
      copied.roomManual=false;copied.roomId=null;delete copied.wallId;delete copied.wallSide;delete copied.wallAlongMm;
      if(item.object) {
        let objectId=objects.get(item.object.id);
        if(!objectId) {
          const old=findSchemeObject(project,item.object.id);
          const added=addSchemeObject(next,{...old,...item.object.patch});
          next=added.project;
          objectId=added.schemeObject.id;objects.set(old.id,objectId);
          const snapshot=mountingCopySnapshot(project,{kind:"object",id:old.id}),at=item.object.patch.atMm,from=snapshot.pointMm;
          next=mountingCopyTo(next,snapshot,{kind:"object",id:objectId},at&&from?{x:at.x-from.x,y:at.y-from.y}:{x:0,y:0});
          if(old.colors) next=withProject(next,{schemeObjects:next.schemeObjects.map(object=>object.id===objectId?{...object,colors:clone(old.colors)}:object)});
        }
        copied.objectId=objectId;
      }
      const numberKey=original.typeId+":"+original.number;
      if(numbers.has(numberKey)) copied.number=numbers.get(numberKey);else numbers.set(numberKey,copied.number);
      next=withProject(next,{marks:next.marks.map(mark=>mark.id===copied.id?copied:mark)});
      {
       const snapshot=mountingCopySnapshot(project,{kind:"mark",id:original.id});
       if(item.object){snapshot.mounting=null;snapshot.curtainInstallation=null;}
       const at=planFractionToMm(next,plan.schemeId,item.points[0]),from=snapshot.pointMm;
       next=mountingCopyTo(next,snapshot,{kind:"mark",id:copied.id},at&&from?{x:at.x-from.x,y:at.y-from.y}:{x:0,y:0});
      }
      mapping.set(original.id,copied.id);ids.push(copied.id);
    }
    for(const [oldId,newId] of objects)next=remapRepeatedMountingHost(next,project,{kind:"object",id:oldId},{kind:"object",id:newId},objects);
    for(const [oldId,newId] of mapping)next=remapRepeatedMountingHost(next,project,{kind:"mark",id:oldId},{kind:"mark",id:newId},objects);
    for(const row of rows) {
      if(!row.groupId||row.marks.length<2) continue;
      const mint=idMint(next),old=findGroup(project,row.groupId),markIds=row.marks.map(item=>mapping.get(item.id));
      const group={...clone(old),id:mint.next("groups"),markIds};
      next=withProject(next,{groups:[...next.groups,group],counters:mint.counters,marks:next.marks.map(mark=>markIds.includes(mark.id)?{...mark,groupId:group.id}:mark)});
    }
    for(const oldId of plan.ids) {
      const old=requireMark(project,oldId),newId=mapping.get(oldId);
      if(!markIsComment(old)) {
        const controls=(old.controls||[]).filter(link=>mapping.has(typeof link==="string"?link:link.id)).map(link=>typeof link==="string"?mapping.get(link):{...link,id:mapping.get(link.id)});
        if(controls.length) next=setMarkControls(next,newId,controls).project;
      }
      for(const placement of placementsAt(project,oldId)) {
        next=addPlacement(next,{equipmentId:placement.equipmentId,markId:newId,links:placementLinkIds(placement).filter(id=>mapping.has(id)).map(id=>mapping.get(id))}).project;
      }
    }
  }
  return {project:next,ids};
}
// Добавить к import в model.js:
// import { savedViewData, savedViewsInOrder } from "./savedViews.js";

export function findSavedView(project, viewId) {
  return savedViewsInOrder(project).find((view) => view.id === viewId) || null;
}

function savedViewFields(project, data, allowMissingScheme = false) {
  const next = savedViewData(data);
  if (!next) throw new Error(strings.savedViews.invalid);
  if (!allowMissingScheme && !findScheme(project, next.schemeId)) throw new Error(strings.savedViews.missingScheme);
  return next;
}

export function addSavedView(project, data) {
  const fields = savedViewFields(project, data);
  const list = savedViewsInOrder(project);
  const mint = idMint(project);
  const savedView = { id: mint.next("savedViews"), ...fields, order: list.length };
  return { project: withProject(project, { savedViews: [...list, savedView], counters: mint.counters }), savedView };
}

export function updateSavedView(project, viewId, patch = {}) {
  const current = findSavedView(project, viewId);
  if (!current) throw new Error(strings.savedViews.notFound);
  // Потерявший схему ракурс можно переименовать и удалить, не пряча запись.
  const replacing = ["schemeId", "camera", "visibility", "settings", "hiddenObjectIds", "categoryIds", "typeIds", "roomId"].some((key) => Object.prototype.hasOwnProperty.call(patch, key));
  const fields = savedViewFields(project, { ...current, ...patch }, !replacing);
  const savedView = { id: current.id, ...fields, order: current.order };
  if (JSON.stringify(current) === JSON.stringify(savedView)) return { project, savedView: current };
  return { project: withProject(project, { savedViews: savedViewsInOrder(project).map((entry) => entry.id === viewId ? savedView : entry) }), savedView };
}

export function deleteSavedView(project, viewId) {
  if (!findSavedView(project, viewId)) throw new Error(strings.savedViews.notFound);
  const savedViews = savedViewsInOrder(project).filter((entry) => entry.id !== viewId).map((entry, order) => entry.order === order ? entry : { ...entry, order });
  const next = withProject(project, { savedViews });
  if (!savedViews.length) delete next.savedViews;
  return { project: next };
}
// Requires imports from ./reviewNotes.js:
// reviewNoteRead, reviewReplyRead, reviewNotesRead, reviewNotesMerge,
// reviewNotesError, reviewNotesSource, reviewProjectFingerprint.

export function addReviewNote(project, input = {}) {
  if ((project.reviewNotes || []).length >= REVIEW_NOTE_LIMIT) throw reviewNotesError("reviewNoteLimit");
  const scheme = findScheme(project, input.schemeId);
  if (!scheme) throw reviewNotesError("reviewNoteInvalid");
  const mint = idMint(project);
  const now = nowIso();
  const note = reviewNoteRead({
    id: mint.next("reviewNotes"), key: newStorageId(), revision: newStorageId(), baseRevision: null, ancestors: [],
    schemeId: scheme.id, schemeName: scheme.name || "", x: input.x, y: input.y,
    text: typeof input.text === "string" ? input.text.trim() : input.text,
    author: typeof input.author === "string" ? input.author.trim() : input.author,
    createdAt: now, updatedAt: now, status: "open", replies: [],
    source: reviewNotesSource(input.source || { updatedAt: project.updatedAt, fingerprint: reviewProjectFingerprint(project) }),
  });
  return { project: withProject(project, { reviewNotes: [...(project.reviewNotes || []), note], counters: mint.counters }), note };
}

export function updateReviewNote(project, noteId, patch = {}) {
  const before = (project.reviewNotes || []).find(note => note.id === noteId);
  if (!before || before.deleted || Object.keys(patch).some(key => !["text", "author", "status"].includes(key))) throw reviewNotesError("reviewNoteInvalid");
  const fields = { ...patch };
  for (const key of ["text", "author"]) if (typeof fields[key] === "string") fields[key] = fields[key].trim();
  if (Object.keys(fields).every(key => fields[key] === before[key])) return { project, note: before };
  const note = reviewNoteRead({ ...before, ...fields, revision: newStorageId(), baseRevision: before.revision, ancestors: [...(before.ancestors || []), before.revision], updatedAt: nowIso() });
  return { project: withProject(project, { reviewNotes: project.reviewNotes.map(item => item.id === noteId ? note : item) }), note };
}

/** Сохраняем ревизию удаления: повтор старого пакета не возвращает обсуждение. */
export function deleteReviewNote(project, noteId) {
  const before = (project.reviewNotes || []).find(note => note.id === noteId);
  if (!before) throw reviewNotesError("reviewNoteInvalid");
  if (before.deleted) return { project, note: before };
  const note = reviewNoteRead({ ...before, deleted: true, revision: newStorageId(),
    baseRevision: before.revision, ancestors: [...(before.ancestors || []), before.revision], updatedAt: nowIso() });
  return { project: withProject(project, { reviewNotes: project.reviewNotes.map(item => item.id === noteId ? note : item) }), note };
}

export function addReviewReply(project, noteId, input = {}) {
  const before = (project.reviewNotes || []).find(note => note.id === noteId);
  if (!before || before.deleted) throw reviewNotesError("reviewNoteInvalid");
  const mint = idMint(project);
  const reply = reviewReplyRead({ id: mint.next("reviewReplies"), key: newStorageId(),
    text: typeof input.text === "string" ? input.text.trim() : input.text,
    author: typeof input.author === "string" ? input.author.trim() : input.author, createdAt: nowIso() });
  const note = reviewNoteRead({ ...before, replies: [...(before.replies || []), reply] });
  return { project: withProject(project, { reviewNotes: project.reviewNotes.map(item => item.id === noteId ? note : item), counters: mint.counters }), note, reply };
}

export function importReviewNotes(project, input) {
  const pack = reviewNotesRead(input, project.key);
  return mergeProjectReviewNotes(project, pack.notes);
}

// Слияние файлов проекта уже проверило родство; ключи доставки заметок
// и ответов объединяются здесь с переназначением локальных номеров.
export function mergeProjectReviewNotes(project, notesToMerge) {
  const result = reviewNotesMerge(project.reviewNotes || [], notesToMerge);
  if (!result.changed) return { ...result, project };
  const mint = idMint(project);
  const known = new Map((project.reviewNotes || []).map(note => [note.key, note]));
  const notes = result.notes.map(note => {
    const before = known.get(note.key);
    if (before === note) return note;
    const replies = new Map((before && before.replies || []).map(reply => [reply.key, reply]));
    return { ...note, id: before ? before.id : mint.next("reviewNotes"),
      replies: (note.replies || []).map(reply => replies.get(reply.key) || { ...reply, id: mint.next("reviewReplies") }) };
  });
  return { ...result, project: withProject(project, { reviewNotes: notes, counters: mint.counters }) };
}

/** Первый явный физический кабель; управление и профиль аксессуара не меняются. */
export function electricalMarkIsPhysical(project,markOrId) {
  const mark=typeof markOrId==="string"?project.marks?.find(item=>item.id===markOrId):markOrId;
  if(!mark||mark.kind==="comment")return false;
  if(mark.electrical?.nature)return mark.electrical.nature==="physical";
  return markDeviceOf(project,mark.id)?.kind!=="virtualSwitch";
}
export function createRoutingLine(project, input) {
  for(const end of [input?.source,input?.junction,...(Array.isArray(input?.recipients)?input.recipients:[])].filter(Boolean)) {
    const markId=end.nodeId?project.routingNodes?.find(node=>node.id===end.nodeId)?.host?.markId:end.host?.markId;
    if(markId&&markId!=="0"&&!electricalMarkIsPhysical(project,markId))return {project,changed:false,problems:[{...routingIssue("virtualPhysicalAssignment","host",[{collection:"marks",id:markId}]),messageKey:"electricalProject.problems.virtualPhysicalAssignment"}]};
  }
  const mint = idMint(project);
  const prepared = routingPrepareLine(project, input, mint);
  if (prepared.problems.length) return { project, changed: false, problems: prepared.problems };
  const checked = routingPreparePatch(project, { put: prepared.patch }, {}, mint);
  if (checked.problems.length) return { project, changed: false, problems: checked.problems };
  const after = withProject(project, { ...prepared.patch, counters: mint.counters, routingVersion: 1, formatVersion: FORMAT_VERSION_ROUTING });
  return { project: { ...after, formatVersion: projectFormatVersion(after) }, changed: true, problems: [], line: prepared.line };
}

/** Атомарный типизированный монтажный patch; mint не меняет исходный объект. */
export function applyRoutingPatch(project, patch, options = {}) {
  const mint = idMint(project);
  const prepared = routingPreparePatch(project, patch, options, mint);
  if (prepared.problems.length || !prepared.patch) return { project, changed: false, problems: prepared.problems };
  const after = withProject(project, { ...prepared.patch, counters: mint.counters, routingVersion: 1, formatVersion: FORMAT_VERSION_ROUTING });
  return { project: { ...after, formatVersion: projectFormatVersion(after) }, changed: true, problems: [] };
}

/** Accept one sealed physical routing proposal through the ordinary model writer. */
export function applyRoutingProposal(project, proposal) {
  return routingApplyProposal(project, proposal, applyRoutingPatch);
}

export function setRoutingLedFeeds(project, input) {
  if(input?.markId&&!electricalMarkIsPhysical(project,input.markId))return {project,changed:false,problems:[{...routingIssue("virtualPhysicalAssignment","markId",[{collection:"marks",id:input.markId}]),messageKey:"electricalProject.problems.virtualPhysicalAssignment"}]};
  return routingSetLedFeeds(project, input, applyRoutingPatch);
}

export function setMarkElectrical(project, markId, input, options = {}) {
  const mark = project.marks.find(item => item.id === markId && item.kind !== "comment");
  const prepared = electricalMarkData(input,project,markId);
  if (!mark || prepared.problems.length || options.expectedStamp && options.expectedStamp !== routingInputStamp(project)) return { project, changed: false, problems: prepared.problems.length ? prepared.problems : [routingIssue("stale")] };
  if (routingInputStamp(mark.electrical || null) === routingInputStamp(prepared.value)) return { project, changed: false, problems: [] };
  const next = { ...mark };
  if (prepared.value) next.electrical = prepared.value; else delete next.electrical;
  const after = withProject(project, { marks: project.marks.map(item => item.id === markId ? next : item) });
  return { project: { ...after, formatVersion: projectFormatVersion(after) }, changed: true, problems: [] };
}

// ——— Explicit installation geometry (E5), additive to markPlace ———
export function effectiveCeilingSurfaces(project,schemeId,pointMm,outlineId=null) {
 const fraction=pointMm?planMmToFraction(project,schemeId,pointMm):null;
 const outline=outlineId?(project.outlines||[]).find(o=>o.id===outlineId&&o.schemeId===schemeId):fraction?outlineAtPoint(project,schemeId,fraction):null;
 const scheme=findScheme(project,schemeId);
 const ceiling=outline?.ceiling||scheme?.ceiling;
 const legacy=wallHeightOf(project,{schemeId,roomId:outline?.roomId});
 const slope=pointMm?slopeAtPoint(project,schemeId,pointMm):null;
 const sloped=!!slope;
 const slopeHeightMm=sloped?slopesHeightAt(outlineSlopes(outline),pointMm,ceiling?.finished?.heightMm??legacy):null;
 const base=resolveCeilingSurfaces({ceiling,legacyFinishedMm:legacy,slopeHeightMm,sloped,hasCeiling:outline?outlineHasCeiling(project,outline):true});
 let normal={x:0,y:0,z:1};
 if(sloped&&Number.isFinite(slopeHeightMm)){
  const dx=slopesHeightAt(outlineSlopes(outline),{x:pointMm.x+1,y:pointMm.y},base.finishedMm)-slopeHeightMm;
  const dy=slopesHeightAt(outlineSlopes(outline),{x:pointMm.x,y:pointMm.y+1},base.finishedMm)-slopeHeightMm;
  if(Number.isFinite(dx)&&Number.isFinite(dy))normal={x:-dx,y:-dy,z:1};
 }
 return {...base,outlineId:outline?.id||null,sloped,normal};
}

// Display adapter. Legacy records retain exactly the old reader's result.
export function effectiveMarkPlace(project,mark) {
 const place=markPlace(project,mark);
 const entity=place.object||mark;
 if(!entity?.mounting){
  if(entity?.curtainInstallation&&mark.kind==="line"){
   const curtain=effectiveCurtainGeometry(project,{kind:"mark",id:mark.id});
   const points=curtain.pointsMm.map(p=>planMmToFraction(project,mark.schemeId,p));
   if(points.length>=2&&points.every(Boolean))return {...place,points,bridged:true,curtainGeometry:curtain};
  }
  return place;
 }
 const g=effectiveMarkGeometry(project,mark);
 const fraction=g.pointMm?planMmToFraction(project,mark.schemeId,g.pointMm):null;
 const linePoints=mark.kind==="line"?(entity.curtainInstallation?effectiveCurtainGeometry(project,{kind:"mark",id:mark.id}).pointsMm:effectiveMarkPath(project,mark).vertices).map(p=>planMmToFraction(project,mark.schemeId,p)):null;
 const size=g.body?.sizeMm;
 const upright=g.orientation==="upright";
 const sizes={...place.sizes,heightAboveFloor:g.centerMm,heightAboveFloorFrom:"mounting",heightAboveFloorOwn:true};
 if(size){sizes.length=size.x;sizes.width=upright?size.z:size.y;sizes.depth=upright?size.y:size.z;}
 return {...place,atMm:g.pointMm,points:mark.kind==="point"&&fraction?[fraction]:linePoints?.every(Boolean)?linePoints:place.points,
  bridged:!!fraction,turnDeg:Math.atan2(g.frame.x.y,g.frame.x.x)*180/Math.PI,sizes,heightAboveFloor:g.centerMm,
  orientation:g.orientation,geometry:g};
}
export function effectiveSchemeObject(project,object) {
 if(!object?.mounting)return object;
 const g=effectiveObjectGeometry(project,object);
 if(!g.pointMm)return object;
 return {...object,atMm:g.pointMm,turnDeg:Math.atan2(g.frame.x.y,g.frame.x.x)*180/Math.PI,
  heightAboveFloorMm:g.bottomMm,heightMm:g.body?.sizeMm.z??object.heightMm};
}
function moveEntityMounting(project,target,deltaMm) {
 const entity=mountingEntity(project,target);
 const geometry=target.kind==="mark"?effectiveMarkGeometry(project,entity):effectiveObjectGeometry(project,entity);
 if(!entity?.mounting||!geometry.pointMm)return {project,changed:false};
 const mount=clone(entity.mounting);
 const host=mountingHostContext(project,entity,new Set(target.kind==="object"?[entity.id]:[]));
 if(["free","floor","ceiling"].includes(mount.host.kind)){
  mount.position={...mount.position,xMm:geometry.pointMm.x+deltaMm.x,yMm:geometry.pointMm.y+deltaMm.y};
 }else{
  if(!host.hostFrame?.origin)return {project,changed:false};
  const frame=host.hostFrame;
  const dx=geometry.pointMm.x+deltaMm.x-frame.origin.x;
  const dy=geometry.pointMm.y+deltaMm.y-frame.origin.y;
  mount.position={...mount.position,alongMm:dx*frame.x.x+dy*frame.x.y,[host.hostHorizontal?"acrossMm":"normalMm"]:dx*frame.y.x+dy*frame.y.y};
 }
 return setEntityMounting(project,target,{mounting:mount});
}

function remapRepeatedMountingHost(project,source,oldTarget,newTarget,objects) {
 const original=mountingEntity(source,oldTarget);
 const host=original.mounting?.host;
 if(host?.kind!=="objectSection"||!objects.has(host.id))return project;
 const objectId=objects.get(host.id);
 const oldSections=(source.objectMountSections||[]).filter(section=>section.objectId===host.id);
 const newSections=(project.objectMountSections||[]).filter(section=>section.objectId===objectId);
 const sectionId=newSections[oldSections.findIndex(section=>section.id===host.sectionId)]?.id;
 if(!sectionId)return project;
 const current=mountingEntity(project,newTarget);
 const inputs=mountingConnectionsOf(project,newTarget);
 const oldInputs=mountingConnectionsOf(source,oldTarget);
 const connectionPoints=inputs.map((input,i)=>input.reference==="host"&&oldInputs[i]?{...input,position:clone(oldInputs[i].position)}:input);
 const patch={mounting:{...current.mounting,host:{...host,id:objectId,sectionId},position:clone(original.mounting.position)},...(inputs.length?{connectionPoints}:{})};
 const result=setEntityMounting(project,newTarget,patch);
 if(result.problems?.length)throw new Error(strings.mounting.invalid);
 return result.project;
}
function mountingCopySnapshot(project,target) {
 const entity=mountingEntity(project,target);
 const geometry=target.kind==="mark"?effectiveMarkGeometry(project,entity):effectiveObjectGeometry(project,entity);
 return {schemeId:entity.schemeId,pointMm:geometry.pointMm,mounting:clone(entity.mounting||null),connections:clone(mountingConnectionsOf(project,target)),curtainInstallation:clone(entity.curtainInstallation||null),rows:clone(curtainRowsOf(project,target)),
 volumes:target.kind==="object"?clone((project.objectVolumes||[]).filter(v=>v.objectId===target.id)):[],sections:target.kind==="object"?clone((project.objectMountSections||[]).filter(v=>v.objectId===target.id)):[]};
}
function mountingCopyTo(project,snapshot,target,delta) {
 const entity=mountingEntity(project,target),mount=clone(snapshot.mounting);
 const checked=result=>{if(result.problems?.length)throw new Error(strings.mounting.invalid);return result.project;};
 if(mount){
  if(["floor","ceiling"].includes(mount.host.kind)&&snapshot.schemeId!==entity.schemeId){mount.host.id=entity.schemeId;delete mount.host.outlineId;}
  project=checked(setEntityMounting(project,target,{mounting:mount}));
  project=checked(moveEntityMounting(project,target,delta));
 }
 const clean=row=>{const out=clone(row);for(const field of ["id","key","markId","objectId"])delete out[field];return out;};
 const connectionIds=new Map();
 if(snapshot.connections.length){
  const host=mountingHostContext(project,mountingEntity(project,target),new Set()).hostFrame;
  const rows=snapshot.connections.map(row=>{
   const copy=clean(row);
   if(copy.reference==="floor"){copy.position.xMm+=delta.x;copy.position.yMm+=delta.y;}
   if(copy.reference==="host"&&host?.origin){copy.position.xMm+=delta.x*host.x.x+delta.y*host.x.y;copy.position.yMm+=delta.x*host.y.x+delta.y*host.y.y;copy.position.zMm+=delta.x*host.z.x+delta.y*host.z.y;}
   return copy;
  });
  project=checked(setEntityMounting(project,target,{connectionPoints:rows}));
  mountingConnectionsOf(project,target).forEach((row,i)=>connectionIds.set(snapshot.connections[i].id,row.id));
 }
 if(target.kind==="object"&&(snapshot.volumes.length||snapshot.sections.length)){
  const mapping=new Map(snapshot.volumes.map((v,i)=>[v.id,"draft:"+(i+1)]));
  const volumes=snapshot.volumes.map(v=>({...clean(v),id:mapping.get(v.id)}));
  const mountSections=snapshot.sections.map(s=>({...clean(s),freeVolumeIds:s.freeVolumeIds.map(id=>mapping.get(id)),serviceVolumeIds:s.serviceVolumeIds.map(id=>mapping.get(id))}));
  project=checked(setObjectClearance(project,target.id,{volumes,mountSections}));
 }
 if(snapshot.curtainInstallation){
  const installation=clone(snapshot.curtainInstallation);
  if(installation.connectionPointId)installation.connectionPointId=connectionIds.get(installation.connectionPointId)||null;
  project=checked(setCurtainInstallation(project,target,{installation,rows:snapshot.rows.map(clean)}));
 }
 return project;
}
export function mountingOwnerOf(project,mark) {
 const place=markPlace(project,mark);
 return place.object?{kind:"object",id:place.object.id}:{kind:"mark",id:mark.id};
}
export function mountingEntity(project,target) {
 return (project[target?.kind==="mark"?"marks":target?.kind==="object"?"schemeObjects":target?.kind==="scheme"?"schemes":target?.kind==="outline"?"outlines":""]||[]).find(x=>x.id===target?.id)||null;
}
export function mountingConnectionsOf(project,target) {
 return (project.mountingConnections||[]).filter(x=>x[target.kind==="object"?"objectId":"markId"]===target.id);
}
function mountingHostContext(project,entity,seen) {
 const h=entity.mounting?.host;
 if(!h||h.kind==="free")return {hostValid:true,hostFrame:mountingFrame({x:0,y:0,z:0})};
 if(h.kind==="floor"||h.kind==="ceiling"){
  const valid=!!findScheme(project,h.id)&&h.id===entity.schemeId&&(!h.outlineId||project.outlines?.some(o=>o.id===h.outlineId&&o.schemeId===h.id));
  const p=entity.mounting.position||{};
  const at=Number.isFinite(p.xMm)&&Number.isFinite(p.yMm)?{x:p.xMm,y:p.yMm}:entity.atMm||entity.points?.[0]&&planFractionToMm(project,entity.schemeId,entity.points[0]);
  const surface=h.kind==="ceiling"?effectiveCeilingSurfaces(project,h.id,at,h.outlineId):null;
  const z=surface?(h.part==="structural"?surface.structuralMm:surface.finishedMm):0;
  return {hostValid:valid,hostFrame:mountingFrame(Number.isFinite(z)?{x:0,y:0,z}:null),surfaceNormal:surface?.normal};
 }
 if(h.kind==="objectSection") {
  const o=findSchemeObject(project,h.id),section=(project.objectMountSections||[]).find(x=>x.id===h.sectionId&&x.objectId===h.id);
  if(!o||!section||o.schemeId!==entity.schemeId||seen.has(o.id))return {hostValid:false,hostFrame:null};
  const geometry=effectiveObjectGeometry(project,o,new Set(seen));
  if(!geometry.body)return {hostValid:true,hostFrame:{...geometry.frame,origin:null}};
  const dims=geometry.body.sizeMm;
  const axis={front:"y",back:"y",left:"x",right:"x",top:"z",bottom:"z"}[section.surface];
  if(!axis)return {hostValid:false,hostFrame:null};
  const sign=["back","left","bottom"].includes(section.surface)?-1:1;
  const origin=mountingTransform(geometry.frame,{x:axis==="x"?sign*dims.x/2:0,y:axis==="y"?sign*dims.y/2:0,z:axis==="z"?sign*dims.z/2:0});
  const normal=Object.fromEntries(["x","y","z"].map(k=>[k,geometry.frame[axis][k]*sign]));
  if(axis==="z")return {hostValid:true,hostFrame:{...geometry.frame,origin},hostHorizontal:true,hostTurnDeg:Math.atan2(geometry.frame.x.y,geometry.frame.x.x)*180/Math.PI,surfaceNormal:normal};
  const turn=Math.atan2(-normal.x,normal.y)*180/Math.PI;
  return {hostValid:true,hostFrame:mountingFrame(origin,turn),hostTurnDeg:turn,surfaceNormal:normal};
 }
 const opening=h.kind==="opening"?findOpening(project,h.id):null;
 const wall=wallBodyGeometry(findWall(project,opening?.wallId||h.id));
 if(!wall||wall.schemeId!==entity.schemeId||h.kind==="opening"&&!opening)return {hostValid:false,hostFrame:null};
 if(h.sectionId&&!(project.openingSections||[]).some(s=>s.id===h.sectionId&&s.openingId===opening?.id))return {hostValid:false,hostFrame:null};
 const turn=Math.atan2(wall.bMm.y-wall.aMm.y,wall.bMm.x-wall.aMm.x)*180/Math.PI;
 const f=mountingFrame({x:wall.aMm.x,y:wall.aMm.y,z:opening?.heightAboveFloorMm||0},turn);
 if(opening) f.origin=mountingTransform(f,{x:opening.atMm,y:0,z:0});
 if(["left","right"].includes(h.face)){
  const sign=h.face==="left"?-1:1;
  f.y={x:f.y.x*sign,y:f.y.y*sign,z:0};
  f.origin=mountingTransform(f,{x:0,y:wall.thicknessMm/2,z:0});
 }
 return {hostValid:true,hostFrame:f,hostTurnDeg:turn+(h.face==="left"?180:0),surfaceNormal:{...f.y}};
}
function mountingPlanPoint(entity,legacy,host) {
 const m=entity.mounting,p=m?.position;
 if(!m||!p)return legacy;
 if(["free","floor","ceiling"].includes(m.host.kind))return Number.isFinite(p.xMm)&&Number.isFinite(p.yMm)?{x:p.xMm,y:p.yMm}:legacy;
 const at=mountingHostPoint(host.hostFrame,p,host.hostHorizontal);
 return at?{x:at.x,y:at.y}:legacy;
}
function mountingSurfaceIssues(project, mounting, surface) {
  if (!mounting) return [];
  // Стену могли укоротить уже после установки. Показываем проблему, но
  // сохраняем заданную инженером точку и высоту для исправления на плане.
  if (mounting.host?.kind === "wall") {
    const wall = findWall(project, mounting.host.id);
    const along = wallMountAlong(mounting);
    if (wall && (along < 0 || along > wallLengthMm(wall))) return [{ code: "mountingHost" }];
  }
  return mounting.host?.kind === "ceiling" || ["finishedCeiling", "structuralCeiling"].includes(mounting.elevation?.reference)
    ? surface.issues : [];
}
export function effectiveObjectGeometry(project,object,seen=new Set()) {
 if(!object)return resolveMountingGeometry({});
 if(seen.has(object.id))return {...resolveMountingGeometry({owner:{kind:"object",id:object.id}}),issues:[{code:"mountingCycle"}]};
 seen.add(object.id);
 const corners=schemeObjectCorners(object);
 const host=mountingHostContext(project,object,seen);
 const at=mountingPlanPoint(object,object.atMm||schemeObjectMiddleMm(corners),host);
 const spans=schemeObjectSpansMm(object,corners),surface=effectiveCeilingSurfaces(project,object.schemeId,at);
 const owner={kind:"object",id:object.id};
 return resolveMountingGeometry({owner,pointMm:at,turnDeg:object.turnDeg||0,
  bodySizeMm:{x:spans.widthMm,y:spans.depthMm,z:typeof object.heightMm==="number"?object.heightMm:null},
  sizes:{},legacySeat:"upright",legacyBottomMm:object.heightAboveFloorMm??0,mounting:object.mounting,
  ...host,...surface,surfaceIssues:mountingSurfaceIssues(project,object.mounting,surface),surfaceNormal:host.surfaceNormal||surface.normal,surfaceProvenance:surface.provenance,connections:mountingConnectionsOf(project,owner)});
}
export function effectiveMarkGeometry(project,mark,options={}) {
 if(!mark)return resolveMountingGeometry({});
 const place=markPlace(project,mark),owner=mountingOwnerOf(project,mark);
 if(place.object) {
  const g=effectiveObjectGeometry(project,place.object);
  const ownConnections=mountingConnectionsOf(project,{kind:"mark",id:mark.id});
  if(!ownConnections.length)return g;
  const host=mountingHostContext(project,place.object,new Set([place.object.id]));
  const connectionPoints=mountingResolveConnections(ownConnections,g.frame,host.hostFrame);
  return {...g,connectionPoints,issues:[...g.issues,...connectionPoints.filter(c=>!c.pointMm).map(c=>({code:"mountingConnection",connectionPointId:c.id}))]};
 }
 const host=mountingHostContext(project,mark,new Set());
 const at=options.pointMm&&!options.retainPosition?options.pointMm:mountingPlanPoint(mark,place.atMm,host);
 const surface=effectiveCeilingSurfaces(project,mark.schemeId,at);
 return resolveMountingGeometry({owner,pointMm:at,resolvedPointMm:options.pointMm&&!options.retainPosition?options.pointMm:null,turnDeg:place.turnDeg??mark.turnDeg??0,sizes:place.sizes,
  legacySeat:mark.mounting?undefined:markAxisSeat(project,mark),mounting:mark.mounting,...host,
  ...surface,surfaceIssues:mountingSurfaceIssues(project,mark.mounting,surface),surfaceNormal:host.surfaceNormal||surface.normal,surfaceProvenance:surface.provenance,connections:mountingConnectionsOf(project,owner)});
}
export function effectiveMarkPath(project,mark) {
 const raw=(mark?.points||[]).map(p=>planFractionToMm(project,mark.schemeId,p));
 if(raw.length<2||raw.some(p=>!p))return {points:[],vertices:[],lengthMm:null,issues:[{code:"mountingPathUnknown"}]};
 const first=effectiveMarkGeometry(project,mark,{pointMm:raw[0],retainPosition:true});
 const dx=(first.pointMm?.x??raw[0].x)-raw[0].x,dy=(first.pointMm?.y??raw[0].y)-raw[0].y;
 const vertices=raw.map(p=>({x:p.x+dx,y:p.y+dy}));
 const closed=mark.closed?[...vertices,vertices[0]]:vertices;
 const polygons=(project.outlines||[]).filter(o=>o.schemeId===mark.schemeId).flatMap(o=>[
  (o.points||[]).map(p=>planFractionToMm(project,mark.schemeId,p)).filter(Boolean),...outlineSlopes(o).map(s=>s.pointsMm)]);
 const split=mountingSplitPath(closed,polygons);
 const points=split.map(p=>({...p,z:effectiveMarkGeometry(project,mark,{pointMm:p}).centerMm}));
 const known=points.every(p=>Number.isFinite(p.z));
 return {points,vertices,lengthMm:known?points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-points[i].x,p.y-points[i].y,p.z-points[i].z),0):null,issues:known?[]:[{code:"mountingPathUnknown"}]};
}

export function effectiveMarkBodies(project,mark) {
 const geometry=effectiveMarkGeometry(project,mark);
 if(mark?.kind!=="line"||markPlace(project,mark).object)return geometry.body?[geometry.body]:[];
 const path=effectiveMarkPath(project,mark),size=geometry.body?.sizeMm;
 if(path.lengthMm==null||!size)return [];
 return path.points.slice(1).flatMap((b,i)=>{
  const a=path.points[i],dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,flat=Math.hypot(dx,dy),length=Math.hypot(flat,dz);
  if(!length||!flat)return [];
  const normal={x:-dz*dx/(flat*flat),y:-dz*dy/(flat*flat),z:1};
  const frame=mountingFrame({x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2},Math.atan2(dy,dx)*180/Math.PI,normal);
  const body=mountingBody(frame,{x:length,y:size.y,z:size.z});
  return body?[body]:[];
 });
}

export function effectiveMountingInState(project,target,openDoorIds) {
 const entity=mountingEntity(project,target);
 const mark=target.kind==="mark"?entity:null;
 const geometry=mark?effectiveMarkGeometry(project,mark):effectiveObjectGeometry(project,entity);
 const owner=mark?mountingEntity(project,mountingOwnerOf(project,mark)):entity;
 const h=owner?.mounting?.host;
 if(h?.kind!=="opening"||h.part!=="sash"||!openingSectionIsOpen(openDoorIds,h.id,h.sectionId))return geometry;
 const opening=findOpening(project,h.id),wall=opening&&findWall(project,opening.wallId),section=openingSectionsOf(project,h.id).find(s=>s.id===h.sectionId);
 if(!opening||!wall||!section)return geometry;
 return mountingGeometryInFrame(geometry,openingSectionLeaf(wall,opening,section,false)?.frame,openingSectionLeaf(wall,opening,section,true)?.frame);
}

export function mountingGeometryStamp(project,markId) {
 const mark=findMark(project,markId),geometry=effectiveMarkGeometry(project,mark);
 const scheme=mark&&findScheme(project,mark.schemeId);
 const host=mark?(markPlace(project,mark).object||mark).mounting:null;
 return routingInputStamp({orientation:geometry.orientation,frame:geometry.frame,sizeMm:geometry.body?.sizeMm,
  bottomMm:geometry.bottomMm,centerMm:geometry.centerMm,topMm:geometry.topMm,completeness:geometry.completeness,
  connections:geometry.connectionPoints.map(c=>({reference:c.reference,pointMm:c.pointMm,source:c.source})),
  mounting:host?{kind:host.host.kind,part:host.host.part,face:host.host.face,position:host.position,elevation:host.elevation,orientation:host.orientation}:null,
  scale:scheme?.scale,origin:scheme?.origin});
}
export function mountingEditStamp(project) {
 return routingInputStamp({marks:project.marks,objects:project.schemeObjects,schemes:project.schemes,outlines:project.outlines,
  openings:project.openings,walls:project.walls,...Object.fromEntries(MOUNTING_COLLECTIONS.map(k=>[k,project[k]]))});
}
function mountingFailure(project,code,target,field="mounting") {
 return {project,changed:false,problems:[{code,field,key:[code,target?.kind,target?.id,field].join(":"),target}]};
}
export function setEntityMounting(project,target,input={},options={}) {
 const entity=mountingEntity(project,target);
 if(!entity||!["mark","object"].includes(target.kind))return mountingFailure(project,"mountingOwner",target);
 if(options.expectedStamp!=null&&options.expectedStamp!==mountingEditStamp(project))return mountingFailure(project,"mountingStale",target);
 const hasMount=Object.hasOwn(input,"mounting");
 if(hasMount&&target.kind==="mark"&&markPlace(project,entity).object)return mountingFailure(project,"mountingOwner",target);
 if(hasMount&&input.mounting!=null&&!mountingValid(input.mounting))return mountingFailure(project,"mountingShape",target);
 if(hasMount&&input.mounting!=null) {
  const h=input.mounting.host;
  if(h.kind==="objectSection"&&target.kind==="object") {
   const seen=new Set([target.id]);let id=h.id;
   while(id){if(seen.has(id))return mountingFailure(project,"mountingCycle",target);seen.add(id);
    const next=findSchemeObject(project,id)?.mounting?.host;id=next?.kind==="objectSection"?next.id:null;}
  }
  if(!mountingHostContext(project,{...entity,mounting:input.mounting},new Set(target.kind==="object"?[target.id]:[])).hostValid)return mountingFailure(project,"mountingHost",target);
 }
 const rows=input.connectionPoints,old=mountingConnectionsOf(project,target);
 if(rows!=null&&(!Array.isArray(rows)||rows.some(r=>!mountingConnectionValid(r)||r.id!=null&&!old.some(o=>o.id===r.id))||new Set(rows.filter(r=>r.id).map(r=>r.id)).size!==rows.filter(r=>r.id).length))return mountingFailure(project,"mountingConnection",target,"connectionPoints");
 if(rows) {
  const removed=new Set(old.filter(o=>!rows.some(r=>r.id===o.id)).map(o=>o.id));
  if((project.routingNodes||[]).some(n=>removed.has(n.host?.connectionPointId)||n.ports?.some(p=>removed.has(p.connectionPointId)))||[...(project.marks||[]),...(project.schemeObjects||[])].some(e=>removed.has(e.curtainInstallation?.connectionPointId)))return mountingFailure(project,"mountingConnectionUsed",target,"connectionPoints");
 }
 const key=target.kind==="mark"?"marks":"schemeObjects",mint=idMint(project),fresh={...entity},patch={};
 if(hasMount){if(input.mounting==null)delete fresh.mounting;else fresh.mounting=clone(input.mounting);}
 if(JSON.stringify(fresh)!==JSON.stringify(entity))patch[key]=project[key].map(x=>x.id===entity.id?fresh:x);
 if(rows) {
  const ownerField=target.kind==="mark"?"markId":"objectId";
  const made=rows.map(r=>({...clone(r),id:r.id||mint.next("mountingConnections"),key:old.find(o=>o.id===r.id)?.key||newStorageId(),[ownerField]:target.id}));
  const next=[...(project.mountingConnections||[]).filter(r=>r[ownerField]!==target.id),...made];
  if(JSON.stringify(next)!==JSON.stringify(project.mountingConnections||[]))patch.mountingConnections=next;
 }
 if(!Object.keys(patch).length)return {project,changed:false,problems:[]};
 const after=withProject(project,{...patch,counters:mint.counters});
 return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}
export function setEntityCeiling(project,target,value,options={}) {
 const entity=mountingEntity(project,target);
 if(!entity||!["scheme","outline"].includes(target.kind))return mountingFailure(project,"mountingOwner",target,"ceiling");
 if(options.expectedStamp!=null&&options.expectedStamp!==mountingEditStamp(project))return mountingFailure(project,"mountingStale",target);
 if(value!=null&&!mountingCeilingValid(value))return mountingFailure(project,"ceilingShape",target,"ceiling");
 const fresh={...entity};if(value==null)delete fresh.ceiling;else fresh.ceiling=clone(value);
 if(JSON.stringify(fresh)===JSON.stringify(entity))return {project,changed:false,problems:[]};
 const key=target.kind==="scheme"?"schemes":"outlines",after=withProject(project,{[key]:project[key].map(x=>x.id===target.id?fresh:x)});
 return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}

export function setMarkOpeningSection(project,markId,openingId,sectionId=null) {
 const mark=findMark(project,markId),target={kind:"mark",id:markId};
 if(!mark||openingId!=null&&!findOpening(project,openingId)||sectionId!=null&&!openingSectionsOf(project,openingId).some(s=>s.id===sectionId&&s.operation!=="fixed"))return mountingFailure(project,"openingSectionReference",target,"section");
 const result=setMarkDevice(project,markId,{doorId:openingId,sectionId:sectionId??undefined});
 return {project:result.project,changed:result.project!==project,problems:[]};
}

export function openingSectionsOf(project,openingId) {return (project.openingSections||[]).filter(s=>s.openingId===openingId);}
export function setOpeningSections(project,openingId,rows,options={}) {
 const target={kind:"opening",id:openingId},opening=findOpening(project,openingId);
 if(!opening)return mountingFailure(project,"mountingOwner",target,"sections");
 if(options.expectedStamp!=null&&options.expectedStamp!==mountingEditStamp(project))return mountingFailure(project,"mountingStale",target);
 if(rows!==null&&!openingSectionsValid(rows))return mountingFailure(project,"openingSectionsShape",target,"sections");
 const old=openingSectionsOf(project,openingId),kept=rows||[];
 if(kept.some(r=>r.id!=null&&!old.some(s=>s.id===r.id)))return mountingFailure(project,"openingSectionsShape",target,"sections");
 const removed=new Set(old.filter(s=>!kept.some(r=>r.id===s.id)).map(s=>s.id));
 if(["marks","schemeObjects"].some(k=>(project[k]||[]).some(e=>removed.has(e.mounting?.host?.sectionId)&&e.mounting?.host?.kind==="opening"||k==="marks"&&removed.has(e.device?.sectionId))))return mountingFailure(project,"openingSectionUsed",target,"sections");
 const mint=idMint(project),made=kept.map((r,index)=>({...clone(r),id:r.id||mint.next("openingSections"),key:old.find(s=>s.id===r.id)?.key||newStorageId(),openingId,order:index}));
 const list=[...(project.openingSections||[]).filter(s=>s.openingId!==openingId),...made];
 if(JSON.stringify(list)===JSON.stringify(project.openingSections||[]))return {project,changed:false,problems:[]};
 const after=withProject(project,{openingSections:list,counters:mint.counters});
 return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}

export function objectClearanceGeometry(project,object) {
 const geometry=effectiveObjectGeometry(project,object);
 const rows=(project.objectVolumes||[]).filter(r=>r.objectId===object.id);
 const volumes=rows.map(r=>({...r,body:clearanceVolume(r,geometry.frame)}));
 return {objectId:object.id,geometry,volumes,...objectClearanceProfile(schemeObjectKeyOf(project,object),geometry,volumes)};
}
export function setObjectClearance(project,objectId,input={},options={}) {
 const target={kind:"object",id:objectId},object=findSchemeObject(project,objectId);
 if(!object)return mountingFailure(project,"mountingOwner",target);
 if(options.expectedStamp!=null&&options.expectedStamp!==mountingEditStamp(project))return mountingFailure(project,"mountingStale",target);
 const old=(project.objectVolumes||[]).filter(r=>r.objectId===objectId),sections=(project.objectMountSections||[]).filter(r=>r.objectId===objectId);
 const rows=input.volumes??old,places=input.mountSections??sections;
 if(!Array.isArray(rows)||rows.some(r=>!clearanceVolumeValid(r)||r.id!=null&&!/^draft:[1-9][0-9]*$/.test(r.id)&&!old.some(s=>s.id===r.id))||new Set(rows.filter(r=>r.id).map(r=>r.id)).size!==rows.filter(r=>r.id).length)return mountingFailure(project,"clearanceShape",target,"volumes");
 if(!Array.isArray(places)||places.some(s=>!s||typeof s.label!=="string"||!["front","back","left","right","top","bottom"].includes(s.surface)||!Array.isArray(s.freeVolumeIds)||!Array.isArray(s.serviceVolumeIds)||s.id!=null&&!sections.some(r=>r.id===s.id)))return mountingFailure(project,"mountSectionShape",target,"mountSections");
 for(const section of places)for(const [field,kind] of [["freeVolumeIds","free"],["serviceVolumeIds","service"]])if(section[field].some(id=>!rows.some(r=>r.id===id&&r.kind===kind)))return mountingFailure(project,"mountSectionReference",target,"mountSections");
 if(new Set(places.filter(s=>s.id).map(s=>s.id)).size!==places.filter(s=>s.id).length||places.some(s=>s.access!=null&&(!["accessible","inaccessible","unknown"].includes(s.access.status)||s.access.location!=null&&typeof s.access.location!=="string")))return mountingFailure(project,"mountSectionShape",target,"mountSections");
 const removed=new Set(sections.filter(s=>!places.some(r=>r.id===s.id)).map(s=>s.id));
 if(["marks","schemeObjects"].some(k=>(project[k]||[]).some(e=>e.mounting?.host?.kind==="objectSection"&&removed.has(e.mounting.host.sectionId))))return mountingFailure(project,"mountSectionUsed",target,"mountSections");
 const mint=idMint(project);
 const volumeIds=new Map();
 const list=rows.map(r=>{const id=r.id&&!r.id.startsWith("draft:")?r.id:mint.next("objectVolumes");if(r.id)volumeIds.set(r.id,id);return {...clone(r),id,key:old.find(s=>s.id===r.id)?.key||newStorageId(),objectId};});
 const mounts=places.map(r=>({...clone(r),id:r.id||mint.next("objectMountSections"),freeVolumeIds:r.freeVolumeIds.map(id=>volumeIds.get(id)||id),serviceVolumeIds:r.serviceVolumeIds.map(id=>volumeIds.get(id)||id),key:sections.find(s=>s.id===r.id)?.key||newStorageId(),objectId}));
 const patch={objectVolumes:[...(project.objectVolumes||[]).filter(r=>r.objectId!==objectId),...list],objectMountSections:[...(project.objectMountSections||[]).filter(r=>r.objectId!==objectId),...mounts]};
 if(Object.entries(patch).every(([k,v])=>routingInputStamp(v)===routingInputStamp(project[k]||[])))return {project,changed:false,problems:[]};
 const after=withProject(project,{...patch,counters:mint.counters});
 return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}

export function curtainRowsOf(project,target){return (project.curtainRows||[]).filter(r=>r[target.kind==="mark"?"markId":"objectId"]===target.id);}
export function effectiveCurtainGeometry(project,target,openShare=0) {
 const entity=mountingEntity(project,target);if(!entity)return resolveCurtainGeometry({});
 const mark=target.kind==="mark"?entity:markOfObject(project,entity.id);
 const owner=mark?mountingOwnerOf(project,mark):target,body=mountingEntity(project,owner);
 const geometry=mark?effectiveMarkGeometry(project,mark):effectiveObjectGeometry(project,body);
 let points=[];
 if(owner.kind==="object") {
  if(body.shape==="polyline")points=schemeObjectCorners(body);
  else if(geometry.frame.origin){
   const width=body.widthMm/2;points=[mountingTransform(geometry.frame,{x:-width,y:0,z:0}),mountingTransform(geometry.frame,{x:width,y:0,z:0})].map(p=>({x:p.x,y:p.y}));
  }
 }else {
  points=(mark.points||[]).map(p=>planFractionToMm(project,mark.schemeId,p)).filter(Boolean);
  if(body.mounting&&points.length&&geometry.pointMm){const dx=geometry.pointMm.x-points[0].x,dy=geometry.pointMm.y-points[0].y;points=points.map(p=>({x:p.x+dx,y:p.y+dy}));}
 }
 const result=resolveCurtainGeometry({pointsMm:points,topMm:geometry.topMm??geometry.centerMm,curtainSide:mark?markCurtainSide(project,mark.id):body.curtainSide,
  installation:body.curtainInstallation,rows:curtainRowsOf(project,owner),walls:project.walls||[]},openShare);
 return {...result,owner,connectionPointId:body.curtainInstallation?.connectionPointId||null,nicheHost:body.curtainInstallation?.nicheHost||null,explicit:!!body.curtainInstallation};
}
export function setCurtainInstallation(project,target,input={},options={}) {
 const entity=mountingEntity(project,target);
 if(!entity||!["mark","object"].includes(target.kind)||target.kind==="mark"&&markPlace(project,entity).object)return mountingFailure(project,"mountingOwner",target);
 if(options.expectedStamp!=null&&options.expectedStamp!==mountingEditStamp(project))return mountingFailure(project,"mountingStale",target);
 const installation=input.installation,old=curtainRowsOf(project,target),rows=input.rows??old;
 if(installation!=null&&!curtainInstallationValid(installation)||!Array.isArray(rows)||rows.some(r=>!curtainRowValid(r)||r.id!=null&&!old.some(s=>s.id===r.id))||new Set(rows.filter(r=>r.id).map(r=>r.id)).size!==rows.filter(r=>r.id).length)return mountingFailure(project,"curtainShape",target);
 if(installation?.span?.kind==="betweenWalls"&&[installation.span.start,installation.span.end].some(e=>!project.walls?.some(w=>w.id===e.wallId&&w.schemeId===entity.schemeId)))return mountingFailure(project,"curtainSpan",target);
 if(installation?.connectionPointId&&!mountingConnectionsOf(project,target).some(r=>r.id===installation.connectionPointId))return mountingFailure(project,"mountingConnection",target);
 if(installation?.nicheHost&&!project.schemeObjects?.some(o=>o.id===installation.nicheHost&&o.schemeId===entity.schemeId))return mountingFailure(project,"curtainNiche",target);
 const key=target.kind==="mark"?"marks":"schemeObjects",field=target.kind==="mark"?"markId":"objectId",mint=idMint(project),fresh={...entity};
 if(installation==null)delete fresh.curtainInstallation;else fresh.curtainInstallation=clone(installation);
 const made=rows.map(r=>({...clone(r),id:r.id||mint.next("curtainRows"),key:old.find(s=>s.id===r.id)?.key||newStorageId(),[field]:target.id}));
 const patch={[key]:project[key].map(r=>r.id===entity.id?fresh:r),curtainRows:[...(project.curtainRows||[]).filter(r=>r[field]!==target.id),...made]};
 if(Object.entries(patch).every(([k,v])=>routingInputStamp(v)===routingInputStamp(project[k]||[])))return {project,changed:false,problems:[]};
 const after=withProject(project,{...patch,counters:mint.counters});
 return {project:{...after,formatVersion:projectFormatVersion(after)},changed:true,problems:[]};
}

// The preview uses local keys prefixed with ~. Allocate all persistent numbers
// here and publish only the final project, including newly created units.
export function applyCabinetDesign(project,input) {
  const fail=(code,problems=[])=>({project,changed:false,code,problems});
  const {board,items,rails}=structuredClone(input);
  const old=project.equipmentBoards?.find(row=>row.id===board.id);
  if(board.id&&!old||!board.label?.trim()||old&&old.enclosureUnitId!==board.enclosureUnitId)return fail("invalid");
  const mint=idMint(project),units=[],ids=new Map();
  const railIds=new Map();
  function newUnit(kind,label,width){
    const id=mint.next("equipmentUnits");
    units.push({id,kind,label,measurement:{kind:"piece"},procurement:{mode:"separate"},evidence:{status:"draft"},
      ...(width?{mounting:{widthModules:width,orientation:"horizontal",evidence:{status:"draft"}}}:{})});
    return id;
  }
  if(!old){
    board.id=mint.next("equipmentBoards");
    board.enclosureUnitId=newUnit("enclosure",board.label);
  }
  const previous=key=>(project[key]||[]).filter(row=>row.boardId===board.id);
  for(const rail of rails){
    if(rail.id.startsWith("~")){
      const id=mint.next("equipmentBoardRails");
      railIds.set(rail.id,id);
      rail.id=id;
    }else if(!previous("equipmentBoardRails").some(r=>r.id===rail.id))return fail("invalid");
    rail.boardId=board.id;
  }
  const allocations=[];
  for(const {title,...item} of items){
    if(item.id&&!previous("equipmentBoardAllocations").some(r=>r.id===item.id&&r.unitId===item.unitId))return fail("invalid");
    item.boardId=board.id;
    item.railId=railIds.get(item.railId)||item.railId;
    if(item.unitId.startsWith("~")){
      if(ids.has(item.unitId)||!title?.trim())return fail("invalid");
      const id=newUnit("device",title,item.spanModules);
      ids.set(item.unitId,id);
      item.unitId=id;
    }else{
      const unit=project.equipmentUnits?.find(u=>u.id===item.unitId);
      const prior=previous("equipmentBoardAllocations").find(a=>a.unitId===item.unitId);
      const resize=unit?.mounting?.evidence?.status==="draft"&&item.spanModules!=null&&
        prior?.device?.code!==item.device?.code&&unit.mounting.widthModules===prior?.spanModules&&unit.mounting.widthMm==null;
      if(unit&&title&&(resize||title!==(unit.label||item.label||item.unitId))){
        units.push({...unit,label:title,...(resize?{mounting:{...unit.mounting,widthModules:item.spanModules}}:{})});
        if(item.label===unit.label)item.label=title;
      }
    }
    allocations.push(item);
  }
  const clamped=new Set();
  for(const wire of board.design.wires){
    for(const key of ["from","to","clampId"]){
      if(ids.has(wire[key]))wire[key]=ids.get(wire[key]);
      if(wire[key]!=null&&!allocations.some(item=>item.unitId===wire[key]))return fail("missing");
    }
    if(wire.clampId){
      if(!/^L[123]$/.test(wire.signal)||clamped.has(wire.clampId)||!allocations.some(i=>i.unitId===wire.clampId&&i.railId==null))return fail("invalid");
      clamped.add(wire.clampId);
    }
  }
  let base=project;
  if(units.length){
    const result=applyEquipmentPatch(project,{put:{equipmentUnits:units}});
    if(!result.changed)return fail("invalid",result.problems);
    base=result.project;
  }
  const removed=(key,next)=>previous(key).filter(r=>!next.some(n=>n.id===r.id)).map(r=>r.id);
  const result=applyEquipmentBoardPatch(base,{
    put:{equipmentBoards:[board],equipmentBoardRails:rails,equipmentBoardAllocations:allocations},
    remove:{equipmentBoardAllocations:removed("equipmentBoardAllocations",allocations),equipmentBoardRails:removed("equipmentBoardRails",rails)}
  });
  return result.changed?{...result,boardId:board.id,ids}:fail(result.problems.length?"invalid":"noChange",result.problems);
}
