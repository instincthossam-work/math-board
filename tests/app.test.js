const assert = require("node:assert");
const fs = require("node:fs");
const { PALETTE, clampWidth, createPage, serializeState, parseState } = require("../app.js");

assert.equal(PALETTE.length, 8);
assert.equal(clampWidth(0), 1);
assert.equal(clampWidth(99), 30);
assert.deepEqual(createPage(), { image: null, undo: [], redo: [] });
const raw = serializeState([{ image: "data:image/png;base64,x" }, { image: null }], 1);
const parsed = parseState(raw);
assert.equal(parsed.pages.length, 2);
assert.equal(parsed.current, 1);
assert.equal(parseState("not json"), null);

const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
for (const feature of ["pen", "eraser", "line", "rect", "circle", "triangle", "text", "exportBtn", "addPage", "undoBtn"]) {
  assert.ok(html.includes(feature), `missing ${feature}`);
}
console.log("math-board tests: 12 passed");
