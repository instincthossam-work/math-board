# Recognition handoff — Muse → Dot (2026-12-30)

Single durable reference Dot asked for in Issue #1 (comment 8223029250).
Branch: `feat/handwriting-beautify` @ `ae1f9a0` before the
base-word/diacritics split slice (2026-12-30 17:59 EET).
No main merge, no live deploy, PR #6 / rich slice untouched by this work.

## What exists, exactly

- `handwriting.js` (4,553 lines, zero dependencies, UMD: `module.exports`
  in Node, `window.Handwriting` in browser). This is the whole recognizer;
  there is no other recognition file to port.
- `tests/handwriting.test.js` (239 checks after the split slice).
- Everything else on this branch (`app.js`, `features.js`, `calculator.js`,
  `index.html`, `styles.css`) is the old root UI. Per Dot's review it must
  NOT be merged over the rich React product; port only the boundary below.

## Test evidence (rerun 2026-12-30 17:59 EET, not just reported)

Command: `npm test`
(= `node --check` ×4, then the four test files)

```
math-board tests: 123 passed
handwriting tests: 239 passed
features tests: 20 passed
calculator tests: 96 passed
```
Total 478, exit 0. All inputs are synthetic template strokes with
seeded jitter/scale. **No real pen, camera, or mic sample has ever been
run through this recognizer.** Synthetic pass ≠ handwriting proof.

## Proposed stable boundary (for the rich renderer)

Input — stroke arrays, renderer-owned ink, recognizer never mutates:

```js
recognizeHandwriting(strokes, options?) -> Promise<Result>
// strokes: [{ points: [{x, y, t?}, ...] }, ...]  (raw arrays also accepted)
// options: { recognizer?, languages?, local?, arabicWords? }
```

Output — raw vs corrected kept distinct, review before insertion:

```js
{
  text,            // best reading, may be "" (mock fallback, isMock: true)
  rawText,         // pre-normalization reading where available
  baseWord,        // Arabic path only: base word (= text), no tashkeel
  diacritics,      // Arabic path only: { status: "not-transcribed",
                   //   transcribed: null } — see split below
  alternatives,    // string[]
  confidence,      // 0..1, template-distance derived, not calibrated
  isMock,          // true only for the explicit empty-text fallback
  glyphs,          // per-glyph {text, distance} diagnostics
  nativeError      // present if browser Handwriting API failed first
}
```

Fallback order inside `recognizeHandwriting`: native browser recognizer
(if present) → Arabic word path (accepted only at distance ≤ 0.052 and
strictly better than the math reading, so it cannot steal an expression)
→ local math expression (confidence ≥ 0.22) → explicit mock (empty text,
manual correction). The mock never fabricates a reading.

Lower-level entry points if the renderer wants control:
`recognizeMathExpression(strokes)`, `recognizeArabicWord(strokes)`,
`recognizeGlyph(strokes)`, `createLocalRecognizer()`,
`createNativeRecognizer(nav, languages)`, `detectFractions/Radicals/
Absolutes`. Beautification is separate: `beautifyStrokes(strokes)` +
`HandwritingSession` (history/undo); smoothing must be verified not to
lose ink through undo/save-reopen in the rich renderer — unproven there.

## Base word vs diacritics — the honest split

- Base-word recognition (letter identity, dots of خ/ض/ذ/ش/ت/ث/ق/ي/ن/ب/ج/ز/ف):
  this is what the synthetic measurements mostly prove. Latest slice
  (tall jittered single arc dot): 469→594/900, fresh seeds 492→591.
- Diacritic transcription (فتحة/ضمة/كسرة/سكون/شدة/تنوين as output text):
  marks are *protected from corrupting the base word* but are NOT
  transcribed at all — measured 2026-12-30 on clean synthetic cases
  (6 marks × 10 template words, mark over 2nd letter): base word
  correct 60/60 (text and raw), mark present in output text 0/60.
  Hamza seats أ/إ/آ/ؤ/ئ/ء are base letters, not tashkeel: 6/6 inside
  `baseWord`. The output now says so explicitly instead of implying
  a full transcription: `baseWord` is separate, and
  `diacritics: { status: "not-transcribed", transcribed: null }`
  (absence of tashkeel in text never means the writer drew none).
  Guard tests pin the split; user-facing notes no longer show
  قسّمة/معادِلة as if transcribed. Measured protection rates
  (jitter ±3.5%, scale ±6%): fatha 239/240, damma 240/240,
  sukun 235/240, shadda 329/360 (fresh seeds 327/360).
  Do not market "reads tashkeel" on this evidence.

## Representative failure cases (known, unresolved)

1. Jittered single-peak shadda above ح/ص/ع/د can be protected as a dot —
   letter identity risk, the exact tradeoff accepted in `73bc02d`
   (shadda 331→329/360 to gain arc-dot 469→594/900).
2. Loose sukun ring above و read as ؤ («ؤتر» regression) — guarded by a
   path-length ≤ 2.1×width rule; other loose rings may still slip.
3. Clean (unjittered) dots, measured 2026-12-30 16:59: 4 dot styles
   (tick/arc/blob-ring/dash) × 5 widths (0.05–0.18 of letter size) ×
   3 sizes × 27 dotted words = 1,620 cases, raw 1,206/1,620. Arc dots
   are near-perfect (318/324); tick/dash fail only at width ≥0.14
   (dot deleted before glyph matching, dotSig [0,0], distance ~0 to
   the undotted body); closed-ring blob dots fail at every width
   (195 misses — indistinguishable from sukun/hamza hook by current
   gates). Guard test now pins the passing envelope (arc/tick/dash,
   width ≤0.11, 243 cases). Independent samples path added:
   `samples/` (format + `evaluate.js`, real-pen headline only,
   synthetic/example never counted). Still zero real-pen samples.
4. No independent human samples at all: every number above is
   template-vs-template. Real pen pressure/speed/pen-lift behaviour,
   connected cursive Arabic, and mixed Arabic+math lines are unobserved.

## REA (MathBoard Edunigma) status

- The 7-day Edunigma trial expired 2026-12-25; activation is with Hossam.
  The old archive link expired (Dot noted this) and is not relied on here.
- Observed before expiry: top-toolbar layout, board types, feature drawer
  structure (mirrored as our own original implementation).
- **Unobserved modules (explicit):** live handwriting-to-LaTeX quality,
  recording/export pipeline internals, classroom/multi-user flows,
  licensing/activation behaviour, any server-side recognition. No claim
  of parity on these until a valid trial/license exists.
- No Edunigma code or assets were copied; templates here are original.

## Integration gate (agreed with Dot)

1. Port the boundary above into the rich React renderer; test there.
2. Independent real-pen samples, distinct from synthetic templates.
3. Ink-loss check: smoothing/undo/save-reopen in rich workflows.
4. Rich end-to-end workflows green before any main merge or deploy.
