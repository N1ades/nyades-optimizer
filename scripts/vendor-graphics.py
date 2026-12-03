"""Restore the pinned browser bundles from signed-by-integrity npm tarballs."""
import base64
import hashlib
import io
import json
from pathlib import Path
import tarfile
from urllib.request import urlopen


ROOT = Path(__file__).resolve().parents[1]
PACKAGES = {
    "@imagemagick/magick-wasm": ("0.0.46", "magick", ["LICENSE", "NOTICE", "dist/index.js", "dist/x86/magick.wasm"]),
    "mediabunny": ("1.66.5", "mediabunny", ["LICENSE", "dist/bundles/mediabunny.min.mjs"]),
    "svgo": ("4.1.0", "svgo", ["LICENSE", "dist/svgo.browser.js"]),
    "@jsquash/jpeg": ("1.6.0", "jpeg", ["LICENSE", "meta.js", "codec/LICENSE.codec.md", "codec/enc/mozjpeg_enc.js", "codec/enc/mozjpeg_enc.wasm"]),
    "@jsquash/webp": ("1.5.0", "webp", ["LICENSE", "meta.js", "codec/LICENSE.codec.md", "codec/enc/webp_enc.js", "codec/enc/webp_enc.wasm","codec/enc/webp_enc_simd.js","codec/enc/webp_enc_simd.wasm"]),
    "@jsquash/oxipng": ("2.3.0", "oxipng", ["LICENSE", "meta.js", "codec/LICENSE.codec.md","codec/pkg/squoosh_oxipng.js","codec/pkg/squoosh_oxipng_bg.wasm"])
}
lock = ROOT / "vendor" / "graphics-manifest.json"
old = json.loads(lock.read_text()) if lock.exists() else {}
packages = {}
for package, (version, directory, files) in PACKAGES.items():
    record = json.load(urlopen(f"https://registry.npmjs.org/{package}/{version}"))
    dist = record["dist"]
    data = urlopen(dist["tarball"]).read()
    checksum = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
    if checksum != old.get(package, {}).get("integrity", dist["integrity"]):
        raise ValueError(f"{package} failed integrity validation")
    dest = ROOT / "vendor" / directory
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for path in files:
            (dest / Path(path).name).write_bytes(archive.extractfile("package/"+path).read())
    packages[package] = {"version":version,"integrity":checksum,"registry":dist["tarball"],
                         "upstream":record.get("repository"),"commit":record.get("gitHead"), "files":files}
lock.write_text(json.dumps(packages,indent=2)+"\n")
