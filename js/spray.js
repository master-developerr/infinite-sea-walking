// Water thrown up by the legs, in the order real water does it:
//  1. sheet - a shin that ploughs through the surface peels off a continuous curtain of water. It rises, thins, tears into ropes
//  2. drops - the torn curtain breaks into drops, a few heavy ones and many small ones, each a tiny lens showing the sky behind it
//  3. waves - all of it falls back: every strip of the curtain and every heavy drop strikes the simulated sea and sends out waves (ocean.js)
// Every stroke is thrown differently: its height, width, lean, lobes and raggedness are drawn anew when the leg starts to move.
import * as THREE from 'three';
import { LIGHT_GLSL, WATER_Y, shared } from './light.js';

const R = (a, b) => a + Math.random() * (b - a), bell = () => (Math.random() + Math.random() + Math.random()) / 1.5 - 1, G = 9.81;

// light reaching a bit of flying water; shared by sheets and drops
const LIT = /* glsl */ `
  vec3 around(vec3 d, float lod) { vec3 s = sky(vec3(d.x, abs(d.y), d.z), lod); return d.y < 0.0 ? mix(s, vec3(0.006, 0.020, 0.038), min(-d.y * 5.0, 0.92)) : s; }
  vec3 arriving(vec3 P) { vec3 to = vec3(clamp(P.x, -uPortal.x, uPortal.x), P.y, uPortal.z) - P; return uPower * (0.15 + 0.85 * smoothstep(0.0, 1.0, uPortal.x)) * mix(vec3(1.0), hue(P.x * 0.12 + uHue + 0.25) * 1.7, 0.55) * 7.0 / (1.0 + dot(to, to) * 0.05); }
  const vec3 MOON = vec3(0.644, 0.552, 0.529);
  vec3 sparkle(vec3 N, vec3 V, vec3 P) { return vec3(0.87, 0.93, 1.0) * 5.0 * pow(max(dot(N, normalize(V + MOON)), 0.0), 90.0) + beam(P) * 5.0 * pow(max(dot(N, normalize(V + BEAM)), 0.0), 60.0); }`;

export class Spray {
  constructor({ low }) {
    this.mesh = new THREE.Group(); this.landed = []; this.uPx = { value: 0.001 }; this.rate = low ? 0.6 : 1; this.falling = [];

    // --- sheets: a ring of rows per leg, one row launched per frame, flown entirely by the graphics card
    const U = this.U = low ? 30 : 46, K = this.K = low ? 34 : 60, n = U * K * 2, idx = []; this.row = [0, 0]; this.sO = new Float32Array(n * 4).fill(-9); this.sV = new Float32Array(n * 4); this.sU = new Float32Array(n * 2);
    for (let j = 0; j < 2; j++) for (let k = 0; k < K; k++) for (let u = 0; u < U - 1; u++) { const a = (j * K + k) * U + u, b = (j * K + (k + 1) % K) * U + u; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const s = new THREE.BufferGeometry(); this.aO = new THREE.BufferAttribute(this.sO, 4).setUsage(THREE.DynamicDrawUsage); this.aV = new THREE.BufferAttribute(this.sV, 4).setUsage(THREE.DynamicDrawUsage); this.aU = new THREE.BufferAttribute(this.sU, 2).setUsage(THREE.DynamicDrawUsage);
    s.setAttribute('position', this.aO); s.setAttribute('aV', this.aV); s.setAttribute('aU', this.aU); s.setIndex(idx);
    const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    this.sheet = new THREE.Mesh(s, new THREE.ShaderMaterial({
      uniforms: shared, side: THREE.DoubleSide, ...over,
      // position.xyz: launch point, w: launch time. aV: launch velocity, thickness. aU: place in the film, used to look up its texture
      vertexShader: `attribute vec4 aO; attribute vec4 aV; attribute vec2 aU; uniform float uTime; varying vec3 vW; varying vec2 vU; varying float vT, vK;
        void main() { float t = max(uTime - aO.w, 0.0); vT = t; vK = aV.w; vU = aU; vW = aO.xyz + aV.xyz * t - vec3(0.0, 4.905 * t * t, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: `${LIGHT_GLSL} ${LIT} varying vec3 vW; varying vec2 vU; varying float vT, vK;
        float film(vec2 u) { return texture2D(tNoise, u * vec2(0.62, 0.13)).r * 0.60 + texture2D(tNoise, u * vec2(1.35, 0.42) + 0.31).g * 0.31 + texture2D(tNoise, u * vec2(2.9, 0.9) + 0.67).b * 0.09; }
        void main() { if (vK < 0.02 || vT > 0.62) discard;
          float f = film(vU), tear = mix(0.12, 0.88, smoothstep(0.015, 0.30, vT)) + 0.42 * (1.0 - smoothstep(0.02, 0.45, vK)), a = smoothstep(tear, tear + 0.035, f); if (a < 0.01) discard;
          float rope = 1.0 - smoothstep(tear + 0.02, tear + 0.13, f), e = 0.010; vec2 bump = vec2(film(vU + vec2(e, 0.0)) - f, film(vU + vec2(0.0, e * 2.0)) - f) / e;
          vec3 V = normalize(cameraPosition - vW), dx = dFdx(vW), dy = dFdy(vW), N = normalize(cross(dx, dy) + 1e-9); if (dot(N, V) < 0.0) N = -N; N = normalize(N - (normalize(dx + 1e-9) * bump.x + normalize(dy + 1e-9) * bump.y) * 0.055);
          float nv = clamp(dot(N, V), 0.0, 1.0), F = 0.03 + 0.97 * pow(1.0 - nv, 4.0), root = 1.0 - smoothstep(0.0, 0.13, vT); vec3 back = arriving(vW), fall = beam(vW);
          float moonlit = max(dot(N, MOON), 0.0); vec3 water = vec3(0.0090, 0.0275, 0.0530) * (0.7 + 2.0 * moonlit * moonlit + fall * 0.45) + vec3(0.012, 0.034, 0.050) * (0.15 + fall * 0.12 + back * 0.6), c = mix(water, around(reflect(-V, N), 2.5) * 1.25 + 0.012, F) + rope * (vec3(0.040, 0.054, 0.074) + around(refract(-V, N, 0.75), 3.0) * 0.6 + fall * 0.10 + back * 0.12) + sparkle(N, V, vW) * (0.05 + 0.20 * rope) + back * 0.05;
          // churned full of air it turns white, first at the torn rim, then everywhere
          c = mix(c, vec3(0.47, 0.49, 0.48) * (0.34 + 0.40 * moonlit + 0.30 * f + fall * 0.16 + back * 0.45), clamp(0.30 + 0.45 * rope + vT * 2.2, 0.0, 0.90) * smoothstep(0.30, 0.55, texture2D(tNoise, vU * vec2(3.7, 1.9)).r + rope * 0.3));
          float o = a * clamp(0.62 + 0.35 * rope + 0.40 * F + 0.40 * root, 0.0, 0.97) * smoothstep(0.62, 0.42, vT); gl_FragColor = vec4(c * o, o); }`,
    }));
    s.setAttribute('aO', this.aO); this.sheet.frustumCulled = false; this.sheet.renderOrder = 6; this.mesh.add(this.sheet);

    // --- drops and a trace of mist
    const N = this.n = low ? 1900 : 5200; this.next = 0; this.p = new Float32Array(N * 4); this.v = new Float32Array(N * 4); this.age = new Float32Array(N).fill(9); this.life = new Float32Array(N); this.size = new Float32Array(N); this.owed = [0, 0]; this.wet = [0, 0];
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.ip = new THREE.InstancedBufferAttribute(this.p, 4).setUsage(THREE.DynamicDrawUsage); this.iv = new THREE.InstancedBufferAttribute(this.v, 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', this.ip); g.setAttribute('aV', this.iv); g.instanceCount = N;
    this.drops = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uPx: this.uPx }, ...over,
      // aP: position + radius, aV: velocity + kind (0 hidden, below 1 drop, above 1 mist)
      vertexShader: `attribute vec4 aP, aV; uniform float uPx, uTime; varying vec2 vQ; varying vec3 vW; varying float vA, vMist; varying vec2 vUp;
        void main() { vQ = position.xy; vW = aP.xyz; vMist = step(1.0, aV.w); vA = vMist > 0.5 ? aV.w - 1.0 : aV.w; if (aV.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec4 c = viewMatrix * vec4(aP.xyz, 1.0); vec2 v = (mat3(viewMatrix) * aV.xyz).xy; float s = aP.w, least = uPx * -c.z * 0.7, w = max(s, least); vA *= min(1.0, s / least * 1.1);
          // a shutter's worth of motion stretches it; big ones also wobble like jelly
          float wob = 1.0 + 0.22 * smoothstep(0.003, 0.009, s) * sin(uTime * 38.0 + aP.x * 90.0), len = vMist > 0.5 ? w : w * wob + length(v) * 0.0055; vA *= vMist > 0.5 ? 1.0 : mix(1.0, w / len, 0.55);
          vUp = vMist > 0.5 ? vec2(0.0, 1.0) : normalize(v + vec2(0.0, 1e-4)); c.xy += vUp * position.y * len + vec2(vUp.y, -vUp.x) * position.x * w / (vMist > 0.5 ? 1.0 : wob); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `${LIGHT_GLSL} ${LIT} varying vec2 vQ; varying vec3 vW; varying float vA, vMist; varying vec2 vUp;
        void main() { float d = dot(vQ, vQ); if (d > 1.0) discard; vec3 back = arriving(vW), fall = beam(vW);
          if (vMist > 0.5) { float a = pow(1.0 - d, 2.0) * vA * (0.35 + texture2D(tNoise, vQ * 0.13 + vW.xz * 0.7).g); gl_FragColor = vec4((vec3(0.16, 0.16, 0.16) + fall * 0.3 + back * 0.3) * a, a * 0.5); return; }
          vec2 q = vUp * vQ.y + vec2(vUp.y, -vUp.x) * vQ.x; vec3 N = normalize((vec4(q, sqrt(1.0 - d), 0.0) * viewMatrix).xyz), V = normalize(cameraPosition - vW); float nv = clamp(dot(N, V), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          vec3 bent = normalize(-V - N * 0.95 * (1.0 - nv * 0.5));        // through the lens the world is upside down
          vec3 c = mix(around(bent, 3.5) * 1.5 + vec3(0.010, 0.022, 0.034), around(reflect(-V, N), 3.0) * 1.6 + 0.02, F) + sparkle(N, V, vW) * 1.3 + (fall * 0.12 + back * 0.16) * (0.25 + 0.75 * smoothstep(0.35, 0.95, d)); c = mix(c, vec3(0.44, 0.46, 0.45) * (0.45 + 0.35 * max(dot(N, MOON), 0.0) + fall * 0.14 + back * 0.4), 0.55);
          float a = vA * smoothstep(1.0, 0.78, d); gl_FragColor = vec4(c * a, a * 0.86); }`,
    })); this.drops.frustumCulled = false; this.drops.renderOrder = 7; this.mesh.add(this.drops);
    this.mood = [this.temper(), this.temper()]; this.busy = [0, 0]; this.arc = [0, 0]; this.t0 = -1;
  }

  // the character of one stroke
  temper() { const lobes = [1, 2, 3, 5].map((k) => [k, R(0, 6.28), R(0.10, 0.34) / k ** 0.6]), strong = Math.random(); return { up: 0.58 + 0.56 * strong ** 1.8, out: R(0.95, 1.6), wide: R(1.15, 1.95), lean: R(-0.45, 0.45), ragged: R(0, 1), many: R(0.35, 1) + 1.1 * strong ** 3, seed: R(0, 40), lobes }; }
  shape(m, x) { return Math.max(0.12, 0.72 + m.lobes.reduce((s, [k, p, a]) => s + a * Math.sin(k * x * 3 + p), 0)) * Math.cos(Math.min(1, Math.abs(x)) * 1.5) ** 0.8; }        // x: -1..1 across the bow

  emit(x, y, z, vx, vy, vz, size, life, mist) { const i = this.next; this.next = (i + 1) % this.n; this.p[i * 4] = x; this.p[i * 4 + 1] = y; this.p[i * 4 + 2] = z; this.p[i * 4 + 3] = size; this.v[i * 4] = vx; this.v[i * 4 + 1] = vy; this.v[i * 4 + 2] = vz; this.v[i * 4 + 3] = mist ? 1.001 : 0.99; this.age[i] = 0; this.life[i] = life * (mist ? -1 : 1); this.size[i] = size; }
  // drop radii follow a power law: many fine, few heavy
  radius(big = 1) { return Math.min(0.0014 / (1 - Math.random() * 0.985) ** 0.60, 0.0135) * R(0.85, 1.15) * big; }

  // a foot stamping down pushes a low crown out of the surface
  plunge(l, force) { if (!l) return; const n = Math.round(R(6, 20) * force * this.rate); for (let i = 0; i < n; i++) { const a = R(0, 6.283), s = R(0.25, 0.75); this.emit(l.x + Math.sin(a) * 0.12, l.y + 0.01, l.z + Math.cos(a) * 0.13, Math.sin(a) * s, R(0.5, 1.35) * force, Math.cos(a) * s - 0.3, this.radius(), 2); } }

  // legs: [{ x, y, z, vx, vz, speed }]: where each shin cuts the surface and its velocity against the water; flow: how fast the water itself slides past
  update(dt, legs, flow) {
    if (dt <= 0) return; const now = shared.uTime.value, { U, K, sO, sV, sU } = this, start = 0.80;
    legs.forEach((l, j) => {
      const e = Math.max(l.speed - start, 0), m = this.mood[j], dir = Math.atan2(l.vx, l.vz) + m.lean * 0.35;
      if (e > 0 && !this.busy[j]) this.mood[j] = this.temper(); this.busy[j] = e > 0; this.wet[j] = e > 0 ? 1 : this.wet[j] * Math.exp(-dt * 0.9); this.arc[j] += l.speed * dt;
      const k = this.row[j], next = (k + 1) % K, base = (j * K + k) * U, k01 = Math.min(1, e / 0.55), s = l.speed, thick = k01 * k01 * (3 - 2 * k01);
      for (let u = 0; u < U; u++) { const x = u / (U - 1) * 2 - 1, a = dir + x * m.wide, h = this.shape(m, x) * (1 + 0.10 * Math.sin(now * 23 + u * 1.7) * m.ragged), i = base + u, sa = Math.sin(a), ca = Math.cos(a), o = s * (0.20 + 0.20 * h) * m.out;
        sO[i * 4] = l.x + sa * 0.088; sO[i * 4 + 1] = l.y - 0.012; sO[i * 4 + 2] = l.z + ca * 0.098; sO[i * 4 + 3] = now;
        sV[i * 4] = sa * o + l.vx * 0.22; sV[i * 4 + 1] = (0.18 + 0.66 * s) * h * m.up; sV[i * 4 + 2] = ca * o + l.vz * 0.30 - flow; sV[i * 4 + 3] = thick * (1 - Math.abs(x) ** 6); sU[i * 2] = x * m.wide * 0.9 + m.seed; sU[i * 2 + 1] = this.arc[j] * 2.2 + m.seed; }
      for (let u = 0; u < U; u++) sV[((j * K + next) * U + u) * 4 + 3] = 0;               // the oldest row is cut loose so the ring never joins up
      this.row[j] = next;
      // book the moment and place where this strip will hit the water again; the longer and higher it flew, the harder it lands
      if (thick > 0.05) for (const f of [0.22, 0.42, 0.58, 0.78]) { const i = (base + Math.round((f + R(-0.08, 0.08)) * (U - 1))) * 4, up = sV[i + 1], t = 2 * up / G; if (t > 0.05) this.falling.push([now + t, sO[i] + sV[i] * t, sO[i + 2] + sV[i + 2] * t, Math.min(0.42 * thick * up * dt, 0.014), 0.055 + 0.035 * up]); }

      // drops: some leave with the curtain, most are shed by it as it tears
      this.owed[j] += e ** 1.1 * 1500 * m.many * this.rate * dt;
      for (; this.owed[j] > 1; this.owed[j]--) {
        const back = Math.random() < 0.3 ? 0 : Math.floor(R(0.06, 0.24) / dt), r = (k - back + K * 9) % K; if (back >= K) continue; let x, tries = 0; do x = R(-0.95, 0.95); while (Math.random() > this.shape(m, x) && ++tries < 4);
        const i = (j * K + r) * U + Math.round((x + 1) / 2 * (U - 1)), t = Math.min(now - sO[i * 4 + 3], 0.4); if (sV[i * 4 + 3] <= 0.02) continue; const w = i * 4, sp = 0.10 + 0.10 * s, gx = bell() * sp, gy = bell() * sp + 0.06, gz = bell() * sp;
        this.emit(sO[w] + sV[w] * t, sO[w + 1] + sV[w + 1] * t - G / 2 * t * t + 0.004, sO[w + 2] + sV[w + 2] * t, sV[w] * R(0.9, 1.25) + gx, sV[w + 1] * R(0.92, 1.18) - G * t + gy, (sV[w + 2] + flow) * R(0.9, 1.25) - flow + gz, this.radius(), 2);
        // ropes break into strings of beads that travel together
        if (Math.random() < 0.22) for (let b = 1, c = 2 + Math.random() * 4; b < c; b++) this.emit(sO[w] + sV[w] * t, sO[w + 1] + sV[w + 1] * t - G / 2 * t * t + 0.004 + b * 0.009, sO[w + 2] + sV[w + 2] * t, sV[w] + gx * 0.8, sV[w + 1] - G * t + gy + b * 0.05, sV[w + 2] + gz * 0.8, this.radius(0.8), 2);
      }
      if (Math.random() < e * 5 * dt * this.rate) this.emit(l.x + bell() * 0.12, l.y + 0.05, l.z + 0.1, l.vx * 0.2, R(0.1, 0.3), -flow * 0.7, R(0.05, 0.10), R(0.4, 0.8), true);
      if (Math.random() < dt * 26 * this.wet[j]) this.emit(l.x + R(-0.075, 0.075), l.y + R(0.05, 0.26), l.z + R(-0.02, 0.10), l.vx * 0.3, 0, l.vz * 0.35 - flow, R(0.0014, 0.0034), 1.5);            // running off knee and shin
    });
    this.landed.length = 0; this.falling = this.falling.filter((f) => { if (f[0] > now) return true; this.landed.push(f.slice(1)); return false; }); const strips = this.landed.length; const sea = legs.length ? (legs[0].y + legs[1].y) / 2 : WATER_Y;
    for (let i = 0, o = 0; i < this.n; i++, o += 4) {
      const mist = this.life[i] < 0, L = Math.abs(this.life[i]); if (this.age[i] > L) { this.v[o + 3] = 0; continue; } this.age[i] += dt;
      const drag = Math.exp(-dt * (mist ? 2.6 : 0.0009 / Math.max(this.size[i], 0.0008))), air = -flow * 0.4; this.v[o] *= drag; this.v[o + 1] = this.v[o + 1] * drag - (mist ? 0.5 : G) * dt; this.v[o + 2] = air + (this.v[o + 2] - air) * drag;
      for (let k = 0; k < 3; k++) this.p[o + k] += this.v[o + k] * dt; const t = this.age[i] / L;
      if (mist) { this.p[o + 3] = this.size[i] * (1 + 2.6 * t); this.v[o + 3] = 1.001 + 0.08 * (1 - t) ** 2 * Math.min(1, t * 8); }
      else if (this.p[o + 1] < sea - 0.01 && this.v[o + 1] < 0) { this.age[i] = 9; this.v[o + 3] = 0; const r = this.size[i]; if (r > 0.0024 && this.landed.length < strips + 8) this.landed.push([this.p[o], this.p[o + 2], Math.min(r * 2.4, 0.020), 0.046 + r * 3.0]); }
    }
    this.ip.needsUpdate = this.iv.needsUpdate = this.aO.needsUpdate = this.aV.needsUpdate = this.aU.needsUpdate = true;
  }
}
