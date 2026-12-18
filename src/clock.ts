const KEY = 'madrasmadhve.clock.v1';
const MAX_AGE = 30 * 60 * 1000;
interface Sample { offset: number; at: number }
let samples: Sample[] = [];
let wall = Date.now();
let monotonic = performance.now();
try {
  const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
  if (Array.isArray(stored)) samples = stored.filter(valid).slice(-20);
} catch { /* Timing still works when storage is unavailable. */ }
function valid(value: unknown): value is Sample {
  const sample = value as Sample | null;
  return !!sample && Number.isFinite(sample.offset) && Number.isFinite(sample.at) && Date.now() - sample.at >= 0 && Date.now() - sample.at < MAX_AGE;
}
function persist() { try { localStorage.setItem(KEY, JSON.stringify(samples)); } catch { /* Keep samples in memory. */ } }
function refresh() {
  const now = Date.now();
  const elapsed = performance.now();
  const changed = Math.abs(now - wall - (elapsed - monotonic)) > 250;
  if (changed) { samples = []; persist(); }
  wall = now; monotonic = elapsed;
  samples = samples.filter(valid);
  return changed;
}
export function clockCorrection(): number | null {
  refresh();
  return samples.length ? samples.reduce((sum, sample) => sum + sample.offset, 0) / samples.length : null;
}
export function recordClock(t1: number, t2: number, t3: number, t4: number) {
  if (refresh()) return;
  if (![t1, t2, t3, t4].every(Number.isFinite) || t4 < t1 || t3 < t2) return;
  const delay = (t4 - t1) - (t3 - t2);
  if (delay < 0 || delay > 10000) return;
  const offset = ((t2 - t1) + (t3 - t4)) / 2;
  if (samples.length && Math.abs(samples[samples.length - 1].offset - offset) > 1000) samples = [];
  samples = [...samples, { offset, at: t4 }].slice(-20);
  persist();
}
