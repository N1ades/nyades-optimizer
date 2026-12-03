# Format support

Open **Format library** in the application to inspect available import families and output encoders. On file selection the workbench offers outputs appropriate to the source. A format can have several encoders or containers with different controls. The [round-trip report](format-verification.json) records the exact profile, bytes, decoded dimensions, frame count and audio observation for each tested output.

| Source or output | Supported workflows |
|---|---|
| Web images | JPEG and MozJPEG, PNG and OxiPNG, lossy and lossless WebP, AVIF, JPEG XL, HEIC/HEIF, JPEG 2000, BMP and TIFF. |
| Vectors | Open and optimize SVG or compressed SVGZ, preserve vector geometry or rasterize a static vector. Self-contained clock-driven SVG animations can be compared at matching timestamps. Event-driven playback has no deterministic comparison timeline. |
| Desktop artwork and textures | OpenEXR, Radiance HDR, DDS with DXT and mip controls, TGA, ICO/CUR, flattened PSD/PSB, QOI, PCX, PNM family, FITS, DPX, Cineon, SGI, Sun raster, Farbfeld, XPM/XBM, JNG, WBMP and QuickDraw PICT. |
| Motion images | GIF, APNG, animated WebP, animated AVIF, animated JPEG XL, MNG and Aseprite animation. Comparison includes decoded timestamps. Motion-image outputs omit audio. |
| Video | AVC/H.264, HEVC/H.265, VP8, VP9, MPEG-1/2, MPEG-4 Part 2, FFV1, ProRes, MJPEG, DV, WMV, H.263, Theora and additional desktop formats. Native WebCodecs routes, including AV1, appear when the device supports the requested configuration. The output picker pairs each codec with its actual container. |
| Camera raw | Locally develop camera sensor files, including DNG, CR2/CR3, NEF/NRW, ARW, RAF, RW2, ORF and PEF. The [camera report](RAW.md) identifies the real files and checks applied. Export uses a rendered image format. |
| Artwork and additional readers | Import EMF/WMF and compressed EMZ/WMZ. First-page import supports PDF and PDF-compatible Illustrator files. JPEG XR (JXR/WDP/HDP) and BPG decode locally, including timed BPG animations. |

## Interpreting a result

- **Playback and decode.** A browser's built-in video player can support fewer formats than the local WASM engine. For an output that the player cannot play, the workbench can show decoded frames. The download keeps the selected codec and container.
- **Color and documents.** The comparison and raster processing paths use 8-bit display RGBA. A desktop export capable of carrying high dynamic range does not imply preservation of the source’s original floating-point samples, editing layers, metadata or color-grade pipeline. For a layered PSD/PSB the optimizer works on the composite.
- **Geometry and timing.** Some codecs impose dimensions or frame rates, such as standard H.263 sizes, PAL DV or Windows icons. The picker identifies constrained video modes. Inspect the decoded dimensions in the results. Input keys, durations and a decoder’s availability can vary by container.
- **Native video.** The application probes actual encoder support and also offers software routes for common codecs. Native codecs and playback vary across browsers and devices. Browser memory bounds the largest practical input.
