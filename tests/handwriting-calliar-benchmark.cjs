"use strict";
// Optional external benchmark: stdin is a JSON array of [label,xyPoints].
// See docs/HANDWRITING-FIDELITY.md for Calliar's pinned input & extraction.
const fs = require("node:fs"), assert = require("node:assert/strict"), H = require("../handwriting.js");
const rows = JSON.parse(fs.readFileSync(0,"utf8"));
let pointCount=0, shortCount=0, max=0, err0=0, err1=0, noiseSamples=0;
const start=performance.now();
for(const [,xy] of rows) {
  const clean=H.normalizeStroke(xy.map((q,i)=>({x:q[0],y:q[1],t:i,pressure:.5})));
  if(!clean.length)continue;
  pointCount+=clean.length;
  const sm=H.smoothStroke(clean,0.8,4);
  assert.equal(sm.length,clean.length);
  assert.deepEqual(sm[0],clean[0]); assert.deepEqual(sm.at(-1),clean.at(-1));
  const len=clean.reduce((a,p,i)=>i?a+Math.hypot(p.x-clean[i-1].x,p.y-clean[i-1].y):a,0);
  if(len<=12){shortCount++;assert.deepEqual(sm,clean);}
  for(let i=0;i<sm.length;i++){
    assert.equal(sm[i].t,clean[i].t); assert.equal(sm[i].pressure,clean[i].pressure);
    max=Math.max(max,Math.hypot(sm[i].x-clean[i].x,sm[i].y-clean[i].y));
  }
  // Inject deterministic noise, compare to recorded trace (not a ground-truth
  // ideal pen path); alignment by original index stored in t.
  if(clean.length>6&&len>25){
    const noisy=clean.map((p,i)=>({...p,y:p.y+(i===0||i===clean.length-1?0:i%2?1.2:-1.2)}));
    const sm2=H.smoothStroke(noisy,.8,4);
    const cleanByIndex=new Map(clean.map(p=>[p.t,p])), noisyByIndex=new Map(noisy.map(p=>[p.t,p]));
    for(const p of sm2){
      const q=cleanByIndex.get(p.t), n=noisyByIndex.get(p.t);
      if(!q||!n)continue;
      err0+=(n.x-q.x)**2+(n.y-q.y)**2; err1+=(p.x-q.x)**2+(p.y-q.y)**2; noiseSamples++;
    }
  }
}
assert.ok(max<=2.08+1e-8);
assert.ok(noiseSamples>0 && err1<err0);
console.log(JSON.stringify({strokeCount:rows.length,pointCount,shortCount,maxDisplacement:max,
  invariantViolations:0,noiseSamples,jitterInputRms:Math.sqrt(err0/noiseSamples),
  jitterOutputRms:Math.sqrt(err1/noiseSamples),elapsedMs:performance.now()-start},null,2));
