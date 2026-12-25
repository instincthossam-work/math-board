// Pure new geometry only; no Electron, dependencies, or rich renderer execution.
import { strict as assert } from 'node:assert'
import { fitResponsivePage, clampFloatingPosition } from '../../src/renderer/src/core/responsive.ts'
const sizes = [[360,660],[390,690],[768,910],[812,650],[1154,710],[1708,1020]]
let checks = 0
for (const [w,h] of sizes) for (const rtl of [false,true]) for(const side of [false,true]) for(const [pw,ph] of [[1920,1080],[1754,2480],[1400,1400]]){
 const v=fitResponsivePage(w,h,pw,ph,side,rtl)
 assert.ok(v.zoom>0 && v.zoom<=8)
 assert.ok(v.panX>=0&&v.panY>=0,JSON.stringify({w,h,pw,ph,rtl,side,v}))
 assert.ok(v.panX+pw*v.zoom <= w+1e-8)
 assert.ok(v.panY+ph*v.zoom <= h+1e-8)
 if(side)assert.ok(rtl?v.panX+pw*v.zoom<=w-84+1e-8:v.panX>=84-1e-8)
 else assert.ok(v.panY+ph*v.zoom<=h-(w<=1080?188:136)+1e-8)
 checks++
}
for(const [w,h] of sizes){
 const panel={width:Math.min(380,w-16),height:Math.min(520,h-16)}
 const p=clampFloatingPosition({x:1140,y:800},{width:w,height:h},panel)
 assert.ok(p.x>=0&&p.y>=0&&p.x+panel.width<=w&&p.y+panel.height<=h)
 checks++
}
assert.deepEqual(clampFloatingPosition({x:-50,y:-70},{width:360,height:660},{width:344,height:500}),{x:0,y:0})
console.log(`responsive geometry: ${checks+1} scenarios passed`)
