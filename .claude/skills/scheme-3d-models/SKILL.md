---
name: scheme-3d-models
description: Создание и правка низкополигональных 3D-моделей вещей и меток «Объёма» в scheme_image. Использовать, когда речь о 3D-модели объекта, вещи чертежа, метки, «модель в объёме», «перерисуй объект», «сделай детализированнее», «вентилятор/бризер/стол/машина в 3D», а также перед любой правкой scheme_image/src/objectModels/*. Содержит карту файлов, примитивы, пределы, тесты, ловушки и порядок выкладки, чтобы не искать заново.
---

# 3D-модели scheme_image

> **Основной файл:** `.claude/skills/scheme-3d-models/SKILL.md` в корне репозитория `Integrator`. Это копия для репозитория сайта `scheme-markup`; правки вносить в оба файла.

Навык для правки **низкополигональных моделей** в режиме «Объём» (`scheme_image`). Плоские изображения на плане/развёртке — это другой реестр (`objectViews/`), их правка здесь не описана.

## 1. Карта: где что лежит

От корня репозитория `Integrator`:

| Что | Файл |
|---|---|
| Кирпичи моделей (примитивы, материалы, флаги) | `scheme_image/src/objectModels/kit.js` |
| Реестр ключей, поиск модели, пределы, варианты | `scheme_image/src/objectModels/registry.js` |
| Модели силовых точек | `scheme_image/src/objectModels/power.js` |
| Свет, люстры, висячие/квадратные варианты, ёлка | `scheme_image/src/objectModels/light.js` |
| Климат: кондиционер, бризер, вентиляция, тёплый пол, осушитель | `scheme_image/src/objectModels/climate.js` |
| Датчики | `scheme_image/src/objectModels/sense.js` |
| Сетевое оборудование | `scheme_image/src/objectModels/net.js` |
| Вещи, ушедшие в метки (ТВ, полотенцесушитель) | `scheme_image/src/objectModels/things.js` |
| Вещи каталога: мебель, техника, сантехника, столярка | `scheme_image/src/objectModels/objects.js` |
| Линейные метки (ленты, треки, карнизы) | `scheme_image/src/objectModels/lines.js` |
| Лестницы — сборка по габариту | `scheme_image/src/objectModels/stairs.js` |
| Плоские изображения (другая задача) | `scheme_image/src/objectViews/*.js` |
| Каталог вещей: ключи, имена, габариты, слова поиска | `scheme_image/src/objectCatalog.js` |
| Сборка граней меток, место, модели | `scheme_image/src/volume/marks.js` |
| Сборка граней вещей чертежа | `scheme_image/src/volume/floors.js` |
| Сцена: стены, вещи, метки, свет | `scheme_image/src/volume/scene.js` |
| Признаки работы: диоды, струи, шкалы | `scheme_image/src/volume/signs.js` |
| Картинка на лице тела (экран, полотно) | `scheme_image/src/volume/art.js` |
| Сетка для видеокарты | `scheme_image/src/volume/mesh.js` |
| Видеокарта | `scheme_image/src/volumeGl.js` |
| Тесты моделей и силуэтов | `scheme_image/test/volumeModels.test.js` |
| Тесты картинки/экрана | `scheme_image/test/volumeArt.test.js` |
| Тесты тёплого пола, термостата, ёлки | `scheme_image/test/volumeNewMarks.test.js` |
| Тесты признаков работы | `scheme_image/test/volumeSim.test.js` |
| Оснастка: кадр объёма из объекта | `scheme_image/tools/scheme.mjs` (`volume-png`) |

Навигация по именам — `ast-index` (правила в `.claude/rules/ast-index.md`):

```bash
ast-index symbol modelParts
ast-index usages volumeModelFaces
ast-index outline scheme_image/src/objectModels/objects.js
```

## 2. Как находится модель

Три двери, все сходятся в `objectModelByKey(key)`:

1. **Метка**: тип (`type`) → имя изображения (`typeObjectView`: явное `type.view` старше формы знака `type.shape`) → ключ модели = имя изображения. Лестница — в `objectViews/registry.js`, модель садится на её последнюю ступень.
2. **Вещь чертежа**: ключ каталога (`objectCatalogEntry`) → ключ модели; у вещи прежней разметки ключ выводится из имени вида (`objectCatalogKeyByName`), а не вторым списком слов.
3. **Линейная метка**: код типа → `objectLineModel(code)` (ключ — код, а не имя изображения).

Один ключ — одно место объявления. У вещи и метки ключи могут совпадать (телевизор, вытяжка, робот-пылесос) — тогда тело **одно описание по ссылке** (`bodies("washer") === bodies("dryerMachine")`), а не два похожих.

Посмотреть, что уже есть:

```bash
cd scheme_image
node -e 'import("./src/objectModels/registry.js").then(m=>console.log(m.objectModelKeys().join("\n")))'
```

## 3. Примитивы и координаты

Из `kit.js`:

| Функция | Тело |
|---|---|
| `modelBox(name, part)` | коробка (6 граней) |
| `modelCyl(name, part)` | стоячий цилиндр, круг в плане (10 граней) |
| `modelTube(name, part)` | лежачий цилиндр; `axis: "y"` — ось из лица в глубину (барабан, ручка), `axis: "x"` — поперёк лица |
| `modelCone(name, part)` | конус (9 граней), для хвои |
| `modelPlate(name, points, part)` | плита по контуру в плане (ступени), `points` — доли |
| `modelParts(...items)` | склеить описание; принимает массивы и `null` |
| `modelFront(name, depth, material)` | накладка во всё лицо назад от лица |
| `modelSlab(name, z, height, material)` | пластина во весь габарит в плане |
| `modelKeys(count, y, depth)` | клавиши выключателя по числу каналов |

### Система координат тела

- `x` — поперёк лица, `−0.5…0.5`; плюс — вправо, если смотреть в лицо.
- `y` — глубина: `−0.5` — **лицо** (передняя сторона), `0.5` — задник.
- `z` — вверх от низа габарита, `0…1`.
- Угол и размеры, а не середина и половины: `{ x, y, z, width, depth, height }`. Пропуск поля — «во весь габарит».

Для метки на стене (наиболее частый случай) `z` — вверх по стене, `x` — вдоль стены, `y` — выступ от стены; **вверх идёт поле `width` типа**, а «длина» — вдоль стены. Для потолочной метки в плане лежат `length`/`width`, а вниз свисает `depth`. Для вещи на полу: `widthMm` — по x, `depthMm` — по y, `heightMm` — по z. Перед вещи задаёт `turnDeg` на чертеже.

Габарит (frame) в объёме: `at` — середина в плане, `bottomMm`, `u` — вдоль лица, `f` — от лица в глубину, `widthMm`/`depthMm`/`heightMm`. Модель **не знает** миллиметров и того, на стене она или на полу: доли умножает `volumeModelPrisms`.

### Материалы

`body` — цвет вещи как есть (у метки — разбавленный цвет категории); `light` — светлее; `dark` — темнее; `metal` и `glass` — почти нейтральные, но с оттенком вещи. Своего цвета модель не приносит: цвет принадлежит категории (ADR 005).

## 4. Особые поля тела

Из `kit.js`:

| Поле | Что значит |
|---|---|
| `lit: true` | **может светиться**; горит, когда включено устройство. Не «включено»! |
| `bulb: число` | какая лампа устройства зажигает тело (ёлка: звезда — `bulb: 1`) |
| `clear: "sheer"` / `"glass"` | плотность просвечивания; имя из `MODEL_CLEARS` |
| `art: "nature"` / `"desktop"` / `"geometry"` | картинка на лице тела; имя из `MODEL_ARTS` |
| `leaf: true` | створка шкафа, открывается в объёме |
| `toFloor: true` | тело свисает до пола (полотно шторы); единственное исключение из `z`-долей |
| `round: true` у tube | круг по большей стороне, даже если вылезает из габарита (зеркало) |
| `sides: 4` у tube | квадрат, описанный вокруг круга (квадратное зеркало) |

Проверки в `volumeModels.test.js`:

- **`LIT_PARTS`** — точный список всех светящихся тел во всём реестре. Новое `lit`-тело обязано попасть в список, иначе тест красный. У тела с `art` светится стекло, а не тело (`lit` на теле остаётся, но грань тела не горит).
- Все тела — внутри габарита. Исключение именное: `chandelierHanging` (`GROWN = { chandelierHanging: 2 }`), растёт вниз от потолка.
- У каждого тела имя латиницей и уникальное в модели; материал из `MODEL_MATERIALS`; вид из `box/cyl/tube/cone/plate`.

## 5. Пределы и цена (это ломается тестами)

```js
OBJECT_MODEL_BODY_MAX = 15        // тел у модели метки
OBJECT_MODEL_FACE_MAX = 100       // граней у модели метки
OBJECT_MODEL_THING_BODY_MAX = 15  // тел у вещи каталога
OBJECT_MODEL_THING_FACE_MAX = 90  // граней у вещи каталога
objectModelLimits(key)            // единственная дверь: вещь или метка
objectModelFaceCount(model)       // коробка 6, cyl/tube 10, cone 9, plate points+2
```

Ещё два сторожа в `test/volumeModels.test.js`:

- **Средняя цена модели по каталогу `< 32`** (2026-12-05; было 26 — поднято словом заказчика «Потолок давай до 32 поднимем»). Считаются все 137 ключей, общие тела — столько раз, сколько ключей (`washer` и `dryerMachine` считаются дважды). Если добавляешь тела, пересчитай:
  ```bash
  node -e 'import("./src/objectModels/registry.js").then(async m=>{const {objectCatalogEntry}=await import("./src/objectCatalog.js");const {OBJECT_STAIR_KEYS}=await import("./src/objectModels/stairs.js");let s=0,n=0;for(const k of m.objectModelKeys().filter(k=>!OBJECT_STAIR_KEYS.includes(k))){s+=m.objectModelFaceCount(m.objectModelByKey(k));n++}console.log(s,n,s/n)})'
  ```
- **Дороже 30 граней — только одна модель метки.** Модель метки с 31+ гранями сразу увеличивает счётчик и валит тест. Новая «тяжёлая» метка — повод для разговора с заказчиком, а не тихая правка.
- **Различимость силуэтов**: `printOf` 64 × 64 с трёх сторон; две разные модели не могут дать одинаковый отпечаток. Общая модель — только одной ссылкой (`bodies(a) === bodies(b)`), не копией.

## 6. Как модель превращается в грани

```
type/catalog key → objectModelByKey → model.parts[]
   │
   ├─ метка: volumeMarks → volumeMarkPlacement (place: face/frame/prisms)
   │            → volumeMarkFaces(place) → volumeModelFaces(frame, model, rgb, ...)
   │            → volumeModelPrisms: box/cyl/plate → volumePrismFaces
   │            → tube → volumeTubeFaces; cone → volumeConeFaces
   │            → art → volumeArtFaces (стекло и фигуры поверх лица)
   │
   └─ вещь: volumeObjectFaces → volumeObjectFrame → volumeModelFaces
   │
   ├─ сцена: volumeScene (грани всех, markId на каждой грани)
   ├─ признаки: volumeLiveSigns (диоды/струи) — грани кадра, не сцены
   ├─ кадр 2D: volumeFrame / volumeDraw по BSP
   └─ видеокарта: volume/mesh.js (сетка) + volumeGl.js
```

Важное:

- `markId` стоит на **каждой** грани тела: выделение, щелчок, взгляд и свечение работают по метке, а не по телу.
- Порядок граней — дерево BSP (`volume/order.js`); совпадающие плоскости в Canvas 2D решает порядок записи, в GL их разводит `volumeMeshThingLift` на доли миллиметра. **Не делай совпадающих граней** у разных тел: ставь их на 0.01–0.03 доли глубже/выше.
- Круглые тела в GL собираются в 24 грани (`volumeRoundWith`), если сцена собрана для видеокарты; в Canvas 2D — 8.
- Тени вещей чертежа строятся по габариту (`volumeObjectPrisms`), а не по модели.
- Картинка на экране — плоские грани в сцене (`art`), а не тела: предел тел не тратится. Имя картинки обязано быть в `MODEL_ARTS`, иначе лицо молча останется ровным.

## 7. Специальные случаи, которые уже есть

### Тёплый пол — мат по помещению (не тело метки)

Правка 2026-12-04: `warmFloor` в объёме — не модель 1 × 1 м, а мат по контуру своего помещения с трубами зигзагом.

- `volumeMarks` (`src/volume/marks.js`) кладёт `place.warmFloor = { pointsMm }` — контур из `volumeWarmFloorRoom` (ищет `volumeRoomAt` по якорю; `place.roomId` у стоящей на полу метки пуст). Один мат на контур: второй помечается `warmFloorSkip`.
- `volumeMarkFaces` сначала проверяет `place.warmFloor`: `warmFloorSkip` — граней нет, иначе `volumeWarmFloorFaces`.
- `volumeWarmFloorFaces`: одна грань мата на `z = 4 мм` + полосы-трубы на `z = 5.5 мм` с `lit: true` (поэтому рдеют, когда пол греет).
- `volumeWarmFloorPipes` строит змей по габариту контура (шаг 300 мм, отступ 120 мм), `volumeWarmFloorInside` режет каждый отрезок по **невыпуклому** контуру (у `volumeClipPolygon` только выпуклое отсечение).
- `volume/scene.js` не рисует плоское изображение метки поверх мата: `if (!place.warmFloor && (markImages || !place.model))`.
- Тест — `test/volumeNewMarks.test.js`, «тёплый пол».
- Старое тело `warmFloor` в `climate.js` остаётся: по нему считаются `LIT_PARTS` и рисуется запасной вариант, если контура нет.

### Диод устройства — на лице метки

`volume/signs.js: volumeSignLeds` ставит диод не на модель, а на `place.face` (лицо метки). Поэтому **передняя грань корпуса модели должна доходить до лица**: если модельный корпус начинается на `y = −0.2` при глубине 200 мм, диод висит в 60 мм перед прибором (жалоба заказчика по бризеру). Правило: корпус стены — `y ≈ −0.48`, решётка/выступ — до `−0.5`.

- У круглого вентилятора угол лица вне круга: диод ставится сверху по центру (`view === "vent"`).
- У тёплого пола лицо — квадрат метки, а мат — по комнате: диод ставится на якорь (`view === "warmFloor"`).

### Варианты тела отметками метки

Висячая люстра, квадратное зеркало, бра «вверх и вниз» — **не второе изображение**, а подмена модели по отметке метки:

- пары объявлены рядом с описаниями (`MODELS_LIGHT_HANGING`, `MODELS_LIGHT_SQUARE`, `MODELS_LIGHT_UPDOWN` в `light.js`);
- двери — `objectModelHanging/Square/Updown` в `registry.js`;
- правило «кому можно» (`markHangingCan` и т. п.) и чтение/запись — в `model.js`;
- галочка — в `panels/marks.js`; подмена — в `volume/marks.js`.

Без отметки модель проходит насквозь **той же ссылкой** (G68): кадр старого объекта не меняется.

### Лестницы

`stairs.js` собирает ступени **по габариту** (`objectStairModel(key, {widthMm, depthMm, heightMm, mirror})`), а не списком тел. Реестр хранит сборку по этажу 2800; в объёме марш пересобирается по своей высоте и отражению. Предел лестниц считается в ступенях, не в телах.

## 8. Рецепт правки модели

1. **Найди ключ**: имя типа/вещи → изображение или ключ каталога → `objectModelByKey`. Если ключ не находится, проверь `objectCatalogKeyByName` и `objectViewForShape`.
2. **Открой семейство** в `src/objectModels/*.js` и правь описание. Доли считай от габарита: например, стол 1400 × 1400 × 1200, столешница на 750 мм — это `z = 0.56…0.62`.
3. **Соблюдай пределы**: тел ≤ 15, граней ≤ 90 (вещь) / 100 (метка); средняя < 32; моделей метки дороже 30 — не больше трёх (рожковая люстра, вызывная панель, потолочный вентилятор). Пересчитай `objectModelFaceCount`.
4. **Проверь лицо и диод**: если у прибора есть диод/поток, передняя часть тела должна быть у `y = −0.5` или рядом; иначе диод повиснет.
5. **Проверь, нет ли совпадающих плоскостей** у соседних тел — разведи на 0.01–0.03 доли.
6. **Тесты**:
   ```bash
   cd scheme_image
   node --test test/volumeModels.test.js test/volumeArt.test.js test/volumeNewMarks.test.js test/volumeSim.test.js
   ```
7. **Посмотри глазами** кадром объёма (нужен объект-зип; `--gl` даёт плотные вещи и свет, `--lamps` включает приборы):
   ```bash
   node tools/scheme.mjs volume-png "tmp/объект.zip" \
     --camera x,y,z,yaw,pitch --size 1400x900 --no-roof --gl --out /tmp/shots
   ```
   Камера — миллиметры чертежа и градусы; `yaw = 0` смотрит в +x, `yaw = −90` — вверх по листу (−y), `yaw = 90` — вниз по листу (+y). Для вещи с `turnDeg 0` лицо смотрит вниз по листу (+y), так что снимай с юга на север (`yaw = −90`).
8. **Обнови комментарий-шапку** модели: почему такие тела и числа. Это карта для следующего.
9. **Полный прогон** `npm test`; затем `node build.js`; закоммить `src/` и `dist/` явными путями.
10. **Выкладка на прод** — быстрой перемоткой:
    ```bash
    cd /Users/asihminkirill/projects/Integrator   # корень
    git fetch -q scheme-markup
    S=$(git subtree split --prefix=scheme_image HEAD)
    git merge-base --is-ancestor scheme-markup/main "$S" && git push -q scheme-markup "${S}:refs/heads/main"
    gh run list --repo KirillAshikhmin/scheme-markup --limit 1 --json headSha,status,conclusion
    ```
    Если предок не сходится — в прод пушила другая сессия (частая причина: параллельная ветка). **Не форсить**: сверить `git log --all --grep`, влить нужную ветку в main, пересобрать dist, повторить. Прод: https://kirillashikhmin.github.io/scheme-markup/

## 9. Куда не лезть

- **Габарит и формат объекта** — не меняются правкой модели (G68). Меняются только доли тела; числа человека (габарит типа/вещи) целы.
- **Строки** — только `src/strings.js`; в моделях и объёме русского текста нет.
- **Цвет** — только материал от цвета вещи/категории (ADR 005). Своей краски модель не приносит.
- **Второй механизм** для того, что уже есть: картинка — `art.js`, диоды — `signs.js`, прозрачность — `MODEL_CLEARS`, створки — `leaf`. Не заводить параллельный.
- **Совпадающие грани** — источник ряби; в GL их разводит только сетка, в Canvas 2D — порядок записи, и то не всегда.
- **Плоское изображение** (план/развёртка) — `objectViews/`; не путать с 3D-моделью. У одной вещи три реестра: каталог (`objectCatalog.js`), изображение (`objectViews/`), тело (`objectModels/`); ключ общий.

## 10. Полезные доводы из истории

- `objectModels/kit.js` — шапка объясняет, почему примитивов ровно пять и почему доли, а не середины.
- `objectModels/registry.js` — почему пределы разделены и как считаются варианты.
- `scheme_image/docs/architecture.md` §6 — конвейер «Объёма» (сцена → кадр → GL), бюджет кадра (§6.4).
- ADR 005 — цвет принадлежит категории; ADR 042 — видеокарта и сетка.
- `npm run bench` — цена кадра (сцена «квартира с мебелью»); `npm run bench:browser` — с заливкой.
- `test/volumeModels.test.js` — единственный полный сторож состава, пределов и силуэтов; его шапки — готовые доводы, которые заказчик уже принимал.
