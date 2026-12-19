# Sitwell

A private, in-browser posture coach. It uses your webcam to notice slouching, uneven shoulders and sitting too close to the screen, then nudges you with a message, an optional soft beep and an optional notification.

**Try it:** [live link goes here](#)

## Run it

```bash
pnpm install
pnpm dev
```

Open the printed URL, click **Start camera**, sit comfortably, click **Calibrate**.
`pnpm build` creates a static site in `dist/` (Netlify config in `netlify.toml`).

## How it works

- MediaPipe Pose Landmarker (lite model) runs in the browser, on the GPU when available, otherwise the CPU. The model and wasm files are served from this site (`public/models`, `public/wasm`), with no CDN.
- Calibration averages 2 seconds of landmarks as your baseline.
- Three signals are compared with that baseline each frame: shoulder-line angle, nose-to-shoulder distance divided by shoulder width, and shoulder width in the image.
- Values are smoothed (exponential moving average), and a condition must hold for 3 seconds before it becomes a warning. Thresholds are adjustable in Settings and saved in `localStorage`.
- A built-in benchmark measures average and minimum FPS, detection time per frame and the delegate used, and copies the result as Markdown.

## Results

Paste benchmark results here

## Evaluation

Record labelled clips in the **Test data** tab, put the downloaded JSON in `eval/data/`, then run `pnpm eval`. It replays every clip through the same `evaluateFrame` logic and writes `eval/results.json` and `eval/results.md`. `pnpm eval:sample` tests the script on fake data in `eval/sample/` and never writes `results.md`.

## Privacy

Video frames are processed only in your browser. They are never uploaded, stored or logged. There is no backend. Only your settings are saved, locally, in `localStorage`. The session summary stays in memory.

## Limitations

- Not medical advice, and not a diagnosis. It compares you with your own baseline only.
- Works best with your head and shoulders visible, a front-facing camera and good light.
- "Too close" is a relative change in shoulder width, not a real distance.
- Moving the camera or changing your seat after calibrating means you should calibrate again.

## What I would improve next

1. Per-user sensitivity presets and automatic recalibration prompts when the camera moves.
2. Break reminders and a longer history chart, stored only on-device.
3. Automated tests for the rules logic using recorded landmark sequences.
