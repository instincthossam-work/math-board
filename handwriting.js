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
  /* النقط الصغيرة (نقطة i/÷/!) تُعالج بعد الضربات الكبيرة: بترتيب minY
     تسبق ساقها/خطها فتفتح سطرًا وحدها وتنفصل عنه باهتزاز بسيط
     (i وحدها وi=i ومقام كسر)؛ المرجع من أكبر بُعد لأن خط ÷ صفري الارتفاع */
  const dims = items.map(i => Math.max(i.bounds.width, i.bounds.height))
    .sort((a, c) => a - c);
  const tallD = dims.filter(d => d > 0.15 * (dims[dims.length - 1] || 1));
  const refPool = tallD.length ? tallD : dims;
  const refD = Math.max(refPool[Math.floor(refPool.length * 0.75)] || 1, 1);
  const isTinyLine = i =>
    i.bounds.width < 0.22 * refD && i.bounds.height < 0.22 * refD;
  const ordered = items.filter(i => !isTinyLine(i))
    .concat(items.filter(isTinyLine));
  const lines = [];
  for (const item of ordered) {
    /* أقرب سطر مطابق بتباعد المركزين: نقطة i في سطر ثانٍ كانت تلتحق
       بالسطر فوقها لأنه أول مطابق فيتحول x إلى t وتفقد i نقطتها */
    let line = null, lineScore = Infinity;
    for (const l of lines) {
      const overlap = Math.min(l.bounds.maxY, item.bounds.maxY) - Math.max(l.bounds.minY, item.bounds.minY);
      const centerGap = Math.abs((l.bounds.minY + l.bounds.maxY) / 2 -
        (item.bounds.minY + item.bounds.maxY) / 2);
      const typical = Math.max(l.bounds.height || 1, item.bounds.height || 1);
      /* نقطة صغيرة محاذية أفقيًا لضربة في السطر (نقطة ! أو ÷) لا تفتح
         سطرًا وحدها ولو ابتعدت عن خطها قليلًا */
      const icx = (item.bounds.minX + item.bounds.maxX) / 2;
      /* سطر خط ÷ وحده ارتفاعه صفر: مقياس النقطة من عرض الخط مقيدًا
         بحجم النقطة حتى لا يبتلع سطر طويل نقطة سطر تحته */
      const dotTypical = Math.max(typical, Math.min(0.5 * l.bounds.width,
        12 * Math.max(item.bounds.width, item.bounds.height, 1)));
      /* فجوة الحافة لا تباعد المركزين: مركز سطر ÷ يصعد بعد ضم نقطته
         العلوية فتبدو السفلية بعيدة عنه وهي ملاصقة لحافة السطر */
      const dotEdgeGap = Math.max(0, Math.max(l.bounds.minY, item.bounds.minY) -
        Math.min(l.bounds.maxY, item.bounds.maxY));
      const dotMerge = item.bounds.height < 0.22 * dotTypical &&
        item.bounds.width < 0.35 * dotTypical && dotEdgeGap < dotTypical &&
        icx >= l.bounds.minX - 0.3 * dotTypical &&
        icx <= l.bounds.maxX + 0.3 * dotTypical;
      /* سطران كلٌّ منهما شرطة أفقية واحدة محاذية للأخرى عرضًا وموضعًا:
         شرطتا = وحدهما بلا جيران يرسّخان السطر، لا سطرا نص منفصلان */
      const isLineBar = b => b.height <= Math.max(6, 0.18 * b.width);
      const xOverlap = Math.min(l.bounds.maxX, item.bounds.maxX) -
        Math.max(l.bounds.minX, item.bounds.minX);
      const barMerge = l.strokes.length === 1 && isLineBar(l.bounds) &&
        isLineBar(item.bounds) &&
        xOverlap > 0.7 * Math.min(l.bounds.width, item.bounds.width) &&
        Math.min(l.bounds.width, item.bounds.width) >
          0.55 * Math.max(l.bounds.width, item.bounds.width) &&
        centerGap < 0.75 * Math.min(l.bounds.width, item.bounds.width);
      /* ساق ضيقة تبدأ ملامسةً قاعَ السطر داخل نطاقه الأفقي: ساق y تحت
         ذراعيها (مركزاها يتباعدان بقدر ارتفاعهما فينفصلان سطرين باهتزاز
         بسيط)؛ سطر ثانٍ حقيقي يبدأ أسفل بفجوة أكبر من ربع ارتفاع ضربته */
      const stemMerge = item.bounds.width < 0.4 * typical &&
        item.bounds.height > 0.5 * typical &&
        item.bounds.minY - l.bounds.maxY < 0.25 * item.bounds.height &&
        item.bounds.minY > l.bounds.minY &&
        icx >= l.bounds.minX - 0.1 * typical &&
        icx <= l.bounds.maxX + 0.1 * typical;
      const match = barMerge || stemMerge ||
        overlap > 0.3 * Math.min(l.bounds.height || 1, item.bounds.height || 1) ||
        centerGap < typical || dotMerge;
      if (match && centerGap < lineScore) { line = l; lineScore = centerGap; }
    }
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
    .replace(/ؤ/g, "و").replace(/ئ/g, "ي")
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
   ومتغيرات شائعة (س/ص/ع/x/y/n/a/f/t/e/θ/k/m/b/r/d/s/z/g/i/j/c/o/l/p/q/h/u/v/w/π) — ليست قراءة كلمات عربية. */
function arcPts(cx, cy, rx, ry, a0, a1, n = 18) {
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n;
    out.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
  return out;
}
/* لانهاية ∞: منحنى جيرونو بضربة واحدة تعبر المركز (حلقتان أفقيتان)؛
   t0 نقطة البدء (مركز/طرف أيمن/طرف أيسر/قمة الحلقة اليسرى) وry ضعف
   نصف الارتفاع لأن sin·cos أقصاها 0.5 */
function infPts(cx, cy, rx, ry, t0, n = 32) {
  const out = [];
  for (let i = 0; i <= n; i++) { const t = t0 + i / n * Math.PI * 2;
    out.push([cx + Math.cos(t) * rx, cy + Math.sin(t) * Math.cos(t) * ry]); }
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
  /* علاقات مركّبة: شيفرون فوق خط (≤/≥، والخط قد يميل مع ذراع الشيفرون)
     ومساواة يعبرها خط مائل (≠ بأي اتجاه ميل) */
  ["≤", [[[0.8, 0.08], [0.2, 0.38], [0.8, 0.68]], [[0.18, 0.9], [0.82, 0.9]]]],
  ["≤", [[[0.8, 0.08], [0.2, 0.38], [0.8, 0.66]], [[0.24, 0.88], [0.82, 0.76]]]],
  ["≥", [[[0.2, 0.08], [0.8, 0.38], [0.2, 0.68]], [[0.18, 0.9], [0.82, 0.9]]]],
  ["≥", [[[0.2, 0.08], [0.8, 0.38], [0.2, 0.66]], [[0.18, 0.76], [0.76, 0.88]]]],
  ["≠", [[[0.12, 0.32], [0.88, 0.32]], [[0.12, 0.62], [0.88, 0.62]],
         [[0.7, 0.06], [0.3, 0.94]]]],
  ["≠", [[[0.12, 0.32], [0.88, 0.32]], [[0.12, 0.62], [0.88, 0.62]],
         [[0.3, 0.06], [0.7, 0.94]]]],
  /* سهم →: عمود أفقي ورأس شيفرون يمينًا، بضربة عمود+ذراع وضربة ذراع
     أو عمود وشيفرون كامل أو رأس صغير؛ شرطة - بلا رأس وشيفرون > بلا
     عمود و≥ بخط تحت الشيفرون لا تحققانه */
  ["→", [[[0.12, 0.5], [0.86, 0.5], [0.62, 0.26]], [[0.86, 0.5], [0.62, 0.74]]]],
  ["→", [[[0.1, 0.5], [0.88, 0.5]], [[0.64, 0.24], [0.88, 0.5], [0.64, 0.76]]]],
  ["→", [[[0.14, 0.52], [0.84, 0.48], [0.66, 0.32]], [[0.84, 0.48], [0.68, 0.66]]]],
  /* لانهاية ∞: حلقتان أفقيتان بضربة واحدة تعبر المركز، بنقاط بدء
     ونسب عرض/ارتفاع مختلفة وحلقة يمنى أكبر يدويًا؛ أعرض من طولها
     فلا تلتبس بـ8 العمودية، وبضربة واحدة فلا تبتلع oo (دائرتين
     منفصلتين تبقيان حرفين) ولا x (ضربتين مستقيمتين متقاطعتين) */
  ["∞", [infPts(0.5, 0.5, 0.42, 0.52, Math.PI / 2)]],
  ["∞", [infPts(0.5, 0.5, 0.38, 0.62, 0)]],
  ["∞", [infPts(0.5, 0.5, 0.44, 0.44, Math.PI)]],
  ["∞", [infPts(0.5, 0.5, 0.4, 0.56, Math.PI * 0.75)]],
  ["∞", [[[0.5, 0.5], [0.38, 0.32], [0.22, 0.28], [0.12, 0.4], [0.14, 0.58],
          [0.28, 0.7], [0.44, 0.64], [0.56, 0.5], [0.68, 0.34], [0.84, 0.3],
          [0.92, 0.44], [0.88, 0.62], [0.72, 0.72], [0.58, 0.62], [0.5, 0.5]]]],
  /* مضروب: خط عمودي (مستقيم أو مائل أو بخطاف كالواحد) فوق نقطة؛
     النقطة هي الفارق عن 1 و|، ونقطة i فوق الخط لا تحققه */
  ["!", [[[0.5, 0.06], [0.5, 0.68]], [[0.47, 0.88], [0.53, 0.94]]]],
  ["!", [[[0.45, 0.06], [0.53, 0.7]], [[0.48, 0.88], [0.54, 0.94]]]],
  ["!", [[[0.3, 0.26], [0.53, 0.06], [0.54, 0.68]], [[0.5, 0.88], [0.56, 0.94]]]],
  ["!", [[[0.5, 0.06], [0.5, 0.68]], arcPts(0.5, 0.9, 0.07, 0.07, 0, Math.PI * 2, 12)]],
  ["√", [[[0.05, 0.55], [0.26, 0.56], [0.41, 0.9], [0.62, 0.1], [0.96, 0.1]]]],
  ["%", [arcPts(0.25, 0.25, 0.17, 0.17, 0, Math.PI * 2, 12),
         [[0.8, 0.08], [0.2, 0.92]], arcPts(0.75, 0.75, 0.17, 0.17, 0, Math.PI * 2, 12)]],
  ["π", [[[0.12, 0.24], [0.88, 0.24]], [[0.32, 0.24], [0.3, 0.9]], [[0.68, 0.24], [0.7, 0.9]]]],
  /* متغير n: ساقان وقوس علوي، بضربة واحدة أو ضربتين أو قوس مدبب؛
     يفتح n! وx^n و2n، والقوس المزدوج (m) وسقف π لا يحققانه */
  ["n", [[[0.3, 0.92], [0.3, 0.14], [0.32, 0.38], [0.44, 0.2],
          [0.6, 0.18], [0.7, 0.34], [0.7, 0.92]]]],
  ["n", [[[0.26, 0.12], [0.26, 0.92]],
         [[0.26, 0.42], [0.44, 0.18], [0.64, 0.2], [0.74, 0.4], [0.74, 0.92]]]],
  ["n", [[[0.24, 0.92], [0.24, 0.3], [0.5, 0.12], [0.76, 0.3], [0.76, 0.92]]]],
  /* متغير a أحادي الطابق: حلقة يسار وساق يمنى مستقيمة حتى خط الأساس،
     بضربتين أو ضربة واحدة أو خطاف قدم؛ ذيل 9 المنحني لليسار وحلقة 0
     بلا ساق لا يحققانه */
  ["a", [arcPts(0.43, 0.53, 0.27, 0.33, -Math.PI / 2, Math.PI * 1.5),
         [[0.68, 0.18], [0.68, 0.88]]]],
  ["a", [[[0.68, 0.3], [0.5, 0.18], [0.3, 0.3], [0.26, 0.55], [0.37, 0.76],
          [0.56, 0.78], [0.68, 0.64], [0.68, 0.2], [0.68, 0.88]]]],
  ["a", [arcPts(0.42, 0.52, 0.27, 0.32, -Math.PI / 2, Math.PI * 1.5),
         [[0.67, 0.2], [0.67, 0.82], [0.77, 0.88]]]],
  /* حرف f: خطاف علوي ينحني يمينًا وساق طويلة وشرطة عرضية فوق المنتصف،
     بشرطة مائلة أو خطاف قدم؛ تقاطع + في المنتصف بلا خطاف ولا يُقرأ f */
  ["f", [[[0.72, 0.14], [0.52, 0.07], [0.42, 0.24], [0.42, 0.92]],
         [[0.24, 0.44], [0.68, 0.42]]]],
  ["f", [[[0.64, 0.1], [0.47, 0.17], [0.44, 0.92]],
         [[0.25, 0.4], [0.7, 0.48]]]],
  ["f", [[[0.74, 0.16], [0.54, 0.08], [0.44, 0.26], [0.44, 0.84], [0.57, 0.92]],
         [[0.24, 0.46], [0.67, 0.44]]]],
  /* حرف t: ساق وسطى بلا خطاف علوي وشرطة عرضية فوق المنتصف وخطاف سفلي
     ينحني يمينًا، بشرطة مائلة أو ساق مستقيمة؛ خطاف f العلوي وساقها اليسرى
     وتقاطع + في المنتصف تمامًا لا يحققانه */
  ["t", [[[0.5, 0.08], [0.5, 0.78], [0.58, 0.9], [0.7, 0.92]],
         [[0.22, 0.38], [0.78, 0.36]]]],
  ["t", [[[0.52, 0.08], [0.5, 0.8], [0.62, 0.92]],
         [[0.24, 0.34], [0.76, 0.44]]]],
  ["t", [[[0.48, 0.1], [0.46, 0.9]],
         [[0.21, 0.36], [0.79, 0.34]]]],
  /* حرف e (عدد أويلر): حلقة علوية صغيرة تعبرها شرطة أفقية وبطن مفتوح
     يمينًا من أسفل، بضربة واحدة أو شرطة وقوس أو حلقة ضيقة؛ ذيل 9 النازل
     لليسار وحلقة 6 السفلية المغلقة وساق a اليمنى حتى الأساس لا تحققانه */
  ["e", [[[0.31, 0.45], [0.67, 0.43], [0.69, 0.29], [0.55, 0.15],
          [0.37, 0.17], [0.27, 0.33], [0.27, 0.59], [0.37, 0.79],
          [0.55, 0.89], [0.73, 0.79]]]],
  ["e", [[[0.27, 0.43], [0.73, 0.43]],
         [[0.75, 0.29], [0.55, 0.15], [0.33, 0.21], [0.25, 0.47],
          [0.33, 0.73], [0.53, 0.89], [0.75, 0.77]]]],
  ["e", [[[0.35, 0.47], [0.63, 0.45], [0.65, 0.31], [0.53, 0.19],
          [0.39, 0.23], [0.31, 0.41], [0.35, 0.65], [0.47, 0.83],
          [0.67, 0.85], [0.77, 0.71]]]],
  /* حرف θ (ثيتا، زاوية): بيضاوي مغلق تعبره شرطة أفقية في المنتصف تمامًا،
     بشرطة كاملة أو قصيرة لا تلمس الجانبين أو ضربة واحدة أو بيضاوي مستدير؛
     بطن e المفتوح يمينًا وشرطتها فوق المنتصف و0 بلا شرطة وخصر 8 المضغوط
     وساق a اليمنى لا تحققانه */
  ["θ", [arcPts(0.5, 0.5, 0.3, 0.42, -Math.PI / 2, Math.PI * 1.5),
         [[0.3, 0.5], [0.7, 0.5]]]],
  ["θ", [arcPts(0.5, 0.5, 0.3, 0.42, -Math.PI / 2, Math.PI * 1.5),
         [[0.36, 0.5], [0.64, 0.5]]]],
  ["θ", [[[0.32, 0.5], [0.68, 0.5], [0.72, 0.36], [0.62, 0.16],
          [0.42, 0.1], [0.26, 0.26], [0.24, 0.52], [0.34, 0.78],
          [0.54, 0.9], [0.72, 0.76], [0.78, 0.52], [0.7, 0.5]]]],
  ["θ", [arcPts(0.5, 0.52, 0.34, 0.36, -Math.PI / 2, Math.PI * 1.5),
         [[0.28, 0.52], [0.72, 0.52]]]],
  /* حرف k (ثابت/تناسب): ساق عمودية كاملة يسارًا وذراعان مائلتان تلتقيان
     بها قرب المنتصف، بضربتين أو ثلاث أو ضربة واحدة أو ذراعين منحنيتين؛
     شرطة t الأفقية وخطاف f العلوي وتقاطع x وشيفرون < بلا ساق لا تحققانه */
  ["k", [[[0.3, 0.08], [0.3, 0.92]], [[0.72, 0.3], [0.34, 0.58], [0.74, 0.92]]]],
  ["k", [[[0.3, 0.08], [0.3, 0.92]], [[0.7, 0.28], [0.36, 0.54]],
         [[0.42, 0.62], [0.74, 0.92]]]],
  ["k", [[[0.3, 0.92], [0.3, 0.08], [0.3, 0.54], [0.7, 0.28],
          [0.38, 0.58], [0.74, 0.92]]]],
  ["k", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.72, 0.26], [0.5, 0.4], [0.36, 0.55], [0.54, 0.74], [0.74, 0.92]]]],
  /* حرف m (الميل/الكتلة): ثلاث سيقان عمودية حتى خط الأساس وقوسان
     علويان بينها، بضربة واحدة أو ساق وقوسين أو قوسين مستديرين أو
     مدببين؛ قوس n الواحد وسقف π وأسنان س فوق بطنها لا تحققانه */
  ["m", [[[0.16, 0.92], [0.16, 0.14], [0.19, 0.37], [0.31, 0.19],
          [0.44, 0.35], [0.44, 0.92], [0.47, 0.37], [0.6, 0.19],
          [0.73, 0.35], [0.73, 0.92]]]],
  ["m", [[[0.17, 0.13], [0.17, 0.92]],
         [[0.17, 0.41], [0.3, 0.17], [0.44, 0.35], [0.44, 0.92],
          [0.47, 0.37], [0.6, 0.17], [0.74, 0.35], [0.74, 0.92]]]],
  ["m", [[[0.15, 0.92], [0.15, 0.22], [0.17, 0.39], [0.28, 0.21],
          [0.42, 0.33], [0.42, 0.92], [0.45, 0.35], [0.58, 0.21],
          [0.72, 0.33], [0.72, 0.92]]]],
  ["m", [[[0.16, 0.92], [0.16, 0.17], [0.3, 0.41], [0.44, 0.17],
          [0.44, 0.92], [0.45, 0.41], [0.58, 0.41], [0.72, 0.17],
          [0.72, 0.92]]]],
  /* حرف b (المقطع/معامل التربيعية): ساق عمودية طويلة يسارًا حتى خط
     الأساس وبطن سفلي مغلق يمينها، بضربتين أو ضربة واحدة أو بطن مسطح
     أو مدبب؛ منحنى 6 الصاعد بلا ساق وذراعا k المائلتان وحلقة a بساقها
     اليمنى وشرطة e فوق بطنها المفتوح لا تحققانه */
  ["b", [[[0.3, 0.08], [0.3, 0.92]],
         arcPts(0.52, 0.66, 0.26, 0.26, -Math.PI / 2, Math.PI * 1.5)]],
  ["b", [[[0.3, 0.08], [0.3, 0.92], [0.34, 0.66], [0.52, 0.48],
          [0.72, 0.58], [0.74, 0.78], [0.58, 0.92], [0.3, 0.92]]]],
  ["b", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.48], [0.58, 0.44], [0.76, 0.6], [0.72, 0.84],
          [0.5, 0.92], [0.3, 0.9]]]],
  ["b", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.5], [0.56, 0.46], [0.76, 0.66], [0.56, 0.9],
          [0.3, 0.9]]]],
  /* حرف r (نصف القطر): ساق عمودية يسارًا حتى خط الأساس وكتف علوي أيمن
     صغير لا ينزل إلى الأساس، بضربة واحدة أو ضربتين أو سقف مسطح أو كتف
     صغير؛ قوس n النازل بساق يمنى للأساس وقوسا m وشرطة e فوق بطنها
     وذراعا k المائلتان لا تحققانه */
  ["r", [[[0.3, 0.92], [0.3, 0.14], [0.34, 0.38], [0.48, 0.2],
          [0.64, 0.24], [0.7, 0.42]]]],
  ["r", [[[0.28, 0.14], [0.28, 0.92]],
         [[0.28, 0.4], [0.46, 0.2], [0.64, 0.26], [0.68, 0.46]]]],
  ["r", [[[0.3, 0.92], [0.3, 0.16], [0.52, 0.16], [0.68, 0.3],
          [0.6, 0.48]]]],
  ["r", [[[0.32, 0.9], [0.32, 0.3], [0.5, 0.14], [0.68, 0.3]]]],
  /* حرف d (التفاضل dx وdy/dx): بطن سفلي مغلق يسارًا قمته قرب المنتصف
     وساق يمنى طويلة تصعد فوقه حتى الأعلى وتنزل لخط الأساس، بضربتين أو
     ضربة واحدة أو بطن صغير أو مسطح؛ حلقة a الأعلى بساقها الأقصر وبطن b
     بساقه اليسرى وذيل 9 المنحني وحلقة 0 بلا ساق لا تحققانه */
  ["d", [arcPts(0.48, 0.68, 0.25, 0.24, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.08], [0.7, 0.92]]]],
  ["d", [[[0.7, 0.08], [0.7, 0.92], [0.66, 0.68], [0.48, 0.52],
          [0.28, 0.58], [0.26, 0.78], [0.42, 0.92], [0.7, 0.92]]]],
  ["d", [arcPts(0.5, 0.7, 0.22, 0.22, -Math.PI / 2, Math.PI * 1.5),
         [[0.68, 0.08], [0.68, 0.92]]]],
  ["d", [[[0.7, 0.54], [0.44, 0.5], [0.24, 0.66], [0.44, 0.9],
          [0.7, 0.9]], [[0.7, 0.08], [0.7, 0.92]]]],
  /* حرف s (متغير المسافة/القوس وأول sin): منحنى مزدوج أملس قمته منحنية
     وجانبه الأيسر العلوي منحنى لا عمودي، بقياسي أو مسطح أو ضيق أو زاوي؛
     قمة 5 المسطحة وجانبها الأيسر العمودي وخصر 3 المفتوح يمينًا وبطن ع
     لا تحققانه، و5 منحنية بلا جانب عمودي منطقة غموض شكلية معه */
  ["s", [[[0.72, 0.18], [0.52, 0.08], [0.32, 0.16], [0.3, 0.34],
          [0.48, 0.48], [0.68, 0.6], [0.7, 0.8], [0.5, 0.92], [0.28, 0.84]]]],
  ["s", [[[0.72, 0.22], [0.52, 0.1], [0.34, 0.16], [0.3, 0.3],
          [0.42, 0.46], [0.66, 0.58], [0.72, 0.78], [0.52, 0.92], [0.3, 0.86]]]],
  ["s", [[[0.68, 0.2], [0.5, 0.1], [0.34, 0.2], [0.36, 0.38],
          [0.56, 0.5], [0.66, 0.68], [0.56, 0.88], [0.34, 0.9], [0.26, 0.8]]]],
  ["s", [[[0.7, 0.2], [0.44, 0.12], [0.34, 0.38], [0.66, 0.58],
          [0.68, 0.84], [0.34, 0.9]]]],
  /* حرف z (المتغير الثالث مع x وy والعدد المركّب): شريط علوي مسطح وقطر
     مستقيم نازل لليسار وشريط سفلي مسطح، بقياسي أو مشطوب أو منحنى القطر
     قليلًا؛ قمة 2 المنحنية النازلة يمينًا وقاعدتها بعد منحنى لا يحققانه،
     و2 زاوية بقمة مسطحة وقطر مستقيم منطقة غموض شكلية معه */
  ["z", [[[0.24, 0.1], [0.78, 0.1], [0.26, 0.9], [0.8, 0.9]]]],
  ["z", [[[0.22, 0.12], [0.8, 0.12], [0.24, 0.88], [0.82, 0.88]],
         [[0.38, 0.52], [0.64, 0.48]]]],
  ["z", [[[0.26, 0.14], [0.74, 0.1], [0.5, 0.5], [0.28, 0.86],
          [0.76, 0.9]]]],
  ["z", [[[0.24, 0.12], [0.76, 0.12], [0.62, 0.42], [0.4, 0.66],
          [0.26, 0.88], [0.78, 0.88]]]],
  /* حرف g (دالة ثانية g(x) وثابت الجاذبية): حلقة علوية وساق يمنى تنزل تحت
     خط الأساس وتنحني يسارًا بخطاف، بضربتين أو ضربة واحدة أو حلقة سفلية
     مغلقة أو خطاف أعمق؛ حلقة a بساقها القصيرة الواقفة على الأساس وذيل 9
     المنحني بلا خطاف وحلقة d السفلية بساقها الصاعدة لا تحققانه، وg بذيل
     قصير لا ينزل تحت الأساس منطقة غموض شكلية مع a */
  ["g", [arcPts(0.46, 0.44, 0.26, 0.28, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.2], [0.7, 0.78], [0.56, 0.94], [0.32, 0.92], [0.26, 0.8]]]],
  ["g", [[[0.7, 0.26], [0.52, 0.16], [0.3, 0.26], [0.26, 0.48], [0.4, 0.66],
          [0.6, 0.64], [0.7, 0.5], [0.7, 0.8], [0.54, 0.95], [0.3, 0.9]]]],
  ["g", [arcPts(0.48, 0.34, 0.24, 0.22, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.18], [0.7, 0.72], [0.56, 0.9], [0.32, 0.88], [0.26, 0.74],
          [0.44, 0.64], [0.68, 0.68]]]],
  ["g", [arcPts(0.45, 0.42, 0.25, 0.27, -Math.PI / 2, Math.PI * 1.5),
         [[0.68, 0.18], [0.7, 0.62], [0.62, 0.86], [0.42, 0.96],
          [0.24, 0.88]]]],
  /* i: نقطة فوق ساق قصيرة (وحدة تخيلية وsin)؛ النقطة فارقها عن 1 و|،
     وموضعها فوق الساق فارقها عن !؛ نقطة دائرية وعوارض وخطاف وقصيرة
     وطويلة ومائلة ونقطة قريبة. بلا نقطة لا تُميَّز عن 1 */
  ["i", [[[0.5, 0.4], [0.5, 0.92]], [[0.47, 0.12], [0.53, 0.18]]]],
  ["i", [[[0.5, 0.4], [0.5, 0.92]], arcPts(0.5, 0.15, 0.07, 0.07, 0, Math.PI * 2, 12)]],
  ["i", [[[0.5, 0.4], [0.5, 0.92]], arcPts(0.5, 0.15, 0.1, 0.1, 0, Math.PI * 2, 12)]],
  ["i", [[[0.3, 0.4], [0.7, 0.4], [0.5, 0.42], [0.5, 0.9], [0.3, 0.92], [0.7, 0.92]],
         [[0.47, 0.12], [0.53, 0.18]]]],
  ["i", [[[0.38, 0.46], [0.5, 0.4], [0.5, 0.86], [0.4, 0.94]],
         [[0.47, 0.12], [0.53, 0.18]]]],
  ["i", [[[0.5, 0.55], [0.5, 0.92]], [[0.47, 0.3], [0.53, 0.36]]]],
  ["i", [[[0.5, 0.3], [0.5, 0.92]], [[0.47, 0.08], [0.53, 0.14]]]],
  ["i", [[[0.56, 0.4], [0.44, 0.92]], [[0.58, 0.12], [0.64, 0.18]]]],
  ["i", [[[0.5, 0.4], [0.5, 0.92]], [[0.47, 0.26], [0.53, 0.32]]]],
  /* j حارسة: ساق تنزل تحت خط الأساس بخطاف يساري؛ بلا قوالبها كانت
     تُسرق i كاملة لأن النقطة والساق وحدهما لا يكفيان للتمييز */
  ["j", [[[0.55, 0.4], [0.55, 0.95], [0.42, 1.12], [0.28, 1.08]],
         [[0.52, 0.12], [0.58, 0.18]]]],
  ["j", [[[0.55, 0.42], [0.52, 0.9], [0.4, 1.1], [0.26, 1.04], [0.24, 0.94]],
         arcPts(0.55, 0.15, 0.07, 0.07, 0, Math.PI * 2, 12)]],
  ["j", [[[0.34, 0.4], [0.72, 0.4], [0.54, 0.42], [0.54, 0.94], [0.42, 1.12],
          [0.28, 1.08]], [[0.5, 0.12], [0.56, 0.18]]]],
  /* ترقيم حارس: نقطتا : (نسبة x:y) وفاصلة منقوطة بفاصلة سفلية؛
     بلا قوالبها كانت تُقرأ i/j داخل التعبير */
  [":", [[[0.47, 0.28], [0.53, 0.34]], [[0.47, 0.66], [0.53, 0.72]]]],
  [";", [[[0.47, 0.28], [0.53, 0.34]], [[0.54, 0.64], [0.46, 0.8], [0.38, 0.86]]]],
  ["؛", [[[0.47, 0.28], [0.53, 0.34]], [[0.56, 0.62], [0.48, 0.78], [0.38, 0.82]]]],
  /* حرفا c وo (يفتحان cos/cot مع s/t): c قوس مفتوح يمينًا بنهايتين
     منحنيتين للداخل ونسبة عرض/ارتفاع ~0.75، بقياسي وأدور وأضيق ومسطح؛
     وo حلقة مستديرة ~0.94 ببداية علوية أو يمنى أو مائلة أو بيضاوية قليلًا.
     حرّاس: قوسان ( و) أوسع من الأصليين (0.30) حتى لا تخطف c قوسًا واسعًا،
     وصفر أدوَر (0.78) وصفر ببداية يمنى حتى لا تخطف o صفرًا؛ صفر أدور من
     ~0.85 يُقرأ o وo أبيض من ~0.82 تُقرأ 0 (منطقة غموض شكلية كـs/5) */
  ["c", [arcPts(0.52, 0.52, 0.30, 0.34, -0.8, -(2 * Math.PI - 0.8))]],
  ["c", [arcPts(0.52, 0.52, 0.34, 0.32, -0.65, -(2 * Math.PI - 0.65))]],
  ["c", [arcPts(0.52, 0.52, 0.24, 0.36, -0.95, -(2 * Math.PI - 0.95))]],
  ["c", [[[0.74, 0.30], [0.60, 0.18], [0.40, 0.20], [0.26, 0.38],
          [0.26, 0.66], [0.40, 0.84], [0.60, 0.86], [0.74, 0.74]]]],
  ["o", [arcPts(0.5, 0.52, 0.32, 0.34, -Math.PI / 2, Math.PI * 1.5)]],
  ["o", [arcPts(0.5, 0.52, 0.29, 0.35, -Math.PI / 2, Math.PI * 1.5)]],
  ["o", [arcPts(0.5, 0.52, 0.32, 0.34, 0, Math.PI * 2)]],
  ["o", [arcPts(0.5, 0.52, 0.30, 0.33, Math.PI * 0.75, Math.PI * 2.75)]],
  ["(", [arcPts(0.66, 0.5, 0.40, 0.47, Math.PI * 0.55, Math.PI * 1.45)]],
  ["(", [arcPts(0.62, 0.5, 0.44, 0.46, Math.PI * 0.52, Math.PI * 1.48)]],
  [")", [arcPts(0.34, 0.5, 0.40, 0.47, -Math.PI * 0.45, Math.PI * 0.45)]],
  [")", [arcPts(0.38, 0.5, 0.44, 0.46, -Math.PI * 0.48, Math.PI * 0.48)]],
  ["0", [arcPts(0.5, 0.5, 0.36, 0.46, -Math.PI / 2, Math.PI * 1.5)]],
  ["0", [arcPts(0.5, 0.5, 0.32, 0.46, 0, Math.PI * 2)]],
  /* حرف l (يفتح log/lim/ln): حلقة ℓ ضيقة أو واسعة أو بقدم منحنية يمينًا.
     l المستقيمة تمامًا لا تُميَّز عن 1 و| فلا قالب لها؛ تُصحَّح بالسياق
     داخل كلمات الدوال فقط (renderLineTokens). حرّاس: 1 بقاعدة أفقية
     بضربة أو ضربتين حتى لا تخطف l ذات القدم واحدًا بقاعدة */
  ["l", [[[0.38, 0.92], [0.52, 0.3], [0.58, 0.1], [0.64, 0.14],
          [0.56, 0.44], [0.44, 0.8], [0.42, 0.92], [0.58, 0.9]]]],
  ["l", [[[0.42, 0.92], [0.54, 0.12], [0.6, 0.16], [0.52, 0.48],
          [0.46, 0.84], [0.46, 0.92], [0.6, 0.9]]]],
  ["l", [[[0.34, 0.92], [0.5, 0.24], [0.6, 0.08], [0.68, 0.2],
          [0.54, 0.52], [0.4, 0.86], [0.44, 0.92], [0.62, 0.9]]]],
  ["l", [[[0.5, 0.08], [0.5, 0.82], [0.58, 0.92], [0.72, 0.9]]]],
  ["l", [[[0.48, 0.1], [0.48, 0.86], [0.56, 0.92], [0.66, 0.91]]]],
  ["1", [[[0.32, 0.26], [0.54, 0.06], [0.54, 0.94], [0.34, 0.94], [0.74, 0.94]]]],
  ["1", [[[0.5, 0.06], [0.5, 0.94], [0.3, 0.94], [0.7, 0.94]]]],
  /* حرف p (زخم/احتمال p(x)): ساق تنزل تحت الأساس وبطن عند x-height
     يمينها، بضربتين أو ضربة واحدة صاعدة أو بطن مفتوح أو أضيق؛
     P الكبيرة تُقرأ p. حرّاسها في detectAbsolutes: ساقا p متجاورتان
     (pp/pb) كانتا تُدّعيان حدّي قيمة مطلقة |o|o فأُضيفت p لحارس
     الساق الملتصقة ببطنها كـb/r، و9/a/g/d/q حدود شكلية مجاورة */
  ["p", [[[0.3, 0.28], [0.3, 0.94]], arcPts(0.53, 0.47, 0.24, 0.2, -Math.PI / 2, Math.PI * 1.5)]],
  ["p", [[[0.3, 0.94], [0.3, 0.28], [0.34, 0.48], [0.53, 0.28], [0.74, 0.38],
          [0.74, 0.52], [0.56, 0.6], [0.3, 0.58]]]],
  ["p", [[[0.3, 0.26], [0.3, 0.94], [0.3, 0.58], [0.52, 0.62], [0.72, 0.52],
          [0.72, 0.36], [0.52, 0.27], [0.3, 0.3]]]],
  ["p", [[[0.3, 0.3], [0.3, 0.94]], arcPts(0.55, 0.44, 0.26, 0.18, -Math.PI / 2, Math.PI * 1.5)]],
  ["p", [[[0.3, 0.26], [0.3, 0.94]], [[0.3, 0.32], [0.58, 0.28], [0.76, 0.42],
          [0.72, 0.6], [0.5, 0.68], [0.3, 0.66]]]],
  ["p", [[[0.3, 0.32], [0.3, 0.92]], arcPts(0.5, 0.48, 0.2, 0.17, -Math.PI / 2, Math.PI * 1.5)]],
  /* حرف q (شحنة/متغير q(x) وpq): بطن عند x-height يسارًا وساق يمنى تنزل
     تحت الأساس مستقيمة، بضربتين أو ضربة واحدة (بطن ثم ساق أو ساق ثم بطن)
     أو خطاف ذيل يميني أو بطن أضيق أو مفتوح أو نزول أقصر ببطن أطول؛
     خطاف g اليساري المغلق وذيل 9 المنحني لليسار وساق a الواقفة على
     الأساس وساق d الصاعدة لا تحققانه، وq بنزول قصير جدًا منطقة غموض
     شكلية مع a. حارسها في detectAbsolutes: ساقا q متجاورتان (qq) كانتا
     تُدّعيان حدّي قيمة مطلقة o|o| فأُضيفت q لحارس البطن الملتصق بالخط
     الأيمن كـd/a */
  ["q", [arcPts(0.47, 0.47, 0.24, 0.2, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.28], [0.7, 0.94]]]],
  ["q", [[[0.7, 0.34], [0.54, 0.28], [0.32, 0.36], [0.27, 0.54],
          [0.38, 0.68], [0.58, 0.68], [0.7, 0.58], [0.7, 0.94]]]],
  ["q", [[[0.7, 0.94], [0.7, 0.34], [0.66, 0.56], [0.5, 0.68],
          [0.32, 0.64], [0.27, 0.5], [0.38, 0.34], [0.58, 0.28],
          [0.7, 0.38]]]],
  ["q", [arcPts(0.47, 0.47, 0.24, 0.2, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.28], [0.7, 0.88], [0.76, 0.95], [0.84, 0.92]]]],
  ["q", [arcPts(0.5, 0.48, 0.2, 0.17, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.32], [0.7, 0.92]]]],
  ["q", [[[0.7, 0.36], [0.44, 0.3], [0.28, 0.44], [0.3, 0.62],
          [0.5, 0.7], [0.7, 0.64]], [[0.7, 0.3], [0.7, 0.94]]]],
  ["q", [arcPts(0.46, 0.44, 0.25, 0.24, -Math.PI / 2, Math.PI * 1.5),
         [[0.7, 0.24], [0.7, 0.9]]]],
  /* حرف h (دالة h(x) وارتفاع): ساق يسرى صاعدة فوق قوس عند x-height
     وساق يمنى تنزل للأساس، بضربتين أو ضربة واحدة أو قوس أطول أو مدبب
     أو خطاف قدم أو أضيق أو ساق أقصر أو ساق بحلقة؛ قوس n بساق لا تصعد
     فوقه وبطن b المغلق من أسفل وقوسا m وذراعا k المائلتان لا تحققانه،
     وh بساق لا تصعد فوق قوسها منطقة غموض شكلية مع n. حارسها في
     detectAbsolutes: ساقا h متجاورتان (hh/hb) قد تُدّعيان حدّي قيمة
     مطلقة حول قوس الأولى فأُضيفت h لحارس الساق الملتصقة بقوسها كـb/r/p */
  ["h", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.58], [0.42, 0.42], [0.6, 0.42], [0.72, 0.56], [0.72, 0.92]]]],
  ["h", [[[0.3, 0.92], [0.3, 0.08], [0.3, 0.56], [0.44, 0.42],
          [0.62, 0.44], [0.72, 0.58], [0.72, 0.92]]]],
  ["h", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.5], [0.44, 0.34], [0.62, 0.36], [0.72, 0.52], [0.72, 0.92]]]],
  ["h", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.6], [0.52, 0.4], [0.72, 0.58], [0.72, 0.92]]]],
  ["h", [[[0.3, 0.08], [0.3, 0.92]],
         [[0.3, 0.58], [0.42, 0.42], [0.6, 0.42], [0.72, 0.56],
          [0.72, 0.86], [0.81, 0.92]]]],
  ["h", [[[0.34, 0.08], [0.34, 0.92]],
         [[0.34, 0.58], [0.45, 0.43], [0.58, 0.44], [0.67, 0.57], [0.67, 0.92]]]],
  ["h", [[[0.3, 0.26], [0.3, 0.92]],
         [[0.3, 0.58], [0.42, 0.42], [0.6, 0.42], [0.72, 0.56], [0.72, 0.92]]]],
  ["h", [[[0.3, 0.92], [0.37, 0.32], [0.45, 0.12], [0.37, 0.09],
          [0.3, 0.36], [0.3, 0.58], [0.43, 0.43], [0.61, 0.44],
          [0.72, 0.58], [0.72, 0.92]]]],
  /* حروف u/v/w (آخر الأبجدية: تعويض u وسرعة v وعرض w): u كوب مفتوح
     من أعلى بساقين وقاع منحنى، بضربة أو ضربتين بساق يمنى وذيل، ضيقة
     أو واسعة أو مدببة القاع أو قصيرة الساق اليمنى؛ v قطرتان تلتقيان
     في نقطة سفلية، حادة أو منحنية أو ضيقة أو واسعة أو مستديرة القاع
     أو أطول ذراعًا يمنى؛ w قمتان سفليتان مدببتان وقمة وسطى، حادة أو
     مستديرة أو ضيقة أو وسطى قصيرة أو متقاطعة الوسط بضربتين أو واسعة.
     قوس n العلوي وقوسا m وفرع y بساقه النازلة و< المدببة يسارًا وحلقة
     a/o المغلقة من أعلى لا تحققانها؛ u مدببة القاع جدًا منطقة غموض
     شكلية مع v، وv مستديرة القاع جدًا مع u */
  ["u", [[[0.28, 0.14], [0.28, 0.64], [0.37, 0.84], [0.53, 0.9],
          [0.67, 0.81], [0.71, 0.58], [0.71, 0.14]]]],
  ["u", [[[0.28, 0.14], [0.28, 0.6], [0.38, 0.84], [0.55, 0.9],
          [0.69, 0.74]], [[0.71, 0.14], [0.71, 0.88], [0.79, 0.84]]]],
  ["u", [[[0.34, 0.14], [0.34, 0.66], [0.42, 0.86], [0.56, 0.89],
          [0.65, 0.76], [0.66, 0.14]]]],
  ["u", [[[0.2, 0.14], [0.2, 0.62], [0.32, 0.86], [0.52, 0.92],
          [0.72, 0.84], [0.8, 0.58], [0.8, 0.14]]]],
  ["u", [[[0.28, 0.14], [0.3, 0.58], [0.48, 0.9], [0.68, 0.58],
          [0.7, 0.14]]]],
  ["u", [[[0.28, 0.14], [0.28, 0.64], [0.38, 0.85], [0.55, 0.9],
          [0.68, 0.78], [0.7, 0.34]]]],
  ["v", [[[0.24, 0.14], [0.5, 0.9], [0.76, 0.14]]]],
  ["v", [[[0.24, 0.14], [0.34, 0.52], [0.48, 0.88], [0.62, 0.54],
          [0.76, 0.14]]]],
  ["v", [[[0.34, 0.14], [0.5, 0.9], [0.66, 0.14]]]],
  ["v", [[[0.16, 0.14], [0.5, 0.92], [0.84, 0.14]]]],
  ["v", [[[0.24, 0.14], [0.36, 0.64], [0.48, 0.88], [0.6, 0.86],
          [0.76, 0.14]]]],
  ["v", [[[0.26, 0.2], [0.5, 0.9], [0.78, 0.1]]]],
  ["w", [[[0.14, 0.14], [0.3, 0.9], [0.5, 0.3], [0.7, 0.9],
          [0.86, 0.14]]]],
  ["w", [[[0.14, 0.14], [0.22, 0.6], [0.32, 0.88], [0.44, 0.76],
          [0.5, 0.4], [0.58, 0.76], [0.7, 0.88], [0.8, 0.58],
          [0.86, 0.14]]]],
  ["w", [[[0.22, 0.14], [0.36, 0.9], [0.5, 0.36], [0.64, 0.9],
          [0.78, 0.14]]]],
  ["w", [[[0.14, 0.14], [0.3, 0.9], [0.5, 0.52], [0.7, 0.9],
          [0.86, 0.14]]]],
  ["w", [[[0.14, 0.14], [0.32, 0.9], [0.54, 0.24]],
         [[0.46, 0.24], [0.68, 0.9], [0.86, 0.14]]]],
  ["w", [[[0.08, 0.14], [0.28, 0.92], [0.5, 0.28], [0.72, 0.92],
          [0.92, 0.14]]]],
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
function matchGlyphTemplates(strokes, templates, options = {}) {
  const b = strokeBounds(strokes || []);
  const minSize = options.minSize != null ? options.minSize : 18;
  if (!b || Math.hypot(b.width, b.height) < minSize)
    return { char: "", confidence: 0, alternatives: [], tooSmall: true };
  /* chamfer: مسافة أقرب جار بين مجموعتي نقاط، لا تتأثر بترتيب الضربات
     ولا اتجاهها — لازمة لحروف عربية بنقاط (4-5 ضربات) حيث تنفجر
     تبديلات glyphVariants؛ مسار الرياضيات يبقى بالمطابقة المرتبة */
  const variants = options.chamfer
    ? [glyphPointSet(strokes)].filter(Boolean) : glyphVariants(strokes);
  const strokeCount = (strokes || []).length;
  const bestByChar = new Map();
  for (const tpl of templates) {
    let best = Infinity;
    for (const v of variants) {
      let sum = 0;
      if (options.chamfer) {
        const near = (a, c) => Math.min(...c.map(q =>
          Math.hypot(a.x - q.x, a.y - q.y)));
        sum = (v.reduce((acc, q) => acc + near(q, tpl.points), 0) / v.length +
          tpl.points.reduce((acc, q) => acc + near(q, v), 0) /
          tpl.points.length) / 2 * v.length;
      } else {
        for (let i = 0; i < v.length; i++)
          sum += Math.hypot(v[i].x - tpl.points[i].x, v[i].y - tpl.points[i].y);
      }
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
      distance: r.distance,
      confidence: 1 / (1 + (r.distance / 0.075) ** 2) })),
    distance: d0, bounds: b };
}
function recognizeGlyph(strokes, options = {}) {
  return matchGlyphTemplates(strokes, normalizedTemplates(), options);
}
/* تجميع ضربات الرمز الواحد: تداخل أفقي أو نقطة فوق/تحت الرمز (÷)؛
   النقطة العشرية بين رقمين لا تلتصق بهما لأن مركزها خارج نطاقهما */
function groupStrokesIntoGlyphs(strokes) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds)
    .sort((a, c) => (a.bounds.minX + a.bounds.maxX) - (c.bounds.minX + c.bounds.maxX));
  if (!items.length) return [];
  const heights = items.map(i => i.bounds.height).sort((a, c) => a - c);
  /* مرجع الارتفاع من الضربات ذات الارتفاع الحقيقي فقط: شرطتا = ونقطة !
     شبه صفرية الارتفاع، وإدخالها يخفض المرجع مع جيران متعددي الضربات
     قصار (y=s) فتنفصل الشرطتان وتتفكك y نفسها بسقف العرض */
  const tallH = heights.filter(h => h > 0.15 * (heights[heights.length - 1] || 1));
  const refPool = tallH.length ? tallH : heights;
  const refH = Math.max(refPool[Math.floor(refPool.length * 0.75)] || 1, 1);
  /* النقط الصغيرة (نقطة ! ونقطتا ÷) تُعالج بعد الضربات الكبيرة: لو سبق
     مركزها مركز خطها باهتزاز بسيط انفصلت عنه وصارت نقطة عشرية وهمية */
  /* ÷ وحدها: مرجع الارتفاع ينهار لارتفاع نقطتيها (خطها صفري) فلا
     تُعدّان صغيرتين؛ الصِّغَر نسبة لأعرض ضربة حين ينهار المرجع */
  const maxW = Math.max(...items.map(i => i.bounds.width), 1);
  const isTiny = i =>
    (i.bounds.width < 0.22 * refH && i.bounds.height < 0.22 * refH) ||
    (maxW > 4 * refH && i.bounds.width < 0.14 * maxW &&
     i.bounds.height < 0.14 * maxW);
  const ordered = items.filter(i => !isTiny(i)).concat(items.filter(isTiny));
  const glyphs = [];
  for (const item of ordered) {
    const ib = item.bounds, icx = (ib.minX + ib.maxX) / 2;
    const tiny = isTiny(item);
    const target = glyphs.find(g => {
      const gb = g.bounds;
      const combinedW = Math.max(gb.maxX, ib.maxX) - Math.min(gb.minX, ib.minX);
      const vGap = Math.max(0, Math.max(gb.minY, ib.minY) - Math.min(gb.maxY, ib.maxY));
      const overlap = Math.min(gb.maxX, ib.maxX) - Math.max(gb.minX, ib.minX);
      /* زوج شرطتين أفقيتين متشابهتين متداخلتين أفقيًا: شرطتا =، تُقاس
         فجوتهما بعرضهما لا بمرجع الارتفاع (ينهار مع جيران قصار كـy=y)؛
         سالب البسط وخط الكسر محجوزان قبل التجميع فلا يُدّعيان، وسالب
         الأس مزاح أفقيًا عن سالب السطر فلا يتداخل معه بهذا القدر */
      const isBar = b => b.height <= Math.max(6, 0.18 * b.width) &&
        b.width > 0.35 * refH;
      const barPair = !tiny && g.strokes.length === 1 && isBar(gb) && isBar(ib) &&
        overlap > 0.7 * Math.min(ib.width, gb.width) &&
        Math.min(ib.width, gb.width) > 0.55 * Math.max(ib.width, gb.width) &&
        vGap < 0.75 * Math.min(ib.width, gb.width);
      /* سقف عرض الرمز 2.2 لا 1.6: y عرضها 1.64× مرجع ضربتيها القصيرتين
         فكانت تتفكك وحدها وفي بسط كسر؛ الجيران المتلاصقون لا يتداخلون
         أفقيًا بهذا القدر فلا يلتصقون بهذا السقف وحده */
      if (!tiny && !barPair && combinedW > 2.2 * refH) return false;
      /* نقطة فوق/تحت الرمز كليًا (i/!/÷) تُسمح إزاحتها أفقيًا أكثر؛
         العشرية داخل نطاق الرقم عموديًا فتبقى بحدّها الضيق ولا تلتصق */
      if (tiny) { const tol = (ib.maxY < gb.minY || ib.minY > gb.maxY) ? 0.22 : 0.12;
        return icx >= gb.minX - tol * refH && icx <= gb.maxX + tol * refH &&
          vGap < 0.85 * (refH < 0.25 * gb.width ? gb.width : refH); }
      /* ضربات متقاطعة (+/4): مركز إحداهما داخل نطاق الأخرى ولو كانت رفيعة */
      const gcx = (gb.minX + gb.maxX) / 2;
      const centersCross = vGap < 0.2 * refH &&
        ((icx >= gb.minX - 0.05 * refH && icx <= gb.maxX + 0.05 * refH) ||
         (gcx >= ib.minX - 0.05 * refH && gcx <= ib.maxX + 0.05 * refH));
      /* ساق عمودية ضيقة تبدأ داخل نطاق الرمز وتشاركه معظم ارتفاعه
         (ساق a بخطاف قدم يزيح مركز حدودها خارج الحلقة) */
      const vOverlap = Math.min(gb.maxY, ib.maxY) - Math.max(gb.minY, ib.minY);
      const stemAttach = ib.width < 0.35 * refH && ib.height > 0.5 * refH &&
        ib.minX >= gb.minX && ib.minX <= gb.maxX + 0.14 * refH &&
        vOverlap > 0.5 * Math.min(ib.height, gb.height);
      /* ساق عمودية ضيقة يسارًا تلامس رأس ذراعي k المائلتين (رأسهما عند
         الساق)؛ فجوة الحروف في 1<5 أكبر، وشرطتا =/- قصيرتان الارتفاع */
      const leftStemAttach = gb.width < 0.35 * refH && gb.height > 0.5 * refH &&
        ib.height > 0.18 * refH && ib.width > 0.25 * refH &&
        ib.minX >= gb.minX && ib.minX <= gb.maxX + 0.14 * refH &&
        vOverlap > 0.5 * Math.min(ib.height, gb.height);
      /* ضربتان تلتقي نهايتاهما (w مرسومة قوسين متقاطعين/متلاصقين عند
         القمة الوسطى): العرض المجمّع بعرض رمز واحد فلا تلتصق حروف
         متجاورة كاملة (vv المتلاصقة أعرض من السقف) */
      const ends = st => { const pts = normalizeStroke(st.points || st);
        return pts.length ? [pts[0], pts[pts.length - 1]] : []; };
      const endpointAttach = combinedW <= 1.18 * refH &&
        vOverlap > 0.5 * Math.min(ib.height, gb.height) &&
        Math.min(...ends(item.stroke).flatMap(a =>
          g.strokes.flatMap(st => ends(st).map(b =>
            Math.hypot(a.x - b.x, a.y - b.y))))) < 0.22 * refH;
      return barPair || centersCross || stemAttach || leftStemAttach ||
        endpointAttach ||
        (overlap > 0.3 * Math.min(Math.max(ib.width, 1), Math.max(gb.width, 1)) &&
        vGap < 0.5 * refH);
    });
    if (target) { target.strokes.push(item.stroke);
      target.bounds = strokeBounds(target.strokes); }
    else glyphs.push({ strokes: [item.stroke], bounds: ib });
  }
  return glyphs.sort((a, c) => a.bounds.minX - c.bounds.minX);
}
/* ---------- تعرّف محلي على الحروف العربية المنفصلة ----------
   شريحة أولى صريحة الحدود: حروف عربية مرسومة منفصلة بأشكالها المعزولة
   (حرفًا حرفًا كما في الشرح على السبورة)، تُجمَّع ضربات كل حرف مع نقاطه
   وتُرتَّب من اليمين لليسار وتُطابَق بقوالب أصلية، مع تصحيح قاموسي
   لكلمات رياضية شائعة عند قرب وحيد. ليست قراءة كتابة متصلة (متصلة
   الحروف) ولا جملًا: الكلمة المتصلة تحتاج معرّف متصفح أو تصحيحًا يدويًا.
   قوالب منفصلة عن GLYPH_TEMPLATES فلا تسرق قراءات رياضية/لاتينية. */
function dotPts(x, y) { return [[x, y], [x + 0.045, y + 0.04]]; }
const AR_BOWL = [[0.88, 0.44], [0.74, 0.72], [0.44, 0.82], [0.18, 0.66], [0.12, 0.42]];
const AR_BOWL2 = [[0.86, 0.4], [0.78, 0.7], [0.5, 0.86], [0.2, 0.72], [0.14, 0.42]];
const AR_JEEM = [[0.88, 0.26], [0.52, 0.2], [0.3, 0.42], [0.78, 0.48],
  [0.74, 0.8], [0.44, 0.96], [0.14, 0.8]];
const AR_DAL = [[0.74, 0.26], [0.44, 0.34], [0.3, 0.6], [0.38, 0.84], [0.88, 0.84]];
const AR_RA = [[0.78, 0.36], [0.6, 0.7], [0.34, 0.94], [0.14, 0.82]];
const AR_SEEN = [[0.88, 0.44], [0.72, 0.44], [0.7, 0.28], [0.56, 0.44],
  [0.42, 0.44], [0.4, 0.28], [0.27, 0.44], [0.14, 0.44], [0.17, 0.74],
  [0.42, 0.93], [0.72, 0.9], [0.88, 0.68]];
const AR_SAD = [[0.72, 0.34], [0.44, 0.29], [0.3, 0.45], [0.46, 0.59],
  [0.73, 0.55], [0.86, 0.71], [0.6, 0.93], [0.24, 0.9], [0.12, 0.74]];
const AR_AIN = [[0.72, 0.24], [0.44, 0.19], [0.34, 0.38], [0.56, 0.5],
  [0.76, 0.56], [0.7, 0.81], [0.44, 0.94], [0.18, 0.84]];
const AR_TA = [[[0.5, 0.04], [0.5, 0.58]],
  [[0.88, 0.56], [0.74, 0.84], [0.32, 0.84], [0.14, 0.56], [0.88, 0.56]]];
const AR_HEH = [arcPts(0.5, 0.52, 0.27, 0.31, -Math.PI / 2, Math.PI * 1.5, 20),
  [[0.42, 0.44], [0.58, 0.44], [0.56, 0.62], [0.44, 0.62]]];
const ARABIC_LETTER_TEMPLATES = [
  ["ا", [[[0.56, 0.04], [0.52, 0.5], [0.5, 0.94]]]],
  ["ا", [[[0.62, 0.08], [0.5, 0.2], [0.48, 0.92]]]],
  /* عائلة الصحن: ب/ت/ث/ي بالنقاط، ن بصحن أعمق ونقطة داخله */
  ["ب", [AR_BOWL, dotPts(0.46, 0.94)]],
  ["ب", [AR_BOWL2, dotPts(0.48, 0.95)]],
  ["ت", [AR_BOWL, dotPts(0.36, 0.2), dotPts(0.6, 0.2)]],
  ["ث", [AR_BOWL, dotPts(0.48, 0.08), dotPts(0.34, 0.24), dotPts(0.62, 0.24)]],
  ["ن", [[[0.88, 0.32], [0.84, 0.68], [0.58, 0.92], [0.28, 0.88], [0.14, 0.52]],
         dotPts(0.46, 0.46)]],
  ["ي", [AR_BOWL, dotPts(0.36, 0.92), dotPts(0.6, 0.92)]],
  /* عائلات النقطة الواحدة فوق/داخل الجسم */
  ["ج", [AR_JEEM, dotPts(0.44, 0.62)]],
  ["ح", [AR_JEEM]],
  ["ح", [[[0.86, 0.32], [0.52, 0.26], [0.34, 0.46], [0.74, 0.52],
          [0.7, 0.76], [0.46, 0.92], [0.2, 0.78]]]],
  ["خ", [AR_JEEM, dotPts(0.46, 0.04)]],
  ["د", [AR_DAL]],
  ["ذ", [AR_DAL, dotPts(0.48, 0.06)]],
  ["ر", [AR_RA]],
  ["ر", [[[0.8, 0.34], [0.64, 0.66], [0.4, 0.92], [0.16, 0.88]]]],
  ["ز", [AR_RA, dotPts(0.5, 0.12)]],
  ["س", [AR_SEEN]],
  ["ش", [AR_SEEN, dotPts(0.48, 0.04), dotPts(0.32, 0.16), dotPts(0.64, 0.16)]],
  ["ص", [AR_SAD]],
  ["ض", [AR_SAD, dotPts(0.5, 0.08)]],
  ["ط", AR_TA],
  ["ظ", [...AR_TA, dotPts(0.7, 0.2)]],
  ["ع", [AR_AIN]],
  ["غ", [AR_AIN, dotPts(0.5, 0.02)]],
  /* ف/ق: حلقة علوية، ف بصحن ضحل ونقطة، ق بصحن عميق ونقطتين */
  ["ف", [arcPts(0.58, 0.34, 0.16, 0.14, -Math.PI / 2, Math.PI * 1.5, 16),
         [[0.74, 0.44], [0.68, 0.72], [0.42, 0.84], [0.18, 0.68], [0.12, 0.44]],
         dotPts(0.54, 0.08)]],
  /* ف بجسم بضربة واحدة (حلقة وصحن متصلان) ونقطة: بقالب الجسم
     بضربتين وحده كانت تُعاقب 0.03 لاختلاف عدد الضربات فتنقلب غ
     (ضربتان بلا عقوبة) تحت الاهتزاز؛ ق بجسم بضربة واحدة مغطاة
     أصلًا بقالبها الثاني */
  ["ف", [[...arcPts(0.58, 0.34, 0.16, 0.14, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.74, 0.44], [0.68, 0.72], [0.42, 0.84], [0.18, 0.68],
          [0.12, 0.44]], dotPts(0.54, 0.08)]],
  ["ف", [[...arcPts(0.58, 0.34, 0.20, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.74, 0.44], [0.68, 0.72], [0.42, 0.84], [0.18, 0.68],
          [0.12, 0.44]], dotPts(0.54, 0.08)]],
  ["ق", [arcPts(0.56, 0.3, 0.14, 0.12, -Math.PI / 2, Math.PI * 1.5, 16),
         [[0.84, 0.4], [0.8, 0.74], [0.56, 0.96], [0.28, 0.9], [0.14, 0.56]],
         dotPts(0.38, 0.06), dotPts(0.64, 0.06)]],
  ["ق", [[[0.7, 0.3], [0.56, 0.18], [0.42, 0.3], [0.52, 0.42], [0.78, 0.46],
          [0.74, 0.78], [0.5, 0.94], [0.24, 0.82], [0.16, 0.56]],
         dotPts(0.38, 0.06), dotPts(0.64, 0.06)]],
  ["ك", [[[0.36, 0.04], [0.34, 0.92], [0.88, 0.92]],
         [[0.68, 0.32], [0.46, 0.54], [0.72, 0.7]]]],
  ["ل", [[[0.56, 0.04], [0.5, 0.68], [0.34, 0.92], [0.74, 0.92], [0.88, 0.62]]]],
  ["ل", [[[0.6, 0.06], [0.52, 0.6], [0.4, 0.88], [0.72, 0.88], [0.84, 0.6]]]],
  /* م: رأس حلقي وذيل نازل وسطي؛ و: حلقة وذيل ينساب يسارًا */
  ["م", [arcPts(0.58, 0.28, 0.17, 0.15, -Math.PI / 2, Math.PI * 1.5, 16),
         [[0.54, 0.42], [0.5, 0.78], [0.42, 0.97], [0.24, 0.92]]]],
  ["م", [[[0.74, 0.28], [0.58, 0.14], [0.42, 0.28], [0.5, 0.42], [0.66, 0.38],
          [0.54, 0.54], [0.5, 0.94], [0.32, 0.96]]]],
  ["ه", AR_HEH],
  ["و", [arcPts(0.64, 0.3, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
         [[0.66, 0.42], [0.86, 0.62], [0.64, 0.9], [0.26, 0.86], [0.12, 0.66]]]],
  /* و بضربة واحدة: حلقة وذيل متصلان بلا رفع قلم، وهو رسمها
     الطبيعي؛ بقالب الضربتين وحده كانت تُعاقب 0.03 لاختلاف عدد
     الضربات فتُقرأ ع/ح (ضربة واحدة بلا عقوبة) خامًا دائمًا رغم
     قرب مجموع النقاط. حدّ صريح: ع/ح مرسومة برأس حلقي مغلق تمامًا
     قد تُقرأ و، وؤ بجسم بضربة واحدة وخطاف منفصل (ضربتان) ليست
     مغطاة فتبقى على قالب ؤ ثلاثي الضربات بعقوبته، وم/ف/ق بضربة
     واحدة خارج الشريحة */
  ["و", [[...arcPts(0.62, 0.32, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.64, 0.44], [0.78, 0.68], [0.52, 0.9], [0.22, 0.8]]]],
  ["و", [[...arcPts(0.62, 0.32, 0.19, 0.12, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.64, 0.44], [0.78, 0.68], [0.52, 0.9], [0.22, 0.8]]]],
  ["و", [[...arcPts(0.64, 0.3, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.66, 0.42], [0.86, 0.62], [0.64, 0.9], [0.26, 0.86],
          [0.12, 0.66]]]],
  ["ة", [...AR_HEH, dotPts(0.36, 0.08), dotPts(0.6, 0.08)]],
  ["ة", [arcPts(0.5, 0.56, 0.24, 0.28, -Math.PI / 2, Math.PI * 1.5, 20),
         [[0.44, 0.5], [0.56, 0.5], [0.54, 0.64], [0.46, 0.64]],
         dotPts(0.38, 0.12), dotPts(0.6, 0.12)]],
  /* همزات منفصلة: خطاف الهمزة فوق الجسم (أ/ؤ/ئ) أو تحته (إ)، ومدة آ
     موجة فوق الألف، وى نزول طويل منحني يسارًا بلا قدم لام، والهمزة
     المنفردة ء خطاف وحده أو بذيل نازل قصير/طويل (شيء/إحصاء/جزء) */
  ["أ", [[[0.55, 0.3], [0.52, 0.62], [0.5, 0.94]],
         [[0.38, 0.2], [0.5, 0.06], [0.63, 0.12], [0.52, 0.24], [0.66, 0.24]]]],
  ["أ", [[[0.6, 0.32], [0.5, 0.44], [0.48, 0.92]],
         [[0.4, 0.18], [0.52, 0.08], [0.62, 0.16], [0.54, 0.26]]]],
  ["إ", [[[0.55, 0.04], [0.52, 0.36], [0.5, 0.66]],
         [[0.38, 0.84], [0.5, 0.72], [0.63, 0.78], [0.52, 0.9], [0.66, 0.9]]]],
  ["إ", [[[0.58, 0.06], [0.52, 0.34], [0.5, 0.62]],
         [[0.42, 0.82], [0.54, 0.74], [0.62, 0.82], [0.54, 0.9]]]],
  ["آ", [[[0.55, 0.32], [0.52, 0.62], [0.5, 0.94]],
         [[0.32, 0.18], [0.45, 0.07], [0.58, 0.18], [0.71, 0.07]]]],
  ["آ", [[[0.56, 0.34], [0.52, 0.64], [0.5, 0.92]],
         [[0.34, 0.16], [0.46, 0.1], [0.57, 0.17], [0.69, 0.1]]]],
  ["ؤ", [arcPts(0.64, 0.42, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
         [[0.66, 0.54], [0.86, 0.72], [0.64, 0.94], [0.28, 0.9], [0.14, 0.7]],
         [[0.48, 0.2], [0.6, 0.08], [0.73, 0.14], [0.62, 0.26], [0.76, 0.26]]]],
  /* ؤ بجسم و بضربة واحدة وخطاف منفصل (ضربتان): كانت تُقرأ و خامًا
     دائمًا لأن خطافها يُحذف كتشكيل فوق جسم ضربة واحدة وقالب ؤ
     ثلاثي الضربات يُعاقب 0.03؛ الحماية في حذف التشكيل أدناه تبقي
     الخطاف فوق جسم حلقي مغلق بضربة واحدة، والضمة/السكون الحلقية
     تُحذف بشكل مسارها فتبقى و وحدها */
  ["ؤ", [[...arcPts(0.62, 0.44, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.64, 0.56], [0.78, 0.8], [0.52, 0.96], [0.22, 0.88]],
         [[0.46, 0.22], [0.58, 0.1], [0.72, 0.16], [0.6, 0.28],
          [0.76, 0.28]]]],
  ["ؤ", [[...arcPts(0.62, 0.44, 0.19, 0.12, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.64, 0.56], [0.78, 0.8], [0.52, 0.96], [0.22, 0.88]],
         [[0.46, 0.22], [0.58, 0.1], [0.72, 0.16], [0.6, 0.28],
          [0.76, 0.28]]]],
  ["ؤ", [[...arcPts(0.64, 0.42, 0.15, 0.13, -Math.PI / 2, Math.PI * 1.5, 16),
          [0.66, 0.54], [0.86, 0.72], [0.64, 0.94], [0.28, 0.9],
          [0.14, 0.7]],
         [[0.48, 0.2], [0.6, 0.08], [0.73, 0.14], [0.62, 0.26],
          [0.76, 0.26]]]],
  ["ئ", [AR_BOWL,
         [[0.38, 0.3], [0.5, 0.18], [0.63, 0.24], [0.52, 0.36], [0.66, 0.36]]]],
  ["ئ", [AR_BOWL2,
         [[0.4, 0.28], [0.52, 0.18], [0.62, 0.26], [0.54, 0.35]]]],
  ["ى", [[[0.62, 0.06], [0.58, 0.5], [0.46, 0.82], [0.24, 0.95], [0.13, 0.8]]]],
  ["ى", [[[0.58, 0.08], [0.54, 0.48], [0.4, 0.8], [0.2, 0.92]]]],
  ["ء", [[[0.32, 0.28], [0.5, 0.12], [0.68, 0.2], [0.55, 0.36],
          [0.72, 0.36], [0.57, 0.54], [0.4, 0.68]]]],
  ["ء", [[[0.36, 0.32], [0.53, 0.18], [0.67, 0.28], [0.53, 0.42],
          [0.69, 0.44]]]],
  ["ء", [[[0.3, 0.36], [0.48, 0.2], [0.65, 0.26], [0.52, 0.42],
          [0.67, 0.5], [0.5, 0.74], [0.32, 0.82]]]],
  /* ء بذيل عميق نازل قطريًا يسارًا من خطافها: كانت تُقرأ م لأن رأس م
     وذيلها الوسطي يشبهانها بعد التطبيع؛ ذيل ء يبدأ من الطرف الأيمن
     للخطاف وينزل مائلًا، ورأس م حلقة مغلقة وذيلها من وسطها */
  ["ء", [[[0.28, 0.3], [0.47, 0.12], [0.67, 0.19], [0.53, 0.35],
          [0.71, 0.36], [0.5, 0.6], [0.33, 0.84]]]],
  ["ء", [[[0.31, 0.24], [0.5, 0.09], [0.69, 0.17], [0.55, 0.32],
          [0.73, 0.33], [0.56, 0.52], [0.4, 0.72]]]],
  /* لام-ألف مدمجة لا: ضربتان طويلتان متقاطعتان في خانة حرف واحد
     (لام تنزل يسارًا ثم قدم يمينًا، وألف تنزل يمينًا)، تُقرأ حرفين.
     حرّاسها ك (عمودي وقاعدة وخطاف داخلي) وآ/إ (ألف وعلامة قصيرة)؛
     اللام والألف المنفصلتان بخانتين تبقيان حرفين كما هما */
  ["لا", [[[0.70, 0.05], [0.62, 0.55], [0.44, 0.90], [0.78, 0.90]],
          [[0.32, 0.05], [0.42, 0.50], [0.68, 0.90]]]],
  ["لا", [[[0.66, 0.06], [0.60, 0.50], [0.48, 0.86], [0.72, 0.92],
           [0.84, 0.78]],
          [[0.36, 0.08], [0.46, 0.52], [0.62, 0.90]]]],
];
/* كلمات رياضية شائعة للتصحيح القاموسي عند قرب وحيد فقط */
const ARABIC_MATH_WORDS = [
  "مجموع", "حاصل", "جذر", "زاوية", "مساحة", "محيط", "مثلث", "قطر", "نصف",
  "كسر", "بسط", "مقام", "نسبة", "قاعدة", "ارتفاع", "حجم", "سرعة", "وتر",
  "حل", "معادلة", "دالة", "منحنى", "إجابة", "يساوي", "زائد", "ناقص", "ضرب",
  "قسمة", "مستقيم", "دائرة", "مستطيل", "مربع", "مضلع", "متوازي", "متعامد",
  "منصف", "كثافة", "تسارع", "احتمال", "متوسط", "وسيط", "منوال", "انحراف",
  "تباين", "فرق", "تناسب", "لوغاريتم", "جيب", "ظل", "راديان", "درجة", "ميل",
  "مقطع", "محور", "نقطة", "قطعة", "شعاع", "قوس", "مماس", "قاطع", "مركز",
  "قائمة", "حادة", "منفرجة", "مستقيمة", "برهان", "نظرية", "مثال", "تدريب",
  "درس", "شرح", "خطوة", "نتيجة", "بالتالي", "إذن", "أوجد", "احسب", "أثبت",
  "ارسم", "حدد", "قارن", "إحداثي", "إحداثيات", "أقصى", "أدنى", "مؤشر",
  "رئيسي", "آحاد", "إشارة", "مئوية", "أول", "آخر", "أعداد", "أرقام",
  "مؤكد", "أقواس", "إثبات", "شيء", "إحصاء", "أسماء", "مساء", "ابتداء",
  "انتهاء", "جزء", "عبء", "ملء", "دفء", "ضوء", "هواء",
  /* كلمات أساسية كانت غائبة فتُسرق قراءتها الصحيحة لجار قاموسي بمسافة
     حرف واحد (ضلع→مضلع، طول/أولي→أول، قمة→قسمة)؛ إضافتها تغطية
     قاموسية لا تحسين قراءة، والتطابق التام يبقي الجار الأصلي كما هو */
  "ضلع", "أضلاع", "صفر", "طول", "عرض", "رأس", "قمة", "عدد", "جمع",
  "طرح", "ناتج", "باقي", "عامل", "قاسم", "مضاعف", "زوجي", "فردي",
  "أولي", "سالب", "موجب", "عشري", "متغير", "ثابت", "معامل", "متباينة",
  "متطابق", "متشابه", "تناظر", "دوران", "انعكاس", "إزاحة", "قياس",
  "وحدة", "سطح", "خط", "مصفوفة", "متجه", "نظام", "حدود",
  /* رسم/فرع/ملح/ربع: خامتها الصحيحة كانت تُسرق لجار قاموسي بمسافة
     حرف واحد (ارسم/فرق/ملء/مربع)؛ إضافتها تغطية، وبوابة الثقة في
     التصحيح أدناه تمنع سرقة أي خام واثق ولو غابت كلمته من القاموس */
  "رسم", "فرع", "ملح", "ربع",
  /* وحدات وجموع أساسية كانت غائبة فتُسرق قراءتها الصحيحة لجار
     بمسافة حرف واحد (قياس اهتزاز 30×3: متر نص 2/90 تُسرق وتر لأن
     م/و بديلان قريبان، توازي 30/90 متوازي، جذور 30 جذر، كسور 32
     كسر، عوامل 39 عامل، محاور 32 محور، دروس 34 درس، جيوب/ميول
     36 جيب/ميل، فروق 38 فرق، حواصل 40 حاصل، تشابه 80 متشابه،
     تعامد 83 متعامد، تطابق 89 متطابق، ولتر 90 أصلًا لكن إضافتها
     مع متر تجعل بتر/ستر/مطر بلا جار وحيد فلا تُسرق). ومجاور مع
     محاور ومتى مع متر لأن إضافة محاور/متر وحدهما تسرق مجاور
     (ج/ح بديلان قريبان) ومتى (نصها 90←1) فتُحمى بالتطابق التام.
     جبر مستبعدة عمدًا: مكسبها 86←90 فقط وإضافتها تسرق خبر
     (82←64). تغطية قاموسية لا تحسين قراءة، والجار الأصلي كما هو */
  "متر", "لتر", "متى", "عوامل", "توازي", "جذور", "كسور", "تشابه",
  "تعامد", "تطابق", "جيوب", "ميول", "محاور", "مجاور", "دروس",
  "فروق", "حواصل",
  /* كلمات أساسية غائبة كانت تُسرق قراءتها الصحيحة لجار بمسافة حرف
     واحد (قياس اهتزاز 30×3: خطوط نص 30/90 تُسرق خطوة، ثوابت 47
     ثابت، مسألة 84 مساحة، عبر 82 عبء، تناسبي 86 تناسب) أو يبقى
     خامها المشوّه بلا إنقاذ (مسائل 86 مسابل لئ→ب ومعها رسائل/
     وسائل/مئات/أسئلة/فئات، اختصار 84 اغتصار لخ→غ ومعها اختيار/
     خواص/خطوات/أخماس/خارج، وحلول 74 حلؤل). إضافتها تغطية
     قاموسية لا تحسين قراءة، والجار السارق نفسه كما هو، وفئات مع
     مئات لأنها جارها بمسافة حرف واحد. مستبعدة عمدًا بالقياس:
     قوى لأن تطبيعها يطابق قوي تمامًا فتسرقها دائمًا، وسؤال لأنها
     تسرق دوال (88←0) وجوال (89←57) وحمايتهما تلغي إنقاذها،
     ودوائر لأنها تسرق دوار (86←28) وحمايته تلغي إنقاذها */
  "مسائل", "رسائل", "وسائل", "مئات", "أسئلة", "فئات",
  "اختصار", "اختبار", "اختيار", "خاصية", "خواص", "خطوات", "خطوط",
  "أخماس", "خارج", "ثوابت", "تناسبي", "مسألة", "عبر", "حلول",
  /* خبر/ناصية/اعتبار/ثواب حماية لا مكسب: إضافة عبر/خاصية/اختبار/
     ثوابت وحدها تسرق خبر (نصها 84←66) وحبر (←0) وناصية
     (90←82) واعتبار (90←84) وثواب (90←46) لأن ح/خ/ع/ن بدائل
     قريبة وبوابة الإدخال واسعة، فتُحمى بالتطابق التام */
  "خبر", "ناصية", "اعتبار", "ثواب",
  /* عادة كلمة أساسية غائبة كانت تُسرق حادة نصًا 90/90 رغم خامها
     الصحيح 90/90 (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور
     1859): حادة جارها بمسافة حرف واحد وبديل ح لعنقود ع قريب دائمًا
     (مسافة ع وسيطها 0.0293 وأقصاها 0.045 وبديل ح وسيطه 0.0469
     وأقصاه 0.0629) داخل عائلة الجسم الواحد حع. لا عتبة حرف
     تفصلها عن إنقاذ عجم→حجم المقصود فتوزيعاهما متطابقان تقريبًا
     (عجم وسيط ع 0.0289 وبديل ح 0.0483 وهامشهما الوسيط 0.019
     لكليهما)، وحذف حع من عائلات الجسم يكسر إنقاذ عجم فمرفوض،
     فالفاصل معجمي: إضافتها تغطية يحميها التطابق التام، وحادة
     خامها 90/90 حادة فلا إنقاذ مفقودًا، وجيرانها عبادة/سعادة/
     إعادة/عادل/عادي/عادات/قاعدة/قيادة/عائدة 90/90 قبل الإضافة
     وبعدها. حدّ صريح: حادة مرسومة بخام عادة فعلًا تبقى عادة،
     وكلمة أساسية أخرى غائبة جارها يبدّل حرفًا ببديله القريب ما
     زالت تُسرق حتى تُضاف */
  "عادة",
  /* غواص كلمة أساسية غائبة كانت تُسرق خواص نصًا 90/90 رغم خامها
     الصحيح 90/90 (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور
     2059): خواص جارها الوحيد بمسافة حرف واحد وبديل خ لعنقود غ
     قريب دائمًا (مسافة غ وسيطها 0.0254 وأقصاها 0.0377 وبديل خ
     وسيطه 0.0434 وأقصاه 0.0552) داخل عائلة الجسم الواحد خغ،
     وميزة جسم غ قوية (فرق القوس/العنق وسيطه ‎-0.117 وأقصاه
     ‎-0.0033) فالخام واثق والشك من البديل وحده. لا عتبة بديل
     تفصلها عن إنقاذ عجم→حجم المقصود فبديل ح فيه وسيطه 0.0483
     وأقصاه 0.0711، وحذف خغ من عائلات الجسم يكسر إنقاذ اختصار
     من خام اغتصار، فالفاصل معجمي كعادة/حادة: إضافتها تغطية
     يحميها التطابق التام، وخواص خامها 90/90 خواص فلا إنقاذ
     مفقودًا، ولا جار آخر لها بمسافة حرف واحد في القاموس
     والمرشحات. حدّ صريح: خواص مرسومة بخام غواص فعلًا تبقى
     غواص، وكلمة أساسية أخرى غائبة جارها يبدّل حرفًا ببديله
     القريب (سطع→سطح 90/90 قياسًا جانبيًا بنفس البذور) ما زالت
     تُسرق حتى تُضاف */
  "غواص",
  /* سطع/ربح كلمتان أساسيتان غائبتان كانتا تُسرقان سطح/ربع نصًا
     90/90 لكلٍّ رغم خامها الصحيح 90/90 (قياس اهتزاز ±3.5%
     وتباين حجم ±6%، 30×3، بذور 2159): سطح/ربع جار كلٍّ الوحيد
     بمسافة حرف واحد في القاموس وبديل الحرف المختلف داخل عائلة
     الجسم الواحد حع قريب دائمًا (ح لعنقود ع في سطع وسيطه
     0.0493 وأقصاه 0.0665 ومسافة ع وسيطها 0.0278 وأقصاها
     0.0428، وع لعنقود ح في ربح وسيطه 0.0478 وأقصاه 0.0639
     ومسافة ح وسيطها 0.0291 وأقصاها 0.0478) فالخام واثق
     والشك من البديل وحده. لا عتبة بديل تفصلها عن إنقاذ
     عجم→حجم المقصود فبديل ح فيه وسيطه 0.0492 وأقصاه 0.069،
     وحذف حع من عائلات الجسم يكسر إنقاذ عجم، فالفاصل معجمي
     كعادة/غواص: إضافتهما تغطية يحميها التطابق التام،
     وسطح/ربع خامها 90/90 كما هو فلا إنقاذ مفقودًا. حدّ
     صريح: سطح/ربع مرسومتان بخام سطع/ربح فعلًا تبقيان
     سطع/ربح، وكلمة أساسية أخرى غائبة جارها يبدّل حرفًا
     ببديله القريب ما زالت تُسرق حتى تُضاف */
  "سطع", "ربح",
  /* حذر كلمة أساسية غائبة كانت تُسرق جذر نصًا 8/90 رغم خامها
     الصحيح 90/90 (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3،
     بذور 2359): جذر جارها الوحيد بمسافة حرف واحد في القاموس
     وبديل ج لعنقود ح داخل عائلة الجسم الواحد جحخ قريب أحيانًا
     (يظهر في 22/90، وسيطه 0.0721 وأدناه 0.0575 ومسافة ح
     وسيطها 0.0283 وأقصاها 0.0419) فالخام واثق والشك من
     البديل وحده. لا عتبة بديل تفصلها عن إنقاذ عجم→حجم
     المقصود فبديل ح فيه وسيطه 0.0476 وأقصاه 0.0671، وحذف
     جحخ من عائلات الجسم يكسر إنقاذ جذر مرسومة بخام حذر فعلًا
     (نقطة ج ضائعة)، فالفاصل معجمي كعادة/غواص/سطع/ربح:
     إضافتها تغطية يحميها التطابق التام، وجذر خامها 90/90 كما
     هو فلا إنقاذ مفقودًا. وعذر لا تحتاج حماية معها رغم أن
     بديل ح لعنقود ع فيها قريب دائمًا (وسيطه 0.0484 وأقصاه
     0.0615) داخل عائلة حع: جاراها بمسافة حرف واحد اثنان
     (حذر وجذر) فلا قرب وحيد يُصحَّح إليه، ونصها 90/90 قبل
     إضافة حذر وبعدها قياسًا. حدّ صريح: جذر مرسومة بخام حذر
     فعلًا تبقى حذر، وكلمة أساسية
     أخرى غائبة جارها يبدّل حرفًا ببديله القريب ما زالت تُسرق
     حتى تُضاف */
  "حذر",
];
let arabicTemplateCache = null;
let arabicCenterCache = null;
function normalizedArabicTemplates() {
  if (!arabicTemplateCache)
    arabicTemplateCache = ARABIC_LETTER_TEMPLATES.map(([char, strokes]) =>
      ({ char, strokeCount: strokes.length, points: glyphPointSet(strokes) }));
  return arabicTemplateCache;
}
function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
/* كلمة عربية واحدة مرسومة حرفًا حرفًا منفصلًا: تجميع كل حرف مع نقاطه،
   ترتيب RTL، مطابقة قوالب عربية فقط، وتصحيح قاموسي عند قرب وحيد */
/* تجميع ضربات الحرف العربي الواحد: رأس م وذيلها ونقاط الحرف تتداخل
   أفقيًا مع جسمه، بينما فجوة الحرفين المتجاورين أوسع بوضوح؛ تجميع
   الرياضيات العام يفصل رأس م عن ذيلها فلا يُستعمل هنا */
function clusterArabicStrokes(strokes, xGapFactor = 0.2) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds);
  if (!items.length) return [];
  const heights = items.map(i => i.bounds.height)
    .filter(h => h > 8).sort((a, c) => a - c);
  const total = strokeBounds(strokes || []);
  const refH = Math.max(heights.length
    ? heights[Math.floor(heights.length * 0.75)] : 1,
    total ? total.height * 0.75 : 1, 1);
  const parent = items.map((_, i) => i);
  const find = i => parent[i] === i ? i : (parent[i] = find(parent[i]));
  /* نقطة ظ منفردة فوق صحنها: فجوتها الرأسية الاسمية للصحن 0.32
     من مقياس الحرف (أكبر فجوة نقطة-جسم بين الحروف المنقّطة،
     وض 0.17) وعتبة الفجوة العامة 0.55×refH تساوي نحو 0.35 من
     المقياس، فهامشها أرقّ من اهتزاز ±3.5% وتنفصل النقطة
     فتُقرأ ؟ ويبقى جسمها ط (لفظة/وعظ كلٌّ 89/90 نصًا وخامًا،
     قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3؛ الفجوة الفاشلة
     26.2/25.7 مقابل عتبة 25.4، وفجوتها الأفقية لعمود ظ 14.9
     مقابل عتبة 9.3 فلا جسر آخر). نقل نقطة القالب أقرب مرفوض:
     يغيّر مدخل القياس ولا يصلح نقطة مرسومة في موضعها. فالضربة
     النقطية (بعداها دون 0.22×refH) التي مركزها داخل النطاق
     الأفقي لجسم عريض تُلصق به حتى فجوة رأسية 0.75×refH؛ مركز
     النقطة لا يبلغ نطاق جسم مجاور بخطوة حرف 1.05×المقياس
     (أقصى إزاحة نقطة عن مركز حرفها 0.21، وحافة المجاور على
     0.62 فأكثر). لكن سقف 0.16×refH نفسه أرقّ من اهتزاز
     النقطة: عرضها الاسمي 0.045 من المقياس واهتزاز طرفيها
     ±3.5% يمدّه حتى 0.099..0.107 فيتجاوز السقف حين refH
     نحو 0.55..0.64 من المقياس (كلمات ظ القصيرة)، وفجوتها
     الرأسية تتجاوز العتبة العامة بفارق ضئيل فتنفصل ثانية
     (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0159:
     نظرية ن؟طرية وحفظ حف؟ط وظهر ؟طهر وءطهر، 4 من 9 خسائر
     القياس؛ عرض النقطة 0.161..0.185 من refH). محاكاة
     200000 نقطة بنفس الاهتزاز: أقصى بعديها p99=0.106
     وp999=0.112 وأقصاه 0.117 من المقياس، وrefH في كلمات ظ
     بالقياس أدناه 0.542 من المقياس فأسوأ نسبة ممكنة 0.216،
     فسقف 0.22×refH يغطيها ولا يبلغ ضربات غير نقطية: حلقة ق
     عرضها 0.28 من المقياس (نسبتها الدنيا 0.276 عند أقصى
     refH مقاس 1.016) وخطافات الهمزة عرضها 0.20..0.28 فوق
     جسمها نفسه أو عمود ألف لا جسم عريض تحته فلا تُلصق
     بمجاور، وضربة ه/ة الداخلية داخل جسمها أصلًا،
     والسكون/الضمة إن صارتا «نقطية» بهذا السقف تلتصقان
     بجسمهما فيحذفهما حذف التشكيل كما كان. حدّ صريح: نقطة
     فوق جسم مجاور في كتابة شديدة الضيق قد تلتصق به، ونقطة
     مرسومة كبيرة (بعد يتجاوز 0.22×refH) تبقى على العتبة
     العامة */
  const isDot = b => b.width < 0.22 * refH && b.height < 0.22 * refH;
  const dotLink = (dot, body) => isDot(dot) && body.width > 0.4 * refH &&
    (dot.minX + dot.maxX) / 2 >= body.minX &&
    (dot.minX + dot.maxX) / 2 <= body.maxX;
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].bounds, c = items[j].bounds;
      const xGap = Math.max(0, Math.max(a.minX, c.minX) -
        Math.min(a.maxX, c.maxX));
      const yGap = Math.max(0, Math.max(a.minY, c.minY) -
        Math.min(a.maxY, c.maxY));
      if ((xGap < xGapFactor * refH && yGap < 0.55 * refH) ||
          (yGap < 0.75 * refH && (dotLink(a, c) || dotLink(c, a)))) {
        const ri = find(i), rj = find(j);
        if (ri !== rj) parent[rj] = ri;
      }
    }
  const groups = new Map();
  items.forEach((item, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(item.stroke);
  });
  return [...groups.values()].map(group =>
    ({ strokes: group, bounds: strokeBounds(group) }));
}
/* علامة حلقية (ضمة = و مصغّرة بحلقة وذيل، سكون = دائرة مغلقة) مقابل
   خطاف همزة (رأس ع مفتوح بذيل أيمن): قليلة التسطّح كلها فلا يفرّقها
   صندوق الحدود، لكن شكل المسار يفرّقها — مطابقة chamfer لقوالب
   مصغّرة، أو إغلاق حلقة (نقطتان بعيدتان على المسار قريبتان مكانيًا).
   قياس اهتزاز ±3.5% (30×3): هامش chamfer وحده حذف خطاف ؤ خطأ
   6/90 وخطاف ئ 2/90 فيُقرأ و/ي خامًا، لكن طرفي الخطاف هما أقصى
   يساره ويمينه (تباعدهما ≥0.96 من عرضه في كل المحاولات الفاشلة،
   وهامشها أكبر من −0.035) بينما بداية الضمة منزاحة عن يسار
   حلقتها والسكون مغلقة الطرفين، فالعلامة بهامش حدّي وطرفين
   ممتدين بعرضها خطاف لا يُحذف؛ المقايضة المقاسة ضمة 2/90 تبقى
   فتُقرأ ؤ خامًا ويعيدها القاموس بالتطابق المطبّع (ؤ→و، ئ→ي)
   في كلماته، وخطاف مرسوم كحلقة مغلقة حدّ صريح للشريحة.
   علامة صغيرة (0.7 من الحرف) فوق و أشدّ التباسًا: اهتزاز ±3.5%
   من مقياس الحرف ربع عرضها فهامش chamfer حدّي وحارس الطرفين
   يقتل حذفها فتُقرأ يوم يؤم (ضمة 71/90 وسكون 81/90)؛ الفارق
   البنيوي أن مسارها يدور حول حلقتها (دوران موقّع وسيطه 138°
   للضمة و289° للسكون في 540 محاولة لكلٍّ) بينما خطاف الهمزة
   رأس مفتوح دورانه الاسمي نحو 40° وأقصاه المقاس 89° في 810
   محاولات، فدوران يتجاوز 100° علامة حلقية ولو خالف الهامش.
   حدّ صريح: خطاف مرسوم بلفّة قوية يتجاوز دورانه 100° قد يُحذف
   كعلامة، وضمة مفتوحة بلا دوران واضح تبقى على الهامش وحده */
let loopMarkCache = null;
function isLoopDiacritic(stroke, refH = 0) {
  const pts = normalizeStroke((stroke && stroke.points) || stroke);
  if (pts.length < 3) return false;
  if (!loopMarkCache) loopMarkCache = {
    damma: glyphPointSet([[[0.46, 0.12], [0.4, 0.04], [0.5, 0.01],
      [0.58, 0.06], [0.54, 0.13], [0.66, 0.16]]]),
    sukun: glyphPointSet([Array.from({ length: 13 }, (_, k) => {
      const t = k / 12 * Math.PI * 2;
      return [0.5 + Math.cos(t) * 0.08, 0.08 + Math.sin(t) * 0.08]; })]),
    hook: glyphPointSet([[[0.36, 0.3], [0.5, 0.18], [0.64, 0.24],
      [0.52, 0.36], [0.68, 0.36]]]),
  };
  const ps = glyphPointSet([stroke]);
  if (!ps) return false;
  const chamfer = tpl => {
    const near = (a, c) => Math.min(...c.map(q =>
      Math.hypot(a.x - q.x, a.y - q.y)));
    return (ps.reduce((s, q) => s + near(q, tpl), 0) / ps.length +
      tpl.reduce((s, q) => s + near(q, ps), 0) / tpl.length) / 2;
  };
  const margin = Math.min(chamfer(loopMarkCache.damma),
    chamfer(loopMarkCache.sukun)) - chamfer(loopMarkCache.hook);
  /* دوران موقّع حول الحلقة: العلامة الحلقية تلفّ مسارها، وخطاف
     الهمزة المفتوح لا يتجاوز دورانًا محدودًا مهما اهتزّ */
  let turning = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const v1x = pts[i].x - pts[i - 1].x, v1y = pts[i].y - pts[i - 1].y;
    const v2x = pts[i + 1].x - pts[i].x, v2y = pts[i + 1].y - pts[i].y;
    if (Math.hypot(v1x, v1y) > 0 && Math.hypot(v2x, v2y) > 0)
      turning += Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y);
  }
  if (Math.abs(turning) > 100 * Math.PI / 180) return true;
  /* ضمة صغيرة فوق و بدوران 88–100° وهامش chamfer حدّي: دون حدّ
     الدوران 100 لكنها فوق أقصى دوران خطاف مقاس (89° في 810
     محاولات، وسيطه ~45°) وأدنى بكثير من وسيط دوران الضمة
     (140°)، وكانت تبقى فتُقرأ يوم يؤم (قياس 30×3: يوم+ضمة
     87/90، وتر+ضمة خام 81) لأن حارس الطرفين ينقذها؛ فدوران
     يتجاوز 88° بهامش حدّي (<0.01) علامة حلقية، وحارس الطرفين
     أدناه لا ينقذ إلا دورانًا خطافيًا (<80°). محاكاة 20000
     محاولة لكل شكل باهتزاز ±3.5%: حذف الضمة 93.0% ← 96.3%
     وحذف الخطاف خطأً 0.13% ← 0.21%. حدّ صريح: ضمة انهار
     دورانها دون 80° بهامش حدّي وطرفين ممتدين تبقى فتُقرأ ؤ
     خامًا ويعيدها القاموس في كلماته، وخطاف بلفّة قوية ودوران
     >88° وهامش حدّي قد يُحذف كعلامة */
  if (turning > 88 * Math.PI / 180 && margin < 0.01) return true;
  const w = Math.max(...pts.map(p => p.x)) - Math.min(...pts.map(p => p.x));
  /* ضمة صغيرة فوق و انهار دورانها إلى 59–91° وهامشها حدّي فتبقى
     وتُقرأ يوم يؤم (قياس 30×3: يوم+ضمة 88/90 نصًا، وتر+ضمة خام
     86، مجموع+ضمة خام 85، ويوم+سكون 89). خفض عتبة الدوران غالٍ
     على خطاف الهمزة (محاكاة 20000 محاولة لكل شكل باهتزاز ±3.5%:
     دوران >75° بهامش حدّي يرفع حذف الضمة 96.45% ← 97.34% لكن
     حذف الخطاف خطأً 0.19% ← 0.67%)، وطول المسار والإغلاق وتباعد
     الطرفين لا تفصلها (وسيط طول المسار/العرض للضمة 2.09 مقابل
     الخطاف 2.22، والإغلاق/العرض 0.33 مقابل 0.46 بتداخل واسع).
     الفارق البنيوي الحجم النسبي: العلامة تُرسم أصغر من خطاف همزة
     هو جزء من الحرف، فعرض الضمة وسيطه 0.183 من مقياس الحرف
     وp95=0.231 مقابل الخطاف وسيطه 0.282 وp5=0.235؛ فعرض دون
     0.215 من ارتفاع الكلمة المرجعي مع هامش حدّي (<0.05) علامة
     حلقية ولو انهار دورانها. المحاكاة نفسها: حذف الضمة 96.45%
     ← 99.82% والسكون 99.22% ← 100% وحذف خطاف ؤ/ئ خطأً
     0.19/0.18% ← 0.20/0.19%. حدّ صريح: خطاف همزة مرسوم بحجم
     علامة صغيرة (عرضه دون 0.215 من ارتفاع الكلمة) بهامش حدّي قد
     يُحذف كتشكيل، وضمة مرسومة بحجم خطاف كامل تبقى على الدوران
     والهامش وحدهما */
  if (refH > 0 && w > 0 && w < 0.215 * refH && margin < 0.05)
    return true;
  if (margin < -0.005) {
    /* هامش حدّي وطرفان يمتدان بعرض العلامة كله ودوران خطافي:
       خطاف همزة لا ضمة */
    const endSep = Math.hypot(pts[0].x - pts[pts.length - 1].x,
      pts[0].y - pts[pts.length - 1].y);
    return !(margin > -0.035 && w > 0 && endSep > 0.96 * w &&
      turning < 80 * Math.PI / 180);
  }
  if (!(w > 0)) return false;
  /* إغلاق حلقة فضفاض (0.16–0.22 من العرض) مع هامش chamfer يفضّل
     الخطاف بوضوح (>0.025) ليس علامة: خطاف رئيس المهتّز انطوى مساره
     قرب نفسه (إغلاق 0.20) فحُذف رغم هامشه +0.029. محاكاة 6000
     محاولة لكل شكل: إغلاق بهذه الصفة في 30 من 32 خطافًا حُذف
     خطأً بهذا الفرع، مقابل 28 من 6000 سكون (0.5%) ولا ضمة؛
     الإغلاق الضيق <0.16 يبقى علامة مهما كان الهامش (سكون مغلقة) */
  const closureLimit = (margin > 0.025 ? 0.16 : 0.22) * w;
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x,
      pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1];
  let minClosure = Infinity;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      if (cum[j] - cum[i] >= 0.45 * total)
        minClosure = Math.min(minClosure,
          Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y));
  if (minClosure < closureLimit) return true;
  /* سكون صغيرة فوق و فكّ الاهتزاز إغلاق حلقتها إلى 0.22–0.30 من
     عرضها فوق حدّ الإغلاق، وهامشها حدّي فتبقى وتُقرأ يوم يؤم
     (قياس 30×3: يوم+سكون 85/90 نصًا، وتر+سكون خام 86، مجموع+سكون
     خام 87). الفارق البنيوي طول المسار: حلقة مغلقة طولها نحو
     π×عرضها (وسيط مقاس 3.73 وp5=3.04 في 20000 محاولة باهتزاز
     ±3.5%)، وخطاف الهمزة مسار مفتوح وسيطه 2.22 وp95=2.63؛
     فإغلاق دون 0.35 من العرض مع طول مسار يتجاوز 3.0×العرض
     وهامش حدّي (<0.03) علامة حلقية ولو فكّ الاهتزاز إغلاقها.
     محاكاة 20000 محاولة لكل شكل: حذف السكون 97.42% ← 99.30%
     وحذف الخطاف خطأً 0.24% ← 0.25%. حدّ صريح: سكون انهار طول
     مسارها دون 3.0×عرضها بهامش حدّي وإغلاق فضفاض تبقى فتُقرأ ؤ
     خامًا (ويعيدها القاموس في كلماته)، وخطاف مرسوم كحلقة مغلقة
     طويلة المسار قد يُحذف كعلامة */
  return margin < 0.03 && total > 3.0 * w && minClosure < 0.35 * w;
}
/* خطاف همزة مسطّح بالاهتزاز: نسبته الاسمية 1.56 لكن اهتزاز ±3.5%
   يضغط ارتفاعه فتتجاوز نسبة عرضه لارتفاعه حدّ التسطّح 2.2 فيُحذف
   كفتحة/شدة دون فحص شكل (قياس 30×3: دوائر دوابر×4 بنسبة
   2.20–2.38، رئيس ربيس×2 بنسبة 2.41–2.46، سؤال سوال×2 بنسبة
   2.20–2.57). الخطاف المسطّح يبقى مسارًا منحنيًا أحادي الحدبة:
   دوران موقّع 20–100° وانعكاس اتجاه رأسي واحد على الأكثر وطول
   مسار >1.3×تباعد طرفيه، ودورانه موجب الإشارة كرسم الخطاف
   (ضمة منهارة الدوران قد تنقلب إشارتها فتخرج). محاكاة 3000
   محاولة لكل شكل في منطقة
   النسبة 2.2–2.8: خطاف 96.7% بهذه الصفة، فتحة 0% (مستقيمة بلا
   دوران)، شدة 1.7% (حدبتان بانعكاسين فأكثر)، ضمة 2.1% (دورانها
   يتجاوز 100° غالبًا)؛ فبهذه الصفة يدخل الخطاف فحص شكل المسار
   ولو تجاوز حدّ التسطّح حتى 2.8، وتبقى الفتحة والشدة تُحذفان.
   حدّ صريح: شدة مهتزة فقدت حدبتها الثانية (~0.5% من الشدات فوق
   جسم حامل همزة) قد تبقى فتُقرأ همزة، وخطاف فوق نسبة 2.8 يُحذف */
function isHookLikeStroke(stroke) {
  const pts = normalizeStroke((stroke && stroke.points) || stroke);
  if (pts.length < 3) return false;
  const ys = pts.map(p => p.y);
  const h = Math.max(...ys) - Math.min(...ys);
  if (!(h > 0)) return false;
  let turning = 0, plen = 0;
  for (let i = 1; i < pts.length; i++)
    plen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const v1x = pts[i].x - pts[i - 1].x, v1y = pts[i].y - pts[i - 1].y;
    const v2x = pts[i + 1].x - pts[i].x, v2y = pts[i + 1].y - pts[i].y;
    if (Math.hypot(v1x, v1y) > 0 && Math.hypot(v2x, v2y) > 0)
      turning += Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y);
  }
  const deg = turning * 180 / Math.PI;
  if (deg < 20 || deg > 100) return false;
  let changes = 0, prev = 0;
  for (let i = 1; i < pts.length; i++) {
    const dy = pts[i].y - pts[i - 1].y;
    if (Math.abs(dy) <= 0.2 * h) continue;
    const sign = Math.sign(dy);
    if (prev && sign !== prev) changes++;
    prev = sign;
  }
  if (changes > 1) return false;
  const endSep = Math.hypot(pts[0].x - pts[pts.length - 1].x,
    pts[0].y - pts[pts.length - 1].y);
  return endSep > 0 && plen > 1.3 * endSep;
}
/* ضربة فيها حلقة مغلقة جزئية (رأس و/م): نقطتان بعيدتان على المسار
   قريبتان مكانيًا في النصف العلوي من الجسم */
function hasClosedLoopStroke(stroke, rb) {
  const pts = normalizeStroke((stroke && stroke.points) || stroke);
  if (pts.length < 4 || !rb || !(rb.width > 0)) return false;
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x,
      pts[i].y - pts[i - 1].y));
  const total = cum[cum.length - 1];
  if (!(total > 0)) return false;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++)
      if (cum[j] - cum[i] >= 0.3 * total &&
          pts[i].y < rb.minY + 0.55 * rb.height &&
          pts[j].y < rb.minY + 0.55 * rb.height &&
          Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y) <
            0.16 * rb.width)
        return true;
  return false;
}
function recognizeArabicWord(strokes, options = {}) {
  let glyphs = clusterArabicStrokes(strokes || []);
  /* عنقود أعرض بكثير من حرف واحد يعني حرفين مدمجين: إما خط قاعدة
     أفقي يصل الحرف السابق بحرف لا يتصل بما بعده (ا/د/ر/و/ز/ة)، أو
     تباعد ضيق يلصق حرفًا عريضًا (ص/ض) بالحرف التالي (ل في حاصل/مضلع)
     بلا أي خط. عندها فقط يُحذف أي خط أفقي مسطّح من العنقود ويُعاد
     تجميع الباقي بفجوة أضيق. حدّ صريح: أشكال معزولة وتباعد شبه منفصل
     أو ضيق وخط قاعدة شبه أفقي إلى حروف لا تتصل بما بعدها فقط —
     الوصل الكامل بأشكال ابتدائية/وسطية/نهائية خارج الشريحة، والحرف
     العريض وحده (صحن ب/ن/ي، شريط ط) لا يُفكَّك لأن إعادة تجميعه
     بفجوة أضيق تبقيه جزءًا واحدًا أو لا تضيّقه بوضوح */
  const clusterH = glyphs.reduce((a, g) => Math.max(a, g.bounds.height), 0);
  glyphs = glyphs.flatMap(g => {
    if (!(g.bounds.width > 0.95 * clusterH)) return [g];
    const rest = g.strokes.filter(s => {
      const b = strokeBounds([s]);
      return !(b && b.height < 0.1 * g.bounds.height &&
        b.width > 0.2 * g.bounds.height);
    });
    if (!rest.length) return [g];
    const removedFlat = rest.length !== g.strokes.length;
    const parts = clusterArabicStrokes(rest, 0.12);
    /* خط القاعدة قد يلتصق بالحرف السابق وحده دون التالي (فجوة قبل ا)
       فيشوّه شكله (س→ئ)؛ يُقبل الفكّ ولو بقي حرف واحد ما دام أضيق
       بوضوح من العنقود، فخط داخل جسم الحرف (شريط ط) لا يضيّقه.
       بلا خط محذوف (تباعد ضيق) لا يُقبل الفكّ إلا إلى جزأين فأكثر،
       فلا يُسرق حرف عريض وحده */
    return parts.length >= (removedFlat ? 1 : 2) &&
      parts.every(p => p.bounds.width < 0.92 * g.bounds.width) ? parts : [g];
  }).sort((a, c) => (c.bounds.minX + c.bounds.maxX) -
      (a.bounds.minX + a.bounds.maxX));
  /* تشكيل فوق الحرف أو تحته (شدة/فتحة/ضمة/كسرة/سكون/تنوين): علامة
     صغيرة أعرض من نقطة الحرف وأقصر بكثير من جسمه، فوقه أو تحته،
     كانت تشوّه قراءته (قسّمة→قهمة، معادِلة→معالالة لأن د والكسرة
     تحتها تشبه لا)؛ تُحذف العلامة ويبقى الجسم وحده. حدّ صريح:
     مدة آ وخطاف همزة أ/إ فوق ألف أو تحتها، وخطاف ؤ فوق و، وخطاف ئ
     فوق صحن عارٍ، ونقاط الحروف (أضيق من العلامة)، وء المنفردة
     (عنقودها أطول من علامة) لا تُحذف؛ وتشكيل حلقي قليل التسطّح
     (ضمة/سكون) فوق جسم يحمل همزة يُحذف بشكل مساره (وُتر لا قتر) */
  const markRefH = glyphs.reduce((a, g) => Math.max(a, g.bounds.height), 0);
  if (markRefH > 0 && glyphs.length) {
    const markTop = glyphs.reduce((a, g) => Math.min(a, g.bounds.minY),
      Infinity);
    const tallMaxY = glyphs.filter(g => g.bounds.height > 0.5 * markRefH)
      .map(g => g.bounds.maxY).sort((a, c) => a - c);
    const baseline = tallMaxY.length
      ? tallMaxY[Math.floor(tallMaxY.length / 2)] : markTop + markRefH;
    /* طول مسار العلامة يميزها عن نقطة الحرف: النقطة ضربة قصيرة جدًا
       ولو اتسع صندوقها بالاهتزاز (أقصى مسار نقطة مقاس 0.145 من
       ارتفاع الكلمة مقابل حدّ 0.22)، والعلامة مسارها أطول بوضوح
       (سكون 0.44 فأكثر). حدّ العرض الأدنى لا يميز النقطة أصلًا
       (عرضها قد يبلغ 0.121) وكان أعلى من عرض السكون الصغيرة
       الاسمي نفسه (قطر 0.16×0.7=0.112 من مقياس الحرف، وmarkRefH
       منتفخ بارتفاع عنقود الحرف+علامته ~1.1×المقياس فنسبتها
       ~0.10)، فبقيت فوق و وقُرئ يوم يؤم في 26/90 من اهتزاز
       ±3.5% دون أن تصل إلى فحص شكل مسارها؛ 0.08 يُدخلها إليه
       ويبقي النقاط خارجًا بطول مسارها. حدّ صريح: نقطة مرسومة
       كدائرة قطرها ~0.09 من المقياس لا تتميز عن سكون */
    const isMarkSize = (b, strokes) => b.width > 0.08 * markRefH &&
      b.width < 0.55 * markRefH && b.height <= 0.26 * markRefH &&
      strokes.reduce((a, s) =>
        a + pathLength(normalizeStroke(s.points || s)), 0) >
        0.22 * markRefH &&
      /* حلقة حرف مغلقة عريضة (رأس و/م/ف/ق) ليست علامة؛ سكون حلقة
         مغلقة أيضًا لكنها أضيق بكثير. حدّ العرض 0.24 لا 0.3:
         حلقة و حين تنكمش بارتفاعها إلى حجم علامة (≤0.26 من
         ارتفاع الكلمة، 78 من 10800 محاولة اهتزاز ±3.5% في 12
         كلمة و) كان عرضها 0.24–0.30 من الارتفاع المرجعي في 8
         منها فلا يحميها حدّ 0.3، فتُحذف كضمة فوق ذيلها ويُقرأ
         الذيل وحده ن (عوامل عنامل ودوال دنال وطاولة طانلة،
         كلٌّ 89/90 نصًا وخامًا بقياس 30×3). عند 0.24 تُحمى
         الحلقات الـ78 كلها، ولا تُحمى ضمة ولا سكون واحدة من
         3600 محاولة لكلٍّ فوق و (عرض السكون أقصاه 0.211،
         والضمة ذات الطرفين المتقاربين <0.1 عرضها ≤0.22).
         حدّ صريح: حلقة و منكمشة العرض دون 0.24 من ارتفاع
         الكلمة قد تُحذف كعلامة، وسكون مرسومة بعرض يتجاوز
         0.24 من ارتفاع الكلمة تُحمى فتبقى وتُقرأ حرفًا */
      !strokes.some(s => {
        const pts = normalizeStroke(s.points || s);
        return pts.length > 2 && b.width > 0.24 * markRefH &&
          Math.hypot(pts[0].x - pts[pts.length - 1].x,
            pts[0].y - pts[pts.length - 1].y) < 0.1 * markRefH;
      });
    glyphs = glyphs.flatMap(g => {
      const gb = g.bounds;
      /* علامة لم تلتصق بحرفها فصارت عنقودًا وحده فوق السطر أو تحت
         خط القاعدة (شدة فوق ج في مجموع كانت تُقرأ حرفًا زائدًا) */
      if (glyphs.length > 1 && isMarkSize(gb, g.strokes) &&
          (gb.maxY < markTop + 0.32 * markRefH ||
           gb.minY > baseline - 0.08 * markRefH))
        return [];
      if (g.strokes.length < 2) return [g];
      const kept = g.strokes.filter(s => {
        const b = strokeBounds([s]);
        if (!b) return true;
        const rest = g.strokes.filter(o => o !== s);
        const rb = strokeBounds(rest);
        if (!rb) return true;
        const above = b.maxY < rb.minY + 0.3 * rb.height;
        const below = b.minY > rb.maxY - 0.15 * rb.height;
        if (!above && !below) return true;
        const markSize = isMarkSize(b, [s]);
        /* خطاف همزة صغير (شكل قالب ئ/أ الثاني: رأس مفتوح ذيله
           ينتهي وسط عرضه لا عند أقصى يمينه) كان يُحذف كتشكيل
           فيُقرأ صحن ئ وحده ب/ن (قياس قوالب ثانية، اهتزاز ±3.5%
           وتباين حجم ±6%، 30×3، بذور 0959: دائرة خامها 38/90
           وقائمة 19/90 ومسائل 24/90 وفائدة 30/90 وسائل 28/90،
           بينما قالب ئ الأول 3959/3960 نصًا وخامًا). دورانه
           الموقّع وسيطه 171° فيُصنَّف حلقيًا كضمة، ومساحة صندوقه
           وسيطها 0.037 من مربع المقياس دون حارس المساحة 0.055،
           وتباعد طرفيه وسيطه 0.72 من عرضه دون حارس الطرفين.
           الفارق البنيوي: بدايته عند أقصى يساره ونهايته ليست عند
           أقصى يمينه وإغلاق مساره فضفاض (أدنى إغلاق بعيد على
           المسار وسيطه 0.69 من عرضه) ومساره طويل نسبة لعرضه
           (وسيطه 1.87) وارتفاعه واضح (وسيطه 0.77 من عرضه)
           وانعكاساته الرأسية اثنان على الأكثر. محاكاة 20000
           محاولة لكل شكل بنفس الاهتزاز: بهذه الصفة يُحمى الخطاف
           في 19623، ولا تُحمى ضمة ولا سكون ولا فتحة ولا شدة
           بمقياس 0.7 ولا 1.0 إلا 1 من 160000 (بداية الضمة
           منزاحة عن يسارها وذيلها عند أقصى يمينها وإغلاقها
           أضيق، والسكون مغلقة، والفتحة قصيرة المسار، والشدة
           حدبتان بانعكاسات أكثر وارتفاع أقل). حدّ صريح: خطاف
           مرسوم بذيل ممتد لأقصى يمينه يبقى على الحرّاس القدامى
           أدناه، وعلامة تبدأ أقصى يسارها وتنتهي وسطها بإغلاق
           فضفاض ومسار طويل قد تُحمى فتُقرأ همزة خامًا ويعيدها
           القاموس في كلماته */
        {
          const pts = normalizeStroke(s.points || s);
          if (pts.length >= 3 && b.width > 0 &&
              b.height > 0.45 * b.width &&
              pts[0].x - b.minX <= 0.05 * b.width &&
              pts[pts.length - 1].x - b.minX <= 0.9 * b.width) {
            const plen = pathLength(pts);
            let changes = 0, prev = 0;
            for (let i = 1; i < pts.length; i++) {
              const dy = pts[i].y - pts[i - 1].y;
              if (Math.abs(dy) > 0.2 * b.height) {
                const sign = Math.sign(dy);
                if (prev && sign !== prev) changes++;
                prev = sign;
              }
            }
            const cum = [0];
            for (let i = 1; i < pts.length; i++)
              cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x,
                pts[i].y - pts[i - 1].y));
            let minClosure = Infinity;
            for (let i = 0; i < pts.length; i++)
              for (let j = i + 1; j < pts.length; j++)
                if (cum[j] - cum[i] >= 0.45 * plen)
                  minClosure = Math.min(minClosure,
                    Math.hypot(pts[j].x - pts[i].x,
                      pts[j].y - pts[i].y));
            if (plen > 1.4 * b.width && changes <= 2 &&
                minClosure > 0.4 * b.width) return true;
          }
        }
        /* جسم ألف وحده: العلامة فوقه مدة آ أو همزة أ/إ لا تشكيل.
           عتبة الارتفاع 0.48 لا 0.55: جسم أ/إ/آ الاسمي
           0.64/0.62/0.62 من المقياس وmarkRefH منتفخ بأطول حرف
           في الكلمة (خ/ا كامل الارتفاع)، فكانت 0.55 داخل ذيل
           التوزيع ويُحذف الخطاف كتشكيل (قياس اهتزاز ±3.5%
           وتباين حجم ±6%، 30×3، بذور 0659: إحداثي خامها احداثي
           وإسلام/أخرى اسلام/اخرى نصًا وخامًا، نسبة الجسم
           0.547/0.543/0.537، 3 من 6 خسائر القياس؛ محاكاة 20000
           محاولة لكلٍّ من أ/إ/آ بجوار ستة حروف طويلة: إ/آ تحت
           0.55 في 62/67 محاولة وحدّها الأدنى 0.514/0.524 وأ
           حدّها 0.550، فـ0.48 تحت كل المقاس). لا جسم مفرد ضيق
           آخر يدخلها: شريط ط/ظ لا يكون وحده مع علامة بحجم
           تشكيل (صحنه أعرض من حدّ العلامة ونقطة ظ أقصر مسارًا
           منها) وباقي الأجسام المفردة أعرض من حدّ العرض 0.18
           أصلًا. حدّ صريح: ألف عارية قصيرة الجسم فوقها فتحة/
           ضمة/كسرة حقيقية تُقرأ أ/إ كما كانت الطويلة تُقرأ،
           وجسم أقصر من 0.48 من أطول حرف يبقى خطافه على الحذف */
        if (rest.length === 1 && rb.width < 0.18 * markRefH &&
            rb.height > 0.48 * markRefH) return true;
        /* مدة آ/خطاف أ/إ حين تجاورها علامة فعلية: الباقي لم
           يعد جسم الألف وحده فيسقط حارسه أعلاه وتُحذف المدة
           (عرضها 0.39 من المقياس) كتشكيل فيُقرأ آحاد ا خامًا
           (قياس بذور 1559: خام آحاد مع فتحة 0.40 فوقها
           49/90 قبل صفة العلامة الصغيرة و26/90 بعدها لأن
           الفتحة صارت تُحذف فبقيت ألف عارية). ضربة عريضة
           فوق باقٍ فيه جسم ألف طويل ضيق أو تحته مدة/خطاف لا
           علامة، والعلامة الصغيرة نفسها أضيق من 0.27×markRefH
           فتُحذف كما هي. حدّ صريح: فتحة كبيرة (0.85 فأكثر)
           فوق آ قد تُحمى كمدة فتبقى */
        if (b.width > 0.27 * markRefH && rest.some(o => {
          const ob = strokeBounds([o]);
          return ob && ob.width < 0.18 * markRefH &&
            ob.height > 0.48 * markRefH;
        })) return true;
        /* نقطتان/ثلاث نقاط مرسومة أقواسًا (ت/ث/ش فوق
           الجسم، ي تحته): كل قوس وحده يشبه علامة
           فيُحذف بصفات الفتحة/الحلقة/الشدة المنهارة
           أو الحذف العام (نظيفًا 8/8 فوق و7/8 تحت،
           وباهتزاز ±3.5% وحجم ±6%، 8 كلمات×20×بذرتين:
           فوق خام 39/320 وتحت 264/320، وببذرتين
           جديدتين 17/320 و256/320). الفارق البنيوي
           الزوج نفسه لا شكل القوس (فصل الشكل عن
           الشدة الصغيرة ضعيف، ~1.5× فقط بمحاكاة
           20000): لا علامةَ زوجها متجاور أفقيًا فوق
           الجسم أو تحته — التنوين والشدة+فتحة
           متراكبان رأسيًا فيسقطهما شرط التجاور
           (dx فوق 0.9×العرض الأصغر وdy دون 0.8×dx
           ودون 0.22×markRefH) — بينما نقاط ت/ث/ش/ي
           متجاورة. فزوج ضربتين صغيرتين (عرض وارتفاع
           دون 0.26×markRefH) من 4 نقاط فأكثر (القوس
           5 نقاط، والفتحة/الكسرة ضربتان فلا تُحمى
           فتحة بجانب نقطة) على جهة واحدة من جسم
           عريض يُحمى من الحذف. قياسه بنفس الاهتزاز:
           فوق 39→244/320 وتحت 264→319/320 وقوس
           مفرد 209→229/800 (أزواج ة/ق في كلماته)،
           وبالبذرتين الجديدتين فوق 17→243 وتحت
           256→319 ومفرد 103→109 من 400، ونظيفًا
           فوق وتحت 8/8. بلا تراجع: شدة 851/907/930
           من 960 بمقاييس 0.30/0.40/0.45 وفتحة
           478/480 وتنوين فتح 469/480 وضمة 460/480
           وسكون 480/480 وشدة/ضمة/فتحة فوق منقّط
           308/317/319 من 320 وحرّاس نظيفة مهتزة
           680/680، كلها ثابتة قبل/بعد وبالبذور
           الجديدة. حدّ صريح: قوس نقطة مفردة فوق
           الجسم يبقى على صفاته القديمة (229/800)،
           وعلامة مرسومة 4 نقاط فأكثر بجانب نقطة
           قوسية على مستواها قد تُحمى فتُقرأ نقطة،
           ونقطة قوسية بجانب نقطة عادية قصيرة
           النقاط لا تُحمى بهذه الصفة */
        if ((above && !below) || (below && !above)) {
          const smallDot = x => x.width > 0.04 * markRefH &&
            x.width <= 0.26 * markRefH &&
            x.height <= 0.26 * markRefH;
          if (smallDot(b) &&
              normalizeStroke(s.points || s).length >= 4)
            for (const o of rest) {
              const ob = strokeBounds([o]);
              if (!ob || !smallDot(ob) ||
                  normalizeStroke(o.points || o).length < 4)
                continue;
              const dx = Math.abs((b.minX + b.maxX) / 2 -
                (ob.minX + ob.maxX) / 2);
              const dy = Math.abs((b.minY + b.maxY) / 2 -
                (ob.minY + ob.maxY) / 2);
              if (dx < 0.9 * Math.min(b.width, ob.width) ||
                  dy > 0.8 * dx || dy > 0.22 * markRefH)
                continue;
              const bb2 = strokeBounds(rest.filter(x => x !== o));
              if (!bb2 || bb2.width <= 0.18 * markRefH) continue;
              const side = x => above
                ? x.maxY < bb2.minY + 0.3 * bb2.height
                : x.minY > bb2.maxY - 0.15 * bb2.height;
              if (side(b) && side(ob)) return true;
            }
        }
        /* قوس نقطة مفردة فوق الجسم (خ/ذ/ز/ض/غ/ف): حماية الزوج
           أعلاه لا تمسّه وحده، فيُحذف بصفات الفتحة/الحلقة/
           الشدة المنهارة أو الحذف العام (اهتزاز ±3.5% وحجم
           ±6%، 10 كلمات×20×4 بذور: خام 229/800، وببذور
           جديدة 220/800). الفارق البنيوي موضعه وشكله معًا:
           العلامة ممركزة فوق حرفها بينما نقطة الحرف منزاحة
           عن مركز جسمها اسميًا (ذ ‎-0.15 وز/غ +0.09 من عرض
           الجسم)، ونقطة وسط القوس قمّته بينما وسط الشدة
           واديها. ففوق جسم عريض غير طويل ضيق (ارتفاعه دون
           1.5×عرضه؛ م/ل/ك الطويلة لا توأم منقّط لها فوقها
           وانزياح العلامة فوقها يتضخّم نسبة لعرضها الضيق)
           وبلا نقاط صغيرة في الباقي (الحرف يحمل نقطته هذه
           أصلًا، وعلامة فوق منقّط باقيها فيه نقطة)، ضربة
           صغيرة من 4 نقاط فأكثر منزاحة المركز ‎0.085×عرض
           الجسم فأكثر ونقطة وسطها في أعلى 0.65 من ارتفاعها
           ومسارها دون 2.6×عرضها وطرفاها متباعدان
           ‎0.6×عرضها فأكثر (لا حلقة ضمة/سكون) تُحمى من
           الحذف قبل صفات العلامات كلها. قياسه بنفس الاهتزاز:
           قوس مفرد 229→453/800 وبالبذور الجديدة 220→437/800،
           ونظيفًا قوس أعرض (0.14 من المقياس) فوق ذ/ز/غ/ف
           0/4→4/4. بلا تراجع في المجموعتين: شدة
           851/907/930 من 960 وبجديدة 842/912/925، وفتحة
           478/480 وتنوين فتح 469 وبجديدة 477 وضمة 460
           وبجديدة 459 وسكون 480/480 وشدة منهارة 390/423
           وبجديدة 399/422 من 480، ونقاط قوسية متعددة
           244 وبجديدة 243 من 320 وتحت الجسم 319/320،
           وحرّاس نظيفة مهتزة 680/680 وبجديدة 679/680 —
           كلها ثابتة قبل/بعد. حدّ صريح: علامة
           مرسومة منزاحة عن مركز حرفها بهذا القدر وقمّتها
           وسطية قد تُحمى فتُقرأ نقطة، وقوس نقطة ممركز
           (خ/ض انزياحهما الاسمي دون العتبة) يبقى على
           صفاته القديمة، وقوس فوق جسم يحمل نقاطًا أخرى
           لا تمسّه هذه الصفة */
        if (above && !below && rb.width > 0.18 * markRefH &&
            rb.height <= 1.5 * rb.width &&
            b.width > 0.04 * markRefH &&
            b.width <= 0.26 * markRefH &&
            b.height <= 0.26 * markRefH && b.height > 0 &&
            !rest.some(o => {
              const ob = strokeBounds([o]);
              return ob && ob.width < 0.22 * rb.width &&
                ob.height < 0.22 * rb.width;
            })) {
          const pts = normalizeStroke(s.points || s);
          const offset = Math.abs((b.minX + b.maxX) -
            (rb.minX + rb.maxX)) / 2 >= 0.085 * rb.width;
          /* قوس ممركز (خ/ض): انزياحه دون العتبة فلا يكفي
             الموضع، والفارق قمّة وحيدة وسطية فوق وتر
             الطرفين: سهم القوس (الوتر عند x القمة ناقص
             y القمة) يقارب ارتفاعه اسميًا، بينما الفتحة
             المستقيمة سهمها ~0 ووسط الشدة واديها عند
             أقصى y فلا تقترب نقطته الوسطى من القمة،
             وحلقة الضمة/السكون طرفاها متقاربان أصلًا.
             فالممركز يُحمى بسهم فوق 0.5×ارتفاعه وقمة
             في وسط 0.25–0.75 من عرضه ونقطة وسطى ضمن
             0.35×ارتفاعه من القمة وارتفاع بين
             0.30 وعرضه كاملًا وفوق جسم عريض (عرضه
             0.68×markRefH فأكثر) وطرفاه عند أقصيي
             عرضه، والمنزاح يبقى على شروطه. سقف
             الارتفاع القديم 0.6×العرض وعرض الجسم
             0.80×markRefH كانا على حدّ السكين لحرف ح
             (عرضه 66 مقابل 66.8 اسميًا) واهتزاز
             النقاط يضخّم ارتفاع القوس ويزيح قمّته
             ويخلق تغيّرات اتجاه وهمية قربها، فمنطقة
             موت الاتجاه 0.30×الارتفاع لا 0.12،
             وطول مسار دون 2.1×عرضه لأن حلقة
             السكون/الضمة مسارها نحو π×عرضها والقوس
             المفتوح أقصر بوضوح (بلا شرط المسار
             حُميت حلقة سكون فضفاضة فوق و فقُرئت ؤ)؛
             والشدة/الضمة/السكون محروسة بعدد
             التغيّرات ووسط القوس وطرفيه وطول
             المسار لا بسقف الارتفاع. قياسه (اهتزاز ±3.5% وحجم
             ±6%، 15 حالة×60): قوس مفرد 469→594/900
             وببذور جديدة 492→591، مقابل شدة
             331→329/360 وبجديدة 327 ثابتة (نقطة
             الحرف هوية والشدة تشكيل) وفتحة 239
             وضمة 240 وسكون 235 من 240 ثابتة.
             حدّ صريح: شدة مهتزّة لقمّة واحدة فوق
             ح/ص/ع/د قد تُحمى كنقطة، وقوس ممركز فوق
             جسم أضيق يبقى على صفاته القديمة */
          let centeredArc = false;
          if (!offset && pts.length >= 4 &&
              rb.width >= 0.68 * markRefH &&
              b.height >= 0.30 * b.width &&
              b.height <= 1.0 * b.width) {
            const peak = pts.reduce((a, p) =>
              p.y < a.y ? p : a, pts[0]);
            const p0 = pts[0], p1 = pts[pts.length - 1];
            const span = p1.x - p0.x;
            const chordY = span
              ? p0.y + (p1.y - p0.y) * (peak.x - p0.x) / span
              : Math.max(p0.y, p1.y);
            /* قمّة واحدة: اتجاه y يتغيّر مرة واحدة
               (نزول للقمة ثم صعود)؛ الشدة قمّتان
               بثلاثة تغيّرات ولو اهتزّت إحدى قمّتيها
               للوسط، والفتحة بلا تغيّر */
            let turns = 0, dir = 0;
            for (let i = 1; i < pts.length; i++) {
              const dy = pts[i].y - pts[i - 1].y;
              if (Math.abs(dy) <= 0.30 * b.height) continue;
              const d = dy > 0 ? 1 : -1;
              if (dir && d !== dir) turns++;
              dir = d;
            }
            /* وادي الشدة في وسط عرضها عند أقصى y،
               بينما نقاط وسط القوس قرب قمّته */
            const midClear = pts.every(p => {
              const fx = (p.x - b.minX) / b.width;
              return fx < 0.25 || fx > 0.75 ||
                p.y - b.minY <= 0.72 * b.height;
            });
            /* طرفا القوس عند أقصيي عرضه، بينما ضمة
               منهارة طرفاها داخل العرض أو بجهة واحدة */
            const endFx = [pts[0], pts[pts.length - 1]]
              .map(p => (p.x - b.minX) / b.width);
            const endsWide = Math.min(...endFx) <= 0.2 &&
              Math.max(...endFx) >= 0.8;
            centeredArc = turns <= 1 && midClear && endsWide &&
              pathLength(pts) <= 2.1 * b.width &&
              (peak.x - b.minX) / b.width >= 0.25 &&
              (peak.x - b.minX) / b.width <= 0.75 &&
              chordY - peak.y >= 0.5 * b.height &&
              pts[Math.floor(pts.length / 2)].y - b.minY <=
                0.35 * b.height;
          }
          if ((offset || centeredArc) && pts.length >= 4 &&
              (pts[Math.floor(pts.length / 2)].y - b.minY) /
                b.height <= 0.65 &&
              pathLength(pts) <= 2.6 * b.width &&
              Math.hypot(pts[0].x - pts[pts.length - 1].x,
                pts[0].y - pts[pts.length - 1].y) >= 0.6 * b.width)
            return true;
        }
        /* فتحة/كسرة/تنوين صغيرة (0.7 من الحرف) فوق الحرف أو تحته
           كانت تبقى فتُقرأ حرفًا (قياس اهتزاز ±3.5% وتباين حجم
           ±6%، 30×3، بذور 1059: فتحة فوق أول حرف 40 كلمة نصها
           2173/3600 وخامها 2164 وكسرة 2014/1963 وتنوين
           1451/1438، بينما ضمة 3594 وسكون 3600 وشدة 3558):
           مسارها الاسمي 0.198 من مقياس الحرف دون عتبة حجم
           العلامة 0.22×markRefH فلا تدخل الحذف أصلًا، وإن دخلت
           فوق جسم حامل همزة (و/صحن ب) بنسبة عرض/ارتفاع دون 2.2
           بقيت كخطاف لأن فحص الشكل الحلقي لا يراها (ضربة من
           نقطتين). الفارق البنيوي: ضربة مستقيمة مسطحة فوق
           الجسم أو تحته، مسارها لا يتجاوز 1.35×عرضها (خطاف
           الهمزة مساره/عرضه وسيطه 1.88 فأكثر) وأعرض بوضوح من
           نقطة حرف نسبة لجسمها نفسه لا لارتفاع الكلمة (عرضها
           فوق 0.21×عرض الجسم ومسارها فوق 0.22×عرضه وكلاهما
           فوق 0.16×ارتفاعه وارتفاعها
           دون 0.35×ارتفاعه؛ عتبة markRefH وحدها تخدع في
           الكلمات القصيرة حيث markRefH نحو 0.62 من المقياس
           فتقترب النقطة المهتزة منها). محاكاة 40000 محاولة لكل
           شكل بنفس الاهتزاز: الفتحة بهذه الصفة 75.8% فأكثر فوق
           أي حرف، ونقطة الحرف صفر من 40000،
           وخطاف ئ الثاني صفر؛ بعتبات أرخى (0.19/0.19/0.15)
           حُذفت نقطة ة/ذ مهتزة في 4 من 17820 محاولة قاموسية
           وبعتبات 0.20/0.21/0.16 بقيت واحدة (جذور) فشُدّدت
           إلى هنا. حارس الألف أعلاه
           يسبقها فمدة آ لا تُمسّ، وجسم مفرد ضيق كالألف مستثنى
           أصلًا. حدّ صريح: فتحة مرسومة صغيرة العرض نسبة
           لجسمها أو منحنية بمسار يتجاوز 1.35×عرضها تبقى كما
           كانت، وفتحة منفصلة العنقود عن حرفها خارج الشريحة،
           ونقطة مهتزة حتى صفة الفتحة تمامًا قد تُحذف */
        if (rb.width > 0.18 * markRefH && b.height <= 0.35 * rb.height) {
          const plen = pathLength(normalizeStroke(s.points || s));
          /* سقف عرض 0.30×markRefH في صفتي المفردة والضيقة:
             مدة آ عرضها 0.39 من المقياس وكانت تُحذف كفتحة
             نسبة لباقٍ ضيق (ألف+فتحة صغيرة) فيُقرأ آحاد
             ا/أ خامًا، بينما أقصى عرض فتحة 0.85 مهتزة
             ~0.29؛ قياس بذور 1559 أظهر تراجع خام آحاد مع
             فتحة فوقها قبل السقف */
          if (b.width > 0.21 * rb.width && plen > 0.22 * rb.width &&
              b.width > 0.16 * rb.height && plen > 0.16 * rb.height &&
              b.width < 0.30 * markRefH &&
              plen <= 1.35 * b.width)
            return false;
          /* بقايا المفردة نفسها أكبر خاسر متبقٍّ بعد زوج التنوين
             (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 1259:
             فتحة فوق أول حرف 40 كلمة نصها 2133/3600 بمقياس 0.55
             و3139 بمقياس 0.7 و3577 بمقياس 0.85، وكسرة تحتها
             2061 و3170 و3574، بينما تنوين 3567 وضمة 3595 وسكون
             3600 وشدة 3557 والقاموس بلا علامات 17820/17820):
             منحدر المقياس نفسه يثبت أن عتبة الحجم هي العلة،
             ومحاكاة 40000 محاولة لكل شكل تسمّي الشرطين الساقطين
             — فوق جسم و بمقياس 0.7 عرض الضربة دون 0.21×عرض الجسم
             في 7918 ومسارها دون 0.22×عرضه في 4485، مقابل 237
             فقط لشرط الارتفاع 0.16×ارتفاعه — لأن عرضها الاسمي
             0.182 من المقياس فوق جسم عرضه ~0.76 منه. الفارق
             البنيوي: تخفيف عتبتي العرض وحدهما إلى 0.17/0.18 مع
             إبقاء عتبة الارتفاع 0.16 كما هي (هي حارس النقاط على
             الأجسام الضيقة الطويلة ع/ة/غ)، وبشرط ميل هندسي نازل
             من اليسار لليمين فوق الجسم كشكل الفتحة لأن نقطة
             الحرف ميلها صاعد اسميًا (+0.89 مقابل ‎-0.42 للفتحة؛
             بلا شرط الميل حُذفت نقطة ذ المهتزة لأقصى عرضها في
             927 من 40000 محاكاة ونقطة ف في 279 وز في 110،
             وبشرطه ميلًا دون ‎-0.05 هبطت إلى 26 و7 و1)، ودون
             شرط ميل تحت الجسم وحده لأن نقاط ما تحته على أجسام
             عريضة (ب/ي عرضهما 0.76 فعتبة العرض المخففة 0.129
             فوق أقصى عرض نقطة مهتزة ~0.118 من المقياس، صفر من
             40000 لب/ي، ونقطة ج داخل صحنها لا فوقه ولا تحته).
             محاكاة 40000 لكل شكل: فتحة 0.7 فوق جسم عريض من
             30311–31854 إلى 38337–38728، وكسرة 0.7 من
             30153–31763 إلى 38452–38872، وفتحة/كسرة 0.55 من
             10920–12980 إلى 25608–27890، وخطاف ئ الثاني لا
             يزيد (2 بالصفة القديمة وصفر بالمخففة) ومدة آ محمية
             بحارس الألف قبلها وبعرض جسمها الضيق أصلًا. حارس
             الألف أعلاه يسبقها وجسم مفرد ضيق كالألف مستثنى
             أصلًا. حدّ صريح: فتحة مرسومة صاعدة الميل أو أضيق من
             العتبات المخففة أو منحنية بمسار يتجاوز 1.35×عرضها
             تبقى على الصفة القديمة، ونقطة مرسومة عريضة نازلة
             الميل فوق جسم ضيق قصير (ذ/ف/ز) قد تُحذف (26/7/1
             من 40000 محاكاة)، وكسرة تحت جسم ضيق قصير بنقطة
             تحته قد تسحب نقطته، وعلامة منفصلة العنقود عن حرفها
             خارج الشريحة */
          /* بقايا المفردة الضيقة فوق الأجسام الطويلة أكبر خاسر
             متبقٍّ بعد تخفيف عتبتي العرض (قياس اهتزاز ±3.5%
             وتباين حجم ±6%، 30×3، بذور 1259: فتحة 0.55 فوق أول
             حرف 40 كلمة نصها 2799/3600 وكسرة تحتها 2742،
             أسوأها كسرة خبز 46/90 وفتحة طير 54 وخط 55، وفتحة
             0.7 نصها 3485 وكسرة 3485): شرط الارتفاع
             0.16×ارتفاع الجسم صار هو الساقط الأكبر فوق الأجسام
             الطويلة — محاكاة 40000 محاولة لكل شكل باهتزاز
             ±3.5% وحجم ±6%: فوق خ بمقياس 0.55 عرض الضربة دون
             0.16×ارتفاع الجسم في 22277 ومسارها في 14594، مقابل
             11614 لشرط 0.17×عرضه و1401 لنسبة المسار/العرض
             1.35 و1192 للميل النازل؛ وفوق غ 22179 مقابل 2934
             لشرط العرض، وفوق ق 21663 وفوق ش 19856. الفارق
             البنيوي: تخفيف معامل الارتفاع وحده إلى 0.14 في هذه
             الصفة الضيقة (شرطا العرض 0.17/0.18 والميل النازل
             فوق الجسم كما هي حرّاس النقاط، والصفة القديمة
             أعلاها بمعاملها 0.16 كما هي): المحاكاة ترفع فتحة
             0.55 فوق خ من 17132 إلى 25309 وفوق غ من 17242
             إلى 26183 وفوق ق من 17759 إلى 26372 وفوق ش من
             19464 إلى 25558 وفوق ك/م/ع/ذ/ز بنحو 5600–8700،
             بينما حذف نقطة ة خطأً بلا حارس إضافي يبلغ 25+20 من
             40000 بقالبها الأول و39+46 بالثاني (قياس قبل/بعد
             بنفس البذور أظهره تراجعًا فعليًا: قائمة ودائرة
             وزاوية ونسبة فقدت نقطة ة في 5 مداخل من 598)،
             ونقطتا ة منزاحتان أفقيًا عن مركز جسمهما بنحو ربع
             عرضه بينما العلامة فوق حرفها أو تحته ممركزة عليه،
             فبشرط تمركز أفقي |Δcx| ≤ 0.15×عرض الجسم داخل هذه
             الصفة هبط حذف نقطة ة إلى صفر من 40000 بقالبها
             معًا ونقطة ف إلى صفر ونقطة ذ من 53 إلى 15، دون
             كلفة علامة تذكر (أقصاها ك 27855 مقابل 27948 من
             40000 فوقها بمقياس 0.55 في المحاكاة)، وبقيت نقطة
             غ 22 ونقطتا ب/ي تحت الجسم صفرًا كما كانتا (شرط
             العرض وحده يحرسهما). إلغاء شرط الارتفاع
             كليًا بسقف مرجعه عند عرض الجسم يرفع العلامة أكثر
             (خ إلى 26868 وغ إلى 35077) لكنه يفتح نقطة ة إلى
             186+190 من 40000 بقالبها الثاني ونقطة غ إلى 37
             فمرفوض هذه الشريحة، وتخفيف شرطي العرض أيضًا إلى
             0.15/0.16 يفتح نقطة ب تحت الجسم إلى 48+185
             فمرفوض. حارس الألف أعلاه يسبقها وجسم مفرد ضيق
             كالألف مستثنى أصلًا. حدّ صريح: فتحة مرسومة أضيق من
             العتبات المخففة أو صاعدة الميل أو منحنية بمسار
             يتجاوز 1.35×عرضها أو منزاحة أفقيًا عن مركز جسمها
             بأكثر من 0.15×عرضه تبقى على الصفة القديمة، ونقطة
             مرسومة عريضة نازلة الميل ممركزة فوق غ قد تُحذف
             (22 من 40000 محاكاة)، وعلامة منفصلة العنقود عن
             حرفها خارج الشريحة */
          if (b.width > 0.17 * rb.width && plen > 0.18 * rb.width &&
              b.width > 0.14 * rb.height && plen > 0.14 * rb.height &&
              b.width < 0.30 * markRefH &&
              plen <= 1.35 * b.width &&
              Math.abs((b.minX + b.maxX) - (rb.minX + rb.maxX)) / 2 <=
                0.15 * rb.width) {
            if (below && !above) return false;
            const pts = normalizeStroke(s.points || s);
            let lo = pts[0], hi = pts[0];
            for (const p of pts) {
              if (p.x < lo.x) lo = p;
              if (p.x > hi.x) hi = p;
            }
            if (hi && lo && hi.x > lo.x &&
                (hi.y - lo.y) / (hi.x - lo.x) < -0.05)
              return false;
          }
          /* فتحة/كسرة صغيرة جدًا (0.30–0.45 من الحرف) فوق جسم
             قصير أو تحته كانت تبقى فتُقرأ نقطة حرف (فحص نظيف
             14:59: فتحة 5/10 و5/10 و6/10 بمقاييس 0.30/0.40/0.45
             وكسرة 4/10 و4/10 و5/10، سلام→فلام ونور→فور
             وبحر→تحر؛ وقياس اهتزاز ±3.5% وحجم ±6%، 30×3،
             بذور 1559: فتحة فوق أول حرف 40 كلمة نصها
             1407/3600 بمقياس 0.30 و1807 بمقياس 0.40 و2176
             بمقياس 0.45 وكسرة تحتها 1278 و1729 و2122):
             عرضها الاسمي 0.078–0.117 من المقياس داخل مدى عرض
             نقطة مهتزة أصلًا، فتخفيف عتبات العرض وحده إلى
             0.12/0.13 يفتح حذف نقطتي ب/ي تحت الجسم إلى
             آلاف من 620000 محاكاة نقطة. الفارق البنيوي الميل
             والتمركز ونسبة جسم الكسرة: ميل الفتحة الاسمي
             ‎-0.42 ونقطة الحرف +0.89، فبميل أشدّ من ‎-0.35
             وعتبات 0.10/0.11×عرض الجسم و0.06×ارتفاعه وتمركز
             0.15×عرضه تلتقط المحاكاة (20000 محاولة لكل حرف)
             فتحة 0.30 في 137867/500000 مقابل 30773 بالصفة
             الضيقة و0.40 في 222501 مقابل 125380، وحذف نقاط
             فوق الجسم 60 من 620000 (أسوأها غ 18/20000).
             والكسرة ميلها +0.385 كالنقطة اتجاهًا لكن أخفّ،
             ونقطتا ب/ي على صحن قصير عريض (ارتفاعه/عرضه
             0.53–0.71) بينما أجسام الكسرة المغطاة أطول
             (س/ن/ر/د/ع/خ/غ فوق 0.80)، فبشرط ارتفاع الجسم
             فوق 0.80×عرضه وتمركز أضيق 0.10×عرضه (نقطتا ي
             منزاحتان ±0.16×عرض الصحن) وميل بين 0.05 و0.70
             تلتقط كسرة 0.30 في 188490/520000 مقابل 38096
             و0.40 في 292826 مقابل 141888، وحذف نقاط تحت
             الجسم صفر من 620000 محاكاة. وسقف عرض الضربة
             0.22×markRefH يحمي مدة آ (عرضها 0.39 من المقياس
             وكانت تُحذف كفتحة صغيرة نسبة لباقٍ ضيق حين
             تجاورها فتحة فعلية فتراجع خام آحاد في القياس
             الأول، بينما أقصى عرض علامة 0.45 مهتزة ~0.19).
             حارس الألف يسبقها
             وجسم مفرد ضيق كالألف مستثنى أصلًا. حدّ صريح:
             وفتحة صغيرة ميلها أخفّ من ‎-0.35 أو منزاحة عن
             مركز جسمها تبقى، ونقطة مرسومة عريضة نازلة الميل
             بشدة فوق غ قد تُحذف (18/20000 محاكاة)، وعلامة
             منفصلة العنقود عن حرفها خارج الشريحة.
             كسرة صغيرة تحت صحن ب/ت/ث/ي: نسبة ارتفاع الباقي
             (صحن+نقاط) لعرضه ب 0.74 وي 0.71 وت 0.82 فشرط
             0.80 يسقطها فتُقرأ نقطة ثانية (نظيفًا بحر→يحر
             وبيت→ييت بمقاييس 0.30–0.45 ويوم→ةوم عند 0.40؛
             وقياس اهتزاز ±3.5% وحجم ±6%، 30×3، بذور 1859:
             كسرة تحت أول حرف 40 كلمة صحنية نصها 1194/3600
             بمقياس 0.30 و1871 بمقياس 0.40 و2204 بمقياس
             0.45 و2961 بمقياس 0.55، بينما النظيفة بلا علامة
             3599/3600). الفارق البنيوي أن الكسرة أسفل كل
             ضربات الباقي بما فيها نقاط الصحن نفسها، بينما
             نقطة ب النظيفة باقيها الصحن وحده (نسبته 0.53)
             ونقطتا ي متجاورتان أفقيًا لا إحداهما أسفل
             الأخرى، فتخفيف النسبة إلى 0.65 بشرط أن تبدأ
             الضربة أسفل قاع الباقي (بهامش 0.02×ارتفاعه)
             وأن يحمل الباقي صحنًا عريضًا (عرضه فوق
             1.35×ارتفاعه وفوق نصف عرض الباقي) ونقطة
             صغيرة (بعداها دون 0.22×عرض الباقي)، وبعتبة مسار
             0.10×عرض الباقي في هذه الصفة وحدها (كسرة 0.30
             الاسمية مسارها 0.110×عرض الصحن فتسقط بعتبة
             0.11 بشعرة، وباقي الصفات على 0.11 كما هي)،
             يلتقط في محاكاة 20000 محاولة لكل شكل بنفس
             الاهتزاز كسرة 0.40 تحت ب من 1377 إلى 12153
             وتحت ي من 729 إلى 11972 وتحت ت من 9072 إلى
             12257، وحذف نقاط نظيفة تحت الجسم 3 من 40000
             مرشحة نقطة ي (مهتزة أسفل أختها) وصفر لباقي
             الحروف المنقّطة. حدّ صريح: كسرة مرسومة
             بين الصحن ونقطته لا أسفل النقطة تبقى كما
             كانت، ونقطة ي مهتزة حتى صفة الكسرة تمامًا قد
             تُحذف (3/40000 محاكاة).
             فتحة صغيرة ضحلة الميل (ميلها الاسمي ‎-0.21 بدل
             ‎-0.42): شرط الميل أشدّ من ‎-0.35 يسقطها فتُقرأ
             نقطة (قياس اهتزاز ±3.5% وحجم ±6%، 30×3، بذور
             1859: نصها فوق أول حرف 40 كلمة 1663/3600
             بمقياس 0.30 و2127 بمقياس 0.40 و2401 بمقياس
             0.45 و2942 بمقياس 0.55). تخفيف الميل وحده إلى
             ‎-0.05 يفتح حذف نقاط نظيفة فوق الجسم من 52 إلى
             1996 من نحو 330000 مرشحة نقطة في محاكاة 20000
             لكل حرف، لأن نقطة الحرف المهتزة قد تنقلب نازلة
             الميل. الفارق البنيوي أن الحرف المنقّط يحمل
             نقطته أصلًا في الباقي: فتحة فوق حرف بنقطة واحدة
             باقيها فيه نقطة صغيرة واحدة، وفوق ث/ش ثلاث،
             بينما مرشحة النقطة النظيفة باقيها صفر نقاط
             (خ/ذ/ز/ض/غ) أو نقطتان (نقطة ث/ش العليا) أو
             نقطة أخت واحدة منزاحة المركز (ت/ق/ة). فبميل
             أشدّ من ‎-0.05 وحدها في هذه الصفة الفرعية،
             والضربة فوق كل الباقي (بهامش 0.02×ارتفاعه)
             وممركزة أضيق (0.10×عرضه)، وعدد النقاط الصغيرة
             في الباقي واحد أو ثلاث فأكثر، أو صفر مع صحن
             عريض في الباقي (ط/ص، ونقطة ن داخل صحنها لا
             فوقه ونقطتا ظ/ف منزاحتا المركز)، تلتقط
             المحاكاة (20000 محاولة لكل حرف من أوائل كلمات
             القياس الأربعين) الفتحة الضحلة 0.30 من 90218
             إلى 149386/520000 و0.40 من 129833 إلى 232075
             و0.45 من 138778 إلى 259900 و0.55 من 136079
             إلى 281814، وحذف النقاط النظيفة لا يزيد إلا
             نقطة ق من 1 إلى 10/40000 (أختها في الباقي
             وممركزة أحيانًا) وصفر زيادة لباقي الحروف
             المنقّطة وخطافات الهمزة. امتدادها فوق غير
             المنقّط بلا صحن وفوق ذي النقطتين: مرشحة النقطة
             النظيفة هناك نقطة خ/غ/ذ/ز/ض (باقيها صفر نقاط)
             أو نقطة ث/ش العليا (باقيها نقطتان)، وعرض نقطة
             الحرف الاسمي 0.04–0.05 من المقياس ومهتزة لا
             تتجاوز ~0.12 منه، بينما الفتحة الضحلة أعرض
             بوضوح نسبة لعرض باقيها عند مقاييس 0.40 فأكثر،
             فبعرض ضربة فوق 0.19×عرض الباقي لغير المنقّط
             وفوق 0.16×عرضه لذي النقطتين (والميل ‎-0.05
             والفوقية والتمركز كما هي) تلتقط محاكاة 20000
             لكل حرف الفتحة الضحلة فوق 12 حرفًا غير منقّط
             من 49374 إلى 60173/240000 بمقياس 0.30 ومن
             70523 إلى 102562 بمقياس 0.40 ومن 76368 إلى
             147530 بمقياس 0.55، وفوق ت/ق/ة/ي من 13339
             إلى 18724/80000 بمقياس 0.30 ومن 19797 إلى
             35159 بمقياس 0.40 ومن 20794 إلى 53133 بمقياس
             0.55، وحذف النقاط النظيفة لا يزيد إلا من 61
             إلى 67 من 380560 مرشحة (نقطة غ 19 إلى
             24/20000 ونقطة ث العليا 1، وخطافات الهمزة
             صفر زيادة). تخفيف العرض إلى 0.18/0.14 رُفض:
             يرفع الحذف إلى 76/108 على التوالي. الضيقة
             دون حارس العرض (نظيفًا حساب بضحلة 0.45
             خساب): جرّبت محاكاة 20000 لكل حرف نسبة
             عرضها لنقطتي الأخت في ذي النقطتين وسقف
             ارتفاعها وتمركزًا أضيق وعرضها لارتفاع
             الباقي، فكلها أغلى حذفًا؛ الفارق البنيوي
             مقايضة العرض والميل معًا: نقطة الحرف ميلها
             الاسمي ‎+0.89 والفتحة ‎-0.21، فكلما اشتدّ
             الميل النازل قلّ العرض اللازم للتمييز، وبحدّ
             خطي عرض/عرض الباقي ‎+ 0.20×|الميل| فوق
             0.22 لغير المنقّط و‎+ 0.15×|الميل| فوق
             0.18 لذي النقطتين (فوق حارسي العرض
             القائمين لا بدلًا عنهما) تلتقط المحاكاة
             الضحلة فوق 12 حرفًا غير منقّط من 60173 إلى
             64189/240000 بمقياس 0.30 ومن 102562 إلى
             109162 بمقياس 0.40 ومن 122574 إلى 129245
             بمقياس 0.45 ومن 147530 إلى 152476 بمقياس
             0.55، وفوق ت/ق/ة/ي من 18724 إلى
             20715/80000 و35159 إلى 38113 و43083 إلى
             46128 و53133 إلى 54988، وحذف النقاط
             النظيفة من 67 إلى 73/380560 (بذور جديدة:
             70 إلى 79/380233، وخطافات الهمزة صفر
             زيادة في المجموعتين). نظيفًا كانت علم/دائرة
             بضحلة 0.4 غلم/ذائرة وتمر/يوم/تين بضحلة
             0.45 ثمر/ثوم/ثين. حدّ صريح: ضحلة ضيقة
             وميلها أخفّ من أن يعوّض ضيقها بالحدّ الخطي
             (نظيفًا حساب بضحلة 0.5 تبقى خساب) فوق غير
             منقّط بلا صحن أو ذي نقطتين تبقى على صفة
             الميل ‎-0.35 وحدها، ونقطة غ أو ث/ش عريضة
             نازلة الميل ممركزة قد تُحذف (نحو 6–9
             زيادة/380000 مرشحة محاكاة).
             الضيقة المسطحة فوق جسم بلا توأم منقّط: هندسة
             بضحلة 0.35 كانت ةندسة، لأن هندسة المرشحة نفسها استُنفدت
             (ضربة نقطتين فنسبة مسارها/عرضها دالة في
             ميلها وحده) والإشارة الباقية شكل جسم الباقي:
             م/ه/و جسمها فيه حلقة مغلقة وك/ل جسمها طويل
             (ارتفاعه فوق 1.6×عرضه) ولا حرفَ = ذلك الجسم
             + نقطة فوقه، بينما أجسام التوائم المنقّطة
             (ع/غ ح/خ د/ذ ر/ز س/ش) لا حلقة فيها ونسبتها
             دون 1.6 غالبًا. فبشرط حلقة مغلقة في الباقي
             أو ارتفاعه فوق 1.6×عرضه (داخل صفة الضحلة
             نفسها: ميل أخفّ من ‎-0.05 وفوق كل الباقي
             وتمركز 0.10 وبلا نقاط في الباقي، وبلا حارس
             عرض) تلتقط محاكاة 20000 لكل حرف الضحلة فوق
             12 غير منقّط من 64189 إلى 73147/240000
             بمقياس 0.30 ومن 109162 إلى 115874 بمقياس
             0.40 ومن 129245 إلى 133906 بمقياس 0.45 ومن
             152476 إلى 153718 بمقياس 0.55 (المكسب كله
             م/ه/و بالحلقة وك/ل بالطول)، وحذف النقاط
             النظيفة ثابت 73/380560 وببذور جديدة 70
             ثابتًا أيضًا مع مكسب مماثل، وخطافات الهمزة
             صفر زيادة. عتبة طول 1.4 رُفضت: ترفع الحذف
             إلى 93 (نقطة غ جسمها مهتز النسبة). حدّ
             صريح: ضحلة ضيقة مسطحة فوق جسم توأم منقّط
             (حساب بضحلة 0.5 خساب، طول بضحلة 0.3 ظول)
             تبقى على الحدّ الخطي وصفة الميل ‎-0.35،
             ونقطة ف فوق رأسها الحلقي قد تُحذف إن
             انقلبت نازلة الميل وممركزة فوق كل الباقي
             (صفر زيادة في 20000 محاكاة).
             الضيقة المسطحة فوق جسم توأم منقّط (ح/ع/د/ر/
             س/ط/ص): الخطر نقطة التوأم النظيفة فوق الجسم
             نفسه فلا إشارة في شكل الباقي، والإشارتان
             الباقيتان تمركز المرشحة وفجوتها الرأسية فوق
             الجسم: الفتحة مرسومة ممركزة فوق جسمها بينما
             نقاط التوائم منزاحة اسميًا (غ 0.095 وذ 0.147
             وز 0.10 وض 0.047 من عرض الجسم، وخ وحدها
             ممركزة لكن أقصى عرض نقطتها المهتزة ~0.155
             من عرضه)، ونقاط ذ/ز/ض فجوتها الاسمية كبيرة
             (0.27–0.35 من ارتفاع الجسم) لكن تمركزها
             منزاح، ونقطتا خ/غ فجوتهما صغيرة (0.16/0.17).
             فبصفتين داخل الضحلة نفسها وبلا نقاط في
             الباقي: تمركز ≤0.02 وفجوة فوق 0.10×ارتفاع
             الجسم وعرض فوق 0.16×عرضه، أو تمركز ≤0.04
             وفجوة فوق 0.25 وعرض فوق 0.15، تلتقط محاكاة
             20000 لكل حرف الضحلة فوق 12 غير منقّط من
             73147 إلى 76448/240000 بمقياس 0.30 ومن
             115874 إلى 120469 بمقياس 0.40 ومن 133906
             إلى 138398 بمقياس 0.45 ومن 153718 إلى
             156927 بمقياس 0.55، وفوق أجسام التوائم
             السبعة من 33454 إلى 37227/140000 و60451
             إلى 66140 و73699 إلى 79499 و90849 إلى
             95229، وحذف النقاط النظيفة ثابت 73/380560
             وببذور جديدة 65 ثابتًا أيضًا مع مكسب مماثل،
             وخطافات الهمزة صفر زيادة في المجموعتين.
             تخفيف التمركز وحده إلى 0.03 رُفض: يرفع
             الحذف إلى 192، والفجوة وحدها فوق 0.10 إلى
             792. نظيفًا كانت حساب بضحلة 0.5 خساب وعلم
             بضحلة 0.35 غلم وسفر/رجل/درج/صباح بضحلة
             0.35 ففر/زجل/ذرج/ضباح. حدّ صريح: ضحلة
             أضيق من أن تتجاوز عرضها 0.15×عرض الجسم أو
             منزاحة التمركز فوق 0.04 أو قريبة الفجوة
             تبقى على الحدّ الخطي وصفة الميل ‎-0.35
             (طول بضحلة 0.3 تبقى ظول: مسارها دون
             0.11×عرض الجسم أصلًا)، ونقطة توأم مهتزة
             حتى صفتي التمركز والفجوة تمامًا قد تُحذف
             (صفر زيادة في 40000 محاكاة لكل حرف).
             توسيع الصفتين (حساب بضحلة 0.45 ما زالت خساب:
             عرضها 0.158×عرض ح فتسقط بعتبة 0.16 بشعرة،
             وعلم/عرض بضحلة 0.35 غلم/غرض بعرض 0.157):
             شبكة محاكاة 20000 لكل حرف جرّبت تخفيف كل
             عتبة على حدة وباتحادات، فالتمركز الشديد
             ≤0.02 مع عرض فوق 0.15 وحده بلا شرط فجوة
             (الفجوة القريبة لم تعد تُسقطه)، أو تمركز
             ≤0.06 بفجوة فوق 0.30×ارتفاع الجسم وعرض
             فوق 0.16 (نقطة ض منزاحة 0.047 وفجوتها
             كبيرة لكن عرضها دون ذلك غالبًا)، تلتقط
             الضحلة فوق 12 غير منقّط من 76448 إلى
             77349/240000 بمقياس 0.30 ومن 120469 إلى
             121774 بمقياس 0.40 ومن 138398 إلى 139670
             بمقياس 0.45 ومن 156927 إلى 157834 بمقياس
             0.55، وفوق أجسام التوائم السبعة من 37227
             إلى 38019/140000 و66140 إلى 67407 و79499
             إلى 80765 و95229 إلى 96023، وحذف النقاط
             النظيفة ثابت 73/380560 وببذور جديدة 65
             ثابتًا أيضًا مع مكسب مماثل، وخطافات الهمزة
             صفر زيادة في المجموعتين. اتحاد يضيف تمركز
             ≤0.04 بفجوة فوق 0.10 وعرض فوق 0.17 رُفض:
             يرفع الحذف ببذور جديدة من 65 إلى 67،
             وتخفيف عرض الصفة الأولى إلى 0.145 رُفض
             بحذف 74. نظيفًا انصلحت حساب/حجم/حاصل
             بضحلة 0.45 وعلم/عرض بضحلة 0.35. حدّ صريح:
             ضحلة عرضها دون 0.15×عرض الجسم (سفر/رجل
             بضحلة 0.35 ففر/زجل، طول بضحلة 0.3 ظول)
             أو منزاحة فوق 0.06 أو بين الصفات تبقى على
             الحدّ الخطي وصفة الميل ‎-0.35، ونقطة توأم
             مهتزة حتى الصفات تمامًا قد تُحذف (صفر
             زيادة في 40000 محاكاة لكل حرف).
             بين الصفات ومنزاحة فوق 0.06: الإشارة غير
             المستغلة اتجاه الانزياح الموقّع — نقاط
             التوائم ض/غ/ز منزاحة يمينًا اسميًا
             (+0.04/+0.10/+0.10 من عرض الجسم) وذ يسارًا
             بعيدًا (‎-0.15) وخ يسارًا قريبًا لكن فجوتها
             صغيرة (0.16)، بينما الفتحة ممركزة فانزياحها
             متماثل الاتجاهين. فبصفة انزياح أيسر بين
             ‎-0.08 وصفر وفجوة فوق 0.15×ارتفاع الجسم
             وعرض فوق 0.16×عرضه، أو صفة بين الصفات
             بميل أشدّ من ‎-0.12 وتمركز ≤0.04 وفجوة فوق
             0.10 وعرض فوق 0.17 (اتحاد التمركز/الفجوة/
             العرض وحده رُفض الساعة الماضية بحذف بذور
             جديدة، وحارس الميل يُسقطه)، تلتقط محاكاة
             20000 لكل حرف الضحلة فوق 12 غير منقّط من
             77349 إلى 77775/240000 بمقياس 0.30 ومن
             121774 إلى 122693 بمقياس 0.40 ومن 139670
             إلى 140656 بمقياس 0.45 ومن 157834 إلى
             158569 بمقياس 0.55، وفوق أجسام التوائم
             السبعة من 38019 إلى 38407/140000 و67407
             إلى 68382 و80765 إلى 81938 و96023 إلى
             96960، وحذف النقاط النظيفة ثابت 73/380560
             وبمجموعتي بذور جديدة 74 و71 ثابتًا أيضًا
             مع مكسب مماثل، وخطافات الهمزة صفر زيادة في
             المجموعات الثلاث. شبكة جرّبت أيضًا عرضًا
             دون 0.15 (سفر/رجل) بتمركز/فجوة/ميل/اتجاه
             فكلها رُفضت: أضيقها حذف +1 على الأقل في
             كل مجموعة بذور، وتخفيف بوابة المسار
             0.11 (طول) حذف +91. نظيفًا كانت حساب/سطح/
             حاصل بضحلة 0.5 منزاحة يسارًا 0.05 خساب/
             فطح/خاصل. حدّ صريح: ضحلة عرضها دون
             0.15×عرض الجسم (سفر/رجل بضحلة 0.35 ما
             زالت ففر/زجل، طول بضحلة 0.3 ظول) أو
             منزاحة يمينًا بين الصفات أو يسارًا فوق
             0.08 تبقى على الحدّ الخطي وصفة الميل
             ‎-0.35، ونقطة توأم مهتزة حتى الصفات تمامًا
             قد تُحذف (صفر زيادة في 60000 محاكاة لكل
             حرف).
             انزياح أيسر بفجوة قريبة: صفة الانزياح الأيسر
             تشترط فجوة فوق 0.15 لأن نقطة خ فجوتها
             الاسمية 0.16، لكن أقصى عرض نقطة خ المهتزة
             ~0.155×عرض الجسم، فمقايضة الفجوة بالعرض —
             انزياح أيسر بين ‎-0.08 وصفر وفجوة فوق
             0.02×ارتفاع الجسم وعرض فوق 0.17×عرضه —
             تلتقط محاكاة 20000 لكل حرف الضحلة فوق 12
             غير منقّط من 77775 إلى 77853/240000 بمقياس
             0.30 ومن 122693 إلى 122854 بمقياس 0.40 ومن
             140656 إلى 140802 بمقياس 0.45 ومن 158569
             إلى 158659 بمقياس 0.55، وفوق أجسام التوائم
             السبعة من 38407 إلى 38429/140000 و68382
             إلى 68449 و81938 إلى 82019 و96960 إلى
             97049، وحذف النقاط النظيفة ثابت 73/380560
             وبمجموعتي بذور جديدة 84 و75 ثابتًا أيضًا
             مع مكسب مماثل، وخطافات الهمزة صفر زيادة
             في المجموعات الثلاث. رُفض بالمحاكاة نفسها:
             تمديد الانزياح الأيسر دون ‎-0.08 (حذف +1
             على الأقل، نقطة ذ)، وانزياح أيمن بين
             الصفات بكل حراسه (حذف +1 على الأقل، نقطة
             ض/غ)، وميل أشدّ من ‎-0.18 بتمركز ≤0.06
             (حذف بذور جديدة +1)، وعرض 0.16 للفجوة
             القريبة (حذف بذور جديدة +1). نظيفًا كانت
             حساب بضحلة 0.5 منزاحة يسارًا 0.05 ونازلة
             حتى فجوة 0.11 خساب وسطح بفجوة 0.07 ئطح.
             حدّ صريح: ضحلة عرضها دون 0.15×عرض الجسم
             (سفر/رجل بضحلة 0.35 ففر/زجل، طول بضحلة
             0.3 ظول) أو منزاحة يمينًا بين الصفات أو
             يسارًا فوق 0.08 أو بفجوة دون 0.02 تبقى على
             الحدّ الخطي وصفة الميل ‎-0.35، ونقطة خ
             مهتزة حتى العرض والفجوة تمامًا قد تُحذف
             (صفر زيادة في 60000 محاكاة لكل حرف).
             فتحة مسطّحة الميل (أخفّ من ‎-0.05 حتى صاعدة
             قليلًا): بوابة الميل ‎-0.05 تسقطها ولو أعرض
             من أي نقطة، لكن تخفيفها وحده مرفوض أعلاه
             (حذف 52 إلى 1996) لأنه بلا حرّاس. الفارق
             البنيوي مقايضة الميل بالعرض والانزياح
             والفجوة معًا: ميل دون 0.06 (نقطة الحرف
             الاسمي ‎+0.89) وعرض فوق 0.17×عرض الجسم
             وانزياح موقّع بين ‎-0.06 وصفر وفجوة فوق
             0.10×ارتفاعه، وعدد نقاط الباقي ليس اثنتين
             (صفة ذي النقطتين بميل مسطّح رُفضت: حذف
             نقطة ش العليا +1 ببذور جديدة)، تلتقط
             محاكاة 20000 لكل حرف الضحلة فوق 12 غير
             منقّط من 77853 إلى 80082/240000 بمقياس
             0.30 ومن 122854 إلى 127893 بمقياس 0.40
             ومن 140802 إلى 147581 بمقياس 0.45 ومن
             158659 إلى 166965 بمقياس 0.55، وفوق
             أجسام التوائم السبعة من 38429 إلى
             39648/140000 ومن 68449 إلى 71867 ومن
             82019 إلى 86780 ومن 97049 إلى 103332،
             وفوق ذي النقطة الواحدة (خ/ذ/ز/ض/غ/ف/ن)
             من 55035 إلى 56099/140000 بمقياس 0.30
             ومن 105361 إلى 109870 بمقياس 0.55، وفوق
             ث/ش من 12740 إلى 12844/40000 ومن 30008
             إلى 31119، وحذف النقاط النظيفة ثابت
             73/380560 وبمجموعتي بذور جديدة 79 و72
             ثابتًا أيضًا مع مكسب مماثل، وخطافات
             الهمزة صفر زيادة في المجموعات الثلاث.
             ميل بلا سقف رُفض (حذف نقطة خ +1 ببذور
             جديدة) والانزياح الأيمن/الأيسر الأبعد
             والفجوة دون 0.02 مكسبها ضئيل فلم تُضمّ.
             حدّ صريح: مسطّحة فوق ذي نقطتين (ت/ق/ة/ي)
             أو منزاحة يمينًا أو يسارًا فوق 0.06 أو
             بفجوة دون 0.10 أو عرض دون 0.17 تبقى على
             صفة الميل ‎-0.05، ونقطة مهتزة حتى العرض
             والانزياح والفجوة والميل تمامًا قد تُحذف
             (صفر زيادة في 60000 محاكاة لكل حرف).
             كسرة مسطّحة الميل (نظير الفتحة المسطّحة
             تحت الجسم): صفة الكسرة الصغيرة تشترط ميلًا
             بين 0.05 و0.70 فتسقط الكسرة المسطّحة أو
             الصاعدة قليلًا (ميلها الاسمي ‎+0.21 يهتز
             دون 0.05) فتُقرأ نقطة تحت الجسم (نظيفًا
             علم/عمل بكسرة مسطّحة 0.4 ميلها ‎-0.058
             جلم/جمل). الخطر نقاط ما تحت الجسم
             (ب/ج/ي) وميلها الاسمي ‎+0.89 كالفتحة،
             لكن عرضها الاسمي دون 0.07×عرض جسمها
             فحارس العرض وحده يفصل: ميل فوق ‎-0.14
             (ودون بوابة 0.05 القائمة) وعرض فوق
             0.17×عرض الجسم وفجوة تحت الباقي فوق
             0.02×ارتفاعه وتمركز ≤0.06×عرضه، داخل
             بوابات الضربة الصغيرة نفسها، تلتقط
             محاكاة 20000 لكل حرف (اهتزاز ±3.5%
             وحجم ±6%) الكسرة الضحلة تحت 12 غير
             منقّط من 97352 إلى 101599/240000 بمقياس
             0.30 ومن 159871 إلى 165639 بمقياس 0.40
             ومن 186281 إلى 191843 بمقياس 0.45 ومن
             221434 إلى 225041 بمقياس 0.55، وتحت
             أجسام التوائم السبعة بمقياس 0.45 من
             106452 إلى 108460/140000، وببذور جديدة
             مكسب مماثل (97671 إلى 101832 بمقياس
             0.30 و186216 إلى 191744 بمقياس 0.45).
             حذف النقاط النظيفة صفر زيادة في
             المجموعات الثلاث (480000 مرشحة نقطة
             بكل الحروف المنقّطة في كلٍّ من مجموعتي
             البذور الجديدة: 523→523 و541→541،
             وخطافات الهمزة 62→62 و59→59 من
             240000). رُفض بالشبكة نفسها: عرض فوق
             0.15 (حذف نقطة ب +4)، وفتحة مسطّحة
             منزاحة يمينًا حتى 0.03 (حذف نقطة غ +1
             ببذور جديدة)، ويسارًا فوق 0.08 (حذف
             نقطة ذ +2 فأكثر)، وعرض دون 0.17 بميل
             أشدّ (حذف نقطة خ +20 فأكثر). حدّ صريح:
             كسرة مسطّحة عرضها دون 0.17×عرض الجسم
             أو منزاحة فوق 0.06 أو ميلها دون ‎-0.14
             أو ملتصقة بالباقي بفجوة دون 0.02 تبقى
             على صفة الميل 0.05، ونقطة ب/ي مهتزة
             حتى العرض والتمركز والفجوة والميل
             تمامًا قد تُحذف (صفر زيادة في 60000
             محاكاة لكل حرف منقّط) */
          if (b.width > 0.10 * rb.width && plen > 0.10 * rb.width &&
              b.width > 0.06 * rb.height && plen > 0.06 * rb.height &&
              b.width < 0.22 * markRefH &&
              plen <= 1.35 * b.width &&
              Math.abs((b.minX + b.maxX) - (rb.minX + rb.maxX)) / 2 <=
                (below && !above ? 0.10 : 0.15) * rb.width) {
            const pts = normalizeStroke(s.points || s);
            let lo = pts[0], hi = pts[0];
            for (const p of pts) {
              if (p.x < lo.x) lo = p;
              if (p.x > hi.x) hi = p;
            }
            if (hi && lo && hi.x > lo.x) {
              const slope = (hi.y - lo.y) / (hi.x - lo.x);
              if (below && !above) {
                if (slope > 0.05 && slope < 0.70 &&
                    ((plen > 0.11 * rb.width &&
                      rb.height > 0.80 * rb.width) ||
                     (rb.height > 0.65 * rb.width &&
                      b.minY > rb.maxY - 0.02 * rb.height &&
                      rest.some(o => {
                        const ob = strokeBounds([o]);
                        return ob && ob.width > 1.35 * ob.height &&
                          ob.width > 0.5 * rb.width;
                      }) &&
                      rest.some(o => {
                        const ob = strokeBounds([o]);
                        return ob && ob.width < 0.22 * rb.width &&
                          ob.height < 0.22 * rb.width;
                      }))))
                  return false;
                /* كسرة مسطّحة الميل: ميل فوق ‎-0.14
                   ودون بوابة 0.05 لكن أعرض من نقطة
                   تحت الجسم (‎>0.17×عرضه) وممركزة
                   ≤0.06×عرضه وبفجوة ‎>0.02×ارتفاعه
                   (انظر التعليق أعلاه) */
                if (slope > -0.14 && slope <= 0.05 &&
                    b.width > 0.17 * rb.width &&
                    b.minY - rb.maxY > 0.02 * rb.height &&
                    Math.abs((b.minX + b.maxX) -
                      (rb.minX + rb.maxX)) / 2 <= 0.06 * rb.width)
                  return false;
              } else if (plen > 0.11 * rb.width) {
                if (slope < -0.35) return false;
                /* فتحة مسطّحة الميل: ميل دون 0.06 لكن
                   أعرض من نقطة (‎>0.17×عرض الجسم)
                   ومنزاحة يسارًا قليلًا ‎(-0.06..0)
                   وبفجوة ‎>0.10×ارتفاعه، ونقاط الباقي
                   ليست اثنتين (انظر التعليق أعلاه) */
                if (slope < 0.06 &&
                    b.width > 0.17 * rb.width &&
                    rb.minY - b.maxY > 0.10 * rb.height &&
                    ((b.minX + b.maxX) - (rb.minX + rb.maxX)) / 2 >=
                      -0.06 * rb.width &&
                    (b.minX + b.maxX) <= (rb.minX + rb.maxX) &&
                    rest.filter(o => {
                      const ob = strokeBounds([o]);
                      return ob && ob.width < 0.22 * rb.width &&
                        ob.height < 0.22 * rb.width;
                    }).length !== 2)
                  return false;
                /* صفة فرعية للفتحة الضحلة: ميل أخفّ لكن فوق
                   كل الباقي وممركزة، والحرف يحمل نقطته في
                   الباقي أصلًا (واحدة أو ثلاث فأكثر) أو صحنًا
                   عريضًا بلا نقاط؛ وفوق غير المنقّط بلا صحن
                   أو ذي النقطتين بعرض ضربة أعرض بوضوح من
                   نقطة حرف (0.19/0.16×عرض الباقي) أو بحدّ
                   خطي يعوّض فيه اشتداد الميل النازل ضيق
                   العرض (0.20/0.15×|الميل| فوق 0.22/0.18)،
                   أو فوق جسم بلا توأم منقّط (حلقة مغلقة
                   م/ه/و أو طول فوق 1.6×العرض ك/ل)، أو
                   ممركزة بشدة فوق الجسم (تمركز ≤0.02
                   وعرض >0.15×عرضه بلا شرط فجوة، أو
                   تمركز ≤0.04 وفجوة >0.25×ارتفاعه وعرض
                   >0.15، أو تمركز ≤0.06 وفجوة >0.30
                   وعرض >0.16، أو انزياح أيسر موقّع بين
                   ‎-0.08 وصفر وفجوة >0.15 وعرض >0.16
                   أو فجوة >0.02 وعرض >0.17،
                   أو ميل أشدّ من ‎-0.12 وتمركز ≤0.04
                   وفجوة >0.10 وعرض >0.17) فوق جسم توأم
                   منقّط */
                if (slope < -0.05 &&
                    b.maxY < rb.minY + 0.02 * rb.height &&
                    Math.abs((b.minX + b.maxX) -
                      (rb.minX + rb.maxX)) / 2 <= 0.10 * rb.width) {
                  const restDots = rest.filter(o => {
                    const ob = strokeBounds([o]);
                    return ob && ob.width < 0.22 * rb.width &&
                      ob.height < 0.22 * rb.width;
                  }).length;
                  if (restDots === 1 || restDots >= 3 ||
                      (restDots === 2 &&
                        (b.width > 0.16 * rb.width ||
                         b.width / rb.width + 0.15 * (-slope) > 0.18)) ||
                      (restDots === 0 &&
                        (b.width > 0.19 * rb.width ||
                         b.width / rb.width + 0.2 * (-slope) > 0.22 ||
                         (Math.abs((b.minX + b.maxX) -
                            (rb.minX + rb.maxX)) / 2 <=
                            0.02 * rb.width &&
                          b.width > 0.15 * rb.width) ||
                         (Math.abs((b.minX + b.maxX) -
                            (rb.minX + rb.maxX)) / 2 <=
                            0.04 * rb.width &&
                          rb.minY - b.maxY > 0.25 * rb.height &&
                          b.width > 0.15 * rb.width) ||
                         (Math.abs((b.minX + b.maxX) -
                            (rb.minX + rb.maxX)) / 2 <=
                            0.06 * rb.width &&
                          rb.minY - b.maxY > 0.30 * rb.height &&
                          b.width > 0.16 * rb.width) ||
                         (((b.minX + b.maxX) -
                            (rb.minX + rb.maxX)) / 2 >=
                            -0.08 * rb.width &&
                          (b.minX + b.maxX) <=
                            (rb.minX + rb.maxX) &&
                          ((rb.minY - b.maxY > 0.15 * rb.height &&
                            b.width > 0.16 * rb.width) ||
                           (rb.minY - b.maxY > 0.02 * rb.height &&
                            b.width > 0.17 * rb.width))) ||
                         (slope < -0.12 &&
                          Math.abs((b.minX + b.maxX) -
                            (rb.minX + rb.maxX)) / 2 <=
                            0.04 * rb.width &&
                          rb.minY - b.maxY > 0.10 * rb.height &&
                          b.width > 0.17 * rb.width) ||
                         rb.height > 1.6 * rb.width ||
                         rest.some(o => hasClosedLoopStroke(o, rb)) ||
                         rest.some(o => {
                          const ob = strokeBounds([o]);
                          return ob && ob.width > 1.35 * ob.height &&
                            ob.width > 0.5 * rb.width;
                        }))))
                    return false;
                }
              }
            }
          }
        }
        /* ضربتا التنوين يجب أن تُحذفا معًا، وكلٌّ منهما وحدها دون
           صفة المفردة أعلاه في نحو ربع المحاولات فوق جسم عريض
           فتبقى واحدة كنقطة أو تشوّه الجسم (قياس اهتزاز ±3.5%
           وتباين حجم ±6%، 30×3، بذور 1159: تنوين فوق أول حرف
           40 كلمة نصه 2696/3600 وخامه 2699، أسوأه وقت 49/90
           وباب/نار 50 وسوق/طير 51 وتمر 52، بينما فتحة 3121
           وكسرة 3104 وضمة 3595 وسكون 3600): عرض الضربة الاسمي
           0.182 من مقياس الحرف فوق جسم عرضه ~0.76 منه، فشرطا
           0.21/0.22×عرض الجسم يسقطان معًا لزوج الضربتين في نحو
           43% من المحاولات. الفارق البنيوي الزوج نفسه: ضربتان
           مسطحتان مستقيمتان (مسار كلٍّ ≤1.35×عرضها) متوازيتان
           بميل هندسي نازل من اليسار لليمين كشكل الفتحة (نقطة
           الحرف ميلها صاعد اسميًا؛ بلا شرط الميل سحبت فتحة فوق
           ش/خ/غ نقطةً مهتزة لأقصى عرضها معها في 465–553 من
           40000 محاكاة لكلٍّ وتراجعت كلمتان في القياس، وبشرطه
           16–32 فقط دون أن يتغير مرور الزوج)، متقاربتا العرض
           (الأصغر ≥0.55×الأكبر) والمركز أفقيًا
           (|Δx| ≤0.35×العرض الأصغر) ورأسيًا (|Δy| ≤0.18×ارتفاع
           الجسم) فوق الجسم الباقي بعد استبعاد الأخت أو تحته،
           وكلٌّ منهما أعرض من نقطة حرف نسبة لجسمها بعتبات أرخى
           من المفردة (عرض فوق 0.13×عرض الجسم ومسار فوق
           0.14×عرضه وكلاهما فوق 0.10×ارتفاعه وارتفاع دون
           0.35×ارتفاعه) لأن الزوج نفسه هو الدليل. محاكاة 40000
           محاولة لكل شكل بنفس الاهتزاز: الزوج بصفته 97–98.4%
           فوق أي جسم عريض مقابل 57–92% لصفة المفردة لضربتيه
           معًا، وأزواج نقاط ت/ث/ش/ة/ق/ي صفر من 360000 (مراكزها
           متجاورة أفقيًا متباعدة لا متراكبة)، وفتحة+نقطة ب/ن/ذ
           صفر وفتحة+نقطة غ/خ/ش 16–32 من 40000 بشرط الميل.
           عتبات أرخى (0.50/0.12/0.13/0.09) رُفضت بالقياس:
           رفعت الزوج ~0.7% لكنها ضاعفت سحب نقطة غ مع الفتحة
           قبل شرط الميل (303 مقابل 140)، وأشدّ
           (نسبة عرض 0.65) أسقطت الزوج ~5% فمرفوضة. حارس الألف
           أعلاه يسبقها وجسم مفرد ضيق كالألف مستثنى أصلًا
           (عرض الجسم فوق 0.18×markRefH). حدّ صريح: تنوين مرسوم
           بضربتين متباعدتي المركز أو مختلفتي العرض كثيرًا أو
           منحنيتين بمسار يتجاوز 1.35×العرض يبقى على صفة
           المفردة، وتنوين مرسوم بضربتين صاعدتين من اليسار
           لليمين يبقى على صفة المفردة، ونقطة مرسومة عريضة
           نازلة الميل تحت فتحة قد تُحذف معها، وتنوين منفصل
           العنقود عن حرفه خارج الشريحة.
           تنوين الكسر تحت الجسم (ضربتا كسرة متراكبتان): صفة
           الزوج أعلاه تشترط ميلًا نازلًا كالفتحة فتسقط
           الكسرتين أصلًا (ميلهما الاسمي ‎+0.21 ويهتز حوله
           بعنف لصغر العرض)، فتبقى واحدة أو كلتاهما كنقطة
           تحت الجسم (نظيفًا بمقياس 0.30: حساب قساب وسطح
           تطح ونور يور وسلام تلام وبحر يحر وبيت ييت،
           6/12؛ وقياس اهتزاز ±3.5% وحجم ±6%، 30 كلمة
           ×20×بذرتين: خام 385/1200 بمقياس 0.30 و662
           بمقياس 0.40 و805 بمقياس 0.45 بينما النظيفة
           1200/1200). الفارق البنيوي الزوج المتراكب نفسه
           تحت الجسم: لا حرفَ نقطتاه تحت جسمه متراكبتان
           (نقطتا ي متجاورتان أفقيًا فيسقطهما شرط المركز
           |Δx| ≤0.35×العرض الأصغر، ونقطة ب/ج مفردة)،
           فبنفس حرّاس الزوج (استقامة ونسبة عرض ومركز)
           وبعتبات حجم أرخى قليلًا (0.09/0.10/0.07؛
           عرض الضربة النظيفة بمقياس 0.30 نحو 0.105×عرض
           الجسم فتسقط بعتبات زوج الفتحة) وبميل كلٍّ
           منهما بين ‎-0.25 و0.85 تحت الجسم الباقي، تلتقط
           محاكاة 20000 محاولة لكل حرف (اهتزاز ±3.5%
           وحجم ±6%) ضربتي الكسرتين تحت 12 حرفًا غير
           منقّط من 187917 إلى 233931/480000 ضربة
           بمقياس 0.30 ومن 309644 إلى 364057 بمقياس
           0.40 ومن 362524 إلى 408566 بمقياس 0.45 ومن
           433444 إلى 451235 بمقياس 0.55، وببذور جديدة
           مكسب مماثل (188011 إلى 233995 و309927 إلى
           364594 و362476 إلى 408363 و433696 إلى
           451074). حذف النقاط النظيفة صفر زيادة في
           المجموعتين (420000 مرشحة نقطة بكل الحروف
           المنقّطة: 569 و519 ثابتًا، وخطافات الهمزة
           75 و63 ثابتًا من 60000، وسحب نقطة حرف منقّط
           مع كسرتين أو كسرة واحدة تحته 585/977 و611/961
           ثابتًا من 480000 مرشحة في كلٍّ). رُفض بالشبكة
           نفسها: عرض الكسرة المسطّحة 0.16 (حذف نقطة ب
           +2)، وانزياح الفتحة المسطّحة يسارًا حتى 0.10
           (حذف نقطة ذ +1) ويمينًا حتى 0.03 (حذف نقطة
           غ +1). حدّ صريح: كسرتان ميل إحداهما دون
           ‎-0.25 أو فوق 0.85 أو متباعدتا المركز أو
           مختلفتا العرض كثيرًا تبقيان على صفة المفردة،
           ونقطتا ي مهتزتان حتى التراكب والمركز والحجم
           تمامًا قد تُحذفا (صفر زيادة في 40000 محاكاة
           لكل حرف منقّط)، وكسرتان منفصلتا العنقود عن
           حرفهما خارج الشريحة */
        {
          const plen = pathLength(normalizeStroke(s.points || s));
          const slope = stroke => {
            const pts = normalizeStroke(stroke.points || stroke);
            let lo = pts[0], hi = pts[0];
            for (const p of pts) {
              if (p.x < lo.x) lo = p;
              if (p.x > hi.x) hi = p;
            }
            return hi.x > lo.x ? (hi.y - lo.y) / (hi.x - lo.x) : 0;
          };
          if (plen <= 1.35 * b.width && slope(s) < 0.85)
            for (const o of rest) {
              const ob = strokeBounds([o]);
              if (!ob) continue;
              const body = rest.filter(x => x !== o);
              const bb2 = strokeBounds(body);
              if (!bb2 || bb2.width <= 0.18 * markRefH) continue;
              const oplen = pathLength(normalizeStroke(o.points || o));
              const wmin = Math.min(b.width, ob.width);
              const wmax = Math.max(b.width, ob.width);
              if (oplen > 1.35 * ob.width || slope(o) >= 0.85 ||
                  wmin < 0.55 * wmax)
                continue;
              const dx = Math.abs((b.minX + b.maxX) / 2 -
                (ob.minX + ob.maxX) / 2);
              const dy = Math.abs((b.minY + b.maxY) / 2 -
                (ob.minY + ob.maxY) / 2);
              if (dx > 0.35 * wmin || dy > 0.18 * bb2.height) continue;
              const aboveBody = x => x.maxY < bb2.minY + 0.3 * bb2.height;
              const belowBody = x => x.minY > bb2.maxY - 0.15 * bb2.height;
              /* زوج فتحة (ميل نازل، فوق الجسم أو تحته) أو
                 زوج كسرتين تحت الجسم بميل بين ‎-0.25 و0.85
                 (انظر التعليق أعلاه) */
              const fathaPair = slope(s) < 0 && slope(o) < 0;
              const kasratanPair = slope(s) > -0.25 &&
                slope(o) > -0.25;
              if (!(((aboveBody(b) && aboveBody(ob)) ||
                      (belowBody(b) && belowBody(ob))) &&
                     fathaPair) &&
                  !(belowBody(b) && belowBody(ob) &&
                    kasratanPair)) continue;
              /* عتبات حجم الكسرتين أرخى (0.09/0.10/0.07):
                 عرض الضربة النظيفة بمقياس 0.30 نحو
                 0.105×عرض الجسم فتسقط بعتبات زوج الفتحة،
                 ونقطتا ي يسقطهما شرط المركز لا الحجم
                 (انظر التعليق أعلاه) */
              const pairSize = (x, p, kw, kp, kh) =>
                x.width > kw * bb2.width &&
                p > kp * bb2.width && x.width > kh * bb2.height &&
                p > kh * bb2.height && x.height <= 0.35 * bb2.height;
              if ((fathaPair &&
                   pairSize(b, plen, 0.13, 0.14, 0.10) &&
                   pairSize(ob, oplen, 0.13, 0.14, 0.10)) ||
                  (kasratanPair && belowBody(b) && belowBody(ob) &&
                   pairSize(b, plen, 0.09, 0.10, 0.07) &&
                   pairSize(ob, oplen, 0.09, 0.10, 0.07)))
                return false;
            }
        }
        /* ضمة/سكون صغيرة (مقياس ~0.3 من الحرف) فوق الجسم:
           عرضها الاسمي 0.078/0.048 من المقياس ومسارها
           ~0.16/0.15 منه فتسقط ببوابتي isMarkSize (عرض فوق
           0.08 ومسار فوق 0.22 من ارتفاع الكلمة) قبل فحص
           شكلها، فتبقى كنقطة فوق الجسم (نظيفًا بمقياس
           0.30: ضمة 3/12 وتنوين ضم 1/12 وسكون 3/12،
           وباهتزاز ±3.5% وحجم ±6%، 12 كلمة×20×بذرتين:
           ضمة خام 156+174/480 وتنوين ضم 96+108 وسكون
           215+218، بينما النظيفة المهتزة 360+359/360).
           الفارق البنيوي شكل المسار لا الحجم: الحلقة
           مسارها أطول بكثير من عرضها (ضمة ~2.1× وسكون
           ~3.1× اسميًا) ونقطة الحرف ضربة قصيرة مسارها
           ~عرضها، وخطاف الهمزة يفرّقه isLoopDiacritic
           أصلًا (هامش/دوران/طرفان) وحارس الخطاف الصغير
           أعلاه يسبقها. فعلامة فوق جسم عريض (فوق
           0.18×markRefH، لا ألف) عرضها دون 0.24
           وارتفاعها دون 0.26 من ارتفاع الكلمة ومسارها
           فوق 1.8×عرضها ويصنّفها فحص الحلقة علامة
           تُحذف ولو سقطت ببوابة الحجم. حدّ صريح: نقطة
           مرسومة كحلقة صغيرة طويلة المسار فوق الجسم لا
           تتميز عن سكون/ضمة فتُحذف، وخطاف همزة مرسوم
           بحجم علامة صغيرة يصنّفه فحص الحلقة علامة قد
           يُحذف، وضمة انهار دورانها ومسارها دون 1.8×
           عرضها تبقى على البوابات القديمة */
        if (!markSize && above && !below &&
            rb.width > 0.18 * markRefH &&
            b.width <= 0.24 * markRefH &&
            b.height <= 0.26 * markRefH &&
            pathLength(normalizeStroke(s.points || s)) >
              1.8 * b.width &&
            isLoopDiacritic(s, markRefH))
          return false;
        /* شدة صغيرة (مقياس ~0.3 من الحرف) فوق الجسم: عرضها
           الاسمي 0.102 من المقياس وارتفاعها 0.024 ومسارها
           0.140 منه فتسقط ببوابة مسار isMarkSize (فوق
           0.22×markRefH) ومسارها 1.37×عرضها فوق سقف
           صفات الفتحة (1.35×) فتبقى كنقطة فوق الجسم
           (نظيفًا بمقياس 0.30: 3/12 وبمقياس 0.40: 6/12،
           وباهتزاز ±3.5% وحجم ±6%، 12 كلمة×20×بذرتين:
           خام 179+186/480 بمقياس 0.30؛ بينما الحرّاس
           المنقّطة والهمزات المهتزة 360+360/360). الفارق
           البنيوي حدبتاها: ضربة مسطحة (عرضها فوق
           2.2×ارتفاعها، اسميًا 4.25×) بانعكاسين رأسيين
           فأكثر ومسار فوق 1.25×عرضها، ونقطة الحرف ضربة
           قصيرة من نقطتين بلا انعكاس وخطاف الهمزة أقل
           تسطحًا (نسبته ~1.6) بانعكاسين على الأكثر ومدة
           آ فوق ألف يحميها حارس الألف أعلاه وعرضها
           (~0.39 من المقياس) فوق سقف 0.30×markRefH هنا.
           فعلامة بهذه الصفة فوق جسم عريض تُحذف ولو
           سقطت ببوابة الحجم. حدّ صريح: شدة انهارت
           حدبتها الثانية أو تسطّحت دون 2.2×ارتفاعها
           بالاهتزاز تبقى على البوابات القديمة، وموجة
           مدة مرسومة صغيرة فوق جسم عريض لا ألف قد
           تُحذف كشدة.
           امتداد 2026-12-30: الخسارة الباقية بالاهتزاز
           نفسه (خام 387/480 بمقياس 0.30 و426 بمقياس
           0.40 و448 بمقياس 0.45؛ حرّاس نظيفة مهتزة
           680/680) سببها انهيار حدبة أو تضخّم الارتفاع
           فتسقط نسبة التسطّح أو الانعكاس الثاني.
           فمسار ثانٍ أضيق: تسطّح فوق 1.7×الارتفاع
           وانعكاس واحد فأكثر وعرض فوق 0.10×markRefH
           (عرض الشدة الاسمي 0.102 منه عند مقياس 0.30،
           ونقطة الحرف أضيق غالبًا) ومسار فوق 1.25×
           العرض. قياسه: شدة خام 428/480 بمقياس 0.30
           و449 بمقياس 0.40 و467 بمقياس 0.45 وحرّاس
           680/680 وهمزات/مدة مهتزة 320/320، وثمنه
           نقطة مرسومة قوسًا بعرضها الاسمي 88/400
           مقابل 106 قبلًا (أغلبها تأكله صفات أقدم).
           حدّ صريح: قوس نقطة عريض مسطّح فوق جسم
           عريض قد يُحذف كشدة منهارة الحدبة.
           استرجاع 2026-12-30: قوس النقطة (عرض اسمي
           0.10 من المقياس وارتفاعه 0.35×عرضه، 5 نقاط)
           قمته في وسطه وطرفاه عند قاعه، بينما الشدة
           حدبتاها جانبيتان ووسطها وادٍ أو ذيل مسطّح.
           فلا تُحذف بهذا المسار ضربة متوسط ارتفاع
           ثلثها الأوسط أعلى من جانبيها بأكثر من
           0.5×ارتفاعها وطرفاها دون 0.7 من ارتفاعها
           (قاعيان) وبلا ذيل طرفي مسطّح طويل (ذيل
           الشدة المنهارة النظيفة). قياس اهتزاز ±3.5%
           وحجم ±6%، 4 بذور: قوس نقطة فوق 10 كلمات
           خام 195→216/800، وشدة فوق 12 كلمة
           866→860 و910→908 و924→923 من 960 بمقاييس
           0.30/0.40/0.45، وحرّاس نظيفة مهتزة
           680/680، ونظيفًا قوس النقطة 0→10/10.
           حدّ صريح: شدة منهارة قمّتها وسطية وطرفاها
           قاعيان بلا ذيل مسطّح قد تُحمى فتُقرأ نقطة،
           وقوس نقطة قمته منزاحة أو طرفه مرتفع يبقى
           يُحذف بالمسار نفسه */
        if (!markSize && above && !below &&
            rb.width > 0.18 * markRefH &&
            b.width > 0.06 * markRefH &&
            b.width <= 0.30 * markRefH &&
            b.height <= 0.26 * markRefH &&
            b.width > 1.7 * Math.max(b.height, 1)) {
          const pts = normalizeStroke(s.points || s);
          if (pts.length >= 4 &&
              pathLength(pts) > 1.25 * b.width) {
            let changes = 0, prev = 0;
            for (let i = 1; i < pts.length; i++) {
              const dy = pts[i].y - pts[i - 1].y;
              if (Math.abs(dy) > 0.2 * b.height) {
                const sign = Math.sign(dy);
                if (prev && sign !== prev) changes++;
                prev = sign;
              }
            }
            if ((changes >= 2 &&
                 b.width > 2.2 * Math.max(b.height, 1)) ||
                (changes >= 1 && b.width > 0.10 * markRefH)) {
              const fx = p => (p.x - b.minX) / b.width;
              const fy = p => b.height ? (p.y - b.minY) / b.height : 0;
              const thirds = [0, 1, 2].map(t => {
                const q = pts.filter(p =>
                  Math.min(2, Math.floor(fx(p) * 3)) === t);
                return q.length
                  ? q.reduce((a, p) => a + fy(p), 0) / q.length : null;
              });
              const flatTail = [[pts[0], pts[1]],
                [pts[pts.length - 2], pts[pts.length - 1]]].some(
                ([p, q]) => Math.abs(q.y - p.y) < 0.15 * b.height &&
                  Math.abs(q.x - p.x) > 0.22 * b.width);
              const arcDot = !flatTail &&
                thirds.every(v => v != null) &&
                (thirds[0] + thirds[2]) / 2 - thirds[1] > 0.5 &&
                fy(pts[0]) > 0.7 && fy(pts[pts.length - 1]) > 0.7;
              if (!arcDot) return false;
            }
          }
        }
        if (!markSize) return true;
        /* جسم يحمل همزة (صحن عارٍ ئ أو جسم مقوّس بذيل و/م/ب/ن):
           خطاف الهمزة لا يُحذف، لكن العلامة الحلقية (ضمة/سكون)
           تُحذف بشكل مسارها لا بصندوقها، فبقاؤها فوق و كان يقرأ
           وُتر قتر تحت الاهتزاز؛ الشدة والفتحة أعرض بكثير من
           ارتفاعهما فتُحذفان فوقها أصلًا */
        const bareBowl = rest.length === 1 &&
          rb.width > 0.5 * markRefH && rb.width > 1.35 * rb.height;
        const arcTail = rest.length === 2 &&
          rb.width > 0.5 * markRefH && rb.height > 0.5 * markRefH &&
          rb.height < 0.95 * markRefH &&
          rest.every(o => {
            const ob = strokeBounds([o]);
            return ob && ob.height < 0.65 * markRefH;
          });
        /* جسم و بضربة واحدة (حلقة مغلقة وذيل في ضربة واحدة): خطاف
           ؤ فوقه لا يُحذف كتشكيل، والضمة/السكون الحلقية تُحذف
           بشكل مسارها؛ جسم مفتوح (ع/ح/ص) لا حلقة مغلقة فيه */
        const loopTail = rest.length === 1 &&
          rb.width > 0.5 * markRefH && rb.height > 0.5 * markRefH &&
          rb.height < 0.95 * markRefH &&
          hasClosedLoopStroke(rest[0], rb);
        if (bareBowl || arcTail || loopTail) {
          /* خطاف ئ كان يُحذف رغم الحماية فيُقرأ صحنها وحده ب
             (محيط الدابرة): في قياس اهتزاز ±3.5% وتباين حجم ±6%
             (30×3) كل خسائر كلمات ئ/ؤ الـ14 من 2520 محاولة كانت
             ئ→ب، 9 منها صُنّف الخطاف ضمة/سكون حلقية بشكل مساره
             و5 تسطّح (نسبة عرضه لارتفاعه 2.28..2.80 وبلا صفة
             الخطاف) فلم يدخل فحص الشكل أصلًا وحُذف كفتحة/شدة.
             الفارق البنيوي الحجم: الخطاف جزء من الحرف فمساحة
             صندوقه وسيطها 0.066 من مربع الارتفاع المرجعي
             (p5=0.047 في 2520 خطافًا)، والضمة وسيطها 0.027
             وp99=0.043 والسكون p99=0.037، ومحاكاة 20000 محاولة
             لكل شكل باهتزاز ±3.5% الفتحة/الشدة p99 دون 0.041
             بالمقياس نفسه. فمساحة صندوق تتجاوز 0.055 من مربع
             الارتفاع المرجعي فوق جسم حامل همزة خطاف لا علامة:
             تحمي 11 من الخسائر الـ14 ولا تحمي ضمة ولا سكون
             واحدة من 540 محاولة علامات فوق و/م في القياس، وعتبة
             0.04 تحمي 13 لكنها تحمي 10 علامات خطأً فمرفوضة،
             وطول المسار وحده لا يفصل (السكون حلقة طويلة المسار
             كالخطاف) وعرض الصندوق وحده لا يفصل (عرض الضمة p95
             0.26 من الارتفاع المرجعي كالخطاف). حدّ صريح: خطاف
             مرسوم صغيرًا كعلامة (مساحته دون 0.055، 3 من الخسائر
             الـ14) يبقى يُحذف إن صُنّف حلقيًا أو تسطّح، وضمة
             مرسومة بحجم خطاف كامل فوق و/م/صحن تُحمى فتُقرأ همزة
             خامًا ويعيدها القاموس في كلماته */
          if (b.width * b.height > 0.055 * markRefH * markRefH)
            return true;
          /* خطاف ئ/ؤ أصغر من حارس المساحة كان يُحذف كتشكيل فيُقرأ
             صحنه ب (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور
             1659: 7 أحداث ئ→ب خامًا في 5040 خطافًا، مساحة صندوقها
             0.036..0.051 من مربع الارتفاع المرجعي؛ 4 تسطّحت بنسبة
             عرض/ارتفاع 2.27..3.03 ودوران 15..34° فلا صفة خطاف أو
             فوق حدّ التسطّح، و3 صُنّفت حلقية بدوران 3..84°).
             الفارق البنيوي طرفا الخطاف: بدايته أقصى يساره ونهايته
             أقصى يمينه فتباعدهما يبلغ عرضه على الأقل (1.00..1.05
             في السبعة)، وطول مساره يتجاوز 1.5×عرضه (1.65..2.21)،
             وانعكاسات اتجاهه الرأسي اثنان على الأكثر، ومساحته
             فوق 0.034. محاكاة 20000 محاولة لكل شكل بنفس الاهتزاز:
             بهذه الصفة يُحمى الخطاف في 18978، ولا تُحمى ضمة ولا
             سكون ولا فتحة واحدة، وتُحمى شدة في 46 (0.23%) فقدت
             حدبتها الثانية؛ خفض المساحة إلى 0.032 يحمي 3 ضمات
             ورفعها إلى 0.036 يفقد حالة 0.0359 فمرفوضان، وحذف شرط
             المساحة يحمي 748 ضمة فمرفوض، وطول مسار فوق 1.4 يحمي
             121 شدة فمرفوض. حدّ صريح: خطاف مساحته دون 0.034 أو
             طرفاه لا يمتدان بعرضه أو انعكاساته فوق 2 يبقى على فحص
             الشكل والحذف، وشدة فوق جسم حامل همزة فقدت حدبتها
             الثانية ومساحتها فوق 0.034 قد تُحمى فتُقرأ همزة خامًا،
             وخطاف منفصل العنقود عن جسمه لا تمسّه القاعدة */
          if (b.width * b.height > 0.034 * markRefH * markRefH) {
            const pts = normalizeStroke(s.points || s);
            if (pts.length >= 3 && b.width > 0) {
              let turning = 0, changes = 0, prev = 0;
              for (let i = 1; i < pts.length; i++) {
                const dy = pts[i].y - pts[i - 1].y;
                if (Math.abs(dy) > 0.2 * b.height) {
                  const sign = Math.sign(dy);
                  if (prev && sign !== prev) changes++;
                  prev = sign;
                }
              }
              for (let i = 1; i < pts.length - 1; i++) {
                const v1x = pts[i].x - pts[i - 1].x,
                  v1y = pts[i].y - pts[i - 1].y;
                const v2x = pts[i + 1].x - pts[i].x,
                  v2y = pts[i + 1].y - pts[i].y;
                if (Math.hypot(v1x, v1y) > 0 && Math.hypot(v2x, v2y) > 0)
                  turning += Math.atan2(v1x * v2y - v1y * v2x,
                    v1x * v2x + v1y * v2y);
              }
              const endSep = Math.hypot(pts[0].x - pts[pts.length - 1].x,
                pts[0].y - pts[pts.length - 1].y);
              if (endSep > 0.96 * b.width &&
                  pathLength(pts) > 1.5 * b.width && changes <= 2 &&
                  turning > -20 * Math.PI / 180 &&
                  turning < 88 * Math.PI / 180)
                return true;
            }
          }
          /* علامة قليلة التسطّح (نسبة عرضها لارتفاعها صغيرة: خطاف
             همزة ولو صغيرًا، أو ضمة/سكون) تُحذف بشكل مسارها؛
             المسطّحة بلا صفة خطاف فتحة/شدة تُحذف */
          if (b.width < 2.2 * Math.max(b.height, 1) ||
              (b.width < 2.8 * Math.max(b.height, 1) &&
               isHookLikeStroke(s)))
            return !isLoopDiacritic(s, markRefH);
          return false;
        }
        return false;
      });
      return kept.length === g.strokes.length ? [g]
        : [{ strokes: kept, bounds: strokeBounds(kept) }];
    });
  }
  /* ء المنفردة تُرسم فعليًا صغيرة (~45% من الحرف)؛ عتبة الحجم المطلقة
     (18) كانت تقرأها ؟ عند حجم كتابة صغير فتضيع الكلمة، فالعتبة هنا
     نسبية لارتفاع الكلمة لا مطلقة — داخل مسار الكلمة العربية فقط،
     ومسار الرياضيات بعتبته كما هو. الكتابة المتصلة خارج الشريحة */
  const wordH = glyphs.reduce((a, g) => Math.max(a, g.bounds.height), 0);
  const minSize = options.minSize != null ? options.minSize
    : Math.min(18, Math.max(4, 0.16 * wordH));
  const letters = glyphs.map(g =>
    matchGlyphTemplates(g.strokes, normalizedArabicTemplates(),
      { minSize, chamfer: true }));
  /* ء داخل كلمة تُرسم أصغر بكثير من حروفها (~ربع ارتفاعها) بينما
     ع/ح/م حروف كاملة الارتفاع؛ فعنقود قصير جدًا بجانب حروف كاملة
     قُرئ ع/ح/م والء بديل قريب منه يُقرأ ء (ملء→ملع، شيء→شيح).
     حدّ صريح: داخل كلمة متعددة العناقيد فقط، فء المنفردة وحدها
     وحروف صغيرة منفردة لا يمسّها، وحرف كامل الارتفاع لا يُقلب */
  if (glyphs.length > 1 && wordH > 0)
    glyphs.forEach((g, i) => {
      const l = letters[i];
      if (!l || !"عحم".includes(l.char) ||
          g.bounds.height >= 0.5 * wordH) return;
      const alt = (l.alternatives || []).find(a => a.char === "ء");
      if (alt && alt.distance <= l.distance + 0.025) {
        l.alternatives = [{ char: l.char, distance: l.distance,
          confidence: l.confidence },
          ...l.alternatives.filter(a => a !== alt)];
        l.char = "ء"; l.distance = alt.distance;
        l.confidence = alt.confidence;
      }
    });
  /* و بحلقة عريضة تُقرأ ج/غ (وتر→جتر، يوم→يغم) لأن مجموع نقاط
     الحلقة والذيل يشبه جسم ج/ع بهامش ضئيل؛ الفارق البنيوي أن رأس
     و حلقة مغلقة منفصلة عن ذيلها، وجسم ج/ح/خ/ع/غ ضربة واحدة
     مفتوحة الطرفين لا حلقة فيها. فعنقود قُرئ من عائلة الجسم
     المفتوح وفيه حلقة مغلقة جزئية (لا بعرض الحرف كله كه/ة) وبديله
     و قريب يُقرأ و. حدّ صريح: و بضربة واحدة (حلقة وذيل متصلان
     بلا انفصال) لا تحقق الشرط فتبقى على مطابقة القالب، وج/ع
     مرسومة برأس حلقي مغلق قد تُقلب و، وؤ مقروءة غ قد تفقد
     همزتها خامًا ويعيدها القاموس بالتطابق المطبّع (ؤ→و) */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    if (!l || !"جحخعغ".includes(l.char) || g.strokes.length < 2) return;
    const alt = (l.alternatives || []).find(a => a.char === "و");
    if (!alt || alt.distance > l.distance + 0.02) return;
    const gb = g.bounds;
    const hasLoop = g.strokes.some(s => {
      const pts = normalizeStroke(s.points || s);
      const b = strokeBounds([s]);
      if (!b || pts.length < 4) return false;
      const gap = Math.hypot(pts[0].x - pts[pts.length - 1].x,
        pts[0].y - pts[pts.length - 1].y);
      return b.width > 0.3 * gb.width && b.width < 0.82 * gb.width &&
        b.height > 0.18 * gb.height && b.height < 0.6 * gb.height &&
        gap < 0.17 * gb.height &&
        pathLength(pts) > 1.35 * (b.width + b.height);
    });
    if (!hasLoop) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = "و"; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* و بضربتين (حلقة مغلقة منفصلة وذيل تحتها) تُقرأ ؤ خامًا في نحو
     نصف محاولات الاهتزاز لأن مجموع نقاطها يقارب قالب ؤ بجسم ضربة
     واحدة وخطاف (هامش و−ؤ بين −0.02 و+0.021)، بينما ؤ الحقيقية
     هامشها أكبر من 0.04 دائمًا وخطافها ضربة مفتوحة فوق جسمها لا
     حلقة مغلقة. فعنقود ضربتين قُرئ ؤ وبديله و قريب وفيه حلقة
     مغلقة علوية وذيل يمتد تحتها يُقرأ و. حدّ صريح: ؤ بخطاف مرسوم
     كحلقة مغلقة فوق جسمها قد تُقلب و، وؤ ثلاثية الضربات لا تمسّها
     القاعدة أصلًا */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    if (!l || l.char !== "ؤ" || g.strokes.length !== 2) return;
    const alt = (l.alternatives || []).find(a => a.char === "و");
    if (!alt || alt.distance > l.distance + 0.025) return;
    const gb = g.bounds;
    const loop = g.strokes.find(s => {
      const pts = normalizeStroke(s.points || s);
      const b = strokeBounds([s]);
      if (!b || pts.length < 4) return false;
      const gap = Math.hypot(pts[0].x - pts[pts.length - 1].x,
        pts[0].y - pts[pts.length - 1].y);
      return b.width > 0.3 * gb.width && b.width < 0.82 * gb.width &&
        b.height > 0.18 * gb.height && b.height < 0.6 * gb.height &&
        b.minY < gb.minY + 0.2 * gb.height &&
        gap < 0.17 * gb.height &&
        pathLength(pts) > 1.35 * (b.width + b.height);
    });
    if (!loop) return;
    const tail = g.strokes.find(s => s !== loop);
    const tb = tail && strokeBounds([tail]);
    if (!tb || tb.maxY < gb.minY + 0.75 * gb.height) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = "و"; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* ع/ح جسم مفتوح يُقرأ و لأن مجموع نقاطه يقارب قالب و بضربة واحدة
     بهامش ضئيل (قياس اهتزاز ±3.5% وتباين حجم ±6%، 30×3: تسارع
     89/90 خامها تسارو و@0.0448 وبديلها ع@0.0458، وعامل 89/90
     خامها وامل و@0.0478 وبديلها ح@0.0480 ثم ع@0.0488؛ ولا
     ينقذهما القاموس لأن شك البديل عبر عائلتين محظور، وإضافة
     وع/وح لعائلاته تنقذ تسارع وحدها لأن عوامل يحجب عامل بمسافة
     حرف واحد أيضًا وتبقي الخام خطأ). الفارق البنيوي أن رأس و
     حلقة مغلقة، منفصلة عن ذيلها أو في ضربتها الواحدة، وجسم ع/ح
     مفتوح لا حلقة فيه: قياس حروف معزولة 100×3 لكل قالب، الحلقة
     موجودة في قوالب و الأربعة وؤ الأربعة 300/300 لكلٍّ وغائبة في
     ع وح وخ وغ 0/300، وفجوة حلقة ع أدناها 0.387 وح 0.223 من عرض
     الجسم مقابل حدّ hasClosedLoopStroke 0.16. قلب بالهامش وحده
     (بديل ع/ح ضمن 0.005) يسرق و عريضة الحلقة 7/300 فمرفوض.
     فعنقود قُرئ و وبديله ع/ح ضمن 0.02 ولا حلقة مغلقة في أي ضربة
     منه يُقرأ البديل، وقاعدة جسم ح/ع أدناه تصحح بينهما بعدها.
     حدّ صريح: و مرسومة بحلقة مفتوحة فجوتها فوق 0.16 من عرضها
     وبديل ع/ح قريب قد تُقلب ع/ح، وع/ح مرسومة برأس حلقي مغلق
     تمامًا تبقى و كما كانت */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    if (!l || l.char !== "و") return;
    const alt = (l.alternatives || []).find(a => "عح".includes(a.char));
    if (!alt || alt.distance > l.distance + 0.02) return;
    if (g.strokes.some(s => hasClosedLoopStroke(s, g.bounds))) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = alt.char; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* ح/ع وخ/غ: جسما الحرفين متطابقان تقريبًا في مطابقة chamfer
     (هامش الفشل 0.001..0.008) فتُقرأ طرح طرع وحبر عبر وعبر حبر
     تحت اهتزاز ±3.5% (قياس 30×3: طرح 85/90 وحبر 86/90 وعوامل
     87/90)؛ الفارق البنيوي أن قوس ح العلوي يمتد يمينًا أبعد من
     عنقها حيث يعود المسار للصحن، بينما رأس ع أضيق من صحنها
     فأقصى يمينها عند العنق/الصحن. قياسًا على جسم الضربة الأطول
     وحده (النقطة لا تدخل). كان الفرق أقصى يمين القوس (فوق 0.4
     من ارتفاع الجسم) ناقص أقصى يمين العنق (0.35..0.6) بعتبتين
     ومنطقة رمادية 0.02..0.05، لكنه يعتمد على نقطة مهتزة واحدة:
     في قياس اهتزاز ±3.5% وتباين حجم ±6% (30×3) كانت 12 من 20
     خسارة حقيقية خلط ح/ع وقيم الفرق في الفشل 0.035..0.056
     للعائلتين معًا داخل المنطقة الرمادية أو بعدها خطأً (عين
     0.056 وطعام 0.053 قُلبتا ح). متوسط أعلى 5 عينات يمينًا في
     كل نطاق يخفف اهتزاز النقطة الواحدة: توزيعه في 72000
     محاولة ح/خ وسيطه +0.093 وع/غ وسيطه -0.108، وبعتبة واحدة
     0.005 خطأ التصنيف الصرف 16/72000، ومحاكاة حروف معزولة
     4800 القاعدة القديمة 3 أخطاء والجديدة 1، وقيم حالات
     الفشل ح 0.004..0.009 وع -0.011..0.004 فتصلح العتبة 10 من
     11. عتبة واحدة على الفرق القديم أسوأ (59 خطأ في 4800 عند
     0.025) ونسبة العرض/الارتفاع أسوأ (93) فمرفوضتان، ولا قلب
     إلا وبديل الزوج قريب (0.02) كما كان. حدّ صريح: جسم ح
     انهار قوسه حتى صار متوسطه دون 0.005 (حديقة 0.0044 في
     القياس) يبقى ع، وع مرسومة برأس عريض كقوس ح قد تُقلب ح إن
     كان بديلها قريبًا، وجسم بلا قوس علوي واضح يبقى على chamfer.
     لكن القلب نفسه يسرق فائز chamfer واثقًا حين تقع الميزة في
     ذيلها الحدّي قرب العتبة (قياس اهتزاز ±3.5% وتباين حجم ±6%،
     30×3، بذور 0059: عطر/عابر/عمر تُقرأ حطر/حابر/حمر وغائر
     خائر وخردة غردة كلٌّ 1/90 نصًا وخامًا، 5 من 8 خسائر
     القياس؛ الفائز الصحيح مسافته 0.026..0.032 وبديله أبعد
     بـ0.009..0.018 والميزة 0.002..0.008). محاكاة حروف معزولة
     400×3 لكلٍّ من ح/ع/خ/غ: إنقاذات القلب 29 كلها بميزة بعيدة
     عن العتبة (ح/خ أدناها 0.018 وع/غ أقصاها ‎-0.026) وهامشها
     ≤0.0087 وصفر سرقة معزولة، فمنطقة ميتة ±0.0032 حول العتبة
     0.005 لا قلب فيها إلا بهامش chamfer ضيق (≤0.008) ويبقى
     الفائز الواثق: تمنع السرقات الخمس (ميزتها 0.002..0.008
     وهامشها ≥0.0088) ولا تمس إنقاذًا مقاسًا (مساحة ميزتها
     0.0085 بهامش 0.0069 ومنحدر 0.0092 بهامش 0.0094 تبقيان
     تُقلبان ح). حدّ صريح: جسم ح/خ انهار قوسه حتى
     وقعت ميزته في المنطقة الميتة وفائز chamfer ع/غ يبقى ع/غ،
     وجسم ع/غ برأس عريض ميزته فوق المنطقة ما زال يُقلب ح/خ إن
     قرب بديله.
     لكن المنطقة الميتة الثابتة تسرق فائزًا صحيحًا من الجهتين:
     غبار تُقرأ خبار (فائز غ@0.0334 وبديل خ هامشه 0.0027
     والميزة 0.0053 داخل المنطقة الميتة لكن القلب مسموح لأن
     الهامش ≤0.008) وضغط تُقرأ ضخط (فائز غ@0.0324 وبديل خ
     هامشه 0.0191 والميزة 0.0086 خارج المنطقة بشعرة) — قياس
     اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0259، 2 من 5
     خسائر نص القياس. محاكاة حروف معزولة 6000 لكلٍّ من
     ح/ع/خ/غ بنفس الاهتزاز: القاعدة القديمة خطآن وإنقاذاتها
     140 أقصى هامشها 0.0108؛ فالمنطقة الميتة تتسع مع ثقة
     chamfer (0.0032 + max(0, الهامش-0.008)×0.5) وتسري ولو
     صغر الهامش ما دام الفائز واثقًا بذاته (مسافته دون 0.04؛
     إنقاذ إحصائيات القديم ميزته 0.0055 وهامشه 0.0043 لكن
     فائزه الخاطئ ع@0.046 فلا تحجبه المنطقة، مقابل فائز غبار
     الصحيح غ@0.0334): صفر أخطاء في 24000 وتنقذ الحالتين، بينما
     خفض بوابة البديل إلى 0.01 يبقي خطأين وتوسيع المنطقة
     الثابت إلى ±0.012 يسرق إنقاذ ح. حدّ صريح: جسم ح/خ
     انهار قوسه حتى وقعت ميزته في المنطقة المتسعة وفائز
     chamfer ع/غ بهامش واسع يبقى ع/غ، وجسم ع/غ برأس عريض
     ميزته فوق المنطقة ما زال يُقلب ح/خ إن قرب بديله.
     لكن ح منهارة القوس داخل المنطقة الميتة نفسها تخسر بهامش
     ضئيل: مساحة المربع تُقرأ مساعة المربع نصًا وخامًا ومحيط
     الدائرة خامها معيط (قياس اهتزاز ±3.5% وتباين حجم ±6%،
     30×3، بذور 0559؛ الميزة 0.0046/0.0051 وهامش البديل
     0.0019/0.0016، خسارتا ح→ع الوحيدتان في القياس). الفارق
     البنيوي الثاني نسبة عرض الجسم لارتفاعه: محاكاة حروف
     معزولة 6000 لكلٍّ من ح/ع/خ/غ بنفس الاهتزاز، وسيط ح/خ
     0.972/0.973 وp1 لهما 0.860/0.861 ووسيط ع/غ
     0.773/0.774، وحالتا الفشل نسبتها 0.906/0.873 وخطأ
     المعزولة الوحيد خ→غ نسبتها 0.902 وميزتها 0.0057
     وهامشها 0.0049. فداخل المنطقة الميتة وبهامش بديل ضمن
     0.01 تحسم النسبة وحدها: ≥0.86 لجهة ح/خ و≤0.80 لجهة
     ع/غ وبينهما لا قلب (المعزولة: إصلاح 1 وسرقة 0 في
     24000، واجتماع المنطقة والهامش الضيق هو الحماية لأن
     نسبة ع/غ وحدها تتجاوز 0.86 في نحو 5% منها). حدّ صريح:
     ح/خ مرسومة ضيقة (نسبة دون 0.86) أو ع/غ عريضة (فوق
     0.80) وميزتها في المنطقة الميتة تبقى على chamfer،
     وهامش أوسع من 0.01 لا تمسّه النسبة */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    const pair = { "ح": "ع", "ع": "ح", "خ": "غ", "غ": "خ" }[l && l.char];
    if (!pair) return;
    const alt = (l.alternatives || []).find(a => a.char === pair);
    if (!alt || alt.distance > l.distance + 0.02) return;
    const main = g.strokes.reduce((a, s) =>
      normalizeStroke(s.points || s).length >
        normalizeStroke(a.points || a).length ? s : a, g.strokes[0]);
    const pts = normalizeStroke(main.points || main);
    const mb = strokeBounds([main]);
    if (pts.length < 4 || !mb || !(mb.width > 0) || !(mb.height > 0)) return;
    const upper = [], neck = [];
    const sample = (x, y) => {
      const rx = (x - mb.minX) / mb.width, ry = (y - mb.minY) / mb.height;
      if (ry < 0.4) upper.push(rx);
      if (ry >= 0.35 && ry < 0.6) neck.push(rx);
    };
    for (let k = 0; k < pts.length - 1; k++)
      for (let t = 0; t < 20; t++)
        sample(pts[k].x + (pts[k + 1].x - pts[k].x) * t / 20,
          pts[k].y + (pts[k + 1].y - pts[k].y) * t / 20);
    sample(pts[pts.length - 1].x, pts[pts.length - 1].y);
    if (!upper.length || !neck.length) return;
    const topMean = arr => {
      const top = arr.sort((a, c) => c - a).slice(0, 5);
      return top.reduce((a, v) => a + v, 0) / top.length;
    };
    const bodyDiff = topMean(upper) - topMean(neck);
    const flip = () => {
      l.alternatives = [{ char: l.char, distance: l.distance,
        confidence: l.confidence },
        ...l.alternatives.filter(a => a !== alt)];
      l.char = pair; l.distance = alt.distance;
      l.confidence = alt.confidence;
    };
    if (Math.abs(bodyDiff - 0.005) <=
        0.0032 + Math.max(0, alt.distance - l.distance - 0.008) * 0.5 &&
        (alt.distance > l.distance + 0.008 || l.distance < 0.04)) {
      /* داخل المنطقة الميتة: نسبة عرض الجسم تحسم التعادل الضيق */
      if (alt.distance > l.distance + 0.01) return;
      const aspect = mb.width / mb.height;
      const want = aspect >= 0.86
        ? ("حخ".includes(l.char) ? l.char : pair)
        : aspect <= 0.80
          ? ("عغ".includes(l.char) ? l.char : pair) : null;
      if (!want || want === l.char) return;
      flip();
      return;
    }
    const haaBody = bodyDiff > 0.005;
    if (haaBody === "حخ".includes(l.char)) return;
    flip();
  });
  /* جسم ص/ض (حلقة علوية وصحن عريض) يلتبس بجسم ع/غ (قوس مفتوح
     وصحن) في chamfer بهامش ضئيل: ضيف→غيف وضحية→غحية وغابة→ضابة
     كلٌّ 1/90 نصًا وخامًا (قياس اهتزاز ±3.5% وتباين حجم ±6%،
     30×3، بذور 0459؛ هوامش البديل 0.0005/0.0009/0.0018، وهي
     3 من 4 خسائر نص القياس). الفارق البنيوي نسبة عرض الجسم
     لارتفاعه: محاكاة حروف معزولة 21000 لكلٍّ من ض/غ/ص/ع بنفس
     الاهتزاز، وسيط ض/ص 1.151/1.152 وغ/ع 0.775/0.774، وعتبة
     0.94 بلا خطأ في 84000، وحالات الفشل نسبتها 1.003/1.063
     لض و0.818 لغ. فعنقود قُرئ ض/غ أو ص/ع وبديله الآخر ضمن
     0.01 تُحسم قراءته بنسبة جسمه الأطول مسارًا (النقطة لا
     تدخل): ≥0.97 لجهة ص/ض و≤0.90 لجهة ع/غ، وبينهما منطقة
     ميتة لا قلب فيها. حدّ صريح: ص/ض مرسومة ضيقة (نسبة دون
     0.97) أو ع/غ مرسومة عريضة (فوق 0.90) وبديلها قريب تبقى
     على chamfer، وجسم اندمجت نقطته بضربته فصارت هي الأطول
     مسارًا لا تمسّه القاعدة إلا بنسبة جسمه المدمج */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    const pair = { "ض": "غ", "غ": "ض", "ص": "ع", "ع": "ص" }[l && l.char];
    if (!pair) return;
    const alt = (l.alternatives || []).find(a => a.char === pair);
    if (!alt || alt.distance > l.distance + 0.01) return;
    const main = g.strokes.reduce((a, s) =>
      pathLength(normalizeStroke(s.points || s)) >
        pathLength(normalizeStroke(a.points || a)) ? s : a, g.strokes[0]);
    const mb = strokeBounds([main]);
    if (!mb || !(mb.height > 0)) return;
    const aspect = mb.width / mb.height;
    const want = aspect >= 0.97 ? ("ضغ".includes(l.char) ? "ض" : "ص")
      : aspect <= 0.90 ? ("ضغ".includes(l.char) ? "غ" : "ع") : null;
    if (!want || want === l.char) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = pair; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* خطاف أ وموجة آ فوق الألف يلتبسان في chamfer بهامش ضئيل تحت
     اهتزاز ±3.5% وتباين حجم ±6% (قياس 30×3: أمتار 89/90 خامها
     آمتار آ@0.031 وبديلها أ@0.0346، وأسئلة/أخماس/رأس خامها آ
     بهامش 0.0001..0.0022 يعيدها القاموس نصًا، وآحاد/آخر خامها أ
     بهامش 0.0022/0.0018؛ والقاموس لا ينقذ أمتار لأنها خارجه
     وتطبيع أ/آ واحد أصلًا). الفارق البنيوي طرفا ضربة العلامة:
     خطاف أ طرفاه سفليان وموجة آ تنتهي أعلى بكثير من بدايتها.
     قياس حروف معزولة 200×3 لكل قالب من قوالب أ/آ الأربعة:
     (y البداية − y النهاية)/ارتفاع العلامة وسيطه أ −0.325
     (أقصاه 0.134) وآ +0.806 (p5=0.259)، وخلط أ↔آ الفعلي 15.
     قلب بالميزة وحدها أخطاؤه 23/2400، وعدد انعكاسات الاتجاه
     الرأسي أخطاؤه 149/2400 فمرفوض، وبهامش بديل واسع 0.02 تسرق
     الميزة 19 قراءة صحيحة فمرفوض أيضًا. وعتبة صعود 0.1 بهامش
     0.008 سرقت في قياس الكلمات أخت/مسألة (خطاف صعوده 0.133/
     0.121 وهامشه 0.0048/0.0074 وقراءته أ صحيحة أصلًا) فمرفوضة.
     فعنقود ضربتين قُرئ أ/آ وبديله الآخر ضمن 0.005 تُحسم قراءته
     بصعود طرف العلامة فوق 0.2 من ارتفاعها — بين أقصى صعود خطاف
     مقاس 0.134 وp5 موجة آ 0.259 (محاكاة المعزولة: 12 قلبًا كلها
     صحيحة وصفر سرقة، وحالات الكلمات الست هامشها ≤0.0036 وصعود
     خطافها سالب وموجتها ≥0.76). حدّ صريح: علامة مرسومة بترتيب
     عكسي تنقلب إشارة صعودها، وخطاف أ منتهٍ أعلى من بدايته بأكثر
     من 0.2 من ارتفاعه وبديل آ قريب قد يُقرأ آ، وموجة آ منهارة
     الطرف تبقى أ كما كانت */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    const pair = { "أ": "آ", "آ": "أ" }[l && l.char];
    if (!pair || g.strokes.length !== 2) return;
    const alt = (l.alternatives || []).find(a => a.char === pair);
    if (!alt || alt.distance > l.distance + 0.005) return;
    const gb = g.bounds;
    const mark = g.strokes.reduce((a, s) => {
      const b = strokeBounds([s]), ab = strokeBounds([a]);
      return b && ab && b.height < ab.height ? s : a;
    }, g.strokes[0]);
    const mb = strokeBounds([mark]);
    if (!mb || !(mb.height > 0) || mb.height >= 0.45 * gb.height ||
        mb.maxY >= gb.minY + 0.45 * gb.height) return;
    const pts = normalizeStroke(mark.points || mark);
    if (pts.length < 2) return;
    const want = (pts[0].y - pts[pts.length - 1].y) / mb.height > 0.2
      ? "آ" : "أ";
    if (want === l.char) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = pair; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* ف تُقرأ ق/ؤ لأن مجموع نقاط حلقتها وصحنها الضحل يقارب ق
     بصحنها العميق ونقطتيها (عقوبة اختلاف عدد الضربات 0.03 لا
     تكفي) وؤ بخطافها، بهامش بديل ف ضئيل (قياس اهتزاز ±3.5%
     وتباين حجم ±6%، 30×3، بذور 1759: عرف→عرؤ بهامش 0.0013
     وانصراف→انصراق 0.0030 ومفرد→مقرد 0.0009 وضيف→ضيق
     0.0037، 4 خسائر نص من 12690 محاولة ف؛ وقبلها مصفوفة/
     ارتفاع→ق وفندق/لفظة→ؤ). الفارق البنيوي عدد الضربات
     الصغيرة في العنقود: ف نقطة واحدة قصيرة المسار، وق نقطتان،
     وخطاف ؤ مساره طويل. محاكاة حروف معزولة بنفس الاهتزاز: ف
     3000/3000 بضربة صغيرة واحدة بالضبط (مسارها دون 0.25 من
     ارتفاع العنقود)، وق 3000/3000 بضربتين صغيرتين وبديل ف لا
     يقترب من 0.02 أصلًا، وؤ 3000/3000 بلا ضربة صغيرة وإن
     اقترب بديل ف حتى 0.005 في 6 منها، وو/م 2000/2000 بلا
     صغيرة، وة/ث/ش 1500/1500 بضربتين/ثلاث صغيرة. فعنقود قُرئ
     ق/ؤ وبديله ف ضمن 0.01 وفيه ضربة صغيرة واحدة بالضبط يُقرأ
     ف. حدّ صريح: ق مرسومة بنقطتيها مدمجتين في ضربة قصيرة
     واحدة وبديل ف قريب قد تُقلب ف، وؤ بخطاف منكمش مساره دون
     ربع ارتفاع العنقود كذلك، وف دخل عنقودها نقطة جار أو
     اندمجت نقطتها بضربة أخرى تبقى ق/ؤ كما كانت */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    if (!l || !"قؤ".includes(l.char)) return;
    const alt = (l.alternatives || []).find(a => a.char === "ف");
    if (!alt || alt.distance > l.distance + 0.01) return;
    if (!(g.bounds.height > 0)) return;
    const small = g.strokes.filter(s =>
      pathLength(normalizeStroke(s.points || s)) <
        0.25 * g.bounds.height).length;
    if (small !== 1) return;
    l.alternatives = [{ char: l.char, distance: l.distance,
      confidence: l.confidence },
      ...l.alternatives.filter(a => a !== alt)];
    l.char = "ف"; l.distance = alt.distance;
    l.confidence = alt.confidence;
  });
  /* توقيع نقاط الصحن لكل عنقود: عدد الضربات الصغيرة (مسارها دون
     0.25 من ارتفاع العنقود، كقاعدة ف أعلاه) فوق مركز جسمه الأطول
     وتحته. ب/ت/ث/ي جسم واحد وتوقيعاتها [0,1]/[2,0]/[3,0]/[0,2]
     (محاكاة حروف معزولة 1000 لكل قالب باهتزاز ±3.5% وتباين حجم
     ±6%: التوقيع صحيح 4000/4000)؛ بوابة التصحيح القاموسي أدناه
     تستعمله فلا يُعدّ بديل صحن لا يطابق توقيع العنقود شكًا */
  glyphs.forEach((g, i) => {
    const l = letters[i];
    if (!l || !(g.bounds.height > 0)) return;
    const main = g.strokes.reduce((a, s) =>
      pathLength(normalizeStroke(s.points || s)) >
        pathLength(normalizeStroke(a.points || a)) ? s : a, g.strokes[0]);
    const mb = strokeBounds([main]);
    if (!mb) return;
    const mcy = (mb.minY + mb.maxY) / 2;
    let above = 0, below = 0;
    for (const s of g.strokes) {
      if (s === main) continue;
      if (pathLength(normalizeStroke(s.points || s)) >=
          0.25 * g.bounds.height) continue;
      const b = strokeBounds([s]);
      if (!b) continue;
      if ((b.minY + b.maxY) / 2 < mcy) above++; else below++;
    }
    l.dotSig = [above, below];
  });
  /* عبارة كلمتين فأكثر بفاصل: فاصل الكلمات قفزة في مسافة مراكز
     الحروف المتجاورة عن وسيط تباعد الحروف نفسه (لا عتبة مطلقة)،
     فكلمة واحدة متباعدة الحروف بانتظام لا تُفصَل، وكل كلمة تُصحَّح
     قاموسيًا وحدها (طول ضلع لا طولضلع). حدّ صريح: كل كلمة حرفان
     فأكثر وفاصل أوسع بوضوح من تباعد الحروف؛ كلمة بحرف واحد أو
     فاصل ضيق كتباعد الحروف يبقى ملتصقًا كما كان.
     مسافة المراكز الخام مضللة بين حروف مراكزها منزاحة أصلًا:
     خطاف ل يزيح مركزها يمينًا (0.61 من قالبها) وذيل و يسارًا
     (0.49) فمسافة ل→و منتفخة بنحو 0.12 من مقياس الحرف رغم
     انتظام الخطوة، وكانت حلول/جدول تنقسمان حل ول/جد ول في
     34/90 و14/90 من محاولات الاهتزاز بتباعد ضيق. فتُطرح إزاحة
     مركزي الحرفين المتوقعة من أول قالب لكل منهما (بمقياس مقدَّر
     من ارتفاع الكلمة) قبل مقارنة الوسيط: قياسًا، نسبة المسافة
     المُطبَّعة لوسيطها داخل كلمات القاموس أقصاها 1.16، وفاصل
     حقيقي بفجوة 0.45 من المقياس أدناه 1.28.
     لكن التصحيح الكامل يفترض كاتبًا يضع الحروف بأصل قالب غير
     مرئي؛ كاتب يضع الحرف بصندوقه المرئي في خانته مراكزه منتظمة
     أصلًا، فيخترع التصحيح تأرجحًا ±0.15 من المقياس (ر→ك +0.15،
     ل→ض −0.12) ينقسم به مركز/انعكاس/دالة كذبًا ويضيع فاصل طول
     ضلع بفجوة 0.45 (18/90) وحاصل الضرب بفجوة 0.35 (27/90) في
     قياس اهتزاز ±3.5% وتباين حجم ±6% (30×3). فنصف التصحيح:
     محاكاة تباعد مراكز على القاموس والعبارات بالنموذجين، الكامل
     كلمات 17356/17370 وعبارات 1935/2160 بصندوق الحرف وكامل
     بأصل القالب، والنصف كلمات كاملة في النموذجين وعبارات 2109
     و2159 على الترتيب. حدّ صريح: فاصل أضيق من 0.35 من المقياس
     أو وضع بالحواف فقط قد يضيع فاصل كلماته */
  if (!arabicCenterCache) {
    arabicCenterCache = {};
    for (const [char, tpl] of ARABIC_LETTER_TEMPLATES) {
      if (char in arabicCenterCache) continue;
      const xs = tpl.flat().map(p => p[0]);
      arabicCenterCache[char] = (Math.min(...xs) + Math.max(...xs)) / 2;
    }
  }
  const centers = glyphs.map(g => (g.bounds.minX + g.bounds.maxX) / 2);
  const spacings = centers.slice(1).map((c, i) => centers[i] - c -
    0.5 * ((arabicCenterCache[letters[i].char] ?? 0.5) -
     (arabicCenterCache[letters[i + 1].char] ?? 0.5)) * (wordH / 0.92));
  const sortedSpacings = [...spacings].sort((a, c) => a - c);
  const medianSpacing = sortedSpacings.length
    ? sortedSpacings[Math.floor(sortedSpacings.length / 2)] : 0;
  let boundaries = spacings.map((s, i) => i + 1)
    .filter(i => medianSpacing > 0 && spacings[i - 1] > 1.22 * medianSpacing &&
      spacings[i - 1] > 1.28 * wordH);
  /* طول المقطع بالأحرف لا بالعناقيد: عنقود لا المدمج حرفان في خانة
     واحدة، فكلمة «لا» وحدها في عبارة لا تُرفض لكونها عنقودًا واحدًا */
  const segChars = (from, to) => letters.slice(from, to)
    .reduce((a, l) => a + (l.char || "؟").length, 0);
  for (;;) {
    const cuts = [0, ...boundaries, letters.length];
    const bad = boundaries.findIndex((b, i) =>
      segChars(cuts[i], b) < 2 || segChars(b, cuts[i + 2]) < 2);
    if (bad < 0) break;
    boundaries = boundaries.filter((_, i) => i !== bad);
  }
  /* فاصل ضيق في عبارة قصيرة: طول ضلع بفجوة إضافية 0.35 من المقياس
     تباعد حدّها هو الأقصى دائمًا لكن نسبته لوسيط التباعدات وسيطها
     1.220 عند عتبة 1.22 تمامًا وأدناها 1.146 (اهتزاز ±3.5%
     وتباين حجم ±6%، 30×3) فانقسمت 44/90 فقط، وحاصل الضرب
     88/90؛ العبارة الأطول وسيطها لا يبتلع الحدّ فنسبتها أعلى.
     خفض العتبة إلى 1.14 مرفوض قياسًا: أقصى نسبة تباعد داخل
     كلمات مفردة (قاموس+مرشحات، 41490 محاولة) تتجاوز 1.14 في
     68 محاولة وتصل 1.192، وكاتب أصل القالب نسبته الداخلية تصل
     1.16 أصلًا، فالخفض يقسم كلمات مفردة. فعند غياب أي فاصل
     هندسي والكل ليس كلمة قاموس، يُختار قطع سلسلة قاموسي: شقّاه
     (حرفان فأكثر لكل شق) كلمتا قاموس ولو بتجريد ال من أيهما،
     وتباعده هو الأقصى ونسبته فوق 1.10، وأوسع قطع صالح إن تعدد؛
     لا كلمة مفردة في القاموس والمرشحات (461 كلمة) تتحلل هكذا.
     حدّ صريح: عبارة أحد شقيها خارج القاموس (الجذر التربيعي) أو
     حرفها مشوّه يمنع التحلل تبقى على الفاصل الهندسي وحده، وكلمة
     مفردة مركبة تتحلل لكلمتي قاموس بتباعد أقصى فوق 1.10 قد
     تنقسم، وفاصل نسبته دون 1.10 يبقى ملتصقًا */
  if (!boundaries.length && medianSpacing > 0 && letters.length >= 4) {
    const rawAll = letters.map(l => l.char || "؟").join("");
    const normAll = normalizeArabicWord(rawAll);
    const dictNorm = new Set(ARABIC_MATH_WORDS.map(normalizeArabicWord));
    const bare = w => w.startsWith("ال") ? w.slice(2) : w;
    const isDict = w => dictNorm.has(w) || dictNorm.has(bare(w));
    if (!rawAll.includes("؟") && !isDict(normAll)) {
      let bestCut = -1, bestRatio = 1.10, offset = 0;
      for (let i = 1; i < letters.length; i++) {
        offset += (letters[i - 1].char || "؟").length;
        if (segChars(0, i) < 2 || segChars(i, letters.length) < 2)
          continue;
        if (!isDict(normAll.slice(0, offset)) ||
            !isDict(normAll.slice(offset))) continue;
        const ratio = spacings[i - 1] / medianSpacing;
        if (spacings[i - 1] === Math.max(...spacings) &&
            ratio > bestRatio) { bestRatio = ratio; bestCut = i; }
      }
      if (bestCut > 0) boundaries = [bestCut];
    }
  }
  const segments = [], segmentLetters = [];
  for (let start = 0, k = 0; start < letters.length; k++) {
    const end = k < boundaries.length ? boundaries[k] : letters.length;
    segmentLetters.push(letters.slice(start, end));
    segments.push(letters.slice(start, end)
      .map(l => l.char || "؟").join(""));
    start = end;
  }
  const rawText = segments.join(" ");
  const distance = letters.length
    ? letters.reduce((a, l) => a + (l.distance || 0), 0) / letters.length : 0;
  const confidence = letters.length
    ? letters.reduce((a, l) => a + l.confidence, 0) / letters.length : 0;
  const alternatives = [];
  const correctWord = (raw, segLetters) => {
    if (!raw || raw.includes("؟")) return raw;
    const norm = normalizeArabicWord(raw);
    const ranked = ARABIC_MATH_WORDS
      .map(w => ({ w, d: editDistance(norm, normalizeArabicWord(w)) }))
      .sort((a, c) => a.d - c.d);
    const best = ranked[0], second = ranked[1];
    /* كلمة صحيحة خارج القاموس لا تُسرق لجار بمسافة حرف واحد لمجرد
       أن حرفًا غير المختلف تجاوز عتبة تحت الاهتزاز: عدل→عدد وعمل→
       عامل وحقل→حل كانت تُسرق في ثلث المحاولات إلى نصفها رغم صحة
       الخام كله، لأن مسافة أي حرف تتجاوز 0.04 عادة. الشك المطلوب
       في موضع الاختلاف نفسه: الاستبدال يشترط أن يكون الحرف المختلف
       مشكوكًا فيه فعلًا (مسافته أكبر من 0.07؛ عتبة 0.04 داخل
       توزيع اهتزاز الحرف الصحيح نفسه فكانت قوي بخام صحيح تُسرق
       قوس في 3/90 ومسافة ي 0.041 وس ليست بين بدائلها أصلًا، وعتبة
       0.055 نفسها داخل نطاق اهتزاز حروف صحيحة: أهل→أول 5/90
       ومسافة ه 0.0553..0.0589 وسماء→أسماء 2/90 ومسافة ء
       0.0575/0.0606 وصدر→صفر 1/90 ومسافة د 0.0671 والخام صحيح
       90/90 في الثلاث، بينما إنقاذ قابمة→قائمة مسافة ب فيه
       0.0782/0.0938 وعتبة 0.08 تفقده واشتراط بديل الجار ≤0.07
       يفقده أيضًا لبديل ي 0.13/0.146، وقياس مستهدف عجم 90
       ومسابل 66 وقابمة 70 لا يتغير عند 0.07) أو حرف
       الجار بديلًا قريبًا له (ع/ح يلتبسان فعلًا: عجم الخام تُصحَّح
       حجم)، والحرف الناقص
       من الخام يشترط حرفًا مشكوكًا فيه فعلًا (مسافته أكبر من
       0.07)، والحرف الزائد في الخام يشترط أن يكون هو نفسه
       المشكوك فيه لا حرفًا آخر: صيغ الملكية بالياء (محوري/خطوطي/
       ثوابتي/دوائري) كانت تُسرق لجارها بلا ياء في نحو نصف
       محاولات الاهتزاز لأن حرفًا غير الياء تجاوز العتبة، والياء
       المرسومة بوضوح دليل أن الكاتب قصدها. والتطابق المطبّع كما
       هو. حدّ صريح: خام مشوّه بحرف مختلف مسافته حتى 0.07
       وحرف الجار ليس بديلًا له، أو خام ناقص أو زائد حرفًا
       بحروف واثقة، لا يُنقذ قاموسيًا، فهو لا يتميز عن كلمة صحيحة
       خارج القاموس، وكلمة مقصودة جارها يبدّل حرفًا ببديله القريب
       (عجم مقصودة) ما زالت تُصحَّح لجارها */
    let doubtful = !(segLetters && segLetters.length);
    if (!doubtful && best && best.d === 1) {
      const bw = normalizeArabicWord(best.w);
      if (bw.length === norm.length) {
        const diffs = [...norm].map((c, i) => i).filter(i => norm[i] !== bw[i]);
        if (diffs.length === 1) {
          let pos = 0, glyph = null;
          for (const l of segLetters) {
            const len = (l.char || "؟").length;
            if (diffs[0] < pos + len) { glyph = l; break; }
            pos += len;
          }
          /* البديل شكٌّ فقط إن كان قراءة معقولة للعنقود نفسه:
             ليل بخام صحيح واثق (ل@0.014..0.042) كانت تُسرق ميل
             في 20/90 من محاولات اهتزاز ±3.5% لأن م في قائمة
             بدائل ل ولو مسافتها 0.089..0.114. قياسًا على كل
             تصحيح فعلي في كلمات القاموس المهتزة (30×3): الإنقاذ
             المعتمد على البديل وحده (مسافة الحرف ≤0.055،
             كعجم→حجم) مسافة بديله ≤0.049 مهتزًا و0.059 نظيفًا (مسابل→مسائل)، وباقي الإنقاذ مسافة
             حرفه >0.055 أصلًا، فشرط مسافة بديل ≤0.07 يفصل السرقة عن الإنقاذ بهامش
             واسع. حدّ صريح: خام مشوّه حرفه واثق ومسافة بديل جاره >0.07
             لا يُنقذ، فهو لا يتميز عن كلمة صحيحة خارج القاموس.
             لكن بديلًا قريبًا عبر عائلتي جسم مختلفتين سرقة لا شك:
             غرب→ضرب في 76/90 وجنوب→جيوب في 52/90 (اهتزاز ±3.5%
             وتباين حجم ±6%، 30×3) وخامهما صحيح 90/90، لأن غ/ض
             ون/ي تتشابه مجموعات نقاطهما بعد التطبيع رغم اختلاف
             الجسمين، ومسافات البديل متداخلة مع الإنقاذ المقصود
             (وسيط مسابل 0.063 أعلى من وسيط غرب 0.058) فلا عتبة
             تفصل. مسح كل تصحيح فعلي في القاموس والمرشحات (292
             حدثًا): الإنقاذات العشرة كلها بشك الحرف نفسه، وشك
             البديل وحده لم ينتج إلا عجم/مسابل المقصودتين وسرقتي
             غرب/جنوب. فشك البديل داخل عائلة الجسم الواحد فقط
             (صحن ونقاطه، قوس ونقاطه، جسم ونقطته)، وف/ق ون وم/و
             خارجها لاختلاف عمق الصحن أو الذيل كاختلاف ن/ي.
             حدّ صريح: خام مشوّه عبر عائلتين (ضرب قُرئت غرب) بحرف
             واثق لا يُنقذ بالبديل، ويبقى إنقاذه بشك الحرف نفسه */
          const sameBody = ["بتثي", "جحخ", "عغ", "حع", "خغ",
            "دذ", "رز", "سش", "صض", "طظ"].some(fam =>
            fam.includes(norm[diffs[0]]) && fam.includes(bw[diffs[0]]));
          /* داخل عائلة الجسم الواحد يكفي شك أخف: عجم بعين عريضة
             ع@0.0608 وبديلها ح@0.0723 تُنقذ حجم، بينما سرقات
             أهل/صدر عبر عائلتين فلا يفتحها هذا الاستثناء */
          /* بديل صحن لا يطابق توقيع نقاط العنقود ليس شكًا: عير/خير
             بخام صحيح 90/90 كانتا تُسرقان عبر/خبر نصًا 80 و81/90
             (اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 1959) لأن
             بديل ب لعنقود ي وسيطه 0.065/0.063 دون حدّ الشك ومسافة
             ي نفسها واثقة (وسيطها 0.026 وأقصاها 0.050)، بينما
             توقيع ي نقطتان تحت الصحن وب نقطة واحدة (محاكاة معزولة
             1000 لكل قالب: توقيع ب/ت/ث/ي صحيح 4000/4000). حدّ
             صريح: ي اندمجت نقطتاها أو ضاعت إحداهما فصار توقيعها
             توقيع ب يبقى شك البديل كما كان، وخام بمسافة حرف فوق
             0.07 يبقى مشكوكًا بمسافته وحده، وبدائل عائلات الجسم
             الأخرى (حع عجم→حجم) لا يمسّها التوقيع */
          /* ومثل الصحن باقي عائلات الجسم الواحد المنقّطة: جدود
             بخام صحيح 90/90 كانت تُسرق حدود نصًا 37/90 وانجراف
             انحراف 36/90 وأوحد أوجد 17/90 وأجر آخر 4/90
             (اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0859؛
             السرقات 96 كلها بشك البديل وحده ومسافة الحرف
             أقصاها 0.0502) لأن بديل ح/خ لعنقود ج قريب، بينما
             توقيع نقاط العنقود مخالف لتوقيع الجار في 90/90.
             توقيعات كل عائلات الجسم الواحد ثابتة 90/90 لكل حرف
             في القياس نفسه (ج [0,1] وح/ع/د/ر/س/ص/ط [0,0] وخ/غ/
             ذ/ز/ض/ظ [1,0] وش [3,0])، فالجدول يشملها كلها لا
             الصحن وحده، وتوقيعا ع وح [0,0] معًا فلا ينكسر إنقاذ
             عجم→حجم، وخ وغ [1,0] معًا فشك خغ كما كان. حدّ
             صريح: نقطة ضاعت أو انزاحت فعلًا فصار التوقيع توقيع
             الجار يبقى شك البديل كما كان، وخام بمسافة حرف فوق
             0.07 يبقى مشكوكًا بمسافته وحده */
          /* الحرفان قبل التطبيع: ئ تُطبَّع ي وى تُطبَّع ي وليستا
             صحنًا بنقطتين، فحجبهما يكسر إنقاذ مسابل→مسائل */
          const dotSigOf = { "ب": [0, 1], "ت": [2, 0], "ث": [3, 0],
            "ي": [0, 2], "ج": [0, 1], "ح": [0, 0], "خ": [1, 0],
            "ع": [0, 0], "غ": [1, 0], "د": [0, 0], "ذ": [1, 0],
            "ر": [0, 0], "ز": [1, 0], "س": [0, 0], "ش": [3, 0],
            "ص": [0, 0], "ض": [1, 0], "ط": [0, 0], "ظ": [1, 0] };
          const rawCh = [...raw][diffs[0]];
          const bestCh = [...best.w][diffs[0]];
          const sigBlocksAlt = !!glyph && dotSigOf[rawCh] &&
            dotSigOf[bestCh] && glyph.dotSig &&
            (glyph.dotSig[0] !== dotSigOf[bestCh][0] ||
             glyph.dotSig[1] !== dotSigOf[bestCh][1]);
          doubtful = !!glyph && ((glyph.distance || 0) > 0.07 ||
            (sameBody && !sigBlocksAlt &&
             (glyph.alternatives || []).some(a =>
              normalizeArabicWord(a.char) === bw[diffs[0]] &&
              a.distance <= ((glyph.distance || 0) > 0.055
                ? 0.08 : 0.07))));
        }
      } else if (norm.length > bw.length) {
        /* حرف زائد في الخام: الشك في موضعه هو لا في أي حرف آخر */
        let at = 0;
        while (at < bw.length && norm[at] === bw[at]) at++;
        let pos = 0, glyph = null;
        for (const l of segLetters) {
          const len = (l.char || "؟").length;
          if (at < pos + len) { glyph = l; break; }
          pos += len;
        }
        doubtful = !!glyph && (glyph.distance || 0) > 0.07;
      } else {
        doubtful = segLetters.some(l => (l.distance || 0) > 0.07);
      }
    }
    /* التطابق المطبّع (أ/إ/آ كلها ا) يسرق كلمة صحيحة خارج
       القاموس كرسيّ همزتها مرسوم صراحة: أذن تُقرأ إذن نصًا
       0/90 رغم خامها أذن 90/90 (أ@0.0122..0.0354 وهامشها عن
       بديل إ ≥0.0185)، ومثلها أخر→آخر وأحاد→آحاد وأثبات→إثبات
       وأجابة→إجابة كلٌّ 0/90 نصًا وخامها 89..90/90 (قياس
       اهتزاز ±3.5% وتباين حجم ±6%، 30×3، بذور 0359؛ أذن
       وحدها 90 من 92 خسارة نص في مرشحات القياس). الكرسيّان
       كليهما معلَّمان (خطاف فوق/تحت الألف أو مدة فوقها)
       فالخام دليل صريح لا غياب علامة، بينما الألف العارية
       اذن/اجابة/اوجد/احاد تُنقذ إذن/إجابة/أوجد/آحاد 90/90
       لكلٍّ لأن الهمزة قد تكون سقطت رسمًا. فلا يُطبَّق
       التطابق المطبّع إن اختلف موضع بين كرسيّين معلَّمين من
       أ/إ/آ. حدّ صريح: إذن مرسومة بخطاف فوق الألف فعلًا
       (خام أذن) تبقى أذن، وكلمة فيها اختلاف كرسيّ واختلاف
       عارٍ معًا (أجابه قصدها إجابة) تبقى على خامها.
       ومثلها ى/ي: التطبيع يجعل ى ي فتُسرق أولى المرسومة
       صراحة بنزول ى الطويل بلا نقاط إلى أولي القاموسية نصًا
       90/90 رغم خامها أولى 90/90 (قياس اهتزاز ±3.5% وتباين
       حجم ±6%، 30×3، بذور 0759؛ مسافة ى وسيطها 0.0202
       وأقصاها 0.0404 وبديل ي غائب عن بدائلها في 90/90، وهي
       90 من 94 خسارة نص في القياس). ى وي جسمان صريحان
       مختلفان (نزول طويل بلا نقاط مقابل صحن بنقطتين) لا
       غياب علامة، فلا يُطبَّق التطابق المطبّع إن اختلف موضع
       بين ى وي في أي اتجاه. حدّ صريح: أولي مرسومة بجسم ى
       فعلًا (رئيسى/زوجى قصدها رئيسي/زوجي) ومتى مرسومة بجسم
       ي (متي/أقصي/أدني) تبقى على خامها، وكلمة فيها اختلاف
       ى/ي واختلاف عارٍ معًا (اولى قصدها أولى) تبقى على
       خامها، بينما الألف العارية وحدها (اولي) تُنقذ أولي
       كما كانت، وباقي أزواج التطبيع (ة/ه وؤ/و وئ/ي) على
       التطابق المطبّع كما هي */
    const seatConflict = best && best.d === 0 &&
      raw.length === best.w.length && [...raw].some((c, i) =>
        c !== best.w[i] && (("أإآ".includes(c) &&
          "أإآ".includes(best.w[i])) ||
          (c === "ى" && best.w[i] === "ي") ||
          (c === "ي" && best.w[i] === "ى")));
    /* تصحيح فقط عند تطابق مطبّع أو قرب وحيد بمسافة حرف واحد مشكوك فيه */
    const text = best && ((best.d === 0 && !seatConflict) ||
        (best.d === 1 && doubtful && raw.length >= 3 &&
         (!second || second.d > 1)))
      ? best.w : raw;
    if (segments.length === 1)
      for (const r of ranked)
        if (r.w !== text && r.d <= 2 && alternatives.length < 3)
          alternatives.push(r.w);
    return text;
  };
  const text = segments.map((raw, i) =>
    correctWord(raw, segmentLetters[i])).join(" ");
  const correctedFrom = text !== rawText ? rawText : null;
  /* فصل صريح (طلب Dot في Issue #1): الكلمة الأساسية شيء ونسخ التشكيل
     شيء آخر. علامات التشكيل (فتحة/ضمة/كسرة/سكون/شدة/تنوين) تُمنع فقط
     من إفساد قراءة الحروف ولا تُنسخ إلى النص أبدًا — قياس اصطناعي
     2026-12-30: 6 علامات × 10 كلمات، كلمة أساسية صحيحة 60/60 وتشكيل
     منسوخ في النص 0/60؛ كراسي الهمزة أ/إ/آ/ؤ/ئ/ء حروف أساسية تُنسخ
     ضمن الكلمة (6/6) وليست تشكيلًا. فلا يدّعي المخرج نسخًا كاملًا:
     baseWord هي الكلمة الأساسية، وdiacritics.transcribed تبقى null
     بحالة صريحة حتى يوجد نسخ فعلي مُثبت بعينات مستقلة */
  return { text, rawText, correctedFrom, glyphs: letters, confidence,
    distance, alternatives, engine: "local-arabic-letters", isMock: false,
    baseWord: text,
    diacritics: { status: "not-transcribed", transcribed: null },
    note: "تعرّف محلي على كلمة أو عبارة عربية مرسومة حرفًا حرفًا منفصلًا " +
      "أو بتباعد ضيق، أو موصولة جزئيًا بخط قاعدة إلى حروف لا تتصل بما " +
      "بعدها (ا/د/ر/و/ز/ة)، ولام-ألف مدمجة (لا/ثلاثة)، وفاصل كلمات أوسع " +
      "بوضوح من تباعد الحروف أو ضيق بسلسلة قاموسية (طول ضلع) فقط؛ " +
      "التشكيل فوق الحرف أو تحته لا يُفسد الكلمة الأساسية لكنه " +
      "لا يُنسخ التشكيل إلى النص (قسمة/معادلة بلا تشكيل)، " +
      "والكتابة المتصلة كاملة تحتاج معرّف متصفح أو تصحيحًا يدويًا في المعاينة." };
}
const LOCAL_NOTE = "تعرّف محلي على الأرقام والرموز الرياضية والكسور والأسس " +
  "والأدلة السفلية والجذور المرسومة وأدلتها (³√) والقيمة المطلقة |x| وعلاقات المتباينات ≤/≥/≠ والمضروب 5! والمتغيرين n وa وحرف الدالة f ومتغير الزمن t وعدد أويلر e وزاوية θ وثابت k وميل m ومقطع b ونصف قطر r وتفاضل d ومتغير s ومتغير z ودالة g ووحدة i التخيلية وحرف j ونسبة x:y وحرفي c وo وحروف l وp وq وh وu وv وw (n! وa^2 وf(t) وe^x وθ=30 وk=3 وy=mx+b وπr^2 وdy/dx وs=5 وz=2 وy=g(x) وi^2=-1 وsin(x) وcos(x) وtan(x) وcot(x) وsec(x) وcsc(x) وsinh(x) وcosh(x) وtanh(x) وasinh(x) وacosh(x) وatanh(x) وsech(x) وcsch(x) وcoth(x) وasech(x) وacsch(x) وacoth(x) وcbrt(x) وlog(x) وlim_(x→0) وlim_(x→∞) وx^∞ و∞^2 وln(x) مع تصحيح قراءات قريبة داخل كلمة الدالة قبل القوس وp(x) وq(x) وh(x) وu+v وv=5 وw=2) وكلمة أو عبارة عربية مرسومة حرفًا حرفًا منفصلًا أو بتباعد ضيق أو موصولة جزئيًا بخط قاعدة إلى حروف لا تتصل بما بعدها (ا/د/ر/و/ز/ة) بهمزاتها أ/إ/آ/ؤ/ئ/ء (ولو صغيرة الحجم أو بذيل عميق: مساء/شيء) وى ولام-ألف مدمجة (ثلاثة/لانهاية) وتشكيل فوق الحرف أو تحته لا يُفسد الكلمة الأساسية ولا يُنسخ إلى النص (قسمة/معادلة/وتر بلا تشكيل) وحلقة و العريضة أو بضربة واحدة أو حلقة وذيل بضربتين (يوم/وتر) وؤ/ف بجسم بضربة واحدة (مؤشر/فرع) وفاصل كلمات أوسع بوضوح من تباعد الحروف أو ضيق بسلسلة قاموسية (مجموع/قاعدة/إحصاء/طول ضلع) وكلمة صحيحة الحروف لا تُسرق لجار قاموسي (متر/عوامل/خطوط/ثوابت/مسائل/رسم/عدل/عمل/حقل) فقط، بلا إنترنت؛ الكتابة العربية المتصلة كاملة تحتاج تصحيحًا يدويًا في المعاينة أو معرّف متصفح.";

/* ضربات جهة واحدة من خط كسر: بذرة قريبة من الخط ثم توسّع عنقودي بعيدًا عنه
   (يضم أجزاء الرمز الواحد كشرطة + الأفقية وسالب البسط) */
function fractionSideStrokes(items, bar, claimed, above) {
  const bb = bar.bounds;
  const side = items.filter(i => {
    if (i === bar || claimed.has(i)) return false;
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
      /* نقطة مقام i أقرب لخط الكسر من ساقها وفجوتها أكبر من حدّ
         ضربة صغيرة؛ جهة نقطة وحدها يرفضها sideOk فلا تصنع كسر ÷ */
      const tinySide = i.bounds.width < 0.11 * bb.width &&
        i.bounds.height < 0.11 * bb.width;
      if (gap <= Math.max(1.05 * i.bounds.height,
          (tinySide ? 0.35 : 0.18) * bb.width, 6)) {
        picked.push(i); progressed = true;
      }
    }
    if (picked.length) frontier = above
      ? Math.min(...picked.map(i => i.bounds.minY))
      : Math.max(...picked.map(i => i.bounds.maxY));
  }
  return picked;
}
function isHorizontalBar(item) {
  const b = item.bounds;
  return b.height <= Math.max(7, 0.16 * b.width) &&
    pathLength(normalizeStroke(item.stroke.points || item.stroke)) <= 1.4 * b.width + 8;
}
/* كسر مرسوم: خط أفقي عريض وحده، بسط فوقه ومقام تحته داخل نطاقه الأفقي.
   نقطتا ÷ وحدهما لا تصنعان كسرًا، والسالب/المساواة بلا بسط ومقام فلا يُلمسان.
   مركّبات جاهزة (جذر √(9)) قد تكون بسطًا/مقامًا بحدودها كاملة. */
function detectFractions(strokes, compounds = []) {
  const strokeItems = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds);
  const items = strokeItems.concat(
    (compounds || []).map(c => ({ compound: c, bounds: c.bounds })));
  if (items.length < 3)
    return { fractions: [], rest: strokes || [], restCompounds: compounds || [] };
  const heights = strokeItems.map(i => i.bounds.height).filter(h => h > 8)
    .sort((a, c) => a - c);
  const refH = heights.length ? heights[Math.floor(heights.length / 2)] : 0;
  const candidates = strokeItems.filter(i =>
    i.bounds.width >= Math.max(34, 0.85 * refH) && isHorizontalBar(i))
    .sort((a, c) => c.bounds.width - a.bounds.width);
  const claimed = new Set(), fractions = [];
  for (const bar of candidates) {
    if (claimed.has(bar)) continue;
    const num = fractionSideStrokes(items, bar, claimed, true);
    const den = fractionSideStrokes(items, bar, claimed, false);
    if (!num.length || !den.length) continue;
    const sideWidth = side => Math.max(...side.map(i => i.bounds.maxX)) -
      Math.min(...side.map(i => i.bounds.minX));
    /* جهة من ضربة صغيرة واحدة هي نقطة ÷ لا بسط/مقام؛ بسط متعدد الضربات
       فوق خط طويل ضرباته صغيرة نسبة للخط لكنه كسر حقيقي؛ المركّب جهة صالحة */
    const sideOk = side => sideWidth(side) <= 1.7 * bar.bounds.width &&
      !(side.length === 1 && side[0].stroke &&
        ((side[0].bounds.width < 0.11 * bar.bounds.width &&
          side[0].bounds.height < 0.11 * bar.bounds.width) ||
         (side[0].bounds.width < 0.3 * refH &&
          side[0].bounds.height < 0.3 * refH)));
    if (!sideOk(num) || !sideOk(den)) continue;
    if (bar.bounds.width < 0.62 * Math.max(sideWidth(num), sideWidth(den))) continue;
    const all = [bar, ...num, ...den];
    all.forEach(i => claimed.add(i));
    const split = side => ({
      strokes: side.filter(i => i.stroke).map(i => i.stroke),
      compounds: side.filter(i => i.compound).map(i => i.compound) });
    const n = split(num), d = split(den);
    fractions.push({ barBounds: bar.bounds,
      numerator: n.strokes, numeratorCompounds: n.compounds,
      denominator: d.strokes, denominatorCompounds: d.compounds,
      strokeCount: all.reduce((a, i) =>
        a + (i.compound ? i.compound.strokeCount || 1 : 1), 0),
      bounds: { minX: Math.min(...all.map(i => i.bounds.minX)),
        minY: Math.min(...all.map(i => i.bounds.minY)),
        maxX: Math.max(...all.map(i => i.bounds.maxX)),
        maxY: Math.max(...all.map(i => i.bounds.maxY)) } });
    const fb = fractions[fractions.length - 1].bounds;
    fb.width = fb.maxX - fb.minX; fb.height = fb.maxY - fb.minY;
  }
  const claimedStrokes = new Set([...claimed].filter(i => i.stroke).map(i => i.stroke));
  const claimedCompounds = new Set(
    [...claimed].filter(i => i.compound).map(i => i.compound));
  return { fractions,
    rest: (strokes || []).filter(s => !claimedStrokes.has(s)),
    restCompounds: (compounds || []).filter(c => !claimedCompounds.has(c)) };
}
/* هندسة علامة الجذر في ضربة واحدة: خطاف وسطي يسار القاع، قاع عميق،
   صعود لقمة يمين القاع، وخط علوي ممتد يمينًا (vinculum) في نفس الضربة أو
   ضربة أفقية منفصلة. 7 بلا خطاف، و3/9/6 خطهما العلوي قصير فلا يُدّعيان. */
function radicalSignGeometry(stroke) {
  const pts = normalizeStroke((stroke && stroke.points) || stroke);
  if (pts.length < 4) return null;
  const b = strokeBounds([stroke]);
  if (!b) return null;
  const h = b.height;
  if (h < 24 || b.width < 0.3 * h) return null;
  let dip = pts[0];
  for (const p of pts) if (p.y > dip.y) dip = p;
  const hook = pts.some(p => p.x < dip.x - 0.08 * h &&
    p.y > b.minY + 0.3 * h && p.y < b.minY + 0.78 * h);
  if (!hook) return null;
  const topPts = pts.filter(p => p.x > dip.x + 0.08 * h && p.y <= b.minY + 0.22 * h);
  if (!topPts.length) return null;
  const riseX = Math.min(...topPts.map(p => p.x));
  const barEndX = Math.max(...topPts.map(p => p.x));
  return { bounds: b, dip, riseX, barY: b.minY, barEndX,
    vinculum: barEndX - riseX >= 0.45 * h };
}
const SUPERSCRIPT_DIGITS = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
  "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
/* دليل جذر مرسوم (³√): أرقام صغيرة مرتفعة ملاصقة لشق العلامة يسار صعودها،
   قمّتها قرب خط الجذر وقاعها فوق منتصف العلامة بوضوح. المعامل كامل الحجم
   على خط الأساس، والمعامل الصغير المنخفض، وأسّ الحد السابق المتباعد عن
   العلامة لا يُدّعون دليلًا؛ سلسلة أرقام متلاصقة تُقرأ دليلًا متعددًا.
   الإخراج بصيغة عرض الجذر الحالية نفسها: ³√(27) و⁴√(16) و¹²√(8). */
function radicalIndexGlyphs(items, claimed, geo) {
  const h = geo.bounds.height, top = geo.bounds.minY;
  const zone = items.filter(i => !claimed.has(i.stroke) &&
    i.bounds.height <= 0.75 * h &&
    i.bounds.maxY <= top + 0.75 * h && i.bounds.minY >= top - 0.4 * h &&
    i.bounds.maxX <= geo.riseX + 0.1 * h &&
    i.bounds.minX >= geo.bounds.minX - 2.4 * h);
  if (!zone.length) return [];
  const glyphs = groupStrokesIntoGlyphs(zone.map(i => i.stroke))
    .filter(g => g.bounds.height >= 0.16 * h && g.bounds.height <= 0.62 * h &&
      g.bounds.maxY <= top + 0.68 * h && g.bounds.minY <= top + 0.45 * h &&
      (g.bounds.minX + g.bounds.maxX) / 2 < geo.riseX - 0.05 * h)
    .sort((a, c) => c.bounds.maxX - a.bounds.maxX);
  const chain = [];
  let edge = geo.bounds.minX; // ملاصقة للعلامة أو داخل شقّها
  for (const g of glyphs) {
    if (g.bounds.maxX < edge - (chain.length ? 0.45 : 0.55) * h) break;
    if (chain.length && (g.bounds.height < 0.55 * chain[0].bounds.height ||
        g.bounds.height > 1.8 * chain[0].bounds.height)) break;
    const r = recognizeGlyph(g.strokes, { minSize: 8 });
    /* موضع الدليل رقمي حتمًا: بديل رقمي قريب الثقة يغلب حرفًا مشابهًا (5/ع) */
    const digit = /^[0-9]$/.test(r.char || "") ? r
      : (r.alternatives || []).find(a => /^[0-9]$/.test(a.char) &&
          a.confidence >= 0.5 * r.confidence);
    if (!digit) break;
    chain.push({ ...g, char: digit.char, confidence: digit.confidence });
    edge = g.bounds.minX;
  }
  return chain.reverse();
}
/* جذر مرسوم: علامة √ وخط فوق المُجذَّر؛ ما تحت الخط ويمين الصعود وداخل
   ارتفاع العلامة يُدّعى مُجذَّرًا ويُقرأ بعودية (كسور وأسس وجذور داخله).
   خط كسر خارجي أعرض من خط الجذر لا يُبتلع، والعلامة بلا مُجذَّر تبقى رمزًا. */
function detectRadicals(strokes) {
  const items = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds);
  const candidates = items
    .map(i => ({ item: i, geo: radicalSignGeometry(i.stroke) }))
    .filter(c => c.geo)
    .sort((a, c) => c.geo.bounds.height - a.geo.bounds.height ||
      a.geo.bounds.minX - c.geo.bounds.minX);
  const claimed = new Set(), radicals = [];
  for (const { item, geo } of candidates) {
    if (claimed.has(item.stroke)) continue;
    const h = geo.bounds.height;
    let barEndX = geo.barEndX, barStroke = null;
    if (!geo.vinculum) {
      if (geo.bounds.width > 1.25 * h) continue;
      barStroke = items.find(i => i !== item && !claimed.has(i.stroke) &&
        isHorizontalBar(i) && i.bounds.width >= 0.45 * h &&
        i.bounds.minY >= geo.bounds.minY - 0.18 * h &&
        i.bounds.minY <= geo.bounds.minY + 0.28 * h &&
        i.bounds.minX <= geo.riseX + 0.35 * h &&
        i.bounds.maxX >= geo.riseX + 0.45 * h);
      if (!barStroke) continue;
      barEndX = barStroke.bounds.maxX;
    }
    const span = barEndX - geo.riseX;
    const radicand = items.filter(i => {
      if (i === item || i === barStroke || claimed.has(i.stroke)) return false;
      const b = i.bounds, cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
      if (cx < geo.riseX - 0.12 * h || cx > barEndX + 0.1 * h) return false;
      if (cy <= geo.barY + 0.04 * h || b.minY < geo.barY - 0.4 * h) return false;
      if (b.maxY > geo.bounds.maxY + 0.3 * h) return false;
      if (b.width > span + 0.35 * h && b.height <= Math.max(7, 0.16 * b.width))
        return false; // خط كسر خارجي لا مُجذَّر
      /* رقم صغير مرتفع يسار الصعود دليل جذر محتمل لا مُجذَّر */
      if (cx < geo.riseX + 0.05 * h && b.height <= 0.62 * h &&
          b.maxY <= geo.bounds.minY + 0.68 * h) return false;
      return true;
    });
    if (!radicand.length) continue;
    const claimedHere = new Set([...claimed, item.stroke,
      ...(barStroke ? [barStroke.stroke] : []),
      ...radicand.map(i => i.stroke)]);
    const indexGlyphs = radicalIndexGlyphs(items, claimedHere, geo);
    const indexStrokes = indexGlyphs.flatMap(g => g.strokes);
    const all = [item, ...(barStroke ? [barStroke] : []), ...radicand];
    all.forEach(i => claimed.add(i.stroke));
    indexStrokes.forEach(s => claimed.add(s));
    radicals.push({ bounds: strokeBounds(
        [...all.map(i => i.stroke), ...indexStrokes]),
      signBounds: geo.bounds, barY: geo.barY,
      strokeCount: all.length + indexStrokes.length,
      index: indexGlyphs.map(g => SUPERSCRIPT_DIGITS[g.char]).join(""),
      indexConfidence: indexGlyphs.length
        ? indexGlyphs.reduce((a, g) => a + g.confidence, 0) / indexGlyphs.length
        : null,
      radicand: radicand.map(i => i.stroke) });
  }
  return { radicals, rest: (strokes || []).filter(s => !claimed.has(s)) };
}
/* خط عمودي مستقيم رفيع: مرشح حدّ قيمة مطلقة. الواحد بخطاف عرضه أكبر
   فيُستبعد، والقوس أعرض بكثير، والواحد المستقيم تمامًا لا يتميز هندسيًا
   فيحسمه امتداد الخطين عن المحتوى وحوافّه لا شكله وحده. */
function isVerticalBar(item) {
  const b = item.bounds;
  if (b.height < 28 || b.width > Math.max(10, 0.2 * b.height)) return false;
  const pts = normalizeStroke(item.stroke.points || item.stroke);
  if (pts.length < 2) return false;
  return Math.abs(pts[pts.length - 1].y - pts[0].y) >= 0.8 * b.height &&
    pathLength(pts) <= 1.25 * b.height + 8;
}
/* قيمة مطلقة مرسومة |x-2|: خطان عموديان متقاربان في الارتفاع والمحاذاة
   يمتدّان فوق المحتوى وتحته بوضوح ويحصرانه، فيُقرأ ما بينهما بعودية
   (كسور وجذور وأسس). 1+1 و1x1 بخطوط مستقيمة لا امتداد لها عن المحتوى
   فلا تُدّعى، والمحتوى الذي يبدأ/ينتهي بعامل (+×÷=<>) ليس قيمة مطلقة
   (يحمي أزواجًا متقاطعة مثل خطي |x|+|3| الأوسطين). الأزواج الأضيق
   أولًا ثم تُعاد المحاولة فيلتفّ الخارجي حول الداخلي (||x||)، ومركّب
   جاهز (√(9)) قد يكون المحتوى كله. */
function detectAbsolutes(strokes, compounds = []) {
  const strokeItems = (strokes || []).map(s => ({ stroke: s, bounds: strokeBounds([s]) }))
    .filter(i => i.bounds);
  const compoundItems = (compounds || []).map(c => ({ compound: c, bounds: c.bounds }));
  const items = strokeItems.concat(compoundItems);
  const claimed = new Set(), absolutes = [];
  const centerX = i => (i.bounds.minX + i.bounds.maxX) / 2;
  const centerY = i => (i.bounds.minY + i.bounds.maxY) / 2;
  for (;;) {
    const bars = items.filter(i => i.stroke && !claimed.has(i) && isVerticalBar(i))
      .sort((a, c) => centerX(a) - centerX(c));
    let best = null;
    for (let li = 0; li < bars.length; li++) for (let ri = li + 1; ri < bars.length; ri++) {
      const L = bars[li], R = bars[ri], lb = L.bounds, rb = R.bounds;
      const h = (lb.height + rb.height) / 2, span = rb.minX - lb.maxX;
      if (span < 0.3 * h || span > 7 * h) continue;
      if (Math.min(lb.height, rb.height) < 0.72 * Math.max(lb.height, rb.height)) continue;
      if (Math.abs(lb.minY - rb.minY) > 0.25 * h ||
          Math.abs(lb.maxY - rb.maxY) > 0.25 * h) continue;
      const top = (lb.minY + rb.minY) / 2, bottom = (lb.maxY + rb.maxY) / 2;
      const inner = items.filter(i => i !== L && i !== R && !claimed.has(i) &&
        centerX(i) > centerX(L) && centerX(i) < centerX(R) &&
        centerY(i) >= top - 0.05 * h && centerY(i) <= bottom + 0.05 * h &&
        i.bounds.minY >= top - 0.12 * h && i.bounds.maxY <= bottom + 0.12 * h &&
        i.bounds.minX >= lb.minX - 0.25 * h && i.bounds.maxX <= rb.maxX + 0.25 * h);
      if (!inner.length) continue;
      const ib = { minX: Math.min(...inner.map(i => i.bounds.minX)),
        minY: Math.min(...inner.map(i => i.bounds.minY)),
        maxX: Math.max(...inner.map(i => i.bounds.maxX)),
        maxY: Math.max(...inner.map(i => i.bounds.maxY)) };
      if (ib.maxY - ib.minY < 0.3 * h || ib.maxY - ib.minY > 1.25 * h) continue;
      /* الامتداد يُقاس على العناصر الرئيسة: أسّ صغير مرتفع داخل |x^2|
         يلامس قمة الخطين فلا يُلغي امتدادهما عن الأساس */
      const main = inner.filter(i => i.bounds.height >= 0.55 * h);
      const ref = main.length ? main : inner;
      const topExt = Math.min(...ref.map(i => i.bounds.minY)) - top;
      const botExt = bottom - Math.max(...ref.map(i => i.bounds.maxY));
      /* محتوى نازل تحت الأساس (p/g/j/q) يتجاوز قاع الخطين قليلًا بطبيعته؛
         السلبية حتى 0.14h مقبولة ما دام مجموع الامتدادين واضحًا،
         و1x1 امتدادها ~صفر فتبقى مرفوضة بشرط المجموع */
      if (topExt < -0.14 * h || botExt < -0.14 * h) continue;
      if (!((topExt >= 0.06 * h && botExt >= 0.06 * h) ||
          topExt + botExt >= 0.2 * h)) continue;
      /* حافتا المحتوى: عامل في الطرف يعني زوجًا متقاطعًا لا قيمة مطلقة */
      const innerStrokes = inner.filter(i => i.stroke).map(i => i.stroke);
      const glyphs = groupStrokesIntoGlyphs(innerStrokes);
      const edgeBad = glyph => {
        if (!glyph) return false;
        const r = recognizeGlyph(glyph.strokes, { minSize: 8 });
        return /[+×÷=<>]/.test(r.char || "");
      };
      const leftCompound = inner.some(i => i.compound &&
        centerX(i) <= (glyphs.length ? glyphs[0].bounds.minX : Infinity));
      const rightCompound = inner.some(i => i.compound &&
        centerX(i) >= (glyphs.length ? glyphs[glyphs.length - 1].bounds.maxX : -Infinity));
      if ((!leftCompound && edgeBad(glyphs[0])) ||
          (!rightCompound && edgeBad(glyphs[glyphs.length - 1]))) continue;
      /* ساق b/r/p/h/k ملتصقة ببطنها/كتفها/قوسها/ذراعيها: الخط الأيسر مع محتوى يلامسه قد يكون
         الحرف نفسه (b+1/r+1: ساقه وبطنه/كتفه وعمود +) لا حدّ قيمة مطلقة */
      const attached = inner.filter(i => i.stroke &&
        i.bounds.minX <= lb.maxX + 0.14 * h);
      /* ضربة ملتصقة واحدة فقط (البطن/الكتف): |p| الحقيقية محتواها
         ساق وبطن معًا فلا تُرفض، وpp بطنها الملتصق بالساق اليسرى واحد */
      if (attached.length === 1) {
        const g = recognizeGlyph([L.stroke, attached[0].stroke],
          { minSize: 8 });
        if ((g.char === "b" || g.char === "r" || g.char === "p" || g.char === "h" || g.char === "k") && g.confidence > 0.2) continue;
      }
      /* كتف r يلامس خطًّا أيمن من خارجه: الخط ساق r نفسها لا حدّ أيمن
         (πr: ساق π اليسرى وساق r حول بقية π). ضربة واحدة ملتصقة فقط،
         فـ|x|r الحقيقية تلتصق بساق r وكتفها معًا ولا تُرفض */
      const rightAttached = items.filter(i => i.stroke && i !== L && i !== R &&
        !claimed.has(i) && !inner.includes(i) &&
        i.bounds.minX >= rb.minX - 0.02 * h &&
        i.bounds.minX <= rb.maxX + 0.08 * h &&
        centerY(i) >= rb.minY && centerY(i) <= rb.maxY);
      if (rightAttached.length === 1) {
        const g = recognizeGlyph([R.stroke, rightAttached[0].stroke],
          { minSize: 8 });
        if (g.char === "r" && g.confidence > 0.2) continue;
      }
      /* بطن d/a/q وحده داخل الخط الأيمن ويلامسه: الخط ساق الحرف نفسه لا
         حدّ أيمن (ad/πd: ساق a أو π وساق d حول بطن d؛ qq: ساقا q حول
         بطن الثانية). |d| و|a| و|q| الحقيقية محتواها ضربتان (بطن وساق)
         فلا تُرفض، و|0| بفجوة عن الحد الأيمن لا تلامسه فلا تُرفض */
      if (inner.length === 1 && inner[0].stroke &&
          inner[0].bounds.maxX >= rb.minX - 0.08 * h) {
        const g = recognizeGlyph([inner[0].stroke, R.stroke],
          { minSize: 8 });
        /* عتبة q أعلى: بطن o مع خط |o| الأيمن يشبه q بثقة ~0.14 فقط،
           وبطن q الحقيقي مع ساقه بثقة ≥0.41 (قياس اصطناعي 90 بذرة) */
        if (((g.char === "d" || g.char === "a") && g.confidence > 0.12) ||
            (g.char === "q" && g.confidence > 0.25)) continue;
      }
      if (!best || span < best.span) best = { L, R, inner, span, bounds: {
        minX: lb.minX, minY: Math.min(lb.minY, rb.minY),
        maxX: rb.maxX, maxY: Math.max(lb.maxY, rb.maxY) } };
    }
    if (!best) break;
    const entry = { isAbsoluteEntry: true, bounds: best.bounds,
      innerStrokes: best.inner.filter(i => i.stroke).map(i => i.stroke),
      innerCompounds: best.inner.filter(i => i.compound).map(i => i.compound),
      strokeCount: 2 + best.inner.reduce((a, i) =>
        a + (i.compound ? i.compound.strokeCount || 1 : 1), 0) };
    entry.bounds.width = entry.bounds.maxX - entry.bounds.minX;
    entry.bounds.height = entry.bounds.maxY - entry.bounds.minY;
    absolutes.push(entry);
    [best.L, best.R, ...best.inner].forEach(i => claimed.add(i));
    /* المركّب الجديد محتوى محتمل لزوج خارجي في المحاولة التالية */
    items.push({ compound: entry, bounds: entry.bounds, absoluteItem: true });
  }
  const consumed = new Set(absolutes.flatMap(a => a.innerCompounds));
  const claimedStrokes = new Set([...claimed].filter(i => i.stroke).map(i => i.stroke));
  return { absolutes: absolutes.filter(a => !consumed.has(a)),
    rest: (strokes || []).filter(s => !claimedStrokes.has(s)),
    restCompounds: (compounds || []).filter(c => !consumed.has(c)) };
}
/* جهة كسر قد تخلط ضربات ومركّبات (√(9)+1): الضربات تُقسَّم حول مراكز
   المركّبات وتُقرأ كل كتلة بعودية كاملة فلا تضيع أسسها وكسورها */
function renderMixedSide(strokes, compounds, options) {
  const comps = [...(compounds || [])].sort((a, c) => a.sortX - c.sortX);
  if (!comps.length) {
    const r = recognizeMathExpression(strokes || [], options);
    return { text: r.text, confidence: r.confidence, glyphs: r.glyphs };
  }
  const chunks = comps.map(() => []), tail = [];
  for (const s of strokes || []) {
    const b = strokeBounds([s]);
    const cx = b ? (b.minX + b.maxX) / 2 : 0;
    const idx = comps.findIndex(c => cx < (c.bounds.minX + c.bounds.maxX) / 2);
    if (idx < 0) tail.push(s); else chunks[idx].push(s);
  }
  let text = "", confSum = 0, confN = 0;
  const glyphs = [];
  const addChunk = chunk => {
    const r = recognizeMathExpression(chunk, options);
    text += r.text; glyphs.push(...r.glyphs);
    if (r.glyphs.length) { confSum += r.confidence; confN++; }
  };
  comps.forEach((c, i) => {
    addChunk(chunks[i]); text += c.char;
    confSum += c.confidence; confN++;
  });
  addChunk(tail);
  return { text, confidence: confN ? confSum / confN : 0, glyphs };
}
/* تركيب سطر: رمز صغير مرتفع بعد أساس يُقرأ أسًّا (x^2)، ومتتالية الأس
   (x^12، x^-2) بلا تكرار ^؛ ورمز صغير منخفض بعد متغير يُقرأ دليلًا
   سفليًا (x_1، x_12، وبأقواس عند وجود + أو -: x_(1+2))؛
   و× قبل أس أو دليل مباشرة هي x مرسومة بشكل الضرب */
function renderLineTokens(tokens) {
  const sorted = [...tokens].sort((a, c) => a.sortX - c.sortX);
  /* l مستقيمة تُقرأ 1 (لا قالب يميزها عن 1 و|)؛ داخل كلمة دالة فقط
     تُصحَّح: 1og و1im و1n( هي log وlim وln(. ‏1n بلا قوس تبقى 1·n،
     والأس/الدليل الصغير لا يدخل السياق */
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i], n1 = sorted[i + 1], n2 = sorted[i + 2];
    if (t.char !== "1" || t.raised || t.lowered || !n1 || !n2) continue;
    if (n1.raised || n1.lowered || n2.raised || n2.lowered) continue;
    const pair = n1.char + n2.char;
    if (pair === "og" || pair === "im" || pair === "n(") t.char = "l";
  }
  /* دلالة كلمات الدوال: تسلسل متلاصق يطابق اسم دالة معروفًا مع بدائل
     قراءة ملتبسة موثقة (s←5، i←1/l، n←m، o←0، t←+، a/g/q←9،
     l←1، x←×، b←6، c←() ومتبوع بقوس يُصحَّح للاسم؛ بلا قوس أو
     بمسافات واسعة أو بلا حرف صحيح واحد على الأقل (اثنان للرباعية والخماسية)
     تبقى القراءة الحرفية، فلا يتحول حاصل ضرب حروف مفردة لدالة.
     ‏log تقبل دليل أساس سفليًا قبل القوس: log_2(x)، وlim تقبل دليلًا
     سفليًا فيه سهم قبل التعبير أو وحده: lim_(x→0)f(x)؛ بلا سهم ولا
     قوس تبقى القراءة الملتبسة حرفية */
  /* الأطول أولًا فلا يبتلع asin داخل asinh ولا sin داخل sinh
     ولا cos داخل cosh ولا sec داخل sech ولا cot داخل coth
     ولا sech داخل asech ولا csch داخل acsch ولا coth داخل acoth؛
     كل الكلمات متسقة مع مقيّم app.js والحاسبة */
  const FUNCTION_WORDS = ["asech", "acsch", "acoth",
    "asinh", "acosh", "atanh", "asin", "acos", "atan",
    "sqrt", "sinh", "cosh", "tanh", "sech", "csch", "coth", "cbrt",
    "sin", "cos", "tan", "cot",
    "sec", "csc", "log", "lim", "exp", "abs", "ln"];
  const FUNCTION_CONFUSIONS = { s: "5٥", i: "1١l|", n: "m", m: "n",
    o: "0٠", t: "+", a: "9٩", g: "9٩", q: "9٩", l: "1١|", x: "×",
    b: "6٦", c: "(" };
  const plainToken = t => t && !t.raised && !t.lowered &&
    typeof t.char === "string" && t.char.length === 1;
  const tight = (a, c) => {
    if (!a.bounds || !c.bounds) return true;
    const dist = (c.bounds.minX + c.bounds.maxX) / 2 -
      (a.bounds.minX + a.bounds.maxX) / 2;
    return dist <= 1.8 * Math.max(a.bounds.height, c.bounds.height, 1);
  };
  for (let i = 0; i < sorted.length; i++) {
    if (!plainToken(sorted[i])) continue;
    const matches = [];
    for (const word of FUNCTION_WORDS) {
      const len = word.length;
      let exact = 0, confused = 0, ok = true;
      for (let k = 0; k < len; k++) {
        const t = sorted[i + k];
        if (!plainToken(t) || (k && !tight(sorted[i + k - 1], t))) {
          ok = false; break;
        }
        if (t.char === word[k]) exact++;
        else if ((FUNCTION_CONFUSIONS[word[k]] || "").includes(t.char))
          confused++;
        else { ok = false; break; }
      }
      if (!ok || exact < (len >= 4 ? 2 : 1)) continue;
      let after = i + len;
      if (word === "log" || word === "lim")
        while (sorted[after] && sorted[after].lowered) after++;
      const paren = sorted[after];
      const limArrow = word === "lim" && after > i + len &&
        sorted.slice(i + len, after).some(t => t.char === "→");
      if (!limArrow && (!plainToken(paren) || paren.char !== "(" ||
          !tight(sorted[after - 1], paren))) continue;
      matches.push({ word, len, confused });
    }
    if (!matches.length) continue;
    matches.sort((a, c) => c.len - a.len);
    const best = matches[0];
    const ambiguous = matches.some(m => m.len === best.len &&
      m.word !== best.word && m.confused && best.confused);
    if (best.confused && !ambiguous)
      for (let k = 0; k < best.len; k++) sorted[i + k].char = best.word[k];
    i += best.len - 1;
  }
  let out = "", inSup = false;
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i], prev = sorted[i - 1];
    const baseOk = prev && (prev.fraction || prev.radical || prev.absolute || prev.char === "×" ||
      /[0-9٠-٩A-Za-zسصعπθ)!∞]/.test(prev.char || ""));
    /* الدليل بعد متغير/قوس/مركّب/أس فقط: رقم عادي صغير منخفض بعد رقم
       (21) ونقطة عشرية وعلامة ضرب لا تصير دليلًا */
    const subBaseOk = prev && (prev.fraction || prev.radical || prev.absolute || prev.raised ||
      prev.char === "×" || /[A-Za-zسصعπθ)]/.test(prev.char || ""));
    if (t.lowered && subBaseOk) {
      let seq = "";
      while (i < sorted.length && sorted[i].lowered) {
        seq += sorted[i].char || "؟"; i++;
      }
      i--;
      if (prev.char === "×") out = out.slice(0, -1) + "x";
      out += /[+\-→]/.test(seq) ? `_(${seq})` : `_${seq}`;
      inSup = false;
    } else if (t.raised && (inSup || baseOk)) {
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
  /* الجذور أولًا: خطها العلوي جزء من العلامة، وما تحتها مُجذَّر بعودية؛
     ثم الكسور وقد يكون بسطها/مقامها جذرًا مركّبًا جاهزًا */
  const { radicals, rest: afterRadicals } = detectRadicals(strokes || []);
  const allGlyphs = [], lines = [];
  const radicalTokens = radicals.map(r => {
    const inner = recognizeMathExpression(r.radicand, options);
    allGlyphs.push(...inner.glyphs);
    return { char: `${r.index || ""}√(${inner.text || "؟"})`,
      confidence: r.indexConfidence == null ? inner.confidence
        : (inner.confidence + r.indexConfidence) / 2,
      alternatives: [], bounds: r.bounds, sortX: r.bounds.minX, radical: true,
      raised: false, centerY: (r.bounds.minY + r.bounds.maxY) / 2,
      strokeCount: r.strokeCount };
  });
  /* ثم القيمة المطلقة: محتواها قد يكون جذرًا مركّبًا، وهي نفسها قد تكون
     بسط كسر؛ وداخلها كسر يُقرأ بعودية المحتوى */
  const renderAbsoluteToken = entry => {
    const inner = renderMixedSide(entry.innerStrokes,
      entry.innerCompounds.map(c => c.isAbsoluteEntry ? renderAbsoluteToken(c)
        : { ...c, sortX: c.sortX != null ? c.sortX : c.bounds.minX }), options);
    allGlyphs.push(...inner.glyphs);
    return { char: `|${inner.text || "؟"}|`, confidence: inner.confidence,
      alternatives: [], bounds: entry.bounds, sortX: entry.bounds.minX,
      absolute: true, raised: false,
      centerY: (entry.bounds.minY + entry.bounds.maxY) / 2,
      strokeCount: entry.strokeCount };
  };
  const abs = detectAbsolutes(afterRadicals, radicalTokens);
  const absoluteTokens = abs.absolutes.map(renderAbsoluteToken);
  const { fractions, rest, restCompounds } =
    detectFractions(abs.rest, abs.restCompounds.concat(absoluteTokens));
  for (const line of groupStrokesIntoLines(rest)) {
    const glyphs = groupStrokesIntoGlyphs(line.strokes);
    if (!glyphs.length) continue;
    const maxH = Math.max(...glyphs.map(g => g.bounds.height), 1);
    /* مرجع السطر من الرموز الكبيرة فقط: الأس/الدليل الصغير لا يرفع
       خط الأساس ولا يخفضه فيُقاس على نفسه */
    const tallGlyphs = glyphs.filter(g => g.bounds.height > 0.75 * maxH);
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
      else if (g.bounds.height < 0.22 * refH && g.bounds.width > 0.3 * refH &&
          glyphs.length > 1 && g.strokes.length === 1)
        r = { char: "-", confidence: 0.85, alternatives: [] };
      else r = recognizeGlyph(g.strokes,
        { ...options, minSize: Math.min(18, refH * 0.25) });
      /* دليل سفلي: أصغر من الأساس بوضوح، قمته تحت منتصف الأساس تقريبًا
         وقاعه عند خط الأساس أو تحته بقليل؛ النقطة العشرية (.) وعلامات
         =<>×÷/ لا تصير دليلًا، وسالب الدليل أضيق وأخفض من سالب العملية،
         وسهم الدليل ولانهايته متمركزان عموديًا فقاعهما أعلى من قاع
         الحروف الصغيرة */
      const lowered = glyphs.length > 1 && g.bounds.height <= 0.72 * maxH &&
        g.bounds.minY >= topRef + (r.char === "-" ? 0.5 : 0.38) * maxH &&
        g.bounds.maxY >= baseline -
          (r.char === "-" || r.char === "→" || r.char === "∞" ? 0.35 : 0.08) * maxH &&
        g.bounds.maxY <= baseline + 0.5 * maxH &&
        (r.char !== "-" || g.bounds.width <= 0.6 * maxH) &&
        /[0-9٠-٩A-Za-zسصعπθ+\-→∞]/.test(r.char || "");
      const token = { ...r, bounds: g.bounds, strokeCount: g.strokes.length,
        sortX: g.bounds.minX, lowered,
        /* أس مرتفع: أصغر من الأساس بوضوح وقاعه فوق خط الأساس بثلث الارتفاع؛
           رموز العمليات لا تصير أسًّا (المساواة قصيرة ووسطية) عدا سالب الأس */
        raised: !lowered && glyphs.length > 1 && g.bounds.height <= 0.72 * maxH &&
          g.bounds.maxY < baseline - 0.3 * maxH &&
          g.bounds.minY <= topRef + (r.char === "-" ? 0.5 : 0.38) * maxH &&
          /* سالب الأس أضيق بوضوح من سالب العملية العادي (نسبته ~0.53
             من أطول رمز ولو كان الأساس قصيرًا كـe، والعادي ~0.9) */
          (r.char !== "-" || g.bounds.width <= 0.68 * maxH) &&
          !/[=<>≤≥≠→+×÷/|!:;؛]/.test(r.char || "") };
      tokens.push(token); allGlyphs.push(token);
    }
    /* ∞ أساس قصير عريض (ارتفاعها ~نصف صندوقها) فأسّها الصغير المرتفع
       أطول منها نسبيًا ولا يجتاز حد 0.72؛ يُقاس بموضعه: قاعه فوق خط
       الأساس بثلث الارتفاع وقمته عند قمة السطر، فالرمز الكامل بعدها
       على خط الأساس (∞2) لا يُبتلع أسًّا */
    const byX = [...tokens].sort((a, c) => a.sortX - c.sortX);
    for (let i = 1; i < byX.length; i++) {
      const prev = byX[i - 1], t = byX[i];
      /* القياس على ارتفاع ∞ نفسها لا أطول رمز: رمز كامل بعدها
         (∞-1) يرفع maxH فيُدّعى سالبه أسًّا لو قيس عليه */
      const prevH = prev.bounds ? prev.bounds.height : maxH;
      if (prev.char === "∞" && !prev.raised && !prev.lowered &&
          !t.raised && !t.lowered && t.bounds &&
          t.bounds.height <= prevH &&
          t.bounds.maxY < baseline - 0.3 * prevH &&
          /* سالب الأس متمركز عموديًا فقمته أخفض من قمة الأس */
          t.bounds.minY <= topRef + (t.char === "-" ? 0.55 : 0.38) * prevH &&
          /* سالب أس ∞ أعرض نسبيًا لقصر الأساس؛ سالب العملية الكامل
             بعدها أعرض بكثير وقمته تحت حد الموضع أصلًا */
          (t.char !== "-" || t.bounds.width <= 0.95 * prevH) &&
          !/[=<>≤≥≠→+×÷/|!:;؛]/.test(t.char || ""))
        t.raised = true;
    }
    lines.push({ tokens, height: line.bounds.height,
      centerY: (line.bounds.minY + line.bounds.maxY) / 2 });
  }
  const compoundTokens = fractions.map(f => {
    const num = renderMixedSide(f.numerator, f.numeratorCompounds, options);
    const den = renderMixedSide(f.denominator, f.denominatorCompounds, options);
    allGlyphs.push(...num.glyphs, ...den.glyphs);
    return { char: `(${num.text || "؟"})/(${den.text || "؟"})`,
      confidence: (num.confidence + den.confidence) / 2, alternatives: [],
      bounds: f.bounds, sortX: f.barBounds.minX, fraction: true, raised: false,
      centerY: (f.barBounds.minY + f.barBounds.maxY) / 2,
      strokeCount: f.strokeCount };
  }).concat(restCompounds);
  for (const token of compoundTokens) {
    let target = null, best = Infinity;
    for (const l of lines) {
      const d = Math.abs(l.centerY - token.centerY);
      if (d < best) { best = d; target = l; }
    }
    if (target && best < Math.max(0.75 * target.height, 0.5 * token.bounds.height)) {
      target.tokens.push(token);
      /* أس وحده بعد كسر/جذر: لا أساس في سطر البقايا ليُقاس عليه، فيُقاس عليه */
      const after = target.tokens.filter(t => t !== token && t.sortX > token.sortX)
        .sort((a, c) => a.sortX - c.sortX)[0];
      if (after && after.bounds.height <= 0.62 * token.bounds.height &&
          after.bounds.maxY < token.centerY &&
          after.bounds.minY <= token.bounds.minY + 0.3 * token.bounds.height)
        after.raised = true;
      /* ودليل سفلي وحده بعد كسر/جذر يُقاس عليه بالمثل: صغير وقمته عند
         مركز المركّب أو تحته وقاعه لا يتجاوز قاعه بكثير */
      else if (after && after.bounds.height <= 0.62 * token.bounds.height &&
          after.bounds.minY >= token.centerY - 0.05 * token.bounds.height &&
          after.bounds.maxY <= token.bounds.maxY + 0.3 * token.bounds.height &&
          /[0-9٠-٩A-Za-zسصعπθ+\-→∞]/.test(after.char || ""))
        after.lowered = true;
    }
    else lines.push({ tokens: [token], centerY: token.centerY,
      height: token.bounds.height });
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
    /* كلمة عربية مرسومة حرفًا حرفًا منفصلًا: تُقبل فقط بمسافة قالب
       صغيرة بوضوح وأصغر من مسافة قراءة الرياضيات، فلا تسرق تعبيرًا
       رياضيًا (مسافتها العربية عليه أكبر بكثير) ولا حرفًا مفردًا */
    if (options.arabicWords !== false) {
      const arabic = recognizeArabicWord(strokes, options);
      const mathDistances = local.glyphs
        .map(g => g.distance).filter(d => d != null);
      const mathDistance = mathDistances.length
        ? mathDistances.reduce((a, d) => a + d, 0) / mathDistances.length
        : Infinity;
      if (arabic.glyphs.length >= 2 && !arabic.rawText.includes("؟") &&
          arabic.distance <= 0.052 && arabic.distance < mathDistance)
        return nativeError ? { ...arabic, nativeError } : arabic;
    }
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
  recognizeArabicWord, ARABIC_LETTER_TEMPLATES, ARABIC_MATH_WORDS,
  detectFractions, detectRadicals, detectAbsolutes,
  HandwritingSession, PREDICTION_DICTIONARY };

if (typeof module !== "undefined") module.exports = Handwriting;
if (typeof window !== "undefined") window.Handwriting = Handwriting;
