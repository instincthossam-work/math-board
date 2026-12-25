"use strict";
/* The presentation shell delegates all actions to the original controls. */
(() => {
  const $ = id => document.getElementById(id);
  const icons = {
    grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"/>',
    moon:'<path d="M20.5 15.4A8.5 8.5 0 0 1 8.6 3.5 9 9 0 1 0 20.5 15.4Z"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19"/>',
    undo:'<path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 5 5v2"/>',
    redo:'<path d="m15 6 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2"/>',
    close:'<path d="m6 6 12 12M18 6 6 18"/>',
    pen:'<path d="m4 20 4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20ZM13.5 6.5l4 4"/>',
    eraser:'<path d="m4 13 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-9 9H8l-4-4a2 2 0 0 1 0-3Zm5-5 7 7M11 20h10"/>',
    highlight:'<path d="m5 16 9-12 6 4-9 12H5Zm3-4 6 4M3 22h18"/>',
    sparkles:'<path d="m12 3 2.7 6.3L21 12l-6.3 2.7L12 21l-2.7-6.3L3 12l6.3-2.7L12 3ZM19 2v4m-2-2h4M5 18v4m-2-2h4"/>',
    text:'<path d="M5 5h14M12 5v14M8 19h8"/>',
    shape:'<rect x="3" y="4" width="11" height="11" rx="1.5"/><circle cx="16" cy="16" r="5"/>',
    lasso:'<path stroke-dasharray="3 3" d="M4 13c-2-8 12-12 16-5s-1 13-8 12c-4 0-3-5 0-5"/><path d="m8 18-5 3"/>',
    hand:'<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-13 3l-4-5a1.5 1.5 0 0 1 2-2Z"/>',
    present:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8m-6-13 5 3-5 3z"/>',
    pages:'<rect x="3" y="4" width="12" height="15" rx="2"/><path d="M18 7h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9"/>',
    ruler:'<path d="m4 17 13-13 4 4L8 21zM9 12l2 2m1-5 2 2m1-5 2 2"/>',
    line:'<path d="M5 19 19 5"/><circle cx="5" cy="19" r="1"/><circle cx="19" cy="5" r="1"/>',
    circle:'<circle cx="12" cy="12" r="8"/>',
    triangle:'<path d="m12 4 9 16H3z"/>',
    rect:'<rect x="3" y="5" width="18" height="14" rx="2"/>',
    timer:'<circle cx="12" cy="14" r="7"/><path d="M12 10v5l3 2M9 3h6m-3 0v4"/>',
    camera:'<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 5l2-2h6l2 2"/>',
    record:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
    calculator:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 6h8v3H8zM8 13h2m4 0h2m-8 4h2m4 0h2"/>',
    import:'<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    export:'<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
    project:'<path d="M3 7h7l2 3h9v10H3zM3 7V4h7l2 3h9v3"/>',
    equation:'<path d="M19 4H6l7 8-7 8h13"/>',
    focus:'<circle cx="12" cy="12" r="5"/><path d="M5 8V5h3m8 0h3v3M5 16v3h3m8 0h3v-3"/>',
    arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
    diamond:'<path d="m12 3 9 9-9 9-9-9z"/>',
    note:'<path d="M4 4h16v11l-5 5H4zM15 20v-5h5M7 8h10M7 12h6"/>',
    axes:'<path d="M12 3v18M3 12h18m-12-6 3-3 3 3m3 3 3 3-3 3"/>',
    compass:'<circle cx="12" cy="5" r="2"/><path d="m11 7-6 14m8-14 6 14M8 15h8"/>',
    protractor:'<path d="M3 18a9 9 0 0 1 18 0H3Zm9-9v4m-5-2 2 3m8-3-2 3"/>',
    table:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16m6-16v16"/>',
    teaching:'<path d="m3 8 9-5 9 5-9 5zM7 11v6l5 3 5-3v-6m4-3v10"/>',
    capture:'<path d="M4 8V4h4m8 0h4v4M4 16v4h4m8 0h4v-4"/><circle cx="12" cy="12" r="3"/>',
    laser:'<path d="m5 19 11-11m-4-4 1-2m5 6 4-1m-5 7 2 1M7 17l-3 3"/>',
    prev:'<path d="m10 6 6 6-6 6"/>',next:'<path d="m14 6-6 6 6 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    copy:'<rect x="7" y="7" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h10"/>',
    trash:'<path d="M4 6h16M9 6V3h6v3m3 0-1 14H7L6 6m4 4v6m4-6v6"/>'
  };
  const paintIcon = (slot, key) => {
    if (!slot || !icons[key]) return;
    slot.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[key] + '</svg>';
  };
  document.querySelectorAll("[data-studio-icon]").forEach(slot => paintIcon(slot, slot.dataset.studioIcon));
  const toolButtons = [...document.querySelectorAll("#featuresDrawer [data-tool]")];
  const dockButtons = [...document.querySelectorAll("[data-studio-tool]")];
  const byTool = name => toolButtons.find(btn => btn.dataset.tool === name);
  const label = b => b?.textContent.trim().replace(/^[^\p{L}\p{N}]+/u,"") || "قلم";
  const drawer = $("featuresDrawer"), featureBtn = $("featuresBtn");
  function syncTool(){
    const active = toolButtons.find(b=>b.classList.contains("active"));
    dockButtons.forEach(btn=>{
      const pressed=btn.dataset.studioTool === active?.dataset.tool;
      btn.setAttribute("aria-pressed",String(pressed)); btn.classList.toggle("active",pressed);
    });
    document.querySelectorAll("#edgeRail [data-rail]").forEach(b=>b.classList.toggle("active",b.dataset.rail===active?.dataset.tool));
    $("studioCurrentTool").textContent=label(active);
  }
  const requestSync=()=>requestAnimationFrame(syncTool);
  const watchTools=new MutationObserver(requestSync);
  toolButtons.forEach(btn=>watchTools.observe(btn,{attributes:true,attributeFilter:["class"]}));
  dockButtons.forEach(btn=>btn.addEventListener("click",()=>{
    const original=byTool(btn.dataset.studioTool); if(original) original.click(); drawer.hidden=true;
  }));
  document.querySelectorAll("[data-studio-action]").forEach(btn=>btn.addEventListener("click",()=>$(btn.dataset.studioAction)?.click()));
  syncTool();
  // Uniform, local SVG icons; preserve original accessible names for integrations and search.
  const iconMap={pen:"pen",eraser:"eraser",line:"line",rect:"rect",circle:"circle",triangle:"triangle",text:"text",handwriting:"sparkles",highlighter:"highlight",calligraphy:"pen",laser:"laser",lasso:"lasso",frame:"rect",arrow:"arrow",diamond:"diamond",sticky:"note",capture:"capture",pan:"hand",ruler:"ruler",protractor:"protractor",compass:"compass",setsquare:"triangle",shapes:"shape",record:"record",camera:"camera",timer:"timer",latex:"equation",import:"import",focus:"focus",calc:"calculator",project:"project",teach:"teaching",insert:"table",export:"export",present:"present",clear:"trash"};
  const panelIcons={latexPanel:"equation",importPanel:"import",focusPanel:"focus",timerPanel:"timer",calcPanel:"calculator",projectPanel:"project",handwritingPanel:"sparkles",shapesPanel:"shape",recordPanel:"record",cameraPanel:"camera",teachPanel:"teaching",insertPanel:"table"};
  function decorate(btn){
    if(btn.hasAttribute("data-studio-decorated"))return;
    const key=iconMap[btn.dataset.tool||btn.dataset.pin]||panelIcons[btn.dataset.panel];
    if(!key)return;
    const original=btn.textContent.trim(), clean=label(btn);
    if(!original||!clean)return;
    btn.setAttribute("aria-label",original);btn.setAttribute("data-studio-decorated","");
    const slot=document.createElement("span"), text=document.createElement("span");slot.dataset.studioIcon=key;paintIcon(slot,key);text.textContent=clean;
    // Keep the full original label via aria-label; no engine or handler replacement.
    btn.replaceChildren(slot,text);
  }
  document.querySelectorAll("#featuresDrawer [data-tool],#featuresDrawer [data-panel],#pinnedBar [data-pin]").forEach(decorate);
  new MutationObserver(()=>document.querySelectorAll("#pinnedBar [data-pin]").forEach(decorate)).observe($("pinnedBar"),{childList:true});
  const currentColor=$("customColor"), quickWidth=$("quickWidth"), width=$("width");
  function syncPen(){
    document.querySelectorAll(".quick-swatch,.swatch").forEach(b=>{
      const selected=b.title.toLowerCase()===currentColor.value.toLowerCase();
      b.setAttribute("aria-pressed",String(selected));b.classList.toggle("active",selected);
      if(!b.getAttribute("aria-label")) b.setAttribute("aria-label","لون "+b.title);
    });
    quickWidth.value=width.value; $("studioWidthValue").value=quickWidth.value;
  }
  // Values are owned by app.js. Sync after its existing event handlers run.
  document.addEventListener("click",e=>{
    if(e.target.closest(".swatch,.quick-swatch,#favPens")) requestAnimationFrame(syncPen);
    if(e.target.closest("#featuresDrawer [data-tool]")){drawer.hidden=true;}
  });
  document.addEventListener("input",e=>{if([currentColor,quickWidth,width].includes(e.target)) requestAnimationFrame(syncPen)});
  syncPen();
  // Correct the inherited drawer filter for sections without buttons (width and colour controls),
  // and support common English search terms without changing the Arabic UI.
  const aliases={pen:"pen draw ink",eraser:"eraser erase",highlighter:"highlight marker",handwriting:"handwriting beautify ink",calligraphy:"calligraphy arabic",text:"text type",line:"line",rect:"shape rectangle",circle:"circle",triangle:"triangle",lasso:"lasso select",pan:"pan move",ruler:"ruler",protractor:"protractor angle",compass:"compass",setsquare:"set square",laser:"laser",capture:"capture screenshot",frame:"frame",arrow:"arrow",diamond:"diamond",sticky:"sticky note"};
  const panels={latexPanel:"latex equation math",importPanel:"import pdf image",focusPanel:"focus spotlight",timerPanel:"timer clock",calcPanel:"calculator calc graph",projectPanel:"project save",handwritingPanel:"handwriting recognition",shapesPanel:"shape geometry",recordPanel:"record video",cameraPanel:"camera video",teachPanel:"teaching fraction stats spinner",insertPanel:"table note"};
  const sectionAliases=["draw writing pen tools","geometry ruler","color colour palette","stroke width thickness size","background board grid page","classroom tools teaching","view favorites display","page export save","shortcuts help"];
  const normalize=s=>String(s||"").normalize("NFKD").replace(/[\u064B-\u065F\u0670]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").toLowerCase();
  $("drawerSearch").addEventListener("input",()=>{
    const terms=normalize($("drawerSearch").value).trim().split(/\s+/).filter(Boolean);
    const includes=s=>terms.every(t=>normalize(s).includes(t));
    let any=false;
    drawer.querySelectorAll(".drawer-grid>section").forEach((sec,i)=>{
      const matchesTitle=includes((sec.querySelector("h2")?.textContent||"")+" "+(sectionAliases[i]||""));
      let visible=matchesTitle;
      sec.querySelectorAll("button").forEach(b=>{
        const hit=matchesTitle||includes(b.textContent+" "+(aliases[b.dataset.tool]||"")+" "+(panels[b.dataset.panel]||"")+" "+b.title);
        b.hidden=!hit;visible ||= hit;
      });
      sec.hidden=!visible;any ||= visible;
    });
    $("drawerEmpty").hidden=any;
  });
  // Intrinsic card height controls its grid span, so the library packs cleanly.
  const drawerGrid=drawer.querySelector(".drawer-grid");
  let scheduled=false;
  function packDrawer(){
    if(scheduled)return;scheduled=true;
    requestAnimationFrame(()=>{
      scheduled=false;if(drawer.hidden)return;
      const row=parseFloat(getComputedStyle(drawerGrid).gridAutoRows)||4;
      const gap=parseFloat(getComputedStyle(drawerGrid).rowGap)||12;
      drawerGrid.querySelectorAll(":scope>section").forEach(sec=>{
        if(!sec.hidden){const span=Math.ceil((sec.getBoundingClientRect().height+gap)/(row+gap));if(sec.style.gridRowEnd!=="span "+span)sec.style.gridRowEnd="span "+span}
      });
    });
  }
  const drawerResize=new ResizeObserver(packDrawer);drawerResize.observe(drawerGrid);drawerGrid.querySelectorAll(":scope>section").forEach(s=>drawerResize.observe(s));
  const watchDrawer=new MutationObserver(()=>{
    featureBtn.setAttribute("aria-expanded",String(!drawer.hidden));if(!drawer.hidden)packDrawer();
    if(drawer.hidden && drawer.contains(document.activeElement)) featureBtn.focus({preventScroll:true});
  });
  watchDrawer.observe(drawer,{attributes:true,attributeFilter:["hidden"]});
  document.addEventListener("pointerdown",e=>{
    if(!drawer.hidden && !drawer.contains(e.target) && !featureBtn.contains(e.target)) drawer.hidden=true;
  });
  // Keep the original page-tab model; add ARIA state, count, and compact navigation status.
  const pageTabs=$("pageTabs");
  function syncPages(){
    const tabs=[...pageTabs.querySelectorAll(".page-tab")];
    const selected=Math.max(0,tabs.findIndex(t=>t.classList.contains("active")));
    tabs.forEach((b,i)=>{if(i===selected)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
    $("studioPageCount").textContent=(selected+1)+" / "+Math.max(1,tabs.length);
    $("prevPage").disabled=selected===0;$("nextPage").disabled=selected===tabs.length-1;
    $("deletePage").disabled=tabs.length<2;
  }
  new MutationObserver(syncPages).observe(pageTabs,{childList:true});
  syncPages();
  // Fit the true board dimensions instead of assuming every page is 16:10.
  const canvas=$("board"), wrap=$("boardWrap");
  function fitBoard(){
    const css=getComputedStyle(wrap);
    const usableWidth=wrap.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
    const usableHeight=wrap.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom);
    if(usableWidth>0&&usableHeight>0)canvas.style.setProperty("--studio-page-width",Math.floor(Math.min(usableWidth,usableHeight*canvas.width/canvas.height))+"px");
  }
  new ResizeObserver(fitBoard).observe(wrap);
  new MutationObserver(fitBoard).observe(canvas,{attributes:true,attributeFilter:["width","height"]});
  fitBoard();
  // Track the visible viewport (including software keyboards) without changing the saved lesson dimensions.
  const vv=window.visualViewport, root=document.documentElement, floatingCalc=$("calcFloat");
  const compactCalc=()=>matchMedia("(max-width:720px), (max-height:540px)").matches;
  function syncVisibleViewport(){
    const useVisual=vv && Math.abs(vv.scale-1)<.01;
    root.style.setProperty("--tb-visible-height",Math.round(useVisual?vv.height:innerHeight)+"px");
    root.style.setProperty("--tb-visible-width",Math.round(useVisual?vv.width:innerWidth)+"px");
    root.style.setProperty("--tb-visible-top",Math.round(useVisual?vv.offsetTop:0)+"px");
    clampDesktopCalculator();
  }
  function clampDesktopCalculator(){
    if(floatingCalc.hidden || compactCalc())return;
    const area=wrap.getBoundingClientRect(), box=floatingCalc.getBoundingClientRect();
    const maxTop=Math.max(8,area.height-box.height-8), maxLeft=Math.max(8,area.width-box.width-8);
    if(floatingCalc.style.top)floatingCalc.style.top=Math.min(maxTop,Math.max(8,parseFloat(floatingCalc.style.top)||8))+"px";
    if(floatingCalc.style.left)floatingCalc.style.left=Math.min(maxLeft,Math.max(8,parseFloat(floatingCalc.style.left)||8))+"px";
  }
  // In compact layouts the sheet is intentionally viewport-bound; desktop still supports drag/resize.
  $("calcDrag").addEventListener("pointerdown",e=>{if(compactCalc()&&!e.target.closest("button"))e.stopImmediatePropagation()},true);
  window.addEventListener("pointerup",()=>requestAnimationFrame(clampDesktopCalculator));
  window.addEventListener("resize",syncVisibleViewport);
  vv?.addEventListener("resize",syncVisibleViewport); vv?.addEventListener("scroll",syncVisibleViewport);
  new ResizeObserver(clampDesktopCalculator).observe(wrap);
  new MutationObserver(()=>{if(!floatingCalc.hidden){
    // Opening on a touch device must not automatically summon the keyboard; explicit input tap still works.
    if(compactCalc()){
      // The floating calculator is the active sheet. Avoid leaving the duplicate side panel behind it.
      if(!$("calcPanel").hidden)$("calcPanel").querySelector("[data-close]")?.click();
      if(matchMedia("(pointer:coarse)").matches&&document.activeElement===$("calcFloatInput"))$("calcFloatInput").blur();
    }
    floatingCalc.scrollTop=0;syncVisibleViewport();
  }}).observe(floatingCalc,{attributes:true,attributeFilter:["hidden"]});
  syncVisibleViewport();
  // Explicit shortcut to the existing page-orientation action; never resize a lesson automatically.
  const rotatePage=document.createElement("button");
  rotatePage.id="studioOrientationShortcut";rotatePage.type="button";rotatePage.textContent="▯";
  rotatePage.title="تغيير اتجاه الصفحة";rotatePage.setAttribute("aria-label","تغيير اتجاه الصفحة");
  rotatePage.addEventListener("click",()=>$("portraitBtn").click());
  document.querySelector(".studio-properties").appendChild(rotatePage);
  function syncPageOrientation(){rotatePage.textContent=canvas.height>canvas.width?"▭":"▯"}
  new MutationObserver(syncPageOrientation).observe(canvas,{attributes:true,attributeFilter:["width","height"]});
  syncPageOrientation();
  // One primary drawing dock. Preserve existing handlers and saved pin preferences;
  // hide only pins duplicated by fixed visible dock actions, not unique shortcuts.
  const dock=$("studioDock"), dockArea=$("studioDockArea");
  const clearDock=document.createElement("button");
  clearDock.type="button";clearDock.dataset.studioAction="clearBtn";clearDock.title="مسح الصفحة الحالية";clearDock.setAttribute("aria-label","مسح الكل");
  clearDock.innerHTML='<span data-studio-icon="trash"></span><span>مسح</span>';
  paintIcon(clearDock.firstElementChild,"trash");clearDock.addEventListener("click",()=>$("clearBtn").click());
  dock.appendChild(clearDock);
  const dockRow=document.createElement("div");dockRow.className="studio-dock-row";
  dock.parentNode.insertBefore(dockRow,dock);dockRow.appendChild(dock);
  const recordIdle=document.createElement("button");recordIdle.type="button";recordIdle.id="studioRecordIdle";
  recordIdle.title="إعدادات تسجيل الدرس";recordIdle.setAttribute("aria-label","تسجيل الدرس");
  recordIdle.innerHTML='<span data-studio-icon="record"></span><span>تسجيل</span>';
  paintIcon(recordIdle.firstElementChild,"record");
  recordIdle.addEventListener("click",()=>document.querySelector('[data-panel="recordPanel"]').click());
  dockRow.appendChild(recordIdle);
  const note=document.createElement("p");note.className="mini";note.textContent="أدوات الرسم والتراجع والمسح والتسجيل موجودة في الشريط السفلي؛ يبقى تثبيت الأدوات الإضافية هنا.";
  $("customizePanel").insertBefore(note,$("customizePanel").children[1]||null);
  // Recording chrome stays outside the actual canvas and is compact, with a dedicated stop.
  const bar=document.createElement("div");bar.id="studioRecordingBar";bar.hidden=true;bar.setAttribute("role","group");bar.setAttribute("aria-label","أدوات التسجيل النشط");
  const timer=document.createElement("span");timer.id="studioRecordingTime";timer.textContent="00:00";timer.dir="ltr";
  const marker=document.createElement("i");marker.setAttribute("aria-hidden","true");
  const recModeLabel=document.createElement("span");recModeLabel.className="studio-record-mode";
  const stop=document.createElement("button");stop.type="button";stop.id="studioStopRecording";stop.textContent="■ إيقاف وتنزيل";stop.setAttribute("aria-label","إيقاف التسجيل وتنزيل الفيديو");
  stop.addEventListener("click",()=>$("recStopBtn").click());
  bar.append(marker,timer,recModeLabel,stop);
  dockArea.parentNode.insertBefore(bar,dockArea.nextSibling);
  const badge=$("recBadge");
  let wasRecording=false;
  function syncRecording(){
    const active=!badge.hidden;
    document.body.classList.toggle("studio-recording",active);
    document.body.classList.toggle("studio-screen-recording",active&&$("recMode").value==="screen");
    bar.hidden=!active;recordIdle.hidden=active;
    if(active){
      timer.textContent=badge.textContent.replace(/^⏺\s*/,"");
      recModeLabel.textContent=$("recMode").value==="screen"?"تسجيل شاشة":"تسجيل الدرس";
      if(!wasRecording&&!$("recordPanel").hidden)$("recordPanel").querySelector("[data-close]")?.click();
    } else if(wasRecording) $("status").textContent=$("recStatus").textContent;
    wasRecording=active;
  }
  new MutationObserver(syncRecording).observe(badge,{attributes:true,attributeFilter:["hidden"],childList:true,characterData:true,subtree:true});
  syncRecording();
  document.addEventListener("keydown",e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName||"")||document.activeElement?.isContentEditable||document.body.classList.contains("present")) return;
    const keys={p:"pen",e:"eraser",h:"highlighter",t:"text",r:"rect",l:"lasso",v:"pan"};
    const next=keys[e.key.toLowerCase()];
    if(next && drawer.hidden && !document.querySelector(".panel:not([hidden])") && $("calcFloat").hidden) {e.preventDefault();byTool(next)?.click();}
  });
  if(matchMedia("(max-width:720px)").matches)$("edgeRail").classList.add("collapsed");
  const theme=$("studioTheme");
  function setTheme(dark){document.body.classList.toggle("studio-dark",dark);theme.setAttribute("aria-pressed",String(dark));theme.setAttribute("aria-label",dark?"تبديل المظهر الفاتح":"تبديل المظهر الداكن");theme.title=theme.getAttribute("aria-label");paintIcon(theme.firstElementChild,dark?"sun":"moon")}
  try {setTheme(localStorage.getItem("teachboard-studio-theme")==="dark")}catch{setTheme(false)}
  theme.addEventListener("click",()=>{const dark=!document.body.classList.contains("studio-dark");setTheme(dark);try{localStorage.setItem("teachboard-studio-theme",dark?"dark":"light")}catch{}});
})();
