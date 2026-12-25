/* TeachBoard parity slice (original code): lesson-file v3 metadata/sections
   and an editable-object model, selectively restoring rich-base concepts
   (native lesson files, sections, editable objects) without copying code. */
"use strict";
const Parity = (() => {
  const num = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const text = (v, max = 200) => String(v == null ? "" : v).slice(0, max);

  function createObject(kind, x, y, w, h, payload = {}) {
    return { id: text(payload.id || `obj-${Math.abs(Math.round(num(x) * 31 + num(y) * 17 + num(w)))}-${kind}`, 80),
      kind: text(kind || "note", 40), x: num(x), y: num(y),
      w: clamp(num(w, 200), 20, 4000), h: clamp(num(h, 120), 20, 4000),
      z: Math.round(num(payload.z, 0)), text: text(payload.text, 2000),
      color: text(payload.color || "#fef08a", 32) };
  }
  function moveObject(o, dx, dy, bounds = {}) {
    const W = num(bounds.w, 1600), H = num(bounds.h, 1000);
    return { ...o, x: clamp(num(o.x) + num(dx), 0, Math.max(0, W - num(o.w))),
      y: clamp(num(o.y) + num(dy), 0, Math.max(0, H - num(o.h))) };
  }
  function resizeObject(o, w, h) {
    return { ...o, w: clamp(num(w, o.w), 20, 4000), h: clamp(num(h, o.h), 20, 4000) };
  }
  function reorder(objects, id, dir) {
    const list = [...objects].sort((a, b) => num(a.z) - num(b.z));
    const i = list.findIndex(o => o.id === id);
    const j = i + (dir > 0 ? 1 : -1);
    if (i < 0 || j < 0 || j >= list.length) return list;
    [list[i], list[j]] = [list[j], list[i]];
    return list.map((o, k) => ({ ...o, z: k }));
  }
  function hitTest(objects, x, y) {
    return [...objects].sort((a, b) => num(b.z) - num(a.z))
      .find(o => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h) || null;
  }

  function serializeLesson({ title = "", pages = [], current = 0, sections = [] } = {}) {
    return JSON.stringify({ app: "math-board", version: 3, kind: "lesson",
      title: text(title, 200), exportedAt: new Date().toISOString(),
      current: clamp(Math.round(num(current)), 0, Math.max(0, pages.length - 1)),
      sections: sections.slice(0, 100).map(s => ({ title: text(s.title, 200),
        page: clamp(Math.round(num(s.page)), 0, Math.max(0, pages.length - 1)) })),
      pages: pages.slice(0, 200).map((p, i) => ({ name: text(p.name || `صفحة ${i + 1}`, 200),
        background: text(p.background || "grid", 40),
        image: typeof p.image === "string" ? p.image : null,
        objects: (p.objects || []).slice(0, 500).map(o => createObject(o.kind, o.x, o.y, o.w, o.h, o)) })) }, null, 2);
  }
  function parseLesson(json) {
    const data = typeof json === "string" ? JSON.parse(json) : json;
    if (!data || data.app !== "math-board" || !Array.isArray(data.pages) || !data.pages.length)
      throw new Error("ملف درس غير صالح");
    if (data.pages.length > 200) throw new Error("عدد الصفحات أكبر من الحد المسموح (200)");
    const pages = data.pages.map((p, i) => {
      if (typeof p === "string" || p == null) // v2 raster page
        return { name: `صفحة ${i + 1}`, background: "grid", image: typeof p === "string" ? p : null, objects: [] };
      if (p.image != null && typeof p.image !== "string") throw new Error("صفحة تالفة داخل ملف الدرس");
      return { name: text(p.name || `صفحة ${i + 1}`, 200), background: text(p.background || "grid", 40),
        image: p.image || null,
        objects: (Array.isArray(p.objects) ? p.objects : []).slice(0, 500)
          .map(o => createObject(o.kind, o.x, o.y, o.w, o.h, o)) };
    });
    return { title: text(data.title, 200), version: num(data.version, 2), pages,
      current: clamp(Math.round(num(data.current)), 0, pages.length - 1),
      sections: (Array.isArray(data.sections) ? data.sections : []).slice(0, 100)
        .map(s => ({ title: text(s.title, 200), page: clamp(Math.round(num(s.page)), 0, pages.length - 1) })) };
  }
  return { createObject, moveObject, resizeObject, reorder, hitTest, serializeLesson, parseLesson };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Parity;
