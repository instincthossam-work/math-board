"use strict";
/* Score independent handwriting samples against the recognizer.
   Usage: node samples/evaluate.js samples/*.json
   Headline counts real-pen samples only; synthetic/example samples are
   reported separately and never presented as handwriting proof.

   Integrity rules (a sample reaches the real-pen headline only if ALL
   hold; anything else is excluded with a printed reason, never
   silently counted):
   - source is exactly "real-pen";
   - device and writer are present and not placeholders
     (n/a, none, unknown, template/example/synthetic mentions);
   - label is non-empty and kind is "arabic-word" or "math";
   - strokes is a non-empty array of non-empty point lists with
     finite x/y coordinates;
   - its stroke fingerprint is not a duplicate of an earlier counted
     sample, and does not match the shipped example.json strokes
     (exact or rescaled/translated) whatever its source claims.

   Scoring is reported per kind, never pooled (Dot, Issue #1
   8228390516): Arabic base-word raw/final, exact marked (tashkeel)
   transcription, and math are three separate numbers. Base-word
   comparison is NFC with only the reviewed tashkeel marks removed
   (U+064B–U+0652, U+0670); hamza seats and every other letter stay
   significant, so أ ≠ ا and ة ≠ ه here. Exact marked transcription
   is unsupported today (recognizer diacritics: not-transcribed), so
   it is reported as unsupported with its exact-match count, never
   as an accuracy the product claims. The full intended spelling
   stays in each sample's label and in every report row. Misses are
   additionally broken down per kind (empty / one letter off /
   farther, with the most frequent expected→got pairs) so a pen
   session shows what to fix first; that breakdown is diagnostic,
   never a pooled accuracy. Real-pen rows also break down by writer
   (per kind, never pooled) so one writer's habits cannot silently
   become the headline: a session that is 90% one writer must read
   that way, not as general handwriting proof. Label coverage is
   reported beside it (distinct base labels per kind, and the most
   repeated label's share) so fifty samples of one word cannot
   read as fifty words of proof either. Rows also break down by
   device the same way, so a session captured on one tablet/pen
   cannot silently pass as device-general proof. Letter/symbol
   inventory coverage sits beside label coverage: twenty distinct
   words built from twelve letters are not proof over the whole
   alphabet the recognizer claims, so present/missing/thin (one
   sample only) inventory entries are printed per kind. Label
   length buckets sit beside that: a session of three-letter
   words (جذر) is not proof over long words (معادلة) or long
   expressions, so short/medium/long counts with their correct
   counts are printed per kind, never pooled. Correction churn
   sits beside the raw/final pair: equal raw and final totals
   can hide corrections that fixed some samples and broke
   others, so both-correct / fixed-by-correction /
   broken-by-correction / both-wrong are printed per kind.
   Confidence calibration sits beside that: the recognizer
   returns a confidence per reading, so correct counts are
   printed per confidence band per kind — a headline earned
   at low confidence, or wrong at high confidence, must read
   that way instead of hiding behind the bare correct count.
   Misses also carry an operation taxonomy: a one-letter miss
   can be a substitution (same length), a dropped letter
   (reading shorter), or an extra letter (reading longer) —
   three different fixes (template vs segmentation vs spurious
   stroke) that the near/far split alone cannot tell apart.
   Distance 2+ is "multiple" with no operation claimed, since
   several edit paths can explain it. Character error rate sits
   beside word accuracy: 0/5 words can mean five one-letter
   misses or five unrelated readings, so total edit distance
   over total expected characters is printed per kind (uncapped
   — extra letters can push it past 100%), never pooled and
   never a substitute for the word/expression headline. */
const fs = require("fs");
const path = require("path");
const H = require("../handwriting.js");

const PLACEHOLDER = /^(n\/?a|none|unknown|-|—|tbd)$/i;
const FAKE_HINT = /synthetic|example|template|mock|demo/i;
/* Reviewed tashkeel only: fathatan..sukun (U+064B–U+0652) plus
   superscript alef (U+0670) — the same set handwriting tests guard.
   Hamza marks/seats (U+0653–U+0655, أ إ آ ؤ ئ ء) are NOT removed. */
const TASHKEEL = /[\u064B-\u0652\u0670]/g;
const stripTashkeel = s => String(s ?? "").normalize("NFC")
  .replace(TASHKEEL, "");
const hasTashkeel = s => stripTashkeel(s) !==
  String(s ?? "").normalize("NFC");

/* Code-point Levenshtein, for classifying misses only (never a
   score): distance 1 = one letter off, 2+ = a different reading.
   Arabic letters are single code points after NFC, so a hamza-seat
   miss (أ read as ا) is distance 1, not a far miss. */
function editDistance(a, b) {
  const x = [...String(a ?? "")], y = [...String(b ?? "")];
  let prev = y.map((_, j) => j + 1);
  prev.unshift(0);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++)
      cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1,
        prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)));
    prev = cur;
  }
  return x.length ? prev[y.length] : y.length;
}

/* Operation taxonomy for one miss, claimed only where it is
   unambiguous: empty reading, or distance 1 split by length
   (same length = substitution, reading shorter = a letter was
   dropped, reading longer = an extra letter appeared).
   Distance 2+ is "multiple" — transpositions and compound
   errors have several edit paths, so no single operation is
   asserted for them. */
function missOperation(expected, got) {
  if (!got) return "empty";
  if (editDistance(expected, got) !== 1) return "multiple";
  const e = [...String(expected ?? "")].length;
  const g = [...String(got ?? "")].length;
  return g === e ? "substitution" : g < e ? "dropped" : "extra";
}

/* Miss breakdown for one kind's rows: empty output vs near
   (distance 1) vs far (2+), the operation taxonomy above
   (partitioning the same misses), plus the most frequent
   expected→got pairs (top 5, deterministic order). Computed on
   the final text, per kind, never pooled across kinds; Arabic
   uses base label vs tashkeel-stripped reading, so a marked
   sample whose base word is right contributes no miss here. */
function missBreakdown(pairs) {
  const out = { n: pairs.length, empty: 0, near: 0, far: 0,
    operations: { substitution: 0, dropped: 0, extra: 0,
      multiple: 0, empty: 0 },
    confusions: [] };
  const counts = new Map();
  for (const { expected, got } of pairs) {
    if (!got) out.empty++;
    else if (editDistance(expected, got) === 1) out.near++;
    else out.far++;
    out.operations[missOperation(expected, got)]++;
    const key = `${expected}\u0000${got}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  out.confusions = [...counts.entries()]
    .map(([key, count]) => {
      const [expected, got] = key.split("\u0000");
      return { expected, got, count };
    })
    .sort((a, b) => b.count - a.count ||
      a.expected.localeCompare(b.expected) ||
      a.got.localeCompare(b.got))
    .slice(0, 5);
  return out;
}

/* Character error rate for one kind's rows (ALL rows, correct
   included — a misses-only denominator would inflate it):
   total code-point edit distance over total expected
   code points. Uncapped: a reading longer than its label can
   push CER past 1, and capping would hide exactly the spurious
   output it should expose. cer is null when there are no
   expected characters, so an empty headline reads as no data,
   never as 0% error. Diagnostic beside word accuracy, per
   kind, never pooled. */
function characterError(pairs) {
  let edits = 0, expectedChars = 0;
  for (const { expected, got } of pairs) {
    edits += editDistance(expected, got);
    expectedChars += [...String(expected ?? "")].length;
  }
  return { n: pairs.length, edits, expectedChars,
    cer: expectedChars ? edits / expectedChars : null };
}

function fingerprint(strokes, normalized) {
  const pts = [];
  for (const s of strokes) {
    pts.push("|");
    for (const p of s.points) pts.push([p.x, p.y]);
  }
  if (!normalized)
    return pts.map(p => p === "|" ? p
      : `${Math.round(p[0] * 100) / 100},${Math.round(p[1] * 100) / 100}`)
      .join(";");
  const xy = pts.filter(p => p !== "|");
  const xs = xy.map(p => p[0]), ys = xy.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const scale = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  return pts.map(p => p === "|" ? p
    : `${Math.round((p[0] - minX) / scale * 1000) / 1000},` +
      `${Math.round((p[1] - minY) / scale * 1000) / 1000}`).join(";");
}

function exampleFingerprints() {
  try {
    const ex = JSON.parse(fs.readFileSync(
      path.join(__dirname, "example.json"), "utf8"));
    return new Set(ex.flatMap(s => [fingerprint(s.strokes, false),
      fingerprint(s.strokes, true)]));
  } catch { return new Set(); }
}

function validate(s) {
  if (!s.label.trim()) return "empty label";
  if (s.kind !== "arabic-word" && s.kind !== "math")
    return `kind must be arabic-word|math, got ${JSON.stringify(s.kind)}`;
  if (!s.strokes.length) return "no strokes";
  for (const st of s.strokes) {
    if (!st || !Array.isArray(st.points) || !st.points.length)
      return "stroke with no points";
    for (const p of st.points)
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y))
        return "non-finite point coordinate";
  }
  if (s.source === "real-pen") {
    for (const f of ["device", "writer"]) {
      const v = typeof s[f] === "string" ? s[f].trim() : "";
      if (!v || PLACEHOLDER.test(v) || FAKE_HINT.test(v))
        return `real-pen requires a real ${f}, got ${JSON.stringify(s[f])}`;
    }
  }
  return null;
}

function score(s, source) {
  const r = s.kind === "math"
    ? H.recognizeMathExpression(s.strokes)
    : H.recognizeArabicWord(s.strokes);
  const rawText = r.rawText ?? r.text;
  const nfc = v => String(v ?? "").normalize("NFC");
  const row = { label: s.label, kind: s.kind, source,
    writer: typeof s.writer === "string" ? s.writer.trim() : "",
    device: typeof s.device === "string" ? s.device.trim() : "",
    rawText, text: r.text,
    confidence: Number.isFinite(r.confidence) ? r.confidence : null,
    rawOk: nfc(rawText) === nfc(s.label),
    textOk: nfc(r.text) === nfc(s.label) };
  if (s.kind === "arabic-word") {
    row.baseLabel = stripTashkeel(s.label);
    row.baseRawOk = stripTashkeel(rawText) === row.baseLabel;
    row.baseTextOk = stripTashkeel(r.text) === row.baseLabel;
    row.marked = hasTashkeel(s.label);
    row.markedStatus = row.marked ? "unsupported" : "not-marked";
  }
  return row;
}

/* Label coverage for one kind's rows: how many distinct labels
   the denominator actually spans, and how much of it is the single
   most repeated label. Arabic counts distinct BASE labels, so a
   marked and unmarked spelling of one word is one word of
   coverage, not two. Diagnostic breadth, never a score. */
function coverage(rows, keyOf) {
  const counts = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let topLabel = null, topCount = 0;
  for (const [k, c] of [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    topLabel = k; topCount = c; break;
  }
  return { n: rows.length, distinct: counts.size, topLabel, topCount };
}

/* Inventory coverage for one kind's rows: which entries of the
   recognizer's own claimed inventory actually appear in the
   labels, which never appear, and which appear in exactly one
   sample (thin — a single sighting is not coverage of that
   letter). Arabic inventory is the distinct chars of
   ARABIC_LETTER_TEMPLATES (hamza seats and ة/ى included, plus
   the لا ligature as its own entry), counted on base labels so
   tashkeel neither adds nor hides a letter. Math inventory is
   the digit/operator subset of GLYPH_TEMPLATES. Counts are
   samples containing the entry, not occurrences. Diagnostic
   breadth, never a score. */
const ARABIC_INVENTORY = [...new Set(
  (H.ARABIC_LETTER_TEMPLATES || []).map(([c]) => c))];
const MATH_INVENTORY = [...new Set(
  (H.GLYPH_TEMPLATES || []).map(([c]) => c))]
  .filter(c => /^[0-9+\-=×÷/()<>≤≥≠→∞!√%π]$/.test(c));
function inventoryCoverage(rows, inventory, labelOf) {
  const counts = {};
  for (const entry of inventory) counts[entry] = 0;
  for (const r of rows) {
    const label = labelOf(r);
    for (const entry of inventory)
      if (label.includes(entry)) counts[entry]++;
  }
  return { inventory: inventory.length,
    present: inventory.filter(e => counts[e] > 0),
    missing: inventory.filter(e => counts[e] === 0),
    thin: inventory.filter(e => counts[e] === 1),
    counts };
}

/* Label-length buckets for one kind's rows: short/medium/long by
   code-point length of the label (Arabic: base label, so written
   tashkeel does not lengthen a word; math: the full label).
   Correct counts travel with each bucket so a headline earned
   entirely on short labels reads that way. Diagnostic breadth,
   never a pooled score. */
const LENGTH_BUCKETS = {
  "arabic-word": [["short (<=3)", 3], ["medium (4-5)", 5],
    ["long (>=6)", Infinity]],
  math: [["short (<=3)", 3], ["medium (4-6)", 6],
    ["long (>=7)", Infinity]],
};
function lengthBuckets(rows, kind, labelOf, okOf) {
  const defs = LENGTH_BUCKETS[kind];
  const out = defs.map(([name]) => ({ name, n: 0, correct: 0 }));
  for (const r of rows) {
    const len = [...labelOf(r)].length;
    const i = defs.findIndex(([, max]) => len <= max);
    out[i].n++;
    if (okOf(r)) out[i].correct++;
  }
  return out;
}

/* Correction churn for one kind's rows: what the raw->final
   step actually did, sample by sample. Net raw vs final totals
   cannot show this — raw 40/50 and final 40/50 may mean the
   correction step did nothing, or fixed five and broke five.
   Arabic churn is on base-word correctness (marked exactness is
   unsupported, never churn); math on raw/final text. Diagnostic,
   never a pooled score. */
function correctionChurn(rows, rawOkOf, textOkOf) {
  const out = { n: rows.length, bothCorrect: 0, fixed: 0,
    broken: 0, bothWrong: 0 };
  for (const r of rows) {
    const raw = !!rawOkOf(r), text = !!textOkOf(r);
    if (raw && text) out.bothCorrect++;
    else if (!raw && text) out.fixed++;
    else if (raw && !text) out.broken++;
    else out.bothWrong++;
  }
  return out;
}

/* Confidence calibration for one kind's rows: correct counts
   per confidence band. The recognizer's confidence is a
   template-distance score, not a probability, so bands are
   coarse (<0.5 / 0.5-<0.8 / >=0.8) and a missing, non-finite,
   or out-of-[0,1] confidence lands in its own unknown band
   rather than being clamped into a band it never claimed.
   Arabic correctness is base-word, math is final text.
   Diagnostic, never a pooled score. */
const CONFIDENCE_BANDS = [["low (<0.5)", 0.5],
  ["medium (0.5-<0.8)", 0.8], ["high (>=0.8)", Infinity]];
function confidenceBuckets(rows, okOf) {
  const out = CONFIDENCE_BANDS.map(([name]) =>
    ({ name, n: 0, correct: 0 }));
  out.push({ name: "unknown", n: 0, correct: 0 });
  for (const r of rows) {
    const c = r.confidence;
    const i = Number.isFinite(c) && c >= 0 && c <= 1
      ? CONFIDENCE_BANDS.findIndex(([, max]) => c < max ||
          (max === Infinity && c <= 1))
      : out.length - 1;
    out[i].n++;
    if (okOf(r)) out[i].correct++;
  }
  return out;
}

function evaluate(samples) {
  const rows = [], excluded = [];
  const seen = new Set(), exampleFp = exampleFingerprints();
  for (const s of samples) {
    if (!s || typeof s.label !== "string" || !Array.isArray(s.strokes))
      throw new Error(`malformed sample: ${JSON.stringify(s).slice(0, 80)}`);
    const source = s.source || "unspecified";
    const reject = reason => excluded.push({ label: s.label, source, reason });
    const problem = validate(s);
    if (problem) { reject(problem); continue; }
    if (exampleFp.has(fingerprint(s.strokes, false)) ||
        exampleFp.has(fingerprint(s.strokes, true))) {
      if (source === "real-pen")
        reject("strokes match shipped example.json (synthetic template)");
      else rows.push(score(s, source)); // honest example: reported, not proof
      continue;
    }
    if (source === "real-pen") {
      const fp = fingerprint(s.strokes, false);
      if (seen.has(fp)) { reject("duplicate stroke fingerprint"); continue; }
      seen.add(fp);
    }
    rows.push(score(s, source));
  }
  const real = rows.filter(r => r.source === "real-pen");
  const other = rows.filter(r => r.source !== "real-pen");
  /* Per-kind tallies only; no pooled raw/text across kinds, and no
     pooled Arabic number that hides marked transcription inside
     base-word accuracy (or the reverse). */
  const tally = rs => {
    const ar = rs.filter(r => r.kind === "arabic-word");
    const marked = ar.filter(r => r.marked);
    const math = rs.filter(r => r.kind === "math");
    return { n: rs.length,
      arabic: { n: ar.length,
        baseRaw: ar.filter(r => r.baseRawOk).length,
        baseText: ar.filter(r => r.baseTextOk).length,
        marked: { n: marked.length, status: "unsupported",
          exactRaw: marked.filter(r => r.rawOk).length,
          exactText: marked.filter(r => r.textOk).length },
        misses: missBreakdown(ar.filter(r => !r.baseTextOk)
          .map(r => ({ expected: r.baseLabel,
            got: stripTashkeel(r.text) }))),
        coverage: coverage(ar, r => r.baseLabel),
        letters: inventoryCoverage(ar, ARABIC_INVENTORY,
          r => r.baseLabel),
        lengths: lengthBuckets(ar, "arabic-word",
          r => r.baseLabel, r => r.baseTextOk),
        churn: correctionChurn(ar,
          r => r.baseRawOk, r => r.baseTextOk),
        confidence: confidenceBuckets(ar,
          r => r.baseTextOk),
        characterError: characterError(ar.map(r =>
          ({ expected: r.baseLabel,
            got: stripTashkeel(r.text) }))) },
      math: { n: math.length,
        raw: math.filter(r => r.rawOk).length,
        text: math.filter(r => r.textOk).length,
        misses: missBreakdown(math.filter(r => !r.textOk)
          .map(r => ({ expected: String(r.label).normalize("NFC"),
            got: String(r.text ?? "").normalize("NFC") }))),
        coverage: coverage(math,
          r => String(r.label).normalize("NFC")),
        symbols: inventoryCoverage(math, MATH_INVENTORY,
          r => String(r.label).normalize("NFC")),
        lengths: lengthBuckets(math, "math",
          r => String(r.label).normalize("NFC"),
          r => r.textOk),
        churn: correctionChurn(math,
          r => r.rawOk, r => r.textOk),
        confidence: confidenceBuckets(math,
          r => r.textOk),
        characterError: characterError(math.map(r =>
          ({ expected: String(r.label).normalize("NFC"),
            got: String(r.text ?? "").normalize("NFC") }))) } };
  };
  /* Per-writer split of the same rows (named writers only; unnamed
     rows stay in the group totals above but form no writer line).
     Arabic and math stay separate inside each writer, exactly as
     in the group tally — this answers "whose hand is this number
     about", never a new pooled accuracy. */
  const byWriter = rs => {
    const groups = new Map();
    for (const r of rs) {
      if (!r.writer || PLACEHOLDER.test(r.writer) ||
          FAKE_HINT.test(r.writer)) continue;
      if (!groups.has(r.writer)) groups.set(r.writer, []);
      groups.get(r.writer).push(r);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([writer, wrs]) => {
        const ar = wrs.filter(r => r.kind === "arabic-word");
        const math = wrs.filter(r => r.kind === "math");
        return { writer, n: wrs.length,
          devices: [...new Set(wrs.map(r => r.device).filter(Boolean))]
            .sort(),
          arabic: { n: ar.length,
            baseText: ar.filter(r => r.baseTextOk).length },
          math: { n: math.length,
            text: math.filter(r => r.textOk).length } };
      });
  };
  /* Per-device split, mirroring byWriter: named devices only,
     arabic and math separate inside each device, writers listed
     so a device line never hides whose hand produced it. This
     answers "which tablet/pen is this number about" — one
     device's sampling rate and palm rejection are not every
     device's. */
  const byDevice = rs => {
    const groups = new Map();
    for (const r of rs) {
      if (!r.device || PLACEHOLDER.test(r.device) ||
          FAKE_HINT.test(r.device)) continue;
      if (!groups.has(r.device)) groups.set(r.device, []);
      groups.get(r.device).push(r);
    }
    return [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([device, drs]) => {
        const ar = drs.filter(r => r.kind === "arabic-word");
        const math = drs.filter(r => r.kind === "math");
        return { device, n: drs.length,
          writers: [...new Set(drs.map(r => r.writer)
            .filter(w => w && !PLACEHOLDER.test(w) &&
              !FAKE_HINT.test(w)))].sort(),
          arabic: { n: ar.length,
            baseText: ar.filter(r => r.baseTextOk).length },
          math: { n: math.length,
            text: math.filter(r => r.textOk).length } };
      });
  };
  const realTally = tally(real), otherTally = tally(other);
  realTally.byWriter = byWriter(real);
  otherTally.byWriter = byWriter(other);
  realTally.byDevice = byDevice(real);
  otherTally.byDevice = byDevice(other);
  return { rows, excluded, real: realTally, other: otherTally };
}

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: node samples/evaluate.js <samples.json> [...]");
    process.exit(2);
  }
  const samples = files.flatMap(f => JSON.parse(fs.readFileSync(f, "utf8")));
  const { rows, excluded, real, other } = evaluate(samples);
  for (const e of excluded)
    console.log(`EXCLUDED [${e.source}] label=${e.label} reason=${e.reason}`);
  /* A marked label whose base word is right is not a miss; exact
     marked transcription is unsupported and reported below. */
  for (const r of rows.filter(r => r.kind === "math" ? !r.textOk
      : !r.baseTextOk))
    console.log(`MISS [${r.source}] ${r.kind} label=${r.label} ` +
      `raw=${r.rawText} text=${r.text}`);
  const report = (name, t) => {
    if (!t.n) { console.log(`${name}: 0 samples`); return; }
    if (t.arabic.n)
      console.log(`${name} arabic base-word: raw ` +
        `${t.arabic.baseRaw}/${t.arabic.n} text ` +
        `${t.arabic.baseText}/${t.arabic.n}`);
    if (t.arabic.marked.n)
      console.log(`${name} arabic marked transcription: unsupported ` +
        `(exact raw ${t.arabic.marked.exactRaw}/${t.arabic.marked.n} ` +
        `exact text ${t.arabic.marked.exactText}/${t.arabic.marked.n})`);
    if (t.math.n)
      console.log(`${name} math: raw ${t.math.raw}/${t.math.n} ` +
        `text ${t.math.text}/${t.math.n}`);
    const missLine = (kind, m) => {
      if (!m.n) return;
      const top = m.confusions
        .map(c => `${c.expected}→${c.got || "∅"}×${c.count}`)
        .join(", ");
      const ops = m.operations;
      console.log(`${name} ${kind} misses: ${m.n} ` +
        `(empty ${m.empty}, near ${m.near}, far ${m.far}; ` +
        `substitution ${ops.substitution}, dropped ${ops.dropped}, ` +
        `extra ${ops.extra}, multiple ${ops.multiple})` +
        (top ? ` top: ${top}` : ""));
    };
    missLine("arabic base-word", t.arabic.misses);
    missLine("math", t.math.misses);
    const covLine = (kind, c) => {
      if (!c || !c.n) return;
      console.log(`${name} ${kind} coverage: ${c.distinct} ` +
        `distinct label(s) over ${c.n} sample(s), ` +
        `top ${c.topLabel}×${c.topCount}`);
    };
    covLine("arabic base-word", t.arabic.coverage);
    covLine("math", t.math.coverage);
    const invLine = (kind, noun, inv) => {
      if (!inv || !inv.present.length) return;
      console.log(`${name} ${kind} ${noun}: ` +
        `${inv.present.length}/${inv.inventory} present` +
        (inv.missing.length
          ? `, missing: ${inv.missing.join(" ")}` : ", none missing") +
        (inv.thin.length
          ? `, thin (1 sample): ${inv.thin.join(" ")}` : ""));
    };
    invLine("arabic", "letters", t.arabic.letters);
    invLine("math", "symbols", t.math.symbols);
    const lenLine = (kind, buckets) => {
      if (!buckets || !buckets.some(b => b.n)) return;
      console.log(`${name} ${kind} label lengths: ` +
        buckets.map(b => `${b.name} ${b.correct}/${b.n}`)
          .join(", "));
    };
    lenLine("arabic base-word", t.arabic.lengths);
    lenLine("math", t.math.lengths);
    const churnLine = (kind, c) => {
      if (!c || !c.n) return;
      console.log(`${name} ${kind} correction churn: ` +
        `both-correct ${c.bothCorrect}, fixed ${c.fixed}, ` +
        `broken ${c.broken}, both-wrong ${c.bothWrong} ` +
        `(of ${c.n})`);
    };
    churnLine("arabic base-word", t.arabic.churn);
    churnLine("math", t.math.churn);
    const confLine = (kind, bands) => {
      if (!bands || !bands.some(b => b.n)) return;
      console.log(`${name} ${kind} confidence: ` +
        bands.map(b => `${b.name} ${b.correct}/${b.n}`)
          .join(", "));
    };
    confLine("arabic base-word", t.arabic.confidence);
    confLine("math", t.math.confidence);
    const cerLine = (kind, c) => {
      if (!c || !c.n) return;
      console.log(`${name} ${kind} character error: ` +
        `${c.edits} edit(s) / ${c.expectedChars} expected ` +
        `char(s) (CER ${(c.cer * 100).toFixed(1)}%, uncapped)`);
    };
    cerLine("arabic base-word", t.arabic.characterError);
    cerLine("math", t.math.characterError);
    for (const w of t.byWriter || []) {
      const parts = [`n=${w.n}`];
      if (w.arabic.n)
        parts.push(`arabic base text ${w.arabic.baseText}/${w.arabic.n}`);
      if (w.math.n) parts.push(`math text ${w.math.text}/${w.math.n}`);
      if (w.devices.length) parts.push(`devices: ${w.devices.join(", ")}`);
      console.log(`${name} writer ${w.writer}: ${parts.join(" ")}`);
    }
    for (const d of t.byDevice || []) {
      const parts = [`n=${d.n}`];
      if (d.arabic.n)
        parts.push(`arabic base text ${d.arabic.baseText}/${d.arabic.n}`);
      if (d.math.n) parts.push(`math text ${d.math.text}/${d.math.n}`);
      if (d.writers.length)
        parts.push(`writers: ${d.writers.join(", ")}`);
      console.log(`${name} device ${d.device}: ${parts.join(" ")}`);
    }
  };
  report("real-pen", real);
  if (other.n) report("non-real (not proof)", other);
  if (excluded.length)
    console.log(`excluded: ${excluded.length} (never counted, see above)`);
  if (!real.n)
    console.log("no real-pen samples yet — headline is empty, not 100%");
}
module.exports = { evaluate, fingerprint, validate, stripTashkeel,
  editDistance, missBreakdown, missOperation, coverage,
  inventoryCoverage, lengthBuckets, LENGTH_BUCKETS, correctionChurn,
  confidenceBuckets, CONFIDENCE_BANDS, characterError,
  ARABIC_INVENTORY, MATH_INVENTORY };
