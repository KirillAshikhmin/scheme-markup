// Производная сетка быстрого света. Исходный объект и исходные буферы не
// меняются. Уплотняются только плоские матовые поверхности; остальные и
// треугольники сверх бюджета сохраняют точный попиксельный расчёт.
export const VOLUME_GL_FAST_EXTRA_VERTICES = 1500000;

export function volumeGlFastMesh(mesh, { step = 0.5, extraVertices = VOLUME_GL_FAST_EXTRA_VERTICES } = {}) {
  const names = Object.keys(mesh).filter(key => ArrayBuffer.isView(mesh[key]));
  const widths = Object.fromEntries(names.map(key => [key, mesh[key].length / (mesh.pos.length / 3)]));
  const out = Object.fromEntries(names.map(key => [key, []]));
  out.fast = [];
  let budget = Math.max(0, extraVertices);
  const emit = (verts, fast) => {
    for (const vertex of verts) {
      for (const key of names) out[key].push(...vertex[key]);
      out.fast.push(fast ? 1 : 0);
    }
  };
  const split = (verts, depth) => {
    const edges = [[0, 1], [1, 2], [2, 0]].map(([a, b]) => Math.hypot(...verts[a].pos.map((value, at) => value - verts[b].pos[at])));
    const longest = Math.max(...edges);
    if (longest <= step) { emit(verts, true); return; }
    if (depth >= 12 || budget < 3) { emit(verts, false); return; }
    budget -= 3;
    const edge = edges.indexOf(longest), a = edge, b = (edge + 1) % 3, c = (edge + 2) % 3;
    const middle = Object.fromEntries(names.map(key => [key, verts[a][key].map((value, at) => (value + verts[b][key][at]) / 2)]));
    split([verts[a], middle, verts[c]], depth + 1);
    split([middle, verts[b], verts[c]], depth + 1);
  };
  for (let i = 0; i < mesh.pos.length / 3; i += 3) {
    const verts = [i, i + 1, i + 2].map(index => Object.fromEntries(names.map(key => [key, Array.from(mesh[key].slice(index * widths[key], (index + 1) * widths[key]))])));
    const eligible = Boolean(mesh.nor) && verts.every(vertex => (!vertex.finish || vertex.finish[0] === 0) &&
      vertex.nor.every((value, at) => Math.abs(value - verts[0].nor[at]) < 0.000001) &&
      ["tag", "tagOther", "outside"].every(key => !vertex[key] || vertex[key][0] === verts[0][key][0]));
    if (eligible) split(verts, 0); else emit(verts, false);
  }
  return Object.fromEntries(Object.entries(out).map(([key, values]) => [key, new Float32Array(values)]));
}

/** GLSL для плоского матового материала (roughness=.95, metalness=0).
 * F_Schlick уже приходит из штатного <common>, D/V — из ShaderChunk Three.js.
 */
export function volumeGlFastLightShader(THREE) {
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  const definition = name => chunk.match(new RegExp("float " + name + "\\s*\\([^{}]+\\{[^{}]+\\}"))[0];
  return [
    "uniform sampler2D roomLights; uniform float roomLightRows; uniform bool fastLight;",
    "attribute float aFastLight;",
    "varying float vFastLight; varying vec3 vFastD; varying vec3 vFastDB; varying vec3 vFastS; varying vec3 vFastSB;",
    definition("D_GGX"), definition("V_GGX_SmithCorrelated"),
    "vec3 volumeFastSpec(vec3 direction, vec3 view, vec3 normal) {",
    "  vec3 halfDir = normalize(direction + view);",
    "  float nl = saturate(dot(normal, direction)); float nv = saturate(dot(normal, view));",
    "  float nh = saturate(dot(normal, halfDir)); float vh = saturate(dot(view, halfDir));",
    "  return F_Schlick(vec3(0.04), 1.0, vh) * (V_GGX_SmithCorrelated(0.9025, nl, nv) * D_GGX(0.9025, nh));",
    "}",
    "void volumeFastLight(vec3 point, vec3 normal, vec2 rooms) {",
    "  vFastLight = fastLight ? aFastLight : 0.0;",
    "  vFastD=vec3(0.0); vFastDB=vec3(0.0); vFastS=vec3(0.0); vFastSB=vec3(0.0);",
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
    "      if (a.w>3.5) { vFastD+=color; vFastDB+=color; continue; }",
    "      vec3 origin=a.xyz;",
    "      if(a.w<0.5) { vec3 segment=b-origin; origin+=segment*clamp(dot(point-origin,segment)/max(dot(segment,segment),0.000001),0.0,1.0); }",
    "      vec3 delta=origin-point; float dist=length(delta); vec3 direction=delta/max(dist,0.0001);",
    "      float att=a.w<0.5 ? 1.0/(0.3+dist+0.3*dist*dist) : 1.0/max(dist*dist,0.01);",
    "      if(a.w>1.5 && a.w<2.5) {vec2 cone=texture2D(roomLights,vec2(0.875,row)).xy;att*=smoothstep(cone.x,cone.y,dot(direction,b));}",
    "      float facing=dot(normal,direction);vec3 irr=color*(att*abs(facing));",
    "      if(facing>0.0) {vFastD+=irr; if(a.w>0.5 && a.w<2.5) vFastS+=irr*volumeFastSpec(direction,view,normal);}",
    "      else {vFastDB+=irr; if(a.w>0.5 && a.w<2.5) vFastSB+=irr*volumeFastSpec(direction,view,-normal);}",
    "    }",
    "  }",
    "}",
  ].join("\n");
}
