// Actual TypeScript web bridge + pending state, DOM seam only; no media devices.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const require=createRequire(path.join(root,'web-build/package.json')),ts=require('typescript'),cache=new Map()
function load(file) {
  file=path.resolve(root,file)
  if(cache.has(file))return cache.get(file).exports
  if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'))
  const native={exports:{}};cache.set(file,native)
  const localRequire=id=>{
    if(!id.startsWith('.'))return require(id)
    const base=path.resolve(path.dirname(file),id)
    const resolved=[base,base+'.ts',base+'.tsx',base+'.json',path.join(base,'index.ts')].find(f=>fs.existsSync(f)&&fs.statSync(f).isFile())
    if(!resolved)throw Error('Missing '+id)
    return load(resolved)
  }
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText
  new Function('require','exports','module',code)(localRequire,native.exports,native)
  return native.exports
}
const sr='src/renderer/src/'
const {createPendingRecordingStore,pendingRecording}=load(sr+'core/pendingRecording.ts')
const {recordLimitState,MAX_RECORD_BYTES}=load(sr+'core/recorder.ts')
const {createWebBridge}=load(sr+'web/bridge.ts')
const store=createPendingRecordingStore(), events=new Map(), downloads=[],urls=new Map(), revocations=[]
let clickFails=false, count=0
Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener:(k,f)=>events.set(k,f),setTimeout(){}}})
Object.defineProperty(globalThis,'document',{configurable:true,value:{addEventListener(){},body:{append(){}},createElement(tag){assert.equal(tag,'a');return {click(){if(clickFails)throw Error('Download denied');downloads.push({name:this.download,blob:urls.get(this.href)})},remove(){}}}}})
const make=URL.createObjectURL,revoke=URL.revokeObjectURL
URL.createObjectURL=blob=>{const u='blob:fixture-'+(++count);urls.set(u,blob);return u};URL.revokeObjectURL=u=>{revocations.push(u);urls.delete(u)}
try {
  // Logical large Blob size, tiny fixture bytes. Do not allocate a 1GiB buffer.
  const blob=new Blob(['synthetic recording'],{type:'video/webm'})
  Object.defineProperty(blob,'size',{value:MAX_RECORD_BYTES+4*1024*1024})
  blob.arrayBuffer=()=>{throw Error('copy forbidden')}
  const data={blob,extension:'webm',mode:'board',durationMs:100,fileName:'درس.webm'}
  assert.equal(recordLimitState(0,MAX_RECORD_BYTES*.79),'ok')
  assert.equal(recordLimitState(0,MAX_RECORD_BYTES*.8),'warn')
  assert.equal(recordLimitState(0,MAX_RECORD_BYTES),'stop')
  const token=store.begin();assert(token);assert.equal(store.begin(),null);assert.equal(store.hasUnsaved(),true)
  store.finishing(token);assert.equal(store.getSnapshot().phase,'finishing');assert.equal(store.begin(),null)
  assert.equal(store.complete(token,data),true);assert.equal(store.getSnapshot().result,data)
  // Dismissing a widget only unsubscribes; later subscribers see the same original Blob.
  let calls=0;const unsubscribe=store.subscribe(()=>calls++);unsubscribe()
  assert.equal(store.getSnapshot().result.blob,blob);assert.equal(store.begin(),null)
  const api=createWebBridge();assert.equal(typeof api.saveRecordingBlob,'function')
  const write=d=>api.saveRecordingBlob(d.blob,d.fileName).then(Boolean)
  clickFails=true;assert.equal(await store.save(data,write),false);assert.equal(store.getSnapshot().result,data);assert.equal(store.hasUnsaved(),true);assert.equal(downloads.length,0);assert.equal(calls,0);assert.equal(revocations.length,1)
  clickFails=false;let resolve;const waiting=new Promise(r=>resolve=r);let writes=0
  const save=store.save(data,async d=>{writes++;await waiting;return write(d)})
  assert.equal(store.save(data,write),save);assert.equal(store.discard(data),false);assert.equal(store.begin(),null)
  resolve();assert.equal(await save,true);assert.equal(writes,1);assert.equal(downloads[0].blob,blob);assert.equal(downloads[0].name,'درس.webm');assert.equal(store.hasUnsaved(),false);assert.equal(store.getSnapshot().result,data);assert.equal(store.getSnapshot().downloadInitiated,true);assert.equal(store.begin(),null);assert.equal(store.discard(data),true)
  const next=store.begin();assert(next);store.abort(token);assert.equal(store.getSnapshot().phase,'capturing');assert.equal(store.complete(token,data),false);store.complete(next,data);assert.equal(store.discard(data),true)
  // The general exporter still rejects oversized lesson assets, independent of video.
  class Huge extends Uint8Array { get byteLength(){return 257*1024*1024} }
  await assert.rejects(api.saveExport({bytes:new Huge(1),defaultName:'test.tboard',filters:[]}),/256 MiB/)
  await assert.rejects(api.saveRecordingBlob(blob,'bad.exe'),/Invalid recording format/)
  // Beforeunload guards pending video, even with a clean document.
  const unload=events.get('beforeunload');assert(unload);let prevented=false
  const ev={preventDefault(){prevented=true},returnValue:null}
  unload(ev);assert.equal(prevented,false)
  const active=pendingRecording.begin();unload(ev);assert.equal(prevented,true);pendingRecording.abort(active)
  console.log('PASS large recording Blob download without byte copy; unchanged lesson limit; pending retry/dismiss/reopen/discard semantics and unload guard')
}finally{URL.createObjectURL=make;URL.revokeObjectURL=revoke}
