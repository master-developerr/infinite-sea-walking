// Mixes the sounds that js/synth.js generates and keeps them in step with the walk and the portal.
import { SR } from './synth.js';
const R = (a, b) => a + Math.random() * (b - a);

export class Sound {
  constructor() { this.on = false; this.raw = new Promise((done) => { const w = new Worker(new URL('./synth.js', import.meta.url), { type: 'module' }); w.onmessage = (e) => { done(e.data); w.terminate(); }; }); }
  async toggle(on = !this.on) {
    this.on = on; if (on && !this.ctx) { const c = this.ctx = new AudioContext({ sampleRate: SR }); this.ready = this.raw.then((raw) => this.build(c, raw)); } if (!this.ctx) return;
    if (on) this.ctx.resume(); await this.ready; on = this.on; this.master.gain.setTargetAtTime(on ? 0.85 : 0, this.ctx.currentTime, on ? 0.7 : 0.12);
  }
  build(ctx, raw) {
    const wrap = (ch) => { const b = ctx.createBuffer(ch.length, ch[0].length, SR); ch.forEach((d, i) => b.copyToChannel(d, i)); return b; }, W = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, k === 'steps' ? v.map(wrap) : wrap(v)]));
    this.ctx = ctx; const G = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, B = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
    const play = (buf, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * buf.duration); return s; }, P = (x, to) => { const p = ctx.createStereoPanner(); p.pan.value = x; p.connect(to); return p; };
    const lfo = (param, hz, depth) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); o.start(); };
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -9; limit.ratio.value = 6; limit.attack.value = 0.004; limit.release.value = 0.22; limit.connect(ctx.destination); this.master = G(0, limit);
    const hall = ctx.createConvolver(); hall.buffer = W.hall; hall.connect(G(0.40, this.master)); this.wet = hall;

    // --- the sea and the night
    const pink = W.pink, dry = this.dry = G(1, this.master);
    const swell = G(0.040, dry), hiss = G(0.010, dry); play(pink, B('lowpass', 430, 0.3, swell), 0.8); play(pink, B('bandpass', 2300, 0.4, hiss)); lfo(swell.gain, 0.09, 0.016); lfo(hiss.gain, 0.13, 0.005); lfo(swell.gain, 0.053, 0.011);
    const lap = W.lap; play(lap, G(0.085, dry));
    const wind = B('bandpass', 420, 1.1, G(0.022, dry)); play(pink, wind, 0.6); lfo(wind.frequency, 0.047, 170);
    const space = this.space = G(0.020, dry); space.connect(hall); [55, 82.41, 110.3, 164.8, 246.9].forEach((f, i) => { const o = ctx.createOscillator(), g = G([0.55, 0.36, 0.26, 0.15, 0.07][i], space); o.frequency.value = f; o.detune.value = R(-5, 5); o.connect(g); o.start(); lfo(g.gain, 0.031 + i * 0.017, g.gain.value * 0.6); });

    // --- wading: swash follows each shin's real speed, footfalls are one-shots
    const rush = W.rush, fizz = W.fizz;
    this.legs = [0.16, -0.16].map((x) => { const pan = P(x, dry), send = G(0.10, hall), g = G(0, pan), f = B('bandpass', 500, 0.55, g), z = G(0, pan); g.connect(send); z.connect(send); play(rush, f, R(0.94, 1.06)); play(fizz, z, R(0.94, 1.06)); return { g, f, z }; }); this.steps = W.steps; this.lastStep = -1;

    // --- his own breath, close, inside the helmet
    this.breath = B('bandpass', 800, 0.9, G(0.030, dry)); this.lung = G(0, this.breath); play(pink, this.lung, 1.3); this.nextBreath = ctx.currentTime + 1.2;

    // --- the portal: air rushing in, sub pressure, then a chord with one voice for each part of the colour wheel
    const door = this.door = G(0, this.master); door.connect(G(0.7, hall)); this.gust = B('bandpass', 180, 0.8, this.gustG = G(0, door)); play(pink, this.gust, 1.1); this.sub = ctx.createOscillator(); this.sub.frequency.value = 32; this.sub.connect(this.subG = G(0, door)); this.sub.start();
    this.veil = B('lowpass', 300, 0.5, this.choir = G(0, door)); [110, 164.81, 220, 277.18, 329.63, 415.3, 493.88, 659.26].forEach((f, i) => [-7, 6].forEach((c) => { const o = ctx.createOscillator(), g = G(0.12 / (1 + i * 0.22), P(((i % 4) - 1.5) * 0.4, this.veil)); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = c + R(-2, 2); o.connect(g); o.start(); lfo(g.gain, 0.12 + i * 0.05, g.gain.value * 0.4); }));
    this.air = G(0, door); play(pink, B('highpass', 5200, 0.4, this.air));
  }
  footfall(side, force) {
    if (!this.on || !this.air) return; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(), p = c.createStereoPanner(), f = c.createBiquadFilter(); let i; do i = Math.floor(Math.random() * this.steps.length); while (i === this.lastStep); this.lastStep = i;
    s.buffer = this.steps[i]; s.playbackRate.value = R(0.84, 1.04) * (side ? 0.97 : 1); f.type = 'lowpass'; f.frequency.value = 2600 + 3400 * force; g.gain.value = 0.95 * force; p.pan.value = side ? -0.14 : 0.14; s.connect(f).connect(g).connect(p).connect(this.dry); const w = c.createGain(); w.gain.value = 0.16; p.connect(w).connect(this.wet); s.start();
  }
  // legs: speed of each shin against the water, p: progress of the portal flight
  update(legs, p) {
    if (!this.on || !this.air) return; const t = this.ctx.currentTime, to = (a, v, k = 0.04) => a.setTargetAtTime(v, t, k), S = (a, b) => { const x = Math.min(1, Math.max(0, (p - a) / (b - a))); return x * x * (3 - 2 * x); };
    legs.forEach((l, i) => { const e = Math.max(l.speed - 0.5, 0) / 2, L = this.legs[i]; to(L.g.gain, 1.0 * e ** 1.5); to(L.f.frequency, 380 + 900 * e); to(L.z.gain, 0.42 * e ** 1.3, 0.07); });
    if (t > this.nextBreath) { const g = this.lung.gain, f = this.breath.frequency, a = this.nextBreath, k = R(0.8, 1.1); g.setTargetAtTime(k, a, 0.32); f.setTargetAtTime(1250, a, 0.3); g.setTargetAtTime(0, a + 1.15, 0.13); g.setTargetAtTime(k * 0.8, a + 1.75, 0.16); f.setTargetAtTime(620, a + 1.6, 0.2); g.setTargetAtTime(0, a + 2.35, 0.42); this.nextBreath = a + R(4.3, 5.2); }
    const near = S(0.25, 0.95), open = S(0.1, 0.5), start = S(0, 0.05); to(this.door.gain, start * (1 - S(0.985, 1) * 0.999), p >= 1 ? 0.9 : 0.08); to(this.gustG.gain, 0.16 * start + 0.55 * near); to(this.gust.frequency, 180 + 520 * open + 2600 * near ** 2); to(this.subG.gain, 0.26 * open * (1 - 0.6 * near)); to(this.sub.frequency, 32 + 22 * open); to(this.choir.gain, 0.05 * start + 0.30 * open); to(this.veil.frequency, 260 + 900 * open + 5200 * near ** 2); to(this.air.gain, 0.10 * near ** 2); to(this.dry.gain, 1 - 0.85 * S(0.6, 0.95), p >= 1 ? 0.9 : 0.08); if (p >= 1) to(this.dry.gain, 0, 0.9);
  }
}
