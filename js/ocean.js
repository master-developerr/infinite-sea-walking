// Endless water, two simulations combined:
//  1. wind chop  - a spectrum of waves obeying deep-water dispersion (w = sqrt(gk)), synthesised on the GPU every frame
//  2. leg wake   - a 2D wave equation around the astronaut, driven by the volume each shin pushes aside and the weight of each footfall
// Both ride on the low swell from light.js. The sea itself never breaks; white water appears only where his legs churn it, then thins and dissolves.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { LIGHT_GLSL, WATER_GLSL, WATER_Y, WAKE, shared, swellY } from './light.js';

const TILE = WAKE.tile, WAVES = 36, REGION = WAKE.size, PER = 8;                      // PER: impulses the wake can take in one 1/120 s step
const QUAD = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const rnd = (() => { let s = 20; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296; })();

export class Ocean {
  constructor(renderer, { low, walkSpeed }) {
    this.renderer = renderer; this.speed = walkSpeed; this.travel = 0; this.acc = 0; this.quad = new FullScreenQuad();
    const n = this.n = low ? 400 : 768, floatOK = renderer.extensions.has('EXT_color_buffer_float') && renderer.extensions.has('OES_texture_float_linear');
    const simOpt = { type: floatOK ? THREE.FloatType : THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };

    // --- open sea spectrum: integer wave vectors so the tile repeats seamlessly
    const waves = [];
    for (let i = 0; i < WAVES; i++) {
      const cycles = 1 + 15 * (i / WAVES) ** 1.5, a = Math.PI * 0.5 + 0.5 + (rnd() + rnd() - 1) * 1.9;
      const kx = Math.round(Math.cos(a) * cycles) || (i % 3 ? 0 : 1), kz = Math.round(Math.sin(a) * cycles) || 1, k = Math.hypot(kx, kz) * 2 * Math.PI / TILE;
      waves.push(new THREE.Vector4(kx, kz, 0.043 * (0.6 + 0.8 * rnd()) / k, rnd() * 6.283));
    }
    this.waves = waves; this.sea = new THREE.WebGLRenderTarget(low ? 256 : 512, low ? 256 : 512, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: low ? 4 : 16 });
    this.seaMat = new THREE.ShaderMaterial({
      uniforms: { uW: { value: waves }, uTime: shared.uTime }, vertexShader: QUAD, depthTest: false, depthWrite: false,
      fragmentShader: `varying vec2 vUv; uniform vec4 uW[${WAVES}]; uniform float uTime;
        void main() { float h = 0.0; vec2 g = vec2(0.0), at = vUv; const float DRAG = ${(0.8 / TILE).toFixed(5)};
          for (int i = 0; i < ${WAVES}; i++) { vec4 w = uW[i]; vec2 k = w.xy * ${(2 * Math.PI / TILE).toFixed(8)}; float p = 6.2831853 * dot(w.xy, at) - sqrt(9.81 * length(k)) * uTime + w.w, s = exp(sin(p) - 1.0), d = s * cos(p); h += w.z * (s - 0.4658); g += w.z * k * d; at -= normalize(w.xy) * d * w.z * DRAG; }   // sharp crests, wide troughs; long waves bunch the short ones up on their crests
          gl_FragColor = vec4(h, g, dot(g, g)); }`,
    });

    // --- wake: R height, G velocity, B white water. The grid travels with the water, shifting by whole cells so nothing blurs
    this.a = new THREE.WebGLRenderTarget(n, n, simOpt); this.b = this.a.clone();
    [this.a, this.b].forEach((t) => { renderer.setRenderTarget(t); renderer.clear(); }); renderer.setRenderTarget(null);
    this.simMat = new THREE.ShaderMaterial({
      uniforms: { tS: { value: null }, uShift: { value: 0 }, uC: { value: 0 }, uLegs: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uDrops: { value: Array.from({ length: PER }, () => new THREE.Vector4()) } }, vertexShader: QUAD, depthTest: false, depthWrite: false,
      fragmentShader: `uniform sampler2D tS; uniform float uShift, uC; uniform vec4 uLegs[2]; uniform vec4 uDrops[${PER}];
        const int N = ${n}; vec4 at(ivec2 p) { return texelFetch(tS, clamp(p, ivec2(0), ivec2(N - 1)), 0); }
        float vol(vec2 p, vec2 c) { vec2 d = (p - c) / vec2(0.088, 0.100); return 0.135 * exp(-dot(d, d) * 1.25); }
        void main() { ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(0, int(uShift)); vec4 s = at(p);
          vec4 mean = 0.2 * (at(p + ivec2(1, 0)) + at(p - ivec2(1, 0)) + at(p + ivec2(0, 1)) + at(p - ivec2(0, 1))) + 0.05 * (at(p + ivec2(1, 1)) + at(p + ivec2(-1, 1)) + at(p + ivec2(1, -1)) + at(p - ivec2(1, 1))); float avg = mean.r, foam = mix(s.b, mean.b, 0.10) * 0.9964;
          float vel = (s.g + (avg - s.r) * uC) * 0.9988, h = (mix(s.r, avg, 0.030) + vel) * 0.9998;   // a little viscosity keeps the waves round and heavy
          vec2 w = (gl_FragCoord.xy / float(N) - 0.5) * ${REGION.toFixed(1)};
          for (int i = 0; i < 2; i++) { h += vol(w, uLegs[i].xy) - vol(w, uLegs[i].zw); vec2 d = w - uLegs[i].xy; foam += 0.036 * smoothstep(0.8, 2.2, length(uLegs[i].xy - uLegs[i].zw) * 120.0) * exp(-dot(d, d) * 26.0); }
          for (int i = 0; i < ${PER}; i++) { vec2 d = w - uDrops[i].xy; float r = dot(d, d) / max(uDrops[i].w * uDrops[i].w, 1e-6); h -= uDrops[i].z * (1.0 - r) * exp(-r); foam += uDrops[i].z * 11.0 * exp(-r * 0.7); }
          vec2 e = smoothstep(0.0, 0.08, 0.5 - abs(gl_FragCoord.xy / float(N) - 0.5)); h *= mix(0.94, 1.0, e.x * e.y);
          gl_FragColor = vec4(clamp(h, -0.3, 0.3), vel, min(foam, 1.3), 1.0); }`,
    });

    // --- surface
    this.virtual = new THREE.PerspectiveCamera(); this.virtual.layers.set(1);
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: low ? 0 : 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    shared.tSea.value = this.sea.texture; this.uniforms = { ...shared, tMirror: { value: this.mirror.texture }, uMirror: { value: new THREE.Matrix4() } };
    const Y = WATER_Y.toFixed(3), mat = new THREE.ShaderMaterial({
      // whatever lies under the surface has written into the alpha channel how much of itself survives the water above it (see suit.js); open water is opaque
      uniforms: this.uniforms, defines: low ? { LITE: '' } : {}, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstAlphaFactor, blendDst: THREE.DstAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
      vertexShader: `uniform float uTime, uFlow; ${WATER_GLSL} varying vec3 vP;
        void main() { vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; p.y = waterY(p.xz); vP = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `${LIGHT_GLSL} ${WATER_GLSL} varying vec3 vP; uniform sampler2D tMirror; uniform mat4 uMirror;
        void main() {
          vec3 V = cameraPosition - vP; float dist = length(V), r = length(vP.xz); V /= dist; vec2 q = vP.xz + vec2(0.0, uFlow);
          vec4 s0 = texture2D(tSea, q / ${TILE.toFixed(1)}), s1 = texture2D(tSea, R1 * q / 5.3), s2 = texture2D(tSea, R2 * q / 1.7), s3 = texture2D(tSea, R1 * q.yx / 0.62 + uTime * 0.013); vec3 sw = swell(vP.xz);
          float calm = mix(1.0, 0.55, smoothstep(30.0, 160.0, dist)); vec2 g = (s0.yz + 0.62 * (s1.yz * R1) + 0.42 * (s2.yz * R2) + 0.30 * (1.0 - smoothstep(4.0, 14.0, dist)) * s3.zy) * calm + sw.yz;
          float lost = max(s0.w - dot(s0.yz, s0.yz), 0.0) + 0.5 * max(s1.w - dot(s1.yz, s1.yz), 0.0);        // slope hidden by distance becomes blur
          vec2 u = wakeUv(vP.xz), e = vec2(1.0 / ${n.toFixed(1)}, 0.0), k = smoothstep(vec2(0.5), vec2(0.40), abs(u - 0.5)); float near = k.x * k.y, wk = 0.0, lift = 0.0, foam = 0.0;
          if (near > 0.0) { vec2 w = vec2(texture2D(tWake, u + e.xy).r - texture2D(tWake, u - e.xy).r, texture2D(tWake, u + e.yx).r - texture2D(tWake, u - e.yx).r) * ${(n / REGION / 2).toFixed(4)};
            vec4 ws = texture2D(tWake, u); lift = near * ws.r; foam = near * ws.b; wk = near * dot(w, w); g += near * w / (1.0 + 0.7 * length(w)); }
          vec3 N = normalize(vec3(-g.x, 1.0, -g.y)); float nv = max(dot(N, V), 0.02), F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); F *= 0.90;

          // --- planar reflection: sky and portal by maths, the astronaut from the mirrored camera, bent by the same normal
          vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.004; R = normalize(R);
          vec3 refl = sky(R, 1.5 + 5.0 * sqrt(lost)) + portal(vP, R, 0.03 + 0.55 * sqrt(lost));
          vec4 m = uMirror * vec4(vP.x, ${Y}, vP.z, 1.0); vec2 mu = m.xy / m.w + N.xz * vec2(0.50, 0.80) * min(1.0, 3.0 / dist);
          vec4 body = textureLod(tMirror, mu, 0.4 + 3.0 * length(g)); 
          refl = mix(refl, body.rgb / max(body.a, 1e-3), body.a);

          // --- light arriving here, with the soft shadow he throws on the water
          vec2 toP = vec2(clamp(vP.x, -uPortal.x, uPortal.x), uPortal.z) - vP.xz; float pd = length(toP), shade = 1.0, shadeP = 1.0, contact = 1.0;
          if (r < 5.0) { vec3 p = vP + vec3(0.0, 0.01, 0.0); if (r < 2.6) shade = passes(p, p + BEAM * 2.6, 0.30); if (uPower > 0.0 && vP.z > -0.8) shadeP = mix(passes(p, vec3(toP.x + vP.x, ${Y} + 1.6, uPortal.z), 0.55), 1.0, smoothstep(2.0, 5.0, r));
            for (int i = 6; i < 8; i++) { vec2 d = vP.xz - mix(uLimbA[i].xz, uLimbB[i].xz, clamp((uLimbA[i].y - ${Y}) / max(uLimbA[i].y - uLimbB[i].y, 0.05), 0.0, 1.0)); contact *= 1.0 - 0.55 * exp(-dot(d, d) * 34.0); } }
          vec3 lit = shadeP * uPower * smoothstep(0.0, 0.8, uPortal.x) * mix(vec3(1.0), hue(vP.x * 0.055 + uHue + 0.25) * 1.6, 0.75) * 2.6 / (1.0 + pd * pd * 0.16), fall = beam(vP) * shade;

          // --- the body of the water: dark grey-green that scatters light instead of letting us see through it
          vec3 relief = normalize(vec3(-g.x * 2.4, 1.0, -g.y * 2.4)); float moon = max(dot(relief, vec3(0.644, 0.552, 0.529)), 0.0), high = vP.y - ${Y}, crest = smoothstep(-0.5, 1.0, high / 0.16);
          vec3 blue = vec3(0.0058, 0.0215, 0.0240); float wash = 0.75 + 0.5 * texture2D(tNoise, q * 0.043).r;
          vec3 c = blue * wash * contact * (0.34 + 0.95 * moon * moon * mix(0.5, 1.0, shade) + 0.55 * crest + fall * 0.40 + lit * 1.05);
          // subsurface scattering: a crest is thin, so light from behind glows through it green-blue
          vec3 Lg = normalize(vec3(0.10, 0.30, -0.95) + 0.45 * N); float through = pow(clamp(dot(V, -Lg), 0.0, 1.0), 3.0); vec3 Lp = normalize(vec3(toP.x, 1.2, toP.y) + 0.45 * N * pd);
          c += vec3(0.010, 0.048, 0.050) * contact * crest * (0.14 * through + fall * 0.05 + lit * (0.08 + 0.45 * pow(clamp(dot(V, -Lp), 0.0, 1.0), 2.0)));
          c += vec3(0.005, 0.020, 0.022) * clamp(lift * 14.0, 0.0, 1.0) * contact * (0.30 + fall * 0.30 + lit * 0.6);        // the wave his leg pushes up

          c = mix(c, refl, F * mix(0.75, 1.0, contact)); c += lit * 0.035 * smoothstep(0.03, 0.5, wk) + fall * (0.10 * pow(max(dot(R, BEAM), 0.0), 40.0) + 3.0 * pow(max(dot(R, BEAM), 0.0), 900.0));
          // white water: a lace of bubbles, solid where it was just churned, breaking into strands as it thins
          if (foam > 0.015) { float a = min(foam, 1.0); vec2 fq = q + g * 0.09 + (texture2D(tNoise, q * 1.3).rg - 0.5) * 0.10; float big = texture2D(tNoise, fq * 1.1 + 0.4).b, lace = big * 0.22 + texture2D(tNoise, fq * 4.3 + 0.2).r * 0.36 + texture2D(tNoise, fq * 11.0 + 0.6).g * 0.42;
            float strands = smoothstep(0.66 - 0.34 * a, 0.90 - 0.24 * a, lace); vec3 light = 0.16 + 0.36 * moon * mix(0.5, 1.0, shade) + 0.55 * lace * lace + fall * 0.14 + lit * 0.7;
            c = mix(c, vec3(0.115, 0.165, 0.165) * light, smoothstep(0.0, 0.8, a) * 0.55);      // air trapped below the surface: milky green
            c = mix(c, vec3(0.45, 0.475, 0.465) * light * mix(0.75, 1.0, contact), strands * 0.86); }
          if (dist > 18.0) { vec3 air = sky(normalize(vec3(-V.x, max(-V.y, 0.0) + 0.006, -V.z)), 4.0); c = mix(c, air, 0.90 * (1.0 - exp(-(dist - 18.0) * 0.0075))); }
          // beyond the portal we look at the water through its light
          float behind = uPortal.z - vP.z; vec3 beam = portal(cameraPosition, -V, 0.004); if (behind > 0.0) { c = c * (1.0 - gCore) + beam * mix(mix(F, 1.0, smoothstep(0.0, 9.0, behind)), 1.0, gCore); }
          c += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.0022;
          gl_FragColor = vec4(max(c, 0.0), 1.0); }`,
    });
    // rings get wider with distance: fine around the legs, reaching past the horizon
    // beyond the wake most of the fan points ahead, where the camera always looks, so distant hills keep a clean outline
    const rings = low ? 240 : 340, seg = low ? 256 : 400, pos = new Float32Array((rings + 1) * (seg + 1) * 3), idx = [];
    for (let r = 0, o = 0; r <= rings; r++) { const R = 0.02 + 900 * (Math.exp(r / rings * 8.2) - 1) / (Math.exp(8.2) - 1); for (let s = 0; s <= seg; s++, o += 3) { const x = s / seg * 2 - 1, f = Math.min(1, Math.max(0, (R - 4) / 10)), a = Math.PI * (x + f * (0.30 * x + 0.70 * x * x * x - x)); pos[o] = Math.sin(a) * R; pos[o + 2] = -Math.cos(a) * R; } }
    for (let r = 0; r < rings; r++) for (let s = 0; s < seg; s++) { const i = r * (seg + 1) + s; idx.push(i, i + 1, i + seg + 1, i + 1, i + seg + 2, i + seg + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.position.y = WATER_Y; this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.prev = null; this.drops = [];
  }

  // the same water height as waterY() in light.js, for one spot, on the processor (without the wake)
  heightAt(x, z) {
    const z1 = z + shared.uFlow.value, t = shared.uTime.value, layer = (u, v) => { let h = 0; for (const w of this.waves) { const len = Math.hypot(w.x, w.y), s0 = 6.2831853 * (w.x * u + w.y * v) - Math.sqrt(9.81 * len * 2 * Math.PI / TILE) * t + w.w, s = Math.exp(Math.sin(s0) - 1), d = s * Math.cos(s0) * w.z * 0.8 / TILE / len; h += w.z * (s - 0.4658); u -= w.x * d; v -= w.y * d; } return h; };
    return WATER_Y + swellY(x, z) + Math.exp(-Math.hypot(x, z) * 0.030) * (layer(x / TILE, z1 / TILE) + 0.30 * layer((0.788 * x - 0.616 * z1) / 5.3, (0.616 * x + 0.788 * z1) / 5.3));
  }

  pass(material, target) { this.quad.material = material; this.renderer.setRenderTarget(target); this.quad.render(this.renderer); }

  // legs: world x/z where each shin crosses the surface
  update(dt, legs) {
    const cell = REGION / this.n, STEP = 1 / 120, U = this.simMat.uniforms, z0 = WAKE.z0;
    shared.uFlow.value += this.speed * dt; this.pass(this.seaMat, this.sea);
    if (!this.prev) this.prev = legs.map((l) => l.clone());
    this.acc = Math.min(this.acc + dt, 0.05); const steps = Math.floor(this.acc / STEP); this.acc -= steps * STEP;
    U.uC.value = 2 * Math.min(0.24, (0.85 * STEP / cell) ** 2) * 1.6;
    for (let i = 1; i <= steps; i++) {
      this.travel += this.speed * STEP; const shift = this.travel >= cell ? 1 : 0; this.travel -= shift * cell; U.uShift.value = shift;
      const was = this.frac ?? this.travel;
      legs.forEach((l, j) => { const p = this.prev[j], t = i / steps, s = (i - 1) / steps, x = (k) => p.x + (l.x - p.x) * k, z = (k) => p.y + (l.y - p.y) * k;
        U.uLegs.value[j].set(x(s), z(s) - z0 + was - shift * cell, x(t), z(t) - z0 + this.travel); });
      for (const d of U.uDrops.value) { const q = this.drops.pop(); if (q) d.set(q[0], q[1] - z0 + this.travel, q[2], q[3]); else d.set(9, 9, 0, 1); }
      this.frac = this.travel; U.tS.value = this.a.texture; this.pass(this.simMat, this.b); [this.a, this.b] = [this.b, this.a];
    }
    if (steps) this.prev = legs.map((l) => l.clone());
    shared.tWake.value = this.a.texture; shared.uFrac.value = this.travel; this.renderer.setRenderTarget(null);
  }

  // astronaut's true mirror image, seen from a camera reflected below the surface (sky and portal are reflected analytically)
  reflect(scene, camera) {
    const v = this.virtual, r = this.renderer, look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    v.position.copy(camera.position); v.position.y = 2 * WATER_Y - v.position.y; look.y = 2 * WATER_Y - look.y;
    v.lookAt(look); v.updateMatrixWorld(); v.projectionMatrix.copy(camera.projectionMatrix); v.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.uniforms.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    // shadow maps are drawn here, from the light twin; the main view reuses them
    r.shadowMap.autoUpdate = true;
    r.setRenderTarget(this.mirror); r.setClearColor(0, 0); r.clear(); r.render(scene, v); r.setRenderTarget(null); r.shadowMap.autoUpdate = false;
  }
}
