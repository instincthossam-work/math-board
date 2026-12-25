"use strict";
/* Deliberately narrow, worker-isolated access to Nerdamer 2.1.0 (Apache-2.0).
 * No scripting, assignments, variables other than x/y, or arbitrary function calls. */
(function () {
  const names = new Set(["pi", "e", "x", "y", "sqrt", "abs", "sin", "cos",
    "tan", "ln", "log", "exp"]);
  const operations = new Set(["simplify", "expand", "factor", "derivative"]);
  function validateExactExpression(raw) {
    if (typeof raw !== "string") throw new Error("أدخل تعبيرًا رياضيًا.");
    const expr = raw.trim().replace(/[πΠ]/g, "pi").replace(/×/g, "*")
      .replace(/÷/g, "/").replace(/−/g, "-").replace(/√\s*\(/g, "sqrt(");
    // Do not send factorial notation to a symbolic engine with different parsing semantics.
    if (expr.includes("!")) throw new Error("المضروب ! والمضروب المزدوج !! متاحان في وضع الحساب، وليس التبسيط الدقيق.");
    if (!expr || expr.length > 120) throw new Error("أدخل تعبيرًا من 1 إلى 120 حرفًا.");
    let pos = 0, depth = 0;
    while (pos < expr.length) {
      const rest = expr.slice(pos);
      const token = /^(?:\s+|(?:\d+(?:\.\d*)?|\.\d+)|[a-zA-Z]+|[+*/^()\-])/.exec(rest)?.[0];
      if (!token) throw new Error("تعبير غير مدعوم. استخدم العمليات الحسابية والرموز الرياضية فقط.");
      if (/^[a-zA-Z]/.test(token) && !names.has(token.toLowerCase()))
        throw new Error(`الاسم ${token} غير مدعوم في التبسيط الدقيق.`);
      if (/^[.\d]/.test(token) && token.replace(".", "").length > 15)
        throw new Error("استخدم أعدادًا لا تزيد على 15 رقمًا.");
      if (token === "(" && ++depth > 12) throw new Error("تداخل الأقواس أكبر من الحد المسموح.");
      if (token === ")" && --depth < 0) throw new Error("أقواس غير متوازنة.");
      pos += token.length;
    }
    if (depth !== 0) throw new Error("أقواس غير متوازنة.");
    // This mode is intended for classroom algebra, not unbounded computation.
    // Larger expressions are additionally bounded by the UI's worker timeout.
    return expr.toLowerCase();
  }
  function exactCompute(engine, raw, operation = "simplify") {
    if (typeof engine !== "function") throw new Error("تعذر تحميل محرك التبسيط الدقيق.");
    if (!operations.has(operation)) throw new Error("عملية غير مدعومة.");
    const original = validateExactExpression(raw);
    const expression = operation === "derivative" ? `diff((${original}),x)`
      : `${operation}((${original}))`;
    const result = engine(expression);
    const text = result.text();
    const latex = result.latex();
    if (!text || text.length > 2000 || latex.length > 4000)
      throw new Error("الناتج أكبر من المساحة المتاحة.");
    // Keep exactness, rendering readable usual mathematical symbols in the fallback.
    const display = text.replace(/(\d+)\^\(1\/2\)/g, "√$1")
      .replace(/\bpi\b/g, "π").replace(/\*/g, "·");
    return { text, latex, display };
  }
  if (typeof module !== "undefined" && module.exports)
    module.exports = { validateExactExpression, exactCompute };
  else if (typeof importScripts === "function") {
    let engine;
    try {
      importScripts("vendor/nerdamer/nerdamer-2.1.0.js");
      engine = self.nerdamer;
    } catch {}
    self.addEventListener("message", ({ data }) => {
      if (!data || !Number.isInteger(data.id)) return;
      try {
        const result = exactCompute(engine, data.expression, data.operation);
        self.postMessage({ id: data.id, result });
      } catch (err) { self.postMessage({ id: data.id, error: err.message }); }
    });
  }
})();
