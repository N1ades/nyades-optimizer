"""Restore the pinned single-thread browser codec modules without a package manager."""
import base64
import hashlib
import io
import tarfile
import urllib.request
from pathlib import Path

VENDOR = Path(__file__).resolve().parents[1] / "vendor"
PACKAGES = [
    ("@ffmpeg/core", "0.12.10", "dzNplnn2Nxle2c2i2rrDhqcB19q9cglCkWnoMTDN9Q9l3PvdjZWd1HfSPjCNWc/p8Q3CT+Es9fWOR0UhAeYQZA=="),
    ("@jsquash/avif", "2.1.1", "LMRxd0fMgfCLtobDh0/sFYJMMiRJTNYSEEWvRDKXlAeZ08t3gI5V+1thIT0XjXJ+SVG7Zug9B0XPyx0Ti5VRNA=="),
    ("@jsquash/jxl", "1.3.0", "IVOPTneyOd9eBAuow+FnCYIP6wkIc7CjrCDnZGiqAPyJ63vMVxv3zoWiucGiZVh6u9vi/l40AkcS9QwkoVSAqA=="),
]
for name, version, checksum in PACKAGES:
    short = name.split("/")[1]
    url = f"https://registry.npmjs.org/{name}/-/{short}-{version}.tgz"
    data = urllib.request.urlopen(url).read()
    assert base64.b64encode(hashlib.sha512(data).digest()).decode() == checksum, name
    dest = VENDOR / ("ffmpeg" if short == "core" else short)
    dest.mkdir(parents=True, exist_ok=True)
    if short == "core":
        members = {f"dist/esm/ffmpeg-core.{ext}": f"ffmpeg-core.{ext}" for ext in ["js", "wasm"]}
    else:
        members = {f"codec/{op}/{short}_{op}.{ext}": f"{short}_{op}.{ext}" for op in ["enc", "dec"] for ext in ["js", "wasm"]}
        members.update({"meta.js": "meta.js", "LICENSE": "LICENSE"})
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for src, dst in members.items():
            (dest / dst).write_bytes(archive.extractfile("package/" + src).read())
(VENDOR / "ffmpeg" / "COPYING.GPLv2").write_bytes(urllib.request.urlopen(
    "https://raw.githubusercontent.com/FFmpeg/FFmpeg/n5.1.4/COPYING.GPLv2").read())

