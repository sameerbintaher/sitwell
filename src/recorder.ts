import { CONFIG, getBaseline } from "./rules";
import type { Landmarks, Sample } from "./rules";
import { isRunning } from "./camera";

const CLIP_MS = 10_000;
const LABELS = ["good", "slouch", "shoulder_tilt", "too_close"] as const;
// nose, eyes, ears, shoulders (MediaPipe pose indices)
const POINTS = { nose: 0, leftEye: 2, rightEye: 5, leftEar: 7, rightEar: 8, leftShoulder: 11, rightShoulder: 12 } as const;

type Pt = { x: number; y: number; visibility: number | null };
type Frame = { t: number; landmarks: Record<keyof typeof POINTS, Pt> };
type Clip = { label: string; durationMs: number; frames: Frame[] };
type Lm = { x: number; y: number; visibility?: number };

const clips: Clip[] = [];
let clipBaseline: Sample | null = null; // baseline the stored clips belong to
let frameSize: { w: number; h: number } | null = null;
let rec: { label: string; start: number; frames: Frame[] } | null = null;

let recBtn: HTMLButtonElement, dlBtn: HTMLButtonElement, select: HTMLSelectElement, list: HTMLElement, hint: HTMLElement;

function setBtn(b: HTMLButtonElement, text: string, disabled: boolean) {
  if (b.textContent !== text) b.textContent = text;
  if (b.disabled !== disabled) b.disabled = disabled;
}
function setHint(t: string) { if (hint.textContent !== t) hint.textContent = t; }

/** Cheap; safe to call every frame. */
export function recorderRefresh(paused: boolean): void {
  const base = getBaseline();
  const stale = clips.length > 0 && base !== clipBaseline;
  const ready = isRunning() && !paused && base !== null && !stale;
  select.disabled = rec !== null;
  if (!rec) setBtn(recBtn, "Record 10 seconds", !ready);
  setBtn(dlBtn, "Download JSON", clips.length === 0);
  setHint(
    rec ? "Recording… hold the posture."
      : stale ? "You recalibrated. Download or delete your clips to record against the new baseline."
      : !isRunning() ? "Start the camera first."
      : base === null ? "Calibrate first (button under the video)."
      : "",
  );
}

export function cancelRecording(): void {
  rec = null;
}

/** Call once per processed frame, after calibration. */
export function recorderTick(lm: Landmarks | null, now: number, w: number, h: number): void {
  if (!rec) return;
  const t = now - rec.start;
  if (t >= CLIP_MS) {
    if (rec.frames.length) {
      clipBaseline ??= getBaseline();
      clips.push({ label: rec.label, durationMs: rec.frames[rec.frames.length - 1].t, frames: rec.frames });
    }
    rec = null;
    renderList();
    return;
  }
  setBtn(recBtn, `Recording… ${Math.ceil((CLIP_MS - t) / 1000)} s`, true);
  if (!lm) return;
  frameSize = { w, h };
  const landmarks = {} as Frame["landmarks"];
  for (const [name, i] of Object.entries(POINTS) as [keyof typeof POINTS, number][]) {
    const p = lm[i] as Lm;
    landmarks[name] = { x: p.x, y: p.y, visibility: p.visibility ?? null };
  }
  rec.frames.push({ t: Math.round(t), landmarks });
}

function renderList() {
  list.replaceChildren(
    ...clips.map((c, i) => {
      const li = document.createElement("li");
      const txt = document.createElement("span");
      txt.textContent = `${c.label} · ${(c.durationMs / 1000).toFixed(1)} s · ${c.frames.length} frames`;
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Delete";
      del.setAttribute("aria-label", `Delete clip ${i + 1}, ${c.label}`);
      del.addEventListener("click", () => {
        clips.splice(i, 1);
        if (!clips.length) clipBaseline = null;
        renderList();
      });
      li.append(txt, del);
      return li;
    }),
  );
  recorderRefresh(false);
}

export function initRecorder(els: { rec: HTMLButtonElement; dl: HTMLButtonElement; select: HTMLSelectElement; list: HTMLElement; hint: HTMLElement }): void {
  ({ rec: recBtn, dl: dlBtn, select, list, hint } = els);
  select.replaceChildren(...LABELS.map((l) => new Option(l, l)));
  recBtn.addEventListener("click", () => {
    rec = { label: select.value, start: performance.now(), frames: [] };
  });
  dlBtn.addEventListener("click", () => {
    const data = {
      createdAt: new Date().toISOString(),
      userAgent: navigator.userAgent,
      baseline: clipBaseline,
      frameSize,
      config: { ...CONFIG },
      clips: clips.map((c) => ({ label: c.label, durationMs: c.durationMs, frames: c.frames })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `sitwell-test-data-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });
  renderList();
}
