"""Build the bundled HEVC encoder using Emscripten 3.1.74 and Kvazaar 2.3.2."""
import argparse
import shutil
import subprocess
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument("source",type=Path,help="Kvazaar checkout at 6040962bed5cc68c5ad01234c38c08b8b2822068")
p.add_argument("--emcc",default="emcc")
args=p.parse_args()
root=Path(__file__).resolve().parents[1]
src=args.source.resolve()/"src"
dest=root/"vendor"/"kvazaar"
dest.mkdir(parents=True,exist_ok=True)
inputs=[f for f in src.glob("*.c") if f.name not in {"cli.c","encmain.c","yuv_io.c"}]
inputs.extend((src/"strategies").rglob("*.c"))
inputs.extend((src/"extras").glob("*.c"))
inputs=[f for f in inputs if f.name!="getopt.c"]
cmd=[args.emcc,"-O3","-DNDEBUG","-std=gnu11","-DKVZ_BIT_DEPTH=8",
     "-I"+str(src),*map(str,sorted(inputs)),str(root/"src/codecs/kvazaar-bridge.c"),
     "--no-entry","-sSTACK_SIZE=8388608","-sMODULARIZE=1","-sEXPORT_ES6=1","-sENVIRONMENT=worker","-sFILESYSTEM=0","-sALLOW_MEMORY_GROWTH=1",
     '-sEXPORTED_FUNCTIONS=_begin_encoder,_encode_frame,_end_encoder,_output_data,_malloc,_free',
     "-o",str(dest/"kvazaar.js")]
subprocess.run(cmd,check=True)
shutil.copyfile(src.parent/"LICENSE",dest/"LICENSE")
emroot=Path(shutil.which(args.emcc) or args.emcc).resolve().parent
notices=[]
for name in ["LICENSE","system/lib/libc/musl/COPYRIGHT","system/lib/compiler-rt/LICENSE.TXT"]:
    notices.extend(["Emscripten 3.1.74 / "+name,(emroot/name).read_text(encoding="utf-8"),""])
(dest/"NOTICES.txt").write_text("\n".join(notices),encoding="utf-8")

