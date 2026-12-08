// Дополняющий свет WebGL. Бюджет подробных теней не должен гасить лампы:
// остальные источники и все ленты считаются на поверхностях своей комнаты.
import { volumeGlFastLightShader } from "./volumeGlFastLight.js";
import { volumeMeshLinear, VOLUME_MESH_SCALE } from "./volume.js";

export const VOLUME_GL_LAMP_GAIN = 3.6;
export const VOLUME_GL_RIBBON_GAIN = 2.2;
export const VOLUME_GL_SPOT_ANGLE = 1.25;
export const VOLUME_GL_NARROW_ANGLE = 0.42;
export const VOLUME_GL_NARROW_GAIN = 2.2;
/** Доля света, уходящего клином в соседнюю комнату через открытую границу. */
export const VOLUME_GL_WEDGE_SHARE = 0.36;
/**
 * Сила ровной заливки помещения без «Физического света»: доля света комнаты
 * (`volumeLiveLight().rooms`) умножается на неё. Это замена прежней заливки
 * запасного рисовальщика (`volumeRoomTint`), без пятен и теней.
 */
export const VOLUME_GL_ROOM_GAIN = 2.6;

/** Одна форма источника для Three.js и дополняющего шейдера. */
export function volumeGlLampShape(item) {
  const S = VOLUME_MESH_SCALE;
  const z = item.down ? item.aim ? item.z : item.z - 60 : item.hang ? item.z - 250 : item.z;
  return {
    position: [item.x * S, z * S, item.y * S],
    target: item.aim ? [item.aim.x * S, item.aim.z * S, item.aim.y * S] : [item.x * S, -10, item.y * S],
    gain: VOLUME_GL_LAMP_GAIN * (item.down ? item.narrow ? VOLUME_GL_NARROW_GAIN : 1 : item.hang ? 0.55 : 0.35),
    angle: item.narrow ? VOLUME_GL_NARROW_ANGLE : VOLUME_GL_SPOT_ANGLE,
    penumbra: item.narrow ? 0.55 : 0.9,
  };
}

/**
 * Текстура шириной 4 RGBA texel. Сначала диапазоны помещений (0 = все),
 * затем источники: A = xyz/вид, B = единичная ось конуса или конец отрезка, C = линейный
 * цвет × сила, D = параметры конуса. Координаты — мировые метры Three.js.
 * От камеры таблица зависит только долей света, отданной подробным теням.
 */
export function volumeGlLightTable(pick, ribbons, roomIndex, bases = new Map(), ways = [], ambient = null) {
  const S = VOLUME_MESH_SCALE;
  const groups = Array.from({ length: roomIndex.size + 1 }, () => []);
  // `a.w = 4` — ровная заливка помещения: ни точки, ни расстояния, шейдер
  // прибавляет её цвет к диффузу без затухания. Так отметка «Физический свет»
  // выключает пятна и тени, оставляя комнату освещённой.
  const add = (room, a, b, rgb, gain, d = [0, 0, 0, 0]) => {
    groups[roomIndex.get(room) || 0].push([...a, ...b, ...rgb.map((value) => volumeMeshLinear(value / 255) * gain), 0, ...d]);
  };
  if (ambient && ambient.shares) {
    for (const [room, share] of ambient.shares) {
      if (!(share > 0) || !roomIndex.has(room)) continue;
      const rgb = (ambient.rgb && ambient.rgb.get(room)) || [255, 224, 176];
      add(room, [0, 0, 0, 4], [0, 0, 0, 0], rgb, share * VOLUME_GL_ROOM_GAIN);
    }
  }
  /**
   * **Клин через открытую границу** (правка 2026-12-05): источник, оставшийся
   * без подробной тени, всё равно светит соседней комнате через открытый проём.
   * Точка входа — дальняя кромка проёма (`volumeLampOpenings`), угол конуса —
   * по её размаху из источника. Так же клин считает запасной рисовальщик
   * (`volumeSourcePools`), только там он полигон, а здесь конус.
   */
  const wedge = (room, origin, rgb, gain) => {
    if (!room) return;
    for (const way of ways) {
      if (way.shut || !way.plus || !way.minus) continue;
      const into = way.left === room ? way.right : way.right === room ? way.left : null;
      if (!into || !roomIndex.has(into)) continue;
      const far = way.left === room ? way.minus : way.plus;
      if (!far.length) continue;
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const point of far) {
        cx += point.x;
        cy += point.y;
        cz += point.z;
      }
      cx /= far.length;
      cy /= far.length;
      cz /= far.length;
      const target = [cx * S, cz * S, cy * S];
      const dx = target[0] - origin[0];
      const dy = target[1] - origin[1];
      const dz = target[2] - origin[2];
      const length = Math.hypot(dx, dy, dz) || 1;
      const axis = [dx / length, dy / length, dz / length];
      let angle = 0.12;
      for (const point of far) {
        const px = point.x * S - origin[0];
        const py = point.z * S - origin[1];
        const pz = point.y * S - origin[2];
        const size = Math.hypot(px, py, pz) || 1;
        const dot = (px * axis[0] + py * axis[1] + pz * axis[2]) / size;
        angle = Math.max(angle, Math.acos(Math.max(-1, Math.min(1, dot))));
      }
      angle = Math.min(0.9, angle * 1.05);
      add(into, [...origin, 2], [...axis.map(value => -value), 0], rgb, gain * VOLUME_GL_WEDGE_SHARE, [Math.cos(angle), Math.cos(angle * 0.15), 0, 0]);
    }
  };
  for (const seg of ribbons) {
    add(seg.room, [seg.a.x * S, (seg.a.z - 80) * S, seg.a.y * S, 0], [seg.b.x * S, (seg.b.z - 80) * S, seg.b.y * S, 0], seg.rgb, VOLUME_GL_RIBBON_GAIN * seg.power);
    const middle = [(seg.a.x + seg.b.x) / 2, (seg.a.z + seg.b.z) / 2 - 80, (seg.a.y + seg.b.y) / 2];
    wedge(seg.room, [middle[0] * S, middle[1] * S, middle[2] * S], seg.rgb, VOLUME_GL_RIBBON_GAIN * seg.power);
  }
  for (const item of pick.rest) {
    const shape = volumeGlLampShape(item);
    // Ось конуса постоянна на источник: не нормализуем её на каждом пикселе.
    const axis = shape.position.map((value, at) => value - shape.target[at]);
    const length = Math.hypot(...axis) || 1;
    add(item.room, [...shape.position, item.down ? 2 : 1], [...axis.map(value => value / length), 0], item.rgb, shape.gain * item.power, [Math.cos(shape.angle), Math.cos(shape.angle * (1 - shape.penumbra)), 0, 0]);
    wedge(item.room, shape.position, item.rgb, shape.gain * item.power);
  }
  for (const item of pick.fills) {
    const z = bases.has(item.room) ? bases.get(item.room) + 1100 : item.z;
    add(item.room, [item.x * S, z * S, item.y * S, 3], [0, 0, 0, 0], item.rgb, VOLUME_GL_LAMP_GAIN * 0.13 * item.power);
  }
  const count = groups.reduce((sum, group) => sum + group.length, 0);
  const rows = groups.length + count;
  const data = new Float32Array(rows * 16);
  let row = groups.length;
  for (let room = 0; room < groups.length; room += 1) {
    data[room * 16] = row;
    data[room * 16 + 1] = groups[room].length;
    for (const item of groups[room]) { data.set(item, row * 16); row += 1; }
  }
  data[0] = groups.length;
  data[1] = count;
  return { data, rows };
}

/**
 * Устанавливает свет таблицы в стандартный материал; ресурс принадлежит
 * рисовальщику.
 *
 * Здесь же — **туман погоды для видеокарты** (правка 2026-12-05): грани
 * снаружи дома несут `aOutside` (признак ставит `volumeMeshBuild` по тому же
 * правилу, которым туманил запасной рисовальщик — `volume/frame.js`), а шейдер
 * топит их по дальности от глаза. Внутри дома туман не нужен и не включается:
 * у граней комнат `aOutside` ноль.
 */
export function volumeGlLightingMake(THREE, material) {
  const uniforms = {
    roomLights: { value: null },
    roomLightRows: { value: 1 },
    fastLight: { value: false },
    fogColor: { value: new THREE.Color(0, 0, 0) },
    fogShare: { value: 0 },
    fogMm: { value: 1 },
    // Затенение у пола (правка 2026-12-05): 1 — включено, 0 — сцена собрана
    // стопкой этажей, и мировая высота ничего не говорит о поле своего этажа.
    floorAO: { value: 1 },
  };
  let previous = null;
  function update(pick, ribbons, roomIndex, bases, ways, ambient) {
    const table = volumeGlLightTable(pick, ribbons, roomIndex, bases, ways, ambient);
    if (previous && previous.length === table.data.length && previous.every((value, at) => value === table.data[at])) return;
    previous = table.data;
    if (!uniforms.roomLights.value || uniforms.roomLightRows.value !== table.rows) {
      if (uniforms.roomLights.value) uniforms.roomLights.value.dispose();
      const texture = new THREE.DataTexture(table.data, 4, table.rows, THREE.RGBAFormat, THREE.FloatType);
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      uniforms.roomLights.value = texture;
      uniforms.roomLightRows.value = table.rows;
    } else uniforms.roomLights.value.image.data = table.data;
    uniforms.roomLights.value.needsUpdate = true;
  }
  update({ rest: [], fills: [] }, [], new Map());
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aRoom;\nattribute float aRoomOther;\nattribute float aOutside;\nattribute float aFinish;\nvarying vec2 vRooms;\nvarying vec3 vLightPoint;\nvarying float vOutside;\nvarying float vFinish;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRooms = vec2(aRoom, aRoomOther);\nvLightPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvOutside = aOutside;\nvFinish = aFinish;");
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + volumeGlFastLightShader(THREE))
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvolumeFastLight((modelMatrix * vec4(transformed, 1.0)).xyz, normalize(mat3(modelMatrix) * normal), vec2(aRoom, aRoomOther));");
    // На отвернутой от источника поверхности прямой свет равен нулю.
    // Не читаем для неё 9–17 texel карты тени и не считаем BRDF. Косвенный
    // свет остаётся прежним. Работаем только со стандартным материалом,
    // без clearcoat/transmission; библиотечные шейдеры не изменяем глобально.
    const direct = THREE.ShaderChunk.lights_fragment_begin
      .replace(/(get(?:Point|Spot|Directional)LightInfo\([^;]+;)/g,
        "$1\ndirectLight.visible = directLight.visible && dot(geometryNormal, directLight.direction) > 0.0;")
      .replace(/RE_Direct\( directLight,([^;]+);/g,
        "if (directLight.visible) { RE_Direct( directLight,$1; }");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_fragment_begin>", direct)
      .replace("#include <common>", "#include <common>\nuniform bool fastLight;\nvarying float vFastLight; varying vec3 vFastDiffuse; varying vec3 vFastDiffuseBack; varying vec3 vFastSpec; varying vec3 vFastSpecBack;\nuniform sampler2D roomLights;\nuniform float roomLightRows;\nuniform vec3 fogColor;\nuniform float fogShare;\nuniform float fogMm;\nuniform float floorAO;\nvarying vec2 vRooms;\nvarying vec3 vLightPoint;\nvarying float vOutside;\nvarying float vFinish;")
      // **Металл не меловой** (правка 2026-12-05): у тела модели материал
      // доезжает до вершины (`aFinish`), и сталь ручек, смесителей и перил
      // получает свою шероховатость с металличностью, а не общую 0.95/0.
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nif (vFinish > 0.5) roughnessFactor = vFinish > 2.5 ? 0.18 : (vFinish > 1.5 ? 0.8 : 0.34);")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nif (vFinish > 0.5) metalnessFactor = vFinish > 2.5 ? 0.2 : (vFinish > 1.5 ? 0.0 : 0.55);")
      // **Затенение у пола** (правка 2026-12-05): вертикальные поверхности
      // темнее у самого пола — стены, ножки и борта мебели перестают «висеть».
      // Пол и потолок не темнеют: у них нормаль вертикальна. В стопке этажей
      // выключено — мировая высота там не говорит, где пол своего этажа.
      .replace(
        "#include <tonemapping_fragment>",
        [
          "vec3 worldNormalAO = inverseTransformDirection(normal, viewMatrix);",
          "float floorWeight = 1.0 - abs(worldNormalAO.y);",
          "float floorFall = smoothstep(0.0, 0.45, vLightPoint.y);",
          "gl_FragColor.rgb *= mix(1.0, mix(0.8, 1.0, floorFall), floorWeight * floorAO);",
          "#include <tonemapping_fragment>",
        ].join("\n"),
      )
      .replace("#include <lights_fragment_end>", [
        "#include <lights_fragment_end>",
        "if (vFastLight > 0.5) {",
        "  reflectedLight.directDiffuse += (gl_FrontFacing ? vFastDiffuse : vFastDiffuseBack) * BRDF_Lambert(material.diffuseColor);",
        "  reflectedLight.directSpecular += gl_FrontFacing ? vFastSpec : vFastSpecBack;",
        "} else {",
        "vec3 roomNormal = inverseTransformDirection(normal, viewMatrix);",
        "vec3 roomViewDir = inverseTransformDirection(geometryViewDir, viewMatrix);",
        "for (int side = 0; side < 2; side++) {",
        "  float room = side == 0 ? vRooms.x : vRooms.y;",
        "  if (room < -0.5) continue;",
        "  vec2 roomRange = texture2D(roomLights, vec2(0.125, (floor(room + 0.5) + 0.5) / roomLightRows)).xy;",
        "  for (int i = 0; i < int(roomRange.y); i++) {",
        "    float row = (roomRange.x + float(i) + 0.5) / roomLightRows;",
        "    vec4 a = texture2D(roomLights, vec2(0.125, row));",
        "    vec3 b = texture2D(roomLights, vec2(0.375, row)).xyz;",
        "    if (a.w > 3.5) {",
        "      vec3 color = texture2D(roomLights, vec2(0.625, row)).rgb;",
        "      reflectedLight.directDiffuse += color * BRDF_Lambert(material.diffuseColor);",
        "      continue;",
        "    }",
        "    vec3 origin = a.xyz;",
        "    if (a.w < 0.5) {",
        "      vec3 segment = b - origin;",
        "      origin += segment * clamp(dot(vLightPoint - origin, segment) / max(dot(segment, segment), 0.000001), 0.0, 1.0);",
        "    }",
        "    vec3 delta = origin - vLightPoint;",
        "    float distanceToLight = length(delta);",
        "    vec3 direction = delta / max(distanceToLight, 0.0001);",
        "    float facing = dot(roomNormal, direction);",
        "    if (facing <= 0.0) continue;",
        "    float attenuation = a.w < 0.5 ? 1.0 / (0.3 + distanceToLight + 0.3 * distanceToLight * distanceToLight) : getDistanceAttenuation(distanceToLight, 0.0, 2.0);",
        "    if (a.w > 1.5 && a.w < 2.5) {",
        "      vec2 cone = texture2D(roomLights, vec2(0.875, row)).xy;",
        "      attenuation *= getSpotAttenuation(cone.x, cone.y, dot(direction, b));",
        "    }",
        "    if (attenuation <= 0.0) continue;",
        "    vec3 color = texture2D(roomLights, vec2(0.625, row)).rgb;",
        "    if (a.w > 0.5 && a.w < 2.5) {",
        "      IncidentLight roomIncident;",
        "      roomIncident.color = color * attenuation;",
        "      roomIncident.direction = direction;",
        "      roomIncident.visible = true;",
        "      RE_Direct(roomIncident, geometryPosition, roomNormal, roomViewDir, roomNormal, material, reflectedLight);",
        "    } else {",
        "      reflectedLight.directDiffuse += color * (attenuation * max(dot(roomNormal, direction), 0.0)) * BRDF_Lambert(material.diffuseColor);",
        "    }",
        "  }",
        "}",
        "}",
      ].join("\n"))
      .replace(
        "#include <dithering_fragment>",
        [
          "// Туман погоды (грань снаружи дома): доля — по дальности от глаза,",
          "// как в запасном рисовальщике (`volume/frame.js`).",
          "if (vOutside > 0.5 && fogShare > 0.0001) {",
          "  float fogDistance = length(cameraPosition - vLightPoint) * 1000.0;",
          "  float fogAmount = fogShare * (1.0 - exp(-fogDistance / max(fogMm, 1.0)));",
          "  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(fogAmount, 0.0, 1.0));",
          "}",
          "#include <dithering_fragment>",
        ].join("\n"),
      );
  };
  return {
    update,
    uniforms,
    drop: () => {
      if (uniforms.roomLights.value) uniforms.roomLights.value.dispose();
    },
  };
}
