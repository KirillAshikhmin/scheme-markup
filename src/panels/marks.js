import {mountingMarkButton} from "./mounting.js";
// Список меток схемы: обозначение, помещение, расположение и комментарий —
// правятся прямо в строке.
//
// Почему список, а не карточка метки: заказчик заполняет «Расположение» и
// «Комментарий» не в момент постановки, а потом, разом, по списку.
// Поэтому правка здесь на месте, а отдельного окна у метки нет вовсе.
import { appAllows, PANEL_IDS, registerPanel, reportAppError } from "../app.js";
import { workspaceContext } from "../workspace.js";
import { getSetting, setSetting } from "../store.js";
import { strings, text } from "../strings.js";
import {
  MARK_CURTAIN_SIDES,
  MARK_DIMENSION_FIELDS,
  MARK_NUMBER_MAX,
  channelLabel,
  compactAllNumbers,
  findMark,
  findRoom,
  findWall,
  labelCounts,
  listedMarks,
  formatMeters,
  labelOf,
  linkedMarkIds,
  markControlIds,
  markAxisSeat,
  markControls,
  markControlledBy,
  markDeviceLeader,
  markDeviceOwn,
  markDeviceShared,
  markDeviceProfile,
  markControlsByChannel,
  markCurtainSide,
  markHanging,
  markHangingCan,
  markInReveal,
  markRevealCan,
  markSquare,
  markSquareCan,
  markUpdown,
  markUpdownCan,
  markDimensions,
  markHasDimensions,
  markIsCurtain,
  markLengthMeters,
  markRoomManual,
  markSizes,
  effectiveMarkPlace,
  markWall,
  markWallAlong,
  markWallManual,
  MARK_WALL_REACH_MM,
  placementsAt,
  findScheme,
  repeatedNumbers,
  roomsInOrder,
  schemesInOrder,
  setMarkControls,
  setMarkCurtainSide,
  setMarkDevice,
  setMarkDimensions,
  setEffectiveMarkDimensions,
  setMarkFreeNumber,
  setMarkHanging,
  setMarkReveal,
  setMarkSquare,
  setMarkUpdown,
  setMarkNumber,
  setMarkWall,
  styleOf,
  typeChannels,
  typeDeviceOf,
  typesInOrder,
  updateMark,
  wallName,
  wallNames,
  wallsOnScheme,
} from "../model.js";
import { planToScreen, typeIcon, visibleMark } from "../render.js";
import { canvasCommit } from "../canvas.js";
import { UI_SIGN, UI_SIGN_SMALL, uiButton, uiCheckRow, uiEl, uiIconButton, uiModal, uiPrompt, uiSignCell } from "./ui.js";
// Прокрутка колонки одна на всю колонку (таск 194), и низ кадра закрывает не
// только кнопка смыкания, но и рейка заголовков. Кто прокручивается, сколько
// закрыто накладкой и какова рейка — общий счёт, свой у списка быть не должен.
import { panelCover, panelRailInset, panelScrollBox } from "./rail.js";
import { filtersActive, filtersBox, filtersMarkRows } from "./filters.js";
import { openMarkControlsPicker } from "./markControls.js";
import { openEquipmentWindow } from "./equipment.js";
import { markSizesSummary, openMarkSizesPicker } from "./markSizes.js";
import {
  commitDeviceServiceChange,
  deviceMarkAid,
  deviceMarkField,
  deviceMarkPatch,
  deviceWindowTitle,
  openDeviceWindow,
} from "./deviceSettings.js";
import { roomsEnsure } from "./rooms.js";
// Строки замен считает справочник — там же, где их считает уплотнение по
// одному типу. Второй нумерации в сборке быть не должно: окно обещало бы одно,
// а команда делала другое.
import { typesCompactPreview, typesCompactSignature } from "./types.js";

const MARKS_NEW_ROOM = "--new-room--";
// «По контуру» — метка отдана автоматике: помещение подставляется по контуру
// на схеме. Любой другой выбор в этом поле — ручная правка, и она главнее:
// такую метку автоматика больше не трогает.
const MARKS_AUTO_ROOM = "--auto-room--";
// «По месту метки» — стена отдана автоматике (таск 128). Любой другой выбор в
// этом поле, включая «Не на стене», — ручная привязка (G202), и она главнее:
// такую метку автоматика больше не перебивает.
const MARKS_AUTO_WALL = "--auto-wall--";

// Холст подводится к метке переводом координат из render.js: доли плана в
// пиксели экрана здесь руками не пересчитываются.
// Подводит холст к метке. Наружу — потому что тем же занят поиск в шапке:
// найденная метка должна оказаться на виду, а не просто выделиться.
//
// Место берётся через `visibleMark`: у связанного прибора знак лежит на месте
// вещи, и подводить холст к записанной точке значило бы увести его мимо знака
// — после сдвига вещи (R04) на любое расстояние. Объект сюда и передаётся
// только для этого; `warnings.js` подводит холст к точке, у которой метки нет
// вовсе, и такая «метка» проходит дверь собой.
export function marksCenteredView(project, scheme, mark, view) {
  const host = document.getElementById(PANEL_IDS.canvas);
  if (!host || !host.clientWidth || !host.clientHeight) return view;
  const shown = visibleMark(project, mark);
  const local = planToScreen(shown.points[0], scheme, { ...view, offsetX: 0, offsetY: 0 });
  return { ...view, offsetX: host.clientWidth / 2 - local.x, offsetY: host.clientHeight / 2 - local.y };
}

/**
 * Перечень обозначений для строки свойств: повторы названы один раз и с числом.
 *
 * Заказчик нарочно вешает на один номер группу светильников, и перечень связей
 * превращался в «Т3, Т3, Т3, ППл1, ППл1, ППл2, ППл1…». Его слова: «если метки
 * с одинаковым номером, то в интерфейсе указывай только 1 раз».
 *
 * Число повторов показывается, а не выбрасывается: связей у метки больше, чем
 * имён в строке, и без «×3» строка обещала бы один светильник вместо трёх.
 * Знак взят тот же, что у отметки повтора номера в строке списка, — «×N» в
 * этой панели уже значит «столько же меток».
 */
export function marksLabelList(labels) {
  return labelCounts(labels).map(marksLabelText);
}

// Одно имя перечня: «Т3» или «Т3 ×3». Отдельной функцией — потому что перечень
// связки считает повторы сам (ему нужно число меток в свёрнутом хвосте), а
// писаться имя обязано одним правилом с перечнем связей.
function marksLabelText(item) {
  return item.count > 1 ? text("marks.labelTimes", { label: item.label, count: item.count }) : item.label;
}

// Сколько имён показывает перечень связки, прежде чем свернуться числом.
//
// Замыкание поднимает столько меток, сколько их в связке на самом деле: у реле
// на пять групп — три десятка (замерено в таске 84). Строка списка живёт в
// колонке 264 точки, и тридцать имён в ней — семь строк текста под каждой
// раскрытой меткой. Шесть имён занимают две строки и оставляют хвост числом;
// целиком перечень остаётся в подсказке при наведении, а на плане — дугами и
// оболочкой вокруг всей связки (она и так рисуется при выделении).
export const MARKS_LINKED_SHOWN = 6;

/**
 * Вся связная группа метки — словами.
 *
 * Считает её модель (`linkedMarkIds`, таск 84): транзитивное замыкание по трём
 * родам отношений — управление в обе стороны, общая цепь и общий номер. Второй
 * реализации здесь быть не должно: перечень обязан совпадать с тем, что
 * подсвечивается на плане при выделении той же метки.
 *
 * **Прямые связи из перечня выбрасываются.** Метка, уже названная в «Чем
 * управляет» или «Чем управляется», появилась бы в строке второй раз — и
 * перечень читался бы как повтор, а не как новость. После вычитания в нём
 * остаётся ровно то, чего больше нигде не написано: второй выключатель того же
 * светильника, тёзка по номеру, сосед по цепи.
 *
 * **Вычитается по метке, а не по имени.** Заказчик нарочно вешает на группу
 * светильников один номер: выключатель может управлять одним Т3 из трёх, и два
 * оставшихся связаны с ним через номер. Выброси их по имени — и связка
 * промолчала бы о двух метках; выброшенные по идентификатору, они честно
 * встают в перечень как «Т3 ×2».
 *
 * Порядок — тот, что дала модель: своей сортировки здесь не заводится.
 */
export function marksLinkedList(project, markId, limit = MARKS_LINKED_SHOWN) {
  const mark = project ? findMark(project, markId) : null;
  if (!mark) return { entries: [], all: [], more: 0, total: 0 };
  const named = new Set([markId]);
  for (const id of markControlIds(mark)) named.add(id);
  for (const item of markControlledBy(project, markId)) named.add(item.id);
  const rest = linkedMarkIds(project, markId).filter((id) => !named.has(id));
  const counts = labelCounts(rest.map((id) => labelOf(project, id)));
  const shown = limit > 0 ? counts.slice(0, limit) : counts;
  return {
    entries: shown.map(marksLabelText),
    all: counts.map(marksLabelText),
    more: counts.slice(shown.length).reduce((sum, item) => sum + item.count, 0),
    total: rest.length,
  };
}

// Перечень связки строкой: «В2, Т3 ×2 и ещё 21». Пустая строка значит, что
// показывать нечего, — поле в этом случае не рисуется вовсе, как и остальные
// пустые поля метки.
export function marksLinkedText(list) {
  if (!list || list.entries.length === 0) return "";
  const line = list.entries.join(", ");
  return list.more > 0 ? line + " " + text("marks.linkedMore", { count: list.more }) : line;
}

// Подсказка перечня: чем эта связь отличается от прямой, а у свёрнутого
// перечня — ещё и весь список целиком. Свернуть в строке и потерять насовсем —
// разные вещи.
export function marksLinkedTitle(list) {
  if (!list || list.entries.length === 0) return strings.marks.linkedTitle;
  if (list.more === 0) return strings.marks.linkedTitle;
  return strings.marks.linkedTitle + "\n" + text("marks.linkedAll", { labels: list.all.join(", ") });
}

/**
 * Перечень нагрузок строкой — сгруппированный по каналам: «① Т16 ×6 · ② С1».
 *
 * Слова заказчика: «фактически какой канал выключателя к какой нагрузке идёт —
 * не понятно». В строке метки на это отвечает группировка: клавиша названа
 * один раз, а под ней стоит всё, что она включает, — в том числе группа из
 * шести светильников одним «Т16 ×6».
 *
 * **Связь без канала группы не получает.** У объекта прежнего формата группа
 * ровно одна и без значка, и строка читается ровно как раньше — «Т1, Т2».
 */
export function marksControlsText(project, markId) {
  const groups = markControlsByChannel(project, markId);
  if (groups.length === 0) return "";
  return groups
    .map((group) => {
      const labels = marksLabelList(group.marks.map((item) => labelOf(project, item.id))).join(", ");
      const channel = channelLabel(group.channel);
      return channel ? text("channels.group", { channel, labels }) : labels;
    })
    .join(strings.channels.separator);
}

// Кто кем управляет — одним проходом по объекту: спрашивать модель на каждую
// строку значило бы пересортировать все метки полтысячи раз.
export function marksControllerIndex(project) {
  const index = new Map();
  if (!project) return index;
  for (const item of project.marks) {
    for (const id of markControlIds(item)) {
      if (!index.has(id)) index.set(id, []);
      index.get(id).push(labelOf(project, item.id));
    }
  }
  return index;
}

// Зазор у прижатой к кромке строки: по нему видно, что список прокручен, а не
// кончился, и закруглённый угол строки не режется краем.
export const MARKS_SCROLL_GAP = 6;
// Выделение пришло со схемы: пользователь смотрел на план, строку в списке ему
// надо найти глазами — она встаёт вверху видимой части.
export const MARKS_ALIGN_TOP = "top";
// Выделение пришло кликом по самой строке: она уже под курсором, и двигать её
// незачем. Прокрутка включается, только если раскрытая карточка не поместилась,
// и тогда она минимальна — ровно до видимой нижней границы.
export const MARKS_ALIGN_LEAST = "least";

/**
 * Куда прокрутить список после смены выделения.
 *
 * Заказчик поправил первую попытку дословно: «скроллится список должен так,
 * что бы метка показывалась целиком сверху, а позиция её не должна меняться»
 * — и отдельно про источник: «при чём при выделении на схеме только, а при
 * ручном выделении не поднимай вверх, только если развёрнутый вид метки
 * уходит за пределы экрана, то подними чуть выше, что бы поместился… Короче
 * что бы при выделении вся развёрнутая метка была на экране».
 *
 * Порядок строк при этом не трогается вовсе: двигается только прокрутка.
 *
 * `row` — положение строки внутри содержимого списка (`top` от его начала,
 * `height` — вся высота, у выделенной она раскрыта и высока). `area` — что
 * сейчас прокручено (`scrollTop`), высота ящика (`clientHeight`), всё
 * содержимое (`scrollHeight`) и **накладки**: `headInset` — сколько сверху
 * занимает прилипший блок фильтров, `footInset` — сколько снизу занимает
 * прилипшая кнопка смыкания. Обе непрозрачные и прокруткой не убираются, так
 * что видно строки только в полосе между ними; считать «видимым» то, что под
 * ними, — значит честно прокрутить строку под фильтры и оставить её там.
 * `align` — откуда пришло выделение.
 *
 * Случаи, ради которых это считается здесь, а не отдаётся `scrollIntoView`
 * (он про накладки не знает вовсе):
 *
 * — **Строка выше полосы** (раскрытая карточка со связями, размерами и
 *   оборудованием в невысоком окне). Целиком её не показать никакой
 *   прокруткой, поэтому зазор снимается и верх подводится к нижней кромке
 *   фильтров: читать сверху вниз естественнее, чем видеть хвост. Одинаково
 *   для обоих источников — это и есть «подними чуть выше, чтобы поместился»,
 *   доведённое до предела.
 *
 * — **Выделение в списке, карточка видна целиком.** Не двигаем ничего.
 *
 * — **Выделение в списке, карточка вылезла вниз** (свёрнутая строка была
 *   видна, раскрытая — уже нет). Опускаем ровно до её нижней границы.
 *
 * — **Последние метки списка.** Прокрутить их к верху нельзя — снизу
 *   кончается содержимое. Упираемся в конец и стоим: отыгрывать назад нечем,
 *   а строка там и так видна целиком.
 */
export function marksScrollTop(row, area, align = MARKS_ALIGN_TOP) {
  const head = area.headInset || 0;
  const foot = area.footInset || 0;
  const limit = Math.max(0, (area.scrollHeight || 0) - (area.clientHeight || 0));
  const fit = (value) => Math.min(Math.max(0, value), limit);
  const now = fit(area.scrollTop || 0);
  // Полоса, в которой строку действительно видно.
  const strip = area.clientHeight - head - foot;
  if (row.height > strip) return fit(row.top - head);
  const top = fit(row.top - head - MARKS_SCROLL_GAP);
  if (align !== MARKS_ALIGN_LEAST) return top;
  if (row.top >= now + head && row.top + row.height <= now + area.clientHeight - foot) return now;
  // Ушла вверх — подводим верх, ушла вниз — низ. И там и там минимально.
  if (row.top < now + head) return top;
  return fit(row.top + row.height + MARKS_SCROLL_GAP - area.clientHeight + foot);
}

// Отметка в настройках браузера: свёрнут ли блок фильтров. Оснастка рабочего
// места, а не свойство объекта, — в файл проекта ей не за чем, как отметке
// шкалы и связей. Ключ живёт здесь, а не в общих настройках вида: состояние
// нужно одной этой панели, наружу в состояние сеанса оно не выносится.
export const MARKS_FILTERS_SETTING = "marksFiltersCollapsed";

/**
 * Что показывает заголовок блока фильтров.
 *
 * Заказчик: «фильтры сделай сворачиваемыми». Свернуть их просто, а вот спрятать
 * вместе с ними включённый фильтр — значит подложить свинью: метки пропали со
 * схемы и из списка, а почему — не видно нигде. Поэтому заголовок отвечает на
 * два вопроса сразу.
 *
 * — **Сужен ли список.** `narrowed` поднимает заголовок в акцентный цвет и
 *   дописывает в подсказку, что метки прячет фильтр. Считает это
 *   `filtersActive` — та же функция, по которой гаснет кнопка «Показать все»,
 *   второй такой проверки в сборке быть не должно.
 *
 * — **Сколько меток видно.** Счётчик — про список, а не про фильтры, поэтому
 *   он остаётся на виду и свёрнутым: переехал в строку заголовка, где не стоит
 *   ни пикселя лишней высоты. Не сужен — там просто число меток на схеме
 *   («36»), сужен — полное «Показано 12 из 36»: в этот момент важны оба числа.
 */
/**
 * Сколько меток на схеме всего — то самое `M` из «Показано N из M».
 *
 * Считается по тем же меткам, что попадают в список: комментариев (G167) нет
 * ни в N, ни в M. Будь иначе, в пустом фильтре числа разошлись бы с тем, что
 * видно в списке — «Показано 12 из 15» при двенадцати строках.
 */
export function marksSchemeTotal(project, schemeId) {
  if (!project || !schemeId) return 0;
  return listedMarks(project.marks).filter((mark) => mark.schemeId === schemeId).length;
}

export function marksFiltersHead({ collapsed, filter, shown, total }) {
  const narrowed = filtersActive(filter);
  const hint = [
    collapsed ? strings.filters.expand : strings.filters.collapse,
    narrowed ? strings.filters.narrowed : null,
  ]
    .filter(Boolean)
    .join(". ");
  let count = "";
  if (total > 0) count = narrowed ? text("marks.count", { shown, total }) : String(total);
  return { narrowed, count, hint };
}

// Прокрутка к строке. Не `scrollIntoView`: он норовит подвинуть заодно всех
// прокручиваемых предков — уехала бы вся панель, — и не умеет ни зазора, ни
// оговорки про строку выше видимой части, ни разницы между выделением на
// схеме и в списке. Куда именно прокрутить, считает `marksScrollTop`, и это
// единственное место, где её ответ доезжает до экрана.
// Поводы подвести список к выделенной строке. Их ровно два, и они разной
// природы: сменилась метка — или сменилось место у той же метки.
export const MARKS_SCROLL_SELECTION = "selection";
export const MARKS_SCROLL_MOVED = "moved";

/**
 * Зачем подводить список к выделенной строке — и надо ли вообще.
 *
 * Прокрутка умела один повод: сменилось выделение. Заказчик нашёл дыру: «при
 * смене типа метки в списке меток она оказывается где-то за видимой областью —
 * скролль до неё». Список упорядочен по типам, и смена типа уносит строку в
 * другой его конец; выделение при этом не меняется, и прокрутка молчала.
 *
 * Правило шире одного случая: **строка должна остаться на виду, если уехала
 * она, а не пользователь.** Поэтому переезд считается не по списку поводов
 * (сменили тип, сменили номер, сомкнули номера, удалили соседа, отменили,
 * приехала чужая правка из папки) — их не перечислить и легко забыть новый, —
 * а по самому месту строки в содержимом. Переехала на другое место или
 * сменила рост — повод есть, чем бы это ни было вызвано.
 *
 * `before` и `after` — что было показано и что вышло сейчас:
 * `{ selection, box }`, где `box` — `{ top, height }` строки внутри
 * содержимого списка или `null`, если выделенной строки в выдаче нет.
 * Место меряется от начала содержимого, а не от кромки экрана: прокрутка на
 * него не влияет, и рука пользователя за переезд не принимается.
 *
 * Молчим в двух случаях:
 *
 * — **выделения нет** или **строки нет в выдаче** (метка на другой схеме, ушла
 *   под фильтр — сменили ей помещение при фильтре по помещению). Подводить не
 *   к чему, а дёрнуть список в никуда — хуже, чем не дёргать;
 * — **ничего не сменилось**: то же выделение на том же месте. Это и есть
 *   «пользователь листает сам» — перерисовка списка не повод возвращать его
 *   к выделенной метке, даже если он отлистал от неё далеко.
 *
 * Отдельный случай — **строка вернулась в выдачу**: прежнего места у неё нет
 * (`before.box` пуст), и это считается переездом. Иначе метка, вышедшая
 * из-под снятого фильтра, осталась бы за кадром.
 */
export function marksScrollNeed(before, after) {
  if (!after || !after.selection || !after.box) return null;
  if (!before || after.selection !== before.selection) return MARKS_SCROLL_SELECTION;
  if (!before.box) return MARKS_SCROLL_MOVED;
  if (before.box.top !== after.box.top || before.box.height !== after.box.height) return MARKS_SCROLL_MOVED;
  return null;
}

// Где строка лежит в содержимом списка и какой она высоты. Меряется от начала
// содержимого, а не от кромки экрана: прокрутка на это число не влияет —
// поэтому по нему и видно, что строка переехала сама, а не пользователь
// отлистал от неё.
function marksRowBox(node, scroller) {
  const box = scroller || panelScrollBox(node);
  if (!box) return null;
  const row = node.getBoundingClientRect();
  const frame = box.getBoundingClientRect();
  // `clientTop` — рамка ящика, она в счёт содержимого не идёт.
  return { top: row.top - frame.top - box.clientTop + box.scrollTop, height: row.height };
}

function marksScrollToRow(node, align, chrome) {
  const box = panelScrollBox(node);
  if (!box) return;
  const place = marksRowBox(node, box);
  const frame = box.getBoundingClientRect();
  // Накладки меряем по месту, а не по числам из стилей: прилипший блок сдвинут
  // отрицательным отступом, у кнопки смыкания свой, и оба меняются от
  // раскладки. Сколько ящика закрыто — видно по самим прямоугольникам
  // (`panelCover`).
  box.scrollTop = marksScrollTop(
    place,
    {
      scrollTop: box.scrollTop,
      clientHeight: box.clientHeight,
      scrollHeight: box.scrollHeight,
      // Сверху кадр закрыт прилипшим блоком фильтров, а с таска 194 — вместе с
      // заголовком раздела: прокручивается вся колонка, и заголовок липнет к
      // той же кромке. Низ фильтров от верха кадра даёт оба разом, и число
      // остаётся верным, когда раздел уехал наверх и фильтры ушли с ним.
      headInset: panelCover(frame, chrome && chrome.head, "head"),
      // Снизу — кнопка смыкания и рейка заголовков тех разделов, что ещё ниже.
      // Кнопка стоит над рейкой, поэтому её накладка обычно больше; рейка
      // спрашивается отдельно на случай, когда кнопки в кадре нет вовсе.
      footInset: Math.max(panelCover(frame, chrome && chrome.foot, "foot"), panelRailInset(box, "bottom")),
    },
    align,
  );
}

// Что показывает строка списка. Свёрнутая — ровно то, что просил заказчик:
// значок и обозначение (плюс отметка повтора номера: три строки «Т1» подряд
// иначе выглядят ошибкой). Раскрытая — прежний вид со всеми полями.
// Решение о полях принимается здесь, а не в разметке: «в модели полей нет»
// означает «в строке их не будет», и проверить это можно без браузера.
/**
 * Длина линейной метки словами — «12,4 м» — или пустая строка, когда её
 * неоткуда взять: у точечной метки длины по плану нет, у схемы без калибровки
 * нет масштаба. Пустую строку и список, и карточка показывать не станут, и
 * объект без масштаба выглядит ровно как до этой задачи.
 */
export function marksLengthText(project, mark) {
  const meters = mark ? markLengthMeters(project, mark.id) : null;
  if (meters === null || !(meters > 0)) return "";
  return text("scale.meters", { value: formatMeters(meters) });
}

/**
 * Привязка метки к стене — по-человечески (таск 128).
 *
 * Не «wall #3, 1200», а «на стене, 1,2 м от угла»: расстояние меряется от
 * того конца стены, который на чертеже первый, и для человека это угол. В
 * миллиметрах его не пишем — метры читаются глазом, а миллиметры у метки уже
 * заняты её собственными размерами.
 *
 * Сторона стены в строку не идёт: «слева» и «справа» считаются от направления
 * стены, которого человек на плане не видит, и без развёртки это слово ему
 * ничего не скажет. Для развёртки сторона есть (`markWallSide`), для глаза —
 * нет.
 *
 * Пусто — привязки нет, и строки тоже: у объекта без чертежа карточка метки
 * остаётся ровно такой, какой была (G68).
 */
export function marksWallText(project, mark) {
  const binding = mark ? markWall(mark) : null;
  if (!binding) return "";
  const wall = findWall(project, binding.wallId);
  if (!wall) return "";
  const at = formatMeters(binding.atMm / 1000);
  // Имя стены (таск 142) — там, где чертёж его дал: оно и есть ответ на «какая
  // это стена», ради которого заводились буквы углов. У одинокой стены без
  // соседей имени нет, и строка остаётся прежней.
  const name = wallName(project, wall.id);
  return name ? text("marks.onWallNamed", { name, at }) : text("marks.onWall", { at });
}

/**
 * Стены, к которым метку можно привязать рукой (требование G202): стены её
 * схемы, по именам из таска 142, с расстоянием вдоль стены и зазором до неё.
 *
 * **Порядок — по зазору до стены, ближняя первой** (правка 2026-10-27): «У
 * метки в списке стен сортируй их по расстоянию по возрастанию». Привязывают
 * к стене, у которой метка стоит, и искать её среди дальних незачем. Равные
 * зазоры остаются в порядке модели (`wallsOnScheme`). Отступ считается здесь
 * же, а не задаётся человеком: он называет стену, а не метр на ней.
 *
 * Пусто — на схеме нет стен, и выбирать не из чего: у объекта без чертежа
 * строка метки остаётся ровно такой, какой была (G68).
 */
export function marksWallChoices(project, mark) {
  if (!mark) return [];
  const named = new Map(wallNames(project, mark.schemeId).map((item) => [item.wallId, item.name]));
  const out = [];
  for (const wall of wallsOnScheme(project, mark.schemeId)) {
    const along = markWallAlong(project, mark, wall.id);
    if (!along) continue;
    const name = named.get(wall.id) || "";
    const at = formatMeters(along.atMm / 1000);
    const gap = formatMeters(along.gapMm / 1000);
    out.push({
      wallId: wall.id,
      name,
      atMm: along.atMm,
      gapMm: along.gapMm,
      // Далёкая стена названа вслух: выбрать её никто не запрещает (это
      // решение человека), но и молчать о том, что до неё два метра, нельзя.
      text: !name
        ? text("marks.wallOptionPlain", { at })
        : along.gapMm > MARK_WALL_REACH_MM
          ? text("marks.wallOptionFar", { name, at, gap })
          : text("marks.wallOption", { name, at }),
    });
  }
  // Сортировка устойчивая: равные зазоры — в порядке модели.
  return out.sort((a, b) => a.gapMm - b.gapMm);
}

export function marksRowModel(project, row, options = {}) {
  const mark = row.mark;
  const repeat = options.repeat > 1 ? options.repeat : 0;
  const head = {
    id: mark.id,
    open: Boolean(options.open),
    label: row.label,
    code: row.type ? row.type.code : "?",
    style: row.style,
    typeName: row.type ? row.type.name : "",
    repeat,
    fields: null,
  };
  if (!head.open) return head;
  const controllers = options.controllers instanceof Map ? options.controllers : new Map();
  // Размеры по лестнице наследования (таск 243): один спрос на строку, и число
  // с тем, откуда оно, приходят вместе.
  const effectivePlace = effectiveMarkPlace(project,mark);
  const sizes = effectivePlace.sizes;
  head.fields = {
    number: mark.number,
    equipment: placementsAt(project, mark.id).length,
    roomId: mark.roomId || null,
    roomManual: markRoomManual(mark),
    location: mark.location || "",
    original: mark.original || "",
    // Размеры — одной строкой: «Д 600 · Ш 400 · В 900 мм». Посадка решает,
    // какое из двух полей зовётся высотой (таск 161): у потолочной люстры «В»
    // стоит у того числа, которое свисает вниз.
    //
    // **Считается по лестнице, а не по своим полям** (таск 243, G365): строка
    // показывает то, по чему рисует объём, а унаследованное ставит в скобки —
    // «Д (80) · Ш (10) · В (80) · от пола (900) мм · из типа». До этого здесь
    // стояло `markSizesSummary(mark, …)`, и у метки без своих чисел строка
    // была пуста, хотя справочник их знал. Пусто теперь значит одно: не знает
    // никто — ни метка, ни блок, ни тип.
    //
    // `sizesOwn` — заданы ли размеры **у самой метки**; по нему кнопка берёт
    // цвет, как «Аксессуар» берёт его по своей настройке. Правило одно: своё
    // выделено, унаследованное читается. `sizesInherited` — есть ли в строке
    // хоть одно число в скобках: по нему кнопка добавляет к подсказке, что
    // скобки значат, и молчит об этом там, где скобок нет.
    sizes: markSizesSummary(sizes, effectivePlace.orientation||markAxisSeat(project, mark)),
    sizesOwn: markHasDimensions(mark),
    sizesInherited: MARK_DIMENSION_FIELDS.some((field) => sizes[field + "From"] === "type" || sizes[field + "From"] === "group"),
    // Аксессуар метки (таск 03 сценариев): сводка и пометка «своя настройка».
    // Считается из модели на каждый спрос — второй правды о метке здесь нет.
    device: deviceMarkField(project, mark.id),
    // Сторона открывания шторы (правка после сборки сценариев): у шторы — её
    // сторона (своя или та, куда она открывалась до правки), у остальных `null`.
    curtain: markIsCurtain(project, mark.id) ? markCurtainSide(project, mark.id) : null,
    // Отметка «Висячая» у люстры (таск 256, G397): `null` — такой метке
    // отметка не предлагается и строки в карточке не будет; `false` — есть
    // где поставить, но не стоит. Поэтому разметка спрашивает `!== null`, а
    // не «истинно ли»: снятая отметка обязана оставаться видимой — иначе
    // снять её было бы можно, а вернуть нет.
    hanging: markHangingCan(project, mark) ? markHanging(project, mark) : null,
    // «В откосе» (правка 2026-11-20) — тем же порядком: `null` — не предлагается.
    reveal: markRevealCan(project, mark) ? markInReveal(project, mark) : null,
    // «Квадратное» зеркало (правка 2026-11-21) — тем же порядком.
    square: markSquareCan(project, mark) ? markSquare(project, mark) : null,
    // «Светит вверх и вниз» у бра (правка 2026-11-21) — тем же порядком.
    updown: markUpdownCan(project, mark) ? markUpdown(project, mark) : null,
    // Длина линейной метки по плану — в метрах, и только когда у схемы есть
    // калибровка масштаба. Пусто значит «посчитать неоткуда»: без масштаба
    // строка остаётся ровно такой, какой была до этой задачи. Размер изделия
    // в миллиметрах (`sizes`) — другое поле, и путать их нельзя.
    lengthText: marksLengthText(project, mark),
    // Стена метки: строкой — где она стоит, списком — чем её переназначить
    // рукой (G202). Пустая строка значит «привязки нет», пустой список — «на
    // схеме нет стен», и тогда в разметке не будет ни строки, ни списка.
    wallText: marksWallText(project, mark),
    wallId: markWall(mark) ? mark.wallId : null,
    wallManual: markWallManual(mark),
    wallChoices: marksWallChoices(project, mark),
    // Обе стороны связи — свёрнутым перечнем: повторы номера есть и у
    // подопечных («Т3, Т3, Т3»), и у управляющих — два проходных выключателя
    // одной группы носят один номер.
    controls: marksLabelList(markControls(project, mark.id).map((item) => labelOf(project, item.id))),
    // Тот же перечень строкой, но разложенный по каналам: кнопка показывает
    // не только «чем управляет», но и «какой клавишей».
    controlsText: marksControlsText(project, mark.id),
    controlledBy: marksLabelList(controllers.get(mark.id) || []),
    // Вся связка метки — то, что поднимается на плане при её выделении.
    // Считается только у раскрытой строки: замыкание ходит по всему объекту, а
    // раскрыта в списке всегда одна метка.
    linked: marksLinkedList(project, mark.id),
  };
  return head;
}

/**
 * План уплотнения по всему объекту: по группе на тип, внутри — строки
 * «было → стало» того же вида, что в окне одиночного уплотнения. Типы без дыр
 * в план не попадают: на объекте с двадцатью типами список из сотни строк, где
 * значимы три, не читают.
 *
 * Считается по исходному объекту потипно, и это сходится с `compactAllNumbers`:
 * номера каждого типа зависят только от меток этого типа, а их уплотнение
 * соседнего типа не трогает.
 */
export function marksCompactPlan(project) {
  if (!project) return [];
  const plan = [];
  for (const { types } of typesInOrder(project)) {
    for (const type of types) {
      const preview = typesCompactPreview(project, type.id);
      if (preview.changes.length === 0) continue;
      plan.push({ typeId: type.id, code: type.code, name: type.name, rows: preview.rows, changes: preview.changes });
    }
  }
  return plan;
}

// Подпись плана: по ней окно и применение договариваются, что речь об одном и
// том же наборе замен. Тот же приём, что у одиночного уплотнения.
export function marksCompactSignature(plan) {
  return plan.map((group) => group.typeId + "=" + typesCompactSignature(group)).join("//");
}

export function marksCompactTotals(plan) {
  return { types: plan.length, changes: plan.reduce((sum, group) => sum + group.changes.length, 0) };
}

// Уплотнение разрушающее (ADR 003): распечатка на руках у монтажника после
// него начинает врать. Поэтому окно показывает замены целиком, типами, и
// говорит о цене — подтверждение здесь часть команды, а не украшение.
function openMarksCompactAll(plan, { stale } = {}) {
  return new Promise((resolve) => {
    let modal;
    const done = (value) => {
      modal.close();
      resolve(value);
    };
    const totals = marksCompactTotals(plan);
    const groups = plan.map((group) =>
      uiEl("div", { class: "compact__group" }, [
        uiEl("p", {
          class: "compact__groupTitle",
          text: text("marks.compactAllGroup", { code: group.code, name: group.name }),
        }),
        uiEl(
          "div",
          { class: "compact__rows" },
          group.rows.map((row) =>
            uiEl("div", { class: "compact__row" + (row.from === row.to ? " is-same" : "") }, [
              uiEl("span", { class: "compact__label", text: row.fromLabel }),
              uiEl("span", { class: "compact__arrow", text: "→" }),
              uiEl("span", { class: "compact__label", text: row.toLabel }),
              row.count > 1
                ? uiEl("span", { class: "compact__repeat", text: text("dictionary.compactRepeat", { count: row.count }) })
                : null,
            ]),
          ),
        ),
      ]),
    );
    modal = uiModal({
      title: strings.marks.compactAllTitle,
      body: uiEl("div", { class: "compact compact--all" }, [
        stale ? uiEl("p", { class: "compact__warning", text: strings.dictionary.compactStale }) : null,
        uiEl("p", {
          class: "modal__text",
          text: text("marks.compactAllSummary", { count: totals.changes, types: totals.types }),
        }),
        ...groups,
        uiEl("p", { class: "compact__warning", text: strings.dictionary.compactWarning }),
      ]),
      actions: [
        uiButton(strings.dialog.cancel, { on: { click: () => done(false) } }),
        uiButton(strings.dictionary.compactApply, {
          class: "ui-btn ui-btn--danger",
          on: { click: () => done(true) },
        }),
      ],
      onCancel: () => resolve(false),
    });
  });
}

// При множественном выделении раскрытая метка остаётся выделенной, но
// сворачивается. В раскладке с отдельными свойствами меняется только цвет.
export function marksSelectionChanges(before, after, docked) {
  const changes = [];
  for (const id of new Set([...before, ...after])) {
    const current = after.has(id);
    const open = !docked && current && after.size === 1;
    const wasOpen = !docked && before.has(id) && before.size === 1;
    if (before.has(id) !== current || wasOpen !== open) {
      changes.push({ id, current, open, rebuild: wasOpen !== open });
    }
  }
  return changes;
}

function mountMarksPanel(host, api) {
  const { getState, setState, notify } = api;
  const filters = filtersBox(api);
  const list = uiEl("div", { class: "marks" });
  const inspector = document.getElementById("workspace-mark-properties");
  // Счётчик — внутри кнопки заголовка, поэтому строчный: абзацу в кнопке не
  // место. Та же связка, что у разделов панели: значок числа в заголовке.
  const count = uiEl("span", { class: "marks__count" });
  // Смыкание номеров — под списком, как просил заказчик: команда про весь
  // объект, а не про открытую схему, и место ей после списка, а не среди
  // фильтров. Уплотнение по одному типу осталось в справочнике.
  const compactButton = uiButton(strings.marks.compactAll, {
    class: "ui-btn ui-btn--wide",
    title: strings.marks.compactAllHint,
    on: { click: () => compactAll() },
  });
  const foot = uiEl("div", { class: "marks__foot" }, [compactButton]);
  // Заголовок фильтров собран по образцу заголовков разделов панели: галочка,
  // имя, счётчик справа. Язык у сворачивания в приложении один, и заводить
  // второй ради блока внутри раздела незачем.
  const filtersChevron = uiEl("span", { class: "marks__chevron" });
  const filtersName = uiEl("span", { class: "marks__filtersName", text: strings.filters.title });
  const filtersTitle = uiEl(
    "button",
    { class: "marks__filtersTitle", attrs: { type: "button" }, on: { click: () => flipFilters() } },
    [filtersChevron, filtersName, count],
  );
  const filtersBody = uiEl("div", { class: "marks__filtersBody" }, [filters.node]);
  // Фильтры сверху и кнопка смыкания снизу прилипшие и непрозрачные: они
  // закрывают собой часть списка, и прокрутка обязана это знать — иначе
  // подведённая строка уезжает под фильтры. Свёрнутые фильтры ужимаются до
  // строки заголовка — ради этого заказчик их сворачивать и просил.
  const top = uiEl("div", { class: "marks__top" }, [filtersTitle, filtersBody]);
  host.replaceChildren(top, list, foot);
  let filtersCollapsed = false;
  // Пока курсор стоит в текстовом поле строки, список не пересобирается: иначе
  // буква, набранная в «Расположении», выбрасывала бы фокус после каждой правки.
  // Поле поиска сюда не входит: оно живёт над списком, и набор в нём обязан
  // перестраивать список по ходу — ради этого он и набирается.
  let pending = false;
  let shownSelection = "";
  // Где стояла выделенная строка в прошлую перерисовку. По этому месту и видно,
  // что она переехала: сменили метке тип — и она ушла к другому концу списка,
  // а выделение осталось прежним.
  let shownBox = null;
  // Какая метка выделена кликом по своей же строке. Источник выделения знает
  // только эта панель: наружу, в состояние сеанса, он не выносится — холсту,
  // поиску и предупреждениям до него дела нет, а нужен он ровно одному месту,
  // прокрутке. Хранится именно метка, а не признак: перерисовка могла
  // отложиться (пользователь печатал), и голый признак достался бы чужому,
  // пришедшему со схемы выделению — оно бы тогда не подвелось к верху.
  let clickedRow = null;

  // Номер правится числовым полем — оно тоже держит список от пересборки,
  // иначе набранная цифра выбрасывала бы курсор из поля.
  function typing() {
    const active = document.activeElement;
    if (!active || (!list.contains(active) && !inspector?.contains(active)) || active.tagName !== "INPUT") return false;
    return active.type === "text" || active.type === "number";
  }

  function fail(error) {
    reportAppError(error);
  }

  function selectMark(markId) {
    const state = getState();
    const scheme = state.project ? findScheme(state.project, state.schemeId) : null;
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!scheme || !mark) return;
    // Выделение из самого списка: строка уже под пальцем, выдёргивать её
    // наверх нельзя — уедет из-под курсора.
    clickedRow = markId;
    setState({ selectedMarkIds: [markId], view: marksCenteredView(state.project, scheme, mark, state.view) });
  }

  // К метке, где бы она ни была: на своей схеме — как выбор в списке, на
  // другой — сначала её схема (ведущая Т1 может стоять на другом этаже).
  function focusMark(markId) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    if (mark.schemeId && mark.schemeId !== state.schemeId) {
      setState({ schemeId: mark.schemeId, selectedMarkIds: [markId] });
      return;
    }
    selectMark(markId);
  }

  // Уплотнение по всему объекту. Считает и применяет модель
  // (`compactAllNumbers`) — одним вызовом, поэтому и шаг истории один: отмена
  // возвращает весь набор замен целиком, а не тип за типом.
  async function compactAll() {
    const state = getState();
    if (!state.project) {
      notify(strings.marks.compactAllNoProject, "info");
      return;
    }
    let plan = marksCompactPlan(getState().project);
    let stale = false;
    // Пока окно висит открытым, объект могли поменять — поставить метку,
    // вернуть номера чужим Ctrl+Z. Применяем по свежему объекту, но молча
    // подменить одобренный список нельзя: разошлось — показываем новый и
    // спрашиваем заново.
    for (;;) {
      if (plan.length === 0) {
        notify(strings.marks.compactAllNothing, "info");
        return;
      }
      const agreed = await openMarksCompactAll(plan, { stale });
      if (!agreed) return;
      const current = getState().project;
      if (!current) return;
      const fresh = marksCompactPlan(current);
      if (marksCompactSignature(fresh) === marksCompactSignature(plan)) {
        const result = compactAllNumbers(current);
        if (result.project !== current) canvasCommit(current, result.project, strings.history.compactAll);
        return;
      }
      plan = fresh;
      stale = true;
    }
  }

  function setField(markId, field, value) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    const next = value.trim();
    if ((mark[field] || "") === next) return;
    try {
      canvasCommit(state.project, updateMark(state.project, markId, { [field]: next }).project, strings.history.markField);
    } catch (error) {
      fail(error);
    }
  }

  // Номер метки ставится руками: несколько одинаковых светильников одной группы
  // носят один номер. Повтор модель разрешает и помечает предупреждением —
  // здесь он только доезжает до истории одним шагом отмены.
  function setNumber(markId, value) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    try {
      const next = setMarkNumber(state.project, markId, value);
      if (next.project === state.project) return;
      canvasCommit(state.project, next.project, strings.history.markNumber);
    } catch (error) {
      fail(error);
      render();
    }
  }

  // «Дать свободный номер»: метка уходит с общего номера на свой.
  //
  // Кнопка не чинит ошибку — повтор номера у заказчика намеренный, — а делает
  // то, что он делал руками: искал по таблице номер, которого ещё нет. Какой
  // номер считается свободным, решает модель (`freeMarkNumber`); панель только
  // называет получившееся обозначение, чтобы номер не пришлось искать глазами
  // уже в своей же строке.
  function giveFreeNumber(markId) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    try {
      const next = setMarkFreeNumber(state.project, markId);
      if (next.project === state.project) return;
      canvasCommit(state.project, next.project, strings.history.markFreeNumber);
      notify(text("marks.freeNumberDone", { label: labelOf(next.project, markId) }), "info");
    } catch (error) {
      fail(error);
    }
  }

  // Комната заводится по ходу: новое название добавляется в справочник объекта
  // и тем же шагом истории проставляется метке.
  function setRoom(markId, name) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    try {
      const ensured = roomsEnsure(state.project, name);
      const roomId = ensured.room ? ensured.room.id : null;
      if (roomId === (mark.roomId || null) && markRoomManual(mark) && ensured.project === state.project) return;
      canvasCommit(
        state.project,
        updateMark(ensured.project, markId, { roomId, roomManual: true }).project,
        strings.history.markRoom,
      );
    } catch (error) {
      fail(error);
      render();
    }
  }

  // Возврат метки автоматике: снимаем признак ручной правки, а помещение
  // подставит по контуру canvasCommit — тем же шагом истории.
  function setAutoRoom(markId) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark || !markRoomManual(mark)) return;
    try {
      canvasCommit(
        state.project,
        updateMark(state.project, markId, { roomManual: false }).project,
        strings.history.markRoomAuto,
      );
    } catch (error) {
      fail(error);
      render();
    }
  }

  // Стена, названная рукой (G202). Отступ вдоль неё считает модель: человек
  // говорит «эта метка на стене БВ», а не «на 1200 мм от угла».
  function setWall(markId, wallId) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark) return;
    try {
      const along = wallId ? markWallAlong(state.project, mark, wallId) : null;
      // «Не на стене» — такое же решение человека, как выбор стены, и
      // признак ручной правки у него тот же: иначе автопривязка вернула бы
      // снятую привязку на следующей же правке объекта.
      const next = setMarkWall(state.project, markId, along, { manual: true });
      if (!next.changed) return;
      canvasCommit(state.project, next.project, strings.history.markWall);
    } catch (error) {
      fail(error);
      render();
    }
  }

  // Возврат метки автоматике — тот же приём, что у помещения: снимаем признак
  // ручной правки, а стену подставит по месту метки сам `canvasCommit`.
  function setAutoWall(markId) {
    const state = getState();
    const mark = state.project ? findMark(state.project, markId) : null;
    if (!mark || !markWallManual(mark)) return;
    try {
      canvasCommit(state.project, setMarkWall(state.project, markId, null).project, strings.history.markWallAuto);
    } catch (error) {
      fail(error);
      render();
    }
  }

  // Пока окно открыто, объект мог уехать (отмена, чужая правка): список
  // отмеченного сверяется со свежим снимком, прежде чем стать шагом истории.
  async function editControls(markId) {
    const state = getState();
    if (!state.project || !appAllows("editMarks", state)) return;
    const picked = await openMarkControlsPicker(state.project, markId);
    if (!picked) return;
    const fresh = getState();
    if (!fresh.project || !findMark(fresh.project, markId)) return;
    try {
      // Канал едет вместе со связью: окно отдаёт `{id, channel}`, и модель
      // кладёт канал на саму связь. Метку, исчезнувшую, пока окно висело,
      // отсеиваем здесь — вместе с её каналом.
      const alive = picked.filter((item) => findMark(fresh.project, item && item.id));
      const next = setMarkControls(fresh.project, markId, alive);
      canvasCommit(fresh.project, next.project, strings.history.markControls);
    } catch (error) {
      fail(error);
    }
  }

  // Размеры метки правятся в своём окне и сохраняются одним шагом истории.
  // Пока окно открыто, объект мог уехать — как и у связей, ответ кладётся на
  // свежий снимок, а не на тот, с которым окно открывали.
  async function editSizes(markId) {
    const state = getState();
    if (!state.project || !appAllows("editMarks", state)) return;
    const picked = await openMarkSizesPicker(state.project, markId);
    if (!picked) return;
    const fresh = getState();
    const mark = fresh.project ? findMark(fresh.project, markId) : null;
    if (!mark) return;
    // Окно закрыли, ничего не изменив: шага истории быть не должно — иначе
    // Ctrl+Z отменял бы пустоту.
    const place=effectiveMarkPlace(fresh.project,mark);
    const before = markDimensions(place.object||mark.mounting?place.sizes:mark);
    if (MARK_DIMENSION_FIELDS.every((field) => before[field] === picked[field])) return;
    try {
      if(fresh.project!==state.project)throw new Error(strings.mounting.stale);
      canvasCommit(fresh.project, setEffectiveMarkDimensions(fresh.project, markId, picked).project, strings.history.markSizes);
    } catch (error) {
      fail(error);
    }
  }

  // Аксессуар метки (G13 — «Аксессуар», не «Устройство»): окно доступно и на
  // телефоне, но там оно только показывает; сразу пишет `aid` метки (G12). Правка ложится на свежий снимок, как у размеров; ничего не
  // изменили — шага истории нет.
  async function editDevice(markId) {
    const state = getState();
    if (!state.project || !findMark(state.project, markId)) return;
    const mark = findMark(state.project, markId);
    // Ведомая метка (правка после сборки сценариев): аксессуар у меток с одним
    // обозначением один — окно его показывает, а правят его у первой.
    const leader = markDeviceLeader(state.project, markId);
    const editable = appAllows("editMarks", state) && !leader;
    const label = labelOf(state.project, markId);
    const leaderSaid = leader
      ? text("deviceWindow.follower", { label, count: markDeviceShared(state.project, markId) })
      : null;
    const answer = await openDeviceWindow({
      title: deviceWindowTitle(state.project, { markId }),
      // У ведомой о группе говорит строка «только смотрят» — второй раз то же
      // самое подсказкой не повторяется.
      hint: leaderSaid ? null : strings.deviceWindow.markHint,
      profile: markDeviceProfile(state.project, markId),
      channels: typeChannels(state.project, mark.typeId),
      aid: deviceMarkAid(state.project, leader || markId),
      readOnly: !editable,
      // Заказчику строка «править на компьютере» не нужна: в просмотре правки
      // нет нигде. Пустая строка — «молчать», `null` — слова по умолчанию.
      readOnlyNote: leaderSaid !== null ? leaderSaid : appAllows("editHints", state) ? null : "",
      readOnlyAction: leader
        ? { label: text("deviceWindow.followerOpen", { label }), run: () => focusMark(leader) }
        : null,
      own: markDeviceOwn(state.project, markId),
      resetable: true,
    });
    if (!answer || !editable) return;
    const fresh = getState();
    if (!fresh.project || !findMark(fresh.project, markId)) return;
    try {
      if (fresh.project !== state.project) throw new Error(strings.deviceServiceMapping.stale);
      const typeProfile = typeDeviceOf(fresh.project, findMark(fresh.project, markId).typeId);
      const next = setMarkDevice(fresh.project, markId, answer.reset ? undefined : deviceMarkPatch(typeProfile, answer.draft));
      const label = answer.reset ? strings.history.markDeviceReset : strings.history.markDevice;
      await commitDeviceServiceChange({ before: fresh.project, after: next.project, getProject: () => getState().project,
        canEdit: () => appAllows("editMarks", getState()) && Boolean(getState().project && findMark(getState().project, markId)) && !markDeviceLeader(getState().project, markId),
        commit: project => canvasCommit(fresh.project, project, label),
      });
    } catch (error) {
      fail(error);
    }
  }

  // «Вернуть как у типа» прямо из строки: то же сопоставление и один commit.
  async function resetDevice(markId) {
    const state = getState();
    if (!state.project || !appAllows("editMarks", state)) return;
    try {
      const next = setMarkDevice(state.project, markId, undefined);
      await commitDeviceServiceChange({ before: state.project, after: next.project, getProject: () => getState().project,
        canEdit: () => appAllows("editMarks", getState()) && Boolean(getState().project && findMark(getState().project, markId)) && !markDeviceLeader(getState().project, markId),
        commit: project => canvasCommit(state.project, project, strings.history.markDeviceReset),
      });
    } catch (error) {
      fail(error);
    }
  }

  async function askNewRoom(markId) {
    const name = await uiPrompt({ title: strings.rooms.newTitle, placeholder: strings.rooms.namePlaceholder });
    if (!name) {
      render();
      return;
    }
    setRoom(markId, name);
  }

  /**
   * «Сторона открывания» шторы (правка после сборки сценариев): «Вправо, влево
   * или от центра в стороны» — списком, как помещение.
   */
  function curtainField(state, mark, side) {
    const select = uiEl(
      "select",
      {
        class: "ui-select marks__curtain",
        title: strings.marks.curtainSideHint,
        attrs: { "aria-label": strings.marks.curtainSide },
      },
      MARK_CURTAIN_SIDES.map((value) =>
        uiEl("option", { value, text: strings.marks.curtainSide + ": " + strings.marks.curtainSides[value].toLowerCase() }),
      ),
    );
    select.value = side;
    if (!appAllows("editMarks", state)) select.disabled = true;
    select.addEventListener("change", () => {
      const now = getState();
      if (!now.project) return;
      try {
        const next = setMarkCurtainSide(now.project, mark.id, select.value);
        if (next.project !== now.project) canvasCommit(now.project, next.project, strings.history.markCurtainSide);
      } catch (error) {
        fail(error);
      }
    });
    return select;
  }

  /**
   * «Висячая» у люстры (таск 256, G397) — **отметкой, как «Стеклянная» у
   * двери**: заказчик попросил переключать «как и у тех же дверей опция
   * Стеклянные», а там это галочка в плашке выделенного проёма. Здесь плашка
   * метки — раскрытая строка списка, и галочка встаёт в неё рядом со стороной
   * открывания шторы: два свойства одной породы живут в одном месте.
   */
  function hangingField(state, mark, on) {
    const box = uiEl("input", { type: "checkbox" });
    box.checked = on === true;
    if (!appAllows("editMarks", state)) box.disabled = true;
    box.addEventListener("change", () => {
      const now = getState();
      if (!now.project) return;
      try {
        const next = setMarkHanging(now.project, mark.id, box.checked);
        if (next.project !== now.project) canvasCommit(now.project, next.project, strings.history.markHanging);
      } catch (error) {
        fail(error);
      }
    });
    return uiCheckRow(box, strings.marks.hanging, strings.marks.hangingHint);
  }

  /** «В откосе» (правка 2026-11-20) — отметкой, как «Висячая»: метка у края окна или двери уходит на откос. */
  function revealField(state, mark, on) {
    const box = uiEl("input", { type: "checkbox" });
    box.checked = on === true;
    if (!appAllows("editMarks", state)) box.disabled = true;
    box.addEventListener("change", () => {
      const now = getState();
      if (!now.project) return;
      try {
        const next = setMarkReveal(now.project, mark.id, box.checked);
        if (next.project !== now.project) canvasCommit(now.project, next.project, strings.history.markReveal);
      } catch (error) {
        fail(error);
      }
    });
    return uiCheckRow(box, strings.marks.reveal, strings.marks.revealHint);
  }

  /** «Квадратное» (правка 2026-11-21) — отметкой, как «Висячая»: зеркало подсветки в «Объёме» квадратное. */
  function squareField(state, mark, on) {
    const box = uiEl("input", { type: "checkbox" });
    box.checked = on === true;
    if (!appAllows("editMarks", state)) box.disabled = true;
    box.addEventListener("change", () => {
      const now = getState();
      if (!now.project) return;
      try {
        const next = setMarkSquare(now.project, mark.id, box.checked);
        if (next.project !== now.project) canvasCommit(now.project, next.project, strings.history.markSquare);
      } catch (error) {
        fail(error);
      }
    });
    return uiCheckRow(box, strings.marks.square, strings.marks.squareHint);
  }

  /** «Светит вверх и вниз» (правка 2026-11-21) — отметкой, как «Висячая»: бра-кубик с двумя лучами по стене. */
  function updownField(state, mark, on) {
    const box = uiEl("input", { type: "checkbox" });
    box.checked = on === true;
    if (!appAllows("editMarks", state)) box.disabled = true;
    box.addEventListener("change", () => {
      const now = getState();
      if (!now.project) return;
      try {
        const next = setMarkUpdown(now.project, mark.id, box.checked);
        if (next.project !== now.project) canvasCommit(now.project, next.project, strings.history.markUpdown);
      } catch (error) {
        fail(error);
      }
    });
    return uiCheckRow(box, strings.marks.updown, strings.marks.updownHint);
  }

  function roomField(state, mark) {
    const manual = markRoomManual(mark);
    const select = uiEl("select", {
      class: "ui-select marks__room" + (manual ? " is-manual" : ""),
      title: manual ? strings.marks.roomManual : strings.marks.roomAuto,
    });
    const auto = mark.roomId ? findRoom(state.project, mark.roomId) : null;
    select.append(
      uiEl("option", {
        value: MARKS_AUTO_ROOM,
        text: auto ? text("rooms.autoOf", { name: auto.name }) : strings.rooms.auto,
      }),
    );
    select.append(uiEl("option", { value: "", text: strings.rooms.none }));
    for (const room of roomsInOrder(state.project)) {
      select.append(uiEl("option", { value: room.id, text: room.name }));
    }
    select.append(uiEl("option", { value: MARKS_NEW_ROOM, text: strings.rooms.newRoom }));
    select.value = manual ? mark.roomId || "" : MARKS_AUTO_ROOM;
    select.addEventListener("change", () => {
      if (select.value === MARKS_NEW_ROOM) {
        askNewRoom(mark.id);
        return;
      }
      if (select.value === MARKS_AUTO_ROOM) {
        setAutoRoom(mark.id);
        return;
      }
      const room = select.value ? roomsInOrder(state.project).find((item) => item.id === select.value) : null;
      setRoom(mark.id, room ? room.name : "");
    });
    return select;
  }

  /**
   * Поле «Стена» — список стен схемы по именам (G202). Устроено как поле
   * помещения, и это нарочно: третьего способа «поставил руками — автоматика
   * не перебивает» в сборке нет.
   *
   * Стен на схеме нет — поля нет вовсе: у объекта без чертежа строка метки
   * остаётся ровно такой, какой была (G68).
   */
  function wallField(view, mark) {
    const choices = view.fields.wallChoices;
    if (choices.length === 0) return null;
    const manual = view.fields.wallManual;
    const select = uiEl("select", {
      class: "ui-select marks__wall" + (manual ? " is-manual" : ""),
      title: manual ? strings.marks.wallManualTitle : strings.marks.wallAutoTitle,
    });
    const auto = manual ? null : choices.find((item) => item.wallId === view.fields.wallId);
    select.append(
      uiEl("option", {
        value: MARKS_AUTO_WALL,
        text: auto && auto.name ? text("marks.wallAutoOf", { name: auto.name }) : strings.marks.wallAuto,
      }),
    );
    select.append(uiEl("option", { value: "", text: strings.marks.wallNone }));
    for (const choice of choices) {
      select.append(uiEl("option", { value: choice.wallId, text: choice.text }));
    }
    select.value = manual ? view.fields.wallId || "" : MARKS_AUTO_WALL;
    select.addEventListener("change", () => {
      if (select.value === MARKS_AUTO_WALL) setAutoWall(mark.id);
      else setWall(mark.id, select.value || null);
    });
    return select;
  }

  // Раскрыта та метка, что выделена: клик по строке и клик по метке на плане
  // — один и тот же выбор, и показывать они должны одно и то же. Поэтому
  // отдельного «раскрытого» состояния нет: одно выделение на список и холст.
  function markRow(state, row, selected, repeats, controllers, options = {}) {
    const mark = row.mark;
    const view = marksRowModel(state.project, row, {
      open: selected,
      repeat: repeats.get(mark.id) || 0,
      controllers,
    });
    const badge =
      view.repeat > 0
        ? uiEl("span", {
            class: "mark-row__repeat",
            text: text("marks.repeatBadge", { count: view.repeat }),
            title: text("problems.repeatedNumber", { label: view.label, count: view.repeat }),
          })
        : null;
    // Свёрнутая строка — значок и обозначение: ровно то, по чему метку ищут
    // глазами. Полей в ней нет и в разметке: при полусотне меток это ещё и
    // полсотни неподнятых полей ввода.
    const head = view.fields
      ? uiEl("div", { class: "mark-row__head" }, [
          // Галочка раскрытия — одна и та же в обоих видах: по ней видно,
          // свёрнута строка или раскрыта, и куда нажать.
          uiEl("span", { class: "mark-row__toggle" }),
          // Знак метки — общей лестницей `render.typeIcon` (таск 228, находка
          // 15): у точечного типа фигура, у линейного образец его начертания.
          // Прежде строка звала `shapeIcon` сама, и человек, искавший в списке
          // свою ленту подсветки, видел у неё точку, тогда как в справочнике у
          // неё штрих. Клетка постоянной ширины — одна на оба вида.
          uiSignCell(typeIcon(state.project, mark.typeId, UI_SIGN.size, UI_SIGN.length)),
          // Код и номер — одним куском, вплотную. Слова заказчика: «в
          // развёрнутой карточке метки цифру метки прижми к её букве, а то там
          // большое расстояние». Раньше поле номера стояло у правого края, и
          // «Р» с «3» читались как два разных поля, хотя в свёрнутой строке
          // обозначение слитное — «Р3». Своя обёртка, а не зазор в голове:
          // ужиматься на длинном коде должна пара целиком, а не голова.
          uiEl("div", { class: "mark-row__ident" }, [
            // Код до шестнадцати букв в панель не влезает и жмётся многоточием
            // — целиком он остаётся в подсказке. Номер при этом не уезжает:
            // ужимается код, а поле номера своей меры не отдаёт.
            uiEl("span", { class: "mark-row__label", text: view.code, title: view.code }),
            uiEl("input", {
              class: "ui-input mark-row__number",
              type: "number",
              value: String(view.fields.number),
              title: strings.marks.number,
              attrs: { min: "1", max: String(MARK_NUMBER_MAX), step: "1" },
              on: { change: (event) => setNumber(mark.id, event.target.value) },
            }),
            // Свободный номер — кнопкой рядом с полем, а не в отдельном окне:
            // отделяют метку, глядя на её же номер и на отметку повтора, и
            // рука уже здесь. Кнопка узкая и `flex: none` — раскладку пары
            // «код + номер» она не двигает, ужимается по-прежнему код.
            uiIconButton("split", {
              class: "ui-btn mark-row__free",
              label: strings.marks.freeNumber,
              title: strings.marks.freeNumberTitle,
              on: { click: () => giveFreeNumber(mark.id) },
            }),
          ]),
          badge,
          // Название типа — второй строкой головы и приглушённо: по значку тип
          // угадывается не всегда, а в справочнике легко заводятся два похожих.
          // Подсказкой — оно же целиком: в узкой панели длинное имя обрезается.
          uiEl("span", { class: "mark-row__type", text: view.typeName, title: view.typeName }),
        ])
      : uiEl("div", { class: "mark-row__head" }, [
          uiEl("span", { class: "mark-row__toggle" }),
          // Клетка знака в списке уже обычной: строка не раскрывается, и
          // пустого поля слева от значка ей больше не нужно.
          uiSignCell(typeIcon(state.project, mark.typeId, UI_SIGN.size, UI_SIGN_SMALL.length), {
            length: UI_SIGN_SMALL.length,
          }),
          uiEl("span", { class: "mark-row__label", text: view.label }),
          // Тип — справа от обозначения, мелко и приглушённо (слова
          // заказчика): по одному «Т1» не видно, что это за прибор, но и
          // второй строкой высоту списка растить нельзя.
          view.typeName
            ? uiEl("span", { class: "mark-row__type", text: view.typeName, title: view.typeName })
            : null,
          badge,
        ]);
    // Оборудование на этой метке: своё окно планирования, открытое сразу на ней.
    const equipmentButton = view.fields
      ? uiButton(
          view.fields.equipment > 0
            ? text("equipment.count", { count: view.fields.equipment })
            : strings.equipment.open,
          {
            class: "ui-btn ui-btn--wide mark-row__equipment" + (view.fields.equipment > 0 ? " is-set" : ""),
            title: strings.equipment.onMark,
            on: { click: () => openEquipmentWindow(api, { markId: mark.id }) },
          },
        )
      : null;
    const controlsButton = view.fields
      ? uiButton(
          view.fields.controls.length > 0
            ? text("marks.controlsOf", { labels: view.fields.controlsText })
            : strings.marks.controls,
          {
            class: "ui-btn ui-btn--wide mark-row__controls" + (view.fields.controls.length > 0 ? " is-set" : ""),
            title: strings.marks.controlsTitle,
            on: { click: () => editControls(mark.id) },
          },
        )
      : null;
    // Размеры метки: третья кнопка того же ряда. Заданные она показывает
    // собой — «Д 600 · Ш 400 · В 900 мм», — как соседние показывают связи и
    // число единиц оборудования.
    //
    // **Выделена она своим, а не унаследованным** (таск 243): в скобках стоит
    // то, что метка берёт у типа или у группы, и красить такую кнопку в цвет
    // заданного значило бы снова стереть разницу между «я вписал» и «взято из
    // справочника». Поэтому `is-set` идёт за `sizesOwn` — ровно как у соседней
    // кнопки аксессуара. Что значат скобки, говорит подсказка.
    const sizesButton = view.fields
      ? uiButton(view.fields.sizes || strings.markSizes.open, {
          class: "ui-btn ui-btn--wide mark-row__sizes" + (view.fields.sizesOwn ? " is-set" : ""),
          title: view.fields.sizesInherited
            ? strings.markSizes.onMark + " · " + strings.markSizes.inheritedTitle
            : strings.markSizes.onMark,
          on: { click: () => editSizes(mark.id) },
        })
      : null;
    // Аксессуар метки: четвёртая кнопка ряда. Говорит сводкой профиля; у метки
    // со своей настройкой рядом пометка и кнопка «Вернуть как у типа».
    const deviceButton = view.fields
      ? uiEl("div", { class: "mark-row__deviceRow" }, [
          uiButton(strings.deviceWindow.open + ": " + view.fields.device.summary, {
            class: "ui-btn ui-btn--wide mark-row__device" + (view.fields.device.own ? " is-set" : ""),
            title: view.fields.device.leader
              ? text("deviceWindow.follower", { label: labelOf(state.project, mark.id), count: markDeviceShared(state.project, mark.id) })
              : view.fields.device.own
                ? strings.deviceWindow.ownTitle
                : strings.deviceWindow.markHint,
            on: { click: () => editDevice(mark.id) },
          }),
          view.fields.device.own
            ? uiEl("span", { class: "mark-row__deviceOwn", text: strings.deviceWindow.own })
            : null,
          view.fields.device.own && appAllows("editMarks", state)
            ? uiButton(strings.deviceWindow.reset, {
                class: "ui-btn mark-row__deviceReset",
                title: strings.deviceWindow.resetTitle,
                on: { click: () => resetDevice(mark.id) },
              })
            : null,
        ])
      : null;
    // Поля строки — по одной переменной: раскрытая строка в списке показывает
    // их подряд, а окно свойств собирает те же поля в группы. Второго набора
    // полей у метки нет.
    const roomNode = view.fields ? roomField(state, mark) : null;
    const curtainNode =
      view.fields && view.fields.curtain ? curtainField(state, mark, view.fields.curtain) : null;
    const hangingNode =
      view.fields && view.fields.hanging !== null && view.fields.hanging !== undefined
        ? hangingField(state, mark, view.fields.hanging)
        : null;
    const revealNode =
      view.fields && view.fields.reveal !== null && view.fields.reveal !== undefined
        ? revealField(state, mark, view.fields.reveal)
        : null;
    const squareNode =
      view.fields && view.fields.square !== null && view.fields.square !== undefined
        ? squareField(state, mark, view.fields.square)
        : null;
    const updownNode =
      view.fields && view.fields.updown !== null && view.fields.updown !== undefined
        ? updownField(state, mark, view.fields.updown)
        : null;
    // «Расположение» и «Комментарий» — каждое на своей строке.
    //
    // Это отмена прежнего решения, и обе просьбы тут от одного человека.
    // 2026-09-19, G121: «поле „В оригинале“ расположи справа от
    // Расположения» — поля свели в одну строку (таск 80). 2026-10-08,
    // G164: «в правой колонке у меток Расположение и комментарий сделай
    // не на одной строке а на разных» — развели обратно, и заодно
    // переименовали поле в «Комментарий». Следующему исполнителю: это не
    // недосмотр и не регресс таска 80 — не «чините» назад, увидев G121 в
    // манифесте; снять G164 может только заказчик.
    const fieldsNode = view.fields
      ? uiEl("div", { class: "mark-row__fields" }, [
          uiEl("input", {
            class: "ui-input mark-row__location",
            type: "text",
            value: view.fields.location,
            placeholder: strings.marks.locationPlaceholder,
            title: strings.marks.location,
            on: { change: (event) => setField(mark.id, "location", event.target.value) },
          }),
          // Комментарий интегратора заказчику не показывается (G19).
          appAllows("integratorComment", state)
            ? uiEl("input", {
                class: "ui-input mark-row__original",
                type: "text",
                value: view.fields.original,
                placeholder: strings.marks.comment,
                title: strings.marks.comment,
                on: { change: (event) => setField(mark.id, "original", event.target.value) },
              })
            : null,
        ])
      : null;
    // Длина по плану — строкой и только для чтения: это вывод из точек
    // метки и масштаба схемы, а не поле, которое правят. Главный ответ
    // закупке: сколько метров ленты заказывать. Без масштаба строки нет.
    const lengthNode =
      view.fields && view.fields.lengthText
        ? uiEl("p", {
            class: "mark-row__by mark-row__length",
            text: text("scale.markLength", { value: view.fields.lengthText }),
          })
        : null;
    // Стена под меткой — строкой: где метка стоит и в каком месте стены.
    // Строка только читается; переназначается стена списком под ней.
    const wallTextNode =
      view.fields && view.fields.wallText
        ? uiEl("p", { class: "mark-row__by mark-row__wall", text: view.fields.wallText })
        : null;
    // Выбор стены рукой (G202) — под строкой: сперва человек читает, что
    // получилось само, потом правит, если автоматика ошиблась.
    const wallNode = view.fields ? wallField(view, mark) : null;
    // Обратная сторона связи — строкой и только для чтения: стоя у
    // светильника, надо видеть, какой выключатель его включает, а правится
    // связь там, где её завели, — у выключателя.
    const controlledByNode =
      view.fields && view.fields.controlledBy.length > 0
        ? uiEl("p", {
            class: "mark-row__by",
            text: text("marks.controlledBy", { labels: view.fields.controlledBy.join(", ") }),
          })
        : null;
    // Связка — последней строкой и тоже только для чтения: это вывод из
    // уже записанных связей, а не ещё одно поле метки. Стоит после обеих
    // прямых связей нарочно: сперва названо то, что записано у метки
    // руками, потом то, что из этого следует.
    const linkedNode =
      view.fields && view.fields.linked.entries.length > 0
        ? uiEl("p", {
            class: "mark-row__by mark-row__linked",
            text: text("marks.linked", { labels: marksLinkedText(view.fields.linked) }),
            title: marksLinkedTitle(view.fields.linked),
          })
        : null;
    const mountingNode = view.fields ? mountingMarkButton(state, api, mark.id) : null;
    // Окно свойств собирает те же поля в группы; в списке строка остаётся
    // плоской. Электрические параметры в список больше не идут (слова
    // заказчика: «в список добавилась кнопка Электрические параметры, которой
    // в списке быть не должно») — их дверь в карточке метки.
    const group = (kind, title, items) => {
      const shown = items.filter(Boolean);
      return shown.length
        ? uiEl("section", { class: "mark-row__group mark-row__group--" + kind }, [
            uiEl("h3", { class: "mark-row__groupTitle", text: title }),
            ...shown,
          ])
        : null;
    };
    const grouped = options.grouped === true;
    const groups = grouped
      ? [
          group("main", strings.markCard.groupMain, [roomNode, fieldsNode, lengthNode, wallTextNode, wallNode]),
          // «Монтаж и высоты» — сюда, к размерам и посадке: заказчик спросил,
          // не про одно ли это, и ответ — да, одна дверь про габарит и место.
          group("sizes", strings.markCard.groupSizes, [
            sizesButton,
            mountingNode,
            curtainNode,
            hangingNode,
            revealNode,
            squareNode,
            updownNode,
          ]),
          group("links", strings.markCard.groupLinks, [
            controlsButton,
            equipmentButton,
            deviceButton,
            controlledByNode,
            linkedNode,
          ]),
        ].filter(Boolean)
      : null;
    const attrs = {
      class: "mark-row" + (view.open ? " is-current is-open" : "") + (grouped ? " mark-row--window" : ""),
    };
    if (!grouped) attrs.title = strings.marks.focus;
    const node = uiEl(
      "div",
      attrs,
      grouped
        ? [head, ...groups]
        : [
            head,
            roomNode,
            curtainNode,
            hangingNode,
            revealNode,
            squareNode,
            updownNode,
            fieldsNode,
            lengthNode,
            wallTextNode,
            wallNode,
            controlsButton,
            equipmentButton,
            sizesButton,
            mountingNode,
            deviceButton,
            controlledByNode,
            linkedNode,
          ],
    );
    if (!grouped) {
      node.addEventListener("pointerdown", (event) => {
        if (event.target.closest("input, select, button, option")) return;
        selectMark(mark.id);
      });
    }
    // Режим просмотра: строка читается и подводит к метке на плане, но поля
    // в ней не правятся — правка живёт на широком экране.
    if (!appAllows("editMarks", state)) {
      for (const field of node.querySelectorAll("input")) field.readOnly = true;
      for (const field of node.querySelectorAll("select")) field.disabled = true;
      // Кнопка связи — тоже правка: в режиме просмотра она не нажимается.
      // Кроме «Аксессуара»: на телефоне окно открывается только смотреть
      // (`editDevice`, `readOnly`), а погашенная кнопка закрывала его совсем.
      for (const button of node.querySelectorAll("button")) {
        if (!button.classList.contains("mark-row__device")) button.disabled = true;
      }
    }
    return node;
  }

  // Кнопка с места не исчезает, даже когда смыкать нечего: пользователь
  // спрашивает у неё «а есть ли дыры?» — и получает ответ строкой, а не
  // пустым окном. В режиме просмотра правок нет вовсе, там её не показываем.
  function syncCompact(state) {
    foot.hidden = !appAllows("editMarks", state);
    compactButton.disabled = !state.project;
  }

  // Заголовок фильтров: галочка, акцент на суженном списке и счётчик. Что
  // именно в нём написано, решает `marksFiltersHead` — её и проверяет тест.
  function syncFilters(state, shown, total) {
    // Фильтры — своё умение (`filters`): на странице просмотра их нет вовсе,
    // как нет таблиц и выгрузок. Список меток остаётся — метку ищут по номеру.
    top.hidden = !appAllows("filters", state);
    const head = marksFiltersHead({ collapsed: filtersCollapsed, filter: state.filter, shown, total });
    filtersBody.hidden = filtersCollapsed;
    top.classList.toggle("is-collapsed", filtersCollapsed);
    top.classList.toggle("is-narrowed", head.narrowed);
    filtersTitle.title = head.hint;
    filtersTitle.setAttribute("aria-expanded", filtersCollapsed ? "false" : "true");
    count.textContent = head.count;
  }

  function flipFilters() {
    filtersCollapsed = !filtersCollapsed;
    setSetting(MARKS_FILTERS_SETTING, filtersCollapsed);
    render();
  }

  let rendered = null;

  function fillRows(state, selected, docked) {
    // Порядок строк — только из фильтров, и никакой своей перестановки:
    // выделенную показывает прокрутка, а место в списке у метки остаётся
    // прежним. Сдвинь его — и список перестанет сходиться с легендой
    // и таблицей, у которых порядок тот же.
    const rows = filtersMarkRows(state.project, state.schemeId, state.filter);
    const total = marksSchemeTotal(state.project, state.schemeId);
    syncFilters(state, rows.length, total);
    if (rows.length === 0) {
      // Три разных пустоты, и путать их нельзя. «Под фильтр ничего не подошло»
      // — метки есть, но скрыты. «Меток пока нет» — на схеме пусто. Третья
      // появилась с комментариями (G167): плашки на схеме стоят, а в списке их
      // нет по их природе, и без этой строки человек решил бы, что работа
      // пропала.
      //
      // «Ничего не нашлось» этой строке **не годится** и в единое слово о
      // пустом поиске не сводилась (находка 7 разбора механик): сужают список
      // здесь трое — галочки типов, помещение и строка поиска, — и сказать
      // «ничего не нашлось» значило бы указать на поиск, когда виновата
      // снятая галочка.
      const onlyComments =
        total === 0 && state.project.marks.some((mark) => mark.schemeId === state.schemeId);
      list.replaceChildren(
        uiEl("p", {
          class: "panel__empty",
          text: total > 0
            ? strings.marks.nothingFound
            : onlyComments
              ? strings.marks.onlyComments
              : strings.panels.marksEmpty,
        }),
      );
      return null;
    }
    // Повтор номера ищется по всему объекту, а не по видимым строкам: два Т1 на
    // разных схемах — такой же повтор, и предупредить о нём надо в обеих.
    const repeats = new Map();
    for (const item of repeatedNumbers(state.project)) {
      for (const markId of item.markIds) repeats.set(markId, item.count);
    }
    const controllers = marksControllerIndex(state.project);
    const entries = new Map();
    for (const row of rows) {
      const current = selected.has(row.mark.id);
      const node = markRow(state, row, !docked && selected.size === 1 && current, repeats, controllers);
      node.classList.toggle("is-current", current);
      entries.set(row.mark.id, { row, node });
    }
    list.replaceChildren(...Array.from(entries.values(), (entry) => entry.node));
    return { entries, selected, repeats, controllers, docked };
  }


  function render(selectionOnly = false) {
    pending = false;
    const state = getState();
    const context = workspaceContext(state);
    const docked = Boolean(inspector) && context.kind !== "hidden";
    if (inspector) inspector.replaceChildren();
    // Сам список — тоже умение (`markList`): страница, где его не спрашивают,
    // показала бы его и там, где смотреть не на что.
    host.hidden = !appAllows("markList", state);
    // В настольном списке строки не раскрываются: свойства переехали в нижний
    // лист, и треугольник раскрытия больше ничего не обещает.
    host.classList.toggle("is-docked", docked);
    syncCompact(state);
    if (!state.project || !state.schemeId) {
      rendered = null;
      syncFilters(state, 0, 0);
      // «Загрузите план схемы, чтобы начать разметку» — слово тому, кто
      // размечает. У заказчика план грузить нечем, и о пустой странице ему
      // говорит её середина (`strings.view.empty`), а не список меток: второй
      // раз то же самое — шум (ревью ветки, F1).
      const empty = appAllows("editHints", state)
        ? [uiEl("p", { class: "panel__empty", text: strings.panels.canvasEmpty })]
        : [];
      list.replaceChildren(...empty);
      return;
    }
    const selected = new Set(state.selectedMarkIds);
    if (selectionOnly && rendered && rendered.docked === docked) {
      const { entries, repeats, controllers } = rendered;
      for (const change of marksSelectionChanges(rendered.selected, selected, docked)) {
        const entry = entries.get(change.id);
        if (!entry) continue; // Скрыта фильтром или на другой схеме.
        if (change.rebuild) {
          const next = markRow(state, entry.row, change.open, repeats, controllers);
          entry.node.replaceWith(next);
          entry.node = next;
        }
        entry.node.classList.toggle("is-current", change.current);
      }
      rendered.selected = selected;
    } else {
      rendered = fillRows(state, selected, docked);
    }
    if (!rendered) return;
    const { entries, repeats, controllers } = rendered;
    if (docked && context.kind === "mark") {
      const row = entries.get(context.ids[0])?.row;
      if (row) {
        inspector.append(markRow(state, row, true, repeats, controllers, { grouped: true }));
        // Голова метки — заголовок нижнего листа: значок, код, номер и тип
        // стоят в одной строке с крестиком, а не первой колонкой полей.
        const identity = document.getElementById("mark-window-identity");
        const head = inspector.querySelector(".mark-row--window .mark-row__head");
        if (identity && head) identity.replaceChildren(head);
      }
    }
    // Подводим список к выделенной строке по двум поводам: сменилось выделение
    // или строка переехала сама. Всё остальное — рука пользователя, и трогать
    // прокрутку нельзя: иначе список возвращался бы к выделенной метке после
    // каждой перерисовки.
    const selection = state.selectedMarkIds.join(",");
    const current = selected.size === 1 ? entries.get(state.selectedMarkIds[0])?.node : selected.size ? list.querySelector(".mark-row.is-current") : null;
    const shown = { selection, box: current ? marksRowBox(current) : null };
    const need = marksScrollNeed({ selection: shownSelection, box: shownBox }, shown);
    // «Не поднимать» причитается ровно той метке, по строке которой нажали.
    // Переезд же — всегда минимальная прокрутка: выделение не менялось, метка
    // у пользователя перед глазами и часто под курсором (номер он правит прямо
    // в строке). Подводить её к верху значило бы двигать список там, где
    // двигать не просили; задача переезда — вернуть строку на экран, а не
    // поставить её на новое место.
    const align =
      need === MARKS_SCROLL_MOVED
        ? MARKS_ALIGN_LEAST
        : clickedRow && selection === clickedRow
          ? MARKS_ALIGN_LEAST
          : MARKS_ALIGN_TOP;
    clickedRow = null;
    if (!docked && need) marksScrollToRow(current, align, { head: top, foot });
    shownSelection = selection;
    shownBox = shown.box;
  }

  // Отложенная перерисовка: то, что накопилось, пока пользователь печатал.
  function flushMarkFields() {
    if (!pending) return;
    setTimeout(() => {
      if (!typing()) render();
    }, 0);
  }
  host.addEventListener("focusout", flushMarkFields);
  if (inspector) inspector.addEventListener("focusout", flushMarkFields);
  api.subscribe((state, changed) => {
    const rebuild = "project" in changed || "schemeId" in changed || "filter" in changed ||
      "layout" in changed || "screen" in changed;
    if (!rebuild && !("selectedMarkIds" in changed)) return;
    if (typing()) {
      pending = true;
      return;
    }
    // Отложенная правка могла поменять фильтр или саму метку.
    render(!rebuild && !pending);
  });
  render();
  // Настройки читаются асинхронно, как у разделов панели: блок стартует
  // развёрнутым и схлопывается, когда хранилище ответит. Ждать его с пустой
  // панелью хуже, а по умолчанию фильтры открыты — иначе новый пользователь
  // ищет, куда делся поиск по списку.
  Promise.resolve(getSetting(MARKS_FILTERS_SETTING))
    .then((saved) => {
      if (saved !== true || filtersCollapsed) return;
      filtersCollapsed = true;
      render();
    })
    .catch(() => {});
}

registerPanel(PANEL_IDS.marks, mountMarksPanel);
