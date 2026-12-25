"use strict";
/* سبورة الرياضيات — تطبيق أصلي. KaTeX (MIT) للمعادلات وpdf.js (Apache-2.0) لاستيراد PDF عبر CDN. */
const STORAGE_KEY = "math-board-v1";
const GRID = 40; // بكسل لكل وحدة قياس
const PALETTE = ["#172554", "#1d4ed8", "#dc2626", "#16a34a", "#9333ea", "#ea580c", "#0891b2", "#111827"];

function clampWidth(value) { const n = Number(value); return Math.max(1, Math.min(30, Number.isFinite(n) ? n : 4)); }
function createPage() { return { image: null, undo: [], redo: [] }; }
function serializeState(pages, current) { return JSON.stringify({ pages: pages.map(p => p.image), current }); }
function parseState(raw) {
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data.pages) || !data.pages.length) return null;
    const pages = data.pages.map(image => ({ image: typeof image === "string" ? image : null, undo: [], redo: [] }));
    return { pages, current: Math.max(0, Math.min(pages.length - 1, data.current || 0)) };
  } catch { return null; }
}
function serializeProject(pages, current) {
  return JSON.stringify({ app: "math-board", version: 2, exportedAt: new Date().toISOString(),
    pages: pages.map(p => p.image), current }, null, 2);
}
function parseProject(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error("الملف ليس JSON صالحًا"); }
  if (!data || data.app !== "math-board" || !Array.isArray(data.pages) || !data.pages.length)
    throw new Error("هذا ليس ملف مشروع سبورة رياضيات صالحًا");
  if (data.pages.length > 200) throw new Error("عدد الصفحات أكبر من الحد المسموح (200)");
  const pages = data.pages.map(image => {
    if (image !== null && (typeof image !== "string" || !image.startsWith("data:image/")))
      throw new Error("صفحة تالفة داخل ملف المشروع");
    return { image, undo: [], redo: [] };
  });
  return { pages, current: Math.max(0, Math.min(pages.length - 1, Number(data.current) || 0)) };
}

/* ---------- هندسة القياس ---------- */
function distance(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }
function angleDegrees(a, vertex, c) {
  const v1 = { x: a.x - vertex.x, y: a.y - vertex.y };
  const v2 = { x: c.x - vertex.x, y: c.y - vertex.y };
  const m1 = Math.hypot(v1.x, v1.y), m2 = Math.hypot(v2.x, v2.y);
  if (!m1 || !m2) return 0;
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (m1 * m2)));
  return Math.acos(cos) * 180 / Math.PI;
}
function formatNumber(n) {
  if (!Number.isFinite(n)) return "غير معرّف";
  const r = Number(n.toPrecision(10));
  return String(Object.is(r, -0) ? 0 : r);
}
function formatTimer(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(2, "0"), ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/* ---------- محلل تعبيرات آمن (بدون eval) ---------- */
const FUNCTIONS = {
  sin: (v, d) => Math.sin(d ? v * Math.PI / 180 : v),
  cos: (v, d) => Math.cos(d ? v * Math.PI / 180 : v),
  tan: (v, d) => Math.tan(d ? v * Math.PI / 180 : v),
  asin: (v, d) => d ? Math.asin(v) * 180 / Math.PI : Math.asin(v),
  acos: (v, d) => d ? Math.acos(v) * 180 / Math.PI : Math.acos(v),
  atan: (v, d) => d ? Math.atan(v) * 180 / Math.PI : Math.atan(v),
  sqrt: v => Math.sqrt(v), cbrt: v => Math.cbrt(v),
  log: v => Math.log10(v), ln: v => Math.log(v),
  abs: v => Math.abs(v), exp: v => Math.exp(v),
  floor: v => Math.floor(v), ceil: v => Math.ceil(v), round: v => Math.round(v),
};
const CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

function tokenize(input) {
  const tokens = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let j = i, dots = 0;
      while (j < input.length && /[0-9.]/.test(input[j])) { if (input[j] === ".") dots++; j++; }
      const text = input.slice(i, j);
      if (dots > 1 || text === ".") throw new Error(`عدد غير صالح: ${text}`);
      tokens.push({ type: "num", value: Number(text) }); i = j; continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < input.length && /[a-zA-Z0-9]/.test(input[j])) j++;
      tokens.push({ type: "id", value: input.slice(i, j).toLowerCase() }); i = j; continue;
    }
    if ("+-*/^%()!".includes(ch)) { tokens.push({ type: ch }); i++; continue; }
    throw new Error(`رمز غير مدعوم: ${ch}`);
  }
  return tokens;
}

function evaluateExpression(input, env = {}) {
  const text = String(input == null ? "" : input).trim();
  if (!text) throw new Error("اكتب تعبيرًا أولًا");
  if (text.length > 500) throw new Error("التعبير طويل جدًا");
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  const startsPrimary = t => t && (t.type === "num" || t.type === "id" || t.type === "(");

  function parseExpr() {
    let v = parseTerm();
    while (peek() && (peek().type === "+" || peek().type === "-")) {
      const op = next().type, r = parseTerm();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  function parseTerm() {
    let v = parseUnary();
    for (;;) {
      const t = peek();
      if (t && (t.type === "*" || t.type === "/" || t.type === "%")) {
        next(); const r = parseUnary();
        if ((t.type === "/" || t.type === "%") && r === 0) throw new Error("القسمة على صفر غير معرّفة");
        v = t.type === "*" ? v * r : t.type === "/" ? v / r : v % r;
      } else if (startsPrimary(t)) { v = v * parseUnary(); } // ضرب ضمني: 2x ، 3(x+1)
      else return v;
    }
  }
  function parseUnary() {
    const t = peek();
    if (t && t.type === "-") { next(); return -parseUnary(); }
    if (t && t.type === "+") { next(); return parseUnary(); }
    return parsePower();
  }
  function factorial(n) {
    if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error("المضروب لعدد صحيح بين 0 و170");
    let r = 1; for (let i = 2; i <= n; i++) r *= i; return r;
  }
  function parsePower() {
    let base = parsePrimary();
    while (peek() && peek().type === "!") { next(); base = factorial(base); }
    if (peek() && peek().type === "^") { next(); return Math.pow(base, parseUnary()); }
    return base;
  }
  function parsePrimary() {
    const t = next();
    if (!t) throw new Error("تعبير ناقص");
    if (t.type === "num") return t.value;
    if (t.type === "(") {
      const v = parseExpr();
      if (!peek() || next().type !== ")") throw new Error("قوس غير مغلق");
      return v;
    }
    if (t.type === "id") {
      if (t.value === "ans") {
        if (typeof env.ans !== "number") throw new Error("لا توجد نتيجة سابقة Ans بعد");
        return env.ans;
      }
      if (t.value === "x") {
        if (typeof env.x !== "number") throw new Error("المتغير x يُستخدم في رسم الدوال فقط");
        return env.x;
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, t.value)) return CONSTANTS[t.value];
      if (Object.prototype.hasOwnProperty.call(FUNCTIONS, t.value)) {
        if (!peek() || next().type !== "(") throw new Error(`الدالة ${t.value} تحتاج قوسين`);
        const arg = parseExpr();
        if (!peek() || next().type !== ")") throw new Error("قوس غير مغلق");
        return FUNCTIONS[t.value](arg, !!env.degrees);
      }
      throw new Error(`اسم غير معروف: ${t.value}`);
    }
    throw new Error("تعبير غير صالح");
  }
  const result = parseExpr();
  if (pos !== tokens.length) throw new Error("تعبير غير صالح: رموز زائدة في النهاية");
  return result;
}

function sampleFunction(expr, xmin, xmax, count = 400, degrees = false) {
  if (!(xmax > xmin)) throw new Error("مجال الرسم غير صالح: النهاية يجب أن تكون أكبر من البداية");
  evaluateExpression(expr, { x: xmin, degrees }); // تحقق مبكر من الصيغة
  const points = [];
  for (let i = 0; i <= count; i++) {
    const x = xmin + (xmax - xmin) * i / count;
    let y = null;
    try { const v = evaluateExpression(expr, { x, degrees }); if (Number.isFinite(v)) y = v; } catch { y = null; }
    points.push({ x, y });
  }
  return points;
}

/* تحويل احتياطي بسيط من LaTeX لنص عند تعذر رسم KaTeX على الصفحة */
function latexToText(latex) {
  return String(latex || "")
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\sqrt\{([^{}]*)\}/g, "√($1)")
    .replace(/\\(pi|theta|alpha|beta|gamma|lambda|infty|pm|times|div|leq|geq|neq|approx)/g,
      (m, name) => ({ pi: "π", theta: "θ", alpha: "α", beta: "β", gamma: "γ", lambda: "λ",
        infty: "∞", pm: "±", times: "×", div: "÷", leq: "≤", geq: "≥", neq: "≠", approx: "≈" }[name]))
    .replace(/\\[a-zA-Z]+/g, "").replace(/[{}]/g, "").trim();
}

if (typeof module !== "undefined") {
  module.exports = { PALETTE, GRID, clampWidth, createPage, serializeState, parseState,
    serializeProject, parseProject, distance, angleDegrees, formatNumber, formatTimer,
    evaluateExpression, sampleFunction, latexToText };
}

if (typeof document !== "undefined") {
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");
  const $ = id => document.getElementById(id);
  let tool = "pen", color = PALETTE[0], width = 4, drawing = false, start = null, snapshot = null;
  let pages = [createPage()], current = 0;
  let protractorPoints = []; let lassoPoints = [], lassoSnapshot = null;
  const hwSession = window.Handwriting ? new window.Handwriting.HandwritingSession() : null;
  let hwStroke = null, hwBaseSnapshot = null, hwTimer = null, hwBeautifyTimer = null, hwEpoch = 0;
  function hwFinishSession() {
    hwEpoch++;
    clearTimeout(hwTimer); clearTimeout(hwBeautifyTimer);
    hwStroke = null; hwBaseSnapshot = null;
    if (hwSession) hwSession.clear();
    $("hwQuick").hidden = true;
    $("hwText").value = ""; $("hwPredictions").replaceChildren();
    $("hwStatus").textContent = "اكتب بأداة تحسين الخط لبدء جلسة جديدة.";
  }

  function status(msg) { $("status").textContent = msg || ""; }
  const BF0 = window.BoardFeatures;
  let boardTypeId = "grid";
  try { boardTypeId = localStorage.getItem("math-board-type-v1") || "grid"; } catch { /* اختياري */ }
  function boardStyle() { return BF0 ? BF0.boardType(boardTypeId)
    : { bg: "#fff", ink: "#172554", line: "#e0e7ff", pattern: "grid" }; }
  function drawBoardPattern() {
    const t = boardStyle();
    ctx.save(); ctx.strokeStyle = t.line; ctx.fillStyle = t.line; ctx.lineWidth = 1.5;
    const gridOn = t.pattern === "grid" || t.pattern === "axes" ||
      ($("grid") && $("grid").checked && t.pattern === "none");
    if (gridOn) {
      for (let x = 0; x <= canvas.width; x += GRID) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
      for (let y = 0; y <= canvas.height; y += GRID) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
    }
    if (t.pattern === "lined")
      for (let y = GRID; y < canvas.height; y += GRID) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
    if (t.pattern === "dots")
      for (let x = GRID; x < canvas.width; x += GRID)
        for (let y = GRID; y < canvas.height; y += GRID) {
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
    if (t.pattern === "music") {
      ctx.lineWidth = 2;
      for (let staff = GRID * 2; staff < canvas.height - GRID; staff += GRID * 4)
        for (let i = 0; i < 5; i++) { const y = staff + i * 14;
          ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(canvas.width - 40, y); ctx.stroke(); }
    }
    if (t.pattern === "axes") {
      ctx.strokeStyle = "#475569"; ctx.lineWidth = 3;
      const cx = canvas.width / 2, cy = canvas.height / 2;
      ctx.beginPath(); ctx.moveTo(30, cy); ctx.lineTo(canvas.width - 30, cy);
      ctx.moveTo(cx, 30); ctx.lineTo(cx, canvas.height - 30); ctx.stroke();
      ctx.fillStyle = "#475569"; ctx.font = "bold 28px system-ui";
      ctx.fillText("x", canvas.width - 58, cy - 14); ctx.fillText("y", cx + 16, 62);
    }
    ctx.restore();
  }
  function drawGrid() { drawBoardPattern(); }
  function blank() { ctx.fillStyle = boardStyle().bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height); drawBoardPattern(); }
  function renderPage() {
    hwFinishSession();
    blank();
    const image = pages[current].image;
    if (!image) { renderTabs(); return; }
    const img = new Image();
    img.onload = () => { blank(); ctx.drawImage(img, 0, 0); renderTabs(); };
    img.src = image;
  }
  function save() {
    pages[current].image = canvas.toDataURL("image/png");
    try { localStorage.setItem(STORAGE_KEY, serializeState(pages, current)); $("saveState").textContent = "محفوظ محليًا ✓"; }
    catch { $("saveState").textContent = "تعذر الحفظ المحلي (المساحة ممتلئة) — صدّر ملف مشروع"; }
  }
  function pushHistory(preserveInk = false) {
    if (!preserveInk && hwBaseSnapshot) hwFinishSession();
    const page = pages[current];
    page.undo.push(canvas.toDataURL("image/png"));
    if (page.undo.length > 40) page.undo.shift();
    page.redo = [];
  }
  function restore(dataUrl) {
    const img = new Image();
    img.onload = () => { blank(); ctx.drawImage(img, 0, 0); save(); };
    img.src = dataUrl;
  }
  function withSnapshot(dataUrl, draw) {
    const img = new Image();
    img.onload = () => { blank(); ctx.drawImage(img, 0, 0); draw(); };
    img.src = dataUrl;
  }
  function undo() { const p = pages[current]; if (!p.undo.length) return; hwFinishSession(); p.redo.push(canvas.toDataURL()); restore(p.undo.pop()); }
  function redo() { const p = pages[current]; if (!p.redo.length) return; hwFinishSession(); p.undo.push(canvas.toDataURL()); restore(p.redo.pop()); }
  function pos(event) {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) * canvas.width / r.width, y: (event.clientY - r.top) * canvas.height / r.height };
  }
  function style() { ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round"; }
  function label(text, x, y) {
    ctx.save();
    ctx.font = "bold 30px system-ui"; ctx.textAlign = "center";
    const w = ctx.measureText(text).width + 22;
    ctx.fillStyle = "rgba(255,255,255,.92)"; ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - 24, w, 44, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.fillText(text, x, y + 10);
    ctx.restore();
  }
  function dot(p) { ctx.save(); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
  function shape(a, b) {
    style(); ctx.beginPath();
    if (tool === "line") { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    if (tool === "rect") ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    if (tool === "circle") ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    if (tool === "triangle") { ctx.moveTo((a.x + b.x) / 2, a.y); ctx.lineTo(a.x, b.y); ctx.lineTo(b.x, b.y); ctx.closePath(); }
    if (tool === "diamond") { ctx.moveTo((a.x + b.x) / 2, a.y); ctx.lineTo(b.x, (a.y + b.y) / 2);
      ctx.lineTo((a.x + b.x) / 2, b.y); ctx.lineTo(a.x, (a.y + b.y) / 2); ctx.closePath(); }
    if (tool === "frame") { ctx.roundRect(Math.min(a.x,b.x), Math.min(a.y,b.y),
      Math.abs(b.x-a.x), Math.abs(b.y-a.y), 18); }
    if (tool === "setsquare") { ctx.moveTo(a.x, a.y); ctx.lineTo(a.x, b.y); ctx.lineTo(b.x, b.y);
      ctx.closePath(); }
    if (tool === "arrow") { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.beginPath(); ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - 34 * Math.cos(ang - 0.42), b.y - 34 * Math.sin(ang - 0.42));
      ctx.lineTo(b.x - 34 * Math.cos(ang + 0.42), b.y - 34 * Math.sin(ang + 0.42));
      ctx.closePath(); ctx.fill(); return; }
    if ($("fill").checked && tool !== "line" && tool !== "frame") ctx.fill(); else ctx.stroke();
    if (tool === "frame") label("إطار", (a.x + b.x) / 2, Math.min(a.y, b.y) - 8);
  }
  function drawRuler(a, b) {
    style(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    const d = distance(a, b), ang = Math.atan2(b.y - a.y, b.x - a.x);
    for (let t = 0; t <= d; t += GRID) { // علامة كل وحدة
      const x = a.x + Math.cos(ang) * t, y = a.y + Math.sin(ang) * t;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x - Math.sin(ang) * 16, y + Math.cos(ang) * 16); ctx.stroke();
    }
    dot(a); dot(b);
    label(`${formatNumber(d / GRID)} وحدة`, (a.x + b.x) / 2, (a.y + b.y) / 2 - 34);
  }
  function drawCompass(center, edge) {
    const r = distance(center, edge);
    style(); ctx.beginPath(); ctx.arc(center.x, center.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([8, 8]); ctx.beginPath(); ctx.moveTo(center.x, center.y); ctx.lineTo(edge.x, edge.y); ctx.stroke(); ctx.setLineDash([]);
    dot(center); dot(edge);
    label(`r = ${formatNumber(r / GRID)} وحدة`, center.x, center.y - r - 30);
  }
  function drawProtractor(points, hover) {
    const pts = hover && points.length ? [...points, hover] : points;
    style();
    pts.forEach(dot);
    if (pts.length >= 2) { ctx.beginPath(); ctx.moveTo(pts[1].x, pts[1].y); ctx.lineTo(pts[0].x, pts[0].y); ctx.stroke(); }
    if (pts.length >= 3) {
      ctx.beginPath(); ctx.moveTo(pts[1].x, pts[1].y); ctx.lineTo(pts[2].x, pts[2].y); ctx.stroke();
      const a1 = Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x);
      const a2 = Math.atan2(pts[2].y - pts[1].y, pts[2].x - pts[1].x);
      ctx.beginPath(); ctx.arc(pts[1].x, pts[1].y, 70, a1, a2, false); ctx.stroke();
      const mid = (a1 + a2) / 2;
      label(`${formatNumber(angleDegrees(pts[0], pts[1], pts[2]))}°`,
        pts[1].x + Math.cos(mid) * 130, pts[1].y + Math.sin(mid) * 130);
    } else if (pts.length === 1) {
      label("انقر رأس الزاوية", pts[0].x, pts[0].y - 40);
    } else if (pts.length === 2) {
      label("انقر الطرف الثاني", pts[1].x, pts[1].y - 40);
    }
  }

  canvas.addEventListener("pointerdown", event => {
    const p = pos(event);
    if (tool === "sticky") {
      const text = prompt("نص الملاحظة اللاصقة:");
      if (!text) return;
      pushHistory();
      ctx.save(); ctx.fillStyle = "#fde68a"; ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(p.x, p.y, 340, 220, 14); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#78350f"; ctx.font = "30px system-ui"; ctx.textAlign = "center";
      const words = text.split(/\s+/); let line = "", ly = p.y + 58;
      for (const w of words) { if ((line + " " + w).length > 18) {
        ctx.fillText(line, p.x + 170, ly); ly += 42; line = w; } else line = (line + " " + w).trim(); }
      if (line) ctx.fillText(line, p.x + 170, ly);
      ctx.restore(); save(); return;
    }
    if (tool === "laser" || tool === "capture" || tool === "pan") {
      drawing = true; start = p; snapshot = canvas.toDataURL();
      if (tool === "pan") panStart = { x: event.clientX, y: event.clientY, px: panX, py: panY };
      canvas.setPointerCapture(event.pointerId); return;
    }
    if (tool === "lasso") {
      pushHistory(); drawing = true; start = p; snapshot = canvas.toDataURL();
      lassoPoints = [p]; canvas.setPointerCapture(event.pointerId); return;
    }
    if (tool === "text") {
      const text = prompt("اكتب النص أو المعادلة:");
      if (!text) return;
      pushHistory(); style(); ctx.font = `${Math.max(24, width * 7)}px system-ui`; ctx.fillText(text, p.x, p.y); save(); return;
    }
    if (tool === "protractor") {
      if (!protractorPoints.length) { pushHistory(); snapshot = canvas.toDataURL(); }
      protractorPoints.push(p);
      const pts = [...protractorPoints];
      withSnapshot(snapshot, () => drawProtractor(pts));
      if (protractorPoints.length === 3) {
        status(`الزاوية = ${formatNumber(angleDegrees(pts[0], pts[1], pts[2]))}°`);
        protractorPoints = [];
        setTimeout(save, 60);
      }
      return;
    }
    if (tool === "handwriting") { hwEpoch++; clearTimeout(hwBeautifyTimer); clearTimeout(hwTimer); }
    if (tool === "handwriting" && hwSession && !hwSession.strokes.length) hwBaseSnapshot = canvas.toDataURL();
    pushHistory(tool === "handwriting"); drawing = true; start = p; snapshot = canvas.toDataURL();
    if (tool === "handwriting") hwStroke = [{ ...p, t: event.timeStamp, pressure: Number.isFinite(event.pressure) ? event.pressure : 0.5 }];
    canvas.setPointerCapture(event.pointerId); style(); ctx.beginPath(); ctx.moveTo(p.x, p.y);
    if (["pen","eraser","handwriting","highlighter","calligraphy"].includes(tool)) { ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke(); }
  });
  canvas.addEventListener("pointermove", event => {
    const p = pos(event);
    if (tool === "protractor" && protractorPoints.length) {
      const pts = [...protractorPoints];
      withSnapshot(snapshot, () => drawProtractor(pts, p));
      return;
    }
    if (!drawing) return;
    if (tool === "laser") {
      const snap = snapshot;
      withSnapshot(snap, () => { ctx.save(); ctx.fillStyle = "rgba(220,38,38,.9)";
        ctx.shadowColor = "#dc2626"; ctx.shadowBlur = 24;
        ctx.beginPath(); ctx.arc(p.x, p.y, 13, 0, Math.PI * 2); ctx.fill(); ctx.restore(); });
      return;
    }
    if (tool === "pan" && panStart) {
      panX = panStart.px + (event.clientX - panStart.x);
      panY = panStart.py + (event.clientY - panStart.y);
      applyView(); return;
    }
    if (tool === "capture") {
      const a = start, snap = snapshot;
      withSnapshot(snap, () => { ctx.save(); ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 3; ctx.setLineDash([14, 9]);
        ctx.strokeRect(Math.min(a.x, p.x), Math.min(a.y, p.y),
          Math.abs(p.x - a.x), Math.abs(p.y - a.y)); ctx.restore(); });
      return;
    }
    if (tool === "lasso") {
      lassoPoints.push(p);
      const snap = snapshot, pts = [...lassoPoints];
      withSnapshot(snap, () => { ctx.save(); ctx.strokeStyle = "#7c3aed"; ctx.lineWidth = 3;
        ctx.setLineDash([12, 8]); ctx.beginPath();
        pts.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
        ctx.closePath(); ctx.stroke(); ctx.restore(); });
      return;
    }
    if (["pen","eraser","handwriting","highlighter","calligraphy"].includes(tool)) {
      if (tool === "handwriting" && hwStroke) {
        const events = event.getCoalescedEvents ? event.getCoalescedEvents() : [event];
        for (const ev of events.length ? events : [event])
          hwStroke.push({ ...pos(ev), t: ev.timeStamp, pressure: Number.isFinite(ev.pressure) ? ev.pressure : 0.5 });
      }
      ctx.strokeStyle = tool === "eraser" ? boardStyle().bg : color;
      ctx.globalAlpha = tool === "highlighter" ? 0.32 : 1;
      ctx.lineWidth = tool === "eraser" ? width * 5
        : tool === "highlighter" ? width * 7
        : tool === "calligraphy"
          ? Math.max(1.5, width * 2.6 * Math.abs(Math.sin(Math.atan2(p.y - (start ? start.y : p.y), p.x - (start ? start.x : p.x)) - Math.PI / 4)))
          : width;
      ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.globalAlpha = 1;
      if (tool === "calligraphy") { ctx.beginPath(); ctx.moveTo(p.x, p.y); start = p; }
    } else {
      const a = start, snap = snapshot;
      withSnapshot(snap, () => {
        if (tool === "ruler") drawRuler(a, p);
        else if (tool === "compass") drawCompass(a, p);
        else shape(a, p);
      });
    }
  });
  function endDraw(event) {
    if (!drawing) return;
    drawing = false;
    if (tool === "laser") { restore(snapshot); return; }
    if (tool === "pan") { panStart = null; return; }
    if (tool === "capture") {
      const crop = BF ? BF.normalizeCrop(start, pos(event), canvas.width, canvas.height) : null;
      const snap = snapshot;
      const img = new Image();
      img.onload = () => { blank(); ctx.drawImage(img, 0, 0);
        if (crop && crop.w > 8 && crop.h > 8) {
          const off = document.createElement("canvas");
          off.width = crop.w; off.height = crop.h;
          off.getContext("2d").drawImage(canvas, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
          download(off.toDataURL("image/png"), `math-board-region-${Date.now()}.png`);
          status(`اتلتقطت منطقة ${crop.w}×${crop.h} ونزلت PNG ✂`);
        } };
      img.src = snap; return;
    }
    if (tool === "lasso") {
      lassoSnapshot = snapshot;
      if (lassoPoints.length > 4) { $("lassoBar").hidden = false;
        status("حددت منطقة باللاسو — انسخها أو احذفها أو ألغِ."); }
      return;
    }
    if (tool === "ruler" && start) status(`المسافة = ${formatNumber(distance(start, pos(event)) / GRID)} وحدة`);
    if (tool === "compass" && start) status(`نصف القطر = ${formatNumber(distance(start, pos(event)) / GRID)} وحدة`);
    if (tool === "handwriting" && hwSession && hwStroke) {
      if (event.type === "pointerup") hwStroke.push({ ...pos(event), t: event.timeStamp,
        pressure: Number.isFinite(event.pressure) ? event.pressure : 0.5 });
      hwSession.addStroke(hwStroke, { color, width }); hwStroke = null;
      $("hwStatus").textContent = `اتسجلت ${hwSession.strokes.length} ضربة قلم.`;
      hwShowQuick();
      if ($("hwAuto").checked) { clearTimeout(hwTimer); hwTimer = setTimeout(hwRecognize, 900); }
      if ($("hwAutoBeautify").checked) { clearTimeout(hwBeautifyTimer);
        hwBeautifyTimer = setTimeout(() => {
          if (!drawing && hwSession && hwSession.strokes.length && hwBaseSnapshot)
            $("hwBeautifyBtn").click();
        }, 1600); }
    }
    setTimeout(save, 60); // انتظر آخر معاينة مرسومة من اللقطة
  }
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  function setTool(next, btn) {
    if (tool === "handwriting" && next !== tool) hwFinishSession();
    tool = next; protractorPoints = [];
    document.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b === btn));
  }
  $("tools").addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) setTool(b.dataset.tool, b); });
  $("measureTools").addEventListener("click", e => { const b = e.target.closest("[data-tool]"); if (b) setTool(b.dataset.tool, b); });

  const colors = $("colors");
  PALETTE.forEach((c, i) => {
    const b = document.createElement("button");
    b.className = "swatch" + (i === 0 ? " active" : ""); b.style.background = c; b.title = c;
    b.onclick = () => { color = c; $("customColor").value = c; document.querySelectorAll(".swatch").forEach(x => x.classList.toggle("active", x === b)); };
    colors.appendChild(b);
  });
  $("customColor").oninput = e => { color = e.target.value; };
  $("width").oninput = e => { width = clampWidth(e.target.value); $("widthValue").textContent = width; };

  /* ---------- تحسين الخط اليدوي ---------- */
  function hwShowPredictions() {
    const box = $("hwPredictions"); box.innerHTML = "";
    if (!window.Handwriting) return;
    for (const w of window.Handwriting.predictWords($("hwText").value)) {
      const b = document.createElement("button"); b.textContent = w;
      b.onclick = () => { const cur = $("hwText").value;
        if (/\s$/.test(cur) || !cur.trim()) $("hwText").value = cur + w + " ";
        else { const parts = cur.trim().split(/\s+/);
          parts[parts.length - 1] = w; $("hwText").value = parts.join(" ") + " "; }
        hwShowPredictions(); $("hwText").focus(); };
      box.appendChild(b);
    }
  }
  async function hwRecognize() {
    if (!hwSession || !hwSession.strokes.length) { status("اكتب بأداة «حسّن الخط» الأول"); return; }
    $("hwStatus").textContent = "جاري التعرّف على الخط…";
    const epoch = hwEpoch;
    const r = await window.Handwriting.recognizeHandwriting(hwSession.rawStrokes, { languages: ["ar", "en"] });
    if (epoch !== hwEpoch) return;
    if (r.text) $("hwText").value = r.text;
    $("hwStatus").textContent = r.isMock
      ? "ما قدرناش نتعرف على الكتابة: المتصفح ما فيهوش معرّف عربي، والتعرّف المحلي للأرقام والرموز الرياضية بس — اكتب النص الصحيح في المعاينة ثم اختر الاستبدال أو التجميل."
      : r.engine === "local-template"
        ? `اتعرفنا محليًا على الأرقام والرموز والكسور والأسس المرسومة بثقة تقريبية ${Math.round((r.confidence || 0) * 100)}٪ من غير إنترنت — راجع وصحح قبل الاستبدال، والكلمات العربية لسه محتاجة كتابة يدوية في المعاينة.`
        : `اتعرفنا على النص بثقة تقريبية ${Math.round((r.confidence || 0) * 100)}٪ — راجعه وصححه قبل الاستبدال.`;
    hwShowPredictions(); hwShowQuick();
  }
  function hwDrawStrokes(strokes) {
    for (const s of strokes) {
      ctx.save(); ctx.strokeStyle = s.color || color; ctx.lineWidth = s.width || width;
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath();
      if (s.points.length === 1) {
        const p = s.points[0]; ctx.fillStyle = ctx.strokeStyle;
        ctx.arc(p.x, p.y, ctx.lineWidth / 2, 0, 2 * Math.PI); ctx.fill();
      } else {
        s.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  function hwApply(draw) {
    if (!hwSession || !hwSession.strokes.length || !hwBaseSnapshot) { status("مفيش كتابة يدوية مسجلة لسه"); return; }
    if (drawing) return;
    // Do not replay a stale bitmap after another stroke, edit, or page switch.
    const base = hwBaseSnapshot, epoch = ++hwEpoch, page = current;
    clearTimeout(hwTimer); clearTimeout(hwBeautifyTimer);
    const img = new Image();
    img.onload = () => {
      if (epoch !== hwEpoch || page !== current || drawing || base !== hwBaseSnapshot) return;
      pushHistory(true); blank(); ctx.drawImage(img, 0, 0);
      draw(); save();
    };
    img.src = base;
  }
  $("hwRecognizeBtn").onclick = hwRecognize;
  $("hwText").oninput = hwShowPredictions;
  function hwShowQuick() {
    if (!hwSession || !hwSession.strokes.length) { $("hwQuick").hidden = true; return; }
    $("hwQuickText").textContent = $("hwText").value.trim() ||
      `${hwSession.strokes.length} ضربة — حسّن أو استبدل`;
    $("hwQuick").hidden = false;
  }
  $("hwQuickBeautify").onclick = () => $("hwBeautifyBtn").click();
  $("hwQuickReplace").onclick = () => {
    if (!$("hwText").value.trim()) {
      document.querySelector('[data-panel="handwritingPanel"]').click();
      status("اكتب أو صحح النص في المعاينة الأول، وبعدين استبدل");
      return;
    }
    $("hwReplaceBtn").click();
  };
  $("hwQuickPanel").onclick = () =>
    document.querySelector('[data-panel="handwritingPanel"]').click();
  $("hwBeautifyBtn").onclick = () => hwApply(() => {
    hwSession.beautify({ grid: GRID, strength: Number($("hwStrength").value) / 100,
      uniformWidth: $("hwUniform").checked, width,
      snapShapes: $("hwSnapShapes").checked,
      layoutMode: $("hwLayout").checked,
      normalizeHeight: $("hwNormalizeHeight").checked });
    hwDrawStrokes(hwSession.strokes); hwShowQuick();
    const snappedCount = hwSession.strokes.filter(x => x.snappedShape).length;
    status(`اتحسّن خطك: تنعيم محافظ${$("hwLayout").checked ? " ومحاذاة وضبط المسافات" : ""}${snappedCount ? ` وتثبيت ${snappedCount} شكل مرسوم` : ""}. التراجع يرجع الأصل.`);
  });
  $("hwReplaceBtn").onclick = () => {
    const text = $("hwText").value.trim();
    if (!text) { status("اكتب أو صحح النص في المعاينة الأول"); return; }
    const layout = hwSession && hwSession.replacementLayout(text,
      { align: $("hwAlign").value || undefined });
    if (!layout) { status("مفيش كتابة يدوية مسجلة لسه"); return; }
    hwApply(() => {
      ctx.save(); ctx.fillStyle = color; ctx.textAlign = layout.canvasAlign;
      ctx.direction = layout.dir;
      ctx.font = `${layout.fontSize}px "Noto Kufi Arabic","Segoe UI",system-ui,sans-serif`;
      ctx.fillText(layout.text, layout.x, layout.y); ctx.restore();
      hwFinishSession();
      status("اتبدلت الكتابة بنص أنيق بمحاذاة مضبوطة. التراجع يرجع الأصل.");
    });
  };
  $("hwKeepBtn").onclick = () => {
    if (!hwSession || !hwSession.rawStrokes.length) return;
    hwApply(() => {
      hwDrawStrokes(hwSession.rawStrokes);
      hwFinishSession();
      $("hwStatus").textContent = "رجعنا الكتابة الأصلية وثبتناها.";
      status("اتثبتت الكتابة الأصلية بدون تحسين.");
    });
  };
  $("hwUndoBtn").onclick = undo;

  $("undoBtn").onclick = undo; $("redoBtn").onclick = redo;
  function clearAll() {
    if (!confirm("مسح الكل من الصفحة الحالية؟ تقدر ترجع بـ Ctrl+Z.")) return;
    pushHistory(); blank(); save();
    status("اتمسح الكل 🧹 — Ctrl+Z أو زر التراجع يرجع الشغل.");
  }
  $("clearBtn").onclick = clearAll;

  function download(href, name) { const a = document.createElement("a"); a.download = name; a.href = href; a.click(); }
  function exportPng() { download(canvas.toDataURL("image/png"), `math-board-page-${current + 1}.png`); }
  $("exportBtn").onclick = exportPng;
  $("exportPngBtn2").onclick = exportPng;

  function exportPdf() {
    save();
    const blankPage = (() => { const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height;
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); return c.toDataURL("image/png"); })();
    const imgs = pages.map(p => `<img src="${p.image || blankPage}">`).join("");
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;inset:0;width:0;height:0;border:0";
    frame.srcdoc = `<!doctype html><title>سبورة الرياضيات</title><style>
      @page{size:landscape;margin:8mm}body{margin:0}img{width:100%;page-break-after:always;display:block}
      img:last-child{page-break-after:auto}</style>${imgs}`;
    frame.onload = () => { frame.contentWindow.focus(); frame.contentWindow.print();
      setTimeout(() => frame.remove(), 60000); };
    document.body.appendChild(frame);
    status("فتحنا نافذة الطباعة — اختر «حفظ كـ PDF» وجهةً للطباعة.");
  }
  $("exportPdfBtn").onclick = exportPdf;
  $("exportPdfBtn2").onclick = exportPdf;

  function exportProject() {
    save();
    const blob = new Blob([serializeProject(pages, current)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    download(url, "math-board-project.json");
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    status(`تم تصدير مشروع من ${pages.length} صفحة.`);
  }
  $("exportProjectBtn").onclick = exportProject;
  $("exportProjectBtn2").onclick = exportProject;
  $("projectInput").addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    try {
      const imported = parseProject(await file.text());
      pages = imported.pages; current = imported.current;
      renderPage(); setTimeout(save, 80);
      status(`تم استيراد مشروع من ${pages.length} صفحة.`);
    } catch (err) { status(`تعذر الاستيراد: ${err.message}`); }
  });

  function renderTabs() {
    const tabs = $("pageTabs"); tabs.innerHTML = "";
    pages.forEach((pg, i) => {
      const b = document.createElement("button");
      b.className = "page-tab" + (i === current ? " active" : "");
      b.title = `صفحة ${i + 1}`;
      if (pg.image) { const img = document.createElement("img");
        img.src = pg.image; img.alt = ""; b.appendChild(img); }
      const n = document.createElement("span"); n.textContent = i + 1; b.appendChild(n);
      b.onclick = () => { save(); current = i; renderPage(); };
      tabs.appendChild(b);
    });
  }
  $("dupPage").onclick = () => { save();
    pages.splice(current + 1, 0, { image: pages[current].image, undo: [], redo: [] });
    current++; renderPage(); save(); status(`اتكررت الصفحة — بقيت ${pages.length} صفحة.`); };
  $("addPage").onclick = () => { save(); pages.push(createPage()); current = pages.length - 1; renderPage(); save(); };
  $("deletePage").onclick = () => {
    if (pages.length === 1) { alert("لازم تفضل صفحة واحدة على الأقل"); return; }
    if (!confirm("حذف الصفحة الحالية؟")) return;
    pages.splice(current, 1); current = Math.max(0, current - 1); renderPage(); save();
  };
  $("prevPage").onclick = () => { if (current > 0) { save(); current--; renderPage(); } };
  $("nextPage").onclick = () => { if (current < pages.length - 1) { save(); current++; renderPage(); } };
  document.addEventListener("keydown", e => {
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "Backspace") { e.preventDefault(); clearAll(); }
  });

  /* ---------- اللوحات ---------- */
  document.querySelectorAll("[data-panel]").forEach(btn => {
    btn.onclick = () => {
      const panel = $(btn.dataset.panel), wasHidden = panel.hidden;
      document.querySelectorAll(".panel").forEach(p => { p.hidden = true; });
      document.querySelectorAll("[data-panel]").forEach(b => b.classList.remove("active"));
      panel.hidden = !wasHidden;
      btn.classList.toggle("active", wasHidden);
    };
  });
  document.querySelectorAll("[data-close]").forEach(btn => {
    btn.onclick = () => { btn.closest(".panel").hidden = true;
      document.querySelectorAll("[data-panel]").forEach(b => b.classList.remove("active")); };
  });

  /* ---------- LaTeX / KaTeX ---------- */
  function renderLatexPreview() {
    const box = $("latexPreview"), src = $("latexInput").value;
    if (window.katex) {
      try { box.innerHTML = window.katex.renderToString(src, { displayMode: true, throwOnError: false }); return; }
      catch { /* يسقط للنص */ }
    }
    box.textContent = latexToText(src);
  }
  $("latexInput").addEventListener("input", renderLatexPreview);
  document.querySelectorAll("[data-latex]").forEach(b => {
    b.onclick = () => { $("latexInput").value += " " + b.dataset.latex; renderLatexPreview(); };
  });
  let katexCssPromise = null;
  function katexCss() {
    if (!katexCssPromise) {
      katexCssPromise = fetch("https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css")
        .then(r => r.ok ? r.text() : "").catch(() => "");
    }
    return katexCssPromise;
  }
  async function insertLatex() {
    const src = $("latexInput").value.trim();
    if (!src) { status("اكتب معادلة أولًا"); return; }
    const size = Number($("latexSize").value) || 44;
    pushHistory();
    const fallback = () => {
      style(); ctx.font = `italic ${size}px Georgia, serif`; ctx.textAlign = "center";
      ctx.fillText(latexToText(src), canvas.width / 2, canvas.height / 2); ctx.textAlign = "start"; save();
      status("أُدرجت المعادلة كنص (تعذر رسم KaTeX على الصفحة).");
    };
    if (!window.katex) { fallback(); return; }
    try {
      const html = window.katex.renderToString(src, { displayMode: true, throwOnError: true });
      const holder = document.createElement("div");
      holder.style.cssText = `position:fixed;left:-9999px;top:0;font-size:${size}px;color:${color}`;
      holder.innerHTML = html;
      document.body.appendChild(holder);
      const w = Math.ceil(holder.scrollWidth) + 24, h = Math.ceil(holder.scrollHeight) + 24;
      holder.remove();
      const css = await katexCss();
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
        `<style>${css.replace(/url\([^)]*\)/g, "none")}</style>` +
        `<foreignObject width="100%" height="100%">` +
        `<div xmlns="http://www.w3.org/1999/xhtml" style="font-size:${size}px;color:${color};padding:12px">${html}</div>` +
        `</foreignObject></svg>`;
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2);
        save(); status("أُدرجت المعادلة على الصفحة ✓");
      };
      img.onerror = fallback;
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    } catch (err) { status(`صيغة LaTeX غير صالحة: ${err.message}`); }
  }
  $("insertLatexBtn").onclick = insertLatex;
  renderLatexPreview();

  /* ---------- استيراد صورة وPDF ---------- */
  function fitDraw(img) {
    const scale = Math.min(canvas.width / img.width, canvas.height / img.height, 1);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  }
  $("imageInput").addEventListener("change", e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { pushHistory(); fitDraw(img); save(); URL.revokeObjectURL(url);
      status("أُدرجت الصورة على الصفحة الحالية — علّق عليها بالقلم."); };
    img.onerror = () => status("تعذر قراءة الصورة.");
    img.src = url;
  });
  $("pdfInput").addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file) return;
    if (!window.pdfjsLib) { $("importStatus").textContent = "مكتبة pdf.js لم تُحمّل — تحقق من الاتصال ثم أعد المحاولة."; return; }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    try {
      $("importStatus").textContent = "جارٍ قراءة الـPDF…";
      save();
      const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      const total = Math.min(pdf.numPages, 50);
      const firstNew = pages.length;
      for (let n = 1; n <= total; n++) {
        $("importStatus").textContent = `جارٍ رسم صفحة ${n} من ${total}…`;
        const page = await pdf.getPage(n);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(canvas.width / base.width, canvas.height / base.height);
        const viewport = page.getViewport({ scale });
        const off = document.createElement("canvas");
        off.width = canvas.width; off.height = canvas.height;
        const g = off.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, off.width, off.height);
        g.translate((canvas.width - viewport.width) / 2, (canvas.height - viewport.height) / 2);
        await page.render({ canvasContext: g, viewport }).promise;
        const p = createPage(); p.image = off.toDataURL("image/png"); pages.push(p);
      }
      current = firstNew; renderPage(); setTimeout(save, 80);
      $("importStatus").textContent = `تم استيراد ${total} صفحة PDF كصفحات سبورة جاهزة للتعليق ✓` +
        (pdf.numPages > 50 ? ` (الملف فيه ${pdf.numPages} صفحة؛ استوردنا أول 50)` : "");
      status(`استُورد PDF من ${total} صفحة.`);
    } catch (err) { $("importStatus").textContent = `تعذر استيراد الـPDF: ${err.message}`; }
  });

  /* ---------- سبوت لايت وستارة ---------- */
  const wrap = $("boardWrap"), spot = $("spotlight"), curtain = $("curtain");
  $("spotlightBtn").onclick = () => {
    spot.hidden = !spot.hidden;
    $("spotlightBtn").textContent = spot.hidden ? "🔦 تشغيل السبوت لايت" : "🔦 إيقاف السبوت لايت";
    $("spotlightBtn").classList.toggle("active", !spot.hidden);
  };
  wrap.addEventListener("pointermove", e => {
    if (spot.hidden) return;
    const r = wrap.getBoundingClientRect();
    spot.style.setProperty("--x", `${e.clientX - r.left}px`);
    spot.style.setProperty("--y", `${e.clientY - r.top}px`);
    spot.style.setProperty("--r", `${Number($("spotSize").value) / 2}px`);
  });
  function setCurtain(pct) {
    curtain.style.height = `${Math.max(5, Math.min(100, pct))}%`;
    $("curtainSize").value = Math.round(Math.max(5, Math.min(100, pct)));
  }
  $("curtainBtn").onclick = () => {
    curtain.hidden = !curtain.hidden;
    if (!curtain.hidden) setCurtain(Number($("curtainSize").value));
    $("curtainBtn").textContent = curtain.hidden ? "🎭 إظهار الستارة" : "🎭 إخفاء الستارة";
    $("curtainBtn").classList.toggle("active", !curtain.hidden);
  };
  $("curtainSize").oninput = e => setCurtain(Number(e.target.value));
  $("curtainHandle").addEventListener("pointerdown", e => {
    e.preventDefault();
    const move = ev => {
      const r = wrap.getBoundingClientRect();
      setCurtain((ev.clientY - r.top) / r.height * 100);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });

  /* ---------- المؤقت ---------- */
  let timerLeft = 300, timerId = null;
  function showTimer() {
    $("timerDisplay").textContent = formatTimer(timerLeft);
    $("timerBadge").textContent = `⏱ ${formatTimer(timerLeft)}`;
    $("timerBadge").classList.toggle("done", timerLeft <= 0);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }
  function beep() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ac = new AC(), osc = ac.createOscillator(), gain = ac.createGain();
      osc.frequency.value = 880; gain.gain.value = 0.15;
      osc.connect(gain); gain.connect(ac.destination);
      osc.start(); osc.stop(ac.currentTime + 0.9);
    } catch { /* الصوت اختياري */ }
  }
  $("timerStart").onclick = () => {
    if (timerId) return;
    if (timerLeft <= 0) timerLeft = (Number($("timerMin").value) || 0) * 60 + (Number($("timerSec").value) || 0);
    if (timerLeft <= 0) { status("اضبط مدة المؤقت أولًا"); return; }
    $("timerBadge").hidden = false; showTimer();
    timerId = setInterval(() => {
      timerLeft--;
      showTimer();
      if (timerLeft <= 0) { stopTimer(); beep(); status("انتهى الوقت ⏰"); }
    }, 1000);
  };
  $("timerPause").onclick = stopTimer;
  $("timerReset").onclick = () => {
    stopTimer();
    timerLeft = (Number($("timerMin").value) || 0) * 60 + (Number($("timerSec").value) || 0);
    $("timerBadge").hidden = true; showTimer();
  };
  document.querySelectorAll("[data-minutes]").forEach(b => {
    b.onclick = () => { $("timerMin").value = b.dataset.minutes; $("timerSec").value = 0; $("timerReset").click(); };
  });
  showTimer();

  /* ---------- الحاسبة ورسم الدوال ---------- */
  const keys = ["7", "8", "9", "/", "(", ")", "4", "5", "6", "*", "^", "sqrt(",
    "1", "2", "3", "-", "pi", "sin(", "0", ".", "%", "+", "cos(", "ln("];
  keys.forEach(k => {
    const b = document.createElement("button");
    b.textContent = k; b.type = "button";
    b.onclick = () => insertCalcAt($("calcInput"), k);
    $("calcKeys").appendChild(b);
  });
  let lastResult = null, lastResultText = "", calcAngleMode = "deg", calcMode = "comp";
  let lastDisplayedNumber = null, lastCalcBoardText = "";
  let calcFracShown = false, calcRevision = 0;
  function invalidateCalcDisplay() {
    calcRevision++;
    lastResultText = ""; lastDisplayedNumber = null; lastCalcBoardText = ""; calcFracShown = false;
    $("calcResult").textContent = ""; $("calcFloatResult").textContent = "";
  }
  function showCalcError(message) {
    invalidateCalcDisplay();
    $("calcResult").textContent = `خطأ: ${message}`;
    $("calcFloatResult").textContent = `خطأ: ${message}`;
  }
  const calcVars = {};
  try { Object.assign(calcVars, JSON.parse(localStorage.getItem("math-board-calc-vars") || "{}")); } catch {}
  function saveCalcVars() { try { localStorage.setItem("math-board-calc-vars", JSON.stringify(calcVars)); } catch {} }
  const calcHistory = [];
  function calcEnv() {
    return { angleMode: calcAngleMode, complex: calcMode === "cmplx",
      ans: lastResult === null ? undefined : lastResult, vars: calcVars };
  }
  function showCalcResult(text, numeric) {
    lastResultText = text;
    lastDisplayedNumber = typeof numeric === "number" && Number.isFinite(numeric) ? numeric : null;
    if (lastDisplayedNumber !== null) lastResult = lastDisplayedNumber;
    lastCalcBoardText = `${$("calcInput").value} = ${text}`;
    $("calcResult").textContent = `= ${text}`;
    $("calcFloatResult").textContent = `= ${text}`;
  }
  function calculate() {
    const expr = $("calcInput").value;
    calcFracShown = false;
    try {
      const SC = window.SciCalc;
      const value = SC ? SC.sciEvaluate(expr, calcEnv())
        : evaluateExpression(expr, { degrees: calcAngleMode === "deg",
            ans: lastResult === null ? undefined : lastResult });
      let text, numeric = null;
      if (typeof value === "object" && value) {
        text = SC.sciFormatComplex(value) + "   (" + SC.sciPolar(value, calcAngleMode) + ")";
        if (Math.abs(value.im) < 1e-12) numeric = value.re;
      } else { text = formatNumber(value); numeric = value; }
      showCalcResult(text, numeric);
      calcHistory.unshift({ expr, value: text });
      if (calcHistory.length > 20) calcHistory.pop();
      renderCalcHistory();
    } catch (err) {
      showCalcError(err.message);
    }
    updateCalcNatural();
  }
  function renderCalcHistory() {
    const box = $("calcHistory"); box.innerHTML = "";
    calcHistory.forEach(h => {
      const d = document.createElement("div");
      d.textContent = `${h.expr} = ${typeof h.value === "number" ? formatNumber(h.value) : h.value}`;
      d.title = "انقر لاستعادة التعبير";
      d.onclick = () => { setCalcExpr(h.expr); };
      box.appendChild(d);
    });
  }
  function setCalcExpr(v) {
    $("calcInput").value = v; $("calcFloatInput").value = v;
    invalidateCalcDisplay(); updateCalcNatural();
  }
  function syncCalcMode() {
    $("calcModeLabel").textContent = calcAngleMode.toUpperCase() +
      (calcMode === "comp" ? "" : " · " + calcMode.toUpperCase());
    $("calcDegrees").checked = calcAngleMode === "deg";
  }
  function updateCalcNatural() {
    const box = $("calcNatural");
    if (box && window.SciCalc) box.innerHTML = window.SciCalc.naturalHtml($("calcFloatInput").value);
  }
  $("calcBtn").onclick = calculate;
  // Both editable fields are views of one expression, including keyboard and paste.
  [$("calcInput"), $("calcFloatInput")].forEach(input => {
    input.addEventListener("input", () => {
      const other = input.id === "calcInput" ? $("calcFloatInput") : $("calcInput");
      other.value = input.value; invalidateCalcDisplay(); updateCalcNatural();
    });
    input.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); calculate(); }
    });
  });
  $("calcInsertBtn").onclick = () => {
    if (!lastCalcBoardText && ["comp", "cmplx"].includes(calcMode)) calculate();
    if (!lastCalcBoardText) { status("احسب نتيجة صحيحة أولًا ثم أدرجها."); return; }
    pushHistory(); style();
    ctx.save(); ctx.font = "bold 44px system-ui"; ctx.textAlign = "center";
    const lines = lastCalcBoardText.split("\n");
    const lineLimit = Math.max(1, Math.floor((canvas.height - 110) / 52));
    const visibleLines = lines.length > lineLimit ? [...lines.slice(0, Math.max(0, lineLimit - 1)), "…"] : lines;
    visibleLines.forEach((line, i) => ctx.fillText(line, canvas.width / 2, 110 + i * 52, canvas.width - 48));
    ctx.restore(); save();
    status("أُدرج ناتج الحساب أعلى الصفحة.");
  };
  function drawGraph(g, w, h) {
    const expr = $("graphInput").value;
    const xmin = Number($("graphMin").value), xmax = Number($("graphMax").value);
    const points = sampleFunction(expr, xmin, xmax, 500, calcAngleMode === "deg");
    const ys = points.map(p => p.y).filter(y => y !== null);
    if (!ys.length) throw new Error("الدالة غير معرّفة في هذا المجال");
    let ymin = Math.min(...ys, 0), ymax = Math.max(...ys, 0);
    if (ymax - ymin < 2) { ymax += 1; ymin -= 1; }
    const pad = (ymax - ymin) * 0.1; ymin -= pad; ymax += pad;
    const X = x => (x - xmin) / (xmax - xmin) * w;
    const Y = y => h - (y - ymin) / (ymax - ymin) * h;
    g.save();
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e0e7ff"; g.lineWidth = 1;
    const stepX = Math.pow(10, Math.floor(Math.log10(xmax - xmin))) / 2 || 1;
    for (let x = Math.ceil(xmin / stepX) * stepX; x <= xmax; x += stepX) {
      g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), h); g.stroke();
    }
    g.strokeStyle = "#64748b"; g.lineWidth = 2;
    if (xmin < 0 && xmax > 0) { g.beginPath(); g.moveTo(X(0), 0); g.lineTo(X(0), h); g.stroke(); }
    if (ymin < 0 && ymax > 0) { g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(w, Y(0)); g.stroke(); }
    g.fillStyle = "#475569"; g.font = "20px system-ui";
    g.fillText("x", w - 26, Y(0) - 10); g.fillText("y", X(0) + 10, 26);
    g.fillText(formatNumber(xmin), 8, h - 10);
    g.fillText(formatNumber(xmax), w - 60, h - 10);
    g.strokeStyle = color; g.lineWidth = Math.max(3, width); g.lineJoin = "round";
    g.beginPath();
    let pen = false, prevY = null;
    for (const p of points) {
      if (p.y === null || (prevY !== null && Math.abs(p.y - prevY) > (ymax - ymin))) { pen = false; prevY = p.y; continue; }
      if (!pen) { g.moveTo(X(p.x), Y(p.y)); pen = true; } else g.lineTo(X(p.x), Y(p.y));
      prevY = p.y;
    }
    g.stroke();
    g.fillStyle = color; g.font = "bold 26px system-ui";
    g.fillText(`y = ${expr}`, 16, 36);
    g.restore();
  }
  function previewGraph() {
    const c = $("graphPreview");
    try { drawGraph(c.getContext("2d"), c.width, c.height); }
    catch (err) { status(`تعذر رسم الدالة: ${err.message}`); }
  }
  $("graphPreviewBtn").onclick = previewGraph;
  $("graphDrawBtn").onclick = () => {
    try {
      const off = document.createElement("canvas");
      off.width = 1100; off.height = 720;
      drawGraph(off.getContext("2d"), off.width, off.height);
      pushHistory();
      ctx.drawImage(off, (canvas.width - off.width) / 2, (canvas.height - off.height) / 2);
      save(); status("رُسمت الدالة على الصفحة ✓");
    } catch (err) { status(`تعذر رسم الدالة: ${err.message}`); }
  };
  previewGraph();


  /* ---------- درج المزايا + Customize + الأدوات المثبتة ---------- */
  const PIN_KEY = "math-board-pinned-v2";
  const toolBtn = t => document.querySelector(`[data-tool="${t}"]`);
  const panelBtn = id => document.querySelector(`[data-panel="${id}"]`);
  const PIN_ITEMS = [
    { id: "pen", label: "✎ قلم", run: () => toolBtn("pen").click() },
    { id: "clear", label: "🧹 مسح الكل", run: () => clearAll() },
    { id: "eraser", label: "⌫ ممحاة", run: () => toolBtn("eraser").click() },
    { id: "line", label: "╱ خط", run: () => toolBtn("line").click() },
    { id: "rect", label: "▭ مستطيل", run: () => toolBtn("rect").click() },
    { id: "circle", label: "◯ دائرة", run: () => toolBtn("circle").click() },
    { id: "triangle", label: "△ مثلث", run: () => toolBtn("triangle").click() },
    { id: "text", label: "T نص", run: () => toolBtn("text").click() },
    { id: "handwriting", label: "✍ حسّن الخط", run: () => toolBtn("handwriting").click() },
    { id: "ruler", label: "📏 مسطرة", run: () => toolBtn("ruler").click() },
    { id: "protractor", label: "📐 منقلة", run: () => toolBtn("protractor").click() },
    { id: "compass", label: "🧭 بركار", run: () => toolBtn("compass").click() },
    { id: "shapes", label: "⬟ أشكال بأبعاد", run: () => panelBtn("shapesPanel").click() },
    { id: "record", label: "⏺ تسجيل", run: () => panelBtn("recordPanel").click() },
    { id: "camera", label: "📷 كاميرا", run: () => { panelBtn("cameraPanel").click(); } },
    { id: "capture", label: "✂ التقاط منطقة", run: () => toolBtn("capture").click() },
    { id: "present", label: "🖥 عرض", run: () => $("presentBtn").click() },
    { id: "timer", label: "⏱ مؤقت", run: () => panelBtn("timerPanel").click() },
    { id: "latex", label: "∑ معادلات", run: () => panelBtn("latexPanel").click() },
    { id: "import", label: "⬆ استيراد", run: () => panelBtn("importPanel").click() },
    { id: "focus", label: "🔦 تركيز", run: () => panelBtn("focusPanel").click() },
    { id: "calc", label: "🧮 آلة علمية", run: () => { $("calcFloat").hidden = false; $("calcFloatInput").focus(); } },
    { id: "project", label: "🗂 مشروع", run: () => panelBtn("projectPanel").click() },
    { id: "teach", label: "🎓 أدوات تدريس", run: () => panelBtn("teachPanel").click() },
    { id: "insert", label: "▦ جدول ومذكرة", run: () => panelBtn("insertPanel").click() },
    { id: "export", label: "⬇ تصدير PNG", run: () => exportPng() },
  ];
  const PIN_IDS = PIN_ITEMS.map(i => i.id);
  const BF = window.BoardFeatures;
  let pinned = [];
  if (BF) {
    const savedV2 = localStorage.getItem(PIN_KEY);
    if (savedV2) pinned = BF.parsePinned(savedV2, PIN_IDS);
    else { // ترحيل: تفضيل قديم + مسح الكل جنب القلم كما طلب المستخدم
      pinned = BF.ensureClearPinned(
        BF.parsePinned(localStorage.getItem("math-board-pinned-v1"), PIN_IDS), PIN_IDS);
      try { localStorage.setItem(PIN_KEY, BF.serializePinned(pinned, PIN_IDS)); } catch { /* اختياري */ }
    }
  }
  function renderPinned() {
    const bar = $("pinnedBar"); bar.innerHTML = "";
    for (const id of pinned) {
      const item = PIN_ITEMS.find(i => i.id === id);
      if (!item) continue;
      const b = document.createElement("button");
      b.textContent = item.label; b.dataset.pin = id;
      b.onclick = () => { item.run(); $("featuresDrawer").hidden = true; };
      bar.appendChild(b);
    }
    document.querySelectorAll("#customizeList input").forEach(cb => {
      cb.checked = pinned.includes(cb.value);
    });
  }
  function savePinned() {
    try { localStorage.setItem(PIN_KEY, BF.serializePinned(pinned, PIN_IDS)); } catch { /* اختياري */ }
    renderPinned();
  }
  const customizeList = $("customizeList");
  PIN_ITEMS.forEach(item => {
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox"; cb.value = item.id;
    cb.onchange = () => { pinned = BF.togglePinned(pinned, item.id, PIN_IDS); savePinned();
      status(cb.checked ? `اتثبتت «${item.label}» في الشريط الأساسي` : `اتشالت «${item.label}» من الشريط الأساسي`); };
    label.append(cb, document.createTextNode(item.label));
    customizeList.appendChild(label);
  });
  $("customizeReset").onclick = () => { pinned = [...BF.DEFAULT_PINNED]; savePinned();
    status("رجعنا الأدوات المثبتة للافتراضي."); };
  $("featuresBtn").setAttribute("aria-expanded", "false");
  $("featuresBtn").onclick = () => {
    $("featuresDrawer").hidden = !$("featuresDrawer").hidden;
    $("featuresBtn").setAttribute("aria-expanded", String(!$("featuresDrawer").hidden));
    if (!$("featuresDrawer").hidden) $("drawerSearch").focus();
  };
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    $("featuresDrawer").hidden = true;
    $("featuresBtn").setAttribute("aria-expanded", "false");
    document.querySelectorAll(".panel").forEach(p => { p.hidden = true; });
  });
  $("drawerClose").onclick = () => { $("featuresDrawer").hidden = true;
    $("featuresBtn").setAttribute("aria-expanded", "false"); };
  $("drawerSearch").addEventListener("input", e => {
    const q = e.target.value.trim().toLowerCase(); let any = false;
    document.querySelectorAll("#featuresDrawer .drawer-grid > section").forEach(sec => {
      let secAny = false;
      sec.querySelectorAll("button").forEach(btn => {
        const hit = !q || btn.textContent.toLowerCase().includes(q);
        btn.hidden = !hit; if (hit) secAny = true;
      });
      const titleHit = !q || (sec.querySelector("h2")?.textContent || "").toLowerCase().includes(q);
      if (titleHit) sec.querySelectorAll("button").forEach(btn => { btn.hidden = false; secAny = true; });
      sec.hidden = !secAny; if (secAny) any = true;
    });
    $("drawerEmpty").hidden = any;
  });
  $("customizeBtn").onclick = () => {
    $("featuresDrawer").hidden = true;
    const panel = $("customizePanel"), was = panel.hidden;
    document.querySelectorAll(".panel").forEach(p => { p.hidden = true; });
    panel.hidden = !was;
  };
  document.querySelectorAll("[data-panel]").forEach(btn =>
    btn.addEventListener("click", () => { $("featuresDrawer").hidden = true; }));
  renderPinned();

  /* ---------- خلفيات السبورة ---------- */
  /* ---------- أنواع السبورة ---------- */
  function applyBoardType(id, announce = true) {
    const prev = boardStyle();
    boardTypeId = id;
    try { localStorage.setItem("math-board-type-v1", id); } catch { /* اختياري */ }
    document.querySelectorAll("#boardTypes button").forEach(b =>
      b.classList.toggle("active", b.dataset.boardType === id));
    const t = boardStyle();
    pushHistory();
    const snap = canvas.toDataURL();
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = t.bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
      drawBoardPattern();
      ctx.save();
      // الحبر القديم يفضل مقروءًا: ضرب على الفاتح، وعكس+شاشة على الغامق
      const dark = ["black", "green"].includes(id);
      const wasDark = ["black", "green"].includes(prev.id || "");
      if (dark && !wasDark) { ctx.filter = "invert(1)"; ctx.globalCompositeOperation = "screen"; }
      else if (!dark && wasDark) { ctx.filter = "invert(1)"; ctx.globalCompositeOperation = "multiply"; }
      else ctx.globalCompositeOperation = dark ? "screen" : "multiply";
      ctx.drawImage(img, 0, 0);
      ctx.restore();
      save();
      if (announce) status(`نوع السبورة: ${t.label} — بيظهر في التسجيل والتصدير.`);
    };
    img.src = snap;
  }
  if (BF) {
    const box = $("boardTypes");
    BF.BOARD_TYPES.forEach(t => {
      const b = document.createElement("button");
      b.dataset.boardType = t.id; b.textContent = t.label;
      b.style.background = t.bg; b.style.color = t.ink;
      b.className = t.id === boardTypeId ? "active" : "";
      b.onclick = () => applyBoardType(t.id);
      box.appendChild(b);
    });
  }
  $("grid").onchange = () => { pushHistory(); blank(); save(); };

  /* ---------- أشكال بأبعاد دقيقة ---------- */
  let lastShape = null, shapePlaceArmed = false;
  function shapeParams() {
    return { mode: $("shapeCircleMode").value,
      radius: $("shapeType").value === "polygon" ? $("shapePolyRadius").value : $("shapeRadius").value,
      diameter: $("shapeDiameter").value, width: $("shapeWidth").value,
      height: $("shapeType").value === "triangle" ? $("shapeTriHeight").value : $("shapeHeight").value,
      base: $("shapeBase").value, length: $("shapeLength").value,
      angle: $("shapeAngle").value, sides: $("shapeSides").value };
  }
  function drawExactShape(type, params, scale, center) {
    const g = BF.shapeGeometry(type, params, scale);
    style(); ctx.beginPath();
    if (type === "circle") ctx.arc(center.x, center.y, g.radiusPx, 0, Math.PI * 2);
    else g.points.forEach((p, i) => i ? ctx.lineTo(center.x + p.x, center.y + p.y)
      : ctx.moveTo(center.x + p.x, center.y + p.y));
    if (type !== "line") ctx.closePath();
    if ($("fill").checked && type !== "line") ctx.fill(); else ctx.stroke();
    if (type === "circle" || type === "polygon") { // نصف قطر توضيحي
      ctx.save(); ctx.setLineDash([8, 8]); ctx.beginPath();
      ctx.moveTo(center.x, center.y); ctx.lineTo(center.x + g.radiusPx, center.y);
      ctx.stroke(); ctx.restore(); dot(center);
    }
    for (const l of g.labels) label(l.text, center.x + l.dx, center.y + l.dy);
    return g;
  }
  function placeShape(center) {
    const type = $("shapeType").value, params = shapeParams(),
      scale = Number($("shapeScale").value) || 40;
    pushHistory();
    const before = canvas.toDataURL();
    try {
      const g = drawExactShape(type, params, scale, center);
      lastShape = { type, params, scale, center, before };
      $("shapeStatus").textContent = `اترسم ${type} بدقة: ${g.labels.map(l => l.text).join(" · ")}`;
      status("اترسم الشكل بالأبعاد المطلوبة ✓");
      save();
    } catch (err) { $("shapeStatus").textContent = `تعذر الرسم: ${err.message}`; }
  }
  $("shapeType").onchange = e => {
    document.querySelectorAll("[data-shape-fields]").forEach(div => {
      div.hidden = !div.dataset.shapeFields.split(" ").includes(e.target.value);
    });
  };
  $("shapeDrawBtn").onclick = () => placeShape({ x: canvas.width / 2, y: canvas.height / 2 });
  $("shapePlaceBtn").onclick = () => { shapePlaceArmed = true;
    status("انقر على السبورة في المكان اللي عايز مركز الشكل فيه."); };
  $("shapeUpdateBtn").onclick = () => {
    if (!lastShape) { $("shapeStatus").textContent = "ارسم شكلًا الأول وبعدين عدّل أبعاده."; return; }
    const { center, before } = lastShape;
    const type = $("shapeType").value, params = shapeParams(),
      scale = Number($("shapeScale").value) || 40;
    pushHistory();
    withSnapshot(before, () => {
      try {
        const g = drawExactShape(type, params, scale, center);
        lastShape = { type, params, scale, center, before };
        $("shapeStatus").textContent = `اتحدث الشكل: ${g.labels.map(l => l.text).join(" · ")}`;
        save();
      } catch (err) { $("shapeStatus").textContent = `تعذر التحديث: ${err.message}`; }
    });
  };
  canvas.addEventListener("pointerdown", event => {
    if (!shapePlaceArmed) return;
    shapePlaceArmed = false;
    placeShape(pos(event));
  }, true);

  /* ---------- ساعة إيقاف ---------- */
  let swState = { accumulatedMs: 0, runningSince: null }, swId = null;
  function showStopwatch() {
    const text = BF.formatStopwatch(BF.stopwatchElapsed(swState, performance.now()));
    $("stopwatchDisplay").textContent = text;
    if (swState.runningSince) { $("timerBadge").hidden = false;
      $("timerBadge").textContent = `⏱ ${text}`; }
  }
  $("swStart").onclick = () => {
    if (swState.runningSince) return;
    swState.runningSince = performance.now();
    swId = setInterval(showStopwatch, 100); showStopwatch();
  };
  $("swPause").onclick = () => {
    swState = { accumulatedMs: BF.stopwatchElapsed(swState, performance.now()), runningSince: null };
    if (swId) clearInterval(swId); swId = null; showStopwatch();
  };
  $("swReset").onclick = () => {
    swState = { accumulatedMs: 0, runningSince: null };
    if (swId) clearInterval(swId); swId = null;
    $("timerBadge").hidden = true; showStopwatch();
  };
  showStopwatch();


  /* تركيب مشهد التسجيل: السبورة + الآلة + الكاميرا + المؤقت في إطار واحد */
  let compositeCanvas = null, compositeRaf = null;
  function overlayRect(el) {
    if (!el || el.hidden) return null;
    const cr = canvas.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (!r.width || !cr.width) return null;
    const sx = canvas.width / cr.width, sy = canvas.height / cr.height;
    return { x: (r.left - cr.left) * sx, y: (r.top - cr.top) * sy,
      w: r.width * sx, h: r.height * sy };
  }
  function drawCompositeFrame() {
    const g = compositeCanvas.getContext("2d");
    const W = compositeCanvas.width, H = compositeCanvas.height;
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.drawImage(canvas, 0, 0, W, H);
    const layout = BF.compositeLayout(W, H, {
      camera: cameraStream && !$("cameraBox").hidden ? overlayRect($("cameraBox")) : null,
      calculator: !$("calcFloat").hidden ? overlayRect($("calcFloat")) : null,
      timer: !$("timerBadge").hidden ? { x: W - 270, y: 24 } : null,
    });
    if (layout.camera && $("cameraVideo").videoWidth) {
      const r = layout.camera;
      g.save(); g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 18); g.clip();
      g.drawImage($("cameraVideo"), r.x, r.y, r.w, r.h); g.restore();
      g.strokeStyle = "#111827"; g.lineWidth = 5;
      g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 18); g.stroke();
    }
    if (layout.calculator) {
      const r = layout.calculator;
      g.save();
      g.fillStyle = "#111827"; g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 22); g.fill();
      g.strokeStyle = "#475569"; g.lineWidth = 3; g.stroke();
      g.fillStyle = "#f8fafc"; g.font = "bold 30px system-ui"; g.textAlign = "right";
      g.fillText("🧮 آلة علمية", r.x + r.w - 22, r.y + 42);
      g.fillStyle = "#a3e635"; g.font = "bold 24px system-ui"; g.textAlign = "left";
      g.fillText(calcAngleMode.toUpperCase() + (calcMode === "comp" ? "" : " " + calcMode.toUpperCase()), r.x + 22, r.y + 42);
      g.fillStyle = "#ecfccb"; g.beginPath();
      g.roundRect(r.x + 18, r.y + 62, r.w - 36, 74, 14); g.fill();
      g.fillStyle = "#172554"; g.font = "34px ui-monospace, Consolas, monospace";
      g.textAlign = "left";
      const expr = $("calcFloatInput").value || "";
      g.fillText(expr.length > 24 ? "…" + expr.slice(-23) : expr, r.x + 34, r.y + 112);
      g.fillStyle = "#a3e635"; g.font = "bold 42px ui-monospace, Consolas, monospace";
      const res = $("calcFloatResult").textContent || "";
      g.fillText(res.length > 22 ? res.slice(0, 22) + "…" : res, r.x + 34, r.y + 192);
      g.fillStyle = "#cbd5e1"; g.font = "24px ui-monospace, Consolas, monospace";
      calcHistory.slice(0, 3).forEach((h, i) => {
        const line = `${h.expr} = ${typeof h.value === "number" ? formatNumber(h.value) : h.value}`;
        g.fillText(line.length > 30 ? line.slice(0, 30) + "…" : line, r.x + 34, r.y + 242 + i * 36);
      });
      // شبكة مفاتيح مصغرة حتى يبدو شكل الآلة كاملًا في الفيديو
      const keysTop = r.y + 360, kw = (r.w - 60) / 5, kh = Math.max(34, (r.h - 390) / 8);
      if (kh > 20) for (let row = 0; row < 8; row++) for (let col = 0; col < 5; col++) {
        g.fillStyle = row === 0 ? "#1e3a8a" : "#334155";
        g.beginPath();
        g.roundRect(r.x + 18 + col * (kw + 6), keysTop + row * (kh + 6), kw, kh, 9);
        g.fill();
      }
      g.restore();
    }
    if (layout.timer) {
      const r = layout.timer;
      g.save(); g.fillStyle = "#1e1b4b";
      g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 32); g.fill();
      g.fillStyle = "#fff"; g.font = "bold 36px system-ui"; g.textAlign = "center";
      g.fillText($("timerBadge").textContent, r.x + r.w / 2, r.y + 44); g.restore();
    }
    if (!$("curtain").hidden) {
      const pct = parseFloat($("curtain").style.height) || 55;
      g.fillStyle = "#7c2d12"; g.fillRect(0, 0, W, H * pct / 100);
    }
    compositeRaf = requestAnimationFrame(drawCompositeFrame);
  }
  function startCompositeStream() {
    compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = canvas.width; compositeCanvas.height = canvas.height;
    drawCompositeFrame();
    return compositeCanvas.captureStream(30);
  }
  function stopComposite() {
    if (compositeRaf) cancelAnimationFrame(compositeRaf);
    compositeRaf = null; compositeCanvas = null;
  }

  /* ---------- تسجيل السبورة ---------- */
  let recorder = null, recChunks = [], recStream = null, recStartedAt = 0, recTick = null, recBytes = 0;
  let recStarting = false, capturedTracks = [];
  function setRecordingControls(busy, active = false) {
    $("recStartBtn").disabled = busy; $("recStopBtn").disabled = !active;
    $("recMode").disabled = busy; $("recMic").disabled = busy;
  }
  function releaseRecording() {
    stopComposite();
    capturedTracks.forEach(t => t.stop()); capturedTracks = [];
    recStream = null; clearInterval(recTick); recTick = null;
    recorder = null; recStarting = false;
    $("recBadge").hidden = true; setRecordingControls(false);
  }
  function stopRecording() {
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }
  $("recStartBtn").onclick = async () => {
    if (recorder || recStarting) return;
    const mode = $("recMode").value, withMic = $("recMic").checked;
    if (typeof MediaRecorder === "undefined" || (mode === "composite" && !canvas.captureStream)) {
      $("recStatus").textContent = "المتصفح ده لا يدعم التسجيل (MediaRecorder). جرّب Chrome أو Edge.";
      return;
    }
    recStarting = true; setRecordingControls(true);
    $("recStatus").textContent = "جاري تجهيز التسجيل…";
    let sharingEnded = false;
    const screenEnded = () => {
      sharingEnded = true;
      if (recorder) stopRecording();
      // An OS Stop Sharing while a mic prompt is outstanding must not retain capture.
      else {
        capturedTracks.forEach(t => t.stop());
        $("recStatus").textContent = "تم إنهاء مشاركة الشاشة قبل بدء التسجيل.";
      }
    };
    try {
      if (mode === "screen") {
        if (!navigator.mediaDevices?.getDisplayMedia)
          throw new Error("مشاركة الشاشة غير مدعومة في هذا المتصفح");
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        capturedTracks.push(...screen.getTracks());
        const display = screen.getVideoTracks()[0];
        if (!display || display.readyState === "ended") throw new Error("تم إنهاء مشاركة الشاشة");
        display.addEventListener("ended", screenEnded, { once: true });
      } else {
        capturedTracks.push(...startCompositeStream().getTracks());
      }
      if (withMic) {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
        capturedTracks.push(...mic.getTracks());
      }
      if (sharingEnded) throw new Error("تم إنهاء مشاركة الشاشة");
      recStream = new MediaStream(capturedTracks);
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
        .find(m => MediaRecorder.isTypeSupported(m));
      recorder = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
      recChunks = []; recBytes = 0;
      let recordingError = "";
      recorder.ondataavailable = e => { if (e.data.size) { recChunks.push(e.data); recBytes += e.data.size; } };
      recorder.onerror = e => {
        recordingError = e.error?.message || "تعذر إكمال التسجيل";
        $("recStatus").textContent = recordingError;
        stopRecording();
      };
      recorder.onstop = () => {
        try {
          const blob = new Blob(recChunks, { type: "video/webm" });
          if (!blob.size) {
            $("recStatus").textContent = recordingError || "انتهى التسجيل من غير فيديو.";
            return;
          }
          const url = URL.createObjectURL(blob);
          download(url, `math-board-lesson-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.webm`);
          setTimeout(() => URL.revokeObjectURL(url), 10000);
          $("recStatus").textContent = `خلص التسجيل ونزل ملف WebM بحجم ${(blob.size / 1048576).toFixed(1)} ميجا ✓` + (recordingError ? " (تسجيل جزئي)" : "");
        } finally { releaseRecording(); }
      };
      recorder.start(1000);
      recStarting = false;
      recStartedAt = Date.now();
      $("recBadge").hidden = false;
      const tick = () => { const el = formatTimer((Date.now() - recStartedAt) / 1000);
        $("recBadge").textContent = `⏺ ${el}`;
        $("recStatus").textContent = `⏺ بيسجل دلوقتي… ${el} · الحجم حتى الآن ${BF ? BF.formatBytes(recBytes) : recBytes + " بايت"} — الإيقاف ينزّل ملف WebM.`; };
      tick(); recTick = setInterval(tick, 500);
      setRecordingControls(true, true);
      $("recStatus").textContent = (mode === "screen"
        ? "بيسجل الشاشة المختارة بالكامل دلوقتي…"
        : "بيسجل المشهد المركّب: السبورة والآلة العلمية والكاميرا والمؤقت…") +
        (withMic ? " مع صوت المايك." : " من غير صوت.");
    } catch (err) {
      $("recStatus").textContent = `تعذر بدء التسجيل: ${err.message}. لو رفضت إذن المايك، شيل علامة الصوت وجرّب تاني.`;
      releaseRecording();
    }
  };
  $("recStopBtn").onclick = stopRecording;

  /* ---------- الكاميرا ---------- */
  let cameraStream = null;
  $("cameraStartBtn").onclick = async () => {
    if (cameraStream) { $("cameraBox").hidden = false; return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      $("cameraStatus").textContent = "المتصفح ده لا يدعم الكاميرا هنا (لازم HTTPS وإذن كاميرا).";
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      $("cameraVideo").srcObject = cameraStream;
      $("cameraBox").hidden = false;
      $("cameraStartBtn").disabled = true; $("cameraStopBtn").disabled = false;
      $("cameraStatus").textContent = "الكاميرا شغالة — اسحب المعاينة لأي مكان، أو خد لقطة على السبورة.";
    } catch (err) {
      $("cameraStatus").textContent = `تعذر تشغيل الكاميرا: ${err.message}. اتأكد من إذن الكاميرا للموقع.`;
    }
  };
  function stopCamera() {
    if (cameraStream) cameraStream.getTracks().forEach(t => t.stop());
    cameraStream = null; $("cameraVideo").srcObject = null;
    $("cameraBox").hidden = true;
    $("cameraStartBtn").disabled = false; $("cameraStopBtn").disabled = true;
    $("cameraStatus").textContent = "الكاميرا واقفة.";
  }
  $("cameraStopBtn").onclick = stopCamera;
  $("cameraHideBtn").onclick = () => { $("cameraBox").hidden = true; };
  $("cameraSnapBtn").onclick = () => {
    const v = $("cameraVideo");
    if (!v.videoWidth) { status("الكاميرا لسه ما جابتش صورة."); return; }
    pushHistory();
    const w = 480, h = w * v.videoHeight / v.videoWidth;
    ctx.save();
    ctx.beginPath(); ctx.roundRect(canvas.width - w - 30, canvas.height - h - 30, w, h, 18); ctx.clip();
    ctx.drawImage(v, canvas.width - w - 30, canvas.height - h - 30, w, h);
    ctx.restore(); save();
    status("اتاخدت لقطة الكاميرا على السبورة ✓");
  };
  $("cameraBox").addEventListener("pointerdown", e => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    const box = $("cameraBox"), wrapRect = wrap.getBoundingClientRect(),
      r = box.getBoundingClientRect();
    const offX = e.clientX - r.left, offY = e.clientY - r.top;
    box.style.insetInlineEnd = "auto"; box.style.bottom = "auto";
    const move = ev => {
      box.style.left = `${Math.max(0, Math.min(wrapRect.width - r.width, ev.clientX - wrapRect.left - offX))}px`;
      box.style.top = `${Math.max(0, Math.min(wrapRect.height - r.height, ev.clientY - wrapRect.top - offY))}px`;
    };
    const up = () => { window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });


  /* ---------- لاسو: نسخ/حذف التحديد ---------- */
  function lassoPath(g) {
    g.beginPath();
    lassoPoints.forEach((q, i) => i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y));
    g.closePath();
  }
  $("lassoCancel").onclick = () => { $("lassoBar").hidden = true;
    if (lassoSnapshot) restore(lassoSnapshot); lassoPoints = []; };
  $("lassoDelete").onclick = () => {
    $("lassoBar").hidden = true;
    const snap = lassoSnapshot, pts = [...lassoPoints];
    withSnapshot(snap, () => { ctx.save(); lassoPoints = pts; lassoPath(ctx);
      ctx.clip(); ctx.fillStyle = boardStyle().bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore(); save(); status("اتحذف تحديد اللاسو."); });
    lassoPoints = [];
  };
  $("lassoCopy").onclick = () => {
    $("lassoBar").hidden = true;
    const snap = lassoSnapshot, pts = [...lassoPoints];
    const img = new Image();
    img.onload = () => {
      blank(); ctx.drawImage(img, 0, 0);
      const off = document.createElement("canvas");
      off.width = canvas.width; off.height = canvas.height;
      const g = off.getContext("2d");
      lassoPoints = pts; lassoPath(g); g.clip(); g.drawImage(img, 0, 0);
      ctx.drawImage(off, 70, 70); save();
      status("اتنسخ تحديد اللاسو بجانب الأصل ✓");
    };
    img.src = snap; lassoPoints = [];
  };

  /* ---------- عرض: ملء شاشة / بورتريه / عدسة / أقلام مفضلة ---------- */
  $("fullscreenBtn").onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() =>
      status("المتصفح رفض ملء الشاشة."));
  };
  $("portraitBtn").onclick = () => {
    pushHistory();
    const snap = canvas.toDataURL();
    const img = new Image();
    img.onload = () => {
      const w = canvas.width, h = canvas.height;
      canvas.width = h; canvas.height = w;
      canvas.style.aspectRatio = `${h}/${w}`;
      blank();
      const scale = Math.min(canvas.width / w, canvas.height / h);
      ctx.drawImage(img, (canvas.width - w * scale) / 2, (canvas.height - h * scale) / 2,
        w * scale, h * scale);
      save();
      status(canvas.height > canvas.width ? "وضع بورتريه ▯" : "وضع أفقي ▭");
    };
    img.src = snap;
  };
  let magnifierOn = false;
  $("magnifierBtn").onclick = () => {
    magnifierOn = !magnifierOn;
    $("magnifier").hidden = !magnifierOn;
    $("magnifierBtn").classList.toggle("active", magnifierOn);
    status(magnifierOn ? "العدسة شغالة — حرّك المؤشر فوق السبورة." : "العدسة واقفة.");
  };
  wrap.addEventListener("pointermove", e => {
    if (!magnifierOn) return;
    const r = canvas.getBoundingClientRect(), mag = $("magnifier");
    const x = e.clientX - r.left, y = e.clientY - r.top;
    mag.style.left = `${Math.min(wrap.clientWidth - 230, Math.max(0, x + 24))}px`;
    mag.style.top = `${Math.max(0, y - 240)}px`;
    const sx = x * canvas.width / r.width, sy = y * canvas.height / r.height;
    const g = mag.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, 220, 220);
    g.drawImage(canvas, sx - 55, sy - 55, 110, 110, 0, 0, 220, 220);
  });
  const FAV_KEY = "math-board-fav-pens-v1";
  function renderFavPens() {
    let favs = [];
    try { favs = JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { favs = []; }
    const box = $("favPens"); box.innerHTML = "";
    favs.slice(0, 6).forEach((f, i) => {
      const b = document.createElement("button");
      b.textContent = `★ قلم ${i + 1}`;
      b.style.borderColor = f.color; b.style.color = f.color;
      b.onclick = () => { color = f.color; width = clampWidth(f.width);
        $("customColor").value = f.color; $("width").value = width;
        $("widthValue").textContent = width;
        status(`اتفعّل القلم المفضل ${i + 1}.`); };
      box.appendChild(b);
    });
  }
  $("favPenSave").onclick = () => {
    let favs = [];
    try { favs = JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch { favs = []; }
    favs.unshift({ color, width });
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs.slice(0, 6))); } catch { /* اختياري */ }
    renderFavPens(); status("اتحفظ القلم الحالي في المفضلة ★");
  };
  renderFavPens();
  $("axesBtn").onclick = () => {
    pushHistory(); style();
    const cx = canvas.width / 2, cy = canvas.height / 2;
    ctx.save(); ctx.strokeStyle = "#475569"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(60, cy); ctx.lineTo(canvas.width - 60, cy);
    ctx.moveTo(cx, 40); ctx.lineTo(cx, canvas.height - 40); ctx.stroke();
    ctx.font = "bold 30px system-ui"; ctx.fillStyle = "#475569";
    for (let x = cx + GRID; x < canvas.width - 60; x += GRID) {
      ctx.beginPath(); ctx.moveTo(x, cy - 9); ctx.lineTo(x, cy + 9); ctx.stroke();
      ctx.fillText(String((x - cx) / GRID), x - 8, cy + 38); }
    for (let x = cx - GRID; x > 60; x -= GRID) {
      ctx.beginPath(); ctx.moveTo(x, cy - 9); ctx.lineTo(x, cy + 9); ctx.stroke();
      ctx.fillText(String((x - cx) / GRID), x - 14, cy + 38); }
    for (let y = cy - GRID; y > 40; y -= GRID) {
      ctx.beginPath(); ctx.moveTo(cx - 9, y); ctx.lineTo(cx + 9, y); ctx.stroke();
      ctx.fillText(String((cy - y) / GRID), cx + 14, y + 8); }
    for (let y = cy + GRID; y < canvas.height - 40; y += GRID) {
      ctx.beginPath(); ctx.moveTo(cx - 9, y); ctx.lineTo(cx + 9, y); ctx.stroke();
      ctx.fillText(String((cy - y) / GRID), cx + 14, y + 8); }
    ctx.fillText("x", canvas.width - 52, cy - 16); ctx.fillText("y", cx + 16, 66);
    ctx.restore(); save(); status("اترسمت محاور الإحداثيات.");
  };

  /* ---------- أدوات تدريس ---------- */
  function drawCenteredTitle(text, y) {
    ctx.save(); ctx.fillStyle = color; ctx.font = "bold 44px system-ui";
    ctx.textAlign = "center"; ctx.fillText(text, canvas.width / 2, y); ctx.restore();
  }
  function drawClock(h, m, hideAnswer) {
    pushHistory();
    const a = BF.clockAngles(h, m), cx = canvas.width / 2, cy = canvas.height / 2, r = 300;
    ctx.save(); style();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill(); ctx.lineWidth = 8; ctx.stroke();
    ctx.fillStyle = color; ctx.font = "bold 44px system-ui"; ctx.textAlign = "center";
    for (let n = 1; n <= 12; n++) {
      const ang = n * Math.PI / 6 - Math.PI / 2;
      ctx.fillText(String(n), cx + Math.cos(ang) * (r - 52), cy + Math.sin(ang) * (r - 52) + 15);
    }
    const hand = (deg, len, w) => { const ang = deg * Math.PI / 180 - Math.PI / 2;
      ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len); ctx.stroke(); };
    hand(a.hourDeg, r * 0.52, 14); hand(a.minuteDeg, r * 0.78, 9);
    dot({ x: cx, y: cy }); ctx.restore();
    drawCenteredTitle(hideAnswer ? "كم الساعة؟" : a.digital, cy + r + 80);
    save();
    $("clockStatus").textContent = hideAnswer
      ? "وقت عشوائي مرسوم والإجابة مخفية — اسأل الطلبة: كم الساعة؟"
      : `الساعة ${a.digital} مرسومة على السبورة.`;
  }
  $("clockDraw").onclick = () => drawClock($("clockH").value, $("clockM").value, false);
  $("clockRandom").onclick = () => {
    const h = 1 + Math.floor(Math.random() * 12), m = Math.floor(Math.random() * 12) * 5;
    $("clockH").value = h; $("clockM").value = m; drawClock(h, m, true);
  };
  $("fracDraw").onclick = () => {
    try {
      const num = Math.round(Number($("fracNum").value)), den = Math.round(Number($("fracDen").value));
      const simple = BF.simplifyFraction(num, den);
      pushHistory(); style();
      const x0 = canvas.width / 2 - 420, y0 = 300, w = 840, h = 110;
      for (let i = 0; i < den; i++) {
        ctx.beginPath(); ctx.rect(x0 + i * w / den, y0, w / den, h);
        if (i < Math.min(num, den)) { ctx.save(); ctx.globalAlpha = .45; ctx.fill(); ctx.restore(); }
        ctx.stroke();
      }
      const cx = canvas.width / 2, cy = 680, r = 170;
      for (let i = 0; i < den; i++) {
        const a1 = -Math.PI / 2 + i * 2 * Math.PI / den, a2 = -Math.PI / 2 + (i + 1) * 2 * Math.PI / den;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a1, a2); ctx.closePath();
        if (i < Math.min(num, den)) { ctx.save(); ctx.globalAlpha = .45; ctx.fill(); ctx.restore(); }
        ctx.stroke();
      }
      drawCenteredTitle(`${num}/${den}` +
        (simple.num !== num || simple.den !== den ? ` = ${simple.num}/${simple.den}` : "") +
        ` = ${formatNumber(simple.value)}`, 220);
      save(); status("اترسم الكسر شريطًا ودائرة.");
    } catch (err) { status(`تعذر رسم الكسر: ${err.message}`); }
  };
  $("wheelSpin").onclick = () => {
    try {
      const items = $("wheelItems").value.split(/\n|,/).map(s => s.trim()).filter(Boolean);
      const pick = BF.spinnerPick(items, Math.random());
      pushHistory(); style();
      const cx = canvas.width / 2, cy = canvas.height / 2, r = 320;
      const cols = ["#f59e0b", "#22c55e", "#3b82f6", "#ef4444", "#a855f7", "#06b6d4", "#ec4899", "#84cc16"];
      items.forEach((item, i) => {
        const a1 = -Math.PI / 2 + i * 2 * Math.PI / items.length;
        const a2 = -Math.PI / 2 + (i + 1) * 2 * Math.PI / items.length;
        ctx.save(); ctx.fillStyle = cols[i % cols.length];
        ctx.globalAlpha = i === pick.index ? 1 : .45;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a1, a2); ctx.closePath();
        ctx.fill(); ctx.restore();
        const mid = (a1 + a2) / 2;
        ctx.save(); ctx.fillStyle = "#111827"; ctx.font = "bold 34px system-ui";
        ctx.textAlign = "center";
        ctx.fillText(item, cx + Math.cos(mid) * r * .62, cy + Math.sin(mid) * r * .62);
        ctx.restore();
      });
      drawCenteredTitle(`النتيجة: ${pick.item}`, cy + r + 76);
      save();
      $("wheelStatus").textContent = `العجلة اختارت: ${pick.item}`;
    } catch (err) { $("wheelStatus").textContent = err.message; }
  };
  $("diceBtn").onclick = () => {
    const v = 1 + Math.floor(Math.random() * 6);
    pushHistory();
    const cx = canvas.width / 2, cy = canvas.height / 2, s = 260;
    ctx.save(); ctx.fillStyle = "#fff"; ctx.strokeStyle = color; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.roundRect(cx - s / 2, cy - s / 2, s, s, 36); ctx.fill(); ctx.stroke();
    const spots = { 1: [[0,0]], 2: [[-1,-1],[1,1]], 3: [[-1,-1],[0,0],[1,1]],
      4: [[-1,-1],[1,-1],[-1,1],[1,1]], 5: [[-1,-1],[1,-1],[0,0],[-1,1],[1,1]],
      6: [[-1,-1],[1,-1],[-1,0],[1,0],[-1,1],[1,1]] }[v];
    ctx.fillStyle = color;
    spots.forEach(([dx, dy]) => { ctx.beginPath();
      ctx.arc(cx + dx * 72, cy + dy * 72, 27, 0, Math.PI * 2); ctx.fill(); });
    ctx.restore(); save();
    $("wheelStatus").textContent = `النرد طلع: ${v}`;
  };
  const parseNums = text => String(text).split(/[\s,،]+/).map(Number).filter(Number.isFinite);
  $("balanceDraw").onclick = () => {
    const left = parseNums($("balanceL").value), right = parseNums($("balanceR").value);
    const b = BF.balanceCompare(left, right);
    pushHistory(); style();
    const cx = canvas.width / 2, cy = 430, tilt = b.tilt * 0.13;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(tilt);
    ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(-430, 0); ctx.lineTo(430, 0); ctx.stroke();
    [-430, 430].forEach(x => { ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 95, 150);
      ctx.moveTo(x, 0); ctx.lineTo(x + 95, 150); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, 150, 105, 0, Math.PI); ctx.stroke(); });
    ctx.restore();
    ctx.save(); style(); ctx.lineWidth = 12;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + 300); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx - 170, cy + 310); ctx.lineTo(cx + 170, cy + 310); ctx.stroke();
    ctx.restore();
    label(left.join(" + ") || "0", cx - 430, cy + 90);
    label(right.join(" + ") || "0", cx + 430, cy + 90);
    drawCenteredTitle(`${b.left} ${b.sign} ${b.right}`, 240);
    save(); status(`الميزان: ${b.left} ${b.sign} ${b.right}`);
  };
  $("placeDraw").onclick = () => {
    const n = Math.abs(Math.round(Number($("placeNum").value) || 0));
    const parts = BF.placeValueParts(n);
    pushHistory();
    drawCenteredTitle(String(n), 220);
    const cols = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#06b6d4", "#ec4899"];
    const boxW = Math.min(230, 1300 / Math.max(1, parts.length));
    let x = canvas.width / 2 - boxW * parts.length / 2;
    parts.forEach((part, i) => {
      ctx.save();
      ctx.fillStyle = cols[i % cols.length]; ctx.globalAlpha = .2;
      ctx.beginPath(); ctx.roundRect(x + 6, 300, boxW - 12, 300, 18); ctx.fill();
      ctx.globalAlpha = 1; ctx.strokeStyle = cols[i % cols.length]; ctx.lineWidth = 5; ctx.stroke();
      ctx.fillStyle = "#172554"; ctx.textAlign = "center";
      ctx.font = "bold 92px system-ui"; ctx.fillText(String(part.digit), x + boxW / 2, 430);
      ctx.font = "bold 30px system-ui"; ctx.fillText(part.place, x + boxW / 2, 500);
      ctx.font = "26px system-ui"; ctx.fillText(String(part.value), x + boxW / 2, 552);
      ctx.restore(); x += boxW;
    });
    drawCenteredTitle(parts.filter(p => p.value).map(p => p.value).join(" + ") || "0", 700);
    save(); status("اتعرضت القيمة المكانية على السبورة.");
  };
  $("statsDraw").onclick = () => {
    try {
      const values = parseNums($("statsInput").value);
      const st = BF.statsSummary(values);
      pushHistory();
      drawCenteredTitle(`الأرقام: ${values.join(" ، ")}`, 240);
      const rows = [["العدد", st.count], ["المجموع", st.sum],
        ["المتوسط", formatNumber(st.mean)], ["الوسيط", formatNumber(st.median)],
        ["المنوال", st.mode.length ? st.mode.join(" ، ") : "لا يوجد"],
        ["الأصغر", st.min], ["الأكبر", st.max], ["المدى", st.range]];
      rows.forEach(([k, v], i) => {
        label(`${k} = ${v}`, canvas.width / 2 + (i % 2 ? -330 : 330), 370 + Math.floor(i / 2) * 105);
      });
      save();
      $("statsStatus").textContent =
        `المتوسط ${formatNumber(st.mean)}، الوسيط ${formatNumber(st.median)}، المدى ${st.range}.`;
    } catch (err) { $("statsStatus").textContent = err.message; }
  };
  $("tableDraw").onclick = () => {
    const g = BF.tableGeometry($("tableRows").value, $("tableCols").value);
    pushHistory(); style();
    const x0 = canvas.width / 2 - g.width / 2, y0 = canvas.height / 2 - g.height / 2;
    ctx.save(); ctx.lineWidth = 4;
    for (let r = 0; r <= g.rows; r++) { ctx.beginPath();
      ctx.moveTo(x0, y0 + r * g.cellH); ctx.lineTo(x0 + g.width, y0 + r * g.cellH); ctx.stroke(); }
    for (let c = 0; c <= g.cols; c++) { ctx.beginPath();
      ctx.moveTo(x0 + c * g.cellW, y0); ctx.lineTo(x0 + c * g.cellW, y0 + g.height); ctx.stroke(); }
    ctx.globalAlpha = .14; ctx.fillRect(x0, y0, g.width, g.cellH); ctx.restore();
    save(); status(`اترسم جدول ${g.rows}×${g.cols}.`);
  };
  $("memoAdd").onclick = () => {
    save();
    const off = document.createElement("canvas");
    off.width = 1240; off.height = 1754; // A4 portrait ratio
    const g = off.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, off.width, off.height);
    g.strokeStyle = "#c7d2fe"; g.lineWidth = 2;
    for (let y = 300; y < off.height - 90; y += 72) {
      g.beginPath(); g.moveTo(90, y); g.lineTo(off.width - 90, y); g.stroke(); }
    g.fillStyle = "#312e81"; g.textAlign = "center";
    g.font = "bold 54px system-ui";
    g.fillText($("memoTitle").value || "ورقة عمل", off.width / 2, 120);
    g.font = "30px system-ui"; g.fillStyle = "#64748b";
    g.fillText(new Date().toLocaleDateString("ar-EG"), off.width / 2, 185);
    g.textAlign = "right"; g.fillText("الاسم: ____________________", off.width - 90, 245);
    const page = createPage();
    // تُعرض المذكرة داخل صفحة السبورة الحالية الأبعاد مع الحفاظ على نسبتها
    const board = document.createElement("canvas");
    board.width = canvas.width; board.height = canvas.height;
    const bg = board.getContext("2d");
    bg.fillStyle = "#fff"; bg.fillRect(0, 0, board.width, board.height);
    const scale = Math.min(board.width / off.width, board.height / off.height);
    bg.drawImage(off, (board.width - off.width * scale) / 2,
      (board.height - off.height * scale) / 2, off.width * scale, off.height * scale);
    page.image = board.toDataURL("image/png");
    pages.push(page); current = pages.length - 1;
    renderPage(); setTimeout(save, 80);
    status("اتضافت صفحة مذكرة A4 جديدة.");
  };


  /* ---------- آلة علمية عائمة أصلية: SHIFT/ALPHA وأوضاع وذاكرة ---------- */
  let calcShift = false, calcAlpha = false;
  const FLOAT_KEYS = [
    // [عادي, SHIFT, ALPHA, صنف]
    ["sin(", "asin(", "A", "fn"], ["cos(", "acos(", "B", "fn"], ["tan(", "atan(", "C", "fn"],
    ["ln(", "exp(", "D", "fn"], ["log(", "10^(", "E", "fn"],
    ["√", "cbrt(", "F", "fn"], ["x²", "x³", "X", "fn"], ["x^y", "root(", "Y", "fn"],
    ["1/x", "abs(", "M", "fn"], ["n!", "gamma(", "Ans", "fn"],
    ["(", "ncr(", "a/b", ""], [")", "npr(", "EXP", ""], ["π", "e", "i", "fn"],
    ["⌫", "AC", "⌫", "clear"], ["AC", "AC", "AC", "clear"],
    ["7", "sinh(", "7", ""], ["8", "cosh(", "8", ""], ["9", "tanh(", "9", ""],
    ["÷", "mod(", "÷", "fn"], ["%", "gcd(", "%", "fn"],
    ["4", "log2(", "4", ""], ["5", "logb(", "5", ""], ["6", "lcm(", "6", ""],
    ["×", "polr(", "×", "fn"], ["−", "polt(", "−", "fn"],
    ["1", "recx(", "1", ""], ["2", "recy(", "2", ""], ["3", "ran", "3", ""],
    ["+", "∫", "+", "fn"], ["=", "SOLVE", "=", "eq"],
    ["0", "d/dx", "0", ""], [".", "Σ", ".", ""], ["a/b", "S⇔D", "a/b", "fn"],
    ["EXP", "ENG", "EXP", "fn"], ["±", "±", "±", "fn"],
  ];
  function insertCalcAt(input, text) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    setCalcExpr(input.value.slice(0, start) + text + input.value.slice(end));
    input.focus(); input.setSelectionRange(start + text.length, start + text.length);
  }
  function calcInsert(text) { insertCalcAt($("calcFloatInput"), text); }
  function calcBackspace() {
    const input = $("calcFloatInput"), value = input.value;
    const start = input.selectionStart ?? value.length, end = input.selectionEnd ?? value.length;
    const from = start === end ? Math.max(0, start - 1) : start;
    setCalcExpr(value.slice(0, from) + value.slice(end));
    input.focus(); input.setSelectionRange(from, from);
  }
  function calcKeyAction(labelText) {
    const v = $("calcFloatInput").value;
    const map = { "√": "sqrt(", "x^y": "^",
      "n!": "!", "÷": "/", "×": "*", "−": "-", "a/b": "/", "EXP": "*10^(",
      "π": "pi", "Ans": "ans" };
    if (labelText === "=") calculate();
    else if (labelText === "SOLVE") calcSolveNumeric();
    else if (labelText === "AC") setCalcExpr("");
    else if (labelText === "⌫") calcBackspace();
    else if (labelText === "S⇔D") toggleCalcFraction();
    else if (labelText === "ENG") toggleCalcEng();
    else if (labelText === "∫") calcIntegralPrompt();
    else if (labelText === "d/dx") calcDerivativePrompt();
    else if (labelText === "Σ") calcSumPrompt();
    else if (labelText === "±") { setCalcExpr(v.startsWith("-") ? v.slice(1) : "-" + v); updateCalcNatural(); }
    else if (labelText === "x²" || labelText === "x³") {
      const power = labelText === "x²" ? 2 : 3;
      if (v.trim()) { setCalcExpr(`(${v})^${power}`); $("calcFloatInput").focus(); }
      else status("أدخل تعبيرًا أولًا.");
    } else if (labelText === "1/x") {
      if (v.trim()) { setCalcExpr(`1/(${v})`); $("calcFloatInput").focus(); }
      else calcInsert("1/(");
    } else calcInsert(map[labelText] || labelText);
    if (calcShift || calcAlpha) { calcShift = calcAlpha = false; renderCalcKeys(); }
  }
  function renderCalcKeys() {
    const box = $("calcFloatKeys"); box.innerHTML = "";
    $("calcShiftBtn").setAttribute("aria-pressed", String(calcShift));
    $("calcAlphaBtn").setAttribute("aria-pressed", String(calcAlpha));
    $("calcShiftBtn").classList.toggle("active", calcShift);
    $("calcAlphaBtn").classList.toggle("active", calcAlpha);
    FLOAT_KEYS.forEach(([normal, shift, alpha, cls]) => {
      const labelText = calcAlpha ? alpha : calcShift ? shift : normal;
      const b = document.createElement("button");
      b.textContent = labelText; b.className = cls; b.type = "button";
      b.onclick = () => calcKeyAction(labelText);
      box.appendChild(b);
    });
  }
  $("calcShiftBtn").onclick = () => { calcShift = !calcShift; calcAlpha = false; renderCalcKeys(); };
  $("calcAlphaBtn").onclick = () => { calcAlpha = !calcAlpha; calcShift = false; renderCalcKeys(); };
  function toggleCalcFraction() {
    if (!window.SciCalc) { status("محرك الآلة العلمية غير متاح. أعد تحميل الصفحة."); return; }
    if (lastDisplayedNumber === null) { status("احسب نتيجة عددية أولًا ثم بدّل كسر/عشري"); return; }
    calcFracShown = !calcFracShown;
    const value = lastDisplayedNumber;
    const f = window.SciCalc.toFraction(value);
    showCalcResult(calcFracShown ? `${f.text}  (${f.mixed})` : formatNumber(value), value);
  }
  $("calcFracBtn").onclick = toggleCalcFraction;
  function toggleCalcEng() {
    if (lastDisplayedNumber === null) { status("احسب نتيجة عددية أولًا ثم حوّل لصيغة هندسية"); return; }
    const value = lastDisplayedNumber;
    const exp = Math.floor(Math.log10(Math.abs(value) || 1) / 3) * 3;
    showCalcResult(`${formatNumber(value / 10 ** exp)}×10^${exp}`, value);
  }
  function calcPromptNumber(msg, def) {
    const raw = prompt(msg, def);
    if (raw === null) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) { status("قيمة غير صالحة"); return null; }
    return n;
  }
  function calcSolveNumeric() {
    const guess = calcPromptNumber("حل f(x)=0 عدديًا — قيمة ابتدائية لـ x:", "0");
    if (guess === null) return;
    try {
      const root = window.SciCalc.solveNumeric($("calcFloatInput").value, guess, calcEnv());
      showCalcResult(`x = ${formatNumber(root)}`, root);
    } catch (err) { showCalcError(err.message); }
  }
  function calcDerivativePrompt() {
    const x = calcPromptNumber("المشتقة العددية عند x =", "0");
    if (x === null) return;
    try {
      const v = window.SciCalc.numericDerivative($("calcFloatInput").value, x, calcEnv());
      showCalcResult(`f'(${x}) = ${formatNumber(v)}`, v);
    } catch (err) { showCalcError(err.message); }
  }
  function calcIntegralPrompt() {
    const a = calcPromptNumber("تكامل محدد من a =", "0"); if (a === null) return;
    const b = calcPromptNumber("إلى b =", "1"); if (b === null) return;
    try {
      const v = window.SciCalc.numericIntegral($("calcFloatInput").value, a, b, calcEnv());
      showCalcResult(`∫ = ${formatNumber(v)}`, v);
    } catch (err) { showCalcError(err.message); }
  }
  function calcSumPrompt() {
    const a = calcPromptNumber("مجموع Σ من x =", "1"); if (a === null) return;
    const b = calcPromptNumber("إلى x =", "10"); if (b === null) return;
    try {
      const v = window.SciCalc.numericSum($("calcFloatInput").value, a, b, calcEnv());
      showCalcResult(`Σ = ${formatNumber(v)}`, v);
    } catch (err) { showCalcError(err.message); }
  }
  /* Worker runs the optional exact symbolic engine outside the UI thread. */
  let exactWorker = null, nextExactId = 0;
  const exactPending = new Map();
  function resetExactWorker(message) {
    if (exactWorker) exactWorker.terminate();
    exactWorker = null;
    for (const p of exactPending.values()) { clearTimeout(p.timer); p.reject(new Error(message)); }
    exactPending.clear();
  }
  function ensureExactWorker() {
    if (exactWorker) return exactWorker;
    if (typeof Worker !== "function") throw new Error("المتصفح لا يدعم عامل الحساب الرمزي.");
    exactWorker = new Worker("calculator-exact.js");
    exactWorker.addEventListener("message", ({ data }) => {
      const pending = exactPending.get(data.id); if (!pending) return;
      clearTimeout(pending.timer); exactPending.delete(data.id);
      if (data.error) pending.reject(new Error(data.error)); else pending.resolve(data.result);
    });
    exactWorker.addEventListener("error", () => resetExactWorker("تعذر تشغيل محرك التبسيط الدقيق."));
    return exactWorker;
  }
  function runExact(expression, operation) {
    const worker = ensureExactWorker();
    return new Promise((resolve, reject) => {
      const id = ++nextExactId;
      const timer = setTimeout(() => resetExactWorker("تجاوز الحساب الوقت المسموح؛ جرّب تعبيرًا أبسط."), 3500);
      exactPending.set(id, { timer, resolve, reject });
      worker.postMessage({ id, expression, operation });
    });
  }
  // Preload while the page is connected; no external script or cloud computation.
  try { ensureExactWorker(); } catch {}

  /* لوحات الأوضاع */
  function calcModeOut(text, numeric) {
    const out = $("calcModeOut");
    if (out) out.textContent = text;
    if (text.startsWith("خطأ:")) {
      showCalcError(text.slice(5).trim()); return;
    }
    calcFracShown = false;
    lastResultText = text; lastCalcBoardText = text;
    lastDisplayedNumber = typeof numeric === "number" && Number.isFinite(numeric) ? numeric : null;
    if (lastDisplayedNumber !== null) lastResult = lastDisplayedNumber;
    $("calcFloatResult").textContent = lastDisplayedNumber !== null ? `= ${formatNumber(numeric)}` : text.split("\n")[0];
    $("calcResult").textContent = $("calcFloatResult").textContent;
  }
  function renderCalcModePanel() {
    const panel = $("calcModePanel"); if (!panel) return;
    const SC = window.SciCalc;
    const ta = (id, val, rows = 3) =>
      `<textarea id="${id}" dir="ltr" rows="${rows}" spellcheck="false">${val}</textarea>`;
    const EXT = window.SciCalcExtended;
    if (!SC && !["comp", "ineq", "ratio", "dist", "exact"].includes(calcMode)) {
      panel.textContent = "لم يُحمّل محرك الآلة العلمية. أعد تحميل الصفحة؛ الحساب الأساسي لا يزال متاحًا.";
      return;
    }
    if (!EXT && ["ineq", "ratio", "dist"].includes(calcMode)) {
      panel.textContent = "لم يُحمّل محرك الأوضاع الإضافية. أعد تحميل الصفحة.";
      return;
    }
    if (calcMode === "comp") {
      panel.innerHTML = SC ? `<p class="mini">وضع الحساب: SHIFT للدوال العكسية، ALPHA للمتغيرات A–Y، وS⇔D للكسر/العشري.</p>`
        : `<p class="mini">الحساب الأساسي متاح؛ محرك الآلة العلمية لم يُحمّل. أعد تحميل الصفحة لتشغيل جميع المزايا.</p>`;
    } else if (calcMode === "cmplx") {
      panel.innerHTML = `<p class="mini">استخدم i في التعبير، مثل (1+2i)(3−4i). الناتج يظهر جبريًا وقطبيًا ∠.</p>
        <div class="row"><button data-cfn="conj(">conj</button><button data-cfn="arg(">arg</button>
        <button data-cfn="abs(">abs</button><button data-cfn="re(">Re</button><button data-cfn="im(">Im</button></div>`;
      panel.querySelectorAll("[data-cfn]").forEach(b => b.onclick = () => calcInsert(b.dataset.cfn));
    } else if (calcMode === "stat") {
      panel.innerHTML = `<label>بيانات: رقم في كل سطر، أو أزواج x,y للانحدار${ta("statData", "2\n4\n4\n4\n5\n5\n7\n9", 4)}</label>
        <div class="row"><button id="statCalcBtn" class="primary">احسب الإحصاء</button>
        <button id="statRegBtn">انحدار خطي</button></div>
        <label>احتمال طبيعي P(Z≤z) عند z <input id="statZ" type="number" step="0.01" value="1.96"></label>
        <button id="statNormBtn">احسب الاحتمال</button><pre id="calcModeOut" dir="ltr"></pre>`;
      $("statCalcBtn").onclick = () => { try {
        const st = SC.statsCalc(SC.parseDataList($("statData").value).values);
        calcModeOut(`n=${st.n}  Σx=${SC.sciFormat(st.sum)}  Σx²=${SC.sciFormat(st.sumsq)}\n` +
          `mean=${SC.sciFormat(st.mean)}  median=${SC.sciFormat(st.median)}  mode=${st.mode.join(",") || "—"}\n` +
          `σ=${SC.sciFormat(st.sdPop)}  s=${SC.sciFormat(st.sdSample)}  min=${st.min}  max=${st.max}\n` +
          `Q1=${SC.sciFormat(st.q1)}  Q3=${SC.sciFormat(st.q3)}`, st.mean);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
      $("statRegBtn").onclick = () => { try {
        const reg = SC.regressionCalc(SC.parseDataList($("statData").value).pairs);
        calcModeOut(`y = ${SC.sciFormat(reg.a)} + ${SC.sciFormat(reg.b)}x\nr = ${SC.sciFormat(reg.r)}`, reg.b);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
      $("statNormBtn").onclick = () => {
        const z = Number($("statZ").value);
        calcModeOut(`P(Z≤${z}) = ${SC.sciFormat(SC.normalCdf(z))}`, SC.normalCdf(z));
      };
    } else if (calcMode === "eqn") {
      panel.innerHTML = `<label>النوع <select id="eqnType">
          <option value="quad">تربيعية ax²+bx+c=0</option>
          <option value="cubic">تكعيبية ax³+bx²+cx+d=0</option>
          <option value="lin2">خطية مجهولان</option>
          <option value="lin3">خطية 3 مجاهيل</option></select></label>
        <label>المعاملات (سطر لكل معادلة، أرقام مفصولة بمسافة)${ta("eqnData", "1 -5 6", 3)}</label>
        <button id="eqnSolveBtn" class="primary wide">حل</button><pre id="calcModeOut" dir="ltr"></pre>`;
      const defaults = { quad: "1 -5 6", cubic: "1 -6 11 -6", lin2: "2 1 5\n1 -1 1",
        lin3: "1 1 1 6\n2 -1 1 3\n1 2 -1 2" };
      $("eqnType").onchange = e => { $("eqnData").value = defaults[e.target.value]; };
      $("eqnSolveBtn").onclick = () => { try {
        const rows = $("eqnData").value.split(/\n/).filter(r => r.trim())
          .map(r => r.trim().split(/[ ,\t]+/).map(Number));
        const type = $("eqnType").value; let out;
        if (type === "quad") out = SC.solveQuadratic(...rows[0])
          .map((r, i) => `x${i + 1} = ${SC.sciFormatComplex(r)}`).join("\n");
        else if (type === "cubic") out = SC.solveCubic(...rows[0])
          .map((r, i) => `x${i + 1} = ${SC.sciFormatComplex(r)}`).join("\n");
        else {
          const sol = SC.solveLinearSystem(rows.map(r => r.slice(0, -1)), rows.map(r => r[r.length - 1]));
          out = sol.map((v, i) => `${"xyz"[i]} = ${SC.sciFormat(v)}`).join("\n");
        }
        calcModeOut(out);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
    } else if (calcMode === "ineq") {
      panel.innerHTML = `<p class="mini">حل المعادلة المتباينة حتى الدرجة الثانية: ax² + bx + c مقارنة بالصفر. ضع a = 0 للمتباينة الخطية.</p>
        <div class="calc-param-grid"><label>a<input id="ineqA" dir="ltr" inputmode="decimal" value="1"></label>
          <label>b<input id="ineqB" dir="ltr" inputmode="decimal" value="-5"></label>
          <label>c<input id="ineqC" dir="ltr" inputmode="decimal" value="6"></label></div>
        <label>العلاقة مع الصفر<select id="ineqRel"><option value="&lt;">&lt; 0</option><option value="&lt;=">≤ 0</option>
          <option value="&gt;">&gt; 0</option><option value="&gt;=">≥ 0</option></select></label>
        <button type="button" id="ineqSolve" class="primary wide">حل المتباينة</button>
        <pre id="calcModeOut" dir="ltr" role="status" aria-live="polite"></pre>`;
      $("ineqSolve").onclick = () => { try {
        const r = EXT.solveInequality($("ineqA").value, $("ineqB").value, $("ineqC").value, $("ineqRel").value);
        calcModeOut(`x ∈ ${EXT.inequalityText(r)}` + (r.roots.length ? `\nالجذور: ${r.roots.map(formatNumber).join(", ")}` : ""));
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
    } else if (calcMode === "ratio") {
      panel.innerHTML = `<p class="mini">التناسب a : b = c : d. اترك خانة واحدة فارغة لحلها، أو أدخل الأربع للتحقق من التناسب.</p>
        <div class="calc-param-grid calc-ratio-grid"><label>a<input id="ratioA" dir="ltr" inputmode="decimal" value="2"></label>
          <label>b<input id="ratioB" dir="ltr" inputmode="decimal" value="3"></label>
          <label>c<input id="ratioC" dir="ltr" inputmode="decimal" value="6"></label>
          <label>d<input id="ratioD" dir="ltr" inputmode="decimal" placeholder="?"></label></div>
        <div class="row"><button type="button" id="ratioSolve" class="primary">حل / تحقق</button>
          <button type="button" id="ratioReduce">بسّط a : b</button></div>
        <pre id="calcModeOut" dir="ltr" role="status" aria-live="polite"></pre>`;
      $("ratioSolve").onclick = () => { try {
        const r = EXT.solveRatio(["ratioA","ratioB","ratioC","ratioD"].map(id => $(id).value));
        const approx = r.kind === "value" && r.exact.includes("/") && Number.isFinite(r.approx)
          ? ` ≈ ${formatNumber(r.approx)}` : "";
        calcModeOut(r.text + approx, r.kind === "value" ? r.approx : null);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
      $("ratioReduce").onclick = () => { try {
        const r = EXT.reduceRatio($("ratioA").value, $("ratioB").value);
        calcModeOut(r.text, r.approx);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
    } else if (calcMode === "dist") {
      panel.innerHTML = `<label>التوزيع<select id="distType">
          <option value="normal">طبيعي (Normal)</option><option value="binomial">ثنائي الحدين (Binomial)</option>
          <option value="poisson">بواسون (Poisson)</option></select></label>
        <div id="distNormal" class="calc-param-grid"><label>μ المتوسط<input id="distMean" dir="ltr" inputmode="decimal" value="0"></label>
          <label>σ الانحراف<input id="distSd" dir="ltr" inputmode="decimal" value="1"></label></div>
        <div id="distBinomial" class="calc-param-grid" hidden><label>n عدد التجارب<input id="distN" dir="ltr" inputmode="numeric" value="10"></label>
          <label>p احتمال النجاح<input id="distP" dir="ltr" inputmode="decimal" value="0.5"></label></div>
        <div id="distPoisson" class="calc-param-grid" hidden><label>λ المعدل<input id="distLambda" dir="ltr" inputmode="decimal" value="3"></label></div>
        <label>العملية<select id="distOperation"><option value="le">P(X ≤ x)</option><option value="ge">P(X ≥ x)</option>
          <option value="range">P(x ≤ X ≤ b)</option><option value="pdf">f(x) الكثافة</option></select></label>
        <div class="calc-param-grid"><label>x<input id="distX" dir="ltr" inputmode="decimal" value="1.96"></label>
          <label id="distEndWrap" hidden>b<input id="distEnd" dir="ltr" inputmode="decimal" value="2"></label></div>
        <button type="button" id="distCalc" class="primary wide">احسب الاحتمال</button>
        <pre id="calcModeOut" dir="ltr" role="status" aria-live="polite"></pre>`;
      function updateDistFields(resetX) {
        const kind = $("distType").value, op = $("distOperation"), continuous = kind === "normal";
        $("distNormal").hidden = !continuous; $("distBinomial").hidden = kind !== "binomial";
        $("distPoisson").hidden = kind !== "poisson";
        const exact = op.options[3]; exact.value = continuous ? "pdf" : "pmf";
        exact.textContent = continuous ? "f(x) الكثافة" : "P(X = x)";
        $("distEndWrap").hidden = op.value !== "range";
        if (resetX) { $("distX").value = continuous ? "1.96" : kind === "binomial" ? "5" : "2";
          $("distEnd").value = continuous ? "2" : kind === "binomial" ? "6" : "3"; }
        $("distX").inputMode = $("distEnd").inputMode = continuous ? "decimal" : "numeric";
      }
      $("distType").onchange = () => updateDistFields(true);
      $("distOperation").onchange = () => updateDistFields(false);
      $("distCalc").onclick = () => { try {
        const kind = $("distType").value, operation = $("distOperation").value;
        const x = $("distX").value, end = $("distEnd").value;
        const args = { x, end, operation };
        const p = kind === "normal" ? EXT.normalProbability({...args, mean:$("distMean").value, sd:$("distSd").value})
          : kind === "binomial" ? EXT.binomialProbability({...args, n:$("distN").value, p:$("distP").value})
          : EXT.poissonProbability({...args, lambda:$("distLambda").value});
        const notation = ({ le: `P(X ≤ ${x})`, ge: `P(X ≥ ${x})`,
          range: `P(${x} ≤ X ≤ ${end})`, pmf: `P(X = ${x})`, pdf: `f(${x})` })[operation];
        calcModeOut(`${notation} = ${formatNumber(p)}` + (operation === "pdf" ? "" : `\n${formatNumber(p * 100)} %`), p);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
      updateDistFields(false);
    } else if (calcMode === "exact") {
      panel.innerHTML = `<p class="mini">حساب رمزي دقيق محلي: كسور وجذور وπ وتعبيرات x وy. الزوايا هنا بالراديان؛ راجع مجال التعريف قبل استخدام ناتج التحليل أو التبسيط.</p>
        <label>التعبير <input id="exactExpr" dir="ltr" value="sqrt(18)+sqrt(8)" spellcheck="false"></label>
        <label>العملية<select id="exactOperation"><option value="simplify">تبسيط</option>
          <option value="expand">توسيع</option><option value="factor">تحليل لعوامل</option>
          <option value="derivative">مشتقة رمزية بالنسبة إلى x</option></select></label>
        <button type="button" id="exactCalc" class="primary wide">احسب بدقة</button>
        <div id="exactPreview" dir="ltr" aria-live="polite" hidden></div>
        <pre id="calcModeOut" dir="ltr" role="status" aria-live="polite"></pre>`;
      const exactButton = $("exactCalc");
      exactButton.onclick = async () => {
        const revision = ++calcRevision, expression = $("exactExpr").value, operation = $("exactOperation").value;
        exactButton.disabled = true; $("calcModeOut").textContent = "جارٍ الحساب…";
        try {
          const result = await runExact(expression, operation);
          if (revision !== calcRevision || calcMode !== "exact") return;
          calcModeOut(result.display);
          const preview = $("exactPreview");
          if (window.katex && preview) {
            try { window.katex.render(result.latex, preview, { throwOnError: false, trust: false });
              preview.hidden = false; } catch {}
          }
        } catch (err) {
          if (revision === calcRevision && calcMode === "exact") calcModeOut(`خطأ: ${err.message}`);
        } finally { exactButton.disabled = false; }
      };
    } else if (calcMode === "matrix") {
      panel.innerHTML = `<label>المصفوفة A (حتى 8×8، صف في كل سطر)${ta("matA", "1 2\n3 4", 3)}</label>
        <label>المصفوفة B${ta("matB", "5 6\n7 8", 3)}</label>
        <div class="row wrap"><button data-mop="add">A+B</button><button data-mop="sub">A−B</button>
        <button data-mop="mul">A×B</button><button data-mop="det">det A</button>
        <button data-mop="inv">A⁻¹</button><button data-mop="tr">Aᵀ</button><button data-mop="rank">rank A</button></div>
        <pre id="calcModeOut" dir="ltr"></pre>`;
      panel.querySelectorAll("[data-mop]").forEach(b => b.onclick = () => { try {
        const op = b.dataset.mop, A = SC.parseMatrix($("matA").value);
        const B = ["add", "sub", "mul"].includes(op) ? SC.parseMatrix($("matB").value) : null;
        if (op === "det") { const value = SC.matDet(A); calcModeOut(`det A = ${SC.sciFormat(value)}`, value); }
        else if (op === "rank") { const value = SC.matRank(A); calcModeOut(`rank A = ${value}`, value); }
        else calcModeOut(SC.formatMatrix(op === "add" ? SC.matAdd(A, B) :
          op === "sub" ? SC.matAdd(A, B, -1) : op === "mul" ? SC.matMul(A, B) :
          op === "inv" ? SC.matInverse(A) : SC.matTranspose(A)));
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } });
    } else if (calcMode === "vector") {
      panel.innerHTML = `<label>المتجه A <input id="vecA" dir="ltr" value="1,2,3"></label>
        <label>المتجه B <input id="vecB" dir="ltr" value="4,5,6"></label>
        <button id="vecCalcBtn" class="primary wide">احسب</button><pre id="calcModeOut" dir="ltr"></pre>`;
      $("vecCalcBtn").onclick = () => { try {
        const parse = id => $(id).value.split(/[ ,]+/).filter(Boolean).map(Number);
        const v = SC.vecOps(parse("vecA"), parse("vecB"));
        calcModeOut(`A·B = ${SC.sciFormat(v.dot)}\nA×B = (${v.cross.map(SC.sciFormat).join(", ")})\n` +
          `|A| = ${SC.sciFormat(v.normA)}  |B| = ${SC.sciFormat(v.normB)}\n` +
          `angle = ${SC.sciFormat(v.angleDeg)}°\nA+B = (${v.add.join(", ")})`, v.dot);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
    } else if (calcMode === "table") {
      panel.innerHTML = `<label>f(x) = <input id="tblExpr" dir="ltr" value="x^2-2x"></label>
        <div class="row"><label>من <input id="tblStart" type="number" value="-2"></label>
        <label>إلى <input id="tblEnd" type="number" value="3"></label>
        <label>خطوة <input id="tblStep" type="number" value="1" step="0.5"></label></div>
        <button id="tblBtn" class="primary wide">ولّد الجدول</button><pre id="calcModeOut" dir="ltr"></pre>`;
      $("tblBtn").onclick = () => { try {
        const rows = SC.functionTable($("tblExpr").value, $("tblStart").value,
          $("tblEnd").value, $("tblStep").value, calcEnv());
        calcModeOut(rows.map(r => `x=${SC.sciFormat(r.x)}\tf=${Number.isFinite(r.y) ? SC.sciFormat(r.y) : "—"}`).join("\n"));
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
    } else if (calcMode === "base") {
      panel.innerHTML = `<label>القيمة <input id="baseVal" dir="ltr" value="FF"></label>
        <div class="row"><label>من أساس <select id="baseFrom">
          <option value="2">ثنائي</option><option value="8">ثماني</option>
          <option value="10">عشري</option><option value="16" selected>ست عشري</option></select></label>
        <label>إلى <select id="baseTo"><option value="2">ثنائي</option><option value="8">ثماني</option>
          <option value="10" selected>عشري</option><option value="16">ست عشري</option></select></label></div>
        <button id="baseBtn" class="primary wide">حوّل</button>
        <div class="row"><button data-bop="and">AND</button><button data-bop="or">OR</button>
        <button data-bop="xor">XOR</button><button data-bop="not">NOT</button></div>
        <p class="mini">العمليات المنطقية بين القيمة وAns.</p><pre id="calcModeOut" dir="ltr"></pre>`;
      $("baseBtn").onclick = () => { try {
        const r = SC.baseConvert($("baseVal").value, Number($("baseFrom").value), Number($("baseTo").value));
        calcModeOut(`${$("baseVal").value} = ${r.text}  (عشري ${r.value})`, r.value);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } };
      panel.querySelectorAll("[data-bop]").forEach(b => b.onclick = () => { try {
        const cur = SC.baseConvert($("baseVal").value, Number($("baseFrom").value), 10).value;
        const out = SC.bitwiseOp(cur, lastResult || 0, b.dataset.bop);
        calcModeOut(`${b.dataset.bop.toUpperCase()} = ${out}  (ثنائي ${out.toString(2)})`, out);
      } catch (err) { calcModeOut(`خطأ: ${err.message}`); } });
    }
  }
  $("calcMode").onchange = e => {
    calcMode = e.target.value; invalidateCalcDisplay(); syncCalcMode(); renderCalcModePanel();
    status(`وضع الآلة: ${e.target.selectedOptions[0].textContent}`);
  };
  // Changing a mode input invalidates its old result, preventing stale board insertion.
  ["input", "change"].forEach(type => $("calcModePanel").addEventListener(type, () => {
    invalidateCalcDisplay(); const out = $("calcModeOut"); if (out) out.textContent = "";
    const preview = $("exactPreview"); if (preview) { preview.hidden = true; preview.textContent = ""; }
  }));
  /* ذاكرة وثوابت وتحويلات */
  function calcMemVar() { return $("calcMemVar").value.toLowerCase(); }
  $("calcStoBtn").onclick = () => {
    if (lastResult === null) { status("احسب أولًا ثم خزّن STO"); return; }
    calcVars[calcMemVar()] = lastResult; saveCalcVars();
    status(`خُزّن ${formatNumber(lastResult)} في ${$("calcMemVar").value}`);
  };
  $("calcRclBtn").onclick = () => {
    const v = calcVars[calcMemVar()];
    if (typeof v !== "number") { status(`المتغير ${$("calcMemVar").value} فارغ`); return; }
    calcInsert(String(v));
  };
  $("calcMPlusBtn").onclick = () => {
    if (lastResult === null) return;
    calcVars.m = (calcVars.m || 0) + lastResult; saveCalcVars();
    status(`M = ${formatNumber(calcVars.m)}`);
  };
  $("calcMMinusBtn").onclick = () => {
    if (lastResult === null) return;
    calcVars.m = (calcVars.m || 0) - lastResult; saveCalcVars();
    status(`M = ${formatNumber(calcVars.m)}`);
  };
  (function fillCalcConstants() {
    const sel = $("calcConstSel"); if (!sel || !window.SciCalc) return;
    const g1 = document.createElement("optgroup"); g1.label = "ثوابت علمية";
    window.SciCalc.SCI_CONSTANTS.forEach(([label, sym]) => {
      const o = document.createElement("option"); o.value = `sym:${sym}`; o.textContent = label; g1.appendChild(o);
    });
    const g2 = document.createElement("optgroup"); g2.label = "تحويلات (تضرب Ans)";
    window.SciCalc.SCI_CONVERSIONS.forEach(([label], i) => {
      const o = document.createElement("option"); o.value = `conv:${i}`; o.textContent = label; g2.appendChild(o);
    });
    sel.append(g1, g2);
    sel.onchange = () => {
      const [kind, val] = sel.value.split(":");
      if (kind === "sym") calcInsert(val);
      else if (kind === "conv") {
        if (lastResult === null) { status("احسب قيمة أولًا ثم حوّلها"); }
        else {
          const factor = window.SciCalc.SCI_CONVERSIONS[Number(val)][1];
          showCalcResult(formatNumber(lastResult * factor), lastResult * factor);
        }
      }
      sel.value = "";
    };
  })();
  renderCalcKeys(); renderCalcModePanel(); updateCalcNatural();
  $("calcOpenBtn").onclick = () => { $("calcFloat").hidden = false; $("calcFloatInput").focus(); };
  $("calcHideBtn").onclick = () => { $("calcFloat").hidden = true; };
  $("calcDegBtn").onclick = () => {
    calcAngleMode = calcAngleMode === "deg" ? "rad" : calcAngleMode === "rad" ? "grad" : "deg";
    invalidateCalcDisplay(); syncCalcMode();
    status(`الآلة على ${calcAngleMode.toUpperCase()}`);
  };
  $("calcDegrees").addEventListener("change", e => {
    calcAngleMode = e.target.checked ? "deg" : "rad"; invalidateCalcDisplay(); syncCalcMode();
  });
  $("calcInsertBtn2").onclick = () => $("calcInsertBtn").click();
  syncCalcMode();
  // سحب الآلة وتغيير حجمها
  $("calcDrag").addEventListener("pointerdown", e => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    const box = $("calcFloat"), r = box.getBoundingClientRect(),
      wrapRect = wrap.getBoundingClientRect();
    const offX = e.clientX - r.left, offY = e.clientY - r.top;
    box.style.insetInlineStart = "auto";
    const move = ev => {
      box.style.left = `${Math.max(0, Math.min(wrapRect.width - r.width, ev.clientX - wrapRect.left - offX))}px`;
      box.style.top = `${Math.max(0, Math.min(wrapRect.height - 80, ev.clientY - wrapRect.top - offY))}px`;
    };
    const up = () => { window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  $("calcResize").addEventListener("pointerdown", e => {
    e.preventDefault(); e.stopPropagation();
    const box = $("calcFloat"), startX = e.clientX, startW = box.offsetWidth;
    const move = ev => {
      box.style.width = `${Math.max(300, Math.min(640, startW + (ev.clientX - startX)))}px`;
    };
    const up = () => { window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });


  /* ---------- عرض: زوم/تحريك/تقديم + حواف + مقاسات + تصدير JPEG ---------- */
  let zoom = 1, panX = 0, panY = 0, panStart = null;
  function applyView() {
    canvas.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    $("zoomReset").textContent = `${Math.round(zoom * 100)}%`;
  }
  function setZoom(z) { zoom = BF ? BF.clampZoom(z) : Math.max(.5, Math.min(3, z)); applyView(); }
  $("zoomIn").onclick = () => setZoom(zoom * 1.2);
  $("zoomOut").onclick = () => setZoom(zoom / 1.2);
  $("zoomReset").onclick = () => { panX = 0; panY = 0; setZoom(1); };
  canvas.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });
  $("presentBtn").onclick = () => {
    document.body.classList.toggle("present");
    status(document.body.classList.contains("present")
      ? "وضع العرض: الواجهة مخفية — Esc يرجعها." : "رجعت الواجهة.");
  };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.body.classList.remove("present");
  });
  canvas.addEventListener("pointerdown", () => {
    if ($("autoHideBar").checked) document.body.classList.add("writing");
  });
  window.addEventListener("pointerup", () => document.body.classList.remove("writing"));
  $("exportJpegBtn").onclick = () =>
    download(canvas.toDataURL("image/jpeg", 0.92), `math-board-page-${current + 1}.jpg`);
  $("pagePreset").onchange = e => {
    const preset = BF && BF.PAGE_PRESETS[e.target.value];
    if (!preset) return;
    pushHistory();
    const snap = canvas.toDataURL();
    const img = new Image();
    img.onload = () => {
      const ow = canvas.width, oh = canvas.height;
      canvas.width = preset.w; canvas.height = preset.h;
      canvas.style.aspectRatio = `${preset.w}/${preset.h}`;
      blank();
      const sc = Math.min(preset.w / ow, preset.h / oh);
      ctx.drawImage(img, (preset.w - ow * sc) / 2, (preset.h - oh * sc) / 2, ow * sc, oh * sc);
      save(); status(`مقاس الصفحة: ${preset.label} (${preset.w}×${preset.h}).`);
    };
    img.src = snap;
  };
  /* ألوان سريعة فوق + سماكة */
  const quick = $("quickColors");
  PALETTE.slice(0, 6).forEach(c => {
    const b = document.createElement("button");
    b.className = "quick-swatch"; b.style.background = c; b.title = c;
    b.onclick = () => { color = c; $("customColor").value = c; };
    quick.appendChild(b);
  });
  $("quickWidth").oninput = e => { width = clampWidth(e.target.value);
    $("width").value = width; $("widthValue").textContent = width; };
  /* شريط الحافة */
  document.querySelectorAll("[data-rail]").forEach(b => {
    b.onclick = () => {
      const a = b.dataset.rail;
      if (a === "clear") clearAll();
      else if (a === "undo") undo();
      else if (a === "redo") redo();
      else if (a === "collapse") $("edgeRail").classList.toggle("collapsed");
      else toolBtn(a).click();
    };
  });
  applyView();

  const restored = parseState(localStorage.getItem(STORAGE_KEY));
  if (restored) { pages = restored.pages; current = restored.current; }
  renderPage();
}
