"""Build the TinyMakerLab module (the resin test wizard) from web/lab/.

One ES module with everything inside (styles, pictures):
  <out>/lib/lab-X.Y.Z.js        loaded straight from gh-pages
  <out>/lib/lab-X.Y.Z.js.gz     the copy the printer keeps on its SD card
  <out>/lib/lab-X.Y.Z.sha256    what the printer checks that copy against
  <out>/lab-version.txt         the published version
  <out>/lab-versions.txt        every published version, newest first (the dashboard's picker)
  <out>/lab/models/*.zip        ready layers from web/lab/models (the grey test)
The .sha256 still has to be signed: scripts/sign_slicer.py --lab X.Y.Z

  python scripts/build_lab.py                     into web/lab/out (git-ignored)
  python scripts/build_lab.py --out C:/PIO-build/ghp-wt [--models <folder with TM_*.stl>]

--models also writes <out>/lab/models/*.stl.gz, the test models the wizard downloads.
The version is web/lab/VERSION; a published version never changes, raise it instead.
"""
import argparse
import base64
import gzip
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "web" / "lab"
PARTS = ["base", "rules", "tests", "store", "printer", "runs", "ui", "guide", "zip", "share", "main"]
DASHES = "\u2013\u2014\u2212"


def module() -> tuple[str, str]:
    ver = (SRC / "VERSION").read_text(encoding="ascii").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
        sys.exit(f"web/lab/VERSION: bad version {ver!r}")
    js = "".join((SRC / f"{p}.js").read_text(encoding="utf-8") for p in PARTS)
    img = {p.stem: "data:image/webp;base64," + base64.b64encode(p.read_bytes()).decode()
           for p in sorted((SRC / "img").glob("*.webp"))}
    used = set(re.findall(r"IMG\.(\w+)", js)) | set(re.findall(r"\bimg:'(\w+)'", js)) | set(re.findall(r"pic\('(\w+)'\)", js))
    if used != set(img):
        sys.exit(f"pictures: missing {sorted(used - set(img))}, unused {sorted(set(img) - used)}")
    css = (SRC / "style.css").read_text(encoding="utf-8")
    for mark, text in (("/*VER*/'0.0.0'", f"'{ver}'"), ("/*IMG*/{}", json.dumps(img))):
        assert js.count(mark) == 1, mark
        js = js.replace(mark, text)
    js += f"const CSS_TEXT={json.dumps(css)};\n"
    bad = [c for c in DASHES if c in js]
    if bad:
        sys.exit(f"long dashes in web/lab: {bad}")
    return ver, js


def gz(data: bytes) -> bytes:
    return gzip.compress(data, 9, mtime=0)     # same input, same bytes: the sum must not move


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=str(SRC / "out"))
    ap.add_argument("--models")
    a = ap.parse_args()
    out = Path(a.out)
    ver, js = module()
    lib = out / "lib"
    lib.mkdir(parents=True, exist_ok=True)
    raw = js.encode("utf-8")
    packed = gz(raw)
    old = lib / f"lab-{ver}.js"
    if (lib / f"lab-{ver}.sha256.sig").exists() and old.read_bytes() != raw:
        sys.exit(f"lab-{ver} is already signed and published with other contents - raise web/lab/VERSION")
    old.write_bytes(raw)
    (lib / f"lab-{ver}.js.gz").write_bytes(packed)
    (lib / f"lab-{ver}.sha256").write_bytes(f"{hashlib.sha256(packed).hexdigest()}  lab-{ver}.js.gz\n".encode())
    (out / "lab-version.txt").write_bytes((ver + "\n").encode())
    listed = out / "lab-versions.txt"
    vers = set(listed.read_text(encoding="ascii").split() if listed.exists() else []) | {ver}
    vers = sorted(vers, key=lambda v: [int(x) for x in v.split(".")], reverse=True)
    listed.write_bytes(("\n".join(vers) + "\n").encode())
    print(f"lab-{ver}: {len(raw)} B, {len(packed)} B gzipped -> {lib}")
    dst = out / "lab" / "models"
    dst.mkdir(parents=True, exist_ok=True)
    ready = {p.stem for p in (SRC / "models").glob("*.zip")}
    if ready != set(re.findall(r"zip:1,card:'([\w-]+)'", js)):
        sys.exit(f"web/lab/models does not match the zip models of tests.js: {sorted(ready)}")
    for n in ready:
        shutil.copyfile(SRC / "models" / f"{n}.zip", dst / f"{n}.zip")
    if a.models:
        names = sorted(set(re.findall(r"file:'(\w+)'", js)))
        for n in names:
            data = gz((Path(a.models) / f"{n}.stl").read_bytes())
            (dst / f"{n}.stl.gz").write_bytes(data)
            print(f"  {n}.stl.gz  {len(data)} B")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
