import { getDelegate } from "./pose";

const DURATION_MS = 20_000;
const LABEL = "Benchmark (20 s)";

type Run = { start: number; counts: number[]; frames: number; detMs: number };
type Result = { avgFps: number; minFps: number; avgDetMs: number; frames: number; seconds: number; delegate: string };

let run: Run | null = null;
let result: Result | null = null;
let btn: HTMLButtonElement;
let panel: HTMLElement;
let table: HTMLElement;

const fmt = (n: number, d: number) => (Number.isFinite(n) ? n.toFixed(d) : "n/a");

function rows(r: Result): [string, string][] {
  return [
    ["Average FPS", fmt(r.avgFps, 1)],
    ["Minimum FPS (worst 1 s window)", fmt(r.minFps, 0)],
    ["Average detection time per frame", `${fmt(r.avgDetMs, 1)} ms`],
    ["Delegate", r.delegate],
    ["Frames measured", `${r.frames} in ${fmt(r.seconds, 1)} s`],
  ];
}

function show(r: Result) {
  table.replaceChildren(
    ...rows(r).map(([k, v]) => {
      const tr = document.createElement("tr");
      const a = document.createElement("td");
      const b = document.createElement("td");
      a.textContent = k;
      b.textContent = v;
      tr.append(a, b);
      return tr;
    }),
  );
  panel.hidden = false;
}

const esc = (s: string) => s.replace(/\|/g, "\\|");

function markdown(r: Result): string {
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string; version: string }[] } }).userAgentData?.brands;
  const browser = brands?.length ? brands.map((b) => `${b.brand} ${b.version}`).join(", ") : "not reported (see user agent)";
  const lines = [
    "## Posture Checker benchmark",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    ...rows(r).map(([k, v]) => `| ${esc(k)} | ${esc(v)} |`),
    "",
    `- Browser: ${browser}`,
    `- User agent: \`${navigator.userAgent.replace(/`/g, "")}\``,
    `- Date: ${new Date().toISOString()}`,
  ];
  return lines.join("\n") + "\n";
}

export function initBenchmark(startBtn: HTMLButtonElement, copyBtn: HTMLButtonElement, panelEl: HTMLElement, tableEl: HTMLElement): void {
  btn = startBtn;
  panel = panelEl;
  table = tableEl;
  btn.addEventListener("click", () => {
    result = null;
    panel.hidden = true;
    run = { start: performance.now(), counts: [], frames: 0, detMs: 0 };
    btn.disabled = true;
  });
  copyBtn.addEventListener("click", async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(markdown(result));
      copyBtn.textContent = "Copied";
    } catch {
      copyBtn.textContent = "Copy failed";
    }
    setTimeout(() => (copyBtn.textContent = "Copy results"), 1500);
  });
}

export function cancelBenchmark(): void {
  if (!run) return;
  run = null;
  btn.textContent = LABEL;
  btn.disabled = false;
}

/** Call once per processed frame with the landmark call's duration in ms. */
export function benchFrame(now: number, detectMs: number): void {
  if (!run) return;
  const elapsed = now - run.start;
  if (elapsed < DURATION_MS) {
    const i = Math.floor(elapsed / 1000);
    run.counts[i] = (run.counts[i] ?? 0) + 1;
    run.frames++;
    run.detMs += detectMs;
    btn.textContent = `Benchmarking… ${Math.ceil((DURATION_MS - elapsed) / 1000)} s`;
    return;
  }
  const full = Array.from({ length: DURATION_MS / 1000 }, (_, i) => run!.counts[i] ?? 0);
  result = {
    avgFps: run.frames / (DURATION_MS / 1000),
    minFps: Math.min(...full),
    avgDetMs: run.frames ? run.detMs / run.frames : NaN,
    frames: run.frames,
    seconds: DURATION_MS / 1000,
    delegate: getDelegate() ?? "unknown",
  };
  run = null;
  btn.textContent = LABEL;
  btn.disabled = false;
  show(result);
}
