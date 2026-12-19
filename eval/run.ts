// Offline evaluation: replays recorded landmark clips through evaluateFrame.
// Usage: pnpm eval            (reads eval/data/*.json, writes eval/results.{json,md})
//        pnpm eval:sample     (reads eval/sample/*.json, writes eval/results.sample.{json,md})
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONFIG, evaluateFrame, initialFrameState } from "../src/rules";
import type { Config, Sample, Signal } from "../src/rules";

const SAMPLE = process.argv.includes("--sample");
const root = dirname(fileURLToPath(import.meta.url));
const dataDir = join(root, SAMPLE ? "sample" : "data");
const outBase = join(root, SAMPLE ? "results.sample" : "results");

const LABELS = ["good", "slouch", "shoulder_tilt", "too_close"] as const;
type Label = (typeof LABELS)[number];
const SIGNALS: Signal[] = ["slouch", "tilt", "close"];
const SIGNAL_OF: Record<Exclude<Label, "good">, Signal> = { slouch: "slouch", shoulder_tilt: "tilt", too_close: "close" };
const LABEL_OF: Record<Signal, Label> = { slouch: "slouch", tilt: "shoulder_tilt", close: "too_close" };
const NAME: Record<Signal, string> = { slouch: "posture", tilt: "shoulders", close: "distance" };
const CONFIG_KEY: Record<Signal, keyof Config> = { slouch: "dropWidths", tilt: "tiltDeg", close: "closeRatio" };
// sweep values (parameters to try, not data); each list includes the default
const SWEEP: Record<Signal, number[]> = {
  tilt: [2, 3, 4, 5, 6, 8, 10, 12, 15],
  slouch: [0.05, 0.08, 0.1, 0.12, 0.15, 0.2, 0.25, 0.3, 0.4],
  close: [1.05, 1.08, 1.1, 1.15, 1.2, 1.25, 1.3, 1.4],
};

type Pt = { x: number; y: number };
type RawClip = { label: string; durationMs?: number; frames: { t: number; landmarks: Record<string, Pt> }[] };
type Clip = { file: string; label: Label; baseline: Sample; size: { w: number; h: number }; durationMs: number; frames: RawClip["frames"] };

// ---------- load ----------
function load(): Clip[] {
  const files = readdirSync(dataDir).filter((f) => f.endsWith(".json")).sort();
  const clips: Clip[] = [];
  for (const file of files) {
    let d: any;
    try { d = JSON.parse(readFileSync(join(dataDir, file), "utf8")); } catch { console.warn(`skip ${file}: not valid JSON`); continue; }
    const size = d.frameSize ? { w: d.frameSize.w, h: d.frameSize.h } : null;
    if (!d.baseline || !size || !Array.isArray(d.clips)) { console.warn(`skip ${file}: needs baseline, frameSize and clips`); continue; }
    for (const c of d.clips as RawClip[]) {
      if (!(LABELS as readonly string[]).includes(c.label) || !c.frames?.length) { console.warn(`skip a clip in ${file}: bad label or no frames`); continue; }
      clips.push({ file, label: c.label as Label, baseline: d.baseline, size, frames: c.frames, durationMs: c.durationMs ?? c.frames[c.frames.length - 1].t });
    }
  }
  return clips;
}

// ---------- replay ----------
type Replay = { first: Record<Signal, number | null>; onsets: Record<Signal, number> };
function replay(c: Clip, config: Config): Replay {
  let state = initialFrameState();
  const first: Record<Signal, number | null> = { slouch: null, tilt: null, close: null };
  const onsets: Record<Signal, number> = { slouch: 0, tilt: 0, close: 0 };
  const prev: Record<Signal, string> = { slouch: "ok", tilt: "ok", close: "ok" };
  for (const f of c.frames) {
    const p = f.landmarks;
    const lm: Pt[] = [];
    lm[0] = p.nose; lm[11] = p.leftShoulder; lm[12] = p.rightShoulder; // indices used by rules.ts
    const r = evaluateFrame(state, lm, c.baseline, config, f.t, c.size);
    state = r.state;
    for (const s of SIGNALS) {
      if (r.statuses[s] === "warning") {
        if (prev[s] !== "warning") onsets[s]++;
        first[s] ??= f.t;
      }
      prev[s] = r.statuses[s];
    }
  }
  return { first, onsets };
}

// ---------- helpers ----------
const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const div = (a: number, b: number) => (b === 0 ? null : a / b);
const pct = (v: number | null) => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);
const num = (v: number | null, d = 2) => (v === null ? "n/a" : v.toFixed(d));
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");

function predict(r: Replay): Label {
  const hit = SIGNALS.filter((s) => r.first[s] !== null).sort((a, b) => r.first[a]! - r.first[b]!);
  return hit.length ? LABEL_OF[hit[0]] : "good";
}

// ---------- main ----------
const clips = load();
if (!clips.length) {
  console.log(`No clips found in ${dataDir}.

To create data:
  1. pnpm dev, start the camera, click Calibrate.
  2. Open the "Test data" tab, pick a label, click "Record 10 seconds" (several clips per label).
  3. Click "Download JSON" and put the file(s) into eval/data/.
  4. Run: pnpm eval
(To only test the script itself: pnpm eval:sample)`);
  process.exit(1);
}

const results = clips.map((c) => ({ clip: c, ...replay(c, DEFAULT_CONFIG) }));
const goodMinutes = clips.filter((c) => c.label === "good").reduce((t, c) => t + c.durationMs, 0) / 60000;

const counts = Object.fromEntries(LABELS.map((l) => [l, clips.filter((c) => c.label === l).length])) as Record<Label, number>;
const confusion = Object.fromEntries(LABELS.map((e) => [e, Object.fromEntries(LABELS.map((p) => [p, 0]))])) as Record<Label, Record<Label, number>>;
const perClip = results.map((r) => {
  const predicted = predict(r);
  confusion[r.clip.label][predicted]++;
  return { file: r.clip.file, label: r.clip.label, predicted, durationS: r.clip.durationMs / 1000, firstWarningS: Object.fromEntries(SIGNALS.map((s) => [NAME[s], r.first[s] === null ? null : r.first[s]! / 1000])) };
});
const accuracy = div(perClip.filter((c) => c.label === c.predicted).length, perClip.length);

const perSignal = SIGNALS.map((s) => {
  let tp = 0, fp = 0, fn = 0;
  for (const r of results) {
    const actual = r.clip.label === LABEL_OF[s], pred = r.first[s] !== null;
    if (actual && pred) tp++; else if (!actual && pred) fp++; else if (actual && !pred) fn++;
  }
  const precision = div(tp, tp + fp), recall = div(tp, tp + fn);
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : null;
  return { signal: NAME[s], tp, fp, fn, precision, recall, f1 };
});

const goodRes = results.filter((r) => r.clip.label === "good");
const falseAlarm = {
  goodMinutes,
  overallPerMinute: div(goodRes.reduce((t, r) => t + SIGNALS.reduce((u, s) => u + r.onsets[s], 0), 0), goodMinutes),
  perSignalPerMinute: Object.fromEntries(SIGNALS.map((s) => [NAME[s], div(goodRes.reduce((t, r) => t + r.onsets[s], 0), goodMinutes)])),
};

const delays = (l: Exclude<Label, "good">) =>
  results.filter((r) => r.clip.label === l && r.first[SIGNAL_OF[l]] !== null).map((r) => r.first[SIGNAL_OF[l]]! / 1000);
const delay = {
  overallMedianS: median(LABELS.filter((l) => l !== "good").flatMap((l) => delays(l as Exclude<Label, "good">))),
  perLabelMedianS: Object.fromEntries((["slouch", "shoulder_tilt", "too_close"] as const).map((l) => [l, median(delays(l))])),
};

const sweep = Object.fromEntries(
  SIGNALS.map((s) => {
    const rows = SWEEP[s].map((v) => {
      const cfg = { ...DEFAULT_CONFIG, [CONFIG_KEY[s]]: v };
      const rs = clips.map((c) => ({ c, r: replay(c, cfg) }));
      const pos = rs.filter((x) => x.c.label === LABEL_OF[s]);
      const recall = div(pos.filter((x) => x.r.first[s] !== null).length, pos.length);
      const fa = div(rs.filter((x) => x.c.label === "good").reduce((t, x) => t + x.r.onsets[s], 0), goodMinutes);
      return { threshold: v, isDefault: v === DEFAULT_CONFIG[CONFIG_KEY[s]], recall, falseAlarmPerMinute: fa };
    });
    return [NAME[s], { parameter: CONFIG_KEY[s], rows }];
  }),
);

const out = {
  sample: SAMPLE,
  generatedAt: new Date().toISOString(),
  files: [...new Set(clips.map((c) => c.file))],
  config: DEFAULT_CONFIG,
  clipCounts: { ...counts, total: clips.length },
  accuracy, perSignal, falseAlarm, detectionDelay: delay, confusion, sweep, clips: perClip,
};
writeFileSync(`${outBase}.json`, JSON.stringify(out, null, 2) + "\n");

// ---------- markdown ----------
const md: string[] = [];
md.push(SAMPLE ? "# Sitwell evaluation: SAMPLE RUN (fake data, not real results)" : "# Sitwell evaluation results", "");
md.push(`Generated: ${out.generatedAt}. Files: ${out.files.join(", ")}. Default config, replayed offline through \`evaluateFrame\`.`, "");
md.push("## Clips", "", table(["Label", "Clips"], [...LABELS.map((l) => [l, String(counts[l])]), ["**total**", `**${clips.length}**`]]), "");
md.push(`## Overall clip accuracy\n\n${pct(accuracy)} (predicted label = signal that warned first, or \`good\` if none).`, "");
md.push("## Per signal", "", table(["Signal", "TP", "FP", "FN", "Precision", "Recall", "F1"],
  perSignal.map((p) => [p.signal, p.tp, p.fp, p.fn, pct(p.precision), pct(p.recall), pct(p.f1)].map(String))), "");
md.push("## False alarms on good clips", "", `Good posture recorded: ${num(goodMinutes, 2)} min. Warnings per minute: overall ${num(falseAlarm.overallPerMinute)}; ` +
  SIGNALS.map((s) => `${NAME[s]} ${num(falseAlarm.perSignalPerMinute[NAME[s]] as number | null)}`).join(", ") + ".", "");
md.push("## Detection delay", "", `Median seconds from clip start to first warning (includes the ${DEFAULT_CONFIG.holdMs / 1000} s hold): overall ${num(delay.overallMedianS)}; ` +
  (["slouch", "shoulder_tilt", "too_close"] as const).map((l) => `${l} ${num(delay.perLabelMedianS[l] as number | null)}`).join(", ") + ".", "");
md.push("## Confusion matrix", "", "Rows = expected, columns = predicted.", "",
  table(["expected \\ predicted", ...LABELS], LABELS.map((e) => [e, ...LABELS.map((p) => String(confusion[e][p]))])), "");
md.push("## Threshold sweep", "", "Only one threshold changes at a time; recall is over clips of that signal's label, false alarms are warnings per minute of good posture.", "");
for (const s of SIGNALS) {
  const sw = sweep[NAME[s]] as { parameter: string; rows: { threshold: number; isDefault: boolean; recall: number | null; falseAlarmPerMinute: number | null }[] };
  md.push(`### ${NAME[s]} (\`${sw.parameter}\`)`, "", table(["Threshold", "Recall", "False alarms / min"],
    sw.rows.map((r) => [`${r.threshold}${r.isDefault ? " (default)" : ""}`, pct(r.recall), num(r.falseAlarmPerMinute)])), "");
}
writeFileSync(`${outBase}.md`, md.join("\n") + "\n");

console.log(`${SAMPLE ? "[SAMPLE, fake data] " : ""}${clips.length} clips from ${out.files.length} file(s)`);
console.log(`accuracy ${pct(accuracy)} | false alarms/min (good) ${num(falseAlarm.overallPerMinute)} | median delay ${num(delay.overallMedianS)} s`);
for (const p of perSignal) console.log(`  ${p.signal.padEnd(9)} precision ${pct(p.precision)} recall ${pct(p.recall)} F1 ${pct(p.f1)}`);
console.log(`wrote ${outBase}.json and ${outBase}.md`);
