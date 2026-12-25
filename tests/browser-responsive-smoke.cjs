"use strict";
const {chromium}=require("playwright"),assert=require("node:assert/strict"),http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,".."), types={".html":"text/html; charset=UTF-8",".js":"application/javascript",".css":"text/css"};
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,"."+new URL(req.url,"http://localhost").pathname.replace(/^\/$/,"/index.html"));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
 res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream"});fs.createReadStream(file).pipe(res);
});
const sizes=[[360,800,true],[390,844,true],[768,1024,true],[1024,768,true],[844,390,true],[1366,768,false],[1912,897,false],[1920,1080,false]];
(async()=>{
 const external=process.env.MATHBOARD_BASE_URL;
 if(!external)await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 const target=new URL(external||"http://127.0.0.1:"+server.address().port);
 assert.ok(["http:","https:"].includes(target.protocol)&&["127.0.0.1","localhost","[::1]"].includes(target.hostname)&&target.pathname==="/"&&!target.username&&!target.password&&!target.search&&!target.hash);
 const url=target.origin,browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu"]});
 const inBox=(i,o,t=2)=>i.x>=o.x-t&&i.y>=o.y-t&&i.x+i.width<=o.x+o.width+t&&i.y+i.height<=o.y+o.height+t;
 try{
  for(const [w,h,touch] of sizes){
   const page=await browser.newPage({viewport:{width:w,height:h},isMobile:touch,hasTouch:touch});
   const errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
   await page.goto(url);await page.locator("#studioDock").waitFor();
   const box=id=>page.locator(id).boundingBox(),viewport={x:0,y:0,width:w,height:h};
   const fit=async()=>assert.ok(inBox(await box("#board"),await box("#boardWrap")),"board not contained");
   await fit();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),w,"document horizontal overflow");
   const board=await box("#board");assert.ok(board.width>=120&&board.height>=100,"board too small");
   if(w===844)assert.ok(board.height>=170,"compact landscape board too small");
   if(w<=390){
    await page.locator("#studioOrientationShortcut").tap();
    await page.waitForFunction(()=>document.querySelector("#board").height>document.querySelector("#board").width);
    await fit();assert.ok((await box("#board")).height>board.height*1.5,"explicit portrait fit");
   }
   await page.locator("#featuresBtn").click();
   const drawer=await box("#featuresDrawer");assert.ok(inBox(drawer,viewport),"drawer clipped");
   const grid=page.locator("#featuresDrawer .drawer-grid");
   assert.ok(await grid.evaluate(e=>e.scrollHeight>e.clientHeight),"drawer must have independent scroll area");
   await grid.evaluate(e=>e.scrollTop=e.scrollHeight);
   assert.ok(inBox(await box("#drawerClose"),viewport),"drawer close offscreen after scroll");
   await page.locator("#drawerSearch").fill("calculator");
   await page.locator('[data-panel="calcPanel"]').first().click();
   await page.locator("#calcOpenBtn").press("Enter");
   if(await page.locator("#calcPanel [data-close]").isVisible())await page.locator("#calcPanel [data-close]").click();
   const compact=w<=720||h<=540;
   assert.ok(inBox(await box("#calcFloat"),compact?viewport:await box("#boardWrap")),"calculator clipped");
   await page.locator("#calcFloatInput").fill("sin(30)");await page.locator("#calcFloatInput").press("Enter");
   assert.equal(await page.locator("#calcFloatResult").innerText(),"= 0.5");
   await page.locator("#calcMode").selectOption("dist");await page.locator("#distCalc").click();
   assert.match(await page.locator("#calcModeOut").innerText(),/0\.975002/);
   assert.ok(inBox(await box("#calcHideBtn"),compact?viewport:await box("#boardWrap")),"sticky close offscreen");
   if(w===390&&process.env.STUDIO_SCREENSHOTS)await page.screenshot({path:path.join(process.env.STUDIO_SCREENSHOTS,"responsive-mobile-calculator.png")});
   if(compact){
    // Simulated reduced viewport like an on-screen keyboard; not a physical-device keyboard test.
    const reduced=h>540?440:h;
    await page.setViewportSize({width:w,height:reduced});
    await page.waitForFunction(height=>parseInt(getComputedStyle(document.documentElement).getPropertyValue("--tb-visible-height"))===height,reduced);
    assert.ok(inBox(await box("#calcFloat"),{x:0,y:0,width:w,height:reduced}),"calculator under reduced viewport");
    await page.locator("#distX").fill("0");
    await page.locator("#distCalc").click();assert.match(await page.locator("#calcModeOut").innerText(),/0\.5/);
   }
   await page.locator("#calcHideBtn").click();
   assert.ok(await page.locator("#calcFloat").isHidden());assert.deepEqual(errors,[]);
   console.log(`${w}×${h}: board ${Math.round(board.width)}×${Math.round(board.height)}, drawer/calculator contained, controls reachable`);
   await page.close();
  }
  // Exercise actual canvas capture and WebM download, not a mocked recording state.
  const page=await browser.newPage({viewport:{width:1912,height:897},acceptDownloads:true});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  await page.goto(url);await page.locator("#studioDock").waitFor();
  assert.ok(await page.locator("#edgeRail").isHidden()&&await page.locator("#undoBtn").isHidden());
  assert.equal(await page.locator('#studioDock [data-studio-action="clearBtn"]').count(),1);
  const board=await page.locator("#board").boundingBox();
  await page.mouse.move(board.x+100,board.y+110);await page.mouse.down();
  await page.mouse.move(board.x+220,board.y+170,{steps:10});await page.mouse.move(board.x+360,board.y+100,{steps:10});await page.mouse.up();
  await page.locator("#studioRecordIdle").click();
  await page.locator("#recStartBtn").click();
  await page.locator("#studioRecordingBar").waitFor({state:"visible",timeout:10000});
  assert.ok(await page.locator("#recordPanel").isHidden()&&await page.locator("#recBadge").isHidden()&&await page.locator("#studioRecordIdle").isHidden());
  const canvas=await page.locator("#board").boundingBox(),strip=await page.locator("#studioRecordingBar").boundingBox();
  assert.ok(strip.y>=canvas.y+canvas.height-2,"record strip covers board");
  assert.equal(await page.locator("#board").evaluate(e=>getComputedStyle(e).outlineStyle),"solid");
  await page.waitForFunction(()=>document.querySelector("#studioRecordingTime").textContent!=="00:00");
  if(process.env.STUDIO_SCREENSHOTS)await page.screenshot({path:path.join(process.env.STUDIO_SCREENSHOTS,"responsive-recording.png")});
  const downloadEvent=page.waitForEvent("download");
  await page.locator("#studioStopRecording").click();
  const download=await downloadEvent;
  assert.match(download.suggestedFilename(),/\.webm$/);
  const bytes=fs.statSync(await download.path()).size;assert.ok(bytes>1000,"nonempty WebM");
  await page.locator("#studioRecordingBar").waitFor({state:"hidden"});
  assert.ok(await page.locator("#studioRecordIdle").isVisible());
  assert.deepEqual(errors,[]);
  console.log("Actual composite recording: "+bytes+" byte WebM downloaded; compact stop never covered board");
  await page.close();
  // Browser permission boundaries are controlled; MediaRecorder itself is real.
  const lifecycle=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true});
  const lifecycleErrors=[];lifecycle.on("pageerror",e=>lifecycleErrors.push(e.message));
  await lifecycle.route("**/*",r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  await lifecycle.addInitScript(()=>{
    window.captureTracks=[];window.captureLoops=[];
    const capture=HTMLCanvasElement.prototype.captureStream;
    HTMLCanvasElement.prototype.captureStream=function(...args){
      const stream=capture.apply(this,args);window.captureTracks.push(...stream.getTracks());return stream;
    };
    const request=window.requestAnimationFrame, cancel=window.cancelAnimationFrame;
    window.requestAnimationFrame=cb=>{const id=request.call(window,cb);if(cb.name==="drawCompositeFrame")captureLoops.push(id);return id;};
    window.cancelAnimationFrame=id=>{window.lastCancelledLoop=id;cancel.call(window,id);};
    Object.defineProperty(navigator.mediaDevices,"getDisplayMedia",{value:async()=>{
      const source=document.createElement("canvas");source.width=320;source.height=200;source.getContext("2d").fillRect(0,0,100,100);
      const stream=source.captureStream(30);window.displayTrack=stream.getVideoTracks()[0];window.displayCanvas=source;return stream;
    }});
    Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:async()=>{throw new DOMException("Controlled mic denial","NotAllowedError")}});
  });
  await lifecycle.goto(url);await lifecycle.locator("#studioDock").waitFor();
  await lifecycle.locator("#studioRecordIdle").click();await lifecycle.locator("#recMic").check();
  for(const mode of ["composite","screen"]){
    await lifecycle.locator("#recMode").selectOption(mode);
    await lifecycle.locator("#recStartBtn").click();
    await lifecycle.waitForFunction(()=>document.querySelector("#recStatus").textContent.includes("Controlled mic denial"));
    assert.ok(await lifecycle.evaluate(()=>captureTracks.every(t=>t.readyState==="ended")));
    assert.ok(await lifecycle.locator("#recStartBtn").isEnabled()&&await lifecycle.locator("#studioRecordingBar").isHidden());
  }
  assert.ok(await lifecycle.evaluate(()=>captureLoops.includes(lastCancelledLoop)),"composite animation cancelled");
  await lifecycle.locator("#recMic").uncheck();await lifecycle.locator("#recStartBtn").click();
  await lifecycle.locator("#studioRecordingBar").waitFor();
  for(const [w,h] of [[390,844],[844,390],[1024,768]]){
    await lifecycle.setViewportSize({width:w,height:h});
    await lifecycle.waitForFunction(height=>parseInt(getComputedStyle(document.documentElement).getPropertyValue("--tb-visible-height"))===height,h);
    await lifecycle.waitForTimeout(120);
    const strip=await lifecycle.locator("#studioRecordingBar").boundingBox(),board=await lifecycle.locator("#board").boundingBox();
    assert.ok(inBox(strip,{x:0,y:0,width:w,height:h})&&strip.y>=board.y+board.height-2,"stop strip covers board at "+w+"x"+h+" "+JSON.stringify({strip,board}));
  }
  await lifecycle.waitForTimeout(1200);
  const endedDownload=lifecycle.waitForEvent("download");
  await lifecycle.evaluate(()=>{
    displayCanvas.getContext("2d").fillRect(20,20,150,150);
    // Browser Stop Sharing sets ended and emits the event. stop() alone does not emit it.
    displayTrack.stop();displayTrack.dispatchEvent(new Event("ended"));
  });
  const endedFile=await endedDownload;
  assert.match(endedFile.suggestedFilename(),/\.webm$/);
  await lifecycle.locator("#studioRecordingBar").waitFor({state:"hidden"});
  assert.ok(await lifecycle.evaluate(()=>captureTracks.every(t=>t.readyState==="ended")));
  assert.ok(await lifecycle.locator("#studioRecordIdle").isVisible());
  assert.deepEqual(lifecycleErrors,[]);
  console.log("Controlled permission tests: denied mic releases composite/screen tracks and animation; display ended auto-finalizes, resets controls; stop strip fits three compact sizes");
  await lifecycle.close();
 }finally{await browser.close();if(server.listening)server.close()}
})().catch(e=>{console.error(e);if(server.listening)server.close();process.exitCode=1});
