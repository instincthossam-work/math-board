"use strict";
const assert = require("assert");
const F = require("../features.js");
let passed = 0;
function check(name, fn) { fn(); passed++; }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

check("circle radius exact cm scale", () => {
  const g = F.shapeGeometry("circle", { radius: 5 }, 40);
  near(g.radiusPx, 200); assert.ok(g.labels[0].text.includes("5 سم"));
});
check("circle diameter mode", () => {
  const g = F.shapeGeometry("circle", { mode: "diameter", diameter: 12 }, 30);
  near(g.radiusPx, 180); assert.ok(g.labels[0].text.includes("12 سم"));
});
check("rect and square dimensions", () => {
  const r = F.shapeGeometry("rect", { width: 10, height: 6 }, 40);
  near(r.widthPx, 400); near(r.heightPx, 240); assert.strictEqual(r.points.length, 4);
  const sq = F.shapeGeometry("square", { width: 7, height: 99 }, 10);
  near(sq.widthPx, 70); near(sq.heightPx, 70);
});
check("triangle base height", () => {
  const g = F.shapeGeometry("triangle", { base: 10, height: 7 }, 40);
  assert.strictEqual(g.points.length, 3); near(g.points[2].x - g.points[1].x, 400);
  near(g.points[1].y - g.points[0].y, 280);
});
check("line length angle", () => {
  const g = F.shapeGeometry("line", { length: 10, angle: 90 }, 40);
  near(Math.hypot(g.points[1].x - g.points[0].x, g.points[1].y - g.points[0].y), 400);
  near(g.points[1].x, 0);
});
check("polygon sides clamp", () => {
  assert.strictEqual(F.shapeGeometry("polygon", { sides: 5, radius: 5 }, 40).points.length, 5);
  assert.strictEqual(F.shapeGeometry("polygon", { sides: 99, radius: 5 }, 40).sides, 24);
  assert.throws(() => F.shapeGeometry("blob", {}, 40));
});
check("pinned defaults parse toggle serialize", () => {
  const ids = ["pen", "timer", "camera", "record"];
  assert.deepStrictEqual(F.parsePinned(null, ids), ["pen", "timer", "record", "camera"]);
  assert.deepStrictEqual(F.parsePinned('["pen","bogus","pen"]', ids), ["pen"]);
  assert.deepStrictEqual(F.togglePinned(["pen"], "timer", ids), ["pen", "timer"]);
  assert.deepStrictEqual(F.togglePinned(["pen", "timer"], "pen", ids), ["timer"]);
  assert.strictEqual(F.serializePinned(["pen", "x"], ids), '["pen"]');
});
check("stopwatch elapsed pause format", () => {
  assert.strictEqual(F.stopwatchElapsed({ accumulatedMs: 5000, runningSince: null }, 99999), 5000);
  assert.strictEqual(F.stopwatchElapsed({ accumulatedMs: 5000, runningSince: 1000 }, 3500), 7500);
  assert.strictEqual(F.formatStopwatch(7500), "00:07.5");
  assert.strictEqual(F.formatStopwatch(3661500), "1:01:01.5");
});
check("fraction simplify", () => {
  assert.deepStrictEqual(F.simplifyFraction(6, 8), { num: 3, den: 4, value: 0.75 });
  assert.throws(() => F.simplifyFraction(1, 0));
});
check("stats summary", () => {
  const st = F.statsSummary([4, 8, 6, 8, 10]);
  near(st.mean, 7.2); near(st.median, 8); assert.deepStrictEqual(st.mode, [8]);
  near(st.range, 6); assert.throws(() => F.statsSummary([]));
});
check("place value", () => {
  const parts = F.placeValueParts(3452);
  assert.deepStrictEqual(parts.map(p => p.value), [3000, 400, 50, 2]);
  assert.strictEqual(parts[0].place, "آلاف");
});
check("balance compare", () => {
  assert.strictEqual(F.balanceCompare([3, 4], [7]).sign, "=");
  assert.strictEqual(F.balanceCompare([9], [7]).tilt, -1);
  assert.strictEqual(F.balanceCompare([1], [7]).sign, "<");
});
check("clock angles", () => {
  const a = F.clockAngles(3, 5);
  near(a.minuteDeg, 30); near(a.hourDeg, 92.5); assert.strictEqual(a.digital, "3:05");
  assert.strictEqual(F.clockAngles(12, 0).digital, "12:00");
});
check("spinner deterministic", () => {
  assert.strictEqual(F.spinnerPick(["a", "b", "c", "d"], 0).item, "a");
  assert.strictEqual(F.spinnerPick(["a", "b", "c", "d"], 0.99).item, "d");
  assert.throws(() => F.spinnerPick([], 0));
});
check("table geometry clamps", () => {
  const g = F.tableGeometry(4, 3);
  assert.strictEqual(g.width, 450); assert.strictEqual(g.height, 256);
  assert.strictEqual(F.tableGeometry(99, 99).rows, 20);
});
check("composite layout clamps overlays inside frame", () => {
  const l = F.compositeLayout(1600, 1000, {
    camera: { x: 1500, y: 900, w: 400, h: 300 },
    calculator: { x: -50, y: 10, w: 500, h: 700 },
    timer: { x: 1330, y: 24 } });
  assert.ok(l.camera.x + l.camera.w <= 1600 && l.camera.y + l.camera.h <= 1000);
  assert.strictEqual(l.calculator.x, 0);
  assert.ok(l.timer.w === 240 && l.board.w === 1600);
  assert.strictEqual(F.compositeLayout(1600, 1000, {}).camera, undefined);
});
check("board types cover white black green grid lined dots music axes", () => {
  const ids = F.BOARD_TYPES.map(t => t.id);
  for (const id of ["white","black","green","grid","lined","dots","music","axes"])
    assert.ok(ids.includes(id), id);
  assert.strictEqual(F.boardType("black").bg, "#111827");
  assert.strictEqual(F.boardType("nope").id, "grid");
});
check("clear is pinned right after pen by default and on migration", () => {
  assert.strictEqual(F.DEFAULT_PINNED[0], "pen");
  assert.strictEqual(F.DEFAULT_PINNED[1], "clear");
  const migrated = F.ensureClearPinned(["pen","timer"], ["pen","clear","timer"]);
  assert.deepStrictEqual(migrated, ["pen","clear","timer"]);
  assert.deepStrictEqual(F.ensureClearPinned(["timer"], ["pen","clear","timer"]), ["clear","timer"]);
});
check("zoom clamps and crop normalizes", () => {
  assert.strictEqual(F.clampZoom(9), 3); assert.strictEqual(F.clampZoom(0.1), 0.5);
  assert.deepStrictEqual(F.normalizeCrop({x:300,y:200},{x:100,y:50},1600,1000),
    {x:100,y:50,w:200,h:150});
  assert.strictEqual(F.normalizeCrop({x:-5,y:-5},{x:9999,y:9999},1600,1000).w, 1600);
});
check("page presets and byte formatting", () => {
  assert.strictEqual(F.PAGE_PRESETS["16x9"].h, 900);
  assert.strictEqual(F.PAGE_PRESETS.a4.w, 1000);
  assert.ok(F.formatBytes(2048).includes("كيلوبايت"));
  assert.ok(F.formatBytes(3*1048576).includes("ميجا"));
});
console.log(`features tests: ${passed} passed`);
// جولة الحواف: أنواع سبورة + مسح الكل + زوم/قص/مقاسات
