# Handwriting fidelity: Arabic-first, non-destructive ink
Started from `abc60e64`; rebased and tested on Muse's latest `feat/handwriting-beautify@d5ba142843063d2aad5c6bf39d8797ac8d070eb4`, preserving the new drawn-fraction and superscript recognition.

## Problem and decision
The previous cleanup resampled twice, cut corners with Chaikin, then blended arrays by index even though each had a different sampling basis and length. It unconditionally deskewed, shifted individual stroke gaps and snapped text to a baseline; automatic cleanup, shape snapping, and height/width normalization started enabled. This is particularly risky for Arabic dots and diacritics, math decimals/exponents, radical corners, and fraction layouts. One-point strokes were invisible in cleanup redraw. A bitmap snapshot could also be replayed after another tool edit or page switch.

We retain existing local/native recognition, shape correction, width normalization, height normalization, and legacy layout as **explicit options**. Default cleanup is a symmetric, bounded, spatial filter on each completed stroke. It interpolates position at arc-length neighbourhoods, uses a binomial average, checks coherent arm directions to protect sharp corners, leaves endpoints/short marks unchanged, and caps displacement according to brush width and strength. The settings are tunable heuristics, not a trained Arabic classifier. It is inspired by fixed spatial support used in corner finders, not a claim to implement ShortStraw exactly. Strength zero leaves normalized raw ink unchanged. Raw point metadata remains available; repeated cleanup always starts from raw samples. Tap dots render as filled circles. Sessions reset on unrelated board edits, tool/page changes, and global undo/redo; asynchronous cleanup/recognition rejects stale session epochs. Automatic cleanup and recognition are off by default, and remain independently selectable.

Post-stroke cleanup and live low-latency inking are separate problems. The latest Muse fraction/exponent logic is retained. A superscript attached to a whole fraction now encodes `((3)/(4))^2` (9/16), distinct from `(3)/(4^2)` (3/16). Baseline/top references no longer depend on absolute Y=0. Pressure/time are preserved in the model but this branch's raster canvas still renders fixed-width lines. **Recognition is also different from beautification**: text conversion remains explicit and reviewable, not a replacement for raw handwriting.

## Existing software and research considered
- [perfect-freehand](https://github.com/steveruizok/perfect-freehand) (MIT): browser JS pressure-sensitive outline rendering; already used by the original `feat/teachboard-rich-base` vector scene via `core/strokes.ts`, with actual pen pressure rather than simulated width. Strong candidate for restoring rich original ink, not Arabic OCR or semantic text repair. Integrate in the future vector scene work, not as a second raster geometry engine here.
- [Google Ink Stroke Modeler](https://github.com/google/ink-stroke-modeler) (Apache-2.0): designed for live handwriting smoothing and prediction; C++20 and Abseil, requires a WASM build for this app. Its own README describes a trade-off between appearance and exact recreation. [Google Ink](https://github.com/google/ink) has since migrated to newer smoothing.
- [WhiteboardCX/ink-stroke-modeler-ts](https://github.com/WhiteboardCX/ink-stroke-modeler-ts) Apache-2.0, no runtime dependencies, TypeScript port linked by Google but not Google-maintained. Tested actual upstream commit `240d80f2c78c2f70317b498d37564f90fcddfe0c` using default model. A three-point `(10,10),(30,30),(50,10)` stroke sampled every 16 ms yielded peak y=18.13 instead of 30 and terminal point (50.48,10.66); a two identical-point tap remained intact. It may be useful for a tuned live-ink rendering study, but default model deforms intentional fast mathematical corners; therefore not integrated.
- [1€ Filter — Casiez, Roussel, Vogel, CHI 2012](https://gery.casiez.net/1euro/), [DOI 10.1145/2207676.2208639](https://doi.org/10.1145/2207676.2208639): adaptive low-pass filtering for live sensors, balancing jitter against latency; not directly used because correction here occurs after pen-up and has future samples. No upstream code copied.
- [ShortStraw, Wolin, Eoff, Hammond, SBIM 2008](https://diglib.eg.org/items/9fc7bbef-5b6f-430e-b586-2a00883a362f): fixed-distance stroke neighbourhoods for intentional corners. Inspires our separate conservative spatial protection; no upstream code copied.
- [Calliar (ARBML)](https://github.com/ARBML/Calliar), MIT repository, [paper](https://arxiv.org/abs/2106.10745): 2,500 annotated online Arabic calligraphy samples, including primitive stroke labels; directly useful for assessing Arabic geometry and diacritics. Not a production recognition model, nor representative of all classroom writing. Actual held-out data benchmark below. Dataset is not bundled.
- [Arabic ICR](https://github.com/kourgeorge/arabic-icr): online Arabic segmentation/recognition research artifacts, no usable commercial license verified. Not added.
- [Handwriting Reader](https://github.com/Smaail0/handwriting-reader): MIT repo describes quantized EN/FR/AR raster-line CTC OCR in a browser. Candidate for separately measured text recognition, not pen-stroke beautification. Model/data rights, actual Arabic writing accuracy, size, and runtime still need verification.
- [Jabr Dataset](https://github.com/Kahraba4u/jabr-dataset): Arabic handwritten math-symbol images, useful for future raster recognition benchmarks, not online trajectories. Verify corpus rights before distribution.
- [Muharaf](https://github.com/MehreenMehreen/muharaf): Arabic historical manuscript raster OCR dataset, parts research-only/proprietary. Not appropriate as a bundled commercial stroke engine.
- [Arabic-One-DM](https://github.com/7abushahla/Arabic-One-DM): image generation from text/style, not vector cleanup; licensing and suitability not verified. Do not add a generator that invents strokes or symbols.
- [Chrome Handwriting Recognition API](https://developer.chrome.com/docs/web-platform/handwriting-recognition): on-device recognition when supported, limited device/language support. Keep feature detection, manual confirmation, and local math-template fallback rather than promising universal Arabic OCR.

## Reproducible evidence
`npm test`: 101 board, 42 handwriting, 20 features, 82 calculator assertions passed, including six new fidelity checks plus positive-coordinate exponent and distinct fraction/denominator exponent regressions.
- Four synthetic straight-line sample intervals: RMS error decreased from 1.185 px to 0.315–0.415 px (65–73% reduction). Endpoints, time, pressure and intended V/radical corners retained; point shifts bounded.
- Actual Calliar test corpus, pinned repository commit `dc1b9f8b58bf026f79c12fc92284ea5190d04991`: 250 held-out drawings, 4,528 valid stroke records, 184,060 normalized samples. 1,344 compact strokes unchanged, zero endpoint/count/metadata/short-mark invariant violations; maximum observed positional shift 1.5905 px at strength 0.8, width 4. On 178,000 matched perturbed samples with synthetic alternating +/-1.2 px noise, RMS deviation to the recorded unperturbed trace decreased from 1.1791 to 0.7991 px (~32.2%). This is a geometric test with synthetic perturbations, not an Arabic recognition-accuracy claim or a human calligraphy rating.
- Actual Chromium at 1440×1050, external CDN requests blocked: handwritten tap dots and radical survived redraw; repeated cleanup yielded identical canvas; no stale handwriting on next page or after switching tool and drawing with normal pen. See optional `tests/browser-handwriting-smoke.py` (Python Playwright, Pillow, Chromium; run from repo root with CHROMIUM_PATH set).
  
To reproduce Calliar, download the pinned public repository separately, read JSON from its zip (no pickle execution), and pipe to the benchmark:
```sh
python - /path/to/Calliar/calliar_dataset/dataset.zip <<'PY' | node tests/handwriting-calliar-benchmark.cjs
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    rows = []
    names = sorted(n for n in z.namelist() if n.startswith('dataset/test/') and n.endswith('.json'))
    for n in names:
        for item in json.loads(z.read(n)):
            for label, coords in item.items():
                if isinstance(coords,list) and coords and all(isinstance(p,list) and len(p)>=2 for p in coords):
                    rows.append([label,coords])
    print(json.dumps(rows,separators=(',',':')))
PY
```

## Next acceptance gate
Arabic math teachers should compare real stylus samples on tablet/desktop at varying zoom, pressure, writing speed, and different handwriting styles. Test word/diacritic identity and mathematical semantics independently from geometric RMS, with blind before/after preference and elapsed latency. Preserve original scene strokes for reversible edits; do not make automatic layout or uncertain text conversion the default. Prototype live pressure rendering using the already proven rich-base approach. None of this patch claims to solve unconstrained Arabic recognition, production deployment, or vector scene migration.
