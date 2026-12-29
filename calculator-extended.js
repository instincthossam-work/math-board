"use strict";
/* Original, dependency-free extensions to Math Board's scientific calculator. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.SciCalcExtended = api;
})(typeof window !== "undefined" ? window : null, function () {
  const fail = msg => { throw new Error(msg); };
  function numeric(value, name) {
    if (value === null || value === undefined || String(value).trim() === "")
      fail(`أدخل قيمة ${name}.`);
    const n = Number(value);
    if (!Number.isFinite(n)) fail(`قيمة ${name} يجب أن تكون رقمًا منتهيًا.`);
    return n;
  }
  function integer(value, name, min, max) {
    const n = numeric(value, name);
    if (!Number.isSafeInteger(n) || n < min || n > max)
      fail(`${name} يجب أن يكون عددًا صحيحًا من ${min} إلى ${max}.`);
    return n;
  }
  const clamp01 = n => Math.max(0, Math.min(1, n));
  const cleanZero = x => x === 0 ? 0 : x;
  function numText(x) { return String(Number(x.toPrecision(12))); }

  /* Polynomial inequalities: ax²+bx+c relation 0. */
  function solveInequality(a, b, c, relation) {
    a = numeric(a, "a"); b = numeric(b, "b"); c = numeric(c, "c");
    relation = ({ "≤": "<=", "≥": ">=" })[relation] || relation;
    if (!["<", ">", "<=", ">="].includes(relation)) fail("اختر علاقة صحيحة.");
    const positive = relation[0] === ">", inclusive = relation.length === 2;
    const kind = positive ? 1 : -1;
    const all = () => [{ start: -Infinity, end: Infinity, includeStart: false, includeEnd: false }];
    const interval = (start, end, includeStart = false, includeEnd = false) => ({
      start: cleanZero(start), end: cleanZero(end), includeStart: Number.isFinite(start) && includeStart,
      includeEnd: Number.isFinite(end) && includeEnd
    });
    const matches = value => kind * value > 0 || (inclusive && value === 0);
    if (a === 0 && b === 0)
      return { roots: [], intervals: matches(c) ? all() : [] };
    if (a === 0) {
      const r = cleanZero(-c / b);
      if (!Number.isFinite(r)) fail("نقطة الفصل خارج النطاق العددي.");
      const right = Math.sign(b) === kind;
      return { roots: [r], intervals: right ? [interval(r, Infinity, inclusive)] :
        [interval(-Infinity, r, false, inclusive)] };
    }
    // Scale coefficients to avoid overflow when computing the discriminant.
    const scale = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
    const A = a / scale, B = b / scale, C = c / scale;
    if (A === 0) fail("المعاملات متفاوتة بدرجة تتجاوز الدقة العددية.");
    const left = B * B, right = 4 * A * C;
    let discriminant = left - right;
    if (Math.abs(discriminant) <= 8 * Number.EPSILON * (Math.abs(left) + Math.abs(right)))
      discriminant = 0;
    const outside = Math.sign(a) === kind;
    if (discriminant < 0) return { roots: [], intervals: outside ? all() : [] };
    if (discriminant === 0) {
      const r = cleanZero(-B / (2 * A));
      if (!Number.isFinite(r)) fail("جذر المعادلة خارج النطاق العددي.");
      const solution = outside
        ? inclusive ? all() : [interval(-Infinity, r), interval(r, Infinity)]
        : inclusive ? [interval(r, r, true, true)] : [];
      return { roots: [r], intervals: solution };
    }
    const sq = Math.sqrt(discriminant);
    // Stable quadratic formula avoids subtracting almost equal numbers.
    const q = -0.5 * (B + (B >= 0 ? sq : -sq));
    const roots = [cleanZero(q / A), cleanZero(C / q)].sort((x, y) => x - y);
    if (roots.some(x => !Number.isFinite(x))) fail("جذور المعادلة خارج النطاق العددي.");
    const [r1, r2] = roots;
    return { roots, intervals: outside
      ? [interval(-Infinity, r1, false, inclusive), interval(r2, Infinity, inclusive)]
      : [interval(r1, r2, inclusive, inclusive)] };
  }
  function inequalityText(result) {
    const { intervals } = result;
    if (!intervals.length) return "∅";
    if (intervals.length === 1 && intervals[0].start === -Infinity && intervals[0].end === Infinity)
      return "ℝ";
    const display = x => x === Infinity ? "∞" : x === -Infinity ? "−∞" : numText(x);
    return intervals.map(({ start, end, includeStart, includeEnd }) => start === end
      ? `{${display(start)}}`
      : `${includeStart ? "[" : "("}${display(start)}, ${display(end)}${includeEnd ? "]" : ")"}`).join(" ∪ ");
  }

  /* Exact rational arithmetic for decimal/scientific notation ratio inputs. */
  const absBig = a => a < 0n ? -a : a;
  function gcd(a, b) { a = absBig(a); b = absBig(b); while (b) [a, b] = [b, a % b]; return a; }
  function frac(n, d) {
    if (!d) fail("لا يمكن القسمة على صفر.");
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d); return { n: n / g, d: d / g };
  }
  function decimalFraction(value, name) {
    const raw = String(value).trim();
    const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(raw);
    if (!match) fail(`قيمة ${name} يجب أن تكون عددًا عشريًا صالحًا.`);
    const before = match[2] || "", after = match[3] ?? match[4] ?? "";
    const exponent = Number(match[5] || "0") - after.length;
    if (before.length + after.length > 40 || !Number.isSafeInteger(exponent) || Math.abs(exponent) > 100)
      fail("استخدم حتى 40 رقمًا وأسًا لا يتجاوز 100.");
    const n = BigInt((before + after) || "0") * (match[1] === "-" ? -1n : 1n);
    return exponent >= 0 ? frac(n * 10n ** BigInt(exponent), 1n) : frac(n, 10n ** BigInt(-exponent));
  }
  const multiply = (a, b) => frac(a.n * b.n, a.d * b.d);
  const divide = (a, b) => frac(a.n * b.d, a.d * b.n);
  const fractionText = f => f.d === 1n ? String(f.n) : `${f.n}/${f.d}`;
  const decimalApprox = f => Number(f.n) / Number(f.d);
  function reduceRatio(aValue, bValue) {
    const a = decimalFraction(aValue, "a"), b = decimalFraction(bValue, "b");
    if (b.n === 0n) fail("المقام b لا يمكن أن يكون صفرًا.");
    const r = divide(a, b);
    return { left: String(r.n), right: String(r.d), text: `${r.n} : ${r.d}`, approx: decimalApprox(r) };
  }
  function solveRatio(values) {
    if (!Array.isArray(values) || values.length !== 4) fail("أدخل القيم الأربع.");
    const missing = [];
    const f = values.map((v, i) => {
      if (v == null || String(v).trim() === "") { missing.push(i); return null; }
      return decimalFraction(v, "abcd"[i]);
    });
    if (missing.length > 1) fail("اترك قيمة واحدة فقط مجهولة.");
    if (f[1] && !f[1].n || f[3] && !f[3].n) fail("المقامات b وd يجب ألا تكون صفرًا.");
    if (!missing.length) {
      const left = divide(f[0], f[1]), right = divide(f[2], f[3]);
      return { kind: "check", equal: left.n === right.n && left.d === right.d,
        text: `${left.n}:${left.d} ${left.n === right.n && left.d === right.d ? "=" : "≠"} ${right.n}:${right.d}` };
    }
    const i = missing[0], [a, b, c, d] = f;
    let numerator, denominator;
    if (i === 0) { numerator = multiply(b, c); denominator = d; }
    if (i === 1) { numerator = multiply(a, d); denominator = c; }
    if (i === 2) { numerator = multiply(a, d); denominator = b; }
    if (i === 3) { numerator = multiply(b, c); denominator = a; }
    if (denominator.n === 0n)
      return { kind: numerator.n === 0n ? "infinite" : "none", field: "abcd"[i],
        text: numerator.n === 0n ? "عدد لا نهائي من الحلول غير الصفرية" : "لا يوجد حل صالح" };
    const result = divide(numerator, denominator);
    if ((i === 1 || i === 3) && result.n === 0n)
      return { kind: "none", field: "abcd"[i], text: "لا يوجد حل بمقام غير صفري" };
    return { kind: "value", field: "abcd"[i], text: `${"abcd"[i]} = ${fractionText(result)}`,
      exact: fractionText(result), approx: decimalApprox(result) };
  }

  /* Probability distributions. Independent of external math libraries. */
  function logGamma(z) {
    const p = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
      -176.6150291621406, 12.507343278686905, -0.13857109526572012,
      9.984369578019572e-6, 1.5056327351493116e-7];
    z -= 1;
    let v = 0.9999999999998099;
    for (let i = 0; i < p.length; i++) v += p[i] / (z + i + 1);
    const t = z + p.length - 0.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + .5) * Math.log(t) - t + Math.log(v);
  }
  // Regularized lower and upper incomplete gamma; use the smaller-tail expansion.
  function gammaTails(a, x) {
    if (x <= 0) return { lower: 0, upper: 1 };
    if (!Number.isFinite(x)) return { lower: 1, upper: 0 };
    const scale = Math.exp(a * Math.log(x) - x - logGamma(a));
    const eps = 2e-14, tiny = 1e-300;
    if (x < a + 1) {
      let ap = a, term = 1 / a, sum = term;
      for (let i = 0; i < 20000; i++) {
        ap++; term *= x / ap; sum += term;
        if (Math.abs(term) < Math.abs(sum) * eps) {
          const lower = clamp01(scale * sum); return { lower, upper: 1 - lower };
        }
      }
    } else {
      let b = x + 1 - a, c = 1 / tiny, d = 1 / Math.max(b, tiny), h = d;
      for (let i = 1; i <= 20000; ++i) {
        const an = -i * (i - a); b += 2;
        d = an * d + b; if (Math.abs(d) < tiny) d = tiny;
        c = b + an / c; if (Math.abs(c) < tiny) c = tiny;
        d = 1 / d;
        const delta = d * c; h *= delta;
        if (Math.abs(delta - 1) < eps) {
          const upper = clamp01(scale * h); return { lower: 1 - upper, upper };
        }
      }
    }
    fail("تعذر حساب الاحتمال بهذه القيم ضمن الدقة المتاحة.");
  }
  function normalTails(z) {
    if (z === 0) return { lower: .5, upper: .5 };
    const x = z * z / 2;
    const tail = .5 * gammaTails(.5, x).upper;
    return z > 0 ? { lower: 1 - tail, upper: tail } : { lower: tail, upper: 1 - tail };
  }
  function normalProbability({ mean = 0, sd = 1, x, end, operation = "le" }) {
    mean = numeric(mean, "μ"); sd = numeric(sd, "σ");
    x = numeric(x, "x");
    if (sd <= 0) fail("الانحراف المعياري σ يجب أن يكون موجبًا.");
    const z = (x - mean) / sd;
    if (operation === "pdf") return Math.exp(-.5 * z * z) / (sd * Math.sqrt(2 * Math.PI));
    const a = normalTails(z);
    if (operation === "le") return a.lower;
    if (operation === "ge") return a.upper;
    if (operation === "range") {
      end = numeric(end, "b"); if (end < x) fail("الحد الأعلى يجب ألا يقل عن الحد الأدنى.");
      const b = normalTails((end - mean) / sd);
      return clamp01(z >= 0 ? a.upper - b.upper : b.lower - a.lower);
    }
    fail("اختر عملية احتمال صحيحة.");
  }
  function binomialLogPmf(n, p, k) {
    if (k < 0 || k > n) return -Infinity;
    if (p === 0) return k === 0 ? 0 : -Infinity;
    if (p === 1) return k === n ? 0 : -Infinity;
    return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) +
      k * Math.log(p) + (n - k) * Math.log1p(-p);
  }
  function binomialRange(n, p, min, max) {
    min = Math.max(0, min); max = Math.min(n, max);
    if (min > max) return 0;
    if (min === 0 && max === n) return 1;
    if (p === 0) return min === 0 ? 1 : 0;
    if (p === 1) return max === n ? 1 : 0;
    const mode = Math.max(min, Math.min(max, Math.floor((n + 1) * p)));
    const base = binomialLogPmf(n, p, mode);
    let sum = 1;
    // Log-space relative recurrence is stable even near the tails.
    let term = 0;
    for (let k = mode; k > min; k--) {
      term += Math.log(k) + Math.log1p(-p) - Math.log(n - k + 1) - Math.log(p);
      sum += Math.exp(term);
    }
    term = 0;
    for (let k = mode; k < max; k++) {
      term += Math.log(n - k) + Math.log(p) - Math.log(k + 1) - Math.log1p(-p);
      sum += Math.exp(term);
    }
    return clamp01(Math.exp(base + Math.log(sum)));
  }
  function binomialProbability({ n, p, x, end, operation = "le" }) {
    n = integer(n, "n", 0, 10000); p = numeric(p, "p");
    if (p < 0 || p > 1) fail("الاحتمال p يجب أن يقع من 0 إلى 1.");
    x = integer(x, "x", 0, 10000);
    if (operation === "pmf") return clamp01(Math.exp(binomialLogPmf(n, p, x)));
    if (operation === "le") return x >= n ? 1 : x < n * p ? binomialRange(n, p, 0, x)
      : 1 - binomialRange(n, p, x + 1, n);
    if (operation === "ge") return x > n ? 0 : x <= n * p ? 1 - binomialRange(n, p, 0, x - 1)
      : binomialRange(n, p, x, n);
    if (operation === "range") {
      end = integer(end, "b", 0, 10000);
      if (end < x) fail("الحد الأعلى يجب ألا يقل عن الحد الأدنى.");
      return binomialRange(n, p, x, end);
    }
    fail("اختر عملية احتمال صحيحة.");
  }
  function poissonTails(lambda, k) {
    if (k < 0) return { lower: 0, upper: 1 };
    if (lambda === 0) return { lower: 1, upper: 0 };
    const gamma = gammaTails(k + 1, lambda);
    return { lower: gamma.upper, upper: gamma.lower };
  }
  function poissonProbability({ lambda, x, end, operation = "le" }) {
    lambda = numeric(lambda, "λ");
    if (lambda < 0 || lambda > 10000) fail("المعدل λ يجب أن يقع من 0 إلى 10000.");
    x = integer(x, "x", 0, 100000);
    if (operation === "pmf") return lambda === 0 ? (x === 0 ? 1 : 0)
      : clamp01(Math.exp(x * Math.log(lambda) - lambda - logGamma(x + 1)));
    if (operation === "le") return poissonTails(lambda, x).lower;
    if (operation === "ge") return poissonTails(lambda, x - 1).upper;
    if (operation === "range") {
      end = integer(end, "b", 0, 100000);
      if (end < x) fail("الحد الأعلى يجب ألا يقل عن الحد الأدنى.");
      const a = poissonTails(lambda, x - 1), b = poissonTails(lambda, end);
      return clamp01(x > lambda ? a.upper - b.upper : b.lower - a.lower);
    }
    fail("اختر عملية احتمال صحيحة.");
  }
  return { solveInequality, inequalityText, reduceRatio, solveRatio,
    normalProbability, binomialProbability, poissonProbability };
});
