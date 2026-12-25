// The sky and the portal exist only as maths. The backdrop, the water reflection and the
// underwater glow all evaluate the same functions, so light and reflection always agree,
// and the portal edge stays razor sharp however close the camera gets.
import * as THREE from 'three';

export const WATER_Y = 0.40;                                     // just under the knee, so every step has to push through it
export const PORTAL = { z: -9, w: 1.5, h: 6.4 };                 // half width, height, distance

export const shared = {
  uTime: { value: 0 },
  uPortal: { value: new THREE.Vector4(0, 0, PORTAL.z, WATER_Y) }, // half width, height, z, base
  uPower: { value: 0 },
  uHue: { value: 0.70 },
  uFlow: { value: 0 },                                          // how far the sea has slid past the astronaut
  uBeam: { value: 1 },
  uDrift: { value: 0 }, uLook: { value: new THREE.Vector3() },   // parallax: where the viewer leans (x, y) and how far the scroll has lifted the sky (z)
                                         // clock of the universe, stands still for reduced motion
  uMeteor: { value: new THREE.Vector4(0, 9, 0, 9) }, uFlash: { value: 0 }, // shooting star: head and tail (azimuth, elevation), brightness
  tSky: { value: null }, tNoise: { value: null }, tCloud: { value: null },
  tSea: { value: null }, tWake: { value: null }, uFrac: { value: 0 },                 // water height fields written by ocean.js
  uLimbA: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uLimbB: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },  // his body as eight capsules, for shadows and occlusion
};
export const WAKE = { size: 12, z0: -0.9, tile: 16 };

// a shallow open sea under cloud: a low swell (a few centimetres) below the wind chop of ocean.js, [direction x, z, wavelength, height, phase]
const SWELL = [[-0.42, 0.91, 13.0, 0.045, 0.0], [-0.80, 0.60, 7.1, 0.026, 2.1], [0.35, 0.94, 4.3, 0.013, 4.4]];
export function swellY(x, z) { let h = 0; for (const [dx, dz, len, amp, ph] of SWELL) { const k = 2 * Math.PI / len, a = (x * dx + (z + shared.uFlow.value) * dz) * k - Math.sqrt(9.81 * k) * 0.6 * shared.uTime.value + ph; h += amp * (2 * (0.5 + 0.5 * Math.sin(a)) ** 1.6 - 0.85); } return h; }

// needs uTime and uFlow; everything that touches the water asks waterY() where the surface is
export const WATER_GLSL = /* glsl */ `
  uniform sampler2D tSea, tWake; uniform float uFrac; uniform vec4 uLimbA[8]; uniform vec3 uLimbB[8];
  const mat2 R1 = mat2(0.788, 0.616, -0.616, 0.788), R2 = mat2(0.276, -0.961, 0.961, 0.276);
  vec2 wakeUv(vec2 p) { return vec2(p.x, p.y + uFrac) / ${WAKE.size.toFixed(1)} + 0.5 - vec2(0.0, ${(WAKE.z0 / WAKE.size).toFixed(6)}); }
  void ridge(inout vec3 o, vec2 q, vec2 dir, float len, float amp, float ph) { float k = 6.2831853 / len, a = dot(q, dir) * k - sqrt(9.81 * k) * 0.6 * uTime + ph, s = max(0.5 + 0.5 * sin(a), 1e-4); o += amp * vec3(2.0 * pow(s, 1.6) - 0.85, 1.6 * pow(s, 0.6) * cos(a) * k * dir); }
  vec3 swell(vec2 p) {                                            // height and slope
    vec3 o = vec3(0.0); float r = length(p); vec2 q = p + vec2(0.0, uFlow);
    ${SWELL.map(([x, z, l, a, h], i) => `ridge(o, q, vec2(${x.toFixed(3)}, ${z.toFixed(3)}), ${l.toFixed(1)}, ${a.toFixed(3)} * (1.0 - smoothstep(${[50, 30, 16][i].toFixed(1)}, ${[190, 110, 60][i].toFixed(1)}, r)), ${h.toFixed(2)});`).join(' ')}
    return o; }
  float seaY(vec2 p) { float f = exp(-length(p) * 0.030); vec2 q = p + vec2(0.0, uFlow); return ${WATER_Y.toFixed(3)} + swell(p).x + f * (textureLod(tSea, q / ${WAKE.tile.toFixed(1)}, 1.0).r + 0.30 * textureLod(tSea, R1 * q / 5.3, 1.5).r); }      // wind and swell only
  float waterY(vec2 p) { float y = seaY(p); vec2 u = wakeUv(p); if (all(lessThan(abs(u - 0.5), vec2(0.5)))) { vec2 c = vec2(${(0.05 / WAKE.size).toFixed(5)}, -${(0.05 / WAKE.size).toFixed(5)}); y += 0.25 * (textureLod(tWake, u + c.xx, 0.0).r + textureLod(tWake, u + c.xy, 0.0).r + textureLod(tWake, u + c.yx, 0.0).r + textureLod(tWake, u + c.yy, 0.0).r); } return y; }
  // light focused by the moving surface: bright where the ripples bend neighbouring rays onto the same spot
  float net(vec2 p, float f) { vec2 e = vec2(0.006, 0.0); vec2 x = textureLod(tSea, p + e.xy, 0.0).yz - textureLod(tSea, p - e.xy, 0.0).yz, z = textureLod(tSea, p + e.yx, 0.0).yz - textureLod(tSea, p - e.yx, 0.0).yz; x *= f / 0.012; z *= f / 0.012;
    return min(1.0 / (abs((1.0 - x.x) * (1.0 - z.y) - x.y * z.x) + 0.10), 6.0); }
  float caustic(vec2 p) { float a = net(R2 * p / 2.3, 0.62);
    #ifdef LITE
      return smoothstep(0.9, 5.5, a);
    #endif
    float b = net(R1 * p / 1.45 + 0.37, 0.54); return smoothstep(0.55, 3.6, min(a, b) + 0.22 * max(a, b)); }
  float between(vec3 p, vec3 q, vec3 a, vec3 b) {                 // closest distance between two segments
    vec3 u = q - p, v = b - a, w = p - a; float A = dot(u, u), B = dot(u, v), C = max(dot(v, v), 1e-5), D = dot(u, w), E = dot(v, w), n = max(A * C - B * B, 1e-5);
    float s = clamp((B * E - C * D) / n, 0.0, 1.0), t = clamp((B * s + E) / C, 0.0, 1.0); s = clamp((B * t - D) / A, 0.0, 1.0); return length(w + u * s - v * t); }
  float passes(vec3 p, vec3 q, float blur) { float l = 1.0; for (int i = 0; i < 8; i++) l *= smoothstep(uLimbA[i].w * (0.92 - blur), uLimbA[i].w * (1.08 + blur), between(p, q, uLimbA[i].xyz, uLimbB[i])); return l; }
  // procedural value noise, three octaves
  float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0);
    return mix(mix(mix(h31(i), h31(i + e.yxx), f.x), mix(h31(i + e.xyx), h31(i + e.yyx), f.x), f.y), mix(mix(h31(i + e.xxy), h31(i + e.yxy), f.x), mix(h31(i + e.xyy), h31(i + e.yyy), f.x), f.y), f.z); }
  float fbm3(vec3 p) { return 0.55 * noise3(p) + 0.29 * noise3(p * 2.13 + 7.1) + 0.16 * noise3(p * 4.31 + 3.7); }
`;

export const LIGHT_GLSL = /* glsl */ `
  uniform float uTime, uPower, uHue, uFlow, uBeam, uDrift, uFlash; uniform vec3 uLook; uniform vec4 uPortal, uMeteor; uniform sampler2D tSky, tNoise, tCloud;
  // perceptually even colour wheel (OKLCH -> linear sRGB)
  vec3 hue(float h) {
    float a = 6.2831853 * h; vec3 lab = vec3(0.72, 0.185 * cos(a), 0.185 * sin(a));
    float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z, m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z, s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
    l = l * l * l; m = m * m * m; s = s * s * s;
    return max(vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s), 0.0);
  }
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // painted Milky Way (tools/make_sky.py; clouds: tools/make_clouds.py), 120 x 60 degrees straight ahead, hanging high above a bank of sea cloud
  float gCloud = 0.0;                                            // how much cloud the last sample met
  vec3 sky(vec3 d, float lod) {
    float y = max(d.y, 0.0), az = atan(d.x, -d.z), el = asin(min(y, 1.0));
    // the galaxy sweeps and turns slowly about its core, and its gas streams along eddies (two overlapping phases hide the reset)
    vec2 p = vec2(az, el - 0.085) - vec2(0.08, 0.15); float turn = 0.13 * sin(uDrift * 0.043), ct = cos(turn), st = sin(turn); p = mat2(ct, st, -st, ct) * p + vec2(0.08 + 0.10 * sin(uDrift * 0.031), 0.15 + 0.012 * sin(uDrift * 0.05));
    vec2 u = vec2(p.x / 2.0943951 + 0.5, abs(p.y) / 1.0471976);
    // depth: bright gas hangs in front of dark dust, so it slides further when the viewer moves or the page scrolls
    vec3 s = vec3(0.0); { float deep = textureLod(tSky, u, 5.0).g; u += uLook.xy * (0.004 + 0.045 * deep); u.y = abs(u.y - uLook.z * (0.05 + 0.16 * deep));
    if (lod > 1.4) s = textureLod(tSky, u, lod).rgb; else {                           // blurred reflections do not need the streaming
    vec2 eddy = texture2D(tNoise, u * vec2(2.4, 1.2) + uDrift * 0.0012).rg - 0.5; eddy = vec2(eddy.y, -eddy.x) * vec2(0.030, 0.060);
    float a = fract(uDrift * 0.055), b = fract(a + 0.5); s = mix(textureLod(tSky, u + eddy * (a - 0.5), lod).rgb, textureLod(tSky, u + eddy * (b - 0.5), lod).rgb, abs(2.0 * a - 1.0)); } } s = s * (0.07 + 0.80 * s);
    s *= 1.0 - 0.72 * uPower * smoothstep(0.0, 1.2, uPortal.x);             // the eye adapts once the portal opens
    if (uFlash > 0.0) { vec2 h = uMeteor.xy, g = uMeteor.zw - h, q = vec2(az, el) - h; float k = clamp(dot(q, g) / max(dot(g, g), 1e-6), 0.0, 1.0), w = 0.00055 * (1.0 - 0.7 * k) * exp2(max(lod - 1.0, 0.0) * 0.8), d = length(q - g * k);
      s += uFlash * vec3(0.80, 0.92, 1.0) * ((1.0 - k) * (1.0 - k) * 2.6 * exp(-d * d / (w * w)) + 0.10 * exp(-dot(q, q) / 0.00006)); }
    // the cloud bank: long flat layers near the horizon, torn open higher up; nearest of all, so it shifts the most
    // reflections on rough water (high lod) see it softer and further overhead
    vec2 w = vec2(az + uLook.x * 0.085, el * (1.0 + 0.40 * uLook.y)); float rough = clamp((lod - 1.2) * 0.45, 0.0, 1.0); vec3 k = textureLod(tCloud, vec2(w.x / 2.0943951 + 0.5 + uTime * 0.0007, max(w.y, 0.002) / 0.5585), max(lod - 1.0, 0.0)).rgb;
    float e = el - (k.r - 0.5) * 0.20 - (k.g - 0.5) * 0.10; gCloud = 1.0 - smoothstep(mix(0.055, -0.10, rough), mix(0.225, 0.62, rough), e);
    vec3 cloud = mix(vec3(0.052, 0.054, 0.058), vec3(0.205, 0.178, 0.150), smoothstep(0.12, 0.90, k.g)) * (0.52 + 0.90 * exp(-el * 5.0)); cloud += vec3(0.105, 0.078, 0.055) * exp(-(el - 0.075) * (el - 0.075) * 420.0) * smoothstep(0.35, 0.85, k.g);
    cloud = mix(cloud, vec3(0.185, 0.172, 0.155), exp(-el * 34.0));                  // everything drowns in sea mist at the horizon
    cloud *= mix(vec3(1.0), hue(az * 0.42 + uHue + 0.02) * 1.9, 0.07) * (1.0 - 0.45 * uPower * smoothstep(0.0, 1.2, uPortal.x));
    return mix(s + vec3(0.0030, 0.0045, 0.0085), cloud, gCloud * 0.98);
  }
  // starlight falling through the haze in separate shafts, one of them on the astronaut
  const vec3 BEAM = vec3(-0.3939, 0.8754, -0.2801);
  vec3 beam(vec3 P) {
    vec3 q = P - vec3(0.0, 0.9, 0.0); vec3 e1 = normalize(cross(BEAM, vec3(0.0, 0.0, 1.0))), e2 = cross(BEAM, e1); vec2 k = vec2(dot(q, e1), dot(q, e2)); float r = dot(k, k);
    float shafts = smoothstep(0.50, 0.74, texture2D(tNoise, vec2(k.x * 0.115 + 0.13 + uTime * 0.0022, k.y * 0.03 + uTime * 0.0012)).g);
    return uBeam * (vec3(0.62, 0.78, 1.0) * 1.15 * exp(-r * 1.9) + vec3(0.55, 0.66, 1.0) * 1.6 * shafts * exp(-r * 0.022));
  }
  // rectangular emitter: white inside, splitting into every hue at its edge
  float gCore = 0.0;                                             // how much of the last sample was the emitter itself
  vec3 portal(vec3 ro, vec3 rd, float soft) {
    gCore = 0.0;
    if (rd.z > -1e-3 || ro.z < uPortal.z + 1e-3 || uPower <= 0.0) return vec3(0.0);
    float t = (uPortal.z - ro.z) / rd.z; vec2 p = ro.xy + rd.xy * t; float cy = uPortal.w + uPortal.y * 0.5;
    vec2 q = abs(vec2(p.x, p.y - cy)) - vec2(uPortal.x, uPortal.y * 0.5);
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), s = soft * (1.0 + t * 0.02) + clamp(fwidth(sd), 0.0, 0.05) * 0.75;
    vec3 h = hue(atan((p.y - cy) * 0.42, p.x) / 6.2831853 + uHue);
    float core = smoothstep(s, -s, sd); gCore = core * min(uPower, 1.0); float o = max(sd, 0.0);
    vec3 inside = mix(vec3(4.2), h * 4.0, 0.80 * exp(min(sd, 0.0) * 11.0));
    vec3 halo = h * (2.4 * exp(-o * 7.0) + 0.55 * exp(-o * 1.7) + 0.13 * exp(-o * 0.42));
    return uPower * mix(halo, inside, core);
  }
`;
