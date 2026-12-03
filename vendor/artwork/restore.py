"""Restore pinned, browser-only artwork dependencies and their distribution notices."""
import base64
import hashlib
import io
from pathlib import Path
import tarfile
import urllib.request

ROOT=Path(__file__).resolve().parent
PACKAGES={
    "emf-converter":("5.0.4","rVUpTNQU94SPp5oIwy9guKD51vYse1oM0aUl3fCpiAq60FVk9Hrdnbp/6Qk0u3enhkjLHeuaeeY1BPwqNYpi9g=="),
    "pdfjs-dist":("6.5.438","vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==")
}
for package,(version,digest) in PACKAGES.items():
    data=urllib.request.urlopen(f"https://registry.npmjs.org/{package}/-/{package}-{version}.tgz").read()
    assert base64.b64encode(hashlib.sha512(data).digest()).decode()==digest
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as archive:
        for entry in archive:
            if not entry.isfile():
                continue
            path=entry.name.removeprefix("package/")
            if package=="emf-converter":
                selected=path in ("LICENSE","THIRD_PARTY_NOTICES") or (path.startswith("dist/browser") and path.endswith(".mjs"))
            else:
                selected=path in ("LICENSE","build/pdf.min.mjs","build/pdf.worker.min.mjs") or (
                    path.startswith(("cmaps/","standard_fonts/","iccs/","wasm/")) and "quickjs" not in path.lower())
            if not selected:
                continue
            dest=ROOT/package/path
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(archive.extractfile(entry).read())

