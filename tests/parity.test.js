const assert = require("assert");
const P = require("../parity.js");
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const a = P.createObject("sticky", 10, 20, 200, 100, { id: "a", text: "ملاحظة" });
ok(a.kind === "sticky" && a.text === "ملاحظة", "create");
ok(P.moveObject(a, 5000, -50).x === 1400, "move clamp x");
ok(P.moveObject(a, 0, -50).y === 0, "move clamp y");
ok(P.resizeObject(a, 5, 99999).w === 20 && P.resizeObject(a, 5, 99999).h === 4000, "resize clamp");
const b = P.createObject("text", 0, 0, 100, 50, { id: "b", z: 1 });
ok(P.hitTest([a, b], 15, 25).id === "b", "hit topmost");
ok(P.reorder([a, b], "a", 1)[1].id === "a", "reorder up");
ok(P.reorder([a, b], "b", 1)[1].id === "b", "reorder edge");
const lesson = P.serializeLesson({ title: "درس", current: 1,
  sections: [{ title: "مقدمة", page: 0 }],
  pages: [{ name: "أ", background: "navy", image: "data:x", objects: [a] }, { image: null }] });
const parsed = P.parseLesson(lesson);
ok(parsed.version === 3 && parsed.title === "درس" && parsed.current === 1, "v3 roundtrip");
ok(parsed.pages[0].background === "navy" && parsed.pages[0].objects[0].id === "a", "v3 page/objects");
ok(parsed.sections[0].title === "مقدمة", "sections");
const v2 = P.parseLesson(JSON.stringify({ app: "math-board", version: 2, pages: ["data:y", null], current: 5 }));
ok(v2.pages.length === 2 && v2.current === 1 && v2.pages[0].image === "data:y", "v2 compat");
assert.throws(() => P.parseLesson("{}")); n++;
assert.throws(() => P.parseLesson(JSON.stringify({ app: "math-board", pages: Array(201).fill(null) }))); n++;
console.log(`parity tests: ${n} passed`);
