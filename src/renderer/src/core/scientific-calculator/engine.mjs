"use strict";
/* آلة علمية أصلية لسبورة الرياضيات — منطق حسابي نقي قابل للاختبار، بلا أصول أو كود محمي.
   محرك تعبيرات آمن (بلا eval) + أوضاع: حساب، مركبة، إحصاء، معادلات، مصفوفات،
   متجهات، جدول دالة، أنظمة عددية. mathjs (Apache-2.0) يُستخدم اختياريًا إن حُمّل. */

const SCI_CONSTANTS = [
  ["π", "pi", Math.PI], ["e", "e", Math.E], ["سرعة الضوء c (m/s)", "c0", 299792458],
  ["ثابت بلانك h (J·s)", "h0", 6.62607015e-34], ["شحنة الإلكترون (C)", "qe", 1.602176634e-19],
  ["كتلة الإلكترون (kg)", "me", 9.1093837015e-31], ["كتلة البروتون (kg)", "mp", 1.67262192369e-27],
  ["ثابت أفوجادرو", "na", 6.02214076e23], ["ثابت الغاز R", "rgas", 8.314462618],
  ["ثابت الجاذبية G", "grav", 6.67430e-11], ["تسارع الجاذبية g", "gee", 9.80665],
  ["ثابت بولتزمان k", "kb", 1.380649e-23], ["سماحية الفراغ ε0", "eps0", 8.8541878128e-12],
  ["نفاذية الفراغ μ0", "mu0", 1.25663706212e-6], ["وحدة فلكية (m)", "au", 1.495978707e11],
  ["سنة ضوئية (m)", "ly", 9.4607304725808e15],
];
const SCI_CONVERSIONS = [
  ["بوصة ← سم", 2.54], ["سم ← بوصة", 1 / 2.54], ["قدم ← متر", 0.3048], ["متر ← قدم", 1 / 0.3048],
  ["ميل ← كم", 1.609344], ["كم ← ميل", 1 / 1.609344], ["رطل ← كجم", 0.45359237],
  ["كجم ← رطل", 1 / 0.45359237], ["درجة ← راديان", Math.PI / 180], ["راديان ← درجة", 180 / Math.PI],
  ["حصان ← واط", 745.699872], ["واط ← حصان", 1 / 745.699872], ["ضغط جوي ← باسكال", 101325],
  ["سعرة ← جول", 4.184], ["جول ← سعرة", 1 / 4.184], ["غالون أمريكي ← لتر", 3.785411784],
];

function sciNum(v, fb) { const n = Number(v); return Number.isFinite(n) ? n : fb; }
function angleToRad(v, mode) {
  return mode === "deg" ? v * Math.PI / 180 : mode === "grad" ? v * Math.PI / 200 : v;
}
function radToAngle(v, mode) {
  return mode === "deg" ? v * 180 / Math.PI : mode === "grad" ? v * 200 / Math.PI : v;
}
function sciFactorial(n) {
  if (n < 0) throw new Error("المضروب لعدد سالب غير معرّف");
  if (Number.isInteger(n)) {
    if (n > 170) throw new Error("المضروب أكبر من حد العرض");
    let r = 1; for (let i = 2; i <= n; i++) r *= i; return r;
  }
  return sciGamma(n + 1);
}
// n!! = n(n-2)...; the elementary double factorial is defined for integers n >= -1.
function sciDoubleFactorial(n) {
  if (!Number.isSafeInteger(n) || n < -1)
    throw new Error("المضروب المزدوج يحتاج عددًا صحيحًا لا يقل عن −1");
  let r = 1;
  for (let i = n; i > 1; i -= 2) {
    r *= i;
    if (!Number.isFinite(r)) throw new Error("المضروب المزدوج أكبر من حد العرض");
  }
  return r;
}
function sciGamma(z) { // Lanczos
  const p = [0.9999999999998099, 676.5203681218851, -1259.1392167224028,
    771.3234287776531, -176.6150291621406, 12.507343278686905,
    -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * sciGamma(1 - z));
  z -= 1; let x = p[0];
  for (let i = 1; i < 9; i++) x += p[i] / (z + i);
  const t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}
function sciGcd(a, b) {
  a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
  while (b) { const t = a % b; a = b; b = t; } return a;
}
function sciNcr(n, r) {
  if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n < 0)
    throw new Error("nCr يحتاج أعدادًا صحيحة 0≤r≤n");
  r = Math.min(r, n - r); let out = 1;
  if (!Number.isSafeInteger(n) || r>10000) throw new Error("Combination exceeds safe calculation range");
  for (let i = 1; i <= r; i++) {
    out = out * ((n - r + i) / i);
    if (!Number.isFinite(out)) throw new Error("Combination exceeds numeric range");
  }
  return Math.round(out);
}
function sciNpr(n, r) {
  if (!Number.isInteger(n) || !Number.isInteger(r) || r < 0 || r > n || n < 0)
    throw new Error("nPr يحتاج أعدادًا صحيحة 0≤r≤n");
  if (!Number.isSafeInteger(n) || r>10000) throw new Error("Permutation exceeds safe calculation range");
  let out = 1; for (let i = 0; i < r; i++) {
    out *= n - i;
    if (!Number.isFinite(out)) throw new Error("Permutation exceeds numeric range");
  } return out;
}

/* ---------- محلل تعبيرات عام بقيم حقيقية أو مركبة ---------- */
function sciTokenize(input) {
  const tokens = []; let i = 0;
  const s = String(input || "");
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i, dots = 0;
      while (j < s.length && /[0-9.]/.test(s[j])) { if (s[j] === ".") dots++; j++; }
      // Preserve native rich input of scientific notation (2e3, 1e-3).
      if (/[eE]/.test(s[j] || "") && /^[+-]?\d+/.test(s.slice(j+1))) {
        j += 1 + /^[+-]?\d+/.exec(s.slice(j+1))[0].length;
      }
      const text = s.slice(i, j);
      if (dots > 1 || text === ".") throw new Error(`عدد غير صالح: ${text}`);
      if (!Number.isFinite(Number(text))) throw new Error("Invalid number");
      tokens.push({ t: "num", v: Number(text) }); i = j; continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z0-9_]/.test(s[j])) j++;
      tokens.push({ t: "id", v: s.slice(i, j).toLowerCase() }); i = j; continue;
    }
    if ("+-*/^%(),!".includes(ch)) { tokens.push({ t: ch }); i++; continue; }
    throw new Error(`رمز غير مدعوم: ${ch}`);
  }
  return tokens;
}

const R = { // عمليات حقيقية
  lift: v => v, add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b,
  div: (a, b) => { if (b === 0) throw new Error("القسمة على صفر غير معرّفة"); return a / b; },
  mod: (a, b) => { if (b === 0) throw new Error("القسمة على صفر غير معرّفة"); return a % b; },
  pow: (a, b) => Math.pow(a, b), neg: a => -a, fact: sciFactorial, doubleFact: sciDoubleFactorial,
};
const C = { // عمليات مركبة {re, im}
  lift: v => (typeof v === "object" && v ? v : { re: Number(v) || 0, im: 0 }),
  add: (a, b) => ({ re: a.re + b.re, im: a.im + b.im }),
  sub: (a, b) => ({ re: a.re - b.re, im: a.im - b.im }),
  mul: (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re }),
  div: (a, b) => {
    const d = b.re * b.re + b.im * b.im;
    if (!d) throw new Error("القسمة على صفر غير معرّفة");
    return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
  },
  mod: () => { throw new Error("باقي القسمة غير متاح في الوضع المركب"); },
  pow: (a, b) => {
    if (Math.abs(b.im) < 1e-12 && Number.isInteger(b.re) && Math.abs(b.re) <= 999) {
      let r = { re: 1, im: 0 }, base = b.re < 0 ? C.div({ re: 1, im: 0 }, a) : a;
      for (let i = 0; i < Math.abs(b.re); i++) r = C.mul(r, base);
      return r;
    }
    const r = Math.hypot(a.re, a.im), th = Math.atan2(a.im, a.re);
    const lr = Math.log(r), ang = th * b.re + lr * b.im, mag = Math.exp(lr * b.re - th * b.im);
    return { re: mag * Math.cos(ang), im: mag * Math.sin(ang) };
  },
  neg: a => ({ re: -a.re, im: -a.im }),
  fact: () => { throw new Error("المضروب غير متاح في الوضع المركب"); },
  doubleFact: () => { throw new Error("المضروب المزدوج غير متاح في الوضع المركب"); },
};

function cleanTrig(v) { return Math.abs(v)<1e-15?0:Math.abs(v-Math.round(v))<1e-15?Math.round(v):v; }
function trigRatio(a,b) { if (Math.abs(b)<1e-15) throw new Error("Trigonometric function undefined at this angle"); return cleanTrig(a/b); }
function sciFunctions(mode, complex) {
  const A = v => angleToRad(v, mode), Ai = v => radToAngle(v, mode);
  if (!complex) return {
    sin: v => cleanTrig(Math.sin(A(v))), cos: v => cleanTrig(Math.cos(A(v))),
    tan: v => trigRatio(Math.sin(A(v)), Math.cos(A(v))),
    cot: v => trigRatio(Math.cos(A(v)), Math.sin(A(v))),
    sec: v => trigRatio(1, Math.cos(A(v))), csc: v => trigRatio(1, Math.sin(A(v))),
    asin: v => Ai(Math.asin(v)), acos: v => Ai(Math.acos(v)), atan: v => Ai(Math.atan(v)),
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh,
    sqrt: v => { if (v < 0) throw new Error("جذر عدد سالب: استخدم الوضع المركب"); return Math.sqrt(v); },
    cbrt: Math.cbrt, log: v => { if (v <= 0) throw new Error("لوغاريتم عدد غير موجب"); return Math.log10(v); },
    log2: v => { if (v <= 0) throw new Error("لوغاريتم عدد غير موجب"); return Math.log2(v); },
    ln: v => { if (v <= 0) throw new Error("لوغاريتم عدد غير موجب"); return Math.log(v); },
    abs: Math.abs, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
    int: v => Math.trunc(v), frac: v => v - Math.trunc(v), sign: Math.sign,
    gamma: sciGamma,
  };
  const csqrt = a => {
    const r = Math.hypot(a.re, a.im);
    const re = Math.sqrt((r + a.re) / 2), im = Math.sqrt(Math.max(0, (r - a.re) / 2));
    return { re, im: a.im < 0 ? -im : im };
  };
  const cexp = a => ({ re: Math.exp(a.re) * Math.cos(a.im), im: Math.exp(a.re) * Math.sin(a.im) });
  const clog = a => ({ re: Math.log(Math.hypot(a.re, a.im)), im: Math.atan2(a.im, a.re) });
  return {
    sqrt: csqrt, exp: cexp, ln: clog,
    log: a => { const l = clog(a); return { re: l.re / Math.LN10, im: l.im / Math.LN10 }; },
    sin: a => { const x = angleToRad(a.re, mode), y = a.im;
      return { re: Math.sin(x) * Math.cosh(y), im: Math.cos(x) * Math.sinh(y) }; },
    cos: a => { const x = angleToRad(a.re, mode), y = a.im;
      return { re: Math.cos(x) * Math.cosh(y), im: -Math.sin(x) * Math.sinh(y) }; },
    tan: a => C.div(sciFunctions(mode, true).sin(a), sciFunctions(mode, true).cos(a)),
    abs: a => ({ re: Math.hypot(a.re, a.im), im: 0 }),
    arg: a => ({ re: radToAngle(Math.atan2(a.im, a.re), mode), im: 0 }),
    conj: a => ({ re: a.re, im: -a.im }),
    re: a => ({ re: a.re, im: 0 }), im: a => ({ re: a.im, im: 0 }),
  };
}
const SCI_MULTI = { // دوال متعددة الوسائط (حقيقي)
  ncr: sciNcr, npr: sciNpr, gcd: (a, b) => sciGcd(a, b),
  lcm: (a, b) => (!a || !b) ? 0 : Math.abs(a * b) / sciGcd(a, b),
  mod: (a, b) => { if (!b) throw new Error("القسمة على صفر غير معرّفة"); return ((a % b) + b) % b; },
  logb: (x, b) => { if (x <= 0 || b <= 0 || b === 1) throw new Error("أساس لوغاريتم غير صالح"); return Math.log(x) / Math.log(b); },
  root: (x, n = 2) => { // Native rich syntax root(value,index).
    if (!Number.isSafeInteger(n) || n===0 || (x<0 && n%2===0)) throw new Error("Root index/domain invalid");
    if (x < 0) return -Math.pow(-x, 1 / n);
    return Math.pow(x, 1 / n);
  },
  polr: (x, y) => Math.hypot(x, y),
  polt: (x, y, mode) => radToAngle(Math.atan2(y, x), mode),
  recx: (r, t, mode) => r * Math.cos(angleToRad(t, mode)),
  recy: (r, t, mode) => r * Math.sin(angleToRad(t, mode)),
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
};

function sciEvaluate(input, env = {}) {
  const text = String(input == null ? "" : input).trim()
    .replace(/[×·]/g,"*").replace(/÷/g,"/").replace(/−/g,"-")
    .replace(/[πΠ]/g,"pi").replace(/√\s*\(/g,"sqrt(");
  if (!text) throw new Error("اكتب تعبيرًا أولًا");
  if (text.length > 500) throw new Error("التعبير طويل جدًا");
  const complex = !!env.complex, mode = env.angleMode || (env.degrees ? "deg" : "rad");
  const ops = complex ? C : R, fns = sciFunctions(mode, complex);
  const vars = env.vars || {};
  const tokens = sciTokenize(text); let pos = 0;
  const peek = () => tokens[pos], next = () => tokens[pos++];
  const startsPrimary = t => t && (t.t === "num" || t.t === "id" || t.t === "(");
  function parseExpr() {
    let v = parseTerm();
    while (peek() && (peek().t === "+" || peek().t === "-")) {
      const op = next().t, r = parseTerm();
      v = op === "+" ? ops.add(v, r) : ops.sub(v, r);
    }
    return v;
  }
  function parseTerm() {
    let v = parseUnary();
    for (;;) {
      const t = peek();
      if (t && (t.t === "*" || t.t === "/" || t.t === "%")) {
        next(); const r = parseUnary();
        v = t.t === "*" ? ops.mul(v, r) : t.t === "/" ? ops.div(v, r) : ops.mod(v, r);
      } else if (startsPrimary(t)) v = ops.mul(v, parseUnary());
      else return v;
    }
  }
  function parseUnary() {
    const t = peek();
    if (t && t.t === "-") { next(); return ops.neg(parseUnary()); }
    if (t && t.t === "+") { next(); return parseUnary(); }
    return parsePower();
  }
  function parsePower() {
    let base = parsePrimary();
    if (peek() && peek().t === "!") {
      next();
      if (peek() && peek().t === "!") {
        next();
        if (peek() && peek().t === "!") throw new Error("المضروب المتعدد غير مدعوم؛ استخدم ! أو !! أو أقواسًا للمضروب المتداخل");
        base = ops.doubleFact(base);
      } else base = ops.fact(base);
    }
    if (peek() && peek().t === "^") { next(); return ops.pow(base, parseUnary()); }
    return base;
  }
  function parsePrimary() {
    const t = next();
    if (!t) throw new Error("تعبير ناقص");
    if (t.t === "num") return ops.lift(t.v);
    if (t.t === "(") {
      const v = parseExpr();
      if (!peek() || next().t !== ")") throw new Error("قوس غير مغلق");
      return v;
    }
    if (t.t === "id") {
      const name = t.v;
      if (name === "ans") {
        if (env.ans === undefined || env.ans === null) throw new Error("لا توجد نتيجة سابقة Ans بعد");
        return ops.lift(env.ans);
      }
      if (name === "i" && complex) return { re: 0, im: 1 };
      if (Object.prototype.hasOwnProperty.call(vars, name)) return ops.lift(vars[name]);
      const konst = SCI_CONSTANTS.find(c => c[1] === name);
      if (konst) return ops.lift(konst[2]);
      if (name === "tau") return ops.lift(Math.PI * 2);
      if (name === "ran") return ops.lift(Math.random());
      const isFn = Object.prototype.hasOwnProperty.call(fns, name) ||
        (!complex && Object.prototype.hasOwnProperty.call(SCI_MULTI, name));
      if (isFn) {
        if (!peek() || next().t !== "(") throw new Error(`الدالة ${name} تحتاج قوسين`);
        const args = [parseExpr()];
        while (peek() && peek().t === ",") { next(); args.push(parseExpr()); }
        if (!peek() || next().t !== ")") throw new Error("قوس غير مغلق");
        if (Object.prototype.hasOwnProperty.call(fns, name)) {
          if (args.length !== 1) throw new Error(`الدالة ${name} تأخذ وسيطًا واحدًا`);
          return fns[name](args[0]);
        }
        if (["polt", "recx", "recy"].includes(name)) return SCI_MULTI[name](args[0], args[1], mode);
        return SCI_MULTI[name](...args);
      }
      throw new Error(`اسم غير معروف: ${name}`);
    }
    throw new Error("تعبير غير صالح");
  }
  const result = parseExpr();
  if (pos !== tokens.length) throw new Error("تعبير غير صالح: رموز زائدة في النهاية");
  if (complex) {
    if (!Number.isFinite(result.re) || !Number.isFinite(result.im))
      throw new Error("الناتج غير معرّف أو لا نهائي");
  } else if (!Number.isFinite(result)) throw new Error("الناتج غير معرّف أو لا نهائي");
  return result;
}

/* ---------- تنسيق وعرض طبيعي ---------- */
function sciFormat(n) {
  if (typeof n === "object" && n) return sciFormatComplex(n);
  if (!Number.isFinite(n)) return "غير معرّف";
  const r = Number(Number(n).toPrecision(12));
  return String(Object.is(r, -0) ? 0 : r);
}
function sciFormatComplex(z) {
  const re = Math.abs(z.re) < 1e-12 ? 0 : z.re, im = Math.abs(z.im) < 1e-12 ? 0 : z.im;
  if (!im) return sciFormat(re);
  const imTxt = Math.abs(Math.abs(im) - 1) < 1e-12 ? "i" : `${sciFormat(Math.abs(im))}i`;
  if (!re) return (im < 0 ? "−" : "") + imTxt;
  return `${sciFormat(re)} ${im < 0 ? "−" : "+"} ${imTxt}`;
}
function sciPolar(z, mode = "deg") {
  return `${sciFormat(Math.hypot(z.re, z.im))} ∠ ${sciFormat(radToAngle(Math.atan2(z.im, z.re), mode))}${mode === "deg" ? "°" : mode === "grad" ? " gon" : " rad"}`;
}
function toFraction(value, maxDen = 10000) {
  if (!Number.isFinite(value)) throw new Error("قيمة غير صالحة للكسر");
  const sign = value < 0 ? -1 : 1; let x = Math.abs(value);
  let h1 = 1, h2 = 0, k1 = 0, k2 = 1, b = x;
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(b);
    const h = a * h1 + h2, k = a * k1 + k2;
    if (k > maxDen) break;
    h2 = h1; h1 = h; k2 = k1; k1 = k;
    if (Math.abs(x - h1 / k1) < 1e-10) break;
    const frac = b - a; if (frac < 1e-12) break; b = 1 / frac;
  }
  const num = sign * h1, den = k1 || 1;
  const whole = Math.trunc(num / den), rem = Math.abs(num) % den;
  return { num, den, whole, rem,
    text: den === 1 ? String(num) : `${num}/${den}`,
    mixed: den === 1 || !whole ? (den === 1 ? String(num) : `${num}/${den}`)
      : `${whole} ${rem}/${den}` };
}
function sciEscape(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
/* عرض طبيعي: كسور متراكبة وجذور وأسس مرتفعة، من نص التعبير مباشرة */
function naturalHtml(expr) {
  let s = sciEscape(String(expr || ""));
  s = s.replace(/\bpi\b/g, "π").replace(/\*/g, "×").replace(/-/g, "−");
  // كسر (a)/(b) أو a/(b)
  s = s.replace(/\(([^()]*)\)\/\(([^()]*)\)/g,
    '<span class="frac"><span class="frac-top">$1</span><span class="frac-bot">$2</span></span>');
  s = s.replace(/sqrt\(([^()]*)\)/g, '<span class="rad">√<span class="rad-in">$1</span></span>');
  s = s.replace(/\^\(([^()]*)\)/g, "<sup>$1</sup>");
  s = s.replace(/\^(-?\d+(?:\.\d+)?)/g, "<sup>$1</sup>");
  s = s.split(/(<[^>]+>)/g).map(part =>
    part.startsWith("<") ? part : part.replace(/\//g, "÷")).join("");
  return s || '<span class="calc-placeholder">اكتب تعبيرًا…</span>';
}

/* ---------- إحصاء وانحدار ---------- */
function parseDataList(text) {
  const rows = String(text || "").split(/[\n;]+/).map(r => r.trim()).filter(Boolean);
  const pairs = [], values = [];
  for (const row of rows) {
    const parts = row.split(/[,\t ]+/).filter(Boolean).map(Number);
    if (parts.some(v => !Number.isFinite(v))) throw new Error(`بيانات غير صالحة: ${row}`);
    if (parts.length >= 2) { pairs.push([parts[0], parts[1]]); values.push(parts[0]); }
    else if (parts.length === 1) values.push(parts[0]);
  }
  if (!values.length) throw new Error("اكتب بيانات أولًا، رقمًا في كل سطر");
  return { values, pairs };
}
function statsCalc(values) {
  const xs = [...values].sort((a, b) => a - b), n = xs.length;
  const sum = xs.reduce((a, b) => a + b, 0), mean = sum / n;
  const sumsq = xs.reduce((a, b) => a + b * b, 0);
  const varP = sumsq / n - mean * mean;
  const varS = n > 1 ? (sumsq - n * mean * mean) / (n - 1) : 0;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  const q = p => { const idx = (n - 1) * p, lo = Math.floor(idx);
    return xs[lo] + (xs[Math.min(n - 1, lo + 1)] - xs[lo]) * (idx - lo); };
  const counts = new Map(); xs.forEach(x => counts.set(x, (counts.get(x) || 0) + 1));
  const maxC = Math.max(...counts.values());
  return { n, sum, sumsq, mean, median, mode: maxC > 1 ?
      [...counts.entries()].filter(([, c]) => c === maxC).map(([v]) => v) : [],
    min: xs[0], max: xs[n - 1], range: xs[n - 1] - xs[0],
    varPop: varP, sdPop: Math.sqrt(Math.max(0, varP)),
    varSample: varS, sdSample: Math.sqrt(Math.max(0, varS)), q1: q(0.25), q3: q(0.75) };
}
function regressionCalc(pairs) {
  if (!pairs || pairs.length < 2) throw new Error("الانحدار يحتاج زوجين على الأقل (x,y)");
  const n = pairs.length;
  const sx = pairs.reduce((a, p) => a + p[0], 0), sy = pairs.reduce((a, p) => a + p[1], 0);
  const sxx = pairs.reduce((a, p) => a + p[0] * p[0], 0);
  const syy = pairs.reduce((a, p) => a + p[1] * p[1], 0);
  const sxy = pairs.reduce((a, p) => a + p[0] * p[1], 0);
  const den = n * sxx - sx * sx;
  if (!den) throw new Error("لا يمكن حساب الانحدار: قيم x ثابتة");
  const b = (n * sxy - sx * sy) / den, a = (sy - b * sx) / n;
  const rDen = Math.sqrt(den * (n * syy - sy * sy));
  return { a, b, r: rDen ? (n * sxy - sx * sy) / rDen : 0,
    predict: x => a + b * x };
}
function normalCdf(z) { // تقريب erf
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t *
    Math.exp(-z * z / 2);
  return 0.5 * (1 + (z < 0 ? -y : y));
}

/* ---------- معادلات ---------- */
function solveLinearSystem(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row.map(Number), Number(b[i])]);
  if (M.some(r => r.length !== n + 1 || r.some(v => !Number.isFinite(v))))
    throw new Error("معاملات غير صالحة");
  for (let col = 0, row = 0; col < n && row < n; col++, row++) {
    let piv = row;
    for (let i = row; i < n; i++) if (Math.abs(M[i][col]) > Math.abs(M[piv][col])) piv = i;
    if (Math.abs(M[piv][col]) < 1e-12) throw new Error("النظام بلا حل وحيد (محدد صفر)");
    [M[row], M[piv]] = [M[piv], M[row]];
    const d = M[row][col];
    for (let j = col; j <= n; j++) M[row][j] /= d;
    for (let i = 0; i < n; i++) {
      if (i === row) continue;
      const f = M[i][col];
      for (let j = col; j <= n; j++) M[i][j] -= f * M[row][j];
    }
  }
  return M.map(r => r[n]);
}
function solveQuadratic(a, b, c) {
  a = Number(a); b = Number(b); c = Number(c);
  if (![a, b, c].every(Number.isFinite)) throw new Error("معاملات غير صالحة");
  if (!a) { if (!b) throw new Error("ليست معادلة"); return [{ re: -c / b, im: 0 }]; }
  const disc = b * b - 4 * a * c;
  if (disc >= 0) {
    const s = Math.sqrt(disc);
    return [{ re: (-b + s) / (2 * a), im: 0 }, { re: (-b - s) / (2 * a), im: 0 }];
  }
  const s = Math.sqrt(-disc);
  return [{ re: -b / (2 * a), im: s / (2 * a) }, { re: -b / (2 * a), im: -s / (2 * a) }];
}
function solveCubic(a, b, c, d) {
  a = Number(a); b = Number(b); c = Number(c); d = Number(d);
  if (![a, b, c, d].every(Number.isFinite) || !a) throw new Error("معاملات غير صالحة");
  const A = b / a, B = c / a, Cc = d / a;
  const p = B - A * A / 3, q = 2 * A ** 3 / 27 - A * B / 3 + Cc;
  const disc = (q / 2) ** 2 + (p / 3) ** 3, shift = -A / 3;
  const cbrt = v => Math.sign(v) * Math.pow(Math.abs(v), 1 / 3);
  if (disc > 0) {
    const s = Math.sqrt(disc);
    const u = cbrt(-q / 2 + s), v = cbrt(-q / 2 - s);
    const real = u + v + shift;
    const re = -(u + v) / 2 + shift, im = Math.abs((u - v) * Math.sqrt(3) / 2);
    return [{ re: real, im: 0 }, { re, im }, { re, im: -im }];
  }
  const m = 2 * Math.sqrt(-p / 3);
  const arg = Math.max(-1, Math.min(1, (3 * q) / (p * m) || 0));
  const theta = Math.acos(arg) / 3;
  return [0, 1, 2].map(k => ({
    re: m * Math.cos(theta - 2 * Math.PI * k / 3) + shift, im: 0 }));
}
function solveNumeric(expr, guess, env = {}) {
  let x = sciNum(guess, 0);
  const f = v => sciEvaluate(expr, { ...env, vars: { ...(env.vars || {}), x: v } });
  for (let i = 0; i < 60; i++) {
    const y = f(x), h = 1e-6 * Math.max(1, Math.abs(x));
    const dy = (f(x + h) - f(x - h)) / (2 * h);
    if (!Number.isFinite(y) || !dy) break;
    const step = y / dy; x -= step;
    if (Math.abs(step) < 1e-10) return x;
  }
  if (Math.abs(f(x)) > 1e-6) throw new Error("لم يتقارب الحل العددي، جرّب قيمة ابتدائية أخرى");
  return x;
}
function numericDerivative(expr, x, env = {}) {
  const f = v => sciEvaluate(expr, { ...env, vars: { ...(env.vars || {}), x: v } });
  const h = 1e-5 * Math.max(1, Math.abs(x));
  return (f(x + h) - f(x - h)) / (2 * h);
}
function numericIntegral(expr, a, b, env = {}, steps = 400) {
  const f = v => sciEvaluate(expr, { ...env, vars: { ...(env.vars || {}), x: v } });
  const n = Math.max(10, Math.min(2000, Math.round(steps / 2) * 2));
  const h = (b - a) / n; let sum = f(a) + f(b);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * f(a + i * h);
  return sum * h / 3;
}
function numericSum(expr, from, to, env = {}) {
  let sum = 0;
  for (let x = Math.round(from); x <= Math.round(to); x++) {
    if (x - from > 10000) throw new Error("مدى المجموع كبير جدًا");
    sum += sciEvaluate(expr, { ...env, vars: { ...(env.vars || {}), x } });
  }
  return sum;
}

/* ---------- مصفوفات ومتجهات ---------- */
function parseMatrix(text) {
  const rows = String(text || "").split(/[\n;]+/).map(r => r.trim()).filter(Boolean)
    .map(r => r.split(/[,\t ]+/).filter(Boolean).map(Number));
  if (!rows.length || rows.some(r => !r.length || r.some(v => !Number.isFinite(v))))
    throw new Error("مصفوفة غير صالحة: صف في كل سطر وأرقام مفصولة بمسافة");
  const w = rows[0].length;
  if (rows.some(r => r.length !== w)) throw new Error("صفوف المصفوفة غير متساوية الطول");
  if (rows.length > 8 || w > 8) throw new Error("الحد الأقصى 8×8 في هذه الواجهة");
  return rows;
}
function matAdd(A, B, sign = 1) {
  if (A.length !== B.length || A[0].length !== B[0].length)
    throw new Error("أبعاد المصفوفتين غير متطابقة");
  return A.map((row, i) => row.map((v, j) => v + sign * B[i][j]));
}
function matMul(A, B) {
  if (A[0].length !== B.length) throw new Error("أبعاد غير متوافقة للضرب");
  return A.map(row => B[0].map((_, j) =>
    row.reduce((s, v, k) => s + v * B[k][j], 0)));
}
function matTranspose(A) { return A[0].map((_, j) => A.map(r => r[j])); }
function matRank(A) {
  const rows = A.length, cols = A[0].length;
  const scale = Math.max(...A.flat().map(Math.abs));
  if (scale === 0) return 0;
  const M = A.map(r => r.map(v => v / scale));
  const tolerance = Number.EPSILON * Math.max(rows, cols) * 8;
  let rank = 0;
  for (let col = 0; col < cols && rank < rows; col++) {
    let piv = rank;
    for (let i = rank + 1; i < rows; i++) if (Math.abs(M[i][col]) > Math.abs(M[piv][col])) piv = i;
    if (Math.abs(M[piv][col]) <= tolerance) continue;
    [M[rank], M[piv]] = [M[piv], M[rank]];
    for (let i = rank + 1; i < rows; i++) {
      const f = M[i][col] / M[rank][col];
      for (let j = col; j < cols; j++) M[i][j] -= f * M[rank][j];
    }
    rank++;
  }
  return rank;
}
function matDet(A) {
  const n = A.length;
  if (n !== A[0].length) throw new Error("المحدد لمصفوفة مربعة فقط");
  const M = A.map(r => [...r]); let det = 1;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let i = col; i < n; i++) if (Math.abs(M[i][col]) > Math.abs(M[piv][col])) piv = i;
    if (Math.abs(M[piv][col]) < 1e-12) return 0;
    if (piv !== col) { [M[col], M[piv]] = [M[piv], M[col]]; det = -det; }
    det *= M[col][col];
    for (let i = col + 1; i < n; i++) {
      const f = M[i][col] / M[col][col];
      for (let j = col; j < n; j++) M[i][j] -= f * M[col][j];
    }
  }
  return det;
}
function matInverse(A) {
  const n = A.length;
  if (n !== A[0].length) throw new Error("المعكوس لمصفوفة مربعة فقط");
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
  for (let col = 0, row = 0; col < n; col++, row++) {
    let piv = row;
    for (let i = row; i < n; i++) if (Math.abs(M[i][col]) > Math.abs(M[piv][col])) piv = i;
    if (Math.abs(M[piv][col]) < 1e-12) throw new Error("مصفوفة منفردة بلا معكوس");
    [M[row], M[piv]] = [M[piv], M[row]];
    const d = M[row][col];
    for (let j = 0; j < 2 * n; j++) M[row][j] /= d;
    for (let i = 0; i < n; i++) {
      if (i === row) continue;
      const f = M[i][col];
      for (let j = 0; j < 2 * n; j++) M[i][j] -= f * M[row][j];
    }
  }
  return M.map(r => r.slice(n));
}
function formatMatrix(A) {
  return A.map(row => row.map(v => sciFormat(v)).join("  ")).join("\n");
}
function vecOps(a, b) {
  const pad = v => [sciNum(v[0], 0), sciNum(v[1], 0), sciNum(v[2], 0)];
  const A = pad(a), B = pad(b);
  const dot = A.reduce((s, v, i) => s + v * B[i], 0);
  const cross = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]];
  const normA = Math.hypot(...A), normB = Math.hypot(...B);
  return { dot, cross, normA, normB,
    angleDeg: normA && normB ?
      Math.acos(Math.max(-1, Math.min(1, dot / (normA * normB)))) * 180 / Math.PI : NaN,
    add: A.map((v, i) => v + B[i]), sub: A.map((v, i) => v - B[i]) };
}

/* ---------- أنظمة عددية وجدول ---------- */
function baseConvert(text, fromBase, toBase) {
  const s = String(text || "").trim().toUpperCase().replace(/^0[XBO]/, "");
  if (!s || !/^-?[0-9A-F]+$/.test(s)) throw new Error("قيمة غير صالحة للنظام العددي");
  const neg = s.startsWith("-");
  const digits = neg ? s.slice(1) : s;
  let value = 0;
  for (const ch of digits) {
    const d = parseInt(ch, 16);
    if (d >= fromBase) throw new Error(`الرقم ${ch} لا ينتمي لأساس ${fromBase}`);
    value = value * fromBase + d;
    if (!Number.isSafeInteger(value)) throw new Error("القيمة أكبر من حد الدقة الآمن");
  }
  return { value: neg ? -value : value,
    text: (neg ? "-" : "") + value.toString(toBase).toUpperCase() };
}
function bitwiseOp(a, b, op) {
  a = Math.trunc(a); b = Math.trunc(b);
  if (op === "and") return a & b;
  if (op === "or") return a | b;
  if (op === "xor") return a ^ b;
  if (op === "not") return ~a;
  throw new Error(`عملية منطقية غير معروفة: ${op}`);
}
function functionTable(expr, start, end, step, env = {}) {
  start = Number(start); end = Number(end); step = Number(step);
  if (![start, end, step].every(Number.isFinite) || !step || (end - start) / step > 200 || (end - start) / step < 0)
    throw new Error("مدى جدول غير صالح (الحد 200 صف)");
  const rows = [];
  for (let x = start, i = 0; step > 0 ? x <= end + 1e-12 : x >= end - 1e-12; x += step, i++) {
    if (i > 200) break;
    let y;
    try { y = sciEvaluate(expr, { ...env, vars: { ...(env.vars || {}), x } }); }
    catch { y = NaN; }
    rows.push({ x: Number(x.toPrecision(12)), y });
  }
  return rows;
}

const SciCalc = { SCI_CONSTANTS, SCI_CONVERSIONS, sciEvaluate, sciFormat, sciFormatComplex,
  sciPolar, toFraction, naturalHtml, parseDataList, statsCalc, regressionCalc, normalCdf,
  solveLinearSystem, solveQuadratic, solveCubic, solveNumeric, numericDerivative,
  numericIntegral, numericSum, parseMatrix, matAdd, matMul, matTranspose, matDet, matRank,
  matInverse, formatMatrix, vecOps, baseConvert, bitwiseOp, functionTable,
  sciFactorial, sciGamma, sciNcr, sciNpr, angleToRad, radToAngle };
export default SciCalc;
