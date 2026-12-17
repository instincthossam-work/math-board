"use strict";
const STORAGE_KEY = "math-board-v1";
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
if (typeof module !== "undefined") module.exports = { PALETTE, clampWidth, createPage, serializeState, parseState };

if (typeof document !== "undefined") {
  const canvas = document.getElementById("board");
  const ctx = canvas.getContext("2d");
  let tool = "pen", color = PALETTE[0], width = 4, drawing = false, start = null, snapshot = null;
  let pages = [createPage()], current = 0;
  const $ = id => document.getElementById(id);

  function drawGrid() {
    if (!$("grid").checked) return;
    ctx.save(); ctx.strokeStyle = "#e0e7ff"; ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
    for (let y = 0; y <= canvas.height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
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
    catch { $("saveState").textContent = "تعذر الحفظ المحلي (المساحة ممتلئة)"; }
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
  function undo() { const p = pages[current]; if (!p.undo.length) return; p.redo.push(canvas.toDataURL()); restore(p.undo.pop()); }
  function redo() { const p = pages[current]; if (!p.redo.length) return; p.undo.push(canvas.toDataURL()); restore(p.redo.pop()); }
  function pos(event) {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) * canvas.width / r.width, y: (event.clientY - r.top) * canvas.height / r.height };
  }
  function style() { ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.lineJoin = "round"; }
  function shape(a, b) {
    style(); ctx.beginPath();
    if (tool === "line") { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    if (tool === "rect") ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    if (tool === "circle") ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    if (tool === "triangle") { ctx.moveTo((a.x + b.x) / 2, a.y); ctx.lineTo(a.x, b.y); ctx.lineTo(b.x, b.y); ctx.closePath(); }
    if ($("fill").checked && tool !== "line") ctx.fill(); else ctx.stroke();
  }
  canvas.addEventListener("pointerdown", event => {
    const p = pos(event);
    if (tool === "text") {
      const text = prompt("اكتب النص أو المعادلة:");
      if (!text) return;
      pushHistory(); style(); ctx.font = `${Math.max(24, width * 7)}px system-ui`; ctx.fillText(text, p.x, p.y); save(); return;
    }
    pushHistory(); drawing = true; start = p; snapshot = canvas.toDataURL();
    canvas.setPointerCapture(event.pointerId); style(); ctx.beginPath(); ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drawing) return;
    const p = pos(event);
    if (tool === "pen" || tool === "eraser") {
      ctx.strokeStyle = tool === "eraser" ? "#fff" : color;
      ctx.lineWidth = tool === "eraser" ? width * 5 : width;
      ctx.lineTo(p.x, p.y); ctx.stroke();
    } else {
      const img = new Image();
      img.onload = () => { blank(); ctx.drawImage(img, 0, 0); shape(start, p); };
      img.src = snapshot;
    }
  });
  function endDraw() { if (!drawing) return; drawing = false; save(); }
  canvas.addEventListener("pointerup", endDraw);
  canvas.addEventListener("pointercancel", endDraw);

  $("tools").addEventListener("click", e => {
    const btn = e.target.closest("[data-tool]"); if (!btn) return;
    tool = btn.dataset.tool;
    document.querySelectorAll("[data-tool]").forEach(b => b.classList.toggle("active", b === btn));
  });
  const colors = $("colors");
  PALETTE.forEach((c, i) => {
    const b = document.createElement("button");
    b.className = "swatch" + (i === 0 ? " active" : ""); b.style.background = c; b.title = c;
    b.onclick = () => { color = c; $("customColor").value = c; document.querySelectorAll(".swatch").forEach(x => x.classList.toggle("active", x === b)); };
    colors.appendChild(b);
  });
  $("customColor").oninput = e => { color = e.target.value; };
  $("width").oninput = e => { width = clampWidth(e.target.value); $("widthValue").textContent = width; };
  $("grid").onchange = () => { const img = canvas.toDataURL(); restore(img); };
  $("undoBtn").onclick = undo; $("redoBtn").onclick = redo;
  $("clearBtn").onclick = () => { if (confirm("مسح الصفحة الحالية؟")) { pushHistory(); blank(); save(); } };
  $("exportBtn").onclick = () => {
    const a = document.createElement("a");
    a.download = `math-board-page-${current + 1}.png`; a.href = canvas.toDataURL("image/png"); a.click();
  };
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
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
  });

  const restored = parseState(localStorage.getItem(STORAGE_KEY));
  if (restored) { pages = restored.pages; current = restored.current; }
  renderPage();
}
