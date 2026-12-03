# Bundled software

All production codec assets are hosted in this repository. Open a component directory for the license text shipped with its distribution. Asset source archives and build tooling are separate from the files loaded in the browser.

| Component | Distribution and source |
|---|---|
| FFmpeg WebAssembly core and compiled dependencies | [Corresponding sources, notices and pinned checksums](../vendor/ffmpeg/sources), [GPLv2](../vendor/ffmpeg/COPYING.GPLv2), [FFmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm), [FFmpeg](https://ffmpeg.org/) |
| Kvazaar HEVC encoder | [Bundled component](../vendor/kvazaar), [source retrieval and build](../scripts/vendor-codecs-kvazaar.py), [upstream](https://github.com/ultravideo/kvazaar) |
| jSquash AVIF, JPEG XL, MozJPEG, OxiPNG and WebP | [jSquash](https://github.com/jamsinclair/jSquash), [AVIF](../vendor/avif), [JPEG XL](../vendor/jxl), [MozJPEG](../vendor/jpeg), [OxiPNG](../vendor/oxipng), [WebP](../vendor/webp) |
| ImageMagick WASM | [License and dependency notices](../vendor/magick), [magick-wasm](https://github.com/dlemstra/magick-wasm), [Magick.Native](https://github.com/dlemstra/Magick.Native), [ImageMagick](https://github.com/ImageMagick/ImageMagick) |
| Mediabunny | [Bundled license](../vendor/mediabunny/LICENSE), [upstream repository](https://github.com/Vanilagy/mediabunny) |
| SVGO | [Bundled license](../vendor/svgo/LICENSE), [upstream repository](https://github.com/svg/svgo) |
| PDF.js and EMF Converter | [Bundled distributions, notices and pinned restoration script](../vendor/artwork), [PDF.js](https://github.com/mozilla/pdf.js) |
| BPG and JPEG XR readers | [BPG decoder, sources and licenses](../vendor/bpg), [JPEG XR decoder and licenses](../vendor/jxr), [pinned restoration script](../scripts/vendor-image-readers.py) |

The [graphics manifest](../vendor/graphics-manifest.json) records package versions, archive integrity values and included files. [Graphics](../scripts/vendor-graphics.py), [codec bundles](../scripts/vendor-codecs.py) and [corresponding sources](../scripts/vendor-codec-sources.py) have separate retrieval scripts.
