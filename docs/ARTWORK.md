# Importing Windows and Illustrator artwork

## Windows metafiles

Open an EMF, WMF, EMZ or WMZ file. EMZ and WMZ contain gzip-compressed metafiles. Import replays the original drawing locally, records its SVG geometry and compares the rendered SVG with a raster replay. The comparison uses the optimizer’s RGB SSIM metric over black and white backgrounds with a maximum edge of 768 pixels. Matching dimensions and a score of at least 99.5 retain the SVG. Other results use the replay bitmap at the metafile’s original pixel dimensions. Raster records inside a retained vector document remain embedded images.

The note below the filename identifies the representation actually used. A retained vector offers SVG and SVGZ alongside raster encoders. A rasterized drawing offers the still-image encoders. Original Windows drawing records, editable Office objects and font files are outside both output formats. Text uses the fonts available to the browser. The comparison measures consistency between the two import renderings on this device. [Upstream converter limitations](https://christophervr.github.io/emf-converter/)

## Illustrator and PDF

Open a PDF or an Illustrator file saved with **Create PDF Compatible File**. The first page or artboard renders onto white at 96 dpi, using the page’s crop box and rotation. The source note identifies the page count, pixel dimensions and white background. Registration marks, layers, other artboards and document interactivity are outside this first-page bitmap workflow. Classic PostScript Illustrator files need a new PDF-compatible or SVG export. Encrypted PDFs must be unlocked before import.

Rendering has a 32-megapixel artboard limit and a maximum side of 32,767 pixels. The two limits apply before the large raster allocation. PDF fonts, CMaps, color profiles and image decoders are served by the application itself. [Mozilla PDF.js document API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html)

## Browser measurements

Chrome 158.0.8127.91 opened independent LibreOffice regression drawings and their gzip copies. The compressed and uncompressed pairs produced the same dimensions and nonwhite pixel counts.

| Source | Imported representation | Observed geometry |
|---|---|---|
| LibreOffice EMF region fill | SVG | 150 × 150, red center |
| LibreOffice EMF angle arc and its EMZ copy | PNG | 501 × 501 |
| LibreOffice EMF line | PNG | 43 × 28 |
| LibreOffice WMF line and its WMZ copy | SVG | 541 × 536 |
| LibreOffice WMF hatch brush | SVG | 96 × 96 |
| Original npm Illustrator logo | PNG | 1008 × 420, one page |
| Independently written two-page red/green PDF | PNG | 96 × 48, red first page |

The normal file picker opened the original WMF and Illustrator drawings. The WMF produced a downloadable SVGZ that decompressed as SVG. The Illustrator PNG reopened at 1008 × 420. A second renderer, Poppler, rendered the same page at 96 dpi. The average per-channel difference after reducing both images to 252 × 105 was 1.126 on a 0–255 scale. Browser request inspection saw only GET requests to the application origin. The test fetches reference inputs with Python before opening the browser.

The fixtures are fetched from pinned upstream revisions and checked by SHA-256. Run the browser test with Python Playwright, Pillow and installed Chromium or Chrome. Install Poppler’s `pdftoppm` to repeat the independent PDF pixel comparison. [LibreOffice EMF fixtures](https://github.com/LibreOffice/core/tree/adc1b2e5c0f9e4d43c31926e5a6b91e7e7b29014/emfio/qa/cppunit/emf/data) · [LibreOffice WMF fixtures](https://github.com/LibreOffice/core/tree/adc1b2e5c0f9e4d43c31926e5a6b91e7e7b29014/emfio/qa/cppunit/wmf/data) · [Illustrator fixture from npm](https://github.com/npm/logos/blob/cc343d8c50139f645d165aedfe4d375240599fd1/npm%20logo/classic/npm-2009-logo.ai)

```text
python tests/artwork_browser.py
```
