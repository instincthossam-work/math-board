"use strict";
// Optional real Chromium regression: NODE_PATH=<Playwright module parent> PLAYWRIGHT_CHROMIUM_EXECUTABLE=<Chromium binary> node tests/browser-studio-smoke.cjs
const {chromium}=require("playwright"), assert=require("node:assert/strict"), http=require("node:http"), fs=require("node:fs"), path=require("node:path");
const root=path.resolve(__dirname,"..");
const server=http.createServer((req,res)=>{
  const file=path.resolve(root,"."+new URL(req.url,"http://localhost").pathname.replace(/^\/$/,"/index.html"));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  const types={".html":"text/html; charset=UTF-8",".js":"application/javascript; charset=UTF-8",".css":"text/css; charset=UTF-8"};
  res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream"});fs.createReadStream(file).pipe(res);
});
(async()=>{
 const external=process.env.MATHBOARD_BASE_URL;
 if(!external) await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve)});
 const target=new URL(external||"http://127.0.0.1:"+server.address().port);
 assert.ok(["http:","https:"].includes(target.protocol)&&["127.0.0.1","localhost","[::1]"].includes(target.hostname)&&target.pathname==="/"&&!target.username&&!target.password&&!target.search&&!target.hash,"Smoke target must be a local web-server origin");
 const url=target.origin;
 const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
 const setup=async options=>{const page=await browser.newPage(options),errors=[];page.on("pageerror",e=>errors.push(e.message));await page.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());await page.goto(url);await page.locator("#studioDock").waitFor();return {page,errors}};
 const shot=async(page,name)=>{if(process.env.STUDIO_SCREENSHOTS) await page.screenshot({path:path.join(process.env.STUDIO_SCREENSHOTS,name+".png")})};
 try {
  const {page,errors}=await setup({viewport:{width:1440,height:900}});
  const btn=sel=>page.locator(sel);
  const board=btn("#board");
  const pixel=()=>board.evaluate(c=>c.toDataURL());
  const tool=key=>btn('[data-studio-tool="'+key+'"]');
  assert.equal(await tool("pen").getAttribute("aria-pressed"),"true");
  const rect=await board.boundingBox();assert.ok(rect.width>900&&rect.height>500,JSON.stringify(rect));
  await shot(page,"studio-desktop-empty");
  // Actual pointer drawing and exact undo/redo identity.
  const blank=await pixel();await page.mouse.move(rect.x+rect.width*.24,rect.y+rect.height*.28);
  await page.mouse.down();await page.mouse.move(rect.x+rect.width*.56,rect.y+rect.height*.39,{steps:12});await page.mouse.up();await page.waitForTimeout(140);
  const ink=await pixel();assert.notEqual(ink,blank);
  await btn('[data-studio-action="undoBtn"]').click();await page.waitForTimeout(90);assert.equal(await pixel(),blank);
  await btn('[data-studio-action="redoBtn"]').click();await page.waitForTimeout(90);assert.equal(await pixel(),ink);
  await tool("eraser").click();await page.waitForTimeout(30);assert.equal(await tool("eraser").getAttribute("aria-pressed"),"true");
  await tool("handwriting").click();await page.waitForTimeout(30);assert.equal(await tool("handwriting").getAttribute("aria-pressed"),"true");
  await tool("rect").click();const b=await board.boundingBox();
  await page.mouse.move(b.x+b.width*.17,b.y+b.height*.44);await page.mouse.down();await page.mouse.move(b.x+b.width*.37,b.y+b.height*.71,{steps:8});await page.mouse.up();
  await page.waitForTimeout(100);
  await btn(".quick-swatch").nth(2).click();await page.waitForTimeout(30);assert.equal(await btn(".quick-swatch").nth(2).getAttribute("aria-pressed"),"true");
  await btn("#quickWidth").fill("13");await page.waitForTimeout(30);assert.equal(await btn("#width").inputValue(),"13");assert.equal(await btn("#studioWidthValue").innerText(),"13");
  await tool("highlighter").click();await page.mouse.move(b.x+b.width*.49,b.y+b.height*.51);await page.mouse.down();await page.mouse.move(b.x+b.width*.75,b.y+b.height*.51,{steps:8});await page.mouse.up();
  await page.waitForTimeout(100);await shot(page,"studio-desktop-ink");
  // Drawer: search preserves Muse behavior and adds English + Arabic controls without buttons.
  await btn("#featuresBtn").click();assert.equal(await btn("#featuresBtn").getAttribute("aria-expanded"),"true");
  await shot(page,"studio-drawer");
  await btn("#drawerSearch").fill("calculator");assert.ok(await btn('[data-panel="calcPanel"]').isVisible());
  await btn("#drawerSearch").fill("thickness");assert.ok(await btn("#width").isVisible());
  await btn("#drawerSearch").fill("سماكة");assert.ok(await btn("#width").isVisible());
  await btn("#drawerSearch").fill("not-a-tool");assert.ok(await btn("#drawerEmpty").isVisible());
  await btn("#drawerSearch").fill("eraser");await btn('[data-tool="eraser"]').click();await page.waitForTimeout(30);
  assert.ok(await btn("#featuresDrawer").isHidden());assert.equal(await btn("#featuresBtn").getAttribute("aria-expanded"),"false");
  assert.equal(await tool("eraser").getAttribute("aria-pressed"),"true");
  await btn("#addPage").click();await page.waitForTimeout(100);assert.equal(await btn("#studioPageCount").innerText(),"2 / 2");
  await btn("#prevPage").click();await page.waitForTimeout(100);assert.equal(await btn("#studioPageCount").innerText(),"1 / 2");
  assert.equal(await btn("#pageTabs [aria-current=page]").count(),1);
  await btn("#dupPage").click();await page.waitForTimeout(100);assert.equal(await btn("#studioPageCount").innerText(),"2 / 3");
  await btn("#studioTheme").click();assert.ok(await page.locator("body").evaluate(el=>el.classList.contains("studio-dark")));
  await shot(page,"studio-dark");await page.reload();assert.ok(await page.locator("body").evaluate(el=>el.classList.contains("studio-dark")));
  // Portrait/page-size changes fit the workspace, not an assumed aspect ratio.
  await btn("#featuresBtn").click();await btn("#drawerSearch").fill("");await btn("#pagePreset").selectOption("a4");await page.waitForTimeout(200);
  let fit=await board.boundingBox(),wrap=await btn("#boardWrap").boundingBox();
  assert.ok(fit.height<=wrap.height&&fit.width<fit.height,JSON.stringify({fit,wrap}));
  await btn("#drawerClose").click();await btn('[data-studio-action="presentBtn"]').click();assert.ok(await btn("#studioDock").isHidden());await page.keyboard.press("Escape");assert.ok(await btn("#studioDock").isVisible());
  assert.deepEqual(errors,[]);
  await page.close();
  const mobile=await setup({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  const m=mobile.page;
  assert.ok(await m.locator("#featuresBtn").isVisible());assert.ok(await m.locator("#studioDock").isVisible());
  assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth),390);
  const mboard=await m.locator("#board").boundingBox();assert.ok(mboard.width>340);
  await shot(m,"studio-mobile");
  await m.locator("#featuresBtn").tap();await m.locator("#drawerSearch").fill("pen");assert.ok(await m.locator('[data-tool="pen"]').isVisible());
  await shot(m,"studio-mobile-drawer");
  await m.locator('[data-tool="pen"]').tap();assert.ok(await m.locator("#featuresDrawer").isHidden());
  await m.locator("#addPage").tap();assert.equal(await m.locator("#studioPageCount").innerText(),"2 / 2");
  assert.deepEqual(mobile.errors,[]);
  console.log("TeachBoard Studio real Chromium: desktop + touch, drawing, undo/redo, dock and drawer, colors/width, page tabs, portrait fit, dark mode and presentation passed.");
 }finally{await browser.close();if(server.listening)server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
