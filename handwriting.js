"use strict";
/* تحسين الخط اليدوي — منطق نقي قابل للاختبار، بلا اعتماديات.
   التعرّف: محوّل لواجهة Handwriting Recognition الأصلية في المتصفح إن وُجدت
   (حاليًا ChromeOS/إنجليزية غالبًا)، وبديل تجريبي موثّق كـmock عند غيابها. */

function hwClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function normalizeStroke(points) {
  if (!Array.isArray(points)) return [];
  const out = [];
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const q = { x: p.x, y: p.y, t: Number.isFinite(p.t) ? p.t : 0,
      pressure: Number.isFinite(p.pressure) ? hwClamp(p.pressure, 0, 1) : 0.5 };
    const last = out[out.length - 1];
    if (!last || Math.hypot(q.x - last.x, q.y - last.y) >= 0.5) out.push(q);
  }
  return out;
}

/* إعادة أخذ عينات متساوية المسافة: حساسية ثابتة مهما اختلفت سرعة القلم */
function resampleStroke(points, spacing = 6) {
  const pts = normalizeStroke(points);
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  let prev = pts[0], carry = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = prev; const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (carry + d >= spacing && d > 0) {
      const t = (spacing - carry) / d;
      const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
        t: b.t, pressure: b.pressure };
      out.push(q); a = q; d = Math.hypot(b.x - a.x, b.y - a.y); carry = 0;
    }
    carry += d; prev = b;
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.y - out[out.length - 1].y) > 1) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/* تنعيم: إعادة عينات + قطع زوايا Chaikin ممزوج بالأصل بقوة قابلة للضبط،
   مع تثبيت الطرفين حتى لا تنكمش الحروف */
function smoothStroke(points, strength = 0.55) {
  const pts = resampleStroke(points, 6);
  if (pts.length < 3) return pts;
  const k = hwClamp(strength, 0, 0.95);
  let cur = pts;
  for (let pass = 0; pass < 2; pass++) {
    const next = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      next.push({ ...a, x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ ...b, x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  // مزج الناتج مع المسار الأصلي المعاد عيناته حتى لا تذوب ملامح الحروف
  const base = resampleStroke(pts, Math.max(2, 6 / 4));
  const n = Math.min(cur.length, base.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ ...cur[i],
      x: base[i].x + (cur[i].x - base[i].x) * k,
      y: base[i].y + (cur[i].y - base[i].y) * k });
  }
  out[0] = { ...pts[0] }; out[out.length - 1] = { ...pts[pts.length - 1] };
  return out;
}

function strokeBounds(strokes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  for (const s of strokes || []) for (const p of normalizeStroke(s.points || s)) {
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); count++;
  }
  if (!count) return null;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY, count };
}

/* تجميع الضربات في أسطر بتداخلها الرأسي */
function groupStrokesIntoLines(strokes) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds).sort((a, b) => a.bounds.minY - b.bounds.minY);
  const lines = [];
  for (const item of items) {
    const line = lines.find(l => {
      const overlap = Math.min(l.bounds.maxY, item.bounds.maxY) - Math.max(l.bounds.minY, item.bounds.minY);
      const centerGap = Math.abs((l.bounds.minY + l.bounds.maxY) / 2 -
        (item.bounds.minY + item.bounds.maxY) / 2);
      const typical = Math.max(l.bounds.height || 1, item.bounds.height || 1);
      return overlap > 0.3 * Math.min(l.bounds.height || 1, item.bounds.height || 1) ||
        centerGap < typical;
    });
    if (line) { line.strokes.push(item.stroke); line.bounds = strokeBounds(line.strokes); }
    else lines.push({ strokes: [item.stroke], bounds: item.bounds });
  }
  return lines.sort((a, b) => a.bounds.minY - b.bounds.minY);
}

/* زاوية ميل السطر بانحدار خطي على مراكز الضربات */
function estimateSkewAngle(strokes) {
  const centers = (strokes || []).map(s => strokeBounds([s])).filter(Boolean)
    .map(b => ({ x: (b.minX + b.maxX) / 2, y: b.maxY }));
  if (centers.length < 2) return 0;
  const mx = centers.reduce((a, c) => a + c.x, 0) / centers.length;
  const my = centers.reduce((a, c) => a + c.y, 0) / centers.length;
  let num = 0, den = 0;
  for (const c of centers) { num += (c.x - mx) * (c.y - my); den += (c.x - mx) ** 2; }
  if (!den) return 0;
  return hwClamp(Math.atan(num / den), -0.35, 0.35);
}

function rotatePoint(p, center, angle) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dx = p.x - center.x, dy = p.y - center.y;
  return { ...p, x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
}

/* تجميل كامل: تنعيم + إزالة ميل + تثبيت خط أساس على شبكة + توحيد فجوات الكلمات */
function beautifyStrokes(strokes, options = {}) {
  const grid = options.grid || 40;
  const lines = groupStrokesIntoLines(strokes);
  const result = [];
  for (const line of lines) {
    const angle = estimateSkewAngle(line.strokes);
    const center = { x: (line.bounds.minX + line.bounds.maxX) / 2,
      y: (line.bounds.minY + line.bounds.maxY) / 2 };
    let cleaned = line.strokes.map(s => ({ ...s,
      points: smoothStroke(s.points || s, options.strength).map(p => rotatePoint(p, center, -angle)) }));
    // توحيد فجوات الكلمات: عناقيد بفجوة أفقية كبيرة تُزاح لفجوة قياسية
    const sorted = [...cleaned].sort((a, b) =>
      strokeBounds([a]).minX - strokeBounds([b]).minX);
    const gapTarget = Math.max(14, line.bounds.height * 0.45);
    let shift = 0, prevMaxX = null;
    const shifted = new Map();
    for (const s of sorted) {
      const b = strokeBounds([s]);
      if (prevMaxX !== null) {
        const gap = (b.minX + shift) - prevMaxX;
        if (gap > gapTarget * 1.8) shift -= (gap - gapTarget);
        else if (gap > 2 && gap < gapTarget * 0.35) shift += (gapTarget * 0.6 - gap);
      }
      shifted.set(s, shift);
      prevMaxX = b.maxX + shift;
    }
    cleaned = cleaned.map(s => ({ ...s, points: s.points.map(p =>
      ({ ...p, x: p.x + (shifted.get(s) || 0) })) }));
    // تثبيت خط الأساس (أدنى نقطة) على أقرب خط شبكة
    const b2 = strokeBounds(cleaned);
    const dy = Math.round(b2.maxY / grid) * grid - b2.maxY;
    result.push(...cleaned.map(s => ({ ...s,
      width: options.uniformWidth ? (options.width || s.width || 4) : s.width,
      points: s.points.map(p => ({ ...p, y: p.y + dy })) })));
  }
  return result;
}

function detectDirection(text) {
  const s = String(text || "");
  const ar = (s.match(/[\u0600-\u06FF]/g) || []).length;
  const en = (s.match(/[A-Za-z]/g) || []).length;
  return ar >= en ? "rtl" : "ltr";
}

/* موضع النص البديل داخل حدود الكتابة الأصلية بحسب المحاذاة */
function layoutReplacementText(text, bounds, options = {}) {
  if (!bounds) return null;
  const dir = options.dir || detectDirection(text);
  const align = options.align || (dir === "rtl" ? "right" : "left");
  const fontSize = options.fontSize || hwClamp(bounds.height * 0.72, 24, 72);
  const x = align === "right" ? bounds.maxX : align === "center"
    ? (bounds.minX + bounds.maxX) / 2 : bounds.minX;
  return { text: String(text || "").trim(), x, y: bounds.maxY, dir, align, fontSize,
    canvasAlign: align === "right" ? "right" : align === "center" ? "center" : "left" };
}

const PREDICTION_DICTIONARY = [
  "محمد", "يلعب", "في", "الحديقة", "المدرسة", "المعادلة", "المثلث", "الزاوية",
  "المساحة", "المحيط", "الكسر", "الجذر", "الدالة", "المنحنى", "الإجابة", "الحل",
  "يساوي", "زائد", "ناقص", "ضرب", "قسمة", "المستقيم", "الدائرة", "نصف القطر",
  "equation", "triangle", "angle", "area", "function", "graph", "solution",
  "equals", "radius", "circle", "square", "root", "fraction", "theorem",
];

function predictWords(text, limit = 5) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean);
  const prefix = words.length ? words[words.length - 1] : "";
  if (!prefix) return [];
  const lower = prefix.toLowerCase();
  return PREDICTION_DICTIONARY
    .filter(w => w.toLowerCase().startsWith(lower) && w.toLowerCase() !== lower)
    .slice(0, limit);
}

/* بديل تجريبي صريح: لا يدّعي قراءة الخط؛ يعيد نصًا فارغًا قابلًا للتصحيح اليدوي */
function createMockRecognizer() {
  return { name: "mock", isMock: true,
    async recognize(strokes) {
      return { text: "", alternatives: [], confidence: 0, isMock: true,
        strokeCount: (strokes || []).length,
        note: "محرك تجريبي: اكتب النص الصحيح يدويًا في المعاينة قبل الاستبدال" };
    } };
}

/* محوّل واجهة المتصفح الأصلية إن وُجدت (Handwriting Recognition API) */
function createNativeRecognizer(nav, languages = ["ar", "en"]) {
  if (!nav || typeof nav.createHandwritingRecognizer !== "function") return null;
  return { name: "native", isMock: false,
    async recognize(strokes) {
      let recognizer = null, lastError = null;
      for (const lang of languages) {
        try { recognizer = await nav.createHandwritingRecognizer({ languages: [lang] }); break; }
        catch (e) { lastError = e; }
      }
      if (!recognizer) throw lastError || new Error("لا يوجد معرّف خط يدوي في هذا المتصفح");
      const drawing = recognizer.startDrawing({ recognitionType: "text" });
      for (const s of strokes || []) {
        const pts = normalizeStroke(s.points || s);
        if (!pts.length) continue;
        const stroke = new HandwritingStroke(); // eslint-disable-line no-undef
        for (const p of pts) stroke.addPoint({ x: p.x, y: p.y, t: p.t });
        drawing.addStroke(stroke);
      }
      const predictions = await drawing.getPrediction();
      const best = (predictions || [])[0] || {};
      return { text: best.text || "",
        alternatives: (predictions || []).slice(1).map(p => p.text).filter(Boolean),
        confidence: best.text ? 0.8 : 0, isMock: false };
    } };
}

async function recognizeHandwriting(strokes, options = {}) {
  const native = options.recognizer || createNativeRecognizer(
    typeof navigator !== "undefined" ? navigator : null, options.languages);
  if (native) {
    try { return await native.recognize(strokes); }
    catch (e) { /* سقوط صريح للبديل التجريبي مع توثيق السبب */ 
      const mock = await createMockRecognizer().recognize(strokes);
      return { ...mock, nativeError: String(e && e.message || e) };
    }
  }
  return createMockRecognizer().recognize(strokes);
}

/* جلسة كتابة: تحتفظ بالأصل وتدعم التجميل/الاستبدال/التراجع منطقيًا */
class HandwritingSession {
  constructor() { this.strokes = []; this.history = []; }
  addStroke(points, style = {}) {
    const pts = normalizeStroke(points);
    if (pts.length) this.strokes.push({ points: pts, ...style });
    return this.strokes.length;
  }
  get bounds() { return strokeBounds(this.strokes); }
  beautify(options) {
    this.history.push(this.strokes);
    this.strokes = beautifyStrokes(this.strokes, options);
    return this.strokes;
  }
  replacementLayout(text, options) {
    return layoutReplacementText(text, this.bounds, options);
  }
  undo() {
    if (!this.history.length) return false;
    this.strokes = this.history.pop();
    return true;
  }
  clear() { this.strokes = []; this.history = []; }
}

const Handwriting = { normalizeStroke, resampleStroke, smoothStroke, strokeBounds, groupStrokesIntoLines,
  estimateSkewAngle, beautifyStrokes, detectDirection, layoutReplacementText,
  predictWords, createMockRecognizer, createNativeRecognizer, recognizeHandwriting,
  HandwritingSession, PREDICTION_DICTIONARY };

if (typeof module !== "undefined") module.exports = Handwriting;
if (typeof window !== "undefined") window.Handwriting = Handwriting;
