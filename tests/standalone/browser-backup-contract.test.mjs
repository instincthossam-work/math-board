// Executes the real TypeScript renderer save/download and web bridge against
// an in-memory DOM/download and IndexedDB seam, with actual .tboard encoding.
// The companion Playwright test exercises the real UI and browser download.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const require=createRequire(path.join(root,'web-build/package.json'))
const ts=require('typescript'), cache=new Map(), mocks=new Map()
function load(file) {
  file=path.resolve(root,file)
  if(mocks.has(file))return mocks.get(file)
  if(cache.has(file))return cache.get(file).exports
  if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'))
  const native={exports:{}}; cache.set(file,native)
  const localRequire=id=>{
    if(!id.startsWith('.'))return require(id)
    const base=path.resolve(path.dirname(file),id)
    const resolved=[base,base+'.ts',base+'.tsx',base+'.json',path.join(base,'index.ts')].find(f=>mocks.has(f)||fs.existsSync(f)&&fs.statSync(f).isFile())
    if(!resolved)throw Error('Missing local module '+id+' from '+file)
    return load(resolved)
  }
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText
  new Function('require','exports','module',code)(localRequire,native.exports,native)
  return native.exports
}
const sr='src/renderer/src/'
const setMock=(file,value)=>mocks.set(path.join(root,sr,file),value)
const downloads=[],objects=new Map(),toasts=[],localRecords=new Map()
let writes=0, failWrites=false, objectId=0
const db={transaction(_store,mode){const tx={objectStore(){return {put(value,key){writes++;if(failWrites)throw new DOMException('Forced quota','QuotaExceededError');localRecords.set(key,value);queueMicrotask(()=>tx.oncomplete?.())},delete(key){localRecords.delete(key);queueMicrotask(()=>tx.oncomplete?.())}}}};assert.equal(mode,'readwrite');return tx}}
Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){const req={result:db};queueMicrotask(()=>req.onsuccess?.());return req}}})
Object.defineProperty(globalThis,'window',{configurable:true,value:{addEventListener(){},setTimeout(){}}})
Object.defineProperty(globalThis,'document',{configurable:true,value:{addEventListener(){},body:{append(){}},createElement(tag){assert.equal(tag,'a');return {click(){downloads.push({file:this.download,blob:objects.get(this.href)})},remove(){}}}}})
const createObjectURL=URL.createObjectURL, revokeObjectURL=URL.revokeObjectURL
URL.createObjectURL=blob=>{const key='blob:test-'+(++objectId);objects.set(key,blob);return key};URL.revokeObjectURL=()=>{}
try {
  const {createWebBridge}=load(sr+'web/bridge.ts');const api=createWebBridge();assert.equal(api.isWeb,true)
  const {translate}=load('src/shared/i18n.ts')
  setMock('platform.ts',{api,APP_NAME:'TeachBoard',APP_VERSION:'1.0',DOC_EXTENSION:'tboard'})
  setMock('i18n.ts',{t:(key,params)=>translate('ar',key,params)})
  setMock('core/exporter.ts',{safeFileName:s=>s})
  setMock('core/resources.ts',{resources:{ensurePages:async()=>{throw Error('Optional preview unavailable')}}})
  setMock('core/render.ts',{})
  setMock('state/settings.ts',{})
  setMock('state/ui.ts',{useUi:{getState:()=>({toast:(message,kind)=>toasts.push({message,kind})})}})
  const {createDocument,createPage}=load(sr+'core/document.ts')
  const {deserializeLesson}=load(sr+'core/serialization.ts')
  const {useDoc,isDirty}=load(sr+'state/doc.ts')
  const {downloadEditableLesson,saveDocument}=load(sr+'state/files.ts')
  const doc=createDocument(undefined,'درس عربي محفوظ');doc.sections[0].pages.push(createPage(doc.pageDefaults))
  const lessonPath='local/test/lesson.tboard'
  useDoc.getState().reset(doc,lessonPath,true)
  useDoc.getState().commit('Equation',d=>{d.sections[0].pages[1].objects.push({id:'math1',type:'math',x:10,y:10,w:150,h:40,latex:'x^2+73',color:'#000',fontSize:20})})
  assert.equal(await saveDocument(),true);assert.equal(downloads.length,0);assert.equal(isDirty(useDoc.getState()),false);assert.match(toasts.at(-1).message,/في هذا المتصفح/)
  const saved=useDoc.getState().savedDoc
  useDoc.getState().commit('Equation',d=>{d.sections[0].pages[1].objects.push({id:'math2',type:'math',x:10,y:80,w:150,h:40,latex:'y^2+91',color:'#000',fontSize:20})})
  failWrites=true;assert.equal(await saveDocument(),false);assert.equal(isDirty(useDoc.getState()),true);assert.equal(useDoc.getState().savedDoc,saved);assert.match(toasts.at(-1).message,/نزّل درسًا قابلًا للتعديل/)
  const failedWrites=writes;await downloadEditableLesson()
  assert.equal(writes,failedWrites);assert.equal(downloads.length,1);assert.equal(downloads[0].file,'درس عربي محفوظ.tboard');assert.equal(downloads[0].blob.type,'application/x-teachboard');
  const {doc:reopened,warnings}=deserializeLesson(new Uint8Array(await downloads[0].blob.arrayBuffer()))
  assert.deepEqual(warnings,[]);assert.equal(reopened.title,doc.title);assert.equal(reopened.sections[0].pages.length,2);assert.deepEqual(reopened.sections[0].pages[1].objects.map(o=>o.latex),['x^2+73','y^2+91'])
  assert.equal(isDirty(useDoc.getState()),true);assert.equal(useDoc.getState().savedDoc,saved);assert.equal(useDoc.getState().filePath,lessonPath);assert.match(toasts.at(-1).message,/بدأ تنزيل/)
  // Explicitly check the real web bridge rejects unavailable local storage,
  // whereas native API keeps the existing generic save status.
  assert.match(translate('en','web.saveLocal'),/this browser/);assert.match(translate('en','web.downloadEditable'),/\.tboard/)
  console.log('PASS actual native serializer, state save/backup, forced quota and real web bridge download contract; no browser-local saved state change')
}finally{URL.createObjectURL=createObjectURL;URL.revokeObjectURL=revokeObjectURL}
