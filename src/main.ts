import "./style.css";
import { startCamera, stopCamera, isRunning, CameraError } from "./camera";
import { loadPose, detect, onFrame, getLastDetectMs } from "./pose";
import { initRecorder, recorderRefresh, recorderTick, cancelRecording } from "./recorder";
import { initBenchmark, benchFrame, cancelBenchmark } from "./benchmark";
import { draw, makeFpsMeter, render, initSettings, initTabs, unlockAudio, maybeAlert, addTime, problems, renderMeasures } from "./ui";
import { initResults, initDemo } from "./results";
import type { Mode } from "./ui";
import { startCalibration, isCalibrating, isCalibrated, update, getStatus, getMeasures } from "./rules";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video = $<HTMLVideoElement>("video");
const canvas = $<HTMLCanvasElement>("overlay");
const btn = $<HTMLButtonElement>("toggle");
const calBtn = $<HTMLButtonElement>("calibrate");
const pauseBtn = $<HTMLButtonElement>("pause");
const benchBtn = $<HTMLButtonElement>("bench");
const msg = $<HTMLParagraphElement>("message");
const fps = makeFpsMeter($("fps"));

let paused = false;
let loopId = 0;

initBenchmark(benchBtn, $<HTMLButtonElement>("bench-copy"), $("bench-panel"), $("bench-table"));
initRecorder({ rec: $("rec-start"), dl: $("rec-download"), select: $("rec-label"), list: $("rec-list"), hint: $("rec-hint") });
initTabs();
initSettings((m) => (msg.textContent = m));
render("idle", getStatus());
renderMeasures(null);
void initResults($("results-root"));
void initDemo($("demo"));

function setRunningUi(on: boolean) {
  document.querySelector(".stage")!.classList.toggle("on", on);
  calBtn.disabled = !on;
  pauseBtn.disabled = !on;
  if (!on) { cancelBenchmark(); cancelRecording(); }
  recorderRefresh(false);
  benchBtn.disabled = !on;
  btn.textContent = on ? "Stop camera" : "Start camera";
  if (!on) { paused = false; pauseBtn.textContent = "Pause"; }
}

btn.addEventListener("click", async () => {
  msg.textContent = "";
  unlockAudio();
  if (isRunning()) {
    loopId++;
    stopCamera(video);
    draw(canvas, video, null);
    fps.reset();
    setRunningUi(false);
    render("idle", getStatus());
    renderMeasures(null);
    return;
  }
  btn.disabled = true;
  try {
    await startCamera(video);
    msg.textContent = "Loading pose model…";
    await loadPose();
    msg.textContent = "";
    setRunningUi(true);
    fps.reset();
    const id = ++loopId;
    let prev = performance.now();
    onFrame(video, () => {
      if (id !== loopId || !isRunning()) return false;
      const now = performance.now();
      const dt = Math.min((now - prev) / 1000, 1);
      prev = now;
      fps.tick();
      if (paused) {
        draw(canvas, video, null);
        render("paused", getStatus());
        renderMeasures(null);
        return true;
      }
      const lm = detect(video, now);
      benchFrame(now, getLastDetectMs());
      draw(canvas, video, lm);
      const st = update(lm, video.videoWidth, video.videoHeight, now);
      const mode: Mode = isCalibrating() ? "calibrating" : !isCalibrated() ? "needcal" : !lm ? "nobody" : "live";
      render(mode, st);
      renderMeasures(mode === "live" ? getMeasures() : null);
      recorderTick(lm, now, video.videoWidth, video.videoHeight);
      recorderRefresh(false);
      if (mode === "live") {
        addTime(dt, problems(st).length > 0, now);
        maybeAlert(st, now);
      }
      return true;
    });
  } catch (e) {
    if (isRunning()) stopCamera(video);
    setRunningUi(false);
    msg.textContent = e instanceof CameraError ? e.message : "Could not load pose detection.";
  } finally {
    btn.disabled = false;
  }
});

calBtn.addEventListener("click", () => startCalibration());

pauseBtn.addEventListener("click", () => {
  paused = !paused;
  pauseBtn.textContent = paused ? "Resume" : "Pause";
  calBtn.disabled = paused;
  if (paused) { cancelBenchmark(); cancelRecording(); }
  recorderRefresh(paused);
  if (!paused) update(null, 0, 0); // reset hold timers after a pause
});
