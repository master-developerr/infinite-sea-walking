// Runs the fluid on its own processor core, so the picture never waits for it.
import { FluidCore } from './fluid-core.js';
let core;
onmessage = ({ data: m }) => {
  if (m.init) core = new FluidCore(m.init);
  const t = performance.now(); for (const s of m.steps) { core.bodies(s.bodies); const k = Math.max(1, Math.ceil(s.dt * 24 - 0.05)); for (let i = 0; i < k; i++) core.step(s.dt / k); }
  const count = core.look(m.field, m.bits); postMessage({ field: m.field, bits: m.bits, count, at: m.at, ms: performance.now() - t }, [m.field.buffer, m.bits.buffer]);
};
