// Browser layout contract on an inert DOM fixture using original tokens/app CSS
// and the new responsive.css. Does NOT start Electron, React, recorder, or read
// user lesson data; this is not a full application E2E result.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {chromium}=require('playwright')
const root=path.resolve(__dirname,'../..')
const dir=path.join(root,'src/renderer/src/styles')
const base=fs.readFileSync(path.join(dir,'tokens.css'),'utf8')+fs.readFileSync(path.join(dir,'app.css'),'utf8')
const delta=fs.readFileSync(path.join(dir,'responsive.css'),'utf8')
const btn=(s,style='m')=>`<button class="icon-btn icon-btn--${style}" aria-label="${s}">${s.slice(0,1)}</button>`
const toolbar=(position)=>`<nav class="dock ${position==='left'?'dock--left':''}" tabindex="0">${['select','lasso','pan','pen','highlighter','eraser','shape','line','polygon','compass','text','math','laser','insert','teaching','resources','undo','redo'].map((s,i)=>`${i===0||i===16?'<div class="dock__group">':''}<button class="icon-btn icon-btn--l dock__btn ${i===3?'is-active':''}" aria-label="${s}">${s.slice(0,1)}</button>${i===15||i===17?'</div>':''}`).join('')}</nav>`
function fixture({direction,position,sidebar,rec,after}) {return `<!doctype html><html dir="${direction}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${base}${after?delta:''}</style></head><body><div id="root"><div class="app is-web ${position==='left'?'dock-left':''}"><header class="topbar">
<div class="topbar__left">${['Menu','Pages','Open','Save'].map(s=>btn(s)).join('')}<div class="doc-title"><button class="doc-title__btn">درس الرياضيات — TeachBoard</button><span class="doc-title__status">محفوظ</span></div></div>
<div class="topbar__center">${btn('Undo')}${btn('Redo')}<div class="topbar__divider"></div><div class="zoom-control">${btn('Minus','s')}<button class="zoom-control__value">45%</button>${btn('Plus','s')}${btn('Fit','s')}</div></div>
<div class="topbar__right">${btn('Background')}${btn('Export')}${btn('Settings')}<button class="btn btn--primary present-btn">عرض</button></div></header>
<div class="workspace">${sidebar?'<aside class="pages" style="width:212px"><div class="pages__head"><span class="pages__title">الصفحات</span><div class="pages__actions">'+btn('New section','s')+btn('New page','s')+'</div></div><div class="pages__list">'+Array.from({length:5},(_,i)=>'<div class="thumb"><span class="thumb__num">'+(i+1)+'</span><div class="thumb__frame"><canvas width="168" height="96" style="background:white"></canvas></div></div>').join('')+'</div></aside>':''}
<main class="stage"><div class="canvas-host"><canvas class="canvas-layer"></canvas></div><div class="pbar ${position==='left'?'pbar--top':''}" tabindex="0">${Array.from({length:8},(_,i)=>'<div class="pbar__group"><span class="pbar__label">إعداد '+i+'</span>'+btn('Tool'+i,'s')+btn('Option'+i,'s')+'</div>').join('')}</div>
${toolbar(position)}<nav class="page-nav">${btn('Previous')}<span class="page-nav__count">1 / 5</span>${btn('Next')}<div class="page-nav__divider"></div>${btn('New page')}</nav></main></div>
${rec?'<aside class="recording-dock"><div class="recording-dock__title">تسجيل الدرس '+btn('Close','s')+'</div><div class="recorder" data-record-status="recording" data-records-board="true"><button class="btn recorder__setup-toggle">الإعدادات</button><div class="recorder__configuration" hidden>setup</div><div class="recorder__status"><span class="recorder__dot"></span><span>تسجيل</span><span class="recorder__counter">00:35</span></div><div class="recorder__controls"><button class="btn">إيقاف مؤقت</button><button class="btn">إيقاف</button></div></div></aside>':''}
</div></div></body></html>`}
const rects=page=>page.evaluate(()=>{
 const q=s=>document.querySelector(s),r=e=>e?e.getBoundingClientRect().toJSON():null
 const controls=[...document.querySelectorAll('.topbar button')].map(el=>({name:el.getAttribute('aria-label')||el.textContent, ...r(el), displayed:getComputedStyle(el).display!=='none'}))
 const dock=q('.dock'), property=q('.pbar'), viewport={width:innerWidth,height:innerHeight}
 return {viewport,rootWidth:document.documentElement.scrollWidth,top:r(q('.topbar')),stage:r(q('.stage')),dock:r(dock),property:r(property),nav:r(q('.page-nav')),pages:r(q('.pages')),record:r(q('.recording-dock')),control:controls,dockScroll:dock.scrollWidth>dock.clientWidth||dock.scrollHeight>dock.clientHeight,dockCount:dock.querySelectorAll('button').length,recordOutline:getComputedStyle(q('.stage'),'::after').borderTopWidth}
})
const within=(r,v)=>r.left>=-1&&r.top>=-1&&r.right<=v.width+1&&r.bottom<=v.height+1
const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1
;(async()=>{
const browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']})
let tested=0;let baseFailures=0
try {
for(const [w,h] of [[360,800],[390,844],[768,1024],[1024,768],[1366,768],[1912,897],[1920,1080]])for(const direction of ['rtl','ltr'])for(const position of ['bottom','left']){
 const context=await browser.newContext({viewport:{width:w,height:h},hasTouch:w<=768})
 const page=await context.newPage(),options={direction,position,sidebar:w>900,rec:true}
 await page.setContent(fixture({...options,after:false}));const before=await rects(page)
 if(before.control.some(x=>!x.displayed||!within(x,before.viewport))||overlap(before.dock,before.nav)||before.dock.width<44||overlap(before.dock,before.property))baseFailures++
 await page.setContent(fixture({...options,after:true}));const a=await rects(page)
 const msg=JSON.stringify({w,h,direction,position,a})
 assert.equal(a.rootWidth,w,msg)
 assert.equal(a.dockCount,18,msg)
 assert.ok(within(a.dock,a.viewport)&&within(a.nav,a.viewport)&&within(a.property,a.viewport),msg)
 assert.ok(!overlap(a.dock,a.nav)&&!overlap(a.dock,a.property)&&!overlap(a.nav,a.property),msg)
 assert.ok(a.control.every(x=>x.displayed&&within(x,a.viewport)),msg)
 assert.ok(a.stage.bottom<=a.record.top+1&&!overlap(a.stage,a.record),msg)
 assert.equal(a.recordOutline,'2px',msg)
 if(w<=768)assert.ok(a.control.filter(x=>x.name!=='درس الرياضيات — TeachBoard').every(x=>x.height>=44||x.name==='عرض'),msg)
 if(w<=900){await page.setContent(fixture({...options,after:true,sidebar:true}));const s=await rects(page);assert.equal(Math.round(s.stage.width),w,'sidebar overlay must not shrink canvas: '+msg)}
 if(process.env.RESPONSIVE_SCREENSHOTS&&direction==='rtl'&&position==='bottom'&&[390,768,1912].includes(w)){await page.setContent(fixture({...options,after:true}));await page.screenshot({path:path.join(process.env.RESPONSIVE_SCREENSHOTS,'rich-layout-fixture-'+w+'.png')})}
 tested++;await context.close()
}
console.log(`responsive layout fixture: ${tested} RTL/LTR × dock-position scenarios passed; baseline failures in ${baseFailures} scenarios`)
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
