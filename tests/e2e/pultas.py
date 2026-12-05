"""Driver for the dashboard under test: real user input in, measurements out.

Rule of the suite: everything the test DOES goes through the browser's input
layer (Playwright mouse/keyboard = CDP Input.dispatchMouseEvent/KeyEvent, touch
= CDP Input.dispatchTouchEvent), aimed at where the element is drawn on screen.
page.evaluate() is used only to READ state (camera, part size, flags) - never
to click a button or call a dashboard function. The only exceptions are named
where they happen (file chooser, lost connection, slow engine)."""
import base64
import io
import json
from pathlib import Path

from PIL import Image, ImageChops

TOOL = "#gl3dTools [data-tool='%s']"
# Readers: pure getters the page already exposes (window.gl3dCamInfo etc.) or
# global variables. They change nothing.
SIZE_JS = "(()=>{const b=slicerMod.bounds(slicerMod.place(slicerRaw,slicerTr)).size;return b.map(v=>+v.toFixed(2))})()"


class Pultas:
    def __init__(self, page, mobile=False, remote=False):
        self.page = page
        self.mobile = mobile
        self.remote = remote     # the real phone's Chrome over CDP
        self.errors = []
        self.shots = []          # (title, png bytes) for the report
        self.cdp = None
        self.shot_sels = ('#printPreviewCard', '#slicerCard')   # None: the whole window
        self._on_err = lambda e: self.errors.append('pageerror: ' + str(e)[:300])
        self._on_console = lambda m: self.errors.append('console: ' + m.text[:300])             if m.type == 'error' and not self._ignored(m.text) else None
        page.on('pageerror', self._on_err)
        page.on('console', self._on_console)

    def detach(self):
        """Leave a page that outlives this case (the phone's tab) as it was found."""
        self.page.remove_listener('pageerror', self._on_err)
        self.page.remove_listener('console', self._on_console)
        self.page.unroute_all()
        if self.cdp is not None:
            self.cdp.detach()

    @staticmethod
    def _ignored(text):
        # Network noise the demo shim cannot answer (favicon, aborted module
        # fetches in the resilience tests) is not a dashboard bug.
        return any(s in text for s in ('favicon', 'net::ERR_FAILED', 'Failed to load resource'))

    # ---------- reading ----------
    def js(self, expr):
        return self.page.evaluate(expr)

    def cam(self):
        return self.js("JSON.stringify(gl3dCamInfo())")

    def tr(self):
        return self.js("JSON.stringify(slicerTr)")

    def size(self):
        return self.js(SIZE_JS)

    def wait(self, ms):
        self.page.wait_for_timeout(ms)

    def idle(self, timeout=60000):
        self.page.wait_for_function("!!slicerRaw&&!slicerBusyNow&&!sliceRunning", timeout=timeout)
        self.wait(400)

    def visible(self, sel):
        loc = self.page.locator(sel)
        return loc.count() > 0 and loc.first.is_visible()

    def text(self, el_id):
        return self.js("(document.getElementById(%r)||{}).textContent||''" % el_id).strip()

    def state(self):
        return self.text('stateValue')

    def until(self, expr, timeout=20000):
        """Wait until a reading becomes true (expr is a JS expression)."""
        self.page.wait_for_function(expr, timeout=timeout)
        self.wait(300)

    def canvas(self):
        """The 3D view's canvas, scrolled into view; returns (element, box)."""
        e = self.page.locator('#gl3d canvas:visible').first
        e.scroll_into_view_if_needed()
        b = e.bounding_box()
        assert b and b['width'] > 150, 'no 3D view on the page'
        return e, b

    def box(self, sel):
        """Where sel is drawn, after scrolling it into the window (mouse and
        finger coordinates only reach what is on screen)."""
        loc = self.page.locator(sel).first
        loc.scroll_into_view_if_needed()
        return loc.bounding_box()

    def center(self, fx=0.5, fy=0.5):
        _, b = self.canvas()
        return b['x'] + b['width'] * fx, b['y'] + b['height'] * fy

    def view_png(self):
        el, _ = self.canvas()
        self.wait(250)
        return el.screenshot()

    def shot(self, title, sels=()):
        """Picture for the report: the smallest page area holding every visible
        element of sels (by default shot_sels: the 3D view card and the slicer
        card; None for the window as it is)."""
        sels = sels or self.shot_sels
        if sels is None:
            png = self.page.screenshot()
            self.shots.append((title, png))
            return png
        r = self.js("""(s=>{let a=null;for(const q of s){const e=document.querySelector(q);if(!e||!e.offsetWidth)continue;
          const b=e.getBoundingClientRect(),x=b.left+scrollX,y=b.top+scrollY;
          a=a?{x0:Math.min(a.x0,x),y0:Math.min(a.y0,y),x1:Math.max(a.x1,x+b.width),y1:Math.max(a.y1,y+b.height)}
             :{x0:x,y0:y,x1:x+b.width,y1:y+b.height}}return a})(%s)""" % list(sels))
        png = None
        if r and not self.remote:
            png = self.page.screenshot(full_page=True, clip=dict(x=r['x0'], y=r['y0'], width=r['x1'] - r['x0'],
                                                                 height=r['y1'] - r['y0']))
        if png is None:
            # The phone: what is on its screen right now.
            png = self.page.screenshot()
        self.shots.append((title, png))
        return png

    # ---------- doing ----------
    def click(self, sel, button='left'):
        """Real click where the element is drawn. Fails if something else covers
        it - exactly what a user would hit (Playwright's actionability check)."""
        loc = self.page.locator(sel).first
        if self.remote:
            # Playwright's tap() needs a context it created with hasTouch; the
            # phone's own context is not one. Same touch events, sent directly.
            b = self.box(sel)
            x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
            covered = self.js("(([s,x,y])=>{const e=document.querySelector(s),t=document.elementFromPoint(x,y);"
                              "return t&&(t===e||e.contains(t)||(e.control&&e.control===t))?'':(t?t.outerHTML.slice(0,80):'nothing')})"
                              "(%s)" % json.dumps([sel, x, y]))
            assert not covered, '%s is covered by %s' % (sel, covered)
            self.tap_at(x, y)
        elif self.mobile:
            loc.tap()
        else:
            loc.click(button=button)

    def tool(self, name):
        self.click(TOOL % name)

    def hover(self, sel):
        self.page.locator(sel).first.hover()
        self.wait(250)

    def question(self, timeout=10000):
        """The text of the dashboard's own question dialog, once it is up."""
        self.page.wait_for_selector('#confirmModal:not(.hidden)', timeout=timeout)
        self.wait(200)
        return self.text('confirmText')

    def answer(self, label):
        """Press the dialog button with this exact label, where it is drawn."""
        labels = self.js("[...document.querySelectorAll('#confirmButtons > *')].map(b=>b.textContent.trim())")
        assert label in labels, 'no %r in the dialog, only %s' % (label, labels)
        self.click('#confirmButtons > :nth-child(%d)' % (labels.index(label) + 1))
        self.wait(300)

    def drag(self, x, y, dx, dy, button='left', steps=8):
        m = self.page.mouse
        m.move(x, y)
        m.down(button=button)
        for i in range(1, steps + 1):
            m.move(x + dx * i / steps, y + dy * i / steps)
        m.up(button=button)
        self.wait(250)

    def wheel(self, x, y, dy):
        self.page.mouse.move(x, y)
        self.page.mouse.wheel(0, dy)
        self.wait(350)

    def _touch(self, kind, pts):
        if self.cdp is None:
            self.cdp = self.page.context.new_cdp_session(self.page)
        self.cdp.send('Input.dispatchTouchEvent',
                      dict(type=kind, touchPoints=[dict(x=x, y=y, id=i) for i, (x, y) in enumerate(pts)]))

    def tap_at(self, x, y):
        self._touch('touchStart', [(x, y)])
        self._touch('touchEnd', [])
        self.wait(400)

    def assert_on_view(self, x, y):
        """A finger meant for the 3D view must land on it, not on a button drawn over it."""
        hit = self.js("(()=>{const e=document.elementFromPoint(%f,%f);return e&&e.tagName==='CANVAS'&&e.closest('#gl3d')?'':"
                      "(e?e.outerHTML.slice(0,80)+' in #'+(e.closest('[id]')||{}).id:'nothing')})()" % (x, y))
        assert not hit, 'finger at (%d,%d) lands on %s, not on the 3D view' % (x, y, hit)

    def finger_drag(self, x, y, dx, dy, steps=8):
        self.assert_on_view(x, y)
        self._touch('touchStart', [(x, y)])
        for i in range(1, steps + 1):
            self._touch('touchMove', [(x + dx * i / steps, y + dy * i / steps)])
        self._touch('touchEnd', [])
        self.wait(300)

    def two_fingers(self, x, y, gap0, gap1, dx=0, dy=0, steps=8):
        """Two fingers around (x,y): gap0 -> gap1 apart (pinch) and/or moved by dx,dy (pan)."""
        def pts(t):
            g = gap0 + (gap1 - gap0) * t
            cx, cy = x + dx * t, y + dy * t
            return [(cx - g / 2, cy), (cx + g / 2, cy)]
        a = pts(0)
        for fx, fy in a:
            self.assert_on_view(fx, fy)
        self._touch('touchStart', [a[0]])
        self._touch('touchStart', a)
        for i in range(1, steps + 1):
            self._touch('touchMove', pts(i / steps))
        # CDP: a touchEnd carries no points and lifts every finger still down.
        self._touch('touchEnd', [])
        self.wait(300)

    def type_into(self, sel, text, enter=False):
        loc = self.page.locator(sel).first
        if self.mobile:
            self.click(sel)
        else:
            loc.click(click_count=3)
        self.page.keyboard.press('Control+A')
        self.page.keyboard.type(str(text))
        if enter:
            self.page.keyboard.press('Enter')
        self.wait(400)

    def key(self, k, times=1):
        for _ in range(times):
            self.page.keyboard.press(k)
        self.wait(300)

    # ---------- environment (not the user) ----------
    def slow_engine(self, ms):
        """Every message the page sends to the slicer engine's worker arrives ms
        later - a slow phone, so a slice lasts long enough to press Stop. This
        changes the browser, not the dashboard."""
        self.js("""(ms=>{const O=Worker.prototype.postMessage;
          Worker.prototype.postMessage=function(...a){setTimeout(()=>O.apply(this,a),ms)}})(%d)""" % ms)

    # ---------- flows ----------
    def home_ready(self):
        """Home view with the printer's state and the SD list in."""
        self.shot_sels = None
        self.until("typeof statusData!=='undefined'&&!!statusData&&!!statusData.state"
                   "&&document.querySelectorAll('#filesList .file').length>0", timeout=60000)
        self.wait(700)

    def open_slicer(self):
        self.page.wait_for_function("typeof window.gl3dFaceMode==='function'", timeout=60000)
        self.wait(1200)
        self.click('#slicerToggle')
        self.page.wait_for_function("!!slicerMod", timeout=60000)

    def load(self, path):
        # EXCEPTION 1: the OS file dialog cannot be driven from a browser test.
        # set_input_files gives the <input type=file> the file and fires the
        # same 'change' event a real pick fires. On the phone the file lives on
        # this PC, so the page gets it the same way through a DataTransfer.
        if self.remote:
            data = base64.b64encode(open(path, 'rb').read()).decode()
            self.js("""(([n,b])=>{const u=Uint8Array.from(atob(b),c=>c.charCodeAt(0)),d=new DataTransfer();
              d.items.add(new File([u],n));const i=document.getElementById('slicerFile');i.files=d.files;
              i.dispatchEvent(new Event('change',{bubbles:true}))})(%s)""" % json.dumps([Path(path).name, data]))
        else:
            self.page.set_input_files('#slicerFile', str(path))
        self.page.wait_for_function("!!slicerRaw&&!slicerBusyNow", timeout=60000)
        self.wait(1500)

    def slice(self, timeout=120000):
        self.click('#slicerGo')
        self.page.wait_for_function("!!slicerOut&&!sliceRunning", timeout=timeout)
        self.wait(500)


def changed(a, b, thr=24):
    """Share of pixels that differ between two screenshots of the same element
    (0..1). Small renderer noise stays under thr per channel."""
    ia, ib = Image.open(io.BytesIO(a)).convert('RGB'), Image.open(io.BytesIO(b)).convert('RGB')
    if ia.size != ib.size:
        return 1.0
    d = ImageChops.difference(ia, ib).convert('L').point(lambda v: 255 if v > thr else 0)
    return sum(d.histogram()[255:]) / float(ia.size[0] * ia.size[1])

