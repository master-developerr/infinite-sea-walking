// Explorer A7: rigged suit, 4K materials, and a cheap twin used only for its reflection.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LIGHT_GLSL, WATER_GLSL, WATER_Y, shared } from './light.js';

const UNIT = 1.85 / 277, at = (p) => new URL(p, import.meta.url).href;

function display() {               // the chest readout
  const c = document.createElement('canvas'); c.width = 384; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#02090a'; g.fillRect(0, 0, 384, 512); g.strokeStyle = g.fillStyle = '#39d8c4'; g.lineWidth = 5;
  g.strokeRect(28, 28, 328, 456); g.font = '700 52px Consolas, monospace'; g.textAlign = 'center'; g.fillText('A7', 192, 98); g.beginPath(); for (let x = 52; x < 332; x += 3) g.lineTo(x, 200 + 48 * Math.sin(x * 0.1) * Math.exp(-(((x - 192) / 60) ** 2))); g.stroke();
  [0.92, 0.6, 0.78, 0.35, 0.85].forEach((v, i) => { g.globalAlpha = 0.3; g.fillRect(56, 300 + i * 33, 272, 13); g.globalAlpha = 1; g.fillRect(56, 300 + i * 33, 272 * v, 13); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// alpha tells the water how much of a thing shows through it (ocean.js). Nothing does: the sea is opaque from its very skin
const DROWN = 'gl_FragColor.a = 0.0;';

function materials(renderer, manager, low) {
  // three octaves of true 3D noise on strong GPUs; the same noise pre-drawn into one small texture on weak ones
  const grain = low ? { stain: 'texture2D(tNoise, vP.xy * 0.95 + vP.z * vec2(0.57, 0.83)).r * 0.7 + texture2D(tNoise, vP.zy * 2.3 + vP.x).g * 0.3', fine: 'texture2D(tNoise, vP.xy * 7.0 + vP.z * vec2(4.1, 5.3)).b', grain: '0.5', drop: 'texture2D(tNoise, vP.xy * vec2(13.0, 9.0) + vP.z * vec2(7.7, 6.1)).r * 0.75 + 0.13', run: 'texture2D(tNoise, vec2(vP.x * 5.0 + vP.z * 3.7, vP.y * 0.5 + uTime * 0.05)).g * 0.8 + 0.1' }
    : { stain: 'fbm3(vP * 7.0)', fine: 'noise3(vP * 74.0)', grain: 'noise3(vP * 260.0)', drop: 'noise3(vP * vec3(150.0, 105.0, 150.0))', run: 'noise3(vP * vec3(64.0, 6.0, 64.0) + vec3(0.0, uTime * 0.55, 0.0))' };
  const tl = new THREE.TextureLoader(manager), aniso = Math.min(low ? 3 : 8, renderer.capabilities.getMaxAnisotropy());
  const tex = (url, srgb, wrap = true) => { const t = tl.load(at(url)); if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t; };
  const set = (n) => ({ tA: tex(`../textures/web/${n}_albedo.jpg`, true), tN: tex(`../textures/web/${n}_normal.jpg`), tR: tex(`../textures/web/${n}_orm.jpg`) });
  const armor = set('armor_white'), fabric = set('fabric_black'), metal = set('metal_brushed'), rubber = set('rubber_dark');
  const art = { artC: tex('../textures/suit/suit_art.jpg', true, false), artN: tex('../textures/suit/suit_art_n.jpg', false, false), artR: tex('../textures/suit/suit_art_r.jpg', false, false) };
  const suit = (o) => {
    const m = new THREE.MeshPhysicalMaterial({ color: o.color ?? 0xffffff, metalness: o.metal ?? 0, roughness: 1, clearcoat: o.coat ?? 0, clearcoatRoughness: 0.3 });
    const u = { ...Object.fromEntries(Object.entries({ ...o.set, ...art }).map(([k, value]) => [k, { value }])), uTile: { value: 1 / o.tile }, uBump: { value: o.bump }, uAlb: { value: o.albedo ?? 1 }, uGain: { value: o.gain ?? 1 }, uArt: { value: o.art ? 1 : 0 }, uRough: { value: new THREE.Vector2(...o.rough) }, uSss: { value: o.sss ?? 0 }, uVary: { value: o.vary ?? 1 } };
    if (low) m.defines.LITE = '';
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u, shared);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float _ao; varying vec3 vWorld; varying float vSea; uniform float uTime, uFlow; ${WATER_GLSL} varying vec3 vP; varying vec3 vO; varying float vAo; varying mat3 vBend;`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vO = normal; vAo = _ao; vBend = mat3(skinMatrix);')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vSea = vWorld.y < 1.3 ? waterY(vWorld.xz) : -9.0;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vWorld; varying float vSea; varying vec3 vP; varying vec3 vO; varying float vAo; varying mat3 vBend;
        uniform sampler2D tA, tN, tR, artC, artN, artR; uniform float uTile, uBump, uAlb, uGain, uArt, uSss, uVary; uniform vec2 uRough; uniform mat3 normalMatrix;
        vec4 tri(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
        vec3 gN; vec2 gUv; float gArt, gWater, gSoil, gBead, gGrain; ${LIGHT_GLSL.replaceAll('hash(', 'hash1(')} ${WATER_GLSL}
        // light his moving limbs keep from this spot (each limb a capsule)
        float limbs(vec3 p, vec3 n) { float o = 0.0; for (int i = 2; i < 8; i++) { vec3 a = uLimbA[i].xyz, b = uLimbB[i] - a, c = a + b * clamp(dot(p - a, b) / max(dot(b, b), 1e-5), 0.0, 1.0) - p; float l = length(c), w = uLimbA[i].w; o += max(dot(n, c / l), 0.0) * min(w * w / (l * l), 1.0); } return clamp(1.0 - 0.95 * o, 0.12, 1.0); }`)
        .replace('#include <map_fragment>', `
          gWater = vWorld.y - vSea; if (gWater < -0.07) { gl_FragColor = vec4(0.0); return; }          // under water, never seen
          gN = normalize(vO); vec3 w = pow(abs(gN), vec3(5.0)); w /= w.x + w.y + w.z; vec3 q = vP * uTile;
          vec3 base = mix(vec3(1.0), tri(tA, q, w).rgb * uGain, uAlb);
          float back = step(gN.z, 0.0), sx = vP.x / ${UNIT.toFixed(9)}, sv = 298.0 - vP.y / ${UNIT.toFixed(9)};
          gUv = vec2((mix(sx, -sx, back) + 69.0) / 276.0 + 0.5 * back, 1.0 - (sv - 21.0) * ${(2048 / 138 / 4096).toFixed(9)});
          gArt = uArt * smoothstep(0.12, 0.42, abs(gN.z)); base *= mix(vec3(1.0), texture2D(artC, gUv).rgb, gArt);
          base *= mix(vec3(0.34, 0.33, 0.33), vec3(1.0), smoothstep(0.05, 0.75, vAo));
          // procedural noise: no two centimetres alike - broad stains, fine grain, dirt caught in the creases
          float stain = ${grain.stain}, fine = ${grain.fine}; gGrain = ${grain.grain}; gSoil = uVary * smoothstep(0.52, 0.88, stain + (0.50 - vAo) * 0.50);
          base *= mix(vec3(1.0), vec3(0.80, 0.78, 0.76), gSoil * (0.55 + 0.45 * fine)) * (1.0 + uVary * 0.04 * (gGrain - 0.5));
          // wetness starts at the real surface of the moving water and climbs in streaks
          float climb = 0.10 + 0.34 * texture2D(tNoise, vec2(vP.x * 2.3 + vP.z * 1.7, vP.y * 0.3)).b + 0.10 * stain, wet = 1.0 - smoothstep(climb * 0.55, climb, gWater);
          gBead = 0.0; if (gWater < 0.75) { float n = ${grain.drop}, run = ${grain.run}; gBead = max(smoothstep(0.66, 0.82, n), smoothstep(0.76, 0.90, run)) * (1.0 - smoothstep(0.30, 0.75, gWater)); }
          diffuseColor.rgb *= base * mix(1.0, 0.50, wet) * mix(1.0, 0.75, gBead);`)
        .replace('#include <roughnessmap_fragment>', `
          vec3 orm = tri(tR, q, w).rgb; float roughnessFactor = (orm.g + uVary * ((stain - 0.5) * 0.34 + (fine - 0.5) * 0.12)) * uRough.x + uRough.y;
          roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45 + texture2D(artR, gUv).r * 0.75, gArt); roughnessFactor += gSoil * 0.22;
          roughnessFactor = clamp(mix(mix(roughnessFactor, 0.13, wet), 0.05, gBead), 0.05, 1.0);`)
        .replace('#include <normal_fragment_maps>', `
          vec3 nx = texture2D(tN, q.zy).xyz * 2.0 - 1.0, ny = texture2D(tN, q.xz).xyz * 2.0 - 1.0, nz = texture2D(tN, q.xy).xyz * 2.0 - 1.0;
          vec3 d = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z;
          vec3 a = texture2D(artN, gUv).xyz * 2.0 - 1.0; d *= uBump; d += vec3(a.x * mix(1.0, -1.0, back), a.y, 0.0) * gArt * 1.1;
          normal = normalize(normalMatrix * (vBend * normalize(gN + d - gN * dot(d, gN))));
          { // relief of the grain and of standing water drops, taken from the noise itself
            float relief = 0.00010 * uVary * gGrain * (1.0 - wet) + 0.0016 * gBead, near = 1.0 - smoothstep(4.0, 9.0, length(vViewPosition)); vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
            vec3 grad = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2); if (abs(det) > 1e-10) { grad *= clamp(near + 0.35, 0.0, 1.0) / abs(det); normal = normalize(normal + grad * min(1.0, 0.9 / max(length(grad), 1e-4))); } }`)
        .replace('#include <aomap_fragment>', `
          vec3 worldN = inverseTransformDirection(normal, viewMatrix); float near = limbs(vWorld, worldN) * (1.0 - 0.45 * exp(-max(gWater, 0.0) * 9.0)), occ = mix(0.07, 1.0, vAo * vAo * (1.6 - 0.6 * vAo)) * near * orm.r * orm.r; reflectedLight.indirectDiffuse *= occ; reflectedLight.directDiffuse *= mix(0.40, 1.0, vAo) * mix(0.62, 1.0, near);
          reflectedLight.indirectSpecular *= occ * occ; reflectedLight.directSpecular *= occ;
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= occ * occ; clearcoatSpecularDirect *= occ;
          #endif`)
        .replace('#include <opaque_fragment>', `{
            vec3 look = normalize(cameraPosition - vWorld); float open = smoothstep(0.0, 1.5, uPortal.x), nv = clamp(dot(look, worldN), 0.0, 1.0), sheen = pow(1.0 - nv, 3.0); vec3 starfall = beam(vWorld);
            // fresnel rim: galaxy light catches every edge, and the portal floods it with its hues once it opens
            float upper = 0.35 + 0.65 * smoothstep(-0.5, 0.9, worldN.y); vec3 cold = mix(vec3(0.70, 0.70, 0.72), hue(worldN.x * 0.20 + uHue + 0.02), 0.18);
            outgoingLight += sheen * upper * occ * cold * (0.30 + 0.70 * uBeam) * 0.75 * (0.25 + diffuseColor.r);
            outgoingLight += uPower * pow(1.0 - nv, 2.6) * mix(0.15, 1.0, vAo) * hue(atan(normal.y * 0.6 - 0.1, normal.x) / 6.2831853 + uHue) * mix(0.35, 1.5, open) * (0.5 + diffuseColor.r);
            // subsurface scattering: light enters soft parts, spreads, and leaves past the shadow line; thin edges glow when lit from behind
            const vec3 M = vec3(0.644, 0.552, 0.529); float dm = dot(worldN, M), ds = dot(worldN, BEAM), wm = max((dm + 0.55) / 1.55, 0.0), ws = max((ds + 0.55) / 1.55, 0.0);
            vec3 seep = vec3(0.87, 0.91, 1.0) * 0.52 * max(wm * wm - max(dm, 0.0), 0.0) + vec3(0.62, 0.75, 1.0) * 0.72 * uBeam * max(ws * ws - max(ds, 0.0), 0.0);
            vec3 toP = vec3(clamp(vWorld.x, -uPortal.x, uPortal.x), max(vWorld.y, 0.8), uPortal.z) - vWorld; float dp = length(toP), back = pow(clamp(dot(look, -normalize(toP / dp + worldN * 0.5)), 0.0, 1.0), 2.0) * (1.0 - nv);
            seep += uPower * open * mix(vec3(1.0), hue(vWorld.x * 0.12 + uHue + 0.25) * 1.6, 0.6) * back * 9.0 / (1.0 + dp * dp * 0.06);
            outgoingLight += uSss * seep * mix(diffuseColor.rgb, sqrt(diffuseColor.rgb) * vec3(1.0, 0.80, 0.72), 0.35) * (0.25 + 0.75 * vAo);
            // caustics: moonlight and portal light thrown back up by the ripples, dancing on his legs
            if (gWater > -0.02 && gWater < 1.3) { vec2 spot = vWorld.xz + vec2(0.0, uFlow) + vec2(1.17, 0.96) * max(gWater, 0.0) * 0.55; float c = caustic(spot), fall = exp(-max(gWater, 0.0) * 2.1), face = clamp(0.42 + 0.58 * dot(worldN, vec3(0.55, -0.60, 0.58)), 0.0, 1.0);
              outgoingLight += diffuseColor.rgb * c * fall * face * near * (vec3(0.80, 0.86, 0.84) * 0.28 + uPower * open * hue(vWorld.x * 0.12 + uHue + 0.25) * 3.0); }
            // cool light the lit water sends back up
            outgoingLight += diffuseColor.rgb * occ * vec3(0.05, 0.085, 0.088) * max(-worldN.y * 0.6 + 0.4, 0.0) * exp(-max(gWater, 0.0) * 1.8); }
          if (any(isnan(outgoingLight)) || any(isinf(outgoingLight))) outgoingLight = diffuseColor.rgb * 0.2; outgoingLight = min(outgoingLight, vec3(9.0));      // no stray sparks for the bloom to blow up
          #include <opaque_fragment>
          ${DROWN}`);
    };
    m.customProgramCacheKey = () => 'a7-2'; return m;
  };
  const glow = (hex, k) => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) }); m.userData.full = m.color.clone();
    m.onBeforeCompile = (s) => { Object.assign(s.uniforms, shared); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying float vSea; uniform float uTime, uFlow; ${WATER_GLSL}`).replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vSea = waterY(vWorld.xz);'); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWorld; varying float vSea;`).replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${DROWN}`); };
    m.customProgramCacheKey = () => 'a7-glow'; return m; };
  return {
    white: suit({ set: armor, tile: 0.55, art: true, color: 0xb9babc, gain: 1.05, rough: [0.88, 0.0], bump: 0.48, coat: 0.35, sss: 0.22 }),
    white_soft: suit({ set: rubber, tile: 0.14, art: true, albedo: 0, color: 0xa9abad, rough: [0.62, 0.06], bump: 0.50, sss: 1.0 }),
    fabric: suit({ set: fabric, tile: 0.11, gain: 1.5, rough: [0.85, 0], bump: 0.85, sss: 0.55 }),
    rubber: suit({ set: rubber, tile: 0.12, gain: 1.35, rough: [0.62, 0], bump: 0.72, sss: 0.30 }),
    metal: suit({ set: metal, tile: 0.2, color: 0x54575e, metal: 0.75, rough: [1.0, 0.1], bump: 0.55, vary: 0.8 }),
    copper: suit({ set: metal, tile: 0.2, color: 0xc98a52, metal: 0.25, rough: [1.0, 0.2], bump: 0.55, vary: 0.8 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x050506, roughness: 0.035, clearcoat: 1, ior: 2.1, envMapIntensity: 1.7 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x04060a, roughness: 0.03, clearcoat: 1, ior: 2.0 }),
    glow: glow(0x8fe6ff, 4.2), glowpack: glow(0x8fe2ff, 4.2),
    screen: new THREE.MeshPhysicalMaterial({ color: 0x020304, roughness: 0.12, clearcoat: 1, emissive: 0xffffff, emissiveIntensity: 1.7, emissiveMap: display() }),
  };
}

export class Suit {
  constructor(renderer, manager, low) {
    this.group = new THREE.Group(); this.M = materials(renderer, manager, low);
    const wet = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y)], std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness, clippingPlanes: wet });
    this.twin = { white: std(0x9a9b9d, 0.6), white_soft: std(0x8f9193, 0.75), fabric: std(0x15161a, 0.8), rubber: std(0x101114, 0.6), metal: std(0x24262b, 0.45, 0.6), copper: std(0x8a5a34, 0.5, 0.2), visor: std(0x050506, 0.08), lens: std(0x050506, 0.1), screen: std(0x0a3a35, 0.3), glow: this.M.glow, glowpack: this.M.glowpack };
  }
  async load(url, manager, twinUrl) {
    const loader = new GLTFLoader(manager), [gltf, tw] = await Promise.all([loader.loadAsync(at(url)), twinUrl ? loader.loadAsync(at(twinUrl)) : null]); if (tw) { this.twinMeshes = []; tw.scene.traverse((o) => { if (o.isSkinnedMesh) this.twinMeshes.push([o.geometry, o.material.name, o.skeleton.bones.map((b) => b.name), o.skeleton.boneInverses]); }); }
    const root = gltf.scene, meshes = []; root.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
    for (const o of meshes) {
      const name = o.material.name; o.material = this.M[name]; o.frustumCulled = false; o.renderOrder = { white: -5, visor: -4, white_soft: -3 }[name] ?? -2; o.receiveShadow = !/glow|screen/.test(name);
      if (name === 'screen') { const p = o.geometry.attributes.position, b = new THREE.Box3().setFromBufferAttribute(p), uv = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - b.min.x) / (b.max.x - b.min.x); uv[i * 2 + 1] = (p.getY(i) - b.min.y) / (b.max.y - b.min.y); } o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    }
    // the reflection only ever shows a rippled, half-size figure, so it uses a lighter body on the same bones
    const parent = meshes[0].parent, bones = {}; root.traverse((o) => { if (o.isBone) bones[o.name] = o; });
    for (const [geo, name, names, inv] of this.twinMeshes) { const t = new THREE.SkinnedMesh(geo, this.twin[name]); parent.add(t); t.bind(new THREE.Skeleton(names.map((n) => bones[n]), inv), new THREE.Matrix4()); t.frustumCulled = false; t.layers.set(1); t.castShadow = !/glow|screen/.test(name); }
    const mixer = new THREE.AnimationMixer(root); const action = mixer.clipAction(THREE.AnimationClip.findByName(gltf.animations, 'walk')).play();
    if (this.action) action.time = this.action.time;           // upgrades swap in mid-stride
    const old = this.root; this.root = root; this.mixer = mixer; this.action = action; this.group.add(root); const info = gltf.scene.userData; this.speed = info.walkSpeed; this.steps = info.steps;
    if (old) { this.group.remove(old); old.traverse((o) => { if (o.isSkinnedMesh && !o.layers.isEnabled(1)) o.geometry.dispose(); }); }
    this.shins = ['L', 'R'].map((s) => [root.getObjectByName('Shin' + s), root.getObjectByName('Foot' + s)]);
  }
  // returns the feet that touched down during this step: 0 left, 1 right
  update(dt) { const a = this.action.time; this.mixer.update(dt); this.group.updateMatrixWorld(true); const b = this.action.time; return this.steps.filter(([t]) => (b >= a ? t > a && t <= b : t > a || t <= b)).map((s) => s[1]); }
  // where his knees, ankles and toes will be `ahead` seconds from now, and how fast they will move: the walk is known, so nothing has to be guessed
  peek(ahead) {
    this.joints ??= new Map(); let J = this.joints.get(this.root); if (!J) this.joints.set(this.root, J = ['L', 'R'].map((s) => ['Shin', 'Foot', 'Toe'].map((n) => this.root.getObjectByName(n + s))));
    const now = this.action.time, D = this.action.getClip().duration, at = (t) => { this.action.time = (now + t) % D; this.mixer.update(0); this.group.updateMatrixWorld(true); return J.map((l) => l.map((b) => { const e = b.matrixWorld.elements; return [e[12], e[13], e[14]]; })); };
    const a = at(ahead), b = at(ahead + 0.012); at(0); return a.map((l, s) => l.map((p, i) => [p, p.map((v, k) => (b[s][i][k] - v) / 0.012)]));
  }
  // where each shin crosses the water surface
  waterline() {
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    return this.shins.map(([k, f]) => { a.setFromMatrixPosition(k.matrixWorld); b.setFromMatrixPosition(f.matrixWorld); const t = THREE.MathUtils.clamp((WATER_Y - b.y) / (a.y - b.y || 1), -0.2, 1); return new THREE.Vector2(b.x + (a.x - b.x) * t, b.z + (a.z - b.z) * t); });
  }
}
