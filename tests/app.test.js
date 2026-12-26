const assert = require("node:assert");
const fs = require("node:fs");
const { PALETTE, GRID, clampWidth, createPage, serializeState, parseState,
  serializeProject, parseProject, distance, angleDegrees, formatNumber, formatTimer,
  evaluateExpression, sampleFunction, latexToText } = require("../app.js");

let passed = 0;
const eq = (a, b, msg) => { assert.equal(a, b, msg); passed++; };
const near = (a, b, msg) => { assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} != ${b}`); passed++; };
const throws = (fn, msg) => { assert.throws(fn, undefined, msg); passed++; };
const ok = (v, msg) => { assert.ok(v, msg); passed++; };

/* الأساسيات القديمة */
eq(PALETTE.length, 8);
eq(clampWidth(0), 1);
eq(clampWidth(99), 30);
assert.deepEqual(createPage(), { image: null, undo: [], redo: [] }); passed++;
const parsed = parseState(serializeState([{ image: "data:image/png;base64,x" }, { image: null }], 1));
eq(parsed.pages.length, 2);
eq(parsed.current, 1);
eq(parseState("not json"), null);

/* ملف المشروع JSON */
const project = parseProject(serializeProject(
  [{ image: "data:image/png;base64,AAA" }, { image: null }, { image: "data:image/png;base64,BBB" }], 2));
eq(project.pages.length, 3);
eq(project.current, 2);
eq(project.pages[0].image, "data:image/png;base64,AAA");
throws(() => parseProject("{}"), "يرفض ملفًا ليس مشروعًا");
throws(() => parseProject('{"app":"math-board","pages":["https://evil.example/x.png"]}'), "يرفض روابط خارجية");
throws(() => parseProject("not json"), "يرفض JSON تالفًا");

/* هندسة: مسطرة ومنقلة وبركار */
eq(GRID, 40);
near(distance({ x: 0, y: 0 }, { x: 120, y: 160 }), 200, "مسافة فيثاغورس");
eq(distance({ x: 5, y: 5 }, { x: 5, y: 5 }), 0);
near(angleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }), 90, "زاوية قائمة");
near(angleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: -10, y: 0 }), 180, "زاوية مستقيمة");
near(angleDegrees({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 10 }), 45, "زاوية 45");
eq(angleDegrees({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }), 0);

/* المؤقت والتنسيق */
eq(formatTimer(0), "00:00");
eq(formatTimer(65), "01:05");
eq(formatTimer(3661), "1:01:01");
eq(formatTimer(-5), "00:00");
eq(formatNumber(2.5000000001), "2.5");
eq(formatNumber(Infinity), "غير معرّف");

/* الآلة الحاسبة الآمنة */
eq(evaluateExpression("2+3*4"), 14);
eq(evaluateExpression("(2+3)*4"), 20);
eq(evaluateExpression("2^3^2"), 512);
eq(evaluateExpression("-2^2"), -4);
eq(evaluateExpression("2^-2"), 0.25);
eq(evaluateExpression("10%3"), 1);
eq(evaluateExpression("2(3+4)"), 14, "ضرب ضمني");
eq(evaluateExpression("3pi"), 3 * Math.PI, "ضرب ضمني مع ثابت");
eq(evaluateExpression("sqrt(81)+abs(-5)"), 14);
eq(evaluateExpression("log(1000)"), 3);
near(evaluateExpression("sin(90)", { degrees: true }), 1, "جيب بالدرجات");
near(evaluateExpression("sin(pi/2)"), 1, "جيب بالراديان");
eq(evaluateExpression("2x+1", { x: 4 }), 9);
throws(() => evaluateExpression("1/0"), "قسمة على صفر");
throws(() => evaluateExpression("2+"), "تعبير ناقص");
throws(() => evaluateExpression("(2+3"), "قوس غير مغلق");
throws(() => evaluateExpression("alert(1)"), "لا تنفيذ كود");
throws(() => evaluateExpression("x+1"), "x خارج الرسم");
throws(() => evaluateExpression(""), "فارغ");
throws(() => evaluateExpression("2;3"), "رمز خطير مرفوض");

/* رسم الدوال */
const pts = sampleFunction("x^2", -2, 2, 4);
eq(pts.length, 5);
eq(pts[0].y, 4);
eq(pts[2].y, 0);
const withGap = sampleFunction("1/x", -1, 1, 2);
eq(withGap[1].y, null, "نقطة غير معرّفة تصبح فجوة");
throws(() => sampleFunction("x", 5, 5), "مجال فارغ");
throws(() => sampleFunction("foo(x)", -1, 1), "دالة مجهولة");

/* LaTeX احتياطي */
eq(latexToText("\\frac{a}{b}"), "(a)/(b)");
ok(latexToText("\\sqrt{x}+\\pi").includes("π"), "رموز يونانية");

/* وجود الميزات في الواجهة والكود */
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
const js = fs.readFileSync(__dirname + "/../app.js", "utf8");
const readme = fs.readFileSync(__dirname + "/../README.md", "utf8");
for (const feature of ["pen", "eraser", "line", "rect", "circle", "triangle", "text",
  "ruler", "protractor", "compass", "latexPanel", "latexPreview", "insertLatexBtn",
  "imageInput", "pdfInput", "spotlightBtn", "curtainBtn", "timerStart", "calcInput",
  "graphInput", "graphDrawBtn", "exportPdfBtn", "exportProjectBtn", "projectInput",
  "katex@0.16.11", "pdf.js/3.11.174"]) {
  ok(html.includes(feature), `missing in html: ${feature}`);
}
for (const feature of ["renderToString", "pdfjsLib", "getDocument", "drawRuler",
  "drawProtractor", "drawCompass", "serializeProject", "parseProject", "exportPdf",
  "evaluateExpression", "sampleFunction"]) {
  ok(js.includes(feature), `missing in js: ${feature}`);
}
ok(!/\beval\s*\(/.test(js), "لا eval في الكود");
ok(!/new Function/.test(js), "لا Function constructor");
ok(readme.includes("KaTeX") && readme.includes("MIT"), "ترخيص KaTeX مذكور");
ok(readme.includes("pdf.js") && readme.includes("Apache-2.0"), "ترخيص pdf.js مذكور");

eq(evaluateExpression("5!"), 120);
eq(evaluateExpression("0!"), 1);
throws(() => evaluateExpression("3.5!"), "مضروب غير صحيح مرفوض");
eq(evaluateExpression("ans*2", { ans: 21 }), 42);
throws(() => evaluateExpression("ans+1"), "Ans بلا نتيجة سابقة مرفوض");
near(evaluateExpression("sin(90)", { degrees: true }), 1, "جيب 90 درجة");
/* دوال مقلوبة وزائدية متسقة مع كلمات الخط اليدوي والحاسبة */
near(evaluateExpression("cot(45)", { degrees: true }), 1, "ظل تمام 45 درجة");
near(evaluateExpression("sec(60)", { degrees: true }), 2, "قاطع 60 درجة");
near(evaluateExpression("csc(30)", { degrees: true }), 2, "قاطع تمام 30 درجة");
near(evaluateExpression("sec(0)"), 1, "قاطع صفر راديان");
near(evaluateExpression("sinh(0)"), 0, "جيب زائدي صفر");
near(evaluateExpression("cosh(0)"), 1, "جيب تمام زائدي صفر");
near(evaluateExpression("tanh(1)"), Math.tanh(1), "ظل زائدي");
eq(evaluateExpression("cbrt(27)"), 3);
eq(evaluateExpression("cbrt(-8)"), -2);
/* زائدية عكسية: بلا تحويل درجات، متسقة مع الخط والحاسبة */
eq(evaluateExpression("asinh(0)"), 0);
eq(evaluateExpression("acosh(1)"), 0);
eq(evaluateExpression("atanh(0)"), 0);
near(evaluateExpression("asinh(1)"), Math.asinh(1), "جيب زائدي عكسي");
near(evaluateExpression("atanh(0.5)", { degrees: true }), Math.atanh(0.5),
  "زائدية عكسية لا تتأثر بالدرجات");
/* مقلوبات زائدية: بلا تحويل درجات، متسقة مع الخط والحاسبة */
eq(evaluateExpression("sech(0)"), 1);
near(evaluateExpression("csch(1)"), 1 / Math.sinh(1), "قاطع تمام زائدي");
near(evaluateExpression("coth(1)"), 1 / Math.tanh(1), "ظل تمام زائدي");
near(evaluateExpression("sech(1)", { degrees: true }), 1 / Math.cosh(1),
  "مقلوب زائدي لا يتأثر بالدرجات");
/* مقلوبات زائدية عكسية: بلا تحويل درجات، متسقة مع الخط والحاسبة */
eq(evaluateExpression("asech(1)"), 0);
near(evaluateExpression("acsch(1)"), Math.asinh(1), "قاطع تمام زائدي عكسي");
near(evaluateExpression("acoth(2)"), Math.atanh(0.5), "ظل تمام زائدي عكسي");
near(evaluateExpression("asech(0.5)", { degrees: true }), Math.acosh(2),
  "مقلوب زائدي عكسي لا يتأثر بالدرجات");
console.log(`math-board tests: ${passed} passed`);
