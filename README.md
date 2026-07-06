# Laghu PDF

Laghu PDF is a small browser-only app by ANB Solutions Inc for compressing PDF documents under a target size, with 0.95 MB as the default target. It also accepts JPG, PNG, and WebP images when you need to turn a photo into a PDF.

## Why it is private

- The selected PDF or image is processed in the browser with PDF.js, canvas, and `pdf-lib`.
- There is no upload endpoint, server storage, analytics, or database.
- PDF pages are rendered locally and written into a fresh compressed PDF.
- Re-encoding through canvas strips image EXIF and original PDF metadata from the output.
- The generated PDF uses generic metadata and a fixed neutral timestamp.
- The optional "Clear after download" setting removes the in-browser preview and result URL after export.

## Compression note

This is designed for scanned/photo PDFs, including passport and ID documents. It compresses by rendering pages and embedding JPEG-backed pages in a new PDF, so selectable text in text-based PDFs will become flattened.

## Options

- Target PDF size in MB
- Max JPEG quality
- Max render side in pixels
- Original, image, 2x2 inch, Letter, or A4 page
- Contain or cover fit
- Page margin
- Auto-fit under target
- Square crop
- Grayscale

## Run locally

```bash
npm install
npm run dev
```

Then open the local URL printed by Vite.

## Build

```bash
npm run build
```

The production files are emitted to `dist/`.

## Open-source libraries

- [`pdf-lib`](https://pdf-lib.js.org/) for PDF generation
- [`PDF.js`](https://mozilla.github.io/pdf.js/) through `pdfjs-dist` for browser PDF rendering
- [`Vite`](https://vitejs.dev/) for the local development server and build
