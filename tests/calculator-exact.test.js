"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validateExactExpression, exactCompute } = require("../calculator-exact.js");
const n = require("../vendor/nerdamer/nerdamer-2.1.0.js");
test("exact radicals, pi, fractions and special angles", () => {
  assert.equal(exactCompute(n, "sqrt(18)+sqrt(8)").text, "5*2^(1/2)");
  assert.equal(exactCompute(n, "π/3+π/6").latex, "\\frac{\\pi}{2}");
  assert.equal(exactCompute(n, "1/3+1/6").text, "1/2");
  assert.equal(exactCompute(n, "sin(pi/6)").text, "1/2");
  assert.equal(exactCompute(n, "√(8)").display, "2·√2");
});
test("algebra expansion, factoring and differentiation are real computations", () => {
  assert.equal(exactCompute(n, "(x+1)^3", "expand").text, "1+3*x+3*x^2+x^3");
  assert.equal(exactCompute(n, "x^2-4", "factor").latex, "\\left(x-2\\right) \\cdot \\left(x+2\\right)");
  assert.equal(exactCompute(n, "x^3+2x", "derivative").text, "2+3*x^2");
});
test("exact adapter rejects scripting, unknown names and invalid expressions", () => {
  for (const s of ["x=9", "x;print(x)", "while(1)", "import('x')", "sqrt((2)", "sqrt(2))",
    "x+".repeat(70), "1234567890123456", "foo(2)", "[x,2]", "true"]) {
    assert.throws(() => validateExactExpression(s), s);
  }
  assert.throws(() => exactCompute(n, "x", "eval"));
  assert.throws(() => exactCompute(null, "x"));
  assert.throws(() => exactCompute(n, "1+"));
});

test("factorial notation is explicitly directed to calculation mode, never silently reinterpreted", () => {
  for (const expr of ["5!", "5!!", "(5!)!", "0!!", "(-1)!!", "5!!!"]) {
    assert.throws(() => exactCompute(n, expr), /وضع الحساب/);
  }
});

test("base-ten log and natural ln agree with numeric mode, including nested calls", () => {
  const S = require("../calculator.js");
  for (const [expr, expected] of [["log(1000)","3"],["ln(e)","1"],["log(1+99)","2"],
    ["log(log(100))","ln(2)*ln(10)^-1"],["ln(log(100))","ln(2)"],["log(1/100)","-2"],
    ["log(e)","ln(10)^-1"],["log(1000)+ln(e)","4"],["log ((10+90))","2"]]) {
    const result = exactCompute(n, expr);
    assert.equal(result.text, expected, expr);
    assert.ok(Math.abs(S.sciEvaluate(result.text)-S.sciEvaluate(expr))<1e-12, expr);
    assert.ok(!/\\mathrm\{log\}/.test(result.latex), "ambiguous LaTeX log");
    assert.equal(exactCompute(n,result.display).text,result.text, "display round trip "+expr);
  }
  for (const operation of ["simplify","expand","factor"]) {
    const result = exactCompute(n,"log(x)",operation);
    assert.match(result.text,/ln\(x\)/);assert.match(result.latex,/\\ln/);
    assert.ok(Math.abs(S.sciEvaluate(result.text,{vars:{x:100}})-2)<1e-12);
  }
  for (const expr of ["log(100,10)","log","ln","log(x,2)","log10(100)","log(1);ln(e)"])
    assert.throws(()=>exactCompute(n,expr));
});
test("logarithm derivative uses ln and stays correct when copied back", () => {
  const S = require("../calculator.js");
  for (const [expr,x,expected] of [
    ["log(x)",10,1/(10*Math.log(10))],
    ["ln(x)",10,1/10],
    ["log(log(x))",100,1/(100*Math.log(100)*Math.log(10))]
  ]) {
    const result=exactCompute(n,expr,"derivative");
    assert.ok(Math.abs(S.sciEvaluate(result.text,{vars:{x}})-expected)<1e-12,expr);
    const roundtrip=exactCompute(n,result.display);
    assert.ok(Math.abs(S.sciEvaluate(roundtrip.text,{vars:{x}})-expected)<1e-12,expr+" copied");
  }
  assert.equal(exactCompute(n,"sin(pi/6)").text,"1/2");
});
