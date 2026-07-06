import { PDFDocument, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PAGE_SIZES = {
  original: null,
  photo: null,
  passport: { width: 144, height: 144, label: '2x2 in' },
  letter: { width: 612, height: 792, label: 'Letter' },
  a4: { width: 595.28, height: 841.89, label: 'A4' },
};

export function formatInputDimensions(input) {
  if (!input) return '-';

  if (input.kind === 'pdf') {
    const firstPage = input.sources[0];
    const pageSize = `${Math.round(firstPage.pageWidth)} x ${Math.round(
      firstPage.pageHeight,
    )} pt`;
    const pageLabel = input.pageCount === 1 ? '1 page' : `${input.pageCount} pages`;
    return `${pageLabel}, first ${pageSize}`;
  }

  return `${input.sources[0].width} x ${input.sources[0].height} px`;
}

export function cleanupCompressionInput(input) {
  if (!input) return;
  input.renderCache?.clear();

  if (input.kind === 'image') {
    const image = input.sources[0].image;
    if (image && 'close' in image) {
      image.close();
    }
  }

  if (input.kind === 'pdf') {
    if (typeof input.pdf.cleanup === 'function') {
      input.pdf.cleanup();
    }
    if (typeof input.pdf.destroy === 'function') {
      input.pdf.destroy();
    }
    if (typeof input.loadingTask?.destroy === 'function') {
      input.loadingTask.destroy();
    }
  }
}

export async function loadCompressionInput(file) {
  if (isPdfFile(file)) {
    return loadPdfInput(file);
  }

  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
    return loadImageInput(file);
  }

  throw new Error('Choose a PDF, JPG, PNG, or WebP file.');
}

function isPdfFile(file) {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}

async function loadPdfInput(file) {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;
  const sources = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    sources.push({
      kind: 'pdf-page',
      page,
      pageNumber,
      pageWidth: viewport.width,
      pageHeight: viewport.height,
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
    });
  }

  const previewUrl = await renderPdfPreview(sources[0]);

  return {
    kind: 'pdf',
    file,
    loadingTask,
    pdf,
    pageCount: pdf.numPages,
    previewUrl,
    sources,
  };
}

async function renderPdfPreview(source) {
  const maxPreviewSide = 1200;
  const scale = Math.min(
    maxPreviewSide / Math.max(source.pageWidth, source.pageHeight),
    2,
  );
  const viewport = source.page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await source.page.render({
    canvasContext: context,
    viewport,
    background: 'rgb(255,255,255)',
  }).promise;

  return canvas.toDataURL('image/jpeg', 0.78);
}

async function loadImageInput(file) {
  const previewUrl = URL.createObjectURL(file);
  const image = await loadImageSource(file, previewUrl);

  return {
    kind: 'image',
    file,
    pageCount: 1,
    previewUrl,
    revokePreviewUrl: true,
    sources: [
      {
        kind: 'image',
        image,
        width: sourceWidth(image),
        height: sourceHeight(image),
      },
    ],
  };
}

async function loadImageSource(file, previewUrl) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, {
        imageOrientation: 'from-image',
        premultiplyAlpha: 'premultiply',
      });
    } catch {
      // Fall through for browsers that do not support imageOrientation.
    }
  }

  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The selected image could not load.'));
    image.src = previewUrl;
  });
}

function sourceWidth(source) {
  return source.naturalWidth || source.width;
}

function sourceHeight(source) {
  return source.naturalHeight || source.height;
}

function getCanvasGeometry(source, maxSide, squareCrop) {
  const naturalWidth = sourceWidth(source);
  const naturalHeight = sourceHeight(source);
  let sx = 0;
  let sy = 0;
  let sw = naturalWidth;
  let sh = naturalHeight;

  if (squareCrop) {
    const side = Math.min(naturalWidth, naturalHeight);
    sx = Math.round((naturalWidth - side) / 2);
    sy = Math.round((naturalHeight - side) / 2);
    sw = side;
    sh = side;
  }

  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  return {
    sx,
    sy,
    sw,
    sh,
    width: Math.max(1, Math.round(sw * scale)),
    height: Math.max(1, Math.round(sh * scale)),
  };
}

function applyGrayscale(canvas, context) {
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imageData.data;

  for (let index = 0; index < pixels.length; index += 4) {
    const gray =
      pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114;
    pixels[index] = gray;
    pixels[index + 1] = gray;
    pixels[index + 2] = gray;
  }

  context.putImageData(imageData, 0, 0);
}

function canvasToJpegBlob(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('The browser could not encode the page image.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

async function renderSourceToJpeg(input, source, sourceIndex, options, quality, maxSide) {
  const cacheKey = [
    sourceIndex,
    maxSide,
    options.grayscale,
    source.kind === 'image' ? options.squareCrop : false,
  ].join(':');

  input.renderCache ||= new Map();
  let rendered = input.renderCache.get(cacheKey);

  if (!rendered) {
    rendered =
      source.kind === 'pdf-page'
        ? await renderPdfPageToCanvas(source, options, maxSide)
        : renderImageToCanvas(source, options, maxSide);
    input.renderCache.set(cacheKey, rendered);
  }

  const blob = await canvasToJpegBlob(rendered.canvas, quality);
  return {
    blob,
    height: rendered.height,
    pageHeight: rendered.pageHeight,
    pageWidth: rendered.pageWidth,
    width: rendered.width,
  };
}

async function renderPdfPageToCanvas(source, options, maxSide) {
  const scale = maxSide / Math.max(source.pageWidth, source.pageHeight);
  const viewport = source.page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));

  const context = canvas.getContext('2d', {
    alpha: false,
    willReadFrequently: options.grayscale,
  });
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await source.page.render({
    canvasContext: context,
    viewport,
    background: 'rgb(255,255,255)',
  }).promise;

  if (options.grayscale) {
    applyGrayscale(canvas, context);
  }

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
    pageWidth: source.pageWidth,
    pageHeight: source.pageHeight,
  };
}

function renderImageToCanvas(source, options, maxSide) {
  const geometry = getCanvasGeometry(source.image, maxSide, options.squareCrop);
  const canvas = document.createElement('canvas');
  canvas.width = geometry.width;
  canvas.height = geometry.height;

  const context = canvas.getContext('2d', {
    alpha: false,
    willReadFrequently: options.grayscale,
  });

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    source.image,
    geometry.sx,
    geometry.sy,
    geometry.sw,
    geometry.sh,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  if (options.grayscale) {
    applyGrayscale(canvas, context);
  }

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
    pageWidth: null,
    pageHeight: null,
  };
}

function fitRectangle(sourceWidthValue, sourceHeightValue, maxWidth, maxHeight, mode) {
  const scale =
    mode === 'cover'
      ? Math.max(maxWidth / sourceWidthValue, maxHeight / sourceHeightValue)
      : Math.min(maxWidth / sourceWidthValue, maxHeight / sourceHeightValue);

  const width = sourceWidthValue * scale;
  const height = sourceHeightValue * scale;

  return {
    width,
    height,
    x: (maxWidth - width) / 2,
    y: (maxHeight - height) / 2,
  };
}

function getPhotoPageSpec(imageWidth, imageHeight) {
  const dpi = 300;
  return {
    width: Math.max(72, imageWidth * (72 / dpi)),
    height: Math.max(72, imageHeight * (72 / dpi)),
    margin: 0,
    label: 'Photo',
  };
}

function getPageSpec(source, rendered, options) {
  if (options.pageMode === 'original') {
    if (source.kind === 'pdf-page') {
      return {
        width: source.pageWidth,
        height: source.pageHeight,
        margin: 0,
        label: 'Original',
      };
    }

    return {
      ...getPhotoPageSpec(rendered.width, rendered.height),
      label: 'Image',
    };
  }

  if (options.pageMode === 'photo') {
    return getPhotoPageSpec(rendered.width, rendered.height);
  }

  const page = PAGE_SIZES[options.pageMode];
  return {
    ...page,
    margin: Math.min(options.margin, Math.floor(Math.min(page.width, page.height) / 3)),
  };
}

async function buildPdfCandidate(input, options, quality, maxSide) {
  const pdfDoc = await PDFDocument.create();
  const neutralDate = new Date(Date.UTC(2000, 0, 1, 0, 0, 0));
  let maxImageWidth = 0;
  let maxImageHeight = 0;
  let pageLabel = '';

  pdfDoc.setTitle('Compressed PDF');
  pdfDoc.setCreator('Laghu PDF by ANB Solutions Inc');
  pdfDoc.setProducer('pdf-lib');
  pdfDoc.setCreationDate(neutralDate);
  pdfDoc.setModificationDate(neutralDate);

  for (const [sourceIndex, source] of input.sources.entries()) {
    const rendered = await renderSourceToJpeg(
      input,
      source,
      sourceIndex,
      options,
      quality,
      maxSide,
    );
    const jpegBytes = await rendered.blob.arrayBuffer();
    const embeddedImage = await pdfDoc.embedJpg(jpegBytes);
    const pageSpec = getPageSpec(source, rendered, options);
    const page = pdfDoc.addPage([pageSpec.width, pageSpec.height]);

    maxImageWidth = Math.max(maxImageWidth, rendered.width);
    maxImageHeight = Math.max(maxImageHeight, rendered.height);
    pageLabel = pageSpec.label;

    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageSpec.width,
      height: pageSpec.height,
      color: rgb(1, 1, 1),
    });

    const availableWidth = Math.max(1, pageSpec.width - pageSpec.margin * 2);
    const availableHeight = Math.max(1, pageSpec.height - pageSpec.margin * 2);
    const fitted = fitRectangle(
      embeddedImage.width,
      embeddedImage.height,
      availableWidth,
      availableHeight,
      options.fitMode,
    );

    page.drawImage(embeddedImage, {
      x: pageSpec.margin + fitted.x,
      y: pageSpec.margin + fitted.y,
      width: fitted.width,
      height: fitted.height,
    });
  }

  const pdfBytes = await pdfDoc.save({
    useObjectStreams: true,
    updateFieldAppearances: false,
  });

  return {
    bytes: pdfBytes,
    size: pdfBytes.byteLength,
    quality,
    maxSide,
    imageWidth: maxImageWidth,
    imageHeight: maxImageHeight,
    pageCount: input.pageCount,
    pageLabel,
  };
}

export async function compressToTarget(input, options, onAttempt = () => {}) {
  const targetBytes = Math.round(options.targetMb * 1024 * 1024);
  const maxQuality = options.quality;

  if (!options.autoFit) {
    const candidate = await buildPdfCandidate(
      input,
      options,
      maxQuality,
      options.maxSide,
    );
    return {
      ...candidate,
      targetMet: candidate.size <= targetBytes,
    };
  }

  let side = options.maxSide;
  let smallestCandidate = null;

  for (let round = 0; round < 9; round += 1) {
    let low = 0.35;
    let high = maxQuality;
    let bestForSide = null;

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const quality = (low + high) / 2;
      const candidate = await buildPdfCandidate(input, options, quality, side);
      onAttempt(candidate);

      if (!smallestCandidate || candidate.size < smallestCandidate.size) {
        smallestCandidate = candidate;
      }

      if (candidate.size <= targetBytes) {
        bestForSide = candidate;
        low = quality;
      } else {
        high = quality;
      }
    }

    if (bestForSide) {
      return {
        ...bestForSide,
        targetMet: true,
      };
    }

    side = Math.floor(side * 0.82);
    if (side < 500) break;
  }

  return {
    ...smallestCandidate,
    targetMet: smallestCandidate?.size <= targetBytes,
  };
}
