// The water round his legs: runs the 3D fluid (fluid-core.js) and draws what rises above the sea surface.
// One body of water, three ways of drawing it. The surface of the fluid is handed to the sea mesh (ocean.js). Whatever stands clear of that surface
// is melted together into sheets and ropes on screen; and each particle that has torn loose is shown as the handful of drops it would really be.
import * as THREE from 'three';
import { LIGHT_GLSL, WATER_GLSL, shared } from './light.js';
import { FluidCore } from './fluid-core.js';

// light reaching a bit of flying water
const LIT = /* glsl */ `
  vec3 around(vec3 d, float lod) { vec3 s = sky(vec3(d.x, abs(d.y), d.z), lod); return d.y < 0.0 ? mix(s, vec3(0.005, 0.018, 0.020), min(-d.y * 5.0, 0.92)) : s; }
  vec3 arriving(vec3 P) { vec3 to = vec3(clamp(P.x, -uPortal.x, uPortal.x), P.y, uPortal.z) - P; return uPower * (0.15 + 0.85 * smoothstep(0.0, 1.0, uPortal.x)) * mix(vec3(1.0), hue(P.x * 0.12 + uHue + 0.25) * 1.7, 0.55) * 7.0 / (1.0 + dot(to, to) * 0.05); }
  const vec3 MOON = vec3(0.644, 0.552, 0.529);
  vec3 sparkle(vec3 N, vec3 V, vec3 P) { return vec3(1.0, 0.96, 0.90) * 4.0 * pow(max(dot(N, normalize(V + MOON)), 0.0), 90.0) + beam(P) * 5.0 * pow(max(dot(N, normalize(V + BEAM)), 0.0), 60.0); }`;
// where a particle is now: carried on from the last state of the fluid, riding on the wind sea
const FLY = /* glsl */ `attribute vec4 aP, aV; uniform float uTime, uFlow, uAge, uPx; ${WATER_GLSL}
  vec3 fly(vec3 p, vec3 v) { float t = uAge; p += v * t; if (aV.w > 0.0) p.y -= 4.905 * t * t; return vec3(p.x, p.y + seaY(p.xz), p.z); }
  float rnd(float n) { return fract(sin(n * 12.9898) * 43758.5453); }`;
const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const CAPS = [['Shin', 'Foot', 0.092, 0.078], ['Foot', 'Toe', 0.072, 0.058]];      // his boots and shins as solid bodies: from bone, to bone, radii

export class Splash {
  constructor({ low, flow }) {
    this.opt = low ? { h: 0.045, sx: 1.17, sz: 1.575, sy: 0.8, z0: -0.86, x0: -0.585, depth: 0.2025, flow } : { h: 0.04, sx: 1.4, sz: 1.8, z0: -0.98, x0: -0.7, depth: 0.24, flow }; const core = new FluidCore({ ...this.opt, depth: this.opt.h });
    this.nx = core.nx; this.nz = core.nz; this.box = new THREE.Vector4(core.x0, core.z0, core.sx, core.sz); this.max = low ? 2600 : 5000; this.depth = this.opt.depth;
    this.field = new THREE.DataTexture(new Float32Array(this.nx * this.nz * 4), this.nx, this.nz, THREE.RGBAFormat, THREE.FloatType); this.field.minFilter = this.field.magFilter = THREE.LinearFilter; this.field.needsUpdate = true;
    this.spare = { field: new Float32Array(this.nx * this.nz * 4), bits: new Float32Array(this.max * 8) }; this.queue = []; this.legs = Array.from({ length: 4 }, () => [new THREE.Vector4(), new THREE.Vector4()]); this.force = [0, 0, 0, 0]; this.lead = 0.03; this.shown = 0; this.count = 0;
    this.uPx = { value: 0.001 }; this.uAge = { value: 0 }; this.mesh = new THREE.Group();

    this.bits = new THREE.InstancedInterleavedBuffer(new Float32Array(this.max * 8), 8, 1); this.bits.setUsage(THREE.DynamicDrawUsage);
    const quad = (buffer) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aP', new THREE.InterleavedBufferAttribute(buffer, 4, 0)); g.setAttribute('aV', new THREE.InterleavedBufferAttribute(buffer, 4, 4)); g.instanceCount = 0; return g; };

    // --- 1. melt: every particle adds a soft spot to a small off-screen picture; where spots overlap they become one body of water
    this.melt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }); this.spots = quad(this.bits); this.meltScene = new THREE.Scene();
    const spots = new THREE.Mesh(this.spots, new THREE.ShaderMaterial({
      uniforms: { ...shared, uAge: this.uAge, uPx: this.uPx }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `${FLY} varying vec2 vQ; varying vec4 vS;
        void main() { float crowd = fract(aP.w), id = floor(aP.w); vec3 P = fly(aP.xyz, aV.xyz); vec4 c = viewMatrix * vec4(P, 1.0); vec2 v = (mat3(viewMatrix) * aV.xyz).xy; float sp = length(v), r = mix(0.013, 0.027, smoothstep(0.05, 0.6, crowd)) * mix(0.8, 1.25, rnd(id)) * (1.0 - 0.45 * smoothstep(0.12, 0.45, aV.w)), len = r * (1.0 + 0.45 * min(sp, 3.0));
          vec2 up = normalize(v + vec2(0.0, 1e-4)); c.xy += up * position.y * len + vec2(up.y, -up.x) * position.x * r; vQ = position.xy; float air = smoothstep(0.0, 0.16, aV.w) * 0.6 + 0.4 * (1.0 - smoothstep(0.15, 0.75, crowd)) + 0.10 * min(sp, 3.0); vS = vec4(mix(0.22, 1.15, smoothstep(0.10, 0.50, crowd)) * (1.0 - 0.6 * smoothstep(0.10, 0.40, aV.w)), -c.z, air, crowd); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vS; void main() { float d = dot(vQ, vQ); if (d > 1.0) discard; float w = (1.0 - d) * (1.0 - d) * vS.x; gl_FragColor = vec4(w, vS.yzw * w); }`,
    })); spots.frustumCulled = false; this.meltScene.add(spots);

    // --- 2. skin: the melted picture drawn into the scene as a lit surface with true depth, so his legs hide it and it hides them
    this.uRect = { value: new THREE.Vector4(-1, -1, 1, 1) }; const skin = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { ...shared, tMelt: { value: this.melt.texture }, uRect: this.uRect, uInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() } }, ...over,
      vertexShader: 'uniform vec4 uRect; varying vec2 vC; void main() { vC = mix(uRect.xy, uRect.zw, position.xy * 0.5 + 0.5); gl_Position = vec4(vC, 0.0, 1.0); }',
      fragmentShader: `${LIGHT_GLSL} ${LIT} varying vec2 vC; uniform sampler2D tMelt; uniform mat4 uInv, uProj;
        void main() { vec2 u = vC * 0.5 + 0.5, e = 1.0 / vec2(textureSize(tMelt, 0)); vec4 s = texture2D(tMelt, u); if (s.r < 0.12) discard;
          vec3 k = s.gba / s.r; vec4 far = uInv * vec4(vC, 1.0, 1.0); vec3 ray = far.xyz / far.w - cameraPosition; vec3 fwd = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z); vec3 P = cameraPosition + ray * (k.x / dot(ray, fwd));
          // the rim frays the way a thin film does: noise that travels with the water eats into it
          vec2 q = vec2(P.x - P.z * 0.6, P.y) + vec2(0.0, uTime * 0.25); float n = texture2D(tNoise, q * 1.9).r * 0.45 + texture2D(tNoise, q * 6.1 + 0.3).g * 0.35 + texture2D(tNoise, q * 15.0).b * 0.20, cut = 0.24 + 1.45 * max(n - 0.34, 0.0) * (0.35 + k.y), a = smoothstep(cut, cut + 0.20, s.r); if (a < 0.01) discard;
          float l = texture2D(tMelt, u - vec2(e.x, 0.0)).r, r = texture2D(tMelt, u + vec2(e.x, 0.0)).r, b = texture2D(tMelt, u - vec2(0.0, e.y)).r, t = texture2D(tMelt, u + vec2(0.0, e.y)).r;
          vec2 g = vec2(sqrt(r) - sqrt(l), sqrt(t) - sqrt(b)) * 1.5 + (vec2(texture2D(tNoise, q * 7.0).g, texture2D(tNoise, q * 7.0 + 0.5).b) - 0.5) * 0.9; vec3 N = normalize((vec4(-g, 1.0, 0.0) * viewMatrix).xyz), V = normalize(-ray);
          float nv = clamp(dot(N, V), 0.0, 1.0), F = 0.03 + 0.97 * pow(1.0 - nv, 4.0), moonlit = max(dot(N, MOON), 0.0), thin = 1.0 - smoothstep(cut, cut + 0.9, s.r); vec3 back = arriving(P), fall = beam(P);
          vec3 water = vec3(0.0065, 0.0235, 0.0260) * (0.8 + 1.6 * moonlit * moonlit + fall * 0.45) + vec3(0.012, 0.040, 0.042) * (0.15 + 0.35 * thin + back * 0.6), c = mix(water, around(reflect(-V, N), 2.5) * 1.2 + 0.010, F) + sparkle(N, V, P) * 0.22 + back * 0.05;
          // beaten full of air it turns white
          float white = clamp(k.y * 1.25 - 0.12 + 0.55 * (n - 0.45) + 0.25 * thin, 0.0, 0.93); c = mix(c, vec3(0.45, 0.475, 0.465) * (0.20 + 0.42 * moonlit + 0.32 * n + fall * 0.16 + back * 0.45), white);
          float o = a * mix(0.80, 0.97, max(white, 1.0 - thin)); vec4 clip = uProj * viewMatrix * vec4(P, 1.0); gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0); gl_FragColor = vec4(c * o, o); }`,
    })); skin.frustumCulled = false; skin.renderOrder = 6; this.skin = skin; this.mesh.add(skin);

    // --- 3. drops: a particle holds a thimbleful of water; torn loose, it is a few heavy drops and several fine ones that drift apart
    const K = this.per = low ? 10 : 14, D = new THREE.InstancedInterleavedBuffer(this.bits.array, 8, K); D.setUsage(THREE.DynamicDrawUsage); this.dropBits = D; this.dropGeo = quad(D);
    const drops = new THREE.Mesh(this.dropGeo, new THREE.ShaderMaterial({
      uniforms: { ...shared, uAge: this.uAge, uPx: this.uPx }, ...over,
      vertexShader: `${FLY} varying vec2 vQ, vUp; varying vec3 vW; varying float vA;
        void main() { vQ = position.xy; float crowd = fract(aP.w), id = floor(aP.w) + float(gl_InstanceID % ${K}) * 4099.0, loose = smoothstep(0.85, 0.35, crowd) * smoothstep(0.0, 0.03, aV.w); if (loose < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 dir = vec3(rnd(id), rnd(id + 1.7), rnd(id + 3.1)) * 2.0 - 1.0; float t = min(aV.w + uAge, 0.7); vec3 part = dir * 0.30 * (0.3 + rnd(id + 9.0)), v = aV.xyz + part; vec3 P = fly(aP.xyz + dir * 0.012 + part * t, aV.xyz); vW = P;
          float s = min(0.0011 / pow(1.0 - rnd(id + 5.0) * 0.985, 0.52), 0.0085); vec4 c = viewMatrix * vec4(P, 1.0); vec2 f = (mat3(viewMatrix) * v).xy; float least = uPx * -c.z * 0.7, w = max(s, least), wob = 1.0 + 0.20 * smoothstep(0.003, 0.008, s) * sin(uTime * 38.0 + id), len = w * wob + length(f) * 0.0055;
          vA = loose * min(1.0, s / least * 1.1) * mix(1.0, w / len, 0.55); vUp = normalize(f + vec2(0.0, 1e-4)); c.xy += vUp * position.y * len + vec2(vUp.y, -vUp.x) * position.x * w / wob; gl_Position = projectionMatrix * c; }`,
      fragmentShader: `${LIGHT_GLSL} ${LIT} varying vec2 vQ, vUp; varying vec3 vW; varying float vA;
        void main() { float d = dot(vQ, vQ); if (d > 1.0) discard; vec3 back = arriving(vW), fall = beam(vW);
          vec2 q = vUp * vQ.y + vec2(vUp.y, -vUp.x) * vQ.x; vec3 N = normalize((vec4(q, sqrt(1.0 - d), 0.0) * viewMatrix).xyz), V = normalize(cameraPosition - vW); float nv = clamp(dot(N, V), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          vec3 bent = normalize(-V - N * 0.95 * (1.0 - nv * 0.5));        // through the lens the world is upside down
          vec3 c = mix(around(bent, 3.5) * 1.5 + vec3(0.010, 0.022, 0.026), around(reflect(-V, N), 3.0) * 1.6 + 0.02, F) + sparkle(N, V, vW) + (fall * 0.12 + back * 0.16) * (0.25 + 0.75 * smoothstep(0.35, 0.95, d)); c = mix(c, vec3(0.44, 0.46, 0.45) * (0.45 + 0.35 * max(dot(N, MOON), 0.0) + fall * 0.14 + back * 0.4), 0.5);
          float a = vA * smoothstep(1.0, 0.78, d); gl_FragColor = vec4(c * a, a * 0.86); }`,
    })); drops.frustumCulled = false; drops.renderOrder = 7; this.mesh.add(drops);
    try { this.worker = new Worker(new URL('./fluid-worker.js', import.meta.url), { type: 'module' }); this.worker.onmessage = (e) => this.take(e.data); this.worker.onerror = () => { this.worker = null; this.busy = false; }; } catch { this.worker = null; }
  }

  // his legs as capsules in the frame of the fluid
  bodies(joints, sea) {
    const out = [], { x0, z0, flow } = this.opt;
    for (const leg of joints) { const base = sea(leg[1][0][0], leg[1][0][2]) - this.depth, at = leg.map(([p, v]) => [[p[0] - x0, p[1] - base, p[2] - z0], [v[0], v[1], v[2] + flow].map((c) => THREE.MathUtils.clamp(c, -4.5, 4.5))]);
      CAPS.forEach(([, , ra, rb], i) => out.push(...at[i][0], ...at[i + 1][0], ra, rb, ...at[i][1], ...at[i + 1][1])); }
    return out;
  }
  // the answer comes back a few frames later, so the fluid is always asked about that later moment; `lead` learns how much later
  update(dt, suit, sea) {
    if (dt <= 0) return; const now = shared.uTime.value, lead = this.sync || this.hold ? 0 : this.lead; this.queue.push({ dt, bodies: this.bodies(suit.peek(lead), sea) });
    { let o = 0; for (const leg of suit.peek(0)) { const y = sea(leg[1][0][0], leg[1][0][2]), at = leg.map(([p]) => p); CAPS.forEach(([, , ra, rb], i) => { const v = [0, 1, 2].map((k) => (leg[i][1][k] + leg[i + 1][1][k]) / 2), speed = Math.hypot(v[0], v[1], v[2] + this.opt.flow);
      this.force[o] = 1.9 * Math.min(1, speed / 2.2) ** 1.2;      // a planted leg barely stirs the water, one swung through it or stamped down shoves it
      const [a, b] = this.legs[o++]; a.set(at[i][0], at[i][1] - y, at[i][2], ra); b.set(at[i + 1][0], at[i + 1][1] - y, at[i + 1][2], rb); }); } }      // where shins and boots are now, for the ripples (ocean.js)
    if (!this.hold) this.send(now + lead);
    const late = now - this.shown; if (this.shown && !this.hold && !this.sync) this.lead = THREE.MathUtils.clamp(this.lead + THREE.MathUtils.clamp(late, -0.1, 0.1) * 0.03, 0, 0.14); this.uAge.value = THREE.MathUtils.clamp(late, -0.05, 0.08);
  }
  send(at) {
    if (this.busy) { if (this.queue.length > 8 && !this.hold) this.queue.splice(0, this.queue.length - 8); return; }
    // frames that piled up are merged, so a slow processor takes longer steps instead of falling behind
    let steps = this.queue; this.queue = []; if (steps.length > 1 && !this.batch) { const t = steps.reduce((s, q) => s + q.dt, 0); steps = [{ dt: Math.min(t, 0.066), bodies: steps[steps.length - 1].bodies }]; } if (!steps.length) return; this.batch = false;
    const m = { steps, at, field: this.spare.field, bits: this.spare.bits };
    if (this.worker && !this.sync) { if (!this.started) { m.init = this.opt; this.started = true; } this.busy = true; this.worker.postMessage(m, [m.field.buffer, m.bits.buffer]); return; }
    this.core ??= new FluidCore(this.opt); for (const s of steps) { this.core.bodies(s.bodies); const k = Math.max(1, Math.ceil(s.dt * 24 - 0.05)); for (let i = 0; i < k; i++) this.core.step(s.dt / k); } this.take({ ...m, count: this.core.look(m.field, m.bits) });
  }
  take({ field, bits, count, at, ms = 0 }) {
    this.busy = false; this.ms = ms; const f = this.field.image.data; this.field.image.data = field; this.field.needsUpdate = true; const n = count * 8; this.bits.array.set(bits.subarray(0, n)); this.spare = { field: f, bits }; this.shown = at; this.count = count;
    for (const b of [this.bits, this.dropBits]) { b.clearUpdateRanges(); b.addUpdateRange(0, n); b.needsUpdate = true; } this.spots.instanceCount = count; this.dropGeo.instanceCount = count * this.per; this.done?.();
  }
  // everything he has walked so far in one go, so the water is already moving when the curtain rises
  settle() { this.hold = false; this.batch = true; return new Promise((r) => { this.done = () => { this.done = null; r(); }; this.send(shared.uTime.value); }); }

  setSize(w, h) { const k = Math.min(1, 900 / h) * 0.85; this.melt.setSize(Math.max(4, Math.round(w * k)), Math.max(4, Math.round(h * k))); }
  render(renderer, camera) {
    const b = this.box, v = new THREE.Vector3(), r = this.uRect.value.set(1, 1, -1, -1); let behind = false;
    for (let i = 0; i < 8; i++) { v.set(b.x + (i & 1) * b.z, i & 2 ? 1.05 : 0.1, b.y + (i >> 2) * b.w).applyMatrix4(camera.matrixWorldInverse); if (v.z > -0.1) { behind = true; break; } v.applyMatrix4(camera.projectionMatrix); r.set(Math.min(r.x, v.x), Math.min(r.y, v.y), Math.max(r.z, v.x), Math.max(r.w, v.y)); }
    if (behind) r.set(-1, -1, 1, 1); r.set(Math.max(-1, r.x), Math.max(-1, r.y), Math.min(1, r.z), Math.min(1, r.w)); this.mesh.visible = this.count > 0 && r.z > r.x && r.w > r.y; if (!this.mesh.visible) return;
    const m = this.melt, x = Math.floor((r.x * 0.5 + 0.5) * m.width), y = Math.floor((r.y * 0.5 + 0.5) * m.height); m.scissorTest = true; m.scissor.set(x, y, Math.ceil((r.z * 0.5 + 0.5) * m.width) - x, Math.ceil((r.w * 0.5 + 0.5) * m.height) - y);
    const u = this.skin.material.uniforms; u.uInv.value.copy(camera.matrixWorld).multiply(camera.projectionMatrixInverse); u.uProj.value.copy(camera.projectionMatrix);
    const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(m); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(this.meltScene, camera); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto;
  }
}
