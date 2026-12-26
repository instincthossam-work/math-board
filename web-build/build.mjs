/** Reviewed browser-only bundler. Does not invoke Electron/Vite or lifecycle
 * scripts. The original renderer is transformed, never executed by build. */
import fs from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { rollup } from 'rollup'
import { nodeResolve } from '@rollup/plugin-node-resolve'
import commonjs from '@rollup/plugin-commonjs'
import json from '@rollup/plugin-json'
import ts from 'typescript'
const here=path.dirname(fileURLToPath(import.meta.url)), root=path.dirname(here)
const source=path.join(root,'src/renderer/src'), modules=path.join(here,'node_modules')
const destination=process.env.TEACHBOARD_DIST_OUT || 'dist-web'
if(!/^dist-web(?:-[a-z0-9-]+)?$/.test(destination))throw new Error('Invalid browser build output')
const out=path.join(root,destination)
const require=createRequire(import.meta.url)
const css=new Map(), emitted=new Map()
const assertPath=(f)=>{const full=path.resolve(f);if(!full.startsWith(root+path.sep))throw new Error('Unexpected path '+full);return full}
const assetName=f=>path.basename(f)
const knownCss=[
 '@fontsource/atkinson-hyperlegible/400.css','@fontsource/atkinson-hyperlegible/700.css','@fontsource/atkinson-hyperlegible/400-italic.css','@fontsource/atkinson-hyperlegible/700-italic.css',
 '@fontsource/inter/400.css','@fontsource/inter/500.css','@fontsource/inter/700.css','@fontsource/inter/400-italic.css',
 '@fontsource/merriweather/400.css','@fontsource/merriweather/700.css','@fontsource/merriweather/400-italic.css','@fontsource/patrick-hand/400.css',
 '@fontsource/jetbrains-mono/400.css','@fontsource/jetbrains-mono/700.css',
 path.join(source,'styles/tokens.css'),path.join(source,'styles/app.css'),path.join(source,'styles/responsive.css'),path.join(source,'web/web.css')
].map(x=>x.startsWith('@')?require.resolve(x):x)
function findLocal(id,importer) {
 if(!importer||!id.startsWith('.')) return null
 const f=path.resolve(path.dirname(importer),id)
 for(const candidate of [f,f+'.ts',f+'.tsx',f+'.js',path.join(f,'index.ts'),path.join(f,'index.tsx')]) {
  if(existsSync(candidate)&&!candidate.endsWith(path.sep)) {try{if(readFileSync(candidate).length>=0)return candidate}catch{}}
 }
 return null
}
const browserAssets={
 name:'teachboard-reviewed-browser-assets',
 resolveId(id,importer) {
  if(id==='\0tb-env')return id
  // No native or host execution imports are allowed in the browser graph.
  if(/^node:|^electron$|^@napi-rs\/canvas/.test(id))return {id,external:true}
  if(id.endsWith('?url')) {
   const p=id.slice(0,-4);return '\0tb-url:'+assertPath(p.startsWith('.')?path.resolve(path.dirname(importer),p):require.resolve(p))
  }
  if(/\.(css|png|svg|jpg|webp|woff2?)$/.test(id)) {
   const f=id.startsWith('.')?path.resolve(path.dirname(importer),id):id.startsWith('/')?id:require.resolve(id)
   return assertPath(f)
  }
  if (id.startsWith('.')&&importer&&!importer.includes('node_modules')) return findLocal(id,importer)
  return null
 },
 load(id) {
  if(id.startsWith('\0tb-url:')) {
   const file=id.slice(8)
   const ref=this.emitFile({type:'asset',name:assetName(file),source:readFileSync(file)})
   return 'export default import.meta.ROLLUP_FILE_URL_'+ref
  }
  if(id.endsWith('.css')) {
   let content=readFileSync(assertPath(id),'utf8')
   content=content.replace(/url\((['"]?)([^)'"]+)\1\)/g,(whole,q,rel)=>{
    if(/^(data:|https?:|#)/.test(rel))return whole
    const f=assertPath(path.resolve(path.dirname(id),rel))
    const name=assetName(f), key='assets/fonts/'+name
    const bytes=readFileSync(f)
    if(emitted.has(key)&&!emitted.get(key).equals(bytes))throw new Error('Font asset name collision: '+name)
    if(!emitted.has(key)){emitted.set(key,bytes);this.emitFile({type:'asset',fileName:key,source:bytes})}
    return 'url("./fonts/'+name+'")'
   })
   css.set(id,content)
   return 'export default undefined'
  }
  if(/\.(png|svg|jpg|webp|woff2?)$/.test(id)){
   const ref=this.emitFile({type:'asset',name:assetName(id),source:readFileSync(assertPath(id))})
   return 'export default import.meta.ROLLUP_FILE_URL_'+ref
  }
  return null
 },
 transform(code,id) {
  if(!id.endsWith('.ts')&&!id.endsWith('.tsx'))return code.includes('process.env.NODE_ENV') ? {code:code.replace(/process\.env\.NODE_ENV/g,'"production"'),map:null}:null
  const result=ts.transpileModule(code,{fileName:id,reportDiagnostics:true,compilerOptions:{
   target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,sourceMap:true,isolatedModules:true,esModuleInterop:true
  }})
  const errors=(result.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error)
  if(errors.length)throw new Error(ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getCanonicalFileName:f=>f,getNewLine:()=> '\n'}))
  return {code:result.outputText,map:result.sourceMapText?JSON.parse(result.sourceMapText):null}
 },
 generateBundle() {
  const order=[...css.keys()].sort((a,b)=>{
    const i=knownCss.indexOf(a),j=knownCss.indexOf(b)
    return (i===-1?knownCss.length:i)-(j===-1?knownCss.length:j)
  })
  this.emitFile({type:'asset',fileName:'assets/style.css',source:order.map(f=>css.get(f)).join('\n')})
 }
}
const warnings=[]
const bundle=await rollup({
 input:path.join(source,'main-web.ts'),
 plugins:[browserAssets,nodeResolve({browser:true,preferBuiltins:false,modulePaths:[modules],extensions:['.mjs','.js','.json','.ts','.tsx'],exportConditions:['browser','production']}),json(),commonjs({transformMixedEsModules:true,ignoreDynamicRequires:true})],
 treeshake:true,
 onwarn(w,defaultHandler){
  if(w.code==='UNRESOLVED_IMPORT') {
    // PDF.js guards Node-only paths. No host builtin is used by the
    // browser; every other unresolved import is a build failure.
    if(/^node:|^@napi-rs\/canvas$/.test(w.source||'')){warnings.push(w.message);return}
    throw new Error(w.message)
  }
  if(w.code==='EVAL'||w.code==='CIRCULAR_DEPENDENCY'||w.code==='THIS_IS_UNDEFINED'){warnings.push(w.message);return}
  defaultHandler(w)
 }
})
await fs.rm(out,{recursive:true,force:true});await fs.mkdir(out,{recursive:true})
const result=await bundle.write({dir:out,format:'es',entryFileNames:'assets/main.js',chunkFileNames:'assets/chunk-[hash].js',assetFileNames:'assets/[name]-[hash][extname]',sourcemap:false})
await bundle.close()
await fs.writeFile(path.join(out,'index.html'),`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><title>TeachBoard</title><link rel="stylesheet" href="./assets/style.css"></head><body><div id="root"></div><script type="module" src="./assets/main.js"></script></body></html>`)
const publicDir=path.join(root,'src/renderer/public')
if(existsSync(publicDir))await fs.cp(publicDir,out,{recursive:true})
// PDF.js is fully offline; copy only font/CMap data, never WASM/native code.
for(const data of ['standard_fonts','cmaps'])await fs.cp(path.join(modules,'pdfjs-dist',data),path.join(out,'pdf-data',data),{recursive:true})
// Preserve installed package notices in the distributed browser build.
const lock=JSON.parse(await fs.readFile(path.join(here,'package-lock.json'),'utf8'))
const notices=[]
for(const [k,v] of Object.entries(lock.packages)) {
 if(!k||v.optional)continue
 const dir=path.join(here,k)
 const files=await fs.readdir(dir).catch(()=>[])
 const matches=files.filter(f=>/^licen[sc]e|^notice|^copying/i.test(f))
 notices.push(`\n--- ${k.replace(/^node_modules\//,'')} ${v.version} (${v.license||'see package'}) ---\n`)
 for(const file of matches) {
  const stat=await fs.stat(path.join(dir,file))
  if(stat.isFile()&&stat.size<512*1024)notices.push(await fs.readFile(path.join(dir,file),'utf8'))
 }
}
await fs.writeFile(path.join(out,'THIRD-PARTY-NOTICES.txt'),notices.join('\n'))
await fs.copyFile(path.join(root,'LICENSE'),path.join(out,'LICENSE'))
console.log('Browser build:',result.output.map(x=>x.fileName).filter(f=>!f.includes('/fonts/')).join(', '))
console.log('Dependency notices:',notices.length,'build warnings (review):',warnings.length)
if(warnings.length)console.log(warnings.slice(0,20).join('\n'))
