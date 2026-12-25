# TeachBoard Studio — integration preview

This independent preview combines these tested contribution tips:
- Calculator and current Muse features: `cbce77874f4196c20d3ca031658327b5dcf0f915`
- Studio UX: `4a42bf5c1a33eb07d07d8d4fbe529acb9d35ef30`
- Handwriting fidelity: `c7cdf08a0683dc32b9c505894b126b1ed256f310`

All pre-existing branches are preserved. Merge conflicts in Dockerfile and package.json were resolved by retaining the union of assets and test scripts. App/index merged cleanly. This is not a production deployment.

## Run the preview
`npm start` then open localhost:4173. In the Studio dock choose handwriting, draw and use the explicit beautification action; choose calculator for all 12 modes; open the searchable tools drawer or switch pages, fit, presentation and light/dark mode.

## Verification
- `npm test`: 101 app, 42 handwriting, 20 feature, 89 calculator checks (252 total); 11 extra Node test groups; 11 deployment assets; Studio contract. All pass.
- Real Chromium calculator and Studio smoke pass with CDNs blocked, including desktop/touch, drawing/undo, panel/search, keyboard/float sync, exact worker and board insertion. Real Python Chromium handwriting smoke passes dots, radical apex, idempotent replay, page/tool isolation.
- Calliar held-out geometry benchmark (external dataset not shipped): 4,528 strokes, 184,060 points, 0 invariant violations, max displacement 1.5904; injected jitter RMS 1.1791 → 0.7991. Not an Arabic OCR accuracy measure.
- `npm run test:docker` builds the exact clean ref, checks all 11 HTTP assets and runs Calculator + Studio real-browser suites from the built image. Equivalent external-localhost path passed in this integration, but Docker/Podman was not available here; actual Nginx image run remains a release gate. No deploy/merge into production.

## Deliberately remaining
The rich-base branch contains an independent desktop/vector scene: editable objects, partial erase/selection, native editable lessons, section/thumbnail ordering, richer backgrounds and resource library, equation source editing, pressure-rendered vector ink, desktop packaging and file recovery. These are not fully migrated into the raster web application. Preserve them via staged port with versioned document import/export and regression tests. MathLive structural expression editor and spreadsheet calculator are remaining. Unconstrained Arabic handwriting OCR is not solved; preserve original stroke geometry and allow correction. The full release requires exact built image acceptance and review before changing production.
