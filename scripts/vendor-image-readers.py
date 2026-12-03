"""Restore the browser JPEG XR and BPG readers and the BPG decoder sources."""
import hashlib
import io
from pathlib import Path
import tarfile
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1] / "vendor"
packages = [
    ("jxr", "https://registry.npmjs.org/@discourse/jxr/-/jxr-1.0.0.tgz",
     "8bcea977b3f0d94914a75877861656a2da37791fb7e2456e652c2552b2b1ab89",
     ["LICENSE", "codec/dec/jxr_dec.js", "codec/dec/jxr_dec.wasm"]),
    ("bpg", "https://registry.npmjs.org/@kreijstal/libbpg-wasm/-/libbpg-wasm-0.9.8-build.1.tgz",
     "a48f4706786b8751080b874d44d837bee2bf7b85dca16f3442e77ca2da59cb82",
     ["BUILDINFO","libbpg.mjs","libbpg.wasm","build/build.sh","build/wrapper/bpgwasm.c",
      "LICENSES/LGPL-2.1.txt","LICENSES/libbpg-README"]),
]

def fetch(url, digest):
    with urlopen(url, timeout=90) as response:
        content = response.read()
    if hashlib.sha256(content).hexdigest() != digest:
        raise ValueError(f"Unexpected checksum for {url}")
    return content

for folder, url, digest, entries in packages:
    with tarfile.open(fileobj=io.BytesIO(fetch(url, digest)), mode="r:gz") as archive:
        for entry in entries:
            target = root / folder / entry
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.extractfile("package/" + entry).read())

(root / "bpg" / "libbpg-0.9.8.tar.gz").write_bytes(fetch(
    "https://bellard.org/bpg/libbpg-0.9.8.tar.gz",
    "c0788e23bdf1a7d36cb4424ccb2fae4c7789ac94949563c4ad0e2569d3bf0095"))
(root / "jxr" / "LICENSE.jxrlib.md").write_bytes(fetch(
    "https://raw.githubusercontent.com/bvibber/jpegxr/1c5bb1dea59a18309216fbba63c683a080175899/license.md",
    "f7a19d880e5c4cd98701970ae9550775b66fce292e7946b4af6a15f4887151d6"))
