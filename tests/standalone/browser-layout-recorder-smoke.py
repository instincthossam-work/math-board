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
import json
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=DIST));Thread(target=server.serve_forever,daemon=True).start();url='http://127.0.0.1:'+str(server.server_port)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=CHROMIUM,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'])
 passed=0
 for w,h in [(360,800),(390,844),(768,1024),(1024,768),(1366,768),(1912,897),(1920,1080)]:
  c=b.new_context(viewport={'width':w,'height':h},has_touch=w<=768,device_scale_factor=1)
  pg=c.new_page();pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') else r.abort());pg.goto(url);pg.locator('.dock').wait_for();pg.wait_for_timeout(300)
  result=pg.evaluate('''()=>{let r=s=>document.querySelector(s)?.getBoundingClientRect().toJSON();const rects=['.dock','.pbar','.page-nav'].map(r);const controls=[...document.querySelectorAll('.topbar button')].filter(e=>getComputedStyle(e).display!=='none').map(e=>e.getBoundingClientRect().toJSON());return {width:document.documentElement.scrollWidth,rects,controls,stage:r('.stage'),pages:r('.pages'),tools:document.querySelectorAll('[data-tool]').length,fit:[...document.querySelectorAll('.topbar button')].find(e=>e.getAttribute('aria-label')?.startsWith('ملاءمة'))?.getBoundingClientRect().toJSON()}}''')
  assert result['width']==w,result
  assert result['tools']>=16
  assert result['fit'] and result['fit']['width']>0
  for q in result['rects']+result['controls']:
   assert q['x']>=-2 and q['y']>=-2 and q['right']<=w+2 and q['bottom']<=h+2,(w,h,q)
  def overlap(a,b):return min(a['right'],b['right'])-max(a['left'],b['left'])>2 and min(a['bottom'],b['bottom'])-max(a['top'],b['top'])>2
  assert not overlap(result['rects'][0],result['rects'][1]) and not overlap(result['rects'][0],result['rects'][2]),(w,h,result['rects'])
  if w<=900:
   assert not result['pages'] and abs(result['stage']['width']-w)<2
   pg.locator('.topbar__left button[aria-label^="لوحة الصفحات"]').click();assert pg.locator('.pages').is_visible()
   assert abs(pg.locator('.stage').bounding_box()['width']-w)<2
   pg.locator('.topbar__left button[aria-label^="لوحة الصفحات"]').click()
  if w in [390,768,1912]:pg.screenshot(path=str(OUT/f'teachboard-actual-{w}.png'))
  print('PASS actual viewport',w,h,'tool count',result['tools'],'stage',result['stage']['width']);passed+=1;c.close()
 # Board-only recorder UI. No microphone/camera access is requested.
 c=b.new_context(viewport={'width':1440,'height':900},accept_downloads=True);pg=c.new_page();errors=[]
 pg.on('pageerror',lambda e:errors.append(str(e)));pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') else r.abort())
 pg.goto(url);pg.locator('.dock').wait_for();pg.locator('[data-tool="teaching"]').click();pg.get_by_role('button',name='مسجّل الدرس',exact=True).click()
 rec=pg.locator('.recording-dock');expect(rec).to_be_visible();rec.locator('.recorder__mode select').select_option('board');rec.get_by_role('button',name='بدء التسجيل').click()
 try:
  expect(rec.locator('[data-record-status="recording"]')).to_be_visible(timeout=8000)
  assert rec.locator('.recorder__configuration').is_hidden()
  assert pg.locator('.stage').bounding_box()['y']+pg.locator('.stage').bounding_box()['height']<=rec.bounding_box()['y']+2
  assert pg.locator('.stage').evaluate('(e)=>getComputedStyle(e,"::after").borderTopWidth')=='2px'
  pg.mouse.move(200,200);pg.mouse.down();pg.mouse.move(550,280,steps=15);pg.mouse.up();pg.wait_for_timeout(800)
  pg.screenshot(path=str(OUT/'teachboard-actual-recorder.png'))
  rec.get_by_role('button',name='إيقاف مؤقت').click();expect(rec.locator('[data-record-status="paused"]')).to_be_visible()
  rec.get_by_role('button',name='استئناف').click();expect(rec.locator('[data-record-status="recording"]')).to_be_visible()
  rec.get_by_role('button',name='إنهاء').click();expect(rec.locator('[data-record-status="done"]')).to_be_visible(timeout=12000)
  assert rec.locator('video').count()==1
  print('PASS actual board-only MediaRecorder, compact off-canvas chrome, pause/resume/stop/video')
 except Exception as e:
  print('RECORDER ERROR',str(e)[:500],rec.inner_text()[:400],errors)
  raise
 assert not errors
 c.close();b.close();print('PASS',passed,'actual layout widths')
server.shutdown()
