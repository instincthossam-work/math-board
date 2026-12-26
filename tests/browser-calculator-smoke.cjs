"use strict";
// Optional real-browser regression. Install Playwright locally or supply a Chromium executable.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const MIME = { ".html":"text/html; charset=UTF-8", ".js":"application/javascript; charset=UTF-8", ".css":"text/css; charset=UTF-8" };
const server = http.createServer((req,res)=>{
  let pathname = new URL(req.url,"http://localhost").pathname;
  if (pathname === "/") pathname = "/index.html";
  const file=path.join(root,pathname);
  if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end(); return;
  }
  res.writeHead(200,{"Content-Type":MIME[path.extname(file)]||"application/octet-stream"});
  fs.createReadStream(file).pipe(res);
});
function eq(got,want,msg){assert.equal(got,want,msg);}
(async()=>{
  const external=process.env.MATHBOARD_BASE_URL;
  if (!external) await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const target=new URL(external||`http://127.0.0.1:${server.address().port}`);
  assert.ok(["http:","https:"].includes(target.protocol)&&["127.0.0.1","localhost","[::1]"].includes(target.hostname)&&target.pathname==="/"&&!target.username&&!target.password&&!target.search&&!target.hash,"Smoke target must be a local web-server origin");
  const url=target.origin;
  const sameOrigin=request=>new URL(request.url()).origin===url;
  const assets=["/","/styles.css","/app.js","/handwriting.js","/features.js","/calculator.js","/calculator-extended.js","/calculator-exact.js","/vendor/nerdamer/nerdamer-2.1.0.js"];
  for (const asset of assets) {
    const response=await fetch(url+asset,{redirect:"error"});
    assert.equal(response.status,200,`HTTP asset check failed: ${asset}`);
    if(asset.endsWith(".js")) assert.match(response.headers.get("content-type")||"",/(javascript|ecmascript)/i,`Incorrect JavaScript content type: ${asset}`);
    await response.arrayBuffer();
  }
  console.log(`HTTP assets: ${assets.length} passed (${external?"external local server":"checkout server"})`);
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined;
  const browser=await chromium.launch({headless:true,executablePath,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:820}});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    // All third-party CDNs blocked; calculator and exact worker must still run.
    await page.route("**/*",route=>sameOrigin(route.request()) ? route.continue():route.abort());
    await page.goto(url);
    await page.locator("#featuresBtn").click();
    // Muse drawer: searchable controls, empty-state, close keyboard, and responsive layout.
    const search=page.locator("#drawerSearch");
    assert.equal(await search.evaluate(el=>document.activeElement===el),true);
    await search.fill("حاسبة");
    assert.equal(await page.getByRole("button",{name:"🧮 حاسبة ورسم",exact:true}).isVisible(),true);
    await search.fill("no-match-123");
    assert.equal(await page.locator("#drawerEmpty").isVisible(),true);
    await search.fill("");
    assert.equal(await page.locator("#drawerEmpty").isVisible(),false);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#featuresDrawer").isVisible(),false);
    assert.equal(await page.locator("#featuresBtn").getAttribute("aria-expanded"),"false");
    await page.locator("#featuresBtn").click();
    await page.setViewportSize({width:500,height:800});
    assert.equal(await page.locator(".drawer-grid").evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).length),1);
    await page.setViewportSize({width:1280,height:820});
    await page.getByRole("button",{name:"🧮 حاسبة ورسم",exact:true}).press("Enter");
    await page.locator("#calcOpenBtn").press("Enter");
    const val=()=>page.locator("#calcFloatResult").innerText();
    const mode=key=>page.locator("#calcMode").selectOption(key);
    const read=()=>page.locator("#calcModeOut").innerText();
    await page.locator("#calcFloatInput").fill("sin(30)");
    await page.locator("#calcFloatInput").press("Enter");
    eq(await val(),"= 0.5","floating keyboard input");
    eq(await page.locator("#calcInput").inputValue(),"sin(30)","sidebar synchronization");
    assert.ok((await page.locator("#calcNatural").innerHTML()).length>0);
    assert.ok(await page.locator("#calcConstSel option").count()>25);
    await page.locator("#calcFracBtn").click();
    assert.match(await val(),/1\/2/);
    for (const [expr, result] of [["5!","= 120"],["5!!","= 15"],["0!!","= 1"],["(-1)!!","= 1"],["5!!^2","= 225"]]) {
      await page.locator("#calcFloatInput").fill(expr);
      await page.locator("#calcFloatInput").press("Enter"); eq(await val(),result,expr);
    }
    await page.locator("#calcFloatInput").fill("5!!!"); await page.locator("#calcFloatInput").press("Enter");
    assert.match(await val(),/خطأ.*المتعدد/);
    await page.locator("#calcInput").fill("sqrt(81)");
    await page.locator("#calcInput").press("Enter");
    eq(await val(),"= 9","sidebar keyboard input");
    eq(await page.locator("#calcFloatInput").inputValue(),"sqrt(81)");
    await page.locator("#calcFloatInput").fill("3");
    await page.getByRole("button",{name:"x²",exact:true}).click();
    await page.locator("#calcFloatInput").press("Enter"); eq(await val(),"= 9","square key");
    await page.locator("#calcFloatInput").fill("4"); await page.getByRole("button",{name:"1/x",exact:true}).click();
    await page.locator("#calcFloatInput").press("Enter"); eq(await val(),"= 0.25","reciprocal key");
    await page.locator("#calcInput").fill("2"); await page.locator("#calcKeys button").filter({hasText:/^3$/}).press("Enter");
    eq(await page.locator("#calcFloatInput").inputValue(),"23","sidebar keypad sync");
    await page.locator("#calcFloatInput").fill("123"); await page.locator("#calcFloatInput").press("Home");
    await page.locator("#calcFloatInput").press("ArrowRight"); await page.locator("#calcFloatKeys button").filter({hasText:/^⌫$/}).click();
    eq(await page.locator("#calcFloatInput").inputValue(),"23","caret-aware backspace");
    await page.locator("#calcFloatInput").fill("1/0");
    await page.locator("#calcFloatInput").press("Enter");
    assert.match(await val(),/خطأ/);
    const before=await page.locator("#board").evaluate(c=>c.toDataURL());
    await page.locator("#calcInsertBtn2").click();
    eq(await page.locator("#board").evaluate(c=>c.toDataURL()),before,"error must not insert stale result");
    await mode("cmplx"); await page.locator("#calcFloatInput").fill("(1+2i)*(3-4i)");
    await page.locator("#calcFloatInput").press("Enter"); assert.match(await val(),/11.*2i/);
    await mode("matrix"); await page.locator('[data-mop="mul"]').click();
    const matrix=await read();
    assert.match(matrix,/19/); assert.match(matrix,/22/); assert.match(matrix,/43/); assert.match(matrix,/50/);
    await page.locator("#matB").fill(""); await page.locator('[data-mop="rank"]').click(); eq(await read(),"rank A = 2");
    const m8=Array.from({length:8},(_,i)=>Array.from({length:8},(_,j)=>i===j?i+1:0).join(" ")).join("\n");
    await page.locator("#matA").fill(m8); await page.locator('[data-mop="det"]').click(); eq(await read(),"det A = 40320");
    await mode("stat"); await page.locator("#statCalcBtn").click(); assert.match(await read(),/mean=5/);
    await mode("ineq"); await page.locator("#ineqSolve").click(); assert.match(await read(),/x ∈ \(2, 3\)/);
    await page.locator("#ineqRel").selectOption(">=");
    await page.locator("#ineqSolve").click(); assert.match(await read(),/\(−∞, 2\] ∪ \[3, ∞\)/);
    await mode("ratio"); await page.locator("#ratioSolve").click(); eq(await read(),"d = 9","ratio");
    await page.locator("#ratioA").fill("1.5"); await page.locator("#ratioB").fill("2.25");
    await page.locator("#ratioReduce").click(); eq(await read(),"2 : 3","exact simplification");
    await mode("dist"); await page.locator("#distCalc").click(); assert.match(await read(),/0\.975002/);
    await page.locator("#distType").selectOption("binomial");
    await page.locator("#distOperation").selectOption("pmf"); await page.locator("#distCalc").click();
    assert.match(await read(),/0\.24609375/);
    await page.locator("#distType").selectOption("poisson"); await page.locator("#distCalc").click();
    assert.match(await read(),/0\.224041/);
    await mode("exact");
    eq(await page.locator("#calcModeLabel").innerText(),"RAD · EXACT");
    assert.ok(await page.locator("#calcDegBtn").isDisabled());
    assert.ok((await page.locator("#calcModePanel").innerText()).includes("الراديان فقط"));
    await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent === "5·√2");
    for (const [expr,expected] of [["log(1000)","3"],["ln(e)","1"],["log(1+99)","2"],["ln(log(100))","ln(2)"],["sin(pi/6)","1/2"]]) {
      await page.locator("#exactExpr").fill(expr);await page.locator("#exactCalc").click();
      await page.waitForFunction(value=>document.querySelector("#calcModeOut")?.textContent===value,expected);
    }
    await page.locator("#exactExpr").fill("log(x)");await page.locator("#exactOperation").selectOption("derivative");
    await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent.includes("ln(10)"));
    const derivativeDisplay=await read();
    await page.locator("#exactExpr").fill(derivativeDisplay);await page.locator("#exactOperation").selectOption("simplify");
    await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent.includes("ln(10)"));
    await mode("comp");eq(await page.locator("#calcModeLabel").innerText(),"DEG");assert.ok(await page.locator("#calcDegBtn").isEnabled());
    await page.locator("#calcDegBtn").click();await page.locator("#calcDegBtn").click();
    eq(await page.locator("#calcModeLabel").innerText(),"GRAD");
    await mode("exact");eq(await page.locator("#calcModeLabel").innerText(),"RAD · EXACT");
    await page.locator("#calcFloatInput").fill("sin(pi/6)");await page.locator("#calcFloatInput").press("Enter");
    eq(await val(),"= 0.5","numeric entry agrees with exact RAD badge");
    await page.locator("#exactExpr").fill("5!!"); await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent.includes("وضع الحساب"));
    await page.locator("#exactExpr").fill("pi/3+pi/6"); await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent.includes("π"));
    await page.locator("#exactExpr").fill("x^3+2*x"); await page.locator("#exactOperation").selectOption("derivative");
    await page.locator("#exactCalc").click();
    await page.waitForFunction(()=>document.querySelector("#calcModeOut")?.textContent.includes("3·x^2"));
    await page.locator("#calcInsertBtn2").click();
    assert.notEqual(await page.locator("#board").evaluate(c=>c.toDataURL()),before,"valid symbolic result inserts on board");
    await mode("comp");eq(await page.locator("#calcModeLabel").innerText(),"GRAD");
    eq(errors.length,0,`page errors: ${errors.join("; ")}`);
    console.log("Chromium calculator smoke passed: offline local scripts, synchronized inputs, 11 mode actions, stale-error guard, exact Worker, insertion");
    // Separate fresh context verifies degraded core state remains truthful instead of undefined errors.
    const offline=await browser.newPage();
    await offline.route("**/*",route=>sameOrigin(route.request())&&!route.request().url().endsWith("/calculator.js")?route.continue():route.abort());
    await offline.goto(url);
    await offline.locator("#featuresBtn").click();
    await offline.getByRole("button",{name:"🧮 حاسبة ورسم",exact:true}).press("Enter");
    await offline.locator("#calcOpenBtn").press("Enter");
    await offline.locator("#calcMode").selectOption("matrix");
    assert.match(await offline.locator("#calcModePanel").innerText(),/لم يُحمّل/);
    await offline.locator("#calcMode").selectOption("comp");
    await offline.locator("#calcFloatInput").fill("2+2"); await offline.locator("#calcFloatInput").press("Enter");
    eq(await offline.locator("#calcFloatResult").innerText(),"= 4");
    console.log("Chromium missing-core recovery smoke passed");
  } finally { await browser.close(); if(server.listening) server.close(); }
})().catch(e=>{console.error(e); if(server.listening) server.close(); process.exitCode=1;});
