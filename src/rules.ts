// Pure decision logic (evaluateFrame etc. use no DOM, timers or browser APIs),
// plus a thin stateful wrapper (calibration + current frame state) used by the app.

type LandmarkLike = { x: number; y: number };
export type Landmarks = readonly LandmarkLike[];

export type Signal = "tilt" | "slouch" | "close";
export type Status = "ok" | "warning";
export type Statuses = Record<Signal, Status>;
export type Sample = { tilt: number; drop: number; width: number };
export type FrameSize = { w: number; h: number };
export type Config = {
  tiltDeg: number; // shoulder-line angle change vs baseline, degrees
  dropWidths: number; // nose-to-shoulder-line distance lost vs baseline, in shoulder widths
  closeRatio: number; // shoulder width / baseline shoulder width
  holdMs: number; // a condition must hold this long to become a warning
  smoothing: number; // EMA factor (higher = faster, less smooth)
  calibrateMs: number;
};
export type FrameState = {
  smooth: Sample | null;
  since: Record<Signal, number | null>;
  statuses: Statuses;
};

export const DEFAULT_CONFIG: Config = {
  tiltDeg: 6,
  dropWidths: 0.15,
  closeRatio: 1.15,
  holdMs: 3000,
  smoothing: 0.3,
  calibrateMs: 2000,
};
/** Live copy of the config; the Settings sliders edit this. */
export const CONFIG: Config = { ...DEFAULT_CONFIG };

const NONE = { tilt: null, slouch: null, close: null };
const OK: Statuses = { tilt: "ok", slouch: "ok", close: "ok" };
const SIGNALS: Signal[] = ["tilt", "slouch", "close"];

export const initialFrameState = (): FrameState => ({ smooth: null, since: { ...NONE }, statuses: { ...OK } });

/** Measure one frame. Landmarks 0 = nose, 11/12 = shoulders. */
export function measure(lm: Landmarks, size: FrameSize): Sample {
  const p = (i: number) => ({ x: lm[i].x * size.w, y: lm[i].y * size.h });
  const a = p(11), b = p(12), nose = p(0);
  let tilt = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  if (tilt > 90) tilt -= 180;
  if (tilt < -90) tilt += 180;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const midY = (a.y + b.y) / 2;
  return { tilt, drop: (midY - nose.y) / width, width };
}

export function averageSamples(s: Sample[]): Sample {
  const avg = (k: keyof Sample) => s.reduce((t, v) => t + v[k], 0) / s.length;
  return { tilt: avg("tilt"), drop: avg("drop"), width: avg("width") };
}

export type Measures = { tilt: number; drop: number; close: number };
/** The three compared values: tilt change (deg), head drop lost (shoulder widths), width ratio. */
export function deviations(smooth: Sample, baseline: Sample): Measures {
  return { tilt: Math.abs(smooth.tilt - baseline.tilt), drop: baseline.drop - smooth.drop, close: smooth.width / baseline.width };
}

/** Pure: returns the new state and the statuses for this frame. landmarks null = nobody seen. */
export function evaluateFrame(
  state: FrameState,
  landmarks: Landmarks | null,
  baseline: Sample | null,
  config: Config,
  timestampMs: number,
  size: FrameSize,
): { state: FrameState; statuses: Statuses } {
  if (!landmarks) return { state: { ...state, since: { ...NONE } }, statuses: state.statuses };
  if (!baseline) return { state, statuses: state.statuses };

  const m = measure(landmarks, size);
  const a = config.smoothing;
  const s = state.smooth;
  const smooth: Sample = s
    ? { tilt: s.tilt + a * (m.tilt - s.tilt), drop: s.drop + a * (m.drop - s.drop), width: s.width + a * (m.width - s.width) }
    : m;

  const dev = deviations(smooth, baseline);
  const raw: Record<Signal, boolean> = {
    tilt: dev.tilt > config.tiltDeg,
    slouch: dev.drop > config.dropWidths,
    close: dev.close > config.closeRatio,
  };
  const since = { ...state.since };
  const statuses = { ...state.statuses };
  for (const k of SIGNALS) {
    if (!raw[k]) since[k] = null;
    else since[k] ??= timestampMs;
    statuses[k] = raw[k] && timestampMs - since[k]! >= config.holdMs ? "warning" : "ok";
  }
  return { state: { smooth, since, statuses }, statuses };
}

// ---------- stateful wrapper used by the app ----------
let baseline: Sample | null = null;
let calibrating: { start: number; samples: Sample[] } | null = null;
let frame: FrameState = initialFrameState();

export function startCalibration(now = performance.now()): void {
  calibrating = { start: now, samples: [] };
  baseline = null;
  frame = initialFrameState();
}
export const isCalibrating = () => calibrating !== null;
export const isCalibrated = () => baseline !== null;
export const getBaseline = () => baseline;
/** Current smoothed values vs baseline, or null before calibration / first frame. */
export const getMeasures = (): Measures | null => (baseline && frame.smooth ? deviations(frame.smooth, baseline) : null);
export const getStatus = (): Statuses => frame.statuses;

/** Feed one frame. Pass null when no person is detected. */
export function update(lm: Landmarks | null, w: number, h: number, now = performance.now()): Statuses {
  if (calibrating) {
    if (lm) {
      calibrating.samples.push(measure(lm, { w, h }));
      if (now - calibrating.start >= CONFIG.calibrateMs) {
        baseline = averageSamples(calibrating.samples);
        calibrating = null;
      }
    }
    return frame.statuses;
  }
  const r = evaluateFrame(frame, lm, baseline, CONFIG, now, { w, h });
  frame = r.state;
  return r.statuses;
}
