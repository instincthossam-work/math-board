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

Open http://localhost:4173/ (not the legacy root `index.html`). Serve the entire `dist-web` tree, with correct MIME types for JS/MJS and CSS, on HTTPS in production. This is a separate browser-only build graph: no Electron, native postinstall or optional native canvas dependencies. The lock has registry provenance and integrity for every dependency. PDF.js uses its same-version legacy browser/worker build with bundled local standard fonts/CMaps for Chromium compatibility; optional WASM evaluation is disabled and no WASM/native executables are emitted. Browser recording captures the board's own canvas and explicitly opted teaching overlays, not OS screen capture.

Browser Save persists a full editable native `.tboard` lesson using IndexedDB. First Save/Save As also downloads a portable native file; later Save updates only the browser copy, not an existing file in Downloads. Use File → **Download editable lesson (.tboard)** to download the current editable document independently of local storage, including when storage is full or unavailable. This does not mark an unsuccessful local Save as successful. Open a downloaded file or the browser's local recent lessons. Unsaved New/Open offers Save / Don't Save / Cancel; recovery stores private unsaved lesson packages, not flattened images. Browser resources and preferences persist locally. No external services or backend are required. The original Electron preload is unchanged, and native builds continue to use it.

## Verified baseline (`32ee51f`)

- Exact original renderer built with browser-only, no-script JS dependency lock; no original Electron build/run. 332 deployed files, 14 MiB; The current `web-build/verified-dist.sha256` describes candidate build bytes; see the final section for the candidate-specific verification scope. No external fetches during runtime acceptance.
- Actual Chromium UI: original native vector drawing, pixel-equivalent undo/redo, saved native object identity and rawPoints refinement/restore, editable shapes/text, .tboard download and actual browser file-picker re-open, two sections/three pages, 3-way unsaved confirmation, IndexedDB snapshot and recovery after reload.
- Actual scientific tool: DEG sin(30) = 0.5, S⇔D = 1/2, matrix multiplication, exact symbol result 5·√2 through local worker, board insertion. Six independent calculator tests pass.
- Actual renderer layout at 360×800, 390×844, 768×1024, 1024×768, 1366×768, 1912×897, 1920×1080: original 16 default dock tools, reachable fit/controls, no root overflow, mobile page overlay retains stage width. 79 separate fit geometry scenarios pass.
- Actual board-only MediaRecorder: inline bottom chrome outside canvas, compact active controls, two-pixel non-interactive board outline, pause/resume/stop, video preview. No camera/microphone permission requested or tested.
- Follow-up actual browser acceptance: two-page mixed landscape/portrait PDF imported into its own native section with background image assets; three-page PDF export decoded successfully; editable image object, reusable image resource saved/inserted/reopened after reload; original presentation page navigation and temporary ink leave the lesson unchanged; offline MathJax native editable equation; local math-ink review suggested handwritten 1 and inserted an editable equation only on confirmation. A controlled synthetic device denial displayed localized microphone/camera errors without accessing hardware. All core/browser/viewport/board-recording checks re-ran successfully after the PDF compatibility fix.
- Real UX acceptance used synthetic test lessons only. Browser runtime tests emitted zero uncaught errors and no external requests for the core tested workflow.

Re-run with Python Playwright and an installed Chromium (the PDF/image fixture test also uses reportlab, Pillow and pypdf):

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-product-smoke.py
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-layout-recorder-smoke.py
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-files-presentation-smoke.py
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-media-denied-smoke.py
node tests/scientific-calculator/port.test.mjs
node tests/standalone/responsive-geometry.test.mjs
(cd dist-web && sha256sum -c ../web-build/verified-dist.sha256)
```

This is a working browser product branch, not an assertion of commercial release readiness. Remaining release checks: real pen/tablet hardware, microphone/camera opt-in and capture/export on target browsers, very large documents/storage quota, large/complex PDF and native packaging test matrix, presentation-capture semantics and all original native E2E. The user's existing production preview is untouched.

## Portable backup candidate

The browser-only backup command is separate from local Save/Save As, retains the current editable document and its referenced assets, and does not change the local saved state or Electron preload. The actual serializer/renderer save/bridge contract test passed with a simulated IndexedDB quota error; the independent download contains both equations on a two-page lesson and retains the dirty state. Browser-only build completed with the existing locked dependencies and no lifecycle scripts. Native UI and actual Chromium end-to-end regression for this candidate are pending (local Chromium binary unavailable). The existing live review has not been replaced.

```sh
node tests/standalone/browser-backup-contract.test.mjs
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-editable-backup-smoke.py
```

## Recording retention candidate

The browser recorder now starts a native browser download from its existing Blob instead of copying the recording through the general 256 MiB lesson/image exporter. The recorder's 1 GiB stop threshold and 80% warning remain, and a final media chunk beyond that threshold is not refused by export. The general file-size limit is unchanged. Browser download initiation does not prove a file was committed to disk: the result remains available in the tab after an attempted download, including across recorder-panel dismissal. Reopen Recorder to retry; discard or explicitly start a new recording after download initiation to replace it. Closing an active recorder finishes capture and retains the result without requesting another permission or starting an automatic download. Beforeunload warns for an unfinished or not-yet-downloaded recording. Browser tab memory is not permanent backup storage. The original Electron save dialog/export remains in place.

The actual bridge/pending-state contract passed with a logical >1 GiB Blob (tiny synthetic bytes, no full allocation), failed click, retry, rapid/deduplicated save, dismiss/resubscribe, explicit discard and unchanged 256 MiB general export limit. A real-browser recording/dismiss/reopen/download scenario is authored but not yet run; the live review has not been replaced.

```sh
node tests/standalone/browser-recording-contract.test.mjs
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium python3 tests/standalone/browser-recording-retention-smoke.py
```
