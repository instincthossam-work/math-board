/** Browser implementation of the original, deliberately narrow preload API.
 * No network, filesystem paths, Electron, eval or privileged bridge. */
import { zipSync } from 'fflate'
import { COMMANDS } from '../../../shared/commands'
import { APP, type MenuState, type OpenedFile, type PickedFile, type RecentFile, type RecoveryEntry, type TeachBoardApi, type UnsavedChoice } from '../../../shared/ipc'
import { translate } from '../../../shared/i18n'
import { pendingRecording } from '../core/pendingRecording'

const DB = 'teachboard-web-v1'
const STORE = 'data'
const MAX_FILE = 256 * 1024 * 1024
type StoredLesson = RecentFile & { bytes: Uint8Array; recent: boolean }
type StoredRecovery = RecoveryEntry & { bytes: Uint8Array }
const nameOnly = (name: string) => String(name).replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(0, 160) || 'lesson'
const lessonName = (name: string) => nameOnly(name).replace(/\.tboard$/i, '') + '.tboard'
const pathFor = (name: string) => `local/${crypto.randomUUID()}/${lessonName(name)}`
const copy = (bytes: Uint8Array) => new Uint8Array(bytes)
const validateBytes = (value: Uint8Array) => {
  if (!(value instanceof Uint8Array) || !value.byteLength || value.byteLength > MAX_FILE) throw new Error('Invalid or oversized file (maximum 256 MiB)')
}
let opening: Promise<IDBDatabase> | undefined
function database(): Promise<IDBDatabase> {
  if (!opening) opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onerror = () => reject(req.error ?? new Error('Browser storage unavailable'))
    req.onblocked = () => reject(new Error('Close other TeachBoard tabs to update storage'))
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => { db.close(); opening = undefined }
      resolve(db)
    }
  }).catch(err => { opening = undefined; throw err }) as Promise<IDBDatabase>
  return opening
}
async function read<T>(key: string): Promise<T | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}
async function write(key: string, value: unknown): Promise<void> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Browser storage failed'))
  })
}
async function remove(key: string): Promise<void> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onabort = tx.onerror = () => reject(tx.error)
  })
}
async function listByPrefix<T>(prefix: string): Promise<T[]> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const out: T[] = []
    const req = db.transaction(STORE, 'readonly').objectStore(STORE)
      .openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'))
    req.onsuccess = () => { const cursor = req.result; if (!cursor) resolve(out); else { out.push(cursor.value as T); cursor.continue() } }
    req.onerror = () => reject(req.error)
  })
}
function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase()
  return ({ tboard: APP.fileMime, png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf', zip: 'application/zip', webm: 'video/webm', mp4: 'video/mp4', ogg: 'audio/ogg', wav: 'audio/wav' } as Record<string,string>)[ext ?? ''] ?? 'application/octet-stream'
}
function download(bytes: Uint8Array, name: string) {
  const file = nameOnly(name)
  downloadBlob(new Blob([copy(bytes)], { type: mimeFor(file) }), file)
}
function downloadBlob(blob: Blob, name: string) {
  const file = nameOnly(name)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file
  anchor.hidden = true
  document.body.append(anchor)
  try { anchor.click() } catch (err) { URL.revokeObjectURL(url); throw err } finally { anchor.remove() }
  // Browser download is asynchronous. Never revoke the object URL early.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
function selectFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'; input.accept = accept; input.multiple = multiple
    input.style.cssText = 'position:fixed;left:-10000px;width:1px;height:1px'
    document.body.append(input)
    let done = false
    let focusTimer = 0
    const finish = () => {
      if (done) return
      done = true
      window.clearTimeout(focusTimer)
      window.removeEventListener('focus', onFocus)
      const files = Array.from(input.files ?? [])
      input.remove()
      resolve(files)
    }
    const onFocus = () => { focusTimer = window.setTimeout(finish, 300) }
    input.addEventListener('change', finish, { once: true })
    input.addEventListener('cancel', finish, { once: true })
    window.addEventListener('focus', onFocus, { once: true })
    try { input.click() } catch { finish() }
  })
}
async function ingest(file: File): Promise<PickedFile> {
  if (!file.size || file.size > MAX_FILE) throw new Error('Invalid or oversized file (maximum 256 MiB)')
  return { name: nameOnly(file.name), mime: file.type || mimeFor(file.name), bytes: new Uint8Array(await file.arrayBuffer()) }
}

export function createWebBridge(): TeachBoardApi {
  const dropped = new Map<string, File>()
  const callbacks = new Set<(command: string, arg?: string) => void>()
  const fullscreen = new Set<(on: boolean) => void>()
  let menuState: MenuState = { accelerators: {}, canUndo: false, canRedo: false, hasSelection: false, language: 'ar' }
  let dirty = false
  let menu: HTMLElement | null = null
  let detachMenu: (() => void) | undefined
  const t = (key: string, params?: Record<string, string | number>) => translate(menuState.language, key, params)

  const send = (command: string, arg?: string) => callbacks.forEach(cb => cb(command, arg))
  const closeMenu = () => { detachMenu?.(); detachMenu = undefined; menu?.remove(); menu = null }
  function makeButton(label: string, action: () => void, disabled = false) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.disabled = disabled
    b.addEventListener('click', action)
    return b
  }
  async function menuPopup(x: number, y: number) {
    closeMenu()
    const previous = document.activeElement as HTMLElement | null
    const box = document.createElement('section')
    box.className = 'tb-web-menu'
    box.setAttribute('role','dialog'); box.setAttribute('aria-label',t('chrome.menu'))
    box.dir = menuState.language === 'ar' ? 'rtl' : 'ltr'
    const header = document.createElement('header')
    header.textContent = APP.appName
    header.append(makeButton(t('common.cancel'), closeMenu))
    box.append(header)
    const groups = new Map<string, HTMLDetailsElement>()
    const categories: Record<string, string> = { File: 'menu.file', Edit: 'menu.edit', View: 'menu.view', Tools: 'menu.tools', Insert: 'menu.insert', Page: 'menu.page', Teaching: 'menu.teaching', Help: 'menu.help' }
    for (const cmd of COMMANDS) {
      let list = groups.get(cmd.category)
      if (!list) {
        list = document.createElement('details')
        const summary = document.createElement('summary')
        const translated = t(categories[cmd.category])
        summary.textContent = translated === categories[cmd.category] ? (menuState.language === 'ar' && cmd.category === 'Tools' ? 'الأدوات' : cmd.category) : translated
        list.append(summary)
        list.open = cmd.category === 'File'
        groups.set(cmd.category, list); box.append(list)
      }
      const key = 'command.' + cmd.id
      const labelKey = cmd.id === 'file.save' ? 'web.saveLocal' : cmd.id === 'file.saveAs' ? 'web.saveLocalAs' : key
      const label = t(labelKey) === labelKey ? cmd.label : t(labelKey)
      const disabled = cmd.id === 'edit.undo' ? !menuState.canUndo : cmd.id === 'edit.redo' ? !menuState.canRedo :
        ['edit.cut','edit.copy','edit.duplicate','edit.delete','edit.bringToFront','edit.bringForward','edit.sendBackward','edit.sendToBack','edit.saveToLibrary'].includes(cmd.id) && !menuState.hasSelection
      const button = makeButton(label, () => { closeMenu(); send(cmd.id) }, disabled)
      const shortcut = menuState.accelerators[cmd.id]
      if(shortcut){const k = document.createElement('small'); k.textContent = shortcut.replace('CmdOrCtrl',navigator.platform.includes('Mac')?'⌘':'Ctrl'); button.append(k)}
      list.append(button)
      if (cmd.id === 'file.saveAs') {
        list.append(makeButton(t('web.downloadEditable'), () => { closeMenu(); send('file.downloadEditable') }))
      }
      if (cmd.id === 'file.open') {
        const recent = document.createElement('details')
        const summary = document.createElement('summary')
        summary.textContent = t('menu.openRecent'); recent.append(summary)
        list.append(recent)
        void api.listRecent().then(files => {
          if (!recent.isConnected) return
          if (!files.length) recent.append(makeButton(t('menu.noRecentLessons'), () => {}, true))
          for (const f of files) recent.append(makeButton(f.name, () => { closeMenu(); send('file.openRecent', f.path) }))
          if (files.length) recent.append(makeButton(t('menu.clearRecent'), () => { closeMenu(); send('file.clearRecent') }))
        }).catch(() => recent.append(makeButton(t('menu.noRecentLessons'), () => {}, true)))
      }
    }
    document.body.append(box); menu = box
    // Physical positions are deliberate: the original button reports client x/y.
    const place = () => {
      const width = box.offsetWidth
      box.style.left = Math.max(8, Math.min(x, window.innerWidth - width - 8)) + 'px'
      box.style.top = Math.max(8, Math.min(y, window.innerHeight - box.offsetHeight - 8)) + 'px'
    }
    place()
    const onDown = (e: PointerEvent) => { if (!box.contains(e.target as Node)) closeMenu() }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); previous?.focus() }
    }
    window.addEventListener('pointerdown', onDown, true); window.addEventListener('keydown', onKey, true); window.addEventListener('resize', place)
    detachMenu = () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', place) }
    box.querySelector('button')?.focus()
  }
  let pendingConfirm: Promise<UnsavedChoice> | null = null
  function confirmUnsaved(docName: string): Promise<UnsavedChoice> {
    if (pendingConfirm) return pendingConfirm
    pendingConfirm = new Promise(resolve => {
      const d = document.createElement('dialog')
      d.className = 'tb-web-confirm'
      d.dir = menuState.language === 'ar' ? 'rtl' : 'ltr'
      d.setAttribute('aria-labelledby','tb-web-confirm-title')
      const h = document.createElement('h2'); h.id = 'tb-web-confirm-title'; h.textContent = t('native.unsavedMessage',{name: String(docName).slice(0,200)})
      const p = document.createElement('p'); p.textContent = t('native.unsavedDetail')
      const buttons = document.createElement('div'); buttons.className = 'tb-web-confirm__actions'
      const previous = document.activeElement as HTMLElement | null
      let done = false
      const finish = (choice: UnsavedChoice) => {
        if(done)return; done=true
        d.close();d.remove();previous?.focus();resolve(choice)
      }
      buttons.append(makeButton(t('common.save'),()=>finish('save')),makeButton(t('native.dontSave'),()=>finish('discard')),makeButton(t('common.cancel'),()=>finish('cancel')))
      d.append(h,p,buttons); document.body.append(d)
      d.addEventListener('cancel',e=>{e.preventDefault();finish('cancel')})
      try { d.showModal(); (buttons.lastElementChild as HTMLElement)?.focus() } catch { d.remove();resolve('cancel') }
    }).finally(()=>{pendingConfirm=null}) as Promise<UnsavedChoice>
    return pendingConfirm
  }
  async function cacheFile(file: File, path: string): Promise<OpenedFile> {
    const data = await ingest(file)
    const record: StoredLesson = { path, name: lessonName(file.name), bytes: data.bytes, openedAt: Date.now(), recent: true }
    // Opening a file does not depend on local storage availability. The
    // original file remains on disk. Save/recents will fail honestly if
    // the browser's storage is disabled.
    try { await write('lesson:' + path, record) } catch { dropped.set(path,file) }
    return { path, name: record.name, bytes: copy(record.bytes) }
  }
  const api: TeachBoardApi = {
    platform: /Mac/.test(navigator.platform) ? 'darwin' : /Win/.test(navigator.platform) ? 'win32' : 'linux',
    appName: APP.appName, appVersion: APP.version, isE2E: false, isWeb: true,
    async openDocument(path) {
      if (path) {
        const file = dropped.get(path)
        if (file) { dropped.delete(path); return cacheFile(file,path) }
        const record = await read<StoredLesson>('lesson:' + path)
        if (!record) return null
        await write('lesson:' + path,{...record,openedAt:Date.now(),recent:true})
        return { path, name: record.name, bytes: copy(record.bytes) }
      }
      const [file] = await selectFiles('.tboard,application/x-teachboard',false)
      return file ? cacheFile(file,pathFor(file.name)) : null
    },
    async saveDocument({path,bytes,suggestedName}) {
      validateBytes(bytes)
      const name = lessonName(suggestedName)
      const key = path || pathFor(name)
      const record: StoredLesson = {path:key,name: key.split('/').pop() ?? name,bytes:copy(bytes),openedAt:Date.now(),recent:true}
      // Commit the actual editable package before claiming success. On first
      // Save or Save As also deliver a portable .tboard download.
      await write('lesson:' + key,record)
      if (!path) download(bytes,record.name)
      return key
    },
    confirmUnsaved,
    getPathForFile(file) {
      if(!file.name.toLowerCase().endsWith('.tboard') || file.size>MAX_FILE) return ''
      const path=pathFor(file.name);dropped.set(path,file)
      if(dropped.size>16)dropped.delete(dropped.keys().next().value!)
      return path
    },
    async pickFiles(kind) {
      const accept = kind === 'pdf' ? '.pdf,application/pdf' : kind === 'image' ? 'image/*' : 'image/*,.svg,.tboard'
      const files = await selectFiles(accept,true)
      return Promise.all(files.slice(0,50).map(ingest))
    },
    async saveExport({bytes,defaultName}) {validateBytes(bytes);download(bytes,defaultName);return nameOnly(defaultName)},
    async saveRecordingBlob(blob, defaultName) {
      if (!(blob instanceof Blob) || !blob.size) throw new Error('Invalid recording')
      const name = nameOnly(defaultName)
      if (!/\.(webm|mp4|ogg|wav|mp3|m4a)$/i.test(name)) throw new Error('Invalid recording format')
      // The recorder already stops at its memory threshold. A final chunk can
      // cross that threshold; do not reject the only captured recording or copy it.
      downloadBlob(blob, name)
      return name
    },
    async saveExportMany({files}) {
      const archive: Record<string, Uint8Array> = Object.create(null)
      let total=0
      for(const file of files){validateBytes(file.bytes);total+=file.bytes.byteLength;if(total>MAX_FILE)throw new Error('Export archive exceeds 256 MiB');let n=nameOnly(file.name),i=2;while(archive[n]) n=i+++'-'+nameOnly(file.name);archive[n]=file.bytes}
      download(zipSync(archive,{level:0}),'TeachBoard-pages.zip');return 'TeachBoard-pages.zip'
    },
    async printPages({pages,title}) {
      if (!pages.length) return false
      const frame=document.createElement('iframe');frame.title='Print';frame.style.cssText='position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
      document.body.append(frame)
      const win=frame.contentWindow,doc=frame.contentDocument
      if(!win||!doc){frame.remove();return false}
      doc.title=String(title).slice(0,200)
      const style=doc.createElement('style');style.textContent='@page { margin: 0; } body{margin:0} img{display:block;width:100%;height:auto;break-after:page;object-fit:contain} img:last-child{break-after:auto}';doc.head.append(style)
      const urls:string[]=[]
      const cleanup=()=>{urls.forEach(u=>URL.revokeObjectURL(u));frame.remove()}
      try {
        for(const page of pages){validateBytes(page.png);const u=URL.createObjectURL(new Blob([copy(page.png)],{type:'image/png'}));urls.push(u);const img=doc.createElement('img');img.alt='';img.src=u;doc.body.append(img);await img.decode()}
        win.addEventListener('afterprint',cleanup,{once:true});win.focus();win.print();window.setTimeout(cleanup,60_000);return true
      } catch {cleanup();return false}
    },
    showItemInFolder() { /* The browser cannot reveal host filesystem paths; the file is in Downloads. */ },
    async listRecent() {
      return (await listByPrefix<StoredLesson>('lesson:')).filter(r=>r.recent).sort((a,b)=>b.openedAt-a.openedAt).slice(0,20).map(({path,name,openedAt})=>({path,name,openedAt}))
    },
    async clearRecent() {
      // Clearing the recent list must never delete editable saved lessons.
      const records = await listByPrefix<StoredLesson>('lesson:')
      await Promise.all(records.filter(r=>r.recent).map(r=>write('lesson:'+r.path,{...r,recent:false})))
    },
    async readStore(name) {
      const value=await read('prefs:'+name)
      if(value!==undefined)return value
      // Migrate the original public preview's local settings without deleting them.
      try{const raw=localStorage.getItem('mathboard-preview:store:'+name);if(raw){const parsed=JSON.parse(raw);await write('prefs:'+name,parsed);return parsed}}catch{}
      return name==='settings'?{language:'ar'}:null
    },
    async writeStore(name,value) {await write('prefs:'+name,value)},
    async writeRecovery(entry,bytes) {validateBytes(bytes);await write('recovery:'+entry.id,{...entry,bytes:copy(bytes)} satisfies StoredRecovery)},
    async listRecovery() {return (await listByPrefix<StoredRecovery>('recovery:')).sort((a,b)=>b.savedAt-a.savedAt).map(({id,title,originalPath,savedAt})=>({id,title,originalPath,savedAt}))},
    async readRecovery(id) {const r=await read<StoredRecovery>('recovery:'+id);return r?copy(r.bytes):null},
    async clearRecovery(id) {await remove('recovery:'+id)},
    setTitle(title) {document.title=title;dirty=title.startsWith('• ')},
    async setFullScreen(on) {
      try{if(on&&!document.fullscreenElement)await document.documentElement.requestFullscreen();else if(!on&&document.fullscreenElement)await document.exitFullscreen()}catch{}
      return Boolean(document.fullscreenElement)
    },
    setTheme() {},
    updateMenu(state) {menuState=state},
    popupAppMenu(x,y) {void menuPopup(x,y)},
    closeConfirmed() {dirty=false},
    onMenuCommand(cb) {callbacks.add(cb);return()=>callbacks.delete(cb)},
    onOpenFile() {return()=>{}},
    onRequestClose() {return()=>{}},
    onFullScreenChanged(cb) {fullscreen.add(cb);return()=>fullscreen.delete(cb)}
  }
  document.addEventListener('fullscreenchange',()=>fullscreen.forEach(cb=>cb(Boolean(document.fullscreenElement))))
  window.addEventListener('beforeunload',(e)=>{if(dirty || pendingRecording.hasUnsaved()){e.preventDefault();e.returnValue=''}})
  return api
}
