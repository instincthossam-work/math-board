"use strict";
const assert = require("assert");
const H = require("../handwriting.js");
let passed = 0;
function check(name, fn) { fn(); passed++; }
async function checkAsync(name, fn) { await fn(); passed++; }

function stroke(points) { return { points: points.map(([x, y], i) => ({ x, y, t: i * 16 })) }; }

(async () => {
  check("normalize drops invalid and duplicates", () => {
    const pts = H.normalizeStroke([{ x: 0, y: 0 }, { x: 0.1, y: 0 }, { x: "a", y: 1 }, null, { x: 10, y: 5 }]);
    assert.strictEqual(pts.length, 2);
  });
  check("smooth reduces jitter, keeps endpoints", () => {
    const raw = stroke([[0, 50], [20, 30], [40, 70], [60, 30], [80, 50]]);
    const sm = H.smoothStroke(raw.points);
    assert.deepStrictEqual([sm[0].x, sm[0].y], [0, 50]);
    assert.deepStrictEqual([sm[sm.length - 1].x, sm[sm.length - 1].y], [80, 50]);
    const jitter = a => a.reduce((s, p, i) => i ? s + Math.abs(p.y - a[i - 1].y) : s, 0);
    assert.ok(jitter(sm) < jitter(raw.points), "jitter must shrink");
  });
  check("bounds", () => {
    const b = H.strokeBounds([stroke([[10, 20], [110, 70]])]);
    assert.deepStrictEqual([b.minX, b.minY, b.maxX, b.maxY, b.width, b.height], [10, 20, 110, 70, 100, 50]);
    assert.strictEqual(H.strokeBounds([]), null);
  });
  check("lines grouping", () => {
    const lines = H.groupStrokesIntoLines([
      stroke([[0, 100], [50, 140]]), stroke([[70, 105], [120, 145]]),
      stroke([[0, 300], [50, 340]])]);
    assert.strictEqual(lines.length, 2);
    assert.strictEqual(lines[0].strokes.length, 2);
  });
  check("skew estimate sign", () => {
    const rising = [stroke([[0, 100], [40, 110]]), stroke([[100, 130], [140, 140]]),
      stroke([[200, 160], [240, 170]])];
    assert.ok(H.estimateSkewAngle(rising) > 0.1);
    assert.strictEqual(H.estimateSkewAngle([stroke([[0, 0], [10, 10]])]), 0);
  });
  check("beautify snaps baseline to grid and deskews", () => {
    const slanted = [stroke([[0, 103], [40, 113]]), stroke([[100, 133], [140, 143]]),
      stroke([[200, 163], [240, 173]])];
    const out = H.beautifyStrokes(slanted, { grid: 40 });
    const b = H.strokeBounds(out);
    assert.strictEqual(Math.round(b.maxY) % 40, 0, `baseline ${b.maxY} on grid`);
    assert.ok(Math.abs(H.estimateSkewAngle(out)) < Math.abs(H.estimateSkewAngle(slanted)));
  });
  check("beautify equalizes huge word gaps", () => {
    const wide = [stroke([[0, 100], [40, 140]]), stroke([[400, 100], [440, 140]])];
    const out = H.beautifyStrokes(wide, { grid: 40 });
    assert.ok(H.strokeBounds(out).width < H.strokeBounds(wide).width - 200);
  });
  check("direction detection ar/en", () => {
    assert.strictEqual(H.detectDirection("محمد يلعب في الحديقة"), "rtl");
    assert.strictEqual(H.detectDirection("the triangle area"), "ltr");
  });
  check("replacement layout rtl right aligned", () => {
    const b = H.strokeBounds([stroke([[100, 100], [500, 160]])]);
    const l = H.layoutReplacementText("محمد يلعب في الحديقة", b);
    assert.strictEqual(l.dir, "rtl"); assert.strictEqual(l.canvasAlign, "right");
    assert.strictEqual(l.x, 500); assert.strictEqual(l.y, 160);
    const e = H.layoutReplacementText("hello world", b);
    assert.strictEqual(e.canvasAlign, "left"); assert.strictEqual(e.x, 100);
    const c = H.layoutReplacementText("x", b, { align: "center" });
    assert.strictEqual(c.x, 300);
  });
  check("word prediction ar/en", () => {
    assert.ok(H.predictWords("محم").includes("محمد"));
    assert.ok(H.predictWords("الحد").includes("الحديقة"));
    assert.ok(H.predictWords("tri").includes("triangle"));
    assert.deepStrictEqual(H.predictWords(""), []);
    assert.deepStrictEqual(H.predictWords("محمد"), []);
  });
  await checkAsync("mock recognizer is honest", async () => {
    const r = await H.createMockRecognizer().recognize([stroke([[0, 0], [9, 9]])]);
    assert.strictEqual(r.isMock, true); assert.strictEqual(r.text, "");
    assert.strictEqual(r.confidence, 0); assert.ok(r.note.length > 5);
  });
  await checkAsync("fallback to mock without native API", async () => {
    const r = await H.recognizeHandwriting([stroke([[0, 0], [9, 9]])], { recognizer: null });
    // in Node there is no navigator handwriting API -> mock
    assert.strictEqual(r.isMock, true);
  });
  await checkAsync("native adapter uses browser API when present", async () => {
    global.HandwritingStroke = class { constructor() { this.points = []; }
      addPoint(p) { this.points.push(p); } };
    const fakeNav = { createHandwritingRecognizer: async ({ languages }) => {
      if (languages[0] === "ar") throw new Error("ar unsupported");
      return { startDrawing: () => ({ strokes: [],
        addStroke(s) { this.strokes.push(s); },
        async getPrediction() { return [{ text: "hello" }, { text: "hallo" }]; } }) };
    } };
    const rec = H.createNativeRecognizer(fakeNav, ["ar", "en"]);
    const r = await rec.recognize([stroke([[0, 0], [10, 10], [20, 0]])]);
    assert.strictEqual(r.text, "hello"); assert.deepStrictEqual(r.alternatives, ["hallo"]);
    assert.strictEqual(r.isMock, false);
    delete global.HandwritingStroke;
  });
  check("session beautify + undo restores original", () => {
    const s = new H.HandwritingSession();
    s.addStroke([{ x: 0, y: 103, t: 0 }, { x: 40, y: 113, t: 16 }]);
    s.addStroke([{ x: 100, y: 133, t: 32 }, { x: 140, y: 143, t: 48 }]);
    const before = JSON.stringify(s.strokes);
    s.beautify({ grid: 40 });
    assert.notStrictEqual(JSON.stringify(s.strokes), before);
    assert.strictEqual(s.undo(), true);
    assert.strictEqual(JSON.stringify(s.strokes), before);
    assert.strictEqual(s.undo(), false);
  });
  check("session replacement layout from bounds", () => {
    const s = new H.HandwritingSession();
    s.addStroke([{ x: 100, y: 100 }, { x: 500, y: 160 }]);
    const l = s.replacementLayout("محمد يلعب في الحديقة");
    assert.strictEqual(l.x, 500); assert.ok(l.fontSize >= 24 && l.fontSize <= 72);
  });
  check("resample equal spacing keeps endpoints", () => {
    const pts = H.resampleStroke([{x:0,y:0,t:0},{x:100,y:0,t:10}], 25);
    assert.strictEqual(pts.length, 5);
    assert.strictEqual(pts[4].x, 100);
  });
  check("beautify uniform width + tiny gap expansion", () => {
    const strokes = [stroke([[0,100],[40,140]]), stroke([[46,100],[86,140]])];
    strokes[0].width = 3; strokes[1].width = 9;
    const out = H.beautifyStrokes(strokes, { grid: 40, uniformWidth: true, width: 5 });
    assert.ok(out.every(s => s.width === 5));
    assert.ok(H.strokeBounds(out).width > H.strokeBounds(strokes).width);
  });
  check("line grouping by center for dotted letters", () => {
    const lines = H.groupStrokesIntoLines([
      stroke([[0,100],[60,150]]), stroke([[90,72],[96,80]]), stroke([[0,320],[60,370]])]);
    assert.strictEqual(lines.length, 2);
  });
  console.log(`handwriting tests: ${passed} passed`);
})().catch(e => { console.error(e); process.exit(1); });
