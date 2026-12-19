// Results tab: renders public/results.json (copied from eval/results.json at build time).
const pct = (v: number | null | undefined) => (v == null ? "n/a" : `${(v * 100).toFixed(1)}%`);
const num = (v: number | null | undefined, d = 2) => (v == null ? "n/a" : v.toFixed(d));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  return e;
}
function table(head: string[], rows: string[][]): HTMLTableElement {
  const t = el("table");
  t.className = "tbl";
  const tr = el("tr");
  head.forEach((h) => tr.append(el("th", h)));
  t.append(tr);
  rows.forEach((r) => {
    const row = el("tr");
    r.forEach((c) => row.append(el("td", c)));
    t.append(row);
  });
  return t;
}
function stat(k: string, v: string): HTMLElement {
  const d = el("div");
  d.append(Object.assign(el("span", k), { className: "k" }), Object.assign(el("span", v), { className: "v" }));
  return d;
}

export async function initResults(root: HTMLElement): Promise<void> {
  let d: any;
  try {
    const r = await fetch("/results.json", { cache: "no-store" });
    if (!r.ok) throw new Error("missing");
    d = await r.json();
    if (!d?.clipCounts || !d.confusion || !d.sweep) throw new Error("bad shape");
  } catch {
    return; // no results file: the Results tab stays hidden
  }
  document.querySelector<HTMLElement>('[data-tab="results"]')!.hidden = false;
  const labels = ["good", "slouch", "shoulder_tilt", "too_close"];
  const nodes: Node[] = [];

  const note = el("p", `Measured on ${d.clipCounts.total} clips recorded by one person with one camera. These results will not generalise to everyone.`);
  note.className = "note";
  note.style.marginTop = "0";
  nodes.push(note);

  const stats = el("div");
  stats.className = "stats";
  stats.append(
    stat("Clips", String(d.clipCounts.total)),
    stat("Clip accuracy", pct(d.accuracy)),
    stat("False alarms / min (good)", num(d.falseAlarm?.overallPerMinute)),
    stat("Median detection delay", d.detectionDelay?.overallMedianS == null ? "n/a" : `${num(d.detectionDelay.overallMedianS, 1)} s`),
  );
  nodes.push(stats);

  nodes.push(el("h3", "Per signal"), table(["Signal", "Precision", "Recall", "F1"],
    (d.perSignal ?? []).map((p: any) => [p.signal, pct(p.precision), pct(p.recall), pct(p.f1)])));

  nodes.push(el("h3", "Confusion matrix (rows expected, columns predicted)"), table(["", ...labels],
    labels.map((e) => [e, ...labels.map((p) => String(d.confusion[e]?.[p] ?? 0))])));

  nodes.push(el("h3", "Threshold sweep"));
  for (const [name, sw] of Object.entries<any>(d.sweep)) {
    nodes.push(el("h3", `${name} (${sw.parameter})`), table(["Threshold", "Recall", "False alarms / min"],
      sw.rows.map((r: any) => [`${r.threshold}${r.isDefault ? " (default)" : ""}`, pct(r.recall), num(r.falseAlarmPerMinute)])));
  }
  nodes.push(Object.assign(el("p", `Generated ${d.generatedAt}.`), { className: "note" }));
  root.replaceChildren(...nodes);
}

/** Shows the demo video in the About tab only if public/demo.mp4 exists. */
export async function initDemo(root: HTMLElement): Promise<void> {
  try {
    const r = await fetch("/demo.mp4", { method: "HEAD", cache: "no-store" });
    if (!r.ok || !(r.headers.get("content-type") ?? "").startsWith("video/")) return;
  } catch {
    return;
  }
  const v = document.createElement("video");
  v.controls = true;
  v.preload = "metadata";
  v.src = "/demo.mp4";
  v.setAttribute("aria-label", "Sitwell demo video");
  root.append(v);
  root.hidden = false;
}
