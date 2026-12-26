# Original TeachBoard browser product

This branch is the actual original rich React/TypeScript object-based renderer, not the static raster approximation. It integrates the responsive/recording UI, native vector ink fidelity/review, 12-mode scientific calculator and local offline exact worker.

## Run

```sh
cd web-build
npm ci --ignore-scripts --omit=optional --no-audit --no-fund
node build.mjs
cd ..
python3 -m http.server 4173 --directory dist-web
```

Open http://localhost:4173/ (not the legacy root `index.html`). Serve the entire `dist-web` tree, with correct MIME types for JS/MJS and CSS, on HTTPS in production. This is a separate browser-only build graph: no Electron, native postinstall or optional native canvas dependencies. The lock has registry provenance and integrity for every dependency. PDF.js optional WASM evaluation is disabled and no WASM/native executables are emitted. Browser recording captures the board's own canvas and explicitly opted teaching overlays, not OS screen capture.

Browser Save persists a full editable native `.tboard` lesson using IndexedDB. First Save/Save As also downloads a portable native file; later Save updates the browser copy. Open a downloaded file or the browser's local recent lessons. Unsaved New/Open offers Save / Don't Save / Cancel; recovery stores private unsaved lesson packages, not flattened images. Browser resources and preferences persist locally. No external services or backend are required. The original Electron preload is unchanged, and native builds continue to use it.

## Verified

- Exact original renderer built with browser-only, no-script JS dependency lock; no original Electron build/run. 147 deployed files, 12 MiB; `web-build/verified-dist.sha256` describes the tested bytes. No external fetches during runtime acceptance.
- Actual Chromium UI: original native vector drawing, pixel-equivalent undo/redo, saved native object identity and rawPoints refinement/restore, editable shapes/text, .tboard download and actual browser file-picker re-open, two sections/three pages, 3-way unsaved confirmation, IndexedDB snapshot and recovery after reload.
- Actual scientific tool: DEG sin(30) = 0.5, S⇔D = 1/2, matrix multiplication, exact symbol result 5·√2 through local worker, board insertion. Six independent calculator tests pass.
- Actual renderer layout at 360×800, 390×844, 768×1024, 1024×768, 1366×768, 1912×897, 1920×1080: original 16 default dock tools, reachable fit/controls, no root overflow, mobile page overlay retains stage width. 79 separate fit geometry scenarios pass.
- Actual board-only MediaRecorder: inline bottom chrome outside canvas, compact active controls, two-pixel non-interactive board outline, pause/resume/stop, video preview. No camera/microphone permission requested or tested.
- Real UX acceptance used synthetic test lessons only. Browser runtime tests emitted zero uncaught errors and no external requests for the core tested workflow.

Re-run with Python Playwright and an installed Chromium:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-product-smoke.py
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-layout-recorder-smoke.py
node tests/scientific-calculator/port.test.mjs
node tests/standalone/responsive-geometry.test.mjs
(cd dist-web && sha256sum -c ../web-build/verified-dist.sha256)
```

This is a working browser product branch, not an assertion of commercial release readiness. Remaining release checks: real pen/tablet hardware, microphone/camera opt-in and capture/export on target browsers, very large documents/storage quota, exact PDF and native packaging test matrix, presentation-capture semantics and all original native E2E. The user's existing production preview is untouched.
