"""A printer that is not there: the real dashboard over HTTP, with a fake printer behind it.

Unlike demo_shim.js (everything inside one page) this is a server, so two browsers see
the same printer, uploads are real HTTP and the "SD card" is a folder that survives a
restart. Made for TinyMakerLab, whose state lives on the card; answers follow
src/Network.ino (409 while printing, 403 without X-TinyMaker, the same field limits).

  python scripts/build_lab.py --models <folder with TM_*.stl>
  python scripts/dev/mock_printer.py --card <folder> [--port 8950] [--layer-ms 20]

gh-pages is web/lab/out first, then C:/PIO-build/ghp-wt (the slicer module lives there).
GET /mock/log lists every write; POST /mock/set {"lowResin":true,...} bends the state:
lowResin, dryRun, webControl, sdReady, stop (end the print as "stopped"),
slow (seconds every resin profile request takes, as over a weak WiFi).
"""
import argparse
import gzip
import hashlib
import io
import json
import re
import sys
import threading
import time
import urllib.parse
import zipfile
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE.parent))
from assemble_dashboard import assemble   # noqa: E402

GHP_URL = "https://slibbinas.github.io/TinyMakerWifi/"
LAB_NAME = re.compile(r"^[a-z0-9-]{1,48}\.(json|jpg)$")
FIELDS = {  # form field -> (JSON field, low, high, decimals)
    "layer_height": ("layerHeight", .05, .10, 2), "base_exposure": ("baseExposure", 5, 60, 0),
    "regular_exposure": ("regularExposure", 1, 30, 1), "base_layers": ("baseLayers", 1, 8, 0),
    "transition_layers": ("transitionLayers", 0, 10, 0), "slow_lift_distance": ("slowLiftDistance", 1, 3, 0),
    "fast_lift_distance": ("fastLiftDistance", 1, 3, 0), "slow_lift_feedrate": ("slowLiftFeedrate", 20, 50, 0),
    "fast_lift_feedrate": ("fastLiftFeedrate", 20, 50, 0), "drop_back_feedrate": ("dropBackFeedrate", 20, 50, 0),
    "grey_threshold": ("greyThreshold", 0, 255, 0), "pre_exposure_wait": ("preExposureWait", 0, 10, 1),
    "density": ("density", .8, 2, 3), "cal_factor": ("calFactor", .5, 2, 3), "cal_fixed_ml": ("calFixedMl", 0, 5, 2)}
RAW = {"TMLab-details2": 1.43, "TMLab-detail": 2.40, "TMLab-stretch": .60}   # ml, what the printer counts
FAST = {"layerHeight": .05, "baseExposure": 18, "regularExposure": 8.0, "baseLayers": 4, "transitionLayers": 5,
        "slowLiftDistance": 1, "fastLiftDistance": 2, "slowLiftFeedrate": 40, "fastLiftFeedrate": 50,
        "dropBackFeedrate": 50, "greyThreshold": 144, "preExposureWait": 0, "density": 1.157, "calFactor": 1.01,
        "calFixedMl": .63}
PRINT_FIELDS = [k for k in FAST if k not in ("density", "calFactor", "calFixedMl")]


class Card:
    """The printer: what is on the card (folder) and what it is doing (memory)."""
    def __init__(self, root: Path, layer_ms: float):
        self.root, self.layer = root, layer_ms / 1000
        for d in ("tmlab", "lib", "models"):
            (root / d).mkdir(parents=True, exist_ok=True)
        self.file = root / "state.json"
        self.p = {"selected": "fast", "profiles": {"fast": dict(FAST, display="Fast fine", builtin=True)},
                  "config": {k: FAST[k] for k in PRINT_FIELDS}, "last": None}
        if self.file.exists():
            self.p = json.loads(self.file.read_text("utf-8"))
        self.job = None
        self.mock = {"lowResin": False, "dryRun": False, "webControl": True, "sdReady": True, "slow": 0}
        self.log, self.rev, self.t0, self.lock = [], 1, time.time(), threading.RLock()

    def save(self):
        self.file.write_text(json.dumps(self.p), "utf-8")

    def models(self):
        return {f.name[:-4]: len(zipfile.ZipFile(f).namelist()) for f in sorted((self.root / "models").glob("*.zip"))}

    def done(self):
        j = self.job
        return min(j["total"], int((time.time() - j["at"]) / self.layer)) if j else 0

    def busy(self):
        if self.job and self.done() >= self.job["total"]:
            self.end("finished")
        return self.job is not None

    def end(self, how):
        if self.job and not self.job["dry"]:
            self.p["last"] = {"name": self.job["name"], "result": how, "at": int(time.time())}
            self.p["raw"] = RAW.get(self.job["name"], 1.0)
            self.save()
        self.job = None

    def status(self):
        busy, j = self.busy(), self.job
        s = {"ok": True, "firmwareVersion": "1.3.0", "firmwareBuild": "mock", "busy": busy, "paused": False, "dryRun": self.mock["dryRun"],
             "canPause": busy, "canStop": busy, "state": "Curing" if busy else "Idle", "stateCode": 1 if busy else 0, "resinSet": True,
             "slicerOn": True, "resumePending": None, "wifiRssi": -50, "wifiText": "-50 dBm", "ip": "mock", "sdReady": self.mock["sdReady"],
             "sdText": "Locked" if busy else "Ready", "sdRev": self.rev, "webControl": self.mock["webControl"], "askRefill": False,
             "lastPrint": self.p["last"], "vatRemainingMl": 2.0 if self.mock["lowResin"] else 15.0, "vatText": "15.0 ml", "vatLow": False,
             "model": j["name"] if j else "", "layerHeight": .05, "lifetimePrintSecs": 0, "uvLedSecs": 0, "thanksSeen": True,
             "freeHeap": 150000, "minFreeHeap": 120000, "maxAllocHeap": 90000, "uptimeSecs": int(time.time() - self.t0),
             "currentLayer": self.done(), "totalLayers": j["total"] if j else 0}
        s["layerText"] = "%d / %d" % (s["currentLayer"], s["totalLayers"])
        left = int((s["totalLayers"] - s["currentLayer"]) * self.layer)
        s.update(remainingSecs=left, remainingTime="0m %ds" % left, runSecs=0, runTime="0m 0s", resinUsedMl=0, resinText="0.0 ml")
        return s


def multipart(headers, body):
    msg = BytesParser().parsebytes(b"Content-Type: " + headers["Content-Type"].encode() + b"\r\n\r\n" + body)
    out = {}
    for part in msg.get_payload():
        out[part.get_param("name", header="content-disposition")] = (part.get_filename(), part.get_payload(decode=True))
    return out


class H(BaseHTTPRequestHandler):
    card: Card = None
    pages: list = []
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send(self, data, code=200, kind="application/json", **head):
        if not isinstance(data, bytes):
            data = json.dumps(data).encode()
        self.send_response(code)
        for k, v in dict({"Content-Type": kind, "Content-Length": str(len(data)), "Cache-Control": "no-store"}, **head).items():
            self.send_header(k.replace("_", "-"), v)
        self.end_headers()
        self.wfile.write(data)

    def fail(self, code, why):
        self.send({"ok": False, "error": why}, code)

    def lag(self):
        if self.path.startswith("/api/resin-profile"):
            time.sleep(self.card.mock["slow"])

    def do_GET(self):
        self.lag()
        with self.card.lock:
            self.get()

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.lag()
        with self.card.lock:
            self.post(body)

    def route(self):
        u = urllib.parse.urlsplit(self.path)
        return u.path, {k: v[0] for k, v in urllib.parse.parse_qs(u.query, keep_blank_values=True).items()}

    def page(self, name):
        for d in self.pages:
            f = (d / name).resolve()
            if d.resolve() in f.parents and f.is_file():
                return f
        return None

    def get(self):
        c, (p, q) = self.card, self.route()
        if p == "/":
            html = assemble(str(ROOT)).replace(GHP_URL, "http://%s/ghp/" % self.headers["Host"])
            return self.send(html.encode("utf-8"), kind="text/html; charset=utf-8")
        if p.startswith("/ghp/"):
            f = self.page(p[5:])
            kind = {".js": "text/javascript", ".wasm": "application/wasm"}.get(f.suffix if f else "", "application/octet-stream")
            return self.send(f.read_bytes(), kind=kind) if f else self.fail(404, "not found")
        if p.startswith("/lib/"):
            f = c.root / "lib" / (Path(p).name + ".gz")
            return self.send(f.read_bytes(), kind="text/javascript", Content_Encoding="gzip", Cache_Control="max-age=604800, immutable") if f.is_file() else self.fail(404, "not found")
        if p == "/mock/log":
            return self.send(c.log)
        if p == "/api/status":
            return self.send(c.status())
        if p == "/api/config":
            return self.send(dict(c.p["config"], ok=True, locked=c.busy(), resinProfile=c.p["selected"], dryRun=c.mock["dryRun"], vatMl=15,
                                  vatEmptyG=56.56, lastPrintRawMl=c.p.get("raw", -1),
                                  wifiEnabled=True, webDashboardEnabled=True, slicerOn=True, resinDensity=1.1, connectBaseUrl=""))
        if c.busy():                              # everything below needs the card
            return self.fail(409, "printer busy")
        if p == "/api/resin-profile":
            rows = [dict(v, name=k, builtin=v.get("builtin", False)) for k, v in c.p["profiles"].items()][:16]
            return self.send({"ok": True, "selected": c.p["selected"], "profiles": rows})
        if p == "/api/files":
            items = [{"name": n, "type": "model", "printable": True, "sizeBytes": "0", "folderBytes": "1000", "estimatedSecs": 7200} for n in c.models()]
            return self.send({"ok": True, "sdReady": True, "usageKnown": True, "totalBytes": "1000000", "freeBytes": "900000", "usedBytes": "100000",
                              "usagePct": 10, "items": items, "hiddenCount": 0})
        if p == "/api/files/model":
            n = c.models().get(q.get("name"))
            return self.send({"ok": True, "name": q["name"], "sourceLayers": n, "layers": n, "printLayers": n, "heightMm": n * .05, "estimatedSecs": 7200,
                              "estimatedTime": "2h", "resinMl": 1}) if n else self.fail(404, "model not found")
        if p == "/api/files/layer":
            z = zipfile.ZipFile(c.root / "models" / (q["name"] + ".zip"))
            names = sorted(z.namelist())
            return self.send(z.read(names[min(len(names), max(1, int(q.get("i", 1)))) - 1]), kind="image/png")
        if p in ("/api/lib/lab", "/api/lib/slicer"):
            have = [f.name for f in (c.root / "lib").glob("lab-*.js.gz")] if p.endswith("lab") else []
            return self.send({"ok": True, "complete": bool(have), "version": have[0][4:-6] if have else ""})
        if p == "/api/lab/files":
            return self.send({"ok": True, "files": [{"name": f.name, "bytes": f.stat().st_size} for f in (c.root / "tmlab").glob("*.json") if f.name != "community.json"]})
        if p == "/api/lab/file":
            f = c.root / "tmlab" / q.get("name", "")
            if not LAB_NAME.match(q.get("name", "")):
                return self.fail(400, "bad name")
            return self.send(f.read_bytes(), kind="image/jpeg" if f.suffix == ".jpg" else "application/json") if f.is_file() else self.fail(404, "not found")
        return self.send({"ok": True}) if p.startswith("/api/") else self.fail(404, "not found")

    def post(self, body):
        c, (p, q) = self.card, self.route()
        if p == "/mock/set":
            j = json.loads(body)
            if j.pop("stop", None):
                c.end("stopped")
            c.mock.update(j)
            return self.send({"ok": True})
        kind = self.headers.get("Content-Type", "")
        form = dict(q, **dict(urllib.parse.parse_qsl(body.decode("latin-1"), keep_blank_values=True))) if "urlencoded" in kind else dict(q)
        files = multipart(self.headers, body) if "multipart" in kind else {}
        c.log.append({"path": p, "form": form, "file": files.get("file", (None,))[0], "bytes": len(body)})
        if not self.headers.get("X-TinyMaker"):
            return self.fail(403, "foreign origin")
        if not c.mock["webControl"]:
            return self.fail(403, "web control is disabled")
        if p == "/api/print/stop":
            c.end("stopped")
            return self.send({"ok": True})
        if c.busy():
            return self.fail(409, "printer busy")
        if p.startswith("/api/resin-profile/"):
            return self.profile(p.rsplit("/", 1)[1], form)
        if p == "/api/config/dry-run":
            c.mock["dryRun"] = form.get("enabled") not in ("0", "false", None)
            return self.send({"ok": True})
        if p == "/api/config":
            c.p["config"].update({j: round(float(form[f]), 2) for f, (j, *_r) in FIELDS.items() if f in form and j in c.p["config"]})
            c.save()
            return self.send({"ok": True})
        if p == "/api/print/start":
            n = c.models().get(form.get("name"))
            if not n:
                return self.fail(404, "model not found")
            if c.mock["lowResin"] and "force" not in form:
                return self.send({"ok": True, "warning": "low_resin", "vatRemainingMl": 2.0})
            c.job = {"name": form["name"], "total": n, "at": time.time(), "dry": c.mock["dryRun"], "config": dict(c.p["config"])}
            return self.send({"ok": True, "queued": True})
        if p in ("/upload", "/api/files/local"):
            name = re.sub(r"[^A-Za-z0-9_-]", "", re.sub(r"\.(zip|sl1)$", "", files["file"][0]))
            (c.root / "models" / (name + ".zip")).write_bytes(self.layers(files["file"][1]))
            c.rev += 1
            return self.send({"ok": True, "queued": True, "name": name}, 201)
        if p == "/api/lib/lab/check":
            ver = form.get("ver", "")
            f = self.page("lib/lab-%s.sha256" % ver) if re.fullmatch(r"\d+\.\d+\.\d+", ver) else None
            if not f:
                return self.fail(502, "manifest signature did not verify - refusing these files")
            c.want = f.read_text().split()
            have = c.root / "lib" / c.want[1]
            on = have.is_file() and hashlib.sha256(have.read_bytes()).hexdigest() == c.want[0]
            return self.send({"ok": True, "files": [{"name": c.want[1], "onCard": on}]})
        if p == "/api/lib/lab":
            name, data = files["file"]
            if [hashlib.sha256(data).hexdigest(), name] != getattr(c, "want", None):
                return self.fail(400, "the file does not match the published sum")
            for old in (c.root / "lib").glob("lab-*"):
                old.unlink()
            (c.root / "lib" / name).write_bytes(data)
            return self.send({"ok": True})
        if p == "/api/lab/file":
            name, data = files.get("file", ("", b""))
            if not LAB_NAME.match(name or "") or not data or len(data) > (900000 if name.endswith(".jpg") else 65536):
                return self.fail(400, "could not store the file - bad name, too big, or the card is full")
            (c.root / "tmlab" / name).write_bytes(data)
            return self.send({"ok": True, "bytes": len(data)})
        if p == "/api/lab/delete":
            if not LAB_NAME.match(form.get("name", "")):
                return self.fail(400, "bad name")
            f = c.root / "tmlab" / form["name"]
            gone = f.is_file()
            f.unlink(missing_ok=True)
            return self.send({"ok": True, "deleted": gone})
        return self.send({"ok": True})

    @staticmethod
    def layers(data):
        """Only the layer pictures, flat - what the printer keeps after unpacking."""
        out, src = io.BytesIO(), zipfile.ZipFile(io.BytesIO(data))
        with zipfile.ZipFile(out, "w") as z:
            for n in sorted(x for x in src.namelist() if re.search(r"\d+\.png$", x) and "thumbnail" not in x):
                z.writestr(n.rsplit("/", 1)[-1], src.read(n))
        return out.getvalue()

    def profile(self, act, form):
        c, pr, name = self.card, self.card.p["profiles"], form.get("name", "")
        if act == "select":
            if name not in pr:
                return self.fail(404, "profile not found")
            if name != c.p["selected"]:
                c.p["raw"] = -1                    # the count belonged to the other resin
            c.p["selected"] = name
        elif act == "save":
            if form.get("mode") == "new" and name in pr:
                return self.fail(409, "a profile with that name already exists")
            if "base_exposure" in form:            # the values branch: nothing is applied unless it is the active one
                v = dict(FAST, **{k: pr.get(c.p["selected"], FAST).get(k, FAST[k]) for k in FAST})
                v.update({j: round(min(hi, max(lo, float(form[f]))), d) for f, (j, lo, hi, d) in FIELDS.items() if f in form})
            else:
                v = dict(FAST, **c.p["config"])
                c.p["selected"] = name
            pr[name] = dict(v, display=form.get("display") or name, builtin=False,
                            **{j: form[f] for f, j in (("tested_by", "testedBy"), ("tested_on", "testedOn"), ("buy_url", "buyUrl")) if form.get(f)})
        elif act == "delete":
            pr.pop(name, None)
        if c.p["selected"] == name and name in pr and (act == "select" or "base_exposure" in form):
            c.p["config"] = {k: pr[name][k] for k in PRINT_FIELDS}
        c.rev += 1
        c.save()
        self.send({"ok": True, "selected": c.p["selected"]})


def serve(card, port=0, layer_ms=20.0, pages=None):
    """A running server; the tests use it directly."""
    h = type("Mock", (H,), {"card": Card(Path(card), layer_ms),
                            "pages": [Path(x) for x in pages or [ROOT / "web/lab/out", "C:/PIO-build/ghp-wt"]]})
    srv = ThreadingHTTPServer(("127.0.0.1", port), h)
    srv.card = h.card
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--card", required=True)
    ap.add_argument("--port", type=int, default=8950)
    ap.add_argument("--layer-ms", type=float, default=20)
    a = ap.parse_args()
    s = serve(a.card, a.port, a.layer_ms)
    print("http://localhost:%d/  card: %s" % (s.server_port, a.card), flush=True)
    while True:
        time.sleep(3600)
