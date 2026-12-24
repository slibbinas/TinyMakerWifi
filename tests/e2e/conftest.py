"""One suite, three targets (--lygis):

  stendas   - the real dashboard + the demo shim's fake printer + the real slicer
              module, in Chrome without a window. No printer, no phone. Default; CI.
  gyvas     - the dashboard served by the real printer (--printer), Chrome without
              a window on this PC. Read-only: nothing is printed, saved to the SD
              card or changed in the printer's settings (cases that would are
              marked `stendas` and skipped). Stops at once if the printer is busy.
  telefonas - the dashboard served by the real printer, in the real Chrome of the
              phone, over ADB + Chrome remote debugging (--cdp port). Only the
              phone cases (fixture `telefonas`) run there.
"""
import functools
import http.server
import json
import subprocess
import sys
import threading
import urllib.request
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

import modeliai as modeliai_gen
from ataskaita import Report, git_head
from pultas import Pultas

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
LOCAL_LIB = Path('C:/PIO-build/ghp-wt/lib')   # V's machine: the published module, checked out
CORS = {'Access-Control-Allow-Origin': '*'}
DESKTOP = {'width': 1300, 'height': 1000}
PHONE = {'width': 412, 'height': 915}
LEVELS = ('stendas', 'gyvas', 'telefonas')


def pytest_addoption(parser):
    parser.addoption('--lygis', default='stendas', choices=LEVELS, help='stendas | gyvas | telefonas')
    parser.addoption('--printer', default='192.168.1.138', help='printer address for gyvas / telefonas')
    parser.addoption('--cdp', default='9333', help='local port forwarded to the phone Chrome (adb forward)')
    parser.addoption('--lib', default='', help='stendas: folder with slicer-wasm-<ver>.js etc., or "net" for the '
                     'published module from the internet; default: C:/PIO-build/ghp-wt/lib if present, else "net"')
    parser.addoption('--headed', action='store_true', help='show the browser window')
    parser.addoption('--repo', default=str(REPO), help='stendas: checkout whose dashboard is tested '
                     '(e.g. the slicer worktree C:/PIO-build/exp2-wt); default: this one')
    parser.addoption('--dalis', default='1/1', help='K/N: only every N-th case, counted from the K-th; '
                     'parts 1/N ... N/N together are the whole suite (CI runs them side by side)')


def level(config):
    return config.getoption('--lygis')


def printer_status(addr):
    with urllib.request.urlopen('http://%s/api/status' % addr, timeout=8) as r:
        return json.loads(r.read().decode('utf-8'))


# ---------- what is tested ----------

@pytest.fixture(scope='session')
def lib_dir(request):
    if level(request.config) != 'stendas':
        return None                     # the printer's page loads its module the way it always does
    v = request.config.getoption('--lib')
    if v == 'net':
        return None
    if v:
        p = Path(v)
        assert p.is_dir(), '--lib folder not found: %s' % v
        return p
    return LOCAL_LIB if LOCAL_LIB.is_dir() else None


@pytest.fixture(scope='session')
def target_url(tmp_path_factory, request):
    if level(request.config) != 'stendas':
        addr = request.config.getoption('--printer')
        st = printer_status(addr)
        REPORT.meta['printeris'] = '%s %s' % (addr, st.get('firmwareBuild', '?'))
        if st.get('busy'):
            pytest.exit('the printer is busy (%s) - nothing touched' % st.get('state'), returncode=3)
        yield 'http://%s/' % addr
        return
    out = tmp_path_factory.mktemp('demo')
    repo = Path(request.config.getoption('--repo'))
    subprocess.run([sys.executable, str(repo / 'scripts' / 'dev' / 'build_demo.py'), str(out / 'pultas.html')],
                   check=True, capture_output=True)

    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=str(out)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield 'http://127.0.0.1:%d/pultas.html' % srv.server_port
    srv.shutdown()


@pytest.fixture(scope='session')
def browser(request):
    with sync_playwright() as pw:
        if level(request.config) == 'telefonas':
            # The phone's own Chrome, reached through `adb forward tcp:<cdp>
            # localabstract:chrome_devtools_remote` (run.ps1 sets it up).
            b = pw.chromium.connect_over_cdp('http://127.0.0.1:%s' % request.config.getoption('--cdp'))
            REPORT.meta['telefonas'] = b.version
        else:
            # SwiftShader: WebGL without a GPU, the same on every machine and in CI.
            b = pw.chromium.launch(channel='chrome', headless=not request.config.getoption('--headed'),
                                   args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        yield b
        if level(request.config) != 'telefonas':
            b.close()


class Net:
    """Network switches a test may flip: block a module file (lost connection)."""
    def __init__(self):
        self.block = None


def _router(lib, net):
    def route(r):
        name = r.request.url.split('?')[0].split('/')[-1]
        if net.block and net.block in name:
            return r.abort()
        if lib is not None:
            p = lib / name
            if p.is_file():
                t = 'application/wasm' if name.endswith('.wasm') else 'text/javascript'
                return r.fulfill(path=str(p), headers=dict(CORS, **{'Content-Type': t}))
        r.continue_()
    return route


def _window(browser, url, lib, request, mobile, slicer=True, home=False):
    lv = level(request.config)
    scen = request.node.get_closest_marker('scenarijus')
    if lv == 'telefonas':
        # The printer tab run.ps1 opened with an Android intent. A tab created
        # over CDP (new_page) cannot reach the printer on the phone - Chrome
        # answers ERR_ADDRESS_UNREACHABLE - while this one can, and goto() in it
        # works. Each case reloads it, so every case starts clean.
        tabs = [pg for c in browser.contexts for pg in c.pages if pg.url.startswith(url)]
        if not tabs:
            pytest.exit('no printer tab open in the phone Chrome (run.ps1 -Lygis telefonas opens one)', returncode=2)
        ctx, owned, page = None, False, tabs[0]
        page.bring_to_front()       # Android pauses background tabs
    else:
        vp = PHONE if mobile else DESKTOP
        ctx, owned = browser.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile,
                                         device_scale_factor=2 if mobile else 1), True
        page = ctx.new_page()
    net = Net()
    page.route('**/lib/**', _router(lib, net))
    for m in request.node.iter_markers('tinklas'):
        # Internet services the page asks itself (resin library, TinyMaker
        # Community) answered with fixed data, set before the page loads.
        page.route(m.args[0], m.args[1])
    p = Pultas(page, mobile=mobile, remote=lv == 'telefonas')
    p.net = net
    if scen:
        # A demo printer state no click can reach (scripts/dev/demo_shim.js
        # SCENARIO). Environment, not user input; stand only (marker stendas).
        page.add_init_script("localStorage.setItem('tmDemoScenario', %r)" % scen.args[0])
    try:
        page.goto(url)
    except Exception as e:
        # The printer's web server now and then drops a connection; one more
        # try, counted in the report header so it stays visible.
        if lv == 'stendas' or 'ERR_CONNECTION_RESET' not in str(e):
            raise
        REPORT.meta['ryšys nutrūko ir pakartota'] = REPORT.meta.get('ryšys nutrūko ir pakartota', 0) + 1
        page.wait_for_timeout(2000)
        page.goto(url)
    if lv != 'stendas':
        page.wait_for_function("typeof statusData!=='undefined'&&statusData&&!!statusData.firmwareBuild", timeout=60000)
        if p.js("!!statusData.busy"):
            if owned:
                ctx.close()
            pytest.exit('the printer started working - stopped, nothing more touched', returncode=3)
    if slicer:
        p.open_slicer()
        REPORT.meta.setdefault('modulis', p.js("slicerMod.VERSION"))
    if home:
        p.home_ready()
    yield p
    # Every case ends with a picture of the view for the report, and any
    # uncaught page error or console error fails it - even if its own checks passed.
    try:
        p.shot('Pabaiga')
    except Exception:
        pass
    REPORT.case(request.node)['shots'] = p.shots
    REPORT.case(request.node)['errors'] = p.errors
    if owned:
        ctx.close()
    else:
        p.detach()                  # the phone tab stays; the next case reuses it
    assert not p.errors, 'browser errors: %s' % p.errors


@pytest.fixture
def pultas(browser, target_url, lib_dir, request):
    """Desktop window (1300 x 1000) with the slicer open."""
    yield from _window(browser, target_url, lib_dir, request, False)


@pytest.fixture
def telefonas(browser, target_url, lib_dir, request):
    """Phone: a 412 x 915 touch window, or the real phone on level telefonas."""
    yield from _window(browser, target_url, lib_dir, request, True)


@pytest.fixture
def tuscias(browser, target_url, lib_dir, request):
    """Desktop window, slicer not opened yet (for tests that break the module load)."""
    yield from _window(browser, target_url, lib_dir, request, False, slicer=False)


@pytest.fixture
def namai(browser, target_url, lib_dir, request):
    """Desktop window on the dashboard's home view, SD list loaded, slicer closed."""
    yield from _window(browser, target_url, lib_dir, request, False, slicer=False, home=True)


@pytest.fixture
def namai_tel(browser, target_url, lib_dir, request):
    """Phone window (or the real phone) on the home view, slicer closed."""
    yield from _window(browser, target_url, lib_dir, request, True, slicer=False, home=True)


@pytest.fixture(scope='session')
def modeliai(tmp_path_factory):
    d = tmp_path_factory.mktemp('modeliai')
    m = dict(kubas=modeliai_gen.kubas(d / 'kubas.stl'),
             prizme=modeliai_gen.prizme(d / 'prizme.stl'),
             sfera=modeliai_gen.sfera(d / 'sfera.stl'))
    (d / 'ne-stl.stl').write_text('this is not an STL file\n')
    m['ne_stl'] = d / 'ne-stl.stl'
    m['sl1'] = modeliai_gen.sl1(d / 'bandymas.sl1')
    return m


# ---------- which cases run where ----------

def part(config):
    k, n = (int(x) for x in config.getoption('--dalis').split('/'))
    if not 1 <= k <= n:
        raise pytest.UsageError('--dalis K/N: K has to be from 1 to N')
    return k, n


@pytest.hookimpl(trylast=True)
def pytest_collection_modifyitems(config, items):
    # Every N-th case, not whole files: the slow ones sit next to each other, so
    # this way the parts take about the same time and a new case needs no upkeep.
    k, n = part(config)
    rest = [it for i, it in enumerate(items) if i % n != k - 1]
    items[:] = items[k - 1::n]
    if rest:
        config.hook.pytest_deselected(items=rest)
    lv = level(config)
    for it in items:
        if lv != 'stendas' and it.get_closest_marker('stendas'):
            it.add_marker(pytest.mark.skip(reason='only on the stand: %s' % it.get_closest_marker('stendas').args[0]))
        elif lv == 'telefonas' and not {'telefonas', 'namai_tel'} & set(it.fixturenames):
            it.add_marker(pytest.mark.skip(reason='computer-window case; the phone level runs the phone cases'))


# ---------- report ----------
REPORT = None


def pytest_configure(config):
    global REPORT
    config.addinivalue_line('markers', 'stendas(why): runs only on the stand (would write to the printer, or '
                                       'relies on the demo printer)')
    config.addinivalue_line('markers', 'tinklas(pattern, handler): a page.route set before the page loads '
                                       '(fixed answers from an internet service)')
    config.addinivalue_line('markers', 'scenarijus(name): demo printer state set before the page loads '
                                       '(scripts/dev/demo_shim.js SCENARIO)')
    REPORT = Report(level(config))
    lv = level(config)
    if lv == 'stendas':
        REPORT.meta['pultas'] = git_head(Path(config.getoption('--repo')))
        REPORT.meta['modulio aplankas'] = config.getoption('--lib') or (
            str(LOCAL_LIB) if LOCAL_LIB.is_dir() else 'internetas')
    if part(config)[1] > 1:
        REPORT.meta['dalis'] = config.getoption('--dalis')
    if config.option.keyword:
        # A partial run (run.ps1 -Tik) overwrites the same report: say so in it.
        REPORT.meta['tik atvejai'] = config.option.keyword


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    rep = (yield).get_result()
    REPORT.add(item, rep)


def pytest_sessionfinish(session):
    if REPORT and REPORT.cases:
        out = REPORT.write()
        session.config.pluginmanager.get_plugin('terminalreporter').write_line('Ataskaita: %s' % out)
