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
    const raw = stroke(Array.from({length:41}, (_, i) => [i*2, 50 + (i === 0 || i === 40 ? 0 : i%2 ? 1.2 : -1.2)]));
    const sm = H.smoothStroke(raw.points);
    assert.deepStrictEqual([sm[0].x, sm[0].y], [0, 50]);
    assert.deepStrictEqual([sm[sm.length - 1].x, sm[sm.length - 1].y], [80, 50]);
    const jitter = a => a.reduce((s, p, i) => i ? s + Math.abs(p.y - a[i - 1].y) : s, 0);
    assert.ok(jitter(sm) < jitter(raw.points), "jitter must shrink");
  });
  check("spatial filter reduces RMS jitter at multiple sampling rates, bounded displacement", () => {
    const rms = a => Math.sqrt(a.reduce((sum, p) => sum + (p.y - 50) ** 2, 0) / a.length);
    for (const step of [1, 2, 3, 4]) {
      const raw = Array.from({length:81}, (_, i) => ({x:i*step, y:50 + (i===0 || i===80 ? 0 : i%2 ? 1.2 : -1.2), t:i*8, pressure:0.2+i/100}));
      const sm = H.smoothStroke(raw, 0.8, 4);
      assert.ok(rms(sm) < 0.4 * rms(raw), "RMS jitter reduction >= 60%");
      assert.ok(sm.every((p,i) => Math.hypot(p.x-raw[i].x,p.y-raw[i].y) <= 2.08+1e-9));
      assert.ok(sm.every((p,i) => p.t === raw[i].t && p.pressure === raw[i].pressure));
      assert.deepStrictEqual(sm[0], raw[0]); assert.deepStrictEqual(sm.at(-1), raw.at(-1));
    }
  });
  check("Arabic-like connected body, dots, diacritics, decimal and exponent preserve geometry/order", () => {
    const input = [
      stroke([[100,60],[90,80],[75,82],[60,70],[45,80],[25,78],[5,62]]),
      stroke([[75,44]]), stroke([[85,43],[88,44]]), stroke([[50,42],[47,38],[44,42]]),
      stroke([[140,90]]), // decimal
      stroke([[180,48],[185,40],[193,43],[184,52],[195,52]]), // small exponent
      stroke([[120,100],[210,100]]) // fraction bar
    ];
    const out = H.beautifyStrokes(input, {strength:0.95});
    assert.strictEqual(out.length,input.length);
    for (let i of [1,2,3,4]) assert.deepStrictEqual(out[i].points,H.normalizeStroke(input[i].points));
    for (let i=0; i<out.length; i++) {
      assert.deepStrictEqual(out[i].points[0],H.normalizeStroke(input[i].points)[0]);
      assert.deepStrictEqual(out[i].points.at(-1),H.normalizeStroke(input[i].points).at(-1));
      assert.ok(!out[i].snappedShape);
    }
  });
  check("sharp math radical apex and V vertices are preserved", () => {
    for (const points of [
      [[0,30],[20,32],[30,60],[55,0],[90,0]],
      [[0,0],[25,40],[50,0]],
      [[0,0],[0,40],[40,40]]
    ]) {
      const raw = H.normalizeStroke(stroke(points).points), out = H.smoothStroke(raw,0.95,4);
      const i = points.length === 5 ? 2 : 1;
      assert.deepStrictEqual(out[i], raw[i]);
    }
  });
  check("zero strength is exactly normalized ink; no default grid or spacing", () => {
    const input = [stroke([[10,13],[20,20],[30,27]]), stroke([[400,31]])];
    const out = H.beautifyStrokes(input,{strength:0});
    assert.deepStrictEqual(out.map(s=>s.points),input.map(s=>H.normalizeStroke(s.points)));
  });
  check("resampling interpolates timestamp and pressure, invalid spacing terminates", () => {
    const input=[{x:0,y:0,t:100,pressure:0},{x:20,y:0,t:200,pressure:1}];
    assert.deepStrictEqual(H.resampleStroke(input,5)[1],{x:5,y:0,t:125,pressure:0.25});
    assert.ok(H.resampleStroke(input,0).length<10);
  });
  check("slider reprocessing is idempotent and reversible from original raw ink", () => {
    const session=new H.HandwritingSession();
    session.addStroke(stroke(Array.from({length:40},(_,i)=>[2*i,50+(i%2?1.2:-1.2)])).points,{width:4});
    const original=JSON.stringify(session.rawStrokes);
    const first=JSON.stringify(session.beautify({strength:0.8}));
    assert.strictEqual(JSON.stringify(session.beautify({strength:0.8})),first);
    assert.strictEqual(JSON.stringify(session.rawStrokes),original);
    session.beautify({strength:0});
    assert.deepStrictEqual(session.strokes,session.rawStrokes);
    assert.ok(session.undo()); assert.strictEqual(JSON.stringify(session.strokes),first);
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
    const out = H.beautifyStrokes(slanted, { grid: 40, layoutMode: true });
    const b = H.strokeBounds(out);
    assert.strictEqual(Math.round(b.maxY) % 40, 0, `baseline ${b.maxY} on grid`);
    assert.ok(Math.abs(H.estimateSkewAngle(out)) < Math.abs(H.estimateSkewAngle(slanted)));
  });
  check("beautify equalizes huge word gaps", () => {
    const wide = [stroke([[0, 100], [40, 140]]), stroke([[400, 100], [440, 140]])];
    const out = H.beautifyStrokes(wide, { grid: 40, layoutMode: true });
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
    s.beautify({ grid: 40, layoutMode: true });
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
    const out = H.beautifyStrokes(strokes, { grid: 40, uniformWidth: true, width: 5, layoutMode: true });
    assert.ok(out.every(s => s.width === 5));
    assert.ok(H.strokeBounds(out).width > H.strokeBounds(strokes).width);
  });
  check("line grouping by center for dotted letters", () => {
    const lines = H.groupStrokesIntoLines([
      stroke([[0,100],[60,150]]), stroke([[90,72],[96,80]]), stroke([[0,320],[60,370]])]);
    assert.strictEqual(lines.length, 2);
  });

  check("snap wobbly near-horizontal line to exact angle", () => {
    const pts = [];
    for (let i = 0; i <= 20; i++) pts.push({ x: 100 + i * 20, y: 200 + (i % 2 ? 6 : -6) + i * 0.4 });
    const shape = H.detectStrokeShape(pts);
    assert.strictEqual(shape.type, "line");
    assert.strictEqual(shape.points.length, 2);
    assert.ok(Math.abs(shape.points[0].y - shape.points[1].y) < 1, "snapped horizontal");
  });
  check("snap wobbly circle to perfect circle", () => {
    const pts = [];
    for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 2;
      const r = 150 + Math.sin(i * 2.7) * 14;
      pts.push({ x: 400 + Math.cos(a) * r, y: 400 + Math.sin(a) * r }); }
    const shape = H.detectStrokeShape(pts);
    assert.strictEqual(shape.type, "circle");
    assert.ok(Math.abs(shape.radius - 150) < 8);
    const radii = shape.points.map(q => Math.hypot(q.x - shape.center.x, q.y - shape.center.y));
    assert.ok(Math.max(...radii) - Math.min(...radii) < 0.001);
  });
  check("snap wobbly rectangle and triangle", () => {
    const rect = [];
    const corners = [[100,100],[500,110],[510,360],[110,350],[100,100]];
    for (let c = 0; c < 4; c++) for (let i = 0; i < 10; i++)
      rect.push({ x: corners[c][0] + (corners[c+1][0]-corners[c][0]) * i / 10 + (i % 2 ? 5 : -5),
                  y: corners[c][1] + (corners[c+1][1]-corners[c][1]) * i / 10 + (i % 2 ? -4 : 4) });
    rect.push({ x: 100, y: 100 });
    assert.strictEqual(H.detectStrokeShape(rect).type, "rect");
    const tri = [];
    const tc = [[400,100],[120,420],[680,420],[400,100]];
    for (let c = 0; c < 3; c++) for (let i = 0; i < 12; i++)
      tri.push({ x: tc[c][0] + (tc[c+1][0]-tc[c][0]) * i / 12 + (i % 2 ? 4 : -4),
                 y: tc[c][1] + (tc[c+1][1]-tc[c][1]) * i / 12 + (i % 2 ? -4 : 4) });
    tri.push({ x: 400, y: 100 });
    const t = H.detectStrokeShape(tri);
    assert.strictEqual(t.type, "triangle"); assert.strictEqual(t.points.length, 4);
  });
  check("small handwriting strokes are never snapped", () => {
    assert.strictEqual(H.detectStrokeShape([{x:0,y:0},{x:30,y:4},{x:60,y:0}]), null);
    assert.strictEqual(H.snapStrokeToShape(stroke([[0,0],[20,30],[40,0]])), null);
  });
  check("beautify snaps big shape, keeps text strokes, opt-out works", () => {
    const circlePts = [];
    for (let i = 0; i <= 36; i++) { const a = i / 36 * Math.PI * 2;
      circlePts.push({ x: 300 + Math.cos(a) * 140, y: 300 + Math.sin(a) * 140 }); }
    const out = H.beautifyStrokes([{ points: circlePts }, stroke([[700,100],[740,140]])], { grid: 40, snapShapes: true });
    assert.strictEqual(out.filter(x => x.snappedShape === "circle").length, 1);
    assert.strictEqual(out.length, 2);
    const off = H.beautifyStrokes([{ points: circlePts }], { grid: 40, snapShapes: false });
    assert.ok(!off[0].snappedShape);
  });
  check("normalizeHeight pulls letter heights toward median", () => {
    const mk = (x, h) => stroke([[x, 200 - h], [x + 30, 200]]);
    const strokes = [mk(0, 40), mk(80, 42), mk(160, 78), mk(240, 41), mk(320, 39)];
    const out = H.beautifyStrokes(strokes, { grid: 40, layoutMode: true, normalizeHeight: true, snapShapes: false });
    const heights = out.map(x => H.strokeBounds([x]).height);
    assert.ok(Math.max(...heights) < 70, `tall letter shrunk: ${heights}`);
    assert.ok(heights.every(h => h > 25));
  });
  check("prediction: next word after space + arabic normalization + bigger dictionary", () => {
    assert.ok(H.PREDICTION_DICTIONARY.length >= 100);
    assert.ok(H.predictWords("مساحة ").includes("المثلث"));
    assert.ok(H.predictWords("نصف ").includes("القطر"));
    assert.ok(H.predictWords("المساحه").length >= 0); // normalized ة/ه does not crash
    assert.ok(H.predictWords("المعادل").includes("المعادلة"));
    assert.ok(H.predictWords("prob").includes("probability"));
  });

  /* --- تعرّف محلي على الأرقام/الرموز (بلا واجهة متصفح) --- */
  const DRAW = {
    "0": [Array.from({length: 25}, (_, i) => { const a = -Math.PI/2 + i/24*Math.PI*2;
      return [50 + Math.cos(a)*30, 50 + Math.sin(a)*44]; })],
    "1": [[[30,28],[52,8],[54,94]]],
    "2": [[[24,34],[34,16],[56,10],[72,22],[70,42],[30,88],[78,90]]],
    "3": [[[26,18],[52,8],[72,20],[60,40],[44,46],[64,54],[74,74],[56,92],[28,90],[20,78]]],
    "4": [[[62,92],[60,10],[18,64],[84,64]]],
    "5": [[[74,10],[32,12],[30,40],[56,36],[74,52],[70,80],[48,94],[24,86]]],
    "6": [[[66,14],[44,32],[30,56],[28,78],[44,94],[64,90],[72,70],[58,52],[38,54],[30,70]]],
    "7": [[[16,12],[84,10],[46,94]]],
    "8": [[[50,48],[32,34],[36,14],[54,8],[68,18],[64,38],[50,48],[30,66],[34,88],[52,94],[70,86],[68,64],[50,48]]],
    "9": [[[34,86],[56,68],[70,44],[72,22],[56,6],[36,10],[28,30],[42,48],[62,46],[70,30]]],
    "+": [[[50,12],[48,88]], [[14,50],[86,52]]],
    "-": [[[14,50],[86,48]]],
    "=": [[[16,36],[84,34]], [[16,64],[84,66]]],
    "×": [[[18,16],[82,84]], [[82,16],[18,84]]],
    "÷": [[[48,16],[52,20]], [[14,50],[86,50]], [[48,80],[52,84]]],
    "/": [[[74,8],[28,92]]],
    "(": [[[68,8],[42,28],[34,50],[42,74],[68,92]]],
    ")": [[[32,8],[58,28],[66,50],[58,74],[32,92]]],
    "<": [[[78,16],[24,50],[78,84]]],
    ">": [[[22,16],[76,50],[22,84]]],
    "≤": [[[76,12],[26,42],[76,70]], [[24,88],[78,86]]],
    "≥": [[[24,12],[74,42],[24,70]], [[22,88],[76,86]]],
    "≠": [[[16,36],[84,34]], [[16,64],[84,66]], [[66,10],[34,90]]],
    "√": [[[8,54],[26,56],[40,88],[62,12],[94,12]]],
    "%": [Array.from({length: 13}, (_, i) => { const a = i/12*Math.PI*2;
        return [26 + Math.cos(a)*16, 26 + Math.sin(a)*16]; }),
      [[78,10],[22,90]],
      Array.from({length: 13}, (_, i) => { const a = i/12*Math.PI*2;
        return [74 + Math.cos(a)*16, 74 + Math.sin(a)*16]; })],
    "x": [[[30,10],[48,34],[60,62],[74,90]], [[74,12],[56,36],[42,64],[28,88]]],
    "!": [[[50,8],[50,68]], [[47,88],[53,94]]],
    "n": [[[26,92],[26,14],[28,38],[42,20],[62,18],[74,34],[74,92]]],
    "a": [Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [42 + Math.cos(t)*28, 52 + Math.sin(t)*34]; }),
      [[68,16],[68,88]]],
    "π": [[[12,24],[88,24]], [[32,24],[30,90]], [[68,24],[70,90]]],
    "f": [[[70,16],[50,10],[42,28],[42,90]], [[24,46],[66,44]]],
    "t": [[[50,8],[50,78],[58,90],[70,92]], [[22,38],[78,36]]],
    "e": [[[30,46],[68,44],[70,30],[56,16],[38,18],[28,34],[28,58],[36,78],[54,88],[72,80]]],
    "θ": [Array.from({length: 25}, (_, i) => { const a = -Math.PI/2 + i/24*Math.PI*2;
        return [50 + Math.cos(a)*30, 50 + Math.sin(a)*42]; }),
      [[30,50],[70,50]]],
    "k": [[[30,8],[30,92]], [[72,30],[34,58],[74,92]]],
    "m": [[[16,92],[16,16],[18,38],[32,20],[44,36],[44,92],[46,38],[60,20],[74,36],[74,92]]],
    "b": [[[31,9],[30,91]], Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [53 + Math.cos(t)*25, 65 + Math.sin(t)*26]; })],
    "r": [[[29,15],[29,91]], [[29,41],[47,21],[63,27],[67,45]]],
    "d": [Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [47 + Math.cos(t)*25, 67 + Math.sin(t)*24]; }),
      [[71,9],[71,91]]],
    "s": [[[71,17],[51,9],[33,17],[31,35],[49,49],[67,61],[69,81],[49,91],[29,85]]],
    "z": [[[25,11],[77,11],[27,89],[79,89]]],
    "g": [Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [46 + Math.cos(t)*26, 44 + Math.sin(t)*28]; }),
      [[70,20],[70,78],[56,94],[32,92],[26,80]]],
    "y": [[[14,8],[50,52],[86,8]], [[50,52],[40,95]]],
    "i": [[[50,40],[50,92]], [[47,12],[53,18]]],
    "j": [[[55,40],[55,95],[42,112],[28,108]], [[52,12],[58,18]]],
    "l": [[[50,8],[50,92]]],
    "ℓ": [[[40,92],[54,28],[59,11],[63,16],[55,46],[45,79],[43,92],[57,90]]],
    "L": [[[50,9],[50,83],[59,92],[71,90]]],
    ":": [[[47,28],[53,34]], [[47,66],[53,72]]],
    ";": [[[47,28],[53,34]], [[54,64],[46,80],[38,86]]],
    "؛": [[[47,28],[53,34]], [[56,62],[48,78],[38,82]]],
    "س": [[[88,44],[72,44],[70,28],[56,44],[42,44],[40,28],[27,44],[14,44],[17,74],[42,93],[72,90],[88,68]]],
    "c": [Array.from({length: 25}, (_, i) => { const a = -0.82 - i/24*(2*Math.PI - 1.64);
        return [52 + Math.cos(a)*29, 52 + Math.sin(a)*33]; })],
    "o": [Array.from({length: 25}, (_, i) => { const a = -Math.PI/2 + i/24*Math.PI*2;
        return [50 + Math.cos(a)*31, 52 + Math.sin(a)*33]; })],
    "p": [[[30,30],[30,118]], Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [53 + Math.cos(t)*24, 56 + Math.sin(t)*26]; })],
    "P": [[[30,118],[30,32],[34,56],[53,32],[74,44],[74,68],[56,82],[30,80]]],
    "q": [Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [47 + Math.cos(t)*24, 56 + Math.sin(t)*26]; }), [[71,30],[71,118]]],
    "h": [[[30,8],[30,92]], [[30,58],[42,42],[60,42],[72,56],[72,92]]],
    "u": [[[28,14],[28,64],[37,84],[53,90],[67,81],[71,58],[71,14]]],
    "v": [[[24,14],[50,90],[76,14]]],
    "w": [[[14,14],[30,90],[50,30],[70,90],[86,14]]],
    "→": [[[12,50],[86,50],[62,26]], [[86,50],[62,74]]],
    "→b": [[[10,50],[88,50]], [[64,24],[88,50],[64,76]]],
    "∞": [Array.from({length: 33}, (_, i) => { const t = Math.PI/2 + i/32*Math.PI*2;
      return [50 + Math.cos(t)*42, 50 + Math.sin(t)*Math.cos(t)*52]; })],
    "∞b": [Array.from({length: 33}, (_, i) => { const t = i/32*Math.PI*2;
      return [50 + Math.cos(t)*38, 50 + Math.sin(t)*Math.cos(t)*62]; })],
  };
  let seed = 7;
  const jitter = () => { seed = (seed * 1103515245 + 12345) % 2147483648;
    return (seed / 2147483648 - 0.5) * 5; };
  function drawGlyph(ch, ox = 0, oy = 0, size = 90) {
    return DRAW[ch].map(pts => stroke(pts.map(([x, y]) =>
      [ox + x / 100 * size + jitter(), oy + y / 100 * size + jitter()])));
  }
  function drawExpr(text, size = 90, step = 105) {
    const out = [];
    [...text].forEach((ch, i) => {
      if (ch === ".") out.push(stroke([[i*step + 40, size - 6], [i*step + 46, size - 2]]));
      else out.push(...drawGlyph(ch, i * step, 0, size));
    });
    return out;
  }
  check("local recognizer: all digits 0-9 with jitter, no browser API", () => {
    for (const d of "0123456789") {
      const r = H.recognizeGlyph(drawGlyph(d, 200, 100, 110));
      assert.strictEqual(r.char, d, `digit ${d} read as ${r.char} (conf ${r.confidence})`);
      assert.ok(r.confidence > 0.35 && r.confidence <= 1);
      assert.ok(r.alternatives.length >= 2, "alternatives offered for correction");
    }
  });
  check("local recognizer: math symbols incl. multi-stroke", () => {
    for (const s of ["+", "-", "=", "×", "÷", "/", "(", ")", "<", ">", "√", "%"]) {
      const r = H.recognizeGlyph(drawGlyph(s, 50, 50, 100));
      assert.strictEqual(r.char, s, `symbol ${s} read as ${r.char}`);
    }
  });
  check("local recognizer: stroke order/direction do not matter for + and =", () => {
    const plus = drawGlyph("+").reverse().map(s => ({ points: [...s.points].reverse() }));
    assert.strictEqual(H.recognizeGlyph(plus).char, "+");
    const eq = drawGlyph("=").reverse();
    assert.strictEqual(H.recognizeGlyph(eq).char, "=");
  });
  check("local recognizer: full expression grouping 3+5=8 and 12.5", () => {
    const r = H.recognizeMathExpression(drawExpr("3+5=8"));
    assert.strictEqual(r.text, "3+5=8", `got ${r.text}`);
    assert.strictEqual(r.isMock, false); assert.strictEqual(r.engine, "local-template");
    assert.ok(r.confidence > 0.35);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12.5")).text, "12.5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(7-2)×4")).text, "(7-2)×4");
  });
  check("local recognizer: arabic-indic digit output option", () => {
    const r = H.recognizeMathExpression(drawExpr("3+5"), { arabicIndic: true });
    assert.strictEqual(r.text, "٣+٥");
  });
  await checkAsync("recognizeHandwriting falls back to local engine, mock only when empty", async () => {
    const r = await H.recognizeHandwriting(drawExpr("7×6"), { recognizer: null });
    assert.strictEqual(r.isMock, false); assert.strictEqual(r.text, "7×6");
    assert.ok(/محلي|أرقام/.test(r.note), "note states local scope honestly");
    const empty = await H.recognizeHandwriting([], { recognizer: null });
    assert.strictEqual(empty.isMock, true); assert.strictEqual(empty.text, "");
  });
  /* --- كسور مرسومة وأسس مرتفعة (موضع فوق/تحت الخط) --- */
  function drawFraction(num, den, ox = 0, barY = 80, size = 54) {
    const step = size * 1.18;
    const numW = [...num].length * step, denW = [...den].length * step;
    const barW = Math.max(numW, denW) + 36;
    const out = [stroke([[ox, barY], [ox + barW / 2, barY + 2], [ox + barW, barY - 1]])];
    [...num].forEach((ch, i) =>
      out.push(...drawGlyph(ch, ox + (barW - numW) / 2 + i * step, barY - 14 - size, size)));
    [...den].forEach((ch, i) =>
      out.push(...drawGlyph(ch, ox + (barW - denW) / 2 + i * step, barY + 14, size)));
    return { strokes: out, barW };
  }
  check("local recognizer: drawn fraction 3 over 4 reads (3)/(4)", () => {
    const r = H.recognizeMathExpression(drawFraction("3", "4").strokes);
    assert.strictEqual(r.text, "(3)/(4)", `got ${r.text}`);
    assert.ok(r.confidence > 0.3);
    const multi = H.recognizeMathExpression(drawFraction("12", "34").strokes);
    assert.strictEqual(multi.text, "(12)/(34)", `got ${multi.text}`);
    const arabic = H.recognizeMathExpression(drawFraction("3", "4").strokes,
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "(٣)/(٤)", `got ${arabic.text}`);
  });
  check("local recognizer: fraction inside expression and expression numerator", () => {
    const frac = drawFraction("3", "4", 230, 75);
    const strokes = [...drawGlyph("1", 0, 30, 90), ...drawGlyph("+", 110, 30, 90),
      ...frac.strokes];
    const r = H.recognizeMathExpression(strokes);
    assert.strictEqual(r.text, "1+(3)/(4)", `got ${r.text}`);
    const numExpr = H.recognizeMathExpression(drawFraction("3+1", "4", 0, 110, 48).strokes);
    assert.strictEqual(numExpr.text, "(3+1)/(4)", `got ${numExpr.text}`);
    const squared = drawFraction("3", "4", 0, 80);
    const sq = H.recognizeMathExpression(
      [...squared.strokes, ...drawGlyph("2", squared.barW + 15, 5, 46)]);
    assert.strictEqual(sq.text, "((3)/(4))^2", `got ${sq.text}`);
    const denominatorPower = H.recognizeMathExpression([
      stroke([[0,80],[92,82],[185,79]]),
      ...drawGlyph("3",60,-4,65), ...drawGlyph("4",45,102,65),
      ...drawGlyph("2",112,91,35)
    ]);
    assert.strictEqual(denominatorPower.text, "(3)/(4^2)", `got ${denominatorPower.text}`);
  });
  check("local recognizer: raised small exponent x² reads x^2", () => {
    assert.strictEqual(H.recognizeGlyph(drawGlyph("x", 0, 0, 95)).char, "x");
    assert.strictEqual(H.recognizeGlyph(drawGlyph("×", 0, 0, 95)).char, "×");
    const r = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(r.text, "x^2", `got ${r.text}`);
    const translated = H.recognizeMathExpression(
      [...drawGlyph("x", 200, 320, 90), ...drawGlyph("2", 298, 320, 48)]);
    assert.strictEqual(translated.text, "x^2", `translated got ${translated.text}`);
    const pow = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 0, 90), ...drawGlyph("3", 100, 2, 46),
       ...drawGlyph("+", 165, 0, 90), ...drawGlyph("5", 270, 0, 90)]);
    assert.strictEqual(pow.text, "2^3+5", `got ${pow.text}`);
  });
  check("local recognizer: multi-digit and negative exponents", () => {
    const multi = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 96, 2, 44),
       ...drawGlyph("2", 146, 2, 44)]);
    assert.strictEqual(multi.text, "x^12", `got ${multi.text}`);
    const neg = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("-", 94, 0, 44),
       ...drawGlyph("2", 146, 2, 44)]);
    assert.strictEqual(neg.text, "x^-2", `got ${neg.text}`);
  });
  /* --- دليل سفلي مرسوم: رمز صغير منخفض يمين متغير --- */
  check("local recognizer: lowered small subscript x₁ reads x_1, x_12", () => {
    const r = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(r.text, "x_1", `got ${r.text}`);
    const multi = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48),
       ...drawGlyph("2", 145, 48, 48)]);
    assert.strictEqual(multi.text, "x_12", `got ${multi.text}`);
    const arabic = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)],
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "x_١", `got ${arabic.text}`);
  });
  check("local recognizer: subscript expression and negative subscript parenthesized", () => {
    const expr = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 44),
       ...drawGlyph("+", 143, 48, 44), ...drawGlyph("2", 190, 48, 44)]);
    assert.strictEqual(expr.text, "x_(1+2)", `got ${expr.text}`);
    const neg = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("-", 95, 48, 44),
       ...drawGlyph("1", 142, 48, 48)]);
    assert.strictEqual(neg.text, "x_(-1)", `got ${neg.text}`);
  });
  check("local recognizer: subscript inside expression, with superscript both ways", () => {
    const sum = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48),
       ...drawGlyph("+", 155, 0, 90), ...drawGlyph("x", 260, 0, 90),
       ...drawGlyph("2", 355, 48, 48)]);
    assert.strictEqual(sum.text, "x_1+x_2", `got ${sum.text}`);
    const subSup = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48),
       ...drawGlyph("2", 150, 0, 44)]);
    assert.strictEqual(subSup.text, "x_1^2", `got ${subSup.text}`);
    const supSub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("2", 98, 0, 44),
       ...drawGlyph("1", 150, 48, 48)]);
    assert.strictEqual(supSub.text, "x^2_1", `got ${supSub.text}`);
  });
  check("local recognizer: subscript logic does not break normal digit, decimal, ×, exponent", () => {
    const normal = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 98, 0, 90)]);
    assert.strictEqual(normal.text, "x1", `got ${normal.text}`);
    const digitBase = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(digitBase.text, "21", `got ${digitBase.text}`);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12.5")).text, "12.5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6×7=42")).text, "6×7=42");
    const sup = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sup.text, "x^2", `got ${sup.text}`);
    const smallPlus = H.recognizeMathExpression(
      [...drawGlyph("1", 0, 0, 90), ...drawGlyph("+", 105, 15, 60),
       ...drawGlyph("2", 210, 0, 90)]);
    assert.strictEqual(smallPlus.text, "1+2", `got ${smallPlus.text}`);
  });
  check("local recognizer: fraction/exponent logic does not break ÷, minus, decimal", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9÷3=3")).text, "9÷3=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("45-17=28")).text, "45-17=28");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12.5")).text, "12.5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6×7=42")).text, "6×7=42");
  });
  /* --- جذر تربيعي مرسوم: علامة √ وخط فوق ما تحت الجذر --- */
  function drawRadical(radicand, ox = 0, oy = 0, size = 90, separateBar = false) {
    const step = size * 0.62, radW = [...radicand].length * step;
    const riseX = ox + size * 0.55, barEndX = riseX + radW + 14;
    const signPts = [[ox + 2, oy + size * 0.52], [ox + size * 0.2, oy + size * 0.54],
      [ox + size * 0.36, oy + size * 0.94], [riseX, oy + size * 0.08]];
    const out = [];
    if (separateBar) {
      out.push(stroke(signPts));
      out.push(stroke([[riseX - 4, oy + size * 0.07], [barEndX, oy + size * 0.09]]));
    } else out.push(stroke([...signPts, [barEndX, oy + size * 0.08]]));
    [...radicand].forEach((ch, i) =>
      out.push(...drawGlyph(ch, ox + size * 0.6 + i * step, oy + size * 0.2, size * 0.72)));
    return { strokes: out, width: barEndX - ox };
  }
  check("local recognizer: drawn radical √(9) and √(16)", () => {
    const r = H.recognizeMathExpression(drawRadical("9").strokes);
    assert.strictEqual(r.text, "√(9)", `got ${r.text}`);
    assert.ok(r.confidence > 0.3);
    assert.strictEqual(H.recognizeMathExpression(drawRadical("16").strokes).text, "√(16)");
    const arabic = H.recognizeMathExpression(drawRadical("9").strokes,
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "√(٩)", `got ${arabic.text}`);
  });
  check("local recognizer: radical in expression, coefficient and following term", () => {
    const r = drawRadical("16", 0, 0, 90);
    const eq = H.recognizeMathExpression([...r.strokes,
      ...drawGlyph("=", r.width + 18, 8, 74), ...drawGlyph("4", r.width + 110, 0, 90)]);
    assert.strictEqual(eq.text, "√(16)=4", `got ${eq.text}`);
    const coef = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 0, 90), ...drawRadical("9", 112, 0, 90).strokes]);
    assert.strictEqual(coef.text, "2√(9)", `got ${coef.text}`);
    const plus = drawRadical("9", 0, 0, 90);
    const after = H.recognizeMathExpression([...plus.strokes,
      ...drawGlyph("+", plus.width + 16, 0, 90), ...drawGlyph("2", plus.width + 122, 0, 90)]);
    assert.strictEqual(after.text, "√(9)+2", `got ${after.text}`);
    const squared = H.recognizeMathExpression(
      [...plus.strokes, ...drawGlyph("2", plus.width + 15, 2, 46)]);
    assert.strictEqual(squared.text, "√(9)^2", `got ${squared.text}`);
    const innerRad = drawRadical("9", 95, 18, 78);
    const outerSign = stroke([[2, 73], [28, 76], [50, 140], [77, 8],
      [105 + innerRad.width, 8]]);
    assert.strictEqual(
      H.recognizeMathExpression([outerSign, ...innerRad.strokes]).text, "√(√(9))");
  });
  check("local recognizer: radical with separate vinculum stroke", () => {
    const r = H.recognizeMathExpression(drawRadical("25", 0, 0, 90, true).strokes);
    assert.strictEqual(r.text, "√(25)", `got ${r.text}`);
  });
  check("local recognizer: radical inside fraction and fraction inside radical", () => {
    const rad = drawRadical("9", 10, 0, 80);
    const outerBar = stroke([[0, 98], [75, 100], [150, 97]]);
    const den = drawGlyph("2", 52, 112, 54);
    const r = H.recognizeMathExpression([...rad.strokes, outerBar, ...den]);
    assert.strictEqual(r.text, "(√(9))/(2)", `got ${r.text}`);
    const inner = drawFraction("3", "4", 95, 78, 48);
    const sign = stroke([[2, 73], [28, 76], [50, 132], [77, 11], [202, 11]]);
    const r2 = H.recognizeMathExpression([sign, ...inner.strokes]);
    assert.strictEqual(r2.text, "√((3)/(4))", `got ${r2.text}`);
  });
  check("local recognizer: radical logic does not break 7, bare √, nested fraction", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("7×6=42")).text, "7×6=42");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9÷3=3")).text, "9÷3=3");
    const bare = H.recognizeMathExpression(drawGlyph("√", 0, 0, 95));
    assert.strictEqual(bare.text, "√", `got ${bare.text}`);
    const innerFrac = drawFraction("1", "2", 30, 78, 44);
    const outerBar = stroke([[0, 150], [65, 152], [130, 149]]);
    const den = drawGlyph("3", 38, 164, 54);
    assert.strictEqual(
      H.recognizeMathExpression([...innerFrac.strokes, outerBar, ...den]).text,
      "((1)/(2))/(3)");
  });
  /* --- دليل جذر مرسوم: رقم صغير مرتفع في شق علامة √ قبلها --- */
  function drawIndexedRadical(index, radicand, ox = 200, oy = 0, size = 90,
      separateBar = false) {
    const rad = drawRadical(radicand, ox, oy, size, separateBar);
    const isz = size * 0.46, step = isz * 0.78, out = [...rad.strokes];
    [...index].forEach((ch, i) =>
      out.push(...drawGlyph(ch, ox - 6 - ([...index].length - i) * step,
        oy + size * 0.02, isz)));
    return { strokes: out, width: rad.width };
  }
  check("local recognizer: drawn root index ³√27, ⁴√16, ⁵√32 reads as index not coefficient", () => {
    assert.strictEqual(
      H.recognizeMathExpression(drawIndexedRadical("3", "27").strokes).text,
      "³√(27)");
    assert.strictEqual(
      H.recognizeMathExpression(drawIndexedRadical("4", "16").strokes).text,
      "⁴√(16)");
    assert.strictEqual(
      H.recognizeMathExpression(drawIndexedRadical("5", "32").strokes).text,
      "⁵√(32)");
    const arabic = H.recognizeMathExpression(
      drawIndexedRadical("3", "9").strokes, { arabicIndic: true });
    assert.strictEqual(arabic.text, "³√(٩)", `got ${arabic.text}`);
  });
  check("local recognizer: multi-digit root index and separate vinculum", () => {
    assert.strictEqual(
      H.recognizeMathExpression(drawIndexedRadical("12", "8").strokes).text,
      "¹²√(8)");
    assert.strictEqual(
      H.recognizeMathExpression(
        drawIndexedRadical("3", "27", 200, 0, 90, true).strokes).text,
      "³√(27)");
  });
  check("local recognizer: root index inside expression, coefficient before it", () => {
    const coef = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 0, 90), ...drawIndexedRadical("3", "27", 170).strokes]);
    assert.strictEqual(coef.text, "2³√(27)", `got ${coef.text}`);
    const rad = drawIndexedRadical("3", "27", 60);
    const after = H.recognizeMathExpression([...rad.strokes,
      ...drawGlyph("+", 60 + rad.width + 16, 0, 90),
      ...drawGlyph("1", 60 + rad.width + 122, 0, 90)]);
    assert.strictEqual(after.text, "³√(27)+1", `got ${after.text}`);
    const squared = H.recognizeMathExpression([...rad.strokes,
      ...drawGlyph("2", 60 + rad.width + 15, 2, 46)]);
    assert.strictEqual(squared.text, "³√(27)^2", `got ${squared.text}`);
  });
  check("local recognizer: root index logic does not break coefficient, plain radical, scripts", () => {
    const coef = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 0, 90), ...drawRadical("9", 112, 0, 90).strokes]);
    assert.strictEqual(coef.text, "2√(9)", `got ${coef.text}`);
    const smallLowCoef = H.recognizeMathExpression(
      [...drawGlyph("2", 150, 48, 44), ...drawRadical("9", 200, 0, 90).strokes]);
    assert.strictEqual(smallLowCoef.text, "2√(9)", `got ${smallLowCoef.text}`);
    assert.strictEqual(
      H.recognizeMathExpression(drawRadical("9", 0, 0, 90).strokes).text, "√(9)");
    const sup = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("2", 98, 0, 48),
       ...drawRadical("9", 210, 0, 90).strokes]);
    assert.strictEqual(sup.text, "x^2√(9)", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_1", `got ${sub.text}`);
    const implicit = H.recognizeMathExpression(
      [...drawGlyph("3", 0, 0, 90), ...drawGlyph("x", 105, 0, 90)]);
    assert.strictEqual(implicit.text, "3x", `got ${implicit.text}`);
  });
  /* --- قيمة مطلقة مرسومة: خطان عموديان أطول من المحتوى يحصرانه --- */
  function drawAbsolute(text, ox = 0, oy = 0, size = 90) {
    const step = size * 1.16, out = [];
    [...text].forEach((ch, i) =>
      out.push(...drawGlyph(ch, ox + size * 0.34 + i * step, oy + size * 0.12, size)));
    const rightX = ox + size * 0.34 + [...text].length * step - size * 0.16;
    const bar = x => stroke([[x, oy], [x + 2, oy + size * 0.62], [x, oy + size * 1.24]]);
    out.push(bar(ox), bar(rightX));
    return { strokes: out, width: rightX - ox };
  }
  check("local recognizer: drawn absolute value |x|, |-3|, |x-2|=5 not 1x1", () => {
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("-3").strokes).text, "|-3|");
    const eq = drawAbsolute("x-2");
    const r = H.recognizeMathExpression([...eq.strokes,
      ...drawGlyph("=", eq.width + 28, 11, 90),
      ...drawGlyph("5", eq.width + 134, 11, 90)]);
    assert.strictEqual(r.text, "|x-2|=5", `got ${r.text}`);
    const arabic = H.recognizeMathExpression(drawAbsolute("-3").strokes,
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "|-٣|", `got ${arabic.text}`);
  });
  check("local recognizer: absolute value in expression, exponent, pair of absolutes", () => {
    const abs = drawAbsolute("x", 120);
    const coef = H.recognizeMathExpression(
      [...drawGlyph("2", 0, 11, 90), ...abs.strokes]);
    assert.strictEqual(coef.text, "2|x|", `got ${coef.text}`);
    const sq = H.recognizeMathExpression(
      [...drawAbsolute("x").strokes, ...drawGlyph("2", 150, 2, 46)]);
    assert.strictEqual(sq.text, "|x|^2", `got ${sq.text}`);
    const first = drawAbsolute("x"), second = drawAbsolute("3", first.width + 130);
    const pair = H.recognizeMathExpression([...first.strokes, ...second.strokes,
      ...drawGlyph("+", first.width + 22, 11, 90)]);
    assert.strictEqual(pair.text, "|x|+|3|", `got ${pair.text}`);
  });
  check("local recognizer: fraction/radical inside absolute, absolute inside fraction/radical", () => {
    const frac = drawFraction("3", "4", 40, 78, 48);
    const bar = x => stroke([[x, -6], [x + 2, 78], [x, 162]]);
    const r = H.recognizeMathExpression(
      [...frac.strokes, bar(18), bar(40 + frac.barW + 20)]);
    assert.strictEqual(r.text, "|(3)/(4)|", `got ${r.text}`);
    const rad = drawRadical("9", 40, 8, 84);
    const r2 = H.recognizeMathExpression(
      [...rad.strokes, bar(16), bar(40 + rad.width + 22)]);
    assert.strictEqual(r2.text, "|√(9)|", `got ${r2.text}`);
    const numAbs = drawAbsolute("x", 30, 0, 62);
    const outerBar = stroke([[0, 96], [80, 98], [160, 95]]);
    const den = drawGlyph("2", 52, 110, 54);
    const r3 = H.recognizeMathExpression([...numAbs.strokes, outerBar, ...den]);
    assert.strictEqual(r3.text, "(|x|)/(2)", `got ${r3.text}`);
    const innerAbs = drawAbsolute("x", 95, 22, 72);
    const sign = stroke([[2, 76], [28, 79], [50, 128], [77, 12],
      [95 + innerAbs.width + 18, 12]]);
    const r4 = H.recognizeMathExpression([sign, ...innerAbs.strokes]);
    assert.strictEqual(r4.text, "√(|x|)", `got ${r4.text}`);
  });
  check("local recognizer: absolute logic does not claim 1+1, 11, 1x1, bare bars", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1+1")).text, "1+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("11")).text, "11");
    const straight = x => stroke([[x, 8], [x + 1, 50], [x, 94]]);
    const plus = H.recognizeMathExpression(
      [straight(20), ...drawGlyph("+", 70, 0, 90), straight(190)]);
    assert.strictEqual(plus.text, "1+1", `got ${plus.text}`);
    const ones = H.recognizeMathExpression(
      [straight(20), ...drawGlyph("x", 60, 0, 90), straight(180)]);
    assert.strictEqual(ones.text, "1x1", `got ${ones.text}`);
    const bare = H.recognizeMathExpression(
      [stroke([[10, 0], [12, 55], [10, 112]]), ...drawGlyph("x", 40, 11, 90)]);
    assert.strictEqual(bare.text, "1x", `got ${bare.text}`);
    const empty = H.recognizeMathExpression(
      [stroke([[10, 0], [12, 55], [10, 112]]),
       stroke([[90, 0], [92, 55], [90, 112]])]);
    assert.strictEqual(empty.text, "11", `got ${empty.text}`);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("7×6=42")).text, "7×6=42");
  });
  /* --- علاقات مرسومة ≤/≥/≠: شيفرون أو مساواة مع خط إضافي --- */
  check("local recognizer: drawn ≤ ≥ ≠ glyphs, not 5/2/4", () => {
    for (const s of ["≤", "≥", "≠"]) {
      const r = H.recognizeGlyph(drawGlyph(s, 50, 50, 100));
      assert.strictEqual(r.char, s, `symbol ${s} read as ${r.char}`);
      assert.ok(r.confidence > 0.35, `${s} confidence ${r.confidence}`);
    }
  });
  check("local recognizer: inequalities x≤5, x≥3, x≠3, chained, negative side", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≤5")).text, "x≤5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≥3")).text, "x≥3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≠3")).text, "x≠3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1≤x≤5")).text, "1≤x≤5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≤-2")).text, "x≤-2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3≥x")).text, "3≥x");
    const arabic = H.recognizeMathExpression(drawExpr("x≤5"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "x≤٥", `got ${arabic.text}`);
  });
  check("local recognizer: relation after absolute value and fraction", () => {
    const abs = drawAbsolute("x");
    const r = H.recognizeMathExpression([...abs.strokes,
      ...drawGlyph("≤", abs.width + 27, 11, 90),
      ...drawGlyph("3", abs.width + 132, 11, 90)]);
    assert.strictEqual(r.text, "|x|≤3", `got ${r.text}`);
    const frac = drawFraction("3", "4", 0, 80);
    const r2 = H.recognizeMathExpression([...frac.strokes,
      ...drawGlyph("≤", frac.barW + 24, 18, 90),
      ...drawGlyph("1", frac.barW + 129, 18, 90)]);
    assert.strictEqual(r2.text, "(3)/(4)≤1", `got ${r2.text}`);
  });
  check("local recognizer: relation logic does not claim <, >, =, digits, ÷, /", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x<5")).text, "x<5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x>3")).text, "x>3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x=5")).text, "x=5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x<-3")).text, "x<-3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x>-2")).text, "x>-2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5+2=7")).text, "5+2=7");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4×2=8")).text, "4×2=8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12÷3=4")).text, "12÷3=4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3/4")).text, "3/4");
  });
  /* --- مضروب مرسوم !: خط عمودي فوق نقطة --- */
  check("local recognizer: drawn factorial ! glyph, slanted and hooked variants", () => {
    const r = H.recognizeGlyph(drawGlyph("!", 50, 50, 100));
    assert.strictEqual(r.char, "!", `factorial read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `! confidence ${r.confidence}`);
    const slanted = H.recognizeGlyph(
      [stroke([[46,8],[54,68]]), stroke([[48,88],[54,94]])]);
    assert.strictEqual(slanted.char, "!", `slanted ! read as ${slanted.char}`);
    const hooked = H.recognizeGlyph(
      [stroke([[30,28],[52,8],[54,68]]), stroke([[50,88],[56,94]])]);
    assert.strictEqual(hooked.char, "!", `hooked ! read as ${hooked.char}`);
  });
  check("local recognizer: factorial in expressions 5!, 3!+2, (3+1)!, 5!!, 10!", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5!")).text, "5!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3!+2")).text, "3!+2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(3+1)!")).text, "(3+1)!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5!!")).text, "5!!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("10!")).text, "10!");
    const arabic = H.recognizeMathExpression(drawExpr("5!"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "٥!", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("5!").reverse());
    assert.strictEqual(reversed.text, "5!", `got ${reversed.text}`);
  });
  check("local recognizer: factorial after absolute/fraction, not swallowed by exponent", () => {
    const abs = drawAbsolute("x");
    const r = H.recognizeMathExpression([...abs.strokes,
      ...drawGlyph("!", abs.width + 27, 11, 90)]);
    assert.strictEqual(r.text, "|x|!", `got ${r.text}`);
    const droppedDot = H.recognizeMathExpression([...abs.strokes,
      stroke([[abs.width + 40, 11], [abs.width + 40, 65]]),
      stroke([[abs.width + 37, 92], [abs.width + 43, 98]])]);
    assert.strictEqual(droppedDot.text, "|x|!", `got ${droppedDot.text}`);
    const frac = H.recognizeMathExpression(drawFraction("5!", "3").strokes);
    assert.strictEqual(frac.text, "(5!)/(3)", `got ${frac.text}`);
    const supFact = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("2", 98, 0, 48),
       ...drawGlyph("!", 160, 0, 90)]);
    assert.strictEqual(supFact.text, "x^2!", `got ${supFact.text}`);
    const smallRaised = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("!", 98, 0, 44)]);
    assert.strictEqual(smallRaised.text, "x!", `got ${smallRaised.text}`);
    const factSup = H.recognizeMathExpression(
      [...drawExpr("5!"), ...drawGlyph("2", 190, 0, 48)]);
    assert.strictEqual(factSup.text, "5!^2", `got ${factSup.text}`);
  });
  check("local recognizer: factorial logic does not claim 1, 51, bar, decimals, i/l", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("51")).text, "51");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("11")).text, "11");
    const bar = H.recognizeMathExpression([stroke([[50,8],[51,50],[50,94]])]);
    assert.strictEqual(bar.text, "1", `bare bar read as ${bar.text}`);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3.5")).text, "3.5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12.5")).text, "12.5");
    assert.ok(!H.recognizeMathExpression(drawExpr("5.")).text.includes("!"));
    const dottedI = H.recognizeMathExpression(
      [stroke([[47,10],[53,16]]), stroke([[50,35],[50,94]])]);
    assert.ok(!dottedI.text.includes("!"), `i read as ${dottedI.text}`);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("12÷3=4")).text, "12÷3=4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1+1")).text, "1+1");
  });

  /* --- متغير n مرسوم: ساقان وقوس علوي (n! وx^n والمتتاليات) --- */
  check("local recognizer: drawn variable n glyph, two-stroke and pointed variants", () => {
    const r = H.recognizeGlyph(drawGlyph("n", 50, 50, 100));
    assert.strictEqual(r.char, "n", `n read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `n confidence ${r.confidence}`);
    const twoStroke = H.recognizeGlyph(
      [stroke([[26,12],[26,92]]),
       stroke([[26,42],[44,18],[64,20],[74,40],[74,92]])]);
    assert.strictEqual(twoStroke.char, "n", `two-stroke n read as ${twoStroke.char}`);
    const pointed = H.recognizeGlyph(
      [stroke([[24,92],[24,30],[50,12],[76,30],[76,92]])]);
    assert.strictEqual(pointed.char, "n", `pointed n read as ${pointed.char}`);
  });
  check("local recognizer: n in expressions n!, n+1, 2n, (n+1)!, n=5", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n!")).text, "n!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n+1")).text, "n+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2n")).text, "2n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(n+1)!")).text, "(n+1)!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n=5")).text, "n=5");
    const arabic = H.recognizeMathExpression(drawExpr("n+1"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "n+١", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("n!").reverse());
    assert.strictEqual(reversed.text, "n!");
  });
  check("local recognizer: n as exponent/subscript base, in fraction and absolute", () => {
    const sup = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("n", 98, 0, 48)]);
    assert.strictEqual(sup.text, "x^n", `got ${sup.text}`);
    const sq = H.recognizeMathExpression(
      [...drawGlyph("n", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "n^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("n", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "n_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("n!", "2").strokes);
    assert.strictEqual(frac.text, "(n!)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("n").strokes);
    assert.strictEqual(abs.text, "|n|", `got ${abs.text}`);
  });
  check("local recognizer: n logic does not claim 4, 9, 2, π, m, x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4")).text, "4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("49")).text, "49");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4+9=13")).text, "4+9=13");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2")).text, "2");
    assert.strictEqual(H.recognizeGlyph(drawGlyph("π", 50, 50, 100)).char, "π");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
    const m = H.recognizeGlyph([stroke(
      [[16,92],[16,16],[18,38],[32,20],[44,36],[44,92],[46,38],[60,20],[74,36],[74,92]])]);
    assert.notStrictEqual(m.char, "n", `m read as n`);
  });
  /* --- متغير a مرسوم: حلقة وساق يمنى مستقيمة حتى خط الأساس (a^2 و2a) --- */
  check("local recognizer: drawn variable a glyph, one-stroke and hooked variants", () => {
    const r = H.recognizeGlyph(drawGlyph("a", 50, 50, 100));
    assert.strictEqual(r.char, "a", `a read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `a confidence ${r.confidence}`);
    const oneStroke = H.recognizeGlyph([stroke(
      [[68,28],[48,16],[28,30],[24,56],[36,78],[56,80],[68,66],[68,18],[68,88]])]);
    assert.strictEqual(oneStroke.char, "a", `one-stroke a read as ${oneStroke.char}`);
    const hooked = H.recognizeGlyph(
      [stroke(Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [42 + Math.cos(t)*28, 52 + Math.sin(t)*34]; })),
       stroke([[68,18],[68,84],[78,88]])]);
    assert.strictEqual(hooked.char, "a", `hooked a read as ${hooked.char}`);
  });
  check("local recognizer: a in expressions a+2, 2a, a=3, a+n, (a+1)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a+2")).text, "a+2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2a")).text, "2a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a=3")).text, "a=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a+n")).text, "a+n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(a+1)")).text, "(a+1)");
    const arabic = H.recognizeMathExpression(drawExpr("a+2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "a+٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("2a").reverse());
    assert.strictEqual(reversed.text, "2a");
  });
  check("local recognizer: a as exponent/subscript base, in fraction and absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("a", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "a^2", `got ${sq.text}`);
    const sup = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("a", 98, 0, 48)]);
    assert.strictEqual(sup.text, "x^a", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("a", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "a_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("a", "2").strokes);
    assert.strictEqual(frac.text, "(a)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("a").strokes);
    assert.strictEqual(abs.text, "|a|", `got ${abs.text}`);
  });
  check("local recognizer: a logic does not claim 9, 0, 8, 6, n, x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("99")).text, "99");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9+9=18")).text, "9+9=18");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6")).text, "6");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n")).text, "n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
  });
  /* --- حرف f مرسوم: خطاف علوي وساق طويلة وشرطة عرضية (f(x) وf(2)) --- */
  check("local recognizer: drawn f glyph, slanted-bar and foot-hook variants", () => {
    const r = H.recognizeGlyph(drawGlyph("f", 50, 50, 100));
    assert.strictEqual(r.char, "f", `f read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `f confidence ${r.confidence}`);
    const slanted = H.recognizeGlyph(
      [stroke([[64,12],[48,18],[45,92]]), stroke([[26,40],[70,48]])]);
    assert.strictEqual(slanted.char, "f", `slanted-bar f read as ${slanted.char}`);
    const hooked = H.recognizeGlyph(
      [stroke([[74,18],[54,10],[44,28],[44,84],[58,92]]),
       stroke([[24,46],[66,44]])]);
    assert.strictEqual(hooked.char, "f", `foot-hook f read as ${hooked.char}`);
  });
  check("local recognizer: f in expressions f(x), f(2)=5, f(a), f(x)+1", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(x)")).text, "f(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(2)=5")).text, "f(2)=5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(a)")).text, "f(a)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(x)+1")).text, "f(x)+1");
    const arabic = H.recognizeMathExpression(drawExpr("f(2)"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "f(٢)", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("f(x)").reverse());
    assert.strictEqual(reversed.text, "f(x)");
  });
  check("local recognizer: f subscript base, in fraction and absolute", () => {
    const sub = H.recognizeMathExpression(
      [...drawGlyph("f", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "f_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("f", "2").strokes);
    assert.strictEqual(frac.text, "(f)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("f").strokes);
    assert.strictEqual(abs.text, "|f|", `got ${abs.text}`);
  });
  check("local recognizer: f logic does not claim +, 1, ÷, ≠, √, x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("+")).text, "+");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2+3=5")).text, "2+3=5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6÷2=3")).text, "6÷2=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≠3")).text, "x≠3");
    assert.strictEqual(H.recognizeGlyph(drawGlyph("√", 50, 50, 100)).char, "√");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
  });
  /* --- حرف t مرسوم: ساق بلا خطاف علوي وشرطة فوق المنتصف وخطاف سفلي (f(t) وt=2) --- */
  check("local recognizer: drawn t glyph, slanted-bar and straight-stem variants", () => {
    const r = H.recognizeGlyph(drawGlyph("t", 50, 50, 100));
    assert.strictEqual(r.char, "t", `t read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `t confidence ${r.confidence}`);
    const slanted = H.recognizeGlyph(
      [stroke([[52,8],[50,80],[62,92]]), stroke([[24,34],[76,44]])]);
    assert.strictEqual(slanted.char, "t", `slanted-bar t read as ${slanted.char}`);
    const straight = H.recognizeGlyph(
      [stroke([[48,10],[46,90]]), stroke([[20,42],[80,40]])]);
    assert.strictEqual(straight.char, "t", `straight-stem t read as ${straight.char}`);
  });
  check("local recognizer: t in expressions f(t), t+1, 2t, t=2, t+a", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(t)")).text, "f(t)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t+1")).text, "t+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2t")).text, "2t");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t=2")).text, "t=2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t+a")).text, "t+a");
    const arabic = H.recognizeMathExpression(drawExpr("t=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "t=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("f(t)").reverse());
    assert.strictEqual(reversed.text, "f(t)");
  });
  check("local recognizer: t exponent/subscript base, in fraction and absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("t", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "t^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("t", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "t_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("t", "2").strokes);
    assert.strictEqual(frac.text, "(t)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("t").strokes);
    assert.strictEqual(abs.text, "|t|", `got ${abs.text}`);
  });
  check("local recognizer: t logic does not claim +, f, 1, 7, ÷, ≠, x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("+")).text, "+");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2+3=5")).text, "2+3=5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(x)")).text, "f(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("7")).text, "7");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6÷2=3")).text, "6÷2=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≠3")).text, "x≠3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
  });
  /* --- حرف e (عدد أويلر): حلقة علوية صغيرة وشرطة أفقية وبطن مفتوح يمينًا --- */
  check("local recognizer: drawn e glyph, bar+c and tight-loop variants", () => {
    const r = H.recognizeGlyph(drawGlyph("e", 50, 50, 100));
    assert.strictEqual(r.char, "e", `e read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `e confidence ${r.confidence}`);
    const twoStroke = H.recognizeGlyph(
      [stroke([[28,44],[72,44]]),
       stroke([[74,30],[56,16],[34,22],[26,46],[32,72],[52,88],[74,78]])]);
    assert.strictEqual(twoStroke.char, "e", `bar+c e read as ${twoStroke.char}`);
    const tight = H.recognizeGlyph(
      [stroke([[34,48],[64,46],[66,32],[54,20],[40,24],[32,40],[34,64],[46,82],[66,84],[76,72]])]);
    assert.strictEqual(tight.char, "e", `tight-loop e read as ${tight.char}`);
  });
  check("local recognizer: e in expressions e+1, 2e, e=2, f(e)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e+1")).text, "e+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2e")).text, "2e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e=2")).text, "e=2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(e)")).text, "f(e)");
    const arabic = H.recognizeMathExpression(drawExpr("e=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "e=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("e+1").reverse());
    assert.strictEqual(reversed.text, "e+1");
  });
  check("local recognizer: e exponent base e^x/e^2, subscript, fraction, absolute", () => {
    const ex = H.recognizeMathExpression(
      [...drawGlyph("e", 0, 0, 90), ...drawGlyph("x", 98, 0, 48)]);
    assert.strictEqual(ex.text, "e^x", `got ${ex.text}`);
    const sq = H.recognizeMathExpression(
      [...drawGlyph("e", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "e^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("e", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "e_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("e", "2").strokes);
    assert.strictEqual(frac.text, "(e)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("e").strokes);
    assert.strictEqual(abs.text, "|e|", `got ${abs.text}`);
  });
  check("local recognizer: e logic does not claim 9, 4, a, 6, 0, 5, 8, f(t), x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9+9=18")).text, "9+9=18");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4")).text, "4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6")).text, "6");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5")).text, "5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(t)")).text, "f(t)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t+1")).text, "t+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
  });
  /* --- حرف θ (ثيتا، زاوية): بيضاوي مغلق تعبره شرطة أفقية في المنتصف --- */
  check("local recognizer: drawn θ glyph, short-bar, one-stroke and round variants", () => {
    const r = H.recognizeGlyph(drawGlyph("θ", 50, 50, 100));
    assert.strictEqual(r.char, "θ", `θ read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `θ confidence ${r.confidence}`);
    const oval = (cx, cy, rx, ry) => stroke(Array.from({length: 25}, (_, i) => {
      const a = -Math.PI/2 + i/24*Math.PI*2;
      return [cx + Math.cos(a)*rx, cy + Math.sin(a)*ry]; }));
    const shortBar = H.recognizeGlyph([oval(50, 50, 30, 42), stroke([[36,50],[64,50]])]);
    assert.strictEqual(shortBar.char, "θ", `short-bar θ read as ${shortBar.char}`);
    const oneStroke = H.recognizeGlyph([stroke(
      [[32,50],[68,50],[72,36],[62,16],[42,10],[26,26],[24,52],[34,78],[54,90],[72,76],[78,52],[70,50]])]);
    assert.strictEqual(oneStroke.char, "θ", `one-stroke θ read as ${oneStroke.char}`);
    const round = H.recognizeGlyph([oval(50, 52, 34, 36), stroke([[28,52],[72,52]])]);
    assert.strictEqual(round.char, "θ", `round θ read as ${round.char}`);
  });
  check("local recognizer: θ in expressions θ+1, 2θ, θ=30, f(θ)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ+1")).text, "θ+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2θ")).text, "2θ");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ=30")).text, "θ=30");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(θ)")).text, "f(θ)");
    const arabic = H.recognizeMathExpression(drawExpr("θ=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "θ=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("θ+1").reverse());
    assert.strictEqual(reversed.text, "θ+1");
  });
  check("local recognizer: θ exponent θ^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("θ", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "θ^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("θ", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "θ_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("θ", "2").strokes);
    assert.strictEqual(frac.text, "(θ)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("θ").strokes);
    assert.strictEqual(abs.text, "|θ|", `got ${abs.text}`);
  });
  check("local recognizer: θ logic does not claim e, 0, 9, 8, a, 6, 4, f(e)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e+1")).text, "e+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0+0=0")).text, "0+0=0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6")).text, "6");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4")).text, "4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(e)")).text, "f(e)");
  });

  /* --- حرف k (ثابت/تناسب): ساق عمودية كاملة وذراعان مائلتان تلتقيان بها --- */
  check("local recognizer: drawn k glyph, three-stroke, one-stroke and curved-arm variants", () => {
    const r = H.recognizeGlyph(drawGlyph("k", 50, 50, 100));
    assert.strictEqual(r.char, "k", `k read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `k confidence ${r.confidence}`);
    const three = H.recognizeGlyph([stroke([[30,8],[30,92]]),
      stroke([[70,28],[36,54]]), stroke([[42,62],[74,92]])]);
    assert.strictEqual(three.char, "k", `three-stroke k read as ${three.char}`);
    const one = H.recognizeGlyph([stroke(
      [[30,92],[30,8],[30,54],[70,28],[38,58],[74,92]])]);
    assert.strictEqual(one.char, "k", `one-stroke k read as ${one.char}`);
    const curved = H.recognizeGlyph([stroke([[30,8],[30,92]]),
      stroke([[72,26],[50,40],[36,55],[54,74],[74,92]])]);
    assert.strictEqual(curved.char, "k", `curved-arm k read as ${curved.char}`);
  });
  check("local recognizer: k in expressions k+1, 2k, k=3, f(k)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k+1")).text, "k+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2k")).text, "2k");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k=3")).text, "k=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(k)")).text, "f(k)");
    const arabic = H.recognizeMathExpression(drawExpr("k=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "k=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("k+1").reverse());
    assert.strictEqual(reversed.text, "k+1");
  });
  check("local recognizer: k exponent k^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("k", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "k^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("k", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "k_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("k", "2").strokes);
    assert.strictEqual(frac.text, "(k)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("k").strokes);
    assert.strictEqual(abs.text, "|k|", `got ${abs.text}`);
  });
  check("local recognizer: k logic does not claim t, f, x, <, 4, 5, θ, e", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t")).text, "t");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t+1")).text, "t+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(t)")).text, "f(t)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("<")).text, "<");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1<5")).text, "1<5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("4")).text, "4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5")).text, "5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ")).text, "θ");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
  });

  /* --- حرف m (الميل/الكتلة): ثلاث سيقان وقوسان علويان --- */
  check("local recognizer: drawn m glyph, stem+arches, rounded and pointed variants", () => {
    const r = H.recognizeGlyph(drawGlyph("m", 50, 50, 100));
    assert.strictEqual(r.char, "m", `m read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `m confidence ${r.confidence}`);
    const stemArches = H.recognizeGlyph([stroke([[16,14],[16,92]]),
      stroke([[16,40],[30,18],[44,36],[44,92],[46,38],[60,18],[74,36],[74,92]])]);
    assert.strictEqual(stemArches.char, "m", `stem+arches m read as ${stemArches.char}`);
    const rounded = H.recognizeGlyph([stroke(
      [[14,92],[14,24],[16,40],[28,22],[42,34],[42,92],[44,36],[58,22],[72,34],[72,92]])]);
    assert.strictEqual(rounded.char, "m", `rounded m read as ${rounded.char}`);
    const pointed = H.recognizeGlyph([stroke(
      [[16,92],[16,18],[30,42],[44,18],[44,92],[44,42],[58,42],[72,18],[72,92]])]);
    assert.strictEqual(pointed.char, "m", `pointed m read as ${pointed.char}`);
  });
  check("local recognizer: m in expressions m+1, 2m, m=3, f(m), mx", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("m+1")).text, "m+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2m")).text, "2m");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("m=3")).text, "m=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(m)")).text, "f(m)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("mx")).text, "mx");
    const arabic = H.recognizeMathExpression(drawExpr("m=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "m=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("m+1").reverse());
    assert.strictEqual(reversed.text, "m+1");
  });
  check("local recognizer: m exponent m^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("m", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "m^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("m", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "m_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("m", "2").strokes);
    assert.strictEqual(frac.text, "(m)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("m").strokes);
    assert.strictEqual(abs.text, "|m|", `got ${abs.text}`);
  });
  check("local recognizer: m logic does not claim n, π, k, t, x, س", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n")).text, "n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n+1")).text, "n+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("π")).text, "π");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k")).text, "k");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k=3")).text, "k=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t")).text, "t");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x")).text, "x");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("س")).text, "س");
  });
  /* --- حرف b (المقطع/معامل): ساق طويلة يسارًا وبطن سفلي أيمن --- */
  check("local recognizer: drawn b glyph, one-stroke, flat and pointed belly variants", () => {
    const r = H.recognizeGlyph(drawGlyph("b", 50, 50, 100));
    assert.strictEqual(r.char, "b", `b read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `b confidence ${r.confidence}`);
    const one = H.recognizeGlyph([stroke(
      [[30,8],[30,92],[34,66],[52,48],[72,58],[74,78],[58,92],[30,92]])]);
    assert.strictEqual(one.char, "b", `one-stroke b read as ${one.char}`);
    const flat = H.recognizeGlyph([stroke([[30,8],[30,92]]),
      stroke([[30,48],[58,44],[76,60],[72,84],[50,92],[30,90]])]);
    assert.strictEqual(flat.char, "b", `flat-belly b read as ${flat.char}`);
    const pointed = H.recognizeGlyph([stroke([[30,8],[30,92]]),
      stroke([[30,50],[56,46],[76,66],[56,90],[30,90]])]);
    assert.strictEqual(pointed.char, "b", `pointed-belly b read as ${pointed.char}`);
  });
  check("local recognizer: b in expressions y=mx+b, b+1, 2b, b=3, f(b)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y=mx+b")).text, "y=mx+b");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("b+1")).text, "b+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2b")).text, "2b");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("b=3")).text, "b=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(b)")).text, "f(b)");
    const arabic = H.recognizeMathExpression(drawExpr("b=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "b=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("b+1").reverse());
    assert.strictEqual(reversed.text, "b+1");
  });
  check("local recognizer: b exponent b^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("b", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "b^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("b", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "b_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("b", "2").strokes);
    assert.strictEqual(frac.text, "(b)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("b").strokes);
    assert.strictEqual(abs.text, "|b|", `got ${abs.text}`);
  });
  check("local recognizer: b logic does not claim 6, k, 1, a, e, θ, 0, 8", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6")).text, "6");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6+1")).text, "6+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("16")).text, "16");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k")).text, "k");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k=3")).text, "k=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ")).text, "θ");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
  });
  /* --- حرف r (نصف القطر): ساق يسارًا وكتف علوي أيمن لا ينزل للأساس --- */
  check("local recognizer: drawn r glyph, one-stroke, flat-top and small variants", () => {
    const r = H.recognizeGlyph(drawGlyph("r", 50, 50, 100));
    assert.strictEqual(r.char, "r", `r read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `r confidence ${r.confidence}`);
    const one = H.recognizeGlyph([stroke(
      [[30,92],[30,14],[34,38],[48,20],[64,24],[70,42]])]);
    assert.strictEqual(one.char, "r", `one-stroke r read as ${one.char}`);
    const flat = H.recognizeGlyph([stroke(
      [[30,92],[30,16],[52,16],[68,30],[60,48]])]);
    assert.strictEqual(flat.char, "r", `flat-top r read as ${flat.char}`);
    const small = H.recognizeGlyph([stroke(
      [[32,90],[32,30],[50,14],[68,30]])]);
    assert.strictEqual(small.char, "r", `small r read as ${small.char}`);
  });
  check("local recognizer: r in expressions πr, r+1, 2r, r=3, f(r)", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("πr")).text, "πr");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("r+1")).text, "r+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2r")).text, "2r");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("r=3")).text, "r=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(r)")).text, "f(r)");
    const arabic = H.recognizeMathExpression(drawExpr("r=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "r=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("r+1").reverse());
    assert.strictEqual(reversed.text, "r+1");
    /* ساق π اليسرى وساق r ليستا حدّي قيمة مطلقة حول بقية π */
    const piR = H.recognizeMathExpression([
      stroke([[8,21],[78,21]]), stroke([[130,33],[149,18],[162,21],[163,41]]),
      stroke([[59,21],[58,74]]), stroke([[26,20],[27,76]]),
      stroke([[131,14],[132,82]])]);
    assert.strictEqual(piR.text, "πr", `got ${piR.text}`);
  });
  check("local recognizer: r exponent r^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("r", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "r^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("r", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "r_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("r", "2").strokes);
    assert.strictEqual(frac.text, "(r)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("r").strokes);
    assert.strictEqual(abs.text, "|r|", `got ${abs.text}`);
  });
  check("local recognizer: r logic does not claim n, m, e, k, 1, π, 7, 2, 0, a", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n")).text, "n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n+1")).text, "n+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("m")).text, "m");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k")).text, "k");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k=3")).text, "k=3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("π")).text, "π");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("7")).text, "7");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2")).text, "2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
  });
  /* --- حرف d (التفاضل dx): بطن سفلي يسارًا وساق يمنى طويلة فوقه --- */
  check("local recognizer: drawn d glyph, one-stroke, small and flat belly variants", () => {
    const d = H.recognizeGlyph(drawGlyph("d", 50, 50, 100));
    assert.strictEqual(d.char, "d", `d read as ${d.char}`);
    assert.ok(d.confidence > 0.35, `d confidence ${d.confidence}`);
    const one = H.recognizeGlyph([stroke(
      [[70,8],[70,92],[66,68],[48,52],[28,60],[26,78],[42,92],[70,92]])]);
    assert.strictEqual(one.char, "d", `one-stroke d read as ${one.char}`);
    const small = H.recognizeGlyph([
      stroke(Array.from({ length: 25 }, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [50 + Math.cos(t)*22, 70 + Math.sin(t)*22]; })),
      stroke([[68,8],[68,92]])]);
    assert.strictEqual(small.char, "d", `small-belly d read as ${small.char}`);
    const flat = H.recognizeGlyph([stroke(
      [[70,54],[44,50],[24,64],[28,84],[50,92],[70,90]]),
      stroke([[70,8],[70,92]])]);
    assert.strictEqual(flat.char, "d", `flat-belly d read as ${flat.char}`);
  });
  check("local recognizer: d in expressions dx, d+1, 2d, d=2, f(d), ad", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("dx")).text, "dx");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("d+1")).text, "d+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2d")).text, "2d");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("d=2")).text, "d=2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(d)")).text, "f(d)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ad")).text, "ad");
    /* ساقا a/π وd ليستا حدّي قيمة مطلقة حول بطن d */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("da")).text, "da");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("πd")).text, "πd");
    const arabic = H.recognizeMathExpression(drawExpr("d=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "d=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("d+1").reverse());
    assert.strictEqual(reversed.text, "d+1");
  });
  check("local recognizer: d exponent d^2, subscript, dy/dx fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("d", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "d^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("d", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "d_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("dy", "dx").strokes);
    assert.strictEqual(frac.text, "(dy)/(dx)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("d").strokes);
    assert.strictEqual(abs.text, "|d|", `got ${abs.text}`);
  });
  check("local recognizer: d logic does not claim a, b, 9, 0, 6, e, θ, r, k", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a+1")).text, "a+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("b")).text, "b");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("b+1")).text, "b+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6")).text, "6");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ")).text, "θ");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("r")).text, "r");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("k")).text, "k");
  });
  /* --- حرف s مرسوم: منحنى مزدوج أملس بلا قمة مسطحة ولا جانب أيسر عمودي
     (s=5 و2s+1)؛ قمة 5 المسطحة وجانبها العمودي لا يحققانه --- */
  check("local recognizer: drawn s glyph, flat, narrow and angular variants", () => {
    const s = H.recognizeGlyph(drawGlyph("s", 50, 50, 100));
    assert.strictEqual(s.char, "s", `s read as ${s.char}`);
    assert.ok(s.confidence > 0.35, `s confidence ${s.confidence}`);
    const flat = H.recognizeGlyph([stroke(
      [[70,14],[44,10],[30,26],[40,44],[64,56],[72,76],[52,92],[30,88]])]);
    assert.strictEqual(flat.char, "s", `flat s read as ${flat.char}`);
    const narrow = H.recognizeGlyph([stroke(
      [[66,20],[48,10],[36,22],[38,40],[56,52],[64,70],[54,88],[36,90],[28,80]])]);
    assert.strictEqual(narrow.char, "s", `narrow s read as ${narrow.char}`);
    const angular = H.recognizeGlyph([stroke(
      [[70,16],[38,12],[34,40],[66,58],[68,84],[34,90]])]);
    assert.strictEqual(angular.char, "s", `angular s read as ${angular.char}`);
  });
  check("local recognizer: s in expressions s=5, 2s+1, s+5, 5s, f(s), as, sa", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("s=5")).text, "s=5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2s+1")).text, "2s+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("s+5")).text, "s+5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5s")).text, "5s");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(s)")).text, "f(s)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("as")).text, "as");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("sa")).text, "sa");
    const arabic = H.recognizeMathExpression(drawExpr("s=5"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "s=٥", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("2s+1").reverse());
    assert.strictEqual(reversed.text, "2s+1");
  });
  check("local recognizer: s exponent s^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("s", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "s^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("s", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "s_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("s", "2").strokes);
    assert.strictEqual(frac.text, "(s)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("s").strokes);
    assert.strictEqual(abs.text, "|s|", `got ${abs.text}`);
  });
  check("local recognizer: s logic does not claim 5, 3, 2, 8, e, ع, a, d", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5")).text, "5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("55")).text, "55");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5+5=10")).text, "5+5=10");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3")).text, "3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2")).text, "2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("e")).text, "e");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("d")).text, "d");
    const sloppy5 = H.recognizeGlyph([stroke(
      [[74,10],[34,10],[32,40],[58,40],[72,58],[66,84],[44,92],[26,84]])]);
    assert.strictEqual(sloppy5.char, "5", `sloppy 5 read as ${sloppy5.char}`);
  });
  /* --- حرف z مرسوم: شريط علوي مسطح وقطر مستقيم وشريط سفلي مسطح
     (z=2 و2z وx/y/z)؛ قمة 2 المنحنية وقاعدتها المنحنية لا يحققانه --- */
  check("local recognizer: drawn z glyph, crossed, curved and diagcurve variants", () => {
    const z = H.recognizeGlyph(drawGlyph("z", 50, 50, 100));
    assert.strictEqual(z.char, "z", `z read as ${z.char}`);
    assert.ok(z.confidence > 0.35, `z confidence ${z.confidence}`);
    const crossed = H.recognizeGlyph([stroke(
      [[22,12],[80,12],[24,88],[82,88]]), stroke([[38,52],[64,48]])]);
    assert.strictEqual(crossed.char, "z", `crossed z read as ${crossed.char}`);
    const curved = H.recognizeGlyph([stroke(
      [[26,14],[74,10],[50,50],[28,86],[76,90]])]);
    assert.strictEqual(curved.char, "z", `curved z read as ${curved.char}`);
    const diag = H.recognizeGlyph([stroke(
      [[24,12],[76,12],[62,42],[40,66],[26,88],[78,88]])]);
    assert.strictEqual(diag.char, "z", `diagcurve z read as ${diag.char}`);
  });
  check("local recognizer: z in expressions z=2, 2z, z+1, f(z), az, za, z=x", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("z=2")).text, "z=2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2z")).text, "2z");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("z+1")).text, "z+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(z)")).text, "f(z)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("az")).text, "az");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("za")).text, "za");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("z=x")).text, "z=x");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("xyz")).text, "xyz");
    const arabic = H.recognizeMathExpression(drawExpr("z=2"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "z=٢", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("2z+1").reverse());
    assert.strictEqual(reversed.text, "2z+1");
  });
  check("local recognizer: z exponent z^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("z", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "z^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("z", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "z_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("z", "2").strokes);
    assert.strictEqual(frac.text, "(z)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("z").strokes);
    assert.strictEqual(abs.text, "|z|", `got ${abs.text}`);
  });
  check("local recognizer: z logic does not claim 2, 7, 3, 8, s, a, ≥", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2")).text, "2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("22")).text, "22");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2+2=4")).text, "2+2=4");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("7")).text, "7");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3")).text, "3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("8")).text, "8");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("s")).text, "s");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≥2")).text, "x≥2");
    const angular2 = H.recognizeGlyph([stroke(
      [[26,28],[48,8],[72,20],[66,44],[28,88],[78,88]])]);
    assert.strictEqual(angular2.char, "2", `angular 2 read as ${angular2.char}`);
  });
  /* --- حرف g مرسوم (دالة g(x) وجاذبية): حلقة علوية وساق يمنى تنزل تحت
     خط الأساس بخطاف يساري، بضربة أو ضربتين أو حلقتين؛ حلقة a بساقها
     القصيرة وذيل 9 وحلقة d بساقها الصاعدة لا تحققانه --- */
  check("local recognizer: drawn g glyph, one-stroke, double-loop, hook variants", () => {
    const g = H.recognizeGlyph(drawGlyph("g", 50, 50, 100));
    assert.strictEqual(g.char, "g", `g read as ${g.char}`);
    assert.ok(g.confidence > 0.35, `g confidence ${g.confidence}`);
    const one = H.recognizeGlyph([stroke(
      [[70,26],[52,16],[30,26],[26,48],[40,66],[60,64],[70,50],[70,80],[54,95],[30,90]])]);
    assert.strictEqual(one.char, "g", `one-stroke g read as ${one.char}`);
    const dbl = H.recognizeGlyph([
      stroke(Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [48 + Math.cos(t)*24, 34 + Math.sin(t)*22]; })),
      stroke([[70,18],[70,72],[56,90],[32,88],[26,74],[44,66],[68,70]])]);
    assert.strictEqual(dbl.char, "g", `double-loop g read as ${dbl.char}`);
    const hook = H.recognizeGlyph([
      stroke(Array.from({length: 25}, (_, i) => { const t = -Math.PI/2 + i/24*Math.PI*2;
        return [45 + Math.cos(t)*25, 42 + Math.sin(t)*27]; })),
      stroke([[68,18],[70,62],[62,86],[42,96],[24,88]])]);
    assert.strictEqual(hook.char, "g", `hook g read as ${hook.char}`);
  });
  check("local recognizer: g in expressions g(x), y=g, 2g, ag, ga, g=9", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("g(x)")).text, "g(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y=g")).text, "y=g");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("g=g")).text, "g=g");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2g")).text, "2g");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("g+1")).text, "g+1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(g)")).text, "f(g)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ag")).text, "ag");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ga")).text, "ga");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("g=9")).text, "g=9");
    const arabic = H.recognizeMathExpression(drawExpr("g=9"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "g=٩", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("y=g").reverse());
    assert.strictEqual(reversed.text, "y=g");
  });
  check("local recognizer: g exponent g^2, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("g", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "g^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("g", 0, 0, 90), ...drawGlyph("1", 95, 48, 48)]);
    assert.strictEqual(sub.text, "g_1", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("y", "g").strokes);
    assert.strictEqual(frac.text, "(y)/(g)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("g").strokes);
    assert.strictEqual(abs.text, "|g|", `got ${abs.text}`);
  });
  /* تجميع شرطتي =: مرجع الارتفاع كان ينخفض بضربات صفرية الارتفاع وجيران
     متعددي الضربات قصار (y=s وy=y) فتنفصل الشرطتان، وy وحدها تتفكك */
  check("local recognizer: equals bars group with short neighbours and alone", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("=")).text, "=");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y=s")).text, "y=s");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("s=y")).text, "s=y");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y=y")).text, "y=y");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y=r")).text, "y=r");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("y")).text, "y");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("yy")).text, "yy");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2+2=4")).text, "2+2=4");
  });
  check("local recognizer: g/equals logic does not claim a, 9, d, b, ≤, ≠, ÷, -", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("a")).text, "a");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("9")).text, "9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("d")).text, "d");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("b")).text, "b");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≤5")).text, "x≤5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≥5")).text, "x≥5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x≠3")).text, "x≠3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6÷2")).text, "6÷2");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5-3")).text, "5-3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5--3")).text, "5--3");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("t-1")).text, "t-1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("11")).text, "11");
  });

  /* --- حرف i مرسوم (الوحدة التخيلية وsin): نقطة فوق ساق قصيرة؛
     النقطة هي الفارق عن 1 و|، وموضعها فوق الساق فارقها عن !،
     وساق j النازلة تحت الأساس بخطاف لا تُسرق i --- */
  check("local recognizer: drawn i glyph, circle-dot, serif, hook, short, tall, slant", () => {
    const i = H.recognizeGlyph(drawGlyph("i", 50, 50, 100));
    assert.strictEqual(i.char, "i", `i read as ${i.char}`);
    assert.ok(i.confidence > 0.35, `i confidence ${i.confidence}`);
    const circle = H.recognizeGlyph([stroke([[50,40],[50,92]]),
      stroke(Array.from({length: 13}, (_, k) => { const t = k/12*Math.PI*2;
        return [50 + Math.cos(t)*8, 15 + Math.sin(t)*8]; }))]);
    assert.strictEqual(circle.char, "i", `circle-dot i read as ${circle.char}`);
    const serif = H.recognizeGlyph([
      stroke([[30,40],[70,40],[50,42],[50,90],[30,92],[70,92]]),
      stroke([[47,12],[53,18]])]);
    assert.strictEqual(serif.char, "i", `serif i read as ${serif.char}`);
    const hook = H.recognizeGlyph([stroke([[38,46],[50,40],[50,86],[40,94]]),
      stroke([[47,12],[53,18]])]);
    assert.strictEqual(hook.char, "i", `hook i read as ${hook.char}`);
    const short = H.recognizeGlyph([stroke([[50,55],[50,92]]),
      stroke([[47,30],[53,36]])]);
    assert.strictEqual(short.char, "i", `short i read as ${short.char}`);
    const slant = H.recognizeGlyph([stroke([[56,40],[44,92]]),
      stroke([[58,12],[64,18]])]);
    assert.strictEqual(slant.char, "i", `slant i read as ${slant.char}`);
  });
  check("local recognizer: i in expressions i=1, 2i, sin(x), i=i, ai, ia", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("i")).text, "i");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("i=1")).text, "i=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("i=n")).text, "i=n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2i")).text, "2i");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("sin")).text, "sin");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("sin(x)")).text, "sin(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("i=i")).text, "i=i");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ii")).text, "ii");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ai")).text, "ai");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ia")).text, "ia");
    const arabic = H.recognizeMathExpression(drawExpr("i=9"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "i=٩", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("i=1").reverse());
    assert.strictEqual(reversed.text, "i=1");
  });
  check("local recognizer: i exponent i^2=-1, e^i, subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("i", 0, 0, 90), ...drawGlyph("2", 80, 0, 48)]);
    assert.strictEqual(sq.text, "i^2", `got ${sq.text}`);
    const ei = H.recognizeMathExpression(
      [...drawGlyph("e", 0, 0, 90), ...drawGlyph("i", 98, 0, 48)]);
    assert.strictEqual(ei.text, "e^i", `got ${ei.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("i", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_i", `got ${sub.text}`);
    const fracDen = H.recognizeMathExpression(drawFraction("1", "i").strokes);
    assert.strictEqual(fracDen.text, "(1)/(i)", `got ${fracDen.text}`);
    const fracNum = H.recognizeMathExpression(drawFraction("i", "2").strokes);
    assert.strictEqual(fracNum.text, "(i)/(2)", `got ${fracNum.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("i").strokes);
    assert.strictEqual(abs.text, "|i|", `got ${abs.text}`);
  });
  /* نقطة i/÷ تسبق ساقها/خطها بترتيب minY فكانت تفتح سطرًا وحدها:
     i وحدها و÷ وحدها وi في سطر ثانٍ تحت سطر آخر */
  check("local recognizer: dot lines i alone, ÷ alone, second line, dot offset", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("÷")).text, "÷");
    const two = [...drawExpr("x+1"),
      ...drawExpr("i=1").map(s => stroke(s.points.map(p => [p.x, p.y + 110])))];
    assert.strictEqual(H.recognizeMathExpression(two).text, "x+1 i=1");
    const offset = [stroke([[45,36],[45,83]]), stroke([[55,11],[61,16]]),
      ...drawGlyph("=", 105, 0, 90), ...drawGlyph("1", 210, 0, 90)];
    assert.strictEqual(H.recognizeMathExpression(offset).text, "i=1");
  });
  check("local recognizer: j and punctuation guards, not stolen by i", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("j")).text, "j");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("j=1")).text, "j=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2j")).text, "2j");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ij")).text, "ij");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x:y")).text, "x:y");
    /* ; و؛ شكلهما واحد تقريبًا فيُقبل أيٌّ منهما؛ المهم ألا تُقرأ i/j */
    assert.ok(["x;y", "x؛y"].includes(
      H.recognizeMathExpression(drawExpr("x;y")).text));
    assert.ok(["x;y", "x؛y"].includes(
      H.recognizeMathExpression(drawExpr("x؛y")).text));
  });
  check("local recognizer: i logic does not claim 1, !, decimal, ÷ in expression", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("11")).text, "11");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1=1")).text, "1=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("!")).text, "!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("5!")).text, "5!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("n!")).text, "n!");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("3.14")).text, "3.14");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0.5")).text, "0.5");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("6÷2")).text, "6÷2");
    /* l مستقيمة بلا نقطة لا تُميَّز عن 1، لكنها لا تصير i */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("l")).text, "1");
    const bangCircle = H.recognizeGlyph([stroke([[50,6],[50,68]]),
      stroke(Array.from({length: 13}, (_, k) => { const t = k/12*Math.PI*2;
        return [50 + Math.cos(t)*7, 90 + Math.sin(t)*7]; }))]);
    assert.strictEqual(bangCircle.char, "!", `circle-dot ! read as ${bangCircle.char}`);
  });

  /* --- حرفا c وo (يفتحان cos/cot مع s/t الموجودتين): c قوس مفتوح يمينًا
     أعرض من القوس ( وأقصر منه، وo حلقة مستديرة أعرض من الصفر البيضاوي؛
     حرّاس أقواس أوسع وصفر أدوَر تحمي الرمزين القائمين --- */
  check("local recognizer: drawn c glyph, flat, wide-open, narrow-open, reversed", () => {
    const c = H.recognizeGlyph(drawGlyph("c", 50, 50, 100));
    assert.strictEqual(c.char, "c", `c read as ${c.char}`);
    assert.ok(c.confidence > 0.35, `c confidence ${c.confidence}`);
    const flat = H.recognizeGlyph([stroke(
      [[74,30],[58,17],[38,20],[25,38],[25,66],[38,85],[58,87],[74,74]])]);
    assert.strictEqual(flat.char, "c", `flat c read as ${flat.char}`);
    const arcShape = (rx, ry, a0, a1) => [stroke(Array.from({length: 25}, (_, i) => {
      const a = a0 + i/24*(a1 - a0); return [52 + Math.cos(a)*rx, 52 + Math.sin(a)*ry]; }))];
    const wide = H.recognizeGlyph(arcShape(31, 32, -0.55, -(2*Math.PI - 0.55)));
    assert.strictEqual(wide.char, "c", `wide-open c read as ${wide.char}`);
    const narrow = H.recognizeGlyph(arcShape(25, 35, -1.1, -(2*Math.PI - 1.1)));
    assert.strictEqual(narrow.char, "c", `narrow-open c read as ${narrow.char}`);
    const reversed = H.recognizeGlyph(arcShape(29, 33, 0.82, 2*Math.PI - 0.82));
    assert.strictEqual(reversed.char, "c", `reversed c read as ${reversed.char}`);
  });
  check("local recognizer: drawn o glyph, start-right, oval, round", () => {
    const o = H.recognizeGlyph(drawGlyph("o", 50, 50, 100));
    assert.strictEqual(o.char, "o", `o read as ${o.char}`);
    assert.ok(o.confidence > 0.35, `o confidence ${o.confidence}`);
    const loop = (rx, ry, a0) => [stroke(Array.from({length: 25}, (_, i) => {
      const a = a0 + i/24*Math.PI*2; return [50 + Math.cos(a)*rx, 52 + Math.sin(a)*ry]; }))];
    const right = H.recognizeGlyph(loop(31, 33, 0));
    assert.strictEqual(right.char, "o", `start-right o read as ${right.char}`);
    const oval = H.recognizeGlyph(loop(28, 33, -Math.PI/2));
    assert.strictEqual(oval.char, "o", `oval o read as ${oval.char}`);
    const round = H.recognizeGlyph(loop(33, 33, -Math.PI/2));
    assert.strictEqual(round.char, "o", `round o read as ${round.char}`);
  });
  check("local recognizer: c/o in expressions cos(x), cot(x), co, oc, ac, os", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("c")).text, "c");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("o")).text, "o");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("cos")).text, "cos");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("cos(x)")).text, "cos(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("cot")).text, "cot");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("cot(x)")).text, "cot(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("co")).text, "co");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("oc")).text, "oc");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("c=1")).text, "c=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2c")).text, "2c");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ac")).text, "ac");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ec")).text, "ec");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("sc")).text, "sc");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("os")).text, "os");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ao")).text, "ao");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("eo")).text, "eo");
    const arabic = H.recognizeMathExpression(drawExpr("c=9"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "c=٩", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("cos(x)").reverse());
    assert.strictEqual(reversed.text, "cos(x)");
  });
  check("local recognizer: cos^2(x), c^2, subscript, fraction, absolute", () => {
    const cosSq = H.recognizeMathExpression([...drawExpr("cos"),
      ...drawGlyph("2", 315, 0, 48), ...drawGlyph("(", 380, 0, 90),
      ...drawGlyph("x", 485, 0, 90), ...drawGlyph(")", 590, 0, 90)]);
    assert.strictEqual(cosSq.text, "cos^2(x)", `got ${cosSq.text}`);
    const sq = H.recognizeMathExpression(
      [...drawGlyph("c", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "c^2", `got ${sq.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("c", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_c", `got ${sub.text}`);
    const fracNum = H.recognizeMathExpression(drawFraction("c", "2").strokes);
    assert.strictEqual(fracNum.text, "(c)/(2)", `got ${fracNum.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("o").strokes);
    assert.strictEqual(abs.text, "|o|", `got ${abs.text}`);
  });
  check("local recognizer: paren guards, wide paren not stolen by c", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(x)")).text, "(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("(x+1)")).text, "(x+1)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("f(x)")).text, "f(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("g(x)")).text, "g(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("sin(x)")).text, "sin(x)");
    /* قوس أعرض من القالب الأصلي (نسبة عرض/ارتفاع ~0.52) يبقى قوسًا */
    const wideParen = H.recognizeGlyph([stroke(Array.from({length: 25}, (_, i) => {
      const a = Math.PI*0.58 + i/24*Math.PI*0.84;
      return [66 + Math.cos(a)*33, 50 + Math.sin(a)*47]; }))]);
    assert.strictEqual(wideParen.char, "(", `wide paren read as ${wideParen.char}`);
    assert.strictEqual(H.recognizeMathExpression(drawExpr("<")).text, "<");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("س")).text, "س");
  });
  check("local recognizer: zero guards, o does not claim 0 in numbers", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("0")).text, "0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("10")).text, "10");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("100")).text, "100");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x=0")).text, "x=0");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("θ=30")).text, "θ=30");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("20+30")).text, "20+30");
    /* صفر يبدأ من اليمين يبقى صفرًا لا o */
    const zeroRight = H.recognizeGlyph([stroke(Array.from({length: 25}, (_, i) => {
      const a = i/24*Math.PI*2; return [50 + Math.cos(a)*30, 50 + Math.sin(a)*44]; }))]);
    assert.strictEqual(zeroRight.char, "0", `start-right 0 read as ${zeroRight.char}`);
    for (const e of ["a", "e", "i", "s", "n"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e);
    /* l مستقيمة داخل كلمة دالة تُصحَّح بالسياق: log وlim لا 1og/1im */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("log")).text, "log");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("lim")).text, "lim");
  });
  check("local recognizer: drawn l glyph loop, narrow loop, wide loop, foot", () => {
    const l = H.recognizeGlyph(drawGlyph("ℓ", 50, 50, 100));
    assert.strictEqual(l.char, "l", `loop l read as ${l.char}`);
    assert.ok(l.confidence > 0.35, `l confidence ${l.confidence}`);
    const foot = H.recognizeGlyph(drawGlyph("L", 50, 50, 100));
    assert.strictEqual(foot.char, "l", `foot l read as ${foot.char}`);
    const narrow = H.recognizeGlyph([stroke(
      [[44,92],[54,14],[58,18],[52,50],[48,86],[48,92],[58,91]])]);
    assert.strictEqual(narrow.char, "l", `narrow loop l read as ${narrow.char}`);
    const wide = H.recognizeGlyph([stroke(
      [[32,92],[52,22],[62,8],[70,22],[52,58],[38,88],[44,92],[64,90]])]);
    assert.strictEqual(wide.char, "l", `wide loop l read as ${wide.char}`);
    const smallFoot = H.recognizeGlyph([stroke([[49,10],[49,87],[55,92],[63,91]])]);
    assert.strictEqual(smallFoot.char, "l", `small foot l read as ${smallFoot.char}`);
  });
  check("local recognizer: l in expressions log(x), lim, ln(x), 2l, al, la", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓ")).text, "l");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("L")).text, "l");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓog")).text, "log");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓog(x)")).text, "log(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓim")).text, "lim");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓn(x)")).text, "ln(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓ=1")).text, "l=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2ℓ")).text, "2l");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("aℓ")).text, "al");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ℓa")).text, "la");
    const arabic = H.recognizeMathExpression(drawExpr("ℓ=9"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "l=٩", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("ℓog(x)").reverse());
    assert.strictEqual(reversed.text, "log(x)");
  });
  check("local recognizer: straight l corrected by function-word context", () => {
    /* l مستقيمة تُقرأ 1 منفردة، والسياق وحده يصححها داخل log/lim/ln( */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("l")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("log(x)")).text, "log(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("lim")).text, "lim");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ln(x)")).text, "ln(x)");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("2log(x)")).text, "2log(x)");
    /* 1n بلا قوس تبقى 1·n، و1o/1i/1x لا تُصحَّح */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1n")).text, "1n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("ln")).text, "1n");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1o")).text, "1o");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1i")).text, "1i");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1x")).text, "1x");
  });
  check("local recognizer: l^2, log_2(x), subscript, fraction, absolute", () => {
    const sq = H.recognizeMathExpression(
      [...drawGlyph("ℓ", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sq.text, "l^2", `got ${sq.text}`);
    const logSub = H.recognizeMathExpression([...drawExpr("ℓog"),
      ...drawGlyph("2", 300, 48, 48), ...drawGlyph("(", 365, 0, 90),
      ...drawGlyph("x", 470, 0, 90), ...drawGlyph(")", 575, 0, 90)]);
    assert.strictEqual(logSub.text, "log_2(x)", `got ${logSub.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("ℓ", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_l", `got ${sub.text}`);
    const fracNum = H.recognizeMathExpression(drawFraction("ℓ", "2").strokes);
    assert.strictEqual(fracNum.text, "(l)/(2)", `got ${fracNum.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("ℓ").strokes);
    assert.strictEqual(abs.text, "|l|", `got ${abs.text}`);
  });
  check("local recognizer: 1 and bar guards, l does not claim 1 or |x|", () => {
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1")).text, "1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("11")).text, "11");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("1=1")).text, "1=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x=1")).text, "x=1");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("21")).text, "21");
    /* 1 بقاعدة أفقية (بضربة أو ضربتين) تبقى 1 لا l بقدم */
    const baseOne = H.recognizeGlyph([stroke(
      [[32,26],[54,6],[54,94],[34,94],[74,94]])]);
    assert.strictEqual(baseOne.char, "1", `base 1 read as ${baseOne.char}`);
    const baseOne2 = H.recognizeGlyph([stroke([[32,26],[54,6],[54,94]]),
      stroke([[34,94],[74,94]])]);
    assert.strictEqual(baseOne2.char, "1", `2-stroke base 1 read as ${baseOne2.char}`);
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    for (const e of ["i", "t", "b", "k", "d", "r", "y=mx+b", "(x+1)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e);
  });
  /* --- حرف p: ساق تنزل تحت الأساس وبطن عند x-height --- */
  check("local recognizer: letter p alone and variants", () => {
    const r = H.recognizeGlyph(drawGlyph("p", 100, 0, 90));
    assert.strictEqual(r.char, "p", `p read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `p confidence ${r.confidence}`);
    assert.strictEqual(H.recognizeGlyph(drawGlyph("P", 100, 0, 90)).char, "p");
    const rev = drawGlyph("p").reverse().map(s => ({ points: [...s.points].reverse() }));
    assert.strictEqual(H.recognizeGlyph(rev).char, "p");
  });
  check("local recognizer: p in expressions p(x), 2p, pp, pb", () => {
    for (const e of ["p=1", "2p", "p(x)", "pp", "9p", "p9", "bp", "pb"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const sup = H.recognizeMathExpression(
      [...drawGlyph("p", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sup.text, "p^2", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("p", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_p", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("p", "2").strokes);
    assert.strictEqual(frac.text, "(p)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("p").strokes);
    assert.strictEqual(abs.text, "|p|", `got ${abs.text}`);
  });
  check("local recognizer: 9/b/a/g guards, p does not claim them", () => {
    for (const e of ["9", "99", "9=9", "x=9", "b", "a", "g", "d", "6", "n"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("o").strokes).text, "|o|");
  });
  /* --- حرف q: بطن عند x-height وساق يمنى تنزل تحت الأساس مستقيمة --- */
  check("local recognizer: letter q alone and variants", () => {
    const r = H.recognizeGlyph(drawGlyph("q", 100, 0, 90));
    assert.strictEqual(r.char, "q", `q read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `q confidence ${r.confidence}`);
    const rev = drawGlyph("q").reverse().map(s => ({ points: [...s.points].reverse() }));
    assert.strictEqual(H.recognizeGlyph(rev).char, "q");
    const oneStroke = [stroke([[71,34],[54,29],[33,38],[27,58],[37,78],[57,82],[71,68],[71,118]])];
    assert.strictEqual(H.recognizeGlyph(oneStroke).char, "q");
    const stemFirst = [stroke([[71,118],[71,34],[66,56],[50,80],[31,76],[26,56],[36,37],[56,30],[71,40]])];
    assert.strictEqual(H.recognizeGlyph(stemFirst).char, "q");
    const hook = [stroke(Array.from({length: 25}, (_, i) => {
        const t = -Math.PI/2 + i/24*Math.PI*2;
        return [47 + Math.cos(t)*24, 56 + Math.sin(t)*26]; })),
      stroke([[71,30],[71,108],[77,119],[86,115]])];
    assert.strictEqual(H.recognizeGlyph(hook).char, "q");
    const openBowl = [stroke([[70,36],[44,30],[27,46],[30,70],[50,82],[70,76]]),
      stroke([[70,32],[70,116]])];
    assert.strictEqual(H.recognizeGlyph(openBowl).char, "q");
  });
  check("local recognizer: q in expressions q(x), 2q, qq, pq", () => {
    for (const e of ["q=1", "2q", "q(x)", "qq", "9q", "q9", "pq", "qp", "gq", "qg"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const sup = H.recognizeMathExpression(
      [...drawGlyph("q", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sup.text, "q^2", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("q", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_q", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("q", "2").strokes);
    assert.strictEqual(frac.text, "(q)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("q").strokes);
    assert.strictEqual(abs.text, "|q|", `got ${abs.text}`);
  });
  check("local recognizer: g/9/n/6 guards, q does not claim them", () => {
    for (const e of ["g", "gg", "9", "99", "9=9", "n", "nn", "6", "66",
        "a", "d", "b", "p", "pp"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("g").strokes).text, "|g|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("o").strokes).text, "|o|");
  });
  /* --- حرف h: ساق صاعدة فوق قوس x-height وساق يمنى للأساس --- */
  check("local recognizer: letter h alone and variants", () => {
    const r = H.recognizeGlyph(drawGlyph("h", 100, 0, 90));
    assert.strictEqual(r.char, "h", `h read as ${r.char}`);
    assert.ok(r.confidence > 0.35, `h confidence ${r.confidence}`);
    const rev = drawGlyph("h").reverse().map(s => ({ points: [...s.points].reverse() }));
    assert.strictEqual(H.recognizeGlyph(rev).char, "h");
    const oneStroke = [stroke([[30,92],[30,8],[30,56],[44,42],[62,44],[72,58],[72,92]])];
    assert.strictEqual(H.recognizeGlyph(oneStroke).char, "h");
    const tallArch = [stroke([[30,8],[30,92]]),
      stroke([[30,50],[44,34],[62,36],[72,52],[72,92]])];
    assert.strictEqual(H.recognizeGlyph(tallArch).char, "h");
    const pointed = [stroke([[30,8],[30,92]]),
      stroke([[30,60],[52,40],[72,58],[72,92]])];
    assert.strictEqual(H.recognizeGlyph(pointed).char, "h");
    const loopStem = [stroke([[30,92],[37,32],[45,12],[37,9],[30,36],[30,58],
      [43,43],[61,44],[72,58],[72,92]])];
    assert.strictEqual(H.recognizeGlyph(loopStem).char, "h");
  });
  check("local recognizer: h in expressions h(x), 2h, hh, bh", () => {
    for (const e of ["h=1", "2h", "h(x)", "hh", "bh", "hb", "nh", "hn", "kh", "mh"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const sup = H.recognizeMathExpression(
      [...drawGlyph("h", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sup.text, "h^2", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("h", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_h", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("h", "2").strokes);
    assert.strictEqual(frac.text, "(h)/(2)", `got ${frac.text}`);
    const abs = H.recognizeMathExpression(drawAbsolute("h").strokes);
    assert.strictEqual(abs.text, "|h|", `got ${abs.text}`);
  });
  check("local recognizer: b/n/m/k guards, h does not claim them", () => {
    for (const e of ["b", "bb", "n", "nn", "m", "mm", "k", "r", "f", "t"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("b").strokes).text, "|b|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("n").strokes).text, "|n|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("o").strokes).text, "|o|");
  });
  /* --- حروف u/v/w: آخر حروف الأبجدية (تعويض u وسرعة v وعرض w) --- */
  check("local recognizer: letters u/v/w alone and variants", () => {
    for (const ch of ["u", "v", "w"]) {
      const r = H.recognizeGlyph(drawGlyph(ch, 100, 0, 90));
      assert.strictEqual(r.char, ch, `${ch} read as ${r.char}`);
      assert.ok(r.confidence > 0.35, `${ch} confidence ${r.confidence}`);
      const rev = drawGlyph(ch).reverse()
        .map(s => ({ points: [...s.points].reverse() }));
      assert.strictEqual(H.recognizeGlyph(rev).char, ch);
    }
    const uTwo = [stroke([[28,14],[28,60],[38,84],[55,90],[69,74]]),
      stroke([[71,14],[71,88],[79,84]])];
    assert.strictEqual(H.recognizeGlyph(uTwo).char, "u");
    const uPointed = [stroke([[28,14],[30,58],[48,90],[68,58],[70,14]])];
    assert.strictEqual(H.recognizeGlyph(uPointed).char, "u");
    const vCurved = [stroke([[24,14],[34,52],[48,88],[62,54],[76,14]])];
    assert.strictEqual(H.recognizeGlyph(vCurved).char, "v");
    const vTall = [stroke([[26,20],[50,90],[78,10]])];
    assert.strictEqual(H.recognizeGlyph(vTall).char, "v");
    const wRounded = [stroke([[14,14],[22,60],[32,88],[44,76],[50,40],
      [58,76],[70,88],[80,58],[86,14]])];
    assert.strictEqual(H.recognizeGlyph(wRounded).char, "w");
    const wCross = [stroke([[14,14],[32,90],[54,24]]),
      stroke([[46,24],[68,90],[86,14]])];
    assert.strictEqual(H.recognizeGlyph(wCross).char, "w");
  });
  check("local recognizer: u/v/w in expressions v=5, u+v, uv, ww", () => {
    for (const e of ["v=5", "u+v", "w=2", "uv", "vw", "uw", "uu", "vv",
        "ww", "nu", "un", "2v", "u(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const sup = H.recognizeMathExpression(
      [...drawGlyph("v", 0, 0, 90), ...drawGlyph("2", 98, 0, 48)]);
    assert.strictEqual(sup.text, "v^2", `got ${sup.text}`);
    const sub = H.recognizeMathExpression(
      [...drawGlyph("x", 0, 0, 90), ...drawGlyph("u", 95, 48, 48)]);
    assert.strictEqual(sub.text, "x_u", `got ${sub.text}`);
    const frac = H.recognizeMathExpression(drawFraction("u", "2").strokes);
    assert.strictEqual(frac.text, "(u)/(2)", `got ${frac.text}`);
    for (const ch of ["u", "v", "w"]) {
      const abs = H.recognizeMathExpression(drawAbsolute(ch).strokes);
      assert.strictEqual(abs.text, `|${ch}|`, `got ${abs.text}`);
    }
  });
  check("local recognizer: n/m/y/</>/c/o guards, u/v/w do not claim them", () => {
    for (const e of ["n", "nn", "m", "mm", "mn", "nm", "y", "yy", "<",
        ">", "c", "o", "a", "x", "0"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("n").strokes).text, "|n|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("x").strokes).text, "|x|");
    assert.strictEqual(H.recognizeMathExpression(drawAbsolute("o").strokes).text, "|o|");
  });
  check("local recognizer: function words sin/cos/tan/log/ln/lim in context", () => {
    for (const e of ["sin(x)", "cos(2x)", "tan(x)", "cot(x)", "log(10)",
        "ln(x)", "lim", "asin(x)", "acos(x)", "atan(x)", "sqrt(x)",
        "exp(x)", "abs(x)", "2sin(x)", "y=sin(x)", "sin(x)+cos(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
  });
  check("local recognizer: near-miss function words corrected before ( only", () => {
    /* قراءات ملتبسة شائعة داخل كلمة دالة متلاصقة متبوعة بقوس تُصحَّح:
       s←5 وi←l وn←m وo←0 وt←+ وa/g/q←9 وl←1 وx←× وb←6 وc←( */
    const cases = [["5in(x)", "sin(x)"], ["sln(x)", "sin(x)"],
      ["sim(x)", "sin(x)"], ["c0s(x)", "cos(x)"], ["co5(x)", "cos(x)"],
      ["+an(x)", "tan(x)"], ["t9n(x)", "tan(x)"], ["co+(x)", "cot(x)"],
      ["lo9(x)", "log(x)"], ["l0g(x)", "log(x)"], ["lin(x)", "lim(x)"],
      ["e×p(x)", "exp(x)"], ["(os(x)", "cos(x)"], ["s9rt(x)", "sqrt(x)"],
      ["a5in(x)", "asin(x)"], ["a6s(x)", "abs(x)"], ["sqr+(x)", "sqrt(x)"]];
    for (const [drawn, want] of cases)
      assert.strictEqual(H.recognizeMathExpression(drawExpr(drawn)).text, want,
        `${drawn} got ${H.recognizeMathExpression(drawExpr(drawn)).text}`);
    const arabic = H.recognizeMathExpression(drawExpr("5in(x)"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "sin(x)", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("5in(x)").reverse());
    assert.strictEqual(reversed.text, "sin(x)");
  });
  check("local recognizer: function-word logic does not claim products/guards", () => {
    for (const e of ["s×i×n", "si", "in", "co", "5in", "c0s", "sim",
        "con(x)", "in(x)", "max(x)", "min(x)", "51m(x)", "109(x)",
        "a(x)", "f(x)", "n(x)", "5(x)", "sinx", "cos2", "s=5", "i=1"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    /* بلا قوس لا تصحيح: lo9 وlin تبقيان بقراءتهما الحرفية */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("lo9")).text, "1o9");
    assert.strictEqual(H.recognizeMathExpression(drawExpr("lin")).text, "1in");
    /* حروف متباعدة بمسافات واسعة ليست كلمة دالة متلاصقة */
    const spaced = H.recognizeMathExpression(drawExpr("5in(x)", 90, 175));
    assert.strictEqual(spaced.text, "5in(x)", `got ${spaced.text}`);
  });
  check("local recognizer: sec/csc/sinh/cosh/tanh/cbrt words + near-miss", () => {
    for (const e of ["sec(x)", "csc(x)", "sinh(x)", "cosh(x)", "tanh(x)",
        "cbrt(x)", "sec(30)", "cbrt(27)", "2sinh(x)", "y=cosh(x)",
        "sinh(x)+cosh(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    /* نفس بدائل الالتباس الموثقة: s←5 وi←l وn←m وo←0 وt←+ وa←9 وb←6 وc←( */
    const cases = [["5ec(x)", "sec(x)"], ["se((x)", "sec(x)"],
      ["c5c(x)", "csc(x)"], ["(sc(x)", "csc(x)"],
      ["5inh(x)", "sinh(x)"], ["slnh(x)", "sinh(x)"], ["simh(x)", "sinh(x)"],
      ["c0sh(x)", "cosh(x)"], ["co5h(x)", "cosh(x)"], ["(osh(x)", "cosh(x)"],
      ["+anh(x)", "tanh(x)"], ["t9nh(x)", "tanh(x)"], ["tamh(x)", "tanh(x)"],
      ["c6rt(x)", "cbrt(x)"], ["cbr+(x)", "cbrt(x)"], ["(brt(x)", "cbrt(x)"]];
    for (const [drawn, want] of cases)
      assert.strictEqual(H.recognizeMathExpression(drawExpr(drawn)).text, want,
        `${drawn} got ${H.recognizeMathExpression(drawExpr(drawn)).text}`);
    const arabic = H.recognizeMathExpression(drawExpr("5ec(x)"),
      { arabicIndic: true });
    assert.strictEqual(arabic.text, "sec(x)", `got ${arabic.text}`);
    const reversed = H.recognizeMathExpression(drawExpr("c6rt(x)").reverse());
    assert.strictEqual(reversed.text, "cbrt(x)");
  });
  check("local recognizer: extended function words keep guards", () => {
    /* بلا قوس لا تصحيح */
    for (const e of ["sec", "csc", "sinh", "cosh", "tanh", "cbrt",
        "5ec", "c6rt", "secx", "sinhx"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const spaced = H.recognizeMathExpression(drawExpr("5inh(x)", 90, 175));
    assert.strictEqual(spaced.text, "5inh(x)", `got ${spaced.text}`);
    const spaced2 = H.recognizeMathExpression(drawExpr("c6rt(x)", 90, 175));
    assert.strictEqual(spaced2.text, "c6rt(x)", `got ${spaced2.text}`);
  });
  check("local recognizer: asinh/acosh/atanh words + near-miss", () => {
    for (const e of ["asinh(x)", "acosh(x)", "atanh(x)", "asinh(1)",
        "2asinh(x)", "y=atanh(x)", "asinh(x)+acosh(x)", "asin(x)", "atan(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    /* الأطول أولًا: 9sinh ليست 9×sinh بل asinh بقراءة a←9،
       وبقية البدائل الموثقة نفسها؛ حرفان صحيحان على الأقل للخماسية */
    const cases = [["9sinh(x)", "asinh(x)"], ["9cosh(x)", "acosh(x)"],
      ["9tanh(x)", "atanh(x)"], ["95inh(x)", "asinh(x)"],
      ["a5inh(x)", "asinh(x)"], ["asimh(x)", "asinh(x)"],
      ["a(osh(x)", "acosh(x)"], ["ac0sh(x)", "acosh(x)"],
      ["aco5h(x)", "acosh(x)"], ["a+anh(x)", "atanh(x)"],
      ["at9nh(x)", "atanh(x)"], ["atamh(x)", "atanh(x)"]];
    for (const [drawn, want] of cases)
      assert.strictEqual(H.recognizeMathExpression(drawExpr(drawn)).text, want,
        `${drawn} got ${H.recognizeMathExpression(drawExpr(drawn)).text}`);
    const reversed = H.recognizeMathExpression(drawExpr("9sinh(x)").reverse());
    assert.strictEqual(reversed.text, "asinh(x)");
  });
  check("local recognizer: inverse hyperbolic words keep guards", () => {
    for (const e of ["asinh", "acosh", "atanh", "asinhx", "9sinh"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const spaced = H.recognizeMathExpression(drawExpr("9sinh(x)", 90, 175));
    assert.strictEqual(spaced.text, "9sinh(x)", `got ${spaced.text}`);
  });
  check("local recognizer: sech/csch/coth words + near-miss, guards", () => {
    /* مقلوبات زائدية تكمل تناظر cot/sec/csc؛ الأطول أولًا فلا يبتلع
       sec داخل sech ولا csc داخل csch ولا cot داخل coth */
    for (const e of ["sech(x)", "csch(x)", "coth(x)", "sech(0)",
        "2sech(x)", "y=coth(x)", "sech(x)+csch(x)",
        "sec(x)", "csc(x)", "cot(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const cases = [["5ech(x)", "sech(x)"], ["se(h(x)", "sech(x)"],
      ["(sch(x)", "csch(x)"], ["c5ch(x)", "csch(x)"], ["cs(h(x)", "csch(x)"],
      ["c0th(x)", "coth(x)"], ["co+h(x)", "coth(x)"], ["(oth(x)", "coth(x)"]];
    for (const [drawn, want] of cases)
      assert.strictEqual(H.recognizeMathExpression(drawExpr(drawn)).text, want,
        `${drawn} got ${H.recognizeMathExpression(drawExpr(drawn)).text}`);
    const reversed = H.recognizeMathExpression(drawExpr("5ech(x)").reverse());
    assert.strictEqual(reversed.text, "sech(x)");
    /* حرّاس: بلا قوس أو بمسافات واسعة تبقى حرفية */
    for (const e of ["sech", "csch", "coth", "sechx", "cothx"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const spaced = H.recognizeMathExpression(drawExpr("5ech(x)", 90, 175));
    assert.strictEqual(spaced.text, "5ech(x)", `got ${spaced.text}`);
  });
  check("local recognizer: asech/acsch/acoth words + near-miss, guards", () => {
    /* مقلوبات زائدية عكسية تكمل تناظر asinh/acosh/atanh مع sech/csch/coth؛
       الأطول أولًا فلا يبتلع sech داخل asech ولا csch داخل acsch
       ولا coth داخل acoth ولا asinh/acosh/atanh المجاورة */
    for (const e of ["asech(x)", "acsch(x)", "acoth(x)", "asech(1)",
        "2acoth(x)", "y=asech(x)", "asech(x)+acsch(x)",
        "sech(x)", "csch(x)", "coth(x)",
        "asinh(x)", "acosh(x)", "atanh(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const cases = [["a5ech(x)", "asech(x)"], ["ase(h(x)", "asech(x)"],
      ["9sech(x)", "asech(x)"], ["a(sch(x)", "acsch(x)"],
      ["ac5ch(x)", "acsch(x)"], ["acs(h(x)", "acsch(x)"],
      ["ac0th(x)", "acoth(x)"], ["aco+h(x)", "acoth(x)"],
      ["a(oth(x)", "acoth(x)"]];
    for (const [drawn, want] of cases)
      assert.strictEqual(H.recognizeMathExpression(drawExpr(drawn)).text, want,
        `${drawn} got ${H.recognizeMathExpression(drawExpr(drawn)).text}`);
    const reversed = H.recognizeMathExpression(drawExpr("a5ech(x)").reverse());
    assert.strictEqual(reversed.text, "asech(x)");
    /* حرّاس: بلا قوس أو بمسافات واسعة تبقى حرفية */
    for (const e of ["asech", "acsch", "acoth", "asechx", "acothx"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    const spaced = H.recognizeMathExpression(drawExpr("a5ech(x)", 90, 175));
    assert.strictEqual(spaced.text, "a5ech(x)", `got ${spaced.text}`);
  });
  check("local recognizer: lim subscript with arrow, guards", () => {
    /* lim بدليل سفلي: سهم → قالب جديد، والدليل يُقوَّس عند وجود السهم؛
       تصحيح كلمة lim الملتبسة مشروط بسهم داخل الدليل أو قوس بعده */
    const limSub = (head, sub, tail) => {
      const out = [], step = 105;
      [...head].forEach((ch, i) => out.push(...drawGlyph(ch, i * step, 0, 90)));
      const subOx = head.length * step - 32;
      sub.forEach((k, i) => out.push(...drawGlyph(k, subOx + i * 56, 48, 48)));
      const tailOx = subOx + sub.length * 56 + 9;
      [...tail].forEach((ch, i) => out.push(...drawGlyph(ch, tailOx + i * step, 0, 90)));
      return out;
    };
    const read = (head, sub, tail) =>
      H.recognizeMathExpression(limSub(head, sub, tail)).text;
    assert.strictEqual(read("lim", ["x", "→", "0"], "f(x)"), "lim_(x→0)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "2"], "(x+1)"), "lim_(x→2)(x+1)");
    assert.strictEqual(read("lim", ["t", "→", "0"], "f(t)"), "lim_(t→0)f(t)");
    assert.strictEqual(read("lim", ["x", "→b", "0"], "f(x)"), "lim_(x→0)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "-", "1"], "f(x)"), "lim_(x→-1)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "0"], ""), "lim_(x→0)");
    /* قراءات ملتبسة داخل lim تُصحَّح بوجود السهم فقط */
    assert.strictEqual(read("lin", ["x", "→", "0"], "f(x)"), "lim_(x→0)f(x)");
    assert.strictEqual(read("l1m", ["x", "→", "0"], "f(x)"), "lim_(x→0)f(x)");
    /* سهم مستقل بين متغيرين، وحرّاس > و- و≥ لا تتحول لسهم */
    assert.strictEqual(H.recognizeMathExpression(drawExpr("x→0")).text, "x→0");
    for (const e of ["x>0", "x-0", "x≥0", "lim", "lim(x)"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    /* بلا سهم ولا قوس: lin بدليل رقمي لا تُصحَّح، وlim_2 حرفية */
    assert.ok(!read("lin", ["2"], "f(x)").startsWith("lim"),
      `lin_2 got ${read("lin", ["2"], "f(x)")}`);
    assert.strictEqual(read("lim", ["2"], "f(x)"), "lim_2f(x)");
  });
  check("local recognizer: infinity in lim subscript, guards", () => {
    /* ∞ حلقتان أفقيتان بضربة واحدة تعبر المركز؛ تكمل دليل الحد
       lim_(x→∞) وسالبها، ومستقلة بعد سهم أو قبل عملية */
    const limSub = (head, sub, tail) => {
      const out = [], step = 105;
      [...head].forEach((ch, i) => out.push(...drawGlyph(ch, i * step, 0, 90)));
      const subOx = head.length * step - 32;
      sub.forEach((k, i) => out.push(...drawGlyph(k, subOx + i * 56, 48, 48)));
      const tailOx = subOx + sub.length * 56 + 9;
      [...tail].forEach((ch, i) => out.push(...drawGlyph(ch, tailOx + i * step, 0, 90)));
      return out;
    };
    const read = (head, sub, tail) =>
      H.recognizeMathExpression(limSub(head, sub, tail)).text;
    assert.strictEqual(read("lim", ["x", "→", "∞"], "f(x)"), "lim_(x→∞)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "-", "∞"], "f(x)"), "lim_(x→-∞)f(x)");
    assert.strictEqual(read("lim", ["n", "→", "∞"], "f(n)"), "lim_(n→∞)f(n)");
    assert.strictEqual(read("lim", ["x", "→", "∞b"], "f(x)"), "lim_(x→∞)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "∞"], ""), "lim_(x→∞)");
    assert.strictEqual(read("lin", ["x", "→", "∞"], "f(x)"), "lim_(x→∞)f(x)");
    for (const e of ["∞", "x→∞", "∞+1"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    /* حرّاس: 8 العمودية ودائرتا oo وx لا تصير ∞، ودليلا 0 و-1 يبقيان */
    for (const e of ["8", "88", "oo", "o", "x", "x→0"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(read("lim", ["x", "→", "0"], "f(x)"), "lim_(x→0)f(x)");
    assert.strictEqual(read("lim", ["x", "→", "-", "1"], "f(x)"), "lim_(x→-1)f(x)");
  });
  check("local recognizer: infinity as superscript and exponent base, guards", () => {
    /* ∞ أس مرتفع بعد أساس عادي (x^∞ وe^-∞) وأساس قصير لأسّها
       (∞^2 و∞^-1 و∞^∞)؛ الرمز الكامل بعدها على خط الأساس لا يُبتلع */
    const sup = (base, supKeys, tail = []) => {
      const out = [], step = 105;
      [...base].forEach((ch, i) => out.push(...drawGlyph(ch, i * step, 0, 90)));
      let ox = base.length * step - 7;
      supKeys.forEach(k => { out.push(...drawGlyph(k, ox, 0, 48)); ox += 56; });
      [...tail].forEach(ch => { out.push(...drawGlyph(ch, ox + 9, 0, 90)); ox += step; });
      return out;
    };
    const read = (base, supKeys, tail) =>
      H.recognizeMathExpression(sup(base, supKeys, tail)).text;
    assert.strictEqual(read("x", ["∞"]), "x^∞");
    assert.strictEqual(read("e", ["∞"]), "e^∞");
    assert.strictEqual(read("x", ["-", "∞"]), "x^-∞");
    assert.strictEqual(read("e", ["-", "∞"]), "e^-∞");
    assert.strictEqual(read("∞", ["2"]), "∞^2");
    assert.strictEqual(read("∞", ["x"]), "∞^x");
    assert.strictEqual(read("∞", ["-", "1"]), "∞^-1");
    assert.strictEqual(read("∞", ["∞"]), "∞^∞");
    assert.strictEqual(read("∞", ["-", "∞"]), "∞^-∞");
    assert.strictEqual(read("x", ["∞"], "+1"), "x^∞+1");
    assert.strictEqual(read("x", ["∞b"]), "x^∞");
    /* حرّاس: ∞2 و∞x الكاملان وسالب العملية وأسس عادية و∞ المستقلة */
    for (const e of ["∞2", "∞x", "∞-1", "x-2", "e-2", "∞", "∞+1", "8", "oo"])
      assert.strictEqual(H.recognizeMathExpression(drawExpr(e)).text, e,
        `${e} got ${H.recognizeMathExpression(drawExpr(e)).text}`);
    assert.strictEqual(read("x", ["2"]), "x^2");
    assert.strictEqual(read("x", ["n"]), "x^n");
    assert.strictEqual(read("x", ["-", "2"]), "x^-2");
    assert.strictEqual(read("x", ["8"]), "x^8");
  });
  await checkAsync("arabic word: isolated letters RTL + dictionary, math guards", async () => {
    /* حروف عربية منفصلة بأشكالها المعزولة، أول حرف أقصى اليمين */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const JEEM = [[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]];
    const HEH = [arcT(50,52,26,30), [[42,44],[58,44],[56,62],[44,62]]];
    const AR = {
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ث": [BOWL, [[50,12],[54,16]], [[36,28],[40,32]], [[64,28],[68,32]]],
      "ج": [JEEM, [[46,64],[51,68]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ذ": [[[72,24],[42,34],[28,62],[36,84],[86,84]], [[50,10],[55,14]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ة": [...HEH, [[38,10],[42,14]], [[62,10],[66,14]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 105;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * 0.9, y * 0.9])));
      });
      return out;
    };
    for (const w of ["مجموع", "حاصل", "زاوية", "مثلث", "جذر", "حل"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} got ${H.recognizeArabicWord(drawWord(w)).text}`);
    const r = await H.recognizeHandwriting(drawWord("مجموع"), { recognizer: null });
    assert.strictEqual(r.text, "مجموع"); assert.strictEqual(r.engine, "local-arabic-letters");
    assert.strictEqual(r.isMock, false);
    /* حرّاس: تعبيرات رياضية لا تسرقها قراءة الكلمة العربية */
    for (const e of ["3+5=8", "sin(x)", "y=mx+b", "f(x)"]) {
      const g = await H.recognizeHandwriting(drawExpr(e), { recognizer: null });
      assert.strictEqual(g.text, e, `${e} got ${g.text}`);
      assert.strictEqual(g.engine, "local-template");
    }
  });
  await checkAsync("arabic hamza letters: أ إ آ ؤ ئ ى in math words", async () => {
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const AR = {
      "ا": [[[56,6],[52,50],[50,92]]],
      "أ": [[[54,30],[52,62],[50,94]], [[36,20],[50,8],[64,14],[52,26],[68,26]]],
      "إ": [[[54,6],[52,38],[50,68]], [[36,84],[50,72],[64,78],[52,90],[68,90]]],
      "آ": [[[54,32],[52,62],[50,94]], [[30,18],[44,8],[58,18],[72,8]]],
      "ؤ": [arcT(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]],
            [[46,22],[58,10],[72,16],[60,28],[76,28]]],
      "ئ": [BOWL, [[36,30],[50,18],[64,24],[52,36],[68,36]]],
      "ى": [[[62,8],[58,52],[46,82],[24,94],[14,80]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ث": [BOWL, [[50,12],[54,16]], [[36,28],[40,32]], [[64,28],[68,32]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ق": [arcT(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,10],[44,14]], [[66,10],[70,14]]],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ش": [[[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],[15,44],
             [18,73],[41,92],[71,89],[87,67]],
            [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "س": [[[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],[15,44],
             [18,73],[41,92],[71,89],[87,67]]],
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ة": [[...arcT(50,52,26,30)], [[42,44],[58,44],[56,62],[44,62]],
            [[38,10],[42,14]], [[62,10],[66,14]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "ن": [[[86,34],[82,68],[58,90],[28,86],[16,54]], [[48,48],[53,52]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 105;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * 0.9, y * 0.9])));
      });
      return out;
    };
    for (const w of ["إحداثي", "أقصى", "مؤشر", "رئيسي", "آحاد", "أدنى", "مئوية"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} got ${H.recognizeArabicWord(drawWord(w)).text}`);
    /* حرّاس: ا/و/ي/ل بلا همزة لا تُقرأ همزات */
    for (const w of ["حاصل", "اول", "يوم"])
      if (AR[[...w][0]] && [...w].every(c => AR[c]))
        assert.notStrictEqual(H.recognizeArabicWord(drawWord(w)).rawText.includes("أ"), true);
  });
  await checkAsync("arabic standalone hamza ء in math words", async () => {
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "ء": [[[30,26],[48,10],[68,18],[54,34],[72,34],[56,52],[38,66]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "إ": [[[54,6],[52,38],[50,68]], [[36,84],[50,72],[64,78],[52,90],[68,90]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "ا": [[[56,6],[52,50],[50,92]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ض": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]],
            [[52,12],[57,16]]],
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "س": [SEEN],
    };
    const drawWord = word => {
      const chars = [...word], out = [];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 105;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * 0.9, y * 0.9])));
      });
      return out;
    };
    for (const w of ["شيء", "إحصاء", "جزء", "ابتداء", "ضوء", "عبء"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} got ${H.recognizeArabicWord(drawWord(w)).text}`);
    /* حرّاس: ع/ح/م بلا همزة منفردة لا تُقرأ خامتها ء */
    for (const w of ["مجموع", "عكس"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText.includes("ء"), false,
        `${w} raw ${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic small standalone hamza ء at small writing size", async () => {
    /* ء تُرسم فعليًا صغيرة (~45% من الحرف) وقاعدتها على السطر؛ عند حجم
       كتابة صغير (54) كانت عتبة الحجم المطلقة تقرأها ؟ فتضيع الكلمة */
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "ء": [[[30,26],[48,10],[68,18],[54,34],[72,34],[56,52],[38,66]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "ض": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]],
            [[52,12],[57,16]]],
      "و": [[...Array.from({ length: 21 }, (_, i) => {
              const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
              return [62 + Math.cos(a) * 15, 32 + Math.sin(a) * 13]; })],
            [[64,44],[78,68],[52,90],[22,80]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "م": [[...Array.from({ length: 21 }, (_, i) => {
              const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
              return [58 + Math.cos(a) * 16, 30 + Math.sin(a) * 14]; })],
            [[52,42],[48,82],[34,94],[18,86]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "س": [SEEN],
    };
    const drawSmallHamzaWord = word => {
      const chars = [...word], out = [], size = 54, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        if (ch === "ء") {
          const hs = size * 0.45;
          for (const pts of AR[ch]) out.push(stroke(pts.map(([x, y]) =>
            [ox + size * 0.275 + x / 100 * hs, size * 0.92 - hs + y / 100 * hs])));
        } else for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const w of ["شيء", "جزء", "ضوء", "عبء"])
      assert.strictEqual(H.recognizeArabicWord(drawSmallHamzaWord(w)).text, w,
        `${w} got ${H.recognizeArabicWord(drawSmallHamzaWord(w)).text}`);
    /* حرّاس: ع/ح بلا ء صغيرة لا تظهر ء في الخام */
    for (const w of ["عكس", "مجموع"])
      if ([...w].every(c => AR[c]))
        assert.strictEqual(H.recognizeArabicWord(drawSmallHamzaWord(w)).rawText.includes("ء"), false);
  });
  await checkAsync("arabic deep-tail standalone hamza ء vs م/ع/ح", async () => {
    /* ء بذيل عميق نازل قطريًا من خطافها كانت تُقرأ م (رأس م وذيلها
       الوسطي يشبهانها بعد تطبيع الحجم)، منفردة وصغيرة داخل كلمة */
    const arc = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const DEEP = [[33,23],[51,12],[65,15],[51,31],[69,31],[49,55],[31,77]];
    const AR = {
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "م": [arc(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "س": [SEEN], "ا": [[[56,6],[52,50],[50,92]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
    };
    const size = 90;
    for (const sc of [0.4, 0.5, 0.65])
      assert.strictEqual(H.recognizeArabicWord([stroke(DEEP.map(([x, y]) =>
        [size * (0.5 - sc / 2) + x / 100 * size * sc,
         size * 0.92 - size * sc + y / 100 * size * sc]))]).text, "ء",
        `deep ء at ${sc}`);
    const drawDeepWord = (word, sc) => {
      const step = size * 1.167, out = [];
      [...word].forEach((ch, i) => {
        const ox = ([...word].length - 1 - i) * step;
        if (ch === "ء") out.push(stroke(DEEP.map(([x, y]) =>
          [ox + size * (0.5 - sc / 2) + x / 100 * size * sc,
           size * 0.92 - size * sc + y / 100 * size * sc])));
        else for (const pts of AR[ch]) out.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const w of ["شيء", "ملء", "مساء", "جزء"])
      for (const sc of [0.45, 0.55])
        assert.strictEqual(H.recognizeArabicWord(drawDeepWord(w, sc)).text, w,
          `${w} deep at ${sc} got ${H.recognizeArabicWord(drawDeepWord(w, sc)).text}`);
    /* حرّاس: م/ع/ح كاملة الارتفاع لا تُسرق لء، وكلمة بلا ء خامتها بلا ء */
    for (const ch of ["م", "ع", "ح"])
      assert.strictEqual(H.recognizeArabicWord(AR[ch].map(pts =>
        stroke(pts.map(([x, y]) => [x * 0.9, y * 0.9])))).text, ch, `guard ${ch}`);
    assert.strictEqual(H.recognizeArabicWord(drawDeepWord("مساء", 0.45))
      .rawText.includes("م"), true);
  });
  await checkAsync("arabic confident raw word not stolen by dictionary neighbour", async () => {
    /* رسم/فرع/ملح/ربع خامتها صحيحة بثقة عالية، لكن التصحيح القاموسي
       كان يسرقها لجار بمسافة حرف واحد (ارسم/فرق/ملء/مربع) لأنها
       غائبة من القاموس؛ والجار نفسه مرسومًا فعلًا يبقى كما هو */
    const arc = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "س": [SEEN],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ف": [arc(58,34,16,14), [[74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]],
      "ق": [arc(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,8],[45,12]], [[66,8],[71,12]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arc(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ء": [[[30,26],[48,10],[68,18],[54,34],[72,34],[56,52],[38,66]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 105;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * 0.9, y * 0.9])));
      });
      return out;
    };
    for (const w of ["رسم", "فرع", "ملح", "ربع",
                     "ارسم", "فرق", "ملء", "مربع"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} got ${H.recognizeArabicWord(drawWord(w)).text} ` +
        `raw ${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic partially connected into non-joining letters and tight spacing", async () => {
    /* خط قاعدة يصل الحرف السابق بحرف لا يتصل بما بعده (ا/د/ر/ة) فقط،
       وبقية الحروف منفصلة بأشكال معزولة؛ التجميع كان يدمج الحرفين
       وخط القاعدة في عنقود واحد فتضيع قراءة الحرفين */
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const arc = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const AR = {
      "ق": [arc(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,10],[44,14]], [[66,10],[70,14]]],
      "ا": [[[56,6],[52,50],[50,92]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ة": [arc(50,52,26,30), [[42,44],[58,44],[56,62],[44,62]],
            [[38,10],[42,14]], [[62,10],[66,14]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "و": [arc(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "أ": [[[54,30],[52,62],[50,94]], [[36,20],[50,8],[64,14],[52,26],[68,26]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ن": [[[86,34],[82,68],[58,90],[28,86],[16,54]], [[48,48],[53,52]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "ض": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]],
            [[52,12],[57,16]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arc(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ط": [[[50,6],[50,58]], [[86,56],[72,84],[30,84],[15,56],[86,56]]],
      "س": [[[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
             [15,44],[18,73],[41,92],[71,89],[87,67]]],
    };
    const drawPartial = (word, targets, stepFactor = 0.95) => {
      const chars = [...word], out = [], size = 72, step = size * stepFactor;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch]) out.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * size, y / 100 * size])));
        if (targets.includes(i) && i > 0)
          out.push(stroke([[ox + size * 0.82, size * 0.66],
            [ox + step + size * 0.16, size * 0.66]]));
      });
      return out;
    };
    for (const [w, t] of [["قاعدة", [1, 3]], ["زاوية", [4]],
                          ["وتر", [2]], ["أعداد", [2]]])
      assert.strictEqual(H.recognizeArabicWord(drawPartial(w, t)).text, w,
        `${w} got ${H.recognizeArabicWord(drawPartial(w, t)).text}`);
    /* حرّاس: صحون عريضة منفصلة (ب/ن/ي) لا تُفكَّك ولا تُحذف ضرباتها */
    assert.strictEqual(H.recognizeArabicWord(drawPartial("بني", [])).rawText, "بني",
      `بني raw ${H.recognizeArabicWord(drawPartial("بني", [])).rawText}`);
    /* تباعد ضيق بلا خط قاعدة: ص/ض العريضة تلتصق باللام التالية في
       عنقود واحد أعرض من حرف (حاصل→حاه/حاب)؛ يُفكّ العنقود العريض
       بإعادة تجميع أضيق. حدّ صريح: أشكال معزولة فقط، والوصل الكامل
       بأشكال وسطية/نهائية خارج الشريحة */
    for (const w of ["حاصل", "مضلع"])
      assert.strictEqual(H.recognizeArabicWord(drawPartial(w, [], 0.88)).text, w,
        `${w} tight got ${H.recognizeArabicWord(drawPartial(w, [], 0.88)).text}`);
    /* حرّاس عدم سرقة: صحون وط بتباعد ضيق لا تُفكَّك إلى حرفين */
    assert.strictEqual(H.recognizeArabicWord(drawPartial("بني", [], 0.88)).rawText, "بني",
      `بني tight raw ${H.recognizeArabicWord(drawPartial("بني", [], 0.88)).rawText}`);
    assert.strictEqual(H.recognizeArabicWord(drawPartial("طول", [], 0.88)).rawText, "طول",
      `طول tight raw ${H.recognizeArabicWord(drawPartial("طول", [], 0.88)).rawText}`);
    /* قاموس التصحيح: كلمات أساسية غائبة كانت تُسرق لجار قاموسي بمسافة
       حرف واحد (ضلع→مضلع، طول/أولي→أول، قمة→قسمة) رغم صحة الخام؛
       إضافتها أثر قاموسي لا قراءة، والجار الأصلي يبقى كما هو */
    for (const w of ["ضلع", "طول", "أولي", "قمة", "مضلع", "أول", "قسمة"])
      assert.strictEqual(H.recognizeArabicWord(drawPartial(w, [])).text, w,
        `${w} dict got ${H.recognizeArabicWord(drawPartial(w, [])).text}`);
    /* عبارة كلمتين بفاصل أوسع بوضوح من تباعد الحروف: كانت تُقرأ
       ملتصقة بلا مسافة ولا تصحيح قاموسي لكل كلمة (طولضلع)؛ الفاصل
       يُكتشف من قفزة مسافة المراكز عن وسيط تباعد الحروف، وكلمة واحدة
       متباعدة الحروف بانتظام لا تُفصَل */
    const drawPhrase = (phrase, gapFactor = 1.9) => {
      const seq = [];
      phrase.split(" ").forEach((w, wi) => [...w].forEach((ch, ci) =>
        seq.push({ ch, boundary: wi > 0 && ci === 0 })));
      let offset = 0;
      const offs = seq.map((e, i) => {
        if (i) offset += (e.boundary ? gapFactor : 1.167) * 72;
        return offset;
      });
      const out = [];
      seq.forEach((e, i) => {
        const ox = offs[offs.length - 1] - offs[i];
        for (const pts of AR[e.ch]) out.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * 72, y / 100 * 72])));
      });
      return out;
    };
    for (const p of ["طول ضلع", "زاوية حادة"])
      assert.strictEqual(H.recognizeArabicWord(drawPhrase(p)).text, p,
        `${p} phrase got ${H.recognizeArabicWord(drawPhrase(p)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawPhrase("طول ضلع", 1.6)).text,
      "طول ضلع",
      `narrow phrase got ${H.recognizeArabicWord(drawPhrase("طول ضلع", 1.6)).text}`);
    /* حرّاس: كلمة واحدة متباعدة بانتظام لا تصير كلمتين */
    for (const f of [1.3, 1.4])
      assert.strictEqual(H.recognizeArabicWord(drawPartial("حاصل", [], f)).text,
        "حاصل",
        `spaced حاصل ${f} got ${H.recognizeArabicWord(drawPartial("حاصل", [], f)).text}`);
    /* لام-ألف مدمجة (لا) في خانة حرف واحد: كانت تُقرأ حرفًا واحدًا
       (آ/ك/إ) فتضيع الكلمة (ثلاثة→ثآثة)؛ قالب مدمج بحرفين، وحرّاس
       ك/آ/إ واللام والألف المنفصلتين لا تُدمج ولا تُسرق */
    Object.assign(AR, {
      "ث": [BOWL, [[48,8],[52,12]], [[36,24],[40,28]], [[62,24],[66,28]]],
      "ك": [[[36,4],[34,92],[88,92]], [[68,32],[46,54],[72,70]]],
      "آ": [[[55,32],[52,62],[50,94]],
            [[32,18],[45,7],[58,18],[71,7]]],
      "إ": [[[55,4],[52,36],[50,66]],
            [[38,84],[50,72],[63,78],[52,90],[66,90]]],
      "ذ": [[[72,24],[42,34],[28,62],[36,84],[86,84]], [[48,8],[52,12]]],
      "ه": [arc(50,52,27,31), [[42,44],[58,44],[56,62],[44,62]]],
    });
    const LAMALEF = [[[72,6],[64,58],[46,90],[78,90]],
                     [[34,6],[44,52],[70,90]]];
    const drawLamAlef = word => {
      const units = []; let i = 0;
      while (i < word.length) {
        if (word.startsWith("لا", i)) { units.push(null); i += 2; }
        else { units.push(word[i]); i++; }
      }
      const out = [], size = 72, step = size * 1.167;
      units.forEach((u, idx) => {
        const ox = (units.length - 1 - idx) * step;
        for (const pts of (u ? AR[u] : LAMALEF))
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const w of ["لا", "ثلاثة", "علامة", "لانهاية"])
      assert.strictEqual(H.recognizeArabicWord(drawLamAlef(w)).text, w,
        `${w} lamalef got ${H.recognizeArabicWord(drawLamAlef(w)).text}`);
    for (const w of ["كسر", "آحاد", "إذن", "لا", "ثلاثة"])
      assert.strictEqual(H.recognizeArabicWord(drawPartial(w, [], 1.167)).text, w,
        `${w} lamalef guard got ${H.recognizeArabicWord(drawPartial(w, [], 1.167)).text}`);
    /* تشكيل فوق/تحت الحرف (شدة/فتحة/ضمة/كسرة/سكون/تنوين): علامة
       صغيرة مسطحة فوق الجسم أو تحته كانت تشوّه قراءته (قسّمة→قهمة،
       معادِلة→معالالة)؛ تُحذف العلامة ويبقى الحرف. حدّ صريح: تشكيل
       فوق ألف (مدة آ) أو خطاف همزة ؤ/ئ أو نقاط الحروف أو ء المنفردة
       لا يُحذف، فهي حرّاس لا علامات */
    Object.assign(AR, {
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ؤ": [arc(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]],
            [[46,22],[58,10],[72,16],[60,28],[76,28]]],
      "ئ": [BOWL, [[36,30],[50,18],[64,24],[52,36],[68,36]]],
      "ء": [[[30,26],[48,10],[68,18],[54,34],[72,34],[56,52],[38,66]]],
      "ش": [[[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
             [15,44],[18,73],[41,92],[71,89],[87,67]],
            [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
    });
    const MARKS = {
      shadda: [[[34,10],[44,2],[52,10],[60,2],[68,10]]],
      fatha: [[[36,16],[62,5]]],
      damma: [[[46,12],[40,4],[50,1],[58,6],[54,13],[66,16]]],
      kasra: [[[36,100],[62,110]]],
      sukun: [Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [50 + Math.cos(t) * 8, 8 + Math.sin(t) * 8]; })],
      tanween: [[[36,14],[62,4]], [[36,22],[62,12]]],
    };
    const drawMark = (word, idx, mark) => {
      const out = drawPartial(word, [], 1.167), size = 72;
      const ox = ([...word].length - 1 - idx) * size * 1.167;
      for (const pts of MARKS[mark])
        out.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * size, y / 100 * size])));
      return out;
    };
    for (const [w, i, m] of [["قسمة", 1, "shadda"], ["قسمة", 1, "fatha"],
        ["قسمة", 1, "damma"], ["قسمة", 1, "sukun"],
        ["قسمة", 1, "tanween"], ["معادلة", 3, "kasra"],
        ["مثلث", 2, "shadda"], ["مجموع", 1, "shadda"]])
      assert.strictEqual(H.recognizeArabicWord(drawMark(w, i, m)).text, w,
        `${w} ${m} got ${H.recognizeArabicWord(drawMark(w, i, m)).text}`);
    for (const w of ["آحاد", "مؤشر", "رئيسي", "شيء", "إحصاء", "قسمة"])
      assert.strictEqual(H.recognizeArabicWord(drawPartial(w, [], 1.167)).text, w,
        `${w} mark guard got ${H.recognizeArabicWord(drawPartial(w, [], 1.167)).text}`);
  });
  await checkAsync("arabic damma/sukun over و/م/بowl vs hamza hook ؤ/ئ", async () => {
    /* ضمة/سكون فوق و كانت تبقى لأنها قليلة التسطّح فوق جسم مقوّس بذيل
       فلا تتميز عن خطاف ؤ، فتُقرأ وُتر قتر؛ الضمة حلقة مصغّرة (و صغيرة)
       والسكون دائرة مغلقة، وخطاف الهمزة رأس ع مفتوح — يُحذف الحلقي
       ويبقى الخطاف. حدّ صريح: خطاف مرسوم كحلقة مغلقة قد يُحذف فيُقرأ
       و/ي خامًا، والقاموس يعيد ؤ/ئ في كلماته بالتطابق المطبّع */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ؤ": [arcT(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]],
            [[46,22],[58,10],[72,16],[60,28],[76,28]]],
      "ئ": [BOWL, [[36,30],[50,18],[64,24],[52,36],[68,36]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "س": [SEEN],
      "ط": [[[50,6],[50,58]], [[86,56],[72,82],[32,82],[16,56],[86,56]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ة": [arcT(50,52,26,30), [[42,44],[58,44],[56,62],[44,62]],
            [[38,10],[42,14]], [[62,10],[66,14]]],
    };
    const MARKS = {
      damma: [[46,12],[40,4],[50,1],[58,6],[54,13],[66,16]],
      sukun: Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [50 + Math.cos(t) * 8, 8 + Math.sin(t) * 8]; }),
    };
    const drawMark = (word, idx, mark) => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
        if (mark && idx === i)
          out.push(stroke(MARKS[mark].map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* الخام نفسه لا النص المصحح قاموسيًا: وُتر خامها ؤتر وينقذها
       التطابق المطبّع، وتحت الاهتزاز تنقلب قتر فلا ينقذها شيء */
    for (const [w, i, m] of [["وتر", 0, "damma"], ["وتر", 0, "sukun"],
        ["مجموع", 0, "damma"], ["مجموع", 0, "sukun"],
        ["بسط", 0, "damma"], ["بسط", 0, "sukun"]])
      assert.strictEqual(H.recognizeArabicWord(drawMark(w, i, m)).rawText, w,
        `${w} ${m} raw got ${H.recognizeArabicWord(drawMark(w, i, m)).rawText}`);
    /* حرّاس: خطاف همزة ؤ/ئ لا يُحذف من الخام، والكلمات بلا علامة كما هي */
    for (const w of ["مؤشر", "رئيسي", "مؤكد", "مئوية", "وتر", "مجموع", "بسط"])
      assert.strictEqual(H.recognizeArabicWord(drawMark(w, -1, null)).text, w,
        `${w} hook guard got ${H.recognizeArabicWord(drawMark(w, -1, null)).text}`);
    assert.ok(H.recognizeArabicWord(drawMark("مؤشر", -1, null)).rawText.includes("ؤ"));
    assert.ok(H.recognizeArabicWord(drawMark("رئيسي", -1, null)).rawText.includes("ئ"));
  });
  await checkAsync("arabic wide-loop و vs ج/غ open body", async () => {
    /* و بحلقة عريضة كانت تُقرأ ج/غ خامًا (وتر→جتر، يوم→يغم) لأن
       مجموع نقاط الحلقة والذيل يشبه جسم ج/ع المفتوح بهامش ضئيل؛
       الفارق البنيوي أن رأس و حلقة مغلقة وجسم ج/ح/خ/ع/غ ضربة
       مفتوحة الطرفين، فعنقود فيه حلقة مغلقة جزئية وبديله و قريب
       يُقرأ و. حدّ صريح: و بضربة واحدة (حلقة وذيل متصلان) لا
       تحقق شرط الحلقة المنفصلة، وج/ع برأس حلقي مغلق قد تُقلب و */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "و": [arcT(62,32,19,12), [[64,44],[78,68],[52,90],[22,80]]],
      "ؤ": [arcT(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]],
            [[46,22],[58,10],[72,16],[60,28],[76,28]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ذ": [[[72,24],[42,34],[28,62],[36,84],[86,84]], [[48,8],[52,12]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "غ": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]],
            [[52,6],[57,10]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "س": [SEEN],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* الخام نفسه لا النص المصحح قاموسيًا */
    for (const w of ["وتر", "ورد", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} wide-loop raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    /* حرّاس: ج/غ/ح/ع بأجسام مفتوحة لا تُقلب و، وؤ بخطافها تبقى */
    for (const w of ["جذر", "مجموع", "غيم", "غياب", "حاصل", "عكس"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} open-body guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    assert.ok(H.recognizeArabicWord(drawWord("مؤشر")).rawText.includes("ؤ"),
      `مؤشر raw ${H.recognizeArabicWord(drawWord("مؤشر")).rawText}`);
  });
  await checkAsync("arabic one-stroke و vs ع/ح open body", async () => {
    /* و بضربة واحدة (حلقة وذيل متصلان بلا رفع قلم، وهي رسمها
       الطبيعي) كانت تُقرأ ع/ح خامًا دائمًا: قالب و ضربتان فتُعاقب
       0.03 لاختلاف عدد الضربات، وع/ح ضربة واحدة بلا عقوبة ومجموع
       نقاطهما قريب. حدّ صريح: ع/ح برأس حلقي مغلق تمامًا قد تُقرأ
       و، وؤ بجسم بضربة واحدة وخطاف منفصل خارج الشريحة */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const TAIL = [[64,44],[78,68],[52,90],[22,80]];
    const AR = {
      "و": [[...arcT(62,32,15,13), ...TAIL]],
      "ؤ": [arcT(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]],
            [[46,22],[58,10],[72,16],[60,28],[76,28]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "غ": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]],
            [[52,6],[57,10]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "س": [SEEN],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],[24,90],[12,74]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "ط": [[[50,6],[50,58]], [[86,56],[72,82],[32,82],[16,56],[86,56]]],
      "ذ": [[[72,24],[42,34],[28,62],[36,84],[86,84]], [[50,8],[55,12]]],
    };
    const drawWord = (word, overrides = {}) => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of (overrides[ch] || AR[ch]))
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* الخام نفسه لا النص المصحح قاموسيًا: حلقة عادية وعريضة */
    for (const w of ["وتر", "ورد", "يوم", "طول"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} one-stroke raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    const wide = { "و": [[...arcT(62,32,19,12), ...TAIL]] };
    for (const w of ["وتر", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w, wide)).rawText, w,
        `${w} one-stroke wide raw got ${H.recognizeArabicWord(drawWord(w, wide)).rawText}`);
    /* حرّاس ضد القلب العكسي: ع/ح/ج/غ بأجسام مفتوحة لا تُقرأ و،
       وم بحلقتها وذيلها الوسطي لا تُسرق، وؤ بخطافها تبقى */
    for (const w of ["عكس", "عدد", "علم", "حاصل", "حجم", "جذر", "مجموع", "غيم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} one-stroke guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    assert.ok(H.recognizeArabicWord(drawWord("مؤشر")).rawText.includes("ؤ"),
      `مؤشر raw ${H.recognizeArabicWord(drawWord("مؤشر")).rawText}`);
  });
  await checkAsync("arabic one-stroke body ؤ/ف vs و/غ guards", async () => {
    /* ؤ بجسم و بضربة واحدة وخطاف منفصل (ضربتان) كانت تُقرأ و خامًا
       دائمًا: خطافها يُحذف كتشكيل لأن جسمها ضربة واحدة لا ضربتان
       مقوّستان، وقالب ؤ ثلاثي الضربات يُعاقب 0.03. وف بجسم بضربة
       واحدة ونقطة كانت تنقلب غ تحت الاهتزاز لعقوبة الضربات نفسها.
       حدّ صريح: ضمة/سكون حلقية فوق و بضربة واحدة تُحذف وتبقى و،
       وخطاف مرسوم كحلقة مغلقة قد يُحذف فيُقرأ و خامًا */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const HOOK = [[46,22],[58,10],[72,16],[60,28],[76,28]];
    const AR = {
      "ؤ": [[...arcT(62,44,15,13), [64,56],[78,78],[52,96],[22,88]], HOOK],
      "ف": [[...arcT(58,34,16,14), [74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]],
      "و": [[...arcT(62,32,15,13), [64,44],[78,68],[52,90],[22,80]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "غ": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]],
            [[52,6],[57,10]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ق": [[...arcT(56,30,14,12), [84,40],[80,74],[56,96],[28,90],[14,56]],
            [[38,6],[42,10]], [[64,6],[68,10]]],
      "ة": [arcT(50,52,26,30), [[42,44],[58,44],[56,62],[44,62]],
            [[38,10],[42,14]], [[62,10],[66,14]]],
      "ط": [[[50,6],[50,58]], [[86,56],[72,82],[32,82],[16,56],[86,56]]],
    };
    const drawWord = (word, overrides = {}, markIdx = -1) => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of (overrides[ch] || AR[ch]))
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
        if (i === markIdx)
          out.push(stroke([[46,12],[40,4],[50,1],[58,6],[54,13],[66,16]]
            .map(([x, y]) => [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* الخام نفسه لا النص المصحح قاموسيًا */
    for (const w of ["مؤشر", "مؤكد", "فرع", "فرق"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} one-stroke body raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    const wide = { "ؤ": [[...arcT(62,44,19,12), [64,56],[78,78],[52,96],[22,88]], HOOK],
      "ف": [[...arcT(58,34,20,13), [74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]] };
    for (const w of ["مؤشر", "فرع"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w, wide)).rawText, w,
        `${w} one-stroke wide raw got ${H.recognizeArabicWord(drawWord(w, wide)).rawText}`);
    /* حرّاس ضد القلب العكسي: و بلا خطاف لا تصير ؤ، وغ/ق لا تصيران ف،
       وضمة حلقية فوق و بضربة واحدة تُحذف، والجسم بضربتين كما هو */
    for (const w of ["وتر", "يوم", "غيم", "قمة", "قطر"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} one-stroke body guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("وتر", {}, 0)).rawText, "وتر",
      `وتر damma over one-stroke و raw got ${H.recognizeArabicWord(drawWord("وتر", {}, 0)).rawText}`);
    const two = { "ؤ": [arcT(62,44,15,13), [[64,56],[78,78],[52,96],[22,88]], HOOK],
      "ف": [arcT(58,34,16,14), [[74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]] };
    for (const w of ["مؤشر", "فرع"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w, two)).rawText, w,
        `${w} two-stroke body guard raw got ${H.recognizeArabicWord(drawWord(w, two)).rawText}`);
  });
  await checkAsync("arabic dictionary theft gate: doubtful letter only", async () => {
    /* كلمة صحيحة خارج القاموس كانت تُسرق لجار بمسافة حرف واحد متى
       تجاوز أي حرف فيها عتبة 0.04 تحت الاهتزاز، ولو كان الحرف
       المختلف نفسه واثقًا: عدل→عدد وعمل→عامل (إدخال) وحقل→حل
       (حذف). البوابة الآن: الاستبدال يشترط شكًا في الحرف المختلف
       نفسه (مسافته أو بديله القاموسي)، والإدخال/الحذف يشترط حرفًا
       مشكوكًا فيه فعلًا. حدّ صريح: خام ناقص/زائد حرفًا بحروف
       واثقة لا يُنقذ قاموسيًا، فهو لا يتميز عن كلمة صحيحة */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const AR = {
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]]],
      "ح": [[[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ق": [[...arcT(56,30,14,12), [84,40],[80,74],[56,96],[28,90],[14,56]],
            [[38,6],[42,10]], [[64,6],[68,10]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "و": [[...arcT(62,32,15,13), [64,44],[78,68],[52,90],[22,80]]],
    };
    const drawWord = (word, overrides = {}) => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of (overrides[ch] || AR[ch]))
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* حرف غير المختلف مشوّه: الخام صحيح والنص لا يُسرق */
    const wideAin = { "ع": [[[84,20],[40,13],[20,42],[55,58],[86,64],
      [76,88],[40,100],[6,88]]] };
    const wideMeem = { "م": [arcT(58,30,23,11),
      [[52,42],[48,82],[34,94],[18,86]]] };
    const wideQaf = { "ق": [[...arcT(56,30,20,10), [88,42],[84,76],
      [56,98],[24,92],[8,56]], [[38,6],[42,10]], [[64,6],[68,10]]] };
    for (const [w, ov] of [["عدل", wideAin], ["عمل", wideMeem],
        ["حقل", wideQaf]]) {
      const r = H.recognizeArabicWord(drawWord(w, ov));
      assert.strictEqual(r.rawText, w, `${w} theft-gate raw got ${r.rawText}`);
      assert.strictEqual(r.text, w, `${w} theft-gate text got ${r.text}`);
    }
    /* حرّاس إنقاذ: بديل قريب (عجم→حجم)، حرف مختلف مشكوك فيه
       (عجم بعين عريضة)، تطابق مطبّع (موشر→مؤشر)، وكلمات القاموس */
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text, "حجم",
      `عجم rescue got ${H.recognizeArabicWord(drawWord("عجم")).text}`);
    assert.strictEqual(
      H.recognizeArabicWord(drawWord("عجم", wideAin)).text, "حجم",
      `عجم wide rescue got ${H.recognizeArabicWord(drawWord("عجم", wideAin)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("موشر")).text, "مؤشر",
      `موشر rescue got ${H.recognizeArabicWord(drawWord("موشر")).text}`);
    for (const w of ["عدل", "عمل", "حقل", "عدد", "حجم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} theft-gate guard got ${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic two-stroke و loop+tail vs ؤ hook", async () => {
    /* و بضربتين (حلقة مغلقة منفصلة وذيل تحتها، رسم تعليمي شائع)
       كانت تُقرأ ؤ خامًا في نحو نصف محاولات الاهتزاز لأن مجموع
       نقاطها يقارب قالب ؤ بجسم ضربة واحدة وخطاف (هامش و−ؤ حول
       الصفر)، بينما ؤ الحقيقية بجسم وخطاف هامشها أكبر من 0.04
       دائمًا وخطافها ضربة مفتوحة فوق الجسم لا حلقة مغلقة.
       حدّ صريح: ؤ بخطاف مرسوم كحلقة مغلقة فوق جسمها قد تُقرأ و */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const HOOK = [[46,22],[58,10],[72,16],[60,28],[76,28]];
    const AR = {
      "و": [arcT(62,32,14,14), [[64,44],[74,64],[50,86],[26,78]]],
      "ؤ": [[...arcT(62,44,15,13), [64,56],[78,78],[52,96],[22,88]], HOOK],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ك": [[[36,6],[34,92],[88,92]], [[68,32],[46,54],[72,70]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    /* الخام نفسه لا النص المصحح قاموسيًا */
    for (const w of ["وتر", "يوم", "و"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} two-stroke و raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    /* حرّاس: ؤ بخطافها المفتوح فوق جسمها تبقى ؤ خامًا */
    for (const w of ["مؤشر", "مؤكد", "ؤ"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} ؤ guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic dictionary coverage: units/plurals not stolen", async () => {
    /* كلمات رياضية أساسية غائبة من القاموس كانت تُسرق لجار بمسافة
       حرف واحد رغم صحة الخام (قياس اهتزاز 30×3: متر نص 2/90 تُسرق
       وتر، توازي 30 متوازي، جذور 30 جذر، كسور 32 كسر، عوامل 39
       عامل، تشابه 80 متشابه، تعامد 83 متعامد، جبر 86 جذر، تطابق 89
       متطابق؛ وجموع بنفس الفئة: محاور 32 محور، دروس 34 درس،
       جيوب/ميول 36 جيب/ميل، فروق 38 فرق، حواصل 40 حاصل). إضافتها
       تغطية قاموسية لا تحسين قراءة: الخام صحيح أصلًا، والجار
       السارق نفسه مرسومًا يبقى كما هو، وجيران بمسافة حرف واحد
       (مطر/بتر/ستر/مجاور/عروس/خبر/عبر) لا تُسرق للإضافة الجديدة.
       مجاور ومتى مضافتان مع محاور ومتر لأن الإضافة وحدها تسرقهما،
       وجبر مستبعدة لأن إضافتها تسرق خبر ومكسبها 86←90 فقط */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const HAA = [[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]];
    const AIN = [[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]];
    const AR = {
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ج": [[[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]],
            [[46,64],[51,68]]],
      "ح": [HAA],
      "خ": [HAA, [[52,8],[57,12]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ذ": [[[72,24],[42,34],[28,62],[36,84],[86,84]], [[50,10],[55,14]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "ز": [[[76,38],[58,72],[32,94],[14,84]], [[52,16],[57,20]]],
      "س": [SEEN],
      "ش": [SEEN, [[50,8],[54,12]], [[34,20],[38,24]], [[66,20],[70,24]]],
      "ص": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],
             [24,90],[12,74]]],
      "ط": [[[50,6],[50,58]], [[86,56],[72,84],[30,84],[15,56],[86,56]]],
      "ع": [AIN],
      "ف": [arcT(58,34,16,14), [[74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]],
      "ق": [arcT(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,10],[44,14]], [[66,10],[70,14]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ه": [arcT(50,52,27,31), [[42,44],[58,44],[56,62],[44,62]]],
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ى": [[[62,8],[58,52],[46,82],[24,94],[14,80]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    const covered = ["متر", "لتر", "متى", "عوامل", "توازي", "جذور",
      "كسور", "تشابه", "تعامد", "تطابق",
      "جيوب", "ميول", "محاور", "مجاور", "دروس", "فروق", "حواصل"];
    for (const w of covered) {
      const r = H.recognizeArabicWord(drawWord(w));
      assert.strictEqual(r.rawText, w, `${w} coverage raw got ${r.rawText}`);
      assert.strictEqual(r.text, w, `${w} coverage text got ${r.text}`);
    }
    /* حرّاس: الجار السارق نفسه وجيران الإضافة لا تُسرق */
    for (const w of ["وتر", "عامل", "متوازي", "جذر", "كسر", "متشابه",
        "متعامد", "متطابق", "جيب", "ميل", "محور", "درس", "فرق", "حاصل",
        "مطر", "بتر", "ستر", "مجاور", "عروس", "خبر", "عبر"]) {
      const r = H.recognizeArabicWord(drawWord(w));
      assert.strictEqual(r.text, w, `${w} coverage guard got ${r.text} ` +
        `raw ${r.rawText}`);
    }
  });
  await checkAsync("arabic dictionary coverage: hamza/khaa words not stolen", async () => {
    /* كلمات رياضية أساسية غائبة من القاموس كانت تُسرق أو لا تُنقذ
       (قياس اهتزاز 30×3: خطوط نص 30/90 تُسرق خطوة، ثوابت 47 ثابت،
       مسألة 84 مساحة، عبر 82 عبء، تناسبي 86 تناسب رغم صحة الخام؛
       وخام مشوّه بلا إنقاذ: مسائل 86 مسابل ومئات 83 وأسئلة 84
       وفئات 86 ورسائل 85 ووسائل 86 لئ→ب، اختصار 84 واختيار 84
       وخواص 81 وخطوات 81 وأخماس 84 وخارج 86 لخ→غ، وحلول 74).
       إضافتها تغطية قاموسية لا تحسين قراءة: التطابق التام يحميها
       وينقذ المشوّه بمسافة حرف مشكوك فيه، والجار السارق نفسه
       يبقى كما هو، وجيران بمسافة حرف واحد (عابر/فصائل/هيئات/
       بيئات/قبائل/حبر/دوال/جوال/دوار) لا تُسرق للإضافة الجديدة،
       وخبر/ناصية/اعتبار/ثواب حماية لأن عبر/خاصية/اختبار/ثوابت
       وحدها تسرقها. مستبعدة بالقياس: قوى لأن تطبيعها يطابق قوي
       تمامًا، وسؤال لأنها تسرق دوال وجوال، ودوائر لأنها تسرق
       دوار، وحماية الضحايا في الحالتين تلغي إنقاذ المستبعدة */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const JEEM = [[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]];
    const HAA = [[84,30],[50,24],[32,44],[72,50],[70,76],[44,92],[18,78]];
    const AIN = [[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],[19,83]];
    const SEEN = [[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
      [15,44],[18,73],[41,92],[71,89],[87,67]];
    const SAD = [[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],
      [24,90],[12,74]];
    const HEH = [arcT(50,52,27,31), [[42,44],[58,44],[56,62],[44,62]]];
    const HOOK = [[46,22],[58,10],[72,16],[60,28],[76,28]];
    const AR = {
      "ا": [[[56,6],[52,50],[50,92]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ث": [BOWL, [[50,12],[54,16]], [[36,28],[40,32]], [[64,28],[68,32]]],
      "ج": [JEEM, [[46,64],[51,68]]],
      "ح": [HAA],
      "خ": [JEEM, [[52,8],[57,12]]],
      "د": [[[72,24],[42,34],[28,62],[36,84],[86,84]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
      "س": [SEEN],
      "ص": [SAD],
      "ط": [[[50,6],[50,58]], [[86,56],[72,84],[30,84],[15,56],[86,56]]],
      "ع": [AIN],
      "ف": [arcT(58,34,16,14), [[74,44],[68,72],[42,84],[18,68],[12,44]],
            [[54,8],[59,12]]],
      "ق": [arcT(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,10],[44,14]], [[66,10],[70,14]]],
      "ك": [[[36,6],[34,90],[86,90]], [[68,34],[46,54],[72,70]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ن": [[[86,34],[82,68],[58,90],[28,88],[15,54]], [[48,50],[53,54]]],
      "ه": HEH,
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ة": [...HEH, [[38,10],[42,14]], [[62,10],[66,14]]],
      "ى": [[[62,8],[58,52],[46,82],[24,94],[14,80]]],
      "أ": [[[56,32],[52,62],[50,92]],
            [[40,20],[52,8],[64,14],[54,26],[68,26]]],
      "ؤ": [[...arcT(62,44,15,13), [64,56],[78,78],[52,96],[22,88]], HOOK],
      "ئ": [BOWL, [[40,30],[52,18],[64,24],[54,36],[68,36]]],
      "ء": [[[34,30],[50,14],[67,21],[54,37],[71,37],[56,55],[41,69]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    const covered = ["مسائل", "رسائل", "وسائل", "مئات", "أسئلة",
      "فئات", "اختصار", "اختبار", "اختيار", "خاصية", "خواص", "خطوات",
      "خطوط", "أخماس", "خارج", "ثوابت", "تناسبي", "مسألة", "عبر",
      "حلول", "خبر", "ناصية", "اعتبار", "ثواب"];
    for (const w of covered) {
      const r = H.recognizeArabicWord(drawWord(w));
      assert.strictEqual(r.text, w, `${w} coverage text got ${r.text} ` +
        `raw ${r.rawText}`);
      assert.ok(H.ARABIC_MATH_WORDS.includes(w), `${w} in dictionary`);
    }
    /* حرّاس: الجار السارق نفسه وجيران الإضافة لا تُسرق، وصيغ
       الملكية بالياء لا تُسرق لجارها بلا ياء (محوري كانت تُسرق
       محور في نحو نصف محاولات الاهتزاز قبل تضييق بوابة الحذف
       لموضع الحرف الزائد نفسه) */
    for (const w of ["خطوة", "ثابت", "تناسب", "مساحة", "عبء",
        "عابر", "فصائل", "هيئات", "بيئات", "قبائل", "قوى", "حبر",
        "محوري", "خطوطي", "ثوابتي", "دوائري", "دوال", "جوال", "دوار",
        "سؤال", "دوائر", "حلو"]) {
      const r = H.recognizeArabicWord(drawWord(w));
      assert.strictEqual(r.text, w, `${w} coverage guard got ${r.text} ` +
        `raw ${r.rawText}`);
    }
  });
  await checkAsync("arabic hamza hook endpoints span width, not loop mark", async () => {
    /* خطاف ؤ تحت الاهتزاز كان يُصنَّف حلقيًا فيُحذف كضمة/سكون
       ويُقرأ و خامًا (قياس 30×3: ؤ منفردة 84/90، مؤشر خام
       83/90 موشر، سؤال 84/90 سوال) لأن هامش chamfer وحده
       ينقلب؛ الفارق البنيوي أن طرفي الخطاف هما أقصى يساره
       ويمينه فيمتد تباعدهما بعرضه كله، بينما بداية الضمة
       منزاحة عن يسار حلقتها والسكون مغلقة الطرفين. حدّ صريح:
       ضمة مرسومة ببداية عند أقصى اليسار وذيل عند أقصى اليمين
       قد تبقى فتُقرأ ؤ خامًا ويعيدها القاموس في كلماته */
    const jitteredWawHamza = [
      [[627,130.6],[632.9,125.6],[638.2,128.1],[633.9,135.3],[642.6,133]],
      [[637.4,149.8],[648.3,160.3],[634.8,173],[614.4,168.6],[609.4,158.4]],
      [[635.4,136.7],[636.4,134.6],[640.1,136.6],[642.3,140.8],[642.2,144.6],
       [641.9,146.8],[641.7,148.2],[639.2,147.8],[635,150.5],[631.6,148.3],
       [630.6,146.1],[628.5,146.9],[628,141.7],[628.2,139],[629.9,138.9],
       [630.3,136],[633.3,133.9]]].map(pts => stroke(pts));
    assert.strictEqual(
      H.recognizeArabicWord(jitteredWawHamza).rawText, "ؤ",
      `jittered ؤ raw got ${H.recognizeArabicWord(jitteredWawHamza).rawText}`);
    /* حرّاس: ضمة/سكون فوق و تُحذفان ويبقى الخام وتر */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const AR = {
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ت": [BOWL, [[38,22],[42,26]], [[62,22],[66,26]]],
      "ر": [[[76,38],[58,72],[32,94],[14,84]]],
    };
    const MARKS = {
      damma: [[46,12],[40,4],[50,1],[58,6],[54,13],[66,16]],
      sukun: Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [50 + Math.cos(t) * 8, 8 + Math.sin(t) * 8]; }),
    };
    const drawWatar = mark => {
      const out = [], size = 72, step = size * 1.167;
      [..."وتر"].forEach((ch, i) => {
        const ox = (2 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
        if (mark && i === 0)
          out.push(stroke(MARKS[mark].map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const m of [null, "damma", "sukun"])
      assert.strictEqual(H.recognizeArabicWord(drawWatar(m)).rawText, "وتر",
        `وتر ${m} raw got ${H.recognizeArabicWord(drawWatar(m)).rawText}`);
  });
  await checkAsync("arabic loop mark turning: damma/sukun above waw deleted, hook kept", async () => {
    /* ضمة/سكون صغيرة (0.7 من الحرف) فوق و تحت اهتزاز ±3.5% كانت
       تبقى فتُقرأ يوم يؤم (قياس 30×3: ضمة 71/90 وسكون 81/90)
       لأن هامش chamfer حدّي وحارس تباعد الطرفين يقتل حذف الضمة
       حين يمتد طرفاها بعرضها؛ الفارق البنيوي أن مسار العلامة
       الحلقية يدور حول حلقتها (دوران موقّع وسيطه 138° للضمة
       و289° للسكون) بينما خطاف الهمزة رأس مفتوح دورانه الاسمي
       نحو 40° وأقصاه المقاس 89° في 810 محاولات. حدّ صريح:
       خطاف مرسوم بلفّة قوية يتجاوز دورانه 100° قد يُحذف كعلامة،
       وضمة مفتوحة بلا دوران واضح تبقى على هامش chamfer وحده */
    const jitteredYawmDamma = [
      [[38.9,30.1],[38.4,57.3],[29.2,69.4],[18.2,66.9]],
      [[111.5,4.1],[106.4,2.4],[114.9,0.7],[116.3,2.2],[114.6,8.1],[119.5,6.8]],
      [[126.7,29.7],[142.3,40.7],[124.2,64.4],[96.3,60.7],[82.8,48.5]],
      [[124.1,7.5],[129.1,11.4],[133.6,10.7],[135.8,15.6],[134.3,19.6],
       [134.9,23.4],[134.7,24.8],[126.8,26.4],[123.7,27],[120.2,27.1],
       [115,24.7],[115.9,22.5],[113.7,21.4],[112.4,13.9],[117.2,9.4],
       [119.6,9.6],[125.2,6.8]],
      [[178.3,65.8],[183.1,67.7]],
      [[197.2,65.2],[202.5,70.2]],
      [[215.9,30.8],[205.3,48.7],[183,60.2],[166.2,46.8],[162,29.9]],
      [[43.4,5.4],[47.4,5.1],[53.6,8.7],[53.7,15],[54.7,19.8],[53.9,21.6],
       [52.3,24.4],[47.3,28.3],[43.4,28.2],[39.6,27.1],[36.3,26.9],
       [32.8,22],[32.8,18.2],[32.4,15.9],[35.4,9.5],[40.5,7.8],[41.3,4.6]],
    ].map(pts => stroke(pts));
    const jitteredYawmSukun = [
      [[27,22.8],[25.4,42.2],[20.1,52.7],[14.1,51.8]],
      [[84.5,2.3],[84.1,4.4],[85.5,7],[82.8,7.5],[82.5,4.5],[80.5,4.5],
       [78.8,3],[78.8,3],[81.7,-1.1],[84.6,-1.8],[84.3,0.4],[83.7,0],
       [86.1,4.8]],
      [[160.5,25.4],[152,37.9],[136.8,43.3],[123.3,35],[121.3,25]],
      [[131.5,50.1],[134,50.3]],
      [[91,23.3],[100.4,33.9],[88.3,49.2],[69.7,45.4],[61.6,37.2]],
      [[88.7,9.9],[93.1,10],[94.8,11.8],[97.5,16.4],[97,19.1],[96.1,21.5],
       [96.2,21.3],[91.4,24.5],[91.3,25.1],[88.5,24.1],[83.6,22.1],
       [84.5,21],[82.6,18.4],[82.8,14],[85.7,11.8],[86.4,12.1],[91.4,11.1]],
      [[28,10.8],[34.5,10.6],[37.3,11.8],[37.3,14.1],[39,18.5],[38.3,21.9],
       [37.3,24.3],[31.7,23.3],[29.7,23.7],[28,26],[22.6,23.4],[20.9,19.3],
       [21.5,18],[23,14.5],[21.7,12],[24.6,11.7],[29.3,8.8]],
      [[144,48],[147.2,51]],
    ].map(pts => stroke(pts));
    for (const [label, strokes] of [["damma", jitteredYawmDamma],
        ["sukun", jitteredYawmSukun]]) {
      const r = H.recognizeArabicWord(strokes);
      assert.strictEqual(r.rawText, "يوم",
        `يوم+${label} jitter raw got ${r.rawText}`);
      assert.strictEqual(r.text, "يوم",
        `يوم+${label} jitter text got ${r.text}`);
    }
    /* حرّاس: خطاف همزة حقيقي لا يُحذف، وعلامة نظيفة فوق و تُحذف */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["سؤال", "مؤشر", "مؤكد", "وسائل", "رئيسي", "ئ", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} hook guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
    const MARKS = {
      damma: [[0.46,0.12],[0.4,0.04],[0.5,0.01],[0.58,0.06],[0.54,0.13],[0.66,0.16]],
      sukun: Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [0.5 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08]; }),
    };
    for (const w of ["يوم", "وتر"]) for (const m of ["damma", "sukun"]) {
      const strokes = drawWord(w), size = 72;
      const ox = ([...w].length - 1 - [...w].indexOf("و")) * 1.05 * size;
      strokes.push(stroke(MARKS[m].map(([x, y]) =>
        [ox + 0.15 * size + x * 0.7 * size, y * 0.7 * size])));
      assert.strictEqual(H.recognizeArabicWord(strokes).rawText, w,
        `${w}+${m} clean raw got ${H.recognizeArabicWord(strokes).rawText}`);
    }
  });
  await checkAsync("arabic word gap normalized by letter center offsets", async () => {
    /* حلول/جدول بتباعد ضيق منتظم كانتا تنقسمان حل ول/جد ول (قياس
       اهتزاز 30×3: حلول 56/90 وجدول 76/90) لأن مركز ل منزاح
       يمينًا بخطافها ومركز و منزاح يسارًا بذيلها، فمسافة مركزي
       ل→و منتفخة بنحو 0.12 من مقياس الحرف رغم انتظام الخطوة؛
       الفاصل الحقيقي يقاس بعد طرح إزاحة مركزي الحرفين المتوقعة
       من قوالبهما. حدّ صريح: فاصل كلمات أضيق من نحو 0.35 من
       مقياس الحرف فوق الخطوة قد يبقى ملتصقًا كما كان */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const JEEM = [[88,26],[52,20],[30,42],[78,48],[74,80],[44,96],[14,80]];
    const AR = {
      "ح": [JEEM],
      "ج": [JEEM, [[44,62],[49,66]]],
      "د": [[[74,26],[44,34],[30,60],[38,84],[88,84]]],
      "ل": [[[56,4],[50,68],[34,92],[74,92],[88,62]]],
      "و": [arcT(64,30,15,13), [[66,42],[86,62],[64,90],[26,86],[12,66]]],
      "ط": [[[50,4],[50,58]],
            [[88,56],[74,84],[32,84],[14,56],[88,56]]],
      "ض": [[[72,34],[44,29],[30,45],[46,59],[73,55],[86,71],[60,93],
             [24,90],[12,74]], [[50,8],[55,12]]],
      "ع": [[[72,24],[44,19],[34,38],[56,50],[76,56],[70,81],[44,94],
             [18,84]]],
    };
    const draw = (text, pitch = 1.05, gap = 0.45) => {
      const size = 72, out = [];
      const seq = [];
      text.split(" ").forEach((w, wi) => [...w].forEach((ch, ci) =>
        seq.push({ ch, boundary: wi > 0 && ci === 0 })));
      let offset = 0;
      const offs = seq.map((e, i) => {
        if (i) offset += (e.boundary ? pitch + gap : pitch) * size;
        return offset;
      });
      seq.forEach((e, i) => {
        const ox = offs[offs.length - 1] - offs[i];
        for (const pts of AR[e.ch]) out.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const w of ["حلول", "جدول"]) {
      const r = H.recognizeArabicWord(draw(w));
      assert.strictEqual(r.rawText, w, `${w} tight raw got ${r.rawText}`);
      assert.strictEqual(r.text, w, `${w} tight text got ${r.text}`);
    }
    /* حرّاس: فاصل كلمات حقيقي يبقى فاصلًا ولو ضيقًا، وكلمة واحدة
       متباعدة بانتظام أوسع لا تنقسم */
    assert.strictEqual(H.recognizeArabicWord(draw("طول ضلع")).text,
      "طول ضلع",
      `phrase got ${H.recognizeArabicWord(draw("طول ضلع")).text}`);
    assert.strictEqual(H.recognizeArabicWord(draw("حلول", 1.3)).text,
      "حلول",
      `wide حلول got ${H.recognizeArabicWord(draw("حلول", 1.3)).text}`);
  });
  await checkAsync("arabic dictionary substitution gate: jitter distance alone is not doubt", async () => {
    /* قوي بخام صحيح كانت تُسرق قوس (قياس اهتزاز 30×3: نص 87/90
       وخام 90/90) لأن مسافة ي (0.041) تجاوزت عتبة الشك 0.04 رغم
       أن س ليست حتى بين بدائلها الثلاثة (أقرب بديل ب على 0.075)؛
       العتبة 0.04 داخل توزيع اهتزاز الحرف الصحيح نفسه. قياسًا على
       224 كلمة: كل الإنقاذات الخمسين إما حرف الجار بديل قريب أو
       مسافة الحرف المختلف 0.065 فأكثر، والسرقات الأربع كلها
       بمسافة 0.040–0.042 وبلا بديل، فعتبة الاستبدال 0.055 كعتبة
       الإدخال/الحذف. حدّ صريح: خام مشوّه بحرف مختلف مسافته بين
       0.04 و0.055 وحرف الجار ليس بديلًا له لا يُنقذ قاموسيًا */
    const jitteredQawi = [
      [[160.1,22.2],[160.1,43.3],[143.9,56],[130.6,51.9],[120.9,31.7]],
      [[145.7,12.1],[147.8,9.1],[151.4,12.8],[151.4,15.5],[153.2,17.2],
       [151.5,19.6],[148.9,23.4],[150,24.1],[143.9,24.9],[141.9,22.4],
       [140.1,22.3],[138.4,21],[136.9,17.1],[137.1,16],[141.2,11.6],
       [141.8,11],[143.5,9.8]],
      [[136.4,3.2],[137,6.6]],
      [[88.3,7.9],[94.5,7.7],[94.6,11.6],[98.3,13.2],[96.2,15.3],
       [98.3,19.6],[95,19.5],[92.5,22.7],[88.2,22.1],[88.1,23.4],
       [83.7,18.8],[84.4,18.2],[83.9,15],[84,13.7],[84.3,9.8],
       [88.4,8.6],[88.1,7.6]],
      [[92.4,21.4],[102.4,30.4],[90.9,46.6],[69.7,45.1],[63,33.9]],
      [[31.1,48.5],[31.3,49.7]],
      [[148.7,3.8],[153.5,3.8]],
      [[45.8,20.6],[37.1,35.5],[23,43.1],[9,34.2],[7.6,20.1]],
      [[18.2,48.8],[20.5,47.6]]].map(pts => stroke(pts));
    const r = H.recognizeArabicWord(jitteredQawi);
    assert.strictEqual(r.rawText, "قوي",
      `قوي jitter raw got ${r.rawText}`);
    assert.strictEqual(r.text, "قوي",
      `قوي jitter text got ${r.text} raw ${r.rawText}`);
    /* حرّاس: الجار القاموسي نفسه وإنقاذ البديل القريب وإنقاذ
       الحرف المشكوك فيه فعلًا تبقى كما هي */
    const arcT = (cx, cy, rx, ry) => Array.from({ length: 21 }, (_, i) => {
      const a = -Math.PI / 2 + i / 20 * Math.PI * 2;
      return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; });
    const BOWL = [[86,46],[72,74],[42,84],[16,68],[14,44]];
    const JEEM = [[82,28],[48,22],[30,42],[74,48],[72,78],[42,94],[16,80]];
    const AR = {
      "ق": [arcT(55,32,15,13), [[80,42],[76,76],[50,94],[24,84],[16,56]],
            [[40,10],[44,14]], [[66,10],[70,14]]],
      "و": [arcT(62,32,15,13), [[64,44],[78,68],[52,90],[22,80]]],
      "ي": [BOWL, [[38,94],[42,98]], [[62,94],[66,98]]],
      "ى": [[[62,8],[58,52],[46,82],[24,94],[14,80]]],
      "س": [[[87,43],[71,44],[69,27],[55,43],[41,44],[39,27],[26,43],
             [15,44],[18,73],[41,92],[71,89],[87,67]]],
      "ع": [[[71,25],[45,20],[35,39],[55,51],[75,57],[69,80],[45,93],
             [19,83]]],
      "ج": [JEEM, [[46,64],[51,68]]],
      "م": [arcT(58,30,16,14), [[52,42],[48,82],[34,94],[18,86]]],
      "ب": [BOWL, [[48,96],[53,100]]],
      "ا": [[[56,6],[52,50],[50,92]]],
      "ل": [[[56,6],[50,68],[34,90],[74,90],[86,64]]],
    };
    const drawWord = word => {
      const chars = [...word], out = [], size = 72, step = size * 1.167;
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * step;
        for (const pts of AR[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x / 100 * size, y / 100 * size])));
      });
      return out;
    };
    for (const w of ["قوس", "قوى", "قوي"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} substitution-gate guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text, "حجم",
      `عجم rescue got ${H.recognizeArabicWord(drawWord("عجم")).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("مسابل")).text,
      "مسائل",
      `مسابل rescue got ${H.recognizeArabicWord(drawWord("مسابل")).text}`);
  });

  await checkAsync("arabic haa/ain body: upper arc vs neck rightmost", async () => {
    /* ح/ع (وخ/غ) جسماهما متطابقان تقريبًا في chamfer (هامش الفشل
       0.001..0.008) فتُقرأ طرح طرع وحبر عبر وعبر حبر تحت اهتزاز
       ±3.5% (قياس 30×3: طرح 85/90 وحبر 86/90)؛ الفارق البنيوي أن
       قوس ح العلوي يمتد يمينًا أبعد من عنقها (أقصى يمين القوس فوق
       0.4 من الارتفاع ناقص أقصى يمين العنق 0.35..0.6: وسيطه +0.135
       من عرض الجسم وأدناه +0.045 في 270 محاولة ح/خ/ج) بينما رأس ع
       أضيق من صحنها فالفرق سالب (وسيطه -0.072 وأقصاه +0.048 في 180
       محاولة ع/غ). حدّ صريح: ع مرسومة برأس عريض كقوس ح قد تُقلب ح
       إن كان بديلها قريبًا، وجسم بلا قوس علوي واضح يبقى على chamfer */
    const cases = [
      ["طرح", [[[146.1,213.7],[127.7,210.2],[115.1,223.5],[142.4,226.7],[141.2,241.7],[123.2,250.8],[108.4,245.1]],[[201.5,218.5],[190.9,239.4],[175.4,252.6],[165,246.8]],[[240.7,200.8],[240.4,233]],[[262.4,231.4],[252.4,244.7],[231.6,245.2],[220.3,229.7],[259.2,229.4]]]],
      ["حبر", [[[256.9,214],[238.7,208.6],[229.2,222.7],[252.1,226.1],[250.6,242.8],[237,248.9],[221.1,242.3]],[[145.3,219.4],[135.7,238],[117.8,254.6],[107.5,245.8]],[[200.1,222.4],[195,235.8],[178,242.4],[164.3,234.2],[164.5,222]],[[178.7,249.4],[181,249.2]]]],
      ["عبر", [[[204.2,225],[197.1,238.2],[180.1,244.8],[165.9,237.2],[165,223]],[[142.6,219.5],[132.8,239.3],[118.4,250.1],[108.8,242.5]],[[181,250.1],[185.6,254.3]],[[250.3,214.7],[237,212.1],[230.1,221.8],[242.9,226.3],[254.2,229.7],[249.2,242.3],[236,251.8],[224.9,246.7]]]],
      ["ضلع", [[[241.4,203],[244.9,205.3]],[[138.5,213.3],[123.3,211.3],[117.2,218.6],[130.2,225.2],[138.1,226.8],[135.9,240.2],[122.5,249.5],[108,241.3]],[[254.3,219.4],[238.9,216],[231.8,227],[239.9,234.2],[255.2,231.2],[262.1,240.6],[247.7,251.6],[226.5,250.5],[219.8,240.5]],[[187.8,203.2],[185.3,237.1],[176.3,253.2],[196.8,252.9],[207.4,233.3]]]],
      ["اختبار", [[[353.8,213.2],[357.1,218.3]],[[391.7,229.4],[378.8,250.4],[359.5,260.2],[341,244.8],[335.4,231.6]],[[160.3,227],[147.3,252.1],[126,269.1],[111.5,262.8]],[[312.2,232],[304.3,248.8],[284.4,257],[261.7,245.4],[260.2,227.8]],[[436.1,200.3],[437.4,205.3]],[[283.6,267.4],[286.6,271.2]],[[371.3,214.8],[372,217.1]],[[519,205.3],[518.8,238.7],[515.4,271.5]],[[460.2,216.1],[439.8,214.1],[422.4,229.9],[457.3,232.3],[454.1,256.3],[432.6,263.5],[410.4,253.9]],[[216.1,203],[211.1,234.7],[209.2,263.5]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word, `${word} haa/ain jitter raw got ${r.rawText}`);
      assert.strictEqual(r.text, word, `${word} haa/ain jitter text got ${r.text}`);
    }
    /* حرّاس مهتزة: ع/ح صحيحة وبديلها قريب لا تُقلب */
    const guards = [
      ["عبر", [[[181.5,250.2],[181.9,252.5]],[[138.8,218.4],[131.7,236.7],[118.4,247.6],[106.7,242.1]],[[203.9,224],[195.5,238.6],[180,244.6],[165.7,236.2],[162.3,220.5]],[[251.4,212.4],[235.5,210.5],[231.2,218.3],[241.1,225],[251.9,228.6],[250.2,242.4],[234.6,250.2],[224,245.3]]]],
      ["عامل", [[[243.2,202.3],[241,224.5],[240,250.5]],[[310.8,215],[296,209.2],[290.2,222.5],[300.2,227.2],[311.2,230.5],[307.9,245.1],[293.2,253.7],[281.1,247.7]],[[186,206.7],[189.1,205.8],[193.7,209.4],[193.3,211.2],[196,215.8],[193.2,217.9],[192.3,220.8],[189.8,221.7],[186.6,222.4],[184.7,222.3],[180.5,220.2],[176.8,215.8],[176.6,214.4],[178.2,212.8],[181.4,207.3],[183.7,206.8],[186.1,205.2]],[[183.5,220.2],[181.1,241.3],[179.8,248.1],[170.7,246.2]],[[129.3,203.6],[126.8,237.6],[120,248.6],[140.6,251.9],[146.2,235.4]]]],
      ["محاور", [[[193.7,207.7],[196.3,210.4],[197.5,211.1],[199.9,212.5],[202.4,218.5],[198.7,218.7],[197,223.6],[195.6,224.4],[192.3,224.2],[190,221.7],[186.7,223.4],[183.4,219.3],[182.2,216.8],[184.5,213.8],[186.3,212.6],[188.1,209.8],[191.7,210.9]],[[360.8,206],[363.5,207.8],[366.9,211.1],[367.2,211],[368.6,217],[368.7,219.8],[364.5,222.5],[361.9,223.1],[360,222.7],[355.3,222.5],[350.9,222.1],[349.9,217.8],[348.5,214.5],[350.2,213.3],[354.3,211.1],[357.3,208.1],[358.5,208.3]],[[355.5,223.9],[353.3,243.6],[349.7,252.5],[340.6,249.8]],[[193.4,225.1],[202.8,232.7],[191.8,251.7],[172.1,247.8],[164.5,236.5]],[[315.8,211.7],[298.6,211.3],[284.7,223],[310,225.9],[310,241.3],[293.6,247.9],[278.2,241.6]],[[243,201.3],[241.7,229.6],[242,251.6]],[[144.4,218.6],[134.6,239.6],[118.3,251.8],[106.6,247.9]]]],
      ["حاصل", [[[194.7,217.9],[181.8,216.9],[171.8,225.1],[180.1,233.3],[194.1,229.8],[201.6,237.1],[190.5,250.2],[169.6,248.5],[163.1,240]],[[319.9,212.9],[299.7,210.5],[288.5,222.8],[315.6,225.1],[313.5,244.6],[295.5,252.5],[277.3,246.1]],[[130.1,202.5],[127.4,237.6],[116.4,247.9],[139.2,248.6],[149,233.9]],[[244.4,201.9],[242.6,227],[242.3,252.4]]]],
    ];
    for (const [word, strokes] of guards) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word, `${word} haa/ain guard raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة من أول قالب لكل حرف */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["طرح", "حبر", "عبر", "ضلع", "اختبار", "عوامل", "محاور",
                     "حاصل", "حلو", "عامل", "ملح", "حدود"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} haa/ain clean guard raw got ${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic dictionary gate: far alternative is not doubt", async () => {
    /* ليل بخام صحيح واثق (ل@0.014..0.042) كانت تُسرق ميل في 20/90
       من محاولات اهتزاز ±3.5% لأن م موجودة في قائمة بدائل ل ولو
       مسافتها 0.089..0.114، وبوابة الشك تعدّ مجرد وجود البديل
       شكًا بلا شرط معقولية. قياسًا على كل تصحيح فعلي في كلمات
       القاموس المهتزة: الإنقاذ المعتمد على البديل وحده (مسافة
       الحرف ≤0.055) مسافة بديله ≤0.049 مهتزًا و0.059 نظيفًا (مسابل→مسائل)، وباقي الإنقاذ مسافة حرفه
       >0.055 أصلًا، فبديل مسافته >0.055 ليس قراءة معقولة للعنقود.
       حدّ صريح: خام مشوّه حرفه واثق ومسافة بديل جاره >0.055
       لا يُنقذ، فهو لا يتميز عن كلمة صحيحة خارج القاموس */
    const cases = [
      [[[31.7,3.7],[25.3,36],[20.3,49.7],[40.8,49.6],[48.7,33.1]],[[103.3,22.3],[95.4,37.7],[80.5,41.8],[67.6,36.3],[65.8,23.1]],[[143.4,2.8],[141.1,34.8],[132.3,49.3],[151,47.8],[161.6,34.3]],[[75,49.2],[78.6,49.2]],[[88.7,47.5],[93,49.7]]],
      [[[30.9,2.1],[26.9,36.2],[20,50.1],[40,48],[46.6,31.7]],[[78.2,48.7],[79.3,49.6]],[[103.4,22.2],[95.1,36.7],[80.3,45.1],[68,36.5],[62.9,21.8]],[[144.9,2.6],[142.2,36.2],[132.1,51.8],[155.4,51.8],[160.3,35.3]],[[87.8,49.4],[93.1,52.1]]],
      [[[88.1,47.2],[92.1,49.7]],[[31.7,0.9],[27.5,37.5],[18.6,52.5],[39.3,50.8],[50.5,34.9]],[[104.3,23.5],[94.3,38.1],[81,42.4],[65.5,33.6],[65.8,24.8]],[[75.4,48.5],[79.6,50.1]],[[144.2,3.7],[141,38.1],[130,50.9],[151.5,51.3],[159.8,33.8]]],
    ];
    for (const strokes of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, "ليل", `ليل raw got ${r.rawText}`);
      assert.strictEqual(r.text, "ليل", `ليل far-alt text got ${r.text}`);
    }
    /* حرّاس نظيفة: ميل بتطابقها التام، وإنقاذ البديل القريب
       (عجم→حجم) وإنقاذ الحرف المشكوك (مسابل→مسائل) كما هما */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const [w, want] of [["ليل", "ليل"], ["ميل", "ميل"],
                             ["عجم", "حجم"], ["مسابل", "مسائل"],
                             ["قوي", "قوي"], ["عدل", "عدل"]])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, want,
        `${w} far-alt guard text got ${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic loop mark: narrow sukun/damma above waw is a mark", async () => {
    /* سكون صغيرة (0.7 من الحرف) فوق و كانت تبقى فتُقرأ يوم يؤم في
       26/90 من محاولات اهتزاز ±3.5% (30×3)، وحدد+ضمة 83/90:
       حدّ عرض العلامة الأدنى 0.12×markRefH أعلى من عرض السكون
       الاسمي نفسه (قطرها 0.16×0.7=0.112 من مقياس الحرف،
       وmarkRefH منتفخ بارتفاع عنقود و+العلامة ~1.1×المقياس
       فنسبتها ~0.10)، فلا تصل العلامة أصلًا إلى فحص شكل مسارها
       (25 من 26 فشلًا سببه العرض وحده). النقطة لا يميزها العرض
       (أقصى عرض نقطة مقاس 0.121 من ارتفاع الكلمة) بل طول المسار
       (أقصاه 0.145 مقابل حدّ 0.22 ومسار السكون 0.44 فأكثر)،
       فالحدّ الأدنى 0.08 يبقي النقاط خارجًا بطول مسارها ويُدخل
       السكون/الضمة الضيقة إلى فحص الشكل. حدّ صريح: نقطة مرسومة
       كدائرة قطرها ~0.09 من المقياس لا تتميز عن سكون فتُحذف
       كعلامة، وخطاف همزة ضيق فوق و/صحن يبقى محميًا بفحص الشكل */
    const cases = [
      ["يوم", [[[116.3,-6.5],[116.3,-3.9],[113.9,-5.1],[109.9,-6.5],[108.9,-5.7],[109.5,-8.7],[107.8,-6.9],[109.3,-9.5],[110.4,-9.8],[111.4,-13.9],[113.1,-11.8],[115.1,-11.5],[114.1,-8.5]],[[124.6,31.8],[137.6,43.9],[123.9,67.8],[93.6,65],[84.8,47.4]],[[176.5,69.3],[180.7,71.2]],[[193.5,66.7],[198.7,71.9]],[[217,32.9],[205.4,50.4],[184.2,57.7],[166.8,46.9],[160.5,29.8]],[[39.7,30.7],[36.9,59.7],[30.6,71.7],[16.2,70.9]],[[124.7,14.7],[126.3,12.7],[128.7,14.5],[133.1,16.2],[135.4,22.4],[132.3,25.9],[127.7,26.7],[126.6,32.9],[123,32.3],[117.5,32],[114.7,31],[111.9,25],[113.8,22.2],[111.6,20.6],[113.2,12.9],[120,15.5],[120.6,12.7]],[[42.8,9.8],[48.3,12.5],[54.9,12],[57.4,17.5],[57.1,22.4],[53.6,26.9],[54.4,29.2],[46.6,29.5],[41.3,30.9],[39.1,30],[33.4,29.8],[29.5,23.2],[30,23.4],[29.8,15.1],[34.7,11.6],[39.9,12.7],[42.5,12]]]],
      ["يوم", [[[211.9,33.2],[204,52.1],[182.3,55.6],[162.9,45.2],[158.1,30.7]],[[122.2,29.4],[135.6,44.1],[122.2,61.6],[95.7,59.6],[84.6,46.2]],[[37.1,28.6],[37.7,53.6],[30.2,67.3],[15.5,67]],[[177.6,65.6],[179.8,68.5]],[[115.6,-10],[112.7,-4],[113.8,-5.6],[111.3,-2],[109.3,-5.8],[109.8,-7.9],[109.2,-8.1],[108.7,-12.5],[110.1,-9.8],[109.2,-11.7],[115.4,-9.4],[114.3,-9.5],[115.7,-10.2]],[[192.8,65.6],[195.6,66.5]],[[122.1,11.3],[125.4,14.7],[127.5,13.7],[131.5,16.1],[133.6,22.2],[129.8,23.5],[127.3,26.8],[125.8,30.3],[119.9,32],[117,30.1],[115.8,28],[109,24.6],[109.7,21.8],[109.3,18.2],[111.4,13.8],[117.5,12.2],[118.5,12.9]],[[42.3,6.9],[47.3,10.7],[51.5,13.1],[51.1,15.6],[51.5,19.2],[53.4,23.3],[49.7,29],[46.1,28.1],[41.8,30.7],[35.5,30.4],[32.6,28.1],[28.4,25.8],[30.5,19.9],[32,15.7],[30.6,11.4],[35.8,9.6],[41.6,7.9]]]],
      ["يوم", [[[177.5,70.2],[182.4,69.2]],[[219.4,33.7],[208.3,56.3],[183.8,63.1],[163,50.6],[162.2,30.1]],[[125.2,30],[135.7,44.9],[124.2,66.4],[94.3,62.6],[86.5,46.8]],[[37.2,29.8],[32.8,52.1],[29.3,68.2],[18.3,63.4]],[[123.1,10.3],[125.3,12.7],[131.3,14.2],[134.2,19.8],[130.8,20.8],[134.4,26.3],[131.4,26.9],[123.9,29.3],[121.5,31.9],[117.1,29.4],[115.3,29.5],[109.6,26.5],[109.7,22.4],[109.6,20.5],[115.4,13.3],[119.2,15],[122.3,10.6]],[[193.9,69.7],[200.3,70.3]],[[113.4,-10.4],[114,-7.3],[113.2,-3.3],[111,-2.4],[109.7,-6.1],[105.5,-4.4],[107.6,-9.6],[109,-11.6],[109,-12.4],[113.2,-14.8],[110.9,-9.6],[114.5,-10.3],[115.2,-10.1]],[[38.8,8.2],[42.5,9.3],[47.1,13.2],[52.4,15.1],[54.5,19.6],[51.2,24.7],[47.9,28.2],[45.6,30],[40.5,29.9],[34.6,29.9],[32,26.9],[27.7,21.6],[27.7,20.5],[30.8,13.4],[34.2,11.1],[34.7,7.9],[40.4,11.5]]]],
      ["حدد", [[[53.6,18.5],[31.2,26.7],[22.7,46.1],[29.1,63.4],[68,65.4]],[[213.1,18.7],[186.4,14.3],[172.7,29.2],[205.8,34.5],[204.2,55.6],[183,70.5],[159.8,56.5]],[[185.5,-7.3],[183.4,-12.7],[187.7,-11.2],[190.6,-8.2],[188.3,-8.3],[192.5,-3.9]],[[134.5,18.5],[110.6,24.2],[97.7,43.5],[104.3,62.8],[143.1,65.2]]]],
      ["يوم", [[[216,30.4],[207.1,53.3],[182,61.5],[162.6,50.1],[158,29]],[[122.8,14.7],[126.2,13.5],[131.8,17.9],[132.6,20.8],[132.6,24.8],[132.7,28.7],[133.9,28.8],[125.8,33.8],[123.8,32.8],[118,31.3],[117.8,31.4],[114.8,25.9],[112.1,24.5],[114.8,17.2],[116.3,14.8],[120.6,15.3],[125.1,10.7]],[[109.9,-8.1],[106.6,-10.5],[110.9,-12.8],[112.2,-11.5],[114.5,-5.1],[116.1,-5.2]],[[194.8,65.5],[197.5,69.2]],[[124.8,30.1],[141.8,48.7],[122,69.4],[96.6,64.4],[84.9,47.6]],[[39.5,29.8],[39.1,57.5],[29.7,72.4],[20.5,70.2]],[[44.8,9.3],[48.8,8.9],[52.8,12.6],[54.3,17.2],[56.2,22.4],[54,27.8],[51.7,31.3],[50.5,31.5],[43.8,32.6],[40.2,31.6],[35.3,28.9],[32,25.7],[29.7,22.8],[32.9,16.4],[32.9,12],[38.5,9.6],[44.3,9]],[[178.1,64.3],[181.7,69.6]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} narrow-mark text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: همزات ونقاط حروف لا تُحذف كعلامات */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["يوم", "سؤال", "دوائر", "قوس", "بني", "ثبت", "شمس",
                     "قمر", "بسط", "مجموع", "وتر", "حدد", "مسائل", "رئيسي"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} narrow-mark guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic hamza hook flattened by jitter is not a flat mark", async () => {
    /* خطاف همزة ئ/ؤ اسميًا نسبة عرضه لارتفاعه 1.56 فيدخل فحص شكل
       المسار (حدّ التسطّح 2.2) ويبقى، لكن اهتزاز ±3.5% يضغط
       ارتفاعه ويوسّع عرضه فتتجاوز النسبة 2.2 فيُحذف كفتحة/شدة
       دون فحص شكل أصلًا: قياس 30×3 دوائر 85/90 (دوابر×5، منها 4
       بنسبة 2.20–2.38)، رئيس 88 (ربيس×2 بنسبة 2.41–2.46)، سؤال
       88 (سوال×2 بنسبة 2.20–2.57). الفارق البنيوي أن الخطاف
       المسطّح ما زال مسارًا منحنيًا أحادي الحدبة: دوران موقّع
       20–100° وانعكاس اتجاه رأسي واحد على الأكثر وطول مسار
       >1.3×تباعد الطرفين (محاكاة 3000 محاولة لكل شكل في منطقة
       النسبة 2.2–2.8: خطاف 96.7% بهذه الصفة، فتحة 0% لأنها
       مستقيمة بلا دوران، شدة 1.7% لأنها حدبتان بانعكاسين
       فأكثر، ضمة 2.1% لأن دورانها يتجاوز 100° غالبًا)، فالخطاف
       بهذه الصفة يدخل فحص الشكل ولو تجاوز حدّ التسطّح، والفتحة
       والشدة فوق و/صحن تبقيان تُحذفان. حدّ صريح: شدة مهتزة
       فقدت حدبتها الثانية (~0.5% من الشدات فوق جسم حامل همزة)
       قد تبقى فتُقرأ همزة، وخطاف تسطّح فوق نسبة 2.8 يُحذف */
    const cases = [
      ["دوائر", [[[41.8,19.72],[33.55,36.25],[20.46,51.38],[6.47,42.93]],[[144.27,2.48],[143.22,25.15],[141.74,50.14]],[[206.62,21.25],[218.76,32.23],[206.29,48.66],[183.37,47.92],[176.1,37.55]],[[107.9,24.73],[97.06,39.59],[81.55,44.82],[66.59,36.62],[61.65,20.82]],[[267.58,12.81],[251.44,19.2],[244.9,30.83],[248.52,46.13],[276.02,47.13]],[[204.83,9.93],[210.62,9.34],[210.3,9.6],[211.53,14.03],[214.71,14.24],[211.89,18.59],[212.22,22.79],[208.34,21.44],[206.87,22.18],[201.81,21.84],[198.09,21.08],[197.51,20.5],[198.54,14.2],[199.27,14.84],[199.65,10.96],[202.4,9.13],[205.87,8.02]],[[76.48,16.19],[86.36,10.34],[93.57,11.17],[87.07,18.98],[95.55,18.15]]]],
      ["رئيس", [[[122.5,68.1],[125.7,67.9]],[[177.2,19.8],[187.4,15],[198.3,19.4],[188.8,23.6],[198.4,23.6]],[[104.7,66],[103.5,68.6]],[[212.3,33],[205.7,51.2],[181.7,57.1],[165.5,45.5],[161.8,31.3]],[[143.2,31.8],[131.2,52.2],[108.5,58.2],[88.4,49.1],[85.9,27.7]],[[284.5,26.9],[274.3,53.3],[250.6,67.2],[235.6,60.7]],[[63.7,33.9],[54.1,33.4],[51.7,21.7],[40,29],[33.7,33.4],[32.3,20.1],[18.1,30.5],[8.2,29.5],[13.6,54.1],[32.3,66.4],[51.5,66.5],[64.2,50.5]]]],
      ["سؤال", [[[227.7,19.8],[242.8,10.9],[250.5,14.2],[245.3,21.7],[255.6,21.8]],[[364.7,36.5],[349.3,39.7],[346.8,24.7],[336.9,41.3],[321.5,38.9],[321,22],[306.6,39.9],[294,40.6],[299.4,68.4],[321.4,85.1],[347.6,84.5],[361,63.5]],[[142.6,2.7],[139.3,44.9],[140.6,87.1]],[[47.8,2.3],[45.9,58.1],[33,81.2],[68.9,82.9],[79.8,56.1]],[[243.9,25.9],[247.2,25.8],[250.9,32.6],[253.6,35.4],[255.3,37.5],[254.4,43.1],[254.3,44.2],[249.1,50],[243.4,47],[238.9,48.7],[237.9,44.9],[233.7,45.3],[231.2,36.2],[234,35.3],[232.8,29.6],[241.5,28.7],[245.4,27.4]],[[247.9,47.6],[262.4,60.9],[245.9,86.2],[211.9,79.6],[201.6,65.2]]]],
      ["دوائر", [[[239.5,1.2],[233,44.9],[235.3,82.9]],[[345.8,15.6],[349.9,15.7],[354.2,14.9],[359.2,20.3],[355.3,28.8],[355.9,33.8],[351.2,33.6],[348.8,35.3],[345.6,37.3],[338.8,36.4],[336.3,31.9],[333.7,32.6],[332.6,27.7],[330.2,19.3],[336.5,15.3],[340.2,16.9],[344.5,16.3]],[[71.5,29.7],[58.9,64.9],[31.8,89.1],[14.4,74.6]],[[177.3,38.8],[159.2,63.1],[132.2,76.7],[109,57.4],[106,37.1]],[[343.7,37.9],[363.2,54.1],[341.2,83.7],[311,79],[293,56.9]],[[125.8,26.7],[141.7,18.6],[148.8,22.2],[143.7,30.1],[153.5,30.9]],[[446.9,22.7],[415.8,33.3],[406.6,54.2],[412.7,75],[458.8,77.5]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} flattened-hook text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: همزات تبقى، وفتحة/شدة فوق و/صحن تُحذف */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["دوائر", "رئيس", "سؤال", "طائر", "وسائل", "مؤشر", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} flattened-hook guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    const fatha = stroke([[177.1, 11.5], [195.8, 3.6]]);
    assert.strictEqual(
      H.recognizeArabicWord([...drawWord("وتر"), fatha]).text, "وتر",
      "fatha over waw must be deleted");
    assert.strictEqual(
      H.recognizeArabicWord([...drawWord("بيت"), fatha]).text, "بيت",
      "fatha over bowl must be deleted");
    const shadda = stroke([[175.7, 7.2], [182.9, 1.4], [188.6, 7.2],
      [194.4, 1.4], [200.2, 7.2]]);
    assert.strictEqual(
      H.recognizeArabicWord([...drawWord("بواب"), shadda]).text, "بواب",
      "shadda over waw must be deleted");
  });
  await checkAsync("arabic damma with borderline margin and high turning is a loop mark", async () => {
    /* ضمة صغيرة (0.7 من الحرف) فوق و: اهتزاز ±3.5% من مقياس
       الحرف ربع عرضها فهامش chamfer حدّي (−0.03..+0.01) ودورانها
       88–100° دون حدّ الدوران 100، وطرفاها ممتدان بعرضها فينقذها
       حارس الطرفين كأنها خطاف همزة فتُقرأ يوم يؤم (قياس 30×3:
       يوم+ضمة 87/90 نصًا، وتر+ضمة خام 81، قوس+ضمة خام 84،
       مجموع+ضمة خام 82). الفارق البنيوي أن دوران خطاف الهمزة
       وسيطه ~45° وأقصاه المقاس 89° في 810 محاولات، بينما دوران
       الضمة وسيطه 140°؛ فدوران يتجاوز 88° مع هامش حدّي (<0.01)
       علامة حلقية ولو دون 100، وحارس الطرفين لا ينقذ إلا دورانًا
       خطافيًا (<80°). محاكاة 20000 محاولة لكل شكل باهتزاز القياس:
       حذف الضمة 93.0% ← 96.3%، وحذف الخطاف خطأً 0.13% ← 0.21%.
       حدّ صريح: ضمة انهار دورانها دون 80° بهامش حدّي وطرفين
       ممتدين تبقى فتُقرأ ؤ خامًا (ويعيدها القاموس في كلماته)،
       وخطاف بلفّة قوية ودوران >88° وهامش حدّي قد يُحذف كعلامة */
    const cases = [
      ["يوم", [[[90.92,8.41],[95.41,8.79],[96.8,10.62],[100.78,14.99],[98.15,16.38],[98.23,18.5],[96.34,23.12],[94.9,23],[89.72,23.95],[88.53,23.17],[83.76,20.68],[83.6,17.64],[83.6,14.52],[83.74,12.47],[84.7,9.81],[89.18,9.84],[92.51,9.64]],[[28.26,23.24],[26.04,40.31],[24.29,51.85],[11.36,50.59]],[[142.84,45.91],[148.21,48.55]],[[160.37,20.93],[151.73,37.74],[137.21,41.56],[123.81,35.59],[120.84,23.03]],[[130.88,47.44],[135.32,49.25]],[[93.35,23.49],[102.46,34.04],[92.27,50.49],[70.22,47.21],[64.65,37.34]],[[79.18,1.93],[79.47,-0.94],[81.19,-2.24],[85.26,1.35],[84.9,5.09],[86.8,5.56]],[[29.83,8.22],[34.24,9.02],[35.84,10.48],[39.61,12.78],[38.69,14.88],[41.47,19.76],[39.27,21.72],[36.1,22.48],[31.62,23.97],[29.46,23.12],[23.59,19.35],[24.63,19.96],[21.01,14.43],[23.69,12.54],[25.86,10.86],[28.19,7.77],[30.25,6.35]]]],
      ["يوم", [[[262.79,35.59],[253.59,65.58],[227.41,74.26],[204.68,54.54],[199.78,37.94]],[[50.88,14.23],[61.81,11.48],[62.19,18.84],[68.93,21.45],[70.51,22.96],[68.38,32.86],[65.47,37.58],[62.72,37.73],[55.26,39.14],[48.47,35.79],[43.93,36.28],[39.7,32.5],[37.92,23.95],[37.24,22.73],[44.73,13.37],[49.48,12.17],[51.39,10.22]],[[132.18,5.03],[132.06,2.87],[135.63,-3.92],[141.05,-2.05],[138.05,5.84],[146.06,6.58]],[[242.36,79.61],[247,80.56]],[[223.24,78.59],[221.5,81.11]],[[152.92,15.33],[154.76,17.65],[160.86,19.13],[162,21.23],[164.64,28.37],[161.2,33.65],[159.45,33.26],[155.64,39.41],[153.42,38.38],[145.74,35.69],[138.47,36.34],[140.35,31.78],[138.36,24.23],[138.6,18.88],[138.25,16.91],[148.3,17.62],[149.94,17.2]],[[52.97,37.85],[47.32,72.85],[38.77,91.55],[24.3,87.13]],[[152.77,38.56],[172.2,51.76],[151.45,79.55],[114.23,74.98],[107.65,55.14]]]],
      ["قوس", [[[119.89,9.9],[124.49,10.77],[127.91,14.41],[130.98,14.83],[128.65,18.91],[129.4,24.09],[125.85,28.73],[121.4,29.96],[117.72,27.7],[116.32,27.2],[112.4,26.23],[110.99,22.71],[108.25,18.36],[107.95,18.45],[113.38,12.74],[115.45,12.17],[117.18,13.06]],[[180.09,6.9],[183.04,9]],[[57.15,29.82],[49.74,29.07],[48.15,19.08],[38.34,27.53],[30.87,28.65],[24.82,21.48],[17.16,30.17],[8.21,28.94],[13.42,49.55],[30.72,61.48],[48.15,62.71],[60.05,45.44]],[[192.36,15.81],[194.66,16.53],[198.82,15.75],[201.1,18.56],[201.99,23.75],[200.35,26.77],[202.66,29.41],[196.42,32.83],[193.94,30.76],[191.11,32.54],[183.64,30.86],[182.9,25.32],[184.08,21.4],[182.14,18.12],[186.83,14.02],[186.91,11.8],[190.66,13.04]],[[104.96,2.9],[104.53,-1.63],[107.97,-3.97],[112.9,3.05],[113.13,4.26],[118.46,4.6]],[[197.76,2.06],[204.02,7.23]],[[214.67,27.55],[210.63,53.88],[193.92,69.46],[174.3,69.27],[163.13,39.96]],[[123.07,30.34],[134.98,42.31],[118.58,59.38],[94.99,61.14],[82.57,43.77]]]],
      ["مجموع", [[[189.03,28.74],[185.63,52.15],[178.09,66.19],[165.29,64.03]],[[55.73,20.46],[34.88,14.97],[24.16,26.44],[44.4,38.07],[57.61,44.84],[51.91,63.13],[31.79,69.57],[12.92,65.21]],[[339.61,7.31],[348.33,11.62],[348.52,9.55],[352.96,12.82],[351.94,16.93],[353.3,25.26],[349.82,27.39],[346.74,27.34],[343.31,29.71],[336.28,28.53],[331.05,24.04],[329.36,21.19],[331.81,16.55],[332.42,15.98],[335.72,11.9],[338.45,11.29],[339.89,7.07]],[[106.2,4.2],[106.31,0.43],[107.51,-1.61],[115,0.88],[110.2,6.48],[115.06,7.45]],[[121.92,31.58],[136.81,43.81],[123.21,64.23],[96.68,63.19],[81.79,46.62]],[[290.58,21.02],[266.5,14.43],[249.76,32.67],[285.74,37.32],[282.44,57.1],[260.21,70.33],[238.71,58.86]],[[192.5,10.81],[193.59,8.55],[200.32,12.43],[200.56,16.03],[203.29,20.24],[201.83,23.52],[199.54,28.04],[197.22,28.97],[191.2,30.74],[188.48,30.49],[183.03,26.16],[178.79,23.4],[180.95,18.2],[181.36,16.89],[182.25,13.19],[187.02,8.85],[193.26,7.46]],[[260.72,47.72],[260.44,47.47]],[[122.6,14.21],[125.18,12.61],[130.07,16.18],[130.75,19.11],[134.47,19.67],[130.39,26.81],[128.7,27.92],[126.3,31.7],[119.89,29.01],[116.6,27.53],[113.19,28.9],[111.81,23.44],[111.74,23.6],[109.94,17.03],[114.03,12.61],[118.16,13.91],[122.07,13.98]],[[340.29,30.42],[337,51.96],[332.79,64.6],[318.75,64.09]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} borderline-damma text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} borderline-damma raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: خطافات همزة تبقى، ويوم بلا علامة كما هو */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["دوائر", "رئيس", "سؤال", "طائر", "وسائل", "مؤشر", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} borderline-damma guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync('arabic loose sukun loop is a loop mark by path length', async () => {
    /* سكون صغيرة (0.7 من الحرف) فوق و: اهتزاز ±3.5% من مقياس الحرف
       يفكّ إغلاق حلقتها إلى 0.22–0.30 من عرضها فوق حدّ الإغلاق
       0.22، وهامش chamfer حدّي (−0.002..+0.023) فتبقى وتُقرأ يوم
       يؤم (قياس 30×3: يوم+سكون 85/90 نصًا، وتر+سكون خام 86،
       مجموع+سكون خام 87). الفارق البنيوي أن مسار الحلقة المغلقة
       طوله نحو π×عرضها (وسيط مقاس 3.73 وp5=3.04 في 20000 محاولة)
       بينما خطاف الهمزة مسار مفتوح وسيطه 2.22 وp95=2.63؛ فإغلاق
       دون 0.35 من العرض مع طول مسار يتجاوز 3.0×العرض وهامش حدّي
       (<0.03) علامة حلقية ولو فكّ الاهتزاز إغلاقها. محاكاة 20000
       محاولة لكل شكل باهتزاز القياس: حذف السكون 97.42% ← 99.30%
       وحذف الخطاف خطأً 0.24% ← 0.25%. حدّ صريح: سكون انهار طول
       مسارها دون 3.0×عرضها بهامش حدّي وإغلاق فضفاض تبقى فتُقرأ ؤ
       خامًا (ويعيدها القاموس في كلماته)، وخطاف مرسوم كحلقة مغلقة
       طويلة المسار قد يُحذف كعلامة */
    const cases = [
      ["يوم", [[[93.29,21.94],[103.68,31.78],[91.93,49.96],[69.36,47.62],[62.4,34.1]],[[29.79,23.94],[26.31,43.46],[23.91,51.9],[13.17,51.04]],[[131.37,45.9],[135.52,49.13]],[[89.76,7.65],[93.14,10.36],[97.57,9.37],[97.41,11.73],[99.18,16.98],[99.52,18.95],[95.45,22.64],[95.46,24.14],[90.21,21.97],[86.47,22.83],[87.04,19.72],[84.24,18.78],[82.27,17.03],[82.68,15.1],[84.45,10.67],[87.73,9.11],[92.36,10.21]],[[157.18,22.83],[152.42,35.5],[136.31,40.42],[124.04,33.95],[120.16,19.98]],[[144.25,46.07],[145.69,50.03]],[[30.86,7.98],[33.9,6.29],[39.26,9.9],[40.5,10.91],[40.91,15],[39.12,18.48],[38.69,22.75],[34.88,23.05],[30.2,24.46],[28.1,22.51],[24.15,20.92],[24.66,20.2],[23.36,16.2],[22.97,12.3],[25.92,9.37],[27.57,8.34],[30.29,5.41]],[[88.21,3],[84.99,3.26],[87.02,4.71],[82.27,4.23],[80.9,3.6],[79.43,1.76],[80.27,-0.44],[79.57,-1.65],[83.57,-0.46],[85.41,-1.46],[85.76,0.68],[87.21,1.33],[84.91,0.23]]]],
      ["يوم", [[[263.49,36.86],[252.62,64.63],[226.26,70.5],[206.48,60],[200.52,36.7]],[[53.57,9.92],[59.3,13.37],[65.18,16.57],[67.42,17.81],[65.98,24.95],[64.61,29.7],[66.26,36.95],[56.44,37.67],[51.64,41.5],[48.71,37.95],[39.22,35.46],[38.56,33.56],[36.94,23.82],[41.28,22.67],[42.49,18.27],[44.95,12.98],[51.06,8.91]],[[48.35,35.81],[45.11,70.78],[39.27,88.28],[22.51,86.52]],[[154.89,39.99],[171.23,56.6],[151.62,82.85],[117,76.26],[102.54,61.39]],[[218.02,79.55],[222.69,82.14]],[[153.13,14.71],[159.46,16.59],[164.21,16.32],[162.67,21.47],[167.92,28.06],[162.1,28.35],[158.73,31.92],[154.05,39.75],[149.64,39.66],[145.9,39.4],[140.83,32.13],[136.48,33.63],[136.99,28.45],[136.61,24.39],[140.87,18.7],[145.15,18.98],[153.44,15.72]],[[239.91,81.23],[248.57,84.28]],[[141.69,2.51],[141.99,7.09],[142.95,8.38],[142.56,9.85],[139.7,8.69],[132.39,4.21],[137.61,3],[136.85,0.26],[136.23,-2.87],[136.45,-1.24],[143.34,-1.73],[145.14,-2.11],[144.03,0.45]]]],
      ["وتر", [[[153.34,17.03],[155.6,24.66]],[[250.64,39.42],[270.4,53.82],[246.76,81.31],[212.9,81.3],[201.09,59.64]],[[128.22,16.76],[131.85,22.18]],[[69.99,31.36],[53.99,66.02],[32.62,89.34],[11.72,76.41]],[[178.6,42.01],[160.27,63.99],[132.55,73.67],[109.61,63.19],[103.79,38.05]],[[245.6,17.15],[251.43,17.91],[254.89,19.39],[262.96,22.54],[261.24,28.49],[262.83,33.68],[254.85,35.64],[249.75,36.35],[250.34,38.71],[242.79,40.72],[238.96,36.34],[234.11,28.83],[236.46,25.27],[235.29,25.83],[237.68,18.58],[239.95,14.42],[249.2,14.92]],[[239.01,2.76],[235.71,3.21],[236.56,8.79],[233.15,9.05],[232.92,8.98],[230.49,6.84],[225.85,3.04],[230.52,-2.74],[231.1,-4.7],[233.33,-2.06],[233.91,0.18],[240.94,-0.7],[236.39,-0.32]]]],
      ["مجموع", [[[114.46,2.46],[116.69,4.98],[115.11,4.85],[109.77,7.54],[111.1,5.58],[110.45,5.67],[106.28,4.15],[109.07,-0.16],[111.25,-3.43],[109.8,-2.14],[114.86,-3.06],[112.58,-0.17],[116.99,0.37]],[[288.53,15.92],[261.49,13.29],[248.97,31.72],[284.13,34.07],[279.98,56.72],[257.41,67.16],[235.57,56.97]],[[121.71,13.55],[127.29,11.95],[129.53,16.41],[133.12,16.92],[136.49,24.34],[131.96,28.06],[130.83,31.2],[125.31,28.78],[122.54,31.82],[118.4,30.11],[114.45,29.53],[115.07,23.72],[113.71,22.18],[112.36,17.12],[114.26,16.84],[118.82,11.23],[122.57,12.48]],[[189.55,26.85],[185.8,54.8],[179.61,65.26],[166.65,62.89]],[[125.94,33.4],[138.59,48.04],[120.87,67.38],[94.57,63.04],[83.46,49.89]],[[344.28,29.17],[340.2,58.37],[335.06,73.54],[321.84,67.69]],[[257.98,41.79],[260.47,48.47]],[[189.13,7],[195.51,11.96],[198.1,11.68],[199.34,16.96],[203.31,19.94],[201.19,21.37],[197.19,24.57],[194.83,28.81],[190.8,31.19],[186.59,26.66],[182.69,28.04],[181.15,20.61],[178.76,17.57],[180.27,17.73],[182.77,13.13],[184.98,11.76],[191.39,8.07]],[[346.83,11.82],[350.62,8.22],[355.14,13.98],[356.47,17.59],[357.38,20.44],[354.39,23.14],[353.01,28.1],[349.11,30.22],[343.47,30.49],[337.83,28.52],[335.61,27.83],[331.37,23.13],[330.08,22.87],[333.51,18.01],[337.97,14.48],[340.35,11.87],[344.08,7.47]],[[51.57,19.1],[32.1,13.75],[24.87,27.98],[40.22,37.16],[57.04,42.1],[52.79,58.84],[32.51,67.32],[14.67,61.35]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} loose-sukun text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} loose-sukun raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: خطافات همزة تبقى، ويوم بلا علامة كما هو */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ['دوائر', 'رئيس', 'سؤال', 'طائر', 'وسائل', 'مؤشر', 'يوم'])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} loose-sukun guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync('arabic small loop mark is a diacritic by relative width', async () => {
    /* ضمة صغيرة (0.7 من الحرف) فوق و انهار دورانها إلى 59–91°
       وهامشها حدّي فتبقى وتُقرأ يوم يؤم (قياس 30×3: يوم+ضمة
       88/90 نصًا، وتر+ضمة خام 86، مجموع+ضمة خام 85، ويوم+سكون
       89). خفض عتبة الدوران غالٍ على خطاف الهمزة (محاكاة 20000:
       دوران >75° وهامش حدّي يرفع حذف الضمة 96.45% ← 97.34%
       لكن حذف الخطاف خطأً 0.19% ← 0.67%)، وطول المسار/الإغلاق/
       تباعد الطرفين لا تفصلها (وسيط طول/عرض الضمة 2.09 مقابل
       الخطاف 2.22، والإغلاق 0.33 مقابل 0.46 بتداخل واسع).
       الفارق البنيوي الحجم النسبي: العلامة تُرسم أصغر من خطاف
       همزة هو جزء من الحرف، فعرض الضمة وسيطه 0.183 من مقياس
       الحرف وp95=0.231 مقابل الخطاف وسيطه 0.282 وp5=0.235؛
       فعرض دون 0.215 من ارتفاع الكلمة المرجعي مع هامش حدّي
       (<0.05) علامة حلقية. محاكاة 20000 لكل شكل باهتزاز ±3.5%:
       حذف الضمة 96.45% ← 99.82% والسكون 99.22% ← 100% وحذف
       خطاف ؤ/ئ خطأً 0.19/0.18% ← 0.20/0.19%. حدّ صريح: خطاف
       همزة مرسوم بحجم علامة صغيرة (عرضه دون 0.215 من ارتفاع
       الكلمة) بهامش حدّي قد يُحذف كتشكيل، وضمة مرسومة بحجم
       خطاف كامل تبقى على الدوران/الهامش وحدهما */
    const cases = [
      ["يوم", [[[243.24,79.5],[247.29,81.92]],[[150.57,36.28],[173.24,54.13],[149.35,78.69],[116.52,78.92],[106.17,58.52]],[[132.85,6.84],[133.54,-1.14],[137.57,-4.12],[142.73,0.53],[140.84,7.66],[148.75,6.6]],[[45.94,39.39],[45.19,68.83],[39.54,85.56],[23.31,79.2]],[[47.77,12.55],[56.19,13.85],[61.32,14.82],[66.79,20.3],[62.62,25.45],[63.47,31.82],[61.65,36.28],[55.15,36.12],[49.79,35.44],[42.69,38.72],[37.59,31.92],[38.35,31.05],[33.44,21.39],[38.24,19.95],[37.85,15.84],[45.64,9.47],[49.96,9.17]],[[266.22,38.01],[255.57,65.32],[226.79,73.36],[206.37,57.7],[196.49,38.15]],[[220.93,81.93],[227.23,86.5]],[[150.61,17.93],[158.87,13.24],[160.68,17.46],[166.17,24.27],[167.05,28.3],[166.54,32.95],[163.19,32.4],[153.94,35.78],[148.27,40.39],[143.53,34.93],[144.77,35.69],[138.53,30.47],[138,23.42],[137.67,25.25],[138.74,21.48],[148.33,15.63],[151.13,12.78]]]], // damma 90/10 text=يؤم raw=يؤم
      ["يوم", [[[47.84,38.88],[45.14,68.84],[40.23,88.27],[19.19,80.18]],[[243.56,84.02],[249.2,85.63]],[[49.97,11.49],[58.32,13.41],[65.76,13.86],[68.6,17.79],[66.49,22.11],[64.85,33.14],[64.05,35.51],[55.38,37.19],[52.48,38.61],[44.34,39.32],[38.45,33.73],[35.4,32.67],[35.93,25.1],[36.1,20.73],[41.93,15.2],[45.74,10.58],[53.26,13.22]],[[133.14,7.53],[132.83,1.74],[140.04,-1.95],[140.62,3.28],[142.13,8.2],[147.49,5.68]],[[265.06,37.79],[252.25,64.05],[226.33,73.02],[206.41,57.97],[200.32,35.08]],[[218.92,84.9],[222.46,84.99]],[[156.39,14.21],[158.47,16.44],[163.01,21.19],[165.15,23.63],[167.09,31.14],[165.69,32.78],[162.23,38.5],[160.44,37.76],[154.75,40.62],[147.06,41.43],[145.69,36.94],[141.01,34.95],[142.6,27.65],[140.05,23.05],[143.64,21.4],[149.55,16.91],[157.89,13.54]],[[156.78,39.72],[178.92,56.67],[154.47,84.81],[116.45,79.69],[106.03,64.38]]]], // damma 90/20 text=يؤم raw=يؤم
      ["وتر", [[[57.14,24.36],[43.04,49.63],[24.72,67.6],[9.01,56.85]],[[198.35,27.68],[213.22,43],[196.25,61.67],[167.68,61.98],[158.53,45.77]],[[119.56,12.62],[120.99,17.9]],[[135.72,29.57],[129.16,49.62],[105.47,58.19],[88.92,46.12],[86.25,30.84]],[[102.47,11.52],[106.41,19.06]],[[196.17,10.54],[198.26,13.33],[204.27,15.53],[204.3,19.44],[208.44,19.38],[204.73,23.3],[202.29,27.1],[202.11,29.2],[198.11,30.14],[190.8,28.48],[188.27,29.12],[185.91,26.56],[184.07,20.57],[187.72,19.54],[191.37,15.42],[194.86,11.85],[197.65,12.8]],[[181.91,1.8],[182.2,1.48],[186.51,-4.56],[191.14,-0.91],[188.52,2.06],[192.82,6.05]]]], // damma 72/20 text=وتر raw=ؤتر
      ["مجموع", [[[194.77,33.45],[198.54,38.85]],[[91.04,11.16],[93.22,10.91],[95.84,12.24],[99.96,15.27],[101.63,15.97],[99.16,20.27],[97.63,21.42],[94.59,23.86],[91.71,24.52],[88.63,23.32],[87.23,20.41],[84.21,17.64],[83.16,15.95],[82.31,12.84],[85.35,10.98],[87.8,9.22],[91.42,9.75]],[[79.93,2.16],[78.87,-1.79],[81.42,-3.19],[85.09,-0.47],[82.66,3.87],[86.74,2.25]],[[93.75,22.8],[103.74,34.35],[90.18,48.6],[72.13,48.5],[62.99,35.06]],[[38.88,13.52],[22.62,10.49],[18.24,21.17],[30.29,27.38],[39.76,28.75],[36.25,43.46],[23.83,47.1],[9.78,45.34]],[[140.02,21.46],[138.72,41.11],[136.36,50.77],[124.94,46.91]],[[256.45,7],[261.65,7.86],[262.73,8.79],[264.04,10.72],[267.12,13.04],[263.82,18.91],[261.46,21.56],[258.54,22.39],[255.04,23.05],[251.49,21.15],[252.31,18.7],[248.75,16.82],[247.58,15.58],[249.36,9.93],[249.52,9.52],[255.12,7.62],[256.14,7.2]],[[255.62,19.93],[253.49,41.29],[248.48,48.97],[239.48,45.5]],[[218.61,13.13],[198.39,10.53],[186.04,21.72],[215.55,27.57],[213.37,45.31],[196.21,54.93],[179.56,44.96]],[[143.07,5.2],[146.27,7.29],[150.87,8.47],[150.71,12.75],[151.3,14.71],[152.25,15.3],[149.24,20.56],[145.42,20.41],[141.18,21.65],[138.39,21.62],[136.25,19.15],[136.42,16.66],[134.34,12.79],[136.1,10.08],[138.34,10.61],[138.46,7.29],[142.11,7.29]]]], // damma 54/18 text=مجموع raw=مجمؤع
      ["يوم", [[[273.24,41.18],[259.04,69.79],[227.44,76.49],[208.28,63.86],[202.05,38.5]],[[244.57,87.98],[252.66,93.05]],[[51.61,11.69],[59.24,9.63],[59.81,14.87],[63.73,22.24],[66.1,23.99],[64.84,30.05],[62.94,35.15],[55.61,38.14],[48.58,36.12],[45.19,39.02],[41.86,36.48],[36.25,27.04],[35.76,24.93],[35.07,18.98],[42.92,14.96],[46.99,11.09],[53.38,14.32]],[[222.17,84.32],[228.37,88.16]],[[151.12,15.87],[154.78,13.1],[158.68,17.78],[165.14,20.06],[162.23,27.94],[163.43,33.38],[161.03,33.09],[158.06,39.74],[148.8,41.47],[143.72,35.11],[140.38,34.21],[137.42,29.93],[137.97,26.97],[137.01,22.57],[139.47,20.57],[149.03,15.31],[152.67,15.37]],[[145.56,0.85],[141.8,3.74],[140.53,7.59],[138.68,6.49],[137.06,6.84],[135.82,7.08],[133.25,-0.39],[133.05,-0.2],[135.62,0.75],[140.87,0.17],[142.53,0.58],[143.05,-2.32],[141.85,-0.42]],[[153.57,37.85],[170.6,53.28],[152.49,77.44],[119.51,75.7],[104.09,57.16]],[[47.8,35.57],[42.58,70.57],[35.46,86.39],[19.11,82.96]]]], // sukun 90/1 text=يؤم raw=يؤم
      ["وتر", [[[142.56,0.53],[143.3,3.66],[143.75,2.52],[138.79,2.88],[138.49,2.63],[139.56,3.78],[137.62,3.26],[136.18,1.78],[138.98,0.66],[139.98,-0.21],[143.09,-2.19],[141.47,-0.8],[144.23,1.31]],[[90.11,10.73],[94.4,12.21]],[[105.79,25.17],[99.63,39.86],[80.97,48.33],[66.87,36.77],[62.68,23.99]],[[148.95,21.47],[159.92,35.42],[148.76,49.1],[126.11,47.26],[120.33,36.97]],[[43,19.41],[34.79,37],[18.46,53.7],[7.55,44.82]],[[147.44,8.16],[153.01,8.83],[156.02,9.92],[155.6,13.36],[158.3,18.19],[154.92,18.09],[155.14,23.31],[152.84,23.97],[147.68,25.34],[144.44,24.78],[144.26,19.99],[139.86,20.51],[140.15,18.2],[140.35,13.14],[142.36,11.74],[145.9,10.96],[149.37,10.46]],[[75.99,12.66],[81.02,14.74]]]], // sukun 54/8 text=وتر raw=ؤتر
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} small-loop-mark text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} small-loop-mark raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: خطافات همزة كاملة الحجم تبقى، ويوم بلا علامة */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ['دوائر', 'رئيس', 'سؤال', 'طائر', 'وسائل', 'مؤشر', 'يوم'])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} small-loop-mark guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync('arabic waw loop is not a diacritic by width guard', async () => {
    /* حلقة و حين تنكمش بارتفاعها إلى حجم علامة تشكيل (≤0.26
       من ارتفاع الكلمة المرجعي) وعرضها 0.24–0.30 منه كانت
       تُحذف كضمة فوق ذيلها لأن حارس الحلقة المغلقة في
       isMarkSize يشترط عرضًا يتجاوز 0.3، فيُقرأ الذيل وحده ن
       (قياس 30×3: عوامل عنامل ودوال دنال وطاولة طانلة، كلٌّ
       89/90 نصًا وخامًا؛ العنقود وحده بلا سياق الكلمة يُقرأ و
       بمسافة 0.037). محاكاة اهتزاز ±3.5% وتباين حجم ±6%:
       حلقة و بحجم علامة في 78 من 10800 محاولة في 12 كلمة و،
       حدّ 0.3 يحمي 70 منها وحدّ 0.24 يحميها كلها، ولا يحمي
       ضمة ولا سكون واحدة من 3600 محاولة لكلٍّ فوق و (عرض
       السكون أقصاه 0.211 من الارتفاع المرجعي، والضمة ذات
       الطرفين المتقاربين دون 0.1 عرضها ≤0.22). حدّ صريح:
       حلقة و منكمشة العرض دون 0.24 قد تُحذف كعلامة، وسكون
       بعرض يتجاوز 0.24 تُحمى فتبقى وتُقرأ حرفًا */
    const cases = [
      ["عوامل", [[[-375.46,1.13],[-375.03,60.48],[-390.54,86.75],[-357.24,86.15],[-343.4,57.49]],[[-279.39,35.21],[-282.64,68.79],[-292.8,85.23],[-309.72,85.54]],[[-274.3,9.88],[-273.11,11.55],[-263.58,14.1],[-262.78,22.86],[-264.09,25.18],[-263.06,27.19],[-265.37,35.11],[-269.75,37.31],[-274.04,35.72],[-280.15,39.21],[-288.67,33.06],[-290.17,31.32],[-291.15,24.61],[-291.02,20.28],[-284.64,14.81],[-283.76,10.13],[-277.47,8.64]],[[-80.11,17.4],[-78.82,13.18],[-73.2,15.39],[-72.82,20.63],[-70.82,28.59],[-69.15,31.35],[-72.97,32.26],[-77.9,33.29],[-81.52,34.21],[-89.37,36.01],[-89.69,36.02],[-94.72,30.85],[-94.18,23.56],[-94.54,21.82],[-91.46,19.38],[-88.62,13.48],[-81.29,15.39]],[[-183.69,1.09],[-184.07,47.49],[-187.74,89.67]],[[19.14,21.56],[-4.78,15.99],[-11.73,37.32],[5.26,45.67],[21.18,53.3],[19.63,74.48],[-7,84.38],[-32.44,80.66]],[[-80.52,33.29],[-64.05,50.25],[-79.69,78.39],[-114.9,75.06],[-124.66,58.12]]]], // 90/14 text=عنامل raw=عنامل
      ["دوال", [[[-166.4,0.58],[-171.52,34.48],[-179.37,45.63],[-156.42,45.56],[-149.96,32.04]],[[-109.01,0.76],[-112.3,25.82],[-114.19,51.74]],[[-47.09,20.51],[-37.77,32.86],[-50.13,48.12],[-70.69,43.46],[-78.04,32.98]],[[13.88,14.3],[-1.66,17.02],[-10.78,30.85],[-5.45,43.6],[18.28,44.35]],[[-50.72,9.57],[-46.98,11.02],[-45.58,10.58],[-43.78,14.79],[-41.63,13.71],[-43.13,18.3],[-44.8,18.6],[-45.03,22.02],[-50.13,21.39],[-54.21,20.4],[-56.61,18.88],[-56.81,17.47],[-55.53,15.38],[-55.68,11.13],[-53.97,9.14],[-51.34,10.09],[-51,9.61]]]], // 54/1 text=دنال raw=دنال
      ["طاولة", [[[-69.41,4.65],[-72.68,36.34],[-75.23,72.6]],[[-139.71,29.55],[-123.44,45.82],[-142.51,66.47],[-170.48,59.61],[-176.62,44.76]],[[-312.33,7.4],[-310.3,10.25]],[[-309.39,33.74],[-295.67,31.52],[-299.39,44.9],[-305.81,45.66]],[[-220.94,2.32],[-225.92,47.42],[-238.65,65.27],[-208.17,60.82],[-200.49,39.94]],[[-296.9,3.93],[-290.96,9.3]],[[27.64,39.16],[16.51,60.15],[-15.79,62.76],[-27.82,39.16],[30.51,39.65]],[[-142.34,13.53],[-137.39,13.97],[-132.35,16.36],[-132.83,17.02],[-131.83,22.16],[-133.87,27.32],[-133.62,25.89],[-139.49,27.82],[-140.37,28.44],[-143.23,29.81],[-151.12,28.63],[-149.44,26.56],[-151.93,23.36],[-149.81,18.5],[-148.3,13.34],[-143.11,14.68],[-141.47,13.94]],[[-301.73,14.47],[-298.09,14.28],[-292.81,17.33],[-286.73,26.17],[-281.71,29.15],[-282.26,36.77],[-285.08,46.75],[-288.97,52.39],[-291.97,57.27],[-295.59,56.89],[-300.92,59.97],[-310.87,61.26],[-314.69,58.06],[-317.88,52.84],[-322.14,46.54],[-322.04,36.8],[-319.79,29.86],[-320.7,23.95],[-313.28,21.38],[-307.11,16.62],[-300.98,12.77]],[[-0.53,2.34],[0.62,44.75]]]], // 72/13 text=طانلة raw=طانلة
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} waw-loop text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} waw-loop raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: كلمات ن بنقطتها وكلمات و كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ['نصف', 'منوال', 'انحراف', 'تناسب', 'ناتج', 'دوران',
        'يوم', 'وتر', 'مجموع', 'عوامل'])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} waw-loop guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic word boundary uses half center-offset correction", async () => {
    /* كاتب يضع الحرف بصندوقه المرئي في خانته (مراكز منتظمة) لا بأصل
       قالب غير مرئي: تصحيح إزاحة المركز كاملًا يخترع تأرجحًا
       ±0.15 من المقياس في التباعد (ر→ك +0.15، ل→ض −0.12) فينقسم
       مركز/انعكاس/دالة كذبًا ويضيع فاصل طول ضلع وحاصل الضرب
       (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3: مركز 81/90 نصًا،
       طول ضلع بفجوة 0.45 عند 18/90، حاصل الضرب بفجوة 0.35 عند
       27/90). محاكاة تباعد مراكز على القاموس والعبارات بالنموذجين:
       التصحيح الكامل كلمات 17356/17370 وعبارات 1935/2160 بصندوق
       الحرف وكامل بأصل القالب، ونصف التصحيح كلمات كاملة في
       النموذجين وعبارات 2109 و2159. حدّ صريح: فاصل أضيق من 0.35
       من المقياس أو كاتب يضع الحروف بحوافها فقط قد يضيع فاصل
       كلماته، وتباعد حروف غير منتظم أصلًا خارج الشريحة */
    const cases = [
      ["مركز", [[[88.87,17.43],[74.32,29.45],[90.35,38.31]],[[200.39,6.06],[206.25,9.92],[206.09,9.97],[207.88,10.82],[210.48,15.61],[209,17.82],[208.29,22.01],[205.31,21.69],[202.28,25.22],[199.39,24.15],[196.77,19.55],[194.91,17.15],[190.84,15.68],[194.94,13.68],[196.74,11.65],[196.78,9.22],[200.35,7.12]],[[69.07,2.79],[71.1,48.94],[97.2,50.01]],[[28.18,9.14],[30.05,11.22]],[[42.93,21.03],[32.91,36.21],[19.4,50.15],[10.21,42.03]],[[158.35,20.78],[148.34,36.85],[132.39,49.78],[123.7,42.07]],[[198.11,23.9],[198.59,41.42],[193.95,51.71],[182.27,49.67]]]], // 54/8 text=مر كز raw=مر كز
      ["انعكاس", [[[275.59,16.07],[272.77,36],[256.8,50.07],[241.88,47.72],[232.89,28.49]],[[125.84,1.35],[125.17,48.3],[153.36,50]],[[145.04,18.89],[132.4,28.83],[146.88,37.57]],[[312.07,2.19],[308.22,26.38],[307.44,50.81]],[[212.08,12.85],[194.75,10.97],[188.35,21.79],[202.03,27.56],[214.85,28.48],[211.33,46.19],[196.91,50.63],[181.44,44.57]],[[46.22,24.03],[38.82,23.21],[36.91,14.44],[29.29,25.02],[23.37,23.1],[21.52,16.09],[15.37,22.1],[9.12,23.29],[8.75,38.4],[21.62,49.62],[37.78,48.93],[47.65,37.37]],[[250.45,24.56],[254.7,27.19]],[[83.56,2.16],[83.11,25.43],[80.96,51.76]]]], // 54/23 text=انع كاس raw=انع كاس
      ["دالة", [[[143.55,3.05],[140.59,25.9],[139.98,51.06]],[[23.79,24.79],[29.48,24.07],[31.25,34.81],[25.03,32.24]],[[17.93,7],[23.77,7.29]],[[81.99,3.95],[77.75,37.63],[68.58,47.85],[90.08,47.77],[98.16,34.63]],[[28.18,11.39],[32.82,12.18],[34.79,14.82],[37.69,17.85],[39.02,23.85],[40.57,28.22],[39,33.11],[36.47,36.29],[35.53,41.33],[30.58,43.58],[25.14,43.61],[22.15,43.99],[20.08,39.93],[16.19,38.55],[13.49,34.07],[13.82,28.62],[14.88,24.07],[15.45,19.25],[17.85,14.25],[21.94,13.43],[25.14,10.1]],[[205.32,13.59],[187.43,18.11],[179.96,32.31],[185.99,45.11],[212.31,46.96]],[[32.73,4.51],[32.84,8.01]]]], // 54/0 text=دا لة raw=دا لة
      ["طول ضلع", [[[354.02,31.6],[348.04,42.95],[324.64,43.35],[314.96,29.47],[354.52,28.33]],[[286.02,6.46],[289.65,7.24],[293.78,8.49],[294.44,12.08],[296.4,15.33],[295.21,17.84],[292.76,21.44],[288.62,23.27],[284.87,23.67],[285.03,21.11],[278.92,20.18],[277.02,17.32],[276.55,14.91],[280.19,11.54],[281.17,9.01],[282.7,7.02],[286.93,6.75]],[[154.61,17.32],[136.1,15.32],[129.54,24.96],[137.68,33.39],[152.6,31.24],[161.34,37.89],[146.66,50.26],[126.6,50.51],[119.57,38.94]],[[40.47,11.42],[25.94,10.86],[17.97,20.03],[32.11,28.8],[44.4,31.03],[40.41,46.39],[26.38,52.59],[10,47.85]],[[332.69,2.23],[336.01,32.04]],[[217.56,-0.47],[214.46,39.1],[205.14,52.75],[230.35,49.18],[235.28,34.38]],[[141.99,1.63],[143.99,4.84]],[[80.68,4.08],[76.37,37.01],[70.71,48.41],[90.11,47.87],[98.51,35.2]],[[288.95,23.17],[297.35,35.69],[288.07,48.24],[264.34,46.22],[258.77,34.26]]]], // 54/0 gap0.45 text=طولضلع raw=طولضلع
      ["حاصل الضرب", [[[194.96,4.86],[190.93,37.6],[183.48,48.3],[204.62,50.25],[209.36,32.02]],[[24.25,49.56],[25.68,53.11]],[[45.5,24.22],[40.38,39.11],[22.38,45.52],[10.84,36.33],[6.97,20.97]],[[142.13,4.57],[145.2,5.68]],[[326.45,2.54],[322.36,38.32],[316.18,51.48],[336.93,50.79],[343.96,34.68]],[[100.96,20.8],[90.61,38.77],[75.88,49.49],[66.59,43.08]],[[153,17.21],[138.98,16.73],[131.4,25.67],[140.04,30.21],[153.25,31.56],[161.32,39.36],[145.4,49.59],[127.58,47.89],[121.14,38.99]],[[520.66,12.44],[498.16,9.31],[489.19,23.62],[513.51,24.19],[512.32,41.65],[493.97,50.09],[479.68,41.57]],[[397.66,18.31],[385.16,15.06],[377.93,26.18],[383.5,32.82],[397.54,28.27],[404.97,36.56],[393.21,49.93],[373.56,48.63],[367.51,40.77]],[[254.53,1.51],[252.3,26.77],[252.59,52.1]],[[444.52,1.79],[441.64,25.63],[439.79,51.14]]]], // 54/0 gap0.35 text=حاصلالضرب raw=حاصلالضرب
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} boundary text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} boundary raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة بأصل القالب: كلمات ل/و ومركز لا تنقسم */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["حلول", "جدول", "مركز", "طاولة", "دالة", "انعكاس"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} boundary guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic dictionary alt doubt stays in body family",
    async () => {
    /* شك البديل وحده (حرف واثق وبديل الجار قريب) كان يسرق كلمات
       صحيحة خارج القاموس لجار عابر لعائلة الجسم: غرب→ضرب في 76/90
       وجنوب→جيوب في 52/90 من اهتزاز ±3.5% وتباين حجم ±6% (30×3)
       وخامهما صحيح 90/90، لأن غ/ض ون/ي تتشابه مجموعات نقاطهما بعد
       التطبيع رغم اختلاف الجسمين. مسح كل تصحيح فعلي في القاموس
       والمرشحات (292 حدثًا): الإنقاذات العشرة كلها بشك الحرف نفسه
       (مسافته >0.055)، وشك البديل وحده لم ينتج إلا سرقات عجم/مسابل
       المقصودة (ع/ح وب/ي عائلتا جسم واحد) وغرب/جنوب العابرتين؛
       ومسافات البديل متداخلة (وسيط إنقاذ مسابل 0.063 أعلى من وسيط
       سرقة غرب 0.058) فلا عتبة تفصل. فشك البديل داخل عائلة الجسم
       الواحد فقط. حدّ صريح: خام مشوّه عبر عائلتين (ضرب قُرئت غرب)
       بحرف واثق لا يُنقذ بالبديل، ويبقى إنقاذه بشك الحرف نفسه */
    const cases = [
      ["غرب", [[[-114.62,49.42],[-112.65,54.21]],[[11.82,14.09],[-2.96,9.55],[-7.6,20.03],[5.04,27.93],[15,28.69],[13.87,43.74],[-2.67,51.35],[-14.57,43.65]],[[-38.18,19.35],[-47.42,39.55],[-62.12,52.16],[-76.01,42.89]],[[1.64,0.18],[2.46,3.43]],[[-92.18,22.39],[-99.99,38.17],[-118.11,43.47],[-131.36,34.25],[-133.72,22.65]]]], // 54/1 text=ضرب raw=غرب
      ["غرب", [[[-125.56,33.55],[-136.95,49.74],[-157.48,60.01],[-171.94,45.57],[-174.88,30.91]],[[-54.09,29.32],[-64.35,47.96],[-82.62,68.99],[-98.74,56.2]],[[2.86,3.69],[5.81,5.15]],[[17.54,19.78],[0.18,17.07],[-10.75,26.22],[3.61,35.39],[20.14,40.52],[14.2,55.39],[-1.96,67.23],[-18.24,61.21]],[[-156.04,65.06],[-149.48,69.76]]]], // 72/3 text=ضرب raw=غرب
      ["جنوب", [[[-103.13,24.18],[-92.37,32.75],[-105.26,49.42],[-127.8,46.68],[-133.45,34.14]],[[-4.09,33.26],[-2.02,36.85]],[[-170.61,50.16],[-170.63,50.94]],[[-150.4,24.16],[-157.53,38.04],[-174.46,45.36],[-186.96,34.29],[-190.04,24.19]],[[-35.14,16.85],[-37.89,36.44],[-52.19,50.96],[-70.13,46.04],[-75.26,29.55]],[[22.73,12.01],[0.65,9.25],[-11.19,21.18],[17.25,26.94],[13.92,42.99],[-3.29,52.91],[-21.83,45.3]],[[-105.07,9.1],[-100.69,8.89],[-99.89,9.78],[-97.02,13.21],[-96.25,15.57],[-96.98,16.63],[-97.63,19.43],[-100.05,21.45],[-106.4,23.49],[-109.5,21.82],[-109.86,22.57],[-113.09,16.7],[-111.73,15.61],[-111.01,12.07],[-109.63,10.3],[-107.35,8.59],[-104.56,8.87]],[[-60.23,24.2],[-56.47,28.22]]]], // 54/1 text=جيوب raw=جنوب
      ["جنوب", [[[31.58,23.56],[3.23,20.28],[-17.03,40.12],[23.37,42.04],[20.83,68.29],[-6.82,83.51],[-30.74,71.12]],[[-173.45,36.68],[-152.44,55.62],[-174.6,80.89],[-209.14,77.95],[-222.59,62.1]],[[-173.26,14.14],[-169.72,17.22],[-166.98,18.27],[-160.29,23.63],[-160.24,23.41],[-163.13,32.37],[-166.51,36.01],[-171.09,37.12],[-173.82,37.34],[-178.34,37.28],[-183.07,34.71],[-185.65,32.53],[-188.48,26.66],[-186.36,21.04],[-185.25,17.93],[-180.1,12.64],[-175.88,11.53]],[[-60.39,29.17],[-66.17,61.63],[-86.2,83.88],[-115.44,77.24],[-126.3,46.74]],[[-253.05,39.57],[-264.91,66.12],[-289.02,71.67],[-311.47,60.91],[-318.57,38.41]],[[-97.59,39.51],[-96.38,45.72]],[[-8.64,58.15],[-3.78,61.2]],[[-283.87,84.93],[-280.55,89.55]]]], // 90/5 text=جيوب raw=جنوب
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} theft text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} theft raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: إنقاذ عائلة الجسم كما هو، والجار القاموسي كما هو */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const [word, want] of [["عجم", "حجم"], ["مسابل", "مسائل"],
        ["ضرب", "ضرب"], ["جيوب", "جيوب"], ["حجم", "حجم"],
        ["مسائل", "مسائل"], ["غرب", "غرب"], ["جنوب", "جنوب"]])
      assert.strictEqual(H.recognizeArabicWord(drawWord(word)).text, want,
        `${word} family guard got ` +
        `${H.recognizeArabicWord(drawWord(word)).text}`);
  });
  await checkAsync("arabic phrase narrow gap splits by dictionary chain",
    async () => {
    /* فاصل ضيق 0.35 من المقياس في عبارة قصيرة (طول ضلع: 6 حروف):
       تباعد الحدّ هو الأقصى دائمًا لكن نسبته لوسيط التباعدات
       وسيطها 1.220 عند عتبة 1.22 تمامًا وأدناها 1.146 (قياس
       اهتزاز ±3.5% وتباين حجم ±6%، 30×3) فانقسمت 44/90 فقط،
       وحاصل الضرب 88/90. خفض العتبة إلى 1.14 مرفوض: أقصى نسبة
       تباعد داخل كلمات مفردة (قاموس+مرشحات، 41490 محاولة)
       تتجاوز 1.14 في 68 محاولة وتصل 1.192، وكاتب أصل القالب
       نسبته الداخلية تصل 1.16 أصلًا. فعند غياب أي فاصل هندسي
       يُختار قطع وحيد الشكل: شقّاه كلمتا قاموس (بتجريد ال) وتباعده
       الأقصى ونسبته فوق 1.10؛ لا كلمة مفردة في القاموس والمرشحات
       (461 كلمة) تتحلل هكذا. حدّ صريح: عبارة أحد شقيها خارج
       القاموس (الجذر التربيعي) أو حرفها مشوّه يمنع التحلل، وكلمة
       مفردة مركبة تتحلل لكلمتي قاموس بتباعد أقصى فوق 1.10 قد
       تنقسم، وفاصل دون 1.10 يبقى ملتصقًا */
    const cases = [
      ["طول ضلع",[[[710.69,283.88],[694.47,281.35],[690.02,289.8],[703.44,296.45],[712.07,300.12],[710.1,313.14],[697.77,318.91],[682.78,316.05]],[[1021.62,306.07],[1011.92,323.11],[989.41,322.06],[979.94,305.93],[1019.62,306.56]],[[823.31,293.14],[809.69,287],[800.89,298.82],[808.41,302.9],[823.55,301.16],[831.4,310.95],[815.78,323.46],[799.47,321.5],[790.38,311.88]],[[752.16,277.67],[747.08,309.68],[740.69,322.06],[762.31,322.56],[767.68,308.63]],[[884.08,274.75],[882.5,309.06],[870.64,324.55],[893.56,323.57],[902.56,309.09]],[[952.24,295.42],[962.96,305.11],[950.25,317.78],[931.02,315.05],[924.06,306.68]],[[809.69,277.07],[813.71,279.08]],[[998.65,279.28],[998.29,306.47]],[[951.92,279.6],[955.63,280.72],[958.1,281.31],[959.72,284.5],[958.57,289.62],[957.1,289.16],[957.53,291.26],[954.53,292.24],[949.42,295.01],[947.46,295.47],[944.89,293.68],[942.27,292.15],[944.27,286.32],[945.65,286.56],[947.47,282.15],[948.15,283.11],[952.39,282.33]]]], // 54/0 text=طولضلع raw=طولضلع
      ["طول ضلع",[[[812.05,277.93],[815.63,280.8]],[[752.4,277.01],[747.69,311.58],[739.08,322.67],[759.79,324.16],[767.6,306.96]],[[950.95,282.5],[954.37,282.83],[958.35,282.67],[959.75,283.59],[959.77,286.66],[958.63,291.56],[956.37,292.19],[954.63,294.13],[950.01,294.13],[949.15,293.02],[945.39,292.3],[945.56,292.1],[941.99,288.74],[945.62,284.54],[945.66,283.95],[948.64,282.94],[951.56,280.36]],[[997.65,277.14],[1000.57,307.45]],[[885.69,275.18],[881.25,309.19],[871.57,324.81],[895.12,325.35],[902.93,307.2]],[[950.25,292.73],[964.22,303.48],[952.65,318.18],[932.26,318.17],[924.19,304.91]],[[1018.99,307.24],[1012.94,321.48],[988.33,321.2],[981.57,304.76],[1020.97,304.84]],[[713.03,283],[694.86,279.29],[691.87,290.57],[702.29,294.82],[713.16,300.84],[708.84,311.58],[696.64,322.04],[681.35,315.33]],[[822.02,290.76],[810.2,287.22],[800.57,297.39],[809.83,306.26],[824.8,302.76],[831.73,311.42],[815.86,321.39],[799.47,321.31],[789.8,312.86]]]], // 54/2 text=طولضلع raw=طولضلع
      ["حاصل الضرب",[[[1029.19,275.25],[1000.4,274.47],[985.96,289.79],[1021.82,292.72],[1018.54,316.9],[995.68,328.82],[974.6,315.71]],[[590.78,270.11],[588.67,316.12],[577.41,331.1],[605.13,332.87],[617.49,312.02]],[[467.15,278.53],[457.29,303.96],[437.98,317.84],[423.5,312.08]],[[365.73,316.46],[372.04,318.87]],[[767.6,269.12],[767.49,311.79],[753.84,327.92],[781.85,328.99],[790.91,311.86]],[[925.81,265.93],[923.08,301.05],[920.44,332.91]],[[522.12,269.35],[522.89,274.53]],[[535.09,287.24],[516.8,282.58],[509.53,293.67],[517.74,308.01],[540.23,305.37],[547.91,316.15],[528.21,332.09],[502.28,329.81],[495.2,317.53]],[[675.19,265.29],[673.41,302.65],[671.46,335.19]],[[868.08,282.01],[845.71,275.63],[836.25,286.81],[848.61,299.35],[866.7,297.22],[875.58,308.43],[858.94,322.51],[831.45,320.64],[820.16,307.57]],[[400.57,278.69],[389.36,299.42],[365,306.93],[345.05,296.86],[341.55,276.75]]]], // 72/1 text=حاصلالضرب raw=حاصلالضرب
      ["حاصل الضرب",[[[397.56,282.46],[386.69,301.96],[364.06,307.71],[346.42,294.79],[340.63,281.83]],[[865.25,280.74],[843.35,279.61],[833.08,289.89],[846.33,296.57],[865.46,296.44],[874.28,304.86],[858.28,324.93],[831.97,318.39],[824.62,307.01]],[[1028.49,278.84],[998.4,273.63],[983.2,286.89],[1019.51,294.6],[1014.67,316.42],[993.76,324.8],[975.72,313.33]],[[522.62,269.8],[527.63,273.42]],[[675.13,267.89],[674.18,298.64],[671.65,329.97]],[[539.64,288.72],[518.16,286.18],[509.13,295.97],[517.74,305.92],[536.53,300.94],[550.88,314.94],[528.75,331.32],[503.86,330.23],[492.65,316.12]],[[365.85,317.45],[369.48,322.83]],[[467.89,281.96],[456.09,305.44],[438.23,318.26],[424.36,310.92]],[[924.53,267.45],[924.22,302.64],[921.13,330.6]],[[769.08,272.01],[768.18,314.86],[754.3,330.15],[783.65,332.31],[791.26,311.49]],[[594.63,269.12],[590.08,314.91],[577.53,328.33],[605.03,328.34],[613.82,312.02]]]], // 72/18 text=حاصلالضرب raw=حاصلالضرب
    ];
    for (const [phrase, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, phrase,
        `${phrase} chain text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, phrase,
        `${phrase} chain raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: طولضلع بتباعد منتظم بلا فجوة لا تنقسم، وكلمات
       مفردة كما هي، والعبارة بفاصل واسع كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const draw = (word, gapAt = -1, gap = 0) => {
      const out = [], size = 72, chars = [...word];
      let x = (chars.length - 1) * 1.05 * size;
      chars.forEach((ch, i) => {
        if (i === gapAt) x -= gap * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([px, py]) =>
            [x + px * size, py * size])));
        x -= 1.05 * size;
      });
      return out;
    };
    assert.strictEqual(H.recognizeArabicWord(draw("طولضلع")).text,
      "طولضلع", "even compound must not split");
    assert.strictEqual(H.recognizeArabicWord(draw("طولضلع", 3, 0.6)).text,
      "طول ضلع", "wide gap phrase guard");
    for (const w of ["حلول", "جدول", "مركز", "مستقيم", "حاصل", "ضلع"])
      assert.strictEqual(H.recognizeArabicWord(draw(w)).text, w,
        `${w} chain guard got ${H.recognizeArabicWord(draw(w)).text}`);
  });

  await checkAsync("arabic zaa dot clusters with its bowl", async () => {
    /* نقطة ظ منفردة فوق صحنها: فجوتها الرأسية الاسمية للصحن
       0.32 من مقياس الحرف (أكبر فجوة نقطة-جسم بين الحروف
       المنقّطة، وض نقطتها على 0.17) وعتبة التجميع 0.55×refH
       تساوي نحو 0.35 من المقياس، فهامشها أرقّ من اهتزاز
       ±3.5%: في لفظة فجوة النقطة للصحن 26.2 مقابل عتبة 25.4
       وفجوتها لعمود ظ الأفقي 14.9 مقابل عتبة 9.3 فانفصلت
       وقُرئت ؟ وبقي جسمها ط (لف؟طة)، وفي وعظ 25.7 مقابل 25.4
       (وع؟ط) — قياس اهتزاز ±3.5% وتباين حجم ±6% (30×3).
       نقل نقطة قالب ظ أقرب مرفوض: يغيّر مدخل القياس نفسه ولا
       يصلح نقطة مرسومة فعلًا في موضعها، وقالب ظ ثانٍ لا يصلح
       التجميع أصلًا. فالضربة النقطية (بعداها دون 0.16×refH)
       التي مركزها داخل النطاق الأفقي لجسم عريض تُلصق به حتى
       فجوة رأسية 0.75×refH. حدّ صريح: نقطة مرسومة فوق جسم
       حرف مجاور في كتابة شديدة الضيق قد تلتصق به، ونقطة
       مرسومة كبيرة (بعد يتجاوز 0.16×refH) تبقى على العتبة
       العامة */
    const cases = [
      ["لفظة",[[[163.06,208.02],[167.71,211.55]],[[276.93,242.74],[264.07,259.54],[233.66,260.84],[221.85,242.04],[274.54,241.79]],[[265.08,211.66],[268.04,215.61]],[[330.08,205.22],[337.36,210.4]],[[334.73,214.41],[339.53,215.09],[344.12,218.22],[345.88,221.5],[344.95,224.68],[346.36,225.95],[342.59,229.36],[341.69,233.22],[336.78,233.95],[328.55,232.23],[324.88,231.45],[326.6,226.21],[326.17,222.6],[324,219.57],[328.9,218.26],[331.1,216.82],[336.31,213.59]],[[396.62,205.36],[391.46,247.04],[383.37,263.99],[407.98,263.91],[417.27,242.75]],[[168.65,229.51],[180.78,233.78],[178.62,243.31],[167.03,244.8]],[[250.19,202.31],[246.55,239.67]],[[347.97,232.61],[341.34,252.66],[325.6,262.89],[305.37,246.97],[302.89,231.13]],[[178.63,208.05],[184.44,208.31]],[[174.54,216.32],[180.71,215.16],[182.58,221.97],[186.16,225.89],[189.04,229.56],[194.01,236.98],[192.59,241.47],[186.52,250.93],[182.35,252.13],[177.32,259.77],[172.9,259.58],[169.54,255.34],[160.84,255.24],[159.65,247.5],[155.42,244.78],[155.08,234.71],[153.26,230.76],[155.86,222.84],[160.89,220.53],[166.46,217.42],[173.65,215.27]]]],
      ["وعظ",[[[260.63,215.44],[264.93,215.81]],[[412.15,229.31],[427.18,244.4],[410.37,264.3],[385.6,263.57],[373.57,245.05]],[[341.7,218.36],[323.9,213.52],[314.22,229.18],[330.56,235.84],[345.14,241.81],[341.97,258.33],[320.92,266.71],[303.86,259.24]],[[411.92,215.22],[413.57,214.39],[416.93,216.46],[422.53,217.23],[419.9,222.3],[419.59,223.65],[419.65,226.69],[412.74,229.15],[410.06,230.4],[407.81,229.97],[401.3,230.82],[400.4,224.03],[400.72,221.6],[400.64,217.77],[404.71,215.04],[407.85,214.59],[409.93,213.88]],[[246.87,205.06],[246.16,241.25]],[[274.96,241.45],[264.13,257.73],[235.11,259.17],[224.62,242.04],[276.54,241.9]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} zaa dot text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} zaa dot raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: ط/ض/ص وأخوات ظ بصريًا كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const draw = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["طول", "طاولة", "مضلع", "ضلع", "صوت", "نظرية",
        "نظام", "متناظر", "لفظة", "وعظ"])
      assert.strictEqual(H.recognizeArabicWord(draw(w)).rawText, w,
        `${w} zaa guard got ${H.recognizeArabicWord(draw(w)).rawText}`);
  });

  await checkAsync("arabic haa/ain body by top-sample mean", async () => {
    /* ح/ع وخ/غ جسمان متشابهان في chamfer، والفارق البنيوي أن قوس
       ح العلوي يمتد يمينًا أبعد من عنقها بينما رأس ع أضيق من
       صحنها. المقياس القديم (أقصى يمين القوس ناقص أقصى يمين
       العنق، بعتبتين ومنطقة رمادية 0.02..0.05) كان يعتمد على
       نقطة مهتزة واحدة: في قياس اهتزاز ±3.5% وتباين حجم ±6%
       (30×3) كانت 12 من 20 خسارة حقيقية خلط ح/ع، وقيم المقياس
       في الفشل 0.035..0.056 للعائلتين معًا داخل المنطقة الرمادية
       أو بعدها خطأً (عين/طعام قُلبتا ح). متوسط أعلى 5 عينات
       يمينًا في كل نطاق يخفف اهتزاز النقطة الواحدة: توزيعه في
       72000 محاولة ح/خ وسيطه 0.093 وع/غ وسيطه ‎-0.108، وبعتبة
       واحدة 0.005 خطأ التصنيف الصرف 16/72000، ومحاكاة حروف
       معزولة 4800: القاعدة القديمة 3 أخطاء والجديدة 1. عتبة
       واحدة على المقياس القديم أسوأ (59 خطأ عند 0.025) ونسبة
       العرض/الارتفاع أسوأ (93) فمرفوضتان. لا قلب إلا وبديل
       الزوج قريب (0.02) كما كان. حدّ صريح: جسم ح انهار قوسه
       حتى صار متوسطه دون 0.005 (حديقة في القياس 0.0044) يبقى
       ع، وع مرسومة برأس عريض كقوس ح قد تُقلب ح */
    const cases = [
      ["مساحة",[[[361.68,36.02],[350.75,37.98],[346.34,20.9],[332.08,41.61],[322.21,38.85],[315.49,25.61],[305.61,38.31],[295.9,36.34],[295.4,66.13],[319.71,86.03],[348.6,83.93],[361.75,61.23]],[[168.64,23.62],[139.35,16.58],[122.9,41.1],[165.87,43.99],[159.1,71.68],[133.25,83.08],[108.01,69.68]],[[236.23,3.37],[230.11,47.17],[233.14,86.44]],[[432.31,10.21],[438.23,14.23],[441.31,15.19],[443.57,23.59],[446.04,28.86],[445.23,32.92],[439.52,34.36],[433.13,36.62],[429.09,39.86],[423.81,35.55],[417.03,37.88],[416.18,34.01],[417.78,23.69],[414.16,21.13],[422.59,19.97],[423.01,16.74],[432.45,10.28]],[[32.14,4.91],[38.43,10.5]],[[38.46,42.45],[53.86,38.67],[50.16,55.26],[41.04,55.61]],[[424.64,38.36],[421.35,67.06],[415.65,87.35],[402.33,81.97]],[[52.17,6.3],[58.8,7.63]],[[45.52,16.5],[55.45,22.8],[61.15,26.4],[67.66,30.49],[67.7,38.74],[69.77,44.23],[66.56,55.82],[65.01,63.83],[56.88,70.49],[50.41,70.89],[46.27,77.44],[38.15,72.82],[30.59,70.68],[25.62,66.49],[23.84,54.21],[19.86,46.43],[22.33,39.61],[24.43,33.31],[30.93,21.81],[35.36,22.93],[42.89,21.6]]]],
      ["فرع",[[[261.6,42],[259.68,63.48],[235.83,79.08],[212.71,62.7],[207.41,38.35]],[[166.95,30.86],[153.51,63.64],[125.55,87.46],[109.34,75.29]],[[246.51,6.53],[245.71,9.24]],[[249.65,14.67],[251.37,20.46],[259.78,20.31],[263.14,25.22],[259.74,31.37],[263.43,36.75],[260.87,41.67],[251.22,44.24],[245.61,42.5],[239.4,42.78],[235.11,37.43],[237.33,36.27],[235.15,31.52],[235.29,26.32],[236.55,18.14],[243.74,16.26],[247.89,19.76]],[[69.53,23.63],[44.62,19.52],[30.73,32.55],[55.66,42.31],[67.57,49],[64.87,70.58],[40.81,84.47],[17.78,74.01]]]],
      ["عين",[[[206.93,19.37],[184.36,17.31],[179.45,26.45],[195.59,33.91],[204.73,42.54],[203.47,57.85],[182.71,65.49],[167.66,60.24]],[[66.12,23.61],[61.57,49.66],[42.92,69.01],[19.92,65.17],[8.97,35.72]],[[99.42,68.03],[106.69,72.04]],[[33.51,31.5],[37.35,38.11]],[[117.19,67.7],[120.92,69.56]],[[141.4,30.05],[129.9,53.81],[108.81,58.98],[89.8,46.93],[81.46,29.21]]]],
      ["طعام",[[[86.13,2.69],[83.88,26.31],[83.09,53.14]],[[195.52,3.11],[195.04,33.28]],[[155.51,14.08],[138.3,10.79],[135.21,22.41],[143.89,25.59],[153.97,30.46],[150.79,41.76],[140.46,49.71],[126.23,45.12]],[[30.05,6.94],[34.54,6.94],[39.66,8.71],[41.38,10.74],[41.94,16.32],[40.21,18.36],[38.22,21.07],[34.2,23.74],[32.75,22.04],[28.15,22.2],[26.72,19.09],[23.45,18.52],[23.8,13.12],[23.42,13.07],[25.17,9.85],[28.6,7.68],[32.98,6.6]],[[215.7,31.36],[208.53,45.48],[185.96,45.02],[175.24,30.71],[217.41,32.12]],[[29.59,21.34],[27.97,43.86],[21.34,51.79],[11.68,49.95]]]],
      ["منحدر",[[[257.4,20.5],[253.82,43.58],[248.99,54.43],[238.67,50.75]],[[195.05,26.67],[195.61,27.57]],[[259.11,4.7],[260.82,7.88],[266.78,6.55],[268.66,10.44],[266.47,14.67],[268.88,19.34],[264.64,19.89],[260.96,21.56],[260.31,23.4],[254.25,20.81],[252.97,20],[250.34,16.44],[250.11,13.11],[248.64,10.96],[250.44,6.58],[255.76,8.36],[257.29,5.68]],[[42.4,21.7],[33.88,36.49],[20.28,49.11],[10.16,44.45]],[[158.33,12.79],[139.91,9.76],[129.42,24.4],[156.5,26.31],[153,41.58],[138.56,49.81],[121.65,43.23]],[[93.53,13.7],[74.88,17.05],[67.62,30.77],[73.88,45.47],[99.46,45.67]],[[217.66,18.01],[216.06,37.07],[202.12,47.56],[185.89,47.32],[175.85,27.44]]]],
      ["إحصائيات",[[[56.67,17.74],[57.11,20.45]],[[30.96,16.27],[36.11,20.04]],[[692.79,78.65],[704.76,64.36],[714.4,71.05],[706.26,79.97],[716.74,80.6]],[[268.76,39.87],[256.77,62.09],[225.93,70.98],[206.93,58.97],[199.97,39.96]],[[242.34,84.46],[245.96,88.24]],[[145.12,0.87],[141.11,46.79],[137.75,86.18]],[[316.23,27.23],[328.01,17.92],[342.98,19.95],[327.6,35.04],[345.36,31.37]],[[711.16,0.3],[708.09,32.69],[703.69,62.69]],[[642.47,25.22],[610.3,15.22],[593.87,39.08],[639.29,44.5],[635.35,74.36],[607.81,83.46],[577.05,69.35]],[[79.85,41.74],[67.96,64.66],[37.93,71.66],[17.55,59.27],[9.08,39.19]],[[366.59,42.63],[352.99,64.04],[325.4,76.89],[296.79,57.96],[294.01,34.98]],[[427.18,6.37],[419.12,42.91],[420.03,85.06]],[[534.77,31.8],[511.42,25.51],[499.08,42.95],[512.28,51.61],[537.84,51.08],[547.03,65.46],[526.43,85.43],[492.9,81.26],[488.11,67.76]],[[219.61,80.76],[224.51,85.64]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} haa/ain mean text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} haa/ain mean raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: عائلتا ح/ع وخ/غ كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const draw = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["حبر", "عبر", "خبر", "غرب", "جنوب", "عوامل",
        "طرح", "مساحة", "فرع", "عين", "حديقة", "طعام", "سبعة",
        "عشرون", "منحدر", "تعريفات", "إحصائيات", "غامض", "خلف",
        "حلول", "مجموع", "صعب"])
      assert.strictEqual(H.recognizeArabicWord(draw(w)).rawText, w,
        `${w} haa/ain mean guard got ${H.recognizeArabicWord(draw(w)).rawText}`);
  });
  await checkAsync("arabic hamza hook kept by bbox area over hamza body", async () => {
    /* خطاف همزة ئ فوق صحنها العاري كان يُحذف كتشكيل فيُقرأ الصحن
       وحده ب (محيط الدابرة): في قياس اهتزاز ±3.5% وتباين حجم ±6%
       (30×3) كل خسائر كلمات ئ/ؤ الـ14 من 2520 محاولة كانت ئ→ب،
       9 منها صُنّف الخطاف ضمة/سكون حلقية و5 تسطّح (نسبة عرضه
       لارتفاعه 2.28..2.80) فلم يدخل فحص الشكل أصلًا. الفارق
       البنيوي الحجم: الخطاف جزء من الحرف فمساحة صندوقه وسيطها
       0.066 من مربع ارتفاع الكلمة المرجعي (p5=0.047)، والضمة
       وسيطها 0.027 وp99=0.043 والسكون p99=0.037، ومحاكاة
       20000 محاولة لكل شكل الفتحة/الشدة p99 دون 0.041 بمقياس
       الارتفاع المرجعي نفسه. فخطاف فوق جسم حامل همزة (صحن عارٍ
       أو جسم و/م) مساحة صندوقه تتجاوز 0.055 من مربع الارتفاع
       المرجعي لا يُحذف: يحمي 11 من الخسائر الـ14 ولا يحمي ضمة
       ولا سكون واحدة من 540 محاولة علامات فوق و/م في القياس،
       وعتبة 0.04 تحمي 13 لكنها تحمي 10 علامات خطأً فمرفوضة،
       وطول المسار وحده لا يفصل (السكون حلقة طويلة المسار
       كالخطاف) وعرض الصندوق وحده لا يفصل (الضمة p95 عرضها
       0.26 من الارتفاع المرجعي كالخطاف). حدّ صريح: خطاف مرسوم
       صغيرًا كعلامة (مساحته دون 0.055، 3 من الخسائر الـ14)
       يبقى يُحذف إن صُنّف حلقيًا أو تسطّح، وضمة مرسومة بحجم
       خطاف كامل فوق و/م/صحن تُحمى فتُقرأ همزة خامًا ويعيدها
       القاموس في كلماته */
    const cases = [
      ["محيط الدائرة",[[[213.31,15.56],[187.54,7.57],[173.22,23.31],[204.91,30.58],[205.65,51.17],[182.79,62.04],[162.63,49.18]],[[269.54,7.02],[273.96,8.35],[275.43,11.41],[282.62,14.92],[281.21,17.98],[279.8,18.58],[277.86,22.77],[275.5,26.37],[266.77,29.65],[265.55,25.78],[259.14,23],[259.32,18.56],[258.74,15.19],[258.19,13.94],[262.15,6.69],[263.32,7.04],[269.91,7.41]],[[-393.19,22.99],[-387.6,12.64],[-374.06,19.74],[-384.01,28],[-371.84,23.72]],[[-546.1,9.77],[-542.78,10.9]],[[34.7,7.1],[37.8,45.58]],[[-224.44,15.36],[-244.46,22.53],[-256.82,39.43],[-249.62,57],[-214.22,59.15]],[[-542.57,35.11],[-529.66,34.19],[-533.84,48.17],[-541.92,48.33]],[[101.24,53.06],[103.81,53.85]],[[120.48,54.14],[122.79,53.78]],[[136.26,21.13],[129.83,39.67],[108.55,43.19],[87.8,31.87],[84.36,19.48]],[[-528.12,9.8],[-523.95,12.72]],[[-358.06,31.38],[-366.77,51.45],[-391.06,57.22],[-407.1,49.34],[-409.58,32.71]],[[263.7,25.17],[263.53,52.83],[255.93,66.37],[243.83,63.04]],[[-162.37,0.71],[-165.67,52.03],[-180.39,67.92],[-146.61,70.06],[-139.29,44.78]],[[62.85,43.3],[50.34,63.09],[20.43,65.79],[9.34,43.97],[60.98,42.13]],[[-308.7,3.39],[-312.68,37.38],[-311.76,67.22]],[[-537.64,17.87],[-530.43,17.2],[-523.78,21.66],[-518.24,26.55],[-518.14,34.62],[-514.36,39.26],[-515.62,49.66],[-521.97,56.17],[-525.33,60.46],[-532.55,60.18],[-537.79,63.88],[-541.05,64.07],[-545.64,56.51],[-553.63,55.89],[-557.4,47.29],[-557.85,42.19],[-555.71,34.52],[-550.22,27.48],[-549.29,21.43],[-540.58,19.07],[-535.81,16.99]],[[-439.38,13.29],[-449.87,38.64],[-467.17,57.3],[-485.66,46.7]],[[-79.25,4.13],[-83.87,35.08],[-83.33,69.53]]]],
      ["محيط الدائرة",[[[268.42,26.01],[261.66,52.69],[255.43,66.98],[243.72,63.03]],[[-309.84,3.77],[-311.4,34.36],[-311.46,68.83]],[[-535.93,18.46],[-532.58,18.79],[-522.73,24.57],[-522.01,28.29],[-515.85,34.7],[-517.87,39.29],[-516.58,45.87],[-521.92,55.92],[-524.69,59.83],[-530.57,61.2],[-534.89,62.24],[-544.4,61.43],[-548.78,58.1],[-552.94,56.12],[-555,45.76],[-554.24,42.69],[-553.17,33.03],[-550.07,29.67],[-549.01,23.19],[-540.92,19.73],[-536.23,20.52]],[[-223.12,11.43],[-243.31,21.01],[-258,38.47],[-252.38,57.82],[-213.03,58.33]],[[-80.37,5.65],[-85.12,36.85],[-87.41,68.98]],[[-545.09,10.7],[-541.74,10.64]],[[-528.62,9.93],[-523.52,12.79]],[[-542.84,34.31],[-532.6,37.3],[-532.75,49.36],[-538.62,49.67]],[[117.92,50.65],[122.9,55.52]],[[101.84,52.68],[105.63,53.73]],[[268.41,7.86],[271.9,9.08],[279.07,11.28],[282.23,13.27],[279.44,17.55],[280.02,19.38],[277.93,23.06],[271.77,28.36],[269.93,28.25],[265.42,25.83],[259.06,23.71],[258.41,21.03],[254.35,19.16],[257.97,15.11],[262.3,6.95],[264.68,9.36],[270.74,5.04]],[[64.01,44.72],[53.09,67.75],[24.03,65.75],[6.26,44.71],[65.54,43.31]],[[138.92,19.07],[130.24,36.81],[106.7,46.46],[85.78,32.38],[83.02,16.85]],[[34.55,4.01],[33.45,45.63]],[[-163.09,8.18],[-166.66,48.24],[-176.48,67.21],[-147.34,67.88],[-140.81,44.43]],[[-437.93,16.99],[-448.95,38.43],[-467.6,56.08],[-482.47,46.91]],[[-396.55,20.78],[-382.71,14.38],[-375.45,15.38],[-382.57,25.45],[-371.34,24.49]],[[-357.75,33.99],[-367.26,49.85],[-391.49,61.63],[-410.65,46.03],[-414.21,31.18]],[[212.13,12.1],[189.93,7.57],[172.23,24.76],[207.27,30.4],[203.92,50.89],[183.57,63.55],[160.54,50.82]]]],
      ["محيط الدائرة",[[[211.59,14.96],[188.51,6.66],[171.04,26.76],[208.07,26.49],[204.53,52.89],[180.51,63.4],[161.96,50.9]],[[-358.48,30.55],[-364.54,51.97],[-389.98,62.51],[-411.85,48.38],[-415.74,29.18]],[[-223.98,14.43],[-245.75,18.72],[-252.73,41.47],[-251.08,54.79],[-212.23,54.26]],[[37.07,6.51],[36.64,45.59]],[[-163.12,5.7],[-164.19,49.29],[-175.21,67.66],[-148.48,68.14],[-137.94,47.16]],[[-438.52,17.66],[-451.52,37.73],[-471.3,57.51],[-484.71,49.69]],[[-306.07,4],[-312.16,35.58],[-311.67,70.59]],[[101.22,54.08],[106.8,55.01]],[[-537.22,18.58],[-532.76,20.68],[-526.36,21.77],[-518.41,29.26],[-519.27,34.81],[-515.32,38.71],[-520.18,47.97],[-518.79,53.72],[-525.26,60.9],[-531,59.72],[-537.81,60.88],[-541.06,63.33],[-549.04,59.42],[-554.33,55.52],[-555.39,46.59],[-554.67,42.49],[-553.37,35.08],[-551.71,29.38],[-546.68,24.84],[-541.83,17.65],[-535.76,17.24]],[[-542.98,36.57],[-530.95,36.3],[-529.59,49.06],[-542.38,47.44]],[[267.49,27.07],[265.48,51.7],[256.81,66.86],[242.22,64.91]],[[117.66,51.35],[119.68,52.73]],[[138.15,19.96],[130.46,39.6],[106.47,43.53],[87.78,35.41],[84.82,16.31]],[[-395.24,18.33],[-386.66,13.99],[-373.02,18.69],[-385.22,26.73],[-370.68,22.86]],[[63.87,44.25],[49.89,61.94],[25.04,63.62],[9,42.67],[62.53,45.07]],[[-528.03,7.74],[-525.38,11.13]],[[270.74,7.13],[274.04,5.33],[278.09,8.81],[282.23,10.65],[281.85,15.89],[282.3,21.56],[275.65,23.94],[275.95,24.34],[269.06,24.97],[266.03,23.78],[259.61,21.54],[255.52,20.14],[254.5,14.72],[257.2,9.52],[261.18,5.96],[265.63,5.55],[267.36,5.75]],[[-546.23,8.01],[-542.08,11.07]],[[-81.98,4.05],[-86.03,35.87],[-83.54,67.99]]]],
      ["وسائل",[[[439.15,34.98],[453.44,53.7],[436.29,78.4],[402.21,74.87],[389.45,56.7]],[[42.54,5.29],[33.48,62.67],[21.78,81.4],[57.05,84.08],[65.6,55.2]],[[239.78,6.48],[234.4,48.33],[232.13,84.62]],[[361.61,29.33],[349.91,28.84],[343.65,16.28],[331.3,32.67],[318.15,28.57],[316.82,14.98],[306.26,33.13],[293.74,27.32],[295.09,54.34],[321.61,73.61],[347.99,72.55],[358.73,53.4]],[[177.77,42.18],[161.65,62.91],[130.94,72.71],[107.14,62.56],[102.5,40.09]],[[131.43,26.83],[136.46,14.67],[149.74,21.97],[141.84,29.66],[156.01,34.68]],[[437.32,11.94],[438.44,15.86],[443.85,19.46],[450.66,21.68],[446.94,21.55],[449.45,29.26],[444.24,33.57],[443.33,32.66],[437.2,33.68],[433.79,35.87],[424.17,35.11],[425.49,31.95],[423.34,26.05],[423.23,19.22],[428.56,16.3],[432.26,16.57],[434.24,11.46]]]],
      ["فئة",[[[148.26,11.9],[152.6,14.3],[154.46,15.9],[156.27,18.69],[155.83,20.35],[155.47,22.66],[155.3,26.67],[151.13,26.9],[149.96,26.66],[145.86,26.84],[143.26,26.38],[140.45,22.61],[139.97,20],[142,16.11],[143.86,16.42],[144.27,11.85],[147.47,12.81]],[[25.32,15.78],[32.46,14.25],[36.07,19.01],[36.46,22.34],[38.75,24.58],[42.27,31.05],[41.58,35.97],[37.59,40.53],[34.71,44.8],[31.94,47.21],[25.84,47.96],[23.64,44.55],[20.19,43.37],[15.03,39.23],[13.67,33.54],[12,29.66],[15,23.91],[15.86,22.82],[17.65,16.97],[23.45,16.27],[26.28,13.07]],[[32.28,9.52],[33.97,8.78]],[[144.84,7.08],[148.74,9.92]],[[158.16,24.45],[154.1,41.01],[139,47.14],[126.88,39.68],[124.69,25.1]],[[20.14,7.18],[22.3,10.74]],[[76.64,15.43],[82.95,12.46],[89.48,14.32],[85.75,19.45],[93.57,18.07]],[[102.05,25.68],[97.08,39.29],[81.66,42.48],[68.33,35.62],[65.63,23.32]],[[23.41,24.45],[31.93,25.08],[29.61,36.02],[23.41,34.71]]]],
      ["طائرة",[[[132.92,16.4],[120.38,38.92],[105.29,55.6],[89.8,47.35]],[[213.67,31.99],[204.17,51.26],[182.24,59.57],[164.9,49.22],[159.01,31.24]],[[180.81,24.31],[184.98,12.2],[197.35,19.23],[190.45,28.09],[196.21,25.09]],[[367.02,43.71],[355.03,66.52],[323.44,66.65],[310.69,43.68],[364.92,47.1]],[[23.77,7.78],[28.12,12.93]],[[265.02,3.21],[260,38.48],[259.53,69.57]],[[335.74,5],[338.85,45.58]],[[32.16,32.74],[40.58,32.46],[40.48,48.58],[29.93,49.58]],[[41.96,7.77],[47.18,13.53]],[[35.18,19.87],[40.8,21.26],[49.44,22.7],[50.57,26.38],[54.06,32],[53.64,42.93],[55.05,46.22],[53.16,54.18],[49.42,56.1],[43.92,60.15],[35.23,61.32],[32.5,62.35],[23.51,57.42],[19.41,52.61],[19.38,47.51],[19.19,39.96],[17.97,33.6],[22.11,29],[26.68,22.2],[27.73,17.16],[36.52,18.61]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.text, word,
        `${word} hamza hook area text got ${r.text} raw ${r.rawText}`);
      assert.strictEqual(r.rawText, word,
        `${word} hamza hook area raw got ${r.rawText}`);
    }
    /* حرّاس: علامات فوق و/م/ص تُحذف كما هي */
    const markCases = [
      ["يوم",[[[124.78,30.38],[138.21,44.4],[122,62.87],[93.63,59.12],[86.95,46.06]],[[214.93,16.61],[207.27,35.79],[180.49,45.47],[162.7,36.02],[159.15,14.26]],[[177.72,53.85],[179.34,54.97]],[[184.16,1.66],[181.85,-0.35],[188.17,-1.7],[192.74,-0.73],[187.87,2.06],[196.12,3.42]],[[123.02,9.37],[126.71,10.35],[128.32,14.25],[131.81,13.99],[133.93,22.06],[132.67,25.09],[131.45,26.76],[126.35,29.24],[123.32,29.46],[116.09,26.09],[116.85,24.27],[114.92,23.43],[113.86,20.88],[110.45,18.31],[113.32,14.22],[118.63,12.5],[122.64,10.76]],[[196.5,52.25],[196.57,57.28]],[[43.17,5.4],[45.48,3.37],[51.26,7.91],[53.91,9.2],[52.86,15.6],[51.91,21.54],[52.04,24.45],[46.49,24.29],[44.08,28.63],[39.64,28.27],[33.62,25.57],[33.02,19.05],[29.8,13.73],[32.62,12.1],[33.91,6.77],[37.9,3.32],[40.65,4.07]],[[37.32,25.55],[38.46,54.36],[28.94,65.96],[16.7,63.48]]]],
      ["وتر",[[[99.51,13.03],[105.59,17.59]],[[120.91,13.32],[120.52,16.94]],[[197.14,10.52],[204.1,9.94],[203.4,11.35],[207.25,14.22],[206.69,21.42],[209.6,24.6],[204.51,26.42],[203.75,28.5],[196.71,30.8],[191.58,27.43],[190.74,25.47],[186.39,23.53],[187.25,17.61],[185.87,16.05],[191.53,14.36],[194.75,12.68],[199.44,12.79]],[[198.2,29.36],[214.69,39.48],[197.67,59.15],[172.93,59.97],[159.84,43.58]],[[58.42,15.72],[48.51,41.24],[25.62,58.64],[13.31,50.42]],[[139.17,28.73],[131.43,49.16],[105.21,60.79],[89.85,48.85],[82.27,27.49]],[[193.06,1.61],[189.37,2.53],[188.56,3.82],[188.25,3.55],[185.99,7.77],[182.74,5.71],[181.16,3.21],[184.04,0.05],[186.25,-2.03],[188.76,-1.16],[189.92,-2.95],[191.05,-2.42],[190.92,1.16]]]],
      ["مجموع",[[[258.48,36.89],[259.35,39.52]],[[285.69,15.86],[262.35,11.54],[246.17,26.76],[280.06,27.09],[277.75,53.07],[257.41,60.2],[236.82,50.31]],[[337.86,0.98],[334.18,0.26],[337.03,-3.38],[343.3,2.5],[342.09,6.02],[348.42,7.36]],[[53.52,12.66],[34.84,7.91],[28.65,21.26],[40.25,31.43],[59.59,33.66],[54.79,52.41],[32.82,64.61],[16.15,58.74]],[[124.88,7.64],[126.49,10.97],[130.03,10.51],[133.68,14.88],[133.67,18.87],[135.19,21.64],[131.59,27.29],[125.7,27.53],[120.91,30.5],[116.87,26.05],[114.68,24.48],[114.49,23.78],[109.45,18.47],[113.52,13.29],[113.37,14.07],[117.55,8.15],[120.35,11.14]],[[346.04,7.76],[347.7,6.08],[354.69,11.01],[353.36,11.22],[358.28,17.27],[353.57,20.72],[352.32,22.74],[349.31,27.98],[343.88,25.06],[340.94,28.9],[334.32,23.83],[330.92,22.14],[333.46,14.73],[334.22,11.49],[338.23,8.92],[338.56,5.27],[342.4,6.84]],[[188.73,25.97],[186.49,51.66],[184.32,64.9],[169.28,60.48]],[[123.15,27.01],[139.23,42.25],[123.5,62.23],[92.12,58.55],[83.28,44]],[[193.98,5.69],[195.96,6.84],[201.11,6.87],[205.09,11.35],[204.16,14.6],[204.98,20.34],[201.43,22.39],[198.88,24.41],[191.36,25.88],[188.1,26.04],[185.55,23.63],[179.99,18.26],[180.24,17.44],[179.67,10.66],[184.2,7.52],[189.69,6.32],[195.31,8.26]],[[342.88,27.63],[336.33,54.14],[334.97,65.69],[318.94,63.22]]]],
      ["صوت",[[[123.69,9.94],[125.99,12.01],[128.84,11.1],[131.37,13.92],[130.89,19.27],[131.16,25.21],[126.81,23.96],[126.41,27.68],[123.27,29.58],[118.37,25.83],[112.42,26.25],[111.22,21.97],[110.49,21.59],[114.57,14.75],[115.61,12.16],[119.4,11.61],[121.74,10.44]],[[63.43,29.58],[50.93,51.34],[32.87,55.57],[12.25,46.03],[11.32,29.2]],[[43.97,13.77],[45.57,16.71]],[[202.99,14.99],[183.39,11.78],[175.32,26.18],[186.51,32.89],[202.14,30.59],[216.07,44.55],[195.11,56.65],[167.62,54.79],[158.61,44.88]],[[183.03,1.48],[181,-2.22],[187.52,-1.33],[192.31,-1.56],[191.57,3.73],[195.29,6.02]],[[26.84,11.7],[30.26,17.14]],[[121.01,26.88],[134.86,40.99],[123.81,63.43],[94.34,60.53],[85.12,46.3]]]],
    ];
    for (const [word, strokes] of markCases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} hamza hook area mark guard raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: ئ/ؤ وب/ي/ن كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const draw = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["مئة", "فئة", "طائرة", "وسائل", "رسائل", "مئات",
        "فئات", "قائمة", "رئيسي", "مسائل", "مؤشر", "سؤال", "بيت",
        "باب", "يوم", "وتر", "مجموع", "صوت", "بواب", "نور", "تين"])
      assert.strictEqual(H.recognizeArabicWord(draw(w)).rawText, w,
        `${w} hamza hook area guard got ${H.recognizeArabicWord(draw(w)).rawText}`);
  });
  await checkAsync("arabic dictionary doubt distance above jitter band",
    async () => {
    /* كلمة صحيحة خارج القاموس خامها صحيح كانت تُسرق لجار بمسافة
       حرف واحد لأن حرفها المختلف تجاوز عتبة الشك 0.055 باهتزاز
       ±3.5% وتباين حجم ±6% وحده (قياس 30×3، بذور 1359: أهل→أول
       5/90 ومسافة ه 0.0553..0.0589، وسماء→أسماء 2/90 ومسافة ء
       0.0575/0.0606، وصدر→صفر 1/90 ومسافة د 0.0671؛ الخام صحيح
       90/90 في الثلاث). إنقاذ الخام المشوّه فعلًا أبعد: زاوية
       قائمة خامها قابمة ومسافة ب 0.0782/0.0938 فتُصحَّح، ورفع
       العتبة إلى 0.08 يفقد إحداهما، واشتراط بديل الجار بمسافة
       ≤0.07 يفقدهما معًا (بديل ي 0.13/0.146) ولا يوقف سماء،
       واشتراط مجرد وجود البديل يبقي سرقتَي أهل لأن ؤ بديل ه
       وتطبيعها و، وإضافة الكلمات الثلاث للقاموس تغطية لا إصلاح
       بوابة. فعتبة شك المسافة 0.07 (كحدّ البديل القريب نفسه):
       تحفظ السرقات الثماني والإنقاذين، وقياس مستهدف عجم 90
       ومسابل 66 وقابمة 70 كما هي قبل/بعد. حدّ صريح: خام مشوّه
       حرفه المختلف مسافته بين 0.055 و0.07 وبديل جاره ليس قريبًا
       داخل عائلة جسمه لا يُنقذ، فهو لا يتميز عن كلمة صحيحة
       خارج القاموس اهتزّ حرفها، وسرقة بحرف تجاوز 0.07 بالاهتزاز
       وحده تبقى ممكنة */
    const cases = [["أهل", [[[-116.8, 2.6], [-118.3, 38.7], [-128.5, 50.6], [-108.3, 49.8], [-99.9, 33.5]], [[-55.1, 9.3], [-54.2, 11.7], [-49, 13.5], [-46.3, 16.3], [-44.2, 20.1], [-44.1, 25.8], [-43.9, 32.4], [-46.1, 37.6], [-49.8, 40.1], [-53, 41.2], [-57.2, 43], [-59.3, 44.3], [-64.6, 39.6], [-66.8, 35.8], [-71.4, 33.3], [-71.4, 27.3], [-68.6, 20.7], [-66.4, 16.3], [-64.3, 13.6], [-60.2, 10.2], [-55.6, 10.3]], [[-7.1, 9.9], [-2.3, 3], [6, 3.9], [-0.1, 13.4], [7.9, 14]], [[-59.7, 23.9], [-50.6, 21.7], [-55.4, 32.7], [-60, 31.2]], [[2.1, 16.2], [1.4, 32.2], [-0.2, 53.2]]]], ["أهل", [[[-57.3, 10.8], [-52.6, 13.3], [-49, 13.8], [-46.5, 18], [-42.9, 23.6], [-43.9, 25.9], [-44.3, 30.6], [-46.4, 35.8], [-46.5, 40.1], [-52.9, 43.3], [-57.2, 41.5], [-61.5, 40.6], [-63.5, 39.4], [-68, 35], [-68.5, 30.5], [-70.6, 26.9], [-69.7, 22.8], [-69.8, 17.9], [-65.2, 14.8], [-61.7, 12.4], [-55.9, 9.1]], [[-62.3, 23.9], [-51.3, 24.4], [-54.3, 31.4], [-61.5, 31.8]], [[1.3, 14.7], [-1.5, 32.4], [-0.9, 52.6]], [[-114.7, 2.4], [-118.6, 36.6], [-128, 52.1], [-106, 52.7], [-97.4, 33.4]], [[-9.1, 11.9], [-0.9, 0.8], [5.9, 4.8], [1.8, 11], [9.2, 13.6]]]], ["صدر", [[[12, 14.1], [-1, 9.1], [-11.1, 20.5], [-0.9, 24.6], [11.7, 25.7], [18.6, 30.8], [4.7, 43.3], [-11.3, 42.4], [-18, 34.2]], [[-94.5, 11], [-107.1, 30.1], [-120.6, 44.5], [-132.7, 34.5]], [[-47.9, 13.4], [-65.9, 17.5], [-73.8, 29.5], [-67, 41.1], [-40, 41.5]]]], ["سماء", [[[19.4, 18.8], [10.5, 19.3], [9.5, 9.8], [3.7, 19.4], [-3.5, 19.3], [-4.8, 7.6], [-15, 16.5], [-19.9, 17.5], [-19.9, 35.4], [-6.6, 43.6], [11.3, 42.9], [21.2, 32.8]], [[-53.6, 21.2], [-56.8, 39.5], [-62.3, 48.6], [-70, 47.6]], [[-113, 4.1], [-114.3, 26.2], [-115.8, 51.7]], [[-51.9, 2.8], [-49.9, 6.1], [-46.3, 6.6], [-42.4, 10], [-41.1, 12.7], [-44.4, 16.8], [-46.9, 16.5], [-48.6, 20.2], [-51.1, 21.6], [-54.7, 18.3], [-58.6, 16.2], [-60, 15.9], [-60.4, 13.2], [-59.9, 8], [-58.1, 7.5], [-54.6, 3.6], [-50.4, 3.2]], [[-182.6, 18.9], [-169.6, 13.1], [-161.1, 15.6], [-169.4, 26.1], [-159.7, 25.7], [-167.1, 36.2], [-178, 40.6]]]], ["سماء", [[[-51.6, 4.8], [-47.4, 4.2], [-45.1, 7.8], [-44.5, 9.3], [-45.1, 12.1], [-43.5, 15.2], [-47.9, 19.6], [-47.3, 21.9], [-52.9, 20.8], [-54.7, 18.6], [-59.7, 16.7], [-61.3, 16.5], [-62.8, 12.1], [-58.6, 9.3], [-59.8, 5.7], [-54.8, 6.4], [-51.9, 5.1]], [[-181.5, 19.4], [-172.3, 14.5], [-162, 16.2], [-167.6, 23.1], [-159.4, 26.7], [-166.3, 35.9], [-177.5, 40.1]], [[19.9, 19.2], [10.6, 18.2], [11.8, 10.2], [3.5, 16.8], [-3.6, 17.3], [-7.9, 7.2], [-14.5, 17.3], [-21.8, 17.1], [-18, 35.3], [-6.7, 45.8], [10.2, 42], [22.6, 31.6]], [[-112.6, 0.6], [-114.6, 26.6], [-114.6, 52]], [[-53.2, 19.5], [-54.6, 40.1], [-61.8, 48.5], [-69.9, 47.3]]]]];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} doubt-band raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} doubt-band text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس إنقاذ مهتزة: قابمة تُصحَّح قائمة كما هي (الأولى صار
       خامها قائمة نفسه بعد حماية خطاف ئ بتباعد طرفيه، والثانية
       ما زالت قابمة تُنقذ قاموسيًا) */
    const rescueCases = [[[[-230.1, 27.4], [-224, 27.3], [-221.9, 35.5], [-230.9, 35.7]], [[-466.9, 4.4], [-465.9, 5.6], [-463, 7.5], [-459.5, 7.9], [-459.1, 14.3], [-458.5, 13.9], [-461.3, 18.3], [-465.9, 20.5], [-468.6, 19.5], [-470.7, 21.7], [-473.6, 18], [-478, 16.8], [-477, 13.1], [-475.4, 10.9], [-476.1, 6.1], [-472, 3.9], [-466.8, 6.3]], [[-281.1, 20], [-283, 40.5], [-299.5, 52.6], [-313, 48.3], [-324.2, 29.1]], [[16.9, 19.8], [5.5, 34.9], [-5.1, 49.2], [-17.1, 40.2]], [[-228.3, 15.6], [-224.2, 15.8], [-218.8, 16.2], [-216.2, 19.8], [-212.9, 25.9], [-214.3, 31.4], [-214, 36.1], [-215.4, 41.3], [-216.8, 44.3], [-223.6, 45.9], [-227.8, 46.6], [-232.3, 46.9], [-236.9, 43.3], [-237.8, 38.7], [-241.6, 34.8], [-239.7, 31.6], [-241.3, 25.2], [-236.6, 20.5], [-235.6, 17.1], [-232, 16.6], [-225.6, 15.7]], [[-292.9, 0.6], [-293, 4.7]], [[-178, 38.7], [-174.8, 41.3]], [[-357.4, 0.2], [-360.6, 29.2], [-362.3, 54.2]], [[-56.1, 3.4], [-57, 26.8], [-57.3, 52.1]], [[-420.2, 15.4], [-416.9, 10.7], [-408.7, 12.1], [-413.7, 21.1], [-409.5, 19]], [[-523.3, 7.1], [-521.9, 10]], [[-164.4, 38.3], [-162.5, 41.5]], [[-469.4, 19], [-471.7, 39.6], [-477.1, 49.2], [-484.8, 48.1]], [[-535.2, 25.3], [-522.9, 24.8], [-524.7, 36.2], [-531.1, 36.4]], [[-529.8, 13.6], [-524.1, 12.2], [-519.6, 15.1], [-516.1, 19.1], [-515.9, 24.3], [-513.3, 31.2], [-513.8, 34.6], [-516.4, 40.8], [-519.6, 44.8], [-526.2, 46.1], [-529.6, 48.2], [-535, 46.9], [-538.5, 45.3], [-541, 42.3], [-543.5, 35], [-546.2, 28.9], [-543.4, 23.5], [-542.9, 18.7], [-539.2, 17], [-532.3, 12.7], [-527.7, 11.7]], [[-235.3, 7.1], [-233.2, 8.2]], [[-299.6, 8.9], [-296, 7.7], [-292.1, 10.1], [-290.4, 11.7], [-291.8, 13.4], [-291.7, 19.2], [-294, 20], [-294.3, 21], [-297.2, 23.1], [-303.3, 19.9], [-302.4, 20.8], [-307.7, 17.6], [-305.2, 14.8], [-304, 12.2], [-304.9, 11.7], [-300.8, 10], [-297.1, 8]], [[-395, 25.5], [-402, 37.6], [-418.2, 45.3], [-433, 34.4], [-436, 21.7]], [[-221.9, 6.5], [-217.5, 9.3]], [[1, 5.8], [2.7, 6.4]], [[-538.6, 5.8], [-535.8, 9]], [[-148.3, 15.4], [-156.6, 29.3], [-172.7, 34.4], [-186.8, 23.9], [-191.1, 13.8]], [[-309.1, 1.5], [-304.6, 2.5]], [[-106, 6.6], [-100.5, 7], [-99.3, 7.6], [-99.4, 12.5], [-97.5, 12.6], [-96.4, 15.8], [-100.7, 20.6], [-101.1, 19.1], [-103.7, 22.3], [-107.5, 18.9], [-109.6, 19.2], [-114.2, 15.1], [-115.3, 13.2], [-111.7, 11.8], [-109.3, 7.7], [-106.9, 9], [-106.1, 6.8]], [[-103.8, 18.9], [-93.9, 32.3], [-104.7, 47.6], [-127.4, 44.4], [-135, 34.6]]], [[[-91.1, 4.9], [-93.6, 47.9], [-95, 87.1]], [[-903.7, 22], [-898.7, 25.5], [-891.7, 29.6], [-884.6, 33.2], [-878.7, 41.7], [-879.4, 52], [-881.7, 62.3], [-887.2, 67.2], [-893.2, 73.6], [-896.2, 80.3], [-902, 79.7], [-912.4, 76.3], [-916.9, 74.9], [-925.4, 65.2], [-927.9, 59.1], [-928.9, 49.2], [-928.7, 43.7], [-924.6, 33.2], [-916.1, 25.5], [-910.5, 26.2], [-906.4, 25.5]], [[-369.1, 12.9], [-364.5, 16.1]], [[-914.6, 42.2], [-899.6, 44], [-896, 60.9], [-909.6, 57.1]], [[-802.2, 6.8], [-795.6, 9.8], [-789.3, 9], [-786.6, 12.4], [-789.4, 21.3], [-788.7, 24.5], [-791.9, 27.8], [-798.2, 31.7], [-801.9, 36.5], [-806.4, 31.8], [-815.4, 27.3], [-819.2, 27.5], [-815, 20.2], [-815.1, 16.1], [-812.6, 12.1], [-806.9, 6.9], [-803.9, 5.2]], [[-392.1, 13.2], [-388, 12.6]], [[-916.8, 13.3], [-913.1, 15]], [[3.4, 7.5], [6.9, 14.4]], [[-297.8, 66.2], [-294.2, 71.2]], [[-247.5, 22.9], [-262.1, 45.4], [-288.4, 55.4], [-309.7, 45.2], [-315.2, 22.9]], [[-171.7, 35.5], [-156.3, 49.6], [-177.3, 79], [-211, 72.1], [-220.5, 58.3]], [[25.6, 32.8], [13.7, 58.7], [-7.3, 78.1], [-28.5, 69.5]], [[-517.6, 17.1], [-518, 17.1], [-508.6, 18.5], [-507.7, 19.8], [-504.6, 26.3], [-505.2, 29.5], [-509.1, 31.1], [-512.1, 37.6], [-522.6, 34.3], [-526.9, 35], [-531.1, 34.3], [-534.8, 28.9], [-529.9, 24.2], [-531.3, 21.1], [-532.1, 17.5], [-524.9, 17.3], [-518.4, 14.7]], [[-538.9, 6.9], [-535.6, 4.5]], [[-271.7, 68.4], [-271.9, 66.6]], [[-512.1, 2.5], [-511.2, 9.2]], [[-723.4, 29.4], [-718.6, 19], [-701.8, 22.1], [-711.4, 29.9], [-700.9, 35.1]], [[-679.4, 41.5], [-695.8, 67.4], [-719.7, 70.7], [-745.2, 61.7], [-747.8, 36.9]], [[-491.7, 36.1], [-500, 67.1], [-517.5, 83.6], [-543.3, 82.5], [-560.4, 52.4]], [[-802.8, 33.7], [-812.5, 66.8], [-814.9, 84], [-832.5, 81.5]], [[-375.3, 22.4], [-371.1, 24.4], [-366.5, 28.5], [-360.2, 35], [-352.8, 41.6], [-356.2, 52.8], [-357.2, 62], [-359.2, 66.4], [-361.4, 72.9], [-370.6, 76.3], [-378.5, 80.6], [-387.1, 76.7], [-393.6, 74.2], [-396.7, 65.8], [-404.4, 57.4], [-405.7, 51.4], [-400.9, 41.7], [-399.6, 33.8], [-391.3, 30.3], [-385.7, 23.4], [-380.1, 24.8]], [[-616.6, 3.1], [-619.6, 43.4], [-624.1, 84.9]], [[-897.6, 14], [-894.3, 13.9]], [[-388.4, 43.1], [-370.4, 46.3], [-372.9, 62.1], [-382.8, 57.3]], [[-175.7, 12.3], [-171.2, 13.1], [-169.7, 14.2], [-163.1, 21.2], [-165.7, 27.8], [-162.4, 28], [-165.6, 33.6], [-171.5, 34.7], [-178.5, 34.4], [-180.9, 36.3], [-182.9, 30.3], [-190.2, 31.5], [-191.2, 27.4], [-189.8, 21.3], [-182.7, 17.9], [-182.8, 16.7], [-179.1, 14.6]]]];
    for (const [strokes, wantRaw] of rescueCases.map((s, i) =>
        [s, i ? "زاوية قابمة" : "زاوية قائمة"])) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, wantRaw,
        `doubt-band rescue raw got ${r.rawText}`);
      assert.strictEqual(r.text, "زاوية قائمة",
        `doubt-band rescue text got ${r.text}`);
    }
    /* حرّاس نظيفة: إنقاذ البديل القريب والجار القاموسي كما هما */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const [word, want] of [["عجم", "حجم"], ["مسابل", "مسائل"],
        ["قابمة", "قائمة"], ["أهل", "أهل"], ["صدر", "صدر"],
        ["سماء", "سماء"], ["أول", "أول"], ["صفر", "صفر"],
        ["أسماء", "أسماء"], ["أمل", "أمل"], ["أجل", "أجل"],
        ["حجم", "حجم"], ["مسائل", "مسائل"], ["قائمة", "قائمة"]])
      assert.strictEqual(H.recognizeArabicWord(drawWord(word)).text, want,
        `${word} doubt-band guard got ` +
        `${H.recognizeArabicWord(drawWord(word)).text}`);
  });
  await checkAsync("arabic open-body ain/haa not read as waw without loop",
    async () => {
    /* ع/ح جسم مفتوح بلا حلقة مغلقة كان يُقرأ و خامًا ونصًا تحت
       اهتزاز ±3.5% وتباين حجم ±6% (قياس 30×3، بذور 1459: تسارع
       89/90 خامها تسارو و@0.0448 وبديلها ع@0.0458، وعامل 89/90
       خامها وامل و@0.0478 وبديلها ح@0.0480 ثم ع@0.0488؛ ولا
       ينقذهما القاموس لأن شك البديل عبر عائلتين محظور وعامل
       يحجبها عوامل بمسافة حرف واحد أيضًا). الفارق البنيوي أن رأس
       و حلقة مغلقة (منفصلة أو في ضربة واحدة) وجسم ع/ح مفتوح:
       قياس حروف معزولة 100×3 لكل قالب، الحلقة موجودة في قوالب
       و الأربعة وؤ الأربعة 300/300 لكلٍّ وغائبة في ع وح وخ وغ
       0/300، وفجوة حلقة ع أدناها 0.387 وح 0.223 من عرض الجسم
       مقابل حدّ 0.16. قلب بالهامش وحده (بديل ع/ح ضمن 0.005)
       يسرق و عريضة الحلقة 7/300، وإضافة وع/وح لعائلات شك
       القاموس تنقذ تسارع وحدها وتبقي الخام خطأ. فعنقود قُرئ و
       وبديله ع/ح ضمن 0.02 ولا حلقة مغلقة في أي ضربة منه يُقرأ
       البديل، وقاعدة جسم ح/ع بعده تصحح بينهما. حدّ صريح: و
       مرسومة بحلقة مفتوحة فجوتها فوق 0.16 من عرضها وبديل ع/ح
       قريب قد تُقلب ع/ح، وع/ح مرسومة برأس حلقي مغلق تبقى و */
    const cases = [["تسارع", [[[248.8,23.2],[240.3,38.2],[224.6,44.2],[211.2,35.4],[207.6,20.7]],[[231.3,11.2],[234,14.2]],[[116,1],[111.5,26.2],[113.3,52.4]],[[12.1,10.2],[-0.2,8.9],[-5.1,17.7],[5.8,21.7],[15.2,27.3],[12.2,39.4],[-3.3,48.7],[-17.1,43.3]],[[74.5,9.1],[65.4,29.4],[49.1,43.1],[38.7,37.4]],[[219.3,9.3],[220.4,13.4]],[[190.1,16.7],[180.5,18.3],[181.3,9.9],[172,16.3],[163.5,15.9],[163.5,8.9],[158,19.3],[149.4,18.3],[149.2,35.5],[166.7,46],[181.2,41.8],[191.5,31.4]]]], ["عامل", [[[153.6,0],[151.6,37.4],[147.1,70.5]],[[-4.3,4.5],[-8.9,50.7],[-20.4,66.3],[8.4,68],[18.5,43.5]],[[82.3,8.2],[85.8,7.4],[91.3,9.3],[91.8,12.3],[91.2,14.9],[91.9,23],[88.6,22.7],[87.3,26.4],[82,26.8],[77.7,25.2],[75,22.3],[69.6,19.3],[68.8,15.5],[68.2,11.2],[73.3,9.4],[78.4,6.1],[80.5,4.7]],[[245.3,11.5],[223.7,11.2],[218.7,23],[235.1,28.8],[245.8,36.4],[242.3,54],[226.8,65.4],[204.1,56.1]],[[78,26.1],[74.6,50.3],[68.5,64.3],[56.4,59.4]]]]];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} open-body raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} open-body text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: و بكل قوالبها وؤ وع/ح وجيرانها كما هي */
    const drawTpl = tpl => {
      const size = 72;
      return tpl.map(pts => stroke(pts.map(([x, y]) =>
        [x * size, y * size])));
    };
    for (const ch of ["و", "ؤ", "ع", "ح", "خ", "غ"])
      for (const [c, tpl] of H.ARABIC_LETTER_TEMPLATES)
        if (c === ch)
          assert.strictEqual(
            H.recognizeArabicWord(drawTpl(tpl)).rawText, ch,
            `${ch} open-body template guard got ` +
            `${H.recognizeArabicWord(drawTpl(tpl)).rawText}`);
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["يوم", "وتر", "مجموع", "عوامل", "حواصل", "أول",
        "واصل", "حاصل", "ارتفاع", "أعداد", "عروض", "عبر", "حجم",
        "محيط", "تسارع", "عامل"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} open-body guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic hamza hook vs madda wave by mark end rise",
    async () => {
    /* خطاف أ وموجة آ فوق الألف يلتبسان في chamfer بهامش ضئيل تحت
       اهتزاز ±3.5% وتباين حجم ±6% (قياس 30×3، بذور 1559: أمتار
       89/90 خامها آمتار آ@0.031 وبديلها أ@0.0346، وأسئلة/أخماس/رأس
       خامها آ بهامش 0.0001..0.0022 يعيدها القاموس نصًا، وآحاد/آخر
       خامها أ بهامش 0.0022/0.0018؛ والقاموس لا ينقذ أمتار لأنها
       خارجه وتطبيع أ/آ واحد أصلًا فلا شك قاموسي يفرّق). الفارق
       البنيوي طرفا ضربة العلامة: خطاف أ طرفاه سفليان (نهايته عند
       بداية رأسه أو دونها) وموجة آ تنتهي أعلى بكثير من بدايتها.
       قياس حروف معزولة 200×3 لكل قالب من قوالب أ/آ الأربعة:
       (y البداية − y النهاية)/ارتفاع العلامة وسيطه أ −0.325
       (أقصاه 0.134) وآ +0.806 (p5=0.259)، وخلط أ↔آ الفعلي 15
       (أ→آ 7 وآ→أ 8). قلب بالميزة وحدها أخطاؤه 23/2400، وعدد
       انعكاسات الاتجاه الرأسي (موجة انعكاسان وخطاف واحد) أخطاؤه
       149/2400 فمرفوض، وبهامش بديل واسع 0.02 تسرق الميزة 19
       قراءة صحيحة فمرفوض أيضًا. فعنقود ضربتين قُرئ أ/آ وبديله
       الآخر ضمن 0.008 تُحسم قراءته بصعود طرف العلامة فوق 0.1 من
       ارتفاعها (محاكاة المعزولة: 15 قلبًا كلها صحيحة وصفر سرقة).
       حدّ صريح: علامة مرسومة بترتيب عكسي (من اليمين لليسار عكس
       القالب) تنقلب إشارة صعودها، وخطاف أ منتهٍ أعلى من بدايته
       بأكثر من 0.1 من ارتفاعه وبديل آ قريب قد يُقرأ آ، وموجة آ
       منهارة الطرف تبقى أ كما كانت */
    const cases = [["أمتار",[[[-72.6,25.2],[-74.8,54.9],[-81.1,65],[-93,62.7]],[[-122.9,28.9],[-135.9,52.8],[-156.5,58.9],[-175.8,48.3],[-181.8,28]],[[-279.1,17.2],[-294.3,40.1],[-313.1,56.7],[-325.2,49]],[[0.9,20.4],[2.2,42.5],[-1.6,65.9]],[[-12.5,11.7],[-3.8,6],[10.2,8.4],[0.4,14.7],[9.3,17.8]],[[-141.5,12.3],[-141,18.5]],[[-67,4.9],[-65,4.3],[-58.3,9.6],[-59.1,12.5],[-59,17.4],[-55.9,20],[-61.8,22.4],[-64.6,25.3],[-68.2,25.5],[-75.7,27.7],[-75.8,23.5],[-83.2,19.7],[-83.6,14.2],[-80.4,12.8],[-78.4,6.2],[-74.4,8.4],[-69.7,3.9]],[[-226.5,3.3],[-227.9,35.9],[-231,71.8]],[[-162,15],[-156.5,14.2]]]],["أسئلة",[[[-232.3,4.2],[-235.6,52.6],[-247.6,68.6],[-214.6,70.1],[-207.6,47.9]],[[-158.6,20.9],[-150.9,12.5],[-140,15.6],[-147.8,25.9],[-140.8,27.9]],[[-301.9,17.2],[-298,21.1],[-292.2,20.6],[-285.8,30.2],[-282.2,31.5],[-285.4,38.6],[-284.8,46.2],[-287.8,52],[-290.2,57.7],[-296.5,63.4],[-304.8,61.5],[-306.6,60.1],[-314.2,58.7],[-315.1,55.3],[-320.9,48.2],[-321.1,39.8],[-319.6,35.4],[-315.7,26.1],[-314.2,22.9],[-308,20.7],[-301.1,17.4]],[[4,19.3],[-0.3,43.1],[0.3,69]],[[-124.5,32.8],[-133.5,50],[-156.2,58.2],[-173.3,45.3],[-177.2,30.8]],[[-309.4,36.7],[-295,32.6],[-298.7,49.4],[-307,46.5]],[[-294.8,11.5],[-293.1,13.2]],[[-12.2,11.4],[-3.5,4.9],[9.9,5.9],[0.3,15.3],[11,14.4]],[[-49,24.3],[-60.3,25.9],[-61.9,13.8],[-71.9,22.3],[-84.2,23.1],[-82.6,11.7],[-91.5,26.5],[-98.5,22.4],[-97.3,43.6],[-81.3,58.1],[-61.8,55],[-51.9,40.4]],[[-313.1,10.3],[-308.4,14.3]]]],["أخماس",[[[-10.7,15.3],[-1.2,8.4],[7.9,11.7],[2,15.7],[11,16]],[[-275.4,24.8],[-286,23.9],[-289.4,14],[-301.1,23.4],[-308.4,25.3],[-311.4,11.9],[-320.8,23.5],[-327.6,22.1],[-328.7,46.4],[-306.6,57.5],[-286.9,56.6],[-274.2,39.5]],[[-224.1,2.6],[-228.8,37],[-230.5,71]],[[-147.4,24.7],[-151,55.1],[-159,68.8],[-170.7,64.1]],[[-49.1,15.8],[-76.8,13.4],[-89.7,29.9],[-53.5,36.8],[-56.5,60.3],[-81.6,72.8],[-103.5,60]],[[-145.3,5.3],[-142.1,6.4],[-135.4,6.7],[-131.9,14.6],[-134,16.8],[-131.7,18.7],[-136.2,23.2],[-139.6,27],[-144.5,25.8],[-152.2,25.8],[-153.8,24.3],[-154.9,21.3],[-155,14.7],[-158.6,10.2],[-154,8.3],[-147.6,8],[-142.6,4.1]],[[3.4,23.1],[0.8,45.8],[0.7,65.2]],[[-77.4,3.5],[-74.3,5.2]]]],["رأس",[[[18.1,10.4],[5.7,29.8],[-7.6,43.6],[-18.7,35.6]],[[-53.8,16.8],[-57.4,32.3],[-59,51.8]],[[-65.9,9.2],[-59.2,4.8],[-49.2,4.6],[-55.5,11.2],[-50.1,12.8]],[[-93.8,17.8],[-102.7,16.8],[-101.7,7.8],[-110.1,17.7],[-118.3,18.6],[-120.4,8.6],[-127.1,16.1],[-132.5,16.4],[-132,33.5],[-118.3,45.5],[-101.1,45.1],[-91.1,29.7]]]],["آحاد",[[[3.6,30.9],[-2.3,56.7],[-3.1,87.8]],[[-17.4,17.2],[-4.6,8],[5.3,18.3],[16.3,2.9]],[[-64.1,20.1],[-90.6,9.9],[-110.7,30],[-72.7,36.8],[-77.2,66.5],[-97.6,77.9],[-124.5,64.4]],[[-268,18.6],[-296.7,23.1],[-309.4,46.8],[-300.5,69.8],[-254.4,75.1]],[[-188.7,5.8],[-190.3,43.1],[-193.6,85.8]]]],["آخر",[[[1.3,15.3],[-0.9,33.5],[-0.2,49.1]],[[-37.1,13.2],[-57.7,12.6],[-67.3,22.9],[-44.1,26],[-45.8,43.2],[-60.3,52.1],[-76.6,43.8]],[[-58.4,2],[-58.4,3.2]],[[-97.7,13.3],[-105,29.4],[-118.8,44],[-131.6,35.1]],[[-9.1,10.9],[-3.8,5],[4.6,11.2],[8.8,2.1]]]]];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} hamza/madda raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} hamza/madda text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: كل قوالب أ/آ/إ معزولة وكلمات جارة كما هي */
    const drawTpl = tpl => {
      const size = 72;
      return tpl.map(pts => stroke(pts.map(([x, y]) =>
        [x * size, y * size])));
    };
    for (const ch of ["أ", "آ", "إ"])
      for (const [c, tpl] of H.ARABIC_LETTER_TEMPLATES)
        if (c === ch)
          assert.strictEqual(
            H.recognizeArabicWord(drawTpl(tpl)).rawText, ch,
            `${ch} hamza/madda template guard got ` +
            `${H.recognizeArabicWord(drawTpl(tpl)).rawText}`);
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["أرز", "آحاد", "آخر", "رأس", "أسئلة", "أخماس",
        "أمتار", "إجابة", "إزاحة", "أول", "أعداد", "أرقام", "أسماء",
        "إحصاء", "أقواس"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} hamza/madda guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
  });
  await checkAsync("arabic hamza hook kept by end span over bare bowl",
    async () => {
    /* خطاف ئ فوق صحن عارٍ كان يُحذف كتشكيل فيُقرأ ب (قياس اهتزاز
       ±3.5% وتباين حجم ±6%، 30×3، بذور 1659: 7 أحداث ئ→ب خامًا
       في 5040 خطافًا — زائد/قائمة/مثلث قائم يعيدها القاموس نصًا
       وذائع/مائل/عائل/محيط الدائرة خسائر نص). مساحة صندوق الخطاف
       في السبعة 0.036..0.051 من مربع الارتفاع المرجعي، دون حارس
       المساحة 0.055، فدخل فحص الشكل: 4 تسطّحت (نسبة عرض/ارتفاع
       2.27..3.03 ودورانها 15..34° فلا صفة خطاف أو فوق 2.8)
       و3 صُنّفت حلقية (دوران 3..84°). الفارق البنيوي طرفا
       الخطاف: بدايته أقصى يساره ونهايته أقصى يمينه فتباعدهما
       ≥ عرضه (1.00..1.05 في السبعة)، وطول مساره >1.5×عرضه
       (1.65..2.21)، وانعكاسات اتجاهه الرأسي ≤2، ومساحته فوق
       0.034. محاكاة 20000 محاولة لكل شكل بنفس الاهتزاز: القاعدة
       تحمي خطاف ئ/ؤ في 18978، ولا تحمي ضمة ولا سكونًا ولا فتحة
       واحدة، وتحمي شدة في 46 (0.23%) فقدت حدبتها الثانية؛
       وخفض المساحة إلى 0.032 يحمي 3 ضمات، ورفعها إلى 0.036
       يفقد زائد (0.0359) فمرفوضان، وحذف شرط المساحة يحمي 748
       ضمة فمرفوض، وطول مسار >1.4 يحمي 121 شدة فمرفوض.
       حدّ صريح: خطاف مساحته دون 0.034 أو طرفاه لا يمتدان بعرضه
       أو انعكاساته فوق 2 يبقى على فحص الشكل والحذف، وشدة فوق
       صحن/و/م فقدت حدبتها الثانية ومساحتها فوق 0.034 قد تُحمى
       فتُقرأ همزة خامًا، وخطاف منفصل العنقود عن صحنه لا تمسّه
       القاعدة */
    const cases = [["زائد",[[[190.7,1.4],[190.6,45],[183.6,89]],[[87,28.2],[96,19.2],[103.4,22.7],[97,31.8],[105.4,34.2]],[[314.1,32.2],[293.4,60.4],[273.9,83.2],[256.7,71.8]],[[123.7,38.1],[116.1,62.3],[92.4,75.2],[70.4,57.5],[61.2,39.7]],[[285,7.9],[290.2,10.7]],[[11.6,19],[-14.1,23.4],[-29.4,50.5],[-19,72],[29,71.8]]]],["ذائع",[[[164.2,3.1],[168.1,8.3]],[[14.4,11.3],[-1.7,8.5],[-6.9,17.6],[3.9,25.4],[15.9,25.4],[10.5,39.3],[-3.3,46],[-16.1,42.3]],[[179.2,16.8],[161.2,20.5],[152.1,34],[159.2,48],[185.7,50]],[[115.5,3.5],[111.9,29.3],[112.4,50.6]],[[50.2,14.6],[57.8,11.6],[63.4,13.4],[59.1,18.4],[66,17.6]],[[75.4,22.5],[68.2,37.8],[52.1,43.4],[40.6,34.7],[35,24.2]]]],["محيط الدائرة",[[[760.7,6.3],[767.8,8.5],[771,11.7],[771.1,12.3],[774.9,20],[770.4,23.8],[769,23.9],[765,26],[759.7,26.7],[757.4,24.6],[752.5,23.7],[751.2,22.1],[749.6,17.4],[752.6,13.7],[755.9,8.4],[759.4,10.3],[761.4,5.7]],[[285.6,14.9],[265.4,20.6],[255.9,38.7],[262.5,57.3],[295.1,56.7]],[[-27.7,17.8],[-20,21.1],[-12.3,23.8],[-9.8,29.3],[-9.5,35.4],[-8.6,39.3],[-9.9,44.7],[-9.8,52.9],[-12.2,55.8],[-21.3,61.9],[-27.3,59.5],[-31.1,60.7],[-37.9,56.6],[-41.6,53.2],[-44.6,45.2],[-43.9,41.1],[-40.7,32.9],[-40.4,26.4],[-36.4,21.6],[-31,18.4],[-27.6,21.1]],[[-31.7,34.7],[-21.8,35.9],[-22.9,47.2],[-27.3,45.1]],[[758.6,28.8],[758.6,51.7],[751.6,62.5],[736.7,61.1]],[[350.8,0.9],[346.1,51.5],[334.9,67.6],[362,70.5],[370.6,45.7]],[[115.3,19.4],[128,15.1],[137.4,14.9],[127.2,25],[139.9,24.1]],[[708.5,14],[679.5,8.2],[664.3,26.8],[700.1,30.8],[697.6,49.8],[673.3,61.7],[655.6,54.3]],[[71,14.8],[58.1,41.7],[39.5,57.8],[26.9,48.4]],[[203.9,5.2],[198.9,38.4],[199,66.9]],[[-36.4,11.5],[-33.2,11.9]],[[154.4,33.2],[143.5,51.2],[121.3,60.3],[103.8,48.5],[100.2,29.7]],[[612.2,54],[614.3,54.9]],[[430.4,2.8],[427.6,36.5],[427.8,71.6]],[[595.5,53.3],[596.7,52.8]],[[556.1,44],[543.7,65.3],[517.3,66.6],[504.3,44.7],[553,42.4]],[[-18.1,9.4],[-13.2,12.7]],[[529,7.7],[526.8,45.3]],[[632.5,16.3],[621.7,39.3],[602.4,44.2],[580.2,32.6],[580.6,16.5]]]],["مثلث قائم",[[[225.6,5.8],[226.3,10.6]],[[141.7,9],[142.9,9.5],[146.3,12.1],[150.1,12.1],[151.1,14.3],[148.2,17.3],[147.1,21.8],[146.4,20.6],[142.3,20.8],[139.5,19.7],[136,18.2],[134.1,18.6],[135,15.3],[134.6,13.5],[136,8.6],[140.3,10.6],[142.8,10.3]],[[248.1,27.3],[240.6,40.2],[222.5,45.6],[211.5,38.1],[207.7,26.3]],[[131.7,0.5],[132.3,2.8]],[[398.6,21.5],[396,39],[392.2,49.6],[382.3,49]],[[159.1,19.9],[155.9,38.1],[143.5,53.8],[125.6,48.6],[118,30.7]],[[359.4,27.1],[351.8,42.1],[335.6,45.4],[324.3,36.6],[322,26]],[[346.5,15.6],[349.5,18.9]],[[281.1,3.6],[276.5,39.7],[267.4,51.4],[289.3,52.9],[300.2,36.4]],[[84,4.5],[79.4,26.8],[80.1,49.4]],[[234.1,17.4],[234.6,19.1]],[[401.4,1.9],[406.3,5.6],[407.1,5.1],[410.3,6.9],[409.6,11.9],[409.3,14.2],[410.3,18.3],[404.3,18.8],[400.9,20.9],[397.9,21.3],[396.6,17.3],[391.9,15],[393.4,10.1],[392.6,8.5],[395.6,4.6],[398.3,2.7],[400.4,4.4]],[[18.1,14.9],[26.1,12],[30.4,11.9],[25.5,19],[34.2,18.4]],[[-30,21],[-32.3,40],[-34.8,52],[-48.4,48.3]],[[338.6,6.5],[341.8,11.1]],[[-27.3,2.9],[-24.1,2.7],[-21.9,8],[-20.8,10.6],[-18.6,11],[-20,16],[-20.2,17],[-23.9,18.5],[-27,20.2],[-31.2,21.4],[-34.5,18.9],[-34.9,16.9],[-38.9,10.4],[-36.8,10.4],[-35.1,5.5],[-31.4,5.4],[-25.8,2]],[[43.7,24.9],[37.3,37.3],[22.3,44.8],[8.1,34.9],[5.5,22.9]],[[217.2,16.4],[220.8,18.6]],[[331.7,14.6],[334.6,18.4]],[[146.4,1.4],[147.8,3.5]]]],["قائمة",[[[79.3,26.8],[75.6,50.7],[70.2,65.2],[56.6,62.4]],[[178.7,31.2],[165.1,52.4],[146.6,58.5],[129.6,46.4],[125.5,30.3]],[[-0.5,17.5],[7.3,20.4],[13.4,21.4],[14.2,26.9],[16.8,32.8],[21.1,41.7],[18.6,45.1],[17,51.7],[8.9,57.5],[5,62.2],[-2.1,62.1],[-6.5,61.3],[-11.9,55.5],[-15.4,55.4],[-17.4,45.6],[-20.5,41.2],[-15.5,33],[-13.3,29.6],[-12.9,23.9],[-8,18.4],[-0.2,20.9]],[[6.3,9.4],[8.3,11.6]],[[308.6,9.5],[310,11.3],[315.8,15.2],[317.8,17.9],[319.3,22.2],[319.5,25.3],[315,28.6],[313.8,26.3],[306.4,27.2],[304.7,29.3],[300.7,24.4],[296.9,25.7],[295.4,22.4],[296,16.9],[300.6,15.1],[302.3,13],[306.2,11.5]],[[-9.6,10.1],[-8.8,15.2]],[[-7.8,33.9],[6.1,35.5],[5.1,48.8],[-6.2,45.4]],[[311.7,5.3],[318.9,7.5]],[[328.5,25.5],[326,50.7],[306,68.5],[287.2,65.6],[275.8,37.2]],[[292.4,2.2],[296.2,4.3]],[[140.7,23.9],[150.8,16.5],[159.7,18.7],[154.6,24.3],[164.1,24]],[[80.2,6.9],[86.5,6.9],[92.1,8.1],[93.2,11.3],[94.2,16.3],[92.6,19.6],[91.7,23.8],[84.2,27.1],[80,30.2],[77.5,27.3],[73.6,23.5],[72.6,20.3],[70.5,14.9],[68.6,11.9],[73.8,8.3],[75.4,10.1],[82.1,9.4]],[[227.6,2],[224,38.9],[224.2,71.4]]]],["مائل",[[[85,24.9],[95.1,18.7],[107.5,25.1],[98.9,34.4],[107,30]],[[128.2,37.9],[118.2,66.6],[87.4,72.6],[65.1,62.3],[62.3,38.2]],[[194.8,2.5],[187.3,47.5],[188.3,87.4]],[[-5.2,5.5],[-10.8,63.2],[-28.2,87.2],[11.5,86.2],[25.7,56.9]],[[284.6,34.2],[283.3,67.7],[274.9,81],[262,78.8]],[[290.8,7.7],[295.6,7.9],[302.9,13],[307.7,18.3],[305.5,19.6],[308.2,26.6],[304.7,31.6],[294.4,33.8],[290.4,36.7],[285.3,32.5],[282.5,28],[274.7,24],[276.5,22.2],[276.4,16.2],[281,13.8],[282.5,8.1],[289.6,7.9]]]],["عائل",[[[-5,3.3],[-8.1,50.5],[-18.4,66.7],[11.4,70.4],[21.1,48]],[[152.6,3.4],[148.9,38.6],[150.5,66.5]],[[70,24.5],[74.2,15],[82.1,16.2],[78.6,24.3],[87.1,27.2]],[[242.9,12],[226.6,8.3],[216,22.3],[232,29.1],[245.9,37.5],[244.9,55.6],[223.5,64.3],[206.8,54.6]],[[101.4,32.5],[93.1,50],[69.6,55.9],[55.1,48.1],[52.2,30.2]]]]];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} hamza hook raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} hamza hook text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: كلمات ئ/ؤ كما هي، وتشكيل نظيف فوق صحن/و/م يُحذف */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["مسائل", "قائمة", "زائد", "رئيسي", "مؤشر",
        "مؤكد", "سائل", "قائل", "ذائع", "مائل"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} hamza hook guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
    const MARKS = {
      shadda: [[34, 10], [44, 2], [52, 10], [60, 2], [68, 10]],
      fatha: [[36, 16], [62, 5]],
      damma: [[46, 12], [40, 4], [50, 1], [58, 6], [54, 13], [66, 16]],
      sukun: Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [50 + Math.cos(t) * 8, 8 + Math.sin(t) * 8]; }),
    };
    for (const w of ["باب", "وتر", "مجموع", "يوم", "صوت"])
      for (const [m, pts] of Object.entries(MARKS)) {
        const strokes = drawWord(w);
        const ox = ([...w].length - 1) * 1.05 * 72;
        strokes.push(stroke(pts.map(([x, y]) =>
          [ox + x / 100 * 72, y / 100 * 72])));
        assert.strictEqual(H.recognizeArabicWord(strokes).text, w,
          `${w} ${m} mark guard got ` +
          `${H.recognizeArabicWord(strokes).text}`);
      }
  });

  await checkAsync('arabic fa one dot vs qaf two dots and waw-hamza hook',
    async () => {
    /* ف تُقرأ ق/ؤ تحت اهتزاز ±3.5% وتباين حجم ±6% (قياس 30×3،
       بذور 1759: 4 خسائر نص من 12690 محاولة ف — عرف→عرؤ بهامش
       بديل ف 0.0013، وانصراف→انصراق 0.0030، ومفرد→مقرد 0.0009،
       وضيف→ضيق 0.0037؛ وقبلها ساعة 16:59 مصفوفة/ارتفاع→ق
       وفندق/لفظة→ؤ). مجموع نقاط حلقة ف وصحنها الضحل يقارب ق
       بصحنها العميق ونقطتيها (عقوبة اختلاف الضربات 0.03 لا
       تكفي) وؤ بخطافها. الفارق البنيوي عدد الضربات الصغيرة
       فوق الجسم: ف نقطة واحدة قصيرة المسار، وق نقطتان، وخطاف
       ؤ مساره طويل. محاكاة حروف معزولة بنفس الاهتزاز: ف
       3000/3000 بضربة صغيرة واحدة (مسارها دون 0.25 من ارتفاع
       العنقود)، وق 3000/3000 بضربتين صغيرتين وبديل ف لا يقترب
       من 0.02 أصلًا، وؤ 3000/3000 بلا ضربة صغيرة وإن اقترب
       بديل ف حتى 0.005 في 6 منها، وو/م 2000/2000 بلا صغيرة،
       وة/ث/ش 1500/1500 بضربتين/ثلاث. فعنقود قُرئ ق/ؤ وبديله ف
       ضمن 0.01 وفيه ضربة صغيرة واحدة بالضبط يُقرأ ف. حدّ
       صريح: ق مرسومة بنقطتين مدمجتين في ضربة قصيرة واحدة
       وبديل ف قريب قد تُقلب ف، وؤ بخطاف منكمش دون ربع ارتفاع
       العنقود كذلك، وف اندمجت نقطتها بضربة جار أو دخل عنقودها
       نقطة جار تبقى ق/ؤ كما كانت */
    const cases = [["عرف",[[[43.7,8],[44.3,12]],[[58.9,35.2],[52.9,55.5],[35.7,60.2],[19.4,53.4],[16,36.6]],[[203.7,13.9],[186.9,10.8],[179.8,22.3],[191,31],[204.6,34.1],[201.8,54.3],[186.7,59.4],[165.9,55.3]],[[132.8,14.3],[122.9,39.8],[105.3,57.2],[87.1,46.1]],[[43.9,20.8],[52.7,17.9],[51.7,22.3],[54.9,26.7],[56,29.6],[55.8,31.9],[53.2,32.1],[51,34.6],[44.9,36.7],[42.9,35.7],[39.8,32.9],[35.9,32.1],[34,28.2],[35.7,22.8],[38.2,20],[41.9,21.4],[45,19.2]]]],["انصراف",[[[273.2,9.5],[272.8,29.5],[258.9,42.8],[239.5,39.5],[232.7,22.7]],[[311.3,0.6],[310.5,28.2],[310.3,51.9]],[[249.6,16.8],[252.4,19.8]],[[44.1,25.6],[39.1,42.2],[25.2,48.2],[14.8,37],[12.7,26.9]],[[157.5,13.1],[147.6,28.1],[133.2,40.9],[125.7,36.7]],[[33.1,6.8],[34.5,10.4]],[[211.3,10.2],[193,7.4],[185.1,17.7],[196.4,25.3],[209.9,24.4],[217.6,32.7],[203.3,43.8],[185,43],[177.4,33.9]],[[33.6,13.3],[36.6,13.8],[40.7,16.2],[41.4,18.1],[43.6,19.3],[42.1,24.9],[39.4,25],[38.5,28.2],[35,26.3],[32.1,26],[29.5,24.1],[28.4,23.3],[26.1,19.5],[27,17.8],[27.1,15.4],[29.9,14.1],[34.8,12]],[[87.1,2.4],[84.4,26.8],[83.7,53.3]]]],["مفرد",[[[132.7,13.5],[123.1,39.9],[104.4,58.9],[90.9,48.4]],[[269.7,7.7],[271.3,9.8],[278.4,8.9],[279.4,11],[282.6,19.4],[278.8,20],[278,24.2],[271.1,24.7],[270.7,28.9],[263.8,24.5],[261.2,24.1],[257.1,21.6],[258.6,18.1],[260.3,14.1],[260.6,7.7],[262.3,8],[269.7,6.7]],[[193.1,8.6],[200.5,10.1]],[[196.6,15.7],[203.8,18.4],[206.9,18.4],[206.9,25.9],[208.8,29.6],[208.8,32.3],[205.8,32.8],[203,34.9],[199.5,38.2],[191.5,35.7],[190,34.5],[187.8,33.5],[187.6,28.1],[185.9,21.1],[188.5,18],[193.7,19.3],[197.1,19]],[[267.6,28.4],[263.5,52.2],[258.9,64.7],[243.3,62.8]],[[45,16.2],[23.6,21.2],[16.4,42],[18.2,56.1],[57.3,57.7]],[[207.4,32.6],[205.8,52.8],[187.4,65],[171.8,53.6],[167.5,33.6]]]],["ضيف",[[[77.9,40.1],[77.6,40.6]],[[34.3,11.8],[40,15],[40,15.8],[43.7,18.4],[42.8,20.9],[42.5,22.7],[42.7,25.6],[39.6,25.9],[35.5,26.4],[33.5,25.7],[28.5,25.5],[26.1,22.2],[26.8,19.5],[26,17.1],[29.7,15.2],[30.1,13.3],[33.7,11.6]],[[31.8,4.6],[35.4,8.9]],[[90.7,41.1],[89.7,43.3]],[[45.5,24.7],[39.6,43],[26.3,48.9],[15.1,37.7],[11.5,27.6]],[[141.3,2.6],[143.6,6.2]],[[105.1,12.8],[98.1,27],[81.9,33.3],[65.6,23.6],[62,13.9]],[[151.5,19.7],[136.4,15.6],[130,23.3],[140.6,33],[153.3,30.4],[159.7,38.4],[147.6,51.3],[125.7,49.5],[120.4,39.2]]]]];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} fa dot raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} fa dot text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: ق بنقطتين وؤ بخطاف وف بنقطة وة/ث/ش/و/م كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ['قلم', 'قلب', 'قمر', 'قاعة', 'قانون', 'مؤشر',
        'مؤكد', 'سؤال', 'مسؤول', 'مصفوفة', 'ارتفاع', 'فندق', 'لفظة',
        'عرف', 'مفرد', 'ضيف', 'انصراف', 'مدرسة', 'ثعلب', 'شمس',
        'وتر', 'مجموع', 'يوم'])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} fa dot guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic aada not stolen to haada by dictionary",
    async () => {
    /* عادة بخام صحيح 90/90 كانت تُسرق حادة نصًا 90/90 (قياس اهتزاز
       ±3.5% وتباين حجم ±6%، 30×3، بذور 1859) لأنها غائبة من
       القاموس وحادة جارها بمسافة حرف واحد وبديل ح لعنقود ع داخل
       عائلة الجسم الواحد (مسافة ع وسيطها 0.0293 وأقصاها 0.045
       وبديل ح وسيطه 0.0469 وأقصاه 0.0629). لا عتبة حرف تفصلها عن
       إنقاذ عجم→حجم المقصود: توزيعاهما متطابقان تقريبًا (عجم
       وسيط ع 0.0289 وبديل ح 0.0483)، وحذف حع من عائلات الجسم
       يكسر إنقاذ عجم، فالفاصل معجمي: عادة كلمة أساسية تُضاف
       للقاموس فيحميها التطابق التام، وحادة خامها 90/90 حادة فلا
       إنقاذ مفقودًا، وجيرانها عبادة/سعادة/إعادة/عادل/عادي/قاعدة
       90/90 قبل الإضافة وبعدها. حدّ صريح: حادة مرسومة بخام عادة
       فعلًا تبقى عادة، وكلمة أساسية أخرى غائبة جارها يبدّل حرفًا
       ببديله القريب ما زالت تُسرق حتى تُضاف */
    const cases = [
      [[[1944,374.9],[1941.8,401.3],[1940.8,423.9]],[[2011.3,384],[1999.4,380.1],[1992,389.6],[2006.1,395.8],[2014.5,400.5],[2011.9,413.2],[1999.5,420.3],[1984.6,413.5]],[[1893.4,385.8],[1879.9,390.4],[1869,401.4],[1874.6,414.6],[1903,416.1]],[[1824.6,400.1],[1833.1,399.6],[1832.5,410],[1825.2,407]],[[1822.7,380.8],[1824.8,383.3]],[[1828.8,386.6],[1834.3,389.5],[1836.2,388.8],[1842.1,393.7],[1843.1,398.5],[1845.2,404.4],[1843.2,407.7],[1840.3,413.7],[1836.7,417.4],[1833.9,416.8],[1829.2,419.3],[1827,420.5],[1823.3,415.2],[1817.5,411.7],[1816.2,406.5],[1815,404],[1817.8,396.5],[1816.8,395],[1821.2,391.7],[1824.2,388.2],[1831.8,389.2]],[[1834.9,380.5],[1836.9,383.6]]],
      [[[1766,401.4],[1781.1,397.1],[1777.2,410.1],[1771.3,409.5]],[[1761.1,372.1],[1766.2,374.2]],[[1861.8,377.7],[1838.1,384.5],[1827.4,403.2],[1831.8,423.8],[1870.1,419.1]],[[1774.4,381.4],[1778.1,382.1],[1782.2,386.4],[1788.8,391.2],[1791.2,397],[1793.3,405.8],[1793,413.8],[1787.6,419.2],[1782.9,422.5],[1781.1,425.8],[1774.1,428.5],[1769.2,426.1],[1760.2,422.2],[1756.5,417.6],[1752.6,410.2],[1752.5,403.4],[1753,396.1],[1757.8,391.3],[1761.2,389],[1769.5,382],[1772.2,381.2]],[[1781.2,375.7],[1784.6,378.1]],[[2016.2,377.5],[1998.3,374],[1991.8,385.1],[2005.4,397.1],[2023.8,400.4],[2017.2,417.3],[1996,426.7],[1976.8,422.6]],[[1927.5,366.6],[1924.9,402.7],[1924.2,431.8]]],
      [[[1706.2,397],[1726.9,395.6],[1722.6,412.7],[1713.4,412.8]],[[1910.6,357.5],[1902.6,399.6],[1905.5,443.5]],[[2023.8,369.3],[1999.1,367.6],[1985.6,385.6],[2010.3,391.7],[2027.1,396.8],[2022.2,423.4],[1996.4,437.1],[1974.2,423.1]],[[1826.3,373.5],[1794.4,380.9],[1784.7,406.6],[1793.6,423.7],[1837.4,426.8]],[[1723.1,367],[1732.2,371.9]],[[1706.2,365.4],[1708.3,369.8]],[[1718.3,377.9],[1723.5,378.8],[1732.6,381.7],[1739.1,387.6],[1741.3,398.2],[1744.3,404.6],[1742.2,417.4],[1738,420.1],[1731.1,429.3],[1721.4,434.7],[1717.9,435.5],[1711.5,435.1],[1704,431.9],[1696.4,423.6],[1690.9,413.2],[1694,407.9],[1690.9,395.3],[1694.8,391.8],[1699.6,381.6],[1708.9,380.2],[1715.3,379.2]]],
    ];
    for (const strokes of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, "عادة",
        `عادة aada raw got ${r.rawText}`);
      assert.strictEqual(r.text, "عادة",
        `عادة aada text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: حادة وإنقاذ عجم→حجم وجيران عادة كما هي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["عادة", "حادة", "حجم", "عبادة", "سعادة",
        "إعادة", "عادل", "عادي", "قاعدة", "عادات"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} aada guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic bowl dot signature blocks yaa-to-baa theft",
    async () => {
    /* عير/خير بخام صحيح 90/90 كانتا تُسرقان عبر/خبر نصًا 80 و81/90
       (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 1959): عبر
       وخبر جاراهما بمسافة حرف واحد وبديل ب لعنقود ي قريب دائمًا
       (وسيطه 0.065 و0.063) داخل عائلة الجسم الواحد بتثي، ومسافة
       ي نفسها واثقة (وسيطها 0.026 وأقصاها 0.047/0.050 دون عتبة
       الشك 0.07) فالشك من البديل وحده. الفارق البنيوي توقيع
       النقاط: ي نقطتان صغيرتان تحت الصحن وب نقطة واحدة تحته
       (محاكاة حروف معزولة 1000 لكل قالب بنفس الاهتزاز: توقيع
       ب/ت/ث/ي صحيح 4000/4000)، فبديل صحن لا يطابق توقيع العنقود
       ليس شكًا. حدّ صريح: ي اندمجت نقطتاها أو ضاعت إحداهما
       فصار توقيعها توقيع ب يبقى شك البديل كما كان، وخام مشوّه
       بمسافة حرف فوق 0.07 يبقى مشكوكًا بمسافته وحده */
    const cases = [
      ["عير", [[[1964.2,413.9],[1957.8,427.4],[1940.8,435.7],[1924.3,426],[1921.9,410.1]],[[2015.1,409.6],[1999.8,406.1],[1992.2,417.3],[2004.5,424.1],[2016.9,425.3],[2013,442.5],[1999.8,449.2],[1984.8,442.8]],[[1934,440.1],[1938.5,440.4]],[[1950.3,439.8],[1951.2,443]],[[1903.9,409.4],[1894,429.4],[1879.1,444.7],[1869.9,436.6]]]],
      ["عير", [[[1915.9,455.2],[1915.8,453.8]],[[1874.3,416.4],[1859.9,439.8],[1842.2,458.8],[1825.3,450.1]],[[1931.5,455.4],[1936.9,454]],[[2016.1,415.5],[1996.9,411.4],[1989.2,424.3],[2008.5,430.4],[2020.8,438],[2015.4,450.5],[1995.8,463.4],[1978.7,456.3]],[[1955.1,419.1],[1940.9,440.6],[1919,446.6],[1900.5,434.7],[1895.9,414.3]]]],
      ["عير", [[[1841.8,416.4],[1822.9,452.5],[1801.4,474.7],[1778.8,462.9]],[[1937.7,424.4],[1927.1,445],[1902.9,454.4],[1876.8,443.7],[1872.5,423.7]],[[1895.1,464.8],[1899.1,470.1]],[[1915.3,467],[1920.9,468.5]],[[2022.1,415.7],[1994.7,413.9],[1986.3,431.7],[2008.2,442],[2028.2,444.5],[2018.9,468.8],[1997.3,479.8],[1972.7,469.9]]]],
      ["خير", [[[1949.4,438.2],[1952.6,440.4]],[[1905.1,410.9],[1893.6,430.7],[1879.8,441.3],[1870.1,436.8]],[[2021,416.1],[2000.2,410.7],[1989.6,421.2],[2014.8,424.6],[2010.8,441.4],[1995.9,450.8],[1979.6,442.8]],[[1962.6,412.7],[1954.7,429.2],[1939.6,436],[1925.4,426.8],[1920.7,412.4]],[[1996.9,404.3],[1998.2,405.5]],[[1935.1,438.8],[1937,440.5]]]],
      ["خير", [[[1913.2,451],[1915.4,452.3]],[[1950.9,417],[1941.7,437.9],[1918.1,444.7],[1903.2,434.2],[1897.4,417.3]],[[2027,416.9],[1998.4,415.8],[1985.5,432],[2022.4,436.3],[2018.7,459.4],[1996.7,468.2],[1971.1,459]],[[1996.3,402.8],[1998.4,405]],[[1931.8,454.1],[1933.5,453.7]],[[1875.2,414.7],[1858.3,441.4],[1841.7,459.8],[1823.6,447.5]]]],
      ["خير", [[[2032.5,426.3],[1999.5,419.4],[1984.1,435.8],[2021.6,442.6],[2022.2,468.7],[1994,486.2],[1968.3,469.3]],[[1911.9,467.1],[1918.3,467.6]],[[1891.3,464.3],[1897.9,473.6]],[[1998.4,405.7],[1996.8,409]],[[1838.1,421.7],[1821.1,451.7],[1799.2,473.5],[1781.8,460.8]],[[1941.9,419.1],[1928.6,445.7],[1897,455.5],[1875.8,439.9],[1871.6,420.9]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} bowl-dot raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} bowl-dot text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: عبر/خبر كما هي وإنقاذ عجم→حجم وجيران ي */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["عير", "خير", "عبر", "خبر", "غير", "عين",
        "حير", "سير", "طير", "حجم", "باب", "تاج", "ثعلب", "يوم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} bowl-dot guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic ghawwas not stolen to khawas dictionary neighbor",
    async () => {
    /* غواص بخام صحيح 90/90 كانت تُسرق خواص نصًا 90/90 (قياس اهتزاز
       ±3.5% وتباين حجم ±6%، 30×3، بذور 2059): خواص جارها الوحيد
       بمسافة حرف واحد وبديل خ لعنقود غ قريب دائمًا (وسيطه 0.0434
       وأقصاه 0.0552) داخل عائلة الجسم الواحد خغ، ومسافة غ نفسها
       واثقة (وسيطها 0.0254 وأقصاها 0.0377 دون عتبة الشك 0.07)
       فالشك من البديل وحده، وميزة جسم غ قوية (فرق القوس/العنق
       وسيطه ‎-0.117 وأقصاه ‎-0.0033). لا عتبة بديل تفصلها عن إنقاذ
       عجم→حجم المقصود فبديل ح فيه وسيطه 0.0483 وأقصاه 0.0711،
       وحذف خغ من عائلات الجسم يكسر إنقاذ اختصار من خام اغتصار،
       فالفاصل معجمي كعادة/حادة: إضافة غواص تغطية يحميها التطابق
       التام، وخواص خامها 90/90 خواص فلا إنقاذ مفقودًا. حدّ صريح:
       خواص مرسومة بخام غواص فعلًا تبقى غواص، وكلمة أساسية أخرى
       غائبة جارها يبدّل حرفًا ببديله القريب (سطع→سطح 90/90 في
       قياس جانبي بنفس البذور) ما زالت تُسرق حتى تُضاف */
    const cases = [
      [[[136.4,181.7],[141.1,181.3],[143.3,180.6],[143.2,185.9],[144,185.7],[143,191.4],[144,193.1],[138.3,194.1],[134.6,192.8],[133.1,193.2],[130.8,192.7],[130.5,191.8],[130,187.5],[129.2,185.6],[129.7,181.8],[132.4,180.5],[136.1,178.8]],[[27.4,185.8],[10.9,180.8],[5.2,192.7],[15,200.5],[27.1,197.1],[35.6,205.3],[19.8,216.8],[0.7,216],[-4,207.8]],[[200.8,187.6],[183,183.7],[176.6,196.3],[188.2,199.7],[201.3,204.6],[198.4,217.7],[183.4,225.1],[168,221.7]],[[72.6,176.3],[71.2,202.1],[71.5,222]],[[186.2,175.3],[190.4,176.4]],[[136.4,193.9],[149,203.7],[135.6,218],[114.5,217.6],[108.3,205.8]]],
      [[[148.1,174],[153.4,178.2],[157.1,179.1],[158,178.8],[158.8,185],[155.9,185],[155.2,191.1],[154,193.6],[148.3,193.4],[142.9,192.6],[140.2,189.7],[138.2,187.3],[139.5,184.2],[139.9,179.1],[138.4,179.7],[142.6,175.6],[149,175.4]],[[62.4,167.2],[59.7,198.7],[62.2,233]],[[214.9,167.9],[220.2,169.1]],[[3.7,179.3],[-16.2,179.1],[-25.7,188.2],[-14.1,200.6],[2,196.5],[11.3,207.1],[-6,223],[-30.3,222],[-36.8,209.1]],[[151.5,192.2],[163.9,204.8],[149.3,226.8],[123.2,221.6],[113.4,209.2]],[[230.4,184.3],[210.5,179.2],[204.9,191.9],[217.7,201.5],[236.1,203.3],[228.2,223.6],[208.8,234.6],[192.7,225.7]]],
      [[[58,156.7],[50.2,200.9],[49.8,242.4]],[[263.5,180.3],[238.2,176.2],[230.1,189.9],[250.6,201.4],[269.7,205.8],[262.5,230.6],[241.8,240.1],[218.3,231.9]],[[-20.5,177.4],[-49,171.2],[-61.9,186.1],[-46.7,199.8],[-17.4,191.8],[-9.5,207.4],[-32.5,228.8],[-63.8,224.2],[-73.2,211.4]],[[157.5,169],[164.2,170.1],[172.2,169.9],[169.9,172.4],[176.5,177.9],[175.7,185.9],[168.8,187.9],[166.4,191.7],[162.4,193.8],[155.6,191.9],[148.5,188.7],[148.7,186.5],[144.6,180.9],[149.5,172.7],[150.9,173.3],[153.8,170.4],[159.5,167.8]],[[244.4,162.3],[248.4,161.9]],[[160.7,189.9],[178.6,206.5],[159.2,232.4],[127.7,226.8],[116.9,210.9]]],
    ];
    for (const strokes of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, "غواص",
        `غواص ghawwas raw got ${r.rawText}`);
      assert.strictEqual(r.text, "غواص",
        `غواص ghawwas text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: خواص/حجم/عادة/حادة كما هي وإنقاذ عجم→حجم */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["غواص", "خواص", "حجم", "عادة", "حادة",
        "اختصار", "خاصية", "خارج", "خبر", "عبر"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} ghawwas guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic sataa and ribh not stolen to sath and rub dictionary neighbors",
    async () => {
    /* سطع/ربح بخام صحيح 90/90 كانتا تُسرقان سطح/ربع نصًا 90/90
       (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 2159):
       سطح/ربع جار كلٍّ الوحيد بمسافة حرف واحد في القاموس،
       ومسافة الحرف المختلف واثقة (ع في سطع وسيطها 0.0278
       وأقصاها 0.0428، وح في ربح وسيطها 0.0291 وأقصاها 0.0478،
       دون عتبة الشك 0.07) وبديله داخل عائلة الجسم الواحد حع
       قريب دائمًا (ح لعنقود ع وسيطه 0.0493 وأقصاه 0.0665،
       وع لعنقود ح وسيطه 0.0478 وأقصاه 0.0639) فالشك من
       البديل وحده. لا عتبة بديل تفصلها عن إنقاذ عجم→حجم
       المقصود فبديل ح فيه وسيطه 0.0492 وأقصاه 0.069، وحذف
       حع من عائلات الجسم يكسر إنقاذ عجم، فالفاصل معجمي
       كعادة/غواص: إضافتهما تغطية يحميها التطابق التام،
       وسطح/ربع خامها 90/90 كما هو فلا إنقاذ مفقودًا. حدّ
       صريح: سطح/ربع مرسومتان بخام سطع/ربح فعلًا تبقيان
       سطع/ربح، وكلمة أساسية أخرى غائبة جارها يبدّل حرفًا
       ببديله القريب ما زالت تُسرق حتى تُضاف */
    const cases = [
      ["سطع", [[[-38,33],[-46.1,49.1],[-66.5,46.6],[-75.5,33.7],[-38.2,33]],[[-59,6.1],[-57.3,35.9]],[[22.5,18.8],[13.4,16.3],[12.1,6.6],[1.7,17.8],[-5.9,16.6],[-5.4,6.8],[-13.7,17.7],[-22.7,17.4],[-17.9,33.7],[-5.4,47.4],[12,45.4],[21.6,29.5]],[[-98.2,8],[-115.3,5.6],[-121.9,17.4],[-109.1,22.1],[-98.2,27.8],[-99.5,40.2],[-116.7,48],[-128.9,41]]]],
      ["سطع", [[[-134.7,15.6],[-154.7,9.5],[-161.2,22.6],[-143.6,30.3],[-130.9,35.3],[-137,53.3],[-155.8,60.7],[-172.2,56.8]],[[-50.7,46.4],[-61.1,61.5],[-87.2,66],[-102.8,42.9],[-48.2,46]],[[-75.7,7.5],[-77.2,45.5]],[[28.4,23.2],[14.1,25.6],[12.2,13],[4.8,21.9],[-8.7,26.7],[-6.9,13.1],[-18.7,21.8],[-25.8,22.8],[-24,47.1],[-6.7,60.8],[15.1,54.6],[28.2,42]]]],
      ["سطع", [[[33,30.2],[15.5,29.6],[18.1,16.3],[3.6,33.1],[-6.1,31.2],[-9.8,17.5],[-20.5,33],[-33.7,28.2],[-26.8,55.5],[-8.7,75.3],[19.5,68.3],[29,49.4]],[[-166.9,14.5],[-191.8,10.6],[-199.9,30.8],[-180,40],[-166.6,45.3],[-169.9,67.9],[-189.1,75],[-215.1,69.3]],[[-57.2,57.8],[-74.5,81.4],[-115.6,83.4],[-130.7,56.6],[-57.5,55.9]],[[-95.1,8.9],[-95.8,60.1]]]],
      ["ربح", [[[-35.2,12.3],[-42.8,29.5],[-58.6,34.5],[-74.1,24.5],[-76.6,12.1]],[[-93.7,10.7],[-113.4,7.3],[-125.9,18.3],[-100,22.8],[-99.9,36.9],[-117.9,44.7],[-131.4,37.4]],[[17.7,10.6],[6.6,28.5],[-4.8,42.8],[-16.5,36.6]],[[-60.6,40.6],[-58.2,42.5]]]],
      ["ربح", [[[-122.9,10.9],[-152.1,5.9],[-168.8,22.5],[-129.9,30],[-132,53.2],[-156.6,63.4],[-176.9,54.5]],[[-47.2,19],[-61.7,36.5],[-79.4,43.8],[-96.6,31.9],[-99.3,18.6]],[[20,16.9],[8.8,38.8],[-6.3,57.5],[-23.1,46]],[[-80.8,53.6],[-75.7,53.6]]]],
      ["ربح", [[[-155.7,14.9],[-186.7,15.4],[-209.3,31.8],[-168.9,33.5],[-171.5,64.6],[-192.2,78.8],[-220.2,64.5]],[[27.3,19.6],[14.8,48.9],[-8.8,69.4],[-27.2,57.4]],[[-61.9,23.9],[-73.8,47.1],[-101.4,52.6],[-119.7,39.3],[-127.5,21.5]],[[-100.2,66.4],[-96.1,69.4]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: سطح/ربع/حجم/عادة/حادة/غواص/خواص كما هي
       وإنقاذ عجم→حجم */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["سطع", "سطح", "ربح", "ربع", "حجم", "عادة",
        "حادة", "غواص", "خواص", "اختصار"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} sataa/ribh guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic hadhar and udhr not stolen to jadhr dictionary neighbor",
    async () => {
    /* حذر بخام صحيح 90/90 كانت تُسرق جذر نصًا 8/90 (قياس اهتزاز
       ±3.5% وتباين حجم ±6%، 30×3، بذور 2359): جذر جارها الوحيد
       بمسافة حرف واحد في القاموس، ومسافة ح واثقة (وسيطها 0.0283
       وأقصاها 0.0419، دون عتبة الشك 0.07) وبديل ج داخل عائلة
       الجسم الواحد جحخ قريب أحيانًا (يظهر في 22/90، وسيطه
       0.0721 وأدناه 0.0575) فالشك من البديل وحده. لا عتبة بديل
       تفصلها عن إنقاذ عجم→حجم المقصود فبديل ح فيه وسيطه 0.0476
       وأقصاه 0.0671، وحذف جحخ من عائلات الجسم يكسر إنقاذ جذر
       مرسومة بخام حذر فعلًا (نقطة ج ضائعة)، فالفاصل معجمي
       كعادة/غواص/سطع/ربح: إضافة حذر تغطية يحميها التطابق
       التام، وجذر خامها 90/90 كما هو فلا إنقاذ مفقودًا. وعذر
       حالاتها هنا حارس تراجع لا حماية معجمية: بديل ح لعنقود ع
       فيها قريب دائمًا (وسيطه 0.0484 وأقصاه 0.0615) داخل
       عائلة حع، لكن جاريها بمسافة حرف واحد اثنان (حذر وجذر)
       فلا قرب وحيد يُصحَّح إليه، ونصها 90/90 قبل إضافة حذر
       وبعدها قياسًا فلم تُضف. حدّ صريح: جذر مرسومة بخام حذر
       فعلًا تبقى حذر، وكلمة أساسية أخرى غائبة جارها يبدّل
       حرفًا ببديله القريب ما زالت تُسرق حتى تُضاف */
    const cases = [
      ["حذر", [[[51.6,4.4],[53,7.8]],[[66.6,17.6],[47.3,19.3],[41.4,35.2],[43.5,51],[73.6,48.4]],[[132.9,9.1],[113.3,6.1],[101.8,18.9],[129.8,20.5],[126,39.1],[108.7,48],[93.5,38.7]],[[17,13],[5.6,28.7],[-8.1,42.1],[-16.6,34.3]]]],
      ["حذر", [[[23.7,15.5],[11.4,37.1],[-8.8,58.2],[-21.9,46]],[[86.1,21],[64.8,30.5],[53.8,45.7],[58.6,65.4],[97.6,65.5]],[[178.9,12.6],[149.6,10.2],[138.4,24.1],[170.5,29.8],[165.8,53.8],[148.1,62.9],[126.3,50.2]],[[66.7,9.4],[72.8,11.5]]]],
      ["حذر", [[[104.8,31],[83.2,33.9],[66.7,55.6],[75.7,78.3],[120,80.4]],[[29.1,22],[10.8,49.8],[-9.1,69.7],[-26.7,58.4]],[[223.5,17],[188.6,10],[170.8,29.3],[215.8,38.6],[209.8,64.8],[180.1,81.4],[156.5,63.2]],[[85.3,11.7],[88.4,16.9]]]],
      ["عذر", [[[51.7,6.8],[52.3,6.3]],[[16.5,12.4],[6.5,29.6],[-5.3,41.3],[-14.7,33.9]],[[63.3,15.1],[49,20.8],[41.1,33.5],[46.5,47.5],[71.1,47.7]],[[127.7,9.3],[112.8,5.9],[104.6,15.6],[120.3,22.4],[131.5,25.8],[125.6,40.5],[111.3,46.4],[95.7,43.5]]]],
      ["عذر", [[[87.4,19.9],[65,25.7],[55.9,48.7],[59.4,63.6],[97.6,65.3]],[[21,15.3],[10.2,38.2],[-8,55.5],[-22.2,47.2]],[[169,14.3],[151.1,8.8],[140.8,21.9],[159.8,30.6],[172.4,37.8],[166.8,51.4],[149.3,64.4],[129.7,56.7]],[[67.2,6.3],[69.6,11.7]]]],
      ["عذر", [[[85.8,8],[88.7,14.3]],[[208.8,14.2],[183.8,13.1],[177.2,27.1],[198.5,38.3],[212.5,43.1],[210.2,65],[186.4,76.8],[162.8,68.7]],[[27.2,20],[13.9,50.6],[-9.8,72.6],[-27.1,57.4]],[[108.3,25.8],[82,37.8],[66.6,56.6],[74,80.2],[118.2,78.1]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: جذر/حجم/عادة/حادة/غواص/خواص/سطع/ربح/سطح/
       ربع/اختصار كما هي وإنقاذ عجم→حجم */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["حذر", "عذر", "جذر", "حجم", "عادة", "حادة",
        "غواص", "خواص", "سطع", "ربح", "سطح", "ربع", "اختصار"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} hadhar/udhr guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic haa/ain body flip dead zone keeps confident chamfer",
    async () => {
    /* قلب جسم ح/ع وخ/غ كان يسرق فائز chamfer واثقًا حين تقع ميزة
       الجسم في ذيلها الحدّي قرب عتبة 0.005 (قياس اهتزاز ±3.5%
       وتباين حجم ±6%، 30×3، بذور 0059: عطر/عابر/عمر تُقرأ
       حطر/حابر/حمر وغائر خائر وخردة غردة، كلٌّ 1/90 نصًا وخامًا،
       وهي 5 من 8 خسائر القياس؛ فائز chamfer الصحيح مسافته
       0.026..0.032 وبديله أبعد بـ0.009..0.018 وقيمة الميزة
       0.002..0.008 أي داخل ±0.007 من العتبة). محاكاة حروف
       معزولة 400×3 لكلٍّ من ح/ع/خ/غ: إنقاذات القلب 29 كلها
       بقيمة ميزة بعيدة عن العتبة (ح/خ أدناها 0.018 و ع/غ
       أقصاها ‎-0.026) وهامشها ≤0.0087، فمنطقة ميتة ±0.0032 حول
       العتبة لا قلب فيها إلا بهامش chamfer ضيق (≤0.008) تمنع
       السرقات الخمس (ميزتها 0.002..0.008 وهامشها ≥0.0088)
       ولا تمس الإنقاذ المقاس (مساحة ميزتها 0.0085 بهامش
       0.0069 ومنحدر 0.0092 بهامش 0.0094 تبقيان تُقلبان ح).
       حدّ صريح: جسم ح/خ
       انهار قوسه حتى وقعت ميزته في المنطقة الميتة وفائز
       chamfer ع/غ يبقى ع/غ، وجسم ع/غ برأس عريض ميزته فوق
       المنطقة ما زال يُقلب ح/خ إن قرب بديله */
    const cases = [
      ["عطر", [[[155.3,9.3],[140.5,5.8],[133.8,16.6],[143.4,23.1],[154.3,28.6],[150.7,40.5],[137,45.6],[125.3,40.8]],[[84.5,4],[83.7,33.2]],[[104.9,34],[95.6,48.5],[71.9,48.3],[64.1,33.4],[105.1,34]],[[43.8,12.4],[33.1,28.2],[18.4,42.4],[10.6,34.9]]]],
      ["عابر", [[[282.3,11.1],[263,12.6],[252.3,21.9],[269.2,33.7],[280.4,36.4],[277.7,53.7],[260.3,63.2],[242.3,56.8]],[[108.5,51.2],[110.5,55.6]],[[138.6,16.9],[128.4,37],[105,44.5],[86.8,33.2],[81.3,13.2]],[[60.1,16.6],[44.8,38.9],[27.3,54.1],[13.7,47]],[[191.9,2.1],[184,35.2],[186.4,71.5]]]],
      ["عمر", [[[258.5,14.7],[230.8,15],[221.2,28.2],[241.7,39.3],[255.9,42],[250.9,66.8],[229.9,77.3],[206.5,68.7]],[[142.2,32.8],[143.1,64.9],[131.9,80.8],[115.9,80.1]],[[73.7,16.4],[56,47.9],[32.7,70.9],[15.3,62.9]],[[144.2,4.5],[150.8,8.5],[157.7,13.2],[163.2,12.2],[165.2,20.8],[158.7,23.3],[156.3,31.6],[154.9,31.1],[146.8,36.4],[140.1,31.7],[138.4,28.4],[134.7,28],[130.3,21],[130.2,16.1],[136.1,13.8],[143.4,4.8],[149.5,6.5]]]],
      ["غائر", [[[238.3,7],[231.5,45],[229.6,83.4]],[[178.3,37],[161.4,65],[133.3,74.9],[106.1,60.6],[100.4,39.9]],[[125,27.3],[137.7,17.1],[150.3,18],[138.5,31.8],[157.1,31.5]],[[78.1,20.1],[56.5,51.4],[35,74.6],[14.3,59.4]],[[329.1,2.5],[335.4,10]],[[353.7,25.7],[327.7,18.8],[318.3,38.3],[333.6,48.6],[351.1,54.4],[346.8,75.6],[327.6,86.8],[299.9,75.5]]]],
      ["خردة", [[[20.8,8],[21.2,8.3]],[[196.4,4.1],[195.5,6.5]],[[158.1,12.3],[149.5,30.4],[135.2,40.7],[121.8,36.4]],[[22.5,26.9],[31.5,28],[29.7,36.2],[23.6,35.5]],[[214.6,15.8],[195.8,10.1],[186.2,23.5],[212.9,27],[210.3,43.7],[193.4,50],[178.5,44.1]],[[26.8,15.9],[29.6,14.7],[34.1,17.1],[38.7,20.6],[39.1,26],[41.7,29.4],[39.7,35],[39.4,41.6],[36.1,44.8],[31.7,47.6],[28.3,46.4],[23.8,46.9],[18,44],[14.2,38.4],[12.5,34.9],[12.4,31.4],[14.4,25.4],[14,22.8],[17.6,17.8],[21.4,14.1],[25.9,13.8]],[[93.5,9.4],[73.8,16.9],[69.2,30.6],[72.3,43.3],[99.2,41.8]],[[31.1,6.9],[35.8,11.2]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: طرح/حبر/عبر/عوامل/حجم/عادة/حادة/غواص/خواص/
       سطع/ربح/حذر/جذر كما هي وإنقاذ عجم→حجم */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["عطر", "عابر", "عمر", "غائر", "خردة", "طرح",
        "حبر", "عبر", "عوامل", "حجم", "عادة", "حادة", "غواص",
        "خواص", "سطع", "ربح", "حذر", "جذر"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} dead-zone guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    assert.strictEqual(H.recognizeArabicWord(drawWord("عجم")).text,
      "حجم", "عجم rescue guard got " +
      `${H.recognizeArabicWord(drawWord("عجم")).text}`);
  });
  await checkAsync("arabic zaa dot stretched by jitter still clusters",
    async () => {
    /* نقطة ظ تنفصل ثانية بآلية أخرى: اهتزاز ±3.5% يمدّ عرض
       ضربتها النقطية (اسمي 0.045 من المقياس) حتى 0.099..0.107
       فيتجاوز سقف الضربة النقطية 0.16×refH (refH نحو
       0.55..0.64 من المقياس في كلمات ظ القصيرة فالسقف
       0.088..0.103)، وفجوتها الرأسية لصحنها تتجاوز عتبة الربط
       العامة 0.55×refH بفارق ضئيل وفجوتها الأفقية لعمود ظ
       تتجاوز 0.2×refH فلا جسر، فتُقرأ ؟/ء ويبقى جسمها ط
       (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0159:
       نظرية ن؟طرية وحفظ حف؟ط وظهر ؟طهر وءطهر، 4 من 9 خسائر
       القياس؛ عرض النقطة 0.161..0.185 من refH). محاكاة
       200000 نقطة: أقصى بعديها p99=0.106 وp999=0.112 وأقصاه
       0.117 من المقياس، وrefH في كلمات ظ بالقياس أدناه 0.542
       من المقياس فأسوأ نسبة ممكنة 0.216؛ وسقف 0.22×refH
       يغطيها ولا يبلغ ضربات غير نقطية: حلقة ق عرضها 0.28
       (نسبتها الدنيا 0.276 عند أقصى refH مقاس 1.016) وخطافات
       الهمزة عرضها 0.20..0.28 فوق جسمها نفسه أو عمود ألف لا
       جسم عريض تحته، وضربة ه/ة الداخلية داخل جسمها أصلًا،
       والسكون/الضمة إن صارتا «نقطية» بهذا السقف تلتصقان
       بجسمهما فيحذفهما حذف التشكيل كما كان. حدّ صريح: نقطة
       مرسومة كبيرة يتجاوز بعدها 0.22×refH تبقى على العتبة
       العامة، ونقطة فوق جسم مجاور في كتابة شديدة الضيق قد
       تلتصق به كما كان */
    const cases = [
      ["نظرية",[[[205.92,14.6],[211.71,15.19]],[[272.83,13.3],[269.88,28.3],[255.98,42.93],[242.74,39.3],[233.87,20.55]],[[155.47,11.92],[148.84,30.12],[135.15,43.05],[122.34,36.31]],[[31.87,8.89],[34.19,8.25]],[[105.78,12.77],[95.82,30.16],[81.61,36.02],[64.73,24.14],[61.39,12.78]],[[19.9,6.65],[22.62,10.05]],[[77.44,38.25],[77.15,41.15]],[[27.92,14.16],[30.01,14],[35.05,17.74],[37.99,20.11],[41.02,24.95],[42.17,32.23],[40.37,34.8],[36.68,38.5],[34.98,43.49],[33.03,46.52],[27.5,45.51],[22.65,47.42],[19.16,43.08],[15.4,39.26],[15.1,36.7],[14.36,29.43],[13.59,26.39],[16.26,19.08],[18.62,17.07],[22.85,13.45],[28.21,15.23]],[[219.18,33.56],[209.87,47.86],[187.88,47.94],[177.24,34.6],[217.89,33.54]],[[251.92,19.16],[253.42,21.22]],[[195.31,3.99],[195.61,34.63]],[[22.89,25.61],[30.11,27.38],[29.89,36.65],[23.5,35.45]],[[87.63,38.81],[93.49,40.53]]]],
      ["حفظ",[[[36.27,12.23],[42.01,13.95]],[[90.8,13.31],[96.05,15.99],[96.15,15.9],[100.91,17.89],[99.36,21.43],[100.16,24.81],[97.86,24.48],[93.52,25.98],[91.57,27.06],[89.51,26.93],[85.63,26.52],[82.23,22.73],[81.55,22.3],[82.34,19.11],[83.93,15],[89.59,14.36],[91.23,12.47]],[[98.16,25.66],[98.17,42.22],[84.04,45.93],[71.79,38.5],[67.52,24.3]],[[48.52,34.23],[40.36,49.58],[14.58,48.76],[7.61,35.41],[46.2,34.04]],[[91.19,8.16],[90.03,8.36]],[[27.98,3.31],[27.54,33.45]],[[159.25,8.99],[141.14,6.04],[128.45,17.25],[153.22,21.57],[153.52,37.76],[136.32,45.53],[121.32,40.08]]]],
      ["ظهر",[[[149.65,14.11],[155.01,14.6]],[[162.92,34.36],[154.29,50.5],[129.16,50.45],[119.7,34.17],[160.39,34.48]],[[85.45,10.81],[87.89,11.87],[93.57,11.82],[94.37,17.73],[96.92,21.57],[97.21,27.92],[96.36,32.15],[94.67,36.4],[92.03,39.55],[89.07,43.04],[84.97,45.46],[79.88,43.26],[73.62,41.76],[70.9,38.09],[68.24,33.95],[69.09,26.15],[69.29,21.94],[72.13,17.63],[74.79,12.87],[80.56,8.93],[83.81,10.05]],[[140.51,6.12],[140.17,33.4]],[[78.14,22],[89.7,21.21],[87.66,32.46],[82.09,32.88]],[[45.79,9.63],[34.88,28.98],[20.91,42.51],[9.42,35.02]]]],
      ["ظهر",[[[55.22,17.86],[48,37.53],[26.64,53.89],[12.11,49.41]],[[211.75,44.16],[202.64,62.36],[171.7,62.22],[161.76,44.12],[212.59,44.96]],[[109.37,14.98],[119.76,15.19],[121.71,17.05],[125.88,21.04],[128.44,30.3],[128.98,34.92],[126.7,43.51],[127.55,46.18],[121.7,52.34],[116.9,57.75],[114,58.36],[106.92,53.88],[98.26,54.78],[96.86,47.95],[93.91,40.25],[94,35.1],[94.68,31.74],[98.89,21.39],[99.81,17.32],[105.9,18.36],[110.64,12.38]],[[104.12,32.59],[115.92,32.28],[113.95,42.3],[105.47,45.09]],[[188.14,9.65],[185.54,47.85]],[[198.63,17.35],[205.86,21.83]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} stretched zaa dot raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} stretched zaa dot text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: ظ/ط/ض/ص وخطافات همزة وضربة ه/ة الداخلية */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["نظرية", "حفظ", "ظهر", "لفظة", "وعظ", "نظام",
        "متناظر", "طول", "طاولة", "مضلع", "ضلع", "صوت", "رئيس",
        "مؤشر", "أسئلة", "وجه", "مدرسة", "قائمة", "يوم", "وتر"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} stretched-dot guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic ghain body feature near threshold keeps chamfer winner",
    async () => {
    /* قلب جسم ح/ع-خ/غ بالميزة يسرق فائز chamfer صحيحًا حين تقع
       الميزة قرب العتبة 0.005 من جهة ح/خ: غبار تُقرأ خبار
       (فائز غ@0.0334 وبديل خ@0.0361 هامشه 0.0027 والميزة
       0.0053 داخل المنطقة الميتة ±0.0032 لكن القلب كان مسموحًا
       لأن الهامش ≤0.008) وضغط تُقرأ ضخط (فائز غ@0.0324 وبديل
       خ@0.0515 هامشه 0.0191 والميزة 0.0086 خارج المنطقة
       الميتة بشعرة) — قياس اهتزاز ±3.5% وتباين حجم ±6%،
       30×3، بذور 0259، 2 من 5 خسائر نص القياس. محاكاة حروف
       معزولة 6000 لكلٍّ من ح/ع/خ/غ بنفس الاهتزاز: القاعدة
       القديمة خطآن (سرقتا ع/غ) وإنقاذاتها 140 أقصى هامشها
       0.0108؛ منطقة ميتة تتسع مع ثقة chamfer (0.0032 +
       max(0, الهامش-0.008)×0.5) وتسري ولو صغر الهامش ما دام
       الفائز واثقًا بذاته (مسافته دون 0.04؛ إنقاذ إحصائيات
       القديم ميزته 0.0055 وهامشه 0.0043 وفائزه الخاطئ
       ع@0.046 فلا تحجبه، مقابل فائز غبار الصحيح غ@0.0334):
       صفر أخطاء في 24000 وتنقذ الحالتين، بينما خفض بوابة
       البديل إلى 0.01 يبقي خطأين وتوسيع المنطقة الميتة
       الثابت إلى ±0.012 يسرق إنقاذ ح. حدّ صريح: جسم ح/خ
       انهار قوسه حتى وقعت ميزته في المنطقة الميتة المتسعة
       وفائز chamfer ع/غ بهامش واسع يبقى ع/غ، وجسم ع/غ برأس
       عريض ميزته فوق المنطقة ما زال يُقلب ح/خ إن قرب بديله */
    const cases = [
      ["غبار",[[[76.01,16.62],[62.46,52.26],[34.96,72.68],[19.8,62.07]],[[147.13,0.48],[140.04,44.28],[136.61,84.86]],[[335.72,8.96],[334.17,12]],[[355.05,26.88],[328.22,20.34],[320.49,36.33],[341.31,47.18],[352.38,48.67],[349.6,70.8],[329.15,85.22],[304.47,75.44]],[[232.35,66.88],[235.58,69.23]],[[269.53,20.99],[256.86,47.03],[232.68,55.44],[207.61,42.38],[199.84,19.01]]]],
      ["ضغط",[[[166.79,22.34],[140.78,17.8],[130.04,37.2],[149.37,47.17],[164.68,54.38],[164.9,76.33],[141.29,82.22],[117.79,74.07]],[[79.42,52.37],[64.5,81.16],[29.35,81.77],[17.04,52.45],[78.31,54.27]],[[255.36,29.72],[231.77,24.16],[218.05,37.72],[232.07,54.68],[256.34,51.35],[272.6,60.94],[243.66,84.54],[213.7,82.37],[205.91,66.04]],[[49.04,7.78],[43.82,55.67]],[[235.96,6.13],[240.21,11.57]],[[141.31,2.17],[149.11,5.76]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} ghain feature steal raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} ghain feature steal text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: عائلتا ح/ع وخ/غ وإنقاذات سابقة */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["غبار", "ضغط", "حبر", "عبر", "طرح", "خبز", "غيم",
        "عطر", "غائر", "خردة", "مساحة", "منحدر", "عين", "طعام",
        "حديقة", "عوامل", "حساب", "خسارة", "غرفة", "علم"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} ghain feature guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic normalized exact match keeps marked alef seat",
    async () => {
    /* التطابق المطبّع (أ/إ/آ كلها ا) في التصحيح القاموسي يسرق
       كلمة صحيحة خارج القاموس كرسيّ همزتها مرسوم صراحة: أذن
       تُقرأ إذن نصًا 0/90 رغم خامها أذن 90/90 (أ@0.0122..0.0354
       وهامشها عن بديل إ ≥0.0185)، ومثلها أخر→آخر وأحاد→آحاد
       وأثبات→إثبات وأجابة→إجابة كلٌّ 0/90 نصًا وخامها 89..90/90
       — قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0359،
       وهي 90 من 92 خسارة نص في المرشحات. الفارق البنيوي أن
       الكرسيّين كليهما معلَّمان (خطاف فوق/تحت الألف أو مدة
       فوقها) فالخام دليل صريح لا غياب علامة، بينما الألف
       العارية اذن/اجابة/اوجد/احاد تُنقذ إذن/إجابة/أوجد/آحاد
       90/90 لكلٍّ لأن الهمزة قد تكون سقطت رسمًا. فالتطابق
       المطبّع لا يُطبَّق إن اختلف موضع بين كرسيّين معلَّمين
       من أ/إ/آ. حدّ صريح: إذن مرسومة بخطاف فوق الألف فعلًا
       (خام أذن) تبقى أذن، وكلمة فيها اختلاف كرسيّ واختلاف
       عارٍ معًا (أجابه قصدها إجابة) تبقى على خامها */
    const cases = [
      ["أذن",[[[87.2,29.84],[92.29,33.39]],[[274.15,21.2],[282.13,7.12],[293.64,12.2],[285.49,22.21],[298.34,20.22]],[[179.22,13.83],[181.36,13.22]],[[289.18,28.38],[281.27,57.64],[280.45,82.24]],[[132.12,14.21],[124.04,47.93],[99.94,72.5],[75.11,72.11],[62.53,34.97]],[[203,27.66],[175.38,37.99],[161.27,60.09],[174.01,77.19],[213.4,75.84]]]],
      ["أخر",[[[284.39,27.68],[282.88,58.29],[280.56,85.54]],[[221.59,21.99],[190.13,15.23],[168.52,35.19],[216.4,42.59],[210.81,74.88],[181.6,88.83],[154.84,75.44]],[[120.28,18],[109.43,49.37],[85.04,72.75],[66.04,60.1]],[[183.15,2.62],[188.62,9.18]],[[269.01,20.16],[284.4,7.49],[295.98,10.41],[281.99,19.91],[295.31,23.2]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} alef-seat steal raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} alef-seat steal text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: كراسٍ معلَّمة تبقى، وألف عارية تُنقذ */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["أذن", "إذن", "أخر", "آخر", "أحاد", "آحاد",
        "أثبات", "إثبات", "أجابة", "إجابة"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).text, w,
        `${w} alef-seat guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).text}`);
    for (const [w, want] of [["اذن", "إذن"], ["اجابة", "إجابة"],
        ["اوجد", "أوجد"], ["احاد", "آحاد"]]) {
      const r = H.recognizeArabicWord(drawWord(w));
      assert.strictEqual(r.rawText, w,
        `${w} bare-alef raw got ${r.rawText}`);
      assert.strictEqual(r.text, want,
        `${w} bare-alef rescue got ${r.text}`);
    }
  });
  await checkAsync("arabic saad-ain body aspect flips dad-ghain tie",
    async () => {
    /* جسم ص/ض (حلقة علوية وصحن عريض) يلتبس بجسم ع/غ (قوس مفتوح
       وصحن) في chamfer بهامش ضئيل: ضيف→غيف وضحية→غحية وغابة→ضابة
       كلٌّ 1/90 نصًا وخامًا (قياس اهتزاز ±3.5% وتباين حجم ±6%،
       30×3، بذور 0459؛ هوامش البديل 0.0005/0.0009/0.0018)، وهي
       3 من 4 خسائر نص القياس. الفارق البنيوي نسبة عرض الجسم
       لارتفاعه: محاكاة حروف معزولة 21000 لكلٍّ من ض/غ/ص/ع بنفس
       الاهتزاز، وسيط ض/ص 1.151/1.152 وغ/ع 0.775/0.774، وعتبة
       0.94 بلا خطأ في 84000؛ وحالات الفشل نسبتها 1.003/1.063
       لض و0.818 لغ. فعنقود قُرئ ض/غ أو ص/ع وبديله الآخر ضمن
       0.01 تُحسم قراءته بنسبة جسمه الأطول: ≥0.97 لجهة ص/ض
       و≤0.90 لجهة ع/غ، وبينهما منطقة ميتة لا قلب فيها. حدّ
       صريح: ص/ض مرسومة ضيقة (نسبة دون 0.97) أو ع/غ مرسومة
       عريضة (فوق 0.90) وبديلها قريب تبقى على chamfer */
    const cases = [
      ["ضيف",[[[142.44,55.51],[144.21,54.56]],[[86.44,16.46],[91.41,17.65],[96.31,18.42],[100.5,25.42],[100.87,24.89],[98.92,29.93],[95.59,35.47],[93.22,35.2],[84.74,34.99],[83.61,36.94],[76.8,33.73],[74.23,31.08],[76.4,25.07],[74.85,25.22],[76.62,18.63],[84.15,17.57],[86.43,17.27]],[[244.91,23.7],[222.2,18.17],[214.87,30.77],[226.86,40.18],[245.72,41.05],[252.19,49.79],[236.06,69.48],[207.2,65.88],[200.74,53.88]],[[160.81,55.46],[164.48,56.01]],[[81.79,9.38],[88.14,9.45]],[[178.12,17.44],[169.74,36.48],[147.59,43.88],[126.72,31.46],[120.42,17.35]],[[97.77,35.14],[94.64,55.06],[74.59,65.69],[55.34,54.53],[52.82,32.29]],[[226.16,7.32],[231.15,8.82]]]],
      ["ضحية",[[[90.31,46.53],[100.82,43.39],[99.6,59.05],[86.89,56.7]],[[317.86,18.08],[285.92,9.1],[266.62,30.67],[305.35,38.78],[304.07,66.75],[279.51,80.26],[247.46,66.12]],[[398,27.27],[374.72,22.44],[362.89,37.26],[373.24,51.51],[400.43,49.01],[410.43,62.34],[386.91,87.11],[356.82,82.29],[341.69,64.21]],[[94.6,25.02],[103.27,24.05],[106.12,25.59],[114.14,34.91],[119.79,45.25],[120.12,53.1],[119.35,59.77],[113.92,70.14],[105.57,70.26],[99.16,77.57],[96.36,77.87],[88.01,79.46],[77.67,71.79],[73.62,65.65],[73.55,58.79],[70.78,52.22],[69.52,41.06],[77.7,37.26],[82.66,25.59],[85.49,25.91],[97.56,24.87]],[[380.51,7.02],[385.49,8.08]],[[106.17,13.13],[105.52,12.8]],[[197.27,66.6],[204,71.58]],[[176.14,65.43],[180.41,70.31]],[[225.68,21.71],[213.09,44.94],[181.26,54.54],[158.01,41.72],[155.55,17.15]],[[84.58,9.93],[83.83,16.89]]]],
      ["غابة",[[[81.03,13.32],[86.41,12.44]],[[398.42,24.03],[378.36,22.45],[364.71,38.9],[384.6,48.85],[403.97,49.56],[401.36,76.85],[374.44,82.69],[354.68,77.76]],[[221.39,23.04],[208.84,45.2],[181.36,53.16],[162.59,39.67],[153.81,20.85]],[[381.68,1.93],[382.6,10.52]],[[102.93,14.12],[106.71,15.6]],[[184.2,68.49],[191.11,70.06]],[[286.2,4.26],[282.8,43.37],[281.75,89.56]],[[86.39,43.24],[99.73,41.65],[102.95,58.14],[90.47,57.57]],[[93.05,25.96],[104.16,26.61],[111.14,31.63],[115.06,36.49],[115.1,43.94],[115.84,47.79],[116.64,56.18],[116.77,70.04],[106.77,69.97],[101.23,76.17],[92.49,75.32],[88.34,78.21],[77.48,75.46],[72.57,64.59],[69.81,58.77],[68.03,49.47],[70.98,40.36],[74.79,37.44],[81.88,30.08],[88.8,27.32],[96.57,23.67]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} dad-ghain aspect raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} dad-ghain aspect text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: عائلتا ص/ض وع/غ */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["ضيف", "غابة", "صبر", "علم", "صوت", "عين",
        "ضغط", "غبار", "صديق", "عطر", "ضحية", "غرفة"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} dad-ghain aspect guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic haa-ain dead-zone tie broken by body aspect",
    async () => {
    /* ح تُقرأ ع حين ينهار قوسها حتى تقع ميزة bodyDiff في المنطقة
       الميتة حول 0.005 وفائز chamfer ع بهامش ضئيل: مساحة المربع
       تُقرأ مساعة المربع نصًا وخامًا ومحيط الدائرة خامها معيط
       (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0559؛
       الميزة 0.0046/0.0051 وهامش البديل 0.0019/0.0016، وهي
       خسارتا ح→ع الوحيدتان في القياس). الفارق البنيوي الثاني
       نسبة عرض الجسم لارتفاعه: محاكاة حروف معزولة 6000 لكلٍّ من
       ح/ع/خ/غ بنفس الاهتزاز، وسيط ح/خ 0.972/0.973 وp1 لهما
       0.860/0.861، ووسيط ع/غ 0.773/0.774؛ وحالتا الفشل نسبتها
       0.906/0.873، وخطأ المعزولة الوحيد خ→غ نسبتها 0.902
       وميزتها 0.0057 وهامشها 0.0049. فداخل المنطقة الميتة
       وبهامش بديل ضمن 0.01 تحسم النسبة: ≥0.86 لجهة ح/خ و≤0.80
       لجهة ع/غ وبينهما لا قلب (المعزولة: إصلاح 1 وسرقة 0 في
       24000). حدّ صريح: ح/خ مرسومة ضيقة (نسبة دون 0.86) أو
       ع/غ عريضة (فوق 0.80) وميزتها في المنطقة الميتة تبقى على
       chamfer، وهامش أوسع من 0.01 لا تمسّه النسبة */
    const cases = [
      ["مساحة المربع",[[[607.59,9.74],[613.03,12.46]],[[941.5,31.54],[924.94,28.31],[919.73,15.96],[908.03,28.38],[893.46,31.86],[896.01,16.64],[884.79,28],[868.08,30.38],[874.21,57.17],[893.09,74.05],[927.03,70.81],[942.39,52.84]],[[129.56,22.72],[113.22,47.84],[88.32,58.77],[66.74,42.8],[60.6,21.9]],[[21.88,18.09],[-4.69,9.93],[-12.71,31.1],[9.66,39.64],[27.49,47.07],[22.01,69.42],[-2.63,75.43],[-22.81,71.43]],[[287.75,31.88],[281.74,66.84],[274.11,82.46],[258.81,81.59]],[[1006.85,8.22],[1012.47,6.82],[1014.27,11.11],[1017.75,16.91],[1020.67,24.63],[1018.39,25.13],[1018.7,32.84],[1009.73,35.96],[1007.22,34.84],[1000.68,36.39],[997.94,27.99],[993.81,24.77],[991.65,19.76],[993.58,18.84],[993.25,14.17],[998.33,11.79],[1005.81,6.72]],[[612.44,42.26],[625.42,45.87],[627.53,57.53],[614.96,57.88]],[[622.67,22.74],[626.54,26.49],[634.29,26.81],[639.01,32.76],[647.62,43.99],[645.78,51.42],[642.25,62.18],[641.02,65.4],[638.52,77.21],[629.45,81.49],[619.06,78.27],[614.42,81.41],[606.56,74.72],[601.77,70.86],[595.69,62.98],[597.82,51.94],[599.58,42.74],[603.56,34.03],[606.43,28.45],[614.74,26.36],[620.08,19.49]],[[744.93,14.8],[715.69,8.79],[695.86,33.56],[742.37,36.99],[735.91,64.84],[710.79,77.63],[682.55,61.54]],[[93.55,67.32],[97.46,70.34]],[[216.88,17.6],[201.28,49.99],[176.6,66.91],[160.54,59.18]],[[810.97,5.49],[810.6,43.16],[810.09,83.58]],[[1001.76,36.27],[1001.93,63.27],[994.4,80.16],[977.36,79.19]],[[289.17,5.58],[296.77,5.54],[301.51,11.66],[305.51,14.02],[309.12,18.49],[303.96,28.34],[302.88,30.26],[299.75,35.52],[290.56,32.8],[282.31,36.11],[280.29,29.73],[278.75,28.7],[277.18,21.31],[278.01,16.71],[279.42,11.67],[286.48,6.29],[289.09,9.5]],[[632.68,11.08],[633.06,10.96]],[[476.11,0.96],[469.53,43.03],[472.52,83.14]],[[373.26,3.47],[367.42,59.92],[354.82,84.96],[391.19,85.93],[401.63,58.25]]]],
      ["محيط الدائرة",[[[807.76,68.62],[812.6,71.4]],[[-2.1,18.73],[8.18,20.13],[14.83,30.23],[21,34.83],[27.32,44.62],[28.76,49.41],[25.06,61.89],[21.64,69.39],[16.5,75.27],[6.87,80.4],[0.53,80.62],[-10.69,78.99],[-13.57,72.64],[-19.35,68.49],[-22.63,60.22],[-27.81,52.9],[-22.12,40.62],[-21.7,34.41],[-17.98,25.12],[-9.22,20.7],[2.07,21.7]],[[466.57,5.87],[461.39,62.87],[446.83,85.01],[483.65,86.61],[494.91,57.26]],[[986.78,32.98],[984.16,66.37],[977.58,81.38],[962.46,76.36]],[[7.09,12.25],[16.85,15.16]],[[735.81,58.84],[720.69,82.32],[685.48,80.58],[664.79,53.99],[734.49,53.75]],[[122.69,16.41],[104.41,52.12],[86.51,71.75],[63.62,62.36]],[[387.76,19.58],[366.3,25.24],[351.7,46.8],[360.76,68.94],[405.48,70.26]],[[701.32,4.71],[698.24,56.3]],[[995.99,6.04],[999.6,5.83],[1005.62,10.69],[1004.2,17.62],[1008.93,20.23],[1008.72,24.52],[1004.7,31.16],[996.05,34.82],[995.7,36.08],[988.21,35.13],[979.68,28.25],[980.1,23.97],[976.7,19.98],[980.95,18.54],[981.3,12.57],[988.07,8.39],[994.89,9.68]],[[-10.89,11.18],[-7.58,15.39]],[[285.99,1.97],[284.65,47.28],[282.31,88.54]],[[571.51,8.95],[565.18,45.58],[565.83,85.64]],[[921.79,16.85],[890.82,7.68],[874.62,27.41],[918.84,38.33],[914.2,66.74],[887.2,79.23],[859.35,63.92]],[[177.14,25.29],[186.43,14.66],[198.42,20.6],[188.06,35.07],[200.63,34.88]],[[-8.05,40.7],[7.6,46.07],[5.08,60.14],[-2.64,63.57]],[[829.45,23.62],[816.31,49.61],[788.83,54.52],[768.69,42.54],[763.73,18.75]],[[225.64,39.6],[211.92,62.32],[180.99,72.2],[162.09,60.68],[152.51,34.91]],[[783.57,67.82],[788.94,72.04]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} haa-ain aspect raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} haa-ain aspect text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: عائلتا ح/ع وخ/غ */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["حبر", "عبر", "حلم", "علم", "خبر", "غبر",
        "حجر", "عجر", "حوت", "عود", "خبز", "غرب", "مساحة",
        "محيط", "عطر", "غبار"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} haa-ain aspect guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic hamza hook kept over short alif body",
    async () => {
    /* خطاف أ/إ يُحذف كتشكيل حين يقصر جسم الألف عن 0.55 من أطول
       عنقود في الكلمة: إحداثي خامها احداثي وإسلام/أخرى تُقرآن
       اسلام/اخرى نصًا وخامًا (قياس اهتزاز ±3.5% وتباين حجم ±6%،
       30×3، بذور 0659؛ نسبة ارتفاع الجسم لـmarkRefH في الحالات
       الثلاث 0.547/0.543/0.537، وهي 3 من 6 خسائر القياس).
       جسم أ/إ/آ الاسمي 0.64/0.62/0.62 من المقياس وmarkRefH
       منتفخ بجسم خ/ا كامل الارتفاع، فعتبة الحماية 0.55 داخل ذيل
       التوزيع: محاكاة 20000 محاولة لكلٍّ من أ/إ/آ بجوار ستة حروف
       طويلة، إ/آ تحت 0.55 في 62/67 محاولة وحدّها الأدنى
       0.514/0.524 وأ حدّها 0.550. خفض العتبة إلى 0.48 تحت كل
       المقاس، ولا جسم مفرد ضيق آخر يدخلها: شريط ط/ظ لا يكون
       وحده مع علامة بحجم تشكيل (صحنه أعرض من حدّ العلامة ونقطة
       ظ أقصر مسارًا منها)، وباقي الأجسام المفردة أعرض من حدّ
       العرض 0.18 أصلًا. حدّ صريح: ألف عارية قصيرة الجسم
       (دون 0.55 من أطول حرف) فوقها فتحة/ضمة/كسرة حقيقية تُقرأ
       أ/إ كما كانت الألف الطويلة تُقرأ، وجسم أقصر من 0.48 يبقى
       خطافه على حذف التشكيل */
    const cases = [
      ["إحداثي",[[[508.43,74.74],[517.23,63.66],[526.13,71.47],[521.48,78.84],[530.03,81.28]],[[35.38,66.47],[37.38,69.71]],[[127.46,28.19],[131.66,31.92]],[[522.97,10.01],[517.68,35.56],[520.55,59.17]],[[177.2,41.25],[163.77,69.02],[137.4,81.72],[110.48,64.49],[104.85,44.68]],[[456.22,17.26],[425.94,10.02],[405.4,28.84],[450.9,38.01],[444.91,64.65],[420.17,78.59],[392.57,64.52]],[[241.91,-0.19],[232.24,48.38],[234.16,89.76]],[[55.04,65.61],[58.05,69.76]],[[346.69,20.58],[316.21,27.1],[308.41,51.91],[310.75,73.46],[354.24,71.58]],[[154.71,24.92],[157.09,30.76]],[[84.83,23.14],[66.73,50.9],[43.84,55.94],[20.07,43.69],[9.87,17.14]],[[141.69,12.59],[142.71,16.45]]]],
      ["إسلام",[[[32.89,5.37],[36.9,4.17],[38.05,9.07],[42.02,8.42],[41.42,13.16],[41.36,17.72],[38.97,18.34],[36.46,18.83],[32.79,21.74],[29.61,20.86],[28.02,18.91],[26.28,14.55],[24.11,12.99],[24.99,10.33],[24.89,7.2],[31.09,6.76],[33.9,6.69]],[[86.33,-0.53],[85.48,27.19],[82.39,53.32]],[[248.84,44.5],[253.14,40.26],[259.54,44.42],[254.2,48.77],[264.09,47.65]],[[217.27,17],[208.76,19.52],[207.19,8.99],[202.02,19.43],[192.14,19.69],[193.74,10.46],[186.89,18.46],[180.14,19.8],[179.4,32.35],[193.85,42.49],[208.56,42.93],[219.41,30.01]],[[255.59,6.4],[255.43,19.47],[254.83,35.62]],[[28.83,21.35],[28.65,38.95],[23.3,49.21],[16.74,46.3]],[[137.87,1.01],[134.56,39.66],[128.48,52.48],[148.75,49.53],[156.24,34.68]]]],
      ["أخرى",[[[270.27,25.31],[237.37,14.37],[218.16,37.46],[261.16,41.95],[260.83,71.39],[231.74,91.17],[198.3,74.07]],[[333.01,29.98],[328.97,54.12],[331.32,79.59]],[[320.35,17.53],[327.97,5.88],[337.36,12.83],[332.65,20.66],[342.38,25.05]],[[171.03,16.31],[152.36,50.69],[133.18,71.14],[112.66,62.7]],[[228.97,-1.09],[233.19,7.12]],[[70.8,3.67],[62.82,47.3],[54,70.91],[33.13,83.62],[24.68,71.21]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} hamza-hook raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} hamza-hook text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: كراسي أ/إ/آ وألف عارية وشريط ط */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const w of ["أكل", "إبرة", "آمال", "أستاذ", "إنسان", "إيمان",
        "أخرى", "إسلام", "إحداثي", "سلام", "كلام", "اسلام", "طالب",
        "طويل", "ظريف"])
      assert.strictEqual(H.recognizeArabicWord(drawWord(w)).rawText, w,
        `${w} hamza-hook guard got ` +
        `${H.recognizeArabicWord(drawWord(w)).rawText}`);
  });
  await checkAsync("arabic explicit alef-maqsura not stolen to yaa",
    async () => {
    /* التطابق المطبّع (ى تُطبَّع ي) يسرق أولى المرسومة صراحة
       بنزول ى الطويل بلا نقاط إلى أولي القاموسية نصًا 90/90 رغم
       خامها أولى 90/90 (قياس اهتزاز ±3.5% وتباين حجم ±6%،
       30×3، بذور 0759؛ مسافة ى وسيطها 0.0202 وأقصاها 0.0404
       وبديل ي غائب عن بدائلها في 90/90، وهي 90 من 94 خسارة
       نص في القياس كله). ى وي جسمان صريحان مختلفان (نزول
       طويل بلا نقاط مقابل صحن بنقطتين) ككراسي أ/إ/آ المعلَّمة،
       فلا يُطبَّق التطابق المطبّع إن اختلف موضع بين ى وي في
       أي اتجاه. حدّ صريح: أولي مرسومة بجسم ى فعلًا (رئيسى/
       زوجى قصدها رئيسي/زوجي) ومتى مرسومة بجسم ي (متي/أقصي/
       أدني) تبقى على خامها، وكلمة فيها اختلاف ى/ي واختلاف
       عارٍ معًا (اولى قصدها أولى) تبقى على خامها، بينما الألف
       العارية وحدها (اولي/اذن) تُنقذ أولي/إذن كما كانت */
    const cases = [
      ["أولى",[[[-209.45,4.32],[-211.71,37.7],[-219.24,59.92],[-237.1,66.82],[-243.02,58.21]],[[-11.46,15.34],[0.7,5.43],[6.08,11.54],[1.84,16.41],[7.67,17.96]],[[-62.71,11.64],[-61.64,11.83],[-55.2,11.38],[-56.51,14.99],[-54.38,19.84],[-54.88,20.67],[-55.61,25.93],[-60.23,29.37],[-64.94,28.35],[-71.13,26.72],[-73.83,27.8],[-74.33,23.67],[-76.3,18.66],[-75.6,15.3],[-72.9,13.77],[-68.09,10.69],[-64.17,8.49]],[[-63.6,29.12],[-47.61,41.62],[-63.69,60.39],[-90.26,58.05],[-100.14,45.04]],[[-152.52,3.6],[-159.25,50.24],[-168.79,65.8],[-142.37,68.03],[-135.06,45.55]],[[4.49,24.7],[0.55,46.38],[-3.66,66.51]]]],
      ["أولى",[[[-191.48,5.26],[-200.97,61.43],[-210.57,84.42],[-176.38,84.03],[-165.9,59.78]],[[-82.27,10.95],[-77.2,15.16],[-70.27,19.66],[-72.03,17.99],[-66.11,26.32],[-66.95,28.62],[-69.3,30.51],[-77.71,36.62],[-78.54,37.12],[-84.42,34.95],[-88.32,33.82],[-95.22,29.65],[-97.33,22.66],[-92.14,17.56],[-87.65,18.96],[-88.57,12.01],[-84.18,10.95]],[[-76.71,36.51],[-62.18,50.29],[-78.82,75.37],[-115.01,71.18],[-128.72,55.55]],[[-262.58,6.8],[-263.94,47.06],[-273.84,72.76],[-294.87,86.13],[-302.94,69.39]],[[-15.45,16.12],[0.23,5.64],[11.14,9.42],[-2.88,19.29],[10.03,24.14]],[[1.11,29.46],[-1.84,53.09],[0.01,86.08]]]],
    ];
    for (const [word, strokes] of cases) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} maqsura raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} maqsura text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: اتجاها ى/ي وإنقاذ الألف العارية وكرسي الهمزة */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const [word, text] of [["أولى", "أولى"], ["أولي", "أولي"],
        ["اولي", "أولي"], ["اولى", "اولى"], ["متى", "متى"],
        ["متي", "متي"], ["أقصى", "أقصى"], ["أقصي", "أقصي"],
        ["أدنى", "أدنى"], ["أدني", "أدني"], ["منحنى", "منحنى"],
        ["رئيسي", "رئيسي"], ["رئيسى", "رئيسى"], ["زوجي", "زوجي"],
        ["زوجى", "زوجى"], ["هدى", "هدى"], ["سلمى", "سلمى"],
        ["ليلى", "ليلى"], ["أذن", "أذن"], ["إذن", "إذن"],
        ["اذن", "إذن"], ["يد", "يد"], ["عوامل", "عوامل"]]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} maqsura guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, text,
        `${word} maqsura guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic dot signature blocks same-body alt theft", async () => {
    /* شك البديل داخل عائلة الجسم الواحد يسرق كلمة حقيقية نقطتها
       مرسومة صراحة: جدود تُقرأ حدود نصًا 37/90 وانجراف انحراف
       36/90 وأوحد أوجد 17/90 وأجر آخر 4/90 وخامها كله صحيح
       90/90 ومسافة الحرف واثقة (أقصاها 0.0502) لأن بديل ح/خ
       لعنقود ج (وح لعنقود ح) قريب، بينما توقيع نقاط العنقود
       مخالف لتوقيع الجار القاموسي في 90/90 (ج [0,1] وح [0,0]
       وخ [1,0] ثابتة 90/90 لكلٍّ؛ قياس اهتزاز ±3.5% وتباين
       حجم ±6%، 30×3، بذور 0859). فبديل لا يطابق توقيع نقاط
       العنقود ليس شكًا في كل عائلات الجسم الواحد المنقّطة.
       حدّ صريح: نقطة ضاعت أو انزاحت فعلًا فصار التوقيع توقيع
       الجار يبقى شك البديل كما كان، وخام بمسافة حرف فوق 0.07
       يبقى مشكوكًا بمسافته وحده، وإنقاذ عجم→حجم (توقيعا ع وح
       [0,0] معًا) ومسابل→مسائل (ئ خارج الجدول) كما هما */
    for (const [word, strokes] of [
      ["جدود",[[[62.43,10.13],[44.99,17.16],[39.17,30.66],[41.59,42.98],[70.34,44.12]],[[244.99,7.78],[225.78,5.92],[213.91,19.1],[240.42,21.52],[235.76,37.85],[219.58,46.25],[203.89,38.12]],[[174.55,10.77],[157.19,15.3],[149.08,30.23],[153.7,43.86],[184.91,44.98]],[[120.09,19.69],[128.07,30.93],[117.6,45.28],[100.42,44.07],[91.06,35.2]],[[219.96,30.52],[221.21,32.53]],[[116.99,8.89],[119.68,9.69],[122.88,10.16],[124.78,12.15],[126.2,15.57],[126.08,17.46],[124.26,19.91],[122.85,21.87],[119.51,20],[114.1,22.61],[113.5,21.13],[111.78,18.19],[109.61,15.46],[109.5,13.73],[111.4,11.75],[115.14,10.37],[116.81,8.32]]]],
      ["انجراف",[[[243.94,8.02],[224.28,6.39],[213.03,19.44],[238.97,21.39],[236.49,37.76],[219,48.07],[203.44,37.7]],[[299.13,13.37],[296.03,29.17],[285.62,41.56],[268.11,39.99],[262.89,21.31]],[[112.28,4.04],[110.94,25.96],[107.91,51.64]],[[218.92,28.03],[221.93,29.55]],[[58.79,7],[63.36,10.49]],[[62.04,13.21],[63.61,14.16],[68.34,15.27],[69.43,18.63],[69.67,20.67],[70.13,23.45],[68.63,24.09],[63.88,26.99],[61.59,29.16],[57.55,27.67],[56.95,27.5],[53.08,23.02],[55.26,20.46],[54.22,16.75],[55.56,15.08],[56.76,15.19],[62.69,13.39]],[[338.08,3.4],[337.68,29.3],[336.21,49.94]],[[184.28,9.45],[173.94,30],[159.4,44.56],[148.78,36.86]],[[70.58,25.86],[66.85,39.59],[52.25,45.18],[40.06,36.89],[38.51,25.37]],[[279.8,19.53],[280.3,20.76]]]],
      ["أوحد",[[[83.66,11.87],[59.5,19.22],[50.02,38.41],[56.96,59.03],[94.38,57.97]],[[298.81,21.05],[298.9,44.61],[296.32,68.37]],[[290.2,12.62],[296.98,4.15],[308.36,8.71],[297.44,18.09],[307.3,15.44]],[[172.96,12.81],[150.22,8.73],[130.83,26.62],[167.59,27.06],[163.88,52.21],[143.29,64.3],[120.24,54.62]],[[236.45,7.94],[238.89,9.5],[240.58,13.59],[244.9,15.47],[247.31,19.2],[246.27,22.97],[243.8,26.12],[240.6,25.99],[235.02,27.39],[231.2,26.01],[227.06,24.49],[222.39,20.87],[223.24,18.64],[223.6,16.8],[227.55,9.32],[231.49,12.08],[236.85,10.17]],[[234.88,27.49],[250.43,40.92],[236.25,63.3],[207.61,58.32],[193.44,44.65]]]],
    ]) {
      const r = H.recognizeArabicWord(strokes.map(pts => stroke(pts)));
      assert.strictEqual(r.rawText, word,
        `${word} dotsig raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} dotsig text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: كلمات الجسم الواحد وإنقاذا عجم ومسابل */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const [word, text] of [["جدود", "جدود"], ["انجراف", "انجراف"],
        ["أوحد", "أوحد"], ["أجر", "أجر"], ["جبر", "جبر"], ["حبر", "حبر"],
        ["خبر", "خبر"], ["شرعة", "شرعة"], ["سرعة", "سرعة"],
        ["غادة", "غادة"], ["عادة", "عادة"], ["عجم", "حجم"],
        ["مسابل", "مسائل"], ["ضلع", "ضلع"], ["صلح", "صلح"],
        ["طول", "طول"], ["ظلال", "ظلال"], ["درس", "درس"], ["ذكي", "ذكي"],
        ["رسم", "رسم"], ["زاد", "زاد"], ["حجم", "حجم"], ["خارج", "خارج"],
        ["جذر", "جذر"], ["حذر", "حذر"], ["أولى", "أولى"],
        ["عوامل", "عوامل"], ["يد", "يد"]]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} dotsig guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, text,
        `${word} dotsig guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic second-template hamza hook is not deleted as a mark", async () => {
    /* خطاف الهمزة الصغير (قالب ئ/أ الثاني: رأس مفتوح ينتهي ذيله
       وسط عرضه لا عند أقصى يمينه) كان يُحذف كتشكيل فيُقرأ صحن ئ
       وحده ب/ن: قياس قوالب ثانية 30×3 بذور 0959، دائرة خامها
       38/90 وقائمة 19/90 ومسائل 24/90 وفائدة 30/90 وسائل 28/90
       ومائدة 37/90، بينما قالب ئ الأول 3959/3960 نصًا وخامًا.
       دورانه الموقّع وسيطه 171° فيُصنَّف حلقيًا، ومساحة صندوقه
       وسيطها 0.037 من مربع المقياس دون حارس المساحة، وتباعد
       طرفيه وسيطه 0.72 من عرضه دون حارس الطرفين. الفارق
       البنيوي: بدايته عند أقصى يساره ونهايته ليست عند أقصى
       يمينه وإغلاق مساره فضفاض ومساره طويل نسبة لعرضه وارتفاعه
       واضح؛ محاكاة 20000 محاولة لكل شكل باهتزاز ±3.5% تحمي
       الخطاف في 19623 ولا تحمي ضمة/سكون/فتحة/شدة (0.7 و1.0)
       إلا 1 من 160000. حدّ صريح: خطاف مرسوم بذيل ممتد لأقصى
       يمينه يبقى على الحرّاس القدامى، وعلامة تبدأ أقصى يسارها
       وتنتهي وسطها بإغلاق فضفاض قد تُحمى فتُقرأ همزة خامًا */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const drawTpl = (word, idx) => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][Math.min(idx, TPL[ch].length - 1)];
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) =>
            [ox + x * size, y * size])));
      });
      return out;
    };
    for (const word of ["دائرة", "قائمة", "مسائل", "فائدة", "سائل",
        "مائدة"]) {
      const r = H.recognizeArabicWord(drawTpl(word, 1));
      assert.strictEqual(r.rawText, word,
        `${word} second-hook raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} second-hook text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: قالب ئ الأول، وؤ الثاني، وعلامات فوق صحن/و/س */
    for (const word of ["رئيسي", "مسائل", "دائرة", "قائمة"]) {
      const r = H.recognizeArabicWord(drawTpl(word, 0));
      assert.strictEqual(r.rawText, word,
        `${word} first-hook guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} first-hook guard text got ${r.text}`);
    }
    for (const word of ["مؤشر", "سؤال", "مؤمن", "رؤوس", "رئيس",
        "بيئة"]) {
      const r = H.recognizeArabicWord(drawTpl(word, 1));
      assert.strictEqual(r.rawText, word,
        `${word} second-template guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} second-template guard text got ${r.text}`);
    }
    const MARKS = {
      damma: [[0.46, 0.12], [0.4, 0.04], [0.5, 0.01], [0.58, 0.06],
              [0.54, 0.13], [0.66, 0.16]],
      sukun: Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [0.5 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08]; }),
      shadda: [[0.34, 0.10], [0.44, 0.02], [0.52, 0.10], [0.60, 0.02],
               [0.68, 0.10]],
    };
    for (const [word, mark] of [["بحر", "damma"], ["بيت", "damma"],
        ["يوم", "sukun"], ["ورد", "damma"], ["قلم", "sukun"],
        ["سلم", "shadda"], ["بحر", "shadda"]]) {
      const size = 72, chars = [...word], tpl = MARKS[mark];
      const xs = tpl.map(p => p[0]), ys = tpl.map(p => p[1]);
      const bcx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cx = (chars.length - 1) * 1.05 * size + 0.525 * size;
      const markStroke = stroke(tpl.map(([x, y]) =>
        [cx + (x - bcx) * 0.7 * size,
         -0.03 * size + (y - Math.min(...ys)) * 0.7 * size]));
      const r = H.recognizeArabicWord(
        [...drawTpl(word, 0), markStroke]);
      assert.strictEqual(r.rawText, word,
        `${word}+${mark} mark guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+${mark} mark guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic small flat fatha/kasra/tanween is a mark", async () => {
    /* فتحة/كسرة/تنوين بمقياس 0.7 فوق أول حرف أو تحته كانت تبقى
       فتُقرأ حرفًا (قياس 30×3 بذور 1059: فتحة نص 2173/3600
       وخام 2164، كسرة 2014/1963، تنوين 1451/1438، بينما ضمة
       3594 وسكون 3600 وشدة 3558): مسارها الاسمي 0.198 من مقياس
       الحرف دون عتبة حجم العلامة 0.22×markRefH فلا تدخل الحذف
       أصلًا، وإن دخلت فوق جسم حامل همزة (و/صحن) بنسبة
       عرض/ارتفاع دون 2.2 بقيت كخطاف لأن فحص الشكل الحلقي لا
       يراها. الفارق البنيوي: ضربة مستقيمة مسطحة (مسارها
       ≤1.35×عرضها) أعرض بوضوح من نقطة حرف نسبة لجسمها
       (عرضها فوق 0.21×عرض الجسم ومسارها فوق 0.22×عرضه
       وكلاهما فوق 0.16×ارتفاعه)؛
       محاكاة 40000 محاولة لكل شكل باهتزاز ±3.5% وحجم ±6%:
       الفتحة بهذه الصفة 75.8% فأكثر فوق أي حرف، ونقطة الحرف
       صفر من 40000 وخطاف ئ الثاني 0. حدّ صريح:
       فتحة مرسومة صغيرة العرض نسبة لجسمها أو منحنية بمسار
       يتجاوز 1.35×عرضها تبقى كما كانت، ومدة آ فوق ألف محمية
       بحارس الألف قبلها، وفتحة منفصلة العنقود عن حرفها خارج
       الشريحة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const MARKS = {
      fatha: [[[0.36, 0.16], [0.62, 0.05]]],
      kasra: [[[0.36, 1.0], [0.62, 1.1]]],
      tanween: [[[0.36, 0.14], [0.62, 0.04]], [[0.36, 0.22], [0.62, 0.12]]],
      damma: [[[0.46, 0.12], [0.4, 0.04], [0.5, 0.01], [0.58, 0.06],
               [0.54, 0.13], [0.66, 0.16]]],
      sukun: [Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [0.5 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08]; })],
      shadda: [[[0.34, 0.10], [0.44, 0.02], [0.52, 0.10], [0.60, 0.02],
                [0.68, 0.10]]],
    };
    const drawMark = (word, mark) => {
      const size = 72, chars = [...word], tpl = MARKS[mark];
      const bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = mark === "kasra"
        ? 1.03 * size - (bb[3] - bb[1]) * 0.7 * size / 2
        : -0.03 * size + (bb[3] - bb[1]) * 0.7 * size / 2;
      return [...drawWord(word), ...tpl.map(pts => stroke(pts.map(([x, y]) => [
        cx + (x - (bb[0] + bb[2]) / 2) * 0.7 * size,
        cy + (y - (bb[1] + bb[3]) / 2) * 0.7 * size])))];
    };
    for (const [word, mark] of [["ورد", "fatha"], ["بحر", "fatha"],
        ["بيت", "fatha"], ["سلم", "fatha"], ["يوم", "fatha"],
        ["قلم", "fatha"], ["كتاب", "fatha"], ["ورد", "kasra"],
        ["بحر", "kasra"], ["سلم", "kasra"], ["ورد", "tanween"],
        ["بحر", "tanween"], ["يوم", "tanween"]]) {
      const r = H.recognizeArabicWord(drawMark(word, mark));
      assert.strictEqual(r.rawText, word,
        `${word}+${mark} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+${mark} text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: نقاط ذ/غ/ة لا تُحذف، وخطافات ومدة تبقى،
       وعلامات حلقية/شدة فوق أول حرف تُحذف كما كانت */
    for (const word of ["ذهب", "غيم", "مدرسة", "قسمة", "رئيسي",
        "مؤشر", "آحاد", "دائرة", "قائمة", "ثعلب", "ظل", "ضوء"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} flat-mark guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} flat-mark guard text got ${r.text}`);
    }
    for (const [word, mark] of [["ورد", "damma"], ["يوم", "sukun"],
        ["سلم", "shadda"], ["بحر", "shadda"]]) {
      const r = H.recognizeArabicWord(drawMark(word, mark));
      assert.strictEqual(r.rawText, word,
        `${word}+${mark} guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+${mark} guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic narrow tanween pair is a mark", async () => {
    /* ضربتا التنوين يجب أن تُحذفا معًا، وكلٌّ منهما وحدها دون صفة
       العلامة المسطحة في نحو ربع المحاولات فوق جسم عريض (قياس
       اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 1159: تنوين فوق
       أول حرف 40 كلمة نصه 2696/3600 وخامه 2699، أسوأه وقت 49/90
       وباب/نار 50 وسوق/طير 51 وتمر 52، بينما فتحة 3121 وكسرة
       3104): صفة المفردة تشترط عرضًا فوق 0.21×عرض الجسم ومسارًا
       فوق 0.22×عرضه، وعرض الضربة الاسمي 0.182 من المقياس فوق
       جسم عرضه ~0.76 فيسقط شرطًا واحدًا على الأقل في نحو 43%
       من المحاولات لزوج الضربتين معًا. الفارق البنيوي الزوج
       نفسه: ضربتان مسطحتان مستقيمتان متوازيتان بميل نازل من
       اليسار لليمين كالفتحة متقاربتا العرض والمركز أفقيًا فوق
       الجسم أو تحته — أزواج نقاط الحروف (ت/ث/ش/ة/ق/ي)
       متجاورة أفقيًا بمراكز متباعدة وميلها صاعد فلا تحققها
       (محاكاة 40000 محاولة لكل شكل: الزوج بصفته 97–98.4% فوق
       أي جسم عريض، وأزواج النقاط صفر من 360000، وفتحة+نقطة
       غ/خ/ش مهتزة لأقصى عرضها 16–32 من 40000 بشرط الميل
       مقابل 465–553 بدونه). حدّ صريح: تنوين مرسوم بضربتين
       متباعدتي المركز أو مختلفتي العرض كثيرًا أو منحنيتين أو
       صاعدتين يبقى على صفة المفردة، ونقطة مرسومة عريضة نازلة
       الميل تحت فتحة قد تُحذف معها */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const TANWEEN = [[[0.36, 0.14], [0.62, 0.04]],
                     [[0.36, 0.22], [0.62, 0.12]]];
    const FATHA = [[[0.36, 0.16], [0.62, 0.05]]];
    const drawMark = (word, tpl, scale, below) => {
      const size = 72, chars = [...word], bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = below
        ? 1.03 * size - (bb[3] - bb[1]) * scale * size / 2
        : -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...tpl.map(pts => stroke(pts.map(([x, y]) => [
        cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
        cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    /* تنوين ضيق (0.55) فوق أول حرف: كل ضربة وحدها دون صفة
       المفردة، والزوج معًا علامة */
    for (const word of ["تمر", "نار", "بيت", "سوق", "وقت", "باب",
        "طير", "يوم"]) {
      const r = H.recognizeArabicWord(drawMark(word, TANWEEN, 0.55));
      assert.strictEqual(r.rawText, word,
        `${word}+narrow-tanween raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+narrow-tanween text got ${r.text} raw ${r.rawText}`);
    }
    /* تنوين ضيق تحت أول حرف (تنوين كسر) بنفس الصفة */
    for (const word of ["تمر", "بيت"]) {
      const r = H.recognizeArabicWord(drawMark(word, TANWEEN, 0.55, true));
      assert.strictEqual(r.rawText, word,
        `${word}+narrow-tanween-below raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+narrow-tanween-below text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: أزواج نقاط ت/ث/ش/ة/ق/ي وخطافات ومدة لا تُحذف،
       وفتحة فوق غ لا تسحب نقطتها معها */
    for (const word of ["تمر", "ثعلب", "شمس", "مدرسة", "قسمة", "بيت",
        "رئيسي", "مؤشر", "آحاد", "دائرة", "قائمة", "ذهب", "ظل",
        "ضوء"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} tanween-pair guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} tanween-pair guard text got ${r.text}`);
    }
    const r = H.recognizeArabicWord(drawMark("غيم", FATHA, 0.7));
    assert.strictEqual(r.rawText, "غيم",
      `غيم+fatha guard raw got ${r.rawText}`);
    assert.strictEqual(r.text, "غيم",
      `غيم+fatha guard text got ${r.text} raw ${r.rawText}`);
  });
  await checkAsync("arabic narrow single fatha/kasra is a mark", async () => {
    /* بقايا العلامة المسطحة المفردة أكبر خاسر متبقٍّ (قياس اهتزاز
       ±3.5% وتباين حجم ±6%، 30×3، بذور 1159: فتحة 0.7 فوق أول
       حرف 40 كلمة 3121/3600 وكسرة 3104، أسوأها كسرة بحر 59/90
       وفتحة ورد 61/90): شرطا العرض 0.21/0.22×عرض الجسم هما
       الساقطان (محاكاة 40000 محاولة: فوق جسم و عرض الضربة يسقط
       في 7918 ومسارها في 4485 مقابل 237 لشرط الارتفاع)، لأن
       عرضها الاسمي 0.182 من المقياس فوق جسم عرضه ~0.76.
       الفارق البنيوي: تخفيف عتبتي العرض وحدهما إلى 0.17/0.18
       مع إبقاء عتبة الارتفاع 0.16 كما هي، وبشرط ميل هندسي نازل
       من اليسار لليمين فوق الجسم كشكل الفتحة (نقطة الحرف ميلها
       صاعد اسميًا +0.89؛ بلا شرط الميل حُذفت نقطة ذ المهتزة في
       927 من 40000 محاكاة ونقطة ف في 279 وز في 110، وبشرطه
       26 و7 و1 فقط)، ودون شرط ميل تحت الجسم لأن نقاط ما تحته
       على أجسام عريضة (ب/ي عرضهما 0.76 فعتبة العرض المخففة
       0.129 فوق أقصى عرض نقطة مهتزة ~0.118، صفر من 40000).
       محاكاة 40000 لكل شكل: فتحة 0.7 فوق جسم عريض من
       30311–31854 إلى 38337–38728، وكسرة 0.7 من 30153–31763
       إلى 38452–38872، وفتحة/كسرة 0.55 من ~11–13 ألفًا إلى
       ~25.6–27.8 ألفًا. حدّ صريح: فتحة مرسومة صاعدة الميل أو
       أضيق من العتبات المخففة تبقى على الصفة القديمة، ونقطة
       مرسومة عريضة نازلة الميل فوق جسم ضيق قصير (ذ/ف) قد
       تُحذف (26/7 من 40000 محاكاة)، وفتحة منفصلة العنقود عن
       حرفها خارج الشريحة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const FATHA = [[[0.36, 0.16], [0.62, 0.05]]];
    const KASRA = [[[0.36, 1.0], [0.62, 1.1]]];
    const drawMark = (word, tpl, scale, below) => {
      const size = 72, chars = [...word], bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = below
        ? 1.03 * size - (bb[3] - bb[1]) * scale * size / 2
        : -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...tpl.map(pts => stroke(pts.map(([x, y]) => [
        cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
        cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    /* فتحة ضيقة (0.55) فوق أول حرف عريض: دون صفة المفردة القديمة */
    for (const word of ["ورد", "بحر", "سلم", "طير", "تمر", "بيت",
        "باب", "نار", "سوق", "وقت"]) {
      const r = H.recognizeArabicWord(drawMark(word, FATHA, 0.55));
      assert.strictEqual(r.rawText, word,
        `${word}+narrow-fatha raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+narrow-fatha text got ${r.text} raw ${r.rawText}`);
    }
    /* كسرة ضيقة (0.55) تحت أول حرف عريض بنفس التخفيف */
    for (const word of ["بحر", "ورد", "سلم", "تمر", "بيت"]) {
      const r = H.recognizeArabicWord(drawMark(word, KASRA, 0.55, true));
      assert.strictEqual(r.rawText, word,
        `${word}+narrow-kasra raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+narrow-kasra text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: نقاط ذ/ز/ف/غ/ة/ش/ق/ي وخطافات ومدة لا تُحذف،
       وفتحة فوق غ لا تسحب نقطتها، وكسرة تحت ي لا تسحب نقطتيها */
    for (const word of ["ذهب", "زاوية", "غيم", "مدرسة", "رئيسي",
        "مؤشر", "آحاد", "دائرة", "قائمة", "ثعلب", "ظل", "ضوء",
        "شمس", "قسمة", "بيت", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} narrow-mark guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} narrow-mark guard text got ${r.text}`);
    }
    const rg = H.recognizeArabicWord(drawMark("غيم", FATHA, 0.55));
    assert.strictEqual(rg.rawText, "غيم",
      `غيم+narrow-fatha guard raw got ${rg.rawText}`);
    assert.strictEqual(rg.text, "غيم",
      `غيم+narrow-fatha guard text got ${rg.text} raw ${rg.rawText}`);
    const ry = H.recognizeArabicWord(drawMark("يوم", KASRA, 0.55, true));
    assert.strictEqual(ry.rawText, "يوم",
      `يوم+narrow-kasra guard raw got ${ry.rawText}`);
    assert.strictEqual(ry.text, "يوم",
      `يوم+narrow-kasra guard text got ${ry.text} raw ${ry.rawText}`);
  });
  await checkAsync("arabic narrow single mark over tall body is a mark", async () => {
    /* بقايا المفردة الضيقة فوق الأجسام الطويلة (قياس اهتزاز ±3.5%
       وتباين حجم ±6%، 30×3، بذور 1259: فتحة 0.55 نصها 2799/3600
       وكسرة 2742، أسوأها كسرة خبز 46/90 وفتحة طير 54 وخط 55):
       شرط الارتفاع 0.16×ارتفاع الجسم هو الساقط الأكبر فوق الأجسام
       الطويلة — محاكاة 40000 محاولة لكل شكل: فوق خ بمقياس 0.55
       عرض الضربة دون 0.16×ارتفاع الجسم في 22277 ومسارها في
       14594، مقابل 11614 لشرط عرض الجسم و1401 لنسبة
       المسار/العرض و1192 للميل؛ وفوق غ 22179 مقابل 2934 لشرط
       العرض. الفارق البنيوي: تخفيف معامل الارتفاع وحده إلى 0.14
       في صفة المفردة الضيقة (شرطا العرض 0.17/0.18 والميل النازل
       فوق الجسم كما هي حرّاس النقاط): محاكاة 40000 لكل شكل ترفع
       فتحة 0.55 فوق خ من 17132 إلى 25309 وفوق غ من 17242 إلى
       26183 وفوق ق من 17759 إلى 26372 وفوق ش من 19464 إلى
       25558، بينما حذف نقطة ة خطأً بلا حارس إضافي يبلغ 25+20
       من 40000 بقالبها الأول و39+46 بالثاني، ونقطتا ة
       منزاحتان عن مركز جسمهما بنحو ربع عرضه بينما العلامة
       ممركزة على حرفها، فبشرط تمركز أفقي |Δcx| ≤ 0.15×عرض
       الجسم هبط حذف نقطة ة إلى صفر من 40000 بقالبها معًا
       ونقطة ف إلى صفر ونقطة ذ من 53 إلى 15 دون كلفة علامة
       تذكر (إلغاء شرط الارتفاع كليًا بسقف مرجعه بعرض الجسم
       يرفع العلامة أكثر لكنه يفتح نقطة ة إلى 186+190 بالثاني
       فمرفوض هذه الشريحة). حدّ صريح: فتحة أضيق من العتبات
       المخففة أو صاعدة الميل أو منحنية أو منزاحة أفقيًا عن
       مركز جسمها بأكثر من 0.15×عرضه تبقى على الصفة القديمة،
       ونقطة مرسومة عريضة نازلة الميل ممركزة فوق غ قد تُحذف
       (22 من 40000 محاكاة)، وعلامة منفصلة العنقود عن حرفها
       خارج الشريحة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const FATHA = [[[0.36, 0.16], [0.62, 0.05]]];
    const KASRA = [[[0.36, 1.0], [0.62, 1.1]]];
    const drawMark = (word, tpl, scale, below) => {
      const size = 72, chars = [...word], bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = below
        ? 1.03 * size - (bb[3] - bb[1]) * scale * size / 2
        : -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...tpl.map(pts => stroke(pts.map(([x, y]) => [
        cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
        cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    /* فتحة ضيقة (0.55) فوق جسم طويل خ/غ/ق: دون شرط الارتفاع القديم */
    for (const word of ["خبز", "غيم", "قلم", "شمس", "كتاب", "مثلث"]) {
      const r = H.recognizeArabicWord(drawMark(word, FATHA, 0.55));
      assert.strictEqual(r.rawText, word,
        `${word}+tall-narrow-fatha raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+tall-narrow-fatha text got ${r.text} raw ${r.rawText}`);
    }
    /* كسرة ضيقة (0.55) تحت جسم طويل بنفس التخفيف */
    for (const word of ["خبز", "غيم", "قلم", "طول", "ضوء"]) {
      const r = H.recognizeArabicWord(drawMark(word, KASRA, 0.55, true));
      assert.strictEqual(r.rawText, word,
        `${word}+tall-narrow-kasra raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+tall-narrow-kasra text got ${r.text} raw ${r.rawText}`);
    }
    /* حرّاس نظيفة: نقاط ة/غ/ق/ذ/ز/ف/ش/ض/ظ/ث وخطافات ومدة لا تُحذف،
       وكسرة تحت ي لا تسحب نقطتيها */
    for (const word of ["مدرسة", "دائرة", "قائمة", "زاوية", "هندسة",
        "غيم", "قسمة", "ذهب", "ظل", "ضوء", "ثعلب", "شمس", "رئيسي",
        "مؤشر", "آحاد", "بيت", "فهم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} tall-mark guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} tall-mark guard text got ${r.text}`);
    }
    const ry = H.recognizeArabicWord(drawMark("يوم", KASRA, 0.55, true));
    assert.strictEqual(ry.rawText, "يوم",
      `يوم+tall-narrow-kasra guard raw got ${ry.rawText}`);
    assert.strictEqual(ry.text, "يوم",
      `يوم+tall-narrow-kasra guard text got ${ry.text} raw ${ry.rawText}`);
  });
  await checkAsync("arabic very small fatha/kasra over short body is a mark", async () => {
    /* فتحة/كسرة صغيرة جدًا (0.30–0.45) فوق جسم قصير أو تحته
       كانت تُقرأ نقطة حرف (فحص نظيف: فتحة 5/10 و5/10 و6/10
       وكسرة 4/10 و4/10 و5/10؛ قياس اهتزاز ±3.5% وحجم ±6%،
       30×3، بذور 1559: فتحة 0.30 نصها 1407/3600 و0.40
       1807 وكسرة 1278 و1729): عرضها داخل مدى نقطة مهتزة،
       فالفارق الميل الأشدّ من ‎-0.35 فوق الجسم (النقطة
       +0.89)، وتحت الجسم ارتفاعه فوق 0.80×عرضه وتمركز
       0.10×عرضه وميل 0.05–0.70 (محاكاة 20000 لكل حرف:
       التقاط فتحة 0.40 من 125380 إلى 222501/500000 وكسرة
       0.40 من 141888 إلى 292826/520000، وحذف نقاط فوق
       الجسم 60/620000 وتحت الجسم صفر). حدّ صريح: كسرة
       صغيرة تحت صحن ب/ت/ث/ي لا تغطيها الصفة (بحر→يحر)،
       وفتحة ميلها أخفّ من ‎-0.35 تبقى، ونقطة عريضة نازلة
       الميل بشدة فوق غ قد تُحذف */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const FATHA = [[[0.36, 0.16], [0.62, 0.05]]];
    const KASRA = [[[0.36, 1.0], [0.62, 1.1]]];
    const drawMark = (word, tpl, scale, below) => {
      const size = 72, chars = [...word], bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = below
        ? 1.03 * size - (bb[3] - bb[1]) * scale * size / 2
        : -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...tpl.map(pts => stroke(pts.map(([x, y]) => [
        cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
        cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const scale of [0.3, 0.4])
      for (const word of ["سلام", "نور", "بحر", "علم", "خبز", "غيم",
          "قلم", "فهم", "سلم", "تمر"]) {
        const r = H.recognizeArabicWord(drawMark(word, FATHA, scale));
        assert.strictEqual(r.rawText, word,
          `${word}+small-fatha${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+small-fatha${scale} text got ${r.text}`);
      }
    for (const word of ["سلام", "نور", "علم", "خبز", "غيم", "قلم",
        "فهم", "سلم", "تمر"]) {
      const r = H.recognizeArabicWord(drawMark(word, KASRA, 0.4, true));
      assert.strictEqual(r.rawText, word,
        `${word}+small-kasra raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+small-kasra text got ${r.text}`);
    }
    /* مدة آ لا تُحذف حين تجاورها فتحة صغيرة فعلية */
    for (const scale of [0.3, 0.4, 0.55]) {
      const r = H.recognizeArabicWord(drawMark("آحاد", FATHA, scale));
      assert.strictEqual(r.rawText, "آحاد",
        `آحاد+small-fatha${scale} raw got ${r.rawText}`);
    }
    /* حرّاس نظيفة: نقاط ف/ق/غ/ة/ذ/ز/ش/ض/ظ/ث/ب/ي وخطافات ومدة */
    for (const word of ["فهم", "قلم", "قسمة", "غيم", "مدرسة", "دائرة",
        "قائمة", "زاوية", "هندسة", "ذهب", "ظل", "ضوء", "ثعلب",
        "شمس", "بيت", "رئيسي", "مؤشر", "آحاد"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} small-mark guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} small-mark guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic small kasra under saucer letter is a mark", async () => {
    /* كسرة صغيرة (0.30–0.45) تحت صحن ب/ت/ث/ي كانت تُقرأ
       نقطة ثانية (بحر→يحر وبيت→ييت ويوم→ةوم نظيفًا) لأن
       نسبة ارتفاع الصحن+نقاطه لعرضه دون شرط 0.80؛ قياس
       اهتزاز ±3.5% وحجم ±6%، 30×3، بذور 1859: كسرة تحت
       أول حرف 40 كلمة صحنية نصها 1194/3600 بمقياس 0.30
       و1871 بمقياس 0.40. الفارق أن الكسرة أسفل كل ضربات
       الباقي بما فيها نقاط الصحن، فالنسبة 0.65 مع شرطي
       الأسفل والصحن+نقطة في الباقي (محاكاة 20000 لكل شكل:
       التقاط كسرة 0.40 تحت ب 1377→12153 وتحت ي
       729→11972، وحذف نقطة ي نظيفة 3/40000). حدّ صريح:
       كسرة بين الصحن ونقطته لا أسفلها تبقى */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const KASRA = [[[0.36, 1.0], [0.62, 1.1]]];
    const drawKasra = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(KASRA);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = 1.03 * size - (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...KASRA.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const scale of [0.3, 0.4, 0.45])
      for (const word of ["بيت", "بحر", "باب", "بنت", "تمر",
          "ثعلب", "يوم", "يمين"]) {
        const r = H.recognizeArabicWord(drawKasra(word, scale));
        assert.strictEqual(r.rawText, word,
          `${word}+saucer-kasra${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+saucer-kasra${scale} text got ${r.text}`);
      }
    /* حرّاس نظيفة: نقاط ب/ي تحت الصحن ونقاط ت/ث فوقه لا تُحذف */
    for (const word of ["بيت", "بحر", "باب", "يوم", "يمين",
        "تمر", "ثعلب", "رئيسي"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} saucer-dot guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} saucer-dot guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic shallow-slope small fatha is a mark", async () => {
    /* فتحة صغيرة ضحلة الميل (ميلها الاسمي ‎-0.21) كانت
       تسقط بشرط الميل أشدّ من ‎-0.35 فتُقرأ نقطة (قياس
       اهتزاز ±3.5% وحجم ±6%، 30×3، بذور 1859: نصها
       1663/3600 بمقياس 0.30 و2127 بمقياس 0.40). تخفيف
       الميل وحده إلى ‎-0.05 يحذف نقاطًا نظيفة (52 إلى
       1996 من نحو 330000 مرشحة في محاكاة 20000 لكل
       حرف)، فالصفة الفرعية تشترط أن تكون الضربة فوق كل
       الباقي وممركزة 0.10×عرضه وأن يحمل الباقي نقطة
       الحرف أصلًا (واحدة أو ثلاث فأكثر) أو صحنًا عريضًا
       بلا نقاط: التقاط المحاكاة 0.30 من 90218 إلى
       149386/520000 و0.40 من 129833 إلى 232075، وحذف
       النقاط النظيفة لا يزيد إلا نقطة ق 1 إلى 10/40000.
       حدّ صريح: ضحلة فوق حرف غير منقّط بلا صحن أو فوق
       حرف بنقطتين (ت/ق/ة/ي) تبقى على صفة ‎-0.35 */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const word of ["ذهب", "زاوية", "غيم", "فهم"]) {
      const r = H.recognizeArabicWord(drawShallow(word, 0.3));
      assert.strictEqual(r.rawText, word,
        `${word}+shallow-fatha0.3 raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+shallow-fatha0.3 text got ${r.text}`);
    }
    for (const scale of [0.4, 0.45])
      for (const word of ["بحر", "خبز", "ثعلب", "شمس", "نور",
          "طول", "ضوء", "ظل", "بيت"]) {
        const r = H.recognizeArabicWord(drawShallow(word, scale));
        assert.strictEqual(r.rawText, word,
          `${word}+shallow-fatha${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+shallow-fatha${scale} text got ${r.text}`);
      }
    /* حرّاس نظيفة: نقاط ق/ت/ث/ش/ف/غ/ة/ي وخطافات ومدة */
    for (const word of ["قلم", "قسمة", "تمر", "ثعلب", "شمس",
        "فهم", "غيم", "مدرسة", "بيت", "يوم", "رئيسي",
        "مؤشر", "آحاد", "ظل", "ضوء"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} shallow-fatha guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} shallow-fatha guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic shallow fatha over undotted/two-dot letters",
    async () => {
    /* امتداد الصفة الضحلة فوق غير المنقّط بلا صحن وذي
       النقطتين بعرض ضربة فوق 0.19/0.16×عرض الباقي:
       محاكاة 20000 لكل حرف التقطت الضحلة فوق 12 غير
       منقّط 0.40 من 70523 إلى 102562/240000 وفوق
       ت/ق/ة/ي من 19797 إلى 35159/80000، وحذف النقاط
       النظيفة زاد من 61 إلى 67/380560 فقط (غ +5/20000
       ونقطة ث العليا 1). نظيفًا كانت تمر/يوم/تين بفتحة
       ضحلة 0.5 تُقرأ ثمر/ةوم/ثين. حدّ صريح: ضحلة
       ضيقة العرض نسبة لباقيها فوق هذين النوعين تبقى
       على صفة الميل ‎-0.35 */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale] of [["تمر", 0.5], ["يوم", 0.5],
        ["تين", 0.5], ["قلم", 0.45], ["كتاب", 0.4],
        ["مدرسة", 0.4], ["علم", 0.45]]) {
      const r = H.recognizeArabicWord(drawShallow(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+shallow-fatha${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+shallow-fatha${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة ث/ش العليا ونقطة غ/خ/ز/ض */
    for (const word of ["ثعلب", "شمس", "غيم", "خير", "زاوية",
        "ضوء", "تمر", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} shallow-ext guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} shallow-ext guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic narrow shallow fatha width-slope boundary",
    async () => {
    /* ضحلة ضيقة دون حارس العرض 0.19/0.16: حدّ خطي
       عرض/عرض الباقي + 0.20/0.15×|الميل| فوق
       0.22/0.18 يعوّض فيه اشتداد الميل النازل ضيق
       العرض (نقطة الحرف ميلها الاسمي +0.89 والفتحة
       ‎-0.21). محاكاة 20000 لكل حرف: الضحلة فوق 12
       غير منقّط 0.45 من 122574 إلى 129245/240000
       وفوق ت/ق/ة/ي من 43083 إلى 46128/80000، وحذف
       النقاط النظيفة 67 إلى 73/380560 (بذور جديدة
       70 إلى 79/380233، خطافات صفر زيادة). نظيفًا
       كانت علم/دائرة بضحلة 0.4 غلم/ذائرة وتمر/يوم/
       تين بضحلة 0.45 ثمر/ثوم/ثين. حدّ صريح: حساب
       بضحلة 0.5 تبقى خساب */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale] of [["علم", 0.4], ["دائرة", 0.4],
        ["تمر", 0.45], ["يوم", 0.45], ["تين", 0.45]]) {
      const r = H.recognizeArabicWord(drawShallow(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+narrow-shallow${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+narrow-shallow${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة ث/ش العليا ونقطة غ/خ/ز/ض */
    for (const word of ["ثعلب", "شمس", "غيم", "خير", "زاوية",
        "ضوء", "ذرة", "تمر", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} narrow-shallow guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} narrow-shallow guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic narrow flat shallow fatha over loop/tall body",
    async () => {
    /* ضحلة ضيقة مسطحة فوق جسم بلا توأم منقّط (حلقة
       م/ه/و أو طول ك/ل فوق 1.6×العرض): لا حرفَ = ذلك
       الجسم + نقطة فوقه فتُحذف بلا حارس عرض داخل صفة
       الضحلة. محاكاة 20000 لكل حرف: الضحلة فوق 12
       غير منقّط 0.30 من 64189 إلى 73147/240000 و0.45
       من 129245 إلى 133906، وحذف النقاط النظيفة ثابت
       73/380560 (بذور جديدة 70 ثابتًا، خطافات صفر
       زيادة؛ عتبة طول 1.4 رُفضت بحذف 93). نظيفًا
       كانت هندسة بضحلة 0.35/0.3 ةندسة. حدّ صريح:
       حساب بضحلة 0.5 تبقى
       خساب (ح توأمها خ) */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale] of [["هندسة", 0.35], ["هندسة", 0.3],
        ["مدرسة", 0.3], ["كتاب", 0.3], ["لون", 0.3]]) {
      const r = H.recognizeArabicWord(drawShallow(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+loop-tall-shallow${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+loop-tall-shallow${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة غ/خ/ف/ق وخطاف ؤ/ئ */
    for (const word of ["غيم", "خير", "فهم", "قلم", "مؤشر",
        "رئيسي", "ثعلب", "شمس"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} loop-tall guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} loop-tall guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic narrow flat shallow fatha over dotted-twin body",
    async () => {
    /* ضحلة ضيقة مسطحة فوق جسم توأم منقّط (ح/ع/د/ر/س/
       ط/ص): تمركز شديد وفجوة رأسية فوق الجسم (≤0.02
       وفجوة >0.10×ارتفاعه وعرض >0.16×عرضه، أو ≤0.04
       وفجوة >0.25 وعرض >0.15) داخل صفة الضحلة وبلا
       نقاط في الباقي. محاكاة 20000 لكل حرف: الضحلة
       فوق 12 غير منقّط 0.30 من 73147 إلى
       76448/240000 و0.45 من 133906 إلى 138398، وفوق
       أجسام التوائم السبعة 0.30 من 33454 إلى
       37227/140000 و0.45 من 73699 إلى 79499، وحذف
       النقاط النظيفة ثابت 73/380560 (بذور جديدة 65
       ثابتًا، خطافات صفر زيادة؛ التمركز وحده 0.03
       رُفض بحذف 192). نظيفًا كانت حساب بضحلة 0.5
       خساب ودرج/دائرة بضحلة 0.35 ذرج/ذائرة. حدّ
       صريح: طول بضحلة 0.3 تبقى ظول */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale] of [["حساب", 0.5], ["درج", 0.35],
        ["دائرة", 0.35], ["حاصل", 0.5], ["سطح", 0.45]]) {
      const r = H.recognizeArabicWord(drawShallow(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+twin-shallow${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+twin-shallow${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة خ/غ/ذ/ز/ض/ظ/ش/ف/ق */
    for (const word of ["خير", "غيم", "ذرة", "زاوية", "ضلع",
        "ظل", "شمس", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} twin-shallow guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} twin-shallow guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic shallow fatha centered/gap tiers widened",
    async () => {
    /* توسيع صفتي التمركز والفجوة فوق جسم توأم منقّط:
       تمركز ≤0.02 وعرض >0.15×عرض الجسم بلا شرط فجوة
       (كانت >0.16 وفجوة >0.10)، أو تمركز ≤0.06 وفجوة
       >0.30×ارتفاعه وعرض >0.16، داخل صفة الضحلة وبلا
       نقاط في الباقي. محاكاة 20000 لكل حرف: الضحلة
       فوق 12 غير منقّط 0.30 من 76448 إلى 77349/240000
       و0.45 من 138398 إلى 139670، وفوق أجسام التوائم
       السبعة 0.30 من 37227 إلى 38019/140000 و0.45 من
       79499 إلى 80765، وحذف النقاط النظيفة ثابت
       73/380560 (بذور جديدة 65 ثابتًا، خطافات صفر
       زيادة؛ اتحاد تمركز ≤0.04/فجوة >0.10/عرض >0.17
       رُفض بحذف 67 ببذور جديدة). نظيفًا كانت حساب/
       حجم/حاصل بضحلة 0.45 خساب/خجم/خاصل وعلم/عرض
       بضحلة 0.35 غلم/غرض. حدّ صريح: سفر/رجل بضحلة
       0.35 تبقى ففر/زجل وطول بضحلة 0.3 ظول */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallow = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale] of [["حساب", 0.45], ["حجم", 0.45],
        ["حاصل", 0.45], ["علم", 0.35], ["عرض", 0.35]]) {
      const r = H.recognizeArabicWord(drawShallow(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+twin-shallow-wide${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+twin-shallow-wide${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة خ/غ/ذ/ز/ض/ظ/ش/ف/ق */
    for (const word of ["خير", "غيم", "ذرة", "زاوية", "ضلع",
        "ظل", "شمس", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} twin-shallow-wide guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} twin-shallow-wide guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic shallow fatha left-offset and slope tiers",
    async () => {
    /* بين الصفات ومنزاحة فوق 0.06 فوق جسم توأم منقّط:
       اتجاه الانزياح الموقّع إشارة (نقاط ض/غ/ز يمينًا
       اسميًا وذ يسارًا بعيدًا وخ فجوتها صغيرة)، فصفة
       انزياح أيسر بين ‎-0.08 وصفر وفجوة >0.15×ارتفاع
       الجسم وعرض >0.16×عرضه، أو ميل أشدّ من ‎-0.12
       وتمركز ≤0.04 وفجوة >0.10 وعرض >0.17، داخل صفة
       الضحلة وبلا نقاط في الباقي. محاكاة 20000 لكل
       حرف: الضحلة فوق 12 غير منقّط 0.30 من 77349
       إلى 77775/240000 و0.45 من 139670 إلى 140656،
       وفوق أجسام التوائم السبعة 0.30 من 38019 إلى
       38407/140000 و0.45 من 80765 إلى 81938، وحذف
       النقاط النظيفة ثابت 73/380560 (مجموعتا بذور
       جديدة 74 و71 ثابتًا، خطافات صفر زيادة؛ عرض
       دون 0.15 رُفض بحذف +1 على الأقل في كل مجموعة
       وبوابة مسار 0.09 بحذف +91). نظيفًا كانت حساب/
       سطح/حاصل بضحلة 0.5 منزاحة يسارًا 0.05 خساب/
       فطح/خاصل. حدّ صريح: سفر/رجل بضحلة 0.35 تبقى
       ففر/زجل وطول بضحلة 0.3 ظول */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallowOff = (word, scale, dxFrac) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const bodyBb = bbox(TPL[word[0]][0]);
      const rw = (bodyBb[2] - bodyBb[0]) * size;
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size +
        dxFrac * rw;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale, dx] of [["حساب", 0.5, -0.05],
        ["سطح", 0.5, -0.05], ["حاصل", 0.5, -0.05],
        ["حساب", 0.5, 0.03]]) {
      const r = H.recognizeArabicWord(drawShallowOff(word, scale, dx));
      assert.strictEqual(r.rawText, word,
        `${word}+twin-shallow-left${scale}/${dx} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+twin-shallow-left${scale}/${dx} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة خ/غ/ذ/ز/ض/ظ/ش/ف/ق */
    for (const word of ["خير", "غيم", "ذرة", "زاوية", "ضلع",
        "ظل", "شمس", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} twin-shallow-left guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} twin-shallow-left guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic shallow fatha left-offset close-gap tier",
    async () => {
    /* انزياح أيسر بفجوة قريبة فوق جسم توأم منقّط:
       مقايضة فجوة صفة الانزياح الأيسر (>0.15، حارس
       نقطة خ) بالعرض، فانزياح بين ‎-0.08 وصفر
       وفجوة >0.02×ارتفاع الجسم وعرض >0.17×عرضه
       (أقصى عرض نقطة خ المهتزة ~0.155)، داخل صفة
       الضحلة وبلا نقاط في الباقي. محاكاة 20000 لكل
       حرف: الضحلة فوق 12 غير منقّط 0.30 من 77775
       إلى 77853/240000 و0.45 من 140656 إلى 140802،
       وفوق أجسام التوائم السبعة 0.30 من 38407 إلى
       38429/140000 و0.45 من 81938 إلى 82019، وحذف
       النقاط النظيفة ثابت 73/380560 (مجموعتا بذور
       جديدة 84 و75 ثابتًا، خطافات صفر زيادة؛ تمديد
       الانزياح دون ‎-0.08 والانزياح الأيمن والميل
       ‎-0.18 بتمركز 0.06 وعرض 0.16 كلها رُفضت
       بحذف +1 على الأقل في مجموعة بذور). نظيفًا
       كانت حساب بضحلة 0.5 منزاحة يسارًا 0.05
       ونازلة حتى فجوة 0.11 خساب وسطح بفجوة 0.07
       ئطح. حدّ صريح: سفر/رجل بضحلة 0.35 تبقى
       ففر/زجل وطول بضحلة 0.3 ظول */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHALLOW = [[[0.36, 0.105], [0.62, 0.05]]];
    const drawShallowOff = (word, scale, dxFrac, dyFrac) => {
      const size = 72, chars = [...word], bb = bbox(SHALLOW);
      const bodyBb = bbox(TPL[word[0]][0]);
      const rw = (bodyBb[2] - bodyBb[0]) * size;
      const rh = (bodyBb[3] - bodyBb[1]) * size;
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size +
        dxFrac * rw;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2 +
        dyFrac * rh;
      return [...drawWord(word), ...SHALLOW.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale, dx, dy] of [["حساب", 0.5, -0.05, 0.05],
        ["حساب", 0.5, -0.05, 0.1], ["سطح", 0.5, -0.05, 0.2]]) {
      const r = H.recognizeArabicWord(
        drawShallowOff(word, scale, dx, dy));
      assert.strictEqual(r.rawText, word,
        `${word}+twin-shallow-close${scale}/${dx}/${dy} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+twin-shallow-close${scale}/${dx}/${dy} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة خ/غ/ذ/ز/ض/ظ/ش/ف/ق */
    for (const word of ["خير", "غيم", "ذرة", "زاوية", "ضلع",
        "ظل", "شمس", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} twin-shallow-close guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} twin-shallow-close guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic flat-slope shallow fatha tier",
    async () => {
    /* فتحة مسطّحة الميل (ميل دون 0.06 حتى صاعدة
       قليلًا؛ بوابة ‎-0.05 تسقطها ولو أعرض من أي
       نقطة، وتخفيفها وحده بلا حرّاس حذف نقاط
       52 إلى 1996): مقايضة الميل بالعرض ‎(>0.17×
       عرض الجسم) والانزياح الموقّع ‎(-0.06..0)
       والفجوة ‎(>0.10×ارتفاعه)، ونقاط الباقي ليست
       اثنتين (ذي النقطتين رُفض بحذف نقطة ش +1
       ببذور جديدة، وميل بلا سقف بحذف نقطة خ +1).
       محاكاة 20000 لكل حرف: الضحلة فوق 12 غير
       منقّط 0.30 من 77853 إلى 80082/240000
       و0.45 من 140802 إلى 147581 و0.55 من
       158659 إلى 166965، وفوق أجسام التوائم
       السبعة 0.30 من 38429 إلى 39648/140000
       و0.55 من 97049 إلى 103332، وفوق ذي
       النقطة الواحدة 0.55 من 105361 إلى
       109870/140000 وفوق ث/ش من 30008 إلى
       31119/40000، وحذف النقاط النظيفة ثابت
       73/380560 (مجموعتا بذور جديدة 79 و72
       ثابتًا، خطافات همزة صفر زيادة في الثلاث).
       نظيفًا كانت حساب/سطح بمسطّحة 0.55 خساب/فطح.
       حدّ صريح: مسطّحة فوق ذي نقطتين أو منزاحة
       يمينًا أو بفجوة دون 0.10 تبقى على صفة
       الميل ‎-0.05 */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    /* ميل اسمي ‎+0.058: مسطّحة صاعدة قليلًا */
    const FLAT = [[[0.36, 0.08], [0.62, 0.095]]];
    const drawFlat = (word, scale, dxFrac) => {
      const size = 72, chars = [...word], bb = bbox(FLAT);
      const bodyBb = bbox(TPL[word[0]][0]);
      const rw = (bodyBb[2] - bodyBb[0]) * size;
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size +
        dxFrac * rw;
      const cy = -0.03 * size + (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...FLAT.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale, dx] of [["حساب", 0.55, -0.03],
        ["حساب", 0.55, 0], ["سطح", 0.55, -0.03]]) {
      const r = H.recognizeArabicWord(drawFlat(word, scale, dx));
      assert.strictEqual(r.rawText, word,
        `${word}+flat-shallow${scale}/${dx} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+flat-shallow${scale}/${dx} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة خ/غ/ذ/ز/ض/ظ/ش/ث/ف/ق */
    for (const word of ["خير", "غيم", "ذرة", "زاوية", "ضلع",
        "ظل", "شمس", "ثعلب", "فهم", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} flat-shallow guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} flat-shallow guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic flat-slope shallow kasra tier",
    async () => {
    /* كسرة مسطّحة الميل تحت الجسم (ميل فوق ‎-0.14
       ودون بوابة 0.05؛ صفة الكسرة الصغيرة تسقطها
       فتُقرأ نقطة): عرض فوق 0.17×عرض الجسم
       (نقطة ب/ي الاسمي دون 0.07) وتمركز ≤0.06
       وفجوة تحت الباقي فوق 0.02×ارتفاعه، داخل
       بوابات الضربة الصغيرة. محاكاة 20000 لكل
       حرف: الكسرة الضحلة تحت 12 غير منقّط 0.30
       من 97352 إلى 101599/240000 و0.45 من
       186281 إلى 191843 و0.55 من 221434 إلى
       225041، وتحت التوائم السبعة 0.45 من
       106452 إلى 108460/140000، وحذف النقاط
       النظيفة صفر زيادة في ثلاث مجموعات بذور
       (480000 مرشحة نقطة: 523 و541 ثابتًا،
       خطافات همزة 62 و59 ثابتًا من 240000؛
       عرض 0.15 رُفض بحذف نقطة ب +4). نظيفًا
       كانت علم/عمل بكسرة مسطّحة 0.4 جلم/جمل.
       حدّ صريح: كسرة مسطّحة أضيق من 0.17 أو
       منزاحة فوق 0.06 أو ميلها دون ‎-0.14 تبقى
       على صفة الميل 0.05 */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    /* ميل اسمي ‎-0.058: مسطّحة صاعدة قليلًا تحت الجسم */
    const FLATK = [[[0.36, 0.095], [0.62, 0.08]]];
    const drawFlatKasra = (word, scale, dxFrac) => {
      const size = 72, chars = [...word], bb = bbox(FLATK);
      const bodyBb = bbox(TPL[word[0]][0]);
      const rw = (bodyBb[2] - bodyBb[0]) * size;
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size +
        dxFrac * rw;
      const cy = 1.03 * size - (bb[3] - bb[1]) * scale * size / 2;
      return [...drawWord(word), ...FLATK.map(pts =>
        stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])))];
    };
    for (const [word, scale, dx] of [["علم", 0.4, 0],
        ["علم", 0.4, -0.03], ["عمل", 0.4, 0.03]]) {
      const r = H.recognizeArabicWord(drawFlatKasra(word, scale, dx));
      assert.strictEqual(r.rawText, word,
        `${word}+flat-kasra${scale}/${dx} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+flat-kasra${scale}/${dx} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطة ب/ج/ي تحت الجسم وهمزة إ/ئ */
    for (const word of ["بحر", "بيت", "يوم", "جمل", "إسلام",
        "دائرة", "خير", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} flat-kasra guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} flat-kasra guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic kasratan pair below body",
    async () => {
    /* تنوين الكسر تحت الجسم: صفة زوج التنوين كانت
       تشترط ميلًا نازلًا كالفتحة فتسقط ضربتي الكسرة
       (ميلهما الاسمي ‎+0.21) فتبقيان كنقطة (نظيفًا
       بمقياس 0.30: حساب قساب وسطح تطح ونور يور
       وسلام تلام وبحر يحر وبيت ييت). بنفس حرّاس
       الزوج (استقامة ونسبة عرض ومركز وحجم) وبميل
       كلٍّ بين ‎-0.25 و0.85 تحت الجسم: محاكاة
       20000 لكل حرف التقطت الضربتين تحت 12 غير
       منقّط 0.30 من 187917 إلى 233931/480000
       و0.45 من 362524 إلى 408566، وحذف النقاط
       النظيفة صفر زيادة في مجموعتي بذور (420000
       مرشحة نقطة: 569 و519 ثابتًا، خطافات همزة
       75 و63 ثابتًا، سحب نقطة مع كسرة/كسرتين
       ثابتًا). حدّ صريح: كسرتان ميل إحداهما خارج
       ‎-0.25..0.85 أو متباعدتا المركز تبقيان على
       صفة المفردة، ونقطتا ي متجاورتان أفقيًا لا
       متراكبتان فلا يمسّهما الزوج */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const KASRA = [[[0.36, 0.06], [0.62, 0.115]]];
    const drawKasratan = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(KASRA);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const out = [...drawWord(word)];
      for (const dy of [0, 0.10 * scale]) {
        const cy = 1.03 * size -
          (bb[3] - bb[1]) * scale * size / 2 + dy * size;
        out.push(...KASRA.map(pts => stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size]))));
      }
      return out;
    };
    for (const [word, scale] of [["حساب", 0.3], ["سطح", 0.3],
        ["نور", 0.3], ["سلام", 0.3], ["بحر", 0.3],
        ["بيت", 0.3], ["علم", 0.4], ["كتاب", 0.45]]) {
      const r = H.recognizeArabicWord(drawKasratan(word, scale));
      assert.strictEqual(r.rawText, word,
        `${word}+kasratan${scale} raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+kasratan${scale} text got ${r.text}`);
    }
    /* حرّاس نظيفة: نقطتا ي تحت الجسم ونقطة ب/ج وهمزة إ */
    for (const word of ["بيت", "يوم", "بحر", "جمل", "إسلام",
        "دائرة", "خير", "قلم"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} kasratan guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} kasratan guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic small loop mark above body",
    async () => {
    /* ضمة/سكون/تنوين ضم صغيرة (مقياس 0.30) فوق الجسم
       كانت تسقط ببوابتي حجم العلامة (عرض فوق 0.08
       ومسار فوق 0.22 من ارتفاع الكلمة) قبل فحص شكلها
       الحلقي فتبقى كنقطة (نظيفًا: ضمة 3/12 وتنوين ضم
       1/12 وسكون 3/12؛ اهتزاز ±3.5% وحجم ±6%،
       12×20×بذرتين: ضمة خام 330/480 وتنوين ضم
       204/480 وسكون 433/480). الفارق شكل المسار:
       حلقة مسارها فوق 1.8×عرضها فوق جسم عريض
       ويصنّفها فحص الحلقة علامة، فتُحذف ولو دون
       بوابة الحجم: نظيفًا 12/12 للثلاثة، وبالاهتزاز
       نفسه ضمة 453/480 وتنوين ضم 432/480 وسكون
       480/480، وحرّاس نظيفة مهتزة (منقّط وهمزات)
       719/720 ثابتة. حدّ صريح: نقطة مرسومة كحلقة
       طويلة المسار لا تتميز عن سكون فتُحذف، وضمة
       انهار مسارها دون 1.8×عرضها تبقى على القديم */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const DAMMA = [[[0.46, 0.12], [0.40, 0.04], [0.50, 0.01],
      [0.58, 0.06], [0.54, 0.13], [0.66, 0.16]]];
    const SUKUN = [Array.from({ length: 13 }, (_, k) => {
      const t = k / 12 * Math.PI * 2;
      return [0.5 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08];
    })];
    const drawMarks = (word, tpl, scale, count) => {
      const size = 72, chars = [...word], bb = bbox(tpl);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const out = [...drawWord(word)];
      for (let m = 0; m < count; m++) {
        const cy = -0.03 * size +
          (bb[3] - bb[1]) * scale * size / 2 -
          m * 0.10 * scale * size;
        out.push(...tpl.map(pts => stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size]))));
      }
      return out;
    };
    for (const [tpl, count, scale] of [[DAMMA, 1, 0.3],
        [DAMMA, 2, 0.3], [SUKUN, 1, 0.3], [SUKUN, 1, 0.45]]) {
      for (const word of ["حساب", "سطح", "نور", "سلام", "بحر",
          "بيت", "علم", "كتاب", "قلم", "باب", "دار", "مدرسة"]) {
        const r = H.recognizeArabicWord(
          drawMarks(word, tpl, scale, count));
        assert.strictEqual(r.rawText, word,
          `${word}+loop${count}x${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+loop${count}x${scale} text got ${r.text}`);
      }
    }
    /* حرّاس نظيفة: منقّط فوق الجسم وهمزات */
    for (const word of ["بيت", "يوم", "جمل", "إسلام", "دائرة",
        "خير", "تاج", "شمس", "ثعلب", "غيم", "ذرة", "سؤال",
        "رئيس", "مؤمن", "شيء"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} small-loop guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} small-loop guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic small shadda above body",
    async () => {
    /* شدة صغيرة (مقياس 0.30–0.40) فوق الجسم كانت
       تسقط ببوابة مسار حجم العلامة ومسارها 1.37×عرضها
       فوق سقف صفات الفتحة فتبقى كنقطة (نظيفًا:
       3/12 بمقياس 0.30 و6/12 بمقياس 0.40؛ اهتزاز
       ±3.5% وحجم ±6%، 12×20×بذرتين: خام 365/480
       بمقياس 0.30 و453/480 بمقياس 0.45). الفارق
       حدبتاها: ضربة مسطحة بانعكاسين رأسيين فأكثر
       ومسار فوق 1.25×عرضها فوق جسم عريض، فتُحذف
       ولو دون بوابة الحجم: نظيفًا 12/12 بالمقاييس
       الثلاثة، وبالاهتزاز نفسه خام 392/480 بمقياس
       0.30 و460/480 بمقياس 0.45، وحرّاس نظيفة
       مهتزة (منقّط وهمزات، 18 كلمة) 720/720 ثابتة.
       حدّ صريح: شدة انهارت حدبتها الثانية أو
       تسطّحت دون 2.2×ارتفاعها تبقى على القديم،
       وموجة مدة صغيرة فوق جسم عريض قد تُحذف كشدة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const SHADDA = [[[0.34, 0.10], [0.44, 0.02], [0.52, 0.10],
      [0.60, 0.02], [0.68, 0.10]]];
    const drawShadda = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(SHADDA);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size +
        (bb[3] - bb[1]) * scale * size / 2;
      const out = [...drawWord(word)];
      for (const pts of SHADDA)
        out.push(stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])));
      return out;
    };
    for (const scale of [0.3, 0.4, 0.45]) {
      for (const word of ["حساب", "سطح", "نور", "سلام", "بحر",
          "بيت", "علم", "كتاب", "قلم", "باب", "دار", "مدرسة"]) {
        const r = H.recognizeArabicWord(
          drawShadda(word, scale));
        assert.strictEqual(r.rawText, word,
          `${word}+shadda${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+shadda${scale} text got ${r.text}`);
      }
    }
    /* حرّاس نظيفة: منقّط فوق الجسم وهمزات ومدة آ */
    for (const word of ["بيت", "يوم", "جمل", "إسلام", "دائرة",
        "خير", "تاج", "شمس", "ثعلب", "غيم", "ذرة", "سؤال",
        "رئيس", "مؤمن", "شيء", "قلم", "آحاد"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} small-shadda guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} small-shadda guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic collapsed small shadda above body",
    async () => {
    /* شدة صغيرة انهارت حدبتها الثانية بالاهتزاز
       (انعكاس واحد وتسطّح دون 2.2) كانت تبقى
       كنقطة: اهتزاز ±3.5% وحجم ±6%، 12 كلمة×20×
       بذرتين خام 387/480 بمقياس 0.30 و426 بمقياس
       0.40 و448 بمقياس 0.45. مسار ثانٍ أضيق
       (تسطّح فوق 1.7 وانعكاس واحد فأكثر وعرض فوق
       0.10×markRefH ومسار فوق 1.25×العرض) يرفعها
       إلى 428 و449 و467، وحرّاس نظيفة مهتزة
       680/680 وهمزات/مدة 320/320 ثابتة، وثمنه
       نقطة قوسية بعرضها الاسمي 88/400 مقابل 106.
       حدّ صريح: قوس نقطة عريض مسطّح فوق جسم
       عريض قد يُحذف كشدة منهارة الحدبة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = word => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl)
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
      });
      return out;
    };
    const COLLAPSED = [[[0.30, 0.18], [0.42, 0.0],
      [0.54, 0.18], [0.66, 0.18]]];
    const drawCollapsed = (word, scale) => {
      const size = 72, chars = [...word], bb = bbox(COLLAPSED);
      const cx = (chars.length - 1) * 1.05 * size + 0.5 * size;
      const cy = -0.03 * size +
        (bb[3] - bb[1]) * scale * size / 2;
      const out = [...drawWord(word)];
      for (const pts of COLLAPSED)
        out.push(stroke(pts.map(([x, y]) => [
          cx + (x - (bb[0] + bb[2]) / 2) * scale * size,
          cy + (y - (bb[1] + bb[3]) / 2) * scale * size])));
      return out;
    };
    for (const scale of [0.3, 0.35]) {
      for (const word of ["حساب", "سطح", "نور", "سلام", "بحر",
          "بيت", "علم", "كتاب", "قلم", "باب", "دار", "مدرسة"]) {
        const r = H.recognizeArabicWord(
          drawCollapsed(word, scale));
        assert.strictEqual(r.rawText, word,
          `${word}+collapsed${scale} raw got ${r.rawText}`);
        assert.strictEqual(r.text, word,
          `${word}+collapsed${scale} text got ${r.text}`);
      }
    }
    /* حرّاس نظيفة: منقّط وهمزات ومدة آ */
    for (const word of ["بيت", "يوم", "خير", "تاج", "شمس",
        "ثعلب", "غيم", "ذرة", "إسلام", "دائرة", "سؤال",
        "رئيس", "مؤمن", "شيء", "آحاد", "قرآن"]) {
      const r = H.recognizeArabicWord(drawWord(word));
      assert.strictEqual(r.rawText, word,
        `${word} collapsed-shadda guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} collapsed-shadda guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic arc-drawn dot above body",
    async () => {
    /* نقطة مرسومة قوسًا (عرض اسمي 0.10 من المقياس
       وارتفاعه 0.35×عرضه، 5 نقاط) فوق جسم عريض
       كانت تُحذف بمسار الشدة المنهارة فتُقرأ الكلمة
       بلا نقطة (نظيفًا 0/10؛ اهتزاز ±3.5% وحجم
       ±6%، 10 كلمات×20×4 بذور خام 195/800).
       الفارق قمة القوس الوسطية وطرفاه القاعيان
       بلا ذيل مسطّح، مقابل حدبتي الشدة الجانبيتين
       وذيلها: نظيفًا 10/10، وبالاهتزاز نفسه خام
       216/800، وشدة 0.30/0.40/0.45 فوق 12 كلمة
       860/908/923 من 960 مقابل 866/910/924 قبلًا،
       وحرّاس نظيفة مهتزة 680/680 ثابتة. حدّ صريح:
       شدة منهارة قمّتها وسطية وطرفاها قاعيان بلا
       ذيل مسطّح قد تُحمى فتُقرأ نقطة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = (word, arcDot) => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        tpl.forEach((pts, si) => {
          const isDot = pts.length <= 3 &&
            Math.max(...pts.map(p => p[0])) -
              Math.min(...pts.map(p => p[0])) < 0.12;
          if (arcDot && isDot && si === tpl.length - 1 && i === 0) {
            const dcx = cx + ((pts[0][0] +
              pts[pts.length - 1][0]) / 2 - (bb[0] + bb[2]) / 2) * size;
            const dcy = 0.5 * size + ((pts[0][1] +
              pts[pts.length - 1][1]) / 2 - (bb[1] + bb[3]) / 2) * size;
            const w = 0.10 * size, rh = w * 0.35, arc = [];
            for (let k = 0; k < 5; k++) {
              const t = Math.PI - k / 4 * Math.PI;
              arc.push([dcx + Math.cos(t) * w / 2,
                dcy - Math.sin(t) * rh + rh / 2]);
            }
            out.push(stroke(arc));
            return;
          }
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
        });
      });
      return out;
    };
    for (const word of ["خير", "ذرة", "غيم", "ضلع", "ظهر",
        "فم", "زهر", "خالد", "ذكي", "غالي"]) {
      const r = H.recognizeArabicWord(drawWord(word, true));
      assert.strictEqual(r.rawText, word,
        `${word}+arc-dot raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+arc-dot text got ${r.text}`);
    }
    /* حرّاس نظيفة: منقّط وهمزات ومدة آ */
    for (const word of ["بيت", "يوم", "خير", "تاج", "شمس",
        "ثعلب", "غيم", "ذرة", "إسلام", "دائرة", "سؤال",
        "رئيس", "مؤمن", "شيء", "آحاد", "قرآن"]) {
      const r = H.recognizeArabicWord(drawWord(word, false));
      assert.strictEqual(r.rawText, word,
        `${word} arc-dot guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} arc-dot guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic arc-drawn dot pair above/below body",
    async () => {
    /* نقطتان/ثلاث نقاط مرسومة أقواسًا (ت/ث/ش فوق
       الجسم، ي تحته) كان كل قوس منها يُحذف وحده
       كعلامة (اهتزاز ±3.5% وحجم ±6%، 8 كلمات×20×
       بذرتين: فوق خام 39/320 وتحت 264/320).
       الزوج المتجاور أفقيًا على جهة واحدة من جسم
       عريض لا علامةَ له (التنوين متراكب رأسيًا)،
       فزوج ضربتين صغيرتين من 4 نقاط فأكثر يُحمى:
       فوق 244/320 وتحت 319/320 ونظيفًا 8/8
       للجهتين، وشدة/فتحة/تنوين وحرّاس نظيفة
       مهتزة 680/680 ثابتة. حدّ صريح: علامة
       مرسومة 4 نقاط فأكثر بجانب نقطة قوسية على
       مستواها قد تُحمى فتُقرأ نقطة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = (word, arcDots) => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        for (const pts of tpl) {
          const isDot = pts.length <= 3 &&
            Math.max(...pts.map(p => p[0])) -
              Math.min(...pts.map(p => p[0])) < 0.12;
          if (arcDots && isDot && i === 0) {
            const dcx = cx + ((pts[0][0] +
              pts[pts.length - 1][0]) / 2 - (bb[0] + bb[2]) / 2) * size;
            const dcy = 0.5 * size + ((pts[0][1] +
              pts[pts.length - 1][1]) / 2 - (bb[1] + bb[3]) / 2) * size;
            const w = 0.10 * size, rh = w * 0.35, arc = [];
            for (let k = 0; k < 5; k++) {
              const t = Math.PI - k / 4 * Math.PI;
              arc.push([dcx + Math.cos(t) * w / 2,
                dcy - Math.sin(t) * rh + rh / 2]);
            }
            out.push(stroke(arc));
            continue;
          }
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
        }
      });
      return out;
    };
    for (const word of ["تاج", "ثعلب", "شمس", "تمر",
        "شجر", "ثوب", "توت", "شاي", "باب", "بيت",
        "جمل", "يوم", "بحر", "جبل", "يد", "بابا"]) {
      const r = H.recognizeArabicWord(drawWord(word, true));
      assert.strictEqual(r.rawText, word,
        `${word}+arc-pair raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+arc-pair text got ${r.text}`);
    }
    /* حرّاس نظيفة: منقّط وهمزات ومدة آ */
    for (const word of ["بيت", "يوم", "خير", "تاج", "شمس",
        "ثعلب", "غيم", "ذرة", "إسلام", "دائرة", "سؤال",
        "رئيس", "مؤمن", "شيء", "آحاد", "قرآن"]) {
      const r = H.recognizeArabicWord(drawWord(word, false));
      assert.strictEqual(r.rawText, word,
        `${word} arc-pair guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} arc-pair guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic offset arc-drawn single dot above body",
    async () => {
    /* قوس نقطة مفردة منزاحة المركز عن جسمها (ذ/ز/غ/ف)
       كان يُحذف كعلامة (اهتزاز ±3.5% وحجم ±6%، 10
       كلمات×20×4 بذور خام 229/800 وببذور جديدة
       220/800؛ نظيفًا بقوس أعرض 0.14 من المقياس فوق
       ذ/ز/غ/ف صفر من 4). العلامة ممركزة فوق حرفها
       ونقطة وسط القوس قمّته بينما وسط الشدة واديها،
       فالمنزاحة ‎0.085×عرض الجسم فأكثر فوق جسم غير
       طويل ضيق وبلا نقاط في الباقي تُحمى: خام
       453/800 وبالبذور الجديدة 437/800، ونظيفًا 4/4،
       وشدة/فتحة/تنوين/ضمة/سكون وحرّاس نظيفة مهتزة
       680/680 ثابتة قبل/بعد. حدّ صريح: علامة منزاحة
       عن مركز حرفها بهذا القدر وقمّتها وسطية قد
       تُحمى فتُقرأ نقطة، وقوس ممركز (خ/ض) يبقى على
       صفاته القديمة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = (word, arcDot) => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        tpl.forEach((pts, si) => {
          const isDot = pts.length <= 3 &&
            Math.max(...pts.map(p => p[0])) -
              Math.min(...pts.map(p => p[0])) < 0.12;
          if (arcDot && isDot && si === tpl.length - 1 && i === 0) {
            const dcx = cx + ((pts[0][0] +
              pts[pts.length - 1][0]) / 2 - (bb[0] + bb[2]) / 2) * size;
            const dcy = 0.5 * size + ((pts[0][1] +
              pts[pts.length - 1][1]) / 2 - (bb[1] + bb[3]) / 2) * size;
            const w = 0.14 * size, rh = w * 0.35, arc = [];
            for (let k = 0; k < 5; k++) {
              const t = Math.PI - k / 4 * Math.PI;
              arc.push([dcx + Math.cos(t) * w / 2,
                dcy - Math.sin(t) * rh + rh / 2]);
            }
            out.push(stroke(arc));
            return;
          }
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
        });
      });
      return out;
    };
    for (const word of ["ذرة", "زهر", "غيم", "فم", "خير", "ضلع", "خالد"]) {
      const r = H.recognizeArabicWord(drawWord(word, true));
      assert.strictEqual(r.rawText, word,
        `${word}+offset-arc-dot raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word}+offset-arc-dot text got ${r.text}`);
    }
    /* حرّاس نظيفة: منقّط وهمزات ومدة آ */
    for (const word of ["بيت", "يوم", "خير", "تاج", "شمس",
        "ثعلب", "غيم", "ذرة", "إسلام", "دائرة", "سؤال",
        "رئيس", "مؤمن", "شيء", "آحاد", "قرآن"]) {
      const r = H.recognizeArabicWord(drawWord(word, false));
      assert.strictEqual(r.rawText, word,
        `${word} offset-arc-dot guard raw got ${r.rawText}`);
      assert.strictEqual(r.text, word,
        `${word} offset-arc-dot guard text got ${r.text}`);
    }
  });
  await checkAsync("arabic tall jittered arc-drawn single dot",
    async () => {
    /* قوس نقطة مفردة أطول (ارتفاعه حتى عرضه) وقمّته
       منزاحة عن الوسط كان يسقط بسقف ارتفاع 0.6×العرض
       وبعرض جسم 0.80×markRefH على حدّ السكين لحرف ح
       وبمنطقة موت اتجاه 0.12×الارتفاع تخلق تغيّرات
       وهمية قرب القمة (اهتزاز ±3.5% وحجم ±6%،
       15 حالة×60: قوس 469→594/900 وببذور جديدة
       492→591؛ شدة 331→329/360 وبجديدة 327 ثابتة،
       وفتحة 239 و ضمة 240 وسكون 235 من 240 ثابتة).
       رُفع سقف الارتفاع لعرض القوس وخُفّض عرض الجسم
       إلى 0.68 ووُسّع موضع القمة إلى 0.25–0.75
       ومنطقة الموت إلى 0.30، والشدة/الضمة/السكون
       محروسة بعدد التغيّرات ووسط القوس وطرفيه.
       حدّ صريح: شدة مهتزّة لقمّة واحدة فوق ح/ص/ع/د
       قد تُحمى كنقطة */
    const TPL = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      (TPL[ch] ||= []).push(tpl);
    const bbox = strokes => {
      let a = [1e9, 1e9, -1e9, -1e9];
      for (const s of strokes) for (const [x, y] of s) {
        a[0] = Math.min(a[0], x); a[1] = Math.min(a[1], y);
        a[2] = Math.max(a[2], x); a[3] = Math.max(a[3], y);
      }
      return a;
    };
    const drawWord = (word, mode) => {
      const out = [], size = 72, chars = [...word];
      chars.forEach((ch, i) => {
        const tpl = TPL[ch][0], bb = bbox(tpl);
        const cx = (chars.length - 1 - i) * 1.05 * size + 0.5 * size;
        tpl.forEach((pts, si) => {
          const isDot = pts.length <= 3 &&
            Math.max(...pts.map(p => p[0])) -
              Math.min(...pts.map(p => p[0])) < 0.12;
          if (mode && isDot && si === tpl.length - 1 && i === 0) {
            const dcx = cx + ((pts[0][0] +
              pts[pts.length - 1][0]) / 2 - (bb[0] + bb[2]) / 2) * size;
            const dcy = 0.5 * size + ((pts[0][1] +
              pts[pts.length - 1][1]) / 2 - (bb[1] + bb[3]) / 2) * size;
            if (mode === "arc") {
              /* قوس طويل قمّته عند ثلث عرضه */
              const w = 0.15 * size, rh = w * 0.55, arc = [];
              for (let k = 0; k < 7; k++) {
                const t = k / 6;
                arc.push([dcx - w / 2 + w * t,
                  dcy + rh / 2 - Math.sin(Math.PI *
                    Math.pow(t, 0.7)) * rh]);
              }
              out.push(stroke(arc));
            } else if (mode === "shadda") {
              out.push(stroke([[-0.08, 0.03], [-0.04, -0.05],
                [0, 0.02], [0.04, -0.05], [0.08, 0.03]]
                .map(([x, y]) => [dcx + x * size, dcy + y * size])));
            } else if (mode === "sukun") {
              const ring = [];
              for (let k = 0; k <= 12; k++) {
                const t = k / 12 * Math.PI * 2;
                ring.push([dcx + Math.cos(t) * 0.05 * size,
                  dcy + Math.sin(t) * 0.045 * size]);
              }
              out.push(stroke(ring));
            }
            return;
          }
          out.push(stroke(pts.map(([x, y]) => [
            cx + (x - (bb[0] + bb[2]) / 2) * size,
            0.5 * size + (y - (bb[1] + bb[3]) / 2) * size])));
        });
      });
      return out;
    };
    for (const word of ["خير", "ضلع", "خالد", "ذهب", "غيم"]) {
      const r = H.recognizeArabicWord(drawWord(word, "arc"));
      assert.strictEqual(r.text, word,
        `${word}+tall-arc-dot text got ${r.text}`);
    }
    /* حرّاس: شدة/سكون فوق جسم منقّط مفرد لا تُقرأ نقطة */
    for (const [word, mode, not] of [["خير", "shadda", "خ"],
        ["ضلع", "shadda", "ض"], ["خير", "sukun", "خ"],
        ["ضلع", "sukun", "ض"]]) {
      const r = H.recognizeArabicWord(drawWord(word, mode));
      assert.notStrictEqual(r.rawText[0], not,
        `${word}+${mode} raw got ${r.rawText}`);
    }
  });
  check("clean-dot guards: arc/tick/dash dots at template centers", () => {
    /* حرّاس النقطة النظيفة (طلب Dot في Issue #1): نقطة مرسومة بلا
       اهتزاز في مركزها الاسمي، بثلاثة أشكال وثلاثة عروض، فوق/تحت
       كل حرف منقّط في 27 كلمة. قياس الأساس 2026-12-30 (4 أشكال ×
       5 عروض 0.05..0.18 × 3 مقاسات × 27 كلمة = 1620): خام
       1206/1620؛ القوس 318/324، والشرطة/الداش تسقطان فقط من عرض
       0.14 فأعلى (تُحذف النقطة قبل المطابقة)، والنقطة الدائرية
       المغلقة تسقط في كل العروض (195 فشلًا) لأنها لا تتميز عن
       سكون/خطاف همزة — حدّ صريح موثق في docs/recognition-handoff.md.
       هذا الحارس يثبّت المغلف الناجح: قوس/شرطة/داش بعرض ≤0.11 */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const bb = pts => {
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      return [Math.min(...xs), Math.min(...ys),
        Math.max(...xs), Math.max(...ys)];
    };
    const STYLES = {
      tick: (cx, cy, w) => [[cx - w / 2, cy - w * 0.4],
        [cx + w / 2, cy + w * 0.4]],
      arc: (cx, cy, w) => Array.from({ length: 5 }, (_, i) => {
        const t = i / 4;
        return [cx - w / 2 + t * w,
          cy + w * 0.35 - Math.sin(t * Math.PI) * w * 0.7];
      }),
      dash: (cx, cy, w) => [[cx - w / 2, cy], [cx, cy + w * 0.08],
        [cx + w / 2, cy]],
    };
    const drawWord = (word, style, dotW, size = 72) => {
      const out = [], chars = [...word];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.05 * size;
        for (const pts of FIRST[ch]) {
          const b = bb(pts);
          if (b[2] - b[0] < 0.15 && b[3] - b[1] < 0.15)
            out.push(stroke(STYLES[style]((b[0] + b[2]) / 2,
              (b[1] + b[3]) / 2, dotW)
              .map(([x, y]) => [ox + x * size, y * size])));
          else
            out.push(stroke(pts.map(([x, y]) =>
              [ox + x * size, y * size])));
        }
      });
      return out;
    };
    const WORDS = ["باب", "كتاب", "ثلاثة", "جذر", "خط", "ذهب", "زاوية",
      "شمس", "ضلع", "ظل", "غرب", "فرق", "قمر", "نجم", "يوم", "مدرسة",
      "نقطة", "جمع", "طرح", "قسم", "ضرب", "ثابت", "تغير", "خمسة",
      "سبعة", "تسعة", "عشرة"];
    for (const style of Object.keys(STYLES))
      for (const dotW of [0.05, 0.08, 0.11])
        for (const w of WORDS) {
          const r = H.recognizeArabicWord(drawWord(w, style, dotW));
          assert.strictEqual(r.rawText, w,
            `clean ${style} dot w=${dotW} ${w} raw got ${r.rawText}`);
        }
  });
  check("base word vs diacritics: split output, tashkeel never claimed", () => {
    /* فصل الكلمة الأساسية عن نسخ التشكيل (طلب Dot في Issue #1):
       قياس اصطناعي 2026-12-30 قبل الفصل: 6 علامات × 10 كلمات من
       القوالب، كلمة أساسية صحيحة 60/60 وتشكيل منسوخ في النص 0/60،
       وكراسي الهمزة 6/6 لأنها حروف أساسية لا تشكيل. هذا الحارس يثبّت
       الفصل في المخرج: baseWord منفصلة، وdiacritics بحالة صريحة
       not-transcribed وtranscribed=null، ولا حرف تشكيل في أي نص */
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const MARKS = {
      fatha: [[[0.36, 0.16], [0.62, 0.05]]],
      damma: [[[0.46, 0.12], [0.40, 0.04], [0.50, 0.01], [0.58, 0.06],
        [0.54, 0.13], [0.66, 0.16]]],
      kasra: [[[0.36, 1.00], [0.62, 1.10]]],
      shadda: [[[0.34, 0.10], [0.44, 0.02], [0.52, 0.10], [0.60, 0.02],
        [0.68, 0.10]]],
      sukun: [Array.from({ length: 13 }, (_, k) => {
        const t = k / 12 * Math.PI * 2;
        return [0.50 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08]; })],
      tanween: [[[0.36, 0.14], [0.62, 0.04]], [[0.36, 0.22], [0.62, 0.12]]],
    };
    const WORDS = ["قسمة", "معادلة", "مثلث", "مجموع", "وتر", "يوم", "بسط",
      "كتاب", "سلم", "قلم"];
    const draw = (word, mark) => {
      const size = 72, chars = [...word], out = [];
      chars.forEach((ch, i) => {
        const ox = (chars.length - 1 - i) * 1.167 * size;
        for (const pts of FIRST[ch])
          out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
        if (mark && i === 1)
          for (const pts of MARKS[mark])
            out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      });
      return out;
    };
    const TASHKEEL = /[\u064B-\u0652\u0670]/;
    for (const mark of Object.keys(MARKS))
      for (const w of WORDS) {
        const r = H.recognizeArabicWord(draw(w, mark));
        assert.strictEqual(r.baseWord, w, `${w}+${mark} baseWord ${r.baseWord}`);
        assert.strictEqual(r.text, w, `${w}+${mark} text ${r.text}`);
        assert.deepStrictEqual(r.diacritics,
          { status: "not-transcribed", transcribed: null },
          `${w}+${mark} diacritics must stay explicit, not claimed`);
        assert.ok(!TASHKEEL.test(r.text) && !TASHKEEL.test(r.rawText) &&
          !TASHKEEL.test(r.baseWord),
          `${w}+${mark} no tashkeel may appear in output text`);
      }
    /* كراسي الهمزة حروف أساسية داخل baseWord، وبلا علامة الحالة نفسها:
       غياب التشكيل في النص لا يعني أن الكاتب لم يرسمه */
    for (const w of ["مؤشر", "رئيسي", "آحاد", "إحصاء", "شيء", "أوجد",
        "قسمة", "مجموع"]) {
      const r = H.recognizeArabicWord(draw(w, null));
      assert.strictEqual(r.baseWord, w, `${w} baseWord ${r.baseWord}`);
      assert.strictEqual(r.diacritics.status, "not-transcribed");
      assert.strictEqual(r.diacritics.transcribed, null);
      assert.ok(!TASHKEEL.test(r.baseWord), `${w} baseWord has no tashkeel`);
    }
    assert.ok(H.recognizeArabicWord(draw("قسمة", "shadda")).note
      .includes("لا يُنسخ التشكيل"),
      "note must state tashkeel is not transcribed");
  });
  await checkAsync("base word vs diacritics: boundary propagates split", async () => {
    const FIRST = {};
    for (const [ch, tpl] of H.ARABIC_LETTER_TEMPLATES)
      if (!(ch in FIRST)) FIRST[ch] = tpl;
    const size = 72, word = "قسمة", chars = [...word], out = [];
    chars.forEach((ch, i) => {
      const ox = (chars.length - 1 - i) * 1.167 * size;
      for (const pts of FIRST[ch])
        out.push(stroke(pts.map(([x, y]) => [ox + x * size, y * size])));
      if (i === 1)
        out.push(stroke([[0.34, 0.10], [0.44, 0.02], [0.52, 0.10],
          [0.60, 0.02], [0.68, 0.10]]
          .map(([x, y]) => [ox + x * size, y * size])));
    });
    const r = await H.recognizeHandwriting(out, { recognizer: null });
    assert.strictEqual(r.engine, "local-arabic-letters");
    assert.strictEqual(r.baseWord, "قسمة");
    assert.deepStrictEqual(r.diacritics,
      { status: "not-transcribed", transcribed: null });
  });
  console.log(`handwriting tests: ${passed} passed`);
})().catch(e => { console.error(e); process.exit(1); });
