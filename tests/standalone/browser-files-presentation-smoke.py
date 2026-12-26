from playwright.sync_api import sync_playwright,expect
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from reportlab.pdfgen import canvas
from PIL import Image,ImageDraw
from pathlib import Path
import os,tempfile
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(os.environ.get('TEACHBOARD_TEST_OUTPUT',tempfile.mkdtemp(prefix='teachboard-files-')))
OUT.mkdir(parents=True,exist_ok=True)
DIST=os.environ.get('TEACHBOARD_DIST',str(ROOT/'dist-web'))
CHROMIUM=os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE')
import json,zipfile,io,re
root=DIST
pdf=str(OUT/'teachboard-synthetic-source.pdf');im=str(OUT/'teachboard-synthetic-resource.png')
c=canvas.Canvas(pdf,pagesize=(500,300));c.drawString(36,250,'TeachBoard PDF test (page 1)');c.setFillColorRGB(.1,.6,.4);c.rect(40,70,300,100,fill=1);c.showPage();c.setPageSize((300,500));c.drawString(36,450,'Page 2');c.circle(150,230,75,fill=1);c.showPage();c.save()
image=Image.new('RGB',(240,120),'white');draw=ImageDraw.Draw(image);draw.rectangle((10,10,230,110),fill='#0f8b78');draw.ellipse((80,20,160,100),fill='white');image.save(im)
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=root));Thread(target=server.serve_forever,daemon=True).start();url='http://127.0.0.1:'+str(server.server_port)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=CHROMIUM,headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);ctx=b.new_context(viewport={'width':1440,'height':900},accept_downloads=True)
 pg=ctx.new_page();pg.set_default_timeout(8000);errors=[];warnings=[];network=[]
 pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('console',lambda m:warnings.append(m.type+': '+m.text) if m.type in ('error','warning') else None)
 pg.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url) or r.request.url.startswith('blob:') or r.request.url.startswith('data:') else (network.append(r.request.url),r.abort()))
 pg.goto(url);pg.locator('.dock').wait_for()
 def tool(t):pg.locator('[data-tool="'+t+'"]').click()
 def document():
  data=pg.evaluate('''async()=>{const r=await window.teachboard.listRecent();const f=await window.teachboard.openDocument(r[0].path);return Array.from(f.bytes)}''')
  z=zipfile.ZipFile(io.BytesIO(bytes(data)));return json.loads(z.read('document.json')),z.namelist()
 def save(first=False):
  if first:
   with pg.expect_download() as d:pg.locator('.topbar__left button[aria-label^="حفظ"]').click()
   d.value.save_as(str(OUT/'teachboard-extra-native.tboard'))
  else:pg.locator('.topbar__left button[aria-label^="حفظ"]').click()
  pg.wait_for_function("!document.title.startsWith('• ')");pg.wait_for_timeout(100)
 def nobj(doc):return sum(len(p['objects']) for s in doc['sections'] for p in s['pages'])
 # Original PDF import UI, file chooser, 2 imported pages and distinct aspect ratios.
 tool('insert')
 with pg.expect_file_chooser() as f:pg.get_by_role('button',name='PDF كصفحات…',exact=True).click()
 f.value.set_files(pdf);expect(pg.locator('.pages__total')).to_have_text('3',timeout=20000)
 save(True);d,files=document();assert len(d['sections'])==2 and len(d['sections'][1]['pages'])==2
 p1,p2=d['sections'][1]['pages'];assert p1['width']>p1['height'] and p2['width']<p2['height']
 assert p1['background']['imageAssetId'] and p2['background']['imageAssetId']
 print('PASS PDF import 2 pages with native image assets and landscape/portrait',p1['width'],p1['height'],p2['width'],p2['height'])
 # Export the actual 3-page lesson via original PDF UI.
 pg.locator('.topbar__right button[aria-label^="تصدير"]').click()
 expect(pg.locator('.dialog')).to_be_visible()
 pg.locator('.dialog [role=radio]').filter(has_text='قياسية').click()
 with pg.expect_download(timeout=30000) as de:pg.locator('.dialog').get_by_role('button',name='تصدير',exact=True).click()
 de.value.save_as(str(OUT/'teachboard-extra-export.pdf'))
 from pypdf import PdfReader
 assert len(PdfReader(str(OUT/'teachboard-extra-export.pdf')).pages)==3
 print('PASS actual 3-page PDF export')
 # Go to original page, insert image as actual editable object.
 pg.locator('.pages .thumb').first.click();tool('insert')
 with pg.expect_file_chooser() as ff:pg.get_by_role('button',name='صورة من ملف…',exact=True).click()
 ff.value.set_files(im);pg.wait_for_timeout(400);save()
 d,files=document();assert any(o['type']=='image' for o in d['sections'][0]['pages'][0]['objects'])
 print('PASS editable image object import')
 # Add same image to reusable resource library (actual UI + persisted store).
 tool('teaching');pg.get_by_role('button',name='مكتبة الموارد',exact=True).click();expect(pg.locator('.drawer')).to_be_visible();pg.get_by_role('tab',name='مكتبتي',exact=True).click()
 with pg.expect_file_chooser() as fi:pg.locator('.drawer button[aria-label="إضافة صور إلى هذه المجموعة"]').first.click()
 fi.value.set_files(im)
 pg.wait_for_timeout(450)
 resources=pg.evaluate('window.teachboard.readStore("resources")')
 assert resources and any(item['name'].startswith('teachboard-synthetic-resource') for g in resources['groups'] for item in g['items'])
 print('PASS reusable image resource persisted via IndexedDB')
 # Insert resource from library and verify editable objects.
 pg.locator('.drawer button[data-tip*="teachboard-synthetic-resource"]').first.click();pg.wait_for_timeout(200);save()
 d,_=document();assert sum(o['type']=='image' for o in d['sections'][0]['pages'][0]['objects'])>=2
 print('PASS resource inserted into editable lesson')
 # Present from current page, navigation and temporary ink must not change document.
 before=document()[0];pg.locator('.topbar .present-btn').click();expect(pg.locator('.present')).to_be_visible()
 pg.locator('.present button[aria-label="الصفحة التالية"]').click();expect(pg.locator('.present-bar__count')).to_have_text('2 / 3')
 pg.locator('.present button[aria-label="حبر مؤقت (D)"]').click();pg.mouse.move(400,250);pg.mouse.down();pg.mouse.move(600,380,steps=10);pg.mouse.up()
 pg.locator('.present button[aria-label="إنهاء العرض (Esc)"]').click();expect(pg.locator('.present')).to_have_count(0)
 assert not pg.title().startswith('• ')
 assert document()[0]==before
 print('PASS original presentation navigation/temp ink does not alter lesson')
 # Actual local MathJax editor.
 tool('math');pg.mouse.click(650,350);expect(pg.locator('.math-dialog')).to_be_visible();pg.locator('.math-input').fill(r'\frac{a}{b}+\sqrt{x}')
 expect(pg.locator('.math-preview img')).to_be_visible(timeout=10000);pg.locator('.math-dialog').get_by_role('button',name='إدراج',exact=True).click();pg.wait_for_timeout(150);save()
 d,_=document();assert any(o['type']=='math' for o in d['sections'][0]['pages'][0]['objects'])
 print('PASS actual offline MathJax editable equation')
 # Reload and verify library persisted, then no permission devices requested.
 pg.reload();expect(pg.locator('.dock')).to_be_visible()
 assert (pg.evaluate('window.teachboard.readStore("resources")') or {}).get('groups')
 print('PASS resource persisted after reload')
 print('errors',errors,'warnings',warnings[:12],'external',network);assert not errors and not network
 ctx.close();b.close()
server.shutdown()
