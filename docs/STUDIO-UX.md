# TeachBoard Studio — UI/UX contribution

**Base:** Muse AI's `feat/handwriting-beautify` at `abc60e64`.  
**Design reference:** original rich-base `0740db6`, especially `docs/DESIGN_SYSTEM.md`.

## Implemented

This is a real, incremental web UI implementation, not a mockup. It keeps the current static web application, including every original DOM ID, drawing/recognition engine, persistence, pinned tools, recording, camera, geometry, calculator and teaching panels. The shell is deliberately separate (`studio.css` and `studio.js`), so algorithm and calculator changes can be merged independently.

- Quiet neutral board-green styling, original TeachBoard identity, local vector icons, neutral dotted surroundings and a fitted whiteboard instead of a saturated interface.
- Reachable central dock for the essential drawing, selection, handwriting, undo/redo and presentation controls; actions delegate to the exact existing controls. Active tool and pen options are synchronized; shortcuts are ignored during text/number entry and open panels.
- Muse's searchable library retained, compacted into responsive cards that pack to content height. Arabic and common English search aliases, corrected search for width/color-only groups, keyboard focus, escape, outside-click closing, empty state.
- Local dark chrome preference; board content and export colours do not change with theme.
- Current/total page count, current-page accessibility state, disabled boundary navigation, visible zoom and save state; portrait/square page fitting from actual canvas size, not fixed 16:10.
- Touch/mobile layout, scrollable dock/pinned/page controls, collapsed edge rail on phones (can be reopened), and existing presentation UI hiding.

The app remains Arabic-first. English search is accepted; this does **not** claim a full English UI translation. Existing demo pages and saved user data are not modified.

## Preserve and restore original first-version capabilities

The `feat/teachboard-rich-base` branch is a separate Electron/React/TypeScript application with a true editable object and file model. The current web branch caches rendered pages as PNG data URLs. Do not confuse a visually similar tool with feature parity or overwrite one architecture with the other.

| Original capability | Web state / next step |
|---|---|
| Pressure-sensitive ink, styles, eraser ends and partial/object erase | Web pen/highlighter and eraser remain; validate stylus pressure and port partial/object eraser once object semantics exist. |
| Rich selection, move/resize, multi-select, z-order, editable text and tables | Current web lasso and raster canvas do not provide retained editable objects. Port model/state/geometry/render in a dedicated migration, with raster legacy import. |
| Named sections, drag-reorder pages and per-page background/size | Web pages, duplicate/delete, page presets and backgrounds remain. Add explicit page model before exposing section/reorder semantics. |
| 14 specialized backgrounds, user image background | Web has the existing 8 board types; port the missing patterns and page-specific settings with snapshot tests. |
| Symbol resources, reusable custom assets | Web teaching tools stay available. Port original resource manifests and safe local asset handling; verify actual license/attribution before bundling. |
| Native editable .tboard lessons, crash recovery, print | Current web JSON/exports/local storage preserved. Named, versioned editable lessons need a migration and round-trip tests. Never silently convert original projects to irreversible pixels. |
| Full-screen presentation with temporary ink and keyboard navigation | Existing UI-hiding presentation preserved; original temporary-ink semantics and page navigation should be separately ported/tested. |
| Theme, customizable tool ordering/position and keyboard conflict detection | Web pinned tools retained, new local dark preference, active dock; richer toolbar ordering, position, full shortcut settings still need work. |
| Offline bundled fonts and offline math object rendering | Current optional CDN CSS/JS remains. Existing calculator and handwriting are local; offline math/PDF assets and full offline equation rendering need a separately licensed dependency pass. |

## How to test

`npm test` runs the existing 234 assertions (101 application, 31 handwriting, 20 features, 82 calculator). New static Studio contract verifies UI files and controls. For an optional real-browser test:

```sh
# With Playwright installed in your environment and Chromium available
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium node tests/browser-studio-smoke.cjs
# Optional screenshots: STUDIO_SCREENSHOTS=/path/to/folder
```

The browser test blocks external CDNs, exercises a real drawing stroke with undo/redo, tool state, width/color, English and Arabic drawer search/empty state, pages, dark preference persistence, A4 fit, presentation, and touch at 390×844. This is not a deployed production acceptance test. Integrate and run the calculator/recognition contributor branches and the exact built container before release.
