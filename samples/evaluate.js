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
   stays in each sample's label and in every report row. */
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
    rawText, text: r.text,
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
          exactText: marked.filter(r => r.textOk).length } },
      math: { n: math.length,
        raw: math.filter(r => r.rawOk).length,
        text: math.filter(r => r.textOk).length } };
  };
  return { rows, excluded, real: tally(real), other: tally(other) };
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
  };
  report("real-pen", real);
  if (other.n) report("non-real (not proof)", other);
  if (excluded.length)
    console.log(`excluded: ${excluded.length} (never counted, see above)`);
  if (!real.n)
    console.log("no real-pen samples yet — headline is empty, not 100%");
}
module.exports = { evaluate, fingerprint, validate, stripTashkeel };
