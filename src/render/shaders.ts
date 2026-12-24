import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';

/** Shared by all materials: distance fog, and tone mapping when no post-processing runs. */
const COMMON = `
precision highp float;
uniform vec3 eye;
uniform vec3 fogColor;
uniform float fogDensity;
uniform float post;
float fogAmount(vec3 p) {
  float d = distance(p, eye) * fogDensity;
  return 1.0 - exp(-d * d);
}
vec3 aces(vec3 c) {
  c *= 0.62;
  return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
}
vec3 present(vec3 c) {
  return post > 0.5 ? c : pow(aces(c), vec3(1.0 / 2.1));
}
`;

const store = ShaderStore.ShadersStore;

store['surfaceVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec3 tangent3;
attribute vec3 uvl;
attribute vec3 light;
attribute vec3 direction;
uniform mat4 viewProjection;
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vTangent;
varying vec3 vUvl;
varying vec3 vLight;
varying vec3 vDirection;
void main() {
  vPos = position;
  vNormal = normal;
  vTangent = tangent3;
  vUvl = uvl;
  vLight = light;
  vDirection = direction;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

store['surfaceFragmentShader'] = `
${COMMON}
precision highp sampler2DArray;
uniform sampler2DArray albedoMap;
uniform sampler2DArray detailMap;
uniform vec3 lampPos;
uniform vec3 lampDir;
uniform vec4 flashPos[4];
uniform vec3 flashColor[4];
varying vec3 vPos;
varying vec3 vNormal;
varying vec3 vTangent;
varying vec3 vUvl;
varying vec3 vLight;
varying vec3 vDirection;
void main() {
  vec3 uvl = vec3(vUvl.xy, floor(vUvl.z + 0.5));
  vec4 a = texture(albedoMap, uvl);
  vec4 d = texture(detailMap, uvl);
  vec3 albedo = a.rgb * a.rgb;
  float gloss = d.a;
  vec3 N = normalize(vNormal);
  vec3 T = normalize(vTangent - N * dot(N, vTangent));
  vec3 B = cross(N, T);
  vec2 xy = d.xy * 2.0 - 1.0;
  vec3 n = normalize(T * xy.x + B * xy.y + N * sqrt(max(0.05, 1.0 - dot(xy, xy))));
  vec3 V = normalize(eye - vPos);
  float shine = mix(10.0, 60.0, gloss);

  // Baked light, bent by the bumps through its main direction.
  vec3 L = normalize(vDirection);
  float bump = clamp(max(dot(n, L), 0.0) / max(dot(N, L), 0.25), 0.0, 1.8);
  float spec = pow(max(dot(n, normalize(L + V)), 0.0), shine) * gloss * 1.6;
  vec3 col = vLight * d.b * (albedo * mix(1.0, bump, 0.8) + spec);

  // The ship's own headlight.
  vec3 toLamp = lampPos - vPos;
  float ld = length(toLamp);
  toLamp /= ld;
  float cone = smoothstep(0.72, 0.98, dot(-toLamp, lampDir));
  float beam = cone * 1.5 / (1.0 + ld * ld * 0.02);
  float hs = pow(max(dot(n, normalize(toLamp + V)), 0.0), shine) * gloss * 0.35;
  col += vec3(0.85, 0.93, 1.0) * beam * d.b * (albedo * max(dot(n, toLamp), 0.0) + hs);

  // Short-lived lights: muzzle, bolts, impacts.
  for (int i = 0; i < 4; i++) {
    vec3 f = flashPos[i].xyz - vPos;
    float r2 = dot(f, f);
    float range = flashPos[i].w;
    float fall = max(0.0, 1.0 - r2 / (range * range));
    if (fall > 0.0) {
      f /= sqrt(r2) + 0.001;
      col += flashColor[i] * fall * fall / (1.0 + r2)
        * (albedo * max(dot(n, f), 0.0) + gloss * 0.4 * pow(max(dot(n, normalize(f + V)), 0.0), shine));
    }
  }
  col += albedo * a.a * 2.5;
  gl_FragColor = vec4(present(mix(col, fogColor, fogAmount(vPos))), 1.0);
}`;

store['glowVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute float along;
uniform mat4 viewProjection;
varying vec3 vPos;
varying vec4 vColor;
varying float vAlong;
void main() {
  vPos = position;
  vColor = color;
  vAlong = along;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

store['glowFragmentShader'] = `
${COMMON}
uniform float time;
uniform float halo;
varying vec3 vPos;
varying vec4 vColor;
varying float vAlong;
void main() {
  // A bright pulse runs down the path every couple of seconds.
  float k = fract(vAlong / 48.0 - time * 0.45);
  float pulse = 1.0 + 0.9 * exp(-pow((k - 0.5) * 14.0, 2.0));
  float fog = 1.0 - fogAmount(vPos);
  if (halo > 0.0) {
    float near = smoothstep(1.5, 7.0, distance(eye, vPos));
    float a = vColor.a * vColor.a * halo * near * fog * pulse;
    gl_FragColor = vec4(vColor.rgb * a, 1.0);
    return;
  }
  gl_FragColor = vec4(present(mix(fogColor, vColor.rgb * pulse, fog)), 1.0);
}`;

/** Untextured moving parts: ship, cockpit, fans. */
store['hullVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vPos;
varying vec3 vNormal;
varying vec4 vColor;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vPos = p.xyz;
  vNormal = mat3(world) * normal;
  vColor = color;
  gl_Position = viewProjection * p;
}`;

store['hullFragmentShader'] = `
${COMMON}
uniform vec3 accent;
uniform vec3 upDir;
uniform vec4 flashPos[4];
uniform vec3 flashColor[4];
varying vec3 vPos;
varying vec3 vNormal;
varying vec4 vColor;
void main() {
  vec3 V = normalize(eye - vPos);
  vec3 n = normalize(vNormal);
  if (dot(n, V) < 0.0) n = -n;
  float up = dot(n, upDir) * 0.5 + 0.5;
  // Cool light from the lamps above, accent light bouncing from the neon.
  vec3 light = mix(accent * 0.35 + 0.08, vec3(0.75, 0.85, 1.0) * 0.9, up * up);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  float spec = pow(max(dot(n, normalize(upDir + V)), 0.0), 40.0);
  vec3 col = vColor.rgb * light + accent * rim * 0.35 + spec * 0.35;
  for (int i = 0; i < 4; i++) {
    vec3 f = flashPos[i].xyz - vPos;
    float r2 = dot(f, f);
    float fall = max(0.0, 1.0 - r2 / (flashPos[i].w * flashPos[i].w));
    col += vColor.rgb * flashColor[i] * fall * fall / (1.0 + r2) * max(dot(n, normalize(f + 0.001)), 0.0);
  }
  col = mix(col, vColor.rgb, vColor.a);
  gl_FragColor = vec4(present(mix(col, fogColor, fogAmount(vPos))), 1.0);
}`;

/** Everything short-lived. Premultiplied alpha: 0 adds light, 1 covers. */
store['fxVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute vec3 shape;
uniform mat4 viewProjection;
varying vec3 vPos;
varying vec4 vColor;
varying vec3 vShape;
void main() {
  vPos = position;
  vColor = color;
  vShape = shape;
  gl_Position = viewProjection * vec4(position, 1.0);
}`;

store['fxFragmentShader'] = `
${COMMON}
varying vec3 vPos;
varying vec4 vColor;
varying vec3 vShape;
void main() {
  vec2 p = vShape.xy;
  // Fade what passes right by the camera, or it fills the screen with hard edges.
  float keep = (1.0 - fogAmount(vPos)) * smoothstep(0.4, 1.6, distance(vPos, eye));
  float glow;
  float cover = 0.0;
  if (vShape.z < 0.5) {
    float w = 1.0 - abs(p.x);
    glow = w * w * smoothstep(-1.0, 0.4, p.y) * smoothstep(1.0, 0.7, p.y);
  } else if (vShape.z < 1.5) {
    float r = max(0.0, 1.0 - length(p));
    glow = r * r;
  } else if (vShape.z < 2.5) {
    float a = atan(p.y, p.x);
    float edge = 0.62 + 0.14 * sin(a * 5.0) + 0.1 * sin(a * 11.0 + 1.7);
    float r = length(p) / edge;
    cover = vColor.a * 0.85 * smoothstep(1.3, 0.3, r) * keep;
    glow = smoothstep(0.8, 0.0, r);
  } else {
    float t = p.y * 0.5 + 0.5;
    float w = max(0.0, 1.0 - abs(p.x) / (1.0 - t * 0.8));
    glow = w * (1.0 - t) * (1.0 - t);
  }
  gl_FragColor = vec4(vColor.rgb * glow * keep, cover);
}`;

store['dustVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec2 corner;
uniform mat4 viewProjection;
uniform vec3 eye;
uniform vec3 velocity;
varying float vAlpha;
varying vec2 vCorner;
void main() {
  const float box = 22.0;
  vec3 rel = mod(position * box - eye, box) - box * 0.5;
  float speed = length(velocity);
  vec3 dir = speed > 0.5 ? velocity / speed : vec3(0.0, 1.0, 0.0);
  vec3 p = eye + rel - dir * (corner.y - 0.5) * (0.03 + speed * 0.028);
  vec3 side = normalize(cross(dir, rel) + 0.0001) * (0.008 + 0.0012 * length(rel));
  float d = length(rel);
  vAlpha = smoothstep(0.8, 2.5, d) * smoothstep(box * 0.5, box * 0.25, d) * (0.25 + 0.5 * min(speed / 16.0, 1.0));
  vCorner = vec2(corner.x, corner.y * 2.0 - 1.0);
  gl_Position = viewProjection * vec4(p + side * corner.x, 1.0);
}`;

store['dustFragmentShader'] = `
precision highp float;
uniform vec3 accent;
varying float vAlpha;
varying vec2 vCorner;
void main() {
  float a = (1.0 - abs(vCorner.x)) * (1.0 - vCorner.y * vCorner.y) * vAlpha;
  gl_FragColor = vec4((accent * 0.5 + 0.4) * a, 1.0);
}`;
