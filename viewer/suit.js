// Explorer A7 - three.js scene. Only the suit, on a dark reflective studio floor.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const UNIT = 1.85 / 277;                       // metres per reference pixel (matches tools/sculpt.py)
const params = new URLSearchParams(location.search);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(17, 1, 0.1, 60);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 0.9;
controls.maxDistance = 11;
controls.maxPolarAngle = Math.PI * 0.515;

// ------------------------------------------------------------------ studio
{
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'), r = g.createRadialGradient(256, 220, 10, 256, 256, 360);
  r.addColorStop(0, '#111722'); r.addColorStop(0.55, '#090d15'); r.addColorStop(1, '#04060a');
  g.fillStyle = r; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
{ // tall window softboxes, as reflected in the reference visor
  const env = new THREE.Scene(); env.background = new THREE.Color(0x05070b);
  const soft = (w, h, x, y, z, color, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  soft(1.5, 4.6, 2.6, 2.0, 5.0, 0xf4f7ff, 13);
  soft(1.0, 3.6, -3.6, 0.8, 4.4, 0xffe2c4, 5);
  soft(1.2, 6, 6.2, 1.5, -1.2, 0xdce9ff, 11);
  soft(1.2, 6, -6.2, 1.8, -1.6, 0xe6efff, 9);
  soft(5, 2, 0, 6.5, 1, 0xf0f4ff, 5);
  soft(4, 2, 0, 3.5, -6, 0xbcd4ff, 3);
  soft(12, 12, 0, -5, 0, 0x10141c, 1);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.012).texture;
  scene.environmentIntensity = 0.42;
}
const spot = (color, k, x, y, z, shadow) => {
  const l = new THREE.SpotLight(color, k, 0, 0.32, 0.8, 2); l.position.set(x, y, z); l.target.position.set(0, 0.95, 0);
  if (shadow) { l.castShadow = true; l.shadow.mapSize.set(4096, 4096); l.shadow.camera.near = 2; l.shadow.camera.far = 12; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.004; l.shadow.radius = 3; }
  scene.add(l, l.target); return l;
};
spot(0xfff4e6, 105, 3.4, 4.6, 3.4, true);
spot(0xcfe0ff, 70, -4.2, 3.2, -2.2);
spot(0xdfeaff, 60, 3.8, 3.0, -3.2);

// ------------------------------------------------------------------ 4K textures
const manager = new THREE.LoadingManager();
const tl = new THREE.TextureLoader(manager);
const aniso = renderer.capabilities.getMaxAnisotropy();
const tex = (url, srgb, repeat = true) => {
  const t = tl.load(url); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
};
const W = '../textures/web/', A = '../textures/suit/';
const set = (n) => ({ tA: tex(W + n + '_albedo.jpg', true), tN: tex(W + n + '_normal.jpg'), tR: tex(W + n + '_orm.jpg') });
const armor = set('armor_white'), fabric = set('fabric_black'), metal = set('metal_brushed'), rubber = set('rubber_dark');
const art = { artC: tex(A + 'suit_art.jpg', true, false), artN: tex(A + 'suit_art_n.jpg', false, false), artR: tex(A + 'suit_art_r.jpg', false, false) };

// Object-space triplanar micro detail + front/back projected artwork + sculpted AO and edge wear.
function suitMaterial(o) {
  const m = new THREE.MeshPhysicalMaterial({ color: o.color ?? 0xffffff, metalness: o.metal ?? 0, roughness: 1, clearcoat: o.coat ?? 0, clearcoatRoughness: o.coatRough ?? 0.25, envMapIntensity: o.env ?? 1 });
  const u = { tA: { value: o.set.tA }, tN: { value: o.set.tN }, tR: { value: o.set.tR }, artC: { value: art.artC }, artN: { value: art.artN }, artR: { value: art.artR },
    uTile: { value: 1 / o.tile }, uBump: { value: o.bump ?? 1 }, uAlb: { value: o.albedo ?? 1 }, uGain: { value: o.gain ?? 1 }, uArt: { value: o.art ? 1 : 0 }, uRough: { value: new THREE.Vector2(...(o.rough ?? [1, 0])) }, uWear: { value: o.wear ?? 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _ao; varying float vFade; varying vec3 vP; varying vec3 vO; varying float vAo;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vO = normal; vAo = _ao; vFade = (modelMatrix * vec4(position, 1.0)).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying float vFade; varying vec3 vP; varying vec3 vO; varying float vAo;
      uniform sampler2D tA, tN, tR, artC, artN, artR; uniform float uTile, uBump, uAlb, uGain, uArt, uWear; uniform vec2 uRough; uniform mat3 normalMatrix;
      vec4 tri(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
      vec3 gN; float gEdge; vec2 gUv; float gArt;`)
      .replace('#include <map_fragment>', `
        gN = normalize(vO); vec3 w = pow(abs(gN), vec3(5.0)); w /= w.x + w.y + w.z; vec3 q = vP * uTile;
        vec3 base = mix(vec3(1.0), tri(tA, q, w).rgb * uGain, uAlb);
        float back = step(gN.z, 0.0), sx = vP.x / ${UNIT.toFixed(9)}, sv = 298.0 - vP.y / ${UNIT.toFixed(9)};
        gUv = vec2((mix(sx, -sx, back) + 69.0) / 276.0 + 0.5 * back, 1.0 - (sv - 21.0) * ${(2048 / 138 / 4096).toFixed(9)});
        gArt = uArt * smoothstep(0.12, 0.42, abs(gN.z));
        base *= mix(vec3(1.0), texture2D(artC, gUv).rgb, gArt);
        vec3 dn = fwidth(gN), dp = fwidth(vP);
        gEdge = uWear * smoothstep(170.0, 520.0, length(dn) / max(length(dp), 1e-6)) * smoothstep(0.55, 0.95, vAo) * smoothstep(0.35, 0.75, texture2D(artR, vP.xy * 1.7 + vP.z).r + 0.12);
        base = mix(base, vec3(0.30, 0.30, 0.32), gEdge * 0.55);
        base *= mix(vec3(0.42, 0.40, 0.38), vec3(1.0), smoothstep(0.05, 0.75, vAo));
        diffuseColor.rgb *= base;`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = tri(tR, q, w).g * uRough.x + uRough.y;
        roughnessFactor = clamp(mix(roughnessFactor, roughnessFactor * 0.45 + texture2D(artR, gUv).r * 0.75, gArt), 0.06, 1.0);`)
      .replace('#include <normal_fragment_maps>', `
        vec3 nx = texture2D(tN, q.zy).xyz * 2.0 - 1.0, ny = texture2D(tN, q.xz).xyz * 2.0 - 1.0, nz = texture2D(tN, q.xy).xyz * 2.0 - 1.0;
        vec3 d = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z;
        vec3 a = texture2D(artN, gUv).xyz * 2.0 - 1.0; d *= uBump; d += vec3(a.x * mix(1.0, -1.0, back), a.y, 0.0) * gArt * 1.1;
        normal = normalize(normalMatrix * normalize(gN + d - gN * dot(d, gN)));`)
      .replace('#include <aomap_fragment>', `
        float occ = mix(0.10, 1.0, vAo); reflectedLight.indirectDiffuse *= occ; reflectedLight.directDiffuse *= mix(0.55, 1.0, vAo);
        reflectedLight.indirectSpecular *= occ * occ; reflectedLight.directSpecular *= occ;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= occ * occ;
        #endif`);
  };
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (s) => { base(s); s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight *= exp(min(vFade, 0.0) * 3.2);\n#include <opaque_fragment>'); };
  m.customProgramCacheKey = () => 'suit';
  return m;
}
const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

function screenTexture() {
  const c = document.createElement('canvas'); c.width = 768; c.height = 1024; const g = c.getContext('2d');
  g.fillStyle = '#030a0c'; g.fillRect(0, 0, 768, 1024); g.strokeStyle = g.fillStyle = '#39d8c4'; g.lineWidth = 7; g.globalAlpha = 0.9;
  g.strokeRect(60, 60, 648, 904); g.font = '700 92px Consolas, monospace'; g.textAlign = 'center'; g.fillText('A7', 384, 190);
  g.beginPath(); for (let x = 110; x < 660; x += 5) g.lineTo(x, 400 + 95 * Math.sin(x * 0.05) * Math.exp(-(((x - 384) / 120) ** 2))); g.stroke();
  for (let i = 0; i < 5; i++) { g.globalAlpha = 0.3; g.fillRect(110, 600 + i * 66, 548, 26); g.globalAlpha = 0.95; g.fillRect(110, 600 + i * 66, 548 * [0.92, 0.6, 0.78, 0.35, 0.85][i], 26); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t;
}

const noSpot = (m) => { // glass mirrors the softboxes only, not the bare spotlights
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directSpecular *= 0.0; clearcoatSpecularDirect *= 0.0;'); };
  return m;
};
const M = {
  white: suitMaterial({ set: armor, tile: 0.55, art: true, color: 0xb9babc, gain: 1.05, rough: [0.8, 0.02], bump: 0.35, coat: 0.35, coatRough: 0.3, wear: 1 }),
  white_soft: suitMaterial({ set: rubber, tile: 0.14, art: true, albedo: 0, color: 0xa9abad, rough: [0.62, 0.06], bump: 0.32, wear: 0 }),
  fabric: suitMaterial({ set: fabric, tile: 0.11, color: 0xffffff, gain: 1.5, rough: [0.85, 0], bump: 0.55 }),
  rubber: suitMaterial({ set: rubber, tile: 0.12, gain: 1.35, rough: [0.62, 0], bump: 0.5 }),
  metal: suitMaterial({ set: metal, tile: 0.2, color: 0x54575e, metal: 0.75, rough: [1.0, 0.1], bump: 0.4, wear: 0.4 }),
  copper: suitMaterial({ set: metal, tile: 0.2, color: 0xc98a52, metal: 0.25, rough: [1.0, 0.2], bump: 0.4, wear: 0.4 }),
  visor: noSpot(new THREE.MeshPhysicalMaterial({ color: 0x050506, metalness: 0.0, roughness: 0.035, clearcoat: 1, clearcoatRoughness: 0.0, ior: 2.1, envMapIntensity: 1.8 })),
  lens: noSpot(new THREE.MeshPhysicalMaterial({ color: 0x04060a, roughness: 0.03, clearcoat: 1, ior: 2.0 })),
  glow: glow(0x8fe6ff, 4.6),
  glowpack: glow(0x8fe2ff, 4.2),
  screen: new THREE.MeshPhysicalMaterial({ color: 0x020304, roughness: 0.12, clearcoat: 1, emissive: 0xffffff, emissiveIntensity: 1.25 }),
};

// ------------------------------------------------------------------ suit + floor
const suit = new THREE.Group(); scene.add(suit);
let full = null, light = null;          // full-detail suit when still, light one while moving
function prepare(s) {
  s.traverse((o) => {
    if (!o.isMesh) return;
    o.material = M[o.material.name]; o.castShadow = o.receiveShadow = !/glow|screen/.test(o.name);
    if (o.name === 'screen') { // planar UVs for the chest display
      const p = o.geometry.attributes.position, b = new THREE.Box3().setFromBufferAttribute(p), uv = new Float32Array(p.count * 2);
      for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - b.min.x) / (b.max.x - b.min.x); uv[i * 2 + 1] = (p.getY(i) - b.min.y) / (b.max.y - b.min.y); }
      o.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
  });
  suit.add(s); renderer.shadowMap.needsUpdate = true; return s;
}
M.screen.emissiveMap = screenTexture();
const loader = new GLTFLoader();
new GLTFLoader(manager).load('../models/explorer-a7-light.glb', ({ scene: s }) => {
  light = prepare(s);
  const mirror = s.clone(); mirror.scale.y = -1; mirror.traverse((o) => { o.castShadow = o.receiveShadow = false; });
  mirror.children.filter((o) => !/boot|trousers|undersuit|knee|leg|glove/.test(o.name)).forEach((o) => mirror.remove(o)); suit.add(mirror);
  renderer.shadowMap.autoUpdate = false;
  loader.load('../models/explorer-a7.glb', ({ scene: h }) => { full = prepare(h); window.a7.full = true; dirty = true; });
});
{ // polished black floor: the mirrored legs show through it, plus soft contact shadows
  const floor = new THREE.Mesh(new THREE.CircleGeometry(12, 96), new THREE.ShaderMaterial({
    transparent: true, vertexShader: 'varying vec3 p; void main() { p = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }',
    fragmentShader: `varying vec3 p;
      float foot(vec2 q, float s) { q -= vec2(0.185 * s, 0.03); float c = cos(0.25), k = sin(0.25) * s; q = vec2(q.x * c - q.y * k, q.x * k + q.y * c); return exp(-dot(q * q, vec2(70.0, 22.0))); }
      void main() {
        float r = length(p.xz), sh = max(foot(p.xz, 1.0), foot(p.xz, -1.0));
        vec3 c = mix(vec3(0.0068, 0.0090, 0.0135), vec3(0.0016, 0.0024, 0.0042), smoothstep(0.2, 4.5, r)) * (1.0 - 0.75 * sh);
        float f = pow(1.0 - abs(normalize(cameraPosition - p).y), 3.0);
        gl_FragColor = vec4(c, mix(0.90, 0.72, f) + smoothstep(3.0, 7.0, r) * 0.28);
      }`,
  }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
}

// ------------------------------------------------------------------ render
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, target);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.5, 2.6));
composer.addPass(new OutputPass());

const VIEWS = { hero: [-27, 1.0, 7.6, 0.93], front: [0, 1.0, 7.6, 0.93], back: [180, 1.0, 7.6, 0.93], side: [-90, 1.0, 7.6, 0.93], helmet: [-38, 1.62, 2.0, 1.66], pack: [160, 1.4, 2.4, 1.32], chest: [-14, 1.4, 2.2, 1.32], legs: [-25, 0.5, 3.0, 0.42], hand: [-50, 0.95, 2.0, 0.88] };
function view(name) {
  const [az, y, d, ty] = VIEWS[name] || VIEWS.hero, a = az * Math.PI / 180, fit = Math.max(1, 0.62 / camera.aspect);
  controls.target.set(0, ty, 0); camera.position.set(Math.sin(a) * d * fit, y, Math.cos(a) * d * fit); controls.update();
}
// Sharp when still; while moving, resolution adapts to keep the motion smooth on weak GPUs.
const FULL = Math.min(devicePixelRatio, 2); let ratio = FULL, moving = FULL, dirty = true, last = 0, stamp = 0, slow = 16;
function setRatio(r) { if (Math.abs(r - ratio) < 0.01) return; ratio = r; renderer.setPixelRatio(r); composer.setPixelRatio(r); }
function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setPixelRatio(ratio); composer.setSize(innerWidth, innerHeight); dirty = true; }
controls.addEventListener('change', () => { dirty = true; last = performance.now(); });
addEventListener('resize', resize); resize(); view(params.get('view'));
window.a7 = { view, scene, camera, M, renderer };
manager.onLoad = () => { dirty = true; document.body.classList.add('ready'); window.a7.ready = true; };
renderer.setAnimationLoop((t) => {
  controls.update();
  const active = performance.now() - last < 180, dt = t - stamp; stamp = t;
  // smoothed frame time; drop one resolution step at a time, never thrash the buffers
  slow = active && dt < 400 ? slow * 0.8 + dt * 0.2 : 16;
  if (active && slow > 34 && moving > FULL * 0.55) { moving *= 0.8; slow = 16; }
  const want = active ? moving : FULL;
  if (want !== ratio) { setRatio(want); dirty = true; }
  if (full && light && full.visible === active) { full.visible = !active; light.visible = active; dirty = true; }
  if (dirty) { dirty = false; composer.render(); }
});
