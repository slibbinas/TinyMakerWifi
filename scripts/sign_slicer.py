#!/usr/bin/env python
"""Sign the slicer and TinyMakerLab file lists on gh-pages (SL-sign, firmware 1.0.6+).

The printer copies the slicer module onto its SD card only if the files match
the sums in lib/slicer-X.Y.Z.sha256, and since 1.0.6 it trusts that list only
if lib/slicer-X.Y.Z.sha256.sig carries our ECDSA-P256 signature over it - the
same keys as the firmware self-update (scripts/dev/gen_fw_signing_key.py).
Firmware up to 1.0.5 ignores the .sig and keeps checking GitHub's certificate,
so signing changes nothing for it.

The signed message is built exactly like slicerListSigOk() in src/Network.ino
(for TinyMakerLab, --lab, the first line is "tinymaker-lab-sig-v1"):
  "tinymaker-slicer-sig-v1\\n" + version + "\\n" + sha256hex(list without CRs)
CRs are dropped on both sides, so a list checked out with CRLF still verifies.

Usage (PlatformIO penv python - it has `cryptography`):
  python scripts/sign_slicer.py 3.9.0           sign one version
  python scripts/sign_slicer.py --all           sign every list on gh-pages
  python scripts/sign_slicer.py --check         verify every .sig, change nothing
Options: --lab  the same for lab-X.Y.Z.sha256 (scripts/build_lab.py) instead of the slicer,
         --ghp <gh-pages worktree> (default C:/PIO-build/ghp-wt),
         --backup  sign with the backup key (only when the primary is gone).

The script only writes files into the gh-pages worktree; commit and push there
by hand, together with the list itself.
"""
import argparse
import base64
import hashlib
import re
import sys
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "dev"))
from gen_fw_signing_key import PUBKEY_HEADER, key_path  # noqa: E402

VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")


KIND = "slicer"     # or "lab": the file names and the first line of the message


def message(version: str, listing: bytes) -> bytes:
    sha = hashlib.sha256(listing.replace(b"\r", b"")).hexdigest()
    return f"tinymaker-{KIND}-sig-v1\n{version}\n{sha}".encode()


def firmware_public_keys():
    """The public keys the firmware carries, read from src/update_pubkey.h."""
    text = PUBKEY_HEADER.read_text(encoding="utf-8")
    pems = re.findall(r"-----BEGIN PUBLIC KEY-----.*?-----END PUBLIC KEY-----", text, re.S)
    if len(pems) != 2:
        sys.exit(f"{PUBKEY_HEADER}: expected 2 public keys, found {len(pems)}")
    return [serialization.load_pem_public_key(p.encode()) for p in pems]


def verifies(pubkeys, version: str, listing: bytes, sig_b64: str) -> bool:
    try:
        sig = base64.b64decode(sig_b64.strip(), validate=True)
    except ValueError:
        return False
    msg = message(version, listing)
    for pub in pubkeys:
        try:
            pub.verify(sig, msg, ec.ECDSA(hashes.SHA256()))
            return True
        except InvalidSignature:
            pass
    return False


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("versions", nargs="*")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--backup", action="store_true")
    ap.add_argument("--ghp", default="C:/PIO-build/ghp-wt")
    ap.add_argument("--lab", action="store_true")
    a = ap.parse_args()
    if a.lab:
        global KIND
        KIND = "lab"

    lib = Path(a.ghp) / "lib"
    if not lib.is_dir():
        sys.exit(f"{lib} not found - is --ghp the gh-pages worktree?")
    on_pages = sorted(p.name[len(KIND) + 1:-len(".sha256")] for p in lib.glob(f"{KIND}-*.sha256"))
    versions = on_pages if (a.all or a.check) else a.versions
    if not versions:
        sys.exit("name a version, or pass --all / --check")
    for v in versions:
        if not VERSION_RE.match(v):
            sys.exit(f"bad version: {v}")
        if not (lib / f"{KIND}-{v}.sha256").exists():
            sys.exit(f"lib/{KIND}-{v}.sha256 is not on gh-pages")

    pubkeys = firmware_public_keys()
    bad = 0
    if a.check:
        for v in versions:
            sig_path = lib / f"{KIND}-{v}.sha256.sig"
            listing = (lib / f"{KIND}-{v}.sha256").read_bytes()
            ok = sig_path.exists() and verifies(pubkeys, v, listing, sig_path.read_text())
            print(f"  {'OK ' if ok else 'BAD'} {KIND}-{v}" + ("" if sig_path.exists() else "  (no .sig)"))
            bad += not ok
        return 1 if bad else 0

    path = key_path(backup=a.backup)
    if not path.exists():
        sys.exit(f"signing key not found: {path}")
    key = serialization.load_pem_private_key(path.read_bytes(), password=None)
    for v in versions:
        listing = (lib / f"{KIND}-{v}.sha256").read_bytes()
        sig = base64.b64encode(key.sign(message(v, listing), ec.ECDSA(hashes.SHA256()))).decode()
        # Check against the keys the FIRMWARE carries, not the key just used: a
        # signature from a key the printers do not know would publish fine and
        # then be refused on every printer.
        if not verifies(pubkeys, v, listing, sig):
            sys.exit(f"{KIND}-{v}: the signature does not verify against {PUBKEY_HEADER.name}")
        (lib / f"{KIND}-{v}.sha256.sig").write_text(sig + "\n", encoding="ascii", newline="\n")
        print(f"  signed {KIND}-{v}  ({'backup' if a.backup else 'primary'} key)")
    print(f"\nNext, by hand:  cd {a.ghp} ; git add lib ; git commit ; git push")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
