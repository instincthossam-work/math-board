"use strict";
/* مزايا السبورة: أشكال بأبعاد دقيقة + تفضيلات تثبيت الأدوات + ساعة إيقاف.
   منطق نقي قابل للاختبار، بلا اعتماديات. */

function featNum(v, fallback) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function featClamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* هندسة شكل بأبعاد محددة. الأبعاد بالسم، والمقياس بكسل لكل سم.
   يرجع نقاطًا حول المركز (0,0) ووسوم أبعاد جاهزة للعرض. */
function shapeGeometry(type, params = {}, pxPerCm = 40) {
  const scale = featClamp(featNum(pxPerCm, 40), 1, 400);
  const pos = (v, d) => Math.max(0.01, featNum(v, d));
  if (type === "circle") {
    const diameter = params.mode === "diameter";
    const rCm = diameter ? pos(params.diameter, 10) / 2 : pos(params.radius, 5);
    return { type, radiusPx: rCm * scale, radiusCm: rCm,
      labels: [{ text: diameter ? `القطر = ${2 * rCm} سم` : `نصف القطر = ${rCm} سم`, dx: 0, dy: -rCm * scale - 18 }] };
  }
  if (type === "rect" || type === "square") {
    const wCm = pos(params.width, 10), hCm = type === "square" ? wCm : pos(params.height, 6);
    const w = wCm * scale, h = hCm * scale;
    return { type, widthPx: w, heightPx: h,
      points: [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }],
      labels: [{ text: `${wCm} سم`, dx: 0, dy: -h / 2 - 16 }, { text: `${hCm} سم`, dx: w / 2 + 52, dy: 0 }] };
  }
  if (type === "triangle") {
    const bCm = pos(params.base, 10), hCm = pos(params.height, 7);
    const b = bCm * scale, h = hCm * scale;
    return { type, widthPx: b, heightPx: h,
      points: [{ x: 0, y: -h / 2 }, { x: -b / 2, y: h / 2 }, { x: b / 2, y: h / 2 }],
      labels: [{ text: `القاعدة = ${bCm} سم`, dx: 0, dy: h / 2 + 34 },
        { text: `الارتفاع = ${hCm} سم`, dx: b / 2 + 66, dy: 0 }] };
  }
  if (type === "line") {
    const lCm = pos(params.length, 10), ang = featNum(params.angle, 0) * Math.PI / 180;
    const half = lCm * scale / 2;
    const dx = Math.cos(ang) * half, dy = -Math.sin(ang) * half;
    return { type, lengthPx: lCm * scale, angleDeg: featNum(params.angle, 0),
      points: [{ x: -dx, y: -dy }, { x: dx, y: dy }],
      labels: [{ text: `${lCm} سم · ${featNum(params.angle, 0)}°`, dx: 0, dy: -22 }] };
  }
  if (type === "polygon") {
    const sides = Math.round(featClamp(featNum(params.sides, 5), 3, 24));
    const rCm = pos(params.radius, 5), r = rCm * scale, points = [];
    for (let i = 0; i < sides; i++) {
      const a = -Math.PI / 2 + i * 2 * Math.PI / sides;
      points.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    return { type, sides, radiusPx: r, radiusCm: rCm, points,
      labels: [{ text: `${sides} أضلاع · نصف القطر = ${rCm} سم`, dx: 0, dy: -r - 18 }] };
  }
  throw new Error(`شكل غير معروف: ${type}`);
}

/* تفضيلات تثبيت الأدوات في الشريط الأساسي */
const DEFAULT_PINNED = ["pen", "clear", "eraser", "handwriting", "shapes", "timer", "record", "camera"];
function normalizePinned(list, validIds) {
  const valid = new Set(validIds || []);
  const out = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (typeof id === "string" && (!valid.size || valid.has(id)) && !out.includes(id)) out.push(id);
  }
  return out.slice(0, 12);
}
function togglePinned(list, id, validIds) {
  const cur = normalizePinned(list, validIds);
  return cur.includes(id) ? cur.filter(x => x !== id) : normalizePinned([...cur, id], validIds);
}
function parsePinned(raw, validIds) {
  try {
    const data = JSON.parse(raw);
    if (Array.isArray(data)) return normalizePinned(data, validIds);
  } catch { /* يسقط للافتراضي */ }
  return normalizePinned(DEFAULT_PINNED, validIds);
}
function serializePinned(list, validIds) { return JSON.stringify(normalizePinned(list, validIds)); }

/* ساعة إيقاف: زمن منقضٍ مع إيقاف مؤقت واستئناف */
function stopwatchElapsed(state, nowMs) {
  if (!state) return 0;
  const base = Math.max(0, featNum(state.accumulatedMs, 0));
  if (!state.runningSince) return base;
  return base + Math.max(0, featNum(nowMs, 0) - state.runningSince);
}
function formatStopwatch(ms) {
  const total = Math.max(0, Math.floor(featNum(ms, 0) / 100));
  const tenths = total % 10, s = Math.floor(total / 10) % 60,
    m = Math.floor(total / 600) % 60, h = Math.floor(total / 36000);
  const mm = String(m).padStart(2, "0"), ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}.${tenths}` : `${mm}:${ss}.${tenths}`;
}

const BoardFeatures = { shapeGeometry, DEFAULT_PINNED, normalizePinned, togglePinned,
  parsePinned, serializePinned, stopwatchElapsed, formatStopwatch };
if (typeof module !== "undefined") module.exports = BoardFeatures;
if (typeof window !== "undefined") window.BoardFeatures = BoardFeatures;

/* ---------- أدوات تدريس: منطق نقي ---------- */
function gcd(a, b) { a = Math.abs(Math.round(a)); b = Math.abs(Math.round(b));
  while (b) { const t = a % b; a = b; b = t; } return a || 1; }
function simplifyFraction(num, den) {
  num = Math.round(featNum(num, 0)); den = Math.round(featNum(den, 1));
  if (!den) throw new Error("المقام لا يمكن أن يكون صفرًا");
  if (den < 0) { den = -den; num = -num; }
  const g = gcd(num, den);
  return { num: num / g, den: den / g, value: num / den };
}
function statsSummary(values) {
  const xs = (values || []).map(v => Number(v)).filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) throw new Error("اكتب أرقامًا أولًا");
  const sum = xs.reduce((a, b) => a + b, 0);
  const mid = Math.floor(xs.length / 2);
  const median = xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
  const counts = new Map();
  xs.forEach(x => counts.set(x, (counts.get(x) || 0) + 1));
  const maxCount = Math.max(...counts.values());
  const modes = [...counts.entries()].filter(([, c]) => c === maxCount).map(([v]) => v);
  return { count: xs.length, sum, mean: sum / xs.length, median,
    mode: maxCount > 1 ? modes : [], min: xs[0], max: xs[xs.length - 1],
    range: xs[xs.length - 1] - xs[0] };
}
function placeValueParts(n) {
  n = Math.abs(Math.round(featNum(n, 0)));
  const names = ["آحاد", "عشرات", "مئات", "آلاف", "عشرات الآلاف", "مئات الآلاف", "ملايين"];
  const digits = String(n).split("").reverse().map(Number);
  return digits.map((d, i) => ({ digit: d, place: names[i] || `10^${i}`,
    value: d * 10 ** i })).reverse();
}
function balanceCompare(left, right) {
  const l = (left || []).reduce((a, b) => a + featNum(b, 0), 0);
  const r = (right || []).reduce((a, b) => a + featNum(b, 0), 0);
  return { left: l, right: r, tilt: l === r ? 0 : l > r ? -1 : 1,
    sign: l === r ? "=" : l > r ? ">" : "<" };
}
function clockAngles(hours, minutes) {
  const h = ((Math.round(featNum(hours, 0)) % 12) + 12) % 12;
  const m = ((Math.round(featNum(minutes, 0)) % 60) + 60) % 60;
  return { hourDeg: h * 30 + m * 0.5, minuteDeg: m * 6,
    digital: `${h === 0 ? 12 : h}:${String(m).padStart(2, "0")}` };
}
function spinnerPick(items, randomValue) {
  const list = (items || []).map(s => String(s).trim()).filter(Boolean);
  if (!list.length) throw new Error("اكتب عناصر العجلة أولًا");
  const r = featClamp(featNum(randomValue, Math.random()), 0, 0.999999);
  const index = Math.floor(r * list.length);
  return { index, item: list[index], segmentDeg: 360 / list.length };
}
function tableGeometry(rows, cols, cellW = 150, cellH = 64) {
  rows = Math.round(featClamp(featNum(rows, 3), 1, 20));
  cols = Math.round(featClamp(featNum(cols, 3), 1, 12));
  return { rows, cols, width: cols * cellW, height: rows * cellH, cellW, cellH };
}
Object.assign(BoardFeatures, { gcd, simplifyFraction, statsSummary, placeValueParts,
  balanceCompare, clockAngles, spinnerPick, tableGeometry });

/* تخطيط تركيب التسجيل: مواضع العناصر المرئية داخل إطار الفيديو */
function compositeLayout(frameW, frameH, overlays = {}) {
  const W = Math.max(320, featNum(frameW, 1600)), H = Math.max(240, featNum(frameH, 1000));
  const clampRect = r => {
    const w = featClamp(featNum(r.w, 300), 80, W), h = featClamp(featNum(r.h, 200), 60, H);
    return { x: featClamp(featNum(r.x, 0), 0, W - w), y: featClamp(featNum(r.y, 0), 0, H - h), w, h };
  };
  const out = { board: { x: 0, y: 0, w: W, h: H } };
  if (overlays.camera) out.camera = clampRect(overlays.camera);
  if (overlays.calculator) out.calculator = clampRect(overlays.calculator);
  if (overlays.timer) out.timer = clampRect({ w: 240, h: 64, ...overlays.timer });
  return out;
}
Object.assign(BoardFeatures, { compositeLayout });

/* أنواع السبورة: خلفية وحبر وشبكة، تُحفظ وتظهر في التسجيل والتصدير لأنها تُرسم على الكانفس */
const BOARD_TYPES = [
  { id: "white", label: "⚪ بيضاء", bg: "#ffffff", ink: "#172554", line: "#e0e7ff", pattern: "none" },
  { id: "black", label: "⚫ سوداء", bg: "#111827", ink: "#f8fafc", line: "rgba(248,250,252,.22)", pattern: "none" },
  { id: "green", label: "🟢 خضراء", bg: "#14532d", ink: "#fefce8", line: "rgba(254,252,232,.22)", pattern: "none" },
  { id: "grid", label: "▦ شبكية", bg: "#ffffff", ink: "#172554", line: "#c7d2fe", pattern: "grid" },
  { id: "lined", label: "☰ مسطرة", bg: "#fffbeb", ink: "#172554", line: "#93c5fd", pattern: "lined" },
  { id: "dots", label: "⠿ منقطة", bg: "#ffffff", ink: "#172554", line: "#818cf8", pattern: "dots" },
  { id: "music", label: "🎼 موسيقية", bg: "#fffdf5", ink: "#172554", line: "#64748b", pattern: "music" },
  { id: "axes", label: "✚ محاور", bg: "#ffffff", ink: "#172554", line: "#c7d2fe", pattern: "axes" },
  { id: "cream", label: "📜 كريمي مسطر", bg: "#fef3c7", ink: "#451a03", line: "#d97706", pattern: "lined" },
  { id: "sky", label: "☁️ سماوي شبكي", bg: "#e0f2fe", ink: "#0c4a6e", line: "#7dd3fc", pattern: "grid" },
  { id: "mint", label: "🌿 نعناعي منقط", bg: "#d1fae5", ink: "#064e3b", line: "#34d399", pattern: "dots" },
  { id: "navy", label: "🌌 كحلي محاور", bg: "#172554", ink: "#eff6ff", line: "rgba(239,246,255,.25)", pattern: "axes" },
  { id: "sand", label: "🏜️ رملي", bg: "#f5e6c8", ink: "#451a03", line: "#d6b25e", pattern: "none" },
  { id: "lavender", label: "💜 لافندر شبكي", bg: "#ede9fe", ink: "#4c1d95", line: "#c4b5fd", pattern: "grid" },
];
function boardType(id) { return BOARD_TYPES.find(t => t.id === id) || BOARD_TYPES[3]; }
function ensureClearPinned(list, validIds) {
  const cur = normalizePinned(list, validIds).filter(id => id !== "clear");
  const at = cur.indexOf("pen");
  cur.splice(at >= 0 ? at + 1 : 0, 0, "clear");
  return normalizePinned(cur, validIds);
}
function clampZoom(z) { return featClamp(featNum(z, 1), 0.5, 3); }
function normalizeCrop(a, b, W, H) {
  const x = featClamp(Math.min(a.x, b.x), 0, W), y = featClamp(Math.min(a.y, b.y), 0, H);
  const x2 = featClamp(Math.max(a.x, b.x), 0, W), y2 = featClamp(Math.max(a.y, b.y), 0, H);
  return { x: Math.round(x), y: Math.round(y),
    w: Math.max(1, Math.round(x2 - x)), h: Math.max(1, Math.round(y2 - y)) };
}
const PAGE_PRESETS = {
  "16x10": { label: "16:10", w: 1600, h: 1000 },
  "16x9": { label: "16:9", w: 1600, h: 900 },
  "4x3": { label: "4:3", w: 1440, h: 1080 },
  "a4": { label: "A4 بورتريه", w: 1000, h: 1414 },
  "square": { label: "مربع", w: 1200, h: 1200 },
};
function formatBytes(n) {
  n = Math.max(0, featNum(n, 0));
  if (n < 1024) return `${Math.round(n)} بايت`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} كيلوبايت`;
  return `${(n / 1048576).toFixed(1)} ميجا`;
}
Object.assign(BoardFeatures, { BOARD_TYPES, boardType, ensureClearPinned,
  clampZoom, normalizeCrop, PAGE_PRESETS, formatBytes });
