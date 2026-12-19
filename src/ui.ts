import type { Landmarks } from "./pose";
import { CONFIG } from "./rules";
import type { Measures, Signal, Statuses } from "./rules";

// ---------- overlay drawing ----------
const POINTS = [0, 2, 5, 7, 8, 11, 12]; // nose, eyes, ears, shoulders

export function draw(canvas: HTMLCanvasElement, video: HTMLVideoElement, lm: Landmarks | null): void {
  if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth;
  if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!lm) return;
  const x = (i: number) => lm[i].x * canvas.width;
  const y = (i: number) => lm[i].y * canvas.height;
  ctx.strokeStyle = "#4ade80";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x(11), y(11));
  ctx.lineTo(x(12), y(12));
  ctx.stroke();
  ctx.fillStyle = "#facc15";
  for (const i of POINTS) {
    ctx.beginPath();
    ctx.arc(x(i), y(i), 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Average FPS over the last 30 frame intervals; text refreshed 4x/second. */
export function makeFpsMeter(el: HTMLElement) {
  const times: number[] = [];
  let shown = 0;
  return {
    tick() {
      const now = performance.now();
      times.push(now);
      if (times.length > 31) times.shift();
      if (times.length > 1 && now - shown > 250) {
        shown = now;
        el.textContent = `${(1000 / ((now - times[0]) / (times.length - 1))).toFixed(1)} FPS`;
      }
    },
    reset() {
      times.length = 0;
      el.textContent = "";
    },
  };
}

// ---------- DOM helpers (write only on change, so nothing flickers) ----------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function setText(el: HTMLElement, v: string) { if (el.textContent !== v) el.textContent = v; }
function setState(el: HTMLElement, v: string) { if (el.dataset.state !== v) el.dataset.state = v; }

// ---------- status cards + overall message ----------
export type Mode = "idle" | "needcal" | "calibrating" | "paused" | "nobody" | "live";
const FIX: Record<Signal, string> = {
  slouch: "Lift your head and sit tall",
  tilt: "Level your shoulders",
  close: "Move back from the screen",
};
const SIGNALS: Signal[] = ["slouch", "tilt", "close"];
const MODE_TEXT: Record<Exclude<Mode, "live">, string> = {
  idle: "Start the camera to begin",
  needcal: "Sit comfortably, then calibrate",
  calibrating: "Calibrating… sit still",
  paused: "Paused",
  nobody: "I can't see your shoulders",
};

export const problems = (st: Statuses) => SIGNALS.filter((s) => st[s] === "warning");

export function render(mode: Mode, st: Statuses): void {
  const live = mode === "live";
  for (const s of SIGNALS) {
    const card = $("card-" + s);
    const bad = live && st[s] === "warning";
    setState(card, !live ? "idle" : bad ? "warn" : "ok");
    setText(card.querySelector(".val") as HTMLElement, !live ? "–" : bad ? "Check" : "OK");
  }
  const bad = live ? problems(st) : [];
  setState($("overall"), !live ? "idle" : bad.length ? "warn" : "ok");
  setText($("overall"), !live ? MODE_TEXT[mode as Exclude<Mode, "live">] : bad.length ? bad.map((s) => FIX[s]).join(" · ") : "Looking good");
}

// ---------- live values next to limits ----------
let lastMeasures: Measures | null = null;
export function renderMeasures(m: Measures | null): void {
  lastMeasures = m;
  const c = CONFIG;
  setText($("meas-slouch"), `${m ? `head drop ${m.drop.toFixed(2)} / ` : ""}limit ${c.dropWidths.toFixed(2)}`);
  setText($("meas-tilt"), `${m ? `tilt ${m.tilt.toFixed(1)}° / ` : ""}limit ${c.tiltDeg}°`);
  setText($("meas-close"), `${m ? `closeness ${m.close.toFixed(2)}x / ` : ""}limit ${c.closeRatio.toFixed(2)}x`);
}

// ---------- settings (localStorage) ----------
const KEY = "posture-settings";
const prefs = { sound: true, notify: false };

export function initSettings(say: (m: string) => void): void {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const k of ["tiltDeg", "dropWidths", "closeRatio"] as const)
      if (typeof saved[k] === "number") CONFIG[k] = saved[k];
    if (typeof saved.sound === "boolean") prefs.sound = saved.sound;
    // notifications only stay on if permission was already granted
    prefs.notify = !!saved.notify && "Notification" in window && Notification.permission === "granted";
  } catch { /* ignore bad saved data */ }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ tiltDeg: CONFIG.tiltDeg, dropWidths: CONFIG.dropWidths, closeRatio: CONFIG.closeRatio, ...prefs }));
    } catch { /* storage unavailable */ }
  };
  const slider = (id: string, out: string, key: "tiltDeg" | "dropWidths" | "closeRatio", digits: number) => {
    const input = $<HTMLInputElement>(id);
    input.value = String(CONFIG[key]);
    setText($(out), CONFIG[key].toFixed(digits));
    input.addEventListener("input", () => {
      CONFIG[key] = Number(input.value);
      renderMeasures(lastMeasures);
      setText($(out), CONFIG[key].toFixed(digits));
      save();
    });
  };
  slider("s-tilt", "o-tilt", "tiltDeg", 0);
  slider("s-drop", "o-drop", "dropWidths", 2);
  slider("s-close", "o-close", "closeRatio", 2);

  const sound = $<HTMLInputElement>("t-sound");
  sound.checked = prefs.sound;
  sound.addEventListener("change", () => {
    prefs.sound = sound.checked;
    if (prefs.sound) { unlockAudio(); beep(); }
    save();
  });

  const notify = $<HTMLInputElement>("t-notify");
  notify.checked = prefs.notify;
  notify.addEventListener("change", async () => {
    if (!notify.checked) { prefs.notify = false; save(); return; }
    if (!("Notification" in window)) { notify.checked = false; say("Notifications are not supported in this browser."); return; }
    const perm = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    prefs.notify = perm === "granted";
    notify.checked = prefs.notify;
    if (!prefs.notify) say("Notification permission was not granted.");
    save();
  });
}

// ---------- alerts: soft beep + notification, max once per minute ----------
let audio: AudioContext | null = null;
export function unlockAudio(): void {
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
}
function beep(): void {
  if (!audio) return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
  osc.frequency.value = 660;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.08, t + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.45);
}

let lastAlert = -Infinity;
export function maybeAlert(st: Statuses, now: number): void {
  const bad = problems(st);
  if (!bad.length || now - lastAlert < 60_000) return;
  lastAlert = now;
  if (prefs.sound) beep();
  if (prefs.notify && Notification.permission === "granted")
    new Notification("Sitwell", { body: bad.map((s) => FIX[s]).join(" · "), silent: true });
}

// ---------- session summary (memory only) ----------
let goodSec = 0, warnSec = 0, summaryShown = 0, tlDrawn = 0;
const secs: ("ok" | "warn")[] = []; // one entry per second of live checking
export function addTime(dtSec: number, warning: boolean, now: number): void {
  if (warning) warnSec += dtSec; else goodSec += dtSec;
  const i = Math.floor(goodSec + warnSec);
  const next = warning || secs[i] === "warn" ? "warn" : "ok";
  const changed = secs[i] !== next;
  secs[i] = next;
  if (changed || now - tlDrawn > 500) { tlDrawn = now; drawTimeline(); }
  if (now - summaryShown < 1000) return;
  summaryShown = now;
  setText($("sum-good"), `${(goodSec / 60).toFixed(1)} min`);
  setText($("sum-warn"), `${(warnSec / 60).toFixed(1)} min`);
  const pct = `${((goodSec / (goodSec + warnSec)) * 100).toFixed(0)}%`;
  if ($("sum-bar").style.width !== pct) $("sum-bar").style.width = pct;
}

/** The strip starts at 5 minutes wide and doubles its scale when full. */
function drawTimeline(): void {
  const canvas = $<HTMLCanvasElement>("timeline");
  const ctx = canvas.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const n = secs.length;
  let cap = 300;
  while (cap < n) cap *= 2;
  const w = canvas.width / cap;
  ctx.fillStyle = css.getPropertyValue("--idle-bg");
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = css.getPropertyValue(secs[i] === "warn" ? "--warn-dot" : "--ok-dot");
    ctx.fillRect(i * w, 0, Math.ceil(w), canvas.height);
  }
  const left = `${Math.max((n / cap) * 100, 8)}%`;
  if ($("tl-now").style.left !== left) $("tl-now").style.left = left;
}

// ---------- tabs ----------
export function initTabs(): void {
  const tabs = document.querySelectorAll<HTMLButtonElement>(".tabs [data-tab]");
  tabs.forEach((t) =>
    t.addEventListener("click", () => {
      tabs.forEach((o) => o.setAttribute("aria-selected", String(o === t)));
      document.querySelectorAll<HTMLElement>("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    }),
  );
}
