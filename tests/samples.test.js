"use strict";
/* Integrity guards for samples/evaluate.js: nothing synthetic,
   duplicated, empty, or incompletely documented may enter the
   real-pen headline. All fixtures here are synthetic test data;
   real-pen count in the repo remains 0. */
const assert = require("assert");
const { evaluate, stripTashkeel, editDistance, missBreakdown } =
  require("../samples/evaluate.js");
const ex = require("../samples/example.json")[0];
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };

const jitter = (strokes, dx) => strokes.map(s => ({
  points: s.points.map((p, i) => ({ x: p.x + dx + (i % 3), y: p.y + (i % 2), t: p.t })),
}));
const real = (strokes, extra = {}) => ({ label: "جذر", kind: "arabic-word",
  source: "real-pen", device: "TestTab Pen", writer: "w1", strokes, ...extra });

// honest example: reported separately, never in headline
let r = evaluate([ex]);
ok(r.real.n === 0 && r.other.n === 1 && r.excluded.length === 0,
  "example stays non-real");

// example strokes relabeled real-pen (full fake metadata): excluded
r = evaluate([{ ...ex, source: "real-pen", device: "TestTab Pen", writer: "w1" }]);
ok(r.real.n === 0 && r.excluded.length === 1 &&
   /example\.json/.test(r.excluded[0].reason), "relabeled example excluded");

// rescaled/translated copy of example strokes: excluded
const scaled = ex.strokes.map(s => ({ points: s.points.map(p =>
  ({ x: p.x * 2 + 500, y: p.y * 2 + 300, t: p.t })) }));
r = evaluate([real(scaled)]);
ok(r.real.n === 0 && /example\.json/.test(r.excluded[0].reason),
  "rescaled example copy excluded");

// placeholder / missing provenance: excluded with reason
for (const extra of [{ device: "n/a" }, { device: "none — template strokes" },
    { writer: "" }, { device: undefined }, { writer: "unknown" }]) {
  r = evaluate([real(jitter(ex.strokes, 7), extra)]);
  ok(r.real.n === 0 && r.excluded.length === 1,
    `bad provenance excluded: ${JSON.stringify(extra)}`);
}

// empty / degenerate / non-finite / unlabeled / bad kind: excluded
for (const s of [real([]), real([{ points: [] }]),
    real([{ points: [{ x: NaN, y: 1 }] }]),
    real(jitter(ex.strokes, 7), { label: "  " }),
    real(jitter(ex.strokes, 7), { kind: undefined })]) {
  r = evaluate([s]);
  ok(r.real.n === 0 && r.excluded.length === 1,
    `invalid sample excluded: ${r.excluded[0].reason}`);
}

// duplicate stroke fingerprint counted once
const a = real(jitter(ex.strokes, 7));
r = evaluate([a, { ...a }, real(jitter(ex.strokes, 40))]);
ok(r.real.n === 2 && r.excluded.length === 1 &&
   /duplicate/.test(r.excluded[0].reason), "duplicate counted once");

// a documented, non-example sample does enter the headline
r = evaluate([a]);
ok(r.real.n === 1 && r.excluded.length === 0, "valid sample counted");

// synthetic source never enters headline even when valid
r = evaluate([{ ...a, source: "synthetic-v2" }]);
ok(r.real.n === 0 && r.other.n === 1, "synthetic stays non-real");

// structurally malformed input still throws (file error, not a score)
assert.throws(() => evaluate([{ label: 3, strokes: [] }])); passed++;

/* --- Per-kind scoring split (Dot, Issue #1 8228390516) ---
   Arabic base-word, exact marked transcription (unsupported), and
   math are separate numbers; kinds are never pooled. Fixtures are
   synthetic; the real-pen denominator stays 0 in the repo. */

// stripTashkeel removes only reviewed marks, keeps hamza/ة/ى distinct
ok(stripTashkeel("جَذْرٌ") === "جذر", "fatha/sukun/tanween removed");
ok(stripTashkeel("مُعَادَلَة") === "معادلة", "damma/fatha removed, ة kept");
ok(stripTashkeel("هٰذا") === "هذا", "superscript alef U+0670 removed");
ok(stripTashkeel("إحصاء") === "إحصاء" &&
   stripTashkeel("أوجد") === "أوجد" &&
   stripTashkeel("مؤشر") === "مؤشر" &&
   stripTashkeel("رئيسي") === "رئيسي",
  "hamza seats are base letters, never folded");
ok(stripTashkeel("أ") === "أ", "NFC composes alef+hamza before compare");
ok(stripTashkeel("على") === "على", "ى is not folded to ي");

// marked label, base word read correctly: base counts, marked does not
const markedSynthetic = { label: "جَذْر", kind: "arabic-word",
  source: "synthetic-fixture", strokes: jitter(ex.strokes, 7) };
r = evaluate([markedSynthetic]);
ok(r.rows[0].label === "جَذْر", "full intended spelling kept in row");
ok(r.rows[0].baseLabel === "جذر" && r.rows[0].baseRawOk &&
   r.rows[0].baseTextOk, "marked sample base-word raw/text counted");
ok(r.rows[0].marked && r.rows[0].markedStatus === "unsupported" &&
   !r.rows[0].rawOk && !r.rows[0].textOk,
  "exact marked transcription unsupported, not a base-word miss");
ok(r.other.arabic.n === 1 && r.other.arabic.baseText === 1 &&
   r.other.arabic.marked.n === 1 &&
   r.other.arabic.marked.status === "unsupported" &&
   r.other.arabic.marked.exactText === 0,
  "tally separates base-word from marked");

// kinds never pooled: arabic (marked+plain) and math stay apart
r = evaluate([markedSynthetic,
  { label: "جذر", kind: "arabic-word", source: "synthetic-fixture",
    strokes: jitter(ex.strokes, 40) },
  { label: "x+1", kind: "math", source: "synthetic-fixture",
    strokes: jitter(ex.strokes, 80) }]);
ok(r.other.n === 3 && r.other.arabic.n === 2 && r.other.math.n === 1 &&
   r.other.raw === undefined && r.other.text === undefined,
  "no pooled raw/text across kinds");
ok(r.other.arabic.baseRaw === 2 && r.other.arabic.baseText === 2 &&
   r.other.arabic.marked.n === 1,
  "base-word 2/2 while marked stays its own unsupported line");
ok(r.other.math.raw === 0 && r.other.math.text === 0,
  "math miss counted only in math");

// unmarked arabic creates no marked line; hamza label stays distinct
r = evaluate([{ label: "أجذر", kind: "arabic-word",
  source: "synthetic-fixture", strokes: jitter(ex.strokes, 7) }]);
ok(r.other.arabic.marked.n === 0 && r.rows[0].baseLabel === "أجذر" &&
   !r.rows[0].baseTextOk,
  "أ in label is significant: reading جذر is a base-word miss");

// real-pen marked sample lands in real.arabic, headline still split
r = evaluate([real(jitter(ex.strokes, 7), { label: "جَذْر" })]);
ok(r.real.n === 1 && r.real.arabic.baseText === 1 &&
   r.real.arabic.marked.n === 1 &&
   r.real.arabic.marked.exactText === 0 && r.real.math.n === 0,
  "real-pen marked sample: base counted, marked unsupported");

/* --- Miss breakdown: empty / near (1 letter) / far, per kind ---
   Diagnostic only, never pooled; marked-correct-base is no miss. */
ok(editDistance("جذر", "جذر") === 0, "distance 0 identical");
ok(editDistance("أجذر", "جذر") === 1, "hamza-seat miss is near");
ok(editDistance("معادلة", "جذر") >= 2, "different word is far");
ok(editDistance("", "جذر") === 3 && editDistance("جذر", "") === 3,
  "empty side distance is the other length");
ok(editDistance("x+1", "x-1") === 1, "math one-symbol miss is near");

let mb = missBreakdown([
  { expected: "أجذر", got: "جذر" },
  { expected: "أجذر", got: "جذر" },
  { expected: "معادلة", got: "جذر" },
  { expected: "قلم", got: "" },
]);
ok(mb.n === 4 && mb.near === 2 && mb.far === 1 && mb.empty === 1,
  "breakdown buckets empty/near/far");
ok(mb.confusions[0].expected === "أجذر" &&
   mb.confusions[0].got === "جذر" && mb.confusions[0].count === 2,
  "top confusion first with its count");
ok(missBreakdown([]).n === 0 &&
   missBreakdown([]).confusions.length === 0, "no misses, no pairs");

// end-to-end: arabic and math misses stay in their own kind
r = evaluate([
  { label: "جذر", kind: "arabic-word",
    source: "synthetic-fixture", strokes: jitter(ex.strokes, 7) },
  { label: "أجذر", kind: "arabic-word",
    source: "synthetic-fixture", strokes: jitter(ex.strokes, 40) },
  { label: "معادلة", kind: "arabic-word",
    source: "synthetic-fixture", strokes: jitter(ex.strokes, 80) },
  { label: "جَذْر", kind: "arabic-word",
    source: "synthetic-fixture", strokes: jitter(ex.strokes, 120) },
  { label: "x+1", kind: "math",
    source: "synthetic-fixture", strokes: jitter(ex.strokes, 160) },
]);
ok(r.other.arabic.misses.n === 2 &&
   r.other.arabic.misses.near === 1 &&
   r.other.arabic.misses.far === 1 &&
   r.other.arabic.misses.empty === 0,
  "arabic misses: 1 near + 1 far, marked-correct-base excluded");
ok(r.other.math.misses.n === 1 &&
   r.other.arabic.misses.confusions.length === 2 &&
   r.other.math.misses.confusions.length === 1,
  "math miss counted only under math, confusions per kind");
ok(r.real.arabic.misses.n === 0 && r.real.math.misses.n === 0,
  "real-pen miss breakdown empty while denominator is 0");

/* --- Per-writer breakdown: whose hand is the number about ---
   One writer must not silently become the headline; arabic and
   math stay separate inside each writer. */
r = evaluate([
  real(jitter(ex.strokes, 7), { writer: "w1" }),
  real(jitter(ex.strokes, 40), { writer: "w1", label: "أجذر" }),
  real(jitter(ex.strokes, 80),
    { writer: "w2", device: "OtherTab Pen" }),
  real(jitter(ex.strokes, 120),
    { writer: "w2", kind: "math", label: "x+1" }),
]);
ok(r.real.byWriter.length === 2 &&
   r.real.byWriter[0].writer === "w1" &&
   r.real.byWriter[1].writer === "w2",
  "writers listed separately, sorted");
ok(r.real.byWriter[0].n === 2 &&
   r.real.byWriter[0].arabic.n === 2 &&
   r.real.byWriter[0].arabic.baseText === 1 &&
   r.real.byWriter[0].math.n === 0,
  "w1: arabic base 1/2, no math pooled in");
ok(r.real.byWriter[1].arabic.baseText === 1 &&
   r.real.byWriter[1].math.n === 1 &&
   r.real.byWriter[1].math.text === 0,
  "w2: arabic and math counted apart");
ok(r.real.byWriter[0].devices.join() === "TestTab Pen" &&
   r.real.byWriter[1].devices.join() === "OtherTab Pen,TestTab Pen",
  "devices travel with the writer line");
ok(r.real.n === 4 && r.real.arabic.n === 3 && r.real.math.n === 1,
  "group totals unchanged by the writer split");
// placeholder/unnamed writers form no writer line (example.json)
r = evaluate([ex]);
ok(r.other.byWriter.length === 0 && r.real.byWriter.length === 0,
  "placeholder writer n/a gets no writer line");
// writer whitespace is one writer, not two
r = evaluate([real(jitter(ex.strokes, 7), { writer: " w1 " }),
  real(jitter(ex.strokes, 40), { writer: "w1" })]);
ok(r.real.byWriter.length === 1 && r.real.byWriter[0].n === 2,
  "writer name trimmed before grouping");

/* --- Label coverage: breadth of the denominator ---
   Repeated samples of one word are repetition, not coverage;
   marked/unmarked spellings of one base word count once. */
r = evaluate([
  real(jitter(ex.strokes, 7)),
  real(jitter(ex.strokes, 40)),
  real(jitter(ex.strokes, 80), { label: "جَذْر" }),
  real(jitter(ex.strokes, 120), { label: "معادلة" }),
  real(jitter(ex.strokes, 160), { kind: "math", label: "x+1" }),
  real(jitter(ex.strokes, 200), { kind: "math", label: "x+1" }),
]);
ok(r.real.arabic.coverage.n === 4 &&
   r.real.arabic.coverage.distinct === 2 &&
   r.real.arabic.coverage.topLabel === "جذر" &&
   r.real.arabic.coverage.topCount === 3,
  "arabic coverage: 2 distinct base labels, top جذر x3 (marked counts as same word)");
ok(r.real.math.coverage.distinct === 1 &&
   r.real.math.coverage.topCount === 2,
  "math coverage separate: 1 distinct label over 2 samples");
ok(r.real.n === 6 && r.real.arabic.n === 4 && r.real.math.n === 2,
  "group totals unchanged by coverage");
r = evaluate([ex]);
ok(r.real.arabic.coverage.distinct === 0 &&
   r.real.arabic.coverage.topLabel === null &&
   r.other.arabic.coverage.distinct === 1,
  "empty headline coverage is 0 distinct, not a label");

/* --- Per-device breakdown: which tablet/pen is the number about --
   One device must not silently become device-general proof;
   arabic and math stay separate inside each device, and the
   writers behind a device line stay visible. */
r = evaluate([
  real(jitter(ex.strokes, 7), { writer: "w1" }),
  real(jitter(ex.strokes, 40), { writer: "w1", label: "أجذر" }),
  real(jitter(ex.strokes, 80),
    { writer: "w2", device: "OtherTab Pen" }),
  real(jitter(ex.strokes, 120),
    { writer: "w2", kind: "math", label: "x+1" }),
]);
ok(r.real.byDevice.length === 2 &&
   r.real.byDevice[0].device === "OtherTab Pen" &&
   r.real.byDevice[1].device === "TestTab Pen",
  "devices listed separately, sorted");
ok(r.real.byDevice[1].n === 3 &&
   r.real.byDevice[1].arabic.n === 2 &&
   r.real.byDevice[1].arabic.baseText === 1 &&
   r.real.byDevice[1].math.n === 1 &&
   r.real.byDevice[1].math.text === 0,
  "TestTab: arabic base 1/2 and math 0/1, never pooled");
ok(r.real.byDevice[0].n === 1 &&
   r.real.byDevice[0].arabic.baseText === 1 &&
   r.real.byDevice[0].writers.join() === "w2" &&
   r.real.byDevice[1].writers.join() === "w1,w2",
  "writers travel with the device line");
ok(r.real.n === 4 && r.real.arabic.n === 3 && r.real.math.n === 1,
  "group totals unchanged by the device split");
// placeholder device forms no device line (example.json)
r = evaluate([ex]);
ok(r.other.byDevice.length === 0 && r.real.byDevice.length === 0,
  "placeholder device gets no device line");
// device whitespace is one device, not two
r = evaluate([real(jitter(ex.strokes, 7), { device: " TestTab Pen " }),
  real(jitter(ex.strokes, 40))]);
ok(r.real.byDevice.length === 1 && r.real.byDevice[0].n === 2,
  "device name trimmed before grouping");


/* --- Letter/symbol inventory coverage: alphabet breadth ---
   Distinct labels can still span few letters; present/missing/
   thin are measured against the recognizer's own inventory. */
const { ARABIC_INVENTORY, MATH_INVENTORY } =
  require("../samples/evaluate.js");
ok(ARABIC_INVENTORY.length === 37 &&
   ARABIC_INVENTORY.includes("ة") &&
   ARABIC_INVENTORY.includes("أ") &&
   ARABIC_INVENTORY.includes("لا"),
  "arabic inventory is the 37 template chars incl hamza seats + لا");
ok(MATH_INVENTORY.length === 29 &&
   MATH_INVENTORY.includes("√") && MATH_INVENTORY.includes("7"),
  "math inventory is 29 digit/operator glyphs");
r = evaluate([
  real(jitter(ex.strokes, 7)),                       // جذر
  real(jitter(ex.strokes, 40), { label: "جَذْر" }),   // same base
  real(jitter(ex.strokes, 80), { label: "معادلة" }),
  real(jitter(ex.strokes, 120),
    { kind: "math", label: "x+1" }),
  real(jitter(ex.strokes, 160),
    { kind: "math", label: "x+2" }),
]);
ok(r.real.arabic.letters.present.join(" ") === "ا ج د ذ ر ع ل م ة" &&
   r.real.arabic.letters.counts["ج"] === 2 &&
   r.real.arabic.letters.counts["ع"] === 1,
  "letters present in inventory order, counts are samples not hits");
ok(r.real.arabic.letters.thin.join(" ") === "ا د ع ل م ة" &&
   r.real.arabic.letters.missing.length === 37 - 9 &&
   r.real.arabic.letters.missing.includes("لا"),
  "thin = one sample only; missing lists the untested alphabet");
ok(r.real.math.symbols.present.join(" ") === "1 2 +" &&
   r.real.math.symbols.counts["+"] === 2 &&
   r.real.math.symbols.thin.join(" ") === "1 2",
  "math symbols separate: digits/operators, x is not inventory");
ok(r.real.n === 5 && r.real.arabic.n === 3 && r.real.math.n === 2,
  "group totals unchanged by inventory coverage");
r = evaluate([ex]);
ok(r.real.arabic.letters.present.length === 0 &&
   r.real.arabic.letters.missing.length === 37 &&
   r.other.arabic.letters.present.join(" ") === "ج ذ ر",
  "empty headline: 0/37 letters, example stays non-proof 3/37");
// لا ligature counts as its own entry beside ل and ا
r = evaluate([real(jitter(ex.strokes, 7), { label: "سلام" })]);
ok(r.real.arabic.letters.present.includes("لا") &&
   r.real.arabic.letters.present.includes("ل") &&
   r.real.arabic.letters.present.includes("ا"),
  "سلام covers س ل ا م and the لا ligature entry");

/* --- Label-length buckets: short-word proof is not long-word
   proof; buckets per kind, correct counts travel along. --- */
r = evaluate([
  real(jitter(ex.strokes, 7)),                        // جذر (3)
  real(jitter(ex.strokes, 40), { label: "جَذْرٌ" }),   // base 3
  real(jitter(ex.strokes, 80), { label: "معادلة" }),  // 6
  real(jitter(ex.strokes, 120), { label: "حساب" }),   // 4
  real(jitter(ex.strokes, 160),
    { kind: "math", label: "x+1" }),                  // 3
  real(jitter(ex.strokes, 200),
    { kind: "math", label: "x^2+3x" }),               // 6
  real(jitter(ex.strokes, 240),
    { kind: "math", label: "sqrt(x+1)" }),            // 9
]);
ok(r.real.arabic.lengths.map(b => b.n).join() === "2,1,1" &&
   r.real.arabic.lengths[0].correct === 2,
  "arabic buckets on base length: tashkeel adds no length");
ok(r.real.math.lengths.map(b => b.n).join() === "1,1,1",
  "math buckets separate, wider medium band");
ok(r.real.n === 7 && r.real.arabic.n === 4 && r.real.math.n === 3,
  "group totals unchanged by length buckets");
r = evaluate([ex]);
ok(r.real.arabic.lengths.every(b => b.n === 0) &&
   r.other.arabic.lengths[0].n === 1 &&
   r.other.arabic.lengths[2].n === 0,
  "empty headline: all buckets 0, example short only, not proof");
const { lengthBuckets } = require("../samples/evaluate.js");
ok(lengthBuckets([{ label: "اب" }, { label: "ابجدهوز" }],
     "arabic-word", r2 => r2.label, () => true)
     .map(b => `${b.correct}/${b.n}`).join() === "1/1,0/0,1/1",
  "lengthBuckets exported, empty medium bucket kept");

/* --- Correction churn: equal raw/final totals must not hide
   corrections that fixed some samples and broke others. --- */
const { correctionChurn } = require("../samples/evaluate.js");
const churnRows = [
  { raw: true, text: true }, { raw: false, text: true },
  { raw: true, text: false }, { raw: false, text: false },
  { raw: false, text: true },
];
const churn = correctionChurn(churnRows, r2 => r2.raw, r2 => r2.text);
ok(churn.n === 5 && churn.bothCorrect === 1 && churn.fixed === 2 &&
   churn.broken === 1 && churn.bothWrong === 1,
  "churn counts fixed and broken separately, never netted");
ok(correctionChurn([], r2 => r2.raw, r2 => r2.text).n === 0,
  "churn of no rows is all-zero, not omitted");
r = evaluate([
  real(jitter(ex.strokes, 7)),                        // جذر, read right
  real(jitter(ex.strokes, 40), { label: "حساب" }),    // wrong label
  real(jitter(ex.strokes, 80),
    { kind: "math", label: "x+1" }),
]);
ok(r.real.arabic.churn.n === 2 &&
   r.real.arabic.churn.bothCorrect +
     r.real.arabic.churn.fixed + r.real.arabic.churn.broken +
     r.real.arabic.churn.bothWrong === 2 &&
   r.real.arabic.churn.bothWrong >= 1,
  "arabic churn partitions the arabic rows on base correctness");
ok(r.real.math.churn.n === 1 && r.real.n === 3,
  "math churn separate; group totals unchanged by churn");
r = evaluate([ex]);
ok(r.real.arabic.churn.n === 0 &&
   r.other.arabic.churn.bothCorrect === 1,
  "empty headline: churn 0; example both-correct, not proof");

/* --- Confidence calibration: correct counts per confidence
   band, per kind; unknown confidence is its own band. --- */
const { confidenceBuckets } = require("../samples/evaluate.js");
const confRows = [
  { confidence: 0.2, ok: false }, { confidence: 0.49, ok: true },
  { confidence: 0.5, ok: true }, { confidence: 0.79, ok: false },
  { confidence: 0.8, ok: false }, { confidence: 1, ok: true },
  { confidence: null, ok: true }, { confidence: NaN, ok: false },
  { confidence: 1.4, ok: true }, { confidence: -0.1, ok: false },
];
const conf = confidenceBuckets(confRows, r2 => r2.ok);
ok(conf.map(b => `${b.correct}/${b.n}`).join() ===
     "1/2,1/2,1/2,2/4",
  "bands low/medium/high/unknown, boundaries 0.5 and 0.8 upward");
ok(conf.reduce((a, b) => a + b.n, 0) === confRows.length &&
   confidenceBuckets([], r2 => r2.ok).every(b => b.n === 0),
  "confidence buckets partition rows; empty stays all-zero");
r = evaluate([
  real(jitter(ex.strokes, 7)),                        // جذر, conf ~1
  real(jitter(ex.strokes, 40), { label: "حساب" }),    // wrong label
  real(jitter(ex.strokes, 80),
    { kind: "math", label: "x+1" }),
]);
ok(Number.isFinite(r.rows[0].confidence) &&
   r.real.arabic.confidence.reduce((a, b) => a + b.n, 0) === 2 &&
   r.real.arabic.confidence.reduce((a, b) => a + b.correct, 0) ===
     r.real.arabic.baseText,
  "arabic confidence bands partition rows, correct = baseText");
ok(r.real.math.confidence.reduce((a, b) => a + b.n, 0) === 1 &&
   r.real.n === 3,
  "math confidence separate; group totals unchanged");
r = evaluate([ex]);
ok(r.real.arabic.confidence.every(b => b.n === 0) &&
   r.other.arabic.confidence[2].correct === 1 &&
   r.other.arabic.confidence[2].n === 1,
  "empty headline: bands 0; example high-confidence 1/1, not proof");

/* --- Miss operation taxonomy: one-letter misses split into
   substitution / dropped / extra; distance 2+ claims no single
   operation. Partitions the same misses, per kind. --- */
const { missOperation } = require("../samples/evaluate.js");
ok(missOperation("قلم", "قلب") === "substitution" &&
   missOperation("قلم", "قم") === "dropped" &&
   missOperation("أجذر", "جذر") === "dropped" &&
   missOperation("قلم", "قلمم") === "extra" &&
   missOperation("x+1", "x+11") === "extra",
  "distance-1 misses: substitution vs dropped vs extra by length");
ok(missOperation("اب", "با") === "multiple" &&
   missOperation("معادلة", "جذر") === "multiple" &&
   missOperation("قلم", "") === "empty",
  "transposition/far = multiple (no operation claimed); empty stays");
const opsMb = missBreakdown([
  { expected: "قلم", got: "قلب" }, { expected: "قلم", got: "قم" },
  { expected: "قلم", got: "قلمم" }, { expected: "معادلة", got: "جذر" },
  { expected: "قلم", got: "" },
]);
ok(opsMb.near === 3 &&
   opsMb.operations.substitution === 1 &&
   opsMb.operations.dropped === 1 &&
   opsMb.operations.extra === 1 &&
   opsMb.operations.multiple === 1 &&
   opsMb.operations.empty === 1,
  "near 3 hides three operations; taxonomy separates them 1/1/1");
ok(Object.values(opsMb.operations).reduce((a, b) => a + b, 0) ===
     opsMb.n &&
   Object.values(missBreakdown([]).operations)
     .every(v => v === 0),
  "operations partition the misses; no misses = all-zero");
r = evaluate([
  real(jitter(ex.strokes, 7)),                        // جذر, read right
  real(jitter(ex.strokes, 40), { label: "حساب" }),    // wrong label
  real(jitter(ex.strokes, 80),
    { kind: "math", label: "x+1" }),
]);
ok(Object.values(r.real.arabic.misses.operations)
     .reduce((a, b) => a + b, 0) === r.real.arabic.misses.n &&
   Object.values(r.real.math.misses.operations)
     .reduce((a, b) => a + b, 0) === r.real.math.misses.n &&
   r.real.n === 3,
  "arabic/math operations partition own-kind misses; totals unchanged");
r = evaluate([ex]);
ok(Object.values(r.real.arabic.misses.operations)
     .every(v => v === 0) &&
   r.other.arabic.misses.n === 0,
  "empty headline: operations all-zero; example has no miss, not proof");

/* --- Character error rate: word accuracy alone cannot tell
   five one-letter misses from five unrelated readings. CER is
   total edits / total expected chars over ALL rows, per kind,
   uncapped, null with no data. --- */
const { characterError } = require("../samples/evaluate.js");
const cerFixture = characterError([
  { expected: "قلم", got: "قلب" },   // substitution, 1 edit
  { expected: "قلم", got: "قم" },    // dropped, 1
  { expected: "قلم", got: "قلمم" },  // extra, 1
  { expected: "قلم", got: "" },      // empty, 3
  { expected: "قلم", got: "قلم" },   // correct, 0 — still in denom
]);
ok(cerFixture.n === 5 && cerFixture.edits === 6 &&
   cerFixture.expectedChars === 15 &&
   Math.abs(cerFixture.cer - 0.4) < 1e-9,
  "CER 6 edits/15 chars=40% incl. correct row in denominator");
ok(characterError([{ expected: "x", got: "xxx" }]).cer === 2,
  "CER uncapped: spurious extra chars can exceed 100%");
ok(characterError([]).cer === null &&
   characterError([]).edits === 0,
  "CER with no rows is null (no data), never 0%");
ok(characterError([{ expected: "جذر", got: "جذر" }]).cer === 0,
  "all-correct CER is exactly 0");
r = evaluate([
  real(jitter(ex.strokes, 7)),                        // جذر, read right
  real(jitter(ex.strokes, 40), { label: "حساب" }),    // wrong label
  real(jitter(ex.strokes, 80),
    { kind: "math", label: "x+1" }),
]);
ok(r.real.arabic.characterError.n === 2 &&
   r.real.arabic.characterError.expectedChars === 7 &&
   Math.abs(r.real.arabic.characterError.cer -
     r.real.arabic.characterError.edits / 7) < 1e-9 &&
   r.real.arabic.characterError.edits > 0,
  "arabic CER over base labels (3+4 chars), misses contribute edits");
ok(r.real.math.characterError.n === 1 &&
   r.real.math.characterError.expectedChars === 3 &&
   r.real.n === 3,
  "math CER separate (x+1 = 3 chars); totals unchanged");
r = evaluate([ex]);
ok(r.real.arabic.characterError.cer === null &&
   r.other.arabic.characterError.cer === 0 &&
   r.other.arabic.characterError.expectedChars === 3,
  "empty headline: CER null; example 0/3, not proof");

console.log(`samples tests: ${passed} passed`);
