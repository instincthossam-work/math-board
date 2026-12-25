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
