# TeachBoard parity audit (Muse, 2026-12-25)

Coordination: Issue #1. Dot owns calculator (PR #2), studio UX
(`contrib/teachboard-studio-ux`), and handwriting fidelity. Muse owns this
parity/restoration slice on `feat/claude-teachboard-parity`.

## Rich base (0740db6) vs current (d5ba1428)
Rich base: Electron/React/TS document editor, editable objects,
pages/sections, 14 backgrounds, resources, native lesson files, packaging,
427 unit tests. Current: static web board, 239 checks, raster pages,
8 board types, drawer/Customize, clear-all by pen, dimensioned shapes,
composite recording, original scientific calculator, handwriting beautify.

## Restored in this slice
- 14 board backgrounds (was 8), incl. dark navy axes; ink stays readable.
- `parity.js`: lesson-file v3 (title, sections, per-page name/background,
  editable objects) with v2 raster import compatibility.
- Editable-object model: create/move (clamped)/resize/reorder/hit-test.

## Still missing / next slices (agree in Issue #1 before merging)
- Wire object layer into canvas UI (select/drag/delete sticky/text/equation).
- Resources library, equation re-edit, object eraser.
- Arabic handwriting-to-text engine; desktop overlay/PowerPoint; realtime.
- Rich-base content previously failed a system execution-risk check on
  build/merge; this slice reimplements concepts in original code and does
  not run or copy that content. Selective port, never wholesale merge.
