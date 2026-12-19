# Sitwell

Sitwell is a private, in-browser posture coach. It uses a normal front-facing webcam to flag slouching, uneven shoulders and sitting too close, compared with your own calibrated baseline. Video is processed on your device and never uploaded. It is a portfolio project that measures itself: it records labelled landmark clips, replays them offline and reports how well its simple rules work.

- **Live demo:** https://sitwell-983.netlify.app

## The problem

A front-facing webcam cannot see the spine, so it cannot measure spine angle. It sees only the face and shoulders from the front. What it can measure is how far the head drops toward the shoulders, how level the shoulders are, and how wide they look (wider means closer). Sitwell uses those three signals as proxies, and says so.

## How it works

```mermaid
flowchart LR
  A[Webcam] --> B[Pose model<br/>MediaPipe, in browser]
  B --> C[Calibration<br/>your baseline]
  C --> D[Rules<br/>evaluateFrame]
  D --> E[Alerts<br/>cards, beep, notification]
```

- MediaPipe Pose Landmarker (lite) runs in the browser: GPU when available, otherwise CPU. Model and wasm files are served from this site.
- Calibration averages 2 seconds of landmarks while you sit comfortably.
- `evaluateFrame` in `src/rules.ts` is pure logic. It compares shoulder angle, nose-to-shoulder distance (in shoulder widths) and shoulder width with the baseline.
- Values are smoothed, and a condition must hold for 3 seconds before it becomes a warning.
- Alerts are the status cards, an optional soft beep and an optional notification, at most once per minute.

## Design decisions and trade-offs

- **Your own baseline.** There is no universal "good" posture in an image, because camera height and angle change everything. Comparing with your own calibration avoids guessing. The cost: moving the camera or chair means recalibrating.
- **Smoothing.** Landmarks jitter frame to frame. An exponential moving average steadies the values, with a little added lag.
- **3-second hold.** Brief movements such as reaching for a mug should not nag. The cost is that the fastest possible detection delay is the hold time.
- **Landmark-only recordings.** The Test data tab saves numbers (nose, eyes, ears, shoulders), never video or images. Clips are small, easy to share and safe to commit. The cost: they can't be re-run through a different pose model.
- **Everything in the browser.** Video never leaves the device, and the site is static with no backend. The cost: speed depends on the visitor's device, so the app has a built-in benchmark.

## How it was tested

- The rules were tuned by hand and checked manually in front of a webcam on an M5 MacBook Air.
- The app has a built-in **Benchmark** tab that measures frames per second and per-frame time on your own device.
- The repo includes a labelled-clip recorder (the **Test data** tab) and an offline evaluation script (`pnpm eval`), so anyone can measure the rules on their own data.

## Limitations and next steps

- Tuned and checked by one person with one camera in indoor light, so it may not generalise to everyone.
- A front camera cannot see spine angle; it only sees head and shoulder position.
- Not medical advice, and not a diagnosis. "Too close" is a relative change in shoulder width, not a distance.
- Works best with your head and shoulders in view and good light.

Next:
1. Record a second subject to test whether the thresholds hold up.
2. Add a side-view mode, where spine and neck angle become visible.
3. Train a learned classifier on the recorded clips instead of hand-set thresholds, and compare it with the rules.

## Run it

```bash
pnpm install
pnpm dev      # open the printed URL
pnpm build    # static site in dist/ (Netlify config in netlify.toml)
```

Click **Start camera**, sit comfortably, click **Calibrate**.

## Record test data and run the evaluation

1. Start the camera and calibrate.
2. Open the **Test data** tab, pick a label (good, slouch, shoulder_tilt, too_close) and click **Record 10 seconds**. Record several clips per label.
3. Click **Download JSON** and put the file in `eval/data/`.
4. `pnpm eval` writes `eval/results.json` and `eval/results.md`. If `eval/results.json` exists, a **Results** tab appears in the app after the next `pnpm dev` or `pnpm build`.

`pnpm eval:sample` tests the script on fake data in `eval/sample/`. Its output goes to `eval/results.sample.*` and is never real.

## Privacy

Video frames are processed only in your browser. They are never uploaded, stored or logged. Only your settings are saved, locally in `localStorage`. The session summary and recorded clips stay in memory until you download them.

## Author and license

Built by Md Obaidullah Bin Taher: [Portfolio](https://sameerbintaher.netlify.app) · [GitHub](https://github.com/sameerbintaher) · [LinkedIn](https://linkedin.com/in/sameerbintaher) · [Source](https://github.com/sameerbintaher/sitwell).

© 2026. MIT License.
