// Fog, smoke and light rays. A low-resolution ray march through the air: every step gathers light from the portal and
// the beam of starlight, and asks whether the astronaut's body is standing in the way, so the rays he casts are real shadows.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LIGHT_GLSL, WATER_GLSL, WATER_Y, shared } from './light.js';

const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const LIMBS = [['Head', 'Neck', 0.17], ['Chest', 'Hips', 0.21], ['ThighL', 'ShinL', 0.10], ['ThighR', 'ShinR', 0.10], ['UpperArmL', 'HandL', 0.075], ['UpperArmR', 'HandR', 0.075], ['ShinL', 'FootL', 0.085], ['ShinR', 'FootR', 0.085]];

export class Haze extends Pass {
  constructor(camera, { low }) {
    super(); this.needsSwap = false; this.camera = camera; this.scale = low ? 0.22 : 0.34;
    this.air = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.uniforms = { ...shared, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() } };
    this.march = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: QUAD, depthTest: false, depthWrite: false,
      // distance jumps between neighbouring pixels would make automatic mip selection pick the blurriest noise: always read the same level
      fragmentShader: `#undef texture2D
#define texture2D(s, u) textureLod(s, u, 2.0)
${LIGHT_GLSL} ${WATER_GLSL} varying vec2 vUv; uniform sampler2D tDepth; uniform mat4 uInv; uniform vec3 uCam;
        const int STEPS = ${low ? 11 : 24};
        void main() {
          vec4 e = uInv * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).r * 2.0 - 1.0, 1.0); vec3 ray = e.xyz / e.w - uCam; float reach = length(ray); vec3 rd = ray / reach; float far = min(reach, 30.0);
          if (uPower > 0.0 && rd.z < 0.0) { float tp = (uPortal.z - uCam.z) / rd.z; vec2 q = uCam.xy + rd.xy * tp; if (tp > 0.0 && abs(q.x) < uPortal.x && q.y < uPortal.w + uPortal.y) far = min(far, tp); }
          ivec2 b = ivec2(gl_FragCoord.xy) & 3; int m = b.x ^ b.y; float j = (float(((m & 1) << 3) | ((b.y & 1) << 2) | (m & 2) | ((b.y & 2) >> 1)) + 0.5) / 16.0, T = 1.0, open = smoothstep(0.0, 1.0, uPortal.x), prev = 0.0; vec3 L = vec3(0.0);
          float az = atan(rd.x, -rd.z), cy = uPortal.w + uPortal.y * 0.5; vec3 tone = vec3(0.078, 0.073, 0.070) + 0.008 * hue(az * 0.42 + uHue + 0.02); tone *= 1.0 - 0.6 * open * uPower;
          for (int i = 0; i < STEPS; i++) {
            float k = (float(i) + j) / float(STEPS), t = far * k * sqrt(k), dt = far * (pow((float(i) + 1.0) / float(STEPS), 1.5) - pow(float(i) / float(STEPS), 1.5)); vec3 P = uCam + rd * t; float h = max(P.y - uPortal.w, 0.0);
            // banks of smoke lying on the water, thin haze above
            vec2 g = P.xz + vec2(uTime * 0.07, uFlow); float n = texture2D(tNoise, g * 0.052 + vec2(P.y * 0.10, uTime * 0.004)).r * 0.62 + texture2D(tNoise, g * 0.19 + vec2(-uTime * 0.012, P.y * 0.23 - uTime * 0.009)).g * 0.38; n += (texture2D(tNoise, g * 0.61 + vec2(P.y * 0.5 - uTime * 0.02, uTime * 0.017)).b - 0.5) * 0.16;
            float smoke = smoothstep(0.47, 0.72, n) * exp(-h * 1.55) * smoothstep(1.2, 4.0, t) * mix(0.03, 0.10, smoothstep(5.5, 13.0, t)) * (1.0 - smoothstep(15.0, 26.0, t)), dens = smoke + 0.0085 * exp(-h * 0.10) * (1.0 - smoothstep(20.0, 30.0, t));
            vec3 S = tone * (0.55 + 0.45 * n);
            S += beam(P) * mix(0.72, 0.24, min(smoke * 9.0, 1.0));
            { vec3 l = P - uLimbA[0].xyz - vec3(0.0, 0.0, 0.16), c = P - uLimbA[1].xyz - vec3(0.0, 0.0, 0.2); S += vec3(0.42, 0.78, 1.0) * (0.95 / (1.0 + dot(l, l) * 26.0) + 0.45 / (1.0 + dot(c, c) * 30.0)); }   // his own lamps light the mist around him
            if (uPower > 0.0 && P.z > uPortal.z) {
              vec3 to = vec3(clamp(P.x, -uPortal.x, uPortal.x), clamp(P.y, uPortal.w, uPortal.w + uPortal.y), uPortal.z) - P; float d2 = dot(to, to), d = sqrt(d2);
              vec3 src = vec3(uPortal.x * (fract(j * 7.13 + float(i) * 0.618) * 1.7 - 0.85), clamp(P.y + 0.25, uPortal.w + 0.2, uPortal.w + max(uPortal.y - 0.2, 0.3)), uPortal.z); float lit = 1.0;
              if (P.z > -0.7) lit = passes(P, src, 0.15);
              vec2 o = normalize(P.xy - vec2(0.0, cy * 0.62) + 1e-4);          // shafts fan out from the heart of the light
              float comb = texture2D(tNoise, o * 0.55 + uTime * vec2(0.0045, 0.0031)).g * 0.6 + texture2D(tNoise, o * 1.25 - uTime * vec2(0.0052, 0.0027)).r * 0.4; comb = 0.06 + 4.2 * smoothstep(0.47, 0.68, comb);
              float phase = 0.45 + 2.6 * pow(max(dot(rd, to / d), 0.0), 10.0), side = smoothstep(uPortal.x * 0.5, uPortal.x + 1.1, abs(P.x));
              vec3 col = mix(vec3(1.0), hue(atan((P.y - cy) * 0.42, P.x) / 6.2831853 + uHue) * 1.7, 0.35 + 0.65 * side);
              S += uPower * col * lit * comb * phase * (0.16 + 0.84 * open) * mix(2.0, 0.40, min(smoke * 7.0, 1.0)) / (1.0 + d2 * 0.075); }
            float a = exp(-dens * dt); L += T * (1.0 - a) * S; T *= a; }
          gl_FragColor = vec4(L, 1.0 - T); }`,
    }));
    // both steps below only mix fog samples that lie at a similar distance, so his outline stays crisp instead of smearing into the mist
    const near = `varying vec2 vUv; uniform sampler2D tAir, tDepth; uniform vec2 uPx, uClip; float far(vec2 u) { return uClip.x * uClip.y / (uClip.y - texture2D(tDepth, u).r * (uClip.y - uClip.x)); }`, U = (t) => ({ tAir: { value: t }, tDepth: this.uniforms.tDepth, uPx: { value: new THREE.Vector2() }, uClip: { value: new THREE.Vector2(camera.near, camera.far) } });
    this.calm = this.air.clone();              // 4x4 average: cancels the 4x4 sampling pattern
    this.settle = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: U(this.air.texture), vertexShader: QUAD, depthTest: false, depthWrite: false,
      fragmentShader: `${near} void main() { float d = far(vUv), w = 0.0; vec4 s = vec4(0.0); for (int y = -1; y < 3; y++) for (int x = -1; x < 3; x++) { vec2 u = vUv + uPx * vec2(x, y); float k = 0.001 + step(abs(min(far(u), 11.0) - min(d, 11.0)), 0.14 * min(d, 11.0)); s += texture2D(tAir, u) * k; w += k; } gl_FragColor = s / w; }` }));
    this.lay = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: U(this.calm.texture), vertexShader: QUAD, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      fragmentShader: `${near} void main() { vec2 g = vUv / uPx - 0.5, f = fract(g), o = (floor(g) + 0.5) * uPx; float d = min(far(vUv), 11.0), w = 0.0; vec4 s = vec4(0.0);
          for (int i = 0; i < 4; i++) { vec2 c = vec2(i & 1, i >> 1), u = o + c * uPx, b = mix(1.0 - f, f, c); float k = (b.x * b.y + 0.001) / (0.02 + abs(min(far(u), 11.0) - d) / d); s += texture2D(tAir, u) * k; w += k; } gl_FragColor = s / w; }`,
    }));
  }
  setSize(w, h) { const a = Math.max(2, Math.round(w * this.scale)), b = Math.max(2, Math.round(h * this.scale)); this.air.setSize(a, b); this.calm.setSize(a, b); for (const q of [this.lay, this.settle]) q.material.uniforms.uPx.value.set(1 / a, 1 / b); }
  body(root) { if (root !== this.root) { this.root = root; this.bones = LIMBS.map(([a, b]) => [root.getObjectByName(a), root.getObjectByName(b)]); } this.bones.forEach(([a, b], i) => { const e = a.matrixWorld.elements, f = b.matrixWorld.elements; shared.uLimbA.value[i].set(e[12], e[13] + (i ? 0 : 0.10), e[14], LIMBS[i][2]); shared.uLimbB.value[i].set(f[12], f[13], f[14]); }); }
  render(renderer, write, read) {
    const c = this.camera, u = this.uniforms, auto = renderer.autoClear; u.tDepth.value = read.depthTexture; u.uInv.value.copy(c.matrixWorld).multiply(c.projectionMatrixInverse); u.uCam.value.copy(c.position);
    renderer.autoClear = false; renderer.setRenderTarget(this.air); this.march.render(renderer); renderer.setRenderTarget(this.calm); this.settle.render(renderer); renderer.setRenderTarget(read); this.lay.render(renderer); renderer.autoClear = auto;
  }
}
