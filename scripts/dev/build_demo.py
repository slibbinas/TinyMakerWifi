"""Build the offline demo: real dashboard UI + demo_shim.js fake printer.

Reads the canonical dashboard source (web/dashboard.html) and injects the shim
right after <title>, so the mock fetch/XHR/<img> layers are in place before any
app script runs. Output is one self-contained HTML - host it anywhere
(gh-pages, artifact) or open locally.

  python scripts/dev/build_demo.py [out.html]
"""
import io
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJ = os.path.join(HERE, "..", "..")
SHIM = os.path.join(HERE, "demo_shim.js")
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "demo.html")

# Since 0.17 the slicer's pieces live in web/parts/ and the page carries
# #include markers - assemble the same way the build does, or the demo would
# ship a dashboard with the slicer card missing.
sys.path.insert(0, os.path.join(HERE, ".."))
from assemble_dashboard import assemble   # noqa: E402

html = assemble(PROJ)

# The dashboard is now version-agnostic (fwVersion/data-build start empty and
# fill from /api/status). The demo's mock status must report a real version:
# read it from platformio.ini rather than hardcoding (a frozen literal here
# once re-published a stale version on every rebuild).
INI = os.path.join(HERE, "..", "..", "platformio.ini")
_vers = set(re.findall(r'FIRMWARE_VERSION=\\"(\d+\.\d+\.\d+)\\"',
                       io.open(INI, encoding="utf-8").read()))
assert len(_vers) == 1, f"expected one FIRMWARE_VERSION in platformio.ini, got {_vers}"
FW = _vers.pop()

shim = io.open(SHIM, encoding="utf-8").read()
# The shim's STATUS reports this version; the page reads it from status and
# fills #fwVersion. (Historically a mismatch here vs a baked-in page version
# tripped reloadIfFirmwareChanged -> location.replace, bouncing /demo visitors
# to the landing page. The static page starts empty, so no mismatch occurs.)
shim, n = re.subn(r"firmwareVersion:'\d+\.\d+\.\d+'",
                  f"firmwareVersion:'{FW}'", shim)
assert n == 1, f"expected exactly one firmwareVersion literal in the shim, patched {n}"
# The Update tab reads its own mock (installed/latest); left as a literal it kept
# showing 0.15.4 long after the release moved on.
shim, n = re.subn(r"installed:'\d+\.\d+\.\d+',latest:'\d+\.\d+\.\d+'",
                  f"installed:'{FW}',latest:'{FW}'", shim)
assert n == 1, f"expected exactly one UPDATE installed/latest literal in the shim, patched {n}"
# The wizard runs from the printer's card; the demo has none, so it comes from gh-pages.
assert html.count("'/lib/lab-'") == 1, "the wizard's address moved in web/parts/lab.js"
html = html.replace("'/lib/lab-'", "GHP+'lib/lab-'")
marker = "<title>TinyMaker</title>"
assert marker in html, "title marker not found"
# The demo is reachable both as tinymakerwifi.com/demo/ and on github.io; the
# canonical link tells search engines which one to index (Search Console 09-16).
CANONICAL = '<link rel="canonical" href="https://tinymakerwifi.com/demo/">'
html = html.replace(marker, marker + CANONICAL + "<script>\n" + shim + "\n</script>", 1)

io.open(OUT, "w", encoding="utf-8").write(html)
print(f"wrote {OUT}: {len(html)} bytes")

# The demo's SD models all show one real sliced model; the page fetches its
# layers from models/ next to itself (gh-pages: demo/models/). Copied, not
# inlined, so the page stays small.
MODEL = os.path.join(HERE, "demo_model.sl1")
mdir = os.path.join(os.path.dirname(os.path.abspath(OUT)), "models")
os.makedirs(mdir, exist_ok=True)
shutil.copyfile(MODEL, os.path.join(mdir, "demo_model.sl1"))
print(f"copied {MODEL} -> {mdir}")
