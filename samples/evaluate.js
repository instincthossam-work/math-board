"use strict";
/* Score independent handwriting samples against the recognizer.
   Usage: node samples/evaluate.js samples/*.json
   Headline counts real-pen samples only; synthetic/example samples are
   reported separately and never presented as handwriting proof. */
const fs = require("fs");
const H = require("../handwriting.js");

function evaluate(samples) {
  const rows = samples.map(s => {
    if (!s || typeof s.label !== "string" || !Array.isArray(s.strokes))
      throw new Error(`malformed sample: ${JSON.stringify(s).slice(0, 80)}`);
    const r = s.kind === "math"
      ? H.recognizeMathExpression(s.strokes)
      : H.recognizeArabicWord(s.strokes);
    return { label: s.label, kind: s.kind || "arabic-word",
      source: s.source || "unspecified",
      rawText: r.rawText ?? r.text, text: r.text,
      rawOk: (r.rawText ?? r.text) === s.label, textOk: r.text === s.label };
  });
  const real = rows.filter(r => r.source === "real-pen");
  const other = rows.filter(r => r.source !== "real-pen");
  const tally = rs => ({ n: rs.length,
    raw: rs.filter(r => r.rawOk).length,
    text: rs.filter(r => r.textOk).length });
  return { rows, real: tally(real), other: tally(other) };
}

if (require.main === module) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("usage: node samples/evaluate.js <samples.json> [...]");
    process.exit(2);
  }
  const samples = files.flatMap(f => JSON.parse(fs.readFileSync(f, "utf8")));
  const { rows, real, other } = evaluate(samples);
  for (const r of rows.filter(r => !r.textOk))
    console.log(`MISS [${r.source}] ${r.kind} label=${r.label} ` +
      `raw=${r.rawText} text=${r.text}`);
  console.log(`real-pen: raw ${real.raw}/${real.n} text ${real.text}/${real.n}`);
  if (other.n)
    console.log(`non-real (not proof): raw ${other.raw}/${other.n} ` +
      `text ${other.text}/${other.n}`);
  if (!real.n)
    console.log("no real-pen samples yet — headline is empty, not 100%");
}
module.exports = { evaluate };
