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
     (exact or rescaled/translated) whatever its source claims. */
const fs = require("fs");
const path = require("path");
const H = require("../handwriting.js");

const PLACEHOLDER = /^(n\/?a|none|unknown|-|—|tbd)$/i;
const FAKE_HINT = /synthetic|example|template|mock|demo/i;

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
  return { label: s.label, kind: s.kind, source,
    rawText: r.rawText ?? r.text, text: r.text,
    rawOk: (r.rawText ?? r.text) === s.label, textOk: r.text === s.label };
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
  const tally = rs => ({ n: rs.length,
    raw: rs.filter(r => r.rawOk).length,
    text: rs.filter(r => r.textOk).length });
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
  for (const r of rows.filter(r => !r.textOk))
    console.log(`MISS [${r.source}] ${r.kind} label=${r.label} ` +
      `raw=${r.rawText} text=${r.text}`);
  console.log(`real-pen: raw ${real.raw}/${real.n} text ${real.text}/${real.n}`);
  if (other.n)
    console.log(`non-real (not proof): raw ${other.raw}/${other.n} ` +
      `text ${other.text}/${other.n}`);
  if (excluded.length)
    console.log(`excluded: ${excluded.length} (never counted, see above)`);
  if (!real.n)
    console.log("no real-pen samples yet — headline is empty, not 100%");
}
module.exports = { evaluate, fingerprint, validate };
