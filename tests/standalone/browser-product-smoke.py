from playwright.sync_api import sync_playwright, expect
import os,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(os.environ.get("TEACHBOARD_TEST_OUTPUT",tempfile.mkdtemp(prefix="teachboard-e2e-")))
OUT.mkdir(parents=True,exist_ok=True)
DIST=os.environ.get("TEACHBOARD_DIST",str(ROOT/"dist-web"))
CHROMIUM=os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE")
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import json,zipfile,io,math
root=DIST
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root));Thread(target=server.serve_forever,daemon=True).start();url='http://127.0.0.1:'+str(server.server_port)
def doc_bytes(pg):
 data=pg.evaluate('''async()=>{const a=await window.teachboard.listRecent();if(!a.length)return [];const f=await window.teachboard.openDocument(a[0].path);return Array.from(f.bytes)}''')
 return bytes(data)
def native_doc(pg):return json.loads(zipfile.ZipFile(io.BytesIO(doc_bytes(pg))).read('document.json'))
def pages(d):return [p for s in d['sections'] for p in s['pages']]
def objs(pg):return pages(native_doc(pg))[0]['objects']
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=CHROMIUM,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 ctx=b.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
 pg=ctx.new_page();pg.set_default_timeout(6500);errors=[];console=[];external=[]
 pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('console',lambda m:console.append(m.type+': '+m.text) if m.type=='error' else None)
 pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') else (external.append(r.request.url),r.abort()))
 pg.goto(url);expect(pg.locator('.dock')).to_be_visible();pg.wait_for_timeout(250)
 def tool(t):pg.locator('[data-tool="'+t+'"]').click()
 def viewport():
  r=pg.locator('.stage').bounding_box(); w,h=r['width'],r['height'];m={'l':12 if w<=1080 else 28,'r':12 if w<=1080 else 28,'t':24,'b':188 if w<=1080 else 136};z=min((w-m['l']-m['r'])/1920,(h-m['t']-m['b'])/1080)
  return r['x']+m['l']+(w-m['l']-m['r']-1920*z)/2, r['y']+m['t']+(h-m['t']-m['b']-1080*z)/2,z
 def xy(x,y):
  a,b,z=viewport();return a+x*z,b+y*z
 def stroke(pts):
  pg.mouse.move(*xy(*pts[0]));pg.mouse.down()
  for pt in pts[1:]:pg.mouse.move(*xy(*pt),steps=2)
  pg.mouse.up();pg.wait_for_timeout(80)
 def save(first=False):
  if first:
   with pg.expect_download() as event:pg.locator('.topbar__left button[aria-label^="حفظ"]').click()
   event.value.save_as(str(OUT/'TeachBoard-lesson-test.tboard'))
  else:pg.locator('.topbar__left button[aria-label^="حفظ"]').click()
  pg.wait_for_function("!document.title.startsWith('• ')");pg.wait_for_timeout(150)
 def base():return pg.locator('.canvas-layer').first.evaluate('(c)=>c.toDataURL()')
 # Rename actual lesson, draw vector ink in the actual canvas.
 pg.locator('.doc-title__btn').click();pg.locator('.doc-title__input').fill('درس فيثاغورس');pg.locator('.doc-title__input').press('Enter')
 tool('pen');blank=base()
 stroke([(200+i*16,350+(i%2)*8) for i in range(35)])
 ink=base();assert ink!=blank
 pg.locator('.topbar__center button[aria-label^="تراجع"]').click();pg.wait_for_timeout(100);assert base()==blank
 pg.locator('.topbar__center button[aria-label^="إعادة"]').click();pg.wait_for_timeout(100);assert base()==ink
 save(True);doc=native_doc(pg);assert doc['title']=='درس فيثاغورس' and len(pages(doc))==1 and pages(doc)[0]['objects'][0]['type']=='stroke'
 baseline=objs(pg)[0];print('PASS real vector pen, undo/redo, .tboard download/IDB',len(baseline['points']))
 # Refine the selected object, save and inspect native rawPoints then restore.
 tool('select');pg.mouse.click(*xy(200,350));pg.keyboard.press('Control+a')
 expect(pg.get_by_test_id('ink-refine')).to_be_visible()
 pg.get_by_test_id('ink-refine').click();save();refined=objs(pg)[0]
 assert refined['rawPoints']==baseline['points'] and refined['points']!=baseline['points']
 pg.get_by_test_id('ink-restore').click();save();assert objs(pg)[0]['points']==baseline['points'] and 'rawPoints' not in objs(pg)[0]
 print('PASS integrated reversible ink refine/restore persists through native lesson save')
 # Native editable shape and text on the original board.
 tool('shape');stroke([(900,280),(1280,550)])
 tool('text');pg.mouse.click(*xy(1070,720));pg.wait_for_timeout(100)
 editor=pg.locator('.text-editor')
 expect(editor).to_be_visible();editor.fill('نظرية فيثاغورس');editor.press('Control+Enter');pg.mouse.click(*xy(1650,820));pg.wait_for_timeout(100)
 # Avoid creating second empty text draft after a click: select tool.
 tool('select');save()
 a=objs(pg);assert any(o['type']=='shape' for o in a),a
 assert any(o['type']=='text' and 'فيثاغورس' in str(o) for o in a),a
 print('PASS native shape/text objects',[(o['type'],o['id']) for o in a])
 # Calculator actual teaching flyout, numeric/exact/matrix, insert result.
 tool('teaching');pg.get_by_role('button',name='الحاسبة',exact=True).click();calc=pg.locator('.rich-scicalc')
 expect(calc).to_be_visible()
 calc.locator('input').first.fill('sin(30)');calc.locator('input').first.press('Enter')
 expect(calc.locator('output')).to_have_text('0.5')
 calc.get_by_role('button',name='S⇔D').click();expect(calc.locator('output')).to_have_text('1/2')
 calc.get_by_role('button',name='وضع النتيجة على الصفحة').click();pg.wait_for_timeout(100)
 calc.locator('select[aria-label="وضع الآلة"]').select_option('matrix');calc.get_by_role('button',name='A×B',exact=True).click();expect(calc.locator('output')).to_contain_text('19')
 calc.locator('select[aria-label="وضع الآلة"]').select_option('exact');calc.get_by_role('button',name='احسب بدقة').click();pg.wait_for_timeout(200);print('exact output',calc.locator('output').inner_text());expect(calc.locator('output')).not_to_contain_text('جارٍ الحساب')
 assert 'sqrt' in calc.locator('output').inner_text().lower() or '√' in calc.locator('output').inner_text()
 pg.locator('.floating').filter(has=calc).locator('.floating__head button').click();save()
 print('PASS scientific calculator DEG/ratio/matrix/exact worker + result insertion');pg.screenshot(path=str(OUT/'teachboard-actual-editor-objects.png'))
 # Page + section original UI, actual native lesson structure.
 pg.locator('.pages__actions button[aria-label="صفحة جديدة"]').click();pg.wait_for_timeout(100)
 pg.locator('.pages__actions button[aria-label="قسم جديد"]').click();pg.wait_for_timeout(100)
 save();d=native_doc(pg);assert len(d['sections'])>=2 and len(pages(d))>=3,(len(d['sections']),len(pages(d)))
 print('PASS original native sections/pages',len(d['sections']),len(pages(d)))
 # Browser new/open file and explicit unsaved cancel; never silent discard.
 tool('pen');stroke([(200,200),(400,280)])
 pg.locator('.topbar__left button[aria-label="القائمة"]').click()
 pg.locator('.tb-web-menu button').filter(has_text='درس جديد').first.click()
 expect(pg.locator('.tb-web-confirm')).to_be_visible()
 pg.locator('.tb-web-confirm button').last.click();assert pg.title().startswith('• ')
 pg.locator('.topbar__left button[aria-label="القائمة"]').click()
 pg.locator('.tb-web-menu button').filter(has_text='درس جديد').first.click()
 pg.locator('.tb-web-confirm button').nth(1).click();expect(pg.locator('.pages__total')).to_have_text('1')
 # Open first portable .tboard from actual browser file picker.
 with pg.expect_file_chooser() as ch:pg.locator('.topbar__left button[aria-label^="فتح"]').click()
 ch.value.set_files(str(OUT/'TeachBoard-lesson-test.tboard'));pg.wait_for_timeout(250)
 expect(pg.locator('.doc-title__btn')).to_have_text('درس فيثاغورس')
 assert len(pages(native_doc(pg)))==1
 print('PASS explicit unsaved confirmation/cancel; actual .tboard file chooser re-open')
 # Recovery after dirty change persisted by actual original App recovery timer.
 tool('pen');stroke([(650,540),(750,650),(850,540)])
 for i in range(30):
  if pg.evaluate('window.teachboard.listRecovery()'):break
  pg.wait_for_timeout(500)
 assert pg.evaluate('window.teachboard.listRecovery()')
 pg.on('dialog', lambda d:d.accept());pg.reload();expect(pg.locator('.dialog')).to_be_visible(timeout=8000)
 print('recovery text:',pg.locator('.dialog').inner_text()[:180])
 assert 'استرداد' in pg.locator('.dialog').inner_text()
 pg.locator('.dialog').get_by_role('button',name='استرداد',exact=True).first.click();pg.wait_for_timeout(250)
 assert pg.title().startswith('• ')
 print('PASS actual IndexedDB crash recovery & reload')
 # User-facing real screenshot of current ink and original editor.
 pg.screenshot(path=str(OUT/'teachboard-original-runtime-lesson.png'))
 print('errors',errors,'console',console,'external',external);assert not errors and not external
 ctx.close()
 b.close()
server.shutdown()
