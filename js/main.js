// Media Hues - landing intro. The astronaut walks forever; one scroll opens the portal and flies through it to white.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { LIGHT_GLSL, PORTAL, WATER_Y, shared } from './light.js';
import { Ocean } from './ocean.js';
import { Suit } from './suit.js';
import { Haze } from './haze.js';
import { Spray } from './spray.js';
import { Sound } from './sound.js';

const FLIGHT = 5.4;                             // seconds from first scroll to white
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = document.querySelector('#stage'), white = document.querySelector('#white'), cue = document.querySelector('#cue'), mark = document.querySelector('#mark');

const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: false, powerPreference: 'high-performance' });
const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info'), gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
const forced = new URLSearchParams(location.search).get('quality');      // ?quality=high or low overrides detection
const low = forced ? forced === 'low' : /Intel(?!.*Arc)|UHD|Iris|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(gpu) || matchMedia('(pointer: coarse)').matches;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.localClippingEnabled = true;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;      // this type honours shadow.radius, which gives the soft edge

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.05, 2000);

// ------------------------------------------------------------------ backdrop
const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), new THREE.ShaderMaterial({
  uniforms: shared, side: THREE.BackSide, depthWrite: false,
  vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); }',
  fragmentShader: `${LIGHT_GLSL} varying vec3 vD;
    void main() { vec3 d = normalize(vD); if (d.y < -0.03) { gl_FragColor = vec4(0.0); return; } float lod = log2(max(length(dFdx(d)), length(dFdy(d))) * float(textureSize(tSky, 0).x) / 2.0943951); vec3 c = sky(d, max(lod, 0.0)); float clear = 1.0 - gCloud; vec3 fine = c - sky(d, lod + 3.0);
      c += max(fine, 0.0) * (texture2D(tNoise, vec2(atan(d.x, -d.z), d.y) * 9.0 + uTime * vec2(0.031, 0.023)).g - 0.5) * 2.2 * smoothstep(0.0, 0.2, d.y);   // stars twinkle more near the horizon's thick air
      vec2 g = vec2(atan(d.x, -d.z), d.y) * 150.0, id = floor(g); float s = hash(id), tw = 0.6 + 0.4 * sin(uTime * (0.6 + s) + s * 40.0);
      vec2 o = fract(g) - 0.5 - (vec2(hash(id + 3.1), hash(id + 9.7)) - 0.5) * 0.7; c += step(0.985, s) * tw * 0.22 * smoothstep(0.10, 0.0, length(o)) * clear * (1.0 - min(uPower, 1.0) * 0.8);
      // nearer stars slide past faster than far ones
      for (int i = 0; i < 3; i++) { float n = float(i), k = 95.0 - 28.0 * n; vec2 g = (vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0))) + uDrift * vec2(0.0022, 0.0007) * (1.0 + 1.3 * n) + uLook.xy * (0.012 + 0.030 * n) - vec2(0.0, uLook.z * (0.05 + 0.06 * n))) * k + n * 17.3, id = floor(g); float s = hash(id + n * 31.0);
        if (s > 0.90) { vec2 o = fract(g) - 0.5 - (vec2(hash(id + 3.1), hash(id + 9.7)) - 0.5) * 0.7; float px = fwidth(d.x) + fwidth(d.y), z = 0.00042 + 0.00016 * n, w = max(px * 0.55, z), r = length(o) / k;
          c += mix(vec3(1.0, 0.82, 0.64), vec3(0.66, 0.82, 1.0), hash(id + 5.0)) * (0.10 + 3.2 * pow((s - 0.90) * 10.0, 9.0)) * min(1.0, 2.2 * z * z / (w * w)) * (0.75 + 0.25 * sin(uTime * (1.0 + 3.0 * s) + s * 90.0)) * exp(-r * r / (w * w)) * clear * clear * (1.0 - 0.8 * min(uPower, 1.0) * smoothstep(0.0, 1.2, uPortal.x)); } }
      c += portal(cameraPosition, d, 0.004); c += (hash(gl_FragCoord.xy + fract(uTime) * 53.0) - 0.5) * 0.0022; gl_FragColor = vec4(max(c, 0.0), 0.0); }`,
}));
dome.frustumCulled = false; dome.renderOrder = 4;             // after the suit, so hidden sky costs nothing
 scene.add(dome);

function surroundings() { // what the visor and armour mirror: the galaxy, one tall soft key, the hue line on the horizon behind the camera
  const env = new THREE.Scene(), box = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  const night = shared.tSky.value.clone(); night.wrapT = THREE.ClampToEdgeWrapping; night.repeat.set(3, 3); night.offset.set(0, -1.5); env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.MeshBasicMaterial({ map: night, side: THREE.BackSide, color: 0x8c8c8c }))); box(1.5, 4.8, 3.0, 2.4, 4.8, 0xeaf1ff, 10); box(0.9, 3.4, -4.2, 1.2, 3.8, 0xffd9bd, 3.2); box(6, 2, 0, 6.5, 0, 0xbfd2ff, 2.2);
  for (let i = 0; i < 24; i++) { const a = -1.5 + 3 * i / 23; box(0.62, 0.30, Math.sin(a) * 4.6, -0.05, Math.cos(a) * 4.6, new THREE.Color().setHSL((i / 24 + 0.55) % 1, 0.55, 0.55), 0.5); }
  { const m = new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 26, 48, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.34, 0.30, 0.27), side: THREE.BackSide })); m.position.y = 11; env.add(m); }      // the cloud bank all round
  box(14, 14, 0, -3, 0, 0x060b12, 1); const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(env, 0.01).texture; pm.dispose(); scene.environmentIntensity = 0.36;
}
{ // soft shadows from a few samples turned differently at every pixel, instead of three.js's fixed 17
  const c = THREE.ShaderChunk.shadowmap_pars_fragment, a = c.indexOf('#if defined( SHADOWMAP_TYPE_PCF )'), b = c.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), n = low ? 6 : 16;
  THREE.ShaderChunk.shadowmap_pars_fragment = c.slice(0, a) + `#if defined( SHADOWMAP_TYPE_PCF )
    vec2 px = shadowRadius * 2.0 / shadowMapSize; float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); shadow = 0.0;
    for (int i = 0; i < ${n}; i++) { float r = sqrt((float(i) + 0.5) / ${n}.0), t = float(i) * 2.3999632 + turn; shadow += texture2DCompare(shadowMap, shadowCoord.xy + r * vec2(cos(t), sin(t)) * px, shadowCoord.z); } shadow /= ${n}.0;
  ` + c.slice(b);
}
const both = (l) => { l.layers.enable(1); if (l.target) scene.add(l.target); scene.add(l); return l; };
const moon = both(new THREE.DirectionalLight(0xfff1e2, 1.75)); moon.position.set(4.2, 4.6, 3.0); moon.target.position.set(0, 1, 0);
const star = both(new THREE.DirectionalLight(0x9fc0ff, 2.6)); star.position.set(-3.9, 9.6, -2.8); star.target.position.set(0, 0.9, 0);     // the shaft of starlight, same direction as BEAM in light.js
for (const [l, soft] of [[moon, 3.2], [star, 4.0]]) { l.castShadow = !low || l === moon; l.shadow.mapSize.setScalar(low ? 1024 : 2048); Object.assign(l.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 1, far: 16 }); l.shadow.radius = low ? soft : soft * 1.6; l.shadow.bias = -0.0008; l.shadow.normalBias = 0.022; }
// the portal as a real area light, split in two so each side of the suit catches a different hue
RectAreaLightUniformsLib.init();
const halves = [-1, 1].map((s) => { const l = both(new THREE.RectAreaLight(0xffffff, 0, 1, 1)); l.userData.side = s; return l; });
const bounce = both(new THREE.HemisphereLight(new THREE.Color(0.50, 0.47, 0.44), 0x05080d, 1));

// ------------------------------------------------------------------ actors
const manager = new THREE.LoadingManager(), suit = new Suit(renderer, manager, low), ocean = new Ocean(renderer, { low, walkSpeed: 0.57 }), spray = new Spray({ low }), haze = new Haze(camera, { low }), sound = new Sound(); scene.add(suit.group, ocean.mesh, spray.mesh);
{ const tl = new THREE.TextureLoader(manager), at = (p) => new URL(p, import.meta.url).href; shared.tSky.value = tl.load(at(low ? '../textures/sky/milky_way_4k.jpg' : '../textures/sky/milky_way_8k.jpg')); shared.tNoise.value = tl.load(at('../textures/sky/noise.png')); shared.tCloud.value = tl.load(at('../textures/sky/clouds.jpg')); shared.tCloud.value.wrapS = THREE.MirroredRepeatWrapping;
  Object.assign(shared.tSky.value, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.MirroredRepeatWrapping, anisotropy: 4 }); Object.assign(shared.tNoise.value, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); }
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: low ? 2 : 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType) }));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.16, 0.72, 1.05), bloomSize = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => bloomSize(w / (low ? 3 : 2), h / (low ? 3 : 2));
composer.addPass(new RenderPass(scene, camera)); composer.addPass(haze); composer.addPass(bloom);
// scene materials keep their own meaning in the alpha channel; the page must always receive an opaque picture
const final = new OutputPass(); final.material.fragmentShader = final.material.fragmentShader.replace(/\}\s*$/, 'gl_FragColor.a = 1.0; }'); composer.addPass(final);

// up to a true 4K buffer on capable GPUs; steps down only if frames run long
const best = () => low ? Math.min(devicePixelRatio, 1.25) : Math.min(Math.max(devicePixelRatio, 1.5), 3, 3840 / Math.max(innerWidth, innerHeight)); let scale = 1;
function resize() {
  const w = innerWidth, h = innerHeight, r = best() * scale; camera.aspect = w / h; camera.fov = camera.aspect < 0.75 ? 36 : 30; camera.updateProjectionMatrix();
  renderer.setPixelRatio(r); renderer.setSize(w, h, false); composer.setPixelRatio(r); composer.setSize(w, h); const m = low ? 0.4 : 0.6; spray.uPx.value = 2 * Math.tan(camera.fov * Math.PI / 360) / (h * r); ocean.mirror.setSize(Math.round(w * r * m), Math.round(h * r * m));
}
addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ timeline: 0 = walking in the dark, 1 = white
const seg = (p, a, b) => THREE.MathUtils.clamp((p - a) / (b - a), 0, 1), io = (t) => t * t * t * (t * (6 * t - 15) + 10), out = (t) => 1 - (1 - t) ** 4;
const path = new THREE.CatmullRomCurve3([[0, 1.5, 7.3], [0, 1.6, 5.3], [0, 2.75, 1.2], [0, 3.05, -3], [0, 3.1, PORTAL.z + 0.06]].map((v) => new THREE.Vector3(...v)), false, 'centripetal');
const from = new THREE.Vector3(0, 1.52, 0), to = new THREE.Vector3(0, 3.12, PORTAL.z - 4), aim = new THREE.Vector3(), tint = new THREE.Color(), pale = new THREE.Color(1, 1, 1);
const wheel = (h) => tint.setHSL(((h % 1) + 1) % 1, 0.95, 0.56);
function apply(p) {
  const rise = out(seg(p, 0, 0.24)), open = io(seg(p, 0.15, 0.55)), fly = calm ? 0 : seg(p, 0.2, 1) ** 2.3, hw = 0.011 + (PORTAL.w - 0.011) * open, h = PORTAL.h * rise;
  shared.uPortal.value.set(hw, h, PORTAL.z, WATER_Y); shared.uPower.value = p > 0 ? Math.min(1, seg(p, 0, 0.04)) : 0;
  path.getPointAt(fly, camera.position); aim.lerpVectors(from, to, io(seg(fly, 0, 0.55)));
  // leaning moves the camera itself round him; the sky layers follow in light.js
  { const k = 1 - io(seg(p, 0.3, 0.8)), l = shared.uLook.value; camera.position.x += l.x * 0.62 * k; camera.position.y += l.y * 0.24 * k; l.z = calm ? 0 : io(seg(p, 0, 0.7)); } camera.lookAt(aim); if (window.intro?.eye) { camera.position.fromArray(window.intro.eye); camera.lookAt(0, window.intro.eye[3] ?? 1, 0); } camera.updateMatrixWorld();
  for (const l of halves) {
    l.visible = p > 0;                              // costs nothing until the portal is there
    const s = l.userData.side; l.width = hw; l.height = Math.max(h, 0.01); l.position.set(s * hw / 2, WATER_Y + h / 2, PORTAL.z); l.lookAt(l.position.x, l.position.y, 10);
    l.color.copy(wheel(shared.uHue.value + (s > 0 ? 0.03 : 0.53))).lerp(pale, 0.25 + 0.3 * open); l.intensity = rise * (open < 0.02 ? 60 : 24 + 36 * (1 - open));
  }
  bounce.groundColor.copy(wheel(shared.uHue.value + 0.8)).multiplyScalar(0.02 + 0.55 * open); bounce.intensity = 1.5 + 0.5 * open;
  bloom.strength = 0.20 - 0.14 * open;      // lamps glow in the dark; the portal is bright enough on its own
  shared.uBeam.value = 0.42 * (1 - 0.6 * open); star.intensity = 2.4 * shared.uBeam.value; document.body.classList.toggle('bright', p > 0.7);
  const w = calm ? io(p) : io(seg(p, 0.86, 1)); white.style.opacity = w; mark.style.opacity = 1 - seg(p, 0.16, 0.28); document.body.style.setProperty('--cue', 1 - seg(p, 0, 0.06)); cue.inert = p > 0.02;
}

// one gesture plays the whole flight; the opposite gesture plays it back
let progress = 0, goal = 0, ready = false, done = false;
const go = (g) => { if (!ready || goal === g) return; goal = g; document.documentElement.dataset.intro = g ? 'opening' : 'closing'; };
addEventListener('wheel', (e) => { e.preventDefault(); if (Math.abs(e.deltaY) > 3) go(e.deltaY > 0 ? 1 : 0); }, { passive: false });
let touch = null; addEventListener('touchstart', (e) => { touch = e.touches[0].clientY; }, { passive: true });
addEventListener('touchmove', (e) => { e.preventDefault(); const d = touch - e.touches[0].clientY; if (Math.abs(d) > 24) go(d > 0 ? 1 : 0); }, { passive: false });
addEventListener('keydown', (e) => { if (['ArrowDown', 'PageDown', 'End'].includes(e.key) || (e.key === ' ' && e.target !== cue)) go(1); if (['ArrowUp', 'PageUp', 'Home', 'Escape'].includes(e.key)) go(0); });
cue.addEventListener('click', () => go(1));
// browsers keep pages silent until the visitor clicks, taps or presses a key; the first one starts the sound unless they chose otherwise
const ear = document.querySelector('#sound'); let chosen = false;
const hear = (on) => { sound.toggle(on); ear.setAttribute('aria-pressed', on); ear.lastElementChild.textContent = on ? 'Sound on' : 'Sound off'; };
ear.addEventListener('click', (e) => { e.stopPropagation(); chosen = true; hear(!sound.on); });
for (const type of ['pointerup', 'keydown']) addEventListener(type, (e) => { if (!chosen && !ear.contains(e.target)) { chosen = true; hear(true); } });
document.addEventListener('visibilitychange', () => { if (sound.ctx) document.hidden ? sound.ctx.suspend() : sound.on && sound.ctx.resume(); });

let last = 0, slow = 16, warm = 0, ceiling = 1;
let legs = [];
const meteor = { wait: 3.5, t: 0, life: 0 };       // a shooting star every few seconds, never at the same place or angle
function heavens(dt) {
  if (calm) return; shared.uDrift.value += dt; const m = meteor, R = THREE.MathUtils.randFloat;
  if (m.life) { m.t += dt / m.life; const k = m.t, tail = Math.max(0, k - 0.32); shared.uMeteor.value.set(m.x + m.dx * k, m.y + m.dy * k, m.x + m.dx * tail, m.y + m.dy * tail); shared.uFlash.value = m.power * Math.min(1, k * 7) * THREE.MathUtils.clamp((1 - k) * 2.6, 0, 1); if (k >= 1) { m.life = 0; m.wait = R(3, 9); shared.uFlash.value = 0; } }
  else if ((m.wait -= dt) < 0) { const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect), s = Math.random() < 0.5 ? -1 : 1, a = R(0.25, 0.75), len = R(0.16, 0.30); Object.assign(m, { t: 0, life: R(0.7, 1.2), x: -s * half * R(0.1, 0.9), y: R(0.17, 0.26), dx: s * Math.cos(a) * len, dy: -Math.sin(a) * len * 0.6, power: R(0.5, 1.1) }); }
}
// parallax: pointer or a tilted phone, eased, on top of a slow drift so the depth shows even when nobody touches anything
const lean = { x: 0, y: 0 }; let level = null;
if (!calm) {
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { lean.x = e.clientX / innerWidth * 2 - 1; lean.y = 1 - e.clientY / innerHeight * 2; } }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { lean.x = lean.y = 0; });
  addEventListener('deviceorientation', (e) => { if (e.gamma === null || matchMedia('(pointer: fine)').matches) return; level ??= [e.gamma, e.beta]; level[0] += (e.gamma - level[0]) * 0.01; level[1] += (e.beta - level[1]) * 0.01; lean.x = THREE.MathUtils.clamp((e.gamma - level[0]) / 22, -1, 1); lean.y = THREE.MathUtils.clamp((e.beta - level[1]) / 22, -1, 1); });
}
function parallax(dt) { if (calm) return; const l = shared.uLook.value, t = shared.uTime.value, k = 1 - Math.exp(-dt * 2.6); l.x += (lean.x * 0.8 + 0.28 * Math.sin(t * 0.23) - l.x) * k; l.y += (lean.y * 0.8 + 0.22 * Math.sin(t * 0.17 + 1) - l.y) * k; }
function advance(dt) { heavens(dt); parallax(dt); shared.uTime.value += dt; shared.uHue.value += dt * 0.012; 
  const hits = suit.update(dt), line = suit.waterline(), flow = ocean.speed; if (dt > 0) legs = line.map((l, i) => { const o = legs[i]; let vx = (l.x - (o?.x ?? l.x)) / dt, vz = (l.y - (o?.z ?? l.y)) / dt + flow, k = Math.min(1, 3.2 / Math.hypot(vx, vz)); vx *= k; vz *= k; return { x: l.x, y: ocean.heightAt(l.x, l.y), z: l.y, vx, vz, speed: Math.hypot(vx, vz) }; });
  // the weight of each footfall sends a broad ring outwards
  for (const s of hits) { const f = 0.75 + 0.25 * Math.random(); sound.footfall(s, f); spray.plunge(legs[s], f); for (let i = 0; i < 14; i++) ocean.drops.unshift([line[s].x, line[s].y + 0.05, 0.0085 * f * Math.sin((i + 0.5) / 14 * Math.PI), 0.26]); }
  spray.update(dt, legs, flow); ocean.drops.unshift(...spray.landed); if (ocean.drops.length > 90) ocean.drops.length = 90; ocean.update(dt, line); haze.body(suit.root);
  const pulse = 0.86 + 0.14 * Math.sin(shared.uTime.value * 1.9); for (const k of ['glow', 'glowpack']) suit.M[k].color.copy(suit.M[k].userData.full).multiplyScalar(pulse);
}
function draw() { ocean.reflect(scene, camera); composer.render(); }
function frame(now) {
  const raw = now - last, dt = Math.min(raw / 1000, 0.05); last = now;
  if (progress !== goal) { progress = THREE.MathUtils.clamp(progress + Math.sign(goal - progress) * dt / (calm ? 1.2 : FLIGHT), 0, 1); }
  if (progress === 1) { // fully white: rest the GPU and hand over to the rest of the site
    if (!done) { done = true; apply(1); sound.update(legs, 1); document.documentElement.dataset.intro = 'complete'; dispatchEvent(new CustomEvent('mediahues:intro-complete')); } return;
  }
  done = false; apply(progress); advance(dt); sound.update(legs, progress); draw();
  if (raw < 300 && ++warm > 30) {
    slow = slow * 0.95 + raw * 0.05;
    if (slow > 26 && scale > 0.65) { scale *= 0.87; ceiling = scale; slow = 16; warm = 0; resize(); }          // too heavy: settle one step lower
    else if (warm > 240 && slow < 18 && scale < ceiling - 0.01) { scale = Math.min(ceiling, scale * 1.1); warm = 0; resize(); }
  }
}

const LIGHT = '../models/explorer-a7-rigged-light.glb', FULL = '../models/explorer-a7-rigged.glb';
await Promise.all([suit.load(LIGHT, manager, '../models/explorer-a7-rigged-mirror.glb'), new Promise((r) => { manager.onLoad = r; })]);
ocean.speed = suit.speed; surroundings(); apply(0); for (let i = 0; i < 60; i++) advance(1 / 30); for (const p of [0.02, 0]) { apply(p); await renderer.compileAsync(scene, camera); draw(); }   // settle the wake, warm the shaders
ready = true; document.documentElement.dataset.intro = 'ready'; renderer.setAnimationLoop(frame);
if (!low) suit.load(FULL);
window.intro = { go, gpu, low, info: () => ({ fps: Math.round(1000 / slow), scale, ratio: renderer.getPixelRatio(), progress }), hold(p, steps = 0) { renderer.setAnimationLoop(null); progress = goal = p; for (let i = 0; i < steps; i++) { apply(p); advance(1 / 60); } apply(p); draw(); }, run() { last = performance.now(); renderer.setAnimationLoop(frame); }, scene, camera, renderer, composer, suit, ocean, haze, spray, sound, shared, meteor, lean, legs: () => legs };
