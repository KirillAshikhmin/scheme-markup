// Модели **вещей чертежа** — того, что расставляют в режиме «Чертёж».
//
// Ключи — ключи встроенного каталога (таск 154): тринадцать вещей из брифа
// заказчика (стол, кровать, бассейн, стиральная и сушильная машины, раковина,
// полотенцесушитель, душ, тумба, картина, плита, посудомойка, холодильник),
// девять нынешних видов (колонна, ниша, короб-стояк, лестница, щит, радиатор,
// столешница, сантехника, шкаф) — шкаф у них общий, — унитаз с ванной
// (таск 162) и шесть вещей таска 177 (телевизор, диван, кресло, журнальный
// стол, компьютерный стол с креслом, табуретка). Всего ключей тридцать.
//
// Таск 204 (G308) добавил четыре: беговая дорожка, экран проектора, выход с
// лестницы и автомобиль.
//
// ——— мост до прежних видов ———
//
// Каталог (таск 154) пришёл и стал владельцем ключей, имён и **слов**, по
// которым имя прежнего вида узнаётся как вещь каталога
// (`objectCatalog.objectCatalogKeyByName`). Здесь этих слов больше нет
// нарочно: один ключ — одно место, где он объявлен. Модель находят по ключу
// (`objectModelByKey`), а имя в ключ переводит каталог.
import { modelBox, modelCone, modelCyl, modelFront, modelParts, modelTube } from "./kit.js";
import { MODELS_POWER } from "./power.js";
import { MODELS_THINGS } from "./things.js";
import { objectStairModel } from "./stairs.js";

// Марши лестницы собираются по габариту (`objectModels/stairs.js`, правка
// 2026-10-27): ступеней столько, сколько подъёмов в высоте этажа. В реестре —
// сборка по габариту каталога и этажу в 2800 мм; в объёме марш собирается
// заново по своей высоте и отражению.
const MODEL_STAIR_FLOOR_MM = 2800;
const modelStair = (key, widthMm, depthMm) => objectStairModel(key, { widthMm, depthMm, heightMm: MODEL_STAIR_FLOOR_MM });

// Стиральная и сушильная машины — **одна модель**, и это честнее двух.
// Отличаются они надписью на панели, а телом — ничем: тот же корпус, тот же
// люк, те же габариты. Выдумывать им разные тела значило бы врать глазами.
// Колонна и короб-стояк — **одно описание**: и то и другое в объёме есть ствол
// во весь габарит, и силуэт у них один. Делить их двумя одинаковыми записями
// значило бы развести то, что завтра правится вместе.
const MODEL_SHAFT = modelParts(modelBox("shaft"));

// **Общий вид «Сантехника» — чаша плюс бачок, и это его прежнее тело слово в
// слово** (таск 254, требование G396).
//
// До таска 254 это описание было **одним на две вещи**: общий вид из прежнего
// справочника с самого начала был нарисован унитазом («унитаз — чаша плюс
// бачок» — пример заказчика дословно), и когда в каталог пришёл настоящий
// унитаз (таск 162), заводить ему второе такое же тело было бы нечестно.
//
// Теперь описания два, и разошлись они по слову заказчика: «Унитаз сделай
// более детализированным, а то не совсем понятно что это». Детализация ушла
// **только унитазу**, а общий вид остался прежним — по двум причинам, и обе
// про его габарит и его роль. Во-первых, он `legacy`: из плиток выбора спрятан
// и новым им никто не размечает, а в чужих чертежах им заведены биде, инсталляции
// и всё, что до каталога не разбирали по видам, — и кадр у них обязан остаться
// прежним (G68). Во-вторых, умолчание у него 700 × 400 × 400: сиденье с
// крышкой и кнопкой смыва в этих долях — не унитаз, а лепёшка, потому что
// доли считаются от габарита, и 400 мм высоты делить ещё и на бачок нечем.
const MODEL_PLUMBING = modelParts(
  modelCyl("bowl", { x: -0.3, width: 0.6, y: -0.5, depth: 0.75, z: 0, height: 0.62, material: "light" }),
  modelBox("cistern", { x: -0.32, width: 0.64, y: 0.2, depth: 0.3, z: 0.3, height: 0.7 }),
);

// **Унитаз узнаётся с двух шагов** (таск 254, требование G396). Слова
// заказчика: «Унитаз сделай более детализированным, а то не совсем понятно
// что это».
//
// Прежних тел было два — цилиндр во всю высоту и бачок, — и силуэт выходил
// «тумба с ящиком у стены»: ни ножки, ни сиденья, ни кнопки. Шесть тел
// добавляют ровно то, по чему унитаз узнают, и ни одного украшения:
//
//   `foot` — пьедестал: он **уже** чаши, и этот перехват у пола — первое, что
//     отличает унитаз от тумбы. Прежде чаша стояла на полу во всю ширину;
//   `bowl` — чаша овалом, светлее корпуса (фарфор);
//   `seat` — сиденье: тот же овал чуть шире чаши и **темнее** её. Тёмная
//     полоска между светлой чашей и светлой крышкой и читается как сиденье;
//   `lid` — крышка, опущенная: сверху унитаз и видят закрытым;
//   `cistern` — бачок до верха габарита;
//   `flush` — кнопка смыва на бачке, металлом.
//
// Семь тел и больше можно (у вещи каталога предел 15, `objectModelLimits`), но
// число тел не цель: бачок с отдельной крышкой и завесу бумаги в кадре никто
// не разглядит, а каждая грань стоит заливки (§6.4 карты).
//
// Доли от габарита, как у всех: в компакте 360 × 650 × 780 чаша выходит
// 310 × 468 мм с кромкой на 437, сиденье 39 мм толщиной, бачок от 390 до 780.
const MODEL_TOILET = modelParts(
  modelBox("foot", { x: -0.18, width: 0.36, y: -0.22, depth: 0.44, z: 0, height: 0.22 }),
  modelCyl("bowl", { x: -0.43, width: 0.86, y: -0.5, depth: 0.72, z: 0.22, height: 0.34, material: "light" }),
  modelCyl("seat", { x: -0.45, width: 0.9, y: -0.5, depth: 0.76, z: 0.56, height: 0.05, material: "dark" }),
  modelCyl("lid", { x: -0.45, width: 0.9, y: -0.5, depth: 0.76, z: 0.61, height: 0.05, material: "light" }),
  modelBox("cistern", { x: -0.45, width: 0.9, y: 0.16, depth: 0.34, z: 0.5, height: 0.46 }),
  modelBox("flush", { x: -0.08, width: 0.16, y: 0.28, depth: 0.12, z: 0.96, height: 0.04, material: "metal" }),
);

// Стиральная и сушильная машины: барабан **внутри корпуса и лежачий** (таск
// 177, G262). Слова заказчика: «Почему у стиральной машины перед ней цилиндр
// вертикальный, хотя логичнее его сделать как барабан — горизонтальный и
// внутри». Было ровно это — стоячий цилиндр, приклеенный к лицу снаружи.
//
// Ось барабана идёт **из лица в глубину**, как у машины с фронтальной
// загрузкой: в лицо он смотрит кругом, и этот круг — люк. Виден барабан сквозь
// корпус, потому что вещи чертежа просвечивают (таск 169) — то есть «внутри»
// здесь значит «видно, что он внутри», а не «спрятан».
//
// Доли круга взяты так, чтобы в габарите 600 × 600 × 850 он вышел **круглым, а
// не овальным**: 0.8 ширины — это 480 мм, 0.56 высоты — те же 476. Доли
// считаются от разных сторон, и круг в них круглый только по расчёту.
const MODEL_LAUNDRY = modelParts(
  modelTube("drum", { axis: "y", x: -0.4, width: 0.8, y: -0.4, depth: 0.74, z: 0.2, height: 0.56, material: "metal" }),
  modelTube("hatch", { axis: "y", x: -0.36, width: 0.72, y: -0.5, depth: 0.08, z: 0.235, height: 0.5, material: "glass" }),
  modelBox("case", { y: -0.42, depth: 0.92 }),
  // **Верхняя панель — почти плоская тёмная полоса поперёк лица** (правка
  // 2026-12-04; слова заказчика: «У стиральной и сушильной машины сделай
  // верхние панели с выбором режимов и отсеком для моющего\ёмкости для воды»).
  // До неё верх машины был глухим продолжением корпуса, и отличить её от тумбы
  // можно было только по люку.
  //
  // Первый вариант панели выступал из корпуса на 42 мм, и заказчик поправил:
  // «панель на машинках что-то слишком толстая и высокая. Должна быть почти
  // плоская и процентов на 20 меньше по высоте». Поэтому панель стоит **на
  // корпусе**, а не перед ним: передняя грань — на 12 мм впереди корпуса, и
  // заходит в него на 6 мм; в высоту — 119 мм вместо 153.
  modelBox("panel", { x: -0.47, width: 0.94, y: -0.44, depth: 0.03, z: 0.8, height: 0.14, material: "dark" }),
  // Отсек: светлый ящичек слева, выступающий из панели на 12 мм. У стиральной
  // это лоток моющего средства, у сушильной — ёмкость для воды; тело у машин
  // одно (`MODEL_LAUNDRY`), и это по-прежнему честнее двух одинаковых тел.
  modelBox("drawer", { x: -0.45, width: 0.28, y: -0.46, depth: 0.06, z: 0.805, height: 0.13, material: "light" }),
  // Выбор режимов — круглая ручка справа. Круг лежит в лице (`axis: "y"`):
  // диаметр 60 мм по ширине и 59,5 по высоте в габарите 600 × 850 — то есть
  // круглый, а не овальный (то же правило, по которому круглым вышел барабан).
  modelTube("knob", { axis: "y", x: 0.22, width: 0.1, y: -0.47, depth: 0.09, z: 0.83, height: 0.07, material: "metal" }),
);

export const MODELS_OBJECTS = {
  kitchenSinkDouble: modelParts(
    modelBox("leftBottom", { x: -0.4, width: 0.3, y: -0.34, depth: 0.48, z: 0.04, height: 0.1, material: "dark" }),
    modelBox("leftFront", { x: -0.46, width: 0.42, y: -0.42, depth: 0.08, z: 0.14, height: 0.485, material: "light" }),
    modelBox("leftBack", { x: -0.46, width: 0.42, y: 0.14, depth: 0.08, z: 0.14, height: 0.485, material: "light" }),
    modelBox("leftOuter", { x: -0.46, width: 0.06, y: -0.34, depth: 0.48, z: 0.14, height: 0.485, material: "light" }),
    modelBox("leftDivider", { x: -0.1, width: 0.06, y: -0.34, depth: 0.48, z: 0.14, height: 0.485, material: "light" }),
    modelBox("rightBottom", { x: 0.1, width: 0.3, y: -0.34, depth: 0.48, z: 0.04, height: 0.1, material: "dark" }),
    modelBox("rightFront", { x: 0.04, width: 0.42, y: -0.42, depth: 0.08, z: 0.14, height: 0.485, material: "light" }),
    modelBox("rightBack", { x: 0.04, width: 0.42, y: 0.14, depth: 0.08, z: 0.14, height: 0.485, material: "light" }),
    modelBox("rightDivider", { x: 0.04, width: 0.06, y: -0.34, depth: 0.48, z: 0.14, height: 0.485, material: "light" }),
    modelBox("rightOuter", { x: 0.4, width: 0.06, y: -0.34, depth: 0.48, z: 0.14, height: 0.485, material: "light" }),
    modelBox("tapDeck", { x: -0.46, width: 0.92, y: 0.22, depth: 0.24, z: 0.575, height: 0.05, material: "metal" }),
    modelBox("tapOutlet", { x: -0.25, width: 0.05, y: -0.04, depth: 0.39, z: 0.95, height: 0.05, material: "metal" }),
    modelBox("tapBase", { x: -0.05, width: 0.1, y: 0.28, depth: 0.12, z: 0.625, height: 0.05, material: "metal" }),
    modelBox("tapRiser", { x: -0.03, width: 0.06, y: 0.3, depth: 0.08, z: 0.675, height: 0.325, material: "metal" }),
    modelBox("tapSpout", { x: -0.25, width: 0.28, y: 0.3, depth: 0.05, z: 0.95, height: 0.05, material: "metal" }),
  ),
  manifoldActuator: modelParts(
    modelBox("base", { x: -0.38, width: 0.76, y: -0.38, depth: 0.76, z: 0, height: 0.12, material: "metal" }),
    modelCyl("body", { x: -0.42, width: 0.84, y: -0.42, depth: 0.84, z: 0.12, height: 0.76, material: "light" }),
    modelCyl("indicator", { x: -0.24, width: 0.48, y: -0.24, depth: 0.48, z: 0.88, height: 0.12, material: "dark" }),
  ),

  radiatorThermostaticHead: modelParts(
    modelTube("valve", { axis: "y", x: -0.28, width: 0.56, y: 0.28, depth: 0.2, z: 0.22, height: 0.56, material: "metal" }),
    modelTube("head", { axis: "y", x: -0.46, width: 0.92, y: -0.4, depth: 0.72, z: 0.04, height: 0.92, material: "light" }),
    modelTube("dial", { axis: "y", x: -0.4, width: 0.8, y: -0.5, depth: 0.12, z: 0.1, height: 0.8, material: "dark" }),
  ),

  // ——— девять нынешних видов ———
  //
  // Колонна и короб — **во весь габарит одним телом**, и модель у них всё
  // равно заведена: она ничего не меняет в кадре, зато у тела есть имя и
  // признак свечения, то есть завтрашний интерактив не станет спрашивать, у
  // каких вещей модель есть, а у каких нет.
  column: MODEL_SHAFT,
  duct: MODEL_SHAFT,
  // Мансардное окно: рама и стекло. В сцене его рисует не это описание —
  // «Объём» врезает окно в скат своими гранями (`volumeSkylightFaces`); тело
  // заведено, потому что у каждой вещи каталога оно есть.
  skylight: modelParts(
    modelBox("frame", { z: 0, height: 0.5 }),
    modelBox("glass", { x: -0.44, width: 0.88, y: -0.46, depth: 0.92, z: 0.5, height: 0.5, material: "glass" }),
  ),
  // ——— под потолком (правка 2026-11-21) ———
  //
  // Балка и потолочный короб — брус по габариту: длину, сечение и место
  // под потолком даёт вещь (`mount: "ceiling"`), под скатом сцена кладёт её по
  // уклону. Короб отличается от балки полкой: узкая тёмная полоса вдоль
  // нижней кромки — паз, в котором лежит лента подсветки.
  // Балка — брус чуть уже габарита и полка-накладка во всю ширину поверху:
  // сплошной брус во весь габарит неотличим от колонны.
  beam: modelParts(
    modelBox("beam", { y: -0.4, depth: 0.8, z: 0, height: 0.88 }),
    modelBox("cap", { z: 0.88, height: 0.12 }),
  ),
  ceilingBox: modelParts(
    modelBox("box", { z: 0.12, height: 0.88 }),
    modelBox("shelf", { y: -0.5, depth: 1, z: 0, height: 0.12, material: "dark" }),
  ),
  // Воздуховод: труба лёжа вдоль длины вещи и четыре решётки-диффузора по
  // длине, под трубой. Решётка шире трубы на её нижней хорде — выступает из
  // круглого бока коробочкой, как анемостат на рендерах бассейна.
  airDuct: modelParts(
    modelTube("pipe", { axis: "x", material: "metal" }),
    modelBox("grille1", { x: -0.4, width: 0.05, y: -0.34, depth: 0.68, z: 0, height: 0.14, material: "light" }),
    modelBox("grille2", { x: -0.15, width: 0.05, y: -0.34, depth: 0.68, z: 0, height: 0.14, material: "light" }),
    modelBox("grille3", { x: 0.1, width: 0.05, y: -0.34, depth: 0.68, z: 0, height: 0.14, material: "light" }),
    modelBox("grille4", { x: 0.35, width: 0.05, y: -0.34, depth: 0.68, z: 0, height: 0.14, material: "light" }),
  ),
  // Ниша: задняя стенка и полка. Сплошным кубом, как рисовалось до моделей,
  // ниша и выглядела кубом — то есть выступом там, где в стене углубление.
  niche: modelParts(
    modelBox("back", { y: 0.25, depth: 0.25 }),
    modelBox("shelf", { x: -0.46, width: 0.92, y: -0.5, depth: 0.95, z: 0.46, height: 0.08, material: "light" }),
  ),
  // Лестница: плоские ступени от лица к заднику (`objectModels/stairs.js`).
  stairs: modelStair("stairs", 1100, 2700),
  // Щит на чертеже — **та же модель**, что у метки «Электрощит»: это одна и та
  // же вещь, попавшая в сборку с двух сторон. Две разные модели для неё
  // разошлись бы при первой же правке.
  panel: MODELS_POWER.panelBox,
  // Радиатор: **трубчатый** — ряд стоячих труб между двумя коллекторами (правка
  // 2026-11-20, слова заказчика: «радиаторы должны быть не просто
  // прямоугольником, а горизонтальные в виде труб» — и фото стального
  // трубчатого радиатора). Прежняя панель с решёткой читалась ящиком под окном.
  //
  // Трубы — **коробки, а не цилиндры**: двенадцать труб с коллекторами — это
  // четырнадцать тел и 84 грани при пределе вещи каталога 15 и 90
  // (`objectModelLimits`), а цилиндрами вышло бы вчетверо больше граней на
  // вещь, которую рассматривают с трёх метров. Шаг трубы — доля ширины, так
  // что в ходовом габарите 1200 труба выходит 55 мм через 28 мм просвета;
  // просветы видны насквозь, и этим радиатор отличается от панели.
  radiator: modelParts(
    modelBox("headerLow", { x: -0.5, width: 1, y: -0.3, depth: 0.6, z: 0, height: 0.07, material: "light" }),
    modelBox("headerHigh", { x: -0.5, width: 1, y: -0.3, depth: 0.6, z: 0.93, height: 0.07, material: "light" }),
    Array.from({ length: 12 }, (unused, index) =>
      modelBox("tube" + (index + 1), {
        x: -0.5 + 0.014 + index * (1 / 12),
        width: 0.055,
        y: -0.25,
        depth: 0.5,
        z: 0.07,
        height: 0.86,
        material: "light",
      }),
    ),
  ),
  // Столешница: светлая плита и фасады под ней. Та самая высота, от которой
  // отмеряют розетки над кухонным фронтом.
  counter: modelParts(
    modelBox("top", { z: 0.88, height: 0.12, material: "light" }),
    modelBox("front", { y: -0.5, depth: 0.9, z: 0, height: 0.88 }),
  ),
  // Сантехника общим видом и унитаз каталога — **два описания с таска 254**:
  // детализацию заказчик просил у унитаза, а общий вид остался прежним телом в
  // слово. Доводы — у самих описаний выше. Раковина, душ и ванна в каталоге
  // заведены своими ключами, и у них свои тела.
  plumbing: MODEL_PLUMBING,
  toilet: MODEL_TOILET,
  // **У ванны видно чашу** (таск 254, требование G393). Слова заказчика: «у
  // ванны сделай углубление? а то сейчас будто там бетонный блок внутри лежит,
  // убери его».
  //
  // Блок — это и был корпус: одно тело от пола до борта во весь габарит, и
  // вода тонкой плашкой поверх него. Довод, которым он держался («чашу внутрь
  // корпуса не выгрызаем — тел всего два вида, и ванна читается бортом с
  // водой»), **устарел дважды**. Выгрызать и не надо: коробкой описывается не
  // только корпус, но и каждая его стенка, — а предел тел у вещи каталога с
  // G06 пятнадцать (`objectModelLimits`), и борта в них влезают с запасом.
  //
  // Поэтому чаша сложена тем, из чего ванна и сделана: **четыре борта рамкой**
  // (два по торцам, фартук с лица, борт к стене), дно внутри рамки и вода на
  // дне. Сверху видно рамку борта и воду, утопленную ниже кромки; с боку — ту
  // же ступень, потому что вещи чертежа просвечивают (таск 169). Сплошного
  // тела от борта до борта в ванне больше нет ни одного, и это главное, о чём
  // просил заказчик.
  //
  // Числа — ходовая ванна 1700 × 700 × 600 из каталога: борт 50 мм (0.07
  // глубины и 0.06 ширины — поперёк и вдоль доли считаются от разных сторон),
  // дно поднято на 150, как у ванны на каркасе, вода слоем 42 мм, и от её
  // поверхности до кромки остаётся 408 мм пустоты. Смеситель остался на своём
  // месте — через кромку у изголовья, как и стоял.
  bathtub: modelParts(
    modelBox("sideLeft", { x: -0.5, width: 0.03, y: -0.5, depth: 1, z: 0, height: 1 }),
    modelBox("sideRight", { x: 0.47, width: 0.03, y: -0.5, depth: 1, z: 0, height: 1 }),
    modelBox("apron", { x: -0.47, width: 0.94, y: -0.5, depth: 0.07, z: 0, height: 1 }),
    modelBox("back", { x: -0.47, width: 0.94, y: 0.43, depth: 0.07, z: 0, height: 1 }),
    modelBox("bottom", { x: -0.47, width: 0.94, y: -0.43, depth: 0.86, z: 0, height: 0.25 }),
    modelBox("water", { x: -0.45, width: 0.9, y: -0.41, depth: 0.82, z: 0.25, height: 0.07, material: "glass" }),
    modelBox("tap", { x: -0.46, width: 0.1, y: -0.07, depth: 0.14, z: 0.9, height: 0.1, material: "metal" }),
  ),
  // Шкаф-витрина (правка 2026-11-21): корпус досками, чтобы полки было видно,
  // четыре полки и три стеклянные дверцы с тёмными стойками между ними.
  glassCabinet: modelParts(
    modelBox("back", { y: 0.42, depth: 0.08, material: "dark" }),
    modelBox("sideLeft", { x: -0.5, width: 0.03, y: -0.44, depth: 0.86 }),
    modelBox("sideRight", { x: 0.47, width: 0.03, y: -0.44, depth: 0.86 }),
    modelBox("top", { y: -0.44, depth: 0.86, z: 0.96, height: 0.04 }),
    modelBox("bottom", { y: -0.44, depth: 0.86, z: 0, height: 0.05 }),
    modelBox("shelf1", { x: -0.47, width: 0.94, y: -0.36, depth: 0.78, z: 0.23, height: 0.015, material: "light" }),
    modelBox("shelf2", { x: -0.47, width: 0.94, y: -0.36, depth: 0.78, z: 0.41, height: 0.015, material: "light" }),
    modelBox("shelf3", { x: -0.47, width: 0.94, y: -0.36, depth: 0.78, z: 0.59, height: 0.015, material: "light" }),
    modelBox("shelf4", { x: -0.47, width: 0.94, y: -0.36, depth: 0.78, z: 0.77, height: 0.015, material: "light" }),
    modelBox("postLeft", { x: -0.175, width: 0.02, y: -0.5, depth: 0.06, z: 0.05, height: 0.91, material: "dark" }),
    modelBox("postRight", { x: 0.155, width: 0.02, y: -0.5, depth: 0.06, z: 0.05, height: 0.91, material: "dark" }),
    modelBox("glassLeft", { x: -0.47, width: 0.295, y: -0.49, depth: 0.03, z: 0.05, height: 0.91, material: "glass", clear: "glass" }),
    modelBox("glassMiddle", { x: -0.155, width: 0.31, y: -0.49, depth: 0.03, z: 0.05, height: 0.91, material: "glass", clear: "glass" }),
    modelBox("glassRight", { x: 0.175, width: 0.295, y: -0.49, depth: 0.03, z: 0.05, height: 0.91, material: "glass", clear: "glass" }),
  ),
  // Стол руководителя (правка 2026-11-21): столешница во весь габарит, слева
  // опора-доска до пола, справа тёмная тумба с двумя ящиками и зазором под
  // столешницей.
  officeDesk: modelParts(
    modelBox("top", { z: 0.93, height: 0.07 }),
    modelBox("leg", { x: -0.5, width: 0.035, z: 0, height: 0.93 }),
    modelBox("pedestal", { x: 0.2, width: 0.3, y: -0.46, depth: 0.92, z: 0, height: 0.86, material: "dark" }),
    modelBox("drawerHigh", { x: 0.21, width: 0.28, y: -0.5, depth: 0.05, z: 0.45, height: 0.38, material: "dark" }),
    modelBox("drawerLow", { x: 0.21, width: 0.28, y: -0.5, depth: 0.05, z: 0.04, height: 0.38, material: "dark" }),
    modelBox("screen", { x: -0.46, width: 0.66, y: 0.42, depth: 0.03, z: 0.3, height: 0.63 }),
  ),
  // Шкаф: корпус и фасад. Он же «шкаф» из брифа — вид и вещь каталога здесь
  // одно и то же.
  cabinet: modelParts(
    modelBox("door", { x: -0.46, width: 0.92, y: -0.48, depth: 0.13, z: 0.03, height: 0.94, material: "light", leaf: true }),
    modelBox("handle", { x: 0.34, width: 0.03, y: -0.5, depth: 0.15, z: 0.42, height: 0.16, material: "metal", handleOf: "door" }),
    modelBox("plinth", { x: -0.46, width: 0.92, y: -0.46, depth: 0.12, z: 0, height: 0.03, material: "dark" }),
    modelBox("case", { y: -0.35, depth: 0.85 }),
  ),
  // Два явных фасада: щель по центру различима и у закрытого шкафа.
  // Каждая створка остаётся одной при любом пользовательском габарите.
  cabinetDouble: modelParts(
    modelBox("doorLeft", { x: -0.46, width: 0.44, y: -0.5, depth: 0.15, z: 0.03, height: 0.94, material: "light", leaf: true, leafSingle: true }),
    modelBox("doorRight", { x: 0.02, width: 0.44, y: -0.5, depth: 0.15, z: 0.03, height: 0.94, material: "light", leaf: true, leafSingle: true }),
    modelBox("case", { y: -0.35, depth: 0.85 }),
  ),
  // ——— гардеробная, обувница и вешалка (правка 2026-10-27) ———
  //
  // Гардеробная система — открытая: стойка делит её на две секции, слева
  // штанга и одежда на плечиках под ней, справа полки, сверху общая полка во
  // всю ширину. Корпуса и фасада нет — этим она и отличается от шкафа.
  //
  // **Полок стало пять** (G06, слова заказчика: «подними лимит до 15»). До
  // этого полка была одна, и причина была честной, но обидной: предел в пять
  // тел был один на метки и на вещи, четыре тела уходили на стойку, штангу,
  // одежду и верхнюю полку, и пятое — на единственную полку. Гардеробная из
  // одной полки — это не гардеробная, и заказчик сказал об этом первым.
  // Теперь предел у вещи каталога свой (`objectModelLimits`), и секция полок
  // собрана тем, из чего она и состоит: пять полок через 0,16 габарита, то
  // есть примерно через 350 мм при высоте 2200.
  //
  // Слева под одеждой встала нижняя полка — под коробки и чемоданы, куда их и
  // кладут. Тел всего десять из пятнадцати: запас оставлен нарочно, потому что
  // кадр платит за каждую грань, а гардеробная уже читается.
  wardrobeOpen: modelParts(
    modelBox("shelfTop", { z: 0.86, height: 0.03, material: "light" }),
    modelBox("post", { x: -0.015, width: 0.03, z: 0, height: 0.86, material: "dark" }),
    modelBox("rod", { x: -0.48, width: 0.46, y: -0.02, depth: 0.04, z: 0.78, height: 0.02, material: "metal" }),
    modelBox("clothes", { x: -0.45, width: 0.4, y: -0.3, depth: 0.6, z: 0.38, height: 0.4, material: "body" }),
    modelBox("shelfLow", { x: -0.48, width: 0.46, z: 0.14, height: 0.03, material: "light" }),
    [0.14, 0.3, 0.46, 0.62, 0.78].map((z, index) =>
      modelBox("shelf" + (index + 1), { x: 0.015, width: 0.485, z, height: 0.03, material: "light" }),
    ),
  ),
  // Обувница: две боковины и три открытые полки — нижняя, средняя и верх.
  shoeRack: modelParts(
    modelBox("sideLeft", { x: -0.5, width: 0.04, z: 0, height: 1 }),
    modelBox("sideRight", { x: 0.46, width: 0.04, z: 0, height: 1 }),
    modelBox("shelfLow", { x: -0.46, width: 0.92, z: 0.08, height: 0.06, material: "light" }),
    modelBox("shelfMid", { x: -0.46, width: 0.92, z: 0.48, height: 0.06, material: "light" }),
    modelBox("top", { x: -0.46, width: 0.92, z: 0.92, height: 0.08 }),
  ),
  // Вешалка для курток: планка на стене, полка над ней и крючки. Крючков три
  // телами — четвёртое и пятое ушли на планку и полку.
  coatRack: modelParts(
    modelBox("board", { y: 0.38, depth: 0.12, z: 0.3, height: 0.4, material: "dark" }),
    modelBox("shelf", { z: 0.9, height: 0.1, material: "light" }),
    [-0.3, 0, 0.3].map((x, index) =>
      modelBox("hook" + (index + 1), { x: x - 0.025, width: 0.05, y: -0.1, depth: 0.48, z: 0.36, height: 0.06, material: "metal" }),
    ),
  ),

  // ——— тринадцать вещей из брифа ———
  //
  // Стол: плита и две опоры по краям. Четыре ножки стоили бы четырёх тел, а
  // читается стол по столешнице.
  table: modelParts(
    modelBox("top", { z: 0.88, height: 0.12, material: "light" }),
    modelBox("legFrontLeft", { x: -0.46, width: 0.08, y: -0.42, depth: 0.08, z: 0, height: 0.88 }),
    modelBox("legFrontRight", { x: 0.38, width: 0.08, y: -0.42, depth: 0.08, z: 0, height: 0.88 }),
    modelBox("legBackLeft", { x: -0.46, width: 0.08, y: 0.34, depth: 0.08, z: 0, height: 0.88 }),
    modelBox("legBackRight", { x: 0.38, width: 0.08, y: 0.34, depth: 0.08, z: 0, height: 0.88 }),
  ),
  // Кровать: каркас, матрас, спинка — «матрас плюс спинка» заказчика, плюс то,
  // на чём они лежат. Спинка сзади, в головах: перёд кровати — её ножной край,
  // и габарит 1600 × 2000 читается как ширина × длина.
  //
  // С 2026-11-21 — с покрывалом и двумя подушками (слово заказчика: «подушки на
  // кровать»): матрас чуть ниже, поверх него покрывало цветом вещи на две трети
  // длины и две светлые подушки у спинки.
  bed: modelParts(
    modelBox("frame", { z: 0, height: 0.5 }),
    modelBox("mattress", { x: -0.46, width: 0.92, y: -0.5, depth: 0.85, z: 0.5, height: 0.34, material: "light" }),
    modelBox("cover", { x: -0.47, width: 0.94, y: -0.5, depth: 0.56, z: 0.84, height: 0.03 }),
    modelBox("pillowLeft", { x: -0.4, width: 0.36, y: 0.12, depth: 0.2, z: 0.84, height: 0.14, material: "light" }),
    modelBox("pillowRight", { x: 0.04, width: 0.36, y: 0.12, depth: 0.2, z: 0.84, height: 0.14, material: "light" }),
    modelBox("headboard", { y: 0.35, depth: 0.15, material: "dark" }),
  ),
  // Скамья (правка 2026-11-21): сиденье и две опоры-доски.
  bench: modelParts(
    modelBox("seat", { z: 0.82, height: 0.18, material: "light" }),
    modelBox("legLeft", { x: -0.44, width: 0.08, y: -0.42, depth: 0.84, z: 0, height: 0.82 }),
    modelBox("legRight", { x: 0.36, width: 0.08, y: -0.42, depth: 0.84, z: 0, height: 0.82 }),
    modelBox("rail", { x: -0.36, width: 0.72, y: -0.04, depth: 0.08, z: 0.3, height: 0.08 }),
  ),
  // Велотренажёр (правка 2026-11-21): две поперечины опоры, рама, маховик
  // диском спереди, сиденье на стойке сзади, руль с консолью. Перёд (руль) —
  // у дальнего края габарита, как консоль у беговой дорожки.
  exerciseBike: modelParts(
    modelBox("footFront", { x: -0.5, width: 1, y: 0.34, depth: 0.08, z: 0, height: 0.05, material: "dark" }),
    modelBox("footBack", { x: -0.5, width: 1, y: -0.44, depth: 0.08, z: 0, height: 0.05, material: "dark" }),
    modelBox("beam", { x: -0.07, width: 0.14, y: -0.44, depth: 0.86, z: 0.05, height: 0.07 }),
    modelTube("wheel", { axis: "x", round: true, x: -0.1, width: 0.2, y: 0.02, depth: 0.4, z: 0.1, height: 0.36, material: "dark" }),
    modelBox("seatPost", { x: -0.05, width: 0.1, y: -0.28, depth: 0.08, z: 0.12, height: 0.52, material: "metal" }),
    modelBox("seat", { x: -0.2, width: 0.4, y: -0.38, depth: 0.26, z: 0.64, height: 0.05, material: "dark" }),
    modelBox("barPost", { x: -0.05, width: 0.1, y: 0.3, depth: 0.08, z: 0.12, height: 0.74, material: "metal" }),
    modelBox("bar", { x: -0.42, width: 0.84, y: 0.26, depth: 0.05, z: 0.84, height: 0.04, material: "metal" }),
    modelBox("console", { x: -0.16, width: 0.32, y: 0.3, depth: 0.05, z: 0.86, height: 0.14, material: "light" }),
    modelBox("pedals", { x: -0.34, width: 0.68, y: 0.18, depth: 0.08, z: 0.24, height: 0.03, material: "metal" }),
  ),
  // Бассейн: чаша и вода у края — «просто прямоугольником на полу» заказчика.
  // Куда уходит сам габарит, модель не решает: это каталог говорит, что
  // бассейн стоит в полу, и модель работает в долях того, что ей дали.
  pool: modelParts(
    modelBox("basin", { z: 0, height: 0.78 }),
    modelBox("water", { x: -0.44, width: 0.88, y: -0.44, depth: 0.88, z: 0.78, height: 0.12, material: "glass" }),
  ),
  washer: MODEL_LAUNDRY,
  dryerMachine: MODEL_LAUNDRY,
  // Тумба с раковиной (правка 2026-11-20): подвесной корпус с двумя ящиками,
  // толстая столешница, чаша в ней и смеситель. Корпус **висит** — под ним
  // пусто на пятую часть габарита (210 мм из 1070), а вещь при этом стоит «на
  // полу», как всё напольное в каталоге. Чаша — тёмная плашка поверх
  // столешницы: выгрызать её в теле нечем, а сверху она так и читается.
  vanity: modelParts(
    modelBox("case", { y: -0.42, depth: 0.92, z: 0.2, height: 0.46 }),
    modelBox("drawerHigh", { x: -0.47, width: 0.94, y: -0.5, depth: 0.1, z: 0.44, height: 0.2, material: "light" }),
    modelBox("drawerLow", { x: -0.47, width: 0.94, y: -0.5, depth: 0.1, z: 0.22, height: 0.2, material: "light" }),
    modelBox("top", { z: 0.66, height: 0.15, material: "light" }),
    modelBox("basin", { x: -0.3, width: 0.6, y: -0.34, depth: 0.6, z: 0.81, height: 0.01, material: "dark" }),
    modelBox("tap", { x: -0.03, width: 0.06, y: 0.3, depth: 0.12, z: 0.81, height: 0.19, material: "metal" }),
    modelBox("spout", { x: -0.03, width: 0.06, y: 0.02, depth: 0.28, z: 0.96, height: 0.04, material: "metal" }),
  ),
  // Малая раковина для туалета (правка 2026-11-20): узкая тумба с дверцей,
  // раковина плитой сверху, смеситель **слева** и излив от него к чаше.
  vanitySmall: modelParts(
    modelBox("plinth", { x: -0.44, width: 0.88, y: -0.3, depth: 0.76, z: 0, height: 0.04, material: "dark" }),
    modelBox("case", { x: -0.48, width: 0.96, y: -0.4, depth: 0.9, z: 0.04, height: 0.68 }),
    modelBox("door", { x: -0.48, width: 0.96, y: -0.5, depth: 0.1, z: 0.05, height: 0.6, material: "light" }),
    modelBox("top", { z: 0.72, height: 0.113, material: "light" }),
    modelBox("basin", { x: -0.16, width: 0.6, y: -0.38, depth: 0.7, z: 0.833, height: 0.005, material: "dark" }),
    modelBox("tap", { x: -0.42, width: 0.12, y: 0.12, depth: 0.24, z: 0.833, height: 0.167, material: "metal" }),
    modelBox("spout", { x: -0.32, width: 0.3, y: 0.18, depth: 0.12, z: 0.94, height: 0.035, material: "metal" }),
  ),
  // Подвесной унитаз с инсталляцией (правка 2026-11-20): чаша на стене,
  // сиденье с крышкой одним телом и клавиша смыва над ней. Бачка нет — он в
  // коробе. Три тела: кадр платит за каждую грань, а круглых здесь два.
  toiletWall: modelParts(
    modelCyl("bowl", { x: -0.45, width: 0.9, y: -0.5, depth: 1, z: 0.1, height: 0.26, material: "light" }),
    modelCyl("seat", { x: -0.47, width: 0.94, y: -0.5, depth: 1, z: 0.36, height: 0.05, material: "dark" }),
    modelBox("flush", { x: -0.34, width: 0.68, y: 0.46, depth: 0.04, z: 0.84, height: 0.14, material: "metal" }),
  ),
  // Раковина: чаша, пьедестал и смеситель.
  sink: modelParts(
    // Чаша невысокая (правка 2026-11-20): прежняя, почти в полгабарита, читалась бочкой.
    modelCyl("bowl", { x: -0.46, width: 0.92, y: -0.48, depth: 0.84, z: 0.72, height: 0.16, material: "light" }),
    modelCyl("basin", { x: -0.34, width: 0.68, y: -0.4, depth: 0.62, z: 0.88, height: 0.006, material: "dark" }),
    modelBox("pedestal", { x: -0.14, width: 0.28, y: -0.1, depth: 0.36, z: 0, height: 0.72 }),
    modelBox("tap", { x: -0.05, width: 0.1, y: 0.34, depth: 0.1, z: 0.88, height: 0.12, material: "metal" }),
    modelBox("spout", { x: -0.035, width: 0.07, y: 0.1, depth: 0.26, z: 0.97, height: 0.03, material: "metal" }),
  ),
  // Полотенцесушитель уехал к меткам (таск 186, G279): тело то же, лежит оно
  // теперь в `objectModels/things.js`.
  // Душ — **душевая стойка**, а не кабина (правка 2026-12-05, слова
  // заказчика: «Душ — должна быть просто душевая стойка… А тут оставь просто
  // стойку душевую»). Стойка подробная, как кабина: труба от пола, верхнее
  // коромысло, лейка, смеситель с рычагом, держатель и ручная лейка, нижний
  // излив. Кабины — стекла, стенок и штанги — здесь нет; она отдельная вещь
  // `showerCabin`.
  shower: modelParts(
    modelBox("riser", { x: -0.05, width: 0.1, y: 0.38, depth: 0.1, z: 0, height: 0.94, material: "metal" }),
    modelBox("arm", { x: -0.03, width: 0.06, y: 0.0, depth: 0.4, z: 0.9, height: 0.04, material: "metal" }),
    modelBox("head", { x: -0.2, width: 0.4, y: -0.24, depth: 0.4, z: 0.86, height: 0.05, material: "light" }),
    modelBox("mixer", { x: -0.24, width: 0.48, y: 0.32, depth: 0.1, z: 0.45, height: 0.06, material: "metal" }),
    modelBox("lever", { x: -0.3, width: 0.12, y: 0.32, depth: 0.06, z: 0.46, height: 0.03, material: "metal" }),
    modelBox("holder", { x: -0.03, width: 0.06, y: 0.3, depth: 0.12, z: 0.68, height: 0.05, material: "metal" }),
    modelBox("handShower", { x: -0.06, width: 0.12, y: 0.2, depth: 0.12, z: 0.6, height: 0.16, material: "light" }),
    modelBox("spout", { x: -0.04, width: 0.08, y: 0.22, depth: 0.2, z: 0.28, height: 0.04, material: "metal" }),
  ),
  // Душевая кабина — **та же стеклянная модель**, что была у «Душа»: задняя и
  // правая стенки плотные (к ним примыкают стены санузла), левая и передняя —
  // стекло, сверху штанга, на задней стенке смеситель, на переднем стекле
  // ручка. Поддона нет — слово заказчика таска 177 остаётся в силе. Слова
  // заказчика правки 2026-12-05: «Ну оставь эту модель только и назови её
  // душевой кабиной».
  showerCabin: modelParts(
    modelBox("back", { x: -0.5, width: 1, y: 0.44, depth: 0.06, z: 0, height: 0.93, material: "light" }),
    modelBox("side", { x: 0.44, width: 0.06, y: -0.5, depth: 0.94, z: 0, height: 0.93, material: "light" }),
    modelBox("glassLeft", { x: -0.5, width: 0.04, y: -0.5, depth: 0.88, z: 0.01, height: 0.92, material: "glass", clear: "glass" }),
    modelBox("glassFront", { x: -0.42, width: 0.8, y: -0.48, depth: 0.03, z: 0.01, height: 0.92, material: "glass", clear: "glass" }),
    modelBox("rail", { x: -0.5, width: 1, y: -0.5, depth: 0.94, z: 0.94, height: 0.03, material: "metal" }),
    modelBox("mixer", { x: -0.32, width: 0.64, y: 0.38, depth: 0.08, z: 0.45, height: 0.05, material: "metal" }),
    modelBox("riser", { x: -0.05, width: 0.1, y: 0.38, depth: 0.1, z: 0.5, height: 0.42, material: "metal" }),
    modelBox("head", { x: -0.2, width: 0.4, y: 0.1, depth: 0.3, z: 0.89, height: 0.04, material: "light" }),
    modelBox("handle", { x: 0.28, width: 0.03, y: -0.5, depth: 0.07, z: 0.44, height: 0.16, material: "metal" }),
  ),
  // Тумба: корпус и два ящика. Двумя ящиками и отличается от шкафа с его одним
  // фасадом — на кадре это видно сразу.
  dresser: modelParts(
    modelBox("drawerHigh", { x: -0.44, width: 0.88, y: -0.5, depth: 0.16, z: 0.52, height: 0.42, material: "light" }),
    modelBox("drawerLow", { x: -0.44, width: 0.88, y: -0.5, depth: 0.16, z: 0.06, height: 0.42, material: "light" }),
    modelBox("case", { y: -0.34, depth: 0.84 }),
  ),
  // Картина: полотно и рама за ним — «плита на стене», как и разрешено.
  //
  // **На полотне — геометрия** (таск 255, G400: «на картине тоже
  // (геометрическую картину какую-нибуд)»). Фигуры рисует объём гранями на лице
  // полотна (`volume/art.js`), тел от этого не прибавилось. Светиться полотно
  // не может, и картинка на нём видна всегда — её освещает комната, как всякую
  // краску.
  // Декоративное панно (правка 2026-11-21): плита в тонкой раме и рельеф —
  // три светлые накладки разной величины. Цветных фигур, как у картины, нет.
  wallPanel: modelParts(
    modelBox("frame", { y: 0, depth: 0.5 }),
    modelBox("field", { x: -0.47, width: 0.94, y: -0.3, depth: 0.3, z: 0.015, height: 0.97, material: "light" }),
    modelBox("reliefLow", { x: -0.34, width: 0.3, y: -0.5, depth: 0.2, z: 0.08, height: 0.5, material: "light" }),
    modelBox("reliefHigh", { x: 0.02, width: 0.34, y: -0.5, depth: 0.2, z: 0.36, height: 0.56, material: "light" }),
    modelBox("reliefSmall", { x: -0.18, width: 0.16, y: -0.44, depth: 0.14, z: 0.66, height: 0.22, material: "light" }),
  ),
  // Реечная панель (правка 2026-11-21): тёмная подложка и восемь реек цветом вещи.
  slatPanel: modelParts(
    modelBox("backing", { y: 0.1, depth: 0.4, material: "dark" }),
    modelBox("slat0", { x: -0.480, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat1", { x: -0.353, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat2", { x: -0.226, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat3", { x: -0.099, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat4", { x: 0.028, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat5", { x: 0.155, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat6", { x: 0.282, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
    modelBox("slat7", { x: 0.409, width: 0.07, y: -0.5, depth: 0.6, z: 0, height: 1 }),
  ),
  picture: modelParts(
    modelBox("canvas", { x: -0.42, width: 0.84, y: -0.5, depth: 0.5, z: 0.08, height: 0.84, material: "light", art: "geometry" }),
    modelBox("frame", { y: 0, depth: 0.5 }),
  ),
  // Плита: тёмная варочная поверхность с четырьмя конфорками, панель
  // управления, ручка духовки и стекло дверцы (правка 2026-12-05: прежде была
  // глухая коробка, и по виду её нельзя было отличить от тумбы). Доли от
  // габарита 600 × 600 × 900: конфорки на 0.93 (837 мм), ручка духовки на
  // 0.72 (648 мм), панель на 0.74–0.84.
  stove: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8, z: 0, height: 0.9 }),
    modelBox("oven", { x: -0.4, width: 0.8, y: -0.48, depth: 0.18, z: 0.1, height: 0.62, material: "glass" }),
    modelBox("handle", { x: -0.36, width: 0.72, y: -0.5, depth: 0.06, z: 0.7, height: 0.035, material: "metal" }),
    modelBox("panel", { x: -0.4, width: 0.8, y: -0.48, depth: 0.18, z: 0.74, height: 0.1, material: "dark" }),
    modelBox("hob", { z: 0.9, height: 0.03, material: "dark" }),
    modelCyl("burner1", { x: -0.4, width: 0.3, y: -0.4, depth: 0.3, z: 0.932, height: 0.018, material: "metal" }),
    modelCyl("burner2", { x: 0.1, width: 0.3, y: -0.4, depth: 0.3, z: 0.932, height: 0.018, material: "metal" }),
    modelCyl("burner3", { x: -0.4, width: 0.3, y: 0.1, depth: 0.3, z: 0.932, height: 0.018, material: "metal" }),
    modelCyl("burner4", { x: 0.1, width: 0.3, y: 0.1, depth: 0.3, z: 0.932, height: 0.018, material: "metal" }),
  ),
  // Посудомойка: фасад во всю высоту, ручка и панель кнопок над ним. Люка у
  // неё нет — этим и отличается от стиральной машины. Ручка и полоса кнопок
  // добавлены правкой 2026-12-05: прежде фасад был гладким, и машина читалась
  // шкафчиком.
  dishwasher: modelParts(
    modelBox("front", { x: -0.46, width: 0.92, y: -0.46, depth: 0.16, z: 0, height: 0.86, material: "light" }),
    modelBox("panel", { x: -0.46, width: 0.92, y: -0.46, depth: 0.16, z: 0.86, height: 0.14, material: "dark" }),
    modelBox("handle", { x: -0.3, width: 0.6, y: -0.5, depth: 0.06, z: 0.8, height: 0.03, material: "metal" }),
    modelBox("buttons", { x: -0.4, width: 0.34, y: -0.5, depth: 0.06, z: 0.9, height: 0.05, material: "metal" }),
    modelBox("case", { y: -0.3, depth: 0.8 }),
  ),
  // ——— мягкая мебель и столы таска 177 (G262) ———
  //
  // Диван: спинка во всю высоту сзади, сиденье перед ней и два подлокотника по
  // краям. Перёд у вещи — её лицо (`y: -0.5`), поэтому спинка уходит назад, в
  // стену, а садятся с лица: то же, что у кровати с её спинкой в головах.
  sofa: modelParts(
    modelBox("back", { y: 0.2, depth: 0.3, z: 0.08, height: 0.92 }),
    modelBox("seat", { x: -0.46, width: 0.92, y: -0.42, depth: 0.62, z: 0.08, height: 0.42, material: "light" }),
    modelBox("armLeft", { x: -0.5, width: 0.12, y: -0.5, depth: 0.7, z: 0.08, height: 0.54 }),
    modelBox("armRight", { x: 0.38, width: 0.12, y: -0.5, depth: 0.7, z: 0.08, height: 0.54 }),
    modelBox("legFrontLeft", { x: -0.46, width: 0.06, y: -0.46, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legFrontRight", { x: 0.4, width: 0.06, y: -0.46, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legBackLeft", { x: -0.46, width: 0.06, y: 0.4, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legBackRight", { x: 0.4, width: 0.06, y: 0.4, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
  ),
  // Кресло — тот же разбор, но на одно место, и доли у него **свои**: сиденье
  // уже, подлокотники толще, спинка ниже по доле. Повтори я доли дивана —
  // отпечатки силуэтов совпали бы, и две разные вещи стали бы одной.
  armchair: modelParts(
    modelBox("back", { y: 0.16, depth: 0.34, z: 0.08, height: 0.92 }),
    modelBox("seat", { x: -0.34, width: 0.68, y: -0.4, depth: 0.56, z: 0.08, height: 0.38, material: "light" }),
    modelBox("armLeft", { x: -0.5, width: 0.2, y: -0.46, depth: 0.62, z: 0.08, height: 0.5 }),
    modelBox("armRight", { x: 0.3, width: 0.2, y: -0.46, depth: 0.62, z: 0.08, height: 0.5 }),
    modelBox("legFrontLeft", { x: -0.46, width: 0.06, y: -0.44, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legFrontRight", { x: 0.4, width: 0.06, y: -0.44, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legBackLeft", { x: -0.46, width: 0.06, y: 0.38, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
    modelBox("legBackRight", { x: 0.4, width: 0.06, y: 0.38, depth: 0.06, z: 0, height: 0.08, material: "dark" }),
  ),
  // Журнальный стол: светлая столешница, полка под ней и две опоры. Полкой он
  // и отличается от обеденного — у того под столешницей пусто.
  coffeeTable: modelParts(
    modelBox("top", { z: 0.78, height: 0.22, material: "light" }),
    modelBox("shelf", { x: -0.36, width: 0.72, y: -0.36, depth: 0.72, z: 0.2, height: 0.1, material: "light" }),
    modelBox("legFrontLeft", { x: -0.44, width: 0.08, y: -0.44, depth: 0.08, z: 0, height: 0.78 }),
    modelBox("legFrontRight", { x: 0.36, width: 0.08, y: -0.44, depth: 0.08, z: 0, height: 0.78 }),
    modelBox("legBackLeft", { x: -0.44, width: 0.08, y: 0.36, depth: 0.08, z: 0, height: 0.78 }),
    modelBox("legBackRight", { x: 0.36, width: 0.08, y: 0.36, depth: 0.08, z: 0, height: 0.78 }),
  ),
  // Компьютерный стол с креслом — **одна модель на одну вещь**: столешница с
  // монитором у задней кромки и кресло перед ней. Высота габарита здесь по
  // спинке кресла (1200), поэтому столешница сидит на доле 0.62 — это те самые
  // 750 мм, от которых отмеряют розетки рабочего места.
  //
  // **Монитор включается, и у него та же рамка, что у телевизора** (таск 255,
  // G394). Слова заказчика: «В Объекте Компьютерный стол с креслом тоже есть
  // монитор на столе, вот он не включается» и «ну и монитору тоже рамки нужны».
  // Признак `lit` значит «может светиться», а горит монитор, когда включено
  // **устройство вещи** (стол, сделанный устройством: `objectDeviceMake`) —
  // стол без устройства стоит тёмным, как стоял. Рамка — само тело вокруг
  // стекла, мера у неё одна с телевизором и живёт в объёме
  // (`VOLUME_ART_FRAME_MM`); на работающем экране — пара окон рабочего стола
  // (`art: "desktop"`). Рамка и экран остались те же; подставка появилась
  // позже — в перерисовке 2026-12-04 ниже.
  // **Стол перерисован 2026-12-04** (слова заказчика: «Сделай компьютерный стол
  // с креслом понятнее и деталихированнее. Кресло должно быть компьютерное
  // полноценное, на столе системный блок и монитор побольше и не такой толстый
  // и на ножке»). Прежних тел было четыре: столешница, доска монитора без
  // подставки, сиденье и спинка. Кресло без ножки-стойки и без подлокотников
  // читалось табуреткой со спинкой, а монитор — телевизором, приклеенным к
  // столу: у него не было ни подставки, ни системного блока.
  //
  // Стало двенадцать тел, и каждое отвечает на вопрос «что это за предмет»:
  //
  //   `top`, `legLeft`, `legRight` — стол, а не полка: две боковины до пола;
  //   `tower` — системный блок на столе, тёмным ящиком у левой кромки;
  //   `screen` — монитор **больше и тоньше** прежнего: 728 × 384 мм при
  //     толщине 35 мм против 672 × 396 при 112 мм, и теперь он на подставке;
  //   `stand` — ножка монитора от столешницы до низа экрана;
  //   `chairSeat`, `chairBack` — сиденье и высокая спинка кресла до верха
  //     габарита; `armLeft`, `armRight` — подлокотники;
  //   `lift`, `base` — стойка на круглой опоре: по ней кресло и узнаётся
  //     офисным, а не кухонным.
  //
  // Тел ровно двенадцать, потому что предел вещи — пятнадцать, а цена модели
  // считается гранями и средней по каталогу (`test/volumeModels.test.js`):
  // одиннадцать коробок и одна круглая опора стоят 76 граней, и это тот запас,
  // который в средней ещё есть. Подголовник и клавиатура в него уже не влезли.
  deskSet: modelParts(
    modelBox("top", { x: -0.48, width: 0.96, y: 0.05, depth: 0.45, z: 0.56, height: 0.06, material: "light" }),
    modelBox("legLeft", { x: -0.48, width: 0.04, y: 0.08, depth: 0.4, z: 0, height: 0.56, material: "dark" }),
    modelBox("legRight", { x: 0.44, width: 0.04, y: 0.08, depth: 0.4, z: 0, height: 0.56, material: "dark" }),
    modelBox("tower", { x: -0.44, width: 0.14, y: 0.14, depth: 0.34, z: 0.62, height: 0.32, material: "dark" }),
    modelBox("screen", { x: -0.26, width: 0.52, y: 0.3, depth: 0.025, z: 0.68, height: 0.32, material: "dark", lit: true, art: "desktop" }),
    modelBox("stand", { x: -0.05, width: 0.1, y: 0.28, depth: 0.06, z: 0.62, height: 0.06, material: "metal" }),
    modelBox("chairSeat", { x: -0.2, width: 0.4, y: -0.42, depth: 0.4, z: 0.35, height: 0.06, material: "light" }),
    modelBox("chairBack", { x: -0.18, width: 0.36, y: -0.47, depth: 0.06, z: 0.4, height: 0.6, material: "light" }),
    modelBox("armLeft", { x: -0.29, width: 0.08, y: -0.36, depth: 0.3, z: 0.41, height: 0.12, material: "dark" }),
    modelBox("armRight", { x: 0.21, width: 0.08, y: -0.36, depth: 0.3, z: 0.41, height: 0.12, material: "dark" }),
    modelBox("lift", { x: -0.03, width: 0.06, y: -0.25, depth: 0.06, z: 0.06, height: 0.29, material: "metal" }),
    modelCyl("base", { x: -0.24, width: 0.48, y: -0.46, depth: 0.48, z: 0, height: 0.06, material: "dark" }),
  ),
  // Табуретка: круглое сиденье на одной ноге. Четыре ножки стоили бы четырёх
  // тел, а узнают табуретку по сиденью — как стол по столешнице.
  stool: modelParts(
    modelCyl("seat", { z: 0.8, height: 0.2, material: "light" }),
    modelCyl("leg", { x: -0.16, width: 0.32, y: -0.16, depth: 0.32, z: 0, height: 0.8 }),
  ),
  // Стул (правка 2026-11-21): сиденье, спинка у задней кромки и четыре ножки.
  // Ножки здесь отдельными телами нарочно — у табуретки их заменила одна нога,
  // а стул без просвета под сиденьем читается тумбой. Сиденье и спинка светлые
  // (обивка, «Цвет 2»), ножки тёмные. Доли от габарита 450 × 500 × 850:
  // сиденье на 0.48…0.54 — это 410…460 мм, спинка до верха.
  chair: modelParts(
    modelBox("seat", { x: -0.46, width: 0.92, y: -0.5, depth: 0.86, z: 0.48, height: 0.07, material: "light" }),
    modelBox("back", { x: -0.46, width: 0.92, y: 0.36, depth: 0.12, z: 0.55, height: 0.45, material: "light" }),
    modelBox("legFrontLeft", { x: -0.44, width: 0.09, y: -0.46, depth: 0.08, z: 0, height: 0.48, material: "dark" }),
    modelBox("legFrontRight", { x: 0.35, width: 0.09, y: -0.46, depth: 0.08, z: 0, height: 0.48, material: "dark" }),
    modelBox("legBackLeft", { x: -0.44, width: 0.09, y: 0.38, depth: 0.08, z: 0, height: 0.55, material: "dark" }),
    modelBox("legBackRight", { x: 0.35, width: 0.09, y: 0.38, depth: 0.08, z: 0, height: 0.55, material: "dark" }),
  ),
  // Бильярдный стол (правка 2026-11-21): массив царги, сукно в бортах и четыре
  // ноги. Сукно — светлое тело («Цвет 2»): зелёным его делает человек, а без
  // краски оно светлее корпуса, как столешница. Борта выше сукна на 0.04
  // габарита (34 мм при 850) — по ним стол и узнают сверху и сбоку. Десять
  // тел, шестьдесят граней.
  billiardTable: modelParts(
    modelBox("apron", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.72, height: 0.2 }),
    modelBox("cloth", { x: -0.46, width: 0.92, y: -0.42, depth: 0.84, z: 0.92, height: 0.04, material: "light" }),
    modelBox("railFront", { x: -0.5, width: 1, y: -0.5, depth: 0.08, z: 0.92, height: 0.08 }),
    modelBox("railBack", { x: -0.5, width: 1, y: 0.42, depth: 0.08, z: 0.92, height: 0.08 }),
    modelBox("railLeft", { x: -0.5, width: 0.04, y: -0.42, depth: 0.84, z: 0.92, height: 0.08 }),
    modelBox("railRight", { x: 0.46, width: 0.04, y: -0.42, depth: 0.84, z: 0.92, height: 0.08 }),
    modelBox("legFrontLeft", { x: -0.46, width: 0.06, y: -0.42, depth: 0.12, z: 0, height: 0.72, material: "dark" }),
    modelBox("legFrontRight", { x: 0.4, width: 0.06, y: -0.42, depth: 0.12, z: 0, height: 0.72, material: "dark" }),
    modelBox("legBackLeft", { x: -0.46, width: 0.06, y: 0.3, depth: 0.12, z: 0, height: 0.72, material: "dark" }),
    modelBox("legBackRight", { x: 0.4, width: 0.06, y: 0.3, depth: 0.12, z: 0, height: 0.72, material: "dark" }),
  ),
  // Телевизор уехал к меткам (таск 186, G279): тело то же, лежит оно теперь в
  // `objectModels/things.js`.

  // Холодильник: две дверцы со швом между ними — по шву его и узнают. Ручки и
  // экран добавлены правкой 2026-12-05: гладкие дверцы читались шкафом.
  fridge: modelParts(
    modelBox("doorHigh", { x: -0.46, width: 0.92, y: -0.46, depth: 0.16, z: 0.36, height: 0.62, material: "light" }),
    modelBox("doorLow", { x: -0.46, width: 0.92, y: -0.46, depth: 0.16, z: 0.02, height: 0.31, material: "light" }),
    modelBox("handleHigh", { x: 0.3, width: 0.035, y: -0.5, depth: 0.08, z: 0.44, height: 0.3, material: "metal" }),
    modelBox("handleLow", { x: 0.3, width: 0.035, y: -0.5, depth: 0.08, z: 0.06, height: 0.2, material: "metal" }),
    modelBox("display", { x: -0.22, width: 0.44, y: -0.5, depth: 0.06, z: 0.86, height: 0.08, material: "dark" }),
    modelBox("case", { y: -0.32, depth: 0.82 }),
  ),

  // ——— четыре вещи таска 204 (G308) ———
  //
  // Беговая дорожка: низкая дека с тёмным полотном, стойка у задней кромки и
  // консоль на ней. Поручни не заведены нарочно — два тела ради двух трубок, а
  // дорожка читается силуэтом «низкая плита плюс стойка с консолью», и ни одна
  // вещь каталога на него не похожа. Консоль сзади, потому что перёд вещи — тот
  // конец, с которого на неё заходят.
  //
  // Доли считаны от габарита 850 × 1900 × 1400: дека до 0.16 — это 224 мм (у
  // домашних дорожек рама 180–250), консоль от 0.78 — 1090 мм, то есть под
  // руку бегущему.
  //
  // **Перерисована 2026-11-20** (слово заказчика: «модель беговой дорожки
  // сделай внятнее»): прежние четыре коробки читались тумбой со спинкой. Теперь
  // низкая рама с тёмным полотном и светлыми бортами, кожух мотора спереди,
  // две стойки, консоль с экраном и поручни назад от стоек.
  treadmill: modelParts(
    modelBox("deck", { x: -0.44, width: 0.88, y: -0.5, depth: 0.8, z: 0.02, height: 0.09 }),
    modelBox("belt", { x: -0.3, width: 0.6, y: -0.48, depth: 0.76, z: 0.11, height: 0.012, material: "dark" }),
    modelBox("sideLeft", { x: -0.44, width: 0.13, y: -0.5, depth: 0.78, z: 0.11, height: 0.018, material: "light" }),
    modelBox("sideRight", { x: 0.31, width: 0.13, y: -0.5, depth: 0.78, z: 0.11, height: 0.018, material: "light" }),
    modelBox("hood", { x: -0.42, width: 0.84, y: 0.28, depth: 0.2, z: 0.02, height: 0.17, material: "dark" }),
    modelBox("postLeft", { x: -0.42, width: 0.08, y: 0.36, depth: 0.05, z: 0.19, height: 0.63, material: "metal" }),
    modelBox("postRight", { x: 0.34, width: 0.08, y: 0.36, depth: 0.05, z: 0.19, height: 0.63, material: "metal" }),
    modelBox("console", { x: -0.44, width: 0.88, y: 0.3, depth: 0.14, z: 0.82, height: 0.18 }),
    modelBox("screen", { x: -0.22, width: 0.44, y: 0.29, depth: 0.012, z: 0.86, height: 0.1, material: "dark" }),
    modelBox("railLeft", { x: -0.42, width: 0.07, y: 0.06, depth: 0.3, z: 0.76, height: 0.035, material: "metal" }),
    modelBox("railRight", { x: 0.35, width: 0.07, y: 0.06, depth: 0.3, z: 0.76, height: 0.035, material: "metal" }),
  ),
  // Экран проектора: кассета у верха габарита, светлое полотно вниз от неё и
  // тёмный утяжелитель по нижней кромке. Габарит описывает **развёрнутый**
  // экран (см. каталог), поэтому полотно и занимает почти всю высоту.
  //
  // **Полотно, а не стекло:** ни `clear`, ни материала `glass` здесь нет. Экран
  // — белая ткань, сквозь которую ничего не видно, и просвети я его — вещь
  // стала бы вторым окном на стене. Светлый материал как у фасада шкафа: это
  // ровно та белизна, которой экран и выглядит.
  projectorScreen: modelParts(
    modelBox("case", { z: 0.9, height: 0.1 }),
    modelBox("canvas", { x: -0.47, width: 0.94, y: -0.5, depth: 0.1, z: 0.03, height: 0.87, material: "light" }),
    modelBox("bar", { x: -0.47, width: 0.94, y: -0.5, depth: 0.2, z: 0, height: 0.03, material: "dark" }),
  ),
  // Выход с лестницы: последняя ступень у задней кромки, площадка перед ней и
  // два борта проёма по краям.
  //
  // Лестница поднимается от лица вещи к заднику (`stairs` выше: самая высокая
  // ступень при `y: 0.3`), значит выходят **на заднике**, и ступень стоит там
  // же. Площадка ниже ступени — с неё сходят на этаж.
  //
  // Весь габарит в высоту — 200 мм (см. каталог), поэтому и ступень, и борта
  // низкие: это пол верхнего этажа, а не тумба. Ограждения проёма здесь нет —
  // стойка выше габарита вылезла бы из вещи, а габарит человека (G68).
  stairsExit: modelParts(
    modelBox("step", { y: 0.25, depth: 0.25, z: 0, height: 1 }),
    modelBox("landing", { x: -0.42, width: 0.84, y: -0.5, depth: 0.75, z: 0, height: 0.5, material: "light" }),
    modelBox("edgeLeft", { x: -0.5, width: 0.08, y: -0.5, depth: 0.75, z: 0, height: 1, material: "dark" }),
    modelBox("edgeRight", { x: 0.42, width: 0.08, y: -0.5, depth: 0.75, z: 0, height: 1, material: "dark" }),
  ),

  // ——— три марша таска 216 (G322) ———
  //
  // Г-образный, П-образный и спиральный — той же сборкой по габариту, что
  // прямой (`objectModels/stairs.js`): плоские ступени, площадка — ступень.
  stairsL: modelStair("stairsL", 2700, 2700),
  stairsU: modelStair("stairsU", 2300, 2700),
  stairsSpiral: modelStair("stairsSpiral", 1600, 1600),

  // ——— лифт и ворота (таск 224, G336) ———
  //
  // Лифт: две стенки шахты, кабина между ними и дверь на лице.
  //
  // **Шахта не сплошной коробкой нарочно.** Коробка во весь габарит и во всю
  // высоту помещения — это колонна, буква в букву: один и тот же силуэт с трёх
  // сторон (это и поймал тест различимости). Две стенки с проёмом между ними
  // читаются шахтой, а кабина с дверью говорят, что в ней ездят.
  //
  // Дверь стоит **на лице габарита**, а кабина отодвинута вглубь: плоскости не
  // совпадают, и порядок тел в кадре ничего не решает — та же оговорка, что у
  // рамы со стеклом в двери (таск 180).
  lift: modelParts(
    modelBox("wallLeft", { x: -0.5, width: 0.08, z: 0, height: 1 }),
    modelBox("wallRight", { x: 0.42, width: 0.08, z: 0, height: 1 }),
    modelBox("cabin", { x: -0.36, width: 0.72, y: -0.3, depth: 0.66, z: 0.05, height: 0.7, material: "light" }),
    modelBox("door", { x: -0.3, width: 0.6, y: -0.5, depth: 0.08, z: 0, height: 0.8, material: "metal" }),
  ),
  // Ворота с калиткой: столбы, полотно створки и полотно калитки. Калитка
  // уже и ниже — ровно этим ворота и отличаются от забора, у которого полотно
  // одно на весь габарит.
  gate: modelParts(
    modelBox("postLeft", { x: -0.5, width: 0.05, z: 0, height: 1, material: "dark" }),
    modelBox("postMid", { x: 0.2, width: 0.05, z: 0, height: 1, material: "dark" }),
    modelBox("postRight", { x: 0.45, width: 0.05, z: 0, height: 1, material: "dark" }),
    modelBox("leaf", { x: -0.45, width: 0.65, y: -0.3, depth: 0.6, z: 0.04, height: 0.9 }),
    modelBox("wicket", { x: 0.25, width: 0.2, y: -0.3, depth: 0.6, z: 0.04, height: 0.84, material: "light" }),
  ),

  // ——— электрика и инженерия таска 224 (G336) ———
  //
  // Наружный блок кондиционера: корпус, решётка вентилятора лежачим цилиндром
  // на лице и кронштейн у стены. Лежачий цилиндр здесь обязателен — круг
  // вентилятора и есть то, по чему блок узнают.
  acOutdoor: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8 }),
    modelTube("fan", { axis: "y", x: -0.3, width: 0.6, y: -0.5, depth: 0.12, z: 0.12, height: 0.76, material: "metal" }),
    modelBox("bracket", { x: -0.4, width: 0.8, y: 0.4, depth: 0.1, z: 0.1, height: 0.1, material: "dark" }),
  ),
  // Насосная группа: бак гидроаккумулятора цилиндром, насос рядом и рама под
  // ними. Бак светлый и выше всех — он и есть силуэт этой вещи.
  pumpUnit: modelParts(
    modelCyl("tank", { x: -0.5, width: 0.56, y: -0.4, depth: 0.8, z: 0.1, height: 0.9, material: "light" }),
    modelBox("pump", { x: 0.1, width: 0.36, y: -0.3, depth: 0.6, z: 0.1, height: 0.4, material: "metal" }),
    modelBox("frame", { z: 0, height: 0.1, material: "dark" }),
  ),
  // Генератор: кожух, решётка забора воздуха сбоку и выхлопная труба сверху.
  generator: modelParts(
    modelBox("case", { z: 0, height: 0.9 }),
    modelBox("grille", { x: -0.46, width: 0.3, y: -0.5, depth: 0.08, z: 0.2, height: 0.5, material: "light" }),
    modelBox("exhaust", { x: 0.26, width: 0.1, y: 0.1, depth: 0.1, z: 0.9, height: 0.1, material: "metal" }),
  ),
  // ИБП: шкаф, светлая панель вверху и тёмные батареи внизу — по ним он и
  // отличается от слаботочного шкафа с его полками.
  ups: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8 }),
    modelBox("panel", { x: -0.42, width: 0.84, y: -0.5, depth: 0.24, z: 0.74, height: 0.2, material: "light" }),
    modelBox("batteries", { x: -0.42, width: 0.84, y: -0.5, depth: 0.24, z: 0.06, height: 0.6, material: "dark" }),
  ),
  // Зарядная станция: бокс, светлое окно разъёма и кабель на держателе сбоку.
  evCharger: modelParts(
    modelBox("case", { y: -0.2, depth: 0.7 }),
    modelBox("face", { x: -0.36, width: 0.72, y: -0.5, depth: 0.3, z: 0.3, height: 0.5, material: "light" }),
    modelBox("cable", { x: 0.3, width: 0.16, y: -0.5, depth: 0.3, z: 0, height: 0.3, material: "dark" }),
  ),

  // ——— перила и забор (таск 216, G322) ———
  //
  // В каталоге обе вещи — **полосы**, а полосу объём рисует призмой по
  // габариту, не моделью: у ломаной нет ни лица, ни верха
  // (`volumeObjectFrame`). Модель тут не лишняя — перила сплошь и рядом ставят
  // одним прямоугольным куском: вдоль проёма, поперёк галереи, — вот там она и
  // работает.
  //
  // **Стекло перил просвечивает по-настоящему** (`clear: "glass"`): плотность
  // с этим именем в сборке уже есть — четверть своего цвета, та же, что у
  // стекла двери (таск 180). Своей не завожу: имя одно и число у него одно.
  // Стойки и поручень остаются плотными, как труба карниза у штор: прозрачно
  // полотно, а не вся вещь.
  railing: modelParts(
    modelBox("postLeft", { x: -0.5, width: 0.06, z: 0, height: 1, material: "metal" }),
    modelBox("postRight", { x: 0.44, width: 0.06, z: 0, height: 1, material: "metal" }),
    modelBox("rail", { z: 0.92, height: 0.08, material: "metal" }),
    modelBox("glass", { x: -0.46, width: 0.92, y: -0.4, depth: 0.8, z: 0.06, height: 0.86, material: "glass", clear: "glass" }),
  ),
  // Забор: полотно между столбами и планка поверху. Столбы темнее и толще
  // перильных, полотно плотное — сквозь забор не смотрят, в этом он и смысл.
  fence: modelParts(
    modelBox("postLeft", { x: -0.5, width: 0.08, z: 0, height: 1, material: "dark" }),
    modelBox("postRight", { x: 0.42, width: 0.08, z: 0, height: 1, material: "dark" }),
    modelBox("panel", { x: -0.5, width: 1, y: -0.35, depth: 0.7, z: 0.05, height: 0.9 }),
    modelBox("cap", { x: -0.5, width: 1, y: -0.35, depth: 0.7, z: 0.95, height: 0.05, material: "light" }),
  ),

  // ——— инженерия таска 216 (G325) ———
  //
  // Пять вещей, к которым интегратор тянет линии. Все собраны по одному
  // правилу: корпус плюс то, по чему вещь узнают в лицо, — и держатся трёх
  // тел, потому что узнаётся каждая не деталью, а местом и габаритом.
  //
  // Слаботочный шкаф: корпус, дверца и полка с оборудованием. Дверца светлая и
  // на всю высоту — этим он и отличается от силового щита, у которого лицо
  // занято рядом автоматов.
  rack: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8 }),
    modelFront("door", 0.3, "light"),
    modelBox("gear", { x: -0.38, width: 0.76, y: -0.46, depth: 0.5, z: 0.3, height: 0.2, material: "dark" }),
  ),
  // Котёл: корпус, панель управления светлой полосой вверху и два патрубка
  // снизу. По патрубкам видно, что вещь не просто ящик на стене.
  boiler: modelParts(
    modelBox("case", { y: -0.2, depth: 0.7, z: 0.08, height: 0.92 }),
    modelBox("panel", { x: -0.4, width: 0.8, y: -0.5, depth: 0.32, z: 0.6, height: 0.26, material: "light" }),
    modelBox("pipes", { x: -0.34, width: 0.68, y: -0.3, depth: 0.3, z: 0, height: 0.08, material: "metal" }),
  ),
  // Бойлер: бак цилиндром и кронштейн к стене. Цилиндр здесь обязателен —
  // круглый бок и есть то, чем бойлер отличается от шкафа.
  waterHeater: modelParts(
    modelCyl("tank", { x: -0.46, width: 0.92, y: -0.46, depth: 0.84, z: 0.12, height: 0.84 }),
    modelBox("bracket", { x: -0.2, width: 0.4, y: 0.3, depth: 0.2, z: 0.2, height: 0.6, material: "metal" }),
    // Патрубки и панель (правка 2026-12-05): бак читался одной бочкой, а у
    // бойлера видно подводку снизу и регулятор на боку.
    modelBox("pipeCold", { x: -0.34, width: 0.06, y: -0.4, depth: 0.06, z: 0, height: 0.14, material: "metal" }),
    modelBox("pipeHot", { x: 0.28, width: 0.06, y: -0.4, depth: 0.06, z: 0, height: 0.14, material: "metal" }),
    modelBox("panel", { x: -0.12, width: 0.24, y: -0.48, depth: 0.06, z: 0.5, height: 0.1, material: "dark" }),
  ),
  // Коллектор: шкаф, гребёнка поперёк и выход петель книзу.
  manifold: modelParts(
    modelBox("case", { y: -0.1, depth: 0.6 }),
    modelBox("comb", { x: -0.4, width: 0.8, y: -0.5, depth: 0.4, z: 0.5, height: 0.14, material: "metal" }),
    modelBox("loops", { x: -0.4, width: 0.8, y: -0.5, depth: 0.4, z: 0, height: 0.3, material: "dark" }),
  ),
  // Вентустановка: корпус и два патрубка по бокам — приток и вытяжка. Патрубки
  // одним телом с каждой стороны: круглый воздуховод стоил бы десяти граней за
  // штуку, а читается установка коробом с отводами.
  ventUnit: modelParts(
    modelBox("case", { x: -0.44, width: 0.88, y: -0.5, depth: 1, z: 0, height: 1 }),
    modelBox("ductLeft", { x: -0.5, width: 0.06, y: -0.3, depth: 0.6, z: 0.3, height: 0.4, material: "metal" }),
    modelBox("ductRight", { x: 0.44, width: 0.06, y: -0.3, depth: 0.6, z: 0.3, height: 0.4, material: "metal" }),
  ),

  // ——— обстановка таска 216 (G325) ———
  //
  // Камин: портал, тёмная топка в нём и полка сверху.
  fireplace: modelParts(
    modelBox("case", { z: 0, height: 0.92 }),
    modelBox("firebox", { x: -0.34, width: 0.68, y: -0.46, depth: 0.46, z: 0.12, height: 0.5, material: "dark" }),
    // Дрова и пламя (правка 2026-12-05): топка была глухим тёмным
    // прямоугольником. Пламя светится, когда у камина включено устройство, —
    // то же правило `lit`, что у ламп и экрана.
    modelBox("logs", { x: -0.2, width: 0.4, y: -0.5, depth: 0.1, z: 0.16, height: 0.06, material: "dark" }),
    modelBox("flame", { x: -0.16, width: 0.32, y: -0.5, depth: 0.06, z: 0.225, height: 0.255, material: "light", lit: true }),
    modelBox("mantel", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.92, height: 0.08, material: "light" }),
  ),
  // Кухонный остров: светлая столешница, тумба под ней и цоколь. От стола его
  // отличает глухая тумба — у стола под столешницей пусто.
  kitchenIsland: modelParts(
    modelBox("top", { z: 0.9, height: 0.1, material: "light" }),
    modelBox("body", { x: -0.48, width: 0.96, y: -0.48, depth: 0.96, z: 0.08, height: 0.82 }),
    modelBox("plinth", { x: -0.44, width: 0.88, y: -0.44, depth: 0.88, z: 0, height: 0.08, material: "dark" }),
    // Ящики на лице (правка 2026-12-05): глухая тумба читалась столом.
    modelBox("drawerHigh", { x: -0.44, width: 0.88, y: -0.48, depth: 0.08, z: 0.5, height: 0.28, material: "light" }),
    modelBox("drawerLow", { x: -0.44, width: 0.88, y: -0.48, depth: 0.08, z: 0.18, height: 0.28, material: "light" }),
    modelBox("handleHigh", { x: -0.12, width: 0.24, y: -0.5, depth: 0.1, z: 0.62, height: 0.03, material: "metal" }),
    modelBox("handleLow", { x: -0.12, width: 0.24, y: -0.5, depth: 0.1, z: 0.3, height: 0.03, material: "metal" }),
  ),
  // Барная стойка: столешница, тумба и подножка у лица — за неё и держат ноги,
  // сидя на барном табурете.
  barCounter: modelParts(
    modelBox("top", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.93, height: 0.07, material: "light" }),
    modelBox("body", { x: -0.46, width: 0.92, y: -0.2, depth: 0.7, z: 0, height: 0.93 }),
    modelBox("footRail", { x: -0.46, width: 0.92, y: -0.46, depth: 0.1, z: 0.18, height: 0.06, material: "metal" }),
  ),
  // Зеркало: рама и стекло в ней. Стекло **не прозрачное**: сквозь зеркало не
  // видно, в этом вся вещь, — оно светлое и холодное, как металл.
  wallMirror: modelParts(
    modelBox("frame", { y: 0, depth: 0.5 }),
    modelBox("glass", { x: -0.44, width: 0.88, y: -0.5, depth: 0.5, z: 0.04, height: 0.92, material: "metal" }),
  ),
  // Ковёр: одна плита во весь габарит и кайма по краю. Двадцать миллиметров
  // высоты — ровно столько, сколько ковёр и есть.
  rug: modelParts(
    modelBox("pile", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0, height: 0.7, material: "light" }),
    modelBox("border", { x: -0.44, width: 0.88, y: -0.44, depth: 0.88, z: 0.7, height: 0.3 }),
  ),
  // Комод: корпус и три ящика светлыми полосами — ими он и отличается от
  // тумбы, у которой ящиков два. Швы между ящиками **шире восьмой доли
  // высоты** нарочно: отпечаток силуэта снимается сеткой 16 × 16, и шов тоньше
  // клетки в него не попал бы — комод вышел бы на отпечатке той же тумбой.
  chest: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8 }),
    modelBox("drawerHigh", { x: -0.46, width: 0.92, y: -0.5, depth: 0.22, z: 0.7, height: 0.24, material: "light" }),
    modelBox("drawerMid", { x: -0.46, width: 0.92, y: -0.5, depth: 0.22, z: 0.38, height: 0.24, material: "light" }),
    modelBox("drawerLow", { x: -0.46, width: 0.92, y: -0.5, depth: 0.22, z: 0.06, height: 0.24, material: "light" }),
  ),
  // **Кухонный шкаф** (таск 254, требование G395). Слова заказчика: «Добавь
  // кухонные шкафы (как комод, но не с горизонтальными дверцами, а
  // вертикальными)».
  //
  // Поэтому тело — комод, у которого полосы повёрнуты: тот же корпус, та же
  // глубина фасада, те же доли, — но вместо трёх ящиков во всю ширину две
  // створки во всю высоту. Шов между ними — те же две сотых габарита, которыми
  // у комода разделены ящики: отпечаток силуэта снимается сеткой 64 × 64, и шов
  // тоньше клетки сделал бы из двух створок одну (то же, из-за чего у комода
  // швы шире восьмой доли высоты).
  //
  // Столешницы у него нет своим телом нарочно: «Столешница» — вещь каталога, и
  // кухонный фронт собирают из шкафов с полосой поверх них. Второй верх здесь
  // налез бы на неё.
  // Кухонный шкаф с мойкой (правка 2026-11-20): тот же модуль с двумя
  // дверцами, поверх — столешница на 0,78 высоты габарита, чаша и смеситель.
  kitchenSink: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8, z: 0, height: 0.74 }),
    modelBox("doorLeft", { x: -0.46, width: 0.45, y: -0.5, depth: 0.22, z: 0.05, height: 0.68, material: "light", leaf: true }),
    modelBox("doorRight", { x: 0.01, width: 0.45, y: -0.5, depth: 0.22, z: 0.05, height: 0.68, material: "light", leaf: true }),
    modelBox("top", { z: 0.74, height: 0.04, material: "light" }),
    modelBox("basin", { x: -0.34, width: 0.68, y: -0.3, depth: 0.52, z: 0.78, height: 0.01, material: "dark" }),
    modelBox("tap", { x: -0.03, width: 0.06, y: 0.26, depth: 0.12, z: 0.78, height: 0.22, material: "metal" }),
    // Излив (правка 2026-11-20, слова заказчика: «на смесителях добавь ещё
    // горизонтальную линию — излив, а то так не очень понятно»): стойка без
    // него читалась столбиком на столешнице.
    modelBox("spout", { x: -0.03, width: 0.06, y: -0.02, depth: 0.28, z: 0.96, height: 0.04, material: "metal" }),
  ),
  kitchenCabinet: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8 }),
    modelBox("doorLeft", { x: -0.46, width: 0.45, y: -0.48, depth: 0.2, z: 0.06, height: 0.88, material: "light", leaf: true }),
    modelBox("doorRight", { x: 0.01, width: 0.45, y: -0.48, depth: 0.2, z: 0.06, height: 0.88, material: "light", leaf: true }),
    modelBox("handleLeft", { x: -0.1, width: 0.03, y: -0.5, depth: 0.24, z: 0.5, height: 0.12, material: "metal", handleOf: "doorLeft" }),
    modelBox("handleRight", { x: 0.07, width: 0.03, y: -0.5, depth: 0.24, z: 0.5, height: 0.12, material: "metal", handleOf: "doorRight" }),
  ),
  // Стеллаж: боковины и две полки между ними. Полки видны насквозь — у шкафа
  // на их месте сплошной фасад, и в кадре это две разные вещи.
  shelving: modelParts(
    modelBox("sideLeft", { x: -0.5, width: 0.06, z: 0, height: 1 }),
    modelBox("sideRight", { x: 0.44, width: 0.06, z: 0, height: 1 }),
    modelBox("shelfLow", { x: -0.44, width: 0.88, y: -0.4, depth: 0.8, z: 0.3, height: 0.06, material: "light" }),
    modelBox("shelfHigh", { x: -0.44, width: 0.88, y: -0.4, depth: 0.8, z: 0.64, height: 0.06, material: "light" }),
  ),

  // ——— зелень и торшер (таск 216, G322) ———
  //
  // Цветок: горшок и **листва двумя конусами от самого горшка** (правка
  // 2026-11-20). Прежний — горшок, тонкий стебель и цилиндр кроны — заказчик
  // принял за торшер: «почему цветок напольный так похож на торшер?» И был
  // прав: стойка с цилиндром наверху — это и есть торшер. Теперь стебля нет
  // вовсе, листва начинается в горшке и сходится кверху остриём: куст в
  // кадке, а у торшера абажур плоский и сидит на стойке высоко над полом.
  // Горшок круглый; три тела, двадцать шесть граней.
  plant: modelParts(
    modelCyl("pot", { x: -0.3, width: 0.6, y: -0.3, depth: 0.6, z: 0, height: 0.24 }),
    modelCone("leavesLow", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.2, height: 0.5, material: "light" }),
    modelCone("leavesHigh", { x: -0.36, width: 0.72, y: -0.36, depth: 0.72, z: 0.5, height: 0.5, material: "light" }),
  ),
  // Дерево: кадка, длинный ствол и крона **двумя ярусами** — этим оно и
  // отличается от цветка. С 2026-11-20 кадка и крона круглые: предел модели
  // давно девяносто граней, а крона кубами читалась стопкой коробок.
  treePot: modelParts(
    modelCyl("pot", { x: -0.3, width: 0.6, y: -0.3, depth: 0.6, z: 0, height: 0.2 }),
    modelBox("trunk", { x: -0.04, width: 0.08, y: -0.04, depth: 0.08, z: 0.2, height: 0.36, material: "dark" }),
    modelCyl("crownLow", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.5, height: 0.24, material: "light" }),
    modelCone("crownHigh", { x: -0.4, width: 0.8, y: -0.4, depth: 0.8, z: 0.74, height: 0.26, material: "light" }),
  ),
  // Торшер: блин основания, тонкая стойка и абажур. Абажур светлый и стоит под
  // самым верхом габарита — туда и смотрят, когда ищут, где у торшера свет.
  floorLamp: modelParts(
    modelBox("base", { x: -0.33, width: 0.66, y: -0.33, depth: 0.66, z: 0, height: 0.04, material: "metal" }),
    modelBox("stem", { x: -0.04, width: 0.08, y: -0.04, depth: 0.08, z: 0.04, height: 0.74, material: "metal" }),
    modelCyl("shade", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.78, height: 0.22, material: "light" }),
  ),
  // Настольная лампа (правка 2026-12-05): основание, стойка и светящийся
  // абажур. Тело общее с меткой: имя изображения и ключ каталога — `tableLamp`,
  // и реестр меток берёт модель по нему же.
  tableLamp: modelParts(
    modelCyl("base", { x: -0.32, width: 0.64, y: -0.32, depth: 0.64, z: 0, height: 0.05, material: "metal" }),
    modelBox("stem", { x: -0.03, width: 0.06, y: -0.03, depth: 0.06, z: 0.05, height: 0.5, material: "metal" }),
    modelCyl("shade", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.5, height: 0.5, material: "light", lit: true }),
  ),
  // Автомобиль: кузов, остекление кабины, крыша и **четыре колеса** (правка
  // 2026-12-05). Прежде колёса были двумя брусками во всю длину: при потолке
  // тридцать граней четыре цилиндра съели бы сорок, и брусок был честной
  // уступкой. Потолок вещи давно девяносто — уступка стала ошибкой, и колёса
  // теперь круглые.
  //
  // Доли от габарита 1800 × 4600 × 1500: кузов от 0.12 — просвет 180 мм;
  // кабина от 0.54 — крыша 1320…1350; колёса 0.4 высоты (600 мм) с осью поперёк
  // машины (`axis: "x"`), пара по краям габарита. Перед вещи — бампер, поэтому
  // фары и решётка стоят у `y = −0.5`, а кузов за ними начинается с −0.46.
  car: modelParts(
    modelBox("body", { x: -0.42, width: 0.84, y: -0.46, depth: 0.96, z: 0.12, height: 0.42 }),
    modelBox("cabin", { x: -0.34, width: 0.68, y: -0.08, depth: 0.4, z: 0.542, height: 0.3, material: "glass" }),
    modelBox("roof", { x: -0.34, width: 0.68, y: -0.08, depth: 0.4, z: 0.845, height: 0.055 }),
    modelTube("wheelFrontLeft", { x: -0.5, width: 0.12, y: -0.44, depth: 0.4, z: 0, height: 0.4, axis: "x", material: "dark" }),
    modelTube("wheelFrontRight", { x: 0.38, width: 0.12, y: -0.44, depth: 0.4, z: 0, height: 0.4, axis: "x", material: "dark" }),
    modelTube("wheelRearLeft", { x: -0.5, width: 0.12, y: 0.04, depth: 0.4, z: 0, height: 0.4, axis: "x", material: "dark" }),
    modelTube("wheelRearRight", { x: 0.38, width: 0.12, y: 0.04, depth: 0.4, z: 0, height: 0.4, axis: "x", material: "dark" }),
    modelBox("headlightLeft", { x: -0.36, width: 0.18, y: -0.5, depth: 0.06, z: 0.38, height: 0.08, material: "light" }),
    modelBox("headlightRight", { x: 0.18, width: 0.18, y: -0.5, depth: 0.06, z: 0.38, height: 0.08, material: "light" }),
    modelBox("grille", { x: -0.16, width: 0.32, y: -0.5, depth: 0.06, z: 0.24, height: 0.1, material: "dark" }),
  ),

  // ——— новые вещи правки 2026-12-05 («давай всё добавим») ————————————————
  //
  // Кухня, санузел, климат и электрика. Каждая — из тех же долей габарита, что
  // и остальные вещи; встроенная техника стоит на своей высоте от пола, и
  // модель от этого не меняется.
  pouf: modelParts(
    modelCyl("seat", { x: -0.5, width: 1, y: -0.5, depth: 1, z: 0.15, height: 0.7, material: "light" }),
    modelCyl("base", { x: -0.4, width: 0.8, y: -0.4, depth: 0.8, z: 0, height: 0.15, material: "dark" }),
  ),
  // Биде: чаша, сиденье и кран сзади — унитаз без бачка, этим и отличается.
  bidet: modelParts(
    modelBox("foot", { x: -0.14, width: 0.28, y: -0.1, depth: 0.2, z: 0, height: 0.3 }),
    modelCyl("bowl", { x: -0.42, width: 0.84, y: -0.44, depth: 0.78, z: 0.3, height: 0.5, material: "light" }),
    modelCyl("seat", { x: -0.34, width: 0.68, y: -0.36, depth: 0.62, z: 0.8, height: 0.08, material: "dark" }),
    modelBox("tap", { x: -0.06, width: 0.12, y: 0.4, depth: 0.1, z: 0.8, height: 0.12, material: "metal" }),
  ),
  // Микроволновка: корпус, стекло дверцы, панель кнопок и ручка.
  microwave: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8, z: 0, height: 1 }),
    modelBox("door", { x: -0.46, width: 0.62, y: -0.48, depth: 0.18, z: 0.12, height: 0.66, material: "glass" }),
    modelBox("panel", { x: 0.2, width: 0.24, y: -0.48, depth: 0.16, z: 0.12, height: 0.66, material: "dark" }),
    modelBox("handle", { x: 0.1, width: 0.03, y: -0.5, depth: 0.2, z: 0.3, height: 0.3, material: "metal" }),
  ),
  // Варочная панель: тонкая плита с четырьмя конфорками и полосой управления.
  hob: modelParts(
    modelBox("top", { y: -0.46, depth: 0.96, z: 0, height: 0.5, material: "dark" }),
    modelBox("panel", { x: -0.4, width: 0.8, y: -0.5, depth: 0.1, z: 0.02, height: 0.12, material: "light" }),
    modelCyl("burner1", { x: -0.4, width: 0.3, y: -0.4, depth: 0.3, z: 0.505, height: 0.295, material: "metal" }),
    modelCyl("burner2", { x: 0.1, width: 0.3, y: -0.4, depth: 0.3, z: 0.505, height: 0.295, material: "metal" }),
    modelCyl("burner3", { x: -0.4, width: 0.3, y: 0.1, depth: 0.3, z: 0.505, height: 0.295, material: "metal" }),
    modelCyl("burner4", { x: 0.1, width: 0.3, y: 0.1, depth: 0.3, z: 0.505, height: 0.295, material: "metal" }),
  ),
  // Духовой шкаф: корпус, стекло дверцы, ручка и панель.
  oven: modelParts(
    modelBox("case", { y: -0.3, depth: 0.8, z: 0, height: 1 }),
    modelBox("door", { x: -0.44, width: 0.88, y: -0.48, depth: 0.18, z: 0.1, height: 0.66, material: "glass" }),
    modelBox("handle", { x: -0.4, width: 0.8, y: -0.5, depth: 0.2, z: 0.74, height: 0.05, material: "metal" }),
    modelBox("panel", { x: -0.44, width: 0.88, y: -0.48, depth: 0.18, z: 0.82, height: 0.14, material: "dark" }),
  ),
  // Кофемашина: корпус сверху, лицо с панелью, поддон и чашка под ним.
  coffeeMachine: modelParts(
    modelBox("case", { x: -0.4, width: 0.8, y: -0.3, depth: 0.8, z: 0.35, height: 0.65 }),
    modelBox("face", { x: -0.3, width: 0.6, y: -0.5, depth: 0.2, z: 0.45, height: 0.45, material: "dark" }),
    modelBox("tray", { x: -0.3, width: 0.6, y: -0.5, depth: 0.4, z: 0.25, height: 0.05, material: "metal" }),
    modelCyl("cup", { x: -0.08, width: 0.16, y: -0.44, depth: 0.12, z: 0.305, height: 0.1, material: "light" }),
  ),
  // Звуковая панель: длинная балка с тёмной решёткой и двумя ножками.
  soundbar: modelParts(
    modelBox("bar", { z: 0.25, height: 0.75 }),
    modelBox("grille", { x: -0.46, width: 0.92, y: -0.5, depth: 0.12, z: 0.35, height: 0.55, material: "dark" }),
    modelBox("footLeft", { x: -0.36, width: 0.08, y: -0.3, depth: 0.6, z: 0, height: 0.25, material: "metal" }),
    modelBox("footRight", { x: 0.28, width: 0.08, y: -0.3, depth: 0.6, z: 0, height: 0.25, material: "metal" }),
  ),
  // Очиститель воздуха: тумба с тёмной решёткой посередине и светлой крышкой.
  airPurifier: modelParts(
    modelCyl("base", { x: -0.46, width: 0.92, y: -0.46, depth: 0.92, z: 0, height: 0.08, material: "dark" }),
    modelCyl("grille", { x: -0.4, width: 0.8, y: -0.4, depth: 0.8, z: 0.08, height: 0.64, material: "dark" }),
    modelCyl("top", { x: -0.46, width: 0.92, y: -0.46, depth: 0.92, z: 0.72, height: 0.28, material: "light" }),
    modelBox("panel", { x: -0.08, width: 0.16, y: -0.48, depth: 0.06, z: 0.86, height: 0.06, material: "light" }),
  ),
  // Увлажнитель: низкий корпус и прозрачный бак сверху.
  humidifier: modelParts(
    modelCyl("body", { z: 0, height: 0.62 }),
    modelCyl("tank", { x: -0.4, width: 0.8, y: -0.4, depth: 0.8, z: 0.62, height: 0.3, material: "glass" }),
    modelBox("panel", { x: -0.1, width: 0.2, y: -0.5, depth: 0.1, z: 0.2, height: 0.08, material: "light" }),
  ),
  // Шкаф автоматики: корпус, две дверцы, вентиляционная решётка и цоколь.
  automationCabinet: modelParts(
    modelBox("case", { y: -0.4, depth: 0.8, z: 0, height: 1 }),
    modelBox("doorLeft", { x: -0.46, width: 0.44, y: -0.48, depth: 0.14, z: 0.04, height: 0.92, material: "light" }),
    modelBox("doorRight", { x: 0.02, width: 0.44, y: -0.48, depth: 0.14, z: 0.04, height: 0.92, material: "light" }),
    modelBox("vent", { x: -0.3, width: 0.6, y: -0.5, depth: 0.12, z: 0.8, height: 0.1, material: "dark" }),
    modelBox("plinth", { x: -0.46, width: 0.92, y: -0.44, depth: 0.12, z: 0, height: 0.04, material: "dark" }),
  ),

  // ——— робот-пылесос (таск 261, G403) ———
  //
  // Слова заказчика: «А заодно поправь робот пылесос и так же что бы был и
  // объектом».
  //
  // Тело — **то же описание, что у метки «РП»** (`MODELS_THINGS.vacuum`), и
  // стоит оно здесь ссылкой, как тело щита (`panel: MODELS_POWER.panelBox`):
  // робот один и тот же предмет, у него не бывает двух разных форм, и правка
  // одной правит обе. Второй список долей рядом с первым разошёлся бы с ним
  // первой же правкой — ровно то, чего это место и избегает.
  //
  // **Ключ у вещи и у метки разный**, и это не оплошность: у метки он `vacuum`
  // по имени её изображения (шайба **сбоку** — так рисуют метку на развёртке),
  // а вещь чертежа видна **сверху**, и рисунок у неё свой
  // (`objectViews/objects.js`). Реестр изображений плоский — одно имя, одна
  // запись, — поэтому два вида одного предмета это два ключа, как у щита
  // (`panel` и `panelBox`) и у зеркала (`wallMirror` и `mirror`). Тело при
  // этом остаётся одно.
  robotVacuum: MODELS_THINGS.vacuum,
};
