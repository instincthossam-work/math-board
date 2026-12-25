from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import threading
from PIL import Image
import io
import os

class Silent(SimpleHTTPRequestHandler):
    def log_message(self, format, *args): pass

server=ThreadingHTTPServer(("127.0.0.1",0),Silent)
threading.Thread(target=server.serve_forever,daemon=True).start()
base=f"http://127.0.0.1:{server.server_port}"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH","/tmp/chromium"),headless=True,args=['--no-sandbox'])
    page=browser.new_page(viewport={"width":1440,"height":1050})
    page.route("**/*",lambda r:r.continue_() if r.request.url.startswith(base) or r.request.url.startswith("data:") else r.abort())
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.goto(base)
    board=page.locator("#board")
    print("board", board.bounding_box())
    for c in ["hwAutoBeautify","hwAuto","hwSnapShapes","hwUniform","hwLayout","hwNormalizeHeight"]:
        assert not page.locator("#"+c).is_checked()
    page.locator("#featuresBtn").click()
    page.locator('[data-tool="handwriting"]').first.click()
    if not page.locator("#featuresDrawer").is_hidden():page.locator("#drawerClose").click()
    board.scroll_into_view_if_needed()
    bounds=board.bounding_box()
    def xy(x,y):
        return bounds["x"]+x*bounds["width"]/1600,bounds["y"]+y*bounds["height"]/1000
    def draw(points):
        page.mouse.move(*xy(*points[0])); page.mouse.down()
        for point in points[1:]:page.mouse.move(*xy(*point))
        page.mouse.up()
    def pixels(x,y,r=8):
        return board.evaluate("""(c,args)=>{const [x,y,r]=args,d=c.getContext("2d").getImageData(x-r,y-r,2*r+1,2*r+1).data;
            let n=0; for(let k=0;k<d.length;k+=4) if(d[k]<110&&d[k+1]<130&&d[k+2]<160)n++; return n;}""",[x,y,r])
    def capture(path):
        png=board.evaluate("(c)=>c.toDataURL('image/png').slice(22)")
        import base64
        Image.open(io.BytesIO(base64.b64decode(png))).save(path)
    # Arabic-like connected body, two pen taps and mathematical radical, jittery straight stroke
    draw([(620,250),(600,280),(550,300),(500,295),(460,270),(440,280),(420,300),(380,298),(350,275)])
    draw([(500,240)]);draw([(520,240)])
    draw([(350,400),(375,402),(390,445),(420,360),(510,360)])
    draw([(350+i*4,520+(0 if i in (0,80) else 2 if i%2 else -2)) for i in range(81)])
    page.wait_for_timeout(250)
    assert not page.locator("#hwQuick").is_hidden()
    assert pixels(500,240)>0 and pixels(520,240)>0
    capture(os.getenv("INK_BEFORE_PNG","/tmp/teachboard-ink-before.png"))
    page.locator("#hwQuickBeautify").click()
    page.wait_for_timeout(400)
    assert pixels(500,240)>0 and pixels(520,240)>0 and pixels(390,445)>0
    capture(os.getenv("INK_AFTER_PNG","/tmp/teachboard-ink-after.png"))
    first=board.evaluate("(c)=>c.toDataURL()")
    page.locator("#hwQuickBeautify").click()
    page.wait_for_timeout(400)
    assert board.evaluate("(c)=>c.toDataURL()")==first, "same setting must not compound"
    # Independent mark on new page must not be overwritten by stale session
    page.locator("#addPage").click()
    page.wait_for_timeout(250)
    assert page.locator("#hwQuick").is_hidden()
    assert pixels(500,240)==0
    # Switch tools and ensure stale ink cannot be replayed onto new edits
    page.locator("#featuresBtn").click()
    page.locator('[data-tool="handwriting"]').first.click()
    if not page.locator("#featuresDrawer").is_hidden():page.locator("#drawerClose").click()
    draw([(310,310)])
    page.locator("#featuresBtn").click()
    page.locator('[data-tool="pen"]').first.click()
    if not page.locator("#featuresDrawer").is_hidden():page.locator("#drawerClose").click()
    assert page.locator("#hwQuick").is_hidden()
    draw([(600,350),(640,360)])
    page.wait_for_timeout(1800)
    assert pixels(630,357)>0
    assert not errors, errors
    print("browser checks passed: safe defaults, dots retained, radical apex, repeated apply idempotent, page isolation, tool-switch isolation; external CDNs blocked")
    browser.close()
server.shutdown()
