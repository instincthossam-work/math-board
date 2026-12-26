from playwright.sync_api import sync_playwright,expect
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
import os
DIST=os.environ.get('TEACHBOARD_DIST',str(Path(__file__).resolve().parents[2]/'dist-web'))
CHROMIUM=os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE')
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
s=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=DIST));Thread(target=s.serve_forever,daemon=True).start();url='http://127.0.0.1:'+str(s.server_port)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=CHROMIUM,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 pg=b.new_page(viewport={'width':1440,'height':900});errors=[]
 # Controlled test-only denial, never asks actual device permissions.
 pg.add_init_script("""Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>Promise.reject(new DOMException('Synthetic permission denial','NotAllowedError')),configurable:true})""")
 pg.on('pageerror',lambda e:errors.append(str(e)));pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') or r.request.url.startswith('data:') else r.abort())
 pg.goto(url);pg.locator('.dock').wait_for()
 pg.locator('[data-tool="teaching"]').click();pg.get_by_role('button',name='كاميرا المعلم',exact=True).click()
 expect(pg.locator('.floating').get_by_text('تم رفض الوصول إلى الكاميرا',exact=False)).to_be_visible(timeout=10000)
 pg.locator('.floating__head button').click()
 pg.locator('[data-tool="teaching"]').click();pg.get_by_role('button',name='مسجّل الدرس',exact=True).click()
 rec=pg.locator('.recording-dock');rec.locator('.recorder__mode select').select_option('boardMic');rec.get_by_role('button',name='بدء التسجيل').click()
 expect(rec.get_by_text('تم رفض الوصول إلى الميكروفون',exact=False)).to_be_visible(timeout=10000)
 assert pg.locator('.stage').evaluate('(e)=>getComputedStyle(e,"::after").borderTopWidth')=='0px'
 assert not errors;print('PASS controlled camera/microphone denied UI, no hardware requested, recording outline not erroneously active')
 b.close()
s.shutdown()
