# Independent handwriting samples

Dot's integration gate (Issue #1) requires real-pen samples that are
**distinct from the synthetic templates** every current number comes
from. This folder is where those samples live and how they are scored.

## Format

One JSON file per writing session, an array of samples:

```json
[
  {
    "label": "جذر",
    "kind": "arabic-word",
    "source": "real-pen",
    "device": "tablet model / pen / browser",
    "writer": "initials or anonymous id",
    "strokes": [
      { "points": [{ "x": 320, "y": 80, "t": 0 }, { "x": 300, "y": 120, "t": 16 }] }
    ]
  }
]
```

- `label` — what the writer intended, exactly (including diacritics if
  they wrote them; that is how base-word vs tashkeel transcription
  stays distinguishable).
- `kind` — `arabic-word` or `math`.
- `source` — required. `real-pen` counts toward the headline score.
  Anything starting with `synthetic` or `example` is reported
  separately and never counted as handwriting proof.
- `strokes` — raw stroke arrays as captured, in capture order,
  unmodified (no smoothing, no beautification). Coordinates in any
  consistent unit; `t` in ms if available.

## Scoring

```
node samples/evaluate.js samples/*.json
```

Reports raw-text and final-text accuracy per kind, real-pen samples
only in the headline, plus every miss with its reading so failures
stay inspectable. Exit code 0 even with misses (it is a measurement,
not a gate) unless a file is malformed.

## Capture checklist (what makes a sample useful)

- Dotted letters in all dot styles the writer naturally uses
  (tick, arc, filled blob) — clean blob dots are a measured weak
  spot, see `docs/recognition-handoff.md`.
- Words with and without written diacritics, labeled as written.
- Mixed Arabic + math lines labeled in full.
- Several writers if possible; one writer's habits are not a proof.
