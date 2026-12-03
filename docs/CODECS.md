# Browser codec engine

The media workbench ships local WebAssembly encoders and decoders. The core module supplies 38 export profiles. The workbench adds specialized desktop, vector, animation and browser-native backends through its media registry. The exact release results list each file that was encoded and reopened in the browser. [Release format verification](format-verification.json)

## Exports from the core

| Family | Encoded files | Settings and behavior |
| --- | --- | --- |
| Web stills | JPEG, PNG, lossy WebP, lossless WebP | JPEG exposes quantization and chroma subsampling. PNG exposes deflate effort and scanline prediction. WebP exposes encoder effort and quality in lossy mode. |
| Modern stills | AVIF, JPEG XL, HEIC | AVIF has independent color and alpha quality, speed, chroma and sharpness. JPEG XL has effort, progressive mode and decoding-speed tier. HEIC uses Kvazaar with adjustable quality and effort, a lossless HEVC auxiliary alpha item and a clean aperture for odd dimensions. |
| Desktop stills | TIFF, BMP | TIFF supports lossless deflate, LZW, PackBits and uncompressed RGBA. BMP uses 24-bit RGB. |
| Motion images | GIF, animated PNG, animated WebP | Variable delays and finite/infinite play counts. GIF has palette size, dither and an alpha threshold. APNG exposes compression and prediction. Animated WebP has quality and effort. |
| Web video | H.264 in MP4 and MPEG-TS, HEVC in MP4, VP8 and VP9 in WebM | H.264 and HEVC have quality, preset, keyframe interval and AAC bitrate. VP8 and VP9 have quality, speed, keyframe interval and Opus bitrate. WebM can carry alpha. |
| Production video | FFV1 in Matroska, ProRes and DNxHR in MOV, CineForm in MOV, HuffYUV and Ut Video in AVI, QuickTime Animation in MOV, Motion JPEG 2000 in MOV | FFV1 uses FLAC audio. Other profiles in this row use PCM. ProRes 4444, CineForm, FFV1, HuffYUV, Ut Video and QuickTime Animation can carry alpha. DNxHR requires at least 256 × 120. CineForm uses 16-pixel alignment. |
| Other video | MPEG-4 Part 2 in MP4 and AVI, MPEG-1 and MPEG-2 in Matroska, MJPEG in AVI, Theora in Ogg, WMV1 and WMV2 in ASF, H.263+ in AVI, H.263 in 3GP, PAL DV in AVI, Sorenson Spark in FLV, RealVideo 2 in RealMedia | MPEG-1/2 use a supported frame rate. H.263/3GP uses a standard picture size with letterboxing. PAL DV uses a 720 × 576 raster at 25 fps with 4:3 presentation. Theora retains repeated pictures in the Ogg timeline. |

FFmpeg supplies 184 compiled encoders (including audio and subtitles), 478 decoders, 172 muxers, 335 demuxers and 465 filters. The inventory includes component names, containers and descriptions. The application registry exposes the profiled combinations above. The shipped core lists a HAP, Lagarith, RV40 and first-generation Chinese AVS decoder. It has no HAP encoder, VVC, AVS2 or AVS3 encoder. The FFmpeg AV1 entry alone does not establish a working software AV1 video decoder. The workbench separately probes browser-native AV1 support. [Compiled capability manifest](../vendor/ffmpeg/capabilities.json)

## Imports and playback timing

FFprobe reads video and audio streams and presentation timestamps from files mounted directly from browser Blob storage. GIF graphics controls, APNG frame controls, WebP ANMF records and Ogg Theora page granules provide playback timing. Theora duplicate packets hold the previous picture. Animated WebP subframes are composited with their blend and disposal operations. The workbench passes the resulting frames to encoders losslessly. JPEG XL and AVIF have separate still-image WASM decoders. The desktop backend checks modern image sequences before choosing a still reader.

The core reports presentation dimensions, frame count, start times in seconds, duration, audio presence, alpha capability and repeat information. The play count is zero for infinite playback and one for a single play. GIF finite loop counts are converted from repetitions to total plays. HDR and wide-gamut data are viewed through an 8-bit SDR comparison pipeline. Alpha outside a format's capabilities, extra audio tracks, subtitles, file metadata, layers and attachments are outside these export profiles.

## Measurement and search

The browser decodes the candidate bytes and compares the frame displayed at each sample time. The metric averages SSIM across three channels in 8 × 8 windows on both black and white backgrounds. This exposes transparency loss and ignores hidden RGB under fully transparent pixels. Frames are aligned to the source presentation geometry and compared at up to 512 pixels on the longest edge in this backend. Exact displayed RGBA equality scores 100. A full export uses the actual Blob size and up to 16 timestamped comparisons, including both ends of a moving timeline when multiple samples are available. The poster pair comes from one of those comparisons.

An exploratory motion trial first extracts the selected source pictures, retaining short adjacent runs across the duration when the budget permits. It encodes the reduced sequence and measures that sequence's decoded output. A video estimate amortizes keyframes and container overhead, measures inter-frame packets, and uses a short source-audio encode at the chosen settings. A three-second H.264 fixture at quality 65 and 50% scale measured 51,153 bytes in full. Three source samples predicted 66,707 bytes and nine predicted 44,249 bytes. Stills and trials covering every input frame produce full-file measurements.

Files, candidates and codec buffers stay on the device. Single-thread codecs run in independent workers, with up to three concurrent core jobs according to browser hardware and available memory. Terminating a worker interrupts an active synchronous WASM encode. Large files remain subject to browser memory and WebAssembly address-space limits.

## Source and notices

The single-thread FFmpeg 5.1.4 runtime comes from the unmodified ESM payload of @ffmpeg/core 0.12.10, GPL-2.0-or-later. Its source download page contains the release's build scripts, FFmpeg and linked library source archives, Emscripten runtime sources, pinned revisions and SHA-256 digests. Source archives are separate downloads and are unnecessary for ordinary browser use. [FFmpeg source downloads and licenses](../vendor/ffmpeg/sources.html) · [Upstream build](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15)

jSquash AVIF 2.1.1 uses libavif 1.0.1, libaom 3.7.0 and libsharpyuv. JPEG XL 1.3.0 uses libjxl, Brotli, Highway and skcms. Each folder includes the upstream Apache 2.0 license and linked component notices. [AVIF build and source](https://github.com/jamsinclair/jSquash/tree/b7fa9ac9ec02f224847ad23d19d115f9e296a368/packages/avif/codec) · [AVIF notices](../vendor/avif/NOTICES.txt) · [JPEG XL build and source](https://github.com/jamsinclair/jSquash/tree/1b1964194611ece3ec984ab91c04726d1088f05e/packages/jxl/codec) · [JPEG XL notices](../vendor/jxl/NOTICES.txt)

HEVC video and HEIC use a dedicated single-thread Kvazaar 2.3.2 build. A small C bridge accepts one planar frame at a time. HEVC video streams FFmpeg's YUV output through the bridge and muxes packet timestamps in MP4. HEIC uses a primary HEVC picture and adds an auxiliary picture for actual transparency. ImageMagick independently decodes HEIC for comparison. [Kvazaar source](https://github.com/ultravideo/kvazaar/tree/6040962bed5cc68c5ad01234c38c08b8b2822068) · [BSD license](../vendor/kvazaar/LICENSE) · [Local build script](../scripts/vendor-codecs-kvazaar.py) · [C bridge](../src/codecs/kvazaar-bridge.c)

## Reproduction

Run these commands from the repository root. The browser test requires Python, Pillow, Playwright Chromium and a fixture-generating FFmpeg executable. When present, a separate native heif-convert also verifies the odd-size transparent HEIC output.

~~~sh
python scripts/vendor-codecs.py
python scripts/vendor-codec-sources.py
python scripts/vendor-codec-notices.py
node scripts/inspect-codec-core.mjs
python tests/codecs/browser.py --edges
~~~

To rebuild the included HEVC WASM, use Emscripten 3.1.74 and a Kvazaar checkout at the revision linked above.

~~~sh
python scripts/vendor-codecs-kvazaar.py /path/to/kvazaar --emcc /path/to/emcc
~~~
