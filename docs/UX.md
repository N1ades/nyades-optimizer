# Using the optimizer

Open a local file or try a built-in example. Compression starts automatically. Compare the original with the first verified output and download it while the search continues. If you already know the limit, use **Set a size or quality target first** before opening the file. The theme selector in the header offers light, dark and system modes and remembers the selection.

Use **Remove file** beside the filename to stop the current job and return to the file picker.

## Choose a target

- **File size** defaults to the highest measured similarity among verified files smaller than the original. Equal scores favor the smaller file. The control beside the filename opens the size or similarity target. Editing the size sets a custom limit. KB and MB use decimal units.
- **Similarity** finds the smallest measured file that reaches the percentage. Move the slider or type a value. The plot and selection update as measurements become available.
- **Output format** shows the file types being compared. Expand it to choose encoders.
- **Advanced settings** includes the selected encoder’s actual parameters. Scale and frame rate are locked by default. A frame rate of zero preserves the source timing. **Encode these settings** measures a particular profile directly. Enable **Keep refining until stopped** for continuing search batches. **Concurrent trials** uses Auto at zero. Auto chooses parallelism from the device and frame size. A manual value limits independent trials, and individual native or desktop codecs can impose a smaller worker limit.

Open **Codec library** to distinguish import support from export choices. The dialog links to the tested inventory and implementation research.

## Read the results

The recommended download is the closest measured match within a size limit, or the smallest verified file that meets a similarity target. The download bar shows the original and compressed sizes, percentage change, output format and measured similarity. Open **Compare versions** to pick another point or row. **Use recommended file** restores the recommendation.

The chart plots file size horizontally and visual similarity vertically. A curve follows the best measured scores as the size increases. Dashed lines represent exploratory trials and solid lines represent verified encodes. Outputs from different media families have separate curves. Tab to the chart, move between points with the arrow keys, and press Enter to inspect a point. The same selection appears in the keyboard-accessible table.

A motion sample can predict a different size from the eventual file, especially when motion, keyframes or audio dominate the bitrate. A still trial encodes an image directly. Selecting a row restores the associated profile. **Encode full file** creates a complete output. **Download file** saves the bytes attached to the selected, verified point. The selected result shows its exact byte count and distance from the active target.

**Fit** scales the comparison to the available space. **100%** assigns one source pixel to one CSS pixel. Higher zoom and scrolling inspect finer detail. **Swipe** reveals the encoded image on the right, and **Side by side** links the two scroll positions. The checkerboard shows transparency. During a profile change, **Previous result** keeps the existing output playing until its replacement is ready. Download becomes available after the new output is verified. Video controls synchronize playback and let the listener choose original audio, encoded audio or silence. The frame strip selects a source timestamp. Poster and sampled-frame labels distinguish those views from continuous playback.

Expand **How similarity is measured** to see how visual scores are calculated. The selected measurement can show its pixel dimensions, frame count and decode time. A full encode establishes the byte length of the entire output. Its visual score still uses the configured spatial and temporal measurement.

## Interaction design and verification

The first-launch design uses an operating workspace with one import action, three real sample files and two explicit goals. The comparison area stays in place after import. Compression settings are collapsed below the result on both wide and narrow screens. Native labels, input elements, disclosure controls and a results table support keyboard navigation. English and Russian are included. A browser language match sets the initial locale and a manual selection is remembered.

The design applied Genrich Altshuller’s TRIZ principle of preliminary action to the sample-first search. The expensive full encode is delayed while candidate settings are explored. A cognitive walkthrough covered importing an unfamiliar format, choosing between size and similarity, and identifying which result is ready to download. This was an expert inspection. The resulting changes included exact-byte entry, visibly different trial and verified points, and an explicit full-output action.

The real application workflow was exercised in Chrome 158.0.8127.91 on Windows at 1365 × 920 and 390 × 844 CSS pixels.

| User action | Observed outcome |
|---|---|
| Open the built-in still, choose WebP and enter 60 KB | The search produced 14 measured profiles. The downloaded file reopened as 1160 × 520 WebP, 55,380 bytes. |
| Select another curve point, then change the goal to 92% similarity | The selected profile restored its quality value. The new target selected 5,814 bytes with a measured score of 94.10%. |
| Inspect the still at 100% in side-by-side mode | The original comparison plane measured 1160 CSS pixels in width. Switching back to Swipe and moving its divider changed the visible boundary. |
| Open the video, switch to Russian, choose three sample frames, pause and resume | The 75 KB default budget produced a 69,579-byte MP4 containing 72 H.264 frames at 512 × 288 across 3.000 seconds, plus an AAC audio stream. Selecting a frame opened its comparison. |
| Save the results | The local test observed GET and HEAD requests only and no uncaught page errors. |

Run the following checks after starting the local server. The flow test requires Python Playwright, Pillow, Chromium or installed Chrome, and FFprobe. Its optional evidence directory stores screenshots, downloaded files and a measurement summary.

```text
python tests/ui_smoke.py
python tests/workbench_flow.py --url http://127.0.0.1:4177
python tests/vector_browser.py
python tests/artwork_browser.py
```

## Vector previews

SVG and SVGZ outputs retain SVG markup. SVGZ wraps the optimized document in gzip. SVGO preserves IDs and viewBox references, and a fresh browser decode supplies the pixels used for the score. Active scripts, embedded HTML and external resources must be removed or embedded as suitable image data before importing. SVGs are rendered as images.

Clock-based declarative SVG animation is evaluated at matching times by shifting clock starts in detached preview copies. A verified vector export has an exact byte count. Its motion score averages representative frames over the observed timing window. CSS- or event-driven timing that cannot be aligned is reported as unavailable. Chromium round trips checked gradient references, geometry and gzip reopening. A red-to-blue SMIL test produced red at 0 seconds and blue at 0.5 seconds, and the five-point comparison of its SVGZ export scored 100.

Canvas image drawing uses an animation’s default or first image. The time-shifted preview copies allow the optimizer to compare separate SMIL frames using that behavior. [HTML canvas image source rules](https://html.spec.whatwg.org/multipage/canvas.html#image-sources-for-2d-rendering-contexts) · [SVG image-mode processing](https://svgwg.org/svg2-draft/conform.html#processing-modes)
