"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const E = require("../calculator-extended.js");
const near = (got, want, tol = 2e-11) => assert.ok(Math.abs(got - want) <= tol,
  `got ${got}; expected ${want}`);
const sol = (...a) => E.inequalityText(E.solveInequality(...a));
test("quadratic inequalities: four relations, signs and disjoint solutions", () => {
  assert.equal(sol(1, -5, 6, "<"), "(2, 3)");
  assert.equal(sol(1, -5, 6, ">="), "(−∞, 2] ∪ [3, ∞)");
  assert.equal(sol(-1, 5, -6, ">"), "(2, 3)");
  assert.equal(sol(-1, 5, -6, "≤"), "(−∞, 2] ∪ [3, ∞)");
});
test("quadratic repeated roots and no real roots", () => {
  assert.equal(sol(1, -2, 1, ">"), "(−∞, 1) ∪ (1, ∞)");
  assert.equal(sol(1, -2, 1, "<="), "{1}");
  assert.equal(sol(1, -2, 1, ">="), "ℝ");
  assert.equal(sol(1, -2, 1, "<"), "∅");
  assert.equal(sol(1, 0, 1, ">"), "ℝ");
  assert.equal(sol(1, 0, 1, "<="), "∅");
  assert.equal(sol(-1, 0, -1, "<="), "ℝ");
});
test("linear, constant and numerical stability cases", () => {
  assert.equal(sol(0, -2, 6, ">="), "(−∞, 3]");
  assert.equal(sol(0, 3, 6, "<"), "(−∞, -2)");
  assert.equal(sol(0, 0, 0, "<="), "ℝ");
  assert.equal(sol(0, 0, 0, ">"), "∅");
  assert.equal(sol(0, 0, -3, ">="), "∅");
  const roots = E.solveInequality(1, 1e10, 1, "<").roots;
  near(roots[0], -1e10, 1e-4); near(roots[1], -1e-10, 1e-20);
  assert.throws(() => sol("", 1, 0, "<"));
  assert.throws(() => sol(1, 1, 1, "=="));
});
test("ratio simplification is exact for decimals and scientific notation", () => {
  assert.equal(E.reduceRatio("1.5", "2.25").text, "2 : 3");
  assert.equal(E.reduceRatio("1e-3", "2.5e-3").text, "2 : 5");
  assert.equal(E.reduceRatio("-4", "-6").text, "2 : 3");
  assert.equal(E.reduceRatio("0", "-7").text, "0 : 1");
  assert.throws(() => E.reduceRatio("2", "0"));
  assert.throws(() => E.reduceRatio("NaN", "1"));
});
test("ratio solves any of four positions and checks exact equality", () => {
  assert.equal(E.solveRatio(["", "2", "3", "4"]).exact, "3/2");
  assert.equal(E.solveRatio(["2", "", "3", "4"]).exact, "8/3");
  assert.equal(E.solveRatio(["2", "4", "", "6"]).exact, "3");
  assert.equal(E.solveRatio(["2", "4", "3", ""]).exact, "6");
  assert.equal(E.solveRatio([".1", ".2", ".3", ".6"]).equal, true);
  assert.equal(E.solveRatio([".1", ".2", ".3", ".6000000000000001"]).equal, false);
  assert.equal(E.solveRatio(["0", "", "0", "2"]).kind, "infinite");
  assert.equal(E.solveRatio(["1", "", "0", "2"]).kind, "none");
  assert.equal(E.solveRatio(["0", "2", "1", ""]).kind, "none");
  assert.throws(() => E.solveRatio(["", "", "1", "2"]));
  assert.throws(() => E.solveRatio(["1", "0", "1", "1"]));
});
test("normal distribution standard cases and tail probabilities", () => {
  near(E.normalProbability({x: 0}), .5);
  near(E.normalProbability({x: 1.96}), .9750021048517795);
  near(E.normalProbability({x: -1.96}), .0249978951482204);
  near(E.normalProbability({x: -1.96, end: 1.96, operation: "range"}), .950004209703559);
  near(E.normalProbability({ x: 0, operation: "pdf" }), .3989422804014327);
  near(E.normalProbability({ mean: 50, sd: 10, x: 60 }), .8413447460685429);
  near(E.normalProbability({ x: 8, operation: "ge" }), 6.220960574271784e-16, 1e-26);
  near(E.normalProbability({ x: 8, end: 9, operation: "range"}), 6.219831985865866e-16, 1e-26);
  assert.throws(() => E.normalProbability({x: 0, sd: 0}));
  assert.throws(() => E.normalProbability({x: 2, end: 1, operation: "range"}));
});
test("binomial probabilities, inclusive bounds, support and edge cases", () => {
  const b = (x, operation, other={}) => E.binomialProbability({n: 10, p: .5, x, operation, ...other});
  near(b(5, "pmf"), .24609375);
  near(b(5, "le"), .623046875);
  near(b(5, "ge"), .623046875);
  near(b(4, "range", {end: 6}), .65625);
  near(b(10, "pmf"), 1/1024);
  near(b(11, "ge"), 0);
  near(b(11, "le"), 1);
  near(b(0, "pmf", {p: 0}), 1);
  near(b(10, "pmf", {p: 1}), 1);
  near(b(10, "ge", {p: 1}), 1);
  near(b(0, "le", {n: 0}), 1);
  near(b(5000, "le", {n: 10000}), .5039893230696911, 3e-10);
  assert.throws(() => b(1, "pmf", {n: 1.5}));
  assert.throws(() => b(1, "pmf", {p: 1.01}));
});
test("Poisson probabilities, ranges and edge cases", () => {
  const p = (x, operation, other={}) => E.poissonProbability({lambda: 3, x, operation, ...other});
  near(p(0, "pmf"), Math.exp(-3));
  near(p(2, "pmf"), .22404180765538775);
  near(p(2, "le"), .42319008112684353);
  near(p(2, "ge"), .8008517265285442);
  near(p(2, "range", {end: 3}), .4480836153107755);
  near(p(0, "le", {lambda: 0}), 1);
  near(p(1, "ge", {lambda: 0}), 0);
  near(p(0, "ge", {lambda: 0}), 1);
  near(p(0, "pmf", {lambda: 0}), 1);
  near(p(1, "pmf", {lambda: 0}), 0);
  assert.throws(() => p(1, "pmf", {lambda: -1}));
  assert.throws(() => p(1.5, "pmf"));
});
