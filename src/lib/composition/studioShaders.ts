// Each object has its own depth buffer, so the explicit layer order is honored.
// The same orthographic projection is used for drawing, picking and framing.
export const vertexSource = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in float occlusion;
layout(location=3) in vec3 pigment;
layout(location=4) in vec3 finish;
uniform vec2 spin;
uniform vec2 tilt;
uniform vec2 center;
uniform float side;
uniform bool shadow;
out vec3 n;
out vec3 point;
out vec3 albedo;
out vec3 material;
out float ao;
vec3 turn(vec3 v) {
  return vec3(v.x * spin.x - v.y * spin.y, v.x * spin.y + v.y * spin.x, v.z);
}
void main() {
  point = turn(position / 8192.0);
  n = turn(normal);
  albedo = pigment;
  material = finish;
  ao = occlusion;
  vec3 p = point;
  if (shadow) p = vec3(point.xy + vec2(0.234, 0.051) * point.z, 0.0);
  vec2 plane = vec2(p.x, p.y * tilt.x + p.z * tilt.y);
  float depth = shadow ? point.z : p.y * tilt.y - p.z * tilt.x;
  gl_Position = vec4((plane - center) * (2.0 / side), depth * 0.2, 1.0);
}`

export const fragmentSource = `#version 300 es
precision highp float;
in vec3 n;
in vec3 point;
in vec3 albedo;
in vec3 material;
in float ao;
uniform bool shadow;
uniform vec2 tilt;
uniform float gain;
out vec4 fragColor;

float grain(vec2 p) {
  vec3 k = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  k += dot(k, k.yzx + 33.33);
  return fract((k.x + k.y) * k.z);
}
float diffuse(vec3 N, vec3 L) {
  float d = dot(N, normalize(L));
  return 0.5 * (d + sqrt(d * d + 0.16));
}

void main() {
  if (shadow) {
    // The lowest surface yields the strongest contact shadow.
    float a = 0.35 * exp(-5.0 * point.z) + 0.215 * exp(-1.4 * point.z);
    fragColor = vec4(vec3(0.18, 0.064, 0.128) * a, a);
    return;
  }
  vec3 N = normalize(n);
  vec3 V = vec3(0.0, -tilt.y, tilt.x);
  vec3 key = normalize(vec3(-0.57, -0.68, 1.0));
  vec3 fill = normalize(vec3(0.89, -0.43, 0.59));
  vec3 rim = normalize(vec3(0.24, 0.98, 0.78));
  float rough = material.x, nap = material.y;
  float edge = 1.0 - clamp(dot(N,V), 0.0, 1.0);
  float cavity = mix(0.41, 1.0, pow(ao, 1.39));
  float bounce = 1.0 - 0.21 * exp(-7.0 * max(point.z, 0.0));
  vec3 light = vec3(0.365,0.301,0.34)
      + vec3(0.722,0.656,0.585) * diffuse(N, key)
      + vec3(0.234,0.248,0.318) * diffuse(N, fill)
      + vec3(0.371,0.35,0.327) * diffuse(N, rim);
  light += 0.112 * nap * edge * edge;
  vec3 rgb = pow(albedo, vec3(2.2)) * (light * gain * cavity * bounce + material.z);
  float shine = mix(52.0, 9.0, rough);
  float glint = pow(max(0.0, dot(N, normalize(key + V))), shine)
              + 0.54 * pow(max(0.0, dot(N, normalize(fill + V))), shine * 0.85);
  rgb += vec3((0.004 + 0.088 * pow(1.0-rough, 2.0)) * glint * ao);
  rgb += vec3(0.009 + 0.031 * nap) * pow(edge, 3.0) * ao;
  rgb = pow(max(vec3(0.0), rgb), vec3(1.0/2.2));
  rgb -= 0.634 * max(vec3(0), rgb - 0.905);
  float noise = grain(gl_FragCoord.xy) + 0.47 * grain(floor(gl_FragCoord.xy * 0.63)) - 0.735;
  rgb += noise * (0.009 + 0.049 * nap);
  fragColor = vec4(rgb, 1.0);
}`
