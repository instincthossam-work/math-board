"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),path=require("node:path");
const root=path.dirname(__dirname),read=n=>fs.readFileSync(path.join(root,n),"utf8");
const html=read("index.html"),css=read("studio.css"),js=read("studio.js"),docker=read("Dockerfile");
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
assert.equal(ids.length,new Set(ids).size,"No duplicate HTML ID");
for(const id of ["board","featuresDrawer","drawerSearch","drawerClose","pinnedBar","quickColors","quickWidth","studioDock","studioPageCount","studioTheme","recordPanel","cameraPanel","calcFloat","handwritingPanel","pageTabs","saveState","status"])assert.ok(ids.includes(id),id);
for(const tool of ["pen","eraser","highlighter","handwriting","text","rect","lasso","pan"]){
  assert.ok(html.includes('data-tool="'+tool+'"'),tool);
  assert.ok(html.includes('data-studio-tool="'+tool+'"'),tool);
}
assert.ok(html.indexOf('src="studio.js"')>html.indexOf('src="app.js"'),"Studio delegates after original app initializes");
assert.ok(html.includes('href="studio.css"'));assert.ok(docker.includes("studio.css")&&docker.includes("studio.js"));
assert.ok(css.includes("body.present .studio-dock-area"));assert.ok(js.includes("original.click()"));
console.log("studio contract checks passed");
