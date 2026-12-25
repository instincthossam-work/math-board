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
  spacing = Number.isFinite(spacing) && spacing >= 0.5 ? spacing : 6;
  if (pts.length < 2) return pts;
  const out = [pts[0]];
  let prev = pts[0], carry = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = prev; const b = pts[i];
    let d = Math.hypot(b.x - a.x, b.y - a.y);
    while (carry + d >= spacing && d > 0) {
      const t = (spacing - carry) / d;
      const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
        t: a.t + (b.t - a.t) * t, pressure: a.pressure + (b.pressure - a.pressure) * t };
      out.push(q); a = q; d = Math.hypot(b.x - a.x, b.y - a.y); carry = 0;
    }
    carry += d; prev = b;
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(last.x - out[out.length - 1].x, last.y - out[out.length - 1].y) > 1) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/* Retrospective, bounded spatial smoothing. Unlike causal live filters, a
   completed stroke can use both past and future samples without phase lag.
   Use arc-length neighbourhoods (inspired by ShortStraw's spatial support),
   never blend arrays by unrelated point indices. Protect robust corners,
   endpoints, short marks, and original pressure/time.
   See docs/HANDWRITING-FIDELITY.md for references and measured limits. */
function smoothStroke(points, strength = 0.55, width = 4) {
  const pts = normalizeStroke(points);
  const k = Number.isFinite(strength) ? hwClamp(strength, 0, 0.95) : 0.55;
  width = Number.isFinite(width) ? hwClamp(width, 1, 20) : 4;
  if (pts.length < 3 || k === 0) return pts;
  const cumulative = [0];
  for (let i = 1; i < pts.length; i++)
    cumulative.push(cumulative[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const total = cumulative[cumulative.length - 1];
  // Diacritics, taps, decimal points and compact ticks are semantic ink.
  if (total <= Math.max(12, width * 3)) return pts;
  const radius = Math.max(3, Math.min(10, width * 1.5));
  const limit = Math.max(1, Math.min(3.5, width * 0.65)) * k;
  function at(distance) {
    if (distance <= 0) return pts[0];
    if (distance >= total) return pts[pts.length - 1];
    let lo = 0, hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] <= distance) lo = mid; else hi = mid;
    }
    const f = (distance - cumulative[lo]) / (cumulative[hi] - cumulative[lo]);
    return { x: pts[lo].x + f * (pts[hi].x - pts[lo].x),
      y: pts[lo].y + f * (pts[hi].y - pts[lo].y) };
  }
  return pts.map((p, i) => {
    if (!i || i === pts.length - 1) return { ...p };
    const d = cumulative[i];
    const support = Math.min(radius, d, total - d);
    if (support < 1) return { ...p };
    const a = at(d - support), b = at(d + support);
    const a2 = at(d - support / 2), b2 = at(d + support / 2);
    // Wide-scale turn score and two short-scale arm directions. A persistent
    // turn with coherent arms is an intentional corner, not stylus jitter.
    const ax = p.x - a.x, ay = p.y - a.y, bx = b.x - p.x, by = b.y - p.y;
    const al = Math.hypot(ax, ay), bl = Math.hypot(bx, by);
    const dot = al * bl ? (ax * bx + ay * by) / (al * bl) : 1;
    const coherent = (ux, uy, vx, vy) => {
      const n = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      return n > 0 && (ux * vx + uy * vy) / n > 0.8;
    };
    if (dot < 0.35 &&
        coherent(ax, ay, p.x - a2.x, p.y - a2.y) &&
        coherent(bx, by, b2.x - p.x, b2.y - p.y)) return { ...p };
    // Symmetric binomial neighbourhood: no index mismatch or endpoint jump.
    let dx = (a.x + 4 * a2.x + 6 * p.x + 4 * b2.x + b.x) / 16 - p.x;
    let dy = (a.y + 4 * a2.y + 6 * p.y + 4 * b2.y + b.y) / 16 - p.y;
    dx *= k; dy *= k;
    const shift = Math.hypot(dx, dy);
    const scale = shift > limit ? limit / shift : 1;
    return { ...p, x: p.x + dx * scale, y: p.y + dy * scale };
  });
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
  const grid = Number.isFinite(options.grid) && options.grid > 0 ? options.grid : 40;
  // Preserve relative geometry unless the user explicitly asks for re-layout.
  // In particular, Arabic dots, fractions and exponent placement are not noise.
  if (!options.layoutMode) return (strokes || []).map(s => {
    const snap = options.snapShapes === true ? snapStrokeToShape(s) : null;
    const shape = snap || s;
    return { ...shape,
      points: snap ? snap.points : smoothStroke(s.points || s, options.strength, s.width),
      width: options.uniformWidth ? (options.width || shape.width || 4) : shape.width };
  });
  const snapped = [], rest = [];
  for (const s of strokes || []) {
    const snap = options.snapShapes === true ? snapStrokeToShape(s) : null;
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
      points: smoothStroke(s.points || s, options.strength, s.width).map(p => rotatePoint(p, center, -angle)) }));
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


/* ---------- تعرّف محلي على الأرقام والرموز الرياضية ----------
   مطابقة قوالب أصلية (إعادة عينات + تطبيع حجم/موضع + مسافة نقاط) تعمل
   بلا واجهة متصفح وبلا إنترنت. النطاق الصريح: أرقام ورموز رياضية
   ومتغيرات شائعة (س/ص/ع/y/π) — ليست قراءة كلمات عربية. */
function arcPts(cx, cy, rx, ry, a0, a1, n = 18) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return out;
}
const GLYPH_TEMPLATES = [
  ["0", [arcPts(0.5, 0.5, 0.32, 0.46, -Math.PI / 2, Math.PI * 1.5)]],
  ["1", [[[0.32, 0.26], [0.54, 0.06], [0.54, 0.94]]]],
  ["1", [[[0.5, 0.06], [0.5, 0.94]]]],
  ["2", [[[0.22, 0.32], [0.32, 0.14], [0.54, 0.06], [0.72, 0.16], [0.74, 0.36],
          [0.58, 0.58], [0.24, 0.9], [0.8, 0.9]]]],
  ["3", [[[0.24, 0.16], [0.52, 0.06], [0.72, 0.18], [0.62, 0.4], [0.44, 0.47],
          [0.64, 0.55], [0.74, 0.76], [0.54, 0.94], [0.26, 0.92], [0.18, 0.8]]]],
  ["4", [[[0.64, 0.94], [0.62, 0.06], [0.16, 0.64], [0.86, 0.64]]]],
  ["4", [[[0.62, 0.06], [0.16, 0.64], [0.86, 0.64]], [[0.62, 0.06], [0.62, 0.94]]]],
  ["5", [[[0.76, 0.06], [0.3, 0.08], [0.28, 0.42], [0.56, 0.38], [0.74, 0.54],
          [0.7, 0.82], [0.46, 0.95], [0.22, 0.87]]]],
  ["6", [[[0.68, 0.12], [0.44, 0.32], [0.28, 0.56], [0.26, 0.79], [0.43, 0.95],
          [0.66, 0.91], [0.74, 0.7], [0.6, 0.51], [0.38, 0.53], [0.28, 0.7]]]],
  ["7", [[[0.14, 0.08], [0.86, 0.08], [0.44, 0.95]]]],
  ["7", [[[0.14, 0.08], [0.86, 0.08], [0.44, 0.95]], [[0.3, 0.5], [0.64, 0.44]]]],
  ["8", [[[0.5, 0.49], [0.31, 0.35], [0.34, 0.13], [0.52, 0.06], [0.68, 0.15],
          [0.66, 0.37], [0.5, 0.49], [0.29, 0.67], [0.32, 0.88], [0.52, 0.95],
          [0.7, 0.87], [0.69, 0.65], [0.5, 0.49]]]],
  ["9", [[[0.32, 0.88], [0.56, 0.68], [0.72, 0.44], [0.74, 0.21], [0.57, 0.05],
          [0.34, 0.09], [0.26, 0.3], [0.4, 0.49], [0.62, 0.47], [0.72, 0.3]]]],
  ["+", [[[0.5, 0.1], [0.5, 0.9]], [[0.1, 0.5], [0.9, 0.5]]]],
  ["-", [[[0.08, 0.5], [0.92, 0.5]]]],
  ["=", [[[0.12, 0.35], [0.88, 0.35]], [[0.12, 0.65], [0.88, 0.65]]]],
  ["×", [[[0.16, 0.14], [0.84, 0.86]], [[0.84, 0.14], [0.16, 0.86]]]],
  ["÷", [[[0.48, 0.16], [0.52, 0.2]], [[0.1, 0.5], [0.9, 0.5]], [[0.48, 0.8], [0.52, 0.84]]]],
  ["/", [[[0.76, 0.05], [0.24, 0.95]]]],
  ["(", [arcPts(0.68, 0.5, 0.36, 0.47, Math.PI * 0.58, Math.PI * 1.42)]],
  [")", [arcPts(0.32, 0.5, 0.36, 0.47, -Math.PI * 0.42, Math.PI * 0.42)]],
  ["<", [[[0.8, 0.14], [0.2, 0.5], [0.8, 0.86]]]],
  [">", [[[0.2, 0.14], [0.8, 0.5], [0.2, 0.86]]]],
  ["√", [[[0.05, 0.55], [0.26, 0.56], [0.41, 0.9], [0.62, 0.1], [0.96, 0.1]]]],
  ["%", [arcPts(0.25, 0.25, 0.17, 0.17, 0, Math.PI * 2, 12),
         [[0.8, 0.08], [0.2, 0.92]], arcPts(0.75, 0.75, 0.17, 0.17, 0, Math.PI * 2, 12)]],
  ["π", [[[0.12, 0.24], [0.88, 0.24]], [[0.32, 0.24], [0.3, 0.9]], [[0.68, 0.24], [0.7, 0.9]]]],
  ["y", [[[0.14, 0.08], [0.5, 0.52], [0.86, 0.08]], [[0.5, 0.52], [0.4, 0.95]]]],
  ["x", [[[0.24, 0.08], [0.42, 0.34], [0.58, 0.64], [0.76, 0.92]],
         [[0.76, 0.08], [0.58, 0.36], [0.4, 0.66], [0.24, 0.92]]]],
  ["س", [[[0.88, 0.44], [0.72, 0.44], [0.7, 0.28], [0.56, 0.44], [0.42, 0.44],
          [0.4, 0.28], [0.27, 0.44], [0.14, 0.44], [0.17, 0.74], [0.42, 0.93],
          [0.72, 0.9], [0.88, 0.68]]]],
  ["ص", [[[0.72, 0.34], [0.44, 0.29], [0.3, 0.45], [0.46, 0.59], [0.73, 0.55],
          [0.86, 0.71], [0.6, 0.93], [0.24, 0.9], [0.12, 0.74]]]],
  ["ع", [[[0.72, 0.24], [0.44, 0.19], [0.34, 0.38], [0.56, 0.5], [0.76, 0.56],
          [0.7, 0.81], [0.44, 0.94], [0.18, 0.84]]]],
];
const ARABIC_INDIC = { "0": "٠", "1": "١", "2": "٢", "3": "٣", "4": "٤",
  "5": "٥", "6": "٦", "7": "٧", "8": "٨", "9": "٩" };

function sampleStrokePoints(pts, count) {
  if (count <= 1 || pts.length === 1) return Array.from({ length: count }, () => pts[0]);
  const total = pathLength(pts);
  if (!total) return Array.from({ length: count }, () => pts[0]);
  const out = [pts[0]];
  let seg = 1, walked = 0;
  for (let i = 1; i < count - 1; i++) {
    const target = total * i / (count - 1);
    while (seg < pts.length - 1 &&
        walked + Math.hypot(pts[seg].x - pts[seg - 1].x, pts[seg].y - pts[seg - 1].y) < target) {
      walked += Math.hypot(pts[seg].x - pts[seg - 1].x, pts[seg].y - pts[seg - 1].y); seg++;
    }
    const a = pts[seg - 1], b = pts[seg];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const t = hwClamp((target - walked) / d, 0, 1);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  out.push(pts[pts.length - 1]);
  return out;
}
/* عينات ثابتة العدد + تطبيع: مقياس موحّد (يحفظ نسبة العرض/الارتفاع) ومركز عند (0.5,0.5) */
function glyphPointSet(strokes, total = 32) {
  /* تنظيف بلا عتبة بكسل: إحداثيات القوالب في نطاق 0..1 */
  const clean = (strokes || []).map(s => {
    const raw = (s && s.points) || (Array.isArray(s) ? s : []);
    const pts = [];
    for (const q of raw) {
      const pt = Array.isArray(q) ? { x: q[0], y: q[1] } : q;
      if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 1e-9) pts.push({ x: pt.x, y: pt.y });
    }
    return pts;
  }).filter(pts => pts.length);
  if (!clean.length) return null;
  const lengths = clean.map(pts => Math.max(pathLength(pts), 1e-6));
  const sum = lengths.reduce((a, v) => a + v, 0);
  const counts = lengths.map(len => Math.max(2, Math.round(total * len / sum)));
  let diff = total - counts.reduce((a, v) => a + v, 0);
  const biggest = counts.indexOf(Math.max(...counts));
  counts[biggest] = Math.max(2, counts[biggest] + diff);
  const sampled = clean.flatMap((pts, i) => sampleStrokePoints(pts, counts[i]));
  const b = { minX: Math.min(...sampled.map(q => q.x)), maxX: Math.max(...sampled.map(q => q.x)),
    minY: Math.min(...sampled.map(q => q.y)), maxY: Math.max(...sampled.map(q => q.y)) };
  b.width = b.maxX - b.minX; b.height = b.maxY - b.minY;
  const scale = 1 / Math.max(b.width, b.height, 1e-6);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  return sampled.map(q => ({ x: 0.5 + (q.x - cx) * scale, y: 0.5 + (q.y - cy) * scale }));
}
let templateCache = null;
function normalizedTemplates() {
  if (!templateCache) templateCache = GLYPH_TEMPLATES.map(([char, strokes]) =>
    ({ char, strokeCount: strokes.length, points: glyphPointSet(strokes) }));
  return templateCache;
}
function permutations(arr) {
  if (arr.length <= 1) return [arr];
  return arr.flatMap((v, i) => permutations(arr.filter((_, j) => j !== i))
    .map(rest => [v, ...rest]));
}
/* ترتيب الضربات واتجاه كل ضربة لا يغيّران الرمز: جرّب كل الاحتمالات (≤3 ضربات) */
function glyphVariants(strokes) {
  const clean = (strokes || []).filter(s => normalizeStroke((s && s.points) || s).length);
  if (!clean.length) return [];
  if (clean.length > 3) return [glyphPointSet(clean)];
  const out = [];
  for (const order of permutations(clean))
    for (let mask = 0; mask < (1 << order.length); mask++)
      out.push(glyphPointSet(order.map((s, i) => mask & (1 << i)
        ? { points: [...normalizeStroke(s.points || s)].reverse() } : s)));
  return out;
}
function recognizeGlyph(strokes, options = {}) {
  const b = strokeBounds(strokes || []);
  const minSize = options.minSize != null ? options.minSize : 18;
  if (!b || Math.hypot(b.width, b.height) < minSize)
    return { char: "", confidence: 0, alternatives: [], tooSmall: true };
  const variants = glyphVariants(strokes);
  const strokeCount = (strokes || []).length;
  const bestByChar = new Map();
  for (const tpl of normalizedTemplates()) {
    let best = Infinity;
    for (const v of variants) {
      let sum = 0;
      for (let i = 0; i < v.length; i++)
        sum += Math.hypot(v[i].x - tpl.points[i].x, v[i].y - tpl.points[i].y);
      best = Math.min(best, sum / v.length);
    }
    best += 0.03 * Math.abs(strokeCount - tpl.strokeCount);
    if (!bestByChar.has(tpl.char) || best < bestByChar.get(tpl.char))
      bestByChar.set(tpl.char, best);
  }
  const ranked = [...bestByChar.entries()].map(([char, distance]) => ({ char, distance }))
    .sort((a, c) => a.distance - c.distance);
  const mapChar = c => options.arabicIndic && ARABIC_INDIC[c] ? ARABIC_INDIC[c] : c;
  const d0 = ranked[0].distance, d1 = ranked.length > 1 ? ranked[1].distance : d0 + 0.1;
  let confidence = 1 / (1 + (d0 / 0.075) ** 2);
  confidence *= 0.75 + 0.25 * Math.min(1, Math.max(0, d1 - d0) / 0.05);
  return { char: mapChar(ranked[0].char), confidence,
    alternatives: ranked.slice(1, 4).map(r => ({ char: mapChar(r.char),
      confidence: 1 / (1 + (r.distance / 0.075) ** 2) })),
    distance: d0, bounds: b };
}
/* تجميع ضربات الرمز الواحد: تداخل أفقي أو نقطة فوق/تحت الرمز (÷)؛
   النقطة العشرية بين رقمين لا تلتصق بهما لأن مركزها خارج نطاقهما */
function groupStrokesIntoGlyphs(strokes) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds)
    .sort((a, c) => (a.bounds.minX + a.bounds.maxX) - (c.bounds.minX + c.bounds.maxX));
  if (!items.length) return [];
  const heights = items.map(i => i.bounds.height).sort((a, c) => a - c);
  const refH = Math.max(heights[Math.floor(heights.length * 0.75)] || 1, 1);
  const glyphs = [];
  for (const item of items) {
    const ib = item.bounds, icx = (ib.minX + ib.maxX) / 2;
    const tiny = ib.width < 0.22 * refH && ib.height < 0.22 * refH;
    const target = glyphs.find(g => {
      const gb = g.bounds;
      const combinedW = Math.max(gb.maxX, ib.maxX) - Math.min(gb.minX, ib.minX);
      if (combinedW > 1.6 * refH) return false;
      const vGap = Math.max(0, Math.max(gb.minY, ib.minY) - Math.min(gb.maxY, ib.maxY));
      if (tiny) return icx >= gb.minX - 0.12 * refH && icx <= gb.maxX + 0.12 * refH &&
        vGap < 0.85 * refH; // نقطتا ÷ قد تتباعدان عن الخط
      const overlap = Math.min(gb.maxX, ib.maxX) - Math.max(gb.minX, ib.minX);
      /* ضربات متقاطعة (+/4): مركز إحداهما داخل نطاق الأخرى ولو كانت رفيعة */
      const gcx = (gb.minX + gb.maxX) / 2;
      const centersCross = vGap < 0.2 * refH &&
        ((icx >= gb.minX - 0.05 * refH && icx <= gb.maxX + 0.05 * refH) ||
         (gcx >= ib.minX - 0.05 * refH && gcx <= ib.maxX + 0.05 * refH));
      return centersCross ||
        (overlap > 0.3 * Math.min(Math.max(ib.width, 1), Math.max(gb.width, 1)) &&
        vGap < 0.5 * refH);
    });
    if (target) { target.strokes.push(item.stroke);
      target.bounds = strokeBounds(target.strokes); }
    else glyphs.push({ strokes: [item.stroke], bounds: ib });
  }
  return glyphs.sort((a, c) => a.bounds.minX - c.bounds.minX);
}
const LOCAL_NOTE = "تعرّف محلي على الأرقام والرموز الرياضية والكسور والأسس " +
  "المرسومة فقط، بلا إنترنت؛ الكلمات العربية تحتاج تصحيحًا يدويًا في المعاينة أو معرّف متصفح.";

/* ضربات جهة واحدة من خط كسر: بذرة قريبة من الخط ثم توسّع عنقودي بعيدًا عنه
   (يضم أجزاء الرمز الواحد كشرطة + الأفقية وسالب البسط) */
function fractionSideStrokes(items, bar, claimed, above) {
  const bb = bar.bounds;
  const side = items.filter(i => {
    if (i === bar || claimed.has(i.stroke)) return false;
    const cx = (i.bounds.minX + i.bounds.maxX) / 2;
    if (cx < bb.minX - 0.18 * bb.width || cx > bb.maxX + 0.18 * bb.width) return false;
    return above
      ? i.bounds.maxY <= bb.maxY + 0.06 * bb.width &&
        i.bounds.minY < bb.minY - 0.25 * Math.max(i.bounds.height, 1)
      : i.bounds.minY >= bb.minY - 0.06 * bb.width &&
        i.bounds.maxY > bb.maxY + 0.25 * Math.max(i.bounds.height, 1);
  });
  const picked = [];
  let frontier = above ? bb.minY : bb.maxY, progressed = true;
  while (progressed) {
    progressed = false;
    for (const i of side) {
      if (picked.includes(i)) continue;
      const gap = above ? frontier - i.bounds.maxY : i.bounds.minY - frontier;
      if (gap <= Math.max(1.05 * i.bounds.height, 0.18 * bb.width, 6)) {
        picked.push(i); progressed = true;
      }
    }
    if (picked.length) frontier = above
      ? Math.min(...picked.map(i => i.bounds.minY))
      : Math.max(...picked.map(i => i.bounds.maxY));
  }
  return picked;
}
/* كسر مرسوم: خط أفقي عريض وحده، بسط فوقه ومقام تحته داخل نطاقه الأفقي.
   نقطتا ÷ وحدهما لا تصنعان كسرًا، والسالب/المساواة بلا بسط ومقام فلا يُلمسان. */
function detectFractions(strokes) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds);
  if (items.length < 3) return { fractions: [], rest: strokes || [] };
  const heights = items.map(i => i.bounds.height).filter(h => h > 8)
    .sort((a, c) => a - c);
  const refH = heights.length ? heights[Math.floor(heights.length / 2)] : 0;
  const candidates = items.filter(i => {
    const b = i.bounds;
    if (b.width < Math.max(34, 0.85 * refH)) return false;
    if (b.height > Math.max(7, 0.16 * b.width)) return false;
    return pathLength(normalizeStroke(i.stroke.points || i.stroke)) <= 1.4 * b.width + 8;
  }).sort((a, c) => c.bounds.width - a.bounds.width);
  const claimed = new Set(), fractions = [];
  for (const bar of candidates) {
    if (claimed.has(bar.stroke)) continue;
    const num = fractionSideStrokes(items, bar, claimed, true);
    const den = fractionSideStrokes(items, bar, claimed, false);
    if (!num.length || !den.length) continue;
    const sideWidth = side => Math.max(...side.map(i => i.bounds.maxX)) -
      Math.min(...side.map(i => i.bounds.minX));
    /* جهة من ضربة صغيرة واحدة هي نقطة ÷ لا بسط/مقام؛ بسط متعدد الضربات
       فوق خط طويل ضرباته صغيرة نسبة للخط لكنه كسر حقيقي */
    const sideOk = side => sideWidth(side) <= 1.7 * bar.bounds.width &&
      !(side.length === 1 &&
        ((side[0].bounds.width < 0.11 * bar.bounds.width &&
          side[0].bounds.height < 0.11 * bar.bounds.width) ||
         (side[0].bounds.width < 0.3 * refH &&
          side[0].bounds.height < 0.3 * refH)));
    if (!sideOk(num) || !sideOk(den)) continue;
    if (bar.bounds.width < 0.62 * Math.max(sideWidth(num), sideWidth(den))) continue;
    const all = [bar, ...num, ...den];
    all.forEach(i => claimed.add(i.stroke));
    fractions.push({ barBounds: bar.bounds,
      numerator: num.map(i => i.stroke), denominator: den.map(i => i.stroke),
      bounds: strokeBounds(all.map(i => i.stroke)) });
  }
  return { fractions, rest: (strokes || []).filter(s => !claimed.has(s)) };
}
/* تركيب سطر: رمز صغير مرتفع بعد أساس يُقرأ أسًّا (x^2)، ومتتالية الأس
   (x^12، x^-2) بلا تكرار ^؛ و× قبل أس مباشرة هي x مرسومة بشكل الضرب */
function renderLineTokens(tokens) {
  const sorted = [...tokens].sort((a, c) => a.sortX - c.sortX);
  let out = "", inSup = false;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i], prev = sorted[i - 1];
    const baseOk = prev && (prev.fraction || prev.char === "×" ||
      /[0-9٠-٩A-Za-zسصعπ)]/.test(prev.char || ""));
    if (t.raised && (inSup || baseOk)) {
      if (!inSup) {
        if (prev.char === "×") out = out.slice(0, -1) + "x";
        // A superscript attached to a fraction token applies to the entire
        // fraction, not only its denominator (ordinary operator precedence).
        if (prev.fraction) out = out.slice(0, -prev.char.length) + "(" + prev.char + ")";
        out += "^"; inSup = true;
      }
      out += t.char || "؟";
    } else { inSup = false; out += t.char || "؟"; }
  }
  return out;
}
function recognizeMathExpression(strokes, options = {}) {
  const { fractions, rest } = detectFractions(strokes || []);
  const allGlyphs = [], lines = [];
  for (const line of groupStrokesIntoLines(rest)) {
    const glyphs = groupStrokesIntoGlyphs(line.strokes);
    if (!glyphs.length) continue;
    const maxH = Math.max(...glyphs.map(g => g.bounds.height), 1);
    const tallGlyphs = glyphs.filter(g => g.bounds.height > 0.4 * maxH);
    const tall = tallGlyphs.map(g => g.bounds.height).sort((a, c) => a - c);
    const refH = tall.length ? tall[Math.floor(tall.length / 2)] : maxH;
    /* مرجع الأس من أطول رمز وأدنى قاع: الوسيط ينهار حين أغلب الرموز
       صغيرة لأنها الأس نفسه (x^12) */
    const baseline = Math.max(...tallGlyphs.map(g => g.bounds.maxY));
    const topRef = Math.min(...tallGlyphs.map(g => g.bounds.minY));
    const tokens = [];
    for (const g of glyphs) {
      let r;
      if (g.bounds.height < 0.2 * refH && g.bounds.width < 0.25 * refH && glyphs.length > 1)
        r = { char: ".", confidence: 0.85, alternatives: [] };
      else if (g.bounds.height < 0.22 * refH && g.bounds.width > 0.3 * refH && glyphs.length > 1)
        r = { char: "-", confidence: 0.85, alternatives: [] };
      else r = recognizeGlyph(g.strokes,
        { ...options, minSize: Math.min(18, refH * 0.25) });
      const token = { ...r, bounds: g.bounds, strokeCount: g.strokes.length,
        sortX: g.bounds.minX,
        /* أس مرتفع: أصغر من الأساس بوضوح وقاعه فوق خط الأساس بثلث الارتفاع؛
           رموز العمليات لا تصير أسًّا (المساواة قصيرة ووسطية) عدا سالب الأس */
        raised: glyphs.length > 1 && g.bounds.height <= 0.72 * maxH &&
          g.bounds.maxY < baseline - 0.3 * maxH &&
          g.bounds.minY <= topRef + (r.char === "-" ? 0.5 : 0.38) * maxH &&
          /* سالب الأس أضيق بوضوح من سالب العملية العادي */
          (r.char !== "-" || g.bounds.width <= 0.6 * maxH) &&
          !/[=<>+×÷/]/.test(r.char || "") };
      tokens.push(token); allGlyphs.push(token);
    }
    lines.push({ tokens, height: line.bounds.height,
      centerY: (line.bounds.minY + line.bounds.maxY) / 2 });
  }
  for (const f of fractions) {
    const num = recognizeMathExpression(f.numerator, options);
    const den = recognizeMathExpression(f.denominator, options);
    allGlyphs.push(...num.glyphs, ...den.glyphs);
    const token = { char: `(${num.text || "؟"})/(${den.text || "؟"})`,
      confidence: (num.confidence + den.confidence) / 2, alternatives: [],
      bounds: f.bounds, sortX: f.barBounds.minX, fraction: true, raised: false,
      strokeCount: f.numerator.length + f.denominator.length + 1 };
    const barCenterY = (f.barBounds.minY + f.barBounds.maxY) / 2;
    let target = null, best = Infinity;
    for (const l of lines) {
      const d = Math.abs(l.centerY - barCenterY);
      if (d < best) { best = d; target = l; }
    }
    if (target && best < Math.max(0.75 * target.height, 0.5 * f.bounds.height)) {
      target.tokens.push(token);
      /* أس وحده بعد كسر: لا أساس في سطر البقايا ليُقاس عليه، فيُقاس على الكسر */
      const after = target.tokens.filter(t => t !== token && t.sortX > token.sortX)
        .sort((a, c) => a.sortX - c.sortX)[0];
      if (after && after.bounds.height <= 0.45 * f.bounds.height &&
          after.bounds.maxY < barCenterY &&
          after.bounds.minY <= f.bounds.minY + 0.3 * f.bounds.height)
        after.raised = true;
    }
    else lines.push({ tokens: [token], centerY: barCenterY, height: f.bounds.height });
  }
  lines.sort((a, c) => a.centerY - c.centerY);
  const recognized = allGlyphs.filter(g => g.char).length;
  const text = recognized
    ? lines.map(l => renderLineTokens(l.tokens)).join(" ") : "";
  return { text, glyphs: allGlyphs, engine: "local-template", isMock: false,
    alternatives: [], note: LOCAL_NOTE,
    confidence: allGlyphs.length
      ? allGlyphs.reduce((a, g) => a + g.confidence, 0) / allGlyphs.length : 0 };
}
function createLocalRecognizer(options = {}) {
  return { name: "local-template", isMock: false,
    async recognize(strokes) { return recognizeMathExpression(strokes, options); } };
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
  let nativeError = null;
  if (native) {
    try {
      const r = await native.recognize(strokes);
      if (r && r.text) return r;
    } catch (e) { nativeError = String(e && e.message || e); }
  }
  /* بلا معرّف متصفح: التعرّف المحلي على الأرقام/الرموز قبل البديل التجريبي */
  if (options.local !== false) {
    const local = recognizeMathExpression(strokes, options);
    if (local.text && local.confidence >= 0.22)
      return nativeError ? { ...local, nativeError } : local;
    const mock = await createMockRecognizer().recognize(strokes);
    return { ...mock, localAttempt: local,
      ...(nativeError ? { nativeError } : {}) };
  }
  const mock = await createMockRecognizer().recognize(strokes);
  return nativeError ? { ...mock, nativeError } : mock;
}

/* جلسة كتابة: تحتفظ بالأصل وتدعم التجميل/الاستبدال/التراجع منطقيًا */
class HandwritingSession {
  constructor() { this.strokes = []; this.rawStrokes = []; this.history = []; }
  addStroke(points, style = {}) {
    const pts = normalizeStroke(points);
    if (pts.length) {
      const stroke = { ...style, points: pts };
      this.rawStrokes = this.rawStrokes.concat(stroke);
      this.strokes = this.strokes.concat(stroke);
      this.history = [];
    }
    return this.strokes.length;
  }
  get bounds() { return strokeBounds(this.strokes); }
  beautify(options) {
    this.history.push(this.strokes);
    this.strokes = beautifyStrokes(this.rawStrokes, options);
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
  clear() { this.strokes = []; this.rawStrokes = []; this.history = []; }
}

const Handwriting = { normalizeStroke, resampleStroke, smoothStroke, strokeBounds, groupStrokesIntoLines,
  estimateSkewAngle, beautifyStrokes, detectDirection, layoutReplacementText,
  predictWords, normalizeArabicWord, NEXT_WORD_PHRASES,
  simplifyRdp, detectStrokeShape, snapStrokeToShape, createMockRecognizer, createNativeRecognizer, recognizeHandwriting,
  recognizeGlyph, groupStrokesIntoGlyphs, recognizeMathExpression, createLocalRecognizer, GLYPH_TEMPLATES,
  detectFractions,
  HandwritingSession, PREDICTION_DICTIONARY };

if (typeof module !== "undefined") module.exports = Handwriting;
if (typeof window !== "undefined") window.Handwriting = Handwriting;
