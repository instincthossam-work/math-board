"""Actual web editor: fail Save, close/reopen, then download board video."""
from playwright.sync_api import sync_playwright, expect
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import tempfile, os
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='teachboard-recording-retention-'))
DIST=os.environ.get('TEACHBOARD_DIST',str(ROOT/'dist-web'))
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=DIST))
Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 c=b.new_context(viewport={'width':1440,'height':900},accept_downloads=True);pg=c.new_page();errors=[];external=[]
 pg.on('pageerror',lambda e:errors.append(str(e)))
 pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') else (external.append(r.request.url),r.abort()))
 pg.goto(url);expect(pg.locator('.dock')).to_be_visible()
 def open_recorder():
  pg.locator('[data-tool="teaching"]').click();pg.get_by_role('button',name='مسجّل الدرس',exact=True).click()
  expect(pg.locator('.recording-dock')).to_be_visible()
 def close_recorder():
  pg.locator('.recording-dock__title button').click();expect(pg.locator('.recording-dock')).not_to_be_visible()
 def start():
  rec.locator('.recorder__mode select').select_option('board');rec.get_by_role('button',name='بدء التسجيل').click()
  expect(rec.locator('[data-record-status="recording"]')).to_be_visible(timeout=8000);pg.wait_for_timeout(900)
  pg.mouse.move(220,220);pg.mouse.down();pg.mouse.move(460,290,steps=12);pg.mouse.up();pg.wait_for_timeout(500)
 open_recorder();rec=pg.locator('.recording-dock');start()
 rec.get_by_role('button',name='إنهاء').click();expect(rec.locator('[data-record-status="done"]')).to_be_visible(timeout=12000)
 expect(rec.locator('video')).to_be_visible()
 pg.evaluate('''()=>{const save=window.teachboard.saveRecordingBlob.bind(window.teachboard);window.teachboard.saveRecordingBlob=async (...args)=>{window.teachboard.saveRecordingBlob=save;throw new Error('Forced download denial')}}''')
 rec.get_by_role('button',name='حفظ التسجيل…').click();expect(pg.locator('.toast--error')).to_contain_text('Forced download denial')
 expect(rec.get_by_role('button',name='تسجيل جديد')).to_be_disabled()
 close_recorder();open_recorder();expect(rec.locator('video')).to_be_visible(timeout=8000)
 with pg.expect_download() as event:rec.get_by_role('button',name='حفظ التسجيل…').click()
 target=OUT/'download.webm';event.value.save_as(str(target));assert target.stat().st_size>1000 and target.read_bytes()[:4]==bytes.fromhex('1a45dfa3')
 close_recorder();open_recorder();expect(rec.locator('video')).to_be_visible()
 rec.get_by_role('button',name='تسجيل جديد').click()
 expect(rec.locator('[data-record-status="recording"]')).to_be_visible(timeout=8000);pg.wait_for_timeout(1300)
 # Close while capturing, quickly reopen. Final chunk must survive.
 close_recorder();open_recorder();expect(rec.locator('[data-record-status="done"]')).to_be_visible(timeout=12000)
 with pg.expect_download() as event:rec.get_by_role('button',name='حفظ التسجيل…').click()
 target2=OUT/'close-during-recording.webm';event.value.save_as(str(target2));assert target2.stat().st_size>1000
 assert not errors and not external,(errors,external)
 c.close();b.close();print('PASS failed download and active dismiss/reopen retain real board video')
server.shutdown()
