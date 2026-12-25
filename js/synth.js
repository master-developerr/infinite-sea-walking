// Every sound is synthesised here, on a background thread; there are no audio files. Water is built the way it sounds in nature:
// a splash is a burst of noise followed by hundreds of tiny ringing air bubbles, each a short sine whose pitch depends on its size.
export const SR = 44100;
const TAU = Math.PI * 2, R = (a, b) => a + Math.random() * (b - a);

function bubble(d, sr, at, f, amp) { // damping after van den Doel, "Physically based models for liquid sounds"
  const damp = 0.13 * f + 0.0072 * f ** 1.5, k = damp / 9, rise = Math.random() < 0.35 ? 0.1 * k * R(0.3, 1.6) : 0, n = Math.min(d.length - at, Math.ceil(sr * 6.5 / k)); let ph = Math.random() * TAU;
  for (let i = 0; i < n; i++) { const t = i / sr; ph += TAU * f * (1 + rise * t) / sr; d[at + i] += amp * Math.min(1, i / 24) * Math.exp(-k * t) * Math.sin(ph); }
}
function bandNoise(d, sr, env, lo, hi, amp) { // white noise through a one-pole band, cutoff may follow the envelope
  let a = 0, b = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, e = env(t); if (e < 1e-5) continue; const x = Math.random() * 2 - 1, h = typeof hi === 'function' ? hi(t) : hi; a += (x - a) * (1 - Math.exp(-TAU * h / sr)); b += (a - b) * (1 - Math.exp(-TAU * lo / sr)); d[i] += (a - b) * e * amp; }
}
const pick = () => 330 * (1 - Math.random()) ** -0.72;       // many small bubbles, few big ones
function buffer(sec, fill, ch = 1) { const b = []; for (let c = 0; c < ch; c++) { b.push(new Float32Array(Math.ceil(sec * SR))); fill(b[c], SR); } return b; }
function level(b, peak) { for (const d of b) { let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); if (m) for (let i = 0; i < d.length; i++) d[i] *= peak / m; } return b; }
function loop(b, sec) { return b.map((d) => { const n = Math.floor(sec * SR), L = d.length - n; for (let i = 0; i < n; i++) { const t = i / n; d[i] = d[i] * Math.sqrt(t) + d[L + i] * Math.sqrt(1 - t); } return d.slice(0, L); }); }      // tail folded over the head: no click at the seam

const step = () => level(buffer(1.5, (d, sr) => { // foot plunging: soft thud, rush of water, bubbles, late patter
  bandNoise(d, sr, (t) => Math.min(1, t / 0.018) * Math.exp(-t * 7.5), 130, (t) => 420 + 2300 * Math.exp(-t * 9), 1.5); bandNoise(d, sr, (t) => Math.min(1, t / 0.05) * Math.exp(-t * 3.6), 700, 3200, 0.20);
  for (let i = 0; i < sr * 0.3; i++) { const t = i / sr; d[i] += 0.42 * Math.min(1, t / 0.012) * Math.exp(-t * 17) * Math.sin(TAU * (74 * t - 40 * t * t)); }
  for (let i = 0; i < 230; i++) { const t = 0.02 + -Math.log(1 - Math.random() * 0.98) * 0.13; bubble(d, sr, Math.floor(t * sr), Math.min(pick() * 1.15, 5200), 0.20 * R(0.2, 1) * Math.exp(-t * 2.2)); }
  for (let i = 0; i < 26; i++) bubble(d, sr, Math.floor(R(0.25, 1.35) * sr), R(1100, 4600), 0.055 * R(0.2, 1));
  for (let i = 0, n = Math.floor(sr * 0.25); i < n; i++) d[d.length - 1 - i] *= i / n;
}), 0.9);

export const render = () => ({
  hall: level(buffer(3.4, (d, sr) => { let y = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; y += ((Math.random() * 2 - 1) - y) * (0.10 + 0.5 * Math.exp(-t * 2)); d[i] = y * Math.exp(-t * 1.9) * Math.min(1, t / 0.02); } }, 2), 0.5),
  pink: loop(level(buffer(9, (d) => { let a = 0, b = 0, c = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; a = 0.997 * a + w * 0.08; b = 0.963 * b + w * 0.11; c = 0.57 * c + w * 0.32; d[i] = a + b + c + w * 0.1; } }, 2), 0.8), 1),
  lap: loop(level(buffer(11, (d, sr) => { for (let i = 0; i < 420; i++) { const c = Math.floor(i / 14), t = (c * 0.36 + R(0, 0.5)) % 10.5; bubble(d, sr, Math.floor(t * sr), Math.min(pick() * 1.1, 3600), 0.3 * R(0.1, 1) * (0.4 + 0.6 * Math.sin(c * 2.4) ** 2)); } }, 2), 0.5), 0.5),
  rush: loop(buffer(3, (d, sr) => { bandNoise(d, sr, () => 1, 180, 2600, 0.5); }), 0.3),
  fizz: loop(level(buffer(3.2, (d, sr) => { for (let i = 0; i < 1500; i++) bubble(d, sr, Math.floor(R(0, 3.1) * sr), Math.min(pick() * 1.5, 6000), R(0.04, 0.3)); }), 0.7), 0.3),
  steps: Array.from({ length: 8 }, step),
});
if (typeof window === 'undefined') postMessage(render());
