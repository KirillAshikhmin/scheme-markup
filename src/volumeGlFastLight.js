// Производная сетка быстрого света. Исходный объект и исходные буферы не
// меняются. Уплотняются только плоские матовые поверхности; остальные и
// треугольники сверх бюджета сохраняют точный попиксельный расчёт.
export function volumeGlFastMesh(mesh, { step = 0.5, extraVertices = 1500000 } = {}) {
  const names = Object.keys(mesh).filter(key => ArrayBuffer.isView(mesh[key]));
  const widths = Object.fromEntries(names.map(key => [key, mesh[key].length / (mesh.pos.length / 3)]));
  const out = Object.fromEntries(names.map(key => [key, []]));
  out.fast = [];
  let budget = Math.max(0, extraVertices);
  const emit = (vertices, fast) => {
    for (const vertex of vertices) {
      for (const key of names) out[key].push(...vertex[key]);
      out.fast.push(fast ? 1 : 0);
    }
  };
  const split = (vertices, depth) => {
    const edges = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => Math.hypot(...vertices[a].pos.map((value, at) => value - vertices[b].pos[at])));
    const longest = Math.max(...edges);
    if (longest <= step) { emit(vertices, true); return; }
    if (depth >= 12 || budget < 3) { emit(vertices, false); return; }
    budget -= 3;
    const edge = edges.indexOf(longest), a = edge, b = (edge + 1) % 3, c = (edge + 2) % 3;
    const middle = Object.fromEntries(names.map(key => [key, vertices[a][key].map((value, at) => (value + vertices[b][key][at]) / 2)]));
    split([vertices[a], middle, vertices[c]], depth + 1);
    split([middle, vertices[b], vertices[c]], depth + 1);
  };
  for (let i = 0; i < mesh.pos.length / 3; i += 3) {
    const vertices = [i, i + 1, i + 2].map(index => Object.fromEntries(names.map(key => [key, Array.from(mesh[key].slice(index * widths[key], (index + 1) * widths[key]))])));
    const eligible = Boolean(mesh.nor) && vertices.every(vertex => (!vertex.finish || vertex.finish[0] === 0) &&
      vertex.nor.every((value, at) => Math.abs(value - vertices[0].nor[at]) < 0.000001) &&
      ["tag", "tagOther", "outside"].every(key => !vertex[key] || vertex[key][0] === vertices[0][key][0]));
    if (eligible) split(vertices, 0); else emit(vertices, false);
  }
  return Object.fromEntries(Object.entries(out).map(([key, values]) => [key, new Float32Array(values)]));
}

/** GLSL для плоского матового материала (roughness=.95, metalness=0).
 * F_Schlick уже приходит из штатного <common>, D/V — из ShaderChunk Three.js.
 */
export function volumeGlFastLightShader(THREE) {
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  const definition = (name) => {
    const match = new RegExp("float " + name + "\\s*\\(").exec(chunk);
    if (!match) throw new Error("Нет штатной формулы " + name);
    const start = chunk.indexOf("{", match.index);
    let depth = 1, end = start + 1;
    while (depth && end < chunk.length) { if (chunk[end] === "{") depth++; if (chunk[end] === "}") depth--; end++; }
    return chunk.slice(match.index, end);
  };
  return [
    "uniform sampler2D roomLights; uniform float roomLightRows; uniform bool fastLight;",
    "attribute float aFastLight;",
    "varying float vFastLight; varying vec3 vFastDiffuse; varying vec3 vFastDiffuseBack; varying vec3 vFastSpec; varying vec3 vFastSpecBack;",
    definition("D_GGX"), definition("V_GGX_SmithCorrelated"),
    "vec3 volumeFastSpec(vec3 direction, vec3 view, vec3 normal) {",
    "  vec3 halfDir = normalize(direction + view);",
    "  float nl = saturate(dot(normal, direction)); float nv = saturate(dot(normal, view));",
    "  float nh = saturate(dot(normal, halfDir)); float vh = saturate(dot(view, halfDir));",
    "  return F_Schlick(vec3(0.04), 1.0, vh) * (V_GGX_SmithCorrelated(0.9025, nl, nv) * D_GGX(0.9025, nh));",
    "}",
    "void volumeFastLight(vec3 point, vec3 normal, vec2 rooms) {",
    "  vFastLight = fastLight ? aFastLight : 0.0;",
    "  vFastDiffuse=vec3(0.0); vFastDiffuseBack=vec3(0.0); vFastSpec=vec3(0.0); vFastSpecBack=vec3(0.0);",
    "  if (vFastLight < 0.5) return;",
    "  vec3 view = normalize(cameraPosition - point);",
    "  for (int side=0; side<2; side++) {",
    "    float room = side==0 ? rooms.x : rooms.y; if (room < -0.5) continue;",
    "    vec2 range = texture2D(roomLights,vec2(0.125,(floor(room+0.5)+0.5)/roomLightRows)).xy;",
    "    for (int i=0; i<int(range.y); i++) {",
    "      float row=(range.x+float(i)+0.5)/roomLightRows;",
    "      vec4 a=texture2D(roomLights,vec2(0.125,row));",
    "      vec3 b=texture2D(roomLights,vec2(0.375,row)).xyz;",
    "      vec3 color=texture2D(roomLights,vec2(0.625,row)).rgb;",
    "      if (a.w>3.5) { vFastDiffuse+=color; vFastDiffuseBack+=color; continue; }",
    "      vec3 origin=a.xyz;",
    "      if(a.w<0.5) { vec3 segment=b-origin; origin+=segment*clamp(dot(point-origin,segment)/max(dot(segment,segment),0.000001),0.0,1.0); }",
    "      vec3 delta=origin-point; float distance=length(delta); vec3 direction=delta/max(distance,0.0001);",
    "      float attenuation=a.w<0.5 ? 1.0/(0.3+distance+0.3*distance*distance) : 1.0/max(distance*distance,0.01);",
    "      if(a.w>1.5 && a.w<2.5) {vec2 cone=texture2D(roomLights,vec2(0.875,row)).xy;attenuation*=smoothstep(cone.x,cone.y,dot(direction,b));}",
    "      float facing=dot(normal,direction);vec3 irradiance=color*(attenuation*abs(facing));",
    "      if(facing>0.0) {vFastDiffuse+=irradiance; if(a.w>0.5 && a.w<2.5) vFastSpec+=irradiance*volumeFastSpec(direction,view,normal);}",
    "      else {vFastDiffuseBack+=irradiance; if(a.w>0.5 && a.w<2.5) vFastSpecBack+=irradiance*volumeFastSpec(direction,view,-normal);}",
    "    }",
    "  }",
    "}",
  ].join("\n");
}
