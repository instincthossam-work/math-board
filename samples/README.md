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

Reports three separate numbers per source group — never pooled:

- **Arabic base-word** raw/final: NFC comparison with only the
  reviewed tashkeel marks removed (U+064B–U+0652, U+0670). Hamza
  seats stay significant (أ ≠ ا, ة ≠ ه, ى ≠ ي).
- **Arabic marked transcription**: exact match against the full
  marked label, reported as **unsupported** today (the recognizer
  does not transcribe tashkeel), with its exact-match count. A
  marked sample whose base word is read correctly is not a miss.
- **Math** raw/final, on its own line.

Keep the full intended spelling (with diacritics as written) in each
sample's `label`; the split happens at scoring time. Real-pen
samples only in the headline, plus every base-word/math miss with
its reading so failures stay inspectable. Exit code 0 even with
misses (it is a measurement, not a gate) unless a file is malformed.

Misses also get a per-kind breakdown — empty output vs one letter
off (edit distance 1 on the final reading; Arabic compares base
label to tashkeel-stripped reading) vs farther, with the most
frequent expected→got pairs — so a pen session shows whether the
recognizer is nearly right or reading a different word, and which
confusion to fix first. The breakdown is diagnostic only and is
never pooled across kinds or into an accuracy.

The same misses also carry an **operation taxonomy**, claimed only
where it is unambiguous: a one-letter miss is a substitution
(same length — a template confusion such as ة read as ه), a
dropped letter (reading shorter — segmentation lost a
letter/dot, such as أجذر read as جذر), or an extra
letter (reading longer — a spurious stroke became a letter).
Empty readings stay empty, and distance ≥2 is "multiple" with no
single operation asserted, since transpositions and compound
errors have several edit paths. The three one-letter operations
point at three different fixes, which the near/far split alone
cannot tell apart.

Label **coverage** is reported per kind beside the scores:
distinct labels (Arabic counts distinct base labels, so marked and
unmarked spellings of one word are one word of coverage) and the
most repeated label's count — fifty samples of one word must not
read as fifty words of proof.

Rows also break down **by writer** (named, non-placeholder writers
only; Arabic and math still separate inside each writer, with the
devices that writer used), so a session dominated by one hand reads
that way instead of passing as general handwriting proof. Unnamed
or placeholder-writer rows stay in the group totals but form no
writer line.

Rows likewise break down **by device** (named, non-placeholder
devices only; Arabic and math separate inside each device, with
the writers who used it), so a session captured on one tablet/pen
reads that way instead of passing as device-general proof —
sampling rate and palm rejection differ per device. Placeholder-
device rows stay in the group totals but form no device line.

**Letter/symbol inventory coverage** is reported beside label
coverage: which entries of the recognizer's own claimed inventory
(Arabic: the distinct `ARABIC_LETTER_TEMPLATES` chars, hamza seats
and ة/ى included, plus the لا ligature; math: the digit/operator
subset of `GLYPH_TEMPLATES`) appear in the labels, which are
missing entirely, and which are thin (present in exactly one
sample). Twenty distinct words built from twelve letters must not
read as proof over the whole alphabet, and the missing list is
the next capture session's shopping list.

**Correction churn** is reported per kind beside the raw/final
pair: both-correct, fixed-by-correction (raw wrong, final
right), broken-by-correction (raw right, final wrong), and
both-wrong (Arabic on base-word correctness, math on raw/final
text). Equal raw and final totals can hide a correction step
that fixed five samples and broke five; the churn line cannot.

**Label-length buckets** are reported per kind beside inventory
coverage: short/medium/long by code-point length (Arabic base
label — written tashkeel does not lengthen a word — buckets
≤3 / 4–5 / ≥6; math full label, ≤3 / 4–6 / ≥7), each with its
correct count. A session of three-letter words is not proof over
long words or long expressions, and the empty long bucket is
part of the report, not an omission.

**Confidence calibration** is reported per kind beside correction
churn: correct counts in low (<0.5) / medium (0.5–<0.8) / high
(≥0.8) confidence bands (Arabic on base-word correctness, math on
final text), plus an unknown band for a missing, non-finite, or
out-of-[0,1] confidence — never clamped into a band it never
claimed. The recognizer's confidence is a template-distance score,
not a probability; the bands exist so a headline earned at low
confidence, or wrong at high confidence, reads that way in the
first real-pen session instead of hiding behind the bare count.

**Character error rate (CER)** is reported per kind beside word
accuracy: total code-point edit distance over total expected
characters, over **all** rows of the kind (correct rows included —
a misses-only denominator would inflate it; Arabic compares base
label to tashkeel-stripped reading, math the full expression).
0/5 words can mean five one-letter misses (low CER, nearly there)
or five unrelated readings (CER near or past 100%); the word
headline alone cannot tell those apart. CER is **uncapped** —
spurious extra letters can push it past 100%, and capping would
hide exactly that — and it is diagnostic only, never pooled
across kinds and never a substitute for the word/expression
headline. With no samples it is absent (no data), never 0%.

## Integrity rules (what may enter the real-pen headline)

A sample counts as real-pen only if **all** hold; anything else is
printed as `EXCLUDED ... reason=...` and never counted:

- `source` is exactly `real-pen`;
- `device` and `writer` are present and not placeholders
  (`n/a`, `none`, `unknown`, or anything mentioning
  synthetic/example/template/mock/demo);
- `label` is non-empty and `kind` is `arabic-word` or `math`;
- `strokes` is non-empty, every stroke has points, and every point
  has finite `x`/`y`;
- its stroke fingerprint is not a duplicate of an earlier counted
  sample, and does not match the shipped `example.json` strokes —
  exact or rescaled/translated — whatever its `source` claims.

Guarded by `tests/samples.test.js` (synthetic fixtures only; the
repo's real-pen count is still 0).

## Capture checklist (what makes a sample useful)

- Dotted letters in all dot styles the writer naturally uses
  (tick, arc, filled blob) — clean blob dots are a measured weak
  spot, see `docs/recognition-handoff.md`.
- Words with and without written diacritics, labeled as written.
- Mixed Arabic + math lines labeled in full.
- Several writers if possible; one writer's habits are not a proof.
