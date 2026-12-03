# NYADES Optimizer — product and release specification

## Outcome

A person with a photo, drawing, game texture, animation, or video can choose a byte ceiling or a visual similarity floor, compare actual encodes and download the best measured eligible file. The application runs on static GitHub Pages. Decoding, analysis, measurement, search, preview and encoding run on the visitor's device. No account, upload, hosted encoder, desktop installation or API key is part of the workflow.

## Interaction contract

1. Open a file from disk or drop it. Show its name, exact bytes, dimensions, type and timeline information. Offer a small built-in still, animation and video for trying the actual pipeline.
2. Select a size ceiling in bytes/KB/MB or a similarity floor in percent. Re-rank known points immediately while dragging the target. For size, maximize measured similarity among eligible results; for similarity, minimize actual bytes above the threshold. For ties use the other dimension. Report an unmet target explicitly.
3. Choose competing formats or one codec. Show only controls implemented by that encoder. Expose compression quality/effort, palettes, dithering, prediction, alpha, subsampling, rate control, audio and temporal settings where the format supports them. Source dimensions and FPS are fixed during automatic exploration by default. Allow direct manual encodes.
4. Set the number of source frames used by exploratory trials. Spread them over the source duration. Encode the selected samples before scoring; do not encode the entire video to label it a quick sample. Keep approximate points visually distinct from final measurements. Preserve inter-frame behavior as far as the sampling method permits.
5. Update the rate–distortion plot as results arrive, support keyboard/click selection, and restore the exact associated profile. Show an original/output comparison with access to native pixel scale. A decoded still poster is labeled separately from an animated or playable result.
6. Stop cancels queued and running encodes. Resuming reuses measured points. Cache identity includes source content, encoder/metric revision, normalized profile, and sampling strategy/count. Durable entries store statistics; constrain memory for previews and downloadable blobs. Cancel old jobs on new input; stale completions must never replace a new source.
7. Verify shortlisted profiles with a full output encode. Actual file length decides a byte goal. Explain exactly what the similarity statistic measures, including temporal/spatial sampling. A prediction never enables a misleading download. Keep alpha, timestamps and audio according to the selected output and surface flattening, mute and static-frame conversions where relevant.

## Format coverage and implementation choices

Maintain separate import and export inventories. File extensions, containers and the codecs inside them are different. Record the browser build, detailed actual-codec manifest and representative round trips. Do not equate an upstream list of decoders with successful encoding.

| Family | Coverage to implement and test |
|---|---|
| Web stills | JPEG, PNG, WebP, AVIF, JPEG XL, bitmap, TIFF and optimized vector SVG/SVGZ. Include true alpha inputs, color and monochrome. |
| Desktop raster and artwork | JPEG 2000, HEIC/HEIF, OpenEXR, Radiance HDR, DDS/BC textures, ICO/CUR, TGA, PSD/PSB, QOI, PCX, PNM family, FITS, DPX, SGI and other usable desktop readers/writers. Distinguish composite/first-page imports from preserving layers or an image collection. Distinguish supported decode-only and export. |
| Motion images | GIF, APNG, animated WebP, AVIF sequences, animated JPEG XL and MNG where working browser-side writers and readers allow actual animation. Verify frame count, duration and repeat behavior. |
| Video | H.264/AVC, H.265/HEVC, VP8, VP9, AV1, MPEG-4 Part 2, MPEG-1/2, MJPEG, FFV1, ProRes and applicable desktop codecs. Offer suitable MP4/MOV, WebM, Matroska, AVI, MPEG and Ogg containers only for usable backend combinations. Check duration, frames and expected audio tracks. |
| Import compatibility | Decode browser-native files immediately when possible. Route other inputs through a locally loaded WASM decoder. Include common raw/desktop formats where the compiled backend can read real fixtures. Expose limitations for multi-layer documents, complex vectors, HDR display, unavailable encoders and browser memory. |

Use the same color-aware decoded-frame metric for comparisons across encoders, compute exact output bytes from the produced Blob and record the time to decode. A "best" claim describes the strongest measured eligible candidate under selected constraints. Worldwide leadership requires a comparative benchmark and cannot be inferred from format count.

## Engineering sequence and acceptance gates

| Step | Work | Evidence required |
|---|---|---|
| 1. Research and contracts | Inspect prior banner editor, published specs, existing optimizers, WASM bundles, browser API support and search papers. Decide file ownership and module contracts. | Sources with actionable conclusions; this specification; module interfaces and a reproducible backend inventory. |
| 2. Media engine | Lazy local codec workers, cancellation, parsed input metadata, encoder-specific controls, real frame decodes and native or decoded previews. | Fixtures re-open with observed signatures, dimensions, frames, transparency, durations, audio. Negative cases show an actionable error. |
| 3. Search | Diversify seed encodes, bracket promising quantizers, refine difficult secondary controls, retain the non-dominated points, and use samples to select full finalists. Bound workers by resources. | Tests for both goal modes, impossible targets, duplicates, cache hits, late completion and sampling; compare sampled predictions with full results on representative motion. |
| 4. Workbench | Build portable, keyboard-operable controls, two goal modes, a full-resolution comparison, accessible point table, advanced controls, file output, source replacement and cancellation. | Exercise normal interactions at narrow and wide layouts. Review live screenshots and test selecting a measured point and downloading the associated file. |
| 5. Integrate and benchmark | Local demos and fixture corpus covering line art, gradients, alpha, contrasting scenes and video with audio. Record elapsed time, sample count, actual bytes and measured quality for auditable runs. | Direct browser comparisons, cold/warm request trace, cache reuse, strict-size pass and infeasible target. Confirm no request transmits input media. |
| 6. Release | Publish a separate project repository and Pages site, include dependency notices, research, tested inventory, limitations and release notes. | Tagged GitHub release, Pages deployment status, live HTTPS entry, downloaded outputs inspected from the deployed site. Record exact version and browser environment. |

The browser may choose different hardware acceleration, memory limits or codec availability. The production status page and documentation must identify what a specific build supports. Use local workers on ordinary HTTPS without requiring cross-origin isolation headers unavailable on standard GitHub Pages.
