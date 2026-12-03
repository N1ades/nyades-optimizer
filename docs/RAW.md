# Camera RAW import

The browser develops camera files with the LibRaw delegate in the bundled ImageMagick 7.1.2-35 Q8 WASM build. ImageMagick unpacks the source image, processes it with LibRaw and reads the resulting pixels. Bayer and X-Trans files go through demosaicing. The iPhone ProRAW fixture already contains linear image data. The working image for optimization has eight bits per channel. [ImageMagick RAW reader](https://github.com/ImageMagick/ImageMagick/blob/7.1.2-35/coders/dng.c), [fixture descriptions](https://github.com/tellodaniel/revelraw-sample-raw-files/releases/tag/v1).

## Verified cameras

Chrome 158.0.8127.91 on Windows opened these 14 files through the application's media interface. Each bounded PNG preview was reopened, checked for pixel variation and compared with the oriented source aspect ratio.

| Camera | Extension | Developed image |
|---|---|---:|
| Apple iPhone 12 Pro | DNG | 3024 × 4032 |
| Canon EOS 5D Mark IV | CR2 | 6744 × 4502 |
| Canon EOS D60 | CRW | 3088 × 2056 |
| Canon EOS R | CR3 | 6742 × 4498 |
| DJI Mavic 3 Pro Cine | DNG | 4032 × 3024 |
| Fujifilm X-T4 | RAF | 6246 × 4170 |
| Nikon Coolpix P1000 | NRW | 4624 × 3470 |
| Nikon Z 6 | NEF | 6064 × 4040 |
| OM System OM-1 | ORF | 5220 × 3912 |
| Panasonic Lumix DC-G9 | RW2 | 5208 × 3904 |
| Ricoh GR III | DNG | 6020 × 4024 |
| Sony α7 III | ARW | 6024 × 4024 |
| Sony Cyber-shot DSC-F828 | SRF | 3287 × 2460 |
| Sony Cyber-shot DSC-R1 | SR2 | 3925 × 2608 |

The preview worker applies image orientation and fits the developed image inside the requested display size. A request for a 640-pixel long edge produces a PNG with that long edge and the source aspect ratio. Full-resolution processing remains available to encoders. The Nikon P1000 also completed a JPEG export at 10% scale, which reopened at 462 × 347 pixels.

To check the distinction between RAW development and a camera preview, the test erased the three embedded JPEG payloads in a temporary copy of the Nikon NRW. They occupied 5,464, 388,800 and 1,730,381 bytes. The 640-pixel preview had the same decoded RGBA SHA-256 digest before and after the edit. The normal manual-encode workflow also downloaded a 5,525-byte JPEG from this camera. ImageMagick exposes a separate thumbnail-extraction option in its RAW reader. [Reader and thumbnail paths](https://github.com/ImageMagick/ImageMagick/blob/7.1.2-35/coders/dng.c#L687-L704).

The table covers the named camera and recording mode for each fixture. Other bodies, sensor modes and compression variants may use different layouts under the same extension. PEF has an existing reader mapping and was outside this corpus.

## Reproduce

Install Google Chrome, Python and the Python Playwright package. Run this from the repository root.

```sh
python tests/raw_browser.py
```

The first run downloads the public corpus into a temporary cache outside the repository. Pass `--fixtures PATH` to choose another folder. The test verifies the pinned SHA-256 manifest, checks each camera file and runs the decodes sequentially. The hosted application ships only its decoder. [CC0 test corpus](https://github.com/tellodaniel/revelraw-sample-raw-files/releases/tag/v1).
