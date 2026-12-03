#!/bin/bash
# Build libbpg's decoder (Fabrice Bellard's BPG, bellard.org/bpg, release
# 0.9.8) to WebAssembly, from source, with the SYSTEM emscripten
# (/usr/lib/emscripten, Arch package emscripten 6.0.9), into ./dist/ for
# goldenlayouteditor's BPG viewer (public/bpg-worker.js).
#
# No emsdk / other emscripten and no prebuilt libbpg (nor Bellard's own
# bpgdec*.js) is ever used: /usr/lib/emscripten is first on PATH and every
# EMSDK/EM_CONFIG variable is unset, so emcc uses its own
# /usr/lib/emscripten/.emscripten.
#
# Only the decoder is compiled (libbpg.c and the HEVC decoder it carries,
# libavcodec/libavutil cut down), with the defines upstream's Makefile gives
# libbpg.a: -DUSE_VAR_BIT_DEPTH (8 to 14 bits) and -DUSE_PRED (animations),
# the two Bellard's JS decoders split between bpgdec.js and bpgdec8a.js. It
# is linked with wrapper/bpgwasm.c, a small C API: a file's info, then each
# frame as 8-bit RGBA. The heap grows as needed (bpgdec*.js have 32 MiB).
# Into an ES module:
#   dist/libbpg.mjs    the emscripten glue, `export default createLibbpg`
#   dist/libbpg.wasm
#   dist/BUILDINFO     versions, checksum of the source, compiler
#
# Usage:  ./build.sh                 fetch (if needed) and build
#         SKIP_FETCH=1 ./build.sh    reuse the unpacked source
set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
SRC="$ROOT/src/libbpg-0.9.8"
OUT="$ROOT/dist"
LOGS="$ROOT/logs"

URL=https://bellard.org/bpg/libbpg-0.9.8.tar.gz
SHA256=c0788e23bdf1a7d36cb4424ccb2fae4c7789ac94949563c4ad0e2569d3bf0095

# ---------------------------------------------------------------- toolchain
export PATH="/usr/lib/emscripten:$PATH"
unset EMSDK EMSDK_NODE EMSDK_PYTHON EM_CONFIG EMSCRIPTEN_ROOT EM_CACHE EMCC_CFLAGS CFLAGS CXXFLAGS LDFLAGS || true
die() { echo "ERROR: $*" >&2; exit 1; }
[ "$(command -v emcc)" = /usr/lib/emscripten/emcc ] || die "emcc is not the system one: $(command -v emcc)"
EMCC_VERSION="$(emcc --version | head -1)"
case "$EMCC_VERSION" in *" 6.0.9"*) ;; *) die "expected emcc 6.0.9, got: $EMCC_VERSION" ;; esac
mkdir -p "$LOGS"
{ echo "== $(date -u -Is)"; echo "emcc: $(command -v emcc)"; echo "$EMCC_VERSION"; pacman -Q emscripten 2>/dev/null; } | tee -a "$LOGS/toolchain.log"

# ---------------------------------------------------------------- fetch
if [ -z "${SKIP_FETCH:-}" ]; then
    mkdir -p "$ROOT/src"
    TARBALL="$ROOT/src/$(basename "$URL")"
    [ -f "$TARBALL" ] || curl -sSfL -o "$TARBALL" "$URL" || die "download $URL"
    echo "$SHA256  $TARBALL" | sha256sum -c --quiet - || die "$TARBALL is not the pinned release"
    rm -rf "$SRC" && tar -xzf "$TARBALL" -C "$ROOT/src" || die "unpack"
fi
[ -f "$SRC/libbpg.c" ] || die "no source in $SRC"

# ---------------------------------------------------------------- compile and link
# upstream's LIBBPG_OBJS
SOURCES="libavcodec/hevc_cabac.c libavcodec/hevc_filter.c libavcodec/hevc.c libavcodec/hevcpred.c libavcodec/hevc_refs.c
    libavcodec/hevcdsp.c libavcodec/hevc_mvs.c libavcodec/hevc_ps.c libavcodec/hevc_sei.c
    libavcodec/utils.c libavcodec/cabac.c libavcodec/golomb.c libavcodec/videodsp.c
    libavutil/mem.c libavutil/buffer.c libavutil/log2_tab.c libavutil/frame.c libavutil/pixdesc.c libavutil/md5.c
    libbpg.c"
rm -rf "$OUT"; mkdir -p "$OUT"
(
    cd "$SRC" || exit 1
    emcc -O2 -w -D_ISOC99_SOURCE -D_POSIX_C_SOURCE=200112 -D_XOPEN_SOURCE=600 -DHAVE_AV_CONFIG_H -std=c99 -D_GNU_SOURCE=1 \
        -DUSE_VAR_BIT_DEPTH -DUSE_PRED -fno-asynchronous-unwind-tables \
        -I. $SOURCES "$ROOT/wrapper/bpgwasm.c" -o "$OUT/libbpg.mjs" \
        -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createLibbpg \
        -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB \
        -sEXPORTED_FUNCTIONS='["_bpgw_decode","_bpgw_frame","_bpgw_close","_malloc","_free"]' -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32"]' \
        -sEMIT_PRODUCERS_SECTION=1
) > "$LOGS/build.log" 2>&1 || { tail -40 "$LOGS/build.log"; die "build failed (see $LOGS/build.log)"; }

{
    echo "libbpg 0.9.8 from $URL (sha256 $SHA256)"
    echo "compiler: $EMCC_VERSION (/usr/lib/emscripten)"
    echo "built: $(date -u -Is)"
    (cd "$OUT" && sha256sum libbpg.mjs libbpg.wasm)
} > "$OUT/BUILDINFO"
cat "$OUT/BUILDINFO"
