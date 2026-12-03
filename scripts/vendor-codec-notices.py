"""Regenerate the codec download index and accompanying upstream notices."""
import base64
import html
import json
import tarfile
import urllib.request
from pathlib import Path

vendor=Path(__file__).resolve().parents[1]/"vendor"
directory=vendor/"ffmpeg"/"sources"
manifest=json.loads((directory/"manifest.json").read_text())
rows=[]
texts=[]
for item in manifest:
    name=item["file"]
    rows.append(f'<li><a href="sources/{name}">{html.escape(item["project"])} {html.escape(item["ref"])}</a></li>')
    with tarfile.open(directory/name) as a:
        for member in a:
            path=member.name.partition("/")[2]
            base=path.upper()
            top="/" not in path and base.startswith(("COPYING","LICENSE","PATENTS","COPYRIGHT","NOTICE"))
            extra=base in {"DOCS/LICENSE.TXT","DOCS/FTL.TXT","SYSTEM/LIB/LIBC/MUSL/COPYRIGHT","SYSTEM/LIB/COMPILER-RT/LICENSE.TXT","SYSTEM/LIB/LIBCXX/LICENSE.TXT","SYSTEM/LIB/LIBCXXABI/LICENSE.TXT"}
            if member.isfile() and (top or extra):
                value=a.extractfile(member).read().decode("utf-8","replace")
                texts.extend([item["project"]+" / "+path+"\n",value,"\n"])
(vendor/"ffmpeg"/"NOTICES.txt").write_text("\n".join(texts),encoding="utf-8")
(vendor/"ffmpeg"/"sources.html").write_text("""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>FFmpeg browser core — source and licenses</title>
<h1>FFmpeg browser core</h1>
<p>This site distributes the unmodified single-thread WebAssembly and ESM runtime from @ffmpeg/core 0.12.10 under GPL-2.0-or-later.
The downloads below include the source trees and build scripts used for that release, including linked libraries and the Emscripten runtime.</p>
<p><a href="COPYING.GPLv2">GNU General Public License</a> · <a href="NOTICES.txt">Copyright and license notices</a> ·
<a href="sources/manifest.json">Source revisions and SHA-256 checksums</a> · <a href="capabilities.json">Compiled codec and format inventory</a></p>
<ul>"""+ "\n".join(rows)+"</ul></html>\n",encoding="utf-8")

urls={
 "avif":{
  "libavif LICENSE":"https://raw.githubusercontent.com/AOMediaCodec/libavif/v1.0.1/LICENSE",
  "AOM LICENSE":"https://aomedia.googlesource.com/aom/+/v3.7.0/LICENSE?format=TEXT",
  "AOM patent license":"https://aomedia.googlesource.com/aom/+/v3.7.0/PATENTS?format=TEXT",
  "libsharpyuv COPYING":"https://raw.githubusercontent.com/webmproject/libwebp/e2c85878f6a33f29948b43d3492d9cdaf801aa54/COPYING",
  "libsharpyuv PATENTS":"https://raw.githubusercontent.com/webmproject/libwebp/e2c85878f6a33f29948b43d3492d9cdaf801aa54/PATENTS",
 },
 "jxl":{
  "libjxl LICENSE":"https://raw.githubusercontent.com/libjxl/libjxl/9f544641ec83f6abd9da598bdd08178ee8a003e0/LICENSE",
  "libjxl PATENTS":"https://raw.githubusercontent.com/libjxl/libjxl/9f544641ec83f6abd9da598bdd08178ee8a003e0/PATENTS",
  "Brotli LICENSE":"https://raw.githubusercontent.com/google/brotli/35ef5c554d888bef217d449346067de05e269b30/LICENSE",
  "Highway LICENSE":"https://raw.githubusercontent.com/google/highway/e69083a12a05caf037cabecdf1b248b7579705a5/LICENSE",
  "skcms LICENSE":"https://skia.googlesource.com/skcms/+/64374756e03700d649f897dbd98c95e78c30c7da/LICENSE?format=TEXT",
 }}
for package,items in urls.items():
    text=["This package includes jSquash and Squoosh bindings (Apache License 2.0; see LICENSE).",
          "Original Squoosh bindings: Copyright 2020 Google Inc. All Rights Reserved.",
          "The upstream codec and linked dependencies retain these licenses.\n"]
    for title,url in items.items():
        data=urllib.request.urlopen(url,timeout=40).read()
        if url.endswith("format=TEXT"):data=base64.b64decode(data)
        text.extend([title,url,data.decode("utf-8","replace"),"\n"])
    (vendor/package/"NOTICES.txt").write_text("\n".join(text),encoding="utf-8")
