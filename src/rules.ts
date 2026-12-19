import type { Landmarks } from "./pose";

export const CONFIG = {
  tiltDeg: 6, // shoulder-line angle change vs baseline, degrees
  dropWidths: 0.15, // nose-to-shoulder-line distance lost vs baseline, in shoulder widths
  closeRatio: 1.15, // shoulder width / baseline shoulder width
  holdMs: 3000, // a condition must hold this long to become a warning
  smoothing: 0.3, // EMA factor (higher = faster, less smooth)
  calibrateMs: 2000,
};

export type Status = "ok" | "warning";
export type Signal = "tilt" | "slouch" | "close";
export type Statuses = Record<Signal, Status>;
type Sample = { tilt: number; drop: number; width: number };

let baseline: Sample | null = null;
let calibrating: { start: number; samples: Sample[] } | null = null;
let smooth: Sample | null = null;
const since: Record<Signal, number | null> = { tilt: null, slouch: null, close: null };
let status: Statuses = { tilt: "ok", slouch: "ok", close: "ok" };

function measure(lm: Landmarks, w: number, h: number): Sample {
  const p = (i: number) => ({ x: lm[i].x * w, y: lm[i].y * h });
  const a = p(11), b = p(12), nose = p(0);
  let tilt = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (tilt > 90) tilt -= 180;
  if (tilt < -90) tilt += 180;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const midY = (a.y + b.y) / 2;
  return { tilt, drop: (midY - nose.y) / width, width };
}

export function startCalibration(now = performance.now()): void {
  calibrating = { start: now, samples: [] };
  baseline = null;
  resetState();
}

export const isCalibrating = () => calibrating !== null;
export const isCalibrated = () => baseline !== null;

function resetState() {
  smooth = null;
  since.tilt = since.slouch = since.close = null;
  status = { tilt: "ok", slouch: "ok", close: "ok" };
}

/** Feed one frame. Pass null when no person is detected. */
export function update(lm: Landmarks | null, w: number, h: number, now = performance.now()): Statuses {
  if (!lm) {
    since.tilt = since.slouch = since.close = null;
    return status;
  }
  const m = measure(lm, w, h);

  if (calibrating) {
    calibrating.samples.push(m);
    if (now - calibrating.start >= CONFIG.calibrateMs) {
      const s = calibrating.samples;
      const avg = (k: keyof Sample) => s.reduce((t, v) => t + v[k], 0) / s.length;
      baseline = { tilt: avg("tilt"), drop: avg("drop"), width: avg("width") };
      calibrating = null;
    }
    return status;
  }
  if (!baseline) return status;

  const a = CONFIG.smoothing;
  smooth = smooth
    ? { tilt: smooth.tilt + a * (m.tilt - smooth.tilt), drop: smooth.drop + a * (m.drop - smooth.drop), width: smooth.width + a * (m.width - smooth.width) }
    : m;

  const raw: Record<Signal, boolean> = {
    tilt: Math.abs(smooth.tilt - baseline.tilt) > CONFIG.tiltDeg,
    slouch: baseline.drop - smooth.drop > CONFIG.dropWidths,
    close: smooth.width / baseline.width > CONFIG.closeRatio,
  };
  for (const k of Object.keys(raw) as Signal[]) {
    if (!raw[k]) since[k] = null;
    else since[k] ??= now;
    status[k] = raw[k] && now - since[k]! >= CONFIG.holdMs ? "warning" : "ok";
  }
  return status;
}

export const getStatus = (): Statuses => status;
