# Browser benchmark

On the three-second demo video, nine sampled frames predicted the WebCodecs H.264 file size within 3.2%. Three frames underestimated it by 52.9%. The full export was 63,028 bytes in both cases. These measurements describe the bundled fixtures on one Windows machine.

## Reproduce

Install Google Chrome, Python, Pillow and the Python Playwright package. Run the following from the repository root.

```sh
python benchmarks/run.py
```

The script starts a loopback HTTP server, selects local files in fresh Chrome contexts, exercises the application modules and writes the trials to [results.json](results.json). The final check opens the normal application, runs two searches and downloads their outputs. No test fixture or downloaded output is retained.

The recorded run used Chrome 158.0.8127.91 on Windows 11 with an AMD Ryzen 9 9950X3D. A cold trial is the first encode in a fresh browser context after source inspection. It includes codec startup as needed. JavaScript imports, browser launch and disk-cache state are outside that timer. Warm times are medians of three trials per sample count, with the testing order rotated. Encoding times include output verification and comparison-poster generation.

## Animation and video

All three routes used encoder quality 65 and retained source timing. The 16-frame APNG ran for 2 seconds and was resized from 1500 × 500 to 375 × 125. The 72-frame AVC/AAC clip ran for 3 seconds and was resized from 512 × 288 to 256 × 144. The full video outputs retained audio. Each route used the same profile for its samples and full export. Encoder quality values are specific to their implementation.

| Route | Full bytes | Cold inspect + first full encode | Warm full encode | Full RGB SSIM (%) |
|---|---:|---:|---:|---:|
| Animated WebP, FFmpeg WASM | 67,166 | 145 + 414 ms | 211 ms | 85.33 |
| H.264, FFmpeg WASM | 51,153 | 126 + 424 ms | 302 ms | 95.24 |
| H.264, WebCodecs | 63,028 | 123 + 1,125 ms | 449 ms | 94.18 |

| Route | Frames encoded | Estimated full bytes | Error against full | Warm trial | Full time / trial time |
|---|---:|---:|---:|---:|---:|
| Animated WebP, FFmpeg WASM | 3 | 72,779 | +8.4% | 49 ms | 4.31× |
| Animated WebP, FFmpeg WASM | 9 | 69,586 | +3.6% | 131 ms | 1.61× |
| H.264, FFmpeg WASM | 3 | 179,184 | +250.3% | 36 ms | 8.43× |
| H.264, FFmpeg WASM | 9 | 122,432 | +139.3% | 81 ms | 3.75× |
| H.264, WebCodecs | 3 | 29,695 | −52.9% | 223 ms | 2.02× |
| H.264, WebCodecs | 9 | 65,058 | +3.2% | 274 ms | 1.64× |

The native estimator measures compressed packet lengths, separates keyframes from adjacent predicted frames, and accounts for output audio and the container header. The three-frame probe contains just one neighboring frame pair. Motion in that pair was cheaper to encode than motion across the full clip. Candidate ranking uses the measured full output length to enforce the byte ceiling.

The motion score averages spatial RGB SSIM over decoded frames at up to 512 pixels on the long edge. Full trials compared 16 timeline positions. Short trials compared three or nine. Temporal sampling can miss brief artifacts. Browser scheduling, media complexity and encoder availability affect the timings. WebCodecs may use a hardware or software encoder.

## Still JPEG under 45,000 bytes

The source was the bundled 1160 × 520 WebP still. Both searches had twelve JPEG trials. The application could vary quality and chroma subsampling. The independent Canvas baseline varied the quality argument to `OffscreenCanvas.convertToBlob()` and refined the measured byte crossing. Each winner retained the original dimensions.

| Search | Output bytes | Independently rescored RGB SSIM (%) | Search time |
|---|---:|---:|---:|
| Application, first run | 40,481 | 97.814 | 650 ms |
| Application, repeat with measured profiles cached | 40,481 | 97.814 | 1.5 ms |
| Chrome Canvas JPEG | 44,159 | 97.755 | 173 ms |

Source inspection took an additional 7.6 ms for the application. The comparison column uses the same browser image decoder, 512-pixel scaling and scoring function for both winners. The application’s own decode path scored its file at 98.482%. The nearby independent scores describe one image. They do not establish an overall encoder ranking.

## Network observation

Two randomly generated local PNGs had the same private filename, dimensions and length (9,424 bytes) with different pixels and embedded metadata. Both went through file selection, search and download. The two distinct outputs reopened at 64 × 48.

Chrome reported 70 HTTP requests across that session, and the static server received 37. Every server request read a local application or codec path. There were zero off-origin requests, zero write or body-bearing requests and zero WebSocket connections in the observed workflow. The raw report includes the server path list.
