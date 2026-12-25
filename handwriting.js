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
  const snapped = [], rest = [];
  for (const s of strokes || []) {
    const snap = options.snapShapes === false ? null : snapStrokeToShape(s);
    if (snap) snapped.push({ ...snap,
      width: options.uniformWidth ? (options.width || snap.width || 4) : snap.width });
    else rest.push(s);
  }
  const lines = groupStrokesIntoLines(rest);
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
    let lineOut = cleaned.map(s => ({ ...s,
      width: options.uniformWidth ? (options.width || s.width || 4) : s.width,
      points: s.points.map(p => ({ ...p, y: p.y + dy })) }));
    if (options.normalizeHeight) {
      // توحيد ارتفاع الحروف جزئيًا حول الوسيط، مع تثبيت خط الأساس لكل ضربة
      const heights = lineOut.map(s => strokeBounds([s]).height)
        .filter(h => h > 10).sort((a, b) => a - b);
      if (heights.length >= 3) {
        const median = heights[Math.floor(heights.length / 2)];
        lineOut = lineOut.map(s => {
          const sb = strokeBounds([s]);
          if (sb.height <= 10 || sb.height < median * 0.45 || sb.height > median * 2.2) return s;
          const k = 1 + (median / sb.height - 1) * 0.55;
          return { ...s, points: s.points.map(p =>
            ({ ...p, y: sb.maxY - (sb.maxY - p.y) * k })) };
        });
      }
    }
    result.push(...lineOut);
  }
  return snapped.concat(result);
}


/* ---------- تثبيت الأشكال المرسومة يدويًا (Snap to shape) ----------
   ضربة كبيرة شبه مستقيمة/مغلقة تُحوَّل لشكل هندسي نظيف؛ الكتابة الصغيرة لا تُلمس. */
function simplifyRdp(points, epsilon) {
  if (points.length < 3) return points.slice();
  const a = points[0], b = points[points.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  let maxD = 0, idx = -1;
  for (let i = 1; i < points.length - 1; i++) {
    const d = Math.abs((points[i].x - a.x) * dy - (points[i].y - a.y) * dx) / len;
    if (d > maxD) { maxD = d; idx = i; }
  }
  if (maxD <= epsilon || idx < 0) return [a, b];
  const left = simplifyRdp(points.slice(0, idx + 1), epsilon);
  const right = simplifyRdp(points.slice(idx), epsilon);
  return left.slice(0, -1).concat(right);
}
function pathLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}
function detectStrokeShape(points) {
  const pts = resampleStroke(points, 8);
  if (pts.length < 4) return null;
  const b = strokeBounds([pts]);
  const diag = Math.hypot(b.width, b.height);
  if (diag < 140) return null; // كتابة/حروف: لا تثبيت
  const first = pts[0], last = pts[pts.length - 1];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  const total = pathLength(pts);
  const closed = chord < 0.22 * diag && total > 1.6 * diag;
  if (!closed) {
    // خط مستقيم: انحراف صغير عن الوتر وطول قريب منه
    if (chord >= 140 && total < chord * 1.28) {
      const dx = last.x - first.x, dy = last.y - first.y;
      let maxDev = 0;
      for (const q of pts)
        maxDev = Math.max(maxDev, Math.abs((q.x - first.x) * dy - (q.y - first.y) * dx) / chord);
      if (maxDev < Math.max(10, chord * 0.055)) {
        let angle = Math.atan2(dy, dx);
        const step = Math.PI / 12; // تثبيت الزاوية على مضاعفات 15°
        const snapped = Math.round(angle / step) * step;
        if (Math.abs(snapped - angle) < 0.07) angle = snapped;
        const cx = (first.x + last.x) / 2, cy = (first.y + last.y) / 2;
        const hx = Math.cos(angle) * chord / 2, hy = Math.sin(angle) * chord / 2;
        return { type: "line", confidence: 0.92,
          points: [{ x: cx - hx, y: cy - hy }, { x: cx + hx, y: cy + hy }] };
      }
    }
    return null;
  }
  // دائرة: نصف قطر شبه ثابت حول المركز
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const radii = pts.map(q => Math.hypot(q.x - cx, q.y - cy));
  const meanR = radii.reduce((a, v) => a + v, 0) / radii.length;
  const sdR = Math.sqrt(radii.reduce((a, v) => a + (v - meanR) ** 2, 0) / radii.length);
  const aspect = b.width / Math.max(1, b.height);
  if (meanR > 50 && sdR / meanR < 0.16 && aspect > 0.68 && aspect < 1.47) {
    const circle = [];
    for (let i = 0; i <= 72; i++) {
      const a = i / 72 * Math.PI * 2;
      circle.push({ x: cx + Math.cos(a) * meanR, y: cy + Math.sin(a) * meanR });
    }
    return { type: "circle", confidence: 0.9, points: circle, radius: meanR, center: { x: cx, y: cy } };
  }
  // مضلع مغلق: تبسيط RDP لاستخراج الرؤوس
  // RDP على حلقة مغلقة: قسّم عند أبعد نقطة عن البداية حتى لا ينهار الوتر
  let farIdx = 0, farD = -1;
  pts.forEach((q, i) => { const d = Math.hypot(q.x - first.x, q.y - first.y);
    if (d > farD) { farD = d; farIdx = i; } });
  const eps = Math.max(10, diag * 0.045);
  const chainA = simplifyRdp(pts.slice(0, farIdx + 1), eps);
  const chainB = simplifyRdp(pts.slice(farIdx).concat([first]), eps);
  const corners = chainA.slice(0, -1).concat(chainB.slice(0, -1));
  if (corners.length === 3)
    return { type: "triangle", confidence: 0.85, points: corners.concat([corners[0]]) };
  if (corners.length === 4) {
    const nearBox = corners.every(q =>
      (Math.abs(q.x - b.minX) < diag * 0.14 || Math.abs(q.x - b.maxX) < diag * 0.14) &&
      (Math.abs(q.y - b.minY) < diag * 0.14 || Math.abs(q.y - b.maxY) < diag * 0.14));
    const rect = nearBox
      ? [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY },
         { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }]
      : corners;
    return { type: "rect", confidence: 0.85, points: rect.concat([rect[0]]) };
  }
  return null;
}
function snapStrokeToShape(stroke) {
  const pts = (stroke && stroke.points) || stroke;
  const shape = detectStrokeShape(pts);
  if (!shape) return null;
  return { ...(Array.isArray(stroke) ? {} : stroke), points: shape.points,
    snappedShape: shape.type, snapConfidence: shape.confidence };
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
  "القطر", "المستطيل", "المربع", "المضلع", "المتوازي", "المتعامد", "المنصف",
  "الوتر", "القاعدة", "الارتفاع", "الحجم", "الكثافة", "السرعة", "التسارع",
  "الاحتمال", "المتوسط", "الوسيط", "المنوال", "الانحراف", "التباين", "المجموع",
  "الفرق", "حاصل", "البسط", "المقام", "النسبة", "التناسب", "المئوية", "الأس",
  "اللوغاريتم", "الجيب", "جيب التمام", "الظل", "الراديان", "الدرجة", "الميل",
  "المقطع", "المحور", "الإحداثيات", "النقطة", "القطعة", "الشعاع", "القوس",
  "المماس", "القاطع", "المركز", "المحيطية", "المركزية", "القائمة", "الحادة",
  "المنفرجة", "المستقيمة", "المتكاملة", "المتتامة", "المتقابلة", "المتناظرة",
  "المتطابقة", "المتشابهة", "البرهان", "النظرية", "المسلمة", "التعريف", "المثال",
  "التدريب", "الواجب", "الاختبار", "الدرس", "الشرح", "الخطوة", "النتيجة",
  "بالتالي", "إذن", "لأن", "حيث", "عندما", "إذا", "كان", "تكون", "يكون",
  "أوجد", "احسب", "أثبت", "ارسم", "حدد", "قارن", "بسّط", "حلّل", "عوّض",
  "equation", "triangle", "angle", "area", "function", "graph", "solution",
  "equals", "radius", "circle", "square", "root", "fraction", "theorem",
  "perimeter", "diameter", "rectangle", "polygon", "parallel", "perpendicular",
  "probability", "average", "median", "slope", "intercept", "coordinate",
  "derivative", "integral", "limit", "sine", "cosine", "tangent", "logarithm",
  "example", "exercise", "homework", "therefore", "because", "calculate",
];
/* عبارات صفية شائعة للتنبؤ بالكلمة التالية بعد مسافة */
const NEXT_WORD_PHRASES = [
  "مساحة المثلث", "مساحة الدائرة", "مساحة المستطيل", "محيط الدائرة",
  "نصف القطر", "حاصل الضرب", "حاصل القسمة", "الجذر التربيعي",
  "قيمة س", "قيمة ص", "إذن الحل", "بالتالي النتيجة", "في المثلث",
  "في الدائرة", "زاوية قائمة", "مثلث قائم", "خط مستقيم", "المستوى الإحداثي",
  "area of", "the triangle", "the circle", "square root", "therefore the",
];
function normalizeArabicWord(w) {
  return String(w || "").toLowerCase()
    .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/[\u064B-\u0652]/g, "");
}
function predictWords(text, limit = 5) {
  const raw = String(text || "");
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  const push = w => { if (w && !out.includes(w) && out.length < limit) out.push(w); };
  if (/\s$/.test(raw)) {
    // تنبؤ بالكلمة التالية من عبارات شائعة تنتهي بآخر كلمة مكتوبة
    const last = normalizeArabicWord(words[words.length - 1]);
    for (const phrase of NEXT_WORD_PHRASES) {
      const parts = phrase.split(/\s+/);
      for (let i = 0; i < parts.length - 1; i++)
        if (normalizeArabicWord(parts[i]) === last) push(parts.slice(i + 1).join(" "));
    }
    return out;
  }
  const prefix = normalizeArabicWord(words[words.length - 1]);
  if (!prefix) return [];
  PREDICTION_DICTIONARY
    .filter(w => { const n = normalizeArabicWord(w);
      return n.startsWith(prefix) && n !== prefix; })
    .sort((a, b) => a.length - b.length)
    .forEach(push);
  return out;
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
  predictWords, normalizeArabicWord, NEXT_WORD_PHRASES,
  simplifyRdp, detectStrokeShape, snapStrokeToShape, createMockRecognizer, createNativeRecognizer, recognizeHandwriting,
  HandwritingSession, PREDICTION_DICTIONARY };

if (typeof module !== "undefined") module.exports = Handwriting;
if (typeof window !== "undefined") window.Handwriting = Handwriting;
