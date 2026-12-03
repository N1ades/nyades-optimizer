# File compressor

[Open the optimizer](https://n1ades.github.io/nyades-optimizer/) · [Format support](docs/FORMATS.md) · [Measured performance](benchmarks/README.md)

Find the best measured version of a picture, animation or video for a file-size budget. Or set a minimum visual similarity and find the smallest verified file that reaches it. The site reads local files in the browser and runs its encoders on your device. It loads its own JavaScript and WebAssembly modules on demand.

1. Drop a file or open one of the three examples.
2. Select **File size** or **Similarity**, set your target and choose the output formats to compare.
3. Select **Compress file**. For motion, adjust how many frames each quick trial samples. The curve distinguishes estimates from measured full-file results. Moving the target ranks existing results immediately.
4. Click a point to restore its settings, compare the result at 100% zoom, and download the verified output. Enable continuous search to keep exploring new settings until you stop or exhaust the available profiles.

Searches keep resolution and frame rate fixed by default. Expert controls expose the selected encoder’s actual options. The English and Russian interfaces include a keyboard-accessible results table and a mobile layout.

## What the measurements mean

The download’s byte count comes from the complete encoded file. The visual percentage measures decoded image similarity. Motion scores use sampled timestamps, and comparison images use a grid of up to 512 pixels on the long edge. Preview zoom can show the decoded file at its actual pixel dimensions. Sound contributes to the file size and is separate from the visual score. Search can report that no measured file meets your target.

Completed profile statistics are cached in the browser. The measurement key includes the source content and encoder settings. A repeat search can recover the measurements after reload; the selected download can be regenerated locally. The [benchmark](benchmarks/README.md) includes sample prediction error, cold/warm timing and an observed network trace.

## Run locally

With Node.js installed, run the following in a checkout.

```sh
npm start
```

Open the loopback address printed by the server. No build or package installation is required to serve this checkout. GitHub Pages serves the same static files. The development server delivers assets only.

## Verification and implementation

- [Product specification and acceptance plan](docs/SPEC.md)
- [Interaction guide and design decisions](docs/UX.md)
- [Research and technical references](docs/RESEARCH.md)
- [Camera RAW verification](docs/RAW.md)
- [Export round trips](docs/format-verification.json)
- [Browser codec engine and controls](docs/CODECS.md)
- [Third-party components and sources](docs/THIRD_PARTY.md)

Run `npm test` for the search suite. With Python Playwright, Pillow, Chrome and ffprobe installed, run `python tests/workbench_flow.py` and `python tests/format_matrix.py` against the local server. Their `--url` option also accepts a deployed project URL.
