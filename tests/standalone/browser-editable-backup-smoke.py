"""Exercise the real web editor, portable lesson backup and forced quota failure."""
from playwright.sync_api import sync_playwright, expect
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import tempfile, os, json, zipfile

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(tempfile.mkdtemp(prefix='teachboard-backup-e2e-'))
DIST = os.environ.get('TEACHBOARD_DIST', str(ROOT/'dist-web'))
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=DIST))
Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}'

def read_lesson(path):
    with zipfile.ZipFile(path) as z:
        assert z.testzip() is None
        return json.loads(z.read('document.json'))

def pages(doc): return [p for s in doc['sections'] for p in s['pages']]
def math_objects(doc): return [o for p in pages(doc) for o in p['objects'] if o['type']=='math']

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'), headless=True, args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
    ctx = browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
    pg = ctx.new_page(); pg.set_default_timeout(10000)
    errors=[]; external=[]
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') else (external.append(r.request.url),r.abort()))
    pg.goto(url); expect(pg.locator('.dock')).to_be_visible(); pg.wait_for_timeout(250)
    save = pg.locator('.topbar__left button[aria-label^="حفظ في هذا المتصفح"]')
    def backup(name):
        pg.locator('.topbar__left button[aria-label="القائمة"]').click()
        with pg.expect_download() as event:
            pg.get_by_role('button',name='تنزيل درس قابل للتعديل (.tboard)',exact=True).click()
        target = OUT/name; event.value.save_as(str(target)); return target
    def equation(value):
        pg.locator('[data-tool="math"]').click(); pg.mouse.click(650,350)
        expect(pg.locator('.math-dialog')).to_be_visible(); pg.locator('.math-input').fill(value)
        expect(pg.locator('.math-preview img')).to_be_visible(timeout=10000)
        pg.locator('.math-dialog').get_by_role('button',name='إدراج',exact=True).click()
        expect(pg.locator('.math-dialog')).not_to_be_visible()
    pg.locator('.doc-title__btn').click(); pg.locator('.doc-title__input').fill('درس عربي محفوظ'); pg.locator('.doc-title__input').press('Enter')
    pg.locator('.pages__actions button[aria-label="صفحة جديدة"]').click(); expect(pg.locator('.pages__total')).to_have_text('2')
    with pg.expect_download() as event: save.click()
    initial=OUT/'initial.tboard'; event.value.save_as(str(initial)); pg.wait_for_function("!document.title.startsWith('• ')")
    assert len(pages(read_lesson(initial))) == 2
    with pg.expect_file_chooser() as chooser: pg.locator('.topbar__left button[aria-label^="فتح"]').click()
    chooser.value.set_files(str(initial)); expect(pg.locator('.doc-title__btn')).to_have_text('درس عربي محفوظ'); pg.wait_for_timeout(250)
    equation('x^2+73')
    save.click(); pg.wait_for_function("!document.title.startsWith('• ')")
    expect(pg.locator('.toast__msg').filter(has_text='في هذا المتصفح').last).to_be_visible()
    updated=backup('updated.tboard'); current=read_lesson(updated)
    assert len(pages(current))==2 and '73' in str(math_objects(current))
    assert not math_objects(read_lesson(initial)), 'Initial disk file must not be silently overwritten'
    # Actual storage failure rather than mocking api.saveDocument, and count
    # all lesson writes so the export cannot simply mask the failing save.
    pg.evaluate('''() => {const put=IDBObjectStore.prototype.put; window.failedLessonWrites=0; IDBObjectStore.prototype.put=function(value,key){if(String(key).startsWith('lesson:')){window.failedLessonWrites++;throw new DOMException('Forced quota failure','QuotaExceededError')}return put.call(this,value,key)}}''')
    equation('y^2+91'); save.click()
    expect(pg.locator('.toast--error .toast__msg').filter(has_text='تعذّر الحفظ في هذا المتصفح')).to_be_visible()
    assert pg.title().startswith('• ')
    before=pg.evaluate('window.failedLessonWrites'); assert before==1
    emergency=backup('emergency.tboard'); recovered=read_lesson(emergency)
    assert len(pages(recovered))==2 and '73' in str(math_objects(recovered)) and '91' in str(math_objects(recovered))
    assert pg.evaluate('window.failedLessonWrites')==before, 'Backup must not attempt any lesson writes'
    assert pg.title().startswith('• '), 'Backup must not falsely mark local save successful'
    # Open the portable snapshot in a new isolated browser profile.
    clean=browser.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
    reopened=clean.new_page(); reopened.on('pageerror',lambda e: errors.append(str(e)))
    reopened.goto(url); expect(reopened.locator('.dock')).to_be_visible()
    with reopened.expect_file_chooser() as chooser: reopened.locator('.topbar__left button[aria-label^="فتح"]').click()
    chooser.value.set_files(str(emergency)); expect(reopened.locator('.doc-title__btn')).to_have_text('درس عربي محفوظ'); expect(reopened.locator('.pages__total')).to_have_text('2')
    reopened.wait_for_timeout(200)
    actual=bytes(reopened.evaluate('''async()=>{const a=await window.teachboard.listRecent();const f=await window.teachboard.openDocument(a[0].path);return Array.from(f.bytes)}'''))
    check=OUT/'fresh.tboard'; check.write_bytes(actual); fresh=read_lesson(check)
    assert math_objects(fresh)==math_objects(recovered) and len(pages(fresh))==2
    assert not errors and not external, (errors,external)
    print('PASS two-page Arabic editable lesson: browser-local Save, current portable backup, forced quota failure, independent backup retains dirty state, fresh-profile reopen')
    clean.close(); ctx.close(); browser.close()
server.shutdown()
