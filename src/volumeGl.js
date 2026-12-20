// Отрисовка «Объёма» видеокартой: three.js копией рядом со страницей (правка
// 2026-11-20, ADR 042).
//
// Слова заказчика: «Не устраивает сейчас — артефакты при освещении,
// производительность… достаточно плоская картинка», после прототипов — «мне
// нравится three.js, свет и тени. Давай этот вариант и сделаем, но включаемым и
// включённым по умолчанию с теми же параметрами качества, как на демке. Ну и с
// возможностью откатиться на старую отрисовку».
//
// Что здесь и чего нет:
//
//   - **сцена та же** (`volumeScene`): грани, помещения, места меток. Этот
//     модуль превращает их в сетку (`volume/mesh.js`) и рисует с буфером
//     глубины, светом ламп, солнцем и тенями. Камера, ходьба, щелчок, прицел,
//     миникарта, фон — всё прежнее и живёт там же, где жило;
//   - **картинка возвращается холстом**, а не встаёт вторым слоем: окно
//     «Объёма» кладёт её в свой кадр `drawImage` между фоном и накладками.
//     Порядок «фон → дом → сцена → дом → миникарта» и снимок вида остаются
//     одним холстом, как были;
//   - **прежний рисовальщик не тронут** и остаётся запасным путём: библиотека
//     не загрузилась (страница с диска, старый кэш), у браузера нет WebGL,
//     контекст потерян, человек снял отметку — кадр рисует Canvas 2D.
//
// Библиотека грузится как brotli (`brotliCodec.js`, там же причины): файлом из
// `./vendor/`, динамическим `import` с адресом в переменной — статический
// втянул бы 690 КБ в бандл обеих страниц.
//
// Параметры качества: ACES, мягкие тени, карта солнца 2048, подробные тени
// восьми конусных и пяти точечных источников. Свет остальных ламп, всех лент
// и отражение каждой комнаты дополняет шейдер (`volumeGlLighting.js`).

import {
  VOLUME_FOV_DEG,
  VOLUME_LAYER_BASE,
  VOLUME_MESH_SCALE,
  VOLUME_MOON_LIGHT_RGB,
  VOLUME_NEAR_MM,
  VOLUME_NIGHT_SHARE,
  volumeRoomKeyAt,
  volumeIsCeiling,
  volumeIsFloor,
  volumeLampOpenings,
  volumeMeshArtLift,
  volumeMeshBuild,
  volumeMeshLampPick,
  volumeMeshLinear,
  volumeMeshRibbonSegments,
  volumeMeshThingShift,
} from "./volume.js";
import { volumeGlLampShape, volumeGlLightingMake, VOLUME_GL_SPOT_ANGLE } from "./volumeGlLighting.js";
import { routingSystemList, routingSystemPaint, routingSystemRgb } from "./routing/systemStyle.js";
import { VOLUME_GL_FAST_EXTRA_VERTICES, volumeGlFastMesh } from "./volumeGlFastLight.js";
import { drawFont } from "./render.js";

/** Копия three.js рядом со страницей (`web/vendor/three/`, версия — в README там же). */
export const VOLUME_GL_MODULE = "./vendor/three/three.module.min.js";

/**
 * Ближняя плоскость кадра — **та же, что у запасного рисовальщика**
 * (`VOLUME_NEAR_MM`, 80 мм). Она была 500 мм снаружи, и в свободном полёте
 * стена или потолок исчезали раньше, чем человек успевал подлететь: за ними
 * открывалось небо или пустота. Одна мера на оба рисовальщика, чтобы кадр не
 * расходился при переключении галки.
 */
export const VOLUME_GL_NEAR = VOLUME_NEAR_MM * VOLUME_MESH_SCALE;

/**
 * Ступени подробности теней — отметка «Тени» в параметрах объёма (правка
 * 2026-12-05). Число — сколько источников получает **собственную карту теней**;
 * остальные лампы и ленты светят дополняющим шейдером (`volumeGlLighting.js`).
 * «Подробно» покрывает все источники обычной квартиры: после слияния соседних
 * ламп (`volumeMeshLampJoin`) их десятки, а не сотни. `near` — карта первых
 * двух конусов, `spot` — остальных, `point` — точечных. Меньше карта — дешевле
 * память и кадр; на слабом ноутбуке человек выбирает ступень пониже.
 *
 * **Почему у всех ступеней не больше четырнадцати источников с тенью**
 * (проверено кадром 2026-12-05): у видеокарты 16 текстурных блоков на весь
 * шейдерный проход, из них одну занимает таблица комнатного света. Четырнадцать
 * карт плюс таблица — пятнадцать, ещё есть запас; на шестнадцатом источнике
 * шейдер перестаёт собираться, и кадр теряет все сплошные поверхности разом
 * (видны только светящиеся тела и прозрачные вещи). Это предел любого
 * WebGL2-устройства, поэтому ступени безопасны везде. Больше источников со
 * своей тенью можно получить, только убрав таблицу света или часть карт.
 *
 * `total` — общий предел карт, `spots` и `points` — сколько каждого вида
 * разрешено при запасе. Неиспользованные карты точек достаются конусам: в
 * квартире почти весь свет — потолочный, и ступень «подробно» так получает до
 * четырнадцати конусов вместо восьми. Раскладку считает `volumeGlShadowPlan`.
 */
export const VOLUME_GL_SHADOW_LEVELS = Object.freeze({
  // «Авто» — не ступень, а просьба выбрать её по замеру кадра (см. draw):
  // первые кадры идут на умолчании, затем ступень фиксируется до перезапуска.
  auto: { spots: 14, points: 6, total: 14, near: 2048, spot: 1024, point: 1024 },
  full: { spots: 14, points: 6, total: 14, near: 2048, spot: 1024, point: 1024 },
  normal: { spots: 12, points: 5, total: 14, near: 1024, spot: 1024, point: 512 },
  fast: { spots: 8, points: 4, total: 12, near: 1024, spot: 512, point: 512 },
});
export const VOLUME_GL_SHADOW_DEFAULT = "full";
/** Сколько первых конусов получают карту `near` — они стоят у глаза и видны крупно. */
export const VOLUME_GL_SHADOWED = 2;
/**
 * Раскладка карт теней по источникам: сколько конусов и точек получит свою
 * карту. Считается по **сырому** списку `volumeMeshLamps` (до слияния соседних
 * ламп): если точек в кадре меньше запаса, их карты достаются конусам — в
 * квартире почти весь свет потолочный. Слияние потом только уменьшит число —
 * лишние источники просто останутся с нулевой силой.
 */
export function volumeGlShadowPlan(level, lamps = []) {
  let down = 0;
  let up = 0;
  for (const item of lamps || []) {
    if (!item || item.line) continue;
    if (item.down) down += 1;
    else up += 1;
  }
  const points = Math.min(level.points, up);
  const spots = Math.min(level.spots, down, level.total - points);
  return { spots, points };
}
/** Ступень по имени; неизвестное имя — умолчание (как у фона). */
export function volumeGlShadowLevel(name) {
  return VOLUME_GL_SHADOW_LEVELS[name] || VOLUME_GL_SHADOW_LEVELS[VOLUME_GL_SHADOW_DEFAULT];
}

let volumeGlPromise = null;

/**
 * Библиотека: одна загрузка на вкладку. Не загрузилась — `null`, и это ответ,
 * а не ошибка: окно рисует прежним способом.
 */
export function volumeGlLoad() {
  if (!volumeGlPromise) {
    const path = VOLUME_GL_MODULE;
    volumeGlPromise = import(path).then(
      (module) => (module && module.WebGLRenderer ? module : null),
      () => null,
    );
  }
  return volumeGlPromise;
}

const volumeGlMix = (a, b, share) => a.map((value, at) => value + (b[at] - value) * share);
const VOLUME_GL_SKY = { day: [223, 233, 245], evening: [242, 201, 168], night: [143, 160, 216] };
const VOLUME_GL_LAND = { day: [139, 133, 119], evening: [107, 90, 80], night: [42, 47, 69] };
const VOLUME_GL_SUN = { high: [255, 244, 214], low: [255, 154, 90] };
/** Сила лунного света: пятна луны в запасном рисовальщике — 0,6 от солнца. */
const VOLUME_GL_MOON_GAIN = 0.9;

/** Три ступени суток одним числом `day` (1 — день, 0 — ночь), как у неба кадра. */
function volumeGlDayRgb(table, day) {
  return day > 0.5 ? volumeGlMix(table.evening, table.day, (day - 0.5) * 2) : volumeGlMix(table.night, table.evening, day * 2);
}

/**
 * Рисовальщик. `THREE` — загруженная библиотека. Бросает, если WebGL у
 * браузера нет: окно ловит и остаётся на прежней отрисовке.
 */
export function volumeGlMake(THREE) {
  const S = VOLUME_MESH_SCALE;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Карты теней обновляются отдельно у каждого источника. Изменение одной
  // лампы не должно перерисовывать остальные, особенно шесть граней куба
  // каждой точечной лампы. Нулевая сила сама по себе Three.js не останавливает.
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(1);
  const canvas = renderer.domElement;
  let lost = false;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
  });

  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, VOLUME_GL_NEAR, 2500);

  const surface = { vertexColors: true, roughness: 0.95, metalness: 0, shadowSide: THREE.FrontSide };
  const mats = {
    // Тень бросает **лицо** грани (`shadowSide`), а не изнанка, как библиотека
    // делает по умолчанию: у стены в десять сантиметров изнанка — это уже
    // поверхность соседней комнаты, и свет сочился на неё по краям проёмов и
    // у подножия стен (дефект заказчика: «свет через стены проходит… ещё и на
    // соседние стены падает»).
    // Обе стороны — как у запасного рисовальщика: в свободном полёте камера
    // подлетает к стене снаружи и проходит сквозь неё, и односторонняя грань
    // оставляла бы за собой небо или пустоту. Тень по-прежнему бросает лицо
    // (`shadowSide`), иначе свет сочился бы через стену в соседнюю комнату.
    solid: new THREE.MeshStandardMaterial({ ...surface, side: THREE.DoubleSide }),
    // Потолок и полотна имеют отдельный треугольник для каждой видимой стороны.
    oriented: new THREE.MeshStandardMaterial({ ...surface, side: THREE.FrontSide }),
    clear: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
    line: new THREE.LineBasicMaterial({ vertexColors: true }),
    // Светящееся (тело горящей лампы, диод, экран) и накладки кадра — без света
    // и без тональной кривой: цвет тот, что назван.
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }),
    over: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, toneMapped: false }),
    overClear: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false }),
    // Прозрачная вещь тени не рисует (её нет в сплошной сетке), но тень
    // **отбрасывать должна**: в запасном рисовальщике габарит вещи остаётся
    // преграждением свету независимо от прозрачности. Эта сетка в цветовой
    // проход не пишет ничего, а в карту теней попадает.
    shadowOnly: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    // Свет неба из окон (правка 2026-12-05): мягкое пятно на полу/стене от
    // окна, как `skyDecals` запасного рисовальщика. Складывается с освещением,
    // поэтому аддитивное; цвет — небо, не краска грани.
    window: new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    }),
    overLine: new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }),
    // Земля плиты — только тень: сама земля нарисована фоном, и свой цвет у
    // плиты дал бы светлый прямоугольник вокруг дома.
    land: new THREE.ShadowMaterial({ opacity: 0.32 }),
  };

  const roomLighting = volumeGlLightingMake(THREE, mats.solid);
  mats.oriented.onBeforeCompile = mats.solid.onBeforeCompile;
  // **Туман на стекле и тюле** (правка 2026-12-05): прозрачные грани на улице
  // тонут в тумане тем же правилом, что сплошные. Признак `aOutside` несут
  // обе сетки; материал делит uniform'ы тумана с основным (`roomLighting`).
  mats.clear.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, roomLighting.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aOutside;\nvarying vec3 vLightPoint;\nvarying float vOutside;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLightPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvOutside = aOutside;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 fogColor;\nuniform float fogShare;\nuniform float fogMm;\nvarying vec3 vLightPoint;\nvarying float vOutside;")
      .replace(
        "#include <dithering_fragment>",
        [
          "if (vOutside > 0.5 && fogShare > 0.0001) {",
          "  float fogDistance = length(cameraPosition - vLightPoint) * 1000.0;",
          "  float fogAmount = fogShare * (1.0 - exp(-fogDistance / max(fogMm, 1.0)));",
          "  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(fogAmount, 0.0, 1.0));",
          "}",
          "#include <dithering_fragment>",
        ].join("\n"),
      );
  };
  let roomIndex = new Map();
  let roomBases = new Map();

  // **Мягкая тень под вещью** (правка 2026-12-05): под шкафом, диваном и
  // стойкой появляется тёмное пятно, и мебель перестаёт «висеть». Текстура
  // рисуется в данных, а не на холсте: рисовальщик собирается и в Node, где
  // DOM нет. Четырёхугольник лежит на полу на полтора миллиметра выше и не
  // пишет глубину; на ходьбу, щелчок и старый рисовальщик не влияет.
  function contactTexture() {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = ((x + 0.5) / size) * 2 - 1;
        const dy = ((y + 0.5) / size) * 2 - 1;
        const d = Math.min(1, Math.hypot(dx, dy));
        const at = (y * size + x) * 4;
        data[at + 3] = Math.round(255 * Math.pow(1 - d, 1.7));
      }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
  }
  const contactMaterial = new THREE.MeshBasicMaterial({
    map: contactTexture(),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    opacity: 0.52,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const contact = new THREE.Mesh(new THREE.BufferGeometry(), contactMaterial);
  contact.name = "contact";
  contact.renderOrder = 2;

  // **Ореол лампы** (правка 2026-12-05): мягкое тёплое пятно вокруг горящего
  // источника — его видно, когда лампа светит в кадр. Один материал на все
  // спрайты: цвет ореола тёплый, как у лампы, а сила — общая.
  function haloTexture() {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = ((x + 0.5) / size) * 2 - 1;
        const dy = ((y + 0.5) / size) * 2 - 1;
        const d = Math.min(1, Math.hypot(dx, dy));
        const at = (y * size + x) * 4;
        data[at] = 255;
        data[at + 1] = 224;
        data[at + 2] = 176;
        data[at + 3] = Math.round(255 * Math.pow(1 - d, 2.2));
      }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }
  const haloMaterial = new THREE.SpriteMaterial({
    map: haloTexture(),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    opacity: 0.38,
    color: 0xffffff,
  });
  const haloGroup = new THREE.Group();
  haloGroup.name = "halo";
  const haloSprites = [];
  for (let at = 0; at < VOLUME_GL_SHADOW_LEVELS.full.spots + VOLUME_GL_SHADOW_LEVELS.full.points; at += 1) {
    const sprite = new THREE.Sprite(haloMaterial);
    sprite.visible = false;
    haloSprites.push(sprite);
    haloGroup.add(sprite);
  }

  const empty = () => new THREE.BufferGeometry();
  const geometry = (data, size) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.BufferAttribute(data.pos, 3));
    if (data.nor) out.setAttribute("normal", new THREE.BufferAttribute(data.nor, 3));
    if (data.tag) out.setAttribute("aRoom", new THREE.BufferAttribute(data.tag, 1));
    if (data.tagOther) out.setAttribute("aRoomOther", new THREE.BufferAttribute(data.tagOther, 1));
    if (data.outside) out.setAttribute("aOutside", new THREE.BufferAttribute(data.outside, 1));
    if (data.finish) out.setAttribute("aFinish", new THREE.BufferAttribute(data.finish, 1));
    out.setAttribute("aFastLight", new THREE.BufferAttribute(data.fast || new Float32Array(data.pos.length / 3), 1));
    out.setAttribute("color", new THREE.BufferAttribute(data.col, size));
    return out;
  };
  const swap = (node, next) => {
    node.geometry.dispose();
    node.geometry = next;
    node.visible = next.getAttribute("position") !== undefined && next.getAttribute("position").count > 0;
  };

  const solid = new THREE.Mesh(empty(), mats.solid);
  solid.castShadow = true;
  solid.receiveShadow = true;
  const oriented = new THREE.Mesh(empty(), mats.oriented);
  oriented.castShadow = true;
  oriented.receiveShadow = true;
  // **Прозрачные грани — по одной сетке на предмет** (правка 2026-12-05):
  // буфер глубины не разводит их порядок, а три.js сортирует прозрачные
  // объекты по дальности. Одна общая сетка смешивала бы два предмета друг за
  // другом в порядке записи; сетка на вещь/штору возвращает порядок.
  const glassGroup = new THREE.Group();
  glassGroup.name = "glass";
  let glassMeshes = [];
  // Тень прозрачных вещей — отдельной невидимой сеткой (см. mats.shadowOnly).
  const clearShadow = new THREE.Mesh(empty(), mats.shadowOnly);
  clearShadow.castShadow = true;
  // Свет неба из окон — отдельной аддитивной сеткой поверх сцены.
  const windowLight = new THREE.Mesh(empty(), mats.window);
  windowLight.renderOrder = 1;
  // Тела светильников тени не бросают (дефект заказчика: «свет от люстры
  // неверно рассчитывается, откуда там такая тень?»): источник стоит внутри
  // самого светильника, и его плафоны закрывали бы от него полкомнаты.
  const fixtures = new THREE.Mesh(empty(), mats.solid);
  fixtures.receiveShadow = true;
  const land = new THREE.Mesh(empty(), mats.land);
  land.receiveShadow = true;
  const lines = new THREE.LineSegments(empty(), mats.line);
  const led = new THREE.Mesh(empty(), mats.glow);
  led.renderOrder = 1;
  const glow = new THREE.Mesh(empty(), mats.glow);
  glow.renderOrder = 1;
  const overSolid = new THREE.Mesh(empty(), mats.over);
  overSolid.renderOrder = 3;
  const overClear = new THREE.Mesh(empty(), mats.overClear);
  overClear.renderOrder = 4;
  const overLines = new THREE.LineSegments(empty(), mats.overLine);
  overLines.renderOrder = 5;
  const routingMaterial = new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, depthTest: false, transparent: true, opacity: .9 });
  const routingLines = new THREE.LineSegments(empty(), routingMaterial);
  routingLines.renderOrder = 6;
  // Кабели соседних помещений — полупрозрачно: линии за стеной не сливаются
  // с линиями текущей комнаты и остаются узнаваемыми по цвету системы.
  const routingFadeMaterial = new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, depthTest: false, transparent: true, opacity: .22 });
  const routingFadeLines = new THREE.LineSegments(empty(), routingFadeMaterial);
  routingFadeLines.renderOrder = 6;
  // Ореолы выбора и ошибки — отдельный слой: они не подменяют цвет системы.
  const routingHaloMaterial = new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, depthTest: false, transparent: true, opacity: .5 });
  const routingHaloLines = new THREE.LineSegments(empty(), routingHaloMaterial);
  routingHaloLines.renderOrder = 7;
  // Выделенная линия — одна настоящая толстая линия, а не пучок сдвинутых
  // линий рядом: тот пучок на потолке расползался в «кучу линий». Ширина
  // задаётся в точках экрана, как у настоящей толстой линии: у WebGL нет
  // `lineWidth`, а мировая труба на масштабе плана остаётся волоском.
  const routingPickedMaterial = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(0xffc21a) },
      opacity: { value: 0.95 },
      halfWidth: { value: 5 },
      resolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: `
      uniform vec2 resolution;
      uniform float halfWidth;
      attribute vec3 other;
      attribute float side;
      void main() {
        vec4 pa = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 pb = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
        vec2 na = pa.xy / max(pa.w, 0.000001);
        vec2 nb = pb.xy / max(pb.w, 0.000001);
        vec2 dir = (nb - na) * resolution;
        float len = length(dir);
        vec2 unit = len > 0.000001 ? dir / len : vec2(0.0, 1.0);
        vec2 normal = vec2(-unit.y, unit.x) * 2.0 / resolution;
        vec4 p = pa;
        p.xy += normal * side * halfWidth * pa.w;
        gl_Position = p;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      void main() { gl_FragColor = vec4(color, opacity); }`,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const routingPicked = new THREE.Mesh(new THREE.BufferGeometry(), routingPickedMaterial);
  routingPicked.renderOrder = 8;
  routingPicked.frustumCulled = false;
  routingPicked.visible = false;
  world.add(solid, oriented, fixtures, land, contact, haloGroup, glassGroup, clearShadow, windowLight, lines, led, glow, overSolid, overClear, overLines, routingLines, routingFadeLines, routingHaloLines, routingPicked);
  // Потолочные распредкоробки — настоящие корпуса с крышкой и подписью,
  // а не крестик узла: по ведомости объекта у каждой есть габарит.
  const routingBoxGroup = new THREE.Group();
  routingBoxGroup.renderOrder = 5;
  world.add(routingBoxGroup);
  const routingBoxTextures = new Map();
  function routingBoxTexture(label) {
    if (routingBoxTextures.has(label)) return routingBoxTextures.get(label);
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext("2d");
    // Надпись — прямо на нижней крышке: тёмные буквы по белому корпусу,
    // прозрачный фон показывает саму крышку.
    ctx.clearRect(0, 0, 512, 128);
    ctx.fillStyle = "#243247";
    ctx.font = drawFont(64, 700);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, 256, 66, 470);
    const texture = new THREE.CanvasTexture(canvas);
    routingBoxTextures.set(label, texture);
    return texture;
  }
  let routingBoxesWas = null;
  let routingBoxesScene = null;
  function routingBoxesMesh(overlay, scene) {
    if (routingBoxesWas === overlay && routingBoxesScene === scene) return;
    routingBoxesWas = overlay;
    routingBoxesScene = scene;
    for (const child of [...routingBoxGroup.children]) {
      routingBoxGroup.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
    const nodes = new Map((overlay?.nodes || []).map(node => [node.id, node]));
    for (const box of overlay?.boxes || []) {
      const node = nodes.get(box.nodeId);
      if (!node?.point) continue;
      const point = node.point;
      // Коробка висит на потолке комнаты, а не в пустоте на высоте трассы:
      // верх — нижняя поверхность потолка, крышка и надпись — снизу.
      const room = scene ? scene.rooms || [] : [];
      const roomKey = scene ? volumeRoomKeyAt(scene, point) : null;
      const roomRow = room.find(row => row.roomId === roomKey);
      const ceilingMm = roomRow?.heightKnown && Number.isFinite(roomRow.heightMm) ? roomRow.heightMm : point.z;
      const topMm = Math.min(point.z, ceilingMm) - 1;
      const lidHeightMm = Math.max(4, box.heightMm * 0.1);
      const bodyHeightMm = box.heightMm - lidHeightMm;
      const center = (routingX, routingY, routingZ) => new THREE.Vector3(routingX * S, routingZ * S, routingY * S);
      const body = new THREE.Mesh(new THREE.BoxGeometry(box.widthMm * S, bodyHeightMm * S, box.depthMm * S),
        new THREE.MeshBasicMaterial({ color: 0xf4f2ec }));
      body.position.copy(center(point.x, point.y, topMm - bodyHeightMm / 2));
      const lid = new THREE.Mesh(new THREE.BoxGeometry(box.widthMm * 1.05 * S, lidHeightMm * S, box.depthMm * 1.05 * S),
        new THREE.MeshBasicMaterial({ color: 0xffffff }));
      lid.position.copy(center(point.x, point.y, topMm - bodyHeightMm - lidHeightMm / 2));
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry),
        new THREE.LineBasicMaterial({ color: 0x66727f }));
      outline.position.copy(body.position);
      routingBoxGroup.add(body, lid, outline);
      if (box.label) {
        const labelWidthMm = Math.min(box.widthMm * 0.85, 220);
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(labelWidthMm * S, (labelWidthMm / 4) * S),
          new THREE.MeshBasicMaterial({
            map: routingBoxTexture(box.label), transparent: true, depthWrite: false, side: THREE.DoubleSide,
          }));
        plane.position.copy(center(point.x, point.y, topMm - box.heightMm - 0.4));
        plane.rotation.x = Math.PI / 2;
        routingBoxGroup.add(plane);
      }
    }
  }
  let routingWas = null;
  let routingWasScene = null;
  // Лента выделенной линии: вершины несут направление (other) и сторону,
  // ширина задаётся в шейдере в точках экрана. На стыке рёбер вставляется
  // веер из двух треугольников — угол закругляется митером, а не сходится
  // клином к вершине. Точки приходят в миллиметрах и раскладываются в оси
  // сцены так же, как обычные линии трасс: (x, z вверх, y).
  function routingPickedMesh(points) {
    const scenePoints = points.map(p => ({ x: p.x * S, y: p.z * S, z: p.y * S }));
    const positions = [];
    const others = [];
    const sides = [];
    const indices = [];
    // Пара «вход» (other = предыдущая) и «выход» (other = следующая): сторона
    // подобрана так, что смещение от ребра совпадает у обоих его концов.
    const vertex = (point, other, side) => {
      positions.push(point.x, point.y, point.z);
      others.push(other.x, other.y, other.z);
      sides.push(side);
      return positions.length / 3 - 1;
    };
    const entry = []; // индексы пар «вход» каждой точки
    const exit = []; // индексы пар «выход» каждой точки
    for (let i = 0; i < scenePoints.length; i += 1) {
      const point = scenePoints[i];
      const previous = i > 0 ? scenePoints[i - 1] : null;
      const next = i < scenePoints.length - 1 ? scenePoints[i + 1] : null;
      entry.push(previous ? [vertex(point, previous, -1), vertex(point, previous, 1)] : null);
      exit.push(next ? [vertex(point, next, 1), vertex(point, next, -1)] : null);
      if (previous && next) {
        // Веер на повороте: заполняет угол между кромками, на прямой он
        // вырождается — лента остаётся ровной полосой.
        const [inA, inB] = entry[i], [outA, outB] = exit[i];
        indices.push(inA, inB, outA, outB, outA, inB);
      }
    }
    for (let i = 0; i < scenePoints.length - 1; i += 1) {
      if (!exit[i] || !entry[i + 1]) continue;
      const [outA, outB] = exit[i], [inA, inB] = entry[i + 1];
      indices.push(outA, outB, inA, outB, inB, inA);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("other", new THREE.Float32BufferAttribute(others, 3));
    geometry.setAttribute("side", new THREE.Float32BufferAttribute(sides, 1));
    geometry.setIndex(indices);
    return { geometry, empty: !indices.length };
  }
  function routingMesh(overlay, scene) {
    if (routingWas === overlay && routingWasScene === scene) return;
    routingWas = overlay;
    routingWasScene = scene;
    routingBoxesMesh(overlay, scene);
    const near = { pos: [], col: [] };
    const fade = { pos: [], col: [] };
    const haloPos = [];
    const haloCol = [];
    const edge = (a,b,color,list = near) => { for (const p of [a,b]) { list.pos.push(p.x*S,p.z*S,p.y*S); list.col.push(...color); } };
    const along = (a,b,t) => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
    // Общий путь разных систем — чередование цвета вдоль отрезка: пучок
    // читается, но каждому кабелю не выдумывается отдельная трасса.
    const striped = (a,b,colors,list) => {
      const parts=Math.max(2,Math.min(24,Math.round(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/250)));
      for(let i=0;i<parts;i++)edge(along(a,b,i/parts),along(a,b,(i+1)/parts),colors[i%colors.length],list);
    };
    // Резерв — штрих с просветами, а не сплошная линия.
    const dashed = (a,b,color,list) => {
      const parts=Math.max(4,Math.min(24,Math.round(Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)/250)));
      for(let i=0;i<parts;i++)if(i%3!==2)edge(along(a,b,i/parts),along(a,b,(i+1)/parts),color,list);
    };
    // Выделенная линия не рисуется вторым слоем линий: её тело — лента
    // (routingPicked), собранная из точек выбранных сегментов. Цвет — самой
    // линии: выделение делает её толще, а не подменяет системой цвет.
    const pickedPoints = [];
    let pickedRgb = null;
    for (const segment of overlay?.segments || []) {
      const systems=routingSystemList(segment.systems || []);
      const colors=(systems.length?systems:[null]).map(system=>routingSystemRgb(routingSystemPaint(system),"glow"));
      const reserve=segment.reserve===true;
      const errors=(segment.issues || []).includes("error");
      const list=segment.foreign ? fade : near;
      for (let i=1;i<segment.points.length;i++) {
        const a=segment.points[i-1],b=segment.points[i];
        if(reserve){for(const color of colors)dashed(a,b,color.map(value=>value*.6),list);}
        else if(colors.length>1)striped(a,b,colors,list);
        else edge(a,b,colors[0],list);
        // Ореол ошибки — низко над линией, чтобы не спорить с самим путём.
        if(segment.selected){
          if (!pickedRgb && colors[0]) pickedRgb = colors[0];
          const last = pickedPoints.at(-1);
          if (!last || Math.hypot(last.x-a.x,last.y-a.y,last.z-a.z) > 1e-6) pickedPoints.push(a);
          pickedPoints.push(b);
        }
        else if(errors)edge({...a,y:a.y+18},{...b,y:b.y+18},[.85,.1,.12],{pos:haloPos,col:haloCol});
      }
    }
    for (const node of overlay?.nodes || []) {
      const p=node.point, r=node.kind === "ledFeed" ? 45 : node.kind === "junction" ? 70 : 100;
      const color=node.kind === "junction" ? [.62,.14,.48] : node.kind === "ledFeed" ? [.9,.35,.1] : [.55,.2,.9];
      edge({...p,x:p.x-r},{...p,x:p.x+r},color);
      edge({...p,y:p.y-r},{...p,y:p.y+r},color);
      edge({...p,z:p.z-r},{...p,z:p.z+r},color);
    }
    swap(routingLines,geometry({pos:new Float32Array(near.pos),col:new Float32Array(near.col)},3));
    swap(routingFadeLines,geometry({pos:new Float32Array(fade.pos),col:new Float32Array(fade.col)},3));
    swap(routingHaloLines,geometry({pos:new Float32Array(haloPos),col:new Float32Array(haloCol)},3));
    const picked = routingPickedMesh(pickedPoints);
    routingPicked.geometry.dispose();
    routingPicked.geometry = picked.geometry;
    routingPicked.visible = !picked.empty;
    if (pickedRgb) routingPickedMaterial.uniforms.color.value.setRGB(pickedRgb[0], pickedRgb[1], pickedRgb[2]);
  }

  const hemi = new THREE.HemisphereLight(0xdfe9f5, 0x8b8577, 1);
  const sun = new THREE.DirectionalLight(0xfff4d6, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.05;
  world.add(hemi, sun, sun.target);
  // Потолочные светят вниз конусом (иначе на потолке у каждого — пересвеченное
  // пятно), настенные и напольные — во все стороны.
  //
  // **Набор источников собирается под ступень и раскладку карт** (правка
  // 2026-12-05): число источников в шейдере постоянно, пока они не меняются,
  // поэтому смена ступени или раскладки пересобирает оснастку целиком, а не
  // каждый кадр. Прежний набор освобождает и карты теней — память не копится.
  const spots = [];
  const points = [];
  let shadowLevel = "";
  // **«Авто»** (правка 2026-12-05): первые кадры меряются, затем ступень
  // фиксируется до перезапуска рисовальщика. 24 кадра — чтобы первый тяжёлый
  // кадр со сборкой карт не решал за всех; 30/18 мс — границы «быстро» и
  // «обычно». Ступень выбирается один раз и не скачет под человеком.
  let autoFrames = 0;
  let autoCost = 0;
  let autoPicked = "";
  const autoShadowPick = () => autoPicked || VOLUME_GL_SHADOW_DEFAULT;
  function autoShadowMeasure(ms) {
    if (autoPicked) return;
    autoFrames += 1;
    autoCost += ms;
    if (autoFrames < 24) return;
    const avg = autoCost / autoFrames;
    autoPicked = avg > 30 ? "fast" : avg > 18 ? "normal" : "full";
  }
  function shadowRig(level, plan) {
    const key = level.near + "/" + level.spot + "/" + level.point;
    // Погашенные карты сохраняются; рост пула не уничтожает готовые карты
    // остальных ламп. При перераспределении общего бюджета освобождаем лишь
    // лишние хвостовые слоты, при смене качества — весь прежний набор.
    const release = (nodes, keep) => {
      for (const node of nodes.splice(keep)) {
        world.remove(node);
        if (node.isSpotLight) world.remove(node.target);
        node.dispose();
      }
    };
    if (shadowLevel !== key) {
      release(spots, 0);
      release(points, 0);
      shadowLevel = key;
    } else if (spots.length >= plan.spots && points.length >= plan.points) return;
    if (Math.max(spots.length, plan.spots) + Math.max(points.length, plan.points) > level.total) {
      release(spots, plan.spots);
      release(points, plan.points);
    }
    for (let at = spots.length; at < plan.spots; at += 1) {
      const lamp = new THREE.SpotLight(0xffe6c4, 0, 0, VOLUME_GL_SPOT_ANGLE, 0.9, 2);
      lamp.castShadow = true;
      lamp.shadow.autoUpdate = false;
      lamp.shadow.needsUpdate = false;
      // Ближним — карта подробнее, остальным хватает меньше.
      const size = at < VOLUME_GL_SHADOWED ? level.near : level.spot;
      lamp.shadow.mapSize.set(size, size);
      // Запас побольше: под скользящим светом стена шла рябью (дефект заказчика).
      lamp.shadow.bias = -0.003;
      lamp.shadow.normalBias = 0.03;
      lamp.shadow.camera.near = 0.05;
      lamp.shadow.camera.far = 12;
      world.add(lamp, lamp.target);
      spots.push(lamp);
    }
    for (let at = points.length; at < plan.points; at += 1) {
      const lamp = new THREE.PointLight(0xffe6c4, 0, 0, 2);
      lamp.castShadow = true;
      lamp.shadow.autoUpdate = false;
      lamp.shadow.needsUpdate = false;
      lamp.shadow.mapSize.set(level.point, level.point);
      lamp.shadow.bias = -0.003;
      lamp.shadow.normalBias = 0.03;
      lamp.shadow.camera.near = 0.05;
      lamp.shadow.camera.far = 14;
      world.add(lamp);
      points.push(lamp);
    }
  }
  // Погашенные источники сохраняют карту: повторное включение не меняет
  // геометрию тени. Смена сцены инвалидирует её через sceneStamp.
  const shadowKeys = new WeakMap();
  for (const node of [...spots, ...points, sun]) {
    node.shadow.autoUpdate = false;
    node.shadow.needsUpdate = false;
  }

  let sceneWas = null;
  let fastLightOn = false;
  let sceneStamp = 0;
  // Открытые границы помещений этой сцены — для клина света в соседнюю комнату.
  let lampWays = [];
  let litFaces = [];
  let glowKey = "";
  let overWas = null;
  let triangles = 0;
  let sizeKey = "";

  const linearRgb = (color, rgb) => color.setRGB(volumeMeshLinear(rgb[0] / 255), volumeMeshLinear(rgb[1] / 255), volumeMeshLinear(rgb[2] / 255));

  /** Прозрачность грани — то же правило, что в `volumeMeshBuild`. */
  function glassAlpha(face) {
    if (face.clear) return typeof face.alpha === "number" ? face.alpha : 0.4;
    return typeof face.alpha === "number" ? face.alpha : 1;
  }

  /**
   * Грань снаружи дома — правило то же, что у запасного рисовальщика
   * (`volume/frame.js`). По нему топятся туманом и сплошные, и прозрачные
   * грани (правка 2026-12-05: стекло на улице тоже должно тонуть).
   */
  const volumeGlOutside = (face) => !face.room && !face.sides && !face.led && face.decal === undefined && !face.lit;

  let windowWas = null;
  /**
   * Свет неба из окон: кольца `volumeWindowDecals` (они не зависят от часа) и
   * доля неба на окно (`windows`). Строится заново только когда сменились
   * декали сцены или сила окон — не на каждый кадр.
   */
  function windowLightMesh(decals, windows) {
    let key = decals ? "d" + decals.size : "";
    if (decals && windows) {
      for (const [id, share] of windows) key += "|" + id + ":" + Math.round((Number(share) || 0) * 100);
    }
    if (key === windowWas) return;
    windowWas = key;
    const faces = [];
    for (const [host, rings] of decals || []) {
      for (const ring of rings || []) {
        const strength = windows && ring.markId ? windows.get(ring.markId) : 0;
        const alpha = (Number(ring.alpha) || 0) * (Number(strength) || 0);
        if (!(alpha > 0.01) || !ring.p || ring.p.length < 3) continue;
        faces.push({ p: ring.p, n: ring.n || host.n, rgb: [206, 224, 255], alpha, clear: true });
      }
    }
    const data = volumeMeshBuild(faces, { alpha: (face) => face.alpha, lift: () => 0.8 });
    swap(windowLight, geometry(data.clear, 4));
  }

  /** Пересобрать прозрачные сетки: по одной на вещь, метку или прочее стекло. */
  function glassMeshBuild(scene) {
    for (const node of glassMeshes) {
      glassGroup.remove(node);
      node.geometry.dispose();
    }
    glassMeshes = [];
    const groups = new Map();
    for (const face of scene.faces || []) {
      if (!face || face.line || !face.p || face.p.length < 3) continue;
      if (!(glassAlpha(face) < 1)) continue;
      const key = face.thing !== null && face.thing !== undefined && face.thing !== false
        ? "t" + face.thing
        : face.markId
          ? "m" + face.markId
          : face.clear === "sheer"
            ? "s" + (face.markId || "0")
            : "x";
      let list = groups.get(key);
      if (!list) groups.set(key, (list = []));
      list.push(face);
    }
    for (const faces of groups.values()) {
      const data = volumeMeshBuild(faces, { alpha: glassAlpha, outside: volumeGlOutside });
      const node = new THREE.Mesh(empty(), mats.clear);
      node.renderOrder = 2;
      node.geometry = geometry(data.clear, 4);
      node.visible = node.geometry.getAttribute("position") !== undefined && node.geometry.getAttribute("position").count > 0;
      if (node.visible) glassGroup.add(node);
      glassMeshes.push(node);
    }
  }

  function sceneMesh(scene) {
    windowWas = null;
    // Диоды и шкалы светятся всегда своим цветом; картинка экрана — только у
    // работающего прибора. Остальное — тело под светом.
    const isScreen = (face) => face.art === "screen";
    const isLand = (face) => face.layer === VOLUME_LAYER_BASE && face.flat === true;
    const isLed = (face) => Boolean(face.led) && !face.line && !isScreen(face);
    // Грани в одной плоскости разводятся выносом: вещи — по своему номеру,
    // фигуры полотна — по порядку записи (дефект заказчика: «на телевизоре
    // картинка артефактами идёт… или там, где плоскости пересекаются»).
    const art = volumeMeshArtLift();
    // Светильник — метка, у которой есть тело, способное светиться.
    const shining = new Set();
    for (const face of scene.faces) if (face.lit && face.markId && !face.art) shining.add(face.markId);
    const isFixture = (face) => Boolean(face.markId) && shining.has(face.markId) && !face.line && !(face.clear || face.alpha < 1);
    // Номера помещений для света лент: ключ помещения → 1, 2, 3…
    roomIndex = new Map();
    roomBases = new Map();
    // В стопке scene.rooms принадлежит своему этажу, а грани всех полов уже
    // находятся на мировой высоте и носят общий ключ двусветного помещения.
    for (const face of scene.faces) {
      if (!face.room || face.markId || face.thing || !volumeIsFloor(face) || !face.n || face.n.z < 0.999999) continue;
      const z = Math.min(...face.p.map((point) => point.z));
      if (!roomBases.has(face.room) || z < roomBases.get(face.room)) roomBases.set(face.room, z);
    }
    const roomNumber = (room) => {
      const key = room || null;
      if (!roomIndex.has(key)) roomIndex.set(key, roomIndex.size + 1);
      return roomIndex.get(key);
    };
    const roomOf = (face, sign = 1) => {
      if (face.sides) return roomNumber(face.sides.a);
      const room = sign < 0 && face.backRoom !== undefined ? face.backRoom : face.room;
      if (!room && (face.markId || face.thing)) return 0;
      return roomNumber(room);
    };
    const roomOther = (face) => {
      if (!face.sides) return -1;
      if (face.sides.out) return roomNumber(null);
      return face.sides.a !== face.sides.b ? roomNumber(face.sides.b) : -1;
    };
    // Для both сетка уже выпускает два встречных треугольника. С DoubleSide
    // они спорили на одной глубине за цвет крыши и свет по сторонам двери.
    // У потолка без крыши осталась только нижняя сторона, вид сверху открыт.
    const regularFaces = [];
    const orientedFaces = [];
    for (const face of scene.faces) {
      if (isLed(face) || isScreen(face) || isLand(face) || isFixture(face)) continue;
      const ceiling = volumeIsCeiling(face) && (face.roomOwn === undefined ? face.room : face.roomOwn);
      if ((face.both || ceiling) && !face.line && glassAlpha(face) >= 1) orientedFaces.push(face);
      else regularFaces.push(face);
    }
    const options = {
      tag: roomOf,
      tagOther: roomOther,
      // Плита земли лежит в одной плоскости с полами (в кадре Canvas 2D их
      // разводил ярус): опускается на 4 мм (дефект заказчика: «у одноэтажных
      // объектов пересекаются фон земли и пола»).
      lift: (face) => {
        if (face.layer === VOLUME_LAYER_BASE) return -4;
        if (face.art) return art(face);
        // В стопке свой потолок совпадает с низом плиты этажа выше. Плита
        // может относиться к другой комнате и освещаться иначе: буфер глубины
        // чередовал их полосами. roomOwn отличает свой потолок от плиты
        // (у неё null), включая крашеный потолок и режим «Снять крышу».
        // Миллиметр выноса относится только к сетке, координаты сцены прежние.
        if (face.roomOwn && !face.markId && !face.thing && volumeIsCeiling(face) && face.n && face.n.z < -0.999999) return 1;
        return 0;
      },
      shift: volumeMeshThingShift,
      // Стены, полотна дверей и ворот уходят в пол на 12 см: у их подножия
      // карта теней пропускала полоску света из соседней комнаты.
      sink: (face) => (!face.markId && !face.thing && face.n && Math.abs(face.n.z) < 0.5 && !String(face.doorId || "").startsWith("thing:") ? 120 : 0),
      // Туман погоды — только снаружи дома: правило то же, что у запасного
      // рисовальщика (`volume/frame.js`). Внутри дома тумана нет.
      outside: volumeGlOutside,
    };
    const mesh = volumeMeshBuild(regularFaces, options);
    const directed = volumeMeshBuild(orientedFaces, options);
    if (fastLightOn) {
      let extraVertices = VOLUME_GL_FAST_EXTRA_VERTICES;
      for (const group of [mesh, directed]) {
        const before = group.solid.pos.length;
        group.solid = volumeGlFastMesh(group.solid, { extraVertices });
        extraVertices -= (group.solid.pos.length - before) / 3;
      }
    }
    swap(solid, geometry(mesh.solid, 3));
    swap(oriented, geometry(directed.solid, 3));
    glassMeshBuild(scene);
    // Прозрачные вещи — в карту теней, но не в цвет: тюль и стекло тени не
    // бросают, и эта сетка берёт только тела вещей.
    swap(clearShadow, geometry(volumeMeshBuild(scene.faces, {
      // Тела прозрачных вещей и полотно шторы. Штора гасит прямое солнце и
      // луну (запасной рисовальщик для этого пропускает пятно, если проём
      // закрыт шторой), а стекло и тюль-сетка — нет. Открытая штора здесь
      // собрана у края и бросает лишь узкую тень, а не всё окно.
      keep: (face) => (Boolean(face.thing) && face.clear === true) || face.clear === "sheer",
      alpha: () => 1,
      shift: volumeMeshThingShift,
    }).solid, 3));
    swap(lines, geometry(mesh.lines, 3));
    swap(led, geometry(volumeMeshBuild(scene.faces, { keep: isLed, alpha: () => 1 }).solid, 3));
    swap(fixtures, geometry(volumeMeshBuild(scene.faces, { keep: (face) => isFixture(face) && !isLed(face) && !isScreen(face), tag: roomOf, tagOther: roomOther, shift: volumeMeshThingShift }).solid, 3));
    swap(land, geometry(volumeMeshBuild(scene.faces, { keep: isLand, alpha: () => 1, lift: () => -4 }).solid, 3));
    litFaces = scene.faces.filter((face) => !face.line && (face.lit || isScreen(face)) && face.markId);
    // Проёмы и границы без стены — раз на сцену: по ним дополнительный свет
    // кладёт клин в соседнюю комнату (`volumeGlLightTable`).
    lampWays = volumeLampOpenings(scene);
    triangles = (mesh.solid.pos.length + directed.solid.pos.length + mesh.clear.pos.length) / 9;
    contactMesh(scene);
    glowKey = "";
    // Тень солнца — на весь габарит сцены.
    const b = scene.boundsMm;
    if (b) {
      const reach = Math.max(8, (Math.hypot(b.maxX - b.minX, b.maxY - b.minY) * S) / 2 + 4);
      Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 140 });
      sun.shadow.camera.updateProjectionMatrix();
    }
  }

  /**
   * Мягкие пятна под вещами: по габариту каждой вещи на полу (occluders с
   * низом у пола) — четырёхугольник на 1,5 мм выше пола с радиальной
   * текстурой. Сборка одна на смену сцены, в кадре — один прозрачный вызов.
   */
  function contactMesh(scene) {
    const pos = [];
    const uv = [];
    const index = [];
    let at = 0;
    for (const item of (scene && scene.occluders) || []) {
      const box = item && item.box;
      const base = Number(item && item.bottomMm) || 0;
      if (!box || !(box.maxX > box.minX) || !(box.maxY > box.minY) || base > 5) continue;
      const cx = (box.minX + box.maxX) / 2;
      const cy = (box.minY + box.maxY) / 2;
      const hx = Math.max(70, ((box.maxX - box.minX) / 2) * 1.4);
      const hy = Math.max(70, ((box.maxY - box.minY) / 2) * 1.4);
      const z = base + 1.5;
      pos.push((cx - hx) * S, z * S, (cy - hy) * S, (cx + hx) * S, z * S, (cy - hy) * S, (cx + hx) * S, z * S, (cy + hy) * S, (cx - hx) * S, z * S, (cy + hy) * S);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      index.push(at, at + 1, at + 2, at, at + 2, at + 3);
      at += 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
    geo.setIndex(index);
    contact.geometry.dispose();
    contact.geometry = geo;
    contact.visible = index.length > 0;
  }

  function glowMesh(glowMap) {
    let key = "";
    if (glowMap && glowMap.size > 0 && litFaces.length > 0) {
      for (const [markId, item] of glowMap) {
        key += markId + ":" + Math.round((item.level || 0) * (item.fade === undefined ? 1 : item.fade) * 50) + ":" + (item.rgb || []).join(".") + (item.lamps ? JSON.stringify(item.lamps) : "") + ";";
      }
    }
    if (key === glowKey) return;
    glowKey = key;
    if (!key) {
      swap(glow, empty());
      return;
    }
    const shine = (face) => {
      const item = glowMap.get(face.markId);
      if (!item) return 0;
      // Ламп у устройства несколько (ель): тело горит, пока горит его лампа.
      if (item.lamps && Number.isInteger(face.bulb) && !item.lamps[face.bulb]) return 0;
      const fade = item.fade === undefined ? 1 : item.fade;
      return Math.max(0, Math.min(1, (item.level === undefined ? 1 : item.level) * fade));
    };
    const screen = volumeMeshArtLift();
    const mesh = volumeMeshBuild(litFaces, {
      // Стекло экрана — над телом, фигуры картинки — над стеклом и друг над другом.
      lift: (face) => (face.art === "screen" ? screen(face) : 0.5),
      shift: volumeMeshThingShift,
      keep: (face) => shine(face) > 0.01,
      alpha: () => 1,
      paint: (face) => {
        if (face.art === "screen") return face.rgb;
        const item = glowMap.get(face.markId);
        const share = 0.35 + 0.65 * shine(face);
        const rgb = item.rgb || [255, 240, 196];
        return [0, 1, 2].map((at) => Math.min(255, (face.rgb[at] * 0.25 + rgb[at] * 0.78) * share + face.rgb[at] * (1 - share)));
      },
    });
    swap(glow, geometry(mesh.solid, 3));
  }

  function overMesh(extra) {
    const list = extra && extra.length > 0 ? extra : null;
    const same = list && overWas && list.length === overWas.length && list.every((face, at) => face === overWas[at]);
    if (same || (!list && !overWas)) return;
    overWas = list ? [...list] : null;
    if (!list) {
      swap(overSolid, empty());
      swap(overClear, empty());
      swap(overLines, empty());
      return;
    }
    const mesh = volumeMeshBuild(list);
    swap(overSolid, geometry(mesh.solid, 3));
    swap(overClear, geometry(mesh.clear, 4));
    swap(overLines, geometry(mesh.lines, 3));
  }

  function look(mood, scene) {
    const tint = mood && mood.tint;
    const night = Math.max(0, Math.min(1, (Number(tint && tint.share) || 0) / VOLUME_NIGHT_SHARE));
    const day = 1 - night;
    // **Экспозиция по часу** (правка 2026-12-05): днём 0.9 вместо 1.1 — белые
    // вещи перестают упираться в потолок яркости; ночью 1.15, чтобы комнату
    // было видно. Кривая ACES остаётся: она держит светлые пятна.
    renderer.toneMappingExposure = 0.9 + 0.25 * night;
    // Затенение у пола в стопке этажей выключено: мировая высота там не
    // говорит, где пол своего этажа.
    roomLighting.uniforms.floorAO.value = scene && scene.stackParts ? 0 : 1;
    // Ночью без ламп комната не чёрная: планировку должно быть видно.
    hemi.intensity = 0.45 + (2.1 - 0.45) * day * day;
    // **Погода красит небо** (правка 2026-12-05): тучи, дождь и туман серят не
    // только фон, но и свет — запасной рисовальщик для этого смешивает цвет
    // каждой грани с `tint.rgb` (`volumeWeatherTint`). Здесь тот же сдвиг
    // достаётся полусферному свету, иначе в пасмурный день комнаты оставались
    // светлее и голубее фона. Днём доля погоды — это `share` тона; ночью она
    // уже про ночь, и небо не трогается.
    const weather = day * Math.max(0, Math.min(1, Number(tint && tint.share) || 0));
    const skyRgb = volumeGlDayRgb(VOLUME_GL_SKY, day);
    const landRgb = volumeGlDayRgb(VOLUME_GL_LAND, day);
    const weatherRgb = weather > 0 && tint.rgb && tint.rgb.length === 3 ? tint.rgb : null;
    linearRgb(hemi.color, weatherRgb ? volumeGlMix(skyRgb, weatherRgb, weather) : skyRgb);
    linearRgb(hemi.groundColor, weatherRgb ? volumeGlMix(landRgb, weatherRgb, weather) : landRgb);
    const shadow = mood && mood.shadow;
    const fade = shadow ? Math.max(0, Math.min(1, Number(shadow.fade) || 0)) : 0;
    const rise = shadow ? Number(shadow.rise) || 0 : 0;
    // **Пятна луны** (правка 2026-12-05): днём направленный источник — солнце,
    // ночью — луна. Настоящий направленный свет проходит в комнату сквозь
    // проём и ложится на пол пятном — то же, что запасной рисовальщик рисует
    // `volumeMoonSpotFaces`; второго источника с собственной картой теней не
    // заводится, иначе кадр стоил бы вдвое.
    //
    // **В сумерки светит то светило, что ярче** (продолжение той же правки):
    // пока солнце не село, его `fade` ещё не ноль, и прежде луна не получала
    // направленного света вовсе — пятно пропадало, хотя в запасном
    // рисовальщике солнце и луна складываются. Сравниваем силу, которую дал бы
    // каждый источник, и оставляем один — их сумма всё равно не влезла бы в
    // одну карту теней.
    const moon = mood && mood.moonLight;
    const moonFade = moon ? Math.max(0, Math.min(1, Number(moon.fade) || 0)) : 0;
    const moonRise = moon ? Number(moon.rise) || 0 : 0;
    const high = Math.max(0, Math.min(1, (rise - 4) / 16));
    const sunStrength = rise > 0 ? (1.6 + (3.6 - 1.6) * high) * fade : 0;
    const moonStrength = moonRise > 0 ? VOLUME_GL_MOON_GAIN * moonFade : 0;
    // **Оба светила разом** (правка 2026-12-05): в сумерки солнце и луна могут
    // быть на небе вместе. Второго направленного источника с картой теней не
    // заводится — кадр стоил бы вдвое, — поэтому один источник идёт между ними:
    // сила складывается, а цвет и направление смешиваются по вкладу. Раньше
    // побеждало одно светило, и переход был ступенькой.
    const total = sunStrength + moonStrength;
    if (total > 0) {
      const share = moonStrength / total;
      const b = scene.boundsMm || { minX: 0, maxX: 0, minY: 0, maxY: 0 };
      const cx = ((b.minX + b.maxX) / 2) * S;
      const cz = ((b.minY + b.maxY) / 2) * S;
      const sunAz = ((Number(shadow && shadow.az) || 0) * Math.PI) / 180;
      const sunUp = (Math.max(rise, 3) * Math.PI) / 180;
      const moonAz = ((Number(moon && moon.az) || 0) * Math.PI) / 180;
      const moonUp = (Math.max(moonRise, 3) * Math.PI) / 180;
      const dx = (1 - share) * Math.cos(sunAz) * Math.cos(sunUp) + share * Math.cos(moonAz) * Math.cos(moonUp);
      const dy = (1 - share) * Math.sin(sunUp) + share * Math.sin(moonUp);
      const dz = (1 - share) * Math.sin(sunAz) * Math.cos(sunUp) + share * Math.sin(moonAz) * Math.cos(moonUp);
      const length = Math.hypot(dx, dy, dz) || 1;
      const far = 60;
      sun.intensity = total;
      linearRgb(sun.color, volumeGlMix(volumeGlMix(VOLUME_GL_SUN.low, VOLUME_GL_SUN.high, high), VOLUME_MOON_LIGHT_RGB, share));
      sun.target.position.set(cx, 0, cz);
      sun.position.set(cx + (dx / length) * far, (dy / length) * far, cz + (dz / length) * far);
    } else {
      sun.intensity = 0;
    }
    // Туман погоды: грань снаружи дома топит шейдер по дальности от глаза.
    const fog = mood && mood.tint && mood.tint.fog;
    if (fog) {
      linearRgb(roomLighting.uniforms.fogColor.value, fog.rgb);
      roomLighting.uniforms.fogShare.value = Math.max(0, Math.min(1, Number(fog.share) || 0));
      roomLighting.uniforms.fogMm.value = Math.max(1, Number(fog.mm) || 1);
    } else {
      roomLighting.uniforms.fogShare.value = 0;
    }
  }

  const lampSlots = new WeakMap();
  // Порядок ближайших ламп меняется при ходьбе. Оставляем тот же источник
  // в его GPU-слоте, пока он выбран: иначе простая перестановка двух ламп
  // уничтожает обе готовые карты. Два уровня разрешения конусных карт
  // сохраняются — ближайшие две по-прежнему получают подробные тени.
  function lampSlotItems(nodes, items, detailed) {
    detailed = Math.min(detailed, nodes.length);
    const slots = new Array(nodes.length).fill(null);
    const keyOf = (item) => {
      const shape = volumeGlLampShape(item);
      return [...shape.position, ...shape.target, shape.angle].map(value => value.toFixed(6)).join("|");
    };
    for (const [from, to] of [[0, detailed], [detailed, nodes.length]]) {
      const pending = items.slice(from, to).map((item) => ({ item, key: keyOf(item) }));
      for (let at = from; at < to; at += 1) {
        const match = pending.findIndex((entry) => entry.key === lampSlots.get(nodes[at]));
        if (match >= 0) slots[at] = pending.splice(match, 1)[0];
      }
      for (let at = from; at < to && pending.length; at += 1) {
        if (!slots[at]) slots[at] = pending.shift();
      }
    }
    return slots.map((entry, at) => {
      if (entry) lampSlots.set(nodes[at], entry.key);
      return entry && entry.item;
    });
  }

  function lampsPlace(list, eye, roomLight = null, plan = null) {
    const lamps = list || [];
    const limits = plan || volumeGlShadowPlan(volumeGlShadowLevel(VOLUME_GL_SHADOW_DEFAULT), lamps);
    const pick = volumeMeshLampPick(lamps, eye, { spots: limits.spots, points: limits.points });
    roomLighting.update(pick, volumeMeshRibbonSegments(lamps), roomIndex, roomBases, lampWays, roomLight);
    let haloAt = 0;
    const halo = (shape, power) => {
      const sprite = haloSprites[haloAt];
      haloAt += 1;
      if (!sprite) return;
      sprite.visible = power > 0;
      sprite.position.set(...shape.position);
      const size = 0.2 + Math.min(0.35, Math.sqrt(Math.max(0, power)) * 0.18);
      sprite.scale.set(size, size, 1);
    };
    for (const [nodes, items] of [[spots, pick.spots], [points, pick.points]]) {
      const assigned = lampSlotItems(nodes, items, nodes === spots ? VOLUME_GL_SHADOWED : nodes.length);
      for (let at = 0; at < nodes.length; at += 1) {
        const node = nodes[at];
        const item = assigned[at];
        if (!item) { node.intensity = 0; continue; }
        const shape = volumeGlLampShape(item);
        node.position.set(...shape.position);
        node.intensity = shape.gain * item.power;
        linearRgb(node.color, item.rgb);
        halo(shape, item.power);
        if (node.isSpotLight) {
          node.target.position.set(...shape.target);
          node.angle = shape.angle;
          node.penumbra = shape.penumbra;
        }
      }
    }
    for (; haloAt < haloSprites.length; haloAt += 1) haloSprites[haloAt].visible = false;
  }

  /**
   * Кадр. `frame`: `scene`, `eye` (`{at, yaw, pitch}`), `box`, `ratio`, `mood`
   * (снимок часа), `lamps` (`volumeMeshLamps`), `glow` (карта свечения
   * `volumeLiveLight().glow`), `extra` (грани поверх сцены: выделение,
   * признаки работы).
   * Возвращает холст с картинкой или `null`, если рисовать нечем.
   */
  function draw(frame) {
    if (lost) return null;
    const startedAt = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    const scene = frame.scene;
    if (!scene || scene.empty && !scene.routing?.segments.length && !scene.routing?.nodes.length) return null;
    const width = Math.max(1, Math.round(frame.box.width * frame.ratio));
    const height = Math.max(1, Math.round(frame.box.height * frame.ratio));
    const key = width + "x" + height;
    if (key !== sizeKey) {
      sizeKey = key;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // Как у кадра Canvas 2D: поле зрения меряется по длинной стороне окна.
      const focal = Math.max(width, height) / 2 / Math.tan(((VOLUME_FOV_DEG / 2) * Math.PI) / 180);
      camera.fov = (2 * Math.atan(height / 2 / focal) * 180) / Math.PI;
      camera.updateProjectionMatrix();
    }
    // Толщина выделенной линии — в точках экрана, а не в метрах.
    routingPickedMaterial.uniforms.resolution.value.set(width, height);
    routingPickedMaterial.uniforms.halfWidth.value = 5 * (frame.ratio || 1);
    if (scene !== sceneWas || fastLightOn !== (frame.fastLight === true)) {
      fastLightOn = frame.fastLight === true;
      roomLighting.uniforms.fastLight.value = fastLightOn;
      sceneWas = scene;
      sceneMesh(scene);
      sceneStamp += 1;
    }
    routingMesh(frame.routing || scene.routing || null, scene);
    glowMesh(frame.glow || null);
    windowLightMesh(frame.skyDecals || null, frame.skyWindows || null);
    overMesh(frame.extra || null);
    look(frame.mood, scene);
    const eye = frame.eye;
    const requested = frame.shadows || VOLUME_GL_SHADOW_DEFAULT;
    const level = volumeGlShadowLevel(requested === "auto" ? autoShadowPick() : requested);
    const plan = volumeGlShadowPlan(level, frame.lamps);
    shadowRig(level, plan);
    lampsPlace(frame.lamps, eye.at, frame.roomLight || null, plan);
    // Ближняя плоскость та же, что у запасного рисовальщика (`VOLUME_NEAR_MM`,
    // 80 мм): отодвинутая до 500 мм, она съедала стену или потолок раньше, чем
    // человек успевал подлететь, и в свободном полёте за ней открывалось небо
    // или пустота. Глубины на объекте заказчика хватает: разнесённые плоскости
    // и так поднимаются на доли миллиметра (`volumeMeshThingLift`).
    const near = VOLUME_GL_NEAR;
    if (camera.near !== near) {
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    const yaw = eye.yaw || 0;
    const pitch = eye.pitch || 0;
    const cp = Math.cos(pitch);
    const px = eye.at.x * S;
    const py = eye.at.z * S;
    const pz = eye.at.y * S;
    camera.position.set(px, py, pz);
    // «Вверх» — как у `volumeBasis`: при взгляде отвесно вниз кадр не переворачивается.
    camera.up.set(-Math.sin(pitch) * Math.cos(yaw), cp, -Math.sin(pitch) * Math.sin(yaw));
    camera.lookAt(px + Math.cos(yaw) * cp, py + Math.sin(pitch), pz + Math.sin(yaw) * cp);
    // Цвет и сила карту глубины не меняют. Направление и угол конуса —
    // меняют, даже если источник остался на прежнем месте. Точность ключа —
    // тысячная миллиметра: шум деления при смешении ламп не меняет карту,
    // а прежнее округление до 20 мм пропускало реальные сдвиги у стены.
    for (const node of [...spots, ...points, sun]) {
      if (!(node.intensity > 0)) continue;
      const key = sceneStamp + "|" + [...node.position.toArray(),
        ...(node.target ? node.target.position.toArray() : []), node.angle || 0]
        .map(value => value.toFixed(6)).join("|");
      if (shadowKeys.get(node) === key) continue;
      shadowKeys.set(node, key);
      node.shadow.needsUpdate = true;
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(world, camera);
    if (requested === "auto") autoShadowMeasure((typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - startedAt);
    return canvas;
  }

  function drop() {
    for (const node of [...spots, ...points]) {
      world.remove(node);
      if (node.isSpotLight) world.remove(node.target);
      node.dispose();
    }
    spots.length = 0;
    points.length = 0;
    shadowLevel = null;
    for (const node of [solid, oriented, fixtures, land, clearShadow, windowLight, lines, led, glow, overSolid, overClear, overLines]) node.geometry.dispose();
    contact.geometry.dispose();
    if (contactMaterial.map) contactMaterial.map.dispose();
    contactMaterial.dispose();
    if (haloMaterial.map) haloMaterial.map.dispose();
    haloMaterial.dispose();
    for (const node of glassMeshes) node.geometry.dispose();
    glassMeshes = [];
    for (const name of Object.keys(mats)) mats[name].dispose();
    routingLines.geometry.dispose();
    routingMaterial.dispose();
    routingFadeLines.geometry.dispose();
    routingFadeMaterial.dispose();
    routingHaloLines.geometry.dispose();
    routingHaloMaterial.dispose();
    routingPicked.geometry.dispose();
    routingPicked.material.dispose();
    roomLighting.drop();
    renderer.dispose();
    sceneWas = null;
  }

  return { canvas, draw, drop, lost: () => lost, triangles: () => triangles };
}
