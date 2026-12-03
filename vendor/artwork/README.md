# Browser artwork dependencies

The application loads these distributions on demand from this directory. The vendored browser modules and their supporting resource files are unmodified. Application integration lives in [artwork.js](../../src/artwork.js).

| Distribution | Included files | License and provenance |
|---|---|---|
| emf-converter 5.0.4 | ESM browser entry and its JavaScript chunks | [Apache-2.0](emf-converter/LICENSE), [upstream third-party notices](emf-converter/THIRD_PARTY_NOTICES), [source revision](https://github.com/ChristopherVR/emf-converter/tree/913d7b66558e353f2d7d83390ddc2fba5ca1ed79), [published distribution](https://registry.npmjs.org/emf-converter/-/emf-converter-5.0.4.tgz) |
| Mozilla PDF.js 6.5.438 | Browser module, worker, installed CMaps, standard fonts, ICC and image/color decoder assets | [Apache-2.0](pdfjs-dist/LICENSE), [CMap license](pdfjs-dist/cmaps/LICENSE), [font notices](pdfjs-dist/standard_fonts), [ICC notice](pdfjs-dist/iccs/LICENSE), [WASM notices](pdfjs-dist/wasm), [upstream source](https://github.com/mozilla/pdf.js), [published distribution](https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz) |

The restoration script downloads the named npm archives, verifies each SHA-512 digest and writes the same browser files. The PDF JavaScript sandbox and optional QuickJS runtime are outside the first-page image renderer. Browser imports use the committed distributions without installing npm dependencies. [Restoration script](restore.py) · [Import behavior and fixture measurements](../../docs/ARTWORK.md)
