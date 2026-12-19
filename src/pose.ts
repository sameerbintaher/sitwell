import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";

export type Landmarks = NormalizedLandmark[];

let landmarker: PoseLandmarker | null = null;
let delegateUsed: "GPU" | "CPU" | null = null;
let lastMs = 0;

export const getDelegate = () => delegateUsed;
/** Milliseconds the last landmark call took. */
export const getLastDetectMs = () => lastMs;

export async function loadPose(): Promise<void> {
  if (landmarker) return;
  const fileset = await FilesetResolver.forVisionTasks("/wasm");
  const make = (delegate: "GPU" | "CPU") =>
    PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task", delegate },
      runningMode: "VIDEO",
      numPoses: 1,
    });
  try {
    landmarker = await make("GPU");
    delegateUsed = "GPU";
  } catch {
    landmarker = await make("CPU");
    delegateUsed = "CPU";
  }
}

/** Landmarks for the current video frame, or null if no person / not ready. */
export function detect(video: HTMLVideoElement, timeMs: number): Landmarks | null {
  if (!landmarker || video.readyState < 2) return null;
  const t0 = performance.now();
  const res = landmarker.detectForVideo(video, timeMs);
  lastMs = performance.now() - t0;
  return res.landmarks[0] ?? null;
}

/** Calls cb once per new video frame until it returns false. */
export function onFrame(video: HTMLVideoElement, cb: () => boolean): void {
  const step = () => {
    if (!cb()) return;
    if ("requestVideoFrameCallback" in video) video.requestVideoFrameCallback(step);
    else requestAnimationFrame(step);
  };
  step();
}
