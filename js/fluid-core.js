// The water around his legs as a true 3D fluid (FLIP): tens of thousands of particles carry the water, a grid keeps it incompressible.
// His shins and boots are solid bodies moving through it. Surface, bow wave, splash and drops are all these same particles.
// No three.js in here, so it runs in a worker (js/fluid-worker.js) and can be tested in node (tools/test_fluid.mjs).
//
// Frame: x across, z along his path, y up from a false floor DEPTH below the calm surface. Velocities are relative to the still sea,
// which slides past him towards -z at `flow`; the box is a loop in z, with damping at its edges that hands calm water back to the front.
const G = 9.81;

export class FluidCore {
  constructor({ h = 0.05, sx = 1.6, sz = 2.2, depth = 0.24, sy = 0.9, flow = 0.57, x0 = -0.8, z0 = -1.25, seed = 1, iterations = 22 } = {}) {
    const nx = this.nx = Math.round(sx / h), nz = this.nz = Math.round(sz / h), ny = this.ny = Math.round(sy / h);
    Object.assign(this, { iterations, h, depth, flow, x0, z0, sx: nx * h, sy: ny * h, sz: nz * h, Y: ny + 1, X: nx + 1 }); this.S = this.X * this.Y;
    const cells = this.cells = this.S * nz, F = () => new Float32Array(cells);
    this.u = F(); this.v = F(); this.w = F(); this.ou = F(); this.ov = F(); this.ow = F(); this.mu = F(); this.mv = F(); this.mw = F(); this.rho = F(); this.div = F(); this.pr = F(); this.solid = F(); this.kind = new Uint8Array(cells); this.list = new Int32Array(cells);
    this.near = new Uint8Array(cells); this.fu = new Uint8Array(cells); this.fv = new Uint8Array(cells); this.fw = new Uint8Array(cells);                   // 1: this face belongs to a moving solid
    let s = seed; this.rnd = () => { s = Math.imul(s ^ s >>> 15, 2246822519) + 0x9e3779b9 | 0; return (s >>> 0) / 4294967296; };
    const layers = Math.round(depth / h * 2), n = this.n = nx * 2 * nz * 2 * layers, q = h / 2; this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.a = new Float32Array(n); this.b = new Float32Array(n); this.c = new Float32Array(n);
    this.air = new Float32Array(n);                                 // seconds since this bit of water left the body of the sea, 0 while in it
    let i = 0; for (let k = 0; k < nz * 2; k++) for (let j = 0; j < layers; j++) for (let l = 0; l < nx * 2; l++, i++) { this.x[i] = (l + 0.5 + (this.rnd() - 0.5) * 0.5) * q; this.y[i] = (j + 0.5 + (this.rnd() - 0.5) * 0.5) * q; this.z[i] = (k + 0.5 + (this.rnd() - 0.5) * 0.5) * q; }
    this.rest = 8; this.H = new Float32Array(nx * nz); this.churn = new Float32Array(nx * nz); this.vol = new Float32Array(nx * nz); this.open = new Float32Array(nx * nz); this.tmp = new Float32Array(nx * nz); this.calm = layers * q;
    this.caps = []; this.time = 0;
  }

  // bodies: flat list, 14 numbers per capsule: end A xyz, end B xyz, radius A, radius B, velocity A xyz, velocity B xyz (box frame, relative to the sea)
  bodies(list) { this.caps = list; }
  // signed distance to the nearest body; fills this.hit with normal and body velocity there
  touch(x, y, z) {
    let best = 1e9; const L = this.caps;
    for (let o = 0; o < L.length; o += 14) {
      const ax = L[o], ay = L[o + 1], az = L[o + 2], bx = L[o + 3] - ax, by = L[o + 4] - ay, bz = L[o + 5] - az, px = x - ax, py = y - ay, pz = z - az;
      let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = px - bx * t, dy = py - by * t, dz = pz - bz * t, len = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9, d = len - (L[o + 6] + (L[o + 7] - L[o + 6]) * t);
      if (d < best) { best = d; const H = this.hit; H[0] = dx / len; H[1] = dy / len; H[2] = dz / len; for (let m = 0; m < 3; m++) H[3 + m] = L[o + 8 + m] + (L[o + 11 + m] - L[o + 8 + m]) * t; }
    } return best;
  }
  hit = new Float64Array(6);

  step(dt) { this.time += dt; this.mark(); this.advect(dt); this.toGrid(); this.project(dt); this.toParticles(dt); }

  advect(dt) {
    const { n, x, y, z, a, b, c, sx, sz, sy, h, flow, air, nx, Y, S, nz, near } = this, E = 0.001 * h, q = 1 / h;
    for (let i = 0; i < n; i++) {
      if (air[i] > 0) { const d = 1 - 0.35 * dt; a[i] *= d; c[i] *= d; }
      let px = x[i] + a[i] * dt, py = y[i] + b[i] * dt, pz = z[i] + (c[i] - flow) * dt;
      if (px < E) { px = E; if (a[i] < 0) a[i] = 0; } else if (px > sx - E) { px = sx - E; if (a[i] > 0) a[i] = 0; }
      if (py < E) { py = E; if (b[i] < 0) b[i] = 0; } else if (py > sy - E) { py = sy - E; if (b[i] > 0) b[i] = 0; }
      const kz = pz < 0 || pz >= sz ? -1 : pz * q | 0; if (kz >= 0 && near[kz * S + (px * q | 0) * Y + (py * q | 0)]) {
        const d = this.touch(px, py, pz);
        if (d < 0) { const H = this.hit, k = Math.min(-d, 0.05); px += H[0] * k; py += H[1] * k; pz += H[2] * k; const r = (a[i] - H[3]) * H[0] + (b[i] - H[4]) * H[1] + (c[i] - H[5]) * H[2]; if (r < 0) { const e = r * (r < -0.5 ? 1.55 : 1); a[i] -= e * H[0]; b[i] -= e * H[1]; c[i] -= e * H[2]; }       // a hard hit squirts away as a film thinner than a grid cell
          const g = Math.min(1, 1.6 * dt); a[i] += (H[3] - a[i]) * g; b[i] += (H[4] - b[i]) * g; c[i] += (H[5] - c[i]) * g;           // the suit drags a skin of water along
          px = px < E ? E : px > sx - E ? sx - E : px; py = py < E ? E : py; }
      }
      if (pz < 0) { pz += sz; if (air[i] > 0) { a[i] = b[i] = c[i] = 0; } } else if (pz >= sz) { pz -= sz; }
      if (pz > sz - 1e-5) pz = 0;                 // stored in single precision, which could round up onto the far edge
      x[i] = px; y[i] = py; z[i] = pz;
    }
  }
  reach() { const L = this.caps, r = [1e9, -1e9, 1e9, -1e9, 1e9, -1e9]; for (let o = 0; o < L.length; o += 14) { const R = Math.max(L[o + 6], L[o + 7]) + 0.001; for (const e of [o, o + 3]) { r[0] = Math.min(r[0], L[e] - R); r[1] = Math.max(r[1], L[e] + R); r[4] = Math.min(r[4], L[e + 1] - R); r[5] = Math.max(r[5], L[e + 1] + R); r[2] = Math.min(r[2], L[e + 2] - R); r[3] = Math.max(r[3], L[e + 2] + R); } } return r; }

  // which cells and faces are inside his legs, and how fast those move
  mark() {
    const { solid, fu, fv, fw, h, nx, ny, nz, X, Y, S } = this; const near = this.near; solid.fill(0); near.fill(0); fu.fill(0); fv.fill(0); fw.fill(0); const r = this.reach(), lo = (v) => Math.floor(v / h) - 1, hi = (v) => Math.ceil(v / h) + 1, H = this.hit, bu = this.bu ??= new Float32Array(this.cells), bv = this.bv ??= new Float32Array(this.cells), bw = this.bw ??= new Float32Array(this.cells);
    for (let k = Math.max(0, lo(r[2])); k <= Math.min(nz - 1, hi(r[3])); k++) for (let i = Math.max(0, lo(r[0])); i <= Math.min(nx - 1, hi(r[1])); i++) for (let j = Math.max(0, lo(r[4])); j <= Math.min(ny - 1, hi(r[5])); j++) {
      const c = k * S + i * Y + j, X0 = (i + 0.5) * h, Y0 = (j + 0.5) * h, Z0 = (k + 0.5) * h, d = this.touch(X0, Y0, Z0); if (d > 1.0 * h) continue; near[c] = 1; solid[c] = Math.min(1, Math.max(0, 0.5 - d / h));
      if (this.touch(i * h, Y0, Z0) < 0) { fu[c] = 1; bu[c] = H[3]; } if (this.touch(X0, j * h, Z0) < 0) { fv[c] = 1; bv[c] = H[4]; } if (this.touch(X0, Y0, k * h) < 0) { fw[c] = 1; bw[c] = H[5]; }
    }
  }

  toGrid() {
    const { n, x, y, z, a, b, c, u, v, w, mu, mv, mw, rho, nx, ny, nz, Y, S, h, kind } = this, q = 1 / h; u.fill(0); v.fill(0); w.fill(0); mu.fill(0); mv.fill(0); mw.fill(0); rho.fill(0); kind.fill(0);
    for (let p = 0; p < n; p++) {
      const gx = x[p] * q, gy = y[p] * q, gz = z[p] * q, pu = a[p], pv = b[p], pw = c[p];
      const i = gx | 0, j = gy | 0, k = gz | 0, fx = gx - i, fy = gy - j, fz = gz - k; kind[k * S + i * Y + j] = 1;
      // the same three pairs of weights serve all staggered grids: on the face (f) or shifted by half a cell (s)
      let is = gx - 0.5; is = is < 0 ? 0 : is; const i0 = is | 0, sx1 = gx < 0.5 ? 0 : is - i0, i1 = i0 < nx - 1 ? i0 + 1 : i0, js = gy < 0.5 ? 0 : gy - 0.5, j0 = js | 0, sy1 = js - j0, j1 = j0 < ny - 1 ? j0 + 1 : j0; let ks = gz - 0.5; const k0 = ks < 0 ? nz - 1 : ks | 0, sz1 = ks < 0 ? ks + 1 : ks - k0, k1 = k0 + 1 === nz ? 0 : k0 + 1, kn = k + 1 === nz ? 0 : k + 1;
      const Xa = i * Y, Xb = Xa + Y, Xs = i0 * Y, Xt = i1 * Y, Za = k * S, Zb = kn * S, Zs = k0 * S, Zt = k1 * S, ax = 1 - fx, ay = 1 - fy, az = 1 - fz, bx = 1 - sx1, by = 1 - sy1, bz = 1 - sz1; let o, m, A, B;
      // u: face in x, centre in y and z
      A = ax * by; B = ax * sy1; o = Zs + Xa; m = A * bz; u[o + j0] += m * pu; mu[o + j0] += m; m = B * bz; u[o + j1] += m * pu; mu[o + j1] += m; o = Zt + Xa; m = A * sz1; u[o + j0] += m * pu; mu[o + j0] += m; m = B * sz1; u[o + j1] += m * pu; mu[o + j1] += m;
      A = fx * by; B = fx * sy1; o = Zs + Xb; m = A * bz; u[o + j0] += m * pu; mu[o + j0] += m; m = B * bz; u[o + j1] += m * pu; mu[o + j1] += m; o = Zt + Xb; m = A * sz1; u[o + j0] += m * pu; mu[o + j0] += m; m = B * sz1; u[o + j1] += m * pu; mu[o + j1] += m;
      // v
      A = bx * ay; B = bx * fy; o = Zs + Xs + j; m = A * bz; v[o] += m * pv; mv[o] += m; m = B * bz; v[o + 1] += m * pv; mv[o + 1] += m; o = Zt + Xs + j; m = A * sz1; v[o] += m * pv; mv[o] += m; m = B * sz1; v[o + 1] += m * pv; mv[o + 1] += m;
      A = sx1 * ay; B = sx1 * fy; o = Zs + Xt + j; m = A * bz; v[o] += m * pv; mv[o] += m; m = B * bz; v[o + 1] += m * pv; mv[o + 1] += m; o = Zt + Xt + j; m = A * sz1; v[o] += m * pv; mv[o] += m; m = B * sz1; v[o + 1] += m * pv; mv[o + 1] += m;
      // w, and the density at the cell centres
      A = bx * by; B = bx * sy1; o = Za + Xs; m = A * az; w[o + j0] += m * pw; mw[o + j0] += m; m = B * az; w[o + j1] += m * pw; mw[o + j1] += m; o = Zb + Xs; m = A * fz; w[o + j0] += m * pw; mw[o + j0] += m; m = B * fz; w[o + j1] += m * pw; mw[o + j1] += m; o = Zs + Xs; rho[o + j0] += A * bz; rho[o + j1] += B * bz; o = Zt + Xs; rho[o + j0] += A * sz1; rho[o + j1] += B * sz1;
      A = sx1 * by; B = sx1 * sy1; o = Za + Xt; m = A * az; w[o + j0] += m * pw; mw[o + j0] += m; m = B * az; w[o + j1] += m * pw; mw[o + j1] += m; o = Zb + Xt; m = A * fz; w[o + j0] += m * pw; mw[o + j0] += m; m = B * fz; w[o + j1] += m * pw; mw[o + j1] += m; o = Zs + Xt; rho[o + j0] += A * bz; rho[o + j1] += B * bz; o = Zt + Xt; rho[o + j0] += A * sz1; rho[o + j1] += B * sz1;
    }
    for (let o = 0; o < this.cells; o++) { if (mu[o] > 1e-6) u[o] /= mu[o]; else u[o] = 0; if (mv[o] > 1e-6) v[o] /= mv[o]; else v[o] = 0; if (mw[o] > 1e-6) w[o] /= mw[o]; else w[o] = 0; }
    this.ou.set(u); this.ov.set(v); this.ow.set(w);
  }

  // make the flow incompressible: whatever is pushed into a cell must leave it again, or the surface rises
  project(dt) {
    const { u, v, w, kind, rho, pr, div, solid, list, fu, fv, fw, bu, bv, bw, nx, ny, nz, Y, S, h, rest, mv } = this, last = (nz - 1) * S, ring = nz * S;
    for (let o = 0; o < this.cells; o++) if (mv[o] > 1e-6) v[o] -= G * dt;
    for (let k = 0; k < nz; k++) { for (let j = 0; j <= ny; j++) { u[k * S + j] = 0; u[k * S + nx * Y + j] = 0; } for (let i = 0; i < nx; i++) { v[k * S + i * Y] = 0; v[k * S + i * Y + ny] = Math.min(0, v[k * S + i * Y + ny]); } }
    for (let o = 0; o < this.cells; o++) { if (fu[o]) u[o] = bu[o]; if (fv[o]) v[o] = bv[o]; if (fw[o]) w[o] = bw[o]; }
    // face weights: 0 where a wall or a leg fixes the flow. Fluid cells are visited in red-black order
    let m = 0; for (let odd = 0; odd < 2; odd++) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const o = k * S + i * Y + j; if (((i + j + k) & 1) === odd && kind[o] && solid[o] < 0.98) list[m++] = o; }
    const W = this.W ??= new Uint8Array(this.cells * 7), stiff = 0.16 * h / dt;
    for (let q = 0; q < m; q++) { const o = list[q], k = (o / S) | 0, r = o - k * S, i = (r / Y) | 0, j = r - i * Y, zb = o >= last ? o - last : o + S, t = o * 7;
      const a = i > 0 && !fu[o] ? 1 : 0, b = i < nx - 1 && !fu[o + Y] ? 1 : 0, c = j > 0 && !fv[o] ? 1 : 0, d = !fv[o + 1] ? 1 : 0, e = !fw[o] ? 1 : 0, f = !fw[zb] ? 1 : 0; W[t] = a; W[t + 1] = b; W[t + 2] = c; W[t + 3] = d; W[t + 4] = e; W[t + 5] = f; W[t + 6] = a + b + c + d + e + f;
      const over = rho[o] / (rest * Math.max(1 - solid[o], 0.3)) - 1, za = o < S ? o + last : o - S;       // crowded water spreads, hollow water under the surface closes up
      div[o] = over > 0 ? Math.min(over, 0.6) * stiff : kind[o + 1] && (j + 2 > ny || kind[o + 2]) && kind[za] && kind[zb] && (i === 0 || kind[o - Y]) && (i === nx - 1 || kind[o + Y]) ? Math.max(over, -0.5) * stiff * 0.6 : 0; }
    for (let it = 0; it < this.iterations; it++) for (let q = 0; q < m; q++) { const o = list[q], t = o * 7, s = W[t + 6]; if (!s) continue; const zb = o >= last ? o - last : o + S;
      const p = 1.88 * (div[o] - (u[o + Y] - u[o] + v[o + 1] - v[o] + w[zb] - w[o])) / s; u[o] -= W[t] * p; u[o + Y] += W[t + 1] * p; v[o] -= W[t + 2] * p; v[o + 1] += W[t + 3] * p; w[o] -= W[t + 4] * p; w[zb] += W[t + 5] * p; }
  }

  toParticles(dt) {
    const { n, x, y, z, a, b, c, u, v, w, ou, ov, ow, nx, ny, nz, Y, S, h, sx, sz, air, rho, rest, H, calm, churn } = this, q = 1 / h, edge = 0.19, fall = Math.exp(-dt * 1.6), hold = 0.40 * h; for (let i = 0; i < churn.length; i++) churn[i] *= Math.exp(-dt * 14);
    for (let p = 0; p < n; p++) {
      const gx = x[p] * q, gy = y[p] * q, gz = z[p] * q, i = gx | 0, j = gy | 0, k = gz | 0, fx = gx - i, fy = gy - j, fz = gz - k;
      const is = gx < 0.5 ? 0 : gx - 0.5, i0 = is | 0, sx1 = is - i0, i1 = i0 < nx - 1 ? i0 + 1 : i0, js = gy < 0.5 ? 0 : gy - 0.5, j0 = js | 0, sy1 = js - j0, j1 = j0 < ny - 1 ? j0 + 1 : j0, ks = gz - 0.5, k0 = ks < 0 ? nz - 1 : ks | 0, sz1 = ks < 0 ? ks + 1 : ks - k0, k1 = k0 + 1 === nz ? 0 : k0 + 1, kn = k + 1 === nz ? 0 : k + 1;
      const Xa = i * Y, Xs = i0 * Y, Xt = i1 * Y, Za = k * S, Zb = kn * S, Zs = k0 * S, Zt = k1 * S, ax = 1 - fx, ay = 1 - fy, az = 1 - fz, bx = 1 - sx1, by = 1 - sy1, bz = 1 - sz1; let o1, o2, o3, o4, A, B, C, D;
      o1 = Zs + Xa; o2 = Zt + Xa; A = by * bz; B = sy1 * bz; C = by * sz1; D = sy1 * sz1;
      const un = ax * (A * u[o1 + j0] + B * u[o1 + j1] + C * u[o2 + j0] + D * u[o2 + j1]) + fx * (A * u[o1 + Y + j0] + B * u[o1 + Y + j1] + C * u[o2 + Y + j0] + D * u[o2 + Y + j1]), uo = ax * (A * ou[o1 + j0] + B * ou[o1 + j1] + C * ou[o2 + j0] + D * ou[o2 + j1]) + fx * (A * ou[o1 + Y + j0] + B * ou[o1 + Y + j1] + C * ou[o2 + Y + j0] + D * ou[o2 + Y + j1]);
      o1 = Zs + Xs + j; o2 = Zt + Xs + j; o3 = Zs + Xt + j; o4 = Zt + Xt + j; A = bx * bz; B = bx * sz1; C = sx1 * bz; D = sx1 * sz1;
      const vn = ay * (A * v[o1] + B * v[o2] + C * v[o3] + D * v[o4]) + fy * (A * v[o1 + 1] + B * v[o2 + 1] + C * v[o3 + 1] + D * v[o4 + 1]), vo = ay * (A * ov[o1] + B * ov[o2] + C * ov[o3] + D * ov[o4]) + fy * (A * ov[o1 + 1] + B * ov[o2 + 1] + C * ov[o3 + 1] + D * ov[o4 + 1]);
      o1 = Za + Xs; o2 = Za + Xt; o3 = Zb + Xs; o4 = Zb + Xt; A = bx * by; B = bx * sy1; C = sx1 * by; D = sx1 * sy1;
      const wn = az * (A * w[o1 + j0] + B * w[o1 + j1] + C * w[o2 + j0] + D * w[o2 + j1]) + fz * (A * w[o3 + j0] + B * w[o3 + j1] + C * w[o4 + j0] + D * w[o4 + j1]), wo = az * (A * ow[o1 + j0] + B * ow[o1 + j1] + C * ow[o2 + j0] + D * ow[o2 + j1]) + fz * (A * ow[o3 + j0] + B * ow[o3 + j1] + C * ow[o4 + j0] + D * ow[o4 + j1]);
      // lively where the water is thrown about, thicker where it is calm, so the resting sea does not simmer
      const da = a[p] - un, db = b[p] - vn, dc = c[p] - wn, wild = Math.min(1, (un * un + vn * vn + wn * wn) * 1.2), keep = air[p] > 0 ? 0.995 : 0.80 + 0.185 * wild; let na = un + (a[p] - uo) * keep, nb = vn + (b[p] - vo) * keep, nc = wn + (c[p] - wo) * keep;
      const s = na * na + nb * nb + nc * nc; if (s > 30) { const r = Math.sqrt(30 / s); na *= r; nb *= r; nc *= r; }
      // calm the edges of the box
      const ex = Math.min(x[p], sx - x[p]), ez = Math.min(z[p], sz - z[p]), e = Math.min(ex, ez); if (e < edge) { const t = 1 - e / edge, r = Math.exp(-dt * 7 * t * t); na *= r; nb *= r; nc *= r; }
      a[p] = na; b[p] = nb; c[p] = nc;
      // in the air: above the local surface with little water around it
      const col = k * nx + i, top = calm + H[col], up = y[p] - top, thick = rho[Za + Xa + j] / rest; if (up > hold && !(air[p] > 0.05 && (thick > 0.80 && un * un + vn * vn < 0.5 || up < 1.3 * h && thick > 0.22 && nb < 0.25 && nb > -0.7))) { if (air[p] === 0 && (thick < 0.70 || up > h)) { air[p] = 1e-4; const j = 0.16 * Math.sqrt(s); a[p] += (this.rnd() - 0.5) * j; b[p] += (this.rnd() - 0.35) * j; c[p] += (this.rnd() - 0.5) * j; }        // surface tension snaps the film unevenly
         if (air[p] > 0) air[p] += dt; }
      else if (air[p] > 0) { const hit = Math.max(0, -nb); if (air[p] > 0.03) churn[col] = Math.min(3, churn[col] + 0.05 + 0.10 * hit); air[p] = 0; }
    }
    this.surface(dt);
  }

  // height of the surface over every column: the volume of water standing in it, allowing for the room his legs take up
  surface(dt) {
    const { n, x, y, z, air, nx, nz, h, vol, open, solid, H, tmp, calm, Y, S } = this, q = 1 / h, one = h / 8 ; vol.fill(0); open.fill(0);
    for (let p = 0; p < n; p++) if (air[p] === 0) { const gx = Math.min(nx - 1, Math.max(0, x[p] * q - 0.5)), gz = z[p] * q - 0.5, i = gx | 0, k = gz < 0 ? nz - 1 : gz | 0, fx = gx - i, fz = gz < 0 ? gz + 1 : gz - k, i1 = i < nx - 1 ? i + 1 : i, k1 = k + 1 === nz ? 0 : k + 1; vol[k * nx + i] += (1 - fx) * (1 - fz); vol[k * nx + i1] += fx * (1 - fz); vol[k1 * nx + i] += (1 - fx) * fz; vol[k1 * nx + i1] += fx * fz; }
    const deep = Math.round(calm * q); for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { let s = 0; for (let j = 0; j < deep; j++) s += solid[k * S + i * Y + j]; open[k * nx + i] = 1 - s / deep; }
    // smooth volume and room together, then divide: no false trench beside a shin
    for (const f of [vol, open]) for (let r = 0; r < 2; r++) { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const l = i ? i - 1 : i, m = i < nx - 1 ? i + 1 : i, o = k * nx; tmp[o + i] = 0.25 * (f[o + l] + f[o + m]) + 0.5 * f[o + i]; } for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const l = (k ? k - 1 : nz - 1) * nx, m = (k + 1 === nz ? 0 : k + 1) * nx; f[k * nx + i] = 0.25 * (tmp[l + i] + tmp[m + i]) + 0.5 * tmp[k * nx + i]; } }
    const ease = 1 - Math.exp(-dt * 45); for (let c = 0; c < H.length; c++) { const t = vol[c] * one / Math.max(open[c], 0.22) - calm; H[c] += (Math.max(-calm * 0.8, Math.min(0.45, t)) - H[c]) * ease; }
  }

  // for the picture. field: per column height above calm, churn, surface velocity x and z. Returns how many bits of water stand clear of the surface;
  // out gets 8 numbers for each: x, height above the calm sea, z, identity + crowding (0..1), velocity, seconds in the air
  look(field, out) {
    const { n, x, y, z, a, b, c, air, rho, rest, H, churn, calm, h, nx, nz, Y, S, x0, z0, flow } = this, q = 1 / h, cap = out.length / 8 | 0, su = this.tmp, sw = this.sw ??= new Float32Array(nx * nz), sn = this.sn ??= new Float32Array(nx * nz); su.fill(0); sw.fill(0); sn.fill(0.5); let m = 0;
    for (let p = 0; p < n; p++) { const i = x[p] * q | 0, j = y[p] * q | 0, k = z[p] * q | 0, col = k * nx + i, up = y[p] - calm - H[col]; if (up < -1.6 * h) continue;
      if (air[p] === 0) { su[col] += a[p]; sw[col] += c[p]; sn[col]++; }
      if ((air[p] > 0 || up > 0.42 * h) && m < cap) { const o = m++ * 8; out[o] = x[p] + x0; out[o + 1] = y[p] - calm; out[o + 2] = z[p] + z0; out[o + 3] = p % 4093 + Math.min(0.999, rho[k * S + i * Y + j] / rest); out[o + 4] = a[p]; out[o + 5] = b[p]; out[o + 6] = c[p] - flow; out[o + 7] = air[p]; } }
    for (let i = 0; i < H.length; i++) { field[i * 4] = H[i]; field[i * 4 + 1] = churn[i]; field[i * 4 + 2] = su[i] / sn[i]; field[i * 4 + 3] = sw[i] / sn[i]; } return m;
  }
}
