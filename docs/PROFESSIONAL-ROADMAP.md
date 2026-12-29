# Math Board: coordinated development and feature preservation

Coordination: [issue #1](https://github.com/instincthossam-work/math-board/issues/1). The calculator contribution has a separate branch; Muse AI's handwriting/recognition work is not overwritten. File ownership below is a coordination convention, not an assertion about another contributor's private plans.

## Verified branch inventory (25 December 2026)

| Branch | Reviewed commit | What it contains | Integration decision |
| --- | --- | --- | --- |
| `main` | `1b250d8` | Original static Arabic board: drawing/erase, shapes/text, LaTeX, PDF/image import, geometry, focus tools, safe calculator/plot, pages, undo/redo, local save, PNG/PDF/project export. | Preserve as first-version regression baseline. |
| `feat/handwriting-beautify` | `444cd20` | Static web app with expanded tools, drawer/pins, 8 calculator modes, recording composite/camera, handwriting beautification and offline template recognition of digits/math symbols; 234 passing checks before calculator changes. | Current basis of the web calculator contribution; no bulk replacement of app.js or handwriting.js. |
| `feat/teachboard-rich-base` | `0740db6` | Separate MIT TeachBoard Electron/React/TS rich app with object/document model, editable objects, semantic pages/sections, flexible templates/backgrounds, resource library, native files, packaging, tests. Its root static board still matches original controls; the actual richer renderer lives in `src/renderer/`. | Preserve this independent branch; port modules/adapters deliberately rather than merging over the static app. |

Static code inventory: compared all root `index.html` IDs and data-tool values, and the named function declarations in `app.js`: all 66 original control IDs, all 55 original named functions, and all original data-tool values are present on the reviewed handwriting branch (207 IDs and 103 named functions total). This is evidence of retained entry points, not a claim every workflow is unchanged; real browser regression tests remain required.

## Feature matrix and priorities

| Feature | Static first version | Current static web | Rich base / gap / next action |
| --- | --- | --- | --- |
| Pen, eraser, shape, text, undo/redo | Present | Preserved and expanded | Rich object-based selections/edits, partial erase and immutable history are distinct. Port behind an adapter with import/export compatibility and keep existing raster pages readable. |
| LaTeX and math palettes | Present (KaTeX CDN) | Preserved | Rich offline MathJax and editable equation objects. Next: self-host rendering and retain editable source, not just pixels. |
| Geometry and teaching tools | Present | Ruler, compass, protractor, set square, axes, timer, clock, fractions, spinner/dice, balance, value-place, statistics | Rich resources, templates, ruler-assisted ink and object tools. Enumerate exact commands and tests before port. |
| Pages, save, export | Present | Multi-page local save, project JSON, PNG/JPEG/PDF | Rich thumbnails, drag reorder, sections, per-page properties, semantic file format, crash recovery, recent files, printing. Build a versioned browser document layer with migration tests; avoid replacing existing raster format abruptly. |
| Handwriting | Not present | Beautify, native recognition where available, offline digits/math symbols | Preserve Muse AI's recognition work. Arabic word recognition has documented limits; do not advertise complete Arabic OCR. |
| Calculator | Safe basic calculator | Existing eight modes plus contribution (inequality, ratio, distribution, exact symbolic); matrices 8×8 and rank | Desktop calculator and overlay are separate; do not split numeric truth between engines. Future: reuse pure tested calculator modules in both platforms through an adapter. |
| Camera/recording | Not present | Composite and screen recording, camera, timers | Keep current scene composition stable; future browser tests should record short sessions and check overlay positions. |
| Deployment | Static files | Docker image missing `calculator.js` on live deployment (verified before fix) | P0 patch includes all local assets, worker and vendor licenses; regression test derives assets from HTML and Worker imports. Redeploy only after review/merge and live smoke. |
| Accessibility, mobile, RTL | Responsive RTL | Drawer, pins, theme, keyboard/accessibility additions | Keep keyboard, touch and RTL tests across changes; maintain focus and avoid regressions in small floating calculator. |

## Calculator source comparison and selection

No proprietary calculator binaries, firmware, ROMs, screenshots, assets, brand or UI code are used.

| Candidate / primary source | Architecture / license | Practical decision |
| --- | --- | --- |
| [Develifture/scientific-calculator](https://github.com/Develifture/scientific-calculator) | MIT vanilla JS web app; local math.js Apache-2.0; no build, matrix/statistics/graphing/solver/units/base; small community and app-specific UI. | Strong implementation reference; replacing our integrated UI duplicates existing functionality and would risk board recording and state compatibility. No code copied. |
| [JKMMaths/advanced-scientific-calculator](https://github.com/JKMMaths/advanced-scientific-calculator) | Vanilla JS, math.js + Plotly CDN; matrix rank/eigenvalue, distributions, solving, graphing. README says MIT, but reviewed repository root did not expose a LICENSE file; offline requires CDN previously fetched. | Do not import ambiguous source. Independently implement missing modes. |
| [mmisbaah/robo-all-calc](https://github.com/mmisbaah/robo-all-calc) | Vanilla JS, symbolic solver, graphing and broad unit conversion; separate app UI; no license visible in reviewed source. | Do not copy without confirmed distribution license. |
| [PaddiM8/kalker](https://github.com/PaddiM8/kalker) | MIT Rust engine exposed as browser WebAssembly and a command-line style web component; supports complex, calculus, matrices. | Good engine alternative; adds Wasm packaging/runtime and duplicates tested numeric parser. Not selected. |
| [Nerdamer](https://github.com/jiggzson/nerdamer) | Current JavaScript/TypeScript CAS, Apache-2.0 in version 2.1.0, packaged browser bundle; exact radicals/pi, algebra, derivatives. | **Selected** as a bounded additive capability. Pinned npm package hash verified, unmodified ~698 KB bundle locally vendored with its notices. Worker isolates heavier calculations and is reset on timeout; narrow math-only input gate rejects scripting. Numeric parser, UI, recorder, memory and offline behavior remain our own. |
| [MathLive](https://github.com/arnog/mathlive) | MIT browser-native `<math-field>` component offering structural expression editing, keyboard/touch selection, LaTeX/MathJSON. | Preferred follow-up for editable fractions, roots, superscripts and cursor navigation. Keep the current text field as fallback; prototype the adapter and test accessibility, RTL and keyboard/memory before adoption. |
| [Cortex Compute Engine](https://github.com/cortex-js/compute-engine) | MIT symbolic browser engine and MathJSON. | Alternative CAS/ecosystem, but do not introduce two CAS engines until the MathLive integration and exact behavior are compared. |
| [Algebrite](https://github.com/davidedc/Algebrite) | MIT JavaScript CAS, longstanding library with symbolic algebra, calculus and matrices. | Viable fallback but a second symbolic engine would add weight and inconsistency. |
| [math.js](https://github.com/josdejong/mathjs) | Apache-2.0 browser/Node math engine; already an optional CDN helper for inverse matrices; original local fallback remains. | Retain existing behavior; no forced dependency migration. |

Nerdamer package and notices: see [vendor/nerdamer/README.md](../vendor/nerdamer/README.md). No full calculator application was copied. Develifture and Kalker are references, not bundled components.

## Workstream boundaries

- Calculator contribution: calculator sections of `app.js`, original math extensions, exact adapter/worker, vendor notices, calculator controls/style, tests, deployment asset list. Do not rewrite handwriting sessions, drawing model, recording model, or rich-base branch.
- Muse AI / parallel work: handwriting and recognition/UI or rich-base porting, coordinated in issue #1. Announce changed files and base SHA before working in shared sections of app.js.
- Integration owner: merge selective tested commits into the chosen web integration branch after review. Keep rich-base intact. When conflicts arise, manually reconcile by function/feature rather than reverting either side.
- Regular updates: contribution branch, changed files, tests (including failures), screenshots only after successful smoke, exact limitations. Do not claim live deployment from a commit alone.

## Acceptance plan

1. Browser production packaging: local assets all HTTP 200, including `calculator.js`, extensions and exact worker vendor module. No missing scripts or unhandled page errors.
2. Calculator CORE: DEG `sin(30)` = 0.5; S⇔D exact fraction, keyboard/direct edit synchronization both ways; matrix multiplication, complex, statistics, matrix 8×8 and rank, memory/history, existing solve/table/base behavior; stale errors must not insert an earlier result.
3. New modes: `x²−5x+6<0` → `(2,3)`; ratio `2:3=6:d` → 9, exact decimal simplification; Normal CDF at 1.96 ≈ 0.9750021; Binomial(n=10,p=.5,k=5) = .24609375; Poisson(λ=3,k=2) ≈ .22404181; invalid inputs rejected. Exact CAS: `sqrt(18)+sqrt(8)` → `5√2`, `pi/3+pi/6` → `π/2`, factor and derivative; malformed inputs and scripts rejected.
4. Board regression: drawing/eraser/undo/redo, editable fields and typing focus, page addition/reopen/export, geometry, fit/zoom, toolbar/touch targets, recording overlays. Calculator work cannot regress these.
5. Rich-base migration in dedicated branches, one module at a time: document schema + dual reader, history + editable objects, selection/eraser, sections/backgrounds, teaching resources, imports/exports, accessibility/offline. Use rich-base acceptance tests as requirements, but run web tests on actual web implementation, not desktop test counts as proxies.
6. Release gate: full Node and browser tests, reviewed license notices/asset inventory, build Docker image, live smoke after authorized deploy, check feature inventory, and obtain owner review on architecture/migration decisions.

Remaining priorities beyond the calculator contribution include spreadsheet mode, a structural expression editor (not merely natural preview), exact symbolic equation/domain restrictions, additional matrix operations such as eigenvalues if useful, and rich-base integration described above. Current exact symbolic simplification is deliberately limited to common classroom expressions and does not infer domain restrictions or assumptions. Do not confuse symbolic transformations with equivalence at excluded points.
