"use strict";
/* Integrity guards for samples/evaluate.js: nothing synthetic,
   duplicated, empty, or incompletely documented may enter the
   real-pen headline. All fixtures here are synthetic test data;
   real-pen count in the repo remains 0. */
const assert = require("assert");
const { evaluate } = require("../samples/evaluate.js");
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

console.log(`samples tests: ${passed} passed`);
