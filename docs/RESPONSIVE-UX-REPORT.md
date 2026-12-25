# Responsive and recording UX report

Independent static Studio alternative, based on `bd754d5`. This does not replace the rich React TeachBoard base, merge existing PRs, or deploy a live site.

## Problems observed and changes
- The original static page showed redundant drawing controls across the top pin strip, a floating left rail, and the bottom dock. The bottom drawing dock now serves as the primary toolbox, including clear, undo and redo. Additional unique shortcuts remain available and customizable; the drawer remains the complete inventory. Existing action handlers and stored preferences are retained.
- The tool drawer exceeded the viewport by over 1,900 px on phones. It now has bounded height, independent scroll and a fixed reachable close control.
- The calculator previously floated outside the visible board, clipped its keys and sometimes scrolled the entire document when focused. On compact viewports it becomes a bounded sheet with sticky close, scrollable content, legible LTR math labels, touch targets, and visualViewport accounting. Desktop keeps its floating board-contained behavior.
- Compact landscape uses one properties/dock row and reduces surplus chrome; desktop above 1180px also has one row. On mobile the existing page orientation action is explicitly reachable in one tap, without silently changing stored page geometry. A 16:10 lesson has natural side margins on ultra-wide windows; preserving geometry is intentional. A right-side page-bar inset reserves space for the external preview-host badge; we do not control the host overlay itself.
- Recording retains the original MediaRecorder and scene rendering, with explicit track lifecycle cleanup. The oversized status badge is replaced by a slim red outline on the canvas (composite mode) and a compact elapsed-time/stop strip outside the drawing canvas. Screen recording indicates app recording state, rather than pretending to identify the external OS capture region. The idle record button opens existing settings and disappears while recording. An active stop stays available in presentation mode.

## Browser measurements

Real Chromium, external CDN requests blocked, initial 16:10 board. Dimensions in CSS pixels. Before values below are original layout audit, after board dimensions are from automated responsiveness smoke.

| Viewport | Before observations | After initial board |
|---|---|---:|
| 360×800 | drawer height 2746; calculator height 710, clipped | 336×210 |
| 390×844 | drawer height 2714; calculator extended to y878 | 366×229 |
| 844×390 | actual board height 82; drawer height 1431 | 299×187 |
| 768×1024 | drawer height 1447; calculator exceeded board | 718×449 |
| 1024×768 | drawer height 1143; calculator exceeded board | 736×460 |
| 1366×768 | drawer height 1143; calculator exceeded board | 812×508 |
| 1912×897 | user screenshot showed duplicate rails and host badge overlap | 1019×637 |
| 1920×1080 | drawer height 1143; calculator exceeded board | 1312×820 |

All eight: no horizontal document overflow; actual board contained; drawer and calculator fully bounded with reachable close; calculator sin(30)=0.5 and normal distribution exercised. Portrait action on 360/390 enlarges vertical working space. Reduced viewport test simulates a 440px keyboard-height viewport; distribution input/result remained reachable. Actual composite recording downloaded a 107,867-byte WebM and the stop strip remained outside the board. No camera/mic/screen-share permissions were requested or tested.

## Commands and results
- `npm test`: passed (existing static unit and deployment asset checks, calculator extension test groups and Studio contract).
- `npm run test:responsive:browser`: passed all eight emulated viewports and actual composite recording/download.
- `npm run test:studio:browser`: desktop + touch drawing, undo/redo, dock/drawer, page tabs, orientation, dark mode and presentation passed.
- `npm run test:browser`: calculator 11 modes, offline script assets, exact worker, insertion and missing-core recovery passed.
- `python tests/browser-handwriting-smoke.py`: safe defaults, Arabic-like dots and radical integrity, idempotence and page/tool isolation passed.

The Docker smoke script now calls the responsive suite; Docker itself wasn't available for a real container run in this environment. Real devices, iOS Safari, Android browser virtual keyboards, system screen picker and microphone recording still merit physical acceptance testing; desktop Chromium emulation isn't proof of every device. Screenshots were captured directly from the tested build. No math, handwriting, page or recording rendering engine was rewritten.

## Recording reliability follow-up

The recording session now serializes pending start requests, holds acquired video/audio tracks immediately, releases tracks and canvas animation on a failed start (including mic denial), and restores controls. Browser Stop Sharing now finalizes the recording and releases tracks. Controlled Chromium tests use real canvas-capture streams and MediaRecorder while replacing only permission acquisition; both composite and screen microphone denial released all tracks, and the composite animation frame was cancelled. A simulated display track ended event finalized a WebM download and reset the UI. The compact stop strip remained outside the board at 390×844, 844×390 and 1024×768 after resizing. Actual desktop composite recording was rerun and downloaded a 56,044-byte WebM. Native OS permission UI and physical devices remain unverified.
