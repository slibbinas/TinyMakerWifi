"""Stand (level 1): the real dashboard + the demo shim's fake printer + the real
slicer module, in Chrome without a window. No printer, no phone, no network
needed when a local module folder is given (or found)."""
import functools
import http.server
import subprocess
import sys
import threading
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


def pytest_addoption(parser):
    parser.addoption('--lib', default='', help='folder with slicer-wasm-<ver>.js etc., or "net" for the '
                     'published module from the internet; default: C:/PIO-build/ghp-wt/lib if present, else "net"')
    parser.addoption('--headed', action='store_true', help='show the browser window')
    parser.addoption('--repo', default=str(REPO), help='checkout whose dashboard is tested '
                     '(e.g. the slicer worktree C:/PIO-build/exp2-wt); default: this one')


@pytest.fixture(scope='session')
def lib_dir(request):
    v = request.config.getoption('--lib')
    if v == 'net':
        return None
    if v:
        p = Path(v)
        assert p.is_dir(), '--lib folder not found: %s' % v
        return p
    return LOCAL_LIB if LOCAL_LIB.is_dir() else None


@pytest.fixture(scope='session')
def demo_url(tmp_path_factory, request):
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
        # SwiftShader: WebGL without a GPU, the same on every machine and in CI.
        b = pw.chromium.launch(channel='chrome', headless=not request.config.getoption('--headed'),
                               args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        yield b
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


def _window(browser, demo_url, lib, request, mobile, slicer=True):
    vp = PHONE if mobile else DESKTOP
    ctx = browser.new_context(viewport=vp, is_mobile=mobile, has_touch=mobile,
                              device_scale_factor=2 if mobile else 1)
    net = Net()
    ctx.route('**/lib/**', _router(lib, net))
    page = ctx.new_page()
    p = Pultas(page, mobile=mobile)
    p.net = net
    page.goto(demo_url)
    if slicer:
        p.open_slicer()
        REPORT.meta.setdefault('modulis', p.js("slicerMod.VERSION"))
    yield p
    # Every case ends with a picture of the view for the report, and any
    # uncaught page error or console error fails it - even if its own checks passed.
    try:
        p.shot('Pabaiga')
    except Exception:
        pass
    REPORT.case(request.node)['shots'] = p.shots
    REPORT.case(request.node)['errors'] = p.errors
    ctx.close()
    assert not p.errors, 'browser errors: %s' % p.errors


@pytest.fixture
def pultas(browser, demo_url, lib_dir, request):
    """Desktop window (1300 x 1000) with the slicer open."""
    yield from _window(browser, demo_url, lib_dir, request, False)


@pytest.fixture
def telefonas(browser, demo_url, lib_dir, request):
    """Phone-sized window (412 x 915, touch) with the slicer open."""
    yield from _window(browser, demo_url, lib_dir, request, True)


@pytest.fixture
def tuscias(browser, demo_url, lib_dir, request):
    """Desktop window, slicer not opened yet (for tests that break the module load)."""
    yield from _window(browser, demo_url, lib_dir, request, False, slicer=False)


@pytest.fixture(scope='session')
def modeliai(tmp_path_factory):
    d = tmp_path_factory.mktemp('modeliai')
    m = dict(kubas=modeliai_gen.kubas(d / 'kubas.stl'),
             prizme=modeliai_gen.prizme(d / 'prizme.stl'),
             sfera=modeliai_gen.sfera(d / 'sfera.stl'))
    (d / 'ne-stl.stl').write_text('this is not an STL file\n')
    m['ne_stl'] = d / 'ne-stl.stl'
    return m


# ---------- report ----------
REPORT = None


def pytest_configure(config):
    global REPORT
    REPORT = Report()
    repo = Path(config.getoption('--repo'))
    REPORT.meta['pultas'] = git_head(repo)
    REPORT.meta['modulio aplankas'] = config.getoption('--lib') or (str(LOCAL_LIB) if LOCAL_LIB.is_dir() else 'internetas')


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    rep = (yield).get_result()
    REPORT.add(item, rep)


def pytest_sessionfinish(session):
    if REPORT and REPORT.cases:
        out = REPORT.write()
        session.config.pluginmanager.get_plugin('terminalreporter').write_line('Ataskaita: %s' % out)
