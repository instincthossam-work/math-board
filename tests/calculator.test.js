"use strict";
const assert = require("assert");
const S = require("../calculator.js");
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; };
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const ev = (e, env) => S.sciEvaluate(e, env);

// حساب أساسي وأولويات وضرب ضمني
ok(ev("2+3*4") === 14); ok(ev("2(3+4)^2") === 98); ok(ev("-2^2") === -4);
ok(ev("2^3^2") === 512); ok(ev("5!") === 120); ok(near(ev("0.5!"), Math.sqrt(Math.PI) / 2, 1e-9));
// Double factorial is NOT nested factorial. Unary minus retains ordinary precedence.
ok(ev("5!!") === 15); ok(ev("6!!") === 48); ok(ev("0!!") === 1); ok(ev("1!!") === 1);
ok(ev("(-1)!!") === 1); ok(ev("-1!!") === -1); ok(ev("5! !") === 15);
ok(ev("(5!)!") === S.sciFactorial(120)); ok(ev("(5!!)!!") === ev("15!!"));
ok(ev("2^5!!") === 32768); ok(ev("5!!^2") === 225); ok(ev("-5!!") === -15);
ok(ev("5!!+2") === 17); ok(ev("2(3+2)!!") === 30); ok(Number.isFinite(ev("300!!")));
for (const [expr, err] of [["(-2)!!", /صحيح/], ["2.5!!", /صحيح/], ["1000!!", /حد العرض/],
  ["9007199254740992!!", /صحيح/], ["5!!!", /المتعدد/], ["5!!!!", /المتعدد/]]) {
  assert.throws(() => ev(expr), err); passed++;
}
assert.throws(() => ev("5!!", { complex: true }), /المركب/); passed++;
ok(ev("10%3") === 1); ok(near(ev("sqrt(81)+cbrt(27)"), 12));
ok(near(ev("log(1000)"), 3)); ok(near(ev("ln(e)"), 1)); ok(near(ev("logb(8,2)"), 3));
ok(near(ev("root(3,27)"), 3)); ok(ev("ncr(10,3)") === 120); ok(ev("npr(10,3)") === 720);
ok(ev("gcd(24,36)") === 12); ok(ev("lcm(4,6)") === 12); ok(ev("mod(-7,3)") === 2);
ok(near(ev("abs(-5)+floor(2.7)+ceil(2.1)"), 10));
ok(near(ev("polr(3,4)"), 5)); ok(near(ev("polt(1,1)", { angleMode: "deg" }), 45));
ok(near(ev("recx(2,60)", { angleMode: "deg" }), 1)); ok(near(ev("recy(2,90)", { angleMode: "deg" }), 2));
// زوايا DEG/RAD/GRAD
ok(near(ev("sin(90)", { angleMode: "deg" }), 1));
ok(near(ev("sin(pi/2)", { angleMode: "rad" }), 1));
ok(near(ev("sin(100)", { angleMode: "grad" }), 1));
ok(near(ev("asin(1)", { angleMode: "deg" }), 90));
ok(near(ev("atan(1)", { angleMode: "grad" }), 50));
ok(near(ev("sinh(0)+cosh(0)"), 1));
ok(near(ev("cot(45)", { angleMode: "deg" }), 1));
ok(near(ev("sec(60)", { angleMode: "deg" }), 2));
ok(near(ev("csc(30)", { angleMode: "deg" }), 2));
ok(near(ev("asinh(0)+acosh(1)+atanh(0)"), 0));
ok(near(ev("asinh(1)"), Math.asinh(1)));
ok(near(ev("atanh(0.5)", { angleMode: "deg" }), Math.atanh(0.5)));
ok(near(ev("sech(0)"), 1));
ok(near(ev("csch(1)"), 1 / Math.sinh(1)));
ok(near(ev("coth(1)"), 1 / Math.tanh(1)));
ok(near(ev("sech(1)", { angleMode: "deg" }), 1 / Math.cosh(1)));
ok(near(ev("asech(1)"), 0));
ok(near(ev("acsch(1)"), Math.asinh(1)));
ok(near(ev("acoth(2)"), Math.atanh(0.5)));
ok(near(ev("asech(0.5)", { angleMode: "deg" }), Math.acosh(2)));
// متغيرات وAns وثوابت
ok(ev("A+B", { vars: { a: 3, b: 4 } }) === 7);
ok(ev("ans*2", { ans: 21 }) === 42);
ok(near(ev("c0"), 299792458)); ok(near(ev("gee"), 9.80665));
assert.throws(() => ev("1/0"), /صفر/); passed++;
assert.throws(() => ev("sqrt(-1)"), /مركب/); passed++;
assert.throws(() => ev("foo(1)"), /غير معروف/); passed++;
assert.throws(() => ev("(1+2"), /قوس/); passed++;
// مركبة
const cz = ev("(1+2i)*(3-4i)", { complex: true });
ok(cz.re === 11 && cz.im === 2, JSON.stringify(cz));
const cd = ev("(4+2i)/(1-i)", { complex: true });
ok(near(cd.re, 1) && near(cd.im, 3));
ok(near(ev("abs(3+4i)", { complex: true }).re, 5));
ok(near(ev("arg(i)", { complex: true, angleMode: "deg" }).re, 90));
ok(near(ev("sqrt(-4)", { complex: true }).im, 2));
ok(near(ev("i^2", { complex: true }).re, -1));
ok(S.sciFormatComplex({ re: 1, im: -1 }) === "1 − i");
ok(S.sciPolar({ re: 0, im: 2 }, "deg").includes("∠ 90"));
// كسور وعرض طبيعي
ok(S.toFraction(0.75).text === "3/4"); ok(S.toFraction(1.5).mixed === "1 1/2");
ok(S.toFraction(-2.25).text === "-9/4"); ok(S.toFraction(3).text === "3");
ok(S.naturalHtml("(1)/(2)+sqrt(9)+x^(2)").includes('class="frac"'));
ok(S.naturalHtml("sqrt(9)").includes('class="rad"'));
ok(S.naturalHtml("2^3").includes("<sup>3</sup>"));
ok(!S.naturalHtml("<script>").includes("<script>"));
// إحصاء وانحدار وتوزيع طبيعي
const st = S.statsCalc([2, 4, 4, 4, 5, 5, 7, 9]);
ok(st.n === 8 && st.mean === 5 && st.median === 4.5 && st.sdPop === 2);
ok(near(st.sdSample, 2.138089935, 1e-9)); ok(st.mode.join() === "4");
const reg = S.regressionCalc([[1, 2], [2, 4], [3, 6]]);
ok(near(reg.a, 0) && near(reg.b, 2) && near(reg.r, 1) && near(reg.predict(10), 20));
ok(near(S.normalCdf(0), 0.5, 1e-7)); ok(near(S.normalCdf(1.96), 0.975, 1e-4));
const parsed = S.parseDataList("1,2\n2,4\n3,6");
ok(parsed.pairs.length === 3 && parsed.values.length === 3);
// معادلات
ok(S.solveLinearSystem([[2, 1], [1, -1]], [5, 1]).join() === "2,1");
const lin3 = S.solveLinearSystem([[1, 1, 1], [2, -1, 1], [1, 2, -1]], [6, 3, 2]);
ok(lin3.every((v, i) => near(v, [1, 2, 3][i], 1e-9)), lin3.join());
const quad = S.solveQuadratic(1, -5, 6);
ok(quad.map(r => r.re).sort().join() === "2,3");
const quadC = S.solveQuadratic(1, 0, 1);
ok(near(Math.abs(quadC[0].im), 1));
const cub = S.solveCubic(1, -6, 11, -6);
ok(cub.map(r => Math.round(r.re)).sort().join() === "1,2,3");
ok(near(S.solveNumeric("x^2-2", 1, { angleMode: "rad" }), Math.SQRT2, 1e-8));
ok(near(S.numericDerivative("x^3", 2, {}), 12, 1e-4));
ok(near(S.numericIntegral("sin(x)", 0, Math.PI, { angleMode: "rad" }), 2, 1e-6));
ok(S.numericSum("x", 1, 10, {}) === 55);
// مصفوفات ومتجهات
const A = S.parseMatrix("1 2\n3 4"), B = S.parseMatrix("5 6\n7 8");
ok(S.matDet(A) === -2);
ok(S.formatMatrix(S.matMul(A, B)) === "19  22\n43  50");
const inv = S.matInverse(A);
ok(near(inv[0][0], -2) && near(inv[0][1], 1) && near(inv[1][1], -0.5));
ok(S.matTranspose(A)[0].join() === "1,3");
ok(S.matAdd(A, B)[1][1] === 12);
const M8 = Array.from({length:8}, (_, i) => Array.from({length:8}, (_,j) => i === j ? i+1 : 0));
const bigMatrix = S.parseMatrix(M8.map(r => r.join(" ")).join("\n"));
ok(S.matDet(bigMatrix) === 40320);
ok(S.matRank(bigMatrix) === 8);
ok(near(S.matInverse(bigMatrix)[7][7], .125));
ok(S.matRank([[1,2,3],[2,4,6],[0,1,0]]) === 2);
ok(S.matRank([[1e-20,0],[0,1e-20]]) === 2);
ok(S.matRank([[0,0],[0,0]]) === 0);
assert.throws(() => S.parseMatrix("1 2 3 4 5 6 7 8 9"), /8×8/); passed++;

const v = S.vecOps([1, 2, 3], [4, 5, 6]);
ok(v.dot === 32 && v.cross.join() === "-3,6,-3" && near(v.normA, Math.sqrt(14)));
// أنظمة عددية وجدول
ok(S.baseConvert("FF", 16, 10).value === 255);
ok(S.baseConvert("1010", 2, 16).text === "A");
ok(S.baseConvert("-17", 8, 10).value === -15);
assert.throws(() => S.baseConvert("2", 2, 10), /أساس/); passed++;
ok(S.bitwiseOp(12, 10, "and") === 8); ok(S.bitwiseOp(12, 10, "xor") === 6);
const tbl = S.functionTable("x^2", 0, 3, 1, {});
ok(tbl.length === 4 && tbl[3].y === 9);
ok(S.SCI_CONSTANTS.length >= 15 && S.SCI_CONVERSIONS.length >= 15);

console.log(`calculator tests: ${passed} passed`);
