"""Mirror the GPL core's build scripts and source trees beside the downloadable binary."""
import concurrent.futures
import hashlib
import json
import subprocess
import urllib.request
from pathlib import Path

OUT=Path(__file__).resolve().parents[1] / "vendor" / "ffmpeg" / "sources"
OUT.mkdir(parents=True,exist_ok=True)
BUILDS=[
    ("ffmpegwasm/ffmpeg.wasm","71aa99d37c02a7b4c435275ca9ef50e612f6efa1"),
    ("FFmpeg/FFmpeg","n5.1.4"),("ffmpegwasm/x264","4-cores"),("ffmpegwasm/x265","3.4"),
    ("ffmpegwasm/libvpx","v1.13.1"),("ffmpegwasm/lame","master"),("ffmpegwasm/Ogg","v1.3.4"),
    ("ffmpegwasm/theora","v1.1.1"),("ffmpegwasm/opus","v1.3.1"),("ffmpegwasm/vorbis","v1.3.3"),
    ("ffmpegwasm/zlib","v1.2.11"),("ffmpegwasm/libwebp","v1.3.2"),("ffmpegwasm/freetype2","VER-2-10-4"),
    ("fribidi/fribidi","v1.0.9"),("harfbuzz/harfbuzz","5.2.0"),("libass/libass","0.15.0"),
    ("sekrit-twc/zimg","release-3.0.5"),("emscripten-core/emscripten","3.1.40"),
]
LOCK=OUT/"manifest.json"
locked={i["project"]:i for i in json.loads(LOCK.read_text())} if LOCK.exists() else {}
def mirror(spec):
    repo,ref=spec
    name=repo.split("/")[-1]
    if repo in locked:
        commit=locked[repo]["commit"]
    elif len(ref)==40:
        commit=ref
    else:
        matches=subprocess.check_output(["git","ls-remote",f"https://github.com/{repo}.git",f"refs/tags/{ref}^{{}}",f"refs/tags/{ref}",f"refs/heads/{ref}"],text=True).splitlines()
        if not matches: raise RuntimeError(f"No source ref for {repo} {ref}")
        line=next((x for x in matches if x.endswith("^{}")),matches[0])
        commit=line.split()[0]
    archive=f"{name}-{commit[:10]}.tar.gz"
    file=OUT/archive
    if not file.exists():
        url=f"https://codeload.github.com/{repo}/tar.gz/{commit}"
        data=urllib.request.urlopen(url,timeout=180).read()
        if len(data)>=100_000_000: raise ValueError(f"{name} exceeds repository file limit")
        file.write_bytes(data)
    digest=hashlib.sha256(file.read_bytes()).hexdigest()
    if repo in locked and digest!=locked[repo]["sha256"]: raise ValueError(f"{name} digest differs")
    print(archive,file.stat().st_size,flush=True)
    return dict(project=repo,ref=ref,commit=commit,file=archive,sha256=digest)
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    results=list(pool.map(mirror,BUILDS))
LOCK.write_text(json.dumps(results,indent=2)+"\n")

