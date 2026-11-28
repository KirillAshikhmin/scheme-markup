// Дополняющий свет WebGL. Бюджет подробных теней не должен гасить лампы:
// остальные источники и все ленты считаются на поверхностях своей комнаты.
import { volumeMeshLinear, VOLUME_MESH_SCALE } from "./volume.js";

export const VOLUME_GL_LAMP_GAIN = 3.6;
export const VOLUME_GL_RIBBON_GAIN = 2.2;
export const VOLUME_GL_SPOT_ANGLE = 1.25;
export const VOLUME_GL_NARROW_ANGLE = 0.42;
export const VOLUME_GL_NARROW_GAIN = 2.2;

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
 * затем источники: A = xyz/вид, B = цель или конец отрезка, C = линейный
 * цвет × сила, D = параметры конуса. Координаты — мировые метры Three.js.
 * От камеры таблица зависит только долей света, отданной подробным теням.
 */
export function volumeGlLightTable(pick, ribbons, roomIndex, bases = new Map()) {
  const S = VOLUME_MESH_SCALE;
  const groups = Array.from({ length: roomIndex.size + 1 }, () => []);
  const add = (room, a, b, rgb, gain, d = [0, 0, 0, 0]) => {
    groups[roomIndex.get(room) || 0].push([...a, ...b, ...rgb.map((value) => volumeMeshLinear(value / 255) * gain), 0, ...d]);
  };
  for (const seg of ribbons) add(seg.room, [seg.a.x * S, (seg.a.z - 80) * S, seg.a.y * S, 0], [seg.b.x * S, (seg.b.z - 80) * S, seg.b.y * S, 0], seg.rgb, VOLUME_GL_RIBBON_GAIN * seg.power);
  for (const item of pick.rest) {
    const shape = volumeGlLampShape(item);
    add(item.room, [...shape.position, item.down ? 2 : 1], [...shape.target, 0], item.rgb, shape.gain * item.power, [Math.cos(shape.angle), Math.cos(shape.angle * (1 - shape.penumbra)), 0, 0]);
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

/** Устанавливает свет таблицы в стандартный материал; ресурс принадлежит рисовальщику. */
export function volumeGlLightingMake(THREE, material) {
  const uniforms = { roomLights: { value: null }, roomLightRows: { value: 1 } };
  let previous = null;
  function update(pick, ribbons, roomIndex, bases) {
    const table = volumeGlLightTable(pick, ribbons, roomIndex, bases);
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
      .replace("#include <common>", "#include <common>\nattribute float aRoom;\nattribute float aRoomOther;\nvarying vec2 vRooms;\nvarying vec3 vLightPoint;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRooms = vec2(aRoom, aRoomOther);\nvLightPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2D roomLights;\nuniform float roomLightRows;\nvarying vec2 vRooms;\nvarying vec3 vLightPoint;")
      .replace("#include <lights_fragment_end>", [
        "#include <lights_fragment_end>",
        "for (int side = 0; side < 2; side++) {",
        "  float room = side == 0 ? vRooms.x : vRooms.y;",
        "  if (room < -0.5) continue;",
        "  vec2 roomRange = texture2D(roomLights, vec2(0.125, (floor(room + 0.5) + 0.5) / roomLightRows)).xy;",
        "  vec3 roomNormal = inverseTransformDirection(normal, viewMatrix);",
        "  for (int i = 0; i < int(roomRange.y); i++) {",
        "    float row = (roomRange.x + float(i) + 0.5) / roomLightRows;",
        "    vec4 a = texture2D(roomLights, vec2(0.125, row));",
        "    vec3 b = texture2D(roomLights, vec2(0.375, row)).xyz;",
        "    vec3 color = texture2D(roomLights, vec2(0.625, row)).rgb;",
        "    vec3 origin = a.xyz;",
        "    if (a.w < 0.5) {",
        "      vec3 segment = b - origin;",
        "      origin += segment * clamp(dot(vLightPoint - origin, segment) / max(dot(segment, segment), 0.000001), 0.0, 1.0);",
        "    }",
        "    vec3 delta = origin - vLightPoint;",
        "    float distanceToLight = length(delta);",
        "    vec3 direction = delta / max(distanceToLight, 0.0001);",
        "    float attenuation = a.w < 0.5 ? 1.0 / (0.3 + distanceToLight + 0.3 * distanceToLight * distanceToLight) : getDistanceAttenuation(distanceToLight, 0.0, 2.0);",
        "    if (a.w > 1.5 && a.w < 2.5) {",
        "      vec2 cone = texture2D(roomLights, vec2(0.875, row)).xy;",
        "      attenuation *= getSpotAttenuation(cone.x, cone.y, dot(direction, normalize(origin - b)));",
        "    }",
        "    if (a.w > 0.5 && a.w < 2.5) {",
        "      IncidentLight roomIncident;",
        "      roomIncident.color = color * attenuation;",
        "      roomIncident.direction = transformDirection(direction, viewMatrix);",
        "      roomIncident.visible = true;",
        "      RE_Direct(roomIncident, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);",
        "    } else {",
        "      reflectedLight.directDiffuse += color * (attenuation * max(dot(roomNormal, direction), 0.0)) * BRDF_Lambert(material.diffuseColor);",
        "    }",
        "  }",
        "}",
      ].join("\n"));
  };
  return { update, drop: () => { if (uniforms.roomLights.value) uniforms.roomLights.value.dispose(); } };
}
