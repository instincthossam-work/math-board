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
    if ("+-*/^%()".includes(ch)) { tokens.push({ type: ch }); i++; continue; }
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
  function parsePower() {
    const base = parsePrimary();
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
  let protractorPoints = [];
  const hwSession = window.Handwriting ? new window.Handwriting.HandwritingSession() : null;
  let hwStroke = null, hwBaseSnapshot = null, hwTimer = null;

  function status(msg) { $("status").textContent = msg || ""; }
  function drawGrid() {
    if (!$("grid").checked) return;
    ctx.save(); ctx.strokeStyle = "#e0e7ff"; ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += GRID) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
    for (let y = 0; y <= canvas.height; y += GRID) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
    ctx.restore();
  }
  function blank() { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); drawGrid(); }
  function renderPage() {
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
  function pushHistory() {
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
  function undo() { const p = pages[current]; if (!p.undo.length) return; p.redo.push(canvas.toDataURL()); restore(p.undo.pop()); }
  function redo() { const p = pages[current]; if (!p.redo.length) return; p.undo.push(canvas.toDataURL()); restore(p.redo.pop()); }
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
    if ($("fill").checked && tool !== "line") ctx.fill(); else ctx.stroke();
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
    if (tool === "handwriting" && hwSession && !hwSession.strokes.length) hwBaseSnapshot = canvas.toDataURL();
    pushHistory(); drawing = true; start = p; snapshot = canvas.toDataURL();
    if (tool === "handwriting") hwStroke = [{ ...p, t: event.timeStamp, pressure: event.pressure || 0.5 }];
    canvas.setPointerCapture(event.pointerId); style(); ctx.beginPath(); ctx.moveTo(p.x, p.y);
    if (tool === "pen" || tool === "eraser" || tool === "handwriting") { ctx.lineTo(p.x + 0.1, p.y + 0.1); ctx.stroke(); }
  });
  canvas.addEventListener("pointermove", event => {
    const p = pos(event);
    if (tool === "protractor" && protractorPoints.length) {
      const pts = [...protractorPoints];
      withSnapshot(snapshot, () => drawProtractor(pts, p));
      return;
    }
    if (!drawing) return;
    if (tool === "pen" || tool === "eraser" || tool === "handwriting") {
      if (tool === "handwriting" && hwStroke) hwStroke.push({ ...p, t: event.timeStamp, pressure: event.pressure || 0.5 });
      ctx.strokeStyle = tool === "eraser" ? "#fff" : color;
      ctx.lineWidth = tool === "eraser" ? width * 5 : width;
      ctx.lineTo(p.x, p.y); ctx.stroke();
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
    if (tool === "ruler" && start) status(`المسافة = ${formatNumber(distance(start, pos(event)) / GRID)} وحدة`);
    if (tool === "compass" && start) status(`نصف القطر = ${formatNumber(distance(start, pos(event)) / GRID)} وحدة`);
    if (tool === "handwriting" && hwSession && hwStroke) {
      hwSession.addStroke(hwStroke, { color, width }); hwStroke = null;
      $("hwStatus").textContent = `اتسجلت ${hwSession.strokes.length} ضربة قلم.`;
      if ($("hwAuto").checked) { clearTimeout(hwTimer); hwTimer = setTimeout(hwRecognize, 900); }
    }
    setTimeout(save, 60); // انتظر آخر معاينة مرسومة من اللقطة
  }
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  function setTool(next, btn) {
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
      b.onclick = () => { const parts = $("hwText").value.trim().split(/\s+/);
        parts[parts.length - 1] = w; $("hwText").value = parts.join(" ") + " "; hwShowPredictions(); };
      box.appendChild(b);
    }
  }
  async function hwRecognize() {
    if (!hwSession || !hwSession.strokes.length) { status("اكتب بأداة «حسّن الخط» الأول"); return; }
    $("hwStatus").textContent = "جاري التعرّف على الخط…";
    const r = await window.Handwriting.recognizeHandwriting(hwSession.strokes, { languages: ["ar", "en"] });
    if (r.text) $("hwText").value = r.text;
    $("hwStatus").textContent = r.isMock
      ? "المحرك التجريبي شغال لأن المتصفح ده ما فيهوش معرّف خط يدوي عربي — اكتب النص الصحيح في المعاينة ثم اختر الاستبدال أو التجميل."
      : `اتعرفنا على النص بثقة تقريبية ${Math.round((r.confidence || 0) * 100)}٪ — راجعه وصححه قبل الاستبدال.`;
    hwShowPredictions();
    document.querySelector('[data-panel="handwritingPanel"]').click();
  }
  function hwDrawStrokes(strokes) {
    for (const s of strokes) {
      ctx.save(); ctx.strokeStyle = s.color || color; ctx.lineWidth = s.width || width;
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath();
      s.points.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
      ctx.stroke(); ctx.restore();
    }
  }
  function hwApply(draw) {
    if (!hwSession || !hwSession.strokes.length || !hwBaseSnapshot) { status("مفيش كتابة يدوية مسجلة لسه"); return; }
    pushHistory(); // التراجع العام يرجع الأصل
    const base = hwBaseSnapshot;
    withSnapshot(base, () => { draw(); save(); });
  }
  $("hwRecognizeBtn").onclick = hwRecognize;
  $("hwText").oninput = hwShowPredictions;
  $("hwBeautifyBtn").onclick = () => hwApply(() => {
    hwSession.beautify({ grid: GRID }); hwDrawStrokes(hwSession.strokes);
    status("اتجمّل خطك: تنعيم وتثبيت خط أساس وضبط ميل ومسافات. التراجع يرجع الأصل.");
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
      status("اتبدلت الكتابة بنص أنيق بمحاذاة مضبوطة. التراجع يرجع الأصل.");
    });
  };
  $("hwKeepBtn").onclick = () => { if (hwSession) hwSession.clear(); hwBaseSnapshot = null;
    $("hwStatus").textContent = "سبنا الأصل زي ما هو."; };
  $("hwUndoBtn").onclick = undo;

  $("grid").onchange = () => restore(canvas.toDataURL());
  $("undoBtn").onclick = undo; $("redoBtn").onclick = redo;
  $("clearBtn").onclick = () => { if (confirm("مسح الصفحة الحالية؟")) { pushHistory(); blank(); save(); } };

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
    pages.forEach((_, i) => {
      const b = document.createElement("button"); b.textContent = i + 1;
      b.className = i === current ? "active" : "";
      b.onclick = () => { save(); current = i; renderPage(); };
      tabs.appendChild(b);
    });
  }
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
    b.onclick = () => { $("calcInput").value += k; $("calcInput").focus(); };
    $("calcKeys").appendChild(b);
  });
  let lastResult = null;
  function calculate() {
    try {
      lastResult = evaluateExpression($("calcInput").value, { degrees: $("calcDegrees").checked });
      $("calcResult").textContent = `= ${formatNumber(lastResult)}`;
    } catch (err) { lastResult = null; $("calcResult").textContent = `خطأ: ${err.message}`; }
  }
  $("calcBtn").onclick = calculate;
  $("calcInput").addEventListener("keydown", e => { if (e.key === "Enter") calculate(); });
  $("calcInsertBtn").onclick = () => {
    if (lastResult === null) calculate();
    if (lastResult === null) return;
    pushHistory(); style();
    ctx.font = "bold 44px system-ui"; ctx.textAlign = "center";
    ctx.fillText(`${$("calcInput").value} = ${formatNumber(lastResult)}`, canvas.width / 2, 110);
    ctx.textAlign = "start"; save();
    status("أُدرج ناتج الحساب أعلى الصفحة.");
  };
  function drawGraph(g, w, h) {
    const expr = $("graphInput").value;
    const xmin = Number($("graphMin").value), xmax = Number($("graphMax").value);
    const points = sampleFunction(expr, xmin, xmax, 500, $("calcDegrees").checked);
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

  const restored = parseState(localStorage.getItem(STORAGE_KEY));
  if (restored) { pages = restored.pages; current = restored.current; }
  renderPage();
}
